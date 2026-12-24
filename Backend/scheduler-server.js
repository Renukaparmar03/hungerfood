import { connectDB, disconnectDB } from './src/config/db.js';
import { loadEnvFromDb } from './src/config/envLoader.js';
import { logger } from './src/utils/logger.js';
import { expireExpiredOffers } from './src/modules/food/admin/services/admin.service.js';
import { syncExpiredFssaiNotifications } from './src/modules/food/restaurant/services/fssaiExpiry.service.js';
import { config } from './src/config/env.js';

const startScheduler = async () => {
    try {
        await connectDB();
        await loadEnvFromDb();

        logger.info('Scheduler started.');

        // Watchdog: Recover stuck orders
        try {
            const { recoverStuckOrders } = await import('./src/modules/food/orders/services/order.service.js');
            await recoverStuckOrders();
            setInterval(recoverStuckOrders, 5 * 60 * 1000);
        } catch (err) {
            logger.error(`Watchdog startup error: ${err.message}`);
        }

        // Expire old offers
        const runExpire = async () => {
            try {
                await expireExpiredOffers();
            } catch (err) {
                logger.error(`Expire offers error: ${err.message}`);
            }
        };
        runExpire();
        setInterval(runExpire, 5 * 60 * 1000);

        // Delivery time-slot sweep: auto-offline after slot end (if no active order) + slot-start reminders
        try {
            const { runTimeSlotSweep } = await import('./src/modules/food/delivery/services/deliveryTimeSlot.service.js');
            const runSlotSweep = async () => {
                try {
                    await runTimeSlotSweep();
                } catch (err) {
                    logger.error(`Time slot sweep error: ${err.message}`);
                }
            };
            runSlotSweep();
            setInterval(runSlotSweep, 60 * 1000);
            logger.info('Delivery time-slot sweep initialized (60s interval)');
        } catch (err) {
            logger.error(`Time slot sweep startup error: ${err.message}`);
        }

        // Sync FSSAI notifications
        const runFssaiExpirySync = async () => {
            try {
                await syncExpiredFssaiNotifications();
            } catch (err) {
                logger.error(`FSSAI expiry sync error: ${err.message}`);
            }
        };
        runFssaiExpirySync();
        setInterval(runFssaiExpirySync, 60 * 60 * 1000);

        // Restaurant Unaccepted Order Phone Call Alert Poller (every 30 seconds)
        try {
            const { pollAndTriggerRestaurantCallAlerts } = await import('./src/modules/food/orders/services/order-call-alert.service.js');
            pollAndTriggerRestaurantCallAlerts();
            setInterval(pollAndTriggerRestaurantCallAlerts, 30 * 1000);
            logger.info('Restaurant OBD call alert poller initialized (30s interval)');
        } catch (err) {
            logger.error(`Call alert poller startup error: ${err.message}`);
        }
        
        // Take Away: auto-cancel + refund unaccepted orders, close no-shows (every 30 seconds)
        try {
            const { pollTakeawayOrders } = await import('./src/modules/food/takeaway/takeaway.service.js');
            pollTakeawayOrders();
            setInterval(pollTakeawayOrders, 30 * 1000);
            logger.info('Take away poller initialized (30s interval)');
        } catch (err) {
            logger.error(`Take away poller startup error: ${err.message}`);
        }

        // Unavailable items: apply the default (remove + refund) when the customer doesn't answer,
        // and retry item refunds that failed (every 30 seconds)
        try {
            const { sweepItemIssues } = await import('./src/modules/food/orders/services/order-item-issue.service.js');
            sweepItemIssues();
            setInterval(sweepItemIssues, 30 * 1000);
            logger.info('Item issue sweep initialized (30s interval)');
        } catch (err) {
            logger.error(`Item issue sweep startup error: ${err.message}`);
        }

        // Food Rescue timers: widen offer radius, send unsold food to the hub, release unpaid
        // reservations, expire hub stock. Every step is idempotent (also run on reads).
        try {
            const { sweepRescues } = await import('./src/modules/food/rescue/services/rescue.service.js');
            const runRescueSweep = async () => {
                try {
                    await sweepRescues();
                } catch (err) {
                    logger.error(`Food Rescue sweep error: ${err.message}`);
                }
            };
            runRescueSweep();
            setInterval(runRescueSweep, 20 * 1000);
            logger.info('Food Rescue sweep initialized (20s interval)');
        } catch (err) {
            logger.error(`Food Rescue sweep startup error: ${err.message}`);
        }

        // Payment reconciliation: self-heal every 10 min, full check (incl. Razorpay + wallets) hourly.
        // Each run is lock-protected, idempotent, and writes a report (payment_reconciliation_reports).
        try {
            const { runSelfHealing, runFullReconciliation } = await import('./src/core/payments/reconciliation.job.js');
            const safely = (name, fn) => async () => {
                try {
                    await fn();
                } catch (err) {
                    logger.error(`${name} error: ${err.message}`);
                }
            };
            setTimeout(safely('Payment self-heal', runSelfHealing), 2 * 60 * 1000);
            setInterval(safely('Payment self-heal', runSelfHealing), 10 * 60 * 1000);
            setTimeout(safely('Payment full reconciliation', () => runFullReconciliation('full')), 5 * 60 * 1000);
            setInterval(safely('Payment full reconciliation', () => runFullReconciliation('full')), 60 * 60 * 1000);
            logger.info('Payment reconciliation jobs initialized (self-heal 10 min, full 60 min)');
        } catch (err) {
            logger.error(`Payment reconciliation startup error: ${err.message}`);
        }

        // Create a simple HTTP server for health checks
        const http = await import('http');
        const server = http.createServer((req, res) => {
            if (req.url === '/health') {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ status: 'ok', service: 'scheduler' }));
            } else {
                res.writeHead(404);
                res.end();
            }
        });
        
        const port = 5002;
        server.listen(port, config.host || '127.0.0.1', () => {
            logger.info(`Scheduler health check running on ${config.host || '127.0.0.1'}:${port}`);
        });

        const shutdown = async () => {
            logger.info('Shutting down Scheduler');
            server.close();
            await disconnectDB();
            process.exit(0);
        };
        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);
    } catch (err) {
        logger.error(`Scheduler startup error: ${err.message}`);
        process.exit(1);
    }
};

startScheduler();
