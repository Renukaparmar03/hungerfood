/**
 * "Food ready in ~X min" for a home delivery order the kitchen is working on, from the time the
 * restaurant promised (prepReadyBy). Null when there is nothing to show.
 */
export function prepTimeText(order, now = Date.now()) {
  if (!order?.prepReadyBy || order.fulfillmentType === "takeaway") return null;
  const status = String(order.orderStatus || order.status || "").toLowerCase();
  if (status !== "confirmed" && status !== "preparing") return null;
  const minutes = Math.ceil((new Date(order.prepReadyBy).getTime() - now) / 60000);
  if (!Number.isFinite(minutes)) return null;
  return minutes > 0 ? `Food ready in ~${minutes} min` : "Almost ready";
}
