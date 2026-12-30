import mongoose from 'mongoose';

const businessSettingsSchema = new mongoose.Schema(
    {
        companyName: { type: String, required: true, default: 'Hunger' },
        email: { type: String, required: true, default: 'admin@tuggo.com' },
        phone: {
            countryCode: { type: String, default: '+91' },
            number: { type: String, default: '' }
        },
        address: { type: String, default: '' },
        state: { type: String, default: '' },
        pincode: { type: String, default: '' },
        region: { type: String, default: 'India' },
        fssai: { type: String, default: '' },
        gstin: { type: String, default: '' },
        logo: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        userLogo: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        restaurantLogo: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        deliveryLogo: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        favicon: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        supportEmail: { type: String, default: 'support@tuggo.com' },
        supportPhone: { type: String, default: '+91 1234567890' },
        supportHours: { type: String, default: '24/7 Availability' },
        termsAndConditionsPdf: {
            url: { type: String, default: '' },
            publicId: { type: String, default: '' }
        },
        onlinePaymentOnly: { type: Boolean, default: false },
        maxCodAmount: { type: Number, default: 0 }, // 0 means no limit
        maintenanceMode: { type: Boolean, default: false },
        customerRegistration: { type: Boolean, default: true },
        restaurantRegistration: { type: Boolean, default: true },
        deliveryRegistration: { type: Boolean, default: true },
        /** New-order ring for the restaurant and delivery apps. Empty url = the app's built-in ring. */
        orderRing: {
            restaurant: {
                url: { type: String, default: '' },
                fileName: { type: String, default: '' },
                updatedAt: { type: Date, default: null }
            },
            delivery: {
                url: { type: String, default: '' },
                fileName: { type: String, default: '' },
                updatedAt: { type: Date, default: null }
            }
        },
        /** Up to 5 rings per app; restaurants / delivery partners each pick one (orderRingId). */
        orderRings: {
            restaurant: { type: [{ _id: false, id: String, url: String, fileName: String, updatedAt: Date }], default: [] },
            delivery: { type: [{ _id: false, id: String, url: String, fileName: String, updatedAt: Date }], default: [] }
        },
        /** Take Away (self pickup) rules. Everything here is editable without a deploy. */
        takeaway: {
            /** Instant pickup: the customer is told to reach the restaurant within this window. */
            instantMinMinutes: { type: Number, default: 25, min: 1 },
            instantMaxMinutes: { type: Number, default: 30, min: 1 },
            /** Pickup later: customer may choose a time between these many minutes from now. */
            laterMinMinutes: { type: Number, default: 60, min: 1 },
            laterMaxMinutes: { type: Number, default: 180, min: 1 },
            /** Unaccepted (paid) takeaway orders are auto-cancelled + refunded after this. */
            acceptTimeoutMinutes: { type: Number, default: 5, min: 1 },
            /** After the ready/pickup time, orders still not collected are closed as no-show (no refund). */
            noShowAfterMinutes: { type: Number, default: 60, min: 5 }
        }
    },
    { timestamps: true }
);

export const FoodBusinessSettings = mongoose.model('FoodBusinessSettings', businessSettingsSchema);
