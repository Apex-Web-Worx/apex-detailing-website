import { MapPin, Plus } from "lucide-react";
import { useState } from "react";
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
}: {
  onCreate: (name: string, place: EventPlaceInput | null) => void;
}) {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<EventPlaceInput | null>(null);
  const [error, setError] = useState<string | null>(null);

  function applyTypedPlace() {
    const address = query.trim();
    if (address.length < 2) {
      setPlace(null);
      return;
    }
    const timeZone = deviceTimeZone();
    setPlace({
      name: address.split(",")[0]?.trim() || address,
      address,
      // Pin coords later with “use my location” — never geocode off-device.
      lat: Number.NaN,
      lng: Number.NaN,
      timeZone,
    });
  }

  function clearPlace() {
    setPlace(null);
    setQuery("");
    setError(null);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Name the event");
      return;
    }
    if (query.trim().length >= 2 && !place) applyTypedPlace();
    const nextPlace =
      place ||
      (query.trim().length >= 2
        ? {
            name: query.trim().split(",")[0]?.trim() || query.trim(),
            address: query.trim(),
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

  return (
    <form onSubmit={submit} className="glass space-y-3 rounded-2xl p-3">
      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Event name
        </span>
        <input
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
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
            className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 pr-10 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (place) setPlace(null);
            }}
            onBlur={applyTypedPlace}
            placeholder="Where is this event?"
            autoComplete="street-address"
            enterKeyHint="done"
            aria-label="City or address"
          />
          <MapPin className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
        </div>
        <p className="text-[11px] leading-snug text-[var(--muted)]">
          Optional — stays on this device. Timezone uses your phone/computer
          clock; pin the map later with your location if you want a geofence.
        </p>
      </div>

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
        className="tap inline-flex min-h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--day)] px-4 text-sm font-bold text-[#041018]"
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} />
        Add event
      </button>
    </form>
  );
}
