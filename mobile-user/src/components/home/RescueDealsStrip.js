// Food Rescue entry on Home (web: components/user/rescue/RescueDealsBanner.jsx). Shown while
// discounted food from a nearby cancelled order (or hub stock) can be bought; refreshes at once
// when the socket offers a new deal ("rescueOffer").
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ChevronRight, Leaf, X } from "lucide-react-native";
import { getRescueDeals } from "../../api/rescue";
import { useNotificationEvent } from "../../context/UserNotificationContext";
import Text from "../ui/Text";

const POLL_MS = 30000;

function countdown(until, now) {
  if (!until) return "";
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return "";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function RescueDealsStrip({ location, active = true }) {
  const [deals, setDeals] = useState({ live: [], hub: [] });
  const [dismissedKey, setDismissedKey] = useState("");
  const [now, setNow] = useState(Date.now());
  const pointRef = useRef(null);

  const lat = Number(location?.latitude ?? location?.lat);
  const lng = Number(location?.longitude ?? location?.lng);
  pointRef.current = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;

  const load = useCallback(async () => {
    try {
      const res = await getRescueDeals(pointRef.current || {});
      const data = res?.data?.data || {};
      setDeals({ live: data.live || [], hub: data.hub || [] });
    } catch {
      /* optional strip; next poll retries */
    }
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [active, load]);

  useNotificationEvent("rescueOffer", () => {
    setDismissedKey("");
    load();
  });

  const live = deals.live || [];
  const hub = deals.hub || [];

  useEffect(() => {
    if (!live.length) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live.length]);

  const liveNow = live.filter((d) => !d.offerEndsAt || new Date(d.offerEndsAt).getTime() > now);
  const all = [...liveNow, ...hub];
  const key = all.map((d) => d.id).join(",");
  if (!all.length || dismissedKey === key) return null;

  const top = all[0];
  const cheapest = Math.min(...all.map((d) => Number(d.price) || 0));
  const timer = liveNow[0] ? countdown(liveNow[0].offerEndsAt, now) : "";
  const title = liveNow.length
    ? `${liveNow.length === 1 ? "A meal" : `${liveNow.length} meals`} nearby at up to ${top.discountPercent || 0}% off`
    : `${hub.length} Refresh Food ${hub.length === 1 ? "item" : "items"} available`;

  return (
    <View style={styles.wrap}>
      <Pressable style={styles.card} onPress={() => router.push("/rescue")}>
        <View style={styles.icon}>
          <Leaf size={20} color="#ffffff" />
        </View>
        <View style={styles.body}>
          <Text style={styles.kicker}>{`FOOD RESCUE${timer ? ` · ENDS IN ${timer}` : ""}`}</Text>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Text style={styles.sub} numberOfLines={1}>{`From ₹${cheapest} · tap to grab before it's gone`}</Text>
        </View>
        <ChevronRight size={20} color="#ffffff" />
      </Pressable>
      <Pressable hitSlop={10} style={styles.close} onPress={() => setDismissedKey(key)} accessibilityLabel="Hide">
        <X size={14} color="rgba(255,255,255,0.85)" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: 16, marginBottom: 12 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#059669",
    borderRadius: 16,
    padding: 12,
    paddingRight: 32,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0 },
  kicker: { fontSize: 10, fontWeight: "700", letterSpacing: 0.8, color: "rgba(255,255,255,0.85)" },
  title: { fontSize: 14, fontWeight: "700", color: "#ffffff", marginTop: 1 },
  sub: { fontSize: 12, color: "rgba(255,255,255,0.9)", marginTop: 1 },
  close: { position: "absolute", top: 8, right: 8 },
});
