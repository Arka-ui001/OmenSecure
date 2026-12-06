import type { Point } from "../types";
export function meters(a: Point, b: Point): number {
  const r = Math.PI / 180,
    dlat = (b.latitude - a.latitude) * r,
    dlon = (b.longitude - a.longitude) * r;
  const x =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(a.latitude * r) *
      Math.cos(b.latitude * r) *
      Math.sin(dlon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(Math.max(0, 1 - x)));
}
/** Nearest-segment approximation, not turn-by-turn navigation or traffic ETA. */
export function remainingRouteMeters(
  point: Point,
  coords: number[][],
): number | null {
  if (coords.length < 2) return null;
  const route = coords.map(([latitude, longitude]) => ({
    latitude,
    longitude,
  }));
  let nearest = Infinity,
    remaining = 0;
  const lengths = route.slice(1).map((p, i) => meters(route[i], p));
  let suffix = lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i],
      b = route[i + 1],
      scale = Math.cos((point.latitude * Math.PI) / 180);
    const ax = (a.longitude - point.longitude) * scale,
      ay = a.latitude - point.latitude;
    const bx = (b.longitude - point.longitude) * scale,
      by = b.latitude - point.latitude;
    const dx = bx - ax,
      dy = by - ay,
      den = dx * dx + dy * dy;
    const t = den ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / den)) : 0;
    const d = (ax + t * dx) ** 2 + (ay + t * dy) ** 2;
    if (d < nearest) {
      nearest = d;
      remaining = suffix - lengths[i] * t;
    }
    suffix -= lengths[i];
  }
  return Math.max(0, remaining);
}
