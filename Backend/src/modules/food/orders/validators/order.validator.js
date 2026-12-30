import { z } from 'zod';
import { ValidationError } from '../../../../core/auth/errors.js';

const orderItemSchema = z.object({
    itemId: z.string().min(1, 'Item id required'),
    name: z.string().min(1, 'Item name required'),
    variantId: z.string().optional(),
    variantName: z.string().optional(),
    variantPrice: z.coerce.number().min(0).optional(),
    toppings: z
        .array(
            z.object({
                id: z.string().optional(),
                name: z.string().min(1),
                price: z.coerce.number().min(0).default(0)
            })
        )
        .optional(),
    toppingsTotal: z.coerce.number().min(0).optional(),
    basePrice: z.coerce.number().min(0).optional(),
    price: z.coerce.number().min(0),
    originalPrice: z.coerce.number().min(0).optional(),
    quantity: z.coerce.number().int().min(1),
    isVeg: z.boolean().optional().default(true),
    image: z.string().optional(),
    notes: z.string().optional()
});

const addressSchema = z.object({
    label: z.enum(['Home', 'Office', 'Other']).optional(),
    name: z.string().optional(),
    fullName: z.string().optional(),
    street: z.string().min(1, 'Street required'),
    additionalDetails: z.string().optional(),
    city: z.string().min(1, 'City required'),
    state: z.string().min(1, 'State required'),
    zipCode: z.string().optional(),
    phone: z.string().optional(),
    location: z
        .object({
            type: z.literal('Point').optional(),
            coordinates: z.tuple([z.coerce.number(), z.coerce.number()]).optional()
        })
        .optional()
});

export const recipientSchema = z.object({
    name: z.string().trim().max(80).optional().default(''),
    phone: z
        .string()
        .trim()
        .transform((v) => v.replace(/[^0-9+]/g, ''))
        .refine((v) => v.replace(/\D/g, '').length >= 10 && v.replace(/\D/g, '').length <= 13, 'Enter a valid recipient phone number')
});

const pricingSchema = z.object({
    subtotal: z.number().min(0),
    tax: z.number().min(0).optional(),
    packagingFee: z.number().min(0).optional(),
    deliveryFee: z.number().min(0).optional(),
    platformFee: z.number().min(0).optional(),
    surgeCharge: z.number().min(0).optional(),
    discount: z.number().min(0).optional(),
    total: z.number().min(0),
    currency: z.string().optional()
});

export function validateCalculateOrderDto(body) {
    const schema = z.object({
        items: z.array(orderItemSchema).min(1, 'At least one item required'),
        restaurantId: z.string().nullable().optional(),
        deliveryAddress: z
            .object({
                location: z
                    .object({
                        type: z.literal('Point').optional(),
                        coordinates: z.tuple([z.coerce.number(), z.coerce.number()]).optional()
                    })
                    .nullable().optional()
            })
            .nullable().optional(),
        deliveryAddressId: z.string().nullable().optional(),
        zoneId: z.string().nullable().optional(),
        couponCode: z.string().nullable().optional(),
        deliveryFleet: z.string().nullable().optional(),
        fulfillmentType: z.enum(['delivery', 'takeaway']).optional()
    });
    const result = schema.safeParse(body);
    if (!result.success) {
        const first = result.error.issues?.[0];
        const path = first?.path?.length ? first.path.join('.') : '';
        const msg = path ? `${path}: ${first?.message || 'Validation failed'}` : first?.message || 'Validation failed';
        throw new ValidationError(msg);
    }
    return result.data;
}

export function validateCreateOrderDto(body) {
    const schema = z.object({
        items: z.array(orderItemSchema).min(1, 'At least one item required'),
        // Not needed for take away (the customer collects from the restaurant)
        address: addressSchema.optional(),
        fulfillmentType: z.enum(['delivery', 'takeaway']).optional(),
        takeaway: z
            .object({
                mode: z.enum(['instant', 'later']),
                pickupAt: z.string().datetime({ offset: true }).nullable().optional()
            })
            .optional(),
        restaurantId: z.string().min(1, 'Restaurant id required'),
        restaurantName: z.string().optional(),
        customerName: z.string().optional(),
        customerPhone: z.string().optional(),
        pricing: pricingSchema,
        recipient: recipientSchema.optional(),
        deliveryFleet: z.string().optional(),
        note: z.string().optional(),
        restaurantNote: z.string().optional(),
        sendCutlery: z.boolean().optional(),
        // 'razorpay_qr' means COD-style flow, but payment is collected via Razorpay QR at delivery.
        paymentMethod: z.enum(['cash', 'razorpay', 'razorpay_qr', 'card', 'wallet']),
        zoneId: z.string().nullable().optional(),
        scheduledAt: z.string().datetime({ offset: true }).nullable().optional()
    });
    const result = schema.safeParse(body);
    if (!result.success) {
        const msg = result.error.errors?.[0]?.message || 'Validation failed';
        throw new ValidationError(msg);
    }
    if (result.data.fulfillmentType !== 'takeaway' && !result.data.address) {
        throw new ValidationError('Delivery address required');
    }
    return result.data;
}

export function validateVerifyPaymentDto(body) {
    const schema = z.object({
        orderId: z.string().min(1, 'Order id required'),
        razorpayOrderId: z.string().min(1, 'Razorpay order id required'),
        razorpayPaymentId: z.string().min(1, 'Razorpay payment id required'),
        razorpaySignature: z.string().min(1, 'Razorpay signature required')
    });
    const result = schema.safeParse(body);
    if (!result.success) {
        const msg = result.error.errors?.[0]?.message || 'Validation failed';
        throw new ValidationError(msg);
    }
    return result.data;
}

export function validateCancelOrderDto(body) {
    const schema = z.object({
        reason: z.string().optional(),
        refundDestination: z.enum(['source', 'wallet']).optional()
    });
    const result = schema.safeParse(body || {});
    if (!result.success) {
        throw new ValidationError(result.error.errors?.[0]?.message || 'Validation failed');
    }
    return result.data;
}

export function validateOrderStatusDto(body) {
    const schema = z.object({
        orderStatus: z.enum([
            'confirmed',
            'preparing',
            'ready_for_pickup',
            'picked_up',
            'delivered',
            'cancelled_by_restaurant'
        ]),
        note: z.string().optional(),
        prepTimeMinutes: z.coerce.number().int().min(1).max(180).optional()
    });
    const result = schema.safeParse(body);
    if (!result.success) {
        throw new ValidationError(result.error.errors?.[0]?.message || 'Validation failed');
    }
    return result.data;
}

export function validateAssignDeliveryDto(body) {
    const schema = z.object({
        deliveryPartnerId: z.string().min(1, 'Delivery partner id required')
    });
    const result = schema.safeParse(body);
    if (!result.success) {
        throw new ValidationError(result.error.errors?.[0]?.message || 'Validation failed');
    }
    return result.data;
}

export function validateDispatchSettingsDto(body) {
    const schema = z.object({
        dispatchMode: z.enum(['auto', 'manual'])
    });
    const result = schema.safeParse(body);
    if (!result.success) {
        throw new ValidationError(result.error.errors?.[0]?.message || 'Validation failed');
    }
    return result.data;
}

export function validateOrderRatingsDto(body) {
    const schema = z.object({
        restaurantRating: z.number().min(1).max(5),
        deliveryPartnerRating: z.number().min(1).max(5).optional(),
        restaurantComment: z.string().max(500).optional(),
        deliveryPartnerComment: z.string().max(500).optional()
    });
    const result = schema.safeParse(body || {});
    if (!result.success) {
        throw new ValidationError(result.error.errors?.[0]?.message || 'Validation failed');
    }
    return result.data;
}

const parseOrThrow = (schema, body) => {
    const result = schema.safeParse(body || {});
    if (!result.success) {
        throw new ValidationError(result.error.errors?.[0]?.message || 'Validation failed');
    }
    return result.data;
};

/** Restaurant: add or remove minutes on the running preparation timer. */
export function validatePrepTimeAdjustDto(body) {
    const schema = z.object({
        deltaMinutes: z.coerce.number().int().min(-60).max(60).refine((n) => n !== 0, 'Minutes required')
    });
    const result = schema.safeParse(body || {});
    if (!result.success) {
        throw new ValidationError(result.error.errors?.[0]?.message || 'Validation failed');
    }
    return result.data;
}

/** Restaurant: mark lines of a new order unavailable (by position in order.items). */
export function validateRaiseItemIssueDto(body) {
    return parseOrThrow(
        z.object({
            items: z
                .array(z.object({ lineIndex: z.coerce.number().int().min(0), quantity: z.coerce.number().int().min(1) }))
                .min(1, 'Select at least one unavailable item')
                .max(50),
            note: z.string().max(300).optional(),
            markOutOfStock: z.boolean().optional(),
            prepTimeMinutes: z.coerce.number().int().min(1).max(180).optional()
        }),
        body
    );
}

const replacementItemSchema = z.object({
    itemId: z.string().min(1),
    variantId: z.string().optional(),
    quantity: z.coerce.number().int().min(1).max(20)
});

/** Customer: preview the new bill for remove / replace. */
export function validateQuoteItemIssueDto(body) {
    return parseOrThrow(
        z.object({
            action: z.enum(['remove', 'replace']),
            items: z.array(replacementItemSchema).max(20).optional()
        }),
        body
    );
}

/** Customer: answer the unavailable-items question. */
export function validateRespondItemIssueDto(body) {
    return parseOrThrow(
        z.object({
            action: z.enum(['remove', 'replace', 'cancel']),
            items: z.array(replacementItemSchema).max(20).optional(),
            refundDestination: z.enum(['source', 'wallet']).optional()
        }),
        body
    );
}
