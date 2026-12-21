// Port of utils/takeawayCart.js: a separate cart for Take Away so it never mixes with the delivery
// cart. One restaurant at a time. Kept in memory and persisted to AsyncStorage (web: localStorage).
import { useSyncExternalStore } from "react";
import { store } from "../storage";

const KEY = "food_takeaway_cart_v1";
const empty = { restaurant: null, items: [] };
const listeners = new Set();
let cache = empty;

const emit = () => listeners.forEach((l) => l());

const write = (next) => {
  cache = next;
  store.set(KEY, next);
  emit();
};

store.get(KEY, null).then((raw) => {
  // Only hydrate if nothing was added before storage answered.
  if (cache !== empty || !raw || !Array.isArray(raw.items)) return;
  cache = { restaurant: raw.restaurant || null, items: raw.items.filter((i) => i && i.lineId && Number(i.quantity) > 0) };
  emit();
});

const read = () => cache;

const subscribe = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const takeawayCartActions = {
  /** Returns { ok: false, reason: "other-restaurant" } when the cart holds another restaurant. */
  add(restaurant, item) {
    const cur = read();
    if (cur.restaurant && String(cur.restaurant.id) !== String(restaurant.id) && cur.items.length > 0) {
      return { ok: false, reason: "other-restaurant", current: cur.restaurant };
    }
    const items = [...cur.items];
    const idx = items.findIndex((i) => i.lineId === item.lineId);
    if (idx >= 0) items[idx] = { ...items[idx], quantity: items[idx].quantity + 1 };
    else items.push({ ...item, quantity: 1 });
    write({ restaurant: { id: String(restaurant.id), name: restaurant.name }, items });
    return { ok: true };
  },
  setQuantity(lineId, quantity) {
    const cur = read();
    const items = cur.items.map((i) => (i.lineId === lineId ? { ...i, quantity } : i)).filter((i) => i.quantity > 0);
    write({ restaurant: items.length ? cur.restaurant : null, items });
  },
  clear() {
    write({ ...empty });
  },
};

export function useTakeawayCart() {
  const cart = useSyncExternalStore(subscribe, read, read);
  const itemCount = cart.items.reduce((n, i) => n + i.quantity, 0);
  const subtotal = cart.items.reduce((s, i) => s + i.price * i.quantity, 0);
  return { ...cart, itemCount, subtotal };
}
