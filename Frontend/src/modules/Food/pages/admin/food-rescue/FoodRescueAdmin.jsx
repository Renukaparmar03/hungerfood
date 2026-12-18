import { useCallback, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import { Leaf, Loader2, RefreshCw, Search, Settings, Store, AlertTriangle, IndianRupee, Truck } from "lucide-react"
import { adminAPI } from "@food/api"
import { Button } from "@food/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@food/components/ui/dialog"
import HubLocationPicker from "./HubLocationPicker"

const TABS = [
  { key: "live", label: "Live offers" },
  { key: "hub", label: "Hub" },
  { key: "sold", label: "Sold" },
  { key: "attention", label: "Needs attention" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
  { key: "settings", label: "Settings" },
]

const STATUS_STYLE = {
  offering: ["Offering to users", "bg-green-100 text-green-700"],
  claimed: ["Buyer paying", "bg-amber-100 text-amber-700"],
  assigned: ["Sold · rider delivering", "bg-blue-100 text-blue-700"],
  to_hub: ["Rider going to hub", "bg-purple-100 text-purple-700"],
  at_hub: ["At hub · on sale", "bg-indigo-100 text-indigo-700"],
  hub_claimed: ["Hub · buyer paying", "bg-amber-100 text-amber-700"],
  hub_assigned: ["Hub sale · delivering", "bg-blue-100 text-blue-700"],
  delivered: ["Delivered", "bg-emerald-100 text-emerald-700"],
  expired: ["Expired · decide", "bg-red-100 text-red-700"],
  donated: ["Donated", "bg-teal-100 text-teal-700"],
  discarded: ["Discarded", "bg-gray-200 text-gray-700"],
  cancelled: ["Cancelled", "bg-gray-200 text-gray-700"],
}

const money = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`
const fmtTime = (d) => (d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—")
const person = (p) => (p && typeof p === "object" ? [p.name, p.phone].filter(Boolean).join(" · ") || "—" : "—")

function StatusBadge({ status }) {
  const [label, cls] = STATUS_STYLE[status] || [status, "bg-gray-100 text-gray-700"]
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>
}

/** Customer-facing sale state ("Food on High Sale"): timed rounds, or stopped by an admin. */
function SaleBadge({ rescue }) {
  if (!rescue) return null
  if (rescue.sale?.stoppedAt) {
    return <span className="inline-block whitespace-nowrap rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">Sale stopped</span>
  }
  if (["to_hub", "at_hub"].includes(rescue.status) && rescue.sale?.round) {
    return <span className="inline-block whitespace-nowrap rounded-full bg-orange-50 px-2 py-0.5 text-xs font-medium text-orange-700">On sale · round {rescue.sale.round}</span>
  }
  return null
}

function StatCard({ icon: Icon, label, value, sub, tone = "text-gray-900" }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
        <Icon className="h-4 w-4" /> {label}
      </div>
      <p className={`mt-1 text-2xl font-bold ${tone}`}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-gray-500">{sub}</p> : null}
    </div>
  )
}

/** Actions allowed per status (the server validates again). */
function availableActions(r) {
  const s = r?.status
  const saleCancelled = String(r?.saleOrderId?.orderStatus || "").startsWith("cancelled")
  const list = []
  if (s === "offering" || s === "claimed") list.push("send_to_hub")
  if (s === "to_hub" || ((s === "assigned" || s === "hub_assigned") && saleCancelled)) list.push("mark_at_hub")
  const stopped = Boolean(r?.sale?.stoppedAt)
  if (!stopped && ["offering", "to_hub", "at_hub"].includes(s)) list.push("update_price")
  // Stop showing it to users (rider still drops held food at the hub)
  if (!stopped && ["offering", "claimed", "to_hub", "at_hub", "hub_claimed"].includes(s)) list.push("mark_expired")
  const closed = ["delivered", "donated", "discarded", "cancelled"].includes(s)
  const delivering = (s === "assigned" || s === "hub_assigned") && !saleCancelled
  if (!closed && !delivering) list.push("donate", "discard", "cancel")
  return list
}

const ACTION_LABEL = {
  send_to_hub: "Send to hub now",
  mark_at_hub: "Mark received at hub",
  update_price: "Change price",
  mark_expired: "Mark expired (stop sale)",
  donate: "Mark donated",
  discard: "Discard",
  cancel: "Cancel rescue",
}

function RescueDetail({ id, onClose, onChanged }) {
  const [rescue, setRescue] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState("")
  const [note, setNote] = useState("")
  const [price, setPrice] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await adminAPI.getFoodRescue(id)
      setRescue(res?.data?.data?.rescue || null)
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not load rescue")
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => { if (id) load() }, [id, load])

  const run = async (action) => {
    if (["discard", "cancel"].includes(action) && !window.confirm(`${ACTION_LABEL[action]}? This cannot be undone.`)) return
    if (action === "mark_expired" && !window.confirm("Mark this food expired? Customers will stop seeing it right away. Food still with the rider is dropped at the hub as usual.")) return
    if (action === "update_price" && !(Number(price) >= 1)) {
      toast.error("Enter the new price")
      return
    }
    setBusy(action)
    try {
      const res = await adminAPI.foodRescueAction(id, { action, note, price: action === "update_price" ? Number(price) : undefined })
      setRescue(res?.data?.data?.rescue || rescue)
      setNote("")
      setPrice("")
      toast.success("Updated")
      onChanged?.()
    } catch (err) {
      toast.error(err?.response?.data?.message || "Action failed")
      load()
    } finally {
      setBusy("")
    }
  }

  const f = rescue?.finance || {}
  const actions = availableActions(rescue)

  return (
    <Dialog open={Boolean(id)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] w-[95%] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-3">
            {rescue?.rescueCode || "Food Rescue"} {rescue ? <StatusBadge status={rescue.status} /> : null} <SaleBadge rescue={rescue} />
          </DialogTitle>
        </DialogHeader>
        {loading && !rescue ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
        ) : rescue ? (
          <div className="space-y-5 text-sm">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border p-3">
                <p className="mb-2 font-semibold">Food</p>
                <p className="text-gray-600">{rescue.restaurantName}</p>
                <ul className="mt-1 list-disc pl-5 text-gray-700">
                  {(rescue.items || []).map((i, idx) => (
                    <li key={idx}>{i.quantity} × {i.name}{i.variantName ? ` (${i.variantName})` : ""}</li>
                  ))}
                </ul>
                <p className="mt-2 text-gray-600">Value {money(rescue.originalFoodValue)} → sale price <b>{money(rescue.price)}</b> ({rescue.discountPercent}% off) + {money(rescue.deliveryFee)} delivery</p>
                <p className="text-gray-600">Picked up {fmtTime(rescue.pickedUpAt)} · Safe until <b>{fmtTime(rescue.expiresAt)}</b></p>
              </div>
              <div className="rounded-lg border p-3">
                <p className="mb-2 font-semibold">People</p>
                <p><span className="text-gray-500">Cancelled by:</span> {person(rescue.originalUserId)}</p>
                <p><span className="text-gray-500">Original order:</span> #{rescue.originalOrderCode} ({rescue.originalOrderId?.payment?.method || f.paymentMethod})</p>
                <p><span className="text-gray-500">Rider:</span> {person(rescue.riderId)}</p>
                {rescue.claim?.userId ? <p><span className="text-gray-500">Paying now:</span> {person(rescue.claim.userId)} until {fmtTime(rescue.claim.expiresAt)}</p> : null}
                {rescue.buyerUserId ? <p><span className="text-gray-500">Buyer:</span> {person(rescue.buyerUserId)}</p> : null}
                {rescue.saleOrderId ? <p><span className="text-gray-500">Sale order:</span> #{rescue.saleOrderId.order_id} ({rescue.saleOrderId.orderStatus})</p> : null}
                {rescue.cancelReason ? <p><span className="text-gray-500">Cancel reason:</span> {rescue.cancelReason}</p> : null}
              </div>
            </div>

            <div className="rounded-lg border p-3">
              <p className="mb-2 font-semibold">Money</p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-3">
                <p>Fee kept: <b>{money(f.cancellationFee)}</b></p>
                <p>Refunded: {money(f.refundAmount)} <span className="text-xs text-gray-500">({f.refundStatus || "—"})</span></p>
                <p>Restaurant credit: {money(f.restaurantCredit)} {f.restaurantCredited ? "✓" : ""}</p>
                <p>Rider pickup pay: {money(f.riderCancelPay)} {f.riderCancelPaid ? "✓" : ""}</p>
                <p>Rider hub pay: {money(f.riderHubPay)} {f.riderHubPaid ? "✓" : ""}</p>
                <p>Resale: {money(f.saleAmount)}</p>
              </div>
            </div>

            {rescue.hub?.sentAt || rescue.hub?.droppedAt ? (
              <div className="rounded-lg border p-3">
                <p className="mb-2 font-semibold">Hub</p>
                <p>{rescue.hub?.name} {rescue.hub?.address ? `· ${rescue.hub.address}` : ""}</p>
                <p className="text-gray-600">Sent {fmtTime(rescue.hub?.sentAt)} · Dropped {fmtTime(rescue.hub?.droppedAt)}</p>
                {rescue.hub?.dropPhotoUrl ? (
                  <a href={rescue.hub.dropPhotoUrl} target="_blank" rel="noreferrer">
                    <img src={rescue.hub.dropPhotoUrl} alt="Hub drop" className="mt-2 h-32 rounded-md object-cover" />
                  </a>
                ) : null}
              </div>
            ) : null}

            {actions.length > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="mb-2 font-semibold">Actions</p>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Note (optional) — e.g. donated to which NGO, why discarded"
                  className="mb-2 w-full rounded-md border border-gray-300 bg-white p-2 text-sm"
                  rows={2}
                  maxLength={300}
                />
                <div className="flex flex-wrap items-center gap-2">
                  {actions.includes("update_price") ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        value={price}
                        onChange={(e) => setPrice(e.target.value)}
                        placeholder={`₹${rescue.price}`}
                        className="w-24 rounded-md border border-gray-300 bg-white px-2 py-1.5"
                      />
                      <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => run("update_price")}>
                        {busy === "update_price" ? <Loader2 className="h-4 w-4 animate-spin" /> : ACTION_LABEL.update_price}
                      </Button>
                    </div>
                  ) : null}
                  {actions.filter((a) => a !== "update_price").map((a) => (
                    <Button
                      key={a}
                      size="sm"
                      variant={["discard", "cancel", "mark_expired"].includes(a) ? "destructive" : "default"}
                      disabled={Boolean(busy)}
                      onClick={() => run(a)}
                    >
                      {busy === a ? <Loader2 className="h-4 w-4 animate-spin" /> : ACTION_LABEL[a]}
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}

            <div>
              <p className="mb-2 font-semibold">Timeline</p>
              <ol className="space-y-2 border-l-2 border-gray-200 pl-4">
                {[...(rescue.timeline || [])].reverse().map((t, idx) => (
                  <li key={idx}>
                    <div className="flex items-center gap-2"><StatusBadge status={t.status} /><span className="text-xs text-gray-500">{fmtTime(t.at)} · {t.byRole}</span></div>
                    {t.note ? <p className="mt-0.5 text-gray-700">{t.note}</p> : null}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        ) : (
          <p className="py-8 text-center text-gray-500">Not found</p>
        )}
      </DialogContent>
    </Dialog>
  )
}

const NUM_FIELDS = [
  ["cancellationFeeValue", "Cancellation fee value", "Percent of the amount paid, or flat ₹ (see type)"],
  ["minCancellationFee", "Minimum fee (₹)", "Fee is never lower than this (and never more than the amount paid)"],
  ["maxCancellationsPerUserPerDay", "Max cancel-after-pickup per user per day", ""],
  ["riderCancelPayPercent", "Rider pay for the cancelled trip (% of trip earning)", ""],
  ["hubDropPay", "Rider pay for a hub drop (₹)", ""],
  ["rescueDiscountPercent", "Rescue discount (%)", "Discount on the food value for buyers"],
  ["rescueDeliveryFee", "Rescue delivery fee (₹)", "Charged to the rescue buyer"],
  ["offerWindowMinutes", "Offer time per radius step (minutes)", ""],
  ["paymentWindowMinutes", "Time a buyer has to pay (minutes)", ""],
  ["maxUsersPerTier", "Max users notified per radius step", ""],
  ["foodShelfLifeMinutes", "Food safe for (minutes after pickup)", "After this the food is not sold any more"],
  ["hubDeliveryRadiusKm", "Hub delivery radius (km)", "Hub stock is shown to users within this distance"],
]

function SettingsPanel() {
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    adminAPI.getFoodRescueSettings()
      .then((res) => {
        const s = res?.data?.data?.settings || {}
        setForm({ ...s, offerRadiusTiersKm: (s.offerRadiusTiersKm || []).join(", "), hub: { ...(s.hub || {}) } })
      })
      .catch((err) => toast.error(err?.response?.data?.message || "Could not load settings"))
  }, [])

  if (!form) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>

  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }))
  const setHub = (k, v) => setForm((p) => ({ ...p, hub: { ...p.hub, [k]: v } }))

  const save = async () => {
    setSaving(true)
    try {
      const body = {
        enabled: Boolean(form.enabled),
        cancellationFeeType: form.cancellationFeeType,
        payRestaurantOnCancel: Boolean(form.payRestaurantOnCancel),
        offerRadiusTiersKm: String(form.offerRadiusTiersKm || "").split(",").map((x) => Number(x.trim())).filter((x) => x > 0),
        hub: {
          name: form.hub?.name || "",
          address: form.hub?.address || "",
          phone: form.hub?.phone || "",
          lat: form.hub?.lat === "" || form.hub?.lat == null ? null : Number(form.hub.lat),
          lng: form.hub?.lng === "" || form.hub?.lng == null ? null : Number(form.hub.lng),
        },
      }
      NUM_FIELDS.forEach(([k]) => { body[k] = Number(form[k]) })
      const res = await adminAPI.updateFoodRescueSettings(body)
      const s = res?.data?.data?.settings || {}
      setForm({ ...s, offerRadiusTiersKm: (s.offerRadiusTiersKm || []).join(", "), hub: { ...(s.hub || {}) } })
      toast.success("Settings saved")
    } catch (err) {
      toast.error(err?.response?.data?.message || "Could not save settings")
    } finally {
      setSaving(false)
    }
  }

  const input = "w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
  return (
    <div className="space-y-6 rounded-xl border border-gray-200 bg-white p-5">
      <div className="flex flex-wrap gap-6">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={Boolean(form.enabled)} onChange={(e) => set("enabled", e.target.checked)} />
          Food Rescue enabled (allow cancel after pickup)
        </label>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={Boolean(form.payRestaurantOnCancel)} onChange={(e) => set("payRestaurantOnCancel", e.target.checked)} />
          Pay the restaurant its share when a user cancels after pickup
        </label>
      </div>

      <div>
        <p className="mb-3 font-semibold">Cancellation &amp; payouts</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block text-gray-600">Fee type</span>
            <select className={input} value={form.cancellationFeeType} onChange={(e) => set("cancellationFeeType", e.target.value)}>
              <option value="percent">Percent of amount paid</option>
              <option value="flat">Flat amount (₹)</option>
            </select>
          </label>
          {NUM_FIELDS.slice(0, 5).map(([k, label, hint]) => (
            <label key={k} className="text-sm">
              <span className="mb-1 block text-gray-600">{label}</span>
              <input type="number" min={0} className={input} value={form[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
              {hint ? <span className="mt-0.5 block text-xs text-gray-400">{hint}</span> : null}
            </label>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-3 font-semibold">Offers to nearby users</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block text-gray-600">Radius steps (km, comma separated)</span>
            <input className={input} value={form.offerRadiusTiersKm} onChange={(e) => set("offerRadiusTiersKm", e.target.value)} placeholder="3, 5, 8" />
            <span className="mt-0.5 block text-xs text-gray-400">If nobody buys within all steps, the food goes to the hub</span>
          </label>
          {NUM_FIELDS.slice(5).map(([k, label, hint]) => (
            <label key={k} className="text-sm">
              <span className="mb-1 block text-gray-600">{label}</span>
              <input type="number" min={0} className={input} value={form[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
              {hint ? <span className="mt-0.5 block text-xs text-gray-400">{hint}</span> : null}
            </label>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-3 font-semibold">Hub</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {[["name", "Hub name"], ["phone", "Phone"]].map(([k, label]) => (
            <label key={k} className="text-sm">
              <span className="mb-1 block text-gray-600">{label}</span>
              <input
                type="text"
                className={input}
                value={form.hub?.[k] ?? ""}
                onChange={(e) => setHub(k, e.target.value)}
              />
            </label>
          ))}
        </div>
        <div className="mt-4">
          <HubLocationPicker
            address={form.hub?.address || ""}
            lat={form.hub?.lat}
            lng={form.hub?.lng}
            onChange={(patch) => setForm((p) => ({ ...p, hub: { ...p.hub, ...patch } }))}
          />
        </div>
        {(form.hub?.lat == null || form.hub?.lat === "" || form.hub?.lng == null || form.hub?.lng === "") ? (
          <p className="mt-2 flex items-center gap-1 text-xs text-red-600"><AlertTriangle className="h-3 w-3" /> No hub location set — unsold food cannot be routed to the hub.</p>
        ) : null}
      </div>

      <div className="flex justify-end">
        <Button onClick={save} disabled={saving}>{saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save settings</Button>
      </div>
    </div>
  )
}

export default function FoodRescueAdmin() {
  const [tab, setTab] = useState("live")
  const [rows, setRows] = useState([])
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 })
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(false)
  const [openId, setOpenId] = useState(null)

  const loadStats = useCallback(async () => {
    try {
      const res = await adminAPI.getFoodRescueStats()
      setStats(res?.data?.data || null)
    } catch {
      /* stats are optional */
    }
  }, [])

  const loadList = useCallback(async (silent = false) => {
    if (tab === "settings") return
    if (!silent) setLoading(true)
    try {
      const res = await adminAPI.getFoodRescues({ status: tab, search: query || undefined, page, limit: 20 })
      const payload = res?.data?.data || {}
      setRows(payload.data || [])
      setMeta(payload.meta || { page: 1, totalPages: 1, total: 0 })
    } catch (err) {
      if (!silent) toast.error(err?.response?.data?.message || "Could not load Food Rescue list")
    } finally {
      if (!silent) setLoading(false)
    }
  }, [tab, query, page])

  useEffect(() => { loadList() }, [loadList])
  useEffect(() => { loadStats() }, [loadStats])
  useEffect(() => {
    const t = setInterval(() => { loadList(true); loadStats() }, 30000)
    return () => clearInterval(t)
  }, [loadList, loadStats])

  const refresh = () => { loadList(); loadStats() }
  const a = stats?.allTime || {}
  const today = stats?.today || {}

  const counts = useMemo(() => ({
    live: stats?.live,
    hub: (stats?.hubStock || 0) + (stats?.goingToHub || 0),
    attention: (stats?.needsAttention || 0) + (stats?.goingToHub || 0),
  }), [stats])

  return (
    <div className="min-h-screen bg-gray-50 p-4 lg:p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><Leaf className="h-5 w-5 text-green-600" /> Food Rescue</h1>
          <p className="text-sm text-gray-500">Orders cancelled after pickup: resold to nearby users, else sent to the hub as Refresh Food.</p>
        </div>
        <Button variant="outline" onClick={refresh}><RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />Refresh</Button>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard icon={Leaf} label="Live offers" value={stats?.live ?? "—"} tone="text-green-600" />
        <StatCard icon={Store} label="Hub stock" value={stats?.hubStock ?? "—"} sub={`${stats?.goingToHub || 0} on the way`} />
        <StatCard icon={AlertTriangle} label="Expired · decide" value={stats?.needsAttention ?? "—"} tone={stats?.needsAttention ? "text-red-600" : "text-gray-900"} />
        <StatCard icon={IndianRupee} label="Today: fees + resale" value={money((today.fees || 0) + (today.sales || 0))} sub={`${today.count || 0} cancellations · refunds ${money(today.refunds)}`} />
        <StatCard
          icon={Truck}
          label="All time net"
          value={money(a.net)}
          sub={`${a.rescued || 0} rescued · ${a.donated || 0} donated · ${a.discarded || 0} discarded`}
          tone={Number(a.net) < 0 ? "text-red-600" : "text-gray-900"}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => { setTab(t.key); setPage(1) }}
            className={`flex items-center gap-1 rounded-full px-4 py-1.5 text-sm font-medium ${tab === t.key ? "bg-gray-900 text-white" : "border border-gray-200 bg-white text-gray-700"}`}
          >
            {t.key === "settings" ? <Settings className="h-4 w-4" /> : null}
            {t.label}
            {counts[t.key] ? <span className="ml-1 rounded-full bg-red-500 px-1.5 text-xs text-white">{counts[t.key]}</span> : null}
          </button>
        ))}
      </div>

      {tab === "settings" ? (
        <SettingsPanel />
      ) : (
        <div className="rounded-xl border border-gray-200 bg-white">
          <form
            className="flex items-center gap-2 border-b p-3"
            onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(search.trim()) }}
          >
            <Search className="h-4 w-4 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search rescue code, order id, restaurant"
              className="flex-1 text-sm outline-none"
            />
            <Button size="sm" type="submit">Search</Button>
          </form>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3">Rescue</th>
                  <th className="px-4 py-3">Restaurant / items</th>
                  <th className="px-4 py-3">Rider</th>
                  <th className="px-4 py-3">Fee kept</th>
                  <th className="px-4 py-3">Sale price</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Safe until</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} className="py-12 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-gray-400" /></td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={7} className="py-12 text-center text-gray-500">No rescues here</td></tr>
                ) : rows.map((r) => {
                  const expired = new Date(r.expiresAt).getTime() <= Date.now()
                  return (
                    <tr key={r._id} onClick={() => setOpenId(r._id)} className="cursor-pointer border-t hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <p className="font-medium">{r.rescueCode}</p>
                        <p className="text-xs text-gray-500">from #{r.originalOrderCode} · {fmtTime(r.createdAt)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p>{r.restaurantName}</p>
                        <p className="max-w-xs truncate text-xs text-gray-500">{(r.items || []).map((i) => `${i.quantity}× ${i.name}`).join(", ")}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">{person(r.riderId)}</td>
                      <td className="px-4 py-3">{money(r.finance?.cancellationFee)}</td>
                      <td className="px-4 py-3">
                        {money(r.price)} <span className="text-xs text-gray-400 line-through">{money(r.originalFoodValue)}</span>
                        {r.finance?.saleAmount ? <p className="text-xs text-green-600">sold {money(r.finance.saleAmount)}</p> : null}
                      </td>
                      <td className="px-4 py-3"><div className="flex flex-wrap gap-1"><StatusBadge status={r.status} /><SaleBadge rescue={r} /></div></td>
                      <td className={`px-4 py-3 text-xs ${expired ? "text-red-600" : "text-gray-600"}`}>{fmtTime(r.expiresAt)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {meta.totalPages > 1 ? (
            <div className="flex items-center justify-between border-t p-3 text-sm">
              <span className="text-gray-500">{meta.total} total</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
                <span className="px-2 py-1">{page} / {meta.totalPages}</span>
                <Button size="sm" variant="outline" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {openId ? <RescueDetail id={openId} onClose={() => setOpenId(null)} onChanged={refresh} /> : null}
    </div>
  )
}
