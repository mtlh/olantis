import { getDb } from "@/lib/db";
import { portfolios, holdings, accounts, providers } from "@/lib/db/schema";
import { eq, inArray } from "drizzle-orm";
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
    db.select().from(holdings).where(inArray(
      holdings.portfolioId,
      db.select({ id: portfolios.id }).from(portfolios).where(eq(portfolios.userId, userId)),
    )),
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
  const { name, type, id, accountId, providerId, color } = (await req.json()) as { name?: string; type?: string; id?: string; accountId?: string | null; providerId?: string | null; color?: string | null };
  const colorValue = normalizeColor(color);
  if (color !== undefined && colorValue === undefined) return Response.json({ error: "color must be #rrggbb" }, { status: 400 });
  const db = getDb();
  if (id) {
    const existing = await db.select().from(portfolios).where(eq(portfolios.id, id));
    if (existing[0]?.userId !== userId) return Response.json({ error: "not found" }, { status: 404 });
    const set: Partial<typeof portfolios.$inferInsert> = {};
    if (name !== undefined) {
      const n = validName(name);
      if (!n) return Response.json({ error: "name must be 2-64 characters" }, { status: 400 });
      set.name = n;
    }
    if (type !== undefined) {
      if (type !== "live" && type !== "manual") return Response.json({ error: "type must be live or manual" }, { status: 400 });
      set.type = type;
    }
    if (color !== undefined) set.color = colorValue ?? null;
    if (accountId !== undefined) {
      if (accountId) {
        const acc = await db.select().from(accounts).where(eq(accounts.id, accountId));
        if (acc[0]?.userId !== userId) return Response.json({ error: "account not found" }, { status: 400 });
      }
      set.accountId = accountId ?? null;
    }
    if (providerId !== undefined) {
      if (providerId) {
        const prov = await db.select().from(providers).where(eq(providers.id, providerId));
        if (prov[0]?.userId !== userId) return Response.json({ error: "provider not found" }, { status: 400 });
        set.providerId = providerId;
        if (prov[0].accountId) set.accountId = prov[0].accountId;
      } else {
        set.providerId = null;
      }
    }
    await db.update(portfolios).set(set).where(eq(portfolios.id, id));
    return Response.json({ id });
  }
  const n = validName(name);
  if (!n) return Response.json({ error: "name must be 2-64 characters" }, { status: 400 });
  if (type !== "live" && type !== "manual") return Response.json({ error: "type must be live or manual" }, { status: 400 });
  let finalAccountId: string | null = accountId ?? null;
  const finalProviderId: string | null = providerId ?? null;
  if (finalProviderId) {
    const prov = await db.select().from(providers).where(eq(providers.id, finalProviderId));
    if (prov[0]?.userId !== userId) return Response.json({ error: "provider not found" }, { status: 400 });
    finalAccountId = prov[0].accountId;
  }
  const nid = crypto.randomUUID();
  await db.insert(portfolios).values({ id: nid, userId, accountId: finalAccountId, providerId: finalProviderId, name: n, type, color: colorValue ?? null, createdAt: Math.floor(Date.now() / 1000) });
  return Response.json({ id: nid });
}

async function DELETE_unwrapped(req: Request) {
  const userId = await getUserId();
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return Response.json({ error: "id required" }, { status: 400 });
  const db = getDb();
  const existing = await db.select().from(portfolios).where(eq(portfolios.id, id));
  if (existing[0]?.userId !== userId) return Response.json({ error: "not found" }, { status: 404 });
  await db.delete(holdings).where(eq(holdings.portfolioId, id));
  await db.delete(portfolios).where(eq(portfolios.id, id));
  return Response.json({ ok: true });
}

export const GET = withTelemetryFlush(GET_unwrapped);
export const POST = withTelemetryFlush(POST_unwrapped);
export const DELETE = withTelemetryFlush(DELETE_unwrapped);
