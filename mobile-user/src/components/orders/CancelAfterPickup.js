// Food Rescue: "Cancel order" after the rider picked the order up (web: components/user/rescue/CancelAfterPickup.jsx).
// Shows the admin-set cancellation fee and the refund before the customer confirms.
import { AlertTriangle, X } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { cancelAfterPickup, getCancelAfterPickupQuote } from "../../api";
import { useTheme } from "../../theme/ThemeContext";
import { Dialog, inputFont, Text, toast } from "../ui";
import Spinner from "./Spinner";

const PICKED_UP_UI = ["on_way", "at_drop"];

/** uiStatus: mapOrderToTrackingUiStatus(order). Online / wallet orders only (COD cannot be cancelled after pickup). */
export function canOfferCancelAfterPickup(order, uiStatus) {
  if (!order || !PICKED_UP_UI.includes(uiStatus)) return false;
  if (order.rescue?.isRescue) return false;
  if (order.deliveryVerification?.dropOtp?.verified) return false;
  const method = String(order.payment?.method || order.paymentMethod || "").toLowerCase();
  return method === "razorpay" || method === "wallet";
}

function Radio({ checked, color }) {
  return (
    <View style={[styles.radio, { borderColor: checked ? color : "#99a1af" }]}>
      {checked ? <View style={[styles.radioDot, { backgroundColor: color }]} /> : null}
    </View>
  );
}

export default function CancelAfterPickup({ order, uiStatus, lookupId, onCancelled }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [reason, setReason] = useState("");
  const [refundDestination, setRefundDestination] = useState("wallet");
  const [submitting, setSubmitting] = useState(false);

  if (!canOfferCancelAfterPickup(order, uiStatus)) return null;
  const id = lookupId || order?.mongoId || order?.orderId || order?.id;

  const openDialog = async () => {
    setLoadingQuote(true);
    try {
      const res = await getCancelAfterPickupQuote(id);
      const data = res?.data;
      if (!data?.allowed) {
        toast.error(data?.message || "This order can no longer be cancelled.");
        return;
      }
      setQuote(data);
      setRefundDestination(data.refundDestinations?.includes("wallet") ? "wallet" : "source");
      setOpen(true);
    } catch (err) {
      toast.error(err?.data?.message || err?.message || "Could not load cancellation details");
    } finally {
      setLoadingQuote(false);
    }
  };

  const close = () => {
    if (!submitting) setOpen(false);
  };

  const confirm = async () => {
    if (!quote) return;
    setSubmitting(true);
    try {
      const res = await cancelAfterPickup(id, {
        reason: reason.trim(),
        expectedFee: quote.cancellationFee,
        refundDestination,
      });
      const refund = res?.data?.refund || {};
      toast.success(
        refund.amount > 0
          ? refund.destination === "wallet"
            ? `Order cancelled. ₹${refund.amount} refunded to your wallet.`
            : `Order cancelled. ₹${refund.amount} will reach your account in 5-7 working days.`
          : "Order cancelled.",
      );
      setOpen(false);
      setReason("");
      onCancelled?.(res?.data?.order);
    } catch (err) {
      toast.error(err?.data?.message || err?.message || "Failed to cancel order");
      if (err?.data?.code === "FEE_CHANGED") {
        try {
          const res = await getCancelAfterPickupQuote(id);
          if (res?.data?.allowed) setQuote(res.data);
          else setOpen(false);
        } catch {
          setOpen(false);
        }
      } else {
        setOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <View style={{ gap: 12 }}>
        <Pressable onPress={openDialog} disabled={loadingQuote} style={styles.cancelBtn}>
          {loadingQuote ? <Spinner size={16} /> : <Text style={{ fontSize: 14, fontWeight: "600", color: "#dc2626" }}>Cancel Order</Text>}
        </Pressable>
        <Text style={{ fontSize: 10, textAlign: "center", paddingHorizontal: 16, color: "#99a1af" }}>
          Your order has been picked up. A cancellation fee applies.
        </Text>
      </View>

      <Dialog visible={open} onClose={close} style={{ backgroundColor: "#ffffff", borderColor: "#e5e7eb" }}>
        <View style={styles.titleRow}>
          <Text style={{ flex: 1, fontSize: 18, fontWeight: "700", color: "#101828" }}>Cancel picked-up order?</Text>
          <Pressable onPress={close} hitSlop={8} style={{ padding: 4 }}>
            <X size={16} color="#99a1af" />
          </Pressable>
        </View>
        {quote ? (
          <View style={{ paddingVertical: 16, paddingHorizontal: 4, gap: 16 }}>
            <View style={styles.warn}>
              <AlertTriangle size={18} color="#92400e" />
              <Text style={{ flex: 1, fontSize: 13, color: "#92400e" }}>
                The rider already has your food. If you cancel now, a cancellation fee is charged and the food is offered to someone nearby.
              </Text>
            </View>

            <View style={styles.bill}>
              <View style={styles.billRow}>
                <Text style={{ color: "#4a5565" }}>You paid</Text>
                <Text style={{ fontWeight: "500", color: "#101828" }}>₹{quote.paidAmount}</Text>
              </View>
              <View style={styles.billRow}>
                <Text style={{ color: "#4a5565" }}>Cancellation fee</Text>
                <Text style={{ fontWeight: "600", color: "#dc2626" }}>− ₹{quote.cancellationFee}</Text>
              </View>
              <View style={[styles.billRow, { borderBottomWidth: 0 }]}>
                <Text style={{ fontWeight: "600", color: "#101828" }}>Refund</Text>
                <Text style={{ fontWeight: "700", color: "#15803d" }}>₹{quote.refundAmount}</Text>
              </View>
            </View>

            {quote.refundAmount > 0 && (quote.refundDestinations || []).length > 1 ? (
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: "#101828" }}>Refund to</Text>
                {[
                  ["wallet", "Wallet (instant)"],
                  ["source", "Original payment method (5-7 working days)"],
                ].map(([value, label]) => (
                  <Pressable key={value} disabled={submitting} onPress={() => setRefundDestination(value)} style={styles.option}>
                    <Radio checked={refundDestination === value} color={colors.primary} />
                    <Text style={{ flex: 1, fontSize: 14, color: "#364153" }}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <TextInput
              multiline
              value={reason}
              onChangeText={setReason}
              editable={!submitting}
              placeholder="Reason (optional)"
              placeholderTextColor="#99a1af"
              style={styles.input}
            />

            <View style={{ flexDirection: "row", gap: 12 }}>
              <Pressable disabled={submitting} onPress={close} style={[styles.btn, styles.outlineBtn, { opacity: submitting ? 0.5 : 1 }]}>
                <Text style={{ fontSize: 14, fontWeight: "500", color: "#101828" }}>Keep order</Text>
              </Pressable>
              <Pressable disabled={submitting} onPress={confirm} style={[styles.btn, { backgroundColor: "#dc2626", opacity: submitting ? 0.6 : 1 }]}>
                {submitting ? <Spinner size={16} style={{ marginRight: 8 }} /> : null}
                <Text style={{ fontSize: 14, fontWeight: "600", color: "#ffffff" }}>Cancel & pay ₹{quote.cancellationFee}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </Dialog>
    </>
  );
}

const styles = StyleSheet.create({
  cancelBtn: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffe2e2",
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  warn: { flexDirection: "row", gap: 10, borderRadius: 12, borderWidth: 1, borderColor: "#fde68a", backgroundColor: "#fffbeb", padding: 12 },
  bill: { borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb" },
  billRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  option: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 8, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 12, paddingVertical: 10 },
  radio: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 8, height: 8, borderRadius: 4 },
  input: {
    ...inputFont,
    minHeight: 70,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    padding: 10,
    fontSize: 14,
    color: "#101828",
    textAlignVertical: "top",
  },
  btn: { flex: 1, minHeight: 40, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  outlineBtn: { borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#ffffff" },
});
