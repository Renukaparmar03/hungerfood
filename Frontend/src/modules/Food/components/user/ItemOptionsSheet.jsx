import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, X } from "lucide-react";
import AdminOffBadge from "@food/components/user/AdminOffBadge";
import { foodImages } from "@food/constants/images";
import { getAdminPercentOff } from "@food/utils/foodVariants";
import {
  getAvailableFoodToppings,
  getToppingsTotal,
  hasFoodToppings,
  resolveSelectedToppings,
} from "@food/utils/foodToppings";

/** True when the dish needs a choice (size/option and/or toppings) before it can go in the cart. */
export const itemNeedsOptions = (item) =>
  (Array.isArray(item?.variants) && item.variants.length > 0) || hasFoodToppings(item);

const sellingPrice = (variant) => Number(variant?.finalPrice ?? variant?.price) || 0;

function SheetBody({ item, restaurantName, onConfirm, onClose }) {
  const variants = Array.isArray(item.variants) ? item.variants : [];
  const toppings = getAvailableFoodToppings(item);
  const [variantId, setVariantId] = useState(variants[0]?.id || "");
  const [toppingIds, setToppingIds] = useState([]);

  const variant = variants.find((v) => String(v.id) === String(variantId)) || variants[0] || null;
  const chosenToppings = resolveSelectedToppings(item, toppingIds);
  const basePrice = variant ? sellingPrice(variant) : Number(item.finalPrice ?? item.price) || 0;
  const total = basePrice + getToppingsTotal(chosenToppings);

  const toggleTopping = (id) => {
    const key = String(id);
    setToppingIds((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  };

  return (
    <div className="flex flex-col max-h-[85vh]">
      {/* Drag handle */}
      <div className="flex justify-center pt-3 pb-1 shrink-0">
        <span className="h-1.5 w-12 rounded-full bg-gray-300 dark:bg-zinc-700" />
      </div>

      {/* Header */}
      <div className="flex items-center gap-3 px-4 pb-3 pt-1.5 border-b border-gray-100 dark:border-zinc-800 shrink-0">
        <img
          src={item.image || foodImages[0]}
          alt=""
          className="h-14 w-14 rounded-xl object-cover bg-gray-100 dark:bg-zinc-800 shrink-0"
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = foodImages[0];
          }}
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-bold text-gray-900 dark:text-white line-clamp-2 leading-snug">
            {item.name}
          </h3>
          <p className="text-[13px] text-gray-500 dark:text-gray-400 truncate">
            {restaurantName ? `${restaurantName} · ` : ""}
            Customise your order
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-zinc-800 dark:hover:text-white transition"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Scrollable options */}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        {variants.length > 0 && (
          <section className="px-4 pt-3 pb-2">
            <p className="text-[12px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Choose an option
            </p>
            <ul className="mt-1 divide-y divide-gray-100 dark:divide-zinc-800">
              {variants.map((option) => {
                const selected = String(option.id) === String(variant?.id);
                const price = sellingPrice(option);
                const adminOff = getAdminPercentOff(option.adminPrice, price);
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      onClick={() => setVariantId(option.id)}
                      className="flex w-full items-center justify-between gap-3 py-3 text-left"
                      aria-pressed={selected}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2 transition ${
                            selected ? "border-primary" : "border-gray-300 dark:border-zinc-600"
                          }`}
                        >
                          {selected && <span className="h-2.5 w-2.5 rounded-full bg-primary" />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[15px] font-semibold text-gray-900 dark:text-gray-100">
                            {option.name}
                          </span>
                          <AdminOffBadge percent={adminOff} className="mt-0.5" />
                        </span>
                      </span>
                      <span className="text-[14px] font-semibold text-gray-800 dark:text-gray-200 whitespace-nowrap">
                        {adminOff > 0 && (
                          <span className="mr-1.5 text-gray-400 line-through font-normal">
                            ₹{Math.round(option.adminPrice)}
                          </span>
                        )}
                        ₹{Math.round(price)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {toppings.length > 0 && (
          <section className="px-4 pt-3 pb-2">
            <p className="text-[12px] font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Add toppings
            </p>
            <ul className="mt-1 divide-y divide-gray-100 dark:divide-zinc-800">
              {toppings.map((topping) => {
                const selected = toppingIds.includes(String(topping.id));
                return (
                  <li key={topping.id}>
                    <button
                      type="button"
                      onClick={() => toggleTopping(topping.id)}
                      className="flex w-full items-center justify-between gap-3 py-3 text-left"
                      aria-pressed={selected}
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border-2 transition ${
                            selected
                              ? "border-primary bg-primary text-white"
                              : "border-gray-300 dark:border-zinc-600"
                          }`}
                        >
                          {selected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        </span>
                        <span className="text-[15px] font-medium text-gray-900 dark:text-gray-100 truncate">
                          {topping.name}
                        </span>
                      </span>
                      <span className="text-[14px] font-medium text-gray-700 dark:text-gray-300 whitespace-nowrap">
                        {topping.price > 0 ? `+ ₹${Math.round(topping.price)}` : "Free"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {/* Footer CTA */}
      <div className="p-4 pb-[max(env(safe-area-inset-bottom,0px),16px)] border-t border-gray-100 dark:border-zinc-800 shrink-0">
        <button
          type="button"
          onClick={() => onConfirm(variant, chosenToppings)}
          className="flex w-full h-12 items-center justify-between rounded-xl bg-primary px-5 text-white font-bold shadow-md hover:brightness-105 active:scale-[0.98] transition"
        >
          <span>Add to cart</span>
          <span>₹{Math.round(total)}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Animated bottom sheet (matching Under250's spring slide-up pattern) shown when "ADD"
 * is tapped on a dish that has sizes/options and/or toppings.
 */
export default function ItemOptionsSheet({ item, restaurantName, onConfirm, onClose }) {
  const isOpen = Boolean(item);

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="item-options-backdrop"
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px] z-[10020]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
          />
          <motion.div
            key="item-options-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={item.name}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            className="fixed bottom-0 left-0 right-0 md:mx-auto md:max-w-xl md:bottom-6 md:rounded-3xl z-[10021] bg-white dark:bg-[#1a1a1a] rounded-t-3xl shadow-2xl border border-gray-100 dark:border-zinc-800 overflow-hidden"
          >
            <SheetBody
              key={item.id}
              item={item}
              restaurantName={restaurantName}
              onConfirm={onConfirm}
              onClose={onClose}
            />
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
