// Port of pages/user/takeaway/TakeawayOrderDetails.jsx: a take away order (status hero + stepper,
// "I'm reached" slider that unlocks the pickup OTP, navigation, restaurant, bill). Polls every 6 s.
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  KeyRound,
  Lock,
  Map as MapIcon,
  MapPin,
  Navigation,
  Phone,
  ShoppingBag,
  Store,
  Wallet,
  XCircle,
  Zap,
} from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { getOrderDetails, markTakeawayReached } from "../../api";
import { extractOrder } from "../../components/orders/orderUtils";
import ReachedSlider from "../../components/takeaway/ReachedSlider";
import TakeawayNavigationMap from "../../components/takeaway/TakeawayNavigationMap";
import { FadeInUp } from "../../components/home/anim";
import { Screen, Text, toast } from "../../components/ui";
import { Skeleton } from "../../components/ui/primitives";
import { withProtected } from "../../navigation/Protected";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { usePullToRefresh } from "../../components/ui/RefreshScope";

const fmtTime = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
const fmtDateTime = (d) =>
  new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: true });

const STEPS = [
  { key: "placed", label: "Placed" },
  { key: "accepted", label: "Accepted" },
  { key: "ready", label: "Ready" },
  { key: "reached", label: "Reached" },
  { key: "collected", label: "Done" },
];

function stepIndex(status, reached) {
  switch (status) {
    case "created":
      return 0;
    case "confirmed":
    case "preparing":
      return reached ? 3 : 1;
    case "ready_for_pickup":
      return reached ? 3 : 2;
    case "delivered":
      return 4;
    default:
      return 0;
  }
}

function Line({ label, value, highlight = false, color }) {
  const n = Number(value) || 0;
  return (
    <View style={styles.line}>
      <Text style={[styles.lineText, { color: highlight ? color : undefined }]}>{label}</Text>
      <Text style={[styles.lineText, { fontWeight: highlight ? "700" : "500", color: highlight ? color : undefined }]}>
        {n < 0 ? `-₹${Math.abs(n).toFixed(2)}` : `₹${n.toFixed(2)}`}
      </Text>
    </View>
  );
}

function TakeawayOrderDetailsScreen() {
  const pullToRefresh = usePullToRefresh();
  const { orderId } = useLocalSearchParams();
  const { colors, isDark } = useTheme();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showMap, setShowMap] = useState(false);
  const [markingReached, setMarkingReached] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    async (force = false) => {
      try {
        const res = await getOrderDetails(orderId, { force });
        const o = extractOrder(res);
        if (!o) throw new Error("Order not found");
        setOrder(o);
        setError("");
      } catch (err) {
        setError(err?.data?.message || err?.message || "Could not load this order");
      } finally {
        setLoading(false);
      }
    },
    [orderId],
  );

  useEffect(() => {
    load(true);
    const poll = setInterval(() => load(true), 6000);
    const tick = setInterval(() => setNow(Date.now()), 15000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load]);

  const handleMarkReached = async () => {
    if (markingReached) return;
    setMarkingReached(true);
    try {
      const res = await markTakeawayReached(orderId);
      const updated = res?.data?.order;
      if (updated) setOrder(updated);
      else await load(true);
      toast.success("Pickup OTP unlocked! Show it at the counter.");
    } catch (err) {
      toast.error(err?.data?.message || "Could not mark as reached");
      await load(true);
    } finally {
      setMarkingReached(false);
    }
  };

  const restaurant = order?.restaurantId && typeof order.restaurantId === "object" ? order.restaurantId : {};
  const coords = restaurant.location?.coordinates;
  const dest = useMemo(
    () =>
      Array.isArray(coords) && coords.length === 2 && Number.isFinite(coords[0]) && Number.isFinite(coords[1])
        ? { lat: coords[1], lng: coords[0], name: restaurant.restaurantName || "Restaurant" }
        : null,
    [coords, restaurant.restaurantName],
  );

  const pageBg = isDark ? "#0a0a0a" : "#f5f5f7";
  const cardBg = isDark ? "#1a1a1a" : "#ffffff";
  const cardBorder = isDark ? "#27272a" : tw.gray100;
  const strong = isDark ? "#ffffff" : tw.gray900;
  const muted = isDark ? tw.gray400 : tw.gray500;
  const tint = `${colors.primary}1A`;
  const backToOrders = () => router.navigate("/orders");

  if (loading) {
    return (
      <Screen background={pageBg}>
        <View style={{ padding: 16, gap: 16 }}>
          <Skeleton style={{ height: 48, borderRadius: 16 }} />
          <Skeleton style={{ height: 176, borderRadius: 24 }} />
          <Skeleton style={{ height: 128, borderRadius: 24 }} />
          <Skeleton style={{ height: 160, borderRadius: 24 }} />
        </View>
      </Screen>
    );
  }

  if (error && !order) {
    return (
      <Screen background={pageBg}>
        <View style={styles.errorWrap}>
          <View style={[styles.errorCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
            <XCircle size={40} color="#ff2056" />
            <Text style={{ marginTop: 12, fontWeight: "700", textAlign: "center", color: strong }}>{error}</Text>
            <Pressable onPress={backToOrders} style={[styles.errorBtn, { backgroundColor: colors.primary }]}>
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#ffffff" }}>Back to Orders</Text>
            </Pressable>
          </View>
        </View>
      </Screen>
    );
  }

  const status = order.orderStatus;
  const t = order.takeaway || {};
  const cancelled = String(status).includes("cancel");
  const noShow = status === "delivered" && t.noShow;
  const done = status === "delivered" && !t.noShow;
  const active = ["confirmed", "preparing", "ready_for_pickup"].includes(status);
  const customerReached = t.customerReached === true;
  const idx = stepIndex(status, customerReached);
  const progressPct = cancelled ? 0 : idx / (STEPS.length - 1);
  const readyBy = t.readyBy || order.prepReadyBy;
  const minsLeft = readyBy ? Math.round((new Date(readyBy).getTime() - now) / 60000) : null;
  const phone = restaurant.primaryContactNumber || restaurant.ownerPhone || "";
  const address = [restaurant.addressLine1, restaurant.addressLine2, restaurant.area, restaurant.city, restaurant.state, restaurant.pincode]
    .filter(Boolean)
    .join(", ");
  const otp = String(order.handoverOtp || "");
  const otpDigits = otp ? otp.padEnd(4, "•").slice(0, 4).split("") : ["•", "•", "•", "•"];
  const pricing = order.pricing || {};
  const paidViaWallet = order.payment?.method === "wallet";

  const heroColors = cancelled
    ? ["#c70036", "#ec003f"]
    : done
      ? ["#007a55", "#009966"]
      : noShow
        ? ["#3f3f46", "#52525b"]
        : isDark
          ? ["#1f120b", "#2c1509", "#9a3412"]
          : ["#3a142c", "#55254b", "#7e3866"];

  const statusBadge = cancelled
    ? "Cancelled"
    : noShow
      ? "Not Collected"
      : done
        ? "Collected"
        : status === "created"
          ? "Waiting to Accept"
          : customerReached
            ? "OTP Unlocked"
            : status === "ready_for_pickup"
              ? "Ready for Pickup"
              : "Preparing";

  const statusTitle = cancelled
    ? "Order was cancelled"
    : noShow
      ? "Order not collected"
      : done
        ? "Order collected & delivered!"
        : status === "created"
          ? "Waiting for restaurant confirmation"
          : customerReached
            ? "Share OTP at the counter"
            : status === "ready_for_pickup"
              ? "Your order is ready for pickup!"
              : "Kitchen is preparing your order";

  const statusSub = cancelled
    ? order.payment?.status === "refunded" || order.payment?.refund?.status === "processed"
      ? "Refund has been processed to your original payment method."
      : "Any amount paid is being refunded to your original payment method."
    : noShow
      ? "This order was not collected in time and is non-refundable."
      : done
        ? "Thanks for picking up with Hunger. Enjoy your meal!"
        : status === "created"
          ? t.mode === "later" && t.pickupAt
            ? `Scheduled pickup at ${fmtDateTime(t.pickupAt)}. Auto-refund if not accepted.`
            : `Reach within ${t.instantMinMinutes || 25}–${t.instantMaxMinutes || 30} mins once accepted.`
          : customerReached
            ? "Restaurant has been notified to Verify & Continue handover."
            : readyBy
              ? `${t.mode === "later" ? "Pickup slot" : "Ready by"} ${fmtTime(readyBy)}${
                  minsLeft !== null && minsLeft > 0 && status !== "ready_for_pickup" ? ` · ${minsLeft} min left` : ""
                }`
              : "We'll alert you as soon as your bag is ready.";

  const card = [styles.card, { backgroundColor: cardBg, borderColor: cardBorder }];
  const chip = [styles.metaChip, { backgroundColor: isDark ? "#27272a" : tw.gray100 }];
  const chipText = { fontSize: 11, fontWeight: "600", color: isDark ? tw.gray300 : tw.gray600 };

  return (
    <Screen background={pageBg}>
      <View style={[styles.header, { backgroundColor: isDark ? "rgba(20,20,20,0.95)" : "rgba(255,255,255,0.95)", borderBottomColor: cardBorder }]}>
        <View style={styles.headerLeft}>
          <Pressable onPress={backToOrders} accessibilityLabel="Back" style={[styles.backBtn, { borderColor: isDark ? "#3f3f46" : tw.gray200, backgroundColor: cardBg }]}>
            <ArrowLeft size={18} color={isDark ? tw.gray100 : tw.gray800} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "800", color: strong }}>
              Take Away Order
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: "500", color: muted }}>
              #{order.order_id || order._id}
            </Text>
          </View>
        </View>
        <View style={[styles.pickupChip, { backgroundColor: tint }]}>
          <ShoppingBag size={12} color={colors.primary} />
          <Text style={[styles.pickupChipText, { color: colors.primary }]}>SELF PICKUP</Text>
        </View>
      </View>

      <ScrollView refreshControl={pullToRefresh} contentContainerStyle={styles.content}>
        <LinearGradient colors={heroColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View pointerEvents="none" style={styles.heroOrb} />
          <View style={styles.heroTop}>
            <View style={styles.statusBadge}>
              <View style={[styles.statusDot, { backgroundColor: active ? "#5ee9b5" : "#ffffff" }]} />
              <Text style={styles.statusBadgeText}>{statusBadge.toUpperCase()}</Text>
            </View>
            {order.prepTimeMinutes > 0 && active ? (
              <View style={styles.prepChip}>
                <Clock size={12} color="#ffffff" />
                <Text style={{ fontSize: 10, fontWeight: "700", color: "#ffffff" }}>{order.prepTimeMinutes} min prep</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.heroTitle}>{statusTitle}</Text>
          <Text style={styles.heroSub}>{statusSub}</Text>

          {!cancelled ? (
            <View style={styles.stepper}>
              <View style={styles.track} />
              <View style={[styles.trackFill, { width: `${progressPct * 100}%` }]} />
              {STEPS.map((s, i) => {
                const reached = i <= idx && !(noShow && i === 4);
                return (
                  <View key={s.key} style={styles.step}>
                    <View style={[styles.stepDot, reached ? styles.stepDotOn : styles.stepDotOff]}>
                      {reached ? (
                        <Check size={14} color="#052e16" strokeWidth={3} />
                      ) : (
                        <Text style={{ fontSize: 10, fontWeight: "700", color: "rgba(255,255,255,0.6)" }}>{i + 1}</Text>
                      )}
                    </View>
                    <Text style={[styles.stepLabel, { color: reached ? "#ffffff" : "rgba(255,255,255,0.55)" }]}>{s.label}</Text>
                  </View>
                );
              })}
            </View>
          ) : null}
        </LinearGradient>

        {active ? (
          <View style={[card, { gap: 14 }]}>
            {!customerReached ? (
              <>
                <View style={styles.lockRow}>
                  <View style={styles.lockLeft}>
                    <View style={[styles.lockIcon, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
                      <Lock size={20} color={muted} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: 14, fontWeight: "800", color: strong }}>Pickup OTP Locked</Text>
                      <Text style={{ fontSize: 12, color: muted }}>Slide below once you reach the restaurant</Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: "row", gap: 4 }}>
                    {[0, 1, 2, 3].map((k) => (
                      <View key={k} style={[styles.lockedDigit, { borderColor: isDark ? "#3f3f46" : tw.gray300, backgroundColor: isDark ? "#18181b" : tw.gray50 }]}>
                        <Text style={{ fontSize: 14, fontWeight: "900", color: isDark ? "#52525b" : tw.gray300 }}>•</Text>
                      </View>
                    ))}
                  </View>
                </View>
                <ReachedSlider busy={markingReached} onConfirm={handleMarkReached} />
              </>
            ) : (
              <FadeInUp style={[styles.otpBox, { backgroundColor: isDark ? "rgba(0,44,34,0.3)" : "rgba(236,253,245,0.7)" }]}>
                <View style={styles.otpBadge}>
                  <CheckCircle2 size={14} color="#ffffff" />
                  <Text style={{ fontSize: 10, fontWeight: "800", letterSpacing: 1, color: "#ffffff" }}>OTP UNLOCKED</Text>
                </View>
                <View style={styles.otpHint}>
                  <KeyRound size={16} color={isDark ? "#00d492" : "#009966"} />
                  <Text style={{ fontSize: 12, fontWeight: "600", color: isDark ? tw.gray200 : tw.gray700 }}>Share this 4-digit OTP at the counter</Text>
                </View>
                <View style={styles.otpDigits}>
                  {otpDigits.map((d, i) => (
                    <View key={i} style={[styles.otpDigit, { backgroundColor: cardBg, borderColor: isDark ? "#006045" : "#a4f4cf" }]}>
                      <Text style={{ fontSize: 24, fontWeight: "900", color: isDark ? "#00d492" : "#007a55" }}>{d}</Text>
                    </View>
                  ))}
                </View>
                <Text style={{ marginTop: 12, fontSize: 12, textAlign: "center", color: isDark ? tw.gray400 : tw.gray600 }}>
                  Restaurant can now tap <Text style={{ fontSize: 12, fontWeight: "700", color: isDark ? tw.gray300 : tw.gray700 }}>Verify & Continue</Text> to mark your order delivered.
                </Text>
              </FadeInUp>
            )}
          </View>
        ) : null}

        {active && dest ? (
          <View style={card}>
            <Text style={{ fontSize: 14, fontWeight: "800", color: strong }}>Leaving for the restaurant?</Text>
            <Text style={{ marginTop: 2, marginBottom: 12, fontSize: 12, color: muted }}>
              Follow the live route — you can also slide &quot;I&apos;m Reached&quot; inside the map.
            </Text>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <Pressable onPress={() => setShowMap(true)} style={[styles.navBtn, { backgroundColor: colors.primary }]}>
                <Navigation size={16} color="#ffffff" />
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#ffffff" }}>In this app</Text>
              </Pressable>
              <Pressable
                onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}&travelmode=driving`)}
                style={[styles.navBtn, { borderWidth: 2, borderColor: `${colors.primary}CC` }]}
              >
                <MapIcon size={16} color={colors.primary} />
                <Text style={{ fontSize: 12, fontWeight: "700", color: colors.primary }}>Google Maps</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <View style={card}>
          <Text style={[styles.kicker, { color: isDark ? tw.gray500 : tw.gray400 }]}>PICKUP LOCATION</Text>
          <View style={styles.pickupRow}>
            <View style={[styles.storeIcon, { backgroundColor: tint }]}>
              <Store size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "800", color: strong }}>
                {restaurant.restaurantName || "Restaurant"}
              </Text>
              {address ? (
                <View style={styles.addrRow}>
                  <MapPin size={14} color={muted} style={{ marginTop: 2 }} />
                  <Text style={{ flex: 1, fontSize: 12, lineHeight: 18, color: muted }}>{address}</Text>
                </View>
              ) : null}
            </View>
            {phone ? (
              <Pressable onPress={() => Linking.openURL(`tel:${phone}`)} style={[styles.callBtn, { backgroundColor: tint }]}>
                <Phone size={14} color={colors.primary} />
                <Text style={{ fontSize: 12, fontWeight: "700", color: colors.primary }}>Call</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={card}>
          <View style={styles.summaryHead}>
            <View style={styles.summaryTitle}>
              <FileText size={16} color={colors.primary} />
              <Text style={{ fontSize: 14, fontWeight: "800", color: strong }}>Order Summary</Text>
            </View>
            <View style={chip}>
              <Text style={{ fontSize: 10, fontWeight: "700", color: isDark ? tw.gray300 : tw.gray600 }}>
                {(order.items || []).reduce((s, i) => s + (Number(i.quantity) || 1), 0)} items
              </Text>
            </View>
          </View>
          {(order.items || []).map((i, n) => (
            <View key={`${i.itemId}-${n}`} style={[styles.itemRow, n > 0 && { borderTopWidth: 1, borderTopColor: cardBorder }]}>
              <View style={styles.itemLeft}>
                <View style={[styles.vegBox, { borderColor: i.isVeg !== false ? tw.green600 : tw.red600 }]}>
                  <View style={[styles.vegDot, { backgroundColor: i.isVeg !== false ? tw.green600 : tw.red600 }]} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 14, fontWeight: "600", color: strong }}>
                    {i.quantity} × {i.name}
                  </Text>
                  {i.variantName || i.toppings?.length > 0 ? (
                    <Text style={{ fontSize: 11, color: muted }}>{[i.variantName, ...(i.toppings || []).map((x) => x.name)].filter(Boolean).join(", ")}</Text>
                  ) : null}
                </View>
              </View>
              <Text style={{ fontSize: 14, fontWeight: "700", color: strong }}>₹{(Number(i.price) * Number(i.quantity)).toFixed(2)}</Text>
            </View>
          ))}
          <View style={[styles.bill, { borderTopColor: isDark ? "#3f3f46" : tw.gray200 }]}>
            <Line label="Item Total" value={pricing.subtotal} />
            {Number(pricing.platformFee) > 0 ? <Line label="Platform Fee" value={pricing.platformFee} /> : null}
            {Number(pricing.packagingFee) > 0 ? <Line label="Packaging Charges" value={pricing.packagingFee} /> : null}
            {Number(pricing.tax) > 0 ? <Line label="GST" value={pricing.tax} /> : null}
            {Number(pricing.discount) > 0 ? <Line label="Discount" value={-pricing.discount} highlight color={colors.primary} /> : null}
            <View style={[styles.line, styles.totalRow, { borderTopColor: isDark ? "#3f3f46" : tw.gray200 }]}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: strong }}>Total Paid</Text>
              <Text style={{ fontSize: 16, fontWeight: "800", color: isDark ? "#00d492" : "#007a55" }}>₹{Number(pricing.total || 0).toFixed(2)}</Text>
            </View>
          </View>
          <View style={[styles.metaRow, { borderTopColor: cardBorder }]}>
            <View style={chip}>
              {t.mode === "later" ? <CalendarClock size={12} color={colors.primary} /> : <Zap size={12} color={colors.primary} />}
              <Text style={chipText}>{t.mode === "later" ? `Pickup Later${t.pickupAt ? ` · ${fmtTime(t.pickupAt)}` : ""}` : "Instant Pickup"}</Text>
            </View>
            <View style={chip}>
              {paidViaWallet ? <Wallet size={12} color="#009966" /> : <CreditCard size={12} color={colors.primary} />}
              <Text style={chipText}>{paidViaWallet ? "Paid via Wallet" : "Paid Online"}</Text>
            </View>
            {order.createdAt ? (
              <View style={chip}>
                <Clock size={12} color={tw.gray400} />
                <Text style={chipText}>{fmtDateTime(order.createdAt)}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </ScrollView>

      {showMap && dest ? (
        <TakeawayNavigationMap
          destination={dest}
          onClose={() => setShowMap(false)}
          customerReached={customerReached}
          markingReached={markingReached}
          onMarkReached={handleMarkReached}
          otp={otp}
        />
      ) : null}
    </Screen>
  );
}

export default withProtected(TakeawayOrderDetailsScreen);

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottomWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 },
  backBtn: { height: 36, width: 36, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  pickupChip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pickupChipText: { fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 64, gap: 16 },
  card: { borderRadius: 24, borderWidth: 1, padding: 16, boxShadow: "0px 1px 3px rgba(0,0,0,0.1), 0px 1px 2px -1px rgba(0,0,0,0.1)" },
  hero: { overflow: "hidden", borderRadius: 24, padding: 20, boxShadow: "0px 14px 34px -12px rgba(15,23,42,0.35)" },
  heroOrb: { position: "absolute", right: -48, top: -48, height: 160, width: 160, borderRadius: 80, backgroundColor: "rgba(255,255,255,0.1)" },
  heroTop: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  statusBadge: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.18)", paddingHorizontal: 12, paddingVertical: 4 },
  statusDot: { height: 6, width: 6, borderRadius: 3 },
  statusBadgeText: { fontSize: 10, fontWeight: "800", letterSpacing: 1, color: "#ffffff" },
  prepChip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.2)", paddingHorizontal: 10, paddingVertical: 4 },
  heroTitle: { marginTop: 12, fontSize: 20, fontWeight: "900", letterSpacing: -0.5, lineHeight: 26, color: "#ffffff" },
  heroSub: { marginTop: 4, fontSize: 12, lineHeight: 18, color: "rgba(255,255,255,0.85)" },
  stepper: { marginTop: 20, flexDirection: "row", justifyContent: "space-between" },
  track: { position: "absolute", left: 12, right: 12, top: 12, height: 2, backgroundColor: "rgba(255,255,255,0.25)" },
  trackFill: { position: "absolute", left: 12, top: 12, height: 2, maxWidth: "94%", backgroundColor: "#5ee9b5" },
  step: { alignItems: "center", gap: 6, zIndex: 1 },
  stepDot: { height: 24, width: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  stepDotOn: { borderColor: "#5ee9b5", backgroundColor: "#00d492" },
  stepDotOff: { borderColor: "rgba(255,255,255,0.4)", backgroundColor: "rgba(0,0,0,0.2)" },
  stepLabel: { fontSize: 10, fontWeight: "700" },
  lockRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  lockLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 },
  lockIcon: { height: 44, width: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  lockedDigit: { height: 32, width: 28, borderRadius: 8, borderWidth: 1, borderStyle: "dashed", alignItems: "center", justifyContent: "center" },
  otpBox: { borderRadius: 16, borderWidth: 2, borderStyle: "dashed", borderColor: "rgba(0,212,146,0.7)", padding: 16, alignItems: "center" },
  otpBadge: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: "#009966", paddingHorizontal: 12, paddingVertical: 4 },
  otpHint: { marginTop: 10, flexDirection: "row", alignItems: "center", gap: 6 },
  otpDigits: { marginTop: 12, flexDirection: "row", gap: 10 },
  otpDigit: { height: 56, width: 48, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center", boxShadow: "0px 1px 2px rgba(0,0,0,0.05)" },
  navBtn: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 999, paddingVertical: 12 },
  kicker: { marginBottom: 10, fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  pickupRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  storeIcon: { height: 44, width: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  addrRow: { marginTop: 2, flexDirection: "row", alignItems: "flex-start", gap: 4 },
  callBtn: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  summaryHead: { marginBottom: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  summaryTitle: { flexDirection: "row", alignItems: "center", gap: 8 },
  itemRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12, paddingVertical: 10 },
  itemLeft: { flexDirection: "row", alignItems: "flex-start", gap: 8, flex: 1, minWidth: 0 },
  vegBox: { marginTop: 4, height: 14, width: 14, borderRadius: 3, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  vegDot: { height: 6, width: 6, borderRadius: 3 },
  bill: { marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderStyle: "dashed", gap: 6 },
  line: { flexDirection: "row", justifyContent: "space-between" },
  lineText: { fontSize: 12, color: tw.gray600 },
  totalRow: { paddingTop: 8, borderTopWidth: 1, borderStyle: "dashed" },
  metaRow: { marginTop: 16, paddingTop: 12, borderTopWidth: 1, flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metaChip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  errorWrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  errorCard: { width: "100%", maxWidth: 384, alignItems: "center", borderRadius: 24, borderWidth: 1, padding: 24 },
  errorBtn: { marginTop: 20, borderRadius: 999, paddingHorizontal: 24, paddingVertical: 10 },
});
