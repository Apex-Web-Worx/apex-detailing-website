/** Default shared tracker seed — date with Destiny, clock running today. */

export type SeedPayload = {
  settings: Record<string, unknown>;
  events: Array<Record<string, unknown>>;
  activeEventId: string | null;
  activeDayId: string | null;
};

/** 9:00 AM America/New_York on the given YYYY-MM-DD → ISO UTC. */
function nineAmEasternIso(calendarDate: string): string {
  // EST (UTC-5) in early December — wall 09:00 → 14:00Z
  return `${calendarDate}T14:00:00.000Z`;
}

export function buildDestinySeed(now = new Date()): SeedPayload {
  const eastern = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // YYYY-MM-DD
  const eventId = "ev_destiny";
  const dayId = "day_destiny_today";
  const startedAt = nineAmEasternIso(eastern);

  return {
    settings: {
      workplace: {
        name: "Tony",
        address: "",
        lat: 37.0742,
        lng: -93.2941,
        radiusMeters: 120,
        timeZone: "",
      },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 0,
      autoStopAtEndOfDay: false,
      legacyAutoStopCleared: true,
      legacyAutoStopClearedV3: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
    },
    events: [
      {
        id: eventId,
        name: "date with Destiny",
        workplaceName: "Workplace",
        workplaceAddress: null,
        workplaceLat: null,
        workplaceLng: null,
        workplaceTimeZone: "America/New_York",
        workplaceRadiusMeters: 120,
        days: [
          {
            id: dayId,
            name: "Today",
            calendarDate: eastern,
            flyIn: false,
            flyOut: false,
            show: false,
            prep: false,
            loadOut: false,
            startedAt,
            endedAt: null,
            scheduledStartAt: null,
            scheduledEndAt: null,
            source: "manual",
            calendarSyncedAt: null,
            alertedHours: [],
            alertNonce: null,
          },
        ],
        rangeStart: eastern,
        rangeEnd: eastern,
        activeDayId: dayId,
        placeholderSyncedAt: null,
      },
    ],
    activeEventId: eventId,
    activeDayId: dayId,
  };
}

/** Never persist bot tokens (or sync keys) into the shared database. */
export function scrubSecrets(payload: Record<string, unknown>): Record<string, unknown> {
  const settings = {
    ...((payload.settings as Record<string, unknown> | undefined) || {}),
    telegramBotToken: "",
    cloudSyncKey: "",
  };
  return { ...payload, settings };
}
