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

function shortDate(iso: string): string {
  const d = parseLocalDate(iso);
  if (!d) return iso;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function RangeCalendar({
  startIso,
  endIso,
  selectedDates = [],
  onChange,
  onApply,
  onApplyDays,
}: {
  startIso: string;
  endIso: string;
  /** Currently saved event dates, used to seed Pick days. */
  selectedDates?: string[];
  onChange: (start: string, end: string) => void;
  /** Build days for the given inclusive range (always pass the ISO dates). */
  onApply: (start: string, end: string) => void;
  /** Build only the tapped dates — no filler days between them. */
  onApplyDays?: (dates: string[]) => void;
}) {
  const start = parseLocalDate(startIso);
  const end = parseLocalDate(endIso);
  const [view, setView] = useState(() =>
    startOfMonth(start ?? end ?? new Date()),
  );
  const [picking, setPicking] = useState<"start" | "end">("start");
  const [mode, setMode] = useState<"range" | "days">("range");
  const [picked, setPicked] = useState<string[]>(() =>
    [...new Set(selectedDates.filter(Boolean))].sort(),
  );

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
    if (mode === "days") {
      setPicked((prev) =>
        prev.includes(iso)
          ? prev.filter((d) => d !== iso)
          : [...prev, iso].sort(),
      );
      return;
    }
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

  const pickedLabel =
    picked.length === 0
      ? "Tap each work day, then Apply"
      : `${picked.map(shortDate).join(", ")} · ${picked.length} day${
          picked.length === 1 ? "" : "s"
        }`;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setMode("range")}
          className={`tap min-h-11 rounded-xl text-sm font-bold ${
            mode === "range"
              ? "bg-[var(--day)] text-[#041018]"
              : "border border-[var(--line)] text-[var(--muted)]"
          }`}
        >
          Date range
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("days");
            if (picked.length === 0 && selectedDates.length > 0) {
              setPicked([...new Set(selectedDates.filter(Boolean))].sort());
            }
          }}
          className={`tap min-h-11 rounded-xl text-sm font-bold ${
            mode === "days"
              ? "bg-[var(--day)] text-[#041018]"
              : "border border-[var(--line)] text-[var(--muted)]"
          }`}
        >
          Pick days
        </button>
      </div>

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
          const iso = formatLocalDate(day);
          const isPicked = mode === "days" && picked.includes(iso);
          const isStart = mode === "range" && start ? sameDay(day, start) : false;
          const isEnd = mode === "range" && end ? sameDay(day, end) : false;
          const mid =
            mode === "range" && inRange(day, start, end) && !isStart && !isEnd;
          const isToday = sameDay(day, new Date());
          return (
            <button
              key={iso}
              type="button"
              onClick={() => tapDay(day)}
              className={`tap relative flex aspect-square items-center justify-center rounded-xl text-sm font-semibold transition active:scale-95 ${
                isPicked || isStart || isEnd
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

      {mode === "days" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-0)]/60 px-3 py-2.5 text-sm">
            <span className="text-[var(--muted)]">{pickedLabel}</span>
            <button
              type="button"
              onClick={() => {
                if (picked.length === 0 || !onApplyDays) return;
                onApplyDays(picked);
              }}
              disabled={picked.length === 0 || !onApplyDays}
              className="tap rounded-xl bg-[var(--day)] px-4 py-2.5 text-sm font-bold text-[#041018] disabled:opacity-40"
            >
              Apply
            </button>
          </div>
          <p className="text-center text-[11px] text-[var(--muted)]">
            Only the days you tap are added. Gaps stay empty.
          </p>
        </>
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
