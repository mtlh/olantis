import { getDb } from "@/lib/db";
import { accounts, providers, portfolios } from "@/lib/db/schema";
import { sql } from "drizzle-orm";
import { badRequest, jsonError, parseJsonBody, withUser } from "@/lib/api-route";

const TABLES = { accounts, providers, portfolios } as const;

async function POST_unwrapped(req: Request, userId: string) {
  const parsed = await parseJsonBody<{ table: string; ids: string[] }>(req);
  if (!parsed.ok) return parsed.response;
  const { table, ids } = parsed.body;
  if (!table || !Array.isArray(ids) || ids.length === 0) {
    return badRequest("table and ids[] required");
  }
  const uniqueIds = [
    ...new Set(
      ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 64),
    ),
  ];
  if (!uniqueIds.length) return badRequest("table and ids[] required");
  if (uniqueIds.length > 500) return jsonError("maximum 500 ids per request", 413);

  const schema = TABLES[table as keyof typeof TABLES];
  if (!Object.hasOwn(TABLES, table)) return badRequest("invalid table");

  const db = getDb();
  // One statement for the whole list. The previous `Promise.all` of one UPDATE
  // per id still issued N HTTP round trips to Neon (in parallel, but each with
  // its own request overhead); `UPDATE ... FROM (VALUES ...)` does it in one.
  const values = uniqueIds.map((id, i) => sql`(${id}::text, ${i}::integer)`);
  await db.execute(sql`
    UPDATE ${schema} AS t
    SET sort_order = v.sort_order
    FROM (VALUES ${sql.join(values, sql`, `)}) AS v(id, sort_order)
    WHERE t.id = v.id AND t.user_id = ${userId}
  `);
  return Response.json({ ok: true });
}

export const POST = withUser(POST_unwrapped, {
  error: { scope: "reorder:save", message: "Unable to save order" },
});
