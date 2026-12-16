import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const { Pool } = pg;
const schemaSql = readFileSync(path.join(import.meta.dirname, "pulse-schema.sql"), "utf8");

/**
 * Create the app schema in the ephemeral CI preview Postgres container.
 *
 * The committed Drizzle migrations start after the original base tables (they
 * alter/extend an existing database), so a fresh server needs the full schema
 * once. `scripts/pulse-schema.sql` is the output of `drizzle-kit export`; this
 * script is idempotent so it is safe if the database already has the schema.
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    const existing = await pool.query("SELECT to_regclass('public.accounts') AS table_name");
    const row = existing.rows.at(0);
    if (row?.table_name) {
      console.warn("preview database already initialized; schema left untouched");
      return;
    }
    await pool.query(schemaSql);
    console.warn("initialized preview database schema from scripts/pulse-schema.sql");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
