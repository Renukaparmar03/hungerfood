// Play "Prominent Disclosure and Consent": before any location dialog (above all background location)
// the app shows its own disclosure (components/shell/LocationDisclosure) and continues only when the
// rider taps "Agree". Android only; iOS explains itself through the Info.plist purpose strings.
import { Platform } from "react-native";
import { KEYS, store } from "../storage";
import { getLocationPermissions, requestBackgroundLocation, requestForegroundLocation } from "./locationTask";

let showDisclosure = null; // set by the mounted LocationDisclosure
let pending = null; // the flow in progress, shared by concurrent callers

export function setLocationDisclosurePresenter(presenter) {
  showDisclosure = presenter;
}

async function run() {
  const [accepted, permissions] = await Promise.all([store.get(KEYS.locationDisclosure, false), getLocationPermissions()]);
  // Already disclosed and usable: do not ask again on every shift.
  if (accepted && permissions.foreground === "granted") return;

  const agreed = showDisclosure ? await showDisclosure() : false;
  if (!agreed) throw Object.assign(new Error("DISCLOSURE_DECLINED"), { code: "DISCLOSURE_DECLINED" });
  await store.set(KEYS.locationDisclosure, true);

  // While-in-use first, then "Allow all the time" (Android 11+ opens the settings page for it).
  // Refusing background still lets the rider go online on the while-in-use grant.
  if (await requestForegroundLocation()) await requestBackgroundLocation();
}

/** Disclosure -> consent -> permission dialogs. Throws code "DISCLOSURE_DECLINED" on "Not now". */
export function ensureLocationConsent() {
  if (Platform.OS !== "android") return Promise.resolve();
  if (!pending) {
    pending = run().finally(() => {
      pending = null;
    });
  }
  return pending;
}
