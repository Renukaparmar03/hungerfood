// Restaurant marked some items unavailable (web: components/user/ItemIssueSheet.jsx).
// Customer removes them, picks replacements (first time only) or cancels the whole order.
import { AlertTriangle, Minus, Plus, Search, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { createWalletTopupOrder, getItemIssue, quoteItemIssue, respondItemIssue } from "../../api";
import { useNotificationEvent } from "../../context/UserNotificationContext";
import { payForWalletTopup } from "../../lib/razorpay";
import { BottomSheet, inputFont, Text, toast, VegMark } from "../ui";
import Spinner from "./Spinner";

const rupees = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const errorText = (err, fallback) => err?.data?.message || err?.message || fallback;
const lineName = (l) => `${l.quantity} × ${l.name}${l.variantName ? ` (${l.variantName})` : ""}`;
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function useCountdown(deadline) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!deadline) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [deadline]);
  if (!deadline) return null;
  return Math.max(0, Math.floor((new Date(deadline).getTime() - now) / 1000));
}

/** Money line under each option: what changes on the bill. */
function QuoteLine({ quote, prepaid }) {
  if (!quote) return null;
  if (quote.refund > 0) {
    return (
      <Text style={[styles.quote, { color: "#047857" }]}>
        New total {rupees(quote.newTotal)} · {rupees(quote.refund)} refund
      </Text>
    );
  }
  if (quote.extra > 0) {
    return (
      <Text style={[styles.quote, { color: "#b45309" }]}>
        New total {rupees(quote.newTotal)} · {rupees(quote.extra)} more {prepaid ? "(paid from wallet)" : "(pay on delivery)"}
      </Text>
    );
  }
  return <Text style={[styles.quote, { color: "#4a5565" }]}>New total {rupees(quote.newTotal)}</Text>;
}

export default function ItemIssueSheet({ orderId, orderStatus, onChanged }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState("");
  const [mode, setMode] = useState("choose"); // choose | replace | confirmCancel
  const [picked, setPicked] = useState({});
  const [search, setSearch] = useState("");
  const [quote, setQuote] = useState(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [payment, setPayment] = useState(null); // { quote } when the extra must be paid
  const [dismissed, setDismissed] = useState(false);
  const quoteSeq = useRef(0);

  const load = useCallback(async () => {
    if (!orderId) return;
    try {
      const res = await getItemIssue(orderId);
      const next = res?.data || null;
      setData(next);
      if (next?.itemIssue?.status === "awaiting_payment" && next?.pendingQuote) {
        setPayment({ quote: next.pendingQuote });
      }
    } catch {
      // keep the last state; the next poll / socket event retries
    }
  }, [orderId]);

  const isCreated = !orderStatus || ["created", "placed", "pending"].includes(String(orderStatus).toLowerCase());
  useEffect(() => {
    if (!isCreated) return undefined;
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load, isCreated]);

  // Any item-issue event for this user: reload (cheap), so a display-id vs mongo-id mismatch
  // can never hide the question.
  useNotificationEvent("orderItemIssue", () => {
    setDismissed(false);
    load();
  });

  const issue = data?.itemIssue;
  const open = Boolean(issue && (data?.actions || []).length > 0);
  const prepaid = Boolean(data?.prepaid);
  const deadline = issue?.status === "awaiting_payment" ? issue?.paymentExpiresAt : issue?.expiresAt;
  const secondsLeft = useCountdown(open ? deadline : null);

  // When time is up the server applies the default (remove); fetch the result.
  useEffect(() => {
    if (open && secondsLeft === 0) {
      const t = setTimeout(load, 1500);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [open, secondsLeft, load]);

  // Live quote for the chosen replacement
  const pickedItems = useMemo(
    () =>
      Object.entries(picked)
        .filter(([, q]) => q > 0)
        .map(([key, quantity]) => {
          const [itemId, variantId] = key.split("|");
          return { itemId, variantId: variantId || undefined, quantity };
        }),
    [picked],
  );
  useEffect(() => {
    if (mode !== "replace" || pickedItems.length === 0) {
      setQuote(null);
      return undefined;
    }
    const seq = ++quoteSeq.current;
    setQuoteLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await quoteItemIssue(orderId, { action: "replace", items: pickedItems });
        if (seq === quoteSeq.current) setQuote(res?.data?.quote || null);
      } catch (err) {
        if (seq === quoteSeq.current) {
          setQuote(null);
          toast.error(errorText(err, "Could not price these items"));
        }
      } finally {
        if (seq === quoteSeq.current) setQuoteLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [pickedItems, mode, orderId]);

  const finish = (message) => {
    toast.success(message);
    setMode("choose");
    setPicked({});
    setSearch("");
    setPayment(null);
    setData(null);
    onChanged?.();
    load();
  };

  const respond = async (body, kind) => {
    setBusy(kind);
    try {
      const res = await respondItemIssue(orderId, body);
      const out = res?.data || {};
      if (out.needsPayment) {
        setPayment({ quote: out.quote });
        load();
        return;
      }
      if (kind === "remove") finish("Done! Your order is being prepared.");
      else if (kind === "cancel") finish("Order cancelled. Any refund is on its way.");
      else finish("Replacement sent to the restaurant.");
    } catch (err) {
      toast.error(errorText(err, "Something went wrong. Please try again."));
      load();
    } finally {
      setBusy("");
    }
  };

  // Wallet short of the extra: top it up through Razorpay, then confirm the held replacement.
  const payShortfall = async () => {
    const shortfall = Number(payment?.quote?.shortfall || 0);
    if (!(shortfall > 0)) {
      await respond({ action: "replace" }, "replace");
      return;
    }
    setBusy("pay");
    try {
      const amount = Math.max(1, Math.ceil(shortfall));
      const orderRes = await createWalletTopupOrder(amount);
      const razorpay = orderRes?.data?.razorpay;
      if (!razorpay?.orderId || !razorpay?.key) throw new Error("Payment gateway is not available");
      let result;
      try {
        result = await payForWalletTopup({ amount, razorpay });
      } catch (err) {
        // Checkout succeeded but /topup/verify failed.
        toast.error(errorText(err, "Payment received but could not be applied. It is safe in your wallet."));
        setBusy("");
        load();
        return;
      }
      if (result.status !== "paid") {
        if (result.status === "failed") toast.error(result.message || "Payment failed. Please try again.");
        setBusy("");
        return;
      }
      await respond({ action: "replace" }, "replace");
    } catch (err) {
      toast.error(errorText(err, "Could not start the payment"));
      setBusy("");
    }
  };

  const filteredMenu = useMemo(() => {
    const menu = Array.isArray(data?.menu) ? data.menu : [];
    const q = search.trim().toLowerCase();
    return q ? menu.filter((m) => `${m.name} ${m.variantName || ""} ${m.categoryName || ""}`.toLowerCase().includes(q)) : menu;
  }, [data?.menu, search]);

  if (!open) return null;

  // Keep a way back to the choice if the customer closed the sheet
  if (dismissed) {
    return (
      <Pressable onPress={() => setDismissed(false)} style={styles.reopen}>
        <Text style={styles.reopenText}>
          Some items are unavailable · tap to choose{secondsLeft != null ? ` (${clock(secondsLeft)})` : ""}
        </Text>
      </Pressable>
    );
  }

  const canReplace = (data?.actions || []).includes("replace");
  const many = issue.items?.length > 1;

  return (
    <BottomSheet visible onClose={() => setDismissed(true)} dismissable={!busy} style={{ backgroundColor: "#ffffff" }}>
      <View style={styles.header}>
        <View style={styles.icon}>
          <AlertTriangle size={20} color="#ea580c" />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title}>Some items are unavailable</Text>
          <Text style={styles.items}>{(issue.items || []).map(lineName).join(", ")}</Text>
          {secondsLeft != null ? (
            <Text style={styles.timer}>
              {issue.status === "awaiting_payment" ? "Complete the payment in " : "Choose in "}
              <Text style={{ fontWeight: "700", color: "#c2410c" }}>{clock(secondsLeft)}</Text>
              {issue.status === "awaiting_payment"
                ? ", otherwise the item(s) will be removed"
                : `, otherwise we'll remove ${many ? "them" : "it"}${prepaid ? " and refund you" : ""}`}
            </Text>
          ) : null}
        </View>
        <Pressable onPress={() => setDismissed(true)} disabled={Boolean(busy)} hitSlop={8} style={{ padding: 4 }}>
          <X size={20} color="#6a7282" />
        </Pressable>
      </View>

      <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {payment ? (
          <View style={styles.payBox}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: "#78350f" }}>
              Pay {rupees(payment.quote?.extra)} more for the replacement
            </Text>
            <Text style={{ fontSize: 12, color: "#92400e", marginTop: 4 }}>
              Wallet balance {rupees(payment.quote?.walletBalance)}
              {payment.quote?.shortfall > 0 ? ` · add ${rupees(Math.ceil(payment.quote.shortfall))} to continue` : ""}
            </Text>
            <Pressable onPress={payShortfall} disabled={Boolean(busy)} style={[styles.btn, styles.payBtn, busy && styles.dim]}>
              {busy === "pay" || busy === "replace" ? <Spinner size={16} color="#ffffff" /> : null}
              <Text style={styles.btnTextWhite}>
                {payment.quote?.shortfall > 0 ? `Add ${rupees(Math.ceil(payment.quote.shortfall))} & confirm` : "Pay from wallet & confirm"}
              </Text>
            </Pressable>
            <Pressable onPress={() => respond({ action: "remove" }, "remove")} disabled={Boolean(busy)} style={[styles.btn, busy && styles.dim]}>
              {busy === "remove" ? <Spinner size={16} color="#364153" /> : null}
              <Text style={{ fontSize: 14, fontWeight: "600", color: "#364153" }}>Skip the replacement, just remove the item(s)</Text>
            </Pressable>
          </View>
        ) : mode === "replace" ? (
          <View style={{ gap: 12 }}>
            <View style={styles.search}>
              <Search size={16} color="#99a1af" />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search the menu"
                placeholderTextColor="#99a1af"
                style={styles.searchInput}
              />
            </View>
            <View style={styles.menu}>
              {filteredMenu.length === 0 ? <Text style={{ padding: 16, fontSize: 14, color: "#6a7282" }}>No dishes found</Text> : null}
              {filteredMenu.map((m, i) => {
                const key = `${m.itemId}|${m.variantId || ""}`;
                const qty = picked[key] || 0;
                return (
                  <View key={key} style={[styles.dish, i > 0 && styles.dishBorder]}>
                    <VegMark isVeg={m.foodType === "Veg"} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "500", color: "#101828" }}>
                        {m.name}
                        {m.variantName ? ` (${m.variantName})` : ""}
                      </Text>
                      <Text style={{ fontSize: 12, color: "#6a7282" }}>{rupees(m.price)}</Text>
                    </View>
                    {qty === 0 ? (
                      <Pressable onPress={() => setPicked((p) => ({ ...p, [key]: 1 }))} style={styles.add}>
                        <Text style={styles.addText}>ADD</Text>
                      </Pressable>
                    ) : (
                      <View style={styles.stepper}>
                        <Pressable onPress={() => setPicked((p) => ({ ...p, [key]: qty - 1 }))} hitSlop={6} style={{ padding: 4 }}>
                          <Minus size={14} color="#15803d" />
                        </Pressable>
                        <Text style={styles.qty}>{qty}</Text>
                        <Pressable onPress={() => setPicked((p) => ({ ...p, [key]: Math.min(20, qty + 1) }))} hitSlop={6} style={{ padding: 4 }}>
                          <Plus size={14} color="#15803d" />
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
            <View style={styles.quoteBox}>
              {quoteLoading ? (
                <Spinner size={16} color="#6a7282" />
              ) : quote ? (
                <QuoteLine quote={quote} prepaid={prepaid} />
              ) : (
                <Text style={{ fontSize: 12, color: "#6a7282" }}>Add dishes to see the new total</Text>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                onPress={() => {
                  setMode("choose");
                  setPicked({});
                }}
                disabled={Boolean(busy)}
                style={[styles.btn, styles.outline, { flex: 1 }, busy && styles.dim]}
              >
                <Text style={{ fontSize: 14, fontWeight: "600", color: "#364153" }}>Back</Text>
              </Pressable>
              <Pressable
                onPress={() => respond({ action: "replace", items: pickedItems }, "replace")}
                disabled={!quote || quoteLoading || Boolean(busy)}
                style={[styles.btn, { flex: 1, backgroundColor: "#16a34a" }, (!quote || quoteLoading || busy) && styles.dim]}
              >
                {busy === "replace" ? <Spinner size={16} color="#ffffff" /> : null}
                <Text style={styles.btnTextWhite}>Confirm</Text>
              </Pressable>
            </View>
          </View>
        ) : mode === "confirmCancel" ? (
          <View style={styles.cancelBox}>
            <Text style={{ fontSize: 14, fontWeight: "600", color: "#991b1b" }}>Cancel the whole order?</Text>
            <Text style={{ fontSize: 12, color: "#b91c1c", marginTop: 4 }}>
              {prepaid ? "You'll get a full refund." : "You won't be charged anything."}
            </Text>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
              <Pressable onPress={() => setMode("choose")} disabled={Boolean(busy)} style={[styles.btn, styles.outline, { flex: 1, backgroundColor: "#ffffff" }]}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: "#364153" }}>Keep order</Text>
              </Pressable>
              <Pressable
                onPress={() => respond({ action: "cancel" }, "cancel")}
                disabled={Boolean(busy)}
                style={[styles.btn, { flex: 1, backgroundColor: "#dc2626" }, busy && styles.dim]}
              >
                {busy === "cancel" ? <Spinner size={16} color="#ffffff" /> : null}
                <Text style={styles.btnTextWhite}>Cancel order</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <Pressable onPress={() => respond({ action: "remove" }, "remove")} disabled={Boolean(busy)} style={[styles.option, styles.optionMain, busy && styles.dim]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {busy === "remove" ? <Spinner size={16} color="#364153" /> : null}
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#166534" }}>Remove {many ? "them" : "it"} & continue</Text>
              </View>
              <QuoteLine quote={data?.removeQuote} prepaid={prepaid} />
              {prepaid && data?.removeQuote?.refund > 0 ? (
                <Text style={{ fontSize: 11, color: "#6a7282", marginTop: 2 }}>
                  {data?.paymentMethod === "wallet" ? "Refunded to your wallet instantly" : "Refunded to your original payment method"}
                </Text>
              ) : null}
            </Pressable>

            {canReplace ? (
              <Pressable onPress={() => setMode("replace")} disabled={Boolean(busy)} style={[styles.option, busy && styles.dim]}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#101828" }}>Replace with something else</Text>
                <Text style={{ fontSize: 12, color: "#4a5565", marginTop: 4 }}>
                  Pick other dishes from this restaurant.
                  {prepaid ? " Pay the difference from your wallet, or get the difference back." : ""}
                </Text>
              </Pressable>
            ) : null}

            <Pressable onPress={() => setMode("confirmCancel")} disabled={Boolean(busy)} style={[styles.btn, busy && styles.dim]}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: "#dc2626" }}>Cancel the whole order</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#ffedd5", alignItems: "center", justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "700", color: "#101828" },
  items: { fontSize: 14, color: "#4a5565", marginTop: 2 },
  timer: { fontSize: 12, color: "#6a7282", marginTop: 4 },
  body: { paddingHorizontal: 20, paddingBottom: 20, gap: 12 },
  quote: { fontSize: 12, marginTop: 4 },
  option: { borderRadius: 16, borderWidth: 1, borderColor: "#e5e7eb", padding: 16 },
  optionMain: { borderWidth: 2, borderColor: "#16a34a", backgroundColor: "#f0fdf4" },
  btn: { minHeight: 44, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12 },
  outline: { borderWidth: 1, borderColor: "#d1d5dc" },
  btnTextWhite: { fontSize: 14, fontWeight: "600", color: "#ffffff" },
  dim: { opacity: 0.55 },
  payBox: { borderRadius: 16, borderWidth: 1, borderColor: "#fde68a", backgroundColor: "#fffbeb", padding: 16, gap: 8 },
  payBtn: { backgroundColor: "#d97706", marginTop: 4 },
  cancelBox: { borderRadius: 16, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fef2f2", padding: 16 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 12 },
  searchInput: { ...inputFont, flex: 1, fontSize: 14, color: "#101828", paddingVertical: 10 },
  menu: { borderRadius: 12, borderWidth: 1, borderColor: "#f3f4f6" },
  dish: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  dishBorder: { borderTopWidth: 1, borderTopColor: "#f3f4f6" },
  add: { borderRadius: 8, borderWidth: 1, borderColor: "#16a34a", paddingHorizontal: 12, paddingVertical: 4 },
  addText: { fontSize: 12, fontWeight: "700", color: "#15803d" },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 8, borderWidth: 1, borderColor: "#16a34a", paddingHorizontal: 4 },
  qty: { fontSize: 12, fontWeight: "700", color: "#15803d", minWidth: 16, textAlign: "center" },
  quoteBox: { borderRadius: 12, backgroundColor: "#f9fafb", paddingHorizontal: 12, paddingVertical: 8, minHeight: 40, justifyContent: "center" },
  reopen: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 96,
    zIndex: 60,
    borderRadius: 16,
    backgroundColor: "#ea580c",
    paddingHorizontal: 16,
    paddingVertical: 12,
    elevation: 6,
  },
  reopenText: { fontSize: 14, fontWeight: "600", color: "#ffffff", textAlign: "center" },
});
