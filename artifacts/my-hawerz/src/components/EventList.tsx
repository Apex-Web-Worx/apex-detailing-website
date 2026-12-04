import { CalendarPlus, ChevronRight, Trash2 } from "lucide-react";
import {
  dayPhase,
  eventPhase,
  eventSplit,
  flyTags,
  formatDuration,
  type HourEvent,
} from "@/lib/hours";

export function EventList({
  events,
  now,
  onOpen,
  onDelete,
  onCalendarDay,
}: {
  events: HourEvent[];
  now: Date;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onCalendarDay: (eventId: string, dayId: string) => void;
}) {
  if (events.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No events yet. Create one, pick calendar dates, then clock each day.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {events.map((event) => {
        const phase = eventPhase(event);
        const split = eventSplit(event, now);
        const finishedDays = event.days.filter((d) => dayPhase(d) === "finished");
        const travelBits = event.days.flatMap((d) => flyTags(d));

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
                  <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    {event.days.length} day{event.days.length === 1 ? "" : "s"}
                  </span>
                  {event.rangeStart && event.rangeEnd ? (
                    <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-[var(--muted)]">
                      {event.rangeStart} → {event.rangeEnd}
                    </span>
                  ) : null}
                  {travelBits.includes("FLY IN") ? (
                    <span className="rounded-md bg-[var(--day)]/15 px-2 py-0.5 text-[11px] font-bold tracking-wide text-[var(--day)]">
                      FLY IN
                    </span>
                  ) : null}
                  {travelBits.includes("FLY OUT") ? (
                    <span className="rounded-md bg-[var(--night)]/20 px-2 py-0.5 text-[11px] font-bold tracking-wide text-[var(--night)]">
                      FLY OUT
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
                </div>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {event.days.map((d) => d.name).join(" · ")}
                </p>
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
              </div>
              <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-[var(--muted)]" />
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {finishedDays.slice(0, 3).map((day) => (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => onCalendarDay(event.id, day.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold transition hover:bg-white/5"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  {day.name}
                </button>
              ))}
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
