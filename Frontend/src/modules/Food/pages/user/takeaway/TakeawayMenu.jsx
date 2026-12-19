import { useEffect, useMemo, useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { AnimatePresence, motion } from "framer-motion"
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
} from "lucide-react"
import { toast } from "sonner"
import AnimatedPage from "@food/components/user/AnimatedPage"
import AdminOffBadge from "@food/components/user/AdminOffBadge"
import ItemOptionsSheet, { itemNeedsOptions } from "@food/components/user/ItemOptionsSheet"
import TakeawayCartBar from "@food/components/user/takeaway/TakeawayCartBar"
import TakeawayUnavailableState from "@food/components/user/takeaway/TakeawayUnavailableState"
import { restaurantAPI, takeawayAPI } from "@food/api"
import { API_BASE_URL } from "@food/api/config"
import { extractImages, normalizeImageUrl } from "@food/utils/common"
import { buildCartLineId, getAdminPercentOff, getFoodDisplayPrice, getFoodVariants } from "@food/utils/foodVariants"
import { buildToppingsKey, getToppingsTotal, toOrderToppings } from "@food/utils/foodToppings"
import { takeawayCartActions, useTakeawayCart } from "@food/utils/takeawayCart"
import { useProfile } from "@food/context/ProfileContext"
import { foodImages } from "@food/constants/images"

const BACKEND_ORIGIN = API_BASE_URL.replace(/\/api(\/v\d+)?\/?$/, "")
const toArray = (v) => (Array.isArray(v) ? v : [])
const extractUrl = (entry) => (typeof entry === "string" ? entry : entry?.url || "")

function getCoverImage(r) {
  const covers = toArray(r?.coverImages)
  for (const c of covers) {
    const url = extractUrl(c)
    if (url) return url
  }
  return extractUrl(r?.profileImage) || foodImages[0]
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
    r?.slug ||
    String(r?.restaurantName || r?._id || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
  )
}

function isFeaturedItem(item) {
  return Boolean(
    item?.isRecommended ||
      item?.recommended ||
      item?.isPopular ||
      item?.popular ||
      item?.isBestseller ||
      item?.bestseller,
  )
}

function normalizeItem(item = {}) {
  const foodType = String(item.foodType || "").toLowerCase()
  const image =
    extractImages([item.image, item.imageUrl, item.photo, item.images, item.image?.url], BACKEND_ORIGIN)[0] ||
    normalizeImageUrl(item.image || "", BACKEND_ORIGIN)
  const price = getFoodDisplayPrice(item)
  const adminPrice = Number(item.adminPrice) > 0 ? Number(item.adminPrice) : null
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
  }
}

function flattenMenu(rawSections) {
  return toArray(rawSections)
    .map((section, i) => {
      const direct = toArray(section.items)
      const nested = toArray(section.subsections).flatMap((s) => toArray(s.items))
      return {
        id: String(section.id || section._id || `s${i}`),
        name: section.name || section.title || "Menu",
        items: [...direct, ...nested].map(normalizeItem).filter((it) => it.isAvailable),
      }
    })
    .filter((s) => s.items.length > 0)
}

function VegDot({ isVeg, size = "md" }) {
  const box = size === "sm" ? "h-3.5 w-3.5 border" : "h-4 w-4 border-2"
  const dot = size === "sm" ? "h-1.5 w-1.5" : "h-1.5 w-1.5"
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-[4px] bg-white/95 shadow-sm ${box} ${
        isVeg ? "border-green-600" : "border-red-600"
      }`}
      title={isVeg ? "Vegetarian" : "Non-vegetarian"}
    >
      <span className={`rounded-full ${dot} ${isVeg ? "bg-green-600" : "bg-red-600"}`} />
    </span>
  )
}

function DishDetailSheet({ item, restaurantName, isOpen: shopOpen, onClose, onConfirmDirect, onOpenOptions }) {
  const [qty, setQty] = useState(1)

  useEffect(() => {
    if (item) setQty(1)
  }, [item])

  useEffect(() => {
    if (!item) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener("keydown", onKey)
    }
  }, [item, onClose])

  const hasOptions = item ? itemNeedsOptions(item) : false

  return (
    <AnimatePresence>
      {item && (
        <>
          <motion.div
            key="dish-detail-backdrop"
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-[10010]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            key="dish-detail-sheet"
            role="dialog"
            aria-modal="true"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            className="fixed bottom-0 left-0 right-0 md:mx-auto md:max-w-lg md:bottom-6 md:rounded-3xl z-[10011] bg-white dark:bg-[#1a1a1a] rounded-t-3xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
          >
            <div className="relative h-52 sm:h-60 w-full bg-gray-100 dark:bg-zinc-800 shrink-0">
              <img
                src={item.image || foodImages[0]}
                alt={item.name}
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.currentTarget.onerror = null
                  e.currentTarget.src = foodImages[0]
                }}
              />
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm hover:bg-black/70 transition"
              >
                <X className="h-5 w-5" />
              </button>
              <div className="absolute left-3 top-3 flex items-center gap-1.5">
                <VegDot isVeg={item.isVeg} />
                {item.isRecommended && (
                  <span className="inline-flex items-center rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-[#3c0f3d] shadow">
                    Bestseller
                  </span>
                )}
                {item.isSpicy && (
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white shadow">
                    <Flame className="h-2.5 w-2.5 fill-white" /> Spicy
                  </span>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-extrabold text-gray-900 dark:text-white leading-snug">{item.name}</h3>
                  {restaurantName && (
                    <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mt-0.5">{restaurantName}</p>
                  )}
                </div>
                <div className="text-right shrink-0">
                  {item.adminOffPercent > 0 && (
                    <span className="block text-xs text-gray-400 line-through">₹{Math.round(item.adminPrice)}</span>
                  )}
                  <span className="text-lg font-extrabold text-gray-900 dark:text-white">
                    {item.variants.length > 0 ? "From " : ""}₹{Math.round(item.price)}
                  </span>
                </div>
              </div>

              <AdminOffBadge percent={item.adminOffPercent} />

              {item.description ? (
                <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300 pt-1">{item.description}</p>
              ) : (
                <p className="text-xs text-gray-400 dark:text-gray-500 pt-1">Prepared fresh for self pickup.</p>
              )}

              {hasOptions && (
                <p className="pt-1 text-xs font-semibold text-primary">
                  Customisable — choose size/options or toppings next
                </p>
              )}
            </div>

            <div className="flex items-center gap-3 p-4 pb-[max(env(safe-area-inset-bottom,0px),16px)] border-t border-gray-100 dark:border-zinc-800 shrink-0">
              {!hasOptions && (
                <div className="inline-flex h-11 items-center gap-2 rounded-full border border-primary bg-primary/5 dark:bg-primary/15 px-2 shrink-0">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-primary hover:bg-primary/10"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="min-w-[16px] text-center text-sm font-extrabold text-primary">{qty}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => setQty((q) => q + 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-primary hover:bg-primary/10"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={!shopOpen}
                onClick={() => {
                  if (!shopOpen) return
                  if (hasOptions) {
                    const target = item
                    onClose()
                    onOpenOptions(target)
                  } else {
                    onConfirmDirect(item, qty)
                    onClose()
                  }
                }}
                className="flex h-11 flex-1 items-center justify-between rounded-full bg-primary px-5 text-sm font-bold text-white shadow-md transition hover:brightness-105 active:scale-[0.98] disabled:bg-gray-300 disabled:text-gray-600 disabled:cursor-not-allowed"
              >
                <span>{!shopOpen ? "Currently closed" : hasOptions ? "Choose options" : "Add to cart"}</span>
                <span>₹{Math.round(item.price * (hasOptions ? 1 : qty))}</span>
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

export default function TakeawayMenu() {
  const { restaurantId } = useParams()
  const navigate = useNavigate()
  const cart = useTakeawayCart()
  const { isFavorite, addFavorite, removeFavorite } = useProfile()
  const sectionRefs = useRef({})

  const [restaurant, setRestaurant] = useState(null)
  const [sections, setSections] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  // Interactive UI state
  const [searchQuery, setSearchQuery] = useState("")
  const [dietFilter, setDietFilter] = useState("all") // "all" | "veg" | "non-veg"
  const [onlyRecommended, setOnlyRecommended] = useState(false)
  const [sortBy, setSortBy] = useState(null) // null | "low" | "high"
  const [activeCategory, setActiveCategory] = useState("all")
  const [collapsedSections, setCollapsedSections] = useState(() => new Set())

  // Bottom sheets
  const [optionsItem, setOptionsItem] = useState(null)
  const [detailItem, setDetailItem] = useState(null)
  const [showMenuSheet, setShowMenuSheet] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([
      takeawayAPI.listRestaurants({}),
      restaurantAPI.getMenuByRestaurantId(restaurantId, { noCache: true }),
    ])
      .then(([listRes, menuRes]) => {
        if (!alive) return
        const found = (listRes?.data?.data?.restaurants || []).find((r) => String(r._id) === String(restaurantId))
        if (!found) {
          setError("This restaurant is not offering take away right now.")
          return
        }
        setRestaurant(found)
        setSections(flattenMenu(menuRes?.data?.data?.menu?.sections))
        setError("")
      })
      .catch((err) => alive && setError(err?.response?.data?.message || "Could not load the menu"))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [restaurantId])

  const linesByItem = useMemo(() => {
    const map = new Map()
    cart.items.forEach((l) => map.set(l.itemId, (map.get(l.itemId) || 0) + l.quantity))
    return map
  }, [cart.items])

  const itemLines = (itemId) => cart.items.filter((l) => l.itemId === itemId)

  const addLine = (item, variant = null, toppings = [], count = 1) => {
    if (!restaurant) return
    const toppingsKey = buildToppingsKey(toppings)
    const lineId = buildCartLineId(item.id, variant?.id || "", toppingsKey)
    const base = variant ? Number(variant.price) : Number(item.price)
    const toppingsTotal = getToppingsTotal(toppings)
    const price = base + toppingsTotal
    let res = { ok: true }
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
      )
      if (!res.ok) break
    }
    if (!res.ok) {
      toast.error(
        `Your take away cart has items from ${res.current?.name}. Clear it to order from ${restaurant.restaurantName}.`,
        {
          action: {
            label: "Clear cart",
            onClick: () => {
              takeawayCartActions.clear()
              toast.success("Cart cleared. Add the item again.")
            },
          },
        },
      )
    }
  }

  const onAddClick = (item) => {
    if (!restaurant?.isOpen) {
      toast.error("Restaurant is closed right now")
      return
    }
    if (itemNeedsOptions(item)) setOptionsItem(item)
    else addLine(item)
  }

  // Filtering + sorting
  const filterAndSort = (items) => {
    const q = searchQuery.trim().toLowerCase()
    let list = items.filter((item) => {
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) return false
      if (dietFilter === "veg" && !item.isVeg) return false
      if (dietFilter === "non-veg" && item.isVeg) return false
      if (onlyRecommended && !item.isRecommended) return false
      return true
    })
    if (sortBy === "low") list = [...list].sort((a, b) => a.price - b.price)
    if (sortBy === "high") list = [...list].sort((a, b) => b.price - a.price)
    return list
  }

  const recommendedItems = useMemo(() => {
    const seen = new Set()
    const out = []
    sections.forEach((s) => {
      s.items.forEach((it) => {
        if (it.isRecommended && !seen.has(it.id)) {
          seen.add(it.id)
          out.push(it)
        }
      })
    })
    return out
  }, [sections])

  const filteredSections = useMemo(() => {
    return sections
      .map((s) => ({ ...s, items: filterAndSort(s.items) }))
      .filter((s) => s.items.length > 0)
  }, [sections, searchQuery, dietFilter, onlyRecommended, sortBy])

  const totalDishes = useMemo(
    () => sections.reduce((sum, s) => sum + s.items.length, 0),
    [sections],
  )

  const toggleSection = (id) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const jumpToSection = (id) => {
    setActiveCategory(id)
    setShowMenuSheet(false)
    if (id === "all") {
      window.scrollTo({ top: 0, behavior: "smooth" })
      return
    }
    setCollapsedSections((prev) => {
      const next = new Set(prev)
      next.delete(id)
      return next
    })
    requestAnimationFrame(() => {
      const el = sectionRefs.current[id]
      if (el) {
        const y = el.getBoundingClientRect().top + window.scrollY - 120
        window.scrollTo({ top: Math.max(0, y), behavior: "smooth" })
      }
    })
  }

  const handleBookmark = () => {
    if (!restaurant) return
    const slug = getSlug(restaurant)
    if (isFavorite(slug)) {
      removeFavorite(slug)
      toast.success("Removed from bookmarks")
    } else {
      addFavorite({
        slug,
        name: restaurant.restaurantName,
        cuisine: (restaurant.cuisines || []).slice(0, 2).join(", "),
        rating: Number(restaurant.rating) || 0,
        deliveryTime: `${restaurant.avgPrepMinutes} min prep`,
        distance: restaurant.distanceKm != null ? `${restaurant.distanceKm} km` : "",
        image: getCoverImage(restaurant),
      })
      toast.success("Saved to bookmarks")
    }
  }

  const handleShare = async () => {
    if (!restaurant) return
    const url = window.location.href
    const shareData = {
      title: restaurant.restaurantName,
      text: `Order Take Away from ${restaurant.restaurantName} — zero delivery fee!`,
      url,
    }
    try {
      if (navigator.share) {
        await navigator.share(shareData)
        return
      }
    } catch (err) {
      if (err?.name === "AbortError") return
    }
    try {
      await navigator.clipboard.writeText(url)
      toast.success("Link copied to clipboard")
    } catch {
      toast.error("Could not copy link")
    }
  }

  if (loading) {
    return (
      <AnimatedPage className="min-h-screen bg-[#f5f5f7] dark:bg-[#0a0a0a] pb-24">
        <div className="h-48 sm:h-56 w-full bg-gray-200 dark:bg-zinc-800 animate-pulse" />
        <div className="max-w-7xl mx-auto px-4 -mt-8 space-y-4">
          <div className="h-36 rounded-3xl bg-white dark:bg-[#1a1a1a] animate-pulse shadow-sm" />
          <div className="h-10 rounded-full bg-white dark:bg-[#1a1a1a] animate-pulse" />
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-52 rounded-2xl bg-white dark:bg-[#1a1a1a] animate-pulse" />
            ))}
          </div>
        </div>
      </AnimatedPage>
    )
  }

  if (error || !restaurant) {
    return <TakeawayUnavailableState error={error} />
  }

  const coverImage = getCoverImage(restaurant)
  const slug = getSlug(restaurant)
  const favorite = isFavorite(slug)
  const rating = Number(restaurant.rating) || 0
  const totalRatings = Number(restaurant.totalRatings) || 0
  const offerLabel = getOfferLabel(restaurant.offer)
  const cuisines = toArray(restaurant.cuisines).slice(0, 3).join(" · ")
  const addressText = [restaurant.addressLine1, restaurant.area, restaurant.city].filter(Boolean).join(", ")
  const hasActiveFilters = Boolean(searchQuery.trim() || dietFilter !== "all" || onlyRecommended || sortBy)
  const cartVisible = cart.itemCount > 0 && String(cart.restaurant?.id) === String(restaurant._id)

  const renderGridCard = (item) => {
    const qty = linesByItem.get(item.id) || 0
    const lines = itemLines(item.id)
    const hasOptions = itemNeedsOptions(item)
    return (
      <div
        key={item.id}
        className="group flex flex-col overflow-hidden rounded-2xl border border-gray-100 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] shadow-[0_4px_16px_-8px_rgba(15,23,42,0.12)] transition-shadow hover:shadow-[0_10px_26px_-8px_rgba(15,23,42,0.2)]"
      >
        <button
          type="button"
          onClick={() => setDetailItem(item)}
          className="relative aspect-[4/3] w-full overflow-hidden bg-gray-100 dark:bg-zinc-800 text-left"
        >
          <img
            src={item.image || foodImages[0]}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            onError={(e) => {
              e.currentTarget.onerror = null
              e.currentTarget.src = foodImages[0]
            }}
          />
          <span className="absolute left-2 top-2">
            <VegDot isVeg={item.isVeg} />
          </span>
          {(item.isRecommended || item.isSpicy) && (
            <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-full bg-black/65 px-2 py-0.5 text-[9px] font-bold text-white backdrop-blur-sm">
              {item.isSpicy ? (
                <>
                  <Flame className="h-2.5 w-2.5 fill-orange-400 text-orange-400" /> Spicy
                </>
              ) : (
                <>Popular</>
              )}
            </span>
          )}
        </button>

        <div className="flex flex-1 flex-col p-2.5 sm:p-3">
          <button type="button" onClick={() => setDetailItem(item)} className="text-left">
            <p className="text-[13px] sm:text-sm font-bold leading-snug text-gray-900 dark:text-white line-clamp-2">
              {item.name}
            </p>
            {item.isRecommended && (
              <div className="mt-1 flex items-center gap-1.5">
                <span className="h-1 w-10 rounded-full bg-gray-200 dark:bg-zinc-700 overflow-hidden">
                  <span className="block h-full w-3/4 bg-primary" />
                </span>
                <span className="text-[9px] font-semibold text-gray-500 dark:text-gray-400">Highly reordered</span>
              </div>
            )}
            {item.description && (
              <p className="mt-0.5 text-[11px] leading-tight text-gray-500 dark:text-gray-400 line-clamp-2">
                {item.description}
              </p>
            )}
          </button>

          <AdminOffBadge percent={item.adminOffPercent} className="mt-1.5" />

          <div className="mt-auto flex items-end justify-between gap-1.5 pt-2.5">
            <div className="min-w-0">
              <div className="flex items-baseline gap-1 flex-wrap">
                <p className="text-[13px] sm:text-sm font-extrabold text-gray-900 dark:text-white">
                  {item.variants.length > 0 && (
                    <span className="mr-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-400">From</span>
                  )}
                  ₹{Math.round(item.price)}
                </p>
                {item.adminOffPercent > 0 && (
                  <span className="text-[10px] text-gray-400 line-through">₹{Math.round(item.adminPrice)}</span>
                )}
              </div>
              {hasOptions && (
                <span className="block text-[9px] font-medium text-gray-400 dark:text-gray-500 leading-tight">
                  Customisable
                </span>
              )}
            </div>

            {qty > 0 && !hasOptions && lines[0] ? (
              <div className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary bg-primary/5 dark:bg-primary/15 px-1.5 py-0.5">
                <button
                  type="button"
                  aria-label="Remove one"
                  onClick={() => takeawayCartActions.setQuantity(lines[0].lineId, lines[0].quantity - 1)}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-primary hover:bg-primary/10 active:scale-90"
                >
                  <Minus className="h-3.5 w-3.5" strokeWidth={2.6} />
                </button>
                <span className="min-w-[14px] text-center text-xs font-extrabold text-primary">{qty}</span>
                <button
                  type="button"
                  aria-label="Add one"
                  onClick={() => onAddClick(item)}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-primary hover:bg-primary/10 active:scale-90"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2.6} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onAddClick(item)}
                className="shrink-0 rounded-full border border-primary bg-white dark:bg-[#1a1a1a] px-3 py-1 text-[11px] font-extrabold text-primary shadow-sm transition hover:bg-primary hover:text-white active:scale-95"
              >
                ADD{qty > 0 ? ` (${qty})` : ""}
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <AnimatedPage
      className={`min-h-screen bg-[#f5f5f7] dark:bg-[#0a0a0a] pb-32 ${
        !restaurant.isOpen ? "grayscale-[35%]" : ""
      }`}
    >
      {/* Hero Banner with Floating Controls */}
      <div className="relative h-48 sm:h-56 md:h-64 w-full overflow-hidden bg-zinc-900">
        <img
          src={coverImage}
          alt={restaurant.restaurantName}
          className="h-full w-full object-cover"
          onError={(e) => {
            e.currentTarget.onerror = null
            e.currentTarget.src = foodImages[0]
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/55 via-black/20 to-black/75" />

        {/* Floating top action bar */}
        <div className="absolute inset-x-0 top-0 z-10 px-4 pt-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate("/food/user/takeaway", { replace: true })}
              aria-label="Back"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow-md backdrop-blur-md transition hover:bg-white active:scale-90 dark:bg-black/60 dark:text-white"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBookmark}
                aria-label={favorite ? "Remove bookmark" : "Bookmark restaurant"}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow-md backdrop-blur-md transition hover:bg-white active:scale-90 dark:bg-black/60 dark:text-white"
              >
                <Bookmark className={`h-4.5 w-4.5 ${favorite ? "fill-primary text-primary" : ""}`} />
              </button>
              <button
                type="button"
                onClick={handleShare}
                aria-label="Share restaurant"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow-md backdrop-blur-md transition hover:bg-white active:scale-90 dark:bg-black/60 dark:text-white"
              >
                <Share2 className="h-4.5 w-4.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Overlapping Restaurant Summary Card (popular-app style) */}
      <div className="relative z-10 max-w-7xl mx-auto px-4 -mt-10">
        <div className="overflow-hidden rounded-3xl border border-gray-100 dark:border-zinc-800 bg-white dark:bg-[#1a1a1a] shadow-[0_16px_38px_-14px_rgba(15,23,42,0.2)]">
          <div className="h-1 w-full bg-gradient-to-r from-primary via-[#9b4d81] to-primary" />
          <div className="p-4 sm:p-5">
            {/* Kicker badges */}
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary">
                <ShoppingBag className="h-3 w-3" /> Self Pickup
              </span>
              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                <Zap className="h-2.5 w-2.5 fill-current" /> Zero Delivery Fee
              </span>
              {restaurant.pureVegRestaurant && (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-50 dark:bg-green-900/25 px-2 py-0.5 text-[10px] font-bold text-green-700 dark:text-green-400">
                  <Leaf className="h-2.5 w-2.5 fill-current" /> Pure Veg
                </span>
              )}
            </div>

            {/* Name + Rating pill */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-gray-900 dark:text-white leading-tight">
                  {restaurant.restaurantName}
                </h1>
                {cuisines && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs sm:text-sm font-medium text-gray-600 dark:text-gray-300 truncate">
                    <Utensils className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                    <span className="truncate">{cuisines}</span>
                  </p>
                )}
              </div>

              <div className="flex flex-col items-end shrink-0">
                {rating > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#15803d] px-2.5 py-1 text-xs font-extrabold text-white shadow-sm">
                    <Star className="h-3 w-3 fill-white" />
                    {rating.toFixed(1)}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-500/15 px-2.5 py-1 text-[10px] font-extrabold uppercase text-emerald-700 dark:text-emerald-400">
                    New
                  </span>
                )}
                {totalRatings > 0 && (
                  <span className="mt-1 text-[10px] font-medium text-gray-500 dark:text-gray-400">
                    {totalRatings.toLocaleString()}+ ratings
                  </span>
                )}
              </div>
            </div>

            {/* 3-stat quick metrics bar */}
            <div className="mt-3.5 grid grid-cols-3 divide-x divide-gray-100 dark:divide-zinc-800 rounded-2xl bg-gray-50 dark:bg-zinc-900/70 py-2.5 px-1">
              <div className="flex flex-col items-center justify-center px-2 text-center">
                <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white">
                  <Clock className="h-3.5 w-3.5 text-primary" />~{restaurant.avgPrepMinutes}m
                </span>
                <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">Prep time</span>
              </div>
              <div className="flex flex-col items-center justify-center px-2 text-center">
                <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white">
                  <MapPin className="h-3.5 w-3.5 text-primary" />
                  {restaurant.distanceKm != null ? `${restaurant.distanceKm} km` : "Pickup"}
                </span>
                <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">Distance</span>
              </div>
              <div className="flex flex-col items-center justify-center px-2 text-center">
                <span
                  className={`inline-flex items-center gap-1 text-xs sm:text-sm font-extrabold ${
                    restaurant.isOpen ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      restaurant.isOpen ? "bg-emerald-500 animate-pulse" : "bg-rose-500"
                    }`}
                  />
                  {restaurant.isOpen ? "Open" : "Closed"}
                </span>
                <span className="text-[10px] font-medium text-gray-500 dark:text-gray-400">
                  {restaurant.closingTime && restaurant.isOpen ? `Till ${restaurant.closingTime}` : "Status"}
                </span>
              </div>
            </div>

            {addressText && (
              <p className="mt-2.5 flex items-center gap-1.5 text-[11px] sm:text-xs text-gray-500 dark:text-gray-400 truncate">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                <span className="truncate">{addressText}</span>
              </p>
            )}

            {/* Search bar inside top summary card */}
            <div className="mt-3 flex items-center gap-2 rounded-full border border-gray-200/80 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900 px-3.5 py-2 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 transition">
              <Search className="h-4 w-4 text-gray-400 shrink-0" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search in ${restaurant.restaurantName}...`}
                className="w-full bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-400 outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery("")}
                  className="rounded-full p-0.5 text-gray-400 hover:bg-gray-200 dark:hover:bg-zinc-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Closed banner */}
        {!restaurant.isOpen && (
          <div className="mt-3 rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
            This restaurant is closed right now. You can still browse the menu.
          </div>
        )}

        {/* Offer & Self-pickup perks strip */}
        <div className="mt-3 flex gap-2.5 overflow-x-auto scrollbar-hide pb-0.5">
          {offerLabel && (
            <div className="flex shrink-0 items-center gap-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
                <BadgePercent className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 whitespace-nowrap">
                  {offerLabel}
                </p>
                <p className="text-[10px] font-medium text-emerald-700/80 dark:text-emerald-400/80 whitespace-nowrap">
                  Restaurant special offer
                </p>
              </div>
            </div>
          )}
          <div className="flex shrink-0 items-center gap-2.5 rounded-2xl border border-primary/15 bg-white dark:bg-[#1a1a1a] px-3.5 py-2.5 shadow-sm">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Zap className="h-4 w-4 fill-current" />
            </span>
            <div>
              <p className="text-xs font-extrabold text-gray-900 dark:text-white whitespace-nowrap">
                ₹0 Delivery Fee
              </p>
              <p className="text-[10px] font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap">
                Order ahead &amp; collect fresh
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Sticky Filters + Category Tabs */}
      <div className="sticky top-0 z-20 mt-4 border-y border-gray-200/80 dark:border-zinc-800 bg-white/95 dark:bg-[#141414]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 py-2.5 space-y-2.5">
          {/* Filter pills row */}
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
            <button
              type="button"
              onClick={() => setDietFilter((p) => (p === "veg" ? "all" : "veg"))}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                dietFilter === "veg"
                  ? "border-green-600 bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                  : "border-gray-200 dark:border-zinc-700 bg-white dark:bg-[#1a1a1a] text-gray-700 dark:text-gray-300"
              }`}
            >
              <VegDot isVeg size="sm" /> Veg
            </button>

            {!restaurant.pureVegRestaurant && (
              <button
                type="button"
                onClick={() => setDietFilter((p) => (p === "non-veg" ? "all" : "non-veg"))}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                  dietFilter === "non-veg"
                    ? "border-red-600 bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                    : "border-gray-200 dark:border-zinc-700 bg-white dark:bg-[#1a1a1a] text-gray-700 dark:text-gray-300"
                }`}
              >
                <VegDot isVeg={false} size="sm" /> Non-Veg
              </button>
            )}

            {recommendedItems.length > 0 && (
              <button
                type="button"
                onClick={() => setOnlyRecommended((p) => !p)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition ${
                  onlyRecommended
                    ? "border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                    : "border-gray-200 dark:border-zinc-700 bg-white dark:bg-[#1a1a1a] text-gray-700 dark:text-gray-300"
                }`}
              >
                Bestsellers
              </button>
            )}

            <button
              type="button"
              onClick={() => setSortBy((p) => (p === null ? "low" : p === "low" ? "high" : null))}
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition ${
                sortBy
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-gray-200 dark:border-zinc-700 bg-white dark:bg-[#1a1a1a] text-gray-700 dark:text-gray-300"
              }`}
            >
              <ArrowUpDown className="h-3 w-3" />
              {sortBy === "low" ? "Price: Low → High" : sortBy === "high" ? "Price: High → Low" : "Sort"}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("")
                  setDietFilter("all")
                  setOnlyRecommended(false)
                  setSortBy(null)
                }}
                className="shrink-0 px-2 py-1 text-xs font-bold text-primary hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          {/* Horizontal Category Jump Tabs */}
          {sections.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide pt-0.5">
              <button
                type="button"
                onClick={() => jumpToSection("all")}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition ${
                  activeCategory === "all"
                    ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                    : "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-gray-300 hover:bg-gray-200"
                }`}
              >
                All ({totalDishes})
              </button>
              {sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => jumpToSection(s.id)}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold transition whitespace-nowrap ${
                    activeCategory === s.id
                      ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                      : "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-gray-300 hover:bg-gray-200"
                  }`}
                >
                  {s.name} ({s.items.length})
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4">
        {/* Featured / Recommended Horizontal Shelf */}
        {!hasActiveFilters && recommendedItems.length > 0 && (
          <section className="pt-5">
            <div className="mb-3 flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-gray-900 dark:text-white">
                Top Picks for You
              </h2>
              <span className="h-px flex-1 bg-gray-200/80 dark:bg-zinc-800" />
            </div>
            <div className="flex gap-3 overflow-x-auto scrollbar-hide pb-1">
              {recommendedItems.slice(0, 10).map((item) => (
                <div key={`rec-${item.id}`} className="w-[168px] sm:w-[190px] shrink-0 flex">
                  <div className="w-full">{renderGridCard(item)}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Empty state */}
        {filteredSections.length === 0 && (
          <div className="py-16 text-center text-gray-500 dark:text-gray-400">
            <UtensilsCrossed className="mx-auto mb-3 h-9 w-9 text-gray-300 dark:text-zinc-700" />
            <p className="font-semibold text-gray-700 dark:text-gray-200">
              {hasActiveFilters ? "No dishes match your filters" : "No items available."}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("")
                  setDietFilter("all")
                  setOnlyRecommended(false)
                  setSortBy(null)
                }}
                className="mt-3 rounded-full bg-primary px-4 py-1.5 text-xs font-bold text-white"
              >
                Reset filters
              </button>
            )}
          </div>
        )}

        {/* Category Sections (Collapsible Accordion + Grid Cards) */}
        {filteredSections.map((section) => {
          const isCollapsed = collapsedSections.has(section.id) && !hasActiveFilters
          return (
            <section
              key={section.id}
              ref={(el) => {
                if (el) sectionRefs.current[section.id] = el
              }}
              className="pt-6"
            >
              <button
                type="button"
                onClick={() => toggleSection(section.id)}
                className="mb-3 flex w-full items-center gap-2 text-left"
              >
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-gray-900 dark:text-white">
                  {section.name}
                </h2>
                <span className="rounded-full bg-gray-200/80 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-bold text-gray-600 dark:text-gray-300">
                  {section.items.length}
                </span>
                <span className="h-px flex-1 bg-gray-200/80 dark:bg-zinc-800" />
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-gray-500 transition-transform duration-200 ${
                    isCollapsed ? "-rotate-90" : ""
                  }`}
                />
              </button>

              {!isCollapsed && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                  {section.items.map((item) => renderGridCard(item))}
                </div>
              )}
            </section>
          )
        })}
      </div>

      {/* Floating MENU Jump Button */}
      {sections.length > 1 && (
        <button
          type="button"
          onClick={() => setShowMenuSheet(true)}
          className={`fixed right-4 z-30 inline-flex items-center gap-1.5 rounded-full bg-gray-900 dark:bg-white px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider text-white dark:text-gray-900 shadow-[0_10px_28px_-6px_rgba(0,0,0,0.45)] transition hover:scale-105 active:scale-95 ${
            cartVisible ? "bottom-28" : "bottom-6"
          }`}
        >
          <UtensilsCrossed className="h-3.5 w-3.5" />
          Menu
        </button>
      )}

      {/* Floating Take Away Cart Bar (matching StickyCartCard) */}
      {cartVisible && <TakeawayCartBar onMenuClick={() => setShowMenuSheet(true)} />}

      {/* Menu Category Jump Bottom Sheet */}
      <AnimatePresence>
        {showMenuSheet && (
          <>
            <motion.div
              key="menu-sheet-backdrop"
              className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-[10010]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowMenuSheet(false)}
            />
            <motion.div
              key="menu-sheet"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
              className="fixed bottom-0 left-0 right-0 md:mx-auto md:max-w-md md:bottom-6 md:rounded-3xl z-[10011] bg-white dark:bg-[#1a1a1a] rounded-t-3xl shadow-2xl overflow-hidden max-h-[70vh] flex flex-col"
            >
              <div className="flex justify-center pt-3 pb-1 shrink-0">
                <span className="h-1.5 w-12 rounded-full bg-gray-300 dark:bg-zinc-700" />
              </div>
              <div className="flex items-center justify-between px-4 pb-3 border-b border-gray-100 dark:border-zinc-800">
                <h3 className="text-base font-extrabold text-gray-900 dark:text-white">Menu Categories</h3>
                <button
                  type="button"
                  onClick={() => setShowMenuSheet(false)}
                  className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100 dark:hover:bg-zinc-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="flex-1 overflow-y-auto divide-y divide-gray-100 dark:divide-zinc-800 pb-[max(env(safe-area-inset-bottom,0px),12px)]">
                {sections.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => jumpToSection(s.id)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-zinc-800/60 transition"
                    >
                      <span
                        className={`text-sm font-semibold ${
                          activeCategory === s.id ? "text-primary font-extrabold" : "text-gray-800 dark:text-gray-100"
                        }`}
                      >
                        {s.name}
                      </span>
                      <span className="rounded-full bg-gray-100 dark:bg-zinc-800 px-2.5 py-0.5 text-xs font-bold text-gray-600 dark:text-gray-300">
                        {s.items.length}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Dish Detail Bottom Sheet */}
      <DishDetailSheet
        item={detailItem}
        restaurantName={restaurant.restaurantName}
        isOpen={restaurant.isOpen}
        onClose={() => setDetailItem(null)}
        onConfirmDirect={(item, count) => addLine(item, null, [], count)}
        onOpenOptions={(item) => setOptionsItem(item)}
      />

      {/* Variants & Toppings Bottom Sheet (Under250 style) */}
      <ItemOptionsSheet
        item={optionsItem}
        restaurantName={restaurant.restaurantName}
        onClose={() => setOptionsItem(null)}
        onConfirm={(variant, toppings) => {
          addLine(optionsItem, variant, toppings)
          setOptionsItem(null)
        }}
      />
    </AnimatedPage>
  )
}
