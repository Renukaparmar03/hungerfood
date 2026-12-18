import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { ArrowLeft, Clock, Leaf, Loader2, MapPin, RefreshCw, Store, Wallet, CreditCard } from "lucide-react"
import { Button } from "@food/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@food/components/ui/dialog"
import { rescueAPI, orderAPI, userAPI } from "@food/api"
import { useProfile } from "@food/context/ProfileContext"
import { useLocation as useUserLocation } from "@food/hooks/useLocation"
import { initRazorpayPayment } from "@food/utils/razorpay"
import { useCompanyName } from "@food/hooks/useCompanyName"
import { withRolledTimer } from "@food/components/user/rescue/useRescueDeals"

const POLL_MS = 20000

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

function timeLeft(until, now) {
  if (!until) return ""
  const ms = new Date(until).getTime() - now
  if (ms <= 0) return "ending"
  const m = Math.floor(ms / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`
  return `${m}:${String(s).padStart(2, "0")}`
}

function addressCoords(addr) {
  const c = addr?.location?.coordinates
  if (Array.isArray(c) && c.length >= 2 && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1]))) {
    return { lng: Number(c[0]), lat: Number(c[1]) }
  }
  const lat = Number(addr?.latitude ?? addr?.lat)
  const lng = Number(addr?.longitude ?? addr?.lng)
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) return { lat, lng }
  return null
}

function addressLabel(addr) {
  return [addr?.street || addr?.address, addr?.additionalDetails, addr?.city].filter(Boolean).join(", ")
}

function DealCard({ deal, now, onGrab }) {
  const isHub = deal.source === "hub"
  // Sale-round deals restart their countdown every round until sold or ended by the admin
  const ends = deal.saleWindowSeconds ? withRolledTimer(deal, now).offerEndsAt : isHub ? deal.expiresAt : deal.offerEndsAt
  return (
    <div className="rounded-2xl border border-gray-100 dark:border-gray-800 bg-white dark:bg-[#1a1a1a] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold">
            {isHub ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 text-blue-700 px-2 py-0.5 dark:bg-blue-900/30 dark:text-blue-300">
                <Store className="w-3 h-3" /> Limited stock
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-50 text-green-700 px-2 py-0.5 dark:bg-green-900/30 dark:text-green-300">
                <Leaf className="w-3 h-3" /> Live rescue
              </span>
            )}
            <span className="rounded-full bg-red-50 text-red-600 px-2 py-0.5 dark:bg-red-900/30">{deal.discountPercent}% off</span>
          </div>
          <p className="mt-2 font-semibold text-gray-900 dark:text-white truncate">{deal.restaurantName || "Restaurant"}</p>
          <ul className="mt-1 space-y-0.5 text-sm text-gray-600 dark:text-gray-400">
            {deal.items.map((item, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className={`w-3 h-3 rounded-sm border ${item.isVeg ? "border-green-600" : "border-red-600"} flex items-center justify-center`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${item.isVeg ? "bg-green-600" : "bg-red-600"}`} />
                </span>
                {item.quantity} x {item.name}
                {item.variantName ? ` (${item.variantName})` : ""}
              </li>
            ))}
          </ul>
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs text-gray-400 line-through">₹{deal.originalPrice}</p>
          <p className="text-xl font-bold text-gray-900 dark:text-white">₹{deal.price}</p>
          <p className="text-[11px] text-gray-500">+ ₹{deal.deliveryFee} delivery</p>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs text-gray-500">
          {deal.distanceKm != null && (
            <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{deal.distanceKm} km</span>
          )}
          {ends && (
            <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" />{deal.saleWindowSeconds ? "Sale ends in" : isHub ? "Fresh for" : "Ends in"} {timeLeft(ends, now)}</span>
          )}
        </div>
        <Button className="h-9 rounded-xl bg-[#E23744] hover:bg-[#c81f2d] text-white" onClick={() => onGrab(deal)}>
          Grab for ₹{deal.total}
        </Button>
      </div>
    </div>
  )
}

/** Food Rescue: discounted food from orders cancelled after pickup, plus hub stock ("Refresh Food"). */
export default function RescueDeals() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const deepLinkDealId = searchParams.get("deal") || ""
  const companyName = useCompanyName()
  const { addresses = [], getDefaultAddress, userProfile } = useProfile()
  const { location: liveLocation, effectiveLocation } = useUserLocation() || {}
  const now = useNow()

  const [data, setData] = useState({ live: [], hub: [], myClaim: null, enabled: true })
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState(null)
  const [addressId, setAddressId] = useState("")
  const [paymentMethod, setPaymentMethod] = useState("wallet")
  const [walletBalance, setWalletBalance] = useState(null)
  const [paying, setPaying] = useState(false)

  const usableAddresses = useMemo(() => addresses.filter((a) => addressCoords(a)), [addresses])
  const point = useMemo(() => {
    const def = getDefaultAddress?.()
    const c = addressCoords(def)
    if (c) return c
    const loc = effectiveLocation || liveLocation
    const lat = Number(loc?.latitude ?? loc?.lat)
    const lng = Number(loc?.longitude ?? loc?.lng)
    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
  }, [getDefaultAddress, effectiveLocation, liveLocation])

  const pointKey = point ? `${point.lat.toFixed(3)},${point.lng.toFixed(3)}` : ""

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [lat, lng] = pointKey ? pointKey.split(",").map(Number) : []
      const res = await rescueAPI.getDeals(pointKey ? { lat, lng } : {})
      setData(res?.data?.data || { live: [], hub: [] })
    } catch (err) {
      if (!silent) toast.error(err?.response?.data?.message || "Could not load sale deals")
    } finally {
      if (!silent) setLoading(false)
    }
  }, [pointKey])

  useEffect(() => {
    load()
    const t = setInterval(() => load(true), POLL_MS)
    return () => clearInterval(t)
  }, [load])

  const openGrab = async (deal) => {
    setSelected(deal)
    const def = getDefaultAddress?.()
    const first = (def && addressCoords(def) ? def : usableAddresses[0]) || null
    setAddressId(first ? String(first._id || first.id) : "")
    try {
      const res = await userAPI.getWallet()
      setWalletBalance(Number(res?.data?.data?.wallet?.balance ?? res?.data?.data?.balance ?? 0))
    } catch {
      setWalletBalance(null)
    }
  }

  // Opened from Home / an offer toast with ?deal=<id>: open that deal's checkout once loaded
  const deepLinkHandledRef = useRef("")
  useEffect(() => {
    if (!deepLinkDealId || loading || deepLinkHandledRef.current === deepLinkDealId) return
    deepLinkHandledRef.current = deepLinkDealId
    const deal = [...(data.live || []), ...(data.hub || [])].find((d) => String(d.id) === deepLinkDealId)
    const next = new URLSearchParams(searchParams)
    next.delete("deal")
    setSearchParams(next, { replace: true })
    if (deal) openGrab(deal)
    else toast("This deal is no longer available.")
  }, [deepLinkDealId, loading, data]) // eslint-disable-line react-hooks/exhaustive-deps

  const goToOrder = (orderId) => {
    setSelected(null)
    navigate(`/user/orders/${orderId}?confirmed=true`)
  }

  const payOnline = (result, deal) => {
    const { order, razorpay } = result
    const orderId = order?._id || order?.orderMongoId
    let handled = false
    return initRazorpayPayment({
      key: razorpay.key,
      amount: razorpay.amount,
      currency: razorpay.currency || "INR",
      order_id: razorpay.orderId,
      name: companyName,
      description: `Food on High Sale - ${deal.restaurantName || "deal"}`,
      prefill: { name: userProfile?.name || "", email: userProfile?.email || "", contact: userProfile?.phone || "" },
      notes: { orderId, rescueId: deal.id },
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
          toast.success("Payment done! Your meal is on its way.")
          goToOrder(orderId)
        } catch (err) {
          toast.error(err?.response?.data?.message || err?.message || "Payment verification failed")
          load(true)
        } finally {
          setPaying(false)
        }
      },
      onClose: () => {
        if (handled) return
        setPaying(false)
        toast("Payment not finished. The deal stays reserved for a few minutes.")
        load(true)
      },
      onError: (error) => {
        if (handled) return
        setPaying(false)
        toast.error(error?.description || "Payment failed")
      },
    })
  }

  const grab = async () => {
    if (!selected) return
    const address = usableAddresses.find((a) => String(a._id || a.id) === addressId)
    if (!address) {
      toast.error("Please add a delivery address with a map location")
      return
    }
    setPaying(true)
    try {
      const res = await rescueAPI.claimDeal(selected.id, { address, paymentMethod })
      const result = res?.data?.data || {}
      const orderId = result.order?._id || result.order?.orderMongoId
      if (paymentMethod === "wallet" || !result.razorpay) {
        toast.success("Deal grabbed! Your meal is on its way.")
        setPaying(false)
        goToOrder(orderId)
        return
      }
      await payOnline(result, selected)
    } catch (err) {
      setPaying(false)
      const code = err?.response?.data?.code
      toast.error(err?.response?.data?.message || "Could not grab this deal")
      if (["RESCUE_TAKEN", "RESCUE_EXPIRED"].includes(code)) {
        setSelected(null)
        load(true)
      }
    }
  }

  const resumeClaim = async () => {
    const claim = data.myClaim
    if (!claim) return
    setPaying(true)
    try {
      const res = await rescueAPI.claimDeal(claim.id, {})
      const result = res?.data?.data || {}
      if (!result.razorpay) {
        setPaying(false)
        load(true)
        return
      }
      await payOnline(result, claim)
    } catch (err) {
      setPaying(false)
      toast.error(err?.response?.data?.message || "Could not resume payment")
      load(true)
    }
  }

  const releaseClaim = async () => {
    if (!data.myClaim) return
    try {
      await rescueAPI.releaseDeal(data.myClaim.id)
      toast("Deal released")
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not release the deal")
    }
    load(true)
  }

  const total = selected ? selected.total : 0
  const walletShort = paymentMethod === "wallet" && walletBalance != null && walletBalance < total

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#0a0a0a] pb-24">
      <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#111]/95 backdrop-blur border-b border-gray-100 dark:border-gray-800">
        <div className="max-w-2xl mx-auto flex items-center gap-3 px-4 py-3">
          <button onClick={() => navigate(-1)} className="p-1 -ml-1" aria-label="Back">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1">
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">🔥 Food on High Sale</h1>
            <p className="text-xs text-gray-500">Freshly made, nearby, at a big discount</p>
          </div>
          <button onClick={() => load()} className="p-2" aria-label="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-4 space-y-6">
        {data.myClaim && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:bg-amber-900/20 dark:border-amber-800">
            <p className="font-semibold text-amber-900 dark:text-amber-200">Finish your payment</p>
            <p className="text-sm text-amber-800 dark:text-amber-300 mt-1">
              {data.myClaim.restaurantName} — ₹{data.myClaim.total}. Reserved for you for {timeLeft(data.myClaim.paymentExpiresAt, now)}.
            </p>
            <div className="mt-3 flex gap-2">
              <Button className="flex-1 bg-[#E23744] hover:bg-[#c81f2d] text-white" onClick={resumeClaim} disabled={paying}>
                {paying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}Pay now
              </Button>
              <Button variant="outline" className="flex-1" onClick={releaseClaim} disabled={paying}>Release</Button>
            </div>
          </div>
        )}

        {!loading && data.enabled === false && (
          <p className="text-center text-sm text-gray-500 py-16">Food on High Sale is not available right now.</p>
        )}

        {loading ? (
          <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-gray-400" /></div>
        ) : data.enabled !== false && (
          <>
            <section>
              <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-3">Live near you</h2>
              {data.live.length === 0 ? (
                <p className="text-sm text-gray-500 rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 p-6 text-center">
                  No live rescues near you right now. We'll notify you when one comes up.
                </p>
              ) : (
                <div className="space-y-3">
                  {data.live.map((deal) => <DealCard key={deal.id} deal={deal} now={now} onGrab={openGrab} />)}
                </div>
              )}
            </section>

            <section>
              <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-3">
                Limited stock {data.hubName ? `· ${data.hubName}` : ""}
              </h2>
              {data.hub.length === 0 ? (
                <p className="text-sm text-gray-500 rounded-2xl border border-dashed border-gray-200 dark:border-gray-800 p-6 text-center">
                  Nothing at the hub right now.
                </p>
              ) : (
                <div className="space-y-3">
                  {data.hub.map((deal) => <DealCard key={deal.id} deal={deal} now={now} onGrab={openGrab} />)}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <Dialog open={Boolean(selected)} onOpenChange={(v) => !paying && !v && setSelected(null)}>
        <DialogContent className="sm:max-w-md w-[95%]">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">Grab this deal</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4 py-1">
              <div className="rounded-xl bg-gray-50 dark:bg-gray-900 p-3 text-sm">
                <p className="font-semibold">{selected.restaurantName}</p>
                <p className="text-gray-500">{selected.items.map((i) => `${i.quantity} x ${i.name}`).join(", ")}</p>
                <div className="mt-2 flex justify-between"><span>Food</span><span>₹{selected.price}</span></div>
                <div className="flex justify-between"><span>Delivery</span><span>₹{selected.deliveryFee}</span></div>
                <div className="flex justify-between font-bold border-t border-gray-200 dark:border-gray-700 mt-2 pt-2"><span>Total</span><span>₹{selected.total}</span></div>
              </div>

              <div>
                <p className="text-sm font-semibold mb-2">Deliver to</p>
                {usableAddresses.length === 0 ? (
                  <p className="text-sm text-red-600">Add a delivery address (with map location) in your profile first.</p>
                ) : (
                  <select
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
                    value={addressId}
                    onChange={(e) => setAddressId(e.target.value)}
                    disabled={paying}
                  >
                    {usableAddresses.map((a) => (
                      <option key={a._id || a.id} value={String(a._id || a.id)}>
                        {(a.label || "Address")} — {addressLabel(a)}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <p className="text-sm font-semibold mb-2">Pay with</p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: "wallet", label: `Wallet${walletBalance != null ? ` (₹${walletBalance})` : ""}`, icon: Wallet },
                    { value: "razorpay", label: "Online", icon: CreditCard },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPaymentMethod(opt.value)}
                      disabled={paying}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${paymentMethod === opt.value ? "border-[#E23744] bg-red-50 dark:bg-red-900/20" : "border-gray-200 dark:border-gray-700"}`}
                    >
                      <opt.icon className="w-4 h-4" /> {opt.label}
                    </button>
                  ))}
                </div>
                {walletShort && <p className="text-xs text-red-600 mt-1">Not enough wallet balance. Choose Online.</p>}
                <p className="text-[11px] text-gray-400 mt-2">Sale orders cannot be cancelled. Cash on delivery is not available.</p>
              </div>

              <Button
                className="w-full h-11 bg-[#E23744] hover:bg-[#c81f2d] text-white rounded-xl"
                onClick={grab}
                disabled={paying || usableAddresses.length === 0 || walletShort}
              >
                {paying ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                Pay ₹{selected.total}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
