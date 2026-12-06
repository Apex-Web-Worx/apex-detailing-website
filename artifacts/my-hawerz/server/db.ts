/** Server-only SQL helper: Postgres when DATABASE_URL is set, else in-memory PGlite. */
import { readdir, readFile } from "node:fs/promises";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";

// Lazy-load drivers so route modules that import this file do not crash at
 // evaluate-time when a driver is unavailable on the published host.
type PgPool = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: unknown[] }>;
};

let pool: PgPool | undefined;
let local: Promise<{
  query: <T>(
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: T[] }>;
  exec: (sql: string) => Promise<unknown>;
}> | undefined;

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (databaseUrl !== "") {
    if (!pool) {
      const pg = await import("pg");
      const Pool = pg.default?.Pool ?? (pg as unknown as { Pool: new (c: { connectionString: string; max: number }) => PgPool }).Pool;
      pool = new Pool({ connectionString: databaseUrl, max: 5 });
    }
    return (await pool.query(text, params)).rows as T[];
  }

  local ??= startLocal().catch((error: unknown) => {
    local = undefined;
    throw error;
  });
  return (await (await local).query<T>(text, params)).rows;
}

async function startLocal() {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  const files = (await readdir("migrations").catch(() => []))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}
