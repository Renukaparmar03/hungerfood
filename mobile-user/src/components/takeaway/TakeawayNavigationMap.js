// Port of components/user/TakeawayNavigationMap.jsx: full-screen live route to the restaurant for a
// take away order, with distance/ETA and the "Slide when reached" control that unlocks the OTP.
// Live GPS when allowed, else the saved location. Directions REST route with a straight-line fallback.
import { Image } from "expo-image";
import * as Location from "expo-location";
import { CheckCircle2, KeyRound, LocateFixed, Navigation, X } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppLocation } from "../../context/LocationContext";
import { distanceMeters, fetchDrivingRoute } from "../orders/mapGeo";
import { RestaurantPinIcon } from "../orders/MapIcons";
import Text from "../ui/Text";
import ReachedSlider from "./ReachedSlider";

const RIDER = require("../../../assets/images/MapRider.png");
const PLUM = "#7e3866";
const ROUTE_EVERY_MS = 12000;

const formatDistance = (km) => (km >= 1 ? `${km.toFixed(1)} km` : `${Math.round(km * 1000)} m`);

export default function TakeawayNavigationMap({ destination, onClose, customerReached = false, markingReached = false, onMarkReached, otp = "" }) {
  const insets = useSafeAreaInsets();
  const { location: savedLocation } = useAppLocation();
  const mapRef = useRef(null);
  const lastRouteAt = useRef(0);
  const fitted = useRef(false);
  const [here, setHere] = useState(null);
  const [route, setRoute] = useState(null);
  const [info, setInfo] = useState(null);
  const [gpsStatus, setGpsStatus] = useState("locating");
  const [error, setError] = useState("");

  const dest = { latitude: destination.lat, longitude: destination.lng };

  // Live position (falls back to the saved location when permission is denied).
  useEffect(() => {
    let sub = null;
    let cancelled = false;
    const fallbackToSaved = (status) => {
      const lat = Number(savedLocation?.latitude ?? savedLocation?.lat);
      const lng = Number(savedLocation?.longitude ?? savedLocation?.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        setHere({ lat, lng });
        setGpsStatus("saved");
      } else {
        setGpsStatus(status);
        setError("Turn on location to see your live route.");
      }
    };
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (perm.status !== "granted") {
          fallbackToSaved("denied");
          return;
        }
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, distanceInterval: 15, timeInterval: 5000 },
          (pos) => {
            setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            setGpsStatus("live");
            setError("");
          },
        );
        if (cancelled) sub?.remove();
      } catch {
        if (!cancelled) fallbackToSaved("denied");
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
    // Starts once; the saved location is only a fallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Distance/ETA on every fix; a driving route at most every 12 s.
  useEffect(() => {
    if (!here) return undefined;
    const km = distanceMeters(here, destination) / 1000;
    const arrived = km <= 0.15;
    setInfo((prev) =>
      prev?.fromDirections
        ? { ...prev, arrived }
        : { distance: formatDistance(km), duration: `~${Math.max(1, Math.round(km * 3))} min`, arrived, fromDirections: false },
    );
    const now = Date.now();
    if (now - lastRouteAt.current < ROUTE_EVERY_MS) return undefined;
    lastRouteAt.current = now;
    let alive = true;
    fetchDrivingRoute(here, destination).then((result) => {
      if (!alive || !result?.path?.length) return;
      setRoute(result.path.map((p) => ({ latitude: p.lat, longitude: p.lng })));
      const routeKm = Number.isFinite(result.distanceMeters) ? result.distanceMeters / 1000 : km;
      setInfo({
        distance: result.distanceText || formatDistance(routeKm),
        duration: result.durationText || `~${Math.max(1, Math.round(routeKm * 3))} min`,
        arrived: routeKm <= 0.15,
        fromDirections: true,
      });
    });
    return () => {
      alive = false;
    };
  }, [here, destination]);

  const fit = (animated = true) => {
    const points = [dest, ...(here ? [{ latitude: here.lat, longitude: here.lng }] : []), ...(route || [])];
    mapRef.current?.fitToCoordinates(points, { edgePadding: { top: 80, right: 56, bottom: 180, left: 56 }, animated });
  };

  useEffect(() => {
    if (fitted.current || !here) return;
    fitted.current = true;
    const t = setTimeout(() => fit(false), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);

  const line = route || (here ? [{ latitude: here.lat, longitude: here.lng }, dest] : null);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.top}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.titleRow}>
              <Navigation size={16} color={PLUM} />
              <Text style={styles.title}>Live Pickup Navigation</Text>
              {gpsStatus === "live" ? (
                <View style={styles.live}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText}>LIVE</Text>
                </View>
              ) : null}
            </View>
            <Text numberOfLines={1} style={styles.sub}>
              {destination.name}
            </Text>
          </View>
          <Pressable onPress={onClose} accessibilityLabel="Close" hitSlop={8} style={{ padding: 8 }}>
            <X size={20} color="#364153" />
          </Pressable>
        </View>

        <View style={styles.mapWrap}>
          <MapView
            ref={mapRef}
            provider={PROVIDER_GOOGLE}
            style={StyleSheet.absoluteFill}
            initialRegion={{ ...dest, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
            toolbarEnabled={false}
          >
            <Marker coordinate={dest} title={destination.name} anchor={{ x: 0.5, y: 0.95 }}>
              <RestaurantPinIcon size={44} withDoors />
            </Marker>
            {here ? (
              <Marker coordinate={{ latitude: here.lat, longitude: here.lng }} title={gpsStatus === "live" ? "You (live)" : "Your location"} anchor={{ x: 0.5, y: 0.5 }}>
                <Image source={RIDER} style={{ width: 56, height: 56 }} contentFit="contain" />
              </Marker>
            ) : null}
            {line ? <Polyline coordinates={line} strokeColor="#3b82f6" strokeWidth={route ? 7 : 5} geodesic={!route} /> : null}
          </MapView>

          {error ? (
            <View style={styles.error}>
              <Text style={{ fontSize: 12, fontWeight: "500", color: "#e7000b" }}>{error}</Text>
            </View>
          ) : null}

          <Pressable onPress={() => fit(true)} accessibilityLabel="Fit route on map" style={styles.recenter}>
            <LocateFixed size={20} color={PLUM} />
          </Pressable>
        </View>

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.etaRow}>
            <Image source={RIDER} style={styles.riderThumb} contentFit="contain" />
            {info ? (
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.eta}>
                  {info.arrived ? "You've arrived!" : info.duration}
                  {!info.arrived ? <Text style={styles.away}> · {info.distance} away</Text> : null}
                </Text>
                <Text numberOfLines={1} style={styles.sub}>
                  {info.arrived
                    ? "Slide below to unlock your pickup OTP"
                    : gpsStatus === "live"
                      ? `Heading to ${destination.name}`
                      : `Approx. route to ${destination.name}`}
                </Text>
              </View>
            ) : (
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#101828" }}>Finding your location…</Text>
                <Text style={styles.sub}>Route will update automatically</Text>
              </View>
            )}
          </View>

          {customerReached ? (
            <View style={styles.reached}>
              <View style={styles.reachedLeft}>
                <CheckCircle2 size={16} color="#007a55" />
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#007a55" }}>Reached · Show OTP</Text>
              </View>
              <View style={styles.reachedLeft}>
                <KeyRound size={16} color="#004f3b" />
                <Text style={styles.otp}>{otp || "••••"}</Text>
              </View>
            </View>
          ) : typeof onMarkReached === "function" ? (
            <ReachedSlider
              variant="map"
              busy={markingReached}
              label={info?.arrived ? "You arrived · Slide to unlock OTP" : "Slide when reached"}
              onConfirm={onMarkReached}
            />
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#ffffff" },
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
    paddingHorizontal: 16,
    paddingVertical: 12,
    zIndex: 10,
  },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { fontSize: 14, fontWeight: "800", color: "#101828" },
  live: { flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 999, backgroundColor: "#ecfdf5", paddingHorizontal: 8, paddingVertical: 2 },
  liveDot: { height: 6, width: 6, borderRadius: 3, backgroundColor: "#00bc7d" },
  liveText: { fontSize: 9, fontWeight: "800", letterSpacing: 0.9, color: "#007a55" },
  sub: { fontSize: 12, color: "#6a7282" },
  mapWrap: { flex: 1, backgroundColor: "#f3f4f6" },
  error: { position: "absolute", left: 12, right: 12, top: 12, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.95)", paddingHorizontal: 12, paddingVertical: 8 },
  recenter: {
    position: "absolute",
    bottom: 20,
    right: 12,
    borderRadius: 999,
    backgroundColor: "#ffffff",
    padding: 12,
    boxShadow: "0px 10px 15px -3px rgba(0,0,0,0.1), 0px 4px 6px -4px rgba(0,0,0,0.1)",
  },
  sheet: { borderTopWidth: 1, borderTopColor: "#f3f4f6", backgroundColor: "#ffffff", paddingHorizontal: 16, paddingTop: 14, gap: 12, boxShadow: "0px -8px 24px rgba(0,0,0,0.08)" },
  etaRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  riderThumb: { height: 40, width: 40, borderRadius: 20, backgroundColor: "#fff7ed", borderWidth: 1, borderColor: "#ffd6a7" },
  eta: { fontSize: 16, fontWeight: "800", color: "#101828", lineHeight: 20 },
  away: { fontSize: 14, fontWeight: "600", color: "#6a7282" },
  reached: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#a4f4cf",
    backgroundColor: "#ecfdf5",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  reachedLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
  otp: { fontSize: 20, fontWeight: "900", letterSpacing: 6, color: "#004f3b" },
});
