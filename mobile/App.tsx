import React, { useEffect, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import {
  NavigationContainer,
  createNavigationContainerRef,
  DefaultTheme,
} from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import { useFonts } from "expo-font";
import {
  House,
  Route,
  ShieldCheck,
  LifeBuoy,
  UserRound,
} from "lucide-react-native";
import type { RootStack, Tabs } from "./src/types";
import { Brand, colors } from "./src/components/UI";
import { AuthProvider, useAuth } from "./src/state/Auth";
import { JourneyProvider, useJourney } from "./src/state/Journey";
import { HomeScreen } from "./src/screens/Home";
import { RoutesScreen } from "./src/screens/Routes";
import { JourneyScreen, SafetyCheckScreen } from "./src/screens/Journey";
import { SupportScreen } from "./src/screens/Support";
import { LegalScreen } from "./src/screens/Resources";
import { ProfileScreen } from "./src/screens/Profile";
import { ContactsScreen } from "./src/screens/Contacts";
import { HistoryScreen } from "./src/screens/History";
import { ReportScreen } from "./src/screens/Report";
import { SOSScreen } from "./src/screens/SOS";

const nav = createNavigationContainerRef<RootStack>();
const Stack = createNativeStackNavigator<RootStack>(),
  Tab = createBottomTabNavigator<Tabs>();
const icons = {
  Home: House,
  Routes: Route,
  Journey: ShieldCheck,
  Support: LifeBuoy,
  Profile: UserRound,
};
function MainTabs() {
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.paper,
          borderTopWidth: 0,
          elevation: 0,
          paddingTop: 8,
          paddingBottom: Math.max(8, insets.bottom),
          height: 60 + Math.max(0, insets.bottom),
        },
        tabBarLabelStyle: {
          fontFamily: "PlusJakartaSans_600SemiBold",
          fontSize: 11,
        },
        tabBarIcon: ({ color }) => {
          const Icon = icons[route.name];
          return <Icon size={21} color={color} strokeWidth={2} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen
        name="Routes"
        component={RoutesScreen}
        options={{ title: "Routes" }}
      />
      <Tab.Screen
        name="Journey"
        component={JourneyScreen}
        options={{ title: "Journey" }}
      />
      <Tab.Screen
        name="Support"
        component={SupportScreen}
        options={{ title: "Support" }}
      />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}
function SafetyNavigation() {
  const state = useJourney();
  const auth = useAuth();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (
      ready &&
      state.journey?.state === "DEVIATION_CHECK" &&
      AppState.currentState === "active"
    ) {
      const current = nav.getCurrentRoute()?.name;
      if (current !== "SafetyCheck" && current !== "SOS")
        nav.navigate("SafetyCheck");
    }
  }, [ready, state.journey?.id, state.journey?.state]);
  useEffect(() => {
    const open = (response: Notifications.NotificationResponse) => {
      const data = response.notification.request.content.data || {};
      if (!nav.isReady()) return;
      if (!auth.user) {
        nav.navigate("Main", { screen: "Profile" });
        return;
      }
      state.refresh().catch(() => {});
      if (typeof data.report_id === "string") nav.navigate("Report");
      else if (typeof data.incident_id === "string")
        nav.navigate("SOS", { incidentId: data.incident_id });
      else if (
        data.type === "DEVIATION_CONFIRMED" ||
        data.type === "UNUSUAL_STOP_DETECTED"
      )
        nav.navigate("SafetyCheck");
      else nav.navigate("Main", { screen: "Journey" });
    };
    const response =
      Notifications.addNotificationResponseReceivedListener(open);
    const received = Notifications.addNotificationReceivedListener(() =>
      state.refresh().catch(() => {}),
    );
    if (ready)
      Notifications.getLastNotificationResponseAsync()
        .then((last) => {
          if (last) open(last);
        })
        .catch(() => {});
    return () => {
      response.remove();
      received.remove();
    };
  }, [ready, auth.user?.id, state.refresh]);
  return (
    <NavigationContainer
      ref={nav}
      onReady={() => setReady(true)}
      theme={{
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          primary: colors.blue,
          background: colors.paper,
          card: colors.paper,
          text: colors.ink,
          border: colors.line,
        },
      }}
      linking={{
        prefixes: ["omensecure://"],
        config: {
          screens: {
            Main: {
              screens: {
                Home: "home",
                Routes: "routes",
                Journey: "journey",
                Support: "support",
                Profile: "profile",
              },
            },
            Contacts: "contacts",
            Report: "report",
            History: "history",
            SOS: "emergency/:incidentId?",
            SafetyCheck: "safety-check",
          },
        },
      }}
    >
      <Stack.Navigator
        screenOptions={{
          headerTitleStyle: { fontFamily: "PlusJakartaSans_700Bold" },
          headerTintColor: colors.ink,
          headerShadowVisible: false,
          headerStyle: { backgroundColor: colors.paper },
          contentStyle: { backgroundColor: colors.paper },
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Emergency SOS"
              onPress={() => nav.navigate("SOS")}
              style={({ pressed }) => ({
                backgroundColor: colors.red,
                borderRadius: 22,
                minWidth: 60,
                minHeight: 44,
                paddingHorizontal: 16,
                paddingVertical: 8,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Text
                style={{
                  fontFamily: "PlusJakartaSans_700Bold",
                  fontSize: 13,
                  color: "white",
                }}
              >
                SOS
              </Text>
            </Pressable>
          ),
        }}
      >
        <Stack.Screen
          name="Main"
          component={MainTabs}
          options={{ headerTitle: () => <Brand /> }}
        />
        <Stack.Screen
          name="Contacts"
          component={ContactsScreen}
          options={{ title: "Trusted contacts" }}
        />
        <Stack.Screen
          name="Report"
          component={ReportScreen}
          options={{ title: "Street Hazard" }}
        />
        <Stack.Screen
          name="History"
          component={HistoryScreen}
          options={{ title: "Your dashboard" }}
        />
        <Stack.Screen
          name="SOS"
          component={SOSScreen}
          options={{ title: "Emergency SOS", presentation: "modal" }}
        />
        <Stack.Screen
          name="Legal"
          component={LegalScreen}
          options={{ title: "SURAKSHA" }}
        />
        <Stack.Screen
          name="SafetyCheck"
          component={SafetyCheckScreen}
          options={{
            title: "Safety check",
            presentation: "fullScreenModal",
            gestureEnabled: false,
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
export default function App() {
  const [loaded, error] = useFonts({
    PlusJakartaSans_400Regular: require("@expo-google-fonts/plus-jakarta-sans/400Regular/PlusJakartaSans_400Regular.ttf"),
    PlusJakartaSans_500Medium: require("@expo-google-fonts/plus-jakarta-sans/500Medium/PlusJakartaSans_500Medium.ttf"),
    PlusJakartaSans_600SemiBold: require("@expo-google-fonts/plus-jakarta-sans/600SemiBold/PlusJakartaSans_600SemiBold.ttf"),
    PlusJakartaSans_700Bold: require("@expo-google-fonts/plus-jakarta-sans/700Bold/PlusJakartaSans_700Bold.ttf"),
    PlusJakartaSans_800ExtraBold: require("@expo-google-fonts/plus-jakarta-sans/800ExtraBold/PlusJakartaSans_800ExtraBold.ttf"),
  });
  if (!loaded && !error)
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.paper,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text>Loading SURAKSHA…</Text>
      </View>
    );
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <AuthProvider>
        <JourneyProvider>
          <SafetyNavigation />
        </JourneyProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
