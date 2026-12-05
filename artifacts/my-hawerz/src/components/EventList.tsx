import { ChevronRight, Trash2 } from "lucide-react";
import { useState } from "react";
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
  const [confirmId, setConfirmId] = useState<string | null>(null);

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
        const confirming = confirmId === event.id;

        return (
          <li
            key={event.id}
            className="glass overflow-hidden rounded-2xl transition active:scale-[0.99]"
          >
            <div className="flex items-stretch">
              <button
                type="button"
                onClick={() => onOpen(event.id)}
                className="tap flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-left"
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
              {!confirming ? (
                <button
                  type="button"
                  onClick={() => setConfirmId(event.id)}
                  className="tap flex min-h-[3.25rem] w-12 shrink-0 items-center justify-center border-l border-[var(--line)] text-[var(--danger)]"
                  aria-label={`Delete ${event.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : null}
            </div>
            {confirming ? (
              <div className="flex flex-col gap-2 border-t border-[var(--line)] px-3 py-2 sm:flex-row sm:items-center">
                <p className="flex-1 text-xs text-[var(--muted)]">
                  Delete “{event.name}” on phone and desktop?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="tap min-h-11 flex-1 rounded-xl bg-[var(--danger)] px-3 text-sm font-bold text-white sm:flex-none"
                    onClick={() => {
                      setConfirmId(null);
                      onDelete(event.id);
                    }}
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    className="tap min-h-11 flex-1 rounded-xl border border-[var(--line)] px-3 text-sm font-semibold sm:flex-none"
                    onClick={() => setConfirmId(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
