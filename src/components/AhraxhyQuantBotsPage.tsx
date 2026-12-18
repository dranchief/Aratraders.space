import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowUpRight,
  BarChart3,
  Bot,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { getFirebaseAuthHeaders } from '../lib/firebase';
import { TradingChart, type ChartMode, type OhlcvCandle } from './TradingChart';
import { AhraxhyInstitutionalDesk } from './AhraxhyInstitutionalDesk';

type QuantWorkspaceTab = 'terminal' | 'live_connect' | 'mt4_mt5' | 'onchain' | 'strategies' | 'admin' | 'institutional';
type QuantMarketType = 'forex' | 'onchain';
type QuantExecutionMode = 'demo' | 'paper' | 'manual_approval' | 'auto_paper' | 'live';

interface QuantStrategySpec {
  id: string;
  name: string;
  category: 'forex' | 'onchain' | 'multi';
  enabled: boolean;
  riskWeightPct: number;
  suitableRegimes: string[];
  entrySummary: string;
  exitSummary: string;
  maxRiskPerTradePct: number;
  minRewardRisk: number;
  lastValidatedAt: number | null;
  lastOosWinRatePct: number | null;
  lastOosProfitFactor: number | null;
  liveEligible: boolean;
}

interface UnifiedRiskConfig {
  riskPerTradePct: number;
  maxDailyLossPct: number;
  maxPortfolioDrawdownPct: number;
  maxOpenPositions: number;
  maxCorrelatedExposure: number;
  maxLeverage: number;
  maxSpreadBps: number;
  maxSlippageBps: number;
  minRewardRisk: number;
  duplicateCooldownSec: number;
  requireHardStopLoss: boolean;
  forbidMartingaleGrid: boolean;
}

interface ConnectedEaTerminal {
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

interface QuantProposal {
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
  regime: string;
  explanation: string[];
  riskApproved: boolean;
  riskChecks: Array<{ rule: string; passed: boolean; detail: string }>;
  status: string;
}

interface QuantPosition {
  id: string;
  market: QuantMarketType;
  venue: string;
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
  mode: string;
  status: 'OPEN' | 'CLOSED';
  openedAt: number;
  closedAt?: number;
  externalOrderId?: string;
  breakevenLocked?: boolean;
  trailingSlActive?: boolean;
}

interface PublicLiveConnector {
  id: string;
  venue: 'oanda' | 'binance' | 'bybit';
  label: string;
  testnet: boolean;
  accountId?: string;
  maskedKey: string;
  enabled: boolean;
  status: 'connected' | 'verified' | 'error';
  lastBalanceUsd: number | null;
  lastTestedAt: number | null;
  lastMessage: string;
  createdAt: number;
  source: 'vault' | 'env';
}

interface PendingEaOrder {
  dispatchId: string;
  symbol: string;
  action: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskPct: number;
  strategyName: string;
  confidenceScore: number;
  status: 'QUEUED' | 'DELIVERED_TO_EA' | 'FILLED_ON_MT' | 'EXPIRED';
  createdAt: number;
  brokerTicket?: string;
}

interface PendingDexSwapTicket {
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
  createdAt: number;
}

interface QuantAuditEntry {
  id: string;
  timestamp: number;
  severity: 'info' | 'warn' | 'critical';
  category: string;
  symbol?: string;
  summary: string;
  detail?: string;
}

interface QuantOverviewResponse {
  ok: boolean;
  systemName: string;
  modelVersion: string;
  modelValidated: boolean;
  driftStatus: string;
  bridgeSecretConfigured: boolean;
  engines: {
    forexEnabled: boolean;
    onchainEnabled: boolean;
    liveTradingEnabled: boolean;
    autonomousBotRunning?: boolean;
    autoScansCompleted?: number;
    lastAutoScanAt?: number | null;
    executionMode: QuantExecutionMode;
    killSwitchActive: boolean;
    killSwitchReason: string;
  };
  portfolio: {
    totalBalanceUsd: number;
    forexEquityUsd: number;
    onchainPortfolioUsd: number;
    unrealizedPnlUsd: number;
    realizedPnlUsd: number;
    dailyPnlUsd: number;
    winRatePct: number;
    profitFactor: number;
    maxDrawdownPct: number;
    closedTradesCount: number;
    openPositionsCount: number;
  };
  riskConfig: UnifiedRiskConfig;
  strategies: QuantStrategySpec[];
  connectedTerminals: ConnectedEaTerminal[];
  liveConnectors?: PublicLiveConnector[];
  pendingEaOrders?: PendingEaOrder[];
  pendingDexTickets?: PendingDexSwapTicket[];
  openPositions: QuantPosition[];
  closedPositions: QuantPosition[];
  proposals: QuantProposal[];
  auditLogs: QuantAuditEntry[];
  supportedForexSymbols: Array<{ code: string; display: string; digits: number; corrGroup: string }>;
  supportedCryptoSymbols: Array<{ code: string; display: string; digits: number; corrGroup: string }>;
  supportedOnChainNetworks: Array<{ key: string; name: string }>;
}

interface QuantAnalyzeResponse {
  ok: boolean;
  market: QuantMarketType;
  symbol: string;
  interval: string;
  digits: number;
  candles: OhlcvCandle[];
  metrics: {
    price: number;
    ema9: number;
    ema20: number;
    ema50: number;
    ema200: number;
    rsi14: number;
    atr14: number;
    atrPct: number;
    zScore: number;
    ewmaVolPct: number;
    regime: string;
    spreadBps: number;
    slippageBps: number;
    totalCostBps: number;
  };
  proposal: QuantProposal;
}

interface BacktestReport {
  barsEvaluated: number;
  inSample: {
    trades: number;
    winRatePct: number;
    profitFactor: number;
    netReturnPct: number;
    maxDrawdownPct: number;
    sharpeRatio: number;
  };
  outOfSample: {
    trades: number;
    winRatePct: number;
    profitFactor: number;
    netReturnPct: number;
    maxDrawdownPct: number;
    sharpeRatio: number;
  };
  monteCarlo: {
    simulations: number;
    medianReturnPct: number;
    p95MaxDrawdownPct: number;
    ruinProbability15Pct: number;
  };
  validationVerdict: string;
}

interface OnChainScanResult {
  chain: string;
  chainKey: string;
  token: {
    address: string;
    name: string;
    symbol: string;
    priceUsd: number;
    change24hPct: number;
    liquidityUsd: number;
    volume24hUsd: number;
    dexUrl: string;
  };
  pools: Array<{
    dexId: string;
    pairAddress: string;
    quoteSymbol: string;
    priceUsd: number;
    liquidityUsd: number;
    volume24hUsd: number;
  }>;
  arbitrage: {
    grossSpreadPct: number;
    estimatedNetPct: number;
    viable: boolean;
    route: string;
  };
  overallVerdict: string;
  securityNotice: string;
  securityChecks: Array<{ factor: string; status: 'PASS' | 'WARN' | 'FAIL' | 'UNKNOWN'; detail: string }>;
}

const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;

const QUICK_ONCHAIN_TOKENS: Record<string, Array<{ label: string; query: string }>> = {
  base: [
    { label: 'AERO', query: '0x940181a94a35a4569e4529a3cdfb74e38fd98631' },
    { label: 'DEGEN', query: '0x4ed4e862860bed51a9570b96d89af5e1b0efefed' },
    { label: 'WETH', query: '0x4200000000000000000000000000000000000006' },
  ],
  ethereum: [
    { label: 'PEPE', query: '0x6982508145454ce325ddbe47a25d4ec3d2311933' },
    { label: 'LINK', query: '0x514910771af9ca656af840dff83e8264ecf986ca' },
    { label: 'UNI', query: '0x1f9840a85d5af5bf1d1762f925bdaddc4201f984' },
  ],
  arbitrum: [
    { label: 'ARB', query: '0x912ce59144191c1204e64559fe8253a0e49e6548' },
    { label: 'GMX', query: '0xfc5a1a6eb076a2c7ad06ed22c90d7e710e35ad0a' },
  ],
  bsc: [
    { label: 'CAKE', query: '0x0e09fabb73bd3ade0a17ecc321fd13a19e81ce82' },
    { label: 'WBNB', query: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c' },
  ],
  polygon: [
    { label: 'POL', query: '0x0d500b1d8e8ef31e21c99d1db9a6444d3adf1270' },
    { label: 'QUICK', query: '0xb5c064f955d8e7f38fe0460c556a72987494ee17' },
  ],
  solana: [
    { label: 'BONK', query: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263' },
    { label: 'JUP', query: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN' },
  ],
};

export const AhraxhyQuantBotsPage: React.FC = () => {
  const { activeWallet, pushToast, setActiveTab } = useWallet();

  const [tab, setTab] = useState<QuantWorkspaceTab>('terminal');
  const [overview, setOverview] = useState<QuantOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Live Chart & Quant Brain state
  const [market, setMarket] = useState<QuantMarketType>('forex');
  const [symbol, setSymbol] = useState<string>('XAUUSD');
  const [interval, setIntervalTf] = useState<string>('15m');
  const [chartMode, setChartMode] = useState<ChartMode>('candles');
  const [showEma, setShowEma] = useState(true);
  const [showBoll, setShowBoll] = useState(false);
  const [showRsi, setShowRsi] = useState(true);
  const [expandedChart, setExpandedChart] = useState(false);
  const [analysis, setAnalysis] = useState<QuantAnalyzeResponse | null>(null);
  const [loadingAnalysis, setLoadingAnalysis] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [executingProposal, setExecutingProposal] = useState(false);
  const [pendingLiveConfirm, setPendingLiveConfirm] = useState(false);
  const [scanningDaemon, setScanningDaemon] = useState(false);

  // Live Broker & Exchange Connector Form state
  const [connVenue, setConnVenue] = useState<'oanda' | 'binance' | 'bybit'>('oanda');
  const [connLabel, setConnLabel] = useState('');
  const [connApiKey, setConnApiKey] = useState('');
  const [connApiSecret, setConnApiSecret] = useState('');
  const [connAccountId, setConnAccountId] = useState('');
  const [connTestnet, setConnTestnet] = useState(false);
  const [savingConnector, setSavingConnector] = useState(false);
  const [dexTxHashInputs, setDexTxHashInputs] = useState<Record<string, string>>({});

  // On-Chain DEX Scanner state
  const [scanChain, setScanChain] = useState<string>('base');
  const [scanQuery, setScanQuery] = useState<string>('0x940181a94a35a4569e4529a3cdfb74e38fd98631');
  const [scanResult, setScanResult] = useState<OnChainScanResult | null>(null);
  const [scanningOnChain, setScanningOnChain] = useState(false);
  const [scanError, setScanError] = useState('');

  // Walk-Forward Backtest state
  const [btStrategyId, setBtStrategyId] = useState<string>('ai_trend_following');
  const [btInterval, setBtInterval] = useState<string>('1h');
  const [btReport, setBtReport] = useState<BacktestReport | null>(null);
  const [runningBt, setRunningBt] = useState(false);
  const [btError, setBtError] = useState('');

  // Admin Risk Form state
  const [riskDraft, setRiskDraft] = useState<Partial<UnifiedRiskConfig>>({});
  const [confirmRiskIncrease, setConfirmRiskIncrease] = useState(false);
  const [confirmLiveUnlock, setConfirmLiveUnlock] = useState(false);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [auditFilter, setAuditFilter] = useState<string>('ALL');

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const resp = await fetch('/api/quant/overview', { cache: 'no-store' });
      if (!resp.ok) throw new Error('Unable to load AHRAXHY QUANT AI overview.');
      const data = (await resp.json()) as QuantOverviewResponse;
      setOverview(data);
      setRiskDraft(data.riskConfig);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load Quant overview', 'error');
    } finally {
      setLoadingOverview(false);
    }
  }, [pushToast]);

  const fetchAnalysis = useCallback(
    async (targetMarket: QuantMarketType, targetSym: string, targetTf: string) => {
      setLoadingAnalysis(true);
      setAnalysisError('');
      try {
        const resp = await fetch(
          `/api/quant/analyze?market=${encodeURIComponent(targetMarket)}&symbol=${encodeURIComponent(targetSym)}&interval=${encodeURIComponent(targetTf)}`,
          { cache: 'no-store' }
        );
        const data = (await resp.json()) as QuantAnalyzeResponse & { error?: string };
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || `Could not fetch live candles for ${targetSym}.`);
        }
        setAnalysis(data);
      } catch (err) {
        setAnalysisError(err instanceof Error ? err.message : 'Live market feed error.');
      } finally {
        setLoadingAnalysis(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    fetchAnalysis(market, symbol, interval);
  }, [market, symbol, interval, fetchAnalysis]);

  // Auto-refresh live chart & Quant Brain every 18s when on Terminal tab
  useEffect(() => {
    if (tab !== 'terminal') return;
    const id = window.setInterval(() => {
      fetchAnalysis(market, symbol, interval);
    }, 18_000);
    return () => window.clearInterval(id);
  }, [tab, market, symbol, interval, fetchAnalysis]);

  const handleSwitchMarket = (next: QuantMarketType) => {
    setMarket(next);
    setSymbol(next === 'forex' ? 'XAUUSD' : 'BTCUSDT');
  };

  const handleExecuteProposal = async (manualApprove = false) => {
    if (executingProposal) return;
    setExecutingProposal(true);
    try {
      const headers = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const resp = await fetch('/api/quant/proposals/execute', {
        method: 'POST',
        headers,
        body: JSON.stringify({ market, symbol, timeframe: interval, manualApprove }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        executed?: boolean;
        message?: string;
        error?: string;
      };
      if (!resp.ok || !data.ok) {
        pushToast(data.error || 'Unified Risk Engine blocked this proposal.', 'error');
      } else if (data.executed) {
        pushToast(`Order approved by Unified Risk Engine & executed for ${symbol}.`, 'success');
      } else {
        pushToast(data.message || 'No trade executed (market conditions unsuitable).', 'info');
      }
      await Promise.all([fetchOverview(), fetchAnalysis(market, symbol, interval)]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Execution request failed.', 'error');
    } finally {
      setExecutingProposal(false);
    }
  };

  const handleClosePosition = async (posId: string) => {
    try {
      const headers = await getFirebaseAuthHeaders();
      const resp = await fetch(`/api/quant/positions/${encodeURIComponent(posId)}/close`, {
        method: 'POST',
        headers,
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Could not close position.');
      pushToast('Position closed at live mark price.', 'success');
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Close failed.', 'error');
    }
  };

  const handleRunBacktest = async (overrideStratId?: string) => {
    const strat = overrideStratId || btStrategyId;
    setBtStrategyId(strat);
    setRunningBt(true);
    setBtError('');
    try {
      const resp = await fetch('/api/quant/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ market, symbol, interval: btInterval, strategyId: strat }),
      });
      const data = (await resp.json()) as { ok?: boolean; report?: BacktestReport; error?: string };
      if (!resp.ok || !data.ok || !data.report) {
        throw new Error(data.error || 'Walk-forward backtest failed.');
      }
      setBtReport(data.report);
      pushToast(`Walk-Forward & Monte Carlo complete for ${symbol} (${btInterval}).`, 'success');
      await fetchOverview();
    } catch (err) {
      setBtError(err instanceof Error ? err.message : 'Backtest failed.');
    } finally {
      setRunningBt(false);
    }
  };

  const handleScanOnChain = async (overrideChain?: string, overrideQuery?: string) => {
    const ch = overrideChain || scanChain;
    const q = (overrideQuery ?? scanQuery).trim();
    if (!q) return;
    setScanChain(ch);
    setScanQuery(q);
    setScanningOnChain(true);
    setScanError('');
    try {
      const resp = await fetch(
        `/api/quant/onchain/scan?chain=${encodeURIComponent(ch)}&query=${encodeURIComponent(q)}`,
        { cache: 'no-store' }
      );
      const data = (await resp.json()) as { ok?: boolean; scan?: OnChainScanResult; error?: string };
      if (!resp.ok || !data.ok || !data.scan) {
        throw new Error(data.error || 'On-chain token scan failed.');
      }
      setScanResult(data.scan);
      await fetchOverview();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'On-chain scan error.');
    } finally {
      setScanningOnChain(false);
    }
  };

  const handleAdminMutation = async (payload: Record<string, unknown>, successMsg: string) => {
    setSavingAdmin(true);
    try {
      const headers = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const resp = await fetch('/api/quant/admin/config', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Admin update rejected.');
      pushToast(successMsg, 'success');
      setConfirmRiskIncrease(false);
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Admin update failed.', 'error');
    } finally {
      setSavingAdmin(false);
    }
  };

  const isLiveMode = Boolean(overview?.engines.liveTradingEnabled && overview?.engines.executionMode === 'live');

  const handleSelectDemoMode = async () => {
    setPendingLiveConfirm(false);
    await handleAdminMutation(
      { liveTradingEnabled: false, executionMode: 'demo' },
      'Bot imewekwa kwenye DEMO Mode (Salama — hakuna pesa halisi inayotumika).'
    );
  };

  const handleConfirmLiveMode = async () => {
    setPendingLiveConfirm(false);
    await handleAdminMutation(
      { liveTradingEnabled: true, confirmLiveUnlock: true, executionMode: 'live', autonomousBotRunning: true },
      'LIVE Trading imewashwa! Bot zote zimeunganishwa na LIVE Router chini ya Unified Risk Engine.'
    );
  };

  const handleToggleAutoBot = async () => {
    const next = !(overview?.engines.autonomousBotRunning ?? true);
    await handleAdminMutation(
      { autonomousBotRunning: next },
      next ? 'Autonomous 24/7 Bot Coordinator imeanza kufanya kazi.' : 'Autonomous 24/7 Bot Coordinator imesimamishwa.'
    );
  };

  const handleManualDaemonScan = async () => {
    if (scanningDaemon) return;
    setScanningDaemon(true);
    try {
      const headers = await getFirebaseAuthHeaders();
      const resp = await fetch('/api/quant/daemon/scan-now', { method: 'POST', headers });
      const data = (await resp.json()) as { ok?: boolean; scanned?: string[]; dispatched?: number; closedByGuard?: number; error?: string };
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Scan failed');
      pushToast(
        `Scan imekamilika (${(data.scanned || []).join(', ') || '0 pairs'}) · Dispatched: ${data.dispatched ?? 0} · Auto-Closed: ${data.closedByGuard ?? 0}`,
        'success'
      );
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Scan error', 'error');
    } finally {
      setScanningDaemon(false);
    }
  };

  const handleSaveLiveConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingConnector) return;
    setSavingConnector(true);
    try {
      const headers = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const resp = await fetch('/api/quant/live/connectors', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          venue: connVenue,
          label: connLabel,
          apiKey: connApiKey,
          apiSecret: connApiSecret,
          accountId: connAccountId,
          testnet: connTestnet,
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; connector?: PublicLiveConnector; error?: string };
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Imeshindikana kuthibitisha akaunti ya live.');
      }
      pushToast(`Akaunti imeunganishwa: ${data.connector?.lastMessage || data.connector?.label}`, 'success');
      setConnApiKey('');
      setConnApiSecret('');
      setConnLabel('');
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Connection failed.', 'error');
    } finally {
      setSavingConnector(false);
    }
  };

  const handleRetestConnector = async (id: string) => {
    try {
      const headers = await getFirebaseAuthHeaders();
      const resp = await fetch(`/api/quant/live/connectors/${encodeURIComponent(id)}/test`, { method: 'POST', headers });
      const data = (await resp.json()) as { ok?: boolean; message?: string; error?: string };
      pushToast(data.message || data.error || (data.ok ? 'Connection OK' : 'Connection failed'), data.ok ? 'success' : 'error');
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Test error', 'error');
    }
  };

  const handleDeleteConnector = async (id: string) => {
    try {
      const headers = await getFirebaseAuthHeaders();
      const resp = await fetch(`/api/quant/live/connectors/${encodeURIComponent(id)}`, { method: 'DELETE', headers });
      if (!resp.ok) throw new Error('Delete failed');
      pushToast('Live connector imetolewa.', 'info');
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Delete error', 'error');
    }
  };

  const handleConfirmDexTx = async (ticketId: string) => {
    const txHash = (dexTxHashInputs[ticketId] || '').trim();
    if (!txHash) {
      pushToast('Weka TxHash ya muamala uliosaini kwenye SafeWallet.', 'error');
      return;
    }
    try {
      const headers = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const resp = await fetch('/api/quant/onchain/tx-report', {
        method: 'POST',
        headers,
        body: JSON.stringify({ ticketId, txHash }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Failed to record on-chain tx.');
      pushToast('On-Chain LIVE transaction imesajiliwa na kufuatiliwa na Risk Engine!', 'success');
      setDexTxHashInputs((prev) => ({ ...prev, [ticketId]: '' }));
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Tx report error', 'error');
    }
  };

  const handleToggleKillSwitch = async () => {
    const nextActive = !(overview?.engines.killSwitchActive ?? false);
    try {
      const headers = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const resp = await fetch('/api/quant/admin/kill-switch', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          active: nextActive,
          reason: nextActive ? 'Owner Emergency Trading Shutdown' : '',
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Kill-switch request failed.');
      pushToast(
        nextActive
          ? 'EMERGENCY KILL-SWITCH ACTIVATED — All trading engines paused & open broker orders cancelled.'
          : 'Kill-Switch cleared. Engines remain paused until re-enabled.',
        nextActive ? 'error' : 'info'
      );
      await fetchOverview();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Kill-switch error', 'error');
    }
  };

  const activeSymbols = useMemo(() => {
    if (market === 'forex') {
      return (
        overview?.supportedForexSymbols || [
          { code: 'XAUUSD', display: 'XAU/USD (Gold)', digits: 2, corrGroup: 'METALS' },
          { code: 'EURUSD', display: 'EUR/USD', digits: 5, corrGroup: 'USD_MAJOR' },
          { code: 'GBPUSD', display: 'GBP/USD', digits: 5, corrGroup: 'USD_MAJOR' },
          { code: 'USDJPY', display: 'USD/JPY', digits: 3, corrGroup: 'JPY_CROSS' },
          { code: 'USDCHF', display: 'USD/CHF', digits: 5, corrGroup: 'USD_MAJOR' },
          { code: 'AUDUSD', display: 'AUD/USD', digits: 5, corrGroup: 'COMMOD_FX' },
          { code: 'USDCAD', display: 'USD/CAD', digits: 5, corrGroup: 'COMMOD_FX' },
          { code: 'NZDUSD', display: 'NZD/USD', digits: 5, corrGroup: 'COMMOD_FX' },
          { code: 'XAGUSD', display: 'XAG/USD (Silver)', digits: 3, corrGroup: 'METALS' },
        ]
      );
    }
    return (
      overview?.supportedCryptoSymbols || [
        { code: 'BTCUSDT', display: 'BTC/USDT', digits: 2, corrGroup: 'CRYPTO_MAJ' },
        { code: 'ETHUSDT', display: 'ETH/USDT', digits: 2, corrGroup: 'CRYPTO_MAJ' },
        { code: 'SOLUSDT', display: 'SOL/USDT', digits: 2, corrGroup: 'CRYPTO_ALT' },
        { code: 'BNBUSDT', display: 'BNB/USDT', digits: 2, corrGroup: 'CRYPTO_ALT' },
        { code: 'ARBUSDT', display: 'ARB/USDT', digits: 4, corrGroup: 'CRYPTO_L2' },
        { code: 'POLUSDT', display: 'POL/USDT', digits: 4, corrGroup: 'CRYPTO_L2' },
      ]
    );
  }, [market, overview]);

  const chartSignalLevels = useMemo(() => {
    const openForSym = (overview?.openPositions || [])
      .filter((p) => p.symbol === symbol && p.status === 'OPEN')
      .map((p) => ({
        id: p.id,
        pair: p.symbol,
        side: (p.side === 'BUY' ? 'buy' : 'sell') as 'buy' | 'sell',
        mode: (p.mode === 'live' ? 'live' : 'paper') as 'live' | 'paper',
        entryPrice: p.entryPrice,
        tp2Price: p.takeProfit,
        stopLossPrice: p.stopLoss,
      }));
    const prop = analysis?.proposal;
    if (!prop || prop.action === 'NO_TRADE') {
      return openForSym.length > 0 ? { activeTradeLines: openForSym } : null;
    }
    return {
      entryUsd: prop.entryPrice,
      stopLossUsd: prop.stopLoss,
      takeProfitUsd: prop.takeProfit,
      action: prop.action,
      regime: prop.regime,
      activeTradeLines: openForSym,
    };
  }, [analysis, overview, symbol]);

  const filteredAuditLogs = useMemo(() => {
    const list = overview?.auditLogs || [];
    if (auditFilter === 'ALL') return list;
    return list.filter((l) => l.category === auditFilter);
  }, [overview, auditFilter]);

  const portfolio = overview?.portfolio;
  const engines = overview?.engines;

  return (
    <div className="space-y-4 pb-24 lg:pb-10 text-slate-900 dark:text-slate-100">
      {/* TOP INSTITUTIONAL COMMAND HEADER */}
      <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-amber-500/20 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Bot className="w-5 h-5 text-amber-500 shrink-0" />
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-amber-50">
              AHRAXHY QUANT AI
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Forex MT4 / MT5 + On-Chain DEX Autonomous Suite</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              Mode: {(engines?.executionMode || 'paper').toUpperCase()}
            </span>
            <span aria-hidden="true">·</span>
            <span className={engines?.liveTradingEnabled ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
              {engines?.liveTradingEnabled ? 'Live Authorized' : 'Live Locked (Safe)'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Zero Martingale</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* DIRECT DEMO / LIVE BOT MODE SWITCHER */}
          <div
            role="group"
            aria-label="Bot Trading Mode"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              disabled={savingAdmin}
              onClick={handleSelectDemoMode}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                !isLiveMode
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              DEMO
            </button>
            <button
              type="button"
              disabled={savingAdmin}
              onClick={() => {
                if (isLiveMode) return;
                setPendingLiveConfirm(true);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                isLiveMode
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-emerald-500'
              }`}
            >
              LIVE
            </button>
          </div>

          {/* 24/7 AUTONOMOUS BOT TOGGLE & INSTANT SCAN */}
          <button
            type="button"
            disabled={savingAdmin}
            onClick={handleToggleAutoBot}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition whitespace-nowrap ${
              engines?.autonomousBotRunning && !engines?.killSwitchActive
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            {engines?.autonomousBotRunning ? 'Auto-Bot: ON' : 'Auto-Bot: OFF'}
          </button>

          <button
            type="button"
            disabled={scanningDaemon}
            onClick={handleManualDaemonScan}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition whitespace-nowrap"
          >
            <Activity className={`w-3.5 h-3.5 ${scanningDaemon ? 'animate-pulse' : ''}`} />
            {scanningDaemon ? 'Scanning...' : 'Scan Sasa'}
          </button>

          <button
            type="button"
            onClick={() => {
              fetchOverview();
              fetchAnalysis(market, symbol, interval);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500/50 transition whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview || loadingAnalysis ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleToggleKillSwitch}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
              engines?.killSwitchActive
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-rose-600 hover:bg-rose-500 text-white'
            }`}
          >
            <AlertOctagon className="w-3.5 h-3.5" />
            {engines?.killSwitchActive ? 'Reset Kill-Switch' : 'Emergency Shutdown'}
          </button>
        </div>
      </div>

      {/* EXPLICIT SAFETY CONFIRMATION MODAL WHEN SWITCHING BOT FROM DEMO TO LIVE */}
      {pendingLiveConfirm && !isLiveMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setPendingLiveConfirm(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D0F18] border border-amber-500/50 p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-amber-50">
                  Thibitisha Kuwasha LIVE Trading
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  Ukiwasha <strong>LIVE</strong>, bot itaruhusiwa kutekeleza oda halisi chini ya{' '}
                  <strong>Unified Risk Engine</strong> (Risk {overview?.riskConfig.riskPerTradePct ?? 0.5}% kwa trade, Hard Stop Loss, Zero Martingale). Unaweza kurudi <strong>DEMO</strong> wakati wowote kwa kubonyeza DEMO.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPendingLiveConfirm(false)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                Ghairi (Baki DEMO)
              </button>
              <button
                type="button"
                disabled={savingAdmin}
                onClick={handleConfirmLiveMode}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white whitespace-nowrap"
              >
                Ndiyo, Washa LIVE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULL-WIDTH INSTITUTIONAL KPI STRIP (TABULAR NUMERALS) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          {
            label: 'Total Portfolio',
            value: `$${(portfolio?.totalBalanceUsd ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            sub: `Daily ${(portfolio?.dailyPnlUsd ?? 0) >= 0 ? '+' : ''}$${(portfolio?.dailyPnlUsd ?? 0).toFixed(2)}`,
            tone: 'text-slate-900 dark:text-amber-50',
          },
          {
            label: 'Forex Equity (MT4/5)',
            value: `$${(portfolio?.forexEquityUsd ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            sub: engines?.forexEnabled ? 'Engine Active' : 'Engine Paused',
            tone: 'text-slate-900 dark:text-white',
          },
          {
            label: 'On-Chain Portfolio',
            value: `$${(portfolio?.onchainPortfolioUsd ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            sub: engines?.onchainEnabled ? 'DEX Scanner ON' : 'DEX Paused',
            tone: 'text-slate-900 dark:text-white',
          },
          {
            label: 'Realized / Unrealized',
            value: `${(portfolio?.realizedPnlUsd ?? 0) >= 0 ? '+' : ''}$${(portfolio?.realizedPnlUsd ?? 0).toFixed(2)}`,
            sub: `Open ${(portfolio?.unrealizedPnlUsd ?? 0) >= 0 ? '+' : ''}$${(portfolio?.unrealizedPnlUsd ?? 0).toFixed(2)}`,
            tone: (portfolio?.realizedPnlUsd ?? 0) >= 0 ? 'text-emerald-500' : 'text-rose-500',
          },
          {
            label: 'Win Rate / PF',
            value: `${(portfolio?.winRatePct ?? 0).toFixed(1)}%`,
            sub: `PF ${(portfolio?.profitFactor ?? 0).toFixed(2)} · ${portfolio?.closedTradesCount ?? 0} closed`,
            tone: 'text-amber-500',
          },
          {
            label: 'Max Drawdown',
            value: `${(portfolio?.maxDrawdownPct ?? 0).toFixed(2)}%`,
            sub: `Cap ${overview?.riskConfig.maxPortfolioDrawdownPct ?? 8}% · ${portfolio?.openPositionsCount ?? 0} open`,
            tone: (portfolio?.maxDrawdownPct ?? 0) > 5 ? 'text-rose-500' : 'text-emerald-500',
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 px-3.5 py-2.5"
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{kpi.label}</div>
            <div className={`text-base font-bold font-mono tabular-nums mt-0.5 ${kpi.tone}`}>{kpi.value}</div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {kpi.sub}
            </div>
          </div>
        ))}
      </div>

      {/* DEDICATED WORKSPACE SEGMENTED NAVIGATION */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar p-1 rounded-xl bg-slate-100 dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800">
        {[
          { id: 'terminal' as const, label: 'Live Chart & AI Brain', icon: BarChart3 },
          { id: 'live_connect' as const, label: 'Live Connections & Queue', icon: Zap },
          { id: 'mt4_mt5' as const, label: 'MT4 / MT5 EAs', icon: Terminal },
          { id: 'onchain' as const, label: 'On-Chain DEX Scanner', icon: Search },
          { id: 'strategies' as const, label: '12 Strategies & Backtest', icon: Layers },
          { id: 'admin' as const, label: 'Risk & Admin Control', icon: SlidersHorizontal },
          { id: 'institutional' as const, label: 'Institutional Bot Suite', icon: Cpu },
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: MASSIVE READABLE TRADING CHART + AI QUANT BRAIN + RISK GATE   */}
      {/* ==================================================================== */}
      {tab === 'terminal' && (
        <div className="space-y-4">
          {/* LARGE CRYSTAL-CLEAR TRADING CHART CONTAINER (FULL-SCREEN WHEN EXPANDED) */}
          <div
            className={
              expandedChart
                ? 'fixed inset-0 z-50 bg-white dark:bg-[#090B12] flex flex-col overflow-y-auto p-3 sm:p-5'
                : 'rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-amber-500/25 overflow-hidden'
            }
          >
            {/* Chart Toolbar: Market Switch + Symbol Picker + Timeframes + Indicators */}
            <div className="p-3 sm:p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Forex vs On-Chain Crypto */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => handleSwitchMarket('forex')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                        market === 'forex'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      Forex & Gold (MT4/5)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchMarket('onchain')}
                      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                        market === 'onchain'
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      On-Chain Crypto
                    </button>
                  </div>

                  {/* Live Price & Regime Summary */}
                  {analysis && (
                    <div className="flex items-center gap-2 text-xs font-mono tabular-nums pl-1">
                      <span className="text-base font-bold text-slate-900 dark:text-amber-50">
                        {symbol} {analysis.metrics.price.toFixed(analysis.digits)}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-amber-500 font-semibold">{analysis.metrics.regime}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        Spread {analysis.metrics.spreadBps.toFixed(1)} bps
                      </span>
                    </div>
                  )}
                </div>

                {/* Timeframes + Mode + Indicators + Expand */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 border border-slate-200 dark:border-slate-800">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setIntervalTf(tf)}
                        className={`px-2 py-1 rounded text-[11px] font-mono font-semibold transition ${
                          interval === tf
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setChartMode((m) => (m === 'candles' ? 'line' : 'candles'))}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                  >
                    {chartMode === 'candles' ? 'Candles' : 'Line'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowEma((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                      showEma
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    EMA
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBoll((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                      showBoll
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    Bollinger
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRsi((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border ${
                      showRsi
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    RSI
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedChart((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                  >
                    {expandedChart ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    {expandedChart ? 'Standard' : 'Panua Chati'}
                  </button>
                </div>
              </div>

              {/* Instrument Quick Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {activeSymbols.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => setSymbol(s.code)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition whitespace-nowrap shrink-0 border ${
                      symbol === s.code
                        ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {s.display}
                  </button>
                ))}
              </div>
            </div>

            {/* MASSIVE INTERACTIVE CHART VIEWPORT */}
            <div className={`p-3 sm:p-4 bg-slate-50/40 dark:bg-[#090B12] ${expandedChart ? 'flex-1' : ''}`}>
              {analysisError ? (
                <div className="h-[420px] flex flex-col items-center justify-center gap-3 text-center px-4">
                  <ShieldAlert className="w-7 h-7 text-rose-500" />
                  <p className="text-sm text-rose-500 font-medium">{analysisError}</p>
                  <button
                    type="button"
                    onClick={() => fetchAnalysis(market, symbol, interval)}
                    className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
                  >
                    Jaribu Tena
                  </button>
                </div>
              ) : (
                <TradingChart
                  candles={analysis?.candles || []}
                  mode={chartMode}
                  showEma={showEma}
                  showBoll={showBoll}
                  showRsi={showRsi}
                  loading={loadingAnalysis}
                  pairLabel={`${symbol} (${interval})`}
                  currencySymbol={market === 'forex' && !symbol.startsWith('XAU') && !symbol.startsWith('XAG') ? '' : '$'}
                  priceDecimals={analysis?.digits}
                  liveStreaming={true}
                  signalLevels={chartSignalLevels}
                  tall={true}
                  expanded={expandedChart}
                />
              )}
            </div>
          </div>

          {/* 2-COLUMN QUANT BRAIN PROPOSAL + INDEPENDENT UNIFIED RISK ENGINE */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* LEFT: AI QUANT BRAIN PROPOSAL */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                      AI Quant Brain Decision — {symbol} ({interval})
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Model {overview?.modelVersion || 'quant-brain-2.1.0'} · Drift: {overview?.driftStatus || 'NOMINAL'}
                    </p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div
                      className={`text-sm font-bold ${
                        analysis?.proposal.action === 'BUY'
                          ? 'text-emerald-500'
                          : analysis?.proposal.action === 'SELL'
                            ? 'text-rose-500'
                            : 'text-slate-400'
                      }`}
                    >
                      {analysis?.proposal.action || 'ANALYZING'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Score {analysis?.proposal.confidenceScore ?? 0}/100
                    </div>
                  </div>
                </div>

                {/* Quantitative Telemetry Grid */}
                {analysis && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800 font-mono tabular-nums text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Entry</div>
                      <div className="font-semibold">{analysis.proposal.entryPrice.toFixed(analysis.digits)}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Hard Stop-Loss</div>
                      <div className="font-semibold text-rose-500">
                        {analysis.proposal.stopLoss > 0 ? analysis.proposal.stopLoss.toFixed(analysis.digits) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Take Profit</div>
                      <div className="font-semibold text-emerald-500">
                        {analysis.proposal.takeProfit > 0 ? analysis.proposal.takeProfit.toFixed(analysis.digits) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">R:R / Cost</div>
                      <div className="font-semibold">
                        {analysis.proposal.rewardRisk.toFixed(2)}R · {analysis.proposal.expectedCostBps}bps
                      </div>
                    </div>
                  </div>
                )}

                {analysis && (
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                    <div>RSI(14): <strong>{analysis.metrics.rsi14}</strong></div>
                    <div>ATR%: <strong>{analysis.metrics.atrPct}%</strong></div>
                    <div>EWMA Vol: <strong>{analysis.metrics.ewmaVolPct}%</strong></div>
                  </div>
                )}

                {/* AI Reasoning List */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Active Strategy: {analysis?.proposal.strategyName || 'Multi-Strategy Quant Brain'}
                  </div>
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
                    {(analysis?.proposal.explanation || ['Fetching live multi-timeframe market structure...']).map(
                      (line, idx) => (
                        <li key={idx}>{line}</li>
                      )
                    )}
                  </ul>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      disabled={savingAdmin}
                      onClick={handleSelectDemoMode}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                        !isLiveMode
                          ? 'bg-amber-500 text-slate-950'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      DEMO
                    </button>
                    <button
                      type="button"
                      disabled={savingAdmin}
                      onClick={() => {
                        if (isLiveMode) return;
                        setPendingLiveConfirm(true);
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                        isLiveMode
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-500 dark:text-slate-400 hover:text-emerald-500'
                      }`}
                    >
                      LIVE
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Risk: <strong className="font-mono">${analysis?.proposal.riskUsd.toFixed(2) ?? '0.00'}</strong> ({overview?.riskConfig.riskPerTradePct ?? 0.5}%)
                  </span>
                </div>

                <button
                  type="button"
                  disabled={executingProposal || !analysis || analysis.proposal.action === 'NO_TRADE'}
                  onClick={() => handleExecuteProposal(true)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold transition disabled:opacity-45 whitespace-nowrap ${
                    isLiveMode
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  }`}
                >
                  {executingProposal ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                  {isLiveMode ? 'Tekeleza kwenye LIVE' : 'Tekeleza kwenye DEMO'}
                </button>
              </div>
            </div>

            {/* RIGHT: MANDATORY INDEPENDENT UNIFIED RISK ENGINE */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                    Unified Risk Engine Gate (Mandatory)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    AI can never bypass Stop-Loss, Daily Loss, Drawdown, or Zero-Martingale rules.
                  </p>
                </div>
                <span
                  className={`text-xs font-bold font-mono ${
                    analysis?.proposal.riskApproved ? 'text-emerald-500' : 'text-amber-500'
                  }`}
                >
                  {analysis?.proposal.action === 'NO_TRADE'
                    ? 'STANDBY'
                    : analysis?.proposal.riskApproved
                      ? 'APPROVED'
                      : 'BLOCKED'}
                </span>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs max-h-[260px] overflow-y-auto">
                {(analysis?.proposal.riskChecks || []).map((chk) => (
                  <div key={chk.rule} className="py-1.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{chk.rule}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {chk.detail}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold shrink-0 ${
                        chk.passed ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {chk.passed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                      {chk.passed ? 'PASS' : 'BLOCK'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* OPEN POSITIONS & RECENT HISTORY */}
          <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                Open Positions & Execution Ledger
              </h3>
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {overview?.openPositions.length ?? 0} Open · {overview?.closedPositions.length ?? 0} Closed
              </span>
            </div>

            {(overview?.openPositions.length ?? 0) === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Hakuna position iliyo wazi kwa sasa. Chagua pair hapo juu na utume proposal inayopita Unified Risk Engine.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left font-mono tabular-nums">
                  <thead className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Symbol</th>
                      <th className="py-2 pr-3">Venue</th>
                      <th className="py-2 pr-3">Side</th>
                      <th className="py-2 pr-3 text-right">Entry</th>
                      <th className="py-2 pr-3 text-right">Hard SL / TP</th>
                      <th className="py-2 pr-3 text-right">Unrealized P/L</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(overview?.openPositions || []).map((pos) => (
                      <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                        <td className="py-2.5 pr-3 font-bold text-slate-900 dark:text-white">{pos.symbol}</td>
                        <td className="py-2.5 pr-3 text-slate-500">{pos.venue}</td>
                        <td className={`py-2.5 pr-3 font-bold ${pos.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'}`}>
                          {pos.side}
                        </td>
                        <td className="py-2.5 pr-3 text-right">{pos.entryPrice.toFixed(4)}</td>
                        <td className="py-2.5 pr-3 text-right text-slate-500">
                          {pos.stopLoss.toFixed(4)} / {pos.takeProfit.toFixed(4)}
                        </td>
                        <td
                          className={`py-2.5 pr-3 text-right font-bold ${
                            pos.unrealizedPnlUsd >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {pos.unrealizedPnlUsd >= 0 ? '+' : ''}${pos.unrealizedPnlUsd.toFixed(2)}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleClosePosition(pos.id)}
                            className="px-2.5 py-1 rounded bg-rose-600/15 text-rose-500 hover:bg-rose-600 hover:text-white font-sans font-semibold text-[11px] transition"
                          >
                            Close
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: NATIVE MT4 (.mq4) & MT5 (.mq5) EXPERT ADVISORS + BRIDGE       */}
      {/* ==================================================================== */}
      {tab === 'mt4_mt5' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* MT4 Native Card */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-amber-50">
                  MetaTrader 4 Native Expert Advisor (MQL4)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Faili halisi la <strong>AhraxhyQuantAI_MT4.mq4</strong> linalo-compile moja kwa moja kwenye MetaEditor 4 kwenda <code>.ex4</code>. Linaunga mkono EURUSD, GBPUSD, USDJPY, USDCHF, AUDUSD, USDCAD, NZDUSD, XAUUSD (Gold), na XAGUSD (Silver) — bila Martingale wala Grid.
                </p>
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>· Hard ATR Stop-Loss & Take-Profit (1:2 R:R) + Partial 50% TP1 Close</div>
                  <div>· Break-Even Lock, ATR Trailing Stop, Spread & Rollover News Filter</div>
                  <div>· Daily Loss (3%) & Max Drawdown (8%) Hardware Circuit Breakers</div>
                  <div>· Authenticated HTTPS WebRequest Bridge kwenda AI Quant Brain</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-mono text-slate-500">Magic: 202604 · Safe Default: Live OFF</span>
                <a
                  href="/api/quant/ea/download/mt4"
                  download="AhraxhyQuantAI_MT4.mq4"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download MT4 (.mq4)
                </a>
              </div>
            </div>

            {/* MT5 Native Card */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-amber-500/30 p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-amber-50">
                  MetaTrader 5 Native Expert Advisor (MQL5 · Gold Scalper + Multi-FX)
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Faili halisi la <strong>AhraxhyQuantAI_MT5.mq5</strong> linalotumia <code>CTrade</code> na indicator handles za MQL5, tayari kwa <strong>MT5 Strategy Tester (Every tick based on real ticks)</strong> na ku-compile kwenda <code>.ex5</code>.
                </p>
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div>· XAUUSD Gold Scalper + Major FX Multi-Timeframe (M15/H1) Confirmation</div>
                  <div>· Dynamic Equity-Based Position Sizing (0.5% risk default)</div>
                  <div>· Partial TP1 Close, Break-Even, ATR Trailing Stop & Slippage Cap</div>
                  <div>· Live Heartbeat & Signal Bridge (<code>/api/quant/ea/signal</code>)</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <span className="text-[11px] font-mono text-slate-500">Magic: 202605 · Safe Default: Live OFF</span>
                <a
                  href="/api/quant/ea/download/mt5"
                  download="AhraxhyQuantAI_MT5.mq5"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download MT5 (.mq5)
                </a>
              </div>
            </div>
          </div>

          {/* Bridge Setup Guide & Connected Terminals */}
          <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                  MT4 / MT5 Bridge Configuration & Connected Terminals
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Weka <code>AHRAXHY_EA_BRIDGE_SECRET</code> kwenye Settings → Secrets, kisha ongeza URL ya server kwenye MetaTrader (Tools → Options → Expert Advisors → Allow WebRequest).
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                Bridge Secret: {overview?.bridgeSecretConfigured ? 'Configured in Secrets' : 'Set AHRAXHY_EA_BRIDGE_SECRET'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-3">
              <div>
                <div className="text-[10px] text-slate-500 font-sans">Backend URL (InpBackendUrl)</div>
                <div className="text-amber-600 dark:text-amber-300 break-all">
                  {typeof window !== 'undefined' ? window.location.origin : ''}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 font-sans">Endpoints (Header: X-EA-Bridge-Key)</div>
                <div className="text-slate-700 dark:text-slate-300">
                  POST /api/quant/ea/heartbeat · POST /api/quant/ea/signal
                </div>
              </div>
            </div>

            {(overview?.connectedTerminals.length ?? 0) === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                Hakuna MT4 au MT5 terminal iliyounganishwa bado. Download faili la <code>.mq4</code> au <code>.mq5</code> hapo juu, liweke kwenye MetaTrader, na terminal yako itaonekana hapa moja kwa moja.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left font-mono tabular-nums">
                  <thead className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 pr-3">Platform</th>
                      <th className="py-2 pr-3">Account / Broker</th>
                      <th className="py-2 pr-3">Symbol</th>
                      <th className="py-2 pr-3 text-right">Equity</th>
                      <th className="py-2 pr-3 text-right">Spread (pts)</th>
                      <th className="py-2 text-right">Open Pos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(overview?.connectedTerminals || []).map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 pr-3 font-bold text-amber-500">{t.platform}</td>
                        <td className="py-2 pr-3">{t.account} · {t.broker}</td>
                        <td className="py-2 pr-3">{t.symbol}</td>
                        <td className="py-2 pr-3 text-right">${t.equity.toFixed(2)}</td>
                        <td className="py-2 pr-3 text-right">{t.spreadPoints}</td>
                        <td className="py-2 text-right">{t.openPositions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: ON-CHAIN DEX INTELLIGENCE & MULTI-FACTOR SECURITY SCANNER     */}
      {/* ==================================================================== */}
      {tab === 'onchain' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-amber-50">
                  On-Chain DEX Intelligence, Honeypot Guard & Arbitrage Scanner
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ethereum · BNB Smart Chain · Base · Arbitrum · Polygon · Solana — Non-Custodial Wallet Signing Only (Private keys never sent to AI).
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-emerald-500 font-semibold">
                <Lock className="w-3.5 h-3.5" />
                SafeWallet Non-Custodial Vault
              </div>
            </div>

            {/* Chain Selector + Address Search */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {(overview?.supportedOnChainNetworks || [
                  { key: 'ethereum', name: 'Ethereum' },
                  { key: 'bsc', name: 'BNB Smart Chain' },
                  { key: 'base', name: 'Base' },
                  { key: 'arbitrum', name: 'Arbitrum' },
                  { key: 'polygon', name: 'Polygon' },
                  { key: 'solana', name: 'Solana' },
                ]).map((net) => (
                  <button
                    key={net.key}
                    type="button"
                    onClick={() => {
                      setScanChain(net.key);
                      const first = QUICK_ONCHAIN_TOKENS[net.key]?.[0];
                      if (first) setScanQuery(first.query);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 border ${
                      scanChain === net.key
                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {net.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={scanQuery}
                onChange={(e) => setScanQuery(e.target.value)}
                placeholder="Paste 0x token contract, Solana mint, or symbol..."
                className="flex-1 min-w-[240px] px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                disabled={scanningOnChain}
                onClick={() => handleScanOnChain()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition whitespace-nowrap"
              >
                {scanningOnChain ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Scan Smart Contract & Pools
              </button>
            </div>

            {/* Quick Example Tokens */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500">Quick Scan:</span>
              {(QUICK_ONCHAIN_TOKENS[scanChain] || []).map((q) => (
                <button
                  key={q.query}
                  type="button"
                  onClick={() => handleScanOnChain(scanChain, q.query)}
                  className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-900 hover:bg-amber-500/20 text-slate-700 dark:text-slate-200 font-mono text-[11px] transition"
                >
                  {q.label}
                </button>
              ))}
            </div>

            {scanError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                {scanError}
              </div>
            )}

            {scanResult && (
              <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-base font-bold text-slate-900 dark:text-white">
                      {scanResult.token.name} ({scanResult.token.symbol}) · {scanResult.chain}
                    </div>
                    <div className="text-xs font-mono text-slate-500 break-all">
                      {scanResult.token.address}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-base font-bold text-slate-900 dark:text-amber-50">
                      ${scanResult.token.priceUsd >= 1 ? scanResult.token.priceUsd.toFixed(4) : scanResult.token.priceUsd.toPrecision(5)}
                    </div>
                    <div
                      className={`text-xs font-bold ${
                        scanResult.overallVerdict === 'MULTI_FACTOR_PASSED'
                          ? 'text-emerald-500'
                          : scanResult.overallVerdict === 'HIGH_RISK_BLOCKED'
                            ? 'text-rose-500'
                            : 'text-amber-500'
                      }`}
                    >
                      {scanResult.overallVerdict}
                    </div>
                  </div>
                </div>

                {/* Cross-DEX Arbitrage Evaluation (Cost-Adjusted) */}
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      DEX Arbitrage Opportunity Check (After Gas + Swap Fees + Slippage)
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {scanResult.arbitrage.route}
                    </div>
                  </div>
                  <div className="font-mono text-right">
                    <div>Gross: {scanResult.arbitrage.grossSpreadPct}%</div>
                    <div className={scanResult.arbitrage.viable ? 'text-emerald-500 font-bold' : 'text-slate-500'}>
                      Est. Net: {scanResult.arbitrage.estimatedNetPct}% ({scanResult.arbitrage.viable ? 'VIABLE' : 'SKIP'})
                    </div>
                  </div>
                </div>

                {/* Multi-Factor Security Table */}
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {scanResult.securityChecks.map((chk) => (
                    <div key={chk.factor} className="py-2 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-slate-800 dark:text-slate-200">{chk.factor}</div>
                        <div className="text-[11px] font-mono text-slate-500">{chk.detail}</div>
                      </div>
                      <span
                        className={`font-mono font-bold text-[11px] shrink-0 ${
                          chk.status === 'PASS'
                            ? 'text-emerald-500'
                            : chk.status === 'FAIL'
                              ? 'text-rose-500'
                              : 'text-amber-500'
                        }`}
                      >
                        {chk.status}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">{scanResult.securityNotice}</span>
                  <div className="flex items-center gap-3">
                    {scanResult.token.dexUrl && (
                      <a
                        href={scanResult.token.dexUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-amber-500 font-semibold hover:underline"
                      >
                        DexScreener <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('swap')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold"
                    >
                      Open 0x / DEX Execution <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: ALL 12 STRATEGIES + WALK-FORWARD OOS & MONTE CARLO TESTER     */}
      {/* ==================================================================== */}
      {tab === 'strategies' && (
        <div className="space-y-4">
          {/* Real Historical Walk-Forward + Monte Carlo Validation Panel */}
          <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-amber-500/25 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-amber-50">
                  Real Historical Walk-Forward (70/30 OOS) & Monte Carlo Validator
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Computes honest bar-by-bar performance on real live candles deducting spread & slippage costs — never fabricated.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={btStrategyId}
                  onChange={(e) => setBtStrategyId(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-medium"
                >
                  {(overview?.strategies || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={btInterval}
                  onChange={(e) => setBtInterval(e.target.value)}
                  className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-mono"
                >
                  <option value="15m">15m</option>
                  <option value="1h">1h</option>
                  <option value="4h">4h</option>
                  <option value="1d">1d</option>
                </select>
                <button
                  type="button"
                  disabled={runningBt}
                  onClick={() => handleRunBacktest()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold whitespace-nowrap"
                >
                  {runningBt ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                  Run Validation ({symbol})
                </button>
              </div>
            </div>

            {btError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
                {btError}
              </div>
            )}

            {btReport && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 font-mono tabular-nums text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">
                    In-Sample (70% · {btReport.barsEvaluated} bars)
                  </div>
                  <div>Trades: {btReport.inSample.trades} · Win Rate: {btReport.inSample.winRatePct}%</div>
                  <div>Profit Factor: {btReport.inSample.profitFactor} · Sharpe: {btReport.inSample.sharpeRatio}</div>
                  <div>Net Return: {btReport.inSample.netReturnPct}% · Max DD: {btReport.inSample.maxDrawdownPct}%</div>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">
                    Out-Of-Sample (30% Walk-Forward)
                  </div>
                  <div>Trades: {btReport.outOfSample.trades} · Win Rate: {btReport.outOfSample.winRatePct}%</div>
                  <div>Profit Factor: {btReport.outOfSample.profitFactor} · Sharpe: {btReport.outOfSample.sharpeRatio}</div>
                  <div>Net Return: {btReport.outOfSample.netReturnPct}% · Max DD: {btReport.outOfSample.maxDrawdownPct}%</div>
                </div>

                <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                  <div className="font-sans font-bold text-slate-900 dark:text-white">
                    Monte Carlo ({btReport.monteCarlo.simulations} Runs)
                  </div>
                  <div>Median Return: {btReport.monteCarlo.medianReturnPct}%</div>
                  <div>P95 Max Drawdown: {btReport.monteCarlo.p95MaxDrawdownPct}%</div>
                  <div
                    className={`font-bold ${
                      btReport.validationVerdict === 'VALIDATED_FOR_PAPER_PROMOTION'
                        ? 'text-emerald-500'
                        : 'text-amber-500'
                    }`}
                  >
                    Verdict: {btReport.validationVerdict}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ALL 12 INDEPENDENT STRATEGY MODULES TABLE */}
          <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-amber-50">
              12 Independent Strategy Modules (Enable / Disable & Validate)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[11px] text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Strategy Module</th>
                    <th className="py-2 pr-3">Entry & Exit Discipline</th>
                    <th className="py-2 pr-3">OOS Validation</th>
                    <th className="py-2 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(overview?.strategies || []).map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                      <td className="py-3 pr-3 align-top">
                        <div className="font-bold text-slate-900 dark:text-white">{s.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {s.category.toUpperCase()} · Max Risk {s.maxRiskPerTradePct}% · Min {s.minRewardRisk}R
                        </div>
                      </td>
                      <td className="py-3 pr-3 align-top text-slate-600 dark:text-slate-400 max-w-md">
                        <div>{s.entrySummary}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{s.exitSummary}</div>
                      </td>
                      <td className="py-3 pr-3 align-top font-mono tabular-nums">
                        {s.lastValidatedAt ? (
                          <div>
                            <div className={s.liveEligible ? 'text-emerald-500 font-bold' : 'text-amber-500'}>
                              PF {s.lastOosProfitFactor} · WR {s.lastOosWinRatePct}%
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {s.liveEligible ? 'Paper/OOS Validated' : 'Hold Live'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500">Untested</span>
                        )}
                      </td>
                      <td className="py-3 text-right align-top whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleRunBacktest(s.id)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold hover:border-amber-500 transition"
                        >
                          Test
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleAdminMutation(
                              { strategyToggle: { id: s.id, enabled: !s.enabled } },
                              `${s.name} ${!s.enabled ? 'enabled' : 'disabled'}.`
                            )
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition ${
                            s.enabled
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {s.enabled ? 'Active' : 'Disabled'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 5: UNIFIED RISK ENGINE & ADMINISTRATOR CONTROL CENTER            */}
      {/* ==================================================================== */}
      {tab === 'admin' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Engine & Execution Mode Controls */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-amber-50">
                Engine Activation & Execution Permissions
              </h2>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="font-semibold">Forex Engine (MT4 / MT5 Bridge)</div>
                    <div className="text-slate-500">Controls FX & Metals signals and EA approvals</div>
                  </div>
                  <button
                    type="button"
                    disabled={savingAdmin}
                    onClick={() =>
                      handleAdminMutation(
                        { forexEngineEnabled: !engines?.forexEnabled },
                        `Forex Engine ${!engines?.forexEnabled ? 'activated' : 'paused'}.`
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg font-bold ${
                      engines?.forexEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {engines?.forexEnabled ? 'ACTIVE' : 'PAUSED'}
                  </button>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="font-semibold">On-Chain DEX Intelligence Engine</div>
                    <div className="text-slate-500">Controls multi-chain DEX proposals & routing</div>
                  </div>
                  <button
                    type="button"
                    disabled={savingAdmin}
                    onClick={() =>
                      handleAdminMutation(
                        { onchainEngineEnabled: !engines?.onchainEnabled },
                        `On-Chain Engine ${!engines?.onchainEnabled ? 'activated' : 'paused'}.`
                      )
                    }
                    className={`px-3 py-1.5 rounded-lg font-bold ${
                      engines?.onchainEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                    }`}
                  >
                    {engines?.onchainEnabled ? 'ACTIVE' : 'PAUSED'}
                  </button>
                </div>

                <div className="space-y-2 py-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="font-semibold">Execution Mode</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['demo', 'paper', 'manual_approval', 'auto_paper', 'live'] as QuantExecutionMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={savingAdmin || (m === 'live' && !engines?.liveTradingEnabled)}
                        onClick={() => handleAdminMutation({ executionMode: m }, `Execution mode set to ${m.toUpperCase()}.`)}
                        className={`px-3 py-1.5 rounded-lg font-mono text-[11px] font-bold transition disabled:opacity-40 ${
                          engines?.executionMode === m
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m.replace('_', ' ').toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Explicit Owner Live Unlock Gate */}
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-2">
                  <div className="font-bold text-amber-600 dark:text-amber-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    Live Trading Owner Authorization
                  </div>
                  <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmLiveUnlock}
                      onChange={(e) => setConfirmLiveUnlock(e.target.checked)}
                      className="mt-0.5 accent-amber-500"
                    />
                    <span>
                      Ninathibitisha nimepima mikakati kwenye Walk-Forward / Demo na nakubali hatari halisi ya soko kabla ya kuruhusu Live Trading.
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={savingAdmin || (!engines?.liveTradingEnabled && !confirmLiveUnlock)}
                    onClick={() =>
                      handleAdminMutation(
                        {
                          liveTradingEnabled: !engines?.liveTradingEnabled,
                          confirmLiveUnlock,
                        },
                        !engines?.liveTradingEnabled ? 'Live Trading authorized by Owner.' : 'Live Trading locked.'
                      )
                    }
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold disabled:opacity-45 ${
                      engines?.liveTradingEnabled
                        ? 'bg-rose-600 text-white'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    {engines?.liveTradingEnabled ? 'Lock Live Trading' : 'Authorize Live Trading'}
                  </button>
                </div>
              </div>
            </div>

            {/* Conservative Risk Limit Configuration */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-amber-50">
                Unified Risk Engine Limits (Non-Bypassable)
              </h2>

              <div className="grid grid-cols-2 gap-3 text-xs">
                {[
                  { key: 'riskPerTradePct' as const, label: 'Risk per Trade (%)', step: '0.1', max: '2.5' },
                  { key: 'maxDailyLossPct' as const, label: 'Max Daily Loss (%)', step: '0.5', max: '6.0' },
                  { key: 'maxPortfolioDrawdownPct' as const, label: 'Max Portfolio DD (%)', step: '0.5', max: '15.0' },
                  { key: 'maxOpenPositions' as const, label: 'Max Open Positions', step: '1', max: '10' },
                  { key: 'maxLeverage' as const, label: 'Max Leverage (×)', step: '1', max: '30' },
                  { key: 'maxSpreadBps' as const, label: 'Max Spread (bps)', step: '1', max: '50' },
                ].map((f) => (
                  <label key={f.key} className="space-y-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{f.label}</span>
                    <input
                      type="number"
                      step={f.step}
                      max={f.max}
                      value={riskDraft[f.key] ?? overview?.riskConfig[f.key] ?? ''}
                      onChange={(e) =>
                        setRiskDraft((prev) => ({ ...prev, [f.key]: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono text-xs"
                    />
                  </label>
                ))}
              </div>

              <label className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmRiskIncrease}
                  onChange={(e) => setConfirmRiskIncrease(e.target.checked)}
                  className="mt-0.5 accent-amber-500"
                />
                <span>Explicit Owner Authorization if increasing any conservative risk cap above current values.</span>
              </label>

              <button
                type="button"
                disabled={savingAdmin}
                onClick={() =>
                  handleAdminMutation(
                    { riskConfig: riskDraft, confirmRiskIncrease },
                    'Unified Risk Engine limits saved.'
                  )
                }
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition"
              >
                Save Unified Risk Limits
              </button>
            </div>
          </div>

          {/* LIVE EXECUTION & AI AUDIT LOGS */}
          <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                Execution, Risk & AI Audit Log
              </h3>
              <div className="flex flex-wrap items-center gap-1">
                {['ALL', 'AI_DECISION', 'RISK_ENGINE', 'EXECUTION', 'EA_BRIDGE', 'SECURITY', 'ADMIN'].map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setAuditFilter(cat)}
                    className={`px-2 py-1 rounded text-[10px] font-mono font-semibold ${
                      auditFilter === cat
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-500'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto text-xs font-mono">
              {filteredAuditLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span
                      className={`font-bold mr-2 ${
                        log.severity === 'critical'
                          ? 'text-rose-500'
                          : log.severity === 'warn'
                            ? 'text-amber-500'
                            : 'text-emerald-500'
                      }`}
                    >
                      [{log.category}]
                    </span>
                    <span className="font-sans text-slate-800 dark:text-slate-200">{log.summary}</span>
                    {log.detail && (
                      <div className="text-[11px] text-slate-500 mt-0.5">{log.detail}</div>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-500 shrink-0">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 1B: LIVE TRADING CONNECTIONS (OANDA / BINANCE / BYBIT / MT4-5 / DEX) */}
      {/* ==================================================================== */}
      {tab === 'live_connect' && (
        <div className="space-y-4">
          {/* LIVE CONNECTION READINESS SUMMARY */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">1. Bot Mode</div>
              <div className={`text-base font-bold font-mono ${isLiveMode ? 'text-emerald-500' : 'text-amber-500'}`}>
                {isLiveMode ? 'LIVE ACTIVE' : 'DEMO MODE'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Auto-Bot: {engines?.autonomousBotRunning ? 'ON (24/7)' : 'PAUSED'} · Scans: {engines?.autoScansCompleted ?? 0}
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">2. Forex Live Venues</div>
              <div className="text-base font-bold font-mono text-slate-900 dark:text-amber-50">
                {(overview?.liveConnectors || []).filter((c) => c.venue === 'oanda').length} OANDA · {(overview?.connectedTerminals || []).length} MT4/5
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Oda za Forex/Gold zinaenda OANDA API au MT4/MT5 EA Bridge.
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">3. Crypto CEX Venues</div>
              <div className="text-base font-bold font-mono text-slate-900 dark:text-amber-50">
                {(overview?.liveConnectors || []).filter((c) => c.venue !== 'oanda').length} Connected
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Binance Spot / Bybit V5 (Trade-Only, hakuna ruhusa ya Withdraw).
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">4. On-Chain SafeWallet</div>
              <div className="text-base font-bold font-mono text-emerald-500 truncate">
                {activeWallet?.addresses?.ethereum ? `${activeWallet.addresses.ethereum.slice(0, 6)}...${activeWallet.addresses.ethereum.slice(-4)}` : 'Non-Custodial Ready'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Private keys zinabaki kwako tu — saini DEX swaps moja kwa moja.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* CONNECT REAL LIVE BROKER / EXCHANGE ACCOUNT (AES-256-GCM SERVER VAULT) */}
            <form
              onSubmit={handleSaveLiveConnector}
              className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-amber-500/25 p-4 space-y-3"
            >
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                  Unganisha Akaunti Halisi ya Broker / Exchange (Live Trading)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Funguo zote zinafichwa kwa AES-256-GCM ndani ya server pekee. Kwa Binance/Bybit, mfumo unakagua na kukataa API key yoyote yenye ruhusa ya Withdraw.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'oanda' as const, label: 'OANDA (Forex/Gold)' },
                    { id: 'binance' as const, label: 'Binance (Crypto)' },
                    { id: 'bybit' as const, label: 'Bybit (Crypto)' },
                  ] as const
                ).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setConnVenue(v.id)}
                    className={`px-2.5 py-2 rounded-lg text-xs font-bold border transition ${
                      connVenue === v.id
                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                        : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {v.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="text-xs space-y-1">
                  <span className="text-slate-500">Jina la Akaunti (Hiari)</span>
                  <input
                    type="text"
                    value={connLabel}
                    onChange={(e) => setConnLabel(e.target.value)}
                    placeholder={`Mfano: ${connVenue.toUpperCase()} Main Live`}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                </label>

                {connVenue === 'oanda' ? (
                  <label className="text-xs space-y-1">
                    <span className="text-slate-500">OANDA Account ID</span>
                    <input
                      type="text"
                      required
                      value={connAccountId}
                      onChange={(e) => setConnAccountId(e.target.value)}
                      placeholder="101-001-1234567-001"
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                    />
                  </label>
                ) : (
                  <label className="text-xs space-y-1">
                    <span className="text-slate-500">API Secret (Trade-Only)</span>
                    <input
                      type="password"
                      required
                      value={connApiSecret}
                      onChange={(e) => setConnApiSecret(e.target.value)}
                      placeholder="Paste API Secret..."
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                    />
                  </label>
                )}
              </div>

              <label className="block text-xs space-y-1">
                <span className="text-slate-500">
                  {connVenue === 'oanda' ? 'OANDA Personal Access Token' : `${connVenue.toUpperCase()} API Key`}
                </span>
                <input
                  type="password"
                  required
                  value={connApiKey}
                  onChange={(e) => setConnApiKey(e.target.value)}
                  placeholder={connVenue === 'oanda' ? 'Paste OANDA Bearer Token...' : 'Paste Trade-Only API Key...'}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={connTestnet}
                    onChange={(e) => setConnTestnet(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  Tumia Practice / Testnet kwanza
                </label>

                <button
                  type="submit"
                  disabled={savingConnector}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
                >
                  {savingConnector ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  Thibitisha & Unganisha
                </button>
              </div>
            </form>

            {/* CONNECTED LIVE ACCOUNTS LIST */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                  Akaunti Zilizounganishwa (Encrypted Vault)
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('mt4_mt5')}
                  className="text-xs font-semibold text-amber-500 hover:underline"
                >
                  Unganisha MT4 / MT5 EA →
                </button>
              </div>

              {(overview?.liveConnectors || []).length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Hakuna broker/exchange API iliyounganishwa bado.
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Jaza fomu pembeni kuunganisha OANDA (Forex/Gold), Binance, au Bybit — au tumia MT4/MT5 EA Bridge kwa broker yeyote wa MetaTrader.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {(overview?.liveConnectors || []).map((c) => (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 text-xs font-bold">
                          <span className="text-emerald-500 uppercase">{c.venue}</span>
                          <span>{c.label}</span>
                          <span className="font-mono text-[11px] text-slate-500">{c.maskedKey}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {c.lastBalanceUsd !== null ? `Salio: $${c.lastBalanceUsd.toLocaleString()} · ` : ''}
                          {c.lastMessage}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {c.source === 'vault' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRetestConnector(c.id)}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-300 dark:border-slate-700"
                            >
                              Test
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteConnector(c.id)}
                              className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                              title="Disconnect"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* LIVE MT4/MT5 EA DISPATCH QUEUE + NON-CUSTODIAL ON-CHAIN DEX SIGNING QUEUE */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* MT4/MT5 LIVE ORDER QUEUE */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                MT4 / MT5 Live Order Dispatch Queue ({(overview?.pendingEaOrders || []).length})
              </h3>
              {(overview?.pendingEaOrders || []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hakuna oda ya MT4/MT5 kwenye foleni bado. Washa LIVE na ubonyeze Tekeleza au Scan Sasa ili bot itume signal kwenye MetaTrader EA yako.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs font-mono">
                  {(overview?.pendingEaOrders || []).map((o) => (
                    <div key={o.dispatchId} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className={o.action === 'BUY' ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                          {o.action} {o.symbol}
                        </span>{' '}
                        @ {o.entryPrice} · SL {o.stopLoss} · TP {o.takeProfit}
                        <div className="text-[11px] text-slate-500">
                          ID: {o.dispatchId} {o.brokerTicket ? `· Broker Ticket #${o.brokerTicket}` : ''}
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-amber-500 shrink-0">{o.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* NON-CUSTODIAL SAFEWALLET DEX EXECUTION TICKETS */}
            <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                  Non-Custodial On-Chain DEX Swap Tickets ({(overview?.pendingDexTickets || []).length})
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('swap')}
                  className="text-xs font-semibold text-amber-500 hover:underline"
                >
                  Fungua SafeWallet Swap →
                </button>
              </div>
              {(overview?.pendingDexTickets || []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Bot ya On-Chain ikiwa kwenye LIVE (bila CEX API), itaandaa tiketi salama hapa ili usaini muamala moja kwa moja kwenye SafeWallet yako bila kutoa private key.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {(overview?.pendingDexTickets || []).map((t) => (
                    <div
                      key={t.ticketId}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between font-mono">
                        <span className={t.action === 'BUY' ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
                          {t.action} {t.symbol} (~${t.notionalUsd})
                        </span>
                        <span className="text-[11px] font-bold text-amber-500">{t.status}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        Entry {t.entryPrice} · Hard SL {t.stopLoss} · TP {t.takeProfit}
                      </div>
                      {t.status === 'AWAITING_WALLET_SIGN' ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={dexTxHashInputs[t.ticketId] || ''}
                            onChange={(e) =>
                              setDexTxHashInputs((prev) => ({ ...prev, [t.ticketId]: e.target.value }))
                            }
                            placeholder="Weka TxHash baada ya kusaini SafeWallet Swap..."
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => handleConfirmDexTx(t.ticketId)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold whitespace-nowrap"
                          >
                            Confirm Tx
                          </button>
                        </div>
                      ) : (
                        t.txHash && (
                          <div className="text-[11px] font-mono text-emerald-500 truncate">Tx: {t.txHash}</div>
                        )
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 6: EXISTING AHRAXHY INSTITUTIONAL BOT SUITE (UNIFIED ACCESS)     */}
      {/* ==================================================================== */}
      {tab === 'institutional' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white dark:bg-[#0D0F18] border border-slate-200 dark:border-amber-500/20 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-amber-50">
                Ahraxhy Institutional Infrastructure & Spot/FX Pro Bot Hub
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wallet active: <span className="font-mono">{activeWallet?.addresses?.ethereum || 'SafeWallet Vault'}</span> · Live 24/7 worker, microstructure feed, and crash-recovery audit.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('swap')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold whitespace-nowrap"
            >
              Open Spot & FX Order Desk <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <AhraxhyInstitutionalDesk
            sessionToken=""
            activeSymbol={symbol}
            marketType={market === 'forex' ? 'forex' : 'crypto'}
            pushToast={pushToast}
          />
        </div>
      )}
    </div>
  );
};
