/** "Frequently ordered together" from real order documents. In-memory MongoDB only. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.FREQUENTLY_ORDERED_MIN_CUSTOMERS = '2';
let mongod = null;
let skipReason = '';
try {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongod = await MongoMemoryServer.create();
} catch { skipReason = 'mongodb-memory-server is not available'; }
const opts = { skip: skipReason || false };

const restaurantId = new mongoose.Types.ObjectId();
const [paneer, roti, soldOut] = [1, 2, 3].map(() => new mongoose.Types.ObjectId());
let service;

before(async () => {
    if (!mongod) return;
    await mongoose.connect(mongod.getUri(), { dbName: 'frequently_ordered_test' });
    service = await import('../src/modules/food/restaurant/services/frequentlyOrdered.service.js');
    const { FoodRestaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js');
    const { FoodItem } = await import('../src/modules/food/admin/models/food.model.js');
    const { FoodOrder } = await import('../src/modules/food/orders/models/order.model.js');
    await FoodRestaurant.collection.insertOne({ _id: restaurantId, restaurantNameNormalized: 'test kitchen', status: 'approved' });
    await FoodItem.collection.insertMany([paneer, roti, soldOut].map((_id) => ({
        _id, restaurantId, approvalStatus: 'approved', isAvailable: _id !== soldOut
    })));
    const order = (orderStatus, ageDays, ...ids) => ({
        restaurantId, userId: new mongoose.Types.ObjectId(), orderStatus,
        createdAt: new Date(Date.now() - ageDays * 86400000),
        items: ids.map((id) => ({ itemId: String(id) }))
    });
    await FoodOrder.collection.insertMany([
        order('delivered', 1, paneer, roti, soldOut),
        order('delivered', 2, paneer, roti, soldOut),
        order('cancelled_by_user', 1, paneer, roti),
        order('delivered', 120, paneer, roti)
    ]);
});
after(async () => { await mongoose.disconnect().catch(() => {}); if (mongod) await mongod.stop(); });

test('only recent delivered orders and available dishes make combos', opts, async () => {
    const combos = await service.getFrequentlyOrderedTogether('test-kitchen');
    assert.deepEqual(combos, [{ itemIds: [String(paneer), String(roti)].sort(), customerCount: 2 }]);
});

test('unknown restaurant returns null', opts, async () => {
    assert.equal(await service.getFrequentlyOrderedTogether(String(new mongoose.Types.ObjectId())), null);
});
