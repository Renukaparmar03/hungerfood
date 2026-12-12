import mongoose from 'mongoose';

const deliveryFeeRangeSchema = new mongoose.Schema(
    {
        min: { type: Number, required: true, min: 0 },
        max: { type: Number, required: true, min: 0 },
        fee: { type: Number, required: true, min: 0 }
    },
    { _id: false }
);

const surgeAreaSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        // Charge applies only inside this zone's boundary AND inside the circle below.
        zoneId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodZone', required: true },
        center: {
            latitude: { type: Number, required: true, min: -90, max: 90 },
            longitude: { type: Number, required: true, min: -180, max: 180 }
        },
        radiusKm: { type: Number, required: true, min: 0 },
        // Fixed amount in INR. No GST; kept entirely by the platform.
        amount: { type: Number, required: true, min: 0 },
        // Shown to the customer next to the charge. Empty -> "Surge charges".
        message: { type: String, trim: true, default: '' },
        isActive: { type: Boolean, default: true }
    },
    { _id: true }
);

const feeSettingsSchema = new mongoose.Schema(
    {
        // No defaults here; admin must explicitly configure values.
        deliveryFee: { type: Number, min: 0 },
        deliveryFeeRanges: { type: [deliveryFeeRangeSchema], default: [] },
        freeDeliveryUpTo: { type: Number, min: 0 },
        freeDeliveryThreshold: { type: Number, min: 0 },
        platformFee: { type: Number, min: 0 },
        packagingFee: { type: Number, min: 0 },
        gstRate: { type: Number, min: 0, max: 100 },
        gstOnDeliveryFee: { type: Number, min: 0, max: 100, default: 0 },
        gstOnPlatformFee: { type: Number, min: 0, max: 100, default: 0 },
        gstOnPackagingFee: { type: Number, min: 0, max: 100, default: 0 },
        deliveryBonusAmount: { type: Number, min: 0, default: 0 },
        dispatchRadiusExpansionEnabled: { type: Boolean, default: true },
        dispatchRadiusTiers: { type: [Number], default: [2, 4, 6, 8, 15] },
        surgeAreas: { type: [surgeAreaSchema], default: [] },
        globalRestaurantCommission: { type: Number, min: 0, default: 0 },
        globalGstOnItem: { type: Number, min: 0, max: 100, default: 0 },
        globalGstOnCommission: { type: Number, min: 0, max: 100, default: 18 },
        globalPaymentGatewayFee: { type: Number, min: 0, max: 100, default: 2 },
        globalTcs: { type: Number, min: 0, max: 100, default: 1 },
        applyGlobalTaxes: { type: Boolean, default: true },
        isActive: { type: Boolean, default: true, index: true }
    },
    { collection: 'payment_fee_settings', timestamps: true }
);

feeSettingsSchema.index({ isActive: 1, createdAt: -1 });

export const FoodFeeSettings = mongoose.model('FoodFeeSettings', feeSettingsSchema);


