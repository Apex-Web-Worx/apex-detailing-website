import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { downloadIcs, openGoogleCalendar } from "@/lib/calendar";
import {
  isInsideWorkplace,
  readCurrentPosition,
  type GeoFix,
} from "@/lib/geo";
import {
  newSessionId,
  sumSplits,
  type WorkSession,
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
  session: WorkSession,
  settings: AppSettings,
  opts: { allowPopup: boolean },
): { session: WorkSession; opened: boolean } {
  if (!session.endedAt) return { session, opened: false };
  let opened = false;
  if (settings.autoAddToCalendar && opts.allowPopup) {
    opened = openGoogleCalendar(session) || opened;
  }
  if (settings.autoDownloadIcs) {
    opened = downloadIcs(session) || opened;
  }
  if (!opened) return { session, opened: false };
  return {
    session: { ...session, calendarSyncedAt: new Date().toISOString() },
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

  const activeSession = useMemo(
    () => state.sessions.find((s) => s.id === state.activeSessionId) ?? null,
    [state.sessions, state.activeSessionId],
  );

  const weekSessions = useMemo(() => {
    const now = new Date();
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
    return state.sessions.filter((s) => new Date(s.startedAt) >= start);
  }, [state.sessions]);

  const clockIn = useCallback((source: "geo" | "manual" = "manual") => {
    const prev = stateRef.current;
    if (prev.activeSessionId) return;

    const session: WorkSession = {
      id: newSessionId(),
      workplaceName: prev.settings.workplace.name,
      startedAt: new Date().toISOString(),
      endedAt: null,
      source,
    };

    setState({
      ...prev,
      sessions: [session, ...prev.sessions],
      activeSessionId: session.id,
    });
    setMessage(
      source === "geo"
        ? `Auto clock-in at ${prev.settings.workplace.name}`
        : `Clocked in at ${prev.settings.workplace.name}`,
    );
  }, []);

  const clockOut = useCallback((source: "geo" | "manual" = "manual") => {
    const prev = stateRef.current;
    if (!prev.activeSessionId) return;

    const endedAt = new Date().toISOString();
    const active = prev.sessions.find(
      (s) => s.id === prev.activeSessionId && !s.endedAt,
    );
    if (!active) {
      setState({ ...prev, activeSessionId: null });
      return;
    }

    const finished: WorkSession = {
      ...active,
      endedAt,
      source: active.source,
    };
    const sessions = prev.sessions.map((s) =>
      s.id === finished.id ? finished : s,
    );

    // Side effects stay outside setState so React Strict Mode cannot
    // open Google Calendar twice in development.
    const { session: synced, opened } = applyCalendarSync(
      finished,
      prev.settings,
      { allowPopup: source === "manual" },
    );

    if (!opened && prev.settings.autoAddToCalendar) {
      setPendingCalendarId(synced.id);
      setMessage(
        source === "geo"
          ? "Auto clock-out — tap Add to calendar to log hours"
          : "Clocked out — tap Add to calendar to log hours",
      );
    } else {
      setPendingCalendarId(null);
      setMessage(
        source === "geo"
          ? "Auto clock-out — shift saved"
          : "Clocked out — shift saved to calendar",
      );
    }

    setState({
      ...prev,
      sessions: sessions.map((s) => (s.id === synced.id ? synced : s)),
      activeSessionId: null,
    });
  }, []);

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

  const deleteSession = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((s) => s.id !== id),
      activeSessionId: prev.activeSessionId === id ? null : prev.activeSessionId,
    }));
    setPendingCalendarId((cur) => (cur === id ? null : cur));
  }, []);

  const pushSessionToCalendar = useCallback((id: string) => {
    const prev = stateRef.current;
    const session = prev.sessions.find((s) => s.id === id);
    if (!session?.endedAt) return;

    const { session: synced } = applyCalendarSync(
      session,
      { ...prev.settings, autoAddToCalendar: true },
      { allowPopup: true },
    );

    setState({
      ...prev,
      sessions: prev.sessions.map((s) => (s.id === id ? synced : s)),
    });
    setPendingCalendarId((cur) => (cur === id ? null : cur));
    setMessage("Opened Google Calendar with counted hours");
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
        const hasActive = Boolean(stateRef.current.activeSessionId);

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
          if (hasActive && now - outsideSinceRef.current >= exitMs) {
            clockOut("geo");
            outsideSinceRef.current = now;
          }
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus("denied");
          setMessage(
            "Location permission denied — enable it to auto-track, or clock in manually",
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

  const totals = useMemo(() => sumSplits(weekSessions), [weekSessions]);

  const pendingCalendarSession = useMemo(
    () => state.sessions.find((s) => s.id === pendingCalendarId) ?? null,
    [state.sessions, pendingCalendarId],
  );

  return {
    state,
    settings: state.settings,
    sessions: state.sessions,
    weekSessions,
    activeSession,
    status,
    fix,
    message,
    totals,
    pendingCalendarSession,
    clockIn,
    clockOut,
    updateSettings,
    pinWorkplaceHere,
    deleteSession,
    pushSessionToCalendar,
    clearMessage: () => setMessage(null),
    dismissPendingCalendar: () => setPendingCalendarId(null),
  };
}
