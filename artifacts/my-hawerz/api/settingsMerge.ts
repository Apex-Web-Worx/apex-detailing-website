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
  return settings;
}
