import { Link, useNavigate } from "react-router-dom"
import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import { ChevronRight, Clock, Flame, Store, Zap } from "lucide-react"
import { foodImages } from "@food/constants/images"
import { useRescueDeals, rescueCountdown, RESCUE_DEALS_PATH } from "./useRescueDeals"

function itemsTitle(items = []) {
  if (!items.length) return "Today's special"
  const first = `${items[0].quantity > 1 ? `${items[0].quantity}× ` : ""}${items[0].name}`
  return items.length > 1 ? `${first} + ${items.length - 1} more` : first
}

function secondsLeft(until, now) {
  if (!until) return Infinity
  return Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000))
}

const listVariants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
}

const cardVariants = {
  hidden: { opacity: 0, y: 24, scale: 0.94 },
  show: { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 260, damping: 22 } },
  exit: { opacity: 0, scale: 0.85, x: -20, transition: { duration: 0.25 } },
}

function SaleCard({ deal, now, index, onGrab, reduceMotion }) {
  const image = deal.items?.find((i) => i.image)?.image || foodImages[index % foodImages.length]
  const isHub = deal.source === "hub"
  // Every deal has a countdown; sale-round deals restart it when it runs out (hook rolls it)
  const timer = rescueCountdown(deal.offerEndsAt, now)
  const urgent = Boolean(timer) && secondsLeft(deal.offerEndsAt, now) <= 60
  const veg = (deal.items || []).every((i) => i.isVeg !== false)

  return (
    <motion.div
      layout
      variants={cardVariants}
      exit="exit"
      whileHover={reduceMotion ? undefined : { y: -4 }}
      whileTap={{ scale: 0.97 }}
      className="group w-[200px] sm:w-[220px] shrink-0 overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm transition-shadow hover:shadow-lg dark:border-orange-900/40 dark:bg-[#1a1a1a]"
    >
      <button type="button" onClick={() => onGrab(deal)} className="block w-full text-left">
        <div className="relative h-[110px] overflow-hidden bg-gray-100 dark:bg-gray-800">
          <img
            src={image}
            alt={itemsTitle(deal.items)}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-110"
            onError={(e) => {
              e.currentTarget.onerror = null
              e.currentTarget.src = foodImages[index % foodImages.length]
            }}
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />

          {deal.discountPercent ? (
            <motion.span
              initial={{ scale: 0, rotate: -12 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 400, damping: 14, delay: 0.25 + index * 0.08 }}
              className="sale-shine absolute left-2 top-2 overflow-hidden rounded-md bg-gradient-to-r from-red-600 to-orange-500 px-1.5 py-0.5 text-[10px] font-black text-white shadow"
            >
              {deal.discountPercent}% OFF
            </motion.span>
          ) : null}

          {timer ? (
            <motion.span
              animate={urgent && !reduceMotion ? { scale: [1, 1.08, 1] } : undefined}
              transition={urgent ? { duration: 0.9, repeat: Infinity } : undefined}
              className={`absolute right-2 top-2 flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-white ${urgent ? "bg-red-600" : "bg-black/75"}`}
            >
              <Clock className="h-3 w-3" />{timer}
            </motion.span>
          ) : isHub ? (
            <span className="absolute right-2 top-2 rounded-md bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">Limited stock</span>
          ) : null}
        </div>

        <div className="p-2.5">
          <p className="flex items-center gap-1.5 truncate text-sm font-bold text-gray-900 dark:text-white">
            <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-sm border ${veg ? "border-green-600 bg-green-500" : "border-red-600 bg-red-500"}`} />
            <span className="truncate">{itemsTitle(deal.items)}</span>
          </p>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-gray-500">
            <Store className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {deal.restaurantName || "Nearby restaurant"}
              {deal.distanceKm != null ? ` · ${deal.distanceKm} km` : ""}
            </span>
          </p>
          <div className="mt-2 flex items-end justify-between gap-2">
            <div>
              <span className="text-base font-black text-gray-900 dark:text-white">₹{deal.price}</span>
              {deal.originalPrice ? <span className="ml-1 text-xs text-gray-400 line-through">₹{deal.originalPrice}</span> : null}
              <span className="block text-[10px] text-gray-500">+ ₹{deal.deliveryFee || 0} delivery</span>
            </div>
            <span className="sale-shine relative flex items-center gap-1 overflow-hidden rounded-lg bg-gradient-to-r from-red-600 to-orange-500 px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-orange-500/30">
              <Zap className="h-3 w-3 fill-white" /> Grab
            </span>
          </div>
        </div>
      </button>
    </motion.div>
  )
}

/**
 * Home page row "Food on High Sale": discounted food from nearby orders that were cancelled
 * after pickup, plus hub stock (internally: Food Rescue). Hidden when there is nothing to buy.
 */
export default function RescueDealsSection() {
  const navigate = useNavigate()
  const reduceMotion = useReducedMotion()
  const { live, all, now } = useRescueDeals()

  const openDeal = (deal) => navigate(`${RESCUE_DEALS_PATH}?deal=${encodeURIComponent(deal.id)}`)

  return (
    <AnimatePresence>
      {all.length > 0 && (
        <motion.section
          key="high-sale"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className="pt-4 pb-2"
        >
          {/* Shine sweep used by the discount badge and Grab button */}
          <style>{`
            .sale-shine::after {
              content: "";
              position: absolute;
              inset: 0;
              background: linear-gradient(110deg, transparent 30%, rgba(255,255,255,0.55) 50%, transparent 70%);
              transform: translateX(-120%);
              animation: sale-shine 2.8s ease-in-out infinite;
            }
            @keyframes sale-shine {
              0%, 55% { transform: translateX(-120%); }
              100% { transform: translateX(120%); }
            }
            @media (prefers-reduced-motion: reduce) {
              .sale-shine::after { animation: none; }
            }
          `}</style>

          <div className="mb-3 flex items-center justify-between px-4">
            <div className="min-w-0">
              <h2 className="flex items-center gap-1.5 text-lg font-black tracking-tight text-gray-900 dark:text-white sm:text-xl">
                <motion.span
                  animate={reduceMotion ? undefined : { rotate: [-8, 8, -8], scale: [1, 1.15, 1] }}
                  transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
                  className="inline-flex"
                >
                  <Flame className="h-5 w-5 fill-orange-500 text-red-600" />
                </motion.span>
                <span className="bg-gradient-to-r from-red-600 to-orange-500 bg-clip-text text-transparent">Food on High Sale</span>
                {live.length ? (
                  <span className="relative ml-1 inline-flex items-center gap-1 rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-white">
                    <span className="relative flex h-1.5 w-1.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                      <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
                    </span>
                    Live
                  </span>
                ) : null}
              </h2>
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 sm:text-sm">Freshly made, nearby, at a big discount. Grab it before it's gone!</p>
            </div>
            <Link to={RESCUE_DEALS_PATH} className="flex shrink-0 items-center text-xs font-semibold text-primary hover:underline">
              See all <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <motion.div
            variants={listVariants}
            initial="hidden"
            animate="show"
            className="flex gap-3 overflow-x-auto px-4 pb-2 pt-1 scrollbar-hide"
          >
            <AnimatePresence>
              {all.map((deal, i) => (
                <SaleCard key={deal.id} deal={deal} now={now} index={i} onGrab={openDeal} reduceMotion={reduceMotion} />
              ))}
            </AnimatePresence>
          </motion.div>
        </motion.section>
      )}
    </AnimatePresence>
  )
}
