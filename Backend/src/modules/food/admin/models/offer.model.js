import mongoose from 'mongoose';

export const OFFER_TYPES = [
    'percentage',
    'flat-price',
    'free-delivery',
    'bogo',
    'free-item',
    'combo',
    'cashback'
];

const comboItemSchema = new mongoose.Schema(
    {
        itemId: { type: String, required: true, trim: true },
        name: { type: String, trim: true, default: '' },
        quantity: { type: Number, default: 1, min: 1 }
    },
    { _id: false }
);

const foodOfferSchema = new mongoose.Schema(
    {
        couponCode: { type: String, required: true, trim: true, uppercase: true, unique: true },
        title: { type: String, trim: true, default: '' },
        description: { type: String, trim: true, default: '' },
        // Festival / seasonal / flash label shown on the offer card (optional).
        tag: { type: String, enum: ['', 'festival', 'seasonal', 'flash'], default: '' },

        // What the offer does. For cashback, discountValue is % or flat per `cashbackMode`.
        discountType: { type: String, enum: OFFER_TYPES, default: 'percentage', index: true },
        discountValue: { type: Number, default: 0, min: 0 },
        cashbackMode: { type: String, enum: ['percentage', 'flat'], default: 'percentage' },
        maxDiscount: { type: Number, default: null, min: 0 },

        // BOGO: buy `buyQty`, get `getQty` (cheapest eligible units) free.
        buyQty: { type: Number, default: 1, min: 1 },
        getQty: { type: Number, default: 1, min: 1 },
        // Free item: this item (must be in the cart) is free, one unit per order.
        freeItemId: { type: String, trim: true, default: '' },
        freeItemName: { type: String, trim: true, default: '' },
        // Combo: all comboItems together cost comboPrice.
        comboItems: { type: [comboItemSchema], default: [] },
        comboPrice: { type: Number, default: null, min: 0 },

        // Who can use it.
        tier: { type: String, enum: ['all', 'bronze', 'gold', 'platinum'], default: 'all', index: true },
        customerScope: { type: String, enum: ['all', 'first-time', 'referred', 'repeat'], default: 'all', index: true },
        // customerScope=repeat: eligible on every Nth order (5 => 5th, 10th, ...).
        loyaltyEveryNth: { type: Number, default: null, min: 2 },
        isFirstOrderOnly: { type: Boolean, default: false },

        // Where it applies.
        restaurantScope: { type: String, enum: ['all', 'selected'], default: 'all', index: true },
        restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodRestaurant' },
        zoneIds: { type: [mongoose.Schema.Types.ObjectId], default: [] },
        applyOn: { type: String, enum: ['order', 'items', 'categories'], default: 'order' },
        itemIds: { type: [String], default: [] },
        categoryIds: { type: [String], default: [] },

        // When / how it can be used.
        minOrderValue: { type: Number, default: 0, min: 0 },
        paymentMethods: { type: [String], default: [] },
        daysOfWeek: { type: [Number], default: [] },
        startTime: { type: String, default: '' },
        endTime: { type: String, default: '' },
        autoApply: { type: Boolean, default: false },
        usageLimit: { type: Number, default: null, min: 0 },
        perUserLimit: { type: Number, default: null, min: 0 },
        usedCount: { type: Number, default: 0, min: 0 },
        startDate: { type: Date },
        endDate: { type: Date },
        status: { type: String, enum: ['active', 'paused', 'inactive'], default: 'active', index: true },
        showInCart: { type: Boolean, default: true },

        // Who created it. Restaurant offers need admin approval and are funded by the restaurant.
        createdBy: { type: String, enum: ['admin', 'restaurant'], default: 'admin', index: true },
        approvalStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved', index: true },
        rejectionReason: { type: String, trim: true, default: '' },
        requestedAt: { type: Date },
        reviewedAt: { type: Date }
    },
    { collection: 'food_offers', timestamps: true }
);

foodOfferSchema.index({ restaurantId: 1, createdAt: -1 });
foodOfferSchema.index({ createdBy: 1, approvalStatus: 1, createdAt: -1 });

export const FoodOffer = mongoose.model('FoodOffer', foodOfferSchema);
