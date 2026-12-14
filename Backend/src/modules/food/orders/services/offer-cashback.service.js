import { FoodOrder } from '../models/order.model.js';
import { creditWallet } from '../../../../core/payments/wallet.service.js';
import { logger } from '../../../../utils/logger.js';

/**
 * Credit the cashback promised by a cashback offer once the order is delivered.
 * Idempotent: the ledger key is per order, so a retry can never credit twice.
 */
export async function creditOrderCashback(order) {
    try {
        const amount = Math.floor(Number(order?.pricing?.cashbackAmount) || 0);
        if (amount <= 0 || order?.pricing?.cashbackCredited) return false;
        const orderLabel = order.orderId || String(order._id);
        await creditWallet({
            entityId: String(order.userId),
            amount,
            description: `Cashback for order #${orderLabel}${order.pricing?.couponCode ? ` (${order.pricing.couponCode})` : ''}`,
            category: 'offer_cashback',
            orderId: order._id,
            idempotencyKey: `offer_cashback:${order._id}`
        });
        await FoodOrder.updateOne({ _id: order._id }, { $set: { 'pricing.cashbackCredited': true } });
        return true;
    } catch (err) {
        logger.error(`Cashback credit failed for order ${order?._id}: ${err.message}`);
        return false;
    }
}
