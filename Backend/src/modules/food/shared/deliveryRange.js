import { ValidationError } from '../../../core/auth/errors.js';
import { getDrivingDistances } from '../../../services/googleMaps.service.js';
import { haversineKm } from '../orders/services/order.helpers.js';
import { ADDRESS_LOCATION_REQUIRED_MESSAGE } from './zoneGeo.js';

export const ADDRESS_OUT_OF_RANGE = 'ADDRESS_OUT_OF_RANGE';

/** GeoJSON [lng, lat] -> { lat, lng }, or null when missing/invalid/[0, 0]. */
const toPoint = (coordinates) => {
    if (!Array.isArray(coordinates) || coordinates.length !== 2) return null;
    const lng = Number(coordinates[0]);
    const lat = Number(coordinates[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
    return { lat, lng };
};

/** Restaurant -> address km: driving distance, or straight line when Google has no answer. Null if unknown. */
export async function getDeliveryDistanceKm(restaurantCoordinates, addressCoordinates) {
    const from = toPoint(restaurantCoordinates);
    const to = toPoint(addressCoordinates);
    if (!from || !to) return null;
    try {
        const distances = await getDrivingDistances(from, [{ id: 'delivery', ...to }]);
        const meters = distances.get('delivery')?.distanceValue;
        if (meters) return meters / 1000;
    } catch {
        // fall through to the straight-line distance
    }
    const km = haversineKm(from.lat, from.lng, to.lat, to.lng);
    return Number.isFinite(km) ? km : null;
}

/** Usable admin slabs, sorted by min. */
export function normalizeDeliveryRanges(feeSettings) {
    const ranges = Array.isArray(feeSettings?.deliveryFeeRanges) ? feeSettings.deliveryFeeRanges : [];
    return ranges
        .map((r) => ({ min: Number(r?.min), max: Number(r?.max), fee: Number(r?.fee) }))
        .filter((r) => Number.isFinite(r.min) && Number.isFinite(r.max) && Number.isFinite(r.fee))
        .sort((a, b) => a.min - b.min);
}

/** Slab covering the distance, or null. A shared boundary (0-2, 2-5 at 2 km) belongs to the next slab. */
export function findDeliveryRange(ranges, distanceKm) {
    if (!Number.isFinite(distanceKm)) return null;
    return (
        ranges.find((r) => distanceKm >= r.min && distanceKm < r.max) ||
        ranges.find((r) => distanceKm === r.max) ||
        null
    );
}

/**
 * Whether an admin distance slab covers this delivery. With no slabs configured the flat fee applies
 * at any distance; an unknown restaurant location cannot be checked.
 */
export function checkDeliveryRange({ feeSettings, addressCoordinates, distanceKm }) {
    const ranges = normalizeDeliveryRanges(feeSettings);
    if (ranges.length === 0) return { ok: true };
    if (!toPoint(addressCoordinates)) {
        return { ok: false, code: ADDRESS_OUT_OF_RANGE, message: ADDRESS_LOCATION_REQUIRED_MESSAGE };
    }
    if (!Number.isFinite(distanceKm) || findDeliveryRange(ranges, distanceKm)) return { ok: true };
    return {
        ok: false,
        code: ADDRESS_OUT_OF_RANGE,
        message: `You are out of delivery range. This restaurant does not deliver to your address (${distanceKm.toFixed(1)} km away). Please select a nearer address.`,
    };
}

/** Throws a 400 (code ADDRESS_OUT_OF_RANGE) when no slab covers the delivery. */
export function assertDeliveryInRange(params) {
    const result = checkDeliveryRange(params);
    if (result.ok) return;
    const err = new ValidationError(result.message);
    err.code = result.code;
    throw err;
}
