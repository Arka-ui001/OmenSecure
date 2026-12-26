import React, { useEffect, useState } from "react";
import { Linking, Share, View, Text, Pressable } from "react-native";
import { ChevronRight, ShieldCheck } from "lucide-react-native";
import {
  Screen,
  Heading,
  Subheading,
  Copy,
  Button,
  TextButton,
  Card,
  Field,
  Consent,
  Notice,
  Rule,
  colors,
  cardShadow,
  useAction,
  useRootNav,
} from "../components/UI";
import { api, API_URL } from "../services/api";
import { useAuth } from "../state/Auth";
import { registerPush, unregisterPush } from "../services/notifications";
import { stopTracking } from "../services/tracking";
import { keys, secure } from "../services/storage";
import type { Readiness } from "../types";

export function ProfileScreen() {
  const auth = useAuth();
  const root = useRootNav();
  const a = useAction();

  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">(
    "login",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [emailErr, setEmailErr] = useState("");
  const [passwordErr, setPasswordErr] = useState("");

  const [notify, setNotify] = useState(false);
  const [push, setPush] = useState<
    {
      id: string;
      title: string;
      status: string;
      error_detail: string | null;
    }[]
  >([]);
  const [ready, setReady] = useState<Readiness | null>(null);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");

  useEffect(() => {
    setName(auth.user?.name || "");
    setPhone(auth.user?.phone || "");
    setNotify(auth.user?.notify_on_arrival || false);
  }, [auth.user]);

  useEffect(() => {
    api<Readiness>("/api/journey-readiness", {}, false)
      .then(setReady)
      .catch(() => {});
  }, []);

  function validateAuth(): boolean {
    let ok = true;
    setEmailErr("");
    setPasswordErr("");
    if (mode !== "reset" && !email.includes("@")) {
      setEmailErr("Enter a valid email address.");
      ok = false;
    }
    if (mode !== "forgot" && password.length < 8) {
      setPasswordErr("Password must be at least 8 characters.");
      ok = false;
    }
    return ok;
  }

  if (auth.loading) {
    return (
      <Screen>
        <Copy muted>Loading your account…</Copy>
      </Screen>
    );
  }

  if (!auth.user) {
    const isTabMode = mode === "login" || mode === "register";
    return (
      <Screen noPadding>
        {/* Figma-style white rounded-bottom auth header with 2-tab underline switcher */}
        <View
          style={{
            backgroundColor: colors.surface,
            borderBottomLeftRadius: 30,
            borderBottomRightRadius: 30,
            paddingTop: 28,
            paddingHorizontal: 28,
            gap: 20,
            ...cardShadow,
          }}
        >
          <View style={{ alignItems: "center", gap: 10 }}>
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 32,
                backgroundColor: colors.accentSoft,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ShieldCheck size={34} color={colors.accent} strokeWidth={2.1} />
            </View>
            <Subheading>
              {mode === "forgot"
                ? "Reset your password"
                : mode === "reset"
                  ? "Enter reset code"
                  : "SURAKSHA"}
            </Subheading>
            <Copy muted style={{ textAlign: "center", fontSize: 13 }}>
              Save your trusted contacts, journey history, and hazard reports
              securely.
            </Copy>
          </View>

          {isTabMode && (
            <View style={{ flexDirection: "row", paddingHorizontal: 12 }}>
              {[
                { key: "login" as const, label: "Sign in" },
                { key: "register" as const, label: "Sign up" },
              ].map((t) => {
                const active = mode === t.key;
                return (
                  <Pressable
                    key={t.key}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    onPress={() => {
                      setEmailErr("");
                      setPasswordErr("");
                      setMode(t.key);
                    }}
                    style={{
                      flex: 1,
                      alignItems: "center",
                      paddingVertical: 14,
                      borderBottomWidth: 3,
                      borderBottomColor: active ? colors.accent : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: "PlusJakartaSans_600SemiBold",
                        fontSize: 16,
                        color: active ? colors.ink : colors.mutedDark,
                      }}
                    >
                      {t.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        <View style={{ padding: 24, gap: 18 }}>
          <Notice text={a.message || auth.message} tone="warn" />

          {mode === "register" && (
            <>
              <Field
                variant="underline"
                label="Full name"
                value={name}
                onChangeText={setName}
                placeholder="Your name"
              />
              <Field
                variant="underline"
                label="Phone number (optional)"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                placeholder="+91 98765 43210"
              />
            </>
          )}

          {mode !== "reset" && (
            <Field
              variant="underline"
              label="Email address"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setEmailErr("");
              }}
              keyboardType="email-address"
              placeholder="you@example.com"
              error={emailErr}
            />
          )}

          {mode === "reset" && (
            <Field
              variant="underline"
              label="Reset code from your email"
              value={code}
              onChangeText={setCode}
              placeholder="Paste single-use code"
            />
          )}

          {mode !== "forgot" && (
            <Field
              variant="underline"
              label={mode === "reset" ? "New password" : "Password"}
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setPasswordErr("");
              }}
              secureTextEntry
              placeholder="At least 8 characters"
              error={passwordErr}
            />
          )}

          {mode !== "forgot" && (
            <TextButton
              title="Forgot password?"
              onPress={() => {
                setEmailErr("");
                setPasswordErr("");
                setMode("forgot");
              }}
            />
          )}

          <Button
            title={
              mode === "register"
                ? "Create account"
                : mode === "forgot"
                  ? "Send reset code"
                  : mode === "reset"
                    ? "Update password"
                    : "Sign in"
            }
            onPress={() =>
              a.run(async () => {
                if (!validateAuth()) return;
                if (mode === "login" || mode === "register") {
                  await auth.authenticate(
                    mode,
                    mode === "login"
                      ? { email, password }
                      : { name, email, password, phone: phone || null },
                  );
                  setPassword("");
                } else if (mode === "forgot") {
                  const result = await api<{ message: string }>(
                    "/api/auth/forgot-password",
                    { method: "POST", body: JSON.stringify({ email }) },
                    false,
                  );
                  a.setMessage(result.message);
                  setMode("reset");
                } else {
                  const result = await api<{ message: string }>(
                    "/api/auth/reset-password",
                    {
                      method: "POST",
                      body: JSON.stringify({ token: code.trim(), password }),
                    },
                    false,
                  );
                  setPassword("");
                  setCode("");
                  setMode("login");
                  a.setMessage(result.message);
                }
              })
            }
          />

          <View style={{ gap: 2 }}>
            {!isTabMode && (
              <TextButton
                title="Back to Sign in"
                onPress={() => {
                  setEmailErr("");
                  setPasswordErr("");
                  setMode("login");
                }}
              />
            )}
            {mode !== "reset" && (
              <TextButton
                title="I already have a reset code"
                onPress={() => {
                  setEmailErr("");
                  setPasswordErr("");
                  setMode("reset");
                }}
              />
            )}
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <Heading>{auth.user.name}</Heading>
        <Copy muted>{auth.user.email}</Copy>
      </View>

      <Notice text={a.message} tone="info" />

      {/* Personal Details */}
      <Card>
        <Subheading>Account details</Subheading>
        <Field label="Name" value={name} onChangeText={setName} />
        <Field
          label="Phone number"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="+91…"
        />
        <Consent
          label="Notify my trusted contacts when I confirm safe arrival"
          value={notify}
          onChange={setNotify}
        />
        <Button
          title="Save changes"
          onPress={() =>
            a.run(async () => {
              await api("/api/account/profile", {
                method: "PATCH",
                body: JSON.stringify({
                  name,
                  phone: phone || null,
                  notify_on_arrival: notify,
                }),
              });
              await auth.reload();
              a.setMessage("Changes saved.");
            })
          }
        />
      </Card>

      {/* Quick Navigation Rows */}
      <Card style={{ paddingVertical: 4 }}>
        {[
          {
            label: "Trusted emergency contacts",
            onPress: () => root.navigate("Contacts"),
          },
          {
            label: "Past journeys & incidents",
            onPress: () => root.navigate("History"),
          },
          {
            label: "My hazard reports",
            onPress: () => root.navigate("Report"),
          },
        ].map((item, idx) => (
          <View key={item.label}>
            {idx > 0 && <Rule />}
            <Pressable
              accessibilityRole="button"
              onPress={item.onPress}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                minHeight: 52,
              }}
            >
              <Text
                style={{
                  fontFamily: "PlusJakartaSans_600SemiBold",
                  fontSize: 14,
                  color: colors.ink,
                }}
              >
                {item.label}
              </Text>
              <ChevronRight size={18} color={colors.muted} />
            </Pressable>
          </View>
        ))}
      </Card>

      {/* Device Alerts & Permissions */}
      <Card>
        <Subheading>Alerts & device permissions</Subheading>
        <Copy muted>
          {ready
            ? `SMS alerts: ${ready.sms_ready ? "Available" : "Unavailable"} · Live links: ${ready.live_sharing_ready ? "Available" : "Unavailable"}`
            : "Manage push notifications and phone location permissions."}
        </Copy>
        <Button
          title="Enable safety alerts on this phone"
          secondary
          onPress={() => a.run(async () => a.setMessage(await registerPush()))}
        />
        <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
          <TextButton
            title="Open phone settings"
            onPress={() => a.run(() => Linking.openSettings())}
          />
          <TextButton
            title="Disable phone alerts"
            onPress={() =>
              a.run(async () => {
                await unregisterPush();
                a.setMessage("Phone alerts disabled on this device.");
              })
            }
          />
          <TextButton
            title="Check alert status"
            onPress={() =>
              a.run(async () =>
                setPush(
                  await api<typeof push>("/api/devices/notifications/status"),
                ),
              )
            }
          />
        </View>
        {push.map((p) => (
          <Copy key={p.id} muted style={{ fontSize: 12 }}>
            {p.title}: {p.status}
            {p.error_detail ? ` (${p.error_detail})` : ""}
          </Copy>
        ))}
      </Card>

      {auth.user.role === "admin" && (
        <TextButton
          title="Open administrator portal"
          onPress={() => a.run(() => Linking.openURL(`${API_URL}/admin`))}
        />
      )}

      {/* Privacy: Data Export & Account Deletion */}
      <Card>
        <Subheading>Your data & account</Subheading>
        <Copy muted>
          Export a copy of your account records, or permanently delete your
          account after ending any active journey or emergency.
        </Copy>
        <TextButton
          title="Export my account data"
          onPress={() =>
            a.run(async () => {
              const exported = await api<Record<string, unknown>>(
                "/api/account/export",
              );
              await Share.share({
                title: "SURAKSHA Account Data Export",
                message: JSON.stringify(exported, null, 2),
              });
              a.setMessage("Account data exported.");
            })
          }
        />
        <Rule />
        <Field
          label="Current password"
          value={deletePassword}
          onChangeText={setDeletePassword}
          secureTextEntry
        />
        <Field
          label="Type DELETE to confirm"
          value={deleteConfirm}
          onChangeText={setDeleteConfirm}
        />
        <Button
          danger
          title="Delete my account"
          disabled={!deletePassword || deleteConfirm.trim() !== "DELETE"}
          onPress={() =>
            a.run(async () => {
              await api("/api/account/delete", {
                method: "POST",
                body: JSON.stringify({
                  password: deletePassword,
                  confirm_text: "DELETE",
                }),
              });
              await stopTracking().catch(() => {});
              await secure.remove(keys.token);
              await secure.remove(keys.userId);
              await secure.remove(keys.emergency);
              await secure.remove(keys.device);
              setDeletePassword("");
              setDeleteConfirm("");
              await auth.reload().catch(() => {});
              a.setMessage("Your account has been deleted.");
            })
          }
        />
      </Card>

      <TextButton
        title="Sign out"
        danger
        onPress={() => a.run(auth.logout)}
      />
    </Screen>
  );
}
