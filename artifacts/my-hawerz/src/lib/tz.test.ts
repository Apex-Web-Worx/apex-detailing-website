import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  effectiveTimeZone,
  fromZonedInputValue,
  toZonedInputValue,
  zonedWallTimeToUtc,
} from "./tz.ts";

describe("ensureEndAfterStart", () => {
  it("rolls 9am→3am same date to next morning", async () => {
    const { ensureEndAfterStart, zonedWallTimeToUtc } = await import("./tz.ts");
    const tz = "America/New_York";
    const start = zonedWallTimeToUtc(2026, 11, 4, 9, 0, 0, tz);
    const endSameMorning = zonedWallTimeToUtc(2026, 11, 4, 3, 0, 0, tz);
    const { end, rolledOvernight } = ensureEndAfterStart(
      start,
      endSameMorning,
      tz,
    );
    assert.equal(rolledOvernight, true);
    assert.ok(end.getTime() > start.getTime());
    // ~18 hours
    const hours = (end.getTime() - start.getTime()) / 3_600_000;
    assert.ok(hours > 17.5 && hours < 18.5);
  });
});

describe("zonedWallTimeToUtc", () => {
  it("maps Chicago winter 9am to 15:00Z (CST)", () => {
    const d = zonedWallTimeToUtc(2026, 11, 4, 9, 0, 0, "America/Chicago");
    assert.equal(d.toISOString(), "2026-12-04T15:00:00.000Z");
  });

  it("maps Chicago summer 9am to 14:00Z (CDT)", () => {
    const d = zonedWallTimeToUtc(2026, 6, 15, 9, 0, 0, "America/Chicago");
    assert.equal(d.toISOString(), "2026-07-15T14:00:00.000Z");
  });

  it("maps New York winter 9am to 14:00Z (EST)", () => {
    const d = zonedWallTimeToUtc(2026, 11, 4, 9, 0, 0, "America/New_York");
    assert.equal(d.toISOString(), "2026-12-04T14:00:00.000Z");
  });

  it("round-trips datetime-local values", () => {
    const tz = "America/New_York";
    const instant = zonedWallTimeToUtc(2026, 11, 4, 9, 30, 0, tz);
    const wall = toZonedInputValue(instant, tz);
    assert.equal(wall, "2026-12-04T09:30");
    const back = fromZonedInputValue(wall, tz);
    assert.equal(back?.getTime(), instant.getTime());
  });

  it("keeps Eastern and Central 9am one hour apart in winter", () => {
    const eastern = zonedWallTimeToUtc(2026, 11, 4, 9, 0, 0, "America/New_York");
    const central = zonedWallTimeToUtc(2026, 11, 4, 9, 0, 0, "America/Chicago");
    assert.equal((central.getTime() - eastern.getTime()) / 3_600_000, 1);
  });
});

describe("effectiveTimeZone", () => {
  it("falls back when workplace zone is empty", () => {
    assert.ok(effectiveTimeZone("").length > 0);
    assert.ok(effectiveTimeZone(null).length > 0);
    assert.equal(effectiveTimeZone("America/Denver"), "America/Denver");
  });
});
