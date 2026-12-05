import { CalendarDays, Download, Link2, X } from "lucide-react";
import { useMemo, useState } from "react";
import {
  buildGoogleCalendarUrl,
  downloadIcs,
} from "@/lib/calendar";
import type { EventDay, HourEvent } from "@/lib/hours";
import { isInstalledPwa } from "@/lib/platform";

/**
 * Mobile / PWA calendar chooser.
 * Uses a real <a> tap for Google (no window.open) and an iOS-safe .ics download
 * so hawerz never blanks to a white screen.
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
  const [copied, setCopied] = useState(false);
  const googleUrl = useMemo(
    () => buildGoogleCalendarUrl(event, day),
    [event, day],
  );
  const pwa = isInstalledPwa();

  const saveIcs = () => {
    if (!downloadIcs(event, day)) return;
    onSynced("ics");
  };

  const copyGoogle = async () => {
    if (!googleUrl) return;
    try {
      await navigator.clipboard.writeText(googleUrl);
      setCopied(true);
      onSynced("copy");
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/60 p-3 sm:items-center">
      <div
        role="dialog"
        aria-labelledby="cal-offer-title"
        className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--bg-1)] p-4 shadow-2xl"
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
            className="tap rounded-lg p-2 text-[var(--muted)]"
            aria-label="Close"
            onClick={onDismiss}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-3 text-[12px] leading-snug text-[var(--muted)]">
          Pick how to save this day’s timed hours. This keeps hawerz open on
          phone — no white screen.
        </p>

        <div className="flex flex-col gap-2">
          {/* Real user-gesture link — reliable on mobile Safari tabs */}
          {googleUrl && !pwa ? (
            <a
              href={googleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[var(--night)] px-3 text-sm font-bold text-[#1a1200]"
              onClick={() => onSynced("google")}
            >
              <CalendarDays className="h-4 w-4" />
              Open Google Calendar
            </a>
          ) : null}

          <button
            type="button"
            className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm font-semibold"
            onClick={saveIcs}
          >
            <Download className="h-4 w-4" />
            Download .ics (Apple / Outlook)
          </button>

          {/* Installed PWA: Google target=_blank often replaces the app — copy instead */}
          {googleUrl && pwa ? (
            <button
              type="button"
              className="tap inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[var(--line)] px-3 text-sm font-semibold"
              onClick={() => void copyGoogle()}
            >
              <Link2 className="h-4 w-4" />
              {copied ? "Google link copied" : "Copy Google Calendar link"}
            </button>
          ) : null}
        </div>

        <button
          type="button"
          className="tap mt-3 min-h-10 w-full text-sm font-semibold text-[var(--muted)]"
          onClick={onDismiss}
        >
          Not now
        </button>
      </div>
    </div>
  );
}
