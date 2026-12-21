// Port of components/restaurant/OutletAddressPicker.jsx: type an address, pick a Google suggestion
// (Places REST, as in onboarding) and the coordinates, city, pincode, area and state fill in. Drag
// the pin or tap the map to fine-tune (reverse geocoded), or use the device location.
//
// onChange({ address?, latitude?, longitude?, city?, pincode?, area?, state? }): typing sends only
// { address }; a suggestion, pin or location also sends coordinates and parts.
// onMapTouch(active): lets the parent ScrollView stop scrolling while a finger is on the map.
import * as Location from "expo-location";
import { LocateFixed, MapPin, Search } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";
import { GOOGLE_MAPS_API_KEY } from "../../config";
import useLatest from "../../hooks/useLatest";
import { tw } from "../../theme/tokens";
import { getPlaceDetails, parseNominatim, searchLocations } from "../auth/onboarding/places";
import { Text, toast } from "../ui";
import { useScopedFont } from "../ui/Text";

const INDIA_CENTER = { latitude: 22.9734, longitude: 78.6569 };
const PRIMARY = "#B80B3D";

function validPoint(lat, lng) {
  if (lat === "" || lat == null || lng === "" || lng == null) return null;
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { latitude: a, longitude: b };
}

const round6 = (n) => Number(Number(n).toFixed(6));

// City / pincode / area / state out of Google address_components (web partsFrom).
function partsFrom(components = []) {
  const get = (...types) => components.find((c) => types.some((t) => c.types?.includes(t)))?.long_name || "";
  return {
    city: get("locality") || get("administrative_area_level_3", "administrative_area_level_2"),
    pincode: get("postal_code"),
    area: get("sublocality_level_1", "sublocality", "neighborhood"),
    state: get("administrative_area_level_1"),
  };
}

// google.maps.Geocoder({location}) over the Geocoding REST API: {address, ...parts} or null.
async function reverseGeocodeParts(lat, lng) {
  if (!GOOGLE_MAPS_API_KEY) return null;
  try {
    const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${GOOGLE_MAPS_API_KEY}`;
    const res = await fetch(url);
    const json = await res.json();
    const best = json?.status === "OK" ? json.results?.[0] : null;
    if (!best?.formatted_address) return null;
    return { address: best.formatted_address, ...partsFrom(best.address_components) };
  } catch {
    return null;
  }
}

export default function OutletAddressPicker({ address = "", latitude, longitude, onChange, onMapTouch }) {
  const mapRef = useRef(null);
  const onChangeRef = useLatest(onChange);
  const inputFont = useScopedFont("400");
  const [text, setText] = useState(address || "");
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const searchSeq = useRef(0);
  const skipSearch = useRef(true);
  const textRef = useLatest(text);

  // Address replaced from outside (edit form loaded). Our own typing echoes back unchanged.
  useEffect(() => {
    if ((address || "") === textRef.current) return;
    skipSearch.current = true;
    setText(address || "");
  }, [address, textRef]);

  const point = validPoint(latitude, longitude);
  const [initialRegion] = useState(() =>
    point
      ? { ...point, latitudeDelta: 0.01, longitudeDelta: 0.01 }
      : { ...INDIA_CENTER, latitudeDelta: 25, longitudeDelta: 25 },
  );

  // Debounced suggestions while typing (not for text set by a pick / reverse geocode).
  useEffect(() => {
    if (skipSearch.current) {
      skipSearch.current = false;
      return undefined;
    }
    const q = text.trim();
    const seq = ++searchSeq.current;
    if (q.length < 3) {
      setSuggestions([]);
      setSearching(false);
      return undefined;
    }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const list = await searchLocations(q);
        if (seq === searchSeq.current) setSuggestions(list.slice(0, 5));
      } catch {
        if (seq === searchSeq.current) setSuggestions([]);
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [text]);

  // Coordinates set from outside (edit form loaded) -> move the camera.
  useEffect(() => {
    if (!mapReady || !point) return;
    mapRef.current?.animateCamera({ center: point, zoom: 16 }, { duration: 300 });
  }, [mapReady, point?.latitude, point?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  // Same value -> no re-render, so the skip flag would leak onto the next keystroke.
  const setTextQuiet = (value) => {
    if (value === textRef.current) return;
    textRef.current = value;
    skipSearch.current = true;
    setText(value);
  };

  // Pin placed by hand (drag / tap / my location) -> coordinates + reverse-geocoded address.
  const setFromCoordinate = async ({ latitude: lat, longitude: lng }) => {
    const next = { latitude: round6(lat), longitude: round6(lng) };
    onChangeRef.current?.(next);
    const best = await reverseGeocodeParts(next.latitude, next.longitude);
    if (best) {
      setTextQuiet(best.address);
      onChangeRef.current?.({ ...next, ...best });
    }
  };

  const pickSuggestion = async (s) => {
    setSuggestions([]);
    searchSeq.current += 1;
    setTextQuiet(s.display);
    const details = s.isGoogle ? await getPlaceDetails(s.id, s.display) : parseNominatim(s);
    const loc = details ? validPoint(details.latitude, details.longitude) : null;
    if (!details || !loc) {
      toast.error("Could not read that place. Try another suggestion or pin it on the map.");
      return;
    }
    const formatted = details.formattedAddress || s.display;
    setTextQuiet(formatted);
    mapRef.current?.animateCamera({ center: loc, zoom: 17 }, { duration: 300 });
    onChangeRef.current?.({
      address: formatted,
      latitude: round6(loc.latitude),
      longitude: round6(loc.longitude),
      city: details.city,
      pincode: details.pincode,
      area: details.area,
      state: details.state,
    });
  };

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") throw new Error("denied");
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const coord = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      mapRef.current?.animateCamera({ center: coord, zoom: 17 }, { duration: 300 });
      await setFromCoordinate(coord);
    } catch {
      toast.error("Could not read your location");
    } finally {
      setLocating(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <View>
        <View style={styles.searchIcon} pointerEvents="none">
          <Search size={16} color={tw.gray400} />
        </View>
        <TextInput
          value={text}
          onChangeText={(v) => {
            setText(v);
            onChangeRef.current?.({ address: v });
          }}
          placeholder="Search outlet address on Google Maps…"
          placeholderTextColor={tw.gray400}
          autoCorrect={false}
          selectionColor={PRIMARY}
          style={[styles.input, inputFont]}
        />
        {searching ? (
          <View style={styles.spinner} pointerEvents="none">
            <ActivityIndicator size={16} color={PRIMARY} />
          </View>
        ) : null}
      </View>

      {suggestions.length > 0 ? (
        <View style={styles.list}>
          {suggestions.map((s, i) => (
            <Pressable
              key={String(s.id)}
              onPress={() => pickSuggestion(s)}
              style={({ pressed }) => [
                styles.item,
                i < suggestions.length - 1 && styles.itemBorder,
                pressed && styles.itemPressed,
              ]}
            >
              <MapPin size={14} color={tw.gray400} />
              <Text style={styles.itemText} numberOfLines={2}>
                {s.display}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View
        style={styles.mapBox}
        onTouchStart={() => onMapTouch?.(true)}
        onTouchEnd={() => onMapTouch?.(false)}
        onTouchCancel={() => onMapTouch?.(false)}
      >
        <MapView
          ref={mapRef}
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          initialRegion={initialRegion}
          onMapReady={() => setMapReady(true)}
          onPress={(e) => setFromCoordinate(e.nativeEvent.coordinate)}
          toolbarEnabled={false}
          showsMyLocationButton={false}
        >
          {point ? (
            <Marker
              coordinate={point}
              draggable
              onDragEnd={(e) => setFromCoordinate(e.nativeEvent.coordinate)}
            />
          ) : null}
        </MapView>
        {!mapReady ? (
          <View style={styles.mapLoading} pointerEvents="none">
            <ActivityIndicator size={20} color={tw.gray400} />
          </View>
        ) : null}
      </View>

      <View style={styles.footer}>
        <View style={styles.hintRow}>
          <MapPin size={12} color={tw.gray500} />
          <Text style={styles.hint} numberOfLines={1}>
            {point ? "Location pinned. Drag the pin to fine-tune." : "Pick a suggestion or tap the map to pin the outlet."}
          </Text>
        </View>
        <Pressable
          onPress={useMyLocation}
          disabled={locating || !mapReady}
          style={[styles.locBtn, (locating || !mapReady) && styles.disabled]}
        >
          {locating ? <ActivityIndicator size={14} color={PRIMARY} /> : <LocateFixed size={14} color={PRIMARY} />}
          <Text style={styles.locText}>Use my location</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  searchIcon: { position: "absolute", left: 12, top: 0, bottom: 0, justifyContent: "center", zIndex: 1 },
  input: {
    width: "100%",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tw.gray300,
    backgroundColor: "#ffffff",
    paddingLeft: 36,
    paddingRight: 36,
    paddingVertical: 10,
    fontSize: 14,
    color: tw.gray900,
  },
  spinner: { position: "absolute", right: 12, top: 0, bottom: 0, justifyContent: "center" },
  list: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: tw.gray200,
    borderRadius: 12,
    overflow: "hidden",
    boxShadow: "0px 10px 15px -3px rgba(0,0,0,0.1)",
  },
  item: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
  itemBorder: { borderBottomWidth: 1, borderBottomColor: tw.gray100 },
  itemPressed: { backgroundColor: tw.gray50 },
  itemText: { flex: 1, fontSize: 13, color: tw.gray700 },
  mapBox: {
    height: 192,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tw.gray200,
    backgroundColor: tw.gray50,
    overflow: "hidden",
  },
  mapLoading: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  footer: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  hintRow: { flexShrink: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4 },
  hint: { flexShrink: 1, fontSize: 11, color: tw.gray500 },
  locBtn: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 },
  locText: { fontSize: 12, fontWeight: "700", color: PRIMARY },
  disabled: { opacity: 0.6 },
});
