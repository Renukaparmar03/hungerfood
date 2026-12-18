import express from 'express';
import * as c from '../controllers/rescue.controller.js';

/** User: /v1/food/rescue (USER role) */
export const rescueUserRoutes = express.Router();
rescueUserRoutes.get('/deals', c.listDealsController);
rescueUserRoutes.get('/deals/:rescueId', c.getDealController);
rescueUserRoutes.post('/deals/:rescueId/claim', c.claimDealController);
rescueUserRoutes.post('/deals/:rescueId/release', c.releaseDealController);

/** Delivery partner: mounted under /v1/food/delivery/rescue (DELIVERY_PARTNER role) */
export const rescueDeliveryRoutes = express.Router();
rescueDeliveryRoutes.get('/active', c.riderActiveRescuesController);
rescueDeliveryRoutes.post('/:rescueId/hub-drop', c.riderHubDropController);

/** Admin: mounted under /v1/food/admin/food-rescue (after requireAdmin) */
export const rescueAdminRoutes = express.Router();
rescueAdminRoutes.get('/stats', c.adminStatsController);
rescueAdminRoutes.get('/settings', c.adminGetSettingsController);
rescueAdminRoutes.put('/settings', c.adminUpdateSettingsController);
rescueAdminRoutes.get('/', c.adminListController);
rescueAdminRoutes.get('/:rescueId', c.adminGetController);
rescueAdminRoutes.post('/:rescueId/action', c.adminActionController);
