// DeliveryHomeV2 "3. BOTTOM NAV" (.dv-bottom-nav): a floating pill on the dark pink gradient, 12px
// side margins and 10px + safe-area below, 4 items (icon 24, label 11). Inactive items white/72;
// the active one sits in a #4a0828 pill with white icon and an 800 label.
// History is a shell tab without a nav item, so no item is active there.
//
// Custom tabBar for src/app/(app)/(tabs)/_layout.js. Expo Router SDK 58 passes
// {state, descriptors, emitter, navigateToTab, insets} (no `navigation`).
import { LinearGradient } from "expo-linear-gradient";
import { LayoutGrid, Package, User, Wallet } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { brand, nunitoExtraBold } from "../../theme/tokens";
import Text from "../ui/Text";

export const NAV_ITEMS = [
  { name: "index", label: "Feed", icon: LayoutGrid },
  { name: "pocket", label: "Pocket", icon: Wallet },
  { name: "orders", label: "Orders", icon: Package },
  { name: "profile", label: "Profile", icon: User },
];

const PAD_V = 10; // padding 10px 18px
const ITEM_PAD_V = 6;
const CONTENT = 24 + 4 + 16; // icon + gap-1 + label line
const GAP_BELOW = 10; // margin-bottom: calc(10px + env(safe-area-inset-bottom))

/** Full bar height (including the bottom safe area). The web's overlays sit at bottom-[92px]. */
export function useTabBarHeight() {
  const insets = useSafeAreaInsets();
  return PAD_V * 2 + ITEM_PAD_V * 2 + CONTENT + GAP_BELOW + insets.bottom;
}

export function DeliveryTabBarView({ activeName, onPress, bottomInset = 0 }) {
  return (
    <View style={[styles.wrap, { paddingBottom: GAP_BELOW + bottomInset }]}>
    <LinearGradient
      colors={brand.heroGradient}
      locations={brand.heroGradientLocations}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.bar}
    >
      {NAV_ITEMS.map((item) => {
        const active = item.name === activeName;
        const Icon = item.icon;
        const color = active ? "#ffffff" : "rgba(255,255,255,0.72)";
        return (
          <Pressable
            key={item.name}
            onPress={() => onPress(item)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
            hitSlop={8}
            style={[styles.item, active && styles.active]}
          >
            <Icon size={24} color={color} />
            <Text style={[styles.label, { color }, active && styles.labelActive]}>{item.label}</Text>
          </Pressable>
        );
      })}
    </LinearGradient>
    </View>
  );
}

export default function DeliveryTabBar({ state, emitter, navigateToTab, insets }) {
  const focused = state.routes[state.index];
  const onPress = (item) => {
    const route = state.routes.find((r) => r.name === item.name);
    if (!route) return;
    const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (route.key !== focused?.key && !event.defaultPrevented) navigateToTab(route.key);
  };
  return <DeliveryTabBarView activeName={focused?.name} onPress={onPress} bottomInset={insets?.bottom || 0} />;
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: brand.bg, paddingHorizontal: 12, zIndex: 200 },
  bar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderRadius: 9999,
    paddingHorizontal: 18,
    paddingVertical: PAD_V,
    boxShadow: "0px 16px 36px -12px rgba(94,11,53,0.6)",
  },
  item: { alignItems: "center", gap: 4, minWidth: 62, paddingVertical: ITEM_PAD_V, paddingHorizontal: 10, borderRadius: 9999 },
  active: {
    backgroundColor: brand.activeNav,
    boxShadow: "inset 0px 0px 0px 1px rgba(255,255,255,0.18), 0px 6px 16px -6px rgba(0,0,0,0.45)",
  },
  label: { fontSize: 11, lineHeight: 16, fontWeight: "500" },
  labelActive: { fontFamily: nunitoExtraBold },
});
