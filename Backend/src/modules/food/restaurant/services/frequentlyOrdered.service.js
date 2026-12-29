import { ValidationError } from '../../../../core/auth/errors.js';
import { FoodRestaurant } from '../models/restaurant.model.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { FoodOrder } from '../../orders/models/order.model.js';

const LOOKBACK_DAYS = 90;
const MAX_ORDERS = 5000;
const MAX_COMBOS = 5;
// One popular dish must not fill every card.
const MAX_COMBOS_PER_ITEM = 2;
// Very large orders (parties) say little about what goes together and explode the pair count.
const MAX_ITEMS_PER_ORDER = 15;

/** Pairs of dishes ordered together, ranked by the number of distinct customers. */
export function buildCombos(orders = [], { allowedItemIds, minCustomers = 5 } = {}) {
    const pairs = new Map();
    for (const order of orders) {
        const ids = [...new Set(
            (order?.items || [])
                // Some old lines carry the cart line id: "<itemId>::<variant>::<toppings>".
                .map((item) => String(item?.itemId || '').split('::')[0])
                .filter((id) => id && (!allowedItemIds || allowedItemIds.has(id)))
        )].sort();
        if (ids.length < 2 || ids.length > MAX_ITEMS_PER_ORDER) continue;

        const userId = String(order.userId || '');
        for (let i = 0; i < ids.length; i += 1) {
            for (let j = i + 1; j < ids.length; j += 1) {
                const key = `${ids[i]}|${ids[j]}`;
                let pair = pairs.get(key);
                if (!pair) {
                    pair = { itemIds: [ids[i], ids[j]], customers: new Set(), orders: 0 };
                    pairs.set(key, pair);
                }
                pair.customers.add(userId);
                pair.orders += 1;
            }
        }
    }

    const ranked = [...pairs.values()]
        .filter((pair) => pair.customers.size >= minCustomers)
        .sort((a, b) => b.customers.size - a.customers.size || b.orders - a.orders);

    const used = new Map();
    const combos = [];
    for (const pair of ranked) {
        if (combos.length >= MAX_COMBOS) break;
        if (pair.itemIds.some((id) => (used.get(id) || 0) >= MAX_COMBOS_PER_ITEM)) continue;
        pair.itemIds.forEach((id) => used.set(id, (used.get(id) || 0) + 1));
        combos.push({ itemIds: pair.itemIds, customerCount: pair.customers.size });
    }
    return combos;
}

export async function getFrequentlyOrderedTogether(restaurantIdOrSlug) {
    const value = String(restaurantIdOrSlug || '').trim();
    if (!value) throw new ValidationError('Restaurant id is required');

    const filter = /^[0-9a-fA-F]{24}$/.test(value)
        ? { _id: value }
        : { restaurantNameNormalized: value.toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ') };
    const restaurant = await FoodRestaurant.findOne({ ...filter, status: 'approved' }).select('_id').lean();
    if (!restaurant) return null;

    const since = new Date(Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const [orders, foods] = await Promise.all([
        FoodOrder.find({ restaurantId: restaurant._id, orderStatus: 'delivered', createdAt: { $gte: since } })
            .sort({ createdAt: -1 })
            .limit(MAX_ORDERS)
            .select('userId items.itemId')
            .lean(),
        FoodItem.find({ restaurantId: restaurant._id, approvalStatus: 'approved', isAvailable: { $ne: false } })
            .select('_id')
            .lean()
    ]);

    // Lower this (e.g. to 1) on a test server that has few orders.
    const minCustomers = Number(process.env.FREQUENTLY_ORDERED_MIN_CUSTOMERS) || 5;
    return buildCombos(orders, { allowedItemIds: new Set(foods.map((food) => String(food._id))), minCustomers });
}
