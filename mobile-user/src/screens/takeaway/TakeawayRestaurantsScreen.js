// Port of pages/user/takeaway/TakeawayRestaurants.jsx: Take Away tab, restaurants with self pickup
// turned on (photo carousel cards, search, own floating cart bar).
import { router } from "expo-router";
import { ArrowLeft, BadgePercent, Bookmark, Leaf, RefreshCw, Search, Star, Zap } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View } from "react-native";
import { getTakeawayRestaurants } from "../../api";
import { FadeInUp } from "../../components/home/anim";
import { FOOD_IMAGES } from "../../components/restaurant-cards/RestaurantImageCarousel";
import TakeawayCartBar from "../../components/takeaway/TakeawayCartBar";
import { GradientPill, TakeawayEmptyIllustration, takeawayAccent } from "../../components/takeaway/TakeawayUnavailableState";
import { AppImage, ScalePressable, Screen, Text, toast, useScopedFont } from "../../components/ui";
import { Skeleton } from "../../components/ui/primitives";
import { useAppLocation } from "../../context/LocationContext";
import { useProfile } from "../../context/ProfileContext";
import { fs, s } from "../../theme/scale";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { usePullToRefresh } from "../../components/ui/RefreshScope";

const extractUrl = (entry) => (typeof entry === "string" ? entry : entry?.url || "");

function getRestaurantImages(r) {
  const list = [];
  (Array.isArray(r.coverImages) ? r.coverImages : []).forEach((img) => {
    const url = extractUrl(img);
    if (url && !list.includes(url)) list.push(url);
  });
  const profile = extractUrl(r.profileImage);
  if (profile && !list.includes(profile)) list.push(profile);
  return list.length > 0 ? list : [FOOD_IMAGES[0]];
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
  r.slug ||
  String(r.restaurantName || r._id || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-");

function TakeawayRestaurantCard({ r, index, isFavorite, onToggleFavorite }) {
  const { isDark } = useTheme();
  const images = useMemo(() => getRestaurantImages(r), [r]);
  const [activeSlide, setActiveSlide] = useState(0);
  const slug = getSlug(r);
  const favorite = typeof isFavorite === "function" ? isFavorite(slug) : false;
  const rating = Number(r.rating) || 0;
  const offerLabel = getOfferLabel(r.offer);
  const cuisinesText = Array.isArray(r.cuisines) ? r.cuisines.slice(0, 3).join(", ") : "";
  const green = isDark ? "#00d492" : "#15803d";

  useEffect(() => {
    if (images.length <= 1) return undefined;
    const timer = setInterval(() => setActiveSlide((prev) => (prev + 1) % images.length), 4000);
    return () => clearInterval(timer);
  }, [images.length]);

  return (
    <FadeInUp delay={Math.min(index * 50, 300)}>
      <ScalePressable
        scaleTo={0.985}
        onPress={() => router.push(`/takeaway/${r._id}`)}
        style={[
          styles.card,
          { backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderColor: isDark ? "#27272a" : tw.gray100, opacity: r.isOpen ? 1 : 0.8 },
        ]}
      >
        <View style={[styles.photo, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
          <AppImage
            src={images[activeSlide] || images[0]}
            width={400}
            style={StyleSheet.absoluteFill}
            fallbackSrc={FOOD_IMAGES[index % FOOD_IMAGES.length]}
          />
          {!r.isOpen ? (
            <View style={styles.closed}>
              <Text style={styles.closedText}>CLOSED</Text>
            </View>
          ) : null}
          <Pressable
            onPress={() => onToggleFavorite(r, slug, favorite, images[0])}
            accessibilityLabel={favorite ? "Remove bookmark" : "Save restaurant"}
            hitSlop={6}
            style={styles.bookmark}
          >
            <Bookmark size={16} color="#ffffff" fill={favorite ? "#ffffff" : "transparent"} strokeWidth={2.2} />
          </Pressable>
          {images.length > 1 ? (
            <View style={styles.dots}>
              {images.slice(0, 6).map((_, dotIdx) => (
                <Pressable
                  key={dotIdx}
                  accessibilityLabel={`Photo ${dotIdx + 1}`}
                  hitSlop={4}
                  onPress={() => setActiveSlide(dotIdx)}
                  style={[styles.dot, activeSlide === dotIdx ? styles.dotActive : null]}
                />
              ))}
            </View>
          ) : null}
        </View>

        <View style={styles.details}>
          <View style={styles.nameRow}>
            <Text numberOfLines={1} style={[styles.name, { color: isDark ? "#ffffff" : tw.gray900 }]}>
              {r.restaurantName}
            </Text>
            {rating > 0 ? (
              <View style={styles.rating}>
                <Star size={12} color="#ffffff" fill="#ffffff" />
                <Text style={styles.ratingText}>{rating.toFixed(1)}</Text>
              </View>
            ) : (
              <View style={[styles.newPill, { backgroundColor: isDark ? "rgba(0,188,125,0.15)" : "#ecfdf5" }]}>
                <Text style={[styles.newText, { color: isDark ? "#00d492" : "#007a55" }]}>NEW</Text>
              </View>
            )}
          </View>

          <View style={styles.metaRow}>
            <Zap size={14} color={green} fill={green} />
            <Text style={[styles.meta, { color: green }]}>~{r.avgPrepMinutes} min prep</Text>
            {r.distanceKm !== null && r.distanceKm !== undefined ? (
              <>
                <Text style={[styles.meta, { color: green, opacity: 0.5 }]}>|</Text>
                <Text style={[styles.meta, { color: green }]}>{r.distanceKm} km</Text>
              </>
            ) : null}
          </View>

          <View style={styles.offerRow}>
            <BadgePercent size={16} color="#ffffff" fill={isDark ? "#2b7fff" : "#155dfc"} />
            {offerLabel ? (
              <>
                <Text numberOfLines={1} style={[styles.offer, { flexShrink: 1, color: isDark ? tw.gray300 : tw.gray700 }]}>
                  {offerLabel}
                </Text>
                <Text style={[styles.offer, { color: isDark ? "#3f3f46" : tw.gray300 }]}>|</Text>
                <Text style={[styles.offer, { color: isDark ? "#ffb900" : "#bb4d00" }]}>No delivery fee</Text>
              </>
            ) : (
              <Text style={[styles.offer, { color: isDark ? tw.gray300 : tw.gray600 }]}>₹0 Delivery Fee · Self Pickup</Text>
            )}
          </View>

          {r.pureVegRestaurant || cuisinesText || !r.isOpen ? (
            <View style={styles.pills}>
              {r.pureVegRestaurant ? (
                <View style={[styles.pill, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
                  <Leaf size={12} color={isDark ? "#00d492" : "#009966"} fill={isDark ? "#00d492" : "#009966"} />
                  <Text style={[styles.pillText, { fontWeight: "600", color: isDark ? tw.gray200 : tw.gray700 }]}>Pure Veg restaurant</Text>
                </View>
              ) : null}
              {!r.pureVegRestaurant && cuisinesText ? (
                <View style={[styles.pill, { maxWidth: "100%", backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
                  <Text numberOfLines={1} style={[styles.pillText, { color: isDark ? tw.gray300 : tw.gray600 }]}>
                    {cuisinesText}
                  </Text>
                </View>
              ) : null}
              {!r.isOpen ? (
                <View style={[styles.pill, { backgroundColor: isDark ? "rgba(254,154,0,0.15)" : "#fffbeb" }]}>
                  <Text style={[styles.pillText, { fontWeight: "600", color: isDark ? "#ffb900" : "#bb4d00" }]}>Closed now · View menu</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </ScalePressable>
    </FadeInUp>
  );
}

function LoadingCards() {
  const { isDark } = useTheme();
  return (
    <View style={{ gap: 20 }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={[styles.card, { backgroundColor: isDark ? "#1a1a1a" : "#ffffff", borderColor: isDark ? "#27272a" : tw.gray100 }]}>
          <Skeleton style={{ height: PHOTO_H, width: "100%", borderRadius: 0 }} />
          <View style={{ padding: 16, gap: 10 }}>
            <Skeleton style={{ height: 20, width: "66%" }} />
            <Skeleton style={{ height: 14, width: "33%" }} />
            <Skeleton style={{ height: 14, width: "50%" }} />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function TakeawayRestaurantsScreen() {
  const pullToRefresh = usePullToRefresh();
  const { isDark } = useTheme();
  const t = takeawayAccent(isDark);
  const inputFont = useScopedFont("400");
  const { location, zoneId } = useAppLocation();
  const { isFavorite, addFavorite, removeFavorite } = useProfile();
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const lat = location?.latitude;
  const lng = location?.longitude;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    getTakeawayRestaurants({ lat, lng, zoneId })
      .then((res) => {
        if (!alive) return;
        setRestaurants(res?.data?.restaurants || []);
        setError("");
      })
      .catch((err) => alive && setError(err?.data?.message || err?.message || "Could not load take away restaurants"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [lat, lng, zoneId, reloadKey]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return restaurants;
    return restaurants.filter(
      (r) =>
        String(r.restaurantName || "").toLowerCase().includes(q) ||
        (r.cuisines || []).some((c) => String(c).toLowerCase().includes(q)),
    );
  }, [restaurants, search]);

  const handleToggleFavorite = useCallback(
    (r, slug, favorite, image) => {
      if (favorite) {
        removeFavorite(slug);
        toast.success("Removed from bookmarks");
      } else {
        addFavorite({
          slug,
          name: r.restaurantName,
          cuisine: (r.cuisines || []).slice(0, 2).join(", "),
          rating: Number(r.rating) || 0,
          deliveryTime: `${r.avgPrepMinutes} min prep`,
          distance: r.distanceKm != null ? `${r.distanceKm} km` : "",
          image,
        });
        toast.success("Saved to bookmarks");
      }
    },
    [addFavorite, removeFavorite],
  );

  const strong = isDark ? "#ffffff" : tw.gray900;

  const empty = (
    <View style={styles.empty}>
      <TakeawayEmptyIllustration width={224} />
      <Text style={[styles.emptyTitle, { color: isDark ? "#ffffff" : "#1f1a24" }]}>
        No Restaurants <Text style={[styles.emptyTitle, { color: t.accent }]}>Yet!</Text>
      </Text>
      <Text style={[styles.emptyBody, { color: isDark ? "#99a1af" : "#6b6572" }]}>
        {search.trim()
          ? "No take away spots match your search. Try a different name or cuisine."
          : "We're working on adding amazing self-pickup restaurants near you."}
      </Text>
      <GradientPill onPress={() => (search.trim() ? setSearch("") : setReloadKey((k) => k + 1))} style={{ marginTop: 24, paddingVertical: 12, paddingHorizontal: 28 }}>
        <RefreshCw size={16} color="#ffffff" strokeWidth={2.4} />
        <Text style={styles.pillLabel}>{search.trim() ? "Clear Search" : "Try Again"}</Text>
      </GradientPill>
    </View>
  );

  return (
    <Screen background={isDark ? "#0a0a0a" : "#f5f5f7"}>
      <View style={[styles.header, { backgroundColor: isDark ? "rgba(20,20,20,0.95)" : "rgba(255,255,255,0.95)", borderBottomColor: isDark ? "#27272a" : tw.gray100 }]}>
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.navigate("/")} accessibilityLabel="Back" hitSlop={6} style={styles.back}>
            <ArrowLeft size={20} color={isDark ? tw.gray100 : tw.gray800} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: strong }]}>Take Away</Text>
            <Text style={[styles.subtitle, { color: isDark ? tw.gray400 : tw.gray500 }]}>
              Order online, pick it up yourself. No delivery fee.
            </Text>
          </View>
        </View>
        <View style={[styles.search, { backgroundColor: isDark ? "#27272a" : tw.gray100 }]}>
          <Search size={16} color={tw.gray400} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search restaurant or cuisine"
            placeholderTextColor={tw.gray400}
            style={[styles.searchInput, inputFont, { color: strong }]}
          />
        </View>
      </View>

      {loading ? (
        <View style={styles.listPad}>
          <LoadingCards />
        </View>
      ) : error ? (
        <View style={styles.listPad}>
          <View style={[styles.error, { backgroundColor: isDark ? "rgba(70,8,9,0.4)" : "#fef2f2" }]}>
            <Text style={{ fontSize: 14, color: isDark ? "#ff6467" : "#e7000b" }}>{error}</Text>
          </View>
        </View>
      ) : (
        <FlatList refreshControl={pullToRefresh}
          data={filtered}
          keyExtractor={(r) => String(r._id)}
          renderItem={({ item, index }) => (
            <TakeawayRestaurantCard r={item} index={index} isFavorite={isFavorite} onToggleFavorite={handleToggleFavorite} />
          )}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          ListEmptyComponent={empty}
          contentContainerStyle={[styles.listPad, { paddingBottom: 120 }]}
          keyboardShouldPersistTaps="handled"
        />
      )}

      <TakeawayCartBar hasBottomNav />
    </Screen>
  );
}

// Compact card, scaled to the screen width.
const PHOTO_H = s(140);

const styles = StyleSheet.create({
  header: { borderBottomWidth: 1, paddingHorizontal: 16, paddingVertical: 12 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  back: { padding: 6, marginLeft: -6, borderRadius: 999 },
  title: { fontSize: 18, fontWeight: "800", lineHeight: 22 },
  subtitle: { fontSize: 12 },
  search: { marginTop: 12, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, paddingHorizontal: 12 },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 14 },
  listPad: { paddingHorizontal: 12, paddingTop: 12 },
  error: { borderRadius: 12, padding: 16 },
  card: { overflow: "hidden", borderRadius: 16, borderWidth: 1, boxShadow: "0px 6px 24px -10px rgba(15,23,42,0.14)" },
  photo: { height: PHOTO_H, width: "100%", overflow: "hidden" },
  closed: { position: "absolute", left: 8, top: 8, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.7)", paddingHorizontal: 8, paddingVertical: 3 },
  closedText: { fontSize: 9, fontWeight: "700", letterSpacing: 1, color: "#ffffff" },
  bookmark: {
    position: "absolute",
    right: 8,
    top: 8,
    height: 30,
    width: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  dots: { position: "absolute", bottom: 8, right: 10, flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { height: 6, width: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.6)" },
  dotActive: { width: 16, backgroundColor: "#ffffff" },
  details: { paddingHorizontal: 12, paddingVertical: 10 },
  nameRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  name: { flex: 1, fontSize: fs(15), fontWeight: "800", letterSpacing: -0.3 },
  rating: { flexDirection: "row", alignItems: "center", gap: 3, borderRadius: 999, backgroundColor: "#15803d", paddingHorizontal: 8, paddingVertical: 2 },
  ratingText: { fontSize: fs(11), fontWeight: "800", color: "#ffffff" },
  newPill: { borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2 },
  newText: { fontSize: fs(9), fontWeight: "800", letterSpacing: 0.25 },
  metaRow: { marginTop: 3, flexDirection: "row", alignItems: "center", gap: 4 },
  meta: { fontSize: fs(11.5), fontWeight: "600" },
  offerRow: { marginTop: 6, flexDirection: "row", alignItems: "center", gap: 5 },
  offer: { fontSize: fs(11), fontWeight: "600" },
  pills: { marginTop: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 5 },
  pill: { flexDirection: "row", alignItems: "center", gap: 3, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  pillText: { fontSize: fs(10), fontWeight: "500" },
  empty: { alignItems: "center", justifyContent: "center", paddingVertical: 40, paddingHorizontal: 16 },
  emptyTitle: { marginTop: 12, fontSize: 20, fontWeight: "900", letterSpacing: -0.5, textAlign: "center" },
  emptyBody: { marginTop: 8, maxWidth: 320, fontSize: 14, lineHeight: 22, textAlign: "center" },
  pillLabel: { fontSize: 14, fontWeight: "700", color: "#ffffff" },
});
