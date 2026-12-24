import express from 'express';
import {
    checkRiderAvailabilityController,
    calculateOrderController,
    createOrderController,
    verifyPaymentController,
    listOrdersUserController,
    getOrderPaymentsUserController,
    getOrderByIdUserController,
    cancelOrderController,
    submitOrderRatingsController,
    getOrderDropOtpUserController,
    updateOrderInstructionsController,
    shareOrderController,
    setOrderRecipientController,
    getItemIssueUserController,
    quoteItemIssueUserController,
    respondItemIssueUserController
} from '../controllers/order.controller.js';
import { quoteCancelAfterPickupController, cancelAfterPickupController } from '../../rescue/controllers/rescue.controller.js';

const router = express.Router();

router.get('/check-rider-availability', checkRiderAvailabilityController);
router.post('/calculate', calculateOrderController);
router.post('/', createOrderController);
router.post('/verify-payment', verifyPaymentController);
router.get('/', listOrdersUserController);
router.get('/:orderId/payments', getOrderPaymentsUserController);
router.get('/:orderId/drop-otp', getOrderDropOtpUserController);
router.get('/:orderId', getOrderByIdUserController);
router.patch('/:orderId/cancel', cancelOrderController);
// Food Rescue: cancel after the rider picked the order up (fee set by admin)
router.get('/:orderId/cancel-after-pickup', quoteCancelAfterPickupController);
router.post('/:orderId/cancel-after-pickup', cancelAfterPickupController);
router.patch('/:orderId/ratings', submitOrderRatingsController);
router.patch('/:orderId/instructions', updateOrderInstructionsController);
router.post('/:orderId/share', shareOrderController);
router.patch('/:orderId/recipient', setOrderRecipientController);
// Restaurant marked items unavailable: customer sees options, previews the bill, decides
router.get('/:orderId/item-issue', getItemIssueUserController);
router.post('/:orderId/item-issue/quote', quoteItemIssueUserController);
router.post('/:orderId/item-issue/respond', respondItemIssueUserController);

export default router;
