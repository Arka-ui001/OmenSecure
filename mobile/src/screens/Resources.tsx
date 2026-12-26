import React, { useEffect, useState } from "react";
import { Linking } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStack } from "../types";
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
type Resources = {
  helplines: { label: string; number: string }[];
  notice: string;
  legal: { terms: string[]; privacy: string[] };
};
export function ResourcesScreen() {
  const [data, setData] = useState<Resources | null>(null),
    a = useAction(),
    root = useRootNav();
  useEffect(() => {
    api<Resources>("/api/resources", {}, false)
      .then(setData)
      .catch((e: Error) => a.setMessage(e.message));
  }, []);
  return (
    <Screen footer>
      <Heading>Safety Resources</Heading>
      <Notice text={a.message} />
      {data && (
        <>
          <Copy>{data.notice}</Copy>
          {data.helplines.map((item) => (
            <Card key={item.number}>
              <Subheading>{item.label}</Subheading>
              <Button
                title={`Call ${item.number}`}
                onPress={() =>
                  a.run(() => Linking.openURL(`tel:${item.number}`))
                }
              />
            </Card>
          ))}
        </>
      )}
      <Button
        secondary
        title="Terms and Conditions"
        onPress={() => root.navigate("Legal", { path: "/terms" })}
      />
      <Button
        secondary
        title="Privacy Policy"
        onPress={() => root.navigate("Legal", { path: "/privacy" })}
      />
    </Screen>
  );
}
export function LegalScreen({
  route,
}: NativeStackScreenProps<RootStack, "Legal">) {
  const [data, setData] = useState<Resources | null>(null),
    a = useAction();
  useEffect(() => {
    api<Resources>("/api/resources", {}, false)
      .then(setData)
      .catch((e: Error) => a.setMessage(e.message));
  }, []);
  const terms = route.params.path === "/terms";
  return (
    <Screen>
      <Heading>{terms ? "Terms and Conditions" : "Privacy Policy"}</Heading>
      <Notice text={a.message} />
      {data?.legal?.[terms ? "terms" : "privacy"].map((text, index) => (
        <Copy key={index}>{text}</Copy>
      ))}
    </Screen>
  );
}
