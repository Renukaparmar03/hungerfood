import mongoose from 'mongoose';
import { FoodOffer } from '../../admin/models/offer.model.js';
import { FoodItem } from '../../admin/models/food.model.js';
import { ValidationError } from '../../../../core/auth/errors.js';
import { validateCreateOfferDto } from '../../admin/validators/offer.validator.js';

const toRow = (o) => ({
    id: String(o._id),
    couponCode: o.couponCode,
    title: o.title || '',
    description: o.description || '',
    tag: o.tag || '',
    tier: o.tier || 'all',
    discountType: o.discountType,
    discountValue: o.discountValue ?? 0,
    cashbackMode: o.cashbackMode || 'percentage',
    maxDiscount: o.maxDiscount ?? null,
    buyQty: o.buyQty ?? 1,
    getQty: o.getQty ?? 1,
    freeItemId: o.freeItemId || '',
    freeItemName: o.freeItemName || '',
    comboItems: o.comboItems || [],
    comboPrice: o.comboPrice ?? null,
    customerScope: o.customerScope || 'all',
    loyaltyEveryNth: o.loyaltyEveryNth ?? null,
    applyOn: o.applyOn || 'order',
    itemIds: o.itemIds || [],
    categoryIds: o.categoryIds || [],
    minOrderValue: o.minOrderValue ?? 0,
    paymentMethods: o.paymentMethods || [],
    daysOfWeek: o.daysOfWeek || [],
    startTime: o.startTime || '',
    endTime: o.endTime || '',
    autoApply: o.autoApply === true,
    usageLimit: o.usageLimit ?? null,
    perUserLimit: o.perUserLimit ?? null,
    usedCount: o.usedCount ?? 0,
    startDate: o.startDate || null,
    endDate: o.endDate || null,
    status: o.status,
    approvalStatus: o.approvalStatus || 'approved',
    rejectionReason: o.rejectionReason || '',
    requestedAt: o.requestedAt || o.createdAt,
    createdAt: o.createdAt
});

export async function listRestaurantOfferRequests(restaurantId) {
    const list = await FoodOffer.find({ restaurantId, createdBy: 'restaurant' }).sort({ createdAt: -1 }).lean();
    return { offers: list.map(toRow) };
}

export async function createRestaurantOfferRequest(restaurantId, body) {
    if (!restaurantId || !mongoose.Types.ObjectId.isValid(String(restaurantId))) {
        throw new ValidationError('Restaurant not found');
    }
    const data = validateCreateOfferDto(body || {}, { restaurantId });

    // Item based offers can only use this restaurant's own items.
    const referenced = [
        ...data.itemIds,
        ...(data.freeItemId ? [data.freeItemId] : []),
        ...data.comboItems.map((c) => c.itemId)
    ];
    if (referenced.length) {
        const ids = [...new Set(referenced)];
        if (ids.some((id) => !mongoose.Types.ObjectId.isValid(id))) throw new ValidationError('Invalid item selected');
        const owned = await FoodItem.countDocuments({ _id: { $in: ids }, restaurantId });
        if (owned !== ids.length) throw new ValidationError('You can only use items from your own menu');
    }

    if (await FoodOffer.findOne({ couponCode: data.couponCode }).lean()) {
        throw new ValidationError('Coupon code already exists. Please choose another code.');
    }

    const doc = await FoodOffer.create({
        ...data,
        maxDiscount: data.maxDiscount ?? null,
        usageLimit: data.usageLimit ?? null,
        perUserLimit: data.perUserLimit ?? null,
        comboPrice: data.comboPrice ?? null,
        loyaltyEveryNth: data.loyaltyEveryNth ?? null,
        createdBy: 'restaurant',
        approvalStatus: 'pending',
        status: 'inactive',
        requestedAt: new Date(),
        showInCart: true
    });
    return { offer: toRow(doc.toObject()) };
}

export async function deleteRestaurantOfferRequest(restaurantId, id) {
    if (!mongoose.Types.ObjectId.isValid(String(id))) return null;
    const offer = await FoodOffer.findOne({ _id: id, restaurantId, createdBy: 'restaurant' }).lean();
    if (!offer) return null;
    if (offer.approvalStatus === 'approved' && Number(offer.usedCount) > 0) {
        throw new ValidationError('This offer has already been used. Pause it instead of deleting.');
    }
    await FoodOffer.deleteOne({ _id: id });
    return { id: String(id) };
}

export async function setRestaurantOfferStatus(restaurantId, id, status) {
    if (!mongoose.Types.ObjectId.isValid(String(id))) return null;
    if (!['active', 'paused'].includes(status)) throw new ValidationError('Status must be active or paused');
    const offer = await FoodOffer.findOne({ _id: id, restaurantId, createdBy: 'restaurant' }).lean();
    if (!offer) return null;
    if (offer.approvalStatus !== 'approved') throw new ValidationError('Only approved offers can be paused or resumed');
    const updated = await FoodOffer.findByIdAndUpdate(id, { $set: { status } }, { new: true }).lean();
    return { offer: toRow(updated) };
}
