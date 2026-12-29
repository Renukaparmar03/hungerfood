import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCombos } from '../src/modules/food/restaurant/services/frequentlyOrdered.service.js';

const order = (userId, ...ids) => ({ userId, items: ids.map((itemId) => ({ itemId })) });

test('pairs are counted by distinct customers, not by repeat orders', () => {
    const orders = [order('u1', 'a', 'b'), order('u1', 'a', 'b'), order('u1', 'a', 'b'), order('u2', 'a', 'c'), order('u3', 'c', 'a')];
    assert.deepEqual(buildCombos(orders, { minCustomers: 2 }), [{ itemIds: ['a', 'c'], customerCount: 2 }]);
});

test('variant lines of one dish are one item and unavailable dishes are skipped', () => {
    const orders = [order('u1', 'a::half::', 'a::full::', 'b', 'gone')];
    assert.deepEqual(buildCombos(orders, { minCustomers: 1, allowedItemIds: new Set(['a', 'b']) }), [
        { itemIds: ['a', 'b'], customerCount: 1 }
    ]);
});

test('one dish appears in at most two combos and at most five combos are returned', () => {
    const popular = buildCombos([order('u1', 'a', 'b'), order('u2', 'a', 'c'), order('u3', 'a', 'd')], { minCustomers: 1 });
    assert.equal(popular.filter((c) => c.itemIds.includes('a')).length, 2);
    const many = Array.from({ length: 8 }, (_, i) => order(`u${i}`, `x${i}`, `y${i}`));
    assert.equal(buildCombos(many, { minCustomers: 1 }).length, 5);
});
