import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Leaf, Clock, Navigation, Route, X, Camera, Loader2, Phone, Store, ChevronDown, ChevronUp, ShieldCheck, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { deliveryAPI } from '@food/api';
import { openCamera } from '@food/utils/imageUploadUtils';

const POLL_MS = 10000;

function countdown(until, now) {
  if (!until) return '';
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return '0:00';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const STATUS_UI = {
  offering: {
    badge: 'Finding a buyer',
    badgeClass: 'bg-green-100 text-green-800',
    accent: 'border-green-500',
    title: 'Customer cancelled. Keep the food safe.',
    body: 'We are offering this food to nearby customers. Stay where you are; if someone buys it, the delivery becomes your next trip.',
  },
  claimed: {
    badge: 'Buyer paying',
    badgeClass: 'bg-amber-100 text-amber-800',
    accent: 'border-amber-500',
    title: 'A customer is paying for this food.',
    body: 'Stay where you are. Once the payment is done, the delivery will open as your trip.',
  },
  to_hub: {
    badge: 'Drop at hub',
    badgeClass: 'bg-purple-100 text-purple-800',
    accent: 'border-purple-500',
    title: 'No buyer nearby. Take the food to the hub.',
    body: 'Hand the food over at the hub and upload a photo to finish.',
  },
};

/**
 * Food Rescue card for the rider: shown while the rider is holding food from an
 * order the customer cancelled after pickup.
 *  - offering: wait, nearby users are being offered the food
 *  - claimed:  a buyer is paying; when paid, the sale becomes the rider's active trip
 *  - to_hub:   nobody bought it; take it to the hub and upload a drop photo
 *
 * `refreshKey`: bump it to reload at once (e.g. when a cancel arrives over the socket).
 * `onNavigateInApp(target | null)`: draw / clear the in-app route to the hub
 *   (target = { id, lat, lng, label }); `navigatingId` is the rescue currently routed.
 */
export default function RescueHoldCard({ enabled = true, onSold, refreshKey = 0, navigatingId = null, onNavigateInApp }) {
  const [rescues, setRescues] = useState([]);
  const [now, setNow] = useState(Date.now());
  const [busyId, setBusyId] = useState('');
  const [collapsed, setCollapsed] = useState({});
  const knownRef = useRef(new Map());
  const navRef = useRef({ navigatingId, onNavigateInApp });
  navRef.current = { navigatingId, onNavigateInApp };

  const load = useCallback(async () => {
    try {
      const res = await deliveryAPI.getActiveRescues();
      const list = res?.data?.data?.rescues || [];
      // A rescue that disappears after a buyer claimed it was most likely sold to that buyer:
      // the rider now has a new active trip for it.
      const prev = knownRef.current;
      const ids = new Set(list.map((r) => r.id));
      let soldOrLeft = false;
      prev.forEach((status, id) => {
        if (!ids.has(id)) {
          soldOrLeft = true;
          if (status === 'claimed') toast.success('Rescued food sold! Deliver it to the new customer.');
        }
      });
      knownRef.current = new Map(list.map((r) => [r.id, r.status]));
      setRescues(list);
      // Hub drop done (or the rescue moved on): stop the in-app route
      const nav = navRef.current;
      if (nav.navigatingId && !list.some((r) => r.id === nav.navigatingId && r.status === 'to_hub')) {
        nav.onNavigateInApp?.(null);
      }
      if (soldOrLeft) onSold?.();
    } catch {
      /* keep the last state; next poll retries */
    }
  }, [onSold]);

  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const poll = setInterval(load, POLL_MS);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(poll);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, load]);

  // Socket-triggered refresh (a second try covers a rescue that is still being created)
  useEffect(() => {
    if (!enabled || !refreshKey) return undefined;
    load();
    const t = setTimeout(load, 2500);
    return () => clearTimeout(t);
  }, [enabled, refreshKey, load]);

  useEffect(() => {
    if (rescues.length === 0) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [rescues.length]);

  const dropAtHub = (rescue) => {
    openCamera({
      fileNamePrefix: 'rescue-hub-drop',
      onSelectFile: async (file) => {
        if (!file) return;
        setBusyId(rescue.id);
        try {
          const { uploadAPI } = await import('@food/api');
          const up = await uploadAPI.uploadMedia(file, { folder: 'food/delivery/rescue-hub-drop' });
          const url = up?.data?.data?.url || up?.data?.url || '';
          if (!url) throw new Error('Photo upload failed');
          await deliveryAPI.confirmRescueHubDrop(rescue.id, url);
          toast.success('Dropped at hub. Thank you!');
          load();
        } catch (err) {
          toast.error(err?.response?.data?.message || err?.message || 'Could not confirm hub drop');
          load();
        } finally {
          setBusyId('');
        }
      },
    });
  };

  const navigateToHub = (hub) => {
    if (hub?.lat == null || hub?.lng == null) return;
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${hub.lat},${hub.lng}&travelmode=driving`, '_blank');
  };

  const toggleInAppRoute = (rescue) => {
    if (!onNavigateInApp) return;
    if (navigatingId === rescue.id) {
      onNavigateInApp(null);
      return;
    }
    onNavigateInApp({
      id: rescue.id,
      lat: Number(rescue.hub.lat),
      lng: Number(rescue.hub.lng),
      label: rescue.hub.name || 'Food Rescue Hub',
    });
    // Fold the card so the route is visible
    setCollapsed((c) => ({ ...c, [rescue.id]: true }));
  };

  if (!enabled || rescues.length === 0) return null;

  return (
    <div className="pointer-events-auto mx-3 max-h-[55vh] space-y-2 overflow-y-auto scrollbar-hide">
      {rescues.map((r) => {
        const ui = STATUS_UI[r.status] || STATUS_UI.offering;
        const isCollapsed = Boolean(collapsed[r.id]);
        const timer = r.status === 'offering'
          ? countdown(r.offer?.endsAt, now)
          : r.status === 'claimed'
            ? countdown(r.paymentExpiresAt, now)
            : '';

        return (
          <div key={r.id} className={`overflow-hidden rounded-2xl border-l-4 ${ui.accent} bg-white shadow-[0_10px_30px_rgba(0,0,0,0.18)]`}>
            {/* Header */}
            <button
              type="button"
              onClick={() => setCollapsed((c) => ({ ...c, [r.id]: !c[r.id] }))}
              className="flex w-full items-center gap-2 px-3.5 pt-3 text-left"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-green-50">
                <Leaf className="h-4 w-4 text-green-600" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-500">Food Rescue</span>
                <span className="block truncate text-sm font-bold text-gray-900">Order #{r.originalOrderCode}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${ui.badgeClass}`}>{ui.badge}</span>
              {isCollapsed ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronUp className="h-4 w-4 shrink-0 text-gray-400" />}
            </button>

            <div className="px-3.5 pb-3.5">
              {/* Main message + timer */}
              <div className="mt-2 flex items-start justify-between gap-3">
                <p className="text-[13px] font-semibold leading-snug text-gray-900">{ui.title}</p>
                {timer ? (
                  <span className="flex shrink-0 items-center gap-1 rounded-lg bg-gray-900 px-2 py-1 text-xs font-bold tabular-nums text-white">
                    <Clock className="h-3 w-3" />{timer}
                  </span>
                ) : null}
              </div>

              {isCollapsed && navigatingId === r.id && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-purple-50 px-3 py-2">
                  <span className="flex items-center gap-1 text-xs font-semibold text-purple-800">
                    <Route className="h-3.5 w-3.5" /> Route to {r.hub?.name || 'hub'} is on the map
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleInAppRoute(r)}
                    className="rounded-lg border border-purple-200 bg-white px-2 py-1 text-[11px] font-bold text-purple-700"
                  >
                    Stop
                  </button>
                </div>
              )}

              {!isCollapsed && (
                <>
                  <p className="mt-1 text-xs leading-relaxed text-gray-600">{ui.body}</p>

                  {r.status === 'offering' && r.offer?.radiusKm ? (
                    <div className="mt-2">
                      <div className="flex justify-between text-[10px] font-medium text-gray-500">
                        <span>Searching within {r.offer.radiusKm} km</span>
                        <span>Step {r.offer.tier}/{r.offer.tiers}</span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                        <div
                          className="h-full rounded-full bg-green-500 transition-all"
                          style={{ width: `${Math.min(100, Math.round(((r.offer.tier || 0) / Math.max(1, r.offer.tiers || 1)) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {/* Items */}
                  <div className="mt-3 rounded-xl bg-gray-50 px-3 py-2">
                    <p className="flex items-center gap-1 text-[11px] font-semibold text-gray-700">
                      <Store className="h-3 w-3" />{r.restaurantName || 'Restaurant'}
                    </p>
                    <ul className="mt-1 space-y-0.5 text-xs text-gray-600">
                      {(r.items || []).map((i, idx) => (
                        <li key={idx} className="flex items-center gap-1.5">
                          <span className={`inline-block h-2 w-2 rounded-sm border ${i.isVeg === false ? 'border-red-600 bg-red-500' : 'border-green-600 bg-green-500'}`} />
                          {i.quantity} × {i.name}{i.variantName ? ` (${i.variantName})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Earnings */}
                  {(r.earnings?.cancelPay || (r.status === 'to_hub' && r.earnings?.hubDropPay)) ? (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                      {r.earnings?.cancelPay ? (
                        <span className="flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-green-700">
                          <ShieldCheck className="h-3 w-3" />Trip pay ₹{r.earnings.cancelPay} credited
                        </span>
                      ) : null}
                      {r.status === 'to_hub' && r.earnings?.hubDropPay ? (
                        <span className="flex items-center gap-1 rounded-full bg-purple-50 px-2 py-0.5 text-purple-700">
                          <Wallet className="h-3 w-3" />+₹{r.earnings.hubDropPay} on hub drop
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {/* Hub drop */}
                  {r.status === 'to_hub' && (
                    <div className="mt-3 space-y-2">
                      {r.hub?.configured ? (
                        <div className="rounded-xl bg-purple-50 p-3 text-xs text-purple-900">
                          <p className="flex items-center gap-1 font-semibold"><Store className="h-3 w-3" />{r.hub.name || 'Food Rescue Hub'}</p>
                          {r.hub.address ? <p className="mt-0.5">{r.hub.address}</p> : null}
                          {r.hub.phone ? (
                            <a href={`tel:${r.hub.phone}`} className="mt-1 inline-flex items-center gap-1 font-medium"><Phone className="h-3 w-3" />{r.hub.phone}</a>
                          ) : null}
                        </div>
                      ) : (
                        <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Hub location is not set yet. Please contact support for where to drop the food.</p>
                      )}
                      {r.hub?.configured ? (
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => toggleInAppRoute(r)}
                            className={`flex flex-1 items-center justify-center gap-1 rounded-xl py-2.5 text-sm font-semibold active:scale-[0.98] ${navigatingId === r.id ? 'border border-gray-300 bg-white text-gray-700' : 'bg-purple-100 text-purple-800'}`}
                          >
                            {navigatingId === r.id ? <X className="h-4 w-4" /> : <Route className="h-4 w-4" />}
                            {navigatingId === r.id ? 'Stop route' : 'Go with app'}
                          </button>
                          <button
                            type="button"
                            onClick={() => navigateToHub(r.hub)}
                            className="flex flex-1 items-center justify-center gap-1 rounded-xl border border-purple-300 py-2.5 text-sm font-semibold text-purple-700 active:scale-[0.98]"
                          >
                            <Navigation className="h-4 w-4" /> Google Maps
                          </button>
                        </div>
                      ) : null}
                      <button
                        type="button"
                        disabled={busyId === r.id}
                        onClick={() => dropAtHub(r)}
                        className="flex w-full items-center justify-center gap-1 rounded-xl bg-purple-600 py-2.5 text-sm font-semibold text-white active:scale-[0.98] disabled:opacity-60"
                      >
                        {busyId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                        Dropped at hub
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
