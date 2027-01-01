import {
  Check,
  Copy,
  Download,
  Plus,
  Printer,
  Sheet,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  billableInvoicePayers,
  buildInvoiceDoc,
  buildSheetsMonthPayloads,
  downloadInvoiceHtml,
  formatInvoiceText,
  formatMoney,
  openInvoicePrintWindow,
  ONSITE_T_LABEL,
  ONSITE_X_LABEL,
  PROJECT_MANAGEMENT_AMOUNT,
  PROJECT_MANAGEMENT_LABEL,
  PROJECT_MANAGEMENT_LINE_ID,
  type InvoiceExpense,
} from "@/lib/invoice";
import { sheetsExportStatusMessage } from "@/lib/sheetsMonthTab";
import {
  ACOLAD_CLIENT_ID,
  ACOLAD_INVOICE_CLIENT,
  invoiceFromNeedsSeed,
  ROBBINS_CLIENT_ID,
  ROBBINS_INVOICE_CLIENT,
  ROBBINS_RATE_SCHEDULE,
  isRobbinsInvoiceClient,
  removeInvoiceClient,
  sheetsWebhookForClient,
  spreadsheetUrlForClient,
  upsertInvoiceClient,
  withClientSheetsUrl,
  withClientSheetsWebhook,
  withDefaultInvoiceFrom,
  type InvoiceClient,
  type InvoiceRateSchedule,
} from "@/lib/invoiceClients";
import {
  OpenSpreadsheetLink,
  SpreadsheetLinkField,
} from "@/components/SpreadsheetLinkField";
import { ACOLAD_ONSITE_RATES } from "@/lib/acoladOnsiteRates";
import { VIRTUAL_RATES } from "@/lib/virtualRates";
import type { DayPayer } from "@/lib/hours";
import {
  invoiceLogoAssets,
  normalizeInvoiceLogoStyle,
  type InvoiceLogoStyle,
} from "@/lib/invoiceLogo";
import type { HourEvent } from "@/lib/hours";
import { openExternalUrl } from "@/lib/platform";
import type { AppSettings } from "@/lib/storage";

function scheduleFromSettings(settings: AppSettings): InvoiceRateSchedule {
  return {
    travel: settings.invoiceTravelRate || ROBBINS_RATE_SCHEDULE.travel,
    under10: settings.invoiceUnder10Rate || ROBBINS_RATE_SCHEDULE.under10,
    over10: settings.invoiceDayRate || ROBBINS_RATE_SCHEDULE.over10,
    over14: settings.invoiceOver14Rate || ROBBINS_RATE_SCHEDULE.over14,
  };
}

function fromFieldsFromSettings(settings: AppSettings) {
  return withDefaultInvoiceFrom({
    invoiceFromName: settings.invoiceFromName,
    invoiceFromAddress: settings.invoiceFromAddress,
    invoicePhone: settings.invoicePhone,
    invoiceTaxId: settings.invoiceTaxId,
    invoiceAccountInfo: settings.invoiceAccountInfo,
  });
}

function clientForPayer(
  clients: InvoiceClient[],
  payer: DayPayer,
): InvoiceClient {
  if (payer === "acolad") {
    return (
      clients.find(
        (c) => c.id === ACOLAD_CLIENT_ID || /^acolad$/i.test(c.label),
      ) || ACOLAD_INVOICE_CLIENT
    );
  }
  return (
    clients.find(
      (c) =>
        c.id === ROBBINS_CLIENT_ID ||
        /tony robbins/i.test(c.label) ||
        /robbins/i.test(c.label),
    ) || ROBBINS_INVOICE_CLIENT
  );
}

export function EventInvoice({
  event,
  now,
  timeZone,
  settings,
  onChangeSettings,
  onChangeExpenses,
  onDeleteProjectManagement,
  onChangeDayRate,
}: {
  event: HourEvent;
  now: Date;
  timeZone: string;
  settings: AppSettings;
  onChangeSettings: (patch: Partial<AppSettings>) => void;
  onChangeExpenses: (expenses: InvoiceExpense[]) => void;
  onDeleteProjectManagement: () => void;
  onChangeDayRate: (dayId: string, rate: number | null) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [sheetMsg, setSheetMsg] = useState<string | null>(null);
  const [sheetBusy, setSheetBusy] = useState(false);
  const initialRates = scheduleFromSettings(settings);
  const initialFrom = fromFieldsFromSettings(settings);
  const [dayRate, setDayRate] = useState(String(initialRates.over10));
  const [travelRate, setTravelRate] = useState(String(initialRates.travel));
  const [under10Rate, setUnder10Rate] = useState(String(initialRates.under10));
  const [over14Rate, setOver14Rate] = useState(String(initialRates.over14));
  const [accountInfo, setAccountInfo] = useState(initialFrom.invoiceAccountInfo);
  const [fromName, setFromName] = useState(initialFrom.invoiceFromName);
  const [fromAddress, setFromAddress] = useState(initialFrom.invoiceFromAddress);
  const [phone, setPhone] = useState(initialFrom.invoicePhone);
  const [taxId, setTaxId] = useState(initialFrom.invoiceTaxId);
  const [billTo, setBillTo] = useState(settings.invoiceBillTo || "");
  const [clientLabel, setClientLabel] = useState(
    settings.invoiceClientLabel || "",
  );
  const [clients, setClients] = useState<InvoiceClient[]>(
    settings.invoiceClients || [],
  );
  const [activeClientId, setActiveClientId] = useState(
    settings.invoiceActiveClientId || "",
  );
  const [invoiceNo, setInvoiceNo] = useState(
    String(settings.invoiceNextNumber || 1),
  );
  const [webhook, setWebhook] = useState(settings.invoiceSheetsWebhook || "");
  const [logoStyle, setLogoStyle] = useState<InvoiceLogoStyle>(
    normalizeInvoiceLogoStyle(settings.invoiceLogoStyle),
  );
  const [expLabel, setExpLabel] = useState("Lyft/Uber expenses");
  const [expAmount, setExpAmount] = useState("");
  const [clientMsg, setClientMsg] = useState<string | null>(null);
  const [invoicePayer, setInvoicePayer] = useState<DayPayer>("tony");
  const logo = invoiceLogoAssets(logoStyle);

  // Persist template FROM into settings when vault still has blanks.
  useEffect(() => {
    if (!invoiceFromNeedsSeed(settings)) return;
    onChangeSettings(fromFieldsFromSettings(settings));
  }, [settings, onChangeSettings]);

  // Stay in sync when Settings / cloud pull updates invoice defaults.
  useEffect(() => {
    const from = fromFieldsFromSettings(settings);
    setClients(settings.invoiceClients || []);
    setActiveClientId(settings.invoiceActiveClientId || "");
    if (settings.invoiceClientLabel) setClientLabel(settings.invoiceClientLabel);
    if (settings.invoiceBillTo) setBillTo(settings.invoiceBillTo);
    setFromName(from.invoiceFromName);
    setFromAddress(from.invoiceFromAddress);
    setPhone(from.invoicePhone);
    setTaxId(from.invoiceTaxId);
    setAccountInfo(from.invoiceAccountInfo);
    if (settings.invoiceTravelRate != null)
      setTravelRate(String(settings.invoiceTravelRate));
    if (settings.invoiceUnder10Rate != null)
      setUnder10Rate(String(settings.invoiceUnder10Rate));
    if (settings.invoiceDayRate != null)
      setDayRate(String(settings.invoiceDayRate));
    if (settings.invoiceOver14Rate != null)
      setOver14Rate(String(settings.invoiceOver14Rate));
    setLogoStyle(normalizeInvoiceLogoStyle(settings.invoiceLogoStyle));
  }, [
    settings.invoiceClients,
    settings.invoiceActiveClientId,
    settings.invoiceClientLabel,
    settings.invoiceBillTo,
    settings.invoiceFromName,
    settings.invoiceFromAddress,
    settings.invoicePhone,
    settings.invoiceTaxId,
    settings.invoiceAccountInfo,
    settings.invoiceTravelRate,
    settings.invoiceUnder10Rate,
    settings.invoiceDayRate,
    settings.invoiceOver14Rate,
    settings.invoiceLogoStyle,
  ]);

  const expenses = event.invoiceExpenses || [];
  const invoiceRates = {
    dayRate: Number(dayRate) || 0,
    travelRate: Number(travelRate) || 0,
    under10Rate: Number(under10Rate) || 0,
    over10Rate: Number(dayRate) || 0,
    over14Rate: Number(over14Rate) || 0,
  };
  const payers = billableInvoicePayers(event, invoiceRates, { now, timeZone });
  const selectedPayer: DayPayer | undefined = payers.includes(invoicePayer)
    ? invoicePayer
    : payers[0];
  const expensePayer: DayPayer | undefined = payers.includes("tony")
    ? "tony"
    : payers[0];
  const webhookClient = selectedPayer
    ? clientForPayer(clients, selectedPayer)
    : clients.find((c) => c.id === activeClientId) || ROBBINS_INVOICE_CLIENT;
  const resolvedWebhook = sheetsWebhookForClient(
    webhookClient,
    settings.invoiceSheetsWebhook,
  );
  const resolvedSheetUrl = spreadsheetUrlForClient(webhookClient);

  // Keep webhook aligned with the selected payer / vault. Missing this left
  // the field sticky-empty after cloud pull so Add tab stayed disabled forever.
  useEffect(() => {
    setWebhook(resolvedWebhook);
  }, [resolvedWebhook, webhookClient.id]);

  const lastPayerRef = useRef<DayPayer | undefined>(undefined);
  useEffect(() => {
    if (!selectedPayer || lastPayerRef.current === selectedPayer) return;
    lastPayerRef.current = selectedPayer;
    const client = clientForPayer(clients, selectedPayer);
    setInvoicePayer(selectedPayer);
    setActiveClientId(client.id);
    setClientLabel(client.label);
    setBillTo(client.billTo);
  }, [selectedPayer, clients]);

  const currentSchedule = (): InvoiceRateSchedule => ({
    travel: Math.max(0, Number(travelRate) || 0),
    under10: Math.max(0, Number(under10Rate) || 0),
    over10: Math.max(0, Number(dayRate) || 0),
    over14: Math.max(0, Number(over14Rate) || 0),
  });

  const applySchedule = (rates: InvoiceRateSchedule) => {
    setTravelRate(String(rates.travel));
    setUnder10Rate(String(rates.under10));
    setDayRate(String(rates.over10));
    setOver14Rate(String(rates.over14));
  };

  const invoiceRatesForDoc = {
    dayRate: Number(dayRate) || 0,
    travelRate: Number(travelRate) || 0,
    under10Rate: Number(under10Rate) || 0,
    over10Rate: Number(dayRate) || 0,
    over14Rate: Number(over14Rate) || 0,
  };
  const invoiceMetaForDoc = {
    accountInfo,
    eventName: event.name,
    fromName,
    fromAddress,
    phone,
    taxId,
    billTo,
    invoiceNo: Number(invoiceNo) || 1,
    clientLabel,
    logoStyle,
  };
  const invoiceOptsForDoc = {
    now,
    timeZone,
    expenses:
      !selectedPayer || selectedPayer === expensePayer ? expenses : [],
    payer: selectedPayer,
  };

  const doc = useMemo(
    () =>
      buildInvoiceDoc(
        event,
        invoiceRatesForDoc,
        invoiceMetaForDoc,
        invoiceOptsForDoc,
      ),
    [
      event,
      dayRate,
      travelRate,
      under10Rate,
      over14Rate,
      accountInfo,
      fromName,
      fromAddress,
      phone,
      taxId,
      billTo,
      invoiceNo,
      clientLabel,
      logoStyle,
      now,
      timeZone,
      expenses,
      selectedPayer,
      expensePayer,
    ],
  );

  const monthPayloads = useMemo(
    () =>
      buildSheetsMonthPayloads(
        event,
        invoiceRatesForDoc,
        invoiceMetaForDoc,
        invoiceOptsForDoc,
      ),
    [
      event,
      dayRate,
      travelRate,
      under10Rate,
      over14Rate,
      accountInfo,
      fromName,
      fromAddress,
      phone,
      taxId,
      billTo,
      invoiceNo,
      clientLabel,
      logoStyle,
      now,
      timeZone,
      expenses,
      selectedPayer,
      expensePayer,
    ],
  );

  function clientsWithSelectedWebhook(
    url: string,
    base: InvoiceClient[] = clients,
  ): InvoiceClient[] {
    const withExisting = base.some((c) => c.id === webhookClient.id)
      ? base
      : [...base, webhookClient];
    return withClientSheetsWebhook(withExisting, webhookClient.id, url);
  }

  function persistRates(extra: Partial<AppSettings> = {}) {
    const rates = currentSchedule();
    const nextClients = clientsWithSelectedWebhook(webhook);
    setClients(nextClients);
    onChangeSettings({
      invoiceDayRate: rates.over10,
      invoiceTravelRate: rates.travel,
      invoiceUnder10Rate: rates.under10,
      invoiceOver14Rate: rates.over14,
      invoiceAccountInfo: accountInfo.trim(),
      invoiceFromName: fromName.trim(),
      invoiceFromAddress: fromAddress.trim(),
      invoicePhone: phone.trim(),
      invoiceTaxId: taxId.trim(),
      invoiceBillTo: billTo.trim(),
      invoiceClientLabel: clientLabel.trim(),
      invoiceClients: nextClients,
      invoiceActiveClientId: activeClientId,
      invoiceNextNumber: Math.max(1, Math.floor(Number(invoiceNo) || 1)),
      invoiceLogoStyle: logoStyle,
      ...(isRobbinsInvoiceClient(webhookClient)
        ? { invoiceSheetsWebhook: webhook.trim() }
        : {}),
      ...extra,
    });
  }

  function onBlurPersist() {
    persistRates();
  }

  function selectClient(id: string) {
    if (!id) {
      setActiveClientId("");
      persistRates({ invoiceActiveClientId: "" });
      return;
    }
    const c = clients.find((x) => x.id === id);
    if (!c) return;
    setActiveClientId(c.id);
    setClientLabel(c.label);
    setBillTo(c.billTo);
    const rates = c.rates || scheduleFromSettings(settings);
    applySchedule(rates);
    setClientMsg(`Loaded “${c.label}”`);
    window.setTimeout(() => setClientMsg(null), 2000);
    onChangeSettings({
      invoiceActiveClientId: c.id,
      invoiceClientLabel: c.label,
      invoiceBillTo: c.billTo,
      invoiceClients: clients,
      invoiceTravelRate: rates.travel,
      invoiceUnder10Rate: rates.under10,
      invoiceDayRate: rates.over10,
      invoiceOver14Rate: rates.over14,
    });
  }

  function saveCurrentClient() {
    try {
      const rates = currentSchedule();
      const { clients: next, client } = upsertInvoiceClient(clients, {
        id: activeClientId || undefined,
        label: clientLabel,
        billTo,
        rates,
      });
      setClients(next);
      setActiveClientId(client.id);
      setClientLabel(client.label);
      setBillTo(client.billTo);
      if (client.rates) applySchedule(client.rates);
      setClientMsg(`Saved “${client.label}”`);
      window.setTimeout(() => setClientMsg(null), 2000);
      onChangeSettings({
        invoiceClients: next,
        invoiceActiveClientId: client.id,
        invoiceClientLabel: client.label,
        invoiceBillTo: client.billTo,
        invoiceTravelRate: rates.travel,
        invoiceUnder10Rate: rates.under10,
        invoiceDayRate: rates.over10,
        invoiceOver14Rate: rates.over14,
      });
    } catch {
      setClientMsg("Add a client name first");
      window.setTimeout(() => setClientMsg(null), 2500);
    }
  }

  function deleteActiveClient() {
    if (!activeClientId) return;
    const next = removeInvoiceClient(clients, activeClientId);
    setClients(next);
    setActiveClientId(next[0]?.id || "");
    if (next[0]) {
      setClientLabel(next[0].label);
      setBillTo(next[0].billTo);
      if (next[0].rates) applySchedule(next[0].rates);
      onChangeSettings({
        invoiceClients: next,
        invoiceActiveClientId: next[0].id,
        invoiceClientLabel: next[0].label,
        invoiceBillTo: next[0].billTo,
        ...(next[0].rates
          ? {
              invoiceTravelRate: next[0].rates.travel,
              invoiceUnder10Rate: next[0].rates.under10,
              invoiceDayRate: next[0].rates.over10,
              invoiceOver14Rate: next[0].rates.over14,
            }
          : {}),
      });
    } else {
      onChangeSettings({
        invoiceClients: next,
        invoiceActiveClientId: "",
      });
    }
    setClientMsg("Client removed");
    window.setTimeout(() => setClientMsg(null), 2000);
  }

  async function copyText() {
    const text = formatInvoiceText(doc);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(ta);
      }
    }
  }

  function addExpense() {
    const amount = Number(expAmount);
    if (!expLabel.trim() || !Number.isFinite(amount) || amount < 0) return;
    onChangeExpenses([
      ...expenses,
      {
        id: `exp_${Date.now().toString(36)}`,
        label: expLabel.trim(),
        amount,
      },
    ]);
    setExpAmount("");
  }

  async function pushToSheets() {
    const url = webhook.trim();
    if (!url) {
      setSheetMsg("Paste your Apps Script webhook in Settings or above first");
      return;
    }
    if (monthPayloads.length === 0) return;
    setSheetBusy(true);
    setSheetMsg(null);
    persistRates();
    try {
      const written: Array<{
        tabName: string;
        sheetUrl?: string | null;
        logoSent?: boolean;
        logoInserted?: boolean | null;
        scriptVersion?: number | null;
        mode?: string | null;
        supportsAppend?: boolean;
      }> = [];
      for (const payload of monthPayloads) {
        const res = await fetch("/api/sheets-invoice", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            webhookUrl: url,
            invoice: payload,
          }),
        });
        const body = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          hint?: string;
          status?: number;
          message?: string;
          tabName?: string;
          sheetUrl?: string | null;
          logoSent?: boolean;
          logoInserted?: boolean | null;
          scriptVersion?: number | null;
          mode?: string | null;
          supportsAppend?: boolean;
        };
        if (!res.ok || !body.ok) {
          const upstreamHint =
            body.hint === "redeploy_webapp_anyone"
              ? "Redeploy Apps Script web app with access Anyone (Execute as Me)"
              : body.hint === "redeploy_webapp_copy_url"
                ? "Redeploy the web app and paste the new /exec URL into hawerz"
                : body.hint === "check_apps_script_executions"
                  ? body.message
                    ? `Apps Script error: ${body.message}`
                    : "Open Apps Script → Executions for the script error"
                  : null;
          setSheetMsg(
            body.error === "webhook_invalid"
              ? "Webhook must be a Google Apps Script web-app /exec URL"
              : body.error === "identity_required"
                ? "Sign in to Cursor first (Settings → Cloud sync)"
                : body.error === "sheets_upstream"
                  ? upstreamHint ||
                    `Sheets failed upstream${
                      body.status ? ` (HTTP ${body.status})` : ""
                    } — check Apps Script deploy (Anyone + /exec URL)`
                  : body.error === "sheets_script_error"
                    ? upstreamHint ||
                      "Apps Script ran but returned an error — check Executions"
                    : body.error === "sheets_unreachable"
                      ? "Could not reach Google Sheets bridge"
                      : `Sheets export failed (${body.error || res.status})`,
          );
          return;
        }
        written.push({
          tabName: body.tabName || payload.tabName,
          sheetUrl: body.sheetUrl,
          logoSent: body.logoSent,
          logoInserted: body.logoInserted,
          scriptVersion: body.scriptVersion,
          mode: body.mode,
          supportsAppend: body.supportsAppend,
        });
      }
      const nextNo =
        Math.max(1, Math.floor(Number(invoiceNo) || 1) + written.length);
      setInvoiceNo(String(nextNo));
      onChangeSettings({
        ...(isRobbinsInvoiceClient(webhookClient)
          ? { invoiceSheetsWebhook: url }
          : {}),
        invoiceNextNumber: nextNo,
        invoiceFromName: fromName.trim(),
        invoiceFromAddress: fromAddress.trim(),
        invoicePhone: phone.trim(),
        invoiceTaxId: taxId.trim(),
        invoiceBillTo: billTo.trim(),
        invoiceClientLabel: clientLabel.trim(),
        invoiceClients: clientsWithSelectedWebhook(url),
        invoiceActiveClientId: activeClientId,
        invoiceAccountInfo: accountInfo.trim(),
      });
      const first = written[0]!;
      const logoHint =
        first.logoSent === true && first.logoInserted === false
          ? " — logo missing: paste latest hawerz-invoice-sheets.gs and Redeploy the web app"
          : first.logoSent === true && first.logoInserted === true
            ? " — logo OK"
            : first.logoSent === true &&
                (first.scriptVersion == null || first.scriptVersion < 3)
              ? " — logo missing: Redeploy Apps Script (Deploy → Manage deployments → Edit → New version)"
              : "";
      const oldScript = written.find(
        (row) =>
          !sheetsExportStatusMessage({
            tabName: row.tabName,
            eventName: doc.eventName,
            mode: row.mode,
            scriptVersion: row.scriptVersion,
            supportsAppend: row.supportsAppend,
          }).appendConfirmed,
      );
      const status = sheetsExportStatusMessage({
        tabName: first.tabName,
        eventName: doc.eventName,
        mode: oldScript ? null : first.mode,
        scriptVersion: oldScript ? oldScript.scriptVersion : first.scriptVersion,
        supportsAppend: oldScript ? false : first.supportsAppend,
        sheetUrl: first.sheetUrl,
        extraTabs: written.slice(1).map((row) => row.tabName),
      });
      setSheetMsg(`${status.text}${status.appendConfirmed ? logoHint : ""}`);
      if (status.appendConfirmed && first.sheetUrl) {
        window.setTimeout(() => {
          // Mobile PWA: don't navigate the WebView away — keep a tappable link in the status.
          if (!openExternalUrl(first.sheetUrl!)) {
            setSheetMsg(
              `${status.text} Copy this link to open: ${first.sheetUrl}${logoHint}`,
            );
          }
        }, 400);
      }
    } catch {
      setSheetMsg("Could not reach Google Sheets bridge");
    } finally {
      setSheetBusy(false);
    }
  }

  return (
    <section className="mb-4 space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--bg-0)]/50 p-3">
      <div className="flex items-start gap-3">
        <img
          src={logo.dataUrl}
          alt="Michail Gurov"
          width={56}
          height={56}
          className="h-14 w-14 shrink-0 rounded-xl border border-[var(--line)] object-cover"
        />
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
            Client invoice
          </p>
          <p className="mt-0.5 text-sm font-semibold">
            Michail Gurov letterhead on print &amp; Sheets
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {monthPayloads.length > 1
              ? `Month tabs: ${monthPayloads.map((p) => p.tabName).join(", ")}`
              : `Tab name: ${monthPayloads[0]?.tabName || doc.sheetTabName}`}
          </p>
        </div>
      </div>

      {payers.length > 1 ? (
        <div className="grid grid-cols-2 gap-2">
          {payers.map((payer) => (
            <button
              key={payer}
              type="button"
              onClick={() => {
                const nextClients = clientsWithSelectedWebhook(webhook);
                const client = clientForPayer(nextClients, payer);
                setClients(nextClients);
                setInvoicePayer(payer);
                setActiveClientId(client.id);
                setClientLabel(client.label);
                setBillTo(client.billTo);
                onChangeSettings({
                  invoiceClients: nextClients,
                  invoiceActiveClientId: client.id,
                  invoiceClientLabel: client.label,
                  invoiceBillTo: client.billTo,
                  ...(isRobbinsInvoiceClient(webhookClient)
                    ? { invoiceSheetsWebhook: webhook.trim() }
                    : {}),
                });
              }}
              className={`tap min-h-11 rounded-xl px-1.5 text-center text-[13px] font-bold leading-tight sm:text-sm ${
                selectedPayer === payer
                  ? "bg-[var(--day)] text-[#041018]"
                  : "border border-[var(--line)] text-[var(--muted)]"
              }`}
            >
              {payer === "acolad" ? "Acolad" : "Tony Robbins"}
            </button>
          ))}
        </div>
      ) : selectedPayer ? (
        <p className="text-[11px] text-[var(--muted)]">
          Invoice for {selectedPayer === "acolad" ? "Acolad" : "Tony Robbins"}
        </p>
      ) : null}

      <fieldset className="space-y-2">
        <legend className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
          Letterhead logo
        </legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ["classic", "Abstract cream"],
              ["mark", "Dark MG"],
            ] as const
          ).map(([value, label]) => {
            const preview = invoiceLogoAssets(value);
            const active = logoStyle === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setLogoStyle(value);
                  onChangeSettings({ invoiceLogoStyle: value });
                }}
                className={`flex items-center gap-2 rounded-xl border p-2 text-left transition ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent)]/10"
                    : "border-[var(--line)] bg-[var(--bg-0)]/40"
                }`}
              >
                <img
                  src={preview.dataUrl}
                  alt=""
                  width={40}
                  height={40}
                  className="h-10 w-10 shrink-0 rounded-lg border border-[var(--line)] object-cover"
                />
                <span className="text-xs font-medium leading-tight">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {selectedPayer === "acolad" ? (
        <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/40 p-3">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-[var(--muted)]">
            {ONSITE_X_LABEL}
          </p>
          <p className="text-[11px] leading-snug text-[var(--muted)]">
            {ONSITE_X_LABEL} days use the Acolad onsite card. Virtual days stay
            on the existing virtual card. {ONSITE_T_LABEL} days use the Tony
            Robbins fields below.
          </p>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
            <dt className="text-[var(--muted)]">Weekday full day (8h)</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekdayFullDay)}
            </dd>
            <dt className="text-[var(--muted)]">Weekday OT / night</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekdayOtPerHour)}/h
            </dd>
            <dt className="text-[var(--muted)]">Weekend / holiday</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekendFullDay)}
            </dd>
            <dt className="text-[var(--muted)]">Weekend OT</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekendOtPerHour)}/h
            </dd>
            <dt className="text-[var(--muted)]">Weekday travel ≤8h</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekdayTravelUpTo8)}
            </dd>
            <dt className="text-[var(--muted)]">Weekday travel 8–12h</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekdayTravelOver8To12)}
            </dd>
            <dt className="text-[var(--muted)]">Weekday travel &gt;12h</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekdayTravelOver12)}
            </dd>
            <dt className="text-[var(--muted)]">Weekend travel</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(ACOLAD_ONSITE_RATES.weekendTravelUpTo8)}
            </dd>
            <dt className="text-[var(--muted)]">Virtual weekday ½ / full</dt>
            <dd className="text-right font-semibold tabular-nums">
              {formatMoney(VIRTUAL_RATES.weekdayHalfDay)} /{" "}
              {formatMoney(VIRTUAL_RATES.weekdayFullDay)}
            </dd>
          </dl>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Travel ($/day)</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={travelRate}
            onChange={(e) => setTravelRate(e.target.value)}
            onBlur={onBlurPersist}
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Under 10h ($/day)</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={under10Rate}
            onChange={(e) => setUnder10Rate(e.target.value)}
            onBlur={onBlurPersist}
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Over 10h ($/day)</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={dayRate}
            onChange={(e) => setDayRate(e.target.value)}
            onBlur={onBlurPersist}
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Over 14h ($/day)</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={over14Rate}
            onChange={(e) => setOver14Rate(e.target.value)}
            onBlur={onBlurPersist}
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Invoice no.</span>
          <input
            type="number"
            min={1}
            step="1"
            value={invoiceNo}
            onChange={(e) => setInvoiceNo(e.target.value)}
            onBlur={onBlurPersist}
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Client (tab label)</span>
          <input
            type="text"
            value={clientLabel}
            onChange={(e) => setClientLabel(e.target.value)}
            onBlur={onBlurPersist}
            placeholder="Tony Robbins"
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
      </div>

      <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/40 p-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Saved clients
        </p>
        <p className="text-[11px] leading-snug text-[var(--muted)]">
          Pick a client to fill the tab label and BILL TO. Save the current
          fields to keep Tony Robbins (and others) for next invoice.
        </p>
        <label className="block space-y-1 text-xs">
          <span className="text-[var(--muted)]">Choose client</span>
          <select
            value={activeClientId}
            onChange={(e) => selectClient(e.target.value)}
            className="tap min-h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          >
            <option value="">— Select or save a client —</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={saveCurrentClient}
            className="tap min-h-11 rounded-xl bg-[var(--day)] text-sm font-bold text-[#041018]"
          >
            Save this client
          </button>
          <button
            type="button"
            disabled={!activeClientId}
            onClick={deleteActiveClient}
            className="tap min-h-11 rounded-xl border border-[var(--line)] text-sm font-semibold text-[var(--muted)] disabled:opacity-40"
          >
            Remove
          </button>
        </div>
        {clientMsg ? (
          <p className="text-[11px] text-[var(--live)]" role="status">
            {clientMsg}
          </p>
        ) : null}
      </div>

      <label className="block space-y-1 text-xs">
        <span className="text-[var(--muted)]">Your name (top of invoice)</span>
        <input
          type="text"
          value={fromName}
          onChange={(e) => setFromName(e.target.value)}
          onBlur={onBlurPersist}
          placeholder="Michail Gurov"
          className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
        />
      </label>
      <label className="block space-y-1 text-xs">
        <span className="text-[var(--muted)]">Your address</span>
        <textarea
          value={fromAddress}
          onChange={(e) => setFromAddress(e.target.value)}
          onBlur={onBlurPersist}
          rows={2}
          placeholder="1114 E Lakota st, Nixa, MO 65714"
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2 text-sm"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Phone</span>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={onBlurPersist}
            placeholder="(417) 527-6165"
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Federal Tax ID</span>
          <input
            type="text"
            value={taxId}
            onChange={(e) => setTaxId(e.target.value)}
            onBlur={onBlurPersist}
            placeholder="84-4805066"
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
      </div>
      <p className="text-[11px] text-[var(--muted)]">
        Invoice date on sheet: {doc.invoiceDate}
      </p>

      <label className="block space-y-1 text-xs">
        <span className="text-[var(--muted)]">BILL TO (one line per row)</span>
        <textarea
          value={billTo}
          onChange={(e) => setBillTo(e.target.value)}
          onBlur={onBlurPersist}
          rows={3}
          placeholder={"Robbins Research International, Inc.\n9051 Mira Mesa Blvd, San Diego, CA 92196"}
          className="tap w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 py-2 text-sm"
        />
      </label>

      <label className="block space-y-1 text-xs">
        <span className="text-[var(--muted)]">Account information</span>
        <input
          type="text"
          value={accountInfo}
          onChange={(e) => setAccountInfo(e.target.value)}
          onBlur={onBlurPersist}
          placeholder="BANK … : account, Your Name"
          className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
        />
      </label>

      <label className="block space-y-1 text-xs">
        <span className="text-[var(--muted)]">
          {webhookClient.label} Google Sheets webhook (Apps Script)
        </span>
        <input
          type="url"
          value={webhook}
          onChange={(e) => setWebhook(e.target.value)}
          onBlur={onBlurPersist}
          placeholder="https://script.google.com/macros/s/…/exec"
          aria-label={`${webhookClient.label} Google Sheets webhook`}
          className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
        />
        <span className="block text-[10px] leading-snug text-[var(--muted)]">
          This URL is only for {webhookClient.label}. One webhook is one
          workbook. Month tabs look like “January 2026 {webhookClient.label}”.
          Paste scripts/hawerz-invoice-sheets.gs into that workbook’s Apps
          Script, then Deploy → Manage deployments → ✎ → New version (needed
          so a later event is added to the month tab). Switch payer to edit
          the other client’s webhook.
        </span>
      </label>

      <SpreadsheetLinkField
        clientId={webhookClient.id}
        clientLabel={webhookClient.label}
        savedUrl={resolvedSheetUrl}
        compact
        showOpenLink={false}
        onSave={(url) => {
          const withExisting = clients.some((c) => c.id === webhookClient.id)
            ? clients
            : [...clients, webhookClient];
          const nextClients = withClientSheetsUrl(
            withClientSheetsWebhook(withExisting, webhookClient.id, webhook),
            webhookClient.id,
            url,
          );
          setClients(nextClients);
          onChangeSettings({ invoiceClients: nextClients });
        }}
      />

      {doc.lines.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--line)] px-3 py-4 text-sm text-[var(--muted)]">
          Log hours or mark fly-in / fly-out days, then this table fills like
          your sample (travel days, day rates, expenses).
        </p>
      ) : (
        <>
          {/* Phone: stacked rows so TOTAL isn’t clipped off-screen */}
          <ul className="space-y-2 sm:hidden">
            {doc.lines.map((line) => (
              <li
                key={line.id}
                className="rounded-xl border border-[var(--line)] bg-[var(--bg-0)]/60 px-3 py-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] text-[var(--muted)]">
                      {line.dateLabel}
                    </p>
                    <p className="text-xs leading-snug">{line.description}</p>
                    {line.kind === "work" ? (
                      <button
                        type="button"
                        className="mt-1 text-[10px] text-[var(--day)]"
                        onClick={() => {
                          const next = window.prompt(
                            `Rate for ${line.dateLabel} (blank = default day rate)`,
                            String(line.rate),
                          );
                          if (next === null) return;
                          const dayId = line.id.replace(/^work_/, "");
                          const n = next.trim() === "" ? null : Number(next);
                          onChangeDayRate(
                            dayId,
                            n !== null && Number.isFinite(n) ? n : null,
                          );
                        }}
                      >
                        edit rate
                      </button>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-start gap-1 text-right">
                    <div>
                    {line.kind !== "expense" ? (
                      <p className="text-[10px] text-[var(--muted)]">
                        {formatMoney(line.rate)}
                      </p>
                    ) : null}
                    <p className="rounded-md bg-[#c5d39a]/50 px-2 py-0.5 text-xs font-bold tabular-nums text-[#1a2208]">
                      {formatMoney(line.total)}
                    </p>
                    </div>
                    {line.id === PROJECT_MANAGEMENT_LINE_ID ? (
                      <button
                        type="button"
                        className="tap p-1"
                        aria-label={`Remove ${PROJECT_MANAGEMENT_LABEL}`}
                        onClick={onDeleteProjectManagement}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-[var(--line)] sm:block">
            <table className="w-full min-w-[28rem] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--bg-0)]/80">
                  <th className="px-2 py-2 font-semibold" />
                  <th className="px-2 py-2 font-semibold">DESCRIPTION OF WORK</th>
                  <th className="px-2 py-2 text-right font-semibold">RATE</th>
                  <th className="px-2 py-2 text-right font-semibold text-[#3d4f1c]">
                    TOTAL
                  </th>
                </tr>
              </thead>
              <tbody>
                {doc.lines.map((line) => (
                  <tr key={line.id} className="border-b border-[var(--line)]">
                    <td className="px-2 py-2 whitespace-nowrap text-[var(--muted)]">
                      {line.dateLabel}
                    </td>
                    <td className="px-2 py-2">
                      {line.description}
                      {line.kind === "work" ? (
                        <button
                          type="button"
                          className="ml-2 text-[10px] text-[var(--day)]"
                          onClick={() => {
                            const next = window.prompt(
                              `Rate for ${line.dateLabel} (blank = default day rate)`,
                              String(line.rate),
                            );
                            if (next === null) return;
                            const dayId = line.id.replace(/^work_/, "");
                            const n = next.trim() === "" ? null : Number(next);
                            onChangeDayRate(
                              dayId,
                              n !== null && Number.isFinite(n) ? n : null,
                            );
                          }}
                        >
                          edit rate
                        </button>
                      ) : null}
                      {line.id === PROJECT_MANAGEMENT_LINE_ID ? (
                        <button
                          type="button"
                          className="tap ml-2 p-1 align-middle"
                          aria-label={`Remove ${PROJECT_MANAGEMENT_LABEL}`}
                          onClick={onDeleteProjectManagement}
                        >
                          <Trash2 className="inline h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {line.kind === "expense" ? "" : formatMoney(line.rate)}
                    </td>
                    <td className="bg-[#c5d39a]/40 px-2 py-2 text-right font-semibold tabular-nums">
                      {formatMoney(line.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--muted)]">
          {doc.accountInfo
            ? `Account: ${doc.accountInfo}`
            : "Add account info above for the footer"}
        </p>
        <p className="rounded-lg bg-[#7f9e45] px-3 py-1.5 text-sm font-bold text-[#111]">
          TOTAL {formatMoney(doc.grandTotal)}
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          type="text"
          value={expLabel}
          onChange={(e) => setExpLabel(e.target.value)}
          placeholder="Expense label"
          className="tap min-h-10 min-w-[8rem] flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
        />
        <input
          type="number"
          min={0}
          step="0.01"
          value={expAmount}
          onChange={(e) => setExpAmount(e.target.value)}
          placeholder="0.00"
          className="tap min-h-10 w-24 rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
        />
        <button
          type="button"
          onClick={addExpense}
          className="tap inline-flex min-h-10 items-center gap-1 rounded-xl border border-[var(--line)] px-3 text-sm font-semibold"
        >
          <Plus className="h-4 w-4" />
          Add
        </button>
      </div>

      {doc.lines.some((line) => line.id === PROJECT_MANAGEMENT_LINE_ID) ||
      expenses.length > 0 ? (
        <ul className="space-y-1">
          {doc.lines.some((line) => line.id === PROJECT_MANAGEMENT_LINE_ID) ? (
            <li className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
              <span>
                {PROJECT_MANAGEMENT_LABEL} · {formatMoney(PROJECT_MANAGEMENT_AMOUNT)}
              </span>
              <button
                type="button"
                className="tap p-1"
                aria-label={`Remove ${PROJECT_MANAGEMENT_LABEL}`}
                onClick={onDeleteProjectManagement}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ) : null}
          {expenses.map((e) => (
            <li
              key={e.id}
              className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]"
            >
              <span>
                {e.label} · {formatMoney(e.amount)}
              </span>
              <button
                type="button"
                className="tap p-1"
                aria-label={`Remove ${e.label}`}
                onClick={() =>
                  onChangeExpenses(expenses.filter((x) => x.id !== e.id))
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {sheetMsg ? (
        <p className="text-xs text-[var(--muted)]">{sheetMsg}</p>
      ) : !webhook.trim() ? (
        <p className="text-xs text-[var(--muted)]">
          Paste {webhookClient.label}’s Apps Script webhook URL in the field
          above (or Settings → {webhookClient.label} webhook), then tap Add
          event to month tab.
        </p>
      ) : null}

      {resolvedSheetUrl ? (
        <OpenSpreadsheetLink
          href={resolvedSheetUrl}
          label={webhookClient.label}
        />
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={monthPayloads.length === 0 || sheetBusy}
          onClick={() => void pushToSheets()}
          className="tap inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0f9d58] px-3 text-sm font-bold text-white disabled:opacity-40"
        >
          <Sheet className="h-4 w-4" />
          {sheetBusy
            ? "Adding event…"
            : monthPayloads.length > 1
              ? "Add event to month tabs"
              : "Add event to month tab"}
        </button>
        <button
          type="button"
          disabled={doc.lines.length === 0}
          onClick={() => void copyText()}
          className="tap inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--day)] px-3 text-sm font-bold text-[#041018] disabled:opacity-40"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" /> Copied
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" /> Copy
            </>
          )}
        </button>
        <button
          type="button"
          disabled={doc.lines.length === 0}
          onClick={() => openInvoicePrintWindow(doc)}
          className="tap inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] px-3 text-sm font-semibold disabled:opacity-40"
        >
          <Printer className="h-4 w-4" />
          Print / PDF
          <span className="sr-only">
            On phone this downloads the invoice HTML so hawerz stays open
          </span>
        </button>
        <button
          type="button"
          disabled={doc.lines.length === 0}
          onClick={() => downloadInvoiceHtml(doc)}
          className="tap inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--line)] px-3 text-sm font-semibold disabled:opacity-40"
        >
          <Download className="h-4 w-4" />
          Download
        </button>
      </div>
    </section>
  );
}
