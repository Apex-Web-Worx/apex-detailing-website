/** Pull / push shared tracker state so phone and desktop stay aligned. */
import { countDays, mergeAppStates } from "./mergeState";
import {
  loadBackupState,
  normalizeStatePayload,
  restoreFromBackupIfEmptier,
  stateForCloud,
  stateRichness,
  type AppState,
  type AppSettings,
} from "./storage";

export type CloudSnapshot = {
  state: AppState;
  version: number;
  updatedAt: string;
};

export type CloudSyncError =
  | "not_signed_in"
  | "unauthorized"
  | "forbidden"
  | "network"
  | "bad_response"
  | "push_failed"
  | "storage_unavailable"
  | "server_pepper_unset";

/** Cursor Apps gate — finish sign-in then return to hawerz. */
export function cursorAuthorizeUrl(): string {
  if (typeof window === "undefined") return "/";
  const returnTo = encodeURIComponent(
    `${window.location.pathname}${window.location.search}` || "/",
  );
  return `https://cursor.com/api/apps-gate/authorize?login=grok&apex=apps.grok.bot&slug=hawerz&return_to=${returnTo}`;
}

export type CloudFetchResult =
  | { ok: true; snap: CloudSnapshot }
  | { ok: false; error: CloudSyncError; detail?: string };

function authHeaders(): HeadersInit {
  return {
    Accept: "application/json",
  };
}

function looksLikeHtml(text: string): boolean {
  const t = text.trimStart().slice(0, 32).toLowerCase();
  return t.startsWith("<!doctype") || t.startsWith("<html");
}

async function readJsonBody(
  res: Response,
): Promise<{ data: Record<string, unknown> | null; html: boolean }> {
  const text = await res.text();
  if (looksLikeHtml(text)) return { data: null, html: true };
  try {
    return {
      data: JSON.parse(text || "{}") as Record<string, unknown>,
      html: false,
    };
  } catch {
    return { data: null, html: false };
  }
}

function mapHttpError(
  status: number,
  data: Record<string, unknown> | null,
): CloudSyncError {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  const err = String(data?.error || "");
  if (err === "identity_required" || err === "identity_unavailable") {
    return "unauthorized";
  }
  if (err === "server_pepper_unset") return "server_pepper_unset";
  if (err === "storage_unavailable" || status === 503) {
    return "storage_unavailable";
  }
  return "bad_response";
}

export async function fetchCloudState(
  settings?: AppSettings | null,
): Promise<CloudFetchResult> {
  try {
    const res = await fetch("/api/state", {
      method: "GET",
      headers: authHeaders(),
      cache: "no-store",
      credentials: "include",
    });
    const { data, html } = await readJsonBody(res);
    if (html) return { ok: false, error: "not_signed_in" };
    if (!res.ok) {
      return {
        ok: false,
        error: mapHttpError(res.status, data),
        detail: data ? String(data.error || "") : undefined,
      };
    }
    if (!data?.ok || !data.state || typeof data.state !== "object") {
      return { ok: false, error: "bad_response" };
    }
    const normalized = normalizeStatePayload(
      data.state as Parameters<typeof normalizeStatePayload>[0],
    );
    if (!normalized) return { ok: false, error: "bad_response" };
    return {
      ok: true,
      snap: {
        state: {
          ...normalized,
          settings: {
            ...normalized.settings,
            telegramBotToken: settings?.telegramBotToken || "",
            cloudSyncKey: settings?.cloudSyncKey || "",
          },
        },
        version: typeof data.version === "number" ? data.version : 1,
        updatedAt:
          typeof data.updatedAt === "string"
            ? data.updatedAt
            : new Date().toISOString(),
      },
    };
  } catch {
    return { ok: false, error: "network" };
  }
}

export async function pushCloudState(
  state: AppState,
  version: number,
): Promise<
  | { ok: true; version: number }
  | { ok: false; error: CloudSyncError; detail?: string }
> {
  try {
    // Never upload a wipe — heal from local backup first.
    let safe = restoreFromBackupIfEmptier(state);
    const backup = loadBackupState();
    if (backup && stateRichness(backup) > stateRichness(safe)) {
      safe = mergeAppStates(safe, backup);
    }
    if (stateRichness(safe) <= 0 && stateRichness(state) <= 0) {
      // Allow intentional empty vault only when backup is also empty.
      safe = state;
    }
    const res = await fetch("/api/state", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
      },
      credentials: "include",
      cache: "no-store",
      body: JSON.stringify({
        state: stateForCloud(safe),
        version,
      }),
    });
    const { data, html } = await readJsonBody(res);
    if (html) return { ok: false, error: "not_signed_in" };
    if (!res.ok) {
      return {
        ok: false,
        error: mapHttpError(res.status, data),
        detail: data ? String(data.error || "") : undefined,
      };
    }
    if (!data?.ok || typeof data.version !== "number") {
      return { ok: false, error: "push_failed" };
    }
    return { ok: true, version: data.version };
  } catch {
    return { ok: false, error: "network" };
  }
}

/**
 * Combine local phone/desktop state with cloud so neither side loses days.
 * Intentional deletes only stick via deletedEventIds tombstones — never invent
 * deletes just because cloud is emptier (that wiped Destiny hours after publish).
 */
export function reconcileCloudPull(
  local: AppState,
  snap: CloudSnapshot,
  _knownVersion = 0,
  _previouslySyncedIds: ReadonlySet<string> = new Set(),
): { state: AppState; shouldPush: boolean; version: number } {
  const merged = mergeAppStates(local, snap.state);

  const localDays = countDays(local);
  const cloudDays = countDays(snap.state);
  const mergedDays = countDays(merged);
  const localTimed = countTimedDays(local);
  const cloudTimed = countTimedDays(snap.state);
  const mergedTimed = countTimedDays(merged);
  const shouldPush =
    mergedDays > cloudDays ||
    mergedTimed > cloudTimed ||
    (localDays > 0 && cloudDays === 0) ||
    (localTimed > 0 && cloudTimed === 0) ||
    merged.events.length > snap.state.events.length ||
    JSON.stringify(stateForCloud(merged)) !==
      JSON.stringify(stateForCloud(snap.state));
  return { state: merged, shouldPush, version: snap.version };
}

function countTimedDays(state: AppState): number {
  return state.events.reduce(
    (n, e) => n + (e.days || []).filter((d) => Boolean(d.startedAt)).length,
    0,
  );
}

export function syncErrorMessage(error: CloudSyncError): string {
  switch (error) {
    case "not_signed_in":
      return "Not signed in — tap “Sign in to Cursor” on phone and desktop (same account)";
    case "unauthorized":
      return "Not signed in — tap “Sign in to Cursor” (same account on both devices)";
    case "forbidden":
      return "Blocked — use the same Cursor account on phone and desktop";
    case "network":
      return "Cloud sync failed — check your connection";
    case "push_failed":
      return "Cloud upload failed — edits will retry automatically";
    case "storage_unavailable":
      return "Cloud storage unavailable — will retry automatically";
    case "server_pepper_unset":
      return "Server setup missing HAWERZ_SYNC_KEY — I need to republish after secrets refresh";
    default:
      return "Cloud sync failed — hard-refresh both devices if it stays stuck";
  }
}
