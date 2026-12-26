import React, { useEffect, useState } from "react";
import { Linking, View, Text } from "react-native";
import * as Location from "expo-location";
import { useNetInfo } from "@react-native-community/netinfo";
import { remainingRouteMeters } from "../services/routeProgress";
import { useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import type { Contact, Tabs } from "../types";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  TextButton,
  Card,
  StatusChip,
  Notice,
  Rule,
  colors,
  useAction,
  useRootNav,
} from "../components/UI";
import { JourneyMap } from "../components/JourneyMap";
import { useAuth } from "../state/Auth";
import { useJourney } from "../state/Journey";
import {
  requestMonitoringPermission,
  currentFix,
  startTracking,
  trackingSession,
} from "../services/tracking";
import { api, post } from "../services/api";

export function JourneyScreen() {
  const { user } = useAuth();
  const state = useJourney();
  const root = useRootNav();
  const tabs = useNavigation<BottomTabNavigationProp<Tabs>>();
  const a = useAction();
  const network = useNetInfo();

  const [permMissing, setPermMissing] = useState(false);
  const [sharingActive, setSharingActive] = useState(false);
  const [contactCount, setContactCount] = useState(0);

  const checkDevice = async () => {
    const [fg, bg, enabled, session] = await Promise.all([
      Location.getForegroundPermissionsAsync().catch(() => ({ granted: false })),
      Location.getBackgroundPermissionsAsync().catch(() => ({ granted: false })),
      Location.hasServicesEnabledAsync().catch(() => false),
      trackingSession().catch(() => null),
    ]);
    setPermMissing(!enabled || !fg.granted || !bg.granted);
    setSharingActive(Boolean(enabled && fg.granted && session));
    if (user) {
      const contacts = await api<Contact[]>("/api/contacts").catch(() => null);
      if (contacts) {
        setContactCount(
          contacts.filter((c) => c.verified && c.notification_enabled).length,
        );
      }
    }
  };

  useEffect(() => {
    checkDevice().catch(() => {});
    const id = setInterval(() => checkDevice().catch(() => {}), 5000);
    return () => clearInterval(id);
  }, [user?.id]);

  const j = state.journey;
  const remaining =
    state.fix && j?.active_route
      ? remainingRouteMeters(state.fix, j.active_route.coordinates)
      : null;

  const etaMinutes =
    remaining !== null
      ? Math.max(1, Math.ceil(remaining / 1.4 / 60))
      : j?.active_route
        ? Math.max(1, Math.ceil(j.active_route.estimated_duration_s / 60))
        : null;

  const stateTitle = !j
    ? "No active journey"
    : j.state === "CREATED"
      ? "Journey planned"
      : j.state === "DEVIATION_CHECK" || j.state === "EMERGENCY_PENDING"
        ? "Check-in needed"
        : j.state === "COMPLETED" || j.state === "CANCELLED"
          ? "Journey ended"
          : j.state === "CONNECTION_LOST"
            ? "Journey active — reconnecting"
            : "Journey active";

  const stateTone = !j
    ? "neutral"
    : j.state === "DEVIATION_CHECK" || j.state === "EMERGENCY_PENDING"
      ? "danger"
      : j.state === "COMPLETED" || j.state === "CANCELLED"
        ? "neutral"
        : "active";

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Heading>Live Journey</Heading>
        <Copy muted>
          {j
            ? "Track your trip progress and check-in status."
            : "Start a route to share live progress with trusted contacts."}
        </Copy>
      </View>

      <Notice text={a.message || state.error} tone="warn" />

      {network.isConnected === false && (
        <Notice
          text="You're offline. Your trusted contacts can see your last shared location until connection returns."
          tone="warn"
        />
      )}

      {permMissing && (
        <Card>
          <Subheading>Location access needed</Subheading>
          <Copy muted>
            Allow Always location access so we can check on you and alert your
            trusted contacts if your route changes while your screen is locked.
          </Copy>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
            <View style={{ flex: 1 }}>
              <Button
                title="Enable location"
                onPress={() =>
                  a.run(async () => {
                    await requestMonitoringPermission();
                    await checkDevice();
                  })
                }
              />
            </View>
            <TextButton
              title="Open settings"
              onPress={() => a.run(() => Linking.openSettings())}
            />
          </View>
        </Card>
      )}

      {!j ? (
        <Card>
          <StatusChip label="Status" value="No active journey" tone="neutral" />
          <Copy muted>
            Choose a destination on Routes to compare lower-risk walking paths
            and start a monitored trip.
          </Copy>
          <Button
            title="Plan a journey"
            onPress={() => tabs.navigate("Routes")}
          />
          <View style={{ flexDirection: "row", gap: 20 }}>
            <TextButton
              title="Journey history"
              onPress={() => root.navigate("History")}
            />
            <TextButton
              title="Refresh"
              onPress={() => a.run(state.refresh)}
            />
          </View>
        </Card>
      ) : (
        <>
          <Card>
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <StatusChip
                label="Journey"
                value={stateTitle}
                tone={stateTone}
              />
              <StatusChip
                label="Location sharing"
                value={sharingActive ? "On" : "Paused"}
                tone={sharingActive ? "ok" : "warn"}
              />
            </View>

            <Subheading>
              {j.dest_label || `${j.dest_lat.toFixed(4)}, ${j.dest_lon.toFixed(4)}`}
            </Subheading>

            <View style={{ gap: 6 }}>
              <Copy muted>
                Estimated walking time:{" "}
                <Text style={{ fontFamily: "PlusJakartaSans_600SemiBold", color: colors.ink }}>
                  {etaMinutes !== null ? `${etaMinutes} min` : "Unavailable"}
                </Text>
                {remaining !== null
                  ? ` (${(remaining / 1000).toFixed(2)} km left)`
                  : ""}
              </Copy>
              <Copy muted>
                Trusted contacts:{" "}
                <Text style={{ fontFamily: "PlusJakartaSans_600SemiBold", color: colors.ink }}>
                  {contactCount} verified
                </Text>
              </Copy>
              <Copy muted>
                Next check-in:{" "}
                <Text style={{ fontFamily: "PlusJakartaSans_600SemiBold", color: colors.ink }}>
                  {j.safety_check_timeout_at
                    ? `Respond by ${new Date(j.safety_check_timeout_at).toLocaleTimeString()}`
                    : "Automatic if route changes or pauses"}
                </Text>
              </Copy>
            </View>

            <Rule />

            {j.state === "DEVIATION_CHECK" && (
              <Button
                title="Respond to check-in now"
                onPress={() => root.navigate("SafetyCheck")}
              />
            )}

            <Button
              title={
                j.state === "CREATED"
                  ? "Start journey"
                  : "Resume location sharing"
              }
              secondary={j.state === "DEVIATION_CHECK"}
              onPress={() =>
                a.run(async () => {
                  await requestMonitoringPermission();
                  if (j.state === "CREATED") {
                    const fix = await currentFix();
                    await post(`/api/journeys/${j.id}/start`);
                    await startTracking({ kind: "journey", id: j.id });
                    await post(`/api/journeys/${j.id}/locations`, fix);
                    await state.refresh();
                  } else {
                    await state.resume();
                  }
                  await checkDevice();
                })
              }
            />
          </Card>

          <JourneyMap
            position={state.fix}
            destination={{ latitude: j.dest_lat, longitude: j.dest_lon }}
            route={j.active_route}
            trail={state.trail}
          />

          {j.arrival_prompt_shown && (
            <Notice
              text="You appear to be near your destination. Confirm arrival below when you're safely inside."
              tone="info"
            />
          )}

          <Card>
            <Button
              title="I've arrived safely"
              onPress={() => a.run(() => state.finish())}
            />
            <Button
              title="I need help — Emergency SOS"
              danger
              onPress={() =>
                a.run(async () => {
                  const incidentId = await state.danger();
                  root.navigate("SOS", { incidentId });
                })
              }
            />
            <TextButton
              title="Cancel journey"
              onPress={() => a.run(() => state.finish(true))}
            />
          </Card>
        </>
      )}
    </Screen>
  );
}

export function SafetyCheckScreen() {
  const state = useJourney();
  const root = useRootNav();
  const a = useAction();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const timeout = state.journey?.safety_check_timeout_at;

  useEffect(() => {
    if (!timeout) {
      setSecondsLeft(null);
      return;
    }
    const update = () =>
      setSecondsLeft(
        Math.max(0, Math.ceil((Date.parse(timeout) - Date.now()) / 1000)),
      );
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [timeout]);

  return (
    <Screen>
      <Heading>Are you safe?</Heading>
      <Copy muted>
        {state.journey?.safety_check_reason === "UNUSUAL_STOP"
          ? "Your trip appears to have paused away from your destination."
          : "Your route appears to have changed from the path you selected."}
      </Copy>
      <Notice text={a.message} tone="warn" />

      {secondsLeft !== null && (
        <Card style={{ borderColor: colors.red, borderWidth: 1.5 }}>
          <Subheading>
            {secondsLeft > 0
              ? `Please respond within ${secondsLeft}s`
              : "Check-in time elapsed"}
          </Subheading>
          <Copy muted>
            {secondsLeft > 0
              ? "If you don't respond, we'll notify your verified trusted contacts with your last location."
              : "Checking whether your trusted contacts have been alerted…"}
          </Copy>
        </Card>
      )}

      <Button
        title="I'm safe — keep going"
        onPress={() =>
          a.run(async () => {
            const msg = await state.confirmSafe();
            a.setMessage(msg);
            if (root.canGoBack()) root.goBack();
          })
        }
      />
      <Button
        title="I need help — alert contacts"
        danger
        onPress={() =>
          a.run(async () => {
            const incidentId = await state.danger();
            root.navigate("SOS", { incidentId });
          })
        }
      />
    </Screen>
  );
}
