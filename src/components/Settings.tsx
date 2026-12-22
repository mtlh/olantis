"use client";
import {
  useAccounts,
  useProviders,
  usePortfolios,
  useHoldings,
  useSettings,
  type AppSettings,
} from "@/lib/store";
import { useMemo, useState, type ReactNode } from "react";
import { apiFetch, apiJson } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ColorWheel } from "@/components/ui/color-wheel";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";
import {
  Building2,
  Briefcase,
  Folder,
  FolderOpen,
  Trash2,
  Download,
  Upload,
  ChevronDown,
  Info,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import {
  tintColor,
  resolveAccountColor,
  resolvePortfolioColor,
  resolveProviderColor,
} from "@/lib/colors";
import {
  MAX_PALETTE_COLORS,
  addPaletteColor,
  colorLabel,
  isDefaultPalette,
  removePaletteColor,
  resetPalette,
  updatePaletteColor,
  usePalette,
} from "@/lib/palette";
import { ENTITY_ICON_OPTIONS } from "@/lib/entity-icons";
import { EntityIcon } from "@/components/EntityIcon";
import { BrandIcon } from "@/components/BrandIcon";
import {
  ChartRangeSelector,
  type ChartRange,
} from "@/components/dashboard/shared/ChartRangeSelector";
import { AllocationCard } from "@/components/dashboard/shared/AllocationCard";
import { usePortfolioAllocation } from "@/components/dashboard/usePortfolioAllocation";
import { Metric, MetricStrip } from "@/components/shared/MetricStrip";
import { PageHeader } from "@/components/shared/PageHeader";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { SegmentedControl } from "@/components/shared/SegmentedControl";
import { sortedByOrder } from "@/lib/utils";
import { pluralWord } from "@/lib/format";
import { HEX_COLOR } from "@/lib/validation";

interface SettingsState {
  currency: string;
  dateFormat: string;
  defaultRange: AppSettings["defaultRange"];
  showTradeMarkers: number;
  showCustomDashboards: number;
}

const ROW_HINT = "mt-0.5 text-[11px] text-zinc-400";
const FIELD = "w-full border-white/[0.08] bg-white/[0.03]";
const ACTION = "justify-start rounded-full text-zinc-300 sm:justify-center";

function parseCsv(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  if (quoted) throw new Error("CSV contains an unclosed quoted field");
  return rows;
}

function Swatch({
  color,
  active,
  onClick,
}: {
  color: string;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={Boolean(active)}
      aria-label={`Use colour ${color}`}
      className={`h-7 w-7 rounded-full border-2 transition-all ${active ? "scale-110 border-white" : "border-white/10 hover:border-white/30"}`}
      style={{ background: color }}
    />
  );
}

const ICON_TILE =
  "grid size-8 shrink-0 place-items-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30";

/**
 * Icon grid for one account/provider. The first tile is the default (folder or
 * fetched brand mark); choosing it clears the override.
 */
function IconGrid({
  value,
  color,
  fallback,
  fallbackLabel,
  onChange,
}: {
  value: string | null;
  color: string;
  fallback: ReactNode;
  fallbackLabel: string;
  onChange: (icon: string | null) => void;
}) {
  const tile = (active: boolean) =>
    `${ICON_TILE} ${active ? "border-white/30 bg-white/[0.12]" : "border-white/[0.06] bg-white/[0.02] hover:border-white/20"}`;
  return (
    <div
      role="group"
      aria-label="Choose an icon"
      className="mt-2.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.06] bg-black/25 p-2"
    >
      <button
        type="button"
        aria-pressed={!value}
        aria-label={`Use the default ${fallbackLabel}`}
        title={`Default ${fallbackLabel}`}
        onClick={() => onChange(null)}
        className={`${tile(!value)} text-zinc-400`}
      >
        {fallback}
      </button>
      {ENTITY_ICON_OPTIONS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          aria-label={label}
          title={label}
          onClick={() => onChange(id)}
          className={`${tile(value === id)} ${value === id ? "" : "text-zinc-400 hover:text-zinc-200"}`}
        >
          <EntityIcon icon={id} size={15} color={value === id ? color : undefined} />
        </button>
      ))}
    </div>
  );
}

function CsvFormatBlock({
  label,
  required,
  sample,
}: {
  label: string;
  required: string;
  sample: string;
}) {
  return (
    <div>
      <p className="text-[11px] font-medium text-zinc-200">{label}</p>
      <p className="mt-0.5 text-[10px] leading-snug text-zinc-400">{required}</p>
      <pre className="mt-1.5 overflow-x-auto rounded-lg border border-white/[0.07] bg-black/50 px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-zinc-300">
        {sample}
      </pre>
    </div>
  );
}

function SegmentedToggle<T extends string | number>({
  value,
  options,
  ariaLabel,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  ariaLabel: string;
  onChange: (value: T) => void;
}) {
  return (
    <SegmentedControl
      value={value}
      ariaLabel={ariaLabel}
      onChange={onChange}
      options={options}
      className="md:justify-self-end"
    />
  );
}

function PaletteEditor() {
  const palette = usePalette();
  const [draftHex, setDraftHex] = useState("");
  const [pickerHex, setPickerHex] = useState("#a78bfa");
  const [draftLabel, setDraftLabel] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [wheelOpen, setWheelOpen] = useState(false);

  const validDraft = HEX_COLOR.test(draftHex);
  const duplicate = validDraft && palette.some((color) => color.value === draftHex.toLowerCase());
  const full = palette.length >= MAX_PALETTE_COLORS;
  const neutralHint =
    "Click the swatch for a colour wheel, or type the hex. The name is optional — we will name it for you.";

  const hint =
    notice ??
    (full
      ? `Palette is full — ${MAX_PALETTE_COLORS} colours is the maximum.`
      : draftHex.trim() === ""
        ? neutralHint
        : duplicate
          ? "That colour is already in your palette."
          : !validDraft
            ? "Hex colours look like #60a5fa."
            : neutralHint);

  const addDraft = () => {
    if (full) {
      setNotice(`Your palette can hold up to ${MAX_PALETTE_COLORS} colours.`);
      return;
    }
    if (!validDraft) {
      setNotice("Enter a hex colour such as #60a5fa.");
      return;
    }
    if (duplicate) {
      setNotice("That colour is already in your palette.");
      return;
    }
    if (!addPaletteColor(draftHex, draftLabel)) {
      setNotice("Could not add that colour.");
      return;
    }
    setNotice(`Added ${draftLabel.trim() || colorLabel(draftHex)}.`);
    setDraftLabel("");
    setWheelOpen(false);
  };

  return (
    <section aria-labelledby="palette-heading" className="py-6">
      <SectionHeading
        id="palette-heading"
        title="Palette"
        meta={`${palette.length} data ${pluralWord(palette.length, "colour", "colours")}`}
        spacing="none"
        action={
          <Button
            variant="ghost"
            size="xs"
            className="rounded-full text-zinc-400 hover:text-white"
            disabled={isDefaultPalette(palette)}
            onClick={() => {
              resetPalette();
              setNotice(null);
            }}
          >
            <RotateCcw className="h-3 w-3" /> Reset to default
          </Button>
        }
      />
      <p className="mt-1 text-[11px] text-zinc-400">
        Auto-tints cycle through this list. Click a swatch to recolour it; remove the ones you never
        use.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {palette.map((color) => (
          <span
            key={color.id}
            className="flex items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.03] py-1 pl-1.5 pr-1"
          >
            <ColorWheel
              value={color.value}
              onChange={(hex) => {
                if (!updatePaletteColor(color.id, hex))
                  setNotice("That colour is already in your palette.");
                else setNotice(null);
              }}
              label={`Change ${color.label} colour`}
              className="h-6 w-6 rounded-full"
            />
            <span className="text-[11px] text-zinc-400">{color.label}</span>
            <Button
              variant="ghost"
              size="icon-xs"
              className="h-6 w-6 rounded-full text-zinc-400 hover:text-white"
              aria-label={`Remove ${color.label}`}
              title={palette.length <= 1 ? "Keep at least one colour" : `Remove ${color.label}`}
              disabled={palette.length <= 1}
              onClick={() => {
                removePaletteColor(color.id);
                setNotice(null);
              }}
            >
              <X className="h-3 w-3" />
            </Button>
          </span>
        ))}
      </div>

      <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <ColorWheel
            value={pickerHex}
            onChange={(hex) => {
              setPickerHex(hex);
              setDraftHex(hex);
              setNotice(null);
            }}
            label="Pick a new palette colour"
            className="h-8 w-8 rounded-lg"
            open={wheelOpen}
            onOpenChange={setWheelOpen}
          />
          <Input
            value={draftLabel}
            maxLength={24}
            placeholder="Name (optional)"
            aria-label="New palette colour name"
            className="h-8 border-white/[0.08] bg-white/[0.03] sm:w-44"
            onChange={(event) => {
              setDraftLabel(event.target.value);
              setNotice(null);
            }}
          />
          <Input
            value={draftHex}
            maxLength={7}
            spellCheck={false}
            placeholder="#a78bfa"
            aria-label="New palette hex colour"
            className="h-8 border-white/[0.08] bg-white/[0.03] font-mono sm:w-32"
            onChange={(event) => {
              const value = event.target.value;
              setDraftHex(value);
              setNotice(null);
              if (HEX_COLOR.test(value)) setPickerHex(value.toLowerCase());
            }}
            onFocus={() => setWheelOpen(true)}
          />
          <Button
            size="sm"
            className="rounded-full"
            disabled={full || !validDraft || duplicate}
            onClick={addDraft}
          >
            <Plus className="h-3.5 w-3.5" /> Add colour
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-zinc-400" aria-live="polite">
          {hint}
        </p>
      </div>
    </section>
  );
}

export function SettingsView({ isDemo }: { isDemo?: boolean }) {
  const { accounts, setColor: setAccountColor, setIcon: setAccountIcon } = useAccounts();
  const { providers, setColor: setProviderColor, setIcon: setProviderIcon } = useProviders();
  const { portfolios, setColor: setPortfolioColor, refresh: refreshPortfolios } = usePortfolios();
  const { holdings: allHoldings } = useHoldings();
  const { settings: appSettings, save: saveAppSettings } = useSettings();
  const palette = usePalette();
  const { toast } = useToast();
  // The store hook already holds the server settings (bootstrapped or fetched
  // once by the hook), so this view keeps no second copy. A save overlays its
  // patch optimistically until the store refresh lands, then clears it: success
  // shows the fresh store value, failure reverts to it.
  const [settingsPatch, setSettingsPatch] = useState<Partial<SettingsState> | null>(null);
  const settings: SettingsState = {
    currency: settingsPatch?.currency ?? appSettings.currency,
    dateFormat: settingsPatch?.dateFormat ?? appSettings.dateFormat,
    defaultRange: settingsPatch?.defaultRange ?? appSettings.defaultRange,
    showTradeMarkers: settingsPatch?.showTradeMarkers ?? (appSettings.showTradeMarkers ? 1 : 0),
    showCustomDashboards:
      settingsPatch?.showCustomDashboards ?? (appSettings.showCustomDashboards ? 1 : 0),
  };
  const [saving, setSaving] = useState<string | null>(null);
  const [colorTab, setColorTab] = useState<"accounts" | "providers" | "portfolios">("accounts");
  const [iconPickerFor, setIconPickerFor] = useState<string | null>(null);
  const [importPortfolioId, setImportPortfolioId] = useState("");
  const [importing, setImporting] = useState(false);
  const [showImportFormat, setShowImportFormat] = useState(false);

  const saveSettings = async (patch: Partial<AppSettings>) => {
    setSettingsPatch((current) => ({
      ...current,
      ...(patch.currency !== undefined ? { currency: patch.currency } : {}),
      ...(patch.dateFormat !== undefined ? { dateFormat: patch.dateFormat } : {}),
      ...(patch.defaultRange !== undefined ? { defaultRange: patch.defaultRange } : {}),
      ...(patch.showTradeMarkers !== undefined
        ? { showTradeMarkers: patch.showTradeMarkers ? 1 : 0 }
        : {}),
      ...(patch.showCustomDashboards !== undefined
        ? { showCustomDashboards: patch.showCustomDashboards ? 1 : 0 }
        : {}),
    }));
    try {
      await saveAppSettings(patch);
      toast({ title: "Settings saved", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Save failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    } finally {
      setSettingsPatch(null);
    }
  };

  const handleAccountColor = async (id: string, color: string | null) => {
    setSaving(id);
    try {
      await setAccountColor(id, color);
      toast({ title: "Account color updated", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    } finally {
      setSaving(null);
    }
  };
  const handleProviderColor = async (id: string, color: string | null) => {
    setSaving(id);
    try {
      await setProviderColor(id, color);
      toast({ title: "Provider color updated", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    } finally {
      setSaving(null);
    }
  };
  const handlePortfolioColor = async (id: string, color: string | null) => {
    setSaving(id);
    try {
      await setPortfolioColor(id, color);
      toast({ title: "Portfolio color updated", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    } finally {
      setSaving(null);
    }
  };
  const handleAccountIcon = async (id: string, icon: string | null) => {
    setSaving(id);
    try {
      await setAccountIcon(id, icon);
      toast({ title: icon ? "Account icon updated" : "Account icon reset", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    } finally {
      setSaving(null);
    }
  };
  const handleProviderIcon = async (id: string, icon: string | null) => {
    setSaving(id);
    try {
      await setProviderIcon(id, icon);
      toast({ title: icon ? "Provider icon updated" : "Brand icon restored", variant: "success" });
    } catch (e: unknown) {
      toast({
        title: "Failed",
        description: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    } finally {
      setSaving(null);
    }
  };

  const sortedAccounts = useMemo(() => sortedByOrder(accounts), [accounts]);
  const sortedProviders = useMemo(() => sortedByOrder(providers), [providers]);
  const sortedPortfolios = useMemo(() => sortedByOrder(portfolios), [portfolios]);

  const directHoldings = useMemo(
    () => allHoldings.filter((holding) => !holding.portfolioId),
    [allHoldings],
  );
  const holdingCount = useMemo(
    () =>
      portfolios.reduce((sum, portfolio) => sum + portfolio.holdings.length, 0) +
      directHoldings.length,
    [portfolios, directHoldings],
  );
  const allocation = usePortfolioAllocation({
    activePortfolio: null,
    portfolios,
    directHoldings,
    accounts,
    providers,
    fxRates: appSettings.fxRates,
    activeBaseColor: null,
    mode: "account",
    palette,
  });
  const defaultRange: ChartRange =
    settings.defaultRange === "1M" ||
    settings.defaultRange === "3M" ||
    settings.defaultRange === "MAX"
      ? settings.defaultRange
      : "1Y";

  const exportAll = () => {
    const data = { accounts, providers, portfolios, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `olantis-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-5 pb-16 xl:pb-0">
      <PageHeader title="Settings" />

      <MetricStrip variant="settings">
        {[
          { label: "Accounts", value: accounts.length },
          { label: "Providers", value: providers.length },
          { label: "Portfolios", value: portfolios.length },
          { label: "Holdings", value: holdingCount },
        ].map((item, index) => (
          <Metric
            key={item.label}
            label={item.label}
            value={item.value}
            size="compact"
            className={index === 0 ? "sm:pr-8" : "sm:border-l sm:border-white/[0.06] sm:pl-8"}
          />
        ))}
      </MetricStrip>

      <div className="divide-y divide-white/[0.06] border-b border-white/[0.06]">
        <section id="settings-preferences" aria-labelledby="preferences-heading" className="py-6">
          <SectionHeading id="preferences-heading" title="Preferences" spacing="none" />
          <div className="mt-4 divide-y divide-white/[0.05]">
            <div className="grid gap-2 py-3.5 first:pt-0 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center md:gap-8">
              <div>
                <Label htmlFor="setting-currency">Default currency</Label>
                <p className={ROW_HINT}>Applied to new holdings and trades.</p>
              </div>
              <Select
                value={settings.currency}
                onValueChange={(v) => saveSettings({ currency: v ?? "GBP" })}
              >
                <SelectTrigger id="setting-currency" className={FIELD}>
                  <span className="flex-1 text-left truncate">{settings.currency}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="GBP">GBP (£)</SelectItem>
                  <SelectItem value="USD">USD ($)</SelectItem>
                  <SelectItem value="EUR">EUR (€)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2 py-3.5 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center md:gap-8">
              <div>
                <Label htmlFor="setting-date-format">Date format</Label>
              </div>
              <Select
                value={settings.dateFormat}
                onValueChange={(v) => saveSettings({ dateFormat: v ?? "en-GB" })}
              >
                <SelectTrigger id="setting-date-format" className={FIELD}>
                  <span className="flex-1 text-left truncate">{settings.dateFormat}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="en-GB">Day / month / year</SelectItem>
                  <SelectItem value="en-US">Month / day / year</SelectItem>
                  <SelectItem value="de-DE">Day.month.year</SelectItem>
                  <SelectItem value="fr-FR">Day / month / year (French)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-2 py-3.5 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center md:gap-8">
              <div>
                <p className="text-sm font-medium text-zinc-200">Default chart range</p>
                <p className={ROW_HINT}>Range every chart opens on.</p>
              </div>
              <ChartRangeSelector
                range={defaultRange}
                onRangeChange={(value) => saveSettings({ defaultRange: value })}
                segmented
                className="w-fit md:justify-self-end"
              />
            </div>

            <div className="grid gap-2 py-3.5 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center md:gap-8">
              <div>
                <p className="text-sm font-medium text-zinc-200">Trade markers</p>
                <p className={ROW_HINT}>Buy and sell dots on portfolio charts.</p>
              </div>
              <SegmentedToggle
                value={settings.showTradeMarkers}
                ariaLabel="Trade markers"
                options={[
                  { value: 1, label: "On" },
                  { value: 0, label: "Off" },
                ]}
                onChange={(value) => saveSettings({ showTradeMarkers: value !== 0 })}
              />
            </div>

            <div className="grid gap-2 py-3.5 pb-0 md:grid-cols-[minmax(0,1fr)_15rem] md:items-center md:gap-8">
              <div>
                <p className="text-sm font-medium text-zinc-200">Custom dashboards</p>
                <p className={ROW_HINT}>Show saved dashboards in the sidebar. Off by default.</p>
              </div>
              <SegmentedToggle
                value={settings.showCustomDashboards}
                ariaLabel="Custom dashboards"
                options={[
                  { value: 1, label: "On" },
                  { value: 0, label: "Off" },
                ]}
                onChange={(value) => saveSettings({ showCustomDashboards: value !== 0 })}
              />
            </div>
          </div>
        </section>

        <details id="settings-colour" className="group py-6" open>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
            <span className="text-sm font-medium text-white">Colour &amp; icons</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180" />
          </summary>
          <div className="grid gap-6 pt-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-10">
            <div className="min-w-0">
              <SegmentedControl
                value={colorTab}
                ariaLabel="Colour and icon entity"
                onChange={setColorTab}
                className="grid w-full grid-cols-3 sm:inline-flex sm:w-fit"
                buttonClassName="px-2 py-1.5"
                options={[
                  {
                    value: "accounts" as const,
                    label: "Accounts",
                    icon: <Building2 className="h-3.5 w-3.5" />,
                  },
                  {
                    value: "providers" as const,
                    label: "Providers",
                    icon: <Briefcase className="h-3.5 w-3.5" />,
                  },
                  {
                    value: "portfolios" as const,
                    label: "Portfolios",
                    icon: <Folder className="h-3.5 w-3.5" />,
                  },
                ]}
              />
              <p className="mt-3 text-[11px] text-zinc-400">
                {colorTab === "accounts"
                  ? "Base colour and folder icon for each account; providers and portfolios tint from these."
                  : colorTab === "providers"
                    ? "Inherit the account tint or pin a fixed colour, and swap a provider's brand mark for your own icon."
                    : "Follow the parent tint, or pin a fixed colour."}
              </p>

              {colorTab === "accounts" &&
                (accounts.length === 0 ? (
                  <p className="mt-3 border-t border-white/[0.05] py-6 text-sm text-zinc-400">
                    No accounts yet. Create one from the sidebar.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-white/[0.05] border-t border-white/[0.05]">
                    {sortedAccounts.map((acc) => {
                      const base = resolveAccountColor(acc, accounts, palette);
                      return (
                        <div key={acc.id} className="py-4">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                className="grid size-7 shrink-0 place-items-center rounded-lg border"
                                style={{
                                  borderColor: `${base}55`,
                                  background: `${base}14`,
                                  color: base,
                                }}
                              >
                                {acc.icon ? (
                                  <EntityIcon icon={acc.icon} size={15} />
                                ) : (
                                  <FolderOpen className="h-4 w-4" aria-hidden="true" />
                                )}
                              </span>
                              <span className="truncate text-sm font-medium text-white">
                                {acc.name}
                              </span>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <Button
                                variant="ghost"
                                size="xs"
                                aria-expanded={iconPickerFor === acc.id}
                                className="rounded-full text-zinc-400 hover:text-white"
                                onClick={() =>
                                  setIconPickerFor(iconPickerFor === acc.id ? null : acc.id)
                                }
                                disabled={saving === acc.id}
                              >
                                Icon
                              </Button>
                              {acc.color && (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  className="rounded-full text-zinc-400 hover:text-white"
                                  onClick={() => handleAccountColor(acc.id, null)}
                                  disabled={saving === acc.id}
                                >
                                  Reset
                                </Button>
                              )}
                            </div>
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            {palette.map((c) => (
                              <Swatch
                                key={c.value}
                                color={c.value}
                                active={acc.color === c.value}
                                onClick={() => handleAccountColor(acc.id, c.value)}
                              />
                            ))}
                            <div className="ml-1 hidden items-center gap-1.5 border-l border-white/[0.08] pl-2.5 sm:flex">
                              {[0, 0.18, -0.18, 0.32].map((t) => (
                                <span
                                  key={t}
                                  className="h-6 w-6 rounded-full border border-white/10"
                                  style={{ background: tintColor(base, t) }}
                                  title={`Tint ${t > 0 ? "+" : ""}${t}`}
                                />
                              ))}
                            </div>
                          </div>
                          {iconPickerFor === acc.id && (
                            <IconGrid
                              value={acc.icon}
                              color={base}
                              fallbackLabel="folder"
                              fallback={<FolderOpen className="h-4 w-4" aria-hidden="true" />}
                              onChange={(icon) => {
                                handleAccountIcon(acc.id, icon).catch(() => {});
                                setIconPickerFor(null);
                              }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}

              {colorTab === "providers" &&
                (providers.length === 0 ? (
                  <p className="mt-3 border-t border-white/[0.05] py-6 text-sm text-zinc-400">
                    No providers yet.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-white/[0.05] border-t border-white/[0.05]">
                    {sortedProviders.map((pr) => {
                      const acc = accounts.find((a) => a.id === pr.accountId);
                      const base = resolveProviderColor(pr, providers, accounts, palette);
                      return (
                        <div key={pr.id} className="py-4">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                              <span
                                className="grid size-7 shrink-0 place-items-center rounded-lg border"
                                style={{ borderColor: `${base}55`, background: `${base}14` }}
                              >
                                {pr.icon ? (
                                  <EntityIcon icon={pr.icon} size={15} color={base} />
                                ) : (
                                  <BrandIcon provider={pr.name} size={18} />
                                )}
                              </span>
                              <span className="truncate text-sm font-medium text-white">
                                {pr.name}
                              </span>
                              <span className="shrink-0 text-[11px] text-zinc-400">
                                {acc?.name ?? "—"}
                              </span>
                            </div>
                            <Button
                              variant="ghost"
                              size="xs"
                              aria-expanded={iconPickerFor === pr.id}
                              className="shrink-0 rounded-full text-zinc-400 hover:text-white"
                              onClick={() =>
                                setIconPickerFor(iconPickerFor === pr.id ? null : pr.id)
                              }
                              disabled={saving === pr.id}
                            >
                              Icon
                            </Button>
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              aria-pressed={!pr.color}
                              onClick={() => handleProviderColor(pr.id, null)}
                              className={`rounded-full border px-3 py-1 text-[11px] transition-colors ${!pr.color ? "border-white/[0.18] bg-white/[0.09] text-white" : "border-white/[0.06] bg-white/[0.03] text-zinc-400 hover:text-zinc-300"}`}
                            >
                              Auto tint
                            </button>
                            {palette.map((c) => (
                              <Swatch
                                key={c.value}
                                color={c.value}
                                active={pr.color === c.value}
                                onClick={() => handleProviderColor(pr.id, c.value)}
                              />
                            ))}
                          </div>
                          {iconPickerFor === pr.id && (
                            <IconGrid
                              value={pr.icon}
                              color={base}
                              fallbackLabel="brand mark"
                              fallback={<BrandIcon provider={pr.name} size={16} />}
                              onChange={(icon) => {
                                handleProviderIcon(pr.id, icon).catch(() => {});
                                setIconPickerFor(null);
                              }}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}

              {colorTab === "portfolios" &&
                (portfolios.length === 0 ? (
                  <p className="mt-3 border-t border-white/[0.05] py-6 text-sm text-zinc-400">
                    No portfolios yet.
                  </p>
                ) : (
                  <div className="mt-3 divide-y divide-white/[0.05] border-t border-white/[0.05]">
                    {sortedPortfolios.map((p) => {
                      const prov = providers.find((pr) => pr.id === p.providerId);
                      const acc =
                        accounts.find((a) => a.id === p.accountId) ??
                        (prov ? accounts.find((a) => a.id === prov.accountId) : null);
                      const tinted = resolvePortfolioColor(
                        p,
                        portfolios,
                        providers,
                        accounts,
                        palette,
                      );
                      return (
                        <div key={p.id} className="py-4">
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/20"
                              style={{ background: tinted }}
                            />
                            <span className="truncate text-sm font-medium text-white">
                              {p.name}
                            </span>
                            <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] text-zinc-400">
                              {p.type}
                            </span>
                            <span className="truncate text-[11px] text-zinc-400">
                              {acc?.name ?? "Unassigned"} {prov ? `/ ${prov.name}` : ""}
                            </span>
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              aria-pressed={!p.color}
                              onClick={() => handlePortfolioColor(p.id, null)}
                              className={`rounded-full border px-3 py-1 text-[11px] transition-colors ${!p.color ? "border-white/[0.18] bg-white/[0.09] text-white" : "border-white/[0.06] bg-white/[0.03] text-zinc-400 hover:text-zinc-300"}`}
                            >
                              Auto tint
                            </button>
                            {palette.map((c) => (
                              <Swatch
                                key={c.value}
                                color={c.value}
                                active={p.color === c.value}
                                onClick={() => handlePortfolioColor(p.id, c.value)}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
            </div>

            <div className="min-w-0 xl:self-start">
              <AllocationCard
                allocation={allocation}
                mode="account"
                onModeChange={() => {}}
                showModeSelector={false}
                surface="panel"
                emptyMessage="Add holdings to preview account colours"
              />
            </div>
          </div>
        </details>

        <section id="settings-data" aria-labelledby="data-heading" className="py-6">
          <SectionHeading id="data-heading" title="Data & privacy" spacing="none" />
          <div className="mt-4 divide-y divide-white/[0.05]">
            <div className="flex flex-col gap-3 py-3.5 first:pt-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div>
                <p className="text-sm text-zinc-200">Export workspace</p>
                <p className={ROW_HINT}>Accounts, providers, portfolios and holdings as JSON.</p>
              </div>
              <Button variant="ghost" size="sm" className={ACTION} onClick={exportAll}>
                <Download className="h-4 w-4" /> Export JSON
              </Button>
            </div>

            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3.5 [&::-webkit-details-marker]:hidden">
                <div>
                  <p className="text-sm text-zinc-200">Import CSV</p>
                  <p className={ROW_HINT}>Holdings or buy/sell trades into a portfolio.</p>
                </div>
                <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-2 pb-4">
                <Label htmlFor="import-portfolio" className="sr-only">
                  Import CSV into portfolio
                </Label>
                <Select
                  value={importPortfolioId}
                  onValueChange={(value) => setImportPortfolioId(value ?? "")}
                >
                  <SelectTrigger id="import-portfolio" className={FIELD}>
                    <span className="flex-1 text-left truncate">
                      {portfolios.find((p) => p.id === importPortfolioId)?.name ??
                        "Choose portfolio"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {portfolios.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <input
                  id="import-csv"
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  disabled={importing || !importPortfolioId}
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file || !importPortfolioId) return;
                    setImporting(true);
                    try {
                      const text = await file.text();
                      const lines = parseCsv(text);
                      if (lines.length < 2)
                        throw new Error("CSV must contain a header and at least one data row");
                      const headers = lines[0].map((value) =>
                        value.toLowerCase().replace(/[^a-z0-9]/g, ""),
                      );
                      const index = (...names: string[]) =>
                        headers.findIndex((header) => names.includes(header));
                      const field = (row: string[], ...names: string[]) =>
                        row[index(...names)]?.trim() ?? "";
                      let imported = 0;
                      for (const [rowIndex, row] of lines.slice(1).entries()) {
                        if (row.every((cell) => !cell.trim())) continue;
                        const type = field(row, "type", "transactiontype").toLowerCase();
                        const symbol = field(row, "symbol", "ticker").toUpperCase();
                        const shares = Number(field(row, "shares", "quantity", "qty"));
                        const date =
                          field(row, "date", "purchasedate", "tradedate") ||
                          new Date().toISOString().slice(0, 10);
                        if (!symbol || !Number.isFinite(shares) || shares <= 0)
                          throw new Error(
                            `Row ${rowIndex + 2}: symbol and positive shares/quantity are required`,
                          );
                        let path: string;
                        let payload: Record<string, unknown>;
                        if (type === "buy" || type === "sell") {
                          const price = Number(field(row, "price", "pricepershare", "unitprice"));
                          if (!Number.isFinite(price) || price <= 0)
                            throw new Error(
                              `Row ${rowIndex + 2}: positive price is required for a trade`,
                            );
                          path = "/api/transactions";
                          payload = {
                            portfolioId: importPortfolioId,
                            symbol,
                            name: field(row, "name", "description") || symbol,
                            type,
                            shares,
                            price,
                            date,
                            currency: field(row, "currency") || "GBP",
                          };
                        } else {
                          const avgPrice = Number(
                            field(row, "avgprice", "averageprice", "costbasis", "pricepershare"),
                          );
                          const currentPriceRaw = field(row, "currentprice", "marketprice");
                          const currentPrice = currentPriceRaw ? Number(currentPriceRaw) : avgPrice;
                          if (
                            !Number.isFinite(avgPrice) ||
                            avgPrice <= 0 ||
                            !Number.isFinite(currentPrice) ||
                            currentPrice <= 0
                          )
                            throw new Error(
                              `Row ${rowIndex + 2}: positive AvgPrice (and CurrentPrice, if supplied) are required`,
                            );
                          path = "/api/holdings";
                          payload = {
                            portfolioId: importPortfolioId,
                            symbol,
                            name: field(row, "name", "description") || symbol,
                            shares,
                            avgPrice,
                            currentPrice,
                            currency: field(row, "currency") || "GBP",
                            sector: field(row, "sector", "assetclass"),
                            purchaseDate: date,
                            exchange: field(row, "exchange") || undefined,
                          };
                        }
                        try {
                          await apiJson(path, {
                            method: "POST",
                            body: JSON.stringify(payload),
                          });
                        } catch (error: unknown) {
                          const message =
                            error instanceof Error ? error.message : "Import request failed";
                          throw new Error(`Row ${rowIndex + 2}: ${message.slice(0, 240)}`);
                        }
                        imported++;
                      }
                      await refreshPortfolios();
                      toast({
                        title: "CSV import complete",
                        description: `${imported} rows imported into ${portfolios.find((p) => p.id === importPortfolioId)?.name ?? "portfolio"}.`,
                        variant: "success",
                      });
                    } catch (error) {
                      toast({
                        title: "CSV import stopped",
                        description: error instanceof Error ? error.message : String(error),
                        variant: "error",
                      });
                    } finally {
                      setImporting(false);
                    }
                  }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  className={`${ACTION} w-full border-white/[0.08] bg-white/[0.03]`}
                  disabled={importing || !importPortfolioId}
                  onClick={() => document.getElementById("import-csv")?.click()}
                >
                  <Upload className="h-4 w-4" />
                  {importing ? "Importing…" : "Choose CSV file"}
                </Button>
                <button
                  type="button"
                  aria-expanded={showImportFormat}
                  aria-controls="import-csv-format"
                  onClick={() => setShowImportFormat((open) => !open)}
                  className="flex min-h-6 items-center gap-1.5 py-1 text-[11px] text-zinc-400 transition-colors hover:text-white"
                >
                  <Info className="h-3.5 w-3.5" /> Expected CSV format
                </button>
                {showImportFormat && (
                  <div
                    id="import-csv-format"
                    role="note"
                    className="w-full rounded-2xl border border-white/[0.1] bg-white/[0.03] p-3"
                  >
                    <p className="text-[11px] font-medium text-white">Expected CSV format</p>
                    <p className="mt-0.5 text-[10px] leading-snug text-zinc-400">
                      Comma separated with a header row. Column order doesn&apos;t matter, and
                      headers are matched loosely — e.g. Symbol or Ticker, Shares or Qty, AvgPrice
                      or CostBasis.
                    </p>
                    <div className="mt-2.5 space-y-2.5">
                      <CsvFormatBlock
                        label="Holdings"
                        required="Required: Symbol, Shares, AvgPrice. CurrentPrice is optional."
                        sample={
                          "Symbol,Name,Shares,AvgPrice,CurrentPrice,Currency\nAAPL,Apple Inc.,10,150.25,182.40,USD"
                        }
                      />
                      <CsvFormatBlock
                        label="Trades"
                        required="Required: Symbol, Type, Shares, Price. Type is Buy or Sell."
                        sample={
                          "Symbol,Type,Shares,Price,Date,Currency\nAAPL,Buy,5,152.10,2024-03-11,USD"
                        }
                      />
                    </div>
                    <p className="mt-2.5 text-[10px] leading-snug text-zinc-400">
                      Optional columns: Name, Sector, Exchange, Date. Date defaults to today,
                      Currency to GBP.
                    </p>
                  </div>
                )}
                <p className="text-[11px] text-zinc-400">
                  Holdings: Symbol, Name, Shares, AvgPrice, CurrentPrice, Currency. Trades: Symbol,
                  Type, Shares, Price, Date.
                </p>
              </div>
            </details>

            <div className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
              <div>
                <p className="text-sm text-zinc-200">Demo data</p>
                <p className={ROW_HINT}>
                  {isDemo
                    ? "This workspace is showing the demo dataset."
                    : "Load a complete example workspace."}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className={ACTION}
                onClick={() => {
                  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
                  window.location.href = "/api/demo";
                }}
                disabled={isDemo}
              >
                <Upload className="h-4 w-4" /> {isDemo ? "Demo active" : "Load demo data"}
              </Button>
            </div>

            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3.5 [&::-webkit-details-marker]:hidden">
                <div>
                  <p className="text-sm font-medium text-red-300">Danger zone</p>
                  <p className="mt-0.5 text-[11px] text-red-300/50">
                    Delete every portfolio and holding.
                  </p>
                </div>
                <ChevronDown className="h-4 w-4 shrink-0 text-red-300/60 transition-transform group-open:rotate-180" />
              </summary>
              <div className="pb-4">
                <p className="text-[11px] text-red-300/70">
                  Accounts and providers remain. This cannot be undone.
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-2 rounded-full border border-red-500/20 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                  onClick={async () => {
                    if (!confirm("Delete ALL portfolios?")) return;
                    for (const p of portfolios) {
                      await apiFetch(`/api/portfolios?id=${p.id}`, { method: "DELETE" });
                    }
                    location.reload();
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete all portfolios
                </Button>
              </div>
            </details>
          </div>
        </section>

        <PaletteEditor />
      </div>
    </section>
  );
}
