const toArray = (value) => (Array.isArray(value) ? value : [])

export const normalizeFoodVariants = (value) =>
  toArray(value)
    .map((entry = {}, index) => {
      const id = String(entry?.id || entry?._id || `variant-${index}`)
      const name = String(entry?.name || "").trim()
      const price = Number(entry?.price)
      if (!name || !Number.isFinite(price) || price <= 0) return null

      const adminPrice = Number(entry?.adminPrice)

      return {
        id,
        _id: id,
        name,
        price,
        ...(Number.isFinite(adminPrice) && adminPrice > price ? { adminPrice } : {}),
      }
    })
    .filter(Boolean)

export const getFoodVariants = (item = {}) =>
  normalizeFoodVariants(item?.variants || item?.variations || [])

export const hasFoodVariants = (item = {}) => getFoodVariants(item).length > 0

export const getDefaultFoodVariant = (item = {}) => getFoodVariants(item)[0] || null

export const getFoodDisplayPrice = (item = {}) => {
  const variants = getFoodVariants(item)
  if (variants.length > 0) {
    return Math.min(...variants.map((variant) => Number(variant.price) || 0))
  }

  const price = Number(item?.price)
  return Number.isFinite(price) ? price : 0
}

export const getFoodPriceLabel = (item = {}) => {
  const price = getFoodDisplayPrice(item)
  return hasFoodVariants(item) ? `Starting from ₹${Math.round(price)}` : `₹${Math.round(price)}`
}

/**
 * Cart line identity. Toppings are part of it, so the same dish with different
 * toppings becomes separate cart lines. Omitting toppingsKey yields the exact
 * same id as before, keeping older saved carts valid.
 */
export const buildCartLineId = (itemId, variantId = "", toppingsKey = "") => {
  const base = `${String(itemId || "")}::${String(variantId || "base")}`
  const toppings = String(toppingsKey || "").trim()
  return toppings ? `${base}::${toppings}` : base
}

/**
 * Admin (display) price for the price a customer pays. Returns { adminPrice, percentOff, saved }
 * or null when there is no admin price higher than the selling price.
 * `variant` = the chosen/cheapest variant (its adminPrice wins), else the item's own adminPrice.
 */
export const getAdminPriceInfo = (item = {}, variant = null, sellingPrice = null) => {
  const v = variant || (hasFoodVariants(item)
    ? [...getFoodVariants(item)].sort((a, b) => a.price - b.price)[0]
    : null)
  const selling = Number.isFinite(Number(sellingPrice)) && sellingPrice !== null
    ? Number(sellingPrice)
    : (v ? Number(v.price) : getFoodDisplayPrice(item))
  const adminPrice = Number(v ? v.adminPrice : item?.adminPrice)
  if (!Number.isFinite(adminPrice) || !Number.isFinite(selling) || adminPrice <= selling || selling <= 0) return null
  const saved = adminPrice - selling
  return { adminPrice, selling, saved, percentOff: Math.round((saved / adminPrice) * 100) }
}

/** Customers only see the percentage, never the admin price itself. */
export const formatAdminPriceNote = (info) => (info ? `${info.percentOff}% OFF` : "")

/** % off versus the admin price for a given selling price; 0 when there is no admin price above it. */
export const getAdminPercentOff = (adminPrice, sellingPrice) => {
  const a = Number(adminPrice)
  const s = Number(sellingPrice)
  if (!Number.isFinite(a) || !Number.isFinite(s) || a <= s || s < 0) return 0
  return Math.round(((a - s) / a) * 100)
}
