/**
 * End-to-end tests of the "item unavailable" flow (restaurant marks items of a NEW order
 * unavailable, customer removes / replaces / cancels, or the timeout decides).
 * Runs against an IN-MEMORY MongoDB replica set; Razorpay is replaced by an in-memory fake
 * gateway (no network).
 */
import test, { before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.GOOGLE_MAPS_API_KEY = '';
process.env.VITE_GOOGLE_MAPS_API_KEY = '';
process.env.RAZORPAY_KEY_ID = 'rzp_test_fake';
process.env.RAZORPAY_KEY_SECRET = 'fake_secret';

let replSet = null;
let skipReason = '';
try {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
} catch {
    skipReason = 'mongodb-memory-server is not installed - run: npm i -D mongodb-memory-server';
}
const opts = { skip: skipReason || false };

// ------------------------------------------------------------- fake Razorpay gateway ----
const gateway = { orders: new Map(), payments: new Map(), refunds: [], failRefunds: false };
{
    const require = createRequire(import.meta.url);
    const API = require('razorpay/dist/api.js');
    API.prototype.post = async function post(params) {
        const url = String(params.url);
        if (url === '/orders') {
            const id = `order_${crypto.randomBytes(6).toString('hex')}`;
            const o = { id, amount: params.data.amount, currency: 'INR', receipt: params.data.receipt };
            gateway.orders.set(id, o);
            return o;
        }
        const m = url.match(/^\/payments\/([^/]+)\/refund$/);
        if (m) {
            if (gateway.failRefunds) {
                const err = new Error('Gateway down');
                err.statusCode = 500;
                throw err;
            }
            const refund = { id: `rfnd_${gateway.refunds.length + 1}`, payment_id: m[1], amount: params.data.amount, status: 'processed' };
            gateway.refunds.push(refund);
            return refund;
        }
        throw new Error(`fake gateway: unexpected POST ${url}`);
    };
    API.prototype.get = async function get(params) {
        const m = String(params.url).match(/^\/payments\/([^/]+)$/);
        if (m && gateway.payments.has(m[1])) return gateway.payments.get(m[1]);
        throw new Error(`fake gateway: unexpected GET ${params.url}`);
    };
}
const sign = (orderId, paymentId) =>
    crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
/** Customer pays a gateway order (what Razorpay checkout would do). */
function payGatewayOrder(rzOrderId) {
    const o = gateway.orders.get(rzOrderId);
    const paymentId = `pay_${crypto.randomBytes(6).toString('hex')}`;
    gateway.payments.set(paymentId, { id: paymentId, order_id: rzOrderId, amount: o.amount, status: 'captured' });
    return { razorpayOrderId: rzOrderId, razorpayPaymentId: paymentId, razorpaySignature: sign(rzOrderId, paymentId) };
}
const refundedPaiseAtGateway = () => gateway.refunds.reduce((s, r) => s + r.amount, 0);

// ------------------------------------------------------------------------ fixtures ----
const oid = () => new mongoose.Types.ObjectId();
const REST = { lat: 22.7196, lng: 75.8577 };
const CUST = { lat: 22.7396, lng: 75.8577 }; // ~2.2 km -> delivery fee 25

let orderService, itemIssue, finance, userWallet, wallet;
let FoodOrder, FoodTransaction, FoodItem;
const ids = {};
const dish = {};

before(async () => {
    if (!replSet) return;
    await mongoose.connect(replSet.getUri(), { dbName: 'item_issue_test' });
    assert.match(String(mongoose.connection.host), /127\.0\.0\.1|localhost/);

    orderService = await import('../src/modules/food/orders/services/order.service.js');
    itemIssue = await import('../src/modules/food/orders/services/order-item-issue.service.js');
    finance = await import('../src/modules/food/orders/services/finance.service.js');
    userWallet = await import('../src/modules/food/user/services/userWallet.service.js');
    wallet = await import('../src/core/payments/wallet.service.js');
    ({ FoodOrder } = await import('../src/modules/food/orders/models/order.model.js'));
    ({ FoodTransaction } = await import('../src/modules/food/orders/models/foodTransaction.model.js'));
    ({ FoodItem } = await import('../src/modules/food/admin/models/food.model.js'));
    const { FoodFeeSettings } = await import('../src/modules/food/admin/models/feeSettings.model.js');
    const { FoodDeliveryCommissionRule } = await import('../src/modules/food/admin/models/deliveryCommissionRule.model.js');
    const { FoodOffer } = await import('../src/modules/food/admin/models/offer.model.js');
    await import('../src/modules/food/restaurant/models/restaurant.model.js');
    await import('../src/modules/food/delivery/models/deliveryPartner.model.js');
    await import('../src/core/users/user.model.js');
    await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

    await FoodFeeSettings.create({
        deliveryFee: 30,
        deliveryFeeRanges: [{ min: 0, max: 5, fee: 25 }, { min: 5, max: 10, fee: 40 }],
        freeDeliveryUpTo: 1000,
        platformFee: 5,
        packagingFee: 10,
        gstRate: 5,
        gstOnDeliveryFee: 0,
        gstOnPlatformFee: 0,
        gstOnPackagingFee: 0,
        globalRestaurantCommission: 10,
        applyGlobalTaxes: false,
        isActive: true,
    });
    await FoodDeliveryCommissionRule.collection.insertOne({ name: 'base', minDistance: 0, maxDistance: null, basePayout: 20, commissionPerKm: 5, status: true });
    await FoodOffer.create({ couponCode: 'SAVE50', discountType: 'flat-price', discountValue: 50, status: 'active', restaurantScope: 'all', customerScope: 'all' });

    ids.zone = oid();
    ids.restaurant = oid();
    ids.rider = oid();
    await mongoose.model('FoodRestaurant').collection.insertOne({
        _id: ids.restaurant, restaurantName: 'Test Kitchen', status: 'approved', isAcceptingOrders: true,
        zoneId: ids.zone, location: { type: 'Point', coordinates: [REST.lng, REST.lat] },
    });
    await mongoose.model('FoodDeliveryPartner').collection.insertOne({
        _id: ids.rider, name: 'Rider', phone: '9000000001', status: 'approved', availabilityStatus: 'online',
        zoneId: ids.zone, lastLat: REST.lat, lastLng: REST.lng,
    });

    const mk = (doc) => FoodItem.create({ restaurantId: ids.restaurant, foodType: 'Veg', approvalStatus: 'approved', isAvailable: true, ...doc });
    dish.paneer = await mk({ name: 'Paneer Tikka', price: 200 });
    dish.naan = await mk({ name: 'Naan', price: 50 });
    dish.dal = await mk({ name: 'Dal Makhani', price: 150 });
    dish.lassi = await mk({ name: 'Lassi', price: 40 });
    dish.biryani = await mk({ name: 'Biryani', price: 180, foodType: 'Non-Veg', variants: [{ name: 'Half', price: 180 }, { name: 'Full', price: 300 }] });
    dish.gone = await mk({ name: 'Sold Out Dish', price: 90, isAvailable: false });

    // Queued dispatch / fallback jobs (setTimeout without Redis) must never fire in tests.
    mock.timers.enable({ apis: ['setTimeout'] });
});

after(async () => {
    if (!replSet) return;
    mock.timers.reset();
    await mongoose.disconnect();
    await replSet.stop();
});

async function newUser() {
    const id = oid();
    await mongoose.model('FoodUser').collection.insertOne({ _id: id, name: 'Customer', phone: `9${Math.floor(Math.random() * 1e9)}`, role: 'USER', codEnabled: true, isActive: true });
    return String(id);
}

const address = {
    fullName: 'Customer', phone: '9000000002', street: 'MG Road', city: 'Indore', state: 'MP', zipCode: '452001',
    location: { type: 'Point', coordinates: [CUST.lng, CUST.lat] },
};
const line = (d, quantity) => ({ itemId: String(d._id), name: d.name, price: d.price, quantity });

/** Places an order the way the app does (calculate -> create -> pay). */
async function placeOrder(userId, items, { method = 'cash', coupon } = {}) {
    const { pricing } = await orderService.calculateOrder(userId, {
        restaurantId: String(ids.restaurant), items, couponCode: coupon, deliveryAddress: address,
    });
    const res = await orderService.createOrder(userId, {
        restaurantId: String(ids.restaurant), items, address, paymentMethod: method,
        pricing: { ...pricing, couponCode: pricing.appliedCoupon?.code },
    });
    const orderId = String(res.order._id || res.order.orderMongoId);
    if (method === 'razorpay') {
        await orderService.verifyPayment(userId, { orderId, ...payGatewayOrder(res.razorpay.orderId) });
    }
    return FoodOrder.findById(orderId);
}

const raise = (order, items, extra = {}) =>
    itemIssue.raiseItemIssue(String(order._id), String(ids.restaurant), { items, ...extra });
const respond = (order, userId, dto) => itemIssue.respondItemIssue(String(order._id), userId, dto);
const reload = (order) => FoodOrder.findById(order._id).lean();
const txOf = (order) => FoodTransaction.findOne({ orderId: order._id }).lean();
const balance = async (userId) => (await wallet.getWalletBalance(userId)).balance;
const round2 = (n) => Math.round(n * 100) / 100;
const fund = (userId, amount) => userWallet.topupUserWalletByAdmin(userId, amount, String(oid()), 'test');

// -------------------------------------------------------------------------- tests ----

test('COD: part of a line missing -> customer removes -> bill drops, order auto-accepted', opts, async () => {
    const userId = await newUser();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)]);
    assert.equal(order.pricing.total, 355); // 300 + 15 tax + 10 + 5 + 25

    await raise(order, [{ lineIndex: 1, quantity: 1 }], { prepTimeMinutes: 25 });
    let o = await reload(order);
    assert.equal(o.orderStatus, 'created');
    assert.equal(o.itemIssue.status, 'awaiting_customer');
    assert.equal(o.itemIssue.items[0].name, 'Naan');
    assert.equal(o.itemIssue.items[0].quantity, 1);

    // While the customer decides: restaurant cannot accept, auto-cancel cannot fire, cannot raise again
    await assert.rejects(orderService.updateOrderStatusRestaurant(String(order._id), String(ids.restaurant), 'confirmed'), /Waiting for the customer/);
    const auto = await orderService.autoCancelUnresponsiveOrder(order._id, 'test');
    assert.equal(auto.success, false);
    await assert.rejects(raise(order, [{ lineIndex: 0, quantity: 1 }]), /Already waiting/);

    const options = await itemIssue.getItemIssueForUser(String(order._id), userId);
    assert.deepEqual(options.actions, ['remove', 'replace', 'cancel']);
    assert.equal(options.removeQuote.newTotal, 303);
    assert.equal(options.removeQuote.refund, 0, 'cash order: nothing to refund');
    assert.ok(options.menu.some((m) => m.name === 'Biryani' && m.variantName === 'Full' && m.price === 300));
    assert.ok(!options.menu.some((m) => m.name === 'Sold Out Dish'), 'out-of-stock dishes are not offered');
    assert.ok(!options.menu.some((m) => m.name === 'Naan'), 'the missing dish itself is not offered');

    await respond(order, userId, { action: 'remove' });
    o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed', 'accepted automatically');
    assert.equal(o.prepTimeMinutes, 25, 'uses the prep time the restaurant gave');
    assert.equal(o.itemIssue.status, 'resolved');
    assert.deepEqual(o.items.map((i) => [i.name, i.quantity]), [['Paneer Tikka', 1], ['Naan', 1]]);
    // 250 + round(12.5)=13 + 10 + 5 + 25
    assert.equal(o.pricing.subtotal, 250);
    assert.equal(o.pricing.tax, 13);
    assert.equal(o.pricing.total, 303);
    assert.equal(o.payment.amountDue, 303, 'rider collects the new amount');
    assert.equal(o.pricing.restaurantCommission, 25);
    assert.equal(o.itemAdjustments.length, 1);
    assert.equal(o.itemAdjustments[0].action, 'removed');

    const tx = await txOf(order);
    assert.equal(tx.amounts.totalCustomerPaid, 303);
    assert.equal(tx.payment.amountDue, 303);
    assert.equal(tx.pricing.total, 303);
    assert.equal(tx.amounts.restaurantCommission, 25);
    assert.equal(tx.amounts.restaurantShare, 250 + 10 - 25);
});

test('online + coupon: removed item refunded net of its coupon share; later cancel refunds the rest', opts, async () => {
    const userId = await newUser();
    const before = refundedPaiseAtGateway();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)], { method: 'razorpay', coupon: 'SAVE50' });
    assert.equal(order.payment.status, 'paid');
    assert.equal(order.pricing.total, 305);

    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    const quote = await itemIssue.quoteItemIssue(String(order._id), userId, { action: 'remove' });
    // left: 2 naan = 100; tax 5; discount 50 * 1/3 = 16.67
    assert.equal(quote.newTotal, round2(100 + 5 + 10 + 5 + 25 - 16.67));
    assert.equal(quote.refund, round2(305 - quote.newTotal));

    await respond(order, userId, { action: 'remove' });
    const o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed');
    assert.equal(o.pricing.total, quote.newTotal);
    assert.equal(o.payment.status, 'paid', 'a partial refund keeps the order paid');
    assert.equal(o.itemAdjustments[0].refundStatus, 'processed');
    assert.equal(refundedPaiseAtGateway() - before, Math.round(quote.refund * 100), 'refunded to the card');

    let tx = await txOf(order);
    assert.equal(tx.amounts.totalCustomerPaid, 305, 'paid amount stays; refunds are tracked separately');
    assert.equal(tx.refundedPaise, Math.round(quote.refund * 100));

    // Customer cancels inside the grace window -> only what is left is refunded
    await orderService.cancelOrder(String(order._id), userId, 'changed mind');
    tx = await txOf(order);
    assert.equal(tx.status, 'refunded');
    assert.equal(tx.refundedPaise, 30500, 'exactly what was paid, never more');
    assert.equal(refundedPaiseAtGateway() - before, 30500);
});

test('online: pricier replacement paid from wallet; restaurant accepts; admin cancel splits the refund', opts, async () => {
    const userId = await newUser();
    await fund(userId, 500);
    const before = refundedPaiseAtGateway();
    const order = await placeOrder(userId, [line(dish.dal, 1), line(dish.naan, 2)], { method: 'razorpay' });
    assert.equal(order.pricing.total, 303); // 250 + 13 + 40

    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    const full = (await itemIssue.getItemIssueForUser(String(order._id), userId)).menu.find((m) => m.name === 'Biryani' && m.variantName === 'Full');
    const pick = [{ itemId: full.itemId, variantId: full.variantId, quantity: 1 }];
    const quote = await itemIssue.quoteItemIssue(String(order._id), userId, { action: 'replace', items: pick });
    assert.equal(quote.newTotal, 460); // 400 + 20 + 40
    assert.equal(quote.extra, 157);
    assert.equal(quote.shortfall, 0);

    const res = await respond(order, userId, { action: 'replace', items: pick });
    assert.equal(res.needsPayment, false);
    assert.equal(await balance(userId), 343, 'extra taken from the wallet once');

    let o = await reload(order);
    assert.equal(o.orderStatus, 'created');
    assert.equal(o.itemIssue.status, 'awaiting_restaurant');
    assert.equal(o.items.length, 2);
    assert.equal(o.items[1].name, 'Biryani');
    assert.equal(o.items[1].variantName, 'Full');
    assert.equal(o.items[1].isVeg, false);
    assert.equal(o.pricing.total, 460);

    let tx = await txOf(order);
    assert.equal(tx.amounts.totalCustomerPaid, 460);
    assert.equal(tx.amounts.extraWalletPaid, 157);

    // The restaurant now accepts the changed order normally
    await orderService.updateOrderStatusRestaurant(String(order._id), String(ids.restaurant), 'confirmed');
    o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed');

    // Admin cancels: the card gets back what it paid (303), the wallet gets back its 157
    await orderService.updateOrderStatusAdmin(String(order._id), String(oid()), 'cancelled_by_admin', 'test');
    tx = await txOf(order);
    assert.equal(tx.status, 'refunded');
    assert.equal(tx.refundedPaise, 46000);
    assert.equal(refundedPaiseAtGateway() - before, 30300, 'gateway refund never exceeds the gateway payment');
    assert.equal(await balance(userId), 500);
});

test('online: replacement needs a top-up -> waits for payment -> wallet top-up -> confirmed', opts, async () => {
    const userId = await newUser();
    const order = await placeOrder(userId, [line(dish.dal, 1), line(dish.naan, 2)], { method: 'razorpay' });
    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    const full = (await itemIssue.getItemIssueForUser(String(order._id), userId)).menu.find((m) => m.variantName === 'Full');
    const pick = [{ itemId: full.itemId, variantId: full.variantId, quantity: 1 }];

    const first = await respond(order, userId, { action: 'replace', items: pick });
    assert.equal(first.needsPayment, true);
    assert.equal(first.quote.extra, 157);
    assert.equal(first.quote.shortfall, 157);
    let o = await reload(order);
    assert.equal(o.itemIssue.status, 'awaiting_payment');
    assert.equal(o.itemIssue.extraDue, 157);
    assert.equal(o.pricing.total, 303, 'nothing changes until it is paid');

    // Customer tops up the shortfall through Razorpay (existing wallet top-up flow)
    const { razorpay } = await userWallet.createWalletTopupOrder(userId, 157);
    await userWallet.verifyWalletTopupPayment(userId, { ...payGatewayOrder(razorpay.orderId), amount: 157 });
    assert.equal(await balance(userId), 157);

    // ...and confirms the replacement it already chose (no items needed)
    const second = await respond(order, userId, { action: 'replace' });
    assert.equal(second.needsPayment, false);
    o = await reload(order);
    assert.equal(o.itemIssue.status, 'awaiting_restaurant');
    assert.equal(o.pricing.total, 460);
    assert.equal(await balance(userId), 0);

    // Confirming again cannot take the money twice
    await assert.rejects(respond(order, userId, { action: 'replace' }), /Nothing to decide/);
    assert.equal(await balance(userId), 0);
});

test('online: extra never paid -> payment window ends -> item removed and refunded instead', opts, async () => {
    const userId = await newUser();
    const order = await placeOrder(userId, [line(dish.dal, 1), line(dish.naan, 2)], { method: 'razorpay' });
    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    const full = (await itemIssue.getItemIssueForUser(String(order._id), userId)).menu.find((m) => m.variantName === 'Full');
    await respond(order, userId, { action: 'replace', items: [{ itemId: full.itemId, variantId: full.variantId, quantity: 1 }] });

    await FoodOrder.updateOne({ _id: order._id }, { $set: { 'itemIssue.paymentExpiresAt': new Date(Date.now() - 1000) } });
    const stats = await itemIssue.sweepItemIssues();
    assert.equal(stats.expired, 1);

    const o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed');
    assert.equal(o.itemIssue.resolution, 'auto_removed');
    assert.deepEqual(o.items.map((i) => i.name), ['Naan']);
    // 100 + 5 + 40 = 145, refund 303 - 145 = 158
    assert.equal(o.pricing.total, 145);
    assert.equal(o.itemAdjustments[0].refundAmount, 158);
    assert.equal(o.itemAdjustments[0].refundStatus, 'processed');
});

test('wallet order: customer silent -> timeout removes the item and refunds to the wallet', opts, async () => {
    const userId = await newUser();
    await fund(userId, 400);
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.lassi, 1)], { method: 'wallet' });
    assert.equal(order.pricing.total, 240 + 12 + 40);
    assert.equal(await balance(userId), 400 - 292);

    await raise(order, [{ lineIndex: 1, quantity: 1 }]);
    // Not due yet: reading the order does nothing
    await itemIssue.getItemIssueForUser(String(order._id), userId);
    assert.equal((await reload(order)).itemIssue.status, 'awaiting_customer');

    await FoodOrder.updateOne({ _id: order._id }, { $set: { 'itemIssue.expiresAt': new Date(Date.now() - 1000) } });
    // The customer opening the app after the deadline triggers the default action too
    const view = await itemIssue.getItemIssueForUser(String(order._id), userId);
    assert.equal(view.itemIssue.status, 'resolved');
    assert.deepEqual(view.actions, []);

    const o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed');
    assert.equal(o.itemIssue.resolution, 'auto_removed');
    assert.equal(o.pricing.total, 200 + 10 + 40);
    assert.equal(await balance(userId), 108 + 42, 'lassi + its GST back in the wallet');
    assert.equal(await respond(order, userId, { action: 'remove' }).catch((e) => e.message), 'Nothing to decide for this order');
});

test('double taps and the sweep racing: one bill change, one refund', opts, async () => {
    const userId = await newUser();
    const before = refundedPaiseAtGateway();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)], { method: 'razorpay' });
    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    await FoodOrder.updateOne({ _id: order._id }, { $set: { 'itemIssue.expiresAt': new Date(Date.now() - 1000) } });

    const results = await Promise.allSettled([
        respond(order, userId, { action: 'remove' }),
        respond(order, userId, { action: 'remove' }),
        itemIssue.sweepItemIssues(),
        respond(order, userId, { action: 'cancel' }),
    ]);
    assert.ok(results.length === 4);

    const o = await reload(order);
    const tx = await txOf(order);
    assert.ok(['confirmed', 'cancelled_by_user'].includes(o.orderStatus), o.orderStatus);
    assert.ok((o.itemAdjustments || []).length <= 1, 'bill changed at most once');
    assert.ok(tx.refundedPaise <= 35500, 'never refunds more than was paid');
    assert.equal(refundedPaiseAtGateway() - before, tx.refundedPaise, 'gateway and records agree');
    assert.equal(tx.history.filter((h) => h.kind === 'bill_changed').length, (o.itemAdjustments || []).length);
});

test('cancel option: full refund, order cancelled by the customer', opts, async () => {
    const userId = await newUser();
    const before = refundedPaiseAtGateway();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)], { method: 'razorpay' });
    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    await respond(order, userId, { action: 'cancel' });
    const o = await reload(order);
    assert.equal(o.orderStatus, 'cancelled_by_user');
    assert.equal(o.itemIssue.status, 'cancelled');
    assert.equal(refundedPaiseAtGateway() - before, 35500);
    // The sweep later must not touch it
    await FoodOrder.updateOne({ _id: order._id }, { $set: { 'itemIssue.expiresAt': new Date(Date.now() - 1000) } });
    await itemIssue.sweepItemIssues();
    assert.equal((await reload(order)).orderStatus, 'cancelled_by_user');
});

test('restaurant cannot reject while the customer decides; admin can (full refund, issue never applied)', opts, async () => {
    const userId = await newUser();
    const before = refundedPaiseAtGateway();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)], { method: 'razorpay' });
    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    // e.g. the panel's auto-reject timer firing during the hold
    await assert.rejects(
        orderService.updateOrderStatusRestaurant(String(order._id), String(ids.restaurant), 'cancelled_by_restaurant', 'No response from restaurant (Auto-rejected)'),
        /Waiting for the customer/,
    );
    assert.equal(refundedPaiseAtGateway() - before, 0);
    await orderService.updateOrderStatusAdmin(String(order._id), String(oid()), 'cancelled_by_admin', 'customer called support');
    assert.equal(refundedPaiseAtGateway() - before, 35500);
    await assert.rejects(respond(order, userId, { action: 'remove' }), /Nothing to decide/);
    await FoodOrder.updateOne({ _id: order._id }, { $set: { 'itemIssue.expiresAt': new Date(Date.now() - 1000) } });
    await itemIssue.sweepItemIssues();
    const o = await reload(order);
    assert.equal(o.orderStatus, 'cancelled_by_admin');
    assert.equal(o.itemAdjustments, undefined);
});

test('cheaper replacement on an online order refunds the difference; second round allows only remove/cancel', opts, async () => {
    const userId = await newUser();
    const before = refundedPaiseAtGateway();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)], { method: 'razorpay' });
    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    const res = await respond(order, userId, { action: 'replace', items: [{ itemId: String(dish.dal._id), quantity: 1 }] });
    // 250 + 13 + 40 = 303 -> refund 52
    assert.equal(res.quote.newTotal, 303);
    assert.equal(res.quote.refund, 52);
    assert.equal(refundedPaiseAtGateway() - before, 5200);

    // Restaurant does not have the dal either -> second round
    await raise(order, [{ lineIndex: 1, quantity: 1 }]);
    const opt = await itemIssue.getItemIssueForUser(String(order._id), userId);
    assert.equal(opt.itemIssue.round, 2);
    assert.deepEqual(opt.actions, ['remove', 'cancel']);
    await assert.rejects(respond(order, userId, { action: 'replace', items: [{ itemId: String(dish.lassi._id), quantity: 1 }] }), /no longer possible/);

    await respond(order, userId, { action: 'remove' });
    const o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed');
    assert.deepEqual(o.items.map((i) => i.name), ['Naan']);
    assert.equal(o.pricing.total, 145);
    const tx = await txOf(order);
    assert.equal(tx.refundedPaise, 35500 - 14500);
    assert.equal(o.itemAdjustments.length, 2);
});

test('restaurant validation: all items, bad lines, accepted orders, other restaurants, out-of-stock switch', opts, async () => {
    const userId = await newUser();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)]);
    await assert.rejects(raise(order, [{ lineIndex: 0, quantity: 1 }, { lineIndex: 1, quantity: 2 }]), /reject the order/);
    await assert.rejects(raise(order, [{ lineIndex: 5, quantity: 1 }]), /Invalid item/);
    await assert.rejects(raise(order, [{ lineIndex: 1, quantity: 3 }]), /between 1 and 2/);
    await assert.rejects(raise(order, [{ lineIndex: 0, quantity: 1 }, { lineIndex: 0, quantity: 1 }]), /twice/);
    await assert.rejects(itemIssue.raiseItemIssue(String(order._id), String(oid()), { items: [{ lineIndex: 0, quantity: 1 }] }), /not found/i);

    await raise(order, [{ lineIndex: 0, quantity: 1 }], { markOutOfStock: true });
    assert.equal((await FoodItem.findById(dish.paneer._id).lean()).isAvailable, false, 'dish switched off in the menu');
    await FoodItem.updateOne({ _id: dish.paneer._id }, { $set: { isAvailable: true } });

    const accepted = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)]);
    await orderService.updateOrderStatusRestaurant(String(accepted._id), String(ids.restaurant), 'confirmed');
    await assert.rejects(raise(accepted, [{ lineIndex: 0, quantity: 1 }]), /before you accept/);
});

test('unpaid online order (payment not completed) cannot be flagged', opts, async () => {
    const userId = await newUser();
    const items = [line(dish.paneer, 1), line(dish.naan, 2)];
    const { pricing } = await orderService.calculateOrder(userId, { restaurantId: String(ids.restaurant), items, deliveryAddress: address });
    const res = await orderService.createOrder(userId, { restaurantId: String(ids.restaurant), items, address, paymentMethod: 'razorpay', pricing });
    const order = await FoodOrder.findById(res.order._id || res.order.orderMongoId);
    await assert.rejects(raise(order, [{ lineIndex: 0, quantity: 1 }]), /not paid/);
});

test('failed gateway refund is retried by the sweep with the same key (no double refund)', opts, async () => {
    const userId = await newUser();
    const before = refundedPaiseAtGateway();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)], { method: 'razorpay' });
    await raise(order, [{ lineIndex: 0, quantity: 1 }]);
    gateway.failRefunds = true;
    try {
        await respond(order, userId, { action: 'remove' });
    } finally {
        gateway.failRefunds = false;
    }
    let o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed', 'the order goes ahead even if the refund call failed');
    assert.equal(o.itemAdjustments[0].refundStatus, 'failed');
    assert.equal(refundedPaiseAtGateway() - before, 0);

    // Not retried within the first minute
    await itemIssue.sweepItemIssues();
    assert.equal(refundedPaiseAtGateway() - before, 0);

    await FoodOrder.updateOne({ _id: order._id }, { $set: { 'itemAdjustments.0.at': new Date(Date.now() - 2 * 60 * 1000) } });
    await itemIssue.sweepItemIssues();
    await itemIssue.sweepItemIssues();
    o = await reload(order);
    assert.equal(o.itemAdjustments[0].refundStatus, 'processed');
    assert.equal(refundedPaiseAtGateway() - before, Math.round(o.itemAdjustments[0].refundAmount * 100), 'refunded exactly once');
});

test('crash between the bill change and the auto-accept: the sweep accepts the order', opts, async () => {
    const userId = await newUser();
    const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)]);
    await raise(order, [{ lineIndex: 1, quantity: 2 }]);
    await respond(order, userId, { action: 'remove' });
    // Simulate the crash: put the order back to 'created' with the issue already resolved
    await FoodOrder.updateOne({ _id: order._id }, { $set: { orderStatus: 'created', prepReadyBy: null, 'itemIssue.resolvedAt': new Date(Date.now() - 2 * 60 * 1000) } });
    const stats = await itemIssue.sweepItemIssues();
    assert.equal(stats.accepted, 1);
    const o = await reload(order);
    assert.equal(o.orderStatus, 'confirmed');
    assert.equal(o.itemAdjustments.length, 1, 'bill not changed again');
});

test('restaurant call alerts skip held orders and restart from the replacement time', opts, async () => {
    const { config } = await import('../src/config/env.js');
    const { pollAndTriggerRestaurantCallAlerts } = await import('../src/modules/food/orders/services/order-call-alert.service.js');
    const prevObd = config.obd;
    config.obd = { ...(prevObd || {}), enabled: true };
    try {
        const userId = await newUser();
        const old = new Date(Date.now() - 10 * 60 * 1000);
        const held = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)]);
        await raise(held, [{ lineIndex: 0, quantity: 1 }]);
        const replacedNow = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)]);
        await raise(replacedNow, [{ lineIndex: 0, quantity: 1 }]);
        await respond(replacedNow, userId, { action: 'replace', items: [{ itemId: String(dish.dal._id), quantity: 1 }] });
        const plain = await placeOrder(userId, [line(dish.paneer, 1)]);
        await FoodOrder.collection.updateMany({ _id: { $in: [held._id, replacedNow._id, plain._id] } }, { $set: { createdAt: old } });

        await pollAndTriggerRestaurantCallAlerts();
        const status = async (o) => (await reload(o)).callAlert?.primaryCallStatus;
        assert.equal(await status(plain), 'skipped', 'an ordinary unanswered order is picked up (no phone -> skipped)');
        assert.equal(await status(held), 'none', 'not while the customer is deciding');
        assert.equal(await status(replacedNow), 'none', 'replacement just went back: the restaurant gets a fresh window');

        await FoodOrder.updateOne({ _id: replacedNow._id }, { $set: { 'itemIssue.backToRestaurantAt': old } });
        await pollAndTriggerRestaurantCallAlerts();
        assert.equal(await status(replacedNow), 'skipped');
    } finally {
        config.obd = prevObd;
    }
});

test('HTTP: real routes, auth, validators and controllers (restaurant raises, customer quotes and replies)', opts, async () => {
    const express = (await import('express')).default;
    const { default: apiRouter } = await import('../src/routes/index.js');
    const { default: errorHandler } = await import('../src/middleware/errorHandler.js');
    const { signAccessToken } = await import('../src/core/auth/token.util.js');
    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    app.use(errorHandler);
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    const base = `http://127.0.0.1:${server.address().port}/api/v1/food`;
    const call = async (method, path, token, body) => {
        const res = await fetch(base + path, {
            method,
            headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
            body: body ? JSON.stringify(body) : undefined,
        });
        return { status: res.status, body: await res.json() };
    };
    try {
        const userId = await newUser();
        const userToken = signAccessToken({ userId, role: 'USER' });
        const restToken = signAccessToken({ userId: String(ids.restaurant), role: 'RESTAURANT' });
        const order = await placeOrder(userId, [line(dish.paneer, 1), line(dish.naan, 2)]);
        const id = String(order._id);

        // validator: empty list rejected with 400
        let r = await call('POST', `/restaurant/orders/${id}/item-issue`, restToken, { items: [] });
        assert.equal(r.status, 400, JSON.stringify(r.body));
        // a customer token cannot raise
        r = await call('POST', `/restaurant/orders/${id}/item-issue`, userToken, { items: [{ lineIndex: 0, quantity: 1 }] });
        assert.equal(r.status, 403);

        r = await call('POST', `/restaurant/orders/${id}/item-issue`, restToken, { items: [{ lineIndex: 0, quantity: 1 }], markOutOfStock: false });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.data.order.itemIssue.status, 'awaiting_customer');

        // restaurant accept is refused while waiting
        r = await call('PATCH', `/restaurant/orders/${id}/status`, restToken, { orderStatus: 'confirmed' });
        assert.equal(r.status, 400);

        r = await call('GET', `/orders/${id}/item-issue`, userToken);
        assert.equal(r.status, 200);
        assert.deepEqual(r.body.data.actions, ['remove', 'replace', 'cancel']);

        r = await call('POST', `/orders/${id}/item-issue/quote`, userToken, { action: 'replace', items: [{ itemId: String(dish.dal._id), quantity: 1 }] });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.data.quote.newTotal, 303);

        r = await call('POST', `/orders/${id}/item-issue/respond`, userToken, { action: 'explode' });
        assert.equal(r.status, 400);

        // another customer cannot answer for this order
        const other = signAccessToken({ userId: await newUser(), role: 'USER' });
        r = await call('POST', `/orders/${id}/item-issue/respond`, other, { action: 'remove' });
        assert.equal(r.status, 404);

        r = await call('POST', `/orders/${id}/item-issue/respond`, userToken, { action: 'replace', items: [{ itemId: String(dish.dal._id), quantity: 1 }] });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.data.order.itemIssue.status, 'awaiting_restaurant');

        r = await call('PATCH', `/restaurant/orders/${id}/status`, restToken, { orderStatus: 'confirmed' });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal((await reload(order)).orderStatus, 'confirmed');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});
