import { useEffect, useRef, useState } from "react"
import { BellRing, Loader2, Pause, Play } from "lucide-react"
import { toast } from "sonner"
import { getMediaUrl } from "@/shared/utils/media.js"
import { syncOrderRing, selectOrderRing } from "@food/utils/orderRing"

/** Profile card: listen to the admin's rings and pick the one that plays for a new order. */
export default function OrderRingPicker({ app }) {
  const [data, setData] = useState(null)
  const [saving, setSaving] = useState(null)
  const [playing, setPlaying] = useState(null)
  const audioRef = useRef(null)

  useEffect(() => {
    let alive = true
    syncOrderRing(app)
      .then((next) => alive && setData(next))
      .catch(() => alive && setData({ rings: [], selectedId: "" }))
    return () => {
      alive = false
      audioRef.current?.pause()
    }
  }, [app])

  const stop = () => {
    audioRef.current?.pause()
    audioRef.current = null
    setPlaying(null)
  }

  const preview = (ring) => {
    if (playing === ring.id) return stop()
    stop()
    const audio = new Audio(getMediaUrl(ring.url))
    audio.onended = () => setPlaying(null)
    audio.play().then(() => setPlaying(ring.id)).catch(() => toast.error("Could not play this sound"))
    audioRef.current = audio
  }

  const choose = async (ringId) => {
    if (saving !== null || ringId === data.selectedId) return
    setSaving(ringId)
    try {
      setData(await selectOrderRing(app, ringId))
      toast.success("Order ring updated")
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to update the ring")
      setData(await syncOrderRing(app).catch(() => data))
    } finally {
      setSaving(null)
    }
  }

  const options = [{ id: "", fileName: "Default ring" }, ...(data?.rings || [])]

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4">
      <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
        <BellRing className="w-4 h-4" />
        New order ring
      </h3>
      <p className="mt-0.5 text-xs text-gray-500">Choose the sound that plays for a new order.</p>
      {!data ? (
        <Loader2 className="mt-3 w-5 h-5 animate-spin text-gray-400" />
      ) : (
        <ul className="mt-3 space-y-2">
          {options.map((ring) => (
            <li key={ring.id || "default"} className="flex items-center gap-3">
              <label className="flex flex-1 min-w-0 items-center gap-3 cursor-pointer">
                <input
                  type="radio"
                  name={`order-ring-${app}`}
                  checked={data.selectedId === ring.id}
                  disabled={saving !== null}
                  onChange={() => choose(ring.id)}
                />
                <span className="truncate text-sm text-gray-800">{ring.fileName || "Ring"}</span>
                {saving === ring.id && <Loader2 className="w-3.5 h-3.5 animate-spin text-gray-400" />}
              </label>
              {ring.url && (
                <button
                  type="button"
                  onClick={() => preview(ring)}
                  aria-label={playing === ring.id ? "Stop" : "Play"}
                  className="h-8 w-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-700 hover:bg-gray-50">
                  {playing === ring.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
