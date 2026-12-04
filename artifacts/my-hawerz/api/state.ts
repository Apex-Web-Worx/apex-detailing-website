/**
 * Single-owner tracker state (Postgres).
 * Only HAWERZ_SYNC_KEY unlocks the one vault; row count is capped at 1.
 */
import {
  MAX_APP_STATE_ROWS,
  canonicalVaultId,
  corsHeaders,
  gateApi,
  readSyncKey,
  stateRowIdForKey,
  syncKeyOk,
} from "../server/auth";
import { sql } from "../server/db";
import { buildDestinySeed, scrubSecrets } from "../server/seedState";

const MAX_STATE_BYTES = 200_000;

type Row = {
  payload: Record<string, unknown>;
  version: string | number | bigint;
  updated_at: string | Date;
};

function toVersion(v: string | number | bigint): number {
  return Number(v);
}

async function readRow(rowId: string): Promise<Row | null> {
  const rows = await sql<Row>(
    "select payload, version, updated_at from app_state where id = $1",
    [rowId],
  );
  return rows[0] ?? null;
}

async function appStateCount(): Promise<number> {
  const rows = await sql<{ n: string | number }>(
    "select count(*)::text as n from app_state",
  );
  return Number(rows[0]?.n || 0);
}

function payloadHasEvents(payload: Record<string, unknown>): boolean {
  const events = payload.events;
  return Array.isArray(events) && events.length > 0;
}

async function ensureSeeded(rowId: string): Promise<Row> {
  // Enforce single-vault cap: never create a second row id.
  const existing = await readRow(rowId);
  if (!existing) {
    const count = await appStateCount();
    if (count >= MAX_APP_STATE_ROWS) {
      throw new Error("vault_cap");
    }
  } else if (payloadHasEvents(existing.payload)) {
    return existing;
  }

  const seed = scrubSecrets(
    buildDestinySeed() as unknown as Record<string, unknown>,
  );

  if (!existing) {
    await sql(
      `insert into app_state (id, payload, version, updated_at)
       values ($1, $2::jsonb, 1, now())
       on conflict (id) do nothing`,
      [rowId, JSON.stringify(seed)],
    );
  } else {
    await sql(
      `update app_state
       set payload = $2::jsonb, version = version + 1, updated_at = now()
       where id = $1`,
      [rowId, JSON.stringify(seed)],
    );
  }

  const again = await readRow(rowId);
  if (!again) throw new Error("seed_failed");
  return again;
}

function rowIdFromRequest(request: Request): string {
  const key = readSyncKey(request);
  if (!key) throw new Error("missing_sync_key");
  // Only the canonical vault id is ever used once the host secret is set.
  const id = stateRowIdForKey(key);
  if (id !== canonicalVaultId()) throw new Error("bad_vault");
  return id;
}

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(request),
  });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const denied = await gateApi(request, { bucket: "state-get", limit: 60 });
    if (denied) {
      return new Response(denied.body, {
        status: denied.status,
        headers: {
          ...corsHeaders(request),
          ...Object.fromEntries(denied.headers),
        },
      });
    }
    if (!syncKeyOk(request)) {
      return Response.json(
        { ok: false, error: "unauthorized" },
        { status: 401, headers: corsHeaders(request) },
      );
    }

    const rowId = rowIdFromRequest(request);
    const row = await ensureSeeded(rowId);
    return Response.json(
      {
        ok: true,
        version: toVersion(row.version),
        updatedAt:
          row.updated_at instanceof Date
            ? row.updated_at.toISOString()
            : String(row.updated_at),
        state: row.payload,
      },
      { headers: corsHeaders(request) },
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "vault_cap") {
      return Response.json(
        { ok: false, error: "vault_cap" },
        { status: 403, headers: corsHeaders(request) },
      );
    }
    return Response.json(
      { ok: false, error: "read_failed" },
      { status: 500, headers: corsHeaders(request) },
    );
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const denied = await gateApi(request, { bucket: "state-put", limit: 40 });
    if (denied) {
      return new Response(denied.body, {
        status: denied.status,
        headers: {
          ...corsHeaders(request),
          ...Object.fromEntries(denied.headers),
        },
      });
    }

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_STATE_BYTES) {
      return Response.json(
        { ok: false, error: "payload_too_large" },
        { status: 413, headers: corsHeaders(request) },
      );
    }

    let rawText: string;
    try {
      rawText = await request.text();
    } catch {
      return Response.json(
        { ok: false, error: "invalid_body" },
        { status: 400, headers: corsHeaders(request) },
      );
    }
    if (rawText.length > MAX_STATE_BYTES) {
      return Response.json(
        { ok: false, error: "payload_too_large" },
        { status: 413, headers: corsHeaders(request) },
      );
    }

    let body: { state?: Record<string, unknown>; version?: number };
    try {
      body = JSON.parse(rawText) as typeof body;
    } catch {
      return Response.json(
        { ok: false, error: "invalid_json" },
        { status: 400, headers: corsHeaders(request) },
      );
    }

    if (!body.state || typeof body.state !== "object") {
      return Response.json(
        { ok: false, error: "missing_state" },
        { status: 400, headers: corsHeaders(request) },
      );
    }

    const scrubbed = scrubSecrets(body.state);
    const clientVersion =
      typeof body.version === "number" && Number.isFinite(body.version)
        ? body.version
        : 0;

    const rowId = rowIdFromRequest(request);
    await ensureSeeded(rowId);
    const current = await readRow(rowId);
    if (!current) {
      return Response.json(
        { ok: false, error: "missing_row" },
        { status: 500, headers: corsHeaders(request) },
      );
    }

    const serverVersion = toVersion(current.version);
    const nextVersion = Math.max(serverVersion, clientVersion) + 1;
    await sql(
      `update app_state
       set payload = $2::jsonb, version = $3, updated_at = now()
       where id = $1`,
      [rowId, JSON.stringify(scrubbed), nextVersion],
    );

    return Response.json(
      {
        ok: true,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      },
      { headers: corsHeaders(request) },
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "vault_cap") {
      return Response.json(
        { ok: false, error: "vault_cap" },
        { status: 403, headers: corsHeaders(request) },
      );
    }
    return Response.json(
      { ok: false, error: "write_failed" },
      { status: 500, headers: corsHeaders(request) },
    );
  }
}
