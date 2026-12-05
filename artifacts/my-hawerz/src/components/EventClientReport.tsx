import { Check, Copy } from "lucide-react";
import { useMemo, useState } from "react";
import {
  eventPhase,
  eventSplit,
  formatDuration,
  formatEventClientReport,
  formatHoursDecimal,
  OVERTIME_AFTER_HOURS,
  type HourEvent,
} from "@/lib/hours";

export function EventClientReport({
  event,
  now,
  timeZone,
}: {
  event: HourEvent;
  now: Date;
  timeZone: string;
}) {
  const [copied, setCopied] = useState(false);
  const phase = eventPhase(event);
  const totals = useMemo(
    () => eventSplit(event, now, timeZone),
    [event, now, timeZone],
  );
  const report = useMemo(
    () => formatEventClientReport(event, { now, timeZone }),
    [event, now, timeZone],
  );
  const hasHours = totals.totalMs > 0;
  if (!hasHours) return null;

  const travelDays = (event.days ?? []).filter(
    (d) => d.flyIn || d.flyOut || d.show || d.prep || d.loadOut,
  );
  const finished = phase === "finished";

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older WebViews
      const ta = document.createElement("textarea");
      ta.value = report;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(ta);
      }
    }
  }

  return (
    <section
      className={`mb-4 space-y-3 rounded-2xl border p-3 ${
        finished
          ? "border-[var(--day)]/45 bg-[var(--day)]/10"
          : "border-[var(--line)] bg-[var(--bg-0)]/50"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            {finished ? "Event complete — client hours" : "Hours for client"}
          </p>
          <p className="mt-0.5 text-sm font-semibold">
            Copy & paste into ChatGPT to draft the client send
          </p>
        </div>
        <button
          type="button"
          onClick={() => void copyReport()}
          className="tap inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[var(--day)] px-3 text-sm font-bold text-[#041018]"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" strokeWidth={2.5} />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" strokeWidth={2.5} />
              Copy
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 text-sm">
        <Stat
          label={`Regular (≤${OVERTIME_AFTER_HOURS}h/day)`}
          value={`${formatDuration(totals.regularMs)} · ${formatHoursDecimal(totals.regularMs)} h`}
        />
        <Stat
          label="Overtime"
          value={`${formatDuration(totals.overtimeMs)} · ${formatHoursDecimal(totals.overtimeMs)} h`}
          accent={totals.overtimeMs > 0}
        />
        <Stat
          label="Night (10pm–6am)"
          value={`${formatDuration(totals.nightMs)} · ${formatHoursDecimal(totals.nightMs)} h`}
        />
        <Stat
          label="Weekend"
          value={`${formatDuration(totals.weekendMs)} · ${formatHoursDecimal(totals.weekendMs)} h`}
        />
      </div>

      {travelDays.length > 0 ? (
        <p className="text-xs leading-snug text-[var(--muted)]">
          Day tags:{" "}
          {travelDays
            .map((d) => {
              const tags = [
                d.show ? "SHOW" : null,
                d.prep ? "PREP" : null,
                d.flyIn ? "FLY IN" : null,
                d.flyOut ? "FLY OUT" : null,
                d.loadOut ? "LOAD OUT" : null,
              ].filter(Boolean);
              return `${d.name} (${tags.join(", ")})`;
            })
            .join(" · ")}
        </p>
      ) : null}

      <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/80 p-3 font-mono text-[11px] leading-relaxed text-[var(--muted)]">
        {report}
      </pre>
    </section>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/60 px-3 py-2">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
        {label}
      </p>
      <p
        className={`mt-0.5 text-sm font-semibold ${
          accent ? "text-[var(--ot)]" : "text-[var(--ink)]"
        }`}
      >
        {value}
      </p>
    </div>
  );
}
