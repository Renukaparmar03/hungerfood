// "Frequently ordered together": pairs of dishes customers order in one go. The backend sends only
// item ids and counts; names, images and prices come from the menu already on screen.
import { ChevronRight, Minus, Plus } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { getFrequentlyOrdered } from "../../api";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { calculateBestDiscount, getDefaultFoodVariant, getFoodVariants, RUPEE } from "../../screens/restaurant/lib";
import { hasFoodToppings } from "../../lib/foodToppings";
import { BottomSheet, Text } from "../ui";
import { DishImage, VegIcon } from "./DishCard";

// What one unit costs when added with its default variant (same maths as the cart).
const unitPrice = (restaurant, item) => {
  const price = Number(getDefaultFoodVariant(item)?.price ?? item.price) || 0;
  return Math.max(0, Math.round(price - calculateBestDiscount(restaurant, item, price).discountAmount));
};

const countLabel = (count) => (count >= 10 ? Math.floor(count / 10) * 10 : count);
const needsPicker = (item) => hasFoodToppings(item) || getFoodVariants(item).length > 1;

export default function FrequentlyOrdered({
  restaurantId,
  restaurant,
  menuSections,
  isAllowed,
  disabled,
  getQuantity,
  getTotalQuantity,
  onSetQuantity,
  onPickOptions,
}) {
  const { colors, isDark } = useTheme();
  const [loaded, setLoaded] = useState({ id: null, combos: [] });
  const [openKey, setOpenKey] = useState(null);

  useEffect(() => {
    if (!restaurantId) return undefined;
    let cancelled = false;
    getFrequentlyOrdered(restaurantId)
      .then((res) => {
        if (!cancelled) setLoaded({ id: restaurantId, combos: res?.data?.combos || [] });
      })
      .catch(() => {}); // Optional section: the menu works without it.
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const itemsById = useMemo(() => {
    const map = new Map();
    (menuSections || []).forEach((section) => {
      [...(section.items || []), ...(section.subsections || []).flatMap((sub) => sub.items || [])].forEach((item) =>
        map.set(String(item.id), item),
      );
    });
    return map;
  }, [menuSections]);

  if (loaded.id !== restaurantId) return null;
  const combos = loaded.combos
    .map((combo) => ({
      key: combo.itemIds.join("+"),
      customerCount: combo.customerCount,
      items: combo.itemIds.map((id) => itemsById.get(String(id))).filter((i) => i && i.isAvailable !== false),
    }))
    .filter((combo) => combo.items.length === 2 && combo.items.every(isAllowed));
  if (combos.length === 0) return null;

  const open = combos.find((combo) => combo.key === openKey) || null;
  const strong = isDark ? "#ffffff" : tw.gray900;
  const cardBg = isDark ? "#1a1a1a" : "#ffffff";
  const border = isDark ? tw.gray800 : tw.gray200;

  return (
    <View style={{ paddingTop: 20, gap: 12 }}>
      <Text style={{ paddingHorizontal: 16, fontSize: 18, fontWeight: "700", color: strong }}>Frequently ordered together</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 16 }}>
        {combos.map((combo) => (
          <Pressable key={combo.key} onPress={() => setOpenKey(combo.key)} style={[styles.card, { backgroundColor: cardBg, borderColor: border }]}>
            <View style={{ flexDirection: "row", gap: 2 }}>
              {combo.items.map((item) => (
                <DishImage key={item.id} src={item.image} width={200} style={styles.cardImage} />
              ))}
              <View pointerEvents="none" style={styles.plusWrap}>
                <View style={[styles.plus, { backgroundColor: cardBg }]}>
                  <Plus size={14} color={strong} />
                </View>
              </View>
            </View>
            <View style={{ padding: 10, gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <VegIcon isVeg={combo.items.every((i) => i.foodType === "Veg")} size={14} />
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 11, fontWeight: "600", color: isDark ? tw.gray300 : tw.gray700 }}>
                  Ordered by {countLabel(combo.customerCount)}+ customers
                </Text>
              </View>
              <Text numberOfLines={2} style={{ fontSize: 14, minHeight: 40, color: strong }}>
                {combo.items[0].name} + {combo.items[1].name}
              </Text>
              <View style={styles.cardFooter}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: strong }}>
                  {RUPEE}
                  {combo.items.reduce((sum, item) => sum + unitPrice(restaurant, item), 0)}
                </Text>
                <View style={[styles.seeBtn, { borderColor: colors.primary }]}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: colors.primary }}>See items</Text>
                  <ChevronRight size={14} color={colors.primary} />
                </View>
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>

      <BottomSheet visible={!!open} onClose={() => setOpenKey(null)} maxHeight="70%" style={{ backgroundColor: cardBg }}>
        <View style={{ padding: 16, gap: 16 }}>
          <Text style={{ fontSize: 18, fontWeight: "700", color: strong }}>Frequently ordered together</Text>
          {(open?.items || []).map((item) => {
            const picker = needsPicker(item);
            const quantity = picker ? getTotalQuantity(item) : getQuantity(item, getDefaultFoodVariant(item)?.id);
            const add = (next, event) => {
              if (disabled) return;
              onSetQuantity(item, next, event);
            };
            return (
              <View key={item.id} style={styles.row}>
                <DishImage src={item.image} width={120} style={styles.rowImage} />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <VegIcon isVeg={item.foodType === "Veg"} size={14} />
                  <Text numberOfLines={2} style={{ fontSize: 14, fontWeight: "600", color: strong }}>
                    {item.name}
                  </Text>
                  <Text style={{ fontSize: 14, color: strong }}>
                    {RUPEE}
                    {unitPrice(restaurant, item)}
                  </Text>
                </View>
                {!picker && quantity > 0 ? (
                  <View style={[styles.addBtn, { borderColor: colors.primary, justifyContent: "space-between" }]}>
                    <Pressable hitSlop={8} onPress={(e) => add(quantity - 1, e)}>
                      <Minus size={16} color={colors.primary} />
                    </Pressable>
                    <Text style={{ fontWeight: "700", color: colors.primary }}>{quantity}</Text>
                    <Pressable hitSlop={8} onPress={(e) => add(quantity + 1, e)}>
                      <Plus size={16} color={colors.primary} />
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    disabled={disabled}
                    onPress={(e) => {
                      if (!picker) return add(1, e);
                      setOpenKey(null);
                      return onPickOptions(item);
                    }}
                    style={[styles.addBtn, { borderColor: disabled ? tw.gray400 : colors.primary }]}
                  >
                    <Text style={{ fontWeight: "700", color: disabled ? tw.gray400 : colors.primary }}>
                      {picker && quantity > 0 ? `ADD (${quantity})` : "ADD"}
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          })}
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { width: 240, borderRadius: 16, borderWidth: 1, overflow: "hidden" },
  cardImage: { width: 118, height: 100 },
  plusWrap: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center" },
  plus: { height: 26, width: 26, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  seeBtn: { flexDirection: "row", alignItems: "center", gap: 2, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowImage: { width: 72, height: 72, borderRadius: 12 },
  addBtn: { width: 88, height: 36, flexDirection: "row", alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 10, paddingHorizontal: 10 },
});
