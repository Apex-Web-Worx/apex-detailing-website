/** Pull / push shared tracker state so phone and desktop stay aligned. */
import { countDays, mergeAppStates } from "./mergeState";
import {
  normalizeStatePayload,
  stateForCloud,
  type AppState,
  type AppSettings,
} from "./storage";

export type CloudSnapshot = {
  state: AppState;
  version: number;
  updatedAt: string;
};

function authHeaders(): HeadersInit {
  return {
    Accept: "application/json",
  };
}

export async function fetchCloudState(
  settings?: AppSettings | null,
): Promise<CloudSnapshot | null> {
  try {
    const res = await fetch("/api/state", {
      method: "GET",
      headers: authHeaders(),
      cache: "no-store",
      credentials: "same-origin",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      state?: unknown;
      version?: number;
      updatedAt?: string;
    };
    if (!data.ok || !data.state || typeof data.state !== "object") return null;
    const normalized = normalizeStatePayload(
      data.state as Parameters<typeof normalizeStatePayload>[0],
    );
    if (!normalized) return null;
    return {
      state: {
        ...normalized,
        settings: {
          ...normalized.settings,
          telegramBotToken: settings?.telegramBotToken || "",
          cloudSyncKey: settings?.cloudSyncKey || "",
        },
      },
      version: typeof data.version === "number" ? data.version : 1,
      updatedAt: data.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export async function pushCloudState(
  state: AppState,
  version: number,
): Promise<{ version: number } | null> {
  try {
    const res = await fetch("/api/state", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        ...authHeaders(),
      },
      credentials: "same-origin",
      body: JSON.stringify({
        state: stateForCloud(state),
        version,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; version?: number };
    if (!data.ok || typeof data.version !== "number") return null;
    return { version: data.version };
  } catch {
    return null;
  }
}

/**
 * Combine local phone/desktop state with cloud so neither side loses days.
 */
export function reconcileCloudPull(
  local: AppState,
  snap: CloudSnapshot,
): { state: AppState; shouldPush: boolean; version: number } {
  const merged = mergeAppStates(local, snap.state);
  const localDays = countDays(local);
  const cloudDays = countDays(snap.state);
  const mergedDays = countDays(merged);
  const shouldPush =
    mergedDays > cloudDays ||
    (localDays > 0 && cloudDays === 0) ||
    merged.events.length > snap.state.events.length;
  return { state: merged, shouldPush, version: snap.version };
}
