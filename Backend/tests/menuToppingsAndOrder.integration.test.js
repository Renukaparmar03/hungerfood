/**
 * Covers the two menu features end-to-end against an IN-MEMORY MongoDB:
 *   1. Per-item toppings: restaurant/admin save them, the customer-facing menu serves them.
 *   2. Restaurant-chosen category order: it drives both the dashboard and the customer menu.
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
    skipReason = 'mongodb-memory-server is not installed - run: npm i -D mongodb-memory-server';
}
const opts = { skip: skipReason || false };

let restaurantFoodService;
let restaurantMenuService;
let restaurantCategoryService;
let adminService;
let FoodRestaurant;
let FoodCategory;
let FoodItem;

const ids = {};

before(async () => {
    if (!mongod) return;
    await mongoose.connect(mongod.getUri(), { dbName: 'menu_toppings_test' });

    restaurantFoodService = await import('../src/modules/food/restaurant/services/restaurantFood.service.js');
    restaurantMenuService = await import('../src/modules/food/restaurant/services/restaurantMenu.service.js');
    restaurantCategoryService = await import('../src/modules/food/restaurant/services/restaurantCategory.service.js');
    adminService = await import('../src/modules/food/admin/services/admin.service.js');
    ({ FoodRestaurant } = await import('../src/modules/food/restaurant/models/restaurant.model.js'));
    ({ FoodCategory } = await import('../src/modules/food/admin/models/category.model.js'));
    ({ FoodItem } = await import('../src/modules/food/admin/models/food.model.js'));

    const restaurant = await FoodRestaurant.create({
        restaurantName: 'Topping House',
        restaurantNameNormalized: 'topping house',
        ownerName: 'Owner',
        pureVegRestaurant: false,
        status: 'approved',
        openingTime: '09:00',
        closingTime: '23:00'
    });
    ids.restaurantId = restaurant._id;

    // Three global (admin) categories, deliberately out of alphabetical order.
    const [starters, mains, desserts] = await FoodCategory.create([
        { name: 'Starters', foodTypeScope: 'Both', sortOrder: 3, approvalStatus: 'approved', isApproved: true },
        { name: 'Main Course', foodTypeScope: 'Both', sortOrder: 1, approvalStatus: 'approved', isApproved: true },
        { name: 'Desserts', foodTypeScope: 'Both', sortOrder: 2, approvalStatus: 'approved', isApproved: true }
    ]);
    ids.starters = starters._id;
    ids.mains = mains._id;
    ids.desserts = desserts._id;
});

after(async () => {
    if (!mongod) return;
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await mongod.stop();
});

test('restaurant can save an item with toppings', opts, async () => {
    const food = await restaurantFoodService.createRestaurantFood(ids.restaurantId, {
        name: 'Margherita Pizza',
        price: 249,
        categoryId: String(ids.mains),
        foodType: 'Veg',
        hasToppings: true,
        toppings: [
            { name: 'Extra Cheese', price: 40 },
            { name: 'Olives', price: 25 },
            { name: 'Extra Oregano', price: 0 }
        ]
    });

    ids.pizzaId = food._id;
    assert.equal(food.hasToppings, true);
    assert.equal(food.toppings.length, 3);
    assert.deepEqual(
        food.toppings.map((t) => [t.name, t.price]),
        [['Extra Cheese', 40], ['Olives', 25], ['Extra Oregano', 0]]
    );
    // Toppings must never be folded into the dish price.
    assert.equal(food.price, 249);
});

test('an item without toppings stays clean', opts, async () => {
    const food = await restaurantFoodService.createRestaurantFood(ids.restaurantId, {
        name: 'Garlic Bread',
        price: 99,
        categoryId: String(ids.starters),
        foodType: 'Veg'
    });
    ids.breadId = food._id;
    assert.equal(food.hasToppings, false);
    assert.deepEqual(food.toppings, []);
});

test('toppings are rejected when a row is invalid', opts, async () => {
    await assert.rejects(
        () => restaurantFoodService.createRestaurantFood(ids.restaurantId, {
            name: 'Bad Pizza',
            price: 100,
            categoryId: String(ids.mains),
            hasToppings: true,
            toppings: [{ name: '', price: 20 }]
        }),
        /topping must have a name/i
    );

    await assert.rejects(
        () => restaurantFoodService.createRestaurantFood(ids.restaurantId, {
            name: 'Bad Pizza 2',
            price: 100,
            categoryId: String(ids.mains),
            hasToppings: true,
            toppings: [{ name: 'Cheese', price: -10 }]
        }),
        /price for "Cheese" is invalid/i
    );
});

test('turning toppings off clears them; editing them replaces them', opts, async () => {
    const off = await restaurantFoodService.updateRestaurantFood(ids.restaurantId, ids.pizzaId, {
        hasToppings: false
    });
    assert.equal(off.hasToppings, false);
    assert.deepEqual(off.toppings, []);

    const on = await restaurantFoodService.updateRestaurantFood(ids.restaurantId, ids.pizzaId, {
        hasToppings: true,
        toppings: [{ name: 'Jalapeno', price: 30 }]
    });
    assert.equal(on.hasToppings, true);
    assert.deepEqual(on.toppings.map((t) => t.name), ['Jalapeno']);
    // Editing an item sends it back for approval.
    assert.equal(on.approvalStatus, 'pending');
});

test('admin can save toppings too', opts, async () => {
    const food = await adminService.createFood({
        restaurantId: String(ids.restaurantId),
        name: 'Chocolate Brownie',
        price: 149,
        categoryId: String(ids.desserts),
        foodType: 'Veg',
        hasToppings: true,
        toppings: [{ name: 'Ice Cream Scoop', price: 60 }]
    });
    ids.brownieId = food._id;
    assert.equal(food.hasToppings, true);
    assert.deepEqual(food.toppings.map((t) => [t.name, t.price]), [['Ice Cream Scoop', 60]]);

    const updated = await adminService.updateFood(String(food._id), {
        toppings: [{ name: 'Ice Cream Scoop', price: 70 }, { name: 'Choco Sauce', price: 20 }]
    });
    assert.equal(updated.hasToppings, true);
    assert.equal(updated.toppings.length, 2);
    assert.equal(updated.toppings[0].price, 70);
});

test('the customer-facing menu serves the toppings', opts, async () => {
    await FoodItem.updateMany({ restaurantId: ids.restaurantId }, { $set: { approvalStatus: 'approved' } });

    const menu = await restaurantMenuService.getPublicApprovedRestaurantMenu(String(ids.restaurantId));
    const items = menu.sections.flatMap((section) => section.items);

    const pizza = items.find((item) => item.name === 'Margherita Pizza');
    assert.equal(pizza.hasToppings, true);
    assert.deepEqual(pizza.toppings.map((t) => t.name), ['Jalapeno']);
    assert.equal(pizza.toppings[0].price, 30);
    assert.ok(pizza.toppings[0].id, 'each topping needs an id so the cart can key on it');

    const bread = items.find((item) => item.name === 'Garlic Bread');
    assert.equal(bread.hasToppings, false);
    assert.deepEqual(bread.toppings, []);
});

test('without an arrangement the menu falls back to the global sortOrder', opts, async () => {
    const menu = await restaurantMenuService.getPublicApprovedRestaurantMenu(String(ids.restaurantId));
    // sortOrder: Main Course 1, Desserts 2, Starters 3
    assert.deepEqual(menu.sections.map((s) => s.name), ['Main Course', 'Desserts', 'Starters']);
    assert.ok(menu.sections.every((s) => s.isArranged === false));
});

test('the arrange list shows only categories that have items', opts, async () => {
    const { categories } = await restaurantCategoryService.getRestaurantMenuCategoryOrder(ids.restaurantId);
    assert.deepEqual(categories.map((c) => c.name), ['Main Course', 'Desserts', 'Starters']);
    assert.deepEqual(categories.map((c) => c.itemCount), [1, 1, 1]);
    assert.ok(categories.every((c) => c.isArranged === false));
});

test('the restaurant arrangement drives both menus', opts, async () => {
    const wanted = [String(ids.starters), String(ids.desserts), String(ids.mains)];
    const saved = await restaurantCategoryService.updateRestaurantMenuCategoryOrder(ids.restaurantId, {
        order: wanted
    });
    assert.deepEqual(saved.categories.map((c) => c.name), ['Starters', 'Desserts', 'Main Course']);
    assert.deepEqual(saved.categories.map((c) => c.position), [0, 1, 2]);

    const customerMenu = await restaurantMenuService.getPublicApprovedRestaurantMenu(String(ids.restaurantId));
    assert.deepEqual(customerMenu.sections.map((s) => s.name), ['Starters', 'Desserts', 'Main Course']);
    assert.deepEqual(customerMenu.categories.map((c) => c.name), ['Starters', 'Desserts', 'Main Course']);

    const dashboardMenu = await restaurantMenuService.getRestaurantMenu(ids.restaurantId);
    assert.deepEqual(dashboardMenu.sections.map((s) => s.name), ['Starters', 'Desserts', 'Main Course']);
});

test('a partial arrangement puts arranged categories first', opts, async () => {
    const saved = await restaurantCategoryService.updateRestaurantMenuCategoryOrder(ids.restaurantId, {
        order: [String(ids.desserts)]
    });
    // Desserts is pinned first; the rest keep their global sortOrder (Main Course 1, Starters 3).
    assert.deepEqual(saved.categories.map((c) => c.name), ['Desserts', 'Main Course', 'Starters']);

    const menu = await restaurantMenuService.getPublicApprovedRestaurantMenu(String(ids.restaurantId));
    assert.deepEqual(menu.sections.map((s) => s.name), ['Desserts', 'Main Course', 'Starters']);
    assert.equal(menu.sections[0].isArranged, true);
    assert.equal(menu.sections[1].isArranged, false);
});

test('a foreign or unknown category id cannot be injected into the order', opts, async () => {
    const foreign = await FoodCategory.create({
        name: 'Someone Elses Category',
        foodTypeScope: 'Both',
        approvalStatus: 'approved',
        isApproved: true
    });

    const saved = await restaurantCategoryService.updateRestaurantMenuCategoryOrder(ids.restaurantId, {
        order: [String(foreign._id), String(ids.starters), String(ids.mains), String(ids.desserts)]
    });
    assert.deepEqual(saved.categories.map((c) => c.name), ['Starters', 'Main Course', 'Desserts']);

    const stored = await FoodRestaurant.findById(ids.restaurantId).select('menuCategoryOrder').lean();
    assert.equal(stored.menuCategoryOrder.length, 3);
    assert.ok(!stored.menuCategoryOrder.map(String).includes(String(foreign._id)));

    await assert.rejects(
        () => restaurantCategoryService.updateRestaurantMenuCategoryOrder(ids.restaurantId, { order: ['not-an-id'] }),
        /Invalid category id/i
    );
    await assert.rejects(
        () => restaurantCategoryService.updateRestaurantMenuCategoryOrder(ids.restaurantId, {}),
        /must be an array/i
    );
});

test('an order payload cannot be hijacked to serve another restaurant', opts, async () => {
    const other = await FoodRestaurant.create({
        restaurantName: 'Other Place',
        restaurantNameNormalized: 'other place',
        ownerName: 'Someone',
        pureVegRestaurant: false,
        status: 'approved',
        openingTime: '09:00',
        closingTime: '23:00'
    });

    // This restaurant has no menu, so none of the ids survive the filter.
    const saved = await restaurantCategoryService.updateRestaurantMenuCategoryOrder(other._id, {
        order: [String(ids.starters), String(ids.mains)]
    });
    assert.deepEqual(saved.categories, []);

    // The original restaurant's arrangement is untouched.
    const stored = await FoodRestaurant.findById(ids.restaurantId).select('menuCategoryOrder').lean();
    assert.equal(stored.menuCategoryOrder.length, 3);
});
