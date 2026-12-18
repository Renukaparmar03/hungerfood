import mongoose from 'mongoose';

/**
 * One rescued meal: the food of an order the customer cancelled after the rider picked it up.
 *
 * Lifecycle
 *   offering      rider holds the food, nearby users are being offered it
 *   claimed       a user accepted and is paying (rider still holds the food)
 *   assigned      paid -> a sale order exists and the same rider is delivering it
 *   to_hub        nobody bought it in time -> rider is taking it to the hub
 *   at_hub        in hub stock ("Refresh Food"), on sale
 *   hub_claimed   a user accepted a hub item and is paying
 *   hub_assigned  paid -> a sale order exists, a rider picks it up from the hub
 *   delivered     sold and delivered                      (final)
 *   expired       shelf life over, waiting for disposal
 *   donated / discarded / cancelled                       (final)
 */
export const RESCUE_STATUSES = Object.freeze([
    'offering',
    'claimed',
    'assigned',
    'to_hub',
    'at_hub',
    'hub_claimed',
    'hub_assigned',
    'delivered',
    'expired',
    'donated',
    'discarded',
    'cancelled'
]);

/** The rider still has the food in the bag. */
export const RIDER_HOLDING_STATUSES = Object.freeze(['offering', 'claimed', 'to_hub']);
/**
 * Can still be bought by a user (unless the admin stopped the sale: sale.stoppedAt).
 * to_hub: the rider is taking unsold food to the hub; it stays on sale meanwhile and a buyer
 * is served by that same rider.
 */
export const ON_SALE_STATUSES = Object.freeze(['offering', 'to_hub', 'at_hub']);
/** On sale in repeating timed rounds after the first live offer ended unsold. */
export const SALE_ROUND_STATUSES = Object.freeze(['to_hub', 'at_hub']);
export const FINAL_STATUSES = Object.freeze(['delivered', 'donated', 'discarded', 'cancelled']);

const rescueItemSchema = new mongoose.Schema(
    {
        itemId: { type: String, trim: true, default: '' },
        name: { type: String, trim: true, required: true },
        variantName: { type: String, trim: true, default: '' },
        quantity: { type: Number, min: 1, default: 1 },
        price: { type: Number, min: 0, default: 0 },
        isVeg: { type: Boolean, default: true },
        image: { type: String, default: '' }
    },
    { _id: false }
);

const pointSchema = new mongoose.Schema(
    {
        lat: { type: Number, default: null },
        lng: { type: Number, default: null }
    },
    { _id: false }
);

const timelineSchema = new mongoose.Schema(
    {
        at: { type: Date, default: Date.now },
        status: { type: String, trim: true },
        note: { type: String, default: '' },
        byRole: { type: String, enum: ['USER', 'DELIVERY_PARTNER', 'ADMIN', 'SYSTEM'], default: 'SYSTEM' },
        byId: { type: mongoose.Schema.Types.ObjectId, default: null }
    },
    { _id: false }
);

const rescueSchema = new mongoose.Schema(
    {
        rescueCode: { type: String, unique: true, sparse: true, index: true },
        status: { type: String, enum: RESCUE_STATUSES, default: 'offering', index: true },

        // ----- Where the food came from -----
        originalOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodOrder', required: true, unique: true },
        originalOrderCode: { type: String, default: '' },
        originalUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodUser', required: true, index: true },
        restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodRestaurant', required: true, index: true },
        restaurantName: { type: String, default: '' },
        zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodZone', default: null },
        items: { type: [rescueItemSchema], default: [] },
        /** Food value of the original order (subtotal + packaging). */
        originalFoodValue: { type: Number, default: 0, min: 0 },
        originalTotal: { type: Number, default: 0, min: 0 },

        // ----- Sale price -----
        price: { type: Number, default: 0, min: 0 },
        deliveryFee: { type: Number, default: 0, min: 0 },
        discountPercent: { type: Number, default: 0, min: 0, max: 100 },

        // ----- Food safety -----
        pickedUpAt: { type: Date, default: null },
        expiresAt: { type: Date, required: true, index: true },

        // ----- Rider holding the food -----
        riderId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null, index: true },
        /** Where the food was when the order was cancelled (centre of the offer radius). */
        origin: { type: pointSchema, default: () => ({}) },

        // ----- Offer to nearby users -----
        offer: {
            startedAt: { type: Date, default: null },
            endsAt: { type: Date, default: null },
            tier: { type: Number, default: 0 },
            tierEndsAt: { type: Date, default: null },
            notifiedCount: { type: Number, default: 0 },
            /** Users already notified (so a wider tier does not notify them twice). */
            notifiedUserIds: { type: [mongoose.Schema.Types.ObjectId], default: [], select: false }
        },

        // ----- Current claim (a user accepted and is paying) -----
        claim: {
            userId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodUser', default: null },
            orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodOrder', default: null },
            claimedAt: { type: Date, default: null },
            expiresAt: { type: Date, default: null },
            /** Status to go back to if the payment is not finished in time. */
            returnTo: { type: String, enum: ['', 'offering', 'to_hub', 'at_hub'], default: '' }
        },
        /**
         * Timed sale rounds after the live offer ended unsold ("Food on High Sale"): every
         * round runs for offerWindowMinutes; when nobody buys, the next round starts (timer
         * resets) until the admin stops the sale or the food's shelf life ends.
         */
        sale: {
            startedAt: { type: Date, default: null },
            round: { type: Number, default: 0 },
            roundEndsAt: { type: Date, default: null },
            /** Admin stopped the sale ("Mark expired"): users no longer see or buy it. */
            stoppedAt: { type: Date, default: null },
            stoppedBy: { type: mongoose.Schema.Types.ObjectId, default: null }
        },

        /** Users whose claim lapsed (unpaid). Kept for the admin and abuse checks. */
        lapsedClaims: { type: Number, default: 0 },

        // ----- Sale -----
        saleOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodOrder', default: null, index: true },
        buyerUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodUser', default: null, index: true },
        soldFrom: { type: String, enum: ['', 'rider', 'hub'], default: '' },
        soldAt: { type: Date, default: null },
        deliveredAt: { type: Date, default: null },

        // ----- Hub -----
        hub: {
            name: { type: String, default: '' },
            address: { type: String, default: '' },
            phone: { type: String, default: '' },
            lat: { type: Number, default: null },
            lng: { type: Number, default: null },
            sentAt: { type: Date, default: null },
            droppedAt: { type: Date, default: null },
            dropPhotoUrl: { type: String, default: '' },
            receivedByAdminId: { type: mongoose.Schema.Types.ObjectId, default: null }
        },

        // ----- Disposal -----
        disposal: {
            type: { type: String, enum: ['', 'donated', 'discarded', 'cancelled'], default: '' },
            at: { type: Date, default: null },
            note: { type: String, default: '' },
            adminId: { type: mongoose.Schema.Types.ObjectId, default: null }
        },

        // ----- Money (snapshot, for the admin) -----
        finance: {
            paymentMethod: { type: String, default: '' },
            cancellationFee: { type: Number, default: 0 },
            refundAmount: { type: Number, default: 0 },
            refundStatus: { type: String, default: '' },
            restaurantCredit: { type: Number, default: 0 },
            restaurantCredited: { type: Boolean, default: false },
            riderCancelPay: { type: Number, default: 0 },
            riderCancelPaid: { type: Boolean, default: false },
            riderHubPay: { type: Number, default: 0 },
            riderHubPaid: { type: Boolean, default: false },
            saleAmount: { type: Number, default: 0 }
        },

        cancelReason: { type: String, default: '' },
        timeline: { type: [timelineSchema], default: [] }
    },
    { collection: 'food_rescues', timestamps: true }
);

rescueSchema.index({ status: 1, createdAt: -1 });
rescueSchema.index({ status: 1, 'offer.tierEndsAt': 1 });
rescueSchema.index({ status: 1, 'claim.expiresAt': 1 });
rescueSchema.index({ 'claim.userId': 1, status: 1 });
rescueSchema.index({ status: 1, 'sale.roundEndsAt': 1 });

rescueSchema.pre('save', function (next) {
    if (!this.rescueCode) {
        const stamp = Date.now().toString(36).slice(-4).toUpperCase();
        const rand = Math.floor(100 + Math.random() * 900);
        this.rescueCode = `RSQ-${stamp}${rand}`;
    }
    next();
});

export const FoodRescue = mongoose.model('FoodRescue', rescueSchema);
