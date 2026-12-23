// "Release this order" dialog for PickupActionModal (port of the web release sheet): the rider picks a
// reason (or types one under "Other") and gives back an accepted order before pickup. The order goes to
// other riders once the restaurant marks the food ready. onRelease(reason) rejects on failure.
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import Button from "../ui/Button";
import { Dialog } from "../ui/Sheet";
import Text, { useScopedFont } from "../ui/Text";

const REASONS = ["Food is taking too long", "I got another order", "Vehicle or personal problem", "Other"];

export default function ReleaseOrderDialog({ visible, onClose, onRelease }) {
  const { colors } = useTheme();
  const inputFont = useScopedFont("500");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const finalReason = reason === "Other" ? note.trim() : reason;

  const close = () => {
    if (busy) return;
    onClose?.();
  };

  const submit = async () => {
    if (!finalReason || busy) return;
    setBusy(true);
    try {
      await onRelease?.(finalReason);
      setReason("");
      setNote("");
      onClose?.();
    } catch {
      // the caller already showed the error; keep the dialog open
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog visible={visible} onClose={close} dismissable={!busy}>
      <Text heading style={styles.title}>Release this order?</Text>
      <Text style={styles.body}>
        It will be sent to other delivery partners when the food is ready. You will not get paid for it.
      </Text>
      <View style={styles.list}>
        {REASONS.map((item) => {
          const selected = reason === item;
          return (
            <Pressable
              key={item}
              onPress={() => setReason(item)}
              style={[
                styles.option,
                selected
                  ? { borderColor: colors.destructive, backgroundColor: "rgba(239,68,68,0.08)" }
                  : { borderColor: tw.gray200 },
              ]}
            >
              <Text style={[styles.optionText, selected && { color: colors.destructive }]}>{item}</Text>
            </Pressable>
          );
        })}
      </View>
      {reason === "Other" ? (
        <TextInput
          value={note}
          onChangeText={(text) => setNote(text.slice(0, 300))}
          placeholder="Tell us the reason"
          placeholderTextColor={tw.gray400}
          multiline
          style={[styles.input, inputFont]}
        />
      ) : null}
      <View style={styles.row}>
        <Button variant="outline" onPress={close} disabled={busy} style={styles.flex}>
          Keep order
        </Button>
        <Button
          variant="destructive"
          onPress={submit}
          loading={busy}
          disabled={!finalReason}
          style={styles.flex}
        >
          Release order
        </Button>
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 18, fontWeight: "700", color: tw.gray950 },
  body: { fontSize: 14, color: tw.gray500, marginTop: 4, marginBottom: 16, lineHeight: 19 },
  list: { gap: 8 },
  option: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12 },
  optionText: { fontSize: 14, fontWeight: "600", color: tw.gray800 },
  input: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: tw.gray200,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 64,
    textAlignVertical: "top",
    fontSize: 14,
    color: tw.gray900,
  },
  row: { flexDirection: "row", gap: 12, marginTop: 20 },
  flex: { flex: 1 },
});
