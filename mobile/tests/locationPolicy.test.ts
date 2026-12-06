import { test } from "node:test";
import assert from "node:assert/strict";
import { pendingFixes, isTerminal } from "../src/services/locationPolicy";
import { remainingRouteMeters } from "../src/services/routeProgress";
import type { Fix } from "../src/types";
const now = Date.UTC(2026, 11, 6, 12);
const fix = (offset: number): Fix => ({
  latitude: 23.53,
  longitude: 87.29,
  accuracy_m: 10,
  recorded_at: new Date(now + offset).toISOString(),
});
test("GPS retry queue is bounded, sorted, deduplicated and retains original time", () => {
  const input = [
    ...Array.from({ length: 12 }, (_, i) => fix(-i * 5000)),
    fix(-5000),
  ];
  const output = pendingFixes(input, now);
  assert.equal(output.length, 6);
  assert.equal(output.at(-1)?.recorded_at, new Date(now).toISOString());
  assert.ok(
    Date.parse(output[0].recorded_at) < Date.parse(output[1].recorded_at),
  );
});
test("stale/future/invalid coordinates are dropped, never relabelled fresh", () => {
  assert.deepEqual(
    pendingFixes(
      [
        fix(-300001),
        fix(30001),
        { ...fix(0), latitude: Infinity },
        { ...fix(1), accuracy_m: 0 },
        { ...fix(2), longitude: 181 },
      ],
      now,
    ),
    [],
  );
});
test("valid zero-degree coordinates are accepted", () => {
  assert.equal(
    pendingFixes([{ ...fix(0), latitude: 0, longitude: 0 }], now).length,
    1,
  );
});
test("only explicit terminal states are terminal, not disconnect or escalation", () => {
  assert.ok(isTerminal("COMPLETED"));
  assert.ok(isTerminal("RESOLVED"));
  assert.ok(!isTerminal("CONNECTION_LOST"));
  assert.ok(!isTerminal("ESCALATING"));
});
test("remaining road estimate tracks progression without invented locations", () => {
  const path = [
    [0, 0],
    [0, 0.001],
    [0, 0.002],
  ];
  assert.ok(
    Math.abs(
      remainingRouteMeters({ latitude: 0, longitude: 0.001 }, path)! - 111.19,
    ) < 1,
  );
  assert.ok(
    remainingRouteMeters({ latitude: 0, longitude: 0.002 }, path)! < 0.01,
  );
  assert.equal(remainingRouteMeters({ latitude: 0, longitude: 0 }, []), null);
});
