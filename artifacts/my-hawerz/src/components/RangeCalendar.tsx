import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { formatLocalDate, parseLocalDate } from "@/lib/hours";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

function daysInMonth(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function inRange(day: Date, start: Date | null, end: Date | null): boolean {
  if (!start || !end) return false;
  const t = day.getTime();
  return t >= start.getTime() && t <= end.getTime();
}

export function RangeCalendar({
  startIso,
  endIso,
  onChange,
  onApply,
}: {
  startIso: string;
  endIso: string;
  onChange: (start: string, end: string) => void;
  /** Build days for the given inclusive range (always pass the ISO dates). */
  onApply: (start: string, end: string) => void;
}) {
  const start = parseLocalDate(startIso);
  const end = parseLocalDate(endIso);
  const [view, setView] = useState(() =>
    startOfMonth(start ?? end ?? new Date()),
  );
  const [picking, setPicking] = useState<"start" | "end">("start");

  const cells = useMemo(() => {
    const first = startOfMonth(view);
    const total = daysInMonth(view);
    const lead = first.getDay();
    const out: Array<Date | null> = [];
    for (let i = 0; i < lead; i++) out.push(null);
    for (let d = 1; d <= total; d++) {
      out.push(new Date(view.getFullYear(), view.getMonth(), d));
    }
    while (out.length % 7 !== 0) out.push(null);
    return out;
  }, [view]);

  const dayCount =
    start && end
      ? Math.round((end.getTime() - start.getTime()) / 86400000) + 1
      : 0;

  const monthLabel = view.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  function tapDay(day: Date) {
    const iso = formatLocalDate(day);
    if (!start || picking === "start") {
      onChange(iso, iso);
      setPicking("end");
      return;
    }
    let nextStart = formatLocalDate(start);
    let nextEnd = iso;
    if (day.getTime() < start.getTime()) {
      nextStart = iso;
      nextEnd = formatLocalDate(start);
    }
    onChange(nextStart, nextEnd);
    setPicking("start");
    // Second tap completes the range — build days immediately.
    onApply(nextStart, nextEnd);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => setView((v) => addMonths(v, -1))}
          className="tap flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line)] active:bg-white/10"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <p className="font-display text-lg">{monthLabel}</p>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => setView((v) => addMonths(v, 1))}
          className="tap flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--line)] active:bg-white/10"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
        {WEEKDAYS.map((d, i) => (
          <div key={`${d}-${i}`} className="py-1">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          if (!day) {
            return <div key={`e-${i}`} className="aspect-square" />;
          }
          const isStart = start ? sameDay(day, start) : false;
          const isEnd = end ? sameDay(day, end) : false;
          const mid = inRange(day, start, end) && !isStart && !isEnd;
          const isToday = sameDay(day, new Date());
          return (
            <button
              key={formatLocalDate(day)}
              type="button"
              onClick={() => tapDay(day)}
              className={`tap relative flex aspect-square items-center justify-center rounded-xl text-sm font-semibold transition active:scale-95 ${
                isStart || isEnd
                  ? "bg-[var(--day)] text-[#041018]"
                  : mid
                    ? "bg-[var(--day)]/25 text-white"
                    : isToday
                      ? "border border-[var(--day)]/50 text-white"
                      : "text-[var(--ink)] active:bg-white/10"
              }`}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-0)]/60 px-3 py-2.5 text-sm">
        <span className="text-[var(--muted)]">
          {start && end ? (
            <>
              <span className="font-semibold text-white">
                {start.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
              </span>
              {" → "}
              <span className="font-semibold text-white">
                {end.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
              </span>
              <span className="text-[var(--muted)]">
                {" "}
                · {dayCount} day{dayCount === 1 ? "" : "s"}
              </span>
            </>
          ) : (
            "Tap start date, then end date"
          )}
        </span>
        <button
          type="button"
          onClick={() => {
            if (!startIso || !endIso) return;
            onApply(startIso, endIso);
          }}
          disabled={!start || !end}
          className="tap rounded-xl bg-[var(--day)] px-4 py-2.5 text-sm font-bold text-[#041018] disabled:opacity-40"
        >
          Build days
        </button>
      </div>
      <p className="text-center text-[11px] text-[var(--muted)]">
        {picking === "end"
          ? "Now tap the last day — days build automatically"
          : "Tap a day to set the start, or Build days to rebuild"}
      </p>
    </div>
  );
}
