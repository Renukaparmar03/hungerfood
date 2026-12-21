import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from '../../../../config/env.js';
import { FoodRestaurant } from '../models/restaurant.model.js';
import { ValidationError, ForbiddenError, NotFoundError } from '../../../../core/auth/errors.js';
import { issueRestaurantSession } from '../../../../core/auth/auth.service.js';
import { FoodRefreshToken } from '../../../../core/refreshTokens/refreshToken.model.js';
import { getRestaurantBalances } from '../../../../core/payments/payoutBalances.service.js';
import { getIO, rooms } from '../../../../config/socket.js';
import { assertCanActAsOutlet } from './hubAccess.service.js';
import {
    getOutletTimingsForRestaurant,
    upsertOutletTimingsForRestaurant
} from './outletTimings.service.js';

/**
 * Multi-outlet hub: the main restaurant creates / manages its outlets.
 * An outlet is a full FoodRestaurant of its own (own menu, orders, earnings);
 * `parentRestaurantId` is the only link back to the hub.
 */

const normalizeName = (value) =>
    String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');

const normalizePhone = (value) => {
    const digits = String(value || '').replace(/\D/g, '').slice(-15);
    return { digits, last10: digits ? digits.slice(-10) : '' };
};

const toFiniteNumber = (value) => {
    if (value === undefined || value === null || value === '') return null;
    const n = typeof value === 'number' ? value : parseFloat(String(value));
    return Number.isFinite(n) ? n : null;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const OUTLET_LIST_SELECT =
    'restaurantName outletLabel ownerEmail ownerPhone primaryContactNumber franchiseLoginId location ' +
    'addressLine1 city zoneId isActive isAcceptingOrders status rejectionReason approvedAt createdAt profileImage';

/** Only a main (non-outlet) restaurant may manage outlets. */
const assertOwnsHub = async (mainRestaurantId) => {
    if (!mongoose.Types.ObjectId.isValid(mainRestaurantId)) {
        throw new ValidationError('Invalid restaurant id');
    }
    const hub = await FoodRestaurant.findById(mainRestaurantId);
    if (!hub) throw new NotFoundError('Restaurant not found');
    if (hub.parentRestaurantId) {
        throw new ForbiddenError('Outlets cannot manage other outlets');
    }
    return hub;
};

const assertOwnedOutlet = async (mainRestaurantId, outletId) => {
    if (!mongoose.Types.ObjectId.isValid(outletId)) {
        throw new ValidationError('Invalid outlet id');
    }
    const outlet = await FoodRestaurant.findOne({
        _id: outletId,
        parentRestaurantId: mainRestaurantId,
        isDeleted: { $ne: true }
    });
    if (!outlet) throw new NotFoundError('Outlet not found');
    return outlet;
};

const notifyAdminsAboutOutlet = async (outlet, hub, kind) => {
    try {
        const { notifyAdminsSafely } = await import('../../../../core/notifications/firebase.service.js');
        const outletName = outlet.restaurantName || 'New outlet';
        const hubName = hub?.restaurantName || 'a restaurant';
        await notifyAdminsSafely({
            title: kind === 'resubmitted' ? 'Outlet Resubmitted' : 'New Outlet Request',
            body: kind === 'resubmitted'
                ? `Outlet "${outletName}" of "${hubName}" was updated and is pending approval again.`
                : `"${hubName}" added a new outlet "${outletName}". It is pending your approval.`,
            data: {
                type: 'outlet_pending_approval',
                subType: 'restaurant',
                id: String(outlet._id),
                parentRestaurantId: String(hub?._id || '')
            }
        });
    } catch (e) {
        console.error('Failed to notify admins about outlet:', e?.message || e);
    }
};

/** Drop every refresh token of the outlet so no client can mint new access tokens. */
const revokeOutletSessions = async (outletId) => {
    try {
        await FoodRefreshToken.deleteMany({ userId: outletId });
    } catch (e) {
        console.error('Failed to revoke outlet sessions:', e?.message || e);
    }
};

const buildLocation = (payload, fallback) => {
    const latNum = toFiniteNumber(payload.latitude);
    const lngNum = toFiniteNumber(payload.longitude);
    const formatted = String(payload.formattedAddress || payload.address || '').trim();
    return {
        type: 'Point',
        coordinates: latNum !== null && lngNum !== null ? [lngNum, latNum] : fallback?.coordinates,
        latitude: latNum ?? fallback?.latitude,
        longitude: lngNum ?? fallback?.longitude,
        formattedAddress: formatted || fallback?.formattedAddress || '',
        address: formatted || fallback?.address || '',
        addressLine1: payload.addressLine1 ?? fallback?.addressLine1 ?? formatted,
        addressLine2: payload.addressLine2 ?? fallback?.addressLine2 ?? '',
        area: payload.area ?? fallback?.area ?? '',
        city: payload.city ?? fallback?.city ?? '',
        state: payload.state ?? fallback?.state ?? '',
        pincode: payload.pincode ?? fallback?.pincode ?? '',
        landmark: payload.landmark ?? fallback?.landmark ?? ''
    };
};

/** Phone / name uniqueness is enforced across ALL restaurants, not just this hub. */
const assertPhoneAndEmailFree = async ({ phoneDigits, loginEmail, excludeId }) => {
    const notSelf = excludeId ? { _id: { $ne: excludeId } } : {};
    if (phoneDigits) {
        const clash = await FoodRestaurant.findOne({ ...notSelf, ownerPhoneDigits: phoneDigits }).select('_id').lean();
        if (clash) throw new ValidationError('This contact number is already used by another restaurant or outlet');
    }
    if (loginEmail) {
        const clash = await FoodRestaurant.findOne({
            ...notSelf,
            $or: [{ franchiseLoginId: loginEmail }, { ownerEmail: new RegExp(`^${loginEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }]
        }).select('_id').lean();
        if (clash) throw new ValidationError('This email is already in use');
    }
};

export const listHubOutlets = async (mainRestaurantId) => {
    await assertOwnsHub(mainRestaurantId);
    return FoodRestaurant.find({ parentRestaurantId: mainRestaurantId, isDeleted: { $ne: true } })
        .select(OUTLET_LIST_SELECT)
        .sort({ createdAt: -1 })
        .lean();
};

export const createHubOutlet = async (mainRestaurantId, payload = {}) => {
    const hub = await assertOwnsHub(mainRestaurantId);

    const outletName = String(payload.name || payload.outletName || '').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const { digits: phoneDigits, last10: phoneLast10 } = normalizePhone(payload.contactNumber || payload.phone);

    if (!outletName) throw new ValidationError('Outlet name is required');
    if (!EMAIL_RE.test(email)) throw new ValidationError('A valid email is required');
    if (password.length < 6) throw new ValidationError('Password must be at least 6 characters');
    // Contact number is optional; when given it must be a valid 10 digit number.
    if (phoneDigits && phoneLast10.length !== 10) throw new ValidationError('Enter a valid 10 digit contact number');

    const location = buildLocation(payload, null);
    if (!location.formattedAddress && !location.addressLine1) {
        throw new ValidationError('Outlet address is required');
    }

    await assertPhoneAndEmailFree({ phoneDigits, loginEmail: email });

    const salt = await bcrypt.genSalt(config.bcryptSaltRounds);
    const franchisePasswordHash = await bcrypt.hash(password, salt);

    const zoneId = payload.zoneId && mongoose.Types.ObjectId.isValid(String(payload.zoneId))
        ? new mongoose.Types.ObjectId(String(payload.zoneId))
        : hub.zoneId;

    let outlet;
    try {
        // Same legal business at another address: inherit the hub's compliance
        // documents and commercial terms. Menu, orders and earnings stay separate.
        outlet = await FoodRestaurant.create({
            restaurantName: outletName,
            restaurantNameNormalized: normalizeName(outletName),
            outletLabel: String(payload.outletLabel || '').trim() || outletName,
            ownerName: hub.ownerName,
            ownerEmail: email,
            ownerPhone: phoneDigits || undefined,
            ownerPhoneDigits: phoneDigits || undefined,
            ownerPhoneLast10: phoneLast10 || undefined,
            primaryContactNumber: phoneDigits || undefined,
            pureVegRestaurant: hub.pureVegRestaurant,
            cuisines: Array.isArray(payload.cuisines) && payload.cuisines.length ? payload.cuisines : hub.cuisines,
            openingTime: hub.openingTime,
            closingTime: hub.closingTime,
            openDays: hub.openDays,
            estimatedDeliveryTime: hub.estimatedDeliveryTime,
            estimatedDeliveryTimeMinutes: hub.estimatedDeliveryTimeMinutes,
            profileImage: hub.profileImage,
            panNumber: hub.panNumber,
            nameOnPan: hub.nameOnPan,
            panImage: hub.panImage,
            gstRegistered: hub.gstRegistered,
            gstNumber: hub.gstNumber,
            gstLegalName: hub.gstLegalName,
            gstAddress: hub.gstAddress,
            gstImage: hub.gstImage,
            fssaiNumber: hub.fssaiNumber,
            fssaiExpiry: hub.fssaiExpiry,
            fssaiImage: hub.fssaiImage,
            businessModel: hub.businessModel,
            location,
            addressLine1: location.addressLine1,
            addressLine2: location.addressLine2,
            area: location.area,
            city: location.city,
            state: location.state,
            pincode: location.pincode,
            zoneId,
            parentRestaurantId: hub._id,
            franchiseLoginId: email,
            franchisePasswordHash,
            // Every new outlet goes to admin for approval; it cannot take orders or log in until then.
            status: 'pending',
            isActive: true
        });
    } catch (err) {
        if (err && err.code === 11000) {
            throw new ValidationError('An outlet with this name, contact number or email already exists');
        }
        throw err;
    }

    // Start from the hub's weekly timings; the outlet can change them afterwards.
    try {
        const hubTimings = await getOutletTimingsForRestaurant(hub._id);
        if (hubTimings) {
            await upsertOutletTimingsForRestaurant(outlet._id, hubTimings.outletTimings || hubTimings);
        }
    } catch (e) {
        console.error('Failed to copy hub timings to new outlet:', e);
    }

    if (!hub.isMainHub) {
        hub.isMainHub = true;
        await hub.save();
    }

    void notifyAdminsAboutOutlet(outlet, hub, 'created');

    // Hub sockets that are already connected start hearing the new outlet's orders now.
    try {
        const io = getIO();
        if (io) io.in(rooms.restaurant(String(hub._id))).socketsJoin(rooms.restaurant(String(outlet._id)));
    } catch (e) {
        console.error('Failed to join hub sockets to new outlet room:', e?.message || e);
    }

    const out = outlet.toObject();
    delete out.franchisePasswordHash;
    return out;
};

export const updateHubOutlet = async (mainRestaurantId, outletId, payload = {}) => {
    const hub = await assertOwnsHub(mainRestaurantId);
    const outlet = await assertOwnedOutlet(mainRestaurantId, outletId);

    // Editing the details of a rejected outlet sends it back to admin for approval.
    const editsDetails = Object.keys(payload).some((key) => key !== 'isActive');
    const resubmit = outlet.status === 'rejected' && editsDetails;
    if (resubmit) {
        outlet.status = 'pending';
        outlet.rejectionReason = undefined;
        outlet.rejectedAt = undefined;
    }

    if (payload.name !== undefined || payload.outletName !== undefined) {
        const name = String(payload.name ?? payload.outletName).trim();
        if (!name) throw new ValidationError('Outlet name cannot be empty');
        outlet.restaurantName = name;
        outlet.restaurantNameNormalized = normalizeName(name);
    }
    if (payload.outletLabel !== undefined) {
        outlet.outletLabel = String(payload.outletLabel).trim() || outlet.restaurantName;
    }

    const rawPhone = payload.contactNumber ?? payload.phone;
    if (rawPhone !== undefined) {
        const { digits, last10 } = normalizePhone(rawPhone);
        if (digits && last10.length !== 10) throw new ValidationError('Enter a valid 10 digit contact number');
        if (digits) await assertPhoneAndEmailFree({ phoneDigits: digits, excludeId: outlet._id });
        // Empty clears the number (it is optional).
        outlet.ownerPhone = digits || undefined;
        outlet.ownerPhoneDigits = digits || undefined;
        outlet.ownerPhoneLast10 = last10 || undefined;
        outlet.primaryContactNumber = digits || undefined;
    }

    if (payload.email !== undefined) {
        const email = String(payload.email).trim().toLowerCase();
        if (!EMAIL_RE.test(email)) throw new ValidationError('A valid email is required');
        await assertPhoneAndEmailFree({ loginEmail: email, excludeId: outlet._id });
        outlet.ownerEmail = email;
        outlet.franchiseLoginId = email;
    }

    if (payload.password) {
        if (String(payload.password).length < 6) {
            throw new ValidationError('Password must be at least 6 characters');
        }
        const salt = await bcrypt.genSalt(config.bcryptSaltRounds);
        outlet.franchisePasswordHash = await bcrypt.hash(String(payload.password), salt);
    }

    const touchesAddress = ['formattedAddress', 'address', 'addressLine1', 'addressLine2', 'area', 'city', 'state', 'pincode', 'landmark', 'latitude', 'longitude']
        .some((key) => payload[key] !== undefined);
    if (touchesAddress) {
        const location = buildLocation(payload, outlet.location?.toObject?.() || outlet.location);
        outlet.location = location;
        outlet.addressLine1 = location.addressLine1;
        outlet.addressLine2 = location.addressLine2;
        outlet.area = location.area;
        outlet.city = location.city;
        outlet.state = location.state;
        outlet.pincode = location.pincode;
    }

    if (payload.zoneId && mongoose.Types.ObjectId.isValid(String(payload.zoneId))) {
        outlet.zoneId = new mongoose.Types.ObjectId(String(payload.zoneId));
    }

    const deactivating = payload.isActive !== undefined && !payload.isActive && outlet.isActive !== false;
    if (payload.isActive !== undefined) {
        outlet.isActive = Boolean(payload.isActive);
        if (!outlet.isActive) outlet.isAcceptingOrders = false;
    }

    try {
        await outlet.save();
    } catch (err) {
        if (err && err.code === 11000) {
            throw new ValidationError('An outlet with this name, contact number or email already exists');
        }
        throw err;
    }

    // A password change or deactivation must log the outlet out everywhere.
    if (deactivating || payload.password) await revokeOutletSessions(outlet._id);
    if (resubmit) void notifyAdminsAboutOutlet(outlet, hub, 'resubmitted');

    const out = outlet.toObject();
    delete out.franchisePasswordHash;
    return out;
};

/** Soft delete: old orders and earnings must stay intact, so the doc is kept. */
export const deleteHubOutlet = async (mainRestaurantId, outletId) => {
    await assertOwnsHub(mainRestaurantId);
    const outlet = await assertOwnedOutlet(mainRestaurantId, outletId);
    outlet.isDeleted = true;
    outlet.isActive = false;
    outlet.isAcceptingOrders = false;
    // Free the login email so it can be reused for a new outlet.
    outlet.franchiseLoginId = undefined;
    await outlet.save();
    await revokeOutletSessions(outlet._id);
    return { id: String(outlet._id), deleted: true };
};

/** Combined earnings: hub + every outlet, with a per-outlet breakdown. */
export const getHubEarnings = async (mainRestaurantId) => {
    const hub = await assertOwnsHub(mainRestaurantId);
    const outlets = await FoodRestaurant.find({ parentRestaurantId: hub._id, isDeleted: { $ne: true } })
        .select('restaurantName outletLabel isActive')
        .lean();

    const rows = await Promise.all(
        [
            { _id: hub._id, name: hub.restaurantName, isMain: true, isActive: true },
            ...outlets.map((o) => ({
                _id: o._id,
                name: o.outletLabel || o.restaurantName,
                isMain: false,
                isActive: o.isActive !== false
            }))
        ].map(async (row) => {
            const balances = await getRestaurantBalances(row._id);
            return {
                restaurantId: String(row._id),
                name: row.name,
                isMain: row.isMain,
                isActive: row.isActive,
                ...balances
            };
        })
    );

    const sum = (field) => Math.round(rows.reduce((acc, r) => acc + (Number(r[field]) || 0), 0) * 100) / 100;
    return {
        total: {
            earned: sum('earned'),
            withdrawn: sum('withdrawn'),
            pendingWithdrawals: sum('pendingWithdrawals'),
            available: sum('available')
        },
        restaurants: rows
    };
};

/**
 * Hub owner "opens" an outlet: mints an ordinary restaurant session for the
 * outlet itself. There is deliberately NO server-side switch back — an outlet
 * session asking for its parent's session would hand an outlet login the hub's
 * keys. Going back is the client restoring the hub session it already held.
 */
export const switchToOutletSession = async (mainRestaurantId, outletId) => {
    const hub = await assertOwnsHub(mainRestaurantId);
    if (String(outletId) === String(hub._id)) {
        throw new ValidationError('Already on the main restaurant');
    }
    const outlet = await assertCanActAsOutlet(hub._id, outletId);
    if (outlet.isActive === false) {
        throw new ValidationError('This outlet is deactivated. Activate it before opening.');
    }
    // Pending outlets can be opened (to set up menu / timings before approval); rejected ones cannot.
    if (outlet.status === 'rejected') {
        throw new ValidationError('Admin rejected this outlet. Edit its details to resubmit for approval.');
    }
    const outletDoc = await FoodRestaurant.findById(outlet._id);
    const session = await issueRestaurantSession(outletDoc);

    return {
        ...session,
        switchedFrom: { restaurantId: String(hub._id), name: hub.restaurantName },
        outlet: {
            restaurantId: String(outlet._id),
            name: outlet.outletLabel || outlet.restaurantName
        }
    };
};

/**
 * One-time copy of the main restaurant's menu into an outlet (categories,
 * items, add-ons). After this the two inventories are completely separate:
 * nothing stays linked or in sync. Items/add-ons the outlet already has (same
 * name) are skipped, so pressing the button twice never creates duplicates.
 *
 * Callable by the outlet itself (copies from its hub) or by the hub owner for
 * one of its outlets (pass outletId).
 */
export const copyHubMenuToOutlet = async (actorId, outletId) => {
    const actor = await FoodRestaurant.findById(actorId).select('parentRestaurantId').lean();
    if (!actor) throw new NotFoundError('Restaurant not found');

    let sourceId;
    let targetId;
    if (actor.parentRestaurantId) {
        sourceId = String(actor.parentRestaurantId);
        targetId = String(actorId);
    } else {
        const outlet = await assertOwnedOutlet(actorId, outletId);
        sourceId = String(actorId);
        targetId = String(outlet._id);
    }

    const [{ FoodItem }, { FoodCategory }, { FoodAddon }] = await Promise.all([
        import('../../admin/models/food.model.js'),
        import('../../admin/models/category.model.js'),
        import('../models/foodAddon.model.js')
    ]);

    const nameKey = (v) => String(v || '').trim().toLowerCase();

    // Categories: global ones are shared as-is, the hub's private ones get an outlet copy.
    const hubItems = await FoodItem.find({ restaurantId: sourceId, approvalStatus: 'approved' }).lean();
    const categoryIds = [...new Set(hubItems.map((i) => String(i.categoryId || '')).filter(Boolean))];
    const categories = categoryIds.length ? await FoodCategory.find({ _id: { $in: categoryIds } }).lean() : [];
    const categoryMap = new Map();
    let categoriesCopied = 0;
    for (const cat of categories) {
        if (!cat.restaurantId || String(cat.restaurantId) !== sourceId) {
            categoryMap.set(String(cat._id), cat._id);
            continue;
        }
        let existing = await FoodCategory.findOne({ restaurantId: targetId, name: cat.name }).select('_id').lean();
        if (!existing) {
            const { _id, createdAt, updatedAt, __v, ...rest } = cat;
            existing = await FoodCategory.create({
                ...rest,
                restaurantId: targetId,
                createdByRestaurantId: targetId
            });
            categoriesCopied += 1;
        }
        categoryMap.set(String(cat._id), existing._id);
    }

    // Items
    const existingItems = await FoodItem.find({ restaurantId: targetId }).select('name').lean();
    const haveItems = new Set(existingItems.map((i) => nameKey(i.name)));
    const toInsert = [];
    for (const item of hubItems) {
        if (haveItems.has(nameKey(item.name))) continue;
        const { _id, createdAt, updatedAt, __v, ...rest } = item;
        toInsert.push({
            ...rest,
            restaurantId: targetId,
            categoryId: item.categoryId ? categoryMap.get(String(item.categoryId)) || item.categoryId : item.categoryId
        });
        haveItems.add(nameKey(item.name));
    }
    if (toInsert.length) await FoodItem.insertMany(toInsert);

    // Add-ons
    const hubAddons = await FoodAddon.find({ restaurantId: sourceId, isDeleted: { $ne: true }, approvalStatus: 'approved' }).lean();
    const existingAddons = await FoodAddon.find({ restaurantId: targetId, isDeleted: { $ne: true } }).select('draft.name').lean();
    const haveAddons = new Set(existingAddons.map((a) => nameKey(a?.draft?.name)));
    const addonsToInsert = [];
    for (const addon of hubAddons) {
        if (haveAddons.has(nameKey(addon?.draft?.name))) continue;
        const { _id, createdAt, updatedAt, __v, ...rest } = addon;
        addonsToInsert.push({ ...rest, restaurantId: targetId });
        haveAddons.add(nameKey(addon?.draft?.name));
    }
    if (addonsToInsert.length) await FoodAddon.insertMany(addonsToInsert);

    // Keep the hub's category ordering for categories that exist for the outlet.
    const hubDoc = await FoodRestaurant.findById(sourceId).select('menuCategoryOrder').lean();
    if (hubDoc?.menuCategoryOrder?.length) {
        const mapped = hubDoc.menuCategoryOrder
            .map((id) => categoryMap.get(String(id)))
            .filter(Boolean);
        if (mapped.length) await FoodRestaurant.updateOne({ _id: targetId }, { $set: { menuCategoryOrder: mapped } });
    }

    return {
        itemsCopied: toInsert.length,
        itemsSkipped: hubItems.length - toInsert.length,
        categoriesCopied,
        addonsCopied: addonsToInsert.length,
        addonsSkipped: hubAddons.length - addonsToInsert.length
    };
};
