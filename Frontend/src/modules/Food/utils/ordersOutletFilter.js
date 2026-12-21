import { useSyncExternalStore } from "react"

/**
 * Branch filter for the restaurant Orders page (main restaurant only).
 * "all" = every branch, "main" = the main restaurant only, otherwise one outlet's id.
 * Kept outside React so every orders list (new / preparing / ready / ...) and the
 * tabs component share one value without prop drilling through a 4000 line page.
 */
let selected = "all"
const listeners = new Set()

export const getOrdersOutletFilter = () => selected

export const setOrdersOutletFilter = (value) => {
  const next = String(value || "all")
  if (next === selected) return
  selected = next
  listeners.forEach((fn) => fn())
}

const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const useOrdersOutletFilter = () =>
  useSyncExternalStore(subscribe, getOrdersOutletFilter, () => "all")

/** orderId -> branch name, filled by the orders hook so cards can show a badge. */
const outletNameByOrder = new Map()

export const recordOrderOutlets = (rows = []) => {
  for (const row of rows) {
    if (row?._id && row?.outlet?.name) {
      outletNameByOrder.set(String(row._id), { name: row.outlet.name, isMain: Boolean(row.outlet.isMain) })
    }
  }
}

export const getOrderOutlet = (orderId) => outletNameByOrder.get(String(orderId || "")) || null

/** Reset on logout / account switch so one account's branch never leaks into another. */
export const resetOrdersOutletFilter = () => {
  selected = "all"
  outletNameByOrder.clear()
  listeners.forEach((fn) => fn())
}
