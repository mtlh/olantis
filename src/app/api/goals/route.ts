import { and, eq } from "drizzle-orm";
import { isIsoDate } from "@/lib/validation";
import { getDb } from "@/lib/db";
import { goals } from "@/lib/db/schema";
import { badRequest, notFound, parseJsonBody, withUser } from "@/lib/api-route";

async function GET_unwrapped(_req: Request, userId: string) {
  return Response.json(await getDb().select().from(goals).where(eq(goals.userId, userId)));
}

async function POST_unwrapped(req: Request, userId: string) {
  const parsed = await parseJsonBody<{
    id?: string;
    name?: string;
    targetValue?: number;
    targetDate?: string;
  }>(req);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;
  const name = body.name?.trim() ?? "";
  const targetValue = Number(body.targetValue);
  const targetDate = body.targetDate ?? "";
  if (name.length < 2 || name.length > 64) return badRequest("name must be 2–64 characters");
  if (!Number.isFinite(targetValue) || targetValue <= 0)
    return badRequest("targetValue must be a positive number");
  if (!isIsoDate(targetDate) || targetDate <= new Date().toISOString().slice(0, 10))
    return badRequest("targetDate must be a future date");
  const db = getDb();
  if (body.id) {
    const updated = await db
      .update(goals)
      .set({ name, targetValue, targetDate })
      .where(and(eq(goals.id, body.id), eq(goals.userId, userId)))
      .returning({ id: goals.id });
    if (!updated.length) return notFound("goal not found");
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

async function DELETE_unwrapped(req: Request, userId: string) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return badRequest("id required");
  await getDb()
    .delete(goals)
    .where(and(eq(goals.id, id), eq(goals.userId, userId)));
  return Response.json({ ok: true });
}

export const GET = withUser(GET_unwrapped, {
  error: { scope: "goals:list", message: "Unable to load goals" },
});
export const POST = withUser(POST_unwrapped, {
  error: { scope: "goals:save", message: "Unable to save goal" },
});
export const DELETE = withUser(DELETE_unwrapped, {
  error: { scope: "goals:delete", message: "Unable to delete goal" },
});
