import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';

const toTrimmedString = (value) => (value == null ? '' : String(value).trim());

export const MAX_FOOD_TOPPINGS = 30;

/** Toppings may arrive as `toppings` (preferred) or `addons` from older clients. */
export const extractRawFoodToppings = (value = {}) => {
    if (Array.isArray(value?.toppings)) return value.toppings;
    if (Array.isArray(value?.addons)) return value.addons;
    return [];
};

/** True when the payload explicitly carries a toppings field (so updates can clear them). */
export const hasFoodToppingsField = (value = {}) =>
    value?.toppings !== undefined || value?.addons !== undefined || value?.hasToppings !== undefined;

const parseBooleanLike = (value) => {
    if (typeof value === 'boolean') return value;
    const normalized = toTrimmedString(value).toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off', ''].includes(normalized)) return false;
    return Boolean(value);
};

export const normalizeFoodToppingsInput = (value = []) => {
    if (value == null || value === '') return [];

    if (!Array.isArray(value)) {
        throw new ValidationError('Toppings must be an array');
    }

    if (value.length > MAX_FOOD_TOPPINGS) {
        throw new ValidationError(`A food item can have at most ${MAX_FOOD_TOPPINGS} toppings`);
    }

    const seenNames = new Set();

    return value
        // Drop fully blank rows so an empty trailing row in the UI is not an error.
        .filter((entry = {}) => toTrimmedString(entry?.name) !== '' || toTrimmedString(entry?.price) !== '')
        .map((entry = {}) => {
            const name = toTrimmedString(entry?.name);
            if (!name) {
                throw new ValidationError('Each topping must have a name');
            }
            if (name.length > 120) {
                throw new ValidationError('Topping name is too long');
            }

            const dedupeKey = name.toLowerCase();
            if (seenNames.has(dedupeKey)) {
                throw new ValidationError(`Duplicate topping "${name}"`);
            }
            seenNames.add(dedupeKey);

            const price = Number(entry?.price);
            if (!Number.isFinite(price) || price < 0) {
                throw new ValidationError(`Topping price for "${name}" is invalid`);
            }

            const topping = {
                name,
                price,
                isAvailable: entry?.isAvailable === undefined ? true : parseBooleanLike(entry.isAvailable)
            };

            const toppingId = entry?._id || entry?.id;
            if (toppingId && mongoose.Types.ObjectId.isValid(String(toppingId))) {
                topping._id = new mongoose.Types.ObjectId(String(toppingId));
            }

            return topping;
        });
};

export const serializeFoodToppings = (value = []) =>
    (Array.isArray(value) ? value : [])
        .map((entry = {}) => {
            const name = toTrimmedString(entry?.name);
            const price = Number(entry?.price);
            if (!name || !Number.isFinite(price) || price < 0) return null;

            const toppingId = entry?._id || entry?.id;
            return {
                id: toppingId ? String(toppingId) : '',
                _id: toppingId ? String(toppingId) : '',
                name,
                price,
                isAvailable: entry?.isAvailable !== false
            };
        })
        .filter(Boolean);

export const hasFoodToppings = (value = {}) =>
    value?.hasToppings === true && serializeFoodToppings(value?.toppings).length > 0;

/**
 * Resolves `{ hasToppings, toppings }` for a create/update payload.
 * `hasToppings` is only true when at least one topping actually exists, so the
 * user app never shows an empty topping picker.
 */
export const resolveFoodToppingsPayload = (body = {}) => {
    const toppings = normalizeFoodToppingsInput(extractRawFoodToppings(body));
    const requested = body?.hasToppings === undefined ? toppings.length > 0 : parseBooleanLike(body.hasToppings);

    if (!requested) {
        return { hasToppings: false, toppings: [] };
    }

    return { hasToppings: toppings.length > 0, toppings };
};
