// Order rings: the admin uploads up to MAX_ORDER_RINGS per app, each restaurant / delivery partner
// picks one. An empty choice (or a ring the admin removed) means the app's built-in ring.
import { FoodBusinessSettings } from '../admin/models/businessSettings.model.js';
import { FoodRestaurant } from '../restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../delivery/models/deliveryPartner.model.js';
import { sendResponse } from '../../../utils/response.js';

export const MAX_ORDER_RINGS = 5;

/** The rings of one app. A single ring uploaded before this feature shows up as the first one. */
export function listRings(settings, app) {
    const list = (settings?.orderRings?.[app] || []).map((r) => ({
        id: r.id,
        url: r.url,
        fileName: r.fileName || '',
        updatedAt: r.updatedAt || null
    }));
    if (list.length) return list;
    const legacy = settings?.orderRing?.[app];
    return legacy?.url
        ? [{ id: 'legacy', url: legacy.url, fileName: legacy.fileName || '', updatedAt: legacy.updatedAt || null }]
        : [];
}

/** Saves the list; orderRing (read by older app builds) follows the first ring. */
export function saveRings(settings, app, rings) {
    settings.set(`orderRings.${app}`, rings);
    const first = rings[0];
    settings.set(`orderRing.${app}`, { url: first?.url || '', fileName: first?.fileName || '', updatedAt: new Date() });
    return settings.save();
}

const choiceFor = (rings, ringId) => {
    const selected = rings.find((r) => r.id === ringId);
    return { rings, selectedId: selected?.id || '', url: selected?.url || '' };
};

const controllers = (app, Model) => ({
    get: async (req, res, next) => {
        try {
            const [settings, owner] = await Promise.all([
                FoodBusinessSettings.findOne().select('orderRing orderRings').lean(),
                Model.findById(req.user?.userId).select('orderRingId').lean()
            ]);
            return sendResponse(res, 200, 'Order rings retrieved', choiceFor(listRings(settings, app), owner?.orderRingId));
        } catch (error) {
            next(error);
        }
    },
    select: async (req, res, next) => {
        try {
            const ringId = String(req.body?.ringId || '');
            const settings = await FoodBusinessSettings.findOne().select('orderRing orderRings').lean();
            const rings = listRings(settings, app);
            if (ringId && !rings.some((r) => r.id === ringId)) {
                return res.status(400).json({ success: false, message: 'This ring is no longer available' });
            }
            await Model.updateOne({ _id: req.user?.userId }, { $set: { orderRingId: ringId } });
            return sendResponse(res, 200, 'Order ring updated', choiceFor(rings, ringId));
        } catch (error) {
            next(error);
        }
    }
});

export const restaurantOrderRing = controllers('restaurant', FoodRestaurant);
export const deliveryOrderRing = controllers('delivery', FoodDeliveryPartner);
