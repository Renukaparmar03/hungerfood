// Port of components/user/AdminOffBadge.jsx: "X% OFF" pill for the admin-price discount. Shows only
// the percentage, never the admin price. Renders nothing when there is no discount.
import { Tag } from "lucide-react-native";
import { StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import Text from "../ui/Text";

export default function AdminOffBadge({ percent, style }) {
  const { isDark } = useTheme();
  const value = Math.round(Number(percent) || 0);
  if (value <= 0) return null;
  const color = isDark ? "#05df72" : "#008236";
  return (
    <View
      style={[
        styles.badge,
        isDark
          ? { borderColor: "rgba(13,84,43,0.5)", backgroundColor: "rgba(13,84,43,0.2)" }
          : { borderColor: "#b9f8cf", backgroundColor: "#f0fdf4" },
        style,
      ]}
    >
      <Tag size={9} color={color} />
      <Text style={[styles.text, { color }]}>{value}% OFF</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  text: { fontSize: 10, fontWeight: "700" },
});
