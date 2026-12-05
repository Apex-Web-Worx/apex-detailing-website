import { CalendarPlus, Trash2 } from "lucide-react";
import {
  eventSplit,
  formatDuration,
  type HourEvent,
} from "@/lib/hours";

export function EventList({
  events,
  now,
  onDelete,
  onCalendar,
  onEnd,
}: {
  events: HourEvent[];
  now: Date;
  onDelete: (id: string) => void;
  onCalendar: (id: string) => void;
  onEnd?: (id: string) => void;
}) {
  if (events.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No events yet. Create one like “date with Destiny”, or clock in at Tony.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {events.map((event) => {
        const split = eventSplit(event, now);
        const start = new Date(event.startedAt);
        const end = event.endedAt ? new Date(event.endedAt) : null;
        const open = !event.endedAt;

        return (
          <li
            key={event.id}
            className="glass flex flex-col gap-3 rounded-xl px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-semibold">{event.name}</p>
              {open ? (
                <span className="rounded-md bg-[var(--live)]/15 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--live)]">
                  In progress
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
              <span className="text-[11px] uppercase tracking-wide text-[var(--muted)]">
                {event.source}
              </span>
            </div>

            <p className="text-sm text-[var(--muted)]">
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
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : "now"}
            </p>

            <p className="font-mono-num text-sm leading-relaxed">
              <span className="font-semibold">
                {formatDuration(split.totalMs)} total
              </span>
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

            <div className="flex flex-wrap items-center gap-2">
              {open && onEnd ? (
                <button
                  type="button"
                  onClick={() => onEnd(event.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--danger)]/40 px-3 py-2 text-xs font-semibold text-[var(--danger)] transition hover:bg-[var(--danger)]/10"
                >
                  End event
                </button>
              ) : null}
              {event.endedAt ? (
                <button
                  type="button"
                  onClick={() => onCalendar(event.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:bg-white/5"
                  title="Add counted hours to Google Calendar"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  Add to calendar
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onDelete(event.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--danger)] transition hover:bg-[var(--danger)]/10"
                title="Delete event"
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
