import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  FileSpreadsheet,
  Layers,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  Printer,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  analyzeJournalPostMortem,
  BacktestResult,
  BotJournalTrade,
  BotTradingMode,
  CloudDaemonWatcher,
  CoachFixActionId,
  computeJournalStats,
  computeSessionAndAdvancedAnalytics,
  CustomStrategySpec,
  EconomicCalendarResponse,
  exportJournalCsv,
  exportTaxLotFifoCsv,
  FleetBotItem,
  MonteCarloResult,
  runMonteCarloSimulation,
} from '../lib/botProEngine';

// =========================================================================
// CLEAN INLINE SVG EQUITY CURVE CHART (NO EXTERNAL DEPS, LIGHT/DARK PAIRED)
// =========================================================================

function EquityCurveSvg({
  points,
  baseline,
  oosStartIndex,
  height = 112,
}: {
  points: Array<{ equity: number; outOfSample?: boolean }>;
  baseline: number;
  oosStartIndex?: number;
  height?: number;
}) {
  if (points.length < 2) {
    return (
      <div className="h-24 flex items-center justify-center text-[11px] text-slate-500 dark:text-slate-400 border border-amber-900/10 dark:border-white/10 rounded-lg">
        Run a backtest or close trades to plot the equity curve.
      </div>
    );
  }
  const width = 360;
  const padX = 8;
  const padY = 10;
  const values = points.map((p) => p.equity);
  const minVal = Math.min(baseline, ...values);
  const maxVal = Math.max(baseline, ...values);
  const span = Math.max(1e-6, maxVal - minVal);

  const toX = (i: number) => padX + (i / (points.length - 1)) * (width - padX * 2);
  const toY = (v: number) => height - padY - ((v - minVal) / span) * (height - padY * 2);

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(i).toFixed(1)} ${toY(p.equity).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${toX(points.length - 1).toFixed(1)} ${(height - padY).toFixed(1)} L ${toX(0).toFixed(1)} ${(height - padY).toFixed(1)} Z`;

  const lastEq = points[points.length - 1].equity;
  const isUp = lastEq >= baseline;
  const strokeColor = isUp ? '#10b981' : '#f43f5e';
  const fillColor = isUp ? 'rgba(16,185,129,0.14)' : 'rgba(244,63,94,0.14)';
  const baseY = toY(baseline);
  const oosX =
    typeof oosStartIndex === 'number' && oosStartIndex > 0 && oosStartIndex < points.length
      ? toX(oosStartIndex)
      : null;

  return (
    <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-28 overflow-visible"
        role="img"
        aria-label="Equity curve chart"
      >
        {oosX !== null && (
          <rect
            x={oosX}
            y={padY}
            width={Math.max(0, width - padX - oosX)}
            height={height - padY * 2}
            fill="rgba(245,158,11,0.08)"
          />
        )}
        <line
          x1={padX}
          y1={baseY}
          x2={width - padX}
          y2={baseY}
          stroke="rgba(148,163,184,0.35)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        {oosX !== null && (
          <line
            x1={oosX}
            y1={padY}
            x2={oosX}
            y2={height - padY}
            stroke="rgba(245,158,11,0.55)"
            strokeDasharray="2 2"
            strokeWidth="1"
          />
        )}
        <path d={areaPath} fill={fillColor} />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2" strokeLinecap="round" />
      </svg>
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400 pt-1 tabular-nums">
        <span>Start ${baseline.toLocaleString()}</span>
        {oosX !== null && <span className="text-amber-600 dark:text-amber-300">Shaded: Out-of-Sample (30%)</span>}
        <span className={isUp ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-rose-500 font-bold'}>
          End ${lastEq.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

function MonteCarloFanSvg({
  mc,
  baseline,
}: {
  mc: MonteCarloResult;
  baseline: number;
}) {
  if (!mc.samplePaths.length) return null;
  const width = 360;
  const height = 96;
  const padX = 8;
  const padY = 8;
  const allVals = mc.samplePaths.flatMap((p) => p.map((pt) => pt.equity));
  const minVal = Math.min(baseline, ...allVals);
  const maxVal = Math.max(baseline, ...allVals);
  const span = Math.max(1e-6, maxVal - minVal);
  const maxSteps = Math.max(1, ...mc.samplePaths.map((p) => p.length - 1));
  const toX = (step: number) => padX + (step / maxSteps) * (width - padX * 2);
  const toY = (v: number) => height - padY - ((v - minVal) / span) * (height - padY * 2);
  const baseY = toY(baseline);

  return (
    <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-24 overflow-visible"
        role="img"
        aria-label="Monte Carlo 1,000-path fan chart"
      >
        <line
          x1={padX}
          y1={baseY}
          x2={width - padX}
          y2={baseY}
          stroke="rgba(148,163,184,0.35)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        {mc.samplePaths.map((path, idx) => {
          const d = path
            .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${toX(pt.step).toFixed(1)} ${toY(pt.equity).toFixed(1)}`)
            .join(' ');
          const endEq = path[path.length - 1]?.equity ?? baseline;
          const color = endEq >= baseline ? '#10b981' : '#f43f5e';
          return (
            <path
              key={idx}
              d={d}
              fill="none"
              stroke={color}
              strokeOpacity="0.45"
              strokeWidth="1.25"
            />
          );
        })}
      </svg>
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-slate-400 pt-1 tabular-nums">
        <span>P5 Worst: ${mc.p5WorstEquity.toLocaleString()}</span>
        <span className="text-amber-600 dark:text-amber-300 font-bold">
          Median: ${mc.medianEndingEquity.toLocaleString()}
        </span>
        <span className="text-emerald-600 dark:text-emerald-400">
          P95 Best: ${mc.p95BestEquity.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

// =========================================================================
// 1. ECONOMIC NEWS BLACKOUT CALENDAR BAR
// =========================================================================

export function NewsBlackoutBar({
  calendar,
  enabled,
  onToggleEnabled,
  onRefresh,
  loading,
}: {
  calendar: EconomicCalendarResponse | null;
  enabled: boolean;
  onToggleEnabled: () => void;
  onRefresh: () => void;
  loading: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const nextHigh = useMemo(
    () => calendar?.upcomingEvents.find((e) => e.impact === 'HIGH') || calendar?.upcomingEvents[0] || null,
    [calendar]
  );

  const fmtCountdown = (mins: number) => {
    if (Math.abs(mins) < 60) return mins <= 0 ? `${Math.abs(mins)}m ago` : `in ${mins}m`;
    const hrs = Math.floor(Math.abs(mins) / 60);
    const rem = Math.abs(mins) % 60;
    return mins < 0 ? `${hrs}h ${rem}m ago` : `in ${hrs}h ${rem}m`;
  };

  return (
    <div
      className={`rounded-xl border px-3 py-2.5 text-xs space-y-2 ${
        calendar?.blackoutActive && enabled
          ? 'bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-200'
          : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/12 dark:border-amber-400/18 text-[#18122B] dark:text-slate-200'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1.5 text-left min-w-0"
        >
          <CalendarClock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          <div className="min-w-0">
            <div className="text-[11px] font-bold truncate">
              {calendar?.blackoutActive && enabled
                ? `News Blackout Active · ${calendar.activeBlackoutEvent?.currency} ${calendar.activeBlackoutEvent?.title}`
                : nextHigh
                ? `Next Macro Event · ${nextHigh.currency} ${nextHigh.title}`
                : 'Macro Calendar · Clear'}
            </div>
            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {nextHigh ? `${nextHigh.impact} Impact · ${fmtCountdown(nextHigh.minutesAway)}` : 'No red-folder shock within window'}
              {calendar?.source ? ` · ${calendar.source}` : ''}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="p-1.5 rounded-lg border border-amber-900/10 dark:border-white/10 text-slate-500 hover:text-amber-500"
            title="Refresh Economic Calendar"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onToggleEnabled}
            className={`px-2 py-1 rounded-lg text-[10px] font-mono font-bold border whitespace-nowrap ${
              enabled
                ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-200/60 dark:bg-white/5 border-slate-300 dark:border-white/10 text-slate-500'
            }`}
          >
            {enabled ? 'Shield ON (±20m)' : 'Shield OFF'}
          </button>
        </div>
      </div>

      {expanded && calendar && calendar.upcomingEvents.length > 0 && (
        <div className="pt-2 border-t border-amber-900/10 dark:border-white/10 space-y-1 max-h-36 overflow-y-auto">
          {calendar.upcomingEvents.slice(0, 6).map((ev) => (
            <div
              key={ev.id}
              className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums py-0.5"
            >
              <span className="truncate">
                <span className={ev.impact === 'HIGH' ? 'text-rose-500 font-bold' : 'text-amber-500 font-bold'}>
                  {ev.currency}
                </span>{' '}
                · {ev.title}
              </span>
              <span className="shrink-0 text-slate-500 dark:text-slate-400">
                {fmtCountdown(ev.minutesAway)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 2. WALK-FORWARD HISTORICAL BACKTESTER VIEW
// =========================================================================

export function BacktestDeskView({
  sessionToken,
  marketType,
  pairSymbol,
  forexPairCode,
  binanceSymbol,
  defaultInterval,
  defaultRiskPct,
  defaultSlPct,
  defaultTpPct,
  defaultLeverage,
  activeStrategy = null,
}: {
  sessionToken: string;
  marketType: 'forex' | 'crypto';
  pairSymbol: string;
  forexPairCode?: string;
  binanceSymbol: string;
  defaultInterval: string;
  defaultRiskPct: number;
  defaultSlPct: number;
  defaultTpPct: number;
  defaultLeverage: number;
  activeStrategy?: CustomStrategySpec | null;
}) {
  const [btInterval, setBtInterval] = useState(defaultInterval === '1s' ? '15m' : defaultInterval || '1h');
  const [capitalUsd, setCapitalUsd] = useState(1000);
  const [riskPct, setRiskPct] = useState(defaultRiskPct || 0.35);
  const [bars, setBars] = useState(320);
  const [partialTp, setPartialTp] = useState(true);
  const [regimeFilter, setRegimeFilter] = useState(true);
  const [useCustomStrategy, setUseCustomStrategy] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BacktestResult | null>(null);

  const runBacktest = async () => {
    if (running) return;
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/terminal/backtest', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({
          sessionToken,
          marketType,
          forexPairCode,
          binanceSymbol,
          interval: btInterval,
          initialCapitalUsd: capitalUsd,
          riskPerTradePct: activeStrategy && useCustomStrategy ? activeStrategy.riskPerTradePct : riskPct,
          stopLossPct: activeStrategy && useCustomStrategy ? activeStrategy.stopLossPct : defaultSlPct,
          takeProfitPct: activeStrategy && useCustomStrategy ? activeStrategy.takeProfitPct : defaultTpPct,
          leverage: defaultLeverage,
          bars,
          partialTpEnabled: partialTp,
          regimeFilterEnabled: regimeFilter,
          customStrategy: activeStrategy && useCustomStrategy ? activeStrategy : undefined,
        }),
      });
      const data = (await res.json()) as BacktestResult;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Historical backtest failed');
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete backtest');
    } finally {
      setRunning(false);
    }
  };

  const oosIndex = useMemo(() => {
    if (!result) return undefined;
    const idx = result.equityCurve.findIndex((p) => p.outOfSample);
    return idx >= 0 ? idx : undefined;
  }, [result]);

  const monteCarlo = useMemo(() => {
    if (!result || result.trades.length < 3) return null;
    return runMonteCarloSimulation(
      result.trades.map((t) => t.pnlUsd),
      result.initialCapitalUsd,
      1000
    );
  }, [result]);

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="font-bold text-[#18122B] dark:text-amber-100 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-amber-500" />
            <span>Walk-Forward Backtester · {pairSymbol}</span>
          </div>
          <span className="text-[10px] font-mono text-slate-500">70% Train / 30% OOS</span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Timeframe</label>
            <select
              value={btInterval}
              onChange={(e) => setBtInterval(e.target.value)}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-[#18122B] dark:text-white"
            >
              <option value="15m">15m</option>
              <option value="1h">1H</option>
              <option value="4h">4H</option>
              <option value="1d">1D</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Start Capital ($)</label>
            <input
              type="number"
              min={50}
              max={100000}
              value={capitalUsd}
              onChange={(e) => setCapitalUsd(Math.max(50, Number(e.target.value) || 1000))}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-[#18122B] dark:text-white tabular-nums"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Risk / Trade (%)</label>
            <input
              type="number"
              step={0.25}
              min={0.25}
              max={5}
              value={riskPct}
              onChange={(e) => setRiskPct(Math.max(0.25, Math.min(5, Number(e.target.value) || 1.5)))}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-[#18122B] dark:text-white tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pt-0.5">
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={partialTp}
              onChange={(e) => setPartialTp(e.target.checked)}
              className="accent-amber-500"
            />
            <span>TP1 50% + Breakeven</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={regimeFilter}
              onChange={(e) => setRegimeFilter(e.target.checked)}
              className="accent-amber-500"
            />
            <span>ADX Regime Shield</span>
          </label>
          <select
            value={bars}
            onChange={(e) => setBars(Number(e.target.value))}
            className="h-7 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white"
          >
            <option value={200}>200 Bars</option>
            <option value={320}>320 Bars</option>
            <option value={450}>450 Bars</option>
          </select>
        </div>

        {activeStrategy && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-2 flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 cursor-pointer min-w-0 text-[11px] font-bold text-amber-800 dark:text-amber-200">
              <input
                type="checkbox"
                checked={useCustomStrategy}
                onChange={(e) => setUseCustomStrategy(e.target.checked)}
                className="accent-amber-500 shrink-0"
              />
              <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
              <span className="truncate">Test Custom Rule: {activeStrategy.name}</span>
            </label>
            <span className="text-[10px] font-mono text-slate-500 shrink-0">
              {activeStrategy.buyRules.length}B / {activeStrategy.sellRules.length}S
            </span>
          </div>
        )}

        <button
          type="button"
          disabled={running}
          onClick={() => void runBacktest()}
          className="w-full h-9 rounded-lg royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
          <span>
            {running
              ? 'Simulating Historical Bars + Friction...'
              : activeStrategy && useCustomStrategy
              ? `Backtest "${activeStrategy.name}" + 1,000x Monte Carlo`
              : 'Run Walk-Forward Backtest + 1,000x Monte Carlo'}
          </span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11px] text-rose-500">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-2.5">
          <div
            className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
              result.walkForwardPassed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold text-[11px]">
              {result.walkForwardPassed ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {result.walkForwardPassed
                  ? 'Walk-Forward Verified (Out-of-Sample Profitable)'
                  : 'Needs Tuning Before Live Capital (Inspect OOS / Drawdown)'}
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold tabular-nums shrink-0">
              {result.netReturnPct >= 0 ? '+' : ''}
              {result.netReturnPct}%
            </span>
          </div>

          <EquityCurveSvg
            points={result.equityCurve}
            baseline={result.initialCapitalUsd}
            oosStartIndex={oosIndex}
          />

          <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums text-center">
            <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
              <div className="text-[10px] text-slate-500">Win Rate</div>
              <div className="text-xs font-bold text-[#18122B] dark:text-white">
                {result.winRatePct}% ({result.wins}/{result.totalTrades})
              </div>
            </div>
            <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
              <div className="text-[10px] text-slate-500">Profit Factor</div>
              <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                {result.profitFactor.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
              <div className="text-[10px] text-slate-500">Max Drawdown</div>
              <div className="text-xs font-bold text-rose-500">-{result.maxDrawdownPct}%</div>
            </div>
            <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
              <div className="text-[10px] text-slate-500">Sharpe / Sortino</div>
              <div className="text-xs font-bold text-[#18122B] dark:text-white">
                {result.sharpeRatio} / {result.sortinoRatio}
              </div>
            </div>
            <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
              <div className="text-[10px] text-slate-500">Deflated Sharpe</div>
              <div className="text-xs font-bold text-amber-600 dark:text-amber-300">
                {result.deflatedSharpeScore}
              </div>
            </div>
            <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
              <div className="text-[10px] text-slate-500">OOS Return</div>
              <div
                className={`text-xs font-bold ${
                  result.outOfSampleReturnPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                }`}
              >
                {result.outOfSampleReturnPct >= 0 ? '+' : ''}
                {result.outOfSampleReturnPct}%
              </div>
            </div>
          </div>

          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 px-1 tabular-nums">
            Friction modeled: {result.assumptions.spreadBps} bps spread · {result.assumptions.slippageBps} bps slippage · {result.assumptions.feeBps} bps protocol fee · Expectancy ${result.expectancyUsd}/trade
          </div>

          {monteCarlo && monteCarlo.iterations > 0 && (
            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[11px] text-[#18122B] dark:text-amber-100">
                  Monte Carlo Stress Test ({monteCarlo.iterations.toLocaleString()} Resampled Paths)
                </span>
                <span
                  className={`text-[10px] font-mono font-bold tabular-nums ${
                    monteCarlo.riskOfRuinPct <= 5
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : monteCarlo.riskOfRuinPct <= 20
                      ? 'text-amber-600 dark:text-amber-300'
                      : 'text-rose-500'
                  }`}
                >
                  Risk of Ruin: {monteCarlo.riskOfRuinPct}%
                </span>
              </div>
              <MonteCarloFanSvg mc={monteCarlo} baseline={result.initialCapitalUsd} />
              <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums text-center text-[10px]">
                <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-1.5">
                  <div className="text-slate-500">Profit Prob</div>
                  <div className="font-bold text-emerald-600 dark:text-emerald-400">
                    {monteCarlo.profitProbabilityPct}%
                  </div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-1.5">
                  <div className="text-slate-500">P95 Max DD</div>
                  <div className="font-bold text-rose-500">-{monteCarlo.p95MaxDrawdownPct}%</div>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-1.5">
                  <div className="text-slate-500">Median Equity</div>
                  <div className="font-bold text-[#18122B] dark:text-white">
                    ${monteCarlo.medianEndingEquity.toLocaleString()}
                  </div>
                </div>
              </div>
            </div>
          )}

          {result.trades.length > 0 && (
            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-1.5 max-h-44 overflow-y-auto">
              <div className="text-[10px] font-mono font-bold text-slate-500">
                Recent Simulated Trades ({result.trades.length})
              </div>
              {result.trades.slice(0, 12).map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums py-1 border-t border-amber-900/8 dark:border-white/8"
                >
                  <span className="truncate">
                    <span className={t.side === 'buy' ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                      {t.side.toUpperCase()}
                    </span>{' '}
                    · {t.exitReason} {t.outOfSample ? '· OOS' : ''}
                  </span>
                  <span className={t.pnlUsd >= 0 ? 'text-emerald-500 font-bold shrink-0' : 'text-rose-500 font-bold shrink-0'}>
                    {t.pnlUsd >= 0 ? '+' : ''}${t.pnlUsd.toFixed(2)} ({t.rMultiple >= 0 ? '+' : ''}{t.rMultiple}R)
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 3. PERFORMANCE ANALYTICS JOURNAL VIEW
// =========================================================================

export function JournalAnalyticsView({
  trades,
  startingEquityUsd,
  onClearPaper,
  onApplyCoachFix,
}: {
  trades: BotJournalTrade[];
  startingEquityUsd: number;
  onClearPaper: () => void;
  onApplyCoachFix?: (action: CoachFixActionId) => void;
}) {
  const [filterMode, setFilterMode] = useState<'all' | BotTradingMode>('all');
  const [appliedFixes, setAppliedFixes] = useState<Record<string, boolean>>({});
  const filtered = useMemo(
    () => (filterMode === 'all' ? trades : trades.filter((t) => t.mode === filterMode)),
    [trades, filterMode]
  );
  const stats = useMemo(
    () => computeJournalStats(filtered, startingEquityUsd),
    [filtered, startingEquityUsd]
  );
  const advanced = useMemo(
    () => computeSessionAndAdvancedAnalytics(filtered, startingEquityUsd),
    [filtered, startingEquityUsd]
  );
  const coachReport = useMemo(() => analyzeJournalPostMortem(filtered), [filtered]);

  const handleDownloadCsv = () => {
    const csv = exportJournalCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ahraxhy-bot-journal-${filterMode}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTaxCsv = () => {
    const csv = exportTaxLotFifoCsv(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ahraxhy-tax-fifo-${filterMode}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#FAF8F4] dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10">
          {(['all', 'paper', 'live'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setFilterMode(m)}
              className={`px-2 py-1 rounded-md text-[10px] font-bold transition-colors whitespace-nowrap ${
                filterMode === m
                  ? 'bg-amber-400/20 text-[#18122B] dark:text-amber-200'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {m === 'all' ? 'All' : m === 'paper' ? 'Paper' : 'Live'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleDownloadCsv}
            className="h-7 px-2 rounded-lg border border-amber-900/12 dark:border-white/10 text-[10px] font-bold text-slate-600 dark:text-amber-200 inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={handleDownloadTaxCsv}
            className="h-7 px-2 rounded-lg border border-amber-900/12 dark:border-white/10 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
            title="Download FIFO Capital Gains Tax Lot CSV"
          >
            <FileSpreadsheet className="w-3 h-3" />
            <span>Tax FIFO</span>
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => window.print()}
            className="h-7 px-2 rounded-lg border border-amber-900/12 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
            title="Print or Save PDF Audit Statement"
          >
            <Printer className="w-3 h-3" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={onClearPaper}
            className="h-7 px-2 rounded-lg border border-rose-500/25 text-[10px] font-bold text-rose-500 inline-flex items-center gap-1 whitespace-nowrap"
            title="Reset Paper Journal"
          >
            <Trash2 className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      <EquityCurveSvg
        points={stats.equityPoints.map((p) => ({ equity: p.equity }))}
        baseline={startingEquityUsd}
      />

      <div className="grid grid-cols-3 gap-1.5 font-mono tabular-nums text-center">
        <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
          <div className="text-[10px] text-slate-500">Win Rate</div>
          <div className="text-xs font-bold text-[#18122B] dark:text-white">
            {stats.winRatePct}% ({stats.wins}/{stats.totalTrades})
          </div>
        </div>
        <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
          <div className="text-[10px] text-slate-500">Profit Factor</div>
          <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
            {stats.profitFactor.toFixed(2)}
          </div>
        </div>
        <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
          <div className="text-[10px] text-slate-500">Net PnL</div>
          <div className={`text-xs font-bold ${stats.totalNetPnlUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
            {stats.totalNetPnlUsd >= 0 ? '+' : ''}${stats.totalNetPnlUsd.toFixed(2)}
          </div>
        </div>
        <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
          <div className="text-[10px] text-slate-500">Expectancy</div>
          <div className="text-xs font-bold text-[#18122B] dark:text-white">
            ${stats.expectancyUsd.toFixed(2)}/tr
          </div>
        </div>
        <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
          <div className="text-[10px] text-slate-500">Max Drawdown</div>
          <div className="text-xs font-bold text-rose-500">-{stats.maxDrawdownPct}%</div>
        </div>
        <div className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2">
          <div className="text-[10px] text-slate-500">Avg Slippage</div>
          <div className="text-xs font-bold text-amber-600 dark:text-amber-300">
            {stats.avgSlippageBps} bps
          </div>
        </div>
      </div>

      {/* INSTITUTIONAL MAE / MFE & CALMAR / RECOVERY / ULCER TELEMETRY */}
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[10px] font-mono">
          <span className="font-bold text-slate-500">Institutional Risk &amp; Excursion (MAE/MFE)</span>
          <span className="text-amber-600 dark:text-amber-300 tabular-nums">
            Streaks: +{advanced.maxWinStreak}W / -{advanced.maxLossStreak}L
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5 font-mono tabular-nums text-center text-[10px]">
          <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
            <div className="text-slate-500">Calmar</div>
            <div className="font-bold text-[#18122B] dark:text-white">{advanced.calmarRatio}</div>
          </div>
          <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
            <div className="text-slate-500">Recovery</div>
            <div className="font-bold text-[#18122B] dark:text-white">{advanced.recoveryFactor}</div>
          </div>
          <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
            <div className="text-slate-500">Ulcer Idx</div>
            <div className="font-bold text-amber-600 dark:text-amber-300">{advanced.ulcerIndex}</div>
          </div>
          <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
            <div className="text-slate-500">MFE / MAE</div>
            <div className="font-bold text-emerald-600 dark:text-emerald-400">
              {advanced.avgFavorableExcursionPct}%/{advanced.avgAdverseExcursionPct}%
            </div>
          </div>
        </div>
        <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
          {advanced.slEfficiencyNote}
        </div>
      </div>

      {/* GLOBAL SESSION PERFORMANCE HEATMAP */}
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-1.5">
        <div className="text-[10px] font-mono font-bold text-slate-500">
          Session Performance Heatmap (UTC)
        </div>
        <div className="space-y-1">
          {advanced.sessions.map((s) => (
            <div
              key={s.session}
              className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums py-1 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8"
            >
              <div className="min-w-0">
                <span className="font-bold text-[#18122B] dark:text-white">{s.session}</span>{' '}
                <span className="text-slate-400">({s.windowUtc})</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-slate-500">
                  {s.trades > 0 ? `${s.winRatePct}% (${s.trades})` : '0 trades'}
                </span>
                <span
                  className={`font-bold px-1.5 py-0.5 rounded ${
                    s.trades === 0
                      ? 'bg-slate-200/60 dark:bg-white/5 text-slate-400'
                      : s.pnlUsd >= 0
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/15 text-rose-500'
                  }`}
                >
                  {s.pnlUsd >= 0 ? '+' : ''}${s.pnlUsd.toFixed(2)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {stats.byRegime.length > 0 && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-1">
          <div className="text-[10px] font-mono font-bold text-slate-500">Performance by Market Regime</div>
          {stats.byRegime.map((r) => (
            <div key={r.regime} className="flex items-center justify-between text-[10px] font-mono tabular-nums py-0.5">
              <span className="text-slate-700 dark:text-slate-300">{r.regime.replace(/_/g, ' ')}</span>
              <span>
                {r.winRatePct}% ({r.trades}) ·{' '}
                <span className={r.pnlUsd >= 0 ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                  {r.pnlUsd >= 0 ? '+' : ''}${r.pnlUsd.toFixed(2)}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}

      {/* AI POST-TRADE PERFORMANCE COACH WITH 1-CLICK AUTO-FIX */}
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-500/25 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-[#18122B] dark:text-amber-100">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>AI Post-Trade Performance Coach</span>
          </div>
          <span
            className={`px-2 py-0.5 rounded font-mono text-[11px] font-extrabold tabular-nums ${
              coachReport.grade.startsWith('A')
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : coachReport.grade === 'B'
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
            }`}
          >
            Grade {coachReport.grade}
          </span>
        </div>

        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
          {coachReport.summarySwahili}
        </p>

        {(coachReport.bestSession || coachReport.bestPair) && (
          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono tabular-nums">
            <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
              <div className="text-slate-500">Best Session / Pair</div>
              <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                {coachReport.bestSession || '—'} · {coachReport.bestPair || '—'}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
              <div className="text-slate-500">Watchlist / Leakage</div>
              <div className="font-bold text-rose-500 truncate">
                {coachReport.worstSession || 'None'} · {coachReport.worstPair || 'None'}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          {coachReport.insights.map((ins) => {
            const applied = Boolean(appliedFixes[ins.id]);
            return (
              <div
                key={ins.id}
                className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div
                      className={`text-[11px] font-bold ${
                        ins.severity === 'critical'
                          ? 'text-rose-600 dark:text-rose-400'
                          : ins.severity === 'warning'
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {ins.title}
                    </div>
                    <p className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug mt-0.5">
                      {ins.detail}
                    </p>
                  </div>
                  {ins.fixAction && onApplyCoachFix && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyCoachFix(ins.fixAction!);
                        setAppliedFixes((prev) => ({ ...prev, [ins.id]: true }));
                      }}
                      className={`px-2 py-1 rounded-md text-[10px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                        applied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 hover:opacity-90'
                      }`}
                    >
                      <Wrench className="w-2.5 h-2.5" />
                      <span>{applied ? 'Applied' : ins.fixLabel || 'Auto-Fix'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
          No closed bot trades recorded yet. Turn on Paper Trading or Live Bot to populate your verified audit journal.
        </div>
      ) : (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-1.5 max-h-52 overflow-y-auto">
          <div className="text-[10px] font-mono font-bold text-slate-500">
            Trade Audit Ledger ({filtered.length})
          </div>
          {filtered.slice(0, 25).map((tr) => (
            <div
              key={tr.id}
              className="py-1.5 border-t border-amber-900/8 dark:border-white/8 text-[10px] font-mono tabular-nums space-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#18122B] dark:text-white truncate">
                  {tr.mode.toUpperCase()} · {tr.side.toUpperCase()} {tr.pair}
                </span>
                <span className={tr.pnlUsd >= 0 ? 'text-emerald-500 font-bold shrink-0' : 'text-rose-500 font-bold shrink-0'}>
                  {tr.pnlUsd >= 0 ? '+' : ''}${tr.pnlUsd.toFixed(2)} ({tr.rMultiple >= 0 ? '+' : ''}{tr.rMultiple}R)
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span>
                  {tr.entryPrice} → {tr.exitPrice} · {tr.exitReason}
                </span>
                <span>{new Date(tr.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 4. 24/7 SERVER-SIDE CLOUD WATCHDOG PANEL
// =========================================================================

export function CloudDaemonView({
  watcher,
  loading,
  pairSymbol,
  tradingMode,
  sessionToken = '',
  marketType = 'crypto',
  fleetBackup = [],
  onFleetSync,
  onStart,
  onStop,
  onRefresh,
}: {
  watcher: CloudDaemonWatcher | null;
  loading: boolean;
  pairSymbol: string;
  tradingMode: BotTradingMode;
  sessionToken?: string;
  marketType?: 'forex' | 'crypto';
  fleetBackup?: Array<{
    symbol: string;
    marketType: 'forex' | 'crypto';
    strategyType: 'trend' | 'grid' | 'dca';
    allocatedUsd: number;
    interval?: string;
  }>;
  onFleetSync?: (
    specs: Array<{
      symbol: string;
      marketType: 'forex' | 'crypto';
      strategyType: 'trend' | 'grid' | 'dca';
      allocatedUsd: number;
      interval?: string;
    }>
  ) => void;
  onStart: (webhookUrl: string) => void;
  onStop: () => void;
  onRefresh: () => void;
}) {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [fleet, setFleet] = useState<FleetBotItem[]>([]);
  const [fleetBusy, setFleetBusy] = useState(false);
  const [fleetRestoring, setFleetRestoring] = useState(false);
  const [fleetError, setFleetError] = useState<string | null>(null);
  const [newFleetPair, setNewFleetPair] = useState(pairSymbol);
  const [newFleetStrategy, setNewFleetStrategy] = useState<'trend' | 'grid' | 'dca'>('trend');
  const [newFleetAlloc, setNewFleetAlloc] = useState(250);
  const [connectors, setConnectors] = useState<
    Array<{ id: string; venue: string; label: string; testnet: boolean }>
  >([]);
  const [selectedConnectorId, setSelectedConnectorId] = useState('');
  const [liveRouteEnabled, setLiveRouteEnabled] = useState(false);

  const [tgCmdInput, setTgCmdInput] = useState('');
  const [tgBusy, setTgBusy] = useState(false);
  const [tgLog, setTgLog] = useState<Array<{ cmd: string; reply: string; at: number }>>([]);
  const [tgWebhookUrl, setTgWebhookUrl] = useState('');
  const [tgBotTokenInput, setTgBotTokenInput] = useState('');
  const [tgChatIdInput, setTgChatIdInput] = useState('');
  const [tgMaskedToken, setTgMaskedToken] = useState('');
  const [tgConfigOpen, setTgConfigOpen] = useState(false);
  const [tgConfigMsg, setTgConfigMsg] = useState<string | null>(null);
  const [copiedTgUrl, setCopiedTgUrl] = useState(false);

  useEffect(() => {
    setNewFleetPair(pairSymbol);
  }, [pairSymbol]);

  const loadFleet = useCallback(async () => {
    if (!sessionToken) return;
    try {
      const headers = { Accept: 'application/json', 'X-Ahraxhy-Session': sessionToken };
      const [fleetRes, connRes, tgRes] = await Promise.all([
        fetch('/api/terminal/fleet', { credentials: 'same-origin', headers }),
        fetch('/api/terminal/connectors', { credentials: 'same-origin', headers }),
        fetch('/api/terminal/telegram/config', { credentials: 'same-origin', headers }),
      ]);
      const data = (await fleetRes.json()) as { ok?: boolean; fleet?: FleetBotItem[] };
      if (data.ok && Array.isArray(data.fleet)) {
        setFleet(data.fleet);
        if (data.fleet.length > 0 && onFleetSync) {
          onFleetSync(
            data.fleet.map((f) => ({
              symbol: f.symbol,
              marketType: f.marketType,
              strategyType: f.strategyType,
              allocatedUsd: f.allocatedUsd,
              interval: f.interval,
            }))
          );
        }
      }

      if (connRes.ok) {
        const cd = (await connRes.json()) as {
          ok?: boolean;
          connectors?: Array<{ id: string; venue: string; label: string; testnet: boolean }>;
        };
        if (cd.ok && Array.isArray(cd.connectors)) {
          setConnectors(
            cd.connectors.filter((c) => ['binance', 'bybit', 'oanda'].includes(c.venue))
          );
        }
      }

      if (tgRes.ok) {
        const td = (await tgRes.json()) as {
          ok?: boolean;
          telegram?: {
            webhookUrl?: string;
            maskedToken?: string;
            chatId?: string;
          };
        };
        if (td.ok && td.telegram) {
          setTgWebhookUrl(td.telegram.webhookUrl || '');
          setTgMaskedToken(td.telegram.maskedToken || '');
          if (td.telegram.chatId) setTgChatIdInput(td.telegram.chatId);
        }
      }
    } catch {
      // non-fatal background load
    }
  }, [sessionToken]);

  useEffect(() => {
    void loadFleet();
  }, [loadFleet]);

  const addFleetBot = async () => {
    if (!sessionToken || fleetBusy) return;
    setFleetBusy(true);
    setFleetError(null);
    try {
      const res = await fetch('/api/terminal/fleet/add', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({
          symbol: newFleetPair.trim() || pairSymbol,
          marketType,
          strategyType: newFleetStrategy,
          mode: liveRouteEnabled && selectedConnectorId ? 'live' : tradingMode,
          interval: '15m',
          allocatedUsd: newFleetAlloc,
          ...(selectedConnectorId
            ? { connectorId: selectedConnectorId, liveExecute: liveRouteEnabled }
            : {}),
        }),
      });
      const data = (await res.json()) as { ok?: boolean; fleet?: FleetBotItem[]; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not deploy fleet bot');
      }
      if (Array.isArray(data.fleet)) {
        setFleet(data.fleet);
        onFleetSync?.(
          data.fleet.map((f) => ({
            symbol: f.symbol,
            marketType: f.marketType,
            strategyType: f.strategyType,
            allocatedUsd: f.allocatedUsd,
            interval: f.interval,
          }))
        );
      }
    } catch (err) {
      setFleetError(err instanceof Error ? err.message : 'Fleet error');
    } finally {
      setFleetBusy(false);
    }
  };

  const restoreFleetFromBackup = async () => {
    if (!sessionToken || fleetRestoring || !fleetBackup.length) return;
    setFleetRestoring(true);
    setFleetError(null);
    try {
      let latestFleet: FleetBotItem[] = [];
      for (const spec of fleetBackup.slice(0, 8)) {
        const res = await fetch('/api/terminal/fleet/add', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Ahraxhy-Session': sessionToken,
          },
          body: JSON.stringify({
            symbol: spec.symbol,
            marketType: spec.marketType,
            strategyType: spec.strategyType,
            mode: tradingMode,
            interval: spec.interval || '15m',
            allocatedUsd: spec.allocatedUsd || 250,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; fleet?: FleetBotItem[] };
        if (data.ok && Array.isArray(data.fleet)) {
          latestFleet = data.fleet;
        }
      }
      if (latestFleet.length > 0) setFleet(latestFleet);
    } catch (err) {
      setFleetError(err instanceof Error ? err.message : 'Restore failed');
    } finally {
      setFleetRestoring(false);
    }
  };

  const toggleFleetBot = async (id: string, active: boolean) => {
    if (!sessionToken || fleetBusy) return;
    setFleetBusy(true);
    try {
      const res = await fetch('/api/terminal/fleet/toggle', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ id, active: !active }),
      });
      const data = (await res.json()) as { ok?: boolean; fleet?: FleetBotItem[] };
      if (data.ok && Array.isArray(data.fleet)) setFleet(data.fleet);
    } finally {
      setFleetBusy(false);
    }
  };

  const removeFleetBot = async (id: string) => {
    if (!sessionToken || fleetBusy) return;
    setFleetBusy(true);
    try {
      const res = await fetch(`/api/terminal/fleet/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { Accept: 'application/json', 'X-Ahraxhy-Session': sessionToken },
      });
      const data = (await res.json()) as { ok?: boolean; fleet?: FleetBotItem[] };
      if (data.ok && Array.isArray(data.fleet)) {
        setFleet(data.fleet);
        onFleetSync?.(
          data.fleet.map((f) => ({
            symbol: f.symbol,
            marketType: f.marketType,
            strategyType: f.strategyType,
            allocatedUsd: f.allocatedUsd,
            interval: f.interval,
          }))
        );
      }
    } finally {
      setFleetBusy(false);
    }
  };

  const saveTelegramTwoWay = async () => {
    if (!sessionToken || tgBusy) return;
    setTgBusy(true);
    setTgConfigMsg(null);
    try {
      const res = await fetch('/api/terminal/telegram/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({
          botToken: tgBotTokenInput.trim() || undefined,
          chatId: tgChatIdInput.trim() || undefined,
          enabled: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        telegram?: { maskedToken?: string; webhookUrl?: string; chatId?: string };
      };
      if (!res.ok || !data.ok) {
        setTgConfigMsg(data.error || 'Could not save Telegram credentials');
      } else {
        setTgMaskedToken(data.telegram?.maskedToken || tgMaskedToken);
        setTgBotTokenInput('');
        setTgConfigMsg('Telegram 2-Way Bot encrypted & linked! Commands now reply directly to your Telegram.');
      }
    } finally {
      setTgBusy(false);
    }
  };

  const runTelegramCmd = async (cmdText: string) => {
    const clean = cmdText.trim();
    if (!sessionToken || !clean || tgBusy) return;
    setTgBusy(true);
    try {
      const res = await fetch('/api/terminal/telegram/command', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': sessionToken,
        },
        body: JSON.stringify({ command: clean }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        reply?: string;
        fleet?: FleetBotItem[];
        deliveredToTelegram?: boolean;
      };
      setTgLog((prev) => [
        {
          cmd: `${clean}${data.deliveredToTelegram ? ' (Sent to TG ✓)' : ''}`,
          reply: data.reply || 'Command executed.',
          at: Date.now(),
        },
        ...prev.slice(0, 5),
      ]);
      if (Array.isArray(data.fleet)) setFleet(data.fleet);
      if (clean === '/kill' || clean === '/closeall') onRefresh();
      setTgCmdInput('');
    } finally {
      setTgBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-[#18122B] dark:text-amber-100">
            <Cloud className="w-4 h-4 text-amber-500" />
            <span>24/7 Server Cloud Watchdog</span>
          </div>
          <button
            type="button"
            onClick={() => {
              onRefresh();
              void loadFleet();
            }}
            disabled={loading}
            className="p-1.5 rounded-lg border border-amber-900/10 dark:border-white/10 text-slate-500 hover:text-amber-500"
            title="Refresh Cloud Watchdog & Fleet"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
          Runs continuously on the server every 60s even when your phone or browser is closed. In{' '}
          <strong className="text-amber-600 dark:text-amber-300">Paper Mode</strong> it auto-executes &amp; manages TP1/TP2/SL 24/7; in{' '}
          <strong className="text-emerald-600 dark:text-emerald-400">Live Mode</strong> it stays 100% non-custodial (private keys never leave your device) and pushes instant Telegram/Discord alerts.
        </p>

        <div className="space-y-1">
          <label className="text-[10px] text-slate-500 block">
            Optional Telegram or Discord Alert Webhook (HTTPS only)
          </label>
          <input
            type="url"
            value={webhookUrl}
            onChange={(e) => setWebhookUrl(e.target.value)}
            placeholder="https://discord.com/api/webhooks/... or https://api.telegram.org/bot.../sendMessage?chat_id=..."
            className="w-full h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => onStart(webhookUrl)}
            className="flex-1 h-9 rounded-lg royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>
              {watcher?.active
                ? `Update 24/7 Watcher (${pairSymbol})`
                : `Arm 24/7 Cloud Watchdog (${tradingMode.toUpperCase()})`}
            </span>
          </button>
          {watcher?.active && (
            <button
              type="button"
              disabled={loading}
              onClick={onStop}
              className="h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <Square className="w-3 h-3" />
              <span>Stop</span>
            </button>
          )}
        </div>
      </div>

      {watcher && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-3 space-y-2.5 font-mono text-[11px] tabular-nums">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#18122B] dark:text-amber-100">
              {watcher.symbol} · {watcher.mode.toUpperCase()}
            </span>
            <span className={watcher.active ? 'text-emerald-500 font-bold' : 'text-slate-400'}>
              {watcher.active ? 'RUNNING 24/7' : 'STOPPED'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-amber-900/8 dark:border-white/8">
              <div className="text-slate-500">Cloud Scans</div>
              <div className="font-bold text-[#18122B] dark:text-white">{watcher.scansCompleted}</div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-amber-900/8 dark:border-white/8">
              <div className="text-slate-500">Last Signal / Regime</div>
              <div className="font-bold text-amber-600 dark:text-amber-300 truncate">
                {watcher.lastAction || 'WAIT'} · {watcher.lastRegime?.replace(/_/g, ' ') || '--'}
              </div>
            </div>
            {watcher.mode === 'paper' && (
              <div className="col-span-2 rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-amber-900/8 dark:border-white/8 flex items-center justify-between">
                <span className="text-slate-500">24/7 Cloud Paper Equity</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">
                  ${watcher.paperEquityUsd.toLocaleString()}
                </span>
              </div>
            )}
          </div>

          {watcher.paperOpenPosition && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 p-2 text-[10px] space-y-0.5">
              <div className="font-bold text-emerald-700 dark:text-emerald-300">
                Active 24/7 Paper {watcher.paperOpenPosition.side.toUpperCase()}
                {watcher.paperOpenPosition.tp1Hit ? ' · TP1 Locked + BE' : ''}
              </div>
              <div className="text-slate-600 dark:text-slate-300">
                Entry {watcher.paperOpenPosition.entryPrice} · TP1 {watcher.paperOpenPosition.tp1Price} · TP2{' '}
                {watcher.paperOpenPosition.tp2Price} · SL {watcher.paperOpenPosition.stopLossPrice}
              </div>
            </div>
          )}

          {watcher.recentEvents.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-amber-900/8 dark:border-white/8 max-h-36 overflow-y-auto">
              <div className="text-[10px] text-slate-500 font-bold flex items-center gap-1">
                <Activity className="w-3 h-3" />
                <span>24/7 Cloud Event Feed</span>
              </div>
              {watcher.recentEvents.slice(0, 8).map((ev, i) => (
                <div key={`${ev.time}-${i}`} className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
                  <span className="text-slate-400">
                    [{new Date(ev.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}]
                  </span>{' '}
                  {ev.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!watcher && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-3 flex items-center gap-2 text-[11px] text-slate-500">
          <ShieldCheck className="w-4 h-4 text-amber-500 shrink-0" />
          <span>Cloud Watchdog is standing by. Click Arm 24/7 Cloud Watchdog to monitor {pairSymbol} nonstop.</span>
        </div>
      )}

      {/* MULTI-PAIR 24/7 CLOUD BOT FLEET (UP TO 10 CONCURRENT BOTS) */}
      {sessionToken && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-[#18122B] dark:text-amber-100">
              <Layers className="w-3.5 h-3.5 text-amber-500" />
              <span>Multi-Pair Cloud Bot Fleet ({fleet.length}/10)</span>
            </div>
            <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
              {fleet.filter((f) => f.active).length} Active
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="text"
              value={newFleetPair}
              onChange={(e) => setNewFleetPair(e.target.value.toUpperCase())}
              placeholder="BTC/USDT"
              className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white"
            />
            <select
              value={newFleetStrategy}
              onChange={(e) => setNewFleetStrategy(e.target.value as 'trend' | 'grid' | 'dca')}
              className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white"
            >
              <option value="trend">Trend AI</option>
              <option value="grid">Grid Bot</option>
              <option value="dca">Smart DCA</option>
            </select>
            <input
              type="number"
              min={10}
              max={100000}
              value={newFleetAlloc}
              onChange={(e) => setNewFleetAlloc(Math.max(10, Number(e.target.value) || 250))}
              className="h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white tabular-nums"
              title="Allocated Capital (USD)"
            />
          </div>

          {connectors.length > 0 && (
            <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  24/7 Cloud Live Execution (CEX / OANDA)
                </span>
                <label className="inline-flex items-center gap-1 cursor-pointer text-emerald-600 dark:text-emerald-400 font-bold">
                  <input
                    type="checkbox"
                    checked={liveRouteEnabled}
                    onChange={(e) => setLiveRouteEnabled(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Route Real Orders</span>
                </label>
              </div>
              <select
                value={selectedConnectorId}
                onChange={(e) => setSelectedConnectorId(e.target.value)}
                className="w-full h-7 px-2 rounded border border-amber-900/12 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#141122] font-mono text-[10px] text-[#18122B] dark:text-white"
              >
                <option value="">Paper / Monitor Only (No CEX Order)</option>
                {connectors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} ({c.venue.toUpperCase()} · {c.testnet ? 'TESTNET' : 'LIVE'})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            disabled={fleetBusy || fleet.length >= 10}
            onClick={() => void addFleetBot()}
            className="w-full h-8 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-[#18122B] dark:text-amber-200 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            {fleetBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>
              Deploy 24/7 Fleet Worker ({newFleetPair || pairSymbol}
              {liveRouteEnabled && selectedConnectorId ? ' · LIVE CEX' : ''})
            </span>
          </button>

          {fleetError && (
            <div className="text-[10px] text-rose-500 font-mono">{fleetError}</div>
          )}

          {fleet.length === 0 && fleetBackup.length > 0 && (
            <div className="rounded-lg bg-sky-500/10 border border-sky-500/30 p-2.5 flex items-center justify-between gap-2 text-[10px]">
              <div className="min-w-0">
                <div className="font-bold text-sky-700 dark:text-sky-300">
                  Cloud Backup Ready ({fleetBackup.length} worker{fleetBackup.length > 1 ? 's' : ''})
                </div>
                <div className="text-slate-600 dark:text-slate-300 truncate font-mono">
                  {fleetBackup.map((b) => b.symbol).join(' · ')}
                </div>
              </div>
              <button
                type="button"
                disabled={fleetRestoring}
                onClick={() => void restoreFleetFromBackup()}
                className="px-2.5 h-7 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {fleetRestoring ? 'Restoring...' : 'Restore Fleet'}
              </button>
            </div>
          )}

          {fleet.length > 0 && (
            <div className="space-y-1.5 max-h-48 overflow-y-auto pt-1">
              {fleet.map((bot) => (
                <div
                  key={bot.id}
                  className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 px-2.5 py-2 flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#18122B] dark:text-white truncate">
                      {bot.symbol} · {bot.strategyType.toUpperCase()} (
                      {bot.liveExecute && bot.connectorVenue
                        ? `24/7 ${bot.connectorVenue.toUpperCase()}`
                        : bot.mode.toUpperCase()}
                      )
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate">
                      ${bot.allocatedUsd} · Scans {bot.scansCompleted} · {bot.lastSignal}
                    </div>
                    {bot.lastExecNote && (
                      <div className="text-[9px] text-emerald-600 dark:text-emerald-400 truncate">
                        {bot.lastExecNote}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void toggleFleetBot(bot.id, bot.active)}
                      className={`h-6 px-2 rounded-md border font-bold inline-flex items-center gap-1 ${
                        bot.active
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
                          : 'bg-slate-200/60 dark:bg-white/5 border-slate-300 dark:border-white/10 text-slate-500'
                      }`}
                    >
                      {bot.active ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                      <span>{bot.active ? 'ON' : 'OFF'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeFleetBot(bot.id)}
                      className="h-6 w-6 rounded-md border border-rose-500/25 text-rose-500 inline-flex items-center justify-center"
                      title="Remove Fleet Bot"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TWO-WAY TELEGRAM INTERACTIVE COMMAND DESK */}
      {sessionToken && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-[#18122B] dark:text-amber-100">
              <Terminal className="w-3.5 h-3.5 text-amber-500" />
              <span>Two-Way Telegram Remote Command Desk</span>
            </div>
            <button
              type="button"
              onClick={() => setTgConfigOpen((v) => !v)}
              className="px-2 py-0.5 rounded border border-amber-500/30 text-[10px] font-bold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Link2 className="w-2.5 h-2.5" />
              <span>{tgMaskedToken ? 'Bot Linked ✓' : 'Link Phone Bot'}</span>
            </button>
          </div>

          {tgConfigOpen && (
            <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2 space-y-1.5 text-[10px]">
              <div className="text-slate-500 dark:text-slate-400">
                Set your Telegram BotFather webhook to this URL to control Ahraxhy directly from Telegram chat:
              </div>
              {tgWebhookUrl && (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    readOnly
                    value={tgWebhookUrl}
                    className="flex-1 h-7 px-2 rounded bg-slate-100 dark:bg-white/5 font-mono text-[9px] text-slate-700 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(tgWebhookUrl);
                      setCopiedTgUrl(true);
                      setTimeout(() => setCopiedTgUrl(false), 1800);
                    }}
                    className="h-7 px-2 rounded border border-amber-900/15 dark:border-white/15 font-bold inline-flex items-center gap-1"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    <span>{copiedTgUrl ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="password"
                  value={tgBotTokenInput}
                  onChange={(e) => setTgBotTokenInput(e.target.value)}
                  placeholder={tgMaskedToken ? `Saved (${tgMaskedToken})` : 'BotFather Token (123456:ABC...)'}
                  className="h-7 px-2 rounded bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white"
                />
                <input
                  type="text"
                  value={tgChatIdInput}
                  onChange={(e) => setTgChatIdInput(e.target.value)}
                  placeholder="Your Numeric Chat ID"
                  className="h-7 px-2 rounded bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white"
                />
              </div>
              <button
                type="button"
                disabled={tgBusy}
                onClick={() => void saveTelegramTwoWay()}
                className="w-full h-7 rounded bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 font-bold text-[10px]"
              >
                Encrypt &amp; Save 2-Way Telegram Bot
              </button>
              {tgConfigMsg && (
                <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  {tgConfigMsg}
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-1">
            {['/status', '/pnl', '/positions', '/screener', '/pause', '/resume', '/closeall', '/kill'].map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={tgBusy}
                onClick={() => void runTelegramCmd(cmd)}
                className={`px-2 py-1 rounded-md font-mono text-[10px] font-bold border whitespace-nowrap ${
                  cmd === '/kill' || cmd === '/closeall'
                    ? 'bg-rose-500/12 border-rose-500/30 text-rose-600 dark:text-rose-300'
                    : 'bg-white dark:bg-[#0B0915] border-amber-900/12 dark:border-white/10 text-slate-700 dark:text-amber-200 hover:border-amber-500/40'
                }`}
              >
                {cmd}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={tgCmdInput}
              onChange={(e) => setTgCmdInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runTelegramCmd(tgCmdInput);
              }}
              placeholder="Type /status, /pnl, /screener, /closeall, /kill..."
              className="flex-1 h-8 px-2.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[10px] text-[#18122B] dark:text-white"
            />
            <button
              type="button"
              disabled={tgBusy || !tgCmdInput.trim()}
              onClick={() => void runTelegramCmd(tgCmdInput)}
              className="h-8 px-2.5 rounded-lg royal-gold-cta text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-40"
            >
              <Send className="w-3 h-3" />
              <span>Run</span>
            </button>
          </div>
          {tgLog.length > 0 && (
            <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2 space-y-1.5 max-h-36 overflow-y-auto font-mono text-[10px]">
              {tgLog.map((item, idx) => (
                <div key={`${item.at}-${idx}`} className="space-y-0.5 border-b last:border-b-0 border-amber-900/8 dark:border-white/8 pb-1 last:pb-0">
                  <div className="text-amber-600 dark:text-amber-300 font-bold">{item.cmd}</div>
                  <div className="text-slate-600 dark:text-slate-300 leading-snug whitespace-pre-line">{item.reply}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
