import React, { useEffect, useRef, useState } from "react";
import { Linking, Pressable, Text, Vibration, View } from "react-native";
import * as Crypto from "expo-crypto";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ShieldAlert, PhoneCall } from "lucide-react-native";
import type { Emergency, RootStack, Incident } from "../types";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  TextButton,
  Card,
  Consent,
  Notice,
  StatusChip,
  Rule,
  colors,
  useAction,
} from "../components/UI";
import { api, post } from "../services/api";
import {
  currentFix,
  requestMonitoringPermission,
  startTracking,
  stopTracking,
  trackingSession,
} from "../services/tracking";
import { secure, keys } from "../services/storage";
import { useAuth } from "../state/Auth";
import { useJourney } from "../state/Journey";

const HOLD_MS = 1800;

function friendlyStatus(status: string): string {
  switch (status) {
    case "DELIVERED":
      return "Delivered";
    case "ACCEPTED":
      return "Sent to carrier";
    case "PENDING":
      return "Sending…";
    case "DEVICE_ACTION_REQUIRED":
      return "Tap dialer below to call";
    case "NOT_CONFIGURED":
      return "SMS service unavailable";
    case "FAILED":
      return "Could not deliver";
    default:
      return "Status unknown";
  }
}

export function SOSScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, "SOS">) {
  const { user } = useAuth();
  const journey = useJourney();
  const a = useAction();

  const [incident, setIncident] = useState<Emergency | null>(null);
  const [requestId] = useState(() => Crypto.randomUUID());
  const [discreet, setDiscreet] = useState(false);
  const [holdProgress, setHoldProgress] = useState(0);
  const holdTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    const read = async () => {
      let id = route.params?.incidentId || (await secure.get(keys.emergency));
      if (!id) {
        const rows = await api<Incident[]>("/api/account/incidents");
        id = rows.find((row) => row.status === "ESCALATING")?.id || null;
      }
      if (id) {
        const data = await api<Emergency>(`/api/emergencies/${id}`);
        if (alive) setIncident(data);
      }
    };
    read().catch(() => {});
    const id = setInterval(() => read().catch(() => {}), 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [user?.id, route.params?.incidentId]);

  useEffect(() => {
    return () => {
      if (holdTimer.current) clearInterval(holdTimer.current);
    };
  }, []);

  async function send() {
    if (!user) {
      throw new Error(
        "Sign in on Profile to alert your saved contacts. You can dial 112 or 102 below right now.",
      );
    }
    const fix = await currentFix();
    const result = await post<Emergency>("/api/emergencies", {
      ...fix,
      request_id: requestId,
      consent_confirmed: true,
    });
    setIncident(result);
    await secure.set(keys.emergency, result.incident_id);
    if (!discreet) Vibration.vibrate(150);
    await journey.refresh();
  }

  function startHold() {
    if (a.busy) return;
    const started = Date.now();
    setHoldProgress(0.05);
    holdTimer.current = setInterval(() => {
      const pct = Math.min(1, (Date.now() - started) / HOLD_MS);
      setHoldProgress(pct);
      if (pct >= 1) {
        if (holdTimer.current) clearInterval(holdTimer.current);
        holdTimer.current = null;
        setHoldProgress(0);
        a.run(send);
      }
    }, 60);
  }

  function cancelHold() {
    if (holdTimer.current) {
      clearInterval(holdTimer.current);
      holdTimer.current = null;
    }
    setHoldProgress(0);
  }

  const isActive = incident?.state === "ESCALATING";

  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <ShieldAlert size={24} color={colors.red} />
        <Heading>Emergency SOS</Heading>
      </View>

      <Notice text={a.message} tone="warn" />

      {!isActive ? (
        <Card style={{ borderColor: "#FECACA", backgroundColor: colors.surface }}>
          <Subheading>Confirm emergency alert</Subheading>
          <Copy>
            This will notify your trusted contacts and share your live location.
          </Copy>
          <Consent
            label="Silent / discreet mode (no sound or vibration on this phone)"
            value={discreet}
            onChange={setDiscreet}
          />

          {/* Hold-to-activate SOS button */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Press and hold for 2 seconds to send SOS to trusted contacts"
            disabled={a.busy}
            onPressIn={startHold}
            onPressOut={cancelHold}
            style={{
              minHeight: 56,
              borderRadius: 6,
              backgroundColor: colors.red,
              overflow: "hidden",
              justifyContent: "center",
              alignItems: "center",
              opacity: a.busy ? 0.55 : 1,
            }}
          >
            {holdProgress > 0 && (
              <View
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: `${Math.round(holdProgress * 100)}%`,
                  backgroundColor: "#7F1D1D",
                }}
              />
            )}
            <Text
              style={{
                fontFamily: "PlusJakartaSans_700Bold",
                fontSize: 15,
                color: "#FFFFFF",
              }}
            >
              {a.busy
                ? "Sending emergency alert…"
                : holdProgress > 0
                  ? "Keep holding to send SOS…"
                  : "Hold 2 seconds to send SOS"}
            </Text>
          </Pressable>

          <TextButton
            title="Cancel"
            onPress={() => {
              if (navigation.canGoBack()) navigation.goBack();
            }}
          />
        </Card>
      ) : (
        <Card style={{ borderColor: colors.red, borderWidth: 1.5 }}>
          <StatusChip label="SOS status" value="Active — contacts alerted" tone="danger" />
          <Copy muted>
            Last shared location:{" "}
            {incident.recorded_at
              ? new Date(incident.recorded_at).toLocaleTimeString()
              : "Using your latest journey location"}
          </Copy>

          {incident.notifications.length > 0 && (
            <View style={{ borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8, gap: 8 }}>
              {incident.notifications.map((n) => (
                <View
                  key={n.id}
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: "PlusJakartaSans_600SemiBold",
                      fontSize: 13,
                      color: colors.ink,
                    }}
                  >
                    {n.channel === "CALL" ? "Call" : "SMS"} · {n.recipient}
                  </Text>
                  <Text
                    style={{
                      fontFamily: "PlusJakartaSans_400Regular",
                      fontSize: 12,
                      color: colors.muted,
                    }}
                  >
                    {friendlyStatus(n.status)}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {!incident.journey_id && (
            <>
              <Rule />
              <Button
                title="Share live location updates"
                onPress={() =>
                  a.run(async () => {
                    await requestMonitoringPermission();
                    await startTracking({
                      kind: "emergency",
                      id: incident.incident_id,
                    });
                    a.setMessage("Live location sharing is on.");
                  })
                }
              />
              <Button
                secondary
                title="I'm safe — end emergency alert"
                onPress={() =>
                  a.run(async () => {
                    const updated = await post<Emergency>(
                      `/api/emergencies/${incident.incident_id}/resolve`,
                    );
                    const session = await trackingSession();
                    if (
                      session?.kind === "emergency" &&
                      session.id === incident.incident_id
                    ) {
                      await stopTracking(session);
                    }
                    await secure.remove(keys.emergency);
                    setIncident(updated);
                    a.setMessage(
                      "Emergency ended and live location link revoked.",
                    );
                  })
                }
              />
            </>
          )}
        </Card>
      )}

      {/* Direct Emergency Dialers */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <PhoneCall size={18} color={colors.red} />
          <Subheading>Call emergency services directly</Subheading>
        </View>
        <Copy muted>
          Opens your phone app to dial. Opening the dialer does not confirm a
          connected call.
        </Copy>
        <Button
          title="Call Police — 112"
          danger
          onPress={() => a.run(() => Linking.openURL("tel:112"))}
        />
        <Button
          title="Call Ambulance — 102"
          secondary
          onPress={() => a.run(() => Linking.openURL("tel:102"))}
        />
      </Card>
    </Screen>
  );
}
