import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  eventCreatedMs,
  eventDateSpan,
  isEventEnded,
  partitionEventsForList,
  type EventDay,
  type HourEvent,
} from "./hours.ts";

function day(partial: Partial<EventDay> & { id: string }): EventDay {
  return {
    name: partial.name || partial.id,
    calendarDate: partial.calendarDate ?? null,
    flyIn: false,
    flyOut: false,
    startedAt: partial.startedAt ?? null,
    endedAt: partial.endedAt ?? null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    source: "manual",
    ...partial,
  };
}

function event(partial: Partial<HourEvent> & { id: string; name: string }): HourEvent {
  return {
    workplaceName: "Workplace",
    days: partial.days ?? [day({ id: `${partial.id}_d1` })],
    ...partial,
  };
}

const NOW = new Date("2027-01-15T18:00:00.000Z");

describe("eventDateSpan", () => {
  it("prefers range dates and falls back to day calendar dates", () => {
    assert.deepEqual(
      eventDateSpan(
        event({
          id: "ev_a",
          name: "Ranged",
          rangeStart: "2027-02-01",
          rangeEnd: "2027-02-03",
          days: [day({ id: "d1", calendarDate: "2027-02-01" })],
        }),
      ),
      { start: "2027-02-01", end: "2027-02-03" },
    );
    assert.deepEqual(
      eventDateSpan(
        event({
          id: "ev_b",
          name: "Days only",
          days: [
            day({ id: "d1", calendarDate: "2027-03-02" }),
            day({ id: "d2", calendarDate: "2027-03-04" }),
          ],
        }),
      ),
      { start: "2027-03-02", end: "2027-03-04" },
    );
  });

  it("uses min/max selected dates for scattered pick-days events", () => {
    assert.deepEqual(
      eventDateSpan(
        event({
          id: "ev_pick",
          name: "January virtual",
          rangeStart: "2027-01-04",
          rangeEnd: "2027-01-15",
          days: [
            day({ id: "d4", calendarDate: "2027-01-04" }),
            day({ id: "d12", calendarDate: "2027-01-12" }),
            day({ id: "d15", calendarDate: "2027-01-15" }),
          ],
        }),
      ),
      { start: "2027-01-04", end: "2027-01-15" },
    );
  });
});

describe("isEventEnded", () => {
  it("keeps a live clock in upcoming even after the last date", () => {
    const live = event({
      id: "ev_live",
      name: "Live",
      workplaceTimeZone: "UTC",
      rangeStart: "2027-01-10",
      rangeEnd: "2027-01-12",
      days: [
        day({
          id: "d1",
          calendarDate: "2027-01-12",
          startedAt: "2027-01-12T09:00:00.000Z",
        }),
      ],
    });
    assert.equal(isEventEnded(live, NOW), false);
  });

  it("marks all-days-finished events as ended", () => {
    const done = event({
      id: "ev_done",
      name: "Done",
      workplaceTimeZone: "UTC",
      days: [
        day({
          id: "d1",
          startedAt: "2027-01-14T09:00:00.000Z",
          endedAt: "2027-01-14T17:00:00.000Z",
        }),
      ],
    });
    assert.equal(isEventEnded(done, NOW), true);
  });

  it("marks a past date range as ended even when days were never clocked", () => {
    const past = event({
      id: "ev_past",
      name: "Past",
      workplaceTimeZone: "UTC",
      rangeStart: "2027-01-01",
      rangeEnd: "2027-01-10",
      days: [day({ id: "d1", calendarDate: "2027-01-10" })],
    });
    assert.equal(isEventEnded(past, NOW), true);
  });

  it("keeps today and future ranges in upcoming", () => {
    const today = event({
      id: "ev_today",
      name: "Today",
      workplaceTimeZone: "UTC",
      rangeStart: "2027-01-15",
      rangeEnd: "2027-01-15",
      days: [day({ id: "d1", calendarDate: "2027-01-15" })],
    });
    const future = event({
      id: "ev_future",
      name: "Future",
      workplaceTimeZone: "UTC",
      rangeStart: "2027-01-20",
      rangeEnd: "2027-01-22",
      days: [day({ id: "d1", calendarDate: "2027-01-20" })],
    });
    const fresh = event({ id: "ev_new", name: "Just created" });
    assert.equal(isEventEnded(today, NOW), false);
    assert.equal(isEventEnded(future, NOW), false);
    assert.equal(isEventEnded(fresh, NOW), false);
  });
});

describe("partitionEventsForList", () => {
  it("puts newly created undated events first, then soonest upcoming, and splits ended", () => {
    const olderNew = event({
      id: "ev_oldnew",
      name: "Older new",
      metaAt: "2027-01-14T10:00:00.000Z",
    });
    const newest = event({
      id: "ev_newest",
      name: "Newest",
      metaAt: "2027-01-15T12:00:00.000Z",
    });
    const later = event({
      id: "ev_later",
      name: "Later",
      workplaceTimeZone: "UTC",
      rangeStart: "2027-02-01",
      rangeEnd: "2027-02-02",
      days: [day({ id: "d1", calendarDate: "2027-02-01" })],
      metaAt: "2027-01-01T00:00:00.000Z",
    });
    const soon = event({
      id: "ev_soon",
      name: "Soon",
      workplaceTimeZone: "UTC",
      rangeStart: "2027-01-16",
      rangeEnd: "2027-01-17",
      days: [day({ id: "d1", calendarDate: "2027-01-16" })],
      metaAt: "2027-01-02T00:00:00.000Z",
    });
    const endedRecent = event({
      id: "ev_ended_recent",
      name: "Ended recent",
      workplaceTimeZone: "UTC",
      rangeStart: "2027-01-08",
      rangeEnd: "2027-01-10",
      days: [
        day({
          id: "d1",
          calendarDate: "2027-01-10",
          startedAt: "2027-01-10T09:00:00.000Z",
          endedAt: "2027-01-10T18:00:00.000Z",
        }),
      ],
    });
    const endedOlder = event({
      id: "ev_ended_older",
      name: "Ended older",
      workplaceTimeZone: "UTC",
      rangeStart: "2026-12-01",
      rangeEnd: "2026-12-03",
      days: [
        day({
          id: "d1",
          calendarDate: "2026-12-03",
          startedAt: "2026-12-03T09:00:00.000Z",
          endedAt: "2026-12-03T18:00:00.000Z",
        }),
      ],
    });

    const { upcoming, ended } = partitionEventsForList(
      [later, endedOlder, soon, olderNew, endedRecent, newest],
      NOW,
    );
    assert.deepEqual(
      upcoming.map((e) => e.id),
      ["ev_newest", "ev_oldnew", "ev_soon", "ev_later"],
    );
    assert.deepEqual(
      ended.map((e) => e.id),
      ["ev_ended_recent", "ev_ended_older"],
    );
  });

  it("reads create time from metaAt", () => {
    const ev = event({
      id: "ev_abc",
      name: "Stamped",
      metaAt: "2027-01-15T01:02:03.000Z",
    });
    assert.equal(eventCreatedMs(ev), Date.parse("2027-01-15T01:02:03.000Z"));
  });
});
