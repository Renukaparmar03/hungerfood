import { useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Minus, Plus, Loader2, PackageX } from "lucide-react"
import { toast } from "sonner"
import { restaurantAPI } from "@food/api"

/**
 * Restaurant marks some items of a NEW order as unavailable. The customer then removes them,
 * picks a replacement or cancels (the order waits for them, max 5 minutes).
 */
export default function UnavailableItemsModal({ open, order, prepTimeMinutes = null, onClose, onReported }) {
  const items = Array.isArray(order?.items) ? order.items : []
  const [missing, setMissing] = useState({})
  const [markOutOfStock, setMarkOutOfStock] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const orderId = order?.orderMongoId || order?._id || order?.mongoId || order?.orderId
  const totalQty = items.reduce((n, it) => n + (Number(it?.quantity) || 1), 0)
  const missingQty = Object.values(missing).reduce((n, q) => n + q, 0)
  const allMissing = totalQty > 0 && missingQty >= totalQty

  const setQty = (index, qty) => {
    const max = Number(items[index]?.quantity) || 1
    const next = Math.max(0, Math.min(max, qty))
    setMissing((prev) => {
      const copy = { ...prev }
      if (next > 0) copy[index] = next
      else delete copy[index]
      return copy
    })
  }

  const close = () => {
    if (submitting) return
    setMissing({})
    onClose?.()
  }

  const submit = async () => {
    if (!orderId || missingQty === 0 || allMissing || submitting) return
    setSubmitting(true)
    try {
      const res = await restaurantAPI.reportUnavailableItems(orderId, {
        items: Object.entries(missing).map(([lineIndex, quantity]) => ({ lineIndex: Number(lineIndex), quantity })),
        markOutOfStock,
        ...(prepTimeMinutes ? { prepTimeMinutes: Math.round(Number(prepTimeMinutes)) } : {}),
      })
      toast.success("Customer has been asked. The order will update once they respond (max 5 min).")
      setMissing({})
      onReported?.(res?.data?.data?.order || null)
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not update the order. Please try again.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4 pb-[110px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={close}>
          <motion.div
            className="restaurant-modal-panel max-w-md w-full max-h-[85vh] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}>
            <div className="px-4 py-4 border-b border-gray-200">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <PackageX className="w-5 h-5 text-orange-600" />
                Items not available
              </h3>
              <p className="text-sm text-gray-500 mt-1">
                Select what you don&apos;t have. The customer can remove it, pick something else, or cancel.
              </p>
            </div>

            <div className="px-4 py-3 flex-1 overflow-y-auto min-h-0 space-y-2">
              {items.map((item, index) => {
                const qty = missing[index] || 0
                const max = Number(item?.quantity) || 1
                return (
                  <div
                    key={`${item?.itemId || item?.name}-${index}`}
                    className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${qty > 0 ? "border-orange-300 bg-orange-50" : "border-gray-200"}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-gray-900 truncate">
                        {item?.name}
                        {item?.variantName ? ` (${item.variantName})` : ""}
                      </p>
                      <p className="text-xs text-gray-500">Ordered: {max}</p>
                    </div>
                    <div className="flex items-center gap-1 rounded-full border border-gray-200 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => setQty(index, qty - 1)}
                        disabled={qty === 0}
                        className="p-1.5 rounded-full hover:bg-gray-100 disabled:opacity-40"
                        aria-label={`Fewer missing ${item?.name}`}>
                        <Minus className="w-4 h-4 text-gray-700" />
                      </button>
                      <span className="text-sm font-semibold min-w-[64px] text-center">
                        {qty === 0 ? "Available" : `${qty} missing`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQty(index, qty + 1)}
                        disabled={qty >= max}
                        className="p-1.5 rounded-full hover:bg-gray-100 disabled:opacity-40"
                        aria-label={`More missing ${item?.name}`}>
                        <Plus className="w-4 h-4 text-gray-700" />
                      </button>
                    </div>
                  </div>
                )
              })}

              {allMissing && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                  Nothing would be left in this order. Please reject the order instead.
                </p>
              )}

              <label className="flex items-center gap-2 pt-1 text-sm text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={markOutOfStock}
                  onChange={(e) => setMarkOutOfStock(e.target.checked)}
                  className="h-4 w-4 accent-orange-600"
                />
                Also mark these dishes out of stock in my menu
              </label>
            </div>

            <div className="px-4 py-4 bg-gray-50 border-t border-gray-200 flex gap-3">
              <button
                type="button"
                onClick={close}
                disabled={submitting}
                className="flex-1 bg-white border-2 border-gray-300 text-gray-700 py-3 rounded-lg font-semibold text-sm hover:bg-gray-50 disabled:opacity-60">
                Back
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={missingQty === 0 || allMissing || submitting}
                className="flex-1 bg-orange-600 text-white py-3 rounded-lg font-semibold text-sm hover:bg-orange-700 disabled:opacity-50 flex items-center justify-center gap-2">
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Ask customer
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
