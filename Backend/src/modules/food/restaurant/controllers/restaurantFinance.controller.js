import { sendResponse, sendError } from '../../../../utils/response.js';
import { getRestaurantFinance } from '../services/restaurantFinance.service.js';
import { resolveViewRestaurantId } from '../services/hubAccess.service.js';

export const getRestaurantFinanceController = async (req, res, next) => {
    try {
        const loginId = req.user?.userId;
        if (!loginId) return sendError(res, 401, 'Restaurant authentication required');

        // Hub owner may view one of its outlets' finance with ?outletId=<id>.
        const { outletId, ...query } = req.query || {};
        const restaurantId = await resolveViewRestaurantId(loginId, outletId);

        const data = await getRestaurantFinance(restaurantId, query);
        // `sendResponse` already uses `data` as the top-level payload key.
        return sendResponse(res, 200, 'Finance fetched successfully', data);
    } catch (error) {
        next(error);
    }
};

