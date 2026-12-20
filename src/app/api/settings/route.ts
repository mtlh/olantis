import { getDb } from "@/lib/db";
import { userSettings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { parseSettingCurrency } from "@/lib/validation";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json({});
  const db = getDb();
  const rows = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  return Response.json(
    rows[0] ?? {
      userId,
      currency: "GBP",
      dateFormat: "en-GB",
      defaultRange: "1Y",
      showTradeMarkers: 1,
      showCustomDashboards: 0,
    },
  );
}

async function POST_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as {
    currency?: string;
    dateFormat?: string;
    defaultRange?: string;
    showTradeMarkers?: boolean | number;
    showCustomDashboards?: boolean | number;
  };
  const { currency, dateFormat, defaultRange, showTradeMarkers, showCustomDashboards } = body;
  const currencyCode = currency === undefined ? undefined : parseSettingCurrency(currency);
  if (currency !== undefined && !currencyCode)
    return Response.json({ error: "unsupported currency" }, { status: 400 });
  if (dateFormat !== undefined && !["en-GB", "en-US", "de-DE", "fr-FR"].includes(dateFormat))
    return Response.json({ error: "unsupported date format" }, { status: 400 });
  if (defaultRange !== undefined && !["1M", "3M", "1Y", "MAX"].includes(defaultRange))
    return Response.json({ error: "unsupported chart range" }, { status: 400 });
  const db = getDb();
  const now = Math.floor(Date.now() / 1000);
  const patch: Partial<typeof userSettings.$inferInsert> & { updatedAt: number } = {
    updatedAt: now,
  };
  if (currencyCode !== undefined) patch.currency = currencyCode;
  if (dateFormat !== undefined) patch.dateFormat = dateFormat;
  if (defaultRange !== undefined) patch.defaultRange = defaultRange;
  if (showTradeMarkers !== undefined) patch.showTradeMarkers = showTradeMarkers ? 1 : 0;
  if (showCustomDashboards !== undefined) patch.showCustomDashboards = showCustomDashboards ? 1 : 0;
  // Single upsert: the old read-then-update/insert paid two round trips on
  // every settings change.
  await db
    .insert(userSettings)
    .values({
      userId,
      currency: currencyCode ?? "GBP",
      dateFormat: dateFormat ?? "en-GB",
      defaultRange: defaultRange ?? "1Y",
      showTradeMarkers: showTradeMarkers ? 1 : 0,
      showCustomDashboards: showCustomDashboards ? 1 : 0,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: patch,
    });
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
