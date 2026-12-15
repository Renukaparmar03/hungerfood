import { useState, useEffect, useMemo, useCallback } from "react"
import { Search } from "lucide-react"
import { adminAPI } from "@food/api"
import OfferForm from "@food/components/offers/OfferForm"
import TierCustomersPanel from "@food/components/offers/TierCustomersPanel"
import {
  TIER_OPTIONS,
  emptyOfferForm,
  buildOfferPayload,
  validateOfferForm,
  describeOfferValue,
  describeOfferConditions,
  tierMeta,
  normalizeList,
} from "@food/components/offers/offerHelpers"

const debugError = (...args) => {}

function TierBadge({ tier }) {
  const t = tierMeta(tier)
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${t.cls}`}>
      <span>{t.icon}</span>
      {t.label}
    </span>
  )
}

export default function Coupons() {
  const [searchQuery, setSearchQuery] = useState("")
  const [tab, setTab] = useState("offers") // offers | requests
  const [tierFilter, setTierFilter] = useState("all-tiers")
  const [customerTier, setCustomerTier] = useState("bronze")
  const [offers, setOffers] = useState([])
  const [pendingCount, setPendingCount] = useState(0)
  const [restaurants, setRestaurants] = useState([])
  const [zones, setZones] = useState([])
  const [categories, setCategories] = useState([])
  const [items, setItems] = useState([])
  const [itemsLoading, setItemsLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [isAddOpen, setIsAddOpen] = useState(false)
  const [step, setStep] = useState("tier") // tier -> form
  const [formData, setFormData] = useState(emptyOfferForm("all"))
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState("")
  const [submitSuccess, setSubmitSuccess] = useState("")
  const [busy, setBusy] = useState({})

  const [tierModalOpen, setTierModalOpen] = useState(false)
  const [tierSettings, setTierSettings] = useState({ goldMinOrders: "10", platinumMinOrders: "30" })
  const [tierMsg, setTierMsg] = useState("")
  const [rejecting, setRejecting] = useState(null)
  const [rejectReason, setRejectReason] = useState("")

  const fetchOffers = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await adminAPI.getAllOffers({})
      if (response?.data?.success) {
        setOffers(response.data.data.offers || [])
        setPendingCount(response.data.data.pendingCount || 0)
      } else {
        setError("Failed to fetch offers")
      }
    } catch (err) {
      debugError("Error fetching offers:", err)
      setError(err?.response?.data?.message || "Failed to fetch offers")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchOffers()
  }, [fetchOffers])

  useEffect(() => {
    const load = async () => {
      try {
        const res = await adminAPI.getRestaurants({ page: 1, limit: 200 })
        const list = res?.data?.data?.restaurants || []
        setRestaurants(list.map((r) => ({ ...r, name: r?.name || r?.restaurantName || "" })))
      } catch (err) {
        debugError("restaurants", err)
      }
      try {
        const res = await adminAPI.getZones({})
        const list = normalizeList(res, "zones")
        setZones(list.map((z) => ({ id: String(z._id || z.id), name: z.name || z.zoneName || "Zone" })))
      } catch (err) {
        debugError("zones", err)
      }
      try {
        const res = await adminAPI.getCategories({ limit: 1000 })
        const list = normalizeList(res, "categories")
        setCategories(list.map((c) => ({ id: String(c._id || c.id), name: c.name })))
      } catch (err) {
        debugError("categories", err)
      }
    }
    load()
  }, [])

  // Items of the selected restaurant (for item / free item / combo offers).
  useEffect(() => {
    if (formData.restaurantScope !== "selected" || !formData.restaurantId) {
      setItems([])
      return
    }
    let cancelled = false
    setItemsLoading(true)
    adminAPI
      .getFoods({ restaurantId: formData.restaurantId, limit: 2000 })
      .then((res) => {
        if (cancelled) return
        const list = normalizeList(res, "foods")
        setItems(list.map((f) => ({ id: String(f._id || f.id), name: f.name, price: f.price })))
      })
      .catch((err) => debugError("foods", err))
      .finally(() => !cancelled && setItemsLoading(false))
    return () => {
      cancelled = true
    }
  }, [formData.restaurantScope, formData.restaurantId])

  const openAdd = () => {
    setIsAddOpen(true)
    setStep("tier")
    setFormData(emptyOfferForm("all"))
    setSubmitError("")
    setSubmitSuccess("")
  }

  const pickTier = (tier) => {
    setFormData(emptyOfferForm(tier))
    setStep("form")
  }

  const handleCreateCoupon = async (e) => {
    e.preventDefault()
    setSubmitError("")
    setSubmitSuccess("")
    const problem = validateOfferForm(formData)
    if (problem) {
      setSubmitError(problem)
      return
    }
    try {
      setIsSubmitting(true)
      await adminAPI.createAdminOffer(buildOfferPayload(formData))
      setSubmitSuccess("Coupon created successfully")
      setFormData(emptyOfferForm(formData.tier))
      await fetchOffers()
    } catch (err) {
      debugError("Error creating coupon:", err)
      setSubmitError(err?.response?.data?.message || "Failed to create coupon")
    } finally {
      setIsSubmitting(false)
    }
  }

  const withBusy = async (key, fn) => {
    if (busy[key]) return
    setBusy((p) => ({ ...p, [key]: true }))
    try {
      await fn()
    } catch (err) {
      debugError(key, err)
      alert(err?.response?.data?.message || "Something went wrong")
    } finally {
      setBusy((p) => ({ ...p, [key]: false }))
    }
  }

  const handleToggleShowInCart = (offer) =>
    withBusy(`cart-${offer.offerId}`, async () => {
      const next = offer.showInCart === false
      await adminAPI.updateAdminOfferCartVisibility(offer.offerId, offer.dishId, next)
      setOffers((prev) => prev.map((o) => (o.offerId === offer.offerId ? { ...o, showInCart: next } : o)))
    })

  const handleDeleteOffer = (offerId) =>
    withBusy(`del-${offerId}`, async () => {
      if (!window.confirm("Delete this coupon?")) return
      await adminAPI.deleteAdminOffer(offerId)
      setOffers((prev) => prev.filter((o) => o.offerId !== offerId))
    })

  const handlePauseResume = (offer) =>
    withBusy(`st-${offer.offerId}`, async () => {
      const next = offer.status === "active" ? "paused" : "active"
      await adminAPI.updateAdminOfferStatus(offer.offerId, next)
      setOffers((prev) => prev.map((o) => (o.offerId === offer.offerId ? { ...o, status: next } : o)))
    })

  const handleApprove = (offer) =>
    withBusy(`rev-${offer.offerId}`, async () => {
      await adminAPI.reviewOfferRequest(offer.offerId, "approve")
      await fetchOffers()
    })

  const handleReject = () =>
    withBusy(`rev-${rejecting}`, async () => {
      if (!rejectReason.trim()) {
        alert("Please write a reason")
        return
      }
      await adminAPI.reviewOfferRequest(rejecting, "reject", rejectReason.trim())
      setRejecting(null)
      setRejectReason("")
      await fetchOffers()
    })

  const openTierSettings = async () => {
    setTierModalOpen(true)
    setTierMsg("")
    try {
      const res = await adminAPI.getTierSettings()
      const d = res?.data?.data || {}
      setTierSettings({ goldMinOrders: String(d.goldMinOrders ?? 10), platinumMinOrders: String(d.platinumMinOrders ?? 30) })
    } catch (err) {
      debugError("tier settings", err)
    }
  }

  const saveTierSettings = async () => {
    setTierMsg("")
    try {
      await adminAPI.updateTierSettings({
        goldMinOrders: Number(tierSettings.goldMinOrders),
        platinumMinOrders: Number(tierSettings.platinumMinOrders),
      })
      setTierMsg("Saved")
    } catch (err) {
      setTierMsg(err?.response?.data?.message || "Failed to save")
    }
  }

  const requests = useMemo(() => offers.filter((o) => o.createdBy === "restaurant" && o.approvalStatus === "pending"), [offers])

  const filteredOffers = useMemo(() => {
    let list = tab === "requests" ? requests : offers.filter((o) => !(o.createdBy === "restaurant" && o.approvalStatus === "pending"))
    if (tierFilter !== "all-tiers") list = list.filter((o) => o.tier === tierFilter)
    const q = searchQuery.toLowerCase().trim()
    if (!q) return list
    return list.filter(
      (o) =>
        o.restaurantName?.toLowerCase().includes(q) ||
        o.dishName?.toLowerCase().includes(q) ||
        o.couponCode?.toLowerCase().includes(q),
    )
  }, [offers, requests, tab, tierFilter, searchQuery])

  const th = "px-4 py-3 text-left text-xs font-bold text-slate-700 uppercase tracking-wider whitespace-nowrap"

  return (
    <div className="p-4 lg:p-6 bg-slate-50 min-h-screen">
      <div className="max-w-[1600px] mx-auto flex flex-col xl:flex-row gap-6 items-start">
        <TierCustomersPanel tier={customerTier} onTierChange={setCustomerTier} />
        <div className="flex-1 min-w-0 w-full">
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between mb-4">
            <h1 className="text-2xl font-bold text-slate-900">Restaurant Offers & Coupons</h1>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={openTierSettings}
                className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50"
              >
                Tier Settings
              </button>
              <button
                type="button"
                onClick={() => (isAddOpen ? setIsAddOpen(false) : openAdd())}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors"
              >
                {isAddOpen ? "Close" : "Add Coupon"}
              </button>
            </div>
          </div>

          {isAddOpen && (
            <div className="border border-slate-200 rounded-xl p-4 mb-5 bg-slate-50">
              {step === "tier" ? (
                <div>
                  <h3 className="text-base font-semibold text-slate-900 mb-1">Who is this offer for?</h3>
                  <p className="text-xs text-slate-500 mb-3">
                    Customers are grouped by their delivered orders. Only that group will see and use this coupon.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    {TIER_OPTIONS.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        onClick={() => pickTier(t.value)}
                        className={`text-left rounded-xl border p-4 hover:shadow-md transition ${t.cls}`}
                      >
                        <div className="text-2xl mb-1">{t.icon}</div>
                        <div className="font-bold">{t.label}</div>
                        <div className="text-xs opacity-80">{t.hint}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateCoupon}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                      Create Coupon for <TierBadge tier={formData.tier} />
                    </h3>
                    <button type="button" onClick={() => setStep("tier")} className="text-xs text-blue-600 font-semibold">
                      Change group
                    </button>
                  </div>

                  <OfferForm
                    value={formData}
                    onChange={setFormData}
                    mode="admin"
                    restaurants={restaurants}
                    zones={zones}
                    items={items}
                    categories={categories}
                    itemsLoading={itemsLoading}
                  />

                  {(submitError || submitSuccess) && (
                    <div className={`mt-3 text-sm font-medium ${submitError ? "text-red-600" : "text-green-600"}`}>
                      {submitError || submitSuccess}
                    </div>
                  )}
                  <div className="mt-4">
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60"
                    >
                      {isSubmitting ? "Creating..." : "Create Coupon"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by restaurant name, dish name, or coupon code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
          </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTab("offers")}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${tab === "offers" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}
              >
                Offers
              </button>
              <button
                type="button"
                onClick={() => setTab("requests")}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${tab === "requests" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"}`}
              >
                Restaurant requests{pendingCount > 0 ? ` (${pendingCount})` : ""}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[{ value: "all-tiers", label: "All groups" }, ...TIER_OPTIONS.map((t) => ({ value: t.value, label: `${t.icon} ${t.label}` }))].map((t) => (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setTierFilter(t.value)}
                  className={`px-2.5 py-1 rounded-full text-xs border ${tierFilter === t.value ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-700 border-slate-300"}`}
                >
                  {t.label}
                </button>
              ))}
              <span className="px-3 py-1 rounded-full text-sm font-semibold bg-slate-100 text-slate-700">
                {filteredOffers.length} {filteredOffers.length === 1 ? "offer" : "offers"}
              </span>
            </div>
          </div>

          {loading ? (
            <div className="text-center py-20">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
              <p className="text-sm text-slate-500 mt-4">Loading offers...</p>
            </div>
          ) : error ? (
            <div className="text-center py-20">
              <p className="text-lg font-semibold text-red-600 mb-1">Error</p>
              <p className="text-sm text-slate-500">{error}</p>
            </div>
          ) : filteredOffers.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-lg font-semibold text-slate-700 mb-1">
                {tab === "requests" ? "No pending requests" : "No Offers Found"}
              </p>
              <p className="text-sm text-slate-500">
                {searchQuery ? "No offers match your search criteria" : tab === "requests" ? "Restaurant offer requests will appear here" : "No offers have been created yet"}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className={th}>Coupon</th>
                    <th className={th}>Offer</th>
                    <th className={th}>Applies to</th>
                    <th className={th}>Conditions</th>
                    <th className={th}>Usage</th>
                    <th className={th}>Status</th>
                    {tab === "offers" && <th className={`${th} text-center`}>In Cart</th>}
                    <th className={`${th} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-slate-100">
                  {filteredOffers.map((offer) => {
                    const expired = offer.endDate ? new Date(offer.endDate).getTime() < new Date(new Date().toDateString()).getTime() : false
                    const status =
                      offer.approvalStatus === "pending" ? "pending approval"
                        : offer.approvalStatus === "rejected" ? "rejected"
                          : expired ? "expired" : offer.status || "inactive"
                    const cls =
                      status === "active" ? "bg-green-100 text-green-700"
                        : status === "paused" ? "bg-orange-100 text-orange-700"
                          : status === "pending approval" ? "bg-blue-100 text-blue-700"
                            : "bg-red-100 text-red-700"
                    return (
                      <tr key={offer.offerId} className="hover:bg-slate-50 align-middle">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-mono font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{offer.couponCode}</span>
                            {offer.tag && <span className="text-[10px] uppercase font-bold text-pink-600">{offer.tag}</span>}
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <TierBadge tier={offer.tier} />
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${offer.createdBy === "restaurant" ? "bg-purple-100 text-purple-700" : "bg-slate-100 text-slate-600"}`}>
                              {offer.createdBy === "restaurant" ? "Restaurant" : "Admin"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 min-w-[110px]">
                          {(() => {
                            const [main, ...rest] = String(describeOfferValue(offer)).split(/\s*\(/)
                            return (
                              <>
                                <div className="text-sm font-semibold text-slate-900">{main}</div>
                                {rest.length > 0 && <div className="text-xs text-slate-500">{rest.join("(").replace(/\)$/, "")}</div>}
                              </>
                            )
                          })()}
                        </td>
                        <td className="px-4 py-3 min-w-[130px]">
                          <div className="text-sm font-medium text-slate-900">{offer.restaurantName}</div>
                          {offer.dishName && <div className="text-xs text-slate-500">{offer.dishName}</div>}
                        </td>
                        <td className="px-4 py-3 min-w-[120px] max-w-[220px]">
                          {describeOfferConditions(offer).length === 0 ? (
                            <span className="text-xs text-slate-400">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {describeOfferConditions(offer).map((c, i) => (
                                <span key={i} className="px-1.5 py-0.5 rounded bg-slate-100 text-[11px] text-slate-600 whitespace-nowrap">{c}</span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-sm text-slate-700 tabular-nums">
                          {`${Number(offer.usedCount || 0)} / ${Number(offer.usageLimit || 0) > 0 ? Number(offer.usageLimit) : "∞"}`}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${cls}`}>{status}</span>
                          <div className="text-[11px] text-slate-500 mt-1">
                            {offer.endDate ? `Until ${new Date(offer.endDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}` : "No expiry"}
                          </div>
                          {offer.rejectionReason && <div className="text-[11px] text-red-600 mt-1 max-w-[160px] whitespace-normal">{offer.rejectionReason}</div>}
                        </td>
                        {tab === "offers" && (
                          <td className="px-4 py-3 whitespace-nowrap text-center">
                            <button
                              type="button"
                              onClick={() => handleToggleShowInCart(offer)}
                              disabled={!!busy[`cart-${offer.offerId}`]}
                              className={`relative inline-flex h-6 w-12 items-center rounded-full transition-colors ${offer.showInCart !== false ? "bg-green-600" : "bg-slate-300"} disabled:opacity-60`}
                            >
                              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${offer.showInCart !== false ? "translate-x-7" : "translate-x-1"}`} />
                            </button>
                          </td>
                        )}
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex gap-2 justify-end">
                            {offer.approvalStatus === "pending" ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleApprove(offer)}
                                  disabled={!!busy[`rev-${offer.offerId}`]}
                                  className="px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-semibold hover:bg-green-700 disabled:opacity-60"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setRejecting(offer.offerId); setRejectReason("") }}
                                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                                >
                                  Reject
                                </button>
                              </>
                            ) : (
                              <>
                                {offer.approvalStatus !== "rejected" && !expired && (
                                  <button
                                    type="button"
                                    onClick={() => handlePauseResume(offer)}
                                    disabled={!!busy[`st-${offer.offerId}`]}
                                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-60"
                                  >
                                    {offer.status === "active" ? "Pause" : "Resume"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteOffer(offer.offerId)}
                                  disabled={!!busy[`del-${offer.offerId}`]}
                                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-60"
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        </div>
      </div>

      {rejecting && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-5 w-full max-w-md">
            <h3 className="font-bold text-slate-900 mb-2">Reject offer request</h3>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
              placeholder="Reason (shown to the restaurant)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
            />
            <div className="flex justify-end gap-2 mt-3">
              <button type="button" onClick={() => setRejecting(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm">Cancel</button>
              <button type="button" onClick={handleReject} className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-sm font-semibold">Reject</button>
            </div>
          </div>
        </div>
      )}

      {tierModalOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl p-5 w-full max-w-md">
            <h3 className="font-bold text-slate-900 mb-1">Customer tiers</h3>
            <p className="text-xs text-slate-500 mb-4">
              Based on delivered orders. Customers move up automatically after each delivered order.
            </p>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span>🥉 Bronze</span>
                <span className="text-slate-600">0 to {Math.max(0, Number(tierSettings.goldMinOrders) - 1)} orders</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>🥇 Gold from</span>
                <input
                  type="number" min="1" value={tierSettings.goldMinOrders}
                  onChange={(e) => setTierSettings((p) => ({ ...p, goldMinOrders: e.target.value }))}
                  className="w-24 px-2 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>💎 Platinum from</span>
                <input
                  type="number" min="2" value={tierSettings.platinumMinOrders}
                  onChange={(e) => setTierSettings((p) => ({ ...p, platinumMinOrders: e.target.value }))}
                  className="w-24 px-2 py-1.5 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            {tierMsg && <p className={`mt-3 text-sm ${tierMsg === "Saved" ? "text-green-600" : "text-red-600"}`}>{tierMsg}</p>}
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={() => setTierModalOpen(false)} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm">Close</button>
              <button type="button" onClick={saveTierSettings} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-semibold">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
