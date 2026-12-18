import { and, asc, eq, sql } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { serverError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { retirementPlanProfiles } from "@/lib/db/schema";
import { withTelemetryFlush } from "@/lib/telemetry-route";
import {
  DEFAULT_RETIREMENT_PLAN,
  nextRetirementCopyName,
  normalizeRetirementPlanName,
  parseRetirementPlan,
  type RetirementPlan,
  type RetirementPlanProfile,
} from "@/lib/retirement";

type ProfileRow = typeof retirementPlanProfiles.$inferSelect;

const PLAN_FIELD_KEYS = [
  "currentAge",
  "retireAge",
  "planToAge",
  "monthlyContribution",
  "growthRate",
  "inflationRate",
  "withdrawalRate",
  "targetIncomeMonthly",
  "includeStatePension",
  "statePensionMonthly",
  "rulesetVersion",
] as const;

function toPlan(row: ProfileRow): RetirementPlan {
  return {
    currentAge: row.currentAge,
    retireAge: row.retireAge,
    planToAge: row.planToAge,
    monthlyContribution: row.monthlyContribution,
    growthRate: row.growthRate,
    inflationRate: row.inflationRate,
    withdrawalRate: row.withdrawalRate,
    targetIncomeMonthly: row.targetIncomeMonthly,
    includeStatePension: row.includeStatePension === 1,
    statePensionMonthly: row.statePensionMonthly,
    rulesetVersion: row.rulesetVersion,
  };
}

function toProfile(row: ProfileRow): RetirementPlanProfile {
  return {
    ...toPlan(row),
    id: row.id,
    name: row.name,
    isActive: row.isActive === 1,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function planColumns(plan: RetirementPlan) {
  return {
    currentAge: plan.currentAge,
    retireAge: plan.retireAge,
    planToAge: plan.planToAge,
    monthlyContribution: plan.monthlyContribution,
    growthRate: plan.growthRate,
    inflationRate: plan.inflationRate,
    withdrawalRate: plan.withdrawalRate,
    targetIncomeMonthly: plan.targetIncomeMonthly,
    includeStatePension: plan.includeStatePension ? 1 : 0,
    statePensionMonthly: plan.statePensionMonthly,
    rulesetVersion: plan.rulesetVersion,
  };
}

async function listProfiles(userId: string) {
  return getDb()
    .select()
    .from(retirementPlanProfiles)
    .where(eq(retirementPlanProfiles.userId, userId))
    .orderBy(asc(retirementPlanProfiles.sortOrder), asc(retirementPlanProfiles.createdAt));
}

function nextSortOrder(rows: ProfileRow[]): number {
  return rows.reduce((max, row) => Math.max(max, row.sortOrder), 0) + 1;
}

function hasName(rows: ProfileRow[], name: string, exceptId?: string): boolean {
  const needle = name.toLowerCase();
  return rows.some((row) => row.id !== exceptId && row.name.trim().toLowerCase() === needle);
}

async function readBody(req: Request): Promise<Record<string, unknown> | Response> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  return raw as Record<string, unknown>;
}

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const rows = await listProfiles(userId);
    return Response.json(rows.map(toProfile));
  } catch (error) {
    return serverError("retirement:list", error, {
      message: "Unable to load your retirement plans",
    });
  }
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = await readBody(req);
  if (body instanceof Response) return body;

  const rawAction = body.action;
  const action =
    typeof rawAction === "string" ? rawAction : typeof body.id === "string" ? "save" : null;
  if (action == null) return Response.json({ error: "action required" }, { status: 400 });

  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  try {
    if (action === "save") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return Response.json({ error: "plan id required" }, { status: 400 });
      const parsed = parseRetirementPlan(body);
      if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });
      const updated = await db
        .update(retirementPlanProfiles)
        .set({ ...planColumns(parsed.plan), updatedAt: now })
        .where(and(eq(retirementPlanProfiles.id, id), eq(retirementPlanProfiles.userId, userId)))
        .returning({ id: retirementPlanProfiles.id });
      if (!updated.length) return Response.json({ error: "plan not found" }, { status: 404 });
      return Response.json({ id });
    }

    if (action === "activate") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return Response.json({ error: "plan id required" }, { status: 400 });
      // Guard the whole user's rows with EXISTS so one statement both verifies
      // the target plan and flips the active flag (no listProfiles read first).
      const updated = await db
        .update(retirementPlanProfiles)
        .set({ isActive: sql`case when ${retirementPlanProfiles.id} = ${id} then 1 else 0 end` })
        .where(
          and(
            eq(retirementPlanProfiles.userId, userId),
            sql`EXISTS (SELECT 1 FROM ${retirementPlanProfiles} WHERE ${retirementPlanProfiles.id} = ${id} AND ${retirementPlanProfiles.userId} = ${userId})`,
          ),
        )
        .returning({ id: retirementPlanProfiles.id });
      if (!updated.length) return Response.json({ error: "plan not found" }, { status: 404 });
      return Response.json({ id });
    }

    if (action === "rename") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return Response.json({ error: "plan id required" }, { status: 400 });
      const name = normalizeRetirementPlanName(body.name);
      if (!name) return Response.json({ error: "name must be 2–40 characters" }, { status: 400 });
      // The duplicate-name guard is a NOT EXISTS subquery in the UPDATE so a
      // successful rename is one round trip (the old path read every plan first).
      const updated = await db
        .update(retirementPlanProfiles)
        .set({ name, updatedAt: now })
        .where(
          and(
            eq(retirementPlanProfiles.id, id),
            eq(retirementPlanProfiles.userId, userId),
            sql`NOT EXISTS (
            SELECT 1 FROM ${retirementPlanProfiles}
            WHERE ${retirementPlanProfiles.userId} = ${userId}
              AND lower(btrim(${retirementPlanProfiles.name})) = lower(${name})
              AND ${retirementPlanProfiles.id} <> ${id}
          )`,
          ),
        )
        .returning({ id: retirementPlanProfiles.id });
      if (!updated.length) {
        const rows = await listProfiles(userId);
        const target = rows.find((row) => row.id === id);
        if (!target) return Response.json({ error: "plan not found" }, { status: 404 });
        if (hasName(rows, name, id))
          return Response.json({ error: "A plan with that name already exists" }, { status: 400 });
        return Response.json({ error: "Unable to rename plan" }, { status: 400 });
      }
      return Response.json({ id, name });
    }

    const rows = await listProfiles(userId);

    if (action === "create") {
      const name = normalizeRetirementPlanName(body.name);
      if (!name) return Response.json({ error: "name must be 2–40 characters" }, { status: 400 });
      if (hasName(rows, name))
        return Response.json({ error: "A plan with that name already exists" }, { status: 400 });

      let plan: RetirementPlan = DEFAULT_RETIREMENT_PLAN;
      const fromId = typeof body.fromId === "string" ? body.fromId : "";
      if (fromId) {
        const source = rows.find((row) => row.id === fromId);
        if (!source) return Response.json({ error: "source plan not found" }, { status: 404 });
        plan = toPlan(source);
      } else if (PLAN_FIELD_KEYS.some((key) => body[key] !== undefined)) {
        const parsed = parseRetirementPlan(body);
        if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });
        plan = parsed.plan;
      }

      const id = crypto.randomUUID();
      const sortOrder = nextSortOrder(rows);
      const values = {
        id,
        userId,
        name,
        isActive: 1,
        sortOrder,
        ...planColumns(plan),
        createdAt: now,
        updatedAt: now,
      };
      await db.batch([
        db
          .update(retirementPlanProfiles)
          .set({ isActive: 0 })
          .where(eq(retirementPlanProfiles.userId, userId)),
        db.insert(retirementPlanProfiles).values(values),
      ]);
      const created: RetirementPlanProfile = {
        ...plan,
        id,
        name,
        isActive: true,
        sortOrder,
        createdAt: now,
        updatedAt: now,
      };
      return Response.json(created);
    }

    if (action === "duplicate") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return Response.json({ error: "plan id required" }, { status: 400 });
      const source = rows.find((row) => row.id === id);
      if (!source) return Response.json({ error: "plan not found" }, { status: 404 });
      const name = nextRetirementCopyName(
        source.name,
        rows.map((row) => row.name),
      );
      const plan = toPlan(source);
      const newId = crypto.randomUUID();
      const sortOrder = nextSortOrder(rows);
      const values = {
        id: newId,
        userId,
        name,
        isActive: 1,
        sortOrder,
        ...planColumns(plan),
        createdAt: now,
        updatedAt: now,
      };
      await db.batch([
        db
          .update(retirementPlanProfiles)
          .set({ isActive: 0 })
          .where(eq(retirementPlanProfiles.userId, userId)),
        db.insert(retirementPlanProfiles).values(values),
      ]);
      const created: RetirementPlanProfile = {
        ...plan,
        id: newId,
        name,
        isActive: true,
        sortOrder,
        createdAt: now,
        updatedAt: now,
      };
      return Response.json(created);
    }

    if (action === "delete") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) return Response.json({ error: "plan id required" }, { status: 400 });
      const target = rows.find((row) => row.id === id);
      if (!target) return Response.json({ error: "plan not found" }, { status: 404 });
      if (rows.length <= 1)
        return Response.json({ error: "Keep at least one plan" }, { status: 400 });
      const remaining = rows.filter((row) => row.id !== id);
      const currentActive = remaining.find((row) => row.isActive === 1);
      const activePlanId = currentActive?.id ?? remaining[0].id;
      await db.batch([
        db
          .delete(retirementPlanProfiles)
          .where(and(eq(retirementPlanProfiles.id, id), eq(retirementPlanProfiles.userId, userId))),
        db
          .update(retirementPlanProfiles)
          .set({
            isActive: sql`case when ${retirementPlanProfiles.id} = ${activePlanId} then 1 else 0 end`,
          })
          .where(eq(retirementPlanProfiles.userId, userId)),
      ]);
      return Response.json({ activePlanId });
    }

    return Response.json({ error: "unknown action" }, { status: 400 });
  } catch (error) {
    return serverError("retirement:save", error, {
      message: "Unable to save your retirement plans",
    });
  }
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
