import { sendResponse } from '../../../../utils/response.js';
import * as rescueService from '../services/rescue.service.js';
import { getRescueSettings, updateRescueSettings } from '../services/rescueSettings.service.js';

const wrap = (fn) => async (req, res, next) => {
    try {
        await fn(req, res);
    } catch (err) {
        next(err);
    }
};

// ----- User: cancel after pickup -----
export const quoteCancelAfterPickupController = wrap(async (req, res) => {
    const result = await rescueService.quoteCancelAfterPickup(req.params.orderId, req.user?.userId);
    return sendResponse(res, 200, 'Cancellation quote', result);
});

export const cancelAfterPickupController = wrap(async (req, res) => {
    const { reason, expectedFee, refundDestination } = req.body || {};
    const result = await rescueService.cancelOrderAfterPickup(req.params.orderId, req.user?.userId, {
        reason,
        expectedFee,
        refundDestination
    });
    return sendResponse(res, 200, 'Order cancelled', result);
});

// ----- User: rescue deals -----
export const listDealsController = wrap(async (req, res) => {
    const result = await rescueService.listDealsForUser(req.user?.userId, req.query || {});
    return sendResponse(res, 200, 'Food Rescue deals', result);
});

export const getDealController = wrap(async (req, res) => {
    const deal = await rescueService.getDealForUser(req.params.rescueId, req.user?.userId, req.query || {});
    return sendResponse(res, 200, 'Food Rescue deal', { deal });
});

export const claimDealController = wrap(async (req, res) => {
    const { address, paymentMethod } = req.body || {};
    const result = await rescueService.claimRescue(req.params.rescueId, req.user?.userId, { address, paymentMethod });
    return sendResponse(res, 200, 'Deal reserved', result);
});

export const releaseDealController = wrap(async (req, res) => {
    const result = await rescueService.releaseClaimByUser(req.params.rescueId, req.user?.userId);
    return sendResponse(res, 200, 'Deal released', result);
});

// ----- Delivery partner -----
export const riderActiveRescuesController = wrap(async (req, res) => {
    const result = await rescueService.getRiderRescues(req.user?.userId);
    return sendResponse(res, 200, 'Food Rescue', result);
});

export const riderHubDropController = wrap(async (req, res) => {
    const rescue = await rescueService.confirmHubDrop(req.params.rescueId, req.user?.userId, {
        photoUrl: req.body?.photoUrl
    });
    return sendResponse(res, 200, 'Dropped at hub', { rescue });
});

// ----- Admin -----
export const adminListController = wrap(async (req, res) => {
    const result = await rescueService.listRescuesAdmin(req.query || {});
    return sendResponse(res, 200, 'Food Rescue list', result);
});

export const adminStatsController = wrap(async (req, res) => {
    const stats = await rescueService.getRescueStatsAdmin();
    return sendResponse(res, 200, 'Food Rescue stats', stats);
});

export const adminGetController = wrap(async (req, res) => {
    const rescue = await rescueService.getRescueAdmin(req.params.rescueId);
    return sendResponse(res, 200, 'Food Rescue', { rescue });
});

export const adminActionController = wrap(async (req, res) => {
    const rescue = await rescueService.adminRescueAction(req.params.rescueId, req.user?.userId, req.body || {});
    return sendResponse(res, 200, 'Updated', { rescue });
});

export const adminGetSettingsController = wrap(async (req, res) => {
    const settings = await getRescueSettings({ fresh: true });
    return sendResponse(res, 200, 'Food Rescue settings', { settings });
});

export const adminUpdateSettingsController = wrap(async (req, res) => {
    const settings = await updateRescueSettings(req.body || {}, req.user?.userId);
    return sendResponse(res, 200, 'Food Rescue settings saved', { settings });
});
