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

export async function postSheetsWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<Response> {
  let current = webhookUrl.trim();
  const body = JSON.stringify(payload);
  for (let hop = 0; hop <= 5; hop++) {
    if (!isAllowedSheetsWebhook(current)) {
      throw new Error("webhook_redirect_blocked");
    }
    const res = await fetch(current, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/plain, */*",
      },
      body,
      signal: AbortSignal.timeout(25_000),
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("webhook_redirect_missing");
      current = new URL(loc, current).toString();
      continue;
    }
    return res;
  }
  throw new Error("webhook_redirect_limit");
}
