import type { Workplace } from "./geo";
import type { HourEvent } from "./hours";

export type AppSettings = {
  workplace: Workplace;
  /** Auto clock in/out from geofence */
  geoTrackingEnabled: boolean;
  /** When an event ends, open Google Calendar create URL */
  autoAddToCalendar: boolean;
  /** Also download an .ics file when an event ends */
  autoDownloadIcs: boolean;
  /** Minutes outside fence before auto clock-out (debounce) */
  exitGraceMinutes: number;
  /** Minutes inside fence before auto clock-in */
  enterGraceMinutes: number;
};

export type AppState = {
  settings: AppSettings;
  events: HourEvent[];
  activeEventId: string | null;
};

const KEY = "tony-hours.v2";
const LEGACY_KEY = "tony-hours.v1";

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

function blankState(): AppState {
  return {
    settings: structuredClone(DEFAULT_SETTINGS),
    events: [],
    activeEventId: null,
  };
}

function migrateLegacy(raw: string): AppState | null {
  try {
    const parsed = JSON.parse(raw) as {
      settings?: Partial<AppSettings>;
      sessions?: Array<HourEvent & { workplaceName?: string }>;
      activeSessionId?: string | null;
    };
    const events = (parsed.sessions ?? []).map((s) => ({
      ...s,
      name: s.name || s.workplaceName || "Tony",
      workplaceName: s.workplaceName || "Tony",
    }));
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...parsed.settings,
        workplace: {
          ...DEFAULT_SETTINGS.workplace,
          ...parsed.settings?.workplace,
        },
      },
      events,
      activeEventId: parsed.activeSessionId ?? null,
    };
  } catch {
    return null;
  }
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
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
        events: Array.isArray(parsed.events) ? parsed.events : [],
        activeEventId: parsed.activeEventId ?? null,
      };
    }

    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const migrated = migrateLegacy(legacy);
      if (migrated) {
        saveState(migrated);
        return migrated;
      }
    }

    return blankState();
  } catch {
    return blankState();
  }
}

export function saveState(state: AppState): void {
  localStorage.setItem(KEY, JSON.stringify(state));
}
