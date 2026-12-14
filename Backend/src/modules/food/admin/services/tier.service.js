import mongoose from 'mongoose';
import { FoodTierSettings } from '../models/tierSettings.model.js';
import { FoodOrder } from '../../orders/models/order.model.js';
import { ValidationError } from '../../../../core/auth/errors.js';

export const TIERS = ['bronze', 'gold', 'platinum'];
const DEFAULTS = { goldMinOrders: 10, platinumMinOrders: 30 };
const CACHE_MS = 30 * 1000;
let cache = null;
let cacheAt = 0;

export async function getTierSettings() {
    if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
    const doc = await FoodTierSettings.findOne().sort({ createdAt: -1 }).lean();
    cache = {
        goldMinOrders: Number(doc?.goldMinOrders) || DEFAULTS.goldMinOrders,
        platinumMinOrders: Number(doc?.platinumMinOrders) || DEFAULTS.platinumMinOrders
    };
    cacheAt = Date.now();
    return cache;
}

export async function updateTierSettings(body = {}) {
    const goldMinOrders = Number(body.goldMinOrders);
    const platinumMinOrders = Number(body.platinumMinOrders);
    if (!Number.isInteger(goldMinOrders) || goldMinOrders < 1) {
        throw new ValidationError('Gold minimum orders must be a whole number of at least 1');
    }
    if (!Number.isInteger(platinumMinOrders) || platinumMinOrders <= goldMinOrders) {
        throw new ValidationError('Platinum minimum orders must be greater than Gold minimum orders');
    }
    await FoodTierSettings.findOneAndUpdate(
        {},
        { $set: { goldMinOrders, platinumMinOrders } },
        { upsert: true, new: true }
    );
    cache = null;
    return getTierSettings();
}

export function tierFromOrderCount(count, settings) {
    const n = Number(count) || 0;
    if (n >= settings.platinumMinOrders) return 'platinum';
    if (n >= settings.goldMinOrders) return 'gold';
    return 'bronze';
}

/** Delivered-order count + tier for a customer. Always computed live, so it upgrades automatically. */
export async function getUserTierInfo(userId) {
    const settings = await getTierSettings();
    if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) {
        return { tier: 'bronze', deliveredOrders: 0, settings };
    }
    const deliveredOrders = await FoodOrder.countDocuments({
        userId: new mongoose.Types.ObjectId(String(userId)),
        orderStatus: 'delivered'
    });
    return { tier: tierFromOrderCount(deliveredOrders, settings), deliveredOrders, settings };
}

/** Next tier progress for the customer UI. */
export function describeTier(info) {
    const { tier, deliveredOrders, settings } = info;
    let nextTier = null;
    let ordersToNextTier = 0;
    if (tier === 'bronze') {
        nextTier = 'gold';
        ordersToNextTier = settings.goldMinOrders - deliveredOrders;
    } else if (tier === 'gold') {
        nextTier = 'platinum';
        ordersToNextTier = settings.platinumMinOrders - deliveredOrders;
    }
    return { tier, deliveredOrders, nextTier, ordersToNextTier, thresholds: settings };
}
