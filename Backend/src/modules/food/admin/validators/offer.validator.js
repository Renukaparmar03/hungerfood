import { z } from 'zod';
import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';
import { OFFER_TYPES } from '../models/offer.model.js';

const TIERS = ['all', 'bronze', 'gold', 'platinum'];
const SCOPES = ['all', 'first-time', 'referred', 'repeat'];
const PAYMENT_METHODS = ['cash', 'razorpay', 'wallet'];
const TAGS = ['', 'festival', 'seasonal', 'flash'];
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

const numOrUndef = (v) => (v === undefined || v === null || v === '' ? undefined : Number(v));
const idList = (v) => (Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean) : []);
const parseDate = (v, label) => {
    if (!v) return undefined;
    const d = new Date(`${String(v).slice(0, 10)}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime())) throw new ValidationError(`Invalid ${label}`);
    return d;
};

/**
 * Validates + normalizes an offer payload (admin coupon or restaurant offer request).
 * Mirrors the FoodOffer model. Restaurant callers pass { restaurantId } to force the scope.
 */
export const validateCreateOfferDto = (body = {}, opts = {}) => {
    const fail = (msg) => { throw new ValidationError(msg); };
    const couponCode = String(body.couponCode || '').trim().toUpperCase();
    if (!couponCode) fail('Coupon code is required');
    if (!/^[A-Z0-9_-]{3,30}$/.test(couponCode)) fail('Coupon code must be 3-30 letters, numbers, - or _');

    const discountType = String(body.discountType || 'percentage');
    if (!OFFER_TYPES.includes(discountType)) fail('Invalid offer type');

    const tier = String(body.tier || 'all');
    if (!TIERS.includes(tier)) fail('Invalid customer tier');

    const customerScope = String(body.customerScope || 'all');
    if (!SCOPES.includes(customerScope)) fail('Invalid customer scope');
    const loyaltyEveryNth = numOrUndef(body.loyaltyEveryNth);
    if (customerScope === 'repeat' && !(Number.isInteger(loyaltyEveryNth) && loyaltyEveryNth >= 2)) {
        fail('Loyalty offers need "every Nth order" (2 or more)');
    }

    const out = {
        couponCode,
        title: String(body.title || '').trim().slice(0, 80),
        description: String(body.description || '').trim().slice(0, 300),
        tag: TAGS.includes(String(body.tag || '')) ? String(body.tag || '') : '',
        discountType,
        discountValue: 0,
        cashbackMode: 'percentage',
        maxDiscount: undefined,
        buyQty: 1,
        getQty: 1,
        freeItemId: '',
        freeItemName: '',
        comboItems: [],
        comboPrice: undefined,
        tier,
        customerScope,
        loyaltyEveryNth: customerScope === 'repeat' ? loyaltyEveryNth : undefined,
        isFirstOrderOnly: body.isFirstOrderOnly === true,
        restaurantScope: 'all',
        restaurantId: undefined,
        zoneIds: [],
        applyOn: 'order',
        itemIds: [],
        categoryIds: [],
        minOrderValue: 0,
        paymentMethods: [],
        daysOfWeek: [],
        startTime: '',
        endTime: '',
        autoApply: body.autoApply === true,
        usageLimit: undefined,
        perUserLimit: undefined,
        startDate: undefined,
        endDate: undefined
    };

    // ---- Offer type specifics ----
    const value = numOrUndef(body.discountValue);
    const maxDiscount = numOrUndef(body.maxDiscount);
    if (maxDiscount !== undefined && !(maxDiscount >= 0)) fail('Max discount must be 0 or more');
    switch (discountType) {
        case 'percentage':
            if (!(value > 0 && value <= 100)) fail('Percentage must be between 1 and 100');
            if (maxDiscount === undefined) fail('Max discount is required for percentage offers');
            out.discountValue = value;
            out.maxDiscount = maxDiscount;
            break;
        case 'flat-price':
            if (!(value > 0)) fail('Discount value must be greater than 0');
            out.discountValue = value;
            break;
        case 'free-delivery':
            break;
        case 'bogo': {
            const buyQty = numOrUndef(body.buyQty) ?? 1;
            const getQty = numOrUndef(body.getQty) ?? 1;
            if (!Number.isInteger(buyQty) || buyQty < 1 || !Number.isInteger(getQty) || getQty < 1) {
                fail('Buy and Get quantities must be whole numbers of at least 1');
            }
            out.buyQty = buyQty;
            out.getQty = getQty;
            break;
        }
        case 'free-item':
            if (!String(body.freeItemId || '').trim()) fail('Select the free item');
            out.freeItemId = String(body.freeItemId).trim();
            out.freeItemName = String(body.freeItemName || '').trim();
            break;
        case 'combo': {
            const items = (Array.isArray(body.comboItems) ? body.comboItems : [])
                .map((c) => ({
                    itemId: String(c?.itemId || '').trim(),
                    name: String(c?.name || '').trim(),
                    quantity: Math.max(1, Math.floor(Number(c?.quantity) || 1))
                }))
                .filter((c) => c.itemId);
            if (items.length < 2) fail('A combo needs at least 2 items');
            const comboPrice = numOrUndef(body.comboPrice);
            if (!(comboPrice >= 0)) fail('Enter the combo price');
            out.comboItems = items;
            out.comboPrice = comboPrice;
            break;
        }
        case 'cashback': {
            const mode = body.cashbackMode === 'flat' ? 'flat' : 'percentage';
            if (!(value > 0)) fail('Cashback value must be greater than 0');
            if (mode === 'percentage') {
                if (value > 100) fail('Cashback percentage cannot exceed 100');
                if (maxDiscount === undefined) fail('Max cashback is required for percentage cashback');
            }
            out.cashbackMode = mode;
            out.discountValue = value;
            out.maxDiscount = maxDiscount;
            break;
        }
        default:
            break;
    }

    // ---- Restaurant scope ----
    if (opts.restaurantId) {
        out.restaurantScope = 'selected';
        out.restaurantId = String(opts.restaurantId);
    } else {
        out.restaurantScope = body.restaurantScope === 'selected' ? 'selected' : 'all';
        if (out.restaurantScope === 'selected') {
            const rid = String(body.restaurantId || '');
            if (!mongoose.Types.ObjectId.isValid(rid)) fail('Valid restaurantId is required for selected restaurant scope');
            out.restaurantId = rid;
        }
        out.zoneIds = idList(body.zoneIds).filter((z) => mongoose.Types.ObjectId.isValid(z));
    }

    const needsItems = ['free-item', 'combo'].includes(discountType) || body.applyOn === 'items';
    if (needsItems && out.restaurantScope !== 'selected') {
        fail('Item based offers need a selected restaurant');
    }

    // ---- Items / categories ----
    const applyOn = ['order', 'items', 'categories'].includes(body.applyOn) ? body.applyOn : 'order';
    out.applyOn = applyOn;
    if (applyOn === 'items') {
        out.itemIds = idList(body.itemIds);
        if (!out.itemIds.length) fail('Select at least one item');
    } else if (applyOn === 'categories') {
        out.categoryIds = idList(body.categoryIds);
        if (!out.categoryIds.length) fail('Select at least one category');
    }

    // ---- Conditions ----
    const minOrderValue = numOrUndef(body.minOrderValue);
    if (minOrderValue !== undefined) {
        if (!(minOrderValue >= 0)) fail('Minimum order value must be 0 or more');
        out.minOrderValue = minOrderValue;
    }
    const methods = idList(body.paymentMethods);
    if (methods.some((m) => !PAYMENT_METHODS.includes(m))) fail('Invalid payment method');
    out.paymentMethods = methods;

    const days = (Array.isArray(body.daysOfWeek) ? body.daysOfWeek : []).map(Number);
    if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fail('Invalid day of week');
    out.daysOfWeek = [...new Set(days)];

    const startTime = String(body.startTime || '').trim();
    const endTime = String(body.endTime || '').trim();
    if (startTime || endTime) {
        if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) fail('Enter both start and end time as HH:MM');
        if (startTime === endTime) fail('Start and end time cannot be the same');
        out.startTime = startTime;
        out.endTime = endTime;
    }

    for (const key of ['usageLimit', 'perUserLimit']) {
        const v = numOrUndef(body[key]);
        if (v !== undefined) {
            if (!(v >= 0)) fail(`${key} must be 0 or more`);
            out[key] = v;
        }
    }

    const startDate = parseDate(body.startDate, 'startDate');
    const endDate = parseDate(body.endDate, 'endDate');
    if (endDate && startDate && endDate.getTime() <= startDate.getTime()) fail('endDate must be after startDate');
    if (endDate && endDate.getTime() <= Date.now()) fail('endDate must be a future date');
    out.startDate = startDate;
    out.endDate = endDate;

    return out;
};

const cartVisibilitySchema = z.object({
    itemId: z.string().min(1, 'itemId is required'),
    showInCart: z.boolean()
});

export const validateUpdateOfferCartVisibilityDto = (body) => {
    const result = cartVisibilitySchema.safeParse(body || {});
    if (!result.success) {
        throw new ValidationError(result.error.errors[0].message);
    }
    return result.data;
};
