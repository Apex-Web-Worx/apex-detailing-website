import type { Workplace } from "./geo";
import type { WorkSession } from "./hours";

export type AppSettings = {
  workplace: Workplace;
  /** Auto clock in/out from geofence */
  geoTrackingEnabled: boolean;
  /** When a shift ends, open Google Calendar create URL */
  autoAddToCalendar: boolean;
  /** Also download an .ics file when a shift ends */
  autoDownloadIcs: boolean;
  /** Minutes outside fence before auto clock-out (debounce) */
  exitGraceMinutes: number;
  /** Minutes inside fence before auto clock-in */
  enterGraceMinutes: number;
};

export type AppState = {
  settings: AppSettings;
  sessions: WorkSession[];
  activeSessionId: string | null;
};

const KEY = "tony-hours.v1";

export const DEFAULT_SETTINGS: AppSettings = {
  workplace: {
    name: "Tony",
    lat: 37.0742,
    lng: -93.2941,
    radiusMeters: 120,
  },
  geoTrackingEnabled: true,
  autoAddToCalendar: true,
  autoDownloadIcs: false,
  exitGraceMinutes: 3,
  enterGraceMinutes: 1,
};

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      return {
        settings: structuredClone(DEFAULT_SETTINGS),
        sessions: [],
        activeSessionId: null,
      };
    }
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...parsed.settings,
        workplace: {
          ...DEFAULT_SETTINGS.workplace,
          ...parsed.settings?.workplace,
        },
      },
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      activeSessionId: parsed.activeSessionId ?? null,
    };
  } catch {
    return {
      settings: structuredClone(DEFAULT_SETTINGS),
      sessions: [],
      activeSessionId: null,
    };
  }
}

export function saveState(state: AppState): void {
  localStorage.setItem(KEY, JSON.stringify(state));
}
