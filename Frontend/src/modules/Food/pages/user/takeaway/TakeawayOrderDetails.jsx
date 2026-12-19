import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { motion } from "framer-motion"
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  FileText,
  KeyRound,
  Lock,
  Map as MapIcon,
  MapPin,
  Navigation,
  Phone,
  ShoppingBag,
  Store,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react"
import { toast } from "sonner"
import AnimatedPage from "@food/components/user/AnimatedPage"
import TakeawayNavigationMap from "@food/components/user/TakeawayNavigationMap"
import { orderAPI, takeawayAPI } from "@food/api"

const fmtTime = (d) =>
  new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })
const fmtDateTime = (d) =>
  new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })

const STEPS = [
  { key: "placed", label: "Placed" },
  { key: "accepted", label: "Accepted" },
  { key: "ready", label: "Ready" },
  { key: "reached", label: "Reached" },
  { key: "collected", label: "Done" },
]

function stepIndex(status, reached) {
  switch (status) {
    case "created":
      return 0
    case "confirmed":
    case "preparing":
      return reached ? 3 : 1
    case "ready_for_pickup":
      return reached ? 3 : 2
    case "delivered":
      return 4
    default:
      return 0
  }
}

/**
 * Smooth touch/mouse slide-to-confirm control ("Slide when you reach restaurant").
 * Once dragged past 80%, calls `onConfirm()`.
 */
function ReachedSlider({ busy = false, onConfirm }) {
  const trackRef = useRef(null)
  const draggingRef = useRef(false)
  const startXRef = useRef(0)
  const [offset, setOffset] = useState(0)
  const [maxOffset, setMaxOffset] = useState(200)
  const thumbSize = 48

  useEffect(() => {
    const measure = () => {
      if (!trackRef.current) return
      setMaxOffset(Math.max(80, trackRef.current.clientWidth - thumbSize - 8))
    }
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [])

  const progress = maxOffset > 0 ? Math.min(1, offset / maxOffset) : 0

  const handleStart = (clientX) => {
    if (busy) return
    draggingRef.current = true
    startXRef.current = clientX - offset
  }

  const handleMove = (clientX) => {
    if (!draggingRef.current || busy) return
    const next = Math.max(0, Math.min(maxOffset, clientX - startXRef.current))
    setOffset(next)
  }

  const handleEnd = () => {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (offset >= maxOffset * 0.8) {
      setOffset(maxOffset)
      onConfirm?.()
    } else {
      setOffset(0)
    }
  }

  return (
    <div
      ref={trackRef}
      onPointerMove={(e) => handleMove(e.clientX)}
      onPointerUp={handleEnd}
      onPointerCancel={handleEnd}
      onPointerLeave={handleEnd}
      className="relative h-14 w-full select-none overflow-hidden rounded-full border-2 border-primary/25 bg-primary/8 dark:bg-primary/15 p-1 touch-none"
    >
      <div
        className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-primary/15"
        style={{ width: `${Math.max(0, offset + thumbSize + 4)}px` }}
      />
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center pl-10 pr-4 text-xs sm:text-sm font-extrabold tracking-wide text-gray-800 dark:text-white"
        style={{ opacity: Math.max(0, 1 - progress * 1.4) }}
      >
        <span>{busy ? "Unlocking OTP…" : "Slide: I'm Reached"}</span>
      </div>
      <button
        type="button"
        disabled={busy}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId)
          handleStart(e.clientX)
        }}
        style={{ transform: `translateX(${offset}px)` }}
        aria-label="Slide to confirm you reached the restaurant"
        className="relative z-10 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-white shadow-lg shadow-primary/35 cursor-grab active:cursor-grabbing"
      >
        <ChevronRight className="h-6 w-6" strokeWidth={3} />
      </button>
    </div>
  )
}

export default function TakeawayOrderDetails() {
  const { orderId } = useParams()
  const navigate = useNavigate()
  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [showMap, setShowMap] = useState(false)
  const [markingReached, setMarkingReached] = useState(false)
  const [now, setNow] = useState(Date.now())

  const load = useCallback(
    async (force = false) => {
      try {
        const res = await orderAPI.getOrderDetails(orderId, { force })
        const data = res?.data?.data
        const o = data?.order || (data?._id ? data : null)
        if (!o) throw new Error("Order not found")
        setOrder(o)
        setError("")
      } catch (err) {
        setError(err?.response?.data?.message || err?.message || "Could not load this order")
      } finally {
        setLoading(false)
      }
    },
    [orderId],
  )

  useEffect(() => {
    load(true)
    const poll = setInterval(() => load(true), 6000)
    const tick = setInterval(() => setNow(Date.now()), 15000)
    return () => {
      clearInterval(poll)
      clearInterval(tick)
    }
  }, [load])

  const handleMarkReached = async () => {
    if (markingReached) return
    setMarkingReached(true)
    try {
      const res = await takeawayAPI.markReached(orderId)
      const updated = res?.data?.data?.order
      if (updated) setOrder(updated)
      else await load(true)
      toast.success("Pickup OTP unlocked! Show it at the counter.")
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not mark as reached")
      await load(true)
    } finally {
      setMarkingReached(false)
    }
  }

  const restaurant = order?.restaurantId && typeof order.restaurantId === "object" ? order.restaurantId : {}
  const coords = restaurant.location?.coordinates
  const dest = useMemo(
    () =>
      Array.isArray(coords) && coords.length === 2 && Number.isFinite(coords[0]) && Number.isFinite(coords[1])
        ? { lat: coords[1], lng: coords[0], name: restaurant.restaurantName || "Restaurant" }
        : null,
    [coords, restaurant.restaurantName],
  )

  if (loading) {
    return (
      <AnimatedPage className="min-h-screen bg-[#f5f5f7] dark:bg-[#0a0a0a]">
        <div className="max-w-2xl mx-auto p-4 space-y-4">
          <div className="h-12 w-full rounded-2xl bg-white dark:bg-[#1a1a1a] animate-pulse" />
          <div className="h-44 w-full rounded-3xl bg-white dark:bg-[#1a1a1a] animate-pulse" />
          <div className="h-32 w-full rounded-3xl bg-white dark:bg-[#1a1a1a] animate-pulse" />
          <div className="h-40 w-full rounded-3xl bg-white dark:bg-[#1a1a1a] animate-pulse" />
        </div>
      </AnimatedPage>
    )
  }

  if (error && !order) {
    return (
      <AnimatedPage className="min-h-screen bg-[#f5f5f7] dark:bg-[#0a0a0a] flex items-center justify-center p-6 text-center">
        <div className="max-w-sm w-full rounded-3xl bg-white dark:bg-[#1a1a1a] border border-gray-100 dark:border-zinc-800 p-6 shadow-sm">
          <XCircle className="mx-auto h-10 w-10 text-rose-500" />
          <p className="mt-3 font-bold text-gray-900 dark:text-white">{error}</p>
          <Link
            to="/food/user/orders"
            replace
            className="mt-5 inline-flex items-center justify-center rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-white"
          >
            Back to Orders
          </Link>
        </div>
      </AnimatedPage>
    )
  }

  const status = order.orderStatus
  const t = order.takeaway || {}
  const cancelled = String(status).includes("cancel")
  const noShow = status === "delivered" && t.noShow
  const done = status === "delivered" && !t.noShow
  const active = ["confirmed", "preparing", "ready_for_pickup"].includes(status)
  const customerReached = t.customerReached === true
  const idx = stepIndex(status, customerReached)
  const progressPct = cancelled ? 0 : Math.round((idx / (STEPS.length - 1)) * 100)
  const readyBy = t.readyBy || order.prepReadyBy
  const minsLeft = readyBy ? Math.round((new Date(readyBy).getTime() - now) / 60000) : null
  const phone = restaurant.primaryContactNumber || restaurant.ownerPhone || ""
  const address = [
    restaurant.addressLine1,
    restaurant.addressLine2,
    restaurant.area,
    restaurant.city,
    restaurant.state,
    restaurant.pincode,
  ]
    .filter(Boolean)
    .join(", ")
  const otp = String(order.handoverOtp || "")
  const otpDigits = otp ? otp.padEnd(4, "•").slice(0, 4).split("") : ["•", "•", "•", "•"]
  const pricing = order.pricing || {}
  const paidViaWallet = order.payment?.method === "wallet"

  // Hero theme by status
  const heroBg = cancelled
    ? "from-rose-700 to-rose-600"
    : done
      ? "from-emerald-700 to-emerald-600"
      : noShow
        ? "from-zinc-700 to-zinc-600"
        : "from-[#3a142c] via-[#55254b] to-[#7e3866] dark:from-[#1f120b] dark:via-[#2c1509] dark:to-[#9a3412]"

  const statusBadge = cancelled
    ? "Cancelled"
    : noShow
      ? "Not Collected"
      : done
        ? "Collected"
        : status === "created"
          ? "Waiting to Accept"
          : customerReached
            ? "OTP Unlocked"
            : status === "ready_for_pickup"
              ? "Ready for Pickup"
              : "Preparing"

  const statusTitle = cancelled
    ? "Order was cancelled"
    : noShow
      ? "Order not collected"
      : done
        ? "Order collected & delivered!"
        : status === "created"
          ? "Waiting for restaurant confirmation"
          : customerReached
            ? "Share OTP at the counter"
            : status === "ready_for_pickup"
              ? "Your order is ready for pickup!"
              : "Kitchen is preparing your order"

  const statusSub = cancelled
    ? order.payment?.status === "refunded" || order.payment?.refund?.status === "processed"
      ? "Refund has been processed to your original payment method."
      : "Any amount paid is being refunded to your original payment method."
    : noShow
      ? "This order was not collected in time and is non-refundable."
      : done
        ? "Thanks for picking up with Hunger. Enjoy your meal!"
        : status === "created"
          ? t.mode === "later" && t.pickupAt
            ? `Scheduled pickup at ${fmtDateTime(t.pickupAt)}. Auto-refund if not accepted.`
            : `Reach within ${t.instantMinMinutes || 25}–${t.instantMaxMinutes || 30} mins once accepted.`
          : customerReached
            ? "Restaurant has been notified to Verify & Continue handover."
            : readyBy
              ? `${t.mode === "later" ? "Pickup slot" : "Ready by"} ${fmtTime(readyBy)}${
                  minsLeft !== null && minsLeft > 0 && status !== "ready_for_pickup" ? ` · ${minsLeft} min left` : ""
                }`
              : "We'll alert you as soon as your bag is ready."

  return (
    <AnimatedPage className="min-h-screen bg-[#f5f5f7] dark:bg-[#0a0a0a] pb-16">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-20 bg-white/95 dark:bg-[#141414]/95 backdrop-blur-md border-b border-gray-100 dark:border-zinc-800 px-4 py-3">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate("/food/user/orders", { replace: true })}
              aria-label="Back"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-gray-200 dark:border-zinc-700 bg-white dark:bg-[#1a1a1a] text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-zinc-800 transition"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-extrabold text-gray-900 dark:text-white leading-tight truncate">
                Take Away Order
              </h1>
              <p className="text-[11px] font-medium text-gray-500 dark:text-gray-400 truncate">
                #{order.order_id || order._id}
              </p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-primary">
            <ShoppingBag className="h-3 w-3" /> Self Pickup
          </span>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-4 space-y-4">
        {/* Branded Status Hero Card + Horizontal Stepper */}
        <section className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${heroBg} p-5 text-white shadow-[0_14px_34px_-12px_rgba(15,23,42,0.35)]`}>
          <span aria-hidden="true" className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
          <div className="relative z-10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/18 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider backdrop-blur-sm">
                <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-300 animate-pulse" : "bg-white"}`} />
                {statusBadge}
              </span>
              {order.prepTimeMinutes > 0 && active && (
                <span className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2.5 py-1 text-[10px] font-bold">
                  <Clock className="h-3 w-3" /> {order.prepTimeMinutes} min prep
                </span>
              )}
            </div>

            <h2 className="mt-3 text-xl sm:text-2xl font-black tracking-tight leading-snug">
              {statusTitle}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-white/85 leading-relaxed">{statusSub}</p>

            {/* Horizontal Stepper Progress */}
            {!cancelled && (
              <div className="mt-5">
                <div className="relative flex items-center justify-between">
                  {/* Track */}
                  <div className="absolute left-3 right-3 top-3 h-0.5 bg-white/25" />
                  <div
                    className="absolute left-3 top-3 h-0.5 bg-emerald-300 transition-all duration-500"
                    style={{ width: `calc(${progressPct}% - 12px)` }}
                  />
                  {STEPS.map((s, i) => {
                    const reached = i <= idx && !(noShow && i === 4)
                    return (
                      <div key={s.key} className="relative z-10 flex flex-col items-center gap-1.5">
                        <span
                          className={`flex h-6 w-6 items-center justify-center rounded-full border-2 text-[10px] font-bold transition ${
                            reached
                              ? "border-emerald-300 bg-emerald-400 text-[#052e16]"
                              : "border-white/40 bg-black/20 text-white/60"
                          }`}
                        >
                          {reached ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                        </span>
                        <span
                          className={`text-[10px] font-bold tracking-tight ${
                            reached ? "text-white" : "text-white/55"
                          }`}
                        >
                          {s.label}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Arrival Slider / Unlocked OTP Card */}
        {active && (
          <section className="rounded-3xl bg-white dark:bg-[#1a1a1a] p-4 sm:p-5 shadow-sm border border-gray-100 dark:border-zinc-800 space-y-3.5">
            {!customerReached ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-gray-400">
                      <Lock className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-gray-900 dark:text-white">Pickup OTP Locked</p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Slide below once you reach the restaurant
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {[0, 1, 2, 3].map((k) => (
                      <span
                        key={k}
                        className="flex h-8 w-7 items-center justify-center rounded-lg border border-dashed border-gray-300 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900 text-sm font-black text-gray-300 dark:text-zinc-600"
                      >
                        •
                      </span>
                    ))}
                  </div>
                </div>
                <ReachedSlider busy={markingReached} onConfirm={handleMarkReached} />
              </>
            ) : (
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 260, damping: 22 }}
                className="rounded-2xl border-2 border-dashed border-emerald-400/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-center"
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white">
                  <CheckCircle2 className="h-3.5 w-3.5" /> OTP Unlocked
                </span>
                <p className="mt-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200">
                  <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  Share this 4-digit OTP at the counter
                </p>
                <div className="mt-3 flex items-center justify-center gap-2.5">
                  {otpDigits.map((d, i) => (
                    <span
                      key={i}
                      className="flex h-14 w-12 items-center justify-center rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-[#1a1a1a] text-2xl font-black text-emerald-700 dark:text-emerald-400 shadow-sm"
                    >
                      {d}
                    </span>
                  ))}
                </div>
                <p className="mt-3 text-xs text-gray-600 dark:text-gray-400">
                  Restaurant can now tap <b>Verify &amp; Continue</b> to mark your order delivered.
                </p>
              </motion.div>
            )}
          </section>
        )}

        {/* Navigation Card */}
        {active && dest && (
          <section className="rounded-3xl bg-white dark:bg-[#1a1a1a] p-4 sm:p-5 shadow-sm border border-gray-100 dark:border-zinc-800">
            <div className="mb-3">
              <h3 className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white">
                Leaving for the restaurant?
              </h3>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Follow the live route — you can also slide &quot;I&apos;m Reached&quot; inside the map.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowMap(true)}
                className="flex items-center justify-center gap-2 rounded-full bg-primary py-3 text-xs sm:text-sm font-bold text-white shadow-sm hover:brightness-105 active:scale-[0.98] transition"
              >
                <Navigation className="h-4 w-4" /> In this app
              </button>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}&travelmode=driving`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 rounded-full border-2 border-primary/80 py-3 text-xs sm:text-sm font-bold text-primary hover:bg-primary/5 active:scale-[0.98] transition"
              >
                <MapIcon className="h-4 w-4" /> Google Maps
              </a>
            </div>
          </section>
        )}

        {/* Pickup From (Restaurant Info) */}
        <section className="rounded-3xl bg-white dark:bg-[#1a1a1a] p-4 sm:p-5 shadow-sm border border-gray-100 dark:border-zinc-800">
          <p className="mb-2.5 text-[11px] font-extrabold uppercase tracking-wider text-gray-400 dark:text-gray-500">
            Pickup Location
          </p>
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Store className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm sm:text-base font-extrabold text-gray-900 dark:text-white truncate">
                {restaurant.restaurantName || "Restaurant"}
              </p>
              {address && (
                <p className="mt-0.5 flex items-start gap-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{address}</span>
                </p>
              )}
            </div>
            {phone && (
              <a
                href={`tel:${phone}`}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-2 text-xs font-bold text-primary hover:bg-primary/15 transition"
              >
                <Phone className="h-3.5 w-3.5" /> Call
              </a>
            )}
          </div>
        </section>

        {/* Order Summary & Bill Details */}
        <section className="rounded-3xl bg-white dark:bg-[#1a1a1a] p-4 sm:p-5 shadow-sm border border-gray-100 dark:border-zinc-800 text-sm">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm sm:text-base font-extrabold text-gray-900 dark:text-white">
              <FileText className="h-4 w-4 text-primary" /> Order Summary
            </h3>
            <span className="rounded-full bg-gray-100 dark:bg-zinc-800 px-2.5 py-0.5 text-[10px] font-bold text-gray-600 dark:text-gray-300">
              {(order.items || []).reduce((s, i) => s + (Number(i.quantity) || 1), 0)} items
            </span>
          </div>

          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {(order.items || []).map((i, n) => (
              <div key={`${i.itemId}-${n}`} className="flex items-start justify-between gap-3 py-2.5">
                <div className="flex items-start gap-2 min-w-0">
                  <span
                    className={`mt-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border ${
                      i.isVeg !== false ? "border-green-600" : "border-red-600"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${i.isVeg !== false ? "bg-green-600" : "bg-red-600"}`}
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white leading-snug">
                      {i.quantity} × {i.name}
                    </p>
                    {(i.variantName || i.toppings?.length > 0) && (
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        {[i.variantName, ...(i.toppings || []).map((x) => x.name)].filter(Boolean).join(", ")}
                      </p>
                    )}
                  </div>
                </div>
                <p className="shrink-0 font-bold text-gray-900 dark:text-white">
                  ₹{(Number(i.price) * Number(i.quantity)).toFixed(2)}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-2 space-y-1.5 border-t border-dashed border-gray-200 dark:border-zinc-700 pt-3 text-xs sm:text-sm text-gray-600 dark:text-gray-400">
            <Line label="Item Total" value={pricing.subtotal} />
            {Number(pricing.platformFee) > 0 && <Line label="Platform Fee" value={pricing.platformFee} />}
            {Number(pricing.packagingFee) > 0 && <Line label="Packaging Charges" value={pricing.packagingFee} />}
            {Number(pricing.tax) > 0 && <Line label="GST" value={pricing.tax} />}
            {Number(pricing.discount) > 0 && <Line label="Discount" value={-pricing.discount} highlight />}
            <div className="flex justify-between pt-2 border-t border-dashed border-gray-200 dark:border-zinc-700 text-base font-extrabold text-gray-900 dark:text-white">
              <span>Total Paid</span>
              <span className="text-emerald-700 dark:text-emerald-400">₹{Number(pricing.total || 0).toFixed(2)}</span>
            </div>
          </div>

          {/* Meta chips */}
          <div className="mt-4 flex flex-wrap items-center gap-2 pt-3 border-t border-gray-100 dark:border-zinc-800 text-[11px] font-semibold text-gray-600 dark:text-gray-300">
            <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-zinc-800 px-2.5 py-1">
              {t.mode === "later" ? <CalendarClock className="h-3 w-3 text-primary" /> : <Zap className="h-3 w-3 text-primary" />}
              {t.mode === "later" ? `Pickup Later${t.pickupAt ? ` · ${fmtTime(t.pickupAt)}` : ""}` : "Instant Pickup"}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-zinc-800 px-2.5 py-1">
              {paidViaWallet ? <Wallet className="h-3 w-3 text-emerald-600" /> : <CreditCard className="h-3 w-3 text-primary" />}
              {paidViaWallet ? "Paid via Wallet" : "Paid Online"}
            </span>
            {order.createdAt && (
              <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-zinc-800 px-2.5 py-1">
                <Clock className="h-3 w-3 text-gray-400" />
                {fmtDateTime(order.createdAt)}
              </span>
            )}
          </div>
        </section>
      </main>

      {showMap && dest && (
        <TakeawayNavigationMap
          destination={dest}
          onClose={() => setShowMap(false)}
          customerReached={customerReached}
          markingReached={markingReached}
          onMarkReached={handleMarkReached}
          otp={otp}
        />
      )}
    </AnimatedPage>
  )
}

function Line({ label, value, highlight = false }) {
  const n = Number(value) || 0
  return (
    <div className={`flex justify-between ${highlight ? "text-primary font-semibold" : ""}`}>
      <span>{label}</span>
      <span className={highlight ? "font-bold" : "font-medium text-gray-800 dark:text-gray-200"}>
        {n < 0 ? `-₹${Math.abs(n).toFixed(2)}` : `₹${n.toFixed(2)}`}
      </span>
    </div>
  )
}
