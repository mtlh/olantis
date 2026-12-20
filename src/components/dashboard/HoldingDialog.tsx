"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Loader2, Pencil, Plus, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { BrandIcon } from "@/components/BrandIcon";
import { DialogActions } from "@/components/shared/DialogActions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import type { Holding, Portfolio } from "@/lib/store";
import { fmtPrice, isListedSymbol, lookupQuote, todayISODate } from "@/lib/format";

type SymbolResult = {
  symbol: string;
  name: string;
  exchange: string;
  exchDisp?: string;
  price?: number | null;
  currency?: string | null;
  longname?: string;
};

type HoldingForm = {
  symbol: string;
  name: string;
  shares: string;
  avgPrice: string;
  currentPrice: string;
  purchaseDate: string;
  exchange: string;
  currency: string;
  sector: string;
};

export type HoldingFormData = {
  symbol: string;
  name: string;
  shares: number;
  avgPrice: number;
  currentPrice: number;
  currency: string;
  sector: string | null;
  purchaseDate: string;
  exchange?: string;
};

type HoldingDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  portfolio: Portfolio | null;
  holding: Holding | null;
  defaultCurrency: string;
  onSave: (holdingId: string | null, data: HoldingFormData) => Promise<void>;
};

function createInitialForm(holding: Holding | null, currency: string): HoldingForm {
  return {
    symbol: holding?.symbol ?? "",
    name: holding?.name ?? "",
    shares: holding ? String(holding.shares) : "",
    avgPrice: holding ? String(holding.avgPrice) : "",
    currentPrice: holding ? String(holding.currentPrice) : "",
    purchaseDate: holding?.purchaseDate.split("T")[0] ?? todayISODate(),
    exchange: holding?.exchange ?? "",
    currency: holding?.currency ?? currency,
    sector: holding?.sector ?? "",
  };
}

export function HoldingDialog({
  open,
  onOpenChange,
  portfolio,
  holding,
  defaultCurrency,
  onSave,
}: HoldingDialogProps) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => createInitialForm(holding, defaultCurrency));
  const [isManual, setIsManual] = useState(
    () => portfolio?.type === "manual" || (holding != null && !isListedSymbol(holding.symbol)),
  );
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteInfo, setQuoteInfo] = useState("");
  const [symbolResults, setSymbolResults] = useState<SymbolResult[]>([]);
  const [symbolSearching, setSymbolSearching] = useState(false);
  const [showSymbolMenu, setShowSymbolMenu] = useState(false);
  const [symbolIndex, setSymbolIndex] = useState(-1);

  const effectiveIsManual = portfolio?.type === "manual" || isManual;
  const updateForm = useCallback(<K extends keyof HoldingForm>(key: K, value: HoldingForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFormErrors((current) => {
      if (!(key in current)) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);

  const validationErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    const symbol = form.symbol.trim();
    const shares = Number(form.shares);
    const avgPrice = Number(form.avgPrice);
    const currentPrice = Number(form.currentPrice);

    if (!symbol) errors.symbol = effectiveIsManual ? "Name required" : "Symbol required";
    else if (effectiveIsManual && symbol.length > 40) errors.symbol = "1–40 characters";
    else if (!effectiveIsManual && !isListedSymbol(symbol)) errors.symbol = "Invalid symbol";

    if (!Number.isFinite(shares) || shares <= 0) errors.shares = "Shares must be > 0";
    if (!Number.isFinite(avgPrice) || avgPrice <= 0) errors.avgPrice = "Price must be > 0";
    if (form.currentPrice && (!Number.isFinite(currentPrice) || currentPrice <= 0))
      errors.currentPrice = "Must be > 0";
    if (!form.purchaseDate) errors.purchaseDate = "Date required";

    return errors;
  }, [effectiveIsManual, form]);

  useEffect(() => {
    const query = form.symbol.trim();
    if (!open || query.length < 2 || holding || effectiveIsManual) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSymbolSearching(true);
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const data: unknown = response.ok ? await response.json() : [];
        if (!cancelled) {
          const results = Array.isArray(data) ? (data as SymbolResult[]) : [];
          setSymbolResults(results);
          setSymbolIndex(-1);
          setShowSymbolMenu(results.length > 0);
        }
      } catch {
        if (!cancelled) {
          setSymbolResults([]);
          setSymbolIndex(-1);
        }
      } finally {
        if (!cancelled) setSymbolSearching(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [effectiveIsManual, form.symbol, holding, open]);

  const fetchQuote = async (symbol: string, exchange = form.exchange) => {
    const ticker = symbol.trim();
    if (!ticker) return;

    setQuoteLoading(true);
    setQuoteInfo("");
    try {
      const response = await fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbols: [{ symbol: ticker, exchange: exchange || undefined }] }),
      });
      if (!response.ok) throw new Error("Quote lookup failed");
      const data: unknown = await response.json();
      const quote =
        data && typeof data === "object"
          ? lookupQuote(
              data as Record<string, { price?: number; currency?: string }>,
              ticker,
              exchange || undefined,
            )
          : undefined;

      if (quote?.price) {
        updateForm("currentPrice", String(quote.price));
        updateForm("currency", quote.currency ?? form.currency);
        setQuoteInfo(`Live: ${fmtPrice(quote.price, quote.currency)} • ${quote.currency ?? ""}`);
      } else {
        setQuoteInfo("No live price found — enter manually");
      }
    } catch {
      setQuoteInfo("Quote lookup failed");
    } finally {
      setQuoteLoading(false);
    }
  };

  const selectSearchResult = (result: SymbolResult) => {
    const nextSymbol = result.symbol.toUpperCase();
    updateForm("symbol", nextSymbol);
    updateForm("name", result.name);
    updateForm("exchange", result.exchange || form.exchange);
    if (result.price != null) updateForm("currentPrice", String(result.price));
    if (result.currency) updateForm("currency", result.currency);
    setShowSymbolMenu(false);
    setSymbolResults([]);
    setSymbolIndex(-1);

    if (result.price != null) {
      setQuoteInfo(
        `Yahoo: ${fmtPrice(result.price, result.currency)} • ${result.exchDisp ?? result.exchange}`,
      );
    } else if (result.symbol) {
      void fetchQuote(result.symbol, result.exchange || form.exchange);
    }
  };

  const inputIdForField = (field: string) => {
    if (field === "symbol") return effectiveIsManual ? "holding-name" : "holding-symbol";
    if (field === "shares") return "holding-shares";
    if (field === "avgPrice") return "holding-avg-price";
    if (field === "currentPrice") return "holding-current-price";
    if (field === "purchaseDate") return "holding-purchase-date";
    return null;
  };
  const focusFirstError = (errors: Record<string, string>) => {
    const firstField = Object.keys(errors)[0];
    if (!firstField) return;
    document.getElementById(inputIdForField(firstField) ?? "")?.focus();
  };
  const fieldErrorId = (field: string) => `holding-error-${field.toLowerCase()}`;

  const submit = async () => {
    if (Object.keys(validationErrors).length > 0) {
      setFormErrors(validationErrors);
      focusFirstError(validationErrors);
      return;
    }
    // A direct holding (no portfolio) can still be edited in place; only
    // creating a new holding needs a portfolio to add it to.
    if (!portfolio && !holding) return;

    const symbol = form.symbol.trim().toUpperCase();
    const isDuplicate =
      !holding &&
      (portfolio?.holdings.some((item) => item.symbol.toUpperCase() === symbol) ?? false);
    if (isDuplicate) {
      const duplicateErrors = { symbol: "Already in this portfolio" };
      setFormErrors(duplicateErrors);
      focusFirstError(duplicateErrors);
      return;
    }

    setSaving(true);
    try {
      await onSave(holding?.id ?? null, {
        symbol,
        name: form.name.trim() || symbol,
        shares: Number(form.shares),
        avgPrice: Number(form.avgPrice),
        currentPrice: Number(form.currentPrice || form.avgPrice),
        currency: form.currency || "GBP",
        sector: form.sector.trim() || null,
        purchaseDate: form.purchaseDate,
        exchange: form.exchange || undefined,
      });
      toast({
        title: holding ? "Holding updated" : "Holding added",
        description: symbol,
        variant: "success",
      });
      onOpenChange(false);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      toast({ title: "Save failed", description: message, variant: "error" });
      setFormErrors((current) => ({ ...current, symbol: message }));
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (field: string) =>
    formErrors[field] ? (
      <p id={fieldErrorId(field)} role="alert" className="text-xs text-red-400">
        {formErrors[field]}
      </p>
    ) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-900 border-white/10 text-white sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {holding ? <Pencil className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {holding ? "Edit holding" : "Add holding"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {portfolio?.type === "live" && (
            <div
              role="group"
              aria-label="Holding type"
              className="flex gap-1 p-1 rounded-lg bg-white/5 border border-white/10"
            >
              <Button
                type="button"
                variant={!effectiveIsManual ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={!effectiveIsManual}
                className="flex-1 h-7 text-xs"
                onClick={() => setIsManual(false)}
              >
                Listed
              </Button>
              <Button
                type="button"
                variant={effectiveIsManual ? "secondary" : "ghost"}
                size="sm"
                aria-pressed={effectiveIsManual}
                className="flex-1 h-7 text-xs"
                onClick={() => {
                  setIsManual(true);
                  setSymbolResults([]);
                  setSymbolIndex(-1);
                  setShowSymbolMenu(false);
                  setSymbolSearching(false);
                }}
              >
                Cash / Manual
              </Button>
            </div>
          )}

          {effectiveIsManual ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="holding-name">Holding name *</Label>
                <Input
                  id="holding-name"
                  placeholder="e.g. Cash, Workplace Pension, Property"
                  value={form.symbol}
                  onChange={(event) => updateForm("symbol", event.target.value)}
                  aria-invalid={Boolean(formErrors.symbol)}
                  aria-describedby={formErrors.symbol ? fieldErrorId("symbol") : undefined}
                  className={formErrors.symbol ? "border-red-500/50" : ""}
                />
                {fieldError("symbol")}
                <p className="text-xs text-zinc-400">
                  Manual — free-form, counts toward totals &amp; charts. No ticker lookup.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="holding-description">Description (optional)</Label>
                <Input
                  id="holding-description"
                  placeholder="e.g. Uninvested cash, Barclays savings"
                  value={form.name}
                  onChange={(event) => updateForm("name", event.target.value)}
                />
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
                <div className="space-y-1.5 relative">
                  <Label htmlFor="holding-symbol">Symbol *</Label>
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <Input
                        id="holding-symbol"
                        placeholder="AAPL or Apple"
                        value={form.symbol}
                        onChange={(event) => {
                          updateForm("symbol", event.target.value.toUpperCase());
                          setSymbolResults([]);
                          setSymbolIndex(-1);
                          setShowSymbolMenu(false);
                          setSymbolSearching(false);
                        }}
                        onFocus={() => {
                          if (symbolResults.length) setShowSymbolMenu(true);
                        }}
                        onBlur={() => window.setTimeout(() => setShowSymbolMenu(false), 180)}
                        onKeyDown={(event) => {
                          if (symbolResults.length === 0) return;
                          if (event.key === "ArrowDown") {
                            event.preventDefault();
                            if (!showSymbolMenu) {
                              setShowSymbolMenu(true);
                              setSymbolIndex(0);
                              return;
                            }
                            setSymbolIndex((index) => (index + 1) % symbolResults.length);
                          } else if (event.key === "ArrowUp") {
                            if (!showSymbolMenu) return;
                            event.preventDefault();
                            setSymbolIndex((index) =>
                              index <= 0 ? symbolResults.length - 1 : index - 1,
                            );
                          } else if (event.key === "Enter" && showSymbolMenu && symbolIndex >= 0) {
                            const chosen = symbolResults.at(symbolIndex);
                            if (chosen) {
                              event.preventDefault();
                              selectSearchResult(chosen);
                            }
                          } else if (event.key === "Escape" && showSymbolMenu) {
                            event.preventDefault();
                            setShowSymbolMenu(false);
                            setSymbolIndex(-1);
                          }
                        }}
                        role="combobox"
                        aria-expanded={showSymbolMenu && symbolResults.length > 0}
                        aria-autocomplete="list"
                        aria-controls={
                          showSymbolMenu && symbolResults.length > 0
                            ? "holding-symbol-suggestions"
                            : undefined
                        }
                        aria-activedescendant={
                          showSymbolMenu && symbolIndex >= 0 && symbolIndex < symbolResults.length
                            ? `holding-symbol-option-${symbolIndex}`
                            : undefined
                        }
                        aria-invalid={Boolean(formErrors.symbol)}
                        aria-describedby={formErrors.symbol ? fieldErrorId("symbol") : undefined}
                        className={formErrors.symbol ? "border-red-500/50" : ""}
                        autoComplete="off"
                      />
                      {showSymbolMenu && symbolResults.length > 0 && (
                        <div
                          id="holding-symbol-suggestions"
                          role="listbox"
                          aria-label="Symbol suggestions"
                          className="absolute z-50 mt-1 w-[min(25rem,calc(100vw-4rem))] rounded-xl border border-white/10 bg-zinc-900 shadow-xl overflow-hidden max-h-64 overflow-auto"
                        >
                          {symbolResults.map((result, index) => (
                            <button
                              key={`${result.symbol}:${result.exchange}`}
                              id={`holding-symbol-option-${index}`}
                              type="button"
                              role="option"
                              aria-selected={index === symbolIndex}
                              tabIndex={-1}
                              onMouseEnter={() => setSymbolIndex(index)}
                              onMouseDown={(event) => {
                                event.preventDefault();
                                selectSearchResult(result);
                              }}
                              className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 border-b border-white/[0.04] last:border-0 ${index === symbolIndex ? "bg-white/[0.07]" : "hover:bg-white/5"}`}
                            >
                              <BrandIcon
                                symbol={result.symbol}
                                name={result.name}
                                exchange={result.exchange}
                                currency={result.currency}
                                size={24}
                              />
                              <span className="min-w-0">
                                <span className="text-sm font-medium text-white flex items-center gap-2">
                                  {result.symbol}
                                  <Badge
                                    variant="outline"
                                    className="border-white/10 text-[10px] text-zinc-400"
                                  >
                                    {result.exchange || (result.exchDisp ?? "—")}
                                  </Badge>
                                  {result.price != null && (
                                    <span className="text-xs text-emerald-400">
                                      {fmtPrice(result.price, result.currency)}
                                    </span>
                                  )}
                                </span>
                                <span className="block text-xs text-zinc-400 truncate">
                                  {result.name}
                                </span>
                              </span>
                              <Plus className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                            </button>
                          ))}
                          {symbolSearching && (
                            <div className="px-3 py-2 text-xs text-zinc-400 flex items-center gap-2">
                              <Loader2 className="w-3 h-3 animate-spin" /> Searching Yahoo…
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="shrink-0 bg-white/5 border-white/10"
                      onClick={() => void fetchQuote(form.symbol)}
                      disabled={quoteLoading || !form.symbol.trim()}
                      title="Fetch live price for this exchange"
                    >
                      {quoteLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                  {fieldError("symbol")}
                  {quoteInfo && <p className="text-xs text-zinc-400">{quoteInfo}</p>}
                  {!holding && (
                    <p className="text-xs text-zinc-400">
                      Type symbol or company name — Yahoo search
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="holding-exchange">Exchange</Label>
                  <Select
                    value={form.exchange || "__auto"}
                    onValueChange={(value) =>
                      updateForm("exchange", value === "__auto" ? "" : (value ?? ""))
                    }
                  >
                    <SelectTrigger
                      id="holding-exchange"
                      className="h-10 bg-white/5 border-white/10"
                    >
                      <span className="flex-1 text-left truncate text-sm">
                        {form.exchange || "Auto"}
                      </span>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__auto">Auto — from symbol/search</SelectItem>
                      <SelectItem value="NASDAQ">NASDAQ</SelectItem>
                      <SelectItem value="NYSE">NYSE</SelectItem>
                      <SelectItem value="AMEX">AMEX</SelectItem>
                      <SelectItem value="LSE">LSE (London)</SelectItem>
                      <SelectItem value="NYSEARCA">NYSEARCA</SelectItem>
                      <SelectItem value="OTC">OTC</SelectItem>
                      <SelectItem value="EPA">EPA (Paris)</SelectItem>
                      <SelectItem value="XETRA">XETRA</SelectItem>
                      <SelectItem value="TSE">TSE (Tokyo)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-zinc-400">Mapped to Yahoo: LSE → .L</p>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="holding-display-name">Name</Label>
                <Input
                  id="holding-display-name"
                  placeholder="Apple Inc — auto-filled from Yahoo"
                  value={form.name}
                  onChange={(event) => updateForm("name", event.target.value)}
                />
              </div>
            </>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="holding-sector">Sector / asset class</Label>
            <Input
              id="holding-sector"
              placeholder="e.g. Technology, Cash, Bonds, Property"
              maxLength={48}
              value={form.sector}
              onChange={(event) => updateForm("sector", event.target.value)}
            />
            <p className="text-xs text-zinc-400">
              Used to group this position in sector allocation.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="holding-shares">
                {effectiveIsManual ? "Amount (£) *" : "Shares *"}
              </Label>
              <Input
                id="holding-shares"
                type="number"
                min="0"
                step="any"
                placeholder={effectiveIsManual ? "5000" : "10"}
                value={form.shares}
                onChange={(event) => updateForm("shares", event.target.value)}
                aria-invalid={Boolean(formErrors.shares)}
                aria-describedby={formErrors.shares ? fieldErrorId("shares") : undefined}
                className={formErrors.shares ? "border-red-500/50" : ""}
              />
              {fieldError("shares")}
              {effectiveIsManual && (
                <p className="text-xs text-zinc-400">Tip: use 1 share × price = total for cash</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="holding-avg-price">
                {effectiveIsManual ? "Price (per unit) *" : "Avg price (cost) *"}
              </Label>
              <Input
                id="holding-avg-price"
                type="number"
                min="0"
                step="any"
                placeholder={effectiveIsManual ? "1.00" : "150.00"}
                value={form.avgPrice}
                onChange={(event) => updateForm("avgPrice", event.target.value)}
                aria-invalid={Boolean(formErrors.avgPrice)}
                aria-describedby={formErrors.avgPrice ? fieldErrorId("avgPrice") : undefined}
                className={formErrors.avgPrice ? "border-red-500/50" : ""}
              />
              {fieldError("avgPrice")}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <div className="space-y-1.5">
              {effectiveIsManual ? (
                <Label htmlFor="holding-current-price">Current price *</Label>
              ) : (
                <p className="text-sm leading-none font-medium text-white">
                  Current price <span className="text-zinc-400 font-normal">(live)</span>
                </p>
              )}
              {effectiveIsManual ? (
                <Input
                  id="holding-current-price"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="1.00"
                  value={form.currentPrice}
                  onChange={(event) => updateForm("currentPrice", event.target.value)}
                  aria-invalid={Boolean(formErrors.currentPrice)}
                  aria-describedby={
                    formErrors.currentPrice ? fieldErrorId("currentPrice") : undefined
                  }
                  className={formErrors.currentPrice ? "border-red-500/50" : ""}
                />
              ) : (
                <div className="h-10 rounded-lg bg-white/5 border border-white/10 px-3 flex items-center text-sm text-zinc-300">
                  {form.currentPrice ? fmtPrice(Number(form.currentPrice), form.currency) : "—"}
                  <span className="ml-auto text-xs text-zinc-400">read-only</span>
                </div>
              )}
              {fieldError("currentPrice")}
              <p className="text-xs text-zinc-400">
                {effectiveIsManual
                  ? "Keep equal to avg for cash"
                  : "Auto-filled from Yahoo; avg cost is what you paid"}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="holding-purchase-date">Purchase date</Label>
              <Input
                id="holding-purchase-date"
                type="date"
                value={form.purchaseDate}
                max={todayISODate()}
                onChange={(event) => updateForm("purchaseDate", event.target.value)}
                aria-invalid={Boolean(formErrors.purchaseDate)}
                aria-describedby={
                  formErrors.purchaseDate ? fieldErrorId("purchaseDate") : undefined
                }
                className={formErrors.purchaseDate ? "border-red-500/50" : ""}
              />
              {fieldError("purchaseDate")}
            </div>
          </div>

          {portfolio && (
            <div className="flex gap-2 p-2.5 rounded-lg bg-white/5 border border-white/10 text-xs text-zinc-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {effectiveIsManual
                ? "Manual holdings are excluded from price refresh and count toward portfolio value and charts."
                : "Live prices refresh automatically once a day at 06:00 UTC."}
            </div>
          )}
        </div>

        <DialogActions
          onCancel={() => onOpenChange(false)}
          onSubmit={() => void submit()}
          submitLabel="Save"
          submitIcon={<Check className="w-4 h-4" />}
          disabled={!portfolio && !holding}
          saving={saving}
        />
      </DialogContent>
    </Dialog>
  );
}
