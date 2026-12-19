import mongoose from 'mongoose';
import {
    FoodRescue,
    RIDER_HOLDING_STATUSES,
    ON_SALE_STATUSES,
    SALE_ROUND_STATUSES,
    FINAL_STATUSES
} from '../models/rescue.model.js';
import { FoodOrder } from '../../orders/models/order.model.js';
import { FoodTransaction } from '../../orders/models/foodTransaction.model.js';
import { FoodUser } from '../../../../core/users/user.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { DeliveryBonusTransaction } from '../../admin/models/deliveryBonusTransaction.model.js';
import { FoodRestaurantAdjustment } from '../../restaurant/models/foodRestaurantAdjustment.model.js';
import { ValidationError, ForbiddenError, NotFoundError } from '../../../../core/auth/errors.js';
import { logger } from '../../../../utils/logger.js';
import { getIO, rooms } from '../../../../config/socket.js';
import { withTransaction, sessionOpts } from '../../../../utils/dbTransaction.js';
import { round2, percentOf, toPaise } from '../../../../utils/money.js';
import { buildPaginatedResult, buildPaginationOptions } from '../../../../utils/helpers.js';
import { notifyAdminsSafely } from '../../../../core/notifications/firebase.service.js';
import { createInboxNotifications } from '../../../../core/notifications/notification.service.js';
import * as financeService from '../../orders/services/finance.service.js';
import * as foodTransactionService from '../../orders/services/foodTransaction.service.js';
import * as userWalletService from '../../user/services/userWallet.service.js';
import * as dispatchService from '../../orders/services/order-dispatch.service.js';
import { createRazorpayOrder, getRazorpayKeyId, isRazorpayConfigured } from '../../orders/helpers/razorpay.helper.js';
import {
    buildOrderIdentityFilter,
    haversineKm,
    notifyOwnerSafely,
    notifyOwnersSafely,
    normalizeOrderForClient
} from '../../orders/services/order.helpers.js';
import {
    getRescueSettings,
    computeCancellationFee,
    computeRescuePrice,
    hasHub
} from './rescueSettings.service.js';

/**
 * FOOD RESCUE
 *
 * A customer cancels AFTER the rider picked the food up:
 *   1. a cancellation fee (admin setting) is kept, the rest is refunded
 *   2. the restaurant still gets its full share, the rider gets pickup pay (admin settings)
 *   3. the food is offered, at a discount, to users near the rider (radius widens tier by tier)
 *   4. first user to accept + pay gets it; the SAME rider delivers it (a new "sale" order)
 *   5. nobody buys it in time -> rider drops it at the hub -> it is sold from the hub
 *      ("Refresh Food"), a rider picks it up there -> otherwise expired -> donated / discarded
 *
 * Every state change is a conditional update ("only if the rescue is still in state X"), so
 * double clicks, two users accepting at once, retries and the sweep can never apply twice.
 */

const CANCELLABLE_AFTER_PICKUP = ['picked_up', 'reached_drop'];
const ACTIVE_CLAIM_STATUSES = ['claimed', 'hub_claimed'];
const DAY_MS = 24 * 60 * 60 * 1000;
const ORDER_LINK = (id) => `/food/user/orders/${id}`;
const DEALS_LINK = '/food/user/rescue';

const oid = (value) => {
    if (value instanceof mongoose.Types.ObjectId) return value;
    if (value?._id) return oid(value._id);
    return new mongoose.Types.ObjectId(String(value));
};
const sameId = (a, b) => a != null && b != null && String(a?._id || a) === String(b?._id || b);
const minutes = (n) => Number(n) * 60 * 1000;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

function codedError(message, code, status = 400) {
    const err = status === 404 ? new NotFoundError(message) : status === 403 ? new ForbiddenError(message) : new ValidationError(message);
    err.code = code;
    return err;
}

function timelineEntry(status, note = '', byRole = 'SYSTEM', byId = null) {
    return { at: new Date(), status, note, byRole, byId: byId ? oid(byId) : null };
}

function point(lat, lng) {
    const a = num(lat);
    const b = num(lng);
    if (a === null || b === null || (a === 0 && b === 0)) return null;
    return { lat: a, lng: b };
}

function distanceKm(from, to) {
    if (!from || !to) return null;
    const d = haversineKm(from.lat, from.lng, to.lat, to.lng);
    return Number.isFinite(d) ? Math.round(d * 100) / 100 : null;
}

function emit(room, event, payload) {
    try {
        const io = getIO();
        if (io) io.to(room).emit(event, payload);
    } catch (err) {
        logger.warn(`[Rescue] socket emit ${event} failed: ${err?.message || err}`);
    }
}

function addressText(address = {}) {
    return [address.street, address.additionalDetails, address.city, address.state, address.zipCode]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(', ');
}

function itemsSummary(items = []) {
    if (!items.length) return 'Food';
    const first = `${items[0].quantity > 1 ? `${items[0].quantity}x ` : ''}${items[0].name}`;
    return items.length > 1 ? `${first} + ${items.length - 1} more` : first;
}

// =========================================================================================
// Views (what each app gets to see)
// =========================================================================================

function saleWindowMs(settings) {
    return minutes(Math.max(1, Number(settings?.offerWindowMinutes) || 6));
}

/** End of the sale round running now (rolled forward if the sweep has not caught up yet). */
function currentRoundEndsAt(rescue, settings) {
    const ends = rescue.sale?.roundEndsAt ? new Date(rescue.sale.roundEndsAt).getTime() : null;
    if (!ends) return null;
    const now = Date.now();
    if (ends > now) return new Date(ends);
    const w = saleWindowMs(settings);
    return new Date(ends + Math.ceil((now - ends + 1) / w) * w);
}

/**
 * Tell users about a deal: socket toast for open apps, push, and an entry in their
 * notification inbox (bell). Each user is told once per deal (offer.notifiedUserIds).
 */
async function announceDeal(rescue, userIds, settings, { minsLeft = null, note = '' } = {}) {
    if (!userIds.length) return;
    await FoodRescue.updateOne(
        { _id: rescue._id },
        {
            $addToSet: { 'offer.notifiedUserIds': { $each: userIds } },
            $inc: { 'offer.notifiedCount': userIds.length },
            ...(note ? { $push: { timeline: timelineEntry(rescue.status, note) } } : {})
        }
    );
    const view = userView(rescue, { settings });
    for (const id of userIds) emit(rooms.user(id), 'rescue_offer', view);
    const title = `🔥 Food on High Sale: ₹${rescue.price} only!`;
    const body = `${itemsSummary(rescue.items)} from ${rescue.restaurantName || 'a nearby restaurant'} — worth ₹${rescue.originalFoodValue}, now ₹${rescue.price}. Fresh and nearby.${minsLeft ? ` Offer ends in ${minsLeft} min!` : ' Grab it before it is gone!'}`;
    const link = `${DEALS_LINK}?deal=${String(rescue._id)}`;
    void notifyOwnersSafely(
        userIds.map((id) => ({ ownerType: 'USER', ownerId: id })),
        { title, body, data: { type: 'food_rescue_offer', rescueId: String(rescue._id), link } }
    );
    await createInboxNotifications({
        notifications: userIds.map((id) => ({
            ownerType: 'USER',
            ownerId: id,
            title,
            message: body,
            link,
            category: 'food_sale',
            source: 'FOOD_SALE',
            metadata: { rescueId: String(rescue._id), rescueCode: rescue.rescueCode }
        }))
    }).catch((err) => logger.warn(`[Rescue] inbox write failed for ${rescue._id}: ${err?.message || err}`));
}

/** Users near the food's sale point (the hub, else where the order was cancelled). */
function salePoint(rescue, settings) {
    return point(rescue.hub?.lat ?? settings?.hub?.lat, rescue.hub?.lng ?? settings?.hub?.lng)
        || point(rescue.origin?.lat, rescue.origin?.lng);
}

/**
 * Next timed sale round ("timer reset"): runs while the food is going to / sitting at the hub,
 * until the admin stops the sale or the shelf life ends. New nearby users are told about it.
 */
async function startNextSaleRound(rescue, settings, note = '') {
    if (!SALE_ROUND_STATUSES.includes(rescue.status) || rescue.sale?.stoppedAt) return null;
    if (new Date(rescue.expiresAt).getTime() <= Date.now()) return null;
    const round = Number(rescue.sale?.round) || 0;
    const now = new Date();
    const rolled = await FoodRescue.findOneAndUpdate(
        { _id: rescue._id, status: rescue.status, 'sale.stoppedAt': null, 'sale.round': round === 0 ? { $in: [0, null] } : round },
        {
            $set: {
                'sale.startedAt': rescue.sale?.startedAt || now,
                'sale.round': round + 1,
                'sale.roundEndsAt': new Date(now.getTime() + saleWindowMs(settings))
            },
            $push: { timeline: timelineEntry(rescue.status, note || `Sale round ${round + 1} started (no buyer in the last round)`) }
        },
        { new: true }
    ).select('+offer.notifiedUserIds');
    if (!rolled) return null;

    const center = salePoint(rolled, settings);
    const radius = Number(settings.hubDeliveryRadiusKm) || 15;
    const exclude = [rolled.originalUserId, ...(rolled.offer?.notifiedUserIds || []), ...(await usersBlockedFromDeals())];
    const userIds = await findNearbyUserIds(center, radius, exclude, settings.maxUsersPerTier);
    await announceDeal(rolled, userIds, settings, {
        minsLeft: Math.max(1, Math.round(saleWindowMs(settings) / 60000)),
        note: userIds.length ? `Sale round ${rolled.sale.round}: offered to ${userIds.length} new user(s) within ${radius} km` : ''
    });
    return FoodRescue.findById(rolled._id);
}

/** For buyers: no personal data of the customer who cancelled, no rider identity. */
function userView(rescue, { userId = null, userPoint = null, settings = null } = {}) {
    const isHub = ['at_hub', 'hub_claimed', 'hub_assigned'].includes(rescue.status);
    const from = isHub ? point(rescue.hub?.lat, rescue.hub?.lng) : point(rescue.origin?.lat, rescue.origin?.lng);
    const claimedByMe = userId && sameId(rescue.claim?.userId, userId);
    return {
        id: String(rescue._id),
        rescueCode: rescue.rescueCode,
        source: isHub ? 'hub' : 'rider',
        status: rescue.status,
        restaurantName: rescue.restaurantName,
        items: (rescue.items || []).map((i) => ({
            name: i.name,
            variantName: i.variantName,
            quantity: i.quantity,
            isVeg: i.isVeg,
            image: i.image
        })),
        originalPrice: rescue.originalFoodValue,
        price: rescue.price,
        deliveryFee: rescue.deliveryFee,
        total: round2((rescue.price || 0) + (rescue.deliveryFee || 0)),
        discountPercent: rescue.discountPercent,
        distanceKm: distanceKm(from, userPoint),
        // Live offer: one countdown. Sale rounds (to_hub / at_hub): the countdown restarts every
        // saleWindowSeconds until someone buys or the admin stops the sale.
        offerEndsAt: SALE_ROUND_STATUSES.includes(rescue.status) || isHub
            ? currentRoundEndsAt(rescue, settings)
            : rescue.offer?.endsAt || null,
        saleWindowSeconds: SALE_ROUND_STATUSES.includes(rescue.status) || isHub ? saleWindowMs(settings) / 1000 : null,
        saleRound: rescue.sale?.round || 0,
        expiresAt: rescue.expiresAt,
        hubName: isHub ? rescue.hub?.name || settings?.hub?.name || 'Our store' : '',
        claimedByMe: Boolean(claimedByMe),
        paymentExpiresAt: claimedByMe ? rescue.claim?.expiresAt || null : null,
        claimOrderId: claimedByMe && rescue.claim?.orderId ? String(rescue.claim.orderId) : null,
        saleOrderId: userId && sameId(rescue.buyerUserId, userId) && rescue.saleOrderId ? String(rescue.saleOrderId) : null
    };
}

/** For the rider holding the food. */
function riderView(rescue, settings) {
    const tiers = settings?.offerRadiusTiersKm || [];
    return {
        id: String(rescue._id),
        rescueCode: rescue.rescueCode,
        status: rescue.status,
        originalOrderCode: rescue.originalOrderCode,
        restaurantName: rescue.restaurantName,
        items: (rescue.items || []).map((i) => ({ name: i.name, variantName: i.variantName, quantity: i.quantity, isVeg: i.isVeg })),
        offer: {
            endsAt: rescue.offer?.endsAt || null,
            tier: rescue.offer?.tier || 0,
            tiers: tiers.length,
            radiusKm: tiers[Math.max(0, (rescue.offer?.tier || 1) - 1)] || null,
            notifiedCount: rescue.offer?.notifiedCount || 0
        },
        paymentExpiresAt: ACTIVE_CLAIM_STATUSES.includes(rescue.status) ? rescue.claim?.expiresAt || null : null,
        hub: {
            name: rescue.hub?.name || settings?.hub?.name || '',
            address: rescue.hub?.address || settings?.hub?.address || '',
            phone: rescue.hub?.phone || settings?.hub?.phone || '',
            lat: rescue.hub?.lat ?? settings?.hub?.lat ?? null,
            lng: rescue.hub?.lng ?? settings?.hub?.lng ?? null,
            configured: hasHub(settings) || (rescue.hub?.lat != null && rescue.hub?.lng != null)
        },
        expiresAt: rescue.expiresAt,
        earnings: {
            cancelPay: rescue.finance?.riderCancelPay || 0,
            hubDropPay: rescue.status === 'to_hub' ? settings?.hubDropPay || 0 : rescue.finance?.riderHubPay || 0
        },
        saleOrderId: rescue.saleOrderId ? String(rescue.saleOrderId) : null,
        updatedAt: rescue.updatedAt
    };
}

function notifyRider(rescue, settings, { title, body, type = 'food_rescue_update' } = {}) {
    if (!rescue?.riderId) return;
    const view = riderView(rescue, settings);
    emit(rooms.delivery(rescue.riderId), 'rescue_update', view);
    if (title) {
        void notifyOwnerSafely(
            { ownerType: 'DELIVERY_PARTNER', ownerId: rescue.riderId },
            {
                title,
                body,
                data: { type, rescueId: String(rescue._id), status: rescue.status, link: '/delivery' }
            }
        );
    }
}

// =========================================================================================
// 1. Customer cancels after pickup
// =========================================================================================

async function loadCancelContext(orderId, userId) {
    const identity = buildOrderIdentityFilter(orderId);
    if (!identity) throw new ValidationError('Order id required');
    const order = await FoodOrder.findOne({ ...identity, userId: oid(userId) });
    if (!order) throw new NotFoundError('Order not found');
    const [settings, tx] = await Promise.all([
        getRescueSettings(),
        FoodTransaction.findOne({ orderId: order._id }).lean()
    ]);
    return { order, settings, tx };
}

function evaluateCancelAfterPickup({ order, settings, tx }) {
    const deny = (code, message) => ({ allowed: false, code, message });
    if (!settings.enabled) return deny('RESCUE_DISABLED', 'This order can no longer be cancelled because it has already been picked up.');
    if (order.rescue?.isRescue) return deny('RESCUE_ORDER', 'Food Rescue orders cannot be cancelled.');
    if (order.cancelAfterPickup?.at) return deny('ALREADY_CANCELLED', 'This order is already cancelled.');
    if (!CANCELLABLE_AFTER_PICKUP.includes(order.orderStatus)) {
        return deny('NOT_PICKED_UP', 'Cancellation with a fee is only possible after the rider has picked up your order.');
    }
    if (order.deliveryVerification?.dropOtp?.verified) {
        return deny('HANDOVER_DONE', 'The order is being handed over to you and can no longer be cancelled.');
    }
    const method = String(tx?.paymentMethod || order.payment?.method || 'cash').toLowerCase();
    if (method === 'cash' || method === 'razorpay_qr') {
        return deny('COD_NOT_ALLOWED', 'Cash on delivery orders cannot be cancelled after pickup.');
    }
    if (!tx || tx.status !== financeService.TX_STATUS.CAPTURED) {
        return deny('NOT_PAID', 'Your payment is not confirmed yet, so this order cannot be cancelled now.');
    }
    if (['open', 'under_review'].includes(tx.dispute?.status)) {
        return deny('DISPUTED', 'This payment is under dispute. Please contact support.');
    }
    if (!order.dispatch?.deliveryPartnerId) {
        return deny('NO_RIDER', 'This order cannot be cancelled right now. Please contact support.');
    }
    const paid = Math.max(0, round2((tx.amounts?.totalCustomerPaid || 0) - (Number(tx.refundedPaise) || 0) / 100));
    const { fee, refund } = computeCancellationFee(settings, paid);
    return { allowed: true, paid, fee, refund, paymentMethod: method };
}

async function recentCancellationsCount(userId) {
    return FoodOrder.countDocuments({
        userId: oid(userId),
        'cancelAfterPickup.at': { $gte: new Date(Date.now() - DAY_MS) }
    });
}

/**
 * A user who cancelled a picked-up order sees no Food Rescue deals for 24 hours after that
 * cancellation (none at all, not only their own food), so cancel-then-buy-cheap does not pay.
 * Returns when the block ends, or null if the user is not blocked.
 */
async function dealsBlockedUntil(userId) {
    const last = await FoodOrder.findOne({
        userId: oid(userId),
        'cancelAfterPickup.at': { $gte: new Date(Date.now() - DAY_MS) }
    })
        .sort({ 'cancelAfterPickup.at': -1 })
        .select('cancelAfterPickup.at')
        .lean();
    return last ? new Date(new Date(last.cancelAfterPickup.at).getTime() + DAY_MS) : null;
}

/** Users still inside their 24-hour block (left out of deal notifications). */
async function usersBlockedFromDeals() {
    return FoodOrder.distinct('userId', { 'cancelAfterPickup.at': { $gte: new Date(Date.now() - DAY_MS) } });
}

async function checkDailyLimit(userId, settings) {
    const max = Number(settings.maxCancellationsPerUserPerDay) || 0;
    if (max <= 0) return null;
    const count = await recentCancellationsCount(userId);
    if (count >= max) {
        return {
            code: 'DAILY_LIMIT',
            message: `You can cancel at most ${max} picked-up order${max > 1 ? 's' : ''} in 24 hours. Please contact support.`
        };
    }
    return null;
}

/** What cancelling now would cost. The app shows this before the customer confirms. */
export async function quoteCancelAfterPickup(orderId, userId) {
    const ctx = await loadCancelContext(orderId, userId);
    const result = evaluateCancelAfterPickup(ctx);
    if (result.allowed) {
        const limit = await checkDailyLimit(userId, ctx.settings);
        if (limit) return { allowed: false, ...limit };
    }
    if (!result.allowed) return result;
    return {
        allowed: true,
        orderId: String(ctx.order._id),
        paidAmount: result.paid,
        cancellationFee: result.fee,
        refundAmount: result.refund,
        paymentMethod: result.paymentMethod,
        refundDestinations: result.paymentMethod === 'wallet' ? ['wallet'] : ['wallet', 'source'],
        feeRule: {
            type: ctx.settings.cancellationFeeType,
            value: ctx.settings.cancellationFeeValue,
            minimum: ctx.settings.minCancellationFee
        },
        message: result.refund > 0
            ? `₹${result.fee} will be charged as cancellation fee and ₹${result.refund} will be refunded.`
            : `The full amount of ₹${result.fee} will be charged as cancellation fee. No refund.`
    };
}

/** Where the food is right now: the rider's last known position (else the restaurant). */
async function resolveFoodLocation(order) {
    const c = order.lastRiderLocation?.coordinates;
    if (Array.isArray(c) && c.length >= 2) {
        const p = point(c[1], c[0]);
        if (p) return p;
    }
    if (order.dispatch?.deliveryPartnerId) {
        const partner = await FoodDeliveryPartner.findById(order.dispatch.deliveryPartnerId).select('lastLat lastLng').lean();
        const p = point(partner?.lastLat, partner?.lastLng);
        if (p) return p;
    }
    const restaurant = await FoodRestaurant.findById(order.restaurantId).select('location').lean();
    const rc = restaurant?.location?.coordinates;
    if (Array.isArray(rc) && rc.length >= 2) return point(rc[1], rc[0]);
    return null;
}

async function createRescueFromOrder(order, { settings, fee, refund, paymentMethod, reason }) {
    const existing = await FoodRescue.findOne({ originalOrderId: order._id });
    if (existing) return existing;

    const restaurant = await FoodRestaurant.findById(order.restaurantId).select('restaurantName name').lean();
    const pricing = order.pricing || {};
    const foodValue = round2((Number(pricing.subtotal) || 0) + (Number(pricing.packagingFee) || 0));
    const { price, discountPercent } = computeRescuePrice(settings, foodValue);
    const pickedUpAt = order.deliveryState?.pickedUpAt || new Date();
    const expiresAt = new Date(new Date(pickedUpAt).getTime() + minutes(settings.foodShelfLifeMinutes));
    const origin = await resolveFoodLocation(order);

    try {
        return await FoodRescue.create({
            status: 'offering',
            originalOrderId: order._id,
            originalOrderCode: order.order_id || String(order._id),
            originalUserId: order.userId,
            restaurantId: order.restaurantId,
            restaurantName: restaurant?.restaurantName || restaurant?.name || '',
            zoneId: order.zoneId || null,
            items: (order.items || []).map((i) => ({
                itemId: i.itemId,
                name: i.name,
                variantName: i.variantName || '',
                quantity: i.quantity,
                price: i.price,
                isVeg: i.isVeg !== false,
                image: i.image || ''
            })),
            originalFoodValue: foodValue,
            originalTotal: Number(pricing.total) || 0,
            price,
            deliveryFee: round2(settings.rescueDeliveryFee),
            discountPercent,
            pickedUpAt,
            expiresAt,
            riderId: order.dispatch?.deliveryPartnerId || null,
            origin: origin || {},
            finance: {
                paymentMethod,
                cancellationFee: fee,
                refundAmount: refund.amount,
                refundStatus: refund.status
            },
            cancelReason: String(reason || '').slice(0, 300),
            timeline: [timelineEntry('offering', `Order #${order.order_id || order._id} cancelled by customer after pickup`, 'USER', order.userId)]
        });
    } catch (err) {
        if (err?.code === 11000) return FoodRescue.findOne({ originalOrderId: order._id });
        throw err;
    }
}

/** Restaurant still gets its full share for food it already prepared. Exactly once. */
async function creditRestaurantForCancelledOrder(rescue, tx, settings) {
    if (!settings.payRestaurantOnCancel) return 0;
    const share = round2(tx?.amounts?.restaurantShare || 0);
    if (share <= 0) return 0;
    const claimed = await FoodRescue.findOneAndUpdate(
        { _id: rescue._id, 'finance.restaurantCredited': { $ne: true } },
        { $set: { 'finance.restaurantCredited': true, 'finance.restaurantCredit': share } },
        { new: true }
    );
    if (!claimed) return 0;
    try {
        await FoodRestaurantAdjustment.create({
            restaurantId: rescue.restaurantId,
            type: 'credit',
            amount: share,
            reason: `Food Rescue: order #${rescue.originalOrderCode} was cancelled by the customer after pickup. Full share paid.`,
            adminNote: `rescue:${rescue._id}`
        });
        return share;
    } catch (err) {
        await FoodRescue.updateOne({ _id: rescue._id }, { $set: { 'finance.restaurantCredited': false } });
        logger.error(`[Rescue] restaurant credit failed for ${rescue._id}: ${err?.message || err}`);
        return 0;
    }
}

/** Rider keeps (a share of) the earning of the cancelled order. Exactly once (unique transactionId). */
async function payRider(rescue, { kind, amount, reference }) {
    const value = round2(amount);
    if (!rescue.riderId || value <= 0) return 0;
    const flag = kind === 'cancel' ? 'finance.riderCancelPaid' : 'finance.riderHubPaid';
    const amountField = kind === 'cancel' ? 'finance.riderCancelPay' : 'finance.riderHubPay';
    try {
        await DeliveryBonusTransaction.create({
            deliveryPartnerId: rescue.riderId,
            transactionId: `RSQ-${kind === 'cancel' ? 'PICKUP' : 'HUB'}-${rescue._id}`,
            amount: value,
            reference
        });
    } catch (err) {
        if (err?.code !== 11000) {
            logger.error(`[Rescue] rider ${kind} pay failed for ${rescue._id}: ${err?.message || err}`);
            return 0;
        }
    }
    await FoodRescue.updateOne({ _id: rescue._id }, { $set: { [flag]: true, [amountField]: value } });
    return value;
}

/**
 * Customer cancels a picked-up, paid order. Charges the admin-set fee, refunds the rest,
 * pays restaurant + rider, and puts the food up for rescue.
 */
export async function cancelOrderAfterPickup(orderId, userId, { reason = '', expectedFee, refundDestination = 'wallet' } = {}) {
    const ctx = await loadCancelContext(orderId, userId);
    const quote = evaluateCancelAfterPickup(ctx);
    if (!quote.allowed) throw codedError(quote.message, quote.code);
    const limit = await checkDailyLimit(userId, ctx.settings);
    if (limit) throw codedError(limit.message, limit.code);
    if (expectedFee !== undefined && expectedFee !== null && expectedFee !== '' && toPaise(expectedFee) !== toPaise(quote.fee)) {
        throw codedError(`The cancellation fee is now ₹${quote.fee}. Please review and confirm again.`, 'FEE_CHANGED');
    }

    const { order, settings, tx } = ctx;
    const now = new Date();
    const from = order.orderStatus;
    const cleanReason = String(reason || '').trim().slice(0, 300);

    // 1. Claim the cancellation (a delivery completing at the same moment cannot also win)
    const cancelled = await FoodOrder.findOneAndUpdate(
        {
            _id: order._id,
            orderStatus: { $in: CANCELLABLE_AFTER_PICKUP },
            'deliveryVerification.dropOtp.verified': { $ne: true },
            'cancelAfterPickup.at': { $exists: false }
        },
        {
            $set: {
                orderStatus: 'cancelled_by_user',
                cancelAfterPickup: { at: now, fee: quote.fee, refundAmount: quote.refund, rescueId: null }
            },
            $push: {
                statusHistory: {
                    at: now,
                    byRole: 'USER',
                    byId: oid(userId),
                    from,
                    to: 'cancelled_by_user',
                    note: `Cancelled after pickup (fee ₹${quote.fee}).${cleanReason ? ` Reason: ${cleanReason}` : ''}`
                }
            }
        },
        { new: true }
    );
    if (!cancelled) throw codedError('This order can no longer be cancelled.', 'STATE_CHANGED');

    // 2. Money: keep the fee, refund the rest (idempotent per order)
    const actor = { role: 'USER', id: userId };
    let refund = { status: 'none', amount: 0, destination: '' };
    if (quote.refund > 0) {
        const destination = quote.paymentMethod === 'wallet' ? 'wallet' : (refundDestination === 'source' ? 'source' : 'wallet');
        try {
            const result = await financeService.refundOrder(order._id, {
                destination,
                amount: quote.refund,
                reason: `Cancelled after pickup — ₹${quote.fee} cancellation fee kept`,
                actor,
                source: 'cancel_after_pickup',
                idempotencyKey: `cap:${order._id}`
            });
            refund = { status: result.status, amount: quote.refund, destination: result.destination };
        } catch (err) {
            logger.error(`[Rescue] refund after pickup-cancel failed for ${order._id}: ${err?.message || err}`);
            refund = { status: 'failed', amount: quote.refund, destination };
        }
    }
    await financeService.recordHistory(order._id, 'cancellation_fee_retained', {
        note: `Customer cancelled after pickup; ₹${quote.fee} kept as cancellation fee`,
        actor,
        amount: quote.fee,
        ref: `cancellation_fee:${order._id}`
    }).catch(() => {});

    // 3. The food goes to rescue
    const rescue = await createRescueFromOrder(cancelled, {
        settings,
        fee: quote.fee,
        refund,
        paymentMethod: quote.paymentMethod,
        reason: cleanReason
    });
    await FoodOrder.updateOne({ _id: order._id }, { $set: { 'cancelAfterPickup.rescueId': rescue._id } });

    // 4. Payouts (each exactly once)
    await creditRestaurantForCancelledOrder(rescue, tx, settings);
    const riderPay = percentOf(Number(order.riderEarning) || 0, Number(settings.riderCancelPayPercent) || 0);
    await payRider(rescue, {
        kind: 'cancel',
        amount: riderPay,
        reference: `Food Rescue: pickup pay for cancelled order #${rescue.originalOrderCode}`
    });

    // 5. Tell everyone
    const orderCode = order.order_id || String(order._id);
    const refundText = refund.amount > 0
        ? (refund.status === 'failed'
            ? ` Your refund of ₹${refund.amount} could not be completed automatically; our team will resolve it.`
            : refund.destination === 'wallet'
                ? ` ₹${refund.amount} has been refunded to your wallet.`
                : ` ₹${refund.amount} will be refunded to your original payment method in 5-7 working days.`)
        : '';
    await notifyOwnerSafely(
        { ownerType: 'USER', ownerId: userId },
        {
            title: 'Order cancelled',
            body: `Order #${orderCode} was cancelled after pickup. Cancellation fee: ₹${quote.fee}.${refundText}`,
            data: { type: 'order_cancelled', orderId: String(order._id), orderMongoId: String(order._id), link: ORDER_LINK(order._id) }
        }
    );
    await notifyOwnerSafely(
        { ownerType: 'RESTAURANT', ownerId: order.restaurantId },
        {
            title: 'Order cancelled after pickup',
            body: `Order #${orderCode} was cancelled by the customer after pickup. Your payout for this order is safe.`,
            data: { type: 'order_cancelled', orderId: String(order._id), orderMongoId: String(order._id) }
        }
    );
    const statusPayload = {
        orderMongoId: String(order._id),
        orderId: String(order._id),
        orderStatus: 'cancelled_by_user',
        cancelledAfterPickup: true,
        rescueId: String(rescue._id),
        message: `Order #${orderCode} was cancelled by the customer after pickup.`
    };
    emit(rooms.user(userId), 'order_status_update', statusPayload);
    emit(rooms.restaurant(order.restaurantId), 'order_status_update', statusPayload);
    emit(rooms.delivery(order.dispatch.deliveryPartnerId), 'order_status_update', statusPayload);

    // 6. Offer it to nearby users
    const fresh = await FoodRescue.findById(rescue._id);
    if (fresh?.status === 'offering') {
        if (new Date(fresh.expiresAt).getTime() <= Date.now()) {
            await sendToHub(fresh, 'Food is past its shelf life');
        } else {
            await startOffering(fresh, settings);
        }
    }

    const finalOrder = await FoodOrder.findById(order._id).lean();
    return {
        order: normalizeOrderForClient(finalOrder),
        cancellationFee: quote.fee,
        refund
    };
}

// =========================================================================================
// 2. Offering to nearby users
// =========================================================================================

async function findNearbyUserIds(center, radiusKm, excludeIds = [], limit = 200) {
    if (!center || !(radiusKm > 0)) return [];
    const sphere = { $centerSphere: [[center.lng, center.lat], radiusKm / 6378.1] };
    const users = await FoodUser.find({
        _id: { $nin: excludeIds.map(oid) },
        isActive: { $ne: false },
        $or: [
            { 'lastKnownLocation.coordinates': { $geoWithin: sphere } },
            { 'addresses.location.coordinates': { $geoWithin: sphere } }
        ]
    })
        .select('_id')
        .limit(limit)
        .lean();
    return users.map((u) => u._id);
}

async function startOffering(rescue, settings) {
    const now = new Date();
    const endsAt = new Date(now.getTime() + minutes(settings.offerWindowMinutes));
    const started = await FoodRescue.findOneAndUpdate(
        { _id: rescue._id, status: 'offering', 'offer.startedAt': null },
        { $set: { 'offer.startedAt': now, 'offer.endsAt': endsAt, 'offer.tier': 0 } },
        { new: true }
    );
    if (!started) return;
    notifyRider(started, settings, {
        title: 'Order cancelled — please hold the food',
        body: `The customer cancelled order #${started.originalOrderCode}. Your pickup pay is safe. Please wait a few minutes while we find a nearby buyer.`,
        type: 'food_rescue_hold'
    });
    await broadcastTier(started, 1, settings);
}

async function broadcastTier(rescue, tier, settings) {
    const tiers = settings.offerRadiusTiersKm;
    if (tier < 1 || tier > tiers.length) return null;
    const now = Date.now();
    const offerEnds = new Date(rescue.offer?.endsAt || now).getTime();
    const tierMs = Math.max(30 * 1000, Math.floor(minutes(settings.offerWindowMinutes) / tiers.length));
    const tierEndsAt = new Date(tier === tiers.length ? offerEnds : Math.min(offerEnds, now + tierMs));

    // Claim this tier (one sweep / request wins)
    const claimed = await FoodRescue.findOneAndUpdate(
        { _id: rescue._id, status: 'offering', 'offer.tier': tier - 1 },
        { $set: { 'offer.tier': tier, 'offer.tierEndsAt': tierEndsAt } },
        { new: true }
    ).select('+offer.notifiedUserIds');
    if (!claimed) return null;

    const center = point(claimed.origin?.lat, claimed.origin?.lng);
    const exclude = [claimed.originalUserId, ...(claimed.offer?.notifiedUserIds || []), ...(await usersBlockedFromDeals())];
    const userIds = await findNearbyUserIds(center, tiers[tier - 1], exclude, settings.maxUsersPerTier);

    if (userIds.length) {
        await announceDeal(claimed, userIds, settings, {
            minsLeft: Math.max(1, Math.round((offerEnds - Date.now()) / 60000)),
            note: `Offered to ${userIds.length} user(s) within ${tiers[tier - 1]} km`
        });
    } else {
        await FoodRescue.updateOne(
            { _id: claimed._id },
            { $push: { timeline: timelineEntry('offering', `No users found within ${tiers[tier - 1]} km`) } }
        );
    }
    notifyRider(await FoodRescue.findById(claimed._id), settings);
    return claimed;
}

// =========================================================================================
// 3. Hub
// =========================================================================================

async function sendToHub(rescue, note, { startSale = true } = {}) {
    const settings = await getRescueSettings();
    const hub = settings.hub || {};
    const moved = await FoodRescue.findOneAndUpdate(
        { _id: rescue._id, status: 'offering' },
        {
            $set: {
                status: 'to_hub',
                'hub.name': hub.name || 'Food Rescue Hub',
                'hub.address': hub.address || '',
                'hub.phone': hub.phone || '',
                'hub.lat': hub.lat ?? null,
                'hub.lng': hub.lng ?? null,
                'hub.sentAt': new Date()
            },
            $push: { timeline: timelineEntry('to_hub', note || 'No buyer found in time') }
        },
        { new: true }
    );
    if (!moved) return null;
    notifyRider(moved, settings, {
        title: 'Drop the food at the hub',
        body: hasHub(settings)
            ? `No buyer found. Please drop the food at ${hub.name || 'the hub'}${hub.address ? `, ${hub.address}` : ''}. You will get ₹${settings.hubDropPay} for the drop.`
            : 'No buyer found. Please contact support for where to drop the food.',
        type: 'food_rescue_to_hub'
    });
    if (!hasHub(settings)) {
        void notifyAdminsSafely({
            title: 'Food Rescue: hub not set up',
            body: `Rescue ${moved.rescueCode} needs a hub, but no hub location is configured. Set it in Food Rescue settings.`,
            data: { type: 'food_rescue_admin', rescueId: String(moved._id), link: '/admin/food/food-rescue' }
        });
    }
    // Nobody bought it live: keep it on sale in timed rounds while it goes to the hub
    if (startSale && !moved.sale?.stoppedAt) {
        return (await startNextSaleRound(moved, settings, 'On sale while going to the hub (round 1)')) || moved;
    }
    return moved;
}

/** Rider confirms the food was handed over at the hub (photo proof). */
export async function confirmHubDrop(rescueId, riderId, { photoUrl = '' } = {}) {
    const settings = await getRescueSettings();
    const rescue = await FoodRescue.findById(rescueId);
    if (!rescue) throw new NotFoundError('Rescue not found');
    if (!sameId(rescue.riderId, riderId)) throw new ForbiddenError('This rescue is not assigned to you');
    if (rescue.status !== 'to_hub') throw codedError('This food is not waiting for a hub drop.', 'STATE_CHANGED');

    const photo = String(photoUrl || '').trim();
    if (!photo) throw new ValidationError('Please upload a photo of the food at the hub');
    const expired = new Date(rescue.expiresAt).getTime() <= Date.now();
    const stopped = Boolean(rescue.sale?.stoppedAt);
    const nextStatus = expired || stopped ? 'expired' : 'at_hub';
    const dropped = await FoodRescue.findOneAndUpdate(
        { _id: rescue._id, status: 'to_hub' },
        {
            $set: { status: nextStatus, 'hub.droppedAt': new Date(), 'hub.dropPhotoUrl': photo },
            $push: { timeline: timelineEntry(nextStatus, expired ? 'Dropped at hub (shelf life over)' : stopped ? 'Dropped at hub (sale stopped by admin)' : 'Dropped at hub, still on sale', 'DELIVERY_PARTNER', riderId) }
        },
        { new: true }
    );
    if (!dropped) throw codedError('This food is not waiting for a hub drop.', 'STATE_CHANGED');

    await payRider(dropped, {
        kind: 'hub',
        amount: settings.hubDropPay,
        reference: `Food Rescue: hub drop for ${dropped.rescueCode}`
    });
    const fresh = await FoodRescue.findById(dropped._id);
    notifyRider(fresh, settings);
    void notifyAdminsSafely({
        title: expired ? 'Food Rescue: expired food at hub' : 'Food Rescue: new food at hub',
        body: `${fresh.rescueCode}: ${itemsSummary(fresh.items)} was dropped at the hub${expired ? ' after its shelf life. Please dispose of it.' : ' and is now on sale.'}`,
        data: { type: 'food_rescue_admin', rescueId: String(fresh._id), link: '/admin/food/food-rescue' }
    });
    return riderView(fresh, settings);
}

// =========================================================================================
// 4. Buying (claim -> pay -> sale order)
// =========================================================================================

function normalizeBuyerAddress(address) {
    const a = address || {};
    const coords = a.location?.coordinates;
    let lng = Array.isArray(coords) ? num(coords[0]) : null;
    let lat = Array.isArray(coords) ? num(coords[1]) : null;
    if (lat === null || lng === null) {
        lat = num(a.latitude ?? a.lat);
        lng = num(a.longitude ?? a.lng);
    }
    const p = point(lat, lng);
    if (!p) throw new ValidationError('Please choose a delivery address with a map location');
    const street = String(a.street || a.address || a.formattedAddress || '').trim();
    if (!street) throw new ValidationError('Delivery address is required');
    return {
        point: p,
        doc: {
            label: ['Home', 'Office', 'Other'].includes(a.label) ? a.label : 'Other',
            name: String(a.name || a.fullName || '').trim(),
            fullName: String(a.fullName || a.name || '').trim(),
            street,
            additionalDetails: String(a.additionalDetails || '').trim(),
            city: String(a.city || '').trim() || 'NA',
            state: String(a.state || '').trim() || 'NA',
            zipCode: String(a.zipCode || a.pincode || '').trim(),
            phone: String(a.phone || '').trim(),
            location: { type: 'Point', coordinates: [p.lng, p.lat] }
        }
    };
}

async function riderLivePoint(rescue) {
    if (rescue.riderId) {
        const partner = await FoodDeliveryPartner.findById(rescue.riderId).select('lastLat lastLng lastLocationAt').lean();
        const p = point(partner?.lastLat, partner?.lastLng);
        if (p) return p;
    }
    return point(rescue.origin?.lat, rescue.origin?.lng);
}

async function razorpayPayloadFor(order) {
    const rzOrderId = order?.payment?.razorpay?.orderId;
    if (!rzOrderId) return null;
    return {
        key: getRazorpayKeyId(),
        orderId: rzOrderId,
        amount: Math.round((order.pricing?.total || 0) * 100),
        currency: 'INR'
    };
}

/** Puts a lapsed / abandoned claim back on sale and closes its unpaid order. */
async function releaseClaim(rescue, note, { byRole = 'SYSTEM', byId = null } = {}) {
    const claimStatus = rescue.status;
    if (!ACTIVE_CLAIM_STATUSES.includes(claimStatus)) return null;
    const returnTo = rescue.claim?.returnTo || (claimStatus === 'hub_claimed' ? 'at_hub' : 'offering');
    const claimOrderId = rescue.claim?.orderId;
    const claimUserId = rescue.claim?.userId;

    const released = await FoodRescue.findOneAndUpdate(
        { _id: rescue._id, status: claimStatus, 'claim.orderId': claimOrderId },
        {
            $set: { status: returnTo, claim: { userId: null, orderId: null, claimedAt: null, expiresAt: null, returnTo: '' } },
            $inc: { lapsedClaims: 1 },
            $push: { timeline: timelineEntry(returnTo, note, byRole, byId) }
        },
        { new: true }
    );
    if (!released) return null;

    if (claimOrderId) {
        const now = new Date();
        const closed = await FoodOrder.findOneAndUpdate(
            { _id: claimOrderId, orderStatus: 'created', 'payment.status': { $ne: 'paid' } },
            {
                $set: { orderStatus: 'cancelled_by_user' },
                $push: { statusHistory: { at: now, byRole, from: 'created', to: 'cancelled_by_user', note: `Food Rescue: ${note}` } }
            }
        );
        if (closed) {
            // A payment that still arrives later is refunded automatically (afterOnlinePaymentCaptured)
            await financeService.expireUnpaidOnlineOrder(claimOrderId, { reason: `Food Rescue: ${note}` }).catch(() => {});
        }
    }
    if (claimUserId) {
        emit(rooms.user(claimUserId), 'rescue_update', { id: String(released._id), status: released.status, released: true });
        if (byRole === 'SYSTEM') {
            void notifyOwnerSafely(
                { ownerType: 'USER', ownerId: claimUserId },
                {
                    title: 'Sale deal released',
                    body: 'Your payment was not completed in time, so the deal was released for others.',
                    data: { type: 'food_rescue_released', rescueId: String(released._id), link: DEALS_LINK }
                }
            );
        }
    }
    notifyRider(released, await getRescueSettings());
    return released;
}

/**
 * A user accepts a rescue deal. The deal is reserved for them for the payment window.
 * Calling again while the reservation is open returns the same payment (retry after closing
 * the payment screen).
 */
export async function claimRescue(rescueId, userId, { address, paymentMethod } = {}) {
    const settings = await getRescueSettings();
    if (!settings.enabled) throw codedError('Food on High Sale is not available right now.', 'RESCUE_DISABLED');
    if (!mongoose.isValidObjectId(rescueId)) throw new NotFoundError('Deal not found');

    let rescue = await FoodRescue.findById(rescueId);
    if (!rescue) throw new NotFoundError('Deal not found');
    rescue = (await advanceRescue(rescue, settings)) || rescue;

    // Resume an open reservation of this user
    if (ACTIVE_CLAIM_STATUSES.includes(rescue.status) && sameId(rescue.claim?.userId, userId)) {
        const pending = await FoodOrder.findById(rescue.claim.orderId).lean();
        if (pending && pending.orderStatus === 'created') {
            return {
                order: normalizeOrderForClient(pending),
                razorpay: await razorpayPayloadFor(pending),
                deal: userView(rescue, { userId, settings }),
                paymentExpiresAt: rescue.claim.expiresAt
            };
        }
    }

    if (!ON_SALE_STATUSES.includes(rescue.status)) {
        throw codedError('Sorry, this deal was just taken by someone else.', 'RESCUE_TAKEN', 409);
    }
    if (rescue.sale?.stoppedAt) {
        throw codedError('This deal has ended.', 'RESCUE_EXPIRED', 409);
    }
    if (sameId(rescue.originalUserId, userId)) {
        throw codedError('You cannot buy back an order you cancelled.', 'OWN_ORDER', 403);
    }
    if (await dealsBlockedUntil(userId)) {
        throw codedError('Food on High Sale deals are not available for 24 hours after you cancel a picked-up order.', 'RECENT_CANCEL', 403);
    }
    if (new Date(rescue.expiresAt).getTime() <= Date.now()) {
        throw codedError('This deal has expired.', 'RESCUE_EXPIRED', 409);
    }
    const otherClaim = await FoodRescue.exists({ _id: { $ne: rescue._id }, 'claim.userId': oid(userId), status: { $in: ACTIVE_CLAIM_STATUSES } });
    if (otherClaim) throw codedError('Please finish or cancel your other Food Rescue payment first.', 'CLAIM_OPEN');

    const method = ['card', 'online', 'razorpay'].includes(String(paymentMethod || '').toLowerCase())
        ? 'razorpay'
        : String(paymentMethod || '').toLowerCase();
    if (!['razorpay', 'wallet'].includes(method)) {
        throw new ValidationError('Sale deals can only be paid online or from the wallet');
    }
    if (method === 'razorpay' && !isRazorpayConfigured()) {
        throw new ValidationError('Online payment is not available right now. Please use your wallet.');
    }

    const buyer = normalizeBuyerAddress(address);
    const fromHub = rescue.status === 'at_hub';
    const fromPoint = fromHub ? point(rescue.hub?.lat, rescue.hub?.lng) : await riderLivePoint(rescue);
    const km = distanceKm(fromPoint, buyer.point);
    const maxKm = fromHub || rescue.status === 'to_hub'
        ? Number(settings.hubDeliveryRadiusKm) || 15
        : (settings.offerRadiusTiersKm[settings.offerRadiusTiersKm.length - 1] || 8) * 1.2;
    if (km === null) throw new ValidationError('Could not work out the delivery distance for this deal');
    if (km > maxKm) throw codedError(`This deal is too far from your address (${km} km).`, 'TOO_FAR');

    const user = await FoodUser.findById(userId).select('name phone').lean();
    const { getRiderEarning } = await import('../../orders/services/order.service.js');
    const riderEarning = Math.max(0, Number(await getRiderEarning(km)) || 0);
    const total = round2(rescue.price + rescue.deliveryFee);
    const orderObjectId = new mongoose.Types.ObjectId();
    const now = new Date();
    const claimStatus = fromHub ? 'hub_claimed' : 'claimed';

    // Reserve the deal: exactly one user wins
    const reserved = await FoodRescue.findOneAndUpdate(
        {
            _id: rescue._id,
            status: rescue.status,
            expiresAt: { $gt: now },
            originalUserId: { $ne: oid(userId) },
            'sale.stoppedAt': null
        },
        {
            $set: {
                status: claimStatus,
                claim: {
                    userId: oid(userId),
                    orderId: orderObjectId,
                    claimedAt: now,
                    expiresAt: new Date(now.getTime() + minutes(settings.paymentWindowMinutes)),
                    returnTo: rescue.status
                }
            },
            $push: { timeline: timelineEntry(claimStatus, `Accepted by a user (${method}), waiting for payment`, 'USER', userId) }
        },
        { new: true }
    );
    if (!reserved) throw codedError('Sorry, this deal was just taken by someone else.', 'RESCUE_TAKEN', 409);

    const undoReservation = async (why) => {
        await FoodRescue.findOneAndUpdate(
            { _id: reserved._id, status: claimStatus, 'claim.orderId': orderObjectId },
            {
                $set: { status: rescue.status, claim: { userId: null, orderId: null, claimedAt: null, expiresAt: null, returnTo: '' } },
                $push: { timeline: timelineEntry(rescue.status, `Reservation undone: ${why}`) }
            }
        );
    };

    const pricing = {
        subtotal: rescue.originalFoodValue,
        tax: 0,
        packagingFee: 0,
        deliveryFee: rescue.deliveryFee,
        platformFee: 0,
        surgeCharge: 0,
        discount: round2(Math.max(0, rescue.originalFoodValue - rescue.price)),
        couponCode: 'FOOD_RESCUE',
        total,
        currency: 'INR'
    };
    const payment = {
        method,
        status: method === 'wallet' ? 'paid' : 'created',
        amountDue: total,
        razorpay: {},
        qr: {}
    };

    let razorpay = null;
    try {
        if (method === 'razorpay') {
            const amountPaise = Math.round(total * 100);
            if (amountPaise < 100) throw new ValidationError('Amount too low for online payment');
            const rz = await createRazorpayOrder(amountPaise, 'INR', orderObjectId.toString());
            payment.razorpay = { orderId: rz.id, paymentId: '', signature: '' };
            razorpay = { key: getRazorpayKeyId(), orderId: rz.id, amount: rz.amount, currency: rz.currency || 'INR' };
        }

        const order = new FoodOrder({
            _id: orderObjectId,
            userId: oid(userId),
            restaurantId: rescue.restaurantId,
            zoneId: rescue.zoneId || undefined,
            items: rescue.items.map((i) => ({
                itemId: i.itemId || 'rescue',
                name: i.name,
                variantName: i.variantName || '',
                price: i.price,
                quantity: i.quantity,
                isVeg: i.isVeg,
                image: i.image || ''
            })),
            deliveryAddress: buyer.doc,
            customerName: buyer.doc.fullName || user?.name || '',
            customerPhone: buyer.doc.phone || user?.phone || '',
            pricing,
            payment,
            orderStatus: 'created',
            dispatch: { modeAtCreation: 'auto', status: 'unassigned' },
            statusHistory: [{ at: now, byRole: 'USER', byId: oid(userId), from: '', to: 'created', note: `Food Rescue order (${rescue.rescueCode})` }],
            sendCutlery: false,
            riderEarning,
            deliveryDistanceKm: km,
            platformProfit: Math.max(0, round2(total - riderEarning)),
            deliveryVerification: {
                pickupOtp: { required: false, verified: !fromHub },
                dropOtp: { required: false, verified: false }
            },
            rescue: {
                isRescue: true,
                rescueId: rescue._id,
                source: fromHub ? 'hub' : 'rider',
                pickup: fromHub
                    ? { name: rescue.hub?.name || 'Food Rescue Hub', address: rescue.hub?.address || '', phone: rescue.hub?.phone || '', lat: rescue.hub?.lat, lng: rescue.hub?.lng }
                    : undefined,
                originalPrice: rescue.originalFoodValue
            }
        });

        await withTransaction(async (session) => {
            try {
                await order.save(sessionOpts(session));
                if (method === 'wallet') {
                    await userWalletService.deductWalletBalance(
                        userId,
                        total,
                        `Food Rescue order #${order.order_id || order._id}`,
                        { orderId: order._id },
                        { session }
                    );
                }
                await foodTransactionService.createInitialTransaction(order.toObject(), { session });
            } catch (err) {
                if (!session) await FoodOrder.deleteOne({ _id: order._id }).catch(() => {});
                throw err;
            }
        });

        if (method === 'wallet') {
            await activateRescueSale(order._id);
        }

        const savedOrder = await FoodOrder.findById(order._id).lean();
        const latest = await FoodRescue.findById(rescue._id);
        return {
            order: normalizeOrderForClient(savedOrder),
            razorpay,
            deal: userView(latest, { userId, settings }),
            paymentExpiresAt: method === 'wallet' ? null : reserved.claim.expiresAt
        };
    } catch (err) {
        await undoReservation(err?.message || 'order could not be created');
        throw err;
    }
}

/** User gives up a deal they accepted but have not paid. */
export async function releaseClaimByUser(rescueId, userId) {
    const rescue = await FoodRescue.findById(rescueId);
    if (!rescue) throw new NotFoundError('Deal not found');
    if (!ACTIVE_CLAIM_STATUSES.includes(rescue.status) || !sameId(rescue.claim?.userId, userId)) {
        return { released: false };
    }
    const order = rescue.claim?.orderId ? await FoodOrder.findById(rescue.claim.orderId).select('payment orderStatus').lean() : null;
    if (order?.payment?.status === 'paid') return { released: false, paid: true };
    const released = await releaseClaim(rescue, 'Released by the user', { byRole: 'USER', byId: userId });
    return { released: Boolean(released) };
}

async function refundAndCloseSaleOrder(order, note) {
    const now = new Date();
    const closed = await FoodOrder.findOneAndUpdate(
        { _id: order._id, orderStatus: { $nin: ['delivered', 'cancelled_by_user', 'cancelled_by_admin', 'cancelled_by_restaurant'] } },
        {
            $set: { orderStatus: 'cancelled_by_admin' },
            $push: { statusHistory: { at: now, byRole: 'SYSTEM', from: order.orderStatus, to: 'cancelled_by_admin', note } }
        }
    );
    if (!closed) return;
    try {
        await financeService.settleCancellation(order._id, { reason: note, actor: { role: 'SYSTEM' }, refundDestination: 'source', source: 'rescue_unavailable' });
    } catch (err) {
        logger.error(`[Rescue] refund of unavailable deal ${order._id} failed: ${err?.message || err}`);
    }
    void notifyOwnerSafely(
        { ownerType: 'USER', ownerId: order.userId },
        {
            title: 'Sale deal unavailable',
            body: 'Sorry, this deal was no longer available when your payment arrived. Your full payment will be refunded.',
            data: { type: 'order_cancelled', orderId: String(order._id), orderMongoId: String(order._id), link: ORDER_LINK(order._id) }
        }
    );
}

/**
 * The buyer's payment is in. Turns the reservation into a sale:
 *   rider deal -> the same rider delivers right away (order starts as picked_up)
 *   hub deal   -> order is ready at the hub and goes to normal rider dispatch (pickup = hub)
 * Called by the wallet path and by afterOnlinePaymentCaptured (verify API / webhook).
 * Returns true when the order was a rescue order (handled here).
 */
export async function activateRescueSale(orderInput) {
    const order = await FoodOrder.findById(orderInput?._id || orderInput);
    if (!order?.rescue?.isRescue) return false;
    const settings = await getRescueSettings();
    const fromHub = order.rescue.source === 'hub';
    const now = new Date();

    const won = await FoodRescue.findOneAndUpdate(
        { _id: order.rescue.rescueId, status: fromHub ? 'hub_claimed' : 'claimed', 'claim.orderId': order._id },
        {
            $set: {
                status: fromHub ? 'hub_assigned' : 'assigned',
                saleOrderId: order._id,
                buyerUserId: order.userId,
                soldFrom: fromHub ? 'hub' : 'rider',
                soldAt: now,
                'finance.saleAmount': order.pricing?.total || 0,
                'claim.expiresAt': null
            },
            $push: { timeline: timelineEntry(fromHub ? 'hub_assigned' : 'assigned', `Paid ₹${order.pricing?.total || 0}. Sale order #${order.order_id || order._id}`, 'USER', order.userId) }
        },
        { new: true }
    );

    if (!won) {
        // Reservation lapsed / deal gone before the money arrived -> give it all back
        await refundAndCloseSaleOrder(order, 'Food Rescue deal was no longer available when the payment arrived');
        return true;
    }

    const orderCode = order.order_id || String(order._id);
    if (!fromHub) {
        const riderId = won.riderId;
        const from = order.orderStatus;
        order.orderStatus = 'picked_up';
        order.dispatch = {
            ...(order.dispatch?.toObject?.() || order.dispatch || {}),
            status: 'accepted',
            deliveryPartnerId: riderId,
            assignedAt: now,
            acceptedAt: now
        };
        order.deliveryState = {
            ...(order.deliveryState?.toObject?.() || order.deliveryState || {}),
            currentPhase: 'en_route_to_delivery',
            status: 'picked_up',
            pickedUpAt: now
        };
        order.statusHistory.push({ at: now, byRole: 'SYSTEM', from, to: 'picked_up', note: 'Food Rescue: food is already with the rider' });
        await order.save();
        await foodTransactionService.updateTransactionRider(order._id, riderId).catch(() => {});

        notifyRider(won, settings, {
            title: 'Food rescued! Deliver it now',
            body: `A buyer paid for the food from order #${won.originalOrderCode}. Deliver it as order #${orderCode}. You earn ₹${order.riderEarning || 0}.`,
            type: 'food_rescue_sold'
        });
        emit(rooms.delivery(riderId), 'order_status_update', {
            orderMongoId: String(order._id),
            orderId: String(order._id),
            orderStatus: 'picked_up',
            rescue: true
        });
        void notifyOwnerSafely(
            { ownerType: 'USER', ownerId: order.userId },
            {
                title: 'Your rescued meal is on the way! 🍱',
                body: `Order #${orderCode} is already with the rider and heading to you.`,
                data: { type: 'order_status_update', orderId: String(order._id), orderMongoId: String(order._id), orderStatus: 'picked_up', link: ORDER_LINK(order._id) }
            }
        );
    } else {
        const from = order.orderStatus;
        order.orderStatus = 'ready_for_pickup';
        order.statusHistory.push({ at: now, byRole: 'SYSTEM', from, to: 'ready_for_pickup', note: 'Food Rescue: ready at the hub' });
        await order.save();
        void notifyOwnerSafely(
            { ownerType: 'USER', ownerId: order.userId },
            {
                title: 'Food Rescue order confirmed 🍱',
                body: `Order #${orderCode} is ready at our hub. A rider will pick it up shortly.`,
                data: { type: 'order_status_update', orderId: String(order._id), orderMongoId: String(order._id), orderStatus: 'ready_for_pickup', link: ORDER_LINK(order._id) }
            }
        );
        try {
            await dispatchService.tryAutoAssign(order._id);
        } catch (err) {
            logger.warn(`[Rescue] dispatch from hub failed for ${order._id}: ${err?.message || err}`);
        }
    }
    emit(rooms.user(order.userId), 'order_status_update', {
        orderMongoId: String(order._id),
        orderId: String(order._id),
        orderStatus: order.orderStatus
    });
    void notifyAdminsSafely({
        title: 'Food Rescue: sold',
        body: `${won.rescueCode} sold ${fromHub ? 'from the hub' : 'by the rider'} for ₹${order.pricing?.total || 0}.`,
        data: { type: 'food_rescue_admin', rescueId: String(won._id), link: '/admin/food/food-rescue' }
    });
    return true;
}

/** Sale order delivered -> the rescue is complete. */
export async function markRescueDelivered(orderInput) {
    const order = orderInput?.rescue ? orderInput : await FoodOrder.findById(orderInput).select('rescue order_id').lean();
    if (!order?.rescue?.isRescue || !order.rescue.rescueId) return;
    await FoodRescue.updateOne(
        { _id: order.rescue.rescueId, status: { $in: ['assigned', 'hub_assigned'] }, saleOrderId: order._id },
        {
            $set: { status: 'delivered', deliveredAt: new Date() },
            $push: { timeline: timelineEntry('delivered', `Sale order #${order.order_id || order._id} delivered`) }
        }
    );
}

// =========================================================================================
// 5. Time-based steps (sweep + on every read)
// =========================================================================================

/** Moves a rescue on if a timer ran out. Safe to call any number of times. */
export async function advanceRescue(rescueInput, settingsInput = null) {
    let rescue = rescueInput;
    if (!rescue) return null;
    const settings = settingsInput || (await getRescueSettings());
    const now = Date.now();
    const foodExpired = new Date(rescue.expiresAt).getTime() <= now;

    if (ACTIVE_CLAIM_STATUSES.includes(rescue.status) && rescue.claim?.expiresAt && new Date(rescue.claim.expiresAt).getTime() <= now) {
        const order = rescue.claim.orderId ? await FoodOrder.findById(rescue.claim.orderId).select('payment').lean() : null;
        if (order?.payment?.status !== 'paid') {
            rescue = (await releaseClaim(rescue, 'Payment not completed in time')) || (await FoodRescue.findById(rescue._id));
        }
    }

    if (rescue?.status === 'offering') {
        const tierOver = rescue.offer?.tierEndsAt && new Date(rescue.offer.tierEndsAt).getTime() <= now;
        const offerOver = rescue.offer?.endsAt && new Date(rescue.offer.endsAt).getTime() <= now;
        if (foodExpired) {
            rescue = (await sendToHub(rescue, 'Food is past its shelf life')) || rescue;
        } else if (!rescue.offer?.startedAt) {
            await startOffering(rescue, settings);
            rescue = await FoodRescue.findById(rescue._id);
        } else if (offerOver || (tierOver && (rescue.offer?.tier || 0) >= settings.offerRadiusTiersKm.length)) {
            rescue = (await sendToHub(rescue, 'No buyer found in time')) || rescue;
        } else if (tierOver) {
            await broadcastTier(rescue, (rescue.offer?.tier || 0) + 1, settings);
            rescue = await FoodRescue.findById(rescue._id);
        }
    }

    // Sale round over with no buyer -> reset the timer (next round)
    if (rescue && SALE_ROUND_STATUSES.includes(rescue.status) && !rescue.sale?.stoppedAt && !foodExpired) {
        const roundEnds = rescue.sale?.roundEndsAt ? new Date(rescue.sale.roundEndsAt).getTime() : 0;
        if (roundEnds <= now) {
            const full = rescue.offer?.notifiedUserIds ? rescue : await FoodRescue.findById(rescue._id);
            rescue = (await startNextSaleRound(full || rescue, settings)) || rescue;
        }
    }

    if (rescue?.status === 'at_hub' && foodExpired) {
        const expired = await FoodRescue.findOneAndUpdate(
            { _id: rescue._id, status: 'at_hub' },
            { $set: { status: 'expired' }, $push: { timeline: timelineEntry('expired', 'Shelf life over at the hub') } },
            { new: true }
        );
        if (expired) {
            rescue = expired;
            void notifyAdminsSafely({
                title: 'Food Rescue: food expired at hub',
                body: `${expired.rescueCode} (${itemsSummary(expired.items)}) is past its shelf life. Please donate or discard it.`,
                data: { type: 'food_rescue_admin', rescueId: String(expired._id), link: '/admin/food/food-rescue' }
            });
        }
    }
    return rescue;
}

let sweeping = false;
/** Runs every ~20 s from the scheduler. */
export async function sweepRescues() {
    if (sweeping) return { skipped: true };
    sweeping = true;
    try {
        const now = new Date();
        const due = await FoodRescue.find({
            $or: [
                { status: 'offering', 'offer.tierEndsAt': { $lte: now } },
                { status: 'offering', 'offer.startedAt': null },
                { status: 'offering', expiresAt: { $lte: now } },
                { status: { $in: ACTIVE_CLAIM_STATUSES }, 'claim.expiresAt': { $lte: now } },
                { status: 'at_hub', expiresAt: { $lte: now } },
                {
                    status: { $in: SALE_ROUND_STATUSES },
                    'sale.stoppedAt': null,
                    expiresAt: { $gt: now },
                    $or: [{ 'sale.roundEndsAt': null }, { 'sale.roundEndsAt': { $lte: now } }]
                }
            ]
        }).limit(100);
        if (!due.length) return { processed: 0 };
        const settings = await getRescueSettings();
        for (const rescue of due) {
            try {
                await advanceRescue(rescue, settings);
            } catch (err) {
                logger.error(`[Rescue] sweep failed for ${rescue._id}: ${err?.message || err}`);
            }
        }
        return { processed: due.length };
    } finally {
        sweeping = false;
    }
}

// =========================================================================================
// 6. Reads
// =========================================================================================

async function resolveUserPoint(userId, query = {}) {
    const p = point(query.lat ?? query.latitude, query.lng ?? query.longitude);
    if (p) return p;
    const user = await FoodUser.findById(userId).select('lastKnownLocation addresses').lean();
    const lc = user?.lastKnownLocation?.coordinates;
    if (Array.isArray(lc) && lc.length >= 2) {
        const q = point(lc[1], lc[0]);
        if (q) return q;
    }
    const lp = point(user?.lastKnownLocation?.latitude, user?.lastKnownLocation?.longitude);
    if (lp) return lp;
    const addr = (user?.addresses || []).find((a) => a.isDefault) || (user?.addresses || [])[0];
    const ac = addr?.location?.coordinates;
    if (Array.isArray(ac) && ac.length >= 2) return point(ac[1], ac[0]);
    return null;
}

/** Deals a user can buy right now: live ones near them + hub stock ("Refresh Food"). */
export async function listDealsForUser(userId, query = {}) {
    const settings = await getRescueSettings();
    if (!settings.enabled) return { enabled: false, live: [], hub: [], myClaim: null };
    const userPoint = await resolveUserPoint(userId, query);
    const now = new Date();
    const blockedUntil = await dealsBlockedUntil(userId);

    const [liveRaw, hubRaw, myClaimRaw] = await Promise.all([
        blockedUntil ? [] : FoodRescue.find({ status: 'offering', expiresAt: { $gt: now }, originalUserId: { $ne: oid(userId) } }).select('+offer.notifiedUserIds').sort({ createdAt: -1 }).limit(50),
        blockedUntil ? [] : FoodRescue.find({ status: { $in: SALE_ROUND_STATUSES }, 'sale.stoppedAt': null, expiresAt: { $gt: now }, originalUserId: { $ne: oid(userId) } }).select('+offer.notifiedUserIds').sort({ expiresAt: 1 }).limit(100),
        FoodRescue.findOne({ 'claim.userId': oid(userId), status: { $in: ACTIVE_CLAIM_STATUSES } })
    ]);

    const tiers = settings.offerRadiusTiersKm;
    const live = [];
    for (const raw of liveRaw) {
        // Users we already notified always see the deal: they were matched on a saved address
        // or last known location, which can differ from where the app is opened now.
        const wasNotified = (raw.offer?.notifiedUserIds || []).some((id) => sameId(id, userId));
        const r = (await advanceRescue(raw, settings)) || raw;
        if (r.status !== 'offering') continue;
        const radius = tiers[Math.max(0, (r.offer?.tier || 1) - 1)] || tiers[tiers.length - 1];
        const view = userView(r, { userId, userPoint, settings });
        if (!wasNotified && (view.distanceKm === null || view.distanceKm > radius * 1.35)) continue;
        live.push(view);
    }
    // Timed sale rounds (going to / at the hub): shown to users near the hub and to anyone notified
    const hub = [];
    const saleRadiusKm = (Number(settings.hubDeliveryRadiusKm) || 15) * 1.35;
    for (const raw of hubRaw) {
        const wasNotified = (raw.offer?.notifiedUserIds || []).some((id) => sameId(id, userId));
        const r = (await advanceRescue(raw, settings)) || raw;
        if (!SALE_ROUND_STATUSES.includes(r.status) || r.sale?.stoppedAt) continue;
        const km = distanceKm(salePoint(r, settings), userPoint);
        if (!wasNotified && userPoint && km !== null && km > saleRadiusKm) continue;
        hub.push(userView(r, { userId, userPoint, settings }));
    }
    let myClaim = null;
    if (myClaimRaw) {
        const r = (await advanceRescue(myClaimRaw, settings)) || myClaimRaw;
        if (ACTIVE_CLAIM_STATUSES.includes(r.status) && sameId(r.claim?.userId, userId)) myClaim = userView(r, { userId, userPoint, settings });
    }
    return {
        enabled: true,
        live,
        hub,
        myClaim,
        blockedUntil,
        hubName: settings.hub?.name || 'Food Rescue Hub',
        hubDeliveryRadiusKm: settings.hubDeliveryRadiusKm,
        serverTime: new Date().toISOString()
    };
}

export async function getDealForUser(rescueId, userId, query = {}) {
    if (!mongoose.isValidObjectId(rescueId)) throw new NotFoundError('Deal not found');
    const settings = await getRescueSettings();
    const raw = await FoodRescue.findById(rescueId);
    if (!raw || sameId(raw.originalUserId, userId)) throw new NotFoundError('Deal not found');
    if (await dealsBlockedUntil(userId)) throw new NotFoundError('Deal not found');
    const rescue = (await advanceRescue(raw, settings)) || raw;
    const userPoint = await resolveUserPoint(userId, query);
    return userView(rescue, { userId, userPoint, settings });
}

/** Rescues the rider is currently holding (waiting / payment pending / going to hub). */
export async function getRiderRescues(riderId) {
    const settings = await getRescueSettings();
    const list = await FoodRescue.find({ riderId: oid(riderId), status: { $in: RIDER_HOLDING_STATUSES } }).sort({ createdAt: 1 });
    const out = [];
    for (const raw of list) {
        const r = (await advanceRescue(raw, settings)) || raw;
        if (RIDER_HOLDING_STATUSES.includes(r.status)) out.push(riderView(r, settings));
    }
    return { rescues: out, hubDropPay: settings.hubDropPay };
}

/** Rider ids that are holding rescued food right now (they get no new order offers). */
export async function listRidersHoldingFood() {
    const ids = await FoodRescue.distinct('riderId', { status: { $in: RIDER_HOLDING_STATUSES }, riderId: { $ne: null } });
    return new Set(ids.map(String));
}

// =========================================================================================
// 7. Admin
// =========================================================================================

const ADMIN_STATUS_GROUPS = {
    live: ['offering', 'claimed'],
    sold: ['assigned', 'hub_assigned', 'delivered'],
    hub: ['to_hub', 'at_hub', 'hub_claimed'],
    attention: ['expired', 'to_hub'],
    closed: ['delivered', 'donated', 'discarded', 'cancelled']
};

export async function listRescuesAdmin(query = {}) {
    const { page, limit, skip } = buildPaginationOptions(query);
    const filter = {};
    const status = String(query.status || '').trim();
    if (ADMIN_STATUS_GROUPS[status]) filter.status = { $in: ADMIN_STATUS_GROUPS[status] };
    else if (status && status !== 'all') filter.status = status;
    const search = String(query.search || '').trim();
    if (search) {
        const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        filter.$or = [{ rescueCode: rx }, { originalOrderCode: rx }, { restaurantName: rx }];
    }
    if (query.from || query.to) {
        filter.createdAt = {};
        if (query.from) filter.createdAt.$gte = new Date(query.from);
        if (query.to) filter.createdAt.$lte = new Date(query.to);
    }

    // Move any due timers first so the list is current
    await sweepRescues().catch(() => {});

    const [docs, total] = await Promise.all([
        FoodRescue.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('riderId', 'name phone')
            .populate('originalUserId', 'name phone')
            .populate('buyerUserId', 'name phone')
            .populate('saleOrderId', 'order_id orderStatus pricing.total dispatch.deliveryPartnerId')
            .lean(),
        FoodRescue.countDocuments(filter)
    ]);
    return buildPaginatedResult({ docs, total, page, limit });
}

export async function getRescueStatsAdmin() {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const [byStatus, today, allTime] = await Promise.all([
        FoodRescue.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
        FoodRescue.aggregate([
            { $match: { createdAt: { $gte: startOfDay } } },
            {
                $group: {
                    _id: null,
                    count: { $sum: 1 },
                    fees: { $sum: '$finance.cancellationFee' },
                    refunds: { $sum: '$finance.refundAmount' },
                    sales: { $sum: '$finance.saleAmount' },
                    restaurantCredits: { $sum: '$finance.restaurantCredit' },
                    riderPay: { $sum: { $add: ['$finance.riderCancelPay', '$finance.riderHubPay'] } }
                }
            }
        ]),
        FoodRescue.aggregate([
            {
                $group: {
                    _id: null,
                    count: { $sum: 1 },
                    rescued: { $sum: { $cond: [{ $in: ['$status', ['assigned', 'hub_assigned', 'delivered']] }, 1, 0] } },
                    donated: { $sum: { $cond: [{ $eq: ['$status', 'donated'] }, 1, 0] } },
                    discarded: { $sum: { $cond: [{ $eq: ['$status', 'discarded'] }, 1, 0] } },
                    fees: { $sum: '$finance.cancellationFee' },
                    sales: { $sum: '$finance.saleAmount' },
                    restaurantCredits: { $sum: '$finance.restaurantCredit' },
                    riderPay: { $sum: { $add: ['$finance.riderCancelPay', '$finance.riderHubPay'] } }
                }
            }
        ])
    ]);
    const counts = Object.fromEntries(byStatus.map((r) => [r._id, r.count]));
    const t = today[0] || {};
    const a = allTime[0] || {};
    return {
        counts,
        live: (counts.offering || 0) + (counts.claimed || 0),
        hubStock: counts.at_hub || 0,
        goingToHub: counts.to_hub || 0,
        needsAttention: (counts.expired || 0),
        today: {
            count: t.count || 0,
            fees: round2(t.fees || 0),
            refunds: round2(t.refunds || 0),
            sales: round2(t.sales || 0),
            restaurantCredits: round2(t.restaurantCredits || 0),
            riderPay: round2(t.riderPay || 0)
        },
        allTime: {
            count: a.count || 0,
            rescued: a.rescued || 0,
            donated: a.donated || 0,
            discarded: a.discarded || 0,
            fees: round2(a.fees || 0),
            sales: round2(a.sales || 0),
            restaurantCredits: round2(a.restaurantCredits || 0),
            riderPay: round2(a.riderPay || 0),
            net: round2((a.fees || 0) + (a.sales || 0) - (a.restaurantCredits || 0) - (a.riderPay || 0))
        }
    };
}

export async function getRescueAdmin(rescueId) {
    if (!mongoose.isValidObjectId(rescueId)) throw new NotFoundError('Rescue not found');
    const raw = await FoodRescue.findById(rescueId);
    if (!raw) throw new NotFoundError('Rescue not found');
    await advanceRescue(raw);
    const rescue = await FoodRescue.findById(rescueId)
        .populate('riderId', 'name phone')
        .populate('originalUserId', 'name phone')
        .populate('buyerUserId', 'name phone')
        .populate('claim.userId', 'name phone')
        .populate('originalOrderId', 'order_id orderStatus pricing payment.method cancelAfterPickup createdAt')
        .populate('saleOrderId', 'order_id orderStatus pricing payment.method dispatch.deliveryPartnerId deliveryState')
        .lean();
    return rescue;
}

/**
 * Admin actions:
 *   send_to_hub  stop offering now (rider takes it to the hub)
 *   mark_at_hub  hub received the food (puts it on sale; pays the rider's hub drop if not paid)
 *   update_price change the sale price (offering / at hub)
 *   donate / discard / cancel  close it
 */
export async function adminRescueAction(rescueId, adminId, { action, note = '', price } = {}) {
    if (!mongoose.isValidObjectId(rescueId)) throw new NotFoundError('Rescue not found');
    const settings = await getRescueSettings();
    let rescue = await FoodRescue.findById(rescueId);
    if (!rescue) throw new NotFoundError('Rescue not found');
    rescue = (await advanceRescue(rescue, settings)) || rescue;
    const cleanNote = String(note || '').trim().slice(0, 300);
    const by = { byRole: 'ADMIN', byId: adminId };
    const saleOrder = rescue.saleOrderId ? await FoodOrder.findById(rescue.saleOrderId).select('orderStatus').lean() : null;
    const saleFailed = Boolean(saleOrder && String(saleOrder.orderStatus).startsWith('cancelled'));
    const fail = (msg) => { throw codedError(msg, 'INVALID_ACTION'); };

    switch (action) {
        case 'send_to_hub': {
            if (ACTIVE_CLAIM_STATUSES.includes(rescue.status) && rescue.status === 'claimed') {
                rescue = (await releaseClaim(rescue, 'Released by admin', by)) || rescue;
            }
            if (rescue.status !== 'offering') fail('Only food that is still being offered can be sent to the hub.');
            const moved = await sendToHub(rescue, cleanNote || 'Sent to hub by admin');
            if (!moved) fail('Could not send to hub; status changed.');
            break;
        }
        case 'mark_at_hub': {
            const allowed = rescue.status === 'to_hub' || ((rescue.status === 'assigned' || rescue.status === 'hub_assigned') && saleFailed);
            if (!allowed) fail('Only food on its way to the hub (or from a failed sale) can be marked as received.');
            const expired = new Date(rescue.expiresAt).getTime() <= Date.now();
            const next = expired ? 'expired' : 'at_hub';
            const updated = await FoodRescue.findOneAndUpdate(
                { _id: rescue._id, status: rescue.status },
                {
                    $set: {
                        status: next,
                        'hub.droppedAt': rescue.hub?.droppedAt || new Date(),
                        'hub.receivedByAdminId': oid(adminId),
                        'hub.name': rescue.hub?.name || settings.hub?.name || 'Food Rescue Hub',
                        'hub.address': rescue.hub?.address || settings.hub?.address || '',
                        'hub.lat': rescue.hub?.lat ?? settings.hub?.lat ?? null,
                        'hub.lng': rescue.hub?.lng ?? settings.hub?.lng ?? null,
                        saleOrderId: saleFailed ? null : rescue.saleOrderId,
                        buyerUserId: saleFailed ? null : rescue.buyerUserId,
                        soldFrom: saleFailed ? '' : rescue.soldFrom,
                        claim: { userId: null, orderId: null, claimedAt: null, expiresAt: null, returnTo: '' }
                    },
                    $push: { timeline: timelineEntry(next, cleanNote || 'Received at hub (confirmed by admin)', 'ADMIN', adminId) }
                },
                { new: true }
            );
            if (!updated) fail('Status changed, please refresh.');
            if (rescue.status === 'to_hub' && !updated.finance?.riderHubPaid) {
                await payRider(updated, { kind: 'hub', amount: settings.hubDropPay, reference: `Food Rescue: hub drop for ${updated.rescueCode}` });
            }
            notifyRider(await FoodRescue.findById(updated._id), settings);
            break;
        }
        case 'mark_expired': {
            // Stop the sale: users stop seeing the deal at once. Food still with the rider
            // goes to the hub as usual (the rider is not left holding it).
            if (FINAL_STATUSES.includes(rescue.status) || rescue.status === 'expired') fail('This food is not on sale.');
            if (['assigned', 'hub_assigned'].includes(rescue.status) && !saleFailed) {
                fail('This food has been sold and is being delivered.');
            }
            if (rescue.sale?.stoppedAt) fail('The sale is already stopped.');
            if (ACTIVE_CLAIM_STATUSES.includes(rescue.status)) {
                rescue = (await releaseClaim(rescue, 'Sale stopped by admin', by)) || rescue;
            }
            if (rescue.status === 'offering') {
                rescue = (await sendToHub(rescue, cleanNote || 'Sale stopped by admin', { startSale: false })) || rescue;
            }
            const toExpired = ['at_hub', 'assigned', 'hub_assigned'].includes(rescue.status);
            const updated = await FoodRescue.findOneAndUpdate(
                { _id: rescue._id, status: rescue.status, 'sale.stoppedAt': null },
                {
                    $set: {
                        'sale.stoppedAt': new Date(),
                        'sale.stoppedBy': oid(adminId),
                        'sale.roundEndsAt': null,
                        ...(toExpired ? { status: 'expired' } : {})
                    },
                    $push: { timeline: timelineEntry(toExpired ? 'expired' : rescue.status, cleanNote || 'Marked expired by admin — removed from sale', 'ADMIN', adminId) }
                },
                { new: true }
            );
            if (!updated) fail('Status changed, please refresh.');
            break;
        }
        case 'update_price': {
            const value = Math.round(Number(price));
            if (!Number.isFinite(value) || value < 1) fail('Enter a valid price (₹1 or more).');
            if (!ON_SALE_STATUSES.includes(rescue.status) || rescue.sale?.stoppedAt) fail('The price can only be changed while the food is on sale.');
            const updated = await FoodRescue.findOneAndUpdate(
                { _id: rescue._id, status: rescue.status },
                {
                    $set: {
                        price: value,
                        discountPercent: rescue.originalFoodValue > 0 ? Math.max(0, Math.round((1 - value / rescue.originalFoodValue) * 100)) : 0
                    },
                    $push: { timeline: timelineEntry(rescue.status, `Price changed from ₹${rescue.price} to ₹${value}${cleanNote ? ` — ${cleanNote}` : ''}`, 'ADMIN', adminId) }
                },
                { new: true }
            );
            if (!updated) fail('Status changed, please refresh.');
            break;
        }
        case 'donate':
        case 'discard':
        case 'cancel': {
            const finalStatus = action === 'donate' ? 'donated' : action === 'discard' ? 'discarded' : 'cancelled';
            if (FINAL_STATUSES.includes(rescue.status)) fail('This rescue is already closed.');
            if (['assigned', 'hub_assigned'].includes(rescue.status) && !saleFailed) {
                fail('This food has been sold and is being delivered. Cancel the sale order first.');
            }
            if (ACTIVE_CLAIM_STATUSES.includes(rescue.status)) {
                rescue = (await releaseClaim(rescue, `Closed by admin (${finalStatus})`, by)) || rescue;
            }
            const updated = await FoodRescue.findOneAndUpdate(
                { _id: rescue._id, status: { $nin: [...FINAL_STATUSES, 'claimed', 'hub_claimed'] } },
                {
                    $set: { status: finalStatus, disposal: { type: finalStatus, at: new Date(), note: cleanNote, adminId: oid(adminId) } },
                    $push: { timeline: timelineEntry(finalStatus, cleanNote || `Marked ${finalStatus} by admin`, 'ADMIN', adminId) }
                },
                { new: true }
            );
            if (!updated) fail('Status changed, please refresh.');
            if (RIDER_HOLDING_STATUSES.includes(rescue.status)) {
                notifyRider(updated, settings, {
                    title: 'Food Rescue closed',
                    body: `You no longer need to hold the food from order #${updated.originalOrderCode}. Please follow support instructions.`,
                    type: 'food_rescue_closed'
                });
            }
            break;
        }
        default:
            fail('Unknown action');
    }
    return getRescueAdmin(rescue._id);
}
