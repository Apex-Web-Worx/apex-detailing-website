import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash } from "node:crypto";
import path from "path";
import {
  isAllowedSheetsWebhook,
  postSheetsWebhook,
  invoiceSanitizeFailure,
  sanitizePayload,
} from "./api/sheets-invoice";
import { scrubSecrets } from "./server/seedState";
import { getIdentity } from "./cursor/identity";

const port = Number(process.env.PORT || 4177);
const basePath = process.env.BASE_PATH || "/";

type MemRow = {
  payload: Record<string, unknown>;
  version: number;
  updatedAt: string;
};

const memByRow = new Map<string, MemRow>();
const memOwners = new Map<string, string>();

function pepper(): string {
  return String(process.env.HAWERZ_SYNC_KEY || "hawerz-unpeppered").trim();
}

function vaultIdFor(sub: string): string {
  return createHash("sha256")
    .update(`hawerz-vault-v3:${pepper()}:${sub}`)
    .digest("hex")
    .slice(0, 40);
}

function emptyVaultPayload(): Record<string, unknown> {
  return scrubSecrets({
    settings: {
      workplace: {
        name: "Tony",
        address: "",
        lat: 37.0742,
        lng: -93.2941,
        radiusMeters: 120,
        timeZone: "",
      },
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 0,
      autoStopAtEndOfDay: false,
      legacyAutoStopCleared: true,
      legacyAutoStopClearedV3: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    },
    events: [],
    activeEventId: null,
    activeDayId: null,
    deletedEventIds: {},
  });
}

function ensureMem(rowId: string): MemRow {
  const existing = memByRow.get(rowId);
  if (existing) return existing;
  const row: MemRow = {
    payload: emptyVaultPayload(),
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  memByRow.set(rowId, row);
  return row;
}

async function readJson(
  req: import("http").IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<
    string,
    unknown
  >;
}

function sendJson(
  res: import("http").ServerResponse,
  status: number,
  body: unknown,
) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "private, no-store");
  res.end(JSON.stringify(body));
}

async function gateIdentity(
  req: import("http").IncomingMessage,
  res: import("http").ServerResponse,
): Promise<string | null> {
  if (
    req.headers["x-hawerz-sync-key"] ||
    req.headers["x-hawerz-vault-pass"]
  ) {
    sendJson(res, 400, { ok: false, error: "client_secrets_rejected" });
    return null;
  }
  const identity = await getIdentity(req);
  if (!identity.verified) {
    sendJson(res, 401, {
      ok: false,
      error: "identity_required",
      hint: "publish_private_or_team",
    });
    return null;
  }
  return identity.sub;
}

/** Local stand-in for Cursor Apps `api/*.ts` during vite dev / preview. */
function hawerzApiPlugin(): Plugin {
  const telegram = async (
    req: import("http").IncomingMessage,
    res: import("http").ServerResponse,
  ) => {
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.end();
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "method" });
      return;
    }
    const sub = await gateIdentity(req, res);
    if (!sub) return;
    const vault = vaultIdFor(sub);
    if (!memOwners.has(vault)) {
      sendJson(res, 403, {
        ok: false,
        error: "vault_unclaimed",
        hint: "sync_hours_first",
      });
      return;
    }

    let body: Record<string, unknown> = {};
    try {
      body = await readJson(req);
    } catch {
      sendJson(res, 400, { ok: false, error: "invalid_json" });
      return;
    }

    const botToken = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
    const text = String(body.text || "").trim();
    if (!botToken) {
      sendJson(res, 503, { ok: false, error: "bot_token_unset" });
      return;
    }
    if (!text) {
      sendJson(res, 400, { ok: false, error: "missing_fields" });
      return;
    }
    const row = ensureMem(vault);
    const settings =
      row.payload.settings && typeof row.payload.settings === "object"
        ? (row.payload.settings as Record<string, unknown>)
        : {};
    // Ignore body.chatId — only vault Settings may choose the target.
    void body.chatId;
    const savedChatId = String(settings.telegramChatId || "").trim();
    if (!savedChatId || savedChatId.length > 64) {
      sendJson(res, 400, {
        ok: false,
        error: "chat_id_unset",
        hint: "set_telegram_chat_id_in_settings",
      });
      return;
    }

    const payload: Record<string, unknown> = { chat_id: savedChatId, text };
    const keepUrl = String(body.keepUrl || "").trim();
    const stopUrl = String(body.stopUrl || "").trim();
    if (keepUrl && stopUrl) {
      payload.reply_markup = {
        inline_keyboard: [
          [
            { text: "✅ Yes — keep going", url: keepUrl },
            { text: "🛑 No — clock out", url: stopUrl },
          ],
        ],
      };
    }

    try {
      const tg = await fetch(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      sendJson(res, tg.ok ? 200 : 502, {
        ok: tg.ok,
        error: tg.ok ? undefined : "telegram_failed",
      });
    } catch {
      sendJson(res, 502, { ok: false, error: "telegram_unreachable" });
    }
  };

  const stateApi = async (
    req: import("http").IncomingMessage,
    res: import("http").ServerResponse,
  ) => {
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
      res.end();
      return;
    }
    const sub = await gateIdentity(req, res);
    if (!sub) return;
    const rowId = vaultIdFor(sub);
    if (!memOwners.has(rowId)) memOwners.set(rowId, sub);
    if (memOwners.get(rowId) !== sub) {
      sendJson(res, 403, { ok: false, error: "wrong_owner" });
      return;
    }

    if (req.method === "GET") {
      const row = ensureMem(rowId);
      sendJson(res, 200, {
        ok: true,
        version: row.version,
        updatedAt: row.updatedAt,
        state: row.payload,
      });
      return;
    }

    if (req.method === "PUT") {
      let body: Record<string, unknown> = {};
      try {
        body = await readJson(req);
      } catch {
        sendJson(res, 400, { ok: false, error: "invalid_json" });
        return;
      }
      if (!body.state || typeof body.state !== "object") {
        sendJson(res, 400, { ok: false, error: "missing_state" });
        return;
      }
      const current = ensureMem(rowId);
      const clientVersion =
        typeof body.version === "number" ? body.version : 0;
      const nextVersion = Math.max(current.version, clientVersion) + 1;
      const next: MemRow = {
        payload: scrubSecrets(body.state as Record<string, unknown>),
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      };
      memByRow.set(rowId, next);
      sendJson(res, 200, {
        ok: true,
        version: nextVersion,
        updatedAt: next.updatedAt,
      });
      return;
    }
    sendJson(res, 405, { ok: false, error: "method" });
  };

  const sheetsInvoice = async (
    req: import("http").IncomingMessage,
    res: import("http").ServerResponse,
  ) => {
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.end();
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "method" });
      return;
    }
    const sub = await gateIdentity(req, res);
    if (!sub) return;

    let body: Record<string, unknown> = {};
    try {
      body = await readJson(req);
    } catch {
      sendJson(res, 400, { ok: false, error: "invalid_json" });
      return;
    }

    const webhook = String(body.webhookUrl || "").trim();
    if (!webhook || !isAllowedSheetsWebhook(webhook)) {
      sendJson(res, 400, {
        ok: false,
        error: "webhook_invalid",
        hint: "deploy_apps_script_webapp",
      });
      return;
    }
    const invoice = sanitizePayload(body.invoice);
    if (!invoice) {
      sendJson(res, 400, {
        ok: false,
        ...invoiceSanitizeFailure(body.invoice),
      });
      return;
    }

    try {
      const upstream = await postSheetsWebhook(webhook, invoice);
      const text = await upstream.text();
      let detail: Record<string, unknown> = {};
      try {
        detail = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        detail = { raw: text.slice(0, 500) };
      }
      if (!upstream.ok) {
        sendJson(res, 502, {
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
          detail,
        });
        return;
      }
      if (detail.ok === false) {
        sendJson(res, 502, {
          ok: false,
          error: "sheets_script_error",
          hint: "check_apps_script_executions",
          detail,
          message: typeof detail.error === "string" ? detail.error : undefined,
        });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        tabName: typeof invoice.tabName === "string" ? invoice.tabName : null,
        spreadsheetUrl:
          typeof detail.spreadsheetUrl === "string"
            ? detail.spreadsheetUrl
            : null,
        sheetUrl: typeof detail.sheetUrl === "string" ? detail.sheetUrl : null,
        logoSent: typeof invoice.logoPngBase64 === "string",
        logoInserted:
          typeof detail.logoInserted === "boolean" ? detail.logoInserted : null,
        scriptVersion:
          typeof detail.scriptVersion === "number" ? detail.scriptVersion : null,
        mode: typeof detail.mode === "string" ? detail.mode : null,
        supportsAppend: detail.supportsAppend === true,
        eventId: typeof detail.eventId === "string" ? detail.eventId : null,
        eventName: typeof detail.eventName === "string" ? detail.eventName : null,
        tabGrandTotal:
          typeof detail.tabGrandTotal === "number" ? detail.tabGrandTotal : null,
        detail,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (
        msg === "webhook_redirect_blocked" ||
        msg === "webhook_redirect_missing" ||
        msg === "webhook_redirect_invalid" ||
        msg === "webhook_redirect_limit"
      ) {
        sendJson(res, 400, {
          ok: false,
          error: msg,
          hint: "deploy_apps_script_webapp",
        });
        return;
      }
      sendJson(res, 502, { ok: false, error: "sheets_unreachable" });
    }
  };

  return {
    name: "hawerz-api",
    configureServer(server) {
      server.middlewares.use("/api/telegram", (req, res) => {
        void telegram(req, res);
      });
      server.middlewares.use("/api/state", (req, res) => {
        void stateApi(req, res);
      });
      server.middlewares.use("/api/sheets-invoice", (req, res) => {
        void sheetsInvoice(req, res);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/telegram", (req, res) => {
        void telegram(req, res);
      });
      server.middlewares.use("/api/state", (req, res) => {
        void stateApi(req, res);
      });
      server.middlewares.use("/api/sheets-invoice", (req, res) => {
        void sheetsInvoice(req, res);
      });
    },
  };
}

export default defineConfig({
  base: basePath,
  plugins: [react(), tailwindcss(), hawerzApiPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist"),
    emptyOutDir: true,
  },
  server: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
