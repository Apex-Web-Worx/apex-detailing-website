import type { AppSettings } from "@/lib/storage";

export function SettingsPanel({
  settings,
  onChange,
  onPinHere,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onPinHere: () => void;
}) {
  const w = settings.workplace;

  return (
    <div className="glass animate-rise space-y-5 rounded-2xl p-5">
      <div>
        <h2 className="font-display text-xl">Workplace</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Pin Tony’s location. When you’re inside the radius, hours start automatically.
        </p>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Name
        </span>
        <input
          className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
          value={w.name}
          onChange={(e) =>
            onChange({ workplace: { ...w, name: e.target.value || "Tony" } })
          }
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Latitude
          </span>
          <input
            type="number"
            step="0.000001"
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
            value={w.lat}
            onChange={(e) =>
              onChange({
                workplace: { ...w, lat: Number(e.target.value) || 0 },
              })
            }
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Longitude
          </span>
          <input
            type="number"
            step="0.000001"
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
            value={w.lng}
            onChange={(e) =>
              onChange({
                workplace: { ...w, lng: Number(e.target.value) || 0 },
              })
            }
          />
        </label>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Geofence radius (meters)
        </span>
        <input
          type="number"
          min={30}
          max={1000}
          className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
          value={w.radiusMeters}
          onChange={(e) =>
            onChange({
              workplace: {
                ...w,
                radiusMeters: Math.max(30, Number(e.target.value) || 120),
              },
            })
          }
        />
      </label>

      <button
        type="button"
        onClick={onPinHere}
        className="w-full rounded-xl bg-[var(--bg-2)] px-4 py-3 text-sm font-semibold transition hover:bg-white/10"
      >
        Use my current location as Tony
      </button>

      <div className="space-y-3 border-t border-[var(--line)] pt-5">
        <Toggle
          label="Auto-track by location"
          checked={settings.geoTrackingEnabled}
          onChange={(geoTrackingEnabled) => onChange({ geoTrackingEnabled })}
        />
        <Toggle
          label="Auto-add to Google Calendar when you stop the clock"
          checked={settings.autoAddToCalendar}
          onChange={(autoAddToCalendar) => onChange({ autoAddToCalendar })}
        />
        <Toggle
          label="Also download .ics when you stop the clock"
          checked={settings.autoDownloadIcs}
          onChange={(autoDownloadIcs) => onChange({ autoDownloadIcs })}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Enter grace (min)
          </span>
          <input
            type="number"
            min={0}
            max={30}
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
            value={settings.enterGraceMinutes}
            onChange={(e) =>
              onChange({
                enterGraceMinutes: Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Exit grace (min)
          </span>
          <input
            type="number"
            min={0}
            max={60}
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
            value={settings.exitGraceMinutes}
            onChange={(e) =>
              onChange({
                exitGraceMinutes: Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </label>
      </div>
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
