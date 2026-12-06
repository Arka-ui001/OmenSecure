import type { Fix } from "../types";
export function pendingFixes(fixes: Fix[], now = Date.now()): Fix[] {
  const seen = new Set<string>();
  return fixes
    .filter((f) => {
      const time = Date.parse(f.recorded_at);
      if (
        !Number.isFinite(time) ||
        now - time > 300000 ||
        time - now > 30000 ||
        !Number.isFinite(f.latitude) ||
        Math.abs(f.latitude) > 90 ||
        !Number.isFinite(f.longitude) ||
        Math.abs(f.longitude) > 180 ||
        !(f.accuracy_m > 0) ||
        !Number.isFinite(f.accuracy_m) ||
        seen.has(f.recorded_at)
      )
        return false;
      seen.add(f.recorded_at);
      return true;
    })
    .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
    .slice(-6);
}
export const isTerminal = (state: string) =>
  ["COMPLETED", "CANCELLED", "RESOLVED", "CONFIRMED_SAFE"].includes(state);
