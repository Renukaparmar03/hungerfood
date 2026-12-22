// Port of components/user/rescue/RescueDealsSection.jsx: Home row "Food on High Sale" (internally
// Food Rescue): discounted food from nearby orders cancelled after pickup, plus hub stock. Hidden
// when there is nothing to buy. The web heading is red→orange gradient text; React Native has no
// text gradient without MaskedView, so it uses the gradient's start color.
import { LinearGradient } from "expo-linear-gradient";
import { fs, s } from "../../theme/scale";
import { router } from "expo-router";
import { ChevronRight, Clock, Flame, Store, Zap } from "lucide-react-native";
import { useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { RESCUE_DEALS_PATH, rescueCountdown, useRescueDeals } from "../../hooks/useRescueDeals";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { FOOD_IMAGES } from "../restaurant-cards";
import AppImage from "../ui/AppImage";
import { ScalePressable } from "../ui/primitives";
import Text from "../ui/Text";
import { FadeInUp, Shine, useLoop } from "./anim";

const SALE = ["#e7000b", "#ff6900"];

function itemsTitle(items = []) {
  if (!items.length) return "Today's special";
  const first = `${items[0].quantity > 1 ? `${items[0].quantity}× ` : ""}${items[0].name}`;
  return items.length > 1 ? `${first} + ${items.length - 1} more` : first;
}

function secondsLeft(until, now) {
  if (!until) return Infinity;
  return Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
}

export function useWobble() {
  const v = useLoop(1200, { pingPong: true });
  return {
    transform: [
      { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ["-8deg", "8deg"] }) },
      { scale: v.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.15, 1] }) },
    ],
  };
}

function ShinyGradient({ style, children }) {
  const [width, setWidth] = useState(0);
  return (
    <LinearGradient
      colors={SALE}
      start={{ x: 0, y: 0.5 }}
      end={{ x: 1, y: 0.5 }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.shinyBase, style]}
    >
      <Shine width={width} duration={2800 * 0.45} repeatDelay={2800 * 0.55} alpha={0.55} skew={-20} />
      {children}
    </LinearGradient>
  );
}

function UrgentPulse({ urgent, style, children }) {
  const v = useLoop(900, { pingPong: true });
  const scale = urgent ? v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) : 1;
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

function SaleCard({ deal, now, index, onGrab }) {
  const { isDark } = useTheme();
  const fallback = FOOD_IMAGES[index % FOOD_IMAGES.length];
  const image = deal.items?.find((i) => i.image)?.image || fallback;
  const isHub = deal.source === "hub";
  // Every deal has a countdown; sale-round deals restart it when it runs out (the hook rolls it)
  const timer = rescueCountdown(deal.offerEndsAt, now);
  const urgent = Boolean(timer) && secondsLeft(deal.offerEndsAt, now) <= 60;
  const veg = (deal.items || []).every((i) => i.isVeg !== false);

  return (
    <FadeInUp delay={100 + index * 80} style={styles.cardOuter}>
      <ScalePressable
        scaleTo={0.97}
        onPress={() => onGrab(deal)}
        style={[
          styles.card,
          { backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderColor: isDark ? "rgba(126,42,12,0.4)" : "#ffedd4" },
        ]}
      >
        <View style={[styles.media, { backgroundColor: isDark ? tw.gray800 : tw.gray100 }]}>
          <AppImage src={image} width={200} style={StyleSheet.absoluteFill} fallbackSrc={fallback} />
          <LinearGradient
            pointerEvents="none"
            colors={["rgba(0,0,0,0)", "rgba(0,0,0,0)", "rgba(0,0,0,0.4)"]}
            style={StyleSheet.absoluteFill}
          />
          {deal.discountPercent ? (
            <ShinyGradient style={styles.discount}>
              <Text style={styles.discountText}>{deal.discountPercent}% OFF</Text>
            </ShinyGradient>
          ) : null}
          {timer ? (
            <UrgentPulse urgent={urgent} style={[styles.timer, { backgroundColor: urgent ? "#e7000b" : "rgba(0,0,0,0.75)" }]}>
              <Clock size={12} color="#ffffff" />
              <Text style={styles.timerText}>{timer}</Text>
            </UrgentPulse>
          ) : isHub ? (
            <View style={[styles.timer, styles.limited]}>
              <Text style={styles.timerText}>Limited stock</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.cardBody}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.vegDot,
                veg ? { borderColor: "#00a63e", backgroundColor: "#00c950" } : { borderColor: "#e7000b", backgroundColor: "#fb2c36" },
              ]}
            />
            <Text numberOfLines={1} style={[styles.itemsTitle, { color: isDark ? "#ffffff" : tw.gray900 }]}>
              {itemsTitle(deal.items)}
            </Text>
          </View>
          <View style={styles.storeRow}>
            <Store size={12} color={tw.gray500} />
            <Text numberOfLines={1} style={styles.storeText}>
              {deal.restaurantName || "Nearby restaurant"}
              {deal.distanceKm != null ? ` · ${deal.distanceKm} km` : ""}
            </Text>
          </View>
          <View style={styles.priceRow}>
            <View>
              <Text style={styles.priceLine}>
                <Text style={[styles.price, { color: isDark ? "#ffffff" : tw.gray900 }]}>₹{deal.price}</Text>
                {deal.originalPrice ? <Text style={styles.strike}> ₹{deal.originalPrice}</Text> : null}
              </Text>
              <Text style={styles.delivery}>+ ₹{deal.deliveryFee || 0} delivery</Text>
            </View>
            <ShinyGradient style={styles.grab}>
              <Zap size={12} color="#ffffff" fill="#ffffff" />
              <Text style={styles.grabText}>Grab</Text>
            </ShinyGradient>
          </View>
        </View>
      </ScalePressable>
    </FadeInUp>
  );
}

function LiveBadge() {
  const ping = useLoop(1000, { linear: true });
  return (
    <View style={styles.live}>
      <View style={styles.liveDotBox}>
        <Animated.View
          style={[
            styles.liveDot,
            StyleSheet.absoluteFill,
            {
              opacity: ping.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0] }),
              transform: [{ scale: ping.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }],
            },
          ]}
        />
        <View style={styles.liveDot} />
      </View>
      <Text style={styles.liveText}>LIVE</Text>
    </View>
  );
}

export default function RescueDealsSection({ active = true }) {
  const { colors, isDark } = useTheme();
  const { live, all, now } = useRescueDeals({ active });
  const wobble = useWobble();

  if (!all.length) return null;

  const openDeal = (deal) => router.push({ pathname: RESCUE_DEALS_PATH, params: { deal: String(deal.id) } });

  return (
    <FadeInUp style={styles.section}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <View style={styles.headingRow}>
            <Animated.View style={wobble}>
              <Flame size={20} color="#e7000b" fill="#ff6900" />
            </Animated.View>
            <Text style={styles.heading}>Food on High Sale</Text>
            {live.length ? <LiveBadge /> : null}
          </View>
          <Text style={[styles.subheading, { color: isDark ? tw.gray400 : tw.gray500 }]}>
            {"Freshly made, nearby, at a big discount. Grab it before it's gone!"}
          </Text>
        </View>
        <Pressable onPress={() => router.push(RESCUE_DEALS_PATH)} hitSlop={8} style={styles.seeAll}>
          <Text style={[styles.seeAllText, { color: colors.primary }]}>See all</Text>
          <ChevronRight size={14} color={colors.primary} />
        </Pressable>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {all.map((deal, i) => (
          <SaleCard key={deal.id} deal={deal} now={now} index={i} onGrab={openDeal} />
        ))}
      </ScrollView>
    </FadeInUp>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: 16, paddingBottom: 8 },
  header: { marginBottom: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 16 },
  headerText: { flex: 1, minWidth: 0 },
  headingRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  heading: { fontSize: 18, fontWeight: "900", letterSpacing: -0.45, color: SALE[0] },
  subheading: { fontSize: 12, fontWeight: "500" },
  live: {
    marginLeft: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    backgroundColor: "#fb2c36",
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  liveDotBox: { width: 6, height: 6 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#ffffff" },
  liveText: { fontSize: 9, fontWeight: "900", letterSpacing: 0.9, color: "#ffffff" },
  seeAll: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  seeAllText: { fontSize: 12, fontWeight: "600" },
  row: { gap: 10, paddingHorizontal: 16, paddingBottom: 8, paddingTop: 4 },
  cardOuter: { width: s(168) },
  card: {
    overflow: "hidden",
    borderRadius: 16,
    borderWidth: 1,
    boxShadow: "0px 1px 3px rgba(0,0,0,0.1), 0px 1px 2px -1px rgba(0,0,0,0.1)",
  },
  media: { height: s(92), overflow: "hidden" },
  shinyBase: { overflow: "hidden" },
  discount: { position: "absolute", left: 8, top: 8, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  discountText: { fontSize: 10, fontWeight: "900", color: "#ffffff" },
  timer: {
    position: "absolute",
    right: 8,
    top: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  limited: { backgroundColor: "#4f39f6" },
  timerText: { fontSize: 10, fontWeight: "700", color: "#ffffff", fontVariant: ["tabular-nums"] },
  cardBody: { padding: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  vegDot: { width: 10, height: 10, borderRadius: 2, borderWidth: 1 },
  itemsTitle: { flex: 1, fontSize: fs(13), fontWeight: "700" },
  storeRow: { marginTop: 2, flexDirection: "row", alignItems: "center", gap: 4 },
  storeText: { flex: 1, fontSize: 11, color: tw.gray500 },
  priceRow: { marginTop: 8, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 8 },
  priceLine: { fontSize: 12 },
  price: { fontSize: fs(14), fontWeight: "900" },
  strike: { fontSize: 12, color: tw.gray400, textDecorationLine: "line-through" },
  delivery: { fontSize: 10, color: tw.gray500 },
  grab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    boxShadow: "0px 4px 6px -1px rgba(255,105,0,0.3)",
  },
  grabText: { fontSize: 12, fontWeight: "700", color: "#ffffff" },
});
