import mongoose from 'mongoose';
import { FoodOrder, FoodSettings } from '../models/order.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { FoodDeliveryCashDeposit } from '../../delivery/models/foodDeliveryCashDeposit.model.js';
import { FoodDeliveryCashLimit } from '../../admin/models/deliveryCashLimit.model.js';
import { FoodFeeSettings } from '../../admin/models/feeSettings.model.js';
import { getDeliveryMultiOrderSettings, ACTIVE_DELIVERY_ORDER_STATUSES } from '../../delivery/services/deliveryMultiOrderSettings.service.js';
import { FoodZone } from '../../admin/models/zone.model.js';
import { FoodRescue, RIDER_HOLDING_STATUSES } from '../../rescue/models/rescue.model.js';
import { isPartnerWithinSchedule } from '../../delivery/services/deliveryTimeSlot.service.js';
import { ValidationError, NotFoundError } from '../../../../core/auth/errors.js';
import { logger } from '../../../../utils/logger.js';
import { sendVoipPushNotification } from '../../../../core/notifications/voip.service.js';
import { config } from '../../../../config/env.js';
import { getIO, rooms } from '../../../../config/socket.js';
import { addOrderJob, cancelDispatchTimeoutJob } from '../../../../queues/producers/order.producer.js';
import {
  buildDeliverySocketPayload,
  buildOrderIdentityFilter,
  haversineKm,
  notifyOwnerSafely,
  notifyOwnersSafely,
  notifyOwnersUrgentlySafely,
} from './order.helpers.js';
import {
  publishDeliveryOfferToFirebase,
  removeDeliveryOffersForPartners,
  clearDeliveryOffersForOrder,
} from './order-dispatch.firebase.js';

// How long a rider has to accept an offer before the order is re-dispatched.
export const RIDER_OFFER_WINDOW_MS = 60000;

function isPointInPolygon(lat, lng, polygon) {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].longitude;
    const yi = polygon[i].latitude;
    const xj = polygon[j].longitude;
    const yj = polygon[j].latitude;
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

async function getCapacityFullDeliveryPartnerIds() {
  const settings = await getDeliveryMultiOrderSettings();
  const effectiveLimit = settings.enabled ? settings.maxConcurrentOrders : 1;
  const activeCounts = await FoodOrder.aggregate([
    { $match: {
    'dispatch.status': 'accepted',
    'dispatch.deliveryPartnerId': { $ne: null },
      orderStatus: { $in: ACTIVE_DELIVERY_ORDER_STATUSES },
    } },
    { $group: { _id: '$dispatch.deliveryPartnerId', count: { $sum: 1 } } },
    { $match: { count: { $gte: effectiveLimit } } },
  ]);
  return new Set(activeCounts.map((row) => String(row._id)));
}

function upsertPartnerOffer(order, entry) {
  if (!order.dispatch.offeredTo) order.dispatch.offeredTo = [];
  const partnerIdStr = String(entry.partnerId);
  const existing = order.dispatch.offeredTo.find(
    (offer) => String(offer.partnerId) === partnerIdStr,
  );
  if (existing) {
    existing.action = 'offered';
    existing.at = entry.at || new Date();
    existing.allowOverLimit = Boolean(entry.allowOverLimit);
    existing.requiredCashForOrder = Number(entry.requiredCashForOrder || 0);
    return;
  }
  order.dispatch.offeredTo.push(entry);
}

/** Riders holding Food Rescue food (waiting for a buyer / going to the hub) get no new orders. */
async function getRidersHoldingRescueFood() {
  try {
    const ids = await FoodRescue.distinct('riderId', {
      status: { $in: RIDER_HOLDING_STATUSES },
      riderId: { $ne: null },
    });
    return new Set(ids.map(String));
  } catch (err) {
    logger.warn(`[Dispatch] rescue holder lookup failed: ${err?.message || err}`);
    return new Set();
  }
}

/** Pickup point override: Food Rescue hub sales are picked up at the hub. */
function rescuePickupPoint(order) {
  const pickup = order?.rescue?.isRescue && order.rescue.source === 'hub' ? order.rescue.pickup : null;
  const lat = Number(pickup?.lat);
  const lng = Number(pickup?.lng);
  if (pickup?.lat == null || pickup?.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

async function filterPartnersByCashLimit(partners = [], options = {}) {
  // Since we are removing cash limit checks, we simply map partners to ensure they have expected shape.
  // We allow all partners to bypass cash limit.
  if (!Array.isArray(partners) || partners.length === 0) return [];
  
  return partners.map((p) => ({
    ...p,
    availableCashLimit: Number.MAX_SAFE_INTEGER,
    allowOverLimit: true,
    requiredCashForOrder: 0,
  }));
}

async function listNearbyOnlineDeliveryPartners(
  restaurantId,
  {
    maxKm = 15,
    limit = null,
    requiredAmount = 0,
    allowOverLimitFallback = true,
    zoneOnly = true,
    pickupPoint = null,
  } = {},
) {
  const rId = (restaurantId?._id || restaurantId).toString();
  const restaurantDoc = await FoodRestaurant.findById(rId)
    .select('location zoneId')
    .lean();
  // Hub pickups search around the hub instead of the restaurant
  const restaurant = pickupPoint
    ? { ...(restaurantDoc || {}), location: { type: 'Point', coordinates: [pickupPoint.lng, pickupPoint.lat] } }
    : restaurantDoc;

  if (!restaurant?.location?.coordinates?.length) {
    logger.warn(`listNearbyOnlineDeliveryPartners: Restaurant ${rId} has no location coordinates. Skipping dispatch.`);
    return { restaurant: null, partners: [] };
  }

  let zonePolygon = null;
  if (zoneOnly && restaurant.zoneId) {
    const zoneDoc = await FoodZone.findById(restaurant.zoneId)
      .select('coordinates isActive')
      .lean();
    if (
      zoneDoc?.isActive !== false &&
      Array.isArray(zoneDoc?.coordinates) &&
      zoneDoc.coordinates.length >= 3
    ) {
      zonePolygon = zoneDoc.coordinates;
    }
  }

  const [rLng, rLat] = restaurant.location.coordinates;
  const capacityFullIds = await getCapacityFullDeliveryPartnerIds();
  const holdingRescueIds = await getRidersHoldingRescueFood();
  const allOnline = await FoodDeliveryPartner.find({
    availabilityStatus: 'online',
    status: 'approved',
  })
    .select('_id status lastLat lastLng lastLocationAt name timeSlotEnabled weeklySlots slotOverride')
    .lean();

  const radiusEligible = [];
  const zoneEligible = [];

  for (const p of allOnline) {
    if (capacityFullIds.has(String(p._id))) continue;
    if (holdingRescueIds.has(String(p._id))) continue;
    // Time-slot mode: no new orders outside the partner's slot.
    if (!isPartnerWithinSchedule(p)) {
      logger.info(
        `[Dispatch] Skipping rider ${p._id}: outside time slot (timeSlotEnabled=${p.timeSlotEnabled}, weeklySlots=${(p.weeklySlots || []).length}, override=${p.slotOverride?.date || 'none'})`,
      );
      continue;
    }

    const hasCoords = p.lastLat != null && p.lastLng != null;

    if (hasCoords) {
      const d = haversineKm(rLat, rLng, p.lastLat, p.lastLng);
      if (!Number.isFinite(d) || d > maxKm) continue;

      const entry = {
        partnerId: p._id,
        distanceKm: d,
        status: p.status,
        locationUnknown: false,
      };
      radiusEligible.push(entry);

      if (!zonePolygon || isPointInPolygon(p.lastLat, p.lastLng, zonePolygon)) {
        zoneEligible.push(entry);
      }
      continue;
    }

    // Riders without saved GPS still receive offers — location is tracked live in Firebase.
    const entry = {
      partnerId: p._id,
      distanceKm: null,
      status: p.status,
      locationUnknown: true,
    };
    radiusEligible.push(entry);
    zoneEligible.push(entry);
  }

  let scored = radiusEligible;
  if (zoneOnly && zonePolygon) {
    scored = zoneEligible.length > 0 ? zoneEligible : radiusEligible;
    if (zoneEligible.length === 0 && radiusEligible.length > 0) {
      logger.info(
        `[Dispatch] Zone polygon matched 0 riders for restaurant ${rId}; falling back to ${radiusEligible.length} radius-eligible riders`,
      );
    }
  }

  scored.sort((a, b) => {
    if (a.distanceKm == null && b.distanceKm == null) return 0;
    if (a.distanceKm == null) return 1;
    if (b.distanceKm == null) return -1;
    return a.distanceKm - b.distanceKm;
  });

  const picked = Number.isFinite(limit) && limit > 0
    ? scored.slice(0, limit)
    : scored;

  if (picked.length === 0) {
    logger.warn(
      `[Dispatch] No eligible riders for restaurant ${rId}: online=${allOnline.length}, busy=${capacityFullIds.size}, radiusKm=${maxKm}, zoneFilter=${Boolean(zonePolygon && zoneOnly)}`,
    );
    return { partners: [] };
  }

  const cashEligibleFinal = await filterPartnersByCashLimit(picked, {
    requiredAmount,
    allowOverLimitFallback,
  });

  return { partners: cashEligibleFinal };
}

async function notifyDeliveryPartnerOffer({
  partner,
  order,
  payload,
  attempt,
  maxKm,
  offeredAt,
  io,
}) {
  const eventPayload = {
    ...payload,
    pickupDistanceKm: partner.distanceKm ?? null,
    locationUnknown: Boolean(partner.locationUnknown),
    attempt,
    maxKm,
  };

  const firebaseOk = await publishDeliveryOfferToFirebase(
    partner.partnerId,
    order._id.toString(),
    {
      ...eventPayload,
      type: 'new_order_available',
      offeredAt,
      channel: 'firebase',
    },
  );

  if (!firebaseOk) {
    const roomName = rooms.delivery(partner.partnerId);
    if (io) {
      io.to(roomName).emit('new_order_available', {
        ...eventPayload,
        channel: 'socket_fallback',
      });
      logger.info(
        `[Dispatch] Firebase unavailable — socket fallback for partner ${partner.partnerId} order ${order._id}`,
      );
      return { firebase: false, socket: true };
    }

    logger.warn(
      `[Dispatch] Offer delivery failed for partner ${partner.partnerId} order ${order._id} (Firebase and socket unavailable)`,
    );
    return { firebase: false, socket: false };
  }

  return { firebase: true, socket: false };
}

export async function getDispatchSettings() {
  return { dispatchMode: "auto" };
}

export async function updateDispatchSettings(dispatchMode, adminId) {
  // Always set to auto
  await FoodSettings.findOneAndUpdate(
    { key: "dispatch" },
    {
      $set: {
        dispatchMode: "auto",
        updatedBy: { role: "ADMIN", adminId, at: new Date() },
      },
    },
    { upsert: true, new: true },
  );
  return getDispatchSettings();
}

export async function tryAutoAssign(orderId, options = {}) {
  let attempt = options.attempt || 1;
  const lockTimeout = 60000; // 60 seconds lock interval

  const dispatchableStatuses = new Set([
    'confirmed',
    'preparing',
    'ready_for_pickup',
    'ready',
    'picked_up',
  ]);

  const order = await FoodOrder.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(orderId),
      // Take away orders are collected by the customer - never dispatched to a rider
      fulfillmentType: { $ne: 'takeaway' },
      orderStatus: { $in: Array.from(dispatchableStatuses) },
      $or: [
        { 'dispatch.status': 'unassigned' },
        {
          'dispatch.status': 'assigned',
          'dispatch.acceptedAt': { $exists: false },
          'dispatch.assignedAt': { $lt: new Date(Date.now() - lockTimeout) }
        }
      ],
      'dispatch.dispatchingAt': { $exists: false },
      // Released by a rider: wait for the food to be ready (see dispatchAfterFoodReady).
      'dispatch.waitingForReady': { $ne: true },
    },
    {
      $set: { 'dispatch.dispatchingAt': new Date() }
    },
    { new: true }
  ).populate(['restaurantId', 'userId']);

  if (!order) {
    logger.info(`tryAutoAssign: Skip for ${orderId} (not dispatchable, already dispatching, accepted, or multi-attempt lock active).`);
    return null;
  }

  try {
    const paymentMethod = String(order.payment?.method || 'cash').toLowerCase();
    const isCashOrder = paymentMethod === 'cash';
    const requiredAmount = isCashOrder ? Number(order?.pricing?.total || 0) : 0;

    // RADIUS EXPANSION LOGIC
    const feeSettings = await FoodFeeSettings.findOne({ isActive: true }).lean();
    let radiusTiers = feeSettings?.dispatchRadiusTiers || [];
    if (!radiusTiers.length) {
      radiusTiers = [2, 4, 6, 8, 10, 15]; // Exact tiers requested: 2, 4, 6, 8, 10, 15
    }

    // CYCLE RESTART LOGIC: If we exceeded the maximum tiers, restart the cycle from 2km
    if (attempt > radiusTiers.length) {
      logger.info(`[Dispatch] Order ${order._id}: All ${radiusTiers.length} tiers exhausted (attempt was ${attempt}). Restarting cycle from 2km.`);
      attempt = 1;
      order.dispatch.offeredTo = []; // Clear history so all riders get a fresh chance
      order.dispatch.dispatchAttempt = 1;
      await order.save();
    }

    const maxKm = options.blastAll ? radiusTiers[radiusTiers.length - 1] : radiusTiers[attempt - 1];
    order.dispatch.dispatchAttempt = attempt;

    const searchOptions = {
      maxKm,
      requiredAmount: 0,
      allowOverLimitFallback: true,
      pickupPoint: rescuePickupPoint(order),
    };
    
    logger.info(`[Dispatch] Order ${order._id} attempt=${attempt} maxKm=${maxKm}`);
    const { partners } = await listNearbyOnlineDeliveryPartners(order.restaurantId, searchOptions);

    // Re-broadcast to every rider in this radius each attempt, including previously offered riders.
    const eligible = partners;

    if (eligible.length === 0) {
      logger.info(`[Dispatch] No eligible partners in ${maxKm}km for order ${order._id} (Attempt ${attempt}). Advancing to next tier.`);
      
      // No new riders in this radius. Advance to the next tier immediately.
      order.dispatch.status = 'unassigned';
      order.dispatch.deliveryPartnerId = null;
      await order.save();

      // Re-queue to check the next tier after a short delay (60s)
      await addOrderJob({
        action: 'DISPATCH_TIMEOUT_CHECK',
        orderMongoId: order._id.toString(),
        orderId: order._id.toString(),
        attempt: attempt + 1
      }, { delay: 60000 });

      return order;
    }

    const io = getIO();
    const payload = buildDeliverySocketPayload(order, order.restaurantId);

    logger.info(`[DeliveryPopupServer] dispatch start order=${order.order_id || order._id} attempt=${attempt} riders=${eligible.length} maxKm=${maxKm} ioAvailable=${Boolean(io)} dispatchStatus=${order.dispatch?.status || 'unassigned'}`);

    // Broadcast to ALL eligible riders in this tier (Firebase first, socket fallback).
    logger.info(`[PM2 LOG] [Dispatch] Broadcasting order ${order._id} to ${eligible.length} riders at ${maxKm}km.`);
    const offeredAt = Date.now();
    // The offer lives until the DISPATCH_TIMEOUT_CHECK below re-dispatches it.
    const expiresAt = offeredAt + RIDER_OFFER_WINDOW_MS;
    for (const p of eligible) {
      const roomName = rooms.delivery(p.partnerId);
      const eventPayload = {
        ...payload,
        pickupDistanceKm: p.distanceKm,
        offeredAt,
        expiresAt,
        isResend: Boolean(options.isResend),
      };

      logger.info(`[DeliveryPopupServer] dispatch target order=${order.order_id || order._id} rider=${String(p.partnerId)} room=${roomName} distanceKm=${Number(p.distanceKm || 0).toFixed(2)}`);

      // 1. Firebase RTDB (Primary Frontend Channel)
      const fbSuccess = await publishDeliveryOfferToFirebase(
        p.partnerId,
        order._id.toString(),
        eventPayload,
      );
      if (fbSuccess) {
        logger.info(`[PM2 LOG] [Firebase DB] Published order ${order._id} to rider ${p.partnerId}`);
      } else {
        logger.warn(`[PM2 LOG] [Firebase DB] Failed to publish order ${order._id} to rider ${p.partnerId}`);
      }

      // 2. Socket.IO (Fallback)
      if (io) {
        io.to(roomName).emit('new_order_available', eventPayload);
        logger.info(`[PM2 LOG] [Socket.IO] Emitted order ${order._id} to room ${roomName}`);
      }
    }

    // FCM Push for background/closed apps
    const notifyList = eligible.map(p => ({
      ownerType: 'DELIVERY_PARTNER',
      ownerId: p.partnerId,
    }));
    logger.info(`[FCM-Dispatch] Sending new_order push to ${notifyList.length} delivery partner(s) for order ${order._id}: [${notifyList.map(n => n.ownerId).join(', ')}]`);
    try {
      const fcmResults = await notifyOwnersUrgentlySafely(
        notifyList,
        {
          title: '🚴 New Order Nearby!',
          body: `Order #${order.order_id || order._id} is waiting. Be the first to accept!`,
          sound: 'default',
          // Android: no system notification. The delivery app draws its own offer card (Accept/Reject,
          // countdown) from the data below; web and iOS keep their normal notification.
          androidDataOnly: true,
          androidTtl: `${Math.round(RIDER_OFFER_WINDOW_MS / 1000)}s`, // a late offer is useless

          data: {
            type: 'new_order',
            orderId: order._id.toString(),
            orderMongoId: order._id?.toString?.() || '',
            displayOrderId: String(order.order_id || order._id),
            link: `/delivery/orders/${order._id?.toString?.() || ''}`,
            riderEarning: String(Number(payload.earnings || 0)),
            dropDistanceKm: payload.dropDistanceKm != null ? String(payload.dropDistanceKm) : '',
            pickupName: String(payload.restaurantName || ''),
            pickupAddress: String(payload.restaurantAddress || ''),
            dropAddress: String(payload.customerAddress || ''),
            // Offer card map (rider -> pickup -> drop).
            pickupLat: String(payload.restaurantLat ?? ''),
            pickupLng: String(payload.restaurantLng ?? ''),
            dropLat: String(payload.customerLat ?? ''),
            dropLng: String(payload.customerLng ?? ''),
            paymentMethod: String(payload.paymentMethod || ''),
            orderTotal: String(Number(payload.total || 0)),
            offeredAt: String(offeredAt),
            expiresAt: String(expiresAt),
          },
        },
      );
      logger.info(`[FCM-Dispatch] new_order push results for order ${order._id}: ${JSON.stringify(fcmResults?.map?.(r => ({ success: r?.successCount, fail: r?.failureCount })) || 'void')}`);
    } catch (err) {
      logger.warn(`Push notifications failed for batch: ${err.message}`);
    }

    // Record or refresh offers for every rider notified in this attempt.
    for (const p of eligible) {
      upsertPartnerOffer(order, {
        partnerId: p.partnerId,
        at: new Date(),
        action: 'offered',
        allowOverLimit: Boolean(p.allowOverLimit),
        requiredCashForOrder: Number(p.requiredCashForOrder || requiredAmount || 0),
      });
    }

    order.dispatch.status = 'unassigned';
    order.dispatch.deliveryPartnerId = null;
    order.markModified('dispatch.offeredTo');
    await order.save();

    // Re-check in 60s if no one accepts
    await addOrderJob({
      action: 'DISPATCH_TIMEOUT_CHECK',
      orderMongoId: order._id.toString(),
      orderId: order._id.toString(),
      attempt: attempt + 1
    }, { delay: RIDER_OFFER_WINDOW_MS });

    return order;
  } finally {
    await FoodOrder.findByIdAndUpdate(orderId, {
      $unset: { 'dispatch.dispatchingAt': '' },
    });
  }
}

export async function processDispatchTimeout(orderId, partnerId, options = {}) {
  const order = await FoodOrder.findById(orderId);
  if (!order) return;

  if (order.dispatch?.status === 'accepted') {
    return; // Already accepted, stop hunting.
  }

  const stillAssigned = order.dispatch?.status === 'assigned' &&
    String(order.dispatch?.deliveryPartnerId) === String(partnerId) &&
    !order.dispatch?.acceptedAt;

  if (stillAssigned) {
    logger.info(`[Dispatch] Timeout for assigned partner ${partnerId} on order ${orderId}. Moving to next tier.`);
    const offer = order.dispatch.offeredTo.find(
      o => String(o.partnerId) === String(partnerId) && o.action === 'offered'
    );
    if (offer) offer.action = 'timeout';
    
    order.dispatch.status = 'unassigned';
    order.dispatch.deliveryPartnerId = null;
    await order.save();
    
    await removeDeliveryOffersForPartners([partnerId], orderId);
    logger.info(`[PM2 LOG] [Firebase DB] Removed timed-out offer from rider ${partnerId}`);

    const attempt = options.attempt || (order.dispatch?.offeredTo?.length || 0) + 1;
    await tryAutoAssign(orderId, { attempt });

  } else if (order.dispatch?.status === 'unassigned') {
    // Broadcast timeout: Mark ALL currently 'offered' riders as 'timeout'
    let updated = false;
    const timeoutPartnerIds = [];

    for (const entry of (order.dispatch?.offeredTo || [])) {
      if (entry.action === 'offered') {
        entry.action = 'timeout';
        timeoutPartnerIds.push(entry.partnerId.toString());
        updated = true;
      }
    }
    
    if (updated) {
      logger.info(`[PM2 LOG] [Dispatch] Marked broadcasted offers as timeout for order ${orderId}. Advancing cycle.`);
      await order.save();

      // Remove from Firebase RTDB so the frontend popup closes if it hasn't already
      if (timeoutPartnerIds.length > 0) {
        await removeDeliveryOffersForPartners(timeoutPartnerIds, orderId);
        logger.info(`[PM2 LOG] [Firebase DB] Cleaned up offers for ${timeoutPartnerIds.length} timed-out riders.`);
      }
    }

    const attempt = options.attempt || 1;
    await tryAutoAssign(orderId, { attempt });
  }
}


async function resendDeliveryNotificationForOrder(order, options = {}) {
  if (order.fulfillmentType === 'takeaway') {
    throw new ValidationError('Take away orders do not use delivery partners');
  }
  const activeStatuses = ['confirmed', 'preparing', 'ready_for_pickup'];
  if (!activeStatuses.includes(order.orderStatus)) {
    throw new ValidationError(`Cannot resend notification for order in status: ${order.orderStatus}`);
  }

  if (order.dispatch?.status === 'accepted' && order.dispatch?.deliveryPartnerId) {
    throw new ValidationError('A delivery partner has already accepted this order.');
  }

  const feeSettings = await FoodFeeSettings.findOne({ isActive: true }).lean();
  let radiusTiers = feeSettings?.dispatchRadiusTiers || [];
  if (!radiusTiers.length) {
    radiusTiers = [2, 4, 6, 8, 10, 15];
  }
  const maxZoneRadius = radiusTiers[radiusTiers.length - 1];

  const paymentMethod = String(order.payment?.method || 'cash').toLowerCase();
  const requiredAmount = paymentMethod === 'cash' ? Number(order?.pricing?.total || 0) : 0;
  const preview = await listNearbyOnlineDeliveryPartners(order.restaurantId, {
    maxKm: maxZoneRadius,
    requiredAmount,
    allowOverLimitFallback: true,
    zoneOnly: true,
    pickupPoint: rescuePickupPoint(order),
  });
  const shortlistedCount = Array.isArray(preview?.partners) ? preview.partners.length : 0;

  await clearDeliveryOffersForOrder(order, { includeAssignedPartner: true });
  const voipToken = String(options?.voipToken || '').trim();
  await resetDispatchForFreshHunt(order._id);
  // A manual resend searches right away, even for an order a rider released before the food was ready.
  await FoodOrder.updateOne({ _id: order._id }, { $set: { 'dispatch.waitingForReady': false } });

  let dispatchResult = await tryAutoAssign(order._id, {
    attempt: 1,
    blastAll: true,
    isResend: true,
  });

  if (!dispatchResult) {
    logger.warn(`[Dispatch] Resend retry for order ${order._id} after clearing dispatch lock`);
    await FoodOrder.findByIdAndUpdate(order._id, {
      $unset: { 'dispatch.dispatchingAt': '' },
    });
    dispatchResult = await tryAutoAssign(order._id, {
      attempt: 1,
      blastAll: true,
      isResend: true,
    });
  }

  if (!dispatchResult && shortlistedCount > 0) {
    logger.error(
      `[Dispatch] Resend failed to broadcast order ${order._id} despite ${shortlistedCount} shortlisted partners`,
    );
  }

  const refreshed = await FoodOrder.findById(order._id)
    .select('dispatch.offeredTo dispatch.status dispatch.deliveryPartnerId')
    .lean();
  const notifiedCount = Array.isArray(refreshed?.dispatch?.offeredTo)
    ? refreshed.dispatch.offeredTo.filter((entry) => entry?.action === 'offered').length
    : 0;
  const notifiedPartnerIds = Array.isArray(refreshed?.dispatch?.offeredTo)
    ? refreshed.dispatch.offeredTo
        .filter((entry) => entry?.action === 'offered' && entry?.partnerId)
        .map((entry) => String(entry.partnerId))
    : [];
  const io = getIO();
  const connectedSocketCount = io
    ? notifiedPartnerIds.reduce((count, pid) => {
        const roomName = rooms.delivery(pid);
        const roomSize = io?.sockets?.adapter?.rooms?.get(roomName)?.size || 0;
        return count + roomSize;
      }, 0)
    : 0;

  return {
    success: true,
    notifiedCount,
    shortlistedCount,
    requiredAmount,
    connectedSocketCount,
    searchRadiusKm: maxZoneRadius,
    dispatchStatus: refreshed?.dispatch?.status || 'unassigned',
  };
}

export async function resendDeliveryNotificationRestaurant(orderId, restaurantIds, options = {}) {
  const identity = buildOrderIdentityFilter(orderId);
  const ids = (Array.isArray(restaurantIds) ? restaurantIds : [restaurantIds]).map(
    (id) => new mongoose.Types.ObjectId(String(id)),
  );
  const order = await FoodOrder.findOne({
    ...identity,
    restaurantId: { $in: ids },
  });

  if (!order) throw new NotFoundError('Order not found');
  return resendDeliveryNotificationForOrder(order, options);
}

export async function resendDeliveryNotificationAdmin(orderId, options = {}) {
  const identity = buildOrderIdentityFilter(orderId);
  const order = await FoodOrder.findOne(identity);
  if (!order) throw new NotFoundError('Order not found');
  return resendDeliveryNotificationForOrder(order, options);
}

/** Cancel any queued dispatch timeout job for an order. */
export async function cancelPendingDispatchJob(orderId) {
  await cancelDispatchTimeoutJob(String(orderId));
}

/** Reset dispatch hunt state when restaurant first accepts an order. */
export async function resetDispatchForFreshHunt(orderId) {
  await cancelDispatchTimeoutJob(String(orderId));
  await FoodOrder.findByIdAndUpdate(orderId, {
    $set: {
      'dispatch.status': 'unassigned',
      'dispatch.dispatchAttempt': 1,
      'dispatch.offeredTo': [],
    },
    $unset: {
      'dispatch.dispatchingAt': '',
      'dispatch.deliveryPartnerId': '',
      'dispatch.assignedAt': '',
    },
  });
}

// Grace period after the expected ready time before a released order is re-dispatched anyway.
export const RELEASE_READY_GRACE_MS = 5 * 60 * 1000;

function releaseFallbackJobId(orderId, releaseNumber) {
  return `release-ready-fallback-${String(orderId)}-${releaseNumber}`;
}

/**
 * Safety net for a released order: if the restaurant never marks it ready, re-dispatch
 * 5 minutes after the expected ready time (prepReadyBy), or 5 minutes from now if that has passed.
 */
export async function scheduleReleaseReadyFallback(order) {
  const readyBy = order?.prepReadyBy ? new Date(order.prepReadyBy).getTime() : 0;
  const now = Date.now();
  const delay = Math.max(0, readyBy - now) + RELEASE_READY_GRACE_MS;
  const releaseNumber = Array.isArray(order?.dispatch?.releases) ? order.dispatch.releases.length : 1;
  try {
    await addOrderJob(
      { action: 'RELEASE_READY_FALLBACK', orderMongoId: String(order._id), orderId: String(order._id) },
      { jobId: releaseFallbackJobId(order._id, releaseNumber), delay },
    );
    logger.info(`[Dispatch] Release fallback for order ${order._id} scheduled in ${Math.round(delay / 1000)}s`);
  } catch (err) {
    logger.error(`[Dispatch] Could not schedule release fallback for order ${order._id}: ${err?.message || err}`);
  }
}

/**
 * Re-dispatch a released order to every nearby rider, once its food is ready.
 * The waitingForReady flag is claimed atomically, so the restaurant's "Ready" tap, the
 * fallback job and the release itself can all call this and only one of them dispatches.
 * @returns {Promise<object|null>} the dispatched order, or null when nothing was waiting
 */
export async function dispatchAfterFoodReady(orderId, { trigger = 'ready' } = {}) {
  const claimed = await FoodOrder.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(String(orderId)),
      'dispatch.waitingForReady': true,
    },
    { $set: { 'dispatch.waitingForReady': false } },
    { new: true },
  )
    .select('orderStatus dispatch.status')
    .lean();
  if (!claimed) return null;

  if (!['confirmed', 'preparing', 'ready_for_pickup'].includes(claimed.orderStatus)) {
    logger.info(`[Dispatch] Released order ${orderId} is '${claimed.orderStatus}'; no re-dispatch (${trigger}).`);
    return null;
  }
  if (claimed.dispatch?.status === 'accepted') return null;

  logger.info(`[Dispatch] Released order ${orderId} re-dispatched to all riders (trigger=${trigger}).`);
  await resetDispatchForFreshHunt(orderId);
  return tryAutoAssign(orderId, { attempt: 1, blastAll: true });
}

/** Job handler for RELEASE_READY_FALLBACK. */
export async function processReleaseReadyFallback(orderMongoId) {
  // The restaurant may have added preparation time after this job was queued: wait again.
  const order = await FoodOrder.findById(orderMongoId).select('prepReadyBy dispatch').lean();
  const runAt = order?.prepReadyBy ? new Date(order.prepReadyBy).getTime() + RELEASE_READY_GRACE_MS : 0;
  if (order?.dispatch?.waitingForReady && runAt - Date.now() > 1000) {
    await addOrderJob(
      { action: 'RELEASE_READY_FALLBACK', orderMongoId: String(orderMongoId), orderId: String(orderMongoId) },
      { jobId: `release-ready-fallback-${String(orderMongoId)}-${runAt}`, delay: runAt - Date.now() },
    );
    return null;
  }
  return dispatchAfterFoodReady(orderMongoId, { trigger: 'fallback' });
}

/**
 * Check if there are any available online delivery partners in the zone or vicinity of a restaurant.
 * @param {Object} options
 * @param {string} [options.restaurantId]
 * @param {string} [options.zoneId]
 * @returns {Promise<{ available: boolean, count: number, reason: string }>}
 */
export async function checkRidersAvailabilityInZone({ restaurantId, zoneId } = {}) {
  let restaurant = null;
  if (restaurantId) {
    try {
      restaurant = await FoodRestaurant.findById(restaurantId)
        .select('location zoneId')
        .lean();
    } catch {
      // ignore invalid ObjectId format
    }
  }

  const effectiveZoneId = zoneId || restaurant?.zoneId;
  let zoneDoc = null;
  if (effectiveZoneId) {
    try {
      zoneDoc = await FoodZone.findById(effectiveZoneId)
        .select('coordinates isActive name')
        .lean();
    } catch {
      // ignore invalid ObjectId format
    }
  }

  const allOnlineRaw = await FoodDeliveryPartner.find({
    availabilityStatus: 'online',
    status: 'approved',
  })
    .select('_id status lastLat lastLng lastLocation timeSlotEnabled weeklySlots slotOverride')
    .lean();
  const allOnline = allOnlineRaw.filter((p) => isPartnerWithinSchedule(p));

  if (!allOnline || allOnline.length === 0) {
    return { available: false, count: 0, reason: 'no_online_riders' };
  }

  const capacityFullIds = await getCapacityFullDeliveryPartnerIds();
  const nonBusyRiders = allOnline.filter(
    (p) => !capacityFullIds.has(String(p._id))
  );

  if (nonBusyRiders.length === 0) {
    return { available: false, count: 0, reason: 'all_riders_busy' };
  }

  let zonePolygon = null;
  if (
    zoneDoc?.isActive !== false &&
    Array.isArray(zoneDoc?.coordinates) &&
    zoneDoc.coordinates.length >= 3
  ) {
    zonePolygon = zoneDoc.coordinates;
  }

  const restCoords = restaurant?.location?.coordinates;
  const hasRestCoords = Array.isArray(restCoords) && restCoords.length === 2;
  const rLng = hasRestCoords ? restCoords[0] : null;
  const rLat = hasRestCoords ? restCoords[1] : null;

  const eligibleRiders = nonBusyRiders.filter((p) => {
    const lat = p.lastLat ?? (Array.isArray(p.lastLocation?.coordinates) ? p.lastLocation.coordinates[1] : null);
    const lng = p.lastLng ?? (Array.isArray(p.lastLocation?.coordinates) ? p.lastLocation.coordinates[0] : null);

    if (lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng)) {
      if (zonePolygon) {
        return isPointInPolygon(lat, lng, zonePolygon);
      }
      if (rLat != null && rLng != null) {
        const d = haversineKm(rLat, rLng, lat, lng);
        return Number.isFinite(d) && d <= 15;
      }
      return true;
    }

    // Rider is online without recorded GPS (newly online or live-tracked)
    return true;
  });

  if (eligibleRiders.length === 0) {
    return { available: false, count: 0, reason: 'no_riders_in_zone' };
  }

  return {
    available: true,
    count: eligibleRiders.length,
    reason: 'available',
  };
}
