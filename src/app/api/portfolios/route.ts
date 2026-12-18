import { getDb } from "@/lib/db";
import { portfolios, holdings, accounts, providers } from "@/lib/db/schema";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { getUserId } from "@/lib/auth";
import { normalizeColor } from "@/lib/validation";
import { withTelemetryFlush } from "@/lib/telemetry-route";

async function GET_unwrapped() {
  const userId = await getUserId();
  if (!userId) return Response.json([]);
  const db = getDb();
  // Portfolios and their holdings are independent reads; one batch keeps this
  // to a single Neon round trip.
  const [ps, hs] = (await db.batch([
    db.select().from(portfolios).where(eq(portfolios.userId, userId)),
    // Holdings are scoped through their portfolio, so the subquery form keeps
    // the ownership rule in the database instead of a second request.
    db
      .select()
      .from(holdings)
      .where(
        inArray(
          holdings.portfolioId,
          db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.userId, userId)),
        ),
      ),
  ])) as unknown as [Array<typeof portfolios.$inferSelect>, Array<typeof holdings.$inferSelect>];
  if (ps.length === 0) return Response.json([]);
  const byPid = new Map<string, typeof hs>();
  for (const h of hs) {
    if (!(h.shares > 0)) continue;
    const portfolioId = h.portfolioId;
    if (!portfolioId) continue;
    const arr = byPid.get(portfolioId) ?? [];
    arr.push(h);
    byPid.set(portfolioId, arr);
  }
  return Response.json(ps.map((p) => ({ ...p, holdings: byPid.get(p.id) ?? [] })));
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
  const { name, type, id, accountId, providerId, color } = (await req.json()) as {
    name?: string;
    type?: string;
    id?: string;
    accountId?: string | null;
    providerId?: string | null;
    color?: string | null;
  };
  const colorValue = normalizeColor(color);
  if (color !== undefined && colorValue === undefined)
    return Response.json({ error: "color must be #rrggbb" }, { status: 400 });
  const db = getDb();
  if (id) {
    type PortfolioSet = {
      [K in keyof typeof portfolios.$inferInsert]?: (typeof portfolios.$inferInsert)[K] | SQL;
    };
    const set: PortfolioSet = {};
    if (name !== undefined) {
      const n = validName(name);
      if (!n) return Response.json({ error: "name must be 2-64 characters" }, { status: 400 });
      set.name = n;
    }
    if (type !== undefined) {
      if (type !== "live" && type !== "manual")
        return Response.json({ error: "type must be live or manual" }, { status: 400 });
      set.type = type;
    }
    if (color !== undefined) set.color = colorValue ?? null;
    if (accountId !== undefined) set.accountId = accountId ?? null;
    if (providerId !== undefined) {
      set.providerId = providerId ?? null;
      if (providerId) {
        // Moving under a provider also moves the portfolio to that provider's
        // account. The subquery is guarded by the EXISTS condition below, so a
        // foreign provider can never be selected and the request stays one
        // round trip on success.
        set.accountId = sql`(SELECT ${providers.accountId} FROM ${providers} WHERE ${providers.id} = ${providerId} AND ${providers.userId} = ${userId})`;
      }
    }
    if (!Object.keys(set).length) {
      const existing = await db
        .select({ id: portfolios.id })
        .from(portfolios)
        .where(and(eq(portfolios.id, id), eq(portfolios.userId, userId)));
      if (!existing.length) return Response.json({ error: "not found" }, { status: 404 });
      return Response.json({ id });
    }
    const conditions = [eq(portfolios.id, id), eq(portfolios.userId, userId)];
    if (providerId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM ${providers} WHERE ${providers.id} = ${providerId} AND ${providers.userId} = ${userId})`,
      );
    }
    if (accountId) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM ${accounts} WHERE ${accounts.id} = ${accountId} AND ${accounts.userId} = ${userId})`,
      );
    }
    const updated = await db
      .update(portfolios)
      .set(set)
      .where(and(...conditions))
      .returning({ id: portfolios.id });
    if (!updated.length) {
      // Failure path only: identify which ownership check rejected the request.
      if (providerId) {
        const prov = await db
          .select({ userId: providers.userId })
          .from(providers)
          .where(eq(providers.id, providerId));
        if (prov[0]?.userId !== userId)
          return Response.json({ error: "provider not found" }, { status: 400 });
      }
      if (accountId) {
        const acc = await db
          .select({ userId: accounts.userId })
          .from(accounts)
          .where(eq(accounts.id, accountId));
        if (acc[0]?.userId !== userId)
          return Response.json({ error: "account not found" }, { status: 400 });
      }
      return Response.json({ error: "not found" }, { status: 404 });
    }
    return Response.json({ id });
  }
  const n = validName(name);
  if (!n) return Response.json({ error: "name must be 2-64 characters" }, { status: 400 });
  if (type !== "live" && type !== "manual")
    return Response.json({ error: "type must be live or manual" }, { status: 400 });
  let finalAccountId: string | null = accountId ?? null;
  const finalProviderId: string | null = providerId ?? null;
  if (finalProviderId) {
    const prov = await db.select().from(providers).where(eq(providers.id, finalProviderId));
    if (prov[0]?.userId !== userId)
      return Response.json({ error: "provider not found" }, { status: 400 });
    finalAccountId = prov[0].accountId;
  }
  const nid = crypto.randomUUID();
  await db.insert(portfolios).values({
    id: nid,
    userId,
    accountId: finalAccountId,
    providerId: finalProviderId,
    name: n,
    type,
    color: colorValue ?? null,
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
  // Holdings, snapshots and transactions cascade from the portfolio row, so
  // deleting the owned portfolio is a single statement (and single round trip).
  const deleted = await db
    .delete(portfolios)
    .where(and(eq(portfolios.id, id), eq(portfolios.userId, userId)))
    .returning({ id: portfolios.id });
  if (!deleted.length) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
