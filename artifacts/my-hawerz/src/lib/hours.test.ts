import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  autoStopDeadlineMs,
  DAY_BILLING_CHOICES,
  dayBillingChoice,
  dayBillingChoices,
  dayBillingPatch,
  dayBillingSlices,
  applyEventTypes,
  dayChoicesPatch,
  dayInvoicePayer,
  dayWorkType,
  eventBillingChoices,
  toggleBillingChoice,
  dueHourAlerts,
  formatDuration,
  isNightHour,
  isWeekend,
  liveClockTarget,
  nextSplitBoundary,
  ONSITE_T_DAY_LABEL,
  ONSITE_X_DAY_LABEL,
  splitHours,
  VIRTUAL_DAY_LABEL,
  type EventDay,
  type HourEvent,
} from "./hours.ts";
import { formatHourAlerts, parseHourAlerts } from "./notify.ts";

describe("makeDaysFromRange", () => {
  it("builds one day per date inclusive", async () => {
    const { makeDaysFromRange } = await import("./hours.ts");
    const days = makeDaysFromRange("2026-12-04", "2026-12-14", []);
    assert.equal(days.length, 11);
    assert.equal(days[0]?.calendarDate, "2026-12-04");
    assert.equal(days[10]?.calendarDate, "2026-12-14");
  });

  it("keeps logged hours from an undated day onto the first date", async () => {
    const { makeDaysFromRange } = await import("./hours.ts");
    const existing = [
      {
        id: "day_keep",
        name: "Day 1",
        calendarDate: null,
        flyIn: false,
        flyOut: false,
        startedAt: "2026-12-04T14:00:00.000Z",
        endedAt: "2026-12-05T01:00:00.000Z",
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: "manual" as const,
        calendarSyncedAt: null,
        alertedHours: [],
        alertNonce: null,
      },
    ];
    const days = makeDaysFromRange("2026-12-04", "2026-12-06", existing);
    assert.equal(days.length, 3);
    assert.equal(days[0]?.id, "day_keep");
    assert.equal(days[0]?.calendarDate, "2026-12-04");
    assert.equal(days[0]?.startedAt, "2026-12-04T14:00:00.000Z");
  });
});

describe("makeDaysFromDates", () => {
  it("keeps only picked dates and does not fill gaps", async () => {
    const { makeDaysFromDates } = await import("./hours.ts");
    const days = makeDaysFromDates(
      ["2027-01-15", "2027-01-04", "2027-01-12", "2027-01-04"],
      [],
    );
    assert.deepEqual(
      days.map((d) => d.calendarDate),
      ["2027-01-04", "2027-01-12", "2027-01-15"],
    );
    assert.equal(days.length, 3);
    assert.equal(
      days.some((d) => d.calendarDate === "2027-01-05"),
      false,
    );
  });

  it("keeps logged hours on a picked date that already existed", async () => {
    const { makeDaysFromDates } = await import("./hours.ts");
    const existing = [
      {
        id: "day_jan4",
        name: "Day 1",
        calendarDate: "2027-01-04",
        startedAt: "2027-01-04T14:00:00.000Z",
        endedAt: "2027-01-04T20:00:00.000Z",
        source: "manual" as const,
      },
    ];
    const days = makeDaysFromDates(["2027-01-04", "2027-01-12"], existing);
    assert.equal(days.length, 2);
    assert.equal(days[0]?.id, "day_jan4");
    assert.equal(days[0]?.startedAt, "2027-01-04T14:00:00.000Z");
    assert.equal(days[1]?.calendarDate, "2027-01-12");
  });
});

describe("isNightHour", () => {
  it("marks 10pm–5:59am as night", () => {
    assert.equal(isNightHour(new Date(2026, 2, 4, 22, 0, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 4, 23, 30, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 5, 0, 0, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 5, 5, 59, 0)), true);
    assert.equal(isNightHour(new Date(2026, 2, 5, 6, 0, 0)), false);
    assert.equal(isNightHour(new Date(2026, 2, 4, 21, 59, 0)), false);
  });
});

describe("isWeekend", () => {
  it("marks Saturday and Sunday", () => {
    // 2026-03-06 is Friday, 07 Saturday, 08 Sunday
    assert.equal(isWeekend(new Date(2026, 2, 6, 12, 0, 0)), false);
    assert.equal(isWeekend(new Date(2026, 2, 7, 12, 0, 0)), true);
    assert.equal(isWeekend(new Date(2026, 2, 8, 12, 0, 0)), true);
  });
});

describe("splitHours — 9am to 1am example", () => {
  it("counts all hours and marks 10pm–1am as night", () => {
    // Friday Mar 6 2026 9:00 AM → Saturday Mar 7 2026 1:00 AM
    const start = new Date(2026, 2, 6, 9, 0, 0);
    const end = new Date(2026, 2, 7, 1, 0, 0);
    const s = splitHours(start, end);

    assert.equal(s.totalMs, 16 * 3_600_000);
    assert.equal(s.dayMs, 13 * 3_600_000); // 9am–10pm
    assert.equal(s.nightMs, 3 * 3_600_000); // 10pm–1am
    assert.equal(s.weekdayMs, 15 * 3_600_000); // Fri 9am–Sat midnight
    assert.equal(s.weekendMs, 1 * 3_600_000); // Sat 12am–1am
    assert.equal(s.weekendNightMs, 1 * 3_600_000);
    assert.equal(s.weekdayNightMs, 2 * 3_600_000); // Fri 10pm–midnight
    assert.equal(s.weekdayDayMs, 13 * 3_600_000);
    assert.equal(s.regularMs, 8 * 3_600_000);
    assert.equal(s.overtimeMs, 8 * 3_600_000); // past 8h
  });
});

describe("overtime (info after 8h)", () => {
  it("is zero at exactly 8 hours", () => {
    const start = new Date(2026, 2, 4, 9, 0, 0);
    const end = new Date(2026, 2, 4, 17, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.overtimeMs, 0);
    assert.equal(s.regularMs, 8 * 3_600_000);
  });

  it("counts time past 8 hours as overtime", () => {
    const start = new Date(2026, 2, 4, 9, 0, 0);
    const end = new Date(2026, 2, 4, 19, 30, 0); // 10.5h
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 10.5 * 3_600_000);
    assert.equal(s.overtimeMs, 2.5 * 3_600_000);
    assert.equal(s.regularMs, 8 * 3_600_000);
  });
});

describe("splitHours", () => {
  it("counts a pure day shift as day only", () => {
    const start = new Date(2026, 2, 4, 9, 0, 0); // Wed
    const end = new Date(2026, 2, 4, 17, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 8 * 3_600_000);
    assert.equal(s.dayMs, 8 * 3_600_000);
    assert.equal(s.nightMs, 0);
    assert.equal(s.weekendMs, 0);
  });

  it("counts a pure night shift as night only", () => {
    const start = new Date(2026, 2, 4, 22, 0, 0);
    const end = new Date(2026, 2, 5, 6, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 8 * 3_600_000);
    assert.equal(s.nightMs, 8 * 3_600_000);
    assert.equal(s.dayMs, 0);
  });

  it("flags a Saturday shift as weekend", () => {
    const start = new Date(2026, 2, 7, 10, 0, 0); // Sat
    const end = new Date(2026, 2, 7, 14, 0, 0);
    const s = splitHours(start, end);
    assert.equal(s.totalMs, 4 * 3_600_000);
    assert.equal(s.weekendMs, 4 * 3_600_000);
    assert.equal(s.weekendDayMs, 4 * 3_600_000);
    assert.equal(s.weekdayMs, 0);
  });
});

describe("nextSplitBoundary", () => {
  it("jumps from afternoon to 10pm", () => {
    const from = new Date(2026, 2, 4, 15, 30, 0);
    const next = nextSplitBoundary(from);
    assert.equal(next.getHours(), 22);
  });

  it("jumps from late night to 6am", () => {
    const from = new Date(2026, 2, 5, 1, 0, 0);
    const next = nextSplitBoundary(from);
    assert.equal(next.getHours(), 6);
  });

  it("jumps across midnight for weekend boundary", () => {
    const from = new Date(2026, 2, 6, 23, 0, 0); // Fri 11pm
    const next = nextSplitBoundary(from);
    assert.equal(next.getHours(), 0);
    assert.equal(next.getDate(), 7);
  });
});

describe("formatEventClientReport", () => {
  it("includes regular, OT, night, weekend, and travel", async () => {
    const { formatEventClientReport } = await import("./hours.ts");
    const event = {
      id: "ev_1",
      name: "Date With Destiny",
      workplaceName: "West Palm Beach",
      workplaceAddress: "West Palm Beach, FL",
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: "America/New_York",
      workplaceRadiusMeters: null,
      rangeStart: "2026-12-04",
      rangeEnd: "2026-12-05",
      activeDayId: null,
      placeholderSyncedAt: null,
      days: [
        {
          id: "d1",
          name: "Day 1 · Dec 4",
          calendarDate: "2026-12-04",
          flyIn: true,
          flyOut: false,
          // Fri 9am–7pm EST = 14:00–24:00Z → 10h, OT 2h, all weekday day
          startedAt: "2026-12-04T14:00:00.000Z",
          endedAt: "2026-12-05T00:00:00.000Z",
          scheduledStartAt: null,
          scheduledEndAt: null,
          source: "manual" as const,
          alertedHours: [],
          alertNonce: null,
        },
        {
          id: "d2",
          name: "Day 2 · Dec 5",
          calendarDate: "2026-12-05",
          flyIn: false,
          flyOut: true,
          // Sat 10am–2pm EST
          startedAt: "2026-12-05T15:00:00.000Z",
          endedAt: "2026-12-05T19:00:00.000Z",
          scheduledStartAt: null,
          scheduledEndAt: null,
          source: "manual" as const,
          alertedHours: [],
          alertNonce: null,
        },
      ],
    };
    const text = formatEventClientReport(event as any, {
      timeZone: "America/New_York",
    });
    assert.match(text, /Date With Destiny/);
    assert.match(text, /Regular \(first 8h per day/);
    assert.match(text, /Overtime/);
    assert.match(text, /Night hours/);
    assert.match(text, /Weekend hours/);
    assert.match(text, /Fly in:.*Day 1/);
    assert.match(text, /Fly out:.*Day 2/);
    assert.match(text, /Please turn this into a clear client-facing/);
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

describe("autoStopDeadlineMs", () => {
  const event: HourEvent = {
    id: "e1",
    name: "Test",
    workplaceName: "Place",
    workplaceTimeZone: "America/New_York",
    days: [],
  };

  it("picks max hours when that is earliest", () => {
    const day: EventDay = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2026-12-04",
      flyIn: false,
      flyOut: false,
      startedAt: "2026-12-04T14:00:00.000Z", // 9am EST
      endedAt: null,
      scheduledStartAt: null,
      scheduledEndAt: null,
      source: "manual",
    };
    const due = autoStopDeadlineMs(day, event, {
      maxHours: 4,
      endOfDay: true,
    });
    assert.ok(due);
    assert.equal(due!.reason, "max");
    assert.equal(due!.at, Date.parse("2026-12-04T18:00:00.000Z"));
  });

  it("prefers armed scheduled end when earlier than max", () => {
    const day: EventDay = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2026-12-04",
      flyIn: false,
      flyOut: false,
      startedAt: "2026-12-04T14:00:00.000Z",
      endedAt: null,
      scheduledStartAt: null,
      scheduledEndAt: "2026-12-04T16:00:00.000Z",
      source: "picked",
    };
    const due = autoStopDeadlineMs(day, event, {
      maxHours: 12,
      endOfDay: false,
    });
    assert.ok(due);
    assert.equal(due!.reason, "scheduled");
    assert.equal(due!.at, Date.parse("2026-12-04T16:00:00.000Z"));
  });

  it("ignores scheduled/max/endOfDay when holdOpen (Resume past auto-finish)", () => {
    const day: EventDay = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2026-12-04",
      flyIn: false,
      flyOut: false,
      startedAt: "2026-12-04T14:00:00.000Z",
      endedAt: null,
      scheduledStartAt: null,
      scheduledEndAt: "2026-12-04T16:00:00.000Z",
      source: "manual",
      holdOpen: true,
    };
    const due = autoStopDeadlineMs(day, event, {
      maxHours: 4,
      endOfDay: true,
    });
    assert.equal(due, null);
  });
});

describe("dueHourAlerts", () => {
  it("returns crossed thresholds that were not yet alerted", () => {
    const day: EventDay = {
      id: "d1",
      name: "Day 1",
      startedAt: "2026-12-04T10:00:00.000Z",
      endedAt: null,
      source: "manual",
      alertedHours: [8],
    };
    const now = Date.parse("2026-12-04T20:30:00.000Z"); // 10.5h
    assert.deepEqual(dueHourAlerts(day, [8, 10, 14], now), [10]);
  });

  it("fires 1 minute before the hour mark", () => {
    const day: EventDay = {
      id: "d1",
      name: "Day 1",
      startedAt: "2026-12-04T10:00:00.000Z",
      endedAt: null,
      source: "manual",
      alertedHours: [],
    };
    // 9h59m after start → due for 10h early warning
    const early = Date.parse("2026-12-04T19:59:00.000Z");
    assert.deepEqual(dueHourAlerts(day, [10, 14], early), [10]);
    // 9h58m → still too early
    const tooSoon = Date.parse("2026-12-04T19:58:00.000Z");
    assert.deepEqual(dueHourAlerts(day, [10, 14], tooSoon), []);
  });

  it("returns nothing when the day is finished", () => {
    const day: EventDay = {
      id: "d1",
      name: "Day 1",
      startedAt: "2026-12-04T10:00:00.000Z",
      endedAt: "2026-12-04T22:00:00.000Z",
      source: "manual",
    };
    assert.deepEqual(
      dueHourAlerts(day, [10], Date.parse("2026-12-04T22:00:00.000Z")),
      [],
    );
  });
});

describe("liveClockTarget", () => {
  const ready = (id: string, name: string): EventDay => ({
    id,
    name,
    startedAt: null,
    endedAt: null,
    source: "manual",
  });
  const running = (id: string, name: string): EventDay => ({
    id,
    name,
    startedAt: "2026-12-04T10:00:00.000Z",
    endedAt: null,
    source: "manual",
  });

  it("returns only the active live day, not every calendar day", () => {
    const event: HourEvent = {
      id: "e1",
      name: "Show",
      workplaceName: "Place",
      days: [
        ready("d1", "Day 1"),
        running("d2", "Day 2"),
        ready("d3", "Day 3"),
      ],
    };
    const hit = liveClockTarget([event], "e1", "d2");
    assert.ok(hit);
    assert.equal(hit!.day.id, "d2");
    assert.equal(hit!.day.name, "Day 2");
  });

  it("returns null when the active day is not running", () => {
    const event: HourEvent = {
      id: "e1",
      name: "Show",
      workplaceName: "Place",
      days: [ready("d1", "Day 1"), ready("d2", "Day 2")],
    };
    assert.equal(liveClockTarget([event], "e1", "d1"), null);
  });

  it("does not pick every running day when several are live", () => {
    const event: HourEvent = {
      id: "e1",
      name: "Show",
      workplaceName: "Place",
      days: [running("d1", "Day 1"), running("d2", "Day 2")],
    };
    assert.equal(liveClockTarget([event], null, null), null);
  });
});

describe("parseHourAlerts", () => {
  it("parses and sorts unique positive hours", () => {
    assert.deepEqual(parseHourAlerts("14, 10, 10, 8"), [8, 10, 14]);
    assert.equal(formatHourAlerts([8, 10]), "8, 10");
  });
});

describe("readTelegramActionFromHash / search", () => {
  it("parses keep/stop deep links with nonce", async () => {
    const {
      readTelegramActionFromHash,
      readTelegramActionFromSearch,
      readTelegramActionFromLocation,
    } = await import("./notify.ts");
    assert.deepEqual(
      readTelegramActionFromHash(
        "#/telegram/stop?e=ev1&d=day1&h=10&n=abc123",
      ),
      {
        action: "stop",
        eventId: "ev1",
        dayId: "day1",
        hours: 10,
        nonce: "abc123",
      },
    );
    assert.deepEqual(
      readTelegramActionFromHash(
        "#/telegram/keep?e=ev1&d=day1&h=14&n=xyz",
      ),
      {
        action: "keep",
        eventId: "ev1",
        dayId: "day1",
        hours: 14,
        nonce: "xyz",
      },
    );
    assert.equal(
      readTelegramActionFromHash("#/telegram/stop?e=ev1&d=day1&h=10"),
      null,
    );
    assert.deepEqual(
      readTelegramActionFromSearch("?tg=keep&e=ev1&d=day1&h=10&n=abc123"),
      {
        action: "keep",
        eventId: "ev1",
        dayId: "day1",
        hours: 10,
        nonce: "abc123",
      },
    );
    assert.deepEqual(
      readTelegramActionFromLocation(
        "?tg=stop&e=ev1&d=day1&h=14&n=zz",
        "#/telegram/keep?e=other&d=other&h=10&n=xx",
      ),
      {
        action: "stop",
        eventId: "ev1",
        dayId: "day1",
        hours: 14,
        nonce: "zz",
      },
    );
  });
});


describe("mergeAppStates ordering", () => {
  it("keeps local-created events first after cloud merge", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const { makeDays } = await import("./hours");

    const mk = (id: string, name: string) => ({
      id,
      name,
      workplaceName: "Workplace",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: makeDays(1),
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
    });

    const local = {
      settings: {
        workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
        geoTrackingEnabled: true,
        autoAddToCalendar: true,
        autoDownloadIcs: false,
        autoStopMaxHours: 12,
        autoStopAtEndOfDay: true,
        hourAlertThresholds: [10, 14],
        browserNotifications: true,
        telegramAlertsEnabled: true,
        telegramBotToken: "",
        telegramChatId: "",
        cloudSyncKey: "",
      },
      events: [mk("ev_new", "New Event"), mk("ev_old", "Old Event")],
      activeEventId: "ev_new",
      activeDayId: null,
    };

    const cloud = {
      ...local,
      events: Array.from({ length: 100 }, (_, i) => mk(`ev_cloud_${i}`, `Cloud ${i}`)),
      activeEventId: null,
    };

    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.id, "ev_new");
    assert(merged.events.some((e) => e.id === "ev_cloud_99"));
  });
});


describe("mergeAppStates freshness", () => {
  it("prefers newer cloud event fields over stale local snapshot", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const { makeDays } = await import("./hours");

    const base = {
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
    };

    const local = {
      settings: {
        workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
        geoTrackingEnabled: true,
        autoAddToCalendar: true,
        autoDownloadIcs: false,
        autoStopMaxHours: 12,
        autoStopAtEndOfDay: true,
        hourAlertThresholds: [10, 14],
        browserNotifications: true,
        telegramAlertsEnabled: true,
        telegramBotToken: "",
        telegramChatId: "",
        cloudSyncKey: "",
      },
      events: [{
        id: "ev_1",
        name: "Old Name",
        workplaceName: "Old City",
        days: makeDays(1),
        ...base,
      }],
      activeEventId: "ev_1",
      activeDayId: null,
    };

    const cloud = {
      ...local,
      events: [{
        id: "ev_1",
        name: "New Name",
        workplaceName: "New City",
        days: makeDays(1),
        ...base,
      }],
    };

    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.name, "New Name");
    assert.equal(merged.events[0]?.workplaceName, "New City");
  });
});


describe("mergeAppStates day accordion", () => {
  it("does not let UI open/close fight — synced activeDayId follows running only", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const baseDay = {
      name: "Day 1",
      calendarDate: "2026-12-05",
      flyIn: false,
      flyOut: false,
      scheduledStartAt: null,
      scheduledEndAt: null,
      source: "manual" as const,
      calendarSyncedAt: null,
      alertedHours: [] as number[],
      alertNonce: null,
    };
    const local = {
      settings: {
        workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      },
      events: [
        {
          id: "ev_a",
          name: "Destiny",
          workplaceName: "Destiny",
          workplaceAddress: null,
          workplaceLat: null,
          workplaceLng: null,
          workplaceTimeZone: "America/New_York",
          workplaceRadiusMeters: null,
          rangeStart: "2026-12-05",
          rangeEnd: "2026-12-05",
          activeDayId: null, // collapsed on phone
          placeholderSyncedAt: null,
          invoiceExpenses: [],
          days: [
            {
              ...baseDay,
              id: "d1",
              startedAt: null,
              endedAt: null,
            },
          ],
        },
      ],
      activeEventId: "ev_a",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      ...local,
      events: [
        {
          ...local.events[0]!,
          activeDayId: "d1", // still open on desktop
        },
      ],
      activeDayId: "d1",
    };
    const merged = mergeAppStates(local as any, cloud as any);
    // No running day → synced accordion pointer stays null (no reopen fight).
    assert.equal(merged.events[0]?.activeDayId, null);
  });
});

describe("mergeAppStates telegram chat id", () => {
  it("prefers cloud telegramChatId so both devices converge", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const { makeDays } = await import("./hours");

    const mk = (id: string) => ({
      id,
      name: id,
      workplaceName: "Workplace",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: makeDays(1),
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
    });

    const baseSettings = {
      workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    };

    const local = {
      settings: { ...baseSettings, telegramChatId: "111" },
      events: [mk("ev1")],
      activeEventId: "ev1",
      activeDayId: null,
    };

    const cloud = {
      settings: { ...baseSettings, telegramChatId: "222" },
      events: [mk("ev1")],
      activeEventId: "ev1",
      activeDayId: null,
    };

    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.settings.telegramChatId, "222");
  });

  it("newer settingsAt without chat id keeps the other side's chat id", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const baseSettings = {
      workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
      invoiceDayRate: 650,
    };
    const local = {
      settings: {
        ...baseSettings,
        telegramChatId: "555111",
        settingsAt: "2026-12-08T10:00:00.000Z",
      },
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: {
        ...baseSettings,
        invoiceDayRate: 900,
        telegramChatId: "",
        settingsAt: "2026-12-08T18:00:00.000Z",
      },
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.settings.invoiceDayRate, 900);
    assert.equal(merged.settings.telegramChatId, "555111");
  });

  it("newer settingsAt without a spreadsheet URL keeps the other side's link", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const example =
      "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit#gid=1353351758";
    const baseSettings = {
      workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
      invoiceDayRate: 650,
    };
    const local = {
      settings: {
        ...baseSettings,
        invoiceClients: [
          {
            id: "cli_acolad",
            label: "Acolad",
            billTo: "Acolad",
            sheetsUrl: example,
          },
        ],
        settingsAt: "2026-12-08T10:00:00.000Z",
      },
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: {
        ...baseSettings,
        invoiceDayRate: 900,
        invoiceClients: [
          { id: "cli_acolad", label: "Acolad", billTo: "Acolad" },
        ],
        settingsAt: "2026-12-08T18:00:00.000Z",
      },
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.settings.invoiceDayRate, 900);
    assert.equal(
      merged.settings.invoiceClients.find((c) => c.id === "cli_acolad")
        ?.sheetsUrl,
      example,
    );
  });
});

describe("server mergeSettingsByAt telegram chat id", () => {
  it("does not wipe vault chat id when newer settings omit it", async () => {
    const { mergeSettingsByAt } = await import("../../api/settingsMerge");
    const cur = {
      invoiceDayRate: 650,
      telegramChatId: "555111",
      settingsAt: "2026-12-08T10:00:00.000Z",
    };
    const incoming = {
      invoiceDayRate: 900,
      telegramChatId: "",
      settingsAt: "2026-12-08T18:00:00.000Z",
    };
    const merged = mergeSettingsByAt(cur, incoming);
    assert.equal(merged.invoiceDayRate, 900);
    assert.equal(merged.telegramChatId, "555111");
  });

  it("does not wipe Sheets webhook when newer settings blank it", async () => {
    const { mergeSettingsByAt } = await import("../../api/settingsMerge");
    const cur = {
      invoiceDayRate: 650,
      invoiceSheetsWebhook:
        "https://script.google.com/macros/s/abc123/exec",
      settingsAt: "2026-12-08T10:00:00.000Z",
    };
    const incoming = {
      invoiceDayRate: 900,
      invoiceSheetsWebhook: "",
      settingsAt: "2026-12-08T18:00:00.000Z",
    };
    const merged = mergeSettingsByAt(cur, incoming);
    assert.equal(merged.invoiceDayRate, 900);
    assert.equal(
      merged.invoiceSheetsWebhook,
      "https://script.google.com/macros/s/abc123/exec",
    );
  });

  it("does not wipe a per-client Sheets webhook when newer settings blank it", async () => {
    const { mergeSettingsByAt } = await import("../../api/settingsMerge");
    const cur = {
      invoiceClients: [
        {
          id: "cli_acolad",
          label: "Acolad",
          billTo: "Acolad",
          sheetsWebhook: "https://script.google.com/macros/s/acolad/exec",
        },
      ],
      settingsAt: "2026-12-08T10:00:00.000Z",
    };
    const incoming = {
      invoiceDayRate: 900,
      invoiceClients: [
        { id: "cli_acolad", label: "Acolad", billTo: "Acolad" },
      ],
      settingsAt: "2026-12-08T18:00:00.000Z",
    };
    const merged = mergeSettingsByAt(cur, incoming);
    assert.equal(merged.invoiceDayRate, 900);
    const clients = merged.invoiceClients as Array<{
      id: string;
      sheetsWebhook?: string;
    }>;
    assert.equal(
      clients.find((c) => c.id === "cli_acolad")?.sheetsWebhook,
      "https://script.google.com/macros/s/acolad/exec",
    );
  });

  it("does not wipe a per-client spreadsheet URL when newer settings blank it", async () => {
    const { mergeSettingsByAt } = await import("../../api/settingsMerge");
    const example =
      "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit#gid=1353351758";
    const cur = {
      invoiceClients: [
        {
          id: "cli_acolad",
          label: "Acolad",
          billTo: "Acolad",
          sheetsUrl: example,
        },
      ],
      settingsAt: "2026-12-08T10:00:00.000Z",
    };
    const incoming = {
      invoiceDayRate: 900,
      invoiceClients: [
        { id: "cli_acolad", label: "Acolad", billTo: "Acolad" },
      ],
      settingsAt: "2026-12-08T18:00:00.000Z",
    };
    const merged = mergeSettingsByAt(cur, incoming);
    assert.equal(merged.invoiceDayRate, 900);
    const clients = merged.invoiceClients as Array<{
      id: string;
      sheetsUrl?: string;
    }>;
    assert.equal(
      clients.find((c) => c.id === "cli_acolad")?.sheetsUrl,
      example,
    );
  });
});


describe("merge prefers live clock over geo false-stop", () => {
  const baseSettings = {
    workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
    geoTrackingEnabled: true,
    autoAddToCalendar: true,
    autoDownloadIcs: false,
    autoStopMaxHours: 12,
    autoStopAtEndOfDay: true,
    hourAlertThresholds: [10, 14],
    browserNotifications: true,
    telegramAlertsEnabled: true,
    telegramBotToken: "",
    telegramChatId: "",
    cloudSyncKey: "",
  };

  const run = {
    id: "day_1",
    name: "Day 1",
    calendarDate: "2026-12-04",
    flyIn: false,
    flyOut: false,
    startedAt: "2026-12-04T14:00:00.000Z",
    endedAt: null as string | null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    source: "manual" as const,
    alertedHours: [] as number[],
    alertNonce: null,
  };

  const mkEvent = (day: typeof run) => ({
    id: "ev_1",
    name: "Destiny",
    workplaceName: "Workplace",
    workplaceAddress: null,
    workplaceLat: null,
    workplaceLng: null,
    workplaceTimeZone: null,
    workplaceRadiusMeters: null,
    days: [day],
    rangeStart: null,
    rangeEnd: null,
    activeDayId: day.id,
    placeholderSyncedAt: null,
  });

  it("keeps running when cloud finished via geo with same start", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const stopped = {
      ...run,
      endedAt: "2026-12-04T20:00:00.000Z",
      source: "geo" as const,
    };

    const local = {
      settings: baseSettings,
      events: [mkEvent(run)],
      activeEventId: "ev_1",
      activeDayId: "day_1",
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(stopped)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };

    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, null);
    assert.equal(merged.events[0]?.days[0]?.source, "manual");
    assert.equal(merged.activeDayId, "day_1");
  });

  it("keeps running across republish-style non-manual stops", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const stopped = {
      ...run,
      endedAt: "2026-12-04T20:00:00.000Z",
      source: "geo" as const,
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(run)],
      activeEventId: "ev_1",
      activeDayId: "day_1",
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(stopped)],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, null);
    assert.equal(merged.activeEventId, "ev_1");
    assert.equal(merged.activeDayId, "day_1");
  });

  it("accepts intentional clock-out from the other device", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const stopped = {
      ...run,
      endedAt: "2026-12-04T20:00:00.000Z",
      source: "manual" as const,
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(run)],
      activeEventId: "ev_1",
      activeDayId: "day_1",
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(stopped)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, "2026-12-04T20:00:00.000Z");
  });

  it("keeps running when cloud finished via auto safety net", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const stopped = {
      ...run,
      endedAt: "2026-12-04T20:00:00.000Z",
      source: "auto" as const,
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(run)],
      activeEventId: "ev_1",
      activeDayId: "day_1",
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(stopped)],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, null);
    assert.equal(merged.activeDayId, "day_1");
  });

  it("keeps a new live clock over a stale finished day with different start", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const finished = {
      ...run,
      startedAt: "2026-12-04T12:00:00.000Z",
      endedAt: "2026-12-04T20:00:00.000Z",
      source: "manual" as const,
    };
    const live = {
      ...run,
      startedAt: "2026-12-05T14:00:00.000Z",
      endedAt: null,
      source: "manual" as const,
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(finished)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(live)],
      activeEventId: "ev_1",
      activeDayId: "day_1",
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, null);
    assert.equal(merged.events[0]?.days[0]?.startedAt, "2026-12-05T14:00:00.000Z");
    assert.equal(merged.activeDayId, "day_1");
  });

  it("keeps a cleared day over a stale finished vault copy", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const finished = {
      ...run,
      endedAt: "2026-12-04T20:00:00.000Z",
      source: "manual" as const,
    };
    const cleared = {
      ...run,
      startedAt: null,
      endedAt: null,
      source: "manual" as const,
      resetAt: "2026-12-04T21:00:00.000Z",
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(cleared)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(finished)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.startedAt, null);
    assert.equal(merged.events[0]?.days[0]?.endedAt, null);
    assert.equal(merged.events[0]?.days[0]?.resetAt, "2026-12-04T21:00:00.000Z");
  });

  it("keeps running when phone has stale picked finish and cloud is live", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const stalePhone = {
      ...run,
      endedAt: "2026-12-04T20:00:00.000Z",
      source: "picked" as const,
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(stalePhone)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(run)],
      activeEventId: "ev_1",
      activeDayId: "day_1",
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, null);
    assert.equal(merged.activeDayId, "day_1");
  });

  it("does not revive a calendar-synced finish when the other device is still running", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const syncedStop = {
      ...run,
      endedAt: "2026-12-05T06:30:00.000Z",
      source: "picked" as const,
      calendarSyncedAt: "2026-12-05T06:31:00.000Z",
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(run)],
      activeEventId: "ev_1",
      activeDayId: "day_1",
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(syncedStop)],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, "2026-12-05T06:30:00.000Z");
    assert.equal(
      merged.events[0]?.days[0]?.calendarSyncedAt,
      "2026-12-05T06:31:00.000Z",
    );
  });

  it("keeps the earlier clock-out when same start finished twice with same sync stamp", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const first = {
      ...run,
      endedAt: "2026-12-05T06:30:00.000Z",
      source: "manual" as const,
      calendarSyncedAt: "2026-12-05T06:31:00.000Z",
    };
    // Inflated end but same calendarSyncedAt (revived stop never re-synced).
    const inflated = {
      ...run,
      endedAt: "2026-12-05T08:00:00.000Z",
      source: "manual" as const,
      calendarSyncedAt: "2026-12-05T06:31:00.000Z",
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(inflated)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(first)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, "2026-12-05T06:30:00.000Z");
  });

  it("keeps an intentional edit even before calendarSyncedAt is rewritten", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const first = {
      ...run,
      endedAt: "2026-12-05T06:30:00.000Z",
      source: "manual" as const,
      calendarSyncedAt: null as string | null,
    };
    const edited = {
      ...run,
      endedAt: "2026-12-05T08:00:00.000Z",
      source: "picked" as const,
      calendarSyncedAt: "2026-12-05T09:00:00.000Z",
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(edited)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(first)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, "2026-12-05T08:00:00.000Z");
    assert.equal(merged.events[0]?.days[0]?.source, "picked");
  });

  it("keeps an intentional edit when calendarSyncedAt is newer", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const first = {
      ...run,
      endedAt: "2026-12-05T06:30:00.000Z",
      source: "manual" as const,
      calendarSyncedAt: "2026-12-05T06:31:00.000Z",
    };
    const edited = {
      ...run,
      endedAt: "2026-12-05T08:00:00.000Z",
      source: "picked" as const,
      calendarSyncedAt: "2026-12-05T09:00:00.000Z",
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(first)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(edited)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, "2026-12-05T08:00:00.000Z");
  });

  it("heals inflated manual stop on phone reopen even if its calendarSyncedAt is newer", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const first = {
      ...run,
      endedAt: "2026-12-05T06:30:00.000Z",
      source: "manual" as const,
      calendarSyncedAt: "2026-12-05T06:31:00.000Z",
    };
    const inflated = {
      ...run,
      endedAt: "2026-12-05T08:00:00.000Z",
      source: "manual" as const,
      calendarSyncedAt: "2026-12-05T08:01:00.000Z",
    };
    const local = {
      settings: baseSettings,
      events: [mkEvent(inflated)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent(first)],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days[0]?.endedAt, "2026-12-05T06:30:00.000Z");
  });
});

describe("mergeStateNonDestructive server guard parity", () => {
  it("client merge keeps events when one side is stale/missing", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const { makeDays } = await import("./hours");

    const mk = (id: string, name: string) => ({
      id,
      name,
      workplaceName: "Workplace",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: makeDays(1),
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
    });

    const baseSettings = {
      workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    };

    const local = {
      settings: baseSettings,
      events: [mk("ev_new", "new")],
      activeEventId: "ev_new",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mk("ev_old", "old")],
      activeEventId: "ev_old",
      activeDayId: null,
      deletedEventIds: {},
    };

    const merged = mergeAppStates(local as any, cloud as any);
    assert(merged.events.some((e) => e.id === "ev_new"));
    assert(merged.events.some((e) => e.id === "ev_old"));
  });

  it("tombstones stop deleted events from coming back on merge", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const { makeDays } = await import("./hours");

    const mk = (id: string, name: string) => ({
      id,
      name,
      workplaceName: "Workplace",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: makeDays(1),
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
    });

    const baseSettings = {
      workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    };

    const local = {
      settings: baseSettings,
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: { ev_gone: "2026-04-01T12:00:00.000Z" },
    };
    const cloud = {
      settings: baseSettings,
      events: [mk("ev_gone", "should not return"), mk("ev_keep", "keep")],
      activeEventId: "ev_gone",
      activeDayId: null,
      deletedEventIds: {},
    };

    const merged = mergeAppStates(local as any, cloud as any);
    assert(!merged.events.some((e) => e.id === "ev_gone"));
    assert(merged.events.some((e) => e.id === "ev_keep"));
    assert.equal(merged.deletedEventIds.ev_gone, "2026-04-01T12:00:00.000Z");
  });

  it("tombstone in cloud drops deleted event; empty cloud without tombstone keeps local hours", async () => {
    const { reconcileCloudPull } = await import("./cloudSync");
    const { makeDays } = await import("./hours");

    const mk = (
      id: string,
      name: string,
      startedAt: string | null = null,
      dayId = "day_shared",
    ) => ({
      id,
      name,
      workplaceName: "Workplace",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: [
        {
          ...makeDays(1)[0]!,
          id: dayId,
          startedAt,
          endedAt: startedAt ? "2026-12-04T20:00:00.000Z" : null,
        },
      ],
      rangeStart: null,
      rangeEnd: null,
      activeDayId: dayId,
      placeholderSyncedAt: null,
    });

    const baseSettings = {
      workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    };

    const withTombstone = reconcileCloudPull(
      {
        settings: baseSettings,
        events: [mk("ev_phone_deleted", "gone"), mk("ev_offline", "offline")],
        activeEventId: "ev_phone_deleted",
        activeDayId: null,
        deletedEventIds: {},
      } as any,
      {
        state: {
          settings: baseSettings,
          events: [mk("ev_offline", "offline")],
          activeEventId: "ev_offline",
          activeDayId: null,
          deletedEventIds: { ev_phone_deleted: "2026-12-04T12:00:00.000Z" },
        } as any,
        version: 8,
        updatedAt: new Date().toISOString(),
      },
      7,
      new Set(["ev_phone_deleted", "ev_offline"]),
    );
    assert(!withTombstone.state.events.some((e) => e.id === "ev_phone_deleted"));
    assert(withTombstone.state.events.some((e) => e.id === "ev_offline"));

    const wipedCloud = reconcileCloudPull(
      {
        settings: baseSettings,
        events: [mk("ev_destiny_real", "Destiny", "2026-12-04T09:00:00.000Z")],
        activeEventId: "ev_destiny_real",
        activeDayId: null,
        deletedEventIds: {},
      } as any,
      {
        state: {
          settings: baseSettings,
          events: [mk("ev_destiny_real", "Destiny", null)],
          activeEventId: "ev_destiny_real",
          activeDayId: null,
          deletedEventIds: {},
        } as any,
        version: 9,
        updatedAt: new Date().toISOString(),
      },
      8,
      new Set(["ev_destiny_real"]),
    );
    assert(wipedCloud.state.events.some((e) => e.id === "ev_destiny_real"));
    assert.equal(
      wipedCloud.state.events[0]?.days[0]?.startedAt,
      "2026-12-04T09:00:00.000Z",
    );
    assert.equal(wipedCloud.shouldPush, true);
  });
});

describe("local backup restore helpers", () => {
  it("stateRichness prefers real timed events over empty shells", async () => {
    const { stateRichness, restoreFromBackupIfEmptier } = await import("./storage");
    const { makeDays } = await import("./hours");
    const baseSettings = {
      workplace: { name: "Tony", address: "", lat: 0, lng: 0, radiusMeters: 120, timeZone: "" },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    };
    const empty = {
      settings: baseSettings,
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const rich = {
      settings: baseSettings,
      events: [
        {
          id: "ev_mx9ctb97_mxqe27",
          name: "Destiny",
          workplaceName: "Workplace",
          workplaceAddress: null,
          workplaceLat: null,
          workplaceLng: null,
          workplaceTimeZone: null,
          workplaceRadiusMeters: null,
          days: makeDays(1).map((d) => ({
            ...d,
            startedAt: "2026-12-04T14:00:00.000Z",
            endedAt: "2026-12-04T22:00:00.000Z",
          })),
          rangeStart: null,
          rangeEnd: null,
          activeDayId: null,
          placeholderSyncedAt: null,
        },
      ],
      activeEventId: "ev_mx9ctb97_mxqe27",
      activeDayId: null,
      deletedEventIds: {},
    };
    assert(stateRichness(rich as any) > stateRichness(empty as any));
    assert.equal(restoreFromBackupIfEmptier(rich as any).events[0]?.id, "ev_mx9ctb97_mxqe27");
  });
});

describe("day labels (name + tags) dual-device merge", () => {
  const settings = {
    workplace: {
      name: "Tony",
      address: "",
      lat: 0,
      lng: 0,
      radiusMeters: 120,
      timeZone: "",
    },
    geoTrackingEnabled: true,
    autoAddToCalendar: true,
    autoDownloadIcs: false,
    autoStopMaxHours: 12,
    autoStopAtEndOfDay: true,
    hourAlertThresholds: [10, 14],
    browserNotifications: true,
    telegramAlertsEnabled: true,
    telegramBotToken: "",
    telegramChatId: "",
    cloudSyncKey: "",
  };

  function wrap(day: Record<string, unknown>) {
    return {
      settings,
      events: [
        {
          id: "ev_1",
          name: "Destiny",
          workplaceName: "Destiny",
          workplaceAddress: null,
          workplaceLat: null,
          workplaceLng: null,
          workplaceTimeZone: "America/New_York",
          workplaceRadiusMeters: null,
          rangeStart: "2026-12-05",
          rangeEnd: "2026-12-05",
          activeDayId: null,
          placeholderSyncedAt: null,
          invoiceExpenses: [],
          days: [day],
        },
      ],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
  }

  it("newer labelsAt rename wins over richer finished clock copy", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const finished = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2026-12-05",
      flyIn: false,
      flyOut: false,
      show: false,
      prep: false,
      loadOut: false,
      startedAt: "2026-12-05T14:00:00.000Z",
      endedAt: "2026-12-05T22:00:00.000Z",
      source: "manual",
      calendarSyncedAt: null,
      alertedHours: [],
      labelsAt: "2026-12-05T10:00:00.000Z",
    };
    const renamed = {
      ...finished,
      name: "Show night",
      show: true,
      labelsAt: "2026-12-08T18:00:00.000Z",
    };
    // Desktop has finished hours; phone only pushed label edit.
    const merged = mergeAppStates(
      wrap(finished) as any,
      wrap(renamed) as any,
    );
    const day = merged.events[0]!.days[0]!;
    assert.equal(day.name, "Show night");
    assert.equal(day.show, true);
    assert.equal(day.startedAt, finished.startedAt);
    assert.equal(day.endedAt, finished.endedAt);
  });

  it("newer labelsAt can turn a tag off (not sticky OR)", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const on = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2026-12-05",
      flyIn: true,
      flyOut: false,
      show: false,
      prep: false,
      loadOut: false,
      startedAt: null,
      endedAt: null,
      source: "manual",
      labelsAt: "2026-12-08T12:00:00.000Z",
    };
    const off = {
      ...on,
      flyIn: false,
      labelsAt: "2026-12-08T13:00:00.000Z",
    };
    const merged = mergeAppStates(wrap(on) as any, wrap(off) as any);
    assert.equal(merged.events[0]!.days[0]!.flyIn, false);
  });

  it("pickDayLabels prefers newer stamp", async () => {
    const { pickDayLabels } = await import("./mergeState");
    const a = {
      id: "d1",
      name: "Old",
      flyIn: false,
      show: false,
      prep: false,
      flyOut: false,
      loadOut: false,
      startedAt: null,
      endedAt: null,
      source: "manual" as const,
      labelsAt: "2026-12-01T00:00:00.000Z",
    };
    const b = {
      ...a,
      name: "Prep day",
      prep: true,
      labelsAt: "2026-12-08T00:00:00.000Z",
    };
    const picked = pickDayLabels(a, b);
    assert.equal(picked.name, "Prep day");
    assert.equal(picked.prep, true);
  });

  it("newer labelsAt wins for workType and payer tags", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const stale = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2027-01-04",
      flyIn: false,
      flyOut: false,
      show: false,
      prep: false,
      loadOut: false,
      startedAt: "2027-01-04T14:00:00.000Z",
      endedAt: "2027-01-04T22:00:00.000Z",
      source: "manual",
      workType: "onsite",
      payer: "tony",
      labelsAt: "2027-01-04T10:00:00.000Z",
    };
    const tagged = {
      ...stale,
      workType: "virtual",
      payer: "acolad",
      labelsAt: "2027-01-08T18:00:00.000Z",
    };
    const merged = mergeAppStates(wrap(stale) as any, wrap(tagged) as any);
    const day = merged.events[0]!.days[0]!;
    assert.equal(day.workType, "virtual");
    assert.equal(day.payer, "acolad");
    assert.equal(day.startedAt, stale.startedAt);
    assert.equal(day.endedAt, stale.endedAt);
  });

  it("keeps event types and extra clocks across merge", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const stale = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2027-01-04",
      startedAt: "2027-01-04T14:00:00.000Z",
      endedAt: "2027-01-04T20:00:00.000Z",
      source: "manual" as const,
      workType: "onsite" as const,
      payer: "tony" as const,
      labelsAt: "2027-01-04T10:00:00.000Z",
    };
    const mixed = {
      ...stale,
      billingChoices: ["onsite-t", "virtual"] as const,
      extraClocks: [
        {
          choice: "virtual" as const,
          startedAt: "2027-01-04T21:00:00.000Z",
          endedAt: "2027-01-05T01:00:00.000Z",
        },
      ],
      labelsAt: "2027-01-08T18:00:00.000Z",
    };
    const local = wrap(stale);
    const cloud = wrap(mixed);
    local.events[0]!.eventTypes = ["onsite-t"];
    local.events[0]!.eventTypesAt = "2027-01-04T10:00:00.000Z";
    cloud.events[0]!.eventTypes = ["onsite-t", "virtual"];
    cloud.events[0]!.eventTypesAt = "2027-01-08T18:00:00.000Z";
    const merged = mergeAppStates(local as any, cloud as any);
    assert.deepEqual(merged.events[0]?.eventTypes, ["onsite-t", "virtual"]);
    assert.deepEqual(merged.events[0]?.days[0]?.billingChoices, [
      "onsite-t",
      "virtual",
    ]);
    assert.equal(
      merged.events[0]?.days[0]?.extraClocks?.[0]?.startedAt,
      "2027-01-04T21:00:00.000Z",
    );
    assert.equal(merged.events[0]?.days[0]?.startedAt, stale.startedAt);
    assert.equal(merged.events[0]?.days[0]?.endedAt, stale.endedAt);
  });
});

describe("settingsAt + event metaAt dual-device merge", () => {
  const baseSettings = {
    workplace: {
      name: "Tony",
      address: "",
      lat: 0,
      lng: 0,
      radiusMeters: 120,
      timeZone: "",
    },
    geoTrackingEnabled: true,
    autoAddToCalendar: true,
    autoDownloadIcs: false,
    autoStopMaxHours: 12,
    autoStopAtEndOfDay: true,
    hourAlertThresholds: [10, 14],
    browserNotifications: true,
    telegramAlertsEnabled: true,
    telegramBotToken: "",
    telegramChatId: "",
    cloudSyncKey: "",
    invoiceDayRate: 650,
    invoiceTravelRate: 225,
    invoiceUnder10Rate: 450,
    invoiceOver14Rate: 850,
  };

  it("newer settingsAt rates win over stale local overlay", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const local = {
      settings: {
        ...baseSettings,
        invoiceDayRate: 650,
        settingsAt: "2026-12-08T10:00:00.000Z",
      },
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: {
        ...baseSettings,
        invoiceDayRate: 900,
        telegramChatId: "999",
        settingsAt: "2026-12-08T18:00:00.000Z",
      },
      events: [],
      activeEventId: null,
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.settings.invoiceDayRate, 900);
    assert.equal(merged.settings.telegramChatId, "999");
  });

  it("newer event metaAt rename wins over stale cloud name", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const { makeDays } = await import("./hours");
    const mk = (name: string, metaAt: string | null) => ({
      id: "ev_1",
      name,
      workplaceName: "Place",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: makeDays(1),
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
      metaAt,
    });
    const local = {
      settings: baseSettings,
      events: [mk("Renamed on phone", "2026-12-08T19:00:00.000Z")],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mk("Old desktop name", "2026-12-08T12:00:00.000Z")],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.name, "Renamed on phone");
  });
});

describe("delete day tombstones", () => {
  it("dayNeedsDeleteConfirm when hours or tags exist", async () => {
    const { dayNeedsDeleteConfirm, makeDays } = await import("./hours");
    const blank = makeDays(1)[0]!;
    assert.equal(dayNeedsDeleteConfirm(blank), false);
    assert.equal(
      dayNeedsDeleteConfirm({ ...blank, show: true }),
      true,
    );
    assert.equal(
      dayNeedsDeleteConfirm({
        ...blank,
        startedAt: "2026-12-09T12:00:00.000Z",
        endedAt: "2026-12-09T18:00:00.000Z",
      }),
      true,
    );
  });

  it("merge keeps deleted day gone when other device still has it", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const { makeDays } = await import("./hours");
    const days = makeDays(2);
    const d0 = days[0]!;
    const d1 = days[1]!;
    const baseSettings = {
      workplace: {
        name: "Tony",
        address: "",
        lat: 0,
        lng: 0,
        radiusMeters: 120,
        timeZone: "",
      },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "555",
      cloudSyncKey: "",
    };
    const mkEvent = (eventDays: typeof days, deletedDayIds: Record<string, string>) => ({
      id: "ev_1",
      name: "Show",
      workplaceName: "Place",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: eventDays,
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
      deletedDayIds,
      metaAt: "2026-12-09T20:00:00.000Z",
    });
    const local = {
      settings: baseSettings,
      events: [
        mkEvent(
          [d0],
          { [d1.id]: "2026-12-09T20:00:00.000Z" },
        ),
      ],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [mkEvent([d0, d1], {})],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(merged.events[0]?.days.length, 1);
    assert.equal(merged.events[0]?.days[0]?.id, d0.id);
    assert.ok(merged.events[0]?.deletedDayIds?.[d1.id]);
    // Settings / telegram chat id untouched by day delete merge.
    assert.equal(merged.settings.telegramChatId, "555");
  });

  it("restoreFromBackupIfEmptier does not resurrect a tombstoned day", async () => {
    const { makeDays } = await import("./hours");
    const storage = await import("./storage");
    const days = makeDays(2);
    const d0 = days[0]!;
    const d1 = days[1]!;
    const baseSettings = {
      workplace: {
        name: "Tony",
        address: "",
        lat: 0,
        lng: 0,
        radiusMeters: 120,
        timeZone: "",
      },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "555",
      cloudSyncKey: "",
    };
    const richEvent = {
      id: "ev_1",
      name: "Show",
      workplaceName: "Place",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: [
        {
          ...d0,
          startedAt: "2026-12-09T12:00:00.000Z",
          endedAt: "2026-12-09T18:00:00.000Z",
        },
        {
          ...d1,
          startedAt: "2026-12-10T12:00:00.000Z",
          endedAt: "2026-12-10T18:00:00.000Z",
        },
      ],
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
      deletedDayIds: {},
      metaAt: null,
    };
    const leanEvent = {
      ...richEvent,
      days: [richEvent.days[0]!],
      deletedDayIds: { [d1.id]: "2026-12-10T04:00:00.000Z" },
      metaAt: "2026-12-10T04:00:00.000Z",
    };
    const backup = {
      settings: baseSettings,
      events: [richEvent],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const live = {
      settings: baseSettings,
      events: [leanEvent],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    // Seed backup richer than live (more timed days) — the live bug path.
    const mem = new Map<string, string>();
    const g = globalThis as {
      localStorage?: {
        getItem: (k: string) => string | null;
        setItem: (k: string, v: string) => void;
        removeItem: (k: string) => void;
      };
    };
    const prev = g.localStorage;
    g.localStorage = {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => {
        mem.set(k, v);
      },
      removeItem: (k) => {
        mem.delete(k);
      },
    };
    try {
      storage.saveBackupState(backup as any);
      assert.ok(
        storage.stateRichness(backup as any) > storage.stateRichness(live as any),
      );
      const restored = storage.restoreFromBackupIfEmptier(live as any);
      assert.equal(restored.events[0]?.days.length, 1);
      assert.equal(restored.events[0]?.days[0]?.id, d0.id);
      assert.ok(restored.events[0]?.deletedDayIds?.[d1.id]);
      assert.equal(restored.settings.telegramChatId, "555");
    } finally {
      g.localStorage = prev;
    }
  });
});

describe("project management delete sync", () => {
  it("merge keeps a deleted project management line gone", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const baseSettings = {
      workplace: {
        name: "Tony",
        address: "",
        lat: 0,
        lng: 0,
        radiusMeters: 120,
        timeZone: "",
      },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "555",
      cloudSyncKey: "",
    };
    const event = {
      id: "ev_1",
      name: "Show",
      workplaceName: "Place",
      workplaceAddress: null,
      workplaceLat: null,
      workplaceLng: null,
      workplaceTimeZone: null,
      workplaceRadiusMeters: null,
      days: [
        {
          id: "d0",
          name: "Day 1",
          calendarDate: "2026-12-09",
          flyIn: false,
          flyOut: false,
          startedAt: "2026-12-09T12:00:00.000Z",
          endedAt: "2026-12-09T18:00:00.000Z",
          scheduledStartAt: null,
          scheduledEndAt: null,
          source: "manual" as const,
        },
      ],
      rangeStart: null,
      rangeEnd: null,
      activeDayId: null,
      placeholderSyncedAt: null,
      deletedDayIds: {},
      metaAt: "2026-12-09T20:00:00.000Z",
    };
    const local = {
      settings: baseSettings,
      events: [
        {
          ...event,
          projectManagementDeletedAt: "2026-12-10T04:00:00.000Z",
        },
      ],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: baseSettings,
      events: [event],
      activeEventId: "ev_1",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.equal(
      merged.events[0]?.projectManagementDeletedAt,
      "2026-12-10T04:00:00.000Z",
    );
    const mergedOtherWay = mergeAppStates(cloud as any, local as any);
    assert.equal(
      mergedOtherWay.events[0]?.projectManagementDeletedAt,
      "2026-12-10T04:00:00.000Z",
    );
  });
});

describe("day billing chooser", () => {
  it("shows onsite A, onsite T, and virtual A", () => {
    assert.deepEqual(
      DAY_BILLING_CHOICES.map((c) => c.label),
      ["onsite A", "onsite T", "virtual A"],
    );
    assert.equal(VIRTUAL_DAY_LABEL, "virtual A");
    assert.equal(ONSITE_X_DAY_LABEL, "onsite A");
    assert.equal(ONSITE_T_DAY_LABEL, "onsite T");
  });

  it("maps each choice to one work type and payer", () => {
    assert.deepEqual(dayBillingPatch("virtual"), {
      workType: "virtual",
      payer: "acolad",
    });
    assert.deepEqual(dayBillingPatch("onsite-x"), {
      workType: "onsite",
      payer: "acolad",
    });
    assert.deepEqual(dayBillingPatch("onsite-t"), {
      workType: "onsite",
      payer: "tony",
    });
  });

  it("reads untagged onsite days as T", () => {
    assert.equal(dayBillingChoice({}), "onsite-t");
    assert.equal(dayBillingChoice({ workType: "onsite" }), "onsite-t");
    assert.equal(
      dayBillingChoice({ workType: "onsite", payer: "tony" }),
      "onsite-t",
    );
    assert.equal(
      dayBillingChoice({ workType: "onsite", payer: "acolad" }),
      "onsite-x",
    );
    assert.equal(
      dayBillingChoice({ workType: "virtual", payer: "acolad" }),
      "virtual",
    );
    assert.equal(dayWorkType({ workType: "virtual" }), "virtual");
    assert.equal(dayInvoicePayer({ workType: "virtual" }), "acolad");
  });

  it("keeps one billing choice per day after a switch", () => {
    const virtual = { ...dayBillingPatch("virtual") };
    assert.equal(dayBillingChoice(virtual), "virtual");
    assert.equal(dayWorkType(virtual), "virtual");
    assert.equal(dayInvoicePayer(virtual), "acolad");

    const onsiteX = { ...virtual, ...dayBillingPatch("onsite-x") };
    assert.equal(dayBillingChoice(onsiteX), "onsite-x");
    assert.equal(dayWorkType(onsiteX), "onsite");
    assert.equal(dayInvoicePayer(onsiteX), "acolad");

    const onsiteT = { ...onsiteX, ...dayBillingPatch("onsite-t") };
    assert.equal(dayBillingChoice(onsiteT), "onsite-t");
    assert.equal(dayWorkType(onsiteT), "onsite");
    assert.equal(dayInvoicePayer(onsiteT), "tony");
  });

  it("lets an event keep virtual A and onsite T together", () => {
    assert.deepEqual(toggleBillingChoice(["onsite-t"], "virtual"), [
      "onsite-t",
      "virtual",
    ]);
    assert.deepEqual(toggleBillingChoice(["onsite-t"], "onsite-t"), [
      "onsite-t",
    ]);
    const event = {
      days: [
        {
          id: "d1",
          name: "Day 1",
          startedAt: "2027-01-12T14:00:00.000Z",
          endedAt: "2027-01-12T20:00:00.000Z",
          source: "manual" as const,
        },
      ],
    };
    assert.deepEqual(eventBillingChoices(event), ["onsite-t"]);
    assert.deepEqual(
      eventBillingChoices({
        ...event,
        eventTypes: ["virtual", "onsite-t"],
      }),
      ["onsite-t", "virtual"],
    );
  });

  it("keeps historical clocks on their original type when a second type is added", () => {
    const day = {
      id: "d1",
      name: "Day 1",
      workType: "onsite" as const,
      payer: "tony" as const,
      startedAt: "2027-01-12T14:00:00.000Z",
      endedAt: "2027-01-12T20:00:00.000Z",
      source: "manual" as const,
    };
    const mixed = { ...day, ...dayChoicesPatch(day, ["onsite-t", "virtual"]) };
    assert.deepEqual(dayBillingChoices(mixed), ["onsite-t", "virtual"]);
    assert.equal(mixed.startedAt, day.startedAt);
    assert.equal(mixed.endedAt, day.endedAt);
    const slices = dayBillingSlices(mixed);
    assert.equal(slices.find((s) => s.choice === "onsite-t")?.startedAt, day.startedAt);
    assert.equal(slices.find((s) => s.choice === "virtual")?.startedAt, null);
  });

  it("lets a finished event with clocked hours turn one event type off", async () => {
    const day: EventDay = {
      id: "d1",
      name: "Day 1",
      workType: "virtual",
      payer: "acolad",
      startedAt: "2027-01-12T14:00:00.000Z",
      endedAt: "2027-01-12T22:00:00.000Z",
      source: "manual",
      billingChoices: ["onsite-t", "virtual"],
      extraClocks: [
        {
          choice: "onsite-t",
          startedAt: "2027-01-12T14:00:00.000Z",
          endedAt: "2027-01-12T18:00:00.000Z",
        },
      ],
    };
    const virtualOnly: EventDay = {
      id: "d2",
      name: "Day 2",
      workType: "virtual",
      payer: "acolad",
      startedAt: "2027-01-13T14:00:00.000Z",
      endedAt: "2027-01-13T20:00:00.000Z",
      source: "manual",
    };
    const event: HourEvent = {
      id: "ev_ended",
      name: "Date with Destiny",
      workplaceName: "Workplace",
      days: [day, virtualOnly],
      eventTypes: ["onsite-t", "virtual"],
      eventTypesAt: "2027-01-12T10:00:00.000Z",
    };
    const stamp = "2027-01-14T12:00:00.000Z";
    const applied = applyEventTypes(
      event,
      toggleBillingChoice(eventBillingChoices(event), "virtual"),
      stamp,
    );
    assert.ok(applied);
    assert.deepEqual(applied!.eventTypes, ["onsite-t"]);
    const nextEvent = { ...event, ...applied, eventTypesAt: stamp };
    assert.equal(
      nextEvent.days.some((d) => dayBillingChoices(d).includes("virtual")),
      false,
    );
    assert.equal(
      nextEvent.days.flatMap((d) => dayBillingSlices(d)).some((s) => s.choice === "virtual"),
      false,
    );
    const { estimateVirtualEventEarnings } = await import("./virtualRates.ts");
    assert.equal(estimateVirtualEventEarnings(nextEvent).total, 0);
    assert.equal(nextEvent.days[0]?.startedAt, "2027-01-12T14:00:00.000Z");
    assert.equal(nextEvent.days[0]?.endedAt, "2027-01-12T18:00:00.000Z");
    assert.equal(
      nextEvent.days[0]?.extraClocks?.some(
        (row) => row.choice === "virtual" && row.startedAt === day.startedAt,
      ),
      true,
    );
    assert.equal(nextEvent.days[1]?.startedAt, virtualOnly.startedAt);
    assert.equal(nextEvent.days[1]?.endedAt, virtualOnly.endedAt);
    assert.deepEqual(dayBillingChoices(nextEvent.days[1]!), ["onsite-t"]);
    assert.equal(nextEvent.days[0]?.labelsAt, stamp);
    assert.equal(nextEvent.days[1]?.labelsAt, stamp);
  });

  it("keeps a turned-off event type off after a later sync", async () => {
    const { mergeAppStates } = await import("./mergeState");
    const staleDay = {
      id: "d1",
      name: "Day 1",
      calendarDate: "2027-01-12",
      startedAt: "2027-01-12T14:00:00.000Z",
      endedAt: "2027-01-12T22:00:00.000Z",
      source: "manual" as const,
      workType: "virtual" as const,
      payer: "acolad" as const,
      billingChoices: ["onsite-t", "virtual"] as const,
      extraClocks: [
        {
          choice: "onsite-t" as const,
          startedAt: "2027-01-12T14:00:00.000Z",
          endedAt: "2027-01-12T18:00:00.000Z",
        },
      ],
      labelsAt: "2027-01-12T10:00:00.000Z",
    };
    const edited = applyEventTypes(
      {
        days: [staleDay as EventDay],
      },
      ["onsite-t"],
      "2027-01-14T12:00:00.000Z",
    );
    assert.ok(edited);
    const local = {
      settings: {},
      events: [
        {
          id: "ev_ended",
          name: "Date with Destiny",
          workplaceName: "Workplace",
          days: edited!.days,
          eventTypes: edited!.eventTypes,
          eventTypesAt: "2027-01-14T12:00:00.000Z",
        },
      ],
      activeEventId: "ev_ended",
      activeDayId: null,
      deletedEventIds: {},
    };
    const cloud = {
      settings: {},
      events: [
        {
          id: "ev_ended",
          name: "Date with Destiny",
          workplaceName: "Workplace",
          days: [staleDay],
          eventTypes: ["onsite-t", "virtual"],
          eventTypesAt: "2027-01-12T10:00:00.000Z",
        },
      ],
      activeEventId: "ev_ended",
      activeDayId: null,
      deletedEventIds: {},
    };
    const merged = mergeAppStates(local as any, cloud as any);
    assert.deepEqual(merged.events[0]?.eventTypes, ["onsite-t"]);
    assert.equal(
      dayBillingChoices(merged.events[0]!.days[0]!).includes("virtual"),
      false,
    );
    assert.equal(merged.events[0]?.days[0]?.startedAt, "2027-01-12T14:00:00.000Z");
    assert.equal(merged.events[0]?.days[0]?.endedAt, "2027-01-12T18:00:00.000Z");
    assert.equal(
      merged.events[0]?.days[0]?.extraClocks?.some(
        (row) => row.choice === "virtual" && row.startedAt === staleDay.startedAt,
      ),
      true,
    );
  });
});
