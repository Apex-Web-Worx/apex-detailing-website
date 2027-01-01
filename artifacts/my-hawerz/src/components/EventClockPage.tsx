import { ArrowLeft, ChevronDown, Play, Settings, Square } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BrandMark } from "@/components/BrandMark";
import { EventClientReport } from "@/components/EventClientReport";
import { EventInvoice } from "@/components/EventInvoice";
import { HourMeter } from "@/components/HourMeter";
import { RangeCalendar } from "@/components/RangeCalendar";
import { useNow } from "@/hooks/useNow";
import type { useTonyHours } from "@/hooks/useTonyHours";
import { distanceMeters } from "@/lib/geo";
import {
  autoStopDeadlineMs,
  DAY_BILLING_CHOICES,
  dayBillingChoices,
  dayCombinedSplit,
  dayNeedsDeleteConfirm,
  dayPhase,
  dayPrimaryChoice,
  daySplit,
  eventBillingChoices,
  eventSplit,
  formatDuration,
  formatLocalDate,
  parseLocalDate,
  toggleBillingChoice,
  VIRTUAL_DAY_LABEL,
  workplaceForEvent,
  type DayBillingChoice,
  type EventDay,
  type HourEvent,
} from "@/lib/hours";
import {
  countingSystemForChoice,
  estimateAcoladOnsiteEventEarnings,
  estimateDayChoiceEarnings,
  estimateTonyOnsiteEventEarnings,
  formatMoneyShort,
  invoiceRatesFromSettings,
  ONSITE_T_LABEL,
  ONSITE_X_LABEL,
  type InvoiceRates,
} from "@/lib/invoice";
import {
  effectiveTimeZone,
  formatZonedDateTime,
  fromZonedInputValue,
  shortTimeZoneLabel,
  toZonedInputValue,
  zonedWallTimeToUtc,
} from "@/lib/tz";
import { estimateVirtualEventEarnings } from "@/lib/virtualRates";

function defaultRangeStart(): string {
  return formatLocalDate(new Date());
}

function defaultRangeEnd(): string {
  const d = new Date();
  d.setDate(d.getDate() + 10);
  return formatLocalDate(d);
}

function defaultsForDay(
  day: EventDay,
  timeZone?: string | null,
): { start: string; end: string } {
  const dateIso =
    day.calendarDate ||
    formatLocalDate(new Date());
  const [y, mo, d] = dateIso.split("-").map(Number);
  const tz = effectiveTimeZone(timeZone);
  const start = zonedWallTimeToUtc(y!, mo! - 1, d!, 9, 0, 0, tz);
  const end = zonedWallTimeToUtc(y!, mo! - 1, d!, 17, 0, 0, tz);
  return {
    start: toZonedInputValue(start, tz),
    end: toZonedInputValue(end, tz),
  };
}

function parsePicker(value: string, timeZone?: string | null): Date | null {
  return fromZonedInputValue(value, effectiveTimeZone(timeZone));
}

function isPastCalendarDay(day: EventDay, now: Date): boolean {
  if (!day.calendarDate) return false;
  const d = parseLocalDate(day.calendarDate);
  if (!d) return false;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return d.getTime() < today.getTime();
}

function phaseLabel(phase: ReturnType<typeof dayPhase>): string {
  if (phase === "ready") return "Ready";
  if (phase === "running") return "Live";
  return "Done";
}

export function EventClockPage({
  event,
  tracker,
  onBack,
  onOpenSettings,
}: {
  event: HourEvent;
  tracker: ReturnType<typeof useTonyHours>;
  onBack: () => void;
  onOpenSettings?: () => void;
}) {
  const now = useNow(1000);
  const nowMs = now.getTime();
  const place = useMemo(
    () => workplaceForEvent(event, tracker.settings.workplace),
    [event, tracker.settings.workplace],
  );
  const workTz = effectiveTimeZone(place.timeZone);
  // Primitive rate deps — avoid stale memo when settings object identity flaps
  // after vault sync while numbers stayed the same (or the reverse).
  const rates = useMemo(
    () => invoiceRatesFromSettings(tracker.settings),
    [
      tracker.settings.invoiceDayRate,
      tracker.settings.invoiceTravelRate,
      tracker.settings.invoiceUnder10Rate,
      tracker.settings.invoiceOver14Rate,
    ],
  );
  // Money/hours: key off clock + tag fields + nowMs so live ticks and label
  // toggles always refresh (object-identity useMemo was flaky after sync).
  const earningsKey = event.days
    .map(
      (d) =>
        `${d.id}:${d.startedAt ?? ""}:${d.endedAt ?? ""}:${Number(d.flyIn)}:${Number(d.flyOut)}:${Number(d.show)}:${Number(d.prep)}:${Number(d.loadOut)}:${d.invoiceRate ?? ""}:${d.labelsAt ?? ""}:${d.workType ?? ""}:${d.payer ?? ""}:${(d.billingChoices ?? []).join(",")}:${JSON.stringify(d.extraClocks ?? [])}`,
    )
    .join("|") + `|${(event.eventTypes ?? []).join(",")}:${event.eventTypesAt ?? ""}`;
  const selectedTypes = eventBillingChoices(event);
  const eventHours = useMemo(
    () => eventSplit(event, now, workTz),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- earningsKey covers day fields
    [earningsKey, nowMs, workTz, event],
  );
  const approxEarnings = useMemo(
    () => estimateTonyOnsiteEventEarnings(event, rates, { now, timeZone: workTz }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [earningsKey, nowMs, workTz, rates, event],
  );
  const acoladOnsiteApprox = useMemo(
    () => estimateAcoladOnsiteEventEarnings(event, { now, timeZone: workTz }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [earningsKey, nowMs, workTz, event],
  );
  const virtualApprox = useMemo(
    () => estimateVirtualEventEarnings(event, { now, timeZone: workTz }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [earningsKey, nowMs, workTz, event],
  );
  const typeHours = useMemo(() => {
    const hours: Record<DayBillingChoice, number> = {
      "onsite-x": 0,
      "onsite-t": 0,
      virtual: 0,
    };
    for (const day of event.days) {
      for (const choice of dayBillingChoices(day)) {
        hours[choice] += estimateDayChoiceEarnings(day, choice, rates, {
          now,
          timeZone: workTz,
        }).hoursMs;
      }
    }
    return hours;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [earningsKey, nowMs, workTz, rates, event]);
  const typeCards = selectedTypes
    .map((choice) => {
      const amount =
        choice === "onsite-t"
          ? approxEarnings.total
          : choice === "onsite-x"
            ? acoladOnsiteApprox.total
            : virtualApprox.total;
      const currency =
        choice === "onsite-t"
          ? approxEarnings.currency
          : choice === "onsite-x"
            ? acoladOnsiteApprox.currency
            : virtualApprox.currency;
      const hoursMs = typeHours[choice];
      const label =
        choice === "onsite-x"
          ? ONSITE_X_LABEL
          : choice === "onsite-t"
            ? ONSITE_T_LABEL
            : VIRTUAL_DAY_LABEL;
      return { choice, amount, currency, hoursMs, label };
    })
    .filter((card) => card.hoursMs > 0 || card.amount > 0);

  // Accordion open state is LOCAL only — syncing it via activeDayId made
  // phone + desktop fight (close on one side → reopen on the other).
  const [openDayId, setOpenDayId] = useState<string | null>(() => {
    const running = event.days.find((d) => dayPhase(d) === "running");
    return running?.id ?? null;
  });
  const prevRunningRef = useRef<string | null>(
    event.days.find((d) => dayPhase(d) === "running")?.id ?? null,
  );
  useEffect(() => {
    const runningId =
      event.days.find((d) => dayPhase(d) === "running")?.id ?? null;
    // Only auto-open when a day newly starts (here or from the other device).
    if (runningId && runningId !== prevRunningRef.current) {
      setOpenDayId(runningId);
    }
    prevRunningRef.current = runningId;
  }, [event.days]);

  const [rangeStart, setRangeStart] = useState(
    () => event.rangeStart || defaultRangeStart(),
  );
  const [rangeEnd, setRangeEnd] = useState(
    () => event.rangeEnd || defaultRangeEnd(),
  );
  const [showCal, setShowCal] = useState(!event.rangeStart);
  const [showTools, setShowTools] = useState(false);

  useEffect(() => {
    if (event.rangeStart) setRangeStart(event.rangeStart);
    if (event.rangeEnd) setRangeEnd(event.rangeEnd);
  }, [event.rangeStart, event.rangeEnd]);

  const distanceLabel = useMemo(() => {
    if (!tracker.fix) return null;
    if (
      typeof event.workplaceLat !== "number" ||
      typeof event.workplaceLng !== "number"
    ) {
      return null;
    }
    const meters = distanceMeters(tracker.fix, place);
    if (meters < 1000) return `${Math.round(meters)} m`;
    return `${(meters / 1000).toFixed(1)} km`;
  }, [tracker.fix, place, event.workplaceLat, event.workplaceLng]);

  const cityLabel =
    place.address?.split(",")[0]?.trim() ||
    (place.name !== "Workplace" ? place.name : null);

  const draftDayCount =
    rangeStart && rangeEnd
      ? Math.round(
          (new Date(`${rangeEnd}T12:00:00`).getTime() -
            new Date(`${rangeStart}T12:00:00`).getTime()) /
            86400000,
        ) + 1
      : 0;
  const savedDates = event.days
    .map((d) => d.calendarDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  const headerHasRange = Boolean(event.rangeStart && event.rangeEnd);
  const headerDayCount = headerHasRange
    ? event.days.length
    : showCal && draftDayCount > 0
      ? draftDayCount
      : event.days.length;
  const rangeSpanDays =
    event.rangeStart && event.rangeEnd
      ? Math.round(
          (new Date(`${event.rangeEnd}T12:00:00`).getTime() -
            new Date(`${event.rangeStart}T12:00:00`).getTime()) /
            86400000,
        ) + 1
      : 0;
  const scattered =
    savedDates.length > 0 && rangeSpanDays > 0 && rangeSpanDays !== savedDates.length;
  const headerRangeLabel = scattered
    ? savedDates
        .map((iso) => {
          const d = parseLocalDate(iso);
          return d
            ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
            : iso;
        })
        .join(", ")
    : headerHasRange
      ? `${event.rangeStart} → ${event.rangeEnd}`
      : showCal && rangeStart && rangeEnd && draftDayCount > 1
        ? `${rangeStart} → ${rangeEnd}`
        : "Pick dates";

  return (
    <div className="safe-pad relative mx-auto min-h-[100dvh] max-w-lg px-3 pb-8 pt-2 md:max-w-2xl">
      <div className="sticky top-[env(safe-area-inset-top)] z-20 -mx-3 mb-3 border-b border-[var(--line)] bg-[var(--bg-0)]/95 px-3 py-2 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="tap inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-semibold text-[var(--muted)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Events
          </button>
          <BrandMark size="sm" />
          {onOpenSettings ? (
            <button
              type="button"
              onClick={onOpenSettings}
              className="tap inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--line)]"
              aria-label="Settings"
            >
              <Settings className="h-4 w-4" />
            </button>
          ) : (
            <span className="w-11" />
          )}
        </div>
        <div className="mt-1.5 min-w-0">
          <div className="min-w-0">
            <h1 className="font-display break-words text-xl leading-tight tracking-tight sm:text-[1.65rem]">
              {event.name}
            </h1>
            <p className="mt-0.5 break-words text-[11px] text-[var(--muted)]">
              {[
                cityLabel,
                distanceLabel ? `${distanceLabel} away` : null,
                shortTimeZoneLabel(workTz),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="mt-2">
            <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
              <div>
                <p className="font-mono-num text-lg font-semibold leading-none">
                  {formatDuration(eventHours.totalMs)}
                </p>
                <p className="mt-0.5 text-[10px] uppercase tracking-wide text-[var(--muted)]">
                  Hours
                </p>
              </div>
              {typeCards.map((card) => (
                <div key={card.choice}>
                  <p
                    className={`font-mono-num text-lg font-semibold leading-none ${
                      card.choice === "virtual"
                        ? "text-[var(--night)]"
                        : "text-[var(--day)]"
                    }`}
                  >
                    {formatMoneyShort(card.amount, card.currency)}
                  </p>
                  <p className="mt-0.5 text-[10px] tracking-wide text-[var(--muted)]">
                    {card.label}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
        {!event.workplaceAddress ? (
          <button
            type="button"
            onClick={() => tracker.pinEventPlaceHere(event.id)}
            className="tap mt-2 text-xs font-semibold text-[var(--day)]"
          >
            Pin city from my location
          </button>
        ) : null}
      </div>

      {tracker.message ? (
        <div className="mb-3 rounded-xl border border-[var(--live)]/30 bg-[var(--live)]/10 px-3 py-2.5 text-sm">
          <div className="flex items-start justify-between gap-2">
            <span>{tracker.message}</span>
            <button
              type="button"
              className="tap shrink-0 px-2 text-[var(--muted)]"
              onClick={tracker.clearMessage}
            >
              OK
            </button>
          </div>
        </div>
      ) : null}

      <section className="glass mb-3 rounded-2xl p-3">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setShowCal((v) => !v);
          }}
          className="tap flex w-full items-center justify-between gap-2 py-1 text-left"
          aria-expanded={showCal}
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Dates
            </p>
            <p className="mt-0.5 text-sm font-semibold">
              {headerRangeLabel}
              <span className="font-normal text-[var(--muted)]">
                {" "}
                · {headerDayCount} day{headerDayCount === 1 ? "" : "s"}
              </span>
            </p>
          </div>
          <ChevronDown
            className={`h-4 w-4 text-[var(--muted)] transition ${
              showCal ? "rotate-180" : ""
            }`}
          />
        </button>
        {event.rangeStart && event.rangeEnd ? (
          <button
            type="button"
            onClick={() => tracker.pushEventPlaceholder(event.id)}
            className="tap mt-2 min-h-10 w-full rounded-xl border border-[var(--line)] text-xs font-semibold text-[var(--muted)]"
          >
            {event.placeholderSyncedAt
              ? "Re-add planned calendar block"
              : "Add planned calendar block"}
          </button>
        ) : null}
        {showCal ? (
          <div className="mt-3 border-t border-[var(--line)] pt-3">
            <RangeCalendar
              startIso={rangeStart}
              endIso={rangeEnd}
              selectedDates={event.days
                .map((d) => d.calendarDate)
                .filter((d): d is string => Boolean(d))}
              onChange={(s, e) => {
                setRangeStart(s);
                setRangeEnd(e);
              }}
              onApply={(s, e) => {
                setRangeStart(s);
                setRangeEnd(e);
                tracker.setEventDateRange(event.id, s, e);
                setShowCal(false);
              }}
              onApplyDays={(dates) => {
                const sorted = [...dates].sort();
                setRangeStart(sorted[0] || rangeStart);
                setRangeEnd(sorted[sorted.length - 1] || rangeEnd);
                tracker.setEventPickedDays(event.id, dates);
                setShowCal(false);
              }}
            />
          </div>
        ) : null}
      </section>

      <section className="glass mb-3 rounded-2xl p-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Event type
        </p>
        <p className="mt-1 text-sm leading-snug text-[var(--muted)]">
          Tap every type this event uses.
        </p>
        <div
          className="mt-3 grid grid-cols-1 gap-2"
          role="group"
          aria-label="Event type"
        >
          {DAY_BILLING_CHOICES.map((choice) => {
            const selected = selectedTypes.includes(choice.id);
            const virtual = choice.id === "virtual";
            return (
              <button
                key={choice.id}
                type="button"
                aria-pressed={selected}
                onClick={() => tracker.toggleEventType(event.id, choice.id)}
                className={`tap flex min-h-12 items-center justify-between rounded-2xl px-4 text-left text-sm font-bold ${
                  selected
                    ? virtual
                      ? "bg-[var(--night)] text-[#1a1200]"
                      : "bg-[var(--day)] text-[#041018]"
                    : "border border-[var(--line)] bg-[var(--bg-0)]/50 text-[var(--ink)]"
                }`}
              >
                <span>{choice.label}</span>
                <span
                  className={`text-[11px] font-semibold ${
                    selected
                      ? virtual
                        ? "text-[#1a1200]/70"
                        : "text-[#041018]/70"
                      : "text-[var(--muted)]"
                  }`}
                >
                  {selected ? "On" : "Off"}
                </span>
              </button>
            );
          })}
        </div>
        {typeCards.length > 0 ? (
          <div className="mt-3 space-y-2">
            {typeCards.map((card) => (
              <div
                key={card.choice}
                className="flex items-center justify-between rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/40 px-3 py-2.5"
              >
                <div>
                  <p className="text-sm font-semibold">{card.label}</p>
                  <p className="text-[11px] text-[var(--muted)]">
                    {formatDuration(card.hoursMs)}
                  </p>
                </div>
                <p
                  className={`font-mono-num text-base font-semibold ${
                    card.choice === "virtual"
                      ? "text-[var(--night)]"
                      : "text-[var(--day)]"
                  }`}
                >
                  ~{formatMoneyShort(card.amount, card.currency)}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <div className="mb-2 flex items-end justify-between px-0.5">
        <h2 className="font-display text-base tracking-tight">Days</h2>
        <span className="text-[11px] text-[var(--muted)]">
          Tap a day · rename at the top
        </span>
      </div>

      <ul className="mb-3 space-y-2">
        {event.days.map((day) => {
          const open = day.id === openDayId;
          return (
            <DayCard
              key={day.id}
              event={event}
              day={day}
              open={open}
              now={now}
              timeZone={workTz}
              rates={rates}
              tracker={tracker}
              eventTypes={selectedTypes}
              onToggle={() => {
                setOpenDayId(open ? null : day.id);
              }}
              pendingCalendar={
                tracker.pendingCalendarEvent?.day.id === day.id
              }
            />
          );
        })}
      </ul>

      <HourMeter label="Event total" split={eventHours} compact />

      <section className="glass mt-4 rounded-2xl p-3">
        <button
          type="button"
          onClick={() => setShowTools((v) => !v)}
          className="tap flex w-full items-center justify-between gap-2 py-1 text-left"
          aria-expanded={showTools}
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
              Report & invoice
            </p>
            <p className="mt-0.5 text-sm font-semibold">
              Client report, rates, Sheets export
            </p>
          </div>
          <ChevronDown
            className={`h-4 w-4 text-[var(--muted)] transition ${
              showTools ? "rotate-180" : ""
            }`}
          />
        </button>
        {showTools ? (
          <div className="mt-3 space-y-4 border-t border-[var(--line)] pt-3">
            <EventClientReport event={event} now={now} timeZone={workTz} />
            <EventInvoice
              event={event}
              now={now}
              timeZone={workTz}
              settings={tracker.settings}
              onChangeSettings={tracker.updateSettings}
              onChangeExpenses={(expenses) =>
                tracker.setEventInvoiceExpenses(event.id, expenses)
              }
              onChangeDayRate={(dayId, rate) =>
                tracker.setDayInvoiceRate(event.id, dayId, rate)
              }
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}

function ExtraClockFields({
  day,
  choice,
  timeZone,
  onSave,
}: {
  day: EventDay;
  choice: DayBillingChoice;
  timeZone?: string | null;
  onSave: (startedAt: string | null, endedAt: string | null) => void;
}) {
  const tz = effectiveTimeZone(timeZone);
  const extra = (day.extraClocks ?? []).find((row) => row.choice === choice);
  const defaults = defaultsForDay(day, timeZone);
  const [start, setStart] = useState(
    extra?.startedAt
      ? toZonedInputValue(new Date(extra.startedAt), tz)
      : defaults.start,
  );
  const [end, setEnd] = useState(
    extra?.endedAt ? toZonedInputValue(new Date(extra.endedAt), tz) : defaults.end,
  );
  useEffect(() => {
    setStart(
      extra?.startedAt
        ? toZonedInputValue(new Date(extra.startedAt), tz)
        : defaults.start,
    );
    setEnd(
      extra?.endedAt
        ? toZonedInputValue(new Date(extra.endedAt), tz)
        : defaults.end,
    );
  }, [extra?.startedAt, extra?.endedAt, defaults.start, defaults.end, tz]);
  const label =
    choice === "virtual"
      ? VIRTUAL_DAY_LABEL
      : choice === "onsite-x"
        ? ONSITE_X_LABEL
        : ONSITE_T_LABEL;
  return (
    <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/40 p-3">
      <p className="text-sm font-semibold">{label} time</p>
      <p className="text-[11px] leading-snug text-[var(--muted)]">
        These hours stay on {label} only. The other type keeps the main clock.
      </p>
      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          Clock in
        </span>
        <input
          type="datetime-local"
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
          Clock out
        </span>
        <input
          type="datetime-local"
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </label>
      <button
        type="button"
        onClick={() => {
          const s = parsePicker(start, timeZone);
          const e = parsePicker(end, timeZone);
          if (!s || !e) return;
          onSave(s.toISOString(), e.toISOString());
        }}
        className="tap min-h-11 w-full rounded-xl bg-[var(--day)] text-sm font-bold text-[#041018]"
      >
        Save {label} hours
      </button>
    </div>
  );
}

function ClearDayButton({ onClear }: { onClear: () => void }) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm) {
    return (
      <button
        type="button"
        onClick={() => setConfirm(true)}
        className="tap min-h-11 w-full rounded-xl border border-[var(--danger)]/35 text-sm font-semibold text-[var(--danger)]"
      >
        Clear day & cancel calendar entry
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/8 p-3">
      <p className="text-xs text-[var(--muted)]">
        Wipe this day’s hours so you can clock again? This syncs to your other
        devices.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setConfirm(false);
            onClear();
          }}
          className="tap min-h-11 flex-1 rounded-xl bg-[var(--danger)] text-sm font-bold text-white"
        >
          Clear day
        </button>
        <button
          type="button"
          onClick={() => setConfirm(false)}
          className="tap min-h-11 flex-1 rounded-xl border border-[var(--line)] text-sm font-semibold"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function DeleteDayButton({
  day,
  canDelete,
  onDelete,
}: {
  day: EventDay;
  canDelete: boolean;
  onDelete: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  if (!canDelete) {
    return (
      <p className="text-[11px] leading-snug text-[var(--muted)]">
        Last day on this event — delete the whole event from the list if you
        want it gone.
      </p>
    );
  }
  const needsConfirm = dayNeedsDeleteConfirm(day);
  if (!confirm) {
    return (
      <button
        type="button"
        onClick={() => {
          if (needsConfirm) {
            setConfirm(true);
            return;
          }
          onDelete();
        }}
        className="tap min-h-11 w-full rounded-xl border border-[var(--danger)]/35 text-sm font-semibold text-[var(--danger)]"
      >
        Remove this day
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/8 p-3">
      <p className="text-xs text-[var(--muted)]">
        {dayPhase(day) === "running"
          ? "This day is live. Removing it deletes the running clock and syncs to phone and desktop."
          : day.startedAt || day.endedAt
            ? "This day has clocked time. Removing it deletes those hours on phone and desktop."
            : "This day has tags or a schedule. Removing it syncs to phone and desktop."}{" "}
        You can’t undo this from here.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => {
            setConfirm(false);
            onDelete();
          }}
          className="tap min-h-11 flex-1 rounded-xl bg-[var(--danger)] text-sm font-bold text-white"
        >
          Yes, remove day
        </button>
        <button
          type="button"
          onClick={() => setConfirm(false)}
          className="tap min-h-11 flex-1 rounded-xl border border-[var(--line)] text-sm font-semibold"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function DayCard({
  event,
  day,
  open,
  now,
  timeZone,
  rates,
  tracker,
  onToggle,
  pendingCalendar,
  eventTypes,
}: {
  event: HourEvent;
  day: EventDay;
  open: boolean;
  now: Date;
  timeZone?: string | null;
  rates: InvoiceRates;
  tracker: ReturnType<typeof useTonyHours>;
  onToggle: () => void;
  pendingCalendar: boolean;
  eventTypes: DayBillingChoice[];
}) {
  const phase = dayPhase(day);
  const nowMs = now.getTime();
  const dayChoices = dayBillingChoices(day);
  const primaryChoice = dayPrimaryChoice(day);
  const extraChoices = dayChoices.filter((choice) => choice !== primaryChoice);
  const dayMoneyKey = `${day.startedAt ?? ""}:${day.endedAt ?? ""}:${Number(day.flyIn)}:${Number(day.flyOut)}:${Number(day.show)}:${Number(day.prep)}:${Number(day.loadOut)}:${day.invoiceRate ?? ""}:${day.labelsAt ?? ""}:${day.workType ?? ""}:${day.payer ?? ""}:${(day.billingChoices ?? []).join(",")}:${JSON.stringify(day.extraClocks ?? [])}:${rates.dayRate}:${rates.travelRate}:${rates.under10Rate ?? ""}:${rates.over14Rate ?? ""}`;
  const hours = useMemo(
    () => dayCombinedSplit(day, now, timeZone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayMoneyKey, nowMs, timeZone, day],
  );
  const primaryHours = useMemo(
    () => daySplit(day, now, timeZone),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayMoneyKey, nowMs, timeZone, day],
  );
  const dayChoiceMoney = useMemo(
    () =>
      dayChoices.map((choice) => ({
        choice,
        ...estimateDayChoiceEarnings(day, choice, rates, { now, timeZone }),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dayMoneyKey, nowMs, timeZone, day, rates],
  );
  const past = isPastCalendarDay(day, now);
  const defaults = useMemo(
    () => defaultsForDay(day, timeZone),
    [day.calendarDate, day.id, timeZone],
  );
  const [pickedStart, setPickedStart] = useState(defaults.start);
  const [pickedEnd, setPickedEnd] = useState(defaults.end);
  const [showTimes, setShowTimes] = useState(past);
  const [editing, setEditing] = useState(false);
  const [editingLiveStart, setEditingLiveStart] = useState(false);
  // Local draft so typing does not spam the vault mid-keystroke.
  const [draftName, setDraftName] = useState(day.name);
  const nameFocusedRef = useRef(false);
  const tz = effectiveTimeZone(timeZone);

  useEffect(() => {
    if (!nameFocusedRef.current) setDraftName(day.name);
  }, [day.id, day.name, day.labelsAt]);

  useEffect(() => {
    if (phase === "finished" && day.startedAt && day.endedAt) {
      setPickedStart(toZonedInputValue(new Date(day.startedAt), tz));
      setPickedEnd(toZonedInputValue(new Date(day.endedAt), tz));
    } else if (phase === "running" && day.startedAt) {
      setPickedStart(toZonedInputValue(new Date(day.startedAt), tz));
      if (day.scheduledEndAt) {
        setPickedEnd(toZonedInputValue(new Date(day.scheduledEndAt), tz));
      } else {
        setPickedEnd(defaults.end);
      }
    } else {
      setPickedStart(defaults.start);
      setPickedEnd(defaults.end);
    }
    if (past && phase === "ready") setShowTimes(true);
    if (phase !== "finished") setEditing(false);
    if (phase !== "running") setEditingLiveStart(false);
  }, [
    defaults.start,
    defaults.end,
    past,
    phase,
    day.startedAt,
    day.endedAt,
    day.scheduledEndAt,
    tz,
  ]);

  return (
    <li
      className={`overflow-hidden rounded-2xl border ${
        open
          ? "border-[var(--day)]/45 bg-[var(--day)]/8"
          : "border-[var(--line)] bg-[var(--bg-0)]/40"
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        className="tap flex w-full items-center gap-3 px-3 py-2.5 text-left sm:py-3"
        aria-expanded={open}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-semibold">{day.name}</span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                phase === "running"
                  ? "bg-[var(--live)]/15 text-[var(--live)]"
                  : phase === "finished"
                    ? "bg-[var(--day)]/15 text-[var(--day)]"
                    : past
                      ? "bg-[var(--night)]/15 text-[var(--night)]"
                      : "bg-white/10 text-[var(--muted)]"
              }`}
            >
              {phase === "ready" && past ? "Past" : phaseLabel(phase)}
            </span>
            {day.show ? (
              <span className="rounded-md bg-[var(--tag-show)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--tag-show)]">
                Show
              </span>
            ) : null}
            {day.prep ? (
              <span className="rounded-md bg-[var(--tag-prep)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--tag-prep)]">
                Prep
              </span>
            ) : null}
            {day.flyIn ? (
              <span className="rounded-md bg-[var(--tag-fly-in)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--tag-fly-in)]">
                Fly in
              </span>
            ) : null}
            {day.flyOut ? (
              <span className="rounded-md bg-[var(--tag-fly-out)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--tag-fly-out)]">
                Fly out
              </span>
            ) : null}
            {day.loadOut ? (
              <span className="rounded-md bg-[var(--tag-load-out)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--tag-load-out)]">
                Load out
              </span>
            ) : null}
            {dayChoices.map((choice) => (
              <span
                key={choice}
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${
                  choice === "virtual"
                    ? "bg-[var(--night)]/15 text-[var(--night)]"
                    : "bg-[var(--day)]/15 text-[var(--day)]"
                }`}
              >
                {choice === "virtual"
                  ? VIRTUAL_DAY_LABEL
                  : choice === "onsite-x"
                    ? ONSITE_X_LABEL
                    : ONSITE_T_LABEL}
              </span>
            ))}
          </div>
          <p className="mt-0.5 text-xs text-[var(--muted)]">
            {day.calendarDate
              ? new Date(day.calendarDate + "T12:00:00").toLocaleDateString(
                  undefined,
                  { weekday: "short", month: "short", day: "numeric" },
                )
              : "No date"}
            {phase !== "ready" ? ` · ${formatDuration(hours.totalMs)}` : ""}
            {hours.overtimeMs > 0
              ? ` · OT ${formatDuration(hours.overtimeMs)}`
              : ""}
            {dayChoiceMoney
              .filter((row) => row.hoursMs > 0 || row.total > 0)
              .map((row) => (
                <span key={row.choice}>
                  {" · "}
                  <span
                    className={`font-semibold ${
                      countingSystemForChoice(row.choice) === "acolad-virtual"
                        ? "text-[var(--night)]"
                        : "text-[var(--day)]"
                    }`}
                  >
                    {row.choice === "onsite-x"
                      ? `${ONSITE_X_LABEL} ~${formatMoneyShort(row.total)}`
                      : row.choice === "onsite-t"
                        ? `${ONSITE_T_LABEL} ~${formatMoneyShort(row.total)}`
                        : `${VIRTUAL_DAY_LABEL} ~${formatMoneyShort(row.total)}`}
                  </span>
                </span>
              ))}
          </p>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--muted)] transition ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div className="space-y-3 border-t border-[var(--line)] px-3 pb-3 pt-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
              Day name
            </span>
            <input
              className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
              value={draftName}
              onFocus={() => {
                nameFocusedRef.current = true;
              }}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={(e) => {
                nameFocusedRef.current = false;
                const next = e.target.value.trim() || "Day";
                setDraftName(next);
                if (next !== day.name) {
                  tracker.renameDay(event.id, day.id, next);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  (e.target as HTMLInputElement).blur();
                }
              }}
              enterKeyHint="done"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="e.g. Day 1 · load-in"
              aria-label="Day name"
            />
          </label>

          {eventTypes.length > 1 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                This day
              </p>
              <div
                className="grid grid-cols-1 gap-2"
                role="group"
                aria-label="This day type"
              >
                {DAY_BILLING_CHOICES.filter((choice) =>
                  eventTypes.includes(choice.id),
                ).map((choice) => {
                  const selected = dayChoices.includes(choice.id);
                  const virtual = choice.id === "virtual";
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        tracker.setDayBillingChoices(
                          event.id,
                          day.id,
                          toggleBillingChoice(dayChoices, choice.id),
                        )
                      }
                      className={`tap flex min-h-11 items-center justify-between rounded-xl px-3 text-sm font-bold ${
                        selected
                          ? virtual
                            ? "bg-[var(--night)] text-[#1a1200]"
                            : "bg-[var(--day)] text-[#041018]"
                          : "border border-[var(--line)] text-[var(--muted)]"
                      }`}
                    >
                      <span>{choice.label}</span>
                      <span className="text-[11px] font-semibold opacity-70">
                        {selected ? "On" : "Off"}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] leading-snug text-[var(--muted)]">
                Pick every type this day used. Each type keeps its own hours.
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() =>
                tracker.setDayTravel(event.id, day.id, { show: !day.show })
              }
              className={`tap min-h-11 rounded-xl text-sm font-bold tracking-wide ${
                day.show
                  ? "bg-[var(--tag-show)] text-[#041018]"
                  : "border border-[var(--line)] text-[var(--muted)]"
              }`}
            >
              SHOW
            </button>
            <button
              type="button"
              onClick={() =>
                tracker.setDayTravel(event.id, day.id, { prep: !day.prep })
              }
              className={`tap min-h-11 rounded-xl text-sm font-bold tracking-wide ${
                day.prep
                  ? "bg-[var(--tag-prep)] text-[#1a0610]"
                  : "border border-[var(--line)] text-[var(--muted)]"
              }`}
            >
              PREP
            </button>
            <button
              type="button"
              onClick={() =>
                tracker.setDayTravel(event.id, day.id, { flyIn: !day.flyIn })
              }
              className={`tap min-h-11 rounded-xl text-sm font-bold tracking-wide ${
                day.flyIn
                  ? "bg-[var(--tag-fly-in)] text-[#041018]"
                  : "border border-[var(--line)] text-[var(--muted)]"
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
              className={`tap min-h-11 rounded-xl text-sm font-bold tracking-wide ${
                day.flyOut
                  ? "bg-[var(--tag-fly-out)] text-[#1a1200]"
                  : "border border-[var(--line)] text-[var(--muted)]"
              }`}
            >
              FLY OUT
            </button>
            <button
              type="button"
              onClick={() =>
                tracker.setDayTravel(event.id, day.id, {
                  loadOut: !day.loadOut,
                })
              }
              className={`tap min-h-11 rounded-xl text-sm font-bold tracking-wide ${
                day.loadOut
                  ? "bg-[var(--tag-load-out)] text-[#1a0a06]"
                  : "border border-[var(--line)] text-[var(--muted)]"
              }`}
            >
              LOAD OUT
            </button>
          </div>

          <HourMeter
            label={
              extraChoices.length > 0
                ? `${
                    primaryChoice === "virtual"
                      ? VIRTUAL_DAY_LABEL
                      : primaryChoice === "onsite-x"
                        ? ONSITE_X_LABEL
                        : ONSITE_T_LABEL
                  } hours`
                : "Hours"
            }
            split={extraChoices.length > 0 ? primaryHours : hours}
            live={phase === "running"}
            compact
          />

          {extraChoices.map((choice) => (
            <ExtraClockFields
              key={choice}
              day={day}
              choice={choice}
              timeZone={timeZone}
              onSave={(startedAt, endedAt) =>
                tracker.setDayExtraClock(
                  event.id,
                  day.id,
                  choice,
                  startedAt,
                  endedAt,
                )
              }
            />
          ))}

          {phase === "ready" ? (
            <div className="space-y-2">
              {past ? (
                <div className="space-y-3 rounded-xl border border-[var(--night)]/35 bg-[var(--night)]/8 p-3">
                  <p className="text-sm font-semibold text-[var(--night)]">
                    This day already passed — enter hours
                  </p>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Clock in
                    </span>
                    <input
                      type="datetime-local"
                      className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedStart}
                      onChange={(e) => setPickedStart(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Clock out
                    </span>
                    <input
                      type="datetime-local"
                      className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedEnd}
                      onChange={(e) => setPickedEnd(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const start = parsePicker(pickedStart, timeZone);
                      const end = parsePicker(pickedEnd, timeZone);
                      if (!start || !end) return;
                      tracker.logManualHours(
                        event.id,
                        day.id,
                        start.toISOString(),
                        end.toISOString(),
                      );
                    }}
                    className="tap min-h-12 w-full rounded-xl bg-[var(--night)] text-base font-bold text-[#1a1200]"
                  >
                    Count hours & add to calendar
                  </button>
                </div>
              ) : (
                <>
                  {day.scheduledStartAt || day.scheduledEndAt ? (
                    <div className="rounded-xl border border-[var(--live)]/35 bg-[var(--live)]/10 px-3 py-3 text-sm">
                      <p className="font-semibold text-[var(--live)]">
                        Auto schedule armed
                      </p>
                      {day.scheduledStartAt ? (
                        <p className="mt-1 text-[var(--muted)]">
                          Starts{" "}
                          {formatZonedDateTime(
                            new Date(day.scheduledStartAt),
                            tz,
                          )}
                        </p>
                      ) : null}
                      {day.scheduledEndAt ? (
                        <p className="text-[var(--muted)]">
                          Ends{" "}
                          {formatZonedDateTime(
                            new Date(day.scheduledEndAt),
                            tz,
                          )}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-[var(--muted)]">
                        Live clocks keep counting while you’re away. Auto
                        start/end apply as soon as you reopen the site.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          tracker.clearScheduledShift(event.id, day.id)
                        }
                        className="tap mt-2 text-xs font-semibold text-[var(--danger)]"
                      >
                        Clear schedule
                      </button>
                    </div>
                  ) : null}

                  <button
                    type="button"
                    onClick={() =>
                      tracker.startClock(event.id, day.id, {
                        source: "manual",
                        scheduledEndAt: day.scheduledEndAt ?? null,
                      })
                    }
                    className="tap inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--live)] px-4 text-base font-bold text-[#062416]"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    Clock in now
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowTimes((v) => !v)}
                    className="tap w-full rounded-xl border border-[var(--line)] py-2.5 text-sm font-semibold text-[var(--muted)]"
                  >
                    {showTimes
                      ? "Hide schedule"
                      : "Schedule auto start / end…"}
                  </button>
                </>
              )}

              {!past && showTimes ? (
                <div className="space-y-3 rounded-xl border border-[var(--line)] p-3">
                  <p className="text-xs text-[var(--muted)]">
                    Set this day’s clock-in time, then arm it. When that time
                    hits (or when you reopen after), the day starts
                    automatically. Clock out is optional.
                  </p>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Clock in (auto start)
                    </span>
                    <input
                      type="datetime-local"
                      className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedStart}
                      onChange={(e) => setPickedStart(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Clock out (optional auto end)
                    </span>
                    <input
                      type="datetime-local"
                      className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedEnd}
                      onChange={(e) => setPickedEnd(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const start = parsePicker(pickedStart, timeZone);
                      if (!start) return;
                      const end = pickedEnd.trim()
                        ? parsePicker(pickedEnd, timeZone)
                        : null;
                      if (pickedEnd.trim() && !end) return;
                      tracker.scheduleShift(
                        event.id,
                        day.id,
                        start.toISOString(),
                        end ? end.toISOString() : null,
                      );
                      setShowTimes(false);
                    }}
                    className="tap min-h-12 w-full rounded-xl bg-[var(--day)] text-sm font-bold text-[#041018]"
                  >
                    Arm — start at this time
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {phase === "running" ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() =>
                  tracker.stopClock(event.id, day.id, { allowPopup: true })
                }
                className="tap inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--danger)] px-4 text-base font-bold text-white"
              >
                <Square className="h-4 w-4 fill-current" />
                Clock out · {formatDuration(primaryHours.totalMs)}
              </button>
              {day.startedAt ? (
                <p className="text-[11px] text-[var(--muted)]">
                  Started{" "}
                  {formatZonedDateTime(new Date(day.startedAt), tz)}
                  {(tracker.settings.hourAlertThresholds ?? []).length
                    ? ` · alerts 1 min before ${tracker.settings.hourAlertThresholds.join(", ")}h`
                    : ""}
                </p>
              ) : null}
              {day.holdOpen ? (
                <p className="text-[11px] text-[var(--live)]">
                  Resumed — no auto clock-out; ends when you Clock out.
                </p>
              ) : (
                (() => {
                  const due = autoStopDeadlineMs(day, event, {
                    maxHours: tracker.settings.autoStopMaxHours ?? 0,
                    endOfDay: Boolean(tracker.settings.autoStopAtEndOfDay),
                  });
                  if (!due) return null;
                  const label =
                    due.reason === "max"
                      ? `max ${tracker.settings.autoStopMaxHours}h`
                      : due.reason === "endOfDay"
                        ? "end of day"
                        : "scheduled end";
                  return (
                    <p className="text-[11px] text-[var(--muted)]">
                      Auto clock-out{" "}
                      {formatZonedDateTime(new Date(due.at), tz)} ({label}) if
                      you forget.
                    </p>
                  );
                })()
              )}

              {editingLiveStart ? (
                <div className="space-y-3 rounded-xl border border-[var(--day)]/35 bg-[var(--day)]/8 p-3">
                  <p className="text-sm font-semibold">Edit clock-in</p>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Clock in
                    </span>
                    <input
                      type="datetime-local"
                      className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedStart}
                      onChange={(e) => setPickedStart(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const start = parsePicker(pickedStart, timeZone);
                      if (!start) return;
                      tracker.adjustRunningStart(
                        event.id,
                        day.id,
                        start.toISOString(),
                      );
                      setEditingLiveStart(false);
                    }}
                    className="tap min-h-12 w-full rounded-xl bg-[var(--day)] text-sm font-bold text-[#041018]"
                  >
                    Save start time
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingLiveStart(false)}
                    className="tap min-h-10 w-full rounded-xl border border-[var(--line)] text-sm font-semibold text-[var(--muted)]"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingLiveStart(true)}
                  className="tap min-h-11 w-full rounded-xl border border-[var(--line)] text-sm font-semibold"
                >
                  Edit start time
                </button>
              )}

              <details className="rounded-xl border border-[var(--line)] px-3 py-2">
                <summary className="tap cursor-pointer py-1 text-sm font-semibold text-[var(--muted)]">
                  Set end time…
                </summary>
                <div className="mt-2 space-y-2 pb-1">
                  <input
                    type="datetime-local"
                    className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                    value={pickedEnd}
                    onChange={(e) => setPickedEnd(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const d = parsePicker(pickedEnd, timeZone);
                      if (d) {
                        tracker.scheduleEnd(
                          event.id,
                          day.id,
                          d.toISOString(),
                        );
                      }
                    }}
                    className="tap min-h-11 w-full rounded-xl border border-[var(--night)]/50 text-sm font-semibold text-[var(--night)]"
                  >
                    Use this end time
                  </button>
                </div>
              </details>
            </div>
          ) : null}

          {phase === "finished" || pendingCalendar ? (
            <div className="space-y-2">
              {phase === "finished" ? (
                <p className="text-sm text-[var(--muted)]">
                  {formatDuration(hours.totalMs)} · day{" "}
                  {formatDuration(hours.dayMs)} · night{" "}
                  {formatDuration(hours.nightMs)}
                  {hours.overtimeMs > 0 ? (
                    <>
                      {" "}
                      ·{" "}
                      <span className="font-semibold text-[var(--ot)]">
                        OT {formatDuration(hours.overtimeMs)}
                      </span>{" "}
                      <span className="text-[10px]">(after 8h)</span>
                    </>
                  ) : null}
                </p>
              ) : null}

              {phase === "finished" && editing ? (
                <div className="space-y-3 rounded-xl border border-[var(--day)]/35 bg-[var(--day)]/8 p-3">
                  <p className="text-sm font-semibold">Edit hours</p>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Clock in
                    </span>
                    <input
                      type="datetime-local"
                      className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedStart}
                      onChange={(e) => setPickedStart(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Clock out
                    </span>
                    <input
                      type="datetime-local"
                      className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                      value={pickedEnd}
                      onChange={(e) => setPickedEnd(e.target.value)}
                    />
                  </label>
                  {(() => {
                    const s = parsePicker(pickedStart, timeZone);
                    const e = parsePicker(pickedEnd, timeZone);
                    if (s && e && e.getTime() <= s.getTime()) {
                      return (
                        <p className="text-[11px] leading-snug text-[var(--day)]">
                          Clock out is earlier than clock in — Save will count
                          it as overnight (next morning).
                        </p>
                      );
                    }
                    return null;
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      const start = parsePicker(pickedStart, timeZone);
                      const end = parsePicker(pickedEnd, timeZone);
                      if (!start || !end) return;
                      tracker.updateFinishedHours(
                        event.id,
                        day.id,
                        start.toISOString(),
                        end.toISOString(),
                      );
                      setEditing(false);
                    }}
                    className="tap min-h-12 w-full rounded-xl bg-[var(--day)] text-sm font-bold text-[#041018]"
                  >
                    Save & update calendar
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="tap min-h-10 w-full rounded-xl border border-[var(--line)] text-sm font-semibold text-[var(--muted)]"
                  >
                    Cancel
                  </button>
                </div>
              ) : null}

              {!editing ? (
                <>
                  {phase === "finished" && day.startedAt ? (
                    <button
                      type="button"
                      onClick={() =>
                        tracker.resumeClock(event.id, day.id)
                      }
                      className="tap inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[var(--live)] px-4 text-base font-bold text-[#062416]"
                    >
                      <Play className="h-5 w-5 fill-current" />
                      Resume timer
                    </button>
                  ) : null}
                  {phase === "finished" ? (
                    <p className="text-[11px] leading-snug text-[var(--muted)]">
                      Resume keeps counting from the original clock-in past a
                      planned auto-end until you Clock out.
                    </p>
                  ) : null}
                  <div className="grid grid-cols-2 gap-2">
                    {phase === "finished" ? (
                      <button
                        type="button"
                        onClick={() => setEditing(true)}
                        className="tap min-h-11 rounded-xl border border-[var(--line)] text-sm font-semibold"
                      >
                        Edit
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        tracker.pushDayToCalendar(event.id, day.id)
                      }
                      className="tap min-h-11 rounded-xl bg-[var(--night)] text-sm font-bold text-[#1a1200]"
                    >
                      {day.calendarSyncedAt
                        ? "Update calendar"
                        : "Add to calendar"}
                    </button>
                  </div>
                  {phase === "finished" ? (
                    <ClearDayButton
                      onClear={() =>
                        tracker.clearFinishedDay(event.id, day.id)
                      }
                    />
                  ) : null}
                  <p className="text-[11px] leading-snug text-[var(--muted)]">
                    On phone, tap opens a chooser (Google Calendar link or .ics)
                    so hawerz stays on screen. Desktop opens Google when that
                    setting is on.
                  </p>
                  {day.source === "auto" ? (
                    <p className="text-[11px] leading-snug text-[var(--ot)]">
                      This day was closed by a safety net (max hours or
                      midnight), not by Clock out. Resume ignores that net until
                      you Clock out. Use Edit if the end time is wrong.
                    </p>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}

          <DeleteDayButton
            day={day}
            canDelete={event.days.length > 1}
            onDelete={() => tracker.deleteDay(event.id, day.id)}
          />
        </div>
      ) : null}
    </li>
  );
}
