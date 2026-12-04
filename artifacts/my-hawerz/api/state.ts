/**
 * Shared hawerz tracker state — one row so phone + desktop stay in sync.
 * GET seeds “date with Destiny” (running clock) when the store is empty.
 */
import { sql } from "./db";
import { buildDestinySeed, scrubSecrets } from "./seedState";

const ROW_ID = "main";

type Row = {
  payload: Record<string, unknown>;
  version: string | number | bigint;
  updated_at: string | Date;
};

function toVersion(v: string | number | bigint): number {
  return Number(v);
}

function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get("origin");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  };
  if (origin && isAllowedOrigin(origin, request)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

function isAllowedOrigin(origin: string, request: Request): boolean {
  try {
    const host = new URL(origin).host;
    const reqHost = new URL(request.url).host;
    if (host === reqHost) return true;
    if (host === "localhost" || host === "127.0.0.1") return true;
    if (host.endsWith(".apps.grok.bot") || host === "apps.grok.bot") return true;
    return false;
  } catch {
    return false;
  }
}

function originOk(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  return isAllowedOrigin(origin, request);
}

async function readRow(): Promise<Row | null> {
  const rows = await sql<Row>(
    "select payload, version, updated_at from app_state where id = $1",
    [ROW_ID],
  );
  return rows[0] ?? null;
}

function payloadHasEvents(payload: Record<string, unknown>): boolean {
  const events = payload.events;
  return Array.isArray(events) && events.length > 0;
}

async function ensureSeeded(): Promise<Row> {
  const existing = await readRow();
  if (existing && payloadHasEvents(existing.payload)) {
    return existing;
  }

  const seed = scrubSecrets(buildDestinySeed() as unknown as Record<string, unknown>);

  if (!existing) {
    await sql(
      `insert into app_state (id, payload, version, updated_at)
       values ($1, $2::jsonb, 1, now())
       on conflict (id) do nothing`,
      [ROW_ID, JSON.stringify(seed)],
    );
  } else {
    // Row exists but has no events yet — plant Destiny with a live clock.
    await sql(
      `update app_state
       set payload = $2::jsonb, version = version + 1, updated_at = now()
       where id = $1`,
      [ROW_ID, JSON.stringify(seed)],
    );
  }

  const again = await readRow();
  if (!again) throw new Error("seed_failed");
  return again;
}

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(request),
      "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const row = await ensureSeeded();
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
  } catch (err) {
    return Response.json(
      { ok: false, error: "read_failed", detail: String(err) },
      { status: 500, headers: corsHeaders(request) },
    );
  }
}

export async function PUT(request: Request): Promise<Response> {
  if (!originOk(request)) {
    return Response.json(
      { ok: false, error: "forbidden_origin" },
      { status: 403, headers: corsHeaders(request) },
    );
  }

  let body: { state?: Record<string, unknown>; version?: number };
  try {
    body = (await request.json()) as typeof body;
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

  try {
    await ensureSeeded();
    const current = await readRow();
    if (!current) {
      return Response.json(
        { ok: false, error: "missing_row" },
        { status: 500, headers: corsHeaders(request) },
      );
    }

    const serverVersion = toVersion(current.version);
    // Last-write-wins when client is stale — phones need to push clock changes.
    // Still bump version monotonically.
    const nextVersion = Math.max(serverVersion, clientVersion) + 1;
    await sql(
      `update app_state
       set payload = $2::jsonb, version = $3, updated_at = now()
       where id = $1`,
      [ROW_ID, JSON.stringify(scrubbed), nextVersion],
    );

    return Response.json(
      {
        ok: true,
        version: nextVersion,
        updatedAt: new Date().toISOString(),
      },
      { headers: corsHeaders(request) },
    );
  } catch (err) {
    return Response.json(
      { ok: false, error: "write_failed", detail: String(err) },
      { status: 500, headers: corsHeaders(request) },
    );
  }
}
