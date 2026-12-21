// Port of components/user/takeaway/TakeawayCartBar.jsx: floating Take Away cart bar matching
// StickyCartCard (dish photos, restaurant + "Menu ›", "N items | ₹total / Checkout", clear cart).
import { router } from "expo-router";
import { ChevronRight, Trash2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Alert, Animated, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { takeawayCartActions, useTakeawayCart } from "../../lib/takeawayCart";
import { useTheme } from "../../theme/ThemeContext";
import { FOOD_IMAGES } from "../restaurant-cards/RestaurantImageCarousel";
import AppImage from "../ui/AppImage";
import { ScalePressable } from "../ui/primitives";
import Text from "../ui/Text";
import { toast } from "../ui/Toast";

const MAX_THUMBS = 2;

/** Render as the last child of the screen root. hasBottomNav: the screen is a tab with the bottom bar. */
export default function TakeawayCartBar({ hasBottomNav = false, onMenuClick }) {
  const cart = useTakeawayCart();
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [slide] = useState(() => new Animated.Value(0));
  const itemCount = cart.itemCount || 0;
  const visible = itemCount > 0;

  useEffect(() => {
    Animated.spring(slide, { toValue: visible ? 1 : 0, stiffness: 320, damping: 28, mass: 1, useNativeDriver: true }).start();
  }, [visible, slide]);

  if (!visible) return null;

  const items = Array.isArray(cart.items) ? cart.items : [];
  const restaurantName = cart.restaurant?.name || "Restaurant";
  const restaurantId = cart.restaurant?.id;
  const totalPrice = Number(cart.subtotal) || 0;

  // One photo per dish (newest first), matching StickyCartCard
  const dishes = [];
  const seen = new Set();
  for (const item of [...items].reverse()) {
    const key = String(item?.itemId || item?.lineId || item?.name || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    dishes.push(item);
  }
  const thumbs = dishes.slice(0, MAX_THUMBS);
  const extra = dishes.length - thumbs.length;

  const handleClear = () => {
    Alert.alert("Clear cart", `Remove all items from ${restaurantName} from your take away cart?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          takeawayCartActions.clear();
          toast.success("Take away cart cleared");
        },
      },
    ]);
  };

  // Web: bottom 94px + safe area above the floating nav, else 24px. The tab bar already takes its
  // own height in the layout, so a tab screen needs only the gap above it.
  const bottom = hasBottomNav ? 16 : Math.max(insets.bottom, 24);
  const ring = isDark ? "#1a1a1a" : "#ffffff";
  const tint = `${colors.primary}1A`;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        { bottom, opacity: slide, transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] },
      ]}
    >
      <View style={[styles.card, { backgroundColor: ring, borderColor: isDark ? "#27272a" : "#f3f4f6" }]}>
        <View style={styles.thumbs}>
          {thumbs.map((item, i) => (
            <View
              key={String(item.itemId || item.lineId || i)}
              style={[styles.thumb, { borderColor: ring, zIndex: MAX_THUMBS - i + 1 }, i > 0 && { marginLeft: -16 }]}
            >
              <AppImage
                src={item.image || FOOD_IMAGES[i % FOOD_IMAGES.length]}
                width={48}
                style={StyleSheet.absoluteFill}
                fallbackSrc={FOOD_IMAGES[0]}
              />
            </View>
          ))}
          {extra > 0 ? (
            <View style={[styles.thumb, styles.center, { borderColor: ring, marginLeft: -16, zIndex: 0, backgroundColor: tint }]}>
              <Text style={[styles.extra, { color: colors.primary }]}>+{extra}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.middle}>
          <Text numberOfLines={1} style={[styles.name, { color: isDark ? "#ffffff" : "#101828" }]}>
            {restaurantName}
          </Text>
          <Pressable
            onPress={onMenuClick || (() => restaurantId && router.push(`/takeaway/${restaurantId}`))}
            style={[styles.menu, { backgroundColor: tint }]}
          >
            <Text style={[styles.menuText, { color: colors.primary }]}>Menu</Text>
            <ChevronRight size={14} color={colors.primary} strokeWidth={2.5} />
          </Pressable>
        </View>

        <ScalePressable
          scaleTo={0.97}
          onPress={() => router.push("/takeaway/checkout")}
          style={[styles.checkout, { backgroundColor: colors.primary }]}
        >
          <Text numberOfLines={1} style={styles.checkoutSub}>
            {itemCount} {itemCount === 1 ? "item" : "items"} | ₹{Math.round(totalPrice)}
          </Text>
          <Text style={styles.checkoutTitle}>Checkout</Text>
        </ScalePressable>

        <ScalePressable
          scaleTo={0.95}
          onPress={handleClear}
          accessibilityLabel="Clear take away cart"
          style={[styles.clear, { backgroundColor: isDark ? "rgba(251,44,54,0.15)" : "#fef2f2" }]}
        >
          <Trash2 size={18} color="#fb2c36" />
        </ScalePressable>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, zIndex: 40, paddingHorizontal: 12, alignItems: "center" },
  card: {
    width: "100%",
    maxWidth: 576,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 22,
    borderWidth: 1,
    padding: 10,
    boxShadow: "0px 8px 30px rgba(0,0,0,0.16)",
  },
  thumbs: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  thumb: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, overflow: "hidden", backgroundColor: "#f3f4f6" },
  center: { alignItems: "center", justifyContent: "center" },
  extra: { fontSize: 12, fontWeight: "700" },
  middle: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: "700", lineHeight: 19 },
  menu: {
    marginTop: 4,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: 8,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 2,
  },
  menuText: { fontSize: 12, fontWeight: "600" },
  checkout: { flexShrink: 0, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 6, alignItems: "center" },
  checkoutSub: { fontSize: 10, fontWeight: "500", color: "#ffffff", lineHeight: 13, opacity: 0.95 },
  checkoutTitle: { fontSize: 15, fontWeight: "800", color: "#ffffff", lineHeight: 19 },
  clear: { flexShrink: 0, width: 44, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
});
