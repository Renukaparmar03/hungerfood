// Port of components/restaurant/OrdersBranchTabs.jsx: "All branches | Main | Outlet 1 | ..." chips
// on the Orders screen. Shown only to a main restaurant with at least one outlet; a normal
// restaurant or an outlet login renders nothing.
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import { getHubScope } from "../../api/hub";
import { setOrdersOutletFilter, useOrdersOutletFilter } from "../../lib/ordersOutletFilter";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import Text from "../ui/Text";

export default function OrdersBranchTabs() {
  const { colors } = useTheme();
  const selected = useOrdersOutletFilter();
  const [members, setMembers] = useState([]);

  useEffect(() => {
    let cancelled = false;
    getHubScope()
      .then((res) => {
        if (cancelled) return;
        const data = res?.data || {};
        if (data.isHubOwner && data.hasOutlets) setMembers(data.members || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // A previously selected outlet may not exist for this account any more.
  useEffect(() => {
    if (
      members.length &&
      selected !== "all" &&
      selected !== "main" &&
      !members.some((m) => m.restaurantId === selected)
    ) {
      setOrdersOutletFilter("all");
    }
  }, [members, selected]);

  if (members.length < 2) return null;

  const tabs = [
    { id: "all", label: "All branches" },
    ...members.map((m) => ({ id: m.isMain ? "main" : m.restaurantId, label: m.isMain ? `${m.name} (Main)` : m.name })),
  ];

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {tabs.map((tab) => {
        const active = selected === tab.id;
        return (
          <Pressable
            key={tab.id}
            onPress={() => setOrdersOutletFilter(tab.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[
              styles.chip,
              // the app primary (header red), like the status pills above
              active ? { backgroundColor: colors.primary, borderColor: colors.primary } : styles.chipIdle,
            ]}
          >
            <Text style={[styles.chipText, { color: active ? "#ffffff" : tw.gray700 }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 4 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 9999, borderWidth: 1 },
  chipIdle: { backgroundColor: "#ffffff", borderColor: tw.gray300 },
  chipText: { fontSize: 12, fontWeight: "700" },
});
