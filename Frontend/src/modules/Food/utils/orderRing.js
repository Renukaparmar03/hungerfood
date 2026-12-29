// The order ring this restaurant / delivery partner picked from the admin's list. The last known
// choice is kept in localStorage so alerts play it right away; syncOrderRing() refreshes it.
import { useEffect, useState } from "react"
import { restaurantAPI, deliveryAPI } from "@food/api"
import { getMediaUrl } from "@/shared/utils/media.js"

const CHANGED_EVENT = "orderRingChanged"
const storageKey = (app) => `order_ring_url_${app}`
const apiFor = (app) => (app === "delivery" ? deliveryAPI : restaurantAPI)

/** URL of the selected ring, or "" for the built-in one. */
export function getSelectedRingUrl(app) {
  try {
    const url = localStorage.getItem(storageKey(app))
    return url ? getMediaUrl(url) : ""
  } catch {
    return ""
  }
}

function remember(app, url) {
  try {
    if (url) localStorage.setItem(storageKey(app), url)
    else localStorage.removeItem(storageKey(app))
  } catch {
    // private mode: the choice is simply fetched again next time
  }
  window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { app } }))
}

export async function syncOrderRing(app) {
  const res = await apiFor(app).getOrderRing()
  const data = res?.data?.data || {}
  remember(app, data.url || "")
  return data
}

export async function selectOrderRing(app, ringId) {
  const res = await apiFor(app).selectOrderRing(ringId)
  const data = res?.data?.data || {}
  remember(app, data.url || "")
  return data
}

/** Sound source to play: the selected ring, else `fallback`. Updates when the choice changes. */
export function useOrderRingSource(app, fallback, { enabled = true } = {}) {
  const [url, setUrl] = useState(() => getSelectedRingUrl(app))

  useEffect(() => {
    const refresh = () => setUrl(getSelectedRingUrl(app))
    // Picks up a change made on another device, or a ring the admin removed.
    const sync = () => {
      if (enabled) syncOrderRing(app).catch(() => {})
    }
    refresh()
    sync()
    window.addEventListener(CHANGED_EVENT, refresh)
    window.addEventListener("focus", sync)
    return () => {
      window.removeEventListener(CHANGED_EVENT, refresh)
      window.removeEventListener("focus", sync)
    }
  }, [app, enabled])

  return url || fallback
}
