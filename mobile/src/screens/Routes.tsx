import React, { useEffect, useState } from "react";
import { Alert, Linking, Pressable, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import * as Location from "expo-location";
import { MapPin, Navigation } from "lucide-react-native";
import type {
  Tabs,
  Fix,
  Point,
  Route,
  Journey,
  Contact,
  Readiness,
} from "../types";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  TextButton,
  Card,
  Field,
  Consent,
  Notice,
  Rule,
  colors,
  useAction,
} from "../components/UI";
import { JourneyMap } from "../components/JourneyMap";
import { api, post } from "../services/api";
import { secure } from "../services/storage";
import {
  currentFix,
  requestMonitoringPermission,
  startTracking,
} from "../services/tracking";
import { registerPush } from "../services/notifications";
import { useAuth } from "../state/Auth";
import { useJourney } from "../state/Journey";

const RECENT_KEY = "omen.recent.places";
type Place = { lat: number; lon: number; display_name: string };

export function RoutesScreen() {
  const { user } = useAuth();
  const state = useJourney();
  const tabs = useNavigation<BottomTabNavigationProp<Tabs>>();
  const action = useAction();

  const [fix, setFix] = useState<Fix | null>(null);
  const [dest, setDest] = useState<Point | null>(null);
  const [label, setLabel] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [recent, setRecent] = useState<Place[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [selected, setSelected] = useState(0);
  const [monitor, setMonitor] = useState(false);
  const [escalate, setEscalate] = useState(false);
  const [readiness, setReadiness] = useState<Readiness | null>(null);

  useEffect(() => {
    api<Readiness>("/api/journey-readiness", {}, false)
      .then(setReadiness)
      .catch(() => {});
    secure
      .get(RECENT_KEY)
      .then((raw) => {
        if (raw) setRecent(JSON.parse(raw));
      })
      .catch(() => {});
    Location.getForegroundPermissionsAsync()
      .then(async (perm) => {
        if (perm.granted) return currentFix();
        if (perm.canAskAgain) {
          const asked = await Location.requestForegroundPermissionsAsync();
          if (asked.granted) return currentFix();
        }
        return null;
      })
      .then((point) => {
        if (point) setFix(point);
      })
      .catch(() => {});
  }, []);

  function choose(point: Point, name = "Pinned destination") {
    setDest(point);
    setLabel(name);
    setRoutes([]);
    setResults([]);
    if (name !== "Pinned destination") {
      const next = [
        { lat: point.latitude, lon: point.longitude, display_name: name },
        ...recent.filter((r) => r.display_name !== name),
      ].slice(0, 4);
      setRecent(next);
      secure.set(RECENT_KEY, JSON.stringify(next)).catch(() => {});
    }
  }

  async function searchPlaces() {
    const data = await api<{ results: Place[] }>(
      `/api/geocode?q=${encodeURIComponent(query.trim())}`,
      {},
      false,
    );
    setResults(data.results);
    if (!data.results.length) {
      action.setMessage(
        "No matching places found. Try a nearby landmark or pin a spot on the map.",
      );
    }
  }

  async function compare() {
    if (!dest) {
      throw new Error("Choose a destination first.");
    }
    let origin = fix;
    if (!origin) {
      origin = await currentFix();
      setFix(origin);
    }
    const bundle = await post<{ routes: Route[] }>("/safe-routes", {
      start_lat: origin.latitude,
      start_lon: origin.longitude,
      end_lat: dest.latitude,
      end_lon: dest.longitude,
      hour: new Date().getHours(),
    });
    setRoutes(bundle.routes);
    setSelected(
      Math.max(
        0,
        bundle.routes.findIndex((r) => r.label === "lower_predicted_risk"),
      ),
    );
  }

  async function start() {
    if (!user) {
      tabs.navigate("Profile");
      return;
    }
    if (!dest || !routes[selected] || !monitor || !escalate) {
      throw new Error(
        "Select a route and confirm both journey permissions before starting.",
      );
    }
    if (state.journey) {
      tabs.navigate("Journey");
      throw new Error(
        "You already have an active journey. Complete or cancel it before starting a new one.",
      );
    }
    if (readiness?.sms_ready) {
      const contacts = await api<Contact[]>("/api/contacts");
      if (!contacts.some((c) => c.verified && c.notification_enabled)) {
        throw new Error(
          "Add and verify at least one trusted contact in Support before starting a journey.",
        );
      }
    }
    try {
      await requestMonitoringPermission();
    } catch (permErr) {
      const msg =
        permErr instanceof Error
          ? permErr.message
          : "Background location permission is required.";
      Alert.alert("Location permission needed", msg, [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: () => Linking.openSettings() },
      ]);
      throw permErr;
    }
    const actual = await currentFix();
    setFix(actual);
    const created = await post<Journey>("/api/journeys", {
      start_lat: actual.latitude,
      start_lon: actual.longitude,
      start_accuracy_m: actual.accuracy_m,
      start_is_manual: false,
      dest_lat: dest.latitude,
      dest_lon: dest.longitude,
      dest_label: label,
      route_label: routes[selected].label,
      travel_hour: new Date().getHours(),
      consent_confirmed: monitor && escalate,
      notify_contacts_on_arrival: user.notify_on_arrival,
    });
    try {
      await post(`/api/journeys/${created.id}/start`);
      await startTracking({ kind: "journey", id: created.id });
      await post(`/api/journeys/${created.id}/locations`, actual);
    } finally {
      await state.refresh();
    }
    try {
      await registerPush();
    } catch (e) {
      Alert.alert(
        "Notifications need attention",
        e instanceof Error
          ? e.message
          : "Turn on notifications in Settings to receive check-in alerts.",
      );
    }
    tabs.navigate("Journey");
  }

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Heading>Plan a safer route</Heading>
        <Copy muted>
          Compare walking routes by lighting, active areas, transit access, and
          nearby help.
        </Copy>
      </View>

      {action.message ? (
        <Notice
          text={action.message}
          tone="warn"
          actionLabel={fix && dest ? "Retry" : undefined}
          onAction={fix && dest ? () => action.run(compare) : undefined}
        />
      ) : null}

      {readiness && (!readiness.sms_ready || !readiness.live_sharing_ready) && (
        <Notice
          text="Automatic SMS alerts are not active right now. You can still compare routes and dial 112 directly in an emergency."
          tone="info"
        />
      )}

      <Card>
        <Field
          label="Where are you heading?"
          value={query}
          onChangeText={setQuery}
          placeholder="Search street, metro station, or landmark"
        />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
          <View style={{ flex: 1 }}>
            <Button
              title="Search places"
              secondary
              disabled={query.trim().length < 2}
              onPress={() => action.run(searchPlaces)}
            />
          </View>
          <TextButton
            title={fix ? "Update location" : "Use current location"}
            onPress={() =>
              action.run(async () => {
                const perm = await Location.requestForegroundPermissionsAsync();
                if (!perm.granted && !perm.canAskAgain) {
                  await Linking.openSettings();
                  return;
                }
                setFix(await currentFix());
              })
            }
          />
        </View>

        {results.length > 0 && (
          <View style={{ borderTopWidth: 1, borderTopColor: colors.line }}>
            {results.map((r, i) => (
              <Pressable
                key={`${r.display_name}-${i}`}
                accessibilityRole="button"
                onPress={() =>
                  choose({ latitude: r.lat, longitude: r.lon }, r.display_name)
                }
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  minHeight: 48,
                  paddingVertical: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.line,
                  opacity: pressed ? 0.65 : 1,
                })}
              >
                <MapPin size={16} color={colors.blue} />
                <Text
                  style={{
                    flex: 1,
                    fontFamily: "PlusJakartaSans_400Regular",
                    fontSize: 13,
                    color: colors.ink,
                  }}
                >
                  {r.display_name}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {!results.length && recent.length > 0 && (
          <View style={{ gap: 4, paddingTop: 4 }}>
            <Copy muted style={{ fontSize: 12 }}>
              Recent places
            </Copy>
            {recent.map((r) => (
              <Pressable
                key={r.display_name}
                accessibilityRole="button"
                onPress={() =>
                  choose({ latitude: r.lat, longitude: r.lon }, r.display_name)
                }
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 13,
                    color: colors.blue,
                  }}
                >
                  {r.display_name}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </Card>

      <JourneyMap
        position={fix}
        destination={dest}
        route={routes[selected]}
        onDestination={(point) => choose(point)}
      />

      {dest && (
        <Copy style={{ fontSize: 13 }}>
          Selected destination: <Text style={{ fontFamily: "PlusJakartaSans_600SemiBold" }}>{label}</Text>
        </Copy>
      )}

      <Button
        disabled={!dest}
        title="Compare walking routes"
        onPress={() => action.run(compare)}
      />

      {routes.map((r, i) => {
        const isLowerRisk = r.label === "lower_predicted_risk";
        const isSelected = selected === i;
        return (
          <Card
            key={r.label || String(i)}
            style={
              isSelected
                ? { borderColor: colors.blue, borderWidth: 1.5 }
                : undefined
            }
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Navigation
                  size={16}
                  color={isLowerRisk ? colors.blue : colors.muted}
                />
                <Subheading>
                  {isLowerRisk ? "Lower-risk route" : "Shortest route"}
                </Subheading>
              </View>
              <Text
                style={{
                  fontFamily: "PlusJakartaSans_600SemiBold",
                  fontSize: 13,
                  color: colors.ink,
                }}
              >
                {Math.ceil(r.estimated_duration_s / 60)} min ·{" "}
                {((r.total_distance_m || 0) / 1000).toFixed(2)} km
              </Text>
            </View>
            <Copy muted>
              {isLowerRisk
                ? "Favors better-lit main roads, active areas, transit access, and nearby help."
                : "Shortest walking distance. May pass through quieter or less-lit stretches."}
            </Copy>
            <Rule />
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <Copy muted style={{ fontSize: 12 }}>
                Environmental risk estimate:{" "}
                {Math.round(r.mean_predicted_risk * 100)}/100
              </Copy>
              <TextButton
                title={isSelected ? "Selected" : "Choose this route"}
                onPress={() => setSelected(i)}
              />
            </View>
          </Card>
        );
      })}

      {routes.length > 0 && (
        <Card>
          <Subheading>Start live journey</Subheading>
          <Consent
            label="Share my location while walking, including when my screen is locked."
            value={monitor}
            onChange={setMonitor}
          />
          <Consent
            label="Alert my verified trusted contacts if I ask for help or miss a safety check-in."
            value={escalate}
            onChange={setEscalate}
          />
          <Copy muted style={{ fontSize: 12, lineHeight: 18 }}>
            A persistent notification will appear while sharing is active. You
            can stop sharing at any time.
          </Copy>
          <Notice text={action.message} tone="warn" />
          <Button
            title={
              user ? "Start journey" : "Sign in to start a journey"
            }
            disabled={!!user && (!monitor || !escalate)}
            onPress={() =>
              action.run(async () => {
                try {
                  await start();
                } catch (err) {
                  Alert.alert(
                    "Could not start journey",
                    err instanceof Error ? err.message : "Please try again.",
                  );
                  throw err;
                }
              })
            }
          />
        </Card>
      )}
    </Screen>
  );
}
