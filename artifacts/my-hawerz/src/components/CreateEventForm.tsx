import { Loader2, MapPin, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { searchAddress, type GeocodeHit } from "@/lib/geocode";
import type { EventPlaceInput } from "@/lib/hours";
import { shortTimeZoneLabel } from "@/lib/tz";

function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

export type NewEventPlace = EventPlaceInput;

export function CreateEventForm({
  onCreate,
  startCollapsed = false,
}: {
  onCreate: (name: string, place: EventPlaceInput | null) => void;
  /** Phone: start as one Add button so Events stay in the first viewport. */
  startCollapsed?: boolean;
}) {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<EventPlaceInput | null>(null);
  const [hits, setHits] = useState<GeocodeHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(!startCollapsed);
  const searchSeq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setSearching(false);
      return;
    }
    if (place && q === place.address.trim()) {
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
  }, [query, place]);

  function pickHit(hit: GeocodeHit) {
    const next: EventPlaceInput = {
      name: hit.label.split(",")[0]?.trim() || hit.label,
      address: hit.label,
      lat: hit.lat,
      lng: hit.lng,
      timeZone: hit.timeZone || deviceTimeZone(),
    };
    setPlace(next);
    setQuery(hit.label);
    setHits([]);
    setError(null);
  }

  function clearPlace() {
    setPlace(null);
    setQuery("");
    setHits([]);
    setError(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Name the event");
      return;
    }
    const typed = query.trim();
    const nextPlace =
      place ||
      (typed.length >= 2
        ? {
            name: typed.split(",")[0]?.trim() || typed,
            address: typed,
            lat: Number.NaN,
            lng: Number.NaN,
            timeZone: deviceTimeZone(),
          }
        : null);
    setError(null);
    onCreate(trimmed, nextPlace);
    setName("");
    clearPlace();
  }

  if (!open) {
    return (
      <button
        type="button"
        className="tap glass inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl px-4 text-sm font-bold"
        onClick={() => setOpen(true)}
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} />
        Add event
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="glass space-y-2 rounded-2xl p-3 md:space-y-3">
      {startCollapsed ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            New event
          </p>
          <button
            type="button"
            className="tap min-h-11 px-1 text-xs font-semibold text-[var(--muted)]"
            onClick={() => {
              setOpen(false);
              setName("");
              clearPlace();
              setError(null);
            }}
          >
            Close
          </button>
        </div>
      ) : null}
      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Event name
        </span>
        <input
          className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 text-base outline-none focus:ring-2 focus:ring-[var(--day)] md:py-3"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Destiny week"
          enterKeyHint="next"
          aria-label="Event name"
        />
      </label>

      <div className="space-y-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          City or address
        </span>
        <div className="relative">
          <input
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 pr-10 text-base outline-none focus:ring-2 focus:ring-[var(--day)] md:py-3"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (place) setPlace(null);
            }}
            placeholder="Where is this event?"
            autoComplete="off"
            enterKeyHint="search"
            aria-label="City or address"
          />
          {searching ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[var(--muted)]" />
          ) : (
            <MapPin className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
          )}
        </div>
        <p className="text-[11px] leading-snug text-[var(--muted)]">
          Optional — city sets timezone and location.
        </p>
      </div>

      {hits.length > 0 ? (
        <ul className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/70 p-1">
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

      {place ? (
        <div className="rounded-xl bg-[var(--bg-0)]/60 px-3 py-2 text-xs text-[var(--muted)]">
          <p>
            <span className="font-semibold text-[var(--ink)]">Place: </span>
            {place.address}
            {place.timeZone ? (
              <>
                <br />
                <span className="font-semibold text-[var(--ink)]">Timezone: </span>
                {place.timeZone} ({shortTimeZoneLabel(place.timeZone)})
              </>
            ) : null}
          </p>
          <button
            type="button"
            onClick={clearPlace}
            className="tap mt-2 text-[11px] font-semibold text-[var(--day)]"
          >
            Clear place
          </button>
        </div>
      ) : null}

      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}

      <button
        type="submit"
        className="tap inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--day)] px-4 text-sm font-bold text-[#041018] md:min-h-12"
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} />
        Add event
      </button>
    </form>
  );
}
