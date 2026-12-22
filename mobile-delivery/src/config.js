// Public client configuration, read from mobile-delivery/.env (EXPO_PUBLIC_*).
// Only client-side values belong here; backend secrets never ship in the app.
// A build made without .env falls back to the live server instead of throwing at import time
// (a throw here kills the release app on launch, before anything can render).

const DEFAULT_ORIGIN = "https://hungertaste.com";

function withDefault(name, value, fallback) {
  if (!value) {
    if (__DEV__) console.warn(`${name} is not set in mobile-delivery/.env; using ${fallback}`);
    return fallback;
  }
  return value.replace(/\/+$/, "");
}

export const API_BASE_URL = withDefault(
  "EXPO_PUBLIC_API_BASE_URL",
  process.env.EXPO_PUBLIC_API_BASE_URL,
  `${DEFAULT_ORIGIN}/api/v1`,
);

export const SOCKET_URL = withDefault("EXPO_PUBLIC_SOCKET_URL", process.env.EXPO_PUBLIC_SOCKET_URL, DEFAULT_ORIGIN);

export const GOOGLE_MAPS_API_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || "";

// Host that serves relative upload paths such as "/uploads/x.jpg".
export const ASSET_ORIGIN = API_BASE_URL.replace(/\/api(\/v\d+)?$/i, "");

export const REQUEST_TIMEOUT_MS = 30000;
export const UPLOAD_TIMEOUT_MS = 300000;
