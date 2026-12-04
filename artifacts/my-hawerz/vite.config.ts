import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const port = Number(process.env.PORT || 4177);
const basePath = process.env.BASE_PATH || "/";

/** Local stand-in for Cursor Apps `api/telegram.ts` during `vite dev` / preview. */
function telegramApiPlugin(): Plugin {
  const handler = async (req: import("http").IncomingMessage, res: import("http").ServerResponse) => {
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "method" }));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<
        string,
        unknown
      >;
    } catch {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "invalid_json" }));
      return;
    }

    const botToken = String(body.botToken || process.env.TELEGRAM_BOT_TOKEN || "").trim();
    const chatId = String(body.chatId || "").trim();
    const text = String(body.text || "").trim();
    if (!botToken || !chatId || !text) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "missing_fields" }));
      return;
    }
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(botToken) || botToken.length > 200) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "bad_token" }));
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
      const tg = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      res.statusCode = tg.ok ? 200 : 502;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: tg.ok, error: tg.ok ? undefined : "telegram_failed" }));
    } catch {
      res.statusCode = 502;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: false, error: "telegram_unreachable" }));
    }
  };

  return {
    name: "hawerz-telegram-api",
    configureServer(server) {
      server.middlewares.use("/api/telegram", (req, res) => {
        void handler(req, res);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/telegram", (req, res) => {
        void handler(req, res);
      });
    },
  };
}

export default defineConfig({
  base: basePath,
  plugins: [react(), tailwindcss(), telegramApiPlugin()],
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
