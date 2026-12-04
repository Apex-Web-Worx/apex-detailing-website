import { Loader2, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { searchAddress, type GeocodeHit } from "@/lib/geocode";
import type { AppSettings } from "@/lib/storage";
import { browserTimeZone, shortTimeZoneLabel } from "@/lib/tz";

export function SettingsPanel({
  settings,
  onChange,
  onPinHere,
  onPurgeCalendar,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onPinHere: () => void;
  /** TEMP while building — wipe calendar entries created by this app */
  onPurgeCalendar?: () => void;
}) {
  const w = settings.workplace;
  const [nameDraft, setNameDraft] = useState(w.name);
  const [query, setQuery] = useState(w.address || "");
  const [hits, setHits] = useState<GeocodeHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchSeq = useRef(0);

  useEffect(() => {
    setNameDraft(w.name);
  }, [w.name]);

  useEffect(() => {
    setQuery(w.address || "");
  }, [w.address]);

  // Live suggestions while typing
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    // Don't re-search the already-pinned full address
    if (w.address && q === w.address.trim()) {
      setHits([]);
      return;
    }

    const seq = ++searchSeq.current;
    setSearching(true);
    setError(null);
    const timer = window.setTimeout(async () => {
      try {
        const results = await searchAddress(q);
        if (seq !== searchSeq.current) return;
        setHits(results);
        if (results.length === 0) {
          setError("No places found — try city or street");
        }
      } catch (err) {
        if (seq !== searchSeq.current) return;
        setError(err instanceof Error ? err.message : "Search failed");
        setHits([]);
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [query, w.address]);

  function pickHit(hit: GeocodeHit) {
    const nextName = nameDraft.trim() || hit.label.split(",")[0] || "Workplace";
    onChange({
      workplace: {
        ...w,
        name: nextName,
        address: hit.label,
        lat: hit.lat,
        lng: hit.lng,
        timeZone: hit.timeZone || w.timeZone,
      },
    });
    setNameDraft(nextName);
    setQuery(hit.label);
    setHits([]);
    setError(null);
  }

  function commitName() {
    onChange({
      workplace: {
        ...w,
        name: nameDraft.trim(),
      },
    });
  }

  function clearWorkplacePlace() {
    onChange({
      workplace: {
        ...w,
        address: "",
        timeZone: "",
      },
    });
    setQuery("");
    setHits([]);
    setError(null);
  }

  return (
    <div className="glass space-y-4 rounded-2xl p-4">
      <div>
        <h2 className="font-display text-xl">Workplace</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Type a city or address, then pick from the list. Hours use that
          place’s timezone (phone zone until you pick one).
        </p>
        <p className="mt-1 text-[11px] text-[var(--muted)]">
          Phone timezone: {browserTimeZone()} (
          {shortTimeZoneLabel(browserTimeZone())})
          {w.timeZone?.trim()
            ? ` · Workplace: ${w.timeZone} (${shortTimeZoneLabel(w.timeZone)})`
            : " · Workplace: same as phone"}
        </p>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Name
        </span>
        <input
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          placeholder="Workplace name"
        />
      </label>

      <div className="space-y-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Address or city
        </span>
        <div className="relative">
          <input
            className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 pr-10 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Start typing a city or street…"
            autoComplete="off"
            enterKeyHint="search"
          />
          {searching ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--muted)]" />
          ) : null}
        </div>
        <p className="text-[11px] leading-snug text-[var(--muted)]">
          Search uses Photon (Komoot) and Open-Meteo to look up places and
          timezones you type or pin.
        </p>
      </div>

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
                <span className="min-w-0">
                  <span className="block">{hit.label}</span>
                  {hit.timeZone ? (
                    <span className="text-[11px] text-[var(--muted)]">
                      {hit.timeZone} · {shortTimeZoneLabel(hit.timeZone)}
                    </span>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {w.address ? (
        <div className="rounded-xl bg-[var(--bg-0)]/60 px-3 py-2 text-xs text-[var(--muted)]">
          <p>
            <span className="font-semibold text-[var(--ink)]">Pinned: </span>
            {w.address}
            {w.timeZone ? (
              <>
                <br />
                <span className="font-semibold text-[var(--ink)]">Timezone: </span>
                {w.timeZone} ({shortTimeZoneLabel(w.timeZone)})
              </>
            ) : null}
          </p>
          <button
            type="button"
            onClick={clearWorkplacePlace}
            className="tap mt-2 text-[11px] font-semibold text-[var(--day)]"
          >
            Clear place (use phone timezone)
          </button>
        </div>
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
