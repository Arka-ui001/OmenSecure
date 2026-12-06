import React, { useEffect, useState } from "react";
import { AppState, Pressable, Text, View } from "react-native";
import {
  NavigationContainer,
  createNavigationContainerRef,
  DefaultTheme,
} from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import { useFonts } from "expo-font";
import {
  House,
  Route,
  ShieldCheck,
  Grid2X2,
  BookOpen,
  UserRound,
} from "lucide-react-native";
import type { RootStack, Tabs } from "./src/types";
import { Brand, colors } from "./src/components/UI";
import { AuthProvider } from "./src/state/Auth";
import { JourneyProvider, useJourney } from "./src/state/Journey";
import { HomeScreen } from "./src/screens/Home";
import { RoutesScreen } from "./src/screens/Routes";
import { JourneyScreen, SafetyCheckScreen } from "./src/screens/Journey";
import { ToolsScreen } from "./src/screens/Tools";
import { ResourcesScreen, LegalScreen } from "./src/screens/Resources";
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
  Tools: Grid2X2,
  Resources: BookOpen,
  Profile: UserRound,
};
function MainTabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.blue,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: "Inter_600SemiBold", fontSize: 10 },
        tabBarIcon: ({ color, size }) => {
          const Icon = icons[route.name];
          return <Icon size={size} color={color} strokeWidth={1.75} />;
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen
        name="Routes"
        component={RoutesScreen}
        options={{ title: "Safe Routes" }}
      />
      <Tab.Screen
        name="Journey"
        component={JourneyScreen}
        options={{ title: "Journey" }}
      />
      <Tab.Screen
        name="Tools"
        component={ToolsScreen}
        options={{ title: "Safety Tools" }}
      />
      <Tab.Screen name="Resources" component={ResourcesScreen} />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}
function SafetyNavigation() {
  const state = useJourney();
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
      state.refresh().catch(() => {});
      if (!nav.isReady()) return;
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
  }, [ready, state.refresh]);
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
                Tools: "tools",
                Resources: "resources",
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
          headerTitleStyle: { fontFamily: "Inter_600SemiBold" },
          headerTintColor: colors.ink,
          contentStyle: { backgroundColor: colors.paper },
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Emergency SOS"
              onPress={() => nav.navigate("SOS")}
              style={{
                backgroundColor: colors.red,
                borderRadius: 7,
                paddingHorizontal: 13,
                paddingVertical: 9,
              }}
            >
              <Text style={{ fontFamily: "Inter_700Bold", color: "white" }}>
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
          options={{ title: "OMEN SECURE" }}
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
    Inter_400Regular: require("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
    Inter_600SemiBold: require("@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf"),
    Inter_700Bold: require("@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf"),
    PlayfairDisplay_700Bold: require("@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf"),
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
        <Text>Loading OMEN SECURE…</Text>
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
