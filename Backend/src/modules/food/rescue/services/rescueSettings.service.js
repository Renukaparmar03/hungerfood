import { FoodRescueSettings } from '../models/rescueSettings.model.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import { percentOf, round2 } from '../../../../utils/money.js';

const KEY = 'default';
const CACHE_MS = 10 * 1000;
let cache = null;
let cachedAt = 0;

const num = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
};

/** Settings with every field filled in (defaults from the schema). */
export async function getRescueSettings({ fresh = false } = {}) {
    if (!fresh && cache && Date.now() - cachedAt < CACHE_MS) return cache;
    let doc = await FoodRescueSettings.findOne({ key: KEY }).lean();
    if (!doc) {
        doc = (await FoodRescueSettings.findOneAndUpdate(
            { key: KEY },
            { $setOnInsert: { key: KEY } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        )).toObject();
    }
    const tiers = (Array.isArray(doc.offerRadiusTiersKm) ? doc.offerRadiusTiersKm : [])
        .map((v) => num(v))
        .filter((v) => v > 0)
        .sort((a, b) => a - b);
    cache = { ...doc, offerRadiusTiersKm: tiers.length ? tiers : [3, 5, 8] };
    cachedAt = Date.now();
    return cache;
}

export function invalidateRescueSettingsCache() {
    cache = null;
    cachedAt = 0;
}

/** True when a hub location has been set up. */
export function hasHub(settings) {
    return Number.isFinite(Number(settings?.hub?.lat)) && Number.isFinite(Number(settings?.hub?.lng))
        && settings.hub.lat !== null && settings.hub.lng !== null;
}

/** Fee kept from a customer who cancels after pickup. Never more than what was paid. */
export function computeCancellationFee(settings, paidTotal) {
    const total = Math.max(0, num(paidTotal));
    const raw = settings.cancellationFeeType === 'flat'
        ? num(settings.cancellationFeeValue)
        : percentOf(total, Math.min(100, num(settings.cancellationFeeValue)));
    const withMin = Math.max(raw, num(settings.minCancellationFee));
    const fee = round2(Math.min(total, Math.max(0, withMin)));
    return { fee, refund: round2(Math.max(0, total - fee)) };
}

/** Sale price of rescued food: original food value minus the rescue discount (min ₹1). */
export function computeRescuePrice(settings, foodValue) {
    const value = Math.max(0, num(foodValue));
    const discount = Math.min(100, Math.max(0, num(settings.rescueDiscountPercent)));
    const price = round2(value - percentOf(value, discount));
    return { price: Math.max(1, Math.round(price)), discountPercent: discount };
}

const ALLOWED_FIELDS = {
    enabled: 'bool',
    cancellationFeeType: 'enum:percent,flat',
    cancellationFeeValue: 'money',
    minCancellationFee: 'money',
    maxCancellationsPerUserPerDay: 'int',
    riderCancelPayPercent: 'percent',
    hubDropPay: 'money',
    payRestaurantOnCancel: 'bool',
    rescueDiscountPercent: 'percent',
    rescueDeliveryFee: 'money',
    offerRadiusTiersKm: 'tiers',
    offerWindowMinutes: 'minutes:1:60',
    paymentWindowMinutes: 'minutes:1:30',
    maxUsersPerTier: 'int',
    foodShelfLifeMinutes: 'minutes:15:1440',
    hubDeliveryRadiusKm: 'km',
    hub: 'hub'
};

function parseField(name, kind, value) {
    if (kind === 'bool') return Boolean(value);
    if (kind.startsWith('enum:')) {
        const options = kind.slice(5).split(',');
        if (!options.includes(value)) throw new ValidationError(`${name} must be one of ${options.join(', ')}`);
        return value;
    }
    if (kind === 'money' || kind === 'km') {
        const n = num(value, NaN);
        if (!Number.isFinite(n) || n < 0) throw new ValidationError(`${name} must be 0 or more`);
        return round2(n);
    }
    if (kind === 'int') {
        const n = num(value, NaN);
        if (!Number.isInteger(n) || n < 0) throw new ValidationError(`${name} must be a whole number`);
        return n;
    }
    if (kind === 'percent') {
        const n = num(value, NaN);
        if (!Number.isFinite(n) || n < 0 || n > 100) throw new ValidationError(`${name} must be between 0 and 100`);
        return n;
    }
    if (kind.startsWith('minutes:')) {
        const [, min, max] = kind.split(':').map(Number);
        const n = num(value, NaN);
        if (!Number.isFinite(n) || n < min || n > max) throw new ValidationError(`${name} must be between ${min} and ${max} minutes`);
        return n;
    }
    if (kind === 'tiers') {
        const list = (Array.isArray(value) ? value : String(value || '').split(','))
            .map((v) => num(v, NaN))
            .filter((v) => Number.isFinite(v) && v > 0);
        if (!list.length) throw new ValidationError('Give at least one offer radius (km)');
        if (list.length > 6) throw new ValidationError('At most 6 offer radius tiers');
        return [...new Set(list)].sort((a, b) => a - b);
    }
    if (kind === 'hub') {
        const hub = value || {};
        const lat = hub.lat === '' || hub.lat == null ? null : num(hub.lat, NaN);
        const lng = hub.lng === '' || hub.lng == null ? null : num(hub.lng, NaN);
        if ((lat === null) !== (lng === null)) throw new ValidationError('Give both hub latitude and longitude');
        if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) throw new ValidationError('Hub latitude is invalid');
        if (lng !== null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) throw new ValidationError('Hub longitude is invalid');
        return {
            name: String(hub.name || '').trim().slice(0, 120),
            address: String(hub.address || '').trim().slice(0, 300),
            phone: String(hub.phone || '').trim().slice(0, 20),
            lat,
            lng
        };
    }
    return value;
}

export async function updateRescueSettings(body = {}, adminId = null) {
    const set = {};
    for (const [name, kind] of Object.entries(ALLOWED_FIELDS)) {
        if (body[name] === undefined) continue;
        set[name] = parseField(name, kind, body[name]);
    }
    if (set.cancellationFeeType === 'percent' || (set.cancellationFeeType === undefined && set.cancellationFeeValue !== undefined)) {
        const current = await getRescueSettings({ fresh: true });
        const type = set.cancellationFeeType || current.cancellationFeeType;
        const value = set.cancellationFeeValue ?? current.cancellationFeeValue;
        if (type === 'percent' && value > 100) throw new ValidationError('Cancellation fee percent cannot be more than 100');
    }
    set.updatedBy = { adminId: adminId || null, at: new Date() };
    await FoodRescueSettings.findOneAndUpdate({ key: KEY }, { $set: set }, { upsert: true, new: true, setDefaultsOnInsert: true });
    invalidateRescueSettingsCache();
    return getRescueSettings({ fresh: true });
}
