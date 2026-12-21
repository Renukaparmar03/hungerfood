// Take Away (customer self pickup), restaurant side. Web: takeawayAPI.getRestaurantSettings/
// setRestaurantEnabled/getRestaurantOrders/verifyOtp. Accept / reject / mark ready reuse ./orders.
import { api } from "./client";

// GET /food/restaurant/takeaway -> data: {takeawayEnabled, ...rules}
export function getTakeawaySettings() {
  return api.get("/food/restaurant/takeaway");
}

// PATCH /food/restaurant/takeaway {takeawayEnabled}. Turning it off hides the restaurant from the
// customer's Take Away page; orders already placed are still completed.
export function setTakeawayEnabled(takeawayEnabled) {
  return api.patch("/food/restaurant/takeaway", { takeawayEnabled: Boolean(takeawayEnabled) });
}

/**
 * GET /food/restaurant/orders?fulfillmentType=takeaway&limit=50&page=1 -> data: {orders, meta}.
 * Raw backend rows (orderStatus created | confirmed | preparing | ready_for_pickup | delivered |
 * cancelled_*), each with takeaway {mode: "instant"|"later", pickupAt, readyBy, instantMinMinutes,
 * instantMaxMinutes, customerReached, customerReachedAt, handedOverAt, noShow}.
 */
export function getTakeawayOrders(params = {}) {
  return api.get("/food/restaurant/orders", {
    params: { fulfillmentType: "takeaway", limit: 50, page: 1, ...params },
  });
}

// POST /food/restaurant/orders/:id/takeaway/verify-otp {otp} -> the customer's 4-digit OTP hands
// the order over (status delivered).
export function verifyTakeawayOtp(orderId, otp) {
  return api.post(`/food/restaurant/orders/${encodeURIComponent(String(orderId))}/takeaway/verify-otp`, {
    otp: String(otp || ""),
  });
}
