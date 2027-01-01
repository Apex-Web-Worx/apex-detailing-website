/**
 * Shared settings merge helpers for /api/state (no client imports).
 * Keeps telegramChatId from being wiped by a newer settingsAt blob
 * that omitted or blanked the field (dual-device rate/invoice edits).
 */

export function mergeSettingsByAt(
  curSettings: Record<string, unknown>,
  inSettings: Record<string, unknown>,
): Record<string, unknown> {
  const curAt = Date.parse(
    typeof curSettings.settingsAt === "string" ? curSettings.settingsAt : "",
  );
  const inAt = Date.parse(
    typeof inSettings.settingsAt === "string" ? inSettings.settingsAt : "",
  );
  const curAtMs = Number.isFinite(curAt) ? curAt : 0;
  const inAtMs = Number.isFinite(inAt) ? inAt : 0;
  const settings =
    inAtMs > curAtMs
      ? { ...curSettings, ...inSettings }
      : curAtMs > inAtMs
        ? { ...inSettings, ...curSettings }
        : { ...curSettings, ...inSettings };
  const curChat = String(curSettings.telegramChatId || "").trim();
  const inChat = String(inSettings.telegramChatId || "").trim();
  const mergedChat = String(settings.telegramChatId || "").trim();
  settings.telegramChatId =
    mergedChat ||
    (inAtMs >= curAtMs ? inChat || curChat : curChat || inChat) ||
    "";
  // Same for Sheets webhook — blank newer settings must not wipe a saved URL.
  const curHook = String(curSettings.invoiceSheetsWebhook || "").trim();
  const inHook = String(inSettings.invoiceSheetsWebhook || "").trim();
  const mergedHook = String(settings.invoiceSheetsWebhook || "").trim();
  settings.invoiceSheetsWebhook =
    mergedHook ||
    (inAtMs >= curAtMs ? inHook || curHook : curHook || inHook) ||
    "";
  const winnerClients =
    inAtMs >= curAtMs
      ? (inSettings.invoiceClients ?? settings.invoiceClients)
      : (curSettings.invoiceClients ?? settings.invoiceClients);
  const loserClients =
    inAtMs >= curAtMs
      ? (curSettings.invoiceClients ?? settings.invoiceClients)
      : (inSettings.invoiceClients ?? settings.invoiceClients);
  if (Array.isArray(winnerClients) || Array.isArray(loserClients)) {
    settings.invoiceClients = mergeInvoiceClientWebhooks(
      winnerClients,
      loserClients,
    );
  }
  return settings;
}

function asClientRecords(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object",
  );
}

function clientRecordId(client: Record<string, unknown>): string {
  return typeof client.id === "string" ? client.id.trim() : "";
}

function clientRecordWebhook(client: Record<string, unknown>): string {
  return typeof client.sheetsWebhook === "string"
    ? client.sheetsWebhook.trim()
    : "";
}

function clientRecordSheetsUrl(client: Record<string, unknown>): string {
  return typeof client.sheetsUrl === "string" ? client.sheetsUrl.trim() : "";
}

/** Union invoice clients by id; keep any non-empty per-client Sheets webhook and workbook URL. */
export function mergeInvoiceClientWebhooks(
  winner: unknown,
  loser: unknown,
): Record<string, unknown>[] {
  const win = asClientRecords(winner);
  const lose = asClientRecords(loser);
  const map = new Map<string, Record<string, unknown>>();
  for (const client of lose) {
    const id = clientRecordId(client);
    if (!id) continue;
    map.set(id, { ...client });
  }
  for (const client of win) {
    const id = clientRecordId(client);
    if (!id) continue;
    const prev = map.get(id);
    const merged = prev ? { ...prev, ...client } : { ...client };
    const hook = clientRecordWebhook(client) || (prev ? clientRecordWebhook(prev) : "");
    if (hook) merged.sheetsWebhook = hook;
    else delete merged.sheetsWebhook;
    const sheetsUrl =
      clientRecordSheetsUrl(client) || (prev ? clientRecordSheetsUrl(prev) : "");
    if (sheetsUrl) merged.sheetsUrl = sheetsUrl;
    else delete merged.sheetsUrl;
    map.set(id, merged);
  }
  return [...map.values()];
}
