import { useEffect, useState } from "react"
import { useParams } from "react-router-dom"
import { MapPin, Store, Bike, CheckCircle2, XCircle, Clock } from "lucide-react"
import { publicAPI } from "@food/api"
import SharedOrderMap from "@food/components/user/SharedOrderMap"

const STEPS = [
  { key: "placed", label: "Order placed" },
  { key: "preparing", label: "Preparing your food" },
  { key: "ready", label: "Ready for pickup" },
  { key: "on_way", label: "On the way" },
  { key: "delivered", label: "Delivered" },
]

function stepIndex(status) {
  switch (String(status || "")) {
    case "created":
      return 0
    case "confirmed":
    case "preparing":
      return 1
    case "ready_for_pickup":
    case "reached_pickup":
      return 2
    case "picked_up":
    case "reached_drop":
      return 3
    case "delivered":
      return 4
    default:
      return 0
  }
}

function mapsUrl(loc) {
  return loc ? `https://www.google.com/maps?q=${loc.lat},${loc.lng}` : null
}

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

/** Public live-tracking page opened from the share link. No login. */
export default function PublicOrderTrack() {
  const { token } = useParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState("")
  const now = useNow()

  useEffect(() => {
    let stop = false
    let timer
    const load = async () => {
      try {
        const res = await publicAPI.trackSharedOrder(token)
        if (stop) return
        setData(res?.data?.data || null)
        setError("")
        if (res?.data?.data?.closed) return // no need to keep polling
      } catch (e) {
        if (stop) return
        setError(e?.response?.status === 404 ? "This tracking link is invalid or has expired." : "Could not load tracking. Retrying...")
      }
      timer = setTimeout(load, 10000)
    }
    load()
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [token])

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6 text-center text-sm text-gray-600">
        {error || "Loading order..."}
      </div>
    )
  }

  const cancelled = data.closed && !data.delivered
  const idx = stepIndex(data.status)
  const prepLeftSec = data.prepReadyBy && idx <= 1 ? Math.round((new Date(data.prepReadyBy).getTime() - now) / 1000) : null
  const riderUrl = mapsUrl(data.riderLocation)
  const destUrl = mapsUrl(data.destination?.location)

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="mx-auto max-w-md p-4">
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Order #{data.orderId}</p>
          <h1 className="mt-1 text-xl font-bold text-gray-900">
            {cancelled ? "Order cancelled" : data.delivered ? "Order delivered" : "Your order is on its way"}
          </h1>
          <p className="mt-1 flex items-center gap-1 text-sm text-gray-600">
            <Store className="h-4 w-4" /> {data.restaurant?.name}
          </p>
          {error && <p className="mt-2 text-xs text-amber-600">{error}</p>}
        </div>

        {!data.closed && (
          <div className="mt-4">
            <SharedOrderMap
              restaurant={data.restaurant?.location}
              destination={data.destination?.location}
              rider={data.riderLocation}
            />
          </div>
        )}

        {cancelled ? (
          <div className="mt-4 flex items-center gap-2 rounded-2xl bg-red-50 p-4 text-sm text-red-700">
            <XCircle className="h-5 w-5" /> This order was cancelled.
          </div>
        ) : (
          <div className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
            {prepLeftSec !== null && (
              <div className="mb-4 flex items-center gap-2 rounded-xl bg-orange-50 p-3 text-sm font-semibold text-orange-700">
                <Clock className="h-4 w-4" />
                {prepLeftSec > 0
                  ? `Food ready in ~${Math.floor(prepLeftSec / 60)}:${String(prepLeftSec % 60).padStart(2, "0")}`
                  : "Food is almost ready"}
              </div>
            )}
            <ol className="space-y-4">
              {STEPS.map((s, i) => (
                <li key={s.key} className="flex items-center gap-3">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      i <= idx ? "bg-green-600 text-white" : "bg-gray-200 text-gray-500"
                    }`}
                  >
                    {i <= idx ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
                  </span>
                  <span className={`text-sm ${i === idx ? "font-bold text-gray-900" : i < idx ? "text-gray-700" : "text-gray-400"}`}>
                    {s.label}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {!data.closed && (
          <div className="mt-4 space-y-3 rounded-2xl bg-white p-5 shadow-sm">
            {data.rider?.name && (
              <p className="flex items-center gap-2 text-sm text-gray-700">
                <Bike className="h-4 w-4" /> Delivery partner: <b>{data.rider.name}</b>
              </p>
            )}
            {riderUrl ? (
              <a href={riderUrl} target="_blank" rel="noreferrer" className="block rounded-xl bg-primary py-3 text-center text-sm font-semibold text-white">
                Open delivery partner in Google Maps
              </a>
            ) : (
              <p className="text-xs text-gray-500">The delivery partner will appear on the map once they pick up the order.</p>
            )}
          </div>
        )}

        <div className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
          <p className="flex items-start gap-2 text-sm text-gray-700">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Delivering to <b>{data.destination?.name || "you"}</b>
              <br />
              {data.destination?.address}
            </span>
          </p>
          {destUrl && (
            <a href={destUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs font-semibold text-primary">
              Open drop location in Maps
            </a>
          )}
          <div className="mt-4 border-t pt-3 text-sm text-gray-700">
            {(data.items || []).map((it, i) => (
              <p key={i}>
                {it.quantity} x {it.name}
              </p>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
