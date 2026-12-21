import { sendResponse, sendError } from '../../../../utils/response.js';
import {
    listHubOutlets,
    createHubOutlet,
    updateHubOutlet,
    deleteHubOutlet,
    getHubEarnings,
    switchToOutletSession,
    copyHubMenuToOutlet
} from '../services/hub.service.js';
import { getHubScope } from '../services/hubAccess.service.js';

const callerId = (req) => req.user?.userId;

export const listHubOutletsController = async (req, res, next) => {
    try {
        const outlets = await listHubOutlets(callerId(req));
        return sendResponse(res, 200, 'Outlets fetched successfully', { outlets });
    } catch (error) {
        next(error);
    }
};

export const createHubOutletController = async (req, res, next) => {
    try {
        const outlet = await createHubOutlet(callerId(req), req.body);
        return sendResponse(res, 201, 'Outlet created successfully', { outlet });
    } catch (error) {
        next(error);
    }
};

export const updateHubOutletController = async (req, res, next) => {
    try {
        const outlet = await updateHubOutlet(callerId(req), req.params.id, req.body);
        return sendResponse(res, 200, 'Outlet updated successfully', { outlet });
    } catch (error) {
        next(error);
    }
};

export const deleteHubOutletController = async (req, res, next) => {
    try {
        const result = await deleteHubOutlet(callerId(req), req.params.id);
        return sendResponse(res, 200, 'Outlet removed successfully', result);
    } catch (error) {
        next(error);
    }
};

export const getHubEarningsController = async (req, res, next) => {
    try {
        const data = await getHubEarnings(callerId(req));
        return sendResponse(res, 200, 'Hub earnings fetched successfully', data);
    } catch (error) {
        next(error);
    }
};

/** Main restaurant + its outlets with display names (orders branch tabs). Works for outlets too (self only). */
export const getHubScopeController = async (req, res, next) => {
    try {
        const scope = await getHubScope(callerId(req));
        return sendResponse(res, 200, 'Scope fetched successfully', {
            isHubOwner: scope.isHubOwner,
            isOutlet: scope.isOutlet,
            hasOutlets: scope.hasOutlets,
            members: scope.members
        });
    } catch (error) {
        next(error);
    }
};

export const switchToOutletController = async (req, res, next) => {
    try {
        const session = await switchToOutletSession(callerId(req), req.params.id);
        return sendResponse(res, 200, 'Switched to outlet', session);
    } catch (error) {
        next(error);
    }
};

export const copyHubMenuController = async (req, res, next) => {
    try {
        const result = await copyHubMenuToOutlet(callerId(req), req.body?.outletId);
        return sendResponse(res, 200, 'Menu copied successfully', result);
    } catch (error) {
        next(error);
    }
};
