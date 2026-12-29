import express from 'express';
import { restaurantOrderRing } from '../../shared/orderRing.js';
import { moneyRateLimiter } from '../../../../middleware/rateLimit.js';
import { upload } from '../../../../middleware/upload.js';
import {
    registerRestaurantController,
    listApprovedRestaurantsController,
    listPublicApprovedFoodsController,
    getApprovedRestaurantController,
    listPublicOffersController,
    getCurrentRestaurantController,
    updateRestaurantProfileController,
    updateRestaurantAcceptingOrdersController,
    updateCurrentRestaurantDiningSettingsController,
    uploadRestaurantProfileImageController,
    uploadRestaurantMenuImageController,
    uploadRestaurantCoverImagesController,
    uploadRestaurantMenuImagesController,
    getRestaurantComplaintsController,
    createDiningRequestController,
    getPendingDiningRequestController
} from '../controllers/restaurant.controller.js';
import {
    createRestaurantSupportTicketController,
    listRestaurantSupportTicketsController
} from '../controllers/supportTicket.controller.js';
import {
    createWithdrawalRequestController,
    listMyWithdrawalsController
} from '../controllers/withdrawal.controller.js';
import {
    listCategoriesController,
    createCategoryController,
    updateCategoryController,
    deleteCategoryController,
    getCategoryOrderController,
    updateCategoryOrderController
} from '../controllers/restaurantCategory.controller.js';
import { getMenuController, updateMenuController, getPublicRestaurantMenuController, getFrequentlyOrderedController } from '../controllers/restaurantMenu.controller.js';
import { getPublicRestaurantAddonsController } from '../controllers/publicAddons.controller.js';
import * as feedbackExperienceController from '../../admin/controllers/feedbackExperience.controller.js';
import {
    getOutletTimingsByRestaurantIdController,
    getCurrentRestaurantOutletTimingsController,
    upsertCurrentRestaurantOutletTimingsController
} from '../controllers/outletTimings.controller.js';
import {
    createRestaurantFoodController,
    bulkCreateRestaurantFoodController,
    updateRestaurantFoodController,
    deleteRestaurantFoodController
} from '../controllers/restaurantFood.controller.js';
import {
    listAddonsController,
    createAddonController,
    updateAddonController,
    deleteAddonController
} from '../controllers/restaurantAddon.controller.js';
import {
    getRestaurantTakeawayController,
    updateRestaurantTakeawayController,
    verifyTakeawayOtpController,
} from '../../takeaway/takeaway.controller.js';
import * as orderController from '../../orders/controllers/order.controller.js';
import { downloadRestaurantMenuPdf } from '../../admin/controllers/admin.controller.js';
import { authMiddleware } from '../../../../core/auth/auth.middleware.js';
import { verifyAccessToken } from '../../../../core/auth/token.util.js';
import {
    listOfferRequestsController,
    createOfferRequestController,
    deleteOfferRequestController,
    setOfferStatusController
} from '../controllers/restaurantOffer.controller.js';
import { sendError } from '../../../../utils/response.js';
import { getRestaurantFinanceController } from '../controllers/restaurantFinance.controller.js';
import { getRestaurantDashboardStatsController } from '../controllers/restaurantDashboard.controller.js';
import { deleteRestaurantAccountController } from '../controllers/deleteAccount.controller.js';
import {
    listHubOutletsController,
    createHubOutletController,
    updateHubOutletController,
    deleteHubOutletController,
    getHubEarningsController,
    getHubScopeController,
    switchToOutletController,
    copyHubMenuController
} from '../controllers/hub.controller.js';

import { cacheResponse, invalidateCache } from '../../../../middleware/cache.js';

const router = express.Router();

// Reads the bearer token when there is one, but lets guests through.
const optionalAuth = (req, _res, next) => {
    const header = req.headers.authorization || '';
    if (header.startsWith('Bearer ')) {
        try {
            const decoded = verifyAccessToken(header.substring(7));
            req.user = { userId: decoded.userId, role: decoded.role };
        } catch {
            // Invalid or expired token: treat as a guest.
        }
    }
    next();
};

const requireRestaurant = (req, res, next) => {
    if (req.user?.role !== 'RESTAURANT') {
        return sendError(res, 403, 'Restaurant access required');
    }
    next();
};

const uploadFields = upload.fields([
    { name: 'profileImage', maxCount: 1 },
    { name: 'panImage', maxCount: 1 },
    { name: 'gstImage', maxCount: 1 },
    { name: 'fssaiImage', maxCount: 1 },
    { name: 'menuImages', maxCount: 10 },
    { name: 'menuPdf', maxCount: 1 }
]);

router.post('/register', uploadFields, registerRestaurantController);

// Public: approved restaurants list (for user app)
router.get('/restaurants', cacheResponse(300, 'restaurants'), listApprovedRestaurantsController);
router.get('/restaurants/:id', cacheResponse(600, 'restaurant_detail'), getApprovedRestaurantController);
router.get('/restaurants/:id/menu', cacheResponse(600, 'restaurant_menu'), getPublicRestaurantMenuController);
router.get('/restaurants/:id/frequently-ordered', cacheResponse(3600, 'restaurant_combos'), getFrequentlyOrderedController);
router.get('/restaurants/:id/outlet-timings', cacheResponse(600, 'restaurant_timings'), getOutletTimingsByRestaurantIdController);
// Offers depend on the customer tier, so this one is never shared from cache.
router.get('/offers', optionalAuth, listPublicOffersController);

// Restaurant offer requests (need admin approval before they go live)
router.get('/offer-requests', authMiddleware, requireRestaurant, listOfferRequestsController);
router.post('/offer-requests', authMiddleware, requireRestaurant, createOfferRequestController);
router.patch('/offer-requests/:id/status', authMiddleware, requireRestaurant, setOfferStatusController);
router.delete('/offer-requests/:id', authMiddleware, requireRestaurant, deleteOfferRequestController);
// Public: categories list (zone-aware; returns zone categories + global)
router.get('/categories/public', cacheResponse(600, 'categories'), listCategoriesController);
router.get('/foods/public', cacheResponse(300, 'foods'), listPublicApprovedFoodsController);

// Restaurant dashboard/profile (Bearer token + RESTAURANT role)
router.get('/order-ring', authMiddleware, requireRestaurant, restaurantOrderRing.get);
router.put('/order-ring', authMiddleware, requireRestaurant, restaurantOrderRing.select);
router.get('/current', authMiddleware, requireRestaurant, getCurrentRestaurantController);
router.patch('/profile', authMiddleware, requireRestaurant, async (req, res, next) => {
    // Invalidate caches when profile is updated
    await invalidateCache('restaurants:*');
    await invalidateCache('restaurant_detail:*');
    next();
}, updateRestaurantProfileController);
router.patch('/availability', authMiddleware, requireRestaurant, async (req, res, next) => {
    await invalidateCache('restaurants:*');
    await invalidateCache('restaurant_detail:*');
    next();
}, updateRestaurantAcceptingOrdersController);
router.patch('/profile', authMiddleware, requireRestaurant, updateRestaurantProfileController);
router.patch('/availability', authMiddleware, requireRestaurant, updateRestaurantAcceptingOrdersController);
router.patch('/dining-settings', authMiddleware, requireRestaurant, updateCurrentRestaurantDiningSettingsController);
router.post('/dining-settings/request', authMiddleware, requireRestaurant, createDiningRequestController);
router.get('/dining-settings/pending', authMiddleware, requireRestaurant, getPendingDiningRequestController);
router.get('/outlet-timings', authMiddleware, requireRestaurant, getCurrentRestaurantOutletTimingsController);
router.put('/outlet-timings', authMiddleware, requireRestaurant, upsertCurrentRestaurantOutletTimingsController);
router.get('/finance', authMiddleware, requireRestaurant, getRestaurantFinanceController);
router.get('/dashboard-stats', authMiddleware, requireRestaurant, getRestaurantDashboardStatsController);

// Multi-outlet hub. Managing outlets is main-restaurant only (an outlet has a
// parentRestaurantId and is blocked here); /hubs/scope is open to both so an
// outlet's own panel can resolve its own label.
const requireHubOwner = async (req, res, next) => {
    try {
        const { FoodRestaurant } = await import('../models/restaurant.model.js');
        const me = await FoodRestaurant.findById(req.user?.userId).select('parentRestaurantId').lean();
        if (!me) return sendError(res, 404, 'Restaurant not found');
        if (me.parentRestaurantId) return sendError(res, 403, 'Outlets cannot manage other outlets');
        next();
    } catch (error) {
        next(error);
    }
};
const invalidateRestaurantCaches = async (req, res, next) => {
    await invalidateCache('restaurants:*');
    await invalidateCache('restaurant_detail:*');
    next();
};
router.get('/hubs', authMiddleware, requireRestaurant, requireHubOwner, listHubOutletsController);
router.post('/hubs', authMiddleware, requireRestaurant, requireHubOwner, invalidateRestaurantCaches, createHubOutletController);
router.get('/hubs/earnings', authMiddleware, requireRestaurant, requireHubOwner, getHubEarningsController);
router.get('/hubs/scope', authMiddleware, requireRestaurant, getHubScopeController);
router.post('/hubs/copy-menu', authMiddleware, requireRestaurant, copyHubMenuController);
router.patch('/hubs/:id', authMiddleware, requireRestaurant, requireHubOwner, invalidateRestaurantCaches, updateHubOutletController);
router.delete('/hubs/:id', authMiddleware, requireRestaurant, requireHubOwner, invalidateRestaurantCaches, deleteHubOutletController);
router.post('/hubs/:id/switch', authMiddleware, requireRestaurant, requireHubOwner, switchToOutletController);
router.post('/withdraw', authMiddleware, requireRestaurant, moneyRateLimiter, createWithdrawalRequestController);
router.get('/withdrawals', authMiddleware, requireRestaurant, listMyWithdrawalsController);
router.post(
    '/profile/profile-image',
    authMiddleware,
    requireRestaurant,
    upload.single('file'),
    async (req, res, next) => {
        await invalidateCache('restaurants:*');
        await invalidateCache('restaurant_detail:*');
        next();
    },
    uploadRestaurantProfileImageController
);
router.post(
    '/profile/menu-image',
    authMiddleware,
    requireRestaurant,
    upload.single('file'),
    async (req, res, next) => {
        await invalidateCache('restaurant_menu:*');
        next();
    },
    uploadRestaurantMenuImageController
);
router.post(
    '/profile/cover-images',
    authMiddleware,
    requireRestaurant,
    upload.array('files', 20),
    async (req, res, next) => {
        await invalidateCache('restaurant_detail:*');
        next();
    },
    uploadRestaurantCoverImagesController
);
router.post(
    '/profile/menu-images',
    authMiddleware,
    requireRestaurant,
    upload.array('files', 20),
    async (req, res, next) => {
        await invalidateCache('restaurant_menu:*');
        next();
    },
    uploadRestaurantMenuImagesController
);

// Categories (restaurant dashboard). Read-only for item creation, CRUD for Menu Categories page.
router.get('/categories', authMiddleware, requireRestaurant, listCategoriesController);
// Category arrangement for this restaurant's menu (drives customer-facing order).
router.get('/categories/order', authMiddleware, requireRestaurant, getCategoryOrderController);
router.put('/categories/order', authMiddleware, requireRestaurant, async (req, res, next) => {
    await invalidateCache('restaurant_menu:*');
    next();
}, updateCategoryOrderController);
router.post('/categories', authMiddleware, requireRestaurant, createCategoryController);
router.patch('/categories/:id', authMiddleware, requireRestaurant, updateCategoryController);
router.delete('/categories/:id', authMiddleware, requireRestaurant, deleteCategoryController);

// Menu (restaurant dashboard) - only fields needed by UI
router.get('/menu', authMiddleware, requireRestaurant, getMenuController);
router.patch('/menu', authMiddleware, requireRestaurant, async (req, res, next) => {
    await invalidateCache('restaurant_menu:*');
    next();
}, updateMenuController);

// Feedback (restaurant dashboard)
router.post('/feedback-experience', authMiddleware, requireRestaurant, feedbackExperienceController.createFeedbackExperience);

// Public: restaurant add-ons (user app)
router.get('/restaurants/:id/addons', cacheResponse(600, 'restaurant_addons'), getPublicRestaurantAddonsController);

// Foods (restaurant creates/updates items -> stored in food_items collection)
router.post('/foods', authMiddleware, requireRestaurant, async (req, res, next) => {
    await invalidateCache('restaurant_menu:*');
    next();
}, createRestaurantFoodController);
router.post('/foods/bulk', authMiddleware, requireRestaurant, async (req, res, next) => {
    await invalidateCache('restaurant_menu:*');
    next();
}, bulkCreateRestaurantFoodController);
router.patch('/foods/:id', authMiddleware, requireRestaurant, async (req, res, next) => {
    await invalidateCache('restaurant_menu:*');
    next();
}, updateRestaurantFoodController);
router.delete('/foods/:id', authMiddleware, requireRestaurant, async (req, res, next) => {
    await invalidateCache('restaurant_menu:*');
    next();
}, deleteRestaurantFoodController);

// Add-ons (restaurant dashboard) - approval handled by admin
router.get('/addons', authMiddleware, requireRestaurant, listAddonsController);
router.post('/addons', authMiddleware, requireRestaurant, createAddonController);
router.patch('/addons/:id', authMiddleware, requireRestaurant, updateAddonController);
router.delete('/addons/:id', authMiddleware, requireRestaurant, deleteAddonController);

// Orders (restaurant dashboard)
router.get('/orders', authMiddleware, requireRestaurant, orderController.listOrdersRestaurantController);
router.get('/orders/:orderId', authMiddleware, requireRestaurant, orderController.getOrderByIdRestaurantController);
router.patch('/orders/:orderId/status', authMiddleware, requireRestaurant, orderController.updateOrderStatusRestaurantController);
router.patch('/orders/:orderId/prep-time', authMiddleware, requireRestaurant, orderController.adjustPrepTimeRestaurantController);
router.post('/orders/:orderId/item-issue', authMiddleware, requireRestaurant, orderController.raiseItemIssueRestaurantController);
router.get('/takeaway', authMiddleware, requireRestaurant, getRestaurantTakeawayController);
router.patch('/takeaway', authMiddleware, requireRestaurant, updateRestaurantTakeawayController);
router.post('/orders/:orderId/takeaway/verify-otp', authMiddleware, requireRestaurant, verifyTakeawayOtpController);
router.post('/orders/:orderId/resend-notification', authMiddleware, requireRestaurant, orderController.resendDeliveryNotificationRestaurantController);

// Complaints (restaurant dashboard)
router.get('/complaints', authMiddleware, requireRestaurant, getRestaurantComplaintsController);
router.post('/support/tickets', authMiddleware, requireRestaurant, createRestaurantSupportTicketController);
router.get('/support/tickets', authMiddleware, requireRestaurant, listRestaurantSupportTicketsController);

// Download menu PDF (restaurant can download their own, admin can download any)
router.get('/download-menu-pdf/:id', authMiddleware, (req, res, next) => {
    // Allow ADMIN users to download any restaurant's PDF, or RESTAURANT users to download their own
    const isAdmin = req.user?.role === 'ADMIN';
    const isOwner = req.user?.userId === req.params.id;
    
    if (!isAdmin && !isOwner) {
        return sendError(res, 403, 'You can only download your own restaurant menu PDF');
    }
    
    // Call the download function
    downloadRestaurantMenuPdf(req, res, next);
});

// Delete account (Bearer RESTAURANT)
router.delete('/account', authMiddleware, requireRestaurant, deleteRestaurantAccountController);

export default router;


