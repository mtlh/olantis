"use client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { FolderPlus, Minus, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTransactions, useSettings, type Holding, type Transaction } from "@/lib/store";
import {
  fmtGBP,
  fmtPrice,
  fmtRelative,
  holdingCostGBP,
  holdingCurrency,
  holdingValueGBP,
  isListedSymbol,
  isLiveHolding,
  chartDateLabel,
  filterByRange,
  isoDateOf,
  lookupQuote,
  pctChange,
  plural,
  todayISODate,
} from "@/lib/format";
import {
  ChartRangeSelector,
  type ChartRange,
} from "@/components/dashboard/shared/ChartRangeSelector";
import { BrandIcon } from "@/components/BrandIcon";
import {
  ValueTimeChart,
  type ValueTimeChartDot,
  type ValueTimeChartRow,
} from "@/components/dashboard/ValueTimeChart";
import { buildReturnChartRows, type ReturnPoint } from "@/lib/returns";
import { EmptyState } from "@/components/shared/EmptyState";
import { HoldingKindBadge } from "@/components/shared/HoldingKindBadge";
import { SummaryHeader } from "@/components/shared/SummaryHeader";
import { GainChip, PortfolioWeightRing } from "@/components/shared/HoldingSummaryExtras";
import { SignedValue } from "@/components/shared/SignedValue";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { TradeRow } from "@/components/shared/TradeRow";

type PriceRow = { date: string; price: number };
type QuoteInfo = { price: number; previousClose?: number; marketTime?: number };

function shortDate(iso: string, locale: string) {
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(locale, { day: "numeric", month: "short" });
}

function ChartPlaceholder({
  title,
  range,
  onRangeChange,
  message,
  detail,
  icon,
  className = "",
}: {
  title: string;
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
  message: string;
  detail?: string;
  icon?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel flex flex-col ${className}`}>
      <div className="flex flex-row items-center justify-between gap-3 p-4">
        <h2 className="text-sm font-medium text-white">{title}</h2>
        <ChartRangeSelector range={range} onRangeChange={onRangeChange} segmented />
      </div>
      <div className="grid min-h-[420px] flex-1 place-items-center px-6 pb-6 text-center">
        <div>
          {icon}
          <p className="text-sm text-zinc-400">{message}</p>
          {detail && <p className="mt-1 text-xs text-zinc-400">{detail}</p>}
        </div>
      </div>
    </section>
  );
}

export function StockDetail({
  holding,
  portfolioId,
  portfolioType,
  portfolioValue,
  portfolioName,
  color,
  onBuy,
  onSell,
  onAddToPortfolio,
  onEdit,
  onDelete,
}: {
  holding: Holding;
  portfolioId?: string | null;
  portfolioType?: "live" | "manual" | null;
  portfolioValue: number;
  portfolioName?: string;
  color: string;
  onBuy?: () => void;
  onSell?: () => void;
  onAddToPortfolio?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const { settings } = useSettings();
  // Derived rather than synced: the preference is the fallback and a manual pick
  // is an override, so no effect has to write range when settings load.
  const [rangeOverride, setRangeOverride] = useState<ChartRange | null>(null);
  const range: ChartRange = rangeOverride ?? settings.defaultRange;
  // Stable so the memoised chart does not re-render on unrelated state changes
  // (price fetch settling, trades loading, …).
  const pickRange = useCallback((r: ChartRange) => {
    setRangeOverride(r);
  }, []);
  const isListed = isListedSymbol(holding.symbol);
  const [prices, setPrices] = useState<PriceRow[] | null>(null);
  // undefined while the quote request is in flight, null when unavailable.
  const [quote, setQuote] = useState<QuoteInfo | null | undefined>(undefined);
  const [snapSeriesFull, setSnapSeries] = useState<PriceRow[] | null>(null);
  const [snapReturns, setSnapReturns] = useState<ReturnPoint[] | null>(null);
  const { transactions } = useTransactions(
    portfolioId ?? null,
    portfolioId ? holding.symbol : null,
    portfolioId ? null : holding.id,
  );

  // Reset chart state whenever the holding changes — otherwise the previous
  // symbol's series is shown under the new one until the fetch lands. Done as
  // render-time state adjustment (React's "derive state from props" pattern)
  // rather than in an effect, which would cascade an extra render.
  const [prevHoldingId, setPrevHoldingId] = useState(holding.id);
  if (prevHoldingId !== holding.id) {
    setPrevHoldingId(holding.id);
    setPrices(null);
    setQuote(undefined);
    setSnapSeries(null);
    setSnapReturns(null);
  }

  useEffect(() => {
    let cancel = false;
    // Never paint a cached series: a demo tenant can be repaired server-side
    // between two opens, and a stale response would swap the full history back
    // to the single day it replaced.
    fetch(`/api/snapshots?holdingId=${encodeURIComponent(holding.id)}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const j = await r.json();
        const rows = (j.byHolding?.[holding.id]?.data ?? []) as Array<{
          date: string;
          value: number;
        }>;
        const series = (j.returns?.byHolding?.[holding.id] ?? []) as ReturnPoint[];
        if (!cancel) {
          setSnapSeries(rows.map((p) => ({ date: p.date, price: p.value })));
          setSnapReturns(series);
        }
      })
      .catch(() => {
        if (!cancel) {
          setSnapSeries([]);
          setSnapReturns([]);
        }
      });
    return () => {
      cancel = true;
    };
  }, [holding.id]);

  useEffect(() => {
    if (!isListed) return;
    let cancel = false;
    const params = new URLSearchParams({ symbol: holding.symbol, withPreviousClose: "1" });
    if (holding.exchange) params.set("exchange", holding.exchange);
    fetch(`/api/quote?${params.toString()}`)
      .then(async (r) => (r.ok ? ((await r.json()) as unknown) : null))
      .then((body) => {
        if (cancel) return;
        if (!body || typeof body !== "object") {
          setQuote(null);
          return;
        }
        const hit = lookupQuote(
          body as Record<
            string,
            { price?: number; previousClose?: number; marketTime?: number } | undefined
          >,
          holding.symbol,
          holding.exchange,
        );
        if (hit && typeof hit.price === "number" && Number.isFinite(hit.price)) {
          setQuote({
            price: hit.price,
            previousClose:
              typeof hit.previousClose === "number" && Number.isFinite(hit.previousClose)
                ? hit.previousClose
                : undefined,
            marketTime:
              typeof hit.marketTime === "number" && Number.isFinite(hit.marketTime)
                ? hit.marketTime
                : undefined,
          });
        } else {
          setQuote(null);
        }
      })
      .catch(() => {
        if (!cancel) setQuote(null);
      });
    fetch(
      `/api/chart?symbol=${encodeURIComponent(holding.symbol)}&exchange=${encodeURIComponent(holding.exchange ?? "")}&range=${range}`,
    )
      .then(async (r) => {
        const chart = r.ok ? ((await r.json()).chart as PriceRow[]) : [];
        if (!cancel) setPrices(chart);
      })
      .catch(() => {
        if (!cancel) setPrices([]);
      });
    return () => {
      cancel = true;
    };
  }, [isListed, holding.symbol, holding.exchange, range]);

  const snapshotLoading = snapSeriesFull === null;
  const hasValueSeries = (snapSeriesFull?.length ?? 0) >= 2;
  const snapSeries = useMemo(
    () => (hasValueSeries ? filterByRange(snapSeriesFull ?? [], range) : null),
    [hasValueSeries, snapSeriesFull, range],
  );
  const chartRows = useMemo<ValueTimeChartRow[]>(() => {
    const series = hasValueSeries ? (snapSeries ?? []) : (prices ?? []);
    return series.map((point) => ({
      date: chartDateLabel(point.date),
      dateISO: point.date,
      total: point.price,
    }));
  }, [hasValueSeries, snapSeries, prices]);
  const returnData = useMemo<ValueTimeChartRow[]>(() => {
    if (!hasValueSeries || !snapReturns?.length) return [];
    return buildReturnChartRows([{ key: "total", data: snapReturns }], range).flatMap((row) =>
      typeof row.total === "number" ? [{ ...row, total: row.total }] : [],
    );
  }, [hasValueSeries, range, snapReturns]);
  const loading = !hasValueSeries && isListed && prices === null;

  const dots = useMemo<ValueTimeChartDot[]>(() => {
    if (!chartRows.length) return [];
    const map = new Map(chartRows.map((row) => [row.date, row.total]));
    return transactions
      .map((t: Transaction) => {
        const key = chartDateLabel(t.date);
        const y = map.get(key);
        if (y == null) return null;
        return { x: key, y, type: t.type, date: t.date, symbol: t.symbol };
      })
      .filter((x): x is ValueTimeChartDot => x !== null);
  }, [chartRows, transactions]);

  const val = holdingValueGBP(holding, settings.fxRates);
  const cost = holdingCostGBP(holding, settings.fxRates);
  const currency = holdingCurrency(holding);
  const gain = val - cost;
  const pct = pctChange(gain, cost);
  const weightPct = portfolioValue > 0 ? (val / portfolioValue) * 100 : null;
  const latestMarketMove = (() => {
    if (quote === undefined) return null;
    if (quote?.previousClose != null && quote.previousClose > 0) {
      const date =
        quote.marketTime != null ? isoDateOf(new Date(quote.marketTime * 1000)) : todayISODate();
      const current = holding.currentPrice > 0 ? holding.currentPrice : quote.price;
      return {
        amount: current - quote.previousClose,
        percent: (current / quote.previousClose - 1) * 100,
        date,
      };
    }
    const last = prices?.at(-1);
    const prev = prices?.at(-2);
    if (!last || !prev || prev.price <= 0) return null;
    return {
      amount: last.price - prev.price,
      percent: (last.price / prev.price - 1) * 100,
      date: last.date,
    };
  })();
  const isManual = !isListed;
  const live = isLiveHolding(holding, portfolioType);
  const chartTitle = hasValueSeries ? "Value over time" : "Market price";

  return (
    <>
      <PageHeader
        icon={
          <BrandIcon
            symbol={holding.symbol}
            name={holding.name}
            exchange={holding.exchange}
            currency={holding.currency}
            size={28}
            shape="circle"
          />
        }
        title={holding.name}
        description={
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <span>{holding.symbol}</span>
            <HoldingKindBadge manual={!live} className="px-2 py-0.5" />
            {holding.exchange && (
              <span className="rounded-full border border-white/[0.08] px-2 py-0.5 text-[11px] text-zinc-400">
                {holding.exchange}
              </span>
            )}
            {portfolioName && (
              <span className="rounded-full border border-white/[0.08] px-2 py-0.5 text-[11px] text-zinc-400">
                {portfolioName}
              </span>
            )}
          </div>
        }
        actions={
          <>
            {onBuy && onSell && (
              <>
                <Button
                  size="sm"
                  className="rounded-full bg-white px-3.5 text-black hover:bg-zinc-200"
                  onClick={onBuy}
                >
                  <Plus className="h-3.5 w-3.5" /> Buy
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="rounded-full px-3 text-zinc-400 hover:bg-white/[0.05] hover:text-white"
                  onClick={onSell}
                >
                  <Minus className="h-3.5 w-3.5" /> Sell
                </Button>
              </>
            )}
            {!portfolioId && onAddToPortfolio && (
              <Button
                variant="ghost"
                size="sm"
                className="rounded-full px-3 text-zinc-400 hover:bg-white/[0.05] hover:text-white"
                onClick={onAddToPortfolio}
                title="Move this holding into a portfolio"
              >
                <FolderPlus className="h-3.5 w-3.5" /> Add to portfolio
              </Button>
            )}
            {(onBuy ?? onSell ?? onEdit ?? onDelete) && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-full text-zinc-400 hover:bg-white/[0.05] hover:text-white data-[popup-open]:bg-white/10 data-[popup-open]:text-white"
                      aria-label={`Actions for ${holding.symbol}`}
                      title="Actions"
                    />
                  }
                >
                  <Pencil className="h-3.5 w-3.5" />
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  side="bottom"
                  className="min-w-40 border-white/10 bg-zinc-900 text-white"
                >
                  {onBuy && (
                    <DropdownMenuItem onClick={onBuy}>
                      <Plus className="h-3.5 w-3.5" />
                      Buy / DCA
                    </DropdownMenuItem>
                  )}
                  {onSell && (
                    <DropdownMenuItem onClick={onSell}>
                      <Minus className="h-3.5 w-3.5" />
                      Sell
                    </DropdownMenuItem>
                  )}
                  {onEdit && (
                    <DropdownMenuItem onClick={onEdit}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit holding
                    </DropdownMenuItem>
                  )}
                  {onDelete && (onBuy ?? onSell ?? onEdit) && (
                    <DropdownMenuSeparator className="bg-white/10" />
                  )}
                  {onDelete && (
                    <DropdownMenuItem variant="destructive" onClick={onDelete}>
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />

      <SummaryHeader
        ariaLabel="Holding summary"
        layout="ledger"
        label="Value"
        value={fmtGBP(val)}
        valueAddon={
          <>
            {weightPct != null && (
              <PortfolioWeightRing
                value={val}
                portfolioValue={portfolioValue}
                weightPct={weightPct}
              />
            )}
            <GainChip value={val} cost={cost} gain={gain} pct={pct} />
          </>
        }
        sub={
          <>
            Cost basis <span className="text-zinc-300 tabular-nums">{fmtGBP(cost)}</span>
          </>
        }
        metrics={[
          {
            label: "Price",
            value: fmtPrice(holding.currentPrice, currency),
            sub: `${currency} · updated ${fmtRelative(holding.lastRefreshedAt, settings.dateFormat)}`,
          },
          {
            label: "Shares",
            value: holding.shares,
            sub: `Avg ${fmtPrice(holding.avgPrice, currency)}`,
          },
          {
            label: "Latest move",
            value: latestMarketMove
              ? `${latestMarketMove.amount >= 0 ? "+" : "−"}${fmtPrice(Math.abs(latestMarketMove.amount), currency)}`
              : "—",
            sub: latestMarketMove ? (
              <>
                <SignedValue value={latestMarketMove.percent} format="pct" /> ·{" "}
                {shortDate(latestMarketMove.date, settings.dateFormat)}
              </>
            ) : (
              "No recent quote history"
            ),
          },
        ]}
      />

      <div className="flex flex-col gap-6">
        {snapshotLoading ? (
          <ChartPlaceholder
            title="Value over time"
            range={range}
            onRangeChange={pickRange}
            message="Loading value history…"
          />
        ) : isManual && !hasValueSeries ? (
          <ChartPlaceholder
            title={chartTitle}
            range={range}
            onRangeChange={pickRange}
            icon={<Wallet className="mx-auto mb-2 h-7 w-7 text-zinc-400" />}
            message="Manual holding — no market price history"
            detail="Value is tracked on the portfolio chart."
          />
        ) : loading ? (
          <ChartPlaceholder
            title={chartTitle}
            range={range}
            onRangeChange={pickRange}
            message="Loading price history…"
          />
        ) : chartRows.length === 0 ? (
          <ChartPlaceholder
            title={chartTitle}
            range={range}
            onRangeChange={pickRange}
            message={`No price data available for ${holding.symbol}.`}
          />
        ) : (
          <ValueTimeChart
            data={chartRows}
            returnData={returnData}
            defaultMode="value"
            title={chartTitle}
            range={range}
            onRangeChange={pickRange}
            color={color}
            totalName={hasValueSeries ? "Value" : `${holding.symbol} price`}
            currency={hasValueSeries ? undefined : currency}
            dots={dots}
            showTradeMarkers={settings.showTradeMarkers}
            surface="panel"
            heightClassName="h-[320px] sm:h-[420px]"
          />
        )}

        <section aria-labelledby="holding-trades-heading" className="min-w-0">
          <SectionHeading
            id="holding-trades-heading"
            title="Trades"
            meta={
              transactions.length ? `${plural(transactions.length, "trade")} recorded` : "None yet"
            }
            divider
            spacing="tight"
          />
          {transactions.length === 0 ? (
            <EmptyState
              bordered="top"
              size="sm"
              className="border-b border-white/[0.06]"
              title="Buy or sell this holding to start a trade history."
            />
          ) : (
            <div className="max-h-[360px] divide-y divide-white/[0.05] overflow-auto">
              {transactions.slice(0, 50).map((t) => (
                <TradeRow
                  key={t.id}
                  type={t.type}
                  shares={t.shares}
                  price={Number(t.price)}
                  date={t.date}
                  dateFormat={settings.dateFormat}
                  currency={currency}
                  showSymbol={false}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
