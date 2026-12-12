import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Edit, Loader2, LocateFixed, MapPin, Plus, Save, Search, Trash2, X, Zap } from "lucide-react"
import { Button } from "@food/components/ui/button"
import { adminAPI } from "@food/api"
import { createPortal } from "react-dom"
import { loadGoogleMaps } from "@food/utils/googleMapsLoader"
import { toast } from "sonner"

const MAX_AREAS = 50
const MAX_RADIUS_KM = 100
const DEFAULT_LABEL = "Surge charges"
const INDIA_CENTER = { lat: 20.5937, lng: 78.9629 }

const emptyDraft = () => ({
  id: "",
  name: "",
  zoneId: "",
  latitude: "",
  longitude: "",
  radiusKm: "",
  amount: "",
  message: "",
  isActive: true,
})

const toDraft = (area = {}) => ({
  id: String(area._id || area.id || ""),
  name: String(area.name || ""),
  zoneId: String(area.zoneId?._id || area.zoneId || ""),
  latitude: area.center?.latitude != null ? String(area.center.latitude) : "",
  longitude: area.center?.longitude != null ? String(area.center.longitude) : "",
  radiusKm: area.radiusKm != null ? String(area.radiusKm) : "",
  amount: area.amount != null ? String(area.amount) : "",
  message: String(area.message || ""),
  isActive: area.isActive !== false,
})

const toPayload = (draft) => ({
  ...(draft.id ? { _id: draft.id } : {}),
  name: String(draft.name || "").trim(),
  zoneId: draft.zoneId,
  center: { latitude: Number(draft.latitude), longitude: Number(draft.longitude) },
  radiusKm: Number(draft.radiusKm),
  amount: Number(draft.amount),
  message: String(draft.message || "").trim(),
  isActive: draft.isActive !== false,
})

const zonePath = (zone) =>
  (zone?.coordinates || [])
    .map((c) => ({ lat: Number(c.latitude ?? c.lat), lng: Number(c.longitude ?? c.lng) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))

/** Ray-casting point-in-polygon for [{ lat, lng }] paths (no Google "geometry" library needed). */
const pointInPath = (lat, lng, path) => {
  if (!Array.isArray(path) || path.length < 3) return false
  let inside = false
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const crosses =
      path[i].lat > lat !== path[j].lat > lat &&
      lng < ((path[j].lng - path[i].lng) * (lat - path[i].lat)) / (path[j].lat - path[i].lat) + path[i].lng
    if (crosses) inside = !inside
  }
  return inside
}

const validateDraft = (draft) => {
  if (!String(draft.name || "").trim()) return "Give this surge area a name"
  if (!draft.zoneId) return "Select the zone this surge belongs to"
  const lat = Number(draft.latitude)
  const lng = Number(draft.longitude)
  if (draft.latitude === "" || draft.longitude === "" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return "Click on the map to pick the centre point"
  }
  const radius = Number(draft.radiusKm)
  if (!Number.isFinite(radius) || radius <= 0) return "Radius must be greater than 0 km"
  if (radius > MAX_RADIUS_KM) return `Radius cannot be more than ${MAX_RADIUS_KM} km`
  const amount = Number(draft.amount)
  if (!Number.isFinite(amount) || amount <= 0) return "Surge amount must be greater than 0"
  if (String(draft.message || "").trim().length > 120) return "Message is too long (max 120 characters)"
  return ""
}

function SurgeAreaEditor({ initial, zones, onCancel, onDone }) {
  const [draft, setDraft] = useState(initial)
  const [mapLoading, setMapLoading] = useState(true)
  const [mapError, setMapError] = useState("")
  const [search, setSearch] = useState("")
  const [outsideZone, setOutsideZone] = useState(false)

  const mapDivRef = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const circleRef = useRef(null)
  const zonePolyRef = useRef(null)
  const searchInputRef = useRef(null)
  const draftRef = useRef(draft)
  draftRef.current = draft

  const selectedZone = useMemo(
    () => zones.find((z) => String(z._id || z.id) === String(draft.zoneId)) || null,
    [zones, draft.zoneId],
  )

  const setCenter = useCallback((lat, lng) => {
    setDraft((prev) => ({
      ...prev,
      latitude: Number(lat).toFixed(6),
      longitude: Number(lng).toFixed(6),
    }))
  }, [])

  // Load Google Maps once and create the map.
  useEffect(() => {
    let cancelled = false
    const init = async () => {
      // Google calls this when the key is rejected (wrong key, billing off, referrer blocked).
      window.gm_authFailure = () => {
        if (!cancelled) {
          setMapError("Google rejected the Maps key. Check the key, billing and allowed websites in Google Cloud.")
          setMapLoading(false)
        }
      }
      try {
        const google = await loadGoogleMaps()
        if (!google?.maps) throw new Error("Google Maps did not start")
        // If another page loaded Maps without Places, pull it in now (search is optional).
        if (!google.maps.places && typeof google.maps.importLibrary === "function") {
          try {
            await google.maps.importLibrary("places")
          } catch {
            /* search box simply stays plain */
          }
        }
        if (cancelled || !mapDivRef.current) return

        const d = draftRef.current
        const hasCenter = Number.isFinite(Number(d.latitude)) && d.latitude !== "" && d.longitude !== ""
        const map = new google.maps.Map(mapDivRef.current, {
          center: hasCenter ? { lat: Number(d.latitude), lng: Number(d.longitude) } : INDIA_CENTER,
          zoom: hasCenter ? 14 : 5,
          streetViewControl: false,
          clickableIcons: false,
          gestureHandling: "greedy",
        })
        mapRef.current = map
        map.addListener("click", (e) => setCenter(e.latLng.lat(), e.latLng.lng()))

        if (searchInputRef.current && google.maps.places) {
          const ac = new google.maps.places.Autocomplete(searchInputRef.current, {
            componentRestrictions: { country: "in" },
          })
          ac.addListener("place_changed", () => {
            const loc = ac.getPlace()?.geometry?.location
            if (!loc) return
            map.setCenter(loc)
            map.setZoom(15)
            setCenter(loc.lat(), loc.lng())
          })
        }
        setMapLoading(false)
      } catch (error) {
        if (!cancelled) {
          const reason = String(error?.message || "")
          setMapError(
            /not configured/i.test(reason)
              ? "Google Maps key is not set. Add it in Admin > Environment settings."
              : `The map could not load${reason ? ` (${reason})` : ""}. Check the Google Maps key in Environment settings.`,
          )
          setMapLoading(false)
        }
      }
    }
    init()
    return () => {
      cancelled = true
      if (window.gm_authFailure) delete window.gm_authFailure
      mapRef.current = null
      markerRef.current = null
      circleRef.current = null
      zonePolyRef.current = null
    }
  }, [setCenter])

  // Draw the selected zone's boundary so the admin can see where the circle must sit.
  useEffect(() => {
    const google = window.google
    const map = mapRef.current
    if (!google?.maps || !map) return
    if (zonePolyRef.current) {
      zonePolyRef.current.setMap(null)
      zonePolyRef.current = null
    }
    const path = zonePath(selectedZone)
    if (path.length < 3) return
    zonePolyRef.current = new google.maps.Polygon({
      map,
      paths: path,
      strokeColor: "#2563eb",
      strokeOpacity: 0.9,
      strokeWeight: 2,
      fillColor: "#3b82f6",
      fillOpacity: 0.06,
      clickable: false,
    })
    if (draftRef.current.latitude === "") {
      const bounds = new google.maps.LatLngBounds()
      path.forEach((p) => bounds.extend(p))
      map.fitBounds(bounds)
    }
  }, [selectedZone, mapLoading])

  // Keep the marker + circle in step with the centre and radius fields.
  useEffect(() => {
    const google = window.google
    const map = mapRef.current
    if (!google?.maps || !map) return

    const lat = Number(draft.latitude)
    const lng = Number(draft.longitude)
    const hasCenter = draft.latitude !== "" && draft.longitude !== "" && Number.isFinite(lat) && Number.isFinite(lng)

    if (!hasCenter) {
      markerRef.current?.setMap(null)
      markerRef.current = null
      circleRef.current?.setMap(null)
      circleRef.current = null
      setOutsideZone(false)
      return
    }

    const position = { lat, lng }
    if (!markerRef.current) {
      markerRef.current = new google.maps.Marker({ map, position, draggable: true, title: "Drag to move the centre" })
      markerRef.current.addListener("dragend", (e) => setCenter(e.latLng.lat(), e.latLng.lng()))
    } else {
      markerRef.current.setPosition(position)
    }

    const radiusMeters = Number(draft.radiusKm) > 0 ? Number(draft.radiusKm) * 1000 : 0
    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        strokeColor: "#dc2626",
        strokeOpacity: 0.9,
        strokeWeight: 2,
        fillColor: "#ef4444",
        fillOpacity: 0.15,
        clickable: false,
      })
    }
    circleRef.current.setCenter(position)
    circleRef.current.setRadius(radiusMeters)
    circleRef.current.setVisible(radiusMeters > 0)

    const path = zonePath(selectedZone)
    setOutsideZone(path.length >= 3 ? !pointInPath(lat, lng, path) : false)
  }, [draft.latitude, draft.longitude, draft.radiusKm, selectedZone, mapLoading, setCenter])

  const useMyLocation = () => {
    if (!navigator.geolocation) return toast.error("Location is not available in this browser")
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter(pos.coords.latitude, pos.coords.longitude)
        mapRef.current?.setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        mapRef.current?.setZoom(15)
      },
      () => toast.error("Could not read your location"),
    )
  }

  const handleDone = () => {
    const error = validateDraft(draft)
    if (error) return toast.error(error)
    onDone(draft)
  }

  const inputClass =
    "w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none text-sm"

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-3">
      <style>{`.pac-container{z-index:100000 !important}`}</style>
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h3 className="text-lg font-bold text-slate-900">
            {draft.id ? "Edit surge area" : "Add surge area"}
          </h3>
          <button onClick={onCancel} className="rounded-full p-1.5 hover:bg-slate-100" aria-label="Close">
            <X className="h-5 w-5 text-slate-600" />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[320px_1fr]">
          <div className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Area name</label>
              <input
                className={inputClass}
                value={draft.name}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g. Vijay Nagar rush"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Zone</label>
              <select
                className={inputClass}
                value={draft.zoneId}
                onChange={(e) => setDraft({ ...draft, zoneId: e.target.value })}
              >
                <option value="">Select zone</option>
                {zones.map((z) => (
                  <option key={z._id || z.id} value={z._id || z.id}>
                    {z.name || z.zoneName}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-xs text-slate-500">
                Surge applies only to customers inside this zone and inside the circle.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700">Radius (km)</label>
                <input
                  type="number"
                  min="0"
                  max={MAX_RADIUS_KM}
                  step="0.1"
                  className={inputClass}
                  value={draft.radiusKm}
                  onChange={(e) => setDraft({ ...draft, radiusKm: e.target.value })}
                  placeholder="2"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold text-slate-700">Surge amount (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  className={inputClass}
                  value={draft.amount}
                  onChange={(e) => setDraft({ ...draft, amount: e.target.value })}
                  placeholder="30"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">Message for customers</label>
              <input
                className={inputClass}
                value={draft.message}
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, message: e.target.value })}
                placeholder={DEFAULT_LABEL}
              />
              <p className="mt-1 text-xs text-slate-500">Shown next to the charge. Empty shows "{DEFAULT_LABEL}".</p>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={draft.isActive}
                onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })}
              />
              Active
            </label>

            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-semibold text-slate-700">Centre point</p>
              {draft.latitude !== "" ? (
                <p className="mt-0.5">
                  {draft.latitude}, {draft.longitude}
                </p>
              ) : (
                <p className="mt-0.5">Not set. Click on the map.</p>
              )}
            </div>

            {outsideZone && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                The centre is outside the selected zone. Surge applies only inside the zone, so only the part of
                the circle inside the zone will charge.
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchInputRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search a place to jump there"
                  className={`${inputClass} pl-9`}
                />
              </div>
              <Button type="button" variant="outline" onClick={useMyLocation} className="gap-1.5">
                <LocateFixed className="h-4 w-4" />
                My location
              </Button>
            </div>

            <div className="relative h-[420px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              <div ref={mapDivRef} className="h-full w-full" />
              {mapLoading && (
                <div className="absolute inset-0 flex items-center justify-center bg-white/70">
                  <Loader2 className="h-6 w-6 animate-spin text-green-600" />
                </div>
              )}
              {mapError && (
                <div className="absolute inset-0 flex items-center justify-center bg-white p-6 text-center text-sm text-slate-600">
                  {mapError}
                </div>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Click the map to place the centre. Drag the pin to move it. Blue outline is the zone, red circle is
              the surge area.
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-3 border-t border-slate-200 px-5 py-4">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={handleDone} className="bg-green-600 text-white hover:bg-green-700">
            {draft.id ? "Update area" : "Add area"}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/**
 * "Surge charges for users": circle-based surge areas, each tied to a zone.
 * Has its own save button so it never interferes with the main fee form.
 */
export default function SurgeAreasSection() {
  const [areas, setAreas] = useState([])
  const [zones, setZones] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [editing, setEditing] = useState(null)

  const zoneName = useCallback(
    (id) => {
      const z = zones.find((item) => String(item._id || item.id) === String(id))
      return z ? z.name || z.zoneName : "Unknown zone"
    },
    [zones],
  )

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        setLoading(true)
        const [feeRes, zoneRes] = await Promise.all([adminAPI.getFeeSettings(), adminAPI.getZones({ limit: 1000 })])
        if (cancelled) return
        setAreas(feeRes?.data?.data?.feeSettings?.surgeAreas || [])
        setZones(zoneRes?.data?.data?.zones || [])
      } catch {
        if (!cancelled) toast.error("Failed to load surge areas")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  const handleDone = (draft) => {
    const payload = toPayload(draft)
    setAreas((prev) => {
      if (draft.id && prev.some((a) => String(a._id) === draft.id)) {
        return prev.map((a) => (String(a._id) === draft.id ? { ...a, ...payload } : a))
      }
      return [...prev, payload]
    })
    setEditing(null)
    setDirty(true)
  }

  const toggleActive = (index) => {
    setAreas((prev) => prev.map((a, i) => (i === index ? { ...a, isActive: a.isActive === false } : a)))
    setDirty(true)
  }

  const removeArea = (index) => {
    if (!window.confirm(`Delete "${areas[index]?.name}"?`)) return
    setAreas((prev) => prev.filter((_, i) => i !== index))
    setDirty(true)
  }

  const handleSave = async () => {
    try {
      setSaving(true)
      const response = await adminAPI.createOrUpdateFeeSettings({ surgeAreas: areas })
      if (response?.data?.success) {
        setAreas(response.data.data?.feeSettings?.surgeAreas || [])
        setDirty(false)
        toast.success("Surge areas saved")
      } else {
        toast.error(response?.data?.message || "Failed to save surge areas")
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to save surge areas")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-500">
              <Zap className="h-5 w-5 text-white" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">Surge charges for users</h2>
              <p className="mt-1 text-sm text-slate-500">
                Add a fixed extra charge for customers inside a circle on the map. It shows as a separate line at
                checkout, has no GST, and goes entirely to the platform. If circles overlap, only the highest
                amount applies.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={loading || areas.length >= MAX_AREAS}
              onClick={() => setEditing(emptyDraft())}
              className="gap-1.5"
            >
              <Plus className="h-4 w-4" />
              Add surge area
            </Button>
            <Button
              onClick={handleSave}
              disabled={!dirty || saving || loading}
              className="gap-1.5 bg-green-600 text-white hover:bg-green-700"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? "Saving..." : "Save surge areas"}
            </Button>
          </div>
        </div>

        {dirty && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            You have unsaved changes. Click "Save surge areas" to apply them to customers.
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-green-600" />
          </div>
        ) : areas.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center">
            <MapPin className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 font-semibold text-slate-800">No surge areas yet</p>
            <p className="mt-1 text-sm text-slate-500">Customers are not charged any surge right now.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Area</th>
                  <th className="px-3 py-2">Zone</th>
                  <th className="px-3 py-2">Radius</th>
                  <th className="px-3 py-2">Charge</th>
                  <th className="px-3 py-2">Message</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {areas.map((area, index) => (
                  <tr key={area._id || `new-${index}`} className="border-b border-slate-100">
                    <td className="px-3 py-3 font-semibold text-slate-900">{area.name}</td>
                    <td className="px-3 py-3 text-slate-700">{zoneName(area.zoneId)}</td>
                    <td className="px-3 py-3 text-slate-700">{area.radiusKm} km</td>
                    <td className="px-3 py-3 font-semibold text-slate-900">₹{area.amount}</td>
                    <td className="px-3 py-3 text-slate-600">{area.message || DEFAULT_LABEL}</td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => toggleActive(index)}
                        className={`rounded-full px-3 py-1 text-xs font-semibold ${
                          area.isActive === false
                            ? "bg-slate-100 text-slate-600"
                            : "bg-green-50 text-green-700"
                        }`}
                      >
                        {area.isActive === false ? "Off" : "On"}
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setEditing(toDraft(area))}
                          className="rounded-lg p-2 text-blue-600 hover:bg-blue-50"
                          aria-label={`Edit ${area.name}`}
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeArea(index)}
                          className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                          aria-label={`Delete ${area.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <SurgeAreaEditor initial={editing} zones={zones} onCancel={() => setEditing(null)} onDone={handleDone} />
      )}
    </div>
  )
}
