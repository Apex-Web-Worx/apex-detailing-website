import { useState } from "react";
import type { AppSettings } from "@/lib/storage";
import {
  ensureBrowserNotificationPermission,
  formatHourAlerts,
  parseHourAlerts,
} from "@/lib/notify";

export function SettingsPanel({
  settings,
  onChange,
  onPurgeCalendar,
  onTelegramTest,
  onHourAlertTest,
  onSyncNow,
  statusMessage,
}: {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  /** TEMP while building — wipe calendar entries created by this app */
  onPurgeCalendar?: () => void;
  onTelegramTest?: () => void | Promise<void>;
  onHourAlertTest?: () => void;
  onSyncNow?: () => void | Promise<void>;
  statusMessage?: string | null;
}) {
  const [alertsDraft, setAlertsDraft] = useState(() =>
    formatHourAlerts(settings.hourAlertThresholds),
  );
  const [sending, setSending] = useState(false);
  const [syncing, setSyncing] = useState(false);

  return (
    <div className="glass space-y-4 rounded-2xl p-4">
      <div>
        <h2 className="font-display text-xl">Settings</h2>
        <p className="mt-1 text-sm text-[var(--muted)]">
          hawerz preferences — city and timezone are set when you create each
          event.
        </p>
      </div>

      <div className="space-y-3">
        <Toggle
          label="Auto-track by location"
          checked={settings.geoTrackingEnabled}
          onChange={(geoTrackingEnabled) => onChange({ geoTrackingEnabled })}
        />
        <Toggle
          label="Calendar: planned block on Build days, timed hours when a day finishes"
          checked={settings.autoAddToCalendar}
          onChange={(autoAddToCalendar) => onChange({ autoAddToCalendar })}
        />
        <Toggle
          label="Also download .ics for planned + finished days"
          checked={settings.autoDownloadIcs}
          onChange={(autoDownloadIcs) => onChange({ autoDownloadIcs })}
        />
        <Toggle
          label="Auto clock-out at end of that calendar day (midnight)"
          checked={settings.autoStopAtEndOfDay}
          onChange={(autoStopAtEndOfDay) => onChange({ autoStopAtEndOfDay })}
        />
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Max shift before auto clock-out (hours)
        </span>
        <input
          type="number"
          min={0}
          max={24}
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
          value={settings.autoStopMaxHours}
          onChange={(e) =>
            onChange({
              autoStopMaxHours: Math.max(
                0,
                Math.min(24, Number(e.target.value) || 0),
              ),
            })
          }
        />
        <p className="text-[11px] text-[var(--muted)]">
          Safety net if you forget to stop (0 = off). Uses the earliest of:
          armed end, max hours, or end of day.
        </p>
      </label>

      <div className="space-y-3 border-t border-[var(--line)] pt-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Cloud sync (phone + desktop)
        </p>
        <label className="block space-y-1">
          <span className="text-sm">Sync key</span>
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
            value={settings.cloudSyncKey}
            onChange={(e) => onChange({ cloudSyncKey: e.target.value.trim() })}
            placeholder="Same as HAWERZ_SYNC_KEY"
          />
          <p className="text-[11px] leading-snug text-[var(--muted)]">
            Publish hawerz as <span className="font-semibold">Private</span>{" "}
            (Cursor sign-in), then enter the same Cursor secret{" "}
            <span className="font-mono text-[10px]">HAWERZ_SYNC_KEY</span>{" "}
            (24+ mixed characters) on phone and desktop.
          </p>
        </label>
        {onSyncNow ? (
          <button
            type="button"
            disabled={syncing || settings.cloudSyncKey.trim().length < 24}
            onClick={() => {
              setSyncing(true);
              try {
                const result = onSyncNow();
                void Promise.resolve(result).finally(() => {
                  window.setTimeout(() => setSyncing(false), 500);
                });
              } catch {
                setSyncing(false);
              }
            }}
            className="tap min-h-11 w-full rounded-xl border border-[var(--day)]/40 text-sm font-semibold text-[var(--day)] disabled:opacity-50"
          >
            {syncing ? "Syncing phone ↔ desktop…" : "Sync hours now"}
          </button>
        ) : null}
      </div>

      <div className="space-y-3 border-t border-[var(--line)] pt-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Hour alerts
        </p>
        <label className="block space-y-1">
          <span className="text-sm">Ping at these hours (comma-separated)</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="10, 14"
            className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
            value={alertsDraft}
            onChange={(e) => setAlertsDraft(e.target.value)}
            onBlur={() => {
              const hourAlertThresholds = parseHourAlerts(alertsDraft);
              setAlertsDraft(formatHourAlerts(hourAlertThresholds));
              onChange({ hourAlertThresholds });
            }}
          />
          <p className="text-[11px] text-[var(--muted)]">
            Example: 10, 14 — Telegram pings only the day you’re clocked into
            (not every calendar day). No stops that day’s timer. Keep hawerz
            open (or reopen) so pings can send.
          </p>
        </label>
        {onHourAlertTest ? (
          <button
            type="button"
            onClick={onHourAlertTest}
            className="tap min-h-11 w-full rounded-xl border border-[var(--live)]/40 text-sm font-semibold text-[var(--live)]"
          >
            Test Yes / No → Telegram + screen
          </button>
        ) : null}
        <Toggle
          label="Phone / browser notifications"
          checked={settings.browserNotifications}
          onChange={(browserNotifications) => {
            onChange({ browserNotifications });
            if (browserNotifications) {
              void ensureBrowserNotificationPermission();
            }
          }}
        />
        <Toggle
          label="Also send alerts to Telegram"
          checked={settings.telegramAlertsEnabled}
          onChange={(telegramAlertsEnabled) =>
            onChange({ telegramAlertsEnabled })
          }
        />
        {settings.telegramAlertsEnabled ? (
          <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/50 p-3">
            <p className="text-xs leading-snug text-[var(--muted)]">
              Alerts go through hawerz’s server proxy (token never appears in
              browser URLs). Prefer the Cursor App secret{" "}
              <span className="font-mono text-[10px]">TELEGRAM_BOT_TOKEN</span>
              ; otherwise paste a token here for this browser session only. Chat
              id stays on this device. No opens hawerz and asks you to confirm
              before clock-out.
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                Bot token (this session)
              </span>
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                value={settings.telegramBotToken}
                onChange={(e) =>
                  onChange({ telegramBotToken: e.target.value.trim() })
                }
                placeholder="Optional if app secret is set"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                Chat id
              </span>
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-3 text-base outline-none focus:ring-2 focus:ring-[var(--day)]"
                value={settings.telegramChatId}
                onChange={(e) =>
                  onChange({ telegramChatId: e.target.value.trim() })
                }
                placeholder="e.g. 123456789"
              />
            </label>
            {onTelegramTest ? (
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  setSending(true);
                  try {
                    const result = onTelegramTest();
                    void Promise.resolve(result).finally(() => {
                      window.setTimeout(() => setSending(false), 400);
                    });
                  } catch {
                    setSending(false);
                  }
                }}
                className="tap min-h-11 w-full rounded-xl bg-[var(--live)] text-sm font-bold text-[#062416] disabled:opacity-60"
              >
                {sending ? "Sending…" : "Send Yes / No to my Telegram"}
              </button>
            ) : null}
            {statusMessage ? (
              <p
                className="rounded-lg border border-[var(--live)]/30 bg-[var(--live)]/10 px-3 py-2 text-xs leading-snug"
                role="status"
              >
                {statusMessage}
              </p>
            ) : (
              <p className="text-[11px] leading-snug text-[var(--muted)]">
                Needs sync key + chat id. After you tap Send, a status line
                appears here (and above Settings).
              </p>
            )}
          </div>
        ) : null}

        <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            iPhone app (Safari)
          </p>
          <p className="text-xs leading-snug text-[var(--muted)]">
            Use Safari (not Chrome). Open https://hawerz.apps.grok.bot → Share →
            Add to Home Screen → Add. If the page is blank: Settings → Safari →
            Clear History and Website Data for hawerz, then reopen the link.
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/50 p-3">
          <img
            src="/hawerz-logo.png"
            alt="hawerz logo"
            width={56}
            height={56}
            className="h-14 w-14 rounded-xl object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Telegram bot picture</p>
            <p className="text-[11px] leading-snug text-[var(--muted)]">
              Download the logo → Telegram @BotFather → /setuserpic → choose
              your bot → upload this image.
            </p>
            <a
              href="/hawerz-logo.png"
              download="hawerz-logo.png"
              className="tap mt-1 inline-block text-xs font-semibold text-[var(--day)]"
            >
              Download hawerz logo
            </a>
          </div>
        </div>
      </div>

      {onPurgeCalendar ? (
        <div className="space-y-2 rounded-xl border border-dashed border-[var(--line)] bg-[var(--bg-0)]/50 px-3 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Temp · calendar cleanup
          </p>
          <p className="text-xs leading-snug text-[var(--muted)]">
            While building: download one cancel-all.ics for every planned + timed
            entry this app synced, then open Google month view so leftover web
            events are easy to delete. Hours in the app stay.
          </p>
          <button
            type="button"
            onClick={onPurgeCalendar}
            className="tap min-h-11 w-full rounded-xl bg-[var(--danger)]/15 px-4 text-sm font-semibold text-[var(--danger)] active:bg-[var(--danger)]/25"
          >
            Delete all added calendar entries
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4">
      <span className="text-sm">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-7 w-12 rounded-full transition ${
          checked ? "bg-[var(--live)]" : "bg-[var(--bg-2)]"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white transition ${
            checked ? "translate-x-5" : ""
          }`}
        />
      </button>
    </label>
  );
}
