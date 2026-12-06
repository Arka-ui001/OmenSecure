import React, { useEffect, useState } from "react";
import type { Fix, Point, Hazard } from "../types";
import {
  Screen,
  Heading,
  Copy,
  Button,
  Card,
  Field,
  Notice,
  useAction,
} from "../components/UI";
import { JourneyMap } from "../components/JourneyMap";
import { api, post } from "../services/api";
import { currentFix } from "../services/tracking";
import { useAuth } from "../state/Auth";
const categories = [
  "Eve Teasing / Verbal Harassment",
  "Stalking",
  "Poor Lighting",
  "Unsafe Crowd",
];
export function ReportScreen() {
  const { user } = useAuth(),
    a = useAction();
  const [fix, setFix] = useState<Fix | null>(null),
    [pin, setPin] = useState<Point | null>(null),
    [category, setCategory] = useState(categories[0]),
    [description, setDescription] = useState(""),
    [reports, setReports] = useState<Hazard[]>([]);
  async function load() {
    setReports(await api<Hazard[]>("/api/reports/mine"));
  }
  useEffect(() => {
    if (user) load().catch((e: Error) => a.setMessage(e.message));
  }, [user?.id]);
  return (
    <Screen>
      <Heading>Report a Street Hazard</Heading>
      <Notice text={a.message} />
      <Copy muted>
        Choose actual GPS or tap the map. Reports enter the real administrative
        review queue; submitting does not make them verified. This backend does
        not support image uploads.
      </Copy>
      <Button
        title="Use actual GPS for report"
        onPress={() =>
          a.run(async () => {
            const point = await currentFix();
            setFix(point);
            setPin(point);
          })
        }
      />
      <JourneyMap position={fix} destination={pin} onDestination={setPin} />
      {pin && (
        <Copy>
          Selected: {pin.latitude.toFixed(5)}, {pin.longitude.toFixed(5)}
        </Copy>
      )}
      {categories.map((c) => (
        <Button
          key={c}
          secondary={category !== c}
          title={c}
          onPress={() => setCategory(c)}
        />
      ))}
      <Field
        label="Description"
        value={description}
        onChangeText={setDescription}
        multiline
      />
      <Button
        title={
          user
            ? "Submit hazard for review"
            : "Sign in through Profile before submitting"
        }
        disabled={!user || !pin || description.trim().length < 5}
        onPress={() =>
          a.run(async () => {
            const result = await post<Hazard>("/reports", {
              category,
              lat: pin!.latitude,
              lon: pin!.longitude,
              description,
            });
            setDescription("");
            a.setMessage(
              `Report saved: ${result.status} (reference ${result.id})`,
            );
            await load();
          })
        }
      />
      <Heading>Your report status</Heading>
      <Button
        secondary
        title="Refresh report status"
        disabled={!user}
        onPress={() => a.run(load)}
      />
      {reports.map((r) => (
        <Card key={r.id}>
          <Copy>
            {r.category} · {r.status}
          </Copy>
          <Copy muted>{r.description}</Copy>
          <Copy muted>{new Date(r.created_at).toLocaleString()}</Copy>
        </Card>
      ))}
    </Screen>
  );
}
