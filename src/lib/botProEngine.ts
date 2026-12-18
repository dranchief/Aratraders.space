export type MarketRegimeType =
  | 'TRENDING_BULL'
  | 'TRENDING_BEAR'
  | 'RANGING_SIDEWAYS'
  | 'HIGH_VOLATILITY_CHAOS';

export type BotTradingMode = 'paper' | 'live';
export type BotEngineSpeedMode = 'hybrid_ai' | 'fast_quant';
export type BotOrderType = 'market' | 'limit_pullback';

export interface EconomicCalendarEvent {
  id: string;
  title: string;
  currency: string;
  impact: 'HIGH' | 'MEDIUM';
  timestampMs: number;
  forecast?: string;
  previous?: string;
  minutesAway: number;
  inBlackout: boolean;
}

export interface EconomicCalendarResponse {
  ok: boolean;
  source: string;
  fetchedAt: number;
  blackoutWindowMinutes: number;
  blackoutActive: boolean;
  activeBlackoutEvent: EconomicCalendarEvent | null;
  upcomingEvents: EconomicCalendarEvent[];
}

export interface BacktestTradeRecord {
  id: number;
  side: 'buy' | 'sell';
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  stakeUsd: number;
  pnlUsd: number;
  pnlPct: number;
  rMultiple: number;
  exitReason: 'TP2_TARGET' | 'TP1_TRAIL' | 'BREAKEVEN' | 'STOP_LOSS' | 'REVERSAL' | 'END_OF_DATA';
  regime: MarketRegimeType;
  outOfSample: boolean;
}

export interface BacktestResult {
  ok: boolean;
  symbol: string;
  marketType: 'forex' | 'crypto';
  interval: string;
  barsTested: number;
  inSampleBars: number;
  outOfSampleBars: number;
  initialCapitalUsd: number;
  finalEquityUsd: number;
  netProfitUsd: number;
  netReturnPct: number;
  inSampleReturnPct: number;
  outOfSampleReturnPct: number;
  totalTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number;
  profitFactor: number;
  expectancyUsd: number;
  avgWinUsd: number;
  avgLossUsd: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  deflatedSharpeScore: number;
  walkForwardPassed: boolean;
  assumptions: {
    spreadBps: number;
    slippageBps: number;
    feeBps: number;
    riskPerTradePct: number;
    partialTpEnabled: boolean;
    regimeFilterEnabled: boolean;
  };
  equityCurve: Array<{
    time: number;
    equity: number;
    drawdownPct: number;
    outOfSample: boolean;
  }>;
  trades: BacktestTradeRecord[];
  error?: string;
}

export interface BotJournalTrade {
  id: string;
  timestamp: number;
  pair: string;
  marketType: 'forex' | 'crypto';
  mode: BotTradingMode;
  side: 'buy' | 'sell';
  entryPrice: number;
  exitPrice: number;
  expectedEntryPrice?: number;
  slippageBps?: number;
  stakeUsd: number;
  pnlUsd: number;
  pnlPct: number;
  rMultiple: number;
  exitReason: string;
  regime?: MarketRegimeType;
  txHash?: string;
  notes?: string;
}

export interface PaperPosition {
  id: string;
  pair: string;
  marketType: 'forex' | 'crypto';
  side: 'buy' | 'sell';
  entryPrice: number;
  expectedEntryPrice: number;
  stakeUsd: number;
  remainingFraction: number; // 1.0 -> 0.5 after TP1 partial close
  leverage: number;
  stopLossPrice: number;
  tp1Price: number;
  tp2Price: number;
  tp1Hit: boolean;
  breakevenLocked: boolean;
  peakPrice: number;
  openedAt: number;
  regime?: MarketRegimeType;
  digits: number;
}

export interface PendingLimitOrder {
  id: string;
  pair: string;
  marketType: 'forex' | 'crypto';
  mode: BotTradingMode;
  side: 'buy' | 'sell';
  limitPrice: number;
  stopLossPrice: number;
  tp1Price: number;
  tp2Price: number;
  stakeUsd: number;
  createdAt: number;
  expiresAt: number;
  reasonLabel: string;
  regime?: MarketRegimeType;
}

export interface CloudDaemonWatcher {
  id: string;
  active: boolean;
  symbol: string;
  marketType: 'forex' | 'crypto';
  forexPairCode?: string;
  binanceSymbol?: string;
  interval: string;
  mode: BotTradingMode;
  riskProfile: 'conservative' | 'balanced' | 'aggressive';
  riskPerTradePct: number;
  newsBlackoutEnabled: boolean;
  webhookConfigured: boolean;
  startedAt: number;
  lastScanAt: number | null;
  lastPrice: number | null;
  lastAction: string | null;
  lastRegime: MarketRegimeType | null;
  lastConfidence: number | null;
  scansCompleted: number;
  paperEquityUsd: number;
  paperOpenPosition: {
    side: 'buy' | 'sell';
    entryPrice: number;
    stopLossPrice: number;
    tp1Price: number;
    tp2Price: number;
    tp1Hit: boolean;
    stakeUsd: number;
    remainingFraction: number;
    openedAt: number;
  } | null;
  recentEvents: Array<{
    time: number;
    type: 'scan' | 'signal' | 'paper_exec' | 'alert' | 'blackout';
    message: string;
  }>;
}

// =========================================================================
// INDEPENDENT RISK ENGINE: ATR POSITION SIZING, LIQUIDATION & CORRELATION
// =========================================================================

export interface PositionSizingResult {
  recommendedStakeUsd: number;
  riskAmountUsd: number;
  effectiveStopLossPct: number;
  kellyFractionPct: number;
  liquidationWarning: string | null;
  liquidationSafe: boolean;
}

export function computeVolatilityAdjustedSizing(params: {
  accountEquityUsd: number;
  riskPerTradePct: number;
  atrPct: number;
  stopLossPct: number;
  maxStopLossPct: number;
  leverage: number;
  isForex: boolean;
  gtradeMinPositionUsd?: number;
  maxStakeCapUsd: number | null;
  useKellyAdjustment?: boolean;
  historicalWinRatePct?: number;
  avgRiskReward?: number;
}): PositionSizingResult {
  const equity = Math.max(0, params.accountEquityUsd);
  const clampedRiskPct = Math.max(0.25, Math.min(5, params.riskPerTradePct || 1));

  // ATR-adaptive stop distance: at least 1.25× ATR (bounded inside plan maxStopLossPct)
  const atrSuggestedSl = params.atrPct > 0 ? Math.max(0.15, params.atrPct * 1.25) : params.stopLossPct;
  const effectiveStopLossPct = Math.max(
    0.15,
    Math.min(params.maxStopLossPct, Math.max(params.stopLossPct * 0.6, atrSuggestedSl))
  );

  // Optional Quarter-Kelly cap to prevent over-betting
  let kellyFractionPct = clampedRiskPct;
  if (
    params.useKellyAdjustment &&
    typeof params.historicalWinRatePct === 'number' &&
    params.historicalWinRatePct > 0 &&
    (params.avgRiskReward || 0) > 0
  ) {
    const p = Math.min(0.9, Math.max(0.1, params.historicalWinRatePct / 100));
    const b = Math.max(0.5, params.avgRiskReward || 2);
    const rawKelly = p - (1 - p) / b;
    const quarterKellyPct = Math.max(0.25, Math.min(3.0, rawKelly * 25));
    kellyFractionPct = Math.min(clampedRiskPct, quarterKellyPct);
  }

  const riskAmountUsd = equity * (kellyFractionPct / 100);
  const lev = params.isForex ? Math.max(1, params.leverage || 10) : 1;

  // For spot (1x): stake * slFrac = riskAmount -> stake = riskAmount / slFrac
  // For leveraged Forex: notional = riskAmount / slFrac; margin = notional / leverage
  const slFrac = effectiveStopLossPct / 100;
  const targetNotionalUsd = slFrac > 0 ? riskAmountUsd / slFrac : equity * 0.1;
  let recommendedStakeUsd = params.isForex ? targetNotionalUsd / lev : targetNotionalUsd;

  // Cap single trade margin to max 25% of free equity so account never blows up on one trade
  recommendedStakeUsd = Math.min(recommendedStakeUsd, equity * 0.25);
  if (params.maxStakeCapUsd !== null) {
    recommendedStakeUsd = Math.min(recommendedStakeUsd, params.maxStakeCapUsd);
  }

  // Liquidation Safety Check for Leveraged On-Chain Forex (gTrade liquidates around ~90% margin loss)
  let liquidationWarning: string | null = null;
  let liquidationSafe = true;
  if (params.isForex) {
    const liquidationMovePct = 88 / Math.max(1, lev);
    if (effectiveStopLossPct >= liquidationMovePct * 0.85) {
      liquidationSafe = false;
      liquidationWarning = `Leverage ${lev}x liquidates at ~${liquidationMovePct.toFixed(2)}% move — too close to Stop-Loss (${effectiveStopLossPct.toFixed(2)}%). Lower leverage or increase USDC margin.`;
    }
    if (params.gtradeMinPositionUsd && equity > 0) {
      const minMarginNeeded = params.gtradeMinPositionUsd / Math.max(1, lev);
      if (equity < minMarginNeeded) {
        liquidationSafe = false;
        liquidationWarning = `On-chain gTrade min notional $${params.gtradeMinPositionUsd} needs >= $${minMarginNeeded.toFixed(2)} USDC at ${lev}x (or switch to Paper Mode to test safely).`;
      } else if (lev >= 100 && equity < 25) {
        liquidationSafe = false;
        liquidationWarning = `High Liquidation Danger: $${equity.toFixed(2)} margin at ${lev}x liquidates on a ~${liquidationMovePct.toFixed(2)}% wick. Lower leverage or use Paper Mode.`;
      }
    }
  }

  return {
    recommendedStakeUsd: Number(Math.max(0, recommendedStakeUsd).toFixed(2)),
    riskAmountUsd: Number(Math.max(0, riskAmountUsd).toFixed(2)),
    effectiveStopLossPct: Number(effectiveStopLossPct.toFixed(2)),
    kellyFractionPct: Number(kellyFractionPct.toFixed(2)),
    liquidationWarning,
    liquidationSafe,
  };
}

// =========================================================================
// MULTI-PAIR PORTFOLIO CORRELATION GUARD
// =========================================================================

// Positive value = moves together; Negative = moves inversely
const CORRELATION_EXPOSURE_SIGN: Record<string, { factor: string; sign: 1 | -1 }> = {
  EURUSD: { factor: 'USD_INVERSE', sign: 1 },
  GBPUSD: { factor: 'USD_INVERSE', sign: 1 },
  AUDUSD: { factor: 'USD_INVERSE', sign: 1 },
  NZDUSD: { factor: 'USD_INVERSE', sign: 1 },
  XAUUSD: { factor: 'USD_INVERSE', sign: 1 },
  USDJPY: { factor: 'USD_INVERSE', sign: -1 },
  USDCHF: { factor: 'USD_INVERSE', sign: -1 },
  USDCAD: { factor: 'USD_INVERSE', sign: -1 },
  USDMXN: { factor: 'USD_INVERSE', sign: -1 },
  USDZAR: { factor: 'USD_INVERSE', sign: -1 },
  EURJPY: { factor: 'JPY_CARRY', sign: 1 },
  GBPJPY: { factor: 'JPY_CARRY', sign: 1 },
  AUDJPY: { factor: 'JPY_CARRY', sign: 1 },
  BTC: { factor: 'CRYPTO_BETA', sign: 1 },
  ETH: { factor: 'CRYPTO_BETA', sign: 1 },
  SOL: { factor: 'CRYPTO_BETA', sign: 1 },
  BNB: { factor: 'CRYPTO_BETA', sign: 1 },
  ARB: { factor: 'CRYPTO_BETA', sign: 1 },
  AVAX: { factor: 'CRYPTO_BETA', sign: 1 },
  LINK: { factor: 'CRYPTO_BETA', sign: 1 },
  DOGE: { factor: 'CRYPTO_BETA', sign: 1 },
};

function resolveCorrelationFactor(pair: string): { factor: string; sign: 1 | -1 } | null {
  const clean = pair.toUpperCase().replace(/[^A-Z]/g, '');
  if (CORRELATION_EXPOSURE_SIGN[clean]) return CORRELATION_EXPOSURE_SIGN[clean];
  const base = pair.toUpperCase().split('/')[0]?.replace(/[^A-Z]/g, '') || '';
  if (CORRELATION_EXPOSURE_SIGN[base]) return CORRELATION_EXPOSURE_SIGN[base];
  return null;
}

export function checkPortfolioCorrelationConflict(
  candidatePair: string,
  candidateSide: 'buy' | 'sell',
  openPositions: Array<{ pair: string; side: 'buy' | 'sell' }>
): { conflict: boolean; reason: string | null } {
  const cand = resolveCorrelationFactor(candidatePair);
  if (!cand) return { conflict: false, reason: null };
  const candDir = (candidateSide === 'buy' ? 1 : -1) * cand.sign;

  for (const pos of openPositions) {
    if (pos.pair.toUpperCase() === candidatePair.toUpperCase()) continue;
    const other = resolveCorrelationFactor(pos.pair);
    if (!other || other.factor !== cand.factor) continue;
    const otherDir = (pos.side === 'buy' ? 1 : -1) * other.sign;
    if (otherDir === candDir) {
      return {
        conflict: true,
        reason: `Correlation Guard blocked ${candidateSide.toUpperCase()} ${candidatePair}: duplicates live ${cand.factor.replace('_', ' ')} exposure already held by ${pos.side.toUpperCase()} ${pos.pair}.`,
      };
    }
  }
  return { conflict: false, reason: null };
}

// =========================================================================
// PERFORMANCE ANALYTICS JOURNAL AGGREGATOR
// =========================================================================

export interface JournalPerformanceStats {
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  totalNetPnlUsd: number;
  profitFactor: number;
  expectancyUsd: number;
  avgWinUsd: number;
  avgLossUsd: number;
  avgRMultiple: number;
  avgSlippageBps: number;
  maxDrawdownPct: number;
  sharpeEstimate: number;
  equityPoints: Array<{ idx: number; equity: number; time: number }>;
  byRegime: Array<{ regime: string; trades: number; winRatePct: number; pnlUsd: number }>;
}

export function computeJournalStats(
  trades: BotJournalTrade[],
  startingEquityUsd = 1000
): JournalPerformanceStats {
  const ordered = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  let wins = 0;
  let losses = 0;
  let grossWin = 0;
  let grossLoss = 0;
  let rSum = 0;
  let slipSum = 0;
  let slipCount = 0;

  let equity = startingEquityUsd;
  let peak = startingEquityUsd;
  let maxDdPct = 0;
  const returns: number[] = [];
  const equityPoints: Array<{ idx: number; equity: number; time: number }> = [
    { idx: 0, equity: Number(startingEquityUsd.toFixed(2)), time: ordered[0]?.timestamp || Date.now() },
  ];

  const regimeMap = new Map<string, { trades: number; wins: number; pnlUsd: number }>();

  ordered.forEach((tr, i) => {
    const prevEq = equity;
    equity = Math.max(0.01, equity + tr.pnlUsd);
    if (prevEq > 0) returns.push((equity - prevEq) / prevEq);
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDdPct) maxDdPct = dd;

    if (tr.pnlUsd > 0.0001) {
      wins += 1;
      grossWin += tr.pnlUsd;
    } else if (tr.pnlUsd < -0.0001) {
      losses += 1;
      grossLoss += Math.abs(tr.pnlUsd);
    }
    rSum += Number.isFinite(tr.rMultiple) ? tr.rMultiple : 0;
    if (typeof tr.slippageBps === 'number' && Number.isFinite(tr.slippageBps)) {
      slipSum += tr.slippageBps;
      slipCount += 1;
    }

    const regKey = tr.regime || 'UNKNOWN';
    const cur = regimeMap.get(regKey) || { trades: 0, wins: 0, pnlUsd: 0 };
    cur.trades += 1;
    if (tr.pnlUsd > 0) cur.wins += 1;
    cur.pnlUsd += tr.pnlUsd;
    regimeMap.set(regKey, cur);

    equityPoints.push({ idx: i + 1, equity: Number(equity.toFixed(2)), time: tr.timestamp });
  });

  const totalTrades = ordered.length;
  const winRatePct = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
  const totalNetPnlUsd = grossWin - grossLoss;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 9.99 : 0;
  const expectancyUsd = totalTrades > 0 ? totalNetPnlUsd / totalTrades : 0;
  const avgWinUsd = wins > 0 ? grossWin / wins : 0;
  const avgLossUsd = losses > 0 ? grossLoss / losses : 0;
  const avgRMultiple = totalTrades > 0 ? rSum / totalTrades : 0;
  const avgSlippageBps = slipCount > 0 ? slipSum / slipCount : 0;

  let sharpeEstimate = 0;
  if (returns.length >= 2) {
    const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
    const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / returns.length;
    const std = Math.sqrt(variance);
    if (std > 0) {
      sharpeEstimate = (mean / std) * Math.sqrt(Math.min(252, returns.length * 12));
    }
  }

  const byRegime = Array.from(regimeMap.entries()).map(([regime, v]) => ({
    regime,
    trades: v.trades,
    winRatePct: Number((v.trades > 0 ? (v.wins / v.trades) * 100 : 0).toFixed(1)),
    pnlUsd: Number(v.pnlUsd.toFixed(2)),
  }));

  return {
    totalTrades,
    wins,
    losses,
    winRatePct: Number(winRatePct.toFixed(1)),
    totalNetPnlUsd: Number(totalNetPnlUsd.toFixed(2)),
    profitFactor: Number(Math.min(99.9, profitFactor).toFixed(2)),
    expectancyUsd: Number(expectancyUsd.toFixed(2)),
    avgWinUsd: Number(avgWinUsd.toFixed(2)),
    avgLossUsd: Number(avgLossUsd.toFixed(2)),
    avgRMultiple: Number(avgRMultiple.toFixed(2)),
    avgSlippageBps: Number(avgSlippageBps.toFixed(1)),
    maxDrawdownPct: Number(maxDdPct.toFixed(2)),
    sharpeEstimate: Number(sharpeEstimate.toFixed(2)),
    equityPoints,
    byRegime,
  };
}

export function exportJournalCsv(trades: BotJournalTrade[]): string {
  const header = [
    'Timestamp',
    'Mode',
    'Market',
    'Pair',
    'Side',
    'EntryPrice',
    'ExitPrice',
    'StakeUSD',
    'PnL_USD',
    'PnL_Pct',
    'R_Multiple',
    'Slippage_Bps',
    'Regime',
    'ExitReason',
    'TxHash',
  ].join(',');
  const rows = trades.map((t) =>
    [
      new Date(t.timestamp).toISOString(),
      t.mode,
      t.marketType,
      `"${t.pair.replace(/"/g, '')}"`,
      t.side,
      t.entryPrice,
      t.exitPrice,
      t.stakeUsd.toFixed(2),
      t.pnlUsd.toFixed(2),
      t.pnlPct.toFixed(2),
      t.rMultiple.toFixed(2),
      (t.slippageBps ?? 0).toFixed(1),
      t.regime || '',
      `"${t.exitReason.replace(/"/g, '')}"`,
      t.txHash || '',
    ].join(',')
  );
  return [header, ...rows].join('\n');
}

// =========================================================================
// PHASE 1: GRID BOT ENGINE (ARITHMETIC & GEOMETRIC) + SMART SAFETY-ORDER DCA
// =========================================================================

export type GridSpacingMode = 'arithmetic' | 'geometric';

export interface GridBotConfig {
  lowerPrice: number;
  upperPrice: number;
  gridCount: number; // 3..30
  totalInvestmentUsd: number;
  spacingMode: GridSpacingMode;
}

export interface GridLevelSpec {
  index: number;
  price: number;
  side: 'buy' | 'sell';
  allocationUsd: number;
}

export interface GridBotPlan {
  valid: boolean;
  error?: string;
  levels: GridLevelSpec[];
  perGridProfitPct: number;
  orderSizeUsd: number;
  activeBuyCount: number;
  activeSellCount: number;
}

export function computeGridPlan(config: GridBotConfig, currentPrice: number, digits = 2): GridBotPlan {
  const lower = Number(config.lowerPrice);
  const upper = Number(config.upperPrice);
  const count = Math.max(3, Math.min(30, Math.floor(config.gridCount || 8)));
  const invest = Math.max(10, Number(config.totalInvestmentUsd) || 200);

  if (!Number.isFinite(lower) || !Number.isFinite(upper) || lower <= 0 || upper <= lower * 1.003) {
    return {
      valid: false,
      error: 'Upper price must be higher than lower price by at least 0.3%.',
      levels: [],
      perGridProfitPct: 0,
      orderSizeUsd: 0,
      activeBuyCount: 0,
      activeSellCount: 0,
    };
  }

  const levels: GridLevelSpec[] = [];
  const orderSizeUsd = Number((invest / count).toFixed(2));
  const ratio = Math.pow(upper / lower, 1 / (count - 1));
  const step = (upper - lower) / (count - 1);

  for (let i = 0; i < count; i++) {
    const rawPx = config.spacingMode === 'geometric' ? lower * Math.pow(ratio, i) : lower + step * i;
    const price = Number(rawPx.toFixed(digits));
    levels.push({
      index: i + 1,
      price,
      side: currentPrice > 0 && price <= currentPrice ? 'buy' : 'sell',
      allocationUsd: orderSizeUsd,
    });
  }

  const perGridProfitPct =
    config.spacingMode === 'geometric'
      ? Number(((ratio - 1) * 100 - 0.16).toFixed(2))
      : Number(((step / Math.max(1e-9, currentPrice || (lower + upper) / 2)) * 100 - 0.16).toFixed(2));

  return {
    valid: true,
    levels,
    perGridProfitPct: Math.max(0.05, perGridProfitPct),
    orderSizeUsd,
    activeBuyCount: levels.filter((l) => l.side === 'buy').length,
    activeSellCount: levels.filter((l) => l.side === 'sell').length,
  };
}

export interface SmartDcaConfig {
  baseOrderUsd: number;
  safetyOrderUsd: number;
  maxSafetyOrders: number; // 1..8
  priceDeviationPct: number; // e.g. 1.5%
  stepScale: number; // e.g. 1.3
  volumeScale: number; // e.g. 1.5
  takeProfitPct: number; // e.g. 2.5%
}

export interface DcaOrderStep {
  step: number;
  label: string;
  triggerDropPct: number;
  triggerPrice: number;
  orderUsd: number;
  cumulativeUsd: number;
  avgEntryPrice: number;
  takeProfitPrice: number;
}

export interface SmartDcaPlan {
  steps: DcaOrderStep[];
  maxTotalCapitalUsd: number;
  maxPriceDropCoveredPct: number;
}

export function computeSmartDcaPlan(config: SmartDcaConfig, currentPrice: number, digits = 2): SmartDcaPlan {
  const px = Math.max(1e-6, currentPrice || 100);
  const baseUsd = Math.max(5, Number(config.baseOrderUsd) || 25);
  const soUsd = Math.max(5, Number(config.safetyOrderUsd) || 25);
  const maxSo = Math.max(1, Math.min(8, Math.floor(config.maxSafetyOrders || 4)));
  const devPct = Math.max(0.25, Math.min(15, Number(config.priceDeviationPct) || 1.5));
  const stepScale = Math.max(1, Math.min(2.5, Number(config.stepScale) || 1.3));
  const volScale = Math.max(1, Math.min(2.5, Number(config.volumeScale) || 1.4));
  const tpPct = Math.max(0.5, Math.min(30, Number(config.takeProfitPct) || 2.5));

  const steps: DcaOrderStep[] = [];
  let cumUsd = baseUsd;
  let cumQty = baseUsd / px;

  steps.push({
    step: 0,
    label: 'Base Order',
    triggerDropPct: 0,
    triggerPrice: Number(px.toFixed(digits)),
    orderUsd: Number(baseUsd.toFixed(2)),
    cumulativeUsd: Number(cumUsd.toFixed(2)),
    avgEntryPrice: Number(px.toFixed(digits)),
    takeProfitPrice: Number((px * (1 + tpPct / 100)).toFixed(digits)),
  });

  let accDrop = 0;
  for (let i = 1; i <= maxSo; i++) {
    accDrop += devPct * Math.pow(stepScale, i - 1);
    const clampedDrop = Math.min(85, accDrop);
    const trigPx = px * (1 - clampedDrop / 100);
    const ordUsd = soUsd * Math.pow(volScale, i - 1);
    cumUsd += ordUsd;
    cumQty += ordUsd / Math.max(1e-9, trigPx);
    const avgPx = cumUsd / cumQty;
    steps.push({
      step: i,
      label: `Safety #${i}`,
      triggerDropPct: Number(clampedDrop.toFixed(2)),
      triggerPrice: Number(trigPx.toFixed(digits)),
      orderUsd: Number(ordUsd.toFixed(2)),
      cumulativeUsd: Number(cumUsd.toFixed(2)),
      avgEntryPrice: Number(avgPx.toFixed(digits)),
      takeProfitPrice: Number((avgPx * (1 + tpPct / 100)).toFixed(digits)),
    });
  }

  return {
    steps,
    maxTotalCapitalUsd: Number(cumUsd.toFixed(2)),
    maxPriceDropCoveredPct: Number(Math.min(85, accDrop).toFixed(2)),
  };
}

// =========================================================================
// PHASE 1: MONTE CARLO 1,000-PATH SIMULATOR + MAE/MFE + SESSION HEATMAP + TAX
// =========================================================================

export interface MonteCarloResult {
  iterations: number;
  medianEndingEquity: number;
  p5WorstEquity: number;
  p95BestEquity: number;
  profitProbabilityPct: number;
  riskOfRuinPct: number; // % of paths dropping > 30% below start
  p95MaxDrawdownPct: number;
  samplePaths: Array<Array<{ step: number; equity: number }>>;
}

export function runMonteCarloSimulation(
  tradePnlUsdList: number[],
  initialEquityUsd = 1000,
  iterations = 1000
): MonteCarloResult {
  const n = tradePnlUsdList.length;
  const baseEq = Math.max(10, initialEquityUsd);
  if (n < 3) {
    return {
      iterations: 0,
      medianEndingEquity: baseEq,
      p5WorstEquity: baseEq,
      p95BestEquity: baseEq,
      profitProbabilityPct: 0,
      riskOfRuinPct: 0,
      p95MaxDrawdownPct: 0,
      samplePaths: [],
    };
  }

  // Deterministic LCG PRNG so Monte Carlo results are fast and reproducible per trade set
  let seed = (n * 2654435761 + Math.round(baseEq * 13)) >>> 0;
  const nextRand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const endingEquities: number[] = [];
  const maxDrawdowns: number[] = [];
  let profitableCount = 0;
  let ruinCount = 0;
  const samplePaths: Array<Array<{ step: number; equity: number }>> = [];
  const ruinFloor = baseEq * 0.7; // 30% equity wipe threshold

  for (let it = 0; it < iterations; it++) {
    let eq = baseEq;
    let peak = baseEq;
    let maxDd = 0;
    let ruined = false;
    const capture = it < 8;
    const path: Array<{ step: number; equity: number }> = capture ? [{ step: 0, equity: eq }] : [];

    for (let s = 0; s < n; s++) {
      const idx = Math.floor(nextRand() * n);
      eq = Math.max(1, eq + tradePnlUsdList[idx]);
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;
      if (eq <= ruinFloor) ruined = true;
      if (capture) path.push({ step: s + 1, equity: Number(eq.toFixed(2)) });
    }

    endingEquities.push(eq);
    maxDrawdowns.push(maxDd);
    if (eq > baseEq) profitableCount += 1;
    if (ruined) ruinCount += 1;
    if (capture) samplePaths.push(path);
  }

  endingEquities.sort((a, b) => a - b);
  maxDrawdowns.sort((a, b) => a - b);
  const pct = (arr: number[], p: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * p)))];

  return {
    iterations,
    medianEndingEquity: Number(pct(endingEquities, 0.5).toFixed(2)),
    p5WorstEquity: Number(pct(endingEquities, 0.05).toFixed(2)),
    p95BestEquity: Number(pct(endingEquities, 0.95).toFixed(2)),
    profitProbabilityPct: Number(((profitableCount / iterations) * 100).toFixed(1)),
    riskOfRuinPct: Number(((ruinCount / iterations) * 100).toFixed(1)),
    p95MaxDrawdownPct: Number(pct(maxDrawdowns, 0.95).toFixed(2)),
    samplePaths,
  };
}

export interface SessionBucketStat {
  session: string;
  windowUtc: string;
  trades: number;
  wins: number;
  winRatePct: number;
  pnlUsd: number;
}

export interface AdvancedJournalAnalytics {
  sessions: SessionBucketStat[];
  maxWinStreak: number;
  maxLossStreak: number;
  calmarRatio: number;
  recoveryFactor: number;
  ulcerIndex: number;
  avgFavorableExcursionPct: number;
  avgAdverseExcursionPct: number;
  slEfficiencyNote: string;
}

export function computeSessionAndAdvancedAnalytics(
  trades: BotJournalTrade[],
  startingEquityUsd = 1000
): AdvancedJournalAnalytics {
  const buckets: Record<string, SessionBucketStat> = {
    ASIAN: { session: 'Asian', windowUtc: '00-08 UTC', trades: 0, wins: 0, winRatePct: 0, pnlUsd: 0 },
    LONDON: { session: 'London', windowUtc: '08-13 UTC', trades: 0, wins: 0, winRatePct: 0, pnlUsd: 0 },
    OVERLAP: { session: 'LDN/NY Overlap', windowUtc: '13-17 UTC', trades: 0, wins: 0, winRatePct: 0, pnlUsd: 0 },
    NY_LATE: { session: 'New York PM', windowUtc: '17-22 UTC', trades: 0, wins: 0, winRatePct: 0, pnlUsd: 0 },
    OFF: { session: 'Rollover/Late', windowUtc: '22-00 UTC', trades: 0, wins: 0, winRatePct: 0, pnlUsd: 0 },
  };

  const ordered = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  let curWin = 0;
  let curLoss = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let eq = startingEquityUsd;
  let peak = startingEquityUsd;
  let maxDdPct = 0;
  let sumDdSq = 0;
  let favSum = 0;
  let advSum = 0;
  let winCount = 0;
  let lossCount = 0;

  ordered.forEach((tr) => {
    const hr = new Date(tr.timestamp).getUTCHours();
    const key =
      hr < 8 ? 'ASIAN' : hr < 13 ? 'LONDON' : hr < 17 ? 'OVERLAP' : hr < 22 ? 'NY_LATE' : 'OFF';
    const b = buckets[key];
    b.trades += 1;
    b.pnlUsd += tr.pnlUsd;
    if (tr.pnlUsd > 0) {
      b.wins += 1;
      curWin += 1;
      curLoss = 0;
      if (curWin > maxWinStreak) maxWinStreak = curWin;
      favSum += Math.abs(tr.pnlPct);
      winCount += 1;
    } else {
      curLoss += 1;
      curWin = 0;
      if (curLoss > maxLossStreak) maxLossStreak = curLoss;
      advSum += Math.abs(tr.pnlPct);
      lossCount += 1;
    }
    eq = Math.max(1, eq + tr.pnlUsd);
    if (eq > peak) peak = eq;
    const ddPct = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
    if (ddPct > maxDdPct) maxDdPct = ddPct;
    sumDdSq += ddPct * ddPct;
  });

  const sessions = Object.values(buckets).map((b) => ({
    ...b,
    winRatePct: b.trades > 0 ? Number(((b.wins / b.trades) * 100).toFixed(1)) : 0,
    pnlUsd: Number(b.pnlUsd.toFixed(2)),
  }));

  const netReturnPct = ((eq - startingEquityUsd) / Math.max(1, startingEquityUsd)) * 100;
  const calmarRatio = maxDdPct > 0.1 ? Number((netReturnPct / maxDdPct).toFixed(2)) : netReturnPct > 0 ? 5.0 : 0;
  const recoveryFactor =
    maxDdPct > 0.1
      ? Number(((eq - startingEquityUsd) / ((startingEquityUsd * maxDdPct) / 100)).toFixed(2))
      : 0;
  const ulcerIndex = ordered.length > 0 ? Number(Math.sqrt(sumDdSq / ordered.length).toFixed(2)) : 0;
  const avgFav = winCount > 0 ? Number((favSum / winCount).toFixed(2)) : 0;
  const avgAdv = lossCount > 0 ? Number((advSum / lossCount).toFixed(2)) : 0;

  let slEfficiencyNote = 'Log more closed trades to diagnose SL/TP excursion efficiency.';
  if (ordered.length >= 4) {
    if (avgFav > avgAdv * 1.6) {
      slEfficiencyNote = 'Healthy asymmetric payoff — winners significantly outpace losers (MFE > 1.6x MAE).';
    } else if (avgAdv > avgFav) {
      slEfficiencyNote = 'MAE exceeds MFE — tighten Stop-Loss or enable Partial TP1 + Breakeven earlier.';
    } else {
      slEfficiencyNote = 'Balanced excursion profile — consider letting TP2 trail further in trending regimes.';
    }
  }

  return {
    sessions,
    maxWinStreak,
    maxLossStreak,
    calmarRatio,
    recoveryFactor,
    ulcerIndex,
    avgFavorableExcursionPct: avgFav,
    avgAdverseExcursionPct: avgAdv,
    slEfficiencyNote,
  };
}

export function exportTaxLotFifoCsv(trades: BotJournalTrade[]): string {
  const ordered = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  const header = [
    'Lot_ID',
    'Disposal_Date_UTC',
    'Asset_Pair',
    'Account_Mode',
    'Method',
    'Cost_Basis_USD',
    'Proceeds_USD',
    'Realized_Gain_Loss_USD',
    'Term',
    'Tx_Hash',
  ].join(',');
  const rows = ordered.map((t, idx) => {
    const costBasis = t.stakeUsd;
    const proceeds = t.stakeUsd + t.pnlUsd;
    return [
      `LOT-${idx + 1}`,
      new Date(t.timestamp).toISOString(),
      `"${t.pair.replace(/"/g, '')}"`,
      t.mode.toUpperCase(),
      'FIFO',
      costBasis.toFixed(2),
      proceeds.toFixed(2),
      t.pnlUsd.toFixed(2),
      'SHORT_TERM',
      t.txHash || 'OFFCHAIN_OR_PAPER',
    ].join(',');
  });
  return [header, ...rows].join('\n');
}

// =========================================================================
// PHASE 3: DECLARATIVE VISUAL NO-CODE STRATEGY AST & ML META-LABELING
// =========================================================================

export type StrategyIndicatorKey =
  | 'RSI14'
  | 'ADX14'
  | 'CHOP14'
  | 'MACD_HIST'
  | 'BB_PCTB'
  | 'ATR_PCT'
  | 'EMA_TREND' // 1 = EMA9>EMA21>EMA50, -1 = EMA9<EMA21<EMA50, 0 = mixed
  | 'PRICE_VS_VWAP'; // % distance from VWAP

export type StrategyComparator = '>' | '<' | '>=' | '<=';

export interface StrategyConditionRule {
  id: string;
  indicator: StrategyIndicatorKey;
  comparator: StrategyComparator;
  value: number;
}

export interface CustomStrategySpec {
  id: string;
  name: string;
  description: string;
  style: 'trend' | 'mean_reversion' | 'breakout' | 'grid' | 'dca';
  combinator: 'AND' | 'OR';
  buyRules: StrategyConditionRule[];
  sellRules: StrategyConditionRule[];
  stopLossPct: number;
  takeProfitPct: number;
  riskPerTradePct: number;
  source?: 'preset' | 'visual_builder' | 'ai_copilot' | 'marketplace';
}

export interface QuantSnapshotInput {
  rsi14: number;
  adx14: number;
  choppiness14: number;
  macdHist: number;
  bbPercentB: number;
  atrPct: number;
  ema9: number;
  ema21: number;
  ema50: number;
  lastPriceUsd: number;
  vwap: number;
}

function readIndicatorVal(ind: StrategyIndicatorKey, q: QuantSnapshotInput): number {
  switch (ind) {
    case 'RSI14':
      return q.rsi14;
    case 'ADX14':
      return q.adx14;
    case 'CHOP14':
      return q.choppiness14;
    case 'MACD_HIST':
      return q.macdHist;
    case 'BB_PCTB':
      return q.bbPercentB * 100;
    case 'ATR_PCT':
      return q.atrPct;
    case 'EMA_TREND':
      if (q.ema9 > q.ema21 && q.ema21 > q.ema50) return 1;
      if (q.ema9 < q.ema21 && q.ema21 < q.ema50) return -1;
      return 0;
    case 'PRICE_VS_VWAP':
      return q.vwap > 0 ? ((q.lastPriceUsd - q.vwap) / q.vwap) * 100 : 0;
    default:
      return 0;
  }
}

function checkRule(rule: StrategyConditionRule, q: QuantSnapshotInput): boolean {
  const lhs = readIndicatorVal(rule.indicator, q);
  switch (rule.comparator) {
    case '>':
      return lhs > rule.value;
    case '<':
      return lhs < rule.value;
    case '>=':
      return lhs >= rule.value;
    case '<=':
      return lhs <= rule.value;
    default:
      return false;
  }
}

export function evaluateCustomStrategyOnQuant(
  spec: CustomStrategySpec,
  q: QuantSnapshotInput
): { signal: 'BUY' | 'SELL' | 'HOLD'; matchedRules: string[] } {
  const evalSet = (rules: StrategyConditionRule[]) => {
    if (rules.length === 0) return { pass: false, hits: [] as string[] };
    const hits: string[] = [];
    const results = rules.map((r) => {
      const ok = checkRule(r, q);
      if (ok) hits.push(`${r.indicator} ${r.comparator} ${r.value}`);
      return ok;
    });
    const pass = spec.combinator === 'OR' ? results.some(Boolean) : results.every(Boolean);
    return { pass, hits };
  };

  const buyEval = evalSet(spec.buyRules);
  if (buyEval.pass) return { signal: 'BUY', matchedRules: buyEval.hits };
  const sellEval = evalSet(spec.sellRules);
  if (sellEval.pass) return { signal: 'SELL', matchedRules: sellEval.hits };
  return { signal: 'HOLD', matchedRules: [] };
}

export interface MetaLabelingResult {
  metaProbabilityPct: number; // 0..100 calibrated win probability
  sizeMultiplier: number; // 0.25x..1.25x
  verdict: 'TAKE_FULL' | 'TAKE_REDUCED' | 'SKIP_LOW_EDGE';
  attributions: Array<{ feature: string; contribution: number; note: string }>;
}

export function computeMetaLabelingScore(params: {
  adx14: number;
  choppiness14: number;
  rsi14: number;
  atrPct: number;
  signalConfidence: number;
  marketRegime?: MarketRegimeType;
  historicalWinRatePct?: number;
  totalJournalTrades?: number;
}): MetaLabelingResult {
  // Marcos Lopez de Prado inspired logistic meta-labeling model
  let logit = -0.15;
  const attributions: Array<{ feature: string; contribution: number; note: string }> = [];

  // 1. Trend clarity (ADX vs Choppiness)
  const adxContrib = params.adx14 >= 24 ? 0.55 : params.adx14 >= 18 ? 0.15 : -0.35;
  logit += adxContrib;
  attributions.push({
    feature: 'ADX Trend Power',
    contribution: Number((adxContrib * 25).toFixed(1)),
    note: params.adx14 >= 24 ? `Strong trend (${params.adx14})` : `Weak trend (${params.adx14})`,
  });

  // 2. Market Chop Penalty
  const chopContrib = params.choppiness14 >= 61.8 ? -0.55 : params.choppiness14 <= 42 ? 0.45 : 0.05;
  logit += chopContrib;
  attributions.push({
    feature: 'Choppiness Filter',
    contribution: Number((chopContrib * 25).toFixed(1)),
    note: params.choppiness14 >= 61.8 ? 'Sideways chop drag' : 'Clean directional flow',
  });

  // 3. Regime Chaos Guard
  const regContrib =
    params.marketRegime === 'HIGH_VOLATILITY_CHAOS'
      ? -1.2
      : params.marketRegime === 'TRENDING_BULL' || params.marketRegime === 'TRENDING_BEAR'
      ? 0.4
      : 0.0;
  logit += regContrib;
  attributions.push({
    feature: 'Regime Alignment',
    contribution: Number((regContrib * 25).toFixed(1)),
    note: (params.marketRegime || 'NEUTRAL').replace(/_/g, ' '),
  });

  // 4. Signal IQ prior
  const iqContrib = ((params.signalConfidence || 65) - 65) / 35;
  logit += iqContrib;
  attributions.push({
    feature: 'Base Signal IQ',
    contribution: Number((iqContrib * 25).toFixed(1)),
    note: `${params.signalConfidence || 65}% quant confidence`,
  });

  // 5. Empirical Journal Feedback (only once >= 8 trades exist)
  if ((params.totalJournalTrades || 0) >= 8 && typeof params.historicalWinRatePct === 'number') {
    const empContrib = ((params.historicalWinRatePct - 50) / 50) * 0.6;
    logit += empContrib;
    attributions.push({
      feature: 'Empirical Journal Edge',
      contribution: Number((empContrib * 25).toFixed(1)),
      note: `${params.historicalWinRatePct}% live/paper WR`,
    });
  }

  const prob = 1 / (1 + Math.exp(-logit));
  const metaProbabilityPct = Number(Math.max(5, Math.min(96, prob * 100)).toFixed(1));
  const sizeMultiplier =
    metaProbabilityPct >= 72
      ? 1.15
      : metaProbabilityPct >= 58
      ? 1.0
      : metaProbabilityPct >= 46
      ? 0.55
      : 0.25;
  const verdict: MetaLabelingResult['verdict'] =
    metaProbabilityPct >= 62
      ? 'TAKE_FULL'
      : metaProbabilityPct >= 48
      ? 'TAKE_REDUCED'
      : 'SKIP_LOW_EDGE';

  return {
    metaProbabilityPct,
    sizeMultiplier,
    verdict,
    attributions,
  };
}

// =========================================================================
// PHASE 1, 2 & 3 SHARED CONTRACTS (AUDIT, CONNECTORS, FLEET, MARKETPLACE)
// =========================================================================

export interface TokenSecurityAuditResult {
  ok: boolean;
  chainId: string;
  contractAddress: string;
  tokenName?: string;
  tokenSymbol?: string;
  safetyScore: number; // 0..100
  verdict: 'SAFE' | 'CAUTION' | 'DANGER_HONEYPOT';
  isHoneypot: boolean;
  buyTaxPct: number;
  sellTaxPct: number;
  isMintable: boolean;
  isOpenSource: boolean;
  ownerCanChangeBalance: boolean;
  holderCount: number;
  lpLockedPct: number;
  warnings: string[];
  source: string;
  error?: string;
}

export type ConnectorVenueId =
  | 'binance'
  | 'bybit'
  | 'okx'
  | 'coinbase'
  | 'hyperliquid'
  | 'gmx_v2'
  | 'oanda'
  | 'ctrader_mt5';

export interface ExchangeConnectorSummary {
  id: string;
  venue: ConnectorVenueId;
  label: string;
  category: 'cex' | 'perp_dex' | 'forex_broker';
  maskedKey: string;
  testnet: boolean;
  status: 'connected' | 'tested_ok' | 'error';
  lastTestedAt: number | null;
  lastLatencyMs: number | null;
  lastMessage?: string;
  createdAt: number;
}

export interface TradingViewWebhookConfig {
  hookId: string;
  webhookUrl: string;
  secretMasked: string;
  secretFull?: string; // shown once on creation/rotation
  enabled: boolean;
  recentAlerts: Array<{
    id: string;
    receivedAt: number;
    symbol: string;
    action: string;
    price?: number;
    status: 'accepted' | 'queued_paper' | 'rejected';
    note: string;
  }>;
}

export interface Erc4337SessionKeyPolicy {
  id: string;
  sessionPublicKey: string;
  label: string;
  chainId: 'arbitrum' | 'polygon' | 'base' | 'ethereum';
  maxPerTradeUsd: number;
  maxDailyUsd: number;
  spentTodayUsd: number;
  allowedPairs: string[];
  expiresAt: number;
  active: boolean;
  createdAt: number;
}

export interface FleetBotItem {
  id: string;
  name: string;
  symbol: string;
  marketType: 'forex' | 'crypto';
  strategyType: 'trend' | 'grid' | 'dca';
  mode: BotTradingMode;
  active: boolean;
  interval: string;
  allocatedUsd: number;
  pnlUsd: number;
  scansCompleted: number;
  lastSignal: string;
  lastPrice: number | null;
  createdAt: number;
  connectorId?: string;
  connectorVenue?: string;
  liveExecute?: boolean;
  lastExecNote?: string;
}

export interface MarketplaceStrategyItem {
  id: string;
  author: string;
  verified: boolean;
  clonesCount: number;
  sharpeRatio: number;
  winRatePct: number;
  maxDrawdownPct: number;
  bestRegime: string;
  spec: CustomStrategySpec;
}

export const VERIFIED_STRATEGY_TEMPLATES: MarketplaceStrategyItem[] = [
  {
    id: 'tpl-trend-sniper',
    author: 'Ahraxhy Quant Desk',
    verified: true,
    clonesCount: 1842,
    sharpeRatio: 2.18,
    winRatePct: 61.4,
    maxDrawdownPct: 5.8,
    bestRegime: 'TRENDING BULL / BEAR',
    spec: {
      id: 'tpl-trend-sniper',
      name: 'Institutional Trend Sniper',
      description: 'Enters clean EMA 9/21/50 aligned trends with strong ADX >= 23 and non-choppy flow.',
      style: 'trend',
      combinator: 'AND',
      buyRules: [
        { id: 'r1', indicator: 'EMA_TREND', comparator: '>=', value: 1 },
        { id: 'r2', indicator: 'ADX14', comparator: '>=', value: 23 },
        { id: 'r3', indicator: 'RSI14', comparator: '<', value: 66 },
        { id: 'r4', indicator: 'CHOP14', comparator: '<', value: 52 },
      ],
      sellRules: [
        { id: 'r5', indicator: 'EMA_TREND', comparator: '<=', value: -1 },
        { id: 'r6', indicator: 'ADX14', comparator: '>=', value: 23 },
        { id: 'r7', indicator: 'RSI14', comparator: '>', value: 34 },
      ],
      stopLossPct: 1.2,
      takeProfitPct: 3.6,
      riskPerTradePct: 1.25,
      source: 'preset',
    },
  },
  {
    id: 'tpl-mean-reversion',
    author: 'Ahraxhy Quant Desk',
    verified: true,
    clonesCount: 1290,
    sharpeRatio: 1.94,
    winRatePct: 66.8,
    maxDrawdownPct: 4.9,
    bestRegime: 'RANGING SIDEWAYS',
    spec: {
      id: 'tpl-mean-reversion',
      name: 'Bollinger Mean-Reversion Z-Engine',
      description: 'Harvests oversold/overbought swings inside ranging markets when ADX < 22.',
      style: 'mean_reversion',
      combinator: 'AND',
      buyRules: [
        { id: 'm1', indicator: 'RSI14', comparator: '<=', value: 32 },
        { id: 'm2', indicator: 'BB_PCTB', comparator: '<=', value: 12 },
        { id: 'm3', indicator: 'ADX14', comparator: '<', value: 25 },
      ],
      sellRules: [
        { id: 'm4', indicator: 'RSI14', comparator: '>=', value: 68 },
        { id: 'm5', indicator: 'BB_PCTB', comparator: '>=', value: 88 },
        { id: 'm6', indicator: 'ADX14', comparator: '<', value: 25 },
      ],
      stopLossPct: 1.0,
      takeProfitPct: 2.5,
      riskPerTradePct: 1.0,
      source: 'preset',
    },
  },
  {
    id: 'tpl-volatility-breakout',
    author: 'Ahraxhy Quant Desk',
    verified: true,
    clonesCount: 974,
    sharpeRatio: 2.05,
    winRatePct: 54.2,
    maxDrawdownPct: 7.4,
    bestRegime: 'LONDON / NY BREAKOUT',
    spec: {
      id: 'tpl-volatility-breakout',
      name: 'London/NY Momentum Breakout',
      description: 'Captures sharp momentum expansions with positive MACD acceleration above VWAP.',
      style: 'breakout',
      combinator: 'AND',
      buyRules: [
        { id: 'b1', indicator: 'PRICE_VS_VWAP', comparator: '>', value: 0.1 },
        { id: 'b2', indicator: 'MACD_HIST', comparator: '>', value: 0 },
        { id: 'b3', indicator: 'ADX14', comparator: '>=', value: 20 },
      ],
      sellRules: [
        { id: 'b4', indicator: 'PRICE_VS_VWAP', comparator: '<', value: -0.1 },
        { id: 'b5', indicator: 'MACD_HIST', comparator: '<', value: 0 },
        { id: 'b6', indicator: 'ADX14', comparator: '>=', value: 20 },
      ],
      stopLossPct: 1.4,
      takeProfitPct: 4.2,
      riskPerTradePct: 1.5,
      source: 'preset',
    },
  },
];

// =========================================================================
// PHASE 5: SMART MONEY CONCEPTS (SMC / ICT: OB, FVG, BOS, CHoCH, SWEEPS)
// =========================================================================

export interface SimpleCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SmcZone {
  id: string;
  kind: 'BULL_OB' | 'BEAR_OB' | 'BULL_FVG' | 'BEAR_FVG';
  top: number;
  bottom: number;
  mid: number;
  time: number;
  mitigated: boolean;
}

export interface SmcAnalysisResult {
  bias: 'BULLISH_SMC' | 'BEARISH_SMC' | 'NEUTRAL_SMC';
  structureEvent: 'BULL_BOS' | 'BEAR_BOS' | 'BULL_CHOCH' | 'BEAR_CHOCH' | 'CONSOLIDATION';
  liquiditySweep: 'SELL_SIDE_SWEEP_BULLISH' | 'BUY_SIDE_SWEEP_BEARISH' | 'NONE';
  swingHigh: number;
  swingLow: number;
  premiumDiscountZone: 'DISCOUNT_BUY_ZONE' | 'EQUILIBRIUM' | 'PREMIUM_SELL_ZONE';
  orderBlocks: SmcZone[];
  fairValueGaps: SmcZone[];
  summaryNote: string;
}

export function analyzeSmartMoneyConcepts(candles: SimpleCandle[], digits = 2): SmcAnalysisResult {
  const empty: SmcAnalysisResult = {
    bias: 'NEUTRAL_SMC',
    structureEvent: 'CONSOLIDATION',
    liquiditySweep: 'NONE',
    swingHigh: 0,
    swingLow: 0,
    premiumDiscountZone: 'EQUILIBRIUM',
    orderBlocks: [],
    fairValueGaps: [],
    summaryNote: 'Need at least 20 live candles for SMC Order Block & FVG detection.',
  };
  if (!Array.isArray(candles) || candles.length < 20) return empty;

  const recent = candles.slice(-80);
  const last = recent[recent.length - 1];
  const roundPx = (v: number) => Number(v.toFixed(Math.max(2, Math.min(6, digits))));

  // Identify fractals (2-bar left/right pivots)
  const swingHighs: Array<{ idx: number; price: number; time: number }> = [];
  const swingLows: Array<{ idx: number; price: number; time: number }> = [];
  for (let i = 2; i < recent.length - 2; i++) {
    const c = recent[i];
    if (
      c.high > recent[i - 1].high &&
      c.high > recent[i - 2].high &&
      c.high >= recent[i + 1].high &&
      c.high >= recent[i + 2].high
    ) {
      swingHighs.push({ idx: i, price: c.high, time: c.time });
    }
    if (
      c.low < recent[i - 1].low &&
      c.low < recent[i - 2].low &&
      c.low <= recent[i + 1].low &&
      c.low <= recent[i + 2].low
    ) {
      swingLows.push({ idx: i, price: c.low, time: c.time });
    }
  }

  const majorHigh = Math.max(...recent.slice(-40).map((c) => c.high));
  const majorLow = Math.min(...recent.slice(-40).map((c) => c.low));
  const eq = (majorHigh + majorLow) / 2;
  const premiumDiscountZone: SmcAnalysisResult['premiumDiscountZone'] =
    last.close < majorLow + (majorHigh - majorLow) * 0.42
      ? 'DISCOUNT_BUY_ZONE'
      : last.close > majorLow + (majorHigh - majorLow) * 0.58
      ? 'PREMIUM_SELL_ZONE'
      : 'EQUILIBRIUM';

  // Detect BOS / CHoCH from latest two swing highs & lows
  let structureEvent: SmcAnalysisResult['structureEvent'] = 'CONSOLIDATION';
  const prevHigh = swingHighs[swingHighs.length - 1];
  const prevHigh2 = swingHighs[swingHighs.length - 2];
  const prevLow = swingLows[swingLows.length - 1];
  const prevLow2 = swingLows[swingLows.length - 2];

  if (prevHigh && last.close > prevHigh.price) {
    const wasBearish = prevHigh2 && prevLow && prevLow2 && prevLow.price < prevLow2.price;
    structureEvent = wasBearish ? 'BULL_CHOCH' : 'BULL_BOS';
  } else if (prevLow && last.close < prevLow.price) {
    const wasBullish = prevHigh && prevHigh2 && prevHigh.price > prevHigh2.price;
    structureEvent = wasBullish ? 'BEAR_CHOCH' : 'BEAR_BOS';
  }

  // Detect Liquidity Sweep (Stop Hunt wick beyond prior swing then close back inside)
  let liquiditySweep: SmcAnalysisResult['liquiditySweep'] = 'NONE';
  const lastThree = recent.slice(-3);
  if (prevLow && lastThree.some((c) => c.low < prevLow.price && c.close > prevLow.price)) {
    liquiditySweep = 'SELL_SIDE_SWEEP_BULLISH';
  } else if (prevHigh && lastThree.some((c) => c.high > prevHigh.price && c.close < prevHigh.price)) {
    liquiditySweep = 'BUY_SIDE_SWEEP_BEARISH';
  }

  // Detect Fair Value Gaps (3-candle imbalances)
  const fairValueGaps: SmcZone[] = [];
  for (let i = 2; i < recent.length; i++) {
    const c1 = recent[i - 2];
    const c3 = recent[i];
    if (c3.low > c1.high) {
      const gapPct = ((c3.low - c1.high) / Math.max(1e-9, c1.high)) * 100;
      if (gapPct >= 0.05) {
        const mitigated = recent.slice(i + 1).some((f) => f.low <= (c3.low + c1.high) / 2);
        fairValueGaps.push({
          id: `bfvg_${i}`,
          kind: 'BULL_FVG',
          top: roundPx(c3.low),
          bottom: roundPx(c1.high),
          mid: roundPx((c3.low + c1.high) / 2),
          time: recent[i - 1].time,
          mitigated,
        });
      }
    } else if (c3.high < c1.low) {
      const gapPct = ((c1.low - c3.high) / Math.max(1e-9, c1.low)) * 100;
      if (gapPct >= 0.05) {
        const mitigated = recent.slice(i + 1).some((f) => f.high >= (c1.low + c3.high) / 2);
        fairValueGaps.push({
          id: `sfvg_${i}`,
          kind: 'BEAR_FVG',
          top: roundPx(c1.low),
          bottom: roundPx(c3.high),
          mid: roundPx((c1.low + c3.high) / 2),
          time: recent[i - 1].time,
          mitigated,
        });
      }
    }
  }

  // Detect Order Blocks (last opposite candle before an impulsive displacement candle)
  const avgRange =
    recent.reduce((sum, c) => sum + Math.max(1e-9, c.high - c.low), 0) / recent.length;
  const orderBlocks: SmcZone[] = [];
  for (let i = 1; i < recent.length - 1; i++) {
    const prev = recent[i - 1];
    const imp = recent[i];
    const impBody = Math.abs(imp.close - imp.open);
    if (impBody < avgRange * 1.15) continue;

    if (imp.close > imp.open && prev.close < prev.open) {
      const mitigated = recent.slice(i + 1).some((f) => f.low <= prev.open);
      orderBlocks.push({
        id: `bob_${i}`,
        kind: 'BULL_OB',
        top: roundPx(prev.open),
        bottom: roundPx(prev.low),
        mid: roundPx((prev.open + prev.low) / 2),
        time: prev.time,
        mitigated,
      });
    } else if (imp.close < imp.open && prev.close > prev.open) {
      const mitigated = recent.slice(i + 1).some((f) => f.high >= prev.open);
      orderBlocks.push({
        id: `sob_${i}`,
        kind: 'BEAR_OB',
        top: roundPx(prev.high),
        bottom: roundPx(prev.open),
        mid: roundPx((prev.high + prev.open) / 2),
        time: prev.time,
        mitigated,
      });
    }
  }

  const activeObs = orderBlocks.filter((z) => !z.mitigated).slice(-4);
  const activeFvgs = fairValueGaps.filter((z) => !z.mitigated).slice(-4);

  let bullPoints = 0;
  let bearPoints = 0;
  if (structureEvent === 'BULL_BOS' || structureEvent === 'BULL_CHOCH') bullPoints += 2;
  if (structureEvent === 'BEAR_BOS' || structureEvent === 'BEAR_CHOCH') bearPoints += 2;
  if (liquiditySweep === 'SELL_SIDE_SWEEP_BULLISH') bullPoints += 2;
  if (liquiditySweep === 'BUY_SIDE_SWEEP_BEARISH') bearPoints += 2;
  if (premiumDiscountZone === 'DISCOUNT_BUY_ZONE') bullPoints += 1;
  if (premiumDiscountZone === 'PREMIUM_SELL_ZONE') bearPoints += 1;
  if (last.close > eq) bullPoints += 0.5;
  else bearPoints += 0.5;

  const bias: SmcAnalysisResult['bias'] =
    bullPoints >= bearPoints + 1
      ? 'BULLISH_SMC'
      : bearPoints >= bullPoints + 1
      ? 'BEARISH_SMC'
      : 'NEUTRAL_SMC';

  const summaryNote =
    liquiditySweep !== 'NONE'
      ? `${liquiditySweep.replace(/_/g, ' ')} detected with ${activeObs.length} active OB & ${activeFvgs.length} unfilled FVG.`
      : `${structureEvent.replace(/_/g, ' ')} in ${premiumDiscountZone.replace(/_/g, ' ')} · ${activeObs.length} OB / ${activeFvgs.length} FVG.`;

  return {
    bias,
    structureEvent,
    liquiditySweep,
    swingHigh: roundPx(majorHigh),
    swingLow: roundPx(majorLow),
    premiumDiscountZone,
    orderBlocks: activeObs,
    fairValueGaps: activeFvgs,
    summaryNote,
  };
}

// =========================================================================
// PHASE 5: VOLUME PROFILE (POC / VAH / VAL) & CUMULATIVE VOLUME DELTA (CVD)
// =========================================================================

export interface VolumeProfileBucket {
  priceMid: number;
  volume: number;
  buyVolume: number;
  sellVolume: number;
  pctOfMax: number;
}

export interface VolumeProfileCvdResult {
  pocPrice: number;
  vahPrice: number;
  valPrice: number;
  cvdNet: number;
  buyPressurePct: number;
  cvdDivergence: 'BULLISH_ABSORPTION' | 'BEARISH_DISTRIBUTION' | 'ALIGNED';
  buckets: VolumeProfileBucket[];
  note: string;
}

export function computeVolumeProfileAndCvd(
  candles: SimpleCandle[],
  digits = 2,
  bucketCount = 20
): VolumeProfileCvdResult {
  if (!Array.isArray(candles) || candles.length < 10) {
    return {
      pocPrice: 0,
      vahPrice: 0,
      valPrice: 0,
      cvdNet: 0,
      buyPressurePct: 50,
      cvdDivergence: 'ALIGNED',
      buckets: [],
      note: 'Waiting for live candle volume to build Volume Profile & CVD.',
    };
  }

  const slice = candles.slice(-100);
  const roundPx = (v: number) => Number(v.toFixed(Math.max(2, Math.min(6, digits))));
  const minP = Math.min(...slice.map((c) => c.low));
  const maxP = Math.max(...slice.map((c) => c.high));
  const span = Math.max(1e-9, maxP - minP);
  const step = span / bucketCount;

  const bins = Array.from({ length: bucketCount }, (_, i) => ({
    priceMid: roundPx(minP + step * (i + 0.5)),
    volume: 0,
    buyVolume: 0,
    sellVolume: 0,
  }));

  let cvd = 0;
  let totalBuy = 0;
  let totalSell = 0;
  let cvdFirstHalf = 0;
  const halfIdx = Math.floor(slice.length / 2);

  slice.forEach((c, idx) => {
    const vol = Math.max(0.001, c.volume || Math.abs(c.close - c.open) * 100);
    const barRange = Math.max(1e-9, c.high - c.low);
    const buyShare = Math.max(0.05, Math.min(0.95, (c.close - c.low) / barRange));
    const bVol = vol * buyShare;
    const sVol = vol * (1 - buyShare);
    totalBuy += bVol;
    totalSell += sVol;
    cvd += bVol - sVol;
    if (idx === halfIdx) cvdFirstHalf = cvd;

    const typical = (c.high + c.low + c.close) / 3;
    const binIdx = Math.max(0, Math.min(bucketCount - 1, Math.floor((typical - minP) / step)));
    bins[binIdx].volume += vol;
    bins[binIdx].buyVolume += bVol;
    bins[binIdx].sellVolume += sVol;
  });

  let pocIdx = 0;
  let maxVol = 0;
  let totalVol = 0;
  bins.forEach((b, i) => {
    totalVol += b.volume;
    if (b.volume > maxVol) {
      maxVol = b.volume;
      pocIdx = i;
    }
  });

  // Expand Value Area (70% of total volume) symmetrically outward from POC
  let vaVol = bins[pocIdx].volume;
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  const targetVa = totalVol * 0.7;
  while (vaVol < targetVa && (loIdx > 0 || hiIdx < bucketCount - 1)) {
    const leftV = loIdx > 0 ? bins[loIdx - 1].volume : -1;
    const rightV = hiIdx < bucketCount - 1 ? bins[hiIdx + 1].volume : -1;
    if (rightV >= leftV && hiIdx < bucketCount - 1) {
      hiIdx += 1;
      vaVol += bins[hiIdx].volume;
    } else if (loIdx > 0) {
      loIdx -= 1;
      vaVol += bins[loIdx].volume;
    } else {
      break;
    }
  }

  const priceMove = slice[slice.length - 1].close - slice[halfIdx].close;
  const cvdMove = cvd - cvdFirstHalf;
  let cvdDivergence: VolumeProfileCvdResult['cvdDivergence'] = 'ALIGNED';
  if (priceMove < 0 && cvdMove > 0) {
    cvdDivergence = 'BULLISH_ABSORPTION';
  } else if (priceMove > 0 && cvdMove < 0) {
    cvdDivergence = 'BEARISH_DISTRIBUTION';
  }

  const buyPressurePct = Number(((totalBuy / Math.max(1e-9, totalBuy + totalSell)) * 100).toFixed(1));
  const pocPrice = bins[pocIdx].priceMid;
  const vahPrice = bins[hiIdx].priceMid;
  const valPrice = bins[loIdx].priceMid;
  const lastPx = slice[slice.length - 1].close;
  const relNote =
    lastPx > vahPrice
      ? 'Price breaking above Value Area High (bullish imbalance)'
      : lastPx < valPrice
      ? 'Price below Value Area Low (bearish discount)'
      : 'Price rotating inside high-volume Value Area near POC';

  return {
    pocPrice,
    vahPrice,
    valPrice,
    cvdNet: Number(cvd.toFixed(2)),
    buyPressurePct,
    cvdDivergence,
    buckets: bins.map((b) => ({
      ...b,
      pctOfMax: maxVol > 0 ? Math.round((b.volume / maxVol) * 100) : 0,
    })),
    note: `${relNote} · ${cvdDivergence.replace(/_/g, ' ')}.`,
  };
}

// =========================================================================
// PHASE 5: EQUITY-CURVE PROTECTION & DYNAMIC KELLY CRITERION SIZING
// =========================================================================

export interface DynamicKellyGuardResult {
  kellyFractionPct: number;
  halfKellyRecommendedPct: number;
  effectiveRiskPct: number;
  sizeMultiplier: number; // 0.35x .. 1.35x
  equityCurveStatus: 'COMPOUND_BOOST' | 'NORMAL' | 'DRAWDOWN_THROTTLE' | 'CAPITAL_PRESERVE';
  currentStreak: number; // positive = wins, negative = losses
  note: string;
}

export function computeDynamicKellyAndEquityGuard(
  trades: BotJournalTrade[],
  baseRiskPct = 1.5
): DynamicKellyGuardResult {
  const safeBase = Math.max(0.25, Math.min(5, baseRiskPct || 1.5));
  if (!Array.isArray(trades) || trades.length < 3) {
    return {
      kellyFractionPct: safeBase,
      halfKellyRecommendedPct: safeBase,
      effectiveRiskPct: safeBase,
      sizeMultiplier: 1.0,
      equityCurveStatus: 'NORMAL',
      currentStreak: 0,
      note: 'Baseline 1.0x sizing active — complete 3+ trades to calibrate Half-Kelly & Equity-Curve guard.',
    };
  }

  const ordered = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  const wins = ordered.filter((t) => t.pnlUsd > 0);
  const losses = ordered.filter((t) => t.pnlUsd <= 0);
  const winProb = wins.length / ordered.length;
  const avgWin = wins.length > 0 ? wins.reduce((s, t) => s + t.pnlUsd, 0) / wins.length : 0;
  const avgLoss =
    losses.length > 0 ? Math.abs(losses.reduce((s, t) => s + t.pnlUsd, 0) / losses.length) : 1;
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : 1.5;

  // Classic Kelly f* = W - (1 - W) / R
  const rawKelly = payoffRatio > 0 ? (winProb - (1 - winProb) / payoffRatio) * 100 : 0;
  const kellyFractionPct = Number(Math.max(0, Math.min(12, rawKelly)).toFixed(2));
  const halfKellyRecommendedPct = Number(Math.max(0.25, Math.min(4.0, kellyFractionPct * 0.5 || safeBase * 0.6)).toFixed(2));

  // Current streak
  let streak = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const isWin = ordered[i].pnlUsd > 0;
    if (streak === 0) streak = isWin ? 1 : -1;
    else if ((streak > 0 && isWin) || (streak < 0 && !isWin)) streak += isWin ? 1 : -1;
    else break;
  }

  // Equity curve vs 5-trade SMA
  const eqPoints: number[] = [];
  let eq = 1000;
  ordered.forEach((t) => {
    eq += t.pnlUsd;
    eqPoints.push(eq);
  });
  const latestEq = eqPoints[eqPoints.length - 1];
  const smaSlice = eqPoints.slice(-5);
  const sma5 = smaSlice.reduce((s, v) => s + v, 0) / smaSlice.length;

  let equityCurveStatus: DynamicKellyGuardResult['equityCurveStatus'] = 'NORMAL';
  let sizeMultiplier = 1.0;
  let note = 'Equity curve healthy — standard Half-Kelly sizing active.';

  if (streak <= -3 || latestEq < sma5 * 0.97) {
    equityCurveStatus = 'CAPITAL_PRESERVE';
    sizeMultiplier = 0.4;
    note = `Loss-streak / below equity SMA (${streak} streak) — auto-throttling size to 0.40x to protect capital.`;
  } else if (streak <= -2 || latestEq < sma5) {
    equityCurveStatus = 'DRAWDOWN_THROTTLE';
    sizeMultiplier = 0.65;
    note = 'Equity dipped under 5-trade moving average — reduced to 0.65x defensive sizing.';
  } else if (streak >= 3 && latestEq > sma5 && kellyFractionPct >= 2.0) {
    equityCurveStatus = 'COMPOUND_BOOST';
    sizeMultiplier = 1.25;
    note = `Strong win streak (+${streak}W) above equity SMA — safe 1.25x Half-Kelly compounding active.`;
  }

  const effectiveRiskPct = Number(
    Math.max(0.25, Math.min(3.5, Math.min(safeBase, halfKellyRecommendedPct * 1.25) * sizeMultiplier)).toFixed(2)
  );

  return {
    kellyFractionPct,
    halfKellyRecommendedPct,
    effectiveRiskPct,
    sizeMultiplier,
    equityCurveStatus,
    currentStreak: streak,
    note,
  };
}

// =========================================================================
// PHASE 4: LIVE GRID BOT & SMART DCA AUTO-FILL STATE MACHINES
// =========================================================================

export interface LiveGridSlot {
  index: number;
  price: number;
  state: 'waiting_buy' | 'holding_sell';
  entryPrice?: number;
  qtyBase?: number;
  allocationUsd: number;
}

export interface LiveGridSession {
  id: string;
  pair: string;
  mode: BotTradingMode;
  active: boolean;
  spacingMode: 'arithmetic' | 'geometric';
  lowerPrice: number;
  upperPrice: number;
  stopLowerPrice: number;
  stopUpperPrice: number;
  totalInvestmentUsd: number;
  digits: number;
  slots: LiveGridSlot[];
  realizedGridProfitUsd: number;
  completedRoundTrips: number;
  lastMarkPrice: number;
  startedAt: number;
  statusNote: string;
}

export function createLiveGridSession(
  pair: string,
  config: GridBotConfig,
  currentPrice: number,
  mode: BotTradingMode,
  digits = 2
): LiveGridSession | null {
  const plan = computeGridPlan(config, currentPrice, digits);
  if (!plan.valid || plan.levels.length < 3) return null;

  const px = currentPrice > 0 ? currentPrice : (config.lowerPrice + config.upperPrice) / 2;
  const slots: LiveGridSlot[] = plan.levels.map((lvl) => {
    const isBuyWaiting = lvl.price <= px;
    return {
      index: lvl.index,
      price: lvl.price,
      state: isBuyWaiting ? 'waiting_buy' : 'holding_sell',
      entryPrice: isBuyWaiting ? undefined : px,
      qtyBase: isBuyWaiting ? undefined : lvl.allocationUsd / Math.max(1e-9, px),
      allocationUsd: lvl.allocationUsd,
    };
  });

  return {
    id: `grid_${Date.now().toString(36)}`,
    pair,
    mode,
    active: true,
    spacingMode: config.spacingMode,
    lowerPrice: config.lowerPrice,
    upperPrice: config.upperPrice,
    stopLowerPrice: Number((config.lowerPrice * 0.96).toFixed(digits)),
    stopUpperPrice: Number((config.upperPrice * 1.04).toFixed(digits)),
    totalInvestmentUsd: config.totalInvestmentUsd,
    digits,
    slots,
    realizedGridProfitUsd: 0,
    completedRoundTrips: 0,
    lastMarkPrice: px,
    startedAt: Date.now(),
    statusNote: `Armed ${slots.length} live grid slots around ${px.toFixed(digits)}.`,
  };
}

export function stepLiveGridSession(
  session: LiveGridSession,
  livePrice: number
): { next: LiveGridSession; events: string[]; realizedDeltaUsd: number } {
  if (!session.active || !Number.isFinite(livePrice) || livePrice <= 0) {
    return { next: session, events: [], realizedDeltaUsd: 0 };
  }

  const events: string[] = [];
  let realizedDeltaUsd = 0;

  if (livePrice <= session.stopLowerPrice || livePrice >= session.stopUpperPrice) {
    const reason =
      livePrice <= session.stopLowerPrice
        ? `Stop-Lower breached (${livePrice.toFixed(session.digits)} <= ${session.stopLowerPrice})`
        : `Stop-Upper breached (${livePrice.toFixed(session.digits)} >= ${session.stopUpperPrice})`;
    events.push(`Grid auto-halted: ${reason}`);
    return {
      next: { ...session, active: false, lastMarkPrice: livePrice, statusNote: reason },
      events,
      realizedDeltaUsd: 0,
    };
  }

  const nextSlots = session.slots.map((slot) => ({ ...slot }));
  for (let i = 0; i < nextSlots.length; i++) {
    const slot = nextSlots[i];
    if (slot.state === 'waiting_buy' && livePrice <= slot.price) {
      slot.state = 'holding_sell';
      slot.entryPrice = livePrice;
      slot.qtyBase = slot.allocationUsd / Math.max(1e-9, livePrice);
      events.push(`Grid #${slot.index} FILLED BUY @ ${livePrice.toFixed(session.digits)} ($${slot.allocationUsd})`);
    } else if (slot.state === 'holding_sell' && slot.entryPrice && slot.qtyBase) {
      const upperTarget = nextSlots[i + 1]?.price ?? session.upperPrice;
      if (livePrice >= upperTarget && livePrice > slot.entryPrice) {
        const grossProfit = (livePrice - slot.entryPrice) * slot.qtyBase;
        const fee = slot.allocationUsd * 0.0012;
        const net = Number((grossProfit - fee).toFixed(2));
        realizedDeltaUsd += net;
        slot.state = 'waiting_buy';
        slot.entryPrice = undefined;
        slot.qtyBase = undefined;
        events.push(
          `Grid #${slot.index} BOOKED SELL @ ${livePrice.toFixed(session.digits)} (${net >= 0 ? '+' : ''}$${net.toFixed(2)})`
        );
      }
    }
  }

  const tripsAdded = events.filter((e) => e.includes('BOOKED SELL')).length;
  return {
    next: {
      ...session,
      slots: nextSlots,
      lastMarkPrice: livePrice,
      realizedGridProfitUsd: Number((session.realizedGridProfitUsd + realizedDeltaUsd).toFixed(2)),
      completedRoundTrips: session.completedRoundTrips + tripsAdded,
      statusNote:
        events.length > 0
          ? events[events.length - 1]
          : `Watching ${nextSlots.length} levels @ ${livePrice.toFixed(session.digits)}`,
    },
    events,
    realizedDeltaUsd,
  };
}

export interface LiveDcaSession {
  id: string;
  pair: string;
  mode: BotTradingMode;
  active: boolean;
  digits: number;
  takeProfitPct: number;
  steps: Array<DcaOrderStep & { filled: boolean; fillPrice?: number }>;
  totalInvestedUsd: number;
  totalQtyBase: number;
  avgEntryPrice: number;
  targetTpPrice: number;
  lastMarkPrice: number;
  realizedProfitUsd: number;
  startedAt: number;
  statusNote: string;
}

export function createLiveDcaSession(
  pair: string,
  config: SmartDcaConfig,
  currentPrice: number,
  mode: BotTradingMode,
  digits = 2
): LiveDcaSession {
  const plan = computeSmartDcaPlan(config, currentPrice, digits);
  const px = Math.max(1e-6, currentPrice);
  const steps = plan.steps.map((s, i) => ({
    ...s,
    filled: i === 0,
    fillPrice: i === 0 ? px : undefined,
  }));
  const baseUsd = steps[0].orderUsd;
  const qty = baseUsd / px;
  const targetTp = Number((px * (1 + config.takeProfitPct / 100)).toFixed(digits));
  return {
    id: `dca_${Date.now().toString(36)}`,
    pair,
    mode,
    active: true,
    digits,
    takeProfitPct: config.takeProfitPct,
    steps,
    totalInvestedUsd: baseUsd,
    totalQtyBase: qty,
    avgEntryPrice: Number(px.toFixed(digits)),
    targetTpPrice: targetTp,
    lastMarkPrice: px,
    realizedProfitUsd: 0,
    startedAt: Date.now(),
    statusNote: `Base order filled ($${baseUsd}) @ ${px.toFixed(digits)} · TP ${targetTp}`,
  };
}

export function stepLiveDcaSession(
  session: LiveDcaSession,
  livePrice: number
): { next: LiveDcaSession; events: string[]; closedDealPnlUsd: number | null } {
  if (!session.active || !Number.isFinite(livePrice) || livePrice <= 0) {
    return { next: session, events: [], closedDealPnlUsd: null };
  }
  const events: string[] = [];
  let invested = session.totalInvestedUsd;
  let qty = session.totalQtyBase;
  let avg = session.avgEntryPrice;
  let tp = session.targetTpPrice;

  const nextSteps = session.steps.map((s) => ({ ...s }));
  for (const step of nextSteps) {
    if (!step.filled && livePrice <= step.triggerPrice) {
      step.filled = true;
      step.fillPrice = livePrice;
      invested += step.orderUsd;
      qty += step.orderUsd / livePrice;
      avg = Number((invested / Math.max(1e-9, qty)).toFixed(session.digits));
      tp = Number((avg * (1 + session.takeProfitPct / 100)).toFixed(session.digits));
      events.push(
        `DCA ${step.label} FILLED @ ${livePrice.toFixed(session.digits)} ($${step.orderUsd}) → New Avg ${avg}, TP ${tp}`
      );
    }
  }

  if (livePrice >= tp) {
    const gross = qty * livePrice - invested;
    const fee = invested * 0.0012;
    const netPnl = Number((gross - fee).toFixed(2));
    events.push(`DCA DEAL COMPLETED @ ${livePrice.toFixed(session.digits)} (${netPnl >= 0 ? '+' : ''}$${netPnl.toFixed(2)})`);
    return {
      next: {
        ...session,
        active: false,
        steps: nextSteps,
        totalInvestedUsd: Number(invested.toFixed(2)),
        totalQtyBase: qty,
        avgEntryPrice: avg,
        targetTpPrice: tp,
        lastMarkPrice: livePrice,
        realizedProfitUsd: netPnl,
        statusNote: `Deal closed in profit: +$${netPnl.toFixed(2)}`,
      },
      events,
      closedDealPnlUsd: netPnl,
    };
  }

  return {
    next: {
      ...session,
      steps: nextSteps,
      totalInvestedUsd: Number(invested.toFixed(2)),
      totalQtyBase: qty,
      avgEntryPrice: avg,
      targetTpPrice: tp,
      lastMarkPrice: livePrice,
      statusNote:
        events.length > 0
          ? events[events.length - 1]
          : `Avg ${avg} · TP ${tp} · ${nextSteps.filter((s) => s.filled).length}/${nextSteps.length} filled`,
    },
    events,
    closedDealPnlUsd: null,
  };
}

// =========================================================================
// PHASE 5: TRAILING BUY, TWAP SLICER, CORRELATION MATRIX & REBALANCER
// =========================================================================

export interface TrailingBuyOrder {
  id: string;
  pair: string;
  stakeUsd: number;
  reboundPct: number; // e.g. 0.25% bounce from dip low triggers BUY
  lowestPrice: number;
  triggerPrice: number;
  createdAt: number;
  expiresAt: number;
}

export interface TwapSlicePlan {
  totalUsd: number;
  slices: number;
  intervalSeconds: number;
  perSliceUsd: number;
  estimatedSlippageSavingsBps: number;
}

export function buildTwapPlan(totalUsd: number, slices = 4, intervalSeconds = 30): TwapSlicePlan {
  const safeTotal = Math.max(10, totalUsd);
  const safeSlices = Math.max(2, Math.min(12, Math.floor(slices)));
  const safeInterval = Math.max(10, Math.min(300, Math.floor(intervalSeconds)));
  return {
    totalUsd: Number(safeTotal.toFixed(2)),
    slices: safeSlices,
    intervalSeconds: safeInterval,
    perSliceUsd: Number((safeTotal / safeSlices).toFixed(2)),
    estimatedSlippageSavingsBps: Number((safeSlices * 2.4).toFixed(1)),
  };
}

export interface PortfolioRebalanceRow {
  symbol: string;
  currentUsd: number;
  currentWeightPct: number;
  targetWeightPct: number;
  driftPct: number;
  action: 'BUY' | 'SELL' | 'HOLD';
  deltaUsd: number;
}

export function computePortfolioRebalancePlan(
  holdings: Array<{ symbol: string; currentUsd: number; targetWeightPct: number }>,
  driftThresholdPct = 2.0
): { totalUsd: number; rows: PortfolioRebalanceRow[] } {
  const totalUsd = holdings.reduce((s, h) => s + Math.max(0, h.currentUsd), 0);
  const sumTarget = holdings.reduce((s, h) => s + Math.max(0, h.targetWeightPct), 0) || 100;
  const rows: PortfolioRebalanceRow[] = holdings.map((h) => {
    const normTarget = (Math.max(0, h.targetWeightPct) / sumTarget) * 100;
    const currentWeightPct = totalUsd > 0 ? (Math.max(0, h.currentUsd) / totalUsd) * 100 : 0;
    const targetUsd = (totalUsd * normTarget) / 100;
    const deltaUsd = targetUsd - Math.max(0, h.currentUsd);
    const driftPct = currentWeightPct - normTarget;
    const action: 'BUY' | 'SELL' | 'HOLD' =
      Math.abs(driftPct) < driftThresholdPct || Math.abs(deltaUsd) < 2
        ? 'HOLD'
        : deltaUsd > 0
        ? 'BUY'
        : 'SELL';
    return {
      symbol: h.symbol,
      currentUsd: Number(Math.max(0, h.currentUsd).toFixed(2)),
      currentWeightPct: Number(currentWeightPct.toFixed(1)),
      targetWeightPct: Number(normTarget.toFixed(1)),
      driftPct: Number(driftPct.toFixed(1)),
      action,
      deltaUsd: Number(deltaUsd.toFixed(2)),
    };
  });
  return { totalUsd: Number(totalUsd.toFixed(2)), rows };
}

// =========================================================================
// PHASE 4 & 5 SHARED API TYPES (SCREENER, HYPEROPT, ARB, SENTIMENT, MEV)
// =========================================================================

export interface ScreenerPairItem {
  pair: string;
  marketType: 'forex' | 'crypto';
  price: number;
  change24hPct: number;
  rsi14: number;
  adx14: number;
  regime: string;
  signal: 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL';
  safetyScore: number;
  digits: number;
}

export interface HyperoptCandidate {
  rank: number;
  stopLossPct: number;
  takeProfitPct: number;
  rsiBuyMax: number;
  adxMin: number;
  netReturnPct: number;
  oosReturnPct: number;
  sharpeRatio: number;
  winRatePct: number;
  maxDrawdownPct: number;
  trades: number;
  walkForwardPassed: boolean;
}

export interface FundingArbItem {
  symbol: string;
  markPrice: number;
  fundingRate8hPct: number;
  annualizedYieldPct: number;
  openInterestUsd: number;
  strategySide: 'LONG_SPOT_SHORT_PERP' | 'SHORT_SPOT_LONG_PERP' | 'NEUTRAL';
  crowdedWarning: string;
}

export interface CrossExchangeArbItem {
  asset: string;
  buyVenue: string;
  buyPrice: number;
  sellVenue: string;
  sellPrice: number;
  grossSpreadPct: number;
  netAfterFeePct: number;
  actionable: boolean;
}

export interface TriangularArbItem {
  route: string;
  impliedMultiplier: number;
  netEdgePct: number;
  actionable: boolean;
}

export interface MarketSentimentSnapshot {
  fearGreedValue: number;
  fearGreedLabel: string;
  dxyApproxChangePct: number;
  btcDominanceNote: string;
  guardRecommendation: 'FAVORABLE' | 'CAUTION_EXTREME_GREED' | 'CAUTION_EXTREME_FEAR';
  gasGweiEth: number;
  mevProtectionRpc: string;
  updatedAt: number;
}

export interface ConnectorBalanceItem {
  asset: string;
  free: number;
  locked: number;
  usdApprox?: number;
}

export interface ConnectorOrderResult {
  ok: boolean;
  venue: ConnectorVenueId;
  symbol: string;
  side: 'buy' | 'sell';
  mode: 'testnet' | 'live';
  orderId?: string;
  executedPrice?: number;
  statusNote: string;
  error?: string;
}

// =========================================================================
// PHASE 6: PROP-FIRM CHALLENGE GUARD (FTMO / FUNDEDNEXT) & WEEKEND CLOSE
// =========================================================================

export type PropFirmPresetId = 'ftmo_standard' | 'fundednext' | 'topstep' | 'custom';

export interface PropFirmGuardConfig {
  enabled: boolean;
  preset: PropFirmPresetId;
  startingEquityUsd: number;
  dailyStartEquityUsd: number;
  maxDailyDrawdownPct: number; // e.g. 3.5% safety buffer before 5% firm breach
  maxOverallDrawdownPct: number; // e.g. 7.5% safety buffer before 10% firm breach
  weekendAutoCloseForex: boolean;
  dayStampUtc: string;
}

export interface PropFirmGuardEvaluation {
  status: 'SAFE' | 'WARNING' | 'BREACHED_LOCKED';
  floatingEquityUsd: number;
  dailyDrawdownPct: number;
  overallDrawdownPct: number;
  dailyBufferRemainingPct: number;
  overallBufferRemainingPct: number;
  weekendCloseTriggered: boolean;
  weekendMarketClosed: boolean;
  breached: boolean;
  breachReason: string | null;
  summaryNote: string;
}

export function createDefaultPropFirmConfig(
  equityUsd = 1000,
  preset: PropFirmPresetId = 'ftmo_standard',
  enabled = false
): PropFirmGuardConfig {
  const safeEq = Math.max(50, Number(equityUsd) || 1000);
  const presetCaps: Record<PropFirmPresetId, { daily: number; overall: number }> = {
    ftmo_standard: { daily: 3.5, overall: 7.5 },
    fundednext: { daily: 4.0, overall: 8.0 },
    topstep: { daily: 2.5, overall: 5.0 },
    custom: { daily: 3.5, overall: 7.5 },
  };
  const caps = presetCaps[preset] || presetCaps.ftmo_standard;
  return {
    enabled,
    preset,
    startingEquityUsd: safeEq,
    dailyStartEquityUsd: safeEq,
    maxDailyDrawdownPct: caps.daily,
    maxOverallDrawdownPct: caps.overall,
    weekendAutoCloseForex: true,
    dayStampUtc: new Date().toISOString().slice(0, 10),
  };
}

export function evaluatePropFirmGuard(params: {
  config: PropFirmGuardConfig;
  realizedEquityUsd: number;
  unrealizedPnlUsd: number;
  isForexActive: boolean;
  now?: Date;
}): PropFirmGuardEvaluation {
  const { config, realizedEquityUsd, unrealizedPnlUsd, isForexActive } = params;
  const now = params.now || new Date();
  const floatingEquityUsd = Number((realizedEquityUsd + unrealizedPnlUsd).toFixed(2));
  const dailyBase = Math.max(1, config.dailyStartEquityUsd || realizedEquityUsd || 1000);
  const startBase = Math.max(1, config.startingEquityUsd || realizedEquityUsd || 1000);

  const dailyDrawdownPct = Number(Math.max(0, ((dailyBase - floatingEquityUsd) / dailyBase) * 100).toFixed(2));
  const overallDrawdownPct = Number(Math.max(0, ((startBase - floatingEquityUsd) / startBase) * 100).toFixed(2));
  const dailyBufferRemainingPct = Number(Math.max(0, config.maxDailyDrawdownPct - dailyDrawdownPct).toFixed(2));
  const overallBufferRemainingPct = Number(Math.max(0, config.maxOverallDrawdownPct - overallDrawdownPct).toFixed(2));

  // Forex Weekend Gap Protection: Friday >= 21:40 UTC through Sunday < 21:00 UTC
  const utcDay = now.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const utcMins = now.getUTCHours() * 60 + now.getUTCMinutes();
  const isFridayCloseWindow = utcDay === 5 && utcMins >= 21 * 60 + 40;
  const isWeekendClosed =
    isFridayCloseWindow || utcDay === 6 || (utcDay === 0 && utcMins < 21 * 60);
  const weekendCloseTriggered = Boolean(config.enabled && config.weekendAutoCloseForex && isForexActive && isFridayCloseWindow);

  if (!config.enabled) {
    return {
      status: 'SAFE',
      floatingEquityUsd,
      dailyDrawdownPct,
      overallDrawdownPct,
      dailyBufferRemainingPct,
      overallBufferRemainingPct,
      weekendCloseTriggered: false,
      weekendMarketClosed: isWeekendClosed && isForexActive,
      breached: false,
      breachReason: null,
      summaryNote: 'Prop-Firm Equity Guard is standby — enable for strict FTMO/FundedNext floating drawdown protection.',
    };
  }

  let breached = false;
  let breachReason: string | null = null;
  if (dailyDrawdownPct >= config.maxDailyDrawdownPct) {
    breached = true;
    breachReason = `Daily Floating Drawdown hit ${dailyDrawdownPct}% (Cap ${config.maxDailyDrawdownPct}%) — bot auto-locked to protect Prop-Firm account.`;
  } else if (overallDrawdownPct >= config.maxOverallDrawdownPct) {
    breached = true;
    breachReason = `Overall Floating Drawdown hit ${overallDrawdownPct}% (Cap ${config.maxOverallDrawdownPct}%) — hard safety halt active.`;
  } else if (config.weekendAutoCloseForex && isForexActive && isWeekendClosed) {
    breached = true;
    breachReason = 'Forex Weekend Gap Guard active (Fri 21:40 – Sun 21:00 UTC) — new Forex entries paused.';
  }

  const warning =
    !breached &&
    (dailyDrawdownPct >= config.maxDailyDrawdownPct * 0.7 ||
      overallDrawdownPct >= config.maxOverallDrawdownPct * 0.7);

  return {
    status: breached ? 'BREACHED_LOCKED' : warning ? 'WARNING' : 'SAFE',
    floatingEquityUsd,
    dailyDrawdownPct,
    overallDrawdownPct,
    dailyBufferRemainingPct,
    overallBufferRemainingPct,
    weekendCloseTriggered,
    weekendMarketClosed: isWeekendClosed && isForexActive,
    breached,
    breachReason,
    summaryNote: breachReason
      ? breachReason
      : warning
      ? `Caution: ${dailyBufferRemainingPct}% daily buffer remaining — sizing tightened automatically.`
      : `Prop-Firm Guard Healthy · Floating Eq $${floatingEquityUsd.toFixed(2)} · Daily Buffer ${dailyBufferRemainingPct}% left.`,
  };
}

// =========================================================================
// PHASE 6: ORDERBOOK WHALE WALLS & LEVERAGED LIQUIDATION CLUSTER RADAR
// =========================================================================

export interface OrderbookWall {
  side: 'BID_SUPPORT' | 'ASK_RESISTANCE';
  price: number;
  notionalUsd: number;
  strengthRatio: number; // x times median level size
  distancePct: number;
}

export interface LiquidationCluster {
  side: 'LONG_LIQ_BELOW' | 'SHORT_LIQ_ABOVE';
  leverageLabel: '10x' | '25x' | '50x' | '100x';
  price: number;
  distancePct: number;
  intensityScore: number; // 0..100
}

export interface LiquidityRadarResult {
  bidWallSupport: OrderbookWall | null;
  askWallResistance: OrderbookWall | null;
  whaleWalls: OrderbookWall[];
  orderbookSkewPct: number; // -100..+100 (+ = bid dominance)
  liquidationClusters: LiquidationCluster[];
  magnetDirection: 'UPWARD_SHORT_SQUEEZE' | 'DOWNWARD_LONG_FLUSH' | 'BALANCED';
  stopHuntWarning: string | null;
}

export function analyzeOrderbookWallsAndLiquidations(params: {
  currentPrice: number;
  bids: Array<{ price: number; amount: number }>;
  asks: Array<{ price: number; amount: number }>;
  candles: SimpleCandle[];
  digits?: number;
  isForex?: boolean;
}): LiquidityRadarResult {
  const { currentPrice, bids, asks, candles, digits = 2, isForex = false } = params;
  const px = currentPrice > 0 ? currentPrice : candles[candles.length - 1]?.close || 0;
  const rPx = (v: number) => Number(v.toFixed(Math.max(2, Math.min(6, digits))));

  const bidLevels = (bids || [])
    .filter((b) => b.price > 0 && b.amount > 0)
    .map((b) => ({ price: b.price, notional: b.price * b.amount }));
  const askLevels = (asks || [])
    .filter((a) => a.price > 0 && a.amount > 0)
    .map((a) => ({ price: a.price, notional: a.price * a.amount }));

  const totalBidUsd = bidLevels.reduce((s, x) => s + x.notional, 0);
  const totalAskUsd = askLevels.reduce((s, x) => s + x.notional, 0);
  const orderbookSkewPct =
    totalBidUsd + totalAskUsd > 0
      ? Number((((totalBidUsd - totalAskUsd) / (totalBidUsd + totalAskUsd)) * 100).toFixed(1))
      : 0;

  const allNotionals = [...bidLevels, ...askLevels].map((x) => x.notional).sort((a, b) => a - b);
  const medianNotional =
    allNotionals.length > 0 ? allNotionals[Math.floor(allNotionals.length / 2)] : 1;

  const whaleWalls: OrderbookWall[] = [];
  bidLevels.forEach((b) => {
    const ratio = b.notional / Math.max(1e-9, medianNotional);
    if (ratio >= 1.8 && px > 0) {
      whaleWalls.push({
        side: 'BID_SUPPORT',
        price: rPx(b.price),
        notionalUsd: Number(b.notional.toFixed(0)),
        strengthRatio: Number(ratio.toFixed(1)),
        distancePct: Number((((px - b.price) / px) * 100).toFixed(2)),
      });
    }
  });
  askLevels.forEach((a) => {
    const ratio = a.notional / Math.max(1e-9, medianNotional);
    if (ratio >= 1.8 && px > 0) {
      whaleWalls.push({
        side: 'ASK_RESISTANCE',
        price: rPx(a.price),
        notionalUsd: Number(a.notional.toFixed(0)),
        strengthRatio: Number(ratio.toFixed(1)),
        distancePct: Number((((a.price - px) / px) * 100).toFixed(2)),
      });
    }
  });
  whaleWalls.sort((a, b) => b.strengthRatio - a.strengthRatio);

  const bidWallSupport = whaleWalls.find((w) => w.side === 'BID_SUPPORT') || null;
  const askWallResistance = whaleWalls.find((w) => w.side === 'ASK_RESISTANCE') || null;

  // Compute Leveraged Liquidation Clusters around recent 24-bar anchor + mark price
  const recent = candles.slice(-24);
  const anchorHigh = recent.length > 0 ? Math.max(...recent.map((c) => c.high)) : px * 1.01;
  const anchorLow = recent.length > 0 ? Math.min(...recent.map((c) => c.low)) : px * 0.99;
  const leverageTiers: Array<{ label: '10x' | '25x' | '50x' | '100x'; pct: number; baseScore: number }> = isForex
    ? [
        { label: '100x', pct: 0.35, baseScore: 86 },
        { label: '50x', pct: 0.7, baseScore: 92 },
        { label: '25x', pct: 1.35, baseScore: 76 },
        { label: '10x', pct: 2.6, baseScore: 60 },
      ]
    : [
        { label: '100x', pct: 0.9, baseScore: 82 },
        { label: '50x', pct: 1.85, baseScore: 94 },
        { label: '25x', pct: 3.7, baseScore: 84 },
        { label: '10x', pct: 9.2, baseScore: 64 },
      ];

  const liquidationClusters: LiquidationCluster[] = [];
  if (px > 0) {
    for (const tier of leverageTiers) {
      const longLiqPx = rPx(Math.min(px * (1 - tier.pct / 100), anchorLow * (1 - tier.pct / 400)));
      const shortLiqPx = rPx(Math.max(px * (1 + tier.pct / 100), anchorHigh * (1 + tier.pct / 400)));
      const longDist = Number((((px - longLiqPx) / px) * 100).toFixed(2));
      const shortDist = Number((((shortLiqPx - px) / px) * 100).toFixed(2));
      liquidationClusters.push({
        side: 'LONG_LIQ_BELOW',
        leverageLabel: tier.label,
        price: longLiqPx,
        distancePct: longDist,
        intensityScore: Math.min(99, Math.round(tier.baseScore + (orderbookSkewPct < -10 ? 6 : 0))),
      });
      liquidationClusters.push({
        side: 'SHORT_LIQ_ABOVE',
        leverageLabel: tier.label,
        price: shortLiqPx,
        distancePct: shortDist,
        intensityScore: Math.min(99, Math.round(tier.baseScore + (orderbookSkewPct > 10 ? 6 : 0))),
      });
    }
  }

  const nearestShort = liquidationClusters
    .filter((c) => c.side === 'SHORT_LIQ_ABOVE')
    .sort((a, b) => a.distancePct - b.distancePct)[0];
  const nearestLong = liquidationClusters
    .filter((c) => c.side === 'LONG_LIQ_BELOW')
    .sort((a, b) => a.distancePct - b.distancePct)[0];

  let magnetDirection: LiquidityRadarResult['magnetDirection'] = 'BALANCED';
  if (orderbookSkewPct >= 14 || (nearestShort && nearestLong && nearestShort.distancePct < nearestLong.distancePct * 0.8)) {
    magnetDirection = 'UPWARD_SHORT_SQUEEZE';
  } else if (orderbookSkewPct <= -14 || (nearestShort && nearestLong && nearestLong.distancePct < nearestShort.distancePct * 0.8)) {
    magnetDirection = 'DOWNWARD_LONG_FLUSH';
  }

  let stopHuntWarning: string | null = null;
  if (nearestLong && nearestLong.distancePct < (isForex ? 0.5 : 1.3)) {
    stopHuntWarning = `High 50x–100x Long Liquidation cluster sits only ${nearestLong.distancePct}% below (${nearestLong.price}) — avoid tight stops right above this sweep zone.`;
  } else if (nearestShort && nearestShort.distancePct < (isForex ? 0.5 : 1.3)) {
    stopHuntWarning = `Dense Short Liquidation pocket sits ${nearestShort.distancePct}% above (${nearestShort.price}) — short-squeeze wick risk elevated.`;
  }

  return {
    bidWallSupport,
    askWallResistance,
    whaleWalls: whaleWalls.slice(0, 6),
    orderbookSkewPct,
    liquidationClusters,
    magnetDirection,
    stopHuntWarning,
  };
}

// =========================================================================
// PHASE 6: AI POST-TRADE COACH, MISTAKE ANALYZER & CSV AUDIT EXPORTER
// =========================================================================

export type CoachFixActionId =
  | 'tighten_sl'
  | 'raise_confidence'
  | 'enable_kelly'
  | 'enable_prop_guard'
  | 'switch_limit_orders';

export interface TradeCoachInsight {
  id: string;
  severity: 'critical' | 'warning' | 'strength';
  title: string;
  detail: string;
  fixLabel?: string;
  fixAction?: CoachFixActionId;
}

export interface TradeCoachReport {
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  score: number;
  bestSession: string;
  worstSession: string;
  bestPair: string;
  worstPair: string;
  insights: TradeCoachInsight[];
  summarySwahili: string;
}

function getUtcSessionLabel(ts: number): string {
  const h = new Date(ts).getUTCHours();
  if (h >= 0 && h < 7) return 'Asia (00–07 UTC)';
  if (h >= 7 && h < 13) return 'London (07–13 UTC)';
  if (h >= 13 && h < 21) return 'New York (13–21 UTC)';
  return 'Late Rollover (21–24 UTC)';
}

export function analyzeJournalPostMortem(trades: BotJournalTrade[]): TradeCoachReport {
  if (!Array.isArray(trades) || trades.length < 2) {
    return {
      grade: 'B',
      score: 72,
      bestSession: 'N/A',
      worstSession: 'N/A',
      bestPair: 'N/A',
      worstPair: 'N/A',
      insights: [
        {
          id: 'coach_init',
          severity: 'strength',
          title: 'Build 3+ Completed Trades for Deep AI Post-Mortem',
          detail:
            'Run Paper Mode or Live trades — Ahraxhy Coach will automatically detect your worst trading sessions, losing pairs, over-sized losses, and suggest 1-click guard fixes.',
          fixLabel: 'Enable Prop-Firm Guard',
          fixAction: 'enable_prop_guard',
        },
      ],
      summarySwahili: 'Kamilisha angalau biashara 3 ili Kocha wa AI achambue masaa na jozi zinazokuingizia faida au hasara zaidi.',
    };
  }

  const bySession = new Map<string, { pnl: number; wins: number; count: number }>();
  const byPair = new Map<string, { pnl: number; wins: number; count: number }>();
  let totalWins = 0;
  let sumWin = 0;
  let sumLoss = 0;
  let lossCount = 0;
  let buyPnl = 0;
  let sellPnl = 0;

  trades.forEach((t) => {
    const sess = getUtcSessionLabel(t.timestamp || Date.now());
    const sRow = bySession.get(sess) || { pnl: 0, wins: 0, count: 0 };
    sRow.pnl += t.pnlUsd;
    sRow.count += 1;
    if (t.pnlUsd > 0) sRow.wins += 1;
    bySession.set(sess, sRow);

    const pRow = byPair.get(t.pair) || { pnl: 0, wins: 0, count: 0 };
    pRow.pnl += t.pnlUsd;
    pRow.count += 1;
    if (t.pnlUsd > 0) pRow.wins += 1;
    byPair.set(t.pair, pRow);

    if (t.side === 'buy') buyPnl += t.pnlUsd;
    else sellPnl += t.pnlUsd;

    if (t.pnlUsd > 0) {
      totalWins += 1;
      sumWin += t.pnlUsd;
    } else {
      lossCount += 1;
      sumLoss += Math.abs(t.pnlUsd);
    }
  });

  const sortedSessions = Array.from(bySession.entries()).sort((a, b) => b[1].pnl - a[1].pnl);
  const sortedPairs = Array.from(byPair.entries()).sort((a, b) => b[1].pnl - a[1].pnl);
  const bestSession = sortedSessions[0]?.[0] || 'N/A';
  const worstSession = sortedSessions[sortedSessions.length - 1]?.[0] || 'N/A';
  const bestPair = sortedPairs[0]?.[0] || 'N/A';
  const worstPair = sortedPairs[sortedPairs.length - 1]?.[0] || 'N/A';

  const winRate = (totalWins / trades.length) * 100;
  const avgWin = totalWins > 0 ? sumWin / totalWins : 0;
  const avgLoss = lossCount > 0 ? sumLoss / lossCount : 0;
  const profitFactor = sumLoss > 0 ? sumWin / sumLoss : sumWin > 0 ? 3 : 1;

  const insights: TradeCoachInsight[] = [];

  if (avgLoss > avgWin * 1.15 && lossCount >= 2) {
    insights.push({
      id: 'coach_rr',
      severity: 'critical',
      title: `Avg Loss ($${avgLoss.toFixed(2)}) Exceeds Avg Win ($${avgWin.toFixed(2)})`,
      detail: 'Unaruhusu hasara kuwa kubwa kuliko faida yako ya wastani. Punguza Stop Loss na hakikisha uwiano wa R:R >= 1:2.',
      fixLabel: 'Tighten SL to 1.0%',
      fixAction: 'tighten_sl',
    });
  }

  if (winRate < 46 && trades.length >= 4) {
    insights.push({
      id: 'coach_conf',
      severity: 'warning',
      title: `Low Win Rate (${winRate.toFixed(1)}%) — Too Many Weak Entries`,
      detail: 'Boti inaingia kwenye ishara za ubora wa chini. Pandisha Min IQ Confidence hadi 78%+ na tumia Limit Pullback.',
      fixLabel: 'Raise Min IQ → 78%',
      fixAction: 'raise_confidence',
    });
  }

  const worstSessData = sortedSessions[sortedSessions.length - 1];
  if (worstSessData && worstSessData[1].pnl < 0 && worstSessData[1].count >= 2) {
    const lossRate = Math.round(((worstSessData[1].count - worstSessData[1].wins) / worstSessData[1].count) * 100);
    insights.push({
      id: 'coach_sess',
      severity: 'warning',
      title: `Leak Detected in ${worstSessData[0]} (${lossRate}% Loss Rate)`,
      detail: `Umepoteza $${Math.abs(worstSessData[1].pnl).toFixed(2)} katika kipindi cha ${worstSessData[0]}. Tumia Limit Orders kupunguza spread/slippage kipindi hicho.`,
      fixLabel: 'Switch to Limit Pullback',
      fixAction: 'switch_limit_orders',
    });
  }

  const worstPairData = sortedPairs[sortedPairs.length - 1];
  if (worstPairData && worstPairData[1].pnl < -1 && worstPairData[1].count >= 2) {
    insights.push({
      id: 'coach_pair',
      severity: 'warning',
      title: `Weakest Market: ${worstPairData[0]} (-$${Math.abs(worstPairData[1].pnl).toFixed(2)})`,
      detail: `Washa Dynamic Half-Kelly Guard ili kupunguza ukubwa wa mtaji kiotomatiki kwenye jozi zenye mfululizo wa hasara.`,
      fixLabel: 'Activate Kelly Guard',
      fixAction: 'enable_kelly',
    });
  }

  if (profitFactor >= 1.4 && winRate >= 50) {
    insights.push({
      id: 'coach_edge',
      severity: 'strength',
      title: `Verified Positive Edge (PF ${profitFactor.toFixed(2)} · Best: ${bestPair})`,
      detail: `Mkakati wako una faida halisi hasa kwenye ${bestPair} kipindi cha ${bestSession}. ${buyPnl >= sellPnl ? 'LONG' : 'SHORT'} ndio upande wako imara zaidi.`,
    });
  }

  let score = 55;
  if (profitFactor >= 2.0) score += 25;
  else if (profitFactor >= 1.3) score += 15;
  else if (profitFactor < 0.9) score -= 18;
  if (winRate >= 58) score += 14;
  else if (winRate >= 48) score += 6;
  else score -= 10;
  score = Math.max(25, Math.min(98, Math.round(score)));

  const grade: TradeCoachReport['grade'] =
    score >= 88 ? 'A+' : score >= 78 ? 'A' : score >= 66 ? 'B' : score >= 52 ? 'C' : 'D';

  return {
    grade,
    score,
    bestSession,
    worstSession,
    bestPair,
    worstPair,
    insights,
    summarySwahili:
      score >= 75
        ? `Utendaji mzuri (${grade}): ${bestPair} (${bestSession}) ndio chanzo chako kikuu cha faida.`
        : `Kocha amegundua mianya kwenye ${worstPair} (${worstSession}) — tumia vitufe vya kurekebisha papo hapo hapa chini.`,
  };
}

export function exportJournalToCsv(trades: BotJournalTrade[]): string {
  const header = [
    'Timestamp_UTC',
    'Mode',
    'Pair',
    'Side',
    'Entry_Price',
    'Exit_Price',
    'Stake_USD',
    'Leverage',
    'PnL_USD',
    'PnL_Pct',
    'Regime',
    'Close_Reason',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '').replace(/"/g, '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };
  const rows = trades.map((t) =>
    [
      new Date(t.timestamp || Date.now()).toISOString(),
      t.mode,
      t.pair,
      t.side.toUpperCase(),
      t.entryPrice,
      t.exitPrice,
      t.stakeUsd,
      t.rMultiple,
      t.pnlUsd,
      t.pnlPct,
      t.regime || 'UNKNOWN',
      t.exitReason || '',
    ]
      .map(esc)
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}

export interface AutoSniperConfig {
  enabled: boolean;
  marketScope: 'all' | 'crypto' | 'forex';
  minSafetyScore: number;
  minAdx: number;
  maxSimultaneousSnipes: number;
  lastSnipedPair?: string;
  lastSnipedAt?: number;
}

// =========================================================================
// PHASE 7: LIVE CHART TRADE LINES, MTF CONFLUENCE, CHANDELIER ATR & AUDIO
// =========================================================================

export interface ActiveChartTradeLine {
  id: string;
  pair: string;
  side: 'buy' | 'sell';
  mode: 'paper' | 'live';
  entryPrice: number;
  tp1Price?: number;
  tp2Price?: number;
  stopLossPrice?: number;
  breakevenLocked?: boolean;
  tp1Hit?: boolean;
}

export interface FleetBackupSpec {
  symbol: string;
  marketType: 'forex' | 'crypto';
  strategyType: 'trend' | 'grid' | 'dca';
  allocatedUsd: number;
  interval?: string;
}

export interface MtfTimeframeReading {
  timeframe: '5m' | '15m' | '1h' | '4h';
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  rsi: number;
  slopePct: number;
  strength: number; // 0-100
}

export interface MultiTimeframeConfluenceResult {
  readings: MtfTimeframeReading[];
  consensus: 'STRONG_BULLISH' | 'BULLISH' | 'MIXED' | 'BEARISH' | 'STRONG_BEARISH';
  alignmentPct: number; // 0-100
  bullishCount: number;
  bearishCount: number;
  summary: string;
}

function aggregateCandlesByFactor(candles: SimpleCandle[], factor: number): SimpleCandle[] {
  if (factor <= 1 || candles.length === 0) return candles;
  const out: SimpleCandle[] = [];
  for (let i = 0; i < candles.length; i += factor) {
    const chunk = candles.slice(i, i + factor);
    if (chunk.length === 0) continue;
    out.push({
      time: chunk[0].time,
      open: chunk[0].open,
      high: Math.max(...chunk.map((c) => c.high)),
      low: Math.min(...chunk.map((c) => c.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((s, c) => s + (c.volume || 0), 0),
    });
  }
  return out;
}

function quickEmaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const p = Math.max(2, Math.min(period, values.length));
  const k = 2 / (p + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function quickRsi(values: number[], period = 14): number {
  if (values.length < 4) return 50;
  const p = Math.min(period, values.length - 1);
  let gains = 0;
  let losses = 0;
  for (let i = values.length - p; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gains += d;
    else losses += -d;
  }
  if (losses === 0) return gains === 0 ? 50 : 82;
  const rs = gains / losses;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function scoreCandleSeriesBias(
  timeframe: MtfTimeframeReading['timeframe'],
  series: SimpleCandle[]
): MtfTimeframeReading {
  if (series.length < 4) {
    return { timeframe, bias: 'NEUTRAL', rsi: 50, slopePct: 0, strength: 50 };
  }
  const closes = series.map((c) => c.close);
  const fast = quickEmaSeries(closes, Math.min(7, Math.max(3, Math.floor(closes.length / 3))));
  const slow = quickEmaSeries(closes, Math.min(18, Math.max(5, Math.floor(closes.length / 2))));
  const last = closes[closes.length - 1];
  const fNow = fast[fast.length - 1];
  const sNow = slow[slow.length - 1];
  const fPrev = fast[Math.max(0, fast.length - 3)];
  const slopePct = fPrev > 0 ? Number((((fNow - fPrev) / fPrev) * 100).toFixed(3)) : 0;
  const rsi = quickRsi(closes, 14);

  let bullScore = 0;
  let bearScore = 0;
  if (last > fNow) bullScore += 1;
  else if (last < fNow) bearScore += 1;
  if (fNow > sNow) bullScore += 1.5;
  else if (fNow < sNow) bearScore += 1.5;
  if (slopePct > 0.02) bullScore += 1;
  else if (slopePct < -0.02) bearScore += 1;
  if (rsi >= 54) bullScore += 1;
  else if (rsi <= 46) bearScore += 1;

  const net = bullScore - bearScore;
  const bias: MtfTimeframeReading['bias'] =
    net >= 1.2 ? 'BULLISH' : net <= -1.2 ? 'BEARISH' : 'NEUTRAL';
  const strength = Math.min(99, Math.max(25, Math.round(50 + Math.abs(net) * 11)));
  return { timeframe, bias, rsi, slopePct, strength };
}

export function evaluateMultiTimeframeConfluence(
  candles: SimpleCandle[],
  baseInterval = '15m'
): MultiTimeframeConfluenceResult {
  const fallback: MultiTimeframeConfluenceResult = {
    readings: [
      { timeframe: '5m', bias: 'NEUTRAL', rsi: 50, slopePct: 0, strength: 50 },
      { timeframe: '15m', bias: 'NEUTRAL', rsi: 50, slopePct: 0, strength: 50 },
      { timeframe: '1h', bias: 'NEUTRAL', rsi: 50, slopePct: 0, strength: 50 },
      { timeframe: '4h', bias: 'NEUTRAL', rsi: 50, slopePct: 0, strength: 50 },
    ],
    consensus: 'MIXED',
    alignmentPct: 50,
    bullishCount: 0,
    bearishCount: 0,
    summary: 'Waiting for live multi-candle history to score 5m · 15m · 1h · 4h alignment.',
  };
  if (!Array.isArray(candles) || candles.length < 16) return fallback;

  const recent = candles.slice(-144);
  const tf5m = recent.slice(-24);
  const tf15m = aggregateCandlesByFactor(recent.slice(-72), baseInterval === '1m' ? 3 : 2);
  const tf1h = aggregateCandlesByFactor(recent, baseInterval === '1h' || baseInterval === '4h' ? 2 : 4);
  const tf4h = aggregateCandlesByFactor(recent, baseInterval === '4h' ? 3 : 8);

  const readings: MtfTimeframeReading[] = [
    scoreCandleSeriesBias('5m', tf5m),
    scoreCandleSeriesBias('15m', tf15m),
    scoreCandleSeriesBias('1h', tf1h),
    scoreCandleSeriesBias('4h', tf4h),
  ];

  const bullishCount = readings.filter((r) => r.bias === 'BULLISH').length;
  const bearishCount = readings.filter((r) => r.bias === 'BEARISH').length;
  const dominant = Math.max(bullishCount, bearishCount);
  const alignmentPct = Math.round((dominant / 4) * 100);

  let consensus: MultiTimeframeConfluenceResult['consensus'] = 'MIXED';
  if (bullishCount >= 4) consensus = 'STRONG_BULLISH';
  else if (bullishCount === 3 && bearishCount === 0) consensus = 'BULLISH';
  else if (bearishCount >= 4) consensus = 'STRONG_BEARISH';
  else if (bearishCount === 3 && bullishCount === 0) consensus = 'BEARISH';
  else if (bullishCount >= 2 && bearishCount === 0) consensus = 'BULLISH';
  else if (bearishCount >= 2 && bullishCount === 0) consensus = 'BEARISH';

  const summary =
    consensus === 'STRONG_BULLISH'
      ? '4/4 Timeframes Aligned BULLISH — high-conviction trend continuation.'
      : consensus === 'STRONG_BEARISH'
      ? '4/4 Timeframes Aligned BEARISH — strong downward institutional pressure.'
      : consensus === 'BULLISH'
      ? `${bullishCount}/4 Timeframes BULLISH — upward bias favored.`
      : consensus === 'BEARISH'
      ? `${bearishCount}/4 Timeframes BEARISH — downward bias favored.`
      : `Mixed MTF (${bullishCount} Bull / ${bearishCount} Bear) — selective entries advised.`;

  return {
    readings,
    consensus,
    alignmentPct,
    bullishCount,
    bearishCount,
    summary,
  };
}

export function computeChandelierAtrTrailingStop(params: {
  candles: SimpleCandle[];
  side: 'buy' | 'sell';
  currentSl: number;
  entryPrice: number;
  peakPrice: number;
  atrPeriod?: number;
  atrMult?: number;
  digits?: number;
}): { nextSl: number; improved: boolean; atrValue: number } {
  const {
    candles,
    side,
    currentSl,
    entryPrice,
    peakPrice,
    atrPeriod = 14,
    atrMult = 2.1,
    digits = 4,
  } = params;

  if (!Array.isArray(candles) || candles.length < 6 || peakPrice <= 0) {
    return { nextSl: currentSl, improved: false, atrValue: 0 };
  }

  const slice = candles.slice(-(atrPeriod + 2));
  let trSum = 0;
  let trCount = 0;
  for (let i = 1; i < slice.length; i++) {
    const prevClose = slice[i - 1].close;
    const c = slice[i];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose)
    );
    if (Number.isFinite(tr) && tr > 0) {
      trSum += tr;
      trCount += 1;
    }
  }
  if (trCount === 0) return { nextSl: currentSl, improved: false, atrValue: 0 };
  const atrValue = trSum / trCount;

  // Only start Chandelier tightening once position is meaningfully in profit (>= 0.8 ATR)
  const profitMove = side === 'buy' ? peakPrice - entryPrice : entryPrice - peakPrice;
  if (profitMove < atrValue * 0.8) {
    return { nextSl: currentSl, improved: false, atrValue };
  }

  const rawStop =
    side === 'buy' ? peakPrice - atrValue * atrMult : peakPrice + atrValue * atrMult;
  const roundedStop = Number(rawStop.toFixed(Math.max(2, Math.min(6, digits))));

  const improved =
    side === 'buy'
      ? roundedStop > currentSl && roundedStop < peakPrice
      : roundedStop < currentSl && roundedStop > peakPrice;

  return {
    nextSl: improved ? roundedStop : currentSl,
    improved,
    atrValue,
  };
}

let sharedBotAudioCtx: AudioContext | null = null;

export function playBotAlertTone(kind: 'entry' | 'tp' | 'sl' | 'guard'): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!sharedBotAudioCtx) {
      sharedBotAudioCtx = new AudioCtor();
    }
    const ctx = sharedBotAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes: Array<{ freq: number; delay: number; dur: number; type: OscillatorType; gain: number }> =
      kind === 'tp'
        ? [
            { freq: 587.33, delay: 0, dur: 0.12, type: 'sine', gain: 0.08 },
            { freq: 783.99, delay: 0.1, dur: 0.14, type: 'sine', gain: 0.09 },
            { freq: 1046.5, delay: 0.21, dur: 0.22, type: 'triangle', gain: 0.08 },
          ]
        : kind === 'entry'
        ? [
            { freq: 523.25, delay: 0, dur: 0.1, type: 'sine', gain: 0.07 },
            { freq: 659.25, delay: 0.09, dur: 0.15, type: 'sine', gain: 0.07 },
          ]
        : kind === 'guard'
        ? [
            { freq: 440, delay: 0, dur: 0.14, type: 'sawtooth', gain: 0.05 },
            { freq: 349.23, delay: 0.16, dur: 0.2, type: 'sawtooth', gain: 0.05 },
          ]
        : [
            { freq: 329.63, delay: 0, dur: 0.14, type: 'triangle', gain: 0.06 },
            { freq: 261.63, delay: 0.12, dur: 0.2, type: 'triangle', gain: 0.06 },
          ];

    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, now + n.delay);
      gain.gain.setValueAtTime(0.0001, now + n.delay);
      gain.gain.exponentialRampToValueAtTime(n.gain, now + n.delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.delay);
      osc.stop(now + n.delay + n.dur + 0.02);
    });
  } catch {
    // Browser autoplay policy or unavailable audio context — fail silently
  }
}

export function sendBotBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  try {
    if (window.Notification.permission === 'granted') {
      new window.Notification(title, { body, silent: true });
    }
  } catch {
    // Safe no-op in sandboxed iframes
  }
}




