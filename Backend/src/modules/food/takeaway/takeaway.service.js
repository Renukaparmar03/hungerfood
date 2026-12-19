import mongoose from 'mongoose';
import { FoodOrder } from '../orders/models/order.model.js';
import { FoodRestaurant } from '../restaurant/models/restaurant.model.js';
import { FoodBusinessSettings } from '../admin/models/businessSettings.model.js';
import { ValidationError, NotFoundError } from '../../../core/auth/errors.js';
import { logger } from '../../../utils/logger.js';
import { getIO, rooms } from '../../../config/socket.js';
import { creditOrderCashback } from '../orders/services/offer-cashback.service.js';
import {
  buildOrderIdentityFilter,
  generateFourDigitDeliveryOtp,
  haversineKm,
  normalizeOrderForClient,
  notifyOwnersSafely,
  pushStatusHistory,
} from '../orders/services/order.helpers.js';

const MAX_OTP_ATTEMPTS = 5;
const IST = 'Asia/Kolkata';

export const TAKEAWAY_DEFAULTS = Object.freeze({
  instantMinMinutes: 25,
  instantMaxMinutes: 30,
  laterMinMinutes: 60,
  laterMaxMinutes: 180,
  acceptTimeoutMinutes: 5,
  noShowAfterMinutes: 60,
});

/** Takeaway rules from admin business settings (falls back to defaults). */
export async function getTakeawayConfig() {
  const doc = await FoodBusinessSettings.findOne().select('takeaway').lean();
  const t = doc?.takeaway || {};
  const pick = (key) => {
    const n = Math.round(Number(t[key]));
    return Number.isFinite(n) && n > 0 ? n : TAKEAWAY_DEFAULTS[key];
  };
  return {
    instantMinMinutes: pick('instantMinMinutes'),
    instantMaxMinutes: Math.max(pick('instantMaxMinutes'), pick('instantMinMinutes')),
    laterMinMinutes: pick('laterMinMinutes'),
    laterMaxMinutes: Math.max(pick('laterMaxMinutes'), pick('laterMinMinutes') + 1),
    acceptTimeoutMinutes: pick('acceptTimeoutMinutes'),
    noShowAfterMinutes: pick('noShowAfterMinutes'),
  };
}

// ---------- Open / closed ----------

function parseClockToMinutes(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const m = text.match(/^(\d{1,2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  const mer = m[3] ? m[3].toLowerCase() : '';
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  if (h > 24 || min > 59) return null;
  return h * 60 + min;
}

function istParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: IST,
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return {
    weekday: get('weekday').toLowerCase(),
    minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')),
  };
}

/** True when the restaurant's own opening hours cover this moment (no hours set = open). */
export function isWithinOpeningHours(restaurant, at = new Date()) {
  const open = parseClockToMinutes(restaurant?.openingTime);
  const close = parseClockToMinutes(restaurant?.closingTime);
  const { weekday, minutes } = istParts(at);
  const days = Array.isArray(restaurant?.openDays)
    ? restaurant.openDays.map((d) => String(d).trim().toLowerCase().slice(0, 3))
    : [];
  if (days.length > 0 && !days.includes(weekday.slice(0, 3))) return false;
  if (open === null || close === null) return true;
  if (open === close) return true;
  return open < close ? minutes >= open && minutes < close : minutes >= open || minutes < close;
}

export function isRestaurantOpenForTakeaway(restaurant, at = new Date()) {
  return restaurant?.isAcceptingOrders !== false && isWithinOpeningHours(restaurant, at);
}

// ---------- User: list restaurants ----------

export async function listTakeawayRestaurants(query = {}) {
  const lat = Number(query.lat);
  const lng = Number(query.lng);
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng);
  const limit = Math.min(200, Math.max(1, Math.round(Number(query.limit) || 100)));

  const filter = { status: 'approved', takeawayEnabled: true };
  if (query.zoneId && mongoose.Types.ObjectId.isValid(String(query.zoneId))) {
    filter.zoneId = new mongoose.Types.ObjectId(String(query.zoneId));
  }
  if (query.search && String(query.search).trim().length >= 2) {
    const term = String(query.search).trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { restaurantName: { $regex: term, $options: 'i' } },
      { cuisines: { $in: [new RegExp(term, 'i')] } },
    ];
  }

  const docs = await FoodRestaurant.find(filter)
    .select(
      'restaurantName profileImage coverImages cuisines rating totalRatings area city location addressLine1 openingTime closingTime openDays isAcceptingOrders pureVegRestaurant offer',
    )
    .limit(500)
    .lean();
  if (docs.length === 0) return { restaurants: [], total: 0 };

  // Average preparation time from this restaurant's recent orders.
  const ids = docs.map((d) => d._id);
  const prepAgg = await FoodOrder.aggregate([
    { $match: { restaurantId: { $in: ids }, prepTimeMinutes: { $gt: 0 }, createdAt: { $gte: new Date(Date.now() - 30 * 86400000) } } },
    { $group: { _id: '$restaurantId', avg: { $avg: '$prepTimeMinutes' } } },
  ]);
  const prepMap = new Map(prepAgg.map((p) => [String(p._id), Math.round(p.avg)]));
  const config = await getTakeawayConfig();

  const now = new Date();
  const restaurants = docs.map((r) => {
    const coords = r.location?.coordinates;
    let distanceKm = null;
    if (hasPoint && Array.isArray(coords) && coords.length === 2) {
      const d = haversineKm(lat, lng, coords[1], coords[0]);
      distanceKm = Number.isFinite(d) ? Math.round(d * 10) / 10 : null;
    }
    return {
      ...r,
      distanceKm,
      avgPrepMinutes: prepMap.get(String(r._id)) || config.instantMinMinutes,
      isOpen: isRestaurantOpenForTakeaway(r, now),
    };
  });
  restaurants.sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    return (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9);
  });
  return { restaurants: restaurants.slice(0, limit), total: restaurants.length, config };
}

// ---------- Order creation helpers ----------

/**
 * Validates restaurant + timing for a takeaway order. Returns the data stored on the order.
 * Throws a ValidationError (shown to the customer) when the order cannot be taken.
 */
export async function prepareTakeawayOrder(dto, restaurant) {
  if (!restaurant?.takeawayEnabled) {
    throw new ValidationError('This restaurant is not accepting take away orders right now');
  }
  if (restaurant.isAcceptingOrders === false) {
    throw new ValidationError('Restaurant not accepting orders');
  }
  const method = dto.paymentMethod === 'card' ? 'razorpay' : dto.paymentMethod;
  if (!['razorpay', 'wallet'].includes(method)) {
    throw new ValidationError('Take away orders can only be paid online');
  }

  const config = await getTakeawayConfig();
  const mode = dto.takeaway?.mode === 'later' ? 'later' : 'instant';
  const now = Date.now();
  let pickupAt = null;
  let readyBy;

  if (mode === 'instant') {
    if (!isRestaurantOpenForTakeaway(restaurant, new Date(now + config.instantMinMinutes * 60000))) {
      throw new ValidationError('Restaurant is closed right now. Try Pickup Later or order when it opens');
    }
    readyBy = new Date(now + config.instantMinMinutes * 60000);
  } else {
    const at = dto.takeaway?.pickupAt ? new Date(dto.takeaway.pickupAt) : null;
    if (!at || Number.isNaN(at.getTime())) throw new ValidationError('Please choose a pickup time');
    // 1 minute of slack for clock drift between the phone and the server
    const minAt = now + config.laterMinMinutes * 60000 - 60000;
    const maxAt = now + config.laterMaxMinutes * 60000 + 60000;
    if (at.getTime() < minAt || at.getTime() > maxAt) {
      throw new ValidationError(
        `Pickup time must be between ${config.laterMinMinutes} minutes and ${config.laterMaxMinutes} minutes from now`,
      );
    }
    if (!isRestaurantOpenForTakeaway({ ...restaurant, isAcceptingOrders: true }, at)) {
      throw new ValidationError('Restaurant will be closed at the selected pickup time');
    }
    pickupAt = at;
    readyBy = at;
  }

  return {
    config,
    takeaway: {
      mode,
      instantMinMinutes: config.instantMinMinutes,
      instantMaxMinutes: config.instantMaxMinutes,
      pickupAt,
      readyBy,
    },
  };
}

/** Delivery address stored on a takeaway order = the restaurant itself (the schema requires one). */
export function restaurantAsPickupAddress(restaurant, dto) {
  const street =
    [restaurant.addressLine1, restaurant.addressLine2, restaurant.area].filter(Boolean).join(', ') ||
    restaurant.restaurantName ||
    'Restaurant';
  return {
    label: 'Other',
    name: dto.customerName || '',
    fullName: dto.customerName || '',
    street,
    additionalDetails: 'Take away - customer collects from the restaurant',
    city: restaurant.city || restaurant.location?.city || 'NA',
    state: restaurant.state || restaurant.location?.state || 'NA',
    zipCode: restaurant.pincode || '',
    phone: dto.customerPhone || '',
    location: restaurant.location?.coordinates?.length === 2
      ? { type: 'Point', coordinates: restaurant.location.coordinates }
      : undefined,
  };
}

// ---------- Restaurant: accept ----------

/**
 * Sets the ready-by time + customer OTP when the restaurant accepts a takeaway order.
 * Instant: the restaurant has no say - it must be ready within the instant window.
 * Later: the restaurant enters its prep time (must fit before the customer's pickup time).
 */
export async function applyTakeawayAcceptance(order, prepTimeMinutes) {
  const config = await getTakeawayConfig();
  const t = order.takeaway?.toObject?.() || order.takeaway || {};
  const now = Date.now();
  let mins;
  let readyBy;

  if (t.mode === 'later' && t.pickupAt) {
    const pickupAt = new Date(t.pickupAt).getTime();
    mins = Math.min(180, Math.max(1, Math.round(Number(prepTimeMinutes) || 0)));
    if (!Number(prepTimeMinutes)) throw new ValidationError('Enter the preparation time to accept this order');
    const minutesLeft = Math.floor((pickupAt - now) / 60000);
    if (mins > minutesLeft) {
      throw new ValidationError(
        `The customer will collect this order in ${Math.max(0, minutesLeft)} min. Preparation time must be less than that`,
      );
    }
    readyBy = new Date(pickupAt);
  } else {
    mins = Number(t.instantMinMinutes) || config.instantMinMinutes;
    readyBy = new Date(now + mins * 60000);
  }

  order.prepTimeMinutes = mins;
  order.prepStartedAt = new Date(readyBy.getTime() - mins * 60000 > now ? readyBy.getTime() - mins * 60000 : now);
  order.prepReadyBy = readyBy;
  order.takeaway = { ...t, readyBy };
  order.deliveryOtp = generateFourDigitDeliveryOtp();
  order.deliveryVerification = {
    ...(order.deliveryVerification?.toObject?.() || order.deliveryVerification || {}),
    dropOtp: { required: true, verified: false },
    pickupOtp: { required: false, verified: false },
  };
  return { mins, readyBy };
}

// ---------- User: mark arrived at restaurant ----------

/**
 * Customer slides "I'm Reached" at the restaurant.
 * Unlocks OTP display and notifies the restaurant to "Verify & Continue".
 */
export async function markTakeawayCustomerReached(orderId, userId) {
  const identity = buildOrderIdentityFilter(orderId);
  if (!identity) throw new ValidationError('Order id required');
  const order = await FoodOrder.findOne({
    ...identity,
    userId: new mongoose.Types.ObjectId(userId),
    fulfillmentType: 'takeaway',
  }).select('+deliveryOtp');
  if (!order) throw new NotFoundError('Take away order not found');

  if (order.orderStatus === 'delivered') {
    throw new ValidationError('This order is already collected');
  }
  if (!['confirmed', 'preparing', 'ready_for_pickup'].includes(order.orderStatus)) {
    throw new ValidationError('Wait for the restaurant to accept your order first');
  }

  const prev = order.takeaway?.toObject?.() || order.takeaway || {};
  if (!prev.customerReached) {
    order.takeaway = {
      ...prev,
      customerReached: true,
      customerReachedAt: new Date(),
    };
    pushStatusHistory(order, {
      byRole: 'USER',
      byId: userId,
      from: order.orderStatus,
      to: order.orderStatus,
      note: 'Customer reached the restaurant for pickup',
    });
    await order.save();

    await emitTakeawayUpdate(order, {
      title: 'Customer reached for pickup',
      body: `Customer has arrived for order #${order.order_id || order._id}. Tap Verify & Continue to hand over.`,
      notifyRestaurant: true,
    });
  }

  const out = normalizeOrderForClient(order);
  if (order.deliveryOtp && !['delivered', 'cancelled_by_user', 'cancelled_by_restaurant', 'cancelled_by_admin', 'dead'].includes(order.orderStatus)) {
    out.handoverOtp = order.deliveryOtp;
  }
  return out;
}

// ---------- Restaurant: verify handover OTP ----------

export async function verifyTakeawayOtp(orderId, restaurantId, otp) {
  const identity = buildOrderIdentityFilter(orderId);
  if (!identity) throw new ValidationError('Order id required');
  const order = await FoodOrder.findOne({
    ...identity,
    restaurantId: new mongoose.Types.ObjectId(restaurantId),
    fulfillmentType: 'takeaway',
  }).select('+deliveryOtp');
  if (!order) throw new NotFoundError('Take away order not found');

  if (order.orderStatus === 'delivered') throw new ValidationError('This order is already handed over');
  const reached = order.takeaway?.customerReached === true;
  if (order.orderStatus !== 'ready_for_pickup' && !(reached && ['confirmed', 'preparing'].includes(order.orderStatus))) {
    throw new ValidationError('Mark the order as ready (or wait for the customer to arrive) before handing it over');
  }
  const attempts = Number(order.takeaway?.otpAttempts || 0);
  if (attempts >= MAX_OTP_ATTEMPTS) {
    throw new ValidationError('Too many wrong OTP attempts. Please contact support');
  }

  const entered = String(otp || '').trim();
  if (!/^\d{4}$/.test(entered)) throw new ValidationError('Enter the 4-digit OTP');
  if (entered !== String(order.deliveryOtp || '').trim()) {
    order.takeaway = { ...(order.takeaway?.toObject?.() || order.takeaway || {}), otpAttempts: attempts + 1 };
    await order.save();
    throw new ValidationError(`Wrong OTP. ${Math.max(0, MAX_OTP_ATTEMPTS - attempts - 1)} attempts left`);
  }

  const from = order.orderStatus;
  order.orderStatus = 'delivered';
  order.takeaway = { ...(order.takeaway?.toObject?.() || order.takeaway || {}), handedOverAt: new Date() };
  order.deliveryVerification = {
    ...(order.deliveryVerification?.toObject?.() || order.deliveryVerification || {}),
    dropOtp: { required: true, verified: true },
  };
  pushStatusHistory(order, {
    byRole: 'RESTAURANT',
    byId: restaurantId,
    from,
    to: 'delivered',
    note: 'Take away order handed over (OTP verified)',
  });
  await order.save();

  try {
    await creditOrderCashback(order);
  } catch (err) {
    logger.warn(`[Takeaway] cashback credit failed for ${order._id}: ${err?.message || err}`);
  }
  await emitTakeawayUpdate(order, {
    title: 'Order collected',
    body: `Thanks for collecting order #${order.order_id || order._id}. Enjoy your meal!`,
  });
  return normalizeOrderForClient(order);
}

async function emitTakeawayUpdate(order, { title, body, notifyRestaurant = false }) {
  try {
    const io = getIO();
    if (io) {
      const payload = {
        orderMongoId: order._id?.toString?.(),
        orderId: order._id.toString(),
        orderStatus: order.orderStatus,
        fulfillmentType: 'takeaway',
        customerReached: order.takeaway?.customerReached === true,
        title,
        message: body,
      };
      io.to(rooms.restaurant(order.restaurantId)).emit('order_status_update', payload);
      io.to(rooms.user(order.userId)).emit('order_status_update', payload);
    }
    const target = notifyRestaurant
      ? [{ ownerType: 'RESTAURANT', ownerId: order.restaurantId }]
      : [{ ownerType: 'USER', ownerId: order.userId }];
    await notifyOwnersSafely(target, {
      title,
      body,
      image: 'https://i.ibb.co/3m2Yh7r/Tuggo-Brand-Image.png',
      data: {
        type: 'order_status_update',
        orderId: order._id.toString(),
        orderMongoId: order._id.toString(),
        orderStatus: String(order.orderStatus || ''),
        link: notifyRestaurant ? '/food/restaurant/takeaway' : `/food/user/takeaway/order/${order._id.toString()}`,
      },
    });
  } catch (err) {
    logger.warn(`[Takeaway] notify failed for ${order._id}: ${err?.message || err}`);
  }
}

// ---------- Restaurant: toggle ----------

export async function setTakeawayEnabled(restaurantId, enabled) {
  if (!restaurantId) throw new ValidationError('Invalid restaurant id');
  const doc = await FoodRestaurant.findByIdAndUpdate(
    restaurantId,
    { $set: { takeawayEnabled: Boolean(enabled) } },
    { new: true, select: 'takeawayEnabled restaurantName' },
  ).lean();
  if (!doc) throw new NotFoundError('Restaurant not found');
  return { takeawayEnabled: doc.takeawayEnabled === true };
}

export async function getTakeawayEnabled(restaurantId) {
  const doc = await FoodRestaurant.findById(restaurantId).select('takeawayEnabled').lean();
  if (!doc) throw new NotFoundError('Restaurant not found');
  return { takeawayEnabled: doc.takeawayEnabled === true };
}

// ---------- Background jobs ----------

let polling = false;

/**
 * 1) Paid takeaway orders the restaurant never accepted -> auto-cancel + refund.
 * 2) Orders accepted but never collected (no-show) -> closed with NO refund.
 */
export async function pollTakeawayOrders() {
  if (polling) return;
  polling = true;
  try {
    const config = await getTakeawayConfig();
    const now = Date.now();

    // 1. Unaccepted
    const { autoCancelUnresponsiveOrder } = await import('../orders/services/order.service.js');
    const stale = await FoodOrder.find({
      fulfillmentType: 'takeaway',
      orderStatus: 'created',
      updatedAt: { $lte: new Date(now - config.acceptTimeoutMinutes * 60000) },
      $or: [{ 'payment.status': { $in: ['paid', 'authorized', 'captured'] } }, { 'payment.method': 'wallet' }],
    })
      .select('_id')
      .limit(50)
      .lean();
    for (const o of stale) {
      try {
        await autoCancelUnresponsiveOrder(
          o._id,
          `Restaurant did not accept the take away order within ${config.acceptTimeoutMinutes} minutes`,
        );
      } catch (err) {
        logger.error(`[Takeaway] auto-cancel failed for ${o._id}: ${err?.message || err}`);
      }
    }

    // 2. No-show
    const cutoff = new Date(now - config.noShowAfterMinutes * 60000);
    const late = await FoodOrder.find({
      fulfillmentType: 'takeaway',
      orderStatus: { $in: ['confirmed', 'preparing', 'ready_for_pickup'] },
      prepReadyBy: { $lte: cutoff },
    })
      .select('_id')
      .limit(50)
      .lean();
    for (const o of late) {
      try {
        await closeAsNoShow(o._id);
      } catch (err) {
        logger.error(`[Takeaway] no-show close failed for ${o._id}: ${err?.message || err}`);
      }
    }
  } catch (err) {
    logger.error(`[Takeaway] poll error: ${err?.message || err}`);
  } finally {
    polling = false;
  }
}

async function closeAsNoShow(orderMongoId) {
  const order = await FoodOrder.findOneAndUpdate(
    { _id: orderMongoId, fulfillmentType: 'takeaway', orderStatus: { $in: ['confirmed', 'preparing', 'ready_for_pickup'] } },
    {
      $set: {
        orderStatus: 'delivered',
        'takeaway.noShow': true,
        'takeaway.noShowAt': new Date(),
      },
      $push: {
        statusHistory: {
          at: new Date(),
          byRole: 'SYSTEM',
          to: 'delivered',
          note: 'No-show: customer did not collect the take away order. No refund.',
        },
      },
    },
    { new: true },
  );
  if (!order) return;
  await emitTakeawayUpdate(order, {
    title: 'Order not collected',
    body: `Order #${order.order_id || order._id} was not collected in time and has been closed. As the food was already prepared, this order is not refundable.`,
  });
}
