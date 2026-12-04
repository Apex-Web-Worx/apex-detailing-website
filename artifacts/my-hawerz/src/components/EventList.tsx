import { CalendarPlus, ChevronRight, Trash2 } from "lucide-react";
import {
  eventPhase,
  eventSplit,
  formatDuration,
  type HourEvent,
} from "@/lib/hours";

export function EventList({
  events,
  now,
  onOpen,
  onDelete,
  onCalendar,
}: {
  events: HourEvent[];
  now: Date;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onCalendar: (id: string) => void;
}) {
  if (events.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No events yet. Create one like “date with Destiny”, then clock time on
        its page.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {events.map((event) => {
        const phase = eventPhase(event);
        const split = eventSplit(event, now);

        return (
          <li
            key={event.id}
            className="glass flex flex-col gap-3 rounded-xl px-4 py-3"
          >
            <button
              type="button"
              onClick={() => onOpen(event.id)}
              className="flex w-full items-start justify-between gap-3 text-left"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{event.name}</p>
                  {phase === "ready" ? (
                    <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Ready
                    </span>
                  ) : null}
                  {phase === "running" ? (
                    <span className="rounded-md bg-[var(--live)]/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--live)]">
                      Clocking
                    </span>
                  ) : null}
                  {phase === "finished" ? (
                    <span className="rounded-md bg-[var(--day)]/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--day)]">
                      Done
                    </span>
                  ) : null}
                  {split.weekendMs > 0 ? (
                    <span className="rounded-md bg-[#c4a5ff]/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#c4a5ff]">
                      Weekend
                    </span>
                  ) : null}
                  {split.nightMs > 0 ? (
                    <span className="rounded-md bg-[var(--night)]/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--night)]">
                      Night
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {phase === "ready"
                    ? "Tap to open clock page"
                    : event.startedAt
                      ? `${new Date(event.startedAt).toLocaleString(undefined, {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })} → ${
                          event.endedAt
                            ? new Date(event.endedAt).toLocaleString(undefined, {
                                weekday: "short",
                                hour: "numeric",
                                minute: "2-digit",
                              })
                            : "now"
                        }`
                      : ""}
                </p>
                {phase !== "ready" ? (
                  <p className="font-mono-num mt-2 text-sm">
                    {formatDuration(split.totalMs)} total
                    <span className="text-[var(--muted)]"> · </span>
                    <span className="text-[var(--day)]">
                      day {formatDuration(split.dayMs)}
                    </span>
                    <span className="text-[var(--muted)]"> · </span>
                    <span className="text-[var(--night)]">
                      night {formatDuration(split.nightMs)}
                    </span>
                    <span className="text-[var(--muted)]"> · </span>
                    <span className="text-[#c4a5ff]">
                      weekend {formatDuration(split.weekendMs)}
                    </span>
                  </p>
                ) : null}
              </div>
              <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-[var(--muted)]" />
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {phase === "finished" ? (
                <button
                  type="button"
                  onClick={() => onCalendar(event.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:bg-white/5"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  Add to calendar
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onDelete(event.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--danger)] transition hover:bg-[var(--danger)]/10"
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
