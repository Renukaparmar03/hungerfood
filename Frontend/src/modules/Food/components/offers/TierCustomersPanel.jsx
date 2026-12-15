import { useState, useEffect, useCallback } from "react"
import { Search } from "lucide-react"
import { adminAPI } from "@food/api"
import { TIER_OPTIONS } from "./offerHelpers"

const LIMIT = 15

/** Left-side panel: pick Bronze / Gold / Platinum and see customers of that tier (by delivered orders). */
export default function TierCustomersPanel({ tier, onTierChange }) {
  const [search, setSearch] = useState("")
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ customers: [], total: 0, counts: {}, settings: null })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const activeTier = tier === "all-tiers" ? "bronze" : tier

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await adminAPI.getTierCustomers({ tier: activeTier, search: search.trim(), page, limit: LIMIT })
      setData(res?.data?.data || { customers: [], total: 0, counts: {}, settings: null })
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load customers")
    } finally {
      setLoading(false)
    }
  }, [activeTier, search, page])

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
  }, [load])

  useEffect(() => setPage(1), [activeTier, search])

  const totalPages = Math.max(1, Math.ceil((data.total || 0) / LIMIT))
  const s = data.settings
  const rangeText =
    !s ? "" :
    activeTier === "bronze" ? `0 – ${Math.max(0, s.goldMinOrders - 1)} delivered orders` :
    activeTier === "gold" ? `${s.goldMinOrders} – ${s.platinumMinOrders - 1} delivered orders` :
    `${s.platinumMinOrders}+ delivered orders`

  return (
    <aside className="w-full xl:w-72 shrink-0 bg-white rounded-xl shadow-sm border border-slate-200 p-4 xl:sticky xl:top-4 xl:self-start">
      <h2 className="text-base font-bold text-slate-900 mb-3">Customers by tier</h2>

      <div className="flex flex-col gap-2 mb-3">
        {TIER_OPTIONS.filter((t) => t.value !== "all").map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => onTierChange(t.value)}
            className={`flex items-center justify-between px-3 py-2 rounded-lg border text-sm font-semibold transition ${
              activeTier === t.value ? "ring-2 ring-blue-500 " + t.cls : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
            }`}
          >
            <span>{t.icon} {t.label}</span>
            <span className="text-xs font-bold">{data.counts?.[t.value] ?? "–"}</span>
          </button>
        ))}
      </div>

      {rangeText && <p className="text-xs text-slate-500 mb-3">{rangeText}</p>}

      <div className="relative mb-3">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name / phone / email"
          className="w-full pl-8 pr-3 py-2 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-lg">
        {loading ? (
          <p className="p-4 text-sm text-slate-500 text-center">Loading...</p>
        ) : error ? (
          <p className="p-4 text-sm text-red-600 text-center">{error}</p>
        ) : data.customers.length === 0 ? (
          <p className="p-4 text-sm text-slate-500 text-center">No customers in this tier</p>
        ) : (
          data.customers.map((c) => (
            <div key={c.id} className="px-3 py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">{c.name || "Unnamed"}</p>
                <p className="text-xs text-slate-500 truncate">{c.phone || c.email || "—"}</p>
              </div>
              <span className="text-xs font-bold text-slate-700 bg-slate-100 rounded-full px-2 py-0.5 whitespace-nowrap">
                {c.deliveredOrders} orders
              </span>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-between mt-3 text-xs text-slate-600">
        <span>{data.total} customers</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-2 py-1 rounded border border-slate-300 disabled:opacity-40">Prev</button>
          <span>{page}/{totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-2 py-1 rounded border border-slate-300 disabled:opacity-40">Next</button>
        </div>
      </div>
    </aside>
  )
}
