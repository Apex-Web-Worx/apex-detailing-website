import type { Workplace } from "./geo";
import type { HourEvent } from "./hours";

export type AppSettings = {
  workplace: Workplace;
  /** Auto clock in/out from geofence while on an event clock page */
  geoTrackingEnabled: boolean;
  /** When you stop the clock, open Google Calendar */
  autoAddToCalendar: boolean;
  autoDownloadIcs: boolean;
  exitGraceMinutes: number;
  enterGraceMinutes: number;
};

export type AppState = {
  settings: AppSettings;
  events: HourEvent[];
  /** Event currently being clocked (running) */
  activeEventId: string | null;
};

const KEY = "my-hawerz.v3";
const LEGACY_KEYS = ["tony-hours.v2", "tony-hours.v1"];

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

function normalizeEvent(raw: Partial<HourEvent> & { workplaceName?: string }): HourEvent {
  return {
    id: raw.id || `ev_${Date.now().toString(36)}`,
    name: raw.name || raw.workplaceName || "Event",
    workplaceName: raw.workplaceName || "Tony",
    startedAt: raw.startedAt ?? null,
    endedAt: raw.endedAt ?? null,
    scheduledStartAt: raw.scheduledStartAt ?? null,
    scheduledEndAt: raw.scheduledEndAt ?? null,
    source: (raw.source as HourEvent["source"]) || "manual",
    calendarSyncedAt: raw.calendarSyncedAt ?? null,
  };
}

function migrateRaw(raw: string): AppState | null {
  try {
    const parsed = JSON.parse(raw) as {
      settings?: Partial<AppSettings>;
      events?: Array<Partial<HourEvent>>;
      sessions?: Array<Partial<HourEvent> & { workplaceName?: string }>;
      activeEventId?: string | null;
      activeSessionId?: string | null;
    };
    const list = parsed.events ?? parsed.sessions ?? [];
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...parsed.settings,
        workplace: {
          ...DEFAULT_SETTINGS.workplace,
          ...parsed.settings?.workplace,
        },
      },
      events: list.map(normalizeEvent),
      activeEventId: parsed.activeEventId ?? parsed.activeSessionId ?? null,
    };
  } catch {
    return null;
  }
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const migrated = migrateRaw(raw);
      if (migrated) return migrated;
    }
    for (const legacy of LEGACY_KEYS) {
      const old = localStorage.getItem(legacy);
      if (!old) continue;
      const migrated = migrateRaw(old);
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
