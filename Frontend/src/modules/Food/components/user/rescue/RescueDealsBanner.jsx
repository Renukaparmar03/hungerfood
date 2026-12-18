import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { motion } from "framer-motion"
import { ChevronRight, Flame, X } from "lucide-react"
import { useRescueDeals, rescueCountdown, RESCUE_DEALS_PATH } from "./useRescueDeals"

/**
 * Food Rescue strip for customers: floats above the bottom navigation while discounted food
 * from a nearby cancelled order (or hub stock) can be bought. Always mounted so the offer
 * toast's View button ('openRescueDeals') can open the deals page from any screen; `visible`
 * controls whether the strip itself shows (Home has its own Food Rescue section instead).
 */
export default function RescueDealsBanner({ visible = true }) {
  const navigate = useNavigate()
  const { live, hub, all, now, offerTick } = useRescueDeals()
  const [dismissedKey, setDismissedKey] = useState("")

  useEffect(() => {
    const onOpen = (e) => {
      const id = e?.detail?.id
      navigate(id ? `${RESCUE_DEALS_PATH}?deal=${encodeURIComponent(id)}` : RESCUE_DEALS_PATH)
    }
    window.addEventListener("openRescueDeals", onOpen)
    return () => window.removeEventListener("openRescueDeals", onOpen)
  }, [navigate])

  // A new offer brings the strip back even if it was hidden
  useEffect(() => {
    if (offerTick) setDismissedKey("")
  }, [offerTick])

  const key = all.map((d) => d.id).join(",")
  if (!visible || !all.length || dismissedKey === key) return null

  const top = all[0]
  const cheapest = Math.min(...all.map((d) => Number(d.price) || 0))
  const timer = live[0] ? rescueCountdown(live[0].offerEndsAt, now) : ""
  const title = live.length
    ? `${live.length === 1 ? "A meal" : `${live.length} meals`} nearby at up to ${top.discountPercent || 0}% off`
    : `${hub.length} sale ${hub.length === 1 ? "item" : "items"} available`

  return (
    <div
      className="fixed inset-x-0 z-[45] px-3 md:bottom-6 md:left-auto md:right-6 md:w-[380px] md:px-0"
      style={{ bottom: "calc(84px + max(env(safe-area-inset-bottom, 0px), 10px))" }}
    >
      <motion.div
        key={key}
        initial={{ opacity: 0, y: 40, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 24 }}
        className="relative flex items-center gap-3 rounded-2xl bg-gradient-to-r from-red-600 to-orange-500 p-3 pr-9 text-white shadow-[0_10px_30px_rgba(249,115,22,0.45)]"
      >
        <button
          type="button"
          onClick={() => navigate(RESCUE_DEALS_PATH)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20">
            <motion.span
              animate={{ rotate: [-8, 8, -8], scale: [1, 1.15, 1] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
              className="inline-flex"
            >
              <Flame className="h-5 w-5 fill-white/40" />
            </motion.span>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-white/80">
              Food on High Sale{timer ? ` · ends in ${timer}` : ""}
            </span>
            <span className="block truncate text-sm font-bold">{title}</span>
            <span className="block truncate text-xs text-white/90">From ₹{cheapest} · tap to grab before it's gone</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0" />
        </button>
        <button
          type="button"
          aria-label="Hide"
          onClick={() => setDismissedKey(key)}
          className="absolute right-2 top-2 rounded-full p-1 text-white/80 hover:bg-white/20"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </motion.div>
    </div>
  )
}
