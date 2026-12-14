import { sendResponse } from '../../../../utils/response.js';
import {
    listRestaurantOfferRequests,
    createRestaurantOfferRequest,
    deleteRestaurantOfferRequest,
    setRestaurantOfferStatus
} from '../services/restaurantOffer.service.js';

export const listOfferRequestsController = async (req, res, next) => {
    try {
        const data = await listRestaurantOfferRequests(req.user?.userId);
        return sendResponse(res, 200, 'Offers fetched successfully', data);
    } catch (error) {
        next(error);
    }
};

export const createOfferRequestController = async (req, res, next) => {
    try {
        const data = await createRestaurantOfferRequest(req.user?.userId, req.body || {});
        return sendResponse(res, 201, 'Offer request sent to admin for approval', data);
    } catch (error) {
        next(error);
    }
};

export const deleteOfferRequestController = async (req, res, next) => {
    try {
        const data = await deleteRestaurantOfferRequest(req.user?.userId, req.params.id);
        if (!data) return res.status(404).json({ success: false, message: 'Offer not found' });
        return sendResponse(res, 200, 'Offer deleted', data);
    } catch (error) {
        next(error);
    }
};

export const setOfferStatusController = async (req, res, next) => {
    try {
        const data = await setRestaurantOfferStatus(req.user?.userId, req.params.id, String(req.body?.status || ''));
        if (!data) return res.status(404).json({ success: false, message: 'Offer not found' });
        return sendResponse(res, 200, 'Offer updated', data);
    } catch (error) {
        next(error);
    }
};
