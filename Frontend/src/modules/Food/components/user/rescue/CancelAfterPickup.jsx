import { useState } from "react"
import { toast } from "sonner"
import { Loader2, AlertTriangle } from "lucide-react"
import { Button } from "@food/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@food/components/ui/dialog"
import { Textarea } from "@food/components/ui/textarea"
import { orderAPI } from "@food/api"

const PICKED_UP_STATUSES = ["picked_up", "reached_drop"]

/** True when the customer may cancel with a fee (picked up, paid online / wallet, not a rescue order). */
export function canOfferCancelAfterPickup(order) {
  if (!order) return false
  const status = String(order.status || order.orderStatus || "").toLowerCase()
  if (!PICKED_UP_STATUSES.includes(status)) return false
  if (order.rescue?.isRescue) return false
  if (order.deliveryVerification?.dropOtp?.verified) return false
  const method = String(order.payment?.method || order.paymentMethod || "").toLowerCase()
  return method === "razorpay" || method === "wallet"
}

/**
 * "Cancel order" for an order the rider already picked up. Shows the admin-set cancellation fee
 * and the refund before the customer confirms. The food then goes to Food Rescue.
 */
export default function CancelAfterPickup({ order, lookupId, onCancelled }) {
  const [open, setOpen] = useState(false)
  const [quote, setQuote] = useState(null)
  const [loadingQuote, setLoadingQuote] = useState(false)
  const [reason, setReason] = useState("")
  const [refundDestination, setRefundDestination] = useState("wallet")
  const [submitting, setSubmitting] = useState(false)

  if (!canOfferCancelAfterPickup(order)) return null

  const id = lookupId || order?.mongoId || order?.orderId || order?.id

  const openDialog = async () => {
    setLoadingQuote(true)
    try {
      const res = await orderAPI.getCancelAfterPickupQuote(id)
      const data = res?.data?.data
      if (!data?.allowed) {
        toast.error(data?.message || "This order can no longer be cancelled.")
        return
      }
      setQuote(data)
      setRefundDestination(data.refundDestinations?.includes("wallet") ? "wallet" : "source")
      setOpen(true)
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not load cancellation details")
    } finally {
      setLoadingQuote(false)
    }
  }

  const confirm = async () => {
    if (!quote) return
    setSubmitting(true)
    try {
      const res = await orderAPI.cancelAfterPickup(id, {
        reason: reason.trim(),
        expectedFee: quote.cancellationFee,
        refundDestination,
      })
      const result = res?.data?.data || {}
      const refund = result.refund || {}
      toast.success(
        refund.amount > 0
          ? refund.destination === "wallet"
            ? `Order cancelled. ₹${refund.amount} refunded to your wallet.`
            : `Order cancelled. ₹${refund.amount} will reach your account in 5-7 working days.`
          : "Order cancelled."
      )
      setOpen(false)
      setReason("")
      onCancelled?.(result.order)
    } catch (err) {
      const code = err?.response?.data?.code
      const message = err?.response?.data?.message || "Failed to cancel order"
      toast.error(message)
      if (code === "FEE_CHANGED") {
        // Fee changed in between: show the new amounts
        try {
          const res = await orderAPI.getCancelAfterPickupQuote(id)
          if (res?.data?.data?.allowed) setQuote(res.data.data)
          else setOpen(false)
        } catch {
          setOpen(false)
        }
      } else {
        setOpen(false)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <div className="flex flex-col gap-2">
        <Button
          variant="outline"
          className="w-full text-red-600 border-red-100 hover:bg-red-50 h-12 rounded-xl font-semibold"
          onClick={openDialog}
          disabled={loadingQuote}
        >
          {loadingQuote ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
          Cancel Order
        </Button>
        <p className="text-[10px] text-gray-400 text-center px-4">
          Your order has been picked up. A cancellation fee applies.
        </p>
      </div>

      <Dialog open={open} onOpenChange={(v) => !submitting && setOpen(v)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md max-h-[90vh] overflow-y-auto p-5 sm:p-6 rounded-2xl">
          <DialogHeader className="text-left pr-10">
            <DialogTitle className="text-lg font-bold leading-snug text-gray-900 dark:text-white">
              Cancel picked-up order?
            </DialogTitle>
          </DialogHeader>
          {quote && (
            <div className="mt-4 space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <p className="text-sm leading-relaxed">
                  The rider already has your food. If you cancel now, a cancellation fee is charged and the food is
                  offered to someone nearby.
                </p>
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800 text-sm overflow-hidden bg-white dark:bg-gray-900/40">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-gray-600 dark:text-gray-400">You paid</span>
                  <span className="font-medium text-gray-900 dark:text-gray-100">₹{quote.paidAmount}</span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="text-gray-600 dark:text-gray-400">Cancellation fee</span>
                  <span className="font-semibold text-red-600">− ₹{quote.cancellationFee}</span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50/70 dark:bg-gray-800/40">
                  <span className="font-semibold text-gray-900 dark:text-white">Refund</span>
                  <span className="font-bold text-green-700 dark:text-green-400">₹{quote.refundAmount}</span>
                </div>
              </div>

              {quote.refundAmount > 0 && (quote.refundDestinations || []).length > 1 && (
                <div className="space-y-2">
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">Refund to</p>
                  <div className="space-y-2">
                    {[
                      { value: "wallet", label: "Wallet (instant)" },
                      { value: "source", label: "Original payment method (5-7 working days)" },
                    ].map((opt) => (
                      <label
                        key={opt.value}
                        className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                          refundDestination === opt.value
                            ? "border-primary/60 bg-primary/5 dark:border-primary/60 dark:bg-primary/10"
                            : "border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="cap-refund-destination"
                          value={opt.value}
                          checked={refundDestination === opt.value}
                          onChange={() => setRefundDestination(opt.value)}
                          disabled={submitting}
                          className="shrink-0 accent-primary"
                        />
                        <span className="text-sm text-gray-700 dark:text-gray-300 leading-snug">{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason (optional)"
                className="w-full min-h-[80px] resize-none rounded-xl border-gray-200 dark:border-gray-700 px-3.5 py-2.5 text-sm"
                disabled={submitting}
              />

              <div className="flex gap-3 pt-1">
                <Button
                  variant="outline"
                  className="flex-1 h-11 rounded-xl font-semibold"
                  onClick={() => setOpen(false)}
                  disabled={submitting}
                >
                  Keep order
                </Button>
                <Button
                  className="flex-1 h-11 rounded-xl font-semibold bg-red-600 hover:bg-red-700 text-white"
                  onClick={confirm}
                  disabled={submitting}
                >
                  {submitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
                  Cancel & pay ₹{quote.cancellationFee}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
