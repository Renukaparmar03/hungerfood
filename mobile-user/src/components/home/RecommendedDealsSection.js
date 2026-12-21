// Port of components/user/home/RecommendedDealsSection.jsx: "Recommended with deals". Up to 5 cards
// per row (extra cards wrap to the next row); the grid scrolls sideways when 5 do not fit.
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { Star, Zap } from "lucide-react-native";
import { memo } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { tw } from "../../theme/tokens";
import { FOOD_IMAGES } from "../restaurant-cards";
import AppImage from "../ui/AppImage";
import Text from "../ui/Text";

const CARD_W = 112;
const GAP_X = 10;

// Restaurant-level deal label, e.g. "40% OFF up to ₹120" / "Flat ₹50 off".
function resolveDealLabel(restaurant) {
  if (typeof restaurant?.offer === "string" && restaurant.offer.trim()) {
    return restaurant.offer.trim();
  }
  const offers = Array.isArray(restaurant?.offers) ? restaurant.offers : [];
  const best = offers.reduce(
    (acc, o) => (!acc || Number(o.discountValue) > Number(acc.discountValue) ? o : acc),
    null,
  );
  if (best) {
    if (best.title) return best.title;
    const value = Number(best.discountValue) || 0;
    const isFlat = String(best.discountType || "").toUpperCase() === "FLAT";
    if (value > 0) return isFlat ? `Flat ₹${value} OFF` : `${value}% OFF`;
  }
  if (Number(restaurant?.discount) > 0) return `${restaurant.discount}% OFF`;
  return null;
}

function DealCard({ restaurant, index }) {
  const { isDark } = useTheme();
  const slug = restaurant.slug || String(restaurant.name || "").toLowerCase().replace(/\s+/g, "-");
  const rating = Number(restaurant.rating);
  const deal = resolveDealLabel(restaurant);
  const fallback = FOOD_IMAGES[index % FOOD_IMAGES.length];
  const image = restaurant.image || restaurant.images?.[0] || fallback;

  return (
    <Pressable onPress={() => router.push(`/restaurants/${slug}`)} style={styles.card}>
      <View style={[styles.media, { backgroundColor: isDark ? tw.gray800 : tw.gray100 }]}>
        <AppImage src={image} width={CARD_W} style={StyleSheet.absoluteFill} fallbackSrc={fallback} />
        {deal ? (
          <LinearGradient colors={["rgba(0,0,0,0.7)", "rgba(0,0,0,0)"]} style={styles.dealWrap}>
            <Text numberOfLines={2} style={styles.deal}>
              {deal}
            </Text>
          </LinearGradient>
        ) : null}
      </View>
      <View style={styles.rating}>
        {rating > 0 ? (
          <>
            <Star size={10} color="#ffffff" fill="#ffffff" />
            <Text style={styles.ratingText}>{rating.toFixed(1)}</Text>
          </>
        ) : (
          <Text style={styles.ratingText}>NEW</Text>
        )}
      </View>
      <Text numberOfLines={1} style={[styles.name, { color: isDark ? "#ffffff" : tw.gray900 }]}>
        {restaurant.name}
      </Text>
      <View style={styles.timeRow}>
        <Zap size={10} color={isDark ? "#05df72" : "#008236"} fill={isDark ? "#05df72" : "#008236"} />
        <Text style={[styles.time, { color: isDark ? "#05df72" : "#008236" }]}>
          {restaurant.deliveryTime || "20-25 mins"}
        </Text>
      </View>
    </Pressable>
  );
}

function RecommendedDealsSection({ restaurants }) {
  const { isDark } = useTheme();
  if (!Array.isArray(restaurants) || restaurants.length === 0) return null;
  const cols = Math.min(5, restaurants.length);
  return (
    <View style={styles.section}>
      <Text style={[styles.heading, { color: isDark ? tw.gray500 : tw.gray400 }]}>RECOMMENDED WITH DEALS</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <View style={[styles.grid, { width: cols * CARD_W + (cols - 1) * GAP_X }]}>
          {restaurants.map((restaurant, index) => (
            <DealCard
              key={`recommended-${restaurant.mongoId || restaurant.id || restaurant.slug || index}`}
              restaurant={restaurant}
              index={index}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

export default memo(RecommendedDealsSection);

const styles = StyleSheet.create({
  section: { paddingTop: 4, paddingBottom: 8 },
  heading: { fontSize: 12, fontWeight: "600", letterSpacing: 2.4, marginBottom: 12, paddingHorizontal: 16 },
  scroll: { paddingHorizontal: 16 },
  grid: { flexDirection: "row", flexWrap: "wrap", columnGap: GAP_X, rowGap: 12 },
  card: { width: CARD_W },
  media: { height: 88, borderRadius: 12, overflow: "hidden" },
  dealWrap: { position: "absolute", left: 0, right: 0, top: 0, paddingHorizontal: 6, paddingTop: 4, paddingBottom: 12 },
  deal: { fontSize: 9, fontWeight: "700", lineHeight: 11, color: "#ffffff" },
  rating: {
    marginTop: -10,
    marginLeft: 4,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    borderRadius: 999,
    backgroundColor: "#008236",
    paddingHorizontal: 6,
    paddingVertical: 1,
    boxShadow: "0px 1px 3px rgba(0,0,0,0.1), 0px 1px 2px -1px rgba(0,0,0,0.1)",
  },
  ratingText: { fontSize: 10, fontWeight: "700", color: "#ffffff" },
  name: { marginTop: 2, fontSize: 12, fontWeight: "600" },
  timeRow: { marginTop: 1, flexDirection: "row", alignItems: "center", gap: 2 },
  time: { fontSize: 10, fontWeight: "500" },
});
