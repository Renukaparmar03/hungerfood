import mongoose from 'mongoose';
import { FoodOrder } from '../../orders/models/order.model.js';

/**
 * Admin "Sales Trends" (Zomato-style): which area / restaurant / item sells how much, month by month.
 * Only completed (delivered) orders count as sales.
 */
const oid = (v) => (v && mongoose.Types.ObjectId.isValid(v) ? new mongoose.Types.ObjectId(v) : null);

export async function getSalesTrends(query = {}) {
  const now = new Date();
  const to = query.to ? new Date(query.to) : now;
  const from = query.from
    ? new Date(query.from)
    : new Date(now.getFullYear(), now.getMonth() - 11, 1); // last 12 months
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw new Error('Invalid date range');
  }
  to.setHours(23, 59, 59, 999);

  const match = { orderStatus: 'delivered', createdAt: { $gte: from, $lte: to } };
  const zoneId = oid(query.zoneId);
  const restaurantId = oid(query.restaurantId);
  if (zoneId) match.zoneId = zoneId;
  if (restaurantId) match.restaurantId = restaurantId;

  const topN = Math.min(30, Math.max(3, Number(query.topItems) || 10));
  const month = { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: 'Asia/Kolkata' } };

  const itemRevenue = { $multiply: ['$items.price', '$items.quantity'] };

  const [facets] = await FoodOrder.aggregate([
    { $match: match },
    {
      $facet: {
        summary: [
          {
            $group: {
              _id: null,
              orders: { $sum: 1 },
              revenue: { $sum: { $ifNull: ['$pricing.total', 0] } },
              foodSales: { $sum: { $ifNull: ['$pricing.subtotal', 0] } },
            },
          },
        ],
        monthly: [
          {
            $group: {
              _id: month,
              orders: { $sum: 1 },
              revenue: { $sum: { $ifNull: ['$pricing.total', 0] } },
              foodSales: { $sum: { $ifNull: ['$pricing.subtotal', 0] } },
            },
          },
          { $sort: { _id: 1 } },
        ],
        byArea: [
          {
            $group: {
              _id: '$zoneId',
              orders: { $sum: 1 },
              revenue: { $sum: { $ifNull: ['$pricing.total', 0] } },
            },
          },
          { $lookup: { from: 'food_zones', localField: '_id', foreignField: '_id', as: 'zone' } },
          { $addFields: { name: { $ifNull: [{ $arrayElemAt: ['$zone.name', 0] }, 'Unknown area'] } } },
          { $project: { zone: 0 } },
          { $sort: { revenue: -1 } },
          { $limit: 50 },
        ],
        byRestaurant: [
          {
            $group: {
              _id: '$restaurantId',
              orders: { $sum: 1 },
              revenue: { $sum: { $ifNull: ['$pricing.total', 0] } },
            },
          },
          { $lookup: { from: 'food_restaurants', localField: '_id', foreignField: '_id', as: 'r' } },
          {
            $addFields: {
              name: { $ifNull: [{ $arrayElemAt: ['$r.restaurantName', 0] }, 'Unknown restaurant'] },
              area: { $ifNull: [{ $arrayElemAt: ['$r.area', 0] }, ''] },
            },
          },
          { $project: { r: 0 } },
          { $sort: { revenue: -1 } },
          { $limit: 50 },
        ],
        topItems: [
          { $unwind: '$items' },
          {
            $group: {
              _id: '$items.name',
              quantity: { $sum: '$items.quantity' },
              revenue: { $sum: itemRevenue },
              orders: { $sum: 1 },
            },
          },
          { $sort: { quantity: -1 } },
          { $limit: topN },
        ],
        itemMonthly: [
          { $unwind: '$items' },
          {
            $group: {
              _id: { item: '$items.name', month },
              quantity: { $sum: '$items.quantity' },
              revenue: { $sum: itemRevenue },
            },
          },
        ],
        // Item sales per area, so admin can see "which item sells where".
        itemByArea: [
          { $unwind: '$items' },
          {
            $group: {
              _id: { item: '$items.name', zoneId: '$zoneId' },
              quantity: { $sum: '$items.quantity' },
            },
          },
          { $lookup: { from: 'food_zones', localField: '_id.zoneId', foreignField: '_id', as: 'zone' } },
          {
            $project: {
              item: '$_id.item',
              area: { $ifNull: [{ $arrayElemAt: ['$zone.name', 0] }, 'Unknown area'] },
              quantity: 1,
            },
          },
        ],
      },
    },
  ]);

  const topSet = new Set((facets.topItems || []).map((i) => i._id));
  const itemMonthly = (facets.itemMonthly || [])
    .filter((r) => topSet.has(r._id.item))
    .map((r) => ({ item: r._id.item, month: r._id.month, quantity: r.quantity, revenue: r.revenue }));
  const itemByArea = (facets.itemByArea || []).filter((r) => topSet.has(r.item)).map(({ item, area, quantity }) => ({ item, area, quantity }));

  const s = facets.summary?.[0] || { orders: 0, revenue: 0, foodSales: 0 };
  const rn = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const fix = (rows) => rows.map((r) => ({ ...r, revenue: rn(r.revenue) }));
  return {
    range: { from, to },
    summary: {
      orders: s.orders,
      revenue: rn(s.revenue),
      foodSales: rn(s.foodSales),
      avgOrderValue: s.orders ? rn(s.revenue / s.orders) : 0,
    },
    monthly: fix((facets.monthly || []).map((m) => ({ month: m._id, orders: m.orders, revenue: m.revenue, foodSales: rn(m.foodSales) }))),
    byArea: fix((facets.byArea || []).map((a) => ({ id: a._id, name: a.name, orders: a.orders, revenue: a.revenue }))),
    byRestaurant: fix((facets.byRestaurant || []).map((r) => ({ id: r._id, name: r.name, area: r.area, orders: r.orders, revenue: r.revenue }))),
    topItems: fix((facets.topItems || []).map((i) => ({ name: i._id, quantity: i.quantity, revenue: i.revenue, orders: i.orders }))),
    itemMonthly: fix(itemMonthly),
    itemByArea,
  };
}
