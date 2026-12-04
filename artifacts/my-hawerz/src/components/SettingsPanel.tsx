import type { AppSettings } from "@/lib/storage";

export function SettingsPanel({
  settings,
  onChange,
  onPurgeCalendar,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  /** TEMP while building — wipe calendar entries created by this app */
  onPurgeCalendar?: () => void;
}) {
  return (
    <div className="glass space-y-4 rounded-2xl p-4">
      <div>
        <h2 className="font-display text-xl">Settings</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          City and timezone are set when you create each event.
        </p>
      </div>

      <div className="space-y-3">
        <Toggle
          label="Auto-track by location"
          checked={settings.geoTrackingEnabled}
          onChange={(geoTrackingEnabled) => onChange({ geoTrackingEnabled })}
        />
        <Toggle
          label="Calendar: planned block on Build days, timed hours when a day finishes"
          checked={settings.autoAddToCalendar}
          onChange={(autoAddToCalendar) => onChange({ autoAddToCalendar })}
        />
        <Toggle
          label="Also download .ics for planned + finished days"
          checked={settings.autoDownloadIcs}
          onChange={(autoDownloadIcs) => onChange({ autoDownloadIcs })}
        />
        <Toggle
          label="Auto clock-out at end of that calendar day (midnight)"
          checked={settings.autoStopAtEndOfDay}
          onChange={(autoStopAtEndOfDay) => onChange({ autoStopAtEndOfDay })}
        />
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Max shift before auto clock-out (hours)
        </span>
        <input
          type="number"
          min={0}
          max={24}
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
          value={settings.autoStopMaxHours}
          onChange={(e) =>
            onChange({
              autoStopMaxHours: Math.max(
                0,
                Math.min(24, Number(e.target.value) || 0),
              ),
            })
          }
        />
        <p className="text-[11px] text-[var(--muted)]">
          Safety net if you forget to stop (0 = off). Uses the earliest of:
          armed end, max hours, or end of day.
        </p>
      </label>

      {onPurgeCalendar ? (
        <div className="space-y-2 rounded-xl border border-dashed border-[var(--line)] bg-[var(--bg-0)]/50 px-3 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Temp · calendar cleanup
          </p>
          <p className="text-xs leading-snug text-[var(--muted)]">
            While building: download one cancel-all.ics for every planned + timed
            entry this app synced, then open Google month view so leftover web
            events are easy to delete. Hours in the app stay.
          </p>
          <button
            type="button"
            onClick={onPurgeCalendar}
            className="tap min-h-11 w-full rounded-xl bg-[var(--danger)]/15 px-4 text-sm font-semibold text-[var(--danger)] active:bg-[var(--danger)]/25"
          >
            Delete all added calendar entries
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-sm">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 rounded-full transition ${
          checked ? "bg-[var(--live)]" : "bg-[var(--bg-2)]"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white transition ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </button>
    </label>
  );
}
