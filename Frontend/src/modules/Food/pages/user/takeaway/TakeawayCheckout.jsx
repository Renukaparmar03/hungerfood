import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Link, useNavigate } from "react-router-dom"
import { AnimatePresence, motion } from "framer-motion"
import {
  ArrowLeft,
  CalendarClock,
  Check,
  ChevronRight,
  Clock,
  FileText,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Store,
  Timer,
  Wallet,
  X,
  Zap,
} from "lucide-react"
import { toast } from "sonner"
import AnimatedPage from "@food/components/user/AnimatedPage"
import { TakeawayEmptyIllustration } from "@food/components/user/takeaway/TakeawayUnavailableState"
import { adminAPI, orderAPI, takeawayAPI, userAPI } from "@food/api"
import { useProfile } from "@food/context/ProfileContext"
import { initRazorpayPayment } from "@food/utils/razorpay"
import { getCompanyNameAsync } from "@food/utils/businessSettings"
import { takeawayCartActions, useTakeawayCart } from "@food/utils/takeawayCart"
import { foodImages } from "@food/constants/images"

const SLOT_STEP_MIN = 15
const RUPEE_SYMBOL = "₹"
const DEFAULT_CONFIG = {
  instantMinMinutes: 25,
  instantMaxMinutes: 30,
  laterMinMinutes: 60,
  laterMaxMinutes: 180,
}

const fmtTime = (d) =>
  new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })

/** Pickup-later slots: every 15 min, between laterMin and laterMax minutes from now. */
function buildSlots(config) {
  const now = Date.now()
  const min = now + config.laterMinMinutes * 60000
  const max = now + config.laterMaxMinutes * 60000
  const step = SLOT_STEP_MIN * 60000
  const slots = []
  for (let t = Math.ceil(min / step) * step; t <= max - 60000; t += step) slots.push(new Date(t))
  return slots
}

export default function TakeawayCheckout() {
  const navigate = useNavigate()
  const cart = useTakeawayCart()
  const { userProfile } = useProfile()
  const [config, setConfig] = useState(DEFAULT_CONFIG)
  const [mode, setMode] = useState("instant")
  const [slotIso, setSlotIso] = useState("")
  const [pricing, setPricing] = useState(null)
  const [pricingError, setPricingError] = useState("")
  const [loadingPricing, setLoadingPricing] = useState(false)
  const [feeSettings, setFeeSettings] = useState({
    platformFee: 0,
    packagingFee: 0,
    gstRate: 0,
    gstOnPlatformFee: 0,
    gstOnPackagingFee: 0,
  })
  const [placing, setPlacing] = useState(false)
  const [slotTick, setSlotTick] = useState(0)
  const [paymentMethod, setPaymentMethod] = useState("razorpay") // "razorpay" | "wallet"
  const [walletBalance, setWalletBalance] = useState(0)
  const [loadingWallet, setLoadingWallet] = useState(false)
  const [showPaymentSheet, setShowPaymentSheet] = useState(false)
  const [showBillDetails, setShowBillDetails] = useState(true)
  const [showGstModal, setShowGstModal] = useState(false)
  const [companyName, setCompanyName] = useState("Hunger")
  const placingRef = useRef(false)

  useEffect(() => {
    takeawayAPI
      .getConfig()
      .then((res) => res?.data?.data && setConfig({ ...DEFAULT_CONFIG, ...res.data.data }))
      .catch(() => {})
    getCompanyNameAsync()
      .then((name) => {
        if (name) setCompanyName(name)
      })
      .catch(() => {})
  }, [])

  // Fetch public fee settings (exact same source as Cart.jsx) so actual
  // Platform Fee, Packaging Charges, and GST always show accurately.
  useEffect(() => {
    let alive = true
    const fetchFeeSettings = async () => {
      try {
        const response = await adminAPI.getPublicFeeSettings()
        const fs = response?.data?.data?.feeSettings
        if (alive && response?.data?.success && fs) {
          setFeeSettings({
            platformFee: Number(fs.platformFee ?? 0) || 0,
            packagingFee: Number(fs.packagingFee ?? 0) || 0,
            gstRate: Number(fs.gstRate ?? 0) || 0,
            gstOnPlatformFee: Number(fs.gstOnPlatformFee ?? 0) || 0,
            gstOnPackagingFee: Number(fs.gstOnPackagingFee ?? 0) || 0,
          })
        }
      } catch {
        // Server calculateOrder pricing will still apply when available
      }
    }
    fetchFeeSettings()
    const intervalId = setInterval(fetchFeeSettings, 30000)
    return () => {
      alive = false
      clearInterval(intervalId)
    }
  }, [])

  // Fetch user wallet balance (exact same API as Cart.jsx)
  useEffect(() => {
    let alive = true
    const fetchWallet = async () => {
      try {
        setLoadingWallet(true)
        const response = await userAPI.getWallet()
        if (alive && response?.data?.success && response?.data?.data?.wallet) {
          setWalletBalance(Number(response.data.data.wallet.balance) || 0)
        }
      } catch {
        if (alive) setWalletBalance(0)
      } finally {
        if (alive) setLoadingWallet(false)
      }
    }
    fetchWallet()
    return () => {
      alive = false
    }
  }, [])

  // Keep the slot list fresh while the page is open (window moves with the clock).
  useEffect(() => {
    const id = setInterval(() => setSlotTick((n) => n + 1), 60000)
    return () => clearInterval(id)
  }, [])

  const slots = useMemo(() => buildSlots(config), [config, slotTick])
  useEffect(() => {
    if (mode === "later" && (!slotIso || !slots.some((s) => s.toISOString() === slotIso))) {
      setSlotIso(slots[0]?.toISOString() || "")
    }
  }, [mode, slots, slotIso])

  const orderItems = useMemo(
    () =>
      cart.items.map((i) => ({
        itemId: i.itemId,
        name: i.name,
        price: i.price,
        originalPrice: i.price,
        variantId: i.variantId || undefined,
        variantName: i.variantName || undefined,
        variantPrice: i.price,
        toppings: i.toppings?.length ? i.toppings : undefined,
        toppingsTotal: Number(i.toppingsTotal) || 0,
        basePrice: Number.isFinite(Number(i.basePrice)) ? Number(i.basePrice) : undefined,
        quantity: i.quantity,
        image: i.image || "",
        isVeg: i.isVeg === true,
      })),
    [cart.items],
  )

  // Server-calculated bill (fulfillmentType: takeaway => zero delivery fee & delivery GST).
  useEffect(() => {
    if (!cart.restaurant?.id || orderItems.length === 0) {
      setPricing(null)
      setLoadingPricing(false)
      return undefined
    }
    let alive = true
    setLoadingPricing(true)
    orderAPI
      .calculateOrder({ items: orderItems, restaurantId: cart.restaurant.id, fulfillmentType: "takeaway" })
      .then((res) => {
        if (!alive) return
        setPricing(res?.data?.data?.pricing || null)
        setPricingError("")
      })
      .catch((err) => alive && setPricingError(err?.response?.data?.message || "Could not calculate the bill"))
      .finally(() => alive && setLoadingPricing(false))
    return () => {
      alive = false
    }
  }, [cart.restaurant?.id, orderItems])

  // Split toppings onto their own line, matching Cart.jsx billing exactly.
  const toppingsBillTotal = useMemo(
    () =>
      cart.items.reduce(
        (sum, item) => sum + (Number(item.toppingsTotal) || 0) * (Number(item.quantity) || 1),
        0,
      ),
    [cart.items],
  )

  if (cart.items.length === 0) {
    return (
      <AnimatedPage className="relative min-h-screen overflow-hidden bg-[#fffafd] dark:bg-[#0a0a0a] flex flex-col">
        <header className="relative z-10 max-w-3xl w-full mx-auto px-4 pt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate("/food/user/takeaway", { replace: true })}
            aria-label="Back"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 dark:bg-zinc-900 text-primary shadow-sm border border-gray-100 dark:border-zinc-800"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-lg font-semibold text-gray-800 dark:text-white">Take Away Checkout</h1>
        </header>
        <div className="flex-1 flex flex-col items-center justify-center px-6 py-10 text-center">
          <TakeawayEmptyIllustration className="w-56 sm:w-64 h-auto" />
          <h2 className="mt-3 text-xl font-bold text-gray-900 dark:text-white">
            Your Cart is <span className="text-[#c2185b] dark:text-[#F76208]">Empty!</span>
          </h2>
          <p className="mt-2 max-w-xs text-sm text-gray-500 dark:text-gray-400">
            Add delicious dishes from a take away restaurant to place your self-pickup order.
          </p>
          <Link
            to="/food/user/takeaway"
            replace
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3 text-sm font-bold text-white shadow-md hover:brightness-105 active:scale-95 transition"
          >
            <ShoppingBag className="h-4 w-4" />
            Browse Take Away Restaurants
          </Link>
        </div>
      </AnimatedPage>
    )
  }

  // Exact Cart.jsx billing variables (excluding all delivery-related fees).
  // Uses server pricing when loaded, falling back to public feeSettings so
  // real Platform Fee, Packaging Charges, and GST never flash as ₹0.00.
  const subtotal = Number(pricing?.subtotal ?? cart.subtotal) || 0
  const itemsOnlyTotal = Math.max(0, subtotal - toppingsBillTotal)
  const platformFee = pricing != null ? Number(pricing.platformFee ?? 0) : Number(feeSettings.platformFee ?? 0)
  const packagingFee = pricing != null ? Number(pricing.packagingFee ?? 0) : Number(feeSettings.packagingFee ?? 0)
  const gstOnItemTotal =
    pricing?.taxBreakdown?.itemTax != null
      ? Number(pricing.taxBreakdown.itemTax)
      : subtotal * ((Number(feeSettings.gstRate) || 0) / 100)
  const gstOnPlatformFee =
    pricing?.taxBreakdown?.platformTax != null
      ? Number(pricing.taxBreakdown.platformTax)
      : platformFee * ((Number(feeSettings.gstOnPlatformFee) || 0) / 100)
  const gstOnPackagingFee =
    pricing?.taxBreakdown?.packagingTax != null
      ? Number(pricing.taxBreakdown.packagingTax)
      : packagingFee * ((Number(feeSettings.gstOnPackagingFee) || 0) / 100)
  const gstCharges =
    pricing != null
      ? Number(pricing.tax ?? 0)
      : Math.round(gstOnItemTotal + gstOnPlatformFee + gstOnPackagingFee)
  const discount = Number(pricing?.discount) || 0
  const totalBeforeDiscount = subtotal + platformFee + packagingFee + gstCharges
  const total =
    pricing?.total != null
      ? Number(pricing.total)
      : Math.max(0, totalBeforeDiscount - discount)

  const customerName = userProfile?.name || ""
  const customerPhone = userProfile?.phone || ""

  const placeOrder = async () => {
    if (placingRef.current) return
    if (mode === "later" && !slotIso) {
      toast.error("Please choose a pickup time")
      return
    }
    if (paymentMethod === "wallet" && walletBalance < total) {
      toast.error(
        `Insufficient wallet balance. Required: ${RUPEE_SYMBOL}${total.toFixed(2)}, Available: ${RUPEE_SYMBOL}${walletBalance.toFixed(2)}`,
      )
      return
    }
    const finalPricing = {
      subtotal: Number(pricing?.subtotal ?? subtotal) || 0,
      tax: Number(pricing?.tax ?? gstCharges) || 0,
      packagingFee: Number(pricing?.packagingFee ?? packagingFee) || 0,
      deliveryFee: 0,
      platformFee: Number(pricing?.platformFee ?? platformFee) || 0,
      discount: Number(pricing?.discount ?? discount) || 0,
      total: Number(pricing?.total ?? total) || 0,
    }
    if (finalPricing.total <= 0 && cart.items.length > 0) {
      toast.error(pricingError || "Could not calculate your bill. Please try again.")
      return
    }
    placingRef.current = true
    setPlacing(true)
    try {
      const payload = {
        items: orderItems,
        restaurantId: cart.restaurant.id,
        restaurantName: cart.restaurant.name,
        fulfillmentType: "takeaway",
        takeaway: mode === "later" ? { mode, pickupAt: slotIso } : { mode },
        paymentMethod,
        customerName,
        customerPhone,
        pricing: finalPricing,
      }
      const res = await orderAPI.createOrder(payload)
      const data = res?.data?.data || {}
      const { order, razorpay } = data
      const orderId = order?._id || order?.id || order?.orderMongoId
      if (!orderId) throw new Error(res?.data?.message || "Could not place the order")

      // Wallet payment flow (already paid & deducted atomically by backend)
      if (paymentMethod === "wallet") {
        takeawayCartActions.clear()
        window.dispatchEvent(new CustomEvent("order-placed", { detail: { order } }))
        userAPI
          .getWallet()
          .then((wRes) => {
            if (wRes?.data?.success && wRes?.data?.data?.wallet) {
              setWalletBalance(Number(wRes.data.data.wallet.balance) || 0)
            }
          })
          .catch(() => {})
        toast.success("Order placed with Wallet payment! Waiting for the restaurant to accept.")
        navigate(`/food/user/takeaway/order/${orderId}`, { replace: true })
        return
      }

      if (!razorpay?.orderId || !razorpay?.key) {
        throw new Error("Payment gateway is not available. Please try again.")
      }

      const resolvedCompany = await getCompanyNameAsync()
      let handled = false
      const dropUnpaid = async (reason) => {
        try {
          await orderAPI.cancelOrder(orderId, { reason })
        } catch {
          // an unpaid order is also swept automatically by the server
        }
      }

      await initRazorpayPayment({
        key: razorpay.key,
        amount: razorpay.amount,
        currency: razorpay.currency || "INR",
        order_id: razorpay.orderId,
        name: resolvedCompany,
        description: `Take away order - ₹${(razorpay.amount / 100).toFixed(2)}`,
        prefill: {
          name: customerName,
          email: userProfile?.email || "",
          contact: String(customerPhone).replace(/\D/g, "").slice(-10),
        },
        notes: { orderId, restaurantId: cart.restaurant.id, fulfillmentType: "takeaway" },
        handler: async (response) => {
          handled = true
          try {
            const verify = await orderAPI.verifyPayment({
              orderId,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            })
            if (!verify?.data?.success) throw new Error(verify?.data?.message || "Payment verification failed")
            takeawayCartActions.clear()
            window.dispatchEvent(new CustomEvent("order-placed", { detail: { order } }))
            toast.success("Order placed! Waiting for the restaurant to accept.")
            navigate(`/food/user/takeaway/order/${orderId}`, { replace: true })
          } catch (err) {
            toast.error(err?.response?.data?.message || err?.message || "Payment verification failed. Contact support if money was deducted.")
            placingRef.current = false
            setPlacing(false)
          }
        },
        onError: async (err) => {
          if (handled) return
          handled = true
          await dropUnpaid("Payment failed or was not completed")
          if (err?.code === "PAYMENT_CANCELLED" || err?.message === "PAYMENT_CANCELLED") {
            toast.info("Payment cancelled. No order has been placed.")
          } else {
            toast.error(err?.description || err?.message || "Payment failed. Please try again.")
          }
          placingRef.current = false
          setPlacing(false)
        },
        onClose: async () => {
          if (handled) return
          handled = true
          await dropUnpaid("User closed payment gateway without paying")
          toast.info("Payment was not completed. No order has been placed.")
          placingRef.current = false
          setPlacing(false)
        },
      })
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || "Could not place the order")
      placingRef.current = false
      setPlacing(false)
    }
  }

  return (
    <AnimatedPage className="min-h-screen bg-[#f5f5f7] dark:bg-[#0a0a0a] pb-36">
      {/* Sticky Header */}
      <div className="sticky top-0 z-20 border-b border-gray-100 dark:border-zinc-800 bg-white/95 dark:bg-[#141414]/95 backdrop-blur-md px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() =>
                navigate(
                  cart.restaurant?.id ? `/food/user/takeaway/${cart.restaurant.id}` : "/food/user/takeaway",
                  { replace: true },
                )
              }
              aria-label="Back"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 dark:border-zinc-700 bg-white dark:bg-[#1a1a1a] text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-zinc-800 transition"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-semibold text-gray-800 dark:text-white leading-tight truncate">
                Take Away Checkout
              </h1>
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{cart.restaurant?.name}</p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary">
            <ShoppingBag className="h-3 w-3" /> Self Pickup
          </span>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
        {/* Restaurant Pickup Banner */}
        <section className="flex items-center gap-3 rounded-2xl border border-gray-100 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] p-3.5 sm:p-4 shadow-sm">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Store className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm sm:text-base font-bold text-gray-900 dark:text-white">
              {cart.restaurant?.name}
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Pick up directly from the restaurant counter
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
            Pickup Only
          </span>
        </section>

        {/* Cart Items */}
        <section className="rounded-2xl border border-gray-100 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] p-4 sm:p-5 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white">
              Your Items ({cart.itemCount})
            </h2>
            <Link
              to={`/food/user/takeaway/${cart.restaurant?.id}`}
              className="rounded-full bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary/15 transition"
            >
              + Add more
            </Link>
          </div>

          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {cart.items.map((i) => (
              <div key={i.lineId} className="flex items-center gap-3 py-3">
                <img
                  src={i.image || foodImages[0]}
                  alt={i.name}
                  className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 rounded-xl object-cover bg-gray-100 dark:bg-zinc-800"
                  onError={(e) => {
                    e.currentTarget.onerror = null
                    e.currentTarget.src = foodImages[0]
                  }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                        i.isVeg ? "border-green-600" : "border-red-600"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${i.isVeg ? "bg-green-600" : "bg-red-600"}`} />
                    </span>
                    <p className="truncate text-sm font-bold text-gray-900 dark:text-white">{i.name}</p>
                  </div>
                  {(i.variantName || i.toppings?.length > 0) && (
                    <p className="mt-0.5 truncate text-[11px] text-gray-500 dark:text-gray-400">
                      {[i.variantName, ...(i.toppings || []).map((t) => t.name)].filter(Boolean).join(", ")}
                    </p>
                  )}
                  <p className="mt-0.5 text-xs font-semibold text-gray-700 dark:text-gray-300">
                    {RUPEE_SYMBOL}{(Number(i.price) * Number(i.quantity)).toFixed(2)}
                  </p>
                </div>

                <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary bg-primary/5 dark:bg-primary/15 px-1.5 py-0.5">
                  <button
                    type="button"
                    aria-label="Remove one"
                    onClick={() => takeawayCartActions.setQuantity(i.lineId, i.quantity - 1)}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-primary hover:bg-primary/10 active:scale-90"
                  >
                    <Minus className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                  <span className="min-w-[16px] text-center text-xs font-bold text-primary">{i.quantity}</span>
                  <button
                    type="button"
                    aria-label="Add one"
                    onClick={() => takeawayCartActions.setQuantity(i.lineId, i.quantity + 1)}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-primary hover:bg-primary/10 active:scale-90"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Pickup Timing Selection */}
        <section className="rounded-2xl border border-gray-100 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] p-4 sm:p-5 shadow-sm">
          <h2 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white mb-3">
            When will you pick it up?
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMode("instant")}
              className={`relative rounded-2xl border-2 p-3.5 text-left transition ${
                mode === "instant"
                  ? "border-primary bg-primary/5 dark:bg-primary/12"
                  : "border-gray-200 dark:border-zinc-700 hover:border-gray-300 dark:hover:border-zinc-600"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <Zap className="h-4 w-4 text-primary fill-primary/20" />
                  Instant Pickup
                </span>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                    mode === "instant"
                      ? "border-primary bg-primary text-white"
                      : "border-gray-300 dark:border-zinc-600"
                  }`}
                >
                  {mode === "instant" && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
              </div>
              <span className="mt-1.5 block text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                Ready in {config.instantMinMinutes}–{config.instantMaxMinutes} minutes. Reach the restaurant on time.
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMode("later")}
              className={`relative rounded-2xl border-2 p-3.5 text-left transition ${
                mode === "later"
                  ? "border-primary bg-primary/5 dark:bg-primary/12"
                  : "border-gray-200 dark:border-zinc-700 hover:border-gray-300 dark:hover:border-zinc-600"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-gray-900 dark:text-white">
                  <CalendarClock className="h-4 w-4 text-primary" />
                  Pickup Later
                </span>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                    mode === "later"
                      ? "border-primary bg-primary text-white"
                      : "border-gray-300 dark:border-zinc-600"
                  }`}
                >
                  {mode === "later" && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
              </div>
              <span className="mt-1.5 block text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                Schedule between {Math.round((config.laterMinMinutes / 60) * 10) / 10}–
                {Math.round((config.laterMaxMinutes / 60) * 10) / 10} hrs from now.
              </span>
            </button>
          </div>

          {mode === "later" && (
            <div className="mt-3.5">
              {slots.length === 0 ? (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">
                  No pickup slots available right now.
                </p>
              ) : (
                <>
                  <p className="text-xs font-semibold text-gray-700 dark:text-gray-300 mb-2">Choose pickup slot</p>
                  <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-1">
                    {slots.map((s) => {
                      const iso = s.toISOString()
                      const selected = slotIso === iso
                      return (
                        <button
                          key={iso}
                          type="button"
                          onClick={() => setSlotIso(iso)}
                          className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
                            selected
                              ? "border-primary bg-primary text-white shadow-sm"
                              : "border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900 text-gray-700 dark:text-gray-300 hover:border-primary/40"
                          }`}
                        >
                          {s.toLocaleDateString("en-IN", { weekday: "short" })}, {fmtTime(s)}
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          <p className="mt-3.5 flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200/70 dark:border-amber-900/40 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            <Timer className="h-4 w-4 shrink-0 mt-px" />
            <span>
              Once placed, a take away order cannot be cancelled. Uncollected orders are non-refundable.
            </span>
          </p>
        </section>

        {/* Bill Details — exact Cart.jsx design & lines (excluding all delivery items) */}
        <section className="bg-white dark:bg-[#1a1a1a] px-4 sm:px-5 py-5 rounded-2xl shadow-sm border border-gray-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setShowBillDetails((prev) => !prev)}
            className="flex items-center justify-between w-full"
          >
            <div className="flex items-center gap-3 sm:gap-4">
              <FileText className="h-5 w-5 text-gray-500 dark:text-gray-400" />
              <div className="text-left">
                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                  <span className="text-base text-green-600 dark:text-green-500 font-bold tracking-wide">
                    To Pay
                  </span>
                  <span className="text-base font-bold text-green-600 dark:text-green-500">
                    {RUPEE_SYMBOL}{total.toFixed(2)}
                  </span>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {loadingPricing ? "Calculating exact charges…" : "Incl. taxes and charges"}
                </p>
              </div>
            </div>
            <ChevronRight
              className={`h-5 w-5 text-gray-400 transition-transform ${showBillDetails ? "rotate-90" : ""}`}
            />
          </button>

          {showBillDetails && (
            <div className="mt-4 pt-4 border-t border-dashed border-gray-200 dark:border-zinc-800 space-y-3">
              {pricingError && (
                <p className="rounded-lg bg-red-50 dark:bg-red-950/35 px-3 py-2 text-xs text-red-600 dark:text-red-400">
                  {pricingError}
                </p>
              )}

              <div className="flex justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Item Total</span>
                <span className="text-gray-800 dark:text-gray-200 font-medium">
                  {RUPEE_SYMBOL}{itemsOnlyTotal.toFixed(2)}
                </span>
              </div>

              {toppingsBillTotal > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span className="text-gray-600 dark:text-gray-400">Toppings</span>
                    <span className="text-gray-800 dark:text-gray-200 font-medium">
                      {RUPEE_SYMBOL}{toppingsBillTotal.toFixed(2)}
                    </span>
                  </div>
                  <div className="ml-1 border-l-2 border-gray-100 dark:border-zinc-800 pl-2 space-y-0.5">
                    {cart.items
                      .filter((item) => Array.isArray(item.toppings) && item.toppings.length > 0)
                      .map((item) =>
                        item.toppings.map((topping) => (
                          <div
                            key={`${item.lineId}-${topping.id}`}
                            className="flex justify-between text-[11px] text-gray-500 dark:text-gray-400"
                          >
                            <span className="truncate pr-2">
                              {topping.name}
                              {item.name ? ` · ${item.name}` : ""}
                              {(item.quantity || 1) > 1 ? ` × ${item.quantity}` : ""}
                            </span>
                            <span className="shrink-0">
                              {RUPEE_SYMBOL}{((Number(topping.price) || 0) * (item.quantity || 1)).toFixed(2)}
                            </span>
                          </div>
                        )),
                      )}
                  </div>
                </div>
              )}

              <div className="flex justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Platform Fee</span>
                <span className="text-gray-800 dark:text-gray-200 font-medium">
                  {RUPEE_SYMBOL}{platformFee.toFixed(2)}
                </span>
              </div>

              <div className="flex justify-between text-sm">
                <span className="text-gray-600 dark:text-gray-400">Packaging Charges</span>
                <span className="text-gray-800 dark:text-gray-200 font-medium">
                  {RUPEE_SYMBOL}{packagingFee.toFixed(2)}
                </span>
              </div>

              <div className="flex justify-between text-sm">
                <button
                  type="button"
                  onClick={() => setShowGstModal(true)}
                  className="text-gray-600 dark:text-gray-400 border-b border-dashed border-gray-400 cursor-pointer"
                >
                  GST
                </button>
                <span className="text-gray-800 dark:text-gray-200 font-medium">
                  {RUPEE_SYMBOL}{gstCharges.toFixed(2)}
                </span>
              </div>

              {discount > 0 && (
                <div className="flex justify-between text-sm text-primary font-medium">
                  <span>Discount</span>
                  <span>-{RUPEE_SYMBOL}{discount.toFixed(2)}</span>
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-dashed border-gray-200 dark:border-zinc-800 text-base font-bold text-gray-900 dark:text-white">
                <span>To Pay</span>
                <span>{RUPEE_SYMBOL}{total.toFixed(2)}</span>
              </div>
            </div>
          )}
        </section>

        {/* Security note */}
        <p className="flex items-center gap-2 rounded-2xl border border-gray-100 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] px-4 py-3 text-xs font-medium text-gray-500 dark:text-gray-400 shadow-sm">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          Cash on delivery is not available for take away. Restaurant has {config.acceptTimeoutMinutes || 5} mins to accept, else you are refunded automatically.
        </p>
      </div>

      {/* Bottom Sticky - exact Cart.jsx Paying With + Place Order bar */}
      <div
        className="bg-white dark:bg-[#1a1a1a] border-t border-gray-100 dark:border-zinc-800 shadow-[0_-8px_24px_rgba(0,0,0,0.08)] z-30 flex-shrink-0 fixed bottom-0 left-0 right-0"
        style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        <div className="max-w-7xl mx-auto px-4 md:px-6 py-3 md:py-4">
          <div className="w-full max-w-lg md:max-w-3xl mx-auto flex items-stretch gap-3">
            {/* Pay Using (left) */}
            <button
              type="button"
              onClick={() => setShowPaymentSheet(true)}
              className="flex flex-1 min-w-0 items-center justify-between gap-2 p-2 bg-gray-50 dark:bg-[#222222] rounded-xl border border-gray-100 dark:border-zinc-800 cursor-pointer hover:bg-gray-100 dark:hover:bg-[#282828] active:scale-[0.98] transition-all duration-200 shadow-sm text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-primary/10 dark:bg-primary/20 flex items-center justify-center flex-shrink-0">
                  {paymentMethod === "wallet" ? (
                    <Wallet className="h-5 w-5 text-primary" />
                  ) : (
                    <Zap className="h-5 w-5 text-primary" />
                  )}
                </div>
                <div className="leading-tight min-w-0">
                  <p className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-gray-400 font-bold opacity-80">
                    PAYING WITH
                  </p>
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-gray-800 dark:text-gray-100 truncate">
                      {paymentMethod === "wallet" ? "Wallet" : "Online"}
                    </p>
                    {paymentMethod === "wallet" && (
                      <p className="text-[10px] text-green-600 dark:text-green-400 font-bold bg-green-50 dark:bg-green-900/20 px-1 rounded">
                        {RUPEE_SYMBOL}{walletBalance.toFixed(0)}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-0.5 text-primary font-bold text-[11px] uppercase tracking-widest bg-primary/5 dark:bg-primary/10 px-1.5 sm:px-2.5 py-1 rounded-lg">
                <span className="hidden sm:inline">CHANGE</span> <ChevronRight className="h-3.5 w-3.5" />
              </div>
            </button>

            {/* Place Order Button (right) */}
            <button
              type="button"
              onClick={placeOrder}
              disabled={placing}
              className="flex-1 min-w-0 bg-primary hover:brightness-105 text-white px-3 sm:px-5 h-auto min-h-12 md:min-h-14 rounded-2xl font-bold shadow-lg shadow-primary/30 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-between transition-transform active:scale-[0.98]"
            >
              <div className="text-left flex flex-col justify-center border-r-[1.5px] border-white/20 pr-3 shrink-0">
                <span className="text-xs md:text-sm font-semibold text-white/90">
                  {RUPEE_SYMBOL}{total.toFixed(2)}
                </span>
                <span className="text-[9px] md:text-[10px] uppercase font-bold tracking-wider text-white/80 mt-[-2px]">
                  Total
                </span>
              </div>
              <div className="flex items-center gap-1 mx-auto text-sm md:text-lg tracking-wide whitespace-nowrap">
                {placing ? "Processing..." : "Place Order"}
                <ChevronRight className="h-4 w-4 md:h-5 md:w-5" />
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Payment Method Bottom Sheet — exact Cart.jsx style (Online + Quick Wallet) */}
      {typeof window !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {showPaymentSheet && (
              <>
                <motion.div
                  key="takeaway-pay-backdrop"
                  className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-[10020]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  onClick={() => setShowPaymentSheet(false)}
                />
                <motion.div
                  key="takeaway-pay-sheet"
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={{ type: "spring", damping: 28, stiffness: 320 }}
                  className="fixed bottom-0 left-0 right-0 md:mx-auto md:max-w-xl md:bottom-6 md:rounded-3xl z-[10021] bg-white dark:bg-[#1a1a1a] rounded-t-3xl shadow-2xl px-5 pt-3 pb-[max(env(safe-area-inset-bottom,0px),20px)] max-h-[80vh] flex flex-col border border-gray-100 dark:border-zinc-800"
                >
                  {/* Drag handle */}
                  <div className="w-10 h-1 bg-gray-200 dark:bg-zinc-700 rounded-full mx-auto mb-5" />

                  <div className="flex items-center justify-between mb-5">
                    <div>
                      <h2 className="text-xl font-extrabold text-gray-900 dark:text-white leading-none">
                        Payment Method
                      </h2>
                      <p className="text-[11px] font-bold text-gray-400 uppercase tracking-tighter mt-1">
                        Select how you want to pay
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowPaymentSheet(false)}
                      aria-label="Close"
                      className="w-8 h-8 flex items-center justify-center bg-gray-100 dark:bg-zinc-800 rounded-full hover:bg-gray-200 dark:hover:bg-zinc-700 transition-colors"
                    >
                      <X className="w-4 h-4 text-gray-500" />
                    </button>
                  </div>

                  <div className="space-y-3 overflow-y-auto pr-1 pb-2 flex-1 min-h-0">
                    {[
                      {
                        id: "razorpay",
                        name: "Online Payment",
                        description: "UPI, Cards, Netbanking",
                        icon: <Zap className="w-5 h-5" />,
                        color: "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400",
                        badge: "SECURE",
                      },
                      {
                        id: "wallet",
                        name: "Quick Wallet",
                        description: "Pay from your wallet",
                        icon: <Wallet className="w-5 h-5" />,
                        color: "bg-blue-50 text-blue-600 dark:bg-blue-900/40 dark:text-blue-400",
                        subInfo: loadingWallet ? "Checking..." : `Bal: ${RUPEE_SYMBOL}${walletBalance.toFixed(0)}`,
                        disabled: !loadingWallet && walletBalance < total,
                        disabledText: `Low Balance (Bal: ${RUPEE_SYMBOL}${walletBalance.toFixed(0)})`,
                      },
                    ].map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          if (!option.disabled) {
                            setPaymentMethod(option.id)
                            setShowPaymentSheet(false)
                          }
                        }}
                        className={`w-full flex items-center justify-between p-4 rounded-2xl border-2 transition-all duration-300 ${
                          paymentMethod === option.id
                            ? "border-primary bg-primary shadow-lg shadow-primary/30"
                            : "border-gray-100 dark:border-zinc-800 bg-white dark:bg-[#222222] hover:border-primary/30 shadow-sm"
                        } ${option.disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer active:scale-[0.98]"}`}
                      >
                        <div className="flex items-center gap-4">
                          <div
                            className={`w-11 h-11 rounded-xl flex items-center justify-center transition-all duration-300 ${
                              paymentMethod === option.id ? "bg-white/20 text-white" : option.color
                            }`}
                          >
                            {option.icon}
                          </div>
                          <div className="text-left">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-sm font-black tracking-tight leading-none ${
                                  paymentMethod === option.id ? "text-white" : "text-gray-900 dark:text-gray-100"
                                }`}
                              >
                                {option.name}
                              </span>
                              {option.badge && (
                                <span
                                  className={`text-[8px] font-black px-1.5 py-0.5 rounded-full shadow-sm tracking-wider ${
                                    paymentMethod === option.id
                                      ? "bg-white/20 text-white"
                                      : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                                  }`}
                                >
                                  {option.badge}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <p
                                className={`text-[11px] font-bold ${
                                  paymentMethod === option.id ? "text-white/80" : "text-gray-400"
                                }`}
                              >
                                {option.description}
                              </p>
                              {option.subInfo && !option.disabled && (
                                <>
                                  <span
                                    className={`w-1 h-1 rounded-full ${
                                      paymentMethod === option.id ? "bg-white/40" : "bg-orange-300 dark:bg-orange-700"
                                    }`}
                                  />
                                  <p
                                    className={`text-[10px] font-black uppercase tracking-tighter ${
                                      paymentMethod === option.id ? "text-white" : "text-green-600 dark:text-green-500"
                                    }`}
                                  >
                                    {option.subInfo}
                                  </p>
                                </>
                              )}
                            </div>
                            {option.disabled && (
                              <p className="text-[10px] font-black text-red-500 mt-1 uppercase tracking-wide">
                                {option.disabledText}
                              </p>
                            )}
                          </div>
                        </div>

                        <div
                          className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                            paymentMethod === option.id
                              ? "bg-white border-white"
                              : "border-gray-200 dark:border-zinc-700"
                          }`}
                        >
                          {paymentMethod === option.id && <Check className="w-3.5 h-3.5 text-primary" strokeWidth={4} />}
                        </div>
                      </button>
                    ))}
                  </div>

                  {!loadingWallet && walletBalance < total && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      <span>Add {RUPEE_SYMBOL}{(total - walletBalance).toFixed(2)} more to unlock Quick Wallet</span>
                      <Link
                        to="/food/user/wallet"
                        onClick={() => setShowPaymentSheet(false)}
                        className="shrink-0 font-bold text-primary hover:underline"
                      >
                        + Add money
                      </Link>
                    </div>
                  )}
                </motion.div>
              </>
            )}
          </AnimatePresence>,
          document.body,
        )}

      {/* GST Breakdown Modal — exact Cart.jsx style (without delivery partner GST) */}
      {typeof window !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {showGstModal && (
              <>
                <motion.div
                  className="fixed inset-0 bg-black/50 z-[10020]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setShowGstModal(false)}
                />
                <motion.div
                  className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[10021] w-[90vw] max-w-[320px] bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl overflow-hidden border border-gray-100 dark:border-zinc-800"
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  transition={{ duration: 0.16 }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="p-5">
                    <p className="text-[13px] text-gray-600 dark:text-gray-400 leading-relaxed mb-4">
                      {companyName} has no role to play in taxes levied by the govt.
                    </p>

                    <div className="space-y-3">
                      <div className="flex justify-between items-center text-[13px]">
                        <span className="text-gray-800 dark:text-gray-200">GST on item total</span>
                        <span className="text-gray-900 dark:text-gray-100 font-medium">
                          {RUPEE_SYMBOL}{gstOnItemTotal.toFixed(2)}
                        </span>
                      </div>

                      {gstOnPackagingFee > 0 && (
                        <div className="flex justify-between items-center text-[13px]">
                          <span className="text-gray-800 dark:text-gray-200">
                            GST on restaurant packaging charges
                          </span>
                          <span className="text-gray-900 dark:text-gray-100 font-medium">
                            {RUPEE_SYMBOL}{gstOnPackagingFee.toFixed(2)}
                          </span>
                        </div>
                      )}

                      {gstOnPlatformFee > 0 && (
                        <div className="flex justify-between items-center text-[13px]">
                          <span className="text-gray-800 dark:text-gray-200">GST on platform fee</span>
                          <span className="text-gray-900 dark:text-gray-100 font-medium">
                            {RUPEE_SYMBOL}{gstOnPlatformFee.toFixed(2)}
                          </span>
                        </div>
                      )}

                      <div className="flex justify-between items-center text-[14px] font-bold pt-3 mt-1 border-t border-gray-100 dark:border-zinc-800">
                        <span className="text-gray-900 dark:text-white">Total</span>
                        <span className="text-gray-900 dark:text-white">
                          {RUPEE_SYMBOL}{gstCharges.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="w-full py-3 text-center text-primary font-semibold text-sm hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors border-t border-gray-100 dark:border-zinc-800"
                    onClick={() => setShowGstModal(false)}
                  >
                    OKAY
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </AnimatedPage>
  )
}
