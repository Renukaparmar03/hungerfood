import express from 'express';
import {
  listTakeawayRestaurantsController,
  getTakeawayConfigController,
  markTakeawayReachedController,
} from './takeaway.controller.js';

// Mounted at /v1/food/takeaway behind authMiddleware + USER role.
const router = express.Router();
router.get('/restaurants', listTakeawayRestaurantsController);
router.get('/config', getTakeawayConfigController);
router.post('/orders/:orderId/reached', markTakeawayReachedController);

export default router;
