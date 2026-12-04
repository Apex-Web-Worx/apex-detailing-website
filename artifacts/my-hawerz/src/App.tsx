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
    <div className="safe-pad relative mx-auto min-h-screen max-w-lg px-3 pb-10 pt-4">
      <header className="animate-rise mb-5">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--night)]">
          Night 10pm–6am · Sat–Sun weekend
        </p>
        <h1 className="font-display mt-2 text-4xl leading-none text-[var(--brand)]">
          My hawerz
        </h1>
        <p className="mt-2 text-sm text-[var(--muted)]">
          Create an event, tap dates on the calendar, clock each day.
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

      <section className="mb-4">
        <HourMeter label="This week" split={weekSplit} compact />
      </section>

      <section className="mb-5">
        <CreateEventForm onCreate={handleCreate} />
      </section>

      <section className="mb-5">
        <div className="mb-2">
          <h2 className="font-display text-xl">Events</h2>
        </div>
        <EventList
          events={tracker.events.slice(0, 40)}
          now={now}
          onOpen={openEvent}
          onDelete={tracker.deleteEvent}
        />
      </section>

      <SettingsPanel
        settings={tracker.settings}
        onChange={tracker.updateSettings}
        onPinHere={tracker.pinWorkplaceHere}
      />

      <footer className="mt-6 text-center text-[11px] text-[var(--muted)]">
        Hours stay on this phone.
      </footer>
    </div>
  );
}
