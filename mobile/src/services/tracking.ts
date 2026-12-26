import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { api, ApiError } from "./api";
import { secure, keys } from "./storage";
import { pendingFixes } from "./locationPolicy";
import type { Fix } from "../types";

export const LOCATION_TASK = "omen-secure-journey-location-v1";
export type TrackingSession = { id: string; kind: "journey" | "emergency" };
let serial: Promise<unknown> = Promise.resolve();
export async function trackingSession(): Promise<TrackingSession | null> {
  const value = await secure.get(keys.tracking);
  return value ? JSON.parse(value) : null;
}
export function asFix(location: Location.LocationObject): Fix | null {
  const { latitude, longitude, accuracy, speed, heading } = location.coords;
  if (accuracy === null || accuracy <= 0) return null;
  return {
    latitude,
    longitude,
    accuracy_m: accuracy,
    recorded_at: new Date(location.timestamp).toISOString(),
    speed_mps: speed !== null && speed >= 0 ? speed : null,
    heading_deg: heading !== null && heading >= 0 ? heading : null,
  };
}
async function timedPosition(
  accuracy: Location.Accuracy,
  ms: number,
): Promise<Location.LocationObject> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({ accuracy }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("GPS acquisition timed out.")),
          ms,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function currentFix(): Promise<Fix> {
  if (!(await Location.hasServicesEnabledAsync()))
    throw new Error("Location services are off. Enable device GPS.");
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted)
    throw new Error(
      "Precise location permission is needed. Enable it in device settings.",
    );
  let location: Location.LocationObject | null = null;
  try {
    location = await timedPosition(Location.Accuracy.High, 5000);
  } catch {
    try {
      location = await timedPosition(Location.Accuracy.Balanced, 7000);
    } catch {
      location = await Location.getLastKnownPositionAsync({
        maxAge: 60000,
        requiredAccuracy: 100,
      });
    }
  }
  if (!location)
    throw new Error(
      "GPS acquisition timed out. Move to an open area or use the emergency dialer directly.",
    );
  const fix = asFix(location);
  if (!fix || Date.now() - Date.parse(fix.recorded_at) > 60000)
    throw new Error(
      "A fresh accurate GPS reading is not available. Move to an open area and retry.",
    );
  return fix;
}
export async function requestMonitoringPermission(): Promise<void> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted)
    throw new Error(
      "Location permission denied. Journey monitoring has not started.",
    );
  if (!(await TaskManager.isAvailableAsync()))
    throw new Error(
      "Background tasks are unavailable. Use a native development/release build, not Expo Go.",
    );
  const background = await Location.requestBackgroundPermissionsAsync();
  if (!background.granted)
    throw new Error(
      "Allow background / Always location in settings to enable locked-screen journey monitoring.",
    );
}
export async function startTracking(session: TrackingSession) {
  const old = await trackingSession();
  if (old && (old.id !== session.id || old.kind !== session.kind))
    await stopTracking();
  await secure.set(keys.tracking, JSON.stringify(session));
  try {
    if (!(await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))) {
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.High,
        timeInterval: 5000,
        distanceInterval: 0,
        activityType: Location.ActivityType.Fitness,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: "SURAKSHA journey protection active",
          notificationBody:
            "Sharing journey GPS with your safety server. Open SURAKSHA to respond or stop.",
          notificationColor: "#1E4B8F",
          killServiceOnDestroy: false,
        },
      });
    }
  } catch (error) {
    // Failed OS registration is not an active local monitoring session.
    // The backend session remains active; never silently complete it here.
    await stopTracking(session).catch(() => {});
    await secure.set(
      keys.health,
      "Native tracking could not start. The backend session has NOT ended; resume or cancel explicitly.",
    );
    throw error;
  }

  await secure.set(
    keys.health,
    "Native tracking requested. Waiting for a GPS update.",
  );
}
export async function stopTracking(expected?: TrackingSession) {
  if (expected) {
    const current = await trackingSession();
    if (
      !current ||
      current.id !== expected.id ||
      current.kind !== expected.kind
    )
      return;
  }
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  await secure.remove(keys.tracking);
  await secure.remove(keys.queue);
  await secure.remove("omen.monitor.lastSent");
  await secure.set(keys.health, "Native tracking stopped on this device.");
}
async function ingest(locations: Location.LocationObject[]) {
  const session = await trackingSession();
  if (!session) return;
  const queued: Fix[] = JSON.parse((await secure.get(keys.queue)) || "[]");
  const lastSent = Number((await secure.get("omen.monitor.lastSent")) || 0);
  const interval =
    Math.max(5, Number((await secure.get("omen.monitor.interval")) || 5)) *
    1000;
  const incoming = locations
    .map(asFix)
    .filter((f): f is Fix => !!f)
    .filter((f) => Date.parse(f.recorded_at) - lastSent >= interval);
  const queue = pendingFixes([...queued, ...incoming]);
  await secure.set(keys.queue, JSON.stringify(queue));
  const path =
    session.kind === "journey"
      ? `/api/journeys/${session.id}/locations`
      : `/api/emergencies/${session.id}/locations`;
  for (const fix of [...queue]) {
    const current = await trackingSession();
    if (!current || current.id !== session.id || current.kind !== session.kind)
      return;
    try {
      const result = await api<{
        state: string;
        recommended_interval_seconds?: number;
      }>(path, { method: "POST", body: JSON.stringify(fix) });
      queue.shift();
      await secure.set(keys.queue, JSON.stringify(queue));
      await secure.set(
        keys.health,
        `GPS acknowledged by backend: ${fix.recorded_at}`,
      );
      await secure.set(
        "omen.monitor.lastSent",
        String(Date.parse(fix.recorded_at)),
      );
      if (["COMPLETED", "CANCELLED", "RESOLVED"].includes(result.state)) {
        await stopTracking(session);
        return;
      }
      // Android supports interval updates. Do not stop/restart the native service
      // for every fix: filter dispatch rate while retaining the actual timestamps.
      await secure.set(
        "omen.monitor.interval",
        String(result.recommended_interval_seconds || 5),
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        await stopTracking(session);
        await secure.set(
          keys.health,
          "Session expired. Sign in to restore monitoring; the server journey has NOT been completed.",
        );
        return;
      }
      if (error instanceof ApiError && [409, 422].includes(error.status)) {
        queue.shift();
        await secure.set(keys.queue, JSON.stringify(queue));
        if (error.status === 409) {
          const status =
            session.kind === "journey"
              ? await api<{ journey: { id: string; state: string } | null }>(
                  "/api/journeys/current",
                )
              : await api<{ state: string }>(`/api/emergencies/${session.id}`);
          const ended =
            "journey" in status
              ? !status.journey || status.journey.id !== session.id
              : status.state !== "ESCALATING";
          if (ended) {
            await stopTracking(session);
            return;
          }
        }
        continue;
      }
      if (error instanceof ApiError && [403, 404].includes(error.status)) {
        await stopTracking(session);
        return;
      }
      await secure.set(
        keys.health,
        "GPS upload interrupted. Only the last acknowledged location is available to contacts.",
      );
      return;
    }
  }
}
TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
  LOCATION_TASK,
  async ({ data, error }) => {
    if (error) {
      await secure.set(
        keys.health,
        "Native location task interrupted. Check permissions, location services and battery restrictions.",
      );
      return;
    }
    if (!data?.locations?.length) return;
    const work = serial.then(() => ingest(data.locations));
    serial = work.catch(() => undefined);
    await work;
  },
);
export async function monitoringStatus() {
  const [foreground, background, enabled, running] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
    Location.hasServicesEnabledAsync(),
    Location.hasStartedLocationUpdatesAsync(LOCATION_TASK),
  ]);
  return `${Platform.OS} • GPS ${enabled ? "on" : "off"} • foreground ${foreground.status} • background ${background.status} • native task ${running ? "registered (not a delivery guarantee)" : "not running"}\n${(await secure.get(keys.health)) || "No monitoring session on this device."}`;
}
