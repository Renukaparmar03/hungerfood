// OTA updates (EAS Update). expo-updates already checks on launch (ON_LOAD) and applies a downloaded
// update on the next cold start; this also checks when the app comes back to the foreground (at most
// every 30 min), downloads quietly and offers an immediate restart. Inactive in dev / Expo Go.
import * as Updates from "expo-updates";
import { useEffect, useRef } from "react";
import { Alert, AppState } from "react-native";

const RECHECK_MS = 30 * 60 * 1000;

export default function OtaUpdateBinding() {
  const lastCheck = useRef(0);
  const busy = useRef(false);
  const prompted = useRef(false);

  useEffect(() => {
    if (!Updates.isEnabled || __DEV__) return undefined;

    const promptRestart = () => {
      if (prompted.current) return;
      prompted.current = true;
      Alert.alert("Update ready", "A new version of the app has been downloaded.", [
        { text: "Later", style: "cancel" },
        { text: "Restart now", onPress: () => Updates.reloadAsync().catch(() => {}) },
      ]);
    };

    const check = async () => {
      if (busy.current || Date.now() - lastCheck.current < RECHECK_MS) return;
      busy.current = true;
      lastCheck.current = Date.now();
      try {
        const result = await Updates.checkForUpdateAsync();
        if (result.isAvailable) {
          const fetched = await Updates.fetchUpdateAsync();
          if (fetched.isNew) promptRestart();
        }
      } catch {
        // offline or no update server: try again on the next foreground
      } finally {
        busy.current = false;
      }
    };

    // Let the splash and first screen settle before the first check.
    const first = setTimeout(check, 4000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => {
      clearTimeout(first);
      sub.remove();
    };
  }, []);

  return null;
}
