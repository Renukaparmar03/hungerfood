import { useCallback, useEffect, useMemo, useState } from "react"
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts"
import { adminAPI } from "@food/api"
import { toast } from "sonner"

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString("en-IN")}`
const monthLabel = (m) => {
  const [y, mo] = String(m).split("-")
  return new Date(Number(y), Number(mo) - 1, 1).toLocaleString("en-IN", { month: "short", year: "2-digit" })
}
const toInputDate = (d) => new Date(d).toISOString().slice(0, 10)

function Card({ title, children, className = "" }) {
  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${className}`}>
      <h3 className="mb-3 text-sm font-semibold text-slate-800">{title}</h3>
      {children}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
    </div>
  )
}

function RankTable({ rows, cols }) {
  if (!rows?.length) return <p className="text-sm text-slate-500">No data for this selection.</p>
  return (
    <div className="max-h-80 overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-50 text-left text-xs uppercase text-slate-500">
          <tr>
            <th className="px-2 py-2">#</th>
            {cols.map((c) => (
              <th key={c.key} className={`px-2 py-2 ${c.right ? "text-right" : ""}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id || r.name || i} className="border-t border-slate-100">
              <td className="px-2 py-2 text-slate-400">{i + 1}</td>
              {cols.map((c) => (
                <td key={c.key} className={`px-2 py-2 ${c.right ? "text-right font-medium" : ""}`}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function SalesTrends() {
  const today = new Date()
  const [from, setFrom] = useState(toInputDate(new Date(today.getFullYear(), today.getMonth() - 5, 1)))
  const [to, setTo] = useState(toInputDate(today))
  const [zoneId, setZoneId] = useState("")
  const [restaurantId, setRestaurantId] = useState("")
  const [zones, setZones] = useState([])
  const [restaurants, setRestaurants] = useState([])
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [metric, setMetric] = useState("quantity") // heatmap metric: quantity | revenue

  useEffect(() => {
    adminAPI
      .getZones({ page: 1, limit: 1000 })
      .then((r) => setZones(r?.data?.data?.zones || []))
      .catch(() => setZones([]))
    adminAPI
      .getRestaurants({ status: "live_and_banned" })
      .then((r) => {
        const d = r?.data?.data
        const list = Array.isArray(d?.restaurants) ? d.restaurants : Array.isArray(d) ? d : []
        setRestaurants(list)
      })
      .catch(() => setRestaurants([]))
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = { from, to }
      if (zoneId) params.zoneId = zoneId
      if (restaurantId) params.restaurantId = restaurantId
      const res = await adminAPI.getSalesTrends(params)
      setData(res?.data?.data || null)
    } catch (e) {
      toast.error(e?.response?.data?.message || "Failed to load sales trends")
    } finally {
      setLoading(false)
    }
  }, [from, to, zoneId, restaurantId])

  useEffect(() => {
    load()
  }, [load])

  const monthly = useMemo(
    () => (data?.monthly || []).map((m) => ({ ...m, label: monthLabel(m.month) })),
    [data],
  )

  const heat = useMemo(() => {
    const months = (data?.monthly || []).map((m) => m.month)
    const items = (data?.topItems || []).map((i) => i.name)
    const cell = new Map()
    let max = 0
    ;(data?.itemMonthly || []).forEach((r) => {
      const v = Number(r[metric]) || 0
      cell.set(`${r.item}|${r.month}`, v)
      if (v > max) max = v
    })
    return { months, items, cell, max }
  }, [data, metric])

  const areaByItem = useMemo(() => {
    const map = new Map()
    ;(data?.itemByArea || []).forEach((r) => {
      const cur = map.get(r.item) || []
      cur.push(r)
      map.set(r.item, cur)
    })
    map.forEach((arr, k) => map.set(k, arr.sort((a, b) => b.quantity - a.quantity).slice(0, 3)))
    return map
  }, [data])

  const exportCsv = () => {
    if (!data) return
    const rows = [["Item", "Quantity", "Revenue", "Top areas"]]
    data.topItems.forEach((i) =>
      rows.push([
        i.name,
        i.quantity,
        i.revenue,
        (areaByItem.get(i.name) || []).map((a) => `${a.area} (${a.quantity})`).join("; "),
      ]),
    )
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n")
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }))
    a.download = `sales-trends-${from}-to-${to}.csv`
    a.click()
  }

  return (
    <div className="space-y-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Sales Trends</h1>
          <p className="text-sm text-slate-500">What sells, where, from which restaurant and in which month (delivered orders).</p>
        </div>
        <button onClick={exportCsv} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Export items CSV
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4">
        <label className="text-xs font-medium text-slate-600">
          From
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" />
        </label>
        <label className="text-xs font-medium text-slate-600">
          To
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm" />
        </label>
        <label className="text-xs font-medium text-slate-600">
          Area / Zone
          <select value={zoneId} onChange={(e) => setZoneId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm">
            <option value="">All areas</option>
            {zones.map((z) => (
              <option key={z._id} value={z._id}>
                {z.name || z.zoneName}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-medium text-slate-600">
          Restaurant
          <select value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-sm">
            <option value="">All restaurants</option>
            {restaurants.map((r) => (
              <option key={r._id || r.id} value={r._id || r.id}>
                {r.restaurantName || r.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loading && <p className="text-sm text-slate-500">Loading...</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Delivered orders" value={data.summary.orders.toLocaleString("en-IN")} />
            <Stat label="Total sales" value={inr(data.summary.revenue)} />
            <Stat label="Food sales (excl. fees)" value={inr(data.summary.foodSales)} />
            <Stat label="Avg order value" value={inr(data.summary.avgOrderValue)} />
          </div>

          <Card title="Monthly sales trend">
            {monthly.length === 0 ? (
              <p className="text-sm text-slate-500">No delivered orders in this range.</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
                    <Tooltip formatter={(v, n) => (n === "Orders" ? v : inr(v))} />
                    <Line type="monotone" dataKey="revenue" name="Sales" stroke="#2563eb" strokeWidth={2} dot />
                    <Line type="monotone" dataKey="orders" name="Orders" stroke="#16a34a" strokeWidth={2} dot yAxisId={0} hide />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Area-wise sales">
              {data.byArea.length > 0 && (
                <div className="mb-3 h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.byArea.slice(0, 8)}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(v) => inr(v)} />
                      <Bar dataKey="revenue" name="Sales" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              <RankTable
                rows={data.byArea}
                cols={[
                  { key: "name", label: "Area" },
                  { key: "orders", label: "Orders", right: true },
                  { key: "revenue", label: "Sales", right: true, render: (r) => inr(r.revenue) },
                ]}
              />
            </Card>

            <Card title="Restaurant-wise sales">
              <RankTable
                rows={data.byRestaurant}
                cols={[
                  { key: "name", label: "Restaurant" },
                  { key: "area", label: "Area" },
                  { key: "orders", label: "Orders", right: true },
                  { key: "revenue", label: "Sales", right: true, render: (r) => inr(r.revenue) },
                ]}
              />
            </Card>
          </div>

          <Card title="Top selling items">
            <RankTable
              rows={data.topItems}
              cols={[
                { key: "name", label: "Item" },
                { key: "quantity", label: "Qty sold", right: true },
                { key: "revenue", label: "Sales", right: true, render: (r) => inr(r.revenue) },
                {
                  key: "areas",
                  label: "Best areas",
                  render: (r) => (areaByItem.get(r.name) || []).map((a) => `${a.area} (${a.quantity})`).join(", ") || "-",
                },
              ]}
            />
          </Card>

          <Card title="Item × Month (seasonality)">
            <div className="mb-3 flex gap-2 text-xs">
              {["quantity", "revenue"].map((m) => (
                <button
                  key={m}
                  onClick={() => setMetric(m)}
                  className={`rounded-full px-3 py-1 font-medium ${metric === m ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}
                >
                  {m === "quantity" ? "Quantity" : "Revenue"}
                </button>
              ))}
            </div>
            {heat.items.length === 0 ? (
              <p className="text-sm text-slate-500">No data for this selection.</p>
            ) : (
              <div className="overflow-auto">
                <table className="text-xs">
                  <thead>
                    <tr>
                      <th className="sticky left-0 bg-white px-2 py-2 text-left">Item</th>
                      {heat.months.map((m) => (
                        <th key={m} className="px-2 py-2 text-center font-medium text-slate-500">
                          {monthLabel(m)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {heat.items.map((item) => (
                      <tr key={item}>
                        <td className="sticky left-0 max-w-[180px] truncate bg-white px-2 py-1 font-medium text-slate-800">{item}</td>
                        {heat.months.map((m) => {
                          const v = heat.cell.get(`${item}|${m}`) || 0
                          const a = heat.max ? v / heat.max : 0
                          return (
                            <td
                              key={m}
                              className="min-w-[52px] px-2 py-1 text-center"
                              style={{ background: v ? `rgba(37,99,235,${0.1 + a * 0.8})` : "transparent", color: a > 0.55 ? "#fff" : "#0f172a" }}
                            >
                              {v ? (metric === "revenue" ? inr(v) : v) : ""}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}
