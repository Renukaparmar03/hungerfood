// The new-order popup and the reject-reason popup from pages/restaurant/OrdersMain.jsx, mounted
// once by the protected layout so an order can be accepted from any screen (the web showed it only
// on OrdersMain). State (queue, 180 s deadline, auto-reject, ring) lives in
// RestaurantNotificationsContext; this renders it and owns the toasts OrdersMain showed for it.
// It is an RN Modal so it stays above any screen sheet; a Toaster inside the Modal keeps the
// toasts visible above it, as sonner's were on web. Android back closes only the reject popup
// (as its Cancel does); the order popup itself cannot be dismissed by back, as on web.
import dayjs from "dayjs";
import { Calendar, ChevronDown, ChevronUp, FileText, Minus, Plus, Printer } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { isCancelledStatus } from "../../api/orders";
import {
  ACCEPT_WINDOW_SECONDS,
  useAcceptCountdown,
  useRestaurantEvents,
  useRestaurantNotifications,
} from "../../context/RestaurantNotificationsContext";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import Text from "../ui/Text";
import { toast, Toaster } from "../ui/Toast";
import { printOrderReceipt } from "./printReceipt";

const REJECT_REASONS = [
  "Restaurant is too busy",
  "Item not available",
  "Outside delivery area",
  "Kitchen closing soon",
  "Technical issue",
  "Other reason",
];
const DEFAULT_PREP_TIME = 11;

const C = {
  red500: "#fb2c36",
  red600: "#e7000b",
  red700: "#c10007",
  red200: "#ffc9c9",
  green50: "#f0fdf4",
  green100: "#dcfce7",
  green200: "#b9f8cf",
  green500: "#00c950",
  green600: "#00a63e",
  green800: "#016630",
  green900: "#0d542b",
  blue50: "#eff6ff",
  blue200: "#bedbff",
  blue600: "#155dfc",
  blue800: "#193cb8",
  blue900: "#1c398e",
  orange50: "#fff7ed",
  orange600: "#f54900",
  orange700: "#ca3500",
};

const normalizeStatus = (v) =>
  String(v || "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_");

const formatTime = (seconds) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

// OrdersMain getPopupOrderEarnings: what the restaurant keeps (explicit share, else subtotal +
// packaging - commission, GSTs, gateway fee and TCS).
function getPopupOrderEarnings(o) {
  const p = o?.pricing || {};
  const items = Array.isArray(o?.items) ? o.items : [];
  const itemsTotal = items.reduce((sum, item) => {
    const price = Number(item?.price || 0);
    const qty = Number(item?.quantity || 1);
    return sum + (Number.isFinite(price) ? price : 0) * (Number.isFinite(qty) ? qty : 0);
  }, 0);
  const itemSubtotal = Number(p.subtotal || p.itemsTotal || p.itemSubtotal) || itemsTotal;
  const packagingFee = Number(p.packagingFee || 0) || 0;
  const commission = Number(p.restaurantCommission || 0) || 0;
  const gstOnItem = Number(p.gstOnItem || 0) || 0;
  const gstOnCommission = Number(p.gstOnCommission || 0) || 0;
  const paymentGatewayFee = Number(p.paymentGatewayFee || 0) || 0;
  const tcs = Number(p.tcs || 0) || 0;
  const totalDeductions = commission + gstOnItem + gstOnCommission + paymentGatewayFee + tcs;
  const calculatedNet = Math.max(0, itemSubtotal + packagingFee - totalDeductions);
  const explicitShare = Number(o?.restaurantShare ?? o?.payout);
  const restaurantNet = Number.isFinite(explicitShare) && explicitShare > 0 ? explicitShare : calculatedNet;
  return { itemSubtotal, packagingFee, commission, gstOnItem, gstOnCommission, paymentGatewayFee, tcs, restaurantNet };
}

// [label, key, isDeduction]; zero deductions are hidden, the subtotal always shows.
const EARNING_ROWS = [
  ["Food subtotal", "itemSubtotal", false],
  ["Packaging fee", "packagingFee", false],
  ["Platform commission", "commission", true],
  ["GST on item", "gstOnItem", true],
  ["GST on commission", "gstOnCommission", true],
  ["Payment gateway fee", "paymentGatewayFee", true],
  ["TCS", "tcs", true],
];

const orderKey = (o) => String(o?.orderMongoId || o?._id || o?.orderId || o?.id || "");

function CheckIcon() {
  return (
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 13l4 4L19 7" />
    </Svg>
  );
}

// animate-pulse
function usePulse() {
  const [anim] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: 0.5, duration: 1000, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 1, duration: 1000, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [anim]);
  return anim;
}

// green dot with Tailwind animate-ping behind it
function LiveDot() {
  const [ping] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(ping, { toValue: 1, duration: 1000, easing: Easing.bezier(0, 0, 0.2, 1), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [ping]);
  return (
    <View style={styles.liveDotWrap}>
      <Animated.View
        style={[
          styles.liveDotPing,
          {
            opacity: ping.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0] }),
            transform: [{ scale: ping.interpolate({ inputRange: [0, 1], outputRange: [1, 2] }) }],
          },
        ]}
      />
      <View style={styles.liveDot} />
    </View>
  );
}

function MoreBadge({ count }) {
  const pulse = usePulse();
  return (
    <Animated.View style={[styles.moreBadge, { opacity: pulse }]}>
      <Text style={styles.moreBadgeText}>+{count} more</Text>
    </Animated.View>
  );
}

// "Slide to accept (mm:ss)": blue countdown bar over a gray-900 track and a white handle. A tap
// on the handle accepts too (the web's onClick on the handle).
function AcceptSlider({ countdown, accepting, onAccept, progress }) {
  const [width, setWidth] = useState(0);
  const [bar] = useState(() => new Animated.Value(countdown / ACCEPT_WINDOW_SECONDS));
  const start = useRef({ x: 0, y: 0 });
  useEffect(() => {
    Animated.timing(bar, {
      toValue: countdown / ACCEPT_WINDOW_SECONDS,
      duration: 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
  }, [countdown, bar]);

  // getAcceptSliderMetrics: maxTravel = width - 56 - 8 * 2 (swipe progress)
  const maxTravel = Math.max((width || 320) - 56 - 16, 1);
  // handle travel as displayed: width - 40 - 16
  const travel = Math.max((width || 320) - 40 - 16, 0);
  const progressFor = (e) => Math.min(Math.max(e.nativeEvent.pageX - start.current.x, 0) / maxTravel, 1);

  return (
    <View style={styles.slider} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.sliderBar, { transform: [{ scaleX: bar }] }]} />
      <View style={styles.sliderLabelWrap} pointerEvents="none">
        <Text style={styles.sliderLabel}>
          {accepting ? "Accepting order..." : `Slide to accept (${formatTime(countdown)})`}
        </Text>
      </View>
      <Animated.View
        accessibilityRole="button"
        accessibilityLabel="Slide to accept"
        onStartShouldSetResponder={() => !accepting}
        onMoveShouldSetResponder={() => !accepting}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        }}
        onResponderMove={(e) => {
          if (!accepting) progress.setValue(progressFor(e));
        }}
        onResponderRelease={(e) => {
          if (accepting) return;
          const dx = e.nativeEvent.pageX - start.current.x;
          const dy = e.nativeEvent.pageY - start.current.y;
          // A tap on the handle accepts (web onClick); a swipe past 45 % accepts.
          if ((Math.abs(dx) < 6 && Math.abs(dy) < 6) || progressFor(e) >= 0.45) onAccept();
          else progress.setValue(0);
        }}
        onResponderTerminate={() => {
          if (!accepting) progress.setValue(0);
        }}
        style={[
          styles.handle,
          accepting && styles.disabled,
          { transform: [{ translateX: Animated.multiply(progress, travel) }] },
        ]}
      >
        <Text style={styles.handleText}>›</Text>
      </Animated.View>
    </View>
  );
}

function PopupBody({ order, queueLength, onReject, onUnavailable }) {
  const { acceptNewOrder } = useRestaurantNotifications();
  const countdown = useAcceptCountdown();
  // Starts at the slowest item's preparation time (take away is unchanged).
  const [prepTime, setPrepTime] = useState(
    () => (order?.fulfillmentType !== "takeaway" && Number(order?.suggestedPrepMinutes)) || DEFAULT_PREP_TIME,
  );
  const [accepting, setAccepting] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const isTakeaway = order?.fulfillmentType === "takeaway";
  const takeawayLater = order?.takeaway?.mode === "later";
  const acceptingRef = useRef(false);
  const [progress] = useState(() => new Animated.Value(0));
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const handleAcceptOrder = async () => {
    if (acceptingRef.current) return;
    acceptingRef.current = true;
    setAccepting(true);
    try {
      const res = await acceptNewOrder(prepTime);
      if (res !== null) toast.success("Order accepted successfully");
    } catch (error) {
      const msg = error?.message || "Failed to accept order. Please try again.";
      if (error?.status === 404) toast.error("Order not found. It may have been cancelled or already processed.");
      else toast.error(msg);
      acceptingRef.current = false;
      setAccepting(false);
      progress.setValue(0);
    }
  };

  const triggerSwipeAccept = () => {
    if (acceptingRef.current) return;
    progress.setValue(1);
    clearTimeout(timer.current);
    timer.current = setTimeout(handleAcceptOrder, 160);
  };

  const handlePrint = async () => {
    try {
      toast.info("Preparing thermal receipt...");
      await printOrderReceipt(order);
    } catch {
      toast.error("Failed to prepare thermal receipt.");
    }
  };

  const status = order?.orderStatus || order?.status;
  const anyCancelled = isCancelledStatus(normalizeStatus(status));
  const userCancelled = normalizeStatus(status) === "cancelled_by_user";
  const items = Array.isArray(order?.items) ? order.items : [];
  const itemCount = items.reduce((n, it) => n + (Number(it?.quantity) || 1), 0);
  const noCutlery = order?.sendCutlery === false;
  const earnings = getPopupOrderEarnings(order);
  const replaced = order?.itemIssue?.status === "awaiting_restaurant";
  const lastAdjustment = Array.isArray(order?.itemAdjustments) ? order.itemAdjustments[order.itemAdjustments.length - 1] : null;
  const lineNames = (list) =>
    (Array.isArray(list) ? list : []).map((l) => `${l.quantity} × ${l.name}${l.variantName ? ` (${l.variantName})` : ""}`).join(", ");

  return (
    <>
      {replaced ? (
        <View style={styles.replacedBox}>
          <Text style={styles.replacedTitle}>Updated by the customer</Text>
          {lastAdjustment ? (
            <Text style={styles.replacedText}>
              {lineNames(lastAdjustment.removed)} replaced with {lineNames(lastAdjustment.added)}. Please accept the updated order.
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={styles.header}>
        <View style={styles.headerText}>
          <View style={styles.titleRow}>
            <LiveDot />
            <Text style={styles.kicker}>New order</Text>
            {queueLength > 1 ? <MoreBadge count={queueLength - 1} /> : null}
          </View>
          <Text numberOfLines={1} style={styles.orderId}>
            {order?.orderId || "#Order"}
          </Text>
          <Text style={styles.subline}>
            {itemCount} item{itemCount !== 1 ? "s" : ""} · {order?.createdAt ? dayjs(order.createdAt).format("hh:mm A") : "Just now"}
          </Text>
        </View>
        <Pressable onPress={handlePrint} style={styles.printBtn} accessibilityLabel="Print">
          <Printer size={20} color={tw.gray600} />
        </Pressable>
      </View>

      <ScrollView style={styles.content} contentContainerStyle={styles.contentInner}>
        {order?.scheduledAt ? (
          <View style={styles.scheduled}>
            <Calendar size={16} color={C.green600} />
            <Text style={styles.scheduledText}>
              Scheduled for <Text style={[styles.scheduledText, styles.bold]}>{dayjs(order.scheduledAt).format("D MMM, hh:mm A")}</Text>
            </Text>
          </View>
        ) : null}

        <View style={styles.itemsCard}>
          {items.length > 0 ? (
            items.map((item, index) => (
              <View key={index} style={[styles.itemRow, index > 0 && styles.itemDivider]}>
                <View style={[styles.vegMark, { borderColor: item.isVeg ? C.green600 : C.red600 }]}>
                  <View style={[styles.vegDot, { backgroundColor: item.isVeg ? C.green600 : C.red600 }]} />
                </View>
                <Text style={styles.itemName}>
                  <Text style={[styles.itemName, styles.bold]}>{item.quantity} ×</Text> {item.name}
                </Text>
                <Text style={styles.itemPrice}>₹{Number((item.price || 0) * (item.quantity || 1)).toFixed(0)}</Text>
              </View>
            ))
          ) : (
            <Text style={[styles.noItems, styles.itemRow]}>No items</Text>
          )}
        </View>

        {order?.restaurantNote ? (
          <View style={styles.note}>
            <FileText size={16} color={C.blue600} style={styles.noteIcon} />
            <Text style={styles.noteText}>{order.restaurantNote}</Text>
          </View>
        ) : null}

        {noCutlery ? (
          <View style={styles.cutleryChip}>
            <Text style={styles.cutleryText}>Don&apos;t send cutlery</Text>
          </View>
        ) : null}

        <View style={styles.earning}>
          <Pressable onPress={() => setShowBreakdown((v) => !v)} style={styles.earningRow} accessibilityLabel="Your earning">
            <View style={styles.earningLabelRow}>
              <Text style={styles.summaryLabel}>Your earning</Text>
              {showBreakdown ? <ChevronUp size={14} color={tw.gray400} /> : <ChevronDown size={14} color={tw.gray400} />}
            </View>
            <Text style={styles.earningValue}>₹{Number(earnings.restaurantNet || 0).toFixed(2)}</Text>
          </Pressable>
          {showBreakdown ? (
            <View style={styles.breakdown}>
              {EARNING_ROWS.filter(([, k]) => k === "itemSubtotal" || Number(earnings[k] || 0) > 0).map(
                ([label, k, isDeduction]) => (
                  <View key={k} style={styles.breakdownRow}>
                    <Text style={[styles.breakdownText, isDeduction && styles.deduction]}>{label}</Text>
                    <Text style={[styles.breakdownText, styles.breakdownValue, isDeduction && styles.deduction]}>
                      {isDeduction ? "-" : ""}₹{Number(earnings[k] || 0).toFixed(2)}
                    </Text>
                  </View>
                ),
              )}
            </View>
          ) : null}
        </View>

        {/* Take away: instant pickup has a fixed prep window, pickup-later asks for a time */}
        {isTakeaway ? (
          <View style={styles.takeawayBox}>
            <Text style={styles.takeawayTitle}>
              TAKE AWAY · {takeawayLater ? "PICKUP LATER" : "INSTANT PICKUP"}
            </Text>
            {takeawayLater ? (
              <Text style={styles.takeawayText}>
                Customer will collect at{" "}
                <Text style={[styles.takeawayText, styles.takeawayBold]}>
                  {order?.takeaway?.pickupAt
                    ? new Date(order.takeaway.pickupAt).toLocaleString("en-IN", {
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: true,
                      })
                    : "-"}
                </Text>
                . Enter how long you need to prepare it.
              </Text>
            ) : (
              <Text style={styles.takeawayText}>
                This is an <Text style={[styles.takeawayText, styles.takeawayBold]}>instant pickup</Text>. The customer
                reaches in {order?.takeaway?.instantMinMinutes || 25}–{order?.takeaway?.instantMaxMinutes || 30} minutes,
                so you{" "}
                <Text style={[styles.takeawayText, styles.takeawayBold]}>
                  must have it ready in {order?.takeaway?.instantMinMinutes || 25} minutes
                </Text>
                .
              </Text>
            )}
          </View>
        ) : null}

        {/* Preparation time (hidden for instant take away) */}
        {!(isTakeaway && !takeawayLater) ? (
        <View style={styles.prepRow}>
          <Text style={styles.summaryLabel}>Preparation time</Text>
          <View style={styles.stepper}>
            <Pressable onPress={() => setPrepTime((p) => Math.max(1, p - 1))} style={styles.stepBtn} accessibilityLabel="Decrease">
              <Minus size={16} color={tw.gray700} />
            </Pressable>
            <Text style={styles.prepValue}>{prepTime} min</Text>
            <Pressable onPress={() => setPrepTime((p) => Math.min(180, p + 1))} style={styles.stepBtn} accessibilityLabel="Increase">
              <Plus size={16} color={tw.gray700} />
            </Pressable>
          </View>
        </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {anyCancelled ? (
          <View style={styles.cancelledBox}>
            <Text style={styles.cancelledTitle}>{userCancelled ? "Order canceled by user" : "Order cancelled"}</Text>
            <Text style={styles.cancelledText}>This order is no longer available for acceptance.</Text>
          </View>
        ) : (
          <View style={styles.actions}>
            <AcceptSlider countdown={countdown} accepting={accepting} onAccept={triggerSwipeAccept} progress={progress} />
            {itemCount > 1 ? (
              <Pressable
                onPress={() => onUnavailable?.(prepTime)}
                disabled={accepting}
                style={[styles.unavailableBtn, accepting && styles.disabled]}
              >
                <Text style={styles.unavailableText}>Some items not available</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={onReject}
              disabled={accepting}
              style={[styles.rejectBtn, accepting && styles.disabled]}
            >
              <Text style={styles.rejectText}>Reject order</Text>
            </Pressable>
          </View>
        )}
      </View>
    </>
  );
}

function RejectDialog({ order, onCancel }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { rejectNewOrder, actionInFlight } = useRestaurantNotifications();
  const [rejectReason, setRejectReason] = useState("");
  const [anim] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(anim, { toValue: 1, damping: 25, stiffness: 300, mass: 1, useNativeDriver: true }).start();
  }, [anim]);

  const confirm = async () => {
    if (!rejectReason || actionInFlight) return;
    try {
      await rejectNewOrder(rejectReason);
    } catch {
      Alert.alert("Failed to reject order. Please try again.");
    }
  };

  return (
    <Animated.View
      style={[styles.rejectOverlay, { opacity: anim, paddingTop: 16 + insets.top, paddingBottom: 110 + insets.bottom }]}
    >
      <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />
      <Animated.View
        style={[
          styles.rejectPanel,
          { transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] },
        ]}
      >
        <View style={styles.rejectHeader}>
          <Text style={styles.rejectTitle}>Reject Order {order?.orderId || "#Order"}</Text>
          <Text style={styles.rejectSub}>Please select a reason for rejecting this order</Text>
        </View>
        <ScrollView style={styles.rejectBody} contentContainerStyle={styles.rejectBodyInner}>
          {REJECT_REASONS.map((reason) => {
            const selected = rejectReason === reason;
            return (
              <Pressable
                key={reason}
                onPress={() => setRejectReason(reason)}
                style={[
                  styles.reason,
                  selected
                    ? { borderColor: colors.primary, backgroundColor: `${colors.primary}1A` }
                    : { borderColor: tw.gray200, backgroundColor: "#ffffff" },
                ]}
              >
                <Text style={[styles.reasonText, { color: selected ? colors.primary : tw.gray900 }]}>{reason}</Text>
                {selected ? (
                  <View style={[styles.reasonCheck, { backgroundColor: colors.primary }]}>
                    <CheckIcon />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={styles.rejectFooter}>
          <Pressable onPress={onCancel} style={styles.rejectCancel}>
            <Text style={styles.rejectCancelText}>Cancel</Text>
          </Pressable>
          <Pressable
            onPress={confirm}
            disabled={!rejectReason}
            style={[styles.rejectConfirm, { backgroundColor: rejectReason ? colors.primary : tw.gray200 }]}
          >
            <Text style={[styles.rejectConfirmText, { color: rejectReason ? "#ffffff" : tw.gray400 }]}>
              Confirm Rejection
            </Text>
          </Pressable>
        </View>
      </Animated.View>
    </Animated.View>
  );
}

// Restaurant marks lines (or part of a line) unavailable; the customer then removes / replaces /
// cancels (web components/restaurant/UnavailableItemsModal.jsx).
function UnavailableDialog({ order, prepTime, onCancel }) {
  const insets = useSafeAreaInsets();
  const { reportUnavailable, actionInFlight } = useRestaurantNotifications();
  const items = Array.isArray(order?.items) ? order.items : [];
  const [missing, setMissing] = useState({});
  const [markOutOfStock, setMarkOutOfStock] = useState(true);
  const totalQty = items.reduce((n, it) => n + (Number(it?.quantity) || 1), 0);
  const missingQty = Object.values(missing).reduce((n, q) => n + q, 0);
  const allMissing = totalQty > 0 && missingQty >= totalQty;
  const busy = actionInFlight === "unavailable";

  const setQty = (index, qty) => {
    const max = Number(items[index]?.quantity) || 1;
    const next = Math.max(0, Math.min(max, qty));
    setMissing((prev) => {
      const copy = { ...prev };
      if (next > 0) copy[index] = next;
      else delete copy[index];
      return copy;
    });
  };

  const submit = async () => {
    if (missingQty === 0 || allMissing || busy) return;
    try {
      await reportUnavailable(
        Object.entries(missing).map(([lineIndex, quantity]) => ({ lineIndex: Number(lineIndex), quantity })),
        { markOutOfStock, prepTimeMinutes: prepTime },
      );
      toast.success("Customer has been asked. The order updates once they respond (max 5 min).");
      onCancel();
    } catch (error) {
      toast.error(error?.message || "Could not update the order. Please try again.");
    }
  };

  return (
    <View style={[styles.rejectOverlay, { paddingTop: 16 + insets.top, paddingBottom: 110 + insets.bottom }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={busy ? undefined : onCancel} />
      <View style={styles.rejectPanel}>
        <View style={styles.rejectHeader}>
          <Text style={styles.rejectTitle}>Items not available</Text>
          <Text style={styles.rejectSub}>
            {"Select what you don't have. The customer can remove it, pick something else, or cancel."}
          </Text>
        </View>
        <ScrollView style={styles.rejectBody} contentContainerStyle={styles.rejectBodyInner}>
          {items.map((item, index) => {
            const qty = missing[index] || 0;
            const max = Number(item?.quantity) || 1;
            return (
              <View
                key={`${item?.itemId || item?.name}-${index}`}
                style={[styles.missingRow, qty > 0 && styles.missingRowOn]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={styles.missingName}>
                    {item?.name}
                    {item?.variantName ? ` (${item.variantName})` : ""}
                  </Text>
                  <Text style={styles.missingSub}>Ordered: {max}</Text>
                </View>
                <View style={styles.stepper}>
                  <Pressable onPress={() => setQty(index, qty - 1)} disabled={qty === 0} style={styles.stepBtn} accessibilityLabel="Fewer missing">
                    <Minus size={16} color={qty === 0 ? tw.gray300 : tw.gray700} />
                  </Pressable>
                  <Text style={styles.missingValue}>{qty === 0 ? "Available" : `${qty} missing`}</Text>
                  <Pressable onPress={() => setQty(index, qty + 1)} disabled={qty >= max} style={styles.stepBtn} accessibilityLabel="More missing">
                    <Plus size={16} color={qty >= max ? tw.gray300 : tw.gray700} />
                  </Pressable>
                </View>
              </View>
            );
          })}
          {allMissing ? (
            <Text style={styles.missingWarn}>Nothing would be left in this order. Please reject the order instead.</Text>
          ) : null}
          <Pressable onPress={() => setMarkOutOfStock((v) => !v)} style={styles.oosRow}>
            <View style={[styles.oosBox, markOutOfStock && styles.oosBoxOn]}>{markOutOfStock ? <CheckIcon /> : null}</View>
            <Text style={styles.missingSub}>Also mark these dishes out of stock in my menu</Text>
          </Pressable>
        </ScrollView>
        <View style={styles.rejectFooter}>
          <Pressable onPress={onCancel} disabled={busy} style={styles.rejectCancel}>
            <Text style={styles.rejectCancelText}>Back</Text>
          </Pressable>
          <Pressable
            onPress={submit}
            disabled={missingQty === 0 || allMissing || busy}
            style={[styles.rejectConfirm, { backgroundColor: missingQty === 0 || allMissing || busy ? tw.gray200 : "#ea580c" }]}
          >
            <Text style={[styles.rejectConfirmText, { color: missingQty === 0 || allMissing || busy ? tw.gray400 : "#ffffff" }]}>
              {busy ? "Asking..." : "Ask customer"}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

// Toasts OrdersMain showed for events that drive the popup.
function usePopupEventToasts() {
  useRestaurantEvents((e) => {
    if (e.type === "auto_rejected") toast.info("Order auto-rejected due to no response");
    else if (e.type === "cancelled") toast.info(e.byUser ? "Order canceled by user" : "Order cancelled");
    else if (e.type === "admin_assigned") toast.success("Order assigned by admin to you");
    else if (e.type === "status_update" && e.order?.released) {
      toast.warning(e.order.title || "Rider released the order", { description: e.order.message, duration: 8000 });
    }
    else if (e.type === "scheduled_order" && e.scheduledAt) {
      toast.info(`New scheduled order received for ${dayjs(e.scheduledAt).format("hh:mm A")}`);
    }
  });
}

export default function NewOrderPopup() {
  const { popupOrder, newOrder, orderQueue, showNewOrderPopup, dismissNewOrder } = useRestaurantNotifications();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // The reject popup belongs to the order it was opened for (closed when the order changes).
  const [rejectFor, setRejectFor] = useState(null);
  const [unavailableFor, setUnavailableFor] = useState(null); // { key, prepTime }
  const [anim] = useState(() => new Animated.Value(0));
  usePopupEventToasts();

  const order = popupOrder || newOrder;
  // Keep the last order on screen while the Modal fades out.
  const [lastOrder, setLastOrder] = useState(order);
  if (showNewOrderPopup && order && order !== lastOrder) setLastOrder(order);
  const shown = showNewOrderPopup ? order : lastOrder;

  const key = orderKey(popupOrder);
  const showReject = Boolean(key) && rejectFor === key;
  const showUnavailable = Boolean(key) && unavailableFor?.key === key;
  useEffect(() => {
    if (!key) return;
    anim.setValue(0);
    Animated.spring(anim, { toValue: 1, damping: 25, stiffness: 300, mass: 1, useNativeDriver: true }).start();
  }, [key, anim]);

  const cancelReject = () => {
    // handleRejectCancel: closes both popups and clears the order without an API call.
    setRejectFor(null);
    dismissNewOrder();
  };

  // p-4 pb-[110px], max-h-[85vh] (panel has no inner padding)
  const maxHeight = Math.min(height * 0.85, height - insets.top - insets.bottom - 16 - 110);

  return (
    <Modal
      transparent
      visible={showNewOrderPopup}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {
        if (showUnavailable) setUnavailableFor(null);
        else if (showReject) cancelReject();
      }}
    >
      <View style={[styles.overlay, { paddingTop: 16 + insets.top, paddingBottom: 110 + insets.bottom }]}>
        {shown ? (
          <Animated.View
            style={[
              styles.panel,
              {
                maxHeight,
                opacity: anim,
                transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
              },
            ]}
          >
            <PopupBody
              key={orderKey(shown)}
              order={shown}
              queueLength={orderQueue.length}
              onReject={() => setRejectFor(key)}
              onUnavailable={(prepTime) => setUnavailableFor({ key, prepTime })}
            />
          </Animated.View>
        ) : null}
      </View>
      {showReject && shown ? <RejectDialog order={shown} onCancel={cancelReject} /> : null}
      {showUnavailable && shown ? (
        <UnavailableDialog order={shown} prepTime={unavailableFor.prepTime} onCancel={() => setUnavailableFor(null)} />
      ) : null}
      <Toaster />
    </Modal>
  );
}

const styles = StyleSheet.create({
  unavailableBtn: { width: "100%", paddingVertical: 10, borderRadius: 16, alignItems: "center", backgroundColor: "#fff7ed" },
  unavailableText: { fontSize: 14, fontWeight: "600", color: "#c2410c" },
  replacedBox: { marginHorizontal: 20, marginTop: 16, borderRadius: 12, borderWidth: 1, borderColor: "#bedbff", backgroundColor: "#eff6ff", paddingHorizontal: 12, paddingVertical: 8 },
  replacedTitle: { fontSize: 14, fontWeight: "600", color: "#1c398e" },
  replacedText: { fontSize: 12, color: "#1c398e", marginTop: 2 },
  missingRow: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: tw.gray200, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  missingRowOn: { borderColor: "#fdba74", backgroundColor: "#fff7ed" },
  missingName: { fontSize: 14, fontWeight: "600", color: tw.gray900 },
  missingSub: { fontSize: 12, color: tw.gray500 },
  missingValue: { fontSize: 13, fontWeight: "600", minWidth: 72, textAlign: "center", color: tw.gray900 },
  missingWarn: { fontSize: 13, color: "#c10007", backgroundColor: "#fef2f2", borderRadius: 8, padding: 8 },
  oosRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 4 },
  oosBox: { width: 18, height: 18, borderRadius: 4, borderWidth: 2, borderColor: tw.gray300, alignItems: "center", justifyContent: "center" },
  oosBoxOn: { backgroundColor: "#ea580c", borderColor: "#ea580c" },
  takeawayBox: {
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#ffd6a7",
    backgroundColor: "#fff7ed",
  },
  takeawayTitle: { fontSize: 12, fontWeight: "900", letterSpacing: 0.5, color: "#ca3500" },
  takeawayText: { marginTop: 4, fontSize: 14, lineHeight: 20, color: "#7e2a0c" },
  takeawayBold: { marginTop: 0, fontWeight: "600" },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  panel: {
    width: "100%",
    maxWidth: 448,
    backgroundColor: "#ffffff",
    borderRadius: 24,
    overflow: "hidden",
    boxShadow: "0px 25px 50px -12px rgba(0,0,0,0.25)",
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    backgroundColor: "#ffffff",
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  headerText: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  liveDotWrap: { width: 10, height: 10 },
  liveDotPing: { ...StyleSheet.absoluteFill, borderRadius: 5, backgroundColor: "#05df72" },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.green500 },
  kicker: { fontSize: 12, fontWeight: "600", color: C.green800 },
  orderId: { fontSize: 18, fontWeight: "700", color: tw.gray900, marginTop: 4 },
  subline: { fontSize: 12, color: tw.gray500, marginTop: 2 },
  moreBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 9999, backgroundColor: tw.red50 },
  moreBadgeText: { fontSize: 11, fontWeight: "600", color: C.red600 },
  printBtn: { padding: 8, marginRight: -4, borderRadius: 12 },
  content: { flexGrow: 0, flexShrink: 1 },
  contentInner: { paddingHorizontal: 20, paddingBottom: 12, gap: 12 },
  bold: { fontWeight: "700" },
  scheduled: {
    backgroundColor: C.green50,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  scheduledText: { fontSize: 14, color: C.green900, flexShrink: 1 },
  itemsCard: { borderWidth: 1, borderColor: tw.gray100, borderRadius: 12 },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  itemDivider: { borderTopWidth: 1, borderTopColor: tw.gray100 },
  vegMark: { width: 14, height: 14, borderRadius: 2, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  itemName: { flex: 1, fontSize: 14, color: tw.gray900 },
  itemPrice: { fontSize: 14, color: tw.gray600 },
  noItems: { fontSize: 14, color: tw.gray500 },
  note: {
    backgroundColor: C.blue50,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  noteIcon: { marginTop: 2 },
  noteText: { flex: 1, fontSize: 14, color: C.blue900 },
  cutleryChip: { alignSelf: "flex-start", backgroundColor: C.orange50, borderRadius: 9999, paddingHorizontal: 12, paddingVertical: 4 },
  cutleryText: { fontSize: 12, fontWeight: "600", color: C.orange700 },
  summaryLabel: { fontSize: 14, color: tw.gray700 },
  earning: { backgroundColor: tw.gray50, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  earningRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  earningLabelRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  earningValue: { fontSize: 16, fontWeight: "700", color: "#007a55" },
  breakdown: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: tw.gray200, gap: 4 },
  breakdownRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  breakdownText: { fontSize: 12, color: tw.gray600 },
  breakdownValue: { fontWeight: "500" },
  deduction: { color: C.red600 },
  prepRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: tw.gray200, borderRadius: 9999, padding: 2 },
  stepBtn: { padding: 6, borderRadius: 9999 },
  prepValue: { fontSize: 14, fontWeight: "600", color: tw.gray900, minWidth: 56, textAlign: "center" },
  footer: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: tw.gray100,
    backgroundColor: "#ffffff",
  },
  cancelledBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.red200,
    backgroundColor: tw.red50,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  cancelledTitle: { fontSize: 14, fontWeight: "600", color: C.red700 },
  cancelledText: { marginTop: 4, fontSize: 12, color: C.red600 },
  actions: { gap: 12 },
  slider: { height: 56, borderRadius: 16, backgroundColor: tw.gray900, overflow: "hidden", justifyContent: "center" },
  sliderBar: { ...StyleSheet.absoluteFill, backgroundColor: C.blue600, transformOrigin: "left" },
  sliderLabelWrap: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingHorizontal: 64 },
  sliderLabel: { fontSize: 14, fontWeight: "600", color: "#ffffff", textAlign: "center" },
  handle: {
    position: "absolute",
    left: 8,
    top: 8,
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0px 4px 6px -1px rgba(0,0,0,0.1), 0px 2px 4px -2px rgba(0,0,0,0.1)",
  },
  handleText: { fontSize: 18, lineHeight: 24, fontWeight: "700", color: tw.gray900 },
  rejectBtn: {
    width: "100%",
    paddingVertical: 10,
    borderRadius: 16,
    alignItems: "center",
  },
  rejectText: { color: C.red600, fontWeight: "600", fontSize: 14 },
  disabled: { opacity: 0.6 },
  rejectOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.6)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  rejectPanel: {
    width: "100%",
    maxWidth: 448,
    maxHeight: "85%",
    backgroundColor: "#ffffff",
    borderRadius: 16,
    overflow: "hidden",
    boxShadow: "0px 25px 50px -12px rgba(0,0,0,0.25)",
  },
  rejectHeader: { paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: tw.gray200 },
  rejectTitle: { fontSize: 18, fontWeight: "700", color: tw.gray900 },
  rejectSub: { fontSize: 14, color: tw.gray500, marginTop: 4 },
  rejectBody: { flexGrow: 0, flexShrink: 1 },
  rejectBodyInner: { paddingHorizontal: 16, paddingVertical: 16, gap: 8 },
  reason: {
    width: "100%",
    padding: 16,
    borderRadius: 10,
    borderWidth: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  reasonText: { fontSize: 14, fontWeight: "500" },
  reasonCheck: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rejectFooter: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    backgroundColor: tw.gray50,
    borderTopWidth: 1,
    borderTopColor: tw.gray200,
    flexDirection: "row",
    gap: 12,
  },
  rejectCancel: {
    flex: 1,
    backgroundColor: "#ffffff",
    borderWidth: 2,
    borderColor: tw.gray300,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  rejectCancelText: { color: tw.gray700, fontWeight: "600", fontSize: 14 },
  rejectConfirm: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: "center" },
  rejectConfirmText: { fontWeight: "600", fontSize: 14 },
});
