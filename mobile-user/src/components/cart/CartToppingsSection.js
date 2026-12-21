// Cart.jsx "Toppings" card: after the cart items, one block per item, one line per topping. Items
// added from outside the restaurant page can still get (or change) toppings here.
import { Check, Sparkles } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { getAvailableFoodToppings, hasFoodToppings } from "../../lib/foodToppings";
import { RUPEE } from "../../screens/cart/cartUtils";
import { tw } from "../../theme/tokens";
import { Text } from "../ui";
import { useCartPalette } from "./palette";

export default function CartToppingsSection({ cart, menuItems, onChangeToppings }) {
  const p = useCartPalette();
  const blocks = (Array.isArray(cart) ? cart : [])
    .map((item) => {
      const menuItem = (menuItems || []).find((m) => String(m.id || m._id) === String(item.itemId || item.id));
      const offered = menuItem && hasFoodToppings(menuItem) ? getAvailableFoodToppings(menuItem) : [];
      const chosen = Array.isArray(item.toppings) ? item.toppings : [];
      return { item, offered, chosen };
    })
    .filter((b) => b.offered.length > 0 || b.chosen.length > 0);

  if (blocks.length === 0) return null;

  return (
    <View style={[styles.card, { backgroundColor: p.card, borderColor: p.isDark ? tw.gray800 : tw.slate100 }]}>
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: p.primary + "1A" }]}>
          <Sparkles size={16} color={p.primary} />
        </View>
        <Text style={[styles.title, { color: p.t900 }]}>Toppings</Text>
      </View>

      <View style={{ gap: 16 }}>
        {blocks.map(({ item, offered, chosen }) => {
          const selectedIds = new Set(chosen.map((t) => String(t?.id)));
          const rows = offered.length > 0 ? offered : chosen;
          const canEdit = offered.length > 0;
          return (
            <View
              key={item.id}
              style={[
                styles.block,
                {
                  borderColor: p.isDark ? tw.gray800 : tw.gray100,
                  backgroundColor: p.isDark ? "rgba(255,255,255,0.05)" : "rgba(249,250,251,0.7)",
                },
              ]}
            >
              <View style={styles.blockHead}>
                <Text numberOfLines={1} style={[styles.blockTitle, { color: p.isDark ? tw.gray100 : tw.gray800 }]}>
                  Toppings for {item.name}
                  {item.variantName ? <Text style={[styles.variant, { color: tw.gray500 }]}> ({item.variantName})</Text> : null}
                </Text>
                {Number(item.toppingsTotal) > 0 ? (
                  <Text style={[styles.perItem, { color: p.primary }]}>
                    +{RUPEE}
                    {Math.round(Number(item.toppingsTotal))} / item
                  </Text>
                ) : null}
              </View>
              {rows.map((topping, i) => {
                const isSelected = selectedIds.has(String(topping.id));
                return (
                  <Pressable
                    key={topping.id}
                    disabled={!canEdit}
                    onPress={() => {
                      const next = isSelected
                        ? chosen.filter((t) => String(t?.id) !== String(topping.id))
                        : [...chosen, topping];
                      onChangeToppings(item.id, next);
                    }}
                    style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: p.isDark ? tw.gray800 : "rgba(229,231,235,0.7)" }]}
                  >
                    <View style={styles.rowLeft}>
                      <View
                        style={[
                          styles.box,
                          isSelected
                            ? { backgroundColor: p.primary, borderColor: p.primary }
                            : { borderColor: p.isDark ? tw.gray600 : tw.gray300 },
                        ]}
                      >
                        {isSelected ? <Check size={12} color="#ffffff" strokeWidth={3} /> : null}
                      </View>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.toppingName,
                          isSelected
                            ? { fontWeight: "600", color: p.isDark ? "#ffffff" : tw.gray900 }
                            : { color: p.isDark ? tw.gray300 : tw.gray700 },
                        ]}
                      >
                        {topping.name}
                      </Text>
                    </View>
                    <Text style={[styles.price, { color: p.isDark ? tw.gray200 : tw.gray700 }]}>
                      {Number(topping.price) > 0 ? `+${RUPEE}${Math.round(Number(topping.price))}` : "Free"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 16,
    boxShadow: "0px 1px 3px rgba(0,0,0,0.1), 0px 1px 2px -1px rgba(0,0,0,0.1)",
  },
  header: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 },
  headerIcon: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 14, fontWeight: "700" },
  block: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  blockHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 4 },
  blockTitle: { flex: 1, fontSize: 12, fontWeight: "700" },
  variant: { fontSize: 12, fontWeight: "500" },
  perItem: { fontSize: 11, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingVertical: 8 },
  rowLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 },
  box: { width: 16, height: 16, borderRadius: 4, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  toppingName: { flexShrink: 1, fontSize: 12 },
  price: { fontSize: 12, fontWeight: "600" },
});
