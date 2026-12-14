import mongoose from 'mongoose';
import { FoodOffer } from '../../admin/models/offer.model.js';
import { FoodOfferUsage } from '../../admin/models/offerUsage.model.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { FoodOrder } from '../models/order.model.js';
import { FoodUser } from '../../../../core/users/user.model.js';
import { getUserTierInfo } from '../../admin/services/tier.service.js';

const TZ = 'Asia/Kolkata';
const DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function isEndDateValid(endDate, now) {
    if (!endDate) return true;
    const end = new Date(endDate);
    if (Number.isNaN(end.getTime())) return false;
    end.setUTCHours(23, 59, 59, 999);
    return now.getTime() <= end.getTime();
}

/** Current day-of-week (0=Sun) and minutes since midnight in IST. */
function istClock(now) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false
    }).formatToParts(now);
    const get = (t) => parts.find((p) => p.type === t)?.value;
    return {
        day: DAY_INDEX[get('weekday')] ?? 0,
        minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute'))
    };
}

function toMinutes(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

/** Offers created by a restaurant only work once the admin approved them. */
export function isOfferApproved(offer) {
    return !offer?.approvalStatus || offer.approvalStatus === 'approved';
}

/** Can a customer of `tier` (or a guest when tier is null) see/use an offer of `offer.tier`? */
export function tierAllows(offer, tier) {
    const t = offer?.tier || 'all';
    if (t === 'all') return true;
    return Boolean(tier) && t === tier;
}

function makeUserContext(userId) {
    const uid = userId && mongoose.Types.ObjectId.isValid(String(userId)) ? String(userId) : null;
    const memo = {};
    const once = (key, fn) => {
        if (!(key in memo)) memo[key] = fn();
        return memo[key];
    };
    return {
        userId: uid,
        tierInfo: () => once('tier', () => (uid ? getUserTierInfo(uid) : Promise.resolve(null))),
        totalOrders: () => once('total', async () => (uid
            ? FoodOrder.countDocuments({ userId: new mongoose.Types.ObjectId(uid) })
            : 0)),
        isReferred: () => once('ref', async () => {
            if (!uid) return false;
            const u = await FoodUser.findById(uid).select('referredBy').lean();
            return Boolean(u?.referredBy);
        })
    };
}

async function categoryMapForItems(items) {
    const ids = [...new Set(items.map((i) => String(i.itemId || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))];
    if (!ids.length) return new Map();
    const docs = await FoodItem.find({ _id: { $in: ids } }).select('categoryId').lean();
    return new Map(docs.map((d) => [String(d._id), d.categoryId ? String(d.categoryId) : '']));
}

function unitList(items) {
    // One entry per unit so BOGO can pick the cheapest units.
    const units = [];
    for (const it of items) {
        const qty = Math.max(0, Math.floor(Number(it.quantity) || 0));
        const price = Math.max(0, Number(it.price) || 0);
        for (let i = 0; i < qty; i += 1) units.push(price);
    }
    return units;
}

/**
 * Evaluate one offer against a cart.
 * Returns { ok, error?, discount, deliveryDiscount, cashback }.
 */
export async function evaluateOffer(offer, env) {
    const { now, restaurantId, zoneId, items, subtotal, deliveryFee, paymentMethod, user, maxItemDiscount } = env;
    const fail = (error) => ({ ok: false, error, discount: 0, deliveryDiscount: 0, cashback: 0 });

    if (!isOfferApproved(offer)) return fail('This coupon is not active.');
    if (offer.status !== 'active') return fail('This coupon is not active.');
    if (offer.startDate && now < new Date(offer.startDate)) return fail('This coupon is not active yet.');
    if (!isEndDateValid(offer.endDate, now)) return fail('This coupon has expired.');

    if (offer.restaurantScope === 'selected' && String(offer.restaurantId || '') !== String(restaurantId || '')) {
        return fail('This coupon is not valid for this restaurant.');
    }
    if (Array.isArray(offer.zoneIds) && offer.zoneIds.length > 0) {
        if (!zoneId || !offer.zoneIds.some((z) => String(z) === String(zoneId))) {
            return fail('This coupon is not valid in your area.');
        }
    }

    // Customer tier (Bronze / Gold / Platinum).
    if ((offer.tier || 'all') !== 'all') {
        const info = await user.tierInfo();
        if (!info || info.tier !== offer.tier) {
            const label = offer.tier.charAt(0).toUpperCase() + offer.tier.slice(1);
            return fail(`This coupon is only for ${label} members.`);
        }
    }

    if (Number(offer.usageLimit) > 0 && Number(offer.usedCount || 0) >= Number(offer.usageLimit)) {
        return fail('This coupon has reached its usage limit.');
    }
    if (user.userId && Number(offer.perUserLimit) > 0) {
        const usage = await FoodOfferUsage.findOne({ offerId: offer._id, userId: user.userId }).lean();
        if (usage && Number(usage.count) >= Number(offer.perUserLimit)) {
            return fail('You have already used this coupon the maximum number of times.');
        }
    }

    // Customer scope.
    if (offer.customerScope === 'first-time' || offer.isFirstOrderOnly === true) {
        if (user.userId && (await user.totalOrders()) > 0) return fail('This coupon is only for first-time customers.');
    }
    if (offer.customerScope === 'referred') {
        if (!(await user.isReferred()) || (await user.totalOrders()) > 0) {
            return fail('This coupon is only for new customers who joined through a referral.');
        }
    }
    if (offer.customerScope === 'repeat' && Number(offer.loyaltyEveryNth) >= 2) {
        const info = await user.tierInfo();
        const n = Number(offer.loyaltyEveryNth);
        const next = (info?.deliveredOrders || 0) + 1;
        if (!user.userId || next % n !== 0) {
            const left = user.userId ? n - ((next - 1) % n) : n;
            return fail(`This loyalty coupon works on every ${n}th order. ${left} more order(s) to go.`);
        }
    }

    if (subtotal < (Number(offer.minOrderValue) || 0)) {
        return fail(`Minimum order value of ${offer.minOrderValue} required for this coupon.`);
    }

    // Day / time window (IST).
    if ((offer.daysOfWeek || []).length > 0 || (offer.startTime && offer.endTime)) {
        const { day, minutes } = istClock(now);
        if ((offer.daysOfWeek || []).length > 0 && !offer.daysOfWeek.includes(day)) {
            return fail('This coupon is not valid today.');
        }
        const s = toMinutes(offer.startTime);
        const e = toMinutes(offer.endTime);
        if (s !== null && e !== null) {
            const inWindow = s <= e ? minutes >= s && minutes < e : minutes >= s || minutes < e;
            if (!inWindow) return fail(`This coupon is valid only between ${offer.startTime} and ${offer.endTime}.`);
        }
    }

    if ((offer.paymentMethods || []).length > 0 && paymentMethod) {
        if (!offer.paymentMethods.includes(paymentMethod)) {
            return fail('This coupon is not valid for the selected payment method.');
        }
    }

    // Which cart lines does it apply to?
    let eligible = items;
    if (offer.applyOn === 'items') {
        const set = new Set((offer.itemIds || []).map(String));
        eligible = items.filter((i) => set.has(String(i.itemId)));
        if (!eligible.length) return fail('This coupon is not applicable on the items in your cart.');
    } else if (offer.applyOn === 'categories') {
        const set = new Set((offer.categoryIds || []).map(String));
        const catMap = await categoryMapForItems(items);
        eligible = items.filter((i) => set.has(catMap.get(String(i.itemId)) || ''));
        if (!eligible.length) return fail('This coupon is not applicable on the items in your cart.');
    }
    const eligibleSubtotal = eligible.reduce((s, i) => s + (Number(i.price) || 0) * (Number(i.quantity) || 0), 0);

    const value = Number(offer.discountValue) || 0;
    const cap = Number(offer.maxDiscount) > 0 ? Number(offer.maxDiscount) : null;
    let discount = 0;
    let deliveryDiscount = 0;
    let cashback = 0;

    switch (offer.discountType) {
        case 'percentage': {
            const raw = eligibleSubtotal * (value / 100);
            discount = Math.floor(cap ? Math.min(raw, cap) : raw);
            break;
        }
        case 'free-delivery': {
            deliveryDiscount = Math.max(0, Math.floor(Number(deliveryFee) || 0));
            if (deliveryDiscount <= 0) return fail('Delivery is already free on this order.');
            break;
        }
        case 'bogo': {
            const buy = Math.max(1, Number(offer.buyQty) || 1);
            const get = Math.max(1, Number(offer.getQty) || 1);
            const units = unitList(eligible).sort((a, b) => a - b);
            const free = Math.floor(units.length / (buy + get)) * get;
            if (free <= 0) return fail(`Add ${buy + get} eligible items to get ${get} free (buy ${buy} get ${get}).`);
            discount = Math.floor(units.slice(0, free).reduce((s, p) => s + p, 0));
            break;
        }
        case 'free-item': {
            const line = items.find((i) => String(i.itemId) === String(offer.freeItemId));
            if (!line) return fail(`Add ${offer.freeItemName || 'the free item'} to your cart to get it free.`);
            discount = Math.floor(Math.max(0, Number(line.price) || 0));
            break;
        }
        case 'combo': {
            const combo = offer.comboItems || [];
            if (!combo.length || offer.comboPrice === null || offer.comboPrice === undefined) {
                return fail('Combo is not configured properly.');
            }
            let sets = Infinity;
            let setValue = 0;
            for (const c of combo) {
                const line = items.find((i) => String(i.itemId) === String(c.itemId));
                const need = Math.max(1, Number(c.quantity) || 1);
                if (!line) return fail(`Add ${c.name || 'all combo items'} to your cart to get the combo price.`);
                sets = Math.min(sets, Math.floor((Number(line.quantity) || 0) / need));
                setValue += (Number(line.price) || 0) * need;
            }
            if (!Number.isFinite(sets) || sets < 1) return fail('Add all combo items to your cart to get the combo price.');
            const perSet = Math.floor(setValue - Number(offer.comboPrice));
            if (perSet <= 0) return fail('Combo is not cheaper than the items in your cart.');
            discount = perSet * sets;
            break;
        }
        case 'cashback': {
            const raw = offer.cashbackMode === 'flat' ? value : eligibleSubtotal * (value / 100);
            cashback = Math.floor(cap ? Math.min(raw, cap) : raw);
            if (cashback <= 0) return fail('Cashback is not applicable on this order.');
            break;
        }
        default: {
            discount = Math.floor(Math.min(eligibleSubtotal, value));
        }
    }

    discount = Math.max(0, Math.min(discount, subtotal));
    if (Number.isFinite(maxItemDiscount)) discount = Math.min(discount, Math.max(0, maxItemDiscount));
    if (discount <= 0 && deliveryDiscount <= 0 && cashback <= 0) {
        return fail('This coupon is not applicable on discounted items. Please try other items.');
    }
    return { ok: true, discount, deliveryDiscount, cashback };
}

function legacyPromoToOffer(promo) {
    return {
        _id: promo._id,
        status: promo.isActive ? 'active' : 'inactive',
        startDate: promo.startDate,
        endDate: promo.expiryDate,
        restaurantScope: 'selected',
        restaurantId: promo.restaurantId,
        minOrderValue: promo.minOrderAmount || 0,
        usageLimit: promo.usageLimit || 0,
        usedCount: promo.usageCount || 0,
        discountType: promo.discountType === 'PERCENTAGE' ? 'percentage' : 'flat-price',
        discountValue: promo.discountValue,
        maxDiscount: promo.maxDiscountAmount || 0,
        perUserLimit: 0,
        customerScope: 'all',
        tier: 'all',
        createdBy: 'legacy'
    };
}

/**
 * Resolve the coupon for an order: explicit code first, otherwise the best auto-apply offer.
 * Always computed on the server — callers must not trust a client-sent discount.
 */
export async function resolveCouponForOrder({
    userId, restaurantId, zoneId, items, subtotal, deliveryFee, paymentMethod, code, maxItemDiscount
}) {
    const now = new Date();
    const user = makeUserContext(userId);
    const env = {
        now, restaurantId, zoneId, items, subtotal, deliveryFee,
        paymentMethod: paymentMethod || '', user, maxItemDiscount
    };
    const result = {
        code: '', offerId: '', discount: 0, deliveryDiscount: 0, cashback: 0,
        fundedBy: '', couponError: null, appliedBy: null
    };
    const codeRaw = code ? String(code).trim().toUpperCase() : '';

    const apply = (offer, ev, usedCode) => {
        result.code = usedCode;
        result.offerId = String(offer._id);
        result.discount = ev.discount;
        result.deliveryDiscount = ev.deliveryDiscount;
        result.cashback = ev.cashback;
        result.fundedBy = offer.createdBy === 'restaurant' ? 'restaurant' : (offer.createdBy === 'legacy' ? '' : 'admin');
        result.appliedBy = codeRaw ? 'code' : 'auto';
    };

    if (codeRaw) {
        let offer = await FoodOffer.findOne({ couponCode: codeRaw }).lean();
        if (!offer) {
            const { default: Promocode } = await import('../../../../models/Promocode.js');
            const promo = await Promocode.findOne({ code: codeRaw, restaurantId }).lean();
            if (promo) offer = legacyPromoToOffer(promo);
        }
        if (!offer) {
            result.couponError = 'Invalid or expired coupon code.';
            return result;
        }
        const ev = await evaluateOffer(offer, env);
        if (!ev.ok) {
            result.couponError = ev.error;
            return result;
        }
        apply(offer, ev, codeRaw);
        return result;
    }

    // No code typed: pick the best auto-apply offer, if any.
    const autoOffers = await FoodOffer.find({
        autoApply: true,
        status: 'active',
        approvalStatus: { $nin: ['pending', 'rejected'] },
        $or: [{ restaurantScope: 'all' }, { restaurantScope: 'selected', restaurantId }]
    }).lean();
    let best = null;
    for (const offer of autoOffers) {
        const ev = await evaluateOffer(offer, env);
        if (!ev.ok) continue;
        const worth = ev.discount + ev.deliveryDiscount + ev.cashback;
        if (!best || worth > best.worth) best = { offer, ev, worth };
    }
    if (best) apply(best.offer, best.ev, best.offer.couponCode);
    return result;
}

/** Offers a given customer (or guest) may see in lists. Tier-gated. */
export async function getCustomerTier(userId) {
    if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) return null;
    const info = await getUserTierInfo(userId);
    return info.tier;
}

/** Short headline for an offer card, e.g. "20% OFF", "Buy 1 Get 1 FREE". */
export function offerHeadline(o) {
    if (o?.title) return o.title;
    const v = Number(o?.discountValue) || 0;
    switch (o?.discountType) {
        case 'percentage': return `${v}% OFF`;
        case 'free-delivery': return 'FREE DELIVERY';
        case 'bogo': return `Buy ${Number(o.buyQty) || 1} Get ${Number(o.getQty) || 1} FREE`;
        case 'free-item': return `FREE ${o.freeItemName || 'item'}`;
        case 'combo': return `Combo for ₹${Number(o.comboPrice) || 0}`;
        case 'cashback': return o.cashbackMode === 'flat' ? `₹${v} CASHBACK` : `${v}% CASHBACK`;
        default: return `Flat ₹${v} OFF`;
    }
}
