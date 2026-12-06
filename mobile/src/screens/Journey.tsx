import React, { useEffect, useState } from "react";
import { Linking } from "react-native";
import { useNetInfo } from "@react-native-community/netinfo";
import { remainingRouteMeters } from "../services/routeProgress";
import { useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { Tabs } from "../types";
import {
  Screen,
  Heading,
  Copy,
  Button,
  Card,
  Notice,
  useAction,
  useRootNav,
} from "../components/UI";
import { JourneyMap } from "../components/JourneyMap";
import { useJourney } from "../state/Journey";
import {
  monitoringStatus,
  requestMonitoringPermission,
  currentFix,
  startTracking,
} from "../services/tracking";
import { post } from "../services/api";
export function JourneyScreen() {
  const state = useJourney(),
    root = useRootNav(),
    tabs = useNavigation<BottomTabNavigationProp<Tabs>>(),
    a = useAction();
  const [health, setHealth] = useState("");
  useEffect(() => {
    const read = () =>
      monitoringStatus()
        .then(setHealth)
        .catch((e: Error) => setHealth(e.message));
    read();
    const id = setInterval(read, 5000);
    return () => clearInterval(id);
  }, []);
  const network = useNetInfo();
  const j = state.journey;
  const remaining =
    state.fix && j?.active_route
      ? remainingRouteMeters(state.fix, j.active_route.coordinates)
      : null;
  return (
    <Screen>
      <Heading>Safe Journey</Heading>
      <Notice text={a.message || state.error} />
      {network.isConnected === false && (
        <Notice text="Device offline. Backend deadlines still run; contacts can only see the last acknowledged GPS location." />
      )}
      <Card>
        <Copy>{health}</Copy>
        <Button
          title="Open device permission settings"
          secondary
          onPress={() => a.run(() => Linking.openSettings())}
        />
      </Card>
      {!j ? (
        <>
          <Copy>No active journey is confirmed by the backend.</Copy>
          <Button
            title="Plan a journey"
            onPress={() => tabs.navigate("Routes")}
          />
        </>
      ) : (
        <>
          <Card>
            <Heading>{j.state.replaceAll("_", " ")}</Heading>
            <Copy>
              Destination: {j.dest_label || `${j.dest_lat}, ${j.dest_lon}`}
            </Copy>
            <Copy>
              Last GPS received by server:{" "}
              {j.last_location_at
                ? new Date(j.last_location_at).toLocaleString()
                : "Not received"}
            </Copy>
            <Copy muted>
              {j.active_route
                ? `Current route: ${(j.active_route.distance_m! / 1000).toFixed(2)} km · ${Math.ceil(j.active_route.estimated_duration_s / 60)} min total walking estimate.`
                : "Route unavailable"}
            </Copy>
            {remaining !== null && (
              <Copy>
                Approximate remaining route: {(remaining / 1000).toFixed(2)} km
                · {Math.ceil(remaining / 1.4 / 60)} min at walking speed
              </Copy>
            )}
            {state.fix && (
              <Copy muted>
                Last GPS accuracy: ±{Math.round(state.fix.accuracy_m)}m.
                Readings over 50m accuracy are not used for deviation evidence.
              </Copy>
            )}
            <Copy muted>
              Remaining progress is approximate; road traffic and real-world
              safety are not guaranteed.
            </Copy>
          </Card>
          <JourneyMap
            position={state.fix}
            destination={{ latitude: j.dest_lat, longitude: j.dest_lon }}
            route={j.active_route}
            trail={state.trail}
          />
          <Button
            title={
              j.state === "CREATED"
                ? "Start planned journey"
                : "Resume native monitoring if interrupted"
            }
            onPress={() =>
              a.run(async () => {
                await requestMonitoringPermission();
                if (j.state === "CREATED") {
                  const fix = await currentFix();
                  await post(`/api/journeys/${j.id}/start`);
                  await startTracking({ kind: "journey", id: j.id });
                  await post(`/api/journeys/${j.id}/locations`, fix);
                  await state.refresh();
                } else await state.resume();
              })
            }
          />
          {j.state === "DEVIATION_CHECK" && (
            <Button
              title="Respond to safety check"
              onPress={() => root.navigate("SafetyCheck")}
            />
          )}
          <Button
            title="I Need Help — Emergency SOS"
            danger
            onPress={() =>
              a.run(async () => {
                const incidentId = await state.danger();
                root.navigate("SOS", { incidentId });
              })
            }
          />
          {j.arrival_prompt_shown && (
            <Notice text="GPS indicates destination proximity. Confirm safe arrival below; it is never completed automatically." />
          )}
          <Button
            title="Confirm safe arrival / complete journey"
            onPress={() => a.run(() => state.finish())}
          />
          <Button
            title="Cancel journey and stop tracking"
            secondary
            onPress={() => a.run(() => state.finish(true))}
          />
        </>
      )}
      <Button
        title="Refresh server state"
        secondary
        onPress={() => a.run(state.refresh)}
      />
      <Button
        title="Journey history"
        secondary
        onPress={() => root.navigate("History")}
      />
    </Screen>
  );
}
export function SafetyCheckScreen() {
  const state = useJourney(),
    root = useRootNav(),
    a = useAction();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const j = state.journey;
  const remaining = j?.safety_check_timeout_at
    ? Math.max(
        0,
        Math.ceil((Date.parse(j.safety_check_timeout_at) - now) / 1000),
      )
    : null;
  return (
    <Screen>
      <Heading>Are you safe?</Heading>
      <Copy>
        {j?.safety_check_reason === "UNUSUAL_STOP"
          ? "An unusually long stop was detected. Are you safe?"
          : "Your location appears to be away from your planned route. Are you safe?"}
      </Copy>
      <Notice text={a.message || state.error} />
      <Button
        title="I'm Safe"
        disabled={!j || j.state !== "DEVIATION_CHECK"}
        onPress={() =>
          a.run(async () => {
            const message = await state.confirmSafe();
            a.setMessage(message);
          })
        }
      />
      <Button
        danger
        title="I Need Help"
        onPress={() =>
          a.run(async () => {
            if (!state.journey) {
              root.navigate("SOS");
              return;
            }
            const incidentId = await state.danger();
            root.navigate("SOS", { incidentId });
          })
        }
      />
      <Copy>
        {j?.state === "DEVIATION_CHECK"
          ? `Server response deadline: ${remaining === null ? "checking…" : `${remaining}s`}. This display timer does not trigger or cancel escalation.`
          : `Current server state: ${j?.state || "No active journey"}`}
      </Copy>
      <Copy muted>
        If you cannot respond, the backend controls contact escalation even if
        this app disconnects. Contact delivery and calling status must be
        checked, not assumed.
      </Copy>
      <Button secondary title="Back to journey" onPress={() => root.goBack()} />
    </Screen>
  );
}
