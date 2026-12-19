import { sendResponse } from '../../../utils/response.js';
import { ValidationError } from '../../../core/auth/errors.js';
import {
  getTakeawayConfig,
  listTakeawayRestaurants,
  markTakeawayCustomerReached,
  setTakeawayEnabled,
  getTakeawayEnabled,
  verifyTakeawayOtp,
} from './takeaway.service.js';

/** USER: restaurants that currently offer take away. */
export async function listTakeawayRestaurantsController(req, res, next) {
  try {
    const data = await listTakeawayRestaurants(req.query || {});
    return sendResponse(res, 200, 'Take away restaurants fetched', data);
  } catch (err) {
    next(err);
  }
}

/** USER: take away rules (instant window, later window) for the checkout page. */
export async function getTakeawayConfigController(req, res, next) {
  try {
    return sendResponse(res, 200, 'Take away settings fetched', await getTakeawayConfig());
  } catch (err) {
    next(err);
  }
}

/** USER: customer reached the restaurant -> unlock OTP and notify restaurant. */
export async function markTakeawayReachedController(req, res, next) {
  try {
    const order = await markTakeawayCustomerReached(req.params.orderId, req.user?.userId);
    return sendResponse(res, 200, 'Marked as reached', { order });
  } catch (err) {
    next(err);
  }
}

/** RESTAURANT: current toggle + rules. */
export async function getRestaurantTakeawayController(req, res, next) {
  try {
    const [state, config] = await Promise.all([getTakeawayEnabled(req.user?.userId), getTakeawayConfig()]);
    return sendResponse(res, 200, 'Take away settings fetched', { ...state, config });
  } catch (err) {
    next(err);
  }
}

/** RESTAURANT: turn take away on/off. */
export async function updateRestaurantTakeawayController(req, res, next) {
  try {
    const raw = req.body?.takeawayEnabled;
    if (typeof raw !== 'boolean' && raw !== 'true' && raw !== 'false') {
      throw new ValidationError('takeawayEnabled must be true or false');
    }
    const result = await setTakeawayEnabled(req.user?.userId, raw === true || raw === 'true');
    return sendResponse(res, 200, 'Take away availability updated', result);
  } catch (err) {
    next(err);
  }
}

/** RESTAURANT: customer shows the OTP -> hand over the food. */
export async function verifyTakeawayOtpController(req, res, next) {
  try {
    const order = await verifyTakeawayOtp(req.params.orderId, req.user?.userId, req.body?.otp);
    return sendResponse(res, 200, 'Order handed over', { order });
  } catch (err) {
    next(err);
  }
}
