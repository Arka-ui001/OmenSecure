import React, { useEffect, useState } from "react";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  TextButton,
  Card,
  Notice,
  useAction,
  useRootNav,
} from "../components/UI";
import { api } from "../services/api";
import { useAuth } from "../state/Auth";
import type { Journey, Incident } from "../types";
export function HistoryScreen() {
  const { user } = useAuth(),
    a = useAction(),
    root = useRootNav();
  const [journeys, setJourneys] = useState<Journey[]>([]),
    [incidents, setIncidents] = useState<Incident[]>([]),
    [more, setMore] = useState(true);
  async function load(append = false) {
    const offset = append ? journeys.length : 0;
    const [rows, recent] = await Promise.all([
      api<Journey[]>(`/api/account/journeys?limit=20&offset=${offset}`),
      api<Incident[]>("/api/account/incidents"),
    ]);
    setJourneys(append ? [...journeys, ...rows] : rows);
    setMore(rows.length === 20);
    setIncidents(recent);
  }
  useEffect(() => {
    if (user) load().catch((e: Error) => a.setMessage(e.message));
  }, [user?.id]);
  return (
    <Screen>
      <Heading>Your journeys</Heading>
      <Notice text={a.message} />
      {!user ? (
        <Copy>
          Sign in through Profile to view your private journey history.
        </Copy>
      ) : (
        <>
          <TextButton
            title="Refresh history"
            onPress={() => a.run(() => load())}
          />
          {!journeys.length && (
            <Copy muted>
              No past journeys yet. Your completed and ended journeys will
              appear here.
            </Copy>
          )}
          {journeys.map((j) => (
            <Card key={j.id}>
              <Subheading>{j.dest_label || "Journey"}</Subheading>
              <Copy>
                {j.state} · {new Date(j.created_at).toLocaleString()}
              </Copy>
              <Copy muted>Reference: {j.id}</Copy>
            </Card>
          ))}
          {more && (
            <TextButton
              title="Load older journeys"
              onPress={() => a.run(() => load(true))}
            />
          )}
          <Subheading>Recent safety incidents</Subheading>
          {!incidents.length && (
            <Copy muted>No safety incidents recorded.</Copy>
          )}
          {incidents.map((i) => (
            <Card key={i.id}>
              <Copy>
                {i.trigger_type} · {i.status}
              </Copy>
              <Copy muted>{new Date(i.created_at).toLocaleString()}</Copy>
              {i.status === "ESCALATING" && (
                <Button
                  danger
                  title="View emergency provider status"
                  onPress={() => root.navigate("SOS", { incidentId: i.id })}
                />
              )}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}
