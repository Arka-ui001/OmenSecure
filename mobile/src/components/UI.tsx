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
import { ShieldCheck, Eye, EyeOff } from "lucide-react-native";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import type { RootStack } from "../types";

export const colors = {
  paper: "#F2F2F2",
  surface: "#FFFFFF",
  section: "#EFEEEE",
  ink: "#000000",
  accent: "#FA4A0C",
  accentSoft: "#FFF0EB",
  blue: "#FA4A0C",
  supportBlue: "#365B8C",
  footer: "#111111",
  muted: "#9A9A9D",
  mutedDark: "#5A5A5E",
  line: "#E5E5EA",
  red: "#D92D20",
  redSoft: "#FEF2F2",
  light: "#FFF0EB",
  ok: "#166534",
  okSoft: "#ECFDF5",
  warn: "#92400E",
  warnSoft: "#FEF3C7",
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const cardShadow = {
  shadowColor: "#393939",
  shadowOffset: { width: 0, height: 10 },
  shadowOpacity: 0.07,
  shadowRadius: 20,
  elevation: 3,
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
    <Text
      style={[
        styles.copy,
        muted && { color: colors.mutedDark },
        style,
      ]}
    >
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

export function Subheading({ children }: { children: React.ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.subheading}>
      {children}
    </Text>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

export function Rule() {
  return <View style={{ height: 1, backgroundColor: colors.line }} />;
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: object;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function StatusChip({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "active" | "ok" | "warn" | "danger";
}) {
  const palette = {
    neutral: { bg: colors.surface, fg: colors.ink, dot: colors.muted },
    active: { bg: colors.surface, fg: colors.accent, dot: colors.accent },
    ok: { bg: colors.surface, fg: colors.ok, dot: colors.ok },
    warn: { bg: colors.surface, fg: colors.warn, dot: colors.warn },
    danger: { bg: colors.redSoft, fg: colors.red, dot: colors.red },
  }[tone];

  return (
    <View
      accessibilityLabel={`${label}: ${value}`}
      style={{
        backgroundColor: palette.bg,
        borderRadius: 20,
        paddingVertical: 12,
        paddingHorizontal: 14,
        flex: 1,
        minWidth: 100,
        gap: 4,
        ...cardShadow,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <View
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: palette.dot,
          }}
        />
        <Text
          numberOfLines={1}
          style={{
            fontFamily: "PlusJakartaSans_500Medium",
            fontSize: 11,
            color: colors.mutedDark,
            flexShrink: 1,
          }}
        >
          {label}
        </Text>
      </View>
      <Text
        numberOfLines={1}
        style={{
          fontFamily: "PlusJakartaSans_700Bold",
          fontSize: 13,
          color: palette.fg,
        }}
      >
        {value}
      </Text>
    </View>
  );
}

export function Brand() {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <ShieldCheck color={colors.accent} size={24} strokeWidth={2.3} />
      <Text
        style={{
          fontFamily: "PlusJakartaSans_800ExtraBold",
          fontSize: 18,
          color: colors.ink,
          letterSpacing: -0.3,
        }}
      >
        SURAKSHA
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
              ? colors.surface
              : colors.accent,
          opacity: disabled || busy ? 0.45 : pressed ? 0.85 : 1,
          borderColor: secondary ? colors.line : "transparent",
          borderWidth: secondary ? 1 : 0,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={secondary ? colors.ink : "#F6F6F9"} />
      ) : (
        <Text
          style={{
            fontFamily: "PlusJakartaSans_600SemiBold",
            color: secondary ? colors.ink : "#F6F6F9",
            textAlign: "center",
            fontSize: 15,
          }}
        >
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function TextButton({
  title,
  onPress,
  danger = false,
  disabled = false,
}: {
  title: string;
  onPress: () => void | Promise<unknown>;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={() => onPress()}
      style={({ pressed }) => ({
        minHeight: 48,
        justifyContent: "center",
        alignSelf: "flex-start",
        paddingHorizontal: 4,
        opacity: disabled ? 0.45 : pressed ? 0.65 : 1,
      })}
    >
      <Text
        style={{
          fontFamily: "PlusJakartaSans_600SemiBold",
          fontSize: 15,
          color: danger ? colors.red : colors.accent,
        }}
      >
        {title}
      </Text>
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
  placeholder,
  error,
  variant = "box",
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  secureTextEntry?: boolean;
  keyboardType?: "default" | "email-address" | "phone-pad" | "decimal-pad";
  multiline?: boolean;
  placeholder?: string;
  error?: string;
  variant?: "box" | "underline";
}) {
  const [hidden, setHidden] = useState(secureTextEntry);
  const isUnderline = variant === "underline";
  return (
    <View style={{ gap: isUnderline ? 2 : 6 }}>
      <Text
        style={[
          styles.label,
          isUnderline && {
            color: colors.mutedDark,
            fontSize: 14,
            opacity: 0.75,
          },
        ]}
      >
        {label}
      </Text>
      <View style={{ position: "relative", justifyContent: "center" }}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          secureTextEntry={secureTextEntry ? hidden : false}
          keyboardType={keyboardType}
          autoCapitalize={
            keyboardType === "email-address" || secureTextEntry
              ? "none"
              : "sentences"
          }
          autoCorrect={!secureTextEntry && keyboardType !== "email-address"}
          multiline={multiline}
          style={[
            isUnderline ? styles.inputUnderline : styles.input,
            secureTextEntry && { paddingRight: 48 },
            multiline && { minHeight: 96, textAlignVertical: "top" },
            error ? { borderColor: colors.red } : null,
          ]}
        />
        {secureTextEntry && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? "Show password" : "Hide password"}
            onPress={() => setHidden((v) => !v)}
            style={{
              position: "absolute",
              right: 0,
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {hidden ? (
              <Eye size={18} color={colors.mutedDark} />
            ) : (
              <EyeOff size={18} color={colors.mutedDark} />
            )}
          </Pressable>
        )}
      </View>
      {error ? (
        <Text
          style={{
            fontFamily: "PlusJakartaSans_500Medium",
            fontSize: 12,
            color: colors.red,
          }}
        >
          {error}
        </Text>
      ) : null}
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
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 48,
      }}
    >
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: colors.accent, false: colors.line }}
      />
      <View style={{ flex: 1 }}>
        <Copy style={{ fontSize: 13, lineHeight: 19 }}>{label}</Copy>
      </View>
    </View>
  );
}

export function Notice({
  text,
  tone = "info",
  actionLabel,
  onAction,
}: {
  text: string;
  tone?: "info" | "warn" | "error";
  actionLabel?: string;
  onAction?: () => void;
}) {
  if (!text) return null;
  const accentColor =
    tone === "error"
      ? colors.red
      : tone === "warn"
        ? colors.warn
        : colors.accent;
  const bg =
    tone === "error"
      ? colors.redSoft
      : tone === "warn"
        ? colors.warnSoft
        : colors.surface;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: bg,
        borderRadius: 20,
        paddingVertical: 14,
        paddingHorizontal: 18,
        gap: 6,
        ...(tone === "info" ? cardShadow : {}),
      }}
    >
      <Text
        style={{
          fontFamily: "PlusJakartaSans_500Medium",
          color: colors.ink,
          fontSize: 13,
          lineHeight: 20,
        }}
      >
        {text}
      </Text>
      {actionLabel && onAction && (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={{ alignSelf: "flex-start", paddingVertical: 6 }}
        >
          <Text
            style={{
              fontFamily: "PlusJakartaSans_600SemiBold",
              fontSize: 14,
              color: accentColor,
            }}
          >
            {actionLabel}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

export function Screen({
  children,
  footer = false,
  noPadding = false,
}: {
  children: React.ReactNode;
  footer?: boolean;
  noPadding?: boolean;
}) {
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.paper }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: noPadding ? 0 : spacing.md,
          gap: spacing.md,
          paddingBottom: spacing.xl,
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
        padding: spacing.lg,
        borderRadius: 24,
        gap: 12,
      }}
    >
      <Text
        style={{
          color: "white",
          fontFamily: "PlusJakartaSans_700Bold",
          fontSize: 16,
          letterSpacing: 0.2,
        }}
      >
        SURAKSHA
      </Text>
      <Copy style={{ color: "#C7C7CC", fontSize: 13, lineHeight: 20 }}>
        Personal safety utility for safer walking routes, live trip check-ins,
        and trusted-contact alerts.
      </Copy>
      <View style={{ flexDirection: "row", gap: 20 }}>
        <Pressable
          accessibilityRole="link"
          onPress={() => nav.navigate("Legal", { path: "/terms" })}
          style={{ minHeight: 48, justifyContent: "center" }}
        >
          <Text
            style={{
              color: "#FFFFFF",
              fontFamily: "PlusJakartaSans_600SemiBold",
              fontSize: 13,
              textDecorationLine: "underline",
            }}
          >
            Terms and Conditions
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="link"
          onPress={() => nav.navigate("Legal", { path: "/privacy" })}
          style={{ minHeight: 48, justifyContent: "center" }}
        >
          <Text
            style={{
              color: "#FFFFFF",
              fontFamily: "PlusJakartaSans_600SemiBold",
              fontSize: 13,
              textDecorationLine: "underline",
            }}
          >
            Privacy Policy
          </Text>
        </Pressable>
      </View>
      <Copy style={{ color: "#8E8E93", fontSize: 11 }}>
        © 2026 SURAKSHA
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
          : "Something went wrong. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return { message, setMessage, busy, run };
}

export const styles = StyleSheet.create({
  copy: {
    fontFamily: "PlusJakartaSans_400Regular",
    fontSize: 14,
    color: colors.ink,
    lineHeight: 21,
  },
  heading: {
    fontFamily: "PlusJakartaSans_800ExtraBold",
    fontSize: 28,
    lineHeight: 34,
    color: colors.ink,
    letterSpacing: -0.6,
  },
  subheading: {
    fontFamily: "PlusJakartaSans_700Bold",
    fontSize: 17,
    lineHeight: 23,
    color: colors.ink,
    letterSpacing: -0.2,
  },
  sectionLabel: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 12,
    color: colors.mutedDark,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 20,
    gap: 12,
    ...cardShadow,
  },
  button: {
    minHeight: 56,
    borderRadius: 30,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    color: colors.ink,
    fontSize: 13,
  },
  input: {
    fontFamily: "PlusJakartaSans_500Medium",
    fontSize: 15,
    color: colors.ink,
    minHeight: 52,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: colors.section,
  },
  inputUnderline: {
    fontFamily: "PlusJakartaSans_600SemiBold",
    fontSize: 17,
    color: colors.ink,
    minHeight: 48,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#C7C7CC",
    backgroundColor: "transparent",
  },
});
