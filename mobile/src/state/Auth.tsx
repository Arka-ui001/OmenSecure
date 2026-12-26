import React, { createContext, useContext, useEffect, useState } from "react";
import type { User } from "../types";
import { api, setSessionExpiredHandler } from "../services/api";
import { keys, secure } from "../services/storage";
import { stopTracking } from "../services/tracking";
import { unregisterPush } from "../services/notifications";

type Auth = {
  user: User | null;
  loading: boolean;
  message: string;
  authenticate: (mode: "login" | "register", body: unknown) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
};
const Context = createContext<Auth>(null!);
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [message, setMessage] = useState("");
  async function reload() {
    setUser(await api<User>("/api/auth/me"));
  }
  useEffect(() => {
    setSessionExpiredHandler(() => {
      setUser(null);
      setMessage("Your session expired. Sign in to restore an active journey.");
      stopTracking().catch(() => {});
    });
    secure
      .get(keys.token)
      .then((token) => (token ? reload() : undefined))
      .catch((e: Error) => setMessage(e.message))
      .finally(() => setLoading(false));
    return () => setSessionExpiredHandler(() => {});
  }, []);
  async function authenticate(mode: "login" | "register", body: unknown) {
    const result = await api<{ access_token: string; user: User }>(
      `/api/auth/${mode}`,
      { method: "POST", body: JSON.stringify(body) },
      false,
    );
    const previousUserId = await secure.get(keys.userId);
    if (previousUserId && previousUserId !== result.user.id) {
      await stopTracking().catch(() => {});
      await secure.remove(keys.emergency);
      await secure.remove(keys.queue);
      await secure.remove(keys.device);
    }
    await secure.set(keys.userId, result.user.id);
    await secure.set(keys.token, result.access_token);
    setUser(result.user);
    setMessage("");
  }
  async function logout() {
    const active = await api<{ active: boolean }>("/api/journeys/current");
    const incidents = await api<{ status: string }[]>("/api/account/incidents");
    if (active.active || incidents.some((i) => i.status === "ESCALATING"))
      throw new Error(
        "Complete/cancel your journey or resolve your emergency before signing out.",
      );
    await unregisterPush();
    await stopTracking();
    await secure.remove(keys.token);
    setUser(null);
  }
  return (
    <Context.Provider
      value={{ user, loading, message, authenticate, logout, reload }}
    >
      {children}
    </Context.Provider>
  );
}
export const useAuth = () => useContext(Context);
