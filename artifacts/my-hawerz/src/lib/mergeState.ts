/** Merge local + cloud tracker state so phone and desktop keep all hours/days. */
import { dayPhase, type EventDay, type HourEvent } from "./hours";
import type { AppState } from "./storage";

function dayScore(day: EventDay): number {
  let score = 0;
  if (day.startedAt) score += 2;
  if (day.endedAt) score += 2;
  const phase = dayPhase(day);
  // Prefer an intentional finish over a live clock so phone/desktop converge
  // after Clock out — but see preferDay for non-authoritative stops.
  if (phase === "running") score += 3;
  if (phase === "finished") score += 4;
  score += (day.alertedHours?.length ?? 0) * 0.1;
  return score;
}

/**
 * Only an explicit Clock out (source "manual") may stop a live timer on
 * another device. Opening the phone used to pull a stale finished day from an
 * old auto-stop / schedule (source "picked") and kill the running clock.
 */
function isAuthoritativeStop(day: EventDay): boolean {
  return dayPhase(day) === "finished" && day.source === "manual";
}

/** User cleared a finished day — must beat a stale finished copy in the vault. */
function preferUserClear(
  cleared: EventDay,
  other: EventDay,
): EventDay | null {
  if (!cleared.resetAt) return null;
  if (dayPhase(cleared) !== "ready") return null;
  if (dayPhase(other) !== "finished") return null;
  const resetMs = Date.parse(cleared.resetAt);
  if (!Number.isFinite(resetMs)) return null;
  const otherMs = Math.max(
    Date.parse(other.endedAt || "") || 0,
    Date.parse(other.startedAt || "") || 0,
  );
  if (resetMs + 1000 < otherMs) return null;
  return {
    ...cleared,
    startedAt: null,
    endedAt: null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    calendarSyncedAt: null,
    resetAt: cleared.resetAt,
    alertedHours: [],
  };
}

function preferDay(a: EventDay, b: EventDay): EventDay {
  const aPhase = dayPhase(a);
  const bPhase = dayPhase(b);
  const sameStart = Boolean(a.startedAt && a.startedAt === b.startedAt);

  const clearA = preferUserClear(a, b);
  if (clearA) return clearA;
  const clearB = preferUserClear(b, a);
  if (clearB) return clearB;

  // Same clock-in: live always wins over non-manual finishes (auto / picked /
  // geo / stale vault). Manual Clock out on the other device still wins.
  if (sameStart && aPhase === "running" && bPhase === "finished") {
    if (isAuthoritativeStop(b)) {
      return {
        ...a,
        ...b,
        startedAt: a.startedAt,
        endedAt: b.endedAt,
        source: "manual",
      };
    }
    return { ...a, endedAt: null };
  }
  if (sameStart && bPhase === "running" && aPhase === "finished") {
    if (isAuthoritativeStop(a)) {
      return {
        ...b,
        ...a,
        startedAt: b.startedAt,
        endedAt: a.endedAt,
        source: "manual",
      };
    }
    return { ...b, endedAt: null };
  }

  const sa = dayScore(a);
  const sb = dayScore(b);
  const richer = sa !== sb
    ? sa >= sb ? a : b
    : (Date.parse(a.endedAt || a.startedAt || "") || 0) >=
        (Date.parse(b.endedAt || b.startedAt || "") || 0)
      ? a
      : b;
  const leaner = richer === a ? b : a;
  const richerPhase = dayPhase(richer);
  // Never let null clocks erase logged hours from the other device.
  // If the preferred side is still running, do not inherit the other's end
  // (that was stopping timers after republish / stale sync).
  return {
    ...leaner,
    ...richer,
    startedAt: richer.startedAt || leaner.startedAt || null,
    endedAt:
      richerPhase === "running"
        ? null
        : richer.endedAt || leaner.endedAt || null,
    scheduledStartAt: richer.scheduledStartAt || leaner.scheduledStartAt || null,
    scheduledEndAt: richer.scheduledEndAt || leaner.scheduledEndAt || null,
    calendarDate: richer.calendarDate || leaner.calendarDate || null,
    calendarSyncedAt: richer.calendarSyncedAt || leaner.calendarSyncedAt || null,
    alertNonce: richer.alertNonce || leaner.alertNonce || null,
    flyIn: Boolean(richer.flyIn) || Boolean(leaner.flyIn),
    flyOut: Boolean(richer.flyOut) || Boolean(leaner.flyOut),
    source: richer.source || leaner.source,
    resetAt: richer.resetAt || leaner.resetAt || null,
    alertedHours: [
      ...new Set([...(leaner.alertedHours || []), ...(richer.alertedHours || [])]),
    ],
  };
}

function mergeDays(local: EventDay[], cloud: EventDay[]): EventDay[] {
  const map = new Map<string, EventDay>();
  for (const day of cloud) map.set(day.id, day);
  for (const day of local) {
    const prev = map.get(day.id);
    map.set(day.id, prev ? preferDay(prev, day) : day);
  }
  return [...map.values()];
}

function mergeEvent(local: HourEvent, cloud: HourEvent): HourEvent {
  return {
    ...local,
    ...cloud,
    // Prefer cloud fields when present so stale local snapshots do not
    // overwrite newer data pulled from another device.
    name: cloud.name || local.name,
    workplaceName: cloud.workplaceName || local.workplaceName,
    workplaceAddress: cloud.workplaceAddress || local.workplaceAddress,
    workplaceLat: cloud.workplaceLat ?? local.workplaceLat,
    workplaceLng: cloud.workplaceLng ?? local.workplaceLng,
    workplaceTimeZone: cloud.workplaceTimeZone || local.workplaceTimeZone,
    workplaceRadiusMeters:
      cloud.workplaceRadiusMeters ?? local.workplaceRadiusMeters,
    // Keep a date range if either side has one (null must not wipe the other).
    rangeStart: cloud.rangeStart || local.rangeStart || null,
    rangeEnd: cloud.rangeEnd || local.rangeEnd || null,
    days: mergeDays(local.days || [], cloud.days || []),
  };
}

/** Drop the old Destiny demo once any real event exists. */
function withoutDemoDestiny(events: HourEvent[]): HourEvent[] {
  const hasReal = events.some((e) => e.id !== "ev_destiny");
  if (!hasReal) return events;
  return events.filter((e) => e.id !== "ev_destiny");
}

/** Union of delete tombstones (latest timestamp wins). Cap size for payload. */
export function mergeDeletedEventIds(
  a: Record<string, string> | undefined,
  b: Record<string, string> | undefined,
): Record<string, string> {
  const out: Record<string, string> = { ...(a || {}) };
  for (const [id, at] of Object.entries(b || {})) {
    if (!id) continue;
    const prev = out[id];
    if (!prev || Date.parse(at) >= Date.parse(prev)) out[id] = at;
  }
  const entries = Object.entries(out).sort(
    (x, y) => Date.parse(y[1]) - Date.parse(x[1]),
  );
  return Object.fromEntries(entries.slice(0, 200));
}

/**
 * Union of events/days — never drop hours that exist on only one device,
 * unless that event id is tombstoned (deleted on either side).
 */
export function mergeAppStates(local: AppState, cloud: AppState): AppState {
  const deletedEventIds = mergeDeletedEventIds(
    local.deletedEventIds,
    cloud.deletedEventIds,
  );
  const byId = new Map<string, HourEvent>();
  const localOrder: string[] = [];

  // Keep local order first so newly-created events stay visible at the top.
  for (const event of local.events || []) {
    if (deletedEventIds[event.id]) continue;
    if (!byId.has(event.id)) localOrder.push(event.id);
    byId.set(event.id, event);
  }
  for (const event of cloud.events || []) {
    if (deletedEventIds[event.id]) continue;
    const prev = byId.get(event.id);
    byId.set(event.id, prev ? mergeEvent(prev, event) : event);
  }

  const cloudOnlyIds = (cloud.events || [])
    .map((e) => e.id)
    .filter((id) => !deletedEventIds[id] && !localOrder.includes(id));
  const orderedIds = [...localOrder, ...cloudOnlyIds];
  const events = withoutDemoDestiny(
    orderedIds
      .map((id) => byId.get(id))
      .filter((e): e is HourEvent => Boolean(e)),
  );
  const localRunningEventId =
    local.events.find((e) => e.days.some((d) => dayPhase(d) === "running"))
      ?.id || null;
  let activeEventId =
    (localRunningEventId &&
    events.some((e) => e.id === localRunningEventId) &&
    events
      .find((e) => e.id === localRunningEventId)
      ?.days.some((d) => dayPhase(d) === "running")
      ? localRunningEventId
      : null) ||
    local.activeEventId ||
    cloud.activeEventId ||
    events[0]?.id ||
    null;
  if (activeEventId && deletedEventIds[activeEventId]) {
    activeEventId = events[0]?.id || null;
  }
  if (activeEventId === "ev_destiny" && events[0]?.id) {
    activeEventId = events[0].id;
  }
  if (activeEventId && !events.some((e) => e.id === activeEventId)) {
    activeEventId = events[0]?.id || null;
  }
  // Keep the live day selected after republish/sync so the timer UI stays up.
  const localLiveDayId =
    local.activeEventId &&
    local.activeDayId &&
    local.events
      .find((e) => e.id === local.activeEventId)
      ?.days.find(
        (d) => d.id === local.activeDayId && dayPhase(d) === "running",
      )
      ? local.activeDayId
      : null;
  const mergedStillLive =
    localLiveDayId &&
    activeEventId === local.activeEventId &&
    events
      .find((e) => e.id === activeEventId)
      ?.days.some((d) => d.id === localLiveDayId && dayPhase(d) === "running");
  const activeDayId =
    (mergedStillLive ? localLiveDayId : null) ||
    (activeEventId === local.activeEventId ? local.activeDayId : null) ||
    (activeEventId === cloud.activeEventId ? cloud.activeDayId : null) ||
    events
      .find((e) => e.id === activeEventId)
      ?.days.find((d) => dayPhase(d) === "running")?.id ||
    null;

  return {
    settings: {
      ...cloud.settings,
      ...local.settings,
      telegramBotToken: local.settings.telegramBotToken,
      cloudSyncKey: local.settings.cloudSyncKey,
      // Keep chat id consistent across phone+desktop: prefer cloud value when set.
      telegramChatId:
        cloud.settings.telegramChatId || local.settings.telegramChatId || "",
    },
    events,
    activeEventId,
    activeDayId,
    deletedEventIds,
  };
}

export function countDays(state: AppState): number {
  return state.events.reduce((n, e) => n + (e.days?.length ?? 0), 0);
}
