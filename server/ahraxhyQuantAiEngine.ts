import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { realtimeMarketStream } from './ahraxhyInstitutionalCore.ts';
import {
  cancelAllOpenBrokerOrders,
  deleteLiveConnector,
  dispatchLiveOrderToBrokerOrExchange,
  listPublicLiveConnectors,
  reconcileBrokerPositionsAndMargin,
  retestLiveConnector,
  saveAndVerifyLiveConnector,
  type BrokerMarginReconciliationResult,
  type LiveConnectorVenue,
} from './ahraxhyLiveBridge.ts';
import { registerAhraxhyCouncilControlHooks } from './aiCouncilHardeningCore.ts';
import {
  checkEconomicNewsBlackout,
  computeAdaptiveMetaLearnerSignal,
  dispatchEmergencyAlert,
  estimateDynamicSlippageBps,
  evaluateLiveCorrelationGuard,
  getEncryptionHardeningStatus,
  getIdempotencyLedgerStats,
  getMevProtectedRpcUrl,
  getRecentEmergencyAlerts,
  getUserBotIsolationRecord,
  getWsLiveMarkPrice,
  getWsStreamStatus,
  listIsolatedUsersCount,
  readAtomicJsonSafe,
  runInstitutionalWalkForwardAndMonteCarlo,
  startLiveMarkWebSocketStream,
  updateUserBotIsolationRecord,
  writeAtomicJsonSafe,
} from './ahraxhyReliabilityCore.ts';

export interface QuantAuthHooks {
  verifyFirebaseAdminIdToken?: (
    idToken: string | undefined
  ) => Promise<{ ok: boolean; email?: string; uid?: string }>;
  verifyFirebaseUserIdToken?: (
    idToken: string | undefined
  ) => Promise<{ ok: boolean; email?: string; uid?: string; isFounderAdmin?: boolean }>;
  verifyBotSessionToken?: (
    req: Request
  ) => { sub: string; plan: string; tier: string } | null;
}

// ============================================================================
// AHRAXHY QUANT AI — INSTITUTIONAL MULTI-MARKET AUTONOMOUS TRADING ENGINE
// Supports:
//   1) Forex & Metals (MT4 / MT5 Native EA Bridge + Live Market Feed)
//   2) On-Chain DEX Intelligence (ETH, BSC, Base, Arbitrum, Polygon, Solana)
//   3) Mandatory Independent Unified Risk Engine (Zero Martingale / Zero Bypass)
//   4) Real Historical Backtester + Walk-Forward OOS + Monte Carlo Validation
// ============================================================================

export type QuantMarketType = 'forex' | 'onchain';
export type QuantExecutionMode = 'demo' | 'paper' | 'manual_approval' | 'auto_paper' | 'live';
export type MarketRegime = 'TRENDING_UP' | 'TRENDING_DOWN' | 'RANGING' | 'HIGH_VOLATILITY';

export interface QuantCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface QuantStrategySpec {
  id: string;
  name: string;
  category: 'forex' | 'onchain' | 'multi';
  enabled: boolean;
  riskWeightPct: number;
  suitableRegimes: MarketRegime[];
  entrySummary: string;
  exitSummary: string;
  maxRiskPerTradePct: number;
  minRewardRisk: number;
  lastValidatedAt: number | null;
  lastOosWinRatePct: number | null;
  lastOosProfitFactor: number | null;
  liveEligible: boolean;
}

export interface UnifiedRiskConfig {
  riskPerTradePct: number; // Conservative default: 0.5%
  maxDailyLossPct: number; // Default: 3.0%
  maxPortfolioDrawdownPct: number; // Default: 8.0%
  maxOpenPositions: number; // Default: 3
  maxCorrelatedExposure: number; // Default: 2
  maxLeverage: number; // Default: 10 (Forex/Metals conservative)
  maxSpreadBps: number; // Default: 18 bps
  maxSlippageBps: number; // Default: 25 bps
  minRewardRisk: number; // Default: 1.5
  duplicateCooldownSec: number; // Default: 180s
  requireHardStopLoss: boolean; // Always true
  forbidMartingaleGrid: boolean; // Always true
}

export interface ConnectedEaTerminal {
  id: string;
  platform: 'MT4' | 'MT5';
  account: string;
  broker: string;
  symbol: string;
  equity: number;
  balance: number;
  openPositions: number;
  spreadPoints: number;
  killSwitch: boolean;
  lastSeenAt: number;
}

export interface QuantProposal {
  id: string;
  createdAt: number;
  market: QuantMarketType;
  symbol: string;
  timeframe: string;
  strategyId: string;
  strategyName: string;
  action: 'BUY' | 'SELL' | 'NO_TRADE';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  rewardRisk: number;
  positionSizeUnits: number;
  riskUsd: number;
  expectedCostBps: number;
  confidenceScore: number;
  regime: MarketRegime;
  explanation: string[];
  riskApproved: boolean;
  riskChecks: Array<{ rule: string; passed: boolean; detail: string }>;
  status: 'PENDING_APPROVAL' | 'EXECUTED' | 'REJECTED_RISK' | 'CANCELLED';
}

export interface QuantPosition {
  id: string;
  market: QuantMarketType;
  venue: string; // MT4 / MT5 / Paper / Base DEX / etc.
  symbol: string;
  strategyId: string;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  units: number;
  riskUsd: number;
  unrealizedPnlUsd: number;
  realizedPnlUsd: number;
  mode: QuantExecutionMode;
  status: 'OPEN' | 'CLOSED';
  openedAt: number;
  closedAt?: number;
  closeReason?: string;
  externalOrderId?: string;
  breakevenLocked?: boolean;
  trailingSlActive?: boolean;
}

export interface PendingEaOrder {
  dispatchId: string;
  symbol: string;
  action: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskPct: number;
  strategyId: string;
  strategyName: string;
  confidenceScore: number;
  status: 'QUEUED' | 'DELIVERED_TO_EA' | 'FILLED_ON_MT' | 'EXPIRED';
  createdAt: number;
  expiresAt: number;
  brokerTicket?: string;
  terminalId?: string;
}

export interface PendingDexSwapTicket {
  ticketId: string;
  symbol: string;
  action: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  notionalUsd: number;
  strategyName: string;
  confidenceScore: number;
  status: 'AWAITING_WALLET_SIGN' | 'BROADCAST_CONFIRMED' | 'CANCELLED';
  txHash?: string;
  mevProtectedRpc?: string;
  mevProvider?: string;
  createdAt: number;
}

export interface QuantAuditEntry {
  id: string;
  timestamp: number;
  severity: 'info' | 'warn' | 'critical';
  category: 'AI_DECISION' | 'RISK_ENGINE' | 'EXECUTION' | 'EA_BRIDGE' | 'ADMIN' | 'SECURITY';
  symbol?: string;
  summary: string;
  detail?: string;
}

interface QuantEngineState {
  modelVersion: string;
  modelValidated: boolean;
  driftStatus: 'NOMINAL' | 'ELEVATED' | 'RETRAIN_REQUIRED';
  forexEngineEnabled: boolean;
  onchainEngineEnabled: boolean;
  liveTradingEnabled: boolean; // MUST default to false
  autonomousBotRunning: boolean;
  autoScansCompleted: number;
  lastAutoScanAt: number | null;
  executionMode: QuantExecutionMode;
  killSwitchActive: boolean;
  killSwitchReason: string;
  forexEquityUsd: number;
  onchainPortfolioUsd: number;
  peakEquityUsd: number;
  dailyStartEquityUsd: number;
  dailyDateKey: string;
  realizedPnlUsd: number;
  riskConfig: UnifiedRiskConfig;
  strategies: QuantStrategySpec[];
  connectedTerminals: ConnectedEaTerminal[];
  pendingEaOrders: PendingEaOrder[];
  pendingDexTickets: PendingDexSwapTicket[];
  proposals: QuantProposal[];
  positions: QuantPosition[];
  auditLogs: QuantAuditEntry[];
  recentOrderKeys: Record<string, number>;
}

const DATA_DIR = path.resolve(process.cwd(), 'server', '.data');
const STATE_FILE = path.join(DATA_DIR, 'ahraxhy_quant_ai_state.json');

const EA_BASE_DIR = path.resolve(process.cwd(), 'ea');
const FALLBACK_BRIDGE_SECRET = randomBytes(24).toString('hex');

const SUPPORTED_FOREX_SYMBOLS: Record<
  string,
  { yahoo: string; display: string; digits: number; pipSize: number; corrGroup: string; spreadBps: number }
> = {
  EURUSD: { yahoo: 'EURUSD=X', display: 'EUR/USD', digits: 5, pipSize: 0.0001, corrGroup: 'USD_MAJOR', spreadBps: 1.5 },
  GBPUSD: { yahoo: 'GBPUSD=X', display: 'GBP/USD', digits: 5, pipSize: 0.0001, corrGroup: 'USD_MAJOR', spreadBps: 2.0 },
  USDJPY: { yahoo: 'USDJPY=X', display: 'USD/JPY', digits: 3, pipSize: 0.01, corrGroup: 'JPY_CROSS', spreadBps: 1.8 },
  USDCHF: { yahoo: 'USDCHF=X', display: 'USD/CHF', digits: 5, pipSize: 0.0001, corrGroup: 'USD_MAJOR', spreadBps: 2.2 },
  AUDUSD: { yahoo: 'AUDUSD=X', display: 'AUD/USD', digits: 5, pipSize: 0.0001, corrGroup: 'COMMOD_FX', spreadBps: 2.2 },
  USDCAD: { yahoo: 'USDCAD=X', display: 'USD/CAD', digits: 5, pipSize: 0.0001, corrGroup: 'COMMOD_FX', spreadBps: 2.4 },
  NZDUSD: { yahoo: 'NZDUSD=X', display: 'NZD/USD', digits: 5, pipSize: 0.0001, corrGroup: 'COMMOD_FX', spreadBps: 2.8 },
  XAUUSD: { yahoo: 'GC=F', display: 'XAU/USD (Gold)', digits: 2, pipSize: 0.1, corrGroup: 'METALS', spreadBps: 4.5 },
  XAGUSD: { yahoo: 'SI=F', display: 'XAG/USD (Silver)', digits: 3, pipSize: 0.01, corrGroup: 'METALS', spreadBps: 6.5 },
};

const SUPPORTED_CRYPTO_SYMBOLS: Record<
  string,
  { binance: string; display: string; digits: number; corrGroup: string; spreadBps: number }
> = {
  BTCUSDT: { binance: 'BTCUSDT', display: 'BTC/USDT', digits: 2, corrGroup: 'CRYPTO_MAJ', spreadBps: 3.0 },
  ETHUSDT: { binance: 'ETHUSDT', display: 'ETH/USDT', digits: 2, corrGroup: 'CRYPTO_MAJ', spreadBps: 3.5 },
  SOLUSDT: { binance: 'SOLUSDT', display: 'SOL/USDT', digits: 2, corrGroup: 'CRYPTO_ALT', spreadBps: 5.0 },
  BNBUSDT: { binance: 'BNBUSDT', display: 'BNB/USDT', digits: 2, corrGroup: 'CRYPTO_ALT', spreadBps: 4.5 },
  ARBUSDT: { binance: 'ARBUSDT', display: 'ARB/USDT', digits: 4, corrGroup: 'CRYPTO_L2', spreadBps: 7.0 },
  POLUSDT: { binance: 'POLUSDT', display: 'POL/USDT', digits: 4, corrGroup: 'CRYPTO_L2', spreadBps: 7.5 },
};

const ONCHAIN_CHAINS: Record<string, { dexChain: string; goplusChainId: string; name: string; isSolana?: boolean }> = {
  ethereum: { dexChain: 'ethereum', goplusChainId: '1', name: 'Ethereum' },
  bsc: { dexChain: 'bsc', goplusChainId: '56', name: 'BNB Smart Chain' },
  base: { dexChain: 'base', goplusChainId: '8453', name: 'Base' },
  arbitrum: { dexChain: 'arbitrum', goplusChainId: '42161', name: 'Arbitrum' },
  polygon: { dexChain: 'polygon', goplusChainId: '137', name: 'Polygon' },
  solana: { dexChain: 'solana', goplusChainId: 'solana', name: 'Solana', isSolana: true },
};

function createDefaultStrategies(): QuantStrategySpec[] {
  return [
    {
      id: 'ai_trend_following',
      name: '1. AI Trend Following',
      category: 'multi',
      enabled: true,
      riskWeightPct: 20,
      suitableRegimes: ['TRENDING_UP', 'TRENDING_DOWN'],
      entrySummary: 'EMA 20/50/200 aligned + positive slope + RSI pullback confirmation (48–68)',
      exitSummary: 'Hard ATR(1.6×) SL, ATR(3.2×) TP, 50% partial TP1 + Break-Even + Trailing Stop',
      maxRiskPerTradePct: 0.5,
      minRewardRisk: 1.8,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'smart_scalping',
      name: '2. Smart Gold & FX Scalping',
      category: 'forex',
      enabled: true,
      riskWeightPct: 15,
      suitableRegimes: ['TRENDING_UP', 'TRENDING_DOWN'],
      entrySummary: 'M5/M15 EMA9/21 micro-impulse + spread < 25% ATR + London/NY liquidity window',
      exitSummary: 'Tight ATR(1.3×) SL, ATR(2.3×) TP, fast break-even lock (Zero Martingale)',
      maxRiskPerTradePct: 0.5,
      minRewardRisk: 1.6,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'breakout_trading',
      name: '3. Volatility Breakout',
      category: 'multi',
      enabled: true,
      riskWeightPct: 12,
      suitableRegimes: ['TRENDING_UP', 'TRENDING_DOWN', 'HIGH_VOLATILITY'],
      entrySummary: 'Close breaks 20-bar Donchian high/low with expanding ATR & volume confirmation',
      exitSummary: 'Opposite range midpoint / ATR(1.8×) SL and ATR(3.6×) TP',
      maxRiskPerTradePct: 0.5,
      minRewardRisk: 1.8,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'mean_reversion',
      name: '4. Statistical Mean Reversion',
      category: 'multi',
      enabled: true,
      riskWeightPct: 10,
      suitableRegimes: ['RANGING'],
      entrySummary: 'Ranging regime only + Bollinger 2σ touch + Z-Score |z| ≥ 1.8 + RSI extreme',
      exitSummary: 'Target Bollinger Midline (EMA20) with strict Hard Stop outside 2.8σ band',
      maxRiskPerTradePct: 0.4,
      minRewardRisk: 1.5,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'momentum_trading',
      name: '5. Momentum Acceleration',
      category: 'multi',
      enabled: true,
      riskWeightPct: 10,
      suitableRegimes: ['TRENDING_UP', 'TRENDING_DOWN'],
      entrySummary: 'ROC(10) directional thrust + RSI momentum breakout + higher-timeframe alignment',
      exitSummary: 'ATR(1.5×) Hard SL and momentum exhaustion / ATR(3.0×) TP',
      maxRiskPerTradePct: 0.5,
      minRewardRisk: 1.8,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'statistical_arbitrage',
      name: '6. Statistical Arbitrage',
      category: 'multi',
      enabled: false,
      riskWeightPct: 8,
      suitableRegimes: ['RANGING'],
      entrySummary: 'Spread Z-Score divergence > 2.0 on historically cointegrated pair baskets',
      exitSummary: 'Mean-reversion exit at Z=0.2 or hard stop at Z=3.2 after fees & funding',
      maxRiskPerTradePct: 0.4,
      minRewardRisk: 1.5,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'cross_market_arbitrage',
      name: '7. Cross-Market Basis Arbitrage',
      category: 'multi',
      enabled: false,
      riskWeightPct: 5,
      suitableRegimes: ['RANGING', 'HIGH_VOLATILITY'],
      entrySummary: 'Net basis > total fees + slippage + latency buffer across CEX/DEX/FX feeds',
      exitSummary: 'Atomic leg convergence or hard timeout hedge (never assumes risk-free profit)',
      maxRiskPerTradePct: 0.35,
      minRewardRisk: 1.5,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'forex_correlation',
      name: '8. Forex Correlation Matrix',
      category: 'forex',
      enabled: true,
      riskWeightPct: 5,
      suitableRegimes: ['TRENDING_UP', 'TRENDING_DOWN'],
      entrySummary: 'Cross-confirms EURUSD vs inverse USDCHF & XAUUSD vs XAGUSD momentum',
      exitSummary: 'Blocks conflicting trades & scales only when basket correlation agrees',
      maxRiskPerTradePct: 0.5,
      minRewardRisk: 1.6,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'onchain_dex_arbitrage',
      name: '9. On-Chain DEX Arbitrage',
      category: 'onchain',
      enabled: true,
      riskWeightPct: 5,
      suitableRegimes: ['RANGING', 'HIGH_VOLATILITY'],
      entrySummary: 'Scans live multi-pool DEX spread > (2× swap fee + gas + price impact + MEV buffer)',
      exitSummary: 'Simulated transaction preview before wallet signature; rejects negative net EV',
      maxRiskPerTradePct: 0.35,
      minRewardRisk: 1.5,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'liquidity_trading',
      name: '10. Liquidity Sweep & Orderflow',
      category: 'multi',
      enabled: true,
      riskWeightPct: 5,
      suitableRegimes: ['RANGING', 'TRENDING_UP', 'TRENDING_DOWN'],
      entrySummary: 'Detects swing high/low liquidity sweep with rapid rejection wick & volume surge',
      exitSummary: 'Hard SL beyond sweep wick + opposite liquidity target (min 1:2 R:R)',
      maxRiskPerTradePct: 0.5,
      minRewardRisk: 2.0,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'market_making_research',
      name: '11. Market-Making Research Module',
      category: 'onchain',
      enabled: false,
      riskWeightPct: 0,
      suitableRegimes: ['RANGING'],
      entrySummary: 'Avellaneda-Stoikov inventory-skew quote research (strictly Paper/Research mode)',
      exitSummary: 'Hard inventory cap & volatility pause when adverse selection rises',
      maxRiskPerTradePct: 0.25,
      minRewardRisk: 1.5,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
    {
      id: 'multi_strategy_portfolio',
      name: '12. Multi-Strategy Portfolio Allocator',
      category: 'multi',
      enabled: true,
      riskWeightPct: 5,
      suitableRegimes: ['TRENDING_UP', 'TRENDING_DOWN', 'RANGING', 'HIGH_VOLATILITY'],
      entrySummary: 'Selects highest-scoring validated strategy matching current live market regime',
      exitSummary: 'Enforces unified portfolio drawdown, correlation caps & strategy de-allocation on drift',
      maxRiskPerTradePct: 0.5,
      minRewardRisk: 1.6,
      lastValidatedAt: null,
      lastOosWinRatePct: null,
      lastOosProfitFactor: null,
      liveEligible: false,
    },
  ];
}

function createInitialState(): QuantEngineState {
  const today = new Date().toISOString().slice(0, 10);
  return {
    modelVersion: 'quant-brain-2.1.0',
    modelValidated: false,
    driftStatus: 'NOMINAL',
    forexEngineEnabled: true,
    onchainEngineEnabled: true,
    liveTradingEnabled: false, // Conservative default: disabled until explicitly authorized by owner
    autonomousBotRunning: true,
    autoScansCompleted: 0,
    lastAutoScanAt: null,
    executionMode: 'paper',
    killSwitchActive: false,
    killSwitchReason: '',
    forexEquityUsd: 10000,
    onchainPortfolioUsd: 2500,
    peakEquityUsd: 12500,
    dailyStartEquityUsd: 12500,
    dailyDateKey: today,
    realizedPnlUsd: 0,
    riskConfig: {
      riskPerTradePct: 0.5,
      maxDailyLossPct: 3.0,
      maxPortfolioDrawdownPct: 8.0,
      maxOpenPositions: 3,
      maxCorrelatedExposure: 2,
      maxLeverage: 10,
      maxSpreadBps: 18,
      maxSlippageBps: 25,
      minRewardRisk: 1.5,
      duplicateCooldownSec: 180,
      requireHardStopLoss: true,
      forbidMartingaleGrid: true,
    },
    strategies: createDefaultStrategies(),
    connectedTerminals: [],
    pendingEaOrders: [],
    pendingDexTickets: [],
    proposals: [],
    positions: [],
    auditLogs: [
      {
        id: `aud-boot-${Date.now()}`,
        timestamp: Date.now(),
        severity: 'info',
        category: 'RISK_ENGINE',
        summary: 'AHRAXHY QUANT AI initialized in Paper Mode with conservative Risk Engine limits (0.5% risk/trade, 3% daily loss, 8% max DD, Live disabled).',
      },
    ],
    recentOrderKeys: {},
  };
}

let quantState: QuantEngineState = loadQuantState();

function loadQuantState(): QuantEngineState {
  const base = createInitialState();
  const parsed = readAtomicJsonSafe<Partial<QuantEngineState> | null>(STATE_FILE, null);
  if (parsed && typeof parsed === 'object') {
    return {
      ...base,
      ...parsed,
      autonomousBotRunning: typeof parsed.autonomousBotRunning === 'boolean' ? parsed.autonomousBotRunning : true,
      autoScansCompleted: Number(parsed.autoScansCompleted || 0),
      lastAutoScanAt: parsed.lastAutoScanAt ?? null,
      riskConfig: {
        ...base.riskConfig,
        ...(parsed.riskConfig || {}),
        requireHardStopLoss: true,
        forbidMartingaleGrid: true,
      },
      strategies:
        Array.isArray(parsed.strategies) && parsed.strategies.length === 12
          ? parsed.strategies
          : base.strategies,
      connectedTerminals: Array.isArray(parsed.connectedTerminals) ? parsed.connectedTerminals : [],
      pendingEaOrders: Array.isArray(parsed.pendingEaOrders) ? parsed.pendingEaOrders.slice(0, 30) : [],
      pendingDexTickets: Array.isArray(parsed.pendingDexTickets) ? parsed.pendingDexTickets.slice(0, 30) : [],
      proposals: Array.isArray(parsed.proposals) ? parsed.proposals.slice(0, 50) : [],
      positions: Array.isArray(parsed.positions) ? parsed.positions.slice(0, 100) : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs.slice(0, 120) : base.auditLogs,
      recentOrderKeys: parsed.recentOrderKeys || {},
    };
  }
  return base;
}

function saveQuantState(): void {
  writeAtomicJsonSafe(STATE_FILE, quantState);
}

function appendAudit(
  severity: QuantAuditEntry['severity'],
  category: QuantAuditEntry['category'],
  summary: string,
  symbol?: string,
  detail?: string
): void {
  quantState.auditLogs.unshift({
    id: `aud-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
    timestamp: Date.now(),
    severity,
    category,
    symbol,
    summary,
    detail,
  });
  quantState.auditLogs = quantState.auditLogs.slice(0, 120);
}

function rollDailyEquityIfNeeded(): void {
  const today = new Date().toISOString().slice(0, 10);
  const totalEq = quantState.forexEquityUsd + quantState.onchainPortfolioUsd;
  if (totalEq > quantState.peakEquityUsd) {
    quantState.peakEquityUsd = totalEq;
  }
  if (quantState.dailyDateKey !== today) {
    quantState.dailyDateKey = today;
    quantState.dailyStartEquityUsd = totalEq;
  }
}

// ============================================================================
// QUANTITATIVE MATH HELPERS (REAL OHLCV — ZERO FABRICATED NUMBERS)
// ============================================================================
function calcEma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function calcRsi(values: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gains += d;
    else losses -= d;
  }
  let avgG = gains / period;
  let avgL = losses / period;
  out[period] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    avgG = (avgG * (period - 1) + (d > 0 ? d : 0)) / period;
    avgL = (avgL * (period - 1) + (d < 0 ? -d : 0)) / period;
    out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
  }
  return out;
}

function calcAtr(candles: QuantCandle[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const trs: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    trs.push(
      Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - candles[i - 1].close),
        Math.abs(candles[i].low - candles[i - 1].close)
      )
    );
  }
  let atr = trs.slice(1, period + 1).reduce((a, b) => a + b, 0) / period;
  out[period] = atr;
  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = atr;
  }
  return out;
}

function calcBollinger(values: number[], period = 20, mult = 2) {
  return values.map((_, i) => {
    if (i < period - 1) return { mid: null as number | null, upper: null as number | null, lower: null as number | null, z: 0 };
    const sl = values.slice(i - period + 1, i + 1);
    const mean = sl.reduce((a, b) => a + b, 0) / period;
    const variance = sl.reduce((a, b) => a + (b - mean) ** 2, 0) / period;
    const std = Math.sqrt(variance);
    const z = std > 0 ? (values[i] - mean) / std : 0;
    return { mid: mean, upper: mean + mult * std, lower: mean - mult * std, z };
  });
}

function calcEwmaVolPct(closes: number[], lambda = 0.94): number {
  if (closes.length < 10) return 0;
  const rets: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) rets.push(Math.log(closes[i] / closes[i - 1]));
  }
  if (rets.length < 5) return 0;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  let variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  for (const r of rets) variance = lambda * variance + (1 - lambda) * r * r;
  return Number((Math.sqrt(Math.max(variance, 0)) * 100).toFixed(4));
}

// ============================================================================
// REAL LIVE MARKET DATA FETCHERS (FOREX / METALS + CRYPTO)
// ============================================================================
const candleCache = new Map<string, { ts: number; candles: QuantCandle[] }>();

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ac.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 AhraxhyQuantAI/2.1' },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(t);
  }
}

async function fetchRealMarketCandles(
  market: QuantMarketType,
  symbol: string,
  interval: string,
  limit = 160
): Promise<QuantCandle[]> {
  const normSym = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const key = `${market}|${normSym}|${interval}|${limit}`;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.ts < 8_000) return cached.candles;

  let candles: QuantCandle[] = [];

  if (market === 'forex') {
    const spec = SUPPORTED_FOREX_SYMBOLS[normSym] || SUPPORTED_FOREX_SYMBOLS.XAUUSD;
    const yfIntervalMap: Record<string, { i: string; range: string }> = {
      '1m': { i: '1m', range: '1d' },
      '5m': { i: '5m', range: '5d' },
      '15m': { i: '15m', range: '5d' },
      '1h': { i: '60m', range: '1mo' },
      '4h': { i: '60m', range: '3mo' },
      '1d': { i: '1d', range: '1y' },
    };
    const yfCfg = yfIntervalMap[interval] || yfIntervalMap['15m'];
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(spec.yahoo)}?interval=${yfCfg.i}&range=${yfCfg.range}`;
    const data = (await fetchJsonWithTimeout(url, 8000)) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    const result = data.chart?.result?.[0];
    const ts = result?.timestamp || [];
    const q = result?.indicators?.quote?.[0];
    if (q && ts.length > 0) {
      for (let i = 0; i < ts.length; i++) {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        if (
          typeof o === 'number' &&
          typeof h === 'number' &&
          typeof l === 'number' &&
          typeof c === 'number' &&
          Number.isFinite(c) &&
          c > 0
        ) {
          candles.push({
            time: ts[i] * 1000,
            open: o,
            high: h,
            low: l,
            close: c,
            volume: typeof q.volume?.[i] === 'number' && q.volume[i]! > 0 ? q.volume[i]! : 100,
          });
        }
      }
      // Aggregate 1h -> 4h cleanly if 4h requested
      if (interval === '4h' && candles.length >= 8) {
        const agg: QuantCandle[] = [];
        for (let i = 0; i < candles.length; i += 4) {
          const chunk = candles.slice(i, i + 4);
          if (chunk.length === 0) continue;
          agg.push({
            time: chunk[0].time,
            open: chunk[0].open,
            high: Math.max(...chunk.map((x) => x.high)),
            low: Math.min(...chunk.map((x) => x.low)),
            close: chunk[chunk.length - 1].close,
            volume: chunk.reduce((a, b) => a + b.volume, 0),
          });
        }
        candles = agg;
      }
    }
  } else {
    const spec = SUPPORTED_CRYPTO_SYMBOLS[normSym] || SUPPORTED_CRYPTO_SYMBOLS.BTCUSDT;
    const bnInterval = ['1m', '5m', '15m', '1h', '4h', '1d'].includes(interval) ? interval : '15m';
    const urls = [
      `https://data-api.binance.vision/api/v3/klines?symbol=${spec.binance}&interval=${bnInterval}&limit=${Math.min(300, limit)}`,
      `https://api.binance.com/api/v3/klines?symbol=${spec.binance}&interval=${bnInterval}&limit=${Math.min(300, limit)}`,
    ];
    for (const u of urls) {
      try {
        const rows = (await fetchJsonWithTimeout(u, 7000)) as Array<Array<string | number>>;
        if (Array.isArray(rows) && rows.length > 0) {
          candles = rows.map((r) => ({
            time: Number(r[0]),
            open: Number(r[1]),
            high: Number(r[2]),
            low: Number(r[3]),
            close: Number(r[4]),
            volume: Number(r[5]),
          }));
          break;
        }
      } catch {
        // try next
      }
    }
  }

  candles = candles.slice(-limit);
  if (candles.length > 0) {
    // Bound in-memory candle cache to max 60 entries for shared-hosting RAM stability (#7)
    if (candleCache.size >= 60) {
      const oldestKey = candleCache.keys().next().value;
      if (oldestKey) candleCache.delete(oldestKey);
    }
    candleCache.set(key, { ts: Date.now(), candles });
  }
  return candles;
}

// ============================================================================
// INDEPENDENT UNIFIED RISK ENGINE (AI CAN NEVER BYPASS)
// ============================================================================
function evaluateUnifiedRiskEngine(input: {
  market: QuantMarketType;
  symbol: string;
  action: 'BUY' | 'SELL' | 'NO_TRADE';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  spreadBps: number;
  slippageBps: number;
  recentCloses?: number[];
  userId?: string;
}): {
  approved: boolean;
  riskUsd: number;
  positionSizeUnits: number;
  rewardRisk: number;
  checks: Array<{ rule: string; passed: boolean; detail: string }>;
} {
  rollDailyEquityIfNeeded();
  const cfg = quantState.riskConfig;
  const totalEq = quantState.forexEquityUsd + quantState.onchainPortfolioUsd;
  const marketEq = input.market === 'forex' ? quantState.forexEquityUsd : quantState.onchainPortfolioUsd;

  const openPositions = quantState.positions.filter((p) => p.status === 'OPEN');
  const dailyLossPct =
    quantState.dailyStartEquityUsd > 0
      ? Math.max(0, ((quantState.dailyStartEquityUsd - totalEq) / quantState.dailyStartEquityUsd) * 100)
      : 0;
  const drawdownPct =
    quantState.peakEquityUsd > 0
      ? Math.max(0, ((quantState.peakEquityUsd - totalEq) / quantState.peakEquityUsd) * 100)
      : 0;

  const corrGroup =
    SUPPORTED_FOREX_SYMBOLS[input.symbol]?.corrGroup ||
    SUPPORTED_CRYPTO_SYMBOLS[input.symbol]?.corrGroup ||
    'OTHER';
  const sameCorrOpen = openPositions.filter((p) => {
    const g =
      SUPPORTED_FOREX_SYMBOLS[p.symbol]?.corrGroup ||
      SUPPORTED_CRYPTO_SYMBOLS[p.symbol]?.corrGroup ||
      'OTHER';
    return g === corrGroup;
  }).length;

  // Dynamic Pearson Correlation + FX Base/Quote Directional Overlap Guard (#31)
  const cachedSeriesBySymbol: Record<string, number[]> = {};
  for (const [k, v] of candleCache.entries()) {
    const parts = k.split('|');
    if (parts[1] && v.candles.length >= 20 && !cachedSeriesBySymbol[parts[1]]) {
      cachedSeriesBySymbol[parts[1]] = v.candles.map((c) => c.close);
    }
  }
  const liveCorrCheck =
    input.action === 'BUY' || input.action === 'SELL'
      ? evaluateLiveCorrelationGuard({
          candidateSymbol: input.symbol,
          candidateSide: input.action,
          candidateCloses: input.recentCloses || cachedSeriesBySymbol[input.symbol] || [],
          openPositions: openPositions.map((p) => ({
            symbol: p.symbol,
            side: p.side,
            closes: cachedSeriesBySymbol[p.symbol] || [],
          })),
          maxCorrelatedExposure: cfg.maxCorrelatedExposure,
          correlationThreshold: 0.82,
        })
      : {
          passed: true,
          maxAbsCorrelation: 0,
          correlatedPairs: [],
          sameCurrencyDirectionCount: 0,
          detail: 'No trade direction',
        };

  // High-Impact Economic News & Rollover Spread-Spike Blackout Filter (#24)
  const newsBlackout = checkEconomicNewsBlackout(input.symbol);

  // Per-User Multi-Tenant Isolation Guard (#5, #40)
  const tenantRec = input.userId ? getUserBotIsolationRecord(input.userId) : null;
  const tenantKillClear = !tenantRec?.killSwitchActive;

  const riskDist = Math.abs(input.entryPrice - input.stopLoss);
  const rewardDist = Math.abs(input.takeProfit - input.entryPrice);
  const rewardRisk = riskDist > 0 ? Number((rewardDist / riskDist).toFixed(2)) : 0;

  const bracketValid =
    input.action === 'BUY'
      ? input.stopLoss > 0 && input.stopLoss < input.entryPrice && input.takeProfit > input.entryPrice
      : input.action === 'SELL'
        ? input.takeProfit > 0 && input.takeProfit < input.entryPrice && input.stopLoss > input.entryPrice
        : false;

  const dupKey = `${input.symbol}:${input.action}`;
  const lastSameOrderAt = quantState.recentOrderKeys[dupKey] || 0;
  const notDuplicate = Date.now() - lastSameOrderAt >= cfg.duplicateCooldownSec * 1000;

  const engineOn =
    input.market === 'forex' ? quantState.forexEngineEnabled : quantState.onchainEngineEnabled;

  const checks: Array<{ rule: string; passed: boolean; detail: string }> = [
    {
      rule: 'Emergency Kill-Switch',
      passed: !quantState.killSwitchActive && tenantKillClear,
      detail: quantState.killSwitchActive
        ? `Tripped: ${quantState.killSwitchReason}`
        : !tenantKillClear
          ? `User Kill-Switch Active: ${tenantRec?.killSwitchReason || 'Locked'}`
          : 'Clear',
    },
    {
      rule: 'Market Engine Active',
      passed: engineOn,
      detail: engineOn ? `${input.market.toUpperCase()} Engine ON` : `${input.market.toUpperCase()} Engine Paused`,
    },
    {
      rule: 'Economic News & Rollover Blackout',
      passed: !newsBlackout.blocked,
      detail: newsBlackout.blocked
        ? `${newsBlackout.activeEvent || 'Macro Blackout'}: ${newsBlackout.detail}`
        : 'No high-impact news blackout window active',
    },
    {
      rule: 'Mandatory Hard Stop-Loss & Bracket',
      passed: bracketValid && input.stopLoss > 0,
      detail: bracketValid ? `SL ${input.stopLoss.toFixed(4)} / TP ${input.takeProfit.toFixed(4)}` : 'Invalid SL/TP bracket or NO_TRADE',
    },
    {
      rule: 'Minimum Reward:Risk Ratio',
      passed: rewardRisk >= cfg.minRewardRisk,
      detail: `${rewardRisk.toFixed(2)}R (min ${cfg.minRewardRisk.toFixed(2)}R)`,
    },
    {
      rule: 'Daily Loss Limit',
      passed: dailyLossPct < cfg.maxDailyLossPct,
      detail: `${dailyLossPct.toFixed(2)}% / ${cfg.maxDailyLossPct.toFixed(2)}%`,
    },
    {
      rule: 'Max Portfolio Drawdown',
      passed: drawdownPct < cfg.maxPortfolioDrawdownPct,
      detail: `${drawdownPct.toFixed(2)}% / ${cfg.maxPortfolioDrawdownPct.toFixed(2)}%`,
    },
    {
      rule: 'Max Concurrent Positions',
      passed: openPositions.length < cfg.maxOpenPositions,
      detail: `${openPositions.length} / ${cfg.maxOpenPositions} open`,
    },
    {
      rule: 'Live Pearson Correlation & Exposure Cap',
      passed: sameCorrOpen < cfg.maxCorrelatedExposure && liveCorrCheck.passed,
      detail: !liveCorrCheck.passed
        ? liveCorrCheck.detail
        : `${sameCorrOpen} / ${cfg.maxCorrelatedExposure} in ${corrGroup} (r=${liveCorrCheck.maxAbsCorrelation.toFixed(2)})`,
    },
    {
      rule: 'Spread & Slippage Guard',
      passed: input.spreadBps <= cfg.maxSpreadBps && input.slippageBps <= cfg.maxSlippageBps,
      detail: `Spread ${input.spreadBps.toFixed(1)}bps / Slip ${input.slippageBps.toFixed(1)}bps`,
    },
    {
      rule: 'Duplicate Order Prevention',
      passed: notDuplicate,
      detail: notDuplicate ? 'No duplicate within cooldown' : 'Duplicate order cooldown active',
    },
    {
      rule: 'Zero Martingale / Grid Policy',
      passed: true,
      detail: 'Fixed equity-risk sizing enforced (no averaging down)',
    },
  ];

  const approved = checks.every((c) => c.passed);
  const effectiveRiskPct = tenantRec ? Math.min(cfg.riskPerTradePct, tenantRec.riskPerTradePct) : cfg.riskPerTradePct;
  const riskUsd = Number(((marketEq * effectiveRiskPct) / 100).toFixed(2));
  const rawUnits = riskDist > 0 ? riskUsd / riskDist : 0;
  // Cap notional by maxLeverage
  const maxNotional = marketEq * cfg.maxLeverage;
  const maxUnits = input.entryPrice > 0 ? maxNotional / input.entryPrice : 0;
  const positionSizeUnits = Number(Math.min(rawUnits, maxUnits).toFixed(4));

  return { approved, riskUsd, positionSizeUnits, rewardRisk, checks };
}

// ============================================================================
// CENTRAL AI QUANT BRAIN ANALYSIS (REAL CANDLES -> SCORED PROPOSAL)
// ============================================================================
function analyzeCandlesWithQuantBrain(params: {
  market: QuantMarketType;
  symbol: string;
  timeframe: string;
  candles: QuantCandle[];
  spreadBpsOverride?: number;
  userId?: string;
}) {
  const { market, symbol, timeframe, candles } = params;
  const closes = candles.map((c) => c.close);
  const ema9 = calcEma(closes, 9);
  const ema20 = calcEma(closes, 20);
  const ema50 = calcEma(closes, 50);
  const ema200 = calcEma(closes, Math.min(200, Math.max(55, closes.length - 2)));
  const rsi14 = calcRsi(closes, 14);
  const atr14 = calcAtr(candles, 14);
  const boll = calcBollinger(closes, 20, 2);

  const lastIdx = candles.length - 1;
  const wsTick = getWsLiveMarkPrice(symbol, 15_000);
  const rtQuote = realtimeMarketStream.getQuote(symbol);
  const liveQuotePrice =
    wsTick && wsTick.price > 0
      ? wsTick.price
      : rtQuote && rtQuote.mid > 0 && Date.now() - rtQuote.updatedAt < 15_000
        ? rtQuote.mid
        : 0;
  const liveQuoteSpreadBps =
    wsTick && typeof wsTick.spreadBps === 'number' && wsTick.spreadBps > 0
      ? wsTick.spreadBps
      : rtQuote && rtQuote.spreadBps > 0
        ? rtQuote.spreadBps
        : undefined;
  const price = liveQuotePrice || closes[lastIdx] || 0;
  const e9 = ema9[lastIdx] ?? price;
  const e20 = ema20[lastIdx] ?? price;
  const e50 = ema50[lastIdx] ?? price;
  const e200 = ema200[lastIdx] ?? e50;
  const rsi = rsi14[lastIdx] ?? 50;
  const atr = atr14[lastIdx] ?? price * 0.002;
  const bb = boll[lastIdx] || { mid: price, upper: price, lower: price, z: 0 };
  const atrPct = price > 0 ? (atr / price) * 100 : 0;
  const ewmaVolPct = calcEwmaVolPct(closes);
  const trendGapPct = e50 > 0 ? ((e20 - e50) / e50) * 100 : 0;

  let regime: MarketRegime = 'RANGING';
  if (atrPct >= 1.5 || ewmaVolPct >= 1.2) regime = 'HIGH_VOLATILITY';
  else if (trendGapPct >= 0.08 && price > e50) regime = 'TRENDING_UP';
  else if (trendGapPct <= -0.08 && price < e50) regime = 'TRENDING_DOWN';

  // Donchian 20-bar breakout context
  const lookback = candles.slice(Math.max(0, lastIdx - 21), lastIdx);
  const donchianHigh = lookback.length ? Math.max(...lookback.map((c) => c.high)) : price;
  const donchianLow = lookback.length ? Math.min(...lookback.map((c) => c.low)) : price;

  // Live WebSocket spread + Dynamic ATR Volatility & Session Slippage Model (#8, #22)
  const simpleCandles = candles.map((c) => ({
    ts: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
  }));
  const spreadBps =
    params.spreadBpsOverride ??
    liveQuoteSpreadBps ??
    SUPPORTED_FOREX_SYMBOLS[symbol]?.spreadBps ??
    SUPPORTED_CRYPTO_SYMBOLS[symbol]?.spreadBps ??
    6.0;
  const dynCost = estimateDynamicSlippageBps({
    market: market === 'forex' ? 'forex' : 'onchain_crypto',
    candles: simpleCandles,
    liveSpreadBps: spreadBps,
  });
  const slippageBps = dynCost.slippageBps;
  const totalCostBps = Number((spreadBps + slippageBps).toFixed(2));

  // Walk-Forward L2 Online Logistic Regression Meta-Learner (#28)
  const mlSignal = computeAdaptiveMetaLearnerSignal(simpleCandles);

  // Score enabled strategies suited to current regime
  let action: 'BUY' | 'SELL' | 'NO_TRADE' = 'NO_TRADE';
  let chosenStrategy = quantState.strategies[0];
  let confidence = 42;
  const explanation: string[] = [
    `Regime detected: ${regime} (EMA20/50 gap ${trendGapPct.toFixed(3)}%, ATR ${atrPct.toFixed(3)}%, EWMA Vol ${ewmaVolPct.toFixed(3)}%).`,
    `Momentum & Mean-Reversion telemetry: RSI(14) = ${rsi.toFixed(1)}, Z-Score(20) = ${bb.z.toFixed(2)}.`,
    `Online ML Meta-Learner (L2-LogReg): Dir=${mlSignal.signalDirection} P=${(mlSignal.predictedWinProb * 100).toFixed(1)}% · OOS Acc=${mlSignal.walkForwardAccuracyPct}% (${mlSignal.trainedSamples} samples).`,
  ];

  const enabledStrategies = quantState.strategies.filter((s) => s.enabled);
  const findStrat = (id: string) => enabledStrategies.find((s) => s.id === id);

  if (regime === 'TRENDING_UP' && price > e20 && e9 > e20 && rsi >= 50 && rsi <= 70) {
    const strat = findStrat('ai_trend_following') || findStrat('smart_scalping') || findStrat('momentum_trading');
    if (strat) {
      action = 'BUY';
      chosenStrategy = strat;
      confidence = Math.min(86, Math.round(62 + Math.min(18, Math.abs(trendGapPct) * 28) + (price > e200 ? 6 : 0)));
      explanation.push(`Bullish multi-EMA alignment (Price > EMA9 > EMA20 > EMA50) with controlled RSI (${rsi.toFixed(1)}).`);
    }
  } else if (regime === 'TRENDING_DOWN' && price < e20 && e9 < e20 && rsi <= 50 && rsi >= 30) {
    const strat = findStrat('ai_trend_following') || findStrat('smart_scalping') || findStrat('momentum_trading');
    if (strat) {
      action = 'SELL';
      chosenStrategy = strat;
      confidence = Math.min(86, Math.round(62 + Math.min(18, Math.abs(trendGapPct) * 28) + (price < e200 ? 6 : 0)));
      explanation.push(`Bearish multi-EMA alignment (Price < EMA9 < EMA20 < EMA50) with healthy downside momentum (RSI ${rsi.toFixed(1)}).`);
    }
  } else if (price > donchianHigh && findStrat('breakout_trading')) {
    action = 'BUY';
    chosenStrategy = findStrat('breakout_trading')!;
    confidence = 71;
    explanation.push(`20-bar upward breakout above ${donchianHigh.toFixed(4)} with ATR expansion.`);
  } else if (price < donchianLow && findStrat('breakout_trading')) {
    action = 'SELL';
    chosenStrategy = findStrat('breakout_trading')!;
    confidence = 71;
    explanation.push(`20-bar downward breakout below ${donchianLow.toFixed(4)} with ATR expansion.`);
  } else if (regime === 'RANGING' && bb.z <= -1.75 && rsi <= 34 && findStrat('mean_reversion')) {
    action = 'BUY';
    chosenStrategy = findStrat('mean_reversion')!;
    confidence = 68;
    explanation.push(`Ranging regime oversold extreme (Z=${bb.z.toFixed(2)}, RSI=${rsi.toFixed(1)}) targeting EMA20 mean reversion.`);
  } else if (regime === 'RANGING' && bb.z >= 1.75 && rsi >= 66 && findStrat('mean_reversion')) {
    action = 'SELL';
    chosenStrategy = findStrat('mean_reversion')!;
    confidence = 68;
    explanation.push(`Ranging regime overbought extreme (Z=${bb.z.toFixed(2)}, RSI=${rsi.toFixed(1)}) targeting EMA20 mean reversion.`);
  } else {
    explanation.push('No high-probability setup meets confluence filters — AI refuses to force a trade.');
  }

  // Modulate confidence using walk-forward ML Meta-Learner alignment (#28)
  if (action === 'BUY') {
    if (mlSignal.signalDirection === 'BUY') {
      confidence = Math.min(92, confidence + 6);
      explanation.push(`ML Meta-Learner CONFIRMS BUY (+6 confidence boost).`);
    } else if (mlSignal.signalDirection === 'SELL') {
      confidence = Math.max(40, confidence - 12);
      explanation.push(`ML Meta-Learner DIVERGES bearish (-12 confidence penalty).`);
    }
  } else if (action === 'SELL') {
    if (mlSignal.signalDirection === 'SELL') {
      confidence = Math.min(92, confidence + 6);
      explanation.push(`ML Meta-Learner CONFIRMS SELL (+6 confidence boost).`);
    } else if (mlSignal.signalDirection === 'BUY') {
      confidence = Math.max(40, confidence - 12);
      explanation.push(`ML Meta-Learner DIVERGES bullish (-12 confidence penalty).`);
    }
  }

  const slDist = Math.max(atr * 1.6, price * 0.0012);
  const tpDist = slDist * 2.0; // 1:2 R:R minimum discipline
  const stopLoss =
    action === 'BUY' ? price - slDist : action === 'SELL' ? price + slDist : 0;
  const takeProfit =
    action === 'BUY' ? price + tpDist : action === 'SELL' ? price - tpDist : 0;

  const riskEval = evaluateUnifiedRiskEngine({
    market,
    symbol,
    action,
    entryPrice: price,
    stopLoss,
    takeProfit,
    spreadBps,
    slippageBps,
    recentCloses: closes,
    userId: params.userId,
  });

  const proposal: QuantProposal = {
    id: `prop-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
    createdAt: Date.now(),
    market,
    symbol,
    timeframe,
    strategyId: chosenStrategy.id,
    strategyName: chosenStrategy.name,
    action,
    entryPrice: price,
    stopLoss,
    takeProfit,
    rewardRisk: riskEval.rewardRisk,
    positionSizeUnits: riskEval.positionSizeUnits,
    riskUsd: riskEval.riskUsd,
    expectedCostBps: totalCostBps,
    confidenceScore: confidence,
    regime,
    explanation,
    riskApproved: riskEval.approved,
    riskChecks: riskEval.checks,
    status: action === 'NO_TRADE' ? 'CANCELLED' : riskEval.approved ? 'PENDING_APPROVAL' : 'REJECTED_RISK',
  };

  return {
    metrics: {
      price,
      ema9: e9,
      ema20: e20,
      ema50: e50,
      ema200: e200,
      rsi14: Number(rsi.toFixed(2)),
      atr14: atr,
      atrPct: Number(atrPct.toFixed(4)),
      zScore: Number(bb.z.toFixed(2)),
      ewmaVolPct,
      regime,
      spreadBps,
      slippageBps,
      totalCostBps,
    },
    proposal,
  };
}

// ============================================================================
// REAL HISTORICAL BACKTESTER + ROLLING WALK-FORWARD + 5,000x BLOCK-BOOTSTRAP MONTE CARLO (#25,#26,#27,#30)
// ============================================================================
function runWalkForwardBacktest(
  candles: QuantCandle[],
  strategyId: string,
  riskPerTradePct: number,
  costBps: number,
  market: QuantMarketType = 'forex'
) {
  const simpleCandles = candles.map((c) => ({
    ts: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
  }));
  const closes = candles.map((c) => c.close);
  const ema20 = calcEma(closes, 20);
  const ema50 = calcEma(closes, 50);
  const rsi14 = calcRsi(closes, 14);
  const atr14 = calcAtr(candles, 14);
  const boll = calcBollinger(closes, 20, 2);

  // Conservative SL-before-TP intrabar execution over real historical candles (#25, #30)
  const simSegment = (startIdx: number, endIdx: number) => {
    const returnsPct: number[] = [];
    let equity = 100;
    let peak = 100;
    let maxDd = 0;
    let wins = 0;
    let grossProfit = 0;
    let grossLoss = 0;

    let i = Math.max(52, startIdx);
    while (i < endIdx - 2) {
      const c = candles[i];
      const e20 = ema20[i] ?? c.close;
      const e50 = ema50[i] ?? c.close;
      const rsi = rsi14[i] ?? 50;
      const atr = Math.max(atr14[i] ?? c.close * 0.002, c.close * 0.001);
      const bb = boll[i] || { mid: c.close, upper: c.close, lower: c.close, z: 0 };

      let dir: 'BUY' | 'SELL' | null = null;
      if (strategyId === 'mean_reversion') {
        if (bb.z <= -1.6 && rsi <= 36) dir = 'BUY';
        else if (bb.z >= 1.6 && rsi >= 64) dir = 'SELL';
      } else {
        if (e20 > e50 && c.close > e20 && rsi >= 50 && rsi <= 72) dir = 'BUY';
        else if (e20 < e50 && c.close < e20 && rsi <= 50 && rsi >= 28) dir = 'SELL';
      }

      if (!dir) {
        i += 1;
        continue;
      }

      const entry = candles[i + 1].open || c.close;
      const slDist = atr * 1.6;
      const tpDist = slDist * 2.0;
      const sl = dir === 'BUY' ? entry - slDist : entry + slDist;
      const tp = dir === 'BUY' ? entry + tpDist : entry - tpDist;
      const costFrac = (costBps / 10_000) * (entry / Math.max(1e-9, slDist));

      let rMultiple = 0;
      let exitBar = Math.min(endIdx - 1, i + 14);
      for (let j = i + 1; j <= Math.min(endIdx - 1, i + 14); j += 1) {
        const bar = candles[j];
        // Worst-case conservative rule: if both SL & TP touched on same bar, SL hits FIRST
        const hitSl = dir === 'BUY' ? bar.low <= sl : bar.high >= sl;
        const hitTp = dir === 'BUY' ? bar.high >= tp : bar.low <= tp;
        if (hitSl) {
          rMultiple = -1.0 - costFrac;
          exitBar = j;
          break;
        }
        if (hitTp) {
          rMultiple = 2.0 - costFrac;
          exitBar = j;
          break;
        }
        if (j === Math.min(endIdx - 1, i + 14)) {
          const pnlR = (dir === 'BUY' ? bar.close - entry : entry - bar.close) / Math.max(1e-9, slDist);
          rMultiple = pnlR - costFrac;
          exitBar = j;
        }
      }

      const tradeRetPct = rMultiple * riskPerTradePct;
      returnsPct.push(tradeRetPct);
      if (tradeRetPct > 0) {
        wins += 1;
        grossProfit += tradeRetPct;
      } else {
        grossLoss += Math.abs(tradeRetPct);
      }
      equity *= 1 + tradeRetPct / 100;
      if (equity > peak) peak = equity;
      const dd = ((peak - equity) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
      i = exitBar + 1;
    }

    const totalTrades = returnsPct.length;
    const mean = totalTrades > 0 ? returnsPct.reduce((a, b) => a + b, 0) / totalTrades : 0;
    const variance =
      totalTrades > 1
        ? returnsPct.reduce((a, b) => a + (b - mean) ** 2, 0) / (totalTrades - 1)
        : 0;
    const sharpe = variance > 1e-9 ? Number(((mean / Math.sqrt(variance)) * Math.sqrt(Math.max(1, totalTrades))).toFixed(2)) : 0;
    return {
      returnsPct,
      summary: {
        trades: totalTrades,
        winRatePct: totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(1)) : 0,
        profitFactor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 3.0 : 0,
        netReturnPct: Number((equity - 100).toFixed(2)),
        maxDrawdownPct: Number(maxDd.toFixed(2)),
        sharpeRatio: sharpe,
      },
    };
  };

  const splitIdx = Math.max(60, Math.floor(candles.length * 0.7));
  const inSampleSim = simSegment(52, splitIdx);
  const outSampleSim = simSegment(splitIdx, candles.length);
  const allTradeReturns = [...inSampleSim.returnsPct, ...outSampleSim.returnsPct];

  const inst = runInstitutionalWalkForwardAndMonteCarlo({
    market: market === 'forex' ? 'forex' : 'onchain_crypto',
    candles: simpleCandles,
    tradeReturnsPct: allTradeReturns,
    simulations: 5000,
  });

  const passedOos =
    outSampleSim.summary.trades >= 3 &&
    outSampleSim.summary.profitFactor >= 1.15 &&
    inst.monteCarlo.ruinProbabilityPct <= 10;

  return {
    barsEvaluated: candles.length,
    inSample: inSampleSim.summary,
    outOfSample: outSampleSim.summary,
    monteCarlo: {
      simulations: inst.monteCarlo.simulations,
      medianReturnPct: inst.monteCarlo.medianReturnPct,
      p95MaxDrawdownPct: inst.monteCarlo.p95MaxDrawdownPct,
      ruinProbability15Pct: inst.monteCarlo.ruinProbabilityPct,
    },
    institutionalValidation: {
      rollingWalkForwardFolds: inst.rollingFolds,
      avgCarryAndFundingDragR: Number((inst.costModel.carryOrFundingDragBpsPerDay / 100).toFixed(4)),
      conservativeIntrabarRule: inst.conservativeIntraBarRule,
      blockBootstrapSize: inst.monteCarlo.blockSize,
      p05ReturnPct: inst.monteCarlo.p05ReturnPct,
    },
    validationVerdict: passedOos
      ? 'PASSED_WALK_FORWARD_AND_MONTE_CARLO'
      : 'CAUTION_INSUFFICIENT_OR_NEGATIVE_OOS_EDGE',
  };
}

// ============================================================================
// ON-CHAIN DEX INTELLIGENCE & MULTI-FACTOR SECURITY SCANNER
// ============================================================================
async function scanOnChainTokenIntelligence(chainKey: string, rawQuery: string) {
  const chain = ONCHAIN_CHAINS[chainKey];
  if (!chain) {
    throw new Error('Unsupported blockchain. Choose ethereum, bsc, base, arbitrum, polygon, or solana.');
  }

  const query = rawQuery.trim();
  const isEvmAddr = /^0x[a-fA-F0-9]{40}$/.test(query);
  const isSolAddr = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(query);
  const isSafeSymbol = /^[a-zA-Z0-9._-]{2,24}$/.test(query);

  if (!isEvmAddr && !isSolAddr && !isSafeSymbol) {
    throw new Error('Enter a valid token contract address (0x... or Solana mint) or token symbol.');
  }

  const dexUrl =
    isEvmAddr || isSolAddr
      ? `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(query)}`
      : `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`;

  const dexData = (await fetchJsonWithTimeout(dexUrl, 8000)) as {
    pairs?: Array<{
      chainId?: string;
      dexId?: string;
      pairAddress?: string;
      baseToken?: { address?: string; name?: string; symbol?: string };
      quoteToken?: { symbol?: string };
      priceUsd?: string;
      liquidity?: { usd?: number };
      volume?: { h24?: number; h1?: number };
      priceChange?: { h24?: number; h1?: number };
      txns?: { h24?: { buys?: number; sells?: number } };
      url?: string;
    }>;
  };

  const chainPairs = (dexData.pairs || [])
    .filter((p) => String(p.chainId || '').toLowerCase() === chain.dexChain)
    .sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0))
    .slice(0, 6);

  if (chainPairs.length === 0) {
    throw new Error(`No live DEX liquidity pools found on ${chain.name} for "${query}".`);
  }

  const primary = chainPairs[0];
  const tokenAddress = primary.baseToken?.address || query;
  const priceUsd = Number(primary.priceUsd || 0);
  const liquidityUsd = Number(primary.liquidity?.usd || 0);
  const volume24hUsd = Number(primary.volume?.h24 || 0);
  const buys24h = Number(primary.txns?.h24?.buys || 0);
  const sells24h = Number(primary.txns?.h24?.sells || 0);

  // Cross-DEX Arbitrage spread check across live pools on same chain
  const validPrices = chainPairs
    .map((p) => ({ dex: p.dexId || 'dex', price: Number(p.priceUsd || 0), liq: Number(p.liquidity?.usd || 0) }))
    .filter((p) => p.price > 0 && p.liq >= 10000);
  let grossArbSpreadPct = 0;
  let estNetArbPct = 0;
  let arbRoute = 'No actionable multi-pool arbitrage detected after gas + DEX fees.';
  if (validPrices.length >= 2) {
    validPrices.sort((a, b) => a.price - b.price);
    const low = validPrices[0];
    const high = validPrices[validPrices.length - 1];
    grossArbSpreadPct = Number((((high.price - low.price) / low.price) * 100).toFixed(3));
    const estCostPct = chain.isSolana ? 0.65 : chain.dexChain === 'ethereum' ? 1.15 : 0.72; // 2x 0.3% DEX fee + gas + slippage
    estNetArbPct = Number((grossArbSpreadPct - estCostPct).toFixed(3));
    arbRoute = `Buy ${low.dex} ($${low.price.toPrecision(5)}) -> Sell ${high.dex} ($${high.price.toPrecision(5)}) | Est. Cost ${estCostPct}%`;
  }

  // Multi-factor smart contract security verification via GoPlus Security API
  const securityChecks: Array<{ factor: string; status: 'PASS' | 'WARN' | 'FAIL' | 'UNKNOWN'; detail: string }> = [
    {
      factor: 'Pool Liquidity Depth',
      status: liquidityUsd >= 100_000 ? 'PASS' : liquidityUsd >= 25_000 ? 'WARN' : 'FAIL',
      detail: `$${liquidityUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} across primary pool`,
    },
    {
      factor: '24h Organic Volume & Flow',
      status: volume24hUsd >= 50_000 && sells24h > 0 ? 'PASS' : sells24h === 0 ? 'FAIL' : 'WARN',
      detail: `$${volume24hUsd.toLocaleString('en-US', { maximumFractionDigits: 0 })} (${buys24h} buys / ${sells24h} sells)`,
    },
    {
      factor: 'Estimated Price Impact ($1,000 Trade)',
      status: liquidityUsd > 0 && (1000 / liquidityUsd) * 100 <= 1.0 ? 'PASS' : (1000 / Math.max(1, liquidityUsd)) * 100 <= 3.0 ? 'WARN' : 'FAIL',
      detail: liquidityUsd > 0 ? `~${((1000 / liquidityUsd) * 100).toFixed(2)}% constant-product estimate` : 'Insufficient liquidity',
    },
  ];

  if (!chain.isSolana && /^0x[a-fA-F0-9]{40}$/.test(tokenAddress)) {
    try {
      const gpUrl = `https://api.gopluslabs.io/api/v1/token_security/${chain.goplusChainId}?contract_addresses=${tokenAddress.toLowerCase()}`;
      const gp = (await fetchJsonWithTimeout(gpUrl, 6000)) as {
        result?: Record<
          string,
          {
            is_open_source?: string;
            is_honeypot?: string;
            buy_tax?: string;
            sell_tax?: string;
            is_mintable?: string;
            is_proxy?: string;
            hidden_owner?: string;
            holders?: Array<{ percent?: string }>;
            lp_holders?: Array<{ is_locked?: number; percent?: string }>;
          }
        >;
      };
      const info = gp.result?.[tokenAddress.toLowerCase()];
      if (info) {
        const buyTax = Number(info.buy_tax || 0) * 100;
        const sellTax = Number(info.sell_tax || 0) * 100;
        const top10Pct = (info.holders || [])
          .slice(0, 10)
          .reduce((acc, h) => acc + Number(h.percent || 0) * 100, 0);
        const lockedLpPct = (info.lp_holders || [])
          .filter((lp) => lp.is_locked === 1)
          .reduce((acc, lp) => acc + Number(lp.percent || 0) * 100, 0);

        securityChecks.push(
          {
            factor: 'Contract Verification (Open Source)',
            status: info.is_open_source === '1' ? 'PASS' : 'FAIL',
            detail: info.is_open_source === '1' ? 'Verified source code' : 'Unverified bytecode',
          },
          {
            factor: 'Honeypot & Transfer Tax',
            status:
              info.is_honeypot === '1' || buyTax > 10 || sellTax > 10
                ? 'FAIL'
                : buyTax > 3 || sellTax > 3
                  ? 'WARN'
                  : 'PASS',
            detail: `Honeypot=${info.is_honeypot === '1' ? 'YES' : 'NO'} · Buy ${buyTax.toFixed(1)}% / Sell ${sellTax.toFixed(1)}%`,
          },
          {
            factor: 'Owner & Mint / Proxy Privileges',
            status:
              info.hidden_owner === '1' || info.is_mintable === '1'
                ? 'WARN'
                : info.is_proxy === '1'
                  ? 'WARN'
                  : 'PASS',
            detail: `Mintable=${info.is_mintable === '1' ? 'Yes' : 'No'} · Proxy=${info.is_proxy === '1' ? 'Yes' : 'No'} · HiddenOwner=${info.hidden_owner === '1' ? 'Yes' : 'No'}`,
          },
          {
            factor: 'Top-10 Holder Concentration',
            status: top10Pct <= 35 ? 'PASS' : top10Pct <= 60 ? 'WARN' : 'FAIL',
            detail: top10Pct > 0 ? `Top 10 hold ${top10Pct.toFixed(1)}%` : 'Holder table unavailable',
          },
          {
            factor: 'Verifiable Liquidity Lock',
            status: lockedLpPct >= 70 ? 'PASS' : lockedLpPct > 0 ? 'WARN' : 'UNKNOWN',
            detail: lockedLpPct > 0 ? `${lockedLpPct.toFixed(1)}% LP verifiably locked` : 'No verified LP lock record',
          }
        );
      }
    } catch {
      securityChecks.push({
        factor: 'Smart Contract Audit Feed (GoPlus)',
        status: 'UNKNOWN',
        detail: 'External contract security API unavailable — do not assume token is safe',
      });
    }
  } else {
    securityChecks.push({
      factor: 'Contract Authority Verification',
      status: 'UNKNOWN',
      detail: 'Verify Mint/Freeze Authority on Solscan before signing — never trust a single indicator',
    });
  }

  const fails = securityChecks.filter((c) => c.status === 'FAIL').length;
  const warns = securityChecks.filter((c) => c.status === 'WARN' || c.status === 'UNKNOWN').length;
  const overallVerdict = fails > 0 ? 'HIGH_RISK_BLOCKED' : warns >= 2 ? 'CAUTION_MANUAL_REVIEW' : 'MULTI_FACTOR_PASSED';

  return {
    chain: chain.name,
    chainKey,
    token: {
      address: tokenAddress,
      name: primary.baseToken?.name || query,
      symbol: primary.baseToken?.symbol || query.toUpperCase(),
      priceUsd,
      change24hPct: Number(primary.priceChange?.h24 || 0),
      liquidityUsd,
      volume24hUsd,
      dexUrl: primary.url || '',
    },
    pools: chainPairs.map((p) => ({
      dexId: p.dexId || 'dex',
      pairAddress: p.pairAddress || '',
      quoteSymbol: p.quoteToken?.symbol || 'USD',
      priceUsd: Number(p.priceUsd || 0),
      liquidityUsd: Number(p.liquidity?.usd || 0),
      volume24hUsd: Number(p.volume?.h24 || 0),
    })),
    arbitrage: {
      grossSpreadPct: grossArbSpreadPct,
      estimatedNetPct: estNetArbPct,
      viable: estNetArbPct > 0.15 && fails === 0,
      route: arbRoute,
    },
    overallVerdict,
    securityNotice: 'Never assume a token is safe from one indicator. Always simulate transactions & cap ERC-20 allowances before wallet signing.',
    securityChecks,
  };
}

// ============================================================================
// AUTH HELPER FOR MT4/MT5 EA BRIDGE (TIMING-SAFE)
// ============================================================================
function getConfiguredEaBridgeSecret(): string {
  const envSecret = String(process.env.AHRAXHY_EA_BRIDGE_SECRET || '').trim();
  return envSecret || FALLBACK_BRIDGE_SECRET;
}

function verifyEaBridgeRequest(req: Request): boolean {
  const headerKey = String(req.headers['x-ea-bridge-key'] || '').trim();
  if (!headerKey) return false;
  const expected = getConfiguredEaBridgeSecret();
  const a = createHash('sha256').update(headerKey).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

// ============================================================================
// EXPRESS ROUTE REGISTRATION
// ============================================================================
let lastBrokerMarginReport: BrokerMarginReconciliationResult | null = null;
let lastBrokerMarginCheckAt = 0;

export function registerAhraxhyQuantAi(app: Express, authHooks?: QuantAuthHooks): void {
  // Expose live Ahraxhy Bot read/pause/kill-switch controls directly to AI 7 Council (#44)
  registerAhraxhyCouncilControlHooks({
    getAhraxhySummary: () => {
      const ws = getWsStreamStatus();
      const openPos = Array.isArray(quantState.positions)
        ? quantState.positions.filter((p) => p.status === 'OPEN')
        : [];
      return {
        killSwitchActive: Boolean(quantState.killSwitchActive),
        killSwitchReason: String(quantState.killSwitchReason || ''),
        forexEngineEnabled: Boolean(quantState.forexEngineEnabled),
        onchainEngineEnabled: Boolean(quantState.onchainEngineEnabled),
        liveTradingEnabled: Boolean(quantState.liveTradingEnabled),
        openPositionsCount: openPos.length,
        forexEquityUsd: Number(quantState.forexEquityUsd) || 0,
        onchainPortfolioUsd: Number(quantState.onchainPortfolioUsd) || 0,
        realizedPnlUsd: Number((Number(quantState.realizedPnlUsd) || 0).toFixed(2)),
        connectedTerminalsCount: Array.isArray(quantState.connectedTerminals)
          ? quantState.connectedTerminals.length
          : 0,
        wsConnected: Boolean(ws.connected),
        openSymbols: openPos.slice(0, 12).map((p) => String(p.symbol || 'UNKNOWN')),
      };
    },
    setAhraxhyKillSwitch: async (active: boolean, reason: string) => {
      quantState.killSwitchActive = active;
      quantState.killSwitchReason = active ? String(reason || 'Triggered by AI 7 Council').slice(0, 200) : '';
      let cancelledOrders = 0;
      if (active) {
        quantState.forexEngineEnabled = false;
        quantState.onchainEngineEnabled = false;
        quantState.autonomousBotRunning = false;
        try {
          const cancelRes = await cancelAllOpenBrokerOrders();
          cancelledOrders = cancelRes.cancelledCount || 0;
        } catch {
          // non-fatal broker cancel error
        }
      }
      appendAudit(
        active ? 'critical' : 'info',
        'ADMIN',
        active
          ? `AI 7 triggered Kill-Switch: ${quantState.killSwitchReason} (cancelled=${cancelledOrders})`
          : `AI 7 cleared Kill-Switch: ${reason}`
      );
      saveQuantState();
      return {
        ok: true,
        killSwitchActive: quantState.killSwitchActive,
        cancelledOrders,
        detail: active
          ? `Kill-Switch activated & engines halted (cancelled ${cancelledOrders} broker order(s)).`
          : 'Kill-Switch cleared.',
      };
    },
    setAhraxhyEnginesPaused: (paused: boolean, reason: string) => {
      quantState.forexEngineEnabled = !paused;
      quantState.onchainEngineEnabled = !paused;
      quantState.autonomousBotRunning = !paused;
      appendAudit(
        'warn',
        'ADMIN',
        `${paused ? 'Paused' : 'Resumed'} Ahraxhy trading engines via AI 7: ${String(reason || '').slice(0, 180)}`
      );
      saveQuantState();
      return {
        ok: true,
        detail: paused
          ? 'Ahraxhy Forex & On-Chain engines paused safely.'
          : 'Ahraxhy Forex & On-Chain engines resumed.',
      };
    },
  });

  const extractBearerOrBodyToken = (req: Request): string => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      return authHeader.slice(7).trim();
    }
    const xFb = typeof req.headers['x-firebase-id-token'] === 'string' ? req.headers['x-firebase-id-token'].trim() : '';
    if (xFb) return xFb;
    const bodyTok =
      req.body && typeof (req.body as { firebaseIdToken?: unknown }).firebaseIdToken === 'string'
        ? String((req.body as { firebaseIdToken?: string }).firebaseIdToken).trim()
        : '';
    return bodyTok;
  };

  // Server-side Admin / Founder Auth Guard (#33) — protects kill-switch, config, connectors, scan
  const requireQuantAdminAuth = async (req: Request, res: Response): Promise<{ ok: boolean; actorId: string }> => {
    if (verifyEaBridgeRequest(req)) {
      return { ok: true, actorId: 'ea-bridge-admin' };
    }
    const token = extractBearerOrBodyToken(req);
    if (authHooks?.verifyFirebaseAdminIdToken && token) {
      const adm = await authHooks.verifyFirebaseAdminIdToken(token);
      if (adm.ok) {
        return { ok: true, actorId: adm.uid || adm.email || 'founder-admin' };
      }
    }
    if (authHooks?.verifyBotSessionToken) {
      const sess = authHooks.verifyBotSessionToken(req);
      if (sess && sess.sub.startsWith('founder:')) {
        return { ok: true, actorId: sess.sub };
      }
    }
    // If hooks weren't wired in standalone unit-test harnesses, fail closed unless explicit admin header present
    res.status(401).json({
      ok: false,
      error: 'Admin authorization required. Sign in with your verified Founder Admin account to modify Ahraxhy Bot controls.',
    });
    return { ok: false, actorId: '' };
  };

  // Server-side Authenticated User Guard (#33, #5) — protects trade execution, close, tx-report
  const requireQuantUserAuth = async (req: Request, res: Response): Promise<{ ok: boolean; userId: string }> => {
    if (verifyEaBridgeRequest(req)) {
      return { ok: true, userId: 'ea-bridge-admin' };
    }
    const token = extractBearerOrBodyToken(req);
    if (authHooks?.verifyFirebaseUserIdToken && token) {
      const u = await authHooks.verifyFirebaseUserIdToken(token);
      if (u.ok && u.uid) {
        return { ok: true, userId: u.uid };
      }
    }
    if (authHooks?.verifyBotSessionToken) {
      const sess = authHooks.verifyBotSessionToken(req);
      if (sess && sess.sub) {
        return { ok: true, userId: sess.sub };
      }
    }
    res.status(401).json({
      ok: false,
      error: 'Authentication required. Sign in to your Aratraders account to execute or manage Ahraxhy Bot positions.',
    });
    return { ok: false, userId: '' };
  };

  // 1. Institutional Overview & Portfolio Telemetry
  app.get('/api/quant/overview', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    rollDailyEquityIfNeeded();

    const closed = quantState.positions.filter((p) => p.status === 'CLOSED');
    const open = quantState.positions.filter((p) => p.status === 'OPEN');
    const wins = closed.filter((p) => p.realizedPnlUsd > 0);
    const losses = closed.filter((p) => p.realizedPnlUsd <= 0);
    const grossWin = wins.reduce((a, b) => a + b.realizedPnlUsd, 0);
    const grossLoss = Math.abs(losses.reduce((a, b) => a + b.realizedPnlUsd, 0));
    const unrealizedPnlUsd = open.reduce((a, b) => a + b.unrealizedPnlUsd, 0);
    const totalBalanceUsd = quantState.forexEquityUsd + quantState.onchainPortfolioUsd + unrealizedPnlUsd;
    const drawdownPct =
      quantState.peakEquityUsd > 0
        ? Math.max(0, ((quantState.peakEquityUsd - totalBalanceUsd) / quantState.peakEquityUsd) * 100)
        : 0;
    const dailyPnlUsd = totalBalanceUsd - quantState.dailyStartEquityUsd;

    res.status(200).json({
      ok: true,
      systemName: 'AHRAXHY QUANT AI',
      modelVersion: quantState.modelVersion,
      modelValidated: quantState.modelValidated,
      driftStatus: quantState.driftStatus,
      bridgeSecretConfigured: Boolean(String(process.env.AHRAXHY_EA_BRIDGE_SECRET || '').trim()),
      engines: {
        forexEnabled: quantState.forexEngineEnabled,
        onchainEnabled: quantState.onchainEngineEnabled,
        liveTradingEnabled: quantState.liveTradingEnabled,
        autonomousBotRunning: quantState.autonomousBotRunning,
        autoScansCompleted: quantState.autoScansCompleted,
        lastAutoScanAt: quantState.lastAutoScanAt,
        executionMode: quantState.executionMode,
        killSwitchActive: quantState.killSwitchActive,
        killSwitchReason: quantState.killSwitchReason,
      },
      portfolio: {
        totalBalanceUsd: Number(totalBalanceUsd.toFixed(2)),
        forexEquityUsd: Number(quantState.forexEquityUsd.toFixed(2)),
        onchainPortfolioUsd: Number(quantState.onchainPortfolioUsd.toFixed(2)),
        unrealizedPnlUsd: Number(unrealizedPnlUsd.toFixed(2)),
        realizedPnlUsd: Number(quantState.realizedPnlUsd.toFixed(2)),
        dailyPnlUsd: Number(dailyPnlUsd.toFixed(2)),
        winRatePct: closed.length ? Number(((wins.length / closed.length) * 100).toFixed(1)) : 0,
        profitFactor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 9.99 : 0,
        maxDrawdownPct: Number(drawdownPct.toFixed(2)),
        closedTradesCount: closed.length,
        openPositionsCount: open.length,
      },
      riskConfig: quantState.riskConfig,
      strategies: quantState.strategies,
      connectedTerminals: quantState.connectedTerminals,
      liveConnectors: listPublicLiveConnectors(),
      pendingEaOrders: quantState.pendingEaOrders.slice(0, 20),
      pendingDexTickets: quantState.pendingDexTickets.slice(0, 20),
      openPositions: open,
      closedPositions: closed.slice(0, 30),
      proposals: quantState.proposals.slice(0, 20),
      auditLogs: quantState.auditLogs.slice(0, 40),
      supportedForexSymbols: Object.entries(SUPPORTED_FOREX_SYMBOLS).map(([code, v]) => ({
        code,
        display: v.display,
        digits: v.digits,
        corrGroup: v.corrGroup,
      })),
      supportedCryptoSymbols: Object.entries(SUPPORTED_CRYPTO_SYMBOLS).map(([code, v]) => ({
        code,
        display: v.display,
        digits: v.digits,
        corrGroup: v.corrGroup,
      })),
      supportedOnChainNetworks: Object.entries(ONCHAIN_CHAINS).map(([key, v]) => ({
        key,
        name: v.name,
      })),
    });
  });

  // 2. Real-Time Market Candles + AI Quant Brain Analysis + Risk Engine Evaluation
  app.get('/api/quant/analyze', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const market: QuantMarketType = req.query.market === 'onchain' ? 'onchain' : 'forex';
    const rawSymbol = String(req.query.symbol || (market === 'forex' ? 'XAUUSD' : 'BTCUSDT'))
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const interval = ['1m', '5m', '15m', '1h', '4h', '1d'].includes(String(req.query.interval || '15m'))
      ? String(req.query.interval || '15m')
      : '15m';

    try {
      const candles = await fetchRealMarketCandles(market, rawSymbol, interval, 140);
      if (candles.length < 30) {
        res.status(502).json({
          ok: false,
          error: `Insufficient live candles returned for ${rawSymbol} (${interval}).`,
        });
        return;
      }

      const analysis = analyzeCandlesWithQuantBrain({
        market,
        symbol: rawSymbol,
        timeframe: interval,
        candles,
      });

      // Refresh live unrealized P/L on matching open positions
      const liveMark = analysis.metrics.price;
      let updatedPos = false;
      for (const pos of quantState.positions) {
        if (pos.status === 'OPEN' && pos.symbol === rawSymbol) {
          pos.currentPrice = liveMark;
          pos.unrealizedPnlUsd = Number(
            ((pos.side === 'BUY' ? liveMark - pos.entryPrice : pos.entryPrice - liveMark) * pos.units).toFixed(2)
          );
          updatedPos = true;
        }
      }
      if (updatedPos) saveQuantState();

      res.status(200).json({
        ok: true,
        market,
        symbol: rawSymbol,
        interval,
        digits:
          SUPPORTED_FOREX_SYMBOLS[rawSymbol]?.digits ??
          SUPPORTED_CRYPTO_SYMBOLS[rawSymbol]?.digits ??
          4,
        candles,
        metrics: analysis.metrics,
        proposal: analysis.proposal,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : `Failed to analyze live ${rawSymbol} market.`,
      });
    }
  });

  // 3. Execute Approved Trade Proposal (Paper / Demo / Manual Approval — Risk Engine Enforced)
  app.post('/api/quant/proposals/execute', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantUserAuth(req, res);
    if (!auth.ok) return;

    const body = req.body as {
      market?: QuantMarketType;
      symbol?: string;
      timeframe?: string;
      manualApprove?: boolean;
      idempotencyKey?: string;
    };
    const market: QuantMarketType = body?.market === 'onchain' ? 'onchain' : 'forex';
    const symbol = String(body?.symbol || 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const timeframe = String(body?.timeframe || '15m');

    if (quantState.executionMode === 'live' && !quantState.liveTradingEnabled) {
      res.status(403).json({
        ok: false,
        error: 'Live trading is locked. Enable Live Trading explicitly in Admin Control Center after validation.',
      });
      return;
    }

    try {
      const candles = await fetchRealMarketCandles(market, symbol, timeframe, 140);
      const { proposal } = analyzeCandlesWithQuantBrain({
        market,
        symbol,
        timeframe,
        candles,
        userId: auth.userId,
      });

      if (proposal.action === 'NO_TRADE') {
        appendAudit('info', 'AI_DECISION', `No trade setup on ${symbol} (${timeframe}) — conditions unsuitable.`, symbol);
        saveQuantState();
        res.status(200).json({ ok: true, executed: false, proposal, message: 'No high-probability setup right now. Trade not forced.' });
        return;
      }

      if (!proposal.riskApproved) {
        quantState.proposals.unshift(proposal);
        quantState.proposals = quantState.proposals.slice(0, 50);
        appendAudit(
          'warn',
          'RISK_ENGINE',
          `Risk Engine REJECTED ${proposal.action} ${symbol} (${proposal.strategyName}).`,
          symbol,
          proposal.riskChecks.filter((c) => !c.passed).map((c) => c.rule).join(', ')
        );
        saveQuantState();
        res.status(422).json({ ok: false, executed: false, proposal, error: 'Unified Risk Engine rejected this proposal.' });
        return;
      }

      if (quantState.executionMode === 'manual_approval' && !body?.manualApprove) {
        proposal.status = 'PENDING_APPROVAL';
        quantState.proposals.unshift(proposal);
        quantState.proposals = quantState.proposals.slice(0, 50);
        appendAudit('info', 'AI_DECISION', `Queued ${proposal.action} ${symbol} for manual owner approval.`, symbol);
        saveQuantState();
        res.status(200).json({ ok: true, executed: false, proposal, message: 'Proposal queued for Manual Approval.' });
        return;
      }

      // UNIFIED LIVE & DEMO EXECUTION ROUTER
      const isLiveExecution = quantState.liveTradingEnabled && quantState.executionMode === 'live';
      const symDigits =
        SUPPORTED_FOREX_SYMBOLS[symbol]?.digits ?? SUPPORTED_CRYPTO_SYMBOLS[symbol]?.digits ?? 4;

      if (isLiveExecution) {
        // Attempt direct live broker/exchange execution first (OANDA for Forex, Bybit/Binance for Crypto)
        const liveDispatch = await dispatchLiveOrderToBrokerOrExchange({
          market,
          symbol,
          side: proposal.action,
          entryPrice: proposal.entryPrice,
          stopLoss: proposal.stopLoss,
          takeProfit: proposal.takeProfit,
          units: proposal.positionSizeUnits,
          riskUsd: proposal.riskUsd,
          digits: symDigits,
        });

        if (liveDispatch.dispatched && liveDispatch.status === 'FILLED_LIVE') {
          proposal.status = 'EXECUTED';
          quantState.proposals.unshift(proposal);
          quantState.proposals = quantState.proposals.slice(0, 50);
          quantState.recentOrderKeys[`${symbol}:${proposal.action}`] = Date.now();

          const fillPrice = liveDispatch.fillPrice || proposal.entryPrice;
          const position: QuantPosition = {
            id: `pos-live-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
            market,
            venue: liveDispatch.venue,
            symbol,
            strategyId: proposal.strategyId,
            side: proposal.action,
            entryPrice: fillPrice,
            currentPrice: fillPrice,
            stopLoss: proposal.stopLoss,
            takeProfit: proposal.takeProfit,
            units: proposal.positionSizeUnits,
            riskUsd: proposal.riskUsd,
            unrealizedPnlUsd: 0,
            realizedPnlUsd: 0,
            mode: 'live',
            status: 'OPEN',
            openedAt: Date.now(),
            externalOrderId: liveDispatch.externalOrderId,
          };
          quantState.positions.unshift(position);
          appendAudit('info', 'EXECUTION', `[LIVE FILLED] ${liveDispatch.message}`, symbol);
          saveQuantState();
          res.status(200).json({
            ok: true,
            executed: true,
            liveRoute: liveDispatch.venue,
            message: liveDispatch.message,
            proposal,
            position,
          });
          return;
        }

        if (liveDispatch.status === 'VENUE_ERROR') {
          appendAudit('warn', 'EXECUTION', `[LIVE VENUE ERROR] ${liveDispatch.venue}: ${liveDispatch.message}`, symbol);
          saveQuantState();
          res.status(502).json({
            ok: false,
            executed: false,
            error: `${liveDispatch.venue}: ${liveDispatch.message}`,
            proposal,
          });
          return;
        }

        // Forex Live fallback -> Queue immediately for connected MT4 / MT5 Native EA Bridge
        if (market === 'forex') {
          const dispatchId = `ea-${Date.now()}-${randomBytes(3).toString('hex')}`;
          const eaOrder: PendingEaOrder = {
            dispatchId,
            symbol,
            action: proposal.action,
            entryPrice: proposal.entryPrice,
            stopLoss: proposal.stopLoss,
            takeProfit: proposal.takeProfit,
            riskPct: quantState.riskConfig.riskPerTradePct,
            strategyId: proposal.strategyId,
            strategyName: proposal.strategyName,
            confidenceScore: proposal.confidenceScore,
            status: 'QUEUED',
            createdAt: Date.now(),
            expiresAt: Date.now() + 5 * 60 * 1000,
          };
          quantState.pendingEaOrders.unshift(eaOrder);
          quantState.pendingEaOrders = quantState.pendingEaOrders.slice(0, 30);
          quantState.recentOrderKeys[`${symbol}:${proposal.action}`] = Date.now();
          proposal.status = 'PENDING_APPROVAL';
          quantState.proposals.unshift(proposal);
          quantState.proposals = quantState.proposals.slice(0, 50);

          const hasLiveTerminal = quantState.connectedTerminals.some((t) => Date.now() - t.lastSeenAt < 5 * 60 * 1000);
          const msg = hasLiveTerminal
            ? `LIVE order queued (${dispatchId}) -> Connected MT4/MT5 EA will execute on your MetaTrader broker account within seconds.`
            : `LIVE order queued (${dispatchId}) for MT4/MT5 EA Bridge. Connect your MT4/MT5 EA (or add OANDA Live API in Live Connections) to execute real Forex trades.`;
          appendAudit('info', 'EA_BRIDGE', msg, symbol);
          saveQuantState();
          res.status(200).json({
            ok: true,
            executed: false,
            queuedForLiveVenue: true,
            eaOrder,
            proposal,
            message: msg,
          });
          return;
        }

        // On-Chain Crypto Live fallback -> Prepare Non-Custodial SafeWallet DEX Swap Ticket with MEV-Protected RPC (#15, #16)
        const ticketId = `dex-${Date.now()}-${randomBytes(3).toString('hex')}`;
        const inferredChain = symbol.startsWith('SOL') ? 'solana' : symbol.startsWith('BNB') ? 'bsc' : symbol.startsWith('ARB') ? 'arbitrum' : 'ethereum';
        const mevRoute = getMevProtectedRpcUrl(inferredChain);
        const dexTicket: PendingDexSwapTicket = {
          ticketId,
          symbol,
          action: proposal.action,
          entryPrice: proposal.entryPrice,
          stopLoss: proposal.stopLoss,
          takeProfit: proposal.takeProfit,
          notionalUsd: Number(Math.max(15, proposal.riskUsd * 4).toFixed(2)),
          strategyName: proposal.strategyName,
          confidenceScore: proposal.confidenceScore,
          status: 'AWAITING_WALLET_SIGN',
          mevProtectedRpc: mevRoute.rpcUrl,
          mevProvider: mevRoute.providerNote,
          createdAt: Date.now(),
        };
        quantState.pendingDexTickets.unshift(dexTicket);
        quantState.pendingDexTickets = quantState.pendingDexTickets.slice(0, 30);
        quantState.recentOrderKeys[`${symbol}:${proposal.action}`] = Date.now();
        proposal.status = 'PENDING_APPROVAL';
        quantState.proposals.unshift(proposal);
        quantState.proposals = quantState.proposals.slice(0, 50);
        const msg = `Non-Custodial LIVE DEX Swap Ticket (${ticketId}) ready for SafeWallet signing (or connect Binance/Bybit Trade-Only API in Live Connections for automated CEX fills).`;
        appendAudit('info', 'EXECUTION', msg, symbol);
        saveQuantState();
        res.status(200).json({
          ok: true,
          executed: false,
          queuedForLiveVenue: true,
          dexTicket,
          proposal,
          message: msg,
        });
        return;
      }

      // DEMO / PAPER MODE EXECUTION (Real live market prices, zero real-money risk)
      proposal.status = 'EXECUTED';
      quantState.proposals.unshift(proposal);
      quantState.proposals = quantState.proposals.slice(0, 50);
      quantState.recentOrderKeys[`${symbol}:${proposal.action}`] = Date.now();

      const position: QuantPosition = {
        id: `pos-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
        market,
        venue: market === 'forex' ? `MT5/${quantState.executionMode.toUpperCase()}` : `DEX/${quantState.executionMode.toUpperCase()}`,
        symbol,
        strategyId: proposal.strategyId,
        side: proposal.action,
        entryPrice: proposal.entryPrice,
        currentPrice: proposal.entryPrice,
        stopLoss: proposal.stopLoss,
        takeProfit: proposal.takeProfit,
        units: proposal.positionSizeUnits,
        riskUsd: proposal.riskUsd,
        unrealizedPnlUsd: 0,
        realizedPnlUsd: 0,
        mode: quantState.executionMode,
        status: 'OPEN',
        openedAt: Date.now(),
      };
      quantState.positions.unshift(position);
      appendAudit(
        'info',
        'EXECUTION',
        `Executed ${position.side} ${symbol} @ ${position.entryPrice.toFixed(4)} | SL ${position.stopLoss.toFixed(4)} | TP ${position.takeProfit.toFixed(4)} (${position.venue}).`,
        symbol
      );
      saveQuantState();

      res.status(200).json({ ok: true, executed: true, proposal, position });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Execution coordinator failed.' });
    }
  });

  // 4. Close Open Position at Live Mark Price
  app.post('/api/quant/positions/:id/close', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantUserAuth(req, res);
    if (!auth.ok) return;
    const pos = quantState.positions.find((p) => p.id === req.params.id && p.status === 'OPEN');
    if (!pos) {
      res.status(404).json({ ok: false, error: 'Open position not found.' });
      return;
    }

    let exitPrice = pos.currentPrice || pos.entryPrice;
    try {
      const candles = await fetchRealMarketCandles(pos.market, pos.symbol, '5m', 20);
      if (candles.length > 0) exitPrice = candles[candles.length - 1].close;
    } catch {
      // use last mark
    }

    const pnl = Number(((pos.side === 'BUY' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.units).toFixed(2));
    pos.currentPrice = exitPrice;
    pos.realizedPnlUsd = pnl;
    pos.unrealizedPnlUsd = 0;
    pos.status = 'CLOSED';
    pos.closedAt = Date.now();
    pos.closeReason = 'MANUAL_CLOSE';

    quantState.realizedPnlUsd = Number((quantState.realizedPnlUsd + pnl).toFixed(2));
    if (pos.market === 'forex') {
      quantState.forexEquityUsd = Number(Math.max(0, quantState.forexEquityUsd + pnl).toFixed(2));
    } else {
      quantState.onchainPortfolioUsd = Number(Math.max(0, quantState.onchainPortfolioUsd + pnl).toFixed(2));
    }
    rollDailyEquityIfNeeded();
    appendAudit('info', 'EXECUTION', `Closed ${pos.side} ${pos.symbol} @ ${exitPrice.toFixed(4)} | Realized P/L: $${pnl.toFixed(2)}.`, pos.symbol);
    saveQuantState();

    res.status(200).json({ ok: true, position: pos });
  });

  // 5. Real Walk-Forward Backtest & Monte Carlo Validation
  app.post('/api/quant/backtest', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as {
      market?: QuantMarketType;
      symbol?: string;
      interval?: string;
      strategyId?: string;
    };
    const market: QuantMarketType = body?.market === 'onchain' ? 'onchain' : 'forex';
    const symbol = String(body?.symbol || 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const interval = ['15m', '1h', '4h', '1d'].includes(String(body?.interval || '1h'))
      ? String(body?.interval || '1h')
      : '1h';
    const strategyId = String(body?.strategyId || 'ai_trend_following');

    try {
      const candles = await fetchRealMarketCandles(market, symbol, interval, 500);
      if (candles.length < 80) {
        res.status(502).json({ ok: false, error: `Not enough historical bars (${candles.length}) for walk-forward validation.` });
        return;
      }

      const costBps =
        (SUPPORTED_FOREX_SYMBOLS[symbol]?.spreadBps ?? SUPPORTED_CRYPTO_SYMBOLS[symbol]?.spreadBps ?? 5) + 3.5;

      const report = runWalkForwardBacktest(
        candles,
        strategyId,
        quantState.riskConfig.riskPerTradePct,
        costBps,
        market
      );

      const strat = quantState.strategies.find((s) => s.id === strategyId);
      if (strat) {
        strat.lastValidatedAt = Date.now();
        strat.lastOosWinRatePct = report.outOfSample.winRatePct;
        strat.lastOosProfitFactor = report.outOfSample.profitFactor;
        strat.liveEligible = report.validationVerdict === 'VALIDATED_FOR_PAPER_PROMOTION';
      }
      if (report.validationVerdict === 'VALIDATED_FOR_PAPER_PROMOTION') {
        quantState.modelValidated = true;
      }
      appendAudit(
        'info',
        'AI_DECISION',
        `Walk-forward validation on ${symbol} (${interval}) for ${strategyId}: OOS PF=${report.outOfSample.profitFactor}, DD=${report.outOfSample.maxDrawdownPct}%, Verdict=${report.validationVerdict}.`,
        symbol
      );
      saveQuantState();

      res.status(200).json({ ok: true, market, symbol, interval, strategyId, report });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Backtest engine error.' });
    }
  });

  // 6. On-Chain DEX Intelligence & Multi-Factor Token Security Scanner
  app.get('/api/quant/onchain/scan', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const chain = String(req.query.chain || 'base').toLowerCase().trim();
    const query = String(req.query.query || '').trim();
    if (!query) {
      res.status(400).json({ ok: false, error: 'Provide a token contract address or symbol to scan.' });
      return;
    }

    try {
      const result = await scanOnChainTokenIntelligence(chain, query);
      appendAudit(
        result.overallVerdict === 'HIGH_RISK_BLOCKED' ? 'warn' : 'info',
        'SECURITY',
        `On-chain scan (${result.chain}) ${result.token.symbol}: ${result.overallVerdict} | Liq $${Math.round(result.token.liquidityUsd).toLocaleString()}.`,
        result.token.symbol
      );
      saveQuantState();
      res.status(200).json({ ok: true, scan: result });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'On-chain scan failed.' });
    }
  });

  // 7. Admin Control Center (Engine Toggles, 12 Strategies, Conservative Risk Limits) — Founder Auth Enforced (#33)
  app.post('/api/quant/admin/config', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantAdminAuth(req, res);
    if (!auth.ok) return;
    const body = req.body as {
      forexEngineEnabled?: boolean;
      onchainEngineEnabled?: boolean;
      liveTradingEnabled?: boolean;
      autonomousBotRunning?: boolean;
      confirmLiveUnlock?: boolean;
      executionMode?: QuantExecutionMode;
      strategyToggle?: { id: string; enabled: boolean };
      riskConfig?: Partial<UnifiedRiskConfig>;
      confirmRiskIncrease?: boolean;
    };

    if (typeof body.forexEngineEnabled === 'boolean') {
      quantState.forexEngineEnabled = body.forexEngineEnabled;
    }
    if (typeof body.onchainEngineEnabled === 'boolean') {
      quantState.onchainEngineEnabled = body.onchainEngineEnabled;
    }
    if (typeof body.autonomousBotRunning === 'boolean') {
      quantState.autonomousBotRunning = body.autonomousBotRunning;
      appendAudit(
        'info',
        'ADMIN',
        `Autonomous 24/7 Bot Coordinator ${body.autonomousBotRunning ? 'STARTED' : 'PAUSED'} by owner.`
      );
    }
    if (typeof body.liveTradingEnabled === 'boolean') {
      if (body.liveTradingEnabled && !body.confirmLiveUnlock) {
        res.status(400).json({ ok: false, error: 'Explicit admin authorization (confirmLiveUnlock) is required to enable Live Trading.' });
        return;
      }
      quantState.liveTradingEnabled = body.liveTradingEnabled;
      appendAudit(
        body.liveTradingEnabled ? 'critical' : 'info',
        'ADMIN',
        `Admin ${body.liveTradingEnabled ? 'ENABLED' : 'DISABLED'} Live Trading authorization.`
      );
    }
    if (
      body.executionMode &&
      ['demo', 'paper', 'manual_approval', 'auto_paper', 'live'].includes(body.executionMode)
    ) {
      if (body.executionMode === 'live' && !quantState.liveTradingEnabled) {
        res.status(400).json({ ok: false, error: 'Enable Live Trading authorization before switching execution mode to Live.' });
        return;
      }
      quantState.executionMode = body.executionMode;
    }
    if (body.strategyToggle?.id) {
      const s = quantState.strategies.find((x) => x.id === body.strategyToggle!.id);
      if (s) {
        s.enabled = Boolean(body.strategyToggle.enabled);
        appendAudit('info', 'ADMIN', `Strategy ${s.name} ${s.enabled ? 'ENABLED' : 'DISABLED'}.`);
      }
    }
    if (body.riskConfig && typeof body.riskConfig === 'object') {
      const nextRisk = Number(body.riskConfig.riskPerTradePct ?? quantState.riskConfig.riskPerTradePct);
      const nextDaily = Number(body.riskConfig.maxDailyLossPct ?? quantState.riskConfig.maxDailyLossPct);
      const nextDd = Number(body.riskConfig.maxPortfolioDrawdownPct ?? quantState.riskConfig.maxPortfolioDrawdownPct);
      const increasingRisk =
        nextRisk > quantState.riskConfig.riskPerTradePct ||
        nextDaily > quantState.riskConfig.maxDailyLossPct ||
        nextDd > quantState.riskConfig.maxPortfolioDrawdownPct;
      if (increasingRisk && !body.confirmRiskIncrease) {
        res.status(400).json({ ok: false, error: 'Explicit admin authorization is required before increasing risk limits.' });
        return;
      }
      quantState.riskConfig = {
        ...quantState.riskConfig,
        riskPerTradePct: Math.max(0.1, Math.min(2.5, nextRisk)),
        maxDailyLossPct: Math.max(0.5, Math.min(6.0, nextDaily)),
        maxPortfolioDrawdownPct: Math.max(2.0, Math.min(15.0, nextDd)),
        maxOpenPositions: Math.max(1, Math.min(10, Math.round(Number(body.riskConfig.maxOpenPositions ?? quantState.riskConfig.maxOpenPositions)))),
        maxLeverage: Math.max(1, Math.min(30, Number(body.riskConfig.maxLeverage ?? quantState.riskConfig.maxLeverage))),
        maxSpreadBps: Math.max(2, Math.min(50, Number(body.riskConfig.maxSpreadBps ?? quantState.riskConfig.maxSpreadBps))),
        maxSlippageBps: Math.max(5, Math.min(100, Number(body.riskConfig.maxSlippageBps ?? quantState.riskConfig.maxSlippageBps))),
        requireHardStopLoss: true,
        forbidMartingaleGrid: true,
      };
      appendAudit('warn', 'ADMIN', `Updated Unified Risk Engine limits: Risk ${quantState.riskConfig.riskPerTradePct}% / Daily ${quantState.riskConfig.maxDailyLossPct}% / MaxDD ${quantState.riskConfig.maxPortfolioDrawdownPct}%.`);
    }

    saveQuantState();
    res.status(200).json({
      ok: true,
      engines: {
        forexEnabled: quantState.forexEngineEnabled,
        onchainEnabled: quantState.onchainEngineEnabled,
        liveTradingEnabled: quantState.liveTradingEnabled,
        autonomousBotRunning: quantState.autonomousBotRunning,
        autoScansCompleted: quantState.autoScansCompleted,
        lastAutoScanAt: quantState.lastAutoScanAt,
        executionMode: quantState.executionMode,
        killSwitchActive: quantState.killSwitchActive,
      },
      riskConfig: quantState.riskConfig,
      strategies: quantState.strategies,
    });
  });

  // 8. Emergency Global Kill-Switch — Founder Auth + Live Broker Order Cancellation + Multi-Channel Alert (#33, #37, #38)
  app.post('/api/quant/admin/kill-switch', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantAdminAuth(req, res);
    if (!auth.ok) return;
    const active = Boolean((req.body as { active?: unknown })?.active);
    const reason = String((req.body as { reason?: unknown })?.reason || (active ? 'Owner Emergency Shutdown' : '')).slice(0, 120);
    quantState.killSwitchActive = active;
    quantState.killSwitchReason = active ? reason : '';
    let brokerCancelSummary: { cancelledCount: number; venueReports: Array<{ venue: string; ok: boolean; detail: string }> } | null = null;
    if (active) {
      quantState.forexEngineEnabled = false;
      quantState.onchainEngineEnabled = false;
      quantState.liveTradingEnabled = false;
      const openSyms = quantState.positions.filter((p) => p.status === 'OPEN').map((p) => p.symbol);
      brokerCancelSummary = await cancelAllOpenBrokerOrders(openSyms).catch(() => ({
        cancelledCount: 0,
        venueReports: [],
      }));
      updateUserBotIsolationRecord(auth.actorId, {
        killSwitchActive: true,
        killSwitchReason: reason,
      });
      void dispatchEmergencyAlert({
        severity: 'critical',
        title: 'AHRAXHY EMERGENCY KILL-SWITCH ACTIVATED',
        message: `[${auth.actorId}] ${reason} | Open broker orders cancelled: ${brokerCancelSummary.cancelledCount}. All trading halted.`,
      });
    } else {
      updateUserBotIsolationRecord(auth.actorId, {
        killSwitchActive: false,
        killSwitchReason: '',
      });
    }
    appendAudit(
      active ? 'critical' : 'info',
      'RISK_ENGINE',
      active
        ? `EMERGENCY KILL-SWITCH ACTIVATED: ${reason} (Cancelled ${brokerCancelSummary?.cancelledCount ?? 0} live broker orders).`
        : 'Emergency Kill-Switch reset by Owner.'
    );
    saveQuantState();
    res.status(200).json({
      ok: true,
      killSwitchActive: quantState.killSwitchActive,
      killSwitchReason: quantState.killSwitchReason,
      brokerCancelSummary,
    });
  });

  // 9. Native MT4 / MT5 Expert Advisor Bridge (Heartbeat + Live Signal + Execution Report)
  app.post('/api/quant/ea/heartbeat', (req: Request, res: Response) => {
    if (!verifyEaBridgeRequest(req)) {
      res.status(401).json({ ok: false, error: 'Unauthorized EA Bridge key. Set X-EA-Bridge-Key matching AHRAXHY_EA_BRIDGE_SECRET.' });
      return;
    }
    const b = req.body as Partial<ConnectedEaTerminal>;
    const platform: 'MT4' | 'MT5' = b.platform === 'MT4' ? 'MT4' : 'MT5';
    const account = String(b.account || 'unknown').slice(0, 32);
    const symbol = String(b.symbol || 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    const id = `${platform}:${account}:${symbol}`;

    const record: ConnectedEaTerminal = {
      id,
      platform,
      account,
      broker: String(b.broker || 'MetaTrader Broker').slice(0, 48),
      symbol,
      equity: Number(b.equity || 0),
      balance: Number(b.balance || 0),
      openPositions: Math.max(0, Math.round(Number(b.openPositions || 0))),
      spreadPoints: Math.max(0, Number(b.spreadPoints || 0)),
      killSwitch: Boolean(b.killSwitch),
      lastSeenAt: Date.now(),
    };

    const idx = quantState.connectedTerminals.findIndex((t) => t.id === id);
    if (idx >= 0) quantState.connectedTerminals[idx] = record;
    else quantState.connectedTerminals.unshift(record);
    quantState.connectedTerminals = quantState.connectedTerminals.slice(0, 20);
    saveQuantState();

    res.status(200).json({
      ok: true,
      killSwitch: quantState.killSwitchActive,
      forexEngineEnabled: quantState.forexEngineEnabled,
      liveTradingEnabled: quantState.liveTradingEnabled,
      riskPerTradePct: quantState.riskConfig.riskPerTradePct,
    });
  });

  app.post('/api/quant/ea/signal', async (req: Request, res: Response) => {
    if (!verifyEaBridgeRequest(req)) {
      res.status(401).json({ ok: false, error: 'Unauthorized EA Bridge key.' });
      return;
    }
    const b = req.body as { platform?: string; symbol?: string; spreadPoints?: number; terminalId?: string };
    const symbol = String(b.symbol || 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!SUPPORTED_FOREX_SYMBOLS[symbol]) {
      res.status(200).json({ ok: true, approved: false, action: 'NO_TRADE', reason: `Symbol ${symbol} not in allowlist.` });
      return;
    }

    // Expire stale queued orders (> 5m)
    const now = Date.now();
    for (const q of quantState.pendingEaOrders) {
      if (q.status === 'QUEUED' && now > q.expiresAt) q.status = 'EXPIRED';
    }

    // Priority 1: Deliver any explicit queued LIVE dispatch order with Stale-Quote & Slippage Guard (#9, #10)
    const queued = quantState.pendingEaOrders.find(
      (q) => q.symbol === symbol && q.status === 'QUEUED' && now <= q.expiresAt
    );
    if (queued && !quantState.killSwitchActive && quantState.forexEngineEnabled) {
      const orderAgeMs = now - queued.createdAt;
      const liveMark = getWsLiveMarkPrice(symbol)?.price || realtimeMarketStream.getQuote(symbol)?.mid || 0;
      const driftBps =
        liveMark > 0 && queued.entryPrice > 0
          ? (Math.abs(liveMark - queued.entryPrice) / queued.entryPrice) * 10_000
          : 0;
      if (orderAgeMs > 90_000 || driftBps > quantState.riskConfig.maxSlippageBps) {
        queued.status = 'EXPIRED';
        appendAudit(
          'warn',
          'EA_BRIDGE',
          `[${b.platform || 'MT5'}] Expired stale/drifted EA order ${queued.dispatchId} (age ${Math.round(orderAgeMs / 1000)}s, drift ${driftBps.toFixed(1)}bps > ${quantState.riskConfig.maxSlippageBps}bps).`,
          symbol
        );
        saveQuantState();
      } else {
        queued.status = 'DELIVERED_TO_EA';
        queued.terminalId = String(b.terminalId || b.platform || 'MT5');
        appendAudit(
          'info',
          'EA_BRIDGE',
          `[${b.platform || 'MT5'}] Dispatched queued LIVE order ${queued.dispatchId}: ${queued.action} ${symbol} @ ${queued.entryPrice}.`,
          symbol
        );
        saveQuantState();
        res.status(200).json({
          ok: true,
          approved: true,
          dispatchId: queued.dispatchId,
          action: queued.action,
          entry: queued.entryPrice,
          stopLoss: queued.stopLoss,
          takeProfit: queued.takeProfit,
          riskPct: queued.riskPct,
          confidence: queued.confidenceScore,
          strategyId: queued.strategyId,
        });
        return;
      }
    }

    // Priority 2: Real-time AI Quant Brain evaluation for the polling MT4/MT5 terminal
    try {
      const candles = await fetchRealMarketCandles('forex', symbol, '15m', 120);
      const spreadBps = typeof b.spreadPoints === 'number' && b.spreadPoints > 0 ? b.spreadPoints * 0.15 : undefined;
      const { proposal } = analyzeCandlesWithQuantBrain({
        market: 'forex',
        symbol,
        timeframe: '15m',
        candles,
        spreadBpsOverride: spreadBps,
      });

      const approved = proposal.riskApproved && proposal.action !== 'NO_TRADE';
      const dispatchId = approved ? `ea-sig-${Date.now()}-${randomBytes(2).toString('hex')}` : '';
      if (approved) {
        quantState.pendingEaOrders.unshift({
          dispatchId,
          symbol,
          action: proposal.action as 'BUY' | 'SELL',
          entryPrice: proposal.entryPrice,
          stopLoss: proposal.stopLoss,
          takeProfit: proposal.takeProfit,
          riskPct: quantState.riskConfig.riskPerTradePct,
          strategyId: proposal.strategyId,
          strategyName: proposal.strategyName,
          confidenceScore: proposal.confidenceScore,
          status: 'DELIVERED_TO_EA',
          createdAt: now,
          expiresAt: now + 5 * 60 * 1000,
          terminalId: String(b.terminalId || b.platform || 'MT5'),
        });
        quantState.pendingEaOrders = quantState.pendingEaOrders.slice(0, 30);
      }

      appendAudit(
        'info',
        'EA_BRIDGE',
        `[${b.platform || 'MT5'}] Signal poll ${symbol} -> ${approved ? proposal.action : 'NO_TRADE'} (Conf ${proposal.confidenceScore}%).`,
        symbol
      );
      saveQuantState();

      res.status(200).json({
        ok: true,
        approved,
        dispatchId,
        action: approved ? proposal.action : 'NO_TRADE',
        entry: proposal.entryPrice,
        stopLoss: proposal.stopLoss,
        takeProfit: proposal.takeProfit,
        riskPct: quantState.riskConfig.riskPerTradePct,
        confidence: proposal.confidenceScore,
        regime: proposal.regime,
      });
    } catch (err) {
      res.status(502).json({ ok: false, approved: false, action: 'NO_TRADE', error: err instanceof Error ? err.message : 'Signal error' });
    }
  });

  // 9b. Two-Way MT4 / MT5 Execution Fill Confirmation Report
  app.post('/api/quant/ea/execution-report', (req: Request, res: Response) => {
    if (!verifyEaBridgeRequest(req)) {
      res.status(401).json({ ok: false, error: 'Unauthorized EA Bridge key.' });
      return;
    }
    const b = req.body as {
      platform?: string;
      account?: string;
      dispatchId?: string;
      ticket?: string | number;
      symbol?: string;
      action?: string;
      fillPrice?: number;
      stopLoss?: number;
      takeProfit?: number;
      lots?: number;
      riskUsd?: number;
    };
    const platform = b.platform === 'MT4' ? 'MT4' : 'MT5';
    const symbol = String(b.symbol || 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const side: 'BUY' | 'SELL' = String(b.action || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
    const fillPrice = Number(b.fillPrice || 0);
    const stopLoss = Number(b.stopLoss || 0);
    const takeProfit = Number(b.takeProfit || 0);
    const ticket = String(b.ticket || `mt-${Date.now()}`);

    if (!Number.isFinite(fillPrice) || fillPrice <= 0) {
      res.status(400).json({ ok: false, error: 'Valid fillPrice required in execution report.' });
      return;
    }

    if (b.dispatchId) {
      const q = quantState.pendingEaOrders.find((x) => x.dispatchId === b.dispatchId);
      if (q) {
        q.status = 'FILLED_ON_MT';
        q.brokerTicket = ticket;
      }
    }

    const pos: QuantPosition = {
      id: `pos-mt-${Date.now()}-${randomBytes(2).toString('hex')}`,
      market: 'forex',
      venue: `${platform}/LIVE#${String(b.account || 'EA').slice(0, 12)}`,
      symbol,
      strategyId: 'mt_ea_bridge',
      side,
      entryPrice: fillPrice,
      currentPrice: fillPrice,
      stopLoss,
      takeProfit,
      units: Math.max(0.01, Number(b.lots || 0.01)),
      riskUsd: Math.max(1, Number(b.riskUsd || (quantState.forexEquityUsd * quantState.riskConfig.riskPerTradePct) / 100)),
      unrealizedPnlUsd: 0,
      realizedPnlUsd: 0,
      mode: 'live',
      status: 'OPEN',
      openedAt: Date.now(),
      externalOrderId: ticket,
    };
    quantState.positions.unshift(pos);
    appendAudit(
      'info',
      'EA_BRIDGE',
      `[${platform} LIVE FILL] Ticket #${ticket}: ${side} ${symbol} @ ${fillPrice} | SL ${stopLoss} | TP ${takeProfit}.`,
      symbol
    );
    saveQuantState();
    res.status(200).json({ ok: true, position: pos });
  });

  // 10. Download Native Compilable MT4 (.mq4) and MT5 (.mq5) EAs
  app.get('/api/quant/ea/download/:platform', (req: Request, res: Response) => {
    const plat = String(req.params.platform || '').toLowerCase();
    const map: Record<string, { relPath: string; filename: string }> = {
      mt4: { relPath: path.join('mt4', 'AhraxhyQuantAI_MT4.mq4'), filename: 'AhraxhyQuantAI_MT4.mq4' },
      mt5: { relPath: path.join('mt5', 'AhraxhyQuantAI_MT5.mq5'), filename: 'AhraxhyQuantAI_MT5.mq5' },
    };
    const target = map[plat];
    if (!target) {
      res.status(400).json({ ok: false, error: 'Unsupported platform. Use mt4 or mt5.' });
      return;
    }
    const resolved = path.resolve(EA_BASE_DIR, target.relPath);
    if (!resolved.startsWith(EA_BASE_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ ok: false, error: 'EA source file not found.' });
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${target.filename}"`);
    res.send(fs.readFileSync(resolved, 'utf8'));
  });

  // 11. Live Broker & Exchange Connectors Vault (OANDA Forex, Binance Spot, Bybit V5)
  app.get('/api/quant/live/connectors', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      connectors: listPublicLiveConnectors(),
      connectedTerminals: quantState.connectedTerminals,
      pendingEaOrders: quantState.pendingEaOrders.slice(0, 20),
      pendingDexTickets: quantState.pendingDexTickets.slice(0, 20),
      bridgeSecretConfigured: Boolean(String(process.env.AHRAXHY_EA_BRIDGE_SECRET || '').trim()),
    });
  });

  app.post('/api/quant/live/connectors', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantAdminAuth(req, res);
    if (!auth.ok) return;
    const b = req.body as {
      venue?: LiveConnectorVenue;
      label?: string;
      apiKey?: string;
      apiSecret?: string;
      accountId?: string;
      testnet?: boolean;
    };
    const result = await saveAndVerifyLiveConnector({
      venue: b.venue as LiveConnectorVenue,
      label: b.label,
      apiKey: String(b.apiKey || ''),
      apiSecret: b.apiSecret,
      accountId: b.accountId,
      testnet: Boolean(b.testnet),
    });
    if (!result.ok) {
      appendAudit('warn', 'SECURITY', `Live connector verification failed (${String(b.venue || 'unknown')}): ${result.error}`);
      saveQuantState();
      res.status(400).json(result);
      return;
    }
    if (result.connector?.lastBalanceUsd && result.connector.lastBalanceUsd > 0) {
      if (result.connector.venue === 'oanda') {
        quantState.forexEquityUsd = result.connector.lastBalanceUsd;
      } else {
        quantState.onchainPortfolioUsd = result.connector.lastBalanceUsd;
      }
    }
    appendAudit('info', 'ADMIN', `Verified & connected LIVE venue: ${result.connector?.label} (${result.connector?.lastMessage}).`);
    saveQuantState();
    res.status(200).json(result);
  });

  app.post('/api/quant/live/connectors/:id/test', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantAdminAuth(req, res);
    if (!auth.ok) return;
    const out = await retestLiveConnector(String(req.params.id || ''));
    res.status(out.ok ? 200 : 400).json(out);
  });

  app.delete('/api/quant/live/connectors/:id', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantAdminAuth(req, res);
    if (!auth.ok) return;
    const removed = deleteLiveConnector(String(req.params.id || ''));
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Connector not found.' });
      return;
    }
    appendAudit('info', 'ADMIN', `Disconnected live broker/exchange connector (${req.params.id}).`);
    saveQuantState();
    res.status(200).json({ ok: true });
  });

  // 12. Non-Custodial On-Chain DEX Transaction Confirmation Report (Client-Signed SafeWallet Tx)
  app.post('/api/quant/onchain/tx-report', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantUserAuth(req, res);
    if (!auth.ok) return;
    const b = req.body as { ticketId?: string; txHash?: string; chain?: string; fillPrice?: number };
    const ticket = quantState.pendingDexTickets.find((t) => t.ticketId === b.ticketId);
    const txHash = String(b.txHash || '').trim();
    if (!ticket) {
      res.status(404).json({ ok: false, error: 'DEX swap ticket not found.' });
      return;
    }
    if (!/^0x[a-fA-F0-9]{64}$/.test(txHash) && !/^[1-9A-HJ-NP-Za-km-z]{64,96}$/.test(txHash)) {
      res.status(400).json({ ok: false, error: 'Provide a valid EVM (0x...) or Solana transaction signature hash.' });
      return;
    }
    ticket.status = 'BROADCAST_CONFIRMED';
    ticket.txHash = txHash;

    const entry = Number(b.fillPrice || ticket.entryPrice);
    const pos: QuantPosition = {
      id: `pos-dex-${Date.now()}-${randomBytes(2).toString('hex')}`,
      market: 'onchain',
      venue: `DEX/${String(b.chain || 'ONCHAIN').toUpperCase()}`,
      symbol: ticket.symbol,
      strategyId: 'onchain_dex_signed',
      side: ticket.action,
      entryPrice: entry,
      currentPrice: entry,
      stopLoss: ticket.stopLoss,
      takeProfit: ticket.takeProfit,
      units: Number((ticket.notionalUsd / Math.max(1e-8, entry)).toFixed(6)),
      riskUsd: Number((ticket.notionalUsd * 0.25).toFixed(2)),
      unrealizedPnlUsd: 0,
      realizedPnlUsd: 0,
      mode: 'live',
      status: 'OPEN',
      openedAt: Date.now(),
      externalOrderId: txHash,
    };
    quantState.positions.unshift(pos);
    appendAudit('info', 'EXECUTION', `[ON-CHAIN LIVE TX] Confirmed SafeWallet DEX ${ticket.action} ${ticket.symbol} | Tx ${txHash.slice(0, 14)}...`, ticket.symbol);
    saveQuantState();
    res.status(200).json({ ok: true, ticket, position: pos });
  });

  // 13. Manual Trigger for Multi-Market Autonomous Live Bot Scan Cycle
  app.post('/api/quant/daemon/scan-now', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = await requireQuantAdminAuth(req, res);
    if (!auth.ok) return;
    const summary = await runAutonomousBotCycle(true);
    res.status(200).json({ ok: true, ...summary });
  });

  // 14. Institutional Hardening & Reliability Live Audit Telemetry (#1–#40)
  app.get('/api/quant/hardening-audit', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      ok: true,
      hardenedAt: Date.now(),
      atomicStorage: true,
      encryption: getEncryptionHardeningStatus(),
      idempotencyLedger: getIdempotencyLedgerStats(),
      websocketStream: getWsStreamStatus(),
      multiTenantUsersIsolated: listIsolatedUsersCount(),
      newsBlackoutForex: checkEconomicNewsBlackout('forex'),
      lastBrokerMarginReconciliation: lastBrokerMarginReport,
      recentEmergencyAlerts: getRecentEmergencyAlerts(10),
      boundedCandleCacheSize: candleCache.size,
      maxCandleCacheEntries: 60,
    });
  });

  // Start 24/7 Autonomous Live Position Monitor + Multi-Bot Coordinator Daemon
  startAutonomousQuantCoordinator();
}

// ============================================================================
// 24/7 AUTONOMOUS LIVE POSITION MONITOR & MULTI-MARKET BOT COORDINATOR DAEMON
// ============================================================================
let coordinatorStarted = false;
let autoScanInFlight = false;
let scanCursor = 0;

const AUTONOMOUS_SCAN_UNIVERSE: Array<{ market: QuantMarketType; symbol: string }> = [
  { market: 'forex', symbol: 'XAUUSD' },
  { market: 'forex', symbol: 'EURUSD' },
  { market: 'forex', symbol: 'GBPUSD' },
  { market: 'forex', symbol: 'USDJPY' },
  { market: 'onchain', symbol: 'BTCUSDT' },
  { market: 'onchain', symbol: 'ETHUSDT' },
  { market: 'onchain', symbol: 'SOLUSDT' },
  { market: 'onchain', symbol: 'BNBUSDT' },
];

async function monitorOpenPositionsAndCircuitBreakers(): Promise<number> {
  const openPositions = quantState.positions.filter((p) => p.status === 'OPEN');
  if (openPositions.length === 0) return 0;

  let changed = false;
  let closedCount = 0;

  for (const pos of openPositions) {
    let liveMark = getWsLiveMarkPrice(pos.symbol)?.price || realtimeMarketStream.getQuote(pos.symbol)?.mid || 0;
    if (!liveMark) {
      try {
        const recent = await fetchRealMarketCandles(pos.market, pos.symbol, '5m', 8);
        if (recent.length > 0) liveMark = recent[recent.length - 1].close;
      } catch {
        continue;
      }
    }
    if (!Number.isFinite(liveMark) || liveMark <= 0) continue;

    pos.currentPrice = liveMark;
    const rawPnl = (pos.side === 'BUY' ? liveMark - pos.entryPrice : pos.entryPrice - liveMark) * pos.units;
    pos.unrealizedPnlUsd = Number(rawPnl.toFixed(2));
    changed = true;

    // Auto Break-Even (+1.0R) & Trailing Stop (+1.25R)
    const initialRiskDist = Math.abs(pos.entryPrice - pos.stopLoss);
    if (initialRiskDist > 0) {
      const favorableMove = pos.side === 'BUY' ? liveMark - pos.entryPrice : pos.entryPrice - liveMark;
      if (!pos.breakevenLocked && favorableMove >= initialRiskDist) {
        pos.stopLoss = pos.entryPrice;
        pos.breakevenLocked = true;
        appendAudit('info', 'RISK_ENGINE', `[AUTO BE] Moved ${pos.symbol} Stop-Loss to Break-Even (${pos.entryPrice.toFixed(4)}).`, pos.symbol);
      } else if (pos.breakevenLocked && favorableMove >= initialRiskDist * 1.25) {
        const trailDist = initialRiskDist * 0.65;
        const candidateSl = pos.side === 'BUY' ? liveMark - trailDist : liveMark + trailDist;
        const improves = pos.side === 'BUY' ? candidateSl > pos.stopLoss : candidateSl < pos.stopLoss;
        if (improves) {
          pos.stopLoss = Number(candidateSl.toFixed(5));
          pos.trailingSlActive = true;
        }
      }
    }

    // Hard Stop-Loss / Take-Profit Auto-Close Trigger
    const hitSl = pos.stopLoss > 0 && (pos.side === 'BUY' ? liveMark <= pos.stopLoss : liveMark >= pos.stopLoss);
    const hitTp = pos.takeProfit > 0 && (pos.side === 'BUY' ? liveMark >= pos.takeProfit : liveMark <= pos.takeProfit);

    if (hitSl || hitTp) {
      const exitPrice = hitTp ? pos.takeProfit : pos.stopLoss;
      const pnl = Number(((pos.side === 'BUY' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice) * pos.units).toFixed(2));
      pos.currentPrice = exitPrice;
      pos.realizedPnlUsd = pnl;
      pos.unrealizedPnlUsd = 0;
      pos.status = 'CLOSED';
      pos.closedAt = Date.now();
      pos.closeReason = hitTp ? 'TAKE_PROFIT_HIT' : pos.breakevenLocked ? 'BREAKEVEN_TRAIL_STOP' : 'HARD_STOP_LOSS';

      quantState.realizedPnlUsd = Number((quantState.realizedPnlUsd + pnl).toFixed(2));
      if (pos.market === 'forex') {
        quantState.forexEquityUsd = Number(Math.max(0, quantState.forexEquityUsd + pnl).toFixed(2));
      } else {
        quantState.onchainPortfolioUsd = Number(Math.max(0, quantState.onchainPortfolioUsd + pnl).toFixed(2));
      }
      closedCount++;
      appendAudit(
        hitTp ? 'info' : 'warn',
        'EXECUTION',
        `[AUTO CLOSE: ${pos.closeReason}] ${pos.side} ${pos.symbol} @ ${exitPrice.toFixed(4)} | P/L: $${pnl.toFixed(2)}.`,
        pos.symbol
      );
    }
  }

  // Live Broker Margin / Liquidation Health Reconciliation (throttled every 60s when live mode active, #11, #36)
  if (quantState.liveTradingEnabled && Date.now() - lastBrokerMarginCheckAt >= 60_000) {
    lastBrokerMarginCheckAt = Date.now();
    try {
      const marginRep = await reconcileBrokerPositionsAndMargin();
      lastBrokerMarginReport = marginRep;
      if (marginRep.criticalMarginDanger && !quantState.killSwitchActive) {
        quantState.killSwitchActive = true;
        quantState.killSwitchReason = `MARGIN DANGER AUTO-KILL: ${marginRep.dangerReason || 'Broker margin >= 75%'}`;
        quantState.forexEngineEnabled = false;
        quantState.onchainEngineEnabled = false;
        quantState.liveTradingEnabled = false;
        const openSyms = quantState.positions.filter((p) => p.status === 'OPEN').map((p) => p.symbol);
        await cancelAllOpenBrokerOrders(openSyms).catch(() => null);
        appendAudit('critical', 'RISK_ENGINE', quantState.killSwitchReason);
        void dispatchEmergencyAlert({
          severity: 'critical',
          title: 'AHRAXHY MARGIN LIQUIDATION PROTECTION TRIPPED',
          message: `[margin-reconciler] ${quantState.killSwitchReason}`,
        });
        changed = true;
      }
    } catch {
      // non-fatal broker check error
    }
  }

  // Check Global Daily Loss & Portfolio Max Drawdown Circuit Breakers
  rollDailyEquityIfNeeded();
  const unrealized = quantState.positions
    .filter((p) => p.status === 'OPEN')
    .reduce((acc, p) => acc + p.unrealizedPnlUsd, 0);
  const totalEq = quantState.forexEquityUsd + quantState.onchainPortfolioUsd + unrealized;
  const dailyLossPct =
    quantState.dailyStartEquityUsd > 0
      ? Math.max(0, ((quantState.dailyStartEquityUsd - totalEq) / quantState.dailyStartEquityUsd) * 100)
      : 0;
  const ddPct =
    quantState.peakEquityUsd > 0
      ? Math.max(0, ((quantState.peakEquityUsd - totalEq) / quantState.peakEquityUsd) * 100)
      : 0;

  if (
    !quantState.killSwitchActive &&
    (dailyLossPct >= quantState.riskConfig.maxDailyLossPct || ddPct >= quantState.riskConfig.maxPortfolioDrawdownPct)
  ) {
    quantState.killSwitchActive = true;
    quantState.killSwitchReason = `Auto Risk Circuit Breaker: Daily Loss ${dailyLossPct.toFixed(2)}% / DD ${ddPct.toFixed(2)}%`;
    quantState.forexEngineEnabled = false;
    quantState.onchainEngineEnabled = false;
    quantState.liveTradingEnabled = false;
    const openSyms = quantState.positions.filter((p) => p.status === 'OPEN').map((p) => p.symbol);
    await cancelAllOpenBrokerOrders(openSyms).catch(() => null);
    appendAudit('critical', 'RISK_ENGINE', `AUTOMATIC KILL-SWITCH TRIGGERED: ${quantState.killSwitchReason}`);
    void dispatchEmergencyAlert({
      severity: 'critical',
      title: 'AHRAXHY DRAWDOWN CIRCUIT BREAKER TRIPPED',
      message: `[risk-engine] ${quantState.killSwitchReason}`,
    });
    changed = true;
  }

  if (changed) saveQuantState();
  return closedCount;
}

async function runAutonomousBotCycle(forceMulti = false): Promise<{
  scanned: string[];
  dispatched: number;
  closedByGuard: number;
}> {
  if (autoScanInFlight) return { scanned: [], dispatched: 0, closedByGuard: 0 };
  autoScanInFlight = true;
  const scanned: string[] = [];
  let dispatched = 0;

  try {
    const closedByGuard = await monitorOpenPositionsAndCircuitBreakers();
    if (quantState.killSwitchActive || (!quantState.autonomousBotRunning && !forceMulti)) {
      return { scanned, dispatched, closedByGuard };
    }

    const targets = forceMulti
      ? AUTONOMOUS_SCAN_UNIVERSE.slice(0, 4)
      : [AUTONOMOUS_SCAN_UNIVERSE[scanCursor++ % AUTONOMOUS_SCAN_UNIVERSE.length]];

    for (const item of targets) {
      if (item.market === 'forex' && !quantState.forexEngineEnabled) continue;
      if (item.market === 'onchain' && !quantState.onchainEngineEnabled) continue;

      try {
        const candles = await fetchRealMarketCandles(item.market, item.symbol, '15m', 120);
        if (candles.length < 40) continue;
        scanned.push(item.symbol);

        const { proposal } = analyzeCandlesWithQuantBrain({
          market: item.market,
          symbol: item.symbol,
          timeframe: '15m',
          candles,
        });

        // Only auto-execute high-conviction Risk-Engine-approved setups (confidence >= 68)
        if (proposal.action === 'NO_TRADE' || !proposal.riskApproved || proposal.confidenceScore < 68) {
          continue;
        }
        if (quantState.executionMode === 'manual_approval') {
          proposal.status = 'PENDING_APPROVAL';
          quantState.proposals.unshift(proposal);
          quantState.proposals = quantState.proposals.slice(0, 50);
          continue;
        }

        const isLive = quantState.liveTradingEnabled && quantState.executionMode === 'live';
        const digits =
          SUPPORTED_FOREX_SYMBOLS[item.symbol]?.digits ?? SUPPORTED_CRYPTO_SYMBOLS[item.symbol]?.digits ?? 4;

        if (isLive) {
          const liveOut = await dispatchLiveOrderToBrokerOrExchange({
            market: item.market,
            symbol: item.symbol,
            side: proposal.action,
            entryPrice: proposal.entryPrice,
            stopLoss: proposal.stopLoss,
            takeProfit: proposal.takeProfit,
            units: proposal.positionSizeUnits,
            riskUsd: proposal.riskUsd,
            digits,
          });
          if (liveOut.dispatched && liveOut.status === 'FILLED_LIVE') {
            quantState.recentOrderKeys[`${item.symbol}:${proposal.action}`] = Date.now();
            quantState.positions.unshift({
              id: `pos-auto-live-${Date.now()}-${randomBytes(2).toString('hex')}`,
              market: item.market,
              venue: liveOut.venue,
              symbol: item.symbol,
              strategyId: proposal.strategyId,
              side: proposal.action,
              entryPrice: liveOut.fillPrice || proposal.entryPrice,
              currentPrice: liveOut.fillPrice || proposal.entryPrice,
              stopLoss: proposal.stopLoss,
              takeProfit: proposal.takeProfit,
              units: proposal.positionSizeUnits,
              riskUsd: proposal.riskUsd,
              unrealizedPnlUsd: 0,
              realizedPnlUsd: 0,
              mode: 'live',
              status: 'OPEN',
              openedAt: Date.now(),
              externalOrderId: liveOut.externalOrderId,
            });
            appendAudit('info', 'EXECUTION', `[AUTO LIVE FILL] ${liveOut.message}`, item.symbol);
            dispatched++;
          } else if (item.market === 'forex') {
            const hasActiveEa = quantState.connectedTerminals.some((t) => Date.now() - t.lastSeenAt < 5 * 60 * 1000);
            if (hasActiveEa) {
              const dispatchId = `ea-auto-${Date.now()}-${randomBytes(2).toString('hex')}`;
              quantState.pendingEaOrders.unshift({
                dispatchId,
                symbol: item.symbol,
                action: proposal.action,
                entryPrice: proposal.entryPrice,
                stopLoss: proposal.stopLoss,
                takeProfit: proposal.takeProfit,
                riskPct: quantState.riskConfig.riskPerTradePct,
                strategyId: proposal.strategyId,
                strategyName: proposal.strategyName,
                confidenceScore: proposal.confidenceScore,
                status: 'QUEUED',
                createdAt: Date.now(),
                expiresAt: Date.now() + 5 * 60 * 1000,
              });
              quantState.pendingEaOrders = quantState.pendingEaOrders.slice(0, 30);
              quantState.recentOrderKeys[`${item.symbol}:${proposal.action}`] = Date.now();
              appendAudit('info', 'EA_BRIDGE', `[AUTO LIVE QUEUE] Dispatched ${proposal.action} ${item.symbol} (${dispatchId}) to connected MT4/MT5 EA.`, item.symbol);
              dispatched++;
            }
          }
        } else if (quantState.executionMode === 'auto_paper' || quantState.executionMode === 'demo') {
          quantState.recentOrderKeys[`${item.symbol}:${proposal.action}`] = Date.now();
          quantState.positions.unshift({
            id: `pos-auto-${Date.now()}-${randomBytes(2).toString('hex')}`,
            market: item.market,
            venue: item.market === 'forex' ? 'MT5/AUTO_DEMO' : 'DEX/AUTO_DEMO',
            symbol: item.symbol,
            strategyId: proposal.strategyId,
            side: proposal.action,
            entryPrice: proposal.entryPrice,
            currentPrice: proposal.entryPrice,
            stopLoss: proposal.stopLoss,
            takeProfit: proposal.takeProfit,
            units: proposal.positionSizeUnits,
            riskUsd: proposal.riskUsd,
            unrealizedPnlUsd: 0,
            realizedPnlUsd: 0,
            mode: quantState.executionMode,
            status: 'OPEN',
            openedAt: Date.now(),
          });
          appendAudit('info', 'EXECUTION', `[AUTO DEMO] Opened ${proposal.action} ${item.symbol} (${proposal.strategyName}, Conf ${proposal.confidenceScore}%).`, item.symbol);
          dispatched++;
        }
      } catch {
        // non-fatal per-symbol scan error
      }
    }

    quantState.autoScansCompleted += 1;
    quantState.lastAutoScanAt = Date.now();
    saveQuantState();
    return { scanned, dispatched, closedByGuard };
  } finally {
    autoScanInFlight = false;
  }
}

function startAutonomousQuantCoordinator(): void {
  if (coordinatorStarted) return;
  coordinatorStarted = true;
  // Boot real-time WebSocket mark price stream (Coinbase global WS — zero US geo-block, #8)
  startLiveMarkWebSocketStream();
  // Position SL/TP/Break-Even/Drawdown monitor every 20s
  setInterval(() => {
    void monitorOpenPositionsAndCircuitBreakers();
  }, 20_000);
  // Autonomous multi-market bot scanner every 45s
  setInterval(() => {
    void runAutonomousBotCycle(false);
  }, 45_000);
}

/**
 * Invoked by `/api/cron/heartbeat` (cPanel 24/7 Cron Job) to guarantee position monitors
 * and autonomous multi-market bot scans execute continuously on self-hosted servers.
 */
export async function runAhraxhyCronHeartbeatTick(): Promise<{
  autonomousBotRunning: boolean;
  executionMode: string;
  liveTradingEnabled: boolean;
  openPositionsCount: number;
  autoScansCompleted: number;
  lastAutoScanAt: number | null;
  tickResult: { scannedSymbols: string[]; dispatched: number; closedByGuard: number };
}> {
  const cycleRes = await runAutonomousBotCycle(false);

  return {
    autonomousBotRunning: Boolean(quantState.autonomousBotRunning),
    executionMode: quantState.executionMode,
    liveTradingEnabled: Boolean(quantState.liveTradingEnabled),
    openPositionsCount: quantState.positions.filter((p) => p.status === 'OPEN').length,
    autoScansCompleted: quantState.autoScansCompleted,
    lastAutoScanAt: quantState.lastAutoScanAt || null,
    tickResult: {
      scannedSymbols: cycleRes.scanned,
      dispatched: cycleRes.dispatched,
      closedByGuard: cycleRes.closedByGuard,
    },
  };
}
