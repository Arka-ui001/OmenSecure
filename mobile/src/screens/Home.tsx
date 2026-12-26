import React, { useCallback, useState } from "react";
import { View, Text, Pressable, Linking } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import * as Location from "expo-location";
import {
  MapPin,
  Users,
  Clock,
  LifeBuoy,
  ChevronRight,
  Search,
} from "lucide-react-native";
import type { Contact, Tabs } from "../types";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  Card,
  StatusChip,
  Notice,
  Rule,
  colors,
  useRootNav,
} from "../components/UI";
import { api } from "../services/api";
import { trackingSession } from "../services/tracking";
import { useAuth } from "../state/Auth";
import { useJourney } from "../state/Journey";

export function HomeScreen() {
  const tabs = useNavigation<BottomTabNavigationProp<Tabs>>();
  const root = useRootNav();
  const { user } = useAuth();
  const { journey } = useJourney();

  const [locationOn, setLocationOn] = useState(false);
  const [locationReady, setLocationReady] = useState(false);
  const [permissionMissing, setPermissionMissing] = useState(false);
  const [contactCount, setContactCount] = useState<number | null>(null);

  const loadStatus = useCallback(async () => {
    const [servicesOn, fg, session] = await Promise.all([
      Location.hasServicesEnabledAsync().catch(() => false),
      Location.getForegroundPermissionsAsync().catch(() => ({ granted: false })),
      trackingSession().catch(() => null),
    ]);
    const ready = Boolean(servicesOn && fg.granted);
    setPermissionMissing(!ready);
    setLocationReady(ready);
    setLocationOn(Boolean(ready && session));

    if (user) {
      const contacts = await api<Contact[]>("/api/contacts").catch(() => null);
      if (contacts) {
        setContactCount(
          contacts.filter((c) => c.verified && c.notification_enabled).length,
        );
      }
    } else {
      setContactCount(null);
    }
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      loadStatus().catch(() => {});
    }, [loadStatus]),
  );

  const journeyValue = !journey
    ? "None"
    : journey.state === "DEVIATION_CHECK" || journey.state === "EMERGENCY_PENDING"
      ? "Check-in needed"
      : journey.state === "CREATED"
        ? "Planned"
        : "Active";

  const journeyTone = !journey
    ? "neutral"
    : journey.state === "DEVIATION_CHECK" || journey.state === "EMERGENCY_PENDING"
      ? "danger"
      : "active";

  const primaryLabel = !journey
    ? "Plan a safer route"
    : journey.state === "CREATED"
      ? "Start a journey"
      : journey.state === "DEVIATION_CHECK"
        ? "Respond to safety check-in"
        : "Open active journey";

  const onPrimary = () => {
    if (!journey) tabs.navigate("Routes");
    else if (journey.state === "DEVIATION_CHECK") root.navigate("SafetyCheck");
    else tabs.navigate("Journey");
  };

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Heading>
          {user ? `Stay safe,\n${user.name.split(" ")[0]}` : "Safer walks\nmade simple"}
        </Heading>
        <Copy muted>
          Live check-ins, better-lit routes, and trusted contacts.
        </Copy>
      </View>

      {/* Figma-style Pill Search Bar -> Routes */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Search destination or safer route"
        onPress={() => tabs.navigate("Routes")}
        style={({ pressed }) => ({
          backgroundColor: colors.section,
          borderRadius: 30,
          minHeight: 54,
          paddingHorizontal: 20,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Search size={18} color={colors.ink} strokeWidth={2.1} />
        <Text
          style={{
            fontFamily: "PlusJakartaSans_600SemiBold",
            fontSize: 15,
            color: colors.mutedDark,
          }}
        >
          Search destination or route
        </Text>
      </Pressable>

      {permissionMissing && (
        <Notice
          text="Turn on location access so you can compare nearby routes and share live updates during a journey."
          tone="info"
          actionLabel="Enable location"
          onAction={async () => {
            const res = await Location.requestForegroundPermissionsAsync().catch(
              () => ({ granted: false, canAskAgain: false }),
            );
            const servicesOn = await Location.hasServicesEnabledAsync().catch(
              () => false,
            );
            if (!res.granted && !res.canAskAgain) {
              await Linking.openSettings().catch(() => {});
            } else if (res.granted && !servicesOn) {
              await Linking.sendIntent(
                "android.settings.LOCATION_SOURCE_SETTINGS",
              ).catch(() => Linking.openSettings().catch(() => {}));
            }
            await loadStatus();
          }}
        />
      )}

      {/* Live Safety Status Chips */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        <StatusChip
          label="Location"
          value={locationOn ? "Sharing" : locationReady ? "Ready" : "Off"}
          tone={locationReady ? "ok" : "neutral"}
        />
        <StatusChip
          label="Journey"
          value={journeyValue}
          tone={journeyTone}
        />
        <StatusChip
          label="Contacts"
          value={
            contactCount === null
              ? user
                ? "—"
                : "Sign in"
              : `${contactCount} ready`
          }
          tone={contactCount && contactCount > 0 ? "ok" : "neutral"}
        />
      </View>

      {/* Primary Action Card */}
      <Card>
        <Subheading>
          {journey
            ? journey.dest_label || "Current journey"
            : "Walking somewhere?"}
        </Subheading>
        <Copy muted>
          {journey
            ? journey.state === "DEVIATION_CHECK"
              ? "Your route changed or paused. Confirm you are safe or ask for help."
              : "Live monitoring keeps your trusted contacts updated if you miss a check-in."
            : "Compare walking routes by street lighting, active areas, and nearby help before you head out."}
        </Copy>
        <Button title={primaryLabel} onPress={onPrimary} />
      </Card>

      {/* Secondary Actions */}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Button
            title="Report hazard"
            secondary
            onPress={() => root.navigate("Report")}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title="Trusted contacts"
            secondary
            onPress={() =>
              user ? root.navigate("Contacts") : tabs.navigate("Profile")
            }
          />
        </View>
      </View>

      {/* Quick Utility Rows */}
      <Card style={{ paddingVertical: 4 }}>
        {[
          {
            title: "Plan or compare routes",
            subtitle: "Search a destination and check lighting and nearby help",
            Icon: MapPin,
            onPress: () => tabs.navigate("Routes"),
          },
          {
            title: "Trusted contacts",
            subtitle:
              contactCount && contactCount > 0
                ? `${contactCount} verified contact${contactCount === 1 ? "" : "s"} ready`
                : "Add someone you trust for trip alerts",
            Icon: Users,
            onPress: () =>
              user ? root.navigate("Contacts") : tabs.navigate("Profile"),
          },
          {
            title: "Past journeys & alerts",
            subtitle: "Review your completed trips and incident records",
            Icon: Clock,
            onPress: () => root.navigate("History"),
          },
          {
            title: "Helplines & nearby help",
            subtitle: "112, 102, 1091, police stations, hospitals, and guides",
            Icon: LifeBuoy,
            onPress: () => tabs.navigate("Support"),
          },
        ].map(({ title, subtitle, Icon, onPress }, idx) => (
          <View key={title}>
            {idx > 0 && <Rule />}
            <Pressable
              accessibilityRole="button"
              onPress={onPress}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                minHeight: 60,
                paddingVertical: 10,
                opacity: pressed ? 0.65 : 1,
              })}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: colors.accentSoft,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon size={18} color={colors.accent} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_600SemiBold",
                    fontSize: 15,
                    color: colors.ink,
                  }}
                >
                  {title}
                </Text>
                <Text
                  style={{
                    fontFamily: "PlusJakartaSans_400Regular",
                    fontSize: 12,
                    color: colors.muted,
                  }}
                >
                  {subtitle}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.muted} />
            </Pressable>
          </View>
        ))}
      </Card>

      <Copy muted style={{ fontSize: 12, lineHeight: 18 }}>
        SURAKSHA helps you plan and share trips, but cannot guarantee safety
        or emergency response if permissions, battery, or connectivity are lost.
      </Copy>
    </Screen>
  );
}
