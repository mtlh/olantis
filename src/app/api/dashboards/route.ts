import { and, eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { dashboards } from "@/lib/db/schema";
import {
  normalizeDashboardColor,
  normalizeDashboardName,
  parseDashboardWidgets,
  type DashboardWidget,
} from "@/lib/dashboards";
import { badRequest, notFound, parseJsonBody, withUser } from "@/lib/api-route";

type DashboardBody = {
  id?: string;
  name?: unknown;
  color?: unknown;
  widgets?: unknown;
};

async function GET_unwrapped(_req: Request, userId: string) {
  const rows = await getDb().select().from(dashboards).where(eq(dashboards.userId, userId));
  return Response.json(rows);
}

async function POST_unwrapped(req: Request, userId: string) {
  const parsed = await parseJsonBody<DashboardBody>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const name = normalizeDashboardName(body.name);
  if (!name) return badRequest("name must be 2–40 characters");
  const widgets = parseDashboardWidgets(body.widgets);
  if (!widgets) return badRequest("invalid widget layout");

  const db = getDb();

  if (body.id) {
    const set: { name: string; color: string | null; widgets: DashboardWidget[] } = {
      name,
      color: normalizeDashboardColor(body.color),
      widgets,
    };
    const updated = await db
      .update(dashboards)
      .set(set)
      .where(and(eq(dashboards.id, body.id), eq(dashboards.userId, userId)))
      .returning({ id: dashboards.id });
    if (!updated.length) return notFound("dashboard not found");
    return Response.json({ id: body.id });
  }

  const id = crypto.randomUUID();
  // Compute the next order inside the INSERT so creating a dashboard is one
  // Neon round trip instead of a MAX() read followed by a write.
  await db.insert(dashboards).values({
    id,
    userId,
    name,
    color: normalizeDashboardColor(body.color),
    widgets,
    sortOrder: sql<number>`(SELECT coalesce(max(${dashboards.sortOrder}), 0) + 1 FROM ${dashboards} WHERE ${dashboards.userId} = ${userId})`,
    createdAt: Math.floor(Date.now() / 1000),
  });
  return Response.json({ id });
}

async function DELETE_unwrapped(req: Request, userId: string) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return badRequest("id required");

  const db = getDb();
  const deleted = await db
    .delete(dashboards)
    .where(and(eq(dashboards.id, id), eq(dashboards.userId, userId)))
    .returning({ id: dashboards.id });
  if (!deleted.length) return notFound("dashboard not found");
  return Response.json({ ok: true });
}

export const GET = withUser(GET_unwrapped, {
  error: { scope: "dashboards:list", message: "Unable to load dashboards" },
});
export const POST = withUser(POST_unwrapped, {
  error: { scope: "dashboards:save", message: "Unable to save dashboard" },
});
export const DELETE = withUser(DELETE_unwrapped, {
  error: { scope: "dashboards:delete", message: "Unable to delete dashboard" },
});
