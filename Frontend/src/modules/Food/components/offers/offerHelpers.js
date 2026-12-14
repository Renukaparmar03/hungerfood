// Shared helpers for the offer / coupon forms (admin coupons page + restaurant offer requests).

export const TIER_OPTIONS = [
  { value: "all", label: "All users", hint: "Everyone can use it", icon: "🌐", cls: "bg-slate-100 text-slate-700 border-slate-300" },
  { value: "bronze", label: "Bronze", hint: "Low order count customers", icon: "🥉", cls: "bg-amber-100 text-amber-800 border-amber-300" },
  { value: "gold", label: "Gold", hint: "Medium order count customers", icon: "🥇", cls: "bg-yellow-100 text-yellow-800 border-yellow-300" },
  { value: "platinum", label: "Platinum", hint: "High order count customers", icon: "💎", cls: "bg-indigo-100 text-indigo-800 border-indigo-300" },
]

export const OFFER_TYPE_OPTIONS = [
  { value: "percentage", label: "Percentage discount" },
  { value: "flat-price", label: "Flat amount off" },
  { value: "free-delivery", label: "Free delivery" },
  { value: "bogo", label: "Buy X Get Y free (BOGO)" },
  { value: "free-item", label: "Free item with order" },
  { value: "combo", label: "Combo / bundle price" },
  { value: "cashback", label: "Cashback to wallet" },
]

export const CUSTOMER_SCOPE_OPTIONS = [
  { value: "all", label: "All customers" },
  { value: "first-time", label: "First order only" },
  { value: "referred", label: "Referred new customers (first order)" },
  { value: "repeat", label: "Loyalty: every Nth order" },
]

export const PAYMENT_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "razorpay", label: "Online / UPI / Card" },
  { value: "wallet", label: "Wallet" },
]

export const DAY_OPTIONS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

export const TAG_OPTIONS = [
  { value: "", label: "None" },
  { value: "festival", label: "Festival" },
  { value: "seasonal", label: "Seasonal" },
  { value: "flash", label: "Flash deal" },
]

export const emptyOfferForm = (tier = "all") => ({
  couponCode: "",
  title: "",
  description: "",
  tag: "",
  discountType: "percentage",
  discountValue: "",
  cashbackMode: "percentage",
  maxDiscount: "",
  buyQty: "1",
  getQty: "1",
  freeItemId: "",
  freeItemName: "",
  comboItems: [],
  comboPrice: "",
  tier,
  customerScope: "all",
  loyaltyEveryNth: "",
  restaurantScope: "all",
  restaurantId: "",
  zoneIds: [],
  applyOn: "order",
  itemIds: [],
  categoryIds: [],
  minOrderValue: "",
  paymentMethods: [],
  daysOfWeek: [],
  startTime: "",
  endTime: "",
  autoApply: false,
  usageLimit: "",
  perUserLimit: "",
  startDate: "",
  endDate: "",
})

const num = (v) => (v === "" || v === null || v === undefined ? undefined : Number(v))

/** Turn the form state into the API payload. */
export const buildOfferPayload = (f) => {
  const t = f.discountType
  const needsValue = t === "percentage" || t === "flat-price" || t === "cashback"
  const needsCap = t === "percentage" || (t === "cashback" && f.cashbackMode === "percentage")
  return {
    couponCode: String(f.couponCode || "").trim(),
    title: f.title?.trim() || undefined,
    description: f.description?.trim() || undefined,
    tag: f.tag || "",
    discountType: t,
    discountValue: needsValue ? num(f.discountValue) : undefined,
    cashbackMode: t === "cashback" ? f.cashbackMode : undefined,
    maxDiscount: needsCap ? num(f.maxDiscount) : undefined,
    buyQty: t === "bogo" ? num(f.buyQty) : undefined,
    getQty: t === "bogo" ? num(f.getQty) : undefined,
    freeItemId: t === "free-item" ? f.freeItemId : undefined,
    freeItemName: t === "free-item" ? f.freeItemName : undefined,
    comboItems: t === "combo" ? f.comboItems : undefined,
    comboPrice: t === "combo" ? num(f.comboPrice) : undefined,
    tier: f.tier,
    customerScope: f.customerScope,
    loyaltyEveryNth: f.customerScope === "repeat" ? num(f.loyaltyEveryNth) : undefined,
    restaurantScope: f.restaurantScope,
    restaurantId: f.restaurantScope === "selected" ? f.restaurantId : undefined,
    zoneIds: f.zoneIds || [],
    applyOn: f.applyOn,
    itemIds: f.applyOn === "items" ? f.itemIds : [],
    categoryIds: f.applyOn === "categories" ? f.categoryIds : [],
    minOrderValue: num(f.minOrderValue),
    paymentMethods: f.paymentMethods,
    daysOfWeek: f.daysOfWeek,
    startTime: f.startTime || undefined,
    endTime: f.endTime || undefined,
    autoApply: Boolean(f.autoApply),
    usageLimit: num(f.usageLimit),
    perUserLimit: num(f.perUserLimit),
    startDate: f.startDate || undefined,
    endDate: f.endDate || undefined,
  }
}

/** Client side checks (the server validates again). Returns an error string or "". */
export const validateOfferForm = (f, { restaurantMode = false } = {}) => {
  if (!String(f.couponCode || "").trim()) return "Coupon code is required"
  if (!/^[A-Za-z0-9_-]{3,30}$/.test(f.couponCode.trim())) return "Coupon code must be 3-30 letters, numbers, - or _"
  const t = f.discountType
  if (t === "percentage" && !(Number(f.discountValue) > 0 && Number(f.discountValue) <= 100)) return "Percentage must be between 1 and 100"
  if (t === "flat-price" && !(Number(f.discountValue) > 0)) return "Discount amount must be greater than 0"
  if (t === "percentage" && f.maxDiscount === "") return "Max discount is required for percentage offers"
  if (t === "cashback") {
    if (!(Number(f.discountValue) > 0)) return "Cashback value must be greater than 0"
    if (f.cashbackMode === "percentage" && f.maxDiscount === "") return "Max cashback is required for percentage cashback"
  }
  if (t === "bogo" && (!(Number(f.buyQty) >= 1) || !(Number(f.getQty) >= 1))) return "Buy and Get quantities must be at least 1"
  if (t === "free-item" && !f.freeItemId) return "Select the free item"
  if (t === "combo") {
    if (f.comboItems.length < 2) return "Add at least 2 items to the combo"
    if (f.comboPrice === "" || Number(f.comboPrice) < 0) return "Enter the combo price"
  }
  if (f.customerScope === "repeat" && !(Number(f.loyaltyEveryNth) >= 2)) return "Enter 'every Nth order' (2 or more)"
  if (f.applyOn === "items" && f.itemIds.length === 0) return "Select at least one item"
  if (f.applyOn === "categories" && f.categoryIds.length === 0) return "Select at least one category"
  if (!restaurantMode && f.restaurantScope === "selected" && !f.restaurantId) return "Please select a restaurant"
  if ((f.startTime || f.endTime) && !(f.startTime && f.endTime)) return "Enter both start and end time"
  if (f.startDate && f.endDate && f.startDate > f.endDate) return "Start date must be before end date"
  return ""
}

export const describeOfferValue = (o) => {
  const v = Number(o.discountValue) || 0
  switch (o.discountType) {
    case "percentage": return `${v}% OFF${Number(o.maxDiscount) ? ` (up to ₹${Number(o.maxDiscount)})` : ""}`
    case "flat-price": return `₹${v} OFF`
    case "free-delivery": return "Free delivery"
    case "bogo": return `Buy ${o.buyQty || 1} Get ${o.getQty || 1} free`
    case "free-item": return `Free ${o.freeItemName || "item"}`
    case "combo": return `Combo ₹${Number(o.comboPrice) || 0}`
    case "cashback": return o.cashbackMode === "flat" ? `₹${v} cashback` : `${v}% cashback${Number(o.maxDiscount) ? ` (up to ₹${Number(o.maxDiscount)})` : ""}`
    default: return `${v}`
  }
}

export const describeOfferConditions = (o) => {
  const parts = []
  if (o.customerScope === "first-time") parts.push("First order")
  if (o.customerScope === "referred") parts.push("Referred new users")
  if (o.customerScope === "repeat") parts.push(`Every ${o.loyaltyEveryNth}th order`)
  if (Number(o.minOrderValue) > 0) parts.push(`Min ₹${Number(o.minOrderValue)}`)
  if ((o.paymentMethods || []).length) parts.push(o.paymentMethods.join("/"))
  if ((o.daysOfWeek || []).length) parts.push(o.daysOfWeek.map((d) => DAY_OPTIONS[d]).join(","))
  if (o.startTime && o.endTime) parts.push(`${o.startTime}-${o.endTime}`)
  if (o.autoApply) parts.push("Auto-apply")
  return parts
}

export const tierMeta = (tier) => TIER_OPTIONS.find((t) => t.value === (tier || "all")) || TIER_OPTIONS[0]

export const normalizeList = (res, ...keys) => {
  const d = res?.data?.data ?? res?.data ?? {}
  for (const k of keys) if (Array.isArray(d?.[k])) return d[k]
  return Array.isArray(d) ? d : []
}
