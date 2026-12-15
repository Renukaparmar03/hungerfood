/**
 * Admin price (display / MRP-style price): admin sets it, restaurant price must not exceed it,
 * restaurants never see it, customers (public menu) do. In-memory MongoDB only.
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
} catch { skipReason = 'mongodb-memory-server is not available'; }
const opts = { skip: skipReason || false };

let admin, rest, menuSvc, restaurantId, FoodItem;
const json = (o) => JSON.parse(JSON.stringify(o));

before(async () => {
    if (!mongod) return;
    await mongoose.connect(mongod.getUri(), { dbName: 'admin_price_test' });
    admin = await import('../src/modules/food/admin/services/admin.service.js');
    rest = await import('../src/modules/food/restaurant/services/restaurantFood.service.js');
    menuSvc = await import('../src/modules/food/restaurant/services/restaurantMenu.service.js');
    ({ FoodItem } = await import('../src/modules/food/admin/models/food.model.js'));
    const { FoodRestaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js');
    const r = await FoodRestaurant.collection.insertOne({
        restaurantName: 'Test Kitchen', restaurantNameNormalized: 'test kitchen', status: 'approved', pureVegRestaurant: false
    });
    restaurantId = r.insertedId;
});
after(async () => { await mongoose.disconnect().catch(() => {}); if (mongod) await mongod.stop(); });

const mk = (extra) => admin.createFood({ restaurantId: String(restaurantId), categoryName: 'Mains', foodType: 'Veg', ...extra });

test('admin sets admin price on a simple item; restaurant price cannot exceed it', opts, async () => {
    await assert.rejects(() => mk({ name: 'Bad', price: 350, adminPrice: 300 }), /cannot be greater/i);
    const f = await mk({ name: 'Paneer', price: 250, adminPrice: 300 });
    assert.equal(f.adminPrice, 300);
    assert.equal(f.price, 250);

    // admin raising restaurant price above admin price is blocked
    await assert.rejects(() => admin.updateFood(String(f._id), { price: 320 }), /cannot be greater/i);
    // lowering admin price below restaurant price is blocked
    await assert.rejects(() => admin.updateFood(String(f._id), { adminPrice: 200 }), /cannot be greater/i);
    // clearing admin price works
    const cleared = await admin.updateFood(String(f._id), { adminPrice: '' });
    assert.equal(cleared.adminPrice, null);
});

test('restaurant cannot exceed admin price, and never receives it', opts, async () => {
    const f = await mk({ name: 'Dal', price: 100, adminPrice: 150 });
    await assert.rejects(() => rest.updateRestaurantFood(restaurantId, String(f._id), { price: 160 }), /higher than the maximum/i);
    const ok = await rest.updateRestaurantFood(restaurantId, String(f._id), { price: 140 });
    assert.equal(ok.price, 140);
    assert.equal('adminPrice' in json(ok), false, 'update response must not leak adminPrice');
    assert.equal((await FoodItem.findById(f._id).lean()).adminPrice, 150, 'admin price preserved in DB');

    const menu = await menuSvc.getRestaurantMenu(restaurantId);
    const item = menu.sections.flatMap((s) => s.items).find((i) => i.name === 'Dal');
    assert.equal('adminPrice' in item, false, 'restaurant menu must not include adminPrice');
});

test('variants carry their own admin price, preserved across restaurant edits', opts, async () => {
    const f = await mk({ name: 'Biryani', variants: [
        { name: 'Half', price: 150, adminPrice: 200 }, { name: 'Full', price: 280, adminPrice: 400 }
    ] });
    assert.deepEqual(f.variants.map((v) => v.adminPrice), [200, 400]);
    await assert.rejects(() => mk({ name: 'BadV', variants: [{ name: 'S', price: 100, adminPrice: 90 }] }), /cannot be greater/i);

    // restaurant edits prices (no adminPrice in payload) -> allowed within limit, admin price kept
    const upd = await rest.updateRestaurantFood(restaurantId, String(f._id), {
        variants: f.variants.map((v) => ({ _id: String(v._id), name: v.name, price: v.name === 'Half' ? 160 : 290 }))
    });
    assert.deepEqual(upd.variants.map((v) => ('adminPrice' in v)), [false, false]);
    const dbDoc = await FoodItem.findById(f._id).lean();
    assert.deepEqual(dbDoc.variants.map((v) => v.adminPrice), [200, 400]);
    await assert.rejects(() => rest.updateRestaurantFood(restaurantId, String(f._id), {
        variants: f.variants.map((v) => ({ _id: String(v._id), name: v.name, price: 999 }))
    }), /higher than the maximum/i);
});

test('public (customer) menu includes admin prices', opts, async () => {
    // restaurant edits re-submit items for approval (existing behaviour); approve so they are public
    await FoodItem.updateMany({}, { $set: { approvalStatus: 'approved' } });
    const menu = await menuSvc.getPublicApprovedRestaurantMenu(String(restaurantId));
    const items = menu.sections.flatMap((s) => s.items);
    assert.equal(items.find((i) => i.name === 'Dal').adminPrice, 150);
    const bir = items.find((i) => i.name === 'Biryani');
    assert.deepEqual(bir.variants.map((v) => v.adminPrice), [200, 400]);
});

test('item without admin price behaves as before', opts, async () => {
    const f = await mk({ name: 'Plain', price: 80 });
    assert.equal(f.adminPrice ?? null, null);
    const menu = await menuSvc.getPublicApprovedRestaurantMenu(String(restaurantId));
    const item = menu.sections.flatMap((s) => s.items).find((i) => i.name === 'Plain');
    assert.equal('adminPrice' in item, false);
});

test('"meals under" public foods list and home-card previews carry admin price', opts, async () => {
    const foodsSvc = rest;
    const f = await mk({ name: 'Thali', variants: [
        { name: 'Mini', price: 120, adminPrice: 180 }, { name: 'Max', price: 190, adminPrice: 260 }
    ] });
    await FoodItem.updateMany({}, { $set: { approvalStatus: 'approved', isAvailable: true } });
    const { foods } = await foodsSvc.listPublicApprovedFoods({ maxPrice: 200, limit: 50 });
    const thali = foods.find((x) => x.name === 'Thali');
    assert.equal(thali.price, 120);
    assert.equal(thali.adminPrice, 180, 'cheapest variant admin price pairs with displayed price');
    const dal = foods.find((x) => x.name === 'Dal');
    assert.equal(dal.adminPrice, 150);
    assert.equal(foods.find((x) => x.name === 'Plain').adminPrice, null);

    const { getDisplayAdminPrice } = await import('../src/modules/food/admin/services/foodVariant.service.js');
    assert.equal(getDisplayAdminPrice({ price: 250, adminPrice: 300 }), 300);
    assert.equal(getDisplayAdminPrice({ price: 250, adminPrice: 250 }), null, 'no discount when equal');
    assert.equal(getDisplayAdminPrice({ price: 250 }), null);
    assert.ok(f);
});
