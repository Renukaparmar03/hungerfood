import React, { useCallback, useEffect, useState } from 'react';
import { GoogleMap, Marker, Polyline, useJsApiLoader } from '@react-google-maps/api';
import { getGoogleMapsApiKeySync } from '@/modules/Food/utils/googleMapsApiKey';

// Same loader id and libraries as LiveMap: the Maps script can only be loaded with one set of options.
const LIBRARIES = ['places', 'geometry'];

const RIDER_COLOR = '#2563eb';
const PICKUP_COLOR = '#16a34a';
const DROP_COLOR = '#111827';

const MAP_OPTIONS = {
  disableDefaultUI: true,
  gestureHandling: 'none',
  keyboardShortcuts: false,
  clickableIcons: false,
};

const toLatLng = (p) => {
  const lat = Number(p?.lat);
  const lng = Number(p?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return null;
  return { lat, lng };
};

/**
 * Map at the top of the offer sheet: straight ("air") lines rider → pickup → drop, markers R / P / D.
 * Static. Hidden without pickup and drop coordinates.
 */
const OfferRouteMapInner = ({ apiKey, me, from, to }) => {
  const { isLoaded } = useJsApiLoader({ id: 'delivery-live-map', googleMapsApiKey: apiKey, libraries: LIBRARIES });
  const [map, setMap] = useState(null);

  // The rider moves while the offer is open; refit only when the stops change or the rider first appears.
  const fitKey = `${Boolean(me)}:${from.lat},${from.lng}:${to.lat},${to.lng}`;
  useEffect(() => {
    if (!map) return;
    const bounds = new window.google.maps.LatLngBounds();
    [me, from, to].filter(Boolean).forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, 18);
  }, [map, fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const onUnmount = useCallback(() => setMap(null), []);

  if (!isLoaded) return <div className="h-24 w-full rounded-2xl bg-gray-100" />;

  const pin = (position, letter, color) => (
    <Marker
      position={position}
      label={{ text: letter, color: '#ffffff', fontSize: '12px', fontWeight: '700' }}
      icon={{
        path: window.google.maps.SymbolPath.CIRCLE,
        scale: 12,
        fillColor: color,
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2,
      }}
    />
  );

  return (
    <div className="h-24 w-full rounded-2xl overflow-hidden bg-gray-100 pointer-events-none">
      <GoogleMap
        mapContainerStyle={{ width: '100%', height: '100%' }}
        options={MAP_OPTIONS}
        onLoad={setMap}
        onUnmount={onUnmount}
      >
        {me && <Polyline path={[me, from]} options={{ strokeColor: RIDER_COLOR, strokeWeight: 3 }} />}
        <Polyline path={[from, to]} options={{ strokeColor: DROP_COLOR, strokeWeight: 3 }} />
        {pin(from, 'P', PICKUP_COLOR)}
        {pin(to, 'D', DROP_COLOR)}
        {me && pin(me, 'R', RIDER_COLOR)}
      </GoogleMap>
    </div>
  );
};

export const OfferRouteMap = ({ rider, pickup, drop }) => {
  const apiKey = getGoogleMapsApiKeySync();
  const from = toLatLng(pickup);
  const to = toLatLng(drop);
  if (!apiKey || !from || !to) return null;
  return <OfferRouteMapInner apiKey={apiKey} me={toLatLng(rider)} from={from} to={to} />;
};

export default OfferRouteMap;
