import { motion } from "framer-motion";
import { Settings } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandHero, BrandMark } from "@/components/BrandMark";
import { CreateEventForm } from "@/components/CreateEventForm";
import { EventClockPage } from "@/components/EventClockPage";
import { EventList } from "@/components/EventList";
import { HourAlertPrompt } from "@/components/HourAlertPrompt";
import { SettingsPanel } from "@/components/SettingsPanel";
import { useNow } from "@/hooks/useNow";
import { useTonyHours } from "@/hooks/useTonyHours";
import {
  formatDuration,
  formatHoursDecimal,
  sumSplits,
  type EventPlaceInput,
} from "@/lib/hours";
import { readTelegramActionFromHash } from "@/lib/notify";
import { loadLastEventId, saveLastEventId } from "@/lib/storage";
import { browserTimeZone } from "@/lib/tz";

function readRoute(): { eventId: string | null; settings: boolean } {
  const hash = window.location.hash.replace(/^#/, "");
  if (hash.startsWith("/telegram/")) {
    return { eventId: null, settings: false };
  }
  if (hash === "/settings" || hash.startsWith("/settings?")) {
    return { eventId: null, settings: true };
  }
  const match = /^\/event\/([^/]+)$/.exec(hash);
  return { eventId: match?.[1] ?? null, settings: false };
}

function initialRoute(): { eventId: string | null; settings: boolean } {
  if (typeof window === "undefined") {
    return { eventId: null, settings: false };
  }
  if (readTelegramActionFromHash()) {
    return { eventId: null, settings: false };
  }
  const route = readRoute();
  if (route.settings) return route;
  return {
    eventId: route.eventId || loadLastEventId(),
    settings: false,
  };
}

export default function App() {
  const tracker = useTonyHours();
  const now = useNow(1000);
  const [route, setRoute] = useState(initialRoute);
  const routeEventId = route.eventId;
  const showSettings = route.settings;

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const handleTelegramDecisionRef = useRef(tracker.handleTelegramDecision);
  handleTelegramDecisionRef.current = tracker.handleTelegramDecision;

  // Yes/No from Telegram opens this app and applies keep or clock-out.
  useEffect(() => {
    const applyTelegram = () => {
      const decision = readTelegramActionFromHash();
      if (!decision) return;
      handleTelegramDecisionRef.current(
        decision.action,
        decision.eventId,
        decision.dayId,
        decision.hours,
        decision.nonce,
      );
      saveLastEventId(decision.eventId);
      window.location.replace(
        `${window.location.pathname}${window.location.search}#/event/${decision.eventId}`,
      );
    };
    applyTelegram();
    window.addEventListener("hashchange", applyTelegram);
    return () => window.removeEventListener("hashchange", applyTelegram);
  }, []);

  // Reopen the same event after leaving the site (no hash → restore last event).
  useEffect(() => {
    if (showSettings) return;
    if (readTelegramActionFromHash()) return;
    if (!routeEventId) return;
    saveLastEventId(routeEventId);
    const current = readRoute();
    if (!current.eventId && !current.settings) {
      window.location.hash = `/event/${routeEventId}`;
    }
  }, [routeEventId, showSettings]);

  const openEvent = useCallback((id: string) => {
    saveLastEventId(id);
    window.location.hash = `/event/${id}`;
  }, []);

  const openSettings = useCallback(() => {
    window.location.hash = "/settings";
  }, []);

  const goHome = useCallback(() => {
    saveLastEventId(null);
    window.location.hash = "";
    setRoute({ eventId: null, settings: false });
  }, []);

  const leaveSettings = useCallback(() => {
    const last = loadLastEventId();
    if (last) {
      window.location.hash = `/event/${last}`;
      return;
    }
    window.location.hash = "";
    setRoute({ eventId: null, settings: false });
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
    if (showSettings) return;
    if (routeEventId && !routeEvent) {
      saveLastEventId(null);
      if (readRoute().eventId === routeEventId) {
        window.location.hash = "";
      }
      setRoute({ eventId: null, settings: false });
    }
  }, [routeEventId, routeEvent, showSettings]);

  // Home week strip uses the phone zone; each event uses its own city zone.
  const homeTz = browserTimeZone();
  const weekSplit = useMemo(
    () => sumSplits(tracker.weekEvents, now, homeTz),
    [tracker.weekEvents, now, homeTz],
  );

  const hourPrompt = tracker.pendingHourAlert ? (
    <HourAlertPrompt
      alert={tracker.pendingHourAlert}
      onYes={() =>
        tracker.handleTelegramDecision(
          "keep",
          tracker.pendingHourAlert!.eventId,
          tracker.pendingHourAlert!.dayId,
          tracker.pendingHourAlert!.hours,
        )
      }
      onNo={() =>
        tracker.handleTelegramDecision(
          "stop",
          tracker.pendingHourAlert!.eventId,
          tracker.pendingHourAlert!.dayId,
          tracker.pendingHourAlert!.hours,
        )
      }
    />
  ) : null;

  if (showSettings) {
    return (
      <div className="safe-pad relative mx-auto min-h-screen max-w-lg px-3 pb-10 pt-5">
        {hourPrompt}
        <div className="mb-4 flex items-center justify-between gap-3">
          <BrandMark size="md" />
          <button
            type="button"
            onClick={leaveSettings}
            className="tap inline-flex min-h-11 items-center gap-2 px-1 text-sm font-semibold text-[var(--muted)]"
          >
            ← Back
          </button>
        </div>
        <SettingsPanel
          settings={tracker.settings}
          onChange={tracker.updateSettings}
          onPurgeCalendar={tracker.purgeCalendarEntries}
          onTelegramTest={tracker.sendTelegramTest}
          onHourAlertTest={tracker.showHourAlertTest}
        />
      </div>
    );
  }

  if (routeEventId && routeEvent) {
    return (
      <>
        {hourPrompt}
        <EventClockPage
          event={routeEvent}
          tracker={tracker}
          onBack={goHome}
          onOpenSettings={openSettings}
        />
      </>
    );
  }

  const weekTotal = Math.max(weekSplit.totalMs, 1);
  const dayPct = (weekSplit.dayMs / weekTotal) * 100;
  const nightPct = (weekSplit.nightMs / weekTotal) * 100;

  return (
    <div className="safe-pad relative mx-auto min-h-screen max-w-lg px-3 pb-10 pt-5">
      {hourPrompt}
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={openSettings}
          className="tap inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg-1)]/60 px-3 text-sm font-semibold"
        >
          <Settings className="h-4 w-4" />
          Settings
        </button>
      </div>

      <BrandHero weekLabel={formatDuration(weekSplit.totalMs)} />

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
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0.06 }}
        className="hero-panel mb-5 overflow-hidden rounded-[1.75rem] px-5 pb-5 pt-5"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">
          Week split
        </p>
        <p className="font-mono-num mt-2 text-[2rem] font-semibold leading-none tracking-tight">
          {formatHoursDecimal(weekSplit.totalMs)} h
        </p>

        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-black/35">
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

      <button
        type="button"
        onClick={openSettings}
        className="tap mb-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-[var(--line)] bg-[var(--bg-1)]/50 text-sm font-semibold"
      >
        <Settings className="h-4 w-4" />
        Settings · alerts & Telegram
      </button>
    </div>
  );
}
