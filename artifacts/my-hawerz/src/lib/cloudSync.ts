/** Pull / push shared tracker state so phone and desktop stay aligned. */
import {
  normalizeStatePayload,
  stateForCloud,
  type AppState,
} from "./storage";

export type CloudSnapshot = {
  state: AppState;
  version: number;
  updatedAt: string;
};

export async function fetchCloudState(): Promise<CloudSnapshot | null> {
  try {
    const res = await fetch("/api/state", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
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
      state: normalized,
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
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        state: stateForCloud(state),
        version,
      }),
      keepalive: true,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; version?: number };
    if (!data.ok || typeof data.version !== "number") return null;
    return { version: data.version };
  } catch {
    return null;
  }
}
