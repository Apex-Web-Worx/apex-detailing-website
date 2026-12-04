import { ChevronRight, Trash2 } from "lucide-react";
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
}: {
  events: HourEvent[];
  now: Date;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onCalendarDay?: (eventId: string, dayId: string) => void;
}) {
  if (events.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No events yet — create one and pick dates on the calendar.
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {events.map((event) => {
        const phase = eventPhase(event);
        const split = eventSplit(event, now, event.workplaceTimeZone);
        const travelBits = event.days.flatMap((d) => flyTags(d));
        const done = event.days.filter((d) => dayPhase(d) === "finished").length;
        const city =
          event.workplaceAddress?.split(",")[0]?.trim() ||
          (event.workplaceName !== "Workplace" ? event.workplaceName : null);

        return (
          <li key={event.id} className="glass overflow-hidden rounded-2xl transition active:scale-[0.99]">
            <button
              type="button"
              onClick={() => onOpen(event.id)}
              className="tap flex w-full items-center gap-3 px-4 py-3.5 text-left"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate font-semibold">{event.name}</p>
                  {phase === "running" ? (
                    <span className="rounded-md bg-[var(--live)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--live)]">
                      Live
                    </span>
                  ) : null}
                  {phase === "finished" ? (
                    <span className="rounded-md bg-[var(--day)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--day)]">
                      Done
                    </span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-xs text-[var(--muted)]">
                  {city ? `${city} · ` : ""}
                  {event.rangeStart && event.rangeEnd
                    ? `${event.rangeStart.slice(5)} → ${event.rangeEnd.slice(5)} · `
                    : ""}
                  {event.days.length}d
                  {done ? ` · ${done} done` : ""}
                  {travelBits.includes("FLY IN") ? " · IN" : ""}
                  {travelBits.includes("FLY OUT") ? " · OUT" : ""}
                </p>
                <p className="font-mono-num mt-1 text-sm">
                  {formatDuration(split.totalMs)}
                  <span className="text-[var(--muted)]"> · </span>
                  <span className="text-[var(--day)]">
                    {formatDuration(split.dayMs)}
                  </span>
                  <span className="text-[var(--muted)]"> / </span>
                  <span className="text-[var(--night)]">
                    {formatDuration(split.nightMs)}
                  </span>
                  {split.overtimeMs > 0 ? (
                    <>
                      <span className="text-[var(--muted)]"> · </span>
                      <span className="text-[var(--ot)]">
                        OT {formatDuration(split.overtimeMs)}
                      </span>
                    </>
                  ) : null}
                </p>
              </div>
              <ChevronRight className="h-5 w-5 shrink-0 text-[var(--muted)]" />
            </button>
            <div className="border-t border-[var(--line)] px-3 py-2">
              <button
                type="button"
                onClick={() => onDelete(event.id)}
                className="tap inline-flex min-h-10 items-center gap-1.5 text-xs font-semibold text-[var(--danger)]"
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
