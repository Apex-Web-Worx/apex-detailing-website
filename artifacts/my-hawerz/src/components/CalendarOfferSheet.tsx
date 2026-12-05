import { CalendarDays, Download, Share2, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  buildGoogleCalendarUrl,
  buildIcsEvent,
  downloadIcs,
} from "@/lib/calendar";
import type { EventDay, HourEvent } from "@/lib/hours";
import { isAppleMobile, isInstalledPwa } from "@/lib/platform";

/**
 * Mobile / PWA calendar chooser — real taps only (no window.open).
 */
export function CalendarOfferSheet({
  event,
  day,
  replacing,
  onSynced,
  onDismiss,
}: {
  event: HourEvent;
  day: EventDay;
  replacing: boolean;
  onSynced: (via: "google" | "ics" | "copy") => void;
  onDismiss: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const googleUrl = useMemo(
    () => buildGoogleCalendarUrl(event, day),
    [event, day],
  );
  const pwa = isInstalledPwa();
  const apple = isAppleMobile();
  const canShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const icsFile = (): File | null => {
    const ics = buildIcsEvent(event, day);
    if (!ics) return null;
    const slug = `${event.name}-${day.name}`
      .replace(/\s+/g, "-")
      .toLowerCase()
      .slice(0, 40);
    return new File([ics], `${slug || "hawerz"}-${day.id}.ics`, {
      type: "text/calendar",
    });
  };

  const saveIcs = () => {
    setBusy(true);
    const ok = downloadIcs(event, day);
    setBusy(false);
    if (!ok) {
      setHint("Couldn’t build the calendar file — try Google instead");
      return;
    }
    onSynced("ics");
  };

  const shareIcs = async () => {
    const file = icsFile();
    if (!file || !canShare) {
      saveIcs();
      return;
    }
    setBusy(true);
    try {
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (nav.canShare && !nav.canShare({ files: [file] })) {
        saveIcs();
        return;
      }
      await navigator.share({
        files: [file],
        title: `${event.name} · ${day.name}`,
        text: "Add these timed hours to Calendar",
      });
      onSynced("ics");
    } catch (err) {
      // User cancelled share — keep sheet open; fall back only on real errors.
      if (err instanceof DOMException && err.name === "AbortError") {
        setBusy(false);
        return;
      }
      saveIcs();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-3 sm:items-center"
      role="presentation"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-labelledby="cal-offer-title"
        className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--bg-1)] p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2
              id="cal-offer-title"
              className="font-display text-xl tracking-tight"
            >
              {replacing ? "Update calendar" : "Add to calendar"}
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              {event.name} · {day.name}
            </p>
          </div>
          <button
            type="button"
            className="tap flex h-11 w-11 items-center justify-center rounded-xl text-[var(--muted)]"
            aria-label="Close"
            onClick={onDismiss}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-3 text-[12px] leading-snug text-[var(--muted)]">
          {apple
            ? "Share the .ics into Calendar, or open Google Calendar in a new tab."
            : "Open Google Calendar, or save an .ics for Apple / Outlook."}
        </p>

        <div className="flex flex-col gap-2">
          {/* Always offer Google as a real <a> — works in Safari tabs; PWA may
              still navigate away, so we also offer share/copy paths. */}
          {googleUrl ? (
            <a
              href={googleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--night)] px-3 text-sm font-bold text-[#1a1200]"
              onClick={() => onSynced("google")}
            >
              <CalendarDays className="h-4 w-4" />
              {pwa ? "Open Google Calendar (may leave app)" : "Open Google Calendar"}
            </a>
          ) : null}

          {canShare ? (
            <button
              type="button"
              disabled={busy}
              className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm font-semibold disabled:opacity-50"
              onClick={() => void shareIcs()}
            >
              <Share2 className="h-4 w-4" />
              {apple ? "Share to Calendar (.ics)" : "Share .ics file"}
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy}
            className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--line)] px-3 text-sm font-semibold disabled:opacity-50"
            onClick={saveIcs}
          >
            <Download className="h-4 w-4" />
            Download .ics
          </button>
        </div>

        {hint ? (
          <p className="mt-2 text-[11px] text-[var(--ot)]">{hint}</p>
        ) : null}

        <button
          type="button"
          className="tap mt-3 min-h-11 w-full text-sm font-semibold text-[var(--muted)]"
          onClick={onDismiss}
        >
          Not now
        </button>
      </div>
    </div>
  );
}
