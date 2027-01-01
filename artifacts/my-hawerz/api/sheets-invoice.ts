/**
 * Proxy invoice payloads to the viewer's own Google Apps Script web app.
 * Auth = Cursor identity only. Webhook URL comes from the client (their sheet)
 * and is host-allowlisted to Google Script endpoints to block SSRF.
 */

import { createHash } from "node:crypto";

export const runtime = "nodejs";

/** Shown when a still-open hawerz tab posts a payload the new API cannot place. */
export const SHEETS_REOPEN_MESSAGE =
  "Close and reopen hawerz, then tap Add event to month tab again.";

const ALLOWED_HOSTS = new Set([
  "script.google.com",
  "script.googleusercontent.com",
]);

type Viewer = { sub: string };

function env(name: string): string {
  try {
    const g = globalThis as {
      process?: { env?: Record<string, string | undefined> };
    };
    return String(g.process?.env?.[name] || "").trim();
  } catch {
    return "";
  }
}

function cors(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status, headers: cors() });
}

async function requireViewer(
  request: Request,
): Promise<Viewer | Response> {
  try {
    const mod = await import("../cursor/identity.js");
    const result = await mod.requireIdentity(request);
    if (result instanceof Response) {
      return json(401, {
        ok: false,
        error: "identity_required",
        hint: "publish_private_or_team",
      });
    }
    if (!result?.sub || typeof result.sub !== "string") {
      return json(401, { ok: false, error: "identity_required" });
    }
    if (result.stage === "preview") {
      return json(403, { ok: false, error: "preview_blocked" });
    }
    return { sub: result.sub };
  } catch {
    return json(503, {
      ok: false,
      error: "identity_unavailable",
      hint: "publish_private_or_team",
    });
  }
}

/** Only Google Apps Script deploy URLs — no arbitrary SSRF targets. */
export function isAllowedSheetsWebhook(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (!ALLOWED_HOSTS.has(host) && !host.endsWith(".googleusercontent.com")) {
      return false;
    }
    // script.google.com/macros/s/.../exec or /dev
    if (host === "script.google.com") {
      return /^\/macros\/s\/[A-Za-z0-9_-]+\/(exec|dev)\/?$/.test(u.pathname);
    }
    return true;
  } catch {
    return false;
  }
}

const memHits = new Map<string, { n: number; t: number }>();

/** Simple per-viewer rate limit (Sheets export is heavy). */
export function rateLimitSheetsExport(
  id: string,
  limit = 10,
  windowMs = 60_000,
): boolean {
  const now = Date.now();
  const cur = memHits.get(id);
  if (!cur || now - cur.t >= windowMs) {
    memHits.set(id, { n: 1, t: now });
    return true;
  }
  if (cur.n >= limit) return false;
  cur.n += 1;
  return true;
}

/**
 * Decide the next hop method after an Apps Script (or other) redirect.
 * Apps Script accepts POST on /exec, then 302s to googleusercontent; that
 * echo URL must be fetched with GET (re-POST → 405 Method Not Allowed).
 * 307/308 keep the original method + body per HTTP.
 */
export function sheetsRedirectMethod(
  status: number,
  currentMethod: "GET" | "POST",
): "GET" | "POST" {
  if (status === 301 || status === 302 || status === 303) return "GET";
  if (status === 307 || status === 308) return currentMethod;
  return currentMethod;
}

/**
 * POST invoice JSON to an allowlisted Apps Script URL.
 * Never follows redirects blindly — each hop must pass isAllowedSheetsWebhook.
 * After 302/303, follows with GET (Apps Script ContentService pattern).
 */
export async function postSheetsWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
  opts: { maxRedirects?: number; timeoutMs?: number } = {},
): Promise<Response> {
  const maxRedirects = opts.maxRedirects ?? 5;
  const timeoutMs = opts.timeoutMs ?? 25_000;
  let current = webhookUrl.trim();
  const postBody = JSON.stringify(payload);
  let method: "GET" | "POST" = "POST";

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isAllowedSheetsWebhook(current)) {
      throw new Error("webhook_redirect_blocked");
    }
    const res = await fetch(current, {
      method,
      // Manual so we re-check Location before any follow (SSRF).
      redirect: "manual",
      headers:
        method === "POST"
          ? {
              "Content-Type": "application/json",
              Accept: "application/json, text/plain, */*",
            }
          : {
              Accept: "application/json, text/plain, */*",
            },
      body: method === "POST" ? postBody : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("webhook_redirect_missing");
      let next: string;
      try {
        next = new URL(loc, current).toString();
      } catch {
        throw new Error("webhook_redirect_invalid");
      }
      if (!isAllowedSheetsWebhook(next)) {
        throw new Error("webhook_redirect_blocked");
      }
      // Drain/cancel body so the socket can close cleanly.
      try {
        await res.arrayBuffer();
      } catch {
        /* ignore */
      }
      method = sheetsRedirectMethod(res.status, method);
      current = next;
      continue;
    }

    return res;
  }
  throw new Error("webhook_redirect_limit");
}

type CleanInvoiceLine = {
  dateLabel: string;
  description: string;
  hoursLabel: string;
  rate: number | null;
  total: number;
  kind: string;
};

function providedEventId(body: Record<string, unknown>): string {
  return typeof body.eventId === "string" ? body.eventId.trim().slice(0, 80) : "";
}

function invoiceDateOf(body: Record<string, unknown>): string {
  return String(body.invoiceDate || "").slice(0, 20);
}

function cleanInvoiceLines(rawLines: unknown): CleanInvoiceLine[] | null {
  const lines = Array.isArray(rawLines) ? rawLines : [];
  if (lines.length === 0 || lines.length > 200) return null;
  const cleanLines: CleanInvoiceLine[] = [];
  for (const row of lines) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    cleanLines.push({
      dateLabel: String(r.dateLabel || "").slice(0, 40),
      description: String(r.description || "").slice(0, 200),
      hoursLabel: String(r.hoursLabel || "").slice(0, 40),
      rate:
        typeof r.rate === "number" && Number.isFinite(r.rate) ? r.rate : null,
      total:
        typeof r.total === "number" && Number.isFinite(r.total)
          ? r.total
          : Number(r.total) || 0,
      kind: String(r.kind || "work").slice(0, 20),
    });
  }
  return cleanLines.length === 0 ? null : cleanLines;
}

/**
 * Legacy hawerz tabs (pre-#154) posted tabName + lines and no eventId.
 * A tab name is shared by every event in that month, so the fallback id is
 * derived from the billed lines and invoice date. Blank lines cannot identify
 * an event.
 */
export function fallbackLegacyEventId(opts: {
  tabName: string;
  invoiceDate: string;
  lines: CleanInvoiceLine[];
}): string | null {
  const identifiable = opts.lines.some(
    (line) => line.dateLabel.trim() || line.description.trim(),
  );
  if (!identifiable) return null;
  const material = [
    opts.tabName,
    opts.invoiceDate,
    ...opts.lines.map((line) =>
      [
        line.dateLabel,
        line.description,
        line.hoursLabel,
        line.rate == null ? "" : String(line.rate),
        String(line.total),
        line.kind,
      ].join("\t"),
    ),
  ].join("\n");
  const digest = createHash("sha256").update(material).digest("hex").slice(0, 32);
  return `legacy_${digest}`;
}

/** True when this looks like the pre-#154 client payload: tab + lines, no eventId. */
export function isLegacyInvoiceWithoutEventId(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const body = raw as Record<string, unknown>;
  if (providedEventId(body)) return false;
  const tabName =
    typeof body.tabName === "string" ? body.tabName.trim() : "";
  const lines = Array.isArray(body.lines) ? body.lines : [];
  return Boolean(tabName) && lines.length > 0;
}

export function invoiceSanitizeFailure(raw: unknown): {
  error: "invoice_invalid" | "invoice_stale_client";
  hint?: string;
  message?: string;
} {
  if (isLegacyInvoiceWithoutEventId(raw)) {
    return {
      error: "invoice_stale_client",
      hint: "reopen_hawerz",
      message: SHEETS_REOPEN_MESSAGE,
    };
  }
  return { error: "invoice_invalid" };
}

export function sanitizePayload(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  const tabName =
    typeof body.tabName === "string" ? body.tabName.trim().slice(0, 90) : "";
  if (!tabName) return null;
  const eventName =
    typeof body.eventName === "string"
      ? body.eventName.trim().slice(0, 120)
      : "";
  const cleanLines = cleanInvoiceLines(body.lines);
  if (!cleanLines) return null;
  const invoiceDate = invoiceDateOf(body);
  const eventId =
    providedEventId(body) ||
    fallbackLegacyEventId({
      tabName,
      invoiceDate,
      lines: cleanLines,
    }) ||
    "";
  if (!eventId) return null;
  const billTo = Array.isArray(body.billTo)
    ? body.billTo
        .filter((l) => typeof l === "string")
        .map((l) => String(l).slice(0, 120))
        .slice(0, 8)
    : [];
  const fromAddress = Array.isArray(body.fromAddress)
    ? body.fromAddress
        .filter((l) => typeof l === "string")
        .map((l) => String(l).slice(0, 120))
        .slice(0, 6)
    : [];
  // Optional letterhead image (base64, no data: prefix). Cap ~150KB encoded.
  let logoPngBase64: string | undefined;
  if (typeof body.logoPngBase64 === "string") {
    const raw = body.logoPngBase64.replace(/\s+/g, "");
    if (
      raw.length > 0 &&
      raw.length <= 200_000 &&
      /^[A-Za-z0-9+/=]+$/.test(raw)
    ) {
      logoPngBase64 = raw;
    }
  }
  return {
    tabName,
    eventId,
    eventName: eventName || "Event",
    fromName: String(body.fromName || "").slice(0, 80),
    fromAddress,
    phone: String(body.phone || "").slice(0, 40),
    taxId: String(body.taxId || "").slice(0, 40),
    billTo,
    invoiceNo:
      typeof body.invoiceNo === "number" && body.invoiceNo > 0
        ? Math.floor(body.invoiceNo)
        : 1,
    invoiceDate: String(body.invoiceDate || "").slice(0, 20),
    projectTitle: String(body.projectTitle || "PROJECT DETAILS").slice(0, 40),
    accountInfo: String(body.accountInfo || "").slice(0, 240),
    currency: String(body.currency || "USD").slice(0, 8),
    grandTotal:
      typeof body.grandTotal === "number" && Number.isFinite(body.grandTotal)
        ? body.grandTotal
        : 0,
    ...(logoPngBase64 ? { logoPngBase64 } : {}),
    lines: cleanLines,
  };
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: cors() });
}

export async function POST(request: Request): Promise<Response> {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  // Touch env so deploy keeps DATABASE unused path honest for local.
  void env("DATABASE_URL");

  if (!rateLimitSheetsExport(`sheets:${viewer.sub}`, 10)) {
    return json(429, { ok: false, error: "rate_limited" });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = (await request.json()) as Record<string, unknown>;
  } catch {
    return json(400, { ok: false, error: "invalid_json" });
  }

  const webhook =
    typeof parsed.webhookUrl === "string" ? parsed.webhookUrl.trim() : "";
  if (!webhook || !isAllowedSheetsWebhook(webhook)) {
    return json(400, {
      ok: false,
      error: "webhook_invalid",
      hint: "deploy_apps_script_webapp",
    });
  }

  const payload = sanitizePayload(parsed.invoice);
  if (!payload) {
    return json(400, { ok: false, ...invoiceSanitizeFailure(parsed.invoice) });
  }

  try {
    const upstream = await postSheetsWebhook(webhook, payload);
    const text = await upstream.text();
    let body: Record<string, unknown> = {};
    try {
      body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      body = { raw: text.slice(0, 500) };
    }
    if (!upstream.ok) {
      return json(502, {
        ok: false,
        error: "sheets_upstream",
        status: upstream.status,
        hint:
          upstream.status === 401 || upstream.status === 403
            ? "redeploy_webapp_anyone"
            : upstream.status === 404
              ? "redeploy_webapp_copy_url"
              : upstream.status === 405
                ? "apps_script_redirect"
                : "check_apps_script_exec",
        detail: body,
      });
    }
    // ContentService always uses HTTP 200; script failures set ok:false in JSON.
    if (body.ok === false) {
      return json(502, {
        ok: false,
        error: "sheets_script_error",
        hint: "check_apps_script_executions",
        detail: body,
        message: typeof body.error === "string" ? body.error : undefined,
      });
    }
    const logoSent = typeof payload.logoPngBase64 === "string";
    return json(200, {
      ok: true,
      tabName: payload.tabName,
      spreadsheetUrl:
        typeof body.spreadsheetUrl === "string" ? body.spreadsheetUrl : null,
      sheetUrl: typeof body.sheetUrl === "string" ? body.sheetUrl : null,
      logoSent,
      logoInserted:
        typeof body.logoInserted === "boolean" ? body.logoInserted : null,
      scriptVersion:
        typeof body.scriptVersion === "number" ? body.scriptVersion : null,
      mode: typeof body.mode === "string" ? body.mode : null,
      supportsAppend: body.supportsAppend === true,
      eventId: typeof body.eventId === "string" ? body.eventId : null,
      eventName: typeof body.eventName === "string" ? body.eventName : null,
      tabGrandTotal:
        typeof body.tabGrandTotal === "number" ? body.tabGrandTotal : null,
      detail: body,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (
      msg === "webhook_redirect_blocked" ||
      msg === "webhook_redirect_missing" ||
      msg === "webhook_redirect_invalid" ||
      msg === "webhook_redirect_limit"
    ) {
      return json(400, {
        ok: false,
        error: msg,
        hint: "deploy_apps_script_webapp",
      });
    }
    return json(502, { ok: false, error: "sheets_unreachable" });
  }
}
