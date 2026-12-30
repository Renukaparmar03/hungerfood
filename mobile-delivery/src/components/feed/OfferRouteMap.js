// Map at the top of the offer sheet: straight ("air") lines rider → pickup → drop, markers R / P / D.
// Static (no gestures) so the sheet keeps scrolling. Hidden without pickup and drop coordinates.
import { useCallback, useEffect, useMemo, useRef } from "react";
import { StyleSheet, View } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
import { GOOGLE_MAPS_API_KEY } from "../../config";
import { tw } from "../../theme/tokens";
import Text from "../ui/Text";

const RIDER_COLOR = "#2563eb";
const PICKUP_COLOR = "#16a34a";
const DROP_COLOR = "#111827";
const PADDING = { top: 32, right: 32, bottom: 32, left: 32 };

const toLatLng = (p) => {
  const latitude = Number(p?.lat);
  const longitude = Number(p?.lng);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (!latitude && !longitude)) return null;
  return { latitude, longitude };
};

function Pin({ coordinate, letter, color }) {
  return (
    <Marker coordinate={coordinate} anchor={{ x: 0.5, y: 0.5 }}>
      <View style={[styles.pin, { backgroundColor: color }]}>
        <Text style={styles.pinText}>{letter}</Text>
      </View>
    </Marker>
  );
}

export default function OfferRouteMap({ rider, pickup, drop }) {
  const mapRef = useRef(null);
  const from = toLatLng(pickup);
  const to = toLatLng(drop);
  const me = toLatLng(rider);

  // The rider moves while the offer is open; refit only when the stops change or the rider first appears.
  const points = [me, from, to].filter(Boolean);
  const fitKey = `${Boolean(me)}:${from?.latitude},${from?.longitude}:${to?.latitude},${to?.longitude}`;
  const pointsRef = useRef(points);
  useEffect(() => {
    pointsRef.current = points;
  });

  const fit = useCallback(() => {
    mapRef.current?.fitToCoordinates(pointsRef.current, { edgePadding: PADDING, animated: false });
  }, []);
  useEffect(() => {
    fit();
  }, [fit, fitKey]);

  const initialRegion = useMemo(
    () => (from ? { ...from, latitudeDelta: 0.05, longitudeDelta: 0.05 } : undefined),
    [from?.latitude, from?.longitude], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!GOOGLE_MAPS_API_KEY || !from || !to) return null;

  return (
    <View style={styles.box} pointerEvents="none">
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        onMapReady={fit}
        onLayout={fit}
        scrollEnabled={false}
        zoomEnabled={false}
        rotateEnabled={false}
        pitchEnabled={false}
        toolbarEnabled={false}
      >
        {me ? <Polyline coordinates={[me, from]} strokeColor={RIDER_COLOR} strokeWidth={3} /> : null}
        <Polyline coordinates={[from, to]} strokeColor={DROP_COLOR} strokeWidth={3} />
        <Pin coordinate={from} letter="P" color={PICKUP_COLOR} />
        <Pin coordinate={to} letter="D" color={DROP_COLOR} />
        {me ? <Pin coordinate={me} letter="R" color={RIDER_COLOR} /> : null}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: 160, borderRadius: 16, overflow: "hidden", backgroundColor: tw.gray100 },
  pin: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: "#ffffff", alignItems: "center", justifyContent: "center" },
  pinText: { color: "#ffffff", fontSize: 12, fontWeight: "700" },
});
