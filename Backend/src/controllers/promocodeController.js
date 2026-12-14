import Promocode from '../models/Promocode.js';
import { sendResponse } from '../utils/response.js';
import {
  listRestaurantOfferRequests,
  createRestaurantOfferRequest,
  deleteRestaurantOfferRequest,
  setRestaurantOfferStatus,
} from '../modules/food/restaurant/services/restaurantOffer.service.js';
import { FoodRestaurant } from '../modules/food/restaurant/models/restaurant.model.js';

// Shape an offer request like a legacy promocode so older restaurant apps keep working.
const offerToPromocode = (o) => ({
  _id: o.id,
  id: o.id,
  code: o.couponCode,
  description: o.description,
  discountType: o.discountType === 'percentage' ? 'PERCENTAGE' : 'FLAT',
  discountValue: o.discountValue,
  minOrderAmount: o.minOrderValue,
  maxDiscountAmount: o.maxDiscount,
  expiryDate: o.endDate,
  usageLimit: o.usageLimit,
  usageCount: o.usedCount,
  isActive: o.approvalStatus === 'approved' && o.status === 'active',
  approvalStatus: o.approvalStatus,
  rejectionReason: o.rejectionReason,
});

const syncRestaurantDiscount = async (restaurantId) => {
    try {
        const now = new Date();
        const activePromos = await Promocode.find({
            restaurantId,
            isActive: true,
            expiryDate: { $gt: now }
        });
        
        let maxDiscount = 0;
        for (const promo of activePromos) {
            if (!promo.usageLimit || promo.usageCount < promo.usageLimit) {
                if (promo.discountType === 'PERCENTAGE' && promo.discountValue > maxDiscount) {
                    maxDiscount = promo.discountValue;
                }
            }
        }
        
        await FoodRestaurant.findByIdAndUpdate(restaurantId, { discount: maxDiscount });
    } catch (err) {
        console.error('Error syncing restaurant discount:', err);
    }
};

// Restaurant: Create Promocode.
// New promocodes are offer REQUESTS: they go to the admin and only work once approved.
export const createPromocode = async (req, res, next) => {
  try {
    const restaurantId = req.user?.userId;
    const { code, description, discountType, discountValue, minOrderAmount, maxDiscountAmount, expiryDate, usageLimit } = req.body;

    if (!code || !description || !discountType || !discountValue || !expiryDate) {
      return res.status(400).json({ success: false, message: 'Please provide all required fields' });
    }

    const result = await createRestaurantOfferRequest(restaurantId, {
      couponCode: code,
      description,
      discountType: String(discountType).toUpperCase() === 'PERCENTAGE' ? 'percentage' : 'flat-price',
      discountValue,
      minOrderValue: minOrderAmount || 0,
      maxDiscount: maxDiscountAmount || 0,
      endDate: String(expiryDate).slice(0, 10),
      usageLimit: usageLimit || undefined,
    });

    return sendResponse(res, 201, 'Offer request sent to admin for approval', { promocode: offerToPromocode(result.offer) });
  } catch (error) {
    next(error);
  }
};

// Restaurant: Get all Promocodes
export const getRestaurantPromocodes = async (req, res, next) => {
  try {
    const restaurantId = req.user?.userId;
    const [legacy, requests] = await Promise.all([
      Promocode.find({ restaurantId }).sort('-createdAt').lean(),
      listRestaurantOfferRequests(restaurantId),
    ]);
    const promocodes = [...requests.offers.map(offerToPromocode), ...legacy];

    return sendResponse(res, 200, 'Promocodes fetched successfully', { promocodeList: promocodes });
  } catch (error) {
    next(error);
  }
};

// Restaurant: Toggle Status
export const togglePromocodeStatus = async (req, res, next) => {
  try {
    const restaurantId = req.user?.userId;
    const { id } = req.params;
    const { isActive } = req.body;

    const promocode = await Promocode.findOneAndUpdate(
      { _id: id, restaurantId },
      { isActive },
      { new: true, runValidators: true }
    );

    if (!promocode) {
      const updated = await setRestaurantOfferStatus(restaurantId, id, isActive ? 'active' : 'paused');
      if (!updated) {
        return res.status(404).json({ success: false, message: 'Promocode not found or you do not have permission' });
      }
      return sendResponse(res, 200, 'Promocode status updated', { promocode: offerToPromocode(updated.offer) });
    }

    await syncRestaurantDiscount(restaurantId);

    return sendResponse(res, 200, 'Promocode status updated', { promocode });
  } catch (error) {
    next(error);
  }
};

// Restaurant: Delete Promocode
export const deletePromocode = async (req, res, next) => {
  try {
    const restaurantId = req.user?.userId;
    const { id } = req.params;

    const promocode = await Promocode.findOneAndDelete({ _id: id, restaurantId });

    if (!promocode) {
      const removed = await deleteRestaurantOfferRequest(restaurantId, id);
      if (!removed) {
        return res.status(404).json({ success: false, message: 'Promocode not found or you do not have permission' });
      }
      return res.status(204).send();
    }

    await syncRestaurantDiscount(restaurantId);

    return res.status(204).send();
  } catch (error) {
    next(error);
  }
};

// User: Get active Promocodes for a Restaurant
export const getActivePromocodes = async (req, res, next) => {
  try {
    const { restaurantId } = req.params;

    const promocodes = await Promocode.find({ 
      restaurantId, 
      isActive: true,
      expiryDate: { $gt: new Date() }
    }).sort('-createdAt');

    // Filter out those that have reached usage limit
    const validPromocodes = promocodes.filter(p => !p.usageLimit || p.usageCount < p.usageLimit);

    return sendResponse(res, 200, 'Active promocodes fetched', { promocodeList: validPromocodes });
  } catch (error) {
    next(error);
  }
};

// User: Validate Promocode
export const validatePromocode = async (req, res, next) => {
  try {
    const { code, restaurantId, orderAmount } = req.body;

    if (!code || !restaurantId || !orderAmount) {
      return res.status(400).json({ success: false, message: 'Please provide code, restaurantId and orderAmount' });
    }

    const promocode = await Promocode.findOne({ 
      restaurantId, 
      code: code.toUpperCase(),
      isActive: true 
    });

    if (!promocode) {
      return res.status(400).json({ success: false, message: 'Invalid or inactive promocode' });
    }

    if (new Date(promocode.expiryDate) < new Date()) {
      return res.status(400).json({ success: false, message: 'This promocode has expired' });
    }

    if (promocode.usageLimit && promocode.usageCount >= promocode.usageLimit) {
      return res.status(400).json({ success: false, message: 'This promocode has reached its usage limit' });
    }

    if (orderAmount < promocode.minOrderAmount) {
      return res.status(400).json({ success: false, message: `Minimum order amount of ₹${promocode.minOrderAmount} is required` });
    }

    // Calculate discount
    let discountAmount = 0;
    if (promocode.discountType === 'FLAT') {
      discountAmount = promocode.discountValue;
    } else if (promocode.discountType === 'PERCENTAGE') {
      discountAmount = (orderAmount * promocode.discountValue) / 100;
      if (promocode.maxDiscountAmount && discountAmount > promocode.maxDiscountAmount) {
        discountAmount = promocode.maxDiscountAmount;
      }
    }

    // Ensure discount is not greater than order amount
    if (discountAmount > orderAmount) {
      discountAmount = orderAmount;
    }

    return sendResponse(res, 200, 'Promocode applied successfully', {
      promocode,
      discountAmount,
      finalAmount: orderAmount - discountAmount
    });
  } catch (error) {
    next(error);
  }
};
