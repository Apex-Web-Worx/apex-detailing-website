import { ArrowLeft, MapPin, Play, Square } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { HourMeter } from "@/components/HourMeter";
import { useNow } from "@/hooks/useNow";
import type { useTonyHours } from "@/hooks/useTonyHours";
import { distanceMeters } from "@/lib/geo";
import {
  dayPhase,
  daySplit,
  eventSplit,
  flyTags,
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
  const selectedDay: EventDay =
    event.days.find((d) => d.id === event.activeDayId) ?? event.days[0]!;
  const phase = dayPhase(selectedDay);
  const dayHours = useMemo(
    () => daySplit(selectedDay, now),
    [selectedDay, now],
  );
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

  const statusLine =
    phase === "running"
      ? selectedDay.scheduledEndAt
        ? `Clocking ${selectedDay.name} — auto-closes ${new Date(selectedDay.scheduledEndAt).toLocaleString()}`
        : `Clocking ${selectedDay.name} — stops when you close it`
      : phase === "finished"
        ? `${selectedDay.name} finished — hours counted`
        : selectedDay.scheduledStartAt
          ? `${selectedDay.name} scheduled — auto-starts ${new Date(selectedDay.scheduledStartAt).toLocaleString()}`
          : `Ready to clock ${selectedDay.name}`;

  return (
    <div className="relative mx-auto min-h-screen max-w-3xl px-4 pb-16 pt-6 sm:px-6">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-[var(--muted)] transition hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" />
        All events
      </button>

      <header className="animate-rise mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--night)]">
          Event clock
        </p>
        <h1 className="font-display mt-2 text-4xl leading-none sm:text-5xl">
          {event.name}
        </h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          Pick dates on the calendar (e.g. Dec 1–11), auto-build those days,
          rename them, mark FLY IN / FLY OUT, then clock each day.
        </p>
      </header>

      {tracker.message ? (
        <div className="mb-5 rounded-xl border border-[var(--live)]/30 bg-[var(--live)]/10 px-4 py-3 text-sm">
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

      {tracker.pendingCalendarEvent?.day.id === selectedDay.id ? (
        <div className="mb-5 rounded-xl border border-[var(--night)]/40 bg-[var(--night)]/10 px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              {selectedDay.name} hours counted. Add to calendar?
            </p>
            <button
              type="button"
              className="rounded-lg bg-[var(--night)] px-3 py-2 text-xs font-bold text-[#1a1200]"
              onClick={() =>
                tracker.pushDayToCalendar(event.id, selectedDay.id)
              }
            >
              Add to calendar
            </button>
          </div>
        </div>
      ) : null}

      <section className="glass mb-6 space-y-4 rounded-2xl p-5">
        <h2 className="font-display text-xl">Calendar dates</h2>
        <p className="text-sm text-[var(--muted)]">
          Choose from → till (example Dec 1–11). Days are created automatically
          for every date in that range.
        </p>
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              From
            </span>
            <input
              type="date"
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
              value={rangeStart}
              onChange={(e) => setRangeStart(e.target.value)}
            />
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Till
            </span>
            <input
              type="date"
              className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
              value={rangeEnd}
              onChange={(e) => setRangeEnd(e.target.value)}
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() =>
                tracker.setEventDateRange(event.id, rangeStart, rangeEnd)
              }
              className="w-full rounded-xl bg-[var(--day)] px-4 py-2.5 text-sm font-bold text-[#041018] transition hover:brightness-110"
            >
              Build days
            </button>
          </div>
        </div>
        <p className="text-sm text-[var(--muted)]">
          {event.days.length} day{event.days.length === 1 ? "" : "s"}
          {event.rangeStart && event.rangeEnd
            ? ` · ${event.rangeStart} → ${event.rangeEnd}`
            : ""}
        </p>

        <ul className="space-y-3">
          {event.days.map((day) => {
            const p = dayPhase(day);
            const selected = day.id === selectedDay.id;
            const tags = flyTags(day);
            return (
              <li
                key={day.id}
                className={`space-y-3 rounded-xl border px-3 py-3 ${
                  selected
                    ? "border-[var(--day)]/50 bg-[var(--day)]/10"
                    : "border-[var(--line)] bg-[var(--bg-0)]/40"
                }`}
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => tracker.selectDay(event.id, day.id)}
                    className="shrink-0 rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold"
                  >
                    {selected ? "Selected" : "Select"}
                  </button>
                  <input
                    className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-transparent px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--day)]"
                    value={day.name}
                    onChange={(e) =>
                      tracker.renameDay(event.id, day.id, e.target.value)
                    }
                    aria-label="Day name"
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    {day.calendarDate || "—"} ·{" "}
                    {p === "ready"
                      ? "Ready"
                      : p === "running"
                        ? "Clocking"
                        : "Done"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      tracker.setDayTravel(event.id, day.id, {
                        flyIn: !day.flyIn,
                      })
                    }
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold tracking-wide transition ${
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
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold tracking-wide transition ${
                      day.flyOut
                        ? "bg-[var(--night)] text-[#1a1200]"
                        : "border border-[var(--line)] text-[var(--muted)] hover:bg-white/5"
                    }`}
                  >
                    FLY OUT
                  </button>
                  {tags.length ? (
                    <span className="text-xs text-[var(--muted)]">
                      {tags.join(" · ")}
                    </span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="glass rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
            {selectedDay.name}
          </p>
          <p className="mt-2 flex items-start gap-2 text-lg font-semibold">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[var(--day)]" />
            {statusLine}
          </p>
          {distanceLabel ? (
            <p className="mt-2 text-sm text-[var(--muted)]">{distanceLabel}</p>
          ) : null}
          {selectedDay.startedAt ? (
            <p className="mt-3 font-mono-num text-sm text-[var(--muted)]">
              Started{" "}
              {new Date(selectedDay.startedAt).toLocaleString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
              {selectedDay.endedAt
                ? ` → ended ${new Date(selectedDay.endedAt).toLocaleString(undefined, {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}`
                : selectedDay.scheduledEndAt
                  ? ` → closes ${new Date(selectedDay.scheduledEndAt).toLocaleString(undefined, {
                      weekday: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    })}`
                  : " → still running"}
            </p>
          ) : null}
        </div>

        <HourMeter
          label={`${selectedDay.name} hours`}
          split={dayHours}
          live={phase === "running"}
        />
      </section>

      <section className="mb-6">
        <HourMeter label="Whole event totals" split={eventHours} />
      </section>

      {phase === "ready" ? (
        <section className="glass mb-6 space-y-4 rounded-2xl p-5">
          <h2 className="font-display text-xl">Clock {selectedDay.name}</h2>
          <button
            type="button"
            onClick={() =>
              tracker.startClock(event.id, selectedDay.id, {
                source: "manual",
                scheduledEndAt: selectedDay.scheduledEndAt ?? null,
              })
            }
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--live)] px-5 py-3.5 text-sm font-bold text-[#062416] transition hover:brightness-110"
          >
            <Play className="h-4 w-4 fill-current" />
            Start now
          </button>

          <div className="border-t border-[var(--line)] pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Start at this time
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="datetime-local"
                className="flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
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
                      selectedDay.id,
                      d.toISOString(),
                    );
                  }
                }}
                className="rounded-xl border border-[var(--line)] px-4 py-2.5 text-sm font-semibold transition hover:bg-white/5"
              >
                Start at this time
              </button>
            </div>
          </div>

          <div className="border-t border-[var(--line)] pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Close at this time
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="datetime-local"
                className="flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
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
                      selectedDay.id,
                      d.toISOString(),
                    );
                  }
                }}
                className="rounded-xl border border-[var(--night)]/50 px-4 py-2.5 text-sm font-semibold text-[var(--night)] transition hover:bg-[var(--night)]/10"
              >
                Set close time
              </button>
            </div>
            {selectedDay.scheduledEndAt ? (
              <p className="mt-2 text-sm text-[var(--night)]">
                Close set for{" "}
                {new Date(selectedDay.scheduledEndAt).toLocaleString()}
                {" · "}
                <button
                  type="button"
                  className="underline"
                  onClick={() =>
                    tracker.clearScheduledEnd(event.id, selectedDay.id)
                  }
                >
                  Clear
                </button>
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      {phase === "running" ? (
        <section className="mb-6 space-y-4">
          <button
            type="button"
            onClick={() =>
              tracker.stopClock(event.id, selectedDay.id, {
                allowPopup: true,
              })
            }
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--danger)] px-5 py-4 text-sm font-bold text-white transition hover:brightness-110"
          >
            <Square className="h-4 w-4 fill-current" />
            Stop {selectedDay.name} & count hours (
            {formatDuration(dayHours.totalMs)})
          </button>

          <div className="glass space-y-3 rounded-2xl p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Or close at this time
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="datetime-local"
                className="flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2.5 outline-none ring-[var(--day)] focus:ring-2"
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
                      selectedDay.id,
                      d.toISOString(),
                    );
                  }
                }}
                className="rounded-xl border border-[var(--night)]/50 px-4 py-2.5 text-sm font-semibold text-[var(--night)] transition hover:bg-[var(--night)]/10"
              >
                Auto-close then
              </button>
            </div>
            <p className="text-sm text-[var(--muted)]">
              Keep this page open so auto-close can fire.
            </p>
          </div>
        </section>
      ) : null}

      {phase === "finished" ? (
        <section className="glass mb-6 space-y-3 rounded-2xl p-5">
          <h2 className="font-display text-xl">{selectedDay.name} done</h2>
          <p className="text-sm text-[var(--muted)]">
            {formatDuration(dayHours.totalMs)} total · day{" "}
            {formatDuration(dayHours.dayMs)} · night{" "}
            {formatDuration(dayHours.nightMs)} · weekend{" "}
            {formatDuration(dayHours.weekendMs)}
          </p>
          <button
            type="button"
            onClick={() =>
              tracker.pushDayToCalendar(event.id, selectedDay.id)
            }
            className="w-full rounded-xl bg-[var(--night)] px-4 py-3 text-sm font-bold text-[#1a1200]"
          >
            Add {selectedDay.name} to calendar
          </button>
        </section>
      ) : null}
    </div>
  );
}
