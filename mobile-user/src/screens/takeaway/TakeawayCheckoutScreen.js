// Port of pages/user/takeaway/TakeawayCheckout.jsx: self-pickup checkout (items, pickup time, bill,
// online or wallet payment). Cash is not offered for take away.
import { router } from "expo-router";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  ChevronRight,
  FileText,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Store,
  Timer,
  Wallet,
  X,
  Zap,
} from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { calculateOrder, cancelOrder, createOrder, getPublicFeeSettings, getTakeawayConfig, getWallet, verifyPayment } from "../../api";
import { FOOD_IMAGES } from "../../components/restaurant-cards/RestaurantImageCarousel";
import { TakeawayEmptyIllustration, takeawayAccent } from "../../components/takeaway/TakeawayUnavailableState";
import { AppImage, BottomSheet, Dialog, Screen, Text, toast } from "../../components/ui";
import { useCompanyName } from "../../context/AppSettingsContext";
import { useOrders } from "../../context/OrdersContext";
import { useProfile } from "../../context/ProfileContext";
import { withProtected } from "../../navigation/Protected";
import { isPaymentCancelled, openRazorpayCheckout } from "../../lib/razorpay";
import { takeawayCartActions, useTakeawayCart } from "../../lib/takeawayCart";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";

const SLOT_STEP_MIN = 15;
const RUPEE = "₹";
const DEFAULT_CONFIG = { instantMinMinutes: 25, instantMaxMinutes: 30, laterMinMinutes: 60, laterMaxMinutes: 180 };

const fmtTime = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });

/** Pickup-later slots: every 15 min, between laterMin and laterMax minutes from now. */
function buildSlots(config, now) {
  const min = now + config.laterMinMinutes * 60000;
  const max = now + config.laterMaxMinutes * 60000;
  const step = SLOT_STEP_MIN * 60000;
  const slots = [];
  for (let t = Math.ceil(min / step) * step; t <= max - 60000; t += step) slots.push(new Date(t));
  return slots;
}

function Card({ children, style }) {
  const { isDark } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderColor: isDark ? "#27272a" : tw.gray100 }, style]}>
      {children}
    </View>
  );
}

function TakeawayCheckoutScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const cart = useTakeawayCart();
  const { userProfile } = useProfile();
  const companyName = useCompanyName();
  // Web fires an "order-placed" event for the active-order card; here OrdersContext does that.
  const { upsertOrder } = useOrders();
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [mode, setMode] = useState("instant");
  const [slotIso, setSlotIso] = useState("");
  const [pricing, setPricing] = useState(null);
  const [pricingError, setPricingError] = useState("");
  const [loadingPricing, setLoadingPricing] = useState(false);
  const [feeSettings, setFeeSettings] = useState({ platformFee: 0, packagingFee: 0, gstRate: 0, gstOnPlatformFee: 0, gstOnPackagingFee: 0 });
  const [placing, setPlacing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [paymentMethod, setPaymentMethod] = useState("razorpay");
  const [walletBalance, setWalletBalance] = useState(0);
  const [loadingWallet, setLoadingWallet] = useState(false);
  const [showPaymentSheet, setShowPaymentSheet] = useState(false);
  const [showBillDetails, setShowBillDetails] = useState(true);
  const [showGstModal, setShowGstModal] = useState(false);
  const placingRef = useRef(false);

  useEffect(() => {
    getTakeawayConfig()
      .then((res) => res?.data && setConfig({ ...DEFAULT_CONFIG, ...res.data }))
      .catch(() => {});
  }, []);

  // Public fee settings (same source as the web Cart) so real fees never flash as ₹0.00.
  useEffect(() => {
    let alive = true;
    const fetchFeeSettings = async () => {
      try {
        const res = await getPublicFeeSettings();
        const fs = res?.data?.feeSettings;
        if (alive && res?.success && fs) {
          setFeeSettings({
            platformFee: Number(fs.platformFee ?? 0) || 0,
            packagingFee: Number(fs.packagingFee ?? 0) || 0,
            gstRate: Number(fs.gstRate ?? 0) || 0,
            gstOnPlatformFee: Number(fs.gstOnPlatformFee ?? 0) || 0,
            gstOnPackagingFee: Number(fs.gstOnPackagingFee ?? 0) || 0,
          });
        }
      } catch {
        // server calculateOrder pricing still applies when available
      }
    };
    fetchFeeSettings();
    const id = setInterval(fetchFeeSettings, 30000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const refreshWallet = () =>
    getWallet()
      .then((res) => {
        if (res?.success && res?.data?.wallet) setWalletBalance(Number(res.data.wallet.balance) || 0);
      })
      .catch(() => setWalletBalance(0));

  useEffect(() => {
    let alive = true;
    setLoadingWallet(true);
    getWallet()
      .then((res) => {
        if (alive && res?.success && res?.data?.wallet) setWalletBalance(Number(res.data.wallet.balance) || 0);
      })
      .catch(() => alive && setWalletBalance(0))
      .finally(() => alive && setLoadingWallet(false));
    return () => {
      alive = false;
    };
  }, []);

  // Keep the slot list fresh while the page is open (the window moves with the clock).
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  const slots = useMemo(() => buildSlots(config, now), [config, now]);
  const slotValid = Boolean(slotIso) && slots.some((s) => s.toISOString() === slotIso);
  const effectiveSlot = mode === "later" ? (slotValid ? slotIso : slots[0]?.toISOString() || "") : slotIso;

  const orderItems = useMemo(
    () =>
      cart.items.map((i) => ({
        itemId: i.itemId,
        name: i.name,
        price: i.price,
        originalPrice: i.price,
        variantId: i.variantId || undefined,
        variantName: i.variantName || undefined,
        variantPrice: i.price,
        toppings: i.toppings?.length ? i.toppings : undefined,
        toppingsTotal: Number(i.toppingsTotal) || 0,
        basePrice: Number.isFinite(Number(i.basePrice)) ? Number(i.basePrice) : undefined,
        quantity: i.quantity,
        image: i.image || "",
        isVeg: i.isVeg === true,
      })),
    [cart.items],
  );

  // Server-calculated bill (fulfillmentType: takeaway => zero delivery fee and delivery GST).
  const restaurantId = cart.restaurant?.id;
  useEffect(() => {
    if (!restaurantId || orderItems.length === 0) {
      setPricing(null);
      setLoadingPricing(false);
      return undefined;
    }
    let alive = true;
    setLoadingPricing(true);
    calculateOrder({ items: orderItems, restaurantId, fulfillmentType: "takeaway" })
      .then((res) => {
        if (!alive) return;
        setPricing(res?.data?.pricing || null);
        setPricingError("");
      })
      .catch((err) => alive && setPricingError(err?.data?.message || "Could not calculate the bill"))
      .finally(() => alive && setLoadingPricing(false));
    return () => {
      alive = false;
    };
  }, [restaurantId, orderItems]);

  const toppingsBillTotal = useMemo(
    () => cart.items.reduce((sum, item) => sum + (Number(item.toppingsTotal) || 0) * (Number(item.quantity) || 1), 0),
    [cart.items],
  );

  const t = takeawayAccent(isDark);
  const pageBg = isDark ? "#0a0a0a" : "#f5f5f7";
  const strong = isDark ? "#ffffff" : tw.gray900;
  const muted = isDark ? tw.gray400 : tw.gray500;
  const tint = `${colors.primary}1A`;
  const backToMenu = () => router.navigate(cart.restaurant?.id ? `/takeaway/${cart.restaurant.id}` : "/takeaway");

  if (cart.items.length === 0) {
    return (
      <Screen background={isDark ? "#0a0a0a" : "#fffafd"}>
        <View style={styles.emptyHeader}>
          <Pressable onPress={() => router.navigate("/takeaway")} accessibilityLabel="Back" style={[styles.emptyBack, { backgroundColor: isDark ? "#18181b" : "rgba(255,255,255,0.9)", borderColor: isDark ? "#27272a" : tw.gray100 }]}>
            <ArrowLeft size={20} color={colors.primary} />
          </Pressable>
          <Text style={{ fontSize: 18, fontWeight: "600", color: isDark ? "#ffffff" : tw.gray800 }}>Take Away Checkout</Text>
        </View>
        <View style={styles.emptyBody}>
          <TakeawayEmptyIllustration width={224} />
          <Text style={[styles.emptyTitle, { color: strong }]}>
            Your Cart is <Text style={[styles.emptyTitle, { color: t.accent }]}>Empty!</Text>
          </Text>
          <Text style={[styles.emptyText, { color: muted }]}>
            Add delicious dishes from a take away restaurant to place your self-pickup order.
          </Text>
          <Pressable onPress={() => router.navigate("/takeaway")} style={[styles.browseBtn, { backgroundColor: colors.primary }]}>
            <ShoppingBag size={16} color="#ffffff" />
            <Text style={styles.browseText}>Browse Take Away Restaurants</Text>
          </Pressable>
        </View>
      </Screen>
    );
  }

  // Cart.jsx billing, without any delivery fees. Server pricing when loaded, else the public fee
  // settings so real fees never flash as ₹0.00.
  const subtotal = Number(pricing?.subtotal ?? cart.subtotal) || 0;
  const itemsOnlyTotal = Math.max(0, subtotal - toppingsBillTotal);
  const platformFee = pricing != null ? Number(pricing.platformFee ?? 0) : Number(feeSettings.platformFee ?? 0);
  const packagingFee = pricing != null ? Number(pricing.packagingFee ?? 0) : Number(feeSettings.packagingFee ?? 0);
  const gstOnItemTotal =
    pricing?.taxBreakdown?.itemTax != null ? Number(pricing.taxBreakdown.itemTax) : subtotal * ((Number(feeSettings.gstRate) || 0) / 100);
  const gstOnPlatformFee =
    pricing?.taxBreakdown?.platformTax != null
      ? Number(pricing.taxBreakdown.platformTax)
      : platformFee * ((Number(feeSettings.gstOnPlatformFee) || 0) / 100);
  const gstOnPackagingFee =
    pricing?.taxBreakdown?.packagingTax != null
      ? Number(pricing.taxBreakdown.packagingTax)
      : packagingFee * ((Number(feeSettings.gstOnPackagingFee) || 0) / 100);
  const gstCharges = pricing != null ? Number(pricing.tax ?? 0) : Math.round(gstOnItemTotal + gstOnPlatformFee + gstOnPackagingFee);
  const discount = Number(pricing?.discount) || 0;
  const totalBeforeDiscount = subtotal + platformFee + packagingFee + gstCharges;
  const total = pricing?.total != null ? Number(pricing.total) : Math.max(0, totalBeforeDiscount - discount);

  const customerName = userProfile?.name || "";
  const customerPhone = userProfile?.phone || "";

  const goToOrder = (orderId) => router.replace(`/takeaway/order/${orderId}`);

  const placeOrder = async () => {
    if (placingRef.current) return;
    if (mode === "later" && !effectiveSlot) {
      toast.error("Please choose a pickup time");
      return;
    }
    if (paymentMethod === "wallet" && walletBalance < total) {
      toast.error(`Insufficient wallet balance. Required: ${RUPEE}${total.toFixed(2)}, Available: ${RUPEE}${walletBalance.toFixed(2)}`);
      return;
    }
    const finalPricing = {
      subtotal: Number(pricing?.subtotal ?? subtotal) || 0,
      tax: Number(pricing?.tax ?? gstCharges) || 0,
      packagingFee: Number(pricing?.packagingFee ?? packagingFee) || 0,
      deliveryFee: 0,
      platformFee: Number(pricing?.platformFee ?? platformFee) || 0,
      discount: Number(pricing?.discount ?? discount) || 0,
      total: Number(pricing?.total ?? total) || 0,
    };
    if (finalPricing.total <= 0 && cart.items.length > 0) {
      toast.error(pricingError || "Could not calculate your bill. Please try again.");
      return;
    }
    placingRef.current = true;
    setPlacing(true);
    const done = () => {
      placingRef.current = false;
      setPlacing(false);
    };
    try {
      const res = await createOrder({
        items: orderItems,
        restaurantId: cart.restaurant.id,
        restaurantName: cart.restaurant.name,
        fulfillmentType: "takeaway",
        takeaway: mode === "later" ? { mode, pickupAt: effectiveSlot } : { mode },
        paymentMethod,
        customerName,
        customerPhone,
        pricing: finalPricing,
      });
      const { order, razorpay } = res?.data || {};
      const orderId = order?._id || order?.id || order?.orderMongoId;
      if (!orderId) throw new Error(res?.message || "Could not place the order");

      // Wallet: already paid and deducted by the backend.
      if (paymentMethod === "wallet") {
        takeawayCartActions.clear();
        if (order) upsertOrder(order);
        refreshWallet();
        toast.success("Order placed with Wallet payment! Waiting for the restaurant to accept.");
        goToOrder(orderId);
        return;
      }

      if (!razorpay?.orderId || !razorpay?.key) throw new Error("Payment gateway is not available. Please try again.");

      let paid;
      try {
        paid = await openRazorpayCheckout({
          razorpay,
          name: companyName,
          description: `Take away order - ₹${(razorpay.amount / 100).toFixed(2)}`,
          prefill: { name: customerName, email: userProfile?.email || "", contact: String(customerPhone).replace(/\D/g, "").slice(-10) },
          notes: { orderId, restaurantId: cart.restaurant.id, fulfillmentType: "takeaway" },
        });
      } catch (err) {
        // An unpaid order is also swept by the server; drop it now so it never shows up.
        await cancelOrder(orderId, {
          reason: isPaymentCancelled(err) ? "User closed payment gateway without paying" : "Payment failed or was not completed",
        }).catch(() => {});
        if (isPaymentCancelled(err)) toast("Payment cancelled. No order has been placed.");
        else toast.error(err?.description || err?.message || "Payment failed. Please try again.");
        done();
        return;
      }

      try {
        const verify = await verifyPayment({ orderId, ...paid });
        if (!verify?.success) throw new Error(verify?.message || "Payment verification failed");
        takeawayCartActions.clear();
        if (order) upsertOrder(order);
        toast.success("Order placed! Waiting for the restaurant to accept.");
        goToOrder(orderId);
      } catch (err) {
        toast.error(err?.data?.message || err?.message || "Payment verification failed. Contact support if money was deducted.");
        done();
      }
    } catch (err) {
      toast.error(err?.data?.message || err?.message || "Could not place the order");
      done();
    }
  };

  const modeCard = (value, Icon, title, body) => {
    const active = mode === value;
    return (
      <Pressable
        onPress={() => setMode(value)}
        style={[
          styles.modeCard,
          active ? { borderColor: colors.primary, backgroundColor: `${colors.primary}0D` } : { borderColor: isDark ? "#3f3f46" : tw.gray200 },
        ]}
      >
        <View style={styles.modeHead}>
          <View style={styles.modeTitleRow}>
            <Icon size={16} color={colors.primary} />
            <Text style={[styles.modeTitle, { color: strong }]}>{title}</Text>
          </View>
          <View style={[styles.radio, active ? { borderColor: colors.primary, backgroundColor: colors.primary } : { borderColor: isDark ? "#52525b" : tw.gray300 }]}>
            {active ? <Check size={12} color="#ffffff" strokeWidth={3} /> : null}
          </View>
        </View>
        <Text style={[styles.modeBody, { color: isDark ? tw.gray400 : tw.gray600 }]}>{body}</Text>
      </Pressable>
    );
  };

  const billRow = (label, value, opts = {}) => (
    <View style={styles.billRow}>
      {opts.onPressLabel ? (
        <Pressable onPress={opts.onPressLabel}>
          <Text style={[styles.billLabel, styles.dashed, { color: isDark ? tw.gray400 : tw.gray600 }]}>{label}</Text>
        </Pressable>
      ) : (
        <Text style={[styles.billLabel, { color: opts.color || (isDark ? tw.gray400 : tw.gray600) }]}>{label}</Text>
      )}
      <Text style={[styles.billValue, { color: opts.color || (isDark ? tw.gray200 : tw.gray800) }]}>{value}</Text>
    </View>
  );

  const walletShort = !loadingWallet && walletBalance < total;
  const paymentOptions = [
    { id: "razorpay", name: "Online Payment", description: "UPI, Cards, Netbanking", Icon: Zap, iconBg: isDark ? "rgba(0,79,59,0.4)" : "#ecfdf5", iconColor: isDark ? "#00d492" : "#009966", badge: "SECURE" },
    {
      id: "wallet",
      name: "Quick Wallet",
      description: "Pay from your wallet",
      Icon: Wallet,
      iconBg: isDark ? "rgba(28,57,142,0.4)" : "#eff6ff",
      iconColor: isDark ? "#51a2ff" : "#155dfc",
      subInfo: loadingWallet ? "Checking..." : `Bal: ${RUPEE}${walletBalance.toFixed(0)}`,
      disabled: walletShort,
      disabledText: `Low Balance (Bal: ${RUPEE}${walletBalance.toFixed(0)})`,
    },
  ];

  return (
    <Screen background={pageBg}>
      <View style={[styles.header, { backgroundColor: isDark ? "rgba(20,20,20,0.95)" : "rgba(255,255,255,0.95)", borderBottomColor: isDark ? "#27272a" : tw.gray100 }]}>
        <View style={styles.headerLeft}>
          <Pressable onPress={backToMenu} accessibilityLabel="Back" style={[styles.backBtn, { borderColor: isDark ? "#3f3f46" : tw.gray200, backgroundColor: isDark ? "#1a1a1a" : "#ffffff" }]}>
            <ArrowLeft size={18} color={isDark ? tw.gray100 : tw.gray800} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={[styles.headerTitle, { color: isDark ? "#ffffff" : tw.gray800 }]}>
              Take Away Checkout
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 12, color: muted }}>
              {cart.restaurant?.name}
            </Text>
          </View>
        </View>
        <View style={[styles.pickupChip, { backgroundColor: tint }]}>
          <ShoppingBag size={12} color={colors.primary} />
          <Text style={[styles.pickupChipText, { color: colors.primary }]}>SELF PICKUP</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 140 + insets.bottom }]}>
        <Card style={styles.banner}>
          <View style={[styles.bannerIcon, { backgroundColor: tint }]}>
            <Store size={20} color={colors.primary} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "700", color: strong }}>
              {cart.restaurant?.name}
            </Text>
            <Text style={{ fontSize: 12, color: muted }}>Pick up directly from the restaurant counter</Text>
          </View>
          <View style={[styles.onlyChip, { backgroundColor: isDark ? "rgba(0,188,125,0.15)" : "#ecfdf5" }]}>
            <Text style={[styles.onlyText, { color: isDark ? "#00d492" : "#007a55" }]}>PICKUP ONLY</Text>
          </View>
        </Card>

        <Card style={{ padding: 16 }}>
          <View style={styles.itemsHead}>
            <Text style={[styles.sectionTitle, { color: strong }]}>Your Items ({cart.itemCount})</Text>
            <Pressable onPress={backToMenu} style={[styles.addMore, { backgroundColor: tint }]}>
              <Text style={[styles.addMoreText, { color: colors.primary }]}>+ Add more</Text>
            </Pressable>
          </View>
          {cart.items.map((i, idx) => (
            <View key={i.lineId} style={[styles.itemRow, idx > 0 && { borderTopWidth: 1, borderTopColor: isDark ? "#27272a" : tw.gray100 }]}>
              <AppImage src={i.image || FOOD_IMAGES[0]} width={48} fallbackSrc={FOOD_IMAGES[0]} style={[styles.itemImage, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.itemNameRow}>
                  <View style={[styles.vegBox, { borderColor: i.isVeg ? tw.green600 : tw.red600 }]}>
                    <View style={[styles.vegDot, { backgroundColor: i.isVeg ? tw.green600 : tw.red600 }]} />
                  </View>
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, fontWeight: "700", color: strong }}>
                    {i.name}
                  </Text>
                </View>
                {i.variantName || i.toppings?.length > 0 ? (
                  <Text numberOfLines={1} style={{ marginTop: 2, fontSize: 11, color: muted }}>
                    {[i.variantName, ...(i.toppings || []).map((tp) => tp.name)].filter(Boolean).join(", ")}
                  </Text>
                ) : null}
                <Text style={{ marginTop: 2, fontSize: 12, fontWeight: "600", color: isDark ? tw.gray300 : tw.gray700 }}>
                  {RUPEE}
                  {(Number(i.price) * Number(i.quantity)).toFixed(2)}
                </Text>
              </View>
              <View style={[styles.stepper, { borderColor: colors.primary, backgroundColor: `${colors.primary}0D` }]}>
                <Pressable accessibilityLabel="Remove one" hitSlop={6} onPress={() => takeawayCartActions.setQuantity(i.lineId, i.quantity - 1)} style={styles.stepBtn}>
                  <Minus size={14} color={colors.primary} strokeWidth={2.5} />
                </Pressable>
                <Text style={[styles.stepQty, { color: colors.primary }]}>{i.quantity}</Text>
                <Pressable accessibilityLabel="Add one" hitSlop={6} onPress={() => takeawayCartActions.setQuantity(i.lineId, i.quantity + 1)} style={styles.stepBtn}>
                  <Plus size={14} color={colors.primary} strokeWidth={2.5} />
                </Pressable>
              </View>
            </View>
          ))}
        </Card>

        <Card style={{ padding: 16 }}>
          <Text style={[styles.sectionTitle, { color: strong, marginBottom: 12 }]}>When will you pick it up?</Text>
          <View style={{ gap: 12 }}>
            {modeCard(
              "instant",
              Zap,
              "Instant Pickup",
              `Ready in ${config.instantMinMinutes}–${config.instantMaxMinutes} minutes. Reach the restaurant on time.`,
            )}
            {modeCard(
              "later",
              CalendarClock,
              "Pickup Later",
              `Schedule between ${Math.round((config.laterMinMinutes / 60) * 10) / 10}–${Math.round((config.laterMaxMinutes / 60) * 10) / 10} hrs from now.`,
            )}
          </View>
          {mode === "later" ? (
            <View style={{ marginTop: 14 }}>
              {slots.length === 0 ? (
                <Text style={{ fontSize: 12, fontWeight: "500", color: isDark ? "#ff6467" : "#e7000b" }}>No pickup slots available right now.</Text>
              ) : (
                <>
                  <Text style={{ fontSize: 12, fontWeight: "600", marginBottom: 8, color: isDark ? tw.gray300 : tw.gray700 }}>Choose pickup slot</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
                    {slots.map((s) => {
                      const iso = s.toISOString();
                      const selected = effectiveSlot === iso;
                      return (
                        <Pressable
                          key={iso}
                          onPress={() => setSlotIso(iso)}
                          style={[
                            styles.slot,
                            selected
                              ? { borderColor: colors.primary, backgroundColor: colors.primary }
                              : { borderColor: isDark ? "#3f3f46" : tw.gray200, backgroundColor: isDark ? "#18181b" : tw.gray50 },
                          ]}
                        >
                          <Text style={{ fontSize: 12, fontWeight: "600", color: selected ? "#ffffff" : isDark ? tw.gray300 : tw.gray700 }}>
                            {s.toLocaleDateString("en-IN", { weekday: "short" })}, {fmtTime(s)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </>
              )}
            </View>
          ) : null}
          <View style={[styles.note, { backgroundColor: isDark ? "rgba(70,25,1,0.35)" : "#fffbeb", borderColor: isDark ? "rgba(123,51,6,0.4)" : "rgba(254,230,133,0.7)" }]}>
            <Timer size={16} color={isDark ? "#ffd230" : "#973c00"} />
            <Text style={{ flex: 1, fontSize: 12, color: isDark ? "#ffd230" : "#973c00" }}>
              Once placed, a take away order cannot be cancelled. Uncollected orders are non-refundable.
            </Text>
          </View>
        </Card>

        <Card style={{ paddingHorizontal: 16, paddingVertical: 20 }}>
          <Pressable onPress={() => setShowBillDetails((p) => !p)} style={styles.billHead}>
            <View style={styles.billHeadLeft}>
              <FileText size={20} color={isDark ? tw.gray400 : tw.gray500} />
              <View>
                <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                  <Text style={[styles.toPay, { color: isDark ? tw.green500 : tw.green600 }]}>To Pay</Text>
                  <Text style={[styles.toPay, { color: isDark ? tw.green500 : tw.green600 }]}>
                    {RUPEE}
                    {total.toFixed(2)}
                  </Text>
                </View>
                <Text style={{ fontSize: 12, marginTop: 2, color: muted }}>{loadingPricing ? "Calculating exact charges…" : "Incl. taxes and charges"}</Text>
              </View>
            </View>
            <ChevronRight size={20} color={tw.gray400} style={{ transform: [{ rotate: showBillDetails ? "90deg" : "0deg" }] }} />
          </Pressable>

          {showBillDetails ? (
            <View style={[styles.billBody, { borderTopColor: isDark ? "#27272a" : tw.gray200 }]}>
              {pricingError ? (
                <View style={[styles.errorBox, { backgroundColor: isDark ? "rgba(70,8,9,0.35)" : "#fef2f2" }]}>
                  <Text style={{ fontSize: 12, color: isDark ? "#ff6467" : "#e7000b" }}>{pricingError}</Text>
                </View>
              ) : null}
              {billRow("Item Total", `${RUPEE}${itemsOnlyTotal.toFixed(2)}`)}
              {toppingsBillTotal > 0 ? (
                <View style={{ gap: 4 }}>
                  {billRow("Toppings", `${RUPEE}${toppingsBillTotal.toFixed(2)}`)}
                  <View style={[styles.toppingsList, { borderLeftColor: isDark ? "#27272a" : tw.gray100 }]}>
                    {cart.items
                      .filter((item) => Array.isArray(item.toppings) && item.toppings.length > 0)
                      .flatMap((item) =>
                        item.toppings.map((topping) => (
                          <View key={`${item.lineId}-${topping.id}`} style={styles.billRow}>
                            <Text numberOfLines={1} style={{ flex: 1, fontSize: 11, color: muted }}>
                              {topping.name}
                              {item.name ? ` · ${item.name}` : ""}
                              {(item.quantity || 1) > 1 ? ` × ${item.quantity}` : ""}
                            </Text>
                            <Text style={{ fontSize: 11, color: muted }}>
                              {RUPEE}
                              {((Number(topping.price) || 0) * (item.quantity || 1)).toFixed(2)}
                            </Text>
                          </View>
                        )),
                      )}
                  </View>
                </View>
              ) : null}
              {billRow("Platform Fee", `${RUPEE}${platformFee.toFixed(2)}`)}
              {billRow("Packaging Charges", `${RUPEE}${packagingFee.toFixed(2)}`)}
              {billRow("GST", `${RUPEE}${gstCharges.toFixed(2)}`, { onPressLabel: () => setShowGstModal(true) })}
              {discount > 0 ? billRow("Discount", `-${RUPEE}${discount.toFixed(2)}`, { color: colors.primary }) : null}
              <View style={[styles.billRow, styles.billTotal, { borderTopColor: isDark ? "#27272a" : tw.gray200 }]}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: strong }}>To Pay</Text>
                <Text style={{ fontSize: 16, fontWeight: "700", color: strong }}>
                  {RUPEE}
                  {total.toFixed(2)}
                </Text>
              </View>
            </View>
          ) : null}
        </Card>

        <Card style={styles.secure}>
          <ShieldCheck size={16} color={isDark ? "#00d492" : "#009966"} />
          <Text style={{ flex: 1, fontSize: 12, fontWeight: "500", color: muted }}>
            Cash on delivery is not available for take away. Restaurant has {config.acceptTimeoutMinutes || 5} mins to accept, else you are refunded automatically.
          </Text>
        </Card>
      </ScrollView>

      <View style={[styles.bar, { backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderTopColor: isDark ? "#27272a" : tw.gray100, paddingBottom: 8 + insets.bottom }]}>
        <Pressable
          onPress={() => setShowPaymentSheet(true)}
          style={[styles.payWith, { backgroundColor: isDark ? "#222222" : tw.gray50, borderColor: isDark ? "#27272a" : tw.gray100 }]}
        >
          <View style={styles.payLeft}>
            <View style={[styles.payIcon, { backgroundColor: tint }]}>
              {paymentMethod === "wallet" ? <Wallet size={16} color={colors.primary} /> : <Zap size={16} color={colors.primary} />}
            </View>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <Text style={[styles.payingWith, { color: muted }]}>PAYING WITH</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: "700", color: isDark ? tw.gray100 : tw.gray800 }}>
                  {paymentMethod === "wallet" ? "Wallet" : "Online"}
                </Text>
                {paymentMethod === "wallet" ? (
                  <View style={{ paddingHorizontal: 4, borderRadius: 4, backgroundColor: isDark ? "rgba(13,84,43,0.2)" : tw.green50 }}>
                    <Text style={{ fontSize: 10, fontWeight: "700", color: isDark ? "#05df72" : tw.green600 }}>
                      {RUPEE}
                      {walletBalance.toFixed(0)}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
          <View style={[styles.change, { backgroundColor: `${colors.primary}0D` }]}>
            <ChevronRight size={12} color={colors.primary} />
          </View>
        </Pressable>

        <Pressable
          onPress={placeOrder}
          disabled={placing}
          style={({ pressed }) => [
            styles.place,
            { backgroundColor: colors.primary, opacity: placing ? 0.5 : 1, transform: [{ scale: pressed && !placing ? 0.98 : 1 }] },
          ]}
        >
          <View style={styles.totalBox}>
            <Text style={styles.totalAmount}>
              {RUPEE}
              {total.toFixed(2)}
            </Text>
            <Text style={styles.totalLabel}>TOTAL</Text>
          </View>
          <View style={styles.placeCenter}>
            <Text numberOfLines={1} style={styles.placeText}>
              {placing ? "Processing..." : "Place Order"}
            </Text>
            <ChevronRight size={16} color="#ffffff" />
          </View>
        </Pressable>
      </View>

      <BottomSheet visible={showPaymentSheet} onClose={() => setShowPaymentSheet(false)} maxHeight="80%" style={{ backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20 }}>
        <View style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 999, marginBottom: 20, backgroundColor: isDark ? "#3f3f46" : tw.gray200 }} />
        <View style={styles.sheetHead}>
          <View>
            <Text style={{ fontSize: 20, fontWeight: "800", color: strong }}>Payment Method</Text>
            <Text style={{ fontSize: 11, fontWeight: "700", marginTop: 4, color: tw.gray400 }}>SELECT HOW YOU WANT TO PAY</Text>
          </View>
          <Pressable onPress={() => setShowPaymentSheet(false)} accessibilityLabel="Close" style={[styles.sheetClose, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
            <X size={16} color={tw.gray500} />
          </Pressable>
        </View>
        <View style={{ gap: 12 }}>
          {paymentOptions.map((option) => {
            const selected = paymentMethod === option.id;
            return (
              <Pressable
                key={option.id}
                disabled={option.disabled}
                onPress={() => {
                  setPaymentMethod(option.id);
                  setShowPaymentSheet(false);
                }}
                style={[
                  styles.option,
                  selected
                    ? { borderColor: colors.primary, backgroundColor: colors.primary, boxShadow: `0px 10px 15px -3px ${colors.primary}4D` }
                    : { borderColor: isDark ? "#27272a" : tw.gray100, backgroundColor: isDark ? "#222222" : "#ffffff" },
                  option.disabled && { opacity: 0.5 },
                ]}
              >
                <View style={styles.optionLeft}>
                  <View style={[styles.optionIcon, { backgroundColor: selected ? "rgba(255,255,255,0.2)" : option.iconBg }]}>
                    <option.Icon size={20} color={selected ? "#ffffff" : option.iconColor} />
                  </View>
                  <View style={{ flexShrink: 1 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Text style={{ fontSize: 14, fontWeight: "900", color: selected ? "#ffffff" : strong }}>{option.name}</Text>
                      {option.badge ? (
                        <View style={[styles.badge, { backgroundColor: selected ? "rgba(255,255,255,0.2)" : isDark ? "rgba(0,79,59,0.3)" : "#d0fae5" }]}>
                          <Text style={{ fontSize: 8, fontWeight: "900", letterSpacing: 0.8, color: selected ? "#ffffff" : isDark ? "#00d492" : "#007a55" }}>{option.badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: selected ? "rgba(255,255,255,0.8)" : tw.gray400 }}>{option.description}</Text>
                      {option.subInfo && !option.disabled ? (
                        <>
                          <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: selected ? "rgba(255,255,255,0.4)" : "#ffb86a" }} />
                          <Text style={{ fontSize: 10, fontWeight: "900", color: selected ? "#ffffff" : isDark ? tw.green500 : tw.green600 }}>{option.subInfo.toUpperCase()}</Text>
                        </>
                      ) : null}
                    </View>
                    {option.disabled ? <Text style={{ fontSize: 10, fontWeight: "900", color: "#fb2c36", marginTop: 4 }}>{option.disabledText.toUpperCase()}</Text> : null}
                  </View>
                </View>
                <View style={[styles.optionRadio, selected ? { backgroundColor: "#ffffff", borderColor: "#ffffff" } : { borderColor: isDark ? "#3f3f46" : tw.gray200 }]}>
                  {selected ? <Check size={14} color={colors.primary} strokeWidth={4} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        {walletShort ? (
          <View style={[styles.topUp, { backgroundColor: isDark ? "rgba(70,25,1,0.35)" : "#fffbeb" }]}>
            <Text style={{ flex: 1, fontSize: 12, color: isDark ? "#ffd230" : "#973c00" }}>
              Add {RUPEE}
              {(total - walletBalance).toFixed(2)} more to unlock Quick Wallet
            </Text>
            <Pressable
              onPress={() => {
                setShowPaymentSheet(false);
                router.push("/wallet");
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: colors.primary }}>+ Add money</Text>
            </Pressable>
          </View>
        ) : null}
      </BottomSheet>

      <Dialog visible={showGstModal} onClose={() => setShowGstModal(false)} style={{ padding: 0, maxWidth: 320, width: "90%", borderRadius: 12, overflow: "hidden", backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderColor: isDark ? "#27272a" : tw.gray100 }}>
        <View style={{ padding: 20 }}>
          <Text style={{ fontSize: 13, lineHeight: 20, marginBottom: 16, color: isDark ? tw.gray400 : tw.gray600 }}>
            {companyName} has no role to play in taxes levied by the govt.
          </Text>
          <View style={{ gap: 12 }}>
            {[
              ["GST on item total", gstOnItemTotal, true],
              ["GST on restaurant packaging charges", gstOnPackagingFee, gstOnPackagingFee > 0],
              ["GST on platform fee", gstOnPlatformFee, gstOnPlatformFee > 0],
            ]
              .filter((row) => row[2])
              .map(([label, value]) => (
                <View key={label} style={styles.billRow}>
                  <Text style={{ flex: 1, fontSize: 13, color: isDark ? tw.gray200 : tw.gray800 }}>{label}</Text>
                  <Text style={{ fontSize: 13, fontWeight: "500", color: isDark ? tw.gray100 : tw.gray900 }}>
                    {RUPEE}
                    {value.toFixed(2)}
                  </Text>
                </View>
              ))}
            <View style={[styles.billRow, { paddingTop: 12, marginTop: 4, borderTopWidth: 1, borderTopColor: isDark ? "#27272a" : tw.gray100 }]}>
              <Text style={{ fontSize: 14, fontWeight: "700", color: strong }}>Total</Text>
              <Text style={{ fontSize: 14, fontWeight: "700", color: strong }}>
                {RUPEE}
                {gstCharges.toFixed(2)}
              </Text>
            </View>
          </View>
        </View>
        <Pressable onPress={() => setShowGstModal(false)} style={[styles.okay, { borderTopColor: isDark ? "#27272a" : tw.gray100 }]}>
          <Text style={{ fontSize: 14, fontWeight: "600", color: colors.primary }}>OKAY</Text>
        </Pressable>
      </Dialog>
    </Screen>
  );
}

export default withProtected(TakeawayCheckoutScreen);

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, borderBottomWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 },
  backBtn: { height: 36, width: 36, borderRadius: 18, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 16, fontWeight: "600", lineHeight: 20 },
  pickupChip: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pickupChipText: { fontSize: 10, fontWeight: "700", letterSpacing: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, gap: 16 },
  card: { borderRadius: 16, borderWidth: 1, boxShadow: "0px 1px 3px rgba(0,0,0,0.1), 0px 1px 2px -1px rgba(0,0,0,0.1)" },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  bannerIcon: { height: 44, width: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  onlyChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  onlyText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.25 },
  itemsHead: { marginBottom: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sectionTitle: { fontSize: 14, fontWeight: "700" },
  addMore: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  addMoreText: { fontSize: 11, fontWeight: "600" },
  itemRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  itemImage: { height: 48, width: 48, borderRadius: 12, overflow: "hidden" },
  itemNameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  vegBox: { height: 14, width: 14, borderRadius: 3, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  vegDot: { height: 6, width: 6, borderRadius: 3 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2 },
  stepBtn: { height: 24, width: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepQty: { minWidth: 16, textAlign: "center", fontSize: 12, fontWeight: "700" },
  modeCard: { borderRadius: 16, borderWidth: 2, padding: 14 },
  modeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  modeTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  modeTitle: { fontSize: 14, fontWeight: "700" },
  radio: { height: 20, width: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  modeBody: { marginTop: 6, fontSize: 12, lineHeight: 18 },
  slot: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 6 },
  note: { marginTop: 14, flexDirection: "row", alignItems: "flex-start", gap: 8, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  billHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  billHeadLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  toPay: { fontSize: 16, fontWeight: "700" },
  billBody: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderStyle: "dashed", gap: 12 },
  errorBox: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 },
  billRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  billLabel: { fontSize: 14 },
  dashed: { textDecorationLine: "underline", textDecorationStyle: "dashed" },
  billValue: { fontSize: 14, fontWeight: "500" },
  toppingsList: { marginLeft: 4, borderLeftWidth: 2, paddingLeft: 8, gap: 2 },
  billTotal: { paddingTop: 12, borderTopWidth: 1, borderStyle: "dashed" },
  secure: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  bar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 8,
    flexDirection: "row",
    alignItems: "stretch",
    gap: 8,
    boxShadow: "0px -8px 24px rgba(0,0,0,0.08)",
  },
  // Compact bar: the pay chip takes less width so "Place Order" always fits on small phones.
  payWith: { flex: 0.85, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 12, borderWidth: 1 },
  payLeft: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 },
  payIcon: { height: 28, width: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  payingWith: { fontSize: 9, fontWeight: "700", letterSpacing: 0.4, opacity: 0.8 },
  change: { flexShrink: 0, borderRadius: 6, paddingHorizontal: 4, paddingVertical: 3 },
  place: { flex: 1.15, minWidth: 0, minHeight: 44, borderRadius: 12, paddingHorizontal: 10, flexDirection: "row", alignItems: "center" },
  totalBox: { flexShrink: 0, borderRightWidth: 1, borderColor: "rgba(255,255,255,0.25)", paddingRight: 8, justifyContent: "center" },
  totalAmount: { fontSize: 12, fontWeight: "700", color: "#ffffff" },
  totalLabel: { fontSize: 8, fontWeight: "700", letterSpacing: 0.5, color: "rgba(255,255,255,0.8)", marginTop: -2 },
  placeCenter: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2, paddingLeft: 6 },
  placeText: { flexShrink: 1, fontSize: 13, fontWeight: "700", color: "#ffffff" },
  sheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
  sheetClose: { height: 32, width: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  option: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, borderRadius: 16, borderWidth: 2 },
  optionLeft: { flexDirection: "row", alignItems: "center", gap: 16, flex: 1, minWidth: 0 },
  optionIcon: { height: 44, width: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  badge: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  optionRadio: { height: 24, width: 24, borderRadius: 12, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  topUp: { marginTop: 8, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  okay: { paddingVertical: 12, alignItems: "center", borderTopWidth: 1 },
  emptyHeader: { paddingHorizontal: 16, paddingTop: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  emptyBack: { height: 40, width: 40, borderRadius: 20, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  emptyBody: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 24, paddingVertical: 40 },
  emptyTitle: { marginTop: 12, fontSize: 20, fontWeight: "700", textAlign: "center" },
  emptyText: { marginTop: 8, maxWidth: 320, fontSize: 14, textAlign: "center" },
  browseBtn: { marginTop: 24, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, paddingHorizontal: 28, paddingVertical: 12 },
  browseText: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
});
