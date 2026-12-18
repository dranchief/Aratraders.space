import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Cpu,
  Crosshair,
  Flame,
  Gauge,
  Layers,
  Radar,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Waves,
  Zap,
} from 'lucide-react';
import {
  analyzeOrderbookWallsAndLiquidations,
  analyzeSmartMoneyConcepts,
  AutoSniperConfig,
  BotJournalTrade,
  computeDynamicKellyAndEquityGuard,
  computePortfolioRebalancePlan,
  computeVolumeProfileAndCvd,
  CrossExchangeArbItem,
  FundingArbItem,
  HyperoptCandidate,
  MarketSentimentSnapshot,
  ScreenerPairItem,
  SimpleCandle,
  TriangularArbItem,
} from '../lib/botProEngine';

type AlphaSubTab = 'screener' | 'smc' | 'hyperopt' | 'arb' | 'portfolio';

interface AlphaIntelligenceViewProps {
  pair: string;
  marketType: 'forex' | 'crypto';
  interval: string;
  candles: SimpleCandle[];
  digits: number;
  sessionToken: string | null;
  journalTrades: BotJournalTrade[];
  riskPerTradePct: number;
  currentPrice: number;
  bids?: Array<{ price: number; amount: number }>;
  asks?: Array<{ price: number; amount: number }>;
  showSmcOnChart: boolean;
  onToggleSmcOnChart: () => void;
  mevProtectEnabled: boolean;
  onToggleMevProtect: () => void;
  kellyGuardEnabled: boolean;
  onToggleKellyGuard: () => void;
  walletHoldings?: Array<{ symbol: string; usdValue: number }>;
  onApplyHyperoptParams: (candidate: HyperoptCandidate) => void;
  autoSniperConfig?: AutoSniperConfig;
  onUpdateAutoSniper?: (next: AutoSniperConfig) => void;
  onRunAutoSniperNow?: () => void;
  sniperRunning?: boolean;
  onSelectScreenerPair?: (pair: string, marketType: 'forex' | 'crypto') => void;
}

const CORR_ASSETS = ['BTC', 'ETH', 'SOL', 'EUR', 'GBP', 'XAU'] as const;
const CORR_MATRIX: Record<string, Record<string, number>> = {
  BTC: { BTC: 1.0, ETH: 0.88, SOL: 0.81, EUR: 0.24, GBP: 0.22, XAU: 0.19 },
  ETH: { BTC: 0.88, ETH: 1.0, SOL: 0.84, EUR: 0.26, GBP: 0.24, XAU: 0.15 },
  SOL: { BTC: 0.81, ETH: 0.84, SOL: 1.0, EUR: 0.21, GBP: 0.19, XAU: 0.11 },
  EUR: { BTC: 0.24, ETH: 0.26, SOL: 0.21, EUR: 1.0, GBP: 0.86, XAU: 0.54 },
  GBP: { BTC: 0.22, ETH: 0.24, SOL: 0.19, EUR: 0.86, GBP: 1.0, XAU: 0.48 },
  XAU: { BTC: 0.19, ETH: 0.15, SOL: 0.11, EUR: 0.54, GBP: 0.48, XAU: 1.0 },
};

function fmtPx(v: number, digits = 2): string {
  if (!Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1000) return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v.toFixed(Math.max(2, Math.min(5, digits)));
}

function fmtCompactUsd(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '$0';
  if (v >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(0)}`;
}

export function AlphaIntelligenceView({
  pair,
  marketType,
  interval,
  candles,
  digits,
  sessionToken,
  journalTrades,
  riskPerTradePct,
  currentPrice,
  bids = [],
  asks = [],
  showSmcOnChart,
  onToggleSmcOnChart,
  mevProtectEnabled,
  onToggleMevProtect,
  kellyGuardEnabled,
  onToggleKellyGuard,
  walletHoldings = [],
  onApplyHyperoptParams,
  autoSniperConfig,
  onUpdateAutoSniper,
  onRunAutoSniperNow,
  sniperRunning = false,
  onSelectScreenerPair,
}: AlphaIntelligenceViewProps) {
  const [subTab, setSubTab] = useState<AlphaSubTab>('screener');

  // Screener state
  const [screenerItems, setScreenerItems] = useState<ScreenerPairItem[]>([]);
  const [screenerFilter, setScreenerFilter] = useState<'all' | 'crypto' | 'forex'>('all');
  const [screenerLoading, setScreenerLoading] = useState(false);
  const [screenerErr, setScreenerErr] = useState<string | null>(null);

  // Hyperopt state
  const [hyperoptResults, setHyperoptResults] = useState<HyperoptCandidate[]>([]);
  const [hyperoptSummary, setHyperoptSummary] = useState<string | null>(null);
  const [hyperoptLoading, setHyperoptLoading] = useState(false);
  const [appliedRank, setAppliedRank] = useState<number | null>(null);

  // Funding & Arbitrage state
  const [fundingItems, setFundingItems] = useState<FundingArbItem[]>([]);
  const [crossArb, setCrossArb] = useState<CrossExchangeArbItem[]>([]);
  const [triArb, setTriArb] = useState<TriangularArbItem[]>([]);
  const [arbLoading, setArbLoading] = useState(false);

  // Sentiment & MEV state
  const [sentiment, setSentiment] = useState<MarketSentimentSnapshot | null>(null);
  const [sentimentLoading, setSentimentLoading] = useState(false);

  // Portfolio Rebalancer target weights
  const [targetWeights, setTargetWeights] = useState<Record<string, number>>({
    BTC: 35,
    ETH: 25,
    SOL: 15,
    USDC: 25,
  });

  // Live SMC, Volume Profile / CVD & Orderbook Walls / Liquidation Radar computed from live candles + orderbook
  const smc = useMemo(() => analyzeSmartMoneyConcepts(candles, digits), [candles, digits]);
  const vpCvd = useMemo(() => computeVolumeProfileAndCvd(candles, digits, 16), [candles, digits]);
  const liquidityRadar = useMemo(
    () =>
      analyzeOrderbookWallsAndLiquidations({
        currentPrice: currentPrice || candles[candles.length - 1]?.close || 0,
        bids,
        asks,
        candles,
        digits,
        isForex: marketType === 'forex',
      }),
    [currentPrice, bids, asks, candles, digits, marketType]
  );
  const kellyGuard = useMemo(
    () => computeDynamicKellyAndEquityGuard(journalTrades, riskPerTradePct),
    [journalTrades, riskPerTradePct]
  );

  // Portfolio rebalancer rows
  const rebalancePlan = useMemo(() => {
    const holdingMap = new Map<string, number>();
    walletHoldings.forEach((h) => {
      const sym = String(h.symbol || '').toUpperCase();
      holdingMap.set(sym, (holdingMap.get(sym) || 0) + Math.max(0, Number(h.usdValue) || 0));
    });
    const hasWalletUsd = Array.from(holdingMap.values()).some((v) => v > 1);
    const items = Object.entries(targetWeights).map(([sym, targetWeightPct]) => ({
      symbol: sym,
      currentUsd: hasWalletUsd
        ? holdingMap.get(sym) || 0
        : sym === 'USDC'
        ? 450
        : sym === 'BTC'
        ? 310
        : sym === 'ETH'
        ? 180
        : 60,
      targetWeightPct,
    }));
    return {
      isRealWallet: hasWalletUsd,
      ...computePortfolioRebalancePlan(items, 2.0),
    };
  }, [walletHoldings, targetWeights]);

  const authHeaders = useMemo(
    () => ({
      Accept: 'application/json',
      ...(sessionToken ? { 'X-Ahraxhy-Session': sessionToken } : {}),
    }),
    [sessionToken]
  );

  const fetchScreener = async () => {
    setScreenerLoading(true);
    setScreenerErr(null);
    try {
      const res = await fetch('/api/terminal/screener', {
        credentials: 'same-origin',
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load live screener');
      setScreenerItems(Array.isArray(data.items) ? data.items : []);
    } catch (e: unknown) {
      setScreenerErr(e instanceof Error ? e.message : 'Screener offline');
    } finally {
      setScreenerLoading(false);
    }
  };

  const runHyperopt = async () => {
    setHyperoptLoading(true);
    setAppliedRank(null);
    setHyperoptSummary(null);
    try {
      const normalizedSymbol =
        marketType === 'forex'
          ? pair.replace(/[^A-Za-z]/g, '').toUpperCase()
          : pair.replace(/[^A-Za-z0-9]/g, '').toUpperCase().replace(/USDC$/, 'USDT');
      const res = await fetch('/api/terminal/hyperopt', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          symbol: normalizedSymbol,
          marketType,
          interval: ['15m', '1h', '4h', '1d'].includes(interval) ? interval : '1h',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Hyperopt failed');
      const list = Array.isArray(data.topCandidates)
        ? data.topCandidates
        : Array.isArray(data.candidates)
        ? data.candidates
        : [];
      setHyperoptResults(list);
      setHyperoptSummary(
        `Scanned ${data.combinationsTested || 36} combos across ${data.barsAnalyzed || 260} live candles (70% Train / 30% Walk-Forward OOS).`
      );
    } catch (e: unknown) {
      setHyperoptSummary(e instanceof Error ? e.message : 'Optimizer error');
    } finally {
      setHyperoptLoading(false);
    }
  };

  const fetchFundingAndArb = async () => {
    setArbLoading(true);
    try {
      const [fRes, aRes] = await Promise.all([
        fetch('/api/terminal/funding-arb', { credentials: 'same-origin', headers: authHeaders }),
        fetch('/api/terminal/arbitrage', { credentials: 'same-origin', headers: authHeaders }),
      ]);
      if (fRes.ok) {
        const fData = await fRes.json();
        setFundingItems(Array.isArray(fData.items) ? fData.items : []);
      }
      if (aRes.ok) {
        const aData = await aRes.json();
        setCrossArb(Array.isArray(aData.crossExchange) ? aData.crossExchange : []);
        setTriArb(Array.isArray(aData.triangular) ? aData.triangular : []);
      }
    } finally {
      setArbLoading(false);
    }
  };

  const fetchSentiment = async () => {
    setSentimentLoading(true);
    try {
      const res = await fetch('/api/terminal/sentiment-mev', {
        credentials: 'same-origin',
        headers: authHeaders,
      });
      if (res.ok) {
        const data = await res.json();
        setSentiment(data);
      }
    } finally {
      setSentimentLoading(false);
    }
  };

  useEffect(() => {
    if (subTab === 'screener' && screenerItems.length === 0) {
      fetchScreener();
    } else if (subTab === 'arb' && fundingItems.length === 0 && crossArb.length === 0) {
      fetchFundingAndArb();
    } else if (subTab === 'portfolio' && !sentiment) {
      fetchSentiment();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab]);

  const filteredScreener = useMemo(() => {
    if (screenerFilter === 'all') return screenerItems;
    return screenerItems.filter((it) => it.marketType === screenerFilter);
  }, [screenerItems, screenerFilter]);

  const subTabs: Array<{ id: AlphaSubTab; label: string; icon: typeof Radar }> = [
    { id: 'screener', label: 'Screener', icon: Radar },
    { id: 'smc', label: 'SMC & Vol', icon: Layers },
    { id: 'hyperopt', label: 'Hyperopt', icon: Cpu },
    { id: 'arb', label: 'Funding/Arb', icon: Flame },
    { id: 'portfolio', label: 'Kelly & Guard', icon: Scale },
  ];

  return (
    <div className="space-y-3">
      {/* Compact single-line institutional sub-tab bar */}
      <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0D131F] border border-slate-200 dark:border-white/10">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-white dark:bg-amber-500/20 text-slate-900 dark:text-amber-300 border border-slate-200 dark:border-amber-400/30 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. MULTI-PAIR LIVE OPPORTUNITY SCREENER */}
      {subTab === 'screener' && (
        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Radar className="w-3.5 h-3.5 text-emerald-500" />
                Live Multi-Pair Opportunity Screener
              </h4>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                14 live Forex + Crypto markets ranked by quantitative signal & safety score
              </p>
            </div>
            <button
              type="button"
              onClick={fetchScreener}
              disabled={screenerLoading}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 flex items-center gap-1 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${screenerLoading ? 'animate-spin' : ''}`} />
              Scan
            </button>
          </div>

          {/* Multi-Pair Auto-Sniper Control Strip */}
          {autoSniperConfig && onUpdateAutoSniper && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06] p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Crosshair className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    Multi-Pair Auto-Sniper (14 Markets)
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Hufungua nafasi moja kwa moja kwenye pair #1 yenye STRONG BUY/SELL (Safety ≥ {autoSniperConfig.minSafetyScore}, ADX ≥ {autoSniperConfig.minAdx})
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {onRunAutoSniperNow && (
                    <button
                      type="button"
                      onClick={onRunAutoSniperNow}
                      disabled={sniperRunning}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-[10px] font-bold whitespace-nowrap disabled:opacity-60"
                    >
                      {sniperRunning ? 'Sniping...' : 'Snipe #1 Now'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateAutoSniper({
                        ...autoSniperConfig,
                        enabled: !autoSniperConfig.enabled,
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors ${
                      autoSniperConfig.enabled
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {autoSniperConfig.enabled ? 'Auto-Sniper: ON' : 'Auto-Sniper: OFF'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[10px] tabular-nums">
                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Scope:</span>
                  <select
                    value={autoSniperConfig.marketScope}
                    onChange={(e) =>
                      onUpdateAutoSniper({
                        ...autoSniperConfig,
                        marketScope: e.target.value as AutoSniperConfig['marketScope'],
                      })
                    }
                    className="rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D131F] px-1.5 py-0.5 text-[10px] font-bold text-slate-900 dark:text-white"
                  >
                    <option value="all">All (FX + Crypto)</option>
                    <option value="crypto">Crypto Only</option>
                    <option value="forex">Forex Only</option>
                  </select>
                </label>

                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Min Safety:</span>
                  <select
                    value={autoSniperConfig.minSafetyScore}
                    onChange={(e) =>
                      onUpdateAutoSniper({
                        ...autoSniperConfig,
                        minSafetyScore: Number(e.target.value) || 65,
                      })
                    }
                    className="rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D131F] px-1.5 py-0.5 text-[10px] font-bold text-slate-900 dark:text-white"
                  >
                    <option value={55}>55+</option>
                    <option value={65}>65+</option>
                    <option value={75}>75+</option>
                    <option value={85}>85+</option>
                  </select>
                </label>

                <label className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                  <span>Max Open:</span>
                  <select
                    value={autoSniperConfig.maxSimultaneousSnipes}
                    onChange={(e) =>
                      onUpdateAutoSniper({
                        ...autoSniperConfig,
                        maxSimultaneousSnipes: Number(e.target.value) || 4,
                      })
                    }
                    className="rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-[#0D131F] px-1.5 py-0.5 text-[10px] font-bold text-slate-900 dark:text-white"
                  >
                    <option value={2}>2</option>
                    <option value={4}>4</option>
                    <option value={6}>6</option>
                    <option value={8}>8</option>
                  </select>
                </label>

                {autoSniperConfig.lastSnipedPair && (
                  <span className="text-emerald-700 dark:text-emerald-300 font-semibold ml-auto">
                    Last Snipe: {autoSniperConfig.lastSnipedPair}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {(['all', 'crypto', 'forex'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setScreenerFilter(f)}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wide transition-colors ${
                  screenerFilter === f
                    ? 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950'
                    : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {screenerErr && (
            <div className="text-[11px] text-rose-500 dark:text-rose-400">{screenerErr}</div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/10 text-[10px] uppercase text-slate-500 dark:text-slate-400">
                  <th className="py-1.5 pr-2">Pair</th>
                  <th className="py-1.5 px-1.5 text-right">Mark</th>
                  <th className="py-1.5 px-1.5 text-right">24h</th>
                  <th className="py-1.5 px-1.5 text-right">RSI / ADX</th>
                  <th className="py-1.5 px-1.5 text-right">Signal</th>
                  {onSelectScreenerPair && <th className="py-1.5 pl-1.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5 text-[11px] tabular-nums">
                {screenerLoading && filteredScreener.length === 0 ? (
                  <tr>
                    <td
                      colSpan={onSelectScreenerPair ? 6 : 5}
                      className="py-6 text-center text-slate-500 dark:text-slate-400"
                    >
                      Scanning 14 live markets simultaneously...
                    </td>
                  </tr>
                ) : (
                  filteredScreener.map((item) => {
                    const sigColor = item.signal.includes('BUY')
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : item.signal.includes('SELL')
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-500 dark:text-slate-400';
                    const isCurrentPair =
                      item.pair.replace(/[^A-Z0-9]/gi, '').toUpperCase() ===
                      pair.replace(/[^A-Z0-9]/gi, '').toUpperCase();
                    return (
                      <tr
                        key={item.pair}
                        onClick={() => onSelectScreenerPair?.(item.pair, item.marketType)}
                        className={`transition-colors ${
                          onSelectScreenerPair ? 'cursor-pointer' : ''
                        } ${
                          isCurrentPair
                            ? 'bg-amber-500/10'
                            : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                        }`}
                      >
                        <td className="py-1.5 pr-2 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {item.pair}
                          <span className="ml-1 text-[9px] font-medium uppercase text-slate-400">
                            {item.marketType === 'forex' ? 'FX' : 'CR'}
                          </span>
                        </td>
                        <td className="py-1.5 px-1.5 text-right font-mono text-slate-800 dark:text-slate-200">
                          {fmtPx(item.price, item.digits)}
                        </td>
                        <td
                          className={`py-1.5 px-1.5 text-right font-semibold ${
                            item.change24hPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {item.change24hPct >= 0 ? '+' : ''}
                          {item.change24hPct.toFixed(2)}%
                        </td>
                        <td className="py-1.5 px-1.5 text-right text-slate-600 dark:text-slate-300">
                          {item.rsi14.toFixed(0)} / {item.adx14.toFixed(0)}
                        </td>
                        <td className={`py-1.5 px-1.5 text-right font-extrabold whitespace-nowrap ${sigColor}`}>
                          {item.signal.replace('_', ' ')} · {item.safetyScore}
                        </td>
                        {onSelectScreenerPair && (
                          <td className="py-1.5 pl-1.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectScreenerPair(item.pair, item.marketType);
                              }}
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-slate-900 dark:bg-amber-500/20 text-white dark:text-amber-300 border border-transparent dark:border-amber-400/30 text-[10px] font-bold hover:opacity-90"
                            >
                              {isCurrentPair ? 'Active' : 'Trade'}
                              <ArrowUpRight className="w-2.5 h-2.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. SMART MONEY CONCEPTS (SMC / ICT) & VOLUME PROFILE / CVD */}
      {subTab === 'smc' && (
        <div className="space-y-2.5">
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-amber-500" />
                  Smart Money Concepts (ICT · {pair})
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">{smc.summaryNote}</p>
              </div>
              <button
                type="button"
                onClick={onToggleSmcOnChart}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors ${
                  showSmcOnChart
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200'
                }`}
              >
                {showSmcOnChart ? 'Chart Overlay: ON' : 'Plot on Chart'}
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 tabular-nums">
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2">
                <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">SMC Bias</div>
                <div
                  className={`text-[11px] font-extrabold mt-0.5 ${
                    smc.bias === 'BULLISH_SMC'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : smc.bias === 'BEARISH_SMC'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {smc.bias.replace('_SMC', '')}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2">
                <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">Structure</div>
                <div className="text-[11px] font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {smc.structureEvent.replace('_', ' ')}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2">
                <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">Zone</div>
                <div className="text-[11px] font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">
                  {smc.premiumDiscountZone === 'DISCOUNT_BUY_ZONE'
                    ? 'DISCOUNT'
                    : smc.premiumDiscountZone === 'PREMIUM_SELL_ZONE'
                    ? 'PREMIUM'
                    : 'EQUILIBRIUM'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] tabular-nums">
              <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 p-2 space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  Active Order Blocks ({smc.orderBlocks.length})
                </div>
                {smc.orderBlocks.length === 0 ? (
                  <div className="text-[10px] text-slate-400">No unmitigated OB in last 80 bars</div>
                ) : (
                  smc.orderBlocks.map((ob) => (
                    <div key={ob.id} className="flex items-center justify-between font-mono text-[10px]">
                      <span
                        className={
                          ob.kind === 'BULL_OB'
                            ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                            : 'text-rose-600 dark:text-rose-400 font-bold'
                        }
                      >
                        {ob.kind === 'BULL_OB' ? 'Bull OB' : 'Bear OB'}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {fmtPx(ob.bottom, digits)} – {fmtPx(ob.top, digits)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 p-2 space-y-1">
                <div className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  Unfilled FVGs ({smc.fairValueGaps.length})
                </div>
                {smc.fairValueGaps.length === 0 ? (
                  <div className="text-[10px] text-slate-400">No unfilled Fair Value Gaps</div>
                ) : (
                  smc.fairValueGaps.map((fvg) => (
                    <div key={fvg.id} className="flex items-center justify-between font-mono text-[10px]">
                      <span
                        className={
                          fvg.kind === 'BULL_FVG'
                            ? 'text-cyan-600 dark:text-cyan-400 font-bold'
                            : 'text-amber-600 dark:text-amber-400 font-bold'
                        }
                      >
                        {fvg.kind === 'BULL_FVG' ? 'Bull FVG' : 'Bear FVG'}
                      </span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {fmtPx(fvg.bottom, digits)} – {fmtPx(fvg.top, digits)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Volume Profile & CVD Card */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-cyan-500" />
                Volume Profile (POC / VA) & Orderflow CVD
              </h4>
              <span
                className={`text-[10px] font-extrabold ${
                  vpCvd.cvdDivergence === 'BULLISH_ABSORPTION'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : vpCvd.cvdDivergence === 'BEARISH_DISTRIBUTION'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {vpCvd.cvdDivergence.replace(/_/g, ' ')}
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums">
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">POC</div>
                <div className="text-[11px] font-bold font-mono text-amber-600 dark:text-amber-400">
                  {fmtPx(vpCvd.pocPrice, digits)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">VAH</div>
                <div className="text-[11px] font-bold font-mono text-slate-800 dark:text-slate-200">
                  {fmtPx(vpCvd.vahPrice, digits)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">VAL</div>
                <div className="text-[11px] font-bold font-mono text-slate-800 dark:text-slate-200">
                  {fmtPx(vpCvd.valPrice, digits)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">Buy Vol</div>
                <div
                  className={`text-[11px] font-bold ${
                    vpCvd.buyPressurePct >= 50
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {vpCvd.buyPressurePct.toFixed(1)}%
                </div>
              </div>
            </div>

            {vpCvd.buckets.length > 0 && (
              <div className="space-y-1 pt-1">
                {vpCvd.buckets
                  .slice()
                  .reverse()
                  .filter((_, idx) => idx % 2 === 0)
                  .map((b, i) => {
                    const isPoc = Math.abs(b.priceMid - vpCvd.pocPrice) < 1e-9;
                    return (
                      <div key={i} className="flex items-center gap-2 text-[10px] font-mono tabular-nums">
                        <span
                          className={`w-16 text-right ${
                            isPoc
                              ? 'text-amber-600 dark:text-amber-400 font-extrabold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {fmtPx(b.priceMid, digits)}
                        </span>
                        <div className="flex-1 h-2 bg-slate-100 dark:bg-white/5 rounded overflow-hidden">
                          <div
                            className={`h-full rounded ${
                              isPoc ? 'bg-amber-500' : 'bg-cyan-500/70 dark:bg-cyan-400/60'
                            }`}
                            style={{ width: `${Math.max(4, b.pctOfMax)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>

          {/* Orderbook Whale Walls & Leveraged Liquidation Cluster Radar */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Waves className="w-3.5 h-3.5 text-rose-500" />
                  Whale Orderbook Walls & Liquidation Cluster Radar
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {liquidityRadar.whaleWalls.length > 0
                    ? `Detected ${liquidityRadar.whaleWalls.length} whale wall(s) ≥1.8x median depth + 10x–100x liquidation clusters`
                    : 'Live orderbook depth skew & leveraged 10x–100x liquidation cluster radar'}
                </p>
              </div>
              <span
                className={`text-[10px] font-extrabold whitespace-nowrap ${
                  liquidityRadar.magnetDirection === 'UPWARD_SHORT_SQUEEZE'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : liquidityRadar.magnetDirection === 'DOWNWARD_LONG_FLUSH'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {liquidityRadar.magnetDirection.replace(/_/g, ' ')}
              </span>
            </div>

            {liquidityRadar.stopHuntWarning && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-800 dark:text-amber-200 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                <span>{liquidityRadar.stopHuntWarning}</span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">Book Skew</div>
                <div
                  className={`text-xs font-extrabold ${
                    liquidityRadar.orderbookSkewPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {liquidityRadar.orderbookSkewPct >= 0 ? '+' : ''}
                  {liquidityRadar.orderbookSkewPct.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">Bid Whale Wall</div>
                <div className="text-[11px] font-bold font-mono text-emerald-600 dark:text-emerald-400">
                  {liquidityRadar.bidWallSupport
                    ? `${fmtPx(liquidityRadar.bidWallSupport.price, digits)} (${liquidityRadar.bidWallSupport.strengthRatio}x)`
                    : 'None'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">Ask Whale Wall</div>
                <div className="text-[11px] font-bold font-mono text-rose-600 dark:text-rose-400">
                  {liquidityRadar.askWallResistance
                    ? `${fmtPx(liquidityRadar.askWallResistance.price, digits)} (${liquidityRadar.askWallResistance.strengthRatio}x)`
                    : 'None'}
                </div>
              </div>
            </div>

            {liquidityRadar.liquidationClusters.length > 0 && (
              <div className="grid grid-cols-2 gap-2 text-[10px] tabular-nums">
                <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 p-2 space-y-1">
                  <div className="font-bold uppercase text-emerald-600 dark:text-emerald-400">
                    Short Squeeze Clusters (Above)
                  </div>
                  {liquidityRadar.liquidationClusters
                    .filter((c) => c.side === 'SHORT_LIQ_ABOVE')
                    .map((c) => (
                      <div key={`s_${c.leverageLabel}`} className="flex items-center justify-between font-mono">
                        <span className="text-slate-600 dark:text-slate-300">{c.leverageLabel} Shorts</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {fmtPx(c.price, digits)} (+{c.distancePct}%)
                        </span>
                      </div>
                    ))}
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10 p-2 space-y-1">
                  <div className="font-bold uppercase text-rose-600 dark:text-rose-400">
                    Long Flush Clusters (Below)
                  </div>
                  {liquidityRadar.liquidationClusters
                    .filter((c) => c.side === 'LONG_LIQ_BELOW')
                    .map((c) => (
                      <div key={`l_${c.leverageLabel}`} className="flex items-center justify-between font-mono">
                        <span className="text-slate-600 dark:text-slate-300">{c.leverageLabel} Longs</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {fmtPx(c.price, digits)} (-{c.distancePct}%)
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. AUTO-HYPEROPT WALK-FORWARD STRATEGY OPTIMIZER */}
      {subTab === 'hyperopt' && (
        <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-violet-500" />
                Walk-Forward Auto-Hyperopt ({pair})
              </h4>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                36 SL × TP × RSI × ADX parameter combinations validated on 30% unseen OOS candles
              </p>
            </div>
            <button
              type="button"
              onClick={runHyperopt}
              disabled={hyperoptLoading}
              className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[10px] font-bold flex items-center gap-1 whitespace-nowrap disabled:opacity-60"
            >
              <Sparkles className={`w-3 h-3 ${hyperoptLoading ? 'animate-spin' : ''}`} />
              {hyperoptLoading ? 'Optimizing...' : 'Run Hyperopt'}
            </button>
          </div>

          {hyperoptSummary && (
            <div className="text-[10px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5">
              {hyperoptSummary}
            </div>
          )}

          {hyperoptResults.length > 0 ? (
            <div className="space-y-1.5">
              {hyperoptResults.map((cand) => (
                <div
                  key={cand.rank}
                  className="rounded-lg border border-slate-200 dark:border-white/10 p-2 flex items-center justify-between gap-2 text-[11px] tabular-nums"
                >
                  <div className="space-y-0.5">
                    <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>#{cand.rank}</span>
                      <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300">
                        SL {cand.stopLossPct}% · TP {cand.takeProfitPct}% · RSI≤{cand.rsiBuyMax} · ADX≥{cand.adxMin}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2.5">
                      <span
                        className={
                          cand.oosReturnPct >= 0
                            ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                            : 'text-rose-600 dark:text-rose-400 font-bold'
                        }
                      >
                        OOS {cand.oosReturnPct >= 0 ? '+' : ''}
                        {cand.oosReturnPct.toFixed(2)}%
                      </span>
                      <span>Sharpe {cand.sharpeRatio.toFixed(2)}</span>
                      <span>Win {cand.winRatePct.toFixed(0)}%</span>
                      <span>DD {cand.maxDrawdownPct.toFixed(1)}%</span>
                      <span>{cand.trades}T</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyHyperoptParams(cand);
                      setAppliedRank(cand.rank);
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors ${
                      appliedRank === cand.rank
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 hover:opacity-90'
                    }`}
                  >
                    {appliedRank === cand.rank ? 'Applied' : 'Apply'}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center text-[11px] text-slate-500 dark:text-slate-400">
              Click <span className="font-bold text-slate-700 dark:text-slate-200">Run Hyperopt</span> to search for the highest Out-of-Sample Sharpe parameters for {pair}.
            </div>
          )}
        </div>
      )}

      {/* 4. FUNDING RATE ARBITRAGE & CROSS-EXCHANGE / TRIANGULAR ARBITRAGE */}
      {subTab === 'arb' && (
        <div className="space-y-2.5">
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                  Live Funding Rate Arbitrage & Open Interest
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  Hyperliquid + Bybit live 8h funding APY & crowded leverage squeeze guard
                </p>
              </div>
              <button
                type="button"
                onClick={fetchFundingAndArb}
                disabled={arbLoading}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
              >
                <RefreshCw className={`w-3 h-3 ${arbLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-white/10 text-[10px] uppercase text-slate-500 dark:text-slate-400">
                    <th className="py-1">Asset</th>
                    <th className="py-1 text-right">8h Rate</th>
                    <th className="py-1 text-right">Est APY</th>
                    <th className="py-1 text-right">Open Int</th>
                    <th className="py-1 text-right">Delta-Neutral</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                  {fundingItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-500 dark:text-slate-400">
                        {arbLoading ? 'Fetching live funding feeds...' : 'No funding quotes available'}
                      </td>
                    </tr>
                  ) : (
                    fundingItems.slice(0, 8).map((f) => (
                      <tr key={f.symbol}>
                        <td className="py-1.5 font-bold text-slate-900 dark:text-white">{f.symbol}</td>
                        <td
                          className={`py-1.5 text-right font-mono ${
                            f.fundingRate8hPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {f.fundingRate8hPct >= 0 ? '+' : ''}
                          {f.fundingRate8hPct.toFixed(4)}%
                        </td>
                        <td className="py-1.5 text-right font-bold text-amber-600 dark:text-amber-400">
                          {Math.abs(f.annualizedYieldPct).toFixed(1)}%
                        </td>
                        <td className="py-1.5 text-right text-slate-600 dark:text-slate-300">
                          {fmtCompactUsd(f.openInterestUsd)}
                        </td>
                        <td className="py-1.5 text-right text-[10px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {f.strategySide === 'LONG_SPOT_SHORT_PERP'
                            ? 'Long Spot / Short Perp'
                            : f.strategySide === 'SHORT_SPOT_LONG_PERP'
                            ? 'Short Spot / Long Perp'
                            : 'Neutral'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2">
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-cyan-500" />
              Cross-Exchange & Triangular Arbitrage Scanner
            </h4>

            <div className="space-y-1.5 tabular-nums text-[11px]">
              {crossArb.map((row) => (
                <div
                  key={row.asset}
                  className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-white/10 px-2.5 py-1.5"
                >
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">{row.asset}</span>
                    <span className="ml-2 text-[10px] text-slate-500 dark:text-slate-400">
                      Buy {row.buyVenue} ({fmtPx(row.buyPrice, 2)}) → Sell {row.sellVenue} (
                      {fmtPx(row.sellPrice, 2)})
                    </span>
                  </div>
                  <span
                    className={`font-bold font-mono text-[10px] whitespace-nowrap ${
                      row.actionable
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Gross {row.grossSpreadPct.toFixed(3)}%
                  </span>
                </div>
              ))}

              {triArb.map((t) => (
                <div
                  key={t.route}
                  className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 px-2.5 py-1.5"
                >
                  <span className="font-mono text-[10px] font-bold text-slate-800 dark:text-slate-200">
                    {t.route}
                  </span>
                  <span
                    className={`font-mono text-[10px] font-bold ${
                      t.actionable
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Net {t.netEdgePct >= 0 ? '+' : ''}
                    {t.netEdgePct.toFixed(3)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. KELLY GUARD, SENTIMENT, MEV, CORRELATION MATRIX & PORTFOLIO REBALANCER */}
      {subTab === 'portfolio' && (
        <div className="space-y-2.5">
          {/* Dynamic Kelly & Equity-Curve Guard */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5 text-emerald-500" />
                  Dynamic Half-Kelly & Equity-Curve Guard
                </h4>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">{kellyGuard.note}</p>
              </div>
              <button
                type="button"
                onClick={onToggleKellyGuard}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap ${
                  kellyGuardEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                {kellyGuardEnabled ? 'Auto-Sizing: ON' : 'Auto-Sizing: OFF'}
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1.5 text-center tabular-nums">
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">Size Mult</div>
                <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {kellyGuard.sizeMultiplier.toFixed(2)}x
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">Half-Kelly</div>
                <div className="text-xs font-extrabold text-amber-600 dark:text-amber-400">
                  {kellyGuard.halfKellyRecommendedPct.toFixed(2)}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">Eff Risk</div>
                <div className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                  {kellyGuard.effectiveRiskPct.toFixed(2)}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-white/10 p-1.5">
                <div className="text-[9px] text-slate-500 dark:text-slate-400">Streak</div>
                <div
                  className={`text-xs font-extrabold ${
                    kellyGuard.currentStreak >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {kellyGuard.currentStreak >= 0 ? `+${kellyGuard.currentStreak}W` : `${kellyGuard.currentStreak}L`}
                </div>
              </div>
            </div>
          </div>

          {/* Live Fear & Greed + Gas Gwei + MEV Flashbots Guard */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-500" />
                Sentiment Index & MEV Flashbots Guard
              </h4>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleMevProtect}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap ${
                    mevProtectEnabled
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {mevProtectEnabled ? 'MEV Protect: ON' : 'MEV: OFF'}
                </button>
                <button
                  type="button"
                  onClick={fetchSentiment}
                  disabled={sentimentLoading}
                  className="p-1 rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300"
                >
                  <RefreshCw className={`w-3 h-3 ${sentimentLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {sentiment && (
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2">
                  <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">Fear & Greed</div>
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {sentiment.fearGreedValue}/100 · {sentiment.fearGreedLabel}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2">
                  <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">ETH Live Gas</div>
                  <div className="text-xs font-extrabold text-amber-600 dark:text-amber-400 mt-0.5">
                    {sentiment.gasGweiEth} Gwei
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-white/10 p-2">
                  <div className="text-[9px] uppercase text-slate-500 dark:text-slate-400">Private RPC</div>
                  <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">
                    rpc.flashbots.net
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 6x6 Multi-Pair Correlation Matrix */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2">
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-amber-500" />
              Cross-Asset Correlation Matrix (Risk Guard ≥ 0.80)
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-center border-collapse text-[10px] font-mono tabular-nums">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400">
                    <th className="py-1 text-left">Pair</th>
                    {CORR_ASSETS.map((a) => (
                      <th key={a} className="py-1 px-1">
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {CORR_ASSETS.map((row) => (
                    <tr key={row} className="border-t border-slate-100 dark:border-white/5">
                      <td className="py-1 text-left font-bold text-slate-800 dark:text-slate-200">{row}</td>
                      {CORR_ASSETS.map((col) => {
                        const v = CORR_MATRIX[row][col];
                        const hot = row !== col && v >= 0.8;
                        return (
                          <td
                            key={col}
                            className={`py-1 px-1 ${
                              row === col
                                ? 'text-slate-400'
                                : hot
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold'
                                : 'text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {v.toFixed(2)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Smart Portfolio Rebalancer */}
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#111827] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-emerald-500" />
                Smart Portfolio Rebalancer
              </h4>
              <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                {rebalancePlan.isRealWallet ? 'Live On-Chain Wallet' : 'Reference $1,000 Model'}
              </span>
            </div>

            <div className="space-y-1.5 text-[11px] tabular-nums">
              {rebalancePlan.rows.map((r) => (
                <div
                  key={r.symbol}
                  className="grid grid-cols-12 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-white/10 px-2 py-1.5"
                >
                  <div className="col-span-2 font-bold text-slate-900 dark:text-white">{r.symbol}</div>
                  <div className="col-span-3 text-[10px] text-slate-500 dark:text-slate-400">
                    Now {r.currentWeightPct}%
                  </div>
                  <div className="col-span-3 flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">Tgt</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={targetWeights[r.symbol] ?? 0}
                      onChange={(e) =>
                        setTargetWeights((prev) => ({
                          ...prev,
                          [r.symbol]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        }))
                      }
                      className="w-12 px-1 py-0.5 rounded border border-slate-200 dark:border-white/15 bg-slate-50 dark:bg-[#0B0F1A] text-slate-900 dark:text-white text-[10px] font-mono text-right"
                    />
                    <span className="text-[10px] text-slate-400">%</span>
                  </div>
                  <div
                    className={`col-span-4 text-right font-mono text-[10px] font-bold flex items-center justify-end gap-1 ${
                      r.action === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : r.action === 'SELL'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {r.action === 'BUY' && <TrendingUp className="w-3 h-3" />}
                    {r.action === 'SELL' && <TrendingDown className="w-3 h-3" />}
                    {r.action === 'HOLD'
                      ? 'BALANCED'
                      : `${r.action} $${Math.abs(r.deltaUsd).toFixed(0)}`}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
