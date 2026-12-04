import { motion } from "framer-motion";
import { MapPin, Moon, Play, Square } from "lucide-react";
import { useMemo } from "react";
import { CreateEventForm } from "@/components/CreateEventForm";
import { EventList } from "@/components/EventList";
import { HourMeter } from "@/components/HourMeter";
import { SettingsPanel } from "@/components/SettingsPanel";
import { useNow } from "@/hooks/useNow";
import { useTonyHours } from "@/hooks/useTonyHours";
import { distanceMeters } from "@/lib/geo";
import { eventSplit, sumSplits } from "@/lib/hours";

export default function App() {
  const tracker = useTonyHours();
  const now = useNow(1000);

  const activeSplit = useMemo(
    () =>
      tracker.activeEvent
        ? eventSplit(tracker.activeEvent, now)
        : null,
    [tracker.activeEvent, now],
  );

  const weekSplit = useMemo(
    () => sumSplits(tracker.weekEvents, now),
    [tracker.weekEvents, now],
  );

  const distanceLabel = useMemo(() => {
    if (!tracker.fix) return null;
    const meters = distanceMeters(tracker.fix, tracker.settings.workplace);
    if (meters < 1000) return `${Math.round(meters)} m away`;
    return `${(meters / 1000).toFixed(1)} km away`;
  }, [tracker.fix, tracker.settings.workplace]);

  const statusCopy = tracker.activeEvent
    ? `On event: ${tracker.activeEvent.name}`
    : {
        idle: "Location tracking off",
        locating: "Finding your position…",
        inside: `Inside ${tracker.settings.workplace.name}`,
        outside: `Outside ${tracker.settings.workplace.name}`,
        denied: "Location off — create an event or Clock in",
        error: "Location unavailable — create an event or Clock in",
      }[tracker.status];

  return (
    <div className="relative mx-auto min-h-screen max-w-3xl px-4 pb-16 pt-8 sm:px-6">
      <header className="animate-rise mb-8">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--night)]">
          Night 10:00 PM – 6:00 AM · Weekend Sat–Sun
        </p>
        <h1 className="font-display mt-3 text-5xl leading-none text-[var(--brand)] sm:text-6xl">
          Tony Hours
        </h1>
        <p className="mt-3 max-w-xl text-base text-[var(--muted)] sm:text-lg">
          Create named events (e.g. “date with Destiny”), count every hour from
          start till end, split night and weekend time, then drop the totals on
          your calendar.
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
              “{tracker.pendingCalendarEvent.name}” finished with counted hours.
              Add day / night / weekend totals to your calendar.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="rounded-lg bg-[var(--night)] px-3 py-2 text-xs font-bold text-[#1a1200]"
                onClick={() =>
                  tracker.pushEventToCalendar(
                    tracker.pendingCalendarEvent!.id,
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

      <section className="mb-6 grid gap-4 sm:grid-cols-[1.2fr_0.8fr]">
        <div className="glass animate-rise rounded-2xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
                Status
              </p>
              <p className="mt-2 flex items-center gap-2 text-xl font-semibold">
                <MapPin className="h-5 w-5 text-[var(--day)]" />
                {statusCopy}
              </p>
              {distanceLabel ? (
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {distanceLabel}
                  {tracker.fix
                    ? ` · ±${Math.round(tracker.fix.accuracyMeters)} m GPS`
                    : null}
                </p>
              ) : (
                <p className="mt-1 text-sm text-[var(--muted)]">
                  Example: 9:00 AM → 1:00 AM = 16h total, 3h night (10pm–1am).
                </p>
              )}
            </div>
            <Moon className="h-8 w-8 text-[var(--night)] opacity-80" />
          </div>

          <div className="mt-6 flex flex-wrap gap-3">
            {tracker.activeEvent ? (
              <button
                type="button"
                onClick={() => tracker.clockOut("manual")}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--danger)] px-5 py-3 text-sm font-bold text-white transition hover:brightness-110"
              >
                <Square className="h-4 w-4 fill-current" />
                End & count hours
              </button>
            ) : (
              <button
                type="button"
                onClick={() => tracker.clockIn("manual")}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--live)] px-5 py-3 text-sm font-bold text-[#062416] transition hover:brightness-110"
              >
                <Play className="h-4 w-4 fill-current" />
                Clock in at {tracker.settings.workplace.name}
              </button>
            )}
          </div>
        </div>

        <HourMeter
          label={tracker.activeEvent ? "This event" : "This week"}
          split={activeSplit ?? weekSplit}
          live={Boolean(tracker.activeEvent)}
        />
      </section>

      {tracker.activeEvent && activeSplit ? (
        <section className="mb-6">
          <HourMeter label="This week (including live)" split={weekSplit} />
        </section>
      ) : null}

      <section className="mb-8">
        <CreateEventForm
          workplaceName={tracker.settings.workplace.name}
          onCreate={tracker.createEvent}
        />
      </section>

      <section className="mb-8">
        <div className="mb-4">
          <h2 className="font-display text-2xl">Events</h2>
          <p className="text-sm text-[var(--muted)]">
            Finished events list total, day, night (10pm–6am), and weekend hours
            — then sync to Google Calendar.
          </p>
        </div>
        <EventList
          events={tracker.events.slice(0, 40)}
          now={now}
          onDelete={tracker.deleteEvent}
          onCalendar={tracker.pushEventToCalendar}
          onEnd={tracker.endEventById}
        />
      </section>

      <SettingsPanel
        settings={tracker.settings}
        onChange={tracker.updateSettings}
        onPinHere={tracker.pinWorkplaceHere}
      />

      <footer className="mt-10 text-center text-xs text-[var(--muted)]">
        Hours stay on this device. Night = 10:00 PM–6:00 AM. Weekend =
        Saturday–Sunday.
      </footer>
    </div>
  );
}
