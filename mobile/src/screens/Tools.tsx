import React, { useEffect, useState } from "react";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  Card,
  Notice,
  useAction,
  useRootNav,
} from "../components/UI";
import { api } from "../services/api";
import type { Hazard } from "../types";
export function ToolsScreen() {
  const root = useRootNav(),
    a = useAction();
  const [pois, setPois] = useState<
      { name: string; category: string; lat: number; lon: number }[]
    >([]),
    [alerts, setAlerts] = useState<Hazard[]>([]);
  useEffect(() => {
    Promise.all([
      api<typeof pois>("/pois", {}, false),
      api<Hazard[]>("/api/area-alerts", {}, false),
    ])
      .then(([p, r]) => {
        setPois(p);
        setAlerts(r);
      })
      .catch((e: Error) => a.setMessage(e.message));
  }, []);
  return (
    <Screen>
      <Heading>Safety Tools</Heading>
      <Notice text={a.message} />
      <Button
        danger
        title="Emergency SOS"
        onPress={() => root.navigate("SOS")}
      />
      <Button
        title="Report a Street Hazard"
        onPress={() => root.navigate("Report")}
      />
      <Button
        secondary
        title="Trusted contacts"
        onPress={() => root.navigate("Contacts")}
      />
      <Subheading>Verified area alerts</Subheading>
      <Copy muted>
        Only reports confirmed as Validated by the backend appear here. They are
        observations, not a prediction that other streets are safe.
      </Copy>
      {!alerts.length && <Copy>No validated area alerts were returned.</Copy>}
      {alerts.map((r) => (
        <Card key={r.id}>
          <Copy>
            {r.category} · {r.status}
          </Copy>
          <Copy muted>{r.description}</Copy>
          <Copy>
            {r.lat.toFixed(5)}, {r.lon.toFixed(5)}
          </Copy>
        </Card>
      ))}
      <Heading>Police, hospitals & transit</Heading>
      <Copy muted>
        Configured city facilities from the existing backend. Coordinates may be
        incomplete or outdated; verify availability directly.
      </Copy>
      {pois.map((p, i) => (
        <Card key={i}>
          <Copy>
            {p.name} · {p.category}
          </Copy>
          <Copy muted>
            {p.lat.toFixed(5)}, {p.lon.toFixed(5)}
          </Copy>
        </Card>
      ))}
    </Screen>
  );
}
