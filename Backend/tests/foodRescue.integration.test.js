/**
 * Food Rescue end to end: customer cancels after pickup -> fee kept, rest refunded,
 * restaurant + rider paid once -> food offered to nearby users -> sold and delivered by the
 * same rider, or sent to the hub -> sold from the hub. Runs on an IN-MEMORY MongoDB replica set.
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
    skipReason = 'mongodb-memory-server is not installed - run: npm i -D mongodb-memory-server';
}
const opts = { skip: skipReason || false };

const oid = () => new mongoose.Types.ObjectId();
const round2 = (n) => Math.round(n * 100) / 100;

let orderService, rescueService, settingsService, financeService, walletService, deliveryService, reconciliation, helpers;
let FoodOrder, FoodTransaction, FoodRescue, DeliveryBonusTransaction, FoodRestaurantAdjustment;
let getRiderBalances, getRestaurantBalances;
const ids = {};

// Restaurant / rider at REST. Buyers ~1-2 km away, FAR user ~50 km away, hub ~2 km away.
const REST = { lat: 22.7196, lng: 75.8577 };
const NEAR_B = { lat: 22.7286, lng: 75.8577 };
const NEAR_C = { lat: 22.7096, lng: 75.8677 };
const FAR = { lat: 23.1796, lng: 75.8577 };
const HUB = { lat: 22.7300, lng: 75.8700 };
// Where the original customers live (~2 km from the restaurant, so the rider earns something)
const CUSTOMER = { lat: 22.7376, lng: 75.8577 };

const addressAt = (p, name = 'Buyer') => ({
    fullName: name, phone: '9000000099', street: 'Some Street', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [p.lng, p.lat] },
});
const items = [
    { itemId: 'i1', name: 'Paneer Biryani', price: 200, quantity: 1 },
    { itemId: 'i2', name: 'Coke', price: 50, quantity: 2 },
];

async function expectCode(promise, code) {
    await assert.rejects(promise, (err) => {
        assert.equal(err.code, code, `expected ${code}, got ${err.code}: ${err.message}`);
        return true;
    });
}

before(async () => {
    if (!replSet) return;
    // Background jobs run in-process in tests and call connectDB(): keep them on the in-memory DB
    const { config } = await import('../src/config/env.js');
    config.mongodbUri = replSet.getUri();
    await mongoose.connect(replSet.getUri(), { dbName: 'food_rescue_test' });
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    orderService = await import('../src/modules/food/orders/services/order.service.js');
    deliveryService = await import('../src/modules/food/orders/services/order-delivery.service.js');
    financeService = await import('../src/modules/food/orders/services/finance.service.js');
    helpers = await import('../src/modules/food/orders/services/order.helpers.js');
    rescueService = await import('../src/modules/food/rescue/services/rescue.service.js');
    settingsService = await import('../src/modules/food/rescue/services/rescueSettings.service.js');
    walletService = await import('../src/modules/food/user/services/userWallet.service.js');
    reconciliation = await import('../src/core/payments/reconciliation.service.js');
    ({ getRiderBalances, getRestaurantBalances } = await import('../src/core/payments/payoutBalances.service.js'));
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodTransaction } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
    ({ FoodRescue } = await import('../src/modules/food/rescue/models/rescue.model.js'));
    ({ DeliveryBonusTransaction } = await import('../src/modules/food/admin/models/deliveryBonusTransaction.model.js'));
    ({ FoodRestaurantAdjustment } = await import('../src/modules/food/restaurant/models/foodRestaurantAdjustment.model.js'));
    const { FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js');
    const { FoodDeliveryCommissionRule } = await import('../src/modules/food/admin/models/deliveryCommissionRule.model.js');
    await import('../src/modules/food/restaurant/models/restaurant.model.js');
    await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    await import('../src/core/users/user.model.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    await FoodFeeSettings.create({
        deliveryFee: 30, deliveryFeeRanges: [{ min: 0, max: 5, fee: 25 }], freeDeliveryUpTo: 1000,
        platformFee: 5, packagingFee: 10, gstRate: 5, globalRestaurantCommission: 10, applyGlobalTaxes: false, isActive: true,
    });
    await FoodDeliveryCommissionRule.collection.insertOne({
        name: 'base', minDistance: 0, maxDistance: null, basePayout: 20, commissionPerKm: 5, status: true,
    });

    ids.zone = oid();
    ids.restaurant = oid();
    ids.rider = oid();
    ids.rider2 = oid();
    ids.a = oid(); // cancels
    ids.b = oid(); // near buyer
    ids.c = oid(); // near buyer
    ids.d = oid(); // far away
    ids.admin = oid();
    await mongoose.model('FoodRestaurant').collection.insertOne({
        _id: ids.restaurant, restaurantName: 'Test Kitchen', status: 'approved', isAcceptingOrders: true,
        zoneId: ids.zone, location: { type: 'Point', coordinates: [REST.lng, REST.lat] },
    });
    for (const [id, phone] of [[ids.rider, '9000000001'], [ids.rider2, '9000000003']]) {
        await mongoose.model('FoodDeliveryPartner').collection.insertOne({
            _id: id, name: 'Rider', phone, status: 'approved', availabilityStatus: 'online',
            zoneId: ids.zone, lastLat: REST.lat, lastLng: REST.lng,
        });
    }
    const users = [[ids.a, REST, '9100000001'], [ids.b, NEAR_B, '9100000002'], [ids.c, NEAR_C, '9100000003'], [ids.d, FAR, '9100000004']];
    for (const [id, p, phone] of users) {
        await mongoose.model('FoodUser').collection.insertOne({
            _id: id, name: `User ${phone}`, phone, role: 'USER', codEnabled: true, isActive: true,
            lastKnownLocation: { type: 'Point', coordinates: [p.lng, p.lat] },
        });
        await walletService.topupUserWalletByAdmin(id, 5000, ids.admin);
    }

    await settingsService.updateRescueSettings({
        enabled: true,
        cancellationFeeType: 'percent',
        cancellationFeeValue: 40,
        minCancellationFee: 0,
        maxCancellationsPerUserPerDay: 0,
        riderCancelPayPercent: 100,
        hubDropPay: 20,
        payRestaurantOnCancel: true,
        rescueDiscountPercent: 50,
        rescueDeliveryFee: 30,
        offerRadiusTiersKm: [3, 5],
        offerWindowMinutes: 6,
        paymentWindowMinutes: 3,
        foodShelfLifeMinutes: 180,
        hub: { name: 'Central Hub', address: 'Hub Road', phone: '9999999999', lat: HUB.lat, lng: HUB.lng },
        hubDeliveryRadiusKm: 15,
    });
});

after(async () => {
    if (!replSet) return;
    await mongoose.disconnect();
    await replSet.stop();
});

/** Places an order for `userId` and moves it to picked_up with `ids.rider`. */
async function pickedUpOrder(userId, paymentMethod = 'wallet') {
    const { pricing } = await orderService.calculateOrder(String(userId), {
        restaurantId: String(ids.restaurant), items, deliveryAddress: addressAt(CUSTOMER, 'Customer'),
    });
    const { order } = await orderService.createOrder(String(userId), {
        restaurantId: String(ids.restaurant), items, address: addressAt(CUSTOMER, 'Customer'), paymentMethod, pricing,
    });
    const now = new Date();
    await FoodOrder.updateOne({ _id: order._id }, {
        $set: {
            orderStatus: 'picked_up',
            'dispatch.status': 'accepted',
            'dispatch.deliveryPartnerId': ids.rider,
            'dispatch.acceptedAt': now,
            'deliveryState.currentPhase': 'en_route_to_delivery',
            'deliveryState.status': 'picked_up',
            'deliveryState.pickedUpAt': now,
            lastRiderLocation: { type: 'Point', coordinates: [REST.lng, REST.lat] },
        },
    });
    return FoodOrder.findById(order._id).lean();
}

const walletBalance = async (userId) => (await walletService.getUserWallet(userId)).balance;

let first; // { order, rescue }

test('cancel after pickup: fee kept, rest refunded, restaurant + rider paid once, food offered nearby', opts, async () => {
    const order = await pickedUpOrder(ids.a);
    const tx = await FoodTransaction.findOne({ orderId: order._id }).lean();
    assert.equal(tx.status, 'captured');
    assert.ok(order.riderEarning > 0, 'rider earning for the original trip');
    const before = await walletBalance(ids.a);

    const quote = await rescueService.quoteCancelAfterPickup(String(order._id), String(ids.a));
    assert.equal(quote.allowed, true);
    assert.equal(quote.cancellationFee, round2(order.pricing.total * 0.4));
    assert.equal(round2(quote.cancellationFee + quote.refundAmount), order.pricing.total);

    // Fee changed between quote and confirm -> rejected
    await expectCode(
        rescueService.cancelOrderAfterPickup(String(order._id), String(ids.a), { expectedFee: quote.cancellationFee + 1 }),
        'FEE_CHANGED'
    );
    // Normal cancel path refuses picked-up orders
    await expectCode(orderService.cancelOrder(String(order._id), String(ids.a), 'x'), 'USE_CANCEL_AFTER_PICKUP');

    const result = await rescueService.cancelOrderAfterPickup(String(order._id), String(ids.a), {
        reason: 'Changed my mind', expectedFee: quote.cancellationFee,
    });
    assert.equal(result.cancellationFee, quote.cancellationFee);
    assert.equal(result.refund.amount, quote.refundAmount);
    assert.equal(result.refund.status, 'processed');

    const cancelled = await FoodOrder.findById(order._id).lean();
    assert.equal(cancelled.orderStatus, 'cancelled_by_user');
    assert.equal(cancelled.cancelAfterPickup.fee, quote.cancellationFee);
    assert.ok(cancelled.cancelAfterPickup.rescueId);
    assert.equal(round2((await walletBalance(ids.a)) - before), quote.refundAmount);

    const txAfter = await FoodTransaction.findOne({ orderId: order._id }).lean();
    assert.equal(txAfter.status, 'captured', 'fee is still held');
    assert.equal(txAfter.refundedPaise, Math.round(quote.refundAmount * 100));

    // A second cancel cannot happen
    await expectCode(rescueService.cancelOrderAfterPickup(String(order._id), String(ids.a), {}), 'ALREADY_CANCELLED');

    // The kept fee is never refunded by the generic cancellation / reconciliation paths
    const settle = await financeService.settleCancellation(order._id, { reason: 'test' });
    assert.equal(settle.action, 'fee_retained');
    assert.equal((await FoodTransaction.findOne({ orderId: order._id }).lean()).refundedPaise, txAfter.refundedPaise);
    const recon = await reconciliation.reconcileOrders({ minAgeMinutes: -5 });
    assert.equal(
        recon.issues.filter((i) => i.orderId === String(order._id) && i.type === 'captured_payment_on_cancelled_order').length,
        0
    );

    // Restaurant gets its full share, exactly once
    const adjustments = await FoodRestaurantAdjustment.find({ restaurantId: ids.restaurant }).lean();
    assert.equal(adjustments.length, 1);
    assert.equal(adjustments[0].amount, round2(tx.amounts.restaurantShare));
    assert.equal((await getRestaurantBalances(ids.restaurant)).adjustments, round2(tx.amounts.restaurantShare));

    // Rider keeps the pickup pay
    const rescue = await FoodRescue.findOne({ originalOrderId: order._id }).select('+offer.notifiedUserIds').lean();
    const bonus = await DeliveryBonusTransaction.findOne({ transactionId: `RSQ-PICKUP-${rescue._id}` }).lean();
    assert.equal(bonus.amount, order.riderEarning);
    assert.equal((await getRiderBalances(ids.rider)).totalBonus, order.riderEarning);

    // Offered to nearby users only (B and C within 3 km), never to the customer who cancelled
    assert.equal(rescue.status, 'offering');
    assert.equal(rescue.offer.tier, 1);
    const notified = rescue.offer.notifiedUserIds.map(String);
    assert.ok(notified.includes(String(ids.b)) && notified.includes(String(ids.c)));
    assert.ok(!notified.includes(String(ids.a)) && !notified.includes(String(ids.d)));
    assert.equal(rescue.price, Math.round((order.pricing.subtotal + order.pricing.packagingFee) * 0.5));
    assert.equal(rescue.deliveryFee, 30);

    // Rider holding the food gets no new order offers
    assert.ok((await rescueService.listRidersHoldingFood()).has(String(ids.rider)));
    const riderView = await rescueService.getRiderRescues(String(ids.rider));
    assert.equal(riderView.rescues.length, 1);
    assert.equal(riderView.rescues[0].status, 'offering');

    first = { order, rescue };
});

test('cash on delivery orders cannot be cancelled after pickup', opts, async () => {
    const order = await pickedUpOrder(ids.d, 'cash');
    const quote = await rescueService.quoteCancelAfterPickup(String(order._id), String(ids.d));
    assert.equal(quote.allowed, false);
    assert.equal(quote.code, 'COD_NOT_ALLOWED');
    await expectCode(rescueService.cancelOrderAfterPickup(String(order._id), String(ids.d), {}), 'COD_NOT_ALLOWED');
    // clean up so the rider is free again
    await FoodOrder.updateOne({ _id: order._id }, { $set: { orderStatus: 'delivered' } });
});

test('buying a live deal: one winner, same rider delivers, restaurant not paid twice', opts, async () => {
    const id = String(first.rescue._id);
    const deals = await rescueService.listDealsForUser(String(ids.b));
    assert.ok(deals.live.some((d) => d.id === id), 'B sees the deal');
    const dealsA = await rescueService.listDealsForUser(String(ids.a));
    assert.ok(!dealsA.live.some((d) => d.id === id), 'customer who cancelled does not see it');

    await expectCode(rescueService.claimRescue(id, String(ids.a), { address: addressAt(REST), paymentMethod: 'wallet' }), 'OWN_ORDER');
    await expectCode(rescueService.claimRescue(id, String(ids.d), { address: addressAt(FAR), paymentMethod: 'wallet' }), 'TOO_FAR');
    await assert.rejects(rescueService.claimRescue(id, String(ids.b), { address: addressAt(NEAR_B), paymentMethod: 'cash' }));

    const beforeB = await walletBalance(ids.b);
    const res = await rescueService.claimRescue(id, String(ids.b), { address: addressAt(NEAR_B, 'B'), paymentMethod: 'wallet' });
    const total = first.rescue.price + first.rescue.deliveryFee;
    assert.equal(round2(beforeB - (await walletBalance(ids.b))), total);

    // Second buyer loses
    await expectCode(rescueService.claimRescue(id, String(ids.c), { address: addressAt(NEAR_C), paymentMethod: 'wallet' }), 'RESCUE_TAKEN');

    const sale = await FoodOrder.findById(res.order._id).lean();
    assert.equal(sale.orderStatus, 'picked_up');
    assert.equal(String(sale.dispatch.deliveryPartnerId), String(ids.rider));
    assert.equal(sale.dispatch.status, 'accepted');
    assert.equal(sale.rescue.isRescue, true);
    assert.equal(sale.pricing.total, total);

    const saleTx = await FoodTransaction.findOne({ orderId: sale._id }).lean();
    assert.equal(saleTx.status, 'captured');
    assert.equal(saleTx.amounts.restaurantShare, 0, 'restaurant is not paid again');

    const rescue = await FoodRescue.findById(id).lean();
    assert.equal(rescue.status, 'assigned');
    assert.equal(String(rescue.saleOrderId), String(sale._id));
    assert.ok(!(await rescueService.listRidersHoldingFood()).has(String(ids.rider)));

    // Restaurant does not see the resale
    const restaurantOrders = await orderService.listOrdersRestaurant(String(ids.restaurant), { page: 1, limit: 100 });
    assert.ok(!restaurantOrders.orders.some((o) => String(o._id) === String(sale._id)));

    // Rescue orders cannot be cancelled by the buyer
    await assert.rejects(orderService.cancelOrder(String(sale._id), String(ids.b), 'x'));
    await expectCode(rescueService.quoteCancelAfterPickup(String(sale._id), String(ids.b)).then((q) => {
        const e = new Error(q.message); e.code = q.code; throw e;
    }), 'RESCUE_ORDER');

    // Delivery completes the rescue and pays the rider for the new drop
    const balanceBefore = await getRiderBalances(ids.rider);
    await deliveryService.completeDelivery(String(sale._id), String(ids.rider), { otp: 'SKIP' });
    assert.equal((await FoodRescue.findById(id).lean()).status, 'delivered');
    const balanceAfter = await getRiderBalances(ids.rider);
    assert.equal(round2(balanceAfter.totalEarned - balanceBefore.totalEarned), sale.riderEarning);
    // Restaurant balance still only has the one credit
    assert.equal((await getRestaurantBalances(ids.restaurant)).adjustments, round2(first.rescue.finance.restaurantCredit || (await FoodRescue.findById(id).lean()).finance.restaurantCredit));
});

let second;

test('no buyer: radius widens, then food goes to the hub, rider drops it, it sells from the hub', opts, async () => {
    const order = await pickedUpOrder(ids.c);
    await rescueService.cancelOrderAfterPickup(String(order._id), String(ids.c), {});
    let rescue = await FoodRescue.findOne({ originalOrderId: order._id });
    assert.equal(rescue.offer.tier, 1);

    // Tier 1 ran out -> tier 2
    await FoodRescue.updateOne({ _id: rescue._id }, { $set: { 'offer.tierEndsAt': new Date(Date.now() - 1000) } });
    await rescueService.sweepRescues();
    rescue = await FoodRescue.findById(rescue._id);
    assert.equal(rescue.status, 'offering');
    assert.equal(rescue.offer.tier, 2);

    // Whole window over -> hub
    await FoodRescue.updateOne({ _id: rescue._id }, { $set: { 'offer.tierEndsAt': new Date(Date.now() - 1000), 'offer.endsAt': new Date(Date.now() - 1000) } });
    await rescueService.sweepRescues();
    rescue = await FoodRescue.findById(rescue._id);
    assert.equal(rescue.status, 'to_hub');
    assert.equal(rescue.hub.name, 'Central Hub');

    const riderView = await rescueService.getRiderRescues(String(ids.rider));
    assert.equal(riderView.rescues[0].status, 'to_hub');
    assert.equal(riderView.rescues[0].hub.lat, HUB.lat);

    await assert.rejects(rescueService.confirmHubDrop(String(rescue._id), String(ids.rider2), { photoUrl: 'x.jpg' }));
    await assert.rejects(rescueService.confirmHubDrop(String(rescue._id), String(ids.rider), {}));
    await rescueService.confirmHubDrop(String(rescue._id), String(ids.rider), { photoUrl: 'https://img/hub.jpg' });
    rescue = await FoodRescue.findById(rescue._id).lean();
    assert.equal(rescue.status, 'at_hub');
    assert.equal(rescue.finance.riderHubPay, 20);
    assert.ok(await DeliveryBonusTransaction.exists({ transactionId: `RSQ-HUB-${rescue._id}` }));
    // dropping twice is refused and pays nothing extra
    await expectCode(rescueService.confirmHubDrop(String(rescue._id), String(ids.rider), { photoUrl: 'y.jpg' }), 'STATE_CHANGED');

    // Hub stock is listed as Refresh Food and can be bought
    const deals = await rescueService.listDealsForUser(String(ids.b));
    assert.ok(deals.hub.some((d) => d.id === String(rescue._id)));

    // A cancelled a picked-up order today -> sees no deals at all for 24 hours (not even C's food)
    const withNotified = await FoodRescue.findById(rescue._id).select('+offer.notifiedUserIds').lean();
    const notifiedNow = withNotified.offer.notifiedUserIds.map(String);
    assert.ok(notifiedNow.includes(String(ids.b)) && !notifiedNow.includes(String(ids.a)), 'A is not notified');
    const dealsA = await rescueService.listDealsForUser(String(ids.a));
    assert.equal(dealsA.live.length + dealsA.hub.length, 0);
    assert.ok(new Date(dealsA.blockedUntil).getTime() > Date.now());
    await assert.rejects(rescueService.getDealForUser(String(rescue._id), String(ids.a)));
    await expectCode(
        rescueService.claimRescue(String(rescue._id), String(ids.a), { address: addressAt(NEAR_B, 'A'), paymentMethod: 'wallet' }),
        'RECENT_CANCEL'
    );

    const res = await rescueService.claimRescue(String(rescue._id), String(ids.b), { address: addressAt(NEAR_B, 'B'), paymentMethod: 'wallet' });
    const sale = await FoodOrder.findById(res.order._id).populate('restaurantId').lean();
    assert.equal(sale.orderStatus, 'ready_for_pickup');
    assert.equal(sale.rescue.source, 'hub');
    assert.equal(sale.rescue.pickup.lat, HUB.lat);

    // Riders are sent to the hub, not to the restaurant
    const payload = helpers.buildDeliverySocketPayload(sale, sale.restaurantId);
    assert.equal(payload.restaurantLat, HUB.lat);
    assert.equal(payload.restaurantLng, HUB.lng);
    assert.match(payload.restaurantName, /Central Hub/);
    assert.equal(payload.isRescue, true);

    assert.equal((await FoodRescue.findById(rescue._id).lean()).status, 'hub_assigned');
    second = { rescue };
});

test('daily limit on post-pickup cancellations', opts, async () => {
    await settingsService.updateRescueSettings({ maxCancellationsPerUserPerDay: 1 });
    const order = await pickedUpOrder(ids.c); // C already cancelled one today
    const quote = await rescueService.quoteCancelAfterPickup(String(order._id), String(ids.c));
    assert.equal(quote.allowed, false);
    assert.equal(quote.code, 'DAILY_LIMIT');
    await FoodOrder.updateOne({ _id: order._id }, { $set: { orderStatus: 'delivered' } });
    await settingsService.updateRescueSettings({ maxCancellationsPerUserPerDay: 0 });
});

test('unpaid reservation lapses and the deal goes back on sale', opts, async () => {
    const order = await pickedUpOrder(ids.a);
    await rescueService.cancelOrderAfterPickup(String(order._id), String(ids.a), {});
    const rescue = await FoodRescue.findOne({ originalOrderId: order._id });
    const pendingId = oid();
    await FoodOrder.collection.insertOne({
        _id: pendingId, userId: ids.b, restaurantId: ids.restaurant, orderStatus: 'created',
        items, payment: { method: 'razorpay', status: 'created' },
        rescue: { isRescue: true, rescueId: rescue._id, source: 'rider' },
        statusHistory: [], createdAt: new Date(), updatedAt: new Date(),
    });
    await FoodRescue.updateOne({ _id: rescue._id }, {
        $set: { status: 'claimed', claim: { userId: ids.b, orderId: pendingId, claimedAt: new Date(), expiresAt: new Date(Date.now() - 1000), returnTo: 'offering' } },
    });
    // B cannot start a second deal while this reservation is open
    await rescueService.sweepRescues();
    const after = await FoodRescue.findById(rescue._id).lean();
    assert.equal(after.status, 'offering');
    assert.equal(after.lapsedClaims, 1);
    assert.equal(after.claim.userId, null);
    assert.equal((await FoodOrder.findById(pendingId).lean()).orderStatus, 'cancelled_by_user');
});

test('admin: send to hub, receive, change price, expire, donate; stats add up', opts, async () => {
    const rescue = await FoodRescue.findOne({ status: 'offering' }).sort({ createdAt: -1 });
    const admin = String(ids.admin);
    let r = await rescueService.adminRescueAction(String(rescue._id), admin, { action: 'send_to_hub' });
    assert.equal(r.status, 'to_hub');
    r = await rescueService.adminRescueAction(String(rescue._id), admin, { action: 'mark_at_hub', note: 'received' });
    assert.equal(r.status, 'at_hub');
    assert.equal(r.finance.riderHubPaid, true);
    r = await rescueService.adminRescueAction(String(rescue._id), admin, { action: 'update_price', price: 99 });
    assert.equal(r.price, 99);
    await expectCode(rescueService.adminRescueAction(String(rescue._id), admin, { action: 'update_price', price: 0 }), 'INVALID_ACTION');

    await FoodRescue.updateOne({ _id: rescue._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    await rescueService.sweepRescues();
    assert.equal((await FoodRescue.findById(rescue._id).lean()).status, 'expired');
    r = await rescueService.adminRescueAction(String(rescue._id), admin, { action: 'donate', note: 'NGO' });
    assert.equal(r.status, 'donated');
    await expectCode(rescueService.adminRescueAction(String(rescue._id), admin, { action: 'discard' }), 'INVALID_ACTION');

    // sold food cannot be disposed of while its sale is active
    await expectCode(rescueService.adminRescueAction(String(second.rescue._id), admin, { action: 'discard' }), 'INVALID_ACTION');

    const stats = await rescueService.getRescueStatsAdmin();
    assert.equal(stats.allTime.count, await FoodRescue.countDocuments());
    assert.ok(stats.allTime.fees > 0);
    const list = await rescueService.listRescuesAdmin({ status: 'closed' });
    assert.ok(list.data.some((x) => String(x._id) === String(rescue._id)));
});

test('high sale: users get an inbox notification, the timer resets every round, admin mark expired hides it', opts, async () => {
    const { FoodNotification } = await import('../src/core/notifications/models/notification.model.js');
    const order = await pickedUpOrder(ids.a);
    await rescueService.cancelOrderAfterPickup(String(order._id), String(ids.a), {});
    let rescue = await FoodRescue.findOne({ originalOrderId: order._id });

    // Nearby users got a bell (inbox) entry linking to the deal; the canceller did not
    const inboxB = await FoodNotification.findOne({ ownerId: ids.b, source: 'FOOD_SALE', 'metadata.rescueId': String(rescue._id) }).lean();
    assert.ok(inboxB, 'buyer B should have an inbox notification');
    assert.match(inboxB.link, new RegExp(`deal=${rescue._id}`));
    assert.equal(await FoodNotification.countDocuments({ ownerId: ids.a, 'metadata.rescueId': String(rescue._id) }), 0);

    // Live offer ends unsold -> rider goes to the hub, deal stays on sale in round 1
    await FoodRescue.updateOne({ _id: rescue._id }, { $set: { 'offer.tierEndsAt': new Date(Date.now() - 1000), 'offer.endsAt': new Date(Date.now() - 1000) } });
    await rescueService.sweepRescues();
    rescue = await FoodRescue.findById(rescue._id).lean();
    assert.equal(rescue.status, 'to_hub');
    assert.equal(rescue.sale.round, 1);
    assert.ok(new Date(rescue.sale.roundEndsAt).getTime() > Date.now());
    let deals = await rescueService.listDealsForUser(String(ids.b));
    const listed = deals.hub.find((d) => d.id === String(rescue._id));
    assert.ok(listed, 'deal is still shown while going to the hub');
    assert.ok(listed.offerEndsAt && listed.saleWindowSeconds > 0);

    // Round over with no buyer -> timer resets (round 2)
    await FoodRescue.updateOne({ _id: rescue._id }, { $set: { 'sale.roundEndsAt': new Date(Date.now() - 1000) } });
    await rescueService.sweepRescues();
    rescue = await FoodRescue.findById(rescue._id).lean();
    assert.equal(rescue.sale.round, 2);
    assert.ok(new Date(rescue.sale.roundEndsAt).getTime() > Date.now());

    // Admin marks it expired -> hidden from users, cannot be bought, rounds stop
    const admin = String(ids.admin);
    const r = await rescueService.adminRescueAction(String(rescue._id), admin, { action: 'mark_expired' });
    assert.ok(r.sale.stoppedAt);
    assert.equal(r.status, 'to_hub'); // the rider still drops the food at the hub
    deals = await rescueService.listDealsForUser(String(ids.b));
    assert.ok(!deals.hub.some((d) => d.id === String(rescue._id)));
    assert.ok(!deals.live.some((d) => d.id === String(rescue._id)));
    await expectCode(
        rescueService.claimRescue(String(rescue._id), String(ids.b), { address: addressAt(NEAR_B, 'B'), paymentMethod: 'wallet' }),
        'RESCUE_EXPIRED'
    );
    await FoodRescue.updateOne({ _id: rescue._id }, { $set: { 'sale.roundEndsAt': new Date(Date.now() - 1000) } });
    await rescueService.sweepRescues();
    assert.equal((await FoodRescue.findById(rescue._id).lean()).sale.round, 2);
    await expectCode(rescueService.adminRescueAction(String(rescue._id), admin, { action: 'mark_expired' }), 'INVALID_ACTION');

    // Rider drops it -> expired at the hub (not back on sale)
    await rescueService.confirmHubDrop(String(rescue._id), String(ids.rider), { photoUrl: 'https://img/hub2.jpg' });
    assert.equal((await FoodRescue.findById(rescue._id).lean()).status, 'expired');
});

test('settings validation', opts, async () => {
    await assert.rejects(settingsService.updateRescueSettings({ cancellationFeeType: 'percent', cancellationFeeValue: 150 }));
    await assert.rejects(settingsService.updateRescueSettings({ offerRadiusTiersKm: [] }));
    await assert.rejects(settingsService.updateRescueSettings({ hub: { lat: 22.7 } }));
    const s = await settingsService.updateRescueSettings({ cancellationFeeType: 'flat', cancellationFeeValue: 1000 });
    // flat fee is capped at what was paid
    assert.deepEqual(settingsService.computeCancellationFee(s, 300), { fee: 300, refund: 0 });
});
