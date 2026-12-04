import { motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CreateEventForm } from "@/components/CreateEventForm";
import { EventClockPage } from "@/components/EventClockPage";
import { EventList } from "@/components/EventList";
import { HourMeter } from "@/components/HourMeter";
import { SettingsPanel } from "@/components/SettingsPanel";
import { useNow } from "@/hooks/useNow";
import { useTonyHours } from "@/hooks/useTonyHours";
import { sumSplits } from "@/lib/hours";

function readRouteEventId(): string | null {
  const hash = window.location.hash.replace(/^#/, "");
  const match = /^\/event\/([^/]+)$/.exec(hash);
  return match?.[1] ?? null;
}

export default function App() {
  const tracker = useTonyHours();
  const now = useNow(1000);
  const [routeEventId, setRouteEventId] = useState<string | null>(() =>
    typeof window === "undefined" ? null : readRouteEventId(),
  );

  useEffect(() => {
    const onHash = () => setRouteEventId(readRouteEventId());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const openEvent = useCallback((id: string) => {
    window.location.hash = `/event/${id}`;
  }, []);

  const goHome = useCallback(() => {
    window.location.hash = "";
  }, []);

  const handleCreate = useCallback(
    (name: string) => {
      const event = tracker.createEvent(name);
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

  const weekSplit = useMemo(
    () => sumSplits(tracker.weekEvents, now),
    [tracker.weekEvents, now],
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

  if (routeEventId && !routeEvent) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-[var(--muted)]">Event not found.</p>
        <button
          type="button"
          onClick={goHome}
          className="mt-4 text-sm font-semibold text-[var(--day)]"
        >
          Back home
        </button>
      </div>
    );
  }

  return (
    <div className="relative mx-auto min-h-screen max-w-3xl px-4 pb-16 pt-8 sm:px-6">
      <header className="animate-rise mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--night)]">
          Night 10:00 PM – 6:00 AM · Weekend Sat–Sun
        </p>
        <h1 className="font-display mt-3 text-5xl leading-none text-[var(--brand)] sm:text-6xl">
          My hawerz
        </h1>
        <p className="mt-3 max-w-xl text-base text-[var(--muted)] sm:text-lg">
          Create an event, pick calendar dates (e.g. Dec 1–11), rename days,
          mark FLY IN / FLY OUT, then clock each day — overnight is fine.
        </p>
      </header>

      {tracker.pendingCalendarEvent ? (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-5 rounded-xl border border-[var(--night)]/40 bg-[var(--night)]/10 px-4 py-3"
          role="status"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              “{tracker.pendingCalendarEvent.event.name} /{" "}
              {tracker.pendingCalendarEvent.day.name}” stopped with counted
              hours.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-lg bg-[var(--night)] px-3 py-2 text-xs font-bold text-[#1a1200]"
                onClick={() =>
                  tracker.pushDayToCalendar(
                    tracker.pendingCalendarEvent!.event.id,
                    tracker.pendingCalendarEvent!.day.id,
                  )
                }
              >
                Add to calendar
              </button>
              <button
                type="button"
                className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--muted)]"
                onClick={tracker.dismissPendingCalendar}
              >
                Later
              </button>
            </div>
          </div>
        </motion.div>
      ) : tracker.message ? (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-5 rounded-xl border border-[var(--live)]/30 bg-[var(--live)]/10 px-4 py-3 text-sm"
          role="status"
        >
          <div className="flex items-start justify-between gap-3">
            <span>{tracker.message}</span>
            <button
              type="button"
              className="text-[var(--muted)] hover:text-white"
              onClick={tracker.clearMessage}
            >
              Dismiss
            </button>
          </div>
        </motion.div>
      ) : null}

      <section className="mb-6">
        <HourMeter label="This week" split={weekSplit} />
      </section>

      <section className="mb-8">
        <CreateEventForm onCreate={handleCreate} />
      </section>

      <section className="mb-8">
        <div className="mb-4">
          <h2 className="font-display text-2xl">Events</h2>
          <p className="text-sm text-[var(--muted)]">
            Open an event to set days and clock each one.
          </p>
        </div>
        <EventList
          events={tracker.events.slice(0, 40)}
          now={now}
          onOpen={openEvent}
          onDelete={tracker.deleteEvent}
          onCalendarDay={tracker.pushDayToCalendar}
        />
      </section>

      <SettingsPanel
        settings={tracker.settings}
        onChange={tracker.updateSettings}
        onPinHere={tracker.pinWorkplaceHere}
      />

      <footer className="mt-10 text-center text-xs text-[var(--muted)]">
        Hours stay on this device. Name days however you like — Day 1, Day 2,
        Opening night, etc.
      </footer>
    </div>
  );
}
