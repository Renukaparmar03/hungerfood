// Small pieces shared by the trip sheets.
import { ChevronDown } from "lucide-react-native";
import { Pressable, StyleSheet, View } from "react-native";
import { tw } from "../../theme/tokens";

// Handle / minimise: ChevronDown w-6 text-gray-400 stroke-3 in a p-1 round button.
export function MinimizeHandle({ onPress, style }) {
  return (
    <View style={[styles.handleRow, style]}>
      <Pressable onPress={onPress} hitSlop={10} style={styles.handleBtn} accessibilityLabel="Minimise">
        <ChevronDown size={24} color={tw.gray400} strokeWidth={3} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  handleRow: { width: "100%", alignItems: "center" },
  handleBtn: { padding: 4, borderRadius: 9999 },
});
