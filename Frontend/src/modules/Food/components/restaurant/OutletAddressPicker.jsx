import { useEffect, useRef, useState } from "react"
import { Loader2, LocateFixed, MapPin, Search } from "lucide-react"
import { toast } from "sonner"
import { loadGoogleMaps } from "@food/utils/googleMapsLoader"

const INDIA_CENTER = { lat: 22.9734, lng: 78.6569 }

function validPoint(lat, lng) {
  if (lat === "" || lat == null || lng === "" || lng == null) return null
  const a = Number(lat)
  const b = Number(lng)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return { lat: a, lng: b }
}

/** City / pincode / area / state out of Google address_components. */
function partsFrom(components = []) {
  const get = (...types) =>
    components.find((c) => types.some((t) => c.types?.includes(t)))?.long_name || ""
  return {
    city: get("locality") || get("administrative_area_level_3", "administrative_area_level_2"),
    pincode: get("postal_code"),
    area: get("sublocality_level_1", "sublocality", "neighborhood"),
    state: get("administrative_area_level_1"),
  }
}

/**
 * Outlet address: type, pick a Google suggestion, and the coordinates, city,
 * pincode, area and state are filled in. Drag the pin / tap the map to fine-tune.
 *
 * onChange({ address?, latitude?, longitude?, city?, pincode?, area?, state? })
 */
export default function OutletAddressPicker({ address = "", latitude, longitude, onChange, inputClassName = "" }) {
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
  const [locating, setLocating] = useState(false)

  useEffect(() => {
    setText(address || "")
  }, [address])

  const point = validPoint(latitude, longitude)

  // Pin placed by hand (drag / map tap / my location) -> coordinates + reverse-geocoded address.
  const setFromLatLng = (latLng) => {
    const marker = markerRef.current
    const map = mapRef.current
    if (!marker || !map) return
    const next = { latitude: Number(latLng.lat().toFixed(6)), longitude: Number(latLng.lng().toFixed(6)) }
    marker.setPosition(latLng)
    marker.setVisible(true)
    geocoderRef.current?.geocode({ location: latLng }, (results, geoStatus) => {
      const best = geoStatus === "OK" ? results?.[0] : null
      if (best?.formatted_address) setText(best.formatted_address)
      onChangeRef.current?.(
        best
          ? { ...next, address: best.formatted_address, ...partsFrom(best.address_components) }
          : next,
      )
    })
  }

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
        const start = validPoint(latitude, longitude)
        const map = new google.maps.Map(mapDivRef.current, {
          center: start || INDIA_CENTER,
          zoom: start ? 16 : 5,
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

        marker.addListener("dragend", (e) => setFromLatLng(e.latLng))
        map.addListener("click", (e) => setFromLatLng(e.latLng))

        if (inputRef.current && google.maps.places) {
          const ac = new google.maps.places.Autocomplete(inputRef.current, {
            componentRestrictions: { country: "in" },
            fields: ["formatted_address", "geometry", "name", "address_components"],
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
            map.setZoom(17)
            onChangeRef.current?.({
              address: formatted,
              latitude: Number(loc.lat().toFixed(6)),
              longitude: Number(loc.lng().toFixed(6)),
              ...partsFrom(place.address_components),
            })
          })
        }
        setStatus("ready")
      } catch (err) {
        if (cancelled) return
        const reason = String(err?.message || "")
        setError(
          /not configured/i.test(reason)
            ? "Google Maps key is not set. Please contact support."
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

  // Coordinates set from outside (edit form loaded) -> move the pin.
  useEffect(() => {
    const marker = markerRef.current
    const map = mapRef.current
    if (!marker || !map || !point) return
    const cur = marker.getPosition?.()
    if (cur && Math.abs(cur.lat() - point.lat) < 1e-7 && Math.abs(cur.lng() - point.lng) < 1e-7) return
    marker.setPosition(point)
    marker.setVisible(true)
    map.setCenter(point)
    if (map.getZoom() < 12) map.setZoom(16)
  }, [point?.lat, point?.lng, status]) // eslint-disable-line react-hooks/exhaustive-deps

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Location is not supported on this device")
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false)
        const google = window.google
        if (!google?.maps || !mapRef.current) return
        const latLng = new google.maps.LatLng(pos.coords.latitude, pos.coords.longitude)
        mapRef.current.setCenter(latLng)
        mapRef.current.setZoom(17)
        setFromLatLng(latLng)
      },
      () => {
        toast.error("Could not read your location")
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  return (
    <div className="space-y-2">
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
            // Enter picks a suggestion; it must not submit the form
            if (e.key === "Enter") e.preventDefault()
          }}
          placeholder="Search outlet address on Google Maps…"
          autoComplete="off"
          className={`${inputClassName} pl-9`}
        />
      </div>

      <div className="relative h-48 overflow-hidden rounded-xl border border-gray-200 bg-gray-50">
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

      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1 text-[11px] text-gray-500">
          <MapPin className="h-3 w-3 shrink-0" />
          <span className="truncate">
            {point ? "Location pinned. Drag the pin to fine-tune." : "Pick a suggestion or tap the map to pin the outlet."}
          </span>
        </p>
        <button
          type="button"
          onClick={useMyLocation}
          disabled={locating || status !== "ready"}
          className="inline-flex shrink-0 items-center gap-1.5 text-xs font-bold text-[#B80B3D] disabled:opacity-60"
        >
          {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LocateFixed className="h-3.5 w-3.5" />}
          Use my location
        </button>
      </div>
    </div>
  )
}
