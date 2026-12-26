import React, { useCallback, useState } from "react";
import { Linking, View, Text, Pressable } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import {
  PhoneCall,
  Users,
  AlertTriangle,
  MapPin,
  Shield,
  BookOpen,
} from "lucide-react-native";
import {
  Screen,
  Heading,
  Subheading,
  SectionLabel,
  Copy,
  Button,
  TextButton,
  Card,
  Notice,
  Rule,
  colors,
  useAction,
  useRootNav,
} from "../components/UI";
import { api } from "../services/api";
import { useAuth } from "../state/Auth";
import type { Contact, Hazard } from "../types";

type Poi = { name: string; category: string; lat: number; lon: number };
type ResourcesPayload = {
  helplines: { label: string; number: string }[];
  notice: string;
};

const DEFAULT_HELPLINES = [
  { label: "Police & Emergency", number: "112" },
  { label: "Ambulance", number: "102" },
  { label: "Women Helpline", number: "1091" },
];

const PRACTICAL_GUIDES = [
  {
    title: "Before walking alone at night",
    body: "Verify at least one trusted contact, choose a better-lit main road route, and keep location sharing active until you reach a familiar place.",
  },
  {
    title: "If you feel followed or unsafe",
    body: "Move toward an open shop, transit station, or police booth. Trigger SOS or dial 112 directly rather than waiting for a check-in timer.",
  },
  {
    title: "Keeping your phone ready",
    body: "Allow Always location access and exempt OMEN SECURE from aggressive battery savers so journey check-ins continue when your screen is locked.",
  },
];

export function SupportScreen() {
  const { user } = useAuth();
  const root = useRootNav();
  const a = useAction();

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [helplines, setHelplines] = useState(DEFAULT_HELPLINES);
  const [pois, setPois] = useState<Poi[]>([]);
  const [alerts, setAlerts] = useState<Hazard[]>([]);
  const [loading, setLoading] = useState(false);
  const [offlineMsg, setOfflineMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setOfflineMsg("");
    try {
      const [resData, poiData, alertData, contactData] = await Promise.all([
        api<ResourcesPayload>("/api/resources", {}, false).catch(() => null),
        api<Poi[]>("/pois", {}, false).catch(() => null),
        api<Hazard[]>("/api/area-alerts", {}, false).catch(() => null),
        user ? api<Contact[]>("/api/contacts").catch(() => null) : Promise.resolve(null),
      ]);
      if (resData?.helplines?.length) setHelplines(resData.helplines);
      if (poiData) setPois(poiData);
      if (alertData) setAlerts(alertData);
      if (contactData) setContacts(contactData);
      if (!resData && !poiData && !alertData) {
        setOfflineMsg(
          "Live alerts and nearby facilities couldn't load right now. Emergency dialers below still work.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      load().catch(() => {});
    }, [load]),
  );

  const verifiedCount = contacts.filter(
    (c) => c.verified && c.notification_enabled,
  ).length;

  return (
    <Screen footer>
      <View style={{ gap: 4 }}>
        <Heading>Support & Resources</Heading>
        <Copy muted>
          Helplines, trusted contacts, nearby help, and hazard reports.
        </Copy>
      </View>

      {offlineMsg ? (
        <Notice
          text={offlineMsg}
          tone="warn"
          actionLabel="Retry"
          onAction={() => load().catch(() => {})}
        />
      ) : null}
      <Notice text={a.message} tone="error" />

      {/* Trusted Contacts */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Users size={18} color={colors.blue} />
          <Subheading>Trusted contacts</Subheading>
        </View>
        <Copy muted>
          {user
            ? verifiedCount > 0
              ? `${verifiedCount} verified contact${verifiedCount === 1 ? "" : "s"} will receive alerts if you trigger SOS or miss a check-in.`
              : "No verified contacts yet. Add and verify someone you trust before starting a journey."
            : "Sign in on Profile to add and verify your trusted emergency contacts."}
        </Copy>
        <TextButton
          title={user ? "Manage trusted contacts" : "Sign in to manage contacts"}
          onPress={() =>
            user
              ? root.navigate("Contacts")
              : root.navigate("Main", { screen: "Profile" })
          }
        />
      </Card>

      {/* Emergency Helplines */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <PhoneCall size={18} color={colors.red} />
          <Subheading>Emergency helplines (India)</Subheading>
        </View>
        <Copy muted>
          Opens your phone dialer directly. Does not replace emergency services.
        </Copy>
        <View style={{ borderTopWidth: 1, borderTopColor: colors.line }}>
          {helplines.map((item) => (
            <Pressable
              key={item.number}
              accessibilityRole="button"
              accessibilityLabel={`Call ${item.label} at ${item.number}`}
              onPress={() =>
                a.run(() => Linking.openURL(`tel:${item.number}`))
              }
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                minHeight: 52,
                paddingVertical: 10,
                borderBottomWidth: 1,
                borderBottomColor: colors.line,
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 14,
                    color: colors.ink,
                  }}
                >
                  {item.label}
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: colors.redSoft,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: "#FECACA",
                }}
              >
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_700Bold",
                    fontSize: 13,
                    color: colors.red,
                  }}
                >
                  Call {item.number}
                </Text>
              </View>
            </Pressable>
          ))}
        </View>
      </Card>

      {/* Hazard Reporting & Verified Area Alerts */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <AlertTriangle size={18} color={colors.blue} />
          <Subheading>Area alerts & hazard reports</Subheading>
        </View>
        <Copy muted>
          Verified community reports highlight street lighting issues or unsafe
          spots. They are observations, not safety guarantees.
        </Copy>
        {loading && !alerts.length ? (
          <Copy muted>Checking nearby area alerts…</Copy>
        ) : alerts.length === 0 ? (
          <View
            style={{
              backgroundColor: colors.section,
              padding: 12,
              borderRadius: 6,
            }}
          >
            <Copy muted>
              No nearby verified alerts yet. You can report a hazard to help
              others.
            </Copy>
          </View>
        ) : (
          alerts.slice(0, 6).map((r) => (
            <View
              key={r.id}
              style={{
                paddingVertical: 10,
                borderTopWidth: 1,
                borderTopColor: colors.line,
                gap: 4,
              }}
            >
              <Text
                style={{
                  fontFamily: "PlusJakartaSans_600SemiBold",
                  fontSize: 14,
                  color: colors.ink,
                }}
              >
                {r.category}
              </Text>
              <Copy muted>{r.description}</Copy>
            </View>
          ))
        )}
        <Button
          title="Report a street hazard"
          secondary
          onPress={() => root.navigate("Report")}
        />
      </Card>

      {/* Nearby Help: Police, Hospitals, Transit */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <MapPin size={18} color={colors.blue} />
          <Subheading>Police, hospitals & transit</Subheading>
        </View>
        <Copy muted>
          Reference locations for your area. Verify opening hours or availability
          locally.
        </Copy>
        {pois.length === 0 ? (
          <Copy muted>
            {offlineMsg
              ? "Nearby facility list is unavailable while offline."
              : "No local facilities listed for this area yet."}
          </Copy>
        ) : (
          pois.slice(0, 10).map((p, idx) => (
            <View
              key={`${p.name}-${idx}`}
              style={{
                paddingVertical: 10,
                borderTopWidth: 1,
                borderTopColor: colors.line,
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 14,
                    color: colors.ink,
                  }}
                >
                  {p.name}
                </Text>
                <SectionLabel>{p.category}</SectionLabel>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${p.name} in maps`}
                onPress={() =>
                  Linking.openURL(
                    `https://maps.google.com/?q=${p.lat},${p.lon}`,
                  )
                }
                style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 8 }}
              >
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 13,
                    color: colors.blue,
                  }}
                >
                  Directions
                </Text>
              </Pressable>
            </View>
          ))
        )}
      </Card>

      {/* Safety Guides */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <BookOpen size={18} color={colors.blue} />
          <Subheading>Safety guides</Subheading>
        </View>
        {PRACTICAL_GUIDES.map((g, idx) => (
          <View key={g.title} style={{ gap: 4 }}>
            {idx > 0 && <Rule />}
            <Text
              style={{
                fontFamily: "PlusJakartaSans_600SemiBold",
                fontSize: 14,
                color: colors.ink,
                paddingTop: idx > 0 ? 8 : 0,
              }}
            >
              {g.title}
            </Text>
            <Copy muted>{g.body}</Copy>
          </View>
        ))}
      </Card>

      {/* Legal */}
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Shield size={18} color={colors.blue} />
          <Subheading>Terms & Privacy</Subheading>
        </View>
        <View style={{ flexDirection: "row", gap: 20 }}>
          <TextButton
            title="Terms and Conditions"
            onPress={() => root.navigate("Legal", { path: "/terms" })}
          />
          <TextButton
            title="Privacy Policy"
            onPress={() => root.navigate("Legal", { path: "/privacy" })}
          />
        </View>
      </Card>
    </Screen>
  );
}
