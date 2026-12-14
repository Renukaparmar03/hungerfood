import { useCallback, useEffect, useRef, useState } from "react"
import { Clock, X, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { deliveryAPI } from "@food/api"
import { useDeliveryStore } from "@/modules/DeliveryV2/store/useDeliveryStore"

// Monday first for display; value = JS weekday (0 = Sunday).
export const WEEK_DAYS = [
  { day: 1, label: "Monday" },
  { day: 2, label: "Tuesday" },
  { day: 3, label: "Wednesday" },
  { day: 4, label: "Thursday" },
  { day: 5, label: "Friday" },
  { day: 6, label: "Saturday" },
  { day: 0, label: "Sunday" },
]

const DEFAULT_START = "09:00"
const DEFAULT_END = "18:00"

export const formatSlotTime = (hhmm) => {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm || "")
  if (!match) return hhmm || ""
  let h = Number(match[1])
  const suffix = h >= 12 ? "PM" : "AM"
  h = h % 12 || 12
  return `${h}:${match[2]} ${suffix}`
}

const errMessage = (error, fallback) =>
  error?.response?.data?.message || error?.message || fallback

/**
 * Loads time-slot state, refreshes every minute and keeps the local online flag
 * in sync when the server took the rider offline (slot ended, no active order).
 */
export function useTimeSlot() {
  const setOnline = useDeliveryStore((s) => s.setOnline)
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(true)
  const mounted = useRef(true)

  const refresh = useCallback(async () => {
    try {
      const res = await deliveryAPI.getTimeSlot()
      const data = res?.data?.data || null
      if (!mounted.current) return data
      setState(data)
      if (data?.enabled) {
        const isOnlineLocal = useDeliveryStore.getState().isOnline
        const serverOffline = data.availabilityStatus !== "online"
        const mustBeOffline = !data.withinSlot && !data.hasActiveOrder
        if (isOnlineLocal && (serverOffline || mustBeOffline)) {
          setOnline(false)
        }
      }
      return data
    } catch {
      return null
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [setOnline])

  useEffect(() => {
    mounted.current = true
    refresh()
    const id = setInterval(refresh, 60 * 1000)
    return () => {
      mounted.current = false
      clearInterval(id)
    }
  }, [refresh])

  return { state, loading, refresh, setState }
}

function Sheet({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-[400] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl max-h-[88vh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 sticky top-0 bg-white z-10">
          <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
            <Clock className="w-4 h-4" /> {title}
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-gray-100" aria-label="Close">
            <X className="w-5 h-5 text-gray-600" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

/** Small on/off switch used in header and profile. */
export function SlotSwitch({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${checked ? "bg-emerald-500" : "bg-gray-300"} ${disabled ? "opacity-60" : ""}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${checked ? "translate-x-5" : ""}`}
      />
    </button>
  )
}

/** Mon–Sun weekly schedule editor (one slot per day). */
export function WeeklySlotModal({ isOpen, onClose, state, onSaved }) {
  const [rows, setRows] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    const next = {}
    WEEK_DAYS.forEach(({ day }) => {
      const found = (state?.weeklySlots || []).find((s) => s.day === day)
      next[day] = found
        ? { on: true, start: found.start, end: found.end }
        : { on: false, start: DEFAULT_START, end: DEFAULT_END }
    })
    setRows(next)
  }, [isOpen, state])

  if (!isOpen) return null

  const update = (day, patch) => setRows((r) => ({ ...r, [day]: { ...r[day], ...patch } }))

  const copyToAll = (day) => {
    const src = rows[day]
    setRows((r) => {
      const next = { ...r }
      WEEK_DAYS.forEach(({ day: d }) => {
        next[d] = { on: true, start: src.start, end: src.end }
      })
      return next
    })
  }

  const save = async () => {
    const weeklySlots = WEEK_DAYS.filter(({ day }) => rows[day]?.on).map(({ day }) => ({
      day,
      start: rows[day].start,
      end: rows[day].end,
    }))
    for (const s of weeklySlots) {
      if (!s.start || !s.end || s.end <= s.start) {
        const label = WEEK_DAYS.find((d) => d.day === s.day)?.label
        toast.error(`${label}: end time must be after start time`)
        return
      }
    }
    try {
      setSaving(true)
      const res = await deliveryAPI.saveTimeSlot({ weeklySlots })
      toast.success("Time slots saved")
      onSaved?.(res?.data?.data)
      onClose()
    } catch (error) {
      toast.error(errMessage(error, "Failed to save time slots"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet title="Weekly Time Slots" onClose={onClose}>
      <p className="text-xs text-gray-500 mb-4">
        Set the time you will be online each day. Leave a day off if you don't want to work.
        Today's slot can't be changed from here — use "Edit today's slot".
      </p>
      <div className="space-y-3">
        {WEEK_DAYS.map(({ day, label }) => {
          const row = rows[day]
          if (!row) return null
          return (
            <div key={day} className="rounded-2xl border border-gray-200 p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-gray-900">{label}</span>
                <SlotSwitch checked={row.on} onChange={(v) => update(day, { on: v })} />
              </div>
              {row.on && (
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="time"
                    value={row.start}
                    onChange={(e) => update(day, { start: e.target.value })}
                    className="flex-1 border border-gray-300 rounded-xl px-3 py-2 text-sm"
                  />
                  <span className="text-gray-400 text-xs">to</span>
                  <input
                    type="time"
                    value={row.end}
                    onChange={(e) => update(day, { end: e.target.value })}
                    className="flex-1 border border-gray-300 rounded-xl px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => copyToAll(day)}
                    className="text-[10px] font-bold text-emerald-600 underline shrink-0"
                  >
                    Copy to all
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
      <button
        onClick={save}
        disabled={saving}
        className="mt-5 w-full py-3 rounded-2xl bg-emerald-500 text-white font-black text-sm disabled:opacity-60 flex items-center justify-center gap-2"
      >
        {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save schedule
      </button>
    </Sheet>
  )
}

/** Edit only the times of today's slot (max 2 times a day). */
export function TodaySlotModal({ isOpen, onClose, state, onSaved, reason }) {
  const [start, setStart] = useState(DEFAULT_START)
  const [end, setEnd] = useState(DEFAULT_END)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (isOpen && state?.today) {
      setStart(state.today.start)
      setEnd(state.today.end)
    }
  }, [isOpen, state])

  if (!isOpen) return null

  const editsLeft = state?.editsLeft ?? 0
  const hasToday = Boolean(state?.today)

  const save = async () => {
    if (!start || !end || end <= start) {
      toast.error("End time must be after start time")
      return
    }
    try {
      setSaving(true)
      const res = await deliveryAPI.editTodayTimeSlot(start, end)
      toast.success("Today's slot updated")
      onSaved?.(res?.data?.data)
      onClose()
    } catch (error) {
      toast.error(errMessage(error, "Failed to update slot"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet title="Edit today's time slot" onClose={onClose}>
      {reason && <p className="text-sm text-amber-700 bg-amber-50 rounded-xl p-3 mb-4">{reason}</p>}
      {!hasToday ? (
        <p className="text-sm text-gray-600">
          You have no slot set for today. Add today's day in your weekly Time Slot schedule (Profile → Time Slot).
        </p>
      ) : editsLeft <= 0 ? (
        <p className="text-sm text-gray-600">
          You have used all {state?.maxEditsPerDay ?? 2} edits for today. Your next slot starts on your next
          scheduled day.
        </p>
      ) : (
        <>
          <p className="text-xs text-gray-500 mb-4">
            Change the time only. Edits left today: <b>{editsLeft}</b> of {state?.maxEditsPerDay ?? 2}. This
            change applies to today only.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="time"
              value={start}
              onChange={(e) => setStart(e.target.value)}
              className="flex-1 border border-gray-300 rounded-xl px-3 py-2.5 text-sm"
            />
            <span className="text-gray-400 text-xs">to</span>
            <input
              type="time"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              className="flex-1 border border-gray-300 rounded-xl px-3 py-2.5 text-sm"
            />
          </div>
          <button
            onClick={save}
            disabled={saving}
            className="mt-5 w-full py-3 rounded-2xl bg-emerald-500 text-white font-black text-sm disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />} Update slot
          </button>
        </>
      )}
    </Sheet>
  )
}

/** Compact control for the home header: switch + today's slot (tap to edit). */
export function TimeSlotHeaderControl({ timeSlot, onOpenWeekly, onOpenToday }) {
  const { state, refresh, setState } = timeSlot
  const [busy, setBusy] = useState(false)
  if (!state) return null

  const toggle = async (next) => {
    if (next && !(state.weeklySlots || []).length) {
      onOpenWeekly?.()
      return
    }
    try {
      setBusy(true)
      const res = await deliveryAPI.saveTimeSlot({ enabled: next })
      setState((prev) => ({ ...prev, ...(res?.data?.data || {}) }))
      await refresh()
    } catch (error) {
      toast.error(errMessage(error, "Failed to update time slot mode"))
    } finally {
      setBusy(false)
    }
  }

  const label = !state.enabled
    ? "Time Slot"
    : state.today
      ? `${formatSlotTime(state.today.start)} - ${formatSlotTime(state.today.end)}`
      : "No slot today"

  return (
    <div className="flex items-center gap-2 bg-white/15 rounded-full pl-3 pr-2 py-1">
      <button
        type="button"
        onClick={() => (state.enabled ? onOpenToday?.() : onOpenWeekly?.())}
        className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wide text-white"
      >
        <Clock className="w-3 h-3" /> {label}
      </button>
      <SlotSwitch checked={state.enabled} onChange={toggle} disabled={busy} />
    </div>
  )
}

/** Popup shown when the rider tries to go online outside the slot. */
export function OutsideSlotPopup({ isOpen, onClose, state, onEdit }) {
  if (!isOpen) return null
  const today = state?.today
  return (
    <Sheet title="Outside your time slot" onClose={onClose}>
      <p className="text-sm text-gray-700">
        {today
          ? `Your time slot today is ${formatSlotTime(today.start)} - ${formatSlotTime(today.end)}. You can go online only inside your slot.`
          : "You have no time slot set for today, so you can't go online."}
      </p>
      <button
        onClick={onEdit}
        className="mt-5 w-full py-3 rounded-2xl bg-emerald-500 text-white font-black text-sm"
      >
        {today ? "Edit your current time slot" : "Set your time slot"}
      </button>
    </Sheet>
  )
}
