import { getSalesTrends } from '../services/salesTrends.service.js';

export async function getSalesTrendsController(req, res, next) {
  try {
    const data = await getSalesTrends(req.query);
    return res.status(200).json({ success: true, message: 'Sales trends retrieved', data });
  } catch (err) {
    next(err);
  }
}
