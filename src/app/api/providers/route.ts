import { getDb } from "@/lib/db";
import { providers, accounts } from "@/lib/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { normalizeEntityIcon } from "@/lib/entity-icons";
import { normalizeColor } from "@/lib/validation";
import { withTelemetryFlush } from "@/lib/telemetry-route";

function validName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const t = name.trim();
  if (t.length < 2 || t.length > 64) return null;
  return t;
}

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json([]);
  const db = getDb();
  const rows = await db.select().from(providers).where(eq(providers.userId, userId));
  return Response.json(rows);
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { name, id, accountId, color, icon } = (await req.json()) as {
    name?: string;
    id?: string;
    accountId?: string | null;
    color?: string | null;
    icon?: string | null;
  };
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const colorValue = normalizeColor(color);
  if (color !== undefined && colorValue === undefined)
    return Response.json({ error: "color must be #rrggbb" }, { status: 400 });
  const iconId = normalizeEntityIcon(icon);
  if (icon && !iconId) return Response.json({ error: "unknown icon" }, { status: 400 });
  const db = getDb();
  const set: Partial<typeof providers.$inferInsert> = {};
  if (name !== undefined) {
    const n = validName(name);
    if (!n) return Response.json({ error: "name must be 2-64 characters" }, { status: 400 });
    set.name = n;
  }
  if (color !== undefined) set.color = colorValue ?? null;
  if (icon !== undefined) set.icon = iconId;
  if (accountId !== undefined) {
    if (!accountId)
      return Response.json({ error: "accountId required to move provider" }, { status: 400 });
    set.accountId = accountId;
  }
  if (!Object.keys(set).length) {
    const existing = await db
      .select({ id: providers.id })
      .from(providers)
      .where(and(eq(providers.id, id), eq(providers.userId, userId)));
    if (!existing.length) return Response.json({ error: "not found" }, { status: 404 });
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
      if (!acc.length) return Response.json({ error: "account not found" }, { status: 400 });
    }
    return Response.json({ error: "not found" }, { status: 404 });
  }
  return Response.json({ id });
}

async function DELETE_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const db = getDb();
  const deleted = await db
    .delete(providers)
    .where(and(eq(providers.id, id), eq(providers.userId, userId)))
    .returning({ id: providers.id });
  if (!deleted.length) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
