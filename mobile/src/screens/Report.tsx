import React, { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import type { Fix, Point, Hazard } from "../types";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  TextButton,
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
  useFocusEffect(
    useCallback(() => {
      if (user) load().catch((e: Error) => a.setMessage(e.message));
    }, [user?.id]),
  );
  return (
    <Screen>
      <Heading>Report a street hazard</Heading>
      <Notice text={a.message} />
      <Copy muted>
        Use your current location or tap the map to mark the spot. Reports are
        reviewed before appearing as verified area alerts.
      </Copy>
      <Button
        secondary
        title="Use current location"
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
            : "Sign in through Profile to submit"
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
              `Report submitted for review (${result.status}).`,
            );
            await load();
          })
        }
      />
      <Subheading>Your reports</Subheading>
      {user && (
        <TextButton
          title="Refresh report status"
          onPress={() => a.run(load)}
        />
      )}
      {user && !reports.length && (
        <Copy muted>
          You haven't submitted any reports yet. Reporting poorly lit streets or
          hazards helps others plan safer routes.
        </Copy>
      )}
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
