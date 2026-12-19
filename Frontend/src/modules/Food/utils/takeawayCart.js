import { useSyncExternalStore } from "react"

/**
 * Separate cart for Take Away so it never mixes with the delivery cart.
 * One restaurant at a time. Persisted in localStorage; synced across tabs/components.
 */
const KEY = "food_takeaway_cart_v1"
const listeners = new Set()

const empty = { restaurant: null, items: [] }
let cache = null

const read = () => {
  if (cache) return cache
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) || "null")
    if (raw && Array.isArray(raw.items)) {
      cache = { restaurant: raw.restaurant || null, items: raw.items.filter((i) => i && i.lineId && Number(i.quantity) > 0) }
      return cache
    }
  } catch {
    // ignore corrupt storage
  }
  cache = { ...empty }
  return cache
}

const write = (next) => {
  cache = next
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // storage full / blocked - keep in memory
  }
  listeners.forEach((l) => l())
}

const subscribe = (cb) => {
  listeners.add(cb)
  const onStorage = (e) => {
    if (e.key === KEY) {
      cache = null
      cb()
    }
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(cb)
    window.removeEventListener("storage", onStorage)
  }
}

export const takeawayCartActions = {
  /** Returns { ok:false, reason:'other-restaurant' } when the cart holds another restaurant. */
  add(restaurant, item) {
    const cur = read()
    if (cur.restaurant && String(cur.restaurant.id) !== String(restaurant.id) && cur.items.length > 0) {
      return { ok: false, reason: "other-restaurant", current: cur.restaurant }
    }
    const items = [...cur.items]
    const idx = items.findIndex((i) => i.lineId === item.lineId)
    if (idx >= 0) items[idx] = { ...items[idx], quantity: items[idx].quantity + 1 }
    else items.push({ ...item, quantity: 1 })
    write({ restaurant: { id: String(restaurant.id), name: restaurant.name }, items })
    return { ok: true }
  },
  setQuantity(lineId, quantity) {
    const cur = read()
    const items = cur.items
      .map((i) => (i.lineId === lineId ? { ...i, quantity } : i))
      .filter((i) => i.quantity > 0)
    write({ restaurant: items.length ? cur.restaurant : null, items })
  },
  clear() {
    write({ ...empty })
  },
}

export function useTakeawayCart() {
  const cart = useSyncExternalStore(subscribe, read, () => empty)
  const itemCount = cart.items.reduce((n, i) => n + i.quantity, 0)
  const subtotal = cart.items.reduce((s, i) => s + i.price * i.quantity, 0)
  return { ...cart, itemCount, subtotal }
}
