// Port of DeliveryV2/components/modals/NewOrderModal.jsx: incoming offer sheet over a black/50 scrim.
// Countdown bar; map with straight lines rider → pickup → drop; earnings (+ bonus split) and the countdown circle; queue chips when several offers
// wait; pickup → drop route, each stop with "km · min" and a "Map" link; one payment row
// (COD / paid online + order bill); Slide to Accept; Reject.
// The 60 s countdown, its auto-pass at 0 and the ring live in DeliveryContext (offerTimeLeft).
import { Banknote, CreditCard, ExternalLink, MapPin, Store, X } from "lucide-react-native";
import { useMemo } from "react";
import { Dimensions, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getHaversineDistance } from "../../lib/delivery/geo";
import { getCustomerDisplayInfo, getOrderPaymentInfo, getRestaurantDisplayInfo } from "../../lib/delivery/orderLocation";
import { getOrderDisplayId, getOrderMongoId, isSameOrder } from "../../lib/delivery/orders";
import { useTheme } from "../../theme/ThemeContext";
import { brand, tw } from "../../theme/tokens";
import Text from "../ui/Text";
import ActionSlider from "./ActionSlider";
import OfferRouteMap from "./OfferRouteMap";
import { openUrl } from "./mapUtils";
import { p } from "./palette";
import { MinimizeHandle } from "./tripParts";

const OFFER_SECONDS = 60;
const RED = "#dc2626";

function useTripEstimates(order, riderLocation, restaurantInfo, customerInfo) {
  return useMemo(() => {
    const etaFromMeters = (meters, extraMins = 0) => Math.max(1, Math.ceil(meters / 416) + extraMins);
    const fmtKm = (km) => (km != null && Number.isFinite(km) ? km.toFixed(1) : "??");
    const fmtMins = (mins) => (mins != null && Number.isFinite(mins) ? mins : "??");

    let pickupDistKm = null;
    let pickupEta = null;
    const rawPickup = order.pickupDistanceKm ?? order.distanceKm;
    if (rawPickup != null) {
      pickupDistKm = Number(rawPickup);
      const rawEta = order.estimatedTime || order.duration || order.eta;
      pickupEta = rawEta && rawEta > 0 ? Math.ceil(rawEta) : etaFromMeters(pickupDistKm * 1000, 5);
    } else if (riderLocation && restaurantInfo?.coords) {
      const distM = getHaversineDistance(riderLocation.lat, riderLocation.lng, restaurantInfo.coords.lat, restaurantInfo.coords.lng);
      pickupDistKm = distM / 1000;
      pickupEta = etaFromMeters(distM, order.prepTime || 5);
    }

    let dropDistKm = null;
    let dropEta = null;
    const rawDrop = order.dropDistanceKm ?? order.deliveryDistanceKm;
    if (rawDrop != null) {
      dropDistKm = Number(rawDrop);
      dropEta = order.dropEta ? Math.ceil(order.dropEta) : etaFromMeters(dropDistKm * 1000, 0);
    } else if (restaurantInfo?.coords && customerInfo?.coords) {
      const distM = getHaversineDistance(
        restaurantInfo.coords.lat,
        restaurantInfo.coords.lng,
        customerInfo.coords.lat,
        customerInfo.coords.lng,
      );
      dropDistKm = distM / 1000;
      dropEta = etaFromMeters(distM, 0);
    }

    const totalKm = pickupDistKm != null && dropDistKm != null ? pickupDistKm + dropDistKm : null;
    const totalEta = pickupEta != null && dropEta != null ? pickupEta + dropEta : null;
    return {
      pickup: { distanceKm: fmtKm(pickupDistKm), etaMins: fmtMins(pickupEta) },
      drop: { distanceKm: fmtKm(dropDistKm), etaMins: fmtMins(dropEta) },
      total: { distanceKm: fmtKm(totalKm), etaMins: fmtMins(totalEta) },
    };
  }, [order, riderLocation, restaurantInfo, customerInfo]);
}

function QueueChip({ queuedOrder, active, onPress }) {
  const qEarnings = queuedOrder.earnings || queuedOrder.riderEarning || queuedOrder.pricing?.deliveryFee || 0;
  const qRest = getRestaurantDisplayInfo(queuedOrder);
  const fg = active ? "#ffffff" : tw.gray700;
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        active ? { backgroundColor: brand.buttonSolid, borderColor: brand.buttonSolid } : { backgroundColor: "#ffffff", borderColor: tw.gray200 },
      ]}
    >
      <Text style={[styles.chipEarn, { color: fg }]}>₹{Number(qEarnings || 0).toFixed(0)}</Text>
      <Text numberOfLines={1} style={[styles.chipRest, { color: fg }]}>
        {qRest.name}
      </Text>
    </Pressable>
  );
}

function RouteStop({ icon: Icon, label, meta, title, address, mapsUrl, linkColor }) {
  return (
    <View>
      <View style={styles.stopHead}>
        <View style={styles.stopTag}>
          <Icon size={14} color={tw.gray500} />
          <Text style={styles.stopTagText}>{label}</Text>
          {meta ? <Text style={styles.stopMeta}>· {meta}</Text> : null}
        </View>
        {mapsUrl ? (
          <Pressable onPress={() => openUrl(mapsUrl)} hitSlop={8} style={styles.mapLink}>
            <Text style={[styles.mapText, { color: linkColor }]}>Map</Text>
            <ExternalLink size={12} color={linkColor} />
          </Pressable>
        ) : null}
      </View>
      <Text numberOfLines={1} style={styles.stopName}>
        {title}
      </Text>
      <Text numberOfLines={2} style={styles.stopAddr}>
        {address}
      </Text>
    </View>
  );
}

export default function NewOrderModal({
  order,
  queuedOrders = [],
  timeLeft,
  riderLocation,
  onSelectOrder,
  onAccept,
  onReject,
  onMinimize,
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const restaurantInfo = useMemo(() => getRestaurantDisplayInfo(order), [order]);
  const customerInfo = useMemo(() => getCustomerDisplayInfo(order), [order]);
  const paymentInfo = useMemo(() => getOrderPaymentInfo(order), [order]);
  const { pickup, drop, total } = useTripEstimates(order, riderLocation, restaurantInfo, customerInfo);
  const orderKey = getOrderMongoId(order) || getOrderDisplayId(order);

  const bonus = order.deliveryBonusAmount || 0;
  const earnings = order.earnings || order.riderEarning || (order.orderAmount ? order.orderAmount * 0.1 : 0);
  const baseEarnings = Math.max(0, earnings - bonus);
  const customerName = customerInfo.name && customerInfo.name !== "Customer" ? customerInfo.name : "Customer";
  // Amber "collect / check" styling for COD and for an offer whose payment is not known yet.
  const cod = paymentInfo.isCod || paymentInfo.isUnknown;
  const paymentPending = Boolean(paymentInfo.isUnknown);

  const secs = Number.isFinite(timeLeft) ? timeLeft : OFFER_SECONDS;
  const urgent = secs <= 10;
  const timerPct = Math.max(0, Math.min(100, (secs / OFFER_SECONDS) * 100));
  const legMeta = (leg) => (leg.distanceKm === "??" ? null : `${leg.distanceKm} km · ${leg.etaMins} min`);

  return (
    <View style={styles.scrim}>
      <View style={styles.sheet}>
        <View style={styles.timerTrack}>
          <View style={[styles.timerFill, { width: `${timerPct}%`, backgroundColor: urgent ? RED : colors.primary }]} />
        </View>
        <MinimizeHandle onPress={onMinimize} style={styles.handle} />

        <ScrollView
          style={{ maxHeight: Dimensions.get("window").height * 0.82 }}
          contentContainerStyle={[styles.body, { paddingBottom: 20 + insets.bottom }]}
        >
          <OfferRouteMap rider={riderLocation} pickup={restaurantInfo.coords} drop={customerInfo.coords} />

          {/* Earnings + timer */}
          <View style={styles.top}>
            <View style={styles.flexShrink}>
              <Text style={styles.kicker}>New delivery request</Text>
              <Text heading style={styles.earn}>₹{Number(earnings || 0).toFixed(0)}</Text>
              {bonus > 0 ? (
                <Text style={styles.bonus}>
                  ₹{Number(baseEarnings).toFixed(0)} +{" "}
                  <Text style={[styles.bonus, { color: colors.primary, fontWeight: "700" }]}>₹{Number(bonus).toFixed(0)} bonus</Text>
                </Text>
              ) : null}
            </View>
            <View
              style={[
                styles.timer,
                urgent ? { borderColor: "#fecaca", backgroundColor: "#fef2f2" } : { borderColor: tw.gray200, backgroundColor: tw.gray50 },
              ]}
            >
              <Text style={[styles.timerText, { color: urgent ? RED : tw.gray900 }]}>{secs}s</Text>
            </View>
          </View>

          {queuedOrders.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.queueRow}>
              {queuedOrders.map((q, index) => (
                <QueueChip
                  key={getOrderMongoId(q) || getOrderDisplayId(q) || `order-${index}`}
                  queuedOrder={q}
                  active={isSameOrder(q, order)}
                  onPress={() => onSelectOrder?.(q)}
                />
              ))}
            </ScrollView>
          ) : null}

          {/* Route */}
          <View style={styles.timeline}>
            <View style={styles.rail}>
              <View style={[styles.dot, { backgroundColor: colors.primary }]} />
              <View style={styles.railLine} />
              <View style={[styles.dot, styles.dotDrop]} />
            </View>
            <View style={styles.stops}>
              <RouteStop
                icon={Store}
                label="Pickup"
                meta={legMeta(pickup)}
                title={restaurantInfo.name}
                address={restaurantInfo.address}
                mapsUrl={restaurantInfo.mapsUrl}
                linkColor={colors.primary}
              />
              <RouteStop
                icon={MapPin}
                label="Drop"
                meta={legMeta(drop)}
                title={customerName}
                address={customerInfo.address}
                mapsUrl={customerInfo.mapsUrl}
                linkColor={colors.primary}
              />
            </View>
          </View>

          {/* Payment */}
          <View style={[styles.payRow, { backgroundColor: cod ? p.amber50 : colors.primarySoft }]}>
            {cod ? <Banknote size={20} color={p.amber600} /> : <CreditCard size={20} color={colors.primary} />}
            <View style={styles.payText}>
              <Text style={[styles.payTitle, { color: cod ? p.amber900 : tw.gray900 }]}>
                {paymentPending ? "Checking payment…" : cod ? "Cash on delivery" : "Paid online"}
              </Text>
              <Text numberOfLines={1} style={[styles.payNotice, { color: cod ? p.amber700 : tw.gray500 }]}>
                {paymentInfo.collectionNotice}
              </Text>
            </View>
            <Text style={styles.payAmount}>₹{paymentInfo.totalAmount.toFixed(0)}</Text>
          </View>

          {total.distanceKm !== "??" ? (
            <Text style={styles.totalTrip}>
              Total trip {total.distanceKm} km · ~{total.etaMins} min
            </Text>
          ) : null}

          {/* Actions */}
          <View>
            <ActionSlider
              key={orderKey}
              label={paymentPending ? "Loading order details…" : "Slide to Accept"}
              disabled={paymentPending}
              onConfirm={() => onAccept(order)}
              color="#000000"
              successLabel="Order Accepted ✓"
            />
            <Pressable onPress={onReject} hitSlop={8} style={({ pressed }) => [styles.rejectBtn, pressed && styles.pressed]}>
              <X size={16} color={tw.gray500} />
              <Text style={styles.rejectText}>Reject</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end", zIndex: 1000 },
  sheet: {
    width: "100%",
    backgroundColor: "#ffffff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: "hidden",
    boxShadow: "0px -12px 40px rgba(0,0,0,0.25)",
  },
  timerTrack: { height: 4, width: "100%", backgroundColor: tw.gray100 },
  timerFill: { height: "100%" },
  handle: { paddingTop: 4, paddingBottom: 2 },
  body: { paddingHorizontal: 20, gap: 20 },
  flexShrink: { flexShrink: 1 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
  kicker: { fontSize: 12, fontWeight: "600", color: tw.gray500 },
  earn: { fontSize: 30, lineHeight: 36, fontWeight: "700", color: tw.gray950, letterSpacing: -0.5, marginTop: 2 },
  bonus: { fontSize: 12, fontWeight: "500", color: tw.gray500, marginTop: 2 },
  timer: { width: 56, height: 56, borderRadius: 28, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  timerText: { fontWeight: "700", fontSize: 17, fontVariant: ["tabular-nums"] },
  queueRow: { gap: 8 },
  chip: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, maxWidth: 180 },
  chipEarn: { fontSize: 14, fontWeight: "700" },
  chipRest: { fontSize: 11, opacity: 0.8 },
  timeline: { flexDirection: "row", gap: 12 },
  rail: { alignItems: "center", paddingTop: 6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotDrop: { backgroundColor: brand.buttonSolid, borderRadius: 3 },
  railLine: { width: 2, flex: 1, marginVertical: 4, borderLeftWidth: 2, borderLeftColor: tw.gray200, borderStyle: "dashed" },
  stops: { flex: 1, gap: 16 },
  stopHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  stopTag: { flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 },
  stopTagText: { fontSize: 11, fontWeight: "600", color: tw.gray500, textTransform: "uppercase", letterSpacing: 0.5 },
  stopMeta: { fontSize: 11, fontWeight: "500", color: tw.gray400 },
  mapLink: { flexDirection: "row", alignItems: "center", gap: 4 },
  mapText: { fontSize: 11, fontWeight: "600" },
  stopName: { color: tw.gray950, fontWeight: "700", fontSize: 16, lineHeight: 20, marginTop: 2 },
  stopAddr: { color: tw.gray500, fontSize: 14, lineHeight: 19 },
  payRow: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12 },
  payText: { flex: 1, minWidth: 0 },
  payTitle: { fontSize: 14, fontWeight: "600" },
  payNotice: { fontSize: 12 },
  payAmount: { fontSize: 16, fontWeight: "700", color: tw.gray950 },
  totalTrip: { textAlign: "center", fontSize: 12, color: tw.gray500, marginTop: -8 },
  rejectBtn: { marginTop: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10 },
  rejectText: { fontSize: 14, fontWeight: "600", color: tw.gray500 },
  pressed: { transform: [{ scale: 0.95 }] },
});
