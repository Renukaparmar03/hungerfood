import mongoose from 'mongoose';
import { computeSuggestedPrepMinutes } from '../services/prepTime.service.js';

const orderItemToppingSchema = new mongoose.Schema(
    {
        id: { type: String, trim: true, default: '' },
        name: { type: String, required: true, trim: true },
        price: { type: Number, required: true, min: 0, default: 0 }
    },
    { _id: false }
);

const orderItemSchema = new mongoose.Schema(
    {
        itemId: { type: String, required: true, trim: true },
        name: { type: String, required: true, trim: true },
        variantId: { type: String, trim: true, default: '' },
        variantName: { type: String, trim: true, default: '' },
        variantPrice: { type: Number, min: 0, default: 0 },
        // Toppings the customer picked. `price` below already includes them.
        toppings: { type: [orderItemToppingSchema], default: [] },
        toppingsTotal: { type: Number, min: 0, default: 0 },
        basePrice: { type: Number, min: 0, default: null },
        price: { type: Number, required: true, min: 0 },
        originalPrice: { type: Number, min: 0, default: null },
        quantity: { type: Number, required: true, min: 1 },
        isVeg: { type: Boolean, default: true },
        image: { type: String, default: '' },
        notes: { type: String, default: '' }
    },
    { _id: false }
);

const deliveryAddressSchema = new mongoose.Schema(
    {
        label: { type: String, enum: ['Home', 'Office', 'Other'], default: 'Home' },
        name: { type: String, default: '', trim: true },
        fullName: { type: String, default: '', trim: true },
        street: { type: String, required: true, trim: true },
        additionalDetails: { type: String, default: '', trim: true },
        city: { type: String, required: true, trim: true },
        state: { type: String, required: true, trim: true },
        zipCode: { type: String, default: '', trim: true },
        phone: { type: String, default: '', trim: true },
        location: {
            type: { type: String, enum: ['Point'], default: 'Point' },
            coordinates: { type: [Number], default: undefined }
        }
    },
    { _id: false }
);

const pricingSchema = new mongoose.Schema(
    {
        subtotal: { type: Number, required: true, min: 0 },
        tax: { type: Number, default: 0, min: 0 },
        packagingFee: { type: Number, default: 0, min: 0 },
        deliveryFee: { type: Number, default: 0, min: 0 },
        platformFee: { type: Number, default: 0, min: 0 },
        // Area-based surge charged to the customer. No GST; kept fully by the platform.
        surgeCharge: { type: Number, default: 0, min: 0 },
        surgeLabel: { type: String, default: '', trim: true },
        restaurantCommission: { type: Number, default: 0, min: 0 },
        gstOnItem: { type: Number, default: 0, min: 0 },
        gstOnCommission: { type: Number, default: 0, min: 0 },
        paymentGatewayFee: { type: Number, default: 0, min: 0 },
        tcs: { type: Number, default: 0, min: 0 },
        discount: { type: Number, default: 0, min: 0 },
        // Coupon snapshot (server-computed at order time).
        couponCode: { type: String, default: "", trim: true },
        couponOfferId: { type: String, default: "" },
        couponDeliveryDiscount: { type: Number, default: 0, min: 0 },
        couponFundedBy: { type: String, enum: ["", "admin", "restaurant"], default: "" },
        // Part of discount/cashback the restaurant pays for (deducted from its share).
        restaurantFundedDiscount: { type: Number, default: 0, min: 0 },
        cashbackAmount: { type: Number, default: 0, min: 0 },
        cashbackCredited: { type: Boolean, default: false },
        total: { type: Number, required: true, min: 0 },
        currency: { type: String, default: 'INR' }
    },
    { _id: false }
);

const paymentSchema = new mongoose.Schema(
    {
        method: {
            type: String,
            enum: ['cash', 'razorpay', 'razorpay_qr', 'wallet'],
            required: true
        },
        status: {
            type: String,
            enum: [
                'cod_pending',
                'created',
                'authorized',
                'paid',
                'failed',
                'refunded',
                'pending_qr'
            ],
            default: 'cod_pending'
        },
        amountDue: { type: Number, min: 0 },
        razorpay: {
            orderId: { type: String },
            paymentId: { type: String },
            signature: { type: String }
        },
        qr: {
            qrId: { type: String },
            imageUrl: { type: String },
            amount: { type: Number, min: 0 },
            paymentLinkId: { type: String },
            shortUrl: { type: String },
            status: { type: String },
            expiresAt: { type: Date }
        },
        // ✅ NEW: Added refund object to track refund status without breaking existing flow
        refund: {
            status: { 
                type: String, 
                enum: ['none', 'pending', 'processed', 'failed'], 
                default: 'none' 
            },
            destination: {
                type: String,
                enum: ['source', 'wallet'],
                default: 'source'
            },
            amount: { type: Number, default: 0 },
            refundId: { type: String, default: '' },
            processedAt: { type: Date }
        }
    },
    { _id: false }
);

const dispatchSchema = new mongoose.Schema(
    {
        modeAtCreation: { type: String, enum: ['auto'], default: 'auto' },
        status: {
            type: String,
            enum: ['unassigned', 'assigned', 'accepted', 'rejected', 'cancelled'],
            default: 'unassigned'
        },
        deliveryPartnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner', default: null },
        assignedAt: { type: Date },
        acceptedAt: { type: Date },
        /** List of partners who were offered this order (to avoid repeats and track timeouts) */
        offeredTo: [{
            partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner' },
            at: { type: Date, default: Date.now },
            action: { type: String, enum: ['offered', 'rejected', 'timeout'], default: 'offered' },
            allowOverLimit: { type: Boolean, default: false },
            requiredCashForOrder: { type: Number, default: 0 }
        }],
        /** Current radius-expansion attempt (1 = first tier, increments every ~20s) */
        dispatchAttempt: { type: Number, default: 1, min: 1 },
        dispatchingAt: { type: Date },
        /** A rider released this accepted order; re-dispatch waits until the food is ready. */
        waitingForReady: { type: Boolean, default: false },
        /** Riders who accepted and then released this order (newest last). */
        releases: [{
            partnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodDeliveryPartner' },
            at: { type: Date, default: Date.now },
            reason: { type: String, default: '', trim: true },
            orderStatus: { type: String, default: '' },
            reachedPickup: { type: Boolean, default: false },
            _id: false
        }]
    },
    { _id: false }
);

const deliveryStateSchema = new mongoose.Schema(
    {
        currentPhase: {
            type: String,
            enum: [
                'en_route_to_pickup',
                'at_pickup',
                'en_route_to_delivery',
                'at_drop',
                'delivered',
                'completed'
            ],
            default: 'en_route_to_pickup'
        },
        status: { type: String, default: '' },
        reachedPickupAt: { type: Date, default: null },
        reachedDropAt: { type: Date, default: null },
        pickedUpAt: { type: Date, default: null },
        deliveredAt: { type: Date, default: null },
        // Photo the rider clicks at the restaurant on pickup (replaces the restaurant pickup OTP).
        billImageUrl: { type: String, default: null },
        // Photo the rider clicks at the customer's door when the customer OTP is skipped.
        deliveryPhotoUrl: { type: String, default: null }
    },
    { _id: false }
);

const statusHistorySchema = new mongoose.Schema(
    {
        at: { type: Date, default: Date.now },
        byRole: { type: String, enum: ['USER', 'RESTAURANT', 'DELIVERY_PARTNER', 'ADMIN', 'SYSTEM'] },
        byId: { type: mongoose.Schema.Types.ObjectId },
        from: { type: String },
        to: { type: String },
        note: { type: String, default: '' }
    },
    { _id: false }
);

const orderEntityRatingSchema = new mongoose.Schema(
    {
        rating: { type: Number, min: 1, max: 5 },
        comment: { type: String, default: '', trim: true },
        ratedAt: { type: Date, default: Date.now }
    },
    { _id: false }
);

const orderRatingsSchema = new mongoose.Schema(
    {
        restaurant: { type: orderEntityRatingSchema, default: undefined },
        deliveryPartner: { type: orderEntityRatingSchema, default: undefined }
    },
    { _id: false }
);

const deliveryVerificationSchema = new mongoose.Schema(
    {
        dropOtp: {
            required: { type: Boolean, default: false },
            verified: { type: Boolean, default: false }
        },
        pickupOtp: {
            required: { type: Boolean, default: true },
            verified: { type: Boolean, default: false },
            requestedAt: { type: Date, default: null }
        }
    },
    { _id: false }
);

const callAlertSchema = new mongoose.Schema(
    {
        primaryCallStatus: {
            type: String,
            enum: ['none', 'in_progress', 'completed', 'failed', 'skipped'],
            default: 'none'
        },
        primaryCalledAt: { type: Date, default: null },
        primaryPhoneNumber: { type: String, default: '', trim: true },
        primaryCampaignResponse: { type: mongoose.Schema.Types.Mixed, default: null },

        secondaryCallStatus: {
            type: String,
            enum: ['none', 'in_progress', 'completed', 'failed', 'skipped'],
            default: 'none'
        },
        secondaryCalledAt: { type: Date, default: null },
        secondaryPhoneNumber: { type: String, default: '', trim: true },
        secondaryCampaignResponse: { type: mongoose.Schema.Types.Mixed, default: null },

        autoCancelStatus: {
            type: String,
            enum: ['none', 'in_progress', 'cancelled', 'skipped'],
            default: 'none'
        },
        autoCancelledAt: { type: Date, default: null },
        autoCancelReason: { type: String, default: '' }
    },
    { _id: false }
);

/** One line of an "item unavailable" issue or of an adjustment (missing / removed / added item). */
const itemIssueLineSchema = new mongoose.Schema(
    {
        itemId: { type: String, required: true, trim: true },
        variantId: { type: String, trim: true, default: '' },
        variantName: { type: String, trim: true, default: '' },
        name: { type: String, required: true, trim: true },
        quantity: { type: Number, required: true, min: 1 },
        // Unit price incl. toppings, as charged on the order.
        price: { type: Number, required: true, min: 0 },
        // Position of the line in order.items when the issue was raised (-1 for added items).
        lineIndex: { type: Number, default: -1 },
        isVeg: { type: Boolean, default: true },
        image: { type: String, default: '' }
    },
    { _id: false }
);

/**
 * Restaurant said some items of a NEW order are unavailable. The order stays 'created' while the
 * customer decides (remove / replace / cancel). Only one issue is open at a time.
 *  awaiting_customer   -> customer has to choose (expiresAt: default action = remove + refund)
 *  awaiting_payment    -> customer chose a pricier replacement and must top up the wallet
 *  awaiting_restaurant -> replacement chosen; the restaurant must accept the changed order
 *  resolved / cancelled
 */
const itemIssueSchema = new mongoose.Schema(
    {
        status: {
            type: String,
            enum: ['awaiting_customer', 'awaiting_payment', 'awaiting_restaurant', 'resolved', 'cancelled'],
            default: 'awaiting_customer'
        },
        round: { type: Number, default: 1, min: 1 },
        items: { type: [itemIssueLineSchema], default: [] },
        note: { type: String, default: '', trim: true },
        prepTimeMinutes: { type: Number, default: null },
        raisedAt: { type: Date, default: null },
        expiresAt: { type: Date, default: null },
        /** Replacement waiting for the extra payment (status awaiting_payment). */
        pendingReplacement: { type: [itemIssueLineSchema], default: undefined },
        extraDue: { type: Number, default: 0, min: 0 },
        paymentExpiresAt: { type: Date, default: null },
        resolution: { type: String, enum: ['', 'removed', 'replaced', 'cancelled', 'auto_removed'], default: '' },
        resolvedBy: { type: String, enum: ['', 'USER', 'SYSTEM', 'RESTAURANT', 'ADMIN'], default: '' },
        resolvedAt: { type: Date, default: null },
        /** Replacement went back to the restaurant at this time (restaurant alert timers restart from here). */
        backToRestaurantAt: { type: Date, default: null }
    },
    { _id: false }
);

/** Permanent record of every bill change made through an item issue. */
const itemAdjustmentSchema = new mongoose.Schema(
    {
        at: { type: Date, default: Date.now },
        round: { type: Number, default: 1 },
        action: { type: String, enum: ['removed', 'replaced', 'auto_removed'], required: true },
        removed: { type: [itemIssueLineSchema], default: [] },
        added: { type: [itemIssueLineSchema], default: [] },
        totalBefore: { type: Number, default: 0 },
        totalAfter: { type: Number, default: 0 },
        refundAmount: { type: Number, default: 0 },
        extraAmount: { type: Number, default: 0 },
        /** due -> processed | pending | failed | manual_required. A due/failed refund is retried by the sweep. */
        refundStatus: { type: String, default: '' },
        key: { type: String, default: '' },
        by:{ type: String, default: 'USER' }
    },
    { _id: false }
);

const orderSchema = new mongoose.Schema(
    {
        order_id: {
            type: String,
            unique: true,
            sparse: true,
            index: true
        },
        /** Compatibility alias: satisfies rogue unique index 'orderId_1' found in legacy deployments. */
        orderId: {
            type: String,
            unique: true,
            sparse: true,
            index: true
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodUser',
            required: true
        },
        restaurantId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodRestaurant',
            required: true
        },
        zoneId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodZone',
            index: true
        },
        transactionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'FoodTransaction',
            index: true
        },
        items: {
            type: [orderItemSchema],
            required: true,
            validate: (v) => Array.isArray(v) && v.length > 0
        },
        deliveryAddress: {
            type: deliveryAddressSchema,
            required: true
        },
        customerName: { type: String, default: '', trim: true },
        customerPhone: { type: String, default: '', trim: true },
        pricing: {
            type: pricingSchema,
            required: false
        },
        /**
         * Denormalized payment snapshot for fast reads & legacy clients.
         * Authoritative audit trail: collection `food_order_payments` (FoodOrderPayment model).
         */
        payment: {
            type: paymentSchema,
            required: false
        },
        orderStatus: {
            type: String,
            enum: [
                'created',
                'confirmed',
                'preparing',
                'ready_for_pickup',
                'reached_pickup',
                'picked_up',
                'reached_drop',
                'delivered',
                'cancelled_by_user',
                'cancelled_by_restaurant',
                'cancelled_by_admin',
                'dead'
            ],
            default: 'created'
        },
        dispatch: {
            type: dispatchSchema,
            default: () => ({})
        },
        deliveryState: {
            type: deliveryStateSchema,
            default: () => ({})
        },
        statusHistory: {
            type: [statusHistorySchema],
            default: []
        },
        ratings: {
            type: orderRatingsSchema,
            default: () => ({})
        },
        restaurantNote: { type: String, default: '', trim: true },
        note: { type: String, default: '', trim: true },
        sendCutlery: { type: Boolean, default: true },
        deliveryFleet: { type: String, default: 'standard', trim: true },
        scheduledAt: { type: Date, default: null },
        /** 'takeaway' = customer collects from the restaurant (no rider, no delivery fee). */
        fulfillmentType: { type: String, enum: ['delivery', 'takeaway'], default: 'delivery', index: true },
        takeaway: {
            type: new mongoose.Schema(
                {
                    /** instant = reach the restaurant in the instant window; later = customer chose a time. */
                    mode: { type: String, enum: ['instant', 'later'], default: 'instant' },
                    /** The window shown to the customer (snapshot of settings at order time). */
                    instantMinMinutes: { type: Number, default: null },
                    instantMaxMinutes: { type: Number, default: null },
                    /** Customer's chosen pickup time (later mode). */
                    pickupAt: { type: Date, default: null },
                    /** Time the food is promised to be ready by (shown to the customer). */
                    readyBy: { type: Date, default: null },
                    readyAt: { type: Date, default: null },
                    handedOverAt: { type: Date, default: null },
                    /** Set when the customer slides "I'm Reached" at the restaurant to unlock OTP. */
                    customerReached: { type: Boolean, default: false },
                    customerReachedAt: { type: Date, default: null },
                    otpAttempts: { type: Number, default: 0 },
                    noShow: { type: Boolean, default: false },
                    noShowAt: { type: Date, default: null }
                },
                { _id: false }
            ),
            default: undefined
        },
        /** Open / last "item unavailable" issue (see itemIssueSchema). */
        itemIssue: { type: itemIssueSchema, default: undefined },
        itemAdjustments: { type: [itemAdjustmentSchema], default: undefined },
        riderEarning: { type: Number, default: 0, min: 0 },
        /** Restaurant -> customer distance (km) riderEarning was calculated from at order time. */
        deliveryDistanceKm: { type: Number, default: null, min: 0 },
        deliveryBonusAmount: { type: Number, default: 0, min: 0 },
        platformProfit: { type: Number, default: 0, min: 0 },
        /** Plain 4-digit OTP for pickup at restaurant. */
        pickupOtp: { type: String, default: '', select: false },
        /** Plain 4-digit OTP for handover; cleared after successful verify (never expose to partner in API responses). */
        deliveryOtp: { type: String, default: '', select: false },
        deliveryVerification: {
            type: deliveryVerificationSchema,
            default: () => ({})
        },
        /** Latest rider location for this specific order (GeoJSON Point) */
        lastRiderLocation: {
            type: { type: String, enum: ['Point'] },
            coordinates: { type: [Number] }
        },
        /** Food preparation timer (set by the restaurant when it accepts the order). */
        prepTimeMinutes: { type: Number, default: null, min: 0 },
        /** Slowest item's preparation time; pre-fills the restaurant's accept popup. */
        suggestedPrepMinutes: { type: Number, default: null, min: 0 },
        prepStartedAt: { type: Date, default: null },
        prepReadyBy: { type: Date, default: null },
        /** Someone else (friend/relative) who will receive this order; rider calls this number. */
        recipient: {
            name: { type: String, default: '', trim: true },
            phone: { type: String, default: '', trim: true }
        },
        /** Secret token for the public "track this order" link. */
        shareToken: { type: String, default: undefined, select: false },
        callAlert: {
            type: callAlertSchema,
            default: () => ({})
        },
        /**
         * Set when the customer cancelled AFTER the rider picked the food up (Food Rescue).
         * The fee is kept by the platform, the rest was refunded, the food went to rescue.
         */
        cancelAfterPickup: {
            type: new mongoose.Schema(
                {
                    at: { type: Date, default: null },
                    fee: { type: Number, default: 0, min: 0 },
                    refundAmount: { type: Number, default: 0, min: 0 },
                    rescueId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodRescue', default: null }
                },
                { _id: false }
            ),
            default: undefined
        },
        /**
         * Set on a SALE order of rescued food (bought from a rider or from the hub).
         * The restaurant is not paid again for these and does not see them.
         */
        rescue: {
            type: new mongoose.Schema(
                {
                    isRescue: { type: Boolean, default: true },
                    rescueId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodRescue' },
                    source: { type: String, enum: ['rider', 'hub'], default: 'rider' },
                    /** Pickup point for hub sales (riders go here instead of the restaurant). */
                    pickup: {
                        name: { type: String, default: '' },
                        address: { type: String, default: '' },
                        phone: { type: String, default: '' },
                        lat: { type: Number, default: null },
                        lng: { type: Number, default: null }
                    },
                    originalPrice: { type: Number, default: 0 }
                },
                { _id: false }
            ),
            default: undefined
        }
    },
    {
        collection: 'food_orders',
        timestamps: true
    }
);

orderSchema.index({ 'deliveryAddress.location': '2dsphere' });
orderSchema.index({ lastRiderLocation: '2dsphere' });
orderSchema.index({ shareToken: 1 }, { unique: true, sparse: true });
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ restaurantId: 1, orderStatus: 1, createdAt: -1 });
orderSchema.index({ 'dispatch.deliveryPartnerId': 1, orderStatus: 1 });
orderSchema.index({ 'dispatch.status': 1, orderStatus: 1 });
orderSchema.index({ orderStatus: 1, 'callAlert.primaryCallStatus': 1, createdAt: 1 });
orderSchema.index({ orderStatus: 1, 'callAlert.secondaryCallStatus': 1, 'callAlert.primaryCalledAt': 1 });
orderSchema.index({ orderStatus: 1, 'callAlert.secondaryCallStatus': 1, 'callAlert.secondaryCalledAt': 1, 'callAlert.autoCancelStatus': 1 });
orderSchema.index({ 'dispatch.status': 1, orderStatus: 1, updatedAt: -1 });
orderSchema.index({ 'dispatch.deliveryPartnerId': 1, 'dispatch.status': 1, updatedAt: -1 });
orderSchema.index({ 'payment.status': 1, createdAt: -1 });
orderSchema.index({ 'payment.method': 1, createdAt: -1 });
orderSchema.index({ 'rescue.rescueId': 1 }, { sparse: true });
orderSchema.index({ userId: 1, 'cancelAfterPickup.at': -1 }, { sparse: true });
orderSchema.index({ restaurantId: 1, fulfillmentType: 1, createdAt: -1 });
orderSchema.index({ fulfillmentType: 1, orderStatus: 1, createdAt: 1 });
orderSchema.index({ 'itemIssue.status': 1, 'itemIssue.expiresAt': 1 }, { sparse: true });

orderSchema.pre('save', async function (next) {
    if (!this.order_id) {
        const timestamp = Date.now().toString().slice(-4);
        const random = Math.floor(100 + Math.random() * 900);
        this.order_id = `FOD-${timestamp}${random}`;
    }
    // Synchronize camelCase alias to satisfy unique index 'orderId_1'
    if (this.order_id) {
        this.orderId = this.order_id;
    }
    if (this.isNew && !this.suggestedPrepMinutes) {
        try {
            this.suggestedPrepMinutes = await computeSuggestedPrepMinutes(this.items);
        } catch {
            // Never block an order because of the timer; accepting falls back to 20 minutes.
        }
    }
    next();
});

export const FoodOrder = mongoose.model('FoodOrder', orderSchema);

const settingsSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true, trim: true },
        dispatchMode: { type: String, enum: ['auto'], default: 'auto' },

        updatedBy: {
            role: { type: String },
            adminId: { type: mongoose.Schema.Types.ObjectId },
            at: { type: Date }
        }
    },
    { collection: 'food_settings', timestamps: true }
);

export const FoodSettings = mongoose.model('FoodSettings', settingsSchema);
