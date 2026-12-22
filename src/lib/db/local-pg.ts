import type { NeonQueryFunction } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { Pool, type PoolClient, type QueryResult } from "pg";
import * as schema from "./schema";

/**
 * CI/local preview transport: the same Drizzle `neon-http` database type and
 * query surface, backed by a real Postgres connection over the wire protocol.
 *
 * The app's production driver speaks Neon's HTTP SQL API, so a plain
 * `localhost:5432` server cannot be reached by `neon(url)`. CI instead starts an
 * ephemeral Postgres container and sets `DB_DRIVER=pg`; this adapter implements
 * the small client contract `drizzle-orm/neon-http` calls (`query()` returning a
 * lazy thenable, plus `transaction()` for `db.batch()`) on top of `pg`.
 *
 * Queries in a batch must run sequentially in one transaction: `seedDemo` relies
 * on foreign-key order across its inserts, and `rebaseDemoHistory` deletes and
 * re-inserts history atomically. The client factory therefore captures queries
 * as values until `transaction()` executes them on a single checked-out client.
 */

type LocalQueryOptions = {
  arrayMode?: boolean;
  fullResults?: boolean;
};

type QuerySpec = {
  sql: string;
  params: unknown[];
  arrayMode: boolean;
};

type LocalResult = {
  fields: Array<{ name: string; dataTypeID: number }>;
  command: string;
  rowCount: number | null;
  rows: unknown[];
  rowAsArray: boolean;
  viaNeonFetch: true;
};

function toLocalResult(result: QueryResult, arrayMode: boolean): LocalResult {
  return {
    fields: result.fields.map((field) => ({ name: field.name, dataTypeID: field.dataTypeID })),
    command: result.command,
    rowCount: result.rowCount,
    rows: result.rows,
    rowAsArray: arrayMode,
    viaNeonFetch: true,
  };
}

async function execute(
  pool: Pool,
  client: PoolClient | null,
  spec: QuerySpec,
): Promise<LocalResult> {
  const config = {
    text: spec.sql,
    values: spec.params,
    rowMode: spec.arrayMode ? ("array" as const) : undefined,
  };
  const result = client ? await client.query(config) : await pool.query(config);
  return toLocalResult(result, spec.arrayMode);
}

/** A lazy query: runs on `await`, or inside the batch transaction when handed to `transaction()`. */
class LocalQuery implements PromiseLike<LocalResult> {
  private readonly pool: Pool;
  readonly spec: QuerySpec;

  constructor(pool: Pool, sql: string, params: unknown[], options: LocalQueryOptions) {
    this.pool = pool;
    this.spec = { sql, params, arrayMode: options.arrayMode === true };
  }

  run(client: PoolClient | null = null): Promise<LocalResult> {
    return execute(this.pool, client, this.spec);
  }

  then<TResult1 = LocalResult, TResult2 = never>(
    onfulfilled?: ((value: LocalResult) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.run().then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<LocalResult | TResult> {
    return this.run().catch(onrejected);
  }

  finally(onfinally?: (() => void) | null): Promise<LocalResult> {
    return this.run().finally(onfinally);
  }
}

async function runBatch(pool: Pool, queries: readonly LocalQuery[]): Promise<LocalResult[]> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const results: LocalResult[] = [];
    for (const query of queries) {
      results.push(await query.run(client));
    }
    await client.query("COMMIT");
    return results;
  } catch (error) {
    await client.query("ROLLBACK").then(
      () => undefined,
      () => undefined,
    );
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Structural shape of the two client methods Drizzle's Neon HTTP session
 * invokes. `NeonQueryFunction` is assignable to this marker, so the adapter
 * assertion below is an explicit narrowing from a shared contract rather than
 * an opaque double cast.
 */
type LocalPgClient = {
  query: (...args: never[]) => unknown;
  transaction: (...args: never[]) => unknown;
};

export function createLocalPgDb(url: string): NeonHttpDatabase<typeof schema> {
  const pool = new Pool({ connectionString: url });
  const client: LocalPgClient = {
    query: (sql: string, params: unknown[] = [], options: LocalQueryOptions = {}) =>
      new LocalQuery(pool, sql, params, options),
    transaction: (queries: readonly LocalQuery[]) => runBatch(pool, queries),
  };
  // Drizzle's neon-http driver only invokes `query` and `transaction` on this
  // object at runtime; the adapter bridge is confined to this boundary so the
  // rest of the app keeps the production `NeonHttpDatabase` type.
  const neonClient = client as NeonQueryFunction<false, false>;
  return drizzle(neonClient, { schema });
}
