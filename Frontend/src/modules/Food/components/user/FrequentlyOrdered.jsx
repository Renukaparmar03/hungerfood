// "Frequently ordered together": pairs of dishes customers order in one go. The backend sends only
// item ids and counts; names, images and prices come from the menu already on screen.
import { useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "framer-motion"
import { ChevronRight, Minus, Plus, X } from "lucide-react"
import { restaurantAPI } from "@food/api"
import { getDefaultFoodVariant, getFoodVariants } from "@food/utils/foodVariants"
import { hasFoodToppings } from "@food/utils/foodToppings"

const RUPEE = "\u20B9"
const countLabel = (count) => (count >= 10 ? Math.floor(count / 10) * 10 : count)
const needsPicker = (item) => hasFoodToppings(item) || getFoodVariants(item).length > 1

function ItemImage({ src, alt, className }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return <div className={`bg-gray-100 dark:bg-gray-800 ${className}`} />
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} className={`object-cover ${className}`} />
}

function VegMark({ isVeg }) {
  return (
    <span className={`w-3.5 h-3.5 border-2 rounded-sm flex items-center justify-center flex-shrink-0 ${isVeg ? "border-green-600" : "border-red-600"}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${isVeg ? "bg-green-600" : "bg-red-600"}`} />
    </span>
  )
}

export default function FrequentlyOrdered({
  restaurantId,
  menuSections,
  isAllowed,
  getDiscountAmount,
  disabled,
  getQuantity,
  getTotalQuantity,
  onSetQuantity,
  onPickOptions,
}) {
  const [loaded, setLoaded] = useState({ id: null, combos: [] })
  const [openKey, setOpenKey] = useState(null)

  useEffect(() => {
    if (!restaurantId) return undefined
    let cancelled = false
    restaurantAPI
      .getFrequentlyOrdered(restaurantId)
      .then((res) => {
        if (!cancelled) setLoaded({ id: restaurantId, combos: res?.data?.data?.combos || [] })
      })
      .catch(() => {}) // Optional section: the menu works without it.
    return () => {
      cancelled = true
    }
  }, [restaurantId])

  const itemsById = useMemo(() => {
    const map = new Map()
    ;(menuSections || []).forEach((section) => {
      ;[...(section.items || []), ...(section.subsections || []).flatMap((sub) => sub.items || [])].forEach((item) =>
        map.set(String(item.id), item),
      )
    })
    return map
  }, [menuSections])

  if (loaded.id !== restaurantId) return null
  const combos = loaded.combos
    .map((combo) => ({
      key: combo.itemIds.join("+"),
      customerCount: combo.customerCount,
      items: combo.itemIds.map((id) => itemsById.get(String(id))).filter((item) => item && item.isAvailable !== false),
    }))
    .filter((combo) => combo.items.length === 2 && combo.items.every(isAllowed))
  if (combos.length === 0) return null

  const open = combos.find((combo) => combo.key === openKey) || null

  // What one unit costs when added with its default variant (same maths as the cart).
  const unitPrice = (item) => {
    const price = Number(getDefaultFoodVariant(item)?.price ?? item.price) || 0
    return Math.max(0, Math.round(price - getDiscountAmount(item, price)))
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 md:px-8 lg:px-10 xl:px-12 pt-6">
      <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-3">Frequently ordered together</h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {combos.map((combo) => (
          <button
            key={combo.key}
            type="button"
            onClick={() => setOpenKey(combo.key)}
            className="w-60 flex-shrink-0 text-left rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#1a1a1a] overflow-hidden"
          >
            <div className="relative flex gap-0.5 h-24">
              {combo.items.map((item) => (
                <ItemImage key={item.id} src={item.image} alt={item.name} className="w-1/2 h-full" />
              ))}
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white dark:bg-[#1a1a1a] flex items-center justify-center shadow">
                <Plus className="h-4 w-4 text-gray-900 dark:text-white" />
              </span>
            </div>
            <div className="p-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5">
                <VegMark isVeg={combo.items.every((item) => item.foodType === "Veg")} />
                <span className="text-[11px] font-semibold text-gray-700 dark:text-gray-300 truncate">
                  Ordered by {countLabel(combo.customerCount)}+ customers
                </span>
              </div>
              <p className="text-sm text-gray-900 dark:text-white line-clamp-2 min-h-10">
                {combo.items[0].name} + {combo.items[1].name}
              </p>
              <div className="flex items-center justify-between">
                <span className="font-bold text-gray-900 dark:text-white">
                  {RUPEE}
                  {combo.items.reduce((sum, item) => sum + unitPrice(item), 0)}
                </span>
                <span className="flex items-center gap-0.5 text-xs font-semibold text-[var(--primary)] border border-[var(--primary)] rounded-lg px-2.5 py-1.5">
                  See items <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>
          </button>
        ))}
      </div>

      {createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                className="fixed inset-0 bg-black/40 z-[9999]"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setOpenKey(null)}
              />
              <motion.div
                className="fixed left-0 right-0 bottom-0 md:max-w-lg md:mx-auto z-[10000] bg-white dark:bg-[#1a1a1a] rounded-t-3xl p-4 space-y-4 max-h-[70vh] overflow-y-auto"
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", damping: 30, stiffness: 400 }}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white">Frequently ordered together</h3>
                  <button type="button" aria-label="Close" onClick={() => setOpenKey(null)}>
                    <X className="h-5 w-5 text-gray-500" />
                  </button>
                </div>
                {open.items.map((item) => {
                  const picker = needsPicker(item)
                  const quantity = picker ? getTotalQuantity(item) : getQuantity(item, getDefaultFoodVariant(item)?.id)
                  const add = (next, event) => {
                    if (!disabled) onSetQuantity(item, next, event)
                  }
                  return (
                    <div key={item.id} className="flex items-center gap-3">
                      <ItemImage src={item.image} alt={item.name} className="w-18 h-18 rounded-xl flex-shrink-0" />
                      <div className="flex-1 min-w-0 space-y-1">
                        <VegMark isVeg={item.foodType === "Veg"} />
                        <p className="text-sm font-semibold text-gray-900 dark:text-white line-clamp-2">{item.name}</p>
                        <p className="text-sm text-gray-900 dark:text-white">
                          {RUPEE}
                          {unitPrice(item)}
                        </p>
                      </div>
                      {!picker && quantity > 0 ? (
                        <div className="w-22 h-9 flex items-center justify-between px-2.5 rounded-lg border border-[var(--primary)] text-[var(--primary)]">
                          <button type="button" aria-label="Remove one" onClick={(e) => add(quantity - 1, e)}>
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="font-bold">{quantity}</span>
                          <button type="button" aria-label="Add one" onClick={(e) => add(quantity + 1, e)}>
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={(e) => {
                            if (!picker) return add(1, e)
                            setOpenKey(null)
                            return onPickOptions(item)
                          }}
                          className="w-22 h-9 rounded-lg border border-[var(--primary)] text-[var(--primary)] font-bold text-sm disabled:border-gray-300 disabled:text-gray-400"
                        >
                          {picker && quantity > 0 ? `ADD (${quantity})` : "ADD"}
                        </button>
                      )}
                    </div>
                  )
                })}
              </motion.div>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  )
}
