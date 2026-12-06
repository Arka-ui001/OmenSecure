import React, { useEffect, useState } from "react";
import { Linking } from "react-native";
import {
  Screen,
  Heading,
  Copy,
  Button,
  Card,
  Field,
  Consent,
  Notice,
  useAction,
  useRootNav,
} from "../components/UI";
import { api, API_URL } from "../services/api";
import { useAuth } from "../state/Auth";
import { registerPush, unregisterPush } from "../services/notifications";
import { monitoringStatus } from "../services/tracking";
import type { Readiness } from "../types";
export function ProfileScreen() {
  const auth = useAuth(),
    root = useRootNav(),
    a = useAction();
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">(
      "login",
    ),
    [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [phone, setPhone] = useState(""),
    [password, setPassword] = useState(""),
    [code, setCode] = useState(""),
    [notify, setNotify] = useState(false),
    [health, setHealth] = useState(""),
    [push, setPush] = useState<
      {
        id: string;
        title: string;
        status: string;
        error_detail: string | null;
      }[]
    >([]),
    [ready, setReady] = useState<Readiness | null>(null);
  useEffect(() => {
    setName(auth.user?.name || "");
    setPhone(auth.user?.phone || "");
    setNotify(auth.user?.notify_on_arrival || false);
  }, [auth.user]);
  useEffect(() => {
    api<Readiness>("/api/journey-readiness", {}, false)
      .then(setReady)
      .catch(() => {});
    monitoringStatus()
      .then(setHealth)
      .catch(() => {});
  }, []);
  if (auth.loading)
    return (
      <Screen>
        <Copy>Loading secure account…</Copy>
      </Screen>
    );
  if (!auth.user)
    return (
      <Screen>
        <Heading>
          {mode === "register"
            ? "Create your account"
            : mode === "forgot"
              ? "Password recovery"
              : mode === "reset"
                ? "Reset password"
                : "Welcome back"}
        </Heading>
        <Notice text={a.message || auth.message} />
        {mode === "register" && (
          <>
            <Field label="Your name" value={name} onChangeText={setName} />
            <Field
              label="Phone (optional, international format)"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />
          </>
        )}
        {mode !== "reset" && (
          <Field
            label="Email address"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
          />
        )}
        {mode === "reset" && (
          <Field
            label="Single-use reset code from email"
            value={code}
            onChangeText={setCode}
          />
        )}{" "}
        {mode !== "forgot" && (
          <Field
            label={mode === "reset" ? "New password" : "Password"}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
        )}
        <Button
          title={
            mode === "register"
              ? "Register"
              : mode === "forgot"
                ? "Send reset code"
                : mode === "reset"
                  ? "Set new password"
                  : "Sign in"
          }
          onPress={() =>
            a.run(async () => {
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
        <Button
          secondary
          title={
            mode === "register"
              ? "Already have an account? Sign in"
              : "Create an account"
          }
          onPress={() => setMode(mode === "register" ? "login" : "register")}
        />
        <Button
          secondary
          title="Forgot password?"
          onPress={() => setMode("forgot")}
        />
        <Button
          secondary
          title="I already have a reset code"
          onPress={() => setMode("reset")}
        />
      </Screen>
    );
  return (
    <Screen>
      <Heading>Your account</Heading>
      <Copy>{auth.user.email}</Copy>
      <Notice text={a.message} />
      <Card>
        <Field label="Name" value={name} onChangeText={setName} />
        <Field
          label="Phone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <Consent
          label="Notify verified contacts when I confirm safe arrival"
          value={notify}
          onChange={setNotify}
        />
        <Button
          title="Save profile and arrival preference"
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
              a.setMessage("Profile updated.");
            })
          }
        />
      </Card>
      <Button
        title="Manage verified emergency contacts"
        onPress={() => root.navigate("Contacts")}
      />
      <Button
        title="Journey history and recent incidents"
        secondary
        onPress={() => root.navigate("History")}
      />
      <Card>
        <Heading>Permissions & service status</Heading>
        <Copy>{health}</Copy>
        <Copy>
          Road data: {ready?.routing_ready ? "configured" : "not available"}
          {"\n"}SMS:{" "}
          {ready?.sms_ready
            ? "configured (delivery must be checked)"
            : "not configured"}
          {"\n"}Live links:{" "}
          {ready?.live_sharing_ready ? "configured" : "not configured"}
          {"\n"}Backend push: {ready?.push_enabled ? "enabled" : "disabled"}
          {"\n"}Calling: {ready?.call_mode || "unknown"}
        </Copy>
        <Button
          secondary
          title="Refresh device permissions"
          onPress={() => a.run(async () => setHealth(await monitoringStatus()))}
        />
        <Button
          secondary
          title="Open system permissions"
          onPress={() => a.run(() => Linking.openSettings())}
        />
        <Button
          title="Enable backend push alerts on this device"
          onPress={() => a.run(async () => a.setMessage(await registerPush()))}
        />
        <Button
          secondary
          title="Disable push on this device"
          onPress={() =>
            a.run(async () => {
              await unregisterPush();
              a.setMessage(
                "Device push disabled. SMS contact escalation remains a separate server workflow.",
              );
            })
          }
        />
        <Button
          secondary
          title="Check actual push delivery status"
          onPress={() =>
            a.run(async () =>
              setPush(
                await api<typeof push>("/api/devices/notifications/status"),
              ),
            )
          }
        />
        {push.map((p) => (
          <Copy key={p.id}>
            {p.title}: {p.status}
            {p.error_detail ? ` — ${p.error_detail}` : ""}
          </Copy>
        ))}
        <Copy muted>
          PROVIDER_CONFIRMED is a gateway receipt, not confirmation that the
          user read the alert.
        </Copy>
      </Card>
      {auth.user.role === "admin" && (
        <Button
          secondary
          title="Open separate administrator website"
          onPress={() => a.run(() => Linking.openURL(`${API_URL}/admin`))}
        />
      )}
      <Button danger title="Sign out" onPress={() => a.run(auth.logout)} />
      <Copy muted>
        For safety, end active journeys and resolve incidents before signing
        out. A password reset revokes sessions on all devices.
      </Copy>
    </Screen>
  );
}
