import mongoose from 'mongoose';
import { FoodOrder } from '../models/order.model.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { FoodFeeSettings } from '../../admin/models/feeSettings.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { ValidationError, NotFoundError } from '../../../../core/auth/errors.js';
import { logger } from '../../../../utils/logger.js';
import { getIO, rooms } from '../../../../config/socket.js';
import { resolveScopeIds } from '../../restaurant/services/hubAccess.service.js';
import { getRestaurantCommissionSnapshot } from './foodTransaction.service.js';
import * as financeService from './finance.service.js';
import { computeSuggestedPrepMinutes } from './prepTime.service.js';
import { getWalletBalance } from '../../../../core/payments/wallet.service.js';
import {
  buildOrderIdentityFilter,
  normalizeOrderForClient,
  notifyOwnersSafely,
  notifyRestaurantNewOrder,
  canExposeOrderToRestaurant,
} from './order.helpers.js';

/**
 * "Item unavailable" flow for NEW orders (before the restaurant accepts).
 *
 *  1. Restaurant marks some lines (or part of a line's quantity) as unavailable.
 *     The order stays 'created' and is put on hold: itemIssue.status = awaiting_customer.
 *  2. Customer chooses within CUSTOMER_WINDOW_MS:
 *       remove  -> the items are dropped, the bill is recalculated, online/wallet orders get the
 *                  difference back, and the order is accepted automatically.
 *       replace -> (first round only) other items are added. Cheaper: difference refunded.
 *                  Pricier: online/wallet orders pay the extra from the wallet (topping it up through
 *                  Razorpay first when needed); cash orders just pay more at the door. The changed
 *                  order goes back to the restaurant to accept.
 *       cancel  -> normal customer cancel, full refund.
 *  3. No answer in time (or the extra payment never arrives) -> same as "remove".
 *
 * Money rules (customer is never charged for the restaurant's missing items):
 *  - refund = item price + its GST - its share of the coupon discount
 *  - delivery fee, platform fee, packaging and surge are not changed
 *  - a coupon stays applied even if the new subtotal drops below its minimum order value
 *  - a pricier replacement never earns a bigger coupon discount
 */

export const CUSTOMER_WINDOW_MS = 5 * 60 * 1000;
export const PAYMENT_WINDOW_MS = 5 * 60 * 1000;
const MAX_REPLACEMENT_QTY = 20;
const OPEN = ['awaiting_customer', 'awaiting_payment'];

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const toId = (v) => String(v?._id || v || '');

export const isIssueOpen = (order) => OPEN.includes(order?.itemIssue?.status);

/** Paid online or from the wallet before the restaurant saw the order (money is with us). */
function isPrepaid(order) {
  const method = String(order?.payment?.method || '').toLowerCase();
  const status = String(order?.payment?.status || '').toLowerCase();
  return ['razorpay', 'wallet'].includes(method) && status === 'paid';
}

const lineOf = (it, lineIndex = -1) => ({
  itemId: String(it.itemId),
  variantId: String(it.variantId || ''),
  variantName: String(it.variantName || ''),
  name: String(it.name || 'Item'),
  quantity: Number(it.quantity) || 1,
  price: round2(it.price),
  lineIndex,
  isVeg: it.isVeg !== undefined ? it.isVeg !== false : it.foodType ? it.foodType === 'Veg' : true,
  image: String(it.image || ''),
});

const describeLines = (lines = []) =>
  lines.map((l) => `${l.quantity} x ${l.name}${l.variantName ? ` (${l.variantName})` : ''}`).join(', ');

const plainItems = (order) => (order.items || []).map((it) => (it?.toObject ? it.toObject() : { ...it }));

/** Order items after taking the missing quantities out (lines that reach 0 are dropped). */
function itemsWithout(order, missing) {
  const items = plainItems(order);
  const byIndex = new Map(missing.map((m) => [m.lineIndex, m.quantity]));
  const out = [];
  items.forEach((it, idx) => {
    const remove = byIndex.get(idx) || 0;
    const qty = (Number(it.quantity) || 0) - remove;
    if (qty > 0) out.push({ ...it, quantity: qty });
  });
  return out;
}

/**
 * Recalculates the bill for a new item list. Pure apart from reading the GST rate and the
 * commission rules (same sources createOrder used).
 */
export async function priceItems(order, items) {
  const p = order.pricing?.toObject ? order.pricing.toObject() : { ...(order.pricing || {}) };
  const oldSub = Number(p.subtotal) || 0;
  const newSub = round2(items.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.quantity) || 0), 0));

  // Same formula as checkout (order-pricing.service): GST on items + on the (unchanged) fees.
  const fee = await FoodFeeSettings.findOne({ isActive: true })
    .sort({ createdAt: -1 })
    .select('gstRate gstOnDeliveryFee gstOnPlatformFee gstOnPackagingFee')
    .lean();
  const pct = (v) => Math.max(0, Number(v) || 0) / 100;
  const tax = Math.round(
    newSub * pct(fee?.gstRate) +
      (Number(p.deliveryFee) || 0) * pct(fee?.gstOnDeliveryFee) +
      (Number(p.platformFee) || 0) * pct(fee?.gstOnPlatformFee) +
      (Number(p.packagingFee) || 0) * pct(fee?.gstOnPackagingFee),
  );

  const ratio = oldSub > 0 ? Math.min(1, newSub / oldSub) : 1;
  const deliveryDiscount = Number(p.couponDeliveryDiscount) || 0;
  const itemDiscount = Math.max(0, (Number(p.discount) || 0) - deliveryDiscount);
  const discount = round2(itemDiscount * ratio + deliveryDiscount);
  const cashbackAmount = p.cashbackCredited ? Number(p.cashbackAmount) || 0 : round2((Number(p.cashbackAmount) || 0) * ratio);
  const restaurantFundedDiscount = p.couponFundedBy === 'restaurant'
    ? round2(discount + cashbackAmount)
    : round2((Number(p.restaurantFundedDiscount) || 0) * ratio);

  const packagingFee = Number(p.packagingFee) || 0;
  const deliveryFee = Number(p.deliveryFee) || 0;
  const platformFee = Number(p.platformFee) || 0;
  const surgeCharge = Number(p.surgeCharge) || 0;
  const total = round2(Math.max(0, newSub + tax + packagingFee + deliveryFee + platformFee + surgeCharge - discount));

  const commission = await getRestaurantCommissionSnapshot({
    pricing: { subtotal: newSub, total },
    payment: { method: order.payment?.method },
    restaurantId: order.restaurantId,
  });
  const restaurantCommission = commission.commissionAmount || 0;
  const gstOnItem = commission.gstOnItem || 0;
  const gstOnCommission = commission.gstOnCommission || 0;
  const paymentGatewayFee = commission.paymentGatewayFee || 0;
  const tcs = commission.tcs || 0;
  const riderEarning = Number(order.riderEarning) || 0;
  const platformProfit = round2(Math.max(0, deliveryFee + platformFee + surgeCharge + restaurantCommission + gstOnItem + paymentGatewayFee + tcs - riderEarning));
  const restaurantShare = round2(Math.max(0, newSub + packagingFee - restaurantCommission - gstOnItem - gstOnCommission - paymentGatewayFee - tcs - restaurantFundedDiscount));

  const oldTotal = round2(p.total);
  return {
    oldTotal,
    total,
    delta: round2(total - oldTotal),
    pricing: {
      ...p,
      subtotal: newSub,
      tax,
      discount,
      cashbackAmount,
      restaurantFundedDiscount,
      restaurantCommission,
      gstOnItem,
      gstOnCommission,
      paymentGatewayFee,
      tcs,
      total,
    },
    platformProfit,
    txAmounts: {
      restaurantShare,
      restaurantCommission,
      gstOnItem,
      gstOnCommission,
      paymentGatewayFee,
      tcs,
      platformNetProfit: platformProfit,
      taxAmount: tax,
    },
  };
}

function orderSetFor(order, priced, items) {
  const set = {
    items,
    pricing: priced.pricing,
    platformProfit: priced.platformProfit,
  };
  // Cash / QR-at-door orders collect the new bill; prepaid orders keep what was paid as amountDue.
  if (!isPrepaid(order)) set['payment.amountDue'] = priced.total;
  return set;
}

async function loadUserOrder(orderId, userId) {
  const identity = buildOrderIdentityFilter(orderId);
  if (!identity) throw new ValidationError('Order id required');
  const order = await FoodOrder.findOne({ ...identity, userId: new mongoose.Types.ObjectId(String(userId)) });
  if (!order) throw new NotFoundError('Order not found');
  return order;
}

function emit(order, event, payload) {
  try {
    const io = getIO();
    if (!io) return;
    const body = { orderMongoId: toId(order._id), orderId: toId(order._id), ...payload };
    io.to(rooms.user(order.userId)).emit(event, body);
    io.to(rooms.restaurant(order.restaurantId)).emit(event, body);
  } catch (err) {
    logger.warn(`[ItemIssue] socket emit failed: ${err?.message || err}`);
  }
}

function emitStatus(order, message) {
  const fresh = normalizeOrderForClient(order);
  delete fresh.deliveryOtp;
  emit(order, 'order_item_issue', { itemIssue: fresh.itemIssue || null, orderStatus: fresh.orderStatus, message, order: fresh });
}

// ---------------------------------------------------------------------------------------
// Restaurant: raise
// ---------------------------------------------------------------------------------------

/**
 * @param {Object} dto
 * @param {{lineIndex:number, quantity:number}[]} dto.items  missing quantity per order line
 * @param {boolean} [dto.markOutOfStock] also switch those dishes off in the menu
 */
export async function raiseItemIssue(orderId, restaurantId, dto = {}) {
  const identity = buildOrderIdentityFilter(orderId);
  if (!identity) throw new ValidationError('Order id required');
  const { ids: allowed } = await resolveScopeIds(restaurantId);
  const order = await FoodOrder.findOne({
    ...identity,
    restaurantId: { $in: allowed.map((id) => new mongoose.Types.ObjectId(id)) },
  });
  if (!order) throw new NotFoundError('Order not found');
  if (order.orderStatus !== 'created') throw new ValidationError('Items can only be marked unavailable before you accept the order');
  if (order.rescue?.isRescue) throw new ValidationError('Not available for Food Rescue orders');
  if (!canExposeOrderToRestaurant(order)) throw new ValidationError('This order is not paid yet');
  if (isIssueOpen(order)) throw new ValidationError('Already waiting for the customer to respond');

  const issue = order.itemIssue;
  const round = issue?.status === 'awaiting_restaurant' ? (Number(issue.round) || 1) + 1 : 1;
  if (round > 2) throw new ValidationError('Please accept or reject this order');

  const items = plainItems(order);
  const raw = Array.isArray(dto.items) ? dto.items : [];
  const seen = new Set();
  const missing = [];
  for (const r of raw) {
    const idx = Number(r?.lineIndex);
    const qty = Math.floor(Number(r?.quantity));
    if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) throw new ValidationError('Invalid item selected');
    if (seen.has(idx)) throw new ValidationError('An item was selected twice');
    seen.add(idx);
    const line = items[idx];
    if (!Number.isFinite(qty) || qty < 1 || qty > Number(line.quantity)) {
      throw new ValidationError(`Unavailable quantity for ${line.name} must be between 1 and ${line.quantity}`);
    }
    missing.push(lineOf({ ...line, quantity: qty }, idx));
  }
  if (!missing.length) throw new ValidationError('Select at least one unavailable item');
  if (itemsWithout(order, missing).length === 0) {
    throw new ValidationError('All items are unavailable. Please reject the order instead.');
  }

  const now = new Date();
  const prep = Number(dto.prepTimeMinutes);
  const nextIssue = {
    status: 'awaiting_customer',
    round,
    items: missing,
    note: String(dto.note || '').trim().slice(0, 300),
    prepTimeMinutes: Number.isFinite(prep) && prep > 0 ? Math.min(180, Math.round(prep)) : null,
    raisedAt: now,
    expiresAt: new Date(now.getTime() + CUSTOMER_WINDOW_MS),
    extraDue: 0,
    resolution: '',
    resolvedBy: '',
  };
  const updated = await FoodOrder.findOneAndUpdate(
    { _id: order._id, orderStatus: 'created', 'itemIssue.status': { $nin: OPEN } },
    {
      $set: { itemIssue: nextIssue },
      $push: {
        statusHistory: {
          at: now,
          byRole: 'RESTAURANT',
          byId: new mongoose.Types.ObjectId(String(restaurantId)),
          from: 'created',
          to: 'created',
          note: `Items unavailable: ${describeLines(missing)}`,
        },
      },
    },
    { new: true },
  );
  if (!updated) throw new ValidationError('This order has already been updated. Please refresh.');

  if (dto.markOutOfStock) {
    const dishIds = [...new Set(missing.map((m) => m.itemId))].filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (dishIds.length) {
      await FoodItem.updateMany(
        { _id: { $in: dishIds }, restaurantId: updated.restaurantId },
        { $set: { isAvailable: false } },
      ).catch((err) => logger.warn(`[ItemIssue] mark out of stock failed: ${err?.message || err}`));
    }
  }

  const restaurant = await FoodRestaurant.findById(updated.restaurantId).select('restaurantName').lean();
  const name = restaurant?.restaurantName || 'The restaurant';
  const message = `${name} doesn't have ${describeLines(missing)}. Please choose what to do within 5 minutes, otherwise the item(s) will be removed${isPrepaid(updated) ? ' and refunded' : ''}.`;
  emitStatus(updated, message);
  await notifyOwnersSafely([{ ownerType: 'USER', ownerId: updated.userId }], {
    title: 'Some items are unavailable ⚠️',
    body: message,
    image: 'https://i.ibb.co/3m2Yh7r/Tuggo-Brand-Image.png',
    data: {
      type: 'order_item_issue',
      orderId: toId(updated._id),
      orderMongoId: toId(updated._id),
      link: `/food/user/orders/${toId(updated._id)}`,
    },
  });

  const out = normalizeOrderForClient(updated);
  delete out.deliveryOtp;
  return out;
}

// ---------------------------------------------------------------------------------------
// Customer: options, quote, respond
// ---------------------------------------------------------------------------------------

/** Dishes the customer can pick as a replacement, priced by the server (what will be charged). */
async function replacementMenu(order) {
  const missingKeys = new Set((order.itemIssue?.items || []).map((l) => `${l.itemId}|${l.variantId || ''}`));
  const restaurant = await FoodRestaurant.findById(order.restaurantId).select('itemDiscounts').lean();
  const discounts = new Map((restaurant?.itemDiscounts || []).map((d) => [String(d.itemId), d]));
  const docs = await FoodItem.find({
    restaurantId: order.restaurantId,
    isAvailable: { $ne: false },
    approvalStatus: { $ne: 'rejected' },
  })
    .select('name price variants image foodType categoryName')
    .sort({ categoryName: 1, name: 1 })
    .limit(300)
    .lean();
  const priceAfterDiscount = (id, price) => {
    const d = discounts.get(String(id));
    const value = Number(d?.discountValue) || 0;
    if (!d || value <= 0) return round2(price);
    const off = d.discountType === 'FLAT' ? value : (price * value) / 100;
    return round2(Math.max(0, price - off));
  };
  const out = [];
  for (const doc of docs) {
    const variants = Array.isArray(doc.variants) ? doc.variants : [];
    if (variants.length) {
      for (const v of variants) {
        if (missingKeys.has(`${doc._id}|${v._id}`)) continue;
        out.push({
          itemId: String(doc._id),
          variantId: String(v._id),
          variantName: v.name,
          name: doc.name,
          price: priceAfterDiscount(doc._id, Number(v.price) || 0),
          image: doc.image || '',
          foodType: doc.foodType,
          categoryName: doc.categoryName || '',
        });
      }
    } else {
      if (missingKeys.has(`${doc._id}|`)) continue;
      out.push({
        itemId: String(doc._id),
        variantId: '',
        variantName: '',
        name: doc.name,
        price: priceAfterDiscount(doc._id, Number(doc.price) || 0),
        image: doc.image || '',
        foodType: doc.foodType,
        categoryName: doc.categoryName || '',
      });
    }
  }
  return out;
}

async function resolveReplacementLines(order, requested) {
  const raw = Array.isArray(requested) ? requested : [];
  if (!raw.length) throw new ValidationError('Choose at least one item');
  const menu = await replacementMenu(order);
  const byKey = new Map(menu.map((m) => [`${m.itemId}|${m.variantId}`, m]));
  const merged = new Map();
  for (const r of raw) {
    const key = `${String(r?.itemId || '')}|${String(r?.variantId || '')}`;
    const dish = byKey.get(key);
    if (!dish) throw new ValidationError('One of the chosen items is not available');
    const qty = Math.floor(Number(r?.quantity));
    if (!Number.isFinite(qty) || qty < 1) throw new ValidationError('Invalid quantity');
    merged.set(key, { dish, quantity: (merged.get(key)?.quantity || 0) + qty });
  }
  const lines = [...merged.values()].map(({ dish, quantity }) => {
    if (quantity > MAX_REPLACEMENT_QTY) throw new ValidationError(`You can add at most ${MAX_REPLACEMENT_QTY} of an item`);
    return lineOf({ ...dish, quantity });
  });
  return lines;
}

const asOrderItems = (lines) =>
  lines.map((l) => ({
    itemId: l.itemId,
    name: l.name,
    variantId: l.variantId,
    variantName: l.variantName,
    variantPrice: l.variantId ? l.price : 0,
    toppings: [],
    toppingsTotal: 0,
    basePrice: l.price,
    price: l.price,
    quantity: l.quantity,
    isVeg: l.isVeg !== false,
    image: l.image || '',
    notes: 'Replacement item',
  }));

async function quoteFor(order, replacementLines = null) {
  const base = itemsWithout(order, order.itemIssue?.items || []);
  const items = replacementLines ? [...base, ...asOrderItems(replacementLines)] : base;
  const priced = await priceItems(order, items);
  const prepaid = isPrepaid(order);
  return {
    items,
    priced,
    prepaid,
    refund: prepaid && priced.delta < 0 ? round2(-priced.delta) : 0,
    extra: priced.delta > 0 ? round2(priced.delta) : 0,
  };
}

function publicQuote(q, walletBalance = null) {
  return {
    oldTotal: q.priced.oldTotal,
    newTotal: q.priced.total,
    difference: q.priced.delta,
    refund: q.refund,
    extra: q.extra,
    payable: q.prepaid ? 'wallet' : 'on_delivery',
    walletBalance,
    shortfall: q.prepaid && walletBalance !== null ? round2(Math.max(0, q.extra - walletBalance)) : 0,
  };
}

async function walletBalanceOf(order) {
  try {
    const res = await getWalletBalance(String(order.userId));
    return round2(res?.balance ?? res);
  } catch {
    return 0;
  }
}

export async function getItemIssueForUser(orderId, userId) {
  let order = await loadUserOrder(orderId, userId);
  if (await expireIfDue(order)) order = await loadUserOrder(orderId, userId);
  const issue = order.itemIssue?.toObject ? order.itemIssue.toObject() : order.itemIssue;
  if (!issue?.status) return { itemIssue: null };
  const open = isIssueOpen(order) && order.orderStatus === 'created';
  const result = {
    itemIssue: issue,
    orderStatus: order.orderStatus,
    paymentMethod: order.payment?.method,
    prepaid: isPrepaid(order),
    actions: open ? ['remove', ...(issue.round === 1 ? ['replace'] : []), 'cancel'] : [],
  };
  if (open) {
    const balance = isPrepaid(order) ? await walletBalanceOf(order) : null;
    result.removeQuote = publicQuote(await quoteFor(order), balance);
    if (issue.round === 1) result.menu = await replacementMenu(order);
    if (issue.status === 'awaiting_payment' && issue.pendingReplacement?.length) {
      result.pendingQuote = publicQuote(await quoteFor(order, issue.pendingReplacement), balance);
    }
  }
  return result;
}

export async function quoteItemIssue(orderId, userId, dto = {}) {
  const order = await loadUserOrder(orderId, userId);
  if (!isIssueOpen(order) || order.orderStatus !== 'created') throw new ValidationError('Nothing to decide for this order');
  if (dto.action !== 'replace') return publicQuote(await quoteFor(order), isPrepaid(order) ? await walletBalanceOf(order) : null);
  if (order.itemIssue.round !== 1) throw new ValidationError('Replacement is no longer possible for this order');
  const lines = await resolveReplacementLines(order, dto.items);
  return publicQuote(await quoteFor(order, lines), isPrepaid(order) ? await walletBalanceOf(order) : null);
}

/**
 * Drops the missing items and accepts the order. Used by the customer ("remove"), by the expiry
 * sweep (no answer / extra not paid) and safe to call twice (idempotent per issue).
 */
async function applyRemoval(order, { by = 'USER', action = 'removed' } = {}) {
  const issue = order.itemIssue;
  const key = `issue_${new Date(issue.raisedAt).getTime()}`;
  const q = await quoteFor(order);
  const now = new Date();
  const removed = issue.items.map((l) => (l.toObject ? l.toObject() : l));
  const adjustment = {
    at: now,
    round: issue.round,
    action,
    removed,
    added: [],
    totalBefore: q.priced.oldTotal,
    totalAfter: q.priced.total,
    refundAmount: q.refund,
    extraAmount: 0,
    refundStatus: q.refund > 0 ? 'due' : '',
    key,
    by,
  };
  const orderSet = {
    ...orderSetFor(order, q.priced, q.items),
    'itemIssue.status': 'resolved',
    'itemIssue.resolution': action,
    'itemIssue.resolvedBy': by,
    'itemIssue.resolvedAt': now,
  };
  const change = await financeService.applyBillChange(order._id, {
    orderSet,
    orderPush: { itemAdjustments: adjustment },
    orderExpect: { orderStatus: 'created', 'itemIssue.status': { $in: OPEN }, 'itemIssue.raisedAt': issue.raisedAt },
    txPricing: q.priced.pricing,
    txAmounts: q.priced.txAmounts,
    newTotal: q.priced.total,
    key,
    actor: { role: by, id: by === 'USER' ? order.userId : undefined },
    note: `Unavailable items removed: ${describeLines(removed)}`,
  });
  // A parallel request (double tap / sweep) already applied it and does the rest.
  if (!change.applied) return FoodOrder.findById(order._id);

  const refund = q.refund > 0 ? await runAdjustmentRefund(order._id, key, q.refund) : null;

  await autoAccept(order, by === 'SYSTEM'
    ? 'Auto-accepted: customer did not respond, unavailable items removed'
    : 'Auto-accepted: customer removed unavailable items');

  const fresh = await FoodOrder.findById(order._id);
  const refundText = refundSentence(refund, q.refund);
  const userMsg = by === 'SYSTEM'
    ? `We removed ${describeLines(removed)} from your order as we didn't hear back. Your order is being prepared.${refundText}`
    : `${describeLines(removed)} removed. Your order is being prepared.${refundText}`;
  emitStatus(fresh, userMsg);
  await notifyOwnersSafely([{ ownerType: 'USER', ownerId: order.userId }], {
    title: 'Order updated ✅',
    body: userMsg,
    data: { type: 'order_item_issue_resolved', orderId: toId(order._id), orderMongoId: toId(order._id), link: `/food/user/orders/${toId(order._id)}` },
  });
  await notifyOwnersSafely([{ ownerType: 'RESTAURANT', ownerId: order.restaurantId }], {
    title: 'Order accepted without unavailable items',
    body: `Order #${order.order_id || order._id}: ${describeLines(removed)} removed. Please prepare the rest.`,
    data: { type: 'order_item_issue_resolved', orderId: toId(order._id), orderMongoId: toId(order._id) },
  });
  return fresh;
}

/** The restaurant already confirmed the rest is available: accept on its behalf. */
async function autoAccept(order, note) {
  const { updateOrderStatusRestaurant } = await import('./order.service.js');
  try {
    await updateOrderStatusRestaurant(order._id, order.restaurantId, 'confirmed', note, order.itemIssue?.prepTimeMinutes || null);
    return true;
  } catch (err) {
    logger.error(`[ItemIssue] auto-accept failed for ${order._id}: ${err?.message || err}`);
    return false;
  }
}

function refundSentence(refund, amount) {
  if (!refund || !(amount > 0)) return '';
  if (refund.status === 'processed') {
    return refund.destination === 'wallet'
      ? ` ₹${amount} has been refunded to your wallet.`
      : ` ₹${amount} has been refunded to your original payment method (5-7 working days).`;
  }
  if (refund.status === 'manual_required') return '';
  return ` Your refund of ₹${amount} is being processed.`;
}

/** Sends the refund of one adjustment and records its outcome. Safe to repeat (same key). */
async function runAdjustmentRefund(orderMongoId, key, amount) {
  let result;
  try {
    result = await financeService.refundOrder(orderMongoId, {
      amount,
      idempotencyKey: key,
      destination: 'source',
      reason: 'Unavailable item(s) removed from order',
      actor: { role: 'SYSTEM' },
      source: 'item_issue',
    });
  } catch (err) {
    logger.error(`[ItemIssue] refund failed for ${orderMongoId}: ${err?.message || err}`);
    result = { status: 'failed', error: err?.message };
  }
  const status = result?.inProgress ? 'pending' : String(result?.status || 'failed');
  await FoodOrder.updateOne(
    { _id: orderMongoId },
    { $set: { 'itemAdjustments.$[a].refundStatus': status } },
    { arrayFilters: [{ 'a.key': key }] },
  );
  return result;
}

async function applyReplacement(order, lines, userId) {
  const issue = order.itemIssue;
  const key = `issue_${new Date(issue.raisedAt).getTime()}_replace`;
  const q = await quoteFor(order, lines);
  const prepaid = q.prepaid;

  if (prepaid && q.extra > 0) {
    const balance = await walletBalanceOf(order);
    if (balance + 0.001 < q.extra) {
      // Hold the choice while the customer tops the wallet up.
      const now = new Date();
      const held = await FoodOrder.findOneAndUpdate(
        { _id: order._id, orderStatus: 'created', 'itemIssue.status': { $in: OPEN }, 'itemIssue.raisedAt': issue.raisedAt },
        {
          $set: {
            'itemIssue.status': 'awaiting_payment',
            'itemIssue.pendingReplacement': lines,
            'itemIssue.extraDue': q.extra,
            'itemIssue.paymentExpiresAt': issue.paymentExpiresAt && issue.status === 'awaiting_payment'
              ? issue.paymentExpiresAt
              : new Date(now.getTime() + PAYMENT_WINDOW_MS),
          },
        },
        { new: true },
      );
      if (!held) throw new ValidationError('This order has already been updated. Please refresh.');
      emitStatus(held, 'Waiting for the extra payment');
      return {
        needsPayment: true,
        quote: publicQuote(q, balance),
        paymentExpiresAt: held.itemIssue.paymentExpiresAt,
        order: normalizeOrderForClient(held),
      };
    }
  }

  const now = new Date();
  const removed = issue.items.map((l) => (l.toObject ? l.toObject() : l));
  const adjustment = {
    at: now,
    round: issue.round,
    action: 'replaced',
    removed,
    added: lines,
    totalBefore: q.priced.oldTotal,
    totalAfter: q.priced.total,
    refundAmount: q.refund,
    extraAmount: q.extra,
    refundStatus: q.refund > 0 ? 'due' : '',
    key,
    by: 'USER',
  };
  const orderSet = {
    ...orderSetFor(order, q.priced, q.items),
    // The replacement may take longer (or less) than what it replaced.
    suggestedPrepMinutes: await computeSuggestedPrepMinutes(q.items),
    'itemIssue.status': 'awaiting_restaurant',
    'itemIssue.resolution': 'replaced',
    'itemIssue.resolvedBy': 'USER',
    'itemIssue.resolvedAt': now,
    'itemIssue.backToRestaurantAt': now,
    'itemIssue.pendingReplacement': [],
    'itemIssue.extraDue': 0,
    // The restaurant gets a fresh window: call alerts / auto-cancel restart from now.
    'callAlert.primaryCallStatus': 'none',
    'callAlert.secondaryCallStatus': 'none',
    'callAlert.autoCancelStatus': 'none',
  };
  const change = await financeService.applyBillChange(order._id, {
    orderSet,
    orderPush: { itemAdjustments: adjustment },
    orderExpect: { orderStatus: 'created', 'itemIssue.status': { $in: OPEN }, 'itemIssue.raisedAt': issue.raisedAt },
    txPricing: q.priced.pricing,
    txAmounts: q.priced.txAmounts,
    newTotal: q.priced.total,
    extraFromWallet: prepaid ? q.extra : 0,
    key,
    actor: { role: 'USER', id: userId },
    note: `Replaced ${describeLines(removed)} with ${describeLines(lines)}`,
  });
  if (!change.applied) {
    const already = await FoodOrder.findById(order._id);
    const out = normalizeOrderForClient(already);
    delete out.deliveryOtp;
    return { needsPayment: false, quote: publicQuote(q), order: out };
  }

  const refund = q.refund > 0 ? await runAdjustmentRefund(order._id, key, q.refund) : null;
  const fresh = await FoodOrder.findById(order._id);

  let money = '';
  if (q.extra > 0) money = prepaid ? ` ₹${q.extra} was paid from your wallet.` : ` Please pay ₹${q.priced.total} on delivery.`;
  else money = refundSentence(refund, q.refund);
  emitStatus(fresh, `Replacement sent to the restaurant.${money}`);
  // The restaurant sees it as a new order again (same accept flow, sound, card).
  await notifyRestaurantNewOrder(fresh);
  await notifyOwnersSafely([{ ownerType: 'RESTAURANT', ownerId: order.restaurantId }], {
    title: 'Customer chose a replacement',
    body: `Order #${order.order_id || order._id}: ${describeLines(removed)} replaced with ${describeLines(lines)}. Please accept the updated order.`,
    data: { type: 'order_item_issue_replaced', orderId: toId(order._id), orderMongoId: toId(order._id) },
  });
  const out = normalizeOrderForClient(fresh);
  delete out.deliveryOtp;
  return { needsPayment: false, quote: publicQuote(q), order: out };
}

/**
 * @param {Object} dto
 * @param {'remove'|'replace'|'cancel'} dto.action
 * @param {{itemId:string, variantId?:string, quantity:number}[]} [dto.items] replacement dishes
 */
export async function respondItemIssue(orderId, userId, dto = {}) {
  let order = await loadUserOrder(orderId, userId);
  if (await expireIfDue(order)) {
    throw new ValidationError('Time to respond has run out. The unavailable items were removed from your order.');
  }
  if (order.orderStatus !== 'created' || !isIssueOpen(order)) {
    throw new ValidationError('Nothing to decide for this order');
  }
  const action = String(dto.action || '');

  if (action === 'cancel') {
    const { cancelOrder } = await import('./order.service.js');
    const cancelled = await cancelOrder(order._id, userId, 'Some items were unavailable', dto.refundDestination || 'source');
    await FoodOrder.updateOne(
      { _id: order._id },
      { $set: { 'itemIssue.status': 'cancelled', 'itemIssue.resolution': 'cancelled', 'itemIssue.resolvedBy': 'USER', 'itemIssue.resolvedAt': new Date() } },
    );
    order = await FoodOrder.findById(order._id);
    emitStatus(order, 'Order cancelled');
    return { order: cancelled };
  }

  if (action === 'remove') {
    const fresh = await applyRemoval(order, { by: 'USER', action: 'removed' });
    const out = normalizeOrderForClient(fresh);
    delete out.deliveryOtp;
    return { order: out };
  }

  if (action === 'replace') {
    if (order.itemIssue.round !== 1) throw new ValidationError('Replacement is no longer possible for this order');
    // After a wallet top-up the app may simply confirm the replacement it already chose.
    const lines = (!dto.items || !dto.items.length) && order.itemIssue.pendingReplacement?.length
      ? order.itemIssue.pendingReplacement.map((l) => (l.toObject ? l.toObject() : l))
      : await resolveReplacementLines(order, dto.items);
    return applyReplacement(order, lines, userId);
  }

  throw new ValidationError('Choose remove, replace or cancel');
}

// ---------------------------------------------------------------------------------------
// Expiry + repair
// ---------------------------------------------------------------------------------------

/** Applies the default action ("remove") when the customer's or the payment window is over. */
export async function expireIfDue(order, now = new Date()) {
  if (!order || order.orderStatus !== 'created' || !isIssueOpen(order)) return false;
  const issue = order.itemIssue;
  const due = issue.status === 'awaiting_payment'
    ? issue.paymentExpiresAt && new Date(issue.paymentExpiresAt) <= now
    : issue.expiresAt && new Date(issue.expiresAt) <= now;
  if (!due) return false;
  try {
    await applyRemoval(order, { by: 'SYSTEM', action: 'auto_removed' });
    return true;
  } catch (err) {
    // Another path (customer, restaurant cancel, another sweep) got there first.
    logger.info(`[ItemIssue] expiry skipped for ${order._id}: ${err?.message || err}`);
    return false;
  }
}

let sweeping = false;
export async function sweepItemIssues() {
  if (sweeping) return { status: 'busy' };
  sweeping = true;
  const stats = { expired: 0, refundsRetried: 0 };
  try {
    const now = new Date();
    const due = await FoodOrder.find({
      orderStatus: 'created',
      $or: [
        { 'itemIssue.status': 'awaiting_customer', 'itemIssue.expiresAt': { $lte: now } },
        { 'itemIssue.status': 'awaiting_payment', 'itemIssue.paymentExpiresAt': { $lte: now } },
      ],
    }).limit(25);
    for (const order of due) {
      if (await expireIfDue(order, now)) stats.expired += 1;
    }

    const stale = new Date(now.getTime() - 60 * 1000);

    // Items were removed but the automatic accept never ran (crash in between): accept now,
    // otherwise the restaurant alerts would treat it as unanswered and cancel it.
    const unaccepted = await FoodOrder.find({
      orderStatus: 'created',
      'itemIssue.status': 'resolved',
      'itemIssue.resolution': { $in: ['removed', 'auto_removed'] },
      'itemIssue.resolvedAt': { $lte: stale },
    }).limit(25);
    for (const order of unaccepted) {
      if (await autoAccept(order, 'Auto-accepted: unavailable items were removed')) stats.accepted = (stats.accepted || 0) + 1;
    }

    // Refunds that never ran (crash) or failed: retry with the same key (never pays twice).
    // After a day a failing refund is left to the admin (it is visible on the order and in finance).
    const giveUp = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const pendingRefunds = await FoodOrder.find({
      itemAdjustments: { $elemMatch: { refundStatus: { $in: ['due', 'failed'] }, at: { $lte: stale, $gte: giveUp } } },
    })
      .select('_id itemAdjustments')
      .limit(25)
      .lean();
    for (const o of pendingRefunds) {
      for (const adj of o.itemAdjustments || []) {
        if (!['due', 'failed'].includes(adj.refundStatus) || !(adj.refundAmount > 0) || !adj.key) continue;
        if (new Date(adj.at) > stale || new Date(adj.at) < giveUp) continue;
        await runAdjustmentRefund(o._id, adj.key, adj.refundAmount);
        stats.refundsRetried += 1;
      }
    }
  } catch (err) {
    logger.error(`[ItemIssue] sweep error: ${err?.message || err}`);
  } finally {
    sweeping = false;
  }
  return stats;
}
