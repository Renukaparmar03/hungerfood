// Sticky bottom bar (Cart.jsx): "PAYING WITH x" on the left and the Place Order button on the right,
// on one line.
import { Banknote, ChevronRight, MapPin, Wallet, Zap } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScalePressable, Text } from "../ui";
import { radius, shadow, tw } from "../../theme/tokens";
import { RUPEE } from "../../screens/cart/cartUtils";
import { useCartPalette } from "./palette";

export default function PaymentBar({
  method,
  label,
  walletBalance,
  total,
  isPlacingOrder,
  hasSavedAddress,
  addressZoneError,
  onChange,
  onPlaceOrder,
}) {
  const p = useCartPalette();
  const insets = useSafeAreaInsets();
  const Icon = method === "wallet" ? Wallet : method === "razorpay" ? Zap : Banknote;
  const disabled = isPlacingOrder || (method === "wallet" && walletBalance < total);
  return (
    <View
      style={[
        styles.bar,
        { backgroundColor: p.card, borderColor: p.isDark ? tw.gray800 : tw.gray200, paddingBottom: 8 + insets.bottom },
      ]}
    >
      {addressZoneError ? (
        <View
          style={[
            styles.zoneError,
            p.isDark
              ? { backgroundColor: "rgba(127,29,29,0.2)", borderColor: "rgba(127,29,29,0.5)" }
              : { backgroundColor: tw.red50, borderColor: "#fecaca" },
          ]}
        >
          <MapPin size={14} color={p.isDark ? "#fca5a5" : "#b91c1c"} style={{ marginTop: 2 }} />
          <Text style={[styles.zoneErrorText, { color: p.isDark ? "#fca5a5" : "#b91c1c" }]}>{addressZoneError}</Text>
        </View>
      ) : null}
      <View style={styles.row}>
        <ScalePressable
          scaleTo={0.98}
          onPress={onChange}
          style={[
            styles.payRow,
            { backgroundColor: p.isDark ? "#222222" : tw.gray50, borderColor: p.isDark ? tw.gray800 : tw.gray100 },
          ]}
        >
          <View style={[styles.payLeft, { flex: 1, minWidth: 0 }]}>
            <View style={[styles.payIcon, { backgroundColor: p.isDark ? "#7e386620" : "#7e386610" }]}>
              <Icon size={16} color={p.primary} />
            </View>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Text style={[styles.payingWith, { color: p.t500 }]}>PAYING WITH</Text>
              <View style={styles.methodRow}>
                <Text numberOfLines={1} style={[styles.method, { flexShrink: 1, color: p.isDark ? tw.gray100 : tw.gray800 }]}>
                  {label}
                </Text>
                {method === "wallet" ? (
                  <View style={[styles.balPill, { backgroundColor: p.isDark ? "rgba(20,83,45,0.2)" : tw.green50 }]}>
                    <Text style={[styles.balText, { color: p.isDark ? "#05df72" : tw.green600 }]}>
                      {RUPEE}
                      {walletBalance.toFixed(0)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
          {/* Phone width: the web hides the CHANGE label below sm, leaving the chevron. */}
          <View style={[styles.change, { backgroundColor: p.plumTint }]}>
            <ChevronRight size={12} color={p.primary} />
          </View>
        </ScalePressable>

        <Pressable
          onPress={onPlaceOrder}
          disabled={disabled}
          style={({ pressed }) => [
            styles.place,
            {
              backgroundColor: p.primary,
              boxShadow: `0px 10px 15px -3px ${p.primary}4D`,
              opacity: disabled ? 0.5 : 1,
              transform: [{ scale: pressed && !disabled ? 0.98 : 1 }],
            },
          ]}
        >
          <View style={styles.totalBox}>
            <Text style={styles.totalAmount}>
              {RUPEE}
              {total.toFixed(2)}
            </Text>
            <Text style={styles.totalLabel}>TOTAL</Text>
          </View>
          <View style={styles.placeCenter}>
            <Text
              numberOfLines={2}
              style={[styles.placeText, !isPlacingOrder && (!hasSavedAddress || addressZoneError) && styles.placeTextLong]}
            >
              {isPlacingOrder
                ? "Processing..."
                : !hasSavedAddress
                  ? "Select Address"
                  : addressZoneError
                    ? "Change Address"
                    : "Place Order"}
            </Text>
            <ChevronRight size={16} color="#ffffff" />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 8,
    ...shadow.lg,
  },
  row: { flexDirection: "row", alignItems: "stretch", gap: 8 },
  zoneError: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  zoneErrorText: { flex: 1, fontSize: 12, fontWeight: "600" },
  // Compact bar: the pay chip takes less width so "Place Order" always fits on small phones.
  payRow: {
    flex: 0.85,
    minWidth: 0,
    gap: 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  payLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
  payIcon: { width: 28, height: 28, borderRadius: radius.md, alignItems: "center", justifyContent: "center" },
  payingWith: { fontSize: 9, fontWeight: "700", letterSpacing: 0.4, opacity: 0.8 },
  methodRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  method: { fontSize: 13, fontWeight: "700" },
  balPill: { paddingHorizontal: 4, borderRadius: 4 },
  balText: { fontSize: 10, fontWeight: "700" },
  change: { flexShrink: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: 4, paddingVertical: 3, borderRadius: 6 },
  place: {
    flex: 1.15,
    minWidth: 0,
    minHeight: 44,
    borderRadius: radius.lg,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
  },
  totalBox: { flexShrink: 0, borderRightWidth: 1, borderColor: "rgba(255,255,255,0.25)", paddingRight: 8, justifyContent: "center" },
  totalAmount: { fontSize: 12, fontWeight: "700", color: "#ffffff" },
  totalLabel: { fontSize: 8, fontWeight: "700", letterSpacing: 0.5, color: "rgba(255,255,255,0.8)", marginTop: -2 },
  placeCenter: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2, paddingLeft: 6 },
  placeTextLong: { fontSize: 12, lineHeight: 14, letterSpacing: 0, textAlign: "center" },
  placeText: { flexShrink: 1, fontSize: 13, fontWeight: "700", color: "#ffffff", letterSpacing: 0.2 },
});
