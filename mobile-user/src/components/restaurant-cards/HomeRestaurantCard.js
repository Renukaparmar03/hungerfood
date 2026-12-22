// Port of components/user/home/HomeRestaurantCard.jsx: Home's restaurant card (offer
// headline, name, rating/meta, open/offline pill, closing countdown, "Items at ₹x",
// bookmark) with a horizontal row of preview dishes, or the image carousel when the
// restaurant has none. Banned, closed or out-of-service restaurants render grey.
import { router, usePathname } from "expo-router";
import { Bookmark, Minus, Plus, Star, Timer } from "lucide-react-native";
import { memo, useEffect, useMemo, useState } from "react";
import { Animated, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { getOutletTimingsByRestaurantId } from "../../api/restaurants";
import { useAuth } from "../../context/AuthContext";
import { useCart } from "../../context/CartContext";
import { buildToppingsKey, getToppingsTotal, normalizeFoodToppings, toOrderToppings } from "../../lib/foodToppings";
import { buildCartLineId, getAdminPercentOff, normalizeFoodVariants } from "../../screens/restaurant/lib";
import { fs, s as sz } from "../../theme/scale";
import { useTheme } from "../../theme/ThemeContext";
import AdminOffBadge from "../shell/AdminOffBadge";
import ItemOptionsSheet, { itemNeedsOptions } from "../shell/ItemOptionsSheet";
import AppImage from "../ui/AppImage";
import Text from "../ui/Text";
import { toast } from "../ui/Toast";
import RestaurantImageCarousel, {
  FOOD_IMAGES,
  RestaurantCarouselStateProvider,
  resolveItemOffer,
} from "./RestaurantImageCarousel";
import { getRestaurantAvailabilityStatus } from "./restaurantAvailability";

export function resolveRestaurantSlug(restaurant, index = 0) {
  const nameStr = typeof restaurant?.name === "string" ? restaurant.name.trim() : "";
  const fallback =
    nameStr ||
    (typeof restaurant?.restaurantName === "string" ? restaurant.restaurantName.trim() : "") ||
    String(restaurant?.slug || restaurant?.id || restaurant?._id || `restaurant-${index}`);
  return typeof restaurant?.slug === "string" && restaurant.slug.trim()
    ? restaurant.slug.trim()
    : fallback.toLowerCase().replace(/\s+/g, "-");
}

function resolveHeadlineOffer(restaurant) {
  if (typeof restaurant?.offer === "string" && restaurant.offer.trim()) return restaurant.offer.trim();
  const offers = Array.isArray(restaurant?.offers) ? restaurant.offers : [];
  const best = offers.reduce((acc, o) => (!acc || Number(o.discountValue) > Number(acc.discountValue) ? o : acc), null);
  if (best) {
    const value = Number(best.discountValue) || 0;
    const isFlat = String(best.discountType || "").toUpperCase() === "FLAT";
    if (best.title) return best.title;
    if (value > 0) return isFlat ? `Flat ₹${value} off` : `${value}% off`;
  }
  if (Number(restaurant?.discount) > 0) return `${restaurant.discount}% off`;
  return null;
}

function buildPreviewItems(restaurant) {
  const source =
    Array.isArray(restaurant?.previewItems) && restaurant.previewItems.length > 0
      ? restaurant.previewItems
      : Array.isArray(restaurant?.recommendedItems)
        ? restaurant.recommendedItems
        : [];
  return source
    .filter((item) => item?.name)
    .map((item, idx) => {
      const price = Number(item.price) || 0;
      const offer = resolveItemOffer(restaurant, { ...item, id: item.id || item._id, price });
      const finalPrice = offer ? offer.discountedPrice : price;
      const otherPrice = Number(item.priceOnOtherPlatforms) || 0;
      const itemId = item.id || item._id;
      const variants = normalizeFoodVariants(item.variants).map((variant) => {
        const variantOffer = resolveItemOffer(restaurant, { ...item, id: itemId, price: variant.price });
        return {
          id: variant.id,
          name: variant.name,
          price: variant.price,
          adminPrice: variant.adminPrice || null,
          finalPrice: variantOffer ? variantOffer.discountedPrice : variant.price,
          adminOffPercent: getAdminPercentOff(variant.adminPrice, variantOffer ? variantOffer.discountedPrice : variant.price),
        };
      });
      const lowerPercent =
        otherPrice > finalPrice && finalPrice > 0 ? Math.round(((otherPrice - finalPrice) / otherPrice) * 100) : 0;
      const raw = item.image || item.imageUrl;
      const toppings = normalizeFoodToppings(item.toppings);
      const previewItem = {
        id: item.id || item._id,
        name: item.name,
        image: typeof raw === "string" && raw.trim() ? raw.trim() : FOOD_IMAGES[idx % FOOD_IMAGES.length],
        foodType: item.foodType,
        isRecommended: item.isRecommended === true,
        hasVariants: item.hasVariants === true || variants.length > 0,
        variants,
        hasToppings: item.hasToppings === true && toppings.length > 0,
        toppings,
        priceOnOtherPlatforms: otherPrice || null,
        price,
        finalPrice,
        adminPrice: Number(item.adminPrice) > 0 ? Number(item.adminPrice) : null,
        adminOffPercent: getAdminPercentOff(item.adminPrice, finalPrice),
        hasDiscount: Boolean(offer),
        lowerPercent,
      };
      // Dishes with sizes/toppings cannot be added blind: "+" opens the options sheet.
      return { ...previewItem, needsOptions: itemNeedsOptions(previewItem) };
    });
}

// hooks/user/useDeferredOutletTimings.js: the web fetched timings when the card neared the
// viewport; FlatList only mounts cards near the viewport, so fetching on mount is equivalent.
const outletTimingsCache = new Map();
function useDeferredOutletTimings(restaurantId, initialTimings) {
  const id = restaurantId ? String(restaurantId) : "";
  const [fetched, setFetched] = useState(() => (id && outletTimingsCache.has(id) ? outletTimingsCache.get(id) : null));
  useEffect(() => {
    if (initialTimings != null) {
      if (id) outletTimingsCache.set(id, initialTimings);
      return undefined;
    }
    if (!id || outletTimingsCache.has(id)) return undefined;
    let cancelled = false;
    getOutletTimingsByRestaurantId(id)
      .then((res) => {
        const timings = res?.data?.outletTimings || null;
        outletTimingsCache.set(id, timings);
        if (!cancelled && timings) setFetched(timings);
      })
      .catch(() => outletTimingsCache.set(id, null));
    return () => {
      cancelled = true;
    };
  }, [id, initialTimings]);
  return initialTimings ?? fetched;
}

function PreviewItemCard({ item, quantity = 0, onSelect, onAdd, onChangeQuantity, isDark, primary }) {
  const isVeg = item.foodType === "Veg";
  return (
    <Pressable onPress={() => onSelect(item)} style={styles.preview}>
      <View style={[styles.previewImageWrap, { backgroundColor: isDark ? "#27272a" : "#f3f4f6" }]}>
        <AppImage src={item.image} width={PREVIEW_W} style={StyleSheet.absoluteFill} fallbackSrc={FOOD_IMAGES[0]} />
        {item.isRecommended ? (
          <View style={styles.popular}>
            <Text style={styles.popularText}>Popular</Text>
          </View>
        ) : null}
        {quantity > 0 && !item.needsOptions && !item.hasVariants ? (
          <View style={[styles.stepper, { borderColor: primary }]}>
            <Pressable
              onPress={() => onChangeQuantity(item, quantity - 1)}
              accessibilityLabel={`Remove one ${item.name}`}
              hitSlop={4}
              style={styles.stepBtn}
            >
              <Minus size={14} color={primary} strokeWidth={2.5} />
            </Pressable>
            <Text style={[styles.stepQty, { color: primary }]}>{quantity}</Text>
            <Pressable
              onPress={() => onChangeQuantity(item, quantity + 1)}
              accessibilityLabel={`Add one more ${item.name}`}
              hitSlop={4}
              style={styles.stepBtn}
            >
              <Plus size={14} color={primary} strokeWidth={2.5} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={() => onAdd(item)}
            accessibilityLabel={`Add ${item.name} to cart`}
            hitSlop={6}
            style={[styles.plus, { borderColor: `${primary}99` }]}
          >
            <Plus size={16} color={primary} strokeWidth={2.5} />
            {quantity > 0 ? (
              <View style={[styles.qtyBadge, { backgroundColor: primary }]}>
                <Text style={styles.qtyBadgeText}>{quantity}</Text>
              </View>
            ) : null}
          </Pressable>
        )}
      </View>
      <View style={styles.previewNameRow}>
        {item.foodType ? (
          <View style={[styles.vegBox, { borderColor: isVeg ? "#00a63e" : "#dc2626" }]}>
            <View style={[styles.vegDot, { backgroundColor: isVeg ? "#00a63e" : "#dc2626" }]} />
          </View>
        ) : null}
        <Text numberOfLines={2} style={[styles.previewName, { color: isDark ? "#f3f4f6" : "#101828" }]}>
          {item.name}
        </Text>
      </View>
      <View style={styles.priceRow}>
        {item.hasDiscount ? (
          <>
            <Text style={styles.strike}>₹{Math.round(item.adminOffPercent > 0 ? item.adminPrice : item.price)}</Text>
            <View style={[styles.finalPill, { backgroundColor: `${primary}1A` }]}>
              <Text style={[styles.finalPrice, { color: primary }]}>₹{Math.round(item.finalPrice)}</Text>
            </View>
          </>
        ) : (
          <>
            {item.adminOffPercent > 0 ? <Text style={styles.strike}>₹{Math.round(item.adminPrice)}</Text> : null}
            <Text style={[styles.plainPrice, { color: isDark ? "#d1d5dc" : "#364153" }]}>₹{Math.round(item.price)}</Text>
          </>
        )}
      </View>
      <AdminOffBadge percent={item.adminOffPercent} style={styles.adminBadge} />
      {item.lowerPercent > 0 ? (
        <Text style={[styles.lower, { color: primary }]}>Our app: {item.lowerPercent}% lower</Text>
      ) : null}
    </Pressable>
  );
}

/**
 * restaurant: list API restaurant. index: position (slug fallback, entrance delay, image priority).
 * isOutOfService: grey out (zone out of service). isFavorite(slug) → bool.
 * onToggleFavorite(restaurant, slug, favorite): bookmark tap (web passed the click event first).
 * animateEntrance: fade-in-up on mount.
 */
function HomeRestaurantCard({ restaurant, index = 0, isOutOfService = false, isFavorite, onToggleFavorite, animateEntrance = false }) {
  const { colors, isDark } = useTheme();
  const { isAuthenticated } = useAuth();
  const pathname = usePathname();
  const { addToCart, updateQuantity, getCartItem, cart } = useCart();
  const [optionsItem, setOptionsItem] = useState(null);
  const isBanned = Boolean(
    restaurant?.isBanned === true ||
      restaurant?.status === "banned" ||
      (restaurant?.status === "rejected" && /disabled by admin|banned/i.test(restaurant?.rejectionReason || "")),
  );
  const outletTimings = useDeferredOutletTimings(restaurant?.mongoId, restaurant?.outletTimings ?? null);
  const raw = getRestaurantAvailabilityStatus({ ...restaurant, outletTimings: outletTimings ?? restaurant?.outletTimings }, new Date());
  const availability = isBanned ? { ...raw, isOpen: false, closingCountdownLabel: null } : raw;

  const slug = resolveRestaurantSlug(restaurant, index);
  const favorite = !isBanned && typeof isFavorite === "function" ? isFavorite(slug) : false;
  const previewItems = useMemo(() => buildPreviewItems(restaurant), [restaurant]);
  const headlineOffer = useMemo(() => resolveHeadlineOffer(restaurant), [restaurant]);
  const priced = previewItems.map((i) => i.finalPrice).filter((p) => p > 0);
  const minItemPrice = priced.length > 0 ? Math.round(Math.min(...priced)) : null;
  const cuisineText =
    (Array.isArray(restaurant?.cuisines) && restaurant.cuisines.length > 0
      ? restaurant.cuisines.slice(0, 2).join(", ")
      : restaurant?.cuisine) || "";
  const metaParts = [restaurant?.deliveryTime, restaurant?.distance, cuisineText].filter(Boolean);

  const [entrance] = useState(() => new Animated.Value(animateEntrance ? 0 : 1));
  useEffect(() => {
    if (!animateEntrance) return;
    Animated.timing(entrance, { toValue: 1, duration: 500, delay: Math.min(index, 9) * 50, useNativeDriver: true }).start();
  }, [animateEntrance, entrance, index]);

  const openRestaurant = (itemId) => {
    if (isBanned) return;
    router.push({ pathname: "/restaurants/[slug]", params: itemId ? { slug, highlightItemId: String(itemId) } : { slug } });
  };

  const grey = isBanned || isOutOfService || !availability.isOpen;

  // Same cart line ids as the restaurant page (item id + variant id, or "base"), so quantities stay in sync there.
  const lineIdOf = (item, variant = null) => buildCartLineId(item.id, variant?.id || "");
  const lineQuantity = (item, variant = null) => getCartItem(lineIdOf(item, variant))?.quantity || 0;
  // On the card a dish with options shows its total across every variant/topping line in the cart.
  const quantityOf = (item) => {
    if (!item.needsOptions && !(item.variants?.length > 0)) return lineQuantity(item);
    const prefix = `${item.id}::`;
    return (Array.isArray(cart) ? cart : []).reduce(
      (total, line) => (String(line?.id || "").startsWith(prefix) ? total + (Number(line.quantity) || 0) : total),
      0,
    );
  };

  const canOrder = () => {
    if (!isAuthenticated) {
      toast.error("Please login to add items to cart");
      router.push({ pathname: "/login", params: { from: pathname } });
      return false;
    }
    if (isBanned || isOutOfService || !availability.isOpen) {
      toast.error(isOutOfService ? "This restaurant does not deliver to your location." : "Restaurant is currently offline. Please try again later.");
      return false;
    }
    return true;
  };

  const addLine = (item, variant = null, toppings = []) => {
    if (!canOrder()) return false;
    const lineItemId = buildCartLineId(item.id, variant?.id || "", buildToppingsKey(toppings));
    const basePrice = variant ? variant.finalPrice : item.finalPrice;
    // Toppings are charged at face value: offers apply to the dish only.
    const toppingsTotal = getToppingsTotal(toppings);
    const finalPrice = basePrice + toppingsTotal;
    const result = addToCart({
      id: lineItemId,
      lineItemId,
      itemId: item.id,
      name: item.name,
      price: finalPrice,
      originalPrice: variant ? variant.price : item.price,
      adminPrice: (variant ? variant.adminPrice : item.adminPrice) || null,
      variantId: variant?.id || "",
      variantName: variant?.name || "",
      variantPrice: finalPrice,
      toppings: toOrderToppings(toppings),
      toppingsTotal,
      basePrice,
      image: item.image,
      restaurant: restaurant.name,
      restaurantId: restaurant.mongoId || restaurant.restaurantId || restaurant._id || restaurant.id,
      isVeg: item.foodType === "Veg",
      foodType: item.foodType,
      priceOnOtherPlatforms: item.priceOnOtherPlatforms,
    });
    if (result?.ok === false) {
      toast.error(result.error || "Could not add this item.");
      return false;
    }
    toast.success(`Added ${item.name}${variant ? ` (${variant.name})` : ""} to cart`);
    return true;
  };

  const confirmOptions = (variant, toppings) => {
    const item = optionsItem;
    if (!item) return;
    // Keep the sheet open if adding failed (e.g. the cart has another restaurant).
    if (addLine(item, variant, toppings)) setOptionsItem(null);
  };

  const changeLine = (item, variant, quantity) => {
    if (quantity > lineQuantity(item, variant) && !canOrder()) return;
    updateQuantity(lineIdOf(item, variant), quantity);
  };

  const handleAddItem = (item) => {
    if (item.needsOptions) {
      // Ask which size / option / toppings before anything goes into the cart.
      if (canOrder()) setOptionsItem(item);
      return;
    }
    // Older API response without variant details: choose on the restaurant page.
    if (item.hasVariants) {
      openRestaurant(item.id);
      return;
    }
    addLine(item);
  };

  return (
    <Animated.View
      style={{
        opacity: entrance,
        transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [20, 0] }) }],
      }}
    >
      <RestaurantCarouselStateProvider>
        <Pressable
          onPress={() => openRestaurant()}
          disabled={isBanned}
          style={[
            styles.card,
            {
              backgroundColor: isDark ? "#1a1a1a" : "#ffffff",
              borderColor: isDark ? "#1e2939" : "rgba(229,231,235,0.8)",
            },
            grey && styles.grey,
          ]}
        >
          <View style={styles.info}>
            <View style={styles.infoText}>
              {headlineOffer ? (
                <Text numberOfLines={1} style={[styles.headline, { color: colors.primary }]}>
                  {headlineOffer.toUpperCase()}
                </Text>
              ) : null}
              <Text numberOfLines={1} style={[styles.name, { color: isDark ? "#ffffff" : "#030712" }]}>
                {restaurant.name}
              </Text>
              <View style={styles.metaRow}>
                <View style={styles.star}>
                  <Star size={10} color="#ffffff" fill="#ffffff" strokeWidth={0} />
                </View>
                <Text style={[styles.rating, { color: isDark ? "#f3f4f6" : "#1e2939" }]}>
                  {Number(restaurant.rating) > 0 ? Number(restaurant.rating).toFixed(1) : "New"}
                </Text>
                {metaParts.length > 0 ? (
                  <Text numberOfLines={1} style={[styles.meta, { color: isDark ? "#d1d5dc" : "#4a5565" }]}>
                    • {metaParts.join(" • ")}
                  </Text>
                ) : null}
              </View>
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusPill,
                    availability.isOpen
                      ? { backgroundColor: "#f0fdf4", borderColor: "#b9f8cf" }
                      : { backgroundColor: "#f3f4f6", borderColor: "#e5e7eb" },
                  ]}
                >
                  <Text style={[styles.statusText, { color: availability.isOpen ? "#008236" : "#6a7282" }]}>
                    {availability.isOpen ? "OPEN NOW" : "OFFLINE"}
                  </Text>
                </View>
                {availability.isOpen && availability.closingCountdownLabel && availability.openingTime && availability.closingTime ? (
                  <View style={styles.countdown}>
                    <Timer size={12} color={colors.primary} strokeWidth={3} />
                    <Text style={[styles.countdownText, { color: colors.primary }]}>{availability.closingCountdownLabel}</Text>
                  </View>
                ) : null}
                {minItemPrice > 0 ? (
                  <Text style={[styles.itemsAt, { color: isDark ? "#d1d5dc" : "#4a5565" }]}>• Items at ₹{minItemPrice}</Text>
                ) : null}
              </View>
            </View>

            {!isBanned ? (
              <Pressable
                onPress={() => onToggleFavorite?.(restaurant, slug, favorite)}
                accessibilityLabel={favorite ? "Remove from favorites" : "Add to favorites"}
                style={[
                  styles.bookmark,
                  favorite
                    ? { backgroundColor: "#fb2c36", borderColor: "#fb2c36" }
                    : { backgroundColor: isDark ? "#18181b" : "#ffffff", borderColor: isDark ? "#3f3f46" : "#e5e7eb" },
                ]}
              >
                <Bookmark
                  size={15}
                  color={favorite ? "#ffffff" : isDark ? "#f3f4f6" : "#1e2939"}
                  fill={favorite ? "#ffffff" : "none"}
                />
              </Pressable>
            ) : null}
          </View>

          {previewItems.length > 0 ? (
            <ScrollView
              horizontal
              nestedScrollEnabled
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.previewRow}
            >
              {previewItems.map((item) => (
                <PreviewItemCard
                  key={item.id || item.name}
                  item={item}
                  isDark={isDark}
                  primary={colors.primary}
                  quantity={quantityOf(item)}
                  onSelect={(selected) => openRestaurant(selected.id)}
                  onAdd={handleAddItem}
                  onChangeQuantity={(selected, quantity) => changeLine(selected, null, quantity)}
                />
              ))}
            </ScrollView>
          ) : (
            <View style={styles.carouselWrap}>
              <RestaurantImageCarousel
                restaurant={restaurant}
                priority={index < 3}
                autoPlay={!isBanned && availability.isOpen}
                height={sz(132)}
                radiusStyle={styles.carouselRadius}
                onSlideClick={(slide) => {
                  if (slide?.id && slide?.isRecommended) openRestaurant(slide.id);
                  else openRestaurant();
                }}
              />
            </View>
          )}
        </Pressable>
      </RestaurantCarouselStateProvider>
      <ItemOptionsSheet
        item={optionsItem}
        restaurantName={restaurant?.name}
        onConfirm={confirmOptions}
        onClose={() => setOptionsItem(null)}
      />
    </Animated.View>
  );
}

export default memo(HomeRestaurantCard);

// Compact card: smaller name/meta, 112dp preview dishes and tighter padding, scaled to the screen.
const PREVIEW_W = sz(112);

const styles = StyleSheet.create({
  card: { borderRadius: 18, borderWidth: 1, overflow: "hidden", boxShadow: "0px 1px 2px rgba(0,0,0,0.05)" },
  grey: { filter: [{ grayscale: 1 }], opacity: 0.75 },
  info: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, paddingHorizontal: 12, paddingTop: 12 },
  infoText: { flex: 1, minWidth: 0 },
  headline: { marginBottom: 1, fontSize: fs(11), fontWeight: "800", letterSpacing: 0.3 },
  name: { fontSize: fs(16), fontWeight: "700", lineHeight: fs(21), letterSpacing: -0.3 },
  metaRow: { marginTop: 3, flexDirection: "row", alignItems: "center", gap: 5, minWidth: 0 },
  star: { width: 15, height: 15, borderRadius: 8, backgroundColor: "#008236", alignItems: "center", justifyContent: "center" },
  rating: { fontSize: fs(12), fontWeight: "600" },
  meta: { fontSize: fs(12), flexShrink: 1 },
  statusRow: { marginTop: 4, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  statusPill: { borderRadius: 9999, paddingHorizontal: 8, paddingVertical: 1, borderWidth: 1 },
  statusText: { fontSize: fs(9), fontWeight: "900", letterSpacing: 0.8 },
  countdown: { flexDirection: "row", alignItems: "center", gap: 3 },
  countdownText: { fontSize: fs(10), fontWeight: "700" },
  itemsAt: { fontSize: fs(11), fontWeight: "500" },
  bookmark: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  previewRow: { gap: 10, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 },
  preview: { width: PREVIEW_W },
  previewImageWrap: { height: sz(92), width: "100%", borderRadius: 12, overflow: "hidden" },
  popular: {
    position: "absolute",
    left: 6,
    top: 6,
    borderRadius: 6,
    backgroundColor: "#ffffff",
    paddingHorizontal: 6,
    paddingVertical: 1,
    boxShadow: "0px 1px 2px rgba(0,0,0,0.05)",
  },
  popularText: { fontSize: fs(9), fontWeight: "700", color: "#008236" },
  plus: {
    position: "absolute",
    right: 6,
    bottom: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    backgroundColor: "#ffffff",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0px 4px 6px -1px rgba(0,0,0,0.1), 0px 2px 4px -2px rgba(0,0,0,0.1)",
  },
  qtyBadge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyBadgeText: { fontSize: 10, fontWeight: "700", color: "#ffffff" },
  stepper: {
    position: "absolute",
    right: 6,
    bottom: 6,
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingHorizontal: 2,
    backgroundColor: "#ffffff",
    boxShadow: "0px 4px 6px -1px rgba(0,0,0,0.1), 0px 2px 4px -2px rgba(0,0,0,0.1)",
  },
  stepBtn: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepQty: { minWidth: 12, textAlign: "center", fontSize: 12, fontWeight: "700" },
  previewNameRow: { marginTop: 6, flexDirection: "row", alignItems: "flex-start", gap: 4 },
  vegBox: { marginTop: 2, width: 12, height: 12, borderRadius: 3, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  vegDot: { width: 5, height: 5, borderRadius: 3 },
  previewName: { flex: 1, fontSize: fs(12), fontWeight: "500", lineHeight: fs(16) },
  priceRow: { marginTop: 3, flexDirection: "row", alignItems: "center", gap: 4 },
  strike: { fontSize: fs(11), color: "#99a1af", textDecorationLine: "line-through" },
  adminBadge: { marginTop: 3 },
  finalPill: { borderRadius: 9999, paddingHorizontal: 6, paddingVertical: 1 },
  finalPrice: { fontSize: fs(12), fontWeight: "700" },
  plainPrice: { fontSize: fs(12), fontWeight: "500" },
  lower: { marginTop: 3, fontSize: fs(10), fontWeight: "600" },
  carouselWrap: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12 },
  carouselRadius: { borderRadius: 12 },
});
