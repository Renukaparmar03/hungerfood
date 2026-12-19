import { useCallback, useEffect, useMemo, useState } from "react"
import { CheckCircle2, Clock, KeyRound, Minus, Plus, ShoppingBag, X, Zap, CalendarClock } from "lucide-react"
import { toast } from "sonner"
import { restaurantAPI, takeawayAPI } from "@food/api"

const TABS = [
  { id: "new", label: "New", match: (s) => s === "created" },
  { id: "preparing", label: "Preparing", match: (s) => s === "confirmed" || s === "preparing" },
  { id: "ready", label: "Ready", match: (s) => s === "ready_for_pickup" },
  { id: "done", label: "Completed", match: (s) => s === "delivered" || String(s).includes("cancel") },
]

const fmtTime = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })
const fmtDateTime = (d) =>
  new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })

export default function TakeawayOrders() {
  const [enabled, setEnabled] = useState(null)
  const [toggling, setToggling] = useState(false)
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState("new")
  const [busyId, setBusyId] = useState("")
  const [acceptFor, setAcceptFor] = useState(null) // later-pickup order awaiting a prep time
  const [prepTime, setPrepTime] = useState(20)
  const [otpFor, setOtpFor] = useState(null)
  const [otp, setOtp] = useState("")
  const [now, setNow] = useState(Date.now())

  const loadOrders = useCallback(async () => {
    try {
      const res = await takeawayAPI.getRestaurantOrders({ limit: 100 })
      setOrders(res?.data?.data?.orders || res?.data?.data?.data || [])
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not load take away orders")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    takeawayAPI
      .getRestaurantSettings()
      .then((res) => {
        setEnabled(res?.data?.data?.takeawayEnabled === true)
      })
      .catch(() => setEnabled(false))
    loadOrders()
    const poll = setInterval(loadOrders, 8000)
    const tick = setInterval(() => setNow(Date.now()), 15000)
    return () => {
      clearInterval(poll)
      clearInterval(tick)
    }
  }, [loadOrders])

  const toggle = async () => {
    const next = !enabled
    setToggling(true)
    try {
      await takeawayAPI.setRestaurantEnabled(next)
      setEnabled(next)
      toast.success(
        next
          ? "Take away is ON. Customers can now order take away from you."
          : "Take away is OFF. No new take away orders. Orders already placed will still be completed.",
      )
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not update take away")
    } finally {
      setToggling(false)
    }
  }

  const counts = useMemo(() => {
    const c = {}
    TABS.forEach((t) => {
      c[t.id] = orders.filter((o) => t.match(o.orderStatus)).length
    })
    return c
  }, [orders])

  const visible = useMemo(() => {
    const t = TABS.find((x) => x.id === tab)
    return orders.filter((o) => t.match(o.orderStatus))
  }, [orders, tab])

  const accept = async (order, prep) => {
    setBusyId(order._id)
    try {
      await restaurantAPI.acceptOrder(order._id, prep)
      toast.success("Order accepted")
      setAcceptFor(null)
      await loadOrders()
      setTab("preparing")
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not accept the order")
    } finally {
      setBusyId("")
    }
  }

  const onAcceptClick = (order) => {
    if (order.takeaway?.mode === "later") {
      setPrepTime(20)
      setAcceptFor(order)
    } else {
      // Instant pickup: the restaurant does not choose a time - it must be ready within the instant window.
      accept(order, null)
    }
  }

  const reject = async (order) => {
    if (!window.confirm("Reject this order? The customer will be refunded.")) return
    setBusyId(order._id)
    try {
      await restaurantAPI.rejectOrder(order._id, "Rejected by restaurant")
      toast.success("Order rejected")
      await loadOrders()
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not reject the order")
    } finally {
      setBusyId("")
    }
  }

  const markReady = async (order) => {
    setBusyId(order._id)
    try {
      await restaurantAPI.markOrderReady(order._id)
      toast.success("Marked ready. The customer has been notified.")
      await loadOrders()
      setTab("ready")
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not mark ready")
    } finally {
      setBusyId("")
    }
  }

  const verify = async () => {
    if (!/^\d{4}$/.test(otp)) {
      toast.error("Enter the 4-digit OTP")
      return
    }
    setBusyId(otpFor._id)
    try {
      await takeawayAPI.verifyOtp(otpFor._id, otp)
      toast.success("OTP verified. Order handed over.")
      setOtpFor(null)
      setOtp("")
      await loadOrders()
      setTab("done")
    } catch (err) {
      toast.error(err?.response?.data?.message || "Wrong OTP")
    } finally {
      setBusyId("")
    }
  }

  const maxPrep = (order) => {
    const pickupAt = order?.takeaway?.pickupAt
    if (!pickupAt) return 180
    return Math.max(1, Math.min(180, Math.floor((new Date(pickupAt).getTime() - now) / 60000)))
  }

  return (
    <div className="mx-auto max-w-3xl p-4 pb-28">
      {/* Toggle */}
      <section className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <ShoppingBag className="h-5 w-5 text-[#7e3866]" /> Take Away
          </h1>
          <p className="mt-0.5 text-xs text-gray-500">
            {enabled
              ? "ON: customers can see you on the Take Away page and order for pickup."
              : "OFF: you are hidden from Take Away and get no new take away orders. Orders already placed will still be completed."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={Boolean(enabled)}
          disabled={enabled === null || toggling}
          onClick={toggle}
          className={`relative h-7 w-12 shrink-0 rounded-full transition ${enabled ? "bg-green-500" : "bg-gray-300"} disabled:opacity-50`}
        >
          <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${enabled ? "left-[22px]" : "left-0.5"}`} />
        </button>
      </section>

      {/* Tabs */}
      <div className="mb-3 grid grid-cols-4 gap-1 rounded-xl bg-gray-100 p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg py-2 text-xs font-bold transition ${tab === t.id ? "bg-white text-[#7e3866] shadow" : "text-gray-500"}`}
          >
            {t.label}
            {counts[t.id] > 0 && <span className="ml-1 rounded-full bg-[#7e3866] px-1.5 text-[10px] text-white">{counts[t.id]}</span>}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="space-y-3">
        {loading && <div className="h-28 animate-pulse rounded-2xl bg-white" />}
        {!loading && visible.length === 0 && <p className="py-16 text-center text-sm text-gray-500">No take away orders here.</p>}

        {visible.map((o) => {
          const t = o.takeaway || {}
          const readyBy = t.readyBy || o.prepReadyBy
          const customer = o.userId?.name || o.customerName || "Customer"
          const busy = busyId === o._id
          const instant = t.mode !== "later"
          const reached = t.customerReached === true && ["confirmed", "preparing", "ready_for_pickup"].includes(o.orderStatus)
          return (
            <article
              key={o._id}
              className={`rounded-2xl border bg-white p-4 shadow-sm transition ${
                reached ? "border-emerald-400 ring-2 ring-emerald-100" : "border-gray-100"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-gray-900">#{o.order_id || o.orderId || o._id}</p>
                  <p className="text-xs text-gray-500">
                    {customer} · {o.createdAt ? fmtDateTime(o.createdAt) : ""}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${
                    instant ? "bg-orange-50 text-orange-700" : "bg-blue-50 text-blue-700"
                  }`}
                >
                  {instant ? <Zap className="h-3 w-3" /> : <CalendarClock className="h-3 w-3" />}
                  {instant ? "Instant pickup" : "Pickup later"}
                </span>
              </div>

              <ul className="mt-3 divide-y divide-gray-50 text-sm">
                {(o.items || []).map((i, n) => (
                  <li key={n} className="flex justify-between py-1.5">
                    <span>
                      <span className="font-semibold">{i.quantity} ×</span> {i.name}
                      {i.variantName ? <span className="text-gray-500"> ({i.variantName})</span> : null}
                    </span>
                  </li>
                ))}
              </ul>

              {/* Timing message */}
              {o.orderStatus === "created" && (
                <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {instant ? (
                    <>
                      <b>Instant pickup:</b> the customer will arrive within {t.instantMinMinutes || 25}–{t.instantMaxMinutes || 30} minutes. You must
                      have this ready in {t.instantMinMinutes || 25} minutes.
                    </>
                  ) : (
                    <>
                      <b>Pickup later:</b> the customer will collect at <b>{t.pickupAt ? fmtDateTime(t.pickupAt) : "-"}</b>. Enter how long you need to prepare it.
                    </>
                  )}
                </p>
              )}
              {["confirmed", "preparing", "ready_for_pickup"].includes(o.orderStatus) && readyBy && (
                <p className="mt-3 flex items-center gap-1.5 text-sm text-gray-700">
                  <Clock className="h-4 w-4 text-[#7e3866]" />
                  {o.orderStatus === "ready_for_pickup" ? "Waiting for the customer" : "Must be ready by"}{" "}
                  <b>{fmtTime(readyBy)}</b>
                  {o.orderStatus !== "ready_for_pickup" && (() => {
                    const m = Math.round((new Date(readyBy).getTime() - now) / 60000)
                    return <span className={m < 0 ? "text-red-600" : "text-gray-500"}>({m >= 0 ? `${m} min left` : `${-m} min overdue`})</span>
                  })()}
                </p>
              )}
              {o.orderStatus === "delivered" && (
                <p className={`mt-3 text-xs font-semibold ${t.noShow ? "text-gray-500" : "text-green-700"}`}>
                  {t.noShow ? "Customer did not collect (no-show)" : `Handed over ${t.handedOverAt ? fmtDateTime(t.handedOverAt) : ""}`}
                </p>
              )}
              {String(o.orderStatus).includes("cancel") && <p className="mt-3 text-xs font-semibold text-red-600">Cancelled</p>}

              {reached && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    Customer has reached the restaurant!
                  </span>
                  {t.customerReachedAt && (
                    <span className="font-medium text-emerald-700">{fmtTime(t.customerReachedAt)}</span>
                  )}
                </div>
              )}

              <div className="mt-3 flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-gray-900">₹{Math.round(o.pricing?.total || 0)} · {o.payment?.method === "wallet" ? "Paid via Wallet" : "Paid online"}</span>
                <div className="flex gap-2">
                  {o.orderStatus === "created" && (
                    <>
                      <button disabled={busy} onClick={() => reject(o)} className="rounded-xl border border-red-200 px-3 py-2 text-xs font-bold text-red-600 disabled:opacity-50">
                        Reject
                      </button>
                      <button disabled={busy} onClick={() => onAcceptClick(o)} className="rounded-xl bg-[#7e3866] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                        {busy ? "..." : "Accept"}
                      </button>
                    </>
                  )}
                  {(o.orderStatus === "confirmed" || o.orderStatus === "preparing") && !reached && (
                    <button disabled={busy} onClick={() => markReady(o)} className="rounded-xl bg-[#7e3866] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
                      {busy ? "..." : "Mark ready"}
                    </button>
                  )}
                  {(o.orderStatus === "ready_for_pickup" || reached) && (
                    <button
                      onClick={() => {
                        setOtp("")
                        setOtpFor(o)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-green-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-green-700"
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Verify &amp; Continue
                    </button>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      </div>

      {/* Pickup-later accept: restaurant enters the prep time */}
      {acceptFor && (
        <Modal onClose={() => setAcceptFor(null)} title="Accept pickup-later order">
          <p className="text-sm text-gray-600">
            Customer will collect at <b>{fmtDateTime(acceptFor.takeaway.pickupAt)}</b>. How long do you need to prepare this order?
          </p>
          <div className="my-4 flex items-center justify-center gap-4">
            <button className="rounded-full border p-2" onClick={() => setPrepTime((p) => Math.max(1, p - 5))} aria-label="Decrease">
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-[90px] text-center text-2xl font-black text-gray-900">{prepTime} min</span>
            <button className="rounded-full border p-2" onClick={() => setPrepTime((p) => Math.min(maxPrep(acceptFor), p + 5))} aria-label="Increase">
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <p className="mb-3 text-center text-xs text-gray-500">The customer will see this preparation time. Max {maxPrep(acceptFor)} min.</p>
          <button
            disabled={busyId === acceptFor._id}
            onClick={() => accept(acceptFor, Math.min(prepTime, maxPrep(acceptFor)))}
            className="w-full rounded-xl bg-[#7e3866] py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            Accept order
          </button>
        </Modal>
      )}

      {/* OTP */}
      {otpFor && (
        <Modal onClose={() => setOtpFor(null)} title="Customer OTP">
          <p className="text-sm text-gray-600">Ask the customer for the 4-digit OTP shown in their app, then hand over the order.</p>
          <input
            inputMode="numeric"
            maxLength={4}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="••••"
            autoFocus
            className="my-4 w-full rounded-xl border-2 border-gray-200 py-3 text-center text-3xl font-black tracking-[0.5em] outline-none focus:border-[#7e3866]"
          />
          <button
            disabled={busyId === otpFor._id || otp.length !== 4}
            onClick={verify}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" /> Verify &amp; Mark Delivered
          </button>
        </Modal>
      )}
    </div>
  )
}

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-t-3xl bg-white p-5 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 hover:bg-gray-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
