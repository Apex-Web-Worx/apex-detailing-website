import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  downloadBulkCancelIcs,
  downloadCancelIcs,
  downloadIcs,
  downloadPlaceholderIcs,
  openGoogleCalendar,
  openGoogleDayView,
  openGoogleMonthView,
  openGooglePlaceholder,
  shouldAvoidWindowOpen,
  shouldUseCalendarSheet,
} from "@/lib/calendar";
import {
  readCurrentPosition,
  type GeoFix,
} from "@/lib/geo";
import {
  anyDayRunning,
  autoStopDeadlineMs,
  dayBillingChoice,
  dayBillingChoices,
  dayChoicesPatch,
  dayPhase,
  dueHourAlerts,
  eventBillingChoices,
  eventTypeHasClockedHours,
  eventPhase,
  liveClockTarget,
  makeDays,
  makeDaysFromDates,
  makeDaysFromRange,
  newEventId,
  normalizeBillingChoices,
  normalizeExtraClocks,
  sumSplits,
  toggleBillingChoice,
  type DayBillingChoice,
  type EventDay,
  type EventPlaceInput,
  type HourEvent,
} from "@/lib/hours";
import {
  ensureBrowserNotificationPermission,
  milestoneMessage,
  newAlertNonce,
  sendTelegramMessage,
  showBrowserNotification,
  telegramDecisionUrl,
} from "@/lib/notify";
import {
  fetchCloudState,
  pushCloudState,
  reconcileCloudPull,
  syncErrorMessage,
  type CloudFetchResult,
} from "@/lib/cloudSync";
import {
  invoiceFromNeedsSeed,
  withDefaultInvoiceFrom,
} from "@/lib/invoiceClients";
import {
  loadLastEventId,
  loadState,
  restoreFromBackupIfEmptier,
  saveBackupState,
  saveLastEventId,
  saveState,
  stateRichness,
  type AppSettings,
  type AppState,
} from "@/lib/storage";
import { ensureEndAfterStart } from "@/lib/tz";

function applyCalendarSync(
  event: HourEvent,
  day: EventDay,
  settings: AppSettings,
  opts: { allowPopup: boolean; replacePrevious?: boolean },
): { day: EventDay; opened: boolean } {
  if (!day.startedAt || !day.endedAt) return { day, opened: false };
  let opened = false;
  const phoneSafe = shouldUseCalendarSheet() || shouldAvoidWindowOpen();

  // Cancel prior .ics import (same UID) before publishing the replacement.
  if (opts.replacePrevious && day.calendarSyncedAt) {
    opened = downloadCancelIcs(event, day) || opened;
    // Skip day-view popup on phone — it navigates/steals the tab.
    if (opts.allowPopup && !phoneSafe) {
      openGoogleDayView(day.calendarDate || day.startedAt?.slice(0, 10));
    }
  }

  if (phoneSafe) {
    // Phone: never auto-open Google (white screen / stolen tab).
    // Timed Add/Update uses CalendarOfferSheet; here only optional .ics.
    if (settings.autoDownloadIcs || opts.replacePrevious) {
      opened = downloadIcs(event, day) || opened;
    }
  } else {
    if (settings.autoAddToCalendar && opts.allowPopup) {
      opened = openGoogleCalendar(event, day) || opened;
    }
    if (settings.autoDownloadIcs || opts.replacePrevious) {
      opened = downloadIcs(event, day) || opened;
    }
  }
  if (!opened) return { day, opened: false };
  return {
    day: { ...day, calendarSyncedAt: new Date().toISOString() },
    opened: true,
  };
}

function patchDay(
  event: HourEvent,
  dayId: string,
  patch: Partial<EventDay>,
): HourEvent {
  return {
    ...event,
    days: event.days.map((d) => (d.id === dayId ? { ...d, ...patch } : d)),
  };
}

export function useTonyHours() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [fix, setFix] = useState<GeoFix | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingCalendar, setPendingCalendar] = useState<{
    eventId: string;
    dayId: string;
  } | null>(null);
  /** Mobile/PWA: in-app sheet instead of window.open / silent blob download. */
  const [calendarOffer, setCalendarOffer] = useState<{
    eventId: string;
    dayId: string;
    replacing: boolean;
  } | null>(null);
  const [pendingHourAlert, setPendingHourAlert] = useState<{
    eventId: string;
    dayId: string;
    eventName: string;
    dayName: string;
    hours: number;
  } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const cloudVersionRef = useRef(0);
  const cloudReadyRef = useRef(false);
  const applyingCloudRef = useRef(false);
  const pushTimerRef = useRef<number | null>(null);
  /** Serialize pull/push so phone+desktop dual-writes don't race each other. */
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  /** Event ids present after the last successful cloud pull/push. */
  const syncedEventIdsRef = useRef<Set<string>>(new Set());
  /** Pause background pull briefly after local deletes so cloud can't resurrect them. */
  const suppressPullUntilRef = useRef(0);
  /** Stable ref so hour-alert flush can stamp+push chat id without hook order issues. */
  const pushVaultForTelegramRef = useRef<
    (
      preferChatId?: string,
    ) => Promise<{ ok: true } | { ok: false; error: string }>
  >(async () => ({ ok: true }));

  const enqueueSync = useCallback((job: () => Promise<void>) => {
    const run = syncChainRef.current.then(job, job);
    syncChainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }, []);

  useEffect(() => {
    saveState(state);
    saveBackupState(state);
  }, [state]);

  // One-shot: write Michail FROM defaults into settings when vault/local still blank.
  useEffect(() => {
    setState((prev) => {
      if (!invoiceFromNeedsSeed(prev.settings)) return prev;
      return {
        ...prev,
        settings: {
          ...prev.settings,
          ...withDefaultInvoiceFrom(prev.settings),
        },
      };
    });
  }, []);

  const applyMergedCloud = useCallback((merged: AppState, version: number) => {
    // Never let an empty/wiped cloud snapshot erase a richer local backup.
    let safe =
      stateRichness(merged) > 0 ? merged : restoreFromBackupIfEmptier(merged);
    if (invoiceFromNeedsSeed(safe.settings)) {
      safe = {
        ...safe,
        settings: {
          ...safe.settings,
          ...withDefaultInvoiceFrom(safe.settings),
        },
      };
    }
    applyingCloudRef.current = true;
    setState(safe);
    cloudVersionRef.current = version;
    syncedEventIdsRef.current = new Set(safe.events.map((e) => e.id));
    window.setTimeout(() => {
      applyingCloudRef.current = false;
    }, 0);
    if (safe.activeEventId) {
      saveLastEventId(safe.activeEventId);
    }
  }, []);

  const pullAndReconcile = useCallback(
    async (force = false): Promise<CloudFetchResult> => {
      let result: CloudFetchResult = {
        ok: true,
        snap: {
          state: stateRef.current,
          version: cloudVersionRef.current,
          updatedAt: new Date().toISOString(),
        },
      };
      await enqueueSync(async () => {
        if (!force && Date.now() < suppressPullUntilRef.current) {
          result = {
            ok: true,
            snap: {
              state: stateRef.current,
              version: cloudVersionRef.current,
              updatedAt: new Date().toISOString(),
            },
          };
          return;
        }
        const fetched = await fetchCloudState(stateRef.current.settings);
        if (!fetched.ok) {
          result = fetched;
          return;
        }
        const wasReady = cloudReadyRef.current;
        cloudReadyRef.current = true;
        const snap = fetched.snap;
        if (!force && snap.version <= cloudVersionRef.current && wasReady) {
          result = fetched;
          return;
        }
        const local = stateRef.current;
        const knownVersion = cloudVersionRef.current;
        const reconciled = reconcileCloudPull(
          local,
          snap,
          knownVersion,
          syncedEventIdsRef.current,
        );
        const merged = restoreFromBackupIfEmptier(reconciled.state);
        const shouldPush =
          reconciled.shouldPush ||
          stateRichness(merged) > stateRichness(snap.state);
        const version = reconciled.version;
        applyMergedCloud(merged, version);
        if (shouldPush || !wasReady) {
          const pushed = await pushCloudState(merged, version);
          if (pushed.ok) {
            cloudVersionRef.current = pushed.version;
            syncedEventIdsRef.current = new Set(
              merged.events.map((e) => e.id),
            );
          } else if (force) {
            result = { ok: false, error: pushed.error };
            return;
          }
        }
        result = fetched;
      });
      // Mutation inside enqueueSync is invisible to control-flow narrowing.
      return result as CloudFetchResult;
    },
    [applyMergedCloud, enqueueSync],
  );

  const syncNow = useCallback(async () => {
    setMessage("Refreshing shared hours…");
    const result = await pullAndReconcile(true);
    if (!result.ok) {
      setMessage(syncErrorMessage(result.error));
      return;
    }
    const days = result.snap.state.events.reduce(
      (n, e) => n + (e.days?.length ?? 0),
      0,
    );
    setMessage(
      `Up to date — v${result.snap.version}, ${result.snap.state.events.length} event(s), ${days} day(s).`,
    );
  }, [pullAndReconcile]);

  // Shared cloud vault: auto pull/push while signed in — no Sync tap required.
  useEffect(() => {
    let cancelled = false;
    cloudReadyRef.current = false;

    const connect = (force: boolean) => {
      void (async () => {
        const result = await pullAndReconcile(force);
        if (cancelled) return;
        if (!result.ok && force) {
          setMessage(syncErrorMessage(result.error));
        }
      })();
    };

    connect(true);

    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      // Force pull on focus so PC picks up a phone clock-in right away.
      connect(true);
    };
    // Faster poll while a timer is live (~1s) so the other device catches
    // clock-in quickly; otherwise ~2s (was 3s).
    let lastPollAt = 0;
    const pollId = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const live = anyDayRunning(stateRef.current.events);
      const gap = live ? 1_000 : 2_000;
      const t = Date.now();
      if (t - lastPollAt < gap) return;
      lastPollAt = t;
      connect(false);
    }, 500);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pageshow", onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [pullAndReconcile]);

  /**
   * Push ASAP. Pull+merge first so a lagging device cannot overwrite a newer
   * vault from the other phone/desktop (settingsAt / metaAt / clocks).
   */
  const cloudPullSuppressed = useCallback(
    () => Date.now() < suppressPullUntilRef.current,
    [],
  );

  const flushCloudNow = useCallback(async () => {
    if (!cloudReadyRef.current) return;
    if (pushTimerRef.current) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    await enqueueSync(async () => {
      if (applyingCloudRef.current) return;
      const skipPull = cloudPullSuppressed();
      if (!skipPull) {
        const fetched = await fetchCloudState(stateRef.current.settings);
        if (fetched.ok) {
          const reconciled = reconcileCloudPull(
            stateRef.current,
            fetched.snap,
            cloudVersionRef.current,
            syncedEventIdsRef.current,
          );
          const merged = restoreFromBackupIfEmptier(reconciled.state);
          applyingCloudRef.current = true;
          stateRef.current = merged;
          setState(merged);
          cloudVersionRef.current = reconciled.version;
          syncedEventIdsRef.current = new Set(merged.events.map((e) => e.id));
          window.setTimeout(() => {
            applyingCloudRef.current = false;
          }, 0);
        }
      }
      const pushed = await pushCloudState(
        stateRef.current,
        cloudVersionRef.current,
      );
      if (pushed.ok) {
        cloudVersionRef.current = pushed.version;
        syncedEventIdsRef.current = new Set(
          stateRef.current.events.map((e) => e.id),
        );
      }
    });
  }, [cloudPullSuppressed, enqueueSync]);

  // Push local edits to the shared store (debounced).
  useEffect(() => {
    if (!cloudReadyRef.current || applyingCloudRef.current) return;
    if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
    pushTimerRef.current = window.setTimeout(() => {
      void enqueueSync(async () => {
        if (applyingCloudRef.current) return;
        const pushed = await pushCloudState(
          stateRef.current,
          cloudVersionRef.current,
        );
        if (pushed.ok) {
          cloudVersionRef.current = pushed.version;
          syncedEventIdsRef.current = new Set(
            stateRef.current.events.map((e) => e.id),
          );
        } else if (!cloudPullSuppressed()) {
          // Stale version / network: pull-merge then retry once.
          const fetched = await fetchCloudState(stateRef.current.settings);
          if (!fetched.ok) return;
          const reconciled = reconcileCloudPull(
            stateRef.current,
            fetched.snap,
            cloudVersionRef.current,
            syncedEventIdsRef.current,
          );
          const merged = restoreFromBackupIfEmptier(reconciled.state);
          applyingCloudRef.current = true;
          stateRef.current = merged;
          setState(merged);
          cloudVersionRef.current = reconciled.version;
          window.setTimeout(() => {
            applyingCloudRef.current = false;
          }, 0);
          const again = await pushCloudState(merged, reconciled.version);
          if (again.ok) {
            cloudVersionRef.current = again.version;
            syncedEventIdsRef.current = new Set(
              merged.events.map((e) => e.id),
            );
          }
        }
      });
    }, 400);
    return () => {
      if (pushTimerRef.current) window.clearTimeout(pushTimerRef.current);
    };
  }, [state, cloudPullSuppressed, enqueueSync]);

  // Flush live timer before the phone backgrounds / tab closes.
  useEffect(() => {
    const flush = () => {
      if (!cloudReadyRef.current) return;
      void flushCloudNow();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
    };
  }, [flushCloudNow]);

  const activeEvent = useMemo(
    () => state.events.find((e) => e.id === state.activeEventId) ?? null,
    [state.events, state.activeEventId],
  );

  const activeDay = useMemo(() => {
    if (!activeEvent || !state.activeDayId) return null;
    return activeEvent.days.find((d) => d.id === state.activeDayId) ?? null;
  }, [activeEvent, state.activeDayId]);

  const weekEvents = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return state.events.filter((e) =>
      e.days.some((d) => d.startedAt && new Date(d.startedAt) >= start),
    );
  }, [state.events]);

  const createEvent = useCallback(
    (name: string, place?: EventPlaceInput | null): HourEvent => {
      const prev = stateRef.current;
      const days = makeDays(1);
      const event: HourEvent = {
        id: newEventId(),
        name: name.trim() || "Untitled event",
        workplaceName: place?.name || "Workplace",
        workplaceAddress: place?.address || null,
        workplaceLat:
          place && Number.isFinite(place.lat) ? place.lat : null,
        workplaceLng:
          place && Number.isFinite(place.lng) ? place.lng : null,
        workplaceTimeZone: place?.timeZone || null,
        workplaceRadiusMeters: prev.settings.workplace.radiusMeters,
        days,
        activeDayId: days[0]!.id,
        placeholderSyncedAt: null,
        metaAt: new Date().toISOString(),
      };
      const deletedEventIds = { ...(prev.deletedEventIds || {}) };
      delete deletedEventIds[event.id];
      setState({
        ...prev,
        events: [event, ...prev.events],
        deletedEventIds,
      });
      setMessage(
        place?.address
          ? `Created “${event.name}” in ${place.address.split(",")[0]} — pick calendar dates next`
          : `Created “${event.name}” — pick calendar dates to add a planned block (no times), then clock each day`,
      );
      return event;
    },
    [],
  );

  const setEventDayCount = useCallback((eventId: string, count: number) => {
    setState((prev) => {
      const event = prev.events.find((e) => e.id === eventId);
      if (!event) return prev;
      const days = makeDays(count, event.days);
      const activeDayId =
        days.find((d) => d.id === event.activeDayId)?.id ?? days[0]?.id ?? null;
      return {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId ? { ...e, days, activeDayId } : e,
        ),
        activeDayId:
          prev.activeEventId === eventId &&
          prev.activeDayId &&
          !days.some((d) => d.id === prev.activeDayId)
            ? null
            : prev.activeDayId,
      };
    });
  }, []);

  const applyEventDays = useCallback(
    (
      eventId: string,
      days: ReturnType<typeof makeDaysFromRange>,
      rangeStart: string,
      rangeEnd: string,
      message: string,
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      if (!event) return;
      const activeDayId =
        days.find((d) => d.id === event.activeDayId)?.id ??
        days[0]?.id ??
        null;
      const kept = new Set(days.map((d) => d.id));
      const droppedAt = new Date().toISOString();
      const deletedDayIds = { ...(event.deletedDayIds || {}) };
      for (const day of event.days) {
        if (!kept.has(day.id)) deletedDayIds[day.id] = droppedAt;
      }

      let nextEvent: HourEvent = {
        ...event,
        days,
        rangeStart,
        rangeEnd,
        activeDayId,
        deletedDayIds,
        metaAt: droppedAt,
      };

      let opened = false;
      const phoneSafe = shouldUseCalendarSheet();
      // Phone: never auto-open Google on Build days (was blanking/stealing the tab).
      if (prev.settings.autoAddToCalendar && !phoneSafe) {
        opened = openGooglePlaceholder(nextEvent) || opened;
      }
      if (prev.settings.autoDownloadIcs) {
        opened = downloadPlaceholderIcs(nextEvent) || opened;
      }
      if (opened) {
        nextEvent = {
          ...nextEvent,
          placeholderSyncedAt: new Date().toISOString(),
        };
        setMessage(
          `${message} — planned calendar block added (no times). When each day finishes, hours are added.`,
        );
      } else if (prev.settings.autoAddToCalendar && phoneSafe) {
        setMessage(
          `${message} — on phone, use Add to calendar on each finished day (keeps hawerz open)`,
        );
      } else if (prev.settings.autoAddToCalendar) {
        setPendingCalendar(null);
        setMessage(`${message} — allow popups to add the planned calendar block`);
      } else {
        setMessage(message);
      }

      const next = {
        ...prev,
        events: prev.events.map((e) => (e.id === eventId ? nextEvent : e)),
        activeDayId:
          prev.activeEventId === eventId &&
          prev.activeDayId &&
          !days.some((d) => d.id === prev.activeDayId)
            ? null
            : prev.activeDayId,
      };
      stateRef.current = next;
      setState(next);
      saveState(next);
      saveBackupState(next);
    },
    [],
  );

  const setEventDateRange = useCallback(
    (eventId: string, startIso: string, endIso: string) => {
      const event = stateRef.current.events.find((e) => e.id === eventId);
      if (!event) return;
      const days = makeDaysFromRange(startIso, endIso, event.days);
      applyEventDays(
        eventId,
        days,
        startIso,
        endIso,
        `Built ${days.length} day${days.length === 1 ? "" : "s"} from ${startIso} → ${endIso}`,
      );
    },
    [applyEventDays],
  );

  const setEventPickedDays = useCallback(
    (eventId: string, dates: string[]) => {
      const event = stateRef.current.events.find((e) => e.id === eventId);
      if (!event) return;
      const days = makeDaysFromDates(dates, event.days);
      const sorted = days
        .map((d) => d.calendarDate)
        .filter((d): d is string => Boolean(d))
        .sort();
      const startIso = sorted[0];
      const endIso = sorted[sorted.length - 1];
      if (!startIso || !endIso) return;
      applyEventDays(
        eventId,
        days,
        startIso,
        endIso,
        `Built ${days.length} selected day${days.length === 1 ? "" : "s"}`,
      );
    },
    [applyEventDays],
  );

  const renameDay = useCallback(
    (eventId: string, dayId: string, name: string) => {
      // Stamp labelsAt so vault merge prefers this rename over a richer
      // clock copy on the other device. Callers commit on blur (not each key).
      const prev = stateRef.current;
      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, {
                name,
                labelsAt: new Date().toISOString(),
              })
            : e,
        ),
      };
      stateRef.current = next;
      setState(next);
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  /**
   * Remove a day row from an event. Tombstone keeps dual-device merge from
   * resurrecting it. Does not touch settings / telegramChatId.
   */
  const deleteDay = useCallback(
    (eventId: string, dayId: string) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      if (!event) return;
      if (event.days.length <= 1) {
        setMessage("Can’t remove the last day — delete the event instead");
        return;
      }
      if (!event.days.some((d) => d.id === dayId)) return;

      const deletedAt = new Date().toISOString();
      const deletedDayIds = {
        ...(event.deletedDayIds || {}),
        [dayId]: deletedAt,
      };
      const days = event.days.filter((d) => d.id !== dayId);
      const nextEvent: HourEvent = {
        ...event,
        days,
        deletedDayIds,
        activeDayId:
          event.activeDayId === dayId
            ? days[0]?.id ?? null
            : event.activeDayId || null,
        // Structural edit — stamp metaAt so peers see this event revision.
        metaAt: deletedAt,
      };
      const next: AppState = {
        ...prev,
        events: prev.events.map((e) => (e.id === eventId ? nextEvent : e)),
        activeDayId:
          prev.activeEventId === eventId && prev.activeDayId === dayId
            ? nextEvent.activeDayId ?? null
            : prev.activeDayId,
      };
      stateRef.current = next;
      setState(next);
      // Persist before flush so pull→restoreFromBackupIfEmptier cannot resurrect
      // the day from a richer pre-delete backup while cloud still has it.
      saveState(next);
      saveBackupState(next);
      setPendingCalendar((cur) =>
        cur?.eventId === eventId && cur?.dayId === dayId ? null : cur,
      );
      setCalendarOffer((cur) =>
        cur?.eventId === eventId && cur?.dayId === dayId ? null : cur,
      );
      setPendingHourAlert((cur) =>
        cur?.eventId === eventId && cur?.dayId === dayId ? null : cur,
      );
      suppressPullUntilRef.current = Date.now() + 5_000;
      void flushCloudNow();
      setMessage("Day removed — gone on phone and desktop");
    },
    [flushCloudNow],
  );

  const setDayTravel = useCallback(
    (
      eventId: string,
      dayId: string,
      flags: {
        flyIn?: boolean;
        flyOut?: boolean;
        show?: boolean;
        prep?: boolean;
        loadOut?: boolean;
      },
    ) => {
      const prev = stateRef.current;
      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, {
                ...flags,
                labelsAt: new Date().toISOString(),
              })
            : e,
        ),
      };
      stateRef.current = next;
      setState(next);
      // Immediate push so phone↔desktop tags do not wait on debounce / poll.
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  const setDayBilling = useCallback(
    (
      eventId: string,
      dayId: string,
      patch: { workType?: "virtual" | "onsite"; payer?: "acolad" | "tony" },
    ) => {
      const prev = stateRef.current;
      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, {
                ...patch,
                ...(patch.workType === "virtual" ? { payer: "acolad" } : {}),
                labelsAt: new Date().toISOString(),
              })
            : e,
        ),
      };
      stateRef.current = next;
      setState(next);
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  const setDayBillingChoices = useCallback(
    (eventId: string, dayId: string, choices: DayBillingChoice[]) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day) return;
      const nextChoices = normalizeBillingChoices(choices);
      if (nextChoices.length === 0) return;
      const stamp = new Date().toISOString();
      const expandedEventTypes = normalizeBillingChoices([
        ...eventBillingChoices(event),
        ...nextChoices,
      ]);
      const next = {
        ...prev,
        events: prev.events.map((e) => {
          if (e.id !== eventId) return e;
          const days = e.days.map((d) =>
            d.id === dayId
              ? {
                  ...d,
                  ...dayChoicesPatch(day, nextChoices),
                  labelsAt: stamp,
                }
              : d,
          );
          return {
            ...e,
            days,
            eventTypes:
              expandedEventTypes.length > 0 ? expandedEventTypes : e.eventTypes,
            eventTypesAt: stamp,
          };
        }),
      };
      stateRef.current = next;
      setState(next);
      saveState(next);
      saveBackupState(next);
      suppressPullUntilRef.current = Date.now() + 20_000;
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  const setDayExtraClock = useCallback(
    (
      eventId: string,
      dayId: string,
      choice: DayBillingChoice,
      startedAt: string | null,
      endedAt: string | null,
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day) return;
      const clocks = normalizeExtraClocks(day.extraClocks).filter(
        (row) => row.choice !== choice,
      );
      clocks.push({ choice, startedAt, endedAt });
      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, {
                extraClocks: clocks,
                labelsAt: new Date().toISOString(),
              })
            : e,
        ),
      };
      stateRef.current = next;
      setState(next);
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  const setEventTypes = useCallback(
    (eventId: string, types: DayBillingChoice[]) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      if (!event) return;
      const requested = normalizeBillingChoices(types);
      const locked = eventBillingChoices(event).filter((choice) =>
        eventTypeHasClockedHours(event, choice),
      );
      const nextTypes = normalizeBillingChoices([...requested, ...locked]);
      if (nextTypes.length === 0) return;
      const stamp = new Date().toISOString();
      const days = event.days.map((day) => {
        const clocked = Boolean(
          day.startedAt ||
            normalizeExtraClocks(day.extraClocks).some((row) => row.startedAt),
        );
        if (nextTypes.length === 1 && !clocked) {
          return {
            ...day,
            ...dayChoicesPatch(day, nextTypes),
            labelsAt: stamp,
          };
        }
        if (nextTypes.length > 1 && !clocked) {
          const current = dayBillingChoices(day);
          const allowed = current.filter((choice) => nextTypes.includes(choice));
          if (allowed.length === 0) {
            return {
              ...day,
              ...dayChoicesPatch(day, [nextTypes[0]!]),
              labelsAt: stamp,
            };
          }
          if (allowed.length < current.length) {
            return {
              ...day,
              ...dayChoicesPatch(day, allowed),
              labelsAt: stamp,
            };
          }
        }
        return day;
      });
      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? {
                ...e,
                days,
                eventTypes: nextTypes,
                eventTypesAt: stamp,
              }
            : e,
        ),
      };
      stateRef.current = next;
      setState(next);
      saveState(next);
      saveBackupState(next);
      suppressPullUntilRef.current = Date.now() + 20_000;
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  const toggleEventType = useCallback(
    (eventId: string, choice: DayBillingChoice) => {
      const event = stateRef.current.events.find((e) => e.id === eventId);
      if (!event) return;
      setEventTypes(eventId, toggleBillingChoice(eventBillingChoices(event), choice));
    },
    [setEventTypes],
  );

  const setDayInvoiceRate = useCallback(
    (eventId: string, dayId: string, rate: number | null) => {
      setState((prev) => ({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, { invoiceRate: rate })
            : e,
        ),
      }));
    },
    [],
  );

  const setEventInvoiceExpenses = useCallback(
    (
      eventId: string,
      expenses: Array<{ id: string; label: string; amount: number }>,
    ) => {
      setState((prev) => ({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId ? { ...e, invoiceExpenses: expenses } : e,
        ),
      }));
    },
    [],
  );

  const deleteEventProjectManagement = useCallback((eventId: string) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId
          ? {
              ...e,
              projectManagementDeletedAt:
                e.projectManagementDeletedAt || new Date().toISOString(),
            }
          : e,
      ),
    }));
  }, []);

  const selectDay = useCallback((eventId: string, dayId: string | null) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId ? { ...e, activeDayId: dayId } : e,
      ),
      // Keep global active day in sync when collapsing/expanding this event.
      activeDayId:
        prev.activeEventId === eventId ? dayId : prev.activeDayId,
    }));
  }, []);

  const startClock = useCallback(
    (
      eventId: string,
      dayId: string,
      opts: {
        startedAt?: string;
        scheduledEndAt?: string | null;
        source?: EventDay["source"];
      } = {},
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day) return;
      if (dayPhase(day) === "finished") {
        setMessage("This day already finished");
        return;
      }
      if (dayPhase(day) === "running") {
        setMessage("This day is already clocking");
        return;
      }
      if (prev.activeEventId && prev.activeDayId) {
        const otherRunning =
          prev.activeEventId !== eventId || prev.activeDayId !== dayId;
        if (otherRunning) {
          setMessage("Stop the other running day clock first");
          return;
        }
      }

      const startedAt = opts.startedAt ?? new Date().toISOString();
      const scheduledEndAt =
        opts.scheduledEndAt !== undefined
          ? opts.scheduledEndAt
          : (day.scheduledEndAt ?? null);
      const nextDay: EventDay = {
        ...day,
        startedAt,
        endedAt: null,
        scheduledStartAt: null,
        scheduledEndAt,
        source: opts.source ?? "manual",
        alertedHours: [],
        resetAt: null,
        holdOpen: false,
      };

      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? {
                ...patchDay(e, dayId, nextDay),
                activeDayId: dayId,
              }
            : e,
        ),
        activeEventId: eventId,
        activeDayId: dayId,
      };
      stateRef.current = next;
      setState(next);
      const endHint = scheduledEndAt
        ? ` — auto-closes at ${new Date(scheduledEndAt).toLocaleString()}`
        : "";
      setMessage(`Clock started for “${event.name} / ${day.name}”${endHint}`);
      // Push immediately so desktop sees the live timer without waiting.
      void (async () => {
        // Wait briefly for cloudReady if sign-in just finished.
        for (let i = 0; i < 20 && !cloudReadyRef.current; i++) {
          await new Promise((r) => window.setTimeout(r, 150));
        }
        await flushCloudNow();
      })();
    },
    [flushCloudNow],
  );

  /**
   * Re-open a finished day (often auto-closed at the planned end) and keep
   * counting from the original start until an explicit Clock out. Clears the
   * old scheduled end so flushDueSchedules cannot snap it shut again.
   */
  const resumeClock = useCallback(
    (eventId: string, dayId: string) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day) return;
      if (dayPhase(day) !== "finished" || !day.startedAt) {
        setMessage("Resume is for a finished day that still has a clock-in");
        return;
      }
      if (anyDayRunning(prev.events)) {
        setMessage("Stop the other running day clock first");
        return;
      }

      const nextDay: EventDay = {
        ...day,
        endedAt: null,
        scheduledStartAt: null,
        scheduledEndAt: null,
        calendarSyncedAt: null,
        holdOpen: true,
        source: "manual",
        resetAt: null,
      };
      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? {
                ...patchDay(e, dayId, nextDay),
                activeDayId: dayId,
              }
            : e,
        ),
        activeEventId: eventId,
        activeDayId: dayId,
      };
      stateRef.current = next;
      setState(next);
      setPendingCalendar((cur) =>
        cur?.eventId === eventId && cur.dayId === dayId ? null : cur,
      );
      setMessage(
        `Resumed “${event.name} / ${day.name}” — running until you Clock out (planned auto-end ignored)`,
      );
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  const stopClock = useCallback(
    (
      eventId: string,
      dayId: string,
      opts: {
        endedAt?: string;
        source?: EventDay["source"];
        allowPopup?: boolean;
      } = {},
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day?.startedAt || day.endedAt) return;

      const finished: EventDay = {
        ...day,
        endedAt: opts.endedAt ?? new Date().toISOString(),
        scheduledStartAt: null,
        scheduledEndAt: null,
        holdOpen: false,
        // Always "manual" so sync knows this is a real Clock out — not a
        // stale auto-stop that used to kill the live timer on the other phone.
        source: opts.source ?? "manual",
      };

      const { day: synced, opened } = applyCalendarSync(
        event,
        finished,
        prev.settings,
        { allowPopup: opts.allowPopup ?? true },
      );

      if (!opened && prev.settings.autoAddToCalendar) {
        setPendingCalendar({ eventId, dayId });
        setMessage(
          `Stopped “${event.name} / ${day.name}” — tap Add to calendar to save timed hours`,
        );
      } else if (opened) {
        setPendingCalendar(null);
        setMessage(
          `Stopped “${event.name} / ${day.name}” — calendar updated with timed hours`,
        );
      } else {
        setPendingCalendar(null);
        setMessage(`Stopped “${event.name} / ${day.name}” — hours counted`);
      }

      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId ? patchDay(e, dayId, synced) : e,
        ),
        activeEventId:
          prev.activeEventId === eventId && prev.activeDayId === dayId
            ? null
            : prev.activeEventId,
        activeDayId:
          prev.activeDayId === dayId ? null : prev.activeDayId,
      };
      stateRef.current = next;
      setState(next);
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  /** Enter a finished shift with start + end (past or any day). Counts + calendar. */
  const logManualHours = useCallback(
    (
      eventId: string,
      dayId: string,
      startIso: string,
      endIso: string,
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day) return;
      if (dayPhase(day) === "finished") {
        setMessage(
          "This day already finished — clear it first if you need a redo",
        );
        return;
      }
      if (dayPhase(day) === "running") {
        setMessage("Stop the live clock first, or use Clock out");
        return;
      }

      const start = new Date(startIso);
      let end = new Date(endIso);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        setMessage("Pick valid start and end times");
        return;
      }
      const rolled = ensureEndAfterStart(
        start,
        end,
        event.workplaceTimeZone || prev.settings.workplace.timeZone,
      );
      end = rolled.end;
      if (end.getTime() <= start.getTime()) {
        setMessage("End time must be after start time");
        return;
      }

      const finished: EventDay = {
        ...day,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: "picked",
        alertedHours: [],
      };

      const { day: synced, opened } = applyCalendarSync(
        event,
        finished,
        prev.settings,
        { allowPopup: true },
      );

      if (!opened && prev.settings.autoAddToCalendar) {
        setPendingCalendar({ eventId, dayId });
        setMessage(
          `Logged “${event.name} / ${day.name}” — tap Add to calendar for timed hours`,
        );
      } else if (opened) {
        setPendingCalendar(null);
        setMessage(
          `Logged “${event.name} / ${day.name}” — calendar updated with timed hours`,
        );
      } else {
        setPendingCalendar(null);
        setMessage(`Logged “${event.name} / ${day.name}” — hours counted`);
      }

      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId ? patchDay(e, dayId, synced) : e,
        ),
        activeEventId:
          prev.activeEventId === eventId && prev.activeDayId === dayId
            ? null
            : prev.activeEventId,
        activeDayId:
          prev.activeDayId === dayId ? null : prev.activeDayId,
      });
    },
    [],
  );

  /** Change clock-in on a live day (elapsed time recounts from the new start). */
  const adjustRunningStart = useCallback(
    (eventId: string, dayId: string, startIso: string) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day || dayPhase(day) !== "running" || !day.startedAt) {
        setMessage("Only a live day can adjust clock-in this way");
        return;
      }
      const start = new Date(startIso);
      if (Number.isNaN(start.getTime())) {
        setMessage("Pick a valid clock-in time");
        return;
      }
      if (start.getTime() > Date.now()) {
        setMessage("Clock-in can’t be in the future while the day is live");
        return;
      }
      if (day.scheduledEndAt) {
        const end = new Date(day.scheduledEndAt).getTime();
        if (!Number.isNaN(end) && end <= start.getTime()) {
          setMessage("Clock-in must be before the armed clock-out");
          return;
        }
      }
      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, {
                startedAt: start.toISOString(),
                source: "picked",
                alertedHours: [],
              })
            : e,
        ),
      });
      setMessage(
        `Clock-in updated for “${event.name} / ${day.name}” — timer recounts from there`,
      );
    },
    [],
  );

  const scheduleStart = useCallback(
    (eventId: string, dayId: string, whenIso: string) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day || dayPhase(day) !== "ready") return;
      const when = new Date(whenIso);
      if (Number.isNaN(when.getTime())) return;
      if (when.getTime() <= Date.now()) {
        startClock(eventId, dayId, {
          startedAt: when.toISOString(),
          source: "picked",
        });
        return;
      }
      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, {
                scheduledStartAt: when.toISOString(),
                source: "picked",
              })
            : e,
        ),
      });
      setMessage(
        `Will auto-start “${event.name} / ${day.name}” at ${when.toLocaleString()}`,
      );
    },
    [startClock],
  );

  const scheduleEnd = useCallback(
    (eventId: string, dayId: string, whenIso: string) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day || dayPhase(day) === "finished") return;
      const when = new Date(whenIso);
      if (Number.isNaN(when.getTime())) return;

      if (
        day.startedAt &&
        when.getTime() <= new Date(day.startedAt).getTime()
      ) {
        setMessage("Close time must be after the start time");
        return;
      }

      if (dayPhase(day) === "running" && when.getTime() <= Date.now()) {
        stopClock(eventId, dayId, {
          endedAt: when.toISOString(),
          source: "picked",
          allowPopup: true,
        });
        return;
      }

      // Ready day + past end + known start → finish the shift now
      if (
        dayPhase(day) === "ready" &&
        when.getTime() <= Date.now() &&
        day.scheduledStartAt &&
        new Date(day.scheduledStartAt).getTime() < when.getTime()
      ) {
        logManualHours(
          eventId,
          dayId,
          day.scheduledStartAt,
          when.toISOString(),
        );
        return;
      }

      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, { scheduledEndAt: when.toISOString() })
            : e,
        ),
      });
      if (dayPhase(day) === "ready" && when.getTime() <= Date.now()) {
        setMessage(
          `Close time saved — also set clock-in, then use Count hours`,
        );
      } else {
        setMessage(
          `Will auto-close “${event.name} / ${day.name}” at ${when.toLocaleString()}`,
        );
      }
    },
    [stopClock, logManualHours],
  );

  /**
   * Arm auto start (required) + optional auto end for a ready day.
   * When that clock-in time is reached — or as soon as you reopen after —
   * the day starts automatically.
   */
  const scheduleShift = useCallback(
    (
      eventId: string,
      dayId: string,
      startIso: string,
      endIso?: string | null,
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day || dayPhase(day) !== "ready") return;

      const start = new Date(startIso);
      if (Number.isNaN(start.getTime())) return;

      const end =
        endIso && endIso.trim()
          ? new Date(endIso)
          : null;
      if (end && Number.isNaN(end.getTime())) return;
      if (end && end.getTime() <= start.getTime()) {
        setMessage("Clock out must be after clock in");
        return;
      }

      const nowMs = Date.now();
      // Fully in the past with an end → log finished hours
      if (end && end.getTime() <= nowMs) {
        logManualHours(eventId, dayId, start.toISOString(), end.toISOString());
        return;
      }
      // Start already due → start now (keep auto end if set)
      if (start.getTime() <= nowMs) {
        startClock(eventId, dayId, {
          startedAt: start.toISOString(),
          source: "picked",
          scheduledEndAt: end ? end.toISOString() : null,
        });
        setMessage(
          end
            ? `Started now — will auto-close at ${end.toLocaleString()}`
            : `Started now (start time was already due)`,
        );
        return;
      }

      const next: AppState = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? patchDay(e, dayId, {
                scheduledStartAt: start.toISOString(),
                scheduledEndAt: end ? end.toISOString() : null,
                source: "picked",
              })
            : e,
        ),
      };
      stateRef.current = next;
      setState(next);
      setMessage(
        end
          ? `Will auto-start at ${start.toLocaleString()} and auto-close at ${end.toLocaleString()}`
          : `Will auto-start this day at ${start.toLocaleString()}`,
      );
    },
    [logManualHours, startClock],
  );

  const clearScheduledShift = useCallback((eventId: string, dayId: string) => {
    const prev = stateRef.current;
    const next: AppState = {
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId
          ? patchDay(e, dayId, {
              scheduledStartAt: null,
              scheduledEndAt: null,
            })
          : e,
      ),
    };
    stateRef.current = next;
    setState(next);
    setMessage("Cleared scheduled auto start / end");
  }, []);

  const clearScheduledEnd = useCallback((eventId: string, dayId: string) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId ? patchDay(e, dayId, { scheduledEndAt: null }) : e,
      ),
    }));
  }, []);

  /**
   * Apply every due auto-start / auto-end, including ones that passed while
   * the tab was backgrounded or the site was closed. Running clocks already
   * keep time via startedAt wall-clock — this just catches schedule edges.
   */
  const flushDueSchedules = useCallback(
    (opts: { allowPopup: boolean } = { allowPopup: false }) => {
      const nowMs = Date.now();
      let prev = stateRef.current;
      let acted = false;
      const notes: string[] = [];

      // Multi-pass: each start/stop mutates one day; keep going until quiet.
      for (let pass = 0; pass < 40; pass++) {
        let step: AppState | null = null;

        outer: for (const event of prev.events) {
          for (const day of event.days) {
            const phase = dayPhase(day);

            if (
              phase === "ready" &&
              day.scheduledStartAt &&
              day.scheduledEndAt &&
              new Date(day.scheduledStartAt).getTime() <= nowMs &&
              new Date(day.scheduledEndAt).getTime() <= nowMs &&
              new Date(day.scheduledEndAt).getTime() >
                new Date(day.scheduledStartAt).getTime()
            ) {
              const finished: EventDay = {
                ...day,
                startedAt: day.scheduledStartAt,
                endedAt: day.scheduledEndAt,
                scheduledStartAt: null,
                scheduledEndAt: null,
                holdOpen: false,
                source: "picked",
                alertedHours: [],
              };
              const { day: synced, opened } = applyCalendarSync(
                event,
                finished,
                prev.settings,
                { allowPopup: opts.allowPopup },
              );
              step = {
                ...prev,
                events: prev.events.map((e) =>
                  e.id === event.id ? patchDay(e, day.id, synced) : e,
                ),
                activeEventId:
                  prev.activeEventId === event.id ? null : prev.activeEventId,
                activeDayId:
                  prev.activeEventId === event.id &&
                  prev.activeDayId === day.id
                    ? null
                    : prev.activeDayId,
              };
              if (!opened && prev.settings.autoAddToCalendar) {
                setPendingCalendar({ eventId: event.id, dayId: day.id });
              }
              notes.push(
                `Caught up “${event.name} / ${day.name}” (ran while you were away)`,
              );
              break outer;
            }

            if (
              phase === "ready" &&
              day.scheduledStartAt &&
              new Date(day.scheduledStartAt).getTime() <= nowMs
            ) {
              // Never stack a second live clock — that caused Telegram pings for every day.
              if (anyDayRunning(prev.events)) {
                continue;
              }
              step = {
                ...prev,
                events: prev.events.map((e) =>
                  e.id === event.id
                    ? {
                        ...patchDay(e, day.id, {
                          startedAt: day.scheduledStartAt,
                          endedAt: null,
                          scheduledStartAt: null,
                          scheduledEndAt: day.scheduledEndAt ?? null,
                          source: "picked",
                          alertedHours: [],
                        }),
                        activeDayId: day.id,
                      }
                    : e,
                ),
                activeEventId: event.id,
                activeDayId: day.id,
              };
              notes.push(
                `Auto-started “${event.name} / ${day.name}” (schedule while away)`,
              );
              break outer;
            }

            if (phase === "running" && day.startedAt) {
              const due = autoStopDeadlineMs(day, event, {
                maxHours: prev.settings.autoStopMaxHours ?? 0,
                endOfDay: Boolean(prev.settings.autoStopAtEndOfDay),
              });
              if (due && due.at <= nowMs) {
                // source "auto" — sync must not let this kill a still-live clock
                // on the other device (was stopping Destiny days “for no reason”).
                if (day.holdOpen) continue;
                const finished: EventDay = {
                  ...day,
                  endedAt: new Date(due.at).toISOString(),
                  scheduledStartAt: null,
                  scheduledEndAt: null,
                  holdOpen: false,
                  source: "auto",
                };
                const { day: synced, opened } = applyCalendarSync(
                  event,
                  finished,
                  prev.settings,
                  { allowPopup: opts.allowPopup },
                );
                step = {
                  ...prev,
                  events: prev.events.map((e) =>
                    e.id === event.id ? patchDay(e, day.id, synced) : e,
                  ),
                  activeEventId:
                    prev.activeEventId === event.id
                      ? null
                      : prev.activeEventId,
                  activeDayId:
                    prev.activeEventId === event.id &&
                    prev.activeDayId === day.id
                      ? null
                      : prev.activeDayId,
                };
                if (!opened && prev.settings.autoAddToCalendar) {
                  setPendingCalendar({ eventId: event.id, dayId: day.id });
                }
                const why =
                  due.reason === "max"
                    ? `max ${prev.settings.autoStopMaxHours}h`
                    : due.reason === "endOfDay"
                      ? "end of day"
                      : "scheduled end";
                notes.push(
                  `Auto-closed “${event.name} / ${day.name}” (${why})`,
                );
                break outer;
              }
            }
          }
        }

        if (!step) break;
        prev = step;
        stateRef.current = step;
        acted = true;
      }

      if (acted) {
        setState(prev);
        if (notes.length) setMessage(notes[notes.length - 1]!);
      }
    },
    [],
  );

  /** Fire due hour milestones for the single live clock day only. */
  const flushHourAlerts = useCallback(() => {
    const prev = stateRef.current;
    const thresholds = prev.settings.hourAlertThresholds ?? [];
    if (!thresholds.length) return;

    const live = liveClockTarget(
      prev.events,
      prev.activeEventId,
      prev.activeDayId,
    );
    if (!live) return;

    const { event, day } = live;
    const nowMs = Date.now();
    const due = dueHourAlerts(day, thresholds, nowMs);
    if (!due.length) return;

    const token = prev.settings.telegramBotToken.trim();
    const chatId = prev.settings.telegramChatId.trim();
    const canTelegram = Boolean(
      prev.settings.telegramAlertsEnabled && chatId,
    );
    const nonce = newAlertNonce();

    // One Telegram ping for the highest crossed hour (not every day / every step).
    const hours = due[due.length - 1]!;
    const msg = milestoneMessage(event.name, day.name, hours);
    if (prev.settings.browserNotifications) {
      showBrowserNotification(
        msg.title,
        `${msg.body} Answer Yes or No in Telegram (or here).`,
      );
    }
    if (canTelegram) {
      const keepUrl = telegramDecisionUrl(
        "keep",
        event.id,
        day.id,
        hours,
        nonce,
      );
      const stopUrl = telegramDecisionUrl(
        "stop",
        event.id,
        day.id,
        hours,
        nonce,
      );
      // Vault must already hold chat id — stamp+push first (server ignores body.chatId).
      void (async () => {
        if (cloudReadyRef.current) {
          const vaultReady = await pushVaultForTelegramRef.current(chatId);
          if (!vaultReady.ok) return;
        }
        await sendTelegramMessage(token, chatId, msg.telegram, {
          keepUrl,
          stopUrl,
        });
      })();
    }

    const alertedHours = [...(day.alertedHours ?? []), ...due];
    const next: AppState = {
      ...prev,
      events: prev.events.map((e) =>
        e.id === event.id
          ? patchDay(e, day.id, { alertedHours, alertNonce: nonce })
          : e,
      ),
    };
    stateRef.current = next;
    setState(next);
    setPendingHourAlert({
      eventId: event.id,
      dayId: day.id,
      eventName: event.name,
      dayName: day.name,
      hours,
    });
    setMessage(
      canTelegram
        ? `${hours}h in 1 min on “${day.name}” — Yes/No in Telegram (No stops this day)`
        : `${hours}h in 1 min on “${day.name}” — choose Yes (keep) or No (clock out)`,
    );
  }, []);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        flushDueSchedules({ allowPopup: false });
        flushHourAlerts();
      }
    };
    const id = window.setInterval(() => {
      flushDueSchedules({ allowPopup: false });
      flushHourAlerts();
    }, 1000);
    flushDueSchedules({ allowPopup: false });
    flushHourAlerts();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, [flushDueSchedules, flushHourAlerts]);

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const prev = stateRef.current;
      const nextSettings: AppSettings = {
        ...prev.settings,
        ...patch,
        workplace: patch.workplace
          ? { ...prev.settings.workplace, ...patch.workplace }
          : prev.settings.workplace,
        settingsAt: new Date().toISOString(),
      };
      if (
        patch.browserNotifications === true &&
        !prev.settings.browserNotifications
      ) {
        void ensureBrowserNotificationPermission();
      }
      const next = { ...prev, settings: nextSettings };
      stateRef.current = next;
      setState(next);
      void flushCloudNow();
    },
    [flushCloudNow],
  );

  /**
   * Server reads chat id from vault Settings only (ignores body.chatId).
   * Pull+merge, then re-stamp chat id with a fresh settingsAt and push so a
   * newer rate/settings write cannot leave the vault with a blank chat id.
   */
  const pushVaultForTelegram = useCallback(
    async (
      preferChatId?: string,
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      let outcome: { ok: true } | { ok: false; error: string } = { ok: true };
      await enqueueSync(async () => {
        const prefer = (preferChatId || "").trim();
        const fetched = await fetchCloudState(stateRef.current.settings);
        if (fetched.ok) {
          const reconciled = reconcileCloudPull(
            stateRef.current,
            fetched.snap,
            cloudVersionRef.current,
            syncedEventIdsRef.current,
          );
          const merged = restoreFromBackupIfEmptier(reconciled.state);
          applyingCloudRef.current = true;
          stateRef.current = merged;
          setState(merged);
          cloudVersionRef.current = reconciled.version;
          syncedEventIdsRef.current = new Set(merged.events.map((e) => e.id));
          window.setTimeout(() => {
            applyingCloudRef.current = false;
          }, 0);
          cloudReadyRef.current = true;
        } else {
          outcome = { ok: false, error: syncErrorMessage(fetched.error) };
          return;
        }
        const chat =
          prefer || stateRef.current.settings.telegramChatId.trim();
        if (chat) {
          const stamped = {
            ...stateRef.current,
            settings: {
              ...stateRef.current.settings,
              telegramChatId: chat,
              telegramAlertsEnabled: true,
              settingsAt: new Date().toISOString(),
            },
          };
          stateRef.current = stamped;
          setState(stamped);
        }
        const pushed = await pushCloudState(
          stateRef.current,
          cloudVersionRef.current,
        );
        if (!pushed.ok) {
          outcome = { ok: false, error: syncErrorMessage(pushed.error) };
          return;
        }
        cloudVersionRef.current = pushed.version;
        syncedEventIdsRef.current = new Set(
          stateRef.current.events.map((e) => e.id),
        );
        outcome = { ok: true };
      });
      return outcome;
    },
    [enqueueSync],
  );

  pushVaultForTelegramRef.current = pushVaultForTelegram;

  /** In-app Yes/No + Telegram message (when chat id is set). */
  const sendTelegramTest = useCallback(async () => {
    const s = stateRef.current.settings;
    const chatId = s.telegramChatId.trim();
    const token = s.telegramBotToken.trim();
    const hasTg = Boolean(chatId);

    // Ensure Cursor session + vault has chat id before Telegram
    // (server ignores body.chatId — only Settings in app_state counts).
    setMessage("Connecting…");
    const vaultReady = await pushVaultForTelegram(chatId);
    if (!vaultReady.ok) {
      setMessage(vaultReady.error);
      return;
    }

    let keepUrl: string | undefined;
    let stopUrl: string | undefined;
    let text =
      "🧪 hawerz · 10h test\n\n" +
      "Real alerts fire 1 minute before 10h (and 14h) with ✅ Yes / 🛑 No.";

    let prompt: {
      eventId: string;
      dayId: string;
      eventName: string;
      dayName: string;
      hours: number;
    } | null = null;

    const live = liveClockTarget(
      stateRef.current.events,
      stateRef.current.activeEventId,
      stateRef.current.activeDayId,
    );
    let nonce = "";
    if (live) {
      const { event, day } = live;
      nonce = newAlertNonce();
      keepUrl = telegramDecisionUrl("keep", event.id, day.id, 10, nonce);
      stopUrl = telegramDecisionUrl("stop", event.id, day.id, 10, nonce);
      text =
        `🧪 hawerz · live-day test\n` +
        `📍 “${event.name} / ${day.name}”\n\n` +
        `Tap ✅ Yes to keep going, or 🛑 No to clock out now.`;
      prompt = {
        eventId: event.id,
        dayId: day.id,
        eventName: event.name,
        dayName: day.name,
        hours: 10,
      };
      const next = {
        ...stateRef.current,
        events: stateRef.current.events.map((e) =>
          e.id === event.id
            ? patchDay(e, day.id, { alertNonce: nonce })
            : e,
        ),
        settings: {
          ...stateRef.current.settings,
          telegramAlertsEnabled: true,
          telegramChatId:
            chatId || stateRef.current.settings.telegramChatId,
        },
      };
      stateRef.current = next;
      setState(next);
      // Push nonce + chat id so vault matches before Telegram send.
      const again = await pushCloudState(next, cloudVersionRef.current);
      if (again.ok) cloudVersionRef.current = again.version;
    } else {
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, telegramAlertsEnabled: true },
      }));
    }

    if (prompt) setPendingHourAlert(prompt);

    if (!hasTg) {
      setMessage(
        prompt
          ? "On-screen Yes/No ready — add your numeric Telegram chat id in Settings"
          : "Add your numeric Telegram chat id in Settings, open the bot and tap Start",
      );
      return;
    }

    setMessage("Sending Telegram test…");
    const result = await sendTelegramMessage(token, chatId, text, {
      ...(keepUrl && stopUrl ? { keepUrl, stopUrl } : {}),
    });
    setMessage(
      result.ok
        ? prompt
          ? "Sent to Telegram — check your bot chat for Yes/No (also on screen)"
          : "Sent to Telegram — open your bot chat to confirm"
        : result.error ||
            "Telegram send failed — stay signed in, open the bot, tap Start, check chat id",
    );
  }, [pushVaultForTelegram]);

  /** Same as Telegram test: show Yes/No and message the chat. */
  const showHourAlertTest = useCallback(() => {
    sendTelegramTest();
  }, [sendTelegramTest]);

  /** Apply Yes/No from the in-app prompt or a Telegram deep link. */
  const handleTelegramDecision = useCallback(
    (
      action: "keep" | "stop",
      eventId: string,
      dayId: string,
      hours: number,
      nonce?: string | null,
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      const label = Number.isInteger(hours) ? `${hours}` : String(hours);
      const token = prev.settings.telegramBotToken.trim();
      const chatId = prev.settings.telegramChatId.trim();

      const replyTg = (text: string) => {
        if (chatId && prev.settings.telegramAlertsEnabled) {
          void sendTelegramMessage(token, chatId, text);
        }
      };

      setPendingHourAlert((cur) =>
        cur?.eventId === eventId && cur.dayId === dayId ? null : cur,
      );

      if (!event || !day) {
        setMessage("Couldn’t find that day on this phone");
        replyTg("⚠️ hawerz — couldn’t find that day on this phone.");
        return;
      }

      // Telegram links must carry the one-time nonce from the alert.
      if (nonce) {
        if (!day.alertNonce || day.alertNonce !== nonce) {
          setMessage("That Yes/No link is expired — wait for the next ping");
          replyTg(
            "⌛ hawerz — that Yes/No button expired. Wait for the next hour ping.",
          );
          return;
        }
        setState((cur) => ({
          ...cur,
          events: cur.events.map((e) =>
            e.id === eventId ? patchDay(e, dayId, { alertNonce: null }) : e,
          ),
        }));
      }

      if (action === "stop") {
        if (dayPhase(day) !== "running") {
          setMessage(`“${event.name} / ${day.name}” is not running anymore`);
          replyTg(
            `💤 hawerz — “${event.name} / ${day.name}” is already stopped.`,
          );
          return;
        }
        stopClock(eventId, dayId, { allowPopup: true });
        setMessage(
          `Clocked out from ${nonce ? "Telegram" : "app"} (${label}h) — “${event.name} / ${day.name}”`,
        );
        replyTg(
          `🛑 hawerz — clocked out “${event.name} / ${day.name}” at the ${label}h check.`,
        );
        return;
      }

      setMessage(
        `Yes — continuing past ${label}h (“${event.name} / ${day.name}”)`,
      );
      replyTg(
        `✅ hawerz — still clocking “${event.name} / ${day.name}” past ${label}h. Keep crushing it.`,
      );
    },
    [stopClock],
  );

  const clearPendingHourAlert = useCallback(() => {
    setPendingHourAlert(null);
  }, []);

  /** Pin the focused event’s place to the current GPS fix. */
  const pinEventPlaceHere = useCallback(async (eventId: string) => {
    try {
      const here = await readCurrentPosition();
      setFix(here);
      let address = "Current location";
      let timeZone = "";
      let placeName = "Current location";
      try {
        const { reverseAddress, lookupTimeZone } = await import("@/lib/geocode");
        const [label, tz] = await Promise.all([
          reverseAddress(here.lat, here.lng),
          lookupTimeZone(here.lat, here.lng),
        ]);
        if (label) {
          address = label;
          placeName = label.split(",")[0]?.trim() || label;
        }
        if (tz) timeZone = tz;
      } catch {
        /* keep fallbacks */
      }
      const prev = stateRef.current;
      const next = {
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? {
                ...e,
                workplaceName: placeName,
                workplaceAddress: address,
                workplaceLat: here.lat,
                workplaceLng: here.lng,
                workplaceTimeZone: timeZone || e.workplaceTimeZone || null,
                metaAt: new Date().toISOString(),
              }
            : e,
        ),
      };
      stateRef.current = next;
      setState(next);
      void flushCloudNow();
      setMessage(
        timeZone
          ? `Event place pinned — times use ${timeZone}`
          : "Event place pinned to your current location",
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Location failed");
    }
  }, [flushCloudNow]);

  const deleteEvent = useCallback((id: string) => {
    if (loadLastEventId() === id) saveLastEventId(null);
    setPendingCalendar((cur) => (cur?.eventId === id ? null : cur));
    setCalendarOffer((cur) => (cur?.eventId === id ? null : cur));
    // Block background pulls while we flush the delete to cloud.
    suppressPullUntilRef.current = Date.now() + 8_000;
    if (pushTimerRef.current) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    setState((prev) => {
      const deletedAt = new Date().toISOString();
      const next = {
        ...prev,
        events: prev.events.filter((e) => e.id !== id),
        activeEventId: prev.activeEventId === id ? null : prev.activeEventId,
        activeDayId: prev.activeEventId === id ? null : prev.activeDayId,
        deletedEventIds: {
          ...(prev.deletedEventIds || {}),
          [id]: deletedAt,
        },
      };
      // Keep ref current so a create during this push is not wiped by a stale snapshot.
      stateRef.current = next;
      void (async () => {
        // Coalesce quick follow-up creates before upload.
        await new Promise((r) => window.setTimeout(r, 120));
        const latest = {
          ...stateRef.current,
          events: stateRef.current.events.filter((e) => e.id !== id),
          deletedEventIds: {
            ...(stateRef.current.deletedEventIds || {}),
            [id]:
              stateRef.current.deletedEventIds?.[id] || deletedAt,
          },
        };
        stateRef.current = latest;
        const pushed = await pushCloudState(latest, cloudVersionRef.current);
        if (pushed.ok) {
          cloudVersionRef.current = pushed.version;
          syncedEventIdsRef.current = new Set(
            stateRef.current.events.map((e) => e.id),
          );
          // If something else changed mid-flight, push again with latest.
          if (
            stateRef.current.events.length !== latest.events.length ||
            stateRef.current.events.some(
              (e, i) => e.id !== latest.events[i]?.id,
            )
          ) {
            const again = await pushCloudState(
              stateRef.current,
              cloudVersionRef.current,
            );
            if (again.ok) {
              cloudVersionRef.current = again.version;
              syncedEventIdsRef.current = new Set(
                stateRef.current.events.map((e) => e.id),
              );
            }
          }
          suppressPullUntilRef.current = Date.now() + 3_000;
          setMessage("Event deleted — gone on phone and desktop");
        } else {
          setMessage(
            `Deleted locally — cloud upload failed (${pushed.error}). Will retry automatically.`,
          );
        }
      })();
      return next;
    });
  }, []);

  const pushDayToCalendar = useCallback((eventId: string, dayId: string) => {
    const prev = stateRef.current;
    const event = prev.events.find((e) => e.id === eventId);
    const day = event?.days.find((d) => d.id === dayId);
    if (!event || !day?.startedAt || !day.endedAt) return;

    const replacing = Boolean(day.calendarSyncedAt);
    setPendingCalendar((cur) =>
      cur?.eventId === eventId && cur.dayId === dayId ? null : cur,
    );

    // Phone / PWA: show chooser with a real Google <a> + .ics — never window.open.
    if (shouldUseCalendarSheet()) {
      setCalendarOffer({ eventId, dayId, replacing });
      setMessage(null);
      return;
    }

    const { day: synced } = applyCalendarSync(
      event,
      day,
      { ...prev.settings, autoAddToCalendar: true },
      { allowPopup: true, replacePrevious: replacing },
    );

    setState({
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId ? patchDay(e, dayId, synced) : e,
      ),
    });
    setMessage(
      replacing
        ? "Cancelled previous .ics entry and opened updated timed hours — delete any old Google web event on that day if it remains"
        : "Opened Google Calendar with this day’s timed hours",
    );
  }, []);

  const confirmCalendarOffer = useCallback(
    (via: "google" | "ics" | "copy") => {
      const offer = calendarOffer;
      if (!offer) return;
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === offer.eventId);
      const day = event?.days.find((d) => d.id === offer.dayId);
      if (!event || !day?.startedAt || !day.endedAt) {
        setCalendarOffer(null);
        return;
      }

      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === offer.eventId
            ? patchDay(e, offer.dayId, {
                calendarSyncedAt: new Date().toISOString(),
              })
            : e,
        ),
      });
      setCalendarOffer(null);
      setMessage(
        via === "ics"
          ? "Calendar .ics ready — open it in Calendar / Outlook"
          : via === "copy"
            ? "Google Calendar link copied — paste in Safari to finish"
            : "Opened Google Calendar with this day’s timed hours",
      );
    },
    [calendarOffer],
  );

  const dismissCalendarOffer = useCallback(() => {
    setCalendarOffer(null);
  }, []);

  /** Edit a finished day’s clock times, recount, and replace calendar entry. */
  const updateFinishedHours = useCallback(
    (
      eventId: string,
      dayId: string,
      startIso: string,
      endIso: string,
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      const day = event?.days.find((d) => d.id === dayId);
      if (!event || !day || dayPhase(day) !== "finished") {
        setMessage("Only finished days can be edited this way");
        return;
      }
      const start = new Date(startIso);
      let end = new Date(endIso);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        setMessage("Pick valid start and end times");
        return;
      }
      const rolled = ensureEndAfterStart(
        start,
        end,
        event.workplaceTimeZone || prev.settings.workplace.timeZone,
      );
      end = rolled.end;
      if (end.getTime() <= start.getTime()) {
        setMessage("End time must be after start time");
        return;
      }

      const previousForCancel: EventDay = { ...day };
      const updated: EventDay = {
        ...day,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: "picked",
      };

      // Cancel old calendar artifact using previous times/UID.
      if (previousForCancel.calendarSyncedAt) {
        downloadCancelIcs(event, previousForCancel);
        // Skip Google day view on mobile — it blanks the installed PWA.
        if (!shouldAvoidWindowOpen()) {
          openGoogleDayView(
            previousForCancel.calendarDate ||
              previousForCancel.startedAt?.slice(0, 10),
          );
        }
      }

      const { day: synced, opened } = applyCalendarSync(
        event,
        updated,
        prev.settings,
        { allowPopup: true, replacePrevious: false },
      );
      // Always offer ICS replace after edit (skip if mobile path already did).
      if (!shouldAvoidWindowOpen()) {
        downloadIcs(event, synced);
      }

      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId ? patchDay(e, dayId, synced) : e,
        ),
      });
      setPendingCalendar(
        !opened && prev.settings.autoAddToCalendar
          ? { eventId, dayId }
          : null,
      );
      setMessage(
        opened || prev.settings.autoAddToCalendar
          ? rolled.rolledOvernight
            ? "Hours updated (overnight to next morning) — calendar refreshed"
            : "Hours updated — previous .ics cancelled; confirm the new timed calendar event (remove any old Google web copy on that day)"
          : rolled.rolledOvernight
            ? "Hours updated — overnight shift counted into next morning"
            : "Hours updated",
      );
    },
    [],
  );

  /** Wipe finished hours so the day can be clocked again; cancel prior calendar .ics. */
  const clearFinishedDay = useCallback((eventId: string, dayId: string) => {
    const prev = stateRef.current;
    const event = prev.events.find((e) => e.id === eventId);
    const day = event?.days.find((d) => d.id === dayId);
    if (!event || !day || dayPhase(day) !== "finished") return;

    const hadCalendar = Boolean(day.calendarSyncedAt);
    // Phone: don't auto-open Google (clunky / steals tab). Cancel .ics only.
    if (hadCalendar) {
      downloadCancelIcs(event, day);
      if (!shouldUseCalendarSheet() && !shouldAvoidWindowOpen()) {
        openGoogleDayView(day.calendarDate || day.startedAt?.slice(0, 10));
      }
    }

    const resetAt = new Date().toISOString();
    const next = {
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId
          ? patchDay(e, dayId, {
              startedAt: null,
              endedAt: null,
              scheduledStartAt: null,
              scheduledEndAt: null,
              calendarSyncedAt: null,
              source: "manual",
              alertedHours: [],
              resetAt,
              holdOpen: false,
            })
          : e,
      ),
    };
    stateRef.current = next;
    setState(next);
    setPendingCalendar((cur) =>
      cur?.eventId === eventId && cur.dayId === dayId ? null : cur,
    );
    // Push immediately so reload / other device keep the clear.
    suppressPullUntilRef.current = Date.now() + 5_000;
    if (pushTimerRef.current) {
      window.clearTimeout(pushTimerRef.current);
      pushTimerRef.current = null;
    }
    void (async () => {
      const pushed = await pushCloudState(
        stateRef.current,
        cloudVersionRef.current,
      );
      if (pushed.ok) {
        cloudVersionRef.current = pushed.version;
        syncedEventIdsRef.current = new Set(
          stateRef.current.events.map((e) => e.id),
        );
      }
    })();
    setMessage(
      hadCalendar
        ? shouldUseCalendarSheet()
          ? "Day cleared — cancel .ics saved; delete any leftover Google copy in Calendar if you added one"
          : "Day cleared — cancel .ics downloaded; delete any leftover Google web event on that day if needed"
        : "Day cleared — ready to clock again",
    );
  }, []);

  /**
   * TEMP while building: cancel every previously synced calendar artifact.
   * Downloads one cancel-all.ics (works for .ics imports) and opens Google
   * month view so leftover TEMPLATE web creates can be deleted quickly.
   * Clears sync flags only — keeps hours data.
   */
  const purgeCalendarEntries = useCallback(() => {
    const prev = stateRef.current;
    const result = downloadBulkCancelIcs(prev.events);
    const total = result.timedCount + result.placeholderCount;
    if (total === 0) {
      setMessage("Nothing synced to calendar yet");
      return;
    }

    if (result.dates[0]) {
      openGoogleMonthView(result.dates[0]);
    }

    setState({
      ...prev,
      events: prev.events.map((e) => ({
        ...e,
        placeholderSyncedAt: null,
        days: e.days.map((d) =>
          d.calendarSyncedAt ? { ...d, calendarSyncedAt: null } : d,
        ),
      })),
    });

    setMessage(
      result.downloaded
        ? `TEMP cleanup: cancel-all.ics downloaded (${result.timedCount} timed · ${result.placeholderCount} planned). Import it, then delete any leftover Google web events in the opened month.`
        : `TEMP cleanup: marked ${total} sync(s) cleared — open Google Calendar and delete leftover web events`,
    );
  }, []);

  /** All-day planned block for the event date range (no clock times). */
  const pushEventPlaceholder = useCallback((eventId: string) => {
    const prev = stateRef.current;
    const event = prev.events.find((e) => e.id === eventId);
    if (!event?.rangeStart || !event.rangeEnd) {
      setMessage("Build calendar dates first");
      return;
    }
    const phoneSafe = shouldUseCalendarSheet();
    let opened = false;
    if (phoneSafe) {
      opened = downloadPlaceholderIcs(event);
    } else {
      opened = openGooglePlaceholder(event);
      if (prev.settings.autoDownloadIcs) {
        opened = downloadPlaceholderIcs(event) || opened;
      }
    }
    if (!opened) {
      setMessage(
        phoneSafe
          ? "Could not build .ics — try again"
          : "Could not open calendar — check pop-up blocker",
      );
      return;
    }
    setState({
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId
          ? { ...e, placeholderSyncedAt: new Date().toISOString() }
          : e,
      ),
    });
    setMessage(
      phoneSafe
        ? "Planned .ics downloaded (all-day, no times). Finished days add timed hours via Add to calendar."
        : "Planned calendar block opened (all-day, no times). Finished days add timed hours later.",
    );
  }, []);

  const totals = useMemo(() => sumSplits(weekEvents), [weekEvents]);

  const pendingCalendarEvent = useMemo(() => {
    if (!pendingCalendar) return null;
    const event = state.events.find((e) => e.id === pendingCalendar.eventId);
    const day = event?.days.find((d) => d.id === pendingCalendar.dayId);
    if (!event || !day) return null;
    return { event, day };
  }, [state.events, pendingCalendar]);

  const calendarOfferEvent = useMemo(() => {
    if (!calendarOffer) return null;
    const event = state.events.find((e) => e.id === calendarOffer.eventId);
    const day = event?.days.find((d) => d.id === calendarOffer.dayId);
    if (!event || !day) return null;
    return {
      event,
      day,
      replacing: calendarOffer.replacing,
    };
  }, [state.events, calendarOffer]);

  return {
    state,
    settings: state.settings,
    events: state.events,
    weekEvents,
    activeEvent,
    activeDay,
    fix,
    message,
    totals,
    pendingCalendarEvent,
    calendarOfferEvent,
    pendingHourAlert,
    createEvent,
    setEventDayCount,
    setEventDateRange,
    setEventPickedDays,
    renameDay,
    deleteDay,
    setDayTravel,
    setDayBilling,
    setDayBillingChoices,
    setDayExtraClock,
    setEventTypes,
    toggleEventType,
    setDayInvoiceRate,
    setEventInvoiceExpenses,
    deleteEventProjectManagement,
    selectDay,
    startClock,
    resumeClock,
    stopClock,
    scheduleStart,
    scheduleEnd,
    scheduleShift,
    clearScheduledShift,
    clearScheduledEnd,
    logManualHours,
    adjustRunningStart,
    updateSettings,
    sendTelegramTest,
    showHourAlertTest,
    handleTelegramDecision,
    clearPendingHourAlert,
    pinEventPlaceHere,
    deleteEvent,
    pushDayToCalendar,
    confirmCalendarOffer,
    dismissCalendarOffer,
    pushEventPlaceholder,
    purgeCalendarEntries,
    updateFinishedHours,
    clearFinishedDay,
    syncNow,
    clearMessage: () => setMessage(null),
    dismissPendingCalendar: () => setPendingCalendar(null),
  };
}
