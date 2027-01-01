/** Build client invoices matching the hawerz day-rate table layout. */
import {
  acoladOnsiteDayPayParts,
  estimateAcoladOnsiteDayEarnings,
} from "./acoladOnsiteRates";
import {
  dayBillingSlices,
  dayBillsToPayer,
  dayForSlice,
  dayInvoicePayer,
  daySplit,
  dayWorkType,
  payerForChoice,
  ONSITE_T_DAY_LABEL,
  ONSITE_X_DAY_LABEL,
  VIRTUAL_DAY_LABEL,
  type DayBillingChoice,
  type DayPayer,
  type EventDay,
  type HourEvent,
} from "./hours";
import { estimateVirtualDayEarnings } from "./virtualRates";
import {
  DEFAULT_INVOICE_LOGO_STYLE,
  invoiceLogoAssets,
  normalizeInvoiceLogoStyle,
  type InvoiceLogoStyle,
} from "./invoiceLogo";
import { shouldAvoidWindowOpen } from "./platform";

export type { InvoiceLogoStyle };

export type InvoiceExpense = {
  id: string;
  label: string;
  amount: number;
};

/** Default invoice line added to every event until the user deletes it. */
export const PROJECT_MANAGEMENT_AMOUNT = 400;
export const PROJECT_MANAGEMENT_LABEL = "Project management";
export const PROJECT_MANAGEMENT_LINE_ID = "pm_project_management";

export function eventHasProjectManagement(event: HourEvent): boolean {
  return !(
    typeof event.projectManagementDeletedAt === "string" &&
    event.projectManagementDeletedAt
  );
}

export type InvoiceRates = {
  /**
   * Legacy flat worked-day rate — also the Over 10h tier when
   * under10Rate / over14Rate are omitted.
   */
  dayRate: number;
  /** Flat rate per travel day (Tony Robbins: $225). */
  travelRate: number;
  /** Under 10 hour days (Tony Robbins: $450). */
  under10Rate?: number;
  /** Over 10 hour days (Tony Robbins: $650) — defaults to dayRate. */
  over10Rate?: number;
  /** Over 14 hour days (Tony Robbins: $850). */
  over14Rate?: number;
  currency?: string;
};

/** Pick $/day from hours worked using the Tony Robbins tier schedule. */
export function workDayRateForHours(ms: number, rates: InvoiceRates): number {
  const hours = Math.max(0, ms) / 3_600_000;
  const under10 =
    typeof rates.under10Rate === "number" && Number.isFinite(rates.under10Rate)
      ? Math.max(0, rates.under10Rate)
      : Math.max(0, Number(rates.dayRate) || 0);
  const over10 =
    typeof rates.over10Rate === "number" && Number.isFinite(rates.over10Rate)
      ? Math.max(0, rates.over10Rate)
      : Math.max(0, Number(rates.dayRate) || 0);
  const over14 =
    typeof rates.over14Rate === "number" && Number.isFinite(rates.over14Rate)
      ? Math.max(0, rates.over14Rate)
      : over10;
  if (hours >= 14) return over14;
  if (hours >= 10) return over10;
  return under10;
}

export type InvoiceMeta = {
  accountInfo: string;
  payeeName?: string;
  eventName?: string;
  fromName?: string;
  fromAddress?: string;
  phone?: string;
  taxId?: string;
  billTo?: string;
  invoiceNo?: number;
  /** Invoice date as YYYY/MM/DD (sheet style). */
  invoiceDate?: string;
  clientLabel?: string;
  /** Letterhead mark: modern cream (default) or dark MG. */
  logoStyle?: InvoiceLogoStyle;
};

export type InvoiceLine = {
  id: string;
  /** e.g. "Nov 3" or "Nov 2&10" */
  dateLabel: string;
  /** e.g. "Travel days" or "11h45min" */
  description: string;
  /** Optional hours column (often blank in the sample). */
  hoursLabel: string;
  rate: number;
  total: number;
  kind: "travel" | "work" | "expense";
};

export type InvoiceDoc = {
  lines: InvoiceLine[];
  grandTotal: number;
  currency: string;
  accountInfo: string;
  payeeName: string;
  eventName: string;
  /** Stable hawerz event id — Sheets uses this to update the same event block. */
  eventId: string;
  fromName: string;
  fromAddress: string;
  phone: string;
  taxId: string;
  billTo: string;
  invoiceNo: number;
  /** Display date like 2026/11/10 */
  invoiceDate: string;
  /** Google Sheets tab title, e.g. "November 2026 Tony Robbins". */
  sheetTabName: string;
  /** Letterhead mark variant used on HTML + Sheets. */
  logoStyle: InvoiceLogoStyle;
};

/**
 * Payload posted to the user's Apps Script.
 * One client webhook is one workbook. Tabs are month + client, not per event.
 */
export type SheetsInvoicePayload = {
  tabName: string;
  /** Stable hawerz event.id so a re-export updates that event's block. */
  eventId: string;
  eventName: string;
  fromName: string;
  fromAddress: string[];
  phone: string;
  taxId: string;
  billTo: string[];
  invoiceNo: number;
  invoiceDate: string;
  projectTitle: string;
  accountInfo: string;
  currency: string;
  grandTotal: number;
  /** Image base64 (no data: prefix) for Michail Gurov letterhead mark (PNG or JPEG). */
  logoPngBase64?: string;
  lines: Array<{
    dateLabel: string;
    description: string;
    hoursLabel: string;
    rate: number | null;
    total: number;
    kind: InvoiceLine["kind"];
  }>;
};

/** Apps Script version that appends events onto a month+client tab. */
export const SHEETS_APPEND_SCRIPT_VERSION = 5;

/** Invoice-style duration: 11h45min / 12h / 14.2h when fractional. */
export function formatInvoiceDuration(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (m === 0) return `${h}h`;
  // Prefer compact sample style "11h45min"
  return `${h}h${String(m).padStart(2, "0")}min`;
}

export function formatMoney(amount: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

/** Compact $ for dashboards — drop .00 when whole dollars. */
export function formatMoneyShort(amount: number, currency = "USD"): string {
  const n = Math.max(0, Number(amount) || 0);
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(n);
  } catch {
    return whole ? `$${Math.round(n)}` : `$${n.toFixed(2)}`;
  }
}

/** Map saved Settings day-rate fields → invoice tier schedule. */
export function invoiceRatesFromSettings(settings: {
  invoiceDayRate?: number;
  invoiceTravelRate?: number;
  invoiceUnder10Rate?: number;
  invoiceOver14Rate?: number;
}): InvoiceRates {
  const dayRate = Math.max(0, Number(settings.invoiceDayRate) || 0);
  const travelRate = Math.max(0, Number(settings.invoiceTravelRate) || 0);
  const under10Rate = Math.max(0, Number(settings.invoiceUnder10Rate) || 0);
  const over14Rate = Math.max(0, Number(settings.invoiceOver14Rate) || 0);
  return {
    dayRate,
    travelRate,
    under10Rate,
    over10Rate: dayRate,
    over14Rate,
    currency: "USD",
  };
}

/**
 * Approx event earnings from each day's counting card
 * (same math as the invoice TOTAL, including expenses).
 * Hybrid events sum Acolad virtual, Acolad onsite, and Tony onsite.
 */
export function estimateEventEarnings(
  event: HourEvent,
  rates: InvoiceRates,
  opts: {
    now?: Date;
    timeZone?: string | null;
  } = {},
): { total: number; currency: string } {
  const doc = buildInvoiceDoc(
    event,
    rates,
    { accountInfo: "" },
    {
      now: opts.now,
      timeZone: opts.timeZone ?? event.workplaceTimeZone,
      expenses: event.invoiceExpenses ?? undefined,
    },
  );
  return { total: doc.grandTotal, currency: doc.currency };
}

/**
 * Tony Robbins approx: onsite days billed to Tony (including untagged),
 * plus event expenses. Acolad virtual and Acolad onsite days are excluded.
 */
export function estimateTonyOnsiteEventEarnings(
  event: HourEvent,
  rates: InvoiceRates,
  opts: {
    now?: Date;
    timeZone?: string | null;
  } = {},
): { total: number; currency: string } {
  const doc = buildInvoiceDoc(
    event,
    rates,
    { accountInfo: "" },
    {
      now: opts.now,
      timeZone: opts.timeZone ?? event.workplaceTimeZone,
      expenses: event.invoiceExpenses ?? undefined,
      payer: "tony",
    },
  );
  return { total: doc.grandTotal, currency: doc.currency };
}

/**
 * Acolad onsite approx: only onsite days billed to Acolad, using the
 * Acolad onsite rate card. Virtual days and Tony Robbins days are excluded.
 */
export function estimateAcoladOnsiteEventEarnings(
  event: HourEvent,
  opts: {
    now?: Date;
    timeZone?: string | null;
  } = {},
): { total: number; currency: string } {
  const tz = opts.timeZone ?? event.workplaceTimeZone;
  let total = 0;
  for (const day of event.days || []) {
    for (const slice of dayBillingSlices(day)) {
      if (slice.choice !== "onsite-x") continue;
      total += estimateAcoladOnsiteDayEarnings(dayForSlice(day, slice), {
        now: opts.now,
        timeZone: tz,
      });
    }
  }
  return { total: Math.round(total * 100) / 100, currency: "USD" };
}

/**
 * Which of the three counting systems a day uses.
 * Virtual → Acolad virtual. Onsite billed to Acolad → Acolad onsite.
 * Untagged / Tony onsite → Tony Robbins tiers.
 */
export type CountingSystem = "acolad-virtual" | "acolad-onsite" | "tony-onsite";

/** Visible day and approx names. Invoice clients and Sheet tabs stay Acolad / Tony Robbins. */
export const VIRTUAL_LABEL = VIRTUAL_DAY_LABEL;
export const ONSITE_X_LABEL = ONSITE_X_DAY_LABEL;
export const ONSITE_T_LABEL = ONSITE_T_DAY_LABEL;

export function countingSystemForDay(day: EventDay): CountingSystem {
  if (dayWorkType(day) === "virtual") return "acolad-virtual";
  if (dayInvoicePayer(day) === "acolad") return "acolad-onsite";
  return "tony-onsite";
}

export function countingSystemForChoice(
  choice: DayBillingChoice,
): CountingSystem {
  if (choice === "virtual") return "acolad-virtual";
  if (choice === "onsite-x") return "acolad-onsite";
  return "tony-onsite";
}

function sliceHasInvoiceWork(
  view: EventDay,
  choice: DayBillingChoice,
  rates: InvoiceRates,
  opts: { now?: Date; timeZone?: string | null },
): boolean {
  const now = opts.now ?? new Date();
  const card = countingSystemForChoice(choice);
  if (card === "acolad-virtual") {
    if (typeof view.invoiceRate === "number" && view.invoiceRate >= 0) {
      return Boolean(view.startedAt);
    }
    return estimateVirtualDayEarnings(view, { now, timeZone: opts.timeZone }) > 0;
  }
  if (card === "acolad-onsite") {
    return (
      estimateAcoladOnsiteDayEarnings(view, { now, timeZone: opts.timeZone }) > 0
    );
  }
  if (view.flyIn || view.flyOut) {
    if (Math.max(0, Number(rates.travelRate) || 0) > 0) return true;
    if (view.show) return tonyOnsiteWorkPay(view, rates, now, opts.timeZone) > 0;
    return false;
  }
  return tonyOnsiteWorkPay(view, rates, now, opts.timeZone) > 0;
}

/** Tony work / show $ for a day with clocked hours. Unclocked Show stays $0. */
function tonyOnsiteWorkPay(
  view: EventDay,
  rates: InvoiceRates,
  now: Date,
  timeZone?: string | null,
): number {
  const ms = dayWorkMs(view, now, timeZone);
  if (ms <= 0) return 0;
  if (typeof view.invoiceRate === "number" && view.invoiceRate >= 0) {
    return view.invoiceRate;
  }
  return workDayRateForHours(ms, rates);
}

/** True when this day would add a travel or work line for its payer. */
export function dayHasInvoiceWork(
  day: EventDay,
  rates: InvoiceRates,
  opts: { now?: Date; timeZone?: string | null } = {},
): boolean {
  return dayBillingSlices(day).some((slice) =>
    sliceHasInvoiceWork(dayForSlice(day, slice), slice.choice, rates, opts),
  );
}

/** Payers that have at least one billable selected day. */
export function billableInvoicePayers(
  event: HourEvent,
  rates: InvoiceRates,
  opts: { now?: Date; timeZone?: string | null } = {},
): DayPayer[] {
  const found = new Set<DayPayer>();
  for (const day of event.days || []) {
    for (const slice of dayBillingSlices(day)) {
      const view = dayForSlice(day, slice);
      if (!sliceHasInvoiceWork(view, slice.choice, rates, opts)) continue;
      found.add(payerForChoice(slice.choice));
    }
  }
  return (["acolad", "tony"] as const).filter((p) => found.has(p));
}

/**
 * Invoice that already receives event expenses: Tony Robbins when both
 * Acolad and Tony invoices exist, otherwise the only billable payer.
 */
export function invoicePayerForEventFees(
  event: HourEvent,
  rates: InvoiceRates,
  opts: { now?: Date; timeZone?: string | null } = {},
): DayPayer | undefined {
  const payers = billableInvoicePayers(event, rates, opts);
  if (payers.includes("tony")) return "tony";
  return payers[0];
}

/** True when this invoice document should include the default $400 line. */
export function invoiceIncludesProjectManagement(
  event: HourEvent,
  rates: InvoiceRates,
  opts: {
    now?: Date;
    timeZone?: string | null;
    payer?: DayPayer;
    monthKey?: string;
  } = {},
): boolean {
  if (!eventHasProjectManagement(event)) return false;
  const recipient = invoicePayerForEventFees(event, rates, opts);
  if (opts.payer && recipient && opts.payer !== recipient) return false;
  if (opts.monthKey) {
    const monthKeys = eventInvoiceMonthKeys(event, rates, {
      now: opts.now,
      timeZone: opts.timeZone,
      payer: opts.payer ?? recipient,
    });
    const feeMonth = invoiceExpenseMonthKey(event, monthKeys);
    if (feeMonth && opts.monthKey !== feeMonth) return false;
  }
  return true;
}

function estimateSliceEarnings(
  view: EventDay,
  choice: DayBillingChoice,
  rates: InvoiceRates,
  opts: { now?: Date; timeZone?: string | null },
): number {
  const now = opts.now ?? new Date();
  const card = countingSystemForChoice(choice);
  if (card === "acolad-virtual") {
    if (typeof view.invoiceRate === "number" && view.invoiceRate >= 0) {
      return view.startedAt ? view.invoiceRate : 0;
    }
    return estimateVirtualDayEarnings(view, { now, timeZone: opts.timeZone });
  }
  if (card === "acolad-onsite") {
    return estimateAcoladOnsiteDayEarnings(view, {
      now,
      timeZone: opts.timeZone,
    });
  }
  const travelRate = Math.max(0, Number(rates.travelRate) || 0);
  const flying = Boolean(view.flyIn || view.flyOut);
  if (flying && !view.show) return travelRate;
  const work = tonyOnsiteWorkPay(view, rates, now, opts.timeZone);
  return flying ? travelRate + work : work;
}

/**
 * Approx $ for one day. Each selected type is counted on its own clock.
 */
export function estimateDayEarnings(
  day: EventDay,
  rates: InvoiceRates,
  opts: {
    now?: Date;
    timeZone?: string | null;
  } = {},
): number {
  let total = 0;
  for (const slice of dayBillingSlices(day)) {
    total += estimateSliceEarnings(
      dayForSlice(day, slice),
      slice.choice,
      rates,
      opts,
    );
  }
  return total;
}

/** Approx $ and hours for one billing type on a day. */
export function estimateDayChoiceEarnings(
  day: EventDay,
  choice: DayBillingChoice,
  rates: InvoiceRates,
  opts: { now?: Date; timeZone?: string | null } = {},
): { total: number; hoursMs: number } {
  const slice = dayBillingSlices(day).find((row) => row.choice === choice);
  if (!slice) return { total: 0, hoursMs: 0 };
  const view = dayForSlice(day, slice);
  const now = opts.now ?? new Date();
  return {
    total: estimateSliceEarnings(view, choice, rates, opts),
    hoursMs: dayWorkMs(view, now, opts.timeZone),
  };
}

function monthDayLabel(isoDate: string | null | undefined, fallbackIso?: string | null): string {
  const raw = (isoDate || fallbackIso || "").slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return "—";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function dayWorkMs(day: EventDay, now: Date, timeZone?: string | null): number {
  if (!day.startedAt) return 0;
  return daySplit(day, now, timeZone).totalMs;
}

/**
 * Build invoice rows like the sample:
 * - Tony: one combined Travel days row for fly-in/out days
 * - Tony Show + flying: travel row plus a work line for that day
 * - Acolad onsite: per-day travel bands or work-card totals
 * - Acolad Show + flying: work line plus one travel line
 * - Virtual: Acolad virtual card
 * - one row per worked day
 * - expense rows
 */
export function buildInvoiceDoc(
  event: HourEvent,
  rates: InvoiceRates,
  meta: InvoiceMeta,
  opts: {
    now?: Date;
    timeZone?: string | null;
    expenses?: InvoiceExpense[];
    /** When set, keep only days that bill to this payer. */
    payer?: DayPayer;
    /**
     * When set (YYYY-MM), keep only days whose billed month matches.
     * Used for Sheets month tabs; the on-screen invoice leaves this unset.
     */
    monthKey?: string;
  } = {},
): InvoiceDoc {
  const now = opts.now ?? new Date();
  const tz = opts.timeZone ?? event.workplaceTimeZone;
  const currency = rates.currency || "USD";
  const travelRate = Math.max(0, Number(rates.travelRate) || 0);
  const lines: InvoiceLine[] = [];

  const billed = [...(event.days || [])]
    .filter((d) =>
      opts.monthKey ? invoiceDayMonthKey(d, event) === opts.monthKey : true,
    )
    .flatMap((day) =>
      dayBillingSlices(day)
        .filter((slice) =>
          opts.payer ? payerForChoice(slice.choice) === opts.payer : true,
        )
        .map((slice) => ({
          day,
          slice,
          view: dayForSlice(day, slice),
        })),
    )
    .sort((a, b) => {
      const ak = a.day.calendarDate || a.view.startedAt || "";
      const bk = b.day.calendarDate || b.view.startedAt || "";
      return ak.localeCompare(bk);
    });

  // Tony travel stays one combined flat-rate row. Acolad travel uses per-day bands.
  const travelDays = billed.filter(
    (row) =>
      countingSystemForChoice(row.slice.choice) === "tony-onsite" &&
      (row.view.flyIn || row.view.flyOut),
  );
  if (travelDays.length > 0 && travelRate > 0) {
    const labels = travelDays.map((row) =>
      monthDayLabel(row.day.calendarDate, row.view.startedAt),
    );
    lines.push({
      id: `travel_${travelDays.map((row) => row.day.id).join("_")}`,
      dateLabel: combineDateLabels(labels),
      description: "Travel days",
      hoursLabel: "",
      rate: travelRate,
      total: travelRate * travelDays.length,
      kind: "travel",
    });
  }

  for (const row of billed) {
    const day = row.view;
    const ms = dayWorkMs(day, now, tz);
    const card = countingSystemForChoice(row.slice.choice);
    const lineId = row.slice.primary
      ? row.day.id
      : `${row.day.id}_${row.slice.choice}`;
    if (card === "acolad-virtual") {
      const virtualPay =
        typeof day.invoiceRate === "number" && day.invoiceRate >= 0
          ? day.startedAt
            ? day.invoiceRate
            : 0
          : estimateVirtualDayEarnings(day, { now, timeZone: tz });
      if (virtualPay <= 0) continue;
      lines.push({
        id: `work_${lineId}`,
        dateLabel: monthDayLabel(row.day.calendarDate, day.startedAt),
        description:
          ms > 0
            ? `Virtual · ${formatInvoiceDuration(ms)}`
            : "Virtual",
        hoursLabel: "",
        rate: virtualPay,
        total: virtualPay,
        kind: "work",
      });
      continue;
    }
    if (card === "acolad-onsite") {
      const parts = acoladOnsiteDayPayParts(day, { now, timeZone: tz });
      if (parts.total <= 0) continue;
      const dateLabel = monthDayLabel(row.day.calendarDate, day.startedAt);
      const travelDescription =
        ms > 0 ? `Travel · ${formatInvoiceDuration(ms)}` : "Travel";
      if (parts.work > 0) {
        lines.push({
          id: `work_${lineId}`,
          dateLabel,
          description: ms > 0 ? formatInvoiceDuration(ms) : ONSITE_X_LABEL,
          hoursLabel: "",
          rate: parts.work,
          total: parts.work,
          kind: "work",
        });
      }
      if (parts.travel > 0) {
        lines.push({
          id: `travel_${lineId}`,
          dateLabel,
          description: travelDescription,
          hoursLabel: "",
          rate: parts.travel,
          total: parts.travel,
          kind: "travel",
        });
      }
      continue;
    }
    // Fly without Show stays on the combined Tony travel row.
    // Show + flying also adds the work / show amount for clocked hours.
    if ((day.flyIn || day.flyOut) && !day.show) continue;
    if (ms <= 0) continue;
    const rate =
      typeof day.invoiceRate === "number" && day.invoiceRate >= 0
        ? day.invoiceRate
        : workDayRateForHours(ms, rates);
    lines.push({
      id: `work_${lineId}`,
      dateLabel: monthDayLabel(row.day.calendarDate, day.startedAt),
      description: formatInvoiceDuration(ms),
      hoursLabel: "",
      rate,
      total: rate,
      kind: "work",
    });
  }

  for (const exp of opts.expenses || event.invoiceExpenses || []) {
    const amount = Math.max(0, Number(exp.amount) || 0);
    if (!exp.label?.trim() && amount <= 0) continue;
    lines.push({
      id: exp.id || `exp_${lines.length}`,
      dateLabel: "",
      description: exp.label.trim() || "Expense",
      hoursLabel: "",
      rate: amount,
      total: amount,
      kind: "expense",
    });
  }

  if (
    invoiceIncludesProjectManagement(event, rates, {
      now,
      timeZone: tz,
      payer: opts.payer,
      monthKey: opts.monthKey,
    })
  ) {
    lines.push({
      id: PROJECT_MANAGEMENT_LINE_ID,
      dateLabel: "",
      description: PROJECT_MANAGEMENT_LABEL,
      hoursLabel: "",
      rate: PROJECT_MANAGEMENT_AMOUNT,
      total: PROJECT_MANAGEMENT_AMOUNT,
      kind: "expense",
    });
  }

  const grandTotal = lines.reduce((n, l) => n + l.total, 0);
  const eventName = meta.eventName || event.name;
  const clientLabel =
    (meta.clientLabel || "").trim() || eventName || "Invoice";
  const invoiceNo =
    typeof meta.invoiceNo === "number" && meta.invoiceNo > 0
      ? Math.floor(meta.invoiceNo)
      : 1;
  return {
    lines,
    grandTotal,
    currency,
    accountInfo: meta.accountInfo.trim(),
    payeeName: (meta.payeeName || "").trim(),
    eventName,
    eventId: String(event.id || "").trim(),
    fromName: (meta.fromName || "").trim(),
    fromAddress: (meta.fromAddress || "").trim(),
    phone: (meta.phone || "").trim(),
    taxId: (meta.taxId || "").trim(),
    billTo: (meta.billTo || "").trim(),
    invoiceNo,
    invoiceDate:
      (meta.invoiceDate || "").trim() ||
      inferInvoiceDate(
        opts.monthKey ? eventForInvoiceMonth(event, opts.monthKey) : event,
        opts.now ?? now,
      ),
    sheetTabName: opts.monthKey
      ? monthKeyToTabName(opts.monthKey, clientLabel, event.name)
      : buildSheetTabName(event, clientLabel),
    logoStyle: normalizeInvoiceLogoStyle(
      meta.logoStyle ?? DEFAULT_INVOICE_LOGO_STYLE,
    ),
  };
}

/** Prefer event end / last worked day; fallback today. Format YYYY/MM/DD. */
export function inferInvoiceDate(event: HourEvent, now: Date = new Date()): string {
  const iso =
    (event.rangeEnd ||
      [...(event.days || [])]
        .map((d) => d.calendarDate || (d.endedAt || "").slice(0, 10) || "")
        .filter(Boolean)
        .sort()
        .at(-1) ||
      event.rangeStart ||
      ""
    ).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (m) return `${m[1]}/${m[2]}/${m[3]}`;
  const y = now.getFullYear();
  const mo = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}/${mo}/${d}`;
}

/** YYYY-MM for a billed day; falls back to the event start. */
export function invoiceDayMonthKey(day: EventDay, event: HourEvent): string {
  const extraStart = (day.extraClocks || [])
    .map((row) => row.startedAt || row.endedAt || "")
    .find(Boolean);
  const iso = (
    day.calendarDate ||
    (day.startedAt || "").slice(0, 10) ||
    (day.endedAt || "").slice(0, 10) ||
    (extraStart || "").slice(0, 10) ||
    event.rangeStart ||
    ""
  ).slice(0, 10);
  const m = /^(\d{4}-\d{2})/.exec(iso);
  return m ? m[1]! : "";
}

/** "January 2026 Acolad" from a YYYY-MM key + client label. */
export function monthKeyToTabName(
  monthKey: string,
  clientLabel: string,
  fallbackName = "Invoice",
): string {
  const label = clientLabel.trim() || fallbackName || "Invoice";
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return label.slice(0, 80);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, 1, 12, 0, 0, 0);
  const monthYear = d.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  return `${monthYear} ${label}`.slice(0, 90);
}

/** Copy of the event limited to days billed in one YYYY-MM month. */
export function eventForInvoiceMonth(
  event: HourEvent,
  monthKey: string,
): HourEvent {
  const days = (event.days || []).filter(
    (d) => invoiceDayMonthKey(d, event) === monthKey,
  );
  const dates = days
    .map(
      (d) =>
        d.calendarDate ||
        (d.startedAt || "").slice(0, 10) ||
        (d.endedAt || "").slice(0, 10) ||
        "",
    )
    .filter(Boolean)
    .sort();
  return {
    ...event,
    days,
    rangeStart: dates[0] || event.rangeStart,
    rangeEnd: dates.at(-1) || event.rangeEnd,
  };
}

/** Months that have at least one billable day for this payer. */
export function eventInvoiceMonthKeys(
  event: HourEvent,
  rates: InvoiceRates,
  opts: { now?: Date; timeZone?: string | null; payer?: DayPayer } = {},
): string[] {
  const found = new Set<string>();
  for (const day of event.days || []) {
    if (opts.payer && !dayBillsToPayer(day, opts.payer)) continue;
    const slices = dayBillingSlices(day).filter((slice) =>
      opts.payer ? payerForChoice(slice.choice) === opts.payer : true,
    );
    const hasWork = slices.some((slice) =>
      sliceHasInvoiceWork(dayForSlice(day, slice), slice.choice, rates, opts),
    );
    if (!hasWork) continue;
    const key = invoiceDayMonthKey(day, event);
    if (key) found.add(key);
  }
  return [...found].sort();
}

/**
 * Expenses have no date. Put them on the event start month when that month
 * is being exported; otherwise the earliest billed month.
 */
export function invoiceExpenseMonthKey(
  event: HourEvent,
  monthKeys: string[],
): string | null {
  if (monthKeys.length === 0) return null;
  const start = (event.rangeStart || "").slice(0, 7);
  if (start && monthKeys.includes(start)) return start;
  return monthKeys[0] ?? null;
}

/** "November 2026 Tony Robbins" from event dates + client label. */
export function buildSheetTabName(
  event: HourEvent,
  clientLabel: string,
): string {
  const label = clientLabel.trim() || event.name || "Invoice";
  const iso =
    (event.rangeStart ||
      event.days.find((d) => d.calendarDate)?.calendarDate ||
      event.days.find((d) => d.startedAt)?.startedAt ||
      ""
    ).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return label.slice(0, 80);
  return monthKeyToTabName(`${m[1]}-${m[2]}`, label, event.name);
}

export function buildSheetsInvoicePayload(doc: InvoiceDoc): SheetsInvoicePayload {
  const splitLines = (s: string) =>
    s
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  const logo = invoiceLogoAssets(doc.logoStyle);
  return {
    tabName: doc.sheetTabName,
    eventId: doc.eventId,
    eventName: doc.eventName,
    fromName: doc.fromName,
    fromAddress: splitLines(doc.fromAddress),
    phone: doc.phone,
    taxId: doc.taxId,
    billTo: splitLines(doc.billTo),
    invoiceNo: doc.invoiceNo,
    invoiceDate: doc.invoiceDate,
    projectTitle: "PROJECT DETAILS",
    accountInfo: doc.accountInfo,
    currency: doc.currency,
    grandTotal: doc.grandTotal,
    logoPngBase64: logo.imageBase64,
    lines: doc.lines.map((l) => ({
      dateLabel: l.dateLabel,
      description: l.description,
      hoursLabel: l.hoursLabel,
      rate: l.kind === "expense" ? null : l.rate,
      total: l.total,
      kind: l.kind,
    })),
  };
}

/**
 * One Sheets payload per billed month. February days never go on the January tab.
 * The on-screen invoice stays a single event document.
 */
export function buildSheetsMonthPayloads(
  event: HourEvent,
  rates: InvoiceRates,
  meta: InvoiceMeta,
  opts: {
    now?: Date;
    timeZone?: string | null;
    expenses?: InvoiceExpense[];
    payer?: DayPayer;
  } = {},
): SheetsInvoicePayload[] {
  const monthKeys = eventInvoiceMonthKeys(event, rates, opts);
  const expenses = opts.expenses || event.invoiceExpenses || [];
  if (monthKeys.length === 0) {
    const doc = buildInvoiceDoc(event, rates, meta, opts);
    return doc.lines.length > 0 ? [buildSheetsInvoicePayload(doc)] : [];
  }
  const expenseMonth = invoiceExpenseMonthKey(event, monthKeys);
  const payloads: SheetsInvoicePayload[] = [];
  for (const monthKey of monthKeys) {
    const doc = buildInvoiceDoc(event, rates, meta, {
      ...opts,
      monthKey,
      expenses: monthKey === expenseMonth ? expenses : [],
    });
    if (doc.lines.length === 0) continue;
    payloads.push(buildSheetsInvoicePayload(doc));
  }
  return payloads;
}

function combineDateLabels(labels: string[]): string {
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0]!;
  // ["Nov 2", "Nov 10"] → "Nov 2&10"
  const parts = labels.map((l) => {
    const m = /^([A-Za-z]+)\s+(\d+)/.exec(l.trim());
    return m ? { mon: m[1]!, day: m[2]! } : null;
  });
  if (parts.every((p) => p && p.mon === parts[0]!.mon)) {
    return `${parts[0]!.mon} ${parts.map((p) => p!.day).join("&")}`;
  }
  return labels.join(", ");
}

/** Plain text for copy/paste. */
export function formatInvoiceText(doc: InvoiceDoc): string {
  const rows = doc.lines.map((l) => {
    const rate =
      l.kind === "expense" ? "" : formatMoney(l.rate, doc.currency);
    return `${l.dateLabel}\t${l.description}\t${l.hoursLabel}\t${rate}\t${formatMoney(l.total, doc.currency)}`;
  });
  const from = [
    doc.fromName,
    ...doc.fromAddress.split(/\r?\n/).filter(Boolean),
    doc.phone,
    doc.taxId ? `Federal Tax ID - ${doc.taxId}` : "",
  ].filter(Boolean);
  const billTo = doc.billTo
    ? ["BILL TO", ...doc.billTo.split(/\r?\n/).filter(Boolean), ""]
    : [];
  return [
    ...from,
    "",
    doc.invoiceDate,
    `INVOICE NO. ${doc.invoiceNo}`,
    "",
    ...billTo,
    "PROJECT DETAILS",
    "Date\tDESCRIPTION OF WORK\tHours\tRATE\tTOTAL",
    ...rows,
    "",
    `TOTAL\t${formatMoney(doc.grandTotal, doc.currency)}`,
    doc.accountInfo ? `Account information: ${doc.accountInfo}` : "",
    "",
    "THANK YOU",
  ]
    .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
    .join("\n");
}

/** Printable HTML matching the Google Sheets invoice layout. */
export function formatInvoiceHtml(doc: InvoiceDoc): string {
  const money = (n: number) => formatMoney(n, doc.currency);
  const bodyRows = doc.lines
    .map(
      (l) => `
      <tr>
        <td>${escapeHtml(l.dateLabel)}</td>
        <td class="desc">${escapeHtml(l.description)}</td>
        <td class="num">${escapeHtml(l.hoursLabel)}</td>
        <td class="num">${l.kind === "expense" ? "" : money(l.rate)}</td>
        <td class="num total-col">${money(l.total)}</td>
      </tr>`,
    )
    .join("");
  const linesHtml = (s: string) =>
    s
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => escapeHtml(l))
      .join("<br/>");
  const fromHtml = [
    doc.fromName ? escapeHtml(doc.fromName) : "",
    linesHtml(doc.fromAddress),
    doc.phone ? escapeHtml(doc.phone) : "",
    doc.taxId ? `Federal Tax ID - ${escapeHtml(doc.taxId)}` : "",
  ]
    .filter(Boolean)
    .join("<br/>");
  const billToHtml = linesHtml(doc.billTo);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice — ${escapeHtml(doc.sheetTabName || doc.eventName || "hawerz")}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; margin: 36px; color: #1a1a1a; background: #fff; }
    .page { max-width: 720px; }
    .brand { display: flex; align-items: flex-start; gap: 14px; margin-bottom: 18px; }
    .brand img { width: 72px; height: 72px; border-radius: 12px; display: block; }
    .brand .wordmark { padding-top: 6px; }
    .brand .wordmark .name { font-size: 18px; font-weight: 700; letter-spacing: 0.04em; }
    .brand .wordmark .tag { margin-top: 2px; font-size: 11px; color: #666; letter-spacing: 0.12em; text-transform: uppercase; }
    .top { display: grid; grid-template-columns: 1.2fr 0.9fr; gap: 24px; margin-bottom: 8px; }
    .from { font-size: 13px; line-height: 1.5; }
    .meta-box { text-align: center; padding-top: 4px; }
    .meta-box .date { font-size: 14px; padding: 8px 0; border-top: 1px solid #bbb; border-bottom: 1px solid #bbb; margin-bottom: 10px; }
    .meta-box .invoice-no { font-size: 15px; font-weight: 700; letter-spacing: 0.02em; padding-bottom: 8px; border-bottom: 1px solid #bbb; }
    .bill-to { margin: 22px 0 20px; font-size: 13px; line-height: 1.5; }
    .bill-to strong { display: block; letter-spacing: 0.08em; font-size: 12px; margin-bottom: 6px; }
    h2 { font-size: 13px; font-weight: 700; letter-spacing: 0.08em; margin: 0 0 10px; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #c9c9c9; padding: 8px 10px; font-size: 13px; vertical-align: middle; }
    th { font-weight: 600; text-align: center; background: #f7f7f7; }
    td.desc { text-align: left; }
    td.num, th.num { text-align: right; }
    .total-col { background: #d5dfb8; font-weight: 600; }
    .footer { margin-top: 16px; display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
    .account { font-size: 12px; max-width: 58%; line-height: 1.4; }
    .grand { display: flex; align-items: stretch; margin-left: auto; }
    .grand .label { background: #e6e2d8; border: 1px solid #c9c9c9; padding: 10px 26px; font-weight: 700; letter-spacing: 0.06em; }
    .grand .value { background: #8fad4f; color: #111; border: 1px solid #c9c9c9; border-left: none; padding: 10px 16px; font-weight: 700; min-width: 7rem; text-align: right; }
    .thanks { margin-top: 56px; text-align: center; font-size: 26px; font-weight: 800; letter-spacing: 0.08em; }
    @media print {
      body { margin: 12mm; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="brand">
      <img src="${invoiceLogoAssets(doc.logoStyle).dataUrl}" alt="Michail Gurov" width="72" height="72" />
      <div class="wordmark">
        <div class="name">${escapeHtml(doc.fromName || "Michail Gurov")}</div>
        <div class="tag">Invoice</div>
      </div>
    </div>
    <div class="top">
      <div class="from">${fromHtml}</div>
      <div class="meta-box">
        <div class="date">${escapeHtml(doc.invoiceDate)}</div>
        <div class="invoice-no">INVOICE NO. ${doc.invoiceNo}</div>
      </div>
    </div>
    ${
      billToHtml
        ? `<div class="bill-to"><strong>BILL TO</strong>${billToHtml}</div>`
        : ""
    }
    <h2>PROJECT DETAILS</h2>
    <table>
      <thead>
        <tr>
          <th style="width:16%"></th>
          <th>DESCRIPTION OF WORK</th>
          <th class="num" style="width:12%">Hours</th>
          <th class="num" style="width:14%">RATE</th>
          <th class="num" style="width:16%">TOTAL</th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows}
      </tbody>
    </table>
    <div class="footer">
      <div class="account">${
        doc.accountInfo
          ? `Account information: ${escapeHtml(doc.accountInfo)}`
          : ""
      }</div>
      <div class="grand">
        <div class="label">TOTAL</div>
        <div class="value">${money(doc.grandTotal)}</div>
      </div>
    </div>
    <div class="thanks">THANK YOU</div>
  </div>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function openInvoicePrintWindow(doc: InvoiceDoc): boolean {
  // Mobile / PWA: blank window.open replaces the app → white screen.
  // Download HTML instead; user can open & print from Files / browser.
  if (shouldAvoidWindowOpen()) {
    return downloadInvoiceHtml(doc);
  }
  const html = formatInvoiceHtml(doc);
  const w = window.open("", "_blank", "noopener,noreferrer");
  if (!w) return downloadInvoiceHtml(doc);
  w.document.open();
  w.document.write(html);
  w.document.close();
  // Give layout a beat, then print.
  window.setTimeout(() => {
    try {
      w.focus();
      w.print();
    } catch {
      /* ignore */
    }
  }, 250);
  return true;
}

export function downloadInvoiceHtml(doc: InvoiceDoc): boolean {
  const html = formatInvoiceHtml(doc);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = (doc.eventName || "invoice")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .slice(0, 40);
  a.download = `hawerz-invoice-${slug}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}
