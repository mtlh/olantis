import { eq } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { serverError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { retirementPlans } from "@/lib/db/schema";
import { parseRetirementPlan, type RetirementPlan } from "@/lib/retirement";

/** Stored row → client plan: the 0/1 toggle becomes a boolean. */
function toPlan(row: typeof retirementPlans.$inferSelect): RetirementPlan {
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

export async function GET() {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const rows = await getDb().select().from(retirementPlans).where(eq(retirementPlans.userId, userId));
    const row = rows.at(0);
    return Response.json(row ? toPlan(row) : null);
  } catch (error) {
    return serverError("retirement:get", error, { message: "Unable to load your retirement plan" });
  }
}

export async function POST(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
  const parsed = parseRetirementPlan(body);
  if ("error" in parsed) return Response.json({ error: parsed.error }, { status: 400 });

  const plan = parsed.plan;
  const values = {
    userId,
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
    updatedAt: Math.floor(Date.now() / 1000),
  };
  try {
    const db = getDb();
    await db.insert(retirementPlans).values(values).onConflictDoUpdate({
      target: retirementPlans.userId,
      set: {
        currentAge: values.currentAge,
        retireAge: values.retireAge,
        planToAge: values.planToAge,
        monthlyContribution: values.monthlyContribution,
        growthRate: values.growthRate,
        inflationRate: values.inflationRate,
        withdrawalRate: values.withdrawalRate,
        targetIncomeMonthly: values.targetIncomeMonthly,
        includeStatePension: values.includeStatePension,
        statePensionMonthly: values.statePensionMonthly,
        rulesetVersion: values.rulesetVersion,
        updatedAt: values.updatedAt,
      },
    });
    return Response.json(plan);
  } catch (error) {
    return serverError("retirement:save", error, { message: "Unable to save your retirement plan" });
  }
}
