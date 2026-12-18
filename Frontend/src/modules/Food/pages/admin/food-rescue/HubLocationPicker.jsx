import { useEffect, useRef, useState } from "react"
import { Loader2, MapPin, Search } from "lucide-react"
import { loadGoogleMaps } from "@food/utils/googleMapsLoader"

const INDIA_CENTER = { lat: 22.9734, lng: 78.6569 }

function validPoint(lat, lng) {
  const a = Number(lat)
  const b = Number(lng)
  if (lat === "" || lat == null || lng === "" || lng == null) return null
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return { lat: a, lng: b }
}

/**
 * Hub location for Food Rescue: type an address, pick a Google suggestion, and the
 * latitude/longitude are filled in. The pin can be dragged (or the map clicked) to fine-tune.
 *
 * onChange({ address?, lat, lng }) — address is only sent when it changes.
 */
export default function HubLocationPicker({ address = "", lat, lng, onChange }) {
  const inputRef = useRef(null)
  const mapDivRef = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const geocoderRef = useRef(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const [status, setStatus] = useState("loading") // loading | ready | error
  const [error, setError] = useState("")
  const [text, setText] = useState(address || "")

  useEffect(() => {
    setText(address || "")
  }, [address])

  const point = validPoint(lat, lng)

  // Load Google Maps + Places once, wire up autocomplete, map and draggable pin.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const google = await loadGoogleMaps()
        if (!google?.maps) throw new Error("Google Maps did not start")
        if (!google.maps.places && typeof google.maps.importLibrary === "function") {
          try {
            await google.maps.importLibrary("places")
          } catch {
            /* suggestions unavailable; map still works */
          }
        }
        if (cancelled || !mapDivRef.current) return

        geocoderRef.current = new google.maps.Geocoder()
        const start = validPoint(lat, lng)
        const map = new google.maps.Map(mapDivRef.current, {
          center: start || INDIA_CENTER,
          zoom: start ? 15 : 5,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          clickableIcons: false,
          gestureHandling: "greedy",
        })
        mapRef.current = map

        const marker = new google.maps.Marker({
          map,
          position: start || null,
          draggable: true,
          visible: Boolean(start),
        })
        markerRef.current = marker

        // Pin moved by hand -> new coordinates + best-guess address
        const setFromMap = (latLng) => {
          const next = { lat: latLng.lat(), lng: latLng.lng() }
          marker.setPosition(latLng)
          marker.setVisible(true)
          geocoderRef.current?.geocode({ location: next }, (results, geoStatus) => {
            const formatted = geoStatus === "OK" ? results?.[0]?.formatted_address : ""
            if (formatted) setText(formatted)
            onChangeRef.current?.(formatted ? { ...next, address: formatted } : next)
          })
        }
        marker.addListener("dragend", (e) => setFromMap(e.latLng))
        map.addListener("click", (e) => setFromMap(e.latLng))

        if (inputRef.current && google.maps.places) {
          const ac = new google.maps.places.Autocomplete(inputRef.current, {
            componentRestrictions: { country: "in" },
            fields: ["formatted_address", "geometry", "name"],
          })
          ac.addListener("place_changed", () => {
            const place = ac.getPlace()
            const loc = place?.geometry?.location
            if (!loc) return
            const formatted = place.formatted_address || place.name || inputRef.current?.value || ""
            setText(formatted)
            marker.setPosition(loc)
            marker.setVisible(true)
            map.setCenter(loc)
            map.setZoom(16)
            onChangeRef.current?.({ address: formatted, lat: loc.lat(), lng: loc.lng() })
          })
        }
        setStatus("ready")
      } catch (err) {
        if (cancelled) return
        const reason = String(err?.message || "")
        setError(
          /not configured/i.test(reason)
            ? "Google Maps key is not set. Add it in Admin > Environment settings."
            : `Map could not load${reason ? ` (${reason})` : ""}.`,
        )
        setStatus("error")
      }
    })()
    return () => {
      cancelled = true
      markerRef.current?.setMap?.(null)
      markerRef.current = null
      mapRef.current = null
    }
    // Map is created once; later coordinate changes are synced below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep the pin in sync when coordinates change from outside (e.g. settings reloaded after save)
  useEffect(() => {
    const marker = markerRef.current
    const map = mapRef.current
    if (!marker || !map || !point) return
    const cur = marker.getPosition?.()
    if (cur && Math.abs(cur.lat() - point.lat) < 1e-7 && Math.abs(cur.lng() - point.lng) < 1e-7) return
    marker.setPosition(point)
    marker.setVisible(true)
    map.setCenter(point)
    if (map.getZoom() < 12) map.setZoom(15)
  }, [point?.lat, point?.lng]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-2">
      <label className="block text-sm">
        <span className="mb-1 block text-gray-600">Hub address</span>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              onChangeRef.current?.({ address: e.target.value })
            }}
            onKeyDown={(e) => {
              // Enter picks a suggestion; never submit anything else
              if (e.key === "Enter") e.preventDefault()
            }}
            placeholder="Search the hub address…"
            autoComplete="off"
            className="w-full rounded-md border border-gray-300 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <span className="mt-0.5 block text-xs text-gray-400">
          Start typing and pick a suggestion. Drag the pin or click the map to fine-tune.
        </span>
      </label>

      <div className="relative h-56 overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
        <div ref={mapDivRef} className="absolute inset-0" />
        {status === "loading" ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
          </div>
        ) : null}
        {status === "error" ? (
          <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-xs text-red-600">{error}</div>
        ) : null}
      </div>

      <p className="flex items-center gap-1 text-xs text-gray-500">
        <MapPin className="h-3 w-3" />
        {point ? `${point.lat.toFixed(6)}, ${point.lng.toFixed(6)}` : "No location picked yet"}
      </p>
    </div>
  )
}
