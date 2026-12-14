import { useMemo, useState } from "react"
import {
  OFFER_TYPE_OPTIONS,
  CUSTOMER_SCOPE_OPTIONS,
  PAYMENT_OPTIONS,
  DAY_OPTIONS,
  TAG_OPTIONS,
} from "./offerHelpers"

const input =
  "w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-slate-100"

function Field({ label, hint, children, className = "" }) {
  return (
    <div className={className}>
      <label className="block text-xs font-semibold text-slate-600 mb-1">{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  )
}

function Section({ id, active, hint, children }) {
  if (id !== active) return null
  return (
    <div className="mt-4">
      {hint && <p className="text-xs text-slate-500 mb-3">{hint}</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">{children}</div>
    </div>
  )
}

const TABS = [
  { id: "basics", label: "Basic", required: true },
  { id: "type", label: "Offer type", required: true },
  { id: "where", label: "Where it applies" },
  { id: "conditions", label: "Customer & conditions" },
  { id: "limits", label: "Limits & validity" },
]

/** Searchable checkbox list for picking items / categories. */
function MultiPick({ options, selected, onChange, placeholder = "Search..." }) {
  const [q, setQ] = useState("")
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    return term ? options.filter((o) => o.name.toLowerCase().includes(term)) : options
  }, [options, q])
  const toggle = (id) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  return (
    <div className="border border-slate-300 rounded-lg bg-white">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="w-full px-3 py-2 text-sm border-b border-slate-200 rounded-t-lg focus:outline-none"
      />
      <div className="max-h-44 overflow-y-auto p-2 space-y-1">
        {shown.length === 0 && <p className="text-xs text-slate-500 px-1 py-2">Nothing to show</p>}
        {shown.map((o) => (
          <label key={o.id} className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
            <input type="checkbox" checked={selected.includes(o.id)} onChange={() => toggle(o.id)} />
            <span className="truncate">{o.name}</span>
            {o.price != null && <span className="ml-auto text-xs text-slate-400">₹{o.price}</span>}
          </label>
        ))}
      </div>
      <div className="px-3 py-1.5 text-[11px] text-slate-500 border-t border-slate-200">{selected.length} selected</div>
    </div>
  )
}

/**
 * Offer form body (everything after the tier is chosen).
 * mode "admin": can pick restaurant/zones. mode "restaurant": locked to own restaurant, items come from `items`.
 */
export default function OfferForm({
  value,
  onChange,
  mode = "admin",
  restaurants = [],
  zones = [],
  items = [],
  categories = [],
  itemsLoading = false,
}) {
  const [tab, setTab] = useState("basics")
  const set = (field, v) => onChange({ ...value, [field]: v })
  const isRestaurant = mode === "restaurant"
  const type = value.discountType
  const hasItemScope = isRestaurant || value.restaurantScope === "selected"
  const itemOptions = items.map((i) => ({ id: String(i.id), name: i.name, price: i.price }))
  const categoryOptions = categories.map((c) => ({ id: String(c.id), name: c.name }))

  const toggleIn = (field, v) =>
    set(field, value[field].includes(v) ? value[field].filter((x) => x !== v) : [...value[field], v])

  const addComboItem = (id) => {
    if (!id || value.comboItems.some((c) => c.itemId === id)) return
    const it = items.find((i) => String(i.id) === id)
    set("comboItems", [...value.comboItems, { itemId: id, name: it?.name || "", quantity: 1 }])
  }
  const comboStd = value.comboItems.reduce((s, c) => {
    const it = items.find((i) => String(i.id) === c.itemId)
    return s + (Number(it?.price) || 0) * (Number(c.quantity) || 1)
  }, 0)

  // Dot on a tab when the admin has set something in it.
  const touched = {
    basics: Boolean(value.couponCode || value.title || value.description || value.tag),
    type: true,
    where: value.restaurantScope === "selected" || value.applyOn !== "order" || (value.zoneIds || []).length > 0,
    conditions: value.customerScope !== "all" || Boolean(value.minOrderValue) || value.paymentMethods.length > 0 || value.daysOfWeek.length > 0 || Boolean(value.startTime || value.endTime) || value.autoApply,
    limits: Boolean(value.usageLimit || value.perUserLimit || value.startDate || value.endDate),
  }

  return (
    <div>
      <div className="mt-3 flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold border ${tab === t.id ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}
          >
            {t.label}
            {t.required && <span className="text-red-500"> *</span>}
            {!t.required && touched[t.id] && <span className={`ml-1.5 inline-block w-2 h-2 rounded-full align-middle ${tab === t.id ? "bg-white" : "bg-green-500"}`} />}
          </button>
        ))}
      </div>

      <Section id="basics" active={tab} hint="Coupon code is required. Title and description are optional.">
        <Field label="Coupon code">
          <input
            className={input}
            value={value.couponCode}
            onChange={(e) => set("couponCode", e.target.value.toUpperCase())}
            placeholder="e.g. GOLD50"
          />
        </Field>
        <Field label="Title (optional)" hint="Shown on the offer card. Auto-generated if empty.">
          <input className={input} value={value.title} onChange={(e) => set("title", e.target.value)} maxLength={80} />
        </Field>
        <Field label="Label (optional)">
          <select className={input} value={value.tag} onChange={(e) => set("tag", e.target.value)}>
            {TAG_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </Field>
        <Field label="Description (optional)" className="md:col-span-2 lg:col-span-3">
          <input className={input} value={value.description} onChange={(e) => set("description", e.target.value)} maxLength={300} />
        </Field>
      </Section>

      <Section id="type" active={tab} hint="Choose what the customer gets.">
        <Field label="Type">
          <select className={input} value={type} onChange={(e) => set("discountType", e.target.value)}>
            {OFFER_TYPE_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </Field>

        {(type === "percentage" || type === "flat-price" || type === "cashback") && (
          <>
            {type === "cashback" && (
              <Field label="Cashback is">
                <select className={input} value={value.cashbackMode} onChange={(e) => set("cashbackMode", e.target.value)}>
                  <option value="percentage">Percentage of order</option>
                  <option value="flat">Flat amount</option>
                </select>
              </Field>
            )}
            <Field label={type === "flat-price" || value.cashbackMode === "flat" ? "Amount (₹)" : "Percentage (%)"}>
              <input type="number" min="1" step="0.01" className={input} value={value.discountValue} onChange={(e) => set("discountValue", e.target.value)} />
            </Field>
            {(type === "percentage" || (type === "cashback" && value.cashbackMode === "percentage")) && (
              <Field label={type === "cashback" ? "Max cashback (₹)" : "Max discount (₹)"}>
                <input type="number" min="0" className={input} value={value.maxDiscount} onChange={(e) => set("maxDiscount", e.target.value)} />
              </Field>
            )}
          </>
        )}

        {type === "free-delivery" && (
          <p className="text-xs text-slate-600 md:col-span-2 self-end pb-2">The delivery fee on the order becomes ₹0 for the customer.</p>
        )}

        {type === "bogo" && (
          <>
            <Field label="Buy (quantity)">
              <input type="number" min="1" className={input} value={value.buyQty} onChange={(e) => set("buyQty", e.target.value)} />
            </Field>
            <Field label="Get free (quantity)" hint="The cheapest eligible items are made free.">
              <input type="number" min="1" className={input} value={value.getQty} onChange={(e) => set("getQty", e.target.value)} />
            </Field>
          </>
        )}

        {type === "free-item" && (
          <Field label="Free item" hint="Customer must add this item to the cart; one unit becomes free." className="md:col-span-2">
            {hasItemScope ? (
              <select
                className={input}
                value={value.freeItemId}
                onChange={(e) => {
                  const it = items.find((i) => String(i.id) === e.target.value)
                  onChange({ ...value, freeItemId: e.target.value, freeItemName: it?.name || "" })
                }}
              >
                <option value="">{itemsLoading ? "Loading items..." : "Choose an item"}</option>
                {itemOptions.map((o) => <option key={o.id} value={o.id}>{o.name} (₹{o.price})</option>)}
              </select>
            ) : (
              <p className="text-xs text-amber-700">Choose "Selected restaurant" below first, then pick the item.</p>
            )}
          </Field>
        )}

        {type === "combo" && (
          <div className="md:col-span-2 lg:col-span-3">
            {hasItemScope ? (
              <>
                <div className="flex flex-wrap gap-2 mb-2">
                  {value.comboItems.map((c) => (
                    <span key={c.itemId} className="inline-flex items-center gap-2 px-2 py-1 rounded-full bg-slate-100 text-xs">
                      {c.name}
                      <input
                        type="number" min="1" value={c.quantity}
                        onChange={(e) => set("comboItems", value.comboItems.map((x) => x.itemId === c.itemId ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x))}
                        className="w-12 px-1 py-0.5 border border-slate-300 rounded"
                      />
                      <button type="button" className="text-red-600 font-bold" onClick={() => set("comboItems", value.comboItems.filter((x) => x.itemId !== c.itemId))}>×</button>
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Field label="Add item to combo">
                    <select className={input} value="" onChange={(e) => addComboItem(e.target.value)}>
                      <option value="">{itemsLoading ? "Loading items..." : "Choose an item"}</option>
                      {itemOptions.map((o) => <option key={o.id} value={o.id}>{o.name} (₹{o.price})</option>)}
                    </select>
                  </Field>
                  <Field label="Combo price (₹)" hint={comboStd ? `Items cost ₹${comboStd} separately` : ""}>
                    <input type="number" min="0" className={input} value={value.comboPrice} onChange={(e) => set("comboPrice", e.target.value)} />
                  </Field>
                </div>
              </>
            ) : (
              <p className="text-xs text-amber-700">Choose "Selected restaurant" below first, then build the combo.</p>
            )}
          </div>
        )}
      </Section>

      <Section id="where" active={tab} hint="Optional. Skip this tab to apply on the whole order of all restaurants.">
        {!isRestaurant && (
          <>
            <Field label="Restaurants">
              <select className={input} value={value.restaurantScope} onChange={(e) => onChange({ ...value, restaurantScope: e.target.value, restaurantId: "", applyOn: e.target.value === "all" && value.applyOn === "items" ? "order" : value.applyOn })}>
                <option value="all">All restaurants</option>
                <option value="selected">Selected restaurant</option>
              </select>
            </Field>
            {value.restaurantScope === "selected" && (
              <Field label="Restaurant">
                <select className={input} value={value.restaurantId} onChange={(e) => onChange({ ...value, restaurantId: e.target.value, itemIds: [], freeItemId: "", freeItemName: "", comboItems: [] })}>
                  <option value="">Choose a restaurant</option>
                  {restaurants.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}
                </select>
              </Field>
            )}
          </>
        )}
        <Field label="Applies on">
          <select className={input} value={value.applyOn} onChange={(e) => set("applyOn", e.target.value)}>
            <option value="order">Whole order</option>
            <option value="items" disabled={!hasItemScope}>Particular items{!hasItemScope ? " (select a restaurant)" : ""}</option>
            <option value="categories">Particular categories</option>
          </select>
        </Field>
        {value.applyOn === "items" && hasItemScope && (
          <div className="md:col-span-2 lg:col-span-3">
            <MultiPick options={itemOptions} selected={value.itemIds} onChange={(v) => set("itemIds", v)} placeholder={itemsLoading ? "Loading items..." : "Search items"} />
          </div>
        )}
        {value.applyOn === "categories" && (
          <div className="md:col-span-2 lg:col-span-3">
            <MultiPick options={categoryOptions} selected={value.categoryIds} onChange={(v) => set("categoryIds", v)} placeholder="Search categories" />
          </div>
        )}
        {!isRestaurant && zones.length > 0 && (
          <div className="md:col-span-2 lg:col-span-3">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Delivery zones (leave empty for all zones)</label>
            <div className="flex flex-wrap gap-2">
              {zones.map((z) => (
                <button
                  key={z.id} type="button"
                  onClick={() => toggleIn("zoneIds", z.id)}
                  className={`px-2.5 py-1 rounded-full text-xs border ${(value.zoneIds || []).includes(z.id) ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-300"}`}
                >{z.name}</button>
              ))}
            </div>
          </div>
        )}
      </Section>

      <Section id="conditions" active={tab} hint="Optional. Add only the conditions you need.">
        <Field label="Customer type">
          <select className={input} value={value.customerScope} onChange={(e) => set("customerScope", e.target.value)}>
            {CUSTOMER_SCOPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Field>
        {value.customerScope === "repeat" && (
          <Field label="Every Nth order" hint="5 = works on the customer's 5th, 10th, 15th... order">
            <input type="number" min="2" className={input} value={value.loyaltyEveryNth} onChange={(e) => set("loyaltyEveryNth", e.target.value)} />
          </Field>
        )}
        <Field label="Minimum order value (₹)">
          <input type="number" min="0" className={input} value={value.minOrderValue} onChange={(e) => set("minOrderValue", e.target.value)} />
        </Field>
        <div className="md:col-span-2 lg:col-span-3">
          <label className="block text-xs font-semibold text-slate-600 mb-1">Payment method (none selected = any)</label>
          <div className="flex flex-wrap gap-4">
            {PAYMENT_OPTIONS.map((p) => (
              <label key={p.value} className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={value.paymentMethods.includes(p.value)} onChange={() => toggleIn("paymentMethods", p.value)} />
                {p.label}
              </label>
            ))}
          </div>
        </div>
        <div className="md:col-span-2 lg:col-span-3">
          <label className="block text-xs font-semibold text-slate-600 mb-1">Valid days (none selected = every day)</label>
          <div className="flex flex-wrap gap-2">
            {DAY_OPTIONS.map((d, i) => (
              <button
                key={d} type="button" onClick={() => toggleIn("daysOfWeek", i)}
                className={`px-2.5 py-1 rounded-full text-xs border ${value.daysOfWeek.includes(i) ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-300"}`}
              >{d}</button>
            ))}
          </div>
        </div>
        <Field label="From time (happy hour)" hint="India time (IST)">
          <input type="time" className={input} value={value.startTime} onChange={(e) => set("startTime", e.target.value)} />
        </Field>
        <Field label="To time">
          <input type="time" className={input} value={value.endTime} onChange={(e) => set("endTime", e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-slate-700 self-end pb-2">
          <input type="checkbox" checked={value.autoApply} onChange={(e) => set("autoApply", e.target.checked)} />
          Auto-apply (no code needed)
        </label>
      </Section>

      <Section id="limits" active={tab} hint="Optional. Leave empty for no limit.">
        <Field label="Total usage limit">
          <input type="number" min="1" className={input} value={value.usageLimit} onChange={(e) => set("usageLimit", e.target.value)} placeholder="e.g. 500 (flash deal)" />
        </Field>
        <Field label="Per user limit">
          <input type="number" min="1" className={input} value={value.perUserLimit} onChange={(e) => set("perUserLimit", e.target.value)} placeholder="e.g. 1" />
        </Field>
        <span />
        <Field label="Start date (optional)">
          <input type="date" className={input} value={value.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </Field>
        <Field label="Expiry date (optional)">
          <input type="date" className={input} value={value.endDate} onChange={(e) => set("endDate", e.target.value)} />
        </Field>
      </Section>
    </div>
  )
}
