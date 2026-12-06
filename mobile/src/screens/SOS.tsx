import React, { useEffect, useState } from "react";
import { Linking } from "react-native";
import * as Crypto from "expo-crypto";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { Emergency, RootStack, Incident } from "../types";
import {
  Screen,
  Heading,
  Copy,
  Button,
  Card,
  Notice,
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
export function SOSScreen({ route }: NativeStackScreenProps<RootStack, "SOS">) {
  const { user } = useAuth(),
    journey = useJourney(),
    a = useAction();
  const [incident, setIncident] = useState<Emergency | null>(null),
    [requestId] = useState(() => Crypto.randomUUID());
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
    read().catch((e: Error) => a.setMessage(e.message));
    const id = setInterval(() => read().catch(() => {}), 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [user?.id, route.params?.incidentId]);
  async function send() {
    if (!user)
      throw new Error(
        "Sign in through Profile to notify saved contacts. You can dial emergency services below without signing in.",
      );
    const fix = await currentFix();
    const result = await post<Emergency>("/api/emergencies", {
      ...fix,
      request_id: requestId,
      consent_confirmed: true,
    });
    setIncident(result);
    await secure.set(keys.emergency, result.incident_id);
    await journey.refresh();
  }
  return (
    <Screen>
      <Heading>Emergency Assistance</Heading>
      <Copy>
        Sending SOS authorizes the server to notify your verified contacts with
        your latest GPS location and attempt the configured trusted-contact
        calling workflow. Device calls require your authorization below.
      </Copy>
      <Notice text={a.message} />
      <Button
        title="Send SOS to my verified contacts"
        danger
        onPress={() => a.run(send)}
      />
      <Button
        title="Open emergency dialer — 112 (Police)"
        danger
        onPress={() => a.run(() => Linking.openURL("tel:112"))}
      />
      <Button
        title="Open ambulance dialer — 102"
        secondary
        onPress={() => a.run(() => Linking.openURL("tel:102"))}
      />
      <Copy muted>
        Opening a dialer does not confirm that a call connected. If GPS or data
        is unavailable, use the dialer directly.
      </Copy>
      {incident && (
        <>
          <Card>
            <Heading>{incident.state}</Heading>
            <Copy>Reference: {incident.incident_id}</Copy>
            <Copy>
              GPS timestamp:{" "}
              {incident.recorded_at
                ? new Date(incident.recorded_at).toLocaleString()
                : "See linked journey latest GPS; no fresh timestamp confirmed here."}
            </Copy>
            {incident.notifications.length === 0 && (
              <Copy>No provider dispatch is confirmed.</Copy>
            )}
            {incident.notifications.map((n) => (
              <Card key={n.id}>
                <Copy>
                  {n.channel} · {n.recipient}
                </Copy>
                <Copy>
                  {n.status} · {n.provider}
                </Copy>
                {n.error_detail && <Notice text={n.error_detail} />}
              </Card>
            ))}
            <Copy muted>
              ACCEPTED means the gateway accepted a request, not that SMS
              arrived or a person answered. DEVICE_ACTION_REQUIRED means use the
              dialer.
            </Copy>
          </Card>
          {incident.state === "ESCALATING" && (
            <Button
              secondary
              title="Enable / resume background emergency location"
              onPress={() =>
                a.run(async () => {
                  await requestMonitoringPermission();
                  await startTracking({
                    kind: incident.journey_id ? "journey" : "emergency",
                    id: incident.journey_id || incident.incident_id,
                  });
                  a.setMessage(
                    "Native location monitoring requested. Keep permissions and GPS enabled.",
                  );
                })
              }
            />
          )}{" "}
          {!incident.journey_id && incident.state === "ESCALATING" && (
            <Button
              secondary
              title="I'm safe — end this emergency and location sharing"
              onPress={() =>
                a.run(async () => {
                  const result = await post<Emergency>(
                    `/api/emergencies/${incident.incident_id}/resolve`,
                  );
                  setIncident(result);
                  const session = await trackingSession();
                  if (session?.kind === "emergency") await stopTracking();
                  await secure.remove(keys.emergency);
                })
              }
            />
          )}
        </>
      )}
      <Copy muted>
        Already-sent messages cannot be withdrawn. Resolving a standalone
        incident or completing its journey revokes the private live link.
      </Copy>
    </Screen>
  );
}
