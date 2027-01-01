import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { Download, Plus, Trash2 } from "lucide-react";
import { useAdmin } from "../context";
import { AdminCard, EmptyState, fieldClass, GhostButton, PrimaryButton } from "../components/ui";

type Client = {
  id: number;
  label: string;
  billTo: string;
  phone: string;
  email: string;
  notes: string;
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
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [webhook, setWebhook] = useState("");

  const load = useCallback(async () => {
    const [rows, cfg] = await Promise.all([
      adminJson<Client[]>("/api/admin/invoice-clients", token),
      adminJson<Settings>("/api/admin/invoice-settings", token),
    ]);
    setClients(rows);
    setSettings(cfg);
    setWebhook(cfg.sheetsWebhook || "");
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
        }),
      });
      setLabel("");
      setBillTo("");
      setPhone("");
      setEmail("");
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
    <div className="space-y-4">
      <div className="flex items-start gap-3">
        <img
          src={`${import.meta.env.BASE_URL}images/logo-nav.png`}
          alt="Apex Detailing"
          className="h-16 w-14 object-contain shrink-0"
        />
        <div>
          <h2 className="text-2xl font-bold">Invoices</h2>
          <p className="text-sm text-[#9CA3AF] mt-1">
            Create a client, add charge lines, then Create invoice. Each invoice is stored as an
            Excel file with the Apex, Cerakote, and Pro Team logos.
          </p>
        </div>
      </div>

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">New client</p>
        <form onSubmit={create} className="grid grid-cols-1 gap-3">
          <input
            className={`${fieldClass} min-h-12`}
            placeholder="Client name"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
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
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            <input
              className={`${fieldClass} min-h-12`}
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <PrimaryButton type="submit" disabled={busy || !label.trim()} className="w-full min-h-12">
            <Plus className="w-4 h-4" /> Save client
          </PrimaryButton>
        </form>
      </AdminCard>

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
          Google Sheets webhook (optional)
        </p>
        <ol className="text-xs text-[#9CA3AF] list-decimal pl-4 space-y-1">
          <li>Create one Google Sheet for all Apex invoices.</li>
          <li>Open Extensions → Apps Script.</li>
          <li>Delete the sample code, paste the latest Apex invoice script, Save. Redeploy if you already had an older copy.</li>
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
        />
        <GhostButton type="button" className="w-full min-h-12" onClick={() => void saveWebhook()} disabled={busy}>
          Save webhook
        </GhostButton>
        {settings ? (
          <p className="text-xs text-[#9CA3AF]">Next invoice no. {settings.nextNumber}</p>
        ) : null}
      </AdminCard>

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search invoice clients"
        className={fieldClass}
      />

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
          {error}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState title="No invoice clients" body="Save a client above to start billing." />
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {filtered.map((c) => (
            <Link key={c.id} href={`/admin/invoices/${c.id}`}>
              <AdminCard className="p-4">
                <p className="font-semibold text-white">{c.label}</p>
                <p className="text-sm text-[#9CA3AF] truncate">
                  {[c.phone, c.email].filter(Boolean).join(" · ") || "Open to add charges"}
                </p>
              </AdminCard>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function ClientInvoiceDetail({ token, clientId }: { token: string; clientId: number }) {
  const [client, setClient] = useState<Client | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editBillTo, setEditBillTo] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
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

  const load = useCallback(async () => {
    const data = await adminJson<{
      client: Client;
      lines: DraftLine[];
      invoices: InvoiceRow[];
    }>(`/api/admin/invoice-clients/${clientId}`, token);
    setClient(data.client);
    setEditLabel(data.client.label);
    setEditBillTo(data.client.billTo);
    setEditPhone(data.client.phone);
    setEditEmail(data.client.email);
    setLines(data.lines);
    setInvoices(data.invoices);
  }, [clientId, token]);

  useEffect(() => {
    void load().catch((e) => setError(e instanceof Error ? e.message : "Could not load client"));
  }, [load]);

  const draftTotal = lines.reduce((n, l) => n + l.rateCents, 0);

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
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener,noreferrer");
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

  if (!client) {
    return (
      <div className="space-y-3">
        <Link href="/admin/invoices" className="text-sm text-[#9CA3AF]">
          ← Invoices
        </Link>
        {error ? <p className="text-red-300 text-sm">{error}</p> : <p className="text-[#9CA3AF]">Loading…</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Link href="/admin/invoices" className="text-sm text-[#9CA3AF] hover:text-white">
        ← Invoices
      </Link>
      <div>
        <h2 className="text-2xl font-bold">{client.label}</h2>
        <p className="text-sm text-[#9CA3AF] whitespace-pre-wrap mt-1">{client.billTo}</p>
      </div>

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Edit client</p>
        <form onSubmit={saveClient} className="grid grid-cols-1 gap-3">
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
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
            />
            <input
              className={`${fieldClass} min-h-12`}
              placeholder="Email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
            />
          </div>
          <PrimaryButton type="submit" disabled={busy || !editLabel.trim()} className="w-full min-h-12">
            Save client
          </PrimaryButton>
        </form>
      </AdminCard>

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">Add charge line</p>
        <form onSubmit={addLine} className="grid grid-cols-1 gap-3">
          <input
            className={`${fieldClass} min-h-12`}
            placeholder='e.g. Range Rover - full detailing'
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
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
                  <p className="text-sm text-white">{line.description}</p>
                  {line.dateLabel ? (
                    <p className="text-xs text-[#9CA3AF]">{line.dateLabel}</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold">{money(line.rateCents)}</span>
                  <button
                    type="button"
                    className="w-10 h-10 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/5"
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
          className="w-full min-h-12"
          disabled={busy || lines.length === 0}
          onClick={() => void createInvoice()}
        >
          Create invoice
        </PrimaryButton>
      </AdminCard>

      {error && (
        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
          {error}
        </div>
      )}
      {note && (
        <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm">
          {note}
        </div>
      )}

      <AdminCard hover={false} className="p-4 space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
          Stored Excel invoices
        </p>
        {invoices.length === 0 ? (
          <p className="text-sm text-[#9CA3AF]">No invoices yet for this client.</p>
        ) : (
          invoices.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/5 pb-3"
            >
              <div>
                <p className="text-sm text-white">
                  Invoice #{inv.invoiceNo} · {inv.invoiceDate}
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  {money(inv.grandTotalCents)} · {inv.filename}
                </p>
                {inv.sheetUrl ? (
                  <a
                    href={inv.sheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-[#23B9FF]"
                  >
                    Open Google Sheet tab
                  </a>
                ) : (
                  <button
                    type="button"
                    className="text-xs text-[#23B9FF]"
                    onClick={() => void sendToSheet(inv)}
                  >
                    Send to Google Sheet
                  </button>
                )}
              </div>
              <div className="flex gap-2">
                <GhostButton type="button" className="min-h-11" onClick={() => void preview(inv)}>
                  Preview
                </GhostButton>
                <GhostButton type="button" className="min-h-11" onClick={() => void download(inv)}>
                  <Download className="w-4 h-4" /> Excel
                </GhostButton>
              </div>
            </div>
          ))
        )}
      </AdminCard>
    </div>
  );
}
