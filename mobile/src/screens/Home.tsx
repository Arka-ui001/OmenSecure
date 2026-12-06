import React from "react";
import { View, Text, Image } from "react-native";
import { useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import {
  Navigation,
  ShieldCheck,
  PhoneCall,
  MapPin,
} from "lucide-react-native";
import type { Tabs } from "../types";
import {
  Screen,
  Heading,
  Copy,
  Button,
  Card,
  colors,
  useRootNav,
} from "../components/UI";
export function HomeScreen() {
  const tabs = useNavigation<BottomTabNavigationProp<Tabs>>();
  const root = useRootNav();
  const features = [
    {
      title: "Safer Route Choices",
      label: "01 / Route Guidance",
      Icon: Navigation,
      description:
        "Compare your fastest route against a safer option that favors lit main roads, active neighborhoods, and nearby police or hospital access.",
      action: () => tabs.navigate("Routes"),
      button: "Compare Routes",
    },
    {
      title: "Live Journey Check-Ins",
      label: "02 / Trip Monitoring",
      Icon: ShieldCheck,
      description:
        "Track your trip segment by segment. If your path changes unexpectedly, the app checks if you are okay and notifies your family if needed.",
      action: () => tabs.navigate("Journey"),
      button: "Start Journey Monitoring",
    },
    {
      title: "One-Tap Emergency SOS",
      label: "03 / Immediate Assistance",
      Icon: PhoneCall,
      description:
        "Send your live coordinates to trusted contacts immediately and dial emergency police (112) or medical assistance (102) without delay.",
      action: () => root.navigate("SOS"),
      button: "Open Emergency SOS",
    },
    {
      title: "Verified Area Alerts",
      label: "04 / Community Signals",
      Icon: MapPin,
      description:
        "Report broken street lighting, deserted stretches, or unsafe spots on the map. Every report is reviewed before warning other commuters.",
      action: () => root.navigate("Report"),
      button: "Report a Location",
    },
  ];
  return (
    <Screen footer>
      <View style={{ alignItems: "center", gap: 18, paddingTop: 10 }}>
        <Text
          accessibilityRole="header"
          style={{
            fontFamily: "PlayfairDisplay_700Bold",
            fontSize: 36,
            lineHeight: 41,
            letterSpacing: -0.8,
            color: colors.ink,
            textAlign: "center",
          }}
        >
          Let her dreams be limitless,{"\n"}
          <Text style={{ color: colors.blue }}>not her fears.</Text>
        </Text>
        <Copy
          style={{ textAlign: "center", color: colors.muted, fontSize: 15 }}
        >
          Find safer routes, access emergency support, and help make streets
          safer for everyone.
        </Copy>
      </View>
      <Button
        title="Find a Safe Route"
        onPress={() => tabs.navigate("Routes")}
      />
      <Button
        title="Report a Street Hazard"
        secondary
        onPress={() => root.navigate("Report")}
      />
      <Image
        source={require("../../assets/hero-art-wide.jpg")}
        accessibilityLabel="Diverse women looking upward in front of a globe with flowing blue and cream ribbons"
        style={{
          width: "100%",
          height: 215,
          resizeMode: "cover",
          borderRadius: 8,
        }}
      />
      <Heading>How We Help You Travel Safely</Heading>
      {features.map(({ title, label, description, Icon, action, button }) => (
        <Card key={title}>
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <Icon color={colors.blue} size={20} strokeWidth={1.75} />
            <Copy style={{ color: colors.blue, fontSize: 11 }}>{label}</Copy>
          </View>
          <Heading>{title}</Heading>
          <Copy muted>{description}</Copy>
          <Button title={button} secondary onPress={action} />
        </Card>
      ))}
      <Copy muted>
        Risk estimates and contact alerts depend on available data, permissions,
        connectivity, and configured providers. No route is guaranteed safe.
      </Copy>
    </Screen>
  );
}
