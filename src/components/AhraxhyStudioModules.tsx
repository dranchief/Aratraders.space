import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react';
import {
  computeGridPlan,
  computeMetaLabelingScore,
  computeSmartDcaPlan,
  ConnectorBalanceItem,
  ConnectorOrderResult,
  ConnectorVenueId,
  CustomStrategySpec,
  Erc4337SessionKeyPolicy,
  evaluateCustomStrategyOnQuant,
  ExchangeConnectorSummary,
  GridBotConfig,
  GridSpacingMode,
  LiveDcaSession,
  LiveGridSession,
  MarketRegimeType,
  MarketplaceStrategyItem,
  QuantSnapshotInput,
  SmartDcaConfig,
  StrategyComparator,
  StrategyConditionRule,
  StrategyIndicatorKey,
  TokenSecurityAuditResult,
  TradingViewWebhookConfig,
  VERIFIED_STRATEGY_TEMPLATES,
} from '../lib/botProEngine';
import { copyTextSafe, shortenAddress } from '../utils/cryptoEngine';

// =========================================================================
// 1. STRATEGY STUDIO VIEW (GRID + SMART DCA + NO-CODE + AI COPILOT + RUG AUDIT + ML META-LABEL)
// =========================================================================

const INDICATORS: Array<{ key: StrategyIndicatorKey; label: string }> = [
  { key: 'RSI14', label: 'RSI (14)' },
  { key: 'ADX14', label: 'ADX (14)' },
  { key: 'CHOP14', label: 'Choppiness (14)' },
  { key: 'MACD_HIST', label: 'MACD Hist' },
  { key: 'BB_PCTB', label: 'Bollinger %B (0-100)' },
  { key: 'ATR_PCT', label: 'ATR %' },
  { key: 'EMA_TREND', label: 'EMA Trend (1/-1)' },
  { key: 'PRICE_VS_VWAP', label: 'Price vs VWAP %' },
];

const COMPARATORS: StrategyComparator[] = ['>', '>=', '<', '<='];

export function StrategyStudioView({
  sessionToken,
  pairSymbol,
  livePrice,
  digits,
  defaultContractAddress,
  defaultChainId,
  activeStrategy,
  onSelectStrategy,
  onApplyGridLevels,
  onDeployFleetBot,
  quantSnapshot,
  signalConfidence,
  marketRegime,
  journalWinRatePct,
  totalJournalTrades,
  liveGridSession,
  onStartLiveGrid,
  onStopLiveGrid,
  liveDcaSession,
  onStartLiveDca,
  onStopLiveDca,
}: {
  sessionToken: string;
  pairSymbol: string;
  livePrice: number;
  digits: number;
  defaultContractAddress?: string;
  defaultChainId?: string;
  activeStrategy: CustomStrategySpec | null;
  onSelectStrategy: (spec: CustomStrategySpec | null) => void;
  onApplyGridLevels: (levels: number[]) => void;
  onDeployFleetBot: (strategyType: 'grid' | 'dca' | 'trend', allocatedUsd: number) => void;
  quantSnapshot?: QuantSnapshotInput | null;
  signalConfidence?: number;
  marketRegime?: MarketRegimeType;
  journalWinRatePct?: number;
  totalJournalTrades?: number;
  liveGridSession?: LiveGridSession | null;
  onStartLiveGrid?: (config: GridBotConfig) => void;
  onStopLiveGrid?: () => void;
  liveDcaSession?: LiveDcaSession | null;
  onStartLiveDca?: (config: SmartDcaConfig) => void;
  onStopLiveDca?: () => void;
}) {
  const [subTab, setSubTab] = useState<'grid' | 'dca' | 'nocode' | 'copilot' | 'audit'>('grid');

  // Grid Bot State
  const basePx = livePrice > 0 ? livePrice : 100;
  const [gridConfig, setGridConfig] = useState<GridBotConfig>(() => ({
    lowerPrice: Number((basePx * 0.94).toFixed(digits)),
    upperPrice: Number((basePx * 1.06).toFixed(digits)),
    gridCount: 8,
    totalInvestmentUsd: 400,
    spacingMode: 'geometric',
  }));
  const gridPlan = useMemo(() => computeGridPlan(gridConfig, basePx, digits), [gridConfig, basePx, digits]);

  // Smart DCA State
  const [dcaConfig, setDcaConfig] = useState<SmartDcaConfig>({
    baseOrderUsd: 25,
    safetyOrderUsd: 25,
    maxSafetyOrders: 4,
    priceDeviationPct: 1.5,
    stepScale: 1.3,
    volumeScale: 1.4,
    takeProfitPct: 2.5,
  });
  const dcaPlan = useMemo(() => computeSmartDcaPlan(dcaConfig, basePx, digits), [dcaConfig, basePx, digits]);

  // Visual No-Code Strategy Builder State
  const [builderSpec, setBuilderSpec] = useState<CustomStrategySpec>(
    () => activeStrategy || VERIFIED_STRATEGY_TEMPLATES[0].spec
  );
  useEffect(() => {
    if (activeStrategy) setBuilderSpec(activeStrategy);
  }, [activeStrategy]);

  const liveRuleEval = useMemo(() => {
    if (!quantSnapshot) return null;
    return evaluateCustomStrategyOnQuant(builderSpec, quantSnapshot);
  }, [builderSpec, quantSnapshot]);

  // ML Meta-Labeling Score
  const metaLabel = useMemo(() => {
    if (!quantSnapshot) return null;
    return computeMetaLabelingScore({
      adx14: quantSnapshot.adx14,
      choppiness14: quantSnapshot.choppiness14,
      rsi14: quantSnapshot.rsi14,
      atrPct: quantSnapshot.atrPct,
      signalConfidence: signalConfidence || 70,
      marketRegime,
      historicalWinRatePct: journalWinRatePct,
      totalJournalTrades,
    });
  }, [quantSnapshot, signalConfidence, marketRegime, journalWinRatePct, totalJournalTrades]);

  // Natural-Language AI Strategy Copilot
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [copilotEngine, setCopilotEngine] = useState<string | null>(null);

  const handleCompileCopilot = async () => {
    if (copilotPrompt.trim().length < 6 || copilotLoading) return;
    setCopilotLoading(true);
    setCopilotError(null);
    try {
      const res = await fetch('/api/terminal/copilot-strategy', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ prompt: copilotPrompt.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        engine?: string;
        strategy?: CustomStrategySpec;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.strategy) {
        throw new Error(data.error || 'Unable to compile strategy');
      }
      setBuilderSpec(data.strategy);
      onSelectStrategy(data.strategy);
      setCopilotEngine(data.engine || 'ai');
      setSubTab('nocode');
    } catch (err) {
      setCopilotError(err instanceof Error ? err.message : 'Copilot error');
    } finally {
      setCopilotLoading(false);
    }
  };

  // On-Chain Token Rug/Honeypot Audit State
  const [auditChain, setAuditChain] = useState(defaultChainId || 'ethereum');
  const [auditAddress, setAuditAddress] = useState(defaultContractAddress || '');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResult, setAuditResult] = useState<TokenSecurityAuditResult | null>(null);

  const runTokenAudit = async () => {
    if (!auditAddress.trim() || auditLoading) return;
    setAuditLoading(true);
    try {
      const res = await fetch('/api/terminal/token-audit', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({
          chainId: auditChain,
          contractAddress: auditAddress.trim(),
        }),
      });
      const data = (await res.json()) as TokenSecurityAuditResult;
      setAuditResult(data);
    } catch {
      setAuditResult({
        ok: false,
        chainId: auditChain,
        contractAddress: auditAddress.trim(),
        safetyScore: 0,
        verdict: 'CAUTION',
        isHoneypot: false,
        buyTaxPct: 0,
        sellTaxPct: 0,
        isMintable: false,
        isOpenSource: false,
        ownerCanChangeBalance: false,
        holderCount: 0,
        lpLockedPct: 0,
        warnings: ['Unable to connect to security oracle.'],
        source: 'GoPlus Security',
        error: 'Network error while auditing token contract.',
      });
    } finally {
      setAuditLoading(false);
    }
  };

  const addRule = (side: 'buy' | 'sell') => {
    const newRule: StrategyConditionRule = {
      id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      indicator: 'RSI14',
      comparator: side === 'buy' ? '<=' : '>=',
      value: side === 'buy' ? 35 : 68,
    };
    setBuilderSpec((prev) => ({
      ...prev,
      buyRules: side === 'buy' ? [...prev.buyRules, newRule] : prev.buyRules,
      sellRules: side === 'sell' ? [...prev.sellRules, newRule] : prev.sellRules,
    }));
  };

  const updateRule = (
    side: 'buy' | 'sell',
    id: string,
    patch: Partial<StrategyConditionRule>
  ) => {
    setBuilderSpec((prev) => ({
      ...prev,
      buyRules:
        side === 'buy'
          ? prev.buyRules.map((r) => (r.id === id ? { ...r, ...patch } : r))
          : prev.buyRules,
      sellRules:
        side === 'sell'
          ? prev.sellRules.map((r) => (r.id === id ? { ...r, ...patch } : r))
          : prev.sellRules,
    }));
  };

  const removeRule = (side: 'buy' | 'sell', id: string) => {
    setBuilderSpec((prev) => ({
      ...prev,
      buyRules: side === 'buy' ? prev.buyRules.filter((r) => r.id !== id) : prev.buyRules,
      sellRules: side === 'sell' ? prev.sellRules.filter((r) => r.id !== id) : prev.sellRules,
    }));
  };

  return (
    <div className="space-y-3 text-xs">
      {/* SUB-TAB NAVIGATION */}
      <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-[10px] font-bold">
        {(
          [
            { id: 'grid', label: 'Grid Bot' },
            { id: 'dca', label: 'Smart DCA' },
            { id: 'nocode', label: 'No-Code' },
            { id: 'copilot', label: 'AI Copilot' },
            { id: 'audit', label: 'Rug Audit' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`py-1.5 px-1 rounded-lg transition-colors whitespace-nowrap ${
              subTab === t.id
                ? 'bg-amber-400/20 text-[#18122B] dark:text-amber-200'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ML META-LABELING LIVE ENGINE CARD */}
      {metaLabel && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-[#18122B] dark:text-amber-100">
              <Brain className="w-3.5 h-3.5 text-amber-500" />
              <span>ML Meta-Labeling Edge Filter</span>
            </div>
            <span
              className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded tabular-nums ${
                metaLabel.verdict === 'TAKE_FULL'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : metaLabel.verdict === 'TAKE_REDUCED'
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : 'bg-rose-500/15 text-rose-500'
              }`}
            >
              {metaLabel.metaProbabilityPct}% Prob · {metaLabel.sizeMultiplier}x Size
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono tabular-nums">
            {metaLabel.attributions.slice(0, 4).map((a) => (
              <div
                key={a.feature}
                className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 px-2 py-1 flex items-center justify-between gap-1"
              >
                <span className="truncate text-slate-600 dark:text-slate-300">{a.feature}</span>
                <span className={a.contribution >= 0 ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                  {a.contribution >= 0 ? '+' : ''}
                  {a.contribution}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 1: ARITHMETIC & GEOMETRIC GRID BOT */}
      {subTab === 'grid' && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-amber-500" />
              <span>Grid Bot Designer · {pairSymbol}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                setGridConfig((prev) => ({
                  ...prev,
                  lowerPrice: Number((basePx * 0.94).toFixed(digits)),
                  upperPrice: Number((basePx * 1.06).toFixed(digits)),
                }))
              }
              className="text-[10px] font-mono text-amber-600 dark:text-amber-300 hover:underline whitespace-nowrap"
            >
              Auto ±6% Range
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Lower Price</label>
              <input
                type="number"
                step="any"
                value={gridConfig.lowerPrice}
                onChange={(e) => setGridConfig((p) => ({ ...p, lowerPrice: Number(e.target.value) || 0 }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] tabular-nums"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Upper Price</label>
              <input
                type="number"
                step="any"
                value={gridConfig.upperPrice}
                onChange={(e) => setGridConfig((p) => ({ ...p, upperPrice: Number(e.target.value) || 0 }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] tabular-nums"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Grid Levels (3-30)</label>
              <input
                type="number"
                min={3}
                max={30}
                value={gridConfig.gridCount}
                onChange={(e) =>
                  setGridConfig((p) => ({ ...p, gridCount: Math.max(3, Math.min(30, Number(e.target.value) || 8)) }))
                }
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] tabular-nums"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Spacing Mode</label>
              <select
                value={gridConfig.spacingMode}
                onChange={(e) => setGridConfig((p) => ({ ...p, spacingMode: e.target.value as GridSpacingMode }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[11px] font-semibold"
              >
                <option value="geometric">Geometric (% Equal)</option>
                <option value="arithmetic">Arithmetic ($ Equal)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Total Grid Allocation (USD)</label>
            <input
              type="number"
              min={20}
              value={gridConfig.totalInvestmentUsd}
              onChange={(e) => setGridConfig((p) => ({ ...p, totalInvestmentUsd: Math.max(20, Number(e.target.value) || 200) }))}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] tabular-nums"
            />
          </div>

          {gridPlan.valid ? (
            <>
              <div className="grid grid-cols-3 gap-1.5 text-center font-mono tabular-nums text-[10px]">
                <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-amber-900/8 dark:border-white/8">
                  <div className="text-slate-500">Profit / Grid</div>
                  <div className="font-bold text-emerald-500">+{gridPlan.perGridProfitPct}%</div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-amber-900/8 dark:border-white/8">
                  <div className="text-slate-500">Per Order</div>
                  <div className="font-bold text-[#18122B] dark:text-white">${gridPlan.orderSizeUsd}</div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-amber-900/8 dark:border-white/8">
                  <div className="text-slate-500">Buy / Sell</div>
                  <div className="font-bold text-amber-600 dark:text-amber-300">
                    {gridPlan.activeBuyCount}B / {gridPlan.activeSellCount}S
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onApplyGridLevels(gridPlan.levels.map((l) => l.price))}
                  className="h-8 rounded-lg bg-[#18122B] dark:bg-amber-400/20 border border-amber-400/35 text-amber-200 text-[11px] font-bold whitespace-nowrap"
                >
                  Plot Grid on Chart
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyGridLevels(gridPlan.levels.map((l) => l.price));
                    onDeployFleetBot('grid', gridConfig.totalInvestmentUsd);
                  }}
                  className="h-8 rounded-lg royal-gold-cta text-[11px] font-bold whitespace-nowrap"
                >
                  Deploy 24/7 Cloud Grid
                </button>
              </div>

              {onStartLiveGrid && (
                <div className="pt-1 border-t border-amber-900/10 dark:border-white/10 space-y-2">
                  {liveGridSession?.active ? (
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2 space-y-1 text-[10px] font-mono tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-emerald-600 dark:text-emerald-400">
                          LIVE GRID ACTIVE · {liveGridSession.pair}
                        </span>
                        <button
                          type="button"
                          onClick={onStopLiveGrid}
                          className="px-2 py-0.5 rounded bg-rose-500 text-white font-bold"
                        >
                          Stop Grid
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                        <span>Grid Profit: +${liveGridSession.realizedGridProfitUsd.toFixed(2)}</span>
                        <span>Trips: {liveGridSession.completedRoundTrips}</span>
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 truncate">
                        {liveGridSession.statusNote}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyGridLevels(gridPlan.levels.map((l) => l.price));
                        onStartLiveGrid(gridConfig);
                      }}
                      className="w-full h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold whitespace-nowrap"
                    >
                      Start Live Auto-Fill Grid Engine ({gridConfig.gridCount} Levels)
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="text-[11px] text-rose-500">{gridPlan.error}</div>
          )}
        </div>
      )}

      {/* TAB 2: SMART SAFETY-ORDER DCA LADDER */}
      {subTab === 'dca' && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
          <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center justify-between">
            <span>Smart Safety-Order DCA Ladder</span>
            <span className="font-mono text-[10px] text-amber-600 dark:text-amber-300 tabular-nums">
              Max Cap ${dcaPlan.maxTotalCapitalUsd} · -{dcaPlan.maxPriceDropCoveredPct}% Drop
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Base ($)</label>
              <input
                type="number"
                value={dcaConfig.baseOrderUsd}
                onChange={(e) => setDcaConfig((p) => ({ ...p, baseOrderUsd: Math.max(5, Number(e.target.value) || 25) }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Safety ($)</label>
              <input
                type="number"
                value={dcaConfig.safetyOrderUsd}
                onChange={(e) => setDcaConfig((p) => ({ ...p, safetyOrderUsd: Math.max(5, Number(e.target.value) || 25) }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Safety Steps</label>
              <input
                type="number"
                min={1}
                max={8}
                value={dcaConfig.maxSafetyOrders}
                onChange={(e) =>
                  setDcaConfig((p) => ({ ...p, maxSafetyOrders: Math.max(1, Math.min(8, Number(e.target.value) || 4)) }))
                }
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Step Drop %</label>
              <input
                type="number"
                step="0.25"
                value={dcaConfig.priceDeviationPct}
                onChange={(e) => setDcaConfig((p) => ({ ...p, priceDeviationPct: Math.max(0.25, Number(e.target.value) || 1.5) }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Vol Scale</label>
              <input
                type="number"
                step="0.1"
                value={dcaConfig.volumeScale}
                onChange={(e) => setDcaConfig((p) => ({ ...p, volumeScale: Math.max(1, Math.min(2.5, Number(e.target.value) || 1.4)) }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-1">Target TP %</label>
              <input
                type="number"
                step="0.25"
                value={dcaConfig.takeProfitPct}
                onChange={(e) => setDcaConfig((p) => ({ ...p, takeProfitPct: Math.max(0.5, Number(e.target.value) || 2.5) }))}
                className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-emerald-500"
              />
            </div>
          </div>

          <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-2 space-y-1 max-h-36 overflow-y-auto font-mono text-[10px] tabular-nums">
            {dcaPlan.steps.map((s) => (
              <div key={s.step} className="flex items-center justify-between gap-2 py-0.5 border-b border-amber-900/6 dark:border-white/6 last:border-b-0">
                <span className="font-bold text-[#18122B] dark:text-white">{s.label}</span>
                <span className="text-slate-500">@{s.triggerPrice} (-{s.triggerDropPct}%)</span>
                <span className="text-amber-600 dark:text-amber-300">${s.orderUsd}</span>
                <span className="text-emerald-500">TP {s.takeProfitPrice}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => onDeployFleetBot('dca', dcaPlan.maxTotalCapitalUsd)}
              className="w-full h-8 rounded-lg royal-gold-cta text-[11px] font-bold whitespace-nowrap"
            >
              Deploy 24/7 Cloud DCA (${dcaPlan.maxTotalCapitalUsd} Cap)
            </button>

            {onStartLiveDca && (
              liveDcaSession?.active ? (
                <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2 space-y-1 text-[10px] font-mono tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      LIVE DCA DEAL · {liveDcaSession.pair}
                    </span>
                    <button
                      type="button"
                      onClick={onStopLiveDca}
                      className="px-2 py-0.5 rounded bg-rose-500 text-white font-bold"
                    >
                      Stop DCA
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                    <span>Avg {liveDcaSession.avgEntryPrice} · TP {liveDcaSession.targetTpPrice}</span>
                    <span>In: ${liveDcaSession.totalInvestedUsd.toFixed(0)}</span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 truncate">
                    {liveDcaSession.statusNote}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartLiveDca(dcaConfig)}
                  className="w-full h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold whitespace-nowrap"
                >
                  Start Live Safety-Order DCA Deal (Now @ {basePx.toFixed(digits)})
                </button>
              )
            )}
          </div>
        </div>
      )}

      {/* TAB 3: VISUAL NO-CODE RULE BUILDER */}
      {subTab === 'nocode' && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={builderSpec.name}
              onChange={(e) => setBuilderSpec((p) => ({ ...p, name: e.target.value }))}
              className="flex-1 h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-bold text-xs text-[#18122B] dark:text-amber-100"
            />
            <select
              value={builderSpec.combinator}
              onChange={(e) => setBuilderSpec((p) => ({ ...p, combinator: e.target.value as 'AND' | 'OR' }))}
              className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] font-bold"
            >
              <option value="AND">ALL (AND)</option>
              <option value="OR">ANY (OR)</option>
            </select>
          </div>

          {copilotEngine && (
            <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
              Compiled via {copilotEngine.replace('_', ' ')} — ready to activate or backtest!
            </div>
          )}

          {/* BUY RULES */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
              <span>IF BUY CONDITIONS ({builderSpec.buyRules.length})</span>
              <button
                type="button"
                onClick={() => addRule('buy')}
                className="inline-flex items-center gap-0.5 hover:underline whitespace-nowrap"
              >
                <Plus className="w-3 h-3" /> Add Rule
              </button>
            </div>
            {builderSpec.buyRules.map((r) => (
              <div key={r.id} className="grid grid-cols-12 gap-1 items-center">
                <select
                  value={r.indicator}
                  onChange={(e) => updateRule('buy', r.id, { indicator: e.target.value as StrategyIndicatorKey })}
                  className="col-span-5 h-7 px-1.5 rounded bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 font-mono text-[10px]"
                >
                  {INDICATORS.map((ind) => (
                    <option key={ind.key} value={ind.key}>
                      {ind.label}
                    </option>
                  ))}
                </select>
                <select
                  value={r.comparator}
                  onChange={(e) => updateRule('buy', r.id, { comparator: e.target.value as StrategyComparator })}
                  className="col-span-3 h-7 px-1 rounded bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 font-mono text-[10px]"
                >
                  {COMPARATORS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="any"
                  value={r.value}
                  onChange={(e) => updateRule('buy', r.id, { value: Number(e.target.value) || 0 })}
                  className="col-span-3 h-7 px-1.5 rounded bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 font-mono text-[10px]"
                />
                <button
                  type="button"
                  onClick={() => removeRule('buy', r.id)}
                  className="col-span-1 text-rose-500 flex justify-center"
                  title="Remove Rule"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          {/* SELL RULES */}
          <div className="space-y-1.5 pt-1 border-t border-amber-900/8 dark:border-white/8">
            <div className="flex items-center justify-between text-[10px] font-bold text-rose-500">
              <span>IF SELL CONDITIONS ({builderSpec.sellRules.length})</span>
              <button
                type="button"
                onClick={() => addRule('sell')}
                className="inline-flex items-center gap-0.5 hover:underline whitespace-nowrap"
              >
                <Plus className="w-3 h-3" /> Add Rule
              </button>
            </div>
            {builderSpec.sellRules.map((r) => (
              <div key={r.id} className="grid grid-cols-12 gap-1 items-center">
                <select
                  value={r.indicator}
                  onChange={(e) => updateRule('sell', r.id, { indicator: e.target.value as StrategyIndicatorKey })}
                  className="col-span-5 h-7 px-1.5 rounded bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 font-mono text-[10px]"
                >
                  {INDICATORS.map((ind) => (
                    <option key={ind.key} value={ind.key}>
                      {ind.label}
                    </option>
                  ))}
                </select>
                <select
                  value={r.comparator}
                  onChange={(e) => updateRule('sell', r.id, { comparator: e.target.value as StrategyComparator })}
                  className="col-span-3 h-7 px-1 rounded bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 font-mono text-[10px]"
                >
                  {COMPARATORS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="any"
                  value={r.value}
                  onChange={(e) => updateRule('sell', r.id, { value: Number(e.target.value) || 0 })}
                  className="col-span-3 h-7 px-1.5 rounded bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 font-mono text-[10px]"
                />
                <button
                  type="button"
                  onClick={() => removeRule('sell', r.id)}
                  className="col-span-1 text-rose-500 flex justify-center"
                  title="Remove Rule"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          {liveRuleEval && (
            <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 px-2.5 py-1.5 flex items-center justify-between font-mono text-[10px]">
              <span className="text-slate-500">Live Rule Evaluation:</span>
              <span
                className={
                  liveRuleEval.signal === 'BUY'
                    ? 'text-emerald-500 font-bold'
                    : liveRuleEval.signal === 'SELL'
                    ? 'text-rose-500 font-bold'
                    : 'text-amber-500 font-bold'
                }
              >
                {liveRuleEval.signal}
                {liveRuleEval.matchedRules.length > 0 ? ` (${liveRuleEval.matchedRules.length} hits)` : ''}
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onSelectStrategy({ ...builderSpec, source: 'visual_builder' })}
              className="h-8 rounded-lg royal-gold-cta text-[11px] font-bold whitespace-nowrap"
            >
              Activate Strategy
            </button>
            <button
              type="button"
              onClick={() => onSelectStrategy(null)}
              className="h-8 rounded-lg border border-amber-900/15 dark:border-white/15 text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap"
            >
              Use Default Quant
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: NATURAL-LANGUAGE AI STRATEGY COPILOT */}
      {subTab === 'copilot' && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
          <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>AI Strategy Copilot (Swahili / English)</span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            Describe your trading rule in plain Swahili or English. Ahraxhy compiles it into safe, auditable, backtestable rules (zero arbitrary code).
          </p>
          <textarea
            rows={3}
            value={copilotPrompt}
            onChange={(e) => setCopilotPrompt(e.target.value)}
            placeholder="Mfano: Nunua kila RSI ikishuka chini ya 32 na ADX ikiwa juu ya 22, weka SL 1.2% na TP 3.6%"
            className="w-full p-2.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-xs text-[#18122B] dark:text-white focus:outline-none"
          />
          <div className="flex flex-wrap gap-1.5">
            {[
              'Nunua RSI <= 32 na Bollinger chini ya 15%, uza RSI >= 68, SL 1.1%, TP 3.0%',
              'Buy clean EMA trend with ADX >= 24 and low chop < 50, SL 1.2%, TP 3.8%',
              'Breakout above VWAP with positive MACD momentum and ADX >= 20',
            ].map((sample, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setCopilotPrompt(sample)}
                className="text-[10px] px-2 py-1 rounded-md bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 text-slate-600 dark:text-amber-200 hover:border-amber-400"
              >
                Preset #{i + 1}
              </button>
            ))}
          </div>
          {copilotError && <div className="text-[11px] text-rose-500">{copilotError}</div>}
          <button
            type="button"
            disabled={copilotLoading || copilotPrompt.trim().length < 6}
            onClick={() => void handleCompileCopilot()}
            className="w-full h-9 rounded-lg royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
          >
            {copilotLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            <span>{copilotLoading ? 'Compiling Safe Strategy Rules...' : 'Compile Strategy Rules'}</span>
          </button>
        </div>
      )}

      {/* TAB 5: ON-CHAIN RUG-PULL & HONEYPOT SECURITY SCANNER */}
      {subTab === 'audit' && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
          <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>On-Chain Honeypot &amp; Rug-Pull Scanner</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={auditChain}
              onChange={(e) => setAuditChain(e.target.value)}
              className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[11px] font-semibold"
            >
              <option value="ethereum">Ethereum</option>
              <option value="bsc">BNB Chain</option>
              <option value="arbitrum">Arbitrum</option>
              <option value="polygon">Polygon</option>
              <option value="base">Base</option>
              <option value="avalanche">Avalanche</option>
            </select>
            <input
              type="text"
              value={auditAddress}
              onChange={(e) => setAuditAddress(e.target.value)}
              placeholder="0x Token Contract Address"
              className="col-span-2 h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px]"
            />
          </div>
          <button
            type="button"
            disabled={auditLoading || !auditAddress.trim()}
            onClick={() => void runTokenAudit()}
            className="w-full h-9 rounded-lg bg-[#18122B] dark:bg-amber-400/20 border border-amber-400/35 text-amber-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
          >
            {auditLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
            <span>{auditLoading ? 'Auditing On-Chain Contract...' : 'Scan Token Contract (GoPlus Live)'}</span>
          </button>

          {auditResult && (
            <div className="space-y-2 pt-1">
              <div
                className={`rounded-lg p-2.5 border flex items-center justify-between ${
                  auditResult.verdict === 'SAFE'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : auditResult.verdict === 'DANGER_HONEYPOT'
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-200'
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                }`}
              >
                <div className="font-bold text-[11px] flex items-center gap-1.5">
                  {auditResult.verdict === 'SAFE' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {auditResult.tokenSymbol ? `${auditResult.tokenSymbol} · ` : ''}
                    {auditResult.verdict.replace(/_/g, ' ')}
                  </span>
                </div>
                <span className="font-mono font-bold tabular-nums">{auditResult.safetyScore}/100</span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] text-center tabular-nums">
                <div className="rounded-lg bg-white dark:bg-[#0B0915] p-1.5 border border-amber-900/8 dark:border-white/8">
                  <div className="text-slate-500">Honeypot</div>
                  <div className={auditResult.isHoneypot ? 'text-rose-500 font-bold' : 'text-emerald-500 font-bold'}>
                    {auditResult.isHoneypot ? 'YES' : 'NO'}
                  </div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0B0915] p-1.5 border border-amber-900/8 dark:border-white/8">
                  <div className="text-slate-500">Buy / Sell Tax</div>
                  <div className="font-bold">
                    {auditResult.buyTaxPct}% / {auditResult.sellTaxPct}%
                  </div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0B0915] p-1.5 border border-amber-900/8 dark:border-white/8">
                  <div className="text-slate-500">Holders / LP</div>
                  <div className="font-bold">
                    {auditResult.holderCount.toLocaleString()} · {auditResult.lpLockedPct}%
                  </div>
                </div>
              </div>

              {auditResult.warnings.length > 0 && (
                <ul className="space-y-1 text-[10px] text-amber-700 dark:text-amber-300">
                  {auditResult.warnings.map((w, i) => (
                    <li key={i} className="flex items-start gap-1">
                      <AlertOctagon className="w-3 h-3 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 2. PHASE 2: CONNECTORS HUB (CEX / PERP DEX / FOREX + TRADINGVIEW + ERC-4337)
// =========================================================================

const VENUE_OPTIONS: Array<{ id: ConnectorVenueId; label: string; group: string }> = [
  { id: 'binance', label: 'Binance Global (CEX)', group: 'CEX' },
  { id: 'bybit', label: 'Bybit Unified (CEX)', group: 'CEX' },
  { id: 'okx', label: 'OKX Exchange (CEX)', group: 'CEX' },
  { id: 'coinbase', label: 'Coinbase Advanced (CEX)', group: 'CEX' },
  { id: 'hyperliquid', label: 'Hyperliquid (Perp DEX)', group: 'Perps' },
  { id: 'gmx_v2', label: 'GMX v2 Arbitrum (Perp DEX)', group: 'Perps' },
  { id: 'oanda', label: 'OANDA Forex (Micro-Lots)', group: 'Forex' },
  { id: 'ctrader_mt5', label: 'cTrader / MT5 Bridge', group: 'Forex' },
];

export function ConnectorsHubView({
  sessionToken,
  activePairSymbol,
  onNotify,
}: {
  sessionToken: string;
  activePairSymbol: string;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}) {
  const [subTab, setSubTab] = useState<'venues' | 'webhook' | 'erc4337'>('venues');

  // Exchange Connectors
  const [connectors, setConnectors] = useState<ExchangeConnectorSummary[]>([]);
  const [venue, setVenue] = useState<ConnectorVenueId>('binance');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [testnet, setTestnet] = useState(true);
  const [savingConn, setSavingConn] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [syncingBalId, setSyncingBalId] = useState<string | null>(null);
  const [balancesByConn, setBalancesByConn] = useState<Record<string, ConnectorBalanceItem[]>>({});
  const [orderConnId, setOrderConnId] = useState<string>('');
  const [orderSymbol, setOrderSymbol] = useState<string>(activePairSymbol.replace('/', ''));
  const [orderNotionalUsd, setOrderNotionalUsd] = useState<number>(25);
  const [executingOrder, setExecutingOrder] = useState(false);
  const [lastOrderReceipt, setLastOrderReceipt] = useState<ConnectorOrderResult | null>(null);

  // TradingView Webhook
  const [webhook, setWebhook] = useState<TradingViewWebhookConfig | null>(null);
  const [copiedHook, setCopiedHook] = useState(false);
  const [testingHook, setTestingHook] = useState(false);

  // ERC-4337 Session Keys
  const [sessionKeys, setSessionKeys] = useState<Erc4337SessionKeyPolicy[]>([]);
  const [skChain, setSkChain] = useState<'arbitrum' | 'polygon' | 'base' | 'ethereum'>('arbitrum');
  const [skPerTrade, setSkPerTrade] = useState(100);
  const [skDailyCap, setSkDailyCap] = useState(500);
  const [skExpiryHours, setSkExpiryHours] = useState(72);
  const [creatingSk, setCreatingSk] = useState(false);

  const loadAll = useCallback(async () => {
    const headers = { Accept: 'application/json', 'X-Ahraxhy-Session': sessionToken };
    try {
      const [cRes, wRes, sRes] = await Promise.all([
        fetch('/api/terminal/connectors', { credentials: 'same-origin', headers }),
        fetch('/api/terminal/webhook/config', { credentials: 'same-origin', headers }),
        fetch('/api/terminal/session-keys', { credentials: 'same-origin', headers }),
      ]);
      if (cRes.ok) {
        const d = (await cRes.json()) as { connectors?: ExchangeConnectorSummary[] };
        if (Array.isArray(d.connectors)) setConnectors(d.connectors);
      }
      if (wRes.ok) {
        const d = (await wRes.json()) as { webhook?: TradingViewWebhookConfig };
        if (d.webhook) setWebhook(d.webhook);
      }
      if (sRes.ok) {
        const d = (await sRes.json()) as { sessionKeys?: Erc4337SessionKeyPolicy[] };
        if (Array.isArray(d.sessionKeys)) setSessionKeys(d.sessionKeys);
      }
    } catch {
      // silent load
    }
  }, [sessionToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveConnector = async () => {
    if (!apiKey.trim() || !apiSecret.trim() || savingConn) return;
    setSavingConn(true);
    try {
      const res = await fetch('/api/terminal/connectors/save', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ venue, apiKey: apiKey.trim(), apiSecret: apiSecret.trim(), testnet }),
      });
      const data = (await res.json()) as { ok?: boolean; connectors?: ExchangeConnectorSummary[]; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Unable to save connector');
      if (data.connectors) setConnectors(data.connectors);
      setApiKey('');
      setApiSecret('');
      onNotify(`${venue.toUpperCase()} API encrypted (AES-256-GCM) & linked`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSavingConn(false);
    }
  };

  const handleTestConnector = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch('/api/terminal/connectors/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ id }),
      });
      const data = (await res.json()) as { connectors?: ExchangeConnectorSummary[] };
      if (data.connectors) setConnectors(data.connectors);
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteConnector = async (id: string) => {
    const res = await fetch(`/api/terminal/connectors/${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-Ahraxhy-Session': sessionToken },
    });
    const data = (await res.json()) as { connectors?: ExchangeConnectorSummary[] };
    if (data.connectors) setConnectors(data.connectors);
  };

  const handleSyncBalances = async (id: string) => {
    setSyncingBalId(id);
    try {
      const res = await fetch('/api/terminal/connectors/balances', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ id }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        balances?: ConnectorBalanceItem[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'Unable to sync venue balances', 'error');
        return;
      }
      setBalancesByConn((prev) => ({ ...prev, [id]: data.balances || [] }));
      onNotify(`Synced ${(data.balances || []).length} live balance(s) from venue`, 'success');
    } catch {
      onNotify('Balance sync request failed', 'error');
    } finally {
      setSyncingBalId(null);
    }
  };

  const handleExecuteSignedOrder = async (side: 'buy' | 'sell') => {
    const targetId = orderConnId || connectors[0]?.id;
    if (!targetId || executingOrder) return;
    setExecutingOrder(true);
    setLastOrderReceipt(null);
    try {
      const res = await fetch('/api/terminal/connectors/execute', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({
          id: targetId,
          symbol: orderSymbol.trim() || activePairSymbol,
          side,
          notionalUsd: Math.max(5, orderNotionalUsd || 25),
        }),
      });
      const data = (await res.json()) as ConnectorOrderResult;
      setLastOrderReceipt(data);
      if (data.ok) {
        onNotify(data.statusNote || `Signed ${side.toUpperCase()} executed`, 'success');
      } else {
        onNotify(data.error || 'Signed venue order rejected', 'error');
      }
    } catch {
      onNotify('Signed order network error', 'error');
    } finally {
      setExecutingOrder(false);
    }
  };

  const handleRotateWebhook = async () => {
    const res = await fetch('/api/terminal/webhook/rotate', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Ahraxhy-Session': sessionToken,
      },
      body: JSON.stringify({}),
    });
    const data = (await res.json()) as { webhook?: TradingViewWebhookConfig };
    if (data.webhook) {
      setWebhook(data.webhook);
      onNotify('New TradingView Webhook Secret generated — copy and save it now', 'info');
    }
  };

  const handleTestWebhook = async () => {
    if (!webhook || testingHook) return;
    setTestingHook(true);
    try {
      const res = await fetch(`/api/terminal/webhook/ingest/${webhook.hookId}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({
          testFromOwner: true,
          symbol: activePairSymbol,
          action: 'BUY',
        }),
      });
      const data = (await res.json()) as { ok?: boolean; recentAlerts?: TradingViewWebhookConfig['recentAlerts'] };
      if (data.ok && data.recentAlerts) {
        setWebhook((prev) => (prev ? { ...prev, recentAlerts: data.recentAlerts! } : prev));
        onNotify(`Test TradingView BUY alert verified for ${activePairSymbol}`, 'success');
      }
    } finally {
      setTestingHook(false);
    }
  };

  const handleCreateSessionKey = async () => {
    if (creatingSk) return;
    setCreatingSk(true);
    try {
      const res = await fetch('/api/terminal/session-keys/create', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({
          chainId: skChain,
          maxPerTradeUsd: skPerTrade,
          maxDailyUsd: skDailyCap,
          expiryHours: skExpiryHours,
          allowedPairs: [activePairSymbol, 'EUR/USD', 'BTC/USDT'],
        }),
      });
      const data = (await res.json()) as { sessionKeys?: Erc4337SessionKeyPolicy[] };
      if (data.sessionKeys) {
        setSessionKeys(data.sessionKeys);
        onNotify('ERC-4337 Scoped Session Key Policy created (Master key stays on device)', 'success');
      }
    } finally {
      setCreatingSk(false);
    }
  };

  const handleRevokeSessionKey = async (id: string) => {
    const res = await fetch('/api/terminal/session-keys/revoke', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Ahraxhy-Session': sessionToken,
      },
      body: JSON.stringify({ id }),
    });
    const data = (await res.json()) as { sessionKeys?: Erc4337SessionKeyPolicy[] };
    if (data.sessionKeys) setSessionKeys(data.sessionKeys);
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-[10px] font-bold">
        {(
          [
            { id: 'venues', label: 'CEX / Perps / FX', icon: Link2 },
            { id: 'webhook', label: 'TradingView Hook', icon: Webhook },
            { id: 'erc4337', label: 'ERC-4337 Keys', icon: KeyRound },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`py-1.5 px-1.5 rounded-lg inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-amber-400/20 text-[#18122B] dark:text-amber-200'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* VENUES: CEX + PERPS + FOREX BROKERS */}
      {subTab === 'venues' && (
        <div className="space-y-2.5">
          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2">
            <div className="font-bold text-[#18122B] dark:text-amber-100">
              Global Exchange, Perp DEX &amp; Forex Broker Vault
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Always create API keys with <strong>Trade Only (Withdraw DISABLED)</strong>. Keys are encrypted at rest with AES-256-GCM and never returned in plain text.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={venue}
                onChange={(e) => setVenue(e.target.value as ConnectorVenueId)}
                className="col-span-2 h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[11px] font-semibold"
              >
                {VENUE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="API Key / Account Token"
                className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px]"
              />
              <input
                type="password"
                value={apiSecret}
                onChange={(e) => setApiSecret(e.target.value)}
                placeholder="API Secret"
                className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px]"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-[10px] cursor-pointer text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={testnet}
                  onChange={(e) => setTestnet(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Use Sandbox / Testnet Mode</span>
              </label>
              <button
                type="button"
                disabled={savingConn || !apiKey.trim() || !apiSecret.trim()}
                onClick={() => void handleSaveConnector()}
                className="h-8 px-3 rounded-lg royal-gold-cta text-[11px] font-bold disabled:opacity-45 whitespace-nowrap"
              >
                {savingConn ? 'Encrypting...' : 'Encrypt & Connect'}
              </button>
            </div>
          </div>

          {connectors.length > 0 && (
            <div className="space-y-1.5">
              {connectors.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-1 text-[10px] font-mono tabular-nums"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#18122B] dark:text-amber-100">
                      {c.label} {c.testnet ? '(TESTNET)' : '(LIVE)'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={syncingBalId === c.id}
                        onClick={() => void handleSyncBalances(c.id)}
                        className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-bold"
                      >
                        {syncingBalId === c.id ? 'Syncing...' : 'Balances'}
                      </button>
                      <button
                        type="button"
                        disabled={testingId === c.id}
                        onClick={() => void handleTestConnector(c.id)}
                        className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold"
                      >
                        {testingId === c.id ? 'Pinging...' : 'Test Ping'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteConnector(c.id)}
                        className="text-rose-500"
                        title="Remove Connector"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="text-slate-500">
                    Key: {c.maskedKey}
                    {c.lastLatencyMs ? ` · ${c.lastLatencyMs}ms` : ''}
                  </div>
                  {c.lastMessage && (
                    <div className={c.status === 'error' ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}>
                      {c.lastMessage}
                    </div>
                  )}
                  {Array.isArray(balancesByConn[c.id]) && balancesByConn[c.id].length > 0 && (
                    <div className="pt-1 border-t border-amber-900/10 dark:border-white/10 flex flex-wrap gap-2 text-[10px]">
                      {balancesByConn[c.id].slice(0, 6).map((b) => (
                        <span
                          key={b.asset}
                          className="px-1.5 py-0.5 rounded bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 text-slate-800 dark:text-amber-200"
                        >
                          {b.asset}: {b.free.toFixed(b.free >= 10 ? 2 : 4)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              {/* SIGNED DIRECT VENUE ORDER EXECUTION TICKET */}
              <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/20 p-3 space-y-2">
                <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center justify-between">
                  <span>Signed Direct Venue Execution (HMAC / OANDA)</span>
                  <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                    Live / Testnet Ready
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <select
                    value={orderConnId || connectors[0]?.id || ''}
                    onChange={(e) => setOrderConnId(e.target.value)}
                    className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[10px] font-bold"
                  >
                    {connectors.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.venue.toUpperCase()} {c.testnet ? '(TEST)' : '(LIVE)'}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={orderSymbol}
                    onChange={(e) => setOrderSymbol(e.target.value.toUpperCase())}
                    placeholder="BTCUSDT / EUR_USD"
                    className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px]"
                  />
                  <input
                    type="number"
                    min={5}
                    value={orderNotionalUsd}
                    onChange={(e) => setOrderNotionalUsd(Math.max(5, Number(e.target.value) || 25))}
                    placeholder="USD"
                    className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={executingOrder}
                    onClick={() => void handleExecuteSignedOrder('buy')}
                    className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold disabled:opacity-50 whitespace-nowrap"
                  >
                    {executingOrder ? 'Signing...' : 'Signed Market BUY'}
                  </button>
                  <button
                    type="button"
                    disabled={executingOrder}
                    onClick={() => void handleExecuteSignedOrder('sell')}
                    className="h-8 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold disabled:opacity-50 whitespace-nowrap"
                  >
                    {executingOrder ? 'Signing...' : 'Signed Market SELL'}
                  </button>
                </div>
                {lastOrderReceipt && (
                  <div
                    className={`rounded-lg p-2 font-mono text-[10px] ${
                      lastOrderReceipt.ok
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-500/10 text-rose-600 dark:text-rose-300'
                    }`}
                  >
                    {lastOrderReceipt.statusNote || lastOrderReceipt.error}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TRADINGVIEW WEBHOOK RECEIVER */}
      {subTab === 'webhook' && webhook && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-[#18122B] dark:text-amber-100">TradingView Pine Alert Bridge</span>
            <button
              type="button"
              onClick={() => void handleRotateWebhook()}
              className="text-[10px] font-mono text-amber-600 dark:text-amber-300 hover:underline inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Rotate Secret
            </button>
          </div>
          <div className="space-y-1">
            <div className="text-[10px] text-slate-500">Webhook URL (paste into TradingView Alert)</div>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 font-mono text-[10px] truncate bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 rounded-lg px-2 py-1.5">
                {webhook.webhookUrl}
              </div>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafe(webhook.webhookUrl);
                  if (ok) {
                    setCopiedHook(true);
                    setTimeout(() => setCopiedHook(false), 1500);
                  }
                }}
                className="h-7 px-2 rounded-lg bg-[#18122B] dark:bg-amber-400/20 text-amber-200 text-[10px] font-bold inline-flex items-center gap-1"
              >
                {copiedHook ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>Copy</span>
              </button>
            </div>
          </div>

          <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2 font-mono text-[10px] text-slate-600 dark:text-slate-300 break-all">
            {`{"secret":"${webhook.secretFull || webhook.secretMasked}","symbol":"{{ticker}}","action":"BUY","price":{{close}}}`}
          </div>

          <button
            type="button"
            disabled={testingHook}
            onClick={() => void handleTestWebhook()}
            className="w-full h-8 rounded-lg royal-gold-cta text-[11px] font-bold inline-flex items-center justify-center gap-1.5"
          >
            <Send className="w-3 h-3" />
            <span>{testingHook ? 'Sending...' : `Send Test Alert (${activePairSymbol})`}</span>
          </button>

          {webhook.recentAlerts.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-amber-900/8 dark:border-white/8 max-h-32 overflow-y-auto font-mono text-[10px]">
              {webhook.recentAlerts.slice(0, 6).map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2">
                  <span className="truncate">
                    <strong className="text-emerald-500">{a.action}</strong> {a.symbol} · {a.status}
                  </span>
                  <span className="text-slate-400 shrink-0">
                    {new Date(a.receivedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ERC-4337 SCOPED SESSION KEYS */}
      {subTab === 'erc4337' && (
        <div className="space-y-2.5">
          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2">
            <div className="font-bold text-[#18122B] dark:text-amber-100">
              ERC-4337 Non-Custodial 24/7 Session Key Policies
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Define strict on-chain trade-only spending caps &amp; expiry for 24/7 autonomous execution. Your master seed phrase NEVER leaves your device and withdrawals are impossible.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-500 block mb-1">Network</label>
                <select
                  value={skChain}
                  onChange={(e) => setSkChain(e.target.value as 'arbitrum' | 'polygon' | 'base' | 'ethereum')}
                  className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[11px]"
                >
                  <option value="arbitrum">Arbitrum</option>
                  <option value="polygon">Polygon</option>
                  <option value="base">Base</option>
                  <option value="ethereum">Ethereum</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block mb-1">Expiry (Hours)</label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={skExpiryHours}
                  onChange={(e) => setSkExpiryHours(Math.max(1, Number(e.target.value) || 72))}
                  className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block mb-1">Max / Trade ($)</label>
                <input
                  type="number"
                  min={5}
                  value={skPerTrade}
                  onChange={(e) => setSkPerTrade(Math.max(5, Number(e.target.value) || 100))}
                  className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 block mb-1">Max Daily Cap ($)</label>
                <input
                  type="number"
                  min={10}
                  value={skDailyCap}
                  onChange={(e) => setSkDailyCap(Math.max(10, Number(e.target.value) || 500))}
                  className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px]"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={creatingSk}
              onClick={() => void handleCreateSessionKey()}
              className="w-full h-8 rounded-lg royal-gold-cta text-[11px] font-bold"
            >
              {creatingSk ? 'Minting Scoped Policy...' : 'Mint Scoped ERC-4337 Session Policy'}
            </button>
          </div>

          {sessionKeys.map((sk) => (
            <div
              key={sk.id}
              className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-1 font-mono text-[10px] tabular-nums"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#18122B] dark:text-amber-100">
                  {sk.chainId.toUpperCase()} · {shortenAddress(sk.sessionPublicKey, 6, 4)}
                </span>
                {sk.active ? (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSessionKey(sk.id)}
                    className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold"
                  >
                    Revoke
                  </button>
                ) : (
                  <span className="text-slate-400">REVOKED</span>
                )}
              </div>
              <div className="text-slate-500">
                Caps: ${sk.maxPerTradeUsd}/trade · ${sk.maxDailyUsd}/day · Exp {new Date(sk.expiresAt).toLocaleDateString()}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 3. PHASE 3: VERIFIED STRATEGY MARKETPLACE & COPY-TRADING TEMPLATES
// =========================================================================

export function MarketplaceView({
  sessionToken,
  activeStrategy,
  onCloneStrategy,
  onNotify,
}: {
  sessionToken: string;
  activeStrategy: CustomStrategySpec | null;
  onCloneStrategy: (spec: CustomStrategySpec) => void;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}) {
  const [community, setCommunity] = useState<MarketplaceStrategyItem[]>([]);
  const [shadowId, setShadowId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);

  const loadMarket = useCallback(async () => {
    try {
      const res = await fetch('/api/terminal/marketplace', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-Ahraxhy-Session': sessionToken },
      });
      if (res.ok) {
        const data = (await res.json()) as { communityStrategies?: MarketplaceStrategyItem[] };
        if (Array.isArray(data.communityStrategies)) setCommunity(data.communityStrategies);
      }
    } catch {
      // silent
    }
  }, [sessionToken]);

  useEffect(() => {
    void loadMarket();
  }, [loadMarket]);

  const allItems = useMemo(() => [...community, ...VERIFIED_STRATEGY_TEMPLATES], [community]);

  const handlePublish = async () => {
    const specToPublish = activeStrategy || VERIFIED_STRATEGY_TEMPLATES[0].spec;
    setPublishing(true);
    try {
      const res = await fetch('/api/terminal/marketplace/publish', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ spec: specToPublish }),
      });
      const data = (await res.json()) as { ok?: boolean; communityStrategies?: MarketplaceStrategyItem[] };
      if (data.ok && data.communityStrategies) {
        setCommunity(data.communityStrategies);
        onNotify(`Published "${specToPublish.name}" to Verified Marketplace`, 'success');
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleClone = async (item: MarketplaceStrategyItem) => {
    onCloneStrategy({ ...item.spec, source: 'marketplace' });
    onNotify(`Cloned "${item.spec.name}" — now active in Bot & Backtester`, 'success');
    try {
      await fetch('/api/terminal/marketplace/clone', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ id: item.id }),
      });
    } catch {
      // non-fatal
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 flex items-center justify-between gap-2">
        <div>
          <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center gap-1.5">
            <Store className="w-3.5 h-3.5 text-amber-500" />
            <span>Verified Bot Strategy Marketplace</span>
          </div>
          <div className="text-[10px] text-slate-500">
            Audited quant rules · 1-click Clone or A/B Shadow Compare
          </div>
        </div>
        <button
          type="button"
          disabled={publishing}
          onClick={() => void handlePublish()}
          className="h-8 px-2.5 rounded-lg royal-gold-cta text-[10px] font-bold whitespace-nowrap"
        >
          {publishing ? 'Publishing...' : 'Publish Active'}
        </button>
      </div>

      <div className="space-y-2">
        {allItems.map((item) => {
          const isShadow = shadowId === item.id;
          return (
            <div
              key={item.id}
              className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-3 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center gap-1">
                    <span>{item.spec.name}</span>
                    {item.verified && <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    by {item.author} · {item.bestRegime} · {item.clonesCount.toLocaleString()} clones
                  </div>
                </div>
                <span className="font-mono text-[10px] font-bold text-emerald-500 tabular-nums shrink-0">
                  Sharpe {item.sharpeRatio}
                </span>
              </div>

              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                {item.spec.description}
              </p>

              <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] text-center tabular-nums">
                <div className="rounded bg-white dark:bg-[#0B0915] py-1 border border-amber-900/8 dark:border-white/8">
                  WR <strong className="text-[#18122B] dark:text-white">{item.winRatePct}%</strong>
                </div>
                <div className="rounded bg-white dark:bg-[#0B0915] py-1 border border-amber-900/8 dark:border-white/8">
                  Max DD <strong className="text-rose-500">-{item.maxDrawdownPct}%</strong>
                </div>
                <div className="rounded bg-white dark:bg-[#0B0915] py-1 border border-amber-900/8 dark:border-white/8">
                  SL/TP <strong>{item.spec.stopLossPct}/{item.spec.takeProfitPct}%</strong>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleClone(item)}
                  className="h-8 rounded-lg royal-gold-cta text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Zap className="w-3 h-3" />
                  <span>Clone &amp; Apply</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShadowId(isShadow ? null : item.id);
                    onNotify(
                      isShadow ? 'A/B Shadow compare cleared' : `Shadowing "${item.spec.name}" alongside active strategy`,
                      'info'
                    );
                  }}
                  className={`h-8 rounded-lg border text-[11px] font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                    isShadow
                      ? 'bg-sky-500/15 border-sky-500/35 text-sky-600 dark:text-sky-300'
                      : 'border-amber-900/12 dark:border-white/12 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Activity className="w-3 h-3" />
                  <span>{isShadow ? 'A/B Shadow ON' : 'A/B Shadow'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
