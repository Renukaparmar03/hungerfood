/**
 * Rider releases an accepted order before pickup: the order waits until the food is ready, then goes
 * to every nearby rider again. Runs against an IN-MEMORY MongoDB replica set (mongodb-memory-server).
 * Timers are mocked so queued dispatch / fallback jobs (setTimeout fallback without Redis) never fire.
 */
import test, { before, after, mock } from 'node:test';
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
    skipReason = 'mongodb-memory-server is not installed - run: npm i -D mongodb-memory-server';
}
const opts = { skip: skipReason || false };

const oid = () => new mongoose.Types.ObjectId();
let orderService, dispatchService, FoodOrder;
const ids = {};

const REST = { lat: 22.7196, lng: 75.8577 };
const CUST = { lat: 22.7396, lng: 75.8577 };

before(async () => {
    if (!replSet) return;
    await mongoose.connect(replSet.getUri(), { dbName: 'rider_release_test' });
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    orderService = await import('../src/modules/food/orders/services/order.service.js');
    dispatchService = await import('../src/modules/food/orders/services/order-dispatch.service.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    const { FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js');
    const { FoodDeliveryCommissionRule } = await import('../src/modules/food/admin/models/deliveryCommissionRule.model.js');
    await import('../src/modules/food/restaurant/models/restaurant.model.js');
    await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    await import('../src/core/users/user.model.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    await FoodFeeSettings.create({
        deliveryFee: 30,
        deliveryFeeRanges: [{ min: 0, max: 5, fee: 25 }],
        platformFee: 5,
        packagingFee: 10,
        gstRate: 5,
        globalRestaurantCommission: 10,
        applyGlobalTaxes: false,
        isActive: true,
    });
    await FoodDeliveryCommissionRule.collection.insertOne({
        name: 'base', minDistance: 0, maxDistance: null, basePayout: 20, commissionPerKm: 5, status: true,
    });

    ids.zone = oid();
    ids.restaurant = oid();
    ids.user = oid();
    ids.rider = oid();
    ids.rider2 = oid();
    await mongoose.model('FoodRestaurant').collection.insertOne({
        _id: ids.restaurant, restaurantName: 'Test Kitchen', status: 'approved', isAcceptingOrders: true,
        zoneId: ids.zone, location: { type: 'Point', coordinates: [REST.lng, REST.lat] },
    });
    await mongoose.model('FoodDeliveryPartner').collection.insertMany([
        {
            _id: ids.rider, name: 'Rider One', phone: '9000000001', status: 'approved', availabilityStatus: 'online',
            zoneId: ids.zone, lastLat: REST.lat, lastLng: REST.lng,
        },
        {
            _id: ids.rider2, name: 'Rider Two', phone: '9000000003', status: 'approved', availabilityStatus: 'online',
            zoneId: ids.zone, lastLat: REST.lat, lastLng: REST.lng,
        },
    ]);
    await mongoose.model('FoodUser').collection.insertOne({
        _id: ids.user, name: 'Customer', phone: '9000000002', role: 'USER', codEnabled: true, isActive: true,
    });

    // Queued jobs fall back to setTimeout without Redis; keep them from firing or holding the process.
    mock.timers.enable({ apis: ['setTimeout'] });
});

after(async () => {
    if (!replSet) return;
    mock.timers.reset();
    await mongoose.disconnect();
    await replSet.stop();
});

const items = [{ itemId: 'i1', name: 'Paneer Tikka', price: 200, quantity: 1 }];
const address = {
    fullName: 'Customer', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [CUST.lng, CUST.lat] },
};

/** A home-delivery order the restaurant is cooking and Rider One has accepted. */
async function acceptedOrder({ orderStatus = 'preparing', reachedPickup = false } = {}) {
    const { pricing } = await orderService.calculateOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, deliveryAddress: address,
    });
    const { order } = await orderService.createOrder(String(ids.user), {
        restaurantId: String(ids.restaurant), items, address, paymentMethod: 'cash', pricing,
    });
    const orderId = order._id || order.id;
    const now = new Date();
    await FoodOrder.updateOne({ _id: orderId }, {
        $set: {
            orderStatus,
            prepStartedAt: now,
            prepReadyBy: new Date(now.getTime() + 20 * 60 * 1000),
            'dispatch.status': 'accepted',
            'dispatch.deliveryPartnerId': ids.rider,
            'dispatch.assignedAt': now,
            'dispatch.acceptedAt': now,
            'dispatch.offeredTo': [{ partnerId: ids.rider, action: 'offered', at: now }],
            ...(reachedPickup
                ? { 'deliveryState.currentPhase': 'at_pickup', 'deliveryState.status': 'reached_pickup', pickupOtp: '1234' }
                : {}),
        },
        $unset: { 'dispatch.dispatchingAt': '' },
    });
    return String(orderId);
}

test('release while cooking: rider is removed and the order waits for the food', opts, async () => {
    const orderId = await acceptedOrder({ reachedPickup: true });
    const result = await orderService.releaseOrderDelivery(orderId, String(ids.rider), 'Food is taking too long');
    assert.deepEqual(result, { orderId, released: true, waitingForReady: true });

    const o = await FoodOrder.findById(orderId).select('+pickupOtp').lean();
    assert.equal(o.orderStatus, 'preparing');
    assert.equal(o.dispatch.status, 'unassigned');
    assert.equal(o.dispatch.deliveryPartnerId, null);
    assert.equal(o.dispatch.acceptedAt, undefined);
    assert.equal(o.dispatch.waitingForReady, true);
    assert.equal(o.dispatch.offeredTo.length, 0);
    assert.equal(o.dispatch.releases.length, 1);
    assert.equal(String(o.dispatch.releases[0].partnerId), String(ids.rider));
    assert.equal(o.dispatch.releases[0].reason, 'Food is taking too long');
    assert.equal(o.dispatch.releases[0].reachedPickup, true);
    assert.equal(o.deliveryState.currentPhase, 'en_route_to_pickup');
    assert.equal(o.pickupOtp, '');
    assert.equal(o.statusHistory.at(-1).to, 'released');

    // Nothing re-dispatches it before the food is ready.
    assert.equal(await dispatchService.tryAutoAssign(orderId, { attempt: 1 }), null);
    const still = await FoodOrder.findById(orderId).lean();
    assert.equal(still.dispatch.offeredTo.length, 0);
});

test('restaurant marks ready: the released order goes to every nearby rider, including the one who left', opts, async () => {
    const orderId = await acceptedOrder();
    await orderService.releaseOrderDelivery(orderId, String(ids.rider), 'I got another order');

    await orderService.updateOrderStatusRestaurant(orderId, String(ids.restaurant), 'ready_for_pickup');

    const o = await FoodOrder.findById(orderId).lean();
    assert.equal(o.orderStatus, 'ready_for_pickup');
    assert.equal(o.dispatch.waitingForReady, false);
    const offered = o.dispatch.offeredTo.filter((e) => e.action === 'offered').map((e) => String(e.partnerId)).sort();
    assert.deepEqual(offered, [String(ids.rider), String(ids.rider2)].sort());

    // A second ready signal (e.g. the fallback job) does nothing.
    assert.equal(await dispatchService.processReleaseReadyFallback(orderId), null);
});

test('release when the food is already ready: re-dispatched right away', opts, async () => {
    const orderId = await acceptedOrder({ orderStatus: 'ready_for_pickup' });
    const result = await orderService.releaseOrderDelivery(orderId, String(ids.rider), 'Vehicle or personal problem');
    assert.equal(result.waitingForReady, false);

    const o = await FoodOrder.findById(orderId).lean();
    assert.equal(o.dispatch.waitingForReady, false);
    assert.ok(o.dispatch.offeredTo.some((e) => e.action === 'offered'), 'offered to riders again');
});

test('fallback: restaurant never marks ready, the job re-dispatches anyway', opts, async () => {
    const orderId = await acceptedOrder();
    await orderService.releaseOrderDelivery(orderId, String(ids.rider), 'Food is taking too long');

    const dispatched = await dispatchService.processReleaseReadyFallback(orderId);
    assert.ok(dispatched, 'fallback dispatched the order');
    const o = await FoodOrder.findById(orderId).lean();
    assert.equal(o.orderStatus, 'preparing');
    assert.equal(o.dispatch.waitingForReady, false);
    assert.ok(o.dispatch.offeredTo.some((e) => e.action === 'offered'));
});

test('fallback does nothing for a released order that was cancelled', opts, async () => {
    const orderId = await acceptedOrder();
    await orderService.releaseOrderDelivery(orderId, String(ids.rider), 'Food is taking too long');
    await FoodOrder.updateOne({ _id: orderId }, { $set: { orderStatus: 'cancelled_by_user' } });

    assert.equal(await dispatchService.processReleaseReadyFallback(orderId), null);
    const o = await FoodOrder.findById(orderId).lean();
    assert.equal(o.dispatch.offeredTo.length, 0);
});

test('release is refused without a reason, for another rider, and after pickup', opts, async () => {
    const orderId = await acceptedOrder();
    await assert.rejects(
        orderService.releaseOrderDelivery(orderId, String(ids.rider), '   '),
        /tell us why/i,
    );
    await assert.rejects(
        orderService.releaseOrderDelivery(orderId, String(ids.rider2), 'Food is taking too long'),
        /Not your order/,
    );

    await FoodOrder.updateOne({ _id: orderId }, { $set: { orderStatus: 'picked_up' } });
    await assert.rejects(
        orderService.releaseOrderDelivery(orderId, String(ids.rider), 'Food is taking too long'),
        /before it is picked up/,
    );
    const o = await FoodOrder.findById(orderId).lean();
    assert.equal(o.dispatch.status, 'accepted');
    assert.equal(String(o.dispatch.deliveryPartnerId), String(ids.rider));
});

test('admin manual assign clears the wait', opts, async () => {
    const orderId = await acceptedOrder();
    await orderService.releaseOrderDelivery(orderId, String(ids.rider), 'Food is taking too long');
    await orderService.assignDeliveryPartnerAdmin(orderId, String(ids.rider2), String(oid()));

    const o = await FoodOrder.findById(orderId).lean();
    assert.equal(o.dispatch.status, 'accepted');
    assert.equal(String(o.dispatch.deliveryPartnerId), String(ids.rider2));
    assert.equal(o.dispatch.waitingForReady, false);
});
