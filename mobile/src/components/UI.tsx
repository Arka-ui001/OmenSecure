import React, { useState } from "react";
import {
  View,
  Text,
  Pressable,
  TextInput,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from "react-native";
import { ShieldCheck } from "lucide-react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStack } from "../types";
export const colors = {
  paper: "#FCFCFA",
  section: "#F7F7F5",
  ink: "#0F1E3D",
  blue: "#1E4B8F",
  footer: "#0B1936",
  muted: "#526074",
  line: "#DCE2EA",
  red: "#B91C1C",
  light: "#EEF4FB",
};
export const useRootNav = () =>
  useNavigation<NativeStackNavigationProp<RootStack>>();
export function Copy({
  children,
  muted = false,
  style,
}: {
  children: React.ReactNode;
  muted?: boolean;
  style?: object;
}) {
  return (
    <Text style={[styles.copy, muted && { color: colors.muted }, style]}>
      {children}
    </Text>
  );
}
export function Heading({ children }: { children: React.ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}
export function Card({ children }: { children: React.ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}
export function Brand() {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <ShieldCheck color={colors.blue} size={27} strokeWidth={2.2} />
      <Text
        style={{ fontFamily: "Inter_700Bold", fontSize: 20, color: colors.ink }}
      >
        OMEN <Text style={{ fontFamily: "Inter_400Regular" }}>SECURE</Text>
      </Text>
    </View>
  );
}
export function Button({
  title,
  onPress,
  danger = false,
  secondary = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void | Promise<unknown>;
  danger?: boolean;
  secondary?: boolean;
  disabled?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={async () => {
        setBusy(true);
        try {
          await onPress();
        } finally {
          setBusy(false);
        }
      }}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: danger
            ? colors.red
            : secondary
              ? "#fff"
              : colors.blue,
          opacity: disabled || busy ? 0.45 : pressed ? 0.75 : 1,
          borderColor: secondary ? colors.line : "transparent",
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={secondary ? colors.blue : "#fff"} />
      ) : (
        <Text
          style={{
            fontFamily: "Inter_600SemiBold",
            color: secondary ? colors.ink : "#fff",
            textAlign: "center",
            fontSize: 14,
          }}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}
export function Field({
  label,
  value,
  onChangeText,
  secureTextEntry = false,
  keyboardType = "default",
  multiline = false,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: "default" | "email-address" | "phone-pad" | "decimal-pad";
  multiline?: boolean;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize={
          keyboardType === "email-address" || secureTextEntry
            ? "none"
            : "sentences"
        }
        autoCorrect={!secureTextEntry && keyboardType !== "email-address"}
        multiline={multiline}
        style={[
          styles.input,
          multiline && { minHeight: 90, textAlignVertical: "top" },
        ]}
      />
    </View>
  );
}
export function Consent({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.blue }}
      />
      <View style={{ flex: 1 }}>
        <Copy>{label}</Copy>
      </View>
    </View>
  );
}
export function Notice({ text }: { text: string }) {
  return text ? (
    <View
      accessibilityLiveRegion="polite"
      style={{ backgroundColor: "#FEF3C7", borderRadius: 8, padding: 12 }}
    >
      <Text
        style={{
          fontFamily: "Inter_400Regular",
          color: "#78350F",
          fontSize: 13,
          lineHeight: 20,
        }}
      >
        {text}
      </Text>
    </View>
  ) : null;
}
export function Screen({
  children,
  footer = false,
}: {
  children: React.ReactNode;
  footer?: boolean;
}) {
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.paper }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 20,
          gap: 18,
          paddingBottom: 40,
          flexGrow: 1,
        }}
      >
        {children}
        {footer && <Footer />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
export function Footer() {
  const nav = useRootNav();
  return (
    <View
      style={{
        backgroundColor: colors.footer,
        borderTopWidth: 3,
        borderTopColor: colors.blue,
        padding: 24,
        borderRadius: 8,
        gap: 14,
      }}
    >
      <Text
        style={{ color: "white", fontFamily: "Inter_700Bold", fontSize: 20 }}
      >
        OMEN SECURE
      </Text>
      <Copy style={{ color: "#CBD5E1" }}>
        Helping women move through their cities with greater confidence,
        awareness, and access to safety support.
      </Copy>
      <Button
        secondary
        title="Terms and Conditions"
        onPress={() => nav.navigate("Legal", { path: "/terms" })}
      />
      <Button
        secondary
        title="Privacy Policy"
        onPress={() => nav.navigate("Legal", { path: "/privacy" })}
      />
      <Copy style={{ color: "#94A3B8", fontSize: 11 }}>
        © 2026 OMEN SECURE. All rights reserved.
      </Copy>
    </View>
  );
}
export function useAction() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (e) {
      setMessage(
        e instanceof Error
          ? e.message
          : "Action failed. No success is confirmed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return { message, setMessage, busy, run };
}
export const styles = StyleSheet.create({
  copy: {
    fontFamily: "Inter_400Regular",
    fontSize: 14,
    color: colors.ink,
    lineHeight: 22,
  },
  heading: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 25,
    color: colors.ink,
    letterSpacing: -0.65,
  },
  card: {
    backgroundColor: "#fff",
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 10,
    padding: 18,
    gap: 14,
  },
  button: {
    minHeight: 48,
    borderRadius: 8,
    padding: 13,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  label: { fontFamily: "Inter_600SemiBold", color: colors.muted, fontSize: 12 },
  input: {
    fontFamily: "Inter_400Regular",
    fontSize: 16,
    color: colors.ink,
    minHeight: 48,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 8,
    backgroundColor: "#fff",
  },
});
