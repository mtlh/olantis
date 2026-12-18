import { and, eq, sql } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { serverError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { dashboards } from "@/lib/db/schema";
import {
  normalizeDashboardColor,
  normalizeDashboardName,
  parseDashboardWidgets,
  type DashboardWidget,
} from "@/lib/dashboards";
import { withTelemetryFlush } from "@/lib/telemetry-route";

type DashboardBody = {
  id?: string;
  name?: unknown;
  color?: unknown;
  widgets?: unknown;
};

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const rows = await getDb().select().from(dashboards).where(eq(dashboards.userId, userId));
    return Response.json(rows);
  } catch (error) {
    return serverError("dashboards:list", error, { message: "Unable to load dashboards" });
  }
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

  let body: DashboardBody;
  try {
    body = (await req.json()) as DashboardBody;
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }

  const name = normalizeDashboardName(body.name);
  if (!name) return Response.json({ error: "name must be 2–40 characters" }, { status: 400 });
  const widgets = parseDashboardWidgets(body.widgets);
  if (!widgets) return Response.json({ error: "invalid widget layout" }, { status: 400 });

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
    if (!updated.length) return Response.json({ error: "dashboard not found" }, { status: 404 });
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

async function DELETE_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });

  const db = getDb();
  const deleted = await db
    .delete(dashboards)
    .where(and(eq(dashboards.id, id), eq(dashboards.userId, userId)))
    .returning({ id: dashboards.id });
  if (!deleted.length) return Response.json({ error: "dashboard not found" }, { status: 404 });
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
