import { getDb } from "@/lib/db";
import { providers, accounts } from "@/lib/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { normalizeEntityIcon } from "@/lib/entity-icons";
import { normalizeColor } from "@/lib/validation";
import { badRequest, notFound, parseJsonBody, withUser } from "@/lib/api-route";

function validName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const t = name.trim();
  if (t.length < 2 || t.length > 64) return null;
  return t;
}

async function GET_unwrapped(_req: Request, userId: string) {
  const db = getDb();
  const rows = await db.select().from(providers).where(eq(providers.userId, userId));
  return Response.json(rows);
}

async function POST_unwrapped(req: Request, userId: string) {
  const parsed = await parseJsonBody<{
    name?: string;
    id?: string;
    accountId?: string | null;
    color?: string | null;
    icon?: string | null;
  }>(req);
  if (!parsed.ok) return parsed.response;
  const { name, id, accountId, color, icon } = parsed.body;
  if (!id) return badRequest("id required");
  const colorValue = normalizeColor(color);
  if (color !== undefined && colorValue === undefined) return badRequest("color must be #rrggbb");
  const iconId = normalizeEntityIcon(icon);
  if (icon && !iconId) return badRequest("unknown icon");
  const db = getDb();
  const set: Partial<typeof providers.$inferInsert> = {};
  if (name !== undefined) {
    const n = validName(name);
    if (!n) return badRequest("name must be 2-64 characters");
    set.name = n;
  }
  if (color !== undefined) set.color = colorValue ?? null;
  if (icon !== undefined) set.icon = iconId;
  if (accountId !== undefined) {
    if (!accountId) return badRequest("accountId required to move provider");
    set.accountId = accountId;
  }
  if (!Object.keys(set).length) {
    const existing = await db
      .select({ id: providers.id })
      .from(providers)
      .where(and(eq(providers.id, id), eq(providers.userId, userId)));
    if (!existing.length) return notFound();
    return Response.json({ id });
  }
  // Ownership of both the provider and (when moving it) the destination
  // account is checked inside the UPDATE itself, so the common success path is
  // one Neon round trip instead of a read followed by a write.
  const conditions = [eq(providers.id, id), eq(providers.userId, userId)];
  if (accountId !== undefined) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM ${accounts} WHERE ${accounts.id} = ${accountId} AND ${accounts.userId} = ${userId})`,
    );
  }
  const updated = await db
    .update(providers)
    .set(set)
    .where(and(...conditions))
    .returning({ id: providers.id });
  if (!updated.length) {
    if (accountId !== undefined) {
      const acc = await db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)));
      if (!acc.length) return badRequest("account not found");
    }
    return notFound();
  }
  return Response.json({ id });
}

async function DELETE_unwrapped(req: Request, userId: string) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");
  const db = getDb();
  const deleted = await db
    .delete(providers)
    .where(and(eq(providers.id, id), eq(providers.userId, userId)))
    .returning({ id: providers.id });
  if (!deleted.length) return notFound();
  return Response.json({ ok: true });
}

export const GET = withUser(GET_unwrapped, {
  unauthorized: () => Response.json([]),
  error: { scope: "providers:list", message: "Unable to load providers" },
});
export const POST = withUser(POST_unwrapped, {
  error: { scope: "providers:save", message: "Unable to save provider" },
});
export const DELETE = withUser(DELETE_unwrapped, {
  error: { scope: "providers:delete", message: "Unable to delete provider" },
});
