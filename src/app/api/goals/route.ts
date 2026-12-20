import { and, eq } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { isIsoDate } from "@/lib/validation";
import { serverError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { goals } from "@/lib/db/schema";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    return Response.json(await getDb().select().from(goals).where(eq(goals.userId, userId)));
  } catch (error) {
    return serverError("goals:list", error, { message: "Unable to load goals" });
  }
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  let body: { id?: string; name?: string; targetValue?: number; targetDate?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const name = body.name?.trim() ?? "";
  const targetValue = Number(body.targetValue);
  const targetDate = body.targetDate ?? "";
  if (name.length < 2 || name.length > 64)
    return Response.json({ error: "name must be 2–64 characters" }, { status: 400 });
  if (!Number.isFinite(targetValue) || targetValue <= 0)
    return Response.json({ error: "targetValue must be a positive number" }, { status: 400 });
  if (!isIsoDate(targetDate) || targetDate <= new Date().toISOString().slice(0, 10))
    return Response.json({ error: "targetDate must be a future date" }, { status: 400 });
  const db = getDb();
  if (body.id) {
    const updated = await db
      .update(goals)
      .set({ name, targetValue, targetDate })
      .where(and(eq(goals.id, body.id), eq(goals.userId, userId)))
      .returning({ id: goals.id });
    if (!updated.length) return Response.json({ error: "goal not found" }, { status: 404 });
    return Response.json({ id: body.id });
  }
  const id = crypto.randomUUID();
  await db.insert(goals).values({
    id,
    userId,
    name,
    targetValue,
    targetDate,
    createdAt: Math.floor(Date.now() / 1000),
  });
  return Response.json({ id });
}

async function DELETE_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  await getDb()
    .delete(goals)
    .where(and(eq(goals.id, id), eq(goals.userId, userId)));
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
