import { useEffect, useRef, useState } from "react"
import { CheckCircle2, ChevronRight, KeyRound, Locate, Navigation, X } from "lucide-react"
import { loadGoogleMaps } from "@food/utils/googleMapsLoader"
import { useAppLocation } from "@food/hooks/useAppLocation"
import { RESTAURANT_PIN_SVG } from "@food/constants/mapIcons"

// Same clean light map theme used by DeliveryV2/components/map/LiveMap.jsx
const MAP_STYLES = [
  { elementType: "geometry", stylers: [{ color: "#f5f5f5" }] },
  { elementType: "labels.icon", stylers: [{ visibility: "off" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#616161" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#f5f5f5" }] },
  { featureType: "administrative.land_parcel", elementType: "labels.text.fill", stylers: [{ color: "#bdbdbd" }] },
  { featureType: "poi", elementType: "geometry", stylers: [{ color: "#eeeeee" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#ffffff" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#c9c9c9" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#9e9e9e" }] },
]

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (v) => (v * Math.PI) / 180
  const R = 6371
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function formatDistance(km) {
  if (!Number.isFinite(km)) return ""
  if (km < 1) return `${Math.max(10, Math.round(km * 1000))} m`
  return `${km.toFixed(1)} km`
}

function calcHeading(from, to) {
  if (!from || !to) return 0
  const toRad = (v) => (v * Math.PI) / 180
  const dLng = toRad(to.lng - from.lng)
  const lat1 = toRad(from.lat)
  const lat2 = toRad(to.lat)
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

function MapReachedSlider({ busy = false, arrived = false, onConfirm }) {
  const trackRef = useRef(null)
  const draggingRef = useRef(false)
  const startXRef = useRef(0)
  const [offset, setOffset] = useState(0)
  const [maxOffset, setMaxOffset] = useState(200)
  const thumbSize = 44

  useEffect(() => {
    const measure = () => {
      if (!trackRef.current) return
      setMaxOffset(Math.max(80, trackRef.current.clientWidth - thumbSize - 8))
    }
    measure()
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [])

  const progress = maxOffset > 0 ? Math.min(1, offset / maxOffset) : 0

  const handleStart = (clientX) => {
    if (busy) return
    draggingRef.current = true
    startXRef.current = clientX - offset
  }

  const handleMove = (clientX) => {
    if (!draggingRef.current || busy) return
    setOffset(Math.max(0, Math.min(maxOffset, clientX - startXRef.current)))
  }

  const handleEnd = () => {
    if (!draggingRef.current) return
    draggingRef.current = false
    if (offset >= maxOffset * 0.8) {
      setOffset(maxOffset)
      onConfirm?.()
    } else {
      setOffset(0)
    }
  }

  return (
    <div
      ref={trackRef}
      onPointerMove={(e) => handleMove(e.clientX)}
      onPointerUp={handleEnd}
      onPointerCancel={handleEnd}
      onPointerLeave={handleEnd}
      className={`relative h-12 w-full select-none overflow-hidden rounded-full border-2 p-1 touch-none transition ${
        arrived
          ? "border-emerald-500 bg-emerald-50"
          : "border-[#7e3866]/30 bg-[#7e3866]/10"
      }`}
    >
      <div
        className={`pointer-events-none absolute inset-y-0 left-0 rounded-full ${
          arrived ? "bg-emerald-500/20" : "bg-[#7e3866]/15"
        }`}
        style={{ width: `${Math.max(0, offset + thumbSize + 4)}px` }}
      />
      <div
        className={`pointer-events-none absolute inset-0 flex items-center justify-center pl-10 pr-4 text-xs font-extrabold tracking-wide ${
          arrived ? "text-emerald-700" : "text-[#7e3866]"
        }`}
        style={{ opacity: Math.max(0, 1 - progress * 1.4) }}
      >
        <span>{busy ? "Unlocking OTP…" : arrived ? "You arrived · Slide to unlock OTP" : "Slide when reached"}</span>
      </div>
      <button
        type="button"
        disabled={busy}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId)
          handleStart(e.clientX)
        }}
        style={{ transform: `translateX(${offset}px)` }}
        aria-label="Slide to confirm you reached the restaurant"
        className={`relative z-10 flex h-10 w-10 items-center justify-center rounded-full text-white shadow-md cursor-grab active:cursor-grabbing ${
          arrived ? "bg-emerald-600" : "bg-[#7e3866]"
        }`}
      >
        <ChevronRight className="h-5 w-5" strokeWidth={2.8} />
      </button>
    </div>
  )
}

/**
 * Fullscreen Take Away live tracking map styled like DeliveryV2/components/map/LiveMap.jsx:
 * - Clean light map theme
 * - `/MapRider.png` moving marker for the user (seeded from saved app location, then live GPS)
 * - Branded restaurant pin (`RESTAURANT_PIN_SVG`)
 * - Blue `#3b82f6` route polyline (Directions API with geodesic fallback so it never stays blank)
 * - Live distance/ETA + "Slide when reached" slider to unlock pickup OTP straight from the map
 */
export default function TakeawayNavigationMap({
  destination,
  onClose,
  customerReached = false,
  markingReached = false,
  onMarkReached,
  otp = "",
}) {
  const { location: savedLocation } = useAppLocation()
  const mapEl = useRef(null)
  const state = useRef({
    map: null,
    userMarker: null,
    routePolyline: null,
    fallbackPolyline: null,
    service: null,
    lastRouteAt: 0,
    lastPos: null,
    fitted: false,
    hasDirections: false,
  })
  const [info, setInfo] = useState(null)
  const [gpsStatus, setGpsStatus] = useState("locating") // "live" | "saved" | "locating" | "denied"
  const [error, setError] = useState("")

  const savedLat = Number(savedLocation?.latitude ?? savedLocation?.lat)
  const savedLng = Number(savedLocation?.longitude ?? savedLocation?.lng)
  const savedPointRef = useRef(null)
  if (Number.isFinite(savedLat) && Number.isFinite(savedLng)) {
    savedPointRef.current = { lat: savedLat, lng: savedLng }
  }

  useEffect(() => {
    let cancelled = false
    let watchId = null

    const restaurantIcon = (google) => ({
      url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(RESTAURANT_PIN_SVG)}`,
      scaledSize: new google.maps.Size(44, 44),
      anchor: new google.maps.Point(22, 42),
    })

    const riderIcon = (google) => ({
      url: "/MapRider.png",
      scaledSize: new google.maps.Size(56, 56),
      anchor: new google.maps.Point(28, 28),
    })

    const updateFallbackLine = (google, from, destPos) => {
      const s = state.current
      if (!s.map || s.hasDirections) return
      if (!s.fallbackPolyline) {
        s.fallbackPolyline = new google.maps.Polyline({
          map: s.map,
          path: [from, destPos],
          geodesic: true,
          strokeColor: "#3b82f6",
          strokeOpacity: 0.85,
          strokeWeight: 5,
          zIndex: 10,
        })
      } else {
        s.fallbackPolyline.setPath([from, destPos])
      }
    }

    const updateInfoFromCoords = (from, destPos) => {
      const km = haversineKm(from.lat, from.lng, destPos.lat, destPos.lng)
      setInfo((prev) =>
        prev?.fromDirections
          ? { ...prev, arrived: km <= 0.15 }
          : {
              distance: formatDistance(km),
              duration: `~${Math.max(1, Math.round(km * 3))} min`,
              arrived: km <= 0.15,
              fromDirections: false,
            },
      )
      return km
    }

    const drawRoute = (google, from, destPos) => {
      const s = state.current
      const now = Date.now()
      if (now - s.lastRouteAt < 12000) return
      s.lastRouteAt = now
      if (!s.service) return
      s.service.route(
        {
          origin: from,
          destination: destPos,
          travelMode: google.maps.TravelMode.DRIVING,
        },
        (result, status) => {
          if (cancelled) return
          if (status === "OK" && result?.routes?.[0]) {
            s.hasDirections = true
            if (s.fallbackPolyline) {
              s.fallbackPolyline.setMap(null)
              s.fallbackPolyline = null
            }
            const path = result.routes[0].overview_path
            if (!s.routePolyline) {
              s.routePolyline = new google.maps.Polyline({
                map: s.map,
                path,
                strokeColor: "#3b82f6",
                strokeOpacity: 0.92,
                strokeWeight: 7,
                zIndex: 12,
              })
            } else {
              s.routePolyline.setPath(path)
            }
            const leg = result.routes[0].legs[0]
            const meters = leg.distance?.value
            const km = Number.isFinite(meters) ? meters / 1000 : haversineKm(from.lat, from.lng, destPos.lat, destPos.lng)
            setInfo({
              distance: leg.distance?.text || formatDistance(km),
              duration: leg.duration?.text || `~${Math.max(1, Math.round(km * 3))} min`,
              arrived: km <= 0.15,
              fromDirections: true,
            })
            if (!s.fitted && s.map && result.routes[0].bounds) {
              s.fitted = true
              s.map.fitBounds(result.routes[0].bounds, { top: 80, right: 56, bottom: 180, left: 56 })
            }
          } else {
            updateFallbackLine(google, from, destPos)
          }
        },
      )
    }

    const applyUserPosition = (google, here, destPos, source) => {
      const s = state.current
      if (!s.map) return
      const heading = s.lastPos ? calcHeading(s.lastPos, here) : calcHeading(here, destPos)
      s.lastPos = here

      if (!s.userMarker) {
        s.userMarker = new google.maps.Marker({
          map: s.map,
          position: here,
          title: source === "live" ? "You (live)" : "Your location",
          zIndex: 999,
          icon: riderIcon(google),
        })
      } else {
        s.userMarker.setPosition(here)
      }

      if (heading && s.userMarker.setTitle) {
        s.userMarker.setTitle(source === "live" ? "You (live)" : "Your location")
      }

      updateInfoFromCoords(here, destPos)
      updateFallbackLine(google, here, destPos)

      if (!s.fitted) {
        s.fitted = true
        const bounds = new google.maps.LatLngBounds()
        bounds.extend(here)
        bounds.extend(destPos)
        s.map.fitBounds(bounds, { top: 80, right: 56, bottom: 180, left: 56 })
      }

      drawRoute(google, here, destPos)
    }

    ;(async () => {
      try {
        const google = await loadGoogleMaps()
        if (cancelled || !mapEl.current) return
        const s = state.current
        const destPos = { lat: Number(destination.lat), lng: Number(destination.lng) }

        s.map = new google.maps.Map(mapEl.current, {
          center: destPos,
          zoom: 15,
          disableDefaultUI: true,
          zoomControl: true,
          gestureHandling: "greedy",
          styles: MAP_STYLES,
        })

        // Branded Restaurant Pin (matches SharedOrderMap / LiveMap)
        new google.maps.Marker({
          map: s.map,
          position: destPos,
          title: destination.name || "Restaurant",
          icon: restaurantIcon(google),
          zIndex: 500,
        })

        s.service = new google.maps.DirectionsService()

        // Seed immediately from saved app location so the rider icon + blue route show right away!
        if (savedPointRef.current) {
          setGpsStatus("saved")
          applyUserPosition(google, savedPointRef.current, destPos, "saved")
        }

        if (!navigator.geolocation) {
          if (!savedPointRef.current) {
            setGpsStatus("denied")
            setError("Location is not available on this device.")
          }
          return
        }

        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            if (cancelled) return
            setError("")
            setGpsStatus("live")
            const here = { lat: pos.coords.latitude, lng: pos.coords.longitude }
            applyUserPosition(google, here, destPos, "live")
          },
          () => {
            if (cancelled) return
            if (!savedPointRef.current) {
              setGpsStatus("denied")
              setError("Allow location access to track your live route to the restaurant.")
            }
          },
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
        )
      } catch (err) {
        setGpsStatus("denied")
        setError(err?.message || "Could not load the map")
      }
    })()

    return () => {
      cancelled = true
      if (watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId)
    }
  }, [destination.lat, destination.lng, destination.name])

  const recenter = () => {
    const s = state.current
    if (!s.map || !window.google?.maps) return
    const destPos = { lat: Number(destination.lat), lng: Number(destination.lng) }
    if (s.userMarker) {
      const bounds = new window.google.maps.LatLngBounds()
      bounds.extend(s.userMarker.getPosition())
      bounds.extend(destPos)
      s.map.fitBounds(bounds, { top: 80, right: 56, bottom: 180, left: 56 })
    } else {
      s.map.panTo(destPos)
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-white">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 bg-white px-4 py-3 shadow-sm z-10">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-extrabold text-gray-900">
            <Navigation className="h-4 w-4 text-[#7e3866]" />
            Live Pickup Navigation
            {gpsStatus === "live" && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            )}
          </p>
          <p className="truncate text-xs text-gray-500">{destination.name}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-full p-2 text-gray-700 hover:bg-gray-100 transition"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Map Canvas */}
      <div className="relative flex-1 bg-gray-100">
        <div ref={mapEl} className="absolute inset-0" />

        {error && (
          <div className="absolute left-3 right-3 top-3 z-10 rounded-xl bg-white/95 px-3 py-2 text-xs font-medium text-red-600 shadow">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={recenter}
          aria-label="Fit route on map"
          className="absolute bottom-5 right-3 z-10 rounded-full bg-white p-3 shadow-lg hover:scale-105 active:scale-95 transition"
        >
          <Locate className="h-5 w-5 text-[#7e3866]" />
        </button>
      </div>

      {/* Bottom Live ETA + Slider / Unlocked OTP Sheet */}
      <div className="border-t border-gray-100 bg-white px-4 pt-3.5 pb-[max(env(safe-area-inset-bottom,0px),16px)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] space-y-3 z-10">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/MapRider.png"
              alt="You"
              onError={(e) => {
                e.currentTarget.style.display = "none"
              }}
              className="h-10 w-10 shrink-0 rounded-full bg-orange-50 p-0.5 object-contain border border-orange-200"
            />
            {info ? (
              <div className="min-w-0">
                <p className="text-base font-extrabold text-gray-900 leading-tight">
                  {info.arrived ? "You've arrived!" : info.duration}
                  {!info.arrived && (
                    <span className="ml-1.5 text-sm font-semibold text-gray-500">· {info.distance} away</span>
                  )}
                </p>
                <p className="truncate text-xs text-gray-500">
                  {info.arrived
                    ? "Slide below to unlock your pickup OTP"
                    : gpsStatus === "live"
                      ? `Heading to ${destination.name}`
                      : `Approx. route to ${destination.name}`}
                </p>
              </div>
            ) : (
              <div className="min-w-0">
                <p className="text-sm font-bold text-gray-900">Finding your location…</p>
                <p className="text-xs text-gray-500">Route will update automatically</p>
              </div>
            )}
          </div>
        </div>

        {customerReached ? (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700">
              <CheckCircle2 className="h-4 w-4" /> Reached · Show OTP
            </span>
            <span className="inline-flex items-center gap-1.5 text-xl font-black tracking-[0.3em] text-emerald-800">
              <KeyRound className="h-4 w-4" />
              {otp || "••••"}
            </span>
          </div>
        ) : (
          typeof onMarkReached === "function" && (
            <MapReachedSlider
              busy={markingReached}
              arrived={Boolean(info?.arrived)}
              onConfirm={onMarkReached}
            />
          )
        )}
      </div>
    </div>
  )
}
