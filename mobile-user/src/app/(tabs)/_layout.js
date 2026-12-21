// UserLayout shell for the bottom-nav screens (Home, Take Away, Dining, Under250, Orders, Profile).
import { Tabs, usePathname } from "expo-router";
import { View } from "react-native";
import RescueDealsBanner from "../../components/rescue/RescueDealsBanner";
import BottomNavigation from "../../components/shell/BottomNavigation";
import { RefreshScope } from "../../components/ui/RefreshScope";
import { useAppLocation } from "../../context/LocationContext";
import { useTheme } from "../../theme/ThemeContext";

export default function TabsLayout() {
  const { colors } = useTheme();
  const pathname = usePathname();
  const { isOutOfService } = useAppLocation();
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        tabBar={(props) => <BottomNavigation {...props} />}
        backBehavior="firstRoute"
        screenLayout={({ children }) => <RefreshScope>{children}</RefreshScope>}
        screenOptions={{ headerShown: false, animation: "none", sceneStyle: { backgroundColor: colors.background } }}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="takeaway" />
        <Tabs.Screen name="under-250" />
        <Tabs.Screen name="orders" />
        <Tabs.Screen name="profile" />
        <Tabs.Screen name="dining" options={{ href: null }} />
      </Tabs>
      {/* Home shows Food Rescue as its own section; the bar is hidden out of service */}
      <RescueDealsBanner visible={!isOutOfService && pathname !== "/"} />
    </View>
  );
}
