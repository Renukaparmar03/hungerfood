// Port of components/user/ShareOrderSheet.jsx: bottom sheet on the order-tracking screen to
//  1) set/change the friend or relative the order is for (the rider calls this number), and
//  2) share a public tracking link so they can follow the order without logging in.
import { Phone, Share2, X } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, Share, StyleSheet, TextInput, View } from "react-native";
import { setOrderRecipient, shareOrder } from "../../api";
import { WEB_ORIGIN } from "../../config";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { BottomSheet } from "../ui/Sheet";
import Text, { useScopedFont } from "../ui/Text";
import { toast } from "../ui/Toast";

const cleanPhone = (v) => String(v || "").replace(/[^\d+]/g, "");
const isValidPhone = (v) => {
  const d = cleanPhone(v).replace(/\D/g, "");
  return d.length >= 10 && d.length <= 13;
};

function SheetBody({ order, status, onClose }) {
  const { colors, isDark } = useTheme();
  const inputFont = useScopedFont("400");
  const orderRef = order?.mongoId || order?._id || order?.id || order?.orderId;
  const [name, setName] = useState(order?.recipient?.name || "");
  const [phone, setPhone] = useState(order?.recipient?.phone || "");
  const [saving, setSaving] = useState(false);
  const [sharing, setSharing] = useState(false);

  const statusKey = String(status || "").toLowerCase();
  const closed = ["delivered", "cancelled"].includes(statusKey);

  const saveRecipient = async () => {
    if (!isValidPhone(phone)) {
      toast.error("Enter a valid 10 digit mobile number");
      return false;
    }
    setSaving(true);
    try {
      await setOrderRecipient(orderRef, { name: name.trim(), phone: cleanPhone(phone) });
      toast.success("Delivery contact updated. Rider will call this number.");
      return true;
    } catch (err) {
      toast.error(err?.data?.message || err?.message || "Could not save the number");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const shareLink = async () => {
    setSharing(true);
    try {
      // If a number was typed but not saved yet, save it first so the rider uses it.
      if (phone.trim() && cleanPhone(phone) !== cleanPhone(order?.recipient?.phone)) {
        const ok = await saveRecipient();
        if (!ok) return;
      }
      const res = await shareOrder(orderRef);
      const path = res?.data?.path;
      if (!path) throw new Error("No link");
      const url = `${WEB_ORIGIN}${path}`;
      const text = `Track my order from ${order?.restaurant || "the restaurant"} live: ${url}`;
      await Share.share({ title: "Track my order", message: text });
    } catch (err) {
      toast.error(err?.data?.message || "Could not create share link");
    } finally {
      setSharing(false);
    }
  };

  const strong = isDark ? "#ffffff" : tw.gray900;
  const label = isDark ? tw.gray300 : tw.gray600;
  const border = isDark ? tw.gray700 : tw.gray300;
  const saveDisabled = closed || saving || !phone.trim();
  const shareDisabled = sharing || statusKey === "cancelled";

  return (
    <View style={styles.body}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: strong }]}>Order for someone else?</Text>
        <Pressable onPress={onClose} accessibilityLabel="Close" hitSlop={8} style={styles.close}>
          <X size={20} color={tw.gray500} />
        </Pressable>
      </View>

      <Text style={[styles.intro, { color: isDark ? tw.gray400 : tw.gray600 }]}>
        Add your friend or relative&apos;s number. The delivery partner will call them when reaching the location, and you
        can share a link so they can track the order live.
      </Text>

      <Text style={[styles.label, { color: label }]}>Receiver name</Text>
      <TextInput
        value={name}
        onChangeText={setName}
        maxLength={80}
        placeholder="e.g. Rahul"
        placeholderTextColor={tw.gray400}
        selectionColor={colors.primary}
        style={[styles.input, inputFont, { borderColor: border, color: strong }]}
      />
      <Text style={[styles.label, { color: label }]}>Receiver mobile number</Text>
      <View style={[styles.phoneBox, { borderColor: border }]}>
        <Phone size={16} color={tw.gray400} />
        <TextInput
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          maxLength={16}
          placeholder="10 digit number"
          placeholderTextColor={tw.gray400}
          selectionColor={colors.primary}
          style={[styles.phoneInput, inputFont, { color: strong }]}
        />
      </View>

      <View style={styles.actions}>
        <Pressable
          disabled={saveDisabled}
          onPress={saveRecipient}
          style={[styles.btn, styles.outline, { borderColor: colors.primary, opacity: saveDisabled ? 0.5 : 1 }]}
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.btnText, { color: colors.primary }]}>Save number</Text>
          )}
        </Pressable>
        <Pressable
          disabled={shareDisabled}
          onPress={shareLink}
          style={[styles.btn, { backgroundColor: colors.primary, opacity: shareDisabled ? 0.5 : 1 }]}
        >
          {sharing ? <ActivityIndicator size="small" color="#ffffff" /> : <Share2 size={16} color="#ffffff" />}
          <Text style={[styles.btnText, { color: "#ffffff" }]}>Share link</Text>
        </Pressable>
      </View>
      {closed ? <Text style={styles.closedNote}>This order is closed, so the number cannot be changed.</Text> : null}
    </View>
  );
}

export default function ShareOrderSheet({ open, onClose, order, status }) {
  const { isDark } = useTheme();
  return (
    <BottomSheet
      visible={open}
      onClose={onClose}
      style={{ backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderTopLeftRadius: 24, borderTopRightRadius: 24 }}
    >
      {open ? <SheetBody order={order} status={status} onClose={onClose} /> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { padding: 20, paddingBottom: 32 },
  header: { marginBottom: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 18, fontWeight: "700" },
  close: { padding: 4, borderRadius: 999 },
  intro: { marginBottom: 16, fontSize: 14, lineHeight: 20 },
  label: { marginBottom: 4, fontSize: 12, fontWeight: "600" },
  input: { marginBottom: 12, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  phoneBox: {
    marginBottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  phoneInput: { flex: 1, paddingVertical: 10, fontSize: 14 },
  actions: { flexDirection: "row", gap: 12 },
  btn: { flex: 1, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 12, paddingVertical: 12 },
  outline: { borderWidth: 1 },
  btnText: { fontSize: 14, fontWeight: "600" },
  closedNote: { marginTop: 12, fontSize: 12, color: tw.gray500 },
});
