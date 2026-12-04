import { CalendarPlus, Trash2 } from "lucide-react";
import {
  formatDuration,
  sessionSplit,
  type WorkSession,
} from "@/lib/hours";

export function SessionList({
  sessions,
  now,
  onDelete,
  onCalendar,
}: {
  sessions: WorkSession[];
  now: Date;
  onDelete: (id: string) => void;
  onCalendar: (id: string) => void;
}) {
  if (sessions.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No shifts yet. Enable location or clock in when you arrive at Tony.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {sessions.map((session) => {
        const split = sessionSplit(session, now);
        const start = new Date(session.startedAt);
        const end = session.endedAt ? new Date(session.endedAt) : null;
        const open = !session.endedAt;

        return (
          <li
            key={session.id}
            className="glass flex flex-col gap-3 rounded-xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{session.workplaceName}</p>
                {open ? (
                  <span className="rounded-md bg-[var(--live)]/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--live)]">
                    In progress
                  </span>
                ) : null}
                <span className="text-[11px] uppercase tracking-wide text-[var(--muted)]">
                  {session.source === "geo" ? "location" : "manual"}
                </span>
              </div>
              <p className="mt-1 text-sm text-[var(--muted)]">
                {start.toLocaleString(undefined, {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
                {" → "}
                {end
                  ? end.toLocaleString(undefined, {
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "now"}
              </p>
              <p className="font-mono-num mt-2 text-sm">
                {formatDuration(split.totalMs)}
                <span className="text-[var(--muted)]"> · </span>
                <span className="text-[var(--day)]">day {formatDuration(split.dayMs)}</span>
                <span className="text-[var(--muted)]"> · </span>
                <span className="text-[var(--night)]">
                  night {formatDuration(split.nightMs)}
                </span>
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {session.endedAt ? (
                <button
                  type="button"
                  onClick={() => onCalendar(session.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:bg-white/5"
                  title="Add to Google Calendar"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  Calendar
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onDelete(session.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--danger)] transition hover:bg-[var(--danger)]/10"
                title="Delete shift"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
