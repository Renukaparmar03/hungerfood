import mongoose from 'mongoose';
import { FoodOrder } from '../models/order.model.js';
import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodFeeSettings } from '../../admin/models/feeSettings.model.js';
import { FoodBusinessSettings } from '../../admin/models/businessSettings.model.js';
import { resolveCouponForOrder } from './offer-engine.service.js';
import { FoodZone } from '../../admin/models/zone.model.js';
import { checkAddressInRestaurantZone } from '../../shared/zoneGeo.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import { haversineKm } from './order.helpers.js';
import { getDrivingDistances } from '../../../../services/googleMaps.service.js';
import { resolveSurgeCharge } from '../../admin/services/surgeCharge.service.js';
import { loadFloorMap, applyFloorToItems } from './floorPrice.service.js';

export async function calculateOrderPricing(userId, dto) {
  const restaurant = await FoodRestaurant.findById(dto.restaurantId)
    .select("status location itemDiscounts zoneId")
    .lean();
  if (!restaurant) throw new ValidationError("Restaurant not found");

  const businessSettings = await FoodBusinessSettings.findOne().select('maintenanceMode').lean();
  if (businessSettings?.maintenanceMode) {
    let isIndore = false;
    if (restaurant.zoneId) {
      const zone = await FoodZone.findById(restaurant.zoneId).select('name').lean();
      if (zone && zone.name && zone.name.toLowerCase() === 'indore') {
        isIndore = true;
      }
    }
    if (!isIndore) {
      throw new ValidationError('Ordering is temporarily unavailable due to maintenance. Please try again later.');
    }
  }

  if (restaurant.status !== "approved")
    throw new ValidationError("Restaurant not available");

  // Checkout shows this and blocks Place Order; createOrder enforces it. Only checked once an
  // address is selected (the cart also prices without one).
  let addressZoneError = null;
  if (dto.fulfillmentType !== "takeaway" && dto?.deliveryAddress?.location?.coordinates) {
    const zoneCheck = await checkAddressInRestaurantZone(restaurant, dto.deliveryAddress.location.coordinates);
    if (!zoneCheck.ok) addressZoneError = { code: zoneCheck.code, message: zoneCheck.message };
  }

  const floorMap = await loadFloorMap(dto.items);
  const floored = applyFloorToItems(dto.items, floorMap);
  const items = floored.items;
  let itemDiscountTotal = 0;
  let subtotal = 0;
  let eligibleSubtotalForCoupon = 0;

  items.forEach((it) => {
    let price = Number(it.price) || 0;
    const qty = Number(it.quantity) || 1;
    let hasItemDiscount = false;
    
    // The frontend already sends the discounted price in it.price.
    // If we need to calculate itemDiscountTotal, we should rely on originalPrice sent by frontend,
    // but since it's not sent, we skip re-applying the discount to avoid double discounting.
    // In a future secure update, backend should fetch item prices from DB and apply discounts here.
    
    subtotal += price * qty;
    if (!hasItemDiscount) {
      eligibleSubtotalForCoupon += price * qty;
    }
  });
  itemDiscountTotal = Math.floor(itemDiscountTotal);

  const feeSettings = await FoodFeeSettings.findOne({ isActive: true })
    .sort({ createdAt: -1 })
    .lean();

  if (!feeSettings) {
    throw new ValidationError("Fee settings are not configured by admin.");
  }

  const packagingFee = feeSettings.packagingFee != null ? Number(feeSettings.packagingFee) : NaN;
  if (!Number.isFinite(packagingFee)) {
    throw new ValidationError("Packaging fee is not configured by admin.");
  }

  const platformFee = feeSettings.platformFee != null ? Number(feeSettings.platformFee) : NaN;
  if (!Number.isFinite(platformFee)) {
    throw new ValidationError("Platform fee is not configured by admin.");
  }

  const freeUpTo = Number(feeSettings.freeDeliveryUpTo || 0);
  let distanceKm = null;
  if (
    restaurant?.location?.coordinates?.length === 2 &&
    dto?.deliveryAddress?.location?.coordinates?.length === 2
  ) {
    const [rLng, rLat] = restaurant.location.coordinates;
    const [dLng, dLat] = dto.deliveryAddress.location.coordinates;
    try {
      const origin = { lat: rLat, lng: rLng };
      const dests = [{ id: "delivery", lat: dLat, lng: dLng }];
      const distances = await getDrivingDistances(origin, dests);
      const distInfo = distances.get("delivery");
      
      if (distInfo && distInfo.distanceValue) {
        distanceKm = distInfo.distanceValue / 1000;
      } else {
        const d = haversineKm(rLat, rLng, dLat, dLng);
        distanceKm = Number.isFinite(d) ? d : null;
      }
    } catch (err) {
      const d = haversineKm(rLat, rLng, dLat, dLng);
      distanceKm = Number.isFinite(d) ? d : null;
    }
  }
  let deliveryFee = 0;
  let deliveryFeeBreakdown = null;
  if (
    Number.isFinite(freeUpTo) &&
    freeUpTo > 0 &&
    subtotal >= freeUpTo
  ) {
    deliveryFee = 0;
  } else {
    const ranges = Array.isArray(feeSettings.deliveryFeeRanges)
      ? [...feeSettings.deliveryFeeRanges]
      : [];
    if (ranges.length > 0) {
      ranges.sort((a, b) => Number(a.min) - Number(b.min));
      let matched = null;
      for (let i = 0; i < ranges.length; i += 1) {
        const r = ranges[i] || {};
        const min = Number(r.min);
        const max = Number(r.max);
        const fee = Number(r.fee);
        if (
          !Number.isFinite(min) ||
          !Number.isFinite(max) ||
          !Number.isFinite(fee)
        ) {
          continue;
        }
        const isLast = i === ranges.length - 1;
        if (!Number.isFinite(distanceKm)) {
          continue;
        }
        const inRange = isLast
          ? distanceKm >= min
          : distanceKm >= min && distanceKm < max;
        if (inRange) {
          matched = fee;
          if (Number.isFinite(distanceKm)) {
            deliveryFeeBreakdown = {
              source: "distance",
              distanceKm,
              minKm: min,
              maxKm: max,
              fee,
            };
          }
          break;
        }
      }

      if (Number.isFinite(distanceKm) && !Number.isFinite(matched)) {
        const lastRange = ranges[ranges.length - 1];
        const lastFee = lastRange && Number.isFinite(Number(lastRange.fee))
          ? Number(lastRange.fee)
          : null;
        matched =
          lastFee ??
          (feeSettings.deliveryFee != null ? Number(feeSettings.deliveryFee) : 0);
        if (Number.isFinite(matched)) {
          deliveryFeeBreakdown = {
            source: 'distance',
            distanceKm,
            fee: matched,
            fallback: true,
          };
        }
      }

      deliveryFee = Number.isFinite(matched)
        ? matched
        : (feeSettings.deliveryFee != null ? Number(feeSettings.deliveryFee) : NaN);
    } else {
      deliveryFee = feeSettings.deliveryFee != null ? Number(feeSettings.deliveryFee) : NaN;
    }
    
    // Take away has no delivery fee (zeroed below), so a missing admin fee must not block it.
    if (!Number.isFinite(deliveryFee) && dto.fulfillmentType !== "takeaway") {
      throw new ValidationError("Base delivery fee is not configured by admin.");
    }
  }

  // Take away: customer collects from the restaurant -> no delivery fee, no surge.
  if (dto.fulfillmentType === "takeaway") {
    deliveryFee = 0;
    deliveryFeeBreakdown = null;
  }

  const gstRate = feeSettings.gstRate != null ? Number(feeSettings.gstRate) : 0;
  const gstOnDeliveryFee = feeSettings.gstOnDeliveryFee != null ? Number(feeSettings.gstOnDeliveryFee) : 0;
  const gstOnPlatformFee = feeSettings.gstOnPlatformFee != null ? Number(feeSettings.gstOnPlatformFee) : 0;
  const gstOnPackagingFee = feeSettings.gstOnPackagingFee != null ? Number(feeSettings.gstOnPackagingFee) : 0;

  const itemTax = (Number.isFinite(gstRate) && gstRate > 0) ? (subtotal * (gstRate / 100)) : 0;
  const deliveryTax = (Number.isFinite(gstOnDeliveryFee) && gstOnDeliveryFee > 0) ? (deliveryFee * (gstOnDeliveryFee / 100)) : 0;
  const platformTax = (Number.isFinite(gstOnPlatformFee) && gstOnPlatformFee > 0) ? (platformFee * (gstOnPlatformFee / 100)) : 0;
  const packagingTax = (Number.isFinite(gstOnPackagingFee) && gstOnPackagingFee > 0) ? (packagingFee * (gstOnPackagingFee / 100)) : 0;

  const tax = Math.round(itemTax + deliveryTax + platformTax + packagingTax);

  const coupon = await resolveCouponForOrder({
    userId,
    restaurantId: dto.restaurantId,
    zoneId: dto.zoneId || restaurant.zoneId,
    items,
    subtotal,
    deliveryFee,
    paymentMethod: dto.paymentMethod === "card" ? "razorpay" : dto.paymentMethod,
    code: dto.couponCode,
    // Rock-bottom price: a coupon can never push any item below its floor price.
    maxItemDiscount: floored.maxDiscountable,
  });
  const codeRaw = dto.couponCode ? String(dto.couponCode).trim().toUpperCase() : "";
  const couponError = coupon.couponError;
  const floorCapped = floored.adjusted;
  const itemCouponDiscount = coupon.discount;
  const deliveryDiscount = Math.min(coupon.deliveryDiscount, Math.floor(deliveryFee));
  const discount = itemCouponDiscount + deliveryDiscount;
  const appliedCoupon = coupon.code && !couponError
    ? { code: coupon.code, discount, deliveryDiscount, cashback: coupon.cashback, appliedBy: coupon.appliedBy }
    : null;
  const cashbackAmount = appliedCoupon ? coupon.cashback : 0;
  const couponDiscount = discount;
  const totalDiscount = couponDiscount;

  // Surge: highest matching area (circle AND its zone). No GST. Platform keeps it.
  const surge = await resolveSurgeCharge(
    feeSettings,
    dto?.deliveryAddress?.location?.coordinates,
  );
  const surgeCharge = dto.fulfillmentType !== "takeaway" && surge.amount > 0 ? surge.amount : 0;

  const totalBeforeDiscount = subtotal + deliveryFee + tax + platformFee + packagingFee + surgeCharge;
  const total = Math.max(0, totalBeforeDiscount - totalDiscount);

  return {
    pricing: {
      subtotal,
      tax,
      taxBreakdown: {
        itemTax,
        deliveryTax,
        platformTax,
        packagingTax
      },
      packagingFee,
      deliveryFee,
      deliveryFeeBreakdown: deliveryFeeBreakdown || undefined,
      freeDeliveryUpTo: Number.isFinite(freeUpTo) ? freeUpTo : undefined,
      platformFee,
      surgeCharge,
      surgeLabel: surgeCharge > 0 ? surge.label : "",
      discount: totalDiscount,
      itemDiscount: itemDiscountTotal > 0 ? itemDiscountTotal : undefined,
      couponDiscount: couponDiscount > 0 ? couponDiscount : undefined,
      total,
      currency: "INR",
      couponCode: appliedCoupon?.code || codeRaw || null,
      appliedCoupon,
      couponError,
      deliveryDiscount: deliveryDiscount > 0 ? deliveryDiscount : undefined,
      cashbackAmount: cashbackAmount > 0 ? cashbackAmount : undefined,
      couponFundedBy: appliedCoupon ? coupon.fundedBy : undefined,
      floorCapped: floorCapped || undefined,
      addressOutOfZone: addressZoneError ? true : undefined,
      addressZoneError: addressZoneError?.message || undefined,
    },
  };
}
