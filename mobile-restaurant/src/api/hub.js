// Multi-outlet hub: a main restaurant manages its own outlets. Web: hubAPI (services/api/index.js).
// An outlet is a separate restaurant account (email + password login, see loginOutlet in ./auth).
import { api } from "./client";

// GET /food/restaurant/hubs -> data: {outlets[]}
export function listOutlets() {
  return api.get("/food/restaurant/hubs");
}

/**
 * POST /food/restaurant/hubs {name, formattedAddress, addressLine1, city, pincode, area, state,
 * latitude, longitude, email, password, contactNumber} -> data: {outlet}. The outlet starts
 * "pending" until an admin approves it.
 */
export function createOutlet(body) {
  return api.post("/food/restaurant/hubs", body ?? {});
}

// PATCH /food/restaurant/hubs/:id (same fields; password optional; {isActive} toggles the outlet).
// Editing a rejected outlet resubmits it for approval.
export function updateOutlet(id, body) {
  return api.patch(`/food/restaurant/hubs/${String(id)}`, body ?? {});
}

// DELETE /food/restaurant/hubs/:id. Past orders and earnings are kept.
export function deleteOutlet(id) {
  return api.delete(`/food/restaurant/hubs/${String(id)}`);
}

// GET /food/restaurant/hubs/earnings -> data: {total:{earned, available, pendingWithdrawals, withdrawn},
// restaurants:[{restaurantId, name, isMain, earned, ...}]}
export function getHubEarnings() {
  return api.get("/food/restaurant/hubs/earnings");
}

// GET /food/restaurant/hubs/scope -> data: {isHubOwner, isOutlet, hasOutlets,
// members:[{restaurantId, name, isMain}]} (main restaurant first). Used by the orders branch
// tabs, the payout branch switcher and the Explore items.
export function getHubScope() {
  return api.get("/food/restaurant/hubs/scope");
}

// POST /food/restaurant/hubs/:id/switch -> data: {accessToken, refreshToken, user, outlet:{name},
// switchedFrom:{name}}: an outlet session for the hub owner ("Open" on the outlets page).
export function switchToOutlet(id) {
  return api.post(`/food/restaurant/hubs/${String(id)}/switch`);
}

// POST /food/restaurant/hubs/copy-menu {outletId?} -> data: {itemsCopied, addonsCopied}.
// The hub owner passes the outlet id; an outlet passes nothing (copies from its main restaurant).
export function copyHubMenu(outletId) {
  return api.post("/food/restaurant/hubs/copy-menu", outletId ? { outletId } : {});
}
