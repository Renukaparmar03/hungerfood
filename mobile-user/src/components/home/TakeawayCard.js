// Port of components/user/home/TakeawayCard.jsx: Take Away (self pickup) promo card on Home.
// Plum in light mode, orange in dark mode (hard-coded on web, not the admin theme colors).
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { ArrowRight, ShoppingBag, Zap } from "lucide-react-native";
import { useState } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { ScalePressable } from "../ui/primitives";
import Text from "../ui/Text";
import { FadeInUp, Shine, useLoop } from "./anim";

const LIGHT = {
  card: ["#fdf2f7", "#ffffff", "#f6e8f0"],
  border: "rgba(126,56,102,0.18)",
  shadow: "0px 10px 28px -12px rgba(126,56,102,0.28)",
  orbA: "rgba(126,56,102,0.12)",
  orbB: "rgba(164,80,138,0.10)",
  halo: "rgba(126,56,102,0.35)",
  badge: ["#7e3866", "#6e2f59", "#55254b"],
  badgeRing: "rgba(255,255,255,0.8)",
  chipBg: "rgba(126,56,102,0.10)",
  chipText: "#7e3866",
  feeBg: "#ecfdf5",
  feeBorder: "rgba(167,243,208,0.9)",
  feeText: "#047857",
  title: "#2a0e29",
  sub: "#5c3d59",
  cta: ["#7e3866", "#55254b"],
  ctaShadow: "0px 6px 16px -4px rgba(126,56,102,0.5)",
  cardShine: 0.45,
};

const DARK = {
  card: ["#21130b", "#171412", "#1d1108"],
  border: "rgba(247,98,8,0.30)",
  shadow: "0px 12px 32px -12px rgba(247,98,8,0.28)",
  orbA: "rgba(247,98,8,0.20)",
  orbB: "rgba(251,146,60,0.14)",
  halo: "rgba(247,98,8,0.40)",
  badge: ["#F76208", "#f97316", "#ea580c"],
  badgeRing: "rgba(247,98,8,0.25)",
  chipBg: "rgba(247,98,8,0.18)",
  chipText: "#fb923c",
  feeBg: "rgba(16,185,129,0.15)",
  feeBorder: "rgba(16,185,129,0.30)",
  feeText: "#34d399",
  title: "#ffffff",
  sub: "rgba(209,213,220,0.85)",
  cta: ["#F76208", "#ea580c"],
  ctaShadow: "0px 6px 18px -4px rgba(247,98,8,0.55)",
  cardShine: 0.14,
};

export default function TakeawayCard({ style }) {
  const { isDark } = useTheme();
  const c = isDark ? DARK : LIGHT;
  const [cardWidth, setCardWidth] = useState(0);
  const [ctaWidth, setCtaWidth] = useState(0);
  const halo = useLoop(2600, { pingPong: true });
  const bob = useLoop(3000, { pingPong: true });
  const nudge = useLoop(1400, { pingPong: true });

  return (
    <FadeInUp style={[styles.outer, style]}>
      <ScalePressable scaleTo={0.975} onPress={() => router.push("/takeaway")}>
        <LinearGradient
          colors={c.card}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          onLayout={(e) => setCardWidth(e.nativeEvent.layout.width)}
          style={[styles.card, { borderColor: c.border, boxShadow: c.shadow }]}
        >
          <View pointerEvents="none" style={[styles.orb, styles.orbTop, { backgroundColor: c.orbA }]} />
          <View pointerEvents="none" style={[styles.orb, styles.orbBottom, { backgroundColor: c.orbB }]} />
          <Shine width={cardWidth} duration={4200 * 0.42} repeatDelay={4200 * 0.58} alpha={c.cardShine} skew={-25} />

          <View style={styles.badgeBox}>
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                styles.halo,
                {
                  backgroundColor: c.halo,
                  opacity: halo.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] }),
                  transform: [{ scale: halo.interpolate({ inputRange: [0, 1], outputRange: [1, 1.24] }) }],
                },
              ]}
            />
            <Animated.View
              style={[
                styles.badgeWrap,
                { borderColor: c.badgeRing, transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }] },
              ]}
            >
              <LinearGradient colors={c.badge} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.badge}>
                <ShoppingBag size={24} color="#ffffff" strokeWidth={2.2} />
              </LinearGradient>
            </Animated.View>
          </View>

          <View style={styles.body}>
            <View style={styles.chips}>
              <View style={[styles.chip, { backgroundColor: c.chipBg }]}>
                <Text style={[styles.chipText, { color: c.chipText }]}>SELF PICKUP</Text>
              </View>
              <View style={[styles.chip, styles.feeChip, { backgroundColor: c.feeBg, borderColor: c.feeBorder }]}>
                <Zap size={10} color={c.feeText} fill={c.feeText} />
                <Text style={[styles.chipText, { color: c.feeText }]}>NO FEE</Text>
              </View>
            </View>
            <Text numberOfLines={1} style={[styles.title, { color: c.title }]}>
              Take Away
            </Text>
            <Text numberOfLines={1} style={[styles.sub, { color: c.sub }]}>
              Order ahead & pick up fresh from the counter
            </Text>
          </View>

          <LinearGradient
            colors={c.cta}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            onLayout={(e) => setCtaWidth(e.nativeEvent.layout.width)}
            style={[styles.cta, { boxShadow: c.ctaShadow }]}
          >
            <Shine width={ctaWidth} duration={3200 * 0.48} repeatDelay={3200 * 0.52} alpha={0.4} skew={-20} />
            <Text style={styles.ctaText}>Order</Text>
            <Animated.View style={{ transform: [{ translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [0, 3] }) }] }}>
              <ArrowRight size={14} color="#ffffff" strokeWidth={2.8} />
            </Animated.View>
          </LinearGradient>
        </LinearGradient>
      </ScalePressable>
    </FadeInUp>
  );
}

const styles = StyleSheet.create({
  outer: { marginHorizontal: 16, marginVertical: 12 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    overflow: "hidden",
    borderRadius: 22,
    borderWidth: 1,
    padding: 14,
  },
  orb: { position: "absolute", borderRadius: 999 },
  orbTop: { right: -40, top: -40, width: 128, height: 128 },
  orbBottom: { bottom: -48, left: 32, width: 112, height: 112 },
  badgeBox: { width: 48, height: 48, alignItems: "center", justifyContent: "center", zIndex: 1 },
  halo: { borderRadius: 16 },
  badgeWrap: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 2,
    overflow: "hidden",
    boxShadow: "0px 8px 18px -6px rgba(126,56,102,0.55)",
  },
  badge: { flex: 1, alignItems: "center", justifyContent: "center" },
  body: { flex: 1, minWidth: 0, zIndex: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  chip: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  feeChip: { flexDirection: "row", alignItems: "center", gap: 2, borderWidth: 1, paddingHorizontal: 6 },
  chipText: { fontSize: 9, fontWeight: "800", letterSpacing: 0.7 },
  title: { marginTop: 4, fontSize: 16, fontWeight: "900", lineHeight: 20, letterSpacing: -0.4 },
  sub: { marginTop: 2, fontSize: 11, fontWeight: "500" },
  cta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    overflow: "hidden",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    zIndex: 1,
  },
  ctaText: { color: "#ffffff", fontSize: 12, fontWeight: "800" },
});
