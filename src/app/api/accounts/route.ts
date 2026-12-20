import { getDb } from "@/lib/db";
import { accounts } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { normalizeEntityIcon } from "@/lib/entity-icons";
import { normalizeColor } from "@/lib/validation";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json([]);
  const db = getDb();
  const rows = await db.select().from(accounts).where(eq(accounts.userId, userId));
  return Response.json(rows);
}

function validName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const t = name.trim();
  if (t.length < 2 || t.length > 64) return null;
  return t;
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as {
    name?: string;
    id?: string;
    color?: string | null;
    icon?: string | null;
  };
  const { name, id, color, icon } = body;
  const colorValue = normalizeColor(color);
  if (color !== undefined && colorValue === undefined)
    return Response.json({ error: "color must be #rrggbb" }, { status: 400 });
  const iconId = normalizeEntityIcon(icon);
  if (icon && !iconId) return Response.json({ error: "unknown icon" }, { status: 400 });
  const db = getDb();
  if (id) {
    const set: Partial<typeof accounts.$inferInsert> = {};
    if (name !== undefined) {
      const n = validName(name);
      if (!n) return Response.json({ error: "name must be 2-64 characters" }, { status: 400 });
      set.name = n;
    }
    if (color !== undefined) set.color = colorValue ?? null;
    if (icon !== undefined) set.icon = iconId;
    // One statement covers ownership and the write: an empty RETURNING means
    // the id does not exist or belongs to another user.
    const updated = Object.keys(set).length
      ? await db
          .update(accounts)
          .set(set)
          .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
          .returning({ id: accounts.id })
      : await db
          .select({ id: accounts.id })
          .from(accounts)
          .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
    if (!updated.length) return Response.json({ error: "not found" }, { status: 404 });
    return Response.json({ id });
  }
  const n = validName(name);
  if (!n) return Response.json({ error: "name must be 2-64 characters" }, { status: 400 });
  const nid = crypto.randomUUID();
  await db.insert(accounts).values({
    id: nid,
    userId,
    name: n,
    color: colorValue ?? null,
    icon: iconId,
    createdAt: Math.floor(Date.now() / 1000),
  });
  return Response.json({ id: nid });
}

async function DELETE_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const db = getDb();
  const deleted = await db
    .delete(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
    .returning({ id: accounts.id });
  if (!deleted.length) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
