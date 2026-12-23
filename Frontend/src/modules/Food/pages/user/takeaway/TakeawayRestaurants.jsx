import { useEffect, useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { motion, useReducedMotion } from "framer-motion"
import {
  ArrowLeft,
  BadgePercent,
  Bookmark,
  Leaf,
  RefreshCw,
  Search,
  Star,
  Zap,
} from "lucide-react"
import { toast } from "sonner"
import AnimatedPage from "@food/components/user/AnimatedPage"
import TakeawayCartBar from "@food/components/user/takeaway/TakeawayCartBar"
import { TakeawayEmptyIllustration } from "@food/components/user/takeaway/TakeawayUnavailableState"
import { takeawayAPI } from "@food/api"
import { useAppLocation } from "@food/hooks/useAppLocation"
import { useProfile } from "@food/context/ProfileContext"
import { foodImages } from "@food/constants/images"

const extractUrl = (entry) => (typeof entry === "string" ? entry : entry?.url || "")

function getRestaurantImages(r) {
  const list = []
  const covers = Array.isArray(r.coverImages) ? r.coverImages : []
  covers.forEach((img) => {
    const url = extractUrl(img)
    if (url && !list.includes(url)) list.push(url)
  })
  const profile = extractUrl(r.profileImage)
  if (profile && !list.includes(profile)) list.push(profile)
  return list.length > 0 ? list : [foodImages[0]]
}

function getOfferLabel(offer) {
  if (typeof offer === "string" && offer.trim()) return offer.trim()
  if (offer && typeof offer === "object") {
    if (typeof offer.title === "string" && offer.title.trim()) return offer.title.trim()
    const val = Number(offer.discountValue) || 0
    if (val > 0) {
      return String(offer.discountType || "").toUpperCase() === "FLAT"
        ? `Flat ₹${val} OFF`
        : `${val}% OFF`
    }
  }
  return ""
}

function getSlug(r) {
  return (
    r.slug ||
    String(r.restaurantName || r._id || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
  )
}

function TakeawayRestaurantCard({ r, index, isFavorite, onToggleFavorite, reduceMotion }) {
  const images = useMemo(() => getRestaurantImages(r), [r])
  const [activeSlide, setActiveSlide] = useState(0)
  const slug = getSlug(r)
  const favorite = typeof isFavorite === "function" ? isFavorite(slug) : false
  const rating = Number(r.rating) || 0
  const offerLabel = getOfferLabel(r.offer)
  const cuisinesText = Array.isArray(r.cuisines) ? r.cuisines.slice(0, 3).join(", ") : ""

  useEffect(() => {
    if (images.length <= 1) return undefined
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % images.length)
    }, 4000)
    return () => clearInterval(timer)
  }, [images.length])

  const handleBookmark = (e) => {
    e.preventDefault()
    e.stopPropagation()
    onToggleFavorite(r, slug, favorite, images[0])
  }

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.05, 0.3), ease: "easeOut" }}
      whileTap={reduceMotion ? undefined : { scale: 0.985 }}
    >
      <Link
        to={`/food/user/takeaway/${r._id}`}
        className={`group block overflow-hidden rounded-[22px] border border-gray-100 bg-white shadow-[0_6px_24px_-10px_rgba(15,23,42,0.14)] transition-all duration-300 hover:shadow-[0_12px_30px_-10px_rgba(15,23,42,0.2)] dark:border-zinc-800 dark:bg-[#1a1a1a] ${
          r.isOpen ? "" : "opacity-80"
        }`}
      >
        {/* Top photo carousel */}
        <div className="relative h-48 sm:h-52 w-full overflow-hidden bg-gray-100 dark:bg-zinc-800">
          <img
            src={images[activeSlide] || images[0]}
            alt={r.restaurantName || "Restaurant"}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            onError={(e) => {
              e.currentTarget.onerror = null
              e.currentTarget.src = foodImages[index % foodImages.length]
            }}
          />

          {/* Subtle bottom gradient for carousel dots */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/45 via-black/15 to-transparent" />

          {/* Status badge when closed */}
          {!r.isOpen && (
            <span className="absolute left-3 top-3 rounded-full bg-black/70 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-sm">
              Closed
            </span>
          )}

          {/* Bookmark button */}
          <button
            type="button"
            onClick={handleBookmark}
            aria-label={favorite ? "Remove bookmark" : "Save restaurant"}
            className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition hover:bg-black/50 active:scale-90"
          >
            <Bookmark
              className={`h-4 w-4 ${favorite ? "fill-white text-white" : "text-white"}`}
              strokeWidth={2.2}
            />
          </button>

          {/* Carousel dots */}
          {images.length > 1 && (
            <div className="absolute bottom-2.5 right-3 flex items-center gap-1">
              {images.slice(0, 6).map((_, dotIdx) => (
                <button
                  key={dotIdx}
                  type="button"
                  aria-label={`Photo ${dotIdx + 1}`}
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setActiveSlide(dotIdx)
                  }}
                  className={`h-1.5 rounded-full transition-all ${
                    activeSlide === dotIdx ? "w-4 bg-white" : "w-1.5 bg-white/60"
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Details below image */}
        <div className="p-3.5 sm:p-4">
          {/* Row 1: Name + Green pill rating */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="min-w-0 truncate text-[17px] sm:text-lg font-extrabold leading-snug tracking-tight text-gray-900 dark:text-white">
              {r.restaurantName}
            </h2>
            {rating > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#15803d] px-2.5 py-0.5 text-xs font-extrabold text-white shadow-sm">
                <Star className="h-3 w-3 fill-white text-white" />
                {rating.toFixed(1)}
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                New
              </span>
            )}
          </div>

          {/* Row 2: Prep time | Distance */}
          <p className="mt-1 flex items-center gap-1 text-[12.5px] font-semibold text-[#15803d] dark:text-emerald-400">
            <Zap className="h-3.5 w-3.5 shrink-0 fill-current" />
            <span>~{r.avgPrepMinutes} min prep</span>
            {r.distanceKm !== null && r.distanceKm !== undefined && (
              <>
                <span className="text-[#15803d]/50 dark:text-emerald-400/50">|</span>
                <span>{r.distanceKm} km</span>
              </>
            )}
          </p>

          {/* Row 3: Offer / Zero delivery fee */}
          <div className="mt-2 flex items-center gap-2 text-[12px] font-semibold text-gray-700 dark:text-gray-300">
            {offerLabel ? (
              <>
                <span className="inline-flex min-w-0 items-center gap-1 truncate">
                  <BadgePercent className="h-4 w-4 shrink-0 fill-blue-600 text-white dark:fill-blue-500" />
                  <span className="truncate">{offerLabel}</span>
                </span>
                <span className="text-gray-300 dark:text-zinc-700">|</span>
                <span className="shrink-0 text-amber-700 dark:text-amber-400">No delivery fee</span>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-gray-600 dark:text-gray-300">
                <BadgePercent className="h-4 w-4 shrink-0 fill-blue-600 text-white dark:fill-blue-500" />
                <span>₹0 Delivery Fee · Self Pickup</span>
              </span>
            )}
          </div>

          {/* Row 4: Pure Veg pill or cuisines pill */}
          {(r.pureVegRestaurant || cuisinesText || !r.isOpen) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {r.pureVegRestaurant && (
                <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-semibold text-gray-700 dark:bg-zinc-800 dark:text-gray-200">
                  <Leaf className="h-3 w-3 fill-emerald-600 text-emerald-600 dark:fill-emerald-400 dark:text-emerald-400" />
                  Pure Veg restaurant
                </span>
              )}
              {!r.pureVegRestaurant && cuisinesText && (
                <span className="inline-flex max-w-full items-center truncate rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-medium text-gray-600 dark:bg-zinc-800 dark:text-gray-300">
                  {cuisinesText}
                </span>
              )}
              {!r.isOpen && (
                <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">
                  Closed now · View menu
                </span>
              )}
            </div>
          )}
        </div>
      </Link>
    </motion.div>
  )
}

export default function TakeawayRestaurants() {
  const navigate = useNavigate()
  const reduceMotion = useReducedMotion()
  const { location, zoneId } = useAppLocation()
  const { isFavorite, addFavorite, removeFavorite } = useProfile()
  const [restaurants, setRestaurants] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")

  const lat = location?.latitude
  const lng = location?.longitude

  useEffect(() => {
    let alive = true
    setLoading(true)
    takeawayAPI
      .listRestaurants({ lat, lng, zoneId })
      .then((res) => {
        if (!alive) return
        setRestaurants(res?.data?.data?.restaurants || [])
        setError("")
      })
      .catch((err) => alive && setError(err?.response?.data?.message || "Could not load take away restaurants"))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [lat, lng, zoneId])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return restaurants
    return restaurants.filter(
      (r) =>
        String(r.restaurantName || "").toLowerCase().includes(q) ||
        (r.cuisines || []).some((c) => String(c).toLowerCase().includes(q)),
    )
  }, [restaurants, search])

  const handleToggleFavorite = (r, slug, favorite, image) => {
    if (favorite) {
      removeFavorite(slug)
      toast.success("Removed from bookmarks")
    } else {
      addFavorite({
        slug,
        name: r.restaurantName,
        cuisine: (r.cuisines || []).slice(0, 2).join(", "),
        rating: Number(r.rating) || 0,
        deliveryTime: `${r.avgPrepMinutes} min prep`,
        distance: r.distanceKm != null ? `${r.distanceKm} km` : "",
        image,
      })
      toast.success("Saved to bookmarks")
    }
  }

  return (
    <AnimatedPage className="min-h-screen bg-[#f5f5f7] dark:bg-[#0a0a0a] pb-40 md:pb-28">
      <div className="sticky top-0 md:top-20 z-20 bg-white/95 dark:bg-[#141414]/95 backdrop-blur-md border-b border-gray-100 dark:border-zinc-800 px-4 py-3">
        <div className="max-w-7xl mx-auto">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/food/user/", { replace: true })}
              aria-label="Back"
              className="p-1.5 -ml-1.5 rounded-full text-gray-800 dark:text-gray-100 hover:bg-gray-100 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold text-gray-900 dark:text-white leading-tight">Take Away</h1>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Order online, pick it up yourself. No delivery fee.
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-gray-100 dark:bg-zinc-800 px-3 py-2">
            <Search className="h-4 w-4 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search restaurant or cuisine"
              className="w-full bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 outline-none"
            />
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 pt-4">
        {loading && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="overflow-hidden rounded-[22px] bg-white dark:bg-[#1a1a1a] border border-gray-100 dark:border-zinc-800"
              >
                <div className="h-48 w-full bg-gray-200 dark:bg-zinc-800 animate-pulse" />
                <div className="p-4 space-y-2.5">
                  <div className="h-5 w-2/3 rounded bg-gray-200 dark:bg-zinc-800 animate-pulse" />
                  <div className="h-3.5 w-1/3 rounded bg-gray-100 dark:bg-zinc-800 animate-pulse" />
                  <div className="h-3.5 w-1/2 rounded bg-gray-100 dark:bg-zinc-800 animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <p className="rounded-xl bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        {!loading && !error && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center text-center py-10 px-4">
            <TakeawayEmptyIllustration className="w-56 sm:w-64 h-auto" />
            <h2 className="mt-3 text-xl sm:text-2xl font-black tracking-tight text-[#1f1a24] dark:text-white">
              No Restaurants{" "}
              <span className="text-[#c2185b] dark:text-[#F76208]">Yet!</span>
            </h2>
            <p className="mt-2 max-w-xs text-sm leading-relaxed text-[#6b6572] dark:text-gray-400">
              {search.trim()
                ? "No take away spots match your search. Try a different name or cuisine."
                : "We're working on adding amazing self-pickup restaurants near you."}
            </p>
            <button
              type="button"
              onClick={() => (search.trim() ? setSearch("") : window.location.reload())}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#c2185b] to-[#a31452] dark:from-[#F76208] dark:to-[#ea580c] px-7 py-3 text-sm font-bold text-white shadow-[0_10px_22px_-6px_rgba(194,24,91,0.45)] transition hover:brightness-105 active:scale-95"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={2.4} />
              {search.trim() ? "Clear Search" : "Try Again"}
            </button>
          </div>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filtered.map((r, idx) => (
              <TakeawayRestaurantCard
                key={r._id}
                r={r}
                index={idx}
                isFavorite={isFavorite}
                onToggleFavorite={handleToggleFavorite}
                reduceMotion={reduceMotion}
              />
            ))}
          </div>
        )}
      </div>

      {/* Floating Take Away Cart Bar (matching StickyCartCard) */}
      <TakeawayCartBar hasBottomNav />
    </AnimatedPage>
  )
}
