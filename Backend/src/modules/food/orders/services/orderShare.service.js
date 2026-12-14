import crypto from 'crypto';
import mongoose from 'mongoose';
import { FoodOrder } from '../models/order.model.js';
import { NotFoundError, ForbiddenError, ValidationError } from '../../../../core/auth/errors.js';

const TERMINAL_STATUSES = [
  'delivered',
  'cancelled_by_user',
  'cancelled_by_restaurant',
  'cancelled_by_admin',
  'dead',
];

function buildIdentity(orderId) {
  const id = String(orderId || '').trim();
  if (!id) throw new ValidationError('Order id required');
  const or = [{ order_id: id }, { orderId: id }];
  if (mongoose.Types.ObjectId.isValid(id)) or.push({ _id: id });
  return { $or: or };
}

async function loadOwnOrder(orderId, userId, select = '') {
  const order = await FoodOrder.findOne(buildIdentity(orderId)).select(select);
  if (!order) throw new NotFoundError('Order not found');
  if (String(order.userId) !== String(userId)) throw new ForbiddenError('Not your order');
  return order;
}

/**
 * Recipient = the friend/relative the order is for. We copy their name/number onto the
 * fields the rider app already reads (customerName/customerPhone/deliveryAddress.*) so the
 * rider's "call" button rings the recipient at the drop location.
 */
export function applyRecipientToOrder(order, recipient) {
  const name = String(recipient?.name || '').trim();
  const phone = String(recipient?.phone || '').trim();
  if (!phone) return;
  order.recipient = { name, phone };
  order.customerPhone = phone;
  if (name) order.customerName = name;
  if (order.deliveryAddress) {
    order.deliveryAddress.phone = phone;
    if (name) {
      order.deliveryAddress.fullName = name;
      order.deliveryAddress.name = name;
    }
  }
}

export async function setOrderRecipient(orderId, userId, recipient) {
  const order = await loadOwnOrder(orderId, userId);
  if (TERMINAL_STATUSES.includes(order.orderStatus)) {
    throw new ValidationError('Order is already closed; recipient cannot be changed');
  }
  applyRecipientToOrder(order, recipient);
  await order.save();
  return { recipient: order.recipient };
}

export async function createOrderShareLink(orderId, userId) {
  const order = await loadOwnOrder(orderId, userId, '+shareToken');
  if (TERMINAL_STATUSES.includes(order.orderStatus) && order.orderStatus !== 'delivered') {
    throw new ValidationError('This order is cancelled and cannot be shared');
  }
  if (!order.shareToken) {
    order.shareToken = crypto.randomBytes(18).toString('base64url');
    await order.save();
  }
  return { token: order.shareToken, path: `/track/${order.shareToken}` };
}

const firstName = (v) => String(v || '').trim().split(/\s+/)[0] || '';

/** Public, no-login view of an order for the share link. Exposes only what a recipient needs. */
export async function getPublicTrackingByToken(token) {
  const t = String(token || '').trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(t)) throw new NotFoundError('Tracking link not found');
  const order = await FoodOrder.findOne({ shareToken: t })
    .select('+shareToken order_id orderStatus items deliveryAddress restaurantId dispatch lastRiderLocation prepReadyBy prepTimeMinutes prepStartedAt recipient updatedAt createdAt deliveryState')
    .populate('restaurantId', 'restaurantName location area city')
    .populate('dispatch.deliveryPartnerId', 'name fullName')
    .lean();
  if (!order) throw new NotFoundError('Tracking link not found');

  const closed = TERMINAL_STATUSES.includes(order.orderStatus);
  const rider = order.dispatch?.deliveryPartnerId;
  const loc = order.lastRiderLocation?.coordinates;
  const showRiderLoc = !closed && Array.isArray(loc) && loc.length >= 2;
  return {
    orderId: order.order_id,
    status: order.orderStatus,
    closed,
    delivered: order.orderStatus === 'delivered',
    restaurant: {
      name: order.restaurantId?.restaurantName || '',
      location: order.restaurantId?.location?.coordinates?.length >= 2
        ? { lat: order.restaurantId.location.coordinates[1], lng: order.restaurantId.location.coordinates[0] }
        : null,
    },
    items: (order.items || []).map((i) => ({ name: i.name, quantity: i.quantity })),
    destination: {
      name: order.recipient?.name || order.deliveryAddress?.fullName || '',
      address: [order.deliveryAddress?.street, order.deliveryAddress?.additionalDetails, order.deliveryAddress?.city]
        .filter(Boolean)
        .join(', '),
      location: order.deliveryAddress?.location?.coordinates?.length >= 2
        ? { lat: order.deliveryAddress.location.coordinates[1], lng: order.deliveryAddress.location.coordinates[0] }
        : null,
    },
    rider: rider ? { name: firstName(rider.name || rider.fullName) } : null,
    riderLocation: showRiderLoc ? { lat: loc[1], lng: loc[0] } : null,
    prepReadyBy: order.prepReadyBy || null,
    updatedAt: order.updatedAt,
    statusHistory: undefined,
  };
}
