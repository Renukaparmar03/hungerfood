import { useEffect, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { Plus, Minus } from "lucide-react";
import { toast } from "sonner";
import { getPublicFoods } from "@food/api";
import AdminOffBadge from "@food/components/user/AdminOffBadge";
import { buildCartLineId, getAdminPercentOff } from "@food/utils/foodVariants";
import { buildToppingsKey, getToppingsTotal, toOrderToppings } from "@food/utils/foodToppings";
import ItemOptionsSheet, { itemNeedsOptions } from "@food/components/user/ItemOptionsSheet";
import OptimizedImage from "@food/components/OptimizedImage";
import { useCart } from "@food/context/CartContext";
import { isModuleAuthenticated } from "@food/utils/auth";

export default function MealsUnderSection({ config, zoneId }) {
  const [foods, setFoods] = useState([]);
  const enabled = config?.enabled !== false;
  const priceLimit = Number(config?.priceLimit) || 200;
  const maxItems = Number(config?.maxItems) || 20;

  const navigate = useNavigate();
  const location = useLocation();
  const { addToCart, updateQuantity, getCartItem, cart } = useCart();
  const [optionsFood, setOptionsFood] = useState(null);

  useEffect(() => {
    // This home section is location-scoped. Never request a global price list
    // while the location provider is still resolving the active service zone.
    if (!enabled || !zoneId) {
      setFoods([]);
      return undefined;
    }
    let cancelled = false;
    setFoods([]);
    getPublicFoods({ maxPrice: priceLimit, limit: maxItems, zoneId })
      .then((data) => {
        if (!cancelled) setFoods(Array.isArray(data?.foods) ? data.foods : []);
      })
      .catch(() => {
        if (!cancelled) setFoods([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, priceLimit, maxItems, zoneId]);

  const handleAddToCart = (e, food) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isModuleAuthenticated('user')) {
      toast.error("Please login to add items to cart");
      navigate('/user/auth/login', { state: { from: location.pathname } });
      return;
    }

    // Dishes with sizes/toppings must be customised first: open the options sheet.
    if (itemNeedsOptions(food)) {
      setOptionsFood(food);
      return;
    }

    addFood(food);
  };

  const addFood = (food, variant = null, toppings = []) => {
    const lineItemId = buildCartLineId(food.id, variant?.id || "", buildToppingsKey(toppings));
    const basePrice = variant ? Number(variant.price) : Number(food.price);
    // Toppings are charged at face value, on top of the dish price.
    const toppingsTotal = getToppingsTotal(toppings);
    const price = basePrice + toppingsTotal;

    const itemToAdd = {
      id: variant || toppings.length > 0 ? lineItemId : food.id,
      ...(variant || toppings.length > 0 ? { lineItemId } : {}),
      itemId: food.id,
      name: food.name,
      price,
      adminPrice: (variant ? variant.adminPrice : food.adminPrice) || null,
      variantId: variant?.id || "",
      variantName: variant?.name || "",
      variantPrice: price,
      toppings: toOrderToppings(toppings),
      toppingsTotal,
      basePrice,
      image: food.image,
      restaurantId: food.restaurantId,
      restaurant: food.restaurantName,
      restaurantName: food.restaurantName,
      foodType: food.foodType,
      isVeg: food.foodType === 'Veg' || food.isVeg,
    };

    const res = addToCart(itemToAdd);
    if (res?.ok === false) {
      toast.error(res.error || "Cannot add item from different restaurant. Please clear cart first.");
      return false;
    }
    toast.success(`Added ${food.name}${variant ? ` (${variant.name})` : ""} to cart`);
    return true;
  };

  const confirmOptions = (variant, toppings) => {
    if (optionsFood && addFood(optionsFood, variant, toppings)) setOptionsFood(null);
  };

  // A dish with options may sit in the cart as several lines (variant/topping combos): show the total.
  const quantityInCart = (food) => {
    if (!itemNeedsOptions(food)) return getCartItem(food.id)?.quantity || 0;
    const prefix = `${food.id}::`;
    return (Array.isArray(cart) ? cart : []).reduce(
      (total, line) => (String(line?.id || "").startsWith(prefix) ? total + (Number(line.quantity) || 0) : total),
      0,
    );
  };

  const handleIncrease = (e, food) => {
    e.preventDefault();
    e.stopPropagation();
    const cartItem = getCartItem(food.id);
    updateQuantity(food.id, (cartItem?.quantity || 0) + 1);
  };

  const handleDecrease = (e, food) => {
    e.preventDefault();
    e.stopPropagation();
    const cartItem = getCartItem(food.id);
    updateQuantity(food.id, (cartItem?.quantity || 0) - 1);
  };

  if (!enabled || foods.length === 0) return null;

  return (
    <section className="content-auto pt-2 sm:pt-3 lg:pt-4">
      <div className="px-4 mb-4 flex items-center gap-2">
        <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white leading-tight">
          {config?.title || "Meals under"} ₹{priceLimit}
        </h2>
        <div className="h-[1px] bg-gray-100 dark:bg-gray-800 flex-1" />
      </div>
      <div
        className="px-4 pb-4 lg:pb-6 flex overflow-x-auto no-scrollbar scrollbar-hide gap-4"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
      >
        {foods.map((food) => {
          const needsOptions = itemNeedsOptions(food);
          const cartItem = getCartItem(food.id);
          const optionsQuantity = needsOptions ? quantityInCart(food) : 0;
          // Options dishes never show the inline +/- (it can't say which variant): they reopen the sheet.
          const inCart = !needsOptions && !!cartItem && cartItem.quantity > 0;
          const isVeg = food.foodType === 'Veg' || food.isVeg;

          return (
            <Link
              key={food.id}
              to={`/user/restaurants/${food.restaurantId}`}
              className="shrink-0 w-36 sm:w-44 rounded-2xl overflow-hidden border border-gray-100 dark:border-gray-800 bg-white dark:bg-[#1a1a1a] shadow-sm hover:shadow-md transition-all group flex flex-col"
            >
              <div className="relative aspect-square bg-gray-100 dark:bg-gray-800 overflow-hidden">
                {food.image ? (
                  <OptimizedImage
                    src={food.image}
                    alt={food.name}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400 text-xs">
                    No image
                  </div>
                )}

                {/* Popular Badge */}
                {(food.isRecommended || food.isPopular) && (
                  <span className="absolute top-2 left-2 z-10 bg-white/95 dark:bg-[#1a1a1a]/95 text-emerald-600 dark:text-emerald-400 text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-full shadow-sm tracking-wide">
                    Popular
                  </span>
                )}

                {/* Add to Cart Circular Button or Counter */}
                <div
                  className="absolute right-2 bottom-2 z-10"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                >
                  {inCart ? (
                    <div className="flex items-center bg-white dark:bg-[#1a1a1a] border-2 border-primary text-primary rounded-full shadow-lg px-1.5 py-0.5 h-8 sm:h-9 gap-1">
                      <button
                        type="button"
                        onClick={(e) => handleDecrease(e, food)}
                        className="w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center text-primary hover:bg-primary/10 rounded-full active:scale-90 transition-transform"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3.5 h-3.5" strokeWidth={2.5} />
                      </button>
                      <span className="text-xs sm:text-sm font-bold min-w-[14px] text-center text-primary">
                        {cartItem?.quantity || 1}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleIncrease(e, food)}
                        className="w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center text-primary hover:bg-primary/10 rounded-full active:scale-90 transition-transform"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => handleAddToCart(e, food)}
                      className="relative w-8 h-8 sm:w-9 sm:h-9 bg-white dark:bg-[#1a1a1a] border-2 border-primary rounded-full shadow-lg flex items-center justify-center hover:scale-110 active:scale-90 transition-all text-primary group/btn cursor-pointer"
                      aria-label={`Add ${food.name} to cart`}
                      title={needsOptions ? "Customise" : "Add to cart"}
                    >
                      <Plus className="w-4 h-4 sm:w-5 sm:h-5 text-primary group-hover/btn:rotate-90 transition-transform duration-200" strokeWidth={2.8} />
                      {optionsQuantity > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-white">
                          {optionsQuantity}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="p-2.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    {isVeg ? (
                      <div className="shrink-0 h-3 w-3 rounded-[3px] border border-green-600 flex items-center justify-center">
                        <div className="h-1.5 w-1.5 rounded-full bg-green-600" />
                      </div>
                    ) : (
                      <div className="shrink-0 h-3 w-3 rounded-[3px] border border-red-600 flex items-center justify-center">
                        <div className="h-1.5 w-1.5 rounded-full bg-red-600" />
                      </div>
                    )}
                    <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{food.name}</p>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{food.restaurantName}</p>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {getAdminPercentOff(food.adminPrice, food.price) > 0 && (
                    <p className="text-xs text-gray-400 line-through">₹{Math.round(food.adminPrice)}</p>
                  )}
                  <p className="text-sm font-bold text-gray-900 dark:text-white">₹{food.price}</p>
                  <AdminOffBadge percent={getAdminPercentOff(food.adminPrice, food.price)} />
                </div>
              </div>
            </Link>
          );
        })}
      </div>
      <ItemOptionsSheet
        item={optionsFood}
        restaurantName={optionsFood?.restaurantName}
        onConfirm={confirmOptions}
        onClose={() => setOptionsFood(null)}
      />
    </section>
  );
}
