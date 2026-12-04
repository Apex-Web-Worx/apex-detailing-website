import { motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CreateEventForm } from "@/components/CreateEventForm";
import { EventClockPage } from "@/components/EventClockPage";
import { EventList } from "@/components/EventList";
import { SettingsPanel } from "@/components/SettingsPanel";
import { useNow } from "@/hooks/useNow";
import { useTonyHours } from "@/hooks/useTonyHours";
import {
  formatDuration,
  formatHoursDecimal,
  sumSplits,
  type EventPlaceInput,
} from "@/lib/hours";
import { loadLastEventId, saveLastEventId } from "@/lib/storage";
import { browserTimeZone } from "@/lib/tz";

function readRouteEventId(): string | null {
  const hash = window.location.hash.replace(/^#/, "");
  const match = /^\/event\/([^/]+)$/.exec(hash);
  return match?.[1] ?? null;
}

function initialRouteEventId(): string | null {
  if (typeof window === "undefined") return null;
  return readRouteEventId() || loadLastEventId();
}

export default function App() {
  const tracker = useTonyHours();
  const now = useNow(1000);
  const [routeEventId, setRouteEventId] = useState<string | null>(
    initialRouteEventId,
  );

  useEffect(() => {
    const onHash = () => setRouteEventId(readRouteEventId());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Reopen the same event after leaving the site (no hash → restore last event).
  useEffect(() => {
    if (!routeEventId) return;
    saveLastEventId(routeEventId);
    if (!readRouteEventId()) {
      window.location.hash = `/event/${routeEventId}`;
    }
  }, [routeEventId]);

  const openEvent = useCallback((id: string) => {
    saveLastEventId(id);
    window.location.hash = `/event/${id}`;
  }, []);

  const goHome = useCallback(() => {
    saveLastEventId(null);
    window.location.hash = "";
    setRouteEventId(null);
  }, []);

  const handleCreate = useCallback(
    (name: string, place: EventPlaceInput | null) => {
      const event = tracker.createEvent(name, place);
      openEvent(event.id);
    },
    [tracker, openEvent],
  );

  const routeEvent = useMemo(
    () =>
      routeEventId
        ? tracker.events.find((e) => e.id === routeEventId) ?? null
        : null,
    [tracker.events, routeEventId],
  );

  // Deleted / missing event — drop resume pointer and fall back home.
  useEffect(() => {
    if (routeEventId && !routeEvent) {
      saveLastEventId(null);
      if (readRouteEventId() === routeEventId) {
        window.location.hash = "";
      }
      setRouteEventId(null);
    }
  }, [routeEventId, routeEvent]);

  // Home week strip uses the phone zone; each event uses its own city zone.
  const homeTz = browserTimeZone();
  const weekSplit = useMemo(
    () => sumSplits(tracker.weekEvents, now, homeTz),
    [tracker.weekEvents, now, homeTz],
  );

  if (routeEventId && routeEvent) {
    return (
      <EventClockPage
        event={routeEvent}
        tracker={tracker}
        onBack={goHome}
      />
    );
  }

  const weekTotal = Math.max(weekSplit.totalMs, 1);
  const dayPct = (weekSplit.dayMs / weekTotal) * 100;
  const nightPct = (weekSplit.nightMs / weekTotal) * 100;

  return (
    <div className="safe-pad relative mx-auto min-h-screen max-w-lg px-3 pb-10 pt-5">
      {tracker.pendingCalendarEvent ? (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-4 rounded-2xl border border-[var(--night)]/35 bg-[var(--night)]/12 px-3 py-3"
          role="status"
        >
          <p className="text-sm">
            {tracker.pendingCalendarEvent.day.name} done — add to calendar?
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="tap min-h-10 flex-1 rounded-xl bg-[var(--night)] text-sm font-bold text-[#1a1200]"
              onClick={() =>
                tracker.pushDayToCalendar(
                  tracker.pendingCalendarEvent!.event.id,
                  tracker.pendingCalendarEvent!.day.id,
                )
              }
            >
              Add
            </button>
            <button
              type="button"
              className="tap min-h-10 flex-1 rounded-xl border border-[var(--line)] text-sm font-semibold text-[var(--muted)]"
              onClick={tracker.dismissPendingCalendar}
            >
              Later
            </button>
          </div>
        </motion.div>
      ) : tracker.message ? (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-4 rounded-2xl border border-[var(--live)]/25 bg-[var(--live)]/10 px-3 py-2.5 text-sm"
          role="status"
        >
          <div className="flex items-start justify-between gap-3">
            <span>{tracker.message}</span>
            <button
              type="button"
              className="tap shrink-0 text-[var(--muted)]"
              onClick={tracker.clearMessage}
            >
              OK
            </button>
          </div>
        </motion.div>
      ) : null}

      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="hero-panel mb-5 overflow-hidden rounded-[1.75rem] px-5 pb-5 pt-6"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">
          This week
        </p>
        <p className="font-mono-num mt-3 text-[2.75rem] font-semibold leading-none tracking-tight">
          {formatDuration(weekSplit.totalMs)}
        </p>
        <p className="mt-2 text-sm text-[var(--muted)]">
          {formatHoursDecimal(weekSplit.totalMs)} hours
        </p>

        <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-black/35">
          <motion.div
            className="bg-[var(--day)]"
            initial={{ width: 0 }}
            animate={{ width: `${dayPct}%` }}
            transition={{ duration: 0.7, ease: "easeOut" }}
          />
          <motion.div
            className="bg-[var(--night)]"
            initial={{ width: 0 }}
            animate={{ width: `${nightPct}%` }}
            transition={{ duration: 0.7, ease: "easeOut", delay: 0.08 }}
          />
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--day)]">
              Day
            </p>
            <p className="font-mono-num mt-1 text-lg font-semibold">
              {formatDuration(weekSplit.dayMs)}
            </p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--night)]">
              Night
            </p>
            <p className="font-mono-num mt-1 text-lg font-semibold">
              {formatDuration(weekSplit.nightMs)}
            </p>
          </div>
        </div>
      </motion.section>

      <section className="mb-5">
        <CreateEventForm onCreate={handleCreate} />
      </section>

      <section className="mb-5">
        <div className="mb-2 flex items-end justify-between px-0.5">
          <h2 className="font-display text-lg tracking-tight">Events</h2>
          <span className="text-xs text-[var(--muted)]">
            {tracker.events.length}
          </span>
        </div>
        <EventList
          events={tracker.events.slice(0, 40)}
          now={now}
          onOpen={openEvent}
          onDelete={tracker.deleteEvent}
        />
      </section>

      <details className="group mb-2">
        <summary className="tap list-none cursor-pointer rounded-2xl border border-[var(--line)] bg-[var(--bg-1)]/50 px-4 py-3 text-sm font-semibold text-[var(--muted)] marker:content-none [&::-webkit-details-marker]:hidden">
          <span className="flex items-center justify-between">
            Settings
            <span className="text-xs transition group-open:rotate-180">▾</span>
          </span>
        </summary>
        <div className="mt-2">
          <SettingsPanel
            settings={tracker.settings}
            onChange={tracker.updateSettings}
            onPurgeCalendar={tracker.purgeCalendarEntries}
            onTelegramTest={tracker.sendTelegramTest}
          />
        </div>
      </details>
    </div>
  );
}
