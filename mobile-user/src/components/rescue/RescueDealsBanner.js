// Port of components/user/rescue/RescueDealsBanner.jsx: "Food on High Sale" strip that floats above
// the bottom navigation on the tab screens while discounted food (Food Rescue) can be bought. Home
// has its own section instead (RescueDealsSection). A new socket offer brings it back after a dismiss.
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { ChevronRight, Flame, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RESCUE_DEALS_PATH, rescueCountdown, useRescueDeals } from "../../hooks/useRescueDeals";
import { useWobble } from "../home/RescueDealsSection";
import Text from "../ui/Text";

export default function RescueDealsBanner({ visible = true }) {
  const insets = useSafeAreaInsets();
  const { live, hub, all, now, offerTick } = useRescueDeals();
  const [dismissedKey, setDismissedKey] = useState("");
  const [enter] = useState(() => new Animated.Value(0));
  const wobble = useWobble();

  // A new offer brings the strip back even if it was hidden
  const [seenTick, setSeenTick] = useState(offerTick);
  if (offerTick !== seenTick) {
    setSeenTick(offerTick);
    setDismissedKey("");
  }

  const key = all.map((d) => d.id).join(",");
  const show = visible && all.length > 0 && dismissedKey !== key;

  useEffect(() => {
    if (!show) {
      enter.setValue(0);
      return undefined;
    }
    const anim = Animated.spring(enter, { toValue: 1, stiffness: 300, damping: 24, mass: 1, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [show, key, enter]);

  if (!show) return null;

  const top = all[0];
  const cheapest = Math.min(...all.map((d) => Number(d.price) || 0));
  const timer = live[0] ? rescueCountdown(live[0].offerEndsAt, now) : "";
  const title = live.length
    ? `${live.length === 1 ? "A meal" : `${live.length} meals`} nearby at up to ${top.discountPercent || 0}% off`
    : `${hub.length} sale ${hub.length === 1 ? "item" : "items"} available`;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        {
          bottom: 84 + Math.max(insets.bottom, 10),
          opacity: enter,
          transform: [
            { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) },
            { scale: enter.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) },
          ],
        },
      ]}
    >
      <LinearGradient colors={["#e7000b", "#ff6900"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.card}>
        <Pressable onPress={() => router.push(RESCUE_DEALS_PATH)} style={styles.main}>
          <View style={styles.icon}>
            <Animated.View style={wobble}>
              <Flame size={20} color="#ffffff" fill="rgba(255,255,255,0.4)" />
            </Animated.View>
          </View>
          <View style={styles.body}>
            <Text style={styles.kicker}>{`FOOD ON HIGH SALE${timer ? ` · ENDS IN ${timer}` : ""}`}</Text>
            <Text numberOfLines={1} style={styles.title}>
              {title}
            </Text>
            <Text numberOfLines={1} style={styles.sub}>
              {`From ₹${cheapest} · tap to grab before it's gone`}
            </Text>
          </View>
          <ChevronRight size={20} color="#ffffff" />
        </Pressable>
        <Pressable hitSlop={10} style={styles.close} onPress={() => setDismissedKey(key)} accessibilityLabel="Hide">
          <X size={14} color="rgba(255,255,255,0.8)" />
        </Pressable>
      </LinearGradient>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, zIndex: 45, paddingHorizontal: 12 },
  card: {
    borderRadius: 16,
    padding: 12,
    paddingRight: 36,
    boxShadow: "0px 10px 30px rgba(249,115,22,0.45)",
  },
  main: { flexDirection: "row", alignItems: "center", gap: 12 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  body: { flex: 1, minWidth: 0 },
  kicker: { fontSize: 11, fontWeight: "700", letterSpacing: 0.55, color: "rgba(255,255,255,0.8)" },
  title: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
  sub: { fontSize: 12, color: "rgba(255,255,255,0.9)" },
  close: { position: "absolute", right: 8, top: 8, padding: 4 },
});
