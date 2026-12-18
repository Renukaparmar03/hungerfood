import mongoose from 'mongoose';

/**
 * Food Rescue settings (one document, key "default"). Everything here is set by the admin;
 * rescue.settings.service.js fills in defaults for anything missing.
 */
const rescueSettingsSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true, default: 'default' },

        /** Master switch: off = users cannot cancel after pickup and nothing is rescued. */
        enabled: { type: Boolean, default: true },

        // ----- Cancellation after pickup (charged to the customer who cancels) -----
        /** 'percent' of the order total, or a 'flat' amount. */
        cancellationFeeType: { type: String, enum: ['percent', 'flat'], default: 'percent' },
        cancellationFeeValue: { type: Number, default: 50, min: 0 },
        /** The fee is never lower than this (still capped at what the customer paid). */
        minCancellationFee: { type: Number, default: 0, min: 0 },
        /** Most post-pickup cancellations one customer may make in 24 hours. 0 = no limit. */
        maxCancellationsPerUserPerDay: { type: Number, default: 2, min: 0 },

        // ----- Payouts -----
        /** % of the original rider earning the rider still gets when the customer cancels. */
        riderCancelPayPercent: { type: Number, default: 100, min: 0, max: 100 },
        /** Flat amount the rider gets for dropping unsold food at the hub. */
        hubDropPay: { type: Number, default: 20, min: 0 },
        /** Credit the restaurant its full share of the cancelled order. */
        payRestaurantOnCancel: { type: Boolean, default: true },

        // ----- Rescue sale -----
        /** Discount on the original food price (subtotal + packaging). */
        rescueDiscountPercent: { type: Number, default: 50, min: 0, max: 100 },
        /** Delivery fee the rescue buyer pays (rider deliveries and hub deliveries). */
        rescueDeliveryFee: { type: Number, default: 30, min: 0 },
        /** Offer radius around the rider, widened tier by tier (km). */
        offerRadiusTiersKm: { type: [Number], default: [3, 5, 8] },
        /** Total time the food is offered to nearby users before it goes to the hub. */
        offerWindowMinutes: { type: Number, default: 6, min: 1, max: 60 },
        /** Time a user who accepted has to finish paying. */
        paymentWindowMinutes: { type: Number, default: 3, min: 1, max: 30 },
        /** Most users notified per radius tier. */
        maxUsersPerTier: { type: Number, default: 200, min: 1 },
        /** Food is safe to sell for this long after it was picked up from the restaurant. */
        foodShelfLifeMinutes: { type: Number, default: 180, min: 15 },

        // ----- Hub (single hub, single zone) -----
        hub: {
            name: { type: String, trim: true, default: '' },
            address: { type: String, trim: true, default: '' },
            phone: { type: String, trim: true, default: '' },
            lat: { type: Number, default: null },
            lng: { type: Number, default: null }
        },
        /** Hub ("Refresh Food") items are only sold to addresses within this distance of the hub (km). */
        hubDeliveryRadiusKm: { type: Number, default: 15, min: 1 },

        updatedBy: {
            adminId: { type: mongoose.Schema.Types.ObjectId, default: null },
            at: { type: Date, default: null }
        }
    },
    { collection: 'food_rescue_settings', timestamps: true }
);

export const FoodRescueSettings = mongoose.model('FoodRescueSettings', rescueSettingsSchema);
