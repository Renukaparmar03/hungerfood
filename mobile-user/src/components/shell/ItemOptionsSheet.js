// Port of components/user/ItemOptionsSheet.jsx: bottom sheet shown when ADD is tapped on a dish that
// has sizes/options and/or toppings. onConfirm(variant, toppings).
import { Check, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { getAvailableFoodToppings, getToppingsTotal, hasFoodToppings, resolveSelectedToppings } from "../../lib/foodToppings";
import { getAdminPercentOff } from "../../screens/restaurant/lib";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { FOOD_IMAGES } from "../restaurant-cards/RestaurantImageCarousel";
import AppImage from "../ui/AppImage";
import { ScalePressable } from "../ui/primitives";
import { BottomSheet } from "../ui/Sheet";
import Text from "../ui/Text";
import AdminOffBadge from "./AdminOffBadge";

/** True when the dish needs a choice (size/option and/or toppings) before it can go in the cart. */
export const itemNeedsOptions = (item) =>
  (Array.isArray(item?.variants) && item.variants.length > 0) || hasFoodToppings(item);

const sellingPrice = (variant) => Number(variant?.finalPrice ?? variant?.price) || 0;

function SheetBody({ item, restaurantName, onConfirm, onClose }) {
  const { colors, isDark } = useTheme();
  const variants = Array.isArray(item.variants) ? item.variants : [];
  const toppings = getAvailableFoodToppings(item);
  const [variantId, setVariantId] = useState(variants[0]?.id || "");
  const [toppingIds, setToppingIds] = useState([]);

  const variant = variants.find((v) => String(v.id) === String(variantId)) || variants[0] || null;
  const chosenToppings = resolveSelectedToppings(item, toppingIds);
  const basePrice = variant ? sellingPrice(variant) : Number(item.finalPrice ?? item.price) || 0;
  const total = basePrice + getToppingsTotal(chosenToppings);

  const toggleTopping = (id) => {
    const key = String(id);
    setToppingIds((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  };

  const strong = isDark ? tw.gray100 : tw.gray900;
  const muted = isDark ? tw.gray400 : tw.gray500;
  const divider = isDark ? "#27272a" : tw.gray100;
  const ring = isDark ? "#52525b" : tw.gray300;

  return (
    <View style={styles.body}>
      <View style={styles.handleRow}>
        <View style={[styles.handle, { backgroundColor: isDark ? "#3f3f46" : tw.gray300 }]} />
      </View>

      <View style={[styles.header, { borderBottomColor: divider }]}>
        <AppImage
          src={item.image || FOOD_IMAGES[0]}
          width={56}
          fallbackSrc={FOOD_IMAGES[0]}
          style={[styles.thumb, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}
        />
        <View style={styles.headerText}>
          <Text numberOfLines={2} style={[styles.title, { color: isDark ? "#ffffff" : tw.gray900 }]}>
            {item.name}
          </Text>
          <Text numberOfLines={1} style={[styles.subtitle, { color: muted }]}>
            {restaurantName ? `${restaurantName} · ` : ""}Customise your order
          </Text>
        </View>
        <Pressable onPress={onClose} accessibilityLabel="Close" hitSlop={6} style={styles.close}>
          <X size={20} color={muted} />
        </Pressable>
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {variants.length > 0 ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: muted }]}>CHOOSE AN OPTION</Text>
            {variants.map((option, i) => {
              const selected = String(option.id) === String(variant?.id);
              const price = sellingPrice(option);
              const adminOff = getAdminPercentOff(option.adminPrice, price);
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setVariantId(option.id)}
                  accessibilityState={{ selected }}
                  style={[styles.optionRow, i > 0 && { borderTopWidth: 1, borderTopColor: divider }]}
                >
                  <View style={styles.optionLeft}>
                    <View style={[styles.radio, { borderColor: selected ? colors.primary : ring }]}>
                      {selected ? <View style={[styles.radioDot, { backgroundColor: colors.primary }]} /> : null}
                    </View>
                    <View style={styles.optionText}>
                      <Text style={[styles.optionName, { color: strong }]}>{option.name}</Text>
                      <AdminOffBadge percent={adminOff} style={styles.badge} />
                    </View>
                  </View>
                  <View style={styles.priceRow}>
                    {adminOff > 0 ? <Text style={styles.strike}>₹{Math.round(option.adminPrice)}</Text> : null}
                    <Text style={[styles.optionPrice, { color: isDark ? tw.gray200 : tw.gray800 }]}>
                      ₹{Math.round(price)}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {toppings.length > 0 ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: muted }]}>ADD TOPPINGS</Text>
            {toppings.map((topping, i) => {
              const selected = toppingIds.includes(String(topping.id));
              return (
                <Pressable
                  key={topping.id}
                  onPress={() => toggleTopping(topping.id)}
                  accessibilityState={{ checked: selected }}
                  style={[styles.optionRow, i > 0 && { borderTopWidth: 1, borderTopColor: divider }]}
                >
                  <View style={styles.optionLeft}>
                    <View
                      style={[
                        styles.checkbox,
                        selected ? { borderColor: colors.primary, backgroundColor: colors.primary } : { borderColor: ring },
                      ]}
                    >
                      {selected ? <Check size={14} color="#ffffff" strokeWidth={3} /> : null}
                    </View>
                    <Text numberOfLines={1} style={[styles.toppingName, { color: strong }]}>
                      {topping.name}
                    </Text>
                  </View>
                  <Text style={[styles.toppingPrice, { color: isDark ? tw.gray300 : tw.gray700 }]}>
                    {topping.price > 0 ? `+ ₹${Math.round(topping.price)}` : "Free"}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: divider }]}>
        <ScalePressable
          scaleTo={0.98}
          onPress={() => onConfirm(variant, chosenToppings)}
          style={[styles.cta, { backgroundColor: colors.primary }]}
        >
          <Text style={styles.ctaText}>Add to cart</Text>
          <Text style={styles.ctaText}>₹{Math.round(total)}</Text>
        </ScalePressable>
      </View>
    </View>
  );
}

export default function ItemOptionsSheet({ item, restaurantName, onConfirm, onClose }) {
  const { isDark } = useTheme();
  // Keep the last item on screen while the sheet animates closed.
  const [shown, setShown] = useState(item);
  if (item && item !== shown) setShown(item);
  return (
    <BottomSheet
      visible={Boolean(item)}
      onClose={onClose}
      maxHeight="85%"
      style={[styles.sheet, { backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderColor: isDark ? "#27272a" : tw.gray100 }]}
    >
      {shown ? (
        <SheetBody key={shown.id} item={shown} restaurantName={restaurantName} onConfirm={onConfirm} onClose={onClose} />
      ) : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, overflow: "hidden" },
  body: { flexShrink: 1 },
  handleRow: { alignItems: "center", paddingTop: 12, paddingBottom: 4 },
  handle: { height: 6, width: 48, borderRadius: 999 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    paddingTop: 6,
    borderBottomWidth: 1,
  },
  thumb: { height: 56, width: 56, borderRadius: 12, overflow: "hidden" },
  headerText: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, fontWeight: "700", lineHeight: 22 },
  subtitle: { fontSize: 13 },
  close: { height: 36, width: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  scroll: { flexShrink: 1 },
  scrollContent: { paddingBottom: 4 },
  section: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  sectionTitle: { fontSize: 12, fontWeight: "700", letterSpacing: 0.3, marginBottom: 4 },
  optionRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingVertical: 12 },
  optionLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 },
  radio: { height: 20, width: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { height: 10, width: 10, borderRadius: 5 },
  optionText: { flexShrink: 1, minWidth: 0 },
  optionName: { fontSize: 15, fontWeight: "600" },
  badge: { marginTop: 2 },
  priceRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  optionPrice: { fontSize: 14, fontWeight: "600" },
  strike: { fontSize: 14, color: tw.gray400, textDecorationLine: "line-through" },
  checkbox: { height: 20, width: 20, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  toppingName: { flexShrink: 1, fontSize: 15, fontWeight: "500" },
  toppingPrice: { fontSize: 14, fontWeight: "500" },
  footer: { padding: 16, borderTopWidth: 1 },
  cta: {
    height: 48,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    boxShadow: "0px 4px 6px -1px rgba(0,0,0,0.1), 0px 2px 4px -2px rgba(0,0,0,0.1)",
  },
  ctaText: { color: "#ffffff", fontWeight: "700", fontSize: 16 },
});
