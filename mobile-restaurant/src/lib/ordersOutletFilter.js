// Port of utils/ordersOutletFilter.js: the branch filter of the Orders screen (main restaurant
// only). "all" = every branch, "main" = the main restaurant only, otherwise one outlet's id.
// Kept outside React so every orders list and the branch tabs share one value.
import { useSyncExternalStore } from "react";

let selected = "all";
const listeners = new Set();

export const getOrdersOutletFilter = () => selected;

export const setOrdersOutletFilter = (value) => {
  const next = String(value || "all");
  if (next === selected) return;
  selected = next;
  listeners.forEach((fn) => fn());
};

const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export const useOrdersOutletFilter = () => useSyncExternalStore(subscribe, getOrdersOutletFilter, () => "all");

// orderId -> {name, isMain}, filled by the orders hook so cards can show a branch badge.
const outletNameByOrder = new Map();

export const recordOrderOutlets = (rows = []) => {
  for (const row of rows) {
    if (row?._id && row?.outlet?.name) {
      outletNameByOrder.set(String(row._id), { name: row.outlet.name, isMain: Boolean(row.outlet.isMain) });
    }
  }
};

export const getOrderOutlet = (orderId) => outletNameByOrder.get(String(orderId || "")) || null;

// Reset on logout / account switch so one account's branch never leaks into another.
export const resetOrdersOutletFilter = () => {
  selected = "all";
  outletNameByOrder.clear();
  listeners.forEach((fn) => fn());
};
