// Port of components/user/BottomNavigation.jsx (floating mobile tab bar: Home, Take Away, Under ₹X,
// Orders, Profile). Dining shows this bar too but has no tab, so nothing is highlighted there.
// The web pill floats over the page (fixed, 12px from the sides and bottom). Here it stays in the
// tab layout so no screen content ends up behind it; the gap around it shows the scene background.
import { House, ShoppingBag, Store, Tag, User } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getPublicLandingSettings } from "../../api/content";
import { useAppLocation } from "../../context/LocationContext";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import Text from "../ui/Text";

const TABS = [
  { name: "index", label: () => "Home", Icon: House },
  { name: "takeaway", label: () => "Take Away", Icon: Store },
  { name: "under-250", label: (limit) => `Under ₹${limit}`, Icon: Tag },
  { name: "orders", label: () => "Orders", Icon: ShoppingBag },
  { name: "profile", label: () => "Profile", Icon: User },
];

// Expo Router SDK 58 passes { state, descriptors, emitter, navigateToTab, insets } to a
// custom tabBar (no `navigation`); press handling mirrors its default BottomTabBar.
export default function BottomNavigation({ state, emitter, navigateToTab }) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { zoneId, isOutOfService } = useAppLocation();
  const [limit, setLimit] = useState(250);

  useEffect(() => {
    let cancelled = false;
    getPublicLandingSettings(zoneId || null)
      .then((settings) => {
        if (!cancelled && typeof settings?.under250PriceLimit === "number") {
          setLimit(settings.under250PriceLimit);
        }
      })
      .catch(() => {
        if (!cancelled) setLimit(250);
      });
    return () => {
      cancelled = true;
    };
  }, [zoneId]);

  if (isOutOfService) return null;

  const activeName = state.routes[state.index]?.name;
  const inactive = isDark ? tw.gray400 : tw.slate500;

  return (
    <View style={{ backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 12) }}>
      <View
        style={[
          styles.bar,
          {
            backgroundColor: isDark ? "#1a1a1a" : "#ffffff",
            borderColor: isDark ? tw.gray800 : tw.gray100,
          },
        ]}
      >
        <View style={styles.row}>
          {TABS.map(({ name, label, Icon }) => {
            const active = activeName === name;
            return (
              <Pressable
                key={name}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => {
                  const route = state.routes.find((r) => r.name === name);
                  if (!route) return;
                  const event = emitter.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                  if (!active && !event.defaultPrevented) navigateToTab(route.key);
                }}
                style={[
                  styles.tab,
                  active && { backgroundColor: isDark ? `${colors.primary}33` : "#ffeef2" },
                ]}
              >
                <Icon size={20} color={active ? colors.primary : inactive} strokeWidth={active ? 2.5 : 2} />
                <Text
                  style={[
                    styles.label,
                    { color: active ? colors.primary : inactive, fontWeight: active ? "700" : "600" },
                  ]}
                  numberOfLines={1}
                >
                  {label(limit)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    marginHorizontal: 12,
    borderRadius: 32,
    borderWidth: 1,
    boxShadow: "0px 8px 30px rgba(0,0,0,0.18)",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 2,
    paddingHorizontal: 6,
    paddingVertical: 6,
    minHeight: 64,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 24,
  },
  label: { fontSize: 10, lineHeight: 13 },
});
