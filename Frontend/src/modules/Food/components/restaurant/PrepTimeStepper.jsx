import { useState } from "react"
import { Minus, Plus } from "lucide-react"
import { toast } from "sonner"
import { restaurantAPI } from "@food/api"

/** − / + one minute on a running preparation timer. Calls onChanged once the server saved it. */
export default function PrepTimeStepper({ orderKey, onChanged }) {
  const [busy, setBusy] = useState(false)

  const change = async (event, deltaMinutes) => {
    // The card itself opens the order details; the buttons must not.
    event.stopPropagation()
    if (busy) return
    setBusy(true)
    try {
      await restaurantAPI.adjustPrepTime(orderKey, deltaMinutes)
      await onChanged?.()
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to update preparation time")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {[
        [-1, Minus, "Remove one minute"],
        [1, Plus, "Add one minute"],
      ].map(([delta, Icon, label]) => (
        <button
          key={delta}
          type="button"
          disabled={busy}
          onClick={(e) => change(e, delta)}
          aria-label={label}
          className="h-5 w-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-700 hover:bg-gray-100 disabled:opacity-40">
          <Icon className="w-3 h-3" />
        </button>
      ))}
    </div>
  )
}
