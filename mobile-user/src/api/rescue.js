// Food Rescue deals for customers. Web: rescueAPI (services/api/index.js).
import { api } from "./client";

// Params: {lat, lng}. data: {enabled, live: [deal], hub: [deal], myClaim: deal | null, hubName, hubDeliveryRadiusKm, serverTime}
export function getRescueDeals(params = {}) {
  return api.get("/food/rescue/deals", { params });
}

export function getRescueDeal(rescueId, params = {}) {
  return api.get(`/food/rescue/deals/${String(rescueId)}`, { params });
}

// Body: {address, paymentMethod: "wallet" | "razorpay"}. Same body {} resumes an open reservation.
// data: {order, razorpay | null, deal, paymentExpiresAt}. Error codes: RESCUE_TAKEN, RESCUE_EXPIRED, TOO_FAR, OWN_ORDER, CLAIM_OPEN.
export function claimRescueDeal(rescueId, body = {}) {
  return api.post(`/food/rescue/deals/${String(rescueId)}/claim`, body ?? {});
}

export function releaseRescueDeal(rescueId) {
  return api.post(`/food/rescue/deals/${String(rescueId)}/release`, {});
}
