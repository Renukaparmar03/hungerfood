import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { AlertTriangle, Loader2, Minus, Plus, Search, X } from "lucide-react"
import { toast } from "sonner"
import { orderAPI, userAPI } from "@food/api"
import { initRazorpayPayment } from "@food/utils/razorpay"
import { getCompanyNameAsync } from "@food/utils/businessSettings"

const rupees = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const errorText = (err, fallback) => err?.response?.data?.message || err?.message || fallback
const lineName = (l) => `${l.quantity} × ${l.name}${l.variantName ? ` (${l.variantName})` : ""}`

function useCountdown(deadline) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!deadline) return undefined
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [deadline])
  if (!deadline) return null
  return Math.max(0, Math.floor((new Date(deadline).getTime() - now) / 1000))
}

/** Money line under each option: what changes on the bill. */
function QuoteLine({ quote, prepaid }) {
  if (!quote) return null
  if (quote.refund > 0) {
    return (
      <p className="text-xs text-emerald-700 mt-1">
        New total {rupees(quote.newTotal)} · {rupees(quote.refund)} refund
      </p>
    )
  }
  if (quote.extra > 0) {
    return (
      <p className="text-xs text-amber-700 mt-1">
        New total {rupees(quote.newTotal)} · {rupees(quote.extra)} more{" "}
        {prepaid ? "(paid from wallet)" : "(pay on delivery)"}
      </p>
    )
  }
  return <p className="text-xs text-gray-600 mt-1">New total {rupees(quote.newTotal)}</p>
}

/**
 * Shown on the order page when the restaurant says some items are unavailable.
 * Customer removes them, picks replacements (first time only) or cancels.
 */
export default function ItemIssueSheet({ orderId, orderStatus, onChanged }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState("")
  const [mode, setMode] = useState("choose") // choose | replace | confirmCancel
  const [picked, setPicked] = useState({})
  const [search, setSearch] = useState("")
  const [quote, setQuote] = useState(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [payment, setPayment] = useState(null) // { quote } when a top-up is needed
  const [dismissed, setDismissed] = useState(false)
  const quoteSeq = useRef(0)

  const load = useCallback(async () => {
    if (!orderId) return
    try {
      const res = await orderAPI.getItemIssue(orderId)
      const next = res?.data?.data || null
      setData(next)
      if (next?.itemIssue?.status === "awaiting_payment" && next?.pendingQuote) {
        setPayment({ quote: next.pendingQuote })
      }
    } catch {
      // keep the last state; the next poll / socket event retries
    }
  }, [orderId])

  const isCreated = String(orderStatus || "").toLowerCase() === "created" || orderStatus === "placed" || !orderStatus
  useEffect(() => {
    if (!isCreated) return undefined
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [load, isCreated])

  useEffect(() => {
    // Any item-issue event for this user: reload (cheap), so a display-id vs mongo-id mismatch
    // can never hide the question.
    const onIssue = () => {
      setDismissed(false)
      load()
    }
    window.addEventListener("orderItemIssue", onIssue)
    return () => window.removeEventListener("orderItemIssue", onIssue)
  }, [load])

  const issue = data?.itemIssue
  const open = Boolean(issue && (data?.actions || []).length > 0)
  const prepaid = Boolean(data?.prepaid)
  const deadline = issue?.status === "awaiting_payment" ? issue?.paymentExpiresAt : issue?.expiresAt
  const secondsLeft = useCountdown(open ? deadline : null)

  // When time is up the server applies the default (remove); fetch the result.
  useEffect(() => {
    if (open && secondsLeft === 0) {
      const t = setTimeout(load, 1500)
      return () => clearTimeout(t)
    }
    return undefined
  }, [open, secondsLeft, load])

  // Live quote for the chosen replacement
  const pickedItems = useMemo(
    () =>
      Object.entries(picked)
        .filter(([, q]) => q > 0)
        .map(([key, quantity]) => {
          const [itemId, variantId] = key.split("|")
          return { itemId, variantId: variantId || undefined, quantity }
        }),
    [picked],
  )
  useEffect(() => {
    if (mode !== "replace" || pickedItems.length === 0) {
      setQuote(null)
      return undefined
    }
    const seq = ++quoteSeq.current
    setQuoteLoading(true)
    const t = setTimeout(async () => {
      try {
        const res = await orderAPI.quoteItemIssue(orderId, { action: "replace", items: pickedItems })
        if (seq === quoteSeq.current) setQuote(res?.data?.data?.quote || null)
      } catch (err) {
        if (seq === quoteSeq.current) {
          setQuote(null)
          toast.error(errorText(err, "Could not price these items"))
        }
      } finally {
        if (seq === quoteSeq.current) setQuoteLoading(false)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [pickedItems, mode, orderId])

  const finish = (message) => {
    toast.success(message)
    setMode("choose")
    setPicked({})
    setPayment(null)
    setData(null)
    onChanged?.()
    load()
  }

  const respond = async (body, kind) => {
    setBusy(kind)
    try {
      const res = await orderAPI.respondItemIssue(orderId, body)
      const out = res?.data?.data || {}
      if (out.needsPayment) {
        setPayment({ quote: out.quote })
        load()
        return
      }
      if (kind === "remove") finish("Done! Your order is being prepared.")
      else if (kind === "cancel") finish("Order cancelled. Any refund is on its way.")
      else finish("Replacement sent to the restaurant.")
    } catch (err) {
      toast.error(errorText(err, "Something went wrong. Please try again."))
      load()
    } finally {
      setBusy("")
    }
  }

  const payShortfall = async () => {
    const shortfall = Number(payment?.quote?.shortfall || 0)
    if (!(shortfall > 0)) {
      await respond({ action: "replace" }, "replace")
      return
    }
    setBusy("pay")
    try {
      const amount = Math.max(1, Math.ceil(shortfall))
      const orderRes = await userAPI.createWalletTopupOrder(amount)
      const { razorpay } = orderRes?.data?.data || {}
      if (!razorpay?.orderId || !razorpay?.key) throw new Error("Payment gateway is not available")
      let profile = {}
      try {
        const p = await userAPI.getProfile()
        profile = p?.data?.data?.user || p?.data?.user || {}
      } catch {
        // prefill is optional
      }
      await initRazorpayPayment({
        key: razorpay.key,
        amount: razorpay.amount,
        currency: razorpay.currency || "INR",
        order_id: razorpay.orderId,
        name: await getCompanyNameAsync(),
        description: `Extra for replacement item(s) - ${rupees(amount)}`,
        prefill: {
          name: profile.name || "",
          email: profile.email || "",
          contact: String(profile.phone || "").replace(/\D/g, "").slice(-10),
        },
        notes: { type: "wallet_topup", reason: "item_replacement" },
        handler: async (response) => {
          try {
            await userAPI.verifyWalletTopupPayment({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
              amount,
            })
            await respond({ action: "replace" }, "replace")
          } catch (err) {
            toast.error(errorText(err, "Payment received but could not be applied. It is safe in your wallet."))
            load()
          } finally {
            setBusy("")
          }
        },
        onError: (err) => {
          toast.error(err?.description || "Payment failed. Please try again.")
          setBusy("")
        },
        onClose: () => setBusy(""),
      })
    } catch (err) {
      toast.error(errorText(err, "Could not start the payment"))
      setBusy("")
    }
  }

  const menu = Array.isArray(data?.menu) ? data.menu : []
  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? menu.filter((m) => `${m.name} ${m.variantName || ""} ${m.categoryName || ""}`.toLowerCase().includes(q)) : menu
  }, [menu, search])

  if (!open || dismissed) {
    // Keep a way back to the choice if the customer closed the sheet
    if (open && dismissed) {
      return (
        <button
          type="button"
          onClick={() => setDismissed(false)}
          className="fixed bottom-24 left-4 right-4 z-[60] rounded-2xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white shadow-lg">
          Some items are unavailable · tap to choose
          {secondsLeft != null ? ` (${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")})` : ""}
        </button>
      )
    }
    return null
  }

  const timer = secondsLeft != null ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` : ""
  const canReplace = (data?.actions || []).includes("replace")

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}>
        <motion.div
          className="w-full sm:max-w-md max-h-[90vh] bg-white dark:bg-[#1a1a1a] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
          initial={{ y: 40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 40, opacity: 0 }}>
          <div className="px-5 pt-5 pb-3 flex items-start gap-3">
            <div className="h-10 w-10 shrink-0 rounded-full bg-orange-100 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5 text-orange-600" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">Some items are unavailable</h3>
              <p className="text-sm text-gray-600 dark:text-gray-300 mt-0.5">
                {(issue.items || []).map(lineName).join(", ")}
              </p>
              {timer && (
                <p className="text-xs text-gray-500 mt-1">
                  {issue.status === "awaiting_payment" ? "Complete the payment in " : "Choose in "}
                  <span className="font-semibold text-orange-700">{timer}</span>
                  {issue.status === "awaiting_payment"
                    ? ", otherwise the item(s) will be removed"
                    : `, otherwise we'll remove ${issue.items?.length > 1 ? "them" : "it"}${prepaid ? " and refund you" : ""}`}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-800"
              aria-label="Close">
              <X className="w-5 h-5 text-gray-500" />
            </button>
          </div>

          <div className="px-5 pb-5 overflow-y-auto min-h-0 space-y-3">
            {payment ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-semibold text-amber-900">Pay {rupees(payment.quote?.extra)} more for the replacement</p>
                <p className="text-xs text-amber-800 mt-1">
                  Wallet balance {rupees(payment.quote?.walletBalance)}
                  {payment.quote?.shortfall > 0 ? ` · add ${rupees(Math.ceil(payment.quote.shortfall))} to continue` : ""}
                </p>
                <button
                  type="button"
                  onClick={payShortfall}
                  disabled={Boolean(busy)}
                  className="mt-3 w-full rounded-xl bg-amber-600 py-3 text-sm font-semibold text-white disabled:opacity-60 flex items-center justify-center gap-2">
                  {(busy === "pay" || busy === "replace") && <Loader2 className="w-4 h-4 animate-spin" />}
                  {payment.quote?.shortfall > 0 ? `Add ${rupees(Math.ceil(payment.quote.shortfall))} & confirm` : "Pay from wallet & confirm"}
                </button>
                <button
                  type="button"
                  onClick={() => respond({ action: "remove" }, "remove")}
                  disabled={Boolean(busy)}
                  className="mt-2 w-full rounded-xl py-2.5 text-sm font-semibold text-gray-700 hover:bg-amber-100 disabled:opacity-60">
                  Skip the replacement, just remove the item(s)
                </button>
              </div>
            ) : mode === "replace" ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2 rounded-xl border border-gray-200 px-3 py-2">
                  <Search className="w-4 h-4 text-gray-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search the menu"
                    className="flex-1 bg-transparent text-sm outline-none"
                  />
                </div>
                <div className="max-h-[38vh] overflow-y-auto divide-y divide-gray-100 rounded-xl border border-gray-100">
                  {filteredMenu.length === 0 && <p className="p-4 text-sm text-gray-500">No dishes found</p>}
                  {filteredMenu.map((m) => {
                    const key = `${m.itemId}|${m.variantId || ""}`
                    const qty = picked[key] || 0
                    return (
                      <div key={key} className="flex items-center gap-3 px-3 py-2.5">
                        <span
                          className={`shrink-0 h-3.5 w-3.5 rounded-sm border-2 flex items-center justify-center ${m.foodType === "Veg" ? "border-green-600" : "border-red-600"}`}>
                          <span className={`h-1.5 w-1.5 rounded-full ${m.foodType === "Veg" ? "bg-green-600" : "bg-red-600"}`} />
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                            {m.name}
                            {m.variantName ? ` (${m.variantName})` : ""}
                          </p>
                          <p className="text-xs text-gray-500">{rupees(m.price)}</p>
                        </div>
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => setPicked((p) => ({ ...p, [key]: 1 }))}
                            className="rounded-lg border border-green-600 px-3 py-1 text-xs font-bold text-green-700">
                            ADD
                          </button>
                        ) : (
                          <div className="flex items-center gap-1 rounded-lg border border-green-600 px-1">
                            <button type="button" onClick={() => setPicked((p) => ({ ...p, [key]: qty - 1 }))} className="p-1" aria-label="Less">
                              <Minus className="w-3.5 h-3.5 text-green-700" />
                            </button>
                            <span className="text-xs font-bold text-green-700 min-w-[16px] text-center">{qty}</span>
                            <button
                              type="button"
                              onClick={() => setPicked((p) => ({ ...p, [key]: Math.min(20, qty + 1) }))}
                              className="p-1"
                              aria-label="More">
                              <Plus className="w-3.5 h-3.5 text-green-700" />
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                <div className="rounded-xl bg-gray-50 dark:bg-gray-900 px-3 py-2 min-h-[40px]">
                  {quoteLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-gray-500" />
                  ) : quote ? (
                    <QuoteLine quote={quote} prepaid={prepaid} />
                  ) : (
                    <p className="text-xs text-gray-500">Add dishes to see the new total</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("choose")
                      setPicked({})
                    }}
                    disabled={Boolean(busy)}
                    className="flex-1 rounded-xl border border-gray-300 py-3 text-sm font-semibold text-gray-700 disabled:opacity-60">
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => respond({ action: "replace", items: pickedItems }, "replace")}
                    disabled={!quote || quoteLoading || Boolean(busy)}
                    className="flex-1 rounded-xl bg-green-600 py-3 text-sm font-semibold text-white disabled:opacity-50 flex items-center justify-center gap-2">
                    {busy === "replace" && <Loader2 className="w-4 h-4 animate-spin" />}
                    Confirm
                  </button>
                </div>
              </div>
            ) : mode === "confirmCancel" ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
                <p className="text-sm font-semibold text-red-800">Cancel the whole order?</p>
                <p className="text-xs text-red-700 mt-1">
                  {prepaid ? "You'll get a full refund." : "You won't be charged anything."}
                </p>
                <div className="flex gap-2 mt-3">
                  <button
                    type="button"
                    onClick={() => setMode("choose")}
                    disabled={Boolean(busy)}
                    className="flex-1 rounded-xl border border-gray-300 bg-white py-2.5 text-sm font-semibold text-gray-700">
                    Keep order
                  </button>
                  <button
                    type="button"
                    onClick={() => respond({ action: "cancel" }, "cancel")}
                    disabled={Boolean(busy)}
                    className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-semibold text-white disabled:opacity-60 flex items-center justify-center gap-2">
                    {busy === "cancel" && <Loader2 className="w-4 h-4 animate-spin" />}
                    Cancel order
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => respond({ action: "remove" }, "remove")}
                  disabled={Boolean(busy)}
                  className="w-full text-left rounded-2xl border-2 border-green-600 bg-green-50 p-4 disabled:opacity-60">
                  <p className="text-sm font-bold text-green-800 flex items-center gap-2">
                    {busy === "remove" && <Loader2 className="w-4 h-4 animate-spin" />}
                    Remove {issue.items?.length > 1 ? "them" : "it"} & continue
                  </p>
                  <QuoteLine quote={data?.removeQuote} prepaid={prepaid} />
                  {prepaid && data?.removeQuote?.refund > 0 && (
                    <p className="text-[11px] text-gray-500 mt-0.5">
                      {data?.paymentMethod === "wallet" ? "Refunded to your wallet instantly" : "Refunded to your original payment method"}
                    </p>
                  )}
                </button>

                {canReplace && (
                  <button
                    type="button"
                    onClick={() => setMode("replace")}
                    disabled={Boolean(busy)}
                    className="w-full text-left rounded-2xl border border-gray-200 p-4 hover:border-gray-300 disabled:opacity-60">
                    <p className="text-sm font-bold text-gray-900 dark:text-white">Replace with something else</p>
                    <p className="text-xs text-gray-600 mt-1">
                      Pick other dishes from this restaurant.
                      {prepaid ? " Pay the difference from your wallet, or get the difference back." : ""}
                    </p>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setMode("confirmCancel")}
                  disabled={Boolean(busy)}
                  className="w-full rounded-2xl py-3 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60">
                  Cancel the whole order
                </button>
              </>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  )
}
