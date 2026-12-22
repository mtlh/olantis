"use client";

import { useRef, useState } from "react";
import { apiJson } from "@/lib/api-client";
import { fmtPrice } from "@/lib/format";
import { validateEntityName } from "@/lib/sidebar-tree";
import type { Account, Provider } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/sidebar/dynamic-ui";

interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  price?: number | null;
  currency?: string | null;
}

export type DirectTarget = {
  accountId?: string | null;
  providerId?: string | null;
};

export type DirectFormState = {
  symbol: string;
  name: string;
  shares: string;
  avgPrice: string;
  exchange: string;
  currentPrice: string;
  currency: string;
};

export function blankDirectForm(currency: string): DirectFormState {
  return {
    symbol: "",
    name: "",
    shares: "",
    avgPrice: "",
    exchange: "",
    currentPrice: "",
    currency: currency || "GBP",
  };
}

export function NewAccountDialog({
  open,
  onOpenChange,
  onCreateAccount,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateAccount: (name: string) => Promise<unknown>;
}) {
  const { toast } = useToast();
  const [accountName, setAccountName] = useState("");
  const [accountError, setAccountError] = useState("");
  const [saving, setSaving] = useState(false);

  const handleCreateAccount = async () => {
    const err = validateEntityName(accountName);
    if (err) {
      setAccountError(err);
      return;
    }
    setSaving(true);
    try {
      await onCreateAccount(accountName.trim());
      setAccountName("");
      onOpenChange(false);
      toast({ title: "Account created", description: accountName.trim(), variant: "success" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: "Failed to create account", description: msg, variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-900 border-white/10 text-white">
        <DialogHeader>
          <DialogTitle>New account</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="new-account-name">Account name</Label>
            <Input
              id="new-account-name"
              value={accountName}
              onChange={(e) => {
                setAccountName(e.target.value);
                setAccountError("");
              }}
              placeholder="e.g. Household, Personal"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreateAccount();
              }}
              aria-invalid={Boolean(accountError)}
              aria-describedby={accountError ? "new-account-error" : undefined}
            />
            {accountError && (
              <p id="new-account-error" className="text-xs text-red-400">
                {accountError}
              </p>
            )}
          </div>
          <p className="text-xs text-zinc-400">
            Top level — holds providers. e.g. Household, Joint.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateAccount} disabled={!accountName.trim() || saving}>
              {saving ? "Creating…" : "Create account"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RenameAccountDialog({
  account,
  onOpenChange,
  onRenameAccount,
}: {
  account: Account;
  onOpenChange: (open: boolean) => void;
  onRenameAccount?: (id: string, name: string) => Promise<void>;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(account.name);
  const [saving, setSaving] = useState(false);

  const handleRenameAccount = async () => {
    const err = validateEntityName(name);
    if (err) {
      toast({ title: err, variant: "error" });
      return;
    }
    setSaving(true);
    try {
      await onRenameAccount?.(account.id, name.trim());
      onOpenChange(false);
      toast({ title: "Account renamed", variant: "success" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: "Rename failed", description: msg, variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-900 border-white/10 text-white">
        <DialogHeader>
          <DialogTitle>Rename account</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="rename-account-name">Name</Label>
            <Input
              id="rename-account-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleRenameAccount();
              }}
              placeholder="Account name"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleRenameAccount} disabled={saving || !name.trim()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RenameProviderDialog({
  provider,
  onOpenChange,
  onRenameProvider,
}: {
  provider: Provider;
  onOpenChange: (open: boolean) => void;
  onRenameProvider?: (id: string, name: string) => Promise<void>;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(provider.name);
  const [saving, setSaving] = useState(false);

  const handleRenameProvider = async () => {
    const err = validateEntityName(name);
    if (err) {
      toast({ title: err, variant: "error" });
      return;
    }
    setSaving(true);
    try {
      await onRenameProvider?.(provider.id, name.trim());
      onOpenChange(false);
      toast({ title: "Provider renamed", variant: "success" });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: "Rename failed", description: msg, variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="bg-zinc-900 border-white/10 text-white">
        <DialogHeader>
          <DialogTitle>Rename provider</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="rename-provider-name">Name</Label>
            <Input
              id="rename-provider-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleRenameProvider} disabled={saving || !name.trim()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DirectHoldingDialog({
  open,
  onOpenChange,
  target,
  editingId,
  initialForm,
  accounts,
  providers,
  onRefresh,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: DirectTarget | null;
  editingId: string | null;
  initialForm: DirectFormState;
  accounts: Account[];
  providers: Provider[];
  onRefresh?: () => Promise<void>;
}) {
  const { toast } = useToast();
  const [form, setForm] = useState(initialForm);
  const [saving, setSaving] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [showMenu, setShowMenu] = useState(false);
  const searchTimerRef = useRef<number | null>(null);
  const searchRequestRef = useRef(0);

  const cancelPendingSearch = () => {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchRequestRef.current += 1;
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) cancelPendingSearch();
    onOpenChange(next);
  };

  const handleSymbolChange = (raw: string) => {
    const value = raw.toUpperCase();
    setForm({ ...form, symbol: value });
    cancelPendingSearch();
    const requestId = searchRequestRef.current;
    const trimmed = value.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setShowMenu(false);
      return;
    }
    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      void apiJson(`/api/search?q=${encodeURIComponent(trimmed)}`)
        .then((j) => {
          if (searchRequestRef.current !== requestId) return;
          setSearchResults(Array.isArray(j) ? j : []);
          setShowMenu(true);
        })
        .catch(() => {});
    }, 320);
  };

  const handleCreateDirectHolding = async () => {
    if (!target && !editingId) return;
    if (!form.symbol.trim() || !form.shares || !form.avgPrice) {
      toast({ title: "Fill symbol, shares & price", variant: "error" });
      return;
    }
    const isEdit = Boolean(editingId);
    const targetValues = target ?? { accountId: null, providerId: null };
    const payload: {
      symbol: string;
      name: string;
      shares: number;
      avgPrice: number;
      currentPrice: number;
      currency: string;
      exchange: string | undefined;
      purchaseDate: string;
      id?: string | null;
      accountId?: string | null;
      providerId?: string | null;
    } = {
      symbol: form.symbol.toUpperCase().trim(),
      name: form.name.trim() || form.symbol.toUpperCase().trim(),
      shares: Number(form.shares),
      avgPrice: Number(form.avgPrice),
      currentPrice: Number(form.currentPrice || form.avgPrice),
      currency: form.currency || "GBP",
      exchange: form.exchange || undefined,
      purchaseDate: new Date().toISOString().split("T")[0],
    };
    if (isEdit) payload.id = editingId;
    else {
      payload.accountId = targetValues.accountId ?? null;
      payload.providerId = targetValues.providerId ?? null;
    }
    setSaving(true);
    try {
      await apiJson("/api/holdings", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      await onRefresh?.();
      handleOpenChange(false);
      toast({
        title: isEdit ? "Stock updated" : "Stock added",
        description: form.symbol.toUpperCase(),
        variant: "success",
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      toast({ title: "Failed", description: msg, variant: "error" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="bg-zinc-900 border-white/10 text-white sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Add stock directly —{" "}
            {target?.providerId
              ? providers.find((p) => p.id === target.providerId)?.name
              : (accounts.find((a) => a.id === target?.accountId)?.name ?? "—")}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="direct-symbol">Symbol *</Label>
            <div className="relative">
              <Input
                id="direct-symbol"
                value={form.symbol}
                onChange={(e) => handleSymbolChange(e.target.value)}
                placeholder="AAPL or Apple"
                autoComplete="off"
              />
              {showMenu && searchResults.length > 0 && (
                <div className="absolute z-50 mt-1 w-full rounded-xl border border-white/10 bg-zinc-900 shadow-xl max-h-48 overflow-auto">
                  {searchResults.map((r: SearchResult) => (
                    <button
                      key={r.symbol + r.exchange}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setForm({
                          ...form,
                          symbol: r.symbol,
                          name: r.name,
                          exchange: r.exchange,
                          currentPrice: r.price ? String(r.price) : form.currentPrice,
                          currency: r.currency ?? form.currency,
                        });
                        setShowMenu(false);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-white/5 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="text-sm text-white">
                          {r.symbol} <span className="text-xs text-zinc-400">{r.exchange}</span>
                          {r.price != null && (
                            <span className="text-xs text-emerald-400 ml-1">
                              {r.currency === "GBX" || r.currency === "GBp"
                                ? `${Math.round(r.price).toLocaleString("en-GB")}p`
                                : `£${Number(r.price).toFixed(2)}`}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-400 truncate">{r.name}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="direct-name">Name</Label>
            <Input
              id="direct-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Apple Inc"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="direct-shares">Shares *</Label>
              <Input
                id="direct-shares"
                type="number"
                value={form.shares}
                onChange={(e) => setForm({ ...form, shares: e.target.value })}
                placeholder="10"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="direct-avg-price">Avg price *</Label>
              <Input
                id="direct-avg-price"
                type="number"
                value={form.avgPrice}
                onChange={(e) => setForm({ ...form, avgPrice: e.target.value })}
                placeholder="150"
              />
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-sm leading-none font-medium text-white">
              Current price <span className="text-zinc-400 font-normal">(live)</span>
            </p>
            <div className="h-10 rounded-lg bg-white/5 border border-white/10 px-3 flex items-center text-sm text-zinc-300">
              {form.currentPrice
                ? fmtPrice(Number(form.currentPrice), form.currency)
                : "— auto-filled from Yahoo"}
              <span className="ml-auto text-xs text-zinc-400">read-only</span>
            </div>
            <p className="text-xs text-zinc-400">Helps calculate gain; avg cost is what you paid</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="direct-exchange">Exchange</Label>
            <Select
              value={form.exchange || "__auto"}
              onValueChange={(v) =>
                setForm({
                  ...form,
                  exchange: (v as string) === "__auto" ? "" : (v as string),
                })
              }
            >
              <SelectTrigger id="direct-exchange">
                <span className="flex-1 text-left truncate text-sm">{form.exchange || "Auto"}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__auto">Auto</SelectItem>
                <SelectItem value="NASDAQ">NASDAQ</SelectItem>
                <SelectItem value="NYSE">NYSE</SelectItem>
                <SelectItem value="AMEX">AMEX</SelectItem>
                <SelectItem value="LSE">LSE</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => handleOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateDirectHolding}
              disabled={saving}
              className="bg-white text-black hover:bg-zinc-100"
            >
              {saving ? "Adding..." : "Add stock"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
