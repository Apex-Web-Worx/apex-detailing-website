import { formatDuration, formatHoursDecimal, type HourSplit } from "@/lib/hours";

export function HourMeter({
  label,
  split,
  live,
  compact,
}: {
  label: string;
  split: HourSplit;
  live?: boolean;
  compact?: boolean;
}) {
  const total = Math.max(split.totalMs, 1);
  const dayPct = (split.dayMs / total) * 100;
  const nightPct = (split.nightMs / total) * 100;

  return (
    <div className={`glass rounded-2xl ${compact ? "p-3" : "p-4 sm:p-5"}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          {label}
        </p>
        {live ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--live)]">
            <span className="live-dot inline-block h-2 w-2 rounded-full bg-[var(--live)]" />
            Live
          </span>
        ) : null}
      </div>

      <p
        className={`font-mono-num font-semibold tracking-tight ${
          compact ? "text-3xl" : "text-4xl sm:text-5xl"
        }`}
      >
        {formatDuration(split.totalMs)}
      </p>
      <p className="mt-0.5 text-xs text-[var(--muted)]">
        {formatHoursDecimal(split.totalMs)} h
        {split.overtimeMs > 0 ? (
          <>
            {" "}
            ·{" "}
            <span className="font-semibold text-[var(--ot)]">
              OT {formatDuration(split.overtimeMs)}
            </span>
          </>
        ) : null}
      </p>

      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-[var(--bg-2)]">
        <div
          className="bg-[var(--day)] transition-[width] duration-500"
          style={{ width: `${dayPct}%` }}
        />
        <div
          className="bg-[var(--night)] transition-[width] duration-500"
          style={{ width: `${nightPct}%` }}
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <Stat label="Day" value={formatDuration(split.dayMs)} color="var(--day)" />
        <Stat
          label="Night"
          value={formatDuration(split.nightMs)}
          color="var(--night)"
        />
        <Stat label="Weekday" value={formatDuration(split.weekdayMs)} />
        <Stat
          label="Weekend"
          value={formatDuration(split.weekendMs)}
          color="#c4a5ff"
        />
      </div>

      {split.overtimeMs > 0 ? (
        <p className="mt-3 text-xs leading-snug text-[var(--muted)]">
          Overtime (info · after 8h):{" "}
          <span className="font-mono-num font-semibold text-[var(--ot)]">
            {formatDuration(split.overtimeMs)}
          </span>
          {" · "}
          {formatHoursDecimal(split.overtimeMs)} h
        </p>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div>
      <p
        className="text-[10px] font-semibold uppercase tracking-[0.12em]"
        style={{ color: color ?? "var(--muted)" }}
      >
        {label}
      </p>
      <p className="font-mono-num mt-0.5 text-base font-semibold">{value}</p>
    </div>
  );
}
