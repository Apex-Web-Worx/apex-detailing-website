import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { createHash, timingSafeEqual } from "node:crypto";
import path from "path";
import { buildDestinySeed, scrubSecrets } from "./server/seedState";

const port = Number(process.env.PORT || 4177);
const basePath = process.env.BASE_PATH || "/";
const SYNC_HEADER = "x-hawerz-sync-key";

type MemRow = {
  payload: Record<string, unknown>;
  version: number;
  updatedAt: string;
};

const memByRow = new Map<string, MemRow>();

function expectedKey(): string {
  return String(process.env.HAWERZ_SYNC_KEY || "").trim();
}

function readKey(req: import("http").IncomingMessage): string {
  return String(
    req.headers[SYNC_HEADER] ||
      String(req.headers.authorization || "").replace(/^Bearer\s+/i, ""),
  ).trim();
}

function keyOk(req: import("http").IncomingMessage): boolean {
  const provided = readKey(req);
  const expected = expectedKey();
  if (!provided || !expected || provided.length !== expected.length) return false;
  if (expected.length < 24) return false;
  try {
    return timingSafeEqual(
      Buffer.from(provided, "utf8"),
      Buffer.from(expected, "utf8"),
    );
  } catch {
    return false;
  }
}

function originOk(req: import("http").IncomingMessage): boolean {
  const origin = String(req.headers.origin || "");
  const referer = String(req.headers.referer || "");
  if (!origin && !referer) return false;
  const host = req.headers.host || "";
  const check = (raw: string) => {
    try {
      const h = new URL(raw).host;
      return (
        h === host ||
        h === "localhost" ||
        h.startsWith("127.0.0.1") ||
        h.endsWith(".apps.grok.bot")
      );
    } catch {
      return false;
    }
  };
  return (origin && check(origin)) || (referer && check(referer)) || false;
}

function rowIdForKey(key: string): string {
  return createHash("sha256")
    .update(`hawerz-state-v1:${key}`)
    .digest("hex")
    .slice(0, 40);
}

function ensureMem(rowId: string): MemRow {
  const existing = memByRow.get(rowId);
  if (existing) return existing;
  if (memByRow.size >= 1) {
    const only = [...memByRow.values()][0]!;
    return only;
  }
  const row: MemRow = {
    payload: scrubSecrets(
      buildDestinySeed() as unknown as Record<string, unknown>,
    ),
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
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

function gate(
  req: import("http").IncomingMessage,
  res: import("http").ServerResponse,
): boolean {
  if (!originOk(req)) {
    sendJson(res, 403, { ok: false, error: "forbidden_origin" });
    return false;
  }
  if (!expectedKey() || expectedKey().length < 24) {
    sendJson(res, 503, { ok: false, error: "sync_key_unset" });
    return false;
  }
  if (!keyOk(req)) {
    sendJson(res, 401, { ok: false, error: "unauthorized" });
    return false;
  }
  return true;
}

/** Local stand-in for Cursor Apps `api/*.ts` during vite dev / preview. */
function hawerzApiPlugin(): Plugin {
  const telegram = async (
    req: import("http").IncomingMessage,
    res: import("http").ServerResponse,
  ) => {
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader(
        "Access-Control-Allow-Headers",
        `Content-Type, ${SYNC_HEADER}, Authorization`,
      );
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.end();
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "method" });
      return;
    }
    if (!gate(req, res)) return;

    let body: Record<string, unknown> = {};
    try {
      body = await readJson(req);
    } catch {
      sendJson(res, 400, { ok: false, error: "invalid_json" });
      return;
    }

    const botToken = String(
      body.botToken || process.env.TELEGRAM_BOT_TOKEN || "",
    ).trim();
    const chatId = String(body.chatId || "").trim();
    const text = String(body.text || "").trim();
    if (!botToken || !chatId || !text) {
      sendJson(res, 400, { ok: false, error: "missing_fields" });
      return;
    }
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(botToken) || botToken.length > 200) {
      sendJson(res, 400, { ok: false, error: "bad_token" });
      return;
    }

    const payload: Record<string, unknown> = { chat_id: chatId, text };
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
      res.setHeader(
        "Access-Control-Allow-Headers",
        `Content-Type, ${SYNC_HEADER}, Authorization`,
      );
      res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
      res.end();
      return;
    }
    if (!gate(req, res)) return;

    const provided = readKey(req);
    const rowId = rowIdForKey(provided);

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
      memByRow.clear();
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

  return {
    name: "hawerz-api",
    configureServer(server) {
      server.middlewares.use("/api/telegram", (req, res) => {
        void telegram(req, res);
      });
      server.middlewares.use("/api/state", (req, res) => {
        void stateApi(req, res);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/telegram", (req, res) => {
        void telegram(req, res);
      });
      server.middlewares.use("/api/state", (req, res) => {
        void stateApi(req, res);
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
