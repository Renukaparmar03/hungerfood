// Port of pages/user/takeaway/TakeawayMenu.jsx: a restaurant's Take Away menu (hero, summary card,
// filters, category tabs, 2-column dish grid, dish detail + options sheets, own cart bar).
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowLeft,
  ArrowUpDown,
  BadgePercent,
  Bookmark,
  ChevronDown,
  Clock,
  Flame,
  Leaf,
  MapPin,
  Minus,
  Plus,
  Search,
  Share2,
  ShoppingBag,
  Star,
  Utensils,
  UtensilsCrossed,
  X,
  Zap,
} from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import { getMenuByRestaurantId, getTakeawayRestaurants } from "../../api";
import { FOOD_IMAGES } from "../../components/restaurant-cards/RestaurantImageCarousel";
import AdminOffBadge from "../../components/shell/AdminOffBadge";
import ItemOptionsSheet, { itemNeedsOptions } from "../../components/shell/ItemOptionsSheet";
import TakeawayCartBar from "../../components/takeaway/TakeawayCartBar";
import TakeawayUnavailableState from "../../components/takeaway/TakeawayUnavailableState";
import { AppImage, BottomSheet, Screen, Text, toast, useScopedFont } from "../../components/ui";
import { Skeleton } from "../../components/ui/primitives";
import { WEB_ORIGIN } from "../../config";
import { useProfile } from "../../context/ProfileContext";
import { buildToppingsKey, getToppingsTotal, toOrderToppings } from "../../lib/foodToppings";
import { takeawayCartActions, useTakeawayCart } from "../../lib/takeawayCart";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import {
  buildCartLineId,
  extractImages,
  getAdminPercentOff,
  getFoodDisplayPrice,
  getFoodVariants,
  normalizeImageUrl,
} from "../restaurant/lib";
import { usePullToRefresh } from "../../components/ui/RefreshScope";

const toArray = (v) => (Array.isArray(v) ? v : []);
const extractUrl = (entry) => (typeof entry === "string" ? entry : entry?.url || "");

function getCoverImage(r) {
  for (const c of toArray(r?.coverImages)) {
    const url = extractUrl(c);
    if (url) return url;
  }
  return extractUrl(r?.profileImage) || FOOD_IMAGES[0];
}

function getOfferLabel(offer) {
  if (typeof offer === "string" && offer.trim()) return offer.trim();
  if (offer && typeof offer === "object") {
    if (typeof offer.title === "string" && offer.title.trim()) return offer.title.trim();
    const val = Number(offer.discountValue) || 0;
    if (val > 0) return String(offer.discountType || "").toUpperCase() === "FLAT" ? `Flat ₹${val} OFF` : `${val}% OFF`;
  }
  return "";
}

const getSlug = (r) =>
  r?.slug ||
  String(r?.restaurantName || r?._id || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");

const isFeaturedItem = (item) =>
  Boolean(item?.isRecommended || item?.recommended || item?.isPopular || item?.popular || item?.isBestseller || item?.bestseller);

function normalizeItem(item = {}) {
  const foodType = String(item.foodType || "").toLowerCase();
  const image =
    extractImages([item.image, item.imageUrl, item.photo, item.images, item.image?.url])[0] || normalizeImageUrl(item.image || "");
  const price = getFoodDisplayPrice(item);
  const adminPrice = Number(item.adminPrice) > 0 ? Number(item.adminPrice) : null;
  return {
    ...item,
    id: String(item.id || item._id),
    name: item.name || "Unnamed item",
    isVeg: foodType === "veg" || item.isVeg === true,
    isSpicy: item.isSpicy === true,
    isRecommended: isFeaturedItem(item),
    price,
    adminPrice,
    adminOffPercent: getAdminPercentOff(adminPrice, price),
    variants: getFoodVariants(item),
    image,
    isAvailable: item.isAvailable !== false,
    description: typeof item.description === "string" ? item.description : "",
  };
}

function flattenMenu(rawSections) {
  return toArray(rawSections)
    .map((section, i) => {
      const direct = toArray(section.items);
      const nested = toArray(section.subsections).flatMap((s) => toArray(s.items));
      return {
        id: String(section.id || section._id || `s${i}`),
        name: section.name || section.title || "Menu",
        items: [...direct, ...nested].map(normalizeItem).filter((it) => it.isAvailable),
      };
    })
    .filter((s) => s.items.length > 0);
}

function VegDot({ isVeg, small = false }) {
  const color = isVeg ? tw.green600 : tw.red600;
  const box = small ? 14 : 16;
  return (
    <View style={[styles.vegBox, { width: box, height: box, borderWidth: small ? 1 : 2, borderColor: color }]}>
      <View style={[styles.vegDot, { backgroundColor: color }]} />
    </View>
  );
}

function DishDetailSheet({ item, restaurantName, isOpen: shopOpen, onClose, onConfirmDirect, onOpenOptions }) {
  const { colors, isDark } = useTheme();
  const [shown, setShown] = useState(item);
  const [qty, setQty] = useState(1);
  if (item && item !== shown) {
    setShown(item);
    setQty(1);
  }
  const current = shown;
  const hasOptions = current ? itemNeedsOptions(current) : false;
  const tint = `${colors.primary}0D`;

  return (
    <BottomSheet visible={Boolean(item)} onClose={onClose} maxHeight="88%" style={{ backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: "hidden" }}>
      {current ? (
        <>
          <View style={[styles.detailImage, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
            <AppImage src={current.image || FOOD_IMAGES[0]} width={400} style={StyleSheet.absoluteFill} fallbackSrc={FOOD_IMAGES[0]} />
            <Pressable onPress={onClose} accessibilityLabel="Close" style={styles.detailClose}>
              <X size={20} color="#ffffff" />
            </Pressable>
            <View style={styles.detailBadges}>
              <VegDot isVeg={current.isVeg} />
              {current.isRecommended ? (
                <View style={[styles.badge, { backgroundColor: "#ffb900" }]}>
                  <Text style={[styles.badgeText, { color: "#3c0f3d" }]}>Bestseller</Text>
                </View>
              ) : null}
              {current.isSpicy ? (
                <View style={[styles.badge, { backgroundColor: "#e7000b" }]}>
                  <Flame size={10} color="#ffffff" fill="#ffffff" />
                  <Text style={[styles.badgeText, { color: "#ffffff" }]}>Spicy</Text>
                </View>
              ) : null}
            </View>
          </View>

          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 16, gap: 8 }}>
            <View style={styles.detailHead}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.detailName, { color: isDark ? "#ffffff" : tw.gray900 }]}>{current.name}</Text>
                {restaurantName ? <Text style={[styles.detailRest, { color: isDark ? tw.gray400 : tw.gray500 }]}>{restaurantName}</Text> : null}
              </View>
              <View style={{ alignItems: "flex-end" }}>
                {current.adminOffPercent > 0 ? <Text style={styles.strikeSm}>₹{Math.round(current.adminPrice)}</Text> : null}
                <Text style={[styles.detailPrice, { color: isDark ? "#ffffff" : tw.gray900 }]}>
                  {current.variants.length > 0 ? "From " : ""}₹{Math.round(current.price)}
                </Text>
              </View>
            </View>
            <AdminOffBadge percent={current.adminOffPercent} />
            {current.description ? (
              <Text style={{ fontSize: 14, lineHeight: 22, paddingTop: 4, color: isDark ? tw.gray300 : tw.gray600 }}>{current.description}</Text>
            ) : (
              <Text style={{ fontSize: 12, paddingTop: 4, color: isDark ? tw.gray500 : tw.gray400 }}>Prepared fresh for self pickup.</Text>
            )}
            {hasOptions ? (
              <Text style={{ paddingTop: 4, fontSize: 12, fontWeight: "600", color: colors.primary }}>
                Customisable — choose size/options or toppings next
              </Text>
            ) : null}
          </ScrollView>

          <View style={[styles.detailFooter, { borderTopColor: isDark ? "#27272a" : tw.gray100 }]}>
            {!hasOptions ? (
              <View style={[styles.qtyPill, { borderColor: colors.primary, backgroundColor: tint }]}>
                <Pressable accessibilityLabel="Decrease quantity" hitSlop={6} onPress={() => setQty((q) => Math.max(1, q - 1))} style={styles.qtyBtn}>
                  <Minus size={16} color={colors.primary} />
                </Pressable>
                <Text style={[styles.qtyText, { color: colors.primary }]}>{qty}</Text>
                <Pressable accessibilityLabel="Increase quantity" hitSlop={6} onPress={() => setQty((q) => q + 1)} style={styles.qtyBtn}>
                  <Plus size={16} color={colors.primary} />
                </Pressable>
              </View>
            ) : null}
            <Pressable
              disabled={!shopOpen}
              onPress={() => {
                if (!shopOpen) return;
                if (hasOptions) {
                  const target = current;
                  onClose();
                  onOpenOptions(target);
                } else {
                  onConfirmDirect(current, qty);
                  onClose();
                }
              }}
              style={({ pressed }) => [
                styles.detailCta,
                { backgroundColor: shopOpen ? colors.primary : tw.gray300, transform: [{ scale: pressed && shopOpen ? 0.98 : 1 }] },
              ]}
            >
              <Text style={[styles.detailCtaText, { color: shopOpen ? "#ffffff" : tw.gray600 }]}>
                {!shopOpen ? "Currently closed" : hasOptions ? "Choose options" : "Add to cart"}
              </Text>
              <Text style={[styles.detailCtaText, { color: shopOpen ? "#ffffff" : tw.gray600 }]}>
                ₹{Math.round(current.price * (hasOptions ? 1 : qty))}
              </Text>
            </Pressable>
          </View>
        </>
      ) : null}
    </BottomSheet>
  );
}

function FilterPill({ active, activeStyle, onPress, children }) {
  const { isDark } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.filterPill,
        active ? activeStyle : { borderColor: isDark ? "#3f3f46" : tw.gray200, backgroundColor: isDark ? "#1a1a1a" : "#ffffff" },
      ]}
    >
      {children}
    </Pressable>
  );
}

export default function TakeawayMenuScreen() {
  const pullToRefresh = usePullToRefresh();
  const { restaurantId } = useLocalSearchParams();
  const { colors, isDark } = useTheme();
  const inputFont = useScopedFont("400");
  const { width } = useWindowDimensions();
  const cart = useTakeawayCart();
  const { isFavorite, addFavorite, removeFavorite } = useProfile();
  const scrollRef = useRef(null);
  const sectionY = useRef({});
  const contentTop = useRef(0);

  const [restaurant, setRestaurant] = useState(null);
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [searchQuery, setSearchQuery] = useState("");
  const [dietFilter, setDietFilter] = useState("all");
  const [onlyRecommended, setOnlyRecommended] = useState(false);
  const [sortBy, setSortBy] = useState(null);
  const [activeCategory, setActiveCategory] = useState("all");
  const [collapsedSections, setCollapsedSections] = useState(() => new Set());

  const [optionsItem, setOptionsItem] = useState(null);
  const [detailItem, setDetailItem] = useState(null);
  const [showMenuSheet, setShowMenuSheet] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([getTakeawayRestaurants({}), getMenuByRestaurantId(restaurantId, { noCache: true })])
      .then(([listRes, menuRes]) => {
        if (!alive) return;
        const found = (listRes?.data?.restaurants || []).find((r) => String(r._id) === String(restaurantId));
        if (!found) {
          setError("This restaurant is not offering take away right now.");
          return;
        }
        setRestaurant(found);
        setSections(flattenMenu(menuRes?.data?.menu?.sections));
        setError("");
      })
      .catch((err) => alive && setError(err?.data?.message || err?.message || "Could not load the menu"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [restaurantId, reloadKey]);

  const linesByItem = useMemo(() => {
    const map = new Map();
    cart.items.forEach((l) => map.set(l.itemId, (map.get(l.itemId) || 0) + l.quantity));
    return map;
  }, [cart.items]);

  const itemLines = (itemId) => cart.items.filter((l) => l.itemId === itemId);

  const addLine = (item, variant = null, toppings = [], count = 1) => {
    if (!restaurant) return;
    const lineId = buildCartLineId(item.id, variant?.id || "", buildToppingsKey(toppings));
    const base = variant ? Number(variant.price) : Number(item.price);
    const toppingsTotal = getToppingsTotal(toppings);
    const price = base + toppingsTotal;
    let res = { ok: true };
    for (let i = 0; i < count; i += 1) {
      res = takeawayCartActions.add(
        { id: restaurant._id, name: restaurant.restaurantName },
        {
          lineId,
          itemId: item.id,
          name: item.name,
          image: item.image || "",
          isVeg: item.isVeg,
          variantId: variant?.id || "",
          variantName: variant?.name || "",
          toppings: toOrderToppings(toppings),
          toppingsTotal,
          basePrice: base,
          price,
        },
      );
      if (!res.ok) break;
    }
    if (!res.ok) {
      // The web toast has a "Clear cart" action button; app toasts are tappable instead.
      toast.error(`Your take away cart has items from ${res.current?.name}. Clear it to order from ${restaurant.restaurantName}.`, {
        description: "Tap to clear cart",
        onPress: () => {
          takeawayCartActions.clear();
          toast.success("Cart cleared. Add the item again.");
        },
      });
    }
  };

  const onAddClick = (item) => {
    if (!restaurant?.isOpen) {
      toast.error("Restaurant is closed right now");
      return;
    }
    if (itemNeedsOptions(item)) setOptionsItem(item);
    else addLine(item);
  };

  const recommendedItems = useMemo(() => {
    const seen = new Set();
    const out = [];
    sections.forEach((s) =>
      s.items.forEach((it) => {
        if (it.isRecommended && !seen.has(it.id)) {
          seen.add(it.id);
          out.push(it);
        }
      }),
    );
    return out;
  }, [sections]);

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filterAndSort = (items) => {
      let list = items.filter((item) => {
        if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) return false;
        if (dietFilter === "veg" && !item.isVeg) return false;
        if (dietFilter === "non-veg" && item.isVeg) return false;
        if (onlyRecommended && !item.isRecommended) return false;
        return true;
      });
      if (sortBy === "low") list = [...list].sort((a, b) => a.price - b.price);
      if (sortBy === "high") list = [...list].sort((a, b) => b.price - a.price);
      return list;
    };
    return sections.map((s) => ({ ...s, items: filterAndSort(s.items) })).filter((s) => s.items.length > 0);
  }, [sections, searchQuery, dietFilter, onlyRecommended, sortBy]);

  const totalDishes = useMemo(() => sections.reduce((sum, s) => sum + s.items.length, 0), [sections]);

  const toggleSection = (id) =>
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const jumpToSection = (id) => {
    setActiveCategory(id);
    setShowMenuSheet(false);
    if (id === "all") {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    requestAnimationFrame(() => {
      const y = sectionY.current[id];
      if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, contentTop.current + y - 120), animated: true });
    });
  };

  const handleBookmark = () => {
    if (!restaurant) return;
    const slug = getSlug(restaurant);
    if (isFavorite(slug)) {
      removeFavorite(slug);
      toast.success("Removed from bookmarks");
    } else {
      addFavorite({
        slug,
        name: restaurant.restaurantName,
        cuisine: (restaurant.cuisines || []).slice(0, 2).join(", "),
        rating: Number(restaurant.rating) || 0,
        deliveryTime: `${restaurant.avgPrepMinutes} min prep`,
        distance: restaurant.distanceKm != null ? `${restaurant.distanceKm} km` : "",
        image: getCoverImage(restaurant),
      });
      toast.success("Saved to bookmarks");
    }
  };

  const handleShare = async () => {
    if (!restaurant) return;
    const url = `${WEB_ORIGIN}/food/user/takeaway/${restaurant._id}`;
    try {
      await Share.share({ title: restaurant.restaurantName, message: `Order Take Away from ${restaurant.restaurantName} — zero delivery fee!\n${url}` });
    } catch {
      toast.error("Could not share link");
    }
  };

  const clearFilters = () => {
    setSearchQuery("");
    setDietFilter("all");
    setOnlyRecommended(false);
    setSortBy(null);
  };

  const pageBg = isDark ? "#0a0a0a" : "#f5f5f7";
  const cardBg = isDark ? "#1a1a1a" : "#ffffff";
  const cardBorder = isDark ? "#27272a" : tw.gray100;
  const strong = isDark ? "#ffffff" : tw.gray900;
  const muted = isDark ? tw.gray400 : tw.gray500;

  if (loading) {
    return (
      <Screen background={pageBg} edges={[]}>
        <Skeleton style={{ height: 192, width: "100%", borderRadius: 0 }} />
        <View style={{ paddingHorizontal: 16, marginTop: -32, gap: 16 }}>
          <Skeleton style={{ height: 144, borderRadius: 24 }} />
          <Skeleton style={{ height: 40, borderRadius: 999 }} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} style={{ height: 208, width: (width - 44) / 2, borderRadius: 16 }} />
            ))}
          </View>
        </View>
      </Screen>
    );
  }

  if (error || !restaurant) {
    return <TakeawayUnavailableState error={error} onRetry={() => setReloadKey((k) => k + 1)} />;
  }

  const coverImage = getCoverImage(restaurant);
  const favorite = isFavorite(getSlug(restaurant));
  const rating = Number(restaurant.rating) || 0;
  const totalRatings = Number(restaurant.totalRatings) || 0;
  const offerLabel = getOfferLabel(restaurant.offer);
  const cuisines = toArray(restaurant.cuisines).slice(0, 3).join(" · ");
  const addressText = [restaurant.addressLine1, restaurant.area, restaurant.city].filter(Boolean).join(", ");
  const hasActiveFilters = Boolean(searchQuery.trim() || dietFilter !== "all" || onlyRecommended || sortBy);
  const cartVisible = cart.itemCount > 0 && String(cart.restaurant?.id) === String(restaurant._id);
  const colW = (width - 32 - 12) / 2;

  const renderGridCard = (item, cardWidth = colW) => {
    const qty = linesByItem.get(item.id) || 0;
    const lines = itemLines(item.id);
    const hasOptions = itemNeedsOptions(item);
    return (
      <View key={item.id} style={[styles.grid, { width: cardWidth, backgroundColor: cardBg, borderColor: cardBorder }]}>
        <Pressable onPress={() => setDetailItem(item)} style={[styles.gridImage, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
          <AppImage src={item.image || FOOD_IMAGES[0]} width={cardWidth} style={StyleSheet.absoluteFill} fallbackSrc={FOOD_IMAGES[0]} />
          <View style={styles.gridVeg}>
            <VegDot isVeg={item.isVeg} />
          </View>
          {item.isRecommended || item.isSpicy ? (
            <View style={styles.gridTag}>
              {item.isSpicy ? (
                <>
                  <Flame size={10} color="#ff8904" fill="#ff8904" />
                  <Text style={styles.gridTagText}>Spicy</Text>
                </>
              ) : (
                <Text style={styles.gridTagText}>Popular</Text>
              )}
            </View>
          ) : null}
        </Pressable>
        <View style={styles.gridBody}>
          <Pressable onPress={() => setDetailItem(item)}>
            <Text numberOfLines={2} style={[styles.gridName, { color: strong }]}>
              {item.name}
            </Text>
            {item.isRecommended ? (
              <View style={styles.reorderRow}>
                <View style={[styles.reorderBar, { backgroundColor: isDark ? "#3f3f46" : tw.gray200 }]}>
                  <View style={{ height: "100%", width: "75%", backgroundColor: colors.primary }} />
                </View>
                <Text style={[styles.reorderText, { color: muted }]}>Highly reordered</Text>
              </View>
            ) : null}
            {item.description ? (
              <Text numberOfLines={2} style={[styles.gridDesc, { color: muted }]}>
                {item.description}
              </Text>
            ) : null}
          </Pressable>
          <AdminOffBadge percent={item.adminOffPercent} style={{ marginTop: 6 }} />
          <View style={styles.gridFoot}>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
              <View style={styles.gridPriceRow}>
                <Text style={[styles.gridPrice, { color: strong }]}>
                  {item.variants.length > 0 ? <Text style={[styles.fromText, { color: muted }]}>From </Text> : null}₹{Math.round(item.price)}
                </Text>
                {item.adminOffPercent > 0 ? <Text style={styles.strikeXs}>₹{Math.round(item.adminPrice)}</Text> : null}
              </View>
              {hasOptions ? <Text style={[styles.customisable, { color: isDark ? tw.gray500 : tw.gray400 }]}>Customisable</Text> : null}
            </View>
            {qty > 0 && !hasOptions && lines[0] ? (
              <View style={[styles.stepper, { borderColor: colors.primary, backgroundColor: `${colors.primary}0D` }]}>
                <Pressable accessibilityLabel="Remove one" hitSlop={6} onPress={() => takeawayCartActions.setQuantity(lines[0].lineId, lines[0].quantity - 1)} style={styles.stepBtn}>
                  <Minus size={14} color={colors.primary} strokeWidth={2.6} />
                </Pressable>
                <Text style={[styles.stepQty, { color: colors.primary }]}>{qty}</Text>
                <Pressable accessibilityLabel="Add one" hitSlop={6} onPress={() => onAddClick(item)} style={styles.stepBtn}>
                  <Plus size={14} color={colors.primary} strokeWidth={2.6} />
                </Pressable>
              </View>
            ) : (
              <Pressable onPress={() => onAddClick(item)} style={[styles.addBtn, { borderColor: colors.primary, backgroundColor: cardBg }]}>
                <Text style={[styles.addText, { color: colors.primary }]}>ADD{qty > 0 ? ` (${qty})` : ""}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    );
  };

  const roundBtn = [styles.round, { backgroundColor: isDark ? "rgba(0,0,0,0.6)" : "rgba(255,255,255,0.9)" }];
  const roundIcon = isDark ? "#ffffff" : tw.gray900;
  const tint = `${colors.primary}1A`;

  return (
    <Screen background={pageBg} edges={["top"]}>
      <ScrollView refreshControl={pullToRefresh}
        ref={scrollRef}
        stickyHeaderIndices={[1]}
        contentContainerStyle={{ paddingBottom: 128 }}
        keyboardShouldPersistTaps="handled"
        style={!restaurant.isOpen ? { filter: [{ grayscale: 0.35 }] } : null}
      >
        <View>
          <View style={styles.hero}>
            <AppImage src={coverImage} width={width} style={StyleSheet.absoluteFill} fallbackSrc={FOOD_IMAGES[0]} />
            <LinearGradient colors={["rgba(0,0,0,0.55)", "rgba(0,0,0,0.2)", "rgba(0,0,0,0.75)"]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <View style={styles.heroBar}>
              <Pressable onPress={() => router.navigate("/takeaway")} accessibilityLabel="Back" style={roundBtn}>
                <ArrowLeft size={20} color={roundIcon} />
              </Pressable>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Pressable onPress={handleBookmark} accessibilityLabel={favorite ? "Remove bookmark" : "Bookmark restaurant"} style={roundBtn}>
                  <Bookmark size={18} color={favorite ? colors.primary : roundIcon} fill={favorite ? colors.primary : "transparent"} />
                </Pressable>
                <Pressable onPress={handleShare} accessibilityLabel="Share restaurant" style={roundBtn}>
                  <Share2 size={18} color={roundIcon} />
                </Pressable>
              </View>
            </View>
          </View>

          <View style={styles.summaryWrap}>
            <View style={[styles.summary, { backgroundColor: cardBg, borderColor: cardBorder }]}>
              <LinearGradient colors={[colors.primary, "#9b4d81", colors.primary]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ height: 4 }} />
              <View style={{ padding: 16 }}>
                <View style={styles.kickers}>
                  <View style={[styles.kicker, { backgroundColor: tint }]}>
                    <ShoppingBag size={12} color={colors.primary} />
                    <Text style={[styles.kickerText, { color: colors.primary }]}>SELF PICKUP</Text>
                  </View>
                  <View style={[styles.kicker, { backgroundColor: isDark ? "rgba(0,188,125,0.15)" : "#ecfdf5" }]}>
                    <Zap size={10} color={isDark ? "#00d492" : "#007a55"} fill={isDark ? "#00d492" : "#007a55"} />
                    <Text style={[styles.kickerText, { color: isDark ? "#00d492" : "#007a55" }]}>ZERO DELIVERY FEE</Text>
                  </View>
                  {restaurant.pureVegRestaurant ? (
                    <View style={[styles.kicker, { backgroundColor: isDark ? "rgba(13,84,43,0.25)" : "#f0fdf4" }]}>
                      <Leaf size={10} color={isDark ? "#05df72" : "#008236"} fill={isDark ? "#05df72" : "#008236"} />
                      <Text style={[styles.kickerText, { letterSpacing: 0, color: isDark ? "#05df72" : "#008236" }]}>Pure Veg</Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.nameRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.restName, { color: strong }]}>{restaurant.restaurantName}</Text>
                    {cuisines ? (
                      <View style={styles.cuisineRow}>
                        <Utensils size={14} color={tw.gray400} />
                        <Text numberOfLines={1} style={[styles.cuisine, { color: isDark ? tw.gray300 : tw.gray600 }]}>
                          {cuisines}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    {rating > 0 ? (
                      <View style={styles.ratingPill}>
                        <Star size={12} color="#ffffff" fill="#ffffff" />
                        <Text style={styles.ratingText}>{rating.toFixed(1)}</Text>
                      </View>
                    ) : (
                      <View style={[styles.newPill, { backgroundColor: isDark ? "rgba(0,188,125,0.15)" : "#ecfdf5" }]}>
                        <Text style={[styles.newText, { color: isDark ? "#00d492" : "#007a55" }]}>NEW</Text>
                      </View>
                    )}
                    {totalRatings > 0 ? <Text style={[styles.ratingsCount, { color: muted }]}>{totalRatings.toLocaleString()}+ ratings</Text> : null}
                  </View>
                </View>

                <View style={[styles.stats, { backgroundColor: isDark ? "rgba(24,24,27,0.7)" : tw.gray50 }]}>
                  <View style={styles.stat}>
                    <View style={styles.statTop}>
                      <Clock size={14} color={colors.primary} />
                      <Text style={[styles.statValue, { color: strong }]}>~{restaurant.avgPrepMinutes}m</Text>
                    </View>
                    <Text style={[styles.statLabel, { color: muted }]}>Prep time</Text>
                  </View>
                  <View style={[styles.stat, styles.statDivider, { borderColor: isDark ? "#27272a" : tw.gray100 }]}>
                    <View style={styles.statTop}>
                      <MapPin size={14} color={colors.primary} />
                      <Text style={[styles.statValue, { color: strong }]}>
                        {restaurant.distanceKm != null ? `${restaurant.distanceKm} km` : "Pickup"}
                      </Text>
                    </View>
                    <Text style={[styles.statLabel, { color: muted }]}>Distance</Text>
                  </View>
                  <View style={styles.stat}>
                    <View style={styles.statTop}>
                      <View style={[styles.statusDot, { backgroundColor: restaurant.isOpen ? "#00bc7d" : "#ff2056" }]} />
                      <Text style={[styles.statValue, { color: restaurant.isOpen ? (isDark ? "#00d492" : "#009966") : isDark ? "#ff637e" : "#ec003f" }]}>
                        {restaurant.isOpen ? "Open" : "Closed"}
                      </Text>
                    </View>
                    <Text style={[styles.statLabel, { color: muted }]}>
                      {restaurant.closingTime && restaurant.isOpen ? `Till ${restaurant.closingTime}` : "Status"}
                    </Text>
                  </View>
                </View>

                {addressText ? (
                  <View style={styles.addressRow}>
                    <MapPin size={14} color={tw.gray400} />
                    <Text numberOfLines={1} style={[styles.address, { color: muted }]}>
                      {addressText}
                    </Text>
                  </View>
                ) : null}

                <View style={[styles.searchBox, { borderColor: isDark ? "#3f3f46" : "rgba(229,231,235,0.8)", backgroundColor: isDark ? "#18181b" : tw.gray50 }]}>
                  <Search size={16} color={tw.gray400} />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder={`Search in ${restaurant.restaurantName}...`}
                    placeholderTextColor={tw.gray400}
                    selectionColor={colors.primary}
                    style={[styles.searchInput, inputFont, { color: strong }]}
                  />
                  {searchQuery ? (
                    <Pressable accessibilityLabel="Clear search" hitSlop={6} onPress={() => setSearchQuery("")}>
                      <X size={14} color={tw.gray400} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            </View>

            {!restaurant.isOpen ? (
              <View style={[styles.closedBanner, { borderColor: isDark ? "rgba(139,8,54,0.5)" : "#ffccd3", backgroundColor: isDark ? "rgba(77,2,24,0.3)" : "#fff1f2" }]}>
                <Text style={{ fontSize: 12, fontWeight: "500", color: isDark ? "#ffa1ad" : "#c70036" }}>
                  This restaurant is closed right now. You can still browse the menu.
                </Text>
              </View>
            ) : null}

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.perks}>
              {offerLabel ? (
                <View style={[styles.perk, { borderColor: isDark ? "rgba(0,79,59,0.4)" : "#a4f4cf", backgroundColor: isDark ? "rgba(0,44,34,0.3)" : "#ecfdf5" }]}>
                  <View style={[styles.perkIcon, { backgroundColor: "#009966" }]}>
                    <BadgePercent size={16} color="#ffffff" />
                  </View>
                  <View>
                    <Text style={[styles.perkTitle, { color: isDark ? "#5ee9b5" : "#004f3b" }]}>{offerLabel}</Text>
                    <Text style={[styles.perkSub, { color: isDark ? "rgba(0,212,146,0.8)" : "rgba(0,122,85,0.8)" }]}>Restaurant special offer</Text>
                  </View>
                </View>
              ) : null}
              <View style={[styles.perk, { borderColor: `${colors.primary}26`, backgroundColor: cardBg }]}>
                <View style={[styles.perkIcon, { backgroundColor: tint }]}>
                  <Zap size={16} color={colors.primary} fill={colors.primary} />
                </View>
                <View>
                  <Text style={[styles.perkTitle, { color: strong }]}>₹0 Delivery Fee</Text>
                  <Text style={[styles.perkSub, { color: muted }]}>Order ahead & collect fresh</Text>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>

        <View style={[styles.sticky, { borderColor: isDark ? "#27272a" : "rgba(229,231,235,0.8)", backgroundColor: isDark ? "rgba(20,20,20,0.97)" : "rgba(255,255,255,0.97)" }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
            <FilterPill
              active={dietFilter === "veg"}
              activeStyle={{ borderColor: tw.green600, backgroundColor: isDark ? "rgba(13,84,43,0.3)" : "#f0fdf4" }}
              onPress={() => setDietFilter((p) => (p === "veg" ? "all" : "veg"))}
            >
              <VegDot isVeg small />
              <Text style={[styles.filterText, { color: dietFilter === "veg" ? (isDark ? "#05df72" : "#008236") : isDark ? tw.gray300 : tw.gray700 }]}>Veg</Text>
            </FilterPill>
            {!restaurant.pureVegRestaurant ? (
              <FilterPill
                active={dietFilter === "non-veg"}
                activeStyle={{ borderColor: tw.red600, backgroundColor: isDark ? "rgba(130,24,26,0.3)" : "#fef2f2" }}
                onPress={() => setDietFilter((p) => (p === "non-veg" ? "all" : "non-veg"))}
              >
                <VegDot isVeg={false} small />
                <Text style={[styles.filterText, { color: dietFilter === "non-veg" ? (isDark ? "#ff6467" : "#c10007") : isDark ? tw.gray300 : tw.gray700 }]}>Non-Veg</Text>
              </FilterPill>
            ) : null}
            {recommendedItems.length > 0 ? (
              <FilterPill
                active={onlyRecommended}
                activeStyle={{ borderColor: "#fe9a00", backgroundColor: isDark ? "rgba(123,51,6,0.3)" : "#fffbeb" }}
                onPress={() => setOnlyRecommended((p) => !p)}
              >
                <Text style={[styles.filterText, { color: onlyRecommended ? (isDark ? "#ffb900" : "#bb4d00") : isDark ? tw.gray300 : tw.gray700 }]}>Bestsellers</Text>
              </FilterPill>
            ) : null}
            <FilterPill
              active={Boolean(sortBy)}
              activeStyle={{ borderColor: colors.primary, backgroundColor: tint }}
              onPress={() => setSortBy((p) => (p === null ? "low" : p === "low" ? "high" : null))}
            >
              <ArrowUpDown size={12} color={sortBy ? colors.primary : isDark ? tw.gray300 : tw.gray700} />
              <Text style={[styles.filterText, { color: sortBy ? colors.primary : isDark ? tw.gray300 : tw.gray700 }]}>
                {sortBy === "low" ? "Price: Low → High" : sortBy === "high" ? "Price: High → Low" : "Sort"}
              </Text>
            </FilterPill>
            {hasActiveFilters ? (
              <Pressable onPress={clearFilters} style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
                <Text style={[styles.filterText, { color: colors.primary }]}>Clear</Text>
              </Pressable>
            ) : null}
          </ScrollView>
          {sections.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
              {[{ id: "all", name: "All", count: totalDishes }, ...sections.map((s) => ({ id: s.id, name: s.name, count: s.items.length }))].map((tab) => {
                const active = activeCategory === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => jumpToSection(tab.id)}
                    style={[styles.tab, { backgroundColor: active ? (isDark ? "#ffffff" : tw.gray900) : isDark ? "#27272a" : tw.gray100 }]}
                  >
                    <Text style={[styles.tabText, { color: active ? (isDark ? tw.gray900 : "#ffffff") : isDark ? tw.gray300 : tw.gray600 }]}>
                      {tab.name} ({tab.count})
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        <View style={{ paddingHorizontal: 16 }} onLayout={(e) => (contentTop.current = e.nativeEvent.layout.y)}>
          {!hasActiveFilters && recommendedItems.length > 0 ? (
            <View style={{ paddingTop: 20 }}>
              <View style={styles.sectionHead}>
                <Text style={[styles.sectionTitle, { color: strong }]}>Top Picks for You</Text>
                <View style={[styles.sectionLine, { backgroundColor: isDark ? "#27272a" : "rgba(229,231,235,0.8)" }]} />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingBottom: 4 }}>
                {recommendedItems.slice(0, 10).map((item) => (
                  <View key={`rec-${item.id}`}>{renderGridCard(item, 168)}</View>
                ))}
              </ScrollView>
            </View>
          ) : null}

          {filteredSections.length === 0 ? (
            <View style={styles.emptyMenu}>
              <UtensilsCrossed size={36} color={isDark ? "#3f3f46" : tw.gray300} />
              <Text style={[styles.emptyMenuText, { color: isDark ? tw.gray200 : tw.gray700 }]}>
                {hasActiveFilters ? "No dishes match your filters" : "No items available."}
              </Text>
              {hasActiveFilters ? (
                <Pressable onPress={clearFilters} style={[styles.resetBtn, { backgroundColor: colors.primary }]}>
                  <Text style={styles.resetText}>Reset filters</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {filteredSections.map((section) => {
            const isCollapsed = collapsedSections.has(section.id) && !hasActiveFilters;
            return (
              <View key={section.id} style={{ paddingTop: 24 }} onLayout={(e) => (sectionY.current[section.id] = e.nativeEvent.layout.y)}>
                <Pressable onPress={() => toggleSection(section.id)} style={styles.sectionHead}>
                  <Text style={[styles.sectionTitle, { color: strong }]}>{section.name}</Text>
                  <View style={[styles.countPill, { backgroundColor: isDark ? "#27272a" : "rgba(229,231,235,0.8)" }]}>
                    <Text style={[styles.countText, { color: isDark ? tw.gray300 : tw.gray600 }]}>{section.items.length}</Text>
                  </View>
                  <View style={[styles.sectionLine, { backgroundColor: isDark ? "#27272a" : "rgba(229,231,235,0.8)" }]} />
                  <ChevronDown size={16} color={tw.gray500} style={{ transform: [{ rotate: isCollapsed ? "-90deg" : "0deg" }] }} />
                </Pressable>
                {!isCollapsed ? <View style={styles.gridWrap}>{section.items.map((item) => renderGridCard(item))}</View> : null}
              </View>
            );
          })}
        </View>
      </ScrollView>

      {sections.length > 1 ? (
        <Pressable
          onPress={() => setShowMenuSheet(true)}
          style={({ pressed }) => [
            styles.menuFab,
            { bottom: cartVisible ? 112 : 24, backgroundColor: isDark ? "#ffffff" : tw.gray900, transform: [{ scale: pressed ? 0.95 : 1 }] },
          ]}
        >
          <UtensilsCrossed size={14} color={isDark ? tw.gray900 : "#ffffff"} />
          <Text style={[styles.menuFabText, { color: isDark ? tw.gray900 : "#ffffff" }]}>MENU</Text>
        </Pressable>
      ) : null}

      {cartVisible ? <TakeawayCartBar onMenuClick={() => setShowMenuSheet(true)} /> : null}

      <BottomSheet visible={showMenuSheet} onClose={() => setShowMenuSheet(false)} maxHeight="70%" style={{ backgroundColor: cardBg, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
        <View style={{ alignItems: "center", paddingTop: 12, paddingBottom: 4 }}>
          <View style={{ height: 6, width: 48, borderRadius: 999, backgroundColor: isDark ? "#3f3f46" : tw.gray300 }} />
        </View>
        <View style={[styles.menuSheetHead, { borderBottomColor: cardBorder }]}>
          <Text style={{ fontSize: 16, fontWeight: "800", color: strong }}>Menu Categories</Text>
          <Pressable onPress={() => setShowMenuSheet(false)} hitSlop={6} style={{ padding: 6 }}>
            <X size={16} color={tw.gray500} />
          </Pressable>
        </View>
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 12 }}>
          {sections.map((s, i) => (
            <Pressable
              key={s.id}
              onPress={() => jumpToSection(s.id)}
              style={[styles.menuSheetRow, i > 0 && { borderTopWidth: 1, borderTopColor: cardBorder }]}
            >
              <Text style={{ fontSize: 14, fontWeight: activeCategory === s.id ? "800" : "600", color: activeCategory === s.id ? colors.primary : isDark ? tw.gray100 : tw.gray800 }}>
                {s.name}
              </Text>
              <View style={[styles.countPill, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
                <Text style={[styles.countText, { fontSize: 12, color: isDark ? tw.gray300 : tw.gray600 }]}>{s.items.length}</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </BottomSheet>

      <DishDetailSheet
        item={detailItem}
        restaurantName={restaurant.restaurantName}
        isOpen={restaurant.isOpen}
        onClose={() => setDetailItem(null)}
        onConfirmDirect={(item, count) => addLine(item, null, [], count)}
        onOpenOptions={(item) => setOptionsItem(item)}
      />

      <ItemOptionsSheet
        item={optionsItem}
        restaurantName={restaurant.restaurantName}
        onClose={() => setOptionsItem(null)}
        onConfirm={(variant, toppings) => {
          addLine(optionsItem, variant, toppings);
          setOptionsItem(null);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  vegBox: { alignItems: "center", justifyContent: "center", borderRadius: 4, backgroundColor: "rgba(255,255,255,0.95)" },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  hero: { height: 192, width: "100%", overflow: "hidden", backgroundColor: "#18181b" },
  heroBar: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 16, paddingTop: 12, flexDirection: "row", justifyContent: "space-between" },
  round: { height: 40, width: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", boxShadow: "0px 4px 6px -1px rgba(0,0,0,0.1)" },
  summaryWrap: { paddingHorizontal: 16, marginTop: -40, zIndex: 10 },
  summary: { overflow: "hidden", borderRadius: 24, borderWidth: 1, boxShadow: "0px 16px 38px -14px rgba(15,23,42,0.2)" },
  kickers: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 8 },
  kicker: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  kickerText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.8 },
  nameRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  restName: { fontSize: 20, fontWeight: "900", letterSpacing: -0.5, lineHeight: 25 },
  cuisineRow: { marginTop: 4, flexDirection: "row", alignItems: "center", gap: 6 },
  cuisine: { flex: 1, fontSize: 12, fontWeight: "500" },
  ratingPill: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: "#15803d", paddingHorizontal: 10, paddingVertical: 4 },
  ratingText: { fontSize: 12, fontWeight: "800", color: "#ffffff" },
  newPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  newText: { fontSize: 10, fontWeight: "800" },
  ratingsCount: { marginTop: 4, fontSize: 10, fontWeight: "500" },
  stats: { marginTop: 14, flexDirection: "row", borderRadius: 16, paddingVertical: 10, paddingHorizontal: 4 },
  stat: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  statDivider: { borderLeftWidth: 1, borderRightWidth: 1 },
  statTop: { flexDirection: "row", alignItems: "center", gap: 4 },
  statValue: { fontSize: 12, fontWeight: "800" },
  statLabel: { fontSize: 10, fontWeight: "500" },
  statusDot: { height: 8, width: 8, borderRadius: 4 },
  addressRow: { marginTop: 10, flexDirection: "row", alignItems: "center", gap: 6 },
  address: { flex: 1, fontSize: 11 },
  searchBox: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, borderWidth: 1, paddingHorizontal: 14 },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 14 },
  closedBanner: { marginTop: 12, borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 10 },
  perks: { marginTop: 12, gap: 10, paddingBottom: 2 },
  perk: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10 },
  perkIcon: { height: 32, width: 32, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  perkTitle: { fontSize: 12, fontWeight: "800" },
  perkSub: { fontSize: 10, fontWeight: "500" },
  sticky: { marginTop: 16, borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 10, gap: 10 },
  filterRow: { paddingHorizontal: 16, gap: 8, alignItems: "center" },
  filterPill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 4 },
  filterText: { fontSize: 12, fontWeight: "700" },
  tabRow: { paddingHorizontal: 16, gap: 6 },
  tab: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  tabText: { fontSize: 11, fontWeight: "700" },
  sectionHead: { marginBottom: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { fontSize: 14, fontWeight: "800", letterSpacing: -0.35 },
  sectionLine: { height: 1, flex: 1 },
  countPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  countText: { fontSize: 10, fontWeight: "700" },
  gridWrap: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  grid: { overflow: "hidden", borderRadius: 16, borderWidth: 1, boxShadow: "0px 4px 16px -8px rgba(15,23,42,0.12)" },
  gridImage: { aspectRatio: 4 / 3, width: "100%", overflow: "hidden" },
  gridVeg: { position: "absolute", left: 8, top: 8 },
  gridTag: { position: "absolute", right: 8, top: 8, flexDirection: "row", alignItems: "center", gap: 2, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.65)", paddingHorizontal: 8, paddingVertical: 2 },
  gridTagText: { fontSize: 9, fontWeight: "700", color: "#ffffff" },
  gridBody: { flex: 1, padding: 10 },
  gridName: { fontSize: 13, fontWeight: "700", lineHeight: 17 },
  reorderRow: { marginTop: 4, flexDirection: "row", alignItems: "center", gap: 6 },
  reorderBar: { height: 4, width: 40, borderRadius: 999, overflow: "hidden" },
  reorderText: { fontSize: 9, fontWeight: "600" },
  gridDesc: { marginTop: 2, fontSize: 11, lineHeight: 14 },
  gridFoot: { marginTop: "auto", paddingTop: 10, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 6 },
  gridPriceRow: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 4 },
  gridPrice: { fontSize: 13, fontWeight: "800" },
  fromText: { fontSize: 10, fontWeight: "500" },
  strikeXs: { fontSize: 10, color: tw.gray400, textDecorationLine: "line-through" },
  strikeSm: { fontSize: 12, color: tw.gray400, textDecorationLine: "line-through" },
  customisable: { fontSize: 9, fontWeight: "500", lineHeight: 12 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2 },
  stepBtn: { height: 24, width: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepQty: { minWidth: 14, textAlign: "center", fontSize: 12, fontWeight: "800" },
  addBtn: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 4, boxShadow: "0px 1px 2px rgba(0,0,0,0.05)" },
  addText: { fontSize: 11, fontWeight: "800" },
  emptyMenu: { alignItems: "center", paddingVertical: 64 },
  emptyMenuText: { marginTop: 12, fontSize: 14, fontWeight: "600" },
  resetBtn: { marginTop: 12, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6 },
  resetText: { fontSize: 12, fontWeight: "700", color: "#ffffff" },
  menuFab: {
    position: "absolute",
    right: 16,
    zIndex: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
    boxShadow: "0px 10px 28px -6px rgba(0,0,0,0.45)",
  },
  menuFabText: { fontSize: 12, fontWeight: "800", letterSpacing: 0.6 },
  menuSheetHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 12, borderBottomWidth: 1 },
  menuSheetRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 12 },
  detailImage: { height: 208, width: "100%", overflow: "hidden" },
  detailClose: { position: "absolute", right: 12, top: 12, height: 36, width: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.5)" },
  detailBadges: { position: "absolute", left: 12, top: 12, flexDirection: "row", alignItems: "center", gap: 6 },
  badge: { flexDirection: "row", alignItems: "center", gap: 2, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 10, fontWeight: "800" },
  detailHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  detailName: { fontSize: 18, fontWeight: "800", lineHeight: 24 },
  detailRest: { marginTop: 2, fontSize: 12, fontWeight: "500" },
  detailPrice: { fontSize: 18, fontWeight: "800" },
  detailFooter: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderTopWidth: 1 },
  qtyPill: { height: 44, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 999, borderWidth: 1, paddingHorizontal: 8 },
  qtyBtn: { height: 28, width: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  qtyText: { minWidth: 16, textAlign: "center", fontSize: 14, fontWeight: "800" },
  detailCta: { height: 44, flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderRadius: 999, paddingHorizontal: 20 },
  detailCtaText: { fontSize: 14, fontWeight: "700" },
});
