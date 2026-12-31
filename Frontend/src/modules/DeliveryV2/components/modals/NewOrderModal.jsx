import React, { useEffect, useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { MapPin, ChevronDown, Store, ExternalLink, Banknote, CreditCard, X } from 'lucide-react';
import { ActionSlider } from '@/modules/DeliveryV2/components/ui/ActionSlider';
import { OfferRouteMap } from '@/modules/DeliveryV2/components/map/OfferRouteMap';
import { useDeliveryStore } from '@/modules/DeliveryV2/store/useDeliveryStore';
import { getHaversineDistance } from '@/modules/DeliveryV2/utils/geo';
import { getOrderMongoId, getOrderDisplayId, isSameOrder } from '@food/utils/orderDispatchId';
import { getRestaurantDisplayInfo, getCustomerDisplayInfo, getOrderPaymentInfo } from '@/modules/DeliveryV2/utils/orderLocation';

const OFFER_SECONDS = 60;

/**
 * NewOrderModal — incoming delivery request.
 * Layout: map (straight lines rider → pickup → drop), earnings + countdown, pickup → drop route (each with km · min), one payment row,
 * slide to accept, then Reject / Later.
 */
export const NewOrderModal = ({ order, queuedOrders = [], onSelectOrder, onAccept, onReject, onMinimize }) => {
  const { riderLocation } = useDeliveryStore();
  const [timeLeft, setTimeLeft] = useState(OFFER_SECONDS);
  const orderKey = getOrderMongoId(order) || getOrderDisplayId(order);

  const restaurantInfo = useMemo(() => getRestaurantDisplayInfo(order), [order]);
  const customerInfo = useMemo(() => getCustomerDisplayInfo(order), [order]);
  const paymentInfo = useMemo(() => getOrderPaymentInfo(order), [order]);

  useEffect(() => {
    setTimeLeft(OFFER_SECONDS);
  }, [orderKey]);

  useEffect(() => {
    if (timeLeft <= 0) {
      onReject();
      return;
    }
    const timer = setInterval(() => setTimeLeft((t) => t - 1), 1000);
    return () => clearInterval(timer);
  }, [timeLeft, onReject]);

  const { pickup, drop, total } = useMemo(() => {
    const unknown = {
      pickup: { distanceKm: '??', etaMins: '??' },
      drop: { distanceKm: '??', etaMins: '??' },
      total: { distanceKm: '??', etaMins: '??' },
    };
    if (!order) return unknown;

    const etaFromMeters = (meters, extraMins = 0) =>
      Math.max(1, Math.ceil(meters / 416) + extraMins);

    const fmtKm = (km) => (km != null && Number.isFinite(km) ? km.toFixed(1) : '??');
    const fmtMins = (mins) => (mins != null && Number.isFinite(mins) ? mins : '??');

    let pickupDistKm = null;
    let pickupEta = null;
    const rawPickup = order.pickupDistanceKm ?? order.distanceKm;
    if (rawPickup != null) {
      pickupDistKm = Number(rawPickup);
      const rawEta = order.estimatedTime || order.duration || order.eta;
      pickupEta =
        rawEta && rawEta > 0 ? Math.ceil(rawEta) : etaFromMeters(pickupDistKm * 1000, 5);
    } else if (riderLocation && restaurantInfo?.coords) {
      const distM = getHaversineDistance(
        riderLocation.lat,
        riderLocation.lng,
        restaurantInfo.coords.lat,
        restaurantInfo.coords.lng,
      );
      pickupDistKm = distM / 1000;
      pickupEta = etaFromMeters(distM, order.prepTime || 5);
    }

    let dropDistKm = null;
    let dropEta = null;
    const rawDrop = order.dropDistanceKm ?? order.deliveryDistanceKm;
    if (rawDrop != null) {
      dropDistKm = Number(rawDrop);
      dropEta = order.dropEta ? Math.ceil(order.dropEta) : etaFromMeters(dropDistKm * 1000, 0);
    } else if (restaurantInfo?.coords && customerInfo?.coords) {
      const distM = getHaversineDistance(
        restaurantInfo.coords.lat,
        restaurantInfo.coords.lng,
        customerInfo.coords.lat,
        customerInfo.coords.lng,
      );
      dropDistKm = distM / 1000;
      dropEta = etaFromMeters(distM, 0);
    }

    const totalKm =
      pickupDistKm != null && dropDistKm != null ? pickupDistKm + dropDistKm : null;
    const totalEta =
      pickupEta != null && dropEta != null ? pickupEta + dropEta : null;

    return {
      pickup: { distanceKm: fmtKm(pickupDistKm), etaMins: fmtMins(pickupEta) },
      drop: { distanceKm: fmtKm(dropDistKm), etaMins: fmtMins(dropEta) },
      total: { distanceKm: fmtKm(totalKm), etaMins: fmtMins(totalEta) },
    };
  }, [order, riderLocation, restaurantInfo, customerInfo]);

  if (!order) return null;

  const bonus = order.deliveryBonusAmount || 0;
  const earnings = order.earnings || order.riderEarning || (order.orderAmount ? order.orderAmount * 0.1 : 0);
  const baseEarnings = Math.max(0, earnings - bonus);

  const customerName =
    customerInfo.name && customerInfo.name !== 'Customer' ? customerInfo.name : 'Customer';

  const urgent = timeLeft <= 10;
  const timerPct = Math.max(0, Math.min(100, (timeLeft / OFFER_SECONDS) * 100));
  const legMeta = (leg) =>
    leg.distanceKm === '??' ? null : `${leg.distanceKm} km · ${leg.etaMins} min`;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-1000 bg-black/50 flex items-end justify-center p-0"
    >
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
        className="w-full max-w-md sm:max-w-lg bg-white rounded-t-3xl overflow-hidden shadow-[0_-12px_40px_rgba(0,0,0,0.25)] flex flex-col max-h-[88vh] supports-[height:1dvh]:max-h-[88dvh]"
      >
        {/* Countdown bar */}
        <div className="h-1 w-full shrink-0 bg-gray-100">
          <div
            className={`h-full transition-[width] duration-1000 ease-linear ${urgent ? 'bg-red-500' : 'bg-green-500'}`}
            style={{ width: `${timerPct}%` }}
          />
        </div>

        {/* Minimize handle */}
        <button
          type="button"
          onClick={onMinimize}
          aria-label="Minimize"
          className="self-center shrink-0 px-3 rounded-full hover:bg-gray-100 active:scale-95 transition-all"
        >
          <ChevronDown className="w-5 h-5 text-gray-300" />
        </button>

        <div className="px-4 pb-2 flex-1 min-h-0 overflow-y-auto">
          <div className="mb-2 empty:hidden">
            <OfferRouteMap rider={riderLocation} pickup={restaurantInfo.coords} drop={customerInfo.coords} />
          </div>

          {/* Earnings + timer */}
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-gray-500">
                New delivery request
                {total.distanceKm !== '??' && (
                  <span className="font-medium"> · {total.distanceKm} km · ~{total.etaMins} min</span>
                )}
              </p>
              <p className="text-2xl font-bold text-gray-950 tracking-tight leading-tight">
                ₹{Number(earnings || 0).toFixed(0)}
              </p>
              {bonus > 0 && (
                <p className="text-xs font-medium text-gray-500">
                  ₹{Number(baseEarnings).toFixed(0)} + <span className="text-green-600 font-semibold">₹{Number(bonus).toFixed(0)} bonus</span>
                </p>
              )}
            </div>
            <div
              className={`shrink-0 rounded-full w-11 h-11 flex items-center justify-center text-sm font-bold tabular-nums border-2 ${
                urgent ? 'border-red-200 bg-red-50 text-red-600' : 'border-gray-200 bg-gray-50 text-gray-900'
              }`}
            >
              {timeLeft}s
            </div>
          </div>

          {/* Other orders in queue */}
          {queuedOrders.length > 1 && (
            <div className="mt-2 -mx-4 px-4 flex gap-2 overflow-x-auto pb-1">
              {queuedOrders.map((queuedOrder, index) => {
                const queuedId = getOrderMongoId(queuedOrder) || getOrderDisplayId(queuedOrder);
                const isActive = isSameOrder(queuedOrder, order);
                const qEarnings =
                  queuedOrder.earnings || queuedOrder.riderEarning || queuedOrder.pricing?.deliveryFee || 0;
                const qRest = getRestaurantDisplayInfo(queuedOrder);
                return (
                  <button
                    key={queuedId || `order-${index}`}
                    type="button"
                    onClick={() => onSelectOrder?.(queuedOrder)}
                    className={`shrink-0 rounded-xl px-3 py-1 border text-left max-w-[180px] transition-all ${
                      isActive ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200'
                    }`}
                  >
                    <span className="block text-sm font-bold">₹{Number(qEarnings || 0).toFixed(0)}</span>
                    <span className="block text-[11px] truncate opacity-80">{qRest.name}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Route */}
          <div className="mt-3 flex gap-3">
            <div className="flex flex-col items-center pt-1.5">
              <div className="w-3 h-3 rounded-full bg-green-500" />
              <div className="w-px flex-1 border-l-2 border-dashed border-gray-200 my-1" />
              <div className="w-3 h-3 rounded-sm bg-gray-900" />
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <RouteStop
                icon={<Store className="w-3.5 h-3.5" />}
                label="Pickup"
                meta={legMeta(pickup)}
                title={restaurantInfo.name}
                address={restaurantInfo.address}
                mapsUrl={restaurantInfo.mapsUrl}
              />
              <RouteStop
                icon={<MapPin className="w-3.5 h-3.5" />}
                label="Drop"
                meta={legMeta(drop)}
                title={customerName}
                address={customerInfo.address}
                mapsUrl={customerInfo.mapsUrl}
              />
            </div>
          </div>

          {/* Payment */}
          <div
            className={`mt-3 flex items-center gap-3 rounded-xl px-3 py-2 ${
              paymentInfo.isCod ? 'bg-amber-50' : 'bg-green-50'
            }`}
          >
            {paymentInfo.isCod ? (
              <Banknote className="w-5 h-5 text-amber-600 shrink-0" />
            ) : (
              <CreditCard className="w-5 h-5 text-green-600 shrink-0" />
            )}
            <div className="flex-1 min-w-0">
              <p className={`text-sm font-semibold ${paymentInfo.isCod ? 'text-amber-900' : 'text-green-900'}`}>
                {paymentInfo.isCod ? 'Cash on delivery' : 'Paid online'}
              </p>
              <p className={`text-xs truncate ${paymentInfo.isCod ? 'text-amber-700' : 'text-green-700'}`}>
                {paymentInfo.collectionNotice}
              </p>
            </div>
            <p className="text-base font-bold text-gray-950 shrink-0">₹{paymentInfo.totalAmount.toFixed(0)}</p>
          </div>

        </div>

        {/* Actions: pinned below the scrolling details, clear of the phone's navigation buttons */}
        <div className="shrink-0 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <ActionSlider
            key={orderKey}
            label="Slide to Accept"
            onConfirm={() => onAccept(order)}
            color="bg-black"
            successLabel="Order Accepted ✓"
          />
          <button
            type="button"
            onClick={onReject}
            className="mt-1 w-full flex items-center justify-center gap-1.5 py-2 text-sm font-semibold text-gray-500 hover:text-red-600 active:scale-95 transition-all"
          >
            <X className="w-4 h-4" />
            Reject
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};

const RouteStop = ({ icon, label, meta, title, address, mapsUrl }) => (
  <div>
    <div className="flex items-center justify-between gap-2">
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        {icon}
        {label}
        {meta && <span className="normal-case tracking-normal text-gray-400 font-medium">· {meta}</span>}
      </span>
      {mapsUrl && (
        <a
          href={mapsUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 active:scale-95"
        >
          Map <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </div>
    <p className="text-sm font-bold text-gray-950 leading-tight truncate">{title}</p>
    <p className="text-xs text-gray-500 leading-snug line-clamp-2">{address}</p>
  </div>
);

export default NewOrderModal;
