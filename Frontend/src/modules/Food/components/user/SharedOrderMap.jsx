import { useEffect, useMemo, useRef, useState } from "react"
import { GoogleMap, Marker, Polyline, useJsApiLoader } from "@react-google-maps/api"
import { useGoogleMapsApiKey } from "@food/utils/googleMapsApiKey"
import { RESTAURANT_PIN_SVG, CUSTOMER_PIN_SVG, RIDER_BIKE_SVG } from "@food/constants/mapIcons"

// Same loader id/libraries as DeliveryTrackingMap so the Google script is only loaded once.
const MAP_LIBRARIES = Object.freeze(["geometry", "places"])

const toIcon = (svg, size) => ({
  url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
  scaledSize: new window.google.maps.Size(size, size),
  anchor: new window.google.maps.Point(size / 2, size),
})

const riderIcon = (svg, size) => ({
  url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
  scaledSize: new window.google.maps.Size(size, size),
  anchor: new window.google.maps.Point(size / 2, size / 2),
})

const valid = (p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng))
const norm = (p) => (valid(p) ? { lat: Number(p.lat), lng: Number(p.lng) } : null)

/**
 * Read-only live map for the public "shared order" page:
 * restaurant pin, drop-off pin and the delivery partner's live position.
 */
export default function SharedOrderMap({ restaurant, destination, rider }) {
  const apiKey = useGoogleMapsApiKey()
  const { isLoaded, loadError } = useJsApiLoader(
    { id: "delivery-tracking-map", googleMapsApiKey: apiKey || "__pending__", libraries: MAP_LIBRARIES },
    [apiKey],
  )
  const mapRef = useRef(null)
  const userMovedRef = useRef(false)
  const [ready, setReady] = useState(false)

  const r = useMemo(() => norm(restaurant), [restaurant?.lat, restaurant?.lng])
  const d = useMemo(() => norm(destination), [destination?.lat, destination?.lng])
  const rd = useMemo(() => norm(rider), [rider?.lat, rider?.lng])

  // Keep every pin in view until the viewer starts moving the map themselves.
  useEffect(() => {
    if (!ready || !mapRef.current || userMovedRef.current) return
    const points = [r, d, rd].filter(Boolean)
    if (points.length === 0) return
    if (points.length === 1) {
      mapRef.current.setCenter(points[0])
      mapRef.current.setZoom(16)
      return
    }
    const bounds = new window.google.maps.LatLngBounds()
    points.forEach((p) => bounds.extend(p))
    mapRef.current.fitBounds(bounds, 48)
  }, [ready, r, d, rd])

  if (!apiKey || loadError) return null
  if (!isLoaded) return <div className="h-72 w-full animate-pulse rounded-2xl bg-gray-100" />
  if (!r && !d && !rd) return null

  return (
    <div className="h-72 w-full overflow-hidden rounded-2xl border border-gray-100 shadow-sm">
      <GoogleMap
        mapContainerStyle={{ width: "100%", height: "100%" }}
        center={rd || d || r}
        zoom={15}
        onLoad={(map) => {
          mapRef.current = map
          setReady(true)
        }}
        onDragStart={() => {
          userMovedRef.current = true
        }}
        onUnmount={() => {
          mapRef.current = null
          setReady(false)
        }}
        options={{ disableDefaultUI: true, zoomControl: true, gestureHandling: "greedy", clickableIcons: false }}
      >
        {r && <Marker position={r} icon={toIcon(RESTAURANT_PIN_SVG, 40)} title="Restaurant" />}
        {d && <Marker position={d} icon={toIcon(CUSTOMER_PIN_SVG, 40)} title="Delivery location" />}
        {rd && <Marker position={rd} icon={riderIcon(RIDER_BIKE_SVG, 44)} title="Delivery partner" zIndex={10} />}
        {rd && d && (
          <Polyline
            path={[rd, d]}
            options={{ strokeColor: "#3b82f6", strokeOpacity: 0.7, strokeWeight: 3, geodesic: true }}
          />
        )}
      </GoogleMap>
    </div>
  )
}
