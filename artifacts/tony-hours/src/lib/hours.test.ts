import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatDuration,
  isNightHour,
  nextBandBoundary,
  splitHours,
} from "./hours.ts";

describe("isNightHour", () => {
  it("marks 10pm–5:59am as night", () => {
    assert.equal(isNightHour(new Date(2026, 2, 4, 22, 0, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 4, 23, 30, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 5, 0, 0, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 5, 5, 59, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 5, 6, 0, 0)), false);
    assert.equal(isNightHour(new Date(2026, 2, 4, 21, 59, 0)), false);
    assert.equal(isNightHour(new Date(2026, 2, 4, 12, 0, 0)), false);
  });
});

describe("splitHours", () => {
  it("counts a pure day shift as day only", () => {
    const start = new Date(2026, 2, 4, 9, 0, 0);
    const end = new Date(2026, 2, 4, 17, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 8 * 3_600_000);
    assert.equal(s.dayMs, 8 * 3_600_000);
    assert.equal(s.nightMs, 0);
  });

  it("counts a pure night shift as night only", () => {
    const start = new Date(2026, 2, 4, 22, 0, 0);
    const end = new Date(2026, 2, 5, 6, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 8 * 3_600_000);
    assert.equal(s.nightMs, 8 * 3_600_000);
    assert.equal(s.dayMs, 0);
  });

  it("splits a shift that crosses 10pm", () => {
    const start = new Date(2026, 2, 4, 20, 0, 0);
    const end = new Date(2026, 2, 5, 2, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 6 * 3_600_000);
    assert.equal(s.dayMs, 2 * 3_600_000); // 8–10pm
    assert.equal(s.nightMs, 4 * 3_600_000); // 10pm–2am
  });

  it("splits a shift that crosses 6am", () => {
    const start = new Date(2026, 2, 5, 4, 0, 0);
    const end = new Date(2026, 2, 5, 10, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 6 * 3_600_000);
    assert.equal(s.nightMs, 2 * 3_600_000); // 4–6am
    assert.equal(s.dayMs, 4 * 3_600_000); // 6–10am
  });
});

describe("nextBandBoundary", () => {
  it("jumps from afternoon to 10pm", () => {
    const from = new Date(2026, 2, 4, 15, 30, 0);
    const next = nextBandBoundary(from);
    assert.equal(next.getHours(), 22);
    assert.equal(next.getDate(), 4);
  });

  it("jumps from late night to 6am", () => {
    const from = new Date(2026, 2, 5, 1, 0, 0);
    const next = nextBandBoundary(from);
    assert.equal(next.getHours(), 6);
    assert.equal(next.getDate(), 5);
  });
});

describe("formatDuration", () => {
  it("formats hours, minutes, and short seconds", () => {
    assert.equal(formatDuration(90 * 60_000), "1h 30m");
    assert.equal(formatDuration(60 * 60_000), "1h");
    assert.equal(formatDuration(45 * 60_000), "45m");
    assert.equal(formatDuration(45_000), "45s");
    assert.equal(formatDuration(65_000), "1m 5s");
  });
});
