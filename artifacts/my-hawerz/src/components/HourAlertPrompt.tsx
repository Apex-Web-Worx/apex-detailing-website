import { BrandMark } from "@/components/BrandMark";

export type HourAlertChoice = {
  eventId: string;
  dayId: string;
  eventName: string;
  dayName: string;
  hours: number;
};

/** Full-screen Yes / No choice when a shift hits an alert hour. */
export function HourAlertPrompt({
  alert,
  onYes,
  onNo,
}: {
  alert: HourAlertChoice;
  onYes: () => void;
  onNo: () => void;
}) {
  const label = Number.isInteger(alert.hours)
    ? `${alert.hours}`
    : String(alert.hours);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 px-3 pb-8 pt-16 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hour-alert-title"
    >
      <div className="glass w-full max-w-lg rounded-[1.75rem] border border-[var(--live)]/40 p-5 shadow-2xl">
        <BrandMark size="sm" className="mb-4" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--live)]">
          Hour check
        </p>
        <h2
          id="hour-alert-title"
          className="font-display mt-2 text-[2rem] leading-none tracking-tight"
        >
          {label} hours
        </h2>
        <p className="mt-3 text-sm text-[var(--muted)]">
          {alert.eventName} · {alert.dayName}
        </p>
        <p className="mt-4 text-base font-semibold">
          Still working? Pick one:
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3">
          <button
            type="button"
            onClick={onYes}
            className="tap min-h-14 w-full rounded-2xl bg-[var(--live)] text-lg font-bold text-[#062416]"
          >
            Yes — keep going
          </button>
          <button
            type="button"
            onClick={onNo}
            className="tap min-h-14 w-full rounded-2xl bg-[var(--danger)] text-lg font-bold text-white"
          >
            No — clock out
          </button>
        </div>
      </div>
    </div>
  );
}
