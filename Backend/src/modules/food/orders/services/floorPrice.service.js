import mongoose from 'mongoose';
import { FoodItem } from '../../admin/models/food.model.js';

/**
 * Rock-bottom ("floor") price support.
 * A restaurant sets `floorPrice` on an item; no offer/coupon/discount may push the
 * item's unit price (excluding toppings) below it.
 */

export async function loadFloorMap(items = []) {
  const ids = [
    ...new Set(
      (Array.isArray(items) ? items : [])
        .map((it) => String(it?.itemId || ''))
        .filter((id) => mongoose.Types.ObjectId.isValid(id)),
    ),
  ];
  const map = new Map();
  if (!ids.length) return map;
  const docs = await FoodItem.find({
    _id: { $in: ids },
    $or: [{ floorPrice: { $gt: 0 } }, { 'variants.floorPrice': { $gt: 0 } }],
  })
    .select('floorPrice variants')
    .lean();
  docs.forEach((d) => {
    const id = String(d._id);
    if (Number(d.floorPrice) > 0) map.set(id, Number(d.floorPrice));
    (Array.isArray(d.variants) ? d.variants : []).forEach((v) => {
      const floor = Number(v?.floorPrice);
      if (!(floor > 0)) return;
      if (v._id) map.set(`${id}:${String(v._id)}`, floor);
      map.set(`${id}:name:${String(v.name || '').trim().toLowerCase()}`, floor);
    });
  });
  return map;
}

function resolveFloor(it, floorMap) {
  const id = String(it?.itemId || '');
  const variantId = String(it?.variantId || '').trim();
  const variantName = String(it?.variantName || '').trim().toLowerCase();
  return (
    (variantId && floorMap.get(`${id}:${variantId}`)) ||
    (variantName && floorMap.get(`${id}:name:${variantName}`)) ||
    floorMap.get(id) ||
    0
  );
}

/**
 * Clamps item unit prices to their floor and returns:
 *  - items: new array with clamped prices
 *  - subtotal: sum(price * qty) after clamping
 *  - maxDiscountable: the most a coupon may take off without breaching any floor
 *  - adjusted: true if any item price had to be raised
 */
export function applyFloorToItems(items = [], floorMap = new Map()) {
  let subtotal = 0;
  let maxDiscountable = 0;
  let adjusted = false;
  const out = (Array.isArray(items) ? items : []).map((it) => {
    const qty = Math.max(1, Number(it?.quantity) || 1);
    let price = Math.max(0, Number(it?.price) || 0);
    const toppings = Math.max(0, Number(it?.toppingsTotal) || 0);
    const floor = resolveFloor(it, floorMap);
    if (floor > 0 && price - toppings < floor) {
      price = floor + toppings;
      adjusted = true;
    }
    subtotal += price * qty;
    maxDiscountable += (floor > 0 ? Math.max(0, price - toppings - floor) : price) * qty;
    return { ...it, price };
  });
  return { items: out, subtotal, maxDiscountable: Math.floor(maxDiscountable), adjusted };
}

/**
 * Parses a floor price from request input. Empty/undefined -> null (no floor).
 * Throws when it is invalid or higher than the item's selling price.
 */
export function parseFloorPrice(raw, sellingPrice, ErrorClass = Error) {
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new ErrorClass('Minimum (floor) price is invalid');
  if (n === 0) return null;
  const sell = Number(sellingPrice);
  if (Number.isFinite(sell) && sell > 0 && n > sell) {
    throw new ErrorClass('Minimum (floor) price cannot be higher than the selling price');
  }
  return n;
}
