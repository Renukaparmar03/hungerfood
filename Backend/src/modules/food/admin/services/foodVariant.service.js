import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';

const toTrimmedString = (value) => (value == null ? '' : String(value).trim());

/**
 * Admin price = display price set by admin. The selling (restaurant) price must not exceed it.
 * Returns null when empty; throws when invalid or lower than the selling price.
 */
export const parseAdminPrice = (raw, sellingPrice, label = 'Admin price') => {
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const adminPrice = Number(raw);
    if (!Number.isFinite(adminPrice) || adminPrice <= 0) {
        throw new ValidationError(`${label} must be greater than 0`);
    }
    if (Number.isFinite(Number(sellingPrice)) && Number(sellingPrice) > adminPrice) {
        throw new ValidationError(`Restaurant price (₹${Number(sellingPrice)}) cannot be greater than ${label.toLowerCase()} (₹${adminPrice})`);
    }
    return adminPrice;
};

/** Per-variant minimum (rock bottom) price. Empty/0 -> null; cannot exceed the variant's selling price. */
const parseVariantFloorPrice = (raw, sellingPrice, name) => {
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) {
        throw new ValidationError(`Minimum price of "${name}" is invalid`);
    }
    if (n === 0) return null;
    if (n > Number(sellingPrice)) {
        throw new ValidationError(`Minimum price of "${name}" cannot be higher than its price`);
    }
    return n;
};

/** Restaurant side: keep the admin prices already stored and enforce price <= adminPrice (without revealing it). */
export const applyExistingAdminPrices = (variants = [], existingVariants = []) => {
    const byId = new Map();
    const byName = new Map();
    for (const v of Array.isArray(existingVariants) ? existingVariants : []) {
        if (!(Number(v?.adminPrice) > 0)) continue;
        if (v._id) byId.set(String(v._id), Number(v.adminPrice));
        byName.set(toTrimmedString(v.name).toLowerCase(), Number(v.adminPrice));
    }
    return variants.map((variant) => {
        const adminPrice = (variant._id && byId.get(String(variant._id))) || byName.get(toTrimmedString(variant.name).toLowerCase()) || null;
        if (adminPrice && Number(variant.price) > adminPrice) {
            throw new ValidationError(`Price of "${variant.name}" is higher than the maximum allowed for this item`);
        }
        return adminPrice ? { ...variant, adminPrice } : variant;
    });
};

/** Remove admin-only pricing before sending an item to a restaurant. */
export const stripAdminPrice = (food) => {
    if (!food || typeof food !== 'object') return food;
    const { adminPrice, ...rest } = food;
    if (Array.isArray(rest.variants)) {
        rest.variants = rest.variants.map((v) => {
            const { adminPrice: _a, ...vr } = v || {};
            return vr;
        });
    }
    return rest;
};

export const extractRawFoodVariants = (value = {}) => {
    if (Array.isArray(value?.variants)) return value.variants;
    if (Array.isArray(value?.variations)) return value.variations;
    return [];
};

export const normalizeFoodVariantsInput = (value = [], options = {}) => {
    const {
        allowEmpty = true,
        priceLabel = 'Variant price',
        allowAdminPrice = false
    } = options;

    if (value == null || value === '') {
        if (allowEmpty) return [];
        throw new ValidationError('At least one variant is required');
    }

    if (!Array.isArray(value)) {
        throw new ValidationError('Variants must be an array');
    }

    const normalized = value
        .map((entry = {}) => {
            const name = toTrimmedString(entry?.name);
            if (!name) {
                throw new ValidationError('Each variant must have a name');
            }

            const price = Number(entry?.price);
            if (!Number.isFinite(price) || price <= 0) {
                throw new ValidationError(`${priceLabel} must be greater than 0`);
            }

            const variant = {
                name,
                price
            };

            variant.floorPrice = parseVariantFloorPrice(entry?.floorPrice, price, name);

            if (allowAdminPrice) {
                variant.adminPrice = parseAdminPrice(entry?.adminPrice, price, `Admin price of "${name}"`);
            }

            const variantId = entry?._id || entry?.id;
            if (variantId && mongoose.Types.ObjectId.isValid(String(variantId))) {
                variant._id = new mongoose.Types.ObjectId(String(variantId));
            }

            return variant;
        })
        .filter(Boolean);

    if (!allowEmpty && normalized.length === 0) {
        throw new ValidationError('At least one variant is required');
    }

    return normalized;
};

export const serializeFoodVariants = (value = [], options = {}) =>
    (Array.isArray(value) ? value : [])
        .map((entry = {}) => {
            const name = toTrimmedString(entry?.name);
            const price = Number(entry?.price);
            if (!name || !Number.isFinite(price) || price <= 0) return null;

            const variantId = entry?._id || entry?.id;
            const out = {
                id: variantId ? String(variantId) : '',
                _id: variantId ? String(variantId) : '',
                name,
                price
            };
            out.floorPrice = Number(entry?.floorPrice) > 0 ? Number(entry.floorPrice) : null;
            if (options.includeAdminPrice && Number(entry?.adminPrice) > 0) out.adminPrice = Number(entry.adminPrice);
            return out;
        })
        .filter(Boolean);

export const hasFoodVariants = (value = {}) => serializeFoodVariants(value?.variants || value?.variations || []).length > 0;

export const getFoodDisplayPrice = (value = {}) => {
    const variants = serializeFoodVariants(value?.variants || value?.variations || []);
    if (variants.length > 0) {
        return Math.min(...variants.map((entry) => Number(entry.price) || 0));
    }

    const price = Number(value?.price);
    return Number.isFinite(price) ? price : 0;
};

/**
 * Admin (display) price to pair with getFoodDisplayPrice(): for variant items, the admin price of the
 * cheapest variant; otherwise the item's own. Null when unset or not above the selling price.
 */
export const getDisplayAdminPrice = (value = {}) => {
    const variants = (Array.isArray(value?.variants) ? value.variants : [])
        .filter((v) => Number(v?.price) > 0)
        .sort((a, b) => Number(a.price) - Number(b.price));
    const selling = getFoodDisplayPrice(value);
    const adminPrice = Number(variants.length > 0 ? variants[0].adminPrice : value?.adminPrice);
    return Number.isFinite(adminPrice) && adminPrice > selling && selling > 0 ? adminPrice : null;
};
