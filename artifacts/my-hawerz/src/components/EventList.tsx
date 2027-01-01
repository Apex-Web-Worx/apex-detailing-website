import { ChevronRight, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import {
  dayPhase,
  eventPhase,
  eventSplit,
  flyTags,
  formatDuration,
  isLegacyDestinyAccountingEvent,
  partitionEventsForList,
  type HourEvent,
} from "@/lib/hours";
import {
  estimateAcoladOnsiteEventEarnings,
  estimateEventEarnings,
  estimateTonyOnsiteEventEarnings,
  formatMoneyShort,
  ONSITE_T_LABEL,
  ONSITE_X_LABEL,
  VIRTUAL_LABEL,
  type InvoiceRates,
} from "@/lib/invoice";
import { estimateVirtualApproxForEvent } from "@/lib/virtualRates";

function EventRow({
  event,
  now,
  rates,
  confirmId,
  onOpen,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  event: HourEvent;
  now: Date;
  rates: InvoiceRates;
  confirmId: string | null;
  onOpen: (id: string) => void;
  onAskDelete: (id: string) => void;
  onCancelDelete: () => void;
  onDelete: (id: string) => void;
}) {
  const phase = eventPhase(event);
  const split = eventSplit(event, now, event.workplaceTimeZone);
  const travelBits = event.days.flatMap((d) => flyTags(d));
  const done = event.days.filter((d) => dayPhase(d) === "finished").length;
  const city =
    event.workplaceAddress?.split(",")[0]?.trim() ||
    (event.workplaceName !== "Workplace" ? event.workplaceName : null);
  const confirming = confirmId === event.id;
  const destinyLegacy = isLegacyDestinyAccountingEvent(event);
  const earnings = destinyLegacy
    ? estimateEventEarnings(event, rates, {
        now,
        timeZone: event.workplaceTimeZone,
      })
    : estimateTonyOnsiteEventEarnings(event, rates, {
        now,
        timeZone: event.workplaceTimeZone,
      });
  const acoladOnsite = estimateAcoladOnsiteEventEarnings(event, {
    now,
    timeZone: event.workplaceTimeZone,
  });
  const virtual = estimateVirtualApproxForEvent(event, {
    now,
    timeZone: event.workplaceTimeZone,
  });
  const showApprox = destinyLegacy ? split.totalMs > 0 : earnings.total > 0;
  const showAcoladOnsite = !destinyLegacy && acoladOnsite.total > 0;
  const showVirtual = virtual.total > 0;

  return (
    <li className="glass overflow-hidden rounded-2xl transition active:scale-[0.99]">
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={() => onOpen(event.id)}
          className="tap flex min-w-0 flex-1 items-center gap-3 px-4 py-3.5 text-left"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate font-semibold">{event.name}</p>
              {phase === "running" ? (
                <span className="rounded-md bg-[var(--live)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--live)]">
                  Live
                </span>
              ) : null}
              {phase === "finished" ? (
                <span className="rounded-md bg-[var(--day)]/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--day)]">
                  Done
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              {city ? `${city} · ` : ""}
              {event.rangeStart && event.rangeEnd
                ? `${event.rangeStart.slice(5)} → ${event.rangeEnd.slice(5)} · `
                : ""}
              {event.days.length}d
              {done ? ` · ${done} done` : ""}
              {travelBits.includes("SHOW") ? " · SHOW" : ""}
              {travelBits.includes("PREP") ? " · PREP" : ""}
              {travelBits.includes("FLY IN") ? " · IN" : ""}
              {travelBits.includes("FLY OUT") ? " · OUT" : ""}
              {travelBits.includes("LOAD OUT") ? " · LOAD" : ""}
            </p>
            <p className="font-mono-num mt-1 text-sm">
              {formatDuration(split.totalMs)}
              <span className="text-[var(--muted)]"> · </span>
              <span className="text-[var(--day)]">
                {formatDuration(split.dayMs)}
              </span>
              <span className="text-[var(--muted)]"> / </span>
              <span className="text-[var(--night)]">
                {formatDuration(split.nightMs)}
              </span>
              {split.overtimeMs > 0 ? (
                <>
                  <span className="text-[var(--muted)]"> · </span>
                  <span className="text-[var(--ot)]">
                    OT {formatDuration(split.overtimeMs)}
                  </span>
                </>
              ) : null}
              {showApprox ? (
                <>
                  <span className="text-[var(--muted)]"> · </span>
                  <span className="font-semibold text-[var(--day)]">
                    {destinyLegacy ? "~" : `${ONSITE_T_LABEL} ~`}
                    {formatMoneyShort(earnings.total, earnings.currency)}
                  </span>
                </>
              ) : null}
              {showAcoladOnsite ? (
                <>
                  <span className="text-[var(--muted)]"> · </span>
                  <span className="font-semibold text-[var(--day)]">
                    {ONSITE_X_LABEL} ~
                    {formatMoneyShort(acoladOnsite.total, acoladOnsite.currency)}
                  </span>
                </>
              ) : null}
              {showVirtual ? (
                <>
                  <span className="text-[var(--muted)]"> · </span>
                  <span className="font-semibold text-[var(--night)]">
                    {destinyLegacy ? "virt ~" : `${VIRTUAL_LABEL} ~`}
                    {formatMoneyShort(virtual.total, virtual.currency)}
                  </span>
                </>
              ) : null}
            </p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-[var(--muted)]" />
        </button>
        {!confirming ? (
          <button
            type="button"
            onClick={() => onAskDelete(event.id)}
            className="tap flex min-h-[3.25rem] w-12 shrink-0 items-center justify-center border-l border-[var(--line)] text-[var(--danger)]"
            aria-label={`Delete ${event.name}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      {confirming ? (
        <div
          className="space-y-3 border-t border-[var(--danger)]/35 bg-[var(--danger)]/10 px-3 py-3"
          role="alertdialog"
          aria-labelledby={`delete-event-title-${event.id}`}
          aria-describedby={`delete-event-desc-${event.id}`}
        >
          <div>
            <p
              id={`delete-event-title-${event.id}`}
              className="text-sm font-semibold text-[var(--danger)]"
            >
              Are you sure you want to delete “{event.name}”?
            </p>
            <p
              id={`delete-event-desc-${event.id}`}
              className="mt-1 text-xs text-[var(--muted)]"
            >
              {phase === "running"
                ? "This event is live. Deleting stops it and removes hours on phone and desktop."
                : split.totalMs > 0
                  ? `This removes ${formatDuration(split.totalMs)} of tracked time on phone and desktop.`
                  : "This removes the event on phone and desktop."}{" "}
              You can’t undo this from here.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="tap min-h-11 flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm font-semibold"
              onClick={onCancelDelete}
            >
              Cancel
            </button>
            <button
              type="button"
              className="tap min-h-11 flex-1 rounded-xl bg-[var(--danger)] px-3 text-sm font-bold text-white"
              onClick={() => {
                const ok = window.confirm(
                  `Are you sure you want to delete “${event.name}”?`,
                );
                if (!ok) return;
                onCancelDelete();
                onDelete(event.id);
              }}
            >
              Yes, delete
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function EventSection({
  title,
  events,
  now,
  rates,
  empty,
  confirmId,
  onOpen,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  title: string;
  events: HourEvent[];
  now: Date;
  rates: InvoiceRates;
  empty?: string;
  confirmId: string | null;
  onOpen: (id: string) => void;
  onAskDelete: (id: string) => void;
  onCancelDelete: () => void;
  onDelete: (id: string) => void;
}) {
  return (
    <section>
      <div className="mb-2 flex items-end justify-between px-0.5">
        <h3 className="font-display text-base tracking-tight">{title}</h3>
        <span className="text-xs text-[var(--muted)]">{events.length}</span>
      </div>
      {events.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{empty}</p>
      ) : (
        <ul className="space-y-2">
          {events.map((event) => (
            <EventRow
              key={event.id}
              event={event}
              now={now}
              rates={rates}
              confirmId={confirmId}
              onOpen={onOpen}
              onAskDelete={onAskDelete}
              onCancelDelete={onCancelDelete}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export function EventList({
  events,
  now,
  rates,
  onOpen,
  onDelete,
}: {
  events: HourEvent[];
  now: Date;
  rates: InvoiceRates;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onCalendarDay?: (eventId: string, dayId: string) => void;
}) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const { upcoming, ended } = useMemo(
    () => partitionEventsForList(events, now),
    [events, now],
  );

  if (events.length === 0) {
    return (
      <p className="text-sm text-[var(--muted)]">
        No events yet — create one and pick dates on the calendar.
      </p>
    );
  }

  const showEndedColumn = ended.length > 0;

  return (
    <div
      className={
        showEndedColumn
          ? "grid gap-5 md:grid-cols-2 md:items-start"
          : "space-y-5"
      }
    >
      <EventSection
        title="Upcoming"
        events={upcoming}
        now={now}
        rates={rates}
        empty="No upcoming events."
        confirmId={confirmId}
        onOpen={onOpen}
        onAskDelete={setConfirmId}
        onCancelDelete={() => setConfirmId(null)}
        onDelete={onDelete}
      />
      {showEndedColumn ? (
        <EventSection
          title="Ended"
          events={ended}
          now={now}
          rates={rates}
          confirmId={confirmId}
          onOpen={onOpen}
          onAskDelete={setConfirmId}
          onCancelDelete={() => setConfirmId(null)}
          onDelete={onDelete}
        />
      ) : null}
    </div>
  );
}
