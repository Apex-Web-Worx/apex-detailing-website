import { Check, Copy, Download, Plus, Printer, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import {
  buildInvoiceDoc,
  downloadInvoiceHtml,
  formatInvoiceText,
  formatMoney,
  openInvoicePrintWindow,
  type InvoiceExpense,
} from "@/lib/invoice";
import type { HourEvent } from "@/lib/hours";
import type { AppSettings } from "@/lib/storage";

export function EventInvoice({
  event,
  now,
  timeZone,
  settings,
  onChangeSettings,
  onChangeExpenses,
  onChangeDayRate,
}: {
  event: HourEvent;
  now: Date;
  timeZone: string;
  settings: AppSettings;
  onChangeSettings: (patch: Partial<AppSettings>) => void;
  onChangeExpenses: (expenses: InvoiceExpense[]) => void;
  onChangeDayRate: (dayId: string, rate: number | null) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [dayRate, setDayRate] = useState(String(settings.invoiceDayRate || 650));
  const [travelRate, setTravelRate] = useState(
    String(settings.invoiceTravelRate || 225),
  );
  const [accountInfo, setAccountInfo] = useState(
    settings.invoiceAccountInfo || "",
  );
  const [expLabel, setExpLabel] = useState("Lyft/Uber expenses");
  const [expAmount, setExpAmount] = useState("");

  const expenses = event.invoiceExpenses || [];

  const doc = useMemo(
    () =>
      buildInvoiceDoc(
        event,
        {
          dayRate: Number(dayRate) || 0,
          travelRate: Number(travelRate) || 0,
        },
        {
          accountInfo,
          eventName: event.name,
        },
        { now, timeZone, expenses },
      ),
    [event, dayRate, travelRate, accountInfo, now, timeZone, expenses],
  );

  function persistRates() {
    onChangeSettings({
      invoiceDayRate: Math.max(0, Number(dayRate) || 0),
      invoiceTravelRate: Math.max(0, Number(travelRate) || 0),
      invoiceAccountInfo: accountInfo.trim(),
    });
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

  return (
    <section className="mb-4 space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--bg-0)]/50 p-3">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
          Client invoice
        </p>
        <p className="mt-0.5 text-sm font-semibold">
          Same layout as your sample — travel, day rates, expenses, TOTAL
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Day rate ($)</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={dayRate}
            onChange={(e) => setDayRate(e.target.value)}
            onBlur={persistRates}
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[var(--muted)]">Travel day rate ($)</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={travelRate}
            onChange={(e) => setTravelRate(e.target.value)}
            onBlur={persistRates}
            className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
          />
        </label>
      </div>

      <label className="block space-y-1 text-xs">
        <span className="text-[var(--muted)]">Account information</span>
        <input
          type="text"
          value={accountInfo}
          onChange={(e) => setAccountInfo(e.target.value)}
          onBlur={persistRates}
          placeholder="BANK … : account, Your Name"
          className="tap min-h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-0)] px-3 text-sm"
        />
      </label>

      {doc.lines.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--line)] px-3 py-4 text-sm text-[var(--muted)]">
          Log hours or mark fly-in / fly-out days, then this table fills like
          your sample (travel days, day rates, expenses).
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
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
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {formatMoney(line.rate)}
                  </td>
                  <td className="bg-[#c5d39a]/40 px-2 py-2 text-right font-semibold tabular-nums">
                    {formatMoney(line.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

      {expenses.length > 0 ? (
        <ul className="space-y-1">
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

      <div className="flex flex-wrap gap-2">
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
