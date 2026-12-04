import { useMemo, useState } from "react";
import { eventSplit, formatDuration, type HourSplit } from "@/lib/hours";

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type CreateEventInput = {
  name: string;
  startedAt: string;
  endedAt: string | null;
};

export function CreateEventForm({
  workplaceName,
  onCreate,
}: {
  workplaceName: string;
  onCreate: (input: CreateEventInput) => void;
}) {
  const now = useMemo(() => new Date(), []);
  const defaultEnd = useMemo(() => {
    const d = new Date(now);
    d.setHours(d.getHours() + 8);
    return d;
  }, [now]);

  const [name, setName] = useState("date with Destiny");
  const [startLocal, setStartLocal] = useState(toLocalInputValue(now));
  const [endLocal, setEndLocal] = useState(toLocalInputValue(defaultEnd));
  const [openEnded, setOpenEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const preview: HourSplit | null = useMemo(() => {
    const start = new Date(startLocal);
    if (Number.isNaN(start.getTime())) return null;
    const end = openEnded ? new Date() : new Date(endLocal);
    if (Number.isNaN(end.getTime()) || end <= start) return null;
    return eventSplit(
      {
        id: "preview",
        name,
        workplaceName,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
        source: "planned",
      },
      end,
    );
  }, [startLocal, endLocal, openEnded, name, workplaceName]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the event a name");
      return;
    }
    const start = new Date(startLocal);
    if (Number.isNaN(start.getTime())) {
      setError("Start date/time is invalid");
      return;
    }
    let endedAt: string | null = null;
    if (!openEnded) {
      const end = new Date(endLocal);
      if (Number.isNaN(end.getTime()) || end <= start) {
        setError("End must be after start");
        return;
      }
      endedAt = end.toISOString();
    }
    setError(null);
    onCreate({
      name: trimmed,
      startedAt: start.toISOString(),
      endedAt,
    });
  }

  return (
    <form
      onSubmit={submit}
      className="glass animate-rise space-y-4 rounded-2xl p-5"
    >
      <div>
        <h2 className="font-display text-xl">Create event</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Name a job or date range. When it ends, Tony Hours totals day, night
          (10pm–6am), and weekend hours, then adds them to your calendar.
        </p>
      </div>

      <label className="block space-y-1.5">
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Event name
        </span>
        <input
          className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="date with Destiny"
        />
      </label>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            From
          </span>
          <input
            type="datetime-local"
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
            value={startLocal}
            onChange={(e) => setStartLocal(e.target.value)}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Till
          </span>
          <input
            type="datetime-local"
            disabled={openEnded}
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2 disabled:opacity-40"
            value={endLocal}
            onChange={(e) => setEndLocal(e.target.value)}
          />
        </label>
      </div>

      <label className="flex cursor-pointer items-center justify-between gap-4">
        <span className="text-sm">Still in progress (no end yet)</span>
        <button
          type="button"
          role="switch"
          aria-checked={openEnded}
          onClick={() => setOpenEnded((v) => !v)}
          className={`relative h-7 w-12 rounded-full transition ${
            openEnded ? "bg-[var(--live)]" : "bg-[var(--bg-2)]"
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white transition ${
              openEnded ? "translate-x-5" : ""
            }`}
          />
        </button>
      </label>

      {preview ? (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/60 px-3 py-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Preview counted hours
          </p>
          <p className="font-mono-num mt-2">
            {formatDuration(preview.totalMs)} total
            <span className="text-[var(--muted)]"> · </span>
            <span className="text-[var(--day)]">
              day {formatDuration(preview.dayMs)}
            </span>
            <span className="text-[var(--muted)]"> · </span>
            <span className="text-[var(--night)]">
              night {formatDuration(preview.nightMs)}
            </span>
            <span className="text-[var(--muted)]"> · </span>
            <span className="text-[#c4a5ff]">
              weekend {formatDuration(preview.weekendMs)}
            </span>
          </p>
        </div>
      ) : null}

      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}

      <button
        type="submit"
        className="w-full rounded-xl bg-[var(--day)] px-4 py-3 text-sm font-bold text-[#041018] transition hover:brightness-110"
      >
        {openEnded ? "Start event" : "Save event & count hours"}
      </button>
    </form>
  );
}
