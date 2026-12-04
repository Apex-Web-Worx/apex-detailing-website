import { formatDuration, formatHoursDecimal, type HourSplit } from "@/lib/hours";

export function HourMeter({
  label,
  split,
  live,
}: {
  label: string;
  split: HourSplit;
  live?: boolean;
}) {
  const total = Math.max(split.totalMs, 1);
  const dayPct = (split.dayMs / total) * 100;
  const nightPct = (split.nightMs / total) * 100;

  return (
    <div className="glass animate-rise-delay rounded-2xl p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
          {label}
        </p>
        {live ? (
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--live)]">
            <span className="live-dot inline-block h-2 w-2 rounded-full bg-[var(--live)]" />
            Live
          </span>
        ) : null}
      </div>

      <p className="font-mono-num text-4xl font-semibold tracking-tight sm:text-5xl">
        {formatDuration(split.totalMs)}
      </p>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {formatHoursDecimal(split.totalMs)} hours counted
      </p>

      <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-[var(--bg-2)]">
        <div
          className="bg-[var(--day)] transition-[width] duration-500"
          style={{ width: `${dayPct}%` }}
        />
        <div
          className="bg-[var(--night)] transition-[width] duration-500"
          style={{ width: `${nightPct}%` }}
        />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--day)]">
            Day
          </p>
          <p className="font-mono-num mt-1 text-lg font-semibold">
            {formatDuration(split.dayMs)}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--night)]">
            Night 10pm–6am
          </p>
          <p className="font-mono-num mt-1 text-lg font-semibold">
            {formatDuration(split.nightMs)}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Weekday
          </p>
          <p className="font-mono-num mt-1 text-lg font-semibold">
            {formatDuration(split.weekdayMs)}
          </p>
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#c4a5ff]">
            Weekend
          </p>
          <p className="font-mono-num mt-1 text-lg font-semibold">
            {formatDuration(split.weekendMs)}
          </p>
        </div>
      </div>
    </div>
  );
}
