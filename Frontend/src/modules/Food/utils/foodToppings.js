const toArray = (value) => (Array.isArray(value) ? value : [])

/** Normalizes a toppings list coming from the API into a stable UI shape. */
export const normalizeFoodToppings = (value) =>
  toArray(value)
    .map((entry = {}, index) => {
      const id = String(entry?.id || entry?._id || `topping-${index}`)
      const name = String(entry?.name || "").trim()
      const price = Number(entry?.price)
      if (!name || !Number.isFinite(price) || price < 0) return null

      return {
        id,
        _id: id,
        name,
        price,
        isAvailable: entry?.isAvailable !== false,
      }
    })
    .filter(Boolean)

export const getFoodToppings = (item = {}) => normalizeFoodToppings(item?.toppings)

/** Only toppings the restaurant currently has in stock are offered. */
export const getAvailableFoodToppings = (item = {}) =>
  getFoodToppings(item).filter((topping) => topping.isAvailable)

export const hasFoodToppings = (item = {}) =>
  item?.hasToppings === true && getAvailableFoodToppings(item).length > 0

/** Resolves selected topping ids against the item, dropping stale/unavailable ones. */
export const resolveSelectedToppings = (item = {}, selectedIds = []) => {
  const wanted = new Set(toArray(selectedIds).map((id) => String(id)))
  if (wanted.size === 0) return []
  return getAvailableFoodToppings(item).filter((topping) => wanted.has(String(topping.id)))
}

export const getToppingsTotal = (toppings = []) =>
  normalizeFoodToppings(toppings).reduce((sum, topping) => sum + (Number(topping.price) || 0), 0)

/**
 * Stable key for the chosen toppings so the same combination always maps to the
 * same cart line, and a different combination becomes its own line.
 */
export const buildToppingsKey = (toppings = []) => {
  const ids = normalizeFoodToppings(toppings)
    .map((topping) => String(topping.id))
    .sort()
  return ids.join("+")
}

export const getToppingsLabel = (toppings = []) =>
  normalizeFoodToppings(toppings)
    .map((topping) => topping.name)
    .join(", ")

/** Trims toppings down to what the order API stores. */
export const toOrderToppings = (toppings = []) =>
  normalizeFoodToppings(toppings).map((topping) => ({
    id: topping.id,
    name: topping.name,
    price: topping.price,
  }))
