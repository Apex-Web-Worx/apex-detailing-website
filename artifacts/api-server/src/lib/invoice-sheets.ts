/** Allow only Google Apps Script web-app URLs (same rule as hawerz). */
export function isAllowedSheetsWebhook(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return (
      host === "script.google.com" ||
      host === "script.googleusercontent.com" ||
      host.endsWith(".googleusercontent.com")
    );
  } catch {
    return false;
  }
}

/**
 * POST invoice JSON to Apps Script.
 * Google answers the POST with a 302; the result must be read with GET.
 */
export async function postSheetsWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  let current = webhookUrl.trim();
  const body = JSON.stringify(payload);
  let method: "POST" | "GET" = "POST";

  for (let hop = 0; hop <= 5; hop++) {
    if (!isAllowedSheetsWebhook(current)) {
      throw new Error("webhook_redirect_blocked");
    }
    const res = await fetch(current, {
      method,
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/plain, */*",
      },
      body: method === "POST" ? body : undefined,
      signal: AbortSignal.timeout(45_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("webhook_redirect_missing");
      try {
        await res.arrayBuffer();
      } catch {
        // ignore
      }
      current = new URL(loc, current).toString();
      // Apps Script echo URL is a GET after the POST redirect.
      method = "GET";
      continue;
    }
    return res;
  }
  throw new Error("webhook_redirect_limit");
}

export async function readSheetsResult(res: Response): Promise<{
  ok: boolean;
  sheetUrl?: string;
  error?: string;
}> {
  const text = await res.text().catch(() => "");
  try {
    const json = JSON.parse(text) as { ok?: boolean; sheetUrl?: string; error?: string };
    if (!res.ok || json.ok === false) {
      return { ok: false, error: json.error || `Sheets returned ${res.status}` };
    }
    return { ok: true, sheetUrl: json.sheetUrl };
  } catch {
    const snippet = text.replace(/\s+/g, " ").slice(0, 180);
    return {
      ok: false,
      error: snippet
        ? `Sheets did not return JSON (${res.status}): ${snippet}`
        : `Sheets returned ${res.status}`,
    };
  }
}
