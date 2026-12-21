// Food Rescue deals, shown to customers as "Food on High Sale" (web: pages/user/rescue/RescueDeals.jsx):
// discounted food from orders cancelled after pickup ("live", delivered by the rider holding it) and
// hub stock ("Limited stock"). Opened with ?deal=<id> from Home or an offer toast, it opens that deal.
import { router, useLocalSearchParams } from "expo-router";
import { ArrowLeft, Clock, CreditCard, Leaf, MapPin, RefreshCw, Store, Wallet, X } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { claimRescueDeal, getRescueDeals, getWallet, releaseRescueDeal, verifyPayment } from "../../api";
import { Dialog, Screen, Text, toast } from "../../components/ui";
import { useCompanyName } from "../../context/AppSettingsContext";
import { useAppLocation } from "../../context/LocationContext";
import { useProfile } from "../../context/ProfileContext";
import { withRolledTimer } from "../../hooks/useRescueDeals";
import { isPaymentCancelled, openRazorpayCheckout } from "../../lib/razorpay";
import { useAppBack } from "../../navigation/back";
import { useTheme } from "../../theme/ThemeContext";

const RED = "#E23744";
const POLL_MS = 20000;

function timeLeft(until, now) {
  if (!until) return "";
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return "ending";
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function addressCoords(addr) {
  const c = addr?.location?.coordinates;
  if (Array.isArray(c) && c.length >= 2 && Number.isFinite(Number(c[0])) && Number.isFinite(Number(c[1]))) {
    return { lng: Number(c[0]), lat: Number(c[1]) };
  }
  const lat = Number(addr?.latitude ?? addr?.lat);
  const lng = Number(addr?.longitude ?? addr?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) return { lat, lng };
  return null;
}

const addressLabel = (a) => [a?.street || a?.address, a?.additionalDetails, a?.city].filter(Boolean).join(", ");
const idOf = (a) => String(a?._id || a?.id || "");

function DealCard({ deal, now, onGrab, colors }) {
  const isHub = deal.source === "hub";
  // Sale-round deals restart their countdown every round until sold or ended by the admin
  const ends = deal.saleWindowSeconds ? withRolledTimer(deal, now).offerEndsAt : isHub ? deal.expiresAt : deal.offerEndsAt;
  return (
    <View style={[styles.card, { backgroundColor: colors.card || "#fff" }]}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <View style={[styles.chip, { backgroundColor: isHub ? "#eff6ff" : "#f0fdf4" }]}>
              {isHub ? <Store size={11} color="#1d4ed8" /> : <Leaf size={11} color="#15803d" />}
              <Text style={{ fontSize: 11, fontWeight: "600", color: isHub ? "#1d4ed8" : "#15803d" }}>{isHub ? "Limited stock" : "Live rescue"}</Text>
            </View>
            <View style={[styles.chip, { backgroundColor: "#fef2f2" }]}>
              <Text style={{ fontSize: 11, fontWeight: "600", color: "#dc2626" }}>{deal.discountPercent}% off</Text>
            </View>
          </View>
          <Text style={{ fontSize: 15, fontWeight: "700", color: colors.text }} numberOfLines={1}>{deal.restaurantName || "Restaurant"}</Text>
          {deal.items.map((i, idx) => (
            <Text key={idx} style={{ fontSize: 13, color: "#6a7282" }}>
              {i.quantity} x {i.name}{i.variantName ? ` (${i.variantName})` : ""}
            </Text>
          ))}
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text style={{ fontSize: 12, color: "#99a1af", textDecorationLine: "line-through" }}>₹{deal.originalPrice}</Text>
          <Text style={{ fontSize: 20, fontWeight: "800", color: colors.text }}>₹{deal.price}</Text>
          <Text style={{ fontSize: 11, color: "#6a7282" }}>+ ₹{deal.deliveryFee} delivery</Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {deal.distanceKm != null ? (
            <View style={styles.meta}><MapPin size={12} color="#6a7282" /><Text style={styles.metaText}>{deal.distanceKm} km</Text></View>
          ) : null}
          {ends ? (
            <View style={styles.meta}><Clock size={12} color="#6a7282" /><Text style={styles.metaText}>{deal.saleWindowSeconds ? "Sale ends in" : isHub ? "Fresh for" : "Ends in"} {timeLeft(ends, now)}</Text></View>
          ) : null}
        </View>
        <Pressable onPress={() => onGrab(deal)} style={styles.grabBtn}>
          <Text style={{ color: "#fff", fontWeight: "700", fontSize: 13 }}>Grab for ₹{deal.total}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function RescueDealsScreen() {
  const goBack = useAppBack();
  const { deal: dealParam } = useLocalSearchParams();
  const deepLinkDealId = typeof dealParam === "string" ? dealParam : "";
  const { colors } = useTheme();
  const companyName = useCompanyName();
  const { addresses = [], getDefaultAddress, userProfile } = useProfile();
  const { effectiveLocation, location } = useAppLocation();

  const [data, setData] = useState({ live: [], hub: [], myClaim: null, enabled: true });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [selected, setSelected] = useState(null);
  const [addressId, setAddressId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("wallet");
  const [walletBalance, setWalletBalance] = useState(null);
  const [paying, setPaying] = useState(false);
  const payingRef = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const usableAddresses = useMemo(() => addresses.filter((a) => addressCoords(a)), [addresses]);
  const pointKey = useMemo(() => {
    const c = addressCoords(getDefaultAddress?.());
    if (c) return `${c.lat.toFixed(3)},${c.lng.toFixed(3)}`;
    const loc = effectiveLocation || location;
    const lat = Number(loc?.latitude);
    const lng = Number(loc?.longitude);
    return Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(3)},${lng.toFixed(3)}` : "";
  }, [getDefaultAddress, effectiveLocation, location]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [lat, lng] = pointKey ? pointKey.split(",").map(Number) : [];
      const res = await getRescueDeals(pointKey ? { lat, lng } : {});
      setData(res?.data || { live: [], hub: [] });
    } catch (err) {
      if (!silent) toast.error(err?.data?.message || err?.message || "Could not load sale deals");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [pointKey]);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      if (!payingRef.current) load(true);
    }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load(true);
    setRefreshing(false);
  };

  const openGrab = async (deal) => {
    setSelected(deal);
    const def = getDefaultAddress?.();
    const first = (addressCoords(def) ? def : usableAddresses[0]) || null;
    setAddressId(first ? idOf(first) : "");
    try {
      const res = await getWallet();
      setWalletBalance(Number(res?.data?.wallet?.balance ?? 0));
    } catch {
      setWalletBalance(null);
    }
  };

  // Opened from Home / an offer toast with ?deal=<id>: open that deal's checkout once loaded
  const deepLinkHandledRef = useRef("");
  useEffect(() => {
    if (!deepLinkDealId || loading || deepLinkHandledRef.current === deepLinkDealId) return;
    deepLinkHandledRef.current = deepLinkDealId;
    const deal = [...(data.live || []), ...(data.hub || [])].find((d) => String(d.id) === deepLinkDealId);
    router.setParams({ deal: undefined });
    if (deal) openGrab(deal);
    else toast("This deal is no longer available.");
  }, [deepLinkDealId, loading, data]); // eslint-disable-line react-hooks/exhaustive-deps

  const setBusy = (v) => {
    payingRef.current = v;
    setPaying(v);
  };

  const openOrder = (orderId) => {
    setSelected(null);
    if (orderId) router.push({ pathname: "/orders/[orderId]", params: { orderId: String(orderId), confirmed: "true" } });
  };

  const payOnline = async (result, deal) => {
    const orderId = result?.order?._id || result?.order?.orderMongoId;
    try {
      const paid = await openRazorpayCheckout({
        razorpay: result.razorpay,
        name: companyName,
        description: `Food on High Sale - ${deal.restaurantName || "deal"}`,
        prefill: { name: userProfile?.name || "", email: userProfile?.email || "", contact: userProfile?.phone || "" },
        notes: { orderId, rescueId: deal.id },
      });
      await verifyPayment({ orderId, ...paid });
      toast.success("Payment done! Your meal is on its way.");
      openOrder(orderId);
    } catch (err) {
      if (isPaymentCancelled(err)) toast("Payment not finished. The deal stays reserved for a few minutes.");
      else toast.error(err?.data?.message || err?.message || "Payment failed");
      load(true);
    }
  };

  const grab = async () => {
    if (!selected) return;
    const address = usableAddresses.find((a) => idOf(a) === addressId);
    if (!address) {
      toast.error("Please add a delivery address with a map location");
      return;
    }
    setBusy(true);
    try {
      const res = await claimRescueDeal(selected.id, { address, paymentMethod });
      const result = res?.data || {};
      const orderId = result.order?._id || result.order?.orderMongoId;
      if (paymentMethod === "wallet" || !result.razorpay) {
        toast.success("Deal grabbed! Your meal is on its way.");
        openOrder(orderId);
        return;
      }
      await payOnline(result, selected);
    } catch (err) {
      toast.error(err?.data?.message || err?.message || "Could not grab this deal");
      if (["RESCUE_TAKEN", "RESCUE_EXPIRED"].includes(err?.data?.code)) {
        setSelected(null);
        load(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const resumeClaim = async () => {
    const claim = data.myClaim;
    if (!claim) return;
    setBusy(true);
    try {
      const res = await claimRescueDeal(claim.id, {});
      if (res?.data?.razorpay) await payOnline(res.data, claim);
      else load(true);
    } catch (err) {
      toast.error(err?.data?.message || err?.message || "Could not resume payment");
      load(true);
    } finally {
      setBusy(false);
    }
  };

  const releaseClaim = async () => {
    if (!data.myClaim) return;
    try {
      await releaseRescueDeal(data.myClaim.id);
      toast("Deal released");
    } catch (err) {
      toast.error(err?.data?.message || "Could not release the deal");
    }
    load(true);
  };

  const walletShort = Boolean(selected) && paymentMethod === "wallet" && walletBalance != null && walletBalance < selected.total;
  const section = (title, list, empty) => (
    <View style={{ gap: 10 }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {list.length === 0 ? (
        <View style={styles.empty}><Text style={{ fontSize: 13, color: "#6a7282", textAlign: "center" }}>{empty}</Text></View>
      ) : (
        list.map((deal) => <DealCard key={deal.id} deal={deal} now={now} onGrab={openGrab} colors={colors} />)
      )}
    </View>
  );

  return (
    <Screen>
      <View style={[styles.header, { borderBottomColor: colors.border || "#f3f4f6" }]}>
        <Pressable onPress={goBack} hitSlop={10}><ArrowLeft size={22} color={colors.text} /></Pressable>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text }}>🔥 Food on High Sale</Text>
          <Text style={{ fontSize: 12, color: "#6a7282" }}>Freshly made, nearby, at a big discount</Text>
        </View>
        <Pressable onPress={() => load()} hitSlop={10}><RefreshCw size={18} color={colors.text} /></Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {data.myClaim ? (
          <View style={styles.claimBox}>
            <Text style={{ fontWeight: "700", color: "#92400e" }}>Finish your payment</Text>
            <Text style={{ fontSize: 13, color: "#92400e" }}>
              {data.myClaim.restaurantName} — ₹{data.myClaim.total}. Reserved for you for {timeLeft(data.myClaim.paymentExpiresAt, now)}.
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <Pressable disabled={paying} onPress={resumeClaim} style={[styles.btn, { backgroundColor: RED, opacity: paying ? 0.6 : 1 }]}>
                {paying ? <ActivityIndicator color="#fff" size="small" /> : <Text style={{ color: "#fff", fontWeight: "700" }}>Pay now</Text>}
              </Pressable>
              <Pressable disabled={paying} onPress={releaseClaim} style={[styles.btn, styles.outline]}>
                <Text style={{ color: "#101828", fontWeight: "600" }}>Release</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 60 }} color={RED} />
        ) : data.enabled === false ? (
          <Text style={{ textAlign: "center", color: "#6a7282", marginTop: 60 }}>Food on High Sale is not available right now.</Text>
        ) : (
          <>
            {section("LIVE NEAR YOU", data.live || [], "No live rescues near you right now. We'll notify you when one comes up.")}
            {section(`LIMITED STOCK${data.hubName ? ` · ${data.hubName}` : ""}`, data.hub || [], "Nothing at the hub right now.")}
          </>
        )}
      </ScrollView>

      <Dialog visible={Boolean(selected)} onClose={() => !paying && setSelected(null)} style={{ backgroundColor: "#fff", borderColor: "#e5e7eb" }}>
        {selected ? (
          <View style={{ gap: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ flex: 1, fontSize: 18, fontWeight: "700", color: "#101828" }}>Grab this deal</Text>
              <Pressable onPress={() => !paying && setSelected(null)} hitSlop={8}><X size={16} color="#99a1af" /></Pressable>
            </View>
            <View style={styles.summary}>
              <Text style={{ fontWeight: "700", color: "#101828" }}>{selected.restaurantName}</Text>
              <Text style={{ fontSize: 12, color: "#6a7282" }}>{selected.items.map((i) => `${i.quantity} x ${i.name}`).join(", ")}</Text>
              <View style={styles.row}><Text style={styles.rowText}>Food</Text><Text style={styles.rowText}>₹{selected.price}</Text></View>
              <View style={styles.row}><Text style={styles.rowText}>Delivery</Text><Text style={styles.rowText}>₹{selected.deliveryFee}</Text></View>
              <View style={[styles.row, { borderTopWidth: 1, borderTopColor: "#e5e7eb", paddingTop: 6 }]}>
                <Text style={{ fontWeight: "700", color: "#101828" }}>Total</Text>
                <Text style={{ fontWeight: "700", color: "#101828" }}>₹{selected.total}</Text>
              </View>
            </View>

            <Text style={{ fontWeight: "600", color: "#101828" }}>Deliver to</Text>
            {usableAddresses.length === 0 ? (
              <Text style={{ fontSize: 13, color: "#dc2626" }}>Add a delivery address (with map location) in your profile first.</Text>
            ) : (
              <View style={{ gap: 6 }}>
                {usableAddresses.slice(0, 4).map((a) => (
                  <Pressable
                    key={idOf(a)}
                    disabled={paying}
                    onPress={() => setAddressId(idOf(a))}
                    style={[styles.option, addressId === idOf(a) && styles.optionOn]}
                  >
                    <Text style={{ fontSize: 13, color: "#101828" }} numberOfLines={2}>
                      <Text style={{ fontWeight: "700" }}>{a.label || "Address"}</Text> — {addressLabel(a)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}

            <Text style={{ fontWeight: "600", color: "#101828" }}>Pay with</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {[
                ["wallet", `Wallet${walletBalance != null ? ` (₹${walletBalance})` : ""}`, Wallet],
                ["razorpay", "Online", CreditCard],
              ].map(([value, label, Icon]) => (
                <Pressable
                  key={value}
                  disabled={paying}
                  onPress={() => setPaymentMethod(value)}
                  style={[styles.option, { flex: 1, flexDirection: "row", gap: 6, alignItems: "center" }, paymentMethod === value && styles.optionOn]}
                >
                  <Icon size={15} color="#101828" />
                  <Text style={{ fontSize: 13, color: "#101828" }}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {walletShort ? <Text style={{ fontSize: 12, color: "#dc2626" }}>Not enough wallet balance. Choose Online.</Text> : null}
            <Text style={{ fontSize: 11, color: "#99a1af" }}>Sale orders cannot be cancelled. Cash on delivery is not available.</Text>

            <Pressable
              disabled={paying || usableAddresses.length === 0 || walletShort}
              onPress={grab}
              style={[styles.payBtn, { opacity: paying || usableAddresses.length === 0 || walletShort ? 0.5 : 1 }]}
            >
              {paying ? <ActivityIndicator color="#fff" size="small" /> : <Text style={{ color: "#fff", fontWeight: "700", fontSize: 15 }}>Pay ₹{selected.total}</Text>}
            </Pressable>
          </View>
        ) : null}
      </Dialog>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1 },
  sectionTitle: { fontSize: 12, fontWeight: "700", letterSpacing: 0.6, color: "#6a7282" },
  empty: { borderRadius: 16, borderWidth: 1, borderStyle: "dashed", borderColor: "#e5e7eb", padding: 20 },
  card: { borderRadius: 16, borderWidth: 1, borderColor: "#f3f4f6", padding: 14 },
  chip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  meta: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaText: { fontSize: 12, color: "#6a7282" },
  grabBtn: { backgroundColor: RED, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9 },
  claimBox: { borderRadius: 16, borderWidth: 1, borderColor: "#fde68a", backgroundColor: "#fffbeb", padding: 14, gap: 4 },
  btn: { flex: 1, height: 42, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  outline: { borderWidth: 1, borderColor: "#e5e7eb", backgroundColor: "#fff" },
  summary: { borderRadius: 12, backgroundColor: "#f9fafb", padding: 12, gap: 4 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  rowText: { fontSize: 13, color: "#364153" },
  option: { borderRadius: 10, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 12, paddingVertical: 10 },
  optionOn: { borderColor: RED, backgroundColor: "#fef2f2" },
  payBtn: { height: 48, borderRadius: 12, backgroundColor: RED, alignItems: "center", justifyContent: "center" },
});
