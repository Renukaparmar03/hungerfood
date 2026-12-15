/**
 * End-to-end: customers in Bronze / Gold / Platinum (by delivered orders) -> admin creates
 * tier offers -> each customer sees ONLY their tier's offers and can only redeem those.
 * Runs on an IN-MEMORY MongoDB (never touches a real database).
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';

let mongod = null;
let skipReason = '';
try {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongod = await MongoMemoryServer.create();
} catch {
    skipReason = 'mongodb-memory-server is not available';
}
const opts = { skip: skipReason || false };

let adminService, restaurantService, tierService, engine, FoodUser, FoodOrder, FoodOfferUsage;
const U = {}; // users by tier
const items = [{ itemId: 'i1', price: 200, quantity: 1 }];

async function makeCustomer(name, phone, deliveredOrders) {
    const u = await FoodUser.create({ name, phone });
    if (deliveredOrders > 0) {
        // Raw insert: only the fields the tier logic reads (userId + orderStatus).
        await FoodOrder.collection.insertMany(
            Array.from({ length: deliveredOrders }, (_, i) => ({
                userId: u._id, orderStatus: 'delivered', orderId: `T-${phone}-${i}`, createdAt: new Date()
            }))
        );
    }
    return u;
}

const offerBody = (code, tier, extra = {}) => ({
    couponCode: code, tier, discountType: 'percentage', discountValue: 10,
    restaurantScope: 'all', customerScope: 'all', applyOn: 'order', ...extra
});

before(async () => {
    if (!mongod) return;
    await mongoose.connect(mongod.getUri(), { dbName: 'tier_offers_test' });
    adminService = await import('../src/modules/food/admin/services/admin.service.js');
    restaurantService = await import('../src/modules/food/restaurant/services/restaurant.service.js');
    tierService = await import('../src/modules/food/admin/services/tier.service.js');
    engine = await import('../src/modules/food/orders/services/offer-engine.service.js');
    ({ FoodUser } = await import('../src/core/users/user.model.js'));
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodOfferUsage } = await import('../src/modules/food/admin/models/offerUsage.model.js'));

    // Default thresholds: Gold >= 10, Platinum >= 30 delivered orders.
    U.bronze = await makeCustomer('Bronze Bob', '9000000001', 2);
    U.gold = await makeCustomer('Gold Gita', '9000000002', 10);
    U.platinum = await makeCustomer('Platinum Priya', '9000000003', 30);

    for (const [code, tier] of [['BRONZE10', 'bronze'], ['GOLD10', 'gold'], ['PLAT10', 'platinum'], ['ALL10', 'all']]) {
        await adminService.createAdminOffer(offerBody(code, tier));
    }
});

after(async () => {
    await mongoose.disconnect().catch(() => {});
    if (mongod) await mongod.stop();
});

const codesFor = async (userId) => {
    const r = await restaurantService.listPublicOffers({}, userId);
    return { tier: r.userTier, codes: r.allOffers.map((o) => o.couponCode).sort() };
};

test('customers are placed in the right tier by delivered orders', opts, async () => {
    for (const t of ['bronze', 'gold', 'platinum']) {
        const info = await tierService.getUserTierInfo(U[t]._id);
        assert.equal(info.tier, t);
    }
});

test('admin tier panel lists the right customers per tier', opts, async () => {
    for (const t of ['bronze', 'gold', 'platinum']) {
        const r = await tierService.listCustomersByTier({ tier: t });
        assert.deepEqual(r.customers.map((c) => c.name), [U[t].name], `${t} list`);
        assert.equal(r.counts[t], 1);
    }
    const g = await tierService.listCustomersByTier({ tier: 'gold' });
    assert.equal(g.customers[0].deliveredOrders, 10);
});

test('Bronze customer sees only Bronze + All offers', opts, async () => {
    assert.deepEqual(await codesFor(U.bronze._id), { tier: 'bronze', codes: ['ALL10', 'BRONZE10'] });
});

test('Gold customer sees only Gold + All offers', opts, async () => {
    assert.deepEqual(await codesFor(U.gold._id), { tier: 'gold', codes: ['ALL10', 'GOLD10'] });
});

test('Platinum customer sees only Platinum + All offers', opts, async () => {
    assert.deepEqual(await codesFor(U.platinum._id), { tier: 'platinum', codes: ['ALL10', 'PLAT10'] });
});

test('guest (not logged in) sees only All offers', opts, async () => {
    assert.deepEqual(await codesFor(null), { tier: null, codes: ['ALL10'] });
});

test('each customer can redeem only their own tier coupon at checkout', opts, async () => {
    const tryCode = (user, code) => engine.resolveCouponForOrder({
        userId: String(user._id), restaurantId: 'r1', zoneId: 'z1', items, subtotal: 200, deliveryFee: 30, code
    });
    const codeOf = { bronze: 'BRONZE10', gold: 'GOLD10', platinum: 'PLAT10' };
    for (const owner of ['bronze', 'gold', 'platinum']) {
        for (const code of Object.values(codeOf)) {
            const r = await tryCode(U[owner], code);
            if (code === codeOf[owner]) {
                assert.equal(r.couponError, null, `${owner} should redeem ${code}`);
                assert.equal(r.discount, 20);
            } else {
                assert.match(r.couponError || '', /only for/i, `${owner} must NOT redeem ${code}`);
                assert.equal(r.discount, 0);
            }
        }
        const all = await tryCode(U[owner], 'ALL10');
        assert.equal(all.discount, 20, `${owner} can use the All coupon`);
    }
});

test('paused offer disappears from the customer list', opts, async () => {
    const { offers } = await adminService.getAllOffers({ tier: 'gold' });
    await adminService.updateAdminOfferStatus(offers[0].offerId, 'paused');
    assert.deepEqual((await codesFor(U.gold._id)).codes, ['ALL10']);
    await adminService.updateAdminOfferStatus(offers[0].offerId, 'active');
    assert.deepEqual((await codesFor(U.gold._id)).codes, ['ALL10', 'GOLD10']);
});

test('customer is upgraded automatically after more delivered orders', opts, async () => {
    await FoodOrder.collection.insertMany(
        Array.from({ length: 8 }, (_, i) => ({ userId: U.bronze._id, orderStatus: 'delivered', orderId: `UP-${i}`, createdAt: new Date() }))
    ); // 2 + 8 = 10 -> Gold
    assert.deepEqual(await codesFor(U.bronze._id), { tier: 'gold', codes: ['ALL10', 'GOLD10'] });
    const r = await engine.resolveCouponForOrder({
        userId: String(U.bronze._id), restaurantId: 'r1', zoneId: 'z1', items, subtotal: 200, deliveryFee: 30, code: 'BRONZE10'
    });
    assert.match(r.couponError || '', /only for Bronze/i);
});
