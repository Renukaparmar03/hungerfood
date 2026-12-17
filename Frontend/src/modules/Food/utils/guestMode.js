import { useSyncExternalStore } from "react"

/**
 * Guest Mode (like Zomato's "Guest mode"): when ON, every price shown in the
 * user app is hidden. The preference is kept in localStorage and shared across
 * components through a tiny external store.
 */
const STORAGE_KEY = "userGuestMode"
const EVENT_NAME = "userGuestModeChanged"
const MASK = "•••"
const RUPEE = "₹"

export const getGuestMode = () => {
  try {
    return typeof window !== "undefined" && localStorage.getItem(STORAGE_KEY) === "true"
  } catch {
    return false
  }
}

export const setGuestMode = (value) => {
  try {
    localStorage.setItem(STORAGE_KEY, String(!!value))
  } catch {
    /* ignore storage errors */
  }
  window.dispatchEvent(new Event(EVENT_NAME))
}

const subscribe = (cb) => {
  window.addEventListener(EVENT_NAME, cb)
  window.addEventListener("storage", cb)
  return () => {
    window.removeEventListener(EVENT_NAME, cb)
    window.removeEventListener("storage", cb)
  }
}

export const useGuestMode = () => {
  const guestMode = useSyncExternalStore(subscribe, getGuestMode, () => false)
  return [guestMode, setGuestMode]
}

// ---------------------------------------------------------------------------
// Price masker: replaces "₹123" style text in the DOM with a mask while active.
// Prices are rendered in many places (JSX like `₹{price}` produces two text
// nodes), so this works at the text-node level instead of touching each page.
// ---------------------------------------------------------------------------
const PRICE_IN_TEXT = /₹\s*[\d,]+(?:\.\d+)?/g
const NUMERIC_ONLY = /^\s*[\d,]+(?:\.\d+)?\s*$/
const ENDS_WITH_RUPEE = /₹\s*$/

const masked = new Map() // text node -> { orig, value }

const isMasked = (node) => {
  const entry = masked.get(node)
  return !!entry && node.data === entry.value
}

const setMasked = (node, value) => {
  masked.set(node, { orig: node.data, value })
  node.data = value
}

const prevTextEndsWithRupee = (node) => {
  const prev = node.previousSibling
  if (!prev || prev.nodeType !== Node.TEXT_NODE) return false
  const entry = masked.get(prev)
  const text = entry && prev.data === entry.value ? entry.orig : prev.data
  return ENDS_WITH_RUPEE.test(text)
}

const maskTextNode = (node) => {
  if (isMasked(node)) return
  const text = node.data
  if (!text) return

  // Whole price inside one node: "₹120", "Under ₹250", "40% OFF up to ₹120"
  if (PRICE_IN_TEXT.test(text)) {
    PRICE_IN_TEXT.lastIndex = 0
    setMasked(node, text.replace(PRICE_IN_TEXT, MASK))
    return
  }
  PRICE_IN_TEXT.lastIndex = 0

  // Split price: "₹" in one node (e.g. "item | ₹") and the number in the next.
  if (ENDS_WITH_RUPEE.test(text)) {
    setMasked(node, text.replace(ENDS_WITH_RUPEE, ""))
    const next = node.nextSibling
    if (next && next.nodeType === Node.TEXT_NODE && NUMERIC_ONLY.test(next.data)) {
      setMasked(next, MASK)
    }
    return
  }

  if (NUMERIC_ONLY.test(text) && prevTextEndsWithRupee(node)) {
    setMasked(node, MASK)
  }
}

const maskTree = (root) => {
  if (root.nodeType === Node.TEXT_NODE) {
    maskTextNode(root)
    return
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return
  const tag = root.nodeName
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEXTAREA") return
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let n = walker.nextNode()
  while (n) {
    maskTextNode(n)
    n = walker.nextNode()
  }
}

const restoreAll = () => {
  masked.forEach((entry, node) => {
    if (node.isConnected && node.data === entry.value) node.data = entry.orig
  })
  masked.clear()
}

/** Starts masking prices in the whole document. Returns a stop function. */
export const startPriceMasker = () => {
  maskTree(document.body)

  let pending = []
  let scheduled = false
  const flush = () => {
    scheduled = false
    const batch = pending
    pending = []
    for (const [node, type] of batch) {
      if (!node.isConnected) {
        masked.delete(node)
        continue
      }
      if (type === "text") maskTextNode(node)
      else maskTree(node)
    }
  }
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === "characterData") {
        if (r.target.nodeType === Node.TEXT_NODE && !isMasked(r.target)) pending.push([r.target, "text"])
      } else {
        r.addedNodes.forEach((n) => pending.push([n, "tree"]))
      }
    }
    if (pending.length && !scheduled) {
      scheduled = true
      requestAnimationFrame(flush)
    }
  })
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })

  return () => {
    observer.disconnect()
    restoreAll()
  }
}
