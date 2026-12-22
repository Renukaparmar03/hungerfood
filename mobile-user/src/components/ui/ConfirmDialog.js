// App-styled confirm dialog, used instead of the grey native Alert for yes/no questions
// ("Clear cart", "Delete address", ...). Imperative like toast: call
//   confirmDialog({ title, message, confirmText, destructive, icon, onConfirm })
// from anywhere; <ConfirmDialogHost /> is mounted once in the root layout.
import { Trash2 } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { Dialog } from "./Sheet";
import Text from "./Text";

let show = null;

export function confirmDialog(options) {
  show?.(options);
}

export function ConfirmDialogHost() {
  const { colors, isDark } = useTheme();
  const [opts, setOpts] = useState(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    show = (o) => {
      setOpts(o);
      setVisible(true);
    };
    return () => {
      show = null;
    };
  }, []);

  const close = () => setVisible(false);
  const confirm = () => {
    setVisible(false);
    opts?.onConfirm?.();
  };

  const destructive = opts?.destructive !== false;
  const accent = destructive ? "#e7000b" : colors.primary;
  const Icon = opts?.icon === undefined ? (destructive ? Trash2 : null) : opts.icon;

  return (
    <Dialog visible={visible} onClose={close} style={[styles.card, { backgroundColor: isDark ? "#1a1a1a" : "#ffffff" }]}>
      {Icon ? (
        <View style={[styles.iconWrap, { backgroundColor: `${accent}1A` }]}>
          <Icon size={22} color={accent} />
        </View>
      ) : null}
      {opts?.title ? <Text style={[styles.title, { color: isDark ? "#ffffff" : tw.gray900 }]}>{opts.title}</Text> : null}
      {opts?.message ? <Text style={[styles.message, { color: isDark ? tw.gray400 : tw.gray600 }]}>{opts.message}</Text> : null}
      <View style={styles.actions}>
        <Pressable
          onPress={close}
          style={({ pressed }) => [
            styles.btn,
            { backgroundColor: isDark ? "#27272a" : tw.gray100, transform: [{ scale: pressed ? 0.97 : 1 }] },
          ]}
        >
          <Text style={[styles.btnText, { color: isDark ? tw.gray200 : tw.gray700 }]}>{opts?.cancelText || "Cancel"}</Text>
        </Pressable>
        <Pressable
          onPress={confirm}
          style={({ pressed }) => [styles.btn, { backgroundColor: accent, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
        >
          <Text style={[styles.btnText, { color: "#ffffff" }]}>{opts?.confirmText || "OK"}</Text>
        </Pressable>
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  card: { width: "86%", maxWidth: 340, borderRadius: 20, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 16, alignItems: "center" },
  iconWrap: { height: 48, width: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  title: { fontSize: 17, fontWeight: "800", textAlign: "center" },
  message: { marginTop: 6, fontSize: 13, lineHeight: 19, textAlign: "center" },
  actions: { marginTop: 18, flexDirection: "row", gap: 10, alignSelf: "stretch" },
  btn: { flex: 1, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  btnText: { fontSize: 14, fontWeight: "700" },
});
