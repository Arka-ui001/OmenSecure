import React, { useEffect, useRef } from "react";
import { View, Text } from "react-native";
import MapView, { Marker, Polyline } from "react-native-maps";
import type { Point, Route } from "../types";
import { colors } from "./UI";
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
  return (
    <View
      style={{
        height: 320,
        borderRadius: 10,
        overflow: "hidden",
        borderWidth: 1,
        borderColor: colors.line,
      }}
    >
      <MapView
        ref={ref}
        style={{ flex: 1 }}
        onPress={(e) => onDestination?.(e.nativeEvent.coordinate)}
        showsUserLocation={!!position}
        showsMyLocationButton={!!position}
        initialRegion={
          position
            ? { ...position, latitudeDelta: 0.015, longitudeDelta: 0.015 }
            : undefined
        }
      >
        {position && (
          <Marker
            coordinate={position}
            title="Latest actual GPS"
            pinColor={colors.blue}
          />
        )}
        {destination && (
          <Marker
            coordinate={destination}
            title="Destination / selected location"
          />
        )}
        {route && (
          <Polyline
            coordinates={route.coordinates.map(([latitude, longitude]) => ({
              latitude,
              longitude,
            }))}
            strokeColor="#15803D"
            strokeWidth={5}
          />
        )}
        {trail.length > 1 && (
          <Polyline
            coordinates={trail}
            strokeColor="#2563EB"
            strokeWidth={3}
            lineDashPattern={[5, 5]}
          />
        )}
      </MapView>
      <Text
        style={{
          backgroundColor: "white",
          fontSize: 10,
          color: colors.muted,
          padding: 4,
        }}
      >
        Green: calculated route · Blue: acknowledged GPS trail · Not a safety
        guarantee
      </Text>
    </View>
  );
}
