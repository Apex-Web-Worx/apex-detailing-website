import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { downloadIcs, openGoogleCalendar } from "@/lib/calendar";
import {
  isInsideWorkplace,
  readCurrentPosition,
  type GeoFix,
} from "@/lib/geo";
import {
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
  if (!event.endedAt) return { event, opened: false };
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
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
    return state.events.filter((e) => new Date(e.startedAt) >= start);
  }, [state.events]);

  const finishEvent = useCallback(
    (
      eventId: string,
      endedAt: string,
      source: HourEvent["source"],
      opts: { allowPopup: boolean },
    ) => {
      const prev = stateRef.current;
      const active = prev.events.find((e) => e.id === eventId && !e.endedAt);
      if (!active) return;

      const finished: HourEvent = {
        ...active,
        endedAt,
        source: active.source === "planned" ? "planned" : source,
      };

      const { event: synced, opened } = applyCalendarSync(
        finished,
        prev.settings,
        opts,
      );

      if (!opened && prev.settings.autoAddToCalendar) {
        setPendingCalendarId(synced.id);
        setMessage(
          `"${synced.name}" finished — tap Add to calendar to log counted hours`,
        );
      } else if (opened) {
        setPendingCalendarId(null);
        setMessage(
          `"${synced.name}" finished — hours added to calendar (day / night / weekend)`,
        );
      } else {
        setPendingCalendarId(null);
        setMessage(`"${synced.name}" finished — hours counted`);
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

  const clockIn = useCallback((source: "geo" | "manual" = "manual") => {
    const prev = stateRef.current;
    if (prev.activeEventId) return;

    const event: HourEvent = {
      id: newEventId(),
      name: prev.settings.workplace.name,
      workplaceName: prev.settings.workplace.name,
      startedAt: new Date().toISOString(),
      endedAt: null,
      source,
    };

    setState({
      ...prev,
      events: [event, ...prev.events],
      activeEventId: event.id,
    });
    setMessage(
      source === "geo"
        ? `Auto clock-in at ${prev.settings.workplace.name}`
        : `Clocked in at ${prev.settings.workplace.name}`,
    );
  }, []);

  const clockOut = useCallback((source: "geo" | "manual" = "manual") => {
    const prev = stateRef.current;
    if (!prev.activeEventId) return;
    finishEvent(prev.activeEventId, new Date().toISOString(), source, {
      allowPopup: source === "manual",
    });
  }, [finishEvent]);

  const createEvent = useCallback(
    (input: {
      name: string;
      startedAt: string;
      endedAt: string | null;
    }) => {
      const prev = stateRef.current;
      const event: HourEvent = {
        id: newEventId(),
        name: input.name,
        workplaceName: prev.settings.workplace.name,
        startedAt: input.startedAt,
        endedAt: input.endedAt,
        source: "planned",
      };

      if (input.endedAt) {
        const { event: synced, opened } = applyCalendarSync(
          event,
          prev.settings,
          { allowPopup: true },
        );
        setState({
          ...prev,
          events: [synced, ...prev.events],
        });
        if (!opened && prev.settings.autoAddToCalendar) {
          setPendingCalendarId(synced.id);
          setMessage(
            `"${synced.name}" saved — tap Add to calendar for counted hours`,
          );
        } else {
          setMessage(
            `"${synced.name}" saved with day / night / weekend hours`,
          );
        }
        return;
      }

      if (prev.activeEventId) {
        setMessage("End the current open event before starting another");
        return;
      }

      setState({
        ...prev,
        events: [event, ...prev.events],
        activeEventId: event.id,
      });
      setMessage(`Started “${event.name}” — hours counting until you end it`);
    },
    [],
  );

  const endEventById = useCallback(
    (id: string) => {
      finishEvent(id, new Date().toISOString(), "manual", { allowPopup: true });
    },
    [finishEvent],
  );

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
    if (!event?.endedAt) return;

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
    setMessage("Opened Google Calendar with total / night / weekend hours");
  }, []);

  // Geolocation watch + geofence clock in/out
  useEffect(() => {
    if (!state.settings.geoTrackingEnabled) {
      setStatus("idle");
      return;
    }
    if (!navigator.geolocation) {
      setStatus("error");
      setMessage("Geolocation not supported — use manual clock in/out");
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

        const now = Date.now();
        const enterMs = stateRef.current.settings.enterGraceMinutes * 60_000;
        const exitMs = stateRef.current.settings.exitGraceMinutes * 60_000;
        const hasActive = Boolean(stateRef.current.activeEventId);
        const active = stateRef.current.events.find(
          (e) => e.id === stateRef.current.activeEventId,
        );
        // Don't auto-end a named planned event via geofence leave —
        // only geo/manual Tony shifts.
        const canAutoOut = active?.source === "geo" || active?.source === "manual";

        if (inside) {
          outsideSinceRef.current = null;
          if (!insideSinceRef.current) insideSinceRef.current = now;
          if (!hasActive && now - insideSinceRef.current >= enterMs) {
            clockIn("geo");
            insideSinceRef.current = now;
          }
        } else {
          insideSinceRef.current = null;
          if (!outsideSinceRef.current) outsideSinceRef.current = now;
          if (
            hasActive &&
            canAutoOut &&
            now - outsideSinceRef.current >= exitMs
          ) {
            clockOut("geo");
            outsideSinceRef.current = now;
          }
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus("denied");
          setMessage(
            "Location permission denied — enable it to auto-track, or create / clock in manually",
          );
        } else {
          setStatus("error");
          setMessage(err.message || "Location error");
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10_000,
        timeout: 25_000,
      },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [state.settings.geoTrackingEnabled, clockIn, clockOut]);

  const totals = useMemo(() => sumSplits(weekEvents), [weekEvents]);

  const pendingCalendarEvent = useMemo(
    () => state.events.find((e) => e.id === pendingCalendarId) ?? null,
    [state.events, pendingCalendarId],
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
    clockIn,
    clockOut,
    createEvent,
    endEventById,
    updateSettings,
    pinWorkplaceHere,
    deleteEvent,
    pushEventToCalendar,
    clearMessage: () => setMessage(null),
    dismissPendingCalendar: () => setPendingCalendarId(null),
  };
}
