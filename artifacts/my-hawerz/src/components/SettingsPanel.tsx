import { useEffect, useState } from "react";
import type { AppSettings } from "@/lib/storage";
import { cursorAuthorizeUrl } from "@/lib/cloudSync";
import { SpreadsheetLinkField } from "@/components/SpreadsheetLinkField";
import {
  invoiceFromNeedsSeed,
  isRobbinsInvoiceClient,
  removeInvoiceClient,
  sheetsWebhookForClient,
  spreadsheetUrlForClient,
  upsertInvoiceClient,
  withClientSheetsUrl,
  withClientSheetsWebhook,
  withDefaultInvoiceFrom,
} from "@/lib/invoiceClients";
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

  // Fill blank FROM fields with Michail’s template so Settings shows real values.
  useEffect(() => {
    if (!invoiceFromNeedsSeed(settings)) return;
    onChange(withDefaultInvoiceFrom(settings));
  }, [settings, onChange]);

  const from = withDefaultInvoiceFrom(settings);
  const activeClient = (settings.invoiceClients || []).find(
    (c) => c.id === (settings.invoiceActiveClientId || ""),
  );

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
          onChange={(autoStopAtEndOfDay) =>
            onChange({
              autoStopAtEndOfDay,
              legacyAutoStopCleared: true,
              legacyAutoStopClearedV3: true,
            })
          }
        />
        <p className="text-[11px] leading-snug text-[var(--muted)] -mt-2">
          Off by default. When on, a live day stops at midnight for that day —
          that used to look like the timer dying for no reason.
        </p>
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
              legacyAutoStopCleared: true,
              legacyAutoStopClearedV3: true,
            })
          }
        />
        <p className="text-[11px] text-[var(--muted)]">
          0 = off (recommended for long Destiny days). Old builds used 12h and
          stopped the clock alone. Scheduled end still works if you set one.
        </p>
      </label>

      <div className="space-y-3 border-t border-[var(--line)] pt-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Invoice defaults
        </p>
        <p className="text-[11px] leading-snug text-[var(--muted)]">
          Your header fields, and one saved client at a time: BILL TO plus
          that client’s Google Sheets webhook so the invoice lands in their
          workbook.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--muted)]">Travel ($/day)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={settings.invoiceTravelRate}
              onChange={(e) =>
                onChange({
                  invoiceTravelRate: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--muted)]">Under 10h ($/day)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={settings.invoiceUnder10Rate}
              onChange={(e) =>
                onChange({
                  invoiceUnder10Rate: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--muted)]">Over 10h ($/day)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={settings.invoiceDayRate}
              onChange={(e) =>
                onChange({
                  invoiceDayRate: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--muted)]">Over 14h ($/day)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={settings.invoiceOver14Rate}
              onChange={(e) =>
                onChange({
                  invoiceOver14Rate: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
            />
          </label>
        </div>
        <label className="block space-y-1 text-xs">
          <span className="text-[var(--muted)]">Next invoice number</span>
          <input
            type="number"
            min={1}
            step="1"
            value={settings.invoiceNextNumber}
            onChange={(e) =>
              onChange({
                invoiceNextNumber: Math.max(
                  1,
                  Math.floor(Number(e.target.value) || 1),
                ),
              })
            }
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-[var(--muted)]">Your name</span>
          <input
            type="text"
            value={from.invoiceFromName}
            onChange={(e) => onChange({ invoiceFromName: e.target.value })}
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-[var(--muted)]">Your address</span>
          <textarea
            value={from.invoiceFromAddress}
            onChange={(e) => onChange({ invoiceFromAddress: e.target.value })}
            rows={2}
            className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2 text-sm"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-[var(--muted)]">Phone</span>
          <input
            type="text"
            value={from.invoicePhone}
            onChange={(e) => onChange({ invoicePhone: e.target.value })}
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-[var(--muted)]">Federal Tax ID</span>
          <input
            type="text"
            value={from.invoiceTaxId}
            onChange={(e) => onChange({ invoiceTaxId: e.target.value })}
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-[var(--muted)]">Account information</span>
          <input
            type="text"
            value={from.invoiceAccountInfo}
            onChange={(e) => onChange({ invoiceAccountInfo: e.target.value })}
            placeholder="BANK … : account, Your Name"
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>

        <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/40 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Invoice clients
          </p>
          <p className="text-[11px] leading-snug text-[var(--muted)]">
            Choose one client to see their name, BILL TO, webhook, and
            spreadsheet. Save updates that client only.
          </p>
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--muted)]">Active client</span>
            <select
              value={settings.invoiceActiveClientId || ""}
              onChange={(e) => {
                const id = e.target.value;
                const c = (settings.invoiceClients || []).find((x) => x.id === id);
                if (!c) {
                  onChange({ invoiceActiveClientId: "" });
                  return;
                }
                onChange({
                  invoiceActiveClientId: c.id,
                  invoiceClientLabel: c.label,
                  invoiceBillTo: c.billTo,
                  ...(c.rates
                    ? {
                        invoiceTravelRate: c.rates.travel,
                        invoiceUnder10Rate: c.rates.under10,
                        invoiceDayRate: c.rates.over10,
                        invoiceOver14Rate: c.rates.over14,
                      }
                    : {}),
                });
              }}
              className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
            >
              <option value="">— None —</option>
              {(settings.invoiceClients || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--muted)]">Client name (tab label)</span>
            <input
              type="text"
              value={settings.invoiceClientLabel}
              onChange={(e) => onChange({ invoiceClientLabel: e.target.value })}
              placeholder="Tony Robbins"
              className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
            />
          </label>
          <label className="block space-y-1 text-xs">
            <span className="text-[var(--muted)]">BILL TO</span>
            <textarea
              value={settings.invoiceBillTo}
              onChange={(e) => onChange({ invoiceBillTo: e.target.value })}
              rows={3}
              placeholder={"Robbins Research International, Inc.\n9051 Mira Mesa Blvd, San Diego, CA 92196"}
              className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2 text-sm"
            />
          </label>
          {activeClient ? (
            <>
              <label className="block space-y-1 text-xs">
                <span className="text-[var(--muted)]">
                  Google Sheets webhook
                </span>
                <input
                  key={activeClient.id}
                  type="url"
                  value={sheetsWebhookForClient(
                    activeClient,
                    settings.invoiceSheetsWebhook,
                  )}
                  onChange={(e) => {
                    const url = e.target.value.trim();
                    onChange({
                      invoiceClients: withClientSheetsWebhook(
                        settings.invoiceClients || [],
                        activeClient.id,
                        url,
                      ),
                      ...(isRobbinsInvoiceClient(activeClient)
                        ? { invoiceSheetsWebhook: url }
                        : {}),
                    });
                  }}
                  placeholder="https://script.google.com/macros/s/…/exec"
                  aria-label={`${activeClient.label} Google Sheets webhook`}
                  className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
                />
              </label>
              <SpreadsheetLinkField
                clientId={activeClient.id}
                clientLabel={activeClient.label}
                savedUrl={spreadsheetUrlForClient(activeClient)}
                onSave={(url) =>
                  onChange({
                    invoiceClients: withClientSheetsUrl(
                      settings.invoiceClients || [],
                      activeClient.id,
                      url,
                    ),
                  })
                }
              />
              <span className="block text-[10px] leading-snug text-[var(--muted)]">
                In this invoice spreadsheet: Extensions → Apps Script → paste
                scripts/hawerz-invoice-sheets.gs → deploy as web app → paste
                that workbook’s URL here. Redeploy after script updates so the
                logo appears and later events append to the month tab.
              </span>
            </>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                try {
                  const { clients, client } = upsertInvoiceClient(
                    settings.invoiceClients || [],
                    {
                      id: settings.invoiceActiveClientId || undefined,
                      label: settings.invoiceClientLabel,
                      billTo: settings.invoiceBillTo,
                      rates: {
                        travel: settings.invoiceTravelRate,
                        under10: settings.invoiceUnder10Rate,
                        over10: settings.invoiceDayRate,
                        over14: settings.invoiceOver14Rate,
                      },
                      ...(activeClient
                        ? {
                            sheetsWebhook: sheetsWebhookForClient(
                              activeClient,
                              settings.invoiceSheetsWebhook,
                            ),
                            sheetsUrl: spreadsheetUrlForClient(activeClient),
                          }
                        : {}),
                    },
                  );
                  onChange({
                    invoiceClients: clients,
                    invoiceActiveClientId: client.id,
                    invoiceClientLabel: client.label,
                    invoiceBillTo: client.billTo,
                    ...(isRobbinsInvoiceClient(client)
                      ? {
                          invoiceSheetsWebhook: sheetsWebhookForClient(
                            client,
                            settings.invoiceSheetsWebhook,
                          ),
                        }
                      : {}),
                    ...(client.rates
                      ? {
                          invoiceTravelRate: client.rates.travel,
                          invoiceUnder10Rate: client.rates.under10,
                          invoiceDayRate: client.rates.over10,
                          invoiceOver14Rate: client.rates.over14,
                        }
                      : {}),
                  });
                } catch {
                  /* need a name */
                }
              }}
              className="tap min-h-11 rounded-xl bg-[var(--day)] text-sm font-bold text-[#041018]"
            >
              Save client
            </button>
            <button
              type="button"
              disabled={!settings.invoiceActiveClientId}
              onClick={() => {
                const next = removeInvoiceClient(
                  settings.invoiceClients || [],
                  settings.invoiceActiveClientId,
                );
                const first = next[0];
                onChange({
                  invoiceClients: next,
                  invoiceActiveClientId: first?.id || "",
                  invoiceClientLabel: first?.label || "",
                  invoiceBillTo: first?.billTo || "",
                  ...(first?.rates
                    ? {
                        invoiceTravelRate: first.rates.travel,
                        invoiceUnder10Rate: first.rates.under10,
                        invoiceDayRate: first.rates.over10,
                        invoiceOver14Rate: first.rates.over14,
                      }
                    : {}),
                });
              }}
              className="tap min-h-11 rounded-xl border border-[var(--line)] text-sm font-semibold text-[var(--muted)] disabled:opacity-40"
            >
              Remove
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3 border-t border-[var(--line)] pt-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Cloud sync (phone + desktop)
        </p>
        <p className="text-[11px] leading-snug text-[var(--muted)]">
          Sign in once on phone and desktop with the same Cursor account.
          Hours, events, deletes, Destiny, and OT stay matched automatically —
          you do not need to tap Sync every time. Publishes and empty sync
          cannot erase richer hours: the cloud refuses wipe writes, and this
          device keeps a local backup of your events.
        </p>
        <button
          type="button"
          onClick={() => {
            window.location.assign(cursorAuthorizeUrl());
          }}
          className="tap min-h-11 w-full rounded-xl border border-[var(--line)] text-sm font-semibold"
        >
          Sign in to Cursor (once per device)
        </button>
        {onSyncNow ? (
          <button
            type="button"
            disabled={syncing}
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
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] text-sm font-medium text-[var(--muted)] disabled:opacity-50"
          >
            {syncing ? "Refreshing…" : "Refresh now (optional)"}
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
            Example: 10, 14 — pings ~1 minute before each mark on the day
            you’re clocked into. No stops that day’s timer. With hawerz open
            (phone or desktop, same Cursor account), alerts fire in the
            browser. With the app closed, server cron (~every 2 min) needs
            chat id saved + HAWERZ_CRON_SECRET and CURSOR_API_KEY in GitHub
            Actions after PR #139 merges to main.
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
              Bot token is the Cursor secret{" "}
              <span className="font-mono text-[10px]">TELEGRAM_BOT_TOKEN</span>{" "}
              (server only). Open your bot in Telegram → Start → paste your
              numeric chat id here → tap{" "}
              <span className="font-semibold">Send Yes / No</span> (that syncs
              the id into the vault, then messages you). Same chat id syncs
              phone ↔ desktop. Yes/No links open hawerz — use a browser where
              you’re already signed into Cursor (on phone: Open in Safari, not
              only Telegram’s in-app browser).
            </p>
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
                Sign in + chat id. Tap Send to verify Telegram; a status line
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
            Add to Home Screen → Add. The icon must be the hawerz logo (teal
            mark + word), not a grey “H”. Delete any old H shortcut first, then
            Add again after this update. Blank page: Settings → Safari → Clear
            History and Website Data for hawerz, then reopen the link.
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
