// Port of pages/restaurant/TakeawayOrders.jsx (the "Take Away" bottom tab): the take away on/off
// switch, New / Preparing / Ready / Completed tabs over the restaurant's self-pickup orders, and
// the two sheets: prep time for a "pickup later" accept, and the customer's 4-digit OTP handover.
// The web polls every 8 s while mounted; tab screens stay mounted here, so the poll runs only
// while this tab is focused and the app is in the foreground. Pull to refresh is native-only.
import { useFocusEffect } from "expo-router";
import { CalendarClock, CheckCircle2, Clock, KeyRound, Minus, Plus, ShoppingBag, Zap } from "lucide-react-native";
import { useCallback, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View } from "react-native";
import { acceptOrder, markOrderReady, rejectOrder } from "../../api/orders";
import { getTakeawayOrders, getTakeawaySettings, setTakeawayEnabled, verifyTakeawayOtp } from "../../api/takeaway";
import { confirmAsync } from "../../components/menu/common";
import { useShellBottomInset } from "../../components/shell/BottomNavOrders";
import RestaurantModal from "../../components/shell/RestaurantModal";
import { Skeleton, Switch, Text, toast } from "../../components/ui";
import { useScopedFont } from "../../components/ui/Text";
import { withProtected } from "../../navigation/Protected";
import { tw } from "../../theme/tokens";

const ACCENT = "#7e3866";
const POLL_MS = 8000;
const TICK_MS = 15000;

const TABS = [
  { id: "new", label: "New", match: (s) => s === "created" },
  { id: "preparing", label: "Preparing", match: (s) => s === "confirmed" || s === "preparing" },
  { id: "ready", label: "Ready", match: (s) => s === "ready_for_pickup" },
  { id: "done", label: "Completed", match: (s) => s === "delivered" || String(s).includes("cancel") },
];
const ACTIVE = ["confirmed", "preparing", "ready_for_pickup"];

const fmtTime = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
const fmtDateTime = (d) =>
  new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });

function OrderRow({ order: o, now, busy, onAccept, onReject, onReady, onVerify }) {
  const t = o.takeaway || {};
  const readyBy = t.readyBy || o.prepReadyBy;
  const customer = o.userId?.name || o.customerName || "Customer";
  const instant = t.mode !== "later";
  const reached = t.customerReached === true && ACTIVE.includes(o.orderStatus);
  const minMin = t.instantMinMinutes || 25;
  const maxMin = t.instantMaxMinutes || 30;
  const minsLeft = readyBy ? Math.round((new Date(readyBy).getTime() - now) / 60000) : 0;

  return (
    <View style={[styles.card, reached && styles.cardReached]}>
      <View style={styles.rowBetween}>
        <View style={styles.flexShrink}>
          <Text style={styles.orderId}>#{o.order_id || o.orderId || o._id}</Text>
          <Text style={styles.meta}>
            {customer} · {o.createdAt ? fmtDateTime(o.createdAt) : ""}
          </Text>
        </View>
        <View style={[styles.modePill, { backgroundColor: instant ? tw.orange50 : tw.blue50 }]}>
          {instant ? <Zap size={12} color="#ca3500" /> : <CalendarClock size={12} color="#1447e6" />}
          <Text style={[styles.modeText, { color: instant ? "#ca3500" : "#1447e6" }]}>
            {instant ? "INSTANT PICKUP" : "PICKUP LATER"}
          </Text>
        </View>
      </View>

      <View style={styles.items}>
        {(o.items || []).map((i, n) => (
          <Text key={n} style={[styles.item, n > 0 && styles.itemDivider]}>
            <Text style={styles.itemQty}>{i.quantity} ×</Text> {i.name}
            {i.variantName ? <Text style={styles.itemVariant}> ({i.variantName})</Text> : null}
          </Text>
        ))}
      </View>

      {o.orderStatus === "created" ? (
        <Text style={styles.timingNote}>
          {instant ? (
            <>
              <Text style={styles.bold}>Instant pickup:</Text> the customer will arrive within {minMin}–{maxMin} minutes.
              You must have this ready in {minMin} minutes.
            </>
          ) : (
            <>
              <Text style={styles.bold}>Pickup later:</Text> the customer will collect at{" "}
              <Text style={styles.bold}>{t.pickupAt ? fmtDateTime(t.pickupAt) : "-"}</Text>. Enter how long you need to
              prepare it.
            </>
          )}
        </Text>
      ) : null}

      {ACTIVE.includes(o.orderStatus) && readyBy ? (
        <View style={styles.readyRow}>
          <Clock size={16} color={ACCENT} />
          <Text style={styles.readyText}>
            {o.orderStatus === "ready_for_pickup" ? "Waiting for the customer" : "Must be ready by"}{" "}
            <Text style={styles.bold}>{fmtTime(readyBy)}</Text>
            {o.orderStatus !== "ready_for_pickup" ? (
              <Text style={{ color: minsLeft < 0 ? tw.red600 : tw.gray500 }}>
                {" "}
                ({minsLeft >= 0 ? `${minsLeft} min left` : `${-minsLeft} min overdue`})
              </Text>
            ) : null}
          </Text>
        </View>
      ) : null}

      {o.orderStatus === "delivered" ? (
        <Text style={[styles.doneText, { color: t.noShow ? tw.gray500 : tw.green700 }]}>
          {t.noShow ? "Customer did not collect (no-show)" : `Handed over ${t.handedOverAt ? fmtDateTime(t.handedOverAt) : ""}`}
        </Text>
      ) : null}
      {String(o.orderStatus).includes("cancel") ? <Text style={[styles.doneText, { color: tw.red600 }]}>Cancelled</Text> : null}

      {reached ? (
        <View style={styles.reachedBox}>
          <View style={styles.reachedLeft}>
            <View style={styles.reachedDot} />
            <Text style={styles.reachedText}>Customer has reached the restaurant!</Text>
          </View>
          {t.customerReachedAt ? <Text style={styles.reachedTime}>{fmtTime(t.customerReachedAt)}</Text> : null}
        </View>
      ) : null}

      <View style={styles.footer}>
        <Text style={styles.total}>
          ₹{Math.round(o.pricing?.total || 0)} · {o.payment?.method === "wallet" ? "Paid via Wallet" : "Paid online"}
        </Text>
        <View style={styles.actions}>
          {o.orderStatus === "created" ? (
            <>
              <Pressable disabled={busy} onPress={() => onReject(o)} style={[styles.btnOutline, busy && styles.disabled]}>
                <Text style={styles.btnOutlineText}>Reject</Text>
              </Pressable>
              <Pressable disabled={busy} onPress={() => onAccept(o)} style={[styles.btn, busy && styles.disabled]}>
                <Text style={styles.btnText}>{busy ? "..." : "Accept"}</Text>
              </Pressable>
            </>
          ) : null}
          {(o.orderStatus === "confirmed" || o.orderStatus === "preparing") && !reached ? (
            <Pressable disabled={busy} onPress={() => onReady(o)} style={[styles.btn, busy && styles.disabled]}>
              <Text style={styles.btnText}>{busy ? "..." : "Mark ready"}</Text>
            </Pressable>
          ) : null}
          {o.orderStatus === "ready_for_pickup" || reached ? (
            <Pressable onPress={() => onVerify(o)} style={[styles.btn, styles.btnGreen]}>
              <KeyRound size={14} color="#ffffff" />
              <Text style={styles.btnText}>Verify & Continue</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function TakeawayOrdersScreen() {
  const bottomInset = useShellBottomInset();
  const otpFont = useScopedFont("900");
  const [enabled, setEnabled] = useState(null);
  const [toggling, setToggling] = useState(false);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState("new");
  const [busyId, setBusyId] = useState("");
  const [acceptFor, setAcceptFor] = useState(null); // pickup-later order awaiting a prep time
  const [prepTime, setPrepTime] = useState(20);
  const [otpFor, setOtpFor] = useState(null);
  const [otp, setOtp] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const listRef = useRef(null);

  const loadOrders = useCallback(async () => {
    try {
      const res = await getTakeawayOrders({ limit: 100 });
      setOrders(res?.data?.orders || res?.data?.data || []);
    } catch (err) {
      toast.error(err?.message || "Could not load take away orders");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      getTakeawaySettings()
        .then((res) => setEnabled(res?.data?.takeawayEnabled === true))
        .catch(() => setEnabled((prev) => prev ?? false));
      let poll = null;
      let tick = null;
      const stop = () => {
        clearInterval(poll);
        clearInterval(tick);
        poll = null;
        tick = null;
      };
      const start = () => {
        stop();
        loadOrders();
        setNow(Date.now());
        poll = setInterval(loadOrders, POLL_MS);
        tick = setInterval(() => setNow(Date.now()), TICK_MS);
      };
      if (AppState.currentState === "active" || AppState.currentState == null) start();
      const sub = AppState.addEventListener("change", (next) => (next === "active" ? start() : stop()));
      return () => {
        stop();
        sub.remove();
      };
    }, [loadOrders]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadOrders();
    setRefreshing(false);
  };

  const toggle = async () => {
    const next = !enabled;
    setToggling(true);
    try {
      await setTakeawayEnabled(next);
      setEnabled(next);
      toast.success(
        next
          ? "Take away is ON. Customers can now order take away from you."
          : "Take away is OFF. No new take away orders. Orders already placed will still be completed.",
      );
    } catch (err) {
      toast.error(err?.message || "Could not update take away");
    } finally {
      setToggling(false);
    }
  };

  const counts = useMemo(() => {
    const c = {};
    TABS.forEach((t) => {
      c[t.id] = orders.filter((o) => t.match(o.orderStatus)).length;
    });
    return c;
  }, [orders]);

  const visible = useMemo(() => {
    const t = TABS.find((x) => x.id === tab);
    return orders.filter((o) => t.match(o.orderStatus));
  }, [orders, tab]);

  const switchTab = (id) => {
    setTab(id);
    listRef.current?.scrollToOffset?.({ offset: 0, animated: false });
  };

  const accept = async (order, prep) => {
    setBusyId(order._id);
    try {
      await acceptOrder(order._id, prep);
      toast.success("Order accepted");
      setAcceptFor(null);
      await loadOrders();
      switchTab("preparing");
    } catch (err) {
      toast.error(err?.message || "Could not accept the order");
    } finally {
      setBusyId("");
    }
  };

  const onAccept = (order) => {
    if (order.takeaway?.mode === "later") {
      setPrepTime(20);
      setAcceptFor(order);
    } else {
      // Instant pickup: no prep time to choose; it must be ready within the instant window.
      accept(order, null);
    }
  };

  const onReject = async (order) => {
    if (!(await confirmAsync("Reject this order? The customer will be refunded."))) return;
    setBusyId(order._id);
    try {
      await rejectOrder(order._id, "Rejected by restaurant");
      toast.success("Order rejected");
      await loadOrders();
    } catch (err) {
      toast.error(err?.message || "Could not reject the order");
    } finally {
      setBusyId("");
    }
  };

  const onReady = async (order) => {
    setBusyId(order._id);
    try {
      await markOrderReady(order._id);
      toast.success("Marked ready. The customer has been notified.");
      await loadOrders();
      switchTab("ready");
    } catch (err) {
      toast.error(err?.message || "Could not mark ready");
    } finally {
      setBusyId("");
    }
  };

  const verify = async () => {
    if (!/^\d{4}$/.test(otp)) {
      toast.error("Enter the 4-digit OTP");
      return;
    }
    setBusyId(otpFor._id);
    try {
      await verifyTakeawayOtp(otpFor._id, otp);
      toast.success("OTP verified. Order handed over.");
      setOtpFor(null);
      setOtp("");
      await loadOrders();
      switchTab("done");
    } catch (err) {
      toast.error(err?.message || "Wrong OTP");
    } finally {
      setBusyId("");
    }
  };

  const maxPrep = (order) => {
    const pickupAt = order?.takeaway?.pickupAt;
    if (!pickupAt) return 180;
    return Math.max(1, Math.min(180, Math.floor((new Date(pickupAt).getTime() - now) / 60000)));
  };

  const header = (
    <>
      <View style={styles.toggleCard}>
        <View style={styles.flexShrink}>
          <View style={styles.titleRow}>
            <ShoppingBag size={20} color={ACCENT} />
            <Text style={styles.title}>Take Away</Text>
          </View>
          <Text style={styles.toggleSub}>
            {enabled
              ? "ON: customers can see you on the Take Away page and order for pickup."
              : "OFF: you are hidden from Take Away and get no new take away orders. Orders already placed will still be completed."}
          </Text>
        </View>
        <Switch value={Boolean(enabled)} onValueChange={toggle} disabled={enabled === null || toggling} />
      </View>

      <View style={styles.tabs}>
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <Pressable key={t.id} onPress={() => switchTab(t.id)} style={[styles.tab, active && styles.tabActive]}>
              <Text numberOfLines={1} style={[styles.tabText, active && styles.tabTextActive]}>
                {t.label}
              </Text>
              {counts[t.id] > 0 ? (
                <View style={styles.count}>
                  <Text style={styles.countText}>{counts[t.id]}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </>
  );

  return (
    <View style={styles.page}>
      <FlatList
        ref={listRef}
        data={loading ? [] : visible}
        keyExtractor={(o) => String(o._id)}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? <Skeleton style={styles.skeleton} /> : <Text style={styles.empty}>No take away orders here.</Text>
        }
        renderItem={({ item }) => (
          <OrderRow
            order={item}
            now={now}
            busy={busyId === item._id}
            onAccept={onAccept}
            onReject={onReject}
            onReady={onReady}
            onVerify={(o) => {
              setOtp("");
              setOtpFor(o);
            }}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        contentContainerStyle={[styles.content, { paddingBottom: bottomInset + 16 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[ACCENT]} />}
        keyboardShouldPersistTaps="handled"
      />

      {/* Pickup-later accept: the restaurant enters the prep time */}
      <RestaurantModal
        open={Boolean(acceptFor)}
        onClose={() => setAcceptFor(null)}
        title="Accept pickup-later order"
        variant="sheet"
      >
        {acceptFor ? (
          <>
            <Text style={styles.sheetText}>
              Customer will collect at <Text style={styles.bold}>{fmtDateTime(acceptFor.takeaway.pickupAt)}</Text>. How long
              do you need to prepare this order?
            </Text>
            <View style={styles.stepper}>
              <Pressable
                style={styles.stepBtn}
                onPress={() => setPrepTime((p) => Math.max(1, p - 5))}
                accessibilityLabel="Decrease"
              >
                <Minus size={16} color={tw.gray900} />
              </Pressable>
              <Text style={styles.stepValue}>{prepTime} min</Text>
              <Pressable
                style={styles.stepBtn}
                onPress={() => setPrepTime((p) => Math.min(maxPrep(acceptFor), p + 5))}
                accessibilityLabel="Increase"
              >
                <Plus size={16} color={tw.gray900} />
              </Pressable>
            </View>
            <Text style={styles.stepHint}>
              The customer will see this preparation time. Max {maxPrep(acceptFor)} min.
            </Text>
            <Pressable
              disabled={busyId === acceptFor._id}
              onPress={() => accept(acceptFor, Math.min(prepTime, maxPrep(acceptFor)))}
              style={[styles.sheetBtn, { backgroundColor: ACCENT }, busyId === acceptFor._id && styles.disabled]}
            >
              {busyId === acceptFor._id ? <ActivityIndicator size={16} color="#ffffff" /> : null}
              <Text style={styles.sheetBtnText}>Accept order</Text>
            </Pressable>
          </>
        ) : null}
      </RestaurantModal>

      {/* Customer OTP */}
      <RestaurantModal open={Boolean(otpFor)} onClose={() => setOtpFor(null)} title="Customer OTP" variant="sheet">
        {otpFor ? (
          <>
            <Text style={styles.sheetText}>
              Ask the customer for the 4-digit OTP shown in their app, then hand over the order.
            </Text>
            <TextInput
              value={otp}
              onChangeText={(v) => setOtp(v.replace(/\D/g, "").slice(0, 4))}
              keyboardType="number-pad"
              inputMode="numeric"
              maxLength={4}
              placeholder="••••"
              placeholderTextColor={tw.gray300}
              autoFocus
              onSubmitEditing={verify}
              selectionColor={ACCENT}
              style={[styles.otpInput, otpFont]}
            />
            <Pressable
              disabled={busyId === otpFor._id || otp.length !== 4}
              onPress={verify}
              style={[styles.sheetBtn, styles.btnGreen, (busyId === otpFor._id || otp.length !== 4) && styles.disabled]}
            >
              {busyId === otpFor._id ? (
                <ActivityIndicator size={16} color="#ffffff" />
              ) : (
                <CheckCircle2 size={16} color="#ffffff" />
              )}
              <Text style={styles.sheetBtnText}>Verify & Mark Delivered</Text>
            </Pressable>
          </>
        ) : null}
      </RestaurantModal>
    </View>
  );
}

export default withProtected(TakeawayOrdersScreen);

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: tw.gray100 },
  content: { padding: 16 },
  flexShrink: { flexShrink: 1, minWidth: 0 },
  rowBetween: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  bold: { fontWeight: "700" },
  toggleCard: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 16,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tw.gray100,
    backgroundColor: "#ffffff",
    boxShadow: "0px 1px 2px rgba(0,0,0,0.05)",
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 18, fontWeight: "700", color: tw.gray900 },
  toggleSub: { marginTop: 2, fontSize: 12, lineHeight: 16, color: tw.gray500 },
  tabs: { flexDirection: "row", gap: 4, marginBottom: 12, padding: 4, borderRadius: 12, backgroundColor: tw.gray200 },
  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 8,
    borderRadius: 8,
  },
  tabActive: { backgroundColor: "#ffffff", boxShadow: "0px 1px 3px rgba(0,0,0,0.1)" },
  tabText: { flexShrink: 1, fontSize: 12, fontWeight: "700", color: tw.gray500 },
  tabTextActive: { color: ACCENT },
  count: { minWidth: 16, paddingHorizontal: 5, borderRadius: 9999, backgroundColor: ACCENT, alignItems: "center" },
  countText: { fontSize: 10, lineHeight: 15, fontWeight: "700", color: "#ffffff" },
  skeleton: { height: 112, borderRadius: 16, backgroundColor: "#ffffff" },
  empty: { paddingVertical: 64, textAlign: "center", fontSize: 14, color: tw.gray500 },
  separator: { height: 12 },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tw.gray100,
    backgroundColor: "#ffffff",
    boxShadow: "0px 1px 2px rgba(0,0,0,0.05)",
  },
  cardReached: { borderColor: "#00d492", boxShadow: "0px 0px 0px 3px #d0fae5" },
  orderId: { fontSize: 15, fontWeight: "700", color: tw.gray900 },
  meta: { fontSize: 12, color: tw.gray500, marginTop: 1 },
  modePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
  },
  modeText: { fontSize: 10, fontWeight: "700" },
  items: { marginTop: 12 },
  item: { paddingVertical: 6, fontSize: 14, color: tw.gray900 },
  itemDivider: { borderTopWidth: 1, borderTopColor: tw.gray50 },
  itemQty: { fontWeight: "600" },
  itemVariant: { color: tw.gray500 },
  timingNote: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "#fffbeb",
    fontSize: 12,
    lineHeight: 17,
    color: "#7b3306",
  },
  readyRow: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  readyText: { flexShrink: 1, fontSize: 14, color: tw.gray700 },
  doneText: { marginTop: 12, fontSize: 12, fontWeight: "600" },
  reachedBox: {
    marginTop: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#a4f4cf",
    backgroundColor: "#ecfdf5",
  },
  reachedLeft: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  reachedDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#00bc7d" },
  reachedText: { flexShrink: 1, fontSize: 12, fontWeight: "700", color: "#006045" },
  reachedTime: { fontSize: 12, fontWeight: "500", color: "#007a55" },
  footer: { marginTop: 12, gap: 8 },
  total: { fontSize: 14, fontWeight: "700", color: tw.gray900 },
  actions: { flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 },
  btn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: ACCENT,
  },
  btnGreen: { backgroundColor: tw.green600, boxShadow: "0px 1px 2px rgba(0,0,0,0.05)" },
  btnText: { fontSize: 12, fontWeight: "700", color: "#ffffff" },
  btnOutline: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: "#ffc9c9" },
  btnOutlineText: { fontSize: 12, fontWeight: "700", color: tw.red600 },
  disabled: { opacity: 0.5 },
  sheetText: { fontSize: 14, lineHeight: 20, color: tw.gray600 },
  stepper: { marginVertical: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16 },
  stepBtn: { padding: 8, borderRadius: 9999, borderWidth: 1, borderColor: tw.gray200 },
  stepValue: { minWidth: 90, textAlign: "center", fontSize: 24, fontWeight: "900", color: tw.gray900 },
  stepHint: { marginBottom: 12, textAlign: "center", fontSize: 12, color: tw.gray500 },
  sheetBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
  },
  sheetBtnText: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
  otpInput: {
    marginVertical: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: tw.gray200,
    textAlign: "center",
    fontSize: 30,
    letterSpacing: 15,
    color: tw.gray900,
  },
});
