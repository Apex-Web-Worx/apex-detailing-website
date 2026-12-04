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

function syncCalendar(
  session: WorkSession,
  settings: AppSettings,
  opts: { allowPopup: boolean },
) {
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
  const [state, setState] = useState<AppState>(() =>
    typeof window === "undefined"
      ? { settings: loadState().settings, sessions: [], activeSessionId: null }
      : loadState(),
  );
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

  const clockIn = useCallback(
    (source: "geo" | "manual" = "manual") => {
      setState((prev) => {
        if (prev.activeSessionId) return prev;
        const session: WorkSession = {
          id: newSessionId(),
          workplaceName: prev.settings.workplace.name,
          startedAt: new Date().toISOString(),
          endedAt: null,
          source,
        };
        setMessage(
          source === "geo"
            ? `Auto clock-in at ${prev.settings.workplace.name}`
            : `Clocked in at ${prev.settings.workplace.name}`,
        );
        return {
          ...prev,
          sessions: [session, ...prev.sessions],
          activeSessionId: session.id,
        };
      });
    },
    [],
  );

  const clockOut = useCallback((source: "geo" | "manual" = "manual") => {
    setState((prev) => {
      if (!prev.activeSessionId) return prev;
      const endedAt = new Date().toISOString();
      let finished: WorkSession | null = null;
      const sessions = prev.sessions.map((s) => {
        if (s.id !== prev.activeSessionId || s.endedAt) return s;
        finished = {
          ...s,
          endedAt,
          // Keep original source if the shift was started by geo.
          source: s.source,
        };
        return finished;
      });
      if (!finished) {
        return { ...prev, sessions, activeSessionId: null };
      }

      // Manual clock-out is a user gesture → popup allowed.
      // Geo auto clock-out queues a one-tap calendar confirm instead.
      const { session: synced, opened } = syncCalendar(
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
      return {
        ...prev,
        sessions: sessions.map((s) => (s.id === synced.id ? synced : s)),
        activeSessionId: null,
      };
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
  }, []);

  const pushSessionToCalendar = useCallback((id: string) => {
    setState((prev) => {
      const session = prev.sessions.find((s) => s.id === id);
      if (!session?.endedAt) return prev;
      const { session: synced } = syncCalendar(
        session,
        {
          ...prev.settings,
          autoAddToCalendar: true,
        },
        { allowPopup: true },
      );
      setPendingCalendarId((cur) => (cur === id ? null : cur));
      setMessage("Opened Google Calendar with counted hours");
      return {
        ...prev,
        sessions: prev.sessions.map((s) => (s.id === id ? synced : s)),
      };
    });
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

    setStatus("locating");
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
          setMessage("Location permission denied — enable it to auto-track Tony");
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
