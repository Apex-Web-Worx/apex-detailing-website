/** Merge local + cloud tracker state so phone and desktop keep all hours/days. */
import {
  dayPhase,
  normalizeBillingChoices,
  normalizeExtraClocks,
  type EventDay,
  type HourEvent,
} from "./hours";
import {
  ACOLAD_CLIENT_ID,
  ACOLAD_INVOICE_CLIENT,
  attachLegacyRobbinsWebhook,
  mergeInvoiceClients,
  ROBBINS_CLIENT_ID,
  ROBBINS_INVOICE_CLIENT,
  withDefaultInvoiceFrom,
} from "./invoiceClients";
import {
  pickProjectManagementDeletedAt,
  type AppState,
} from "./storage";

function labelsMs(day: { labelsAt?: string | null }): number {
  const ms = Date.parse(day.labelsAt || "");
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Day name + Show/Prep/Fly/Load tags are independent of clock richness.
 * Newer `labelsAt` wins (so a phone tag/rename is not wiped by a finished
 * desktop copy). Legacy rows without labelsAt: keep any tag that is on, and
 * prefer a non-default day name when the other side is still "Day N".
 */
function pickBillingTag<T extends string>(
  preferred: T | null | undefined,
  fallback: T | null | undefined,
  allowed: readonly T[],
): T | null {
  if (preferred && allowed.includes(preferred)) return preferred;
  if (fallback && allowed.includes(fallback)) return fallback;
  return null;
}

export function pickDayLabels(a: EventDay, b: EventDay): Pick<
  EventDay,
  | "name"
  | "flyIn"
  | "flyOut"
  | "show"
  | "prep"
  | "loadOut"
  | "labelsAt"
  | "workType"
  | "payer"
  | "billingChoices"
  | "extraClocks"
> {
  const am = labelsMs(a);
  const bm = labelsMs(b);
  if (am > bm) {
    return {
      name: (a.name || "").trim() || b.name || "Day",
      flyIn: Boolean(a.flyIn),
      flyOut: Boolean(a.flyOut),
      show: Boolean(a.show),
      prep: Boolean(a.prep),
      loadOut: Boolean(a.loadOut),
      labelsAt: a.labelsAt || null,
      workType: pickBillingTag(a.workType, null, ["virtual", "onsite"] as const),
      payer: pickBillingTag(a.payer, null, ["acolad", "tony"] as const),
      billingChoices: choicesFromWinner(a, b),
      extraClocks: clocksFromWinner(a, b),
    };
  }
  if (bm > am) {
    return {
      name: (b.name || "").trim() || a.name || "Day",
      flyIn: Boolean(b.flyIn),
      flyOut: Boolean(b.flyOut),
      show: Boolean(b.show),
      prep: Boolean(b.prep),
      loadOut: Boolean(b.loadOut),
      labelsAt: b.labelsAt || null,
      workType: pickBillingTag(b.workType, null, ["virtual", "onsite"] as const),
      payer: pickBillingTag(b.payer, null, ["acolad", "tony"] as const),
      billingChoices: choicesFromWinner(b, a),
      extraClocks: clocksFromWinner(b, a),
    };
  }
  if (am > 0) {
    // Same stamp — fields should match; keep a.
    return {
      name: (a.name || "").trim() || b.name || "Day",
      flyIn: Boolean(a.flyIn),
      flyOut: Boolean(a.flyOut),
      show: Boolean(a.show),
      prep: Boolean(a.prep),
      loadOut: Boolean(a.loadOut),
      labelsAt: a.labelsAt || null,
      workType: pickBillingTag(a.workType, b.workType, ["virtual", "onsite"] as const),
      payer: pickBillingTag(a.payer, b.payer, ["acolad", "tony"] as const),
      billingChoices: pickChoiceList(a.billingChoices, b.billingChoices),
      extraClocks: pickExtraClockList(a.extraClocks, b.extraClocks),
    };
  }
  const aName = (a.name || "").trim();
  const bName = (b.name || "").trim();
  let name = aName || bName || "Day";
  if (aName && bName && aName !== bName) {
    const aDefault = /^Day\s+\d+/i.test(aName);
    const bDefault = /^Day\s+\d+/i.test(bName);
    if (aDefault && !bDefault) name = bName;
    else if (!aDefault && bDefault) name = aName;
    else if (bName.length !== aName.length) {
      name = bName.length > aName.length ? bName : aName;
    } else {
      name = bName;
    }
  }
  return {
    name,
    flyIn: Boolean(a.flyIn) || Boolean(b.flyIn),
    flyOut: Boolean(a.flyOut) || Boolean(b.flyOut),
    show: Boolean(a.show) || Boolean(b.show),
    prep: Boolean(a.prep) || Boolean(b.prep),
    loadOut: Boolean(a.loadOut) || Boolean(b.loadOut),
    labelsAt: null,
    workType: pickBillingTag(a.workType, b.workType, ["virtual", "onsite"] as const),
    payer: pickBillingTag(a.payer, b.payer, ["acolad", "tony"] as const),
    billingChoices: pickChoiceList(a.billingChoices, b.billingChoices),
    extraClocks: pickExtraClockList(a.extraClocks, b.extraClocks),
  };
}

function pickChoiceList(
  preferred: EventDay["billingChoices"],
  fallback: EventDay["billingChoices"],
): EventDay["billingChoices"] {
  const first = normalizeBillingChoices(preferred);
  if (first.length > 1) return first;
  const second = normalizeBillingChoices(fallback);
  if (second.length > 1) return second;
  return first.length > 0 ? first : second.length > 0 ? second : null;
}

function pickExtraClockList(
  preferred: EventDay["extraClocks"],
  fallback: EventDay["extraClocks"],
): EventDay["extraClocks"] {
  const first = normalizeExtraClocks(preferred);
  const second = normalizeExtraClocks(fallback);
  if (first.length === 0) return second.length > 0 ? second : null;
  if (second.length === 0) return first;
  const byChoice = new Map(second.map((row) => [row.choice, row]));
  for (const row of first) {
    const prev = byChoice.get(row.choice);
    byChoice.set(row.choice, {
      choice: row.choice,
      startedAt: row.startedAt || prev?.startedAt || null,
      endedAt: row.endedAt || prev?.endedAt || null,
    });
  }
  return [...byChoice.values()];
}

function choicesFromWinner(
  winner: EventDay,
  other: EventDay,
): EventDay["billingChoices"] {
  if (winner.billingChoices !== undefined) {
    const next = normalizeBillingChoices(winner.billingChoices);
    return next.length > 1 ? next : null;
  }
  return pickChoiceList(winner.billingChoices, other.billingChoices);
}

function clocksFromWinner(
  winner: EventDay,
  other: EventDay,
): EventDay["extraClocks"] {
  if (winner.extraClocks !== undefined) {
    const next = normalizeExtraClocks(winner.extraClocks);
    return next.length > 0 ? next : null;
  }
  return pickExtraClockList(winner.extraClocks, other.extraClocks);
}

function withDayLabels(base: EventDay, other: EventDay): EventDay {
  return { ...base, ...pickDayLabels(base, other) };
}

function dayScore(day: EventDay): number {
  let score = 0;
  if (day.startedAt) score += 2;
  if (day.endedAt) score += 2;
  const phase = dayPhase(day);
  // Live must outrank finished in the score path — otherwise a stale DONE
  // day on PC hid a phone live timer after re-clock / missed push.
  if (phase === "running") score += 10;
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
  return withDayLabels(
    {
      ...cleared,
      startedAt: null,
      endedAt: null,
      scheduledStartAt: null,
      scheduledEndAt: null,
      calendarSyncedAt: null,
      resetAt: cleared.resetAt,
      alertedHours: [],
    },
    other,
  );
}

/** Finished day already written to calendar — do not revive the same clock-in. */
function isCalendarLockedStop(day: EventDay): boolean {
  return (
    dayPhase(day) === "finished" &&
    Boolean(day.endedAt) &&
    Boolean(day.calendarSyncedAt)
  );
}

function applySameStartStop(live: EventDay, stopped: EventDay): EventDay {
  return withDayLabels(
    {
      ...live,
      ...stopped,
      startedAt: live.startedAt || stopped.startedAt,
      endedAt: stopped.endedAt,
      calendarSyncedAt: stopped.calendarSyncedAt || live.calendarSyncedAt || null,
      source: isAuthoritativeStop(stopped) ? "manual" : stopped.source,
      holdOpen: false,
    },
    live,
  );
}

/**
 * Two finished copies of the same clock-in.
 * Explicit Edit (`picked`) wins so Save sticks even before a calendar rewrite.
 * Otherwise keep the *earlier* clock-out — a phone reopen that re-pushes an
 * inflated 18h manual stop must not beat the first 16h30 calendar day.
 */
function preferFinishedSameStart(a: EventDay, b: EventDay): EventDay {
  const aSync = Date.parse(a.calendarSyncedAt || "") || 0;
  const bSync = Date.parse(b.calendarSyncedAt || "") || 0;
  const aPicked = a.source === "picked";
  const bPicked = b.source === "picked";
  if (aPicked && !bPicked) return a;
  if (bPicked && !aPicked) return b;
  if (aPicked && bPicked && aSync !== bSync) return aSync > bSync ? a : b;

  const aEnd = Date.parse(a.endedAt || "") || 0;
  const bEnd = Date.parse(b.endedAt || "") || 0;
  if (aEnd !== bEnd) return aEnd > 0 && (bEnd === 0 || aEnd < bEnd) ? a : b;

  if (aSync !== bSync) return aSync > bSync ? a : b;
  return isAuthoritativeStop(a) && !isAuthoritativeStop(b) ? a : b;
}

function preferDay(a: EventDay, b: EventDay): EventDay {
  const aPhase = dayPhase(a);
  const bPhase = dayPhase(b);
  const sameStart = Boolean(a.startedAt && a.startedAt === b.startedAt);

  const clearA = preferUserClear(a, b);
  if (clearA) return clearA;
  const clearB = preferUserClear(b, a);
  if (clearB) return clearB;

  // Live wins over finished on the same day id, unless it is the *same*
  // clock-in that was explicitly Clocked out on the other device.
  // (Requiring sameStart before was letting a stale DONE on PC beat a new
  // phone live timer when startedAt differed.)
  if (aPhase === "running" && bPhase === "finished") {
    if (sameStart && isAuthoritativeStop(b)) {
      return applySameStartStop(a, b);
    }
    // Already on calendar for this clock-in — never clear endedAt or hours
    // keep growing past the timed calendar entry.
    if (sameStart && isCalendarLockedStop(b)) {
      return applySameStartStop(a, b);
    }
    return withDayLabels({ ...a, endedAt: null }, b);
  }
  if (bPhase === "running" && aPhase === "finished") {
    if (sameStart && isAuthoritativeStop(a)) {
      return applySameStartStop(b, a);
    }
    if (sameStart && isCalendarLockedStop(a)) {
      return applySameStartStop(b, a);
    }
    return withDayLabels({ ...b, endedAt: null }, a);
  }

  if (aPhase === "finished" && bPhase === "finished") {
    const aPicked = a.source === "picked";
    const bPicked = b.source === "picked";
    if (!sameStart && aPicked !== bPicked) {
      const chosen = aPicked ? a : b;
      const other = chosen === a ? b : a;
      return withDayLabels(
        {
          ...other,
          ...chosen,
          startedAt: chosen.startedAt,
          endedAt: chosen.endedAt,
          calendarSyncedAt:
            chosen.calendarSyncedAt || other.calendarSyncedAt || null,
          source: chosen.source || other.source,
        },
        other,
      );
    }
    if (!sameStart && aPicked && bPicked) {
      const aSync = Date.parse(a.calendarSyncedAt || "") || 0;
      const bSync = Date.parse(b.calendarSyncedAt || "") || 0;
      if (aSync !== bSync) {
        const chosen = aSync > bSync ? a : b;
        const other = chosen === a ? b : a;
        return withDayLabels(
          {
            ...other,
            ...chosen,
            startedAt: chosen.startedAt,
            endedAt: chosen.endedAt,
            calendarSyncedAt:
              chosen.calendarSyncedAt || other.calendarSyncedAt || null,
            source: chosen.source || other.source,
          },
          other,
        );
      }
    }
  }

  if (aPhase === "finished" && bPhase === "finished" && sameStart) {
    const chosen = preferFinishedSameStart(a, b);
    const other = chosen === a ? b : a;
    return withDayLabels(
      {
        ...other,
        ...chosen,
        startedAt: chosen.startedAt,
        endedAt: chosen.endedAt,
        calendarSyncedAt:
          chosen.calendarSyncedAt || other.calendarSyncedAt || null,
        source: chosen.source || other.source,
        alertedHours: [
          ...new Set([
            ...(other.alertedHours || []),
            ...(chosen.alertedHours || []),
          ]),
        ],
      },
      other,
    );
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
  // Name/tags: labelsAt LWW via withDayLabels — not clock richness.
  const endedAt =
    richerPhase === "running"
      ? null
      : richer.endedAt || leaner.endedAt || null;
  return withDayLabels(
    {
      ...leaner,
      ...richer,
      startedAt: richer.startedAt || leaner.startedAt || null,
      endedAt,
      scheduledStartAt:
        richer.scheduledStartAt || leaner.scheduledStartAt || null,
      scheduledEndAt: richer.scheduledEndAt || leaner.scheduledEndAt || null,
      calendarDate: richer.calendarDate || leaner.calendarDate || null,
      calendarSyncedAt:
        richer.calendarSyncedAt || leaner.calendarSyncedAt || null,
      alertNonce: richer.alertNonce || leaner.alertNonce || null,
      source: richer.source || leaner.source,
      resetAt: richer.resetAt || leaner.resetAt || null,
      // Resume-past-autofinish flag: keep while still live.
      holdOpen:
        !endedAt &&
        (Boolean(richer.holdOpen) || Boolean(leaner.holdOpen)),
      alertedHours: [
        ...new Set([
          ...(leaner.alertedHours || []),
          ...(richer.alertedHours || []),
        ]),
      ],
    },
    leaner,
  );
}

function mergeDays(
  local: EventDay[],
  cloud: EventDay[],
  deletedDayIds: Record<string, string> = {},
): EventDay[] {
  const map = new Map<string, EventDay>();
  for (const day of cloud) {
    if (deletedDayIds[day.id]) continue;
    map.set(day.id, day);
  }
  for (const day of local) {
    if (deletedDayIds[day.id]) continue;
    const prev = map.get(day.id);
    map.set(day.id, prev ? preferDay(prev, day) : day);
  }
  return [...map.values()];
}

function metaMs(event: { metaAt?: string | null }): number {
  const ms = Date.parse(event.metaAt || "");
  return Number.isFinite(ms) ? ms : 0;
}

function eventTypesMs(event: { eventTypesAt?: string | null }): number {
  const ms = Date.parse(event.eventTypesAt || "");
  return Number.isFinite(ms) ? ms : 0;
}

function pickEventTypes(local: HourEvent, cloud: HourEvent): Pick<
  HourEvent,
  "eventTypes" | "eventTypesAt"
> {
  const lm = eventTypesMs(local);
  const cm = eventTypesMs(cloud);
  const from = (src: HourEvent, other: HourEvent) => {
    const types = normalizeBillingChoices(src.eventTypes);
    const fallback = normalizeBillingChoices(other.eventTypes);
    return {
      eventTypes: types.length > 0 ? types : fallback.length > 0 ? fallback : null,
      eventTypesAt: src.eventTypesAt || other.eventTypesAt || null,
    };
  };
  if (cm > lm) return from(cloud, local);
  if (lm > cm) return from(local, cloud);
  if (cm > 0) return from(cloud, local);
  return from(local, cloud);
}

/** Event name / place / range — newer metaAt wins; legacy prefers non-empty. */
function pickEventMeta(local: HourEvent, cloud: HourEvent): Pick<
  HourEvent,
  | "name"
  | "workplaceName"
  | "workplaceAddress"
  | "workplaceLat"
  | "workplaceLng"
  | "workplaceTimeZone"
  | "workplaceRadiusMeters"
  | "rangeStart"
  | "rangeEnd"
  | "metaAt"
> {
  const lm = metaMs(local);
  const cm = metaMs(cloud);
  const from = (src: HourEvent, other: HourEvent) => ({
    name: src.name || other.name,
    workplaceName: src.workplaceName || other.workplaceName,
    workplaceAddress: src.workplaceAddress || other.workplaceAddress || null,
    workplaceLat: src.workplaceLat ?? other.workplaceLat ?? null,
    workplaceLng: src.workplaceLng ?? other.workplaceLng ?? null,
    workplaceTimeZone:
      src.workplaceTimeZone || other.workplaceTimeZone || null,
    workplaceRadiusMeters:
      src.workplaceRadiusMeters ?? other.workplaceRadiusMeters ?? null,
    rangeStart: src.rangeStart || other.rangeStart || null,
    rangeEnd: src.rangeEnd || other.rangeEnd || null,
    metaAt: src.metaAt || null,
  });
  if (cm > lm) return from(cloud, local);
  if (lm > cm) return from(local, cloud);
  if (cm > 0) return from(cloud, local);
  // Legacy: prefer whichever side has a value (cloud first for pull freshness).
  return {
    name: cloud.name || local.name,
    workplaceName: cloud.workplaceName || local.workplaceName,
    workplaceAddress: cloud.workplaceAddress || local.workplaceAddress || null,
    workplaceLat: cloud.workplaceLat ?? local.workplaceLat ?? null,
    workplaceLng: cloud.workplaceLng ?? local.workplaceLng ?? null,
    workplaceTimeZone:
      cloud.workplaceTimeZone || local.workplaceTimeZone || null,
    workplaceRadiusMeters:
      cloud.workplaceRadiusMeters ?? local.workplaceRadiusMeters ?? null,
    rangeStart: cloud.rangeStart || local.rangeStart || null,
    rangeEnd: cloud.rangeEnd || local.rangeEnd || null,
    metaAt: null,
  };
}

function settingsMs(s: { settingsAt?: string | null }): number {
  const ms = Date.parse(s.settingsAt || "");
  return Number.isFinite(ms) ? ms : 0;
}

function mergeEvent(local: HourEvent, cloud: HourEvent): HourEvent {
  const deletedDayIds = mergeDeletedEventIds(
    local.deletedDayIds || undefined,
    cloud.deletedDayIds || undefined,
  );
  const days = mergeDays(local.days || [], cloud.days || [], deletedDayIds);
  // Synced activeDayId is only for the live clock — not accordion open/close.
  // Prefer a running day so UI expand state on either device can't fight.
  const runningId =
    days.find((d) => dayPhase(d) === "running")?.id || null;
  const meta = pickEventMeta(local, cloud);
  const types = pickEventTypes(local, cloud);
  return {
    ...local,
    ...cloud,
    ...meta,
    ...types,
    days,
    deletedDayIds,
    activeDayId: runningId,
    projectManagementDeletedAt: pickProjectManagementDeletedAt(
      local.projectManagementDeletedAt,
      cloud.projectManagementDeletedAt,
    ),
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
  // Prefer any still-running day (phone or PC) so desktop opens onto the live timer.
  const mergedRunning = events
    .map((e) => ({
      eventId: e.id,
      day: e.days.find((d) => dayPhase(d) === "running") || null,
    }))
    .find((x) => x.day);
  let activeEventId =
    mergedRunning?.eventId ||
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
  const activeDayId =
    (mergedRunning && mergedRunning.eventId === activeEventId
      ? mergedRunning.day!.id
      : null) ||
    (activeEventId === local.activeEventId ? local.activeDayId : null) ||
    (activeEventId === cloud.activeEventId ? cloud.activeDayId : null) ||
    events
      .find((e) => e.id === activeEventId)
      ?.days.find((d) => dayPhase(d) === "running")?.id ||
    null;

  let invoiceClients = mergeInvoiceClients(
    local.settings.invoiceClients || [],
    cloud.settings.invoiceClients || [],
  );
  if (
    !invoiceClients.some(
      (c) =>
        c.id === ROBBINS_CLIENT_ID ||
        /robbins/i.test(c.label) ||
        /robbins research/i.test(c.billTo),
    )
  ) {
    invoiceClients = [ROBBINS_INVOICE_CLIENT, ...invoiceClients];
  }
  if (
    !invoiceClients.some(
      (c) => c.id === ACOLAD_CLIENT_ID || /^acolad$/i.test(c.label),
    )
  ) {
    invoiceClients = [...invoiceClients, ACOLAD_INVOICE_CLIENT];
  }
  invoiceClients = attachLegacyRobbinsWebhook(
    invoiceClients,
    local.settings.invoiceSheetsWebhook ||
      cloud.settings.invoiceSheetsWebhook ||
      "",
  );
  const localSettingsAt = settingsMs(local.settings);
  const cloudSettingsAt = settingsMs(cloud.settings);
  const activeClientId =
    cloudSettingsAt > localSettingsAt
      ? cloud.settings.invoiceActiveClientId ||
        local.settings.invoiceActiveClientId ||
        ROBBINS_CLIENT_ID
      : local.settings.invoiceActiveClientId ||
        cloud.settings.invoiceActiveClientId ||
        ROBBINS_CLIENT_ID;
  const activeStillThere = invoiceClients.some((c) => c.id === activeClientId);
  const resolvedActiveId = activeStillThere
    ? activeClientId
    : invoiceClients[0]?.id || ROBBINS_CLIENT_ID;
  const activeClient =
    invoiceClients.find((c) => c.id === resolvedActiveId) ||
    ROBBINS_INVOICE_CLIENT;
  // Newer settingsAt wins wholesale (except session-only secrets). Legacy
  // (no stamp): prefer local overlay then fill blanks from cloud — old behavior
  // flipped phone edits when desktop still had a stale local snapshot.
  const settingsBase =
    cloudSettingsAt > localSettingsAt
      ? { ...local.settings, ...cloud.settings }
      : localSettingsAt > cloudSettingsAt
        ? { ...cloud.settings, ...local.settings }
        : { ...cloud.settings, ...local.settings };

  const invoiceFrom = withDefaultInvoiceFrom({
    invoiceFromName:
      settingsBase.invoiceFromName ||
      local.settings.invoiceFromName ||
      cloud.settings.invoiceFromName,
    invoiceFromAddress:
      settingsBase.invoiceFromAddress ||
      local.settings.invoiceFromAddress ||
      cloud.settings.invoiceFromAddress,
    invoicePhone:
      settingsBase.invoicePhone ||
      local.settings.invoicePhone ||
      cloud.settings.invoicePhone,
    invoiceTaxId:
      settingsBase.invoiceTaxId ||
      local.settings.invoiceTaxId ||
      cloud.settings.invoiceTaxId,
    invoiceAccountInfo:
      settingsBase.invoiceAccountInfo ||
      local.settings.invoiceAccountInfo ||
      cloud.settings.invoiceAccountInfo,
  });

  const newerSettingsAt =
    cloudSettingsAt >= localSettingsAt
      ? cloud.settings.settingsAt || local.settings.settingsAt || null
      : local.settings.settingsAt || cloud.settings.settingsAt || null;

  return {
    settings: {
      ...settingsBase,
      telegramBotToken: local.settings.telegramBotToken,
      cloudSyncKey: local.settings.cloudSyncKey,
      // Chat id: newer settings win; legacy prefer any non-empty.
      telegramChatId:
        cloudSettingsAt > localSettingsAt
          ? cloud.settings.telegramChatId ||
            local.settings.telegramChatId ||
            ""
          : localSettingsAt > cloudSettingsAt
            ? local.settings.telegramChatId ||
              cloud.settings.telegramChatId ||
              ""
            : cloud.settings.telegramChatId ||
              local.settings.telegramChatId ||
              "",
      // Prefer any non-empty Sheets webhook so rate edits don't blank it.
      invoiceSheetsWebhook:
        cloudSettingsAt > localSettingsAt
          ? cloud.settings.invoiceSheetsWebhook ||
            local.settings.invoiceSheetsWebhook ||
            ""
          : localSettingsAt > cloudSettingsAt
            ? local.settings.invoiceSheetsWebhook ||
              cloud.settings.invoiceSheetsWebhook ||
              ""
            : cloud.settings.invoiceSheetsWebhook ||
              local.settings.invoiceSheetsWebhook ||
              "",
      invoiceClients,
      invoiceActiveClientId: resolvedActiveId,
      invoiceClientLabel:
        settingsBase.invoiceClientLabel ||
        local.settings.invoiceClientLabel ||
        cloud.settings.invoiceClientLabel ||
        activeClient.label,
      invoiceBillTo:
        settingsBase.invoiceBillTo ||
        local.settings.invoiceBillTo ||
        cloud.settings.invoiceBillTo ||
        activeClient.billTo,
      ...invoiceFrom,
      settingsAt: newerSettingsAt,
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
