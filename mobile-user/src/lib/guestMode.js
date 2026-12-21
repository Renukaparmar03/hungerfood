// Port of utils/guestMode.js. Guest ("Host") mode: while on, every price in the user app is
// hidden. The web masks "₹123" text nodes in the DOM; here the shared Text component runs the
// same rules over its children (maskPrices), so no screen needs its own handling.
import { useSyncExternalStore } from "react";
import { KEYS, store } from "../storage";

const MASK = "•••";
const PRICE_IN_TEXT = /₹\s*[\d,]+(?:\.\d+)?/g;
const NUMERIC_ONLY = /^\s*[\d,]+(?:\.\d+)?\s*$/;
const ENDS_WITH_RUPEE = /₹\s*$/;

let guestMode = false;
const listeners = new Set();

const emit = () => listeners.forEach((cb) => cb());

store.get(KEYS.guestMode, false).then((saved) => {
  if (saved === true && !guestMode) {
    guestMode = true;
    emit();
  }
});

export const getGuestMode = () => guestMode;

export function setGuestMode(value) {
  guestMode = !!value;
  store.set(KEYS.guestMode, guestMode);
  emit();
}

const subscribe = (cb) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function useGuestMode() {
  const value = useSyncExternalStore(subscribe, getGuestMode, getGuestMode);
  return [value, setGuestMode];
}

const isText = (c) => typeof c === "string" || typeof c === "number";

// One text run: a whole price ("₹120", "Under ₹250") is masked in place.
function maskRun(text) {
  PRICE_IN_TEXT.lastIndex = 0;
  if (!PRICE_IN_TEXT.test(text)) return null;
  PRICE_IN_TEXT.lastIndex = 0;
  return text.replace(PRICE_IN_TEXT, MASK);
}

/**
 * Masks prices in a Text's children. JSX like `₹{price}` gives ["₹", 120], so a run that ends with
 * "₹" drops the symbol and the numeric run after it becomes the mask (the web's split-node rule).
 * Elements (nested Text) are left alone; they mask their own children.
 */
export function maskPrices(children) {
  if (isText(children)) {
    const masked = maskRun(String(children));
    return masked ?? children;
  }
  if (!Array.isArray(children)) return children;
  let changed = false;
  let prevEndsWithRupee = false;
  const out = children.map((child) => {
    if (!isText(child)) {
      prevEndsWithRupee = false;
      return child;
    }
    const text = String(child);
    const whole = maskRun(text);
    if (whole !== null) {
      prevEndsWithRupee = false;
      changed = true;
      return whole;
    }
    if (prevEndsWithRupee && NUMERIC_ONLY.test(text)) {
      prevEndsWithRupee = false;
      changed = true;
      return MASK;
    }
    if (ENDS_WITH_RUPEE.test(text)) {
      prevEndsWithRupee = true;
      changed = true;
      return text.replace(ENDS_WITH_RUPEE, "");
    }
    prevEndsWithRupee = false;
    return child;
  });
  return changed ? out : children;
}
