import { motion } from "framer-motion";
import { Settings } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrandHero, BrandMark } from "@/components/BrandMark";
import { CalendarOfferSheet } from "@/components/CalendarOfferSheet";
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
import { invoiceRatesFromSettings } from "@/lib/invoice";
import {
  readTelegramActionFromLocation,
  type TelegramAction,
} from "@/lib/notify";
import { loadLastEventId, saveLastEventId } from "@/lib/storage";
import { browserTimeZone } from "@/lib/tz";

function readRoute(): { eventId: string | null; settings: boolean } {
  const hash = window.location.hash.replace(/^#/, "");
  if (hash.startsWith("/telegram/") || readTelegramActionFromLocation()) {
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
  if (readTelegramActionFromLocation()) {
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
  const listRates = useMemo(
    () => invoiceRatesFromSettings(tracker.settings),
    [
      tracker.settings.invoiceDayRate,
      tracker.settings.invoiceTravelRate,
      tracker.settings.invoiceUnder10Rate,
      tracker.settings.invoiceOver14Rate,
    ],
  );
  const [route, setRoute] = useState(initialRoute);
  const routeEventId = route.eventId;
  const showSettings = route.settings;
  const [pendingTelegramStop, setPendingTelegramStop] =
    useState<TelegramAction | null>(null);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const handleTelegramDecisionRef = useRef(tracker.handleTelegramDecision);
  handleTelegramDecisionRef.current = tracker.handleTelegramDecision;

  const clearTelegramDeepLink = useCallback((eventId: string) => {
    saveLastEventId(eventId);
    // Drop ?tg=… query (and legacy hash) so refresh doesn’t re-apply.
    window.location.replace(
      `${window.location.pathname}#/event/${eventId}`,
    );
  }, []);

  // Yes from Telegram applies immediately; No asks for an on-screen confirm first.
  useEffect(() => {
    const applyTelegram = () => {
      const decision = readTelegramActionFromLocation();
      if (!decision) return;
      if (decision.action === "stop") {
        setPendingTelegramStop(decision);
        return;
      }
      handleTelegramDecisionRef.current(
        decision.action,
        decision.eventId,
        decision.dayId,
        decision.hours,
        decision.nonce,
      );
      clearTelegramDeepLink(decision.eventId);
    };
    applyTelegram();
    window.addEventListener("hashchange", applyTelegram);
    window.addEventListener("popstate", applyTelegram);
    return () => {
      window.removeEventListener("hashchange", applyTelegram);
      window.removeEventListener("popstate", applyTelegram);
    };
  }, [clearTelegramDeepLink]);

  // Reopen the same event after leaving the site (no hash → restore last event).
  useEffect(() => {
    if (showSettings) return;
    if (readTelegramActionFromLocation() || pendingTelegramStop) return;
    if (!routeEventId) return;
    saveLastEventId(routeEventId);
    const current = readRoute();
    if (!current.eventId && !current.settings) {
      window.location.hash = `/event/${routeEventId}`;
    }
  }, [routeEventId, showSettings, pendingTelegramStop]);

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

  const confirmTelegramStop = useCallback(() => {
    const decision = pendingTelegramStop;
    if (!decision) return;
    setPendingTelegramStop(null);
    handleTelegramDecisionRef.current(
      "stop",
      decision.eventId,
      decision.dayId,
      decision.hours,
      decision.nonce,
    );
    clearTelegramDeepLink(decision.eventId);
  }, [pendingTelegramStop, clearTelegramDeepLink]);

  const cancelTelegramStop = useCallback(() => {
    const decision = pendingTelegramStop;
    setPendingTelegramStop(null);
    if (decision) clearTelegramDeepLink(decision.eventId);
  }, [pendingTelegramStop, clearTelegramDeepLink]);

  const routeEvent = useMemo(
    () =>
      routeEventId
        ? tracker.events.find((e) => e.id === routeEventId) ?? null
        : null,
    [tracker.events, routeEventId],
  );

  // Deleted / missing event — wait briefly for cloud settle, then fall back home.
  // Instant redirect during a sync flash looked like a white/blank mobile screen.
  const [missingEventReady, setMissingEventReady] = useState(false);
  useEffect(() => {
    if (showSettings || !routeEventId || routeEvent) {
      setMissingEventReady(false);
      return;
    }
    const t = window.setTimeout(() => setMissingEventReady(true), 2200);
    return () => window.clearTimeout(t);
  }, [routeEventId, routeEvent, showSettings]);

  useEffect(() => {
    if (showSettings) return;
    if (!missingEventReady || !routeEventId || routeEvent) return;
    saveLastEventId(null);
    if (readRoute().eventId === routeEventId) {
      window.location.hash = "";
    }
    setRoute({ eventId: null, settings: false });
  }, [missingEventReady, routeEventId, routeEvent, showSettings]);

  // Home week strip uses the phone zone; each event uses its own city zone.
  const homeTz = browserTimeZone();
  const weekSplit = useMemo(
    () => sumSplits(tracker.weekEvents, now, homeTz),
    [tracker.weekEvents, now, homeTz],
  );

  const stopConfirm = pendingTelegramStop ? (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-4 sm:items-center">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--bg-1)] p-4 shadow-xl"
        role="alertdialog"
        aria-labelledby="tg-stop-title"
        aria-describedby="tg-stop-desc"
      >
        <h2 id="tg-stop-title" className="font-display text-xl tracking-tight">
          Clock out from Telegram?
        </h2>
        <p id="tg-stop-desc" className="mt-2 text-sm text-[var(--muted)]">
          A Telegram “No” link asked hawerz to stop the live day. Confirm only if
          you tapped that button yourself.
        </p>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            className="tap min-h-11 flex-1 rounded-xl bg-[var(--danger)] text-sm font-bold text-white"
            onClick={confirmTelegramStop}
          >
            Yes, clock out
          </button>
          <button
            type="button"
            className="tap min-h-11 flex-1 rounded-xl border border-[var(--line)] text-sm font-semibold"
            onClick={cancelTelegramStop}
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </div>
  ) : null;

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

  const calendarOffer = tracker.calendarOfferEvent ? (
    <CalendarOfferSheet
      event={tracker.calendarOfferEvent.event}
      day={tracker.calendarOfferEvent.day}
      replacing={tracker.calendarOfferEvent.replacing}
      onSynced={tracker.confirmCalendarOffer}
      onDismiss={tracker.dismissCalendarOffer}
    />
  ) : null;

  if (showSettings) {
    return (
      <div className="safe-pad relative mx-auto min-h-screen max-w-lg px-3 pb-10 pt-5 md:max-w-2xl">
        {stopConfirm}
        {hourPrompt}
        {calendarOffer}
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
        {tracker.message ? (
          <div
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
          </div>
        ) : null}
        <SettingsPanel
          settings={tracker.settings}
          onChange={tracker.updateSettings}
          onPurgeCalendar={tracker.purgeCalendarEntries}
          onTelegramTest={tracker.sendTelegramTest}
          onHourAlertTest={tracker.showHourAlertTest}
          onSyncNow={tracker.syncNow}
          statusMessage={tracker.message}
        />
      </div>
    );
  }

  if (routeEventId && routeEvent) {
    return (
      <>
        {stopConfirm}
        {hourPrompt}
        {calendarOffer}
        <EventClockPage
          event={routeEvent}
          tracker={tracker}
          onBack={goHome}
          onOpenSettings={openSettings}
        />
      </>
    );
  }

  if (routeEventId && !routeEvent && !missingEventReady) {
    return (
      <div className="safe-pad relative mx-auto flex min-h-[100dvh] max-w-lg flex-col items-center justify-center gap-3 px-3 pb-10 pt-5 text-center md:max-w-2xl">
        {stopConfirm}
        {hourPrompt}
        {calendarOffer}
        <BrandMark size="md" />
        <p className="font-display text-xl tracking-tight">Loading event…</p>
        <p className="text-sm text-[var(--muted)]">
          Syncing your hours — hang on a second.
        </p>
      </div>
    );
  }

  const weekTotal = Math.max(weekSplit.totalMs, 1);
  const dayPct = (weekSplit.dayMs / weekTotal) * 100;
  const nightPct = (weekSplit.nightMs / weekTotal) * 100;

  return (
    <div className="safe-pad relative mx-auto min-h-[100dvh] max-w-lg overflow-x-hidden px-3 pb-8 pt-2 md:max-w-4xl md:pt-3">
      {stopConfirm}
      {hourPrompt}
      {calendarOffer}
      <div className="sticky top-[env(safe-area-inset-top)] z-20 -mx-3 mb-2 border-b border-[var(--line)] bg-[var(--bg-0)]/95 px-3 py-1.5 backdrop-blur-md md:mb-3 md:py-2">
        <div className="flex items-center justify-between gap-2">
          <BrandMark size="sm" />
          <button
            type="button"
            onClick={openSettings}
            className="tap inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--bg-1)]/60"
            aria-label="Settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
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

      <section className="hero-panel mb-3 overflow-hidden rounded-2xl px-3 py-2.5 md:hidden">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">
              Week split
            </p>
            <p className="font-mono-num mt-1 text-xl font-semibold leading-none tracking-tight">
              {formatHoursDecimal(weekSplit.totalMs)} h
            </p>
          </div>
          <div className="flex shrink-0 gap-4">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--day)]">
                Day
              </p>
              <p className="font-mono-num mt-0.5 text-sm font-semibold">
                {formatDuration(weekSplit.dayMs)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--night)]">
                Night
              </p>
              <p className="font-mono-num mt-0.5 text-sm font-semibold">
                {formatDuration(weekSplit.nightMs)}
              </p>
            </div>
          </div>
        </div>
        <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-black/35">
          <div
            className="bg-[var(--day)]"
            style={{ width: `${dayPct}%` }}
          />
          <div
            className="bg-[var(--night)]"
            style={{ width: `${nightPct}%` }}
          />
        </div>
        {weekSplit.overtimeMs > 0 ? (
          <p className="mt-1.5 text-[11px] text-[var(--muted)]">
            OT{" "}
            <span className="font-mono-num font-semibold text-[var(--ot)]">
              {formatDuration(weekSplit.overtimeMs)}
            </span>
          </p>
        ) : null}
      </section>

      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0.06 }}
        className="hero-panel mb-5 hidden overflow-hidden rounded-[1.75rem] px-5 pb-5 pt-5 md:block"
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
        {weekSplit.overtimeMs > 0 ? (
          <p className="mt-3 text-xs text-[var(--muted)]">
            Overtime (info · after 8h/day):{" "}
            <span className="font-mono-num font-semibold text-[var(--ot)]">
              {formatDuration(weekSplit.overtimeMs)}
            </span>
          </p>
        ) : null}
      </motion.section>

      <section className="mb-5 hidden md:block">
        <CreateEventForm onCreate={handleCreate} />
      </section>

      <section className="mb-4 md:mb-5">
        <div className="mb-2 flex items-end justify-between px-0.5">
          <h2 className="font-display text-lg tracking-tight">Events</h2>
          <span className="text-xs text-[var(--muted)]">
            {tracker.events.length}
          </span>
        </div>
        <EventList
          events={tracker.events}
          now={now}
          rates={listRates}
          onOpen={openEvent}
          onDelete={tracker.deleteEvent}
        />
      </section>

      <section className="mb-5 md:hidden">
        <CreateEventForm onCreate={handleCreate} startCollapsed />
      </section>

    </div>
  );
}
