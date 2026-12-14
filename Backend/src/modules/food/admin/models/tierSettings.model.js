import mongoose from 'mongoose';

/**
 * Customer tier thresholds (singleton document).
 * Tier is derived from the number of DELIVERED orders:
 *   Bronze   : 0 .. goldMinOrders-1
 *   Gold     : goldMinOrders .. platinumMinOrders-1
 *   Platinum : platinumMinOrders+
 */
const tierSettingsSchema = new mongoose.Schema(
    {
        goldMinOrders: { type: Number, default: 10, min: 1 },
        platinumMinOrders: { type: Number, default: 30, min: 2 }
    },
    { collection: 'food_tier_settings', timestamps: true }
);

export const FoodTierSettings = mongoose.model('FoodTierSettings', tierSettingsSchema);
