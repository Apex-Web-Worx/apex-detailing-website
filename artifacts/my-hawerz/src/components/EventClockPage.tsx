import { ArrowLeft, ChevronDown, MapPin, Play, Square } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { HourMeter } from "@/components/HourMeter";
import { useNow } from "@/hooks/useNow";
import type { useTonyHours } from "@/hooks/useTonyHours";
import { distanceMeters } from "@/lib/geo";
import {
  dayPhase,
  daySplit,
  eventSplit,
  formatDuration,
  formatLocalDate,
  type EventDay,
  type HourEvent,
} from "@/lib/hours";

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultCloseLocal(): string {
  const d = new Date();
  d.setHours(d.getHours() + 8);
  return toLocalInputValue(d);
}

function defaultRangeStart(): string {
  return formatLocalDate(new Date());
}

function defaultRangeEnd(): string {
  const d = new Date();
  d.setDate(d.getDate() + 10);
  return formatLocalDate(d);
}

function phaseLabel(phase: ReturnType<typeof dayPhase>): string {
  if (phase === "ready") return "Ready";
  if (phase === "running") return "Clocking";
  return "Done";
}

export function EventClockPage({
  event,
  tracker,
  onBack,
}: {
  event: HourEvent;
  tracker: ReturnType<typeof useTonyHours>;
  onBack: () => void;
}) {
  const now = useNow(1000);
  const activeDayId =
    event.activeDayId && event.days.some((d) => d.id === event.activeDayId)
      ? event.activeDayId
      : event.days[0]?.id ?? null;
  const eventHours = useMemo(() => eventSplit(event, now), [event, now]);

  const [rangeStart, setRangeStart] = useState(
    () => event.rangeStart || defaultRangeStart(),
  );
  const [rangeEnd, setRangeEnd] = useState(
    () => event.rangeEnd || defaultRangeEnd(),
  );
  const [pickedStart, setPickedStart] = useState(() =>
    toLocalInputValue(new Date()),
  );
  const [pickedEnd, setPickedEnd] = useState(defaultCloseLocal);

  const setGeoFocus = tracker.setGeoFocusEventId;
  useEffect(() => {
    setGeoFocus(event.id);
    return () => setGeoFocus(null);
  }, [event.id, setGeoFocus]);

  useEffect(() => {
    if (event.rangeStart) setRangeStart(event.rangeStart);
    if (event.rangeEnd) setRangeEnd(event.rangeEnd);
  }, [event.rangeStart, event.rangeEnd]);

  const distanceLabel = useMemo(() => {
    if (!tracker.fix) return null;
    const meters = distanceMeters(tracker.fix, tracker.settings.workplace);
    if (meters < 1000) return `${Math.round(meters)} m from Tony`;
    return `${(meters / 1000).toFixed(1)} km from Tony`;
  }, [tracker.fix, tracker.settings.workplace]);

  return (
    <div className="relative mx-auto min-h-screen max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <button
        type="button"
        onClick={onBack}
        className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-[var(--muted)] transition hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        All events
      </button>

      <header className="animate-rise mb-5">
        <h1 className="font-display text-4xl leading-none sm:text-5xl">
          {event.name}
        </h1>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Set dates, open a day, clock in/out — FLY IN / OUT on the same card.
        </p>
      </header>

      {tracker.message ? (
        <div className="mb-4 rounded-xl border border-[var(--live)]/30 bg-[var(--live)]/10 px-4 py-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span>{tracker.message}</span>
            <button
              type="button"
              className="text-[var(--muted)]"
              onClick={tracker.clearMessage}
            >
              Dismiss
            </button>
          </div>
        </div>
      ) : null}

      <section className="glass mb-5 rounded-2xl p-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              From
            </span>
            <input
              type="date"
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
              value={rangeStart}
              onChange={(e) => setRangeStart(e.target.value)}
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Till
            </span>
            <input
              type="date"
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
              value={rangeEnd}
              onChange={(e) => setRangeEnd(e.target.value)}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              tracker.setEventDateRange(event.id, rangeStart, rangeEnd)
            }
            className="rounded-xl bg-[var(--day)] px-4 py-2.5 text-sm font-bold text-[#041018] transition hover:brightness-110"
          >
            Build days
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--muted)]">
          {event.days.length} day{event.days.length === 1 ? "" : "s"}
          {event.rangeStart && event.rangeEnd
            ? ` · ${event.rangeStart} → ${event.rangeEnd}`
            : ""}
          {distanceLabel ? ` · ${distanceLabel}` : ""}
        </p>
      </section>

      <ul className="mb-6 space-y-3">
        {event.days.map((day) => {
          const open = day.id === activeDayId;
          return (
            <DayCard
              key={day.id}
              event={event}
              day={day}
              open={open}
              now={now}
              pickedStart={pickedStart}
              pickedEnd={pickedEnd}
              setPickedStart={setPickedStart}
              setPickedEnd={setPickedEnd}
              tracker={tracker}
              onToggle={() => {
                if (open) return;
                tracker.selectDay(event.id, day.id);
              }}
              pendingCalendar={
                tracker.pendingCalendarEvent?.day.id === day.id
              }
            />
          );
        })}
      </ul>

      <HourMeter label="Whole event" split={eventHours} />
    </div>
  );
}

function DayCard({
  event,
  day,
  open,
  now,
  pickedStart,
  pickedEnd,
  setPickedStart,
  setPickedEnd,
  tracker,
  onToggle,
  pendingCalendar,
}: {
  event: HourEvent;
  day: EventDay;
  open: boolean;
  now: Date;
  pickedStart: string;
  pickedEnd: string;
  setPickedStart: (v: string) => void;
  setPickedEnd: (v: string) => void;
  tracker: ReturnType<typeof useTonyHours>;
  onToggle: () => void;
  pendingCalendar: boolean;
}) {
  const phase = dayPhase(day);
  const hours = useMemo(() => daySplit(day, now), [day, now]);

  return (
    <li
      className={`rounded-2xl border transition ${
        open
          ? "border-[var(--day)]/45 bg-[var(--day)]/8"
          : "border-[var(--line)] bg-[var(--bg-0)]/35"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3 text-left"
        aria-expanded={open}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{day.name}</span>
            <span
              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                phase === "running"
                  ? "bg-[var(--live)]/15 text-[var(--live)]"
                  : phase === "finished"
                    ? "bg-[var(--day)]/15 text-[var(--day)]"
                    : "bg-white/10 text-[var(--muted)]"
              }`}
            >
              {phaseLabel(phase)}
            </span>
            {day.flyIn ? (
              <span className="text-[10px] font-bold tracking-wide text-[var(--day)]">
                FLY IN
              </span>
            ) : null}
            {day.flyOut ? (
              <span className="text-[10px] font-bold tracking-wide text-[var(--night)]">
                FLY OUT
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {day.calendarDate || "No date"}
            {phase !== "ready"
              ? ` · ${formatDuration(hours.totalMs)}`
              : ""}
          </p>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--muted)] transition ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div className="space-y-4 border-t border-[var(--line)] px-4 pb-4 pt-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-[var(--day)]"
              value={day.name}
              onChange={(e) =>
                tracker.renameDay(event.id, day.id, e.target.value)
              }
              aria-label="Day name"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() =>
                  tracker.setDayTravel(event.id, day.id, {
                    flyIn: !day.flyIn,
                  })
                }
                className={`rounded-lg px-3 py-2 text-xs font-bold tracking-wide transition ${
                  day.flyIn
                    ? "bg-[var(--day)] text-[#041018]"
                    : "border border-[var(--line)] text-[var(--muted)] hover:bg-white/5"
                }`}
              >
                FLY IN
              </button>
              <button
                type="button"
                onClick={() =>
                  tracker.setDayTravel(event.id, day.id, {
                    flyOut: !day.flyOut,
                  })
                }
                className={`rounded-lg px-3 py-2 text-xs font-bold tracking-wide transition ${
                  day.flyOut
                    ? "bg-[var(--night)] text-[#1a1200]"
                    : "border border-[var(--line)] text-[var(--muted)] hover:bg-white/5"
                }`}
              >
                FLY OUT
              </button>
            </div>
          </div>

          {(day.startedAt || day.scheduledStartAt || day.scheduledEndAt) && (
            <p className="flex items-start gap-2 text-sm text-[var(--muted)]">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[var(--day)]" />
              <span>
                {day.startedAt
                  ? `Started ${new Date(day.startedAt).toLocaleString(undefined, {
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}`
                  : day.scheduledStartAt
                    ? `Starts ${new Date(day.scheduledStartAt).toLocaleString()}`
                    : "Not started"}
                {day.endedAt
                  ? ` → ended ${new Date(day.endedAt).toLocaleString(undefined, {
                      weekday: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    })}`
                  : day.scheduledEndAt
                    ? ` → closes ${new Date(day.scheduledEndAt).toLocaleString(undefined, {
                        weekday: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      })}`
                    : day.startedAt
                      ? " → running"
                      : ""}
              </span>
            </p>
          )}

          <HourMeter
            label={`${day.name} hours`}
            split={hours}
            live={phase === "running"}
          />

          {phase === "ready" ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() =>
                  tracker.startClock(event.id, day.id, {
                    source: "manual",
                    scheduledEndAt: day.scheduledEndAt ?? null,
                  })
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--live)] px-5 py-3 text-sm font-bold text-[#062416] transition hover:brightness-110"
              >
                <Play className="h-4 w-4 fill-current" />
                Clock in now
              </button>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                    Clock in at
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedStart}
                      onChange={(e) => setPickedStart(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(pickedStart);
                        if (!Number.isNaN(d.getTime())) {
                          tracker.scheduleStart(
                            event.id,
                            day.id,
                            d.toISOString(),
                          );
                        }
                      }}
                      className="shrink-0 rounded-xl border border-[var(--line)] px-3 py-2 text-xs font-semibold hover:bg-white/5"
                    >
                      Set
                    </button>
                  </div>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                    Clock out at
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="datetime-local"
                      className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedEnd}
                      onChange={(e) => setPickedEnd(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const d = new Date(pickedEnd);
                        if (!Number.isNaN(d.getTime())) {
                          tracker.scheduleEnd(
                            event.id,
                            day.id,
                            d.toISOString(),
                          );
                        }
                      }}
                      className="shrink-0 rounded-xl border border-[var(--night)]/50 px-3 py-2 text-xs font-semibold text-[var(--night)] hover:bg-[var(--night)]/10"
                    >
                      Set
                    </button>
                  </div>
                </label>
              </div>
              {day.scheduledEndAt ? (
                <p className="text-xs text-[var(--night)]">
                  Auto-close {new Date(day.scheduledEndAt).toLocaleString()} ·{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() =>
                      tracker.clearScheduledEnd(event.id, day.id)
                    }
                  >
                    Clear
                  </button>
                </p>
              ) : null}
            </div>
          ) : null}

          {phase === "running" ? (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() =>
                  tracker.stopClock(event.id, day.id, { allowPopup: true })
                }
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--danger)] px-5 py-3.5 text-sm font-bold text-white transition hover:brightness-110"
              >
                <Square className="h-4 w-4 fill-current" />
                Clock out & count ({formatDuration(hours.totalMs)})
              </button>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
                  Or auto-close at
                </span>
                <div className="flex gap-2">
                  <input
                    type="datetime-local"
                    className="min-w-0 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--day)]"
                    value={pickedEnd}
                    onChange={(e) => setPickedEnd(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date(pickedEnd);
                      if (!Number.isNaN(d.getTime())) {
                        tracker.scheduleEnd(
                          event.id,
                          day.id,
                          d.toISOString(),
                        );
                      }
                    }}
                    className="shrink-0 rounded-xl border border-[var(--night)]/50 px-3 py-2 text-xs font-semibold text-[var(--night)] hover:bg-[var(--night)]/10"
                  >
                    Set
                  </button>
                </div>
              </label>
            </div>
          ) : null}

          {phase === "finished" || pendingCalendar ? (
            <div className="space-y-2">
              {phase === "finished" ? (
                <p className="text-sm text-[var(--muted)]">
                  {formatDuration(hours.totalMs)} total · day{" "}
                  {formatDuration(hours.dayMs)} · night{" "}
                  {formatDuration(hours.nightMs)} · weekend{" "}
                  {formatDuration(hours.weekendMs)}
                </p>
              ) : null}
              <button
                type="button"
                onClick={() => tracker.pushDayToCalendar(event.id, day.id)}
                className="w-full rounded-xl bg-[var(--night)] px-4 py-2.5 text-sm font-bold text-[#1a1200]"
              >
                Add to calendar
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
