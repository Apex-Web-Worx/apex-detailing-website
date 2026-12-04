import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import { buildDestinySeed, scrubSecrets } from "./api/seedState";

const port = Number(process.env.PORT || 4177);
const basePath = process.env.BASE_PATH || "/";

type MemRow = {
  payload: Record<string, unknown>;
  version: number;
  updatedAt: string;
};

let memState: MemRow | null = null;

function ensureMem(): MemRow {
  if (memState) return memState;
  memState = {
    payload: scrubSecrets(
      buildDestinySeed() as unknown as Record<string, unknown>,
    ),
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  return memState;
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

/** Local stand-in for Cursor Apps `api/*.ts` during vite dev / preview. */
function hawerzApiPlugin(): Plugin {
  const telegram = async (
    req: import("http").IncomingMessage,
    res: import("http").ServerResponse,
  ) => {
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method !== "POST") {
      sendJson(res, 405, { ok: false, error: "method" });
      return;
    }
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
            { text: "Yes — keep going", url: keepUrl },
            { text: "No — clock out", url: stopUrl },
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
      res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.end();
      return;
    }
    if (req.method === "GET") {
      const row = ensureMem();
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
      const current = ensureMem();
      const clientVersion =
        typeof body.version === "number" ? body.version : 0;
      const nextVersion = Math.max(current.version, clientVersion) + 1;
      memState = {
        payload: scrubSecrets(body.state as Record<string, unknown>),
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      };
      sendJson(res, 200, {
        ok: true,
        version: nextVersion,
        updatedAt: memState.updatedAt,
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
