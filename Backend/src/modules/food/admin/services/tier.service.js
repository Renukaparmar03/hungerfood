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

/**
 * Customers of one tier (bronze | gold | platinum), based on delivered-order count.
 * Returns { customers, total, page, limit, counts } where counts = customers per tier.
 */
export async function listCustomersByTier({ tier = 'bronze', search = '', page = 1, limit = 20 } = {}) {
    const { FoodUser } = await import('../../../../core/users/user.model.js');
    const settings = await getTierSettings();
    const safeTier = TIERS.includes(tier) ? tier : 'bronze';
    const safePage = Math.max(1, parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));

    const grouped = await FoodOrder.aggregate([
        { $match: { orderStatus: 'delivered', userId: { $ne: null } } },
        { $group: { _id: '$userId', count: { $sum: 1 } } }
    ]);
    const countMap = new Map(grouped.map((g) => [String(g._id), g.count]));
    const goldIds = [];
    const platinumIds = [];
    for (const g of grouped) {
        if (g.count >= settings.platinumMinOrders) platinumIds.push(g._id);
        else if (g.count >= settings.goldMinOrders) goldIds.push(g._id);
    }

    const totalUsers = await FoodUser.countDocuments({});
    const counts = {
        platinum: platinumIds.length,
        gold: goldIds.length,
        bronze: Math.max(0, totalUsers - platinumIds.length - goldIds.length)
    };

    const filter = {};
    if (safeTier === 'platinum') filter._id = { $in: platinumIds };
    else if (safeTier === 'gold') filter._id = { $in: goldIds };
    else filter._id = { $nin: [...goldIds, ...platinumIds] };

    const q = String(search || '').trim();
    if (q) {
        const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        filter.$or = [{ name: rx }, { phone: rx }, { email: rx }];
    }

    const [users, total] = await Promise.all([
        FoodUser.find(filter)
            .select('name phone email')
            .sort({ createdAt: -1 })
            .skip((safePage - 1) * safeLimit)
            .limit(safeLimit)
            .lean(),
        FoodUser.countDocuments(filter)
    ]);

    const customers = users.map((u) => ({
        id: String(u._id),
        name: u.name || '',
        phone: u.phone || '',
        email: u.email || '',
        deliveredOrders: countMap.get(String(u._id)) || 0,
        tier: safeTier
    }));
    // Highest order count first within the page
    customers.sort((a, b) => b.deliveredOrders - a.deliveredOrders);

    return { customers, total, page: safePage, limit: safeLimit, counts, settings };
}
