import { getDb } from "@/lib/db";
import { accounts } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { normalizeEntityIcon } from "@/lib/entity-icons";
import { normalizeColor } from "@/lib/validation";
import { badRequest, notFound, parseJsonBody, withUser } from "@/lib/api-route";

async function GET_unwrapped(_req: Request, userId: string) {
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

async function POST_unwrapped(req: Request, userId: string) {
  const parsed = await parseJsonBody<{
    name?: string;
    id?: string;
    color?: string | null;
    icon?: string | null;
  }>(req);
  if (!parsed.ok) return parsed.response;
  const { name, id, color, icon } = parsed.body;
  const colorValue = normalizeColor(color);
  if (color !== undefined && colorValue === undefined) return badRequest("color must be #rrggbb");
  const iconId = normalizeEntityIcon(icon);
  if (icon && !iconId) return badRequest("unknown icon");
  const db = getDb();
  if (id) {
    const set: Partial<typeof accounts.$inferInsert> = {};
    if (name !== undefined) {
      const n = validName(name);
      if (!n) return badRequest("name must be 2-64 characters");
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
    if (!updated.length) return notFound();
    return Response.json({ id });
  }
  const n = validName(name);
  if (!n) return badRequest("name must be 2-64 characters");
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

async function DELETE_unwrapped(req: Request, userId: string) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return badRequest("id required");
  const db = getDb();
  const deleted = await db
    .delete(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
    .returning({ id: accounts.id });
  if (!deleted.length) return notFound();
  return Response.json({ ok: true });
}

export const GET = withUser(GET_unwrapped, {
  unauthorized: () => Response.json([]),
  error: { scope: "accounts:list", message: "Unable to load accounts" },
});
export const POST = withUser(POST_unwrapped, {
  error: { scope: "accounts:save", message: "Unable to save account" },
});
export const DELETE = withUser(DELETE_unwrapped, {
  error: { scope: "accounts:delete", message: "Unable to delete account" },
});
