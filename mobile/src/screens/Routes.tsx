import React, { useEffect, useState } from "react";
import { Alert } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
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
  Copy,
  Button,
  Card,
  Field,
  Consent,
  Notice,
  useAction,
} from "../components/UI";
import { JourneyMap } from "../components/JourneyMap";
import { api, post } from "../services/api";
import {
  currentFix,
  requestMonitoringPermission,
  startTracking,
} from "../services/tracking";
import { registerPush } from "../services/notifications";
import { useAuth } from "../state/Auth";
import { useJourney } from "../state/Journey";
export function RoutesScreen() {
  const { user } = useAuth(),
    state = useJourney(),
    tabs = useNavigation<BottomTabNavigationProp<Tabs>>(),
    action = useAction();
  const [fix, setFix] = useState<Fix | null>(null),
    [dest, setDest] = useState<Point | null>(null),
    [label, setLabel] = useState(""),
    [query, setQuery] = useState(""),
    [results, setResults] = useState<
      { lat: number; lon: number; display_name: string }[]
    >([]),
    [routes, setRoutes] = useState<Route[]>([]),
    [selected, setSelected] = useState(0),
    [monitor, setMonitor] = useState(false),
    [escalate, setEscalate] = useState(false),
    [readiness, setReadiness] = useState<Readiness | null>(null);
  useEffect(() => {
    api<Readiness>("/api/journey-readiness", {}, false)
      .then(setReadiness)
      .catch(() => {});
  }, []);
  function choose(point: Point, name = "Pinned destination") {
    setDest(point);
    setLabel(name);
    setRoutes([]);
    setResults([]);
  }
  async function compare() {
    if (!fix || !dest)
      throw new Error("Get your current GPS and choose a destination.");
    const bundle = await post<{ routes: Route[] }>("/safe-routes", {
      start_lat: fix.latitude,
      start_lon: fix.longitude,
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
    if (!dest || !routes[selected] || !monitor || !escalate)
      throw new Error(
        "Choose a route and authorize monitoring and escalation.",
      );
    if (state.journey) {
      tabs.navigate("Journey");
      throw new Error(
        "An existing journey must be resumed, completed or cancelled.",
      );
    }
    const contacts = await api<Contact[]>("/api/contacts");
    if (!contacts.some((c) => c.verified && c.notification_enabled))
      throw new Error(
        "Add and verify at least one emergency contact in Profile before starting.",
      );
    await requestMonitoringPermission();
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
        "Push alerts need attention",
        e instanceof Error ? e.message : "Push is unavailable.",
      );
    }
    tabs.navigate("Journey");
  }
  return (
    <Screen>
      <Heading>Safe Routes</Heading>
      <Copy muted>
        Compare real walking routes. Risk scores are environmental estimates,
        not verified promises of safety. Tap the native map to choose a
        destination.
      </Copy>
      <Notice text={action.message} />
      {readiness &&
        (!readiness.sms_ready ||
          !readiness.live_sharing_ready ||
          !readiness.push_enabled) && (
          <Notice text="Some emergency services are not configured on this backend. Check Profile permissions and contact delivery before relying on monitoring." />
        )}
      <Button
        title={fix ? "Refresh my actual GPS" : "Use my current location"}
        onPress={() => action.run(async () => setFix(await currentFix()))}
      />
      <Field label="Search destination" value={query} onChangeText={setQuery} />
      <Button
        title="Find destination"
        secondary
        disabled={query.trim().length < 2}
        onPress={() =>
          action.run(async () => {
            const data = await api<{ results: typeof results }>(
              `/api/geocode?q=${encodeURIComponent(query.trim())}`,
            );
            setResults(data.results);
            if (!data.results.length)
              action.setMessage(
                "No matching places. Try another address or pin the map.",
              );
          })
        }
      />
      {results.map((r, i) => (
        <Button
          key={i}
          secondary
          title={r.display_name}
          onPress={() =>
            choose({ latitude: r.lat, longitude: r.lon }, r.display_name)
          }
        />
      ))}
      <JourneyMap
        position={fix}
        destination={dest}
        route={routes[selected]}
        onDestination={(point) => choose(point)}
      />
      {dest && (
        <Copy>
          Destination: {label} ({dest.latitude.toFixed(5)},{" "}
          {dest.longitude.toFixed(5)})
        </Copy>
      )}
      <Button
        disabled={!fix || !dest}
        title="Calculate and compare routes"
        onPress={() => action.run(compare)}
      />
      {routes.map((r, i) => (
        <Card key={r.label}>
          <Copy>
            {r.label === "shortest"
              ? "Shortest distance"
              : "Lower predicted risk"}{" "}
            · {((r.total_distance_m || 0) / 1000).toFixed(2)} km ·{" "}
            {Math.ceil(r.estimated_duration_s / 60)} min
          </Copy>
          <Copy muted>
            Comparative risk index: {Math.round(r.mean_predicted_risk * 100)}
            /100
          </Copy>
          <Button
            title={selected === i ? "Selected route" : "Select this route"}
            secondary={selected !== i}
            onPress={() => setSelected(i)}
          />
        </Card>
      ))}
      <Card>
        <Heading>Start Safe Journey</Heading>
        <Consent
          label="I authorize location monitoring, including when locked or using another app, for this journey."
          value={monitor}
          onChange={setMonitor}
        />
        <Consent
          label="I authorize automatic contact SMS and supported trusted-contact calling if I report danger or miss a server safety deadline."
          value={escalate}
          onChange={setEscalate}
        />
        <Copy muted>
          Android shows a persistent location notification. Choose Always /
          Allow all the time when asked. Force-stop, disabled GPS, revoked
          permissions, battery restrictions or connectivity loss can interrupt
          updates. Background permission is requested only when you press Start.
        </Copy>
        <Button
          title={
            user ? "Confirm & Start Safe Journey" : "Sign in to start a journey"
          }
          disabled={!!user && (!monitor || !escalate || !routes.length)}
          onPress={() => action.run(start)}
        />
      </Card>
    </Screen>
  );
}
