import { useCallback, useEffect, useState } from "react"
import { ArrowLeft, Building2, Copy, IndianRupee, Loader2, MapPin, Pencil, Plus, Power, Store, Trash2, X, ExternalLink } from "lucide-react"
import { toast } from "sonner"
import { hubAPI } from "@food/api"
import { enterOutletSession } from "@food/utils/auth"
import useRestaurantBackNavigation from "@food/hooks/useRestaurantBackNavigation"

const EMPTY_FORM = {
  name: "",
  address: "",
  city: "",
  pincode: "",
  latitude: "",
  longitude: "",
  email: "",
  password: "",
  contactNumber: "",
}

const money = (n) =>
  `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

const apiMessage = (err, fallback) => err?.response?.data?.message || err?.message || fallback

function OutletFormModal({ open, outlet, onClose, onSaved }) {
  const isEdit = Boolean(outlet)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [locating, setLocating] = useState(false)

  useEffect(() => {
    if (!open) return
    if (outlet) {
      const loc = outlet.location || {}
      setForm({
        name: outlet.restaurantName || "",
        address: loc.formattedAddress || loc.address || outlet.addressLine1 || "",
        city: loc.city || outlet.city || "",
        pincode: loc.pincode || "",
        latitude: loc.latitude ?? "",
        longitude: loc.longitude ?? "",
        email: outlet.franchiseLoginId || outlet.ownerEmail || "",
        password: "",
        contactNumber: outlet.ownerPhone || outlet.primaryContactNumber || "",
      })
    } else {
      setForm(EMPTY_FORM)
    }
  }, [open, outlet])

  if (!open) return null

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Location is not supported on this device")
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({
          ...f,
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
        }))
        setLocating(false)
      },
      () => {
        toast.error("Could not read your location")
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return toast.error("Outlet name is required")
    if (!form.address.trim()) return toast.error("Outlet address is required")
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return toast.error("Enter a valid email")
    if (!isEdit && form.password.length < 6) return toast.error("Password must be at least 6 characters")
    if (isEdit && form.password && form.password.length < 6) return toast.error("Password must be at least 6 characters")
    if (String(form.contactNumber).replace(/\D/g, "").length < 10) return toast.error("Enter a valid 10 digit contact number")

    const body = {
      name: form.name.trim(),
      formattedAddress: form.address.trim(),
      addressLine1: form.address.trim(),
      city: form.city.trim(),
      pincode: form.pincode.trim(),
      latitude: form.latitude === "" ? undefined : Number(form.latitude),
      longitude: form.longitude === "" ? undefined : Number(form.longitude),
      email: form.email.trim().toLowerCase(),
      contactNumber: form.contactNumber,
    }
    if (form.password) body.password = form.password

    setSaving(true)
    try {
      let created = null
      if (isEdit) {
        await hubAPI.updateOutlet(outlet._id, body)
        toast.success("Outlet updated")
      } else {
        const res = await hubAPI.createOutlet(body)
        created = res?.data?.data?.outlet || null
        toast.success("Outlet created")
      }
      onSaved(created)
      onClose()
    } catch (err) {
      toast.error(apiMessage(err, "Could not save outlet"))
    } finally {
      setSaving(false)
    }
  }

  const input =
    "w-full rounded-xl border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-[#B80B3D]"

  return (
    <div className="fixed inset-0 z-[200] flex items-end justify-center bg-black/50 sm:items-center">
      <form
        onSubmit={submit}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">{isEdit ? "Edit outlet" : "Add outlet"}</h2>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-gray-100" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block text-xs font-semibold text-gray-600">
            Outlet name
            <input className={`${input} mt-1`} value={form.name} onChange={set("name")} placeholder="e.g. Pizza Hut – Indiranagar" />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Address
            <textarea className={`${input} mt-1`} rows={2} value={form.address} onChange={set("address")} placeholder="Full outlet address" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-gray-600">
              City
              <input className={`${input} mt-1`} value={form.city} onChange={set("city")} />
            </label>
            <label className="block text-xs font-semibold text-gray-600">
              Pincode
              <input className={`${input} mt-1`} inputMode="numeric" value={form.pincode} onChange={set("pincode")} />
            </label>
          </div>
          <div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs font-semibold text-gray-600">
                Latitude
                <input className={`${input} mt-1`} inputMode="decimal" value={form.latitude} onChange={set("latitude")} />
              </label>
              <label className="block text-xs font-semibold text-gray-600">
                Longitude
                <input className={`${input} mt-1`} inputMode="decimal" value={form.longitude} onChange={set("longitude")} />
              </label>
            </div>
            <button
              type="button"
              onClick={useMyLocation}
              disabled={locating}
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-[#B80B3D] disabled:opacity-60"
            >
              {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPin className="h-3.5 w-3.5" />}
              Use my current location (be at the outlet)
            </button>
          </div>
          <label className="block text-xs font-semibold text-gray-600">
            Contact number
            <input className={`${input} mt-1`} inputMode="numeric" maxLength={10} value={form.contactNumber} onChange={(e) => setForm((f) => ({ ...f, contactNumber: e.target.value.replace(/\D/g, "").slice(0, 10) }))} placeholder="10 digit mobile number" />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            Login email
            <input className={`${input} mt-1`} type="email" autoComplete="off" value={form.email} onChange={set("email")} placeholder="outlet@email.com" />
          </label>
          <label className="block text-xs font-semibold text-gray-600">
            {isEdit ? "New password (leave blank to keep current)" : "Password"}
            <input className={`${input} mt-1`} type="password" autoComplete="new-password" value={form.password} onChange={set("password")} placeholder="Minimum 6 characters" />
          </label>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#B80B3D] py-3 text-sm font-bold text-white disabled:opacity-60"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {isEdit ? "Save changes" : "Create outlet"}
        </button>
      </form>
    </div>
  )
}

export default function HubOutlets() {
  const goBack = useRestaurantBackNavigation()
  const [loading, setLoading] = useState(true)
  const [outlets, setOutlets] = useState([])
  const [earnings, setEarnings] = useState(null)
  const [modal, setModal] = useState({ open: false, outlet: null })
  const [busyId, setBusyId] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [listRes, earnRes] = await Promise.all([hubAPI.listOutlets(), hubAPI.getEarnings()])
      setOutlets(listRes?.data?.data?.outlets || [])
      setEarnings(earnRes?.data?.data || null)
    } catch (err) {
      toast.error(apiMessage(err, "Could not load outlets"))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const earningFor = (id) => earnings?.restaurants?.find((r) => r.restaurantId === String(id))

  const openOutlet = async (outlet) => {
    setBusyId(outlet._id)
    try {
      const res = await hubAPI.switchToOutlet(outlet._id)
      enterOutletSession(res?.data?.data || res?.data)
      // Full reload so every page and context re-reads the outlet session.
      window.location.assign("/food/restaurant")
    } catch (err) {
      toast.error(apiMessage(err, "Could not open outlet"))
      setBusyId("")
    }
  }

  const toggleActive = async (outlet) => {
    setBusyId(outlet._id)
    try {
      await hubAPI.updateOutlet(outlet._id, { isActive: outlet.isActive === false })
      toast.success(outlet.isActive === false ? "Outlet activated" : "Outlet deactivated")
      await load()
    } catch (err) {
      toast.error(apiMessage(err, "Could not update outlet"))
    } finally {
      setBusyId("")
    }
  }

  const copyMenu = async (outlet, { ask = true } = {}) => {
    if (ask && !window.confirm(`Copy your menu into "${outlet.restaurantName}"? Items it already has (same name) are skipped. After copying, the two menus are independent.`)) return
    setBusyId(outlet._id)
    try {
      const res = await hubAPI.copyMenu(outlet._id)
      const r = res?.data?.data || {}
      toast.success(`Menu copied: ${r.itemsCopied || 0} items, ${r.addonsCopied || 0} add-ons`)
    } catch (err) {
      toast.error(apiMessage(err, "Could not copy menu"))
    } finally {
      setBusyId("")
    }
  }

  const onOutletSaved = async (created) => {
    await load()
    if (created?._id && window.confirm(`Copy your menu into "${created.restaurantName}" now? You can also do this later.`)) {
      await copyMenu(created, { ask: false })
    }
  }

  const removeOutlet = async (outlet) => {
    if (!window.confirm(`Remove "${outlet.restaurantName}"? Its past orders and earnings are kept, but it can no longer log in or take orders.`)) return
    setBusyId(outlet._id)
    try {
      await hubAPI.deleteOutlet(outlet._id)
      toast.success("Outlet removed")
      await load()
    } catch (err) {
      toast.error(apiMessage(err, "Could not remove outlet"))
    } finally {
      setBusyId("")
    }
  }

  const total = earnings?.total
  const main = earnings?.restaurants?.find((r) => r.isMain)

  return (
    <div className="min-h-full bg-gray-100 pb-24">
      <div className="flex items-center gap-3 bg-white px-4 py-3 shadow-sm">
        <button onClick={goBack} className="rounded-full p-1.5 hover:bg-gray-100" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="flex-1 text-base font-bold text-gray-900">Hub &amp; franchise outlets</h1>
        <button
          onClick={() => setModal({ open: true, outlet: null })}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#B80B3D] px-3.5 py-2 text-xs font-bold text-white"
        >
          <Plus className="h-4 w-4" /> Add outlet
        </button>
      </div>

      <div className="space-y-4 p-4">
        {/* Combined earnings */}
        <div className="rounded-3xl bg-gradient-to-r from-[#B80B3D] to-[#66001D] p-5 text-white shadow-lg">
          <div className="flex items-center gap-2 text-xs font-semibold text-white/80">
            <IndianRupee className="h-4 w-4" /> Combined earnings (all branches)
          </div>
          <div className="mt-1 text-3xl font-black">{money(total?.earned)}</div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
            <div className="rounded-xl bg-white/15 py-2">
              <div className="font-bold">{money(total?.available)}</div>
              <div className="text-white/75">Available</div>
            </div>
            <div className="rounded-xl bg-white/15 py-2">
              <div className="font-bold">{money(total?.pendingWithdrawals)}</div>
              <div className="text-white/75">Pending payout</div>
            </div>
            <div className="rounded-xl bg-white/15 py-2">
              <div className="font-bold">{money(total?.withdrawn)}</div>
              <div className="text-white/75">Withdrawn</div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-gray-500" />
          </div>
        ) : (
          <>
            {/* Main restaurant row */}
            <div className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm">
              <div className="rounded-xl bg-[#B80B3D]/10 p-2.5">
                <Building2 className="h-5 w-5 text-[#B80B3D]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-gray-900">{main?.name || "Main restaurant"}</div>
                <div className="text-[11px] text-gray-500">Main restaurant (you)</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-gray-900">{money(main?.earned)}</div>
                <div className="text-[10px] text-gray-500">earned</div>
              </div>
            </div>

            {outlets.length === 0 && (
              <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
                <Store className="mx-auto h-8 w-8 text-gray-400" />
                <p className="mt-2 text-sm font-semibold text-gray-700">No outlets yet</p>
                <p className="mt-1 text-xs text-gray-500">Add an outlet to let it take its own orders. You can open and manage it from here.</p>
              </div>
            )}

            {outlets.map((outlet) => {
              const inactive = outlet.isActive === false
              const earn = earningFor(outlet._id)
              const busy = busyId === outlet._id
              return (
                <div key={outlet._id} className={`rounded-2xl bg-white p-4 shadow-sm ${inactive ? "opacity-70" : ""}`}>
                  <div className="flex items-start gap-3">
                    <div className="rounded-xl bg-indigo-50 p-2.5">
                      <Store className="h-5 w-5 text-indigo-600" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-bold text-gray-900">{outlet.restaurantName}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[9px] font-black ${inactive ? "bg-gray-100 text-gray-600" : "bg-emerald-50 text-emerald-700"}`}>
                          {inactive ? "INACTIVE" : "ACTIVE"}
                        </span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] text-gray-500">
                        {outlet.location?.formattedAddress || outlet.addressLine1 || "No address"}
                      </div>
                      <div className="mt-0.5 text-[11px] text-gray-500">
                        {outlet.franchiseLoginId || outlet.ownerEmail} · {outlet.ownerPhone || outlet.primaryContactNumber}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-gray-900">{money(earn?.earned)}</div>
                      <div className="text-[10px] text-gray-500">earned</div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      disabled={busy || inactive}
                      onClick={() => openOutlet(outlet)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#B80B3D] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />} Open
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => setModal({ open: true, outlet })}
                      className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 px-3.5 py-1.5 text-xs font-bold text-gray-700 disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => copyMenu(outlet)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 px-3.5 py-1.5 text-xs font-bold text-gray-700 disabled:opacity-50"
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy menu
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => toggleActive(outlet)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 px-3.5 py-1.5 text-xs font-bold text-gray-700 disabled:opacity-50"
                    >
                      <Power className="h-3.5 w-3.5" /> {inactive ? "Activate" : "Deactivate"}
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => removeOutlet(outlet)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-red-200 px-3.5 py-1.5 text-xs font-bold text-red-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>

      <OutletFormModal
        open={modal.open}
        outlet={modal.outlet}
        onClose={() => setModal({ open: false, outlet: null })}
        onSaved={onOutletSaved}
      />
    </div>
  )
}
