import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  auth,
  BotCloudStatePayload,
  getFirebaseAuthHeaders,
  loadBotCloudState,
  saveBotCloudState,
} from '../lib/firebase';
import {
  Activity,
  AlertOctagon,
  ArrowUpRight,
  BarChart3,
  Bell,
  BellOff,
  Blocks,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  CreditCard,
  Crown,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  Infinity as InfinityIcon,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  OctagonAlert,
  Plug,
  Power,
  Radar,
  RefreshCw,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
  Wallet,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { ethers } from 'ethers';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import { BROKER_BUYABLE_COINS, VirtualCardRecord } from '../catalog/virtualCards';
import { ChainId, TokenAsset } from '../types/wallet';
import {
  copyTextSafe,
  FIAT_META,
  formatFiat,
  formatTokenAmount,
  formatTokenPrice,
  getExplorerTxUrl,
  shortenAddress,
} from '../utils/cryptoEngine';
import { OhlcvCandle } from './TradingChart';
import { ForexPairSpec, ForexTradingStyleId, formatForexRate } from '../catalog/forexCatalog';
import {
  ActiveChartTradeLine,
  analyzeSmartMoneyConcepts,
  AutoSniperConfig,
  BotEngineSpeedMode,
  BotJournalTrade,
  BotOrderType,
  BotTradingMode,
  buildTwapPlan,
  checkPortfolioCorrelationConflict,
  CloudDaemonWatcher,
  CoachFixActionId,
  computeChandelierAtrTrailingStop,
  computeDynamicKellyAndEquityGuard,
  computeJournalStats,
  computeMetaLabelingScore,
  computeVolatilityAdjustedSizing,
  computeVolumeProfileAndCvd,
  createDefaultPropFirmConfig,
  createLiveDcaSession,
  createLiveGridSession,
  CustomStrategySpec,
  EconomicCalendarResponse,
  evaluateCustomStrategyOnQuant,
  evaluateMultiTimeframeConfluence,
  evaluatePropFirmGuard,
  FleetBackupSpec,
  GridBotConfig,
  HyperoptCandidate,
  LiveDcaSession,
  LiveGridSession,
  MarketRegimeType,
  PaperPosition,
  PendingLimitOrder,
  playBotAlertTone,
  PropFirmGuardConfig,
  PropFirmPresetId,
  QuantSnapshotInput,
  ScreenerPairItem,
  sendBotBrowserNotification,
  SmartDcaConfig,
  stepLiveDcaSession,
  stepLiveGridSession,
  TrailingBuyOrder,
} from '../lib/botProEngine';
import {
  BacktestDeskView,
  CloudDaemonView,
  JournalAnalyticsView,
  NewsBlackoutBar,
} from './AhraxhyProModules';
import {
  ConnectorsHubView,
  MarketplaceView,
  StrategyStudioView,
} from './AhraxhyStudioModules';
import { AlphaIntelligenceView } from './AhraxhyAlphaModules';
import { AhraxhyInstitutionalDesk } from './AhraxhyInstitutionalDesk';

const NATIVE_SENTINEL = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const EVM_CHAINS: ChainId[] = ['ethereum', 'bsc', 'polygon', 'arbitrum', 'avalanche'];
const SAVED_SESSION_TOKEN_KEY = 'ahraxhy_bot_session_token_v1';

function readSavedSessionToken(): string {
  try {
    return (window.localStorage.getItem(SAVED_SESSION_TOKEN_KEY) || '').trim();
  } catch {
    return '';
  }
}

function writeSavedSessionToken(token: string | null) {
  try {
    if (token) {
      window.localStorage.setItem(SAVED_SESSION_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(SAVED_SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

async function readJsonSafe<T>(res: Response): Promise<T & { error?: string }> {
  const raw = await res.text();
  const trimmed = raw.trim();
  if (!trimmed) {
    return { error: `Empty server response (HTTP ${res.status}). Retrying safely.` } as T & { error?: string };
  }
  if (trimmed.startsWith('<') || /^<!doctype/i.test(trimmed)) {
    return {
      error:
        res.status >= 500
          ? `Server busy or restarting (HTTP ${res.status}). Holding capital safely — retry shortly.`
          : `Unexpected gateway response (HTTP ${res.status}). Please refresh or retry.`,
    } as T & { error?: string };
  }
  try {
    return JSON.parse(trimmed) as T & { error?: string };
  } catch {
    return { error: `Invalid server response (HTTP ${res.status}). Holding capital safely.` } as T & {
      error?: string;
    };
  }
}

export interface AhraxhySignal {
  action: 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL';
  direction: 'BULLISH_HIGH' | 'BEARISH_LOW' | 'NEUTRAL_RANGE';
  confidence: number;
  entryPriceUsd: number;
  limitEntryPriceUsd?: number;
  stopLossUsd: number;
  tp1PriceUsd?: number;
  tp2PriceUsd?: number;
  takeProfitUsd: number;
  riskRewardRatio: number;
  strategyMode: string;
  technicalConfluence: string[];
  researchSummary: string;
  keyRisks: string;
  investorHorizonNote: string;
  gridLevels?: number[];
  smcZones?: Array<{ id?: string; kind: string; top: number; bottom: number }>;
  pocUsd?: number;
  vahUsd?: number;
  valUsd?: number;
  marketRegime?: MarketRegimeType;
  activeTradeLines?: ActiveChartTradeLine[];
}

interface AhraxhyPlanLimits {
  dailyScans: number | null;
  minScanSeconds: number;
  maxStakeUsd: number | null;
  allowInvestingDca: boolean;
  allowAggressiveAlpha: boolean;
  allowWebResearch: boolean;
  thinkingDepth: 'LOW' | 'MEDIUM' | 'HIGH';
  maxConfidenceGate: number;
  maxDailyLossPct: number;
  maxStopLossPct: number;
  minSafetyScore: number;
  minRiskRewardRatio: number;
  maxAtrPct: number;
  trailingProfitLock: boolean;
  breakevenGuard: boolean;
}

interface AhraxhyPublicPlan {
  id: 'monthly' | 'quarterly' | 'annual';
  name: string;
  tagline: string;
  priceUsd: number;
  durationDays: number;
  savingsUsd: number;
  badge?: string;
  features: string[];
  limitations: string[];
  upgradeHook: string;
  limits: AhraxhyPlanLimits;
}

const FALLBACK_PLAN_CATALOG: AhraxhyPublicPlan[] = [
  {
    id: 'monthly',
    name: 'Free Paper Tier',
    tagline: 'Risk-Capped Autonomous Desk · Paper & Quant Sandbox',
    priceUsd: 0,
    durationDays: 30,
    savingsUsd: 0,
    badge: 'FREE PAPER TIER · $0/MO',
    features: [
      'Deterministic Quant Engine (MTF 4H/1D Confluence + OBI/CVD/Funding)',
      'Real-Time Binance/Bybit WebSocket Price Feeds (Zero HTTP Polling)',
      '1m Intrabar Quant Backtester with Maker/Taker Fees, Funding & Slippage',
      'Risk-Based Position Sizing (Max 1% Equity Risk) & Leverage Caps (5x Crypto / 20x Forex)',
      '50 Market Signal Scans/Day · Isolated Paper Portfolio & Post-Mortem Audit',
      'Anti-Revenge Losing Streak Cooldown & Economic Calendar Lock',
    ],
    limitations: [
      'Paper execution only · Live exchange OCO/Bracket routing unlocks on Pro ($39/mo)',
      'Limited to 50 scans/day & 60s scan cycle',
      'Auto-Investor (DCA) & 24/7 Cloud Fleet locked',
    ],
    upgradeHook: 'Upgrade to Pro Desk ($39/mo) for Live Native Exchange SL/TP Bracket Orders, 2FA Vault & Prop-Firm Floating Guard.',
    limits: {
      dailyScans: 50,
      minScanSeconds: 60,
      maxStakeUsd: 1500,
      allowInvestingDca: false,
      allowAggressiveAlpha: false,
      allowWebResearch: false,
      thinkingDepth: 'LOW',
      maxConfidenceGate: 85,
      maxDailyLossPct: 2.0,
      maxStopLossPct: 1.5,
      minSafetyScore: 78,
      minRiskRewardRatio: 2.0,
      maxAtrPct: 2.2,
      trailingProfitLock: false,
      breakevenGuard: false,
    },
  },
  {
    id: 'quarterly',
    name: 'Pro Desk',
    tagline: 'Risk-Capped Live Execution + Native Exchange SL/TP',
    priceUsd: 39,
    durationDays: 30,
    savingsUsd: 0,
    badge: 'MOST POPULAR · $39/MO',
    features: [
      'Everything in Free Paper Tier PLUS:',
      'Live Exchange Native OCO / Bracket SL & TP (Binance, Bybit, OANDA)',
      'Post-Only Limit Orders + Max Slippage Guard (0.2%–0.5%) + Idempotency Keys',
      'TOTP 2FA Gate + AES-256-GCM Vault (Blocks Withdrawal-Enabled API Keys)',
      'Server-Side Prop-Firm Floating Equity Guard & 5s Order Reconciliation',
      'LLM News/Sentiment Crash Filter Only (Deterministic Entry/Exit Math)',
      '200 Daily Scans · 30s Cycle · Up to $10,000 Per-Trade Allocation',
    ],
    limitations: [
      'Capped at 200 scans/day & 30s min interval',
      'Max $10,000 stake · Partial TP Reduce-Only & Auto-Breakeven unlock on Institutional Desk ($129/mo)',
    ],
    upgradeHook: 'Upgrade to Institutional Desk ($129/mo) for Unlimited 24/7 Worker Fleet, Partial TP + Auto-Breakeven & 1000x Monte Carlo Lab.',
    limits: {
      dailyScans: 200,
      minScanSeconds: 30,
      maxStakeUsd: 10000,
      allowInvestingDca: true,
      allowAggressiveAlpha: true,
      allowWebResearch: true,
      thinkingDepth: 'MEDIUM',
      maxConfidenceGate: 90,
      maxDailyLossPct: 2.5,
      maxStopLossPct: 2.0,
      minSafetyScore: 82,
      minRiskRewardRatio: 2.2,
      maxAtrPct: 2.8,
      trailingProfitLock: true,
      breakevenGuard: false,
    },
  },
  {
    id: 'annual',
    name: 'Institutional Desk',
    tagline: 'Risk-Capped Autonomous Desk · Full Quant & 24/7 Fleet',
    priceUsd: 129,
    durationDays: 30,
    savingsUsd: 0,
    badge: 'DESK PRO · $129/MO',
    features: [
      'Everything in Pro Desk PLUS:',
      'Real Reduce-Only Partial TP (50% @ 1:1.5R) & Auto-Breakeven SL (+Fee Buffer)',
      'Portfolio Correlation Cap (Max 4% Open Risk & Max 2 Correlated Crypto Longs)',
      'Rolling Walk-Forward + 1,000x Monte Carlo Worst-Case Drawdown & Buy-and-Hold Benchmark',
      '24/7 Crash-Recoverable Always-On Worker + Static Egress IP Whitelist Ready',
      'HMAC-Signed TradingView Webhooks + Telegram Trade Post-Mortem Audits',
      'Unlimited Daily Scans · 15s Cycle · Unlimited Capital Allocation',
    ],
    limitations: ['Hard risk governance always enforced: Max 5x Crypto / 20x Forex leverage & SL >= 50% from liquidation'],
    upgradeHook: 'Full institutional quant desk with transparent risk caps and verified trade audits.',
    limits: {
      dailyScans: null,
      minScanSeconds: 15,
      maxStakeUsd: null,
      allowInvestingDca: true,
      allowAggressiveAlpha: true,
      allowWebResearch: true,
      thinkingDepth: 'HIGH',
      maxConfidenceGate: 95,
      maxDailyLossPct: 1.5,
      maxStopLossPct: 1.5,
      minSafetyScore: 85,
      minRiskRewardRatio: 2.5,
      maxAtrPct: 3.2,
      trailingProfitLock: true,
      breakevenGuard: true,
    },
  },
];

interface AhraxhySafetyShield {
  safetyScore: number;
  buyScore?: number;
  sellScore?: number;
  lossRiskLevel: 'SAFE_PROFIT_ZONE' | 'CAUTION' | 'HIGH_LOSS_RISK';
  buySafe: boolean;
  sellSafe?: boolean;
  marketRegime?: MarketRegimeType;
  adx14?: number;
  choppiness14?: number;
  blockReasons: string[];
  positiveChecks: string[];
  minRequiredScore: number;
  minRequiredRR: number;
  maxDailyLossPct: number;
  maxStopLossPct: number;
  blockedBySafetyShield: boolean;
  safetyBlockReason: string;
}

interface AhraxhyAnalysisResult {
  analyzedAt: number;
  latencyMs?: number;
  engineUsed?: 'fast_quant' | 'hybrid_ai' | 'quant_fallback';
  symbol: string;
  interval: string;
  mode: 'trading' | 'investing';
  tier?: string;
  plan?: string;
  usage?: {
    usedToday: number;
    dailyLimit: number | null;
  };
  newsBlackout?: EconomicCalendarResponse;
  safetyShield?: AhraxhySafetyShield;
  quant: {
    lastPriceUsd: number;
    ema9: number;
    ema21: number;
    ema50: number;
    rsi14: number;
    macdHist: number;
    bbPercentB: number;
    atrPct: number;
    vwap: number;
    supportUsd: number;
    resistanceUsd: number;
    bidImbalancePct: number;
    adx14?: number;
    choppiness14?: number;
    marketRegime?: MarketRegimeType;
    regimeNote?: string;
  };
  signal: AhraxhySignal;
  sources: Array<{ title: string; uri: string }>;
}

interface BotLogEntry {
  id: string;
  time: number;
  type: 'scan' | 'executed' | 'guard' | 'info';
  title: string;
  detail: string;
  txHash?: string;
  chainId?: ChainId;
  receiptRef?: string;
}

interface OpenBotPosition {
  pair: string;
  baseTokenId: string;
  quoteTokenId: string;
  entryPriceUsd: number;
  expectedEntryPriceUsd?: number;
  peakPriceUsd: number;
  stopLossUsd: number;
  tp1PriceUsd?: number;
  tp1Hit?: boolean;
  takeProfitUsd: number;
  breakevenLocked: boolean;
  amountBase: number;
  openedAt: number;
  rail?: 'card_broker' | 'onchain_dex';
  brokerTokenId?: string;
  regime?: MarketRegimeType;
}

// Held strictly in React memory (never written to localStorage/sessionStorage)
interface ActiveBotSession {
  verified: boolean;
  freeAccess?: boolean;
  tier: string;
  plan: 'monthly' | 'quarterly' | 'annual' | 'unlimited';
  expiresAt: number | null;
  unlimited: boolean;
  limits: AhraxhyPlanLimits;
  sessionToken: string;
  issuedLicenseKey?: string;
  method: string;
  txHash?: string;
}

interface BotServerConfig {
  botName: string;
  tier: string;
  freeAccessMode?: boolean;
  aiReady: boolean;
  licenseConfigured: boolean;
  treasuryAddress: string;
  plans: {
    monthlyUsd: number;
    quarterlyUsd: number;
    annualUsd: number;
  };
  planCatalog?: AhraxhyPublicPlan[];
}

export interface AhraxhyForexOpenPos {
  id: string;
  side: 'buy' | 'sell';
  entryPrice: number;
  stopLossPrice: number | null;
  takeProfitPrice: number | null;
  pipSize: number;
  digits: number;
  lotSize: number;
  marginUsd: number;
}

export interface AhraxhyForexContext {
  pair: ForexPairSpec;
  tradingStyle: ForexTradingStyleId;
  leverage: number;
  bid: number;
  ask: number;
  freeMarginUsd: number;
  chainId: 'arbitrum' | 'polygon';
  openPairPositions?: AhraxhyForexOpenPos[];
  onCloseForexPosition?: (positionId: string, reason: string) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
  onUpdateForexPositionStops?: (
    positionId: string,
    newStopLoss: number | null,
    newTakeProfit?: number | null
  ) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
  onExecuteForexSignal: (params: {
    side: 'buy' | 'sell';
    marginUsd: number;
    stopLossPrice: number;
    takeProfitPrice: number;
    reasonLabel: string;
  }) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
}

interface AhraxhyBotPanelProps {
  baseToken: TokenAsset;
  quoteToken: TokenAsset;
  binanceSymbol: string;
  interval: string;
  candles: OhlcvCandle[];
  orderBook: { bids: { price: number; qty: number }[]; asks: { price: number; qty: number }[] } | null;
  spotPriceUsd: number;
  forexContext?: AhraxhyForexContext | null;
  onSignalUpdate?: (signal: AhraxhySignal | null) => void;
  onSwitchToCryptoBot?: () => void;
  onSelectScreenerPair?: (pair: string, marketType: 'forex' | 'crypto') => void;
}

export function AhraxhyBotPanel({
  baseToken,
  quoteToken,
  binanceSymbol,
  interval,
  candles,
  orderBook,
  spotPriceUsd,
  forexContext = null,
  onSignalUpdate,
  onSwitchToCryptoBot,
  onSelectScreenerPair,
}: AhraxhyBotPanelProps) {
  const {
    activeWallet,
    walletTokens,
    brokerBalances,
    totalBalanceUsd,
    currency,
    fxRates,
    zeroXConfigured,
    executeEvmDexTx,
    recordBrokerCoinTrade,
    syncBrokerHoldingsToWallet,
    sendCrypto,
    openReceiveModal,
    openBuyModal,
    refreshLive,
    pushToast,
  } = useWallet();

  const activeCurrencyMeta = FIAT_META[currency] || FIAT_META.USD;
  const activeFxRate = fxRates[currency] ?? activeCurrencyMeta.defaultRate;

  // Server-verified session (auto-unlocks full Free Pro session when Free Access Mode is enabled on server)
  const [session, setSession] = useState<ActiveBotSession | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(true);
  const [showUpgradeOverlay, setShowUpgradeOverlay] = useState(false);
  const [copiedIssuedKey, setCopiedIssuedKey] = useState(false);
  const [usedScansToday, setUsedScansToday] = useState(0);

  const [botConfig, setBotConfig] = useState<BotServerConfig | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'quarterly' | 'annual'>('quarterly');
  const [unlockTab, setUnlockTab] = useState<'buy' | 'activate'>('buy');
  const [licenseInput, setLicenseInput] = useState('');
  const [showLicenseKey, setShowLicenseKey] = useState(false);
  const [txHashVerifyInput, setTxHashVerifyInput] = useState('');
  const [txChainVerify, setTxChainVerify] = useState<ChainId>('bsc');
  const [activating, setActivating] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Bot Engine Configuration (Institutional Pro Controls + Isolated Paper Mode)
  const [activeTab, setActiveTab] = useState<
    'control' | 'quant' | 'alpha' | 'studio' | 'backtest' | 'journal' | 'cloud' | 'connect' | 'market'
  >('control');
  const [tradingMode, setTradingMode] = useState<BotTradingMode>('paper');
  const [showPreflightLiveBanner, setShowPreflightLiveBanner] = useState(false);
  const [showSmcOnChart, setShowSmcOnChart] = useState(true);
  const [kellyGuardEnabled, setKellyGuardEnabled] = useState(true);
  const [mlFilterEnabled, setMlFilterEnabled] = useState(true);
  const [mevProtectEnabled, setMevProtectEnabled] = useState(true);
  const [liveGridSession, setLiveGridSession] = useState<LiveGridSession | null>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_live_grid_v1');
      return raw ? (JSON.parse(raw) as LiveGridSession) : null;
    } catch {
      return null;
    }
  });
  const [liveDcaSession, setLiveDcaSession] = useState<LiveDcaSession | null>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_live_dca_v1');
      return raw ? (JSON.parse(raw) as LiveDcaSession) : null;
    } catch {
      return null;
    }
  });
  const [propFirmConfig, setPropFirmConfig] = useState<PropFirmGuardConfig>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_prop_firm_v1');
      if (raw) return JSON.parse(raw) as PropFirmGuardConfig;
    } catch {
      // ignore
    }
    return createDefaultPropFirmConfig(1000, 'ftmo_standard', false);
  });
  const [autoSniperConfig, setAutoSniperConfig] = useState<AutoSniperConfig>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_auto_sniper_v1');
      if (raw) return JSON.parse(raw) as AutoSniperConfig;
    } catch {
      // ignore
    }
    return {
      enabled: false,
      marketScope: 'all',
      minSafetyScore: 68,
      minAdx: 20,
      maxSimultaneousSnipes: 4,
    };
  });
  const [sniperRunning, setSniperRunning] = useState(false);
  const [autoCompoundEnabled, setAutoCompoundEnabled] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_p7_prefs_v1');
      if (raw) {
        const p = JSON.parse(raw) as { autoCompoundEnabled?: boolean };
        if (typeof p.autoCompoundEnabled === 'boolean') return p.autoCompoundEnabled;
      }
    } catch {
      // ignore
    }
    return true;
  });
  const [chandelierTrailingEnabled, setChandelierTrailingEnabled] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_p7_prefs_v1');
      if (raw) {
        const p = JSON.parse(raw) as { chandelierTrailingEnabled?: boolean };
        if (typeof p.chandelierTrailingEnabled === 'boolean') return p.chandelierTrailingEnabled;
      }
    } catch {
      // ignore
    }
    return true;
  });
  const [audioAlertsEnabled, setAudioAlertsEnabled] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_p7_prefs_v1');
      if (raw) {
        const p = JSON.parse(raw) as { audioAlertsEnabled?: boolean };
        if (typeof p.audioAlertsEnabled === 'boolean') return p.audioAlertsEnabled;
      }
    } catch {
      // ignore
    }
    return true;
  });
  const [pushAlertsEnabled, setPushAlertsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    return window.Notification.permission === 'granted';
  });
  const [mtfConfluenceGuardEnabled, setMtfConfluenceGuardEnabled] = useState<boolean>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_p7_prefs_v1');
      if (raw) {
        const p = JSON.parse(raw) as { mtfConfluenceGuardEnabled?: boolean };
        if (typeof p.mtfConfluenceGuardEnabled === 'boolean') return p.mtfConfluenceGuardEnabled;
      }
    } catch {
      // ignore
    }
    return true;
  });
  const [fleetBackup, setFleetBackup] = useState<FleetBackupSpec[]>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_fleet_backup_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as FleetBackupSpec[];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'idle' | 'syncing' | 'synced' | 'offline'>('idle');
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<number | null>(null);
  const cloudHydratedUidRef = useRef<string | null>(null);
  const [trailingBuys, setTrailingBuys] = useState<TrailingBuyOrder[]>([]);
  const [twapRunning, setTwapRunning] = useState(false);
  const [activeStrategy, setActiveStrategy] = useState<CustomStrategySpec | null>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_active_strategy_v1');
      return raw ? (JSON.parse(raw) as CustomStrategySpec) : null;
    } catch {
      return null;
    }
  });
  const [activeGridLevels, setActiveGridLevels] = useState<number[]>([]);
  const [engineSpeedMode, setEngineSpeedMode] = useState<BotEngineSpeedMode>('fast_quant');
  const [orderType, setOrderType] = useState<BotOrderType>('market');
  const [atrSizingEnabled, setAtrSizingEnabled] = useState(true);
  const [riskPerTradePct, setRiskPerTradePct] = useState(0.35);
  const [partialTpEnabled, setPartialTpEnabled] = useState(true);
  const [correlationGuardEnabled, setCorrelationGuardEnabled] = useState(true);
  const [newsBlackoutEnabled, setNewsBlackoutEnabled] = useState(true);
  const [killSwitchTripped, setKillSwitchTripped] = useState(false);

  // Isolated Paper Trading Simulation State ($0 real funds — never mixed with real wallet balance)
  const [paperBalanceUsd, setPaperBalanceUsd] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('ahraxhy_paper_equity_v1'));
      return Number.isFinite(saved) && saved >= 1 ? saved : 1000;
    } catch {
      return 1000;
    }
  });
  const [paperPositions, setPaperPositions] = useState<PaperPosition[]>(() => {
    try {
      const raw = window.localStorage.getItem('ahraxhy_paper_positions_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as PaperPosition[];
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [pendingLimits, setPendingLimits] = useState<PendingLimitOrder[]>([]);
  const [journalTrades, setJournalTrades] = useState<BotJournalTrade[]>([]);
  const [econCalendar, setEconCalendar] = useState<EconomicCalendarResponse | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [cloudWatcher, setCloudWatcher] = useState<CloudDaemonWatcher | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);

  const [botRunning, setBotRunning] = useState(false);
  const [botPurpose, setBotPurpose] = useState<'trading' | 'investing'>('trading');
  const [riskProfile, setRiskProfile] = useState<'conservative' | 'balanced' | 'aggressive'>('balanced');
  const [execRailMode, setExecRailMode] = useState<'auto' | 'card_broker' | 'onchain_dex'>('onchain_dex');
  const [safeWalletCards, setSafeWalletCards] = useState<VirtualCardRecord[]>([]);
  const [stakeCurrencyStr, setStakeCurrencyStr] = useState('');
  const [minConfidence, setMinConfidence] = useState(70);
  const [scanSeconds, setScanSeconds] = useState(60);
  const [stopLossPct, setStopLossPct] = useState(1.5);
  const [takeProfitPct, setTakeProfitPct] = useState(4.5);
  const [dailyLossPctUsed, setDailyLossPctUsed] = useState(0);

  const [analyzing, setAnalyzing] = useState(false);
  const [executingAuto, setExecutingAuto] = useState(false);
  const [analysis, setAnalysis] = useState<AhraxhyAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [openPosition, setOpenPosition] = useState<OpenBotPosition | null>(null);
  const [logs, setLogs] = useState<BotLogEntry[]>([]);

  const isRunningCycleRef = useRef(false);
  const latestCandlesRef = useRef(candles);
  const latestOrderBookRef = useRef(orderBook);
  latestCandlesRef.current = candles;
  latestOrderBookRef.current = orderBook;

  useEffect(() => {
    try {
      window.localStorage.setItem('ahraxhy_paper_equity_v1', String(Number(paperBalanceUsd.toFixed(2))));
    } catch {
      // ignore
    }
  }, [paperBalanceUsd]);

  useEffect(() => {
    try {
      window.localStorage.setItem('ahraxhy_paper_positions_v1', JSON.stringify(paperPositions.slice(0, 12)));
    } catch {
      // ignore
    }
  }, [paperPositions]);

  useEffect(() => {
    try {
      if (activeStrategy) {
        window.localStorage.setItem('ahraxhy_active_strategy_v1', JSON.stringify(activeStrategy));
      } else {
        window.localStorage.removeItem('ahraxhy_active_strategy_v1');
      }
    } catch {
      // ignore
    }
  }, [activeStrategy]);

  useEffect(() => {
    try {
      if (liveGridSession) {
        window.localStorage.setItem('ahraxhy_live_grid_v1', JSON.stringify(liveGridSession));
      } else {
        window.localStorage.removeItem('ahraxhy_live_grid_v1');
      }
    } catch {
      // ignore
    }
  }, [liveGridSession]);

  useEffect(() => {
    try {
      if (liveDcaSession) {
        window.localStorage.setItem('ahraxhy_live_dca_v1', JSON.stringify(liveDcaSession));
      } else {
        window.localStorage.removeItem('ahraxhy_live_dca_v1');
      }
    } catch {
      // ignore
    }
  }, [liveDcaSession]);

  useEffect(() => {
    try {
      window.localStorage.setItem('ahraxhy_prop_firm_v1', JSON.stringify(propFirmConfig));
    } catch {
      // ignore
    }
  }, [propFirmConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem('ahraxhy_auto_sniper_v1', JSON.stringify(autoSniperConfig));
    } catch {
      // ignore
    }
  }, [autoSniperConfig]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        'ahraxhy_p7_prefs_v1',
        JSON.stringify({
          autoCompoundEnabled,
          chandelierTrailingEnabled,
          audioAlertsEnabled,
          mtfConfluenceGuardEnabled,
        })
      );
    } catch {
      // ignore
    }
  }, [autoCompoundEnabled, chandelierTrailingEnabled, audioAlertsEnabled, mtfConfluenceGuardEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem('ahraxhy_fleet_backup_v1', JSON.stringify(fleetBackup));
    } catch {
      // ignore
    }
  }, [fleetBackup]);

  const triggerBotAlert = useCallback(
    (kind: 'entry' | 'tp' | 'sl' | 'guard', title: string, body: string) => {
      if (audioAlertsEnabled) {
        playBotAlertTone(kind);
      }
      if (pushAlertsEnabled) {
        sendBotBrowserNotification(title, body);
      }
    },
    [audioAlertsEnabled, pushAlertsEnabled]
  );

  // Subscribe to Firebase Auth for Cross-Device Bot State Cloud Sync (/botStates/{uid})
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
    });
    return () => unsub();
  }, []);

  // Hydrate bot state from Firestore once per authenticated verified user
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    if (cloudHydratedUidRef.current === firebaseUser.uid) return;
    cloudHydratedUidRef.current = firebaseUser.uid;
    let cancelled = false;
    setCloudSyncStatus('syncing');
    void (async () => {
      try {
        const cloud = await loadBotCloudState(firebaseUser);
        if (cancelled) return;
        if (cloud) {
          if (typeof cloud.paperBalanceUsd === 'number' && Number.isFinite(cloud.paperBalanceUsd) && cloud.paperBalanceUsd >= 1) {
            setPaperBalanceUsd(cloud.paperBalanceUsd);
          }
          if (Array.isArray(cloud.paperPositions) && cloud.paperPositions.length > 0) {
            setPaperPositions(cloud.paperPositions as PaperPosition[]);
          }
          if (cloud.activeStrategy) {
            setActiveStrategy(cloud.activeStrategy as CustomStrategySpec);
          }
          if (cloud.liveGridSession) {
            setLiveGridSession(cloud.liveGridSession as LiveGridSession);
          }
          if (cloud.liveDcaSession) {
            setLiveDcaSession(cloud.liveDcaSession as LiveDcaSession);
          }
          if (cloud.propFirmConfig && typeof cloud.propFirmConfig === 'object') {
            setPropFirmConfig(cloud.propFirmConfig as PropFirmGuardConfig);
          }
          if (cloud.autoSniperConfig && typeof cloud.autoSniperConfig === 'object') {
            setAutoSniperConfig(cloud.autoSniperConfig as AutoSniperConfig);
          }
          if (Array.isArray(cloud.fleetBackup) && cloud.fleetBackup.length > 0) {
            setFleetBackup(cloud.fleetBackup as FleetBackupSpec[]);
          }
          if (Array.isArray(cloud.journalTrades) && cloud.journalTrades.length > 0) {
            setJournalTrades((prev) => {
              const seen = new Set(prev.map((t) => t.id));
              const merged = [...prev];
              (cloud.journalTrades as BotJournalTrade[]).forEach((t) => {
                if (t?.id && !seen.has(t.id)) {
                  seen.add(t.id);
                  merged.push(t);
                }
              });
              return merged.sort((a, b) => b.timestamp - a.timestamp).slice(0, 120);
            });
          }
          if (cloud.settings) {
            if (typeof cloud.settings.stopLossPct === 'number') setStopLossPct(cloud.settings.stopLossPct);
            if (typeof cloud.settings.takeProfitPct === 'number') setTakeProfitPct(cloud.settings.takeProfitPct);
            if (typeof cloud.settings.riskPerTradePct === 'number') setRiskPerTradePct(cloud.settings.riskPerTradePct);
            if (typeof cloud.settings.minConfidence === 'number') setMinConfidence(cloud.settings.minConfidence);
            if (cloud.settings.orderType === 'market' || cloud.settings.orderType === 'limit_pullback') {
              setOrderType(cloud.settings.orderType);
            }
            if (typeof cloud.settings.kellyGuardEnabled === 'boolean') setKellyGuardEnabled(cloud.settings.kellyGuardEnabled);
            if (typeof cloud.settings.mlFilterEnabled === 'boolean') setMlFilterEnabled(cloud.settings.mlFilterEnabled);
            if (typeof cloud.settings.mevProtectEnabled === 'boolean') setMevProtectEnabled(cloud.settings.mevProtectEnabled);
            if (typeof cloud.settings.autoCompoundEnabled === 'boolean') setAutoCompoundEnabled(cloud.settings.autoCompoundEnabled);
            if (typeof cloud.settings.chandelierTrailingEnabled === 'boolean') setChandelierTrailingEnabled(cloud.settings.chandelierTrailingEnabled);
            if (typeof cloud.settings.audioAlertsEnabled === 'boolean') setAudioAlertsEnabled(cloud.settings.audioAlertsEnabled);
            if (typeof cloud.settings.mtfConfluenceGuardEnabled === 'boolean') setMtfConfluenceGuardEnabled(cloud.settings.mtfConfluenceGuardEnabled);
          }
          setLastCloudSyncAt(cloud.updatedAtMs || Date.now());
        }
        setCloudSyncStatus('synced');
      } catch {
        if (!cancelled) setCloudSyncStatus('offline');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  // Debounced Cross-Device Cloud Save to Firestore (/botStates/{uid}) — never triggers on 1s mark ticks
  const buildCloudStatePayload = useCallback((): BotCloudStatePayload => ({
    schemaVersion: 1,
    paperBalanceUsd: Number(paperBalanceUsd.toFixed(2)),
    paperPositions: paperPositions.slice(0, 12),
    activeStrategy,
    liveGridSession,
    liveDcaSession,
    propFirmConfig,
    autoSniperConfig,
    fleetBackup: fleetBackup.slice(0, 12),
    journalTrades: journalTrades.slice(0, 40),
    settings: {
      stopLossPct,
      takeProfitPct,
      riskPerTradePct,
      minConfidence,
      orderType,
      kellyGuardEnabled,
      mlFilterEnabled,
      mevProtectEnabled,
      autoCompoundEnabled,
      chandelierTrailingEnabled,
      audioAlertsEnabled,
      mtfConfluenceGuardEnabled,
    },
    updatedAtMs: Date.now(),
  }), [
    paperBalanceUsd,
    paperPositions,
    activeStrategy,
    liveGridSession,
    liveDcaSession,
    propFirmConfig,
    autoSniperConfig,
    fleetBackup,
    journalTrades,
    stopLossPct,
    takeProfitPct,
    riskPerTradePct,
    minConfidence,
    orderType,
    kellyGuardEnabled,
    mlFilterEnabled,
    mevProtectEnabled,
    autoCompoundEnabled,
    chandelierTrailingEnabled,
    audioAlertsEnabled,
    mtfConfluenceGuardEnabled,
  ]);

  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    if (cloudHydratedUidRef.current !== firebaseUser.uid) return;
    const timer = setTimeout(() => {
      setCloudSyncStatus('syncing');
      void saveBotCloudState(firebaseUser, buildCloudStatePayload(), false)
        .then((ok) => {
          setCloudSyncStatus(ok ? 'synced' : 'offline');
          if (ok) setLastCloudSyncAt(Date.now());
        })
        .catch(() => setCloudSyncStatus('offline'));
    }, 2600);
    return () => clearTimeout(timer);
  }, [firebaseUser, buildCloudStatePayload]);

  const handleManualCloudSync = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) {
      pushToast('Sign in with Google to sync bot state across devices', 'info');
      return;
    }
    setCloudSyncStatus('syncing');
    const ok = await saveBotCloudState(firebaseUser, buildCloudStatePayload(), true);
    setCloudSyncStatus(ok ? 'synced' : 'offline');
    if (ok) {
      setLastCloudSyncAt(Date.now());
      pushToast('Bot equity, positions, strategies & guards synced to Cloud ✓', 'success');
    } else {
      pushToast('Cloud sync could not complete right now', 'error');
    }
  }, [firebaseUser, buildCloudStatePayload, pushToast]);

  const journalSummaryStats = useMemo(
    () => computeJournalStats(journalTrades, 1000),
    [journalTrades]
  );

  const quantSnapshotForStudio = useMemo<QuantSnapshotInput | null>(() => {
    if (!analysis?.quant) return null;
    const q = analysis.quant;
    return {
      rsi14: q.rsi14,
      adx14: q.adx14 ?? 20,
      choppiness14: q.choppiness14 ?? 48,
      macdHist: q.macdHist,
      bbPercentB: q.bbPercentB,
      atrPct: q.atrPct,
      ema9: q.ema9,
      ema21: q.ema21,
      ema50: q.ema50,
      lastPriceUsd: q.lastPriceUsd,
      vwap: q.vwap,
    };
  }, [analysis]);

  const liveMetaLabel = useMemo(() => {
    if (!analysis?.quant) return null;
    return computeMetaLabelingScore({
      adx14: analysis.quant.adx14 ?? 20,
      choppiness14: analysis.quant.choppiness14 ?? 48,
      rsi14: analysis.quant.rsi14,
      atrPct: analysis.quant.atrPct,
      signalConfidence: analysis.signal.confidence,
      marketRegime: analysis.quant.marketRegime,
      historicalWinRatePct: journalSummaryStats.winRatePct,
      totalJournalTrades: journalSummaryStats.totalTrades,
    });
  }, [analysis, journalSummaryStats]);

  const activePriceDigits = forexContext
    ? forexContext.pair.digits
    : spotPriceUsd >= 100
    ? 2
    : spotPriceUsd >= 1
    ? 4
    : 6;

  const liveSmc = useMemo(
    () => analyzeSmartMoneyConcepts(candles, activePriceDigits),
    [candles, activePriceDigits]
  );

  const liveVpCvd = useMemo(
    () => computeVolumeProfileAndCvd(candles, activePriceDigits, 16),
    [candles, activePriceDigits]
  );

  const mtfConfluence = useMemo(
    () => evaluateMultiTimeframeConfluence(candles, interval),
    [candles, interval]
  );

  const activeChartTradeLines = useMemo<ActiveChartTradeLine[]>(() => {
    const normActive = (forexContext ? forexContext.pair.symbol : `${baseToken.symbol}/${quoteToken.symbol}`)
      .replace(/[^A-Z0-9]/gi, '')
      .toUpperCase();
    const lines: ActiveChartTradeLine[] = [];
    paperPositions.forEach((p) => {
      if (p.pair.replace(/[^A-Z0-9]/gi, '').toUpperCase() === normActive) {
        lines.push({
          id: p.id,
          pair: p.pair,
          side: p.side,
          mode: 'paper',
          entryPrice: p.entryPrice,
          tp1Price: p.tp1Price,
          tp2Price: p.tp2Price,
          stopLossPrice: p.stopLossPrice,
          breakevenLocked: p.breakevenLocked,
          tp1Hit: p.tp1Hit,
        });
      }
    });
    if (openPosition && openPosition.pair.replace(/[^A-Z0-9]/gi, '').toUpperCase() === normActive) {
      lines.push({
        id: 'live-spot-open',
        pair: openPosition.pair,
        side: 'buy',
        mode: 'live',
        entryPrice: openPosition.entryPriceUsd,
        tp1Price: openPosition.tp1PriceUsd,
        tp2Price: openPosition.takeProfitUsd,
        stopLossPrice: openPosition.stopLossUsd,
        breakevenLocked: openPosition.breakevenLocked,
        tp1Hit: openPosition.tp1Hit,
      });
    }
    if (forexContext?.openPairPositions?.length) {
      forexContext.openPairPositions.forEach((fp) => {
        lines.push({
          id: `live-fx-${fp.id}`,
          pair: forexContext.pair.symbol,
          side: fp.side,
          mode: 'live',
          entryPrice: fp.entryPrice,
          tp2Price: fp.takeProfitPrice ?? undefined,
          stopLossPrice: fp.stopLossPrice ?? undefined,
        });
      });
    }
    return lines.slice(0, 6);
  }, [paperPositions, openPosition, forexContext, baseToken.symbol, quoteToken.symbol]);

  const kellyGuard = useMemo(
    () => computeDynamicKellyAndEquityGuard(journalTrades, riskPerTradePct),
    [journalTrades, riskPerTradePct]
  );

  const smcOverlayPayload = useMemo(() => {
    if (!showSmcOnChart) return {};
    const smcZones = [...liveSmc.orderBlocks, ...liveSmc.fairValueGaps].slice(0, 6);
    return {
      smcZones: smcZones.length > 0 ? smcZones : undefined,
      pocUsd: liveVpCvd.pocPrice > 0 ? liveVpCvd.pocPrice : undefined,
      vahUsd: liveVpCvd.vahPrice > 0 ? liveVpCvd.vahPrice : undefined,
      valUsd: liveVpCvd.valPrice > 0 ? liveVpCvd.valPrice : undefined,
    };
  }, [showSmcOnChart, liveSmc, liveVpCvd]);

  useEffect(() => {
    const hasSmc =
      showSmcOnChart &&
      (liveVpCvd.pocPrice > 0 || liveSmc.orderBlocks.length > 0 || liveSmc.fairValueGaps.length > 0);
    const hasLines = activeChartTradeLines.length > 0;
    const hasGrid = activeGridLevels.length > 0;

    if (!analysis?.signal && !hasSmc && !hasLines && !hasGrid) return;

    const baseSig: AhraxhySignal = analysis?.signal || {
      action: 'HOLD',
      direction: 'NEUTRAL_RANGE',
      confidence: 70,
      entryPriceUsd: 0,
      stopLossUsd: 0,
      takeProfitUsd: 0,
      riskRewardRatio: 2,
      strategyMode: hasLines ? 'LIVE_POSITION_LINES' : 'SMC_OVERLAY',
      technicalConfluence: [],
      researchSummary: liveSmc.summaryNote,
      keyRisks: '',
      investorHorizonNote: '',
    };
    onSignalUpdate?.({
      ...baseSig,
      gridLevels: hasGrid ? activeGridLevels : undefined,
      ...(hasSmc ? smcOverlayPayload : {}),
      activeTradeLines: hasLines ? activeChartTradeLines : undefined,
      marketRegime: analysis?.quant.marketRegime,
    });
  }, [
    showSmcOnChart,
    smcOverlayPayload,
    analysis,
    activeGridLevels,
    activeChartTradeLines,
    liveVpCvd.pocPrice,
    liveSmc,
    onSignalUpdate,
  ]);

  const handleApplyGridLevelsToChart = useCallback(
    (levels: number[]) => {
      setActiveGridLevels(levels);
      const baseSignal: AhraxhySignal = analysis?.signal || {
        action: 'HOLD',
        direction: 'NEUTRAL_RANGE',
        confidence: 75,
        entryPriceUsd: spotPriceUsd,
        stopLossUsd: levels.length ? levels[0] : spotPriceUsd * 0.98,
        takeProfitUsd: levels.length ? levels[levels.length - 1] : spotPriceUsd * 1.03,
        riskRewardRatio: 2.0,
        strategyMode: 'GRID_BOT',
        technicalConfluence: [`${levels.length} Grid Levels Plotted`],
        researchSummary: 'Grid Bot ladder plotted directly on live chart.',
        keyRisks: 'Monitor breakout beyond grid range.',
        investorHorizonNote: 'Range-harvesting Grid Mode',
      };
      onSignalUpdate?.({
        ...baseSignal,
        gridLevels: levels.length > 0 ? levels : undefined,
        ...smcOverlayPayload,
        marketRegime: analysis?.quant.marketRegime,
      });
      pushToast(
        levels.length > 0
          ? `Plotted ${levels.length} Grid levels directly on your live chart`
          : 'Cleared Grid levels from chart',
        'success'
      );
    },
    [analysis, spotPriceUsd, smcOverlayPayload, onSignalUpdate, pushToast]
  );

  const handleDeployFleetBotFromStudio = useCallback(
    async (strategyType: 'grid' | 'dca' | 'trend', allocatedUsd: number) => {
      if (!session?.sessionToken) return;
      const symbolLabel = forexContext ? forexContext.pair.symbol : `${baseToken.symbol}/${quoteToken.symbol}`;
      try {
        const res = await fetch('/api/terminal/fleet/add', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Ahraxhy-Session': session.sessionToken,
          },
          body: JSON.stringify({
            symbol: symbolLabel,
            marketType: forexContext ? 'forex' : 'crypto',
            strategyType,
            mode: tradingMode,
            interval: interval === '1s' ? '15m' : interval,
            allocatedUsd,
          }),
        });
        const data = await readJsonSafe<{ ok?: boolean; error?: string }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not deploy to 24/7 Cloud Fleet');
        }
        pushToast(`Deployed ${strategyType.toUpperCase()} worker for ${symbolLabel} to 24/7 Cloud Fleet`, 'success');
        setActiveTab('cloud');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Fleet deployment failed', 'error');
      }
    },
    [session, forexContext, baseToken.symbol, quoteToken.symbol, tradingMode, interval, pushToast]
  );

  const evmWalletAddress =
    activeWallet.addresses.ethereum || activeWallet.addresses.bsc || activeWallet.addresses.arbitrum || '';

  const refreshSafeWalletCardRail = useCallback(async () => {
    if (!evmWalletAddress) return;
    try {
      const qs = new URLSearchParams({ walletAddress: evmWalletAddress });
      const res = await fetch(`/api/cards/list?${qs.toString()}`, {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const data = await readJsonSafe<{
        ok?: boolean;
        cards?: VirtualCardRecord[];
        brokerHoldings?: Array<{ tokenId: string; amount: number }>;
      }>(res);
      if (data.ok && Array.isArray(data.cards)) {
        const nativeCards = data.cards.filter((c) => c.issuingMode === 'safewallet_native');
        setSafeWalletCards(nativeCards);
        if (Array.isArray(data.brokerHoldings)) {
          syncBrokerHoldingsToWallet(data.brokerHoldings);
        }
      }
    } catch {
      // silent background sync
    }
  }, [evmWalletAddress, syncBrokerHoldingsToWallet]);

  useEffect(() => {
    void refreshSafeWalletCardRail();
  }, [refreshSafeWalletCardRail]);

  const activeSafeWalletCard = useMemo(() => {
    const unfrozen = safeWalletCards.filter((c) => !c.frozen);
    const pool = unfrozen.length > 0 ? unfrozen : safeWalletCards;
    if (pool.length === 0) return null;
    return [...pool].sort((a, b) => (b.balanceUsd || 0) - (a.balanceUsd || 0))[0];
  }, [safeWalletCards]);

  const matchedBrokerCoin = useMemo(() => {
    return (
      BROKER_BUYABLE_COINS.find((c) => c.tokenId === baseToken.id) ||
      BROKER_BUYABLE_COINS.find((c) => c.symbol.toUpperCase() === baseToken.symbol.toUpperCase()) ||
      null
    );
  }, [baseToken.id, baseToken.symbol]);

  const brokerBaseBalance = matchedBrokerCoin ? brokerBalances[matchedBrokerCoin.tokenId] || 0 : 0;
  const onChainQuoteBalance = Math.max(0, quoteToken.balance - (brokerBalances[quoteToken.id] || 0));
  const onChainBaseBalance = Math.max(0, baseToken.balance - (brokerBalances[baseToken.id] || 0));
  const onChainQuoteUsd = onChainQuoteBalance * quoteToken.priceUsd;
  const isSameChainEvmPair =
    baseToken.chainId === quoteToken.chainId && EVM_CHAINS.includes(baseToken.chainId) && zeroXConfigured;

  const canUseCardBrokerRail = Boolean(
    activeSafeWalletCard &&
      !activeSafeWalletCard.frozen &&
      (activeSafeWalletCard.balanceUsd || 0) >= 1 &&
      matchedBrokerCoin
  );
  const resolvedCryptoRail: 'card_broker' | 'onchain_dex' = useMemo(() => {
    if (execRailMode === 'onchain_dex') return 'onchain_dex';
    if (execRailMode === 'card_broker' && canUseCardBrokerRail) return 'card_broker';
    if (canUseCardBrokerRail) {
      const cardUsd = activeSafeWalletCard?.balanceUsd || 0;
      if (!isSameChainEvmPair && cardUsd >= 1) {
        return 'card_broker';
      }
    }
    return 'onchain_dex';
  }, [
    execRailMode,
    canUseCardBrokerRail,
    activeSafeWalletCard?.balanceUsd,
    isSameChainEvmPair,
  ]);

  useEffect(() => {
    fetch('/api/terminal/config', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    })
      .then((r) => (r.ok ? readJsonSafe<BotServerConfig>(r) : null))
      .then((d) => {
        if (d && !d.error && d.plans) setBotConfig(d);
      })
      .catch(() => {});
  }, []);

  // Restore saved paid license session OR auto-unlock Permanent Free Pro exclusively for verified Founder Admin
  useEffect(() => {
    const savedToken = readSavedSessionToken();
    let cancelled = false;
    void (async () => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        };
        if (savedToken) {
          headers['X-Ahraxhy-Session'] = savedToken;
        }
        let firebaseIdToken: string | undefined;
        if (firebaseUser) {
          try {
            firebaseIdToken = await firebaseUser.getIdToken();
            headers['X-Firebase-Id-Token'] = firebaseIdToken;
          } catch {
            // ignore token error; fallback to license token
          }
        }
        const r = await fetch('/api/terminal/session', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({
            sessionToken: savedToken || undefined,
            walletAddress: evmWalletAddress || undefined,
            firebaseIdToken,
          }),
        });
        const data = await readJsonSafe<ActiveBotSession & { code?: string; usedToday?: number }>(r);
        if (cancelled) return;
        if (data.verified && data.sessionToken) {
          writeSavedSessionToken(data.sessionToken);
          setSession(data);
          setScanSeconds(data.limits.minScanSeconds);
          if (typeof data.usedToday === 'number') {
            setUsedScansToday(data.usedToday);
          }
        } else {
          writeSavedSessionToken(null);
          setSession(null);
          if (data.code === 'LICENSE_EXPIRED') {
            setUnlockTab('activate');
            setUnlockError(
              data.error || 'Your Ahraxhy Bot license has expired. Enter a new License Key or renew your plan.'
            );
          }
        }
      } catch {
        // Keep token on transient network error so user isn't unexpectedly logged out
      } finally {
        if (!cancelled) setRestoringSession(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [evmWalletAddress, firebaseUser]);

  // Automatically enforce exact license expiry while app is open
  useEffect(() => {
    if (!session || session.unlimited || !session.expiresAt) return;
    const checkExpiry = () => {
      if (session.expiresAt && Date.now() >= session.expiresAt) {
        writeSavedSessionToken(null);
        setBotRunning(false);
        setSession(null);
        setAnalysis(null);
        onSignalUpdate?.(null);
        setUnlockTab('activate');
        setUnlockError('Your Ahraxhy Bot license has expired. Renew your plan or enter a new License Key.');
        pushToast('Ahraxhy Bot license expired — please renew to continue', 'info');
      }
    };
    checkExpiry();
    const id = window.setInterval(checkExpiry, 30_000);
    return () => window.clearInterval(id);
  }, [session, onSignalUpdate, pushToast]);

  const planCatalog = useMemo(
    () => (botConfig?.planCatalog && botConfig.planCatalog.length === 3 ? botConfig.planCatalog : FALLBACK_PLAN_CATALOG),
    [botConfig]
  );

  const activeSelectedPlanSpec = useMemo(
    () => planCatalog.find((p) => p.id === selectedPlan) || planCatalog[1],
    [planCatalog, selectedPlan]
  );

  // Sync scan speed, SL cap & locked controls whenever active session tier changes
  useEffect(() => {
    if (!session) return;
    setScanSeconds((prev) => Math.max(prev, session.limits.minScanSeconds));
    const maxSl = session.limits.maxStopLossPct ?? 1.5;
    setStopLossPct((prev) => Math.min(prev, maxSl));
    if (!session.limits.allowInvestingDca && botPurpose === 'investing') {
      setBotPurpose('trading');
    }
    if (!session.limits.allowAggressiveAlpha && riskProfile === 'aggressive') {
      setRiskProfile('balanced');
    }
    if (minConfidence > session.limits.maxConfidenceGate) {
      setMinConfidence(session.limits.maxConfidenceGate);
    }
  }, [session, botPurpose, riskProfile, minConfidence]);

  const addLog = useCallback((entry: Omit<BotLogEntry, 'id' | 'time'>) => {
    setLogs((prev) => [
      { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time: Date.now() },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const selectedPlanUsd = activeSelectedPlanSpec.priceUsd;

  // Select best EVM native/stable token for License Key on-chain purchase
  const evmPaymentToken = useMemo(() => {
    const evmFunded = walletTokens
      .filter((t) => !t.marketOnly && EVM_CHAINS.includes(t.chainId) && t.balance * t.priceUsd >= selectedPlanUsd)
      .sort((a, b) => b.balance * b.priceUsd - a.balance * a.priceUsd);
    return evmFunded[0] || walletTokens.find((t) => t.id === 'usdt-bep20') || walletTokens[0];
  }, [walletTokens, selectedPlanUsd]);

  const handleVerifyLicenseKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseInput.trim() || activating) return;
    setActivating(true);
    setUnlockError(null);
    try {
      const res = await fetch('/api/terminal/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          mode: 'license',
          licenseKey: licenseInput.trim(),
        }),
      });
      const data = await readJsonSafe<ActiveBotSession>(res);
      if (!res.ok || !data.verified || !data.sessionToken) {
        throw new Error(data.error || 'License key verification failed');
      }
      writeSavedSessionToken(data.sessionToken);
      setSession(data);
      setShowUpgradeOverlay(false);
      setLicenseInput('');
      setShowLicenseKey(false);
      setScanSeconds(data.limits.minScanSeconds);
      pushToast(
        data.unlimited
          ? 'Ahraxhy Bot Founder Unlimited activated permanently'
          : `Ahraxhy Bot ${data.plan.toUpperCase()} license activated until expiry`
      );
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Unable to verify license key');
    } finally {
      setActivating(false);
    }
  };

  const handleBuyLicenseKeyOnChain = async () => {
    if (activating) return;
    if (!botConfig?.treasuryAddress) {
      setUnlockError('Set your payout 0x... wallet in AHRAXHY_TREASURY_ADDRESS (Settings > Secrets) first.');
      return;
    }
    if (activeWallet.type === 'watchOnly') {
      setUnlockError('Watch-only wallet cannot sign payment. Switch to an active wallet.');
      return;
    }
    if (!evmPaymentToken || evmPaymentToken.priceUsd <= 0) {
      setUnlockError('No EVM payment asset available in wallet.');
      return;
    }
    const requiredTokens = selectedPlanUsd / evmPaymentToken.priceUsd;
    if (evmPaymentToken.balance < requiredTokens) {
      setUnlockError(
        `Insufficient ${evmPaymentToken.symbol}. Need ${formatTokenAmount(requiredTokens, false, 5)} ${evmPaymentToken.symbol} (${formatFiat(selectedPlanUsd, currency, false, fxRates)}) to buy ${activeSelectedPlanSpec.name} License Key.`
      );
      return;
    }

    setActivating(true);
    setUnlockError(null);
    try {
      const sendRes = await sendCrypto({
        tokenId: evmPaymentToken.id,
        toAddress: botConfig.treasuryAddress,
        amount: Number(requiredTokens.toFixed(6)),
        note: `Ahraxhy Bot License Key (${activeSelectedPlanSpec.name})`,
      });
      if (!sendRes.ok || !sendRes.txHash) {
        throw new Error(sendRes.error || 'License purchase payment broadcast failed');
      }
      setTxHashVerifyInput(sendRes.txHash);
      setTxChainVerify(evmPaymentToken.chainId);
      pushToast('Payment broadcast — minting your signed License Key on confirmation...', 'info');

      await new Promise((r) => setTimeout(r, 5500));
      const verRes = await fetch('/api/terminal/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          mode: 'onchain',
          txHash: sendRes.txHash,
          chainId: evmPaymentToken.chainId,
          payerAddress: activeWallet.addresses[evmPaymentToken.chainId],
          plan: selectedPlan,
        }),
      });
      const verData = await readJsonSafe<ActiveBotSession>(verRes);
      if (!verRes.ok || !verData.verified || !verData.sessionToken) {
        throw new Error(
          verData.error ||
            'Payment sent. Once confirmed on-chain, tap Claim License Key below with your Tx Hash.'
        );
      }
      writeSavedSessionToken(verData.sessionToken);
      setSession(verData);
      setShowUpgradeOverlay(false);
      setScanSeconds(verData.limits.minScanSeconds);
      pushToast(`${activeSelectedPlanSpec.name} License Key issued & activated!`);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Unable to complete License Key purchase');
    } finally {
      setActivating(false);
    }
  };

  const handleVerifyOnChainTxHash = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txHashVerifyInput.trim() || activating) return;
    setActivating(true);
    setUnlockError(null);
    try {
      const res = await fetch('/api/terminal/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          mode: 'onchain',
          txHash: txHashVerifyInput.trim(),
          chainId: txChainVerify,
          payerAddress: activeWallet.addresses[txChainVerify],
          plan: selectedPlan,
        }),
      });
      const data = await readJsonSafe<ActiveBotSession>(res);
      if (!res.ok || !data.verified || !data.sessionToken) {
        throw new Error(data.error || 'On-chain payment receipt verification failed');
      }
      writeSavedSessionToken(data.sessionToken);
      setSession(data);
      setShowUpgradeOverlay(false);
      setScanSeconds(data.limits.minScanSeconds);
      pushToast('Signed License Key claimed & activated!');
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Receipt verification failed');
    } finally {
      setActivating(false);
    }
  };

  // =========================================================================
  // INSTITUTIONAL PRO HELPERS: CALENDAR, JOURNAL, CLOUD WATCHDOG & RISK ENGINE
  // =========================================================================
  const activePairSymbol = forexContext
    ? forexContext.pair.symbol
    : `${baseToken.symbol}/${quoteToken.symbol}`;
  const activeLivePrice = forexContext
    ? (forexContext.bid + forexContext.ask) / 2
    : spotPriceUsd || baseToken.priceUsd;
  const activeDigits = forexContext ? forexContext.pair.digits : activeLivePrice < 1 ? 6 : 2;

  // Simultaneous live market prices for ALL open Paper positions & pending limits across Forex + Crypto
  const [paperLiveMarks, setPaperLiveMarks] = useState<Record<string, number>>({});

  const trackedPaperPairsKey = useMemo(() => {
    const pairs = new Set<string>();
    paperPositions.forEach((p) => {
      if (p.pair) pairs.add(p.pair.toUpperCase());
    });
    pendingLimits.forEach((l) => {
      if (l.pair) pairs.add(l.pair.toUpperCase());
    });
    return Array.from(pairs).sort().join(',');
  }, [paperPositions, pendingLimits]);

  useEffect(() => {
    if (!trackedPaperPairsKey) return;
    let cancelled = false;

    const fetchAllMarks = async () => {
      try {
        const res = await fetch(
          `/api/terminal/live-marks?pairs=${encodeURIComponent(trackedPaperPairsKey)}`,
          {
            credentials: 'same-origin',
            headers: { Accept: 'application/json' },
          }
        );
        if (!res.ok || cancelled) return;
        const data = await readJsonSafe<{ ok?: boolean; marks?: Record<string, number> }>(res);
        if (!cancelled && data.ok && data.marks && typeof data.marks === 'object') {
          setPaperLiveMarks((prev) => ({ ...prev, ...data.marks }));
        }
      } catch {
        // silent background retry on next 3s tick
      }
    };

    void fetchAllMarks();
    const timer = window.setInterval(() => {
      void fetchAllMarks();
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [trackedPaperPairsKey]);

  const getPaperMarkPrice = useCallback(
    (pair: string, fallbackPrice: number): { price: number; isLive: boolean } => {
      const upperPair = pair.toUpperCase();
      if (upperPair === activePairSymbol.toUpperCase() && activeLivePrice > 0) {
        return { price: activeLivePrice, isLive: true };
      }
      const polled = paperLiveMarks[upperPair];
      if (typeof polled === 'number' && Number.isFinite(polled) && polled > 0) {
        return { price: polled, isLive: true };
      }
      // Instant seed from already-loaded wallet live prices for crypto USD/USDC/USDT pairs
      const [baseSym, quoteSym] = upperPair.split('/');
      if (baseSym && ['USD', 'USDC', 'USDT'].includes(quoteSym || '')) {
        const matchedToken = walletTokens.find(
          (t) => t.symbol.toUpperCase() === baseSym && t.priceUsd > 0
        );
        if (matchedToken) {
          return { price: matchedToken.priceUsd, isLive: true };
        }
      }
      return { price: fallbackPrice, isLive: false };
    },
    [activePairSymbol, activeLivePrice, paperLiveMarks, walletTokens]
  );

  const journalStats = useMemo(() => computeJournalStats(journalTrades, 1000), [journalTrades]);

  const effectiveEquityUsd = useMemo(() => {
    if (tradingMode === 'paper') return paperBalanceUsd;
    if (forexContext) return forexContext.freeMarginUsd;
    return resolvedCryptoRail === 'card_broker'
      ? activeSafeWalletCard?.balanceUsd || 0
      : onChainQuoteUsd;
  }, [
    tradingMode,
    paperBalanceUsd,
    forexContext,
    resolvedCryptoRail,
    activeSafeWalletCard?.balanceUsd,
    onChainQuoteUsd,
  ]);

  const totalUnrealizedPaperPnlUsd = useMemo(() => {
    if (paperPositions.length === 0) return 0;
    return paperPositions.reduce((sum, pos) => {
      const liveMark = getPaperMarkPrice(pos.pair, pos.entryPrice).price;
      const diff = pos.side === 'buy' ? liveMark - pos.entryPrice : pos.entryPrice - liveMark;
      const pct = pos.entryPrice > 0 ? diff / pos.entryPrice : 0;
      const lev = pos.leverage || 1;
      const remNotional = pos.stakeUsd * lev * pos.remainingFraction;
      return sum + remNotional * pct;
    }, 0);
  }, [paperPositions, getPaperMarkPrice]);

  const propFirmEval = useMemo(
    () =>
      evaluatePropFirmGuard({
        config: propFirmConfig,
        realizedEquityUsd: effectiveEquityUsd,
        unrealizedPnlUsd: tradingMode === 'paper' ? totalUnrealizedPaperPnlUsd : 0,
        isForexActive: Boolean(forexContext),
      }),
    [propFirmConfig, effectiveEquityUsd, tradingMode, totalUnrealizedPaperPnlUsd, forexContext]
  );

  // AI Post-Trade Performance Coach 1-Click Auto-Fix Handler
  const handleApplyCoachFix = useCallback(
    (action: CoachFixActionId) => {
      if (action === 'tighten_sl') {
        const nextSl = Math.max(0.6, Number((stopLossPct * 0.8).toFixed(2)));
        const nextTp = Math.max(takeProfitPct, Number((nextSl * 2.6).toFixed(2)));
        setStopLossPct(nextSl);
        setTakeProfitPct(nextTp);
        pushToast(`Coach Auto-Fix: Stop Loss tightened to ${nextSl}% & TP set to ${nextTp}%`, 'success');
      } else if (action === 'raise_confidence') {
        const nextConf = Math.min(88, Math.max(76, minConfidence + 6));
        setMinConfidence(nextConf);
        pushToast(`Coach Auto-Fix: Min Confidence raised to ${nextConf}%`, 'success');
      } else if (action === 'enable_kelly') {
        setKellyGuardEnabled(true);
        setAtrSizingEnabled(true);
        pushToast('Coach Auto-Fix: Dynamic Half-Kelly & ATR Sizing enabled', 'success');
      } else if (action === 'enable_prop_guard') {
        setPropFirmConfig(createDefaultPropFirmConfig(Math.max(100, effectiveEquityUsd), 'ftmo_standard', true));
        pushToast('Coach Auto-Fix: FTMO Prop-Firm Floating DD Guard enabled', 'success');
      } else if (action === 'switch_limit_orders') {
        setOrderType('limit_pullback');
        pushToast('Coach Auto-Fix: Switched to Smart Limit Pullback entries to cut slippage', 'success');
      }
    },
    [stopLossPct, takeProfitPct, minConfidence, effectiveEquityUsd, pushToast]
  );

  const sizingInfo = useMemo(() => {
    const baseSizing = computeVolatilityAdjustedSizing({
      accountEquityUsd: effectiveEquityUsd,
      riskPerTradePct,
      atrPct: analysis?.quant?.atrPct || (forexContext ? 0.25 : 1.1),
      stopLossPct,
      maxStopLossPct: session?.limits.maxStopLossPct ?? 1.5,
      leverage: forexContext ? forexContext.leverage : 1,
      isForex: Boolean(forexContext),
      gtradeMinPositionUsd: forexContext?.pair.gtradeMinPositionUsd,
      maxStakeCapUsd: session?.limits.maxStakeUsd ?? null,
      useKellyAdjustment: journalStats.totalTrades >= 10,
      historicalWinRatePct: journalStats.winRatePct,
      avgRiskReward: Math.max(1.5, takeProfitPct / Math.max(0.25, stopLossPct)),
    });
    const kellyMult = kellyGuardEnabled ? kellyGuard.sizeMultiplier : 1;
    const mlMult = mlFilterEnabled && liveMetaLabel ? Math.max(0.4, liveMetaLabel.sizeMultiplier) : 1;
    const compoundMult =
      autoCompoundEnabled && effectiveEquityUsd > 1000
        ? Math.min(2.2, Number((effectiveEquityUsd / 1000).toFixed(2)))
        : 1;
    const combinedMult = Math.max(0.35, Math.min(2.4, kellyMult * mlMult * compoundMult));
    const adjustedStake = Math.max(
      5,
      Math.min(effectiveEquityUsd, Number((baseSizing.recommendedStakeUsd * combinedMult).toFixed(2)))
    );
    return {
      ...baseSizing,
      recommendedStakeUsd: adjustedStake,
      compoundMult,
    };
  }, [
    effectiveEquityUsd,
    riskPerTradePct,
    analysis?.quant?.atrPct,
    forexContext,
    stopLossPct,
    takeProfitPct,
    session?.limits.maxStopLossPct,
    session?.limits.maxStakeUsd,
    journalStats.totalTrades,
    journalStats.winRatePct,
    kellyGuardEnabled,
    kellyGuard.sizeMultiplier,
    mlFilterEnabled,
    liveMetaLabel,
    autoCompoundEnabled,
  ]);

  const refreshCalendar = useCallback(async () => {
    if (!session?.sessionToken) return;
    setCalendarLoading(true);
    try {
      const qs = new URLSearchParams({ pair: activePairSymbol });
      const res = await fetch(`/api/terminal/calendar?${qs.toString()}`, {
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-Ahraxhy-Session': session.sessionToken,
        },
      });
      if (res.ok) {
        const data = await readJsonSafe<EconomicCalendarResponse>(res);
        if (data.ok) setEconCalendar(data);
      }
    } catch {
      // silent refresh
    } finally {
      setCalendarLoading(false);
    }
  }, [session?.sessionToken, activePairSymbol]);

  const refreshJournal = useCallback(async () => {
    if (!session?.sessionToken) return;
    try {
      const res = await fetch('/api/terminal/journal', {
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-Ahraxhy-Session': session.sessionToken,
        },
      });
      if (res.ok) {
        const data = await readJsonSafe<{ ok?: boolean; trades?: BotJournalTrade[] }>(res);
        if (data.ok && Array.isArray(data.trades)) {
          setJournalTrades(data.trades);
        }
      }
    } catch {
      // silent refresh
    }
  }, [session?.sessionToken]);

  const logJournalTrade = useCallback(
    async (trade: Omit<BotJournalTrade, 'id' | 'timestamp'>) => {
      if (!session?.sessionToken) return;
      const localRecord: BotJournalTrade = {
        ...trade,
        id: `jrn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
      };
      setJournalTrades((prev) => [localRecord, ...prev].slice(0, 400));
      try {
        await fetch('/api/terminal/journal', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Ahraxhy-Session': session.sessionToken,
          },
          body: JSON.stringify(localRecord),
        });
      } catch {
        // local optimistic copy already recorded
      }
    },
    [session?.sessionToken]
  );

  const handleClearPaperJournal = useCallback(async () => {
    setPaperBalanceUsd(1000);
    setPaperPositions([]);
    setPendingLimits((prev) => prev.filter((o) => o.mode !== 'paper'));
    setJournalTrades((prev) => prev.filter((t) => t.mode !== 'paper'));
    if (session?.sessionToken) {
      try {
        await fetch('/api/terminal/journal?mode=paper', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: {
            Accept: 'application/json',
            'X-Ahraxhy-Session': session.sessionToken,
          },
        });
      } catch {
        // ignore
      }
    }
    pushToast('Paper simulator reset to $1,000.00 ($0 real funds affected)', 'info');
  }, [session?.sessionToken, pushToast]);

  const refreshCloudDaemon = useCallback(async () => {
    if (!session?.sessionToken) return;
    setCloudLoading(true);
    try {
      const res = await fetch('/api/terminal/daemon/status', {
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-Ahraxhy-Session': session.sessionToken,
        },
      });
      if (res.ok) {
        const data = await readJsonSafe<{ ok?: boolean; watcher?: CloudDaemonWatcher | null }>(res);
        if (data.ok) setCloudWatcher(data.watcher || null);
      }
    } catch {
      // silent
    } finally {
      setCloudLoading(false);
    }
  }, [session?.sessionToken]);

  const handleStartCloudDaemon = useCallback(
    async (webhookUrl: string) => {
      if (!session?.sessionToken) return;
      setCloudLoading(true);
      try {
        const res = await fetch('/api/terminal/daemon/start', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Ahraxhy-Session': session.sessionToken,
          },
          body: JSON.stringify({
            symbol: activePairSymbol,
            marketType: forexContext ? 'forex' : 'crypto',
            forexPairCode: forexContext?.pair.code,
            binanceSymbol: forexContext ? forexContext.pair.code : binanceSymbol,
            interval: interval === '1s' ? '15m' : interval,
            mode: tradingMode,
            riskProfile,
            riskPerTradePct,
            newsBlackoutEnabled,
            alertWebhookUrl: webhookUrl.trim() || undefined,
          }),
        });
        const data = await readJsonSafe<{ ok?: boolean; watcher?: CloudDaemonWatcher; error?: string }>(res);
        if (!res.ok || !data.ok || !data.watcher) {
          throw new Error(data.error || 'Unable to start 24/7 Cloud Watchdog');
        }
        setCloudWatcher(data.watcher);
        pushToast(`24/7 Cloud Watchdog armed on ${activePairSymbol} (${tradingMode.toUpperCase()})`, 'success');
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Cloud Watchdog start failed', 'error');
      } finally {
        setCloudLoading(false);
      }
    },
    [
      session?.sessionToken,
      activePairSymbol,
      forexContext,
      binanceSymbol,
      interval,
      tradingMode,
      riskProfile,
      riskPerTradePct,
      newsBlackoutEnabled,
      pushToast,
    ]
  );

  const handleStopCloudDaemon = useCallback(async () => {
    if (!session?.sessionToken) return;
    setCloudLoading(true);
    try {
      const res = await fetch('/api/terminal/daemon/stop', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Ahraxhy-Session': session.sessionToken,
        },
        body: JSON.stringify({}),
      });
      const data = await readJsonSafe<{ ok?: boolean; watcher?: CloudDaemonWatcher | null }>(res);
      if (data.ok) setCloudWatcher(data.watcher || null);
      pushToast('24/7 Cloud Watchdog stopped', 'info');
    } catch {
      // ignore
    } finally {
      setCloudLoading(false);
    }
  }, [session?.sessionToken, pushToast]);

  useEffect(() => {
    if (!session?.verified) return;
    void refreshCalendar();
    void refreshJournal();
    void refreshCloudDaemon();
  }, [session?.verified, refreshCalendar, refreshJournal, refreshCloudDaemon]);

  const closePaperPosition = useCallback(
    (pos: PaperPosition, exitPrice: number, exitReason: string, fraction = 1) => {
      const closeFrac = Math.max(0.1, Math.min(1, fraction));
      const closedStake = pos.stakeUsd * pos.remainingFraction * closeFrac;
      const frictionRate = pos.marketType === 'forex' ? 0.0003 : 0.0008;
      const adjExit = pos.side === 'buy' ? exitPrice * (1 - frictionRate) : exitPrice * (1 + frictionRate);
      const rawMovePct =
        pos.side === 'buy'
          ? (adjExit - pos.entryPrice) / Math.max(1e-9, pos.entryPrice)
          : (pos.entryPrice - adjExit) / Math.max(1e-9, pos.entryPrice);
      const pnlUsd = Number((closedStake * pos.leverage * rawMovePct).toFixed(2));
      const pnlPct = Number((rawMovePct * pos.leverage * 100).toFixed(2));
      const initialRiskDist = Math.max(1e-9, Math.abs(pos.entryPrice - pos.stopLossPrice));
      const rMultiple = Number(
        ((pos.side === 'buy' ? adjExit - pos.entryPrice : pos.entryPrice - adjExit) / initialRiskDist).toFixed(2)
      );
      const slippageBps = Number(
        ((Math.abs(pos.entryPrice - pos.expectedEntryPrice) / Math.max(1e-9, pos.expectedEntryPrice)) * 10000).toFixed(1)
      );

      setPaperBalanceUsd((prev) => Number(Math.max(1, prev + pnlUsd).toFixed(2)));
      if (pnlUsd < 0 && paperBalanceUsd > 0) {
        const lossPctOfEq = (Math.abs(pnlUsd) / paperBalanceUsd) * 100;
        setDailyLossPctUsed((prev) => Number((prev + lossPctOfEq).toFixed(2)));
      }

      if (closeFrac >= 0.999) {
        setPaperPositions((prev) => prev.filter((p) => p.id !== pos.id));
      } else {
        const bePrice =
          pos.side === 'buy' ? pos.entryPrice * 1.0005 : pos.entryPrice * 0.9995;
        setPaperPositions((prev) =>
          prev.map((p) =>
            p.id === pos.id
              ? {
                  ...p,
                  tp1Hit: true,
                  breakevenLocked: true,
                  stopLossPrice: Number(bePrice.toFixed(p.digits)),
                  remainingFraction: Number((p.remainingFraction * (1 - closeFrac)).toFixed(4)),
                }
              : p
          )
        );
      }

      void logJournalTrade({
        pair: pos.pair,
        marketType: pos.marketType,
        mode: 'paper',
        side: pos.side,
        entryPrice: Number(pos.entryPrice.toFixed(pos.digits)),
        exitPrice: Number(adjExit.toFixed(pos.digits)),
        expectedEntryPrice: Number(pos.expectedEntryPrice.toFixed(pos.digits)),
        slippageBps,
        stakeUsd: Number(closedStake.toFixed(2)),
        pnlUsd,
        pnlPct,
        rMultiple,
        exitReason,
        regime: pos.regime,
      });

      addLog({
        type: 'executed',
        title: `PAPER ${exitReason} · ${pos.side.toUpperCase()} ${pos.pair}`,
        detail: `${pnlUsd >= 0 ? '+' : ''}$${pnlUsd.toFixed(2)} (${rMultiple >= 0 ? '+' : ''}${rMultiple}R) · Entry ${pos.entryPrice.toFixed(pos.digits)} → Exit ${adjExit.toFixed(pos.digits)}`,
      });
      triggerBotAlert(
        pnlUsd >= 0 ? 'tp' : 'sl',
        `Ahraxhy Bot · ${pos.pair} ${exitReason}`,
        `${pos.side.toUpperCase()} ${pnlUsd >= 0 ? '+' : ''}$${pnlUsd.toFixed(2)} (${rMultiple >= 0 ? '+' : ''}${rMultiple}R)`
      );
    },
    [paperBalanceUsd, logJournalTrade, addLog, triggerBotAlert]
  );

  const handleGlobalKillSwitch = useCallback(async () => {
    setKillSwitchTripped(true);
    setBotRunning(false);
    setPendingLimits([]);

    // 1. Close all paper positions at their current live multi-pair mark price
    paperPositions.forEach((p) => {
      const { price: mark } = getPaperMarkPrice(p.pair, p.entryPrice);
      closePaperPosition(p, mark, 'EMERGENCY_KILL_SWITCH', 1);
    });

    // 2. Stop 24/7 Cloud Watchdog
    if (cloudWatcher?.active) {
      void handleStopCloudDaemon();
    }

    // 3. Close any open on-chain Forex positions if callback available
    if (forexContext?.openPairPositions?.length && forexContext.onCloseForexPosition) {
      for (const pos of forexContext.openPairPositions) {
        await forexContext.onCloseForexPosition(pos.id, 'Ahraxhy Global Emergency Kill Switch');
      }
    }

    addLog({
      type: 'guard',
      title: 'GLOBAL EMERGENCY KILL SWITCH ACTIVATED',
      detail: 'Bot halted, pending limit orders cancelled, 24/7 cloud watchdog stopped, and active paper/pair exposure flattened.',
    });
    pushToast('Emergency Kill Switch activated — all bot automation halted', 'error');
  }, [
    paperPositions,
    getPaperMarkPrice,
    closePaperPosition,
    cloudWatcher?.active,
    handleStopCloudDaemon,
    forexContext,
    addLog,
    pushToast,
  ]);

  const executeBotOrder = useCallback(
    async (
      direction: 'buy' | 'sell',
      reasonLabel: string,
      overrideBaseQty?: number,
      signalTargets?: {
        stopLossUsd?: number;
        takeProfitUsd?: number;
        tp1PriceUsd?: number;
        tp2PriceUsd?: number;
        limitEntryPriceUsd?: number;
        regime?: MarketRegimeType;
        bypassLimitQueue?: boolean;
      }
    ) => {
      if (!session) return false;
      if (killSwitchTripped) {
        addLog({
          type: 'guard',
          title: 'Order Blocked — Emergency Kill Switch Active',
          detail: 'Reset the Global Kill Switch before executing new trades.',
        });
        return false;
      }

      // PROP-FIRM FLOATING DRAWDOWN & WEEKEND FOREX GAP GUARD
      if (propFirmEval.breached && overrideBaseQty === undefined) {
        addLog({
          type: 'guard',
          title: 'Prop-Firm Guard Blocked Entry',
          detail: propFirmEval.breachReason || 'Prop-Firm daily/overall floating drawdown cap reached.',
        });
        pushToast(propFirmEval.breachReason || 'Prop-Firm Guard locked new entries', 'error');
        return false;
      }

      // PHASE 7: MULTI-TIMEFRAME CONFLUENCE GUARD (blocks autonomous entries fighting 4/4 aligned trend)
      const isManualClick = reasonLabel.toLowerCase().includes('manual');
      if (mtfConfluenceGuardEnabled && !isManualClick && overrideBaseQty === undefined) {
        const opposingStrong =
          (direction === 'buy' && mtfConfluence.consensus === 'STRONG_BEARISH') ||
          (direction === 'sell' && mtfConfluence.consensus === 'STRONG_BULLISH');
        if (opposingStrong) {
          addLog({
            type: 'guard',
            title: `MTF Confluence Guard Blocked ${direction.toUpperCase()} ${activePairSymbol}`,
            detail: `All 4 timeframes (5m·15m·1h·4h) are ${mtfConfluence.consensus.replace(/_/g, ' ')} — avoided fighting institutional momentum.`,
          });
          return false;
        }
      }

      // MULTI-PAIR PORTFOLIO CORRELATION GUARD (prevents double USD / JPY / Crypto Beta exposure)
      if (correlationGuardEnabled && overrideBaseQty === undefined) {
        const activePortfolioExposure: Array<{ pair: string; side: 'buy' | 'sell' }> = [];
        paperPositions.forEach((p) => activePortfolioExposure.push({ pair: p.pair, side: p.side }));
        if (forexContext?.openPairPositions) {
          forexContext.openPairPositions.forEach((p) =>
            activePortfolioExposure.push({ pair: forexContext.pair.symbol, side: p.side })
          );
        }
        if (openPosition) {
          activePortfolioExposure.push({ pair: openPosition.pair, side: 'buy' });
        }
        const conflict = checkPortfolioCorrelationConflict(
          activePairSymbol,
          direction,
          activePortfolioExposure
        );
        if (conflict.conflict && conflict.reason) {
          addLog({
            type: 'guard',
            title: `Correlation Guard Blocked ${direction.toUpperCase()} ${activePairSymbol}`,
            detail: conflict.reason,
          });
          return false;
        }
      }

      // SMART LIMIT PULLBACK ENTRY QUEUE (reduces spread/slippage cost vs market orders)
      if (
        orderType === 'limit_pullback' &&
        !signalTargets?.bypassLimitQueue &&
        overrideBaseQty === undefined &&
        activeLivePrice > 0
      ) {
        const pullbackMult = forexContext ? 0.0008 : 0.0025;
        const limitPrice =
          signalTargets?.limitEntryPriceUsd && signalTargets.limitEntryPriceUsd > 0
            ? signalTargets.limitEntryPriceUsd
            : direction === 'buy'
            ? activeLivePrice * (1 - pullbackMult)
            : activeLivePrice * (1 + pullbackMult);
        const slFrac = sizingInfo.effectiveStopLossPct / 100;
        const tpFrac = Math.max(takeProfitPct / 100, slFrac * (session.limits.minRiskRewardRatio ?? 2));
        const slPrice =
          signalTargets?.stopLossUsd || (direction === 'buy' ? limitPrice * (1 - slFrac) : limitPrice * (1 + slFrac));
        const tp2Price =
          signalTargets?.tp2PriceUsd ||
          signalTargets?.takeProfitUsd ||
          (direction === 'buy' ? limitPrice * (1 + tpFrac) : limitPrice * (1 - tpFrac));
        const tp1Price =
          signalTargets?.tp1PriceUsd ||
          (direction === 'buy' ? limitPrice + (tp2Price - limitPrice) * 0.5 : limitPrice - (limitPrice - tp2Price) * 0.5);

        const enteredStakeFiat = parseFloat(stakeCurrencyStr) || 0;
        const rawStakeUsd = atrSizingEnabled
          ? Math.max(5, sizingInfo.recommendedStakeUsd)
          : enteredStakeFiat > 0 && activeFxRate > 0
          ? enteredStakeFiat / activeFxRate
          : Math.max(5, effectiveEquityUsd * 0.1);

        const limitOrder: PendingLimitOrder = {
          id: `lim-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pair: activePairSymbol,
          marketType: forexContext ? 'forex' : 'crypto',
          mode: tradingMode,
          side: direction,
          limitPrice: Number(limitPrice.toFixed(activeDigits)),
          stopLossPrice: Number(slPrice.toFixed(activeDigits)),
          tp1Price: Number(tp1Price.toFixed(activeDigits)),
          tp2Price: Number(tp2Price.toFixed(activeDigits)),
          stakeUsd: Number(rawStakeUsd.toFixed(2)),
          createdAt: Date.now(),
          expiresAt: Date.now() + 20 * 60_000,
          reasonLabel,
          regime: signalTargets?.regime || analysis?.quant?.marketRegime,
        };
        setPendingLimits((prev) => [
          limitOrder,
          ...prev.filter((o) => !(o.pair === activePairSymbol && o.side === direction)).slice(0, 5),
        ]);
        addLog({
          type: 'info',
          title: `Smart Limit Queued · ${direction.toUpperCase()} ${activePairSymbol}`,
          detail: `Waiting for pullback to ${limitOrder.limitPrice} (Live ${activeLivePrice.toFixed(activeDigits)}) · Auto-expires in 20m.`,
        });
        return true;
      }

      // ISOLATED PAPER TRADING EXECUTION PATH ($0 REAL FUNDS — LIVE MARKET PRICES + REALISTIC FRICTION)
      if (tradingMode === 'paper') {
        if (activeLivePrice <= 0) {
          addLog({
            type: 'guard',
            title: 'Paper Trade Waiting for Live Price Feed',
            detail: `Live market price for ${activePairSymbol} is still loading.`,
          });
          return false;
        }
        const samePairPaper = paperPositions.filter((p) => p.pair === activePairSymbol);
        // Close opposing paper positions first
        const opposingPaper = samePairPaper.filter((p) => p.side !== direction);
        opposingPaper.forEach((op) => {
          closePaperPosition(op, activeLivePrice, `SIGNAL_REVERSAL (${reasonLabel})`, 1);
        });

        const sameSidePaper = samePairPaper.filter((p) => p.side === direction);
        const maxSameSide = botPurpose === 'investing' ? 3 : 1;
        if (sameSidePaper.length >= maxSameSide) {
          addLog({
            type: 'info',
            title: `Paper Managing Active ${direction.toUpperCase()} ${activePairSymbol}`,
            detail: `Already tracking ${sameSidePaper.length} open paper position(s) with TP1/TP2/SL protection.`,
          });
          return true;
        }

        const enteredStakeFiat = parseFloat(stakeCurrencyStr) || 0;
        let stakeUsd = atrSizingEnabled
          ? sizingInfo.recommendedStakeUsd
          : activeFxRate > 0 && enteredStakeFiat > 0
          ? enteredStakeFiat / activeFxRate
          : paperBalanceUsd * 0.1;
        stakeUsd = Math.max(5, Math.min(paperBalanceUsd * 0.5, stakeUsd));
        if (stakeUsd > paperBalanceUsd) {
          addLog({
            type: 'guard',
            title: 'Paper Equity Insufficient',
            detail: 'Reset Paper Simulator in the Journal tab to replenish virtual $1,000 balance.',
          });
          return false;
        }

        const lev = forexContext ? Math.max(1, Math.min(forexContext.leverage, 50)) : 1;
        const friction = forexContext ? 0.0003 : 0.0008;
        const fillPrice = direction === 'buy' ? activeLivePrice * (1 + friction) : activeLivePrice * (1 - friction);
        const slFrac = sizingInfo.effectiveStopLossPct / 100;
        const tpFrac = Math.max(takeProfitPct / 100, slFrac * (session.limits.minRiskRewardRatio ?? 2));
        let slPrice = direction === 'buy' ? fillPrice * (1 - slFrac) : fillPrice * (1 + slFrac);
        let tp2Price = direction === 'buy' ? fillPrice * (1 + tpFrac) : fillPrice * (1 - tpFrac);
        if (signalTargets?.stopLossUsd) {
          const okSl = direction === 'buy' ? signalTargets.stopLossUsd < fillPrice : signalTargets.stopLossUsd > fillPrice;
          if (okSl) slPrice = signalTargets.stopLossUsd;
        }
        if (signalTargets?.tp2PriceUsd || signalTargets?.takeProfitUsd) {
          const cand = signalTargets.tp2PriceUsd || signalTargets.takeProfitUsd || 0;
          const okTp = direction === 'buy' ? cand > fillPrice : cand < fillPrice;
          if (okTp) tp2Price = cand;
        }
        const tp1Price =
          signalTargets?.tp1PriceUsd &&
          (direction === 'buy' ? signalTargets.tp1PriceUsd > fillPrice : signalTargets.tp1PriceUsd < fillPrice)
            ? signalTargets.tp1PriceUsd
            : direction === 'buy'
            ? fillPrice + (tp2Price - fillPrice) * 0.5
            : fillPrice - (fillPrice - tp2Price) * 0.5;

        const newPaperPos: PaperPosition = {
          id: `pap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pair: activePairSymbol,
          marketType: forexContext ? 'forex' : 'crypto',
          side: direction,
          entryPrice: Number(fillPrice.toFixed(activeDigits)),
          expectedEntryPrice: Number(activeLivePrice.toFixed(activeDigits)),
          stakeUsd: Number(stakeUsd.toFixed(2)),
          remainingFraction: 1,
          leverage: lev,
          stopLossPrice: Number(slPrice.toFixed(activeDigits)),
          tp1Price: Number(tp1Price.toFixed(activeDigits)),
          tp2Price: Number(tp2Price.toFixed(activeDigits)),
          tp1Hit: false,
          breakevenLocked: false,
          peakPrice: Number(fillPrice.toFixed(activeDigits)),
          openedAt: Date.now(),
          regime: signalTargets?.regime || analysis?.quant?.marketRegime,
          digits: activeDigits,
        };
        setPaperPositions((prev) => [newPaperPos, ...prev]);
        addLog({
          type: 'executed',
          title: `PAPER ${direction.toUpperCase()} ${activePairSymbol} ($${stakeUsd.toFixed(2)})`,
          detail: `${reasonLabel} · Entry ${newPaperPos.entryPrice} · TP1 ${newPaperPos.tp1Price} · TP2 ${newPaperPos.tp2Price} · SL ${newPaperPos.stopLossPrice}`,
        });
        triggerBotAlert(
          'entry',
          `Ahraxhy Entry · ${direction.toUpperCase()} ${activePairSymbol}`,
          `Entry ${newPaperPos.entryPrice} · TP1 ${newPaperPos.tp1Price} · SL ${newPaperPos.stopLossPrice}`
        );
        pushToast(`Paper ${direction.toUpperCase()} ${activePairSymbol} opened ($0 real risk)`, 'success');
        return true;
      }

      // LIVE ON-CHAIN gTrade FOREX AUTONOMOUS EXPERT EXECUTION PATH (Arbitrum / Polygon USDC)
      if (forexContext) {
        if (forexContext.pair.gtradePairIndex === null) {
          addLog({
            type: 'guard',
            title: `${forexContext.pair.symbol} Not Listed On-Chain`,
            detail: `Switch to an on-chain gTrade pair (EUR/USD, GBP/USD, USD/JPY, USD/CHF, AUD/USD, USD/CAD, NZD/USD, EUR/GBP, EUR/JPY, GBP/JPY, AUD/JPY, USD/MXN, USD/ZAR) for real USDC settlement.`,
          });
          return false;
        }
        const pairPositions = forexContext.openPairPositions || [];

        // 1. Professional Reversal Exit: close opposing on-chain position(s) first to settle real USDC profit/loss
        const opposingPositions = pairPositions.filter((p) => p.side !== direction);
        if (opposingPositions.length > 0 && forexContext.onCloseForexPosition) {
          for (const op of opposingPositions) {
            const closeRes = await forexContext.onCloseForexPosition(
              op.id,
              `Ahraxhy Bot Auto-${direction.toUpperCase()} Reversal (${reasonLabel})`
            );
            if (closeRes.ok) {
              addLog({
                type: 'executed',
                title: `On-Chain Closed ${op.side.toUpperCase()} ${forexContext.pair.symbol}`,
                detail: `Settled opposing position on ${forexContext.chainId} before rotating into ${direction.toUpperCase()}.`,
                txHash: closeRes.txHash,
                chainId: forexContext.chainId,
              });
            }
          }
        }

        // 2. Professional exposure cap (Auto-Trader holds 1 crisp trade per pair; Auto-Investor DCA scales up to 3)
        const sameSidePositions = pairPositions.filter((p) => p.side === direction);
        const maxSameSide = botPurpose === 'investing' ? 3 : 1;
        if (sameSidePositions.length >= maxSameSide) {
          addLog({
            type: 'info',
            title: `Managing Active On-Chain ${direction.toUpperCase()} ${forexContext.pair.symbol}`,
            detail: `Already holding ${sameSidePositions.length} live on-chain position(s) — trailing profit & stop-loss protection active.`,
          });
          return true;
        }

        // 3. Volatility-Adjusted ATR / Liquidation-Safe Real USDC Sizing
        if (!sizingInfo.liquidationSafe && sizingInfo.liquidationWarning) {
          addLog({
            type: 'guard',
            title: 'Forex Liquidation Safety Guard Blocked Order',
            detail: sizingInfo.liquidationWarning,
          });
          return false;
        }
        const enteredStakeFiat = parseFloat(stakeCurrencyStr) || 0;
        let rawStakeUsd =
          atrSizingEnabled && sizingInfo.recommendedStakeUsd > 0
            ? sizingInfo.recommendedStakeUsd
            : activeFxRate > 0
            ? enteredStakeFiat / activeFxRate
            : 0;
        if (rawStakeUsd <= 0 && forexContext.freeMarginUsd > 0) {
          rawStakeUsd = forexContext.freeMarginUsd * (botPurpose === 'investing' ? 0.15 : 0.1);
          const minNeededUsdc = forexContext.pair.gtradeMinPositionUsd / Math.max(10, forexContext.leverage);
          if (rawStakeUsd < minNeededUsdc && forexContext.freeMarginUsd >= minNeededUsdc) {
            rawStakeUsd = minNeededUsdc * 1.02;
          }
          if (session.limits.maxStakeUsd !== null) {
            rawStakeUsd = Math.min(rawStakeUsd, session.limits.maxStakeUsd);
          }
          const dec = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
          const autoFiat = rawStakeUsd * activeFxRate;
          if (autoFiat > 0) {
            setStakeCurrencyStr(autoFiat.toFixed(dec));
          }
        }

        if (rawStakeUsd <= 0 || forexContext.freeMarginUsd <= 0) {
          addLog({
            type: 'guard',
            title: `Real ${forexContext.chainId.toUpperCase()} USDC Required`,
            detail: `Signal issued (${direction.toUpperCase()} ${forexContext.pair.symbol}), but your wallet has 0 USDC on ${forexContext.chainId}. Deposit real USDC + gas to execute on-chain.`,
          });
          return false;
        }
        if (session.limits.maxStakeUsd !== null && rawStakeUsd > session.limits.maxStakeUsd) {
          rawStakeUsd = session.limits.maxStakeUsd;
        }
        if (rawStakeUsd > forexContext.freeMarginUsd) {
          rawStakeUsd = forexContext.freeMarginUsd * 0.95;
        }

        const entry = direction === 'buy' ? forexContext.ask : forexContext.bid;
        const slFrac = sizingInfo.effectiveStopLossPct / 100;
        const tpFrac = Math.max(takeProfitPct / 100, slFrac * (session.limits.minRiskRewardRatio ?? 2));
        let slPrice = direction === 'buy' ? entry * (1 - slFrac) : entry * (1 + slFrac);
        let tpPrice = direction === 'buy' ? entry * (1 + tpFrac) : entry * (1 - tpFrac);

        if (signalTargets?.stopLossUsd && signalTargets.stopLossUsd > 0) {
          const validSl =
            direction === 'buy'
              ? signalTargets.stopLossUsd < entry
              : signalTargets.stopLossUsd > entry;
          if (validSl) slPrice = signalTargets.stopLossUsd;
        }
        if (signalTargets?.takeProfitUsd && signalTargets.takeProfitUsd > 0) {
          const validTp =
            direction === 'buy'
              ? signalTargets.takeProfitUsd > entry
              : signalTargets.takeProfitUsd < entry;
          if (validTp) tpPrice = signalTargets.takeProfitUsd;
        }

        setExecutingAuto(true);
        try {
          const fxExec = await forexContext.onExecuteForexSignal({
            side: direction,
            marginUsd: rawStakeUsd,
            stopLossPrice: Number(slPrice.toFixed(forexContext.pair.digits)),
            takeProfitPrice: Number(tpPrice.toFixed(forexContext.pair.digits)),
            reasonLabel,
          });
          if (!fxExec.ok) {
            addLog({
              type: 'guard',
              title: `On-Chain Forex Auto-${direction.toUpperCase()} Halted`,
              detail: fxExec.error || 'Unable to execute on-chain gTrade position.',
            });
            return false;
          }
          addLog({
            type: 'executed',
            title: `On-Chain Auto-${direction.toUpperCase()} ${forexContext.pair.symbol}`,
            detail: `${reasonLabel} · Entry ${formatForexRate(entry, forexContext.pair.digits)} · TP ${formatForexRate(tpPrice, forexContext.pair.digits)} · SL ${formatForexRate(slPrice, forexContext.pair.digits)} · ${rawStakeUsd.toFixed(2)} USDC (${forexContext.leverage}x)`,
            txHash: fxExec.txHash,
            chainId: forexContext.chainId,
          });
          return true;
        } finally {
          setExecutingAuto(false);
        }
      }

      // LIVE SAFEWALLET USD CARD BROKER EXECUTION PATH (Instant, Zero Gas, All 18 Major Coins + Real Receipts)
      if (resolvedCryptoRail === 'card_broker') {
        if (!activeSafeWalletCard) {
          addLog({
            type: 'guard',
            title: 'No SafeWallet USD Card Found',
            detail: 'Create or fund a SafeWallet USD Card in the Cards tab, or switch rail to On-Chain DEX.',
          });
          return false;
        }
        if (activeSafeWalletCard.frozen) {
          addLog({
            type: 'guard',
            title: 'SafeWallet Card Frozen',
            detail: `Unfreeze card SW88 •••• ${activeSafeWalletCard.last4} in the Cards tab before bot trading.`,
          });
          return false;
        }
        if (!matchedBrokerCoin) {
          addLog({
            type: 'info',
            title: `${baseToken.symbol} Not in SafeWallet Card Broker Catalog`,
            detail: 'Switch to BTC, ETH, BNB, SOL, TON, TRX, XRP, POL, ARB, AVAX, DOGE, LINK, UNI, AAVE, CAKE or PEPE — or switch rail to On-Chain DEX.',
          });
          return false;
        }

        const enteredStakeFiat = parseFloat(stakeCurrencyStr) || 0;
        let rawStakeUsd = activeFxRate > 0 ? enteredStakeFiat / activeFxRate : 0;

        if (direction === 'buy') {
          if (rawStakeUsd <= 0 && activeSafeWalletCard.balanceUsd >= 1) {
            rawStakeUsd = Math.min(
              activeSafeWalletCard.balanceUsd,
              Math.max(10, Math.min(500, activeSafeWalletCard.balanceUsd * (botPurpose === 'investing' ? 0.08 : 0.05)))
            );
            if (session.limits.maxStakeUsd !== null) {
              rawStakeUsd = Math.min(rawStakeUsd, session.limits.maxStakeUsd);
            }
            const dec = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
            setStakeCurrencyStr((rawStakeUsd * activeFxRate).toFixed(dec));
          }
          if (rawStakeUsd < 1) {
            addLog({
              type: 'guard',
              title: 'Minimum Card Buy is $1.00 USD',
              detail: `SafeWallet Card SW88 •••• ${activeSafeWalletCard.last4} has $${activeSafeWalletCard.balanceUsd.toFixed(2)} available.`,
            });
            return false;
          }
          if (session.limits.maxStakeUsd !== null && rawStakeUsd > session.limits.maxStakeUsd) {
            addLog({
              type: 'guard',
              title: `Stake Cap (${formatFiat(session.limits.maxStakeUsd, currency, false, fxRates)}) Exceeded`,
              detail: `Your ${session.plan} plan caps single trade stake at $${session.limits.maxStakeUsd.toLocaleString()}.`,
            });
            return false;
          }
          if (activeSafeWalletCard.balanceUsd + 0.0001 < rawStakeUsd) {
            addLog({
              type: 'guard',
              title: 'Insufficient SafeWallet Card Balance',
              detail: `Needed $${rawStakeUsd.toFixed(2)}, card SW88 •••• ${activeSafeWalletCard.last4} has $${activeSafeWalletCard.balanceUsd.toFixed(2)}.`,
            });
            return false;
          }

          setExecutingAuto(true);
          try {
            const linkedDestAddr =
              activeWallet.addresses[matchedBrokerCoin.chainId] || evmWalletAddress;
            const botBuyHeaders = await getFirebaseAuthHeaders({
              'Content-Type': 'application/json',
              Accept: 'application/json',
            });
            const res = await fetch('/api/cards/safewallet/buy-coin', {
              method: 'POST',
              credentials: 'same-origin',
              headers: botBuyHeaders,
              body: JSON.stringify({
                walletAddress: evmWalletAddress,
                cardId: activeSafeWalletCard.id,
                tokenId: matchedBrokerCoin.tokenId,
                spendUsd: Number(rawStakeUsd.toFixed(2)),
                destinationAddress: linkedDestAddr,
              }),
            });
            const data = await readJsonSafe<{
              ok?: boolean;
              card?: VirtualCardRecord;
              trade?: {
                receiptRef: string;
                coinAmount: number;
                spotPriceUsd: number;
                grossUsd: number;
                brokerFeeUsd: number;
                brokerFeePct: number;
                cardLast4: string;
                destinationAddress: string;
                createdAt: number;
              };
              brokerHoldings?: Array<{ tokenId: string; amount: number }>;
            }>(res);
            if (!res.ok || !data.ok || !data.trade || !data.card) {
              throw new Error(data.error || 'SafeWallet Card BUY order rejected');
            }

            setSafeWalletCards((prev) => prev.map((c) => (c.id === data.card!.id ? data.card! : c)));
            recordBrokerCoinTrade({
              side: 'buy',
              tokenId: matchedBrokerCoin.tokenId,
              tokenSymbol: matchedBrokerCoin.symbol,
              chainId: matchedBrokerCoin.chainId,
              coinAmount: data.trade.coinAmount,
              grossUsd: data.trade.grossUsd,
              brokerFeeUsd: data.trade.brokerFeeUsd,
              brokerFeePct: data.trade.brokerFeePct,
              cardLast4: data.trade.cardLast4,
              destinationAddress: data.trade.destinationAddress || linkedDestAddr,
              receiptRef: data.trade.receiptRef,
              timestamp: data.trade.createdAt,
              updatedHoldings: data.brokerHoldings,
            });

            const entry = data.trade.spotPriceUsd || spotPriceUsd || baseToken.priceUsd;
            const clampedSl = Math.min(stopLossPct, session.limits.maxStopLossPct ?? 1.5);
            const slTarget =
              signalTargets?.stopLossUsd && signalTargets.stopLossUsd > 0 && signalTargets.stopLossUsd < entry
                ? signalTargets.stopLossUsd
                : entry * (1 - clampedSl / 100);
            const tpTarget =
              signalTargets?.takeProfitUsd && signalTargets.takeProfitUsd > entry
                ? signalTargets.takeProfitUsd
                : entry * (1 + takeProfitPct / 100);

            setOpenPosition({
              pair: `${matchedBrokerCoin.symbol}/USD`,
              baseTokenId: baseToken.id,
              quoteTokenId: quoteToken.id,
              entryPriceUsd: entry,
              peakPriceUsd: entry,
              stopLossUsd: slTarget,
              takeProfitUsd: tpTarget,
              breakevenLocked: false,
              amountBase: data.trade.coinAmount,
              openedAt: Date.now(),
              rail: 'card_broker',
              brokerTokenId: matchedBrokerCoin.tokenId,
            });

            addLog({
              type: 'executed',
              title: `Card Bot BUY ${matchedBrokerCoin.symbol} · $${data.trade.grossUsd.toFixed(2)}`,
              detail: `+${formatTokenAmount(data.trade.coinAmount, false, 6)} ${matchedBrokerCoin.symbol} @ $${entry.toLocaleString()} · Fee ${data.trade.brokerFeePct}% · Card bal $${data.card.balanceUsd.toLocaleString()} (${reasonLabel})`,
              receiptRef: data.trade.receiptRef,
            });
            pushToast(
              `Ahraxhy Bot bought ${formatTokenAmount(data.trade.coinAmount, false, 5)} ${matchedBrokerCoin.symbol} via Card SW88 •••• ${data.card.last4}`,
              'success'
            );
            return true;
          } catch (err) {
            addLog({
              type: 'guard',
              title: 'Card Bot BUY Failed',
              detail: err instanceof Error ? err.message : 'Unable to execute SafeWallet Card buy',
            });
            return false;
          } finally {
            setExecutingAuto(false);
          }
        } else {
          // SELL via SafeWallet Card Broker -> Credits USD straight back to SafeWallet USD Card
          const heldCoin = brokerBalances[matchedBrokerCoin.tokenId] || 0;
          if (heldCoin <= 0.00000001) {
            addLog({
              type: 'info',
              title: `No ${matchedBrokerCoin.symbol} in Broker Vault to Sell`,
              detail: `Buy ${matchedBrokerCoin.symbol} first (or wait for next BUY signal) before the bot can sell back to USD.`,
            });
            return false;
          }
          const liveCoinPrice = spotPriceUsd > 0 ? spotPriceUsd : baseToken.priceUsd;
          let sellCoinQty =
            overrideBaseQty && overrideBaseQty > 0
              ? Math.min(overrideBaseQty, heldCoin)
              : rawStakeUsd > 0 && liveCoinPrice > 0
              ? Math.min(heldCoin, rawStakeUsd / liveCoinPrice)
              : heldCoin;
          if (liveCoinPrice > 0 && sellCoinQty * liveCoinPrice < 0.55) {
            sellCoinQty = heldCoin;
          }

          setExecutingAuto(true);
          try {
            const linkedDestAddr =
              activeWallet.addresses[matchedBrokerCoin.chainId] || evmWalletAddress;
            const botSellHeaders = await getFirebaseAuthHeaders({
              'Content-Type': 'application/json',
              Accept: 'application/json',
            });
            const res = await fetch('/api/cards/safewallet/sell-coin', {
              method: 'POST',
              credentials: 'same-origin',
              headers: botSellHeaders,
              body: JSON.stringify({
                walletAddress: evmWalletAddress,
                cardId: activeSafeWalletCard.id,
                tokenId: matchedBrokerCoin.tokenId,
                coinAmount: Number(sellCoinQty.toFixed(8)),
                destinationAddress: linkedDestAddr,
              }),
            });
            const data = await readJsonSafe<{
              ok?: boolean;
              card?: VirtualCardRecord;
              trade?: {
                receiptRef: string;
                coinAmount: number;
                spotPriceUsd: number;
                grossUsd: number;
                netUsd: number;
                brokerFeeUsd: number;
                brokerFeePct: number;
                cardLast4: string;
                destinationAddress: string;
                createdAt: number;
              };
              brokerHoldings?: Array<{ tokenId: string; amount: number }>;
            }>(res);
            if (!res.ok || !data.ok || !data.trade || !data.card) {
              throw new Error(data.error || 'SafeWallet Card SELL order rejected');
            }

            setSafeWalletCards((prev) => prev.map((c) => (c.id === data.card!.id ? data.card! : c)));
            recordBrokerCoinTrade({
              side: 'sell',
              tokenId: matchedBrokerCoin.tokenId,
              tokenSymbol: matchedBrokerCoin.symbol,
              chainId: matchedBrokerCoin.chainId,
              coinAmount: data.trade.coinAmount,
              grossUsd: data.trade.grossUsd,
              brokerFeeUsd: data.trade.brokerFeeUsd,
              brokerFeePct: data.trade.brokerFeePct,
              cardLast4: data.trade.cardLast4,
              destinationAddress: data.trade.destinationAddress || linkedDestAddr,
              receiptRef: data.trade.receiptRef,
              timestamp: data.trade.createdAt,
              updatedHoldings: data.brokerHoldings,
            });

            if (openPosition && data.trade.spotPriceUsd < openPosition.entryPriceUsd && openPosition.entryPriceUsd > 0) {
              const realizedLossPct =
                ((openPosition.entryPriceUsd - data.trade.spotPriceUsd) / openPosition.entryPriceUsd) * 100;
              setDailyLossPctUsed((prev) => Number((prev + realizedLossPct).toFixed(2)));
            }
            const remainingAfterSell = Math.max(0, heldCoin - data.trade.coinAmount);
            if (remainingAfterSell <= 0.0000001 || (openPosition && data.trade.coinAmount >= openPosition.amountBase * 0.95)) {
              setOpenPosition(null);
            } else if (openPosition) {
              setOpenPosition((prev) =>
                prev ? { ...prev, amountBase: Math.max(0, prev.amountBase - data.trade!.coinAmount) } : null
              );
            }

            addLog({
              type: 'executed',
              title: `Card Bot SELL ${matchedBrokerCoin.symbol} → +$${data.trade.netUsd.toFixed(2)}`,
              detail: `Sold ${formatTokenAmount(data.trade.coinAmount, false, 6)} ${matchedBrokerCoin.symbol} @ $${data.trade.spotPriceUsd.toLocaleString()} · Card bal $${data.card.balanceUsd.toLocaleString()} (${reasonLabel})`,
              receiptRef: data.trade.receiptRef,
            });
            pushToast(
              `Ahraxhy Bot sold ${formatTokenAmount(data.trade.coinAmount, false, 5)} ${matchedBrokerCoin.symbol} (+$${data.trade.netUsd.toFixed(2)} to Card)`,
              'success'
            );
            return true;
          } catch (err) {
            addLog({
              type: 'guard',
              title: 'Card Bot SELL Failed',
              detail: err instanceof Error ? err.message : 'Unable to execute SafeWallet Card sell',
            });
            return false;
          } finally {
            setExecutingAuto(false);
          }
        }
      }

      // LIVE ON-CHAIN EVM 0x DEX EXECUTION PATH
      const payTok = direction === 'buy' ? quoteToken : baseToken;
      const recTok = direction === 'buy' ? baseToken : quoteToken;
      const payOnChainBalance = Math.max(0, payTok.balance - (brokerBalances[payTok.id] || 0));

      if (payTok.chainId !== recTok.chainId || !EVM_CHAINS.includes(payTok.chainId) || !zeroXConfigured) {
        addLog({
          type: 'info',
          title: 'Pair Not Auto-Executable On-Chain',
          detail: 'Switch rail to SafeWallet Card Broker (supports all 18 coins) or choose a same-chain EVM pair (BNB/USDT, ETH/USDT).',
        });
        return false;
      }
      if (activeWallet.type === 'watchOnly') {
        addLog({
          type: 'guard',
          title: 'Watch-Only Wallet Halted Execution',
          detail: 'Switch to a Mnemonic or Private-Key wallet to authorize autonomous signing.',
        });
        setBotRunning(false);
        return false;
      }

      const enteredStakeFiat = parseFloat(stakeCurrencyStr) || 0;
      const rawStakeUsd = activeFxRate > 0 ? enteredStakeFiat / activeFxRate : 0;

      // Enforce active plan max stake cap (Monthly $1,500, Quarterly $10,000, Annual/Unlimited = No Cap)
      if (
        direction === 'buy' &&
        session.limits.maxStakeUsd !== null &&
        rawStakeUsd > session.limits.maxStakeUsd
      ) {
        addLog({
          type: 'guard',
          title: `Stake Cap (${formatFiat(session.limits.maxStakeUsd, currency, false, fxRates)}) Exceeded`,
          detail: `Your ${session.plan} plan caps single trade stake at $${session.limits.maxStakeUsd.toLocaleString()}. Upgrade plan for higher or unlimited capital allocation.`,
        });
        return false;
      }

      const payPrice = payTok.id === baseToken.id && spotPriceUsd > 0 ? spotPriceUsd : payTok.priceUsd;
      const desiredPayTokens =
        direction === 'sell' && overrideBaseQty && overrideBaseQty > 0
          ? Math.min(overrideBaseQty, payOnChainBalance)
          : payPrice > 0
          ? rawStakeUsd / payPrice
          : 0;

      if (desiredPayTokens <= 0) {
        addLog({
          type: 'info',
          title: `${direction.toUpperCase()} Signal — Enter Real Allocation`,
          detail: `Set your ${currency} trade allocation above to authorize live autonomous execution.`,
        });
        return false;
      }

      if (payOnChainBalance < desiredPayTokens) {
        addLog({
          type: 'guard',
          title: `Insufficient On-Chain ${payTok.symbol} Balance`,
          detail: `Needed ${formatTokenAmount(desiredPayTokens, false, 5)} on-chain ${payTok.symbol}, wallet has ${formatTokenAmount(payOnChainBalance, false, 5)} on-chain${canUseCardBrokerRail ? ' (switch rail to SafeWallet Card to trade with your card balance!)' : ''}.`,
        });
        return false;
      }

      setExecutingAuto(true);
      try {
        const amountBase = ethers
          .parseUnits(desiredPayTokens.toFixed(Math.min(payTok.decimals, 8)), payTok.decimals)
          .toString();
        const tokenIn = payTok.contractAddress || NATIVE_SENTINEL;
        const tokenOut = recTok.contractAddress || NATIVE_SENTINEL;
        const qs = new URLSearchParams({
          chainId: payTok.chainId,
          tokenIn,
          tokenOut,
          amountIn: amountBase,
          slippage: '0.8',
          taker: activeWallet.addresses[payTok.chainId],
          mode: 'tx',
        });
        const res = await fetch(`/api/swap/quote?${qs.toString()}`);
        const data = await readJsonSafe<{
          source?: string;
          amountOut?: string;
          allowanceTarget?: string | null;
          transaction?: {
            to?: string;
            data?: string;
            value?: string;
            gas?: string;
            gasPrice?: string;
          };
        }>(res);
        if (!res.ok || !data.transaction?.to || !data.transaction?.data) {
          throw new Error(data.error || '0x DEX did not return executable calldata');
        }
        const outNum = data.amountOut
          ? Number(ethers.formatUnits(data.amountOut, recTok.decimals))
          : 0;
        const execRes = await executeEvmDexTx({
          chainId: payTok.chainId,
          fromToken: payTok,
          toToken: recTok,
          amountIn: desiredPayTokens,
          amountInWei: amountBase,
          expectedOut: outNum,
          allowanceTarget: data.allowanceTarget,
          txData: {
            to: data.transaction.to,
            data: data.transaction.data,
            value: data.transaction.value,
            gas: data.transaction.gas,
            gasPrice: data.transaction.gasPrice,
          },
          providerLabel: `Ahraxhy Bot · ${reasonLabel}`,
          isBridge: false,
        });
        if (!execRes.ok) throw new Error(execRes.error || 'On-chain auto-trade failed');

        if (direction === 'buy') {
          const entry = spotPriceUsd || baseToken.priceUsd;
          const clampedSl = sizingInfo.effectiveStopLossPct;
          const slPrice =
            signalTargets?.stopLossUsd && signalTargets.stopLossUsd < entry
              ? signalTargets.stopLossUsd
              : entry * (1 - clampedSl / 100);
          const tp2 =
            signalTargets?.tp2PriceUsd && signalTargets.tp2PriceUsd > entry
              ? signalTargets.tp2PriceUsd
              : signalTargets?.takeProfitUsd && signalTargets.takeProfitUsd > entry
              ? signalTargets.takeProfitUsd
              : entry * (1 + takeProfitPct / 100);
          const tp1 =
            signalTargets?.tp1PriceUsd && signalTargets.tp1PriceUsd > entry
              ? signalTargets.tp1PriceUsd
              : entry + (tp2 - entry) * 0.5;
          setOpenPosition({
            pair: `${baseToken.symbol}/${quoteToken.symbol}`,
            baseTokenId: baseToken.id,
            quoteTokenId: quoteToken.id,
            entryPriceUsd: entry,
            expectedEntryPriceUsd: entry,
            peakPriceUsd: entry,
            stopLossUsd: slPrice,
            tp1PriceUsd: tp1,
            tp1Hit: false,
            takeProfitUsd: tp2,
            breakevenLocked: false,
            amountBase: outNum,
            openedAt: Date.now(),
            rail: 'onchain_dex',
            regime: signalTargets?.regime || analysis?.quant?.marketRegime,
          });
        } else {
          if (openPosition && openPosition.entryPriceUsd > 0) {
            const exitPx = spotPriceUsd || baseToken.priceUsd;
            const movePct = ((exitPx - openPosition.entryPriceUsd) / openPosition.entryPriceUsd) * 100;
            const soldQty = overrideBaseQty ?? openPosition.amountBase;
            const soldStakeUsd = soldQty * openPosition.entryPriceUsd;
            const pnlUsd = Number(((soldStakeUsd * movePct) / 100).toFixed(2));
            const riskDist = Math.max(1e-9, Math.abs(openPosition.entryPriceUsd - openPosition.stopLossUsd));
            const rMult = Number(((exitPx - openPosition.entryPriceUsd) / riskDist).toFixed(2));
            if (exitPx < openPosition.entryPriceUsd) {
              setDailyLossPctUsed((prev) => Number((prev + Math.abs(movePct)).toFixed(2)));
            }
            void logJournalTrade({
              pair: openPosition.pair,
              marketType: 'crypto',
              mode: 'live',
              side: 'buy',
              entryPrice: openPosition.entryPriceUsd,
              exitPrice: exitPx,
              expectedEntryPrice: openPosition.expectedEntryPriceUsd || openPosition.entryPriceUsd,
              slippageBps: 0,
              stakeUsd: Number(soldStakeUsd.toFixed(2)),
              pnlUsd,
              pnlPct: Number(movePct.toFixed(2)),
              rMultiple: rMult,
              exitReason: reasonLabel,
              regime: openPosition.regime,
              txHash: execRes.txHash,
            });
            const remainingQty = Math.max(0, openPosition.amountBase - soldQty);
            if (remainingQty > openPosition.amountBase * 0.05) {
              setOpenPosition({
                ...openPosition,
                amountBase: remainingQty,
                tp1Hit: true,
                breakevenLocked: true,
                stopLossUsd: Math.max(openPosition.stopLossUsd, openPosition.entryPriceUsd * 1.001),
              });
            } else {
              setOpenPosition(null);
            }
          } else {
            setOpenPosition(null);
          }
        }

        addLog({
          type: 'executed',
          title: `Ahraxhy Executed ${direction.toUpperCase()} ${baseToken.symbol}`,
          detail: `${formatTokenAmount(desiredPayTokens, false, 5)} ${payTok.symbol} → ${formatTokenAmount(outNum, false, 5)} ${recTok.symbol} (${reasonLabel})`,
          txHash: execRes.txHash,
          chainId: payTok.chainId,
        });
        pushToast(`Ahraxhy Bot executed ${direction.toUpperCase()} ${baseToken.symbol} live`, 'success');
        void refreshLive();
        return true;
      } catch (err) {
        addLog({
          type: 'guard',
          title: 'Auto-Execution Reverted / Rejected',
          detail: err instanceof Error ? err.message : 'Unable to execute live trade',
        });
        return false;
      } finally {
        setExecutingAuto(false);
      }
    },
    [
      session,
      killSwitchTripped,
      correlationGuardEnabled,
      paperPositions,
      activePairSymbol,
      orderType,
      activeLivePrice,
      activeDigits,
      atrSizingEnabled,
      sizingInfo,
      effectiveEquityUsd,
      tradingMode,
      paperBalanceUsd,
      closePaperPosition,
      analysis?.quant?.marketRegime,
      logJournalTrade,
      forexContext,
      resolvedCryptoRail,
      activeSafeWalletCard,
      matchedBrokerCoin,
      brokerBalances,
      evmWalletAddress,
      recordBrokerCoinTrade,
      canUseCardBrokerRail,
      botPurpose,
      quoteToken,
      baseToken,
      zeroXConfigured,
      activeWallet,
      stakeCurrencyStr,
      activeFxRate,
      spotPriceUsd,
      currency,
      fxRates,
      executeEvmDexTx,
      stopLossPct,
      takeProfitPct,
      openPosition,
      addLog,
      pushToast,
      refreshLive,
    ]
  );

  // Real-time Multi-Pair Smart Limit Pullback Fill Monitor & Paper Position TP1/TP2/Trailing/SL Manager
  useEffect(() => {
    if (!session?.verified) return;

    // 1. Check pending limit orders for pullback fill or expiry
    if (pendingLimits.length > 0 && activeLivePrice > 0) {
      const now = Date.now();
      pendingLimits.forEach((lim) => {
        if (now >= lim.expiresAt) {
          setPendingLimits((prev) => prev.filter((o) => o.id !== lim.id));
          addLog({
            type: 'info',
            title: `Limit Order Expired (${lim.pair})`,
            detail: `Pullback to ${lim.limitPrice} did not fill within 20 minutes.`,
          });
          return;
        }
        if (lim.pair !== activePairSymbol) return;
        const filled =
          lim.side === 'buy'
            ? activeLivePrice <= lim.limitPrice
            : activeLivePrice >= lim.limitPrice;
        if (filled) {
          setPendingLimits((prev) => prev.filter((o) => o.id !== lim.id));
          void executeBotOrder(lim.side, `Limit Pullback Filled (${lim.reasonLabel})`, undefined, {
            stopLossUsd: lim.stopLossPrice,
            tp1PriceUsd: lim.tp1Price,
            tp2PriceUsd: lim.tp2Price,
            takeProfitUsd: lim.tp2Price,
            regime: lim.regime,
            bypassLimitQueue: true,
          });
        }
      });
    }

    // 2. Real-time Multi-Pair Paper Position Manager (monitors ALL open pairs simultaneously!)
    if (paperPositions.length > 0) {
      paperPositions.forEach((pos) => {
        const { price: px, isLive } = getPaperMarkPrice(pos.pair, pos.entryPrice);
        if (!isLive || px <= 0) return;

        // Track peak favorable price & apply Chandelier ATR(14) or Post-TP1 Trailing Stop
        const isNewPeak = pos.side === 'buy' ? px > pos.peakPrice : px < pos.peakPrice;
        if (isNewPeak) {
          let nextSl = pos.stopLossPrice;
          let lockBe = pos.breakevenLocked;

          if (chandelierTrailingEnabled && pos.pair === activePairSymbol && candles.length >= 16) {
            const chan = computeChandelierAtrTrailingStop({
              candles,
              side: pos.side,
              currentSl: pos.stopLossPrice,
              entryPrice: pos.entryPrice,
              peakPrice: px,
              atrPeriod: 14,
              atrMult: 2.0,
              digits: pos.digits,
            });
            if (chan.improved) {
              nextSl = chan.nextSl;
              if (pos.side === 'buy' ? nextSl >= pos.entryPrice : nextSl <= pos.entryPrice) {
                lockBe = true;
              }
            }
          }

          const trailGap = (sizingInfo.effectiveStopLossPct || 1.2) / 100;
          const pctTrail = pos.side === 'buy' ? px * (1 - trailGap) : px * (1 + trailGap);
          const pctImproves =
            pos.tp1Hit &&
            (pos.side === 'buy' ? pctTrail > nextSl : pctTrail < nextSl);
          if (pctImproves) {
            nextSl = Number(pctTrail.toFixed(pos.digits));
            lockBe = true;
          }

          setPaperPositions((prev) =>
            prev.map((p) =>
              p.id === pos.id
                ? {
                    ...p,
                    peakPrice: Number(px.toFixed(p.digits)),
                    stopLossPrice: nextSl,
                    breakevenLocked: lockBe,
                  }
                : p
            )
          );
        }

        // Check Stop-Loss / Breakeven Stop
        const hitSl = pos.side === 'buy' ? px <= pos.stopLossPrice : px >= pos.stopLossPrice;
        if (hitSl) {
          closePaperPosition(
            pos,
            px,
            pos.breakevenLocked ? 'TRAILING_BREAKEVEN_LOCK' : 'STOP_LOSS',
            1
          );
          return;
        }

        // Check Partial TP1 (50% scale-out + move SL to Breakeven)
        if (partialTpEnabled && !pos.tp1Hit) {
          const hitTp1 = pos.side === 'buy' ? px >= pos.tp1Price : px <= pos.tp1Price;
          if (hitTp1) {
            closePaperPosition(pos, px, 'PARTIAL_TP1_50PCT_AND_BE', 0.5);
            return;
          }
        }

        // Check Full TP2 Target
        const hitTp2 = pos.side === 'buy' ? px >= pos.tp2Price : px <= pos.tp2Price;
        if (hitTp2) {
          closePaperPosition(pos, px, 'TAKE_PROFIT_TP2', 1);
        }
      });
    }

    // 3. PHASE 4: Live Auto-Fill Grid Engine Stepper
    if (liveGridSession?.active) {
      const gridMark = getPaperMarkPrice(liveGridSession.pair, liveGridSession.lastMarkPrice);
      if (gridMark.isLive && gridMark.price > 0) {
        const stepped = stepLiveGridSession(liveGridSession, gridMark.price);
        if (stepped.events.length > 0 || Math.abs(stepped.next.lastMarkPrice - liveGridSession.lastMarkPrice) > 1e-8) {
          setLiveGridSession(stepped.next);
        }
        if (stepped.realizedDeltaUsd !== 0 && liveGridSession.mode === 'paper') {
          setPaperBalanceUsd((prev) => Number((prev + stepped.realizedDeltaUsd).toFixed(2)));
        }
        stepped.events.forEach((ev) => {
          addLog({
            type: ev.includes('auto-halted') ? 'guard' : 'executed',
            title: `Live Grid (${liveGridSession.pair})`,
            detail: ev,
          });
        });
      }
    }

    // 4. PHASE 4: Live Safety-Order DCA Engine Stepper
    if (liveDcaSession?.active) {
      const dcaMark = getPaperMarkPrice(liveDcaSession.pair, liveDcaSession.lastMarkPrice);
      if (dcaMark.isLive && dcaMark.price > 0) {
        const stepped = stepLiveDcaSession(liveDcaSession, dcaMark.price);
        if (stepped.events.length > 0 || Math.abs(stepped.next.lastMarkPrice - liveDcaSession.lastMarkPrice) > 1e-8) {
          setLiveDcaSession(stepped.next);
        }
        if (stepped.closedDealPnlUsd !== null && liveDcaSession.mode === 'paper') {
          setPaperBalanceUsd((prev) => Number((prev + stepped.closedDealPnlUsd!).toFixed(2)));
        }
        stepped.events.forEach((ev) => {
          addLog({
            type: 'executed',
            title: `Live DCA (${liveDcaSession.pair})`,
            detail: ev,
          });
        });
      }
    }

    // 5. PHASE 5: Trailing Buy Dip-Rebound Watcher
    if (trailingBuys.length > 0 && activeLivePrice > 0) {
      const nowMs = Date.now();
      trailingBuys.forEach((tb) => {
        if (nowMs > tb.expiresAt) {
          setTrailingBuys((prev) => prev.filter((x) => x.id !== tb.id));
          addLog({
            type: 'info',
            title: `Trailing Buy Expired (${tb.pair})`,
            detail: `No ${tb.reboundPct}% bounce detected before expiry.`,
          });
          return;
        }
        if (tb.pair !== activePairSymbol) return;
        if (activeLivePrice < tb.lowestPrice) {
          const nextTrig = Number((activeLivePrice * (1 + tb.reboundPct / 100)).toFixed(activePriceDigits));
          setTrailingBuys((prev) =>
            prev.map((x) =>
              x.id === tb.id
                ? { ...x, lowestPrice: activeLivePrice, triggerPrice: nextTrig }
                : x
            )
          );
        } else if (activeLivePrice >= tb.triggerPrice) {
          setTrailingBuys((prev) => prev.filter((x) => x.id !== tb.id));
          void executeBotOrder(
            'buy',
            `Trailing Buy Dip Rebound (+${tb.reboundPct}% from ${tb.lowestPrice.toFixed(activePriceDigits)})`,
            undefined,
            { bypassLimitQueue: true }
          );
        }
      });
    }
  }, [
    session?.verified,
    activeLivePrice,
    activePairSymbol,
    activePriceDigits,
    paperLiveMarks,
    getPaperMarkPrice,
    pendingLimits,
    paperPositions,
    liveGridSession,
    liveDcaSession,
    trailingBuys,
    partialTpEnabled,
    chandelierTrailingEnabled,
    candles,
    sizingInfo.effectiveStopLossPct,
    closePaperPosition,
    executeBotOrder,
    addLog,
  ]);

  // PHASE 4+7: TradingView Webhook Live Auto-Dispatch Queue Poller (Multi-Pair Accurate)
  const webhookDispatchedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!session?.verified || !session?.sessionToken || killSwitchTripped) return;
    let cancelled = false;
    const pollPendingWebhooks = async () => {
      try {
        const res = await fetch('/api/terminal/webhook/pending', {
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'X-Ahraxhy-Session': session.sessionToken },
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          pending?: Array<{ id: string; symbol: string; action: 'BUY' | 'SELL' | 'CLOSE'; price?: number }>;
          alerts?: Array<{ id: string; symbol: string; action: 'BUY' | 'SELL' | 'CLOSE'; price?: number }>;
        };
        const alerts = Array.isArray(data.pending)
          ? data.pending
          : Array.isArray(data.alerts)
          ? data.alerts
          : [];
        for (const alert of alerts) {
          if (webhookDispatchedRef.current.has(alert.id)) continue;
          webhookDispatchedRef.current.add(alert.id);
          const normAlert = alert.symbol.replace(/[^A-Z0-9]/gi, '').toUpperCase();
          const normActive = activePairSymbol.replace(/[^A-Z0-9]/gi, '').toUpperCase();
          let execNote = `Dispatched ${alert.action} on ${alert.symbol}`;

          if (alert.action === 'CLOSE') {
            const match = paperPositions.find(
              (p) => p.pair.replace(/[^A-Z0-9]/gi, '').toUpperCase() === normAlert
            );
            if (match) {
              const mark = getPaperMarkPrice(match.pair, match.entryPrice).price;
              closePaperPosition(match, mark, 'TRADINGVIEW_WEBHOOK_CLOSE', 1);
            }
            addLog({
              type: 'executed',
              title: `TradingView Webhook CLOSE (${alert.symbol})`,
              detail: 'Auto-dispatched close signal from verified Pine Script webhook.',
            });
          } else if (normAlert === normActive || tradingMode === 'live') {
            const dir = alert.action === 'BUY' ? 'buy' : 'sell';
            void executeBotOrder(dir, `TradingView Webhook ${alert.action} (${alert.symbol})`, undefined, {
              bypassLimitQueue: true,
            });
          } else {
            // Cross-pair Paper Execution on the EXACT TradingView alert symbol using live mark price
            const dir: 'buy' | 'sell' = alert.action === 'BUY' ? 'buy' : 'sell';
            let markPx = Number(alert.price || 0);
            try {
              const mkRes = await fetch(
                `/api/terminal/live-marks?pairs=${encodeURIComponent(alert.symbol)}`,
                {
                  credentials: 'same-origin',
                  headers: { Accept: 'application/json', 'X-Ahraxhy-Session': session.sessionToken },
                }
              );
              if (mkRes.ok) {
                const mkData = (await mkRes.json()) as { marks?: Record<string, number> };
                const liveFound = mkData.marks?.[alert.symbol] || Object.values(mkData.marks || {})[0];
                if (typeof liveFound === 'number' && liveFound > 0) markPx = liveFound;
              }
            } catch {
              // fall back to alert.price
            }
            if (markPx > 0) {
              const isFx = /^(EUR|GBP|USD|JPY|CHF|AUD|CAD|NZD|XAU|XAG)[/_-]?(USD|EUR|GBP|JPY|CHF|AUD|CAD|NZD)$/i.test(
                alert.symbol
              );
              const digits = isFx ? (alert.symbol.includes('JPY') ? 3 : 5) : markPx >= 100 ? 2 : markPx >= 1 ? 4 : 6;
              const slFrac = Math.max(0.004, (sizingInfo.effectiveStopLossPct || 1.2) / 100);
              const tpFrac = Math.max(takeProfitPct / 100, slFrac * 2.2);
              const slPrice = dir === 'buy' ? markPx * (1 - slFrac) : markPx * (1 + slFrac);
              const tp2Price = dir === 'buy' ? markPx * (1 + tpFrac) : markPx * (1 - tpFrac);
              const tp1Price = dir === 'buy' ? markPx + (tp2Price - markPx) * 0.5 : markPx - (markPx - tp2Price) * 0.5;
              const stakeUsd = Math.max(5, Math.min(paperBalanceUsd, sizingInfo.recommendedStakeUsd || 50));
              const newPos: PaperPosition = {
                id: `tv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                pair: alert.symbol,
                marketType: isFx ? 'forex' : 'crypto',
                side: dir,
                entryPrice: Number(markPx.toFixed(digits)),
                expectedEntryPrice: Number(markPx.toFixed(digits)),
                stakeUsd: Number(stakeUsd.toFixed(2)),
                remainingFraction: 1,
                leverage: isFx ? 10 : 1,
                stopLossPrice: Number(slPrice.toFixed(digits)),
                tp1Price: Number(tp1Price.toFixed(digits)),
                tp2Price: Number(tp2Price.toFixed(digits)),
                tp1Hit: false,
                breakevenLocked: false,
                peakPrice: Number(markPx.toFixed(digits)),
                openedAt: Date.now(),
                regime: dir === 'buy' ? 'TRENDING_BULL' : 'TRENDING_BEAR',
                digits,
              };
              setPaperPositions((prev) => [newPos, ...prev]);
              execNote = `Cross-pair Paper ${dir.toUpperCase()} ${alert.symbol} @ ${newPos.entryPrice}`;
              addLog({
                type: 'executed',
                title: `TradingView ${dir.toUpperCase()} ${alert.symbol} ($${stakeUsd.toFixed(2)})`,
                detail: `Cross-pair Pine Script webhook executed @ ${newPos.entryPrice} · TP1 ${newPos.tp1Price} · SL ${newPos.stopLossPrice}`,
              });
              triggerBotAlert(
                'entry',
                `TradingView Webhook · ${dir.toUpperCase()} ${alert.symbol}`,
                `Filled @ ${newPos.entryPrice} · SL ${newPos.stopLossPrice}`
              );
              pushToast(`TradingView ${dir.toUpperCase()} ${alert.symbol} opened`, 'success');
            }
          }

          await fetch('/api/terminal/webhook/ack', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              'X-Ahraxhy-Session': session.sessionToken,
            },
            body: JSON.stringify({ alertId: alert.id, id: alert.id, note: execNote }),
          }).catch(() => {});
        }
      } catch {
        // silent background poll
      }
    };
    const timer = window.setInterval(() => void pollPendingWebhooks(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    session?.verified,
    session?.sessionToken,
    killSwitchTripped,
    activePairSymbol,
    tradingMode,
    paperPositions,
    paperBalanceUsd,
    sizingInfo.effectiveStopLossPct,
    sizingInfo.recommendedStakeUsd,
    takeProfitPct,
    getPaperMarkPrice,
    closePaperPosition,
    executeBotOrder,
    addLog,
    triggerBotAlert,
    pushToast,
  ]);

  // PHASE 7 BUG FIX: Prop-Firm Guard Automatic UTC Midnight Daily Rollover
  useEffect(() => {
    if (!propFirmConfig.enabled) return;
    const checkUtcRollover = () => {
      const todayUtc = new Date().toISOString().slice(0, 10);
      if (propFirmConfig.dayStampUtc !== todayUtc) {
        const nextBase = Math.max(50, Number(effectiveEquityUsd.toFixed(2)));
        setPropFirmConfig((prev) => ({
          ...prev,
          dailyStartEquityUsd: nextBase,
          dayStampUtc: todayUtc,
        }));
        setDailyLossPctUsed(0);
        addLog({
          type: 'info',
          title: `Prop-Firm UTC Midnight Rollover (${todayUtc})`,
          detail: `Daily Drawdown baseline reset automatically to $${nextBase.toFixed(2)} for new trading day.`,
        });
      }
    };
    checkUtcRollover();
    const timer = window.setInterval(checkUtcRollover, 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [propFirmConfig.enabled, propFirmConfig.dayStampUtc, effectiveEquityUsd, addLog]);

  // PHASE 6: Prop-Firm Protection Guard Auto-Close (Weekend Gap & Floating Drawdown Breach)
  const propGuardFiredRef = useRef<number>(0);
  useEffect(() => {
    if (!propFirmConfig.enabled || !propFirmEval.breached) return;
    if (Date.now() - propGuardFiredRef.current < 15_000) return;

    const toClose = propFirmEval.weekendCloseTriggered
      ? paperPositions.filter((p) => p.marketType === 'forex')
      : paperPositions;

    if (toClose.length > 0) {
      propGuardFiredRef.current = Date.now();
      toClose.forEach((pos) => {
        const mark = getPaperMarkPrice(pos.pair, pos.entryPrice).price;
        closePaperPosition(
          pos,
          mark,
          propFirmEval.weekendCloseTriggered ? 'PROP_WEEKEND_AUTO_CLOSE' : 'PROP_DD_GUARD_LOCK',
          1
        );
      });
      if (botRunning) setBotRunning(false);
      addLog({
        type: 'guard',
        title: propFirmEval.weekendCloseTriggered
          ? 'Prop-Firm Weekend Forex Auto-Close'
          : 'Prop-Firm Drawdown Cap Triggered',
        detail: propFirmEval.breachReason || 'Open positions closed to preserve funded challenge equity.',
      });
      triggerBotAlert(
        'guard',
        'Ahraxhy Prop-Firm Guard Triggered',
        propFirmEval.breachReason || 'Open positions closed to protect funded equity.'
      );
      pushToast(propFirmEval.breachReason || 'Prop-Firm Guard closed open positions', 'error');
    }
  }, [
    propFirmConfig.enabled,
    propFirmEval.breached,
    propFirmEval.weekendCloseTriggered,
    propFirmEval.breachReason,
    paperPositions,
    getPaperMarkPrice,
    closePaperPosition,
    botRunning,
    addLog,
    pushToast,
  ]);

  // PHASE 6: Multi-Pair Auto-Sniper (scans 14 Forex/Crypto markets & snipes #1 STRONG_BUY / STRONG_SELL)
  const runAutoSniperCycle = useCallback(
    async (manual = false) => {
      if (!session?.sessionToken || sniperRunning) return;
      if (killSwitchTripped || propFirmEval.breached) {
        if (manual) {
          pushToast(
            propFirmEval.breachReason || 'Auto-Sniper blocked while Kill Switch / Prop Guard is active',
            'error'
          );
        }
        return;
      }
      if (paperPositions.length >= autoSniperConfig.maxSimultaneousSnipes) {
        if (manual) {
          pushToast(
            `Max ${autoSniperConfig.maxSimultaneousSnipes} open positions reached — close one before sniping.`,
            'info'
          );
        }
        return;
      }

      setSniperRunning(true);
      try {
        const res = await fetch('/api/terminal/screener', {
          credentials: 'same-origin',
          headers: { Accept: 'application/json', 'X-Ahraxhy-Session': session.sessionToken },
        });
        const data = (await res.json()) as { ok?: boolean; items?: ScreenerPairItem[] };
        const items = Array.isArray(data.items) ? data.items : [];
        const openSet = new Set(paperPositions.map((p) => p.pair.toUpperCase()));

        const qualifying = items
          .filter((it) => {
            if (autoSniperConfig.marketScope !== 'all' && it.marketType !== autoSniperConfig.marketScope) {
              return false;
            }
            if (it.signal !== 'STRONG_BUY' && it.signal !== 'STRONG_SELL') return false;
            if (it.safetyScore < autoSniperConfig.minSafetyScore) return false;
            if (it.adx14 < autoSniperConfig.minAdx) return false;
            if (openSet.has(it.pair.toUpperCase())) return false;
            if (it.price <= 0) return false;
            return true;
          })
          .sort((a, b) => b.safetyScore + b.adx14 * 0.5 - (a.safetyScore + a.adx14 * 0.5));

        const top = qualifying[0];
        if (!top) {
          if (manual) {
            pushToast(
              `No new pair met STRONG BUY/SELL (Safety ≥ ${autoSniperConfig.minSafetyScore}, ADX ≥ ${autoSniperConfig.minAdx})`,
              'info'
            );
          }
          return;
        }

        const side: 'buy' | 'sell' = top.signal === 'STRONG_BUY' ? 'buy' : 'sell';
        const isFx = top.marketType === 'forex';
        const stakeUsd = Math.max(
          10,
          Math.min(paperBalanceUsd * 0.18, Number((paperBalanceUsd * (riskPerTradePct / 100) * 6).toFixed(2)))
        );
        if (stakeUsd > paperBalanceUsd) {
          if (manual) pushToast('Insufficient Paper Equity for Auto-Sniper stake', 'error');
          return;
        }

        const slFrac = (isFx ? Math.min(0.45, stopLossPct / 3) : Math.max(0.8, stopLossPct)) / 100;
        const tp1Frac = slFrac * 1.5;
        const tp2Frac = slFrac * 2.8;
        const slPrice = side === 'buy' ? top.price * (1 - slFrac) : top.price * (1 + slFrac);
        const tp1Price = side === 'buy' ? top.price * (1 + tp1Frac) : top.price * (1 - tp1Frac);
        const tp2Price = side === 'buy' ? top.price * (1 + tp2Frac) : top.price * (1 - tp2Frac);

        const snipedPos: PaperPosition = {
          id: `snp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          pair: top.pair,
          marketType: top.marketType,
          side,
          entryPrice: top.price,
          expectedEntryPrice: top.price,
          stakeUsd,
          leverage: isFx ? 10 : 1,
          stopLossPrice: Number(slPrice.toFixed(top.digits)),
          tp1Price: Number(tp1Price.toFixed(top.digits)),
          tp2Price: Number(tp2Price.toFixed(top.digits)),
          tp1Hit: false,
          breakevenLocked: false,
          remainingFraction: 1,
          peakPrice: top.price,
          openedAt: Date.now(),
          regime: side === 'buy' ? 'TRENDING_BULL' : 'TRENDING_BEAR',
          digits: top.digits,
        };

        setPaperPositions((prev) => [snipedPos, ...prev].slice(0, 12));
        setAutoSniperConfig((prev) => ({
          ...prev,
          lastSnipedAt: Date.now(),
          lastSnipedPair: `${side.toUpperCase()} ${top.pair}`,
        }));
        addLog({
          type: 'executed',
          title: `Auto-Sniper ${side.toUpperCase()} ${top.pair}`,
          detail: `Sniped #1 Screener setup (Safety ${top.safetyScore}/100 · ADX ${top.adx14.toFixed(0)}) @ ${top.price.toFixed(top.digits)} · $${stakeUsd.toFixed(0)}`,
        });
        triggerBotAlert(
          'entry',
          `Auto-Sniper · ${side.toUpperCase()} ${top.pair}`,
          `Entry @ ${top.price.toFixed(top.digits)} (Safety ${top.safetyScore}/100)`
        );
        pushToast(
          `Auto-Sniper opened ${side.toUpperCase()} ${top.pair} @ ${top.price.toFixed(top.digits)} (Safety ${top.safetyScore})`,
          'success'
        );
      } catch {
        if (manual) pushToast('Auto-Sniper screener temporarily unavailable', 'error');
      } finally {
        setSniperRunning(false);
      }
    },
    [
      session?.sessionToken,
      sniperRunning,
      killSwitchTripped,
      propFirmEval.breached,
      propFirmEval.breachReason,
      paperPositions,
      autoSniperConfig.maxSimultaneousSnipes,
      autoSniperConfig.marketScope,
      autoSniperConfig.minSafetyScore,
      autoSniperConfig.minAdx,
      paperBalanceUsd,
      riskPerTradePct,
      stopLossPct,
      addLog,
      triggerBotAlert,
      pushToast,
    ]
  );

  useEffect(() => {
    if (!autoSniperConfig.enabled || !session?.sessionToken || killSwitchTripped || propFirmEval.breached) {
      return;
    }
    const timer = window.setInterval(() => {
      void runAutoSniperCycle(false);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [
    autoSniperConfig.enabled,
    session?.sessionToken,
    killSwitchTripped,
    propFirmEval.breached,
    runAutoSniperCycle,
  ]);

  // Real-time 1-Second Expert Forex Trailing Profit & Zero-Loss Breakeven Manager
  const forexGuardStampRef = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!botRunning || !session || !forexContext || !forexContext.onUpdateForexPositionStops) return;
    const openFx = forexContext.openPairPositions || [];
    if (openFx.length === 0 || forexContext.bid <= 0 || forexContext.ask <= 0) return;

    openFx.forEach((pos) => {
      const liveExit = pos.side === 'buy' ? forexContext.bid : forexContext.ask;
      const profitPips =
        pos.pipSize > 0
          ? (pos.side === 'buy' ? liveExit - pos.entryPrice : pos.entryPrice - liveExit) / pos.pipSize
          : 0;

      // 1. Annual / Unlimited Auto-Breakeven Zero-Loss Shield (+12 pips profit -> lock on-chain SL at +2 pips)
      if (session.limits.breakevenGuard && profitPips >= 12) {
        const bePrice = Number(
          (pos.side === 'buy'
            ? pos.entryPrice + 2 * pos.pipSize
            : pos.entryPrice - 2 * pos.pipSize
          ).toFixed(pos.digits)
        );
        const needsBe =
          pos.stopLossPrice === null ||
          (pos.side === 'buy' ? pos.stopLossPrice < bePrice : pos.stopLossPrice > bePrice);
        const stampKey = `be-${pos.id}`;
        if (needsBe && !forexGuardStampRef.current[stampKey]) {
          forexGuardStampRef.current[stampKey] = Date.now();
          void forexContext.onUpdateForexPositionStops?.(pos.id, bePrice).then((r) => {
            if (r?.ok) {
              addLog({
                type: 'guard',
                title: `On-Chain Breakeven SL Locked (${forexContext.pair.symbol})`,
                detail: `${pos.side.toUpperCase()} reached +${profitPips.toFixed(1)} pips — on-chain Stop-Loss moved past entry to ${formatForexRate(bePrice, pos.digits)}.`,
                txHash: r.txHash,
                chainId: forexContext.chainId,
              });
            }
          });
        }
      }

      // 2. Quarterly+ Dynamic Trailing Profit Lock (+25 pips profit -> trail on-chain SL every 45s max to save gas)
      if (session.limits.trailingProfitLock && profitPips >= 25) {
        const trailPrice = Number(
          (pos.side === 'buy'
            ? liveExit - 12 * pos.pipSize
            : liveExit + 12 * pos.pipSize
          ).toFixed(pos.digits)
        );
        const improvesSl =
          pos.stopLossPrice === null ||
          (pos.side === 'buy'
            ? trailPrice > pos.stopLossPrice + 5 * pos.pipSize
            : trailPrice < pos.stopLossPrice - 5 * pos.pipSize);
        const trailKey = `trail-${pos.id}`;
        const lastSent = forexGuardStampRef.current[trailKey] || 0;
        if (improvesSl && Date.now() - lastSent > 45_000) {
          forexGuardStampRef.current[trailKey] = Date.now();
          void forexContext.onUpdateForexPositionStops?.(pos.id, trailPrice);
        }
      }
    });
  }, [botRunning, session, forexContext, addLog]);

  // Real-time Profit-Lock, Breakeven Zero-Loss Shift & Plan Safety Cap Monitor
  useEffect(() => {
    if (!botRunning || !session || !openPosition || spotPriceUsd <= 0 || executingAuto) return;
    if (openPosition.baseTokenId !== baseToken.id) return;

    const profitPct = ((spotPriceUsd - openPosition.entryPriceUsd) / openPosition.entryPriceUsd) * 100;

    // 1. Annual / Unlimited Auto-Breakeven Shield: once +1.5% in profit, lock SL above entry (+0.3%)
    if (session.limits.breakevenGuard && !openPosition.breakevenLocked && profitPct >= 1.5) {
      const beStop = openPosition.entryPriceUsd * 1.003;
      setOpenPosition((prev) =>
        prev
          ? {
              ...prev,
              peakPriceUsd: Math.max(prev.peakPriceUsd, spotPriceUsd),
              stopLossUsd: Math.max(prev.stopLossUsd, beStop),
              breakevenLocked: true,
            }
          : null
      );
      addLog({
        type: 'guard',
        title: 'Auto-Breakeven SL Locked (+0.3% Fee Buffer)',
        detail: `Position hit +${profitPct.toFixed(2)}% profit — stop-loss moved above entry + fee buffer.`,
      });
      return;
    }

    // 2. Quarterly+ Auto-Trailing Profit Lock: move stop upward as price climbs
    if (session.limits.trailingProfitLock && spotPriceUsd > openPosition.peakPriceUsd * 1.005) {
      const trailGap = Math.min(stopLossPct, session.limits.maxStopLossPct ?? 1.5) / 100;
      const trailedStop = spotPriceUsd * (1 - trailGap);
      if (trailedStop > openPosition.stopLossUsd) {
        setOpenPosition((prev) =>
          prev
            ? {
                ...prev,
                peakPriceUsd: spotPriceUsd,
                stopLossUsd: trailedStop,
              }
            : null
        );
      }
    }

    // 2.5 Partial Take-Profit TP1 (50% scale-out + auto-lock SL to Breakeven)
    if (
      partialTpEnabled &&
      !openPosition.tp1Hit &&
      openPosition.tp1PriceUsd &&
      spotPriceUsd >= openPosition.tp1PriceUsd &&
      spotPriceUsd < openPosition.takeProfitUsd
    ) {
      addLog({
        type: 'guard',
        title: 'Partial TP1 Hit — Scaling Out 50% & Locking Breakeven',
        detail: `Spot reached ${formatTokenPrice(spotPriceUsd, currency, fxRates)} — securing 50% profit and shifting SL above entry.`,
      });
      void executeBotOrder('sell', 'Partial TP1 (50% + Breakeven)', openPosition.amountBase * 0.5);
      return;
    }

    if (spotPriceUsd >= openPosition.takeProfitUsd) {
      addLog({
        type: 'guard',
        title: `Take-Profit TP2 Target Hit (+${takeProfitPct}%)`,
        detail: `Spot reached ${formatTokenPrice(spotPriceUsd, currency, fxRates)} — auto-closing position to lock profit.`,
      });
      void executeBotOrder('sell', 'Take-Profit TP2 Lock', openPosition.amountBase);
    } else if (spotPriceUsd <= openPosition.stopLossUsd) {
      const isProfitExit = openPosition.stopLossUsd > openPosition.entryPriceUsd;
      addLog({
        type: 'guard',
        title: isProfitExit ? 'Trailing Profit Lock Triggered' : `Safety Stop-Loss Triggered (-${stopLossPct}%)`,
        detail: `Spot touched ${formatTokenPrice(spotPriceUsd, currency, fxRates)} — auto-exiting to protect capital.`,
      });
      void executeBotOrder('sell', isProfitExit ? 'Trailing Profit Lock' : 'Safety Stop-Loss', openPosition.amountBase);
    }
  }, [
    botRunning,
    session,
    openPosition,
    spotPriceUsd,
    executingAuto,
    partialTpEnabled,
    baseToken.id,
    takeProfitPct,
    stopLossPct,
    currency,
    fxRates,
    addLog,
    executeBotOrder,
  ]);

  // Auto-halt bot if Plan Daily Loss Safety Cap is reached
  useEffect(() => {
    if (!botRunning || !session) return;
    const maxDaily = session.limits.maxDailyLossPct ?? 2.0;
    if (dailyLossPctUsed >= maxDaily) {
      setBotRunning(false);
      addLog({
        type: 'guard',
        title: `Daily Safety Cap Reached (${dailyLossPctUsed}% / ${maxDaily}%)`,
        detail: 'Ahraxhy Bot paused automatically to protect your capital from further loss today.',
      });
      pushToast(`Bot paused by ${maxDaily}% Daily Safety Cap to protect your capital`, 'info');
    }
  }, [botRunning, session, dailyLossPctUsed, addLog, pushToast]);

  const runDeepResearchScan = useCallback(
    async (allowAutoExecute: boolean) => {
      if (isRunningCycleRef.current || !session?.sessionToken) return;
      if (killSwitchTripped) {
        addLog({
          type: 'guard',
          title: 'Scan Paused — Emergency Kill Switch Active',
          detail: 'Reset the Global Kill Switch to resume autonomous scanning.',
        });
        return;
      }
      isRunningCycleRef.current = true;
      setAnalyzing(true);
      setAnalysisError(null);
      try {
        const res = await fetch('/api/terminal/analyze', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Ahraxhy-Session': session.sessionToken,
          },
          body: JSON.stringify({
            sessionToken: session.sessionToken,
            marketType: forexContext ? 'forex' : 'crypto',
            forexPairCode: forexContext?.pair.code,
            tradingStyle: forexContext?.tradingStyle,
            leverage: forexContext?.leverage,
            baseSymbol: forexContext ? forexContext.pair.base : baseToken.symbol,
            quoteSymbol: forexContext ? forexContext.pair.quote : quoteToken.symbol,
            binanceSymbol: forexContext ? forexContext.pair.code : binanceSymbol,
            chainId: forexContext ? 'forex' : baseToken.chainId,
            interval,
            mode: botPurpose,
            riskProfile,
            executionSpeedMode: engineSpeedMode,
            newsBlackoutEnabled,
            currency,
            fxRate: activeFxRate,
            candles: latestCandlesRef.current.slice(-80),
            orderBook: forexContext ? null : latestOrderBookRef.current,
            accountBalanceSummary: {
              baseSymbol: forexContext ? forexContext.pair.base : baseToken.symbol,
              baseBalance: forexContext
                ? 0
                : resolvedCryptoRail === 'card_broker'
                ? brokerBaseBalance
                : onChainBaseBalance,
              quoteSymbol: forexContext
                ? currency
                : resolvedCryptoRail === 'card_broker'
                ? 'USD (SafeWallet Card)'
                : quoteToken.symbol,
              quoteBalance: forexContext
                ? forexContext.freeMarginUsd * activeFxRate
                : resolvedCryptoRail === 'card_broker'
                ? activeSafeWalletCard?.balanceUsd || 0
                : onChainQuoteBalance,
              totalUsd: totalBalanceUsd + (activeSafeWalletCard?.balanceUsd || 0),
            },
          }),
        });
        const data = await readJsonSafe<AhraxhyAnalysisResult & { code?: string; ok?: boolean }>(res);
        if (res.status === 401 || data.code === 'SESSION_EXPIRED') {
          writeSavedSessionToken(null);
          setBotRunning(false);
          setSession(null);
          throw new Error(data.error || 'License expired. Re-enter or renew your License Key.');
        }
        if (!res.ok || data.ok === false || !data.signal) {
          if (data.code === 'AI_HIGH_DEMAND' || data.code === 'TIMEOUT') {
            const notice =
              data.error ||
              'AI research servers are briefly busy — holding capital safely and retrying on the next cycle.';
            setAnalysisError(notice);
            addLog({ type: 'info', title: 'AI Busy — Auto-Retrying', detail: notice });
            return;
          }
          throw new Error(data.error || 'Ahraxhy AI research failed');
        }
        setAnalysis(data);
        if (data.newsBlackout) {
          setEconCalendar(data.newsBlackout);
        }
        if (data.usage) {
          setUsedScansToday(data.usage.usedToday);
        }
        onSignalUpdate?.({
          ...data.signal,
          gridLevels: activeGridLevels.length > 0 ? activeGridLevels : undefined,
          ...smcOverlayPayload,
          activeTradeLines: activeChartTradeLines.length > 0 ? activeChartTradeLines : undefined,
          marketRegime: data.quant.marketRegime,
        });

        const shield = data.safetyShield;
        const speedTag =
          typeof data.latencyMs === 'number'
            ? ` · ${data.latencyMs}ms ${data.engineUsed === 'fast_quant' ? 'Fast Quant' : data.engineUsed === 'quant_fallback' ? 'Auto-Fallback' : 'Hybrid AI'}`
            : '';
        if (shield?.blockedBySafetyShield) {
          addLog({
            type: 'guard',
            title: `HOLD — Blocked (Safety ${shield.safetyScore}/100)${speedTag}`,
            detail: shield.safetyBlockReason || 'Market safety or news blackout below threshold — capital protected.',
          });
        } else {
          addLog({
            type: 'scan',
            title: `${data.signal.action} (${data.signal.confidence}% IQ · Safety ${shield?.safetyScore ?? '--'}/100)${speedTag}`,
            detail: `${data.quant.marketRegime?.replace(/_/g, ' ') || data.signal.direction} · ADX ${data.quant.adx14 ?? '--'} · RSI ${data.quant.rsi14} · R:R 1:${data.signal.riskRewardRatio.toFixed(1)}`,
          });
        }

        const maxDailyLoss = session.limits.maxDailyLossPct ?? 2.0;
        const safeToBuyNow =
          Boolean(shield ? shield.buySafe && !shield.blockedBySafetyShield : true) &&
          dailyLossPctUsed < maxDailyLoss;
        const safeToSellNow =
          Boolean(
            shield
              ? (shield.sellSafe ?? shield.lossRiskLevel === 'SAFE_PROFIT_ZONE') && !shield.blockedBySafetyShield
              : true
          ) && dailyLossPctUsed < maxDailyLoss;

        if (allowAutoExecute) {
          // PHASE 4: Evaluate Active Custom Strategy Rule Override if enabled
          let effectiveAction = data.signal.action;
          let effectiveReason = `${data.signal.action} ${data.signal.confidence}%`;
          if (activeStrategy) {
            const ruleEval = evaluateCustomStrategyOnQuant(activeStrategy, {
              rsi14: data.quant.rsi14,
              adx14: data.quant.adx14 ?? 20,
              choppiness14: data.quant.choppiness14 ?? 48,
              macdHist: data.quant.macdHist,
              bbPercentB: data.quant.bbPercentB,
              atrPct: data.quant.atrPct,
              ema9: data.quant.ema9,
              ema21: data.quant.ema21,
              ema50: data.quant.ema50,
              lastPriceUsd: data.quant.lastPriceUsd,
              vwap: data.quant.vwap,
            });
            if (ruleEval.signal === 'BUY') {
              effectiveAction = 'BUY';
              effectiveReason = `Rule [${activeStrategy.name}] BUY (${ruleEval.matchedRules.length} hits)`;
            } else if (ruleEval.signal === 'SELL') {
              effectiveAction = 'SELL';
              effectiveReason = `Rule [${activeStrategy.name}] SELL (${ruleEval.matchedRules.length} hits)`;
            } else {
              effectiveAction = 'HOLD';
              addLog({
                type: 'info',
                title: `Custom Rule [${activeStrategy.name}] — HOLD`,
                detail: 'Waiting for all configured visual/copilot indicator rules to align.',
              });
            }
          }

          // PHASE 4: ML Meta-Labeling Low-Edge Gate
          const scanMeta = computeMetaLabelingScore({
            adx14: data.quant.adx14 ?? 20,
            choppiness14: data.quant.choppiness14 ?? 48,
            rsi14: data.quant.rsi14,
            atrPct: data.quant.atrPct,
            signalConfidence: data.signal.confidence,
            marketRegime: data.quant.marketRegime,
            historicalWinRatePct: journalSummaryStats.winRatePct,
            totalJournalTrades: journalSummaryStats.totalTrades,
          });
          if (mlFilterEnabled && effectiveAction !== 'HOLD' && scanMeta.verdict === 'SKIP_LOW_EDGE') {
            addLog({
              type: 'guard',
              title: `ML Meta-Filter Blocked ${effectiveAction} (${scanMeta.metaProbabilityPct}% Edge)`,
              detail: 'Secondary ML edge filter detected low probability setup — holding capital safely.',
            });
            effectiveAction = 'HOLD';
          }

          const isDirectionalSignal =
            effectiveAction === 'STRONG_BUY' ||
            effectiveAction === 'BUY' ||
            effectiveAction === 'STRONG_SELL' ||
            effectiveAction === 'SELL';
          const passesConfidence = activeStrategy ? true : data.signal.confidence >= minConfidence;
          if (isDirectionalSignal && !passesConfidence) {
            addLog({
              type: 'info',
              title: `${effectiveAction} Skipped — Below ${minConfidence}% IQ Gate`,
              detail: `Confidence was ${data.signal.confidence}%. Lower Min IQ Conf. or wait for a stronger setup.`,
            });
          } else if (isDirectionalSignal && passesConfidence) {
            const targets = {
              stopLossUsd: data.signal.stopLossUsd,
              takeProfitUsd: data.signal.takeProfitUsd,
              tp1PriceUsd: data.signal.tp1PriceUsd,
              tp2PriceUsd: data.signal.tp2PriceUsd,
              limitEntryPriceUsd: data.signal.limitEntryPriceUsd,
              regime: data.quant.marketRegime,
            };
            if (effectiveAction === 'STRONG_BUY' || effectiveAction === 'BUY') {
              if (!safeToBuyNow) {
                addLog({
                  type: 'guard',
                  title: 'BUY Blocked — Waiting for Safe Profit',
                  detail: 'Capital Safety Shield / Regime Filter detected high risk — bot will hold until safe profit conditions confirm.',
                });
              } else {
                await executeBotOrder('buy', effectiveReason, undefined, targets);
              }
            } else if (effectiveAction === 'STRONG_SELL' || effectiveAction === 'SELL') {
              if (forexContext || tradingMode === 'paper') {
                if (!safeToSellNow) {
                  addLog({
                    type: 'guard',
                    title: 'SELL Blocked — Waiting for Safe Bearish Trend',
                    detail: 'Capital Safety Shield blocked Short entry until multi-timeframe bearish confirmation aligns.',
                  });
                } else {
                  await executeBotOrder('sell', effectiveReason, undefined, targets);
                }
              } else if (openPosition) {
                await executeBotOrder('sell', effectiveReason, openPosition.amountBase, targets);
              } else {
                const sellableBase =
                  resolvedCryptoRail === 'card_broker' ? brokerBaseBalance : onChainBaseBalance;
                if (sellableBase > 0.0000001) {
                  await executeBotOrder('sell', effectiveReason, undefined, targets);
                } else {
                  addLog({
                    type: 'info',
                    title: `SELL Signal — Waiting for ${baseToken.symbol} Position`,
                    detail: `Live Spot mode requires holding ${baseToken.symbol} before selling. Bot will auto-buy on the next bullish entry.`,
                  });
                }
              }
            }
          }
        }
      } catch (err) {
        let msg = err instanceof Error ? err.message : 'Unable to reach Ahraxhy Research Engine';
        try {
          const parsed = JSON.parse(msg) as { error?: { message?: string } };
          if (parsed?.error?.message) msg = parsed.error.message;
        } catch {
          // keep msg
        }
        setAnalysisError(msg);
        addLog({ type: 'guard', title: 'Research Scan Error', detail: msg });
      } finally {
        setAnalyzing(false);
        isRunningCycleRef.current = false;
      }
    },
    [
      session,
      killSwitchTripped,
      engineSpeedMode,
      newsBlackoutEnabled,
      tradingMode,
      forexContext,
      resolvedCryptoRail,
      brokerBaseBalance,
      onChainBaseBalance,
      onChainQuoteBalance,
      activeSafeWalletCard?.balanceUsd,
      baseToken,
      quoteToken,
      binanceSymbol,
      interval,
      botPurpose,
      riskProfile,
      currency,
      activeFxRate,
      totalBalanceUsd,
      minConfidence,
      dailyLossPctUsed,
      openPosition,
      activeStrategy,
      mlFilterEnabled,
      journalSummaryStats.winRatePct,
      journalSummaryStats.totalTrades,
      activeGridLevels,
      smcOverlayPayload,
      onSignalUpdate,
      addLog,
      executeBotOrder,
    ]
  );

  // Keep ref to latest scan callback so 1s price ticks NEVER reset the scan interval!
  const runDeepResearchScanRef = useRef(runDeepResearchScan);
  runDeepResearchScanRef.current = runDeepResearchScan;

  // Autonomous scan cycle loop strictly respects scanSeconds (15s / 30s / 60s)
  useEffect(() => {
    if (!botRunning || !session?.verified) return;
    void runDeepResearchScanRef.current(true);
    const id = window.setInterval(() => {
      void runDeepResearchScanRef.current(true);
    }, scanSeconds * 1000);
    return () => window.clearInterval(id);
  }, [botRunning, session?.verified, scanSeconds]);

  if (restoringSession && !session?.verified) {
    return (
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-400/25 p-5 flex items-center justify-center gap-2.5 text-xs text-amber-700 dark:text-amber-200">
        <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
        <span>Initializing Ahraxhy Bot PRO...</span>
      </div>
    );
  }

  // =========================================================================
  // PREMIUM PAYWALL / UPGRADE STORE — 3 TIERED PLAN BOXES + BUY LICENSE KEY 🔐
  // =========================================================================
  if (!session?.verified || showUpgradeOverlay) {
    return (
      <div className="space-y-4">
        {/* HERO HEADER */}
        <div className="rounded-xl bg-gradient-to-br from-[#140F24] via-[#1D1436] to-[#0D0A18] border border-amber-400/35 p-4 space-y-2.5 text-amber-50">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300">
                <Crown className="w-3.5 h-3.5" />
                <span>Premium Institutional Auto-Trading</span>
              </div>
              <h3 className="font-display text-2xl font-bold royal-text-gold mt-0.5">
                Ahraxhy Bot PRO
              </h3>
            </div>
            {showUpgradeOverlay && session?.verified ? (
              <button
                type="button"
                onClick={() => setShowUpgradeOverlay(false)}
                className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] font-semibold text-amber-200 hover:bg-white/15"
              >
                Back to Bot
              </button>
            ) : (
              <Lock className="w-5 h-5 text-amber-400 shrink-0 mt-1" />
            )}
          </div>

          <p className="text-[11px] text-amber-100/80 leading-relaxed">
            Deriv-style autonomous AI trading &amp; investing engine. Strictly paid via cryptographically signed License Keys — zero chat, zero demo trades. Choose your tier below to buy or activate a License Key.
          </p>
        </div>

        {/* BUY LICENSE KEY vs ACTIVATE LICENSE KEY SWITCH */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
          <button
            type="button"
            onClick={() => {
              setUnlockTab('buy');
              setUnlockError(null);
            }}
            className={`py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              unlockTab === 'buy'
                ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                : 'text-slate-500'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-amber-500" />
            <span>Buy License Key</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setUnlockTab('activate');
              setUnlockError(null);
            }}
            className={`py-2 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              unlockTab === 'activate'
                ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                : 'text-slate-500'
            }`}
          >
            <Lock className="w-3.5 h-3.5 text-emerald-500" />
            <span>Enter License Key</span>
          </button>
        </div>

        {unlockTab === 'buy' ? (
          <div className="space-y-3">
            {/* 3 COMPETITIVE TIERED PLAN BOXES ($0 / $39 / $129) WITH TRANSPARENT RISK CAPS */}
            <div className="space-y-2.5">
              {planCatalog.map((plan) => {
                const isSelected = selectedPlan === plan.id;
                const isAnnual = plan.id === 'annual';
                const isQuarterly = plan.id === 'quarterly';
                return (
                  <div
                    key={plan.id}
                    onClick={() => setSelectedPlan(plan.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedPlan(plan.id);
                      }
                    }}
                    className={`rounded-2xl p-3.5 border transition-all cursor-pointer space-y-2.5 ${
                      isSelected
                        ? isAnnual
                          ? 'border-amber-400 bg-gradient-to-br from-amber-500/15 via-[#1C1433]/90 to-[#110C20] text-[#18122B] dark:text-amber-50 shadow-[0_0_24px_-8px_rgba(245,158,11,0.55)]'
                          : 'border-amber-500 bg-amber-500/10 dark:bg-[#19132B] text-[#18122B] dark:text-amber-50'
                        : 'border-amber-900/12 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#120F1E] text-[#18122B] dark:text-slate-200 hover:border-amber-400/40'
                    }`}
                  >
                    {/* Plan Header Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        {plan.badge && (
                          <div
                            className={`inline-flex items-center gap-1 text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-md mb-1 ${
                              isAnnual
                                ? 'bg-amber-400 text-[#120D1E]'
                                : isQuarterly
                                ? 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border border-violet-400/30'
                                : 'bg-slate-500/15 text-slate-600'
                            }`}
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            <span>{plan.badge}</span>
                          </div>
                        )}
                        <div className="flex items-center gap-1.5">
                          <span className="font-display text-base font-bold">{plan.name}</span>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-amber-200/65">
                            · {plan.durationDays}d
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {plan.tagline}
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <div className="font-mono text-lg font-extrabold text-amber-700 dark:text-amber-300 leading-none">
                          ${plan.priceUsd.toLocaleString()}
                        </div>
                        {currency !== 'USD' && (
                          <div className="text-[10px] font-mono text-slate-500 dark:text-amber-200/70 mt-0.5">
                            {formatFiat(plan.priceUsd, currency, false, fxRates)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Features Inside Box */}
                    <div className="space-y-1 pt-1.5 border-t border-amber-900/10 dark:border-white/10">
                      <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        Included Offers
                      </div>
                      <ul className="space-y-1">
                        {plan.features.map((feat, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-700 dark:text-slate-200"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Limitations Inside Box */}
                    <div className="space-y-1 pt-1.5 border-t border-amber-900/10 dark:border-white/10">
                      <div className="text-[9px] font-mono font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300/80">
                        {isAnnual ? 'Tier Privileges' : 'Plan Limitations'}
                      </div>
                      <ul className="space-y-1">
                        {plan.limitations.map((lim, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-1.5 text-[10px] leading-snug text-slate-500 dark:text-slate-400"
                          >
                            {isAnnual ? (
                              <Crown className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-3 h-3 text-rose-400/80 shrink-0 mt-0.5" />
                            )}
                            <span>{lim}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Upgrade Teaser Footer */}
                    {!isAnnual && (
                      <div className="rounded-lg bg-amber-500/10 border border-amber-400/20 px-2.5 py-1.5 text-[10px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                        <ArrowUpRight className="w-3 h-3 shrink-0 text-amber-500" />
                        <span>{plan.upgradeHook}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* BUY LICENSE KEY 🔐 CTA */}
            <button
              type="button"
              disabled={activating}
              onClick={handleBuyLicenseKeyOnChain}
              className="w-full h-11 rounded-xl royal-gold-cta font-bold text-xs inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {activating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <KeyRound className="w-4 h-4" />
              )}
              <span>
                Buy {activeSelectedPlanSpec.name} License Key (${selectedPlanUsd.toLocaleString()})
              </span>
            </button>

            <div className="text-[10px] text-center text-slate-500 dark:text-slate-400">
              Pays via on-chain {evmPaymentToken?.symbol || 'USDT'} · Issues a portable signed License Key immediately upon confirmation.
            </div>

            {/* Claim License Key from Confirmed On-Chain Tx */}
            <form
              onSubmit={handleVerifyOnChainTxHash}
              className="space-y-2 pt-2.5 border-t border-amber-900/10 dark:border-white/10"
            >
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Already sent payment on-chain? Claim your signed License Key:
              </div>
              <div className="flex gap-1.5">
                <select
                  value={txChainVerify}
                  onChange={(e) => setTxChainVerify(e.target.value as ChainId)}
                  className="h-9 px-2 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-[11px] font-semibold text-[#18122B] dark:text-white"
                >
                  {EVM_CHAINS.map((cid) => (
                    <option key={cid} value={cid}>
                      {NETWORKS[cid].shortName}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={txHashVerifyInput}
                  onChange={(e) => setTxHashVerifyInput(e.target.value)}
                  placeholder="0x... confirmed tx hash"
                  className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-[11px] font-mono text-[#18122B] dark:text-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={activating || !txHashVerifyInput.trim()}
                  className="px-3 h-9 rounded-lg bg-[#18122B] dark:bg-amber-400/20 text-amber-200 text-[11px] font-bold disabled:opacity-45 shrink-0"
                >
                  Claim Key
                </button>
              </div>
            </form>
          </div>
        ) : (
          <form onSubmit={handleVerifyLicenseKey} className="space-y-3">
            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/20 p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#18122B] dark:text-amber-200">
                <KeyRound className="w-4 h-4 text-amber-500" />
                <span>Activate Your Ahraxhy License Key</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Paste your purchased portable License Key (<code className="font-mono">AHRX1...</code>) or private VIP key. Verified cryptographically on the server — stays unlocked permanently on this device until your license expires.
              </p>
              <div className="flex gap-2">
                <div className="relative flex-1 min-w-0">
                  <input
                    type={showLicenseKey ? 'text' : 'password'}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    value={licenseInput}
                    onChange={(e) => setLicenseInput(e.target.value)}
                    placeholder="Paste License Key..."
                    className="w-full h-10 pl-3 pr-9 rounded-xl bg-white dark:bg-[#0B0915] border border-amber-900/15 dark:border-amber-400/25 text-xs font-mono text-[#18122B] dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-400/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLicenseKey((v) => !v)}
                    aria-label={showLicenseKey ? 'Hide license key' : 'Show license key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-400 p-1"
                  >
                    {showLicenseKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={activating || !licenseInput.trim()}
                  className="px-4 h-10 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-45 shrink-0"
                >
                  {activating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Unlock</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setUnlockTab('buy')}
              className="w-full py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:underline"
            >
              Don&apos;t have a License Key yet? Compare plans ($0 Free Paper · $39 Pro · $129 Desk)
            </button>
          </form>
        )}

        {unlockError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-500">
            {unlockError}
          </div>
        )}

        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
          <span>
            Treasury:{' '}
            {botConfig?.treasuryAddress
              ? shortenAddress(botConfig.treasuryAddress, 6, 4)
              : 'Set AHRAXHY_TREASURY_ADDRESS'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => openReceiveModal(evmPaymentToken?.id)}
              className="text-amber-700 dark:text-amber-300 font-semibold hover:underline"
            >
              Deposit
            </button>
            <button
              type="button"
              onClick={() => openBuyModal(evmPaymentToken?.id)}
              className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline"
            >
              Fund {currency}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // UNLOCKED AHRAXHY BOT PRO — TIER-ENFORCED AUTONOMOUS EXECUTION ENGINE
  // =========================================================================
  const sig = analysis?.signal;
  const sigIsBull = sig?.action === 'STRONG_BUY' || sig?.action === 'BUY';
  const sigIsBear = sig?.action === 'STRONG_SELL' || sig?.action === 'SELL';
  const availableStakeUsd = forexContext
    ? forexContext.freeMarginUsd
    : resolvedCryptoRail === 'card_broker'
    ? activeSafeWalletCard?.balanceUsd || 0
    : onChainQuoteUsd;
  const activeSellableCoinQty = forexContext
    ? 0
    : resolvedCryptoRail === 'card_broker'
    ? brokerBaseBalance
    : onChainBaseBalance;
  const quoteBalanceFiat = availableStakeUsd * activeFxRate;
  const activeMarketPairLabel = forexContext
    ? `${forexContext.pair.symbol} · 1:${forexContext.leverage}`
    : resolvedCryptoRail === 'card_broker' && matchedBrokerCoin
    ? `${matchedBrokerCoin.symbol}/USD (Card)`
    : `${baseToken.symbol}/${quoteToken.symbol}`;
  const limits = session.limits;

  const isFounderPermanentFree = Boolean(
    session.tier === 'FOUNDER_PERMANENT_FREE' || session.method === 'founder-permanent-free'
  );

  const tierDisplayLabel = isFounderPermanentFree
    ? 'FOUNDER PERMANENT FREE'
    : session.unlimited
    ? 'UNLIMITED PRO'
    : session.plan === 'annual'
    ? 'ANNUAL SOVEREIGN'
    : session.plan === 'quarterly'
    ? 'QUARTERLY PRO'
    : 'MONTHLY STARTER';

  const canUpgradeTier = !isFounderPermanentFree && (session.plan === 'monthly' || session.plan === 'quarterly');

  const confidenceOptions = [70, 75, 80, 85, 90, 95].filter((c) => c <= limits.maxConfidenceGate);
  const cycleOptions = [
    { sec: 10, label: 'Every 10s (Pro Sniper)', allowed: limits.minScanSeconds <= 10 },
    { sec: 15, label: 'Every 15s (Fast Sniper)', allowed: limits.minScanSeconds <= 15 },
    { sec: 30, label: 'Every 30s (Active)', allowed: limits.minScanSeconds <= 30 },
    { sec: 60, label: 'Every 60s (Standard)', allowed: true },
  ].filter((o) => o.sec !== 10 || session.unlimited);

  return (
    <div className="space-y-3.5">
      {/* ISSUED LICENSE KEY BACKUP CARD (SHOWN RIGHT AFTER PURCHASE) */}
      {session.issuedLicenseKey && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
              <KeyRound className="w-3.5 h-3.5" />
              <span>Save Your Signed License Key</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextSafe(session.issuedLicenseKey || '');
                if (ok) {
                  setCopiedIssuedKey(true);
                  pushToast('Signed License Key copied — keep it private!');
                  setTimeout(() => setCopiedIssuedKey(false), 1800);
                }
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-[#07150F] text-[10px] font-bold inline-flex items-center gap-1"
            >
              {copiedIssuedKey ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              <span>{copiedIssuedKey ? 'Copied' : 'Copy Key'}</span>
            </button>
          </div>
          <div className="font-mono text-[10px] break-all bg-black/20 rounded-lg px-2.5 py-1.5 text-emerald-900 dark:text-emerald-100 select-all">
            {session.issuedLicenseKey}
          </div>
        </div>
      )}

      {/* HEADER + MASTER ON/OFF ENGINE SWITCH */}
      <div className="rounded-xl bg-gradient-to-br from-[#140F24] to-[#0D0A18] border border-amber-400/35 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-display text-lg font-bold royal-text-gold leading-none">
                Ahraxhy Bot
              </span>
              <span
                className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded inline-flex items-center gap-0.5 ${
                  session.unlimited
                    ? 'bg-amber-400 text-[#120D1E]'
                    : 'bg-amber-400/20 text-amber-200 border border-amber-400/30'
                }`}
              >
                {session.unlimited && <InfinityIcon className="w-2.5 h-2.5" />}
                <span>{tierDisplayLabel}</span>
              </span>
            </div>
            <div className="text-[10px] font-mono text-amber-200/70 mt-1 flex items-center gap-2 flex-wrap">
              <span>
                {botRunning
                  ? `LIVE AUTO-ENGINE · EVERY ${scanSeconds}S`
                  : `STANDBY · ${limits.thinkingDepth} IQ${limits.allowWebResearch ? ' + WEB AI' : ''}`}
              </span>
              <span>·</span>
              <span>
                {limits.dailyScans === null
                  ? 'UNLIMITED SCANS'
                  : `${usedScansToday}/${limits.dailyScans} SCANS TODAY`}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !botRunning;
              if (next && !stakeCurrencyStr.trim() && availableStakeUsd > 0) {
                const dec = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
                let autoUsd =
                  !forexContext && resolvedCryptoRail === 'card_broker'
                    ? Math.min(availableStakeUsd, Math.max(10, Math.min(500, availableStakeUsd * (botPurpose === 'investing' ? 0.08 : 0.05))))
                    : availableStakeUsd * (botPurpose === 'investing' ? 0.15 : 0.1);
                if (limits.maxStakeUsd !== null) autoUsd = Math.min(autoUsd, limits.maxStakeUsd);
                const autoFiat = autoUsd * activeFxRate;
                if (autoFiat > 0) setStakeCurrencyStr(autoFiat.toFixed(dec));
              }
              setBotRunning(next);
              addLog({
                type: 'info',
                title: next ? 'Ahraxhy Bot TURNED ON — Live Signal + Auto-Trade' : 'Ahraxhy Bot PAUSED',
                detail: next
                  ? `Scanning ${activeMarketPairLabel} (${botPurpose === 'investing' ? 'PRO INVESTOR' : 'EXPERT TRADER'}) — emitting live signals & auto-executing BUY/SELL at ${minConfidence}%+ IQ.`
                  : 'Autonomous execution halted safely.',
              });
            }}
            className={`h-10 px-3.5 rounded-xl font-bold text-xs inline-flex items-center gap-1.5 transition-all shrink-0 ${
              botRunning
                ? 'bg-emerald-500 text-[#07150F] shadow-[0_0_24px_-4px_rgba(16,185,129,0.75)]'
                : 'bg-[#221B36] text-amber-200 border border-amber-400/30 hover:border-amber-400'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>{botRunning ? 'BOT ON' : 'BOT OFF'}</span>
          </button>
        </div>

        {/* TRADING vs INVESTING ENGINE SWITCH (WITH PLAN LOCK INDICATOR) */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-black/35 border border-white/10">
          <button
            type="button"
            onClick={() => setBotPurpose('trading')}
            className={`py-1.5 rounded-md text-[11px] font-bold transition-colors ${
              botPurpose === 'trading'
                ? 'bg-amber-400/20 text-amber-200'
                : 'text-slate-400 hover:text-amber-100'
            }`}
          >
            Auto-Trader (Scalp/Swing)
          </button>
          <button
            type="button"
            onClick={() => {
              if (!limits.allowInvestingDca) {
                setSelectedPlan('quarterly');
                setUnlockTab('buy');
                setShowUpgradeOverlay(true);
                pushToast('Auto-Investor (DCA) unlocks on Pro Desk ($39/mo) & Institutional Desk ($129/mo)', 'info');
                return;
              }
              setBotPurpose('investing');
            }}
            className={`py-1.5 rounded-md text-[11px] font-bold transition-colors inline-flex items-center justify-center gap-1 ${
              botPurpose === 'investing'
                ? 'bg-amber-400/20 text-amber-200'
                : 'text-slate-400 hover:text-amber-100'
            }`}
          >
            {!limits.allowInvestingDca && <Lock className="w-3 h-3 text-amber-400" />}
            <span>Auto-Investor (DCA)</span>
          </button>
        </div>

        {/* TIER STATUS BAR + UPGRADE OFFER */}
        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-amber-100/70 pt-1 border-t border-white/10">
          <span>
            {isFounderPermanentFree
              ? 'Founder Admin Exclusive · Permanently Free Unlimited Pro · Zero Caps'
              : session.unlimited
              ? 'Lifetime Unlimited · Zero Caps'
              : `Expires ${session.expiresAt ? new Date(session.expiresAt).toLocaleDateString() : ''}`}
          </span>
          <div className="flex items-center gap-2">
            {canUpgradeTier && (
              <button
                type="button"
                onClick={() => {
                  setSelectedPlan(session.plan === 'monthly' ? 'quarterly' : 'annual');
                  setUnlockTab('buy');
                  setShowUpgradeOverlay(true);
                }}
                className="text-amber-300 font-bold hover:underline inline-flex items-center gap-0.5"
              >
                <ArrowUpRight className="w-3 h-3" />
                <span>Upgrade</span>
              </button>
            )}
            {!isFounderPermanentFree && (
              <button
                type="button"
                onClick={() => {
                  writeSavedSessionToken(null);
                  setBotRunning(false);
                  setSession(null);
                  setAnalysis(null);
                  onSignalUpdate?.(null);
                  pushToast('Ahraxhy Bot locked safely', 'info');
                }}
                className="text-slate-400 hover:text-rose-400 inline-flex items-center gap-0.5"
                title="Lock Bot Session"
              >
                <LogOut className="w-3 h-3" />
                <span>Lock</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ISOLATED PAPER TRADING ($0 RISK) vs LIVE REAL FUNDS SWITCH */}
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-2.5 space-y-2 text-xs">
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10">
          <button
            type="button"
            onClick={() => {
              setShowPreflightLiveBanner(false);
              setTradingMode('paper');
            }}
            className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
              tradingMode === 'paper'
                ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Paper Sim ($0 Risk)
          </button>
          <button
            type="button"
            onClick={() => {
              if (tradingMode === 'paper') {
                setShowPreflightLiveBanner(true);
              } else {
                setTradingMode('live');
              }
            }}
            className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
              tradingMode === 'live'
                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Live Real On-Chain
          </button>
        </div>

        {showPreflightLiveBanner && tradingMode === 'paper' && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/35 p-2.5 space-y-2 text-[11px]">
            <div className="flex items-center justify-between gap-2 font-bold text-amber-800 dark:text-amber-200">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Pre-Flight Live Safety Checklist</span>
              </span>
              <button
                type="button"
                onClick={() => setShowPreflightLiveBanner(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <ul className="space-y-0.5 text-[10px] text-slate-600 dark:text-slate-300 font-mono">
              <li>• Stop Loss ({stopLossPct}%) &amp; Daily Loss Cap armed</li>
              <li>• News Blackout ({newsBlackoutEnabled ? 'ON' : 'OFF'}) &amp; Correlation Guard ({correlationGuardEnabled ? 'ON' : 'OFF'})</li>
              <li>• Non-Custodial: only real on-chain funds are used; zero unbacked ledger</li>
            </ul>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setTradingMode('live');
                  setShowPreflightLiveBanner(false);
                  pushToast('Live Real On-Chain mode armed with safety guards', 'info');
                }}
                className="flex-1 h-7 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
              >
                Confirm &amp; Switch to Live Capital
              </button>
              <button
                type="button"
                onClick={() => setShowPreflightLiveBanner(false)}
                className="h-7 px-2.5 rounded-lg border border-amber-900/15 dark:border-white/15 text-[10px] font-bold text-slate-600 dark:text-slate-300"
              >
                Stay Paper
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
          {tradingMode === 'paper' ? (
            <span className="text-sky-700 dark:text-sky-300 font-bold">
              Isolated Paper Equity: ${paperBalanceUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              {totalUnrealizedPaperPnlUsd !== 0 && (
                <span className={totalUnrealizedPaperPnlUsd >= 0 ? ' text-emerald-500' : ' text-rose-500'}>
                  {' '}
                  ({totalUnrealizedPaperPnlUsd >= 0 ? '+' : ''}${totalUnrealizedPaperPnlUsd.toFixed(2)})
                </span>
              )}
            </span>
          ) : (
            <span className="text-emerald-600 dark:text-emerald-400 font-bold">
              Real Capital Avail: {formatFiat(availableStakeUsd, currency, false, fxRates)}
            </span>
          )}
          <button
            type="button"
            onClick={() => void handleManualCloudSync()}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-900/12 dark:border-white/10 text-[9px] font-bold text-slate-600 dark:text-amber-200 hover:border-amber-500/40 whitespace-nowrap"
            title={
              firebaseUser?.emailVerified
                ? `Cross-device Firestore sync${lastCloudSyncAt ? ` · Last synced ${new Date(lastCloudSyncAt).toLocaleTimeString()}` : ''}`
                : 'Sign in with Google to sync Bot State across devices'
            }
          >
            {cloudSyncStatus === 'syncing' ? (
              <RefreshCw className="w-2.5 h-2.5 animate-spin text-amber-500" />
            ) : (
              <Cloud className={`w-2.5 h-2.5 ${cloudSyncStatus === 'synced' ? 'text-emerald-500' : 'text-slate-400'}`} />
            )}
            <span>
              {cloudSyncStatus === 'syncing'
                ? 'Syncing...'
                : cloudSyncStatus === 'synced'
                ? 'Cloud Synced ✓'
                : firebaseUser?.emailVerified
                ? 'Sync Cloud'
                : 'Local Only'}
            </span>
          </button>
        </div>
      </div>

      {/* INSTITUTIONAL WORKSPACE TABS (RISK-CAPPED AUTONOMOUS DESK) */}
      <div className="space-y-1 p-1 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-[10px] font-bold">
        <div className="grid grid-cols-5 gap-1">
          {(
            [
              { id: 'control', label: 'Control', icon: Gauge },
              { id: 'quant', label: 'Quant A–F', icon: ShieldCheck },
              { id: 'alpha', label: 'Alpha Desk', icon: Radar },
              { id: 'studio', label: 'Studio', icon: Blocks },
              { id: 'backtest', label: 'Backtest', icon: BarChart3 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 px-1.5 rounded-lg inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#18122B] text-amber-300 dark:bg-amber-400/20 dark:text-amber-200'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-4 gap-1">
          {(
            [
              { id: 'journal', label: `Journal (${journalTrades.length})`, icon: BookOpen },
              { id: 'cloud', label: cloudWatcher?.active ? '24/7 ON' : '24/7 Fleet', icon: Cloud },
              { id: 'connect', label: 'Connect', icon: Plug },
              { id: 'market', label: 'Market', icon: Store },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 px-1.5 rounded-lg inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#18122B] text-amber-300 dark:bg-amber-400/20 dark:text-amber-200'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === 'quant' && (
        <AhraxhyInstitutionalDesk
          sessionToken={session.sessionToken}
          activeSymbol={activePairSymbol}
          marketType={forexContext ? 'forex' : 'crypto'}
          pushToast={pushToast}
        />
      )}

      {activeTab === 'alpha' && (
        <AlphaIntelligenceView
          pair={activePairSymbol}
          marketType={forexContext ? 'forex' : 'crypto'}
          interval={interval}
          candles={candles}
          digits={activePriceDigits}
          sessionToken={session.sessionToken}
          journalTrades={journalTrades}
          riskPerTradePct={riskPerTradePct}
          currentPrice={activeLivePrice}
          bids={orderBook?.bids.map((b) => ({ price: b.price, amount: b.qty })) || []}
          asks={orderBook?.asks.map((a) => ({ price: a.price, amount: a.qty })) || []}
          showSmcOnChart={showSmcOnChart}
          onToggleSmcOnChart={() => setShowSmcOnChart((v) => !v)}
          mevProtectEnabled={mevProtectEnabled}
          onToggleMevProtect={() => setMevProtectEnabled((v) => !v)}
          kellyGuardEnabled={kellyGuardEnabled}
          onToggleKellyGuard={() => setKellyGuardEnabled((v) => !v)}
          walletHoldings={walletTokens.map((t) => ({
            symbol: t.symbol,
            usdValue: (Number(t.balance) || 0) * (Number(t.priceUsd) || 0),
          }))}
          autoSniperConfig={autoSniperConfig}
          onUpdateAutoSniper={setAutoSniperConfig}
          onRunAutoSniperNow={() => void runAutoSniperCycle(true)}
          sniperRunning={sniperRunning}
          onSelectScreenerPair={
            onSelectScreenerPair
              ? (clickedPair, clickedMarketType) => {
                  onSelectScreenerPair(clickedPair, clickedMarketType);
                  setActiveTab('control');
                }
              : undefined
          }
          onApplyHyperoptParams={(cand: HyperoptCandidate) => {
            setStopLossPct(cand.stopLossPct);
            setTakeProfitPct(cand.takeProfitPct);
            const optStrategy: CustomStrategySpec = {
              id: `hyperopt_${Date.now().toString(36)}`,
              name: `Hyperopt #${cand.rank} (${activePairSymbol})`,
              description: `Walk-Forward OOS ${cand.oosReturnPct >= 0 ? '+' : ''}${cand.oosReturnPct}% · Sharpe ${cand.sharpeRatio}`,
              style: 'trend',
              combinator: 'AND',
              buyRules: [
                { id: 'ho_b1', indicator: 'RSI14', comparator: '<=', value: cand.rsiBuyMax },
                { id: 'ho_b2', indicator: 'ADX14', comparator: '>=', value: cand.adxMin },
              ],
              sellRules: [
                { id: 'ho_s1', indicator: 'RSI14', comparator: '>=', value: Math.max(62, 100 - cand.rsiBuyMax) },
              ],
              stopLossPct: cand.stopLossPct,
              takeProfitPct: cand.takeProfitPct,
              riskPerTradePct,
              source: 'visual_builder',
            };
            setActiveStrategy(optStrategy);
            pushToast(
              `Applied Hyperopt #${cand.rank}: SL ${cand.stopLossPct}% / TP ${cand.takeProfitPct}% / RSI≤${cand.rsiBuyMax}`,
              'success'
            );
          }}
        />
      )}

      {activeTab === 'studio' && (
        <StrategyStudioView
          sessionToken={session.sessionToken}
          pairSymbol={activePairSymbol}
          livePrice={spotPriceUsd}
          digits={activePriceDigits}
          defaultContractAddress={!forexContext ? baseToken.contractAddress : undefined}
          defaultChainId={forexContext ? forexContext.chainId : baseToken.chainId}
          activeStrategy={activeStrategy}
          onSelectStrategy={(spec) => {
            setActiveStrategy(spec);
            if (spec) {
              setStopLossPct(spec.stopLossPct);
              setTakeProfitPct(spec.takeProfitPct);
              setRiskPerTradePct(spec.riskPerTradePct);
              pushToast(`Strategy "${spec.name}" activated for Control & Backtest`, 'success');
            } else {
              pushToast('Reverted to default Ahraxhy Quant Engine', 'info');
            }
          }}
          onApplyGridLevels={handleApplyGridLevelsToChart}
          onDeployFleetBot={(st, alloc) => void handleDeployFleetBotFromStudio(st, alloc)}
          quantSnapshot={quantSnapshotForStudio}
          signalConfidence={analysis?.signal.confidence}
          marketRegime={analysis?.quant.marketRegime}
          journalWinRatePct={journalSummaryStats.winRatePct}
          totalJournalTrades={journalSummaryStats.totalTrades}
          liveGridSession={liveGridSession}
          onStartLiveGrid={(cfg: GridBotConfig) => {
            const created = createLiveGridSession(activePairSymbol, cfg, activeLivePrice || spotPriceUsd, tradingMode, activePriceDigits);
            if (created) {
              setLiveGridSession(created);
              addLog({ type: 'executed', title: `Live Grid Started (${activePairSymbol})`, detail: created.statusNote });
              pushToast(`Live Auto-Fill Grid Engine armed on ${activePairSymbol}`, 'success');
            }
          }}
          onStopLiveGrid={() => {
            setLiveGridSession((prev) => (prev ? { ...prev, active: false, statusNote: 'Stopped by user' } : null));
            pushToast('Live Grid Engine stopped', 'info');
          }}
          liveDcaSession={liveDcaSession}
          onStartLiveDca={(cfg: SmartDcaConfig) => {
            const created = createLiveDcaSession(activePairSymbol, cfg, activeLivePrice || spotPriceUsd, tradingMode, activePriceDigits);
            setLiveDcaSession(created);
            addLog({ type: 'executed', title: `Live Smart DCA Started (${activePairSymbol})`, detail: created.statusNote });
            pushToast(`Live Safety-Order DCA Deal armed on ${activePairSymbol}`, 'success');
          }}
          onStopLiveDca={() => {
            setLiveDcaSession((prev) => (prev ? { ...prev, active: false, statusNote: 'Stopped by user' } : null));
            pushToast('Live Smart DCA Deal stopped', 'info');
          }}
        />
      )}

      {activeTab === 'backtest' && (
        <BacktestDeskView
          sessionToken={session.sessionToken}
          marketType={forexContext ? 'forex' : 'crypto'}
          pairSymbol={activePairSymbol}
          forexPairCode={forexContext?.pair.code}
          binanceSymbol={forexContext ? forexContext.pair.code : binanceSymbol}
          defaultInterval={interval}
          defaultRiskPct={riskPerTradePct}
          defaultSlPct={stopLossPct}
          defaultTpPct={takeProfitPct}
          defaultLeverage={forexContext ? forexContext.leverage : 1}
          activeStrategy={activeStrategy}
        />
      )}

      {activeTab === 'journal' && (
        <JournalAnalyticsView
          trades={journalTrades}
          startingEquityUsd={1000}
          onClearPaper={() => void handleClearPaperJournal()}
          onApplyCoachFix={handleApplyCoachFix}
        />
      )}

      {activeTab === 'cloud' && (
        <CloudDaemonView
          watcher={cloudWatcher}
          loading={cloudLoading}
          pairSymbol={activePairSymbol}
          tradingMode={tradingMode}
          sessionToken={session.sessionToken}
          marketType={forexContext ? 'forex' : 'crypto'}
          fleetBackup={fleetBackup}
          onFleetSync={(specs) => setFleetBackup(specs)}
          onStart={(url) => void handleStartCloudDaemon(url)}
          onStop={() => void handleStopCloudDaemon()}
          onRefresh={() => void refreshCloudDaemon()}
        />
      )}

      {activeTab === 'connect' && (
        <ConnectorsHubView
          sessionToken={session.sessionToken}
          activePairSymbol={activePairSymbol}
          onNotify={(msg, tone) => pushToast(msg, tone || 'info')}
        />
      )}

      {activeTab === 'market' && (
        <MarketplaceView
          sessionToken={session.sessionToken}
          activeStrategy={activeStrategy}
          onCloneStrategy={(spec) => {
            setActiveStrategy(spec);
            setStopLossPct(spec.stopLossPct);
            setTakeProfitPct(spec.takeProfitPct);
            setRiskPerTradePct(spec.riskPerTradePct);
            setActiveTab('backtest');
          }}
          onNotify={(msg, tone) => pushToast(msg, tone || 'info')}
        />
      )}

      {activeTab === 'control' && (
        <div className="space-y-3.5">
          {/* ACTIVE CUSTOM STRATEGY & ML META-LABELING EDGE STRIP */}
          {(activeStrategy || liveMetaLabel) && (
            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 px-3 py-2 space-y-1.5 text-[11px]">
              {activeStrategy && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 font-bold text-[#18122B] dark:text-amber-200">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    <span className="truncate">Active Rule: {activeStrategy.name}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('studio')}
                      className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveStrategy(null)}
                      className="text-slate-400 hover:text-rose-500"
                      title="Clear Active Strategy"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
              {liveMetaLabel && (
                <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums pt-0.5 border-t border-amber-900/8 dark:border-white/8 first:border-t-0 first:pt-0">
                  <span className="text-slate-500 dark:text-slate-400">
                    ML Meta-Labeling Edge:{' '}
                    <strong
                      className={
                        liveMetaLabel.verdict === 'TAKE_FULL'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : liveMetaLabel.verdict === 'TAKE_REDUCED'
                          ? 'text-amber-600 dark:text-amber-300'
                          : 'text-rose-500'
                      }
                    >
                      {liveMetaLabel.metaProbabilityPct}% ({liveMetaLabel.verdict.replace(/_/g, ' ')})
                    </strong>
                  </span>
                  <span className="font-bold text-[#18122B] dark:text-white shrink-0">
                    Size {liveMetaLabel.sizeMultiplier}x
                  </span>
                </div>
              )}
            </div>
          )}

          {/* STRUCTURED ECONOMIC NEWS BLACKOUT CALENDAR */}
          <NewsBlackoutBar
            calendar={econCalendar}
            enabled={newsBlackoutEnabled}
            onToggleEnabled={() => setNewsBlackoutEnabled((v) => !v)}
            onRefresh={() => void refreshCalendar()}
            loading={calendarLoading}
          />

          {/* PROP-FIRM CHALLENGE GUARD (FTMO / FUNDEDNEXT / TOPSTEP + WEEKEND GAP AUTO-CLOSE) */}
          <div
            className={`rounded-xl border p-2.5 space-y-2 text-[11px] ${
              propFirmEval.breached
                ? 'bg-rose-500/10 border-rose-500/40'
                : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/12 dark:border-white/10'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-[#18122B] dark:text-amber-100">
                <ShieldCheck className={`w-3.5 h-3.5 ${propFirmEval.breached ? 'text-rose-500' : 'text-emerald-500'}`} />
                <span>Prop-Firm Guard (FTMO / FundedNext)</span>
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'off', label: 'OFF' },
                    { id: 'ftmo_standard', label: 'FTMO' },
                    { id: 'fundednext', label: 'Funded' },
                    { id: 'topstep', label: 'Topstep' },
                  ] as const
                ).map((opt) => {
                  const isActive =
                    opt.id === 'off'
                      ? !propFirmConfig.enabled
                      : propFirmConfig.enabled && propFirmConfig.preset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        if (opt.id === 'off') {
                          setPropFirmConfig((prev) => ({ ...prev, enabled: false }));
                          pushToast('Prop-Firm Challenge Guard turned OFF', 'info');
                        } else {
                          const next = createDefaultPropFirmConfig(
                            Math.max(100, effectiveEquityUsd),
                            opt.id,
                            true
                          );
                          setPropFirmConfig(next);
                          pushToast(
                            `${opt.label} Guard armed (Daily ${next.maxDailyDrawdownPct}% / Overall ${next.maxOverallDrawdownPct}%)`,
                            'info'
                          );
                        }
                      }}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase whitespace-nowrap ${
                        isActive
                          ? 'bg-[#18122B] text-amber-300 dark:bg-amber-500 dark:text-slate-950'
                          : 'bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 text-slate-500'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {propFirmConfig.enabled && (
              <div className="space-y-1.5 font-mono tabular-nums text-[10px]">
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
                    <div className="text-[9px] text-slate-500">Floating Eq</div>
                    <div className="font-bold text-[#18122B] dark:text-white">
                      ${propFirmEval.floatingEquityUsd.toFixed(2)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
                    <div className="text-[9px] text-slate-500">Daily DD</div>
                    <div
                      className={`font-bold ${
                        propFirmEval.dailyDrawdownPct >= propFirmConfig.maxDailyDrawdownPct * 0.75
                          ? 'text-rose-500'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {propFirmEval.dailyDrawdownPct.toFixed(2)}% / {propFirmConfig.maxDailyDrawdownPct}%
                    </div>
                  </div>
                  <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/8 dark:border-white/8 p-1.5">
                    <div className="text-[9px] text-slate-500">Overall DD</div>
                    <div
                      className={`font-bold ${
                        propFirmEval.overallDrawdownPct >= propFirmConfig.maxOverallDrawdownPct * 0.75
                          ? 'text-rose-500'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {propFirmEval.overallDrawdownPct.toFixed(2)}% / {propFirmConfig.maxOverallDrawdownPct}%
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={propFirmConfig.weekendAutoCloseForex}
                      onChange={(e) =>
                        setPropFirmConfig((prev) => ({ ...prev, weekendAutoCloseForex: e.target.checked }))
                      }
                      className="rounded border-slate-300"
                    />
                    <span>Weekend Forex Auto-Close (Fri 21:40 UTC)</span>
                  </label>
                  <span className={propFirmEval.breached ? 'text-rose-500 font-bold' : 'text-emerald-600 dark:text-emerald-400 font-bold'}>
                    {propFirmEval.breached ? 'LOCKED' : `Buffer ${propFirmEval.dailyBufferRemainingPct.toFixed(2)}%`}
                  </span>
                </div>

                {propFirmEval.breachReason && (
                  <div className="text-[10px] text-rose-600 dark:text-rose-300 font-semibold leading-snug">
                    {propFirmEval.breachReason}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* PHASE 7 BUG FIX: LIVE GRID & SMART DCA MINI-STATUS STRIP RIGHT ON CONTROL TAB */}
          {(liveGridSession?.active || liveDcaSession?.active) && (
            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-cyan-500/30 p-2.5 space-y-1.5 text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-cyan-700 dark:text-cyan-300">
                  Live Automated Engines Running
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('studio')}
                  className="text-[10px] font-bold text-amber-600 dark:text-amber-300 hover:underline whitespace-nowrap"
                >
                  Open Studio →
                </button>
              </div>
              {liveGridSession?.active && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-[#0B0915]/80 border border-cyan-500/20 px-2 py-1.5 font-mono text-[10px]">
                  <span className="truncate text-[#18122B] dark:text-white">
                    GRID {liveGridSession.pair} · {liveGridSession.completedRoundTrips} fills ·{' '}
                    <strong className={liveGridSession.realizedGridProfitUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
                      {liveGridSession.realizedGridProfitUsd >= 0 ? '+' : ''}${liveGridSession.realizedGridProfitUsd.toFixed(2)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveGridSession((prev) => (prev ? { ...prev, active: false } : null));
                      pushToast(`Stopped Live Grid on ${liveGridSession.pair}`, 'info');
                    }}
                    className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold whitespace-nowrap"
                  >
                    Stop
                  </button>
                </div>
              )}
              {liveDcaSession?.active && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-[#0B0915]/80 border border-cyan-500/20 px-2 py-1.5 font-mono text-[10px]">
                  <span className="truncate text-[#18122B] dark:text-white">
                    DCA {liveDcaSession.pair} · SO {liveDcaSession.steps.filter((s) => s.filled).length}/{liveDcaSession.steps.length} ·{' '}
                    <strong className={liveDcaSession.realizedProfitUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
                      {liveDcaSession.realizedProfitUsd >= 0 ? '+' : ''}${liveDcaSession.realizedProfitUsd.toFixed(2)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveDcaSession((prev) => (prev ? { ...prev, active: false } : null));
                      pushToast(`Stopped Live DCA on ${liveDcaSession.pair}`, 'info');
                    }}
                    className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold whitespace-nowrap"
                  >
                    Stop
                  </button>
                </div>
              )}
            </div>
          )}

          {/* PHASE 7: MULTI-TIMEFRAME CONFLUENCE MATRIX (5m · 15m · 1h · 4h) */}
          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-2.5 space-y-2 text-[11px] tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-[#18122B] dark:text-amber-100">
                <BarChart3 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>MTF Confluence ({mtfConfluence.alignmentPct}%)</span>
              </div>
              <button
                type="button"
                onClick={() => setMtfConfluenceGuardEnabled((v) => !v)}
                className={`px-2 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${
                  mtfConfluenceGuardEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#0B0915] border-amber-900/12 dark:border-white/10 text-slate-500'
                }`}
              >
                {mtfConfluenceGuardEnabled ? 'MTF Guard ON' : 'MTF Guard OFF'}
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5 font-mono text-[10px]">
              {mtfConfluence.readings.map((r) => (
                <div
                  key={r.timeframe}
                  className={`rounded-lg px-2 py-1.5 border text-center ${
                    r.bias === 'BULLISH'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : r.bias === 'BEARISH'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
                      : 'bg-white dark:bg-[#0B0915] border-amber-900/10 dark:border-white/10 text-slate-500'
                  }`}
                >
                  <div className="font-bold">{r.timeframe}</div>
                  <div className="text-[9px] font-semibold">
                    {r.bias === 'BULLISH' ? 'BULL' : r.bias === 'BEARISH' ? 'BEAR' : 'FLAT'}
                  </div>
                  <div className="text-[9px] opacity-75">RSI {Math.round(r.rsi)}</div>
                </div>
              ))}
            </div>
            <div className="text-[10px] text-slate-600 dark:text-slate-300 leading-snug">
              {mtfConfluence.summary}
            </div>
          </div>

          {/* PHASE 7: AUTO-COMPOUNDING, CHANDELIER ATR TRAIL & AUDIO/PUSH ALERTS */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px]">
            <button
              type="button"
              onClick={() => setAutoCompoundEnabled((v) => !v)}
              className={`h-8 px-2 rounded-lg border font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                autoCompoundEnabled
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/12 dark:border-white/10 text-slate-500'
              }`}
              title="Scales stake automatically as account equity compounds above $1,000"
            >
              <TrendingUp className="w-3 h-3 shrink-0" />
              <span>Compound {autoCompoundEnabled ? `${sizingInfo.compoundMult.toFixed(1)}x` : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => setChandelierTrailingEnabled((v) => !v)}
              className={`h-8 px-2 rounded-lg border font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                chandelierTrailingEnabled
                  ? 'bg-sky-500/12 border-sky-500/35 text-sky-700 dark:text-sky-300'
                  : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/12 dark:border-white/10 text-slate-500'
              }`}
              title="Dynamically tightens stop-loss on profitable trades using live ATR(14)"
            >
              <ShieldCheck className="w-3 h-3 shrink-0" />
              <span>ATR Trail {chandelierTrailingEnabled ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !audioAlertsEnabled;
                setAudioAlertsEnabled(next);
                if (next) playBotAlertTone('entry');
              }}
              className={`h-8 px-2 rounded-lg border font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                audioAlertsEnabled
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-200'
                  : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/12 dark:border-white/10 text-slate-500'
              }`}
              title="Audio chimes on Entry, TP1/TP2, SL & Guard triggers"
            >
              {audioAlertsEnabled ? <Volume2 className="w-3 h-3 shrink-0" /> : <VolumeX className="w-3 h-3 shrink-0" />}
              <span>Sound {audioAlertsEnabled ? 'ON' : 'OFF'}</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                if (pushAlertsEnabled) {
                  setPushAlertsEnabled(false);
                  return;
                }
                if (typeof window !== 'undefined' && 'Notification' in window) {
                  const perm = await window.Notification.requestPermission().catch(() => 'denied');
                  if (perm === 'granted') {
                    setPushAlertsEnabled(true);
                    sendBotBrowserNotification('Ahraxhy Bot Alerts Active', 'You will receive trade execution notifications.');
                    pushToast('Browser Push Trade Alerts enabled ✓', 'success');
                  } else {
                    pushToast('Enable browser notifications in site settings to receive push alerts', 'info');
                  }
                } else {
                  pushToast('Browser notifications not available in this view', 'info');
                }
              }}
              className={`h-8 px-2 rounded-lg border font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                pushAlertsEnabled
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                  : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/12 dark:border-white/10 text-slate-500'
              }`}
              title="Browser push notifications when trades fill or hit TP/SL"
            >
              {pushAlertsEnabled ? <Bell className="w-3 h-3 shrink-0" /> : <BellOff className="w-3 h-3 shrink-0" />}
              <span>Push {pushAlertsEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>

          {/* EMERGENCY KILL SWITCH STATUS BANNER */}
          {killSwitchTripped && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-rose-600 dark:text-rose-200 font-bold">
                <OctagonAlert className="w-4 h-4 shrink-0" />
                <span>Emergency Kill Switch Active — All Auto-Trading Halted</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setKillSwitchTripped(false);
                  pushToast('Kill Switch reset — bot ready to arm', 'info');
                }}
                className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold whitespace-nowrap"
              >
                Reset Safety
              </button>
            </div>
          )}

          {/* FOREX MODE BRIDGE NOTICE WHEN USER HAS SAFEWALLET CARD USD BUT 0 ON-CHAIN USDC */}
          {tradingMode === 'live' &&
            forexContext &&
            forexContext.freeMarginUsd <= 0 &&
            activeSafeWalletCard &&
            activeSafeWalletCard.balanceUsd >= 1 && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 space-y-2 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  <span>SafeWallet Card Ready (${activeSafeWalletCard.balanceUsd.toLocaleString()})</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  Forex gTrade requires on-chain {forexContext.chainId.toUpperCase()} USDC ($0 detected). Switch to Crypto Spot to let Ahraxhy Bot auto-BUY &amp; SELL instantly using your SafeWallet USD Card.
                </p>
              </div>
            </div>
            {onSwitchToCryptoBot && (
              <button
                type="button"
                onClick={onSwitchToCryptoBot}
                className="w-full h-9 rounded-lg royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Switch to Crypto Bot (Trade with Card)</span>
              </button>
            )}
          </div>
        )}

      {/* CRYPTO EXECUTION RAIL SELECTOR (SAFEWALLET USD CARD BROKER vs ON-CHAIN 0x DEX) */}
      {!forexContext && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 p-2.5 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 font-bold">
              Execution Funding Rail
            </span>
            <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {resolvedCryptoRail === 'card_broker' ? 'SafeWallet Card · Instant' : 'On-Chain 0x DEX'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10">
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'card_broker', label: 'Card USD' },
                { id: 'onchain_dex', label: 'On-Chain' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setExecRailMode(opt.id)}
                className={`py-1 rounded-md text-[10px] font-bold transition-colors ${
                  execRailMode === opt.id
                    ? 'bg-amber-400/20 text-[#18122B] dark:text-amber-200'
                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
            <span className="inline-flex items-center gap-1 truncate">
              {resolvedCryptoRail === 'card_broker' ? (
                <CreditCard className="w-3 h-3 text-amber-500 shrink-0" />
              ) : (
                <Wallet className="w-3 h-3 text-amber-500 shrink-0" />
              )}
              {resolvedCryptoRail === 'card_broker'
                ? activeSafeWalletCard
                  ? `SW88 •••• ${activeSafeWalletCard.last4}: $${activeSafeWalletCard.balanceUsd.toLocaleString()}`
                  : 'No SafeWallet Card found'
                : `${quoteToken.symbol} On-Chain: ${formatTokenAmount(onChainQuoteBalance, false, 4)}`}
            </span>
            <span className="shrink-0 text-slate-500 dark:text-amber-200/75">
              Held: {formatTokenAmount(activeSellableCoinQty, false, 5)} {baseToken.symbol}
            </span>
          </div>
        </div>
      )}

      {/* ALLOCATION & RISK GUARD PARAMETERS (ZERO DEMO AMOUNTS) */}
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 p-3 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-amber-100/65 font-medium">
            Stake per Signal ({currency})
            {limits.maxStakeUsd !== null && (
              <span className="ml-1 text-[10px] font-mono text-amber-600 dark:text-amber-400">
                (Max ${limits.maxStakeUsd.toLocaleString()})
              </span>
            )}
          </span>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {forexContext
              ? 'Free Margin: '
              : resolvedCryptoRail === 'card_broker'
              ? 'Card Avail: '
              : 'On-Chain Avail: '}
            {formatFiat(availableStakeUsd, currency, false, fxRates)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="number"
            step="any"
            min="0"
            value={stakeCurrencyStr}
            onChange={(e) => setStakeCurrencyStr(e.target.value)}
            placeholder={`0.00 ${currency}`}
            className="flex-1 h-9 px-3 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-amber-400/18 font-mono font-bold text-sm text-[#18122B] dark:text-amber-100 focus:outline-none"
          />
          {[0.1, 0.25, 0.5].map((pct) => (
            <button
              key={pct}
              type="button"
              disabled={quoteBalanceFiat <= 0}
              onClick={() => {
                const dec = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
                let val = quoteBalanceFiat * pct;
                if (limits.maxStakeUsd !== null) {
                  val = Math.min(val, limits.maxStakeUsd * activeFxRate);
                }
                const floored = Math.floor(val * 10 ** dec) / 10 ** dec;
                setStakeCurrencyStr(floored > 0 ? floored.toFixed(dec) : '');
              }}
              className="px-2 h-9 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 font-mono text-[11px] font-semibold text-slate-600 dark:text-amber-200 disabled:opacity-40"
            >
              {pct * 100}%
            </button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1">
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Min IQ Conf.</label>
            <select
              value={minConfidence}
              onChange={(e) => setMinConfidence(Number(e.target.value))}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-[#18122B] dark:text-white"
            >
              {confidenceOptions.map((c) => (
                <option key={c} value={c}>
                  {c}%+
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Take-Profit %</label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="50"
              value={takeProfitPct}
              onChange={(e) => setTakeProfitPct(Math.max(0.5, parseFloat(e.target.value) || 5))}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-emerald-600 dark:text-emerald-400"
            />
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">
              Stop-Loss % (Max {limits.maxStopLossPct ?? 1.5}%)
            </label>
            <input
              type="number"
              step="0.25"
              min="0.5"
              max={limits.maxStopLossPct ?? 1.5}
              value={stopLossPct}
              onChange={(e) => {
                const maxSl = limits.maxStopLossPct ?? 1.5;
                setStopLossPct(Math.min(maxSl, Math.max(0.5, parseFloat(e.target.value) || maxSl)));
              }}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-rose-500"
            />
          </div>
        </div>

        {/* INDEPENDENT RISK ENGINE: ENGINE SPEED, ORDER TYPE, ATR SIZING, CORRELATION & KILL SWITCH */}
        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-amber-900/8 dark:border-white/8">
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Execution Speed Engine</label>
            <select
              value={engineSpeedMode}
              onChange={(e) => setEngineSpeedMode(e.target.value as BotEngineSpeedMode)}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[11px] font-semibold text-[#18122B] dark:text-white"
            >
              <option value="fast_quant">Fast Quant (&lt;150ms)</option>
              <option value="hybrid_ai">Hybrid AI + Auto-Fallback</option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Order Entry Style</label>
            <select
              value={orderType}
              onChange={(e) => setOrderType(e.target.value as BotOrderType)}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[11px] font-semibold text-[#18122B] dark:text-white"
            >
              <option value="market">Market (Instant Fill)</option>
              <option value="limit_pullback">Smart Limit Pullback</option>
            </select>
          </div>
        </div>

        <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/10 p-2.5 space-y-2 text-[10px]">
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-[#18122B] dark:text-amber-100">
              <input
                type="checkbox"
                checked={atrSizingEnabled}
                onChange={(e) => setAtrSizingEnabled(e.target.checked)}
                className="accent-amber-500"
              />
              <span>ATR Volatility Sizing</span>
            </label>
            <div className="flex items-center gap-1 font-mono tabular-nums">
              <span className="text-slate-500">Risk/Trade:</span>
              <input
                type="number"
                step="0.25"
                min="0.25"
                max="5"
                value={riskPerTradePct}
                onChange={(e) =>
                  setRiskPerTradePct(Math.max(0.25, Math.min(5, parseFloat(e.target.value) || 1.5)))
                }
                className="w-12 h-6 px-1.5 rounded bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-center font-bold text-[#18122B] dark:text-amber-200"
              />
              <span className="text-slate-500">%</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={partialTpEnabled}
                onChange={(e) => setPartialTpEnabled(e.target.checked)}
                className="accent-amber-500"
              />
              <span>TP1 50% + Breakeven</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={correlationGuardEnabled}
                onChange={(e) => setCorrelationGuardEnabled(e.target.checked)}
                className="accent-amber-500"
              />
              <span>Correlation Guard</span>
            </label>
          </div>

          <div className="flex items-center justify-between font-mono text-[10px] text-slate-500 dark:text-slate-400 pt-1 border-t border-amber-900/8 dark:border-white/8 tabular-nums">
            <span>
              ATR Stake: <strong className="text-[#18122B] dark:text-amber-200">${sizingInfo.recommendedStakeUsd.toFixed(2)}</strong>
            </span>
            <span>
              Risk: ${sizingInfo.riskAmountUsd.toFixed(2)} · Eff SL {sizingInfo.effectiveStopLossPct}%
            </span>
          </div>

          {!sizingInfo.liquidationSafe && sizingInfo.liquidationWarning && (
            <div className="rounded-md bg-rose-500/10 border border-rose-500/30 px-2 py-1.5 text-[10px] text-rose-600 dark:text-rose-300 flex items-start gap-1.5">
              <AlertOctagon className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{sizingInfo.liquidationWarning}</span>
            </div>
          )}
        </div>

        {/* PER-PLAN PROFIT-ONLY CAPITAL SAFETY SHIELD STRIP */}
        <div className="rounded-lg bg-emerald-500/8 border border-emerald-500/20 px-2.5 py-2 space-y-1 text-[10px]">
          <div className="flex items-center justify-between font-bold text-emerald-700 dark:text-emerald-300">
            <span>Profit-First Regime &amp; Loss-Avoidance Shield</span>
            <span className="font-mono">
              Min Safety {limits.minSafetyScore ?? 80}/100 · R:R 1:{limits.minRiskRewardRatio ?? 2.0}+
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-600 dark:text-slate-300 font-mono">
            <span>Daily Safety Cap: {dailyLossPctUsed}% / {limits.maxDailyLossPct ?? 2.0}%</span>
            <span>·</span>
            <span>{limits.trailingProfitLock ? 'Trailing Profit ON' : 'Trailing Profit 🔒'}</span>
            <span>·</span>
            <span>{limits.breakevenGuard ? 'Auto-Breakeven SL ON' : 'Breakeven 🔒'}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleGlobalKillSwitch()}
          className="w-full h-8 rounded-lg bg-rose-600/12 hover:bg-rose-600 hover:text-white border border-rose-500/35 text-rose-600 dark:text-rose-300 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
        >
          <OctagonAlert className="w-3.5 h-3.5" />
          <span>Emergency Global Kill Switch (Halt &amp; Flatten All)</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Risk Logic</label>
            <select
              value={riskProfile}
              onChange={(e) => {
                const next = e.target.value as 'conservative' | 'balanced' | 'aggressive';
                if (next === 'aggressive' && !limits.allowAggressiveAlpha) {
                  setSelectedPlan('quarterly');
                  setUnlockTab('buy');
                  setShowUpgradeOverlay(true);
                  pushToast('Aggressive Alpha requires Pro Desk ($39/mo) or Institutional Desk ($129/mo)', 'info');
                  return;
                }
                setRiskProfile(next);
              }}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 text-[11px] font-semibold text-[#18122B] dark:text-white"
            >
              <option value="conservative">Conservative</option>
              <option value="balanced">Balanced Quant</option>
              <option value="aggressive">
                {limits.allowAggressiveAlpha ? 'Aggressive Alpha' : 'Aggressive Alpha (Quarterly+)'}
              </option>
            </select>
          </div>
          <div>
            <label className="text-[10px] text-slate-500 block mb-1">Research Cycle</label>
            <select
              value={scanSeconds}
              onChange={(e) => {
                const sec = Number(e.target.value);
                if (sec < limits.minScanSeconds) {
                  setSelectedPlan(sec <= 15 ? 'annual' : 'quarterly');
                  setUnlockTab('buy');
                  setShowUpgradeOverlay(true);
                  pushToast(`Faster ${sec}s sniper speed unlocks on higher plan`, 'info');
                  return;
                }
                setScanSeconds(sec);
              }}
              className="w-full h-8 px-2 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/12 dark:border-white/10 font-mono text-[11px] text-[#18122B] dark:text-white"
            >
              {cycleOptions.map((o) => (
                <option key={o.sec} value={o.sec}>
                  {o.allowed ? `Every ${o.sec}s` : `${o.label} 🔒`}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="button"
          disabled={analyzing || executingAuto}
          onClick={() => void runDeepResearchScan(botRunning)}
          className="w-full h-9 rounded-lg bg-[#18122B] dark:bg-amber-400/18 border border-amber-500/35 text-amber-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#231B3C] disabled:opacity-50"
        >
          {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Radar className="w-3.5 h-3.5" />}
          <span>
            {analyzing
              ? 'Researching Live Global Market...'
              : limits.allowWebResearch
              ? 'Run Deep Web + Quant Research'
              : 'Run Quant AI Signal Scan'}
          </span>
        </button>

        {/* DIRECT BOT-MANAGED BUY / SELL + TRAILING BUY & TWAP SLICER */}
        {(tradingMode === 'paper' || !forexContext) && (
          <div className="space-y-1.5 pt-0.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={executingAuto || killSwitchTripped || (tradingMode === 'live' && availableStakeUsd < 1)}
                onClick={() => void executeBotOrder('buy', tradingMode === 'paper' ? 'Direct Paper BUY' : 'Direct Bot BUY')}
                className="h-9 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                {executingAuto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TrendingUp className="w-3.5 h-3.5" />}
                <span>{tradingMode === 'paper' ? `Paper Buy ${forexContext ? forexContext.pair.base : baseToken.symbol}` : `Buy ${baseToken.symbol} Now`}</span>
              </button>
              <button
                type="button"
                disabled={
                  executingAuto ||
                  killSwitchTripped ||
                  (tradingMode === 'live' && activeSellableCoinQty <= 0.0000001)
                }
                onClick={() =>
                  void executeBotOrder(
                    'sell',
                    tradingMode === 'paper' ? 'Direct Paper SELL' : 'Direct Bot SELL',
                    tradingMode === 'live' && openPosition && openPosition.baseTokenId === baseToken.id
                      ? openPosition.amountBase
                      : undefined
                  )
                }
                className="h-9 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                {executingAuto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <TrendingDown className="w-3.5 h-3.5" />}
                <span>{tradingMode === 'paper' ? `Paper Sell ${forexContext ? forexContext.pair.base : baseToken.symbol}` : `Sell ${baseToken.symbol} Now`}</span>
              </button>
            </div>

            {/* PHASE 5: TRAILING BUY (DIP BOUNCE) & TWAP 4-SLICE EXECUTION */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={killSwitchTripped || activeLivePrice <= 0}
                onClick={() => {
                  const reboundPct = forexContext ? 0.08 : 0.25;
                  const trig = Number((activeLivePrice * (1 + reboundPct / 100)).toFixed(activePriceDigits));
                  const tb: TrailingBuyOrder = {
                    id: `tb_${Date.now().toString(36)}`,
                    pair: activePairSymbol,
                    stakeUsd: sizingInfo.recommendedStakeUsd,
                    reboundPct,
                    lowestPrice: activeLivePrice,
                    triggerPrice: trig,
                    createdAt: Date.now(),
                    expiresAt: Date.now() + 30 * 60_000,
                  };
                  setTrailingBuys((prev) => [tb, ...prev.slice(0, 4)]);
                  addLog({
                    type: 'info',
                    title: `Trailing Buy Armed (${activePairSymbol})`,
                    detail: `Tracking dip from ${activeLivePrice.toFixed(activePriceDigits)} · auto-buys on +${reboundPct}% bounce (Trig ${trig}).`,
                  });
                  pushToast(`Trailing Buy armed (+${reboundPct}% dip rebound)`, 'success');
                }}
                className="h-7 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-amber-200 hover:border-amber-400/50 whitespace-nowrap"
              >
                Trailing Buy (+{forexContext ? '0.08' : '0.25'}% Dip)
              </button>
              <button
                type="button"
                disabled={twapRunning || killSwitchTripped || (tradingMode === 'live' && availableStakeUsd < 10)}
                onClick={async () => {
                  const plan = buildTwapPlan(sizingInfo.recommendedStakeUsd, 4, 15);
                  setTwapRunning(true);
                  addLog({
                    type: 'info',
                    title: `TWAP 4-Slice Started (${activePairSymbol})`,
                    detail: `$${plan.totalUsd} split into ${plan.slices} slices (~$${plan.perSliceUsd}/slice) to save ~${plan.estimatedSlippageSavingsBps} bps slippage.`,
                  });
                  pushToast(`TWAP executing ${plan.slices} smart slices`, 'info');
                  try {
                    for (let i = 1; i <= plan.slices; i++) {
                      await executeBotOrder('buy', `TWAP Slice ${i}/${plan.slices}`, undefined, { bypassLimitQueue: true });
                      if (i < plan.slices) {
                        await new Promise((r) => window.setTimeout(r, 4000));
                      }
                    }
                  } finally {
                    setTwapRunning(false);
                  }
                }}
                className="h-7 rounded-lg bg-slate-100 dark:bg-white/[0.06] border border-slate-200 dark:border-white/10 text-[10px] font-bold text-slate-700 dark:text-cyan-300 hover:border-cyan-400/50 whitespace-nowrap disabled:opacity-45"
              >
                {twapRunning ? 'TWAP Slicing...' : 'TWAP 4-Slice Buy'}
              </button>
            </div>

            {trailingBuys.length > 0 && (
              <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/25 px-2.5 py-1.5 space-y-1 text-[10px] font-mono tabular-nums">
                {trailingBuys.map((tb) => (
                  <div key={tb.id} className="flex items-center justify-between gap-2">
                    <span className="text-cyan-700 dark:text-cyan-300 truncate">
                      Trail BUY {tb.pair} · Low {tb.lowestPrice.toFixed(activePriceDigits)} → Trig {tb.triggerPrice}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTrailingBuys((prev) => prev.filter((x) => x.id !== tb.id))}
                      className="text-rose-500 font-bold"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {!limits.allowWebResearch && (
          <button
            type="button"
            onClick={() => {
              setSelectedPlan('quarterly');
              setUnlockTab('buy');
              setShowUpgradeOverlay(true);
            }}
            className="w-full rounded-lg bg-amber-500/10 border border-amber-400/25 px-2.5 py-1.5 text-[10px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2 hover:bg-amber-500/15"
          >
            <span className="inline-flex items-center gap-1">
              <Brain className="w-3 h-3 text-amber-500 shrink-0" />
              <span>Unlock Live Global News Research &amp; Auto-Investor DCA</span>
            </span>
            <span className="font-bold shrink-0">Upgrade →</span>
          </button>
        )}
      </div>

      {analysisError && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-500">
          {analysisError}
        </div>
      )}

      {/* PENDING SMART LIMIT PULLBACK ORDERS */}
      {pendingLimits.length > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-1.5 text-xs tabular-nums">
          <div className="font-bold text-amber-800 dark:text-amber-200 flex items-center justify-between">
            <span>Pending Smart Limit Pullbacks ({pendingLimits.length})</span>
            <button
              type="button"
              onClick={() => setPendingLimits([])}
              className="text-[10px] text-rose-500 hover:underline font-bold"
            >
              Cancel All
            </button>
          </div>
          {pendingLimits.map((lim) => (
            <div
              key={lim.id}
              className="flex items-center justify-between gap-2 font-mono text-[10px] pt-1 border-t border-amber-500/20"
            >
              <span className="truncate">
                <strong className={lim.side === 'buy' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                  {lim.side.toUpperCase()}
                </strong>{' '}
                {lim.pair} @ {lim.limitPrice} (${lim.stakeUsd})
              </span>
              <button
                type="button"
                onClick={() => setPendingLimits((prev) => prev.filter((o) => o.id !== lim.id))}
                className="text-rose-500 hover:text-rose-400 shrink-0"
                title="Cancel Limit Order"
              >
                <XCircle className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ACTIVE ISOLATED PAPER POSITIONS (LIVE MULTI-PAIR TP1/TP2/TRAILING/SL) */}
      {paperPositions.length > 0 && (() => {
        const enrichedPaper = paperPositions.map((pos) => {
          const { price: mark, isLive } = getPaperMarkPrice(pos.pair, pos.entryPrice);
          const rawMove =
            pos.side === 'buy'
              ? (mark - pos.entryPrice) / Math.max(1e-9, pos.entryPrice)
              : (pos.entryPrice - mark) / Math.max(1e-9, pos.entryPrice);
          const livePnl = pos.stakeUsd * pos.remainingFraction * pos.leverage * rawMove;
          return { pos, mark, isLive, livePnl };
        });
        const totalFloatingPnl = enrichedPaper.reduce((sum, item) => sum + item.livePnl, 0);

        return (
          <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 p-3 space-y-2 text-xs tabular-nums">
            <div className="font-bold text-sky-700 dark:text-sky-300 flex items-center justify-between gap-2">
              <span>Active Paper Positions ($0 Risk · {paperPositions.length})</span>
              <span
                className={`font-mono text-[11px] font-bold ${
                  totalFloatingPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                }`}
              >
                Net {totalFloatingPnl >= 0 ? '+' : ''}${totalFloatingPnl.toFixed(2)}
              </span>
            </div>

            {/* PHASE 7: 1-CLICK BULK POSITION CONTROLS */}
            <div className="grid grid-cols-3 gap-1.5 text-[10px]">
              <button
                type="button"
                onClick={() => {
                  let movedCount = 0;
                  setPaperPositions((prev) =>
                    prev.map((p) => {
                      const mark = getPaperMarkPrice(p.pair, p.entryPrice).price;
                      const inProfit = p.side === 'buy' ? mark > p.entryPrice : mark < p.entryPrice;
                      if (!inProfit) return p;
                      movedCount += 1;
                      const bePx = p.side === 'buy' ? p.entryPrice * 1.0004 : p.entryPrice * 0.9996;
                      return {
                        ...p,
                        breakevenLocked: true,
                        stopLossPrice: Number(bePx.toFixed(p.digits || 4)),
                      };
                    })
                  );
                  pushToast(
                    movedCount > 0
                      ? `Moved ${movedCount} profitable position(s) SL to Breakeven ($0 Risk)`
                      : 'No positions currently in profit to lock at Breakeven',
                    movedCount > 0 ? 'success' : 'info'
                  );
                }}
                className="h-7 px-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold whitespace-nowrap hover:bg-emerald-500/25"
              >
                All to BE ($0)
              </button>
              <button
                type="button"
                onClick={() => {
                  const winners = enrichedPaper.filter((item) => item.livePnl > 0);
                  if (winners.length === 0) {
                    pushToast('No profitable Paper positions open right now', 'info');
                    return;
                  }
                  winners.forEach(({ pos, mark }) =>
                    closePaperPosition(pos, mark, 'BULK_TAKE_PROFIT', 1)
                  );
                  pushToast(`Harvested ${winners.length} winning position(s)`, 'success');
                }}
                className="h-7 px-2 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-700 dark:text-sky-300 font-bold whitespace-nowrap hover:bg-sky-500/25"
              >
                Close Profitable
              </button>
              <button
                type="button"
                onClick={() => {
                  enrichedPaper.forEach(({ pos, mark }) =>
                    closePaperPosition(pos, mark, 'BULK_CLOSE_ALL', 1)
                  );
                  pushToast(`Closed all ${enrichedPaper.length} Paper positions`, 'info');
                }}
                className="h-7 px-2 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 font-bold whitespace-nowrap hover:bg-rose-500/25"
              >
                Close All
              </button>
            </div>

            {enrichedPaper.map(({ pos, mark, isLive, livePnl }) => (
              <div
                key={pos.id}
                className="rounded-lg bg-white/80 dark:bg-[#0B0915]/80 border border-sky-500/20 p-2 space-y-1 font-mono text-[10px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#18122B] dark:text-white truncate">
                    {pos.side.toUpperCase()} {pos.pair} ({Math.round(pos.remainingFraction * 100)}%)
                    {pos.tp1Hit ? ' · TP1+BE' : pos.breakevenLocked ? ' · BE' : ''}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={livePnl >= 0 ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                      {livePnl >= 0 ? '+' : ''}${livePnl.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const flippedSide: 'buy' | 'sell' = pos.side === 'buy' ? 'sell' : 'buy';
                        closePaperPosition(pos, mark, 'INSTANT_POSITION_FLIP', 1);
                        const slDist = Math.abs(pos.entryPrice - pos.stopLossPrice) || mark * 0.012;
                        const tpDist = Math.abs(pos.tp2Price - pos.entryPrice) || mark * 0.025;
                        const d = pos.digits || 4;
                        const nextSl = flippedSide === 'buy' ? mark - slDist : mark + slDist;
                        const nextTp2 = flippedSide === 'buy' ? mark + tpDist : mark - tpDist;
                        const nextTp1 = flippedSide === 'buy' ? mark + tpDist * 0.5 : mark - tpDist * 0.5;
                        const flipped: PaperPosition = {
                          ...pos,
                          id: `flip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                          side: flippedSide,
                          entryPrice: Number(mark.toFixed(d)),
                          expectedEntryPrice: Number(mark.toFixed(d)),
                          remainingFraction: 1,
                          stopLossPrice: Number(nextSl.toFixed(d)),
                          tp1Price: Number(nextTp1.toFixed(d)),
                          tp2Price: Number(nextTp2.toFixed(d)),
                          tp1Hit: false,
                          breakevenLocked: false,
                          peakPrice: Number(mark.toFixed(d)),
                          openedAt: Date.now(),
                        };
                        setPaperPositions((prev) => [flipped, ...prev]);
                        triggerBotAlert(
                          'entry',
                          `Flipped ${pos.pair} to ${flippedSide.toUpperCase()}`,
                          `Re-entered @ ${flipped.entryPrice} · SL ${flipped.stopLossPrice}`
                        );
                        pushToast(`Flipped ${pos.pair} → ${flippedSide.toUpperCase()} @ ${flipped.entryPrice}`, 'success');
                      }}
                      className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold inline-flex items-center gap-0.5"
                      title="Close & immediately reverse side at live market price"
                    >
                      <Repeat className="w-2.5 h-2.5" />
                      <span>Flip</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => closePaperPosition(pos, mark, 'MANUAL_PAPER_CLOSE', 1)}
                      className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-500 font-bold"
                    >
                      Close
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap justify-between gap-1 text-slate-600 dark:text-slate-400">
                  <span>
                    In {pos.entryPrice} ·{' '}
                    <strong className={isLive ? 'text-sky-600 dark:text-sky-300' : 'text-slate-400'}>
                      Now {Number(mark.toFixed(pos.digits || 4))}
                    </strong>
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    TP1 {pos.tp1Price} · TP2 {pos.tp2Price}
                  </span>
                  <span className={pos.breakevenLocked ? 'text-emerald-400' : 'text-rose-500'}>
                    SL {pos.stopLossPrice}
                  </span>
                </div>
              </div>
            ))}
          </div>
        );
      })()}

      {/* ACTIVE LIVE POSITION PROTECTION CARD */}
      {openPosition && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-1.5 text-xs tabular-nums">
          <div className="flex items-center justify-between font-bold text-emerald-700 dark:text-emerald-300">
            <span>
              Active Live Position · {openPosition.pair}
              {openPosition.tp1Hit && ' · TP1 Taken'}
              {openPosition.breakevenLocked && ' · Breakeven SL Locked'}
            </span>
            <button
              type="button"
              disabled={executingAuto}
              onClick={() => void executeBotOrder('sell', 'Manual Close', openPosition.amountBase)}
              className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-500 text-[11px] font-bold"
            >
              Close Now
            </button>
          </div>
          <div className="flex flex-wrap justify-between gap-1 font-mono text-[11px]">
            <span>Entry: {formatTokenPrice(openPosition.entryPriceUsd, currency, fxRates)}</span>
            {openPosition.tp1PriceUsd && (
              <span className="text-emerald-500">
                TP1: {formatTokenPrice(openPosition.tp1PriceUsd, currency, fxRates)}
              </span>
            )}
            <span className="text-emerald-500">
              TP2: {formatTokenPrice(openPosition.takeProfitUsd, currency, fxRates)}
            </span>
            <span className={openPosition.breakevenLocked ? 'text-emerald-400' : 'text-rose-500'}>
              SL: {formatTokenPrice(openPosition.stopLossUsd, currency, fxRates)}
            </span>
          </div>
        </div>
      )}

      {/* LIVE AI SIGNAL + SAFETY SHIELD VERDICT */}
      {sig && analysis && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/20 p-3.5 space-y-3 text-xs">
          {analysis.safetyShield && (
            <div
              className={`rounded-lg px-2.5 py-2 border text-[11px] flex items-start justify-between gap-2 ${
                analysis.safetyShield.lossRiskLevel === 'SAFE_PROFIT_ZONE' &&
                !analysis.safetyShield.blockedBySafetyShield
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
              }`}
            >
              <div className="space-y-0.5">
                <div className="font-bold">
                  {analysis.safetyShield.lossRiskLevel === 'SAFE_PROFIT_ZONE' &&
                  !analysis.safetyShield.blockedBySafetyShield
                    ? 'SAFE PROFIT ZONE DETECTED'
                    : 'CAUTION / MIXED STRUCTURE — WAITING FOR CLEAR ENTRY'}
                </div>
                {analysis.safetyShield.safetyBlockReason && (
                  <div className="text-[10px] opacity-90">{analysis.safetyShield.safetyBlockReason}</div>
                )}
              </div>
              <span className="font-mono font-bold shrink-0">
                {analysis.safetyShield.safetyScore}/100
              </span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {sigIsBull ? (
                <TrendingUp className="w-4 h-4 text-emerald-500" />
              ) : sigIsBear ? (
                <TrendingDown className="w-4 h-4 text-rose-500" />
              ) : (
                <Activity className="w-4 h-4 text-amber-500" />
              )}
              <div>
                <div
                  className={`text-sm font-mono font-bold ${
                    sigIsBull
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : sigIsBear
                      ? 'text-rose-500'
                      : 'text-amber-600 dark:text-amber-300'
                  }`}
                >
                  {sig.action.replace('_', ' ')} ·{' '}
                  {sig.direction === 'BULLISH_HIGH'
                    ? 'HIGH'
                    : sig.direction === 'BEARISH_LOW'
                    ? 'LOW'
                    : 'RANGE'}
                </div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {sig.strategyMode} · R:R 1:{sig.riskRewardRatio.toFixed(1)}
                </div>
              </div>
            </div>

            <div className="text-right font-mono tabular-nums">
              <div className="text-sm font-bold text-[#18122B] dark:text-amber-200">
                {sig.confidence}%
              </div>
              <div className="text-[10px] text-slate-500">AI Confidence</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-center font-mono tabular-nums">
            <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-amber-900/10 dark:border-white/8">
              <div className="text-[10px] text-slate-400">
                {sig.limitEntryPriceUsd ? 'Entry / Smart Limit' : 'Entry'}
              </div>
              <div className="text-[11px] font-bold text-[#18122B] dark:text-white">
                {forexContext
                  ? formatForexRate(sig.entryPriceUsd, forexContext.pair.digits)
                  : formatTokenPrice(sig.entryPriceUsd, currency, fxRates)}
                {sig.limitEntryPriceUsd ? (
                  <span className="block text-[9px] text-amber-600 dark:text-amber-300">
                    Limit{' '}
                    {forexContext
                      ? formatForexRate(sig.limitEntryPriceUsd, forexContext.pair.digits)
                      : formatTokenPrice(sig.limitEntryPriceUsd, currency, fxRates)}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-rose-500/20">
              <div className="text-[10px] text-rose-500">Stop Loss</div>
              <div className="text-[11px] font-bold text-rose-500">
                {forexContext
                  ? formatForexRate(sig.stopLossUsd, forexContext.pair.digits)
                  : formatTokenPrice(sig.stopLossUsd, currency, fxRates)}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-emerald-500/20">
              <div className="text-[10px] text-emerald-500">TP1 (50% + BE)</div>
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                {forexContext
                  ? formatForexRate(sig.tp1PriceUsd || sig.takeProfitUsd, forexContext.pair.digits)
                  : formatTokenPrice(sig.tp1PriceUsd || sig.takeProfitUsd, currency, fxRates)}
              </div>
            </div>
            <div className="rounded-lg bg-white dark:bg-[#0B0915] p-2 border border-emerald-500/25">
              <div className="text-[10px] text-emerald-500">TP2 (Full Target)</div>
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                {forexContext
                  ? formatForexRate(sig.tp2PriceUsd || sig.takeProfitUsd, forexContext.pair.digits)
                  : formatTokenPrice(sig.tp2PriceUsd || sig.takeProfitUsd, currency, fxRates)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400 pt-1 border-t border-amber-900/8 dark:border-white/8 tabular-nums">
            <span>Regime: <strong className="text-[#18122B] dark:text-amber-200">{analysis.quant.marketRegime?.replace(/_/g, ' ') || 'SCAN'}</strong></span>
            <span>ADX {analysis.quant.adx14 ?? '--'}</span>
            <span>Chop {analysis.quant.choppiness14 ?? '--'}</span>
            <span>RSI {analysis.quant.rsi14}</span>
            <span>ATR {analysis.quant.atrPct}%</span>
            {typeof analysis.latencyMs === 'number' && (
              <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                {analysis.latencyMs}ms · {analysis.engineUsed === 'fast_quant' ? 'Fast Quant' : analysis.engineUsed === 'quant_fallback' ? 'Fallback' : 'Hybrid AI'}
              </span>
            )}
          </div>

          {sig.technicalConfluence.length > 0 && (
            <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
              {sig.technicalConfluence.slice(0, 4).map((item, idx) => (
                <li key={idx} className="flex items-start gap-1.5">
                  <CheckCircle2 className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}

          {sig.researchSummary && (
            <div className="rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-white/8 p-2.5 space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-amber-700 dark:text-amber-300 font-bold">
                Live Market Research Brief
              </div>
              <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
                {sig.researchSummary}
              </p>
              {sig.keyRisks && (
                <p className="text-[10px] text-amber-700 dark:text-amber-300/85 flex items-start gap-1">
                  <ShieldAlert className="w-3 h-3 shrink-0 mt-0.5" />
                  <span>{sig.keyRisks}</span>
                </p>
              )}
              {analysis.sources.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {analysis.sources.slice(0, 3).map((src, i) => (
                    <a
                      key={i}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-0.5 truncate max-w-[160px]"
                    >
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}

          {(sigIsBull || sigIsBear) && (
            <button
              type="button"
              disabled={executingAuto || killSwitchTripped}
              onClick={() =>
                void executeBotOrder(
                  sigIsBull ? 'buy' : 'sell',
                  `Verified ${sig.action} (${sig.confidence}%)`,
                  undefined,
                  {
                    stopLossUsd: sig.stopLossUsd,
                    takeProfitUsd: sig.takeProfitUsd,
                    tp1PriceUsd: sig.tp1PriceUsd,
                    tp2PriceUsd: sig.tp2PriceUsd,
                    limitEntryPriceUsd: sig.limitEntryPriceUsd,
                    regime: analysis.quant.marketRegime,
                  }
                )
              }
              className="w-full h-10 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-45"
            >
              {executingAuto ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>
                {tradingMode === 'paper'
                  ? `Execute Paper ${sigIsBull ? 'BUY' : 'SELL'} ${activePairSymbol}`
                  : `Execute ${sigIsBull ? `BUY ${baseToken.symbol}` : `SELL ${baseToken.symbol}`} Live Now`}
              </span>
            </button>
          )}
        </div>
      )}

      {/* LIVE AUTONOMOUS EXECUTION AUDIT LOG */}
      {logs.length > 0 && (
        <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-3 space-y-2 max-h-40 overflow-y-auto">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 font-bold">
            Ahraxhy Execution Log
          </div>
          <div className="space-y-1.5">
            {logs.slice(0, 8).map((entry) => (
              <div key={entry.id} className="text-[11px] leading-snug border-l-2 border-amber-500/40 pl-2">
                <div className="flex items-center justify-between gap-2 font-semibold text-[#18122B] dark:text-amber-100">
                  <span className="truncate">{entry.title}</span>
                  <span className="font-mono text-[10px] text-slate-400 shrink-0">
                    {new Date(entry.time).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">{entry.detail}</div>
                {entry.txHash && entry.chainId && (
                  <a
                    href={getExplorerTxUrl(entry.chainId, entry.txHash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] font-mono text-amber-600 dark:text-amber-300 hover:underline inline-flex items-center gap-0.5"
                  >
                    <span>{shortenAddress(entry.txHash, 6, 4)}</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                )}
                {entry.receiptRef && (
                  <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                    Receipt: {entry.receiptRef}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
        </div>
      )}
    </div>
  );
}
