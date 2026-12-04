import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDestinySeed } from "../../server/seedState.ts";

describe("buildDestinySeed", () => {
  it("creates date with Destiny with a running day", () => {
    const seed = buildDestinySeed(new Date("2026-12-04T20:00:00.000Z"));
    assert.equal(seed.events[0]?.name, "date with Destiny");
    assert.equal(seed.activeEventId, "ev_destiny");
    const day = (seed.events[0]?.days as Array<Record<string, unknown>>)[0];
    assert.ok(day?.startedAt);
    assert.equal(day?.endedAt, null);
    assert.equal(day?.calendarDate, "2026-12-04");
  });
});
