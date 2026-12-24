import { FoodZone } from '../admin/models/zone.model.js';
import { ValidationError } from '../../../core/auth/errors.js';

const toFinite = (v) => {
    const n = typeof v === 'number' ? v : parseFloat(String(v));
    return Number.isFinite(n) ? n : null;
};

// Ray-casting point-in-polygon for lat/lng polygons.
export const isPointInPolygon = (lat, lng, polygon) => {
    if (!Array.isArray(polygon) || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = polygon[i].longitude;
        const yi = polygon[i].latitude;
        const xj = polygon[j].longitude;
        const yj = polygon[j].latitude;
        const intersect =
            yi > lat !== yj > lat &&
            lng < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi;
        if (intersect) inside = !inside;
    }
    return inside;
};

const toRadians = (value) => (value * Math.PI) / 180;

const getDistanceKm = (lat1, lng1, lat2, lng2) => {
    const earthRadiusKm = 6371;
    const deltaLat = toRadians(lat2 - lat1);
    const deltaLng = toRadians(lng2 - lng1);
    const a =
        Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
        Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
        Math.sin(deltaLng / 2) * Math.sin(deltaLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return earthRadiusKm * c;
};

const getZoneRadiusKm = (zone) => {
    if (!zone?.isRadiusEnabled) return null;
    const radius = toFinite(zone?.serviceRadius);
    if (radius === null || radius < 0) return null;
    return zone.unit === 'miles' ? radius * 1.60934 : radius;
};

export const isPointWithinZoneRadius = (lat, lng, zone) => {
    const centerLat = toFinite(zone?.centerPoint?.latitude);
    const centerLng = toFinite(zone?.centerPoint?.longitude);
    const radiusKm = getZoneRadiusKm(zone);
    if (centerLat === null || centerLng === null || radiusKm === null) return false;
    return getDistanceKm(lat, lng, centerLat, centerLng) <= radiusKm;
};

/** Radius zones serve a circle around their center; the others serve their polygon. */
export const doesZoneServePoint = (lat, lng, zone) => {
    if (zone?.isRadiusEnabled) {
        return isPointWithinZoneRadius(lat, lng, zone);
    }

    const coords = Array.isArray(zone?.coordinates) ? zone.coordinates : [];
    if (coords.length >= 3) {
        return isPointInPolygon(lat, lng, coords);
    }

    return false;
};

export const ADDRESS_OUT_OF_ZONE = 'ADDRESS_OUT_OF_ZONE';
export const ADDRESS_OUT_OF_ZONE_MESSAGE =
    'This delivery address is outside the restaurant\'s delivery zone. Please select an address within the zone.';
export const ADDRESS_LOCATION_REQUIRED_MESSAGE =
    'Please select a delivery address with a location on the map.';

/**
 * Whether the restaurant's zone delivers to `coordinates` ([lng, lat], GeoJSON order).
 * Returns { ok: true } when the restaurant has no (active) zone to check against.
 */
export async function checkAddressInRestaurantZone(restaurant, coordinates) {
    if (!restaurant?.zoneId) return { ok: true };
    const lng = toFinite(coordinates?.[0]);
    const lat = toFinite(coordinates?.[1]);
    if (lat === null || lng === null || (lat === 0 && lng === 0)) {
        return { ok: false, code: ADDRESS_OUT_OF_ZONE, message: ADDRESS_LOCATION_REQUIRED_MESSAGE };
    }
    const zone = await FoodZone.findById(restaurant.zoneId)
        .select('name zoneName isActive coordinates centerPoint serviceRadius isRadiusEnabled unit')
        .lean();
    if (!zone || zone.isActive === false) return { ok: true };
    if (doesZoneServePoint(lat, lng, zone)) return { ok: true };
    return { ok: false, code: ADDRESS_OUT_OF_ZONE, message: ADDRESS_OUT_OF_ZONE_MESSAGE };
}

/** Throws a 400 (code ADDRESS_OUT_OF_ZONE) when the address is outside the restaurant's zone. */
export async function assertAddressInRestaurantZone(restaurant, coordinates) {
    const result = await checkAddressInRestaurantZone(restaurant, coordinates);
    if (result.ok) return;
    const err = new ValidationError(result.message);
    err.code = result.code;
    throw err;
}
