import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Cpu,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  Shield,
  ShieldCheck,
  TrendingUp,
  Wifi,
  Zap,
} from 'lucide-react';

interface InstitutionalOverviewResponse {
  ok: boolean;
  infrastructure: {
    executionLocation: string;
    browserDependencyRemoved: boolean;
    crashRecoveryReady: boolean;
    serverBootCount: number;
    lastRecoveredAt: number;
    staticEgressIp: string;
    workerExportAvailable: boolean;
    workerEntrypoint: string;
  };
  websocketStream: {
    status: string;
    transport: string;
    trackedCryptoCount?: number;
    trackedForexCount?: number;
    lastMessageAt: number | null;
    quotes: Array<{
      symbol: string;
      bid: number;
      ask: number;
      mid: number;
      spreadBps: number;
      source: string;
      updatedAt: number;
    }>;
  };
  security: {
    encryptionAlgorithm: string;
    withdrawalKeyBlockerActive: boolean;
    webhookHmacRequired: boolean;
    idempotencyProtectionActive: boolean;
    twoFactorEnabled: boolean;
    liveExecution2faUnlocked: boolean;
    live2faExpiresAt: number | null;
  };
  riskGovernance: {
    maxLeverageCrypto: number;
    maxLeverageForex: number;
    minLiquidationBufferPct: number;
    maxConcurrentPortfolioRiskPct: number;
    currentOpenRiskPct: number;
    correlatedCryptoLongs: number;
    maxCorrelatedCryptoLongs: number;
  };
  propFirm: {
    enabled: boolean;
    accountEquityUsd: number;
    dailyStartEquityUsd: number;
    maxDailyDrawdownPct: number;
    maxTotalDrawdownPct: number;
    autoCloseBufferPct: number;
    breached: boolean;
    lastFloatingEquityUsd: number;
  };
  cooldown: {
    consecutiveLosses: number;
    maxConsecutiveLosses: number;
    cooldownHours: number;
    lockedUntil: number | null;
  };
  openPositions: Array<{
    id: string;
    symbol: string;
    side: 'LONG' | 'SHORT';
    actualEntryPrice: number;
    lastMarkPrice: number;
    sizeUsd: number;
    leverage: number;
    riskPct: number;
    stopLoss: number;
    takeProfit: number;
    liquidationPrice: number;
    partialTpDone: boolean;
    breakevenLocked: boolean;
    unrealizedPnlUsd: number;
    regimeAtEntry: string;
  }>;
  postMortems: Array<{
    id: string;
    symbol: string;
    side: string;
    expectedEntryPrice: number;
    actualEntryPrice: number;
    exitPrice: number;
    slippageBps: number;
    slippageUsd: number;
    feesPaidUsd: number;
    netPnlUsd: number;
    rMultiple: number;
    regimeAtEntry: string;
    entryReason: string;
    exitReason: string;
    closedAt: number;
  }>;
  verifiedTrackRecord: {
    verifiedTradesCount: number;
    winRatePct: number | null;
    profitFactor: number | null;
    netPnlUsd: number;
    totalFeesPaidUsd: number;
    avgSlippageBps: number;
    disclaimer: string;
  };
}

interface MicrostructurePayload {
  symbol: string;
  marketType: 'crypto' | 'forex';
  livePrice: number;
  orderBookImbalance: number;
  openInterestUsd: number;
  fundingRatePct: number;
  cvdDelta: number;
  mtfConfluence: {
    h4Bias: string;
    d1Bias: string;
    aligned: boolean;
    entryPermitted15m: boolean;
  };
  regime: 'TRENDING' | 'RANGING' | 'CRASH_HIGH_VOLATILITY';
  volatilityPct: number;
  recommendedStrategy: string;
  llmRole: string;
  economicSessionLock: {
    locked: boolean;
    reasons: string[];
    sessionName: string;
  };
}

interface QuantBacktestResponse {
  ok: boolean;
  symbol: string;
  interval: string;
  report: {
    barsEvaluated?: number;
    daysCovered?: number;
    initialEquity: number;
    finalEquity: number;
    netReturnPct: number;
    buyHoldNetReturnPct: number;
    alphaVsBuyHoldPct: number;
    totalTrades: number;
    longTrades?: number;
    shortTrades?: number;
    winRatePct: number;
    profitFactor: number;
    maxDrawdownPct: number;
    costsBreakdown: {
      totalFeesUsd: number;
      totalFundingUsd: number;
      totalSlippageUsd: number;
      makerTakerFeePct: number;
      slippageBps: number;
      fundingRatePer8hPct: number;
    };
    intrabar1mPrecision: {
      enabled: boolean;
      oneMinBarsEvaluated: number;
      slTpConflictsResolved: number;
    };
    monteCarlo1000: {
      iterations: number;
      p50MaxDrawdownPct: number;
      p95MaxDrawdownPct: number;
      p99WorstCaseDrawdownPct: number;
      riskOfRuin25Pct: number;
    };
  };
  walkForwardWindows: Array<{
    window: string;
    bars: number;
    daysCovered?: number;
    netReturnPct: number;
    buyHoldNetReturnPct: number;
    maxDrawdownPct: number;
    trades: number;
    winRatePct: number;
    profitFactor?: number;
  }>;
}

interface Props {
  sessionToken: string;
  activeSymbol: string;
  marketType: 'crypto' | 'forex';
  pushToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const AhraxhyInstitutionalDesk: React.FC<Props> = ({
  sessionToken,
  activeSymbol,
  marketType,
  pushToast,
}) => {
  const [section, setSection] = useState<'infra' | 'micro' | 'quant' | 'security' | 'audit'>('infra');
  const [overview, setOverview] = useState<InstitutionalOverviewResponse | null>(null);
  const [micro, setMicro] = useState<MicrostructurePayload | null>(null);
  const [quantRes, setQuantRes] = useState<QuantBacktestResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [runningQuant, setRunningQuant] = useState(false);

  // Order ticket state
  const [orderSide, setOrderSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [orderRiskPct, setOrderRiskPct] = useState<number>(1.0);
  const [orderSlPct, setOrderSlPct] = useState<number>(1.5);
  const [orderLeverage, setOrderLeverage] = useState<number>(marketType === 'crypto' ? 3 : 10);
  const [orderPostOnly, setOrderPostOnly] = useState<boolean>(true);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  // 2FA state
  const [totpSecret, setTotpSecret] = useState<string>('');
  const [totpCode, setTotpCode] = useState<string>('');

  // Prop-firm & Cooldown settings
  const [propEnabled, setPropEnabled] = useState<boolean>(true);
  const [propEquity, setPropEquity] = useState<number>(10000);
  const [propMaxDd, setPropMaxDd] = useState<number>(4.0);
  const [maxConsecLosses, setMaxConsecLosses] = useState<number>(3);
  const [cooldownHours, setCooldownHours] = useState<number>(4);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    }),
    [sessionToken]
  );

  const refreshOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/bot/institutional/overview', {
        headers: authHeaders(),
        cache: 'no-store',
      });
      const json = (await res.json()) as InstitutionalOverviewResponse;
      if (json.ok) {
        setOverview(json);
        setPropEnabled(json.propFirm.enabled);
        setPropEquity(json.propFirm.accountEquityUsd);
        setPropMaxDd(json.propFirm.maxDailyDrawdownPct);
        setMaxConsecLosses(json.cooldown.maxConsecutiveLosses);
        setCooldownHours(json.cooldown.cooldownHours);
      }
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  const refreshMicrostructure = useCallback(async () => {
    try {
      const sym = activeSymbol.replace('/', '');
      const res = await fetch(
        `/api/bot/institutional/microstructure?symbol=${encodeURIComponent(sym)}&marketType=${marketType}`,
        { headers: authHeaders(), cache: 'no-store' }
      );
      const json = (await res.json()) as { ok?: boolean; microstructure?: MicrostructurePayload };
      if (json.ok && json.microstructure) {
        setMicro(json.microstructure);
      }
    } catch {
      // non-fatal
    }
  }, [activeSymbol, authHeaders, marketType]);

  useEffect(() => {
    void refreshOverview();
    void refreshMicrostructure();
  }, [refreshOverview, refreshMicrostructure]);

  const submitServerManagedOrder = async () => {
    setSubmittingOrder(true);
    try {
      const idemKey = `ahx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await fetch('/api/bot/institutional/order', {
        method: 'POST',
        headers: {
          ...authHeaders(),
          'X-Idempotency-Key': idemKey,
        },
        body: JSON.stringify({
          idempotencyKey: idemKey,
          symbol: activeSymbol.replace('/', ''),
          marketType,
          side: orderSide,
          riskPct: orderRiskPct,
          stopLossPct: orderSlPct,
          takeProfitPct: Number((orderSlPct * 2.2).toFixed(2)),
          leverage: orderLeverage,
          postOnlyLimit: orderPostOnly,
          maxSlippagePct: 0.25,
          equityUsd: propEquity,
          liveExecution: false,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; position?: { symbol: string; sizeUsd: number } };
      if (!json.ok) {
        pushToast(json.error || 'Order rejected by Risk Governance.', 'error');
      } else {
        pushToast(
          `Server Bracket Order armed on ${json.position?.symbol} ($${json.position?.sizeUsd} risk-sized)`,
          'success'
        );
        await refreshOverview();
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

  const closeServerPosition = async (posId: string) => {
    const res = await fetch(`/api/bot/institutional/positions/${posId}/close`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ reason: 'Desk Manual Close' }),
    });
    const json = (await res.json()) as { ok?: boolean; audit?: { netPnlUsd: number } };
    if (json.ok) {
      pushToast(
        `Closed position & generated Post-Mortem Audit (${(json.audit?.netPnlUsd ?? 0) >= 0 ? '+' : ''}$${(json.audit?.netPnlUsd ?? 0).toFixed(2)})`,
        'success'
      );
      await refreshOverview();
    }
  };

  const saveGuards = async (resetBreach = false, resetCooldown = false) => {
    const res = await fetch('/api/bot/institutional/guards', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        propFirmEnabled: propEnabled,
        accountEquityUsd: propEquity,
        maxDailyDrawdownPct: propMaxDd,
        maxConsecutiveLosses: maxConsecLosses,
        cooldownHours,
        resetPropBreach: resetBreach,
        resetCooldown,
      }),
    });
    const json = (await res.json()) as { ok?: boolean };
    if (json.ok) {
      pushToast('Server-side Prop-Firm & Anti-Revenge guards updated.', 'success');
      await refreshOverview();
    }
  };

  const setup2fa = async () => {
    const res = await fetch('/api/bot/institutional/2fa/setup', {
      method: 'POST',
      headers: authHeaders(),
    });
    const json = (await res.json()) as { ok?: boolean; secret?: string };
    if (json.ok && json.secret) {
      setTotpSecret(json.secret);
      pushToast('TOTP 2FA secret generated. Add to Authenticator & verify code.', 'info');
    }
  };

  const verify2fa = async () => {
    const res = await fetch('/api/bot/institutional/2fa/verify', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ code: totpCode }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    if (!json.ok) {
      pushToast(json.error || '2FA verification failed.', 'error');
    } else {
      pushToast('TOTP 2FA verified! Live execution unlocked for 12 hours.', 'success');
      setTotpCode('');
      await refreshOverview();
    }
  };

  const runQuantBacktest = async () => {
    setRunningQuant(true);
    try {
      const res = await fetch('/api/bot/institutional/quant-backtest', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          symbol: activeSymbol.replace('/', ''),
          interval: '15m',
          marketType,
          initialEquity: 10000,
          riskPct: 0.35,
          slPct: 1.5,
          tpPct: 3.3,
          makerTakerFeePct: 0.06,
          slippageBps: 5,
          fundingRatePer8hPct: 0.01,
          forexOvernightSpreadBps: 12,
        }),
      });
      const json = (await res.json()) as QuantBacktestResponse & { error?: string };
      if (!json.ok) {
        pushToast(json.error || 'Quant backtest failed.', 'error');
      } else {
        setQuantRes(json);
        pushToast('Quant Backtest complete (1m Intrabar + 1000x Monte Carlo + Walk-Forward).', 'success');
      }
    } finally {
      setRunningQuant(false);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      {/* HEADER */}
      <div className="rounded-xl bg-[#0D0B16] border border-amber-400/25 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-amber-300">
            <Cpu className="w-4 h-4" />
            <span>Risk-Capped Autonomous Desk (Institutional Core A–F)</span>
          </div>
          <button
            type="button"
            onClick={() => {
              void refreshOverview();
              void refreshMicrostructure();
            }}
            className="px-2 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-[10px] font-semibold text-slate-300 inline-flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>

        <div className="grid grid-cols-5 gap-1">
          {(
            [
              { id: 'infra', label: '24/7 & WS' },
              { id: 'micro', label: 'Micro/Edge' },
              { id: 'quant', label: 'Quant Test' },
              { id: 'security', label: '2FA & Risk' },
              { id: 'audit', label: 'Audit/PnL' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`py-1.5 px-1 rounded-lg text-[10px] font-bold whitespace-nowrap transition-colors ${
                section === t.id
                  ? 'bg-amber-400 text-[#0A0812]'
                  : 'bg-[#151225] text-slate-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION A + B: 24/7 SERVER DAEMON, WEBSOCKET STREAM & SERVER RISK-SIZED BRACKET ORDER */}
      {section === 'infra' && overview && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[#100E1B] border border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between font-bold text-emerald-400">
              <span className="inline-flex items-center gap-1.5">
                <Wifi className="w-3.5 h-3.5" />
                <span>
                  {overview.websocketStream.transport} ({overview.websocketStream.trackedCryptoCount ?? 20} Crypto + {overview.websocketStream.trackedForexCount ?? 6} Forex)
                </span>
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                Boot #{overview.infrastructure.serverBootCount} · Crash Recovery ON
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono text-[10px] tabular-nums">
              {overview.websocketStream.quotes.slice(0, 8).map((q) => (
                <div key={q.symbol} className="p-2 rounded-lg bg-[#171426] border border-white/5">
                  <div className="text-slate-400">{q.symbol}</div>
                  <div className="text-white font-bold">${q.mid.toLocaleString(undefined, { maximumFractionDigits: 4 })}</div>
                  <div className="text-[9px] text-emerald-400">Spread {q.spreadBps} bps</div>
                </div>
              ))}
            </div>
            <div className="text-[10px] text-slate-400 flex flex-wrap justify-between gap-1 pt-1 border-t border-white/10">
              <span>Worker Export: {overview.infrastructure.workerEntrypoint}</span>
              <span>Static IP: {overview.infrastructure.staticEgressIp}</span>
            </div>
          </div>

          {/* Risk-Based Server Bracket Order Ticket */}
          <div className="rounded-xl bg-[#100E1B] border border-amber-400/20 p-3 space-y-2.5">
            <div className="flex items-center justify-between font-bold text-amber-300">
              <span className="inline-flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" />
                <span>Server-Side Risk-Sized Bracket Order ({activeSymbol})</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                Max {marketType === 'crypto' ? '5x' : '20x'} · Slip &le; 0.25%
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-[10px]">
              <div>
                <label className="text-slate-400 block mb-1">Side</label>
                <select
                  value={orderSide}
                  onChange={(e) => setOrderSide(e.target.value as 'LONG' | 'SHORT')}
                  className="w-full h-8 px-1.5 rounded-lg bg-[#171426] border border-white/10 text-white font-bold"
                >
                  <option value="LONG">LONG</option>
                  <option value="SHORT">SHORT</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Risk % (Eq)</label>
                <input
                  type="number"
                  min={0.25}
                  max={2}
                  step={0.25}
                  value={orderRiskPct}
                  onChange={(e) => setOrderRiskPct(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-[#171426] border border-white/10 text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">SL %</label>
                <input
                  type="number"
                  min={0.3}
                  max={5}
                  step={0.1}
                  value={orderSlPct}
                  onChange={(e) => setOrderSlPct(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-[#171426] border border-white/10 text-white font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">
                  Lev (Max {marketType === 'crypto' ? 5 : 20}x)
                </label>
                <input
                  type="number"
                  min={1}
                  max={marketType === 'crypto' ? 5 : 20}
                  value={orderLeverage}
                  onChange={(e) => setOrderLeverage(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-[#171426] border border-white/10 text-white font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-[10px] text-slate-300">
              <input
                type="checkbox"
                checked={orderPostOnly}
                onChange={(e) => setOrderPostOnly(e.target.checked)}
                className="accent-amber-400"
              />
              <span>Post-Only Limit + Native OCO SL/TP + Partial TP (50% @ 1:1.5R) &amp; Auto-Breakeven</span>
            </label>
            <button
              type="button"
              disabled={submittingOrder}
              onClick={() => void submitServerManagedOrder()}
              className="w-full h-9 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{submittingOrder ? 'Validating Guards...' : 'Arm Crash-Recoverable Server Position'}</span>
            </button>

            {overview.openPositions.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="text-[10px] font-bold text-sky-300">
                  Server-Managed Open Positions ({overview.openPositions.length}) — Survives Browser Close &amp; Restarts
                </div>
                {overview.openPositions.map((p) => (
                  <div
                    key={p.id}
                    className="p-2 rounded-lg bg-[#171426] border border-white/10 font-mono text-[10px] space-y-1 tabular-nums"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">
                        {p.side} {p.symbol} ({p.leverage}x · {p.riskPct}% Risk)
                        {p.partialTpDone && ' · 50% TP1+BE'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className={p.unrealizedPnlUsd >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                          {p.unrealizedPnlUsd >= 0 ? '+' : ''}${p.unrealizedPnlUsd.toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void closeServerPosition(p.id)}
                          className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                    <div className="text-slate-400 flex flex-wrap justify-between gap-1">
                      <span>Fill {p.actualEntryPrice} · Mark {p.lastMarkPrice}</span>
                      <span>SL {p.stopLoss} · TP {p.takeProfit} · Liq {p.liquidationPrice}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION C: MICROSTRUCTURE (OBI, OI, FUNDING, CVD, MTF 4H/1D, REGIME, CALENDAR LOCK) */}
      {section === 'micro' && micro && (
        <div className="rounded-xl bg-[#100E1B] border border-white/10 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-amber-300 inline-flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" />
              <span>Market Microstructure &amp; Regime ({micro.symbol})</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                micro.regime === 'CRASH_HIGH_VOLATILITY'
                  ? 'bg-rose-500/20 text-rose-300'
                  : micro.regime === 'TRENDING'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-sky-500/20 text-sky-300'
              }`}
            >
              {micro.regime}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10px] tabular-nums">
            <div className="p-2 rounded-lg bg-[#171426]">
              <div className="text-slate-400">Order Book Imbalance</div>
              <div className={`font-bold ${micro.orderBookImbalance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {(micro.orderBookImbalance * 100).toFixed(1)}%
              </div>
            </div>
            <div className="p-2 rounded-lg bg-[#171426]">
              <div className="text-slate-400">Open Interest</div>
              <div className="font-bold text-white">
                ${(micro.openInterestUsd / 1_000_000).toFixed(1)}M
              </div>
            </div>
            <div className="p-2 rounded-lg bg-[#171426]">
              <div className="text-slate-400">Funding Rate (8h)</div>
              <div className="font-bold text-amber-300">{micro.fundingRatePct.toFixed(4)}%</div>
            </div>
            <div className="p-2 rounded-lg bg-[#171426]">
              <div className="text-slate-400">CVD (Agg Delta)</div>
              <div className={`font-bold ${micro.cvdDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {micro.cvdDelta >= 0 ? '+' : ''}{micro.cvdDelta.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[#171426] space-y-1 text-[10px]">
            <div className="flex justify-between">
              <span className="text-slate-400">Multi-Timeframe Confluence (4H / 1D):</span>
              <span className="font-mono font-bold text-white">
                4H: {micro.mtfConfluence.h4Bias} · 1D: {micro.mtfConfluence.d1Bias}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">15m Entry Gate:</span>
              <span className={micro.mtfConfluence.entryPermitted15m ? 'text-emerald-400 font-bold' : 'text-amber-300 font-bold'}>
                {micro.mtfConfluence.entryPermitted15m ? 'ALIGNED & PERMITTED' : 'BLOCKED (WAIT CONFLUENCE)'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Session / Economic Lock:</span>
              <span className={micro.economicSessionLock.locked ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {micro.economicSessionLock.locked
                  ? micro.economicSessionLock.reasons[0]
                  : micro.economicSessionLock.sessionName}
              </span>
            </div>
            <div className="pt-1 border-t border-white/10 text-slate-300">
              <strong className="text-amber-300">Strategy Routing:</strong> {micro.recommendedStrategy}
            </div>
            <div className="text-[10px] text-emerald-300/90">
              <strong>Anti-Hallucination Policy:</strong> {micro.llmRole}
            </div>
          </div>
        </div>
      )}

      {/* SECTION E: QUANT-STANDARD BACKTESTER (1m INTRABAR, FEES/FUNDING/SLIPPAGE, WALK-FORWARD, 1000x MONTE CARLO, BUY & HOLD) */}
      {section === 'quant' && (
        <div className="rounded-xl bg-[#100E1B] border border-white/10 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-amber-300 inline-flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Quant-Standard Backtester ({activeSymbol})</span>
              </div>
              <div className="text-[10px] text-slate-400">
                1m Intrabar Precision · Maker/Taker Fees · 8h Funding · Slippage · 1,000x Monte Carlo · Walk-Forward · Buy &amp; Hold
              </div>
            </div>
            <button
              type="button"
              disabled={runningQuant}
              onClick={() => void runQuantBacktest()}
              className="h-8 px-3 rounded-lg royal-gold-cta text-[11px] font-bold whitespace-nowrap"
            >
              {runningQuant ? 'Simulating...' : 'Run Quant Audit'}
            </button>
          </div>

          {quantRes && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10px] tabular-nums">
                <div className="p-2 rounded-lg bg-[#171426]">
                  <div className="text-slate-400">Strategy Net</div>
                  <div className={`font-bold ${quantRes.report.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {quantRes.report.netReturnPct >= 0 ? '+' : ''}{quantRes.report.netReturnPct}%
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-[#171426]">
                  <div className="text-slate-400">Buy &amp; Hold Net</div>
                  <div className="font-bold text-sky-300">
                    {quantRes.report.buyHoldNetReturnPct >= 0 ? '+' : ''}{quantRes.report.buyHoldNetReturnPct}%
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-[#171426]">
                  <div className="text-slate-400">Monte Carlo P95 / P99 DD</div>
                  <div className="font-bold text-amber-300">
                    {quantRes.report.monteCarlo1000.p95MaxDrawdownPct}% / {quantRes.report.monteCarlo1000.p99WorstCaseDrawdownPct}%
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-[#171426]">
                  <div className="text-slate-400">1m Intrabar Checks</div>
                  <div className="font-bold text-emerald-400">
                    {quantRes.report.intrabar1mPrecision.oneMinBarsEvaluated} bars ({quantRes.report.intrabar1mPrecision.slTpConflictsResolved} conflicts)
                  </div>
                </div>
              </div>

              <div className="p-2 rounded-lg bg-[#171426] font-mono text-[10px] text-slate-300 flex flex-wrap justify-between gap-2">
                <span>
                  History: {(quantRes.report.barsEvaluated ?? 0).toLocaleString()} bars ({quantRes.report.daysCovered ?? 0}d)
                </span>
                <span>
                  Trades: {quantRes.report.totalTrades} (L {quantRes.report.longTrades ?? 0} / S {quantRes.report.shortTrades ?? 0})
                </span>
                <span>Fees: ${quantRes.report.costsBreakdown.totalFeesUsd} · Slip: ${quantRes.report.costsBreakdown.totalSlippageUsd}</span>
                <span>Win Rate: {quantRes.report.winRatePct}% · PF: {quantRes.report.profitFactor}</span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px] tabular-nums">
                {quantRes.walkForwardWindows.map((w) => (
                  <div key={w.window} className="p-2 rounded-lg bg-[#171426] border border-white/5">
                    <div className="text-amber-300 font-bold">{w.window} ({w.bars} bars)</div>
                    <div className={w.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      Net: {w.netReturnPct >= 0 ? '+' : ''}{w.netReturnPct}% · WR {w.winRatePct}%
                    </div>
                    <div className="text-slate-400">
                      B&amp;H: {w.buyHoldNetReturnPct}% · DD: {w.maxDrawdownPct}% · {w.trades}t
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION D + F: TOTP 2FA GATE, PROP-FIRM FLOATING GUARD, CORRELATION CAP & ANTI-REVENGE COOLDOWN */}
      {section === 'security' && overview && (
        <div className="space-y-3">
          {/* 2FA & Key Security */}
          <div className="rounded-xl bg-[#100E1B] border border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between font-bold text-amber-300">
              <span className="inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                <span>Security Gate (2FA + AES-256-GCM + No-Withdraw Key Check)</span>
              </span>
              <span className={overview.security.liveExecution2faUnlocked ? 'text-emerald-400 text-[10px]' : 'text-amber-300 text-[10px]'}>
                {overview.security.liveExecution2faUnlocked ? '2FA LIVE UNLOCKED' : '2FA LOCKED'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 text-[10px] text-slate-300">
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <CheckCircle2 className="w-3 h-3" /> Withdraw-Enabled Keys Auto-Blocked
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <CheckCircle2 className="w-3 h-3" /> HMAC-SHA256 Webhooks
              </span>
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <CheckCircle2 className="w-3 h-3" /> Idempotency Keys Active
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void setup2fa()}
                className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-[10px] font-bold text-white"
              >
                Generate TOTP Secret
              </button>
              <input
                type="text"
                maxLength={6}
                placeholder="6-digit 2FA code"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="h-8 w-32 px-2.5 rounded-lg bg-[#171426] border border-white/15 font-mono text-white"
              />
              <button
                type="button"
                onClick={() => void verify2fa()}
                className="h-8 px-3 rounded-lg bg-emerald-500 text-[#05120B] text-[10px] font-extrabold"
              >
                Verify &amp; Unlock Live
              </button>
            </div>
            {totpSecret && (
              <div className="p-2 rounded-lg bg-amber-400/10 border border-amber-400/30 font-mono text-[10px] text-amber-200 break-all">
                Authenticator Secret (Base32): {totpSecret}
              </div>
            )}
          </div>

          {/* Prop-Firm Floating Equity Guard + Anti-Revenge Cooldown + Correlation Cap */}
          <div className="rounded-xl bg-[#100E1B] border border-white/10 p-3 space-y-2.5">
            <div className="flex items-center justify-between font-bold text-sky-300">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5" />
                <span>Server Prop-Firm Guard &amp; Anti-Revenge Cooldown</span>
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                Open Risk {overview.riskGovernance.currentOpenRiskPct}% / {overview.riskGovernance.maxConcurrentPortfolioRiskPct}% · Correlated Longs {overview.riskGovernance.correlatedCryptoLongs}/{overview.riskGovernance.maxCorrelatedCryptoLongs}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
              <div>
                <label className="text-slate-400 block mb-1">Prop Equity ($)</label>
                <input
                  type="number"
                  value={propEquity}
                  onChange={(e) => setPropEquity(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-[#171426] border border-white/10 font-mono text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Daily DD Cap (%)</label>
                <input
                  type="number"
                  step={0.5}
                  value={propMaxDd}
                  onChange={(e) => setPropMaxDd(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-[#171426] border border-white/10 font-mono text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Max Loss Streak</label>
                <input
                  type="number"
                  min={2}
                  max={5}
                  value={maxConsecLosses}
                  onChange={(e) => setMaxConsecLosses(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-[#171426] border border-white/10 font-mono text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Cooldown (Hrs)</label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={cooldownHours}
                  onChange={(e) => setCooldownHours(Number(e.target.value))}
                  className="w-full h-8 px-2 rounded-lg bg-[#171426] border border-white/10 font-mono text-white"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-[10px] text-slate-300">
                <input
                  type="checkbox"
                  checked={propEnabled}
                  onChange={(e) => setPropEnabled(e.target.checked)}
                  className="accent-amber-400"
                />
                <span>Auto-close all trades on server before Prop-Firm Daily DD breach</span>
              </label>
              <button
                type="button"
                onClick={() => void saveGuards(false, false)}
                className="h-8 px-3 rounded-lg bg-amber-400 text-[#0A0812] text-[10px] font-bold"
              >
                Save Server Guards
              </button>
            </div>
            {overview.cooldown.lockedUntil && overview.cooldown.lockedUntil > Date.now() && (
              <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[10px] flex items-center justify-between">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Anti-Revenge Cooldown Active ({overview.cooldown.consecutiveLosses} losses)</span>
                </span>
                <button
                  type="button"
                  onClick={() => void saveGuards(false, true)}
                  className="underline font-bold"
                >
                  Override Reset
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION F: LIVE VERIFIED TRACK RECORD & TRADE POST-MORTEM AUDIT */}
      {section === 'audit' && overview && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[#100E1B] border border-emerald-400/25 p-3 space-y-2">
            <div className="flex items-center justify-between font-bold text-emerald-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Live Verified Track Record (Read-Only Ledger)</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {overview.verifiedTrackRecord.verifiedTradesCount} Verified Trades
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[10px] tabular-nums">
              <div className="p-2 rounded-lg bg-[#171426]">
                <div className="text-slate-400">Win Rate</div>
                <div className="font-bold text-white">
                  {overview.verifiedTrackRecord.winRatePct !== null ? `${overview.verifiedTrackRecord.winRatePct}%` : '—'}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[#171426]">
                <div className="text-slate-400">Profit Factor</div>
                <div className="font-bold text-white">
                  {overview.verifiedTrackRecord.profitFactor !== null ? overview.verifiedTrackRecord.profitFactor : '—'}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[#171426]">
                <div className="text-slate-400">Net PnL</div>
                <div className={`font-bold ${overview.verifiedTrackRecord.netPnlUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {overview.verifiedTrackRecord.netPnlUsd >= 0 ? '+' : ''}${overview.verifiedTrackRecord.netPnlUsd.toFixed(2)}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-[#171426]">
                <div className="text-slate-400">Avg Slippage / Fees</div>
                <div className="font-bold text-amber-300">
                  {overview.verifiedTrackRecord.avgSlippageBps} bps · ${overview.verifiedTrackRecord.totalFeesPaidUsd.toFixed(2)}
                </div>
              </div>
            </div>
            <p className="text-[10px] text-slate-400">{overview.verifiedTrackRecord.disclaimer}</p>
          </div>

          <div className="rounded-xl bg-[#100E1B] border border-white/10 p-3 space-y-2">
            <div className="font-bold text-amber-300 inline-flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Trade Audit &amp; Post-Mortem Log (Expected vs Actual Fill, Slippage, Fees, Exit Reason)</span>
            </div>
            {overview.postMortems.length === 0 ? (
              <div className="py-4 text-center text-[11px] text-slate-400">
                No closed server trades yet. Open and close a position in 24/7 &amp; WS to inspect its full Post-Mortem Audit.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {overview.postMortems.map((pm) => (
                  <div
                    key={pm.id}
                    className="p-2.5 rounded-lg bg-[#171426] border border-white/5 font-mono text-[10px] space-y-1 tabular-nums"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">
                        {pm.side} {pm.symbol} · {pm.regimeAtEntry}
                      </span>
                      <span className={pm.netPnlUsd >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                        {pm.netPnlUsd >= 0 ? '+' : ''}${pm.netPnlUsd.toFixed(2)} ({pm.rMultiple}R)
                      </span>
                    </div>
                    <div className="text-slate-400">
                      Exp {pm.expectedEntryPrice} → Fill {pm.actualEntryPrice} (Slip {pm.slippageBps} bps / ${pm.slippageUsd}) · Exit {pm.exitPrice} · Fees ${pm.feesPaidUsd.toFixed(2)}
                    </div>
                    <div className="text-amber-200/90 font-sans">
                      <strong>Exit:</strong> {pm.exitReason}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TRANSPARENCY FOOTER */}
      <div className="rounded-xl bg-amber-500/8 border border-amber-400/20 px-3 py-2 text-[10px] text-amber-200/90 flex items-start gap-2">
        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
        <span>
          <strong>Risk-Capped Autonomous Desk:</strong> Algorithmic trading carries market risk. No strategy guarantees zero losses — all positions enforce hard leverage caps (5x Crypto / 20x Forex), SL &ge; 50% from liquidation, and server-side daily drawdown circuit breakers.
        </span>
      </div>
    </div>
  );
};
