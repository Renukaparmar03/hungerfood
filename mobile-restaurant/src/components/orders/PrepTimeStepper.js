// Port of components/restaurant/PrepTimeStepper.jsx: − / + one minute on a running preparation
// timer (PATCH .../prep-time). Calls onChanged once the server saved it.
import { Minus, Plus } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { adjustPrepTime } from "../../api";
import { tw } from "../../theme/tokens";
import { toast } from "../ui/Toast";
import { apiMessage, pal } from "./ordersUtils";

export default function PrepTimeStepper({ orderKey, onChanged }) {
  const [busy, setBusy] = useState(false);

  const change = async (deltaMinutes) => {
    if (busy) return;
    setBusy(true);
    try {
      await adjustPrepTime(orderKey, deltaMinutes);
      await onChanged?.();
    } catch (err) {
      toast.error(apiMessage(err, "Failed to update preparation time"));
    } finally {
      setBusy(false);
    }
  };

  return (
    // An empty onPress keeps a tap between the buttons from opening the order.
    <Pressable onPress={() => {}} style={styles.row}>
      {[
        [-1, Minus, "Remove one minute"],
        [1, Plus, "Add one minute"],
      ].map(([delta, Icon, label]) => (
        <View key={delta}>
          <Pressable
            onPress={() => change(delta)}
            disabled={busy}
            hitSlop={6}
            style={({ pressed }) => [styles.btn, pressed && styles.pressed, busy && styles.disabled]}
            accessibilityLabel={label}
          >
            <Icon size={12} color={tw.gray700} />
          </Pressable>
        </View>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, marginLeft: 4 },
  btn: {
    width: 22,
    height: 22,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: pal.slate300,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { backgroundColor: pal.slate50 },
  disabled: { opacity: 0.4 },
});
