import { Link } from "react-router-dom";
import { Star, Zap } from "lucide-react";
import { foodImages } from "@food/constants/images";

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
  const slug = restaurant.slug || String(restaurant.name || "").toLowerCase().replace(/\s+/g, "-");
  const rating = Number(restaurant.rating);
  const deal = resolveDealLabel(restaurant);
  const image =
    restaurant.image || restaurant.images?.[0] || foodImages[index % foodImages.length];

  return (
    <Link
      to={`/user/restaurants/${slug}`}
      className="block w-[112px] sm:w-[124px] shrink-0">
      <div className="relative h-[88px] sm:h-[96px] rounded-xl overflow-hidden bg-gray-100 dark:bg-gray-800">
        <img
          src={image}
          alt={restaurant.name}
          loading="lazy"
          className="h-full w-full object-cover"
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = foodImages[index % foodImages.length];
          }}
        />
        {deal && (
          <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent px-1.5 pt-1 pb-3">
            <p className="text-[9px] font-bold leading-tight text-white line-clamp-2">
              {deal}
            </p>
          </div>
        )}
      </div>
      <div className="relative -mt-2.5 ml-1 inline-flex items-center gap-0.5 rounded-full bg-green-700 px-1.5 py-px text-white shadow">
        {rating > 0 ? (
          <>
            <Star className="h-2.5 w-2.5 fill-white" />
            <span className="text-[10px] font-bold">{rating.toFixed(1)}</span>
          </>
        ) : (
          <span className="text-[10px] font-bold">NEW</span>
        )}
      </div>
      <p className="mt-0.5 text-xs font-semibold text-gray-900 dark:text-white truncate">
        {restaurant.name}
      </p>
      <p className="mt-px flex items-center gap-0.5 text-[10px] font-medium text-green-700 dark:text-green-400">
        <Zap className="h-2.5 w-2.5 fill-current" />
        {restaurant.deliveryTime || "20-25 mins"}
      </p>
    </Link>
  );
}

/** "Recommended with deals": 5 cards per row, extra cards wrap to the next row; scrolls sideways if 5 do not fit. */
export default function RecommendedDealsSection({ restaurants }) {
  if (!Array.isArray(restaurants) || restaurants.length === 0) return null;
  return (
    <section className="pt-1 sm:pt-2 pb-2">
      <h2 className="text-xs sm:text-sm lg:text-base font-semibold text-gray-400 dark:text-gray-500 tracking-[0.2em] uppercase mb-3 px-4">
        Recommended with deals
      </h2>
      <div className="overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div
          className="grid grid-cols-[repeat(var(--cols),112px)] sm:grid-cols-[repeat(var(--cols),124px)] gap-x-2.5 gap-y-3 w-max"
          style={{ "--cols": Math.min(5, restaurants.length) }}>
          {restaurants.map((restaurant, index) => (
            <DealCard
              key={`recommended-${restaurant.mongoId || restaurant.id || restaurant.slug || index}`}
              restaurant={restaurant}
              index={index}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
