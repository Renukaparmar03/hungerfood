import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';
import { FoodZone } from '../models/zone.model.js';

export const MAX_SURGE_AREAS = 50;
export const MAX_SURGE_RADIUS_KM = 100;
export const DEFAULT_SURGE_LABEL = 'Surge charges';

const toStr = (v) => (v == null ? '' : String(v).trim());
const toNum = (v) => (v === '' || v == null ? NaN : Number(v));

const parseBool = (value, fallback = true) => {
    if (value === undefined || value === null) return fallback;
    if (typeof value === 'boolean') return value;
    const s = toStr(value).toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(s)) return true;
    if (['false', '0', 'no', 'off'].includes(s)) return false;
    return fallback;
};

/** True great-circle distance in km (no road multiplier: a radius is a straight-line circle). */
export const distanceKm = (lat1, lng1, lat2, lng2) => {
    const R = 6371;
    const rad = (d) => (d * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLng = rad(lng2 - lng1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

/** Ray-casting point-in-polygon for [{ latitude, longitude }] polygons. */
export const isPointInZonePolygon = (lat, lng, polygon) => {
    if (!Array.isArray(polygon) || polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const xi = Number(polygon[i].longitude);
        const yi = Number(polygon[i].latitude);
        const xj = Number(polygon[j].longitude);
        const yj = Number(polygon[j].latitude);
        const crosses = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
        if (crosses) inside = !inside;
    }
    return inside;
};

/** Validates and normalizes the surge areas an admin submits. */
export const normalizeSurgeAreasInput = (value) => {
    if (value == null || value === '') return [];
    if (!Array.isArray(value)) throw new ValidationError('Surge areas must be an array');
    if (value.length > MAX_SURGE_AREAS) {
        throw new ValidationError(`You can add at most ${MAX_SURGE_AREAS} surge areas`);
    }

    return value.map((entry = {}, index) => {
        const label = `Surge area ${index + 1}`;
        const name = toStr(entry.name);
        if (!name) throw new ValidationError(`${label}: name is required`);
        if (name.length > 120) throw new ValidationError(`${label}: name is too long`);

        const zoneId = toStr(entry.zoneId?._id || entry.zoneId);
        if (!zoneId || !mongoose.Types.ObjectId.isValid(zoneId)) {
            throw new ValidationError(`"${name}": please select a zone`);
        }

        const latitude = toNum(entry.center?.latitude ?? entry.latitude);
        const longitude = toNum(entry.center?.longitude ?? entry.longitude);
        if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
            !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
            throw new ValidationError(`"${name}": pick a centre point on the map`);
        }

        const radiusKm = toNum(entry.radiusKm);
        if (!Number.isFinite(radiusKm) || radiusKm <= 0) {
            throw new ValidationError(`"${name}": radius must be greater than 0 km`);
        }
        if (radiusKm > MAX_SURGE_RADIUS_KM) {
            throw new ValidationError(`"${name}": radius cannot be more than ${MAX_SURGE_RADIUS_KM} km`);
        }

        const amount = toNum(entry.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new ValidationError(`"${name}": surge amount must be greater than 0`);
        }

        const message = toStr(entry.message);
        if (message.length > 120) throw new ValidationError(`"${name}": message is too long (max 120)`);

        const area = {
            name,
            zoneId: new mongoose.Types.ObjectId(zoneId),
            center: { latitude, longitude },
            radiusKm: Math.round(radiusKm * 1000) / 1000,
            amount: Math.round(amount * 100) / 100,
            message,
            isActive: parseBool(entry.isActive, true)
        };

        const id = toStr(entry._id || entry.id);
        if (id && mongoose.Types.ObjectId.isValid(id)) area._id = new mongoose.Types.ObjectId(id);
        return area;
    });
};

/**
 * Picks the surge for one delivery point.
 * An area applies only when the point is inside its circle AND inside the area's zone.
 * If several apply, the single highest amount wins (never summed).
 */
export const pickSurgeCharge = ({ surgeAreas, zonesById, lat, lng }) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    let best = null;
    for (const area of Array.isArray(surgeAreas) ? surgeAreas : []) {
        if (!area || area.isActive === false) continue;
        const amount = Number(area.amount);
        const radiusKm = Number(area.radiusKm);
        const cLat = Number(area.center?.latitude);
        const cLng = Number(area.center?.longitude);
        if (![amount, radiusKm, cLat, cLng].every(Number.isFinite) || amount <= 0 || radiusKm <= 0) continue;

        const zone = zonesById.get(String(area.zoneId));
        if (!zone || zone.isActive === false) continue;

        if (distanceKm(lat, lng, cLat, cLng) > radiusKm) continue;
        if (!isPointInZonePolygon(lat, lng, zone.coordinates)) continue;

        if (!best || amount > best.amount) {
            best = {
                amount,
                areaId: String(area._id || ''),
                areaName: area.name || '',
                label: toStr(area.message) || DEFAULT_SURGE_LABEL
            };
        }
    }
    return best;
};

/**
 * Surge for a delivery location, from the active fee settings.
 * `coordinates` is GeoJSON order: [lng, lat]. Returns { amount, areaName, label } (amount 0 = none).
 */
export async function resolveSurgeCharge(feeSettings, coordinates) {
    const none = { amount: 0, areaId: '', areaName: '', label: '' };
    const areas = (feeSettings?.surgeAreas || []).filter((a) => a && a.isActive !== false);
    if (areas.length === 0 || !Array.isArray(coordinates) || coordinates.length !== 2) return none;

    const lng = Number(coordinates[0]);
    const lat = Number(coordinates[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return none;

    const zoneIds = [...new Set(areas.map((a) => String(a.zoneId)).filter((id) => mongoose.Types.ObjectId.isValid(id)))];
    const zones = zoneIds.length
        ? await FoodZone.find({ _id: { $in: zoneIds } }).select('coordinates isActive').lean()
        : [];
    const zonesById = new Map(zones.map((z) => [String(z._id), z]));

    return pickSurgeCharge({ surgeAreas: areas, zonesById, lat, lng }) || none;
}
