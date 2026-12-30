import mongoose from 'mongoose';
import { FoodItem } from '../../admin/models/food.model.js';

export const DEFAULT_ITEM_PREP_MINUTES = 20;
export const MAX_PREP_MINUTES = 180;

/** "10-20 mins" -> 20 (upper end of the range). Returns null when there is no number. */
export function parsePrepMinutes(value) {
    const numbers = String(value || '').match(/\d+/g);
    if (!numbers) return null;
    const minutes = Math.max(...numbers.map(Number));
    return minutes > 0 ? minutes : null;
}

/**
 * Items are cooked side by side, so the order takes as long as its slowest item.
 * Quantity does not matter; an item without a preparation time counts as 20 minutes.
 */
export async function computeSuggestedPrepMinutes(items = []) {
    const ids = items.map((i) => String(i?.itemId || ''));
    const validIds = ids.filter((id) => mongoose.isValidObjectId(id));
    const foods = validIds.length
        ? await FoodItem.find({ _id: { $in: validIds } }).select('preparationTime').lean()
        : [];
    const byId = new Map(foods.map((f) => [String(f._id), parsePrepMinutes(f.preparationTime)]));
    const minutes = ids.map((id) => byId.get(id) || DEFAULT_ITEM_PREP_MINUTES);
    return Math.min(MAX_PREP_MINUTES, minutes.length ? Math.max(...minutes) : DEFAULT_ITEM_PREP_MINUTES);
}
