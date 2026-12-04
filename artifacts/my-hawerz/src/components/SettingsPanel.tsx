import { Loader2, MapPin, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { searchAddress, type GeocodeHit } from "@/lib/geocode";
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
  const [query, setQuery] = useState(w.address || "");
  const [hits, setHits] = useState<GeocodeHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQuery(w.address || "");
  }, [w.address]);

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      setError("Enter a city, street, or workplace");
      return;
    }
    setSearching(true);
    setError(null);
    setHits([]);
    try {
      const results = await searchAddress(q);
      if (results.length === 0) {
        setError("No places found — try city + street");
      }
      setHits(results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSearching(false);
    }
  }

  function pickHit(hit: GeocodeHit) {
    onChange({
      workplace: {
        ...w,
        address: hit.label,
        lat: hit.lat,
        lng: hit.lng,
        name: w.name?.trim() ? w.name : hit.label.split(",")[0] || "Workplace",
      },
    });
    setQuery(hit.label);
    setHits([]);
    setError(null);
  }

  return (
    <div className="glass space-y-4 rounded-2xl p-4">
      <div>
        <h2 className="font-display text-xl">Workplace</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Search an address or city to pin the spot.
        </p>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Name
        </span>
        <input
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
          value={w.name}
          onChange={(e) =>
            onChange({
              workplace: { ...w, name: e.target.value || "Workplace" },
            })
          }
          placeholder="Tony"
        />
      </label>

      <form onSubmit={runSearch} className="space-y-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Address or city
        </span>
        <div className="flex gap-2">
          <input
            className="tap min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="123 Main St, Springfield"
            enterKeyHint="search"
            autoComplete="street-address"
          />
          <button
            type="submit"
            disabled={searching}
            className="tap inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-[var(--day)] text-[#041018] disabled:opacity-50"
            aria-label="Search address"
          >
            {searching ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Search className="h-5 w-5" />
            )}
          </button>
        </div>
      </form>

      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}

      {hits.length > 0 ? (
        <ul className="max-h-56 space-y-1 overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/70 p-1">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => pickHit(hit)}
                className="tap flex w-full items-start gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-white/5"
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--day)]" />
                <span>{hit.label}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {w.address ? (
        <p className="rounded-xl bg-[var(--bg-0)]/60 px-3 py-2 text-xs text-[var(--muted)]">
          <span className="font-semibold text-[var(--ink)]">Pinned: </span>
          {w.address}
        </p>
      ) : null}

      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Geofence radius (m)
        </span>
        <input
          type="number"
          min={30}
          max={2000}
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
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
        className="tap min-h-12 w-full rounded-xl bg-[var(--bg-2)] px-4 text-sm font-semibold active:bg-white/10"
      >
        Use my current location
      </button>

      <details className="rounded-xl border border-[var(--line)] px-3 py-2">
        <summary className="tap cursor-pointer py-1 text-sm font-semibold text-[var(--muted)]">
          Coordinates
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-2 pb-1">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Lat
            </span>
            <input
              type="number"
              step="0.000001"
              className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--day)]"
              value={w.lat}
              onChange={(e) =>
                onChange({
                  workplace: { ...w, lat: Number(e.target.value) || 0 },
                })
              }
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              Lng
            </span>
            <input
              type="number"
              step="0.000001"
              className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--day)]"
              value={w.lng}
              onChange={(e) =>
                onChange({
                  workplace: { ...w, lng: Number(e.target.value) || 0 },
                })
              }
            />
          </label>
        </div>
      </details>

      <div className="space-y-3 border-t border-[var(--line)] pt-4">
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
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Enter grace (min)
          </span>
          <input
            type="number"
            min={0}
            max={30}
            className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
            value={settings.enterGraceMinutes}
            onChange={(e) =>
              onChange({
                enterGraceMinutes: Math.max(0, Number(e.target.value) || 0),
              })
            }
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Exit grace (min)
          </span>
          <input
            type="number"
            min={0}
            max={60}
            className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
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
