import { ArrowLeft, MapPin, Play, Square } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { HourMeter } from "@/components/HourMeter";
import { useNow } from "@/hooks/useNow";
import type { useTonyHours } from "@/hooks/useTonyHours";
import { distanceMeters } from "@/lib/geo";
import {
  eventPhase,
  eventSplit,
  formatDuration,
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
  const phase = eventPhase(event);
  const split = useMemo(() => eventSplit(event, now), [event, now]);

  const [pickedStart, setPickedStart] = useState(() =>
    toLocalInputValue(new Date()),
  );
  const [pickedEnd, setPickedEnd] = useState(defaultCloseLocal);

  const setGeoFocus = tracker.setGeoFocusEventId;
  useEffect(() => {
    setGeoFocus(event.id);
    return () => setGeoFocus(null);
  }, [event.id, setGeoFocus]);

  const distanceLabel = useMemo(() => {
    if (!tracker.fix) return null;
    const meters = distanceMeters(tracker.fix, tracker.settings.workplace);
    if (meters < 1000) return `${Math.round(meters)} m from Tony`;
    return `${(meters / 1000).toFixed(1)} km from Tony`;
  }, [tracker.fix, tracker.settings.workplace]);

  const statusLine =
    phase === "running"
      ? event.scheduledEndAt
        ? `Clock running — auto-closes ${new Date(event.scheduledEndAt).toLocaleString()}`
        : "Clock running — keeps going until you stop or set a close time"
      : phase === "finished"
        ? "Finished — hours counted"
        : event.scheduledStartAt
          ? `Scheduled — auto-starts ${new Date(event.scheduledStartAt).toLocaleString()}`
          : tracker.status === "inside"
            ? "At Tony — auto-start available"
            : tracker.status === "outside"
              ? "Away from Tony"
              : tracker.status === "denied"
                ? "Location off — start manually or pick a time"
                : "Ready to start the clock";

  function startNow() {
    tracker.startClock(event.id, {
      source: "manual",
      scheduledEndAt: event.scheduledEndAt ?? null,
    });
  }

  function startPicked() {
    const d = new Date(pickedStart);
    if (Number.isNaN(d.getTime())) return;
    // Past/now → start counting from that time. Future → auto-start when reached.
    tracker.scheduleStart(event.id, d.toISOString());
  }

  function setCloseTime() {
    const d = new Date(pickedEnd);
    if (Number.isNaN(d.getTime())) return;
    tracker.scheduleEnd(event.id, d.toISOString());
  }

  function stopNow() {
    tracker.stopClock(event.id, { allowPopup: true });
  }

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
          Start now, or pick a start time (auto-starts). Set a close time to
          auto-stop. Overnight is fine — night hours count when it closes.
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

      {tracker.pendingCalendarEvent?.id === event.id ? (
        <div className="mb-5 rounded-xl border border-[var(--night)]/40 bg-[var(--night)]/10 px-4 py-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              Hours counted. Add start → end with day / night / weekend totals
              to your calendar.
            </p>
            <button
              type="button"
              className="rounded-lg bg-[var(--night)] px-3 py-2 text-xs font-bold text-[#1a1200]"
              onClick={() => tracker.pushEventToCalendar(event.id)}
            >
              Add to calendar
            </button>
          </div>
        </div>
      ) : null}

      <section className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="glass rounded-2xl p-5">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
            Status
          </p>
          <p className="mt-2 flex items-start gap-2 text-lg font-semibold">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[var(--day)]" />
            {statusLine}
          </p>
          {distanceLabel ? (
            <p className="mt-2 text-sm text-[var(--muted)]">{distanceLabel}</p>
          ) : null}
          {event.startedAt ? (
            <p className="mt-3 font-mono-num text-sm text-[var(--muted)]">
              Started{" "}
              {new Date(event.startedAt).toLocaleString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
              {event.endedAt
                ? ` → ended ${new Date(event.endedAt).toLocaleString(undefined, {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}`
                : event.scheduledEndAt
                  ? ` → closes ${new Date(event.scheduledEndAt).toLocaleString(undefined, {
                      weekday: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    })}`
                  : " → still running"}
            </p>
          ) : event.scheduledStartAt ? (
            <p className="mt-3 font-mono-num text-sm text-[var(--muted)]">
              Starts{" "}
              {new Date(event.scheduledStartAt).toLocaleString(undefined, {
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
              {event.scheduledEndAt
                ? ` · closes ${new Date(event.scheduledEndAt).toLocaleString(undefined, {
                    weekday: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}`
                : ""}
            </p>
          ) : null}
        </div>

        <HourMeter
          label={phase === "running" ? "Live hours" : "Counted hours"}
          split={split}
          live={phase === "running"}
        />
      </section>

      {phase === "ready" ? (
        <section className="glass mb-6 space-y-4 rounded-2xl p-5">
          <h2 className="font-display text-xl">Start clock</h2>
          <button
            type="button"
            onClick={startNow}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--live)] px-5 py-3.5 text-sm font-bold text-[#062416] transition hover:brightness-110"
          >
            <Play className="h-4 w-4 fill-current" />
            Start now
          </button>

          <div className="border-t border-[var(--line)] pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Start at this time
            </p>
            <p className="mb-2 text-sm text-[var(--muted)]">
              Past time = start counting from then. Future time = auto-start
              when it arrives (keep the page open).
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
                onClick={startPicked}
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
            <p className="mb-2 text-sm text-[var(--muted)]">
              Optional. When the clock reaches this time it stops, counts hours,
              and can add them to your calendar.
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
                onClick={setCloseTime}
                className="rounded-xl border border-[var(--night)]/50 px-4 py-2.5 text-sm font-semibold text-[var(--night)] transition hover:bg-[var(--night)]/10"
              >
                Set close time
              </button>
            </div>
            {event.scheduledEndAt ? (
              <p className="mt-2 text-sm text-[var(--night)]">
                Close set for{" "}
                {new Date(event.scheduledEndAt).toLocaleString()}
                {" · "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => tracker.clearScheduledEnd(event.id)}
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
            onClick={stopNow}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--danger)] px-5 py-4 text-sm font-bold text-white transition hover:brightness-110"
          >
            <Square className="h-4 w-4 fill-current" />
            Stop clock & count hours ({formatDuration(split.totalMs)})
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
                onClick={setCloseTime}
                className="rounded-xl border border-[var(--night)]/50 px-4 py-2.5 text-sm font-semibold text-[var(--night)] transition hover:bg-[var(--night)]/10"
              >
                Auto-close then
              </button>
            </div>
            {event.scheduledEndAt ? (
              <p className="text-sm text-[var(--night)]">
                Will close at {new Date(event.scheduledEndAt).toLocaleString()}
                {" · "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => tracker.clearScheduledEnd(event.id)}
                >
                  Clear
                </button>
              </p>
            ) : (
              <p className="text-sm text-[var(--muted)]">
                Keep this page open so the auto-close can fire.
              </p>
            )}
          </div>
        </section>
      ) : null}

      {phase === "finished" ? (
        <section className="glass mb-6 space-y-3 rounded-2xl p-5">
          <h2 className="font-display text-xl">Done</h2>
          <p className="text-sm text-[var(--muted)]">
            {formatDuration(split.totalMs)} total · day{" "}
            {formatDuration(split.dayMs)} · night {formatDuration(split.nightMs)}{" "}
            · weekend {formatDuration(split.weekendMs)}
          </p>
          <button
            type="button"
            onClick={() => tracker.pushEventToCalendar(event.id)}
            className="w-full rounded-xl bg-[var(--night)] px-4 py-3 text-sm font-bold text-[#1a1200]"
          >
            Add to calendar again
          </button>
        </section>
      ) : null}
    </div>
  );
}
