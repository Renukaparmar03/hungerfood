import { useState } from "react";
import { Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@food/components/ui/dialog";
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

function SheetBody({ item, restaurantName, onConfirm }) {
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
    <div className="flex flex-col">
      <div className="flex items-center gap-3 p-4 pr-12 border-b border-gray-100 dark:border-gray-800">
        <img
          src={item.image}
          alt=""
          className="h-14 w-14 rounded-xl object-cover bg-gray-100"
          onError={(e) => {
            e.currentTarget.src = foodImages[0];
          }}
        />
        <div className="min-w-0">
          <DialogTitle className="text-[16px] font-bold text-gray-900 dark:text-white line-clamp-2">
            {item.name}
          </DialogTitle>
          <DialogDescription className="text-[13px] text-gray-500">
            {restaurantName ? `${restaurantName} · ` : ""}
            Customise your order
          </DialogDescription>
        </div>
      </div>

      <div className="max-h-[55vh] overflow-y-auto">
        {variants.length > 0 && (
          <section className="px-4 pt-3 pb-2">
            <p className="text-[13px] font-bold uppercase tracking-wide text-gray-500">Choose an option</p>
            <ul className="mt-1 divide-y divide-gray-100 dark:divide-gray-800">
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
                          className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2 ${
                            selected ? "border-primary" : "border-gray-300"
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
            <p className="text-[13px] font-bold uppercase tracking-wide text-gray-500">Add toppings</p>
            <ul className="mt-1 divide-y divide-gray-100 dark:divide-gray-800">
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
                          className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border-2 ${
                            selected ? "border-primary bg-primary text-white" : "border-gray-300"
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

      <div className="p-4 border-t border-gray-100 dark:border-gray-800">
        <button
          type="button"
          onClick={() => onConfirm(variant, chosenToppings)}
          className="flex w-full h-12 items-center justify-between rounded-xl bg-primary px-5 text-white font-bold hover:brightness-105 active:scale-[0.99] transition"
        >
          <span>Add to cart</span>
          <span>₹{Math.round(total)}</span>
        </button>
      </div>
    </div>
  );
}

/**
 * Bottom-sheet style dialog shown when "+" is tapped on a dish that has sizes/options
 * and/or toppings. The dish is only added once the customer confirms here.
 * `item.variants[]` entries may carry `finalPrice` (post-discount); `item.toppings[]` as served by the API.
 */
export default function ItemOptionsSheet({ item, restaurantName, onConfirm, onClose }) {
  return (
    <Dialog open={Boolean(item)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="w-[min(calc(100vw-2rem),26rem)] p-0 overflow-hidden bg-white dark:bg-[#1a1a1a]">
        {item && (
          <SheetBody
            key={item.id}
            item={item}
            restaurantName={restaurantName}
            onConfirm={onConfirm}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
