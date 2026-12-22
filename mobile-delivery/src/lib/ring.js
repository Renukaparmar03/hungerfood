// New-offer alert (user decision B): ring + vibrate for the offer's 60 s window.
// The web's in-app sound is commented out (it only vibrated [200,100,200,100,300] every 4.5 s for up to
// 120 s); the app instead LOOPS assets/sounds/delivery_alert.mp3 continuously and repeats the vibration
// pattern until stopRing() — DeliveryContext stops it on accept / pass / claimed-by-other / cancelled /
// timeout (60 s auto-pass) / going offline / logout. ALERT_MAX_MS is a hard safety stop.
// Audio mode: playsInSilentMode so Android does not suppress playback in silent/vibrate ringer mode; it
// plays on the MEDIA stream, so media volume 0 still mutes it (the vibration still runs).
// shouldPlayInBackground is false: when the app is backgrounded the FCM new_order notification (channel
// "default", sound delivery_alert.mp3) is the alert; background JS audio would need the expo-audio
// background-playback plugin (not configured).
// Admin can replace the ring (Toggle Management -> New Order Ring, business settings
// orderRing.delivery.url): syncCustomRing() downloads it once into the cache and loops that instead.
// No url, or a failed download, keeps delivery_alert.mp3. The FCM notification sound is fixed in the
// Android channel at build time, so only this in-app ring follows the admin setting.
import { createAudioPlayer, setAudioModeAsync } from "expo-audio";
import { File, Paths } from "expo-file-system";
import { Vibration } from "react-native";
import { publicGetOnce } from "../api/content";
import { resolveMediaUrl } from "../components/ui/AppImage";
import { store } from "../storage";

export const OFFER_WINDOW_MS = 60000;
export const ALERT_MAX_MS = OFFER_WINDOW_MS;
// Vibration.vibrate(pattern, true) repeats from index 0: wait 0, buzz 200, 100, 200, 100, 300, pause 1200.
const VIBRATION_PATTERN = [0, 200, 100, 200, 100, 300, 1200];

const DEFAULT_RING_SOURCE = require("../../assets/sounds/delivery_alert.mp3");
const CUSTOM_RING_KEY = "delivery_order_ring_url";
let RING_SOURCE = DEFAULT_RING_SOURCE;

let player = null;
let modeSet = null;
let stopTimer = null;
let ringingKey = null;
let ringing = false;
const listeners = new Set();

function notify() {
  listeners.forEach((fn) => {
    try {
      fn(ringing, ringingKey);
    } catch {
      // ignore listener errors
    }
  });
}

function ensureMode() {
  if (!modeSet) {
    modeSet = setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: "duckOthers",
      shouldPlayInBackground: false,
      allowsRecording: false,
    }).catch(() => {
      modeSet = null;
    });
  }
  return modeSet;
}

function getPlayer() {
  if (!player) {
    player = createAudioPlayer(RING_SOURCE);
    player.volume = 1;
    player.loop = true;
  }
  return player;
}

function setRingSource(source) {
  if (source === RING_SOURCE) return;
  RING_SOURCE = source;
  if (player) {
    try {
      player.replace(source);
      player.loop = true;
    } catch {
      // the next getPlayer() after releaseRing() uses the new source
    }
  }
}

function cacheFileFor(url) {
  let hash = 0;
  for (let i = 0; i < url.length; i += 1) hash = (hash * 31 + url.charCodeAt(i)) | 0;
  const ext = (url.split("?")[0].match(/\.(mp3|wav|ogg|m4a|aac)$/i)?.[1] || "mp3").toLowerCase();
  return new File(Paths.cache, `order-ring-${(hash >>> 0).toString(36)}.${ext}`);
}

async function applyRingUrl(url) {
  if (!url) {
    setRingSource(DEFAULT_RING_SOURCE);
    return;
  }
  const file = cacheFileFor(url);
  if (!file.exists) await File.downloadFileAsync(url, file, { idempotent: true });
  setRingSource({ uri: file.uri });
}

// Apply the admin's ring: the last known one first (works offline), then the live setting.
export async function syncCustomRing() {
  try {
    const saved = await store.get(CUSTOM_RING_KEY);
    if (saved) await applyRingUrl(saved).catch(() => {});
    const res = await publicGetOnce("/food/admin/business-settings/public", { skipAuthRefresh: true, noCache: true });
    const data = res?.data && typeof res.data === "object" ? res.data : null;
    if (!data) return;
    const url = resolveMediaUrl(data.orderRing?.delivery?.url || "") || "";
    if (url === (saved || "")) return;
    await applyRingUrl(url);
    await store.set(CUSTOM_RING_KEY, url || null);
  } catch {
    // keep whichever ring is loaded; the built-in one at worst
  }
}

// Preload the player and audio mode (optional; call once at app start).
export function prepareRing() {
  syncCustomRing();
  ensureMode();
  try {
    getPlayer();
  } catch {
    // created lazily on first ring instead
  }
}

/**
 * Start (or restart) ringing for an offer key. Restarting with a new key resets the window, like the
 * web's startAlertLoop for each new alert. Same key while ringing = no-op. maxMs defaults to the
 * offer's remaining window (pass the time left on its countdown).
 */
export async function startRing(key = null, { maxMs = ALERT_MAX_MS } = {}) {
  if (ringing && key !== null && key === ringingKey) return;
  clearTimeout(stopTimer);
  ringingKey = key;
  ringing = true;
  Vibration.vibrate(VIBRATION_PATTERN, true);
  stopTimer = setTimeout(stopRing, Math.max(1000, Math.min(maxMs, ALERT_MAX_MS)));
  notify();
  try {
    await ensureMode();
    if (!ringing) return; // stopped while the audio mode was being set
    const p = getPlayer();
    p.loop = true;
    p.volume = 1;
    await p.seekTo(0).catch(() => {});
    if (ringing) p.play();
  } catch {
    // Audio failures must never break the offer flow; vibration still runs.
  }
}

// One short alert (web playNotificationSound for order_ready): vibrate once, no loop.
export function pulseAlert() {
  Vibration.vibrate([0, 200, 100, 200, 100, 300]);
}

export function stopRing() {
  const was = ringing;
  clearTimeout(stopTimer);
  stopTimer = null;
  ringing = false;
  ringingKey = null;
  Vibration.cancel();
  if (player) {
    try {
      player.pause();
      player.seekTo(0).catch(() => {});
    } catch {
      // ignore
    }
  }
  if (was) notify();
}

export function isRinging() {
  return ringing;
}

export function getRingingKey() {
  return ringingKey;
}

// listener(isRinging, key). Returns an unsubscribe.
export function subscribeRing(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Release the native player (logout).
export function releaseRing() {
  stopRing();
  if (player) {
    try {
      player.remove();
    } catch {
      // ignore
    }
    player = null;
  }
}
