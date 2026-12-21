// Take Away (self pickup), customer side. Web: takeawayAPI (services/api/index.js).
// The backend mounts these behind login (USER role).
import { api } from "./client";

// Restaurants with take away turned on (distance and open status included). Params: {lat, lng, ...}
export function getTakeawayRestaurants(params = {}) {
  return api.get("/food/takeaway/restaurants", { params });
}

// Instant window and pickup-later window (admin configurable).
export function getTakeawayConfig() {
  return api.get("/food/takeaway/config");
}

// Customer reached the restaurant: unlocks the pickup OTP and alerts the restaurant. data: {order}
export function markTakeawayReached(orderId) {
  return api.post(`/food/takeaway/orders/${encodeURIComponent(String(orderId))}/reached`, {});
}
