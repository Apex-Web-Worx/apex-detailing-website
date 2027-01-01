import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { Download, Plus, Trash2 } from "lucide-react";
import { useAdmin } from "../context";
import { AdminCard, EmptyState, fieldClass, GhostButton, PrimaryButton } from "../components/ui";
import {
  buildInvoicePdf,
  downloadBlob,
  prefersPhoneInvoiceActions,
  scopeInvoiceCss,
  shareInvoiceFile,
} from "../invoice-print";

type Client = {
  id: number;
  label: string;
  billTo: string;
  phone: string;
  email: string;
  notes: string;
  sheetsWebhook: string;
  nextNumber: number;
};

type DraftLine = {
  id: number;
  dateLabel: string;
  description: string;
  hoursLabel: string;
  rateCents: number;
};

type InvoiceRow = {
  id: number;
  invoiceNo: number;
  invoiceDate: string;
  sheetTabName: string;
  sheetUrl: string | null;
  grandTotalCents: number;
  filename: string;
  createdAt: string;
};

type Settings = {
  fromName: string;
  fromAddress: string;
  phone: string;
  taxId: string;
  accountInfo: string;
  sheetsWebhook: string;
  nextNumber: number;
};

function money(cents: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
}

async function adminJson<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "x-admin-token": token,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export default function InvoicesPage() {
  const { token, routeId, section } = useAdmin();
  const clientId = section === "invoices" && routeId ? Number(routeId) : null;
  if (clientId && Number.isFinite(clientId)) {
    return <ClientInvoiceDetail token={token} clientId={clientId} />;
  }
  return <InvoiceClientList token={token} />;
}

function InvoiceClientList({ token }: { token: string }) {
  const [clients, setClients] = useState<Client[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [label, setLabel] = useState("");
  const [billTo, setBillTo] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [clientWebhook, setClientWebhook] = useState("");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [webhook, setWebhook] = useState("");
  const [showNew, setShowNew] = useState(false);

  const load = useCallback(async () => {
    const [rows, cfg] = await Promise.all([
      adminJson<Client[]>("/api/admin/invoice-clients", token),
      adminJson<Settings>("/api/admin/invoice-settings", token),
    ]);
    setClients(rows);
    setSettings(cfg);
    setWebhook(cfg.sheetsWebhook || "");
    if (rows.length === 0) setShowNew(true);
  }, [token]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, [load]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return clients;
    return clients.filter(
      (c) =>
        c.label.toLowerCase().includes(s) ||
        c.phone.toLowerCase().includes(s) ||
        c.email.toLowerCase().includes(s),
    );
  }, [clients, q]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await adminJson("/api/admin/invoice-clients", token, {
        method: "POST",
        body: JSON.stringify({
          label: label.trim(),
          billTo: billTo.trim() || label.trim(),
          phone: phone.trim(),
          email: email.trim(),
          sheetsWebhook: clientWebhook.trim(),
        }),
      });
      setLabel("");
      setBillTo("");
      setPhone("");
      setEmail("");
      setClientWebhook("");
      setShowNew(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save client");
    } finally {
      setBusy(false);
    }
  };

  const saveWebhook = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminJson("/api/admin/invoice-settings", token, {
        method: "PATCH",
        body: JSON.stringify({ sheetsWebhook: webhook.trim() }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save webhook");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-2">
      <div className="flex items-start gap-3">
        <img
          src={`${import.meta.env.BASE_URL}images/logo-nav.png`}
          alt="Apex Detailing"
          className="h-12 w-10 sm:h-16 sm:w-14 object-contain shrink-0"
        />
        <div className="min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold">Invoices</h2>
          <p className="text-sm text-[#9CA3AF] mt-1">
            Open a client, add charges, then create the invoice.
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search clients"
          className={`${fieldClass} min-h-12`}
        />
        <PrimaryButton
          type="button"
          className="w-full sm:w-auto min-h-12 shrink-0"
          onClick={() => setShowNew((v) => !v)}
        >
          <Plus className="w-4 h-4" /> New client
        </PrimaryButton>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
          {error}
        </div>
      )}

      {showNew && (
        <AdminCard hover={false} className="p-4 space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">New client</p>
          <form onSubmit={create} className="grid grid-cols-1 gap-3">
            <input
              className={`${fieldClass} min-h-12`}
              placeholder="Client name"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              autoComplete="name"
              required
            />
            <textarea
              className={`${fieldClass} min-h-20`}
              placeholder="Bill to (name, address — one line each)"
              value={billTo}
              onChange={(e) => setBillTo(e.target.value)}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                className={`${fieldClass} min-h-12`}
                placeholder="Phone"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <input
                className={`${fieldClass} min-h-12`}
                placeholder="Email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <input
              className={`${fieldClass} min-h-12`}
              placeholder="Client Google Sheet webhook (optional)"
              inputMode="url"
              value={clientWebhook}
              onChange={(e) => setClientWebhook(e.target.value)}
            />
            <p className="text-xs text-[#9CA3AF]">
              Recurring clients can use their own Sheet webhook. Leave blank to use the shop webhook.
            </p>
            <PrimaryButton type="submit" disabled={busy || !label.trim()} className="w-full min-h-12">
              Save client
            </PrimaryButton>
          </form>
        </AdminCard>
      )}

      {filtered.length === 0 ? (
        <EmptyState title="No invoice clients" body="Tap New client to start billing." />
      ) : (
        <div className="grid grid-cols-1 gap-2">
          {filtered.map((c) => (
            <Link key={c.id} href={`/admin/invoices/${c.id}`} className="block">
              <AdminCard className="p-4 min-h-16">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-white break-words">{c.label}</p>
                    <p className="text-sm text-[#9CA3AF] truncate">
                      {[c.phone, c.email].filter(Boolean).join(" · ") || "Open to add charges"}
                    </p>
                    <p className="text-xs text-[#9CA3AF] mt-1">Next invoice #{c.nextNumber || 20}</p>
                    {c.sheetsWebhook ? (
                      <p className="text-xs text-[#23B9FF] mt-1">Own Google Sheet webhook</p>
                    ) : null}
                  </div>
                  <span className="text-[#9CA3AF] text-lg leading-none" aria-hidden="true">›</span>
                </div>
              </AdminCard>
            </Link>
          ))}
        </div>
      )}

      <details className="rounded-2xl border border-white/10 bg-[#111111] p-4">
        <summary className="min-h-12 flex items-center justify-between gap-3 cursor-pointer text-sm font-semibold text-white touch-manipulation">
          <span>Google Sheets setup</span>
          <span className="text-[#9CA3AF]" aria-hidden="true">›</span>
        </summary>
        <div className="mt-3 space-y-3">
          <ol className="text-xs text-[#9CA3AF] list-decimal pl-4 space-y-1">
            <li>Create one Google Sheet for all Apex invoices.</li>
            <li>Open Extensions → Apps Script.</li>
            <li>Delete the sample code, paste the latest Apex invoice script, Save. Then Deploy → Manage deployments → Edit → New version. The latest script adds Cerakote logos and deletes the Sheet tab when you delete an invoice in admin.</li>
            <li>For a recurring client with their own workbook, paste the same script in that Sheet and put that webhook on the client.</li>
            <li>Deploy → New deployment → Web app. Execute as Me. Who has access: Anyone.</li>
            <li>Copy the Web app URL and paste it below, then Save webhook.</li>
          </ol>
          <GhostButton
            type="button"
            className="w-full min-h-12"
            onClick={() => {
              void fetch("/api/admin/invoice-script", { headers: { "x-admin-token": token } })
                .then(async (res) => {
                  if (!res.ok) throw new Error("Could not download script");
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "apex-invoice-sheets.gs";
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  URL.revokeObjectURL(url);
                })
                .catch((err) => setError(err instanceof Error ? err.message : "Could not download script"));
            }}
          >
            Download script
          </GhostButton>
          <input
            className={`${fieldClass} min-h-12`}
            placeholder="https://script.google.com/macros/s/…/exec"
            value={webhook}
            onChange={(e) => setWebhook(e.target.value)}
            inputMode="url"
          />
          <GhostButton type="button" className="w-full min-h-12" onClick={() => void saveWebhook()} disabled={busy}>
            Save webhook
          </GhostButton>
          {settings ? (
            <p className="text-xs text-[#9CA3AF]">Each client keeps its own invoice number.</p>
          ) : null}
        </div>
      </details>
    </div>
  );
}

function ClientInvoiceDetail({ token, clientId }: { token: string; clientId: number }) {
  const [client, setClient] = useState<Client | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editBillTo, setEditBillTo] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editWebhook, setEditWebhook] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [desc, setDesc] = useState("");
  const [rate, setRate] = useState("");
  const now = new Date();
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const [dateLabel, setDateLabel] = useState(todayIso);
  const [invoiceDate, setInvoiceDate] = useState(todayIso);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState("Invoice preview");
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRow | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printBusy, setPrintBusy] = useState(false);
  const [pdfPreviewUrl, setPdfPreviewUrl] = useState<string | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [nextNumber, setNextNumber] = useState("20");

  const load = useCallback(async () => {
    const data = await adminJson<{
      client: Client;
      lines: DraftLine[];
      invoices: InvoiceRow[];
    }>(`/api/admin/invoice-clients/${clientId}`, token);
    setNextNumber(String(data.client.nextNumber || 20));
    setClient(data.client);
    setEditLabel(data.client.label);
    setEditBillTo(data.client.billTo);
    setEditPhone(data.client.phone);
    setEditEmail(data.client.email);
    setEditWebhook(data.client.sheetsWebhook || "");
    setLines(data.lines);
    setInvoices(data.invoices);
  }, [clientId, token]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load client"));
  }, [load]);

  const draftTotal = lines.reduce((n, l) => n + l.rateCents, 0);

  const saveNextNumber = async () => {
    const value = Math.floor(Number(nextNumber));
    if (!Number.isFinite(value) || value < 1) {
      setError("Invoice number must be 1 or higher.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await adminJson(`/api/admin/invoice-clients/${clientId}`, token, {
        method: "PATCH",
        body: JSON.stringify({ nextNumber: value }),
      });
      setNote(`Next invoice number saved as ${value}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save invoice number");
    } finally {
      setBusy(false);
    }
  };

  const saveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLabel.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await adminJson(`/api/admin/invoice-clients/${clientId}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          label: editLabel.trim(),
          billTo: editBillTo.trim(),
          phone: editPhone.trim(),
          email: editEmail.trim(),
          sheetsWebhook: editWebhook.trim(),
        }),
      });
      setNote("Client info saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save client");
    } finally {
      setBusy(false);
    }
  };

  const addLine = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adminJson(`/api/admin/invoice-clients/${clientId}/lines`, token, {
        method: "POST",
        body: JSON.stringify({
          description: desc.trim(),
          rate,
          dateLabel: dateLabel.trim(),
        }),
      });
      setDesc("");
      setRate("");
      setDateLabel(todayIso);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add line");
    } finally {
      setBusy(false);
    }
  };

  const removeLine = async (id: number) => {
    setBusy(true);
    try {
      await adminJson(`/api/admin/invoice-clients/${clientId}/lines/${id}`, token, {
        method: "DELETE",
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove line");
    } finally {
      setBusy(false);
    }
  };

  const createInvoice = async () => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const created = await adminJson<{
        invoiceNo: number;
        filename: string;
        sheetUrl: string | null;
        sheetError?: string | null;
      }>(`/api/admin/invoice-clients/${clientId}/invoices`, token, {
        method: "POST",
        body: JSON.stringify({ invoiceDate }),
      });
      if (created.sheetUrl) {
        setNote(`Invoice #${created.invoiceNo} saved and added to Google Sheet.`);
      } else if (created.sheetError) {
        setNote(`Invoice #${created.invoiceNo} saved as ${created.filename}.`);
        setError(`Google Sheet did not save: ${created.sheetError}`);
      } else {
        setNote(`Invoice #${created.invoiceNo} saved as ${created.filename}.`);
      }
      await load();
      const invoices = await adminJson<{ invoices: InvoiceRow[] }>(
        `/api/admin/invoice-clients/${clientId}`,
        token,
      );
      const latest = invoices.invoices[0];
      if (latest) await preview(latest);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invoice");
    } finally {
      setBusy(false);
    }
  };

  const sendToSheet = async (inv: InvoiceRow) => {
    setBusy(true);
    setError(null);
    try {
      const result = await adminJson<{ sheetUrl?: string | null }>(
        `/api/admin/invoices/${inv.id}/sheet`,
        token,
        { method: "POST" },
      );
      setNote(
        result.sheetUrl
          ? `Invoice #${inv.invoiceNo} added to Google Sheet.`
          : `Invoice #${inv.invoiceNo} sent to Google Sheet.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save invoice to Google Sheet");
    } finally {
      setBusy(false);
    }
  };

  const preview = async (inv: InvoiceRow) => {
    const res = await fetch(`/api/admin/invoices/${inv.id}/preview`, {
      headers: { "x-admin-token": token },
    });
    if (!res.ok) {
      setError("Could not open invoice preview");
      return;
    }
    const html = await res.text();
    setPreviewTitle(`Invoice #${inv.invoiceNo}`);
    setPreviewInvoice(inv);
    setPreviewHtml(html);
  };

  const closePdfPreview = () => {
    setPdfPreviewUrl(null);
    setPdfFile(null);
  };

  const closePreview = () => {
    document.body.classList.remove("printing-invoice");
    closePdfPreview();
    setPrintBusy(false);
    setPrintOpen(false);
    setPreviewHtml(null);
    setPreviewInvoice(null);
  };

  const printPreview = () => {
    if (!previewHtml) {
      setError("Could not print this invoice");
      return;
    }
    setPrintOpen(true);
  };

  const invoicePdfFile = async () => {
    if (!previewHtml || !previewInvoice) {
      throw new Error("Could not prepare this invoice");
    }
    const built = await buildInvoicePdf(previewHtml);
    const filename = previewInvoice.filename.replace(/\.xlsx$/i, ".pdf");
    const file = new File([built.blob], filename, { type: "application/pdf" });
    return { file, previewUrl: built.previewUrl };
  };

  const sharePdfFile = async (file: File) => {
    if (!previewInvoice || !client) return "unsupported" as const;
    const text = `Invoice #${previewInvoice.invoiceNo} for ${client.label} · ${money(previewInvoice.grandTotalCents)}`;
    return shareInvoiceFile(file, `Invoice #${previewInvoice.invoiceNo}`, text);
  };

  const showPdfPreview = (file: File, previewUrl: string) => {
    setPdfFile(file);
    setPdfPreviewUrl(previewUrl);
  };

  const printDesktop = () => {
    document.body.classList.add("printing-invoice");
    const cleanup = () => {
      document.body.classList.remove("printing-invoice");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    try {
      window.print();
    } catch {
      cleanup();
      setError("Print did not open. Use Share to send the invoice PDF.");
    }
  };

  const printNow = async () => {
    if (!previewHtml) {
      setError("Could not print this invoice");
      return;
    }
    if (!prefersPhoneInvoiceActions()) {
      printDesktop();
      return;
    }
    setPrintBusy(true);
    setError(null);
    try {
      const built = await invoicePdfFile();
      const shared = await sharePdfFile(built.file);
      if (shared === "shared" || shared === "aborted") return;
      showPdfPreview(built.file, built.previewUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not print this invoice");
    } finally {
      setPrintBusy(false);
    }
  };

  const sharePreview = async () => {
    if (!previewHtml || !previewInvoice || !client) return;
    setPrintBusy(true);
    setError(null);
    try {
      const built = await invoicePdfFile();
      const shared = await sharePdfFile(built.file);
      if (shared === "shared" || shared === "aborted") return;
      downloadBlob(built.file, built.file.name);
      setNote("Invoice PDF saved. You can send it to the client.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not share invoice");
    } finally {
      setPrintBusy(false);
    }
  };

  const emailPreview = () => {
    if (!previewInvoice || !client?.email) return;
    const subject = encodeURIComponent(`Invoice #${previewInvoice.invoiceNo} from Apex Detailing`);
    const body = encodeURIComponent(
      `Hi ${client.label},\n\nInvoice #${previewInvoice.invoiceNo} is ready. Total ${money(previewInvoice.grandTotalCents)}.\n\nThank you,\nApex Detailing`,
    );
    window.location.href = `mailto:${client.email}?subject=${subject}&body=${body}`;
  };

  const download = async (inv: InvoiceRow) => {
    const res = await fetch(`/api/admin/invoices/${inv.id}/xlsx`, {
      headers: { "x-admin-token": token },
    });
    if (!res.ok) {
      setError("Could not download Excel file");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = inv.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const deleteInvoice = async (inv: InvoiceRow) => {
    if (
      !confirm(
        `Are you sure you want to delete invoice #${inv.invoiceNo}? This also deletes the Google Sheet tab.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await adminJson<{ sheetDeleted?: boolean; sheetError?: string | null }>(
        `/api/admin/invoices/${inv.id}`,
        token,
        { method: "DELETE" },
      );
      setNote(
        result.sheetDeleted
          ? `Invoice #${inv.invoiceNo} deleted from admin and Google Sheet.`
          : `Invoice #${inv.invoiceNo} deleted.`,
      );
      if (result.sheetError) setError(result.sheetError);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete invoice");
    } finally {
      setBusy(false);
    }
  };

  if (!client) {
    return (
      <div className="space-y-3">
        <Link href="/admin/invoices" className="inline-flex min-h-11 items-center text-sm text-[#9CA3AF]">
          ← Invoices
        </Link>
        {error ? <p className="text-red-300 text-sm">{error}</p> : <p className="text-[#9CA3AF]">Loading…</p>}
      </div>
    );
  }

  return (
    <div className={`space-y-4 ${lines.length > 0 ? "pb-36 sm:pb-2" : "pb-2"}`}>
      <Link href="/admin/invoices" className="inline-flex min-h-11 items-center text-sm text-[#9CA3AF] hover:text-white">
        ← Invoices
      </Link>
      <div>
        <h2 className="text-xl sm:text-2xl font-bold break-words">{client.label}</h2>
        <p className="text-sm text-[#9CA3AF] whitespace-pre-wrap mt-1">{client.billTo}</p>
      </div>

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Next invoice number</p>
        <div className="flex flex-col min-[380px]:flex-row gap-2">
          <input
            className={`${fieldClass} min-h-12`}
            inputMode="numeric"
            value={nextNumber}
            onChange={(e) => setNextNumber(e.target.value.replace(/[^\d]/g, ""))}
            aria-label="Next invoice number"
          />
          <PrimaryButton
            type="button"
            className="w-full min-[380px]:w-auto min-h-12 shrink-0"
            disabled={busy || !nextNumber}
            onClick={() => void saveNextNumber()}
          >
            Save number
          </PrimaryButton>
        </div>
        <p className="text-xs text-[#9CA3AF]">This client’s next invoice uses this number, then counts up.</p>
      </AdminCard>

      <AdminCard hover={false} className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Draft lines</p>
          <p className="text-sm font-semibold text-white">{money(draftTotal)}</p>
        </div>
        {lines.length === 0 ? (
          <p className="text-sm text-[#9CA3AF]">No charges yet.</p>
        ) : (
          <div className="space-y-2">
            {lines.map((line) => (
              <div
                key={line.id}
                className="flex items-start justify-between gap-3 border-b border-white/5 pb-2"
              >
                <div className="min-w-0">
                  <p className="text-sm text-white break-words">{line.description}</p>
                  {line.dateLabel ? (
                    <p className="text-xs text-[#9CA3AF]">{line.dateLabel}</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold">{money(line.rateCents)}</span>
                  <button
                    type="button"
                    className="w-11 h-11 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/5 touch-manipulation"
                    onClick={() => void removeLine(line.id)}
                    aria-label="Remove line"
                  >
                    <Trash2 className="w-4 h-4 mx-auto" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        <label className="block">
          <span className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF] mb-1.5 block">
            Invoice date
          </span>
          <input
            type="date"
            className={`${fieldClass} min-h-12 [color-scheme:dark]`}
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
          />
        </label>
        <PrimaryButton
          type="button"
          className="hidden sm:inline-flex w-full min-h-12"
          disabled={busy || lines.length === 0}
          onClick={() => void createInvoice()}
        >
          Create invoice{nextNumber ? ` #${nextNumber}` : ""}
        </PrimaryButton>
        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm break-words">
            {error}
          </div>
        )}
        {note && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">
            {note}
          </div>
        )}
      </AdminCard>

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Add charge line</p>
        <form onSubmit={addLine} className="grid grid-cols-1 gap-3">
          <input
            className={`${fieldClass} min-h-12`}
            placeholder="e.g. Range Rover - full detailing"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-3">
            <input
              className={`${fieldClass} min-h-12`}
              placeholder="Price, e.g. 500"
              inputMode="decimal"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              required
            />
            <label className="block">
              <span className="sr-only">Work date</span>
              <input
                type="date"
                className={`${fieldClass} min-h-12 [color-scheme:dark]`}
                value={dateLabel}
                onChange={(e) => setDateLabel(e.target.value)}
              />
            </label>
          </div>
          <PrimaryButton type="submit" disabled={busy} className="w-full min-h-12">
            <Plus className="w-4 h-4" /> Add line
          </PrimaryButton>
        </form>
      </AdminCard>

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
          Stored Excel invoices
        </p>
        {invoices.length === 0 ? (
          <p className="text-sm text-[#9CA3AF]">No invoices yet for this client.</p>
        ) : (
          invoices.map((inv) => (
            <div key={inv.id} className="border-b border-white/5 pb-3 space-y-2">
              <div>
                <p className="text-sm text-white">
                  Invoice #{inv.invoiceNo} · {inv.invoiceDate}
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  {money(inv.grandTotalCents)}
                </p>
                <p className="hidden sm:block text-xs text-[#9CA3AF] break-all">{inv.filename}</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <GhostButton type="button" className="w-full min-h-12" onClick={() => void preview(inv)}>
                  Preview
                </GhostButton>
                <GhostButton type="button" className="w-full min-h-12" onClick={() => void download(inv)}>
                  <Download className="w-4 h-4" /> Excel
                </GhostButton>
                {inv.sheetUrl ? (
                  <a
                    href={inv.sheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="col-span-2 min-h-12 rounded-xl border border-white/10 inline-flex items-center justify-center text-sm text-[#23B9FF]"
                  >
                    Open Google Sheet tab
                  </a>
                ) : (
                  <GhostButton
                    type="button"
                    className="col-span-2 w-full min-h-12"
                    onClick={() => void sendToSheet(inv)}
                  >
                    Send to Google Sheet
                  </GhostButton>
                )}
                <button
                  type="button"
                  className="col-span-2 min-h-12 rounded-xl border border-red-500/30 bg-red-500/10 text-sm font-medium text-red-300 touch-manipulation disabled:opacity-40"
                  disabled={busy}
                  onClick={() => void deleteInvoice(inv)}
                >
                  Delete invoice
                </button>
              </div>
            </div>
          ))
        )}
      </AdminCard>

      <details className="rounded-2xl border border-white/10 bg-[#111111] p-4">
        <summary className="min-h-12 flex items-center justify-between gap-3 cursor-pointer text-sm font-semibold text-white touch-manipulation">
          <span>Edit client</span>
          <span className="text-[#9CA3AF]" aria-hidden="true">›</span>
        </summary>
        <form onSubmit={saveClient} className="mt-3 grid grid-cols-1 gap-3">
          <input
            className={`${fieldClass} min-h-12`}
            placeholder="Client name"
            value={editLabel}
            onChange={(e) => setEditLabel(e.target.value)}
            required
          />
          <textarea
            className={`${fieldClass} min-h-20`}
            placeholder="Bill to"
            value={editBillTo}
            onChange={(e) => setEditBillTo(e.target.value)}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              className={`${fieldClass} min-h-12`}
              placeholder="Phone"
              inputMode="tel"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
            />
            <input
              className={`${fieldClass} min-h-12`}
              placeholder="Email"
              inputMode="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />
          </div>
          <input
            className={`${fieldClass} min-h-12`}
            placeholder="Client Google Sheet webhook (optional)"
            inputMode="url"
            value={editWebhook}
            onChange={(e) => setEditWebhook(e.target.value)}
          />
          <p className="text-xs text-[#9CA3AF]">
            Recurring clients can keep their own Sheet. Leave blank to use the shop webhook.
          </p>
          <PrimaryButton type="submit" disabled={busy || !editLabel.trim()} className="w-full min-h-12">
            Save client
          </PrimaryButton>
        </form>
      </details>

      {lines.length > 0 ? (
        <div className="sm:hidden fixed inset-x-0 z-30 px-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))]">
          <PrimaryButton
            type="button"
            className="w-full min-h-12 shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
            disabled={busy}
            onClick={() => void createInvoice()}
          >
            Create invoice #{nextNumber || ""} · {money(draftTotal)}
          </PrimaryButton>
        </div>
      ) : null}

      {previewHtml && printOpen
        ? createPortal(
            <InvoicePrintScreen
              html={previewHtml}
              title={previewTitle}
              busy={printBusy}
              pdfPreviewUrl={pdfPreviewUrl}
              onClose={() => {
                closePdfPreview();
                setPrintOpen(false);
              }}
              onPrint={() => void printNow()}
              onShare={() => void sharePreview()}
              onSavePdf={() => {
                if (pdfFile) downloadBlob(pdfFile, pdfFile.name);
              }}
              onClosePdf={closePdfPreview}
            />,
            document.body,
          )
        : null}

      {previewHtml && !printOpen ? (
        <div className="fixed inset-0 z-50 bg-black flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
          <div className="border-b border-white/10 bg-[#0B0B0B] px-3 py-2 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-white truncate">{previewTitle}</p>
              <button
                type="button"
                className="min-h-11 px-4 rounded-xl border border-white/10 text-sm text-white touch-manipulation"
                onClick={closePreview}
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="min-h-12 rounded-xl bg-[#FF2AD4] text-sm font-semibold text-white touch-manipulation"
                onClick={printPreview}
              >
                Print
              </button>
              <button
                type="button"
                className="min-h-12 rounded-xl border border-white/10 text-sm font-semibold text-white touch-manipulation disabled:opacity-40"
                disabled={printBusy}
                onClick={() => void sharePreview()}
              >
                {printBusy ? "Preparing…" : "Share"}
              </button>
              {client.email ? (
                <button
                  type="button"
                  className="col-span-2 min-h-12 rounded-xl border border-white/10 text-sm font-semibold text-white touch-manipulation"
                  onClick={emailPreview}
                >
                  Email client
                </button>
              ) : null}
            </div>
          </div>
          <iframe
            title={previewTitle}
            srcDoc={previewHtml}
            className="flex-1 w-full bg-white"
          />
        </div>
      ) : null}
    </div>
  );
}

function InvoicePrintScreen({
  html,
  title,
  busy,
  pdfPreviewUrl,
  onClose,
  onPrint,
  onShare,
  onSavePdf,
  onClosePdf,
}: {
  html: string;
  title: string;
  busy: boolean;
  pdfPreviewUrl: string | null;
  onClose: () => void;
  onPrint: () => void;
  onShare: () => void;
  onSavePdf: () => void;
  onClosePdf: () => void;
}) {
  const parsed = useMemo(() => new DOMParser().parseFromString(html, "text/html"), [html]);
  const css = scopeInvoiceCss(parsed.querySelector("style")?.textContent || "");
  const body = parsed.body.innerHTML;
  const phone = prefersPhoneInvoiceActions();
  return (
    <div
      id="invoice-print-root"
      className="fixed inset-0 z-[90] bg-white text-[#1a1a1a] flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      <style>{css}</style>
      <div className="invoice-print-toolbar px-3 py-2 border-b border-black/10 bg-white space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold truncate">{title}</p>
          <button
            type="button"
            className="min-h-11 px-3 rounded-xl border border-black/10 text-sm font-semibold touch-manipulation"
            onClick={onClose}
          >
            Close
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className="min-h-12 rounded-xl bg-[#FF2AD4] text-sm font-semibold text-white touch-manipulation disabled:opacity-40"
            disabled={busy}
            onClick={onPrint}
          >
            {busy ? "Preparing…" : "Print now"}
          </button>
          <button
            type="button"
            className="min-h-12 rounded-xl border border-black/10 text-sm font-semibold touch-manipulation disabled:opacity-40"
            disabled={busy}
            onClick={onShare}
          >
            Share
          </button>
        </div>
      </div>
      {pdfPreviewUrl ? (
        <div className="invoice-print-sheet flex-1 min-h-0 overflow-auto bg-white px-3 py-3">
          <div className="invoice-print-toolbar mb-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#444]">Invoice PDF ready. Save it, then print or send from your phone.</p>
              <button
                type="button"
                className="min-h-11 px-3 rounded-xl border border-black/10 text-sm font-semibold touch-manipulation"
                onClick={onClosePdf}
              >
                Back
              </button>
            </div>
            <button
              type="button"
              className="w-full min-h-12 rounded-xl bg-[#111] text-sm font-semibold text-white touch-manipulation"
              onClick={onSavePdf}
            >
              Save PDF
            </button>
          </div>
          <img src={pdfPreviewUrl} alt={title} className="w-full h-auto bg-white shadow-sm" />
        </div>
      ) : (
        <div
          className="invoice-print-sheet flex-1 min-h-0 overflow-auto"
          dangerouslySetInnerHTML={{ __html: body }}
        />
      )}
      <p className="invoice-print-toolbar px-3 py-2 text-xs text-[#666] border-t border-black/10">
        {phone
          ? "On a phone, Print now opens the share sheet. Tap Print there, or send the PDF."
          : "Print now opens the print dialog. Share sends a PDF of this invoice."}
      </p>
    </div>
  );
}
