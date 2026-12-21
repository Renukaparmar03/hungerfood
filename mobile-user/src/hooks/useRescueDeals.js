// Port of components/user/rescue/useRescueDeals.js: Food Rescue ("Food on High Sale") deals for the
// signed-in customer (live offers near them + hub stock). Polls every 30 s and reloads at once on a
// socket offer ("rescueOffer"). Sale-round deals (saleWindowSeconds) restart their countdown locally
// when it hits 0, as the server does until someone buys or the admin ends the deal. A live offer that
// ends triggers a reload (it comes back as a sale-round deal).
import { useCallback, useEffect, useRef, useState } from "react";
import { getRescueDeals } from "../api/rescue";
import { useAuth } from "../context/AuthContext";
import { useAppLocation } from "../context/LocationContext";
import { useNotificationEvent } from "../context/UserNotificationContext";
import useLatest from "./useLatest";

const POLL_MS = 30000;

export const RESCUE_DEALS_PATH = "/rescue";

export function useRescueDeals({ active = true } = {}) {
  const { isAuthenticated } = useAuth();
  const { location: liveLocation, effectiveLocation } = useAppLocation();
  const [deals, setDeals] = useState({ live: [], hub: [] });
  const [now, setNow] = useState(() => Date.now());
  const [offerTick, setOfferTick] = useState(0);
  const authRef = useLatest(isAuthenticated);

  const loc = effectiveLocation || liveLocation;
  const lat = Number(loc?.latitude ?? loc?.lat);
  const lng = Number(loc?.longitude ?? loc?.lng);
  const pointRef = useLatest(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null);

  const reload = useCallback(async () => {
    if (!authRef.current) return;
    try {
      const res = await getRescueDeals(pointRef.current || {});
      const data = res?.data || {};
      setDeals({ live: data.live || [], hub: data.hub || [] });
    } catch {
      /* optional UI; the next poll retries */
    }
  }, [authRef, pointRef]);

  useEffect(() => {
    if (!active || !isAuthenticated) return undefined;
    reload();
    const poll = setInterval(reload, POLL_MS);
    return () => clearInterval(poll);
  }, [active, isAuthenticated, reload]);

  useNotificationEvent("rescueOffer", () => {
    if (!active) return;
    setOfferTick((t) => t + 1);
    reload();
  });

  const hasAny = (deals.live || []).length + (deals.hub || []).length > 0;
  useEffect(() => {
    if (!hasAny) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [hasAny]);

  const liveEndedRef = useRef("");
  const endedKey = (deals.live || [])
    .filter((d) => d.offerEndsAt && new Date(d.offerEndsAt).getTime() <= now)
    .map((d) => d.id)
    .join(",");
  useEffect(() => {
    if (!endedKey || liveEndedRef.current === endedKey) return undefined;
    liveEndedRef.current = endedKey;
    const t = setTimeout(reload, 1500);
    return () => clearTimeout(t);
  }, [endedKey, reload]);

  const live = (deals.live || []).filter((d) => !d.offerEndsAt || new Date(d.offerEndsAt).getTime() > now);
  const hub = (deals.hub || []).map((d) => withRolledTimer(d, now));
  return { live, hub, all: [...live, ...hub], now, reload, offerTick };
}

/** Sale-round deal whose countdown hit 0: show the next round's end (timer reset). */
export function withRolledTimer(deal, now) {
  const w = Number(deal?.saleWindowSeconds) * 1000;
  if (!deal?.offerEndsAt || !(w > 0)) return deal;
  const ends = new Date(deal.offerEndsAt).getTime();
  if (ends > now) return deal;
  const next = ends + Math.ceil((now - ends + 1) / w) * w;
  return { ...deal, offerEndsAt: new Date(next).toISOString() };
}

export function rescueCountdown(until, now) {
  if (!until) return "";
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return "";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, "0")}`;
}
