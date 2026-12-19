import { Link, useNavigate } from "react-router-dom";
import { ChevronRight, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import { takeawayCartActions, useTakeawayCart } from "@food/utils/takeawayCart";
import { foodImages } from "@food/constants/images";

const MAX_THUMBS = 2;

/**
 * Floating Take Away cart bar matching StickyCartCard: overlapping dish photos,
 * restaurant name, "Menu ›" pill, "N item | ₹total / Checkout" button and clear cart.
 */
export default function TakeawayCartBar({ hasBottomNav = false, onMenuClick }) {
  const cart = useTakeawayCart();
  const navigate = useNavigate();

  const items = Array.isArray(cart.items) ? cart.items : [];
  const itemCount = cart.itemCount || 0;
  const restaurantName = cart.restaurant?.name || "Restaurant";
  const restaurantId = cart.restaurant?.id;
  const totalPrice = Number(cart.subtotal) || 0;

  // One photo per dish (newest first), matching StickyCartCard
  const dishes = [];
  const seen = new Set();
  for (const item of [...items].reverse()) {
    const key = String(item?.itemId || item?.lineId || item?.name || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    dishes.push(item);
  }
  const thumbs = dishes.slice(0, MAX_THUMBS);
  const extra = dishes.length - thumbs.length;

  const handleClear = () => {
    if (window.confirm(`Remove all items from ${restaurantName} from your take away cart?`)) {
      takeawayCartActions.clear();
      toast.success("Take away cart cleared");
    }
  };

  const bottomClass = hasBottomNav
    ? "bottom-[calc(94px+max(env(safe-area-inset-bottom,0px),12px))] md:bottom-6"
    : "bottom-[max(env(safe-area-inset-bottom,0px),24px)] md:bottom-6";

  return (
    <AnimatePresence>
      {itemCount > 0 && (
        <motion.div
          key="takeaway-sticky-cart"
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ type: "spring", stiffness: 320, damping: 28 }}
          className={`fixed ${bottomClass} inset-x-0 z-40 px-3 pointer-events-none`}
        >
          <div className="pointer-events-auto mx-auto max-w-xl flex items-center gap-2.5 sm:gap-3 rounded-[22px] bg-white dark:bg-[#1a1a1a] p-2.5 sm:p-3 shadow-[0_8px_30px_rgba(0,0,0,0.16)] border border-gray-100 dark:border-zinc-800">
            {/* Dish photos: overlapping circles, then +N */}
            <div className="flex items-center shrink-0">
              {thumbs.map((item, i) => (
                <img
                  key={String(item.itemId || item.lineId || i)}
                  src={item.image || foodImages[i % foodImages.length]}
                  alt={item.name || ""}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = foodImages[0];
                  }}
                  className={`relative h-11 w-11 sm:h-12 sm:w-12 rounded-full object-cover bg-gray-100 dark:bg-zinc-800 border-2 border-white dark:border-[#1a1a1a] shadow-sm ${
                    i > 0 ? "-ml-4" : ""
                  }`}
                  style={{ zIndex: MAX_THUMBS - i + 1 }}
                />
              ))}
              {extra > 0 && (
                <span className="-ml-4 relative z-0 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full border-2 border-white dark:border-[#1a1a1a] bg-primary/10 text-[12px] font-bold text-primary shadow-sm">
                  +{extra}
                </span>
              )}
            </div>

            {/* Restaurant name & Menu button */}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] sm:text-[16px] font-bold text-gray-900 dark:text-white leading-tight">
                {restaurantName}
              </p>
              {onMenuClick ? (
                <button
                  type="button"
                  onClick={onMenuClick}
                  className="mt-1 inline-flex items-center gap-0.5 rounded-lg bg-primary/10 px-2.5 py-0.5 text-[12px] font-semibold text-primary hover:bg-primary/15 transition"
                >
                  Menu <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.5} />
                </button>
              ) : (
                <Link
                  to={`/food/user/takeaway/${restaurantId}`}
                  className="mt-1 inline-flex items-center gap-0.5 rounded-lg bg-primary/10 px-2.5 py-0.5 text-[12px] font-semibold text-primary hover:bg-primary/15 transition"
                >
                  Menu <ChevronRight className="h-3.5 w-3.5" strokeWidth={2.5} />
                </Link>
              )}
            </div>

            {/* Checkout CTA */}
            <button
              type="button"
              onClick={() => navigate("/food/user/takeaway/checkout")}
              className="shrink-0 rounded-2xl bg-primary hover:brightness-105 active:scale-[0.97] transition px-3.5 sm:px-5 py-1.5 sm:py-2 text-white text-center shadow-sm"
            >
              <span className="block text-[10px] sm:text-[12px] font-medium leading-tight opacity-95 whitespace-nowrap">
                {itemCount} {itemCount === 1 ? "item" : "items"} | ₹{Math.round(totalPrice)}
              </span>
              <span className="block text-[15px] sm:text-[17px] font-extrabold leading-tight">Checkout</span>
            </button>

            {/* Clear cart */}
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear take away cart"
              className="shrink-0 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-500/15 text-red-500 hover:bg-red-100 active:scale-95 transition"
            >
              <Trash2 className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
