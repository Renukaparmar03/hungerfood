import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateOffer, tierAllows, isOfferApproved, offerHeadline } from '../src/modules/food/orders/services/offer-engine.service.js';
import { tierFromOrderCount } from '../src/modules/food/admin/services/tier.service.js';

const settings = { goldMinOrders: 10, platinumMinOrders: 30 };
const mkUser = ({ tier = 'bronze', delivered = 0, total = 0, referred = false, userId = null } = {}) => ({
    userId,
    tierInfo: async () => ({ tier, deliveredOrders: delivered, settings }),
    totalOrders: async () => total,
    isReferred: async () => referred
});
const items = [
    { itemId: 'a', price: 100, quantity: 2 },
    { itemId: 'b', price: 50, quantity: 1 }
];
const env = (over = {}) => ({
    now: new Date('2026-12-15T06:30:00Z'), // 12:00 IST, Tuesday
    restaurantId: 'r1', zoneId: 'z1', items, subtotal: 250, deliveryFee: 40,
    paymentMethod: 'cash', user: mkUser(), ...over
});
const base = { status: 'active', restaurantScope: 'all', customerScope: 'all', tier: 'all', _id: 'x' };
const run = (offer, e = {}) => evaluateOffer({ ...base, ...offer }, env(e));

test('tier calculation from delivered orders', () => {
    assert.equal(tierFromOrderCount(0, settings), 'bronze');
    assert.equal(tierFromOrderCount(9, settings), 'bronze');
    assert.equal(tierFromOrderCount(10, settings), 'gold');
    assert.equal(tierFromOrderCount(29, settings), 'gold');
    assert.equal(tierFromOrderCount(30, settings), 'platinum');
});

test('tierAllows / approval helpers', () => {
    assert.ok(tierAllows({ tier: 'all' }, null));
    assert.ok(!tierAllows({ tier: 'gold' }, null));
    assert.ok(tierAllows({ tier: 'gold' }, 'gold'));
    assert.ok(!tierAllows({ tier: 'gold' }, 'bronze'));
    assert.ok(isOfferApproved({}));
    assert.ok(isOfferApproved({ approvalStatus: 'approved' }));
    assert.ok(!isOfferApproved({ approvalStatus: 'pending' }));
    assert.ok(!isOfferApproved({ approvalStatus: 'rejected' }));
});

test('percentage discount with and without cap', async () => {
    assert.equal((await run({ discountType: 'percentage', discountValue: 10 })).discount, 25);
    assert.equal((await run({ discountType: 'percentage', discountValue: 20, maxDiscount: 30 })).discount, 30);
});

test('flat discount', async () => {
    assert.equal((await run({ discountType: 'flat-price', discountValue: 60 })).discount, 60);
    assert.equal((await run({ discountType: 'flat-price', discountValue: 999 })).discount, 250);
});

test('free delivery', async () => {
    const r = await run({ discountType: 'free-delivery' });
    assert.equal(r.ok, true);
    assert.equal(r.deliveryDiscount, 40);
    assert.equal((await run({ discountType: 'free-delivery' }, { deliveryFee: 0 })).ok, false);
});

test('bogo gives cheapest units free', async () => {
    const r = await run({ discountType: 'bogo', buyQty: 1, getQty: 1 });
    assert.equal(r.ok, true);
    assert.equal(r.discount, 50); // 3 units -> 1 free (cheapest = 50)
    assert.equal((await run({ discountType: 'bogo', buyQty: 3, getQty: 1 })).ok, false);
});

test('free item', async () => {
    assert.equal((await run({ discountType: 'free-item', freeItemId: 'b' })).discount, 50);
    assert.equal((await run({ discountType: 'free-item', freeItemId: 'zzz' })).ok, false);
});

test('combo', async () => {
    const offer = { discountType: 'combo', comboItems: [{ itemId: 'a', quantity: 1 }, { itemId: 'b', quantity: 1 }], comboPrice: 120 };
    assert.equal((await run(offer)).discount, 30); // 150 -> 120, 2 sets possible? a qty2,b qty1 => 1 set
    assert.equal((await run({ ...offer, comboPrice: 200 })).ok, false);
});

test('cashback percent and flat', async () => {
    assert.equal((await run({ discountType: 'cashback', cashbackMode: 'percent', discountValue: 10 })).cashback, 25);
    assert.equal((await run({ discountType: 'cashback', cashbackMode: 'flat', discountValue: 40 })).cashback, 40);
});

test('apply on specific items only', async () => {
    const r = await run({ discountType: 'percentage', discountValue: 10, applyOn: 'items', itemIds: ['b'] });
    assert.equal(r.discount, 5);
    assert.equal((await run({ discountType: 'percentage', discountValue: 10, applyOn: 'items', itemIds: ['zz'] })).ok, false);
});

test('min order value', async () => {
    const o = { discountType: 'flat-price', discountValue: 20, minOrderValue: 300 };
    assert.equal((await run(o)).ok, false);
    assert.equal((await run({ ...o, minOrderValue: 200 })).ok, true);
});

test('status, start and end date', async () => {
    const o = { discountType: 'flat-price', discountValue: 20 };
    assert.equal((await run({ ...o, status: 'paused' })).ok, false);
    assert.equal((await run({ ...o, startDate: '2027-01-01' })).ok, false);
    assert.equal((await run({ ...o, endDate: '2026-12-01' })).ok, false);
    assert.equal((await run({ ...o, endDate: '2026-12-15' })).ok, true); // valid through end day
});

test('pending / rejected restaurant offers do not work', async () => {
    const o = { discountType: 'flat-price', discountValue: 20 };
    assert.equal((await run({ ...o, approvalStatus: 'pending' })).ok, false);
    assert.equal((await run({ ...o, approvalStatus: 'rejected' })).ok, false);
    assert.equal((await run({ ...o, approvalStatus: 'approved' })).ok, true);
});

test('restaurant and zone scope', async () => {
    const o = { discountType: 'flat-price', discountValue: 20 };
    assert.equal((await run({ ...o, restaurantScope: 'selected', restaurantId: 'r2' })).ok, false);
    assert.equal((await run({ ...o, restaurantScope: 'selected', restaurantId: 'r1' })).ok, true);
    assert.equal((await run({ ...o, zoneIds: ['z9'] })).ok, false);
    assert.equal((await run({ ...o, zoneIds: ['z1'] })).ok, true);
});

test('tier gating bronze / gold / platinum', async () => {
    const o = { discountType: 'flat-price', discountValue: 20 };
    for (const offerTier of ['bronze', 'gold', 'platinum']) {
        for (const userTier of ['bronze', 'gold', 'platinum']) {
            const r = await run({ ...o, tier: offerTier }, { user: mkUser({ tier: userTier }) });
            assert.equal(r.ok, offerTier === userTier, `offer ${offerTier} vs user ${userTier}`);
        }
    }
    assert.equal((await run({ ...o, tier: 'gold' }, { user: mkUser({ tier: 'gold' }) })).ok, true);
});

test('first-time and referred customer scope', async () => {
    const o = { discountType: 'flat-price', discountValue: 20 };
    assert.equal((await run({ ...o, customerScope: 'first-time' }, { user: mkUser({ userId: 'u', total: 0 }) })).ok, true);
    assert.equal((await run({ ...o, customerScope: 'first-time' }, { user: mkUser({ userId: 'u', total: 2 }) })).ok, false);
    assert.equal((await run({ ...o, customerScope: 'referred' }, { user: mkUser({ referred: true }) })).ok, true);
    assert.equal((await run({ ...o, customerScope: 'referred' }, { user: mkUser({ referred: false }) })).ok, false);
});

test('loyalty every Nth order', async () => {
    const o = { discountType: 'flat-price', discountValue: 20, customerScope: 'repeat', loyaltyEveryNth: 5 };
    assert.equal((await run(o, { user: mkUser({ userId: 'u', delivered: 4 }) })).ok, true);  // 5th order
    assert.equal((await run(o, { user: mkUser({ userId: 'u', delivered: 5 }) })).ok, false);
});

test('usage limit', async () => {
    const o = { discountType: 'flat-price', discountValue: 20, usageLimit: 5 };
    assert.equal((await run({ ...o, usedCount: 5 })).ok, false);
    assert.equal((await run({ ...o, usedCount: 4 })).ok, true);
});

test('day of week and time window (IST)', async () => {
    const o = { discountType: 'flat-price', discountValue: 20 };
    assert.equal((await run({ ...o, daysOfWeek: [2] })).ok, true);  // Tuesday
    assert.equal((await run({ ...o, daysOfWeek: [0, 6] })).ok, false);
    assert.equal((await run({ ...o, startTime: '11:00', endTime: '14:00' })).ok, true);
    assert.equal((await run({ ...o, startTime: '18:00', endTime: '22:00' })).ok, false);
    assert.equal((await run({ ...o, startTime: '22:00', endTime: '13:00' })).ok, true); // overnight window
});

test('payment method restriction', async () => {
    const o = { discountType: 'flat-price', discountValue: 20, paymentMethods: ['razorpay'] };
    assert.equal((await run(o)).ok, false);
    assert.equal((await run(o, { paymentMethod: 'razorpay' })).ok, true);
});

test('maxItemDiscount caps the discount', async () => {
    assert.equal((await run({ discountType: 'flat-price', discountValue: 100 }, { maxItemDiscount: 30 })).discount, 30);
});

test('headline text', () => {
    assert.equal(offerHeadline({ discountType: 'percentage', discountValue: 20 }), '20% OFF');
    assert.equal(offerHeadline({ discountType: 'bogo', buyQty: 1, getQty: 1 }), 'Buy 1 Get 1 FREE');
    assert.equal(offerHeadline({ discountType: 'flat-price', discountValue: 50 }), 'Flat ₹50 OFF');
});
