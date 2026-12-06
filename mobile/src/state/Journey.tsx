import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from "react";
import { AppState } from "react-native";
import type { Journey, Fix, Point } from "../types";
import { api, post } from "../services/api";
import {
  currentFix,
  requestMonitoringPermission,
  startTracking,
  stopTracking,
  trackingSession,
} from "../services/tracking";
import { useAuth } from "./Auth";

type State = {
  journey: Journey | null;
  error: string;
  fix: Fix | null;
  trail: Point[];
  refresh: () => Promise<void>;
  confirmSafe: () => Promise<string>;
  finish: (cancel?: boolean) => Promise<void>;
  danger: () => Promise<string>;
  resume: () => Promise<void>;
};
const Context = createContext<State>(null!);
export function JourneyProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const currentUserId = useRef(user?.id);
  currentUserId.current = user?.id;
  const [journey, setJourney] = useState<Journey | null>(null),
    [error, setError] = useState(""),
    [fix, setFix] = useState<Fix | null>(null),
    [trail, setTrail] = useState<Point[]>([]);
  const refresh = useCallback(async () => {
    if (!user) {
      setJourney(null);
      return;
    }
    const data = await api<{ active: boolean; journey: Journey | null }>(
      "/api/journeys/current",
    );
    if (currentUserId.current !== user.id) return;
    setJourney(data.journey);
    if (data.journey) {
      const latest = await api<{ location: Fix | null }>(
        `/api/journeys/${data.journey.id}/location/latest`,
      );
      if (currentUserId.current !== user.id) return;
      setFix(latest.location);
    } else {
      const session = await trackingSession();
      if (session?.kind === "journey") await stopTracking();
      setFix(null);
      setTrail([]);
    }
    setError("");
  }, [user?.id]);
  useEffect(() => {
    if (!user) {
      setJourney(null);
      return;
    }
    let alive = true;
    const reconcile = () =>
      refresh().catch((e: Error) => {
        if (alive) setError(e.message);
      });
    reconcile();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") reconcile();
    }, 5000);
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") reconcile();
    });
    return () => {
      alive = false;
      clearInterval(timer);
      listener.remove();
    };
  }, [refresh]);
  useEffect(() => {
    if (!journey) return;
    api<{ locations: Fix[] }>(`/api/journeys/${journey.id}/locations?limit=500`)
      .then((data) => setTrail(data.locations))
      .catch(() => {});
  }, [journey?.id, journey?.last_location_at]);
  // Restoring a backend journey does not create or complete it, and never asks for
  // new permissions automatically. Resume is an explicit user action if the OS
  // has terminated the native service.
  async function resume() {
    if (!journey) return;
    await requestMonitoringPermission();
    await startTracking({ kind: "journey", id: journey.id });
    const fresh = await currentFix();
    await post(`/api/journeys/${journey.id}/locations`, fresh);
    await refresh();
    setError("");
  }
  async function confirmSafe() {
    if (!journey) throw new Error("No active journey.");
    const result = await post<{
      journey: Journey;
      reroute_error: string | null;
    }>(`/api/journeys/${journey.id}/confirm-safe`, {});
    setJourney(result.journey);
    // Confirmation cancels the deadline first. Refresh GPS and reroute again if
    // the latest device fix differs, keeping the unchanged original destination.
    try {
      const fresh = await currentFix();
      setFix(fresh);
      await post(`/api/journeys/${journey.id}/recalculate`, {
        current_lat: fresh.latitude,
        current_lon: fresh.longitude,
      });
      await refresh();
    } catch {
      return "Safety confirmed. Latest GPS/reroute refresh failed; check connectivity and route.";
    }
    return "Safety confirmed and route refreshed.";
  }
  async function danger() {
    if (!journey) throw new Error("No active journey. Use standalone SOS.");
    // Existing journey consent authorizes immediate escalation. Do not wait for
    // another GPS fix or a second confirmation screen before notifying backend.
    const result = await post<{ incident_id: string; journey: Journey }>(
      `/api/journeys/${journey.id}/report-danger`,
      {}, // Use the backend's timestamped last-known reading, not a relabelled cached fix.
    );
    setJourney(result.journey);
    return result.incident_id;
  }
  async function finish(cancel = false) {
    if (!journey) return;
    await post(`/api/journeys/${journey.id}/${cancel ? "cancel" : "complete"}`);
    await stopTracking();
    await refresh();
  }
  return (
    <Context.Provider
      value={{
        journey,
        error,
        fix,
        trail,
        refresh,
        confirmSafe,
        finish,
        danger,
        resume,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export const useJourney = () => useContext(Context);
