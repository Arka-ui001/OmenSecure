import React, { useEffect, useMemo, useRef } from "react";
import { Platform, View } from "react-native";
import Constants from "expo-constants";
import MapView, { Marker, Polyline } from "react-native-maps";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import type { Point, Route } from "../types";
import { colors } from "./UI";

const RNWebView = WebView as unknown as React.ComponentType<any>;

const hasAndroidMapsKey =
  Platform.OS !== "android" ||
  Boolean(Constants.expoConfig?.android?.config?.googleMaps?.apiKey);

function LeafletMap({
  position,
  destination,
  route,
  trail = [],
  onDestination,
}: {
  position: Point | null;
  destination: Point | null;
  route?: Route | null;
  trail?: Point[];
  onDestination?: (point: Point) => void;
}) {
  const webRef = useRef<WebView>(null);

  const html = useMemo(
    () => `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #F2F2F2; }
  .leaflet-control-attribution { font-size: 9px; opacity: 0.7; }
</style>
</head>
<body>
<div id="map"></div>
<script>
  var map = L.map('map', { zoomControl: true }).setView([23.5204, 87.3119], 13);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(map);

  var userMarker = null;
  var destMarker = null;
  var routeLine = null;
  var trailLine = null;

  map.on('click', function(e) {
    if (window.ReactNativeWebView) {
      window.ReactNativeWebView.postMessage(JSON.stringify({
        latitude: e.latlng.lat,
        longitude: e.latlng.lng
      }));
    }
  });

  window.updateMap = function(data) {
    if (userMarker) { map.removeLayer(userMarker); userMarker = null; }
    if (destMarker) { map.removeLayer(destMarker); destMarker = null; }
    if (routeLine) { map.removeLayer(routeLine); routeLine = null; }
    if (trailLine) { map.removeLayer(trailLine); trailLine = null; }

    var bounds = [];
    if (data.position) {
      userMarker = L.circleMarker([data.position.latitude, data.position.longitude], {
        radius: 8, color: '#FFFFFF', weight: 3, fillColor: '#1E4B8F', fillOpacity: 1
      }).addTo(map).bindTooltip('You');
      bounds.push([data.position.latitude, data.position.longitude]);
    }
    if (data.destination) {
      destMarker = L.circleMarker([data.destination.latitude, data.destination.longitude], {
        radius: 9, color: '#FFFFFF', weight: 3, fillColor: '#FA4A0C', fillOpacity: 1
      }).addTo(map).bindTooltip('Destination');
      bounds.push([data.destination.latitude, data.destination.longitude]);
    }
    if (data.route && data.route.length > 1) {
      routeLine = L.polyline(data.route, {
        color: '#FA4A0C', weight: 5, opacity: 0.9
      }).addTo(map);
      data.route.forEach(function(pt) { bounds.push(pt); });
    }
    if (data.trail && data.trail.length > 1) {
      trailLine = L.polyline(data.trail, {
        color: '#111111', weight: 3, dashArray: '6, 6', opacity: 0.85
      }).addTo(map);
    }

    if (data.route && data.route.length > 1) {
      map.fitBounds(routeLine.getBounds(), { padding: [32, 32] });
    } else if (bounds.length >= 2) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 16 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 15);
    }
  };
</script>
</body>
</html>`,
    [],
  );

  const payload = useMemo(
    () =>
      JSON.stringify({
        position,
        destination,
        route: route?.coordinates || [],
        trail: trail.map((p) => [p.latitude, p.longitude]),
      }),
    [position, destination, route, trail],
  );

  useEffect(() => {
    webRef.current?.injectJavaScript(`window.updateMap && window.updateMap(${payload}); true;`);
  }, [payload]);

  return (
    <View
      style={{
        height: 280,
        borderRadius: 22,
        overflow: "hidden",
        backgroundColor: colors.section,
      }}
    >
      <RNWebView
        ref={webRef}
        source={{ html }}
        originWhitelist={["*"]}
        javaScriptEnabled
        domStorageEnabled
        nestedScrollEnabled
        overScrollMode="never"
        onLoadEnd={() => {
          webRef.current?.injectJavaScript(
            `window.updateMap && window.updateMap(${payload}); true;`,
          );
        }}
        onMessage={(event: WebViewMessageEvent) => {
          if (!onDestination) return;
          try {
            const pt = JSON.parse(event.nativeEvent.data);
            if (
              typeof pt.latitude === "number" &&
              typeof pt.longitude === "number"
            ) {
              onDestination({
                latitude: pt.latitude,
                longitude: pt.longitude,
              });
            }
          } catch {}
        }}
      />
    </View>
  );
}

export function JourneyMap({
  position,
  destination,
  route,
  trail = [],
  onDestination,
}: {
  position: Point | null;
  destination: Point | null;
  route?: Route | null;
  trail?: Point[];
  onDestination?: (point: Point) => void;
}) {
  const ref = useRef<MapView>(null);
  useEffect(() => {
    if (!hasAndroidMapsKey) return;
    if (route?.coordinates.length) {
      ref.current?.fitToCoordinates(
        route.coordinates.map(([latitude, longitude]) => ({
          latitude,
          longitude,
        })),
        {
          edgePadding: { top: 45, left: 35, right: 35, bottom: 45 },
          animated: true,
        },
      );
    } else if (position) {
      ref.current?.animateToRegion({
        ...position,
        latitudeDelta: 0.015,
        longitudeDelta: 0.015,
      });
    }
  }, [route, position?.latitude, position?.longitude]);

  if (!hasAndroidMapsKey) {
    return (
      <LeafletMap
        position={position}
        destination={destination}
        route={route}
        trail={trail}
        onDestination={onDestination}
      />
    );
  }

  return (
    <View
      style={{
        height: 280,
        borderRadius: 22,
        overflow: "hidden",
        backgroundColor: colors.section,
      }}
    >
      <MapView
        ref={ref}
        style={{ flex: 1 }}
        showsUserLocation={Boolean(position)}
        onPress={(e) => onDestination?.(e.nativeEvent.coordinate)}
      >
        {position && (
          <Marker coordinate={position} title="Your location" pinColor="navy" />
        )}
        {destination && (
          <Marker coordinate={destination} title="Destination" />
        )}
        {route && route.coordinates.length > 1 && (
          <Polyline
            coordinates={route.coordinates.map(([latitude, longitude]) => ({
              latitude,
              longitude,
            }))}
            strokeWidth={5}
            strokeColor={colors.accent}
          />
        )}
        {trail.length > 1 && (
          <Polyline
            coordinates={trail}
            strokeWidth={3}
            strokeColor={colors.ink}
          />
        )}
      </MapView>
    </View>
  );
}
