/**
 * Area-based surge charge: circle + zone check, highest-wins, server-side recompute,
 * no GST, and platform-only earnings. Runs on an IN-MEMORY MongoDB replica set.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.GOOGLE_MAPS_API_KEY = '';
process.env.VITE_GOOGLE_MAPS_API_KEY = '';

let replSet = null;
let skipReason = '';
try {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch {
    skipReason = 'mongodb-memory-server is not installed';
}
const opts = { skip: skipReason || false };

const oid = () => new mongoose.Types.ObjectId();
const round2 = (n) => Math.round(n * 100) / 100;

let orderService, adminService, earnings, surge, FoodOrder, FoodFeeSettings, FoodZone;
const ids = {};

const REST = { lat: 22.7196, lng: 75.8577 };
// Customer pin ~2.2 km north of the restaurant.
const CUST = { lat: 22.7396, lng: 75.8577 };
// ~3 km east of the customer pin: outside a 1 km circle around CUST.
const FAR = { lat: 22.7396, lng: 75.8577 + 0.03 };

// Indore-ish zone: a box around everything above.
const ZONE_BOX = [
    { latitude: 22.60, longitude: 75.70 }, { latitude: 22.60, longitude: 76.00 },
    { latitude: 22.90, longitude: 76.00 }, { latitude: 22.90, longitude: 75.70 },
];
// A different zone that is nowhere near the customer.
const OTHER_ZONE_BOX = [
    { latitude: 10.0, longitude: 70.0 }, { latitude: 10.0, longitude: 71.0 },
    { latitude: 11.0, longitude: 71.0 }, { latitude: 11.0, longitude: 70.0 },
];

before(async () => {
    if (!replSet) return;
    await mongoose.connect(replSet.getUri(), { dbName: 'surge_test' });

    orderService = await import('../src/modules/food/orders/services/order.service.js');
    adminService = await import('../src/modules/food/admin/services/admin.service.js');
    earnings = await import('../src/modules/food/orders/services/orderEarnings.js');
    surge = await import('../src/modules/food/admin/services/surgeCharge.service.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js'));
    ({ FoodZone } = await import('../src/modules/food/admin/models/zone.model.js'));
    const { FoodDeliveryCommissionRule } = await import('../src/modules/food/admin/models/deliveryCommissionRule.model.js');
    await import('../src/modules/food/restaurant/models/restaurant.model.js');
    await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    await import('../src/core/users/user.model.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    const zone = await FoodZone.create({ name: 'Indore', country: 'India', coordinates: ZONE_BOX });
    const otherZone = await FoodZone.create({ name: 'Elsewhere', country: 'India', coordinates: OTHER_ZONE_BOX });
    ids.zone = zone._id;
    ids.otherZone = otherZone._id;

    await FoodFeeSettings.create({
        deliveryFee: 30,
        deliveryFeeRanges: [{ min: 0, max: 5, fee: 25 }, { min: 5, max: 10, fee: 40 }],
        platformFee: 5, packagingFee: 10, gstRate: 5,
        gstOnDeliveryFee: 0, gstOnPlatformFee: 0, gstOnPackagingFee: 0,
        globalRestaurantCommission: 10, applyGlobalTaxes: false, isActive: true,
    });
    await FoodDeliveryCommissionRule.collection.insertOne({
        name: 'base', minDistance: 0, maxDistance: null, basePayout: 20, commissionPerKm: 5, status: true,
    });

    ids.restaurant = oid();
    ids.user = oid();
    await mongoose.model('FoodRestaurant').collection.insertOne({
        _id: ids.restaurant, restaurantName: 'Test Kitchen', status: 'approved', isAcceptingOrders: true,
        zoneId: ids.zone, location: { type: 'Point', coordinates: [REST.lng, REST.lat] },
    });
    await mongoose.model('FoodDeliveryPartner').collection.insertOne({
        _id: oid(), name: 'Rider', phone: '9000000001', status: 'approved', availabilityStatus: 'online',
        zoneId: ids.zone, lastLat: REST.lat, lastLng: REST.lng,
    });
    await mongoose.model('FoodUser').collection.insertOne({
        _id: ids.user, name: 'Customer', phone: '9000000002', role: 'USER', codEnabled: true, isActive: true,
    });
});

after(async () => {
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
});

const items = [{ itemId: 'i1', name: 'Paneer Tikka', price: 200, quantity: 1 }];
const addressAt = (p) => ({
    fullName: 'Customer', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [p.lng, p.lat] },
});
const setAreas = (areas) => FoodFeeSettings.updateOne({ isActive: true }, { $set: { surgeAreas: areas } });
const area = (over = {}) => ({
    name: 'Vijay Nagar', zoneId: ids.zone, center: { latitude: CUST.lat, longitude: CUST.lng },
    radiusKm: 1, amount: 30, message: '', isActive: true, ...over,
});
async function price(point) {
    const { pricing } = await orderService.calculateOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, deliveryAddress: addressAt(point),
    });
    return pricing;
}

test('validation: bad surge areas are rejected', opts, () => {
    const good = { name: 'A', zoneId: String(oid()), center: { latitude: 22.7, longitude: 75.8 }, radiusKm: 1, amount: 20 };
    assert.equal(surge.normalizeSurgeAreasInput([good]).length, 1);
    assert.throws(() => surge.normalizeSurgeAreasInput([{ ...good, name: '' }]), /name is required/);
    assert.throws(() => surge.normalizeSurgeAreasInput([{ ...good, zoneId: '' }]), /select a zone/);
    assert.throws(() => surge.normalizeSurgeAreasInput([{ ...good, center: {} }]), /centre point/);
    assert.throws(() => surge.normalizeSurgeAreasInput([{ ...good, radiusKm: 0 }]), /radius/);
    assert.throws(() => surge.normalizeSurgeAreasInput([{ ...good, radiusKm: 500 }]), /radius/);
    assert.throws(() => surge.normalizeSurgeAreasInput([{ ...good, amount: 0 }]), /amount/);
});

test('no surge areas -> no surge, price unchanged', opts, async () => {
    const p = await price(CUST);
    assert.equal(p.surgeCharge, 0);
    assert.equal(p.total, 200 + 10 + 5 + 25 + 10); // subtotal + packaging + platform + delivery + 5% gst
});

test('inside the circle and the zone: surge applies, with no GST on it', opts, async () => {
    await setAreas([area({ message: 'High demand charge' })]);
    const p = await price(CUST);
    assert.equal(p.surgeCharge, 30);
    assert.equal(p.surgeLabel, 'High demand charge');
    assert.equal(p.tax, 10); // tax unchanged: 5% of 200 only
    assert.equal(p.total, 200 + 10 + 5 + 25 + 10 + 30);
});

test('blank message falls back to "Surge charges"', opts, async () => {
    await setAreas([area()]);
    assert.equal((await price(CUST)).surgeLabel, 'Surge charges');
});

test('outside the circle: no surge', opts, async () => {
    await setAreas([area()]);
    const p = await price(FAR);
    assert.equal(p.surgeCharge, 0);
    assert.equal(p.surgeLabel, '');
});

test('inside the circle but outside its zone: no surge', opts, async () => {
    await setAreas([area({ zoneId: ids.otherZone, radiusKm: 5000 })]);
    assert.equal((await price(CUST)).surgeCharge, 0);
});

test('inactive area, and an area with a missing zone, never apply', opts, async () => {
    await setAreas([area({ isActive: false })]);
    assert.equal((await price(CUST)).surgeCharge, 0);
    await setAreas([area({ zoneId: oid() })]);
    assert.equal((await price(CUST)).surgeCharge, 0);
});

test('overlapping areas: only the highest amount applies, never the sum', opts, async () => {
    await setAreas([
        area({ name: 'Small', amount: 30 }),
        area({ name: 'Big', amount: 80, radiusKm: 3 }),
        area({ name: 'Mid', amount: 50, radiusKm: 2 }),
    ]);
    const p = await price(CUST);
    assert.equal(p.surgeCharge, 80);
});

test('address with no location: no surge', opts, async () => {
    await setAreas([area()]);
    const { pricing } = await orderService.calculateOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, deliveryAddress: { location: null },
    });
    assert.equal(pricing.surgeCharge, 0);
});

async function place(pricing, address, paymentMethod = 'cash') {
    const { order } = await orderService.createOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, address, paymentMethod, pricing,
    });
    return FoodOrder.findById(order._id || order.id).lean();
}

test('order stores the surge and the total includes it', opts, async () => {
    await setAreas([area({ amount: 40 })]);
    const p = await price(CUST);
    const order = await place(p, addressAt(CUST));
    assert.equal(order.pricing.surgeCharge, 40);
    assert.equal(order.pricing.surgeLabel, 'Surge charges');
    assert.equal(order.pricing.total, p.total);
    assert.equal(order.payment.amountDue, p.total);
});

test('a tampered client surge is ignored: the server value wins', opts, async () => {
    await setAreas([area({ amount: 40 })]);
    const real = await price(CUST);
    // Client claims no surge and a lower total.
    const noSurge = { ...real, surgeCharge: 0, total: real.total - 40 };
    const a = await place(noSurge, addressAt(CUST));
    assert.equal(a.pricing.surgeCharge, 40);
    assert.equal(a.pricing.total, real.total);

    // Client claims a huge surge it is not entitled to.
    const inflated = { ...real, surgeCharge: 500, total: real.total + 460 };
    const b = await place(inflated, addressAt(CUST));
    assert.equal(b.pricing.surgeCharge, 40);
    assert.equal(b.pricing.total, real.total);

    // Customer outside the area gets no surge even if the client sends one.
    const farReal = await price(FAR);
    const c = await place({ ...farReal, surgeCharge: 40, total: farReal.total + 40 }, addressAt(FAR));
    assert.equal(c.pricing.surgeCharge, 0);
    assert.equal(c.pricing.total, farReal.total);
});

test('surge is platform money: earnings split still adds up to what the customer paid', opts, async () => {
    const withSurge = { pricing: { subtotal: 300, packagingFee: 10, deliveryFee: 25, platformFee: 5, surgeCharge: 40, tax: 15, discount: 0, total: 395, restaurantCommission: 30 }, riderEarning: 31 };
    const without = { pricing: { ...withSurge.pricing, surgeCharge: 0, total: 355 }, riderEarning: 31 };
    const a = earnings.splitOrderEarnings(withSurge);
    const b = earnings.splitOrderEarnings(without);
    assert.equal(round2(a.platformEarning - b.platformEarning), 40);
    assert.equal(a.restaurantShare, b.restaurantShare);
    assert.equal(a.riderShare, b.riderShare);
    const sum = round2(a.restaurantShare + a.riderShare + a.adminEarning + a.taxes.total + a.paymentGatewayFee);
    assert.equal(sum, 395);
});

test('admin transaction report stays balanced with surge orders', opts, async () => {
    await FoodOrder.updateMany({}, { $set: { orderStatus: 'delivered' } });
    const delivered = await FoodOrder.find({ orderStatus: 'delivered' }).lean();
    assert.ok(delivered.some((o) => o.pricing.surgeCharge > 0));
    const { transactions } = await adminService.getTransactionReport({});
    for (const row of transactions) {
        const e = row.earnings;
        const sum = round2(e.restaurantShare + e.riderShare + e.adminEarning + e.taxes.total + e.paymentGatewayFee);
        assert.equal(sum, round2(row.orderAmount), `split of ${row.orderId} adds up`);
    }
});
