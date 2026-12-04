import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { downloadIcs, openGoogleCalendar } from "@/lib/calendar";
import {
  isInsideWorkplace,
  readCurrentPosition,
  type GeoFix,
} from "@/lib/geo";
import {
  eventPhase,
  newEventId,
  sumSplits,
  type HourEvent,
} from "@/lib/hours";
import {
  loadState,
  saveState,
  type AppSettings,
  type AppState,
} from "@/lib/storage";

export type TrackerStatus =
  | "idle"
  | "locating"
  | "inside"
  | "outside"
  | "denied"
  | "error";

function applyCalendarSync(
  event: HourEvent,
  settings: AppSettings,
  opts: { allowPopup: boolean },
): { event: HourEvent; opened: boolean } {
  if (!event.startedAt || !event.endedAt) return { event, opened: false };
  let opened = false;
  if (settings.autoAddToCalendar && opts.allowPopup) {
    opened = openGoogleCalendar(event) || opened;
  }
  if (settings.autoDownloadIcs) {
    opened = downloadIcs(event) || opened;
  }
  if (!opened) return { event, opened: false };
  return {
    event: { ...event, calendarSyncedAt: new Date().toISOString() },
    opened: true,
  };
}

export function useTonyHours() {
  const [state, setState] = useState<AppState>(() => loadState());
  const [status, setStatus] = useState<TrackerStatus>("idle");
  const [fix, setFix] = useState<GeoFix | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pendingCalendarId, setPendingCalendarId] = useState<string | null>(
    null,
  );
  /** Event page currently open — geo only acts on this event */
  const [geoFocusEventId, setGeoFocusEventId] = useState<string | null>(null);

  const insideSinceRef = useRef<number | null>(null);
  const outsideSinceRef = useRef<number | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    saveState(state);
  }, [state]);

  const activeEvent = useMemo(
    () => state.events.find((e) => e.id === state.activeEventId) ?? null,
    [state.events, state.activeEventId],
  );

  const weekEvents = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return state.events.filter(
      (e) => e.startedAt && new Date(e.startedAt) >= start,
    );
  }, [state.events]);

  const createEvent = useCallback((name: string): HourEvent => {
    const prev = stateRef.current;
    const event: HourEvent = {
      id: newEventId(),
      name: name.trim() || "Untitled event",
      workplaceName: prev.settings.workplace.name,
      startedAt: null,
      endedAt: null,
      scheduledStartAt: null,
      scheduledEndAt: null,
      source: "manual",
    };
    setState({
      ...prev,
      events: [event, ...prev.events],
    });
    setMessage(`Created “${event.name}” — open it to start the clock`);
    return event;
  }, []);

  const startClock = useCallback(
    (
      eventId: string,
      opts: {
        startedAt?: string;
        scheduledEndAt?: string | null;
        source?: HourEvent["source"];
      } = {},
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      if (!event) return;
      if (eventPhase(event) === "finished") {
        setMessage("This event already finished");
        return;
      }
      if (eventPhase(event) === "running") {
        setMessage("Clock is already running");
        return;
      }
      if (prev.activeEventId && prev.activeEventId !== eventId) {
        setMessage("Stop the other running clock first");
        return;
      }

      const startedAt = opts.startedAt ?? new Date().toISOString();
      const source = opts.source ?? "manual";
      const scheduledEndAt =
        opts.scheduledEndAt !== undefined
          ? opts.scheduledEndAt
          : (event.scheduledEndAt ?? null);
      const next: HourEvent = {
        ...event,
        startedAt,
        endedAt: null,
        scheduledStartAt: null,
        scheduledEndAt,
        source,
      };

      setState({
        ...prev,
        events: prev.events.map((e) => (e.id === eventId ? next : e)),
        activeEventId: eventId,
      });
      const endHint = scheduledEndAt
        ? ` — auto-closes at ${new Date(scheduledEndAt).toLocaleString()}`
        : " — keep the page open or stop manually";
      setMessage(`Clock started for “${event.name}”${endHint}`);
    },
    [],
  );

  const stopClock = useCallback(
    (
      eventId: string,
      opts: {
        endedAt?: string;
        source?: HourEvent["source"];
        allowPopup?: boolean;
      } = {},
    ) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      if (!event?.startedAt || event.endedAt) return;

      const finished: HourEvent = {
        ...event,
        endedAt: opts.endedAt ?? new Date().toISOString(),
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: opts.source ?? event.source,
      };

      const { event: synced, opened } = applyCalendarSync(
        finished,
        prev.settings,
        { allowPopup: opts.allowPopup ?? true },
      );

      if (!opened && prev.settings.autoAddToCalendar) {
        setPendingCalendarId(synced.id);
        setMessage(
          `Stopped “${synced.name}” — tap Add to calendar for counted hours`,
        );
      } else if (opened) {
        setPendingCalendarId(null);
        setMessage(
          `Stopped “${synced.name}” — hours counted and sent to calendar`,
        );
      } else {
        setPendingCalendarId(null);
        setMessage(`Stopped “${synced.name}” — hours counted`);
      }

      setState({
        ...prev,
        events: prev.events.map((e) => (e.id === synced.id ? synced : e)),
        activeEventId:
          prev.activeEventId === eventId ? null : prev.activeEventId,
      });
    },
    [],
  );

  const scheduleStart = useCallback(
    (eventId: string, whenIso: string) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      if (!event || eventPhase(event) !== "ready") return;
      const when = new Date(whenIso);
      if (Number.isNaN(when.getTime())) return;
      if (when.getTime() <= Date.now()) {
        startClock(eventId, {
          startedAt: when.toISOString(),
          source: "picked",
        });
        return;
      }
      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId
            ? { ...e, scheduledStartAt: when.toISOString(), source: "picked" }
            : e,
        ),
      });
      setMessage(
        `Will auto-start “${event.name}” at ${when.toLocaleString()}`,
      );
    },
    [startClock],
  );

  const scheduleEnd = useCallback(
    (eventId: string, whenIso: string) => {
      const prev = stateRef.current;
      const event = prev.events.find((e) => e.id === eventId);
      if (!event || eventPhase(event) === "finished") return;
      const when = new Date(whenIso);
      if (Number.isNaN(when.getTime())) return;

      if (
        event.startedAt &&
        when.getTime() <= new Date(event.startedAt).getTime()
      ) {
        setMessage("Close time must be after the start time");
        return;
      }

      if (eventPhase(event) === "running" && when.getTime() <= Date.now()) {
        stopClock(eventId, {
          endedAt: when.toISOString(),
          source: "picked",
          allowPopup: true,
        });
        return;
      }

      setState({
        ...prev,
        events: prev.events.map((e) =>
          e.id === eventId ? { ...e, scheduledEndAt: when.toISOString() } : e,
        ),
      });
      setMessage(
        `Will auto-close “${event.name}” at ${when.toLocaleString()}`,
      );
    },
    [stopClock],
  );

  const clearScheduledEnd = useCallback((eventId: string) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.map((e) =>
        e.id === eventId ? { ...e, scheduledEndAt: null } : e,
      ),
    }));
  }, []);

  // Auto start / auto close when scheduled times are reached (page must stay open)
  useEffect(() => {
    const tick = () => {
      const prev = stateRef.current;
      const nowMs = Date.now();
      for (const event of prev.events) {
        if (
          eventPhase(event) === "ready" &&
          event.scheduledStartAt &&
          new Date(event.scheduledStartAt).getTime() <= nowMs
        ) {
          startClock(event.id, {
            startedAt: event.scheduledStartAt,
            source: "picked",
            scheduledEndAt: event.scheduledEndAt ?? null,
          });
          return;
        }
        if (
          eventPhase(event) === "running" &&
          event.scheduledEndAt &&
          new Date(event.scheduledEndAt).getTime() <= nowMs
        ) {
          stopClock(event.id, {
            endedAt: event.scheduledEndAt,
            source: "picked",
            allowPopup: true,
          });
          return;
        }
      }
    };
    const id = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(id);
  }, [startClock, stopClock]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        ...patch,
        workplace: patch.workplace
          ? { ...prev.settings.workplace, ...patch.workplace }
          : prev.settings.workplace,
      },
    }));
  }, []);

  const pinWorkplaceHere = useCallback(async () => {
    setStatus("locating");
    try {
      const here = await readCurrentPosition();
      setFix(here);
      updateSettings({
        workplace: {
          ...stateRef.current.settings.workplace,
          lat: here.lat,
          lng: here.lng,
        },
      });
      setStatus("inside");
      setMessage("Tony pin set to your current location");
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Location failed");
    }
  }, [updateSettings]);

  const deleteEvent = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.filter((e) => e.id !== id),
      activeEventId: prev.activeEventId === id ? null : prev.activeEventId,
    }));
    setPendingCalendarId((cur) => (cur === id ? null : cur));
  }, []);

  const pushEventToCalendar = useCallback((id: string) => {
    const prev = stateRef.current;
    const event = prev.events.find((e) => e.id === id);
    if (!event?.startedAt || !event.endedAt) return;

    const { event: synced } = applyCalendarSync(
      event,
      { ...prev.settings, autoAddToCalendar: true },
      { allowPopup: true },
    );

    setState({
      ...prev,
      events: prev.events.map((e) => (e.id === id ? synced : e)),
    });
    setPendingCalendarId((cur) => (cur === id ? null : cur));
    setMessage("Opened Google Calendar with start, end, and counted hours");
  }, []);

  // Geolocation only while an event clock page is focused
  useEffect(() => {
    if (!state.settings.geoTrackingEnabled || !geoFocusEventId) {
      if (!geoFocusEventId) setStatus("idle");
      return;
    }
    if (!navigator.geolocation) {
      setStatus("error");
      return;
    }

    setStatus((s) => (s === "denied" || s === "error" ? s : "locating"));
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const nextFix: GeoFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          timestamp: pos.timestamp,
        };
        setFix(nextFix);

        const workplace = stateRef.current.settings.workplace;
        const inside = isInsideWorkplace(nextFix, workplace);
        setStatus(inside ? "inside" : "outside");

        const focus = stateRef.current.events.find(
          (e) => e.id === geoFocusEventId,
        );
        if (!focus) return;

        const now = Date.now();
        const enterMs = stateRef.current.settings.enterGraceMinutes * 60_000;
        const exitMs = stateRef.current.settings.exitGraceMinutes * 60_000;
        const phase = eventPhase(focus);

        if (inside) {
          outsideSinceRef.current = null;
          if (!insideSinceRef.current) insideSinceRef.current = now;
          if (phase === "ready" && now - insideSinceRef.current >= enterMs) {
            startClock(focus.id, { source: "geo" });
            insideSinceRef.current = now;
          }
        } else {
          insideSinceRef.current = null;
          if (!outsideSinceRef.current) outsideSinceRef.current = now;
          if (phase === "running" && now - outsideSinceRef.current >= exitMs) {
            // Leaving Tony stops the clock — does NOT stop at midnight by itself
            stopClock(focus.id, { source: "geo", allowPopup: false });
            outsideSinceRef.current = now;
          }
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus("denied");
        } else {
          setStatus("error");
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10_000,
        timeout: 25_000,
      },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [
    state.settings.geoTrackingEnabled,
    geoFocusEventId,
    startClock,
    stopClock,
  ]);

  const totals = useMemo(() => sumSplits(weekEvents), [weekEvents]);

  const pendingCalendarEvent = useMemo(
    () => state.events.find((e) => e.id === pendingCalendarId) ?? null,
    [state.events, pendingCalendarId],
  );

  const getEvent = useCallback(
    (id: string) => state.events.find((e) => e.id === id) ?? null,
    [state.events],
  );

  return {
    state,
    settings: state.settings,
    events: state.events,
    weekEvents,
    activeEvent,
    status,
    fix,
    message,
    totals,
    pendingCalendarEvent,
    createEvent,
    startClock,
    stopClock,
    scheduleStart,
    scheduleEnd,
    clearScheduledEnd,
    updateSettings,
    pinWorkplaceHere,
    deleteEvent,
    pushEventToCalendar,
    getEvent,
    setGeoFocusEventId,
    clearMessage: () => setMessage(null),
    dismissPendingCalendar: () => setPendingCalendarId(null),
  };
}
