import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  CandlestickChart,
  Copy,
  Crown,
  ExternalLink,
  Globe,
  Info,
  LineChart,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  COPY_TRADING_DESKS,
  CopyStrategySpec,
  FOREX_PAIRS,
  FOREX_TRADING_STYLES,
  ForexCategory,
  ForexLiveQuote,
  ForexTimeframe,
  ForexTradingStyleId,
  GTRADE_CONTRACTS,
  GtradeChainId,
  OnChainForexPosition,
  formatForexRate,
} from '../catalog/forexCatalog';
import { FiatCurrency, TokenAsset } from '../types/wallet';
import { formatFiat, shortenAddress } from '../utils/cryptoEngine';
import { AhraxhyBotPanel, AhraxhyForexContext, AhraxhySignal } from './AhraxhyBotPanel';
import { ChartMode, OhlcvCandle, TradingChart } from './TradingChart';

const SUPPORTED_CURRENCIES: FiatCurrency[] = ['USD', 'TZS', 'KES', 'NGN', 'EUR', 'GBP'];
const FOREX_TIMEFRAMES: ForexTimeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
const LEVERAGE_STEPS = [10, 20, 50, 100, 250, 500];

interface ForexTradeDeskProps {
  fallbackBaseToken: TokenAsset;
  fallbackQuoteToken: TokenAsset;
  initialPairCode?: string;
  onSwitchToCryptoBot?: () => void;
  onSelectCryptoPair?: (pair: string) => void;
}

interface ForexChartPayload {
  source: string;
  pair: {
    code: string;
    symbol: string;
    category: ForexCategory;
    pipSize: number;
    digits: number;
  };
  interval: ForexTimeframe;
  quote: ForexLiveQuote;
  candles: OhlcvCandle[];
}

export function ForexTradeDesk({
  fallbackBaseToken,
  fallbackQuoteToken,
  initialPairCode,
  onSwitchToCryptoBot,
  onSelectCryptoPair,
}: ForexTradeDeskProps) {
  const {
    activeWallet,
    walletTokens,
    transactions,
    currency,
    setCurrency,
    fxRates,
    openReceiveModal,
    openBuyModal,
    executeGtradeForexTx,
    refreshLive,
    pushToast,
  } = useWallet();

  // Real On-Chain Settlement Network: Arbitrum One (default, ~$0.05 gas) or Polygon Mainnet
  const [settlementChain, setSettlementChain] = useState<GtradeChainId>('arbitrum');
  const chainCfg = GTRADE_CONTRACTS[settlementChain];
  const traderAddress = activeWallet.addresses[settlementChain] || activeWallet.addresses.ethereum || '';

  // Real On-Chain USDC & Native Gas Balances directly from user's live non-custodial wallet
  const usdcToken = useMemo(
    () => walletTokens.find((t) => t.id === chainCfg.usdcTokenId) || fallbackQuoteToken,
    [walletTokens, chainCfg.usdcTokenId, fallbackQuoteToken]
  );
  const gasToken = useMemo(
    () => walletTokens.find((t) => t.id === chainCfg.nativeGasTokenId) || null,
    [walletTokens, chainCfg.nativeGasTokenId]
  );

  const realUsdcBalance = usdcToken.id === chainCfg.usdcTokenId ? usdcToken.balance : 0;
  const realGasBalance = gasToken ? gasToken.balance : 0;

  // Pair & category state
  const [selectedPairCode, setSelectedPairCode] = useState<string>(initialPairCode || 'EURUSD');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ForexCategory>('major');
  const [pairSearch, setPairSearch] = useState('');

  // 6 Trading Styles & Execution Dock Mode
  const [tradingStyle, setTradingStyle] = useState<ForexTradingStyleId>('day');
  const [rightDeskMode, setRightDeskMode] = useState<'manual' | 'bot' | 'copy'>(
    initialPairCode ? 'bot' : 'manual'
  );

  useEffect(() => {
    if (initialPairCode) {
      const normalized = initialPairCode.replace(/[^A-Z]/gi, '').toUpperCase();
      if (normalized) {
        setSelectedPairCode(normalized);
        setRightDeskMode('bot');
      }
    }
  }, [initialPairCode]);

  // Chart & 1-second live stream state
  const [timeframe, setTimeframe] = useState<ForexTimeframe>('1m');
  const [chartMode, setChartMode] = useState<ChartMode>('candles');
  const [showEma, setShowEma] = useState(true);
  const [showBoll, setShowBoll] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [lastTickAt, setLastTickAt] = useState<number>(0);
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const lastMidRef = useRef<number>(0);
  const [botSignalOverlay, setBotSignalOverlay] = useState<AhraxhySignal | null>(null);

  // Live quotes for all 15 Forex pairs
  const [quotesByCode, setQuotesByCode] = useState<Record<string, ForexLiveQuote>>({});
  const [quotesLoading, setQuotesLoading] = useState(false);

  // Real On-Chain Order Ticket inputs (USDC collateral — ZERO demo prefill)
  const [orderSide, setOrderSide] = useState<'buy' | 'sell'>('buy');
  const [collateralUsdcStr, setCollateralUsdcStr] = useState<string>('');
  const [leverage, setLeverage] = useState<number>(50);
  const [slPipsStr, setSlPipsStr] = useState<string>('25');
  const [tpPipsStr, setTpPipsStr] = useState<string>('55');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [closingPosId, setClosingPosId] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [lastSubmittedTx, setLastSubmittedTx] = useState<{
    txHash: string;
    chainId: GtradeChainId;
    label: string;
  } | null>(null);

  // Copy trading USDC collateral input (ZERO demo prefill)
  const [copyCollateralStr, setCopyCollateralStr] = useState<string>('');
  const [activeCopyDeskId, setActiveCopyDeskId] = useState<string>(COPY_TRADING_DESKS[0].id);

  // Profit / Loss interactive calculator toggle
  const [showProfitGuide, setShowProfitGuide] = useState<boolean>(true);
  const [simMovePips, setSimMovePips] = useState<number>(50);

  // REAL On-Chain Open Positions read directly from GNSMultiCollatDiamond.getTrades(traderAddress)
  const [onChainPositions, setOnChainPositions] = useState<OnChainForexPosition[]>([]);
  const [positionsLoading, setPositionsLoading] = useState(false);
  const [ledgerTab, setLedgerTab] = useState<'open' | 'txs'>('open');

  const activePair = useMemo(
    () => FOREX_PAIRS.find((p) => p.code === selectedPairCode) || FOREX_PAIRS[0],
    [selectedPairCode]
  );

  const activeStyleSpec = useMemo(
    () => FOREX_TRADING_STYLES.find((s) => s.id === tradingStyle) || FOREX_TRADING_STYLES[1],
    [tradingStyle]
  );

  const activeQuote: ForexLiveQuote | null = quotesByCode[activePair.code] || null;
  const pairIsOnChain = activePair.gtradePairIndex !== null;

  // Keep leverage strictly within gTrade's verified min/max leverage for active pair
  useEffect(() => {
    setLeverage((prev) =>
      Math.max(activePair.minLeverage, Math.min(prev, activePair.maxLeverage))
    );
  }, [activePair.minLeverage, activePair.maxLeverage]);

  // Apply trading style defaults cleanly when switching among the 6 styles
  const handleSelectStyle = useCallback(
    (styleId: ForexTradingStyleId) => {
      const spec = FOREX_TRADING_STYLES.find((s) => s.id === styleId);
      setTradingStyle(styleId);
      if (spec) {
        setTimeframe(spec.defaultTimeframe);
        setSlPipsStr(String(spec.defaultSlPips));
        setTpPipsStr(String(spec.defaultTpPips));
        setLeverage(
          Math.max(activePair.minLeverage, Math.min(spec.recommendedLeverage * 2, activePair.maxLeverage))
        );
      }
      if (styleId === 'algorithmic') {
        setRightDeskMode('bot');
      } else if (styleId === 'copy') {
        setRightDeskMode('copy');
      } else {
        setRightDeskMode('manual');
      }
    },
    [activePair.minLeverage, activePair.maxLeverage]
  );

  // Read REAL on-chain open positions directly from GNSMultiCollatDiamond on Arbitrum/Polygon
  const loadOnChainPositions = useCallback(
    async (silent = false) => {
      if (!traderAddress) return;
      if (!silent) setPositionsLoading(true);
      try {
        const qs = new URLSearchParams({
          chainId: settlementChain,
          address: traderAddress,
        });
        const res = await fetch(`/api/forex/gtrade/positions?${qs.toString()}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as { ok?: boolean; positions?: OnChainForexPosition[] };
        if (res.ok && Array.isArray(data.positions)) {
          setOnChainPositions(data.positions);
        }
      } catch {
        // retain last verified on-chain snapshot during transient RPC latency
      } finally {
        if (!silent) setPositionsLoading(false);
      }
    },
    [settlementChain, traderAddress]
  );

  useEffect(() => {
    void loadOnChainPositions(false);
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadOnChainPositions(true);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [loadOnChainPositions]);

  // Fetch all 15 live global Forex quotes every 10 seconds while visible
  const loadAllQuotes = useCallback(async (silent = false) => {
    if (!silent) setQuotesLoading(true);
    try {
      const res = await fetch('/api/forex/quotes', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.quotes)) {
        const next: Record<string, ForexLiveQuote> = {};
        for (const q of data.quotes as ForexLiveQuote[]) {
          next[q.code] = q;
        }
        setQuotesByCode((prev) => ({ ...prev, ...next }));
      }
    } catch {
      // keep previous quotes during brief network jitter
    } finally {
      if (!silent) setQuotesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllQuotes(false);
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadAllQuotes(true);
    }, 30_000);
    return () => window.clearInterval(id);
  }, [loadAllQuotes]);

  // Fetch live Forex candles for active pair & timeframe
  const loadActiveChart = useCallback(
    async (silent = false) => {
      if (!silent) {
        setChartLoading(true);
        setChartError(null);
      }
      try {
        const qs = new URLSearchParams({
          pair: activePair.code,
          interval: timeframe,
        });
        const res = await fetch(`/api/forex/chart?${qs.toString()}`, { cache: 'no-store' });
        const data = (await res.json()) as ForexChartPayload & { error?: string };
        if (!res.ok || !Array.isArray(data.candles)) {
          throw new Error(data.error || `Unable to load ${activePair.symbol} chart`);
        }
        setCandles(data.candles);
        if (data.quote) {
          setQuotesByCode((prev) => ({ ...prev, [data.quote.code]: data.quote }));
        }
      } catch (err) {
        if (!silent) {
          setChartError(err instanceof Error ? err.message : 'Unable to fetch live Forex feed');
        }
      } finally {
        if (!silent) setChartLoading(false);
      }
    },
    [activePair.code, activePair.symbol, timeframe]
  );

  useEffect(() => {
    setBotSignalOverlay(null);
    void loadActiveChart(false);
  }, [loadActiveChart]);

  // Live 1-second real-time SSE Interbank Forex stream with auto-reconnect
  useEffect(() => {
    let closed = false;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let flashTimer: number | null = null;

    setStreamConnected(false);
    lastMidRef.current = 0;

    const connect = () => {
      if (closed) return;
      const url = `/api/forex/stream?pair=${encodeURIComponent(activePair.code)}&interval=${encodeURIComponent(timeframe)}`;
      es = new EventSource(url);

      es.onopen = () => {
        if (!closed) setStreamConnected(true);
      };

      const handleTick = (evt: MessageEvent) => {
        if (closed) return;
        try {
          const msg = JSON.parse(evt.data) as {
            quote?: ForexLiveQuote;
            candle?: OhlcvCandle | null;
          };
          if (msg.quote) {
            const q = msg.quote;
            setStreamConnected(true);
            setLastTickAt(Date.now());
            if (lastMidRef.current > 0 && q.mid !== lastMidRef.current) {
              setPriceFlash(q.mid > lastMidRef.current ? 'up' : 'down');
              if (flashTimer) window.clearTimeout(flashTimer);
              flashTimer = window.setTimeout(() => setPriceFlash(null), 550);
            }
            lastMidRef.current = q.mid;
            setQuotesByCode((prev) => ({ ...prev, [q.code]: q }));

            if (msg.candle) {
              const incoming = msg.candle;
              setCandles((prev) => {
                if (prev.length === 0) return [incoming];
                const last = prev[prev.length - 1];
                if (incoming.time <= last.time) {
                  const merged: OhlcvCandle = {
                    time: last.time,
                    open: last.open,
                    high: Math.max(last.high, incoming.high, q.mid),
                    low: Math.min(last.low, incoming.low, q.mid),
                    close: q.mid,
                    volume: Math.max(last.volume, incoming.volume),
                  };
                  return [...prev.slice(0, -1), merged];
                }
                const nextBar: OhlcvCandle = {
                  time: incoming.time,
                  open: last.close,
                  high: Math.max(last.close, incoming.high, q.mid),
                  low: Math.min(last.close, incoming.low, q.mid),
                  close: q.mid,
                  volume: Math.max(1, incoming.volume),
                };
                return [...prev.slice(-219), nextBar];
              });
            }
          }
        } catch {
          // ignore heartbeat / malformed frame
        }
      };

      const handleStatus = () => {
        if (!closed) setStreamConnected(true);
      };

      es.addEventListener('tick', handleTick as EventListener);
      es.addEventListener('status', handleStatus as EventListener);

      es.onerror = () => {
        if (closed) return;
        setStreamConnected(false);
        es?.close();
        es = null;
        if (!reconnectTimer) {
          reconnectTimer = window.setTimeout(() => {
            reconnectTimer = null;
            connect();
          }, 1500);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (flashTimer) window.clearTimeout(flashTimer);
      es?.close();
    };
  }, [activePair.code, timeframe]);

  // Real-time floating P&L for LIVE on-chain positions on every 1-second tick
  const positionsWithLivePnl = useMemo(() => {
    return onChainPositions.map((pos) => {
      const q = quotesByCode[pos.pairCode];
      const livePrice = q ? (pos.side === 'buy' ? q.bid : q.ask) : pos.entryPrice;
      const pctMove =
        pos.entryPrice > 0
          ? pos.side === 'buy'
            ? (livePrice - pos.entryPrice) / pos.entryPrice
            : (pos.entryPrice - livePrice) / pos.entryPrice
          : 0;
      const rawPnlUsdc = pos.positionSizeUsd * pctMove;
      const roePct = pos.collateralUsdc > 0 ? (rawPnlUsdc / pos.collateralUsdc) * 100 : 0;
      const pips =
        pos.pipSize > 0
          ? (pos.side === 'buy' ? livePrice - pos.entryPrice : pos.entryPrice - livePrice) /
            pos.pipSize
          : 0;
      return {
        pos,
        livePrice,
        pnlUsdc: rawPnlUsdc,
        roePct,
        pips,
      };
    });
  }, [onChainPositions, quotesByCode]);

  const totalLockedCollateralUsdc = useMemo(
    () => onChainPositions.reduce((sum, p) => sum + p.collateralUsdc, 0),
    [onChainPositions]
  );
  const totalFloatingPnlUsdc = useMemo(
    () => positionsWithLivePnl.reduce((sum, item) => sum + item.pnlUsdc, 0),
    [positionsWithLivePnl]
  );
  const liveOnChainEquityUsdc = Math.max(
    0,
    realUsdcBalance + totalLockedCollateralUsdc + totalFloatingPnlUsdc
  );

  // Recent on-chain gTrade transactions from wallet history
  const gtradeTxHistory = useMemo(
    () =>
      transactions
        .filter((tx) => tx.walletId === activeWallet.id && tx.id.startsWith('gtrade-'))
        .slice(0, 30),
    [transactions, activeWallet.id]
  );

  // REAL ON-CHAIN EXECUTION: Opens a leveraged Forex position on gTrade Arbitrum / Polygon
  const openOnChainForexPosition = useCallback(
    async (params: {
      pairCode: string;
      side: 'buy' | 'sell';
      collateralUsdc: number;
      leverageUsed: number;
      slPrice: number | null;
      tpPrice: number | null;
      note?: string;
    }): Promise<{ ok: boolean; txHash?: string; error?: string }> => {
      const pairSpec = FOREX_PAIRS.find((p) => p.code === params.pairCode);
      if (!pairSpec) return { ok: false, error: 'Unsupported Forex pair.' };
      if (pairSpec.gtradePairIndex === null) {
        return {
          ok: false,
          error: `${pairSpec.symbol} is quote & AI research only — select one of the 13 on-chain gTrade pairs (e.g. EUR/USD, GBP/USD, USD/JPY, GBP/JPY, USD/ZAR, USD/MXN).`,
        };
      }
      if (activeWallet.type === 'watchOnly') {
        return {
          ok: false,
          error: 'Watch-only wallets cannot sign on-chain Forex trades. Switch to a Mnemonic or Private-Key wallet.',
        };
      }
      const q = quotesByCode[pairSpec.code];
      if (!q || q.bid <= 0 || q.ask <= 0) {
        return { ok: false, error: `Waiting for live ${pairSpec.symbol} interbank quote.` };
      }

      const lev = Math.max(pairSpec.minLeverage, Math.min(pairSpec.maxLeverage, params.leverageUsed));
      const posSizeUsd = params.collateralUsdc * lev;

      if (!Number.isFinite(params.collateralUsdc) || params.collateralUsdc <= 0) {
        return { ok: false, error: 'Enter your real USDC collateral amount.' };
      }
      if (realUsdcBalance < params.collateralUsdc) {
        return {
          ok: false,
          error: `Insufficient real USDC on ${chainCfg.name}. Required ${params.collateralUsdc.toFixed(2)} USDC, wallet has ${realUsdcBalance.toFixed(2)} USDC.`,
        };
      }
      if (realGasBalance <= 0) {
        return {
          ok: false,
          error: `Deposit a small amount of ${chainCfg.nativeGasSymbol} on ${chainCfg.name} (~$0.50) to pay network gas fees.`,
        };
      }
      if (posSizeUsd < pairSpec.gtradeMinPositionUsd) {
        const minCollat = Math.ceil((pairSpec.gtradeMinPositionUsd / lev) * 100) / 100;
        return {
          ok: false,
          error: `gTrade protocol minimum position size for ${pairSpec.symbol} is $${pairSpec.gtradeMinPositionUsd} (at ${lev}x, minimum collateral is ${minCollat.toFixed(2)} USDC).`,
        };
      }

      const openPrice = params.side === 'buy' ? q.ask : q.bid;
      const res = await executeGtradeForexTx({
        action: 'open',
        chainId: settlementChain,
        pairIndex: pairSpec.gtradePairIndex,
        pairSymbol: pairSpec.symbol,
        long: params.side === 'buy',
        collateralUsdc: params.collateralUsdc,
        leverage: lev,
        openPrice,
        takeProfitPrice: params.tpPrice,
        stopLossPrice: params.slPrice,
        maxSlippageP: 1000,
        note: params.note,
      });

      if (res.ok && res.txHash) {
        setLastSubmittedTx({
          txHash: res.txHash,
          chainId: settlementChain,
          label: `${params.side.toUpperCase()} ${pairSpec.symbol} (${params.collateralUsdc.toFixed(2)} USDC · ${lev}x)`,
        });
        setTimeout(() => {
          void loadOnChainPositions(false);
          void refreshLive();
        }, 4500);
      }
      return res;
    },
    [
      activeWallet.type,
      quotesByCode,
      realUsdcBalance,
      realGasBalance,
      chainCfg.name,
      chainCfg.nativeGasSymbol,
      executeGtradeForexTx,
      settlementChain,
      loadOnChainPositions,
      refreshLive,
    ]
  );

  // REAL ON-CHAIN CLOSE: Settles USDC profit/loss directly back to user's wallet
  const closeOnChainPosition = useCallback(
    async (
      posId: string,
      reason = 'Manual Market Close'
    ): Promise<{ ok: boolean; txHash?: string; error?: string }> => {
      const target = onChainPositions.find((p) => p.id === posId);
      if (!target) return { ok: false, error: 'On-chain position not found.' };
      const q = quotesByCode[target.pairCode];
      const expectedPrice = q
        ? target.side === 'buy'
          ? q.bid
          : q.ask
        : target.entryPrice;

      setClosingPosId(posId);
      try {
        const res = await executeGtradeForexTx({
          action: 'close',
          chainId: target.chainId,
          tradeIndex: target.tradeIndex,
          pairSymbol: target.symbol,
          expectedPrice,
          note: `${reason} · ${target.symbol} (#${target.tradeIndex})`,
        });
        if (res.ok && res.txHash) {
          setLastSubmittedTx({
            txHash: res.txHash,
            chainId: target.chainId,
            label: `Close ${target.symbol} (#${target.tradeIndex}) → Settling USDC to wallet`,
          });
          setTimeout(() => {
            void loadOnChainPositions(false);
            void refreshLive();
          }, 4500);
        }
        return res;
      } finally {
        setClosingPosId(null);
      }
    },
    [onChainPositions, quotesByCode, executeGtradeForexTx, loadOnChainPositions, refreshLive]
  );

  // REAL ON-CHAIN SL / TP UPDATE (used by Ahraxhy Bot Breakeven & Trailing Stop)
  const updateOnChainStops = useCallback(
    async (
      posId: string,
      newSlPrice: number | null,
      newTpPrice?: number | null
    ): Promise<{ ok: boolean; txHash?: string; error?: string }> => {
      const target = onChainPositions.find((p) => p.id === posId);
      if (!target) return { ok: false, error: 'On-chain position not found.' };
      if (newSlPrice !== null && newSlPrice > 0) {
        const res = await executeGtradeForexTx({
          action: 'updateSl',
          chainId: target.chainId,
          tradeIndex: target.tradeIndex,
          pairSymbol: target.symbol,
          newSlPrice,
        });
        if (res.ok) setTimeout(() => void loadOnChainPositions(true), 4000);
        return res;
      }
      if (newTpPrice !== undefined && newTpPrice !== null && newTpPrice > 0) {
        const res = await executeGtradeForexTx({
          action: 'updateTp',
          chainId: target.chainId,
          tradeIndex: target.tradeIndex,
          pairSymbol: target.symbol,
          newTpPrice,
        });
        if (res.ok) setTimeout(() => void loadOnChainPositions(true), 4000);
        return res;
      }
      return { ok: false, error: 'No stop price provided.' };
    },
    [onChainPositions, executeGtradeForexTx, loadOnChainPositions]
  );

  // Manual ticket calculations (exact gTrade USD collateral math)
  const enteredCollateralUsdc = Math.max(0, parseFloat(collateralUsdcStr) || 0);
  const slPips = Math.max(0, parseFloat(slPipsStr) || 0);
  const tpPips = Math.max(0, parseFloat(tpPipsStr) || 0);
  const ticketEntryPrice = activeQuote
    ? orderSide === 'buy'
      ? activeQuote.ask
      : activeQuote.bid
    : 0;

  const ticketPositionUsd = enteredCollateralUsdc * leverage;
  const estProtocolFeeUsd = ticketPositionUsd * (activePair.gtradeFeePct / 100);
  const minCollateralAtLeverage =
    Math.ceil((activePair.gtradeMinPositionUsd / Math.max(10, leverage)) * 100) / 100;
  const pipValueUsdc =
    ticketEntryPrice > 0 ? ticketPositionUsd * (activePair.pipSize / ticketEntryPrice) : 0;

  const computedSlPrice =
    ticketEntryPrice > 0 && slPips > 0
      ? Number(
          (orderSide === 'buy'
            ? ticketEntryPrice - slPips * activePair.pipSize
            : ticketEntryPrice + slPips * activePair.pipSize
          ).toFixed(activePair.digits)
        )
      : null;

  const computedTpPrice =
    ticketEntryPrice > 0 && tpPips > 0
      ? Number(
          (orderSide === 'buy'
            ? ticketEntryPrice + tpPips * activePair.pipSize
            : ticketEntryPrice - tpPips * activePair.pipSize
          ).toFixed(activePair.digits)
        )
      : null;

  const estProfitAtTpUsd = tpPips * pipValueUsdc;
  const estLossAtSlUsd = slPips * pipValueUsdc;

  const handleManualSubmit = async (sideToRun: 'buy' | 'sell') => {
    setOrderSide(sideToRun);
    setOrderError(null);
    if (!activeQuote) {
      setOrderError(`Connecting to live ${activePair.symbol} market price...`);
      return;
    }
    const entry = sideToRun === 'buy' ? activeQuote.ask : activeQuote.bid;
    const slPrice =
      slPips > 0
        ? Number(
            (sideToRun === 'buy'
              ? entry - slPips * activePair.pipSize
              : entry + slPips * activePair.pipSize
            ).toFixed(activePair.digits)
          )
        : null;
    const tpPrice =
      tpPips > 0
        ? Number(
            (sideToRun === 'buy'
              ? entry + tpPips * activePair.pipSize
              : entry - tpPips * activePair.pipSize
            ).toFixed(activePair.digits)
          )
        : null;

    setSubmittingOrder(true);
    try {
      const res = await openOnChainForexPosition({
        pairCode: activePair.code,
        side: sideToRun,
        collateralUsdc: enteredCollateralUsdc,
        leverageUsed: leverage,
        slPrice,
        tpPrice,
      });
      if (!res.ok) {
        setOrderError(res.error || 'Unable to submit on-chain trade');
      } else {
        setCollateralUsdcStr('');
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

  // Bridge Ahraxhy Bot PRO directly into REAL ON-CHAIN gTrade execution & 1s trailing/breakeven management
  const forexBotContext = useMemo<AhraxhyForexContext>(() => {
    const bid = activeQuote?.bid || candles[candles.length - 1]?.close || 0;
    const ask = activeQuote?.ask || bid;
    const activePairOpen = onChainPositions
      .filter((p) => p.pairCode === activePair.code)
      .map((p) => ({
        id: p.id,
        side: p.side,
        entryPrice: p.entryPrice,
        stopLossPrice: p.stopLossPrice,
        takeProfitPrice: p.takeProfitPrice,
        pipSize: p.pipSize,
        digits: p.digits,
        lotSize: Number((p.positionSizeUsd / 100_000).toFixed(2)),
        marginUsd: p.collateralUsdc,
      }));
    return {
      pair: activePair,
      bid,
      ask,
      tradingStyle,
      leverage,
      freeMarginUsd: realUsdcBalance,
      chainId: settlementChain,
      openPairPositions: activePairOpen,
      onCloseForexPosition: closeOnChainPosition,
      onUpdateForexPositionStops: updateOnChainStops,
      onExecuteForexSignal: async ({ side, marginUsd, stopLossPrice, takeProfitPrice, reasonLabel }) => {
        return openOnChainForexPosition({
          pairCode: activePair.code,
          side,
          collateralUsdc: marginUsd,
          leverageUsed: leverage,
          slPrice: stopLossPrice,
          tpPrice: takeProfitPrice,
          note: `Ahraxhy Bot On-Chain ${side.toUpperCase()} ${activePair.symbol} · ${reasonLabel}`,
        });
      },
    };
  }, [
    activePair,
    activeQuote,
    candles,
    onChainPositions,
    tradingStyle,
    leverage,
    realUsdcBalance,
    settlementChain,
    closeOnChainPosition,
    updateOnChainStops,
    openOnChainForexPosition,
  ]);

  // Filtered watchlist pairs
  const filteredPairs = useMemo(() => {
    const q = pairSearch.trim().toLowerCase();
    return FOREX_PAIRS.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.symbol.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, pairSearch]);

  // Copy desk live directional bias derived from real 24h momentum on on-chain pairs
  const getCopyDeskSignal = useCallback(
    (desk: CopyStrategySpec) => {
      const onChainDeskPairs = desk.pairs.filter(
        (code) => FOREX_PAIRS.find((p) => p.code === code)?.gtradePairIndex !== null
      );
      const pairQuotes = onChainDeskPairs
        .map((code) => quotesByCode[code])
        .filter((x): x is ForexLiveQuote => Boolean(x));
      if (pairQuotes.length === 0) {
        return {
          primaryPair: onChainDeskPairs[0] || 'EURUSD',
          side: 'buy' as const,
          momentumPct: 0,
          ready: false,
        };
      }
      const strongest = [...pairQuotes].sort(
        (a, b) => Math.abs(b.change24h) - Math.abs(a.change24h)
      )[0];
      return {
        primaryPair: strongest.code,
        side: strongest.change24h >= 0 ? ('buy' as const) : ('sell' as const),
        momentumPct: strongest.change24h,
        ready: true,
      };
    },
    [quotesByCode]
  );

  // Interactive P&L & Leverage example calculation (live on active pair!)
  const guideBaseRate = activeQuote?.mid || (activePair.code === 'EURUSD' ? 1.1 : 1.0);
  const guideMovedRate = guideBaseRate + simMovePips * activePair.pipSize;
  const guideSampleCollateral = enteredCollateralUsdc > 0 ? enteredCollateralUsdc : Math.max(20, minCollateralAtLeverage);
  const guidePosSizeUsd = guideSampleCollateral * leverage;
  const guidePipVal = guideBaseRate > 0 ? guidePosSizeUsd * (activePair.pipSize / guideBaseRate) : 0;
  const guideBuyPnlUsd = simMovePips * guidePipVal;
  const guideSellPnlUsd = -guideBuyPnlUsd;
  const guideRoePct =
    guideSampleCollateral > 0 ? (guideBuyPnlUsd / guideSampleCollateral) * 100 : 0;

  const activePriceUp = (activeQuote?.change24h ?? 0) >= 0;

  return (
    <div className="space-y-4">
      {/* 1. REAL ON-CHAIN USDC SETTLEMENT & MARGIN BAR (gTrade ARBITRUM / POLYGON — ZERO SIMULATION) */}
      <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs tabular-nums">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                On-Chain Protocol
              </div>
              <div className="font-mono text-xs font-bold text-[#18122B] dark:text-emerald-300">
                gTrade v10 · {chainCfg.name}
              </div>
            </div>
          </div>

          <div className="h-7 w-px bg-amber-900/10 dark:bg-white/10 hidden sm:block" />

          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-amber-500 shrink-0" />
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Real USDC ({chainCfg.chainId})
              </div>
              <div className="font-mono text-sm font-bold text-[#18122B] dark:text-[#FAF5E8]">
                {realUsdcBalance.toFixed(2)} USDC
              </div>
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Live Equity ({currency})
            </div>
            <div className="font-mono text-sm font-bold text-[#18122B] dark:text-white">
              {formatFiat(liveOnChainEquityUsdc, currency, false, fxRates)}
            </div>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Floating P&amp;L
            </div>
            <div
              className={`font-mono text-sm font-bold ${
                totalFloatingPnlUsdc > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : totalFloatingPnlUsdc < 0
                  ? 'text-rose-500'
                  : 'text-slate-500 dark:text-slate-300'
              }`}
            >
              {totalFloatingPnlUsdc > 0 ? '+' : ''}
              {formatFiat(totalFloatingPnlUsdc, currency, false, fxRates)}
            </div>
          </div>

          <div className="hidden md:block">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Gas ({chainCfg.nativeGasSymbol})
            </div>
            <div className="font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
              {realGasBalance.toFixed(5)} {chainCfg.nativeGasSymbol}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* Settlement Chain Switcher: Arbitrum One | Polygon */}
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/18 font-mono text-[11px] font-bold">
            {(['arbitrum', 'polygon'] as const).map((cid) => (
              <button
                key={cid}
                type="button"
                onClick={() => setSettlementChain(cid)}
                className={`px-2.5 py-1 rounded-md capitalize transition-colors ${
                  settlementChain === cid
                    ? 'bg-[#18122B] dark:bg-amber-400 text-white dark:text-[#120D1E]'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {cid}
              </button>
            ))}
          </div>

          <select
            aria-label="Account display currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as FiatCurrency)}
            className="h-8 px-2 rounded-lg bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/18 font-mono font-bold text-[#18122B] dark:text-amber-200 focus:outline-none"
          >
            {SUPPORTED_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => openReceiveModal(chainCfg.usdcTokenId)}
            className="h-8 px-3 rounded-lg bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/18 font-semibold text-[#18122B] dark:text-amber-200 hover:border-amber-400"
          >
            Deposit USDC
          </button>
          <button
            type="button"
            onClick={() => openBuyModal(chainCfg.usdcTokenId)}
            className="h-8 px-3 rounded-lg royal-gold-cta font-bold"
          >
            Fund {currency}
          </button>
        </div>
      </section>

      {/* ON-CHAIN TRANSACTION CONFIRMATION BAR */}
      {lastSubmittedTx && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>On-Chain Submitted: {lastSubmittedTx.label}</span>
          </div>
          <div className="flex items-center gap-3 font-mono">
            <a
              href={`${GTRADE_CONTRACTS[lastSubmittedTx.chainId].explorerTxBase}${lastSubmittedTx.txHash}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-700 dark:text-emerald-300 hover:underline inline-flex items-center gap-1"
            >
              <span>{shortenAddress(lastSubmittedTx.txHash, 8, 6)}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <button
              type="button"
              onClick={() => setLastSubmittedTx(null)}
              className="text-slate-400 hover:text-white"
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. SIX FOREX TRADING STYLES BAR (NJIA ZA KUFANYA TRADING) */}
      <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 p-3 sm:p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-amber-100/70">
            <Globe className="w-4 h-4 text-amber-500 shrink-0" />
            <span className="font-semibold text-[#18122B] dark:text-[#FAF5E8]">
              Trading Style
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeStyleSpec.horizon}</span>
            <span aria-hidden="true" className="hidden sm:inline">
              ·
            </span>
            <span className="hidden sm:inline font-mono">
              Real USDC Settlement on {chainCfg.name} (Profits Withdraw Directly to Your Wallet)
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-2 tabular-nums">
            <span
              className={`w-2 h-2 rounded-full ${
                streamConnected ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
            />
            <span>
              {streamConnected
                ? `Live 1s FX Stream${lastTickAt ? ` · ${new Date(lastTickAt).toLocaleTimeString([], { hour12: false })}` : ''}`
                : 'Connecting Live 1s FX...'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
          {FOREX_TRADING_STYLES.map((style) => {
            const active = tradingStyle === style.id;
            const isBot = style.id === 'algorithmic';
            const isCopy = style.id === 'copy';
            return (
              <button
                key={style.id}
                type="button"
                onClick={() => handleSelectStyle(style.id)}
                className={`px-3 py-2 rounded-xl text-left transition-colors border ${
                  active
                    ? isBot
                      ? 'bg-gradient-to-br from-amber-500/20 to-amber-400/5 border-amber-400 text-[#18122B] dark:text-amber-200'
                      : 'bg-[#18122B] dark:bg-amber-400/15 border-[#18122B] dark:border-amber-400/60 text-white dark:text-amber-100'
                    : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/10 dark:border-white/8 text-slate-700 dark:text-slate-300 hover:border-amber-400/45'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs font-bold">
                  <span className="truncate">{style.name}</span>
                  {isBot && <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                  {isCopy && <Copy className="w-3 h-3 text-sky-400 shrink-0" />}
                </div>
                <div
                  className={`text-[10px] mt-0.5 truncate ${
                    active ? 'opacity-85' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {style.horizon}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. MAIN INSTITUTIONAL ON-CHAIN FOREX WORKSPACE */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: 15-PAIR LIVE FOREX MARKET WATCH */}
        <section className="xl:col-span-3 rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 overflow-hidden">
          <div className="p-3 border-b border-amber-900/10 dark:border-white/8 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                Forex Pairs (15)
              </h2>
              <button
                type="button"
                onClick={() => void loadAllQuotes(false)}
                disabled={quotesLoading}
                className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 hover:underline"
              >
                <RefreshCw className={`w-3 h-3 ${quotesLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-[#F5F1E8] dark:bg-[#141122] text-[11px] font-semibold">
              {(
                [
                  { id: 'major', label: 'Major' },
                  { id: 'minor', label: 'Minor' },
                  { id: 'exotic', label: 'Exotic' },
                  { id: 'all', label: 'All' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`py-1 rounded-md transition-colors ${
                    categoryFilter === cat.id
                      ? 'bg-white dark:bg-[#231C3A] text-[#18122B] dark:text-amber-200 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pairSearch}
                onChange={(e) => setPairSearch(e.target.value)}
                placeholder="Search EUR/USD, GBP/JPY, USD/ZAR..."
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/8 text-xs text-[#18122B] dark:text-white focus:outline-none focus:border-amber-400/60"
              />
            </div>
          </div>

          <div className="max-h-[460px] xl:max-h-[600px] overflow-y-auto divide-y divide-amber-900/6 dark:divide-white/6">
            <div className="grid grid-cols-12 px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-500 bg-[#FAF8F4] dark:bg-[#110E1D]">
              <span className="col-span-4">Pair</span>
              <span className="col-span-3 text-right">Bid</span>
              <span className="col-span-3 text-right">Ask</span>
              <span className="col-span-2 text-right">24h</span>
            </div>
            {filteredPairs.map((pair) => {
              const q = quotesByCode[pair.code];
              const isSelected = pair.code === activePair.code;
              const up = (q?.change24h ?? 0) >= 0;
              return (
                <button
                  key={pair.code}
                  type="button"
                  onClick={() => setSelectedPairCode(pair.code)}
                  className={`w-full grid grid-cols-12 items-center px-3 py-2.5 text-left transition-colors tabular-nums ${
                    isSelected
                      ? 'bg-amber-500/12 dark:bg-amber-400/12'
                      : 'hover:bg-[#FAF8F4] dark:hover:bg-[#151125]'
                  }`}
                >
                  <div className="col-span-4 min-w-0">
                    <div className="text-xs font-bold text-[#18122B] dark:text-white truncate">
                      {pair.symbol}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {pair.gtradePairIndex !== null ? 'On-Chain' : 'Quote Only'} ·{' '}
                      {q ? `${q.spreadPips}p` : `${pair.typicalSpreadPips}p`}
                    </div>
                  </div>
                  <div className="col-span-3 text-right font-mono text-[11px] text-rose-600 dark:text-rose-400 font-semibold">
                    {q ? formatForexRate(q.bid, pair.digits) : '—'}
                  </div>
                  <div className="col-span-3 text-right font-mono text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    {q ? formatForexRate(q.ask, pair.digits) : '—'}
                  </div>
                  <div
                    className={`col-span-2 text-right font-mono text-[10px] font-bold ${
                      up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                    }`}
                  >
                    {q ? `${up ? '+' : ''}${q.change24h.toFixed(2)}%` : '—'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* CENTER COLUMN: LIVE 1-SECOND FOREX CHART + PROFIT/LOSS & LEVERAGE MECHANICS */}
        <section className="xl:col-span-5 space-y-4">
          <div className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 overflow-hidden">
            {/* Active Pair Ticker Bar */}
            <div className="px-4 py-3 border-b border-amber-900/10 dark:border-white/8 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="font-display text-xl font-bold text-[#18122B] dark:text-[#FAF5E8]">
                    {activePair.symbol}
                  </h1>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {pairIsOnChain
                      ? `gTrade Pair #${activePair.gtradePairIndex} · 10x–${activePair.maxLeverage}x`
                      : 'Live Quote & AI Research'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activePair.description}
                </div>
              </div>

              <div className="flex items-center gap-4 tabular-nums font-mono">
                <div className="text-right">
                  <div className="text-[10px] text-slate-500">SELL (Bid)</div>
                  <div
                    className={`text-sm font-bold transition-colors duration-200 px-1 rounded ${
                      priceFlash === 'up'
                        ? 'bg-emerald-500/20 text-emerald-500'
                        : priceFlash === 'down'
                        ? 'bg-rose-500/20 text-rose-500'
                        : 'text-rose-500'
                    }`}
                  >
                    {activeQuote ? formatForexRate(activeQuote.bid, activePair.digits) : '—'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-slate-500">BUY (Ask)</div>
                  <div
                    className={`text-sm font-bold transition-colors duration-200 px-1 rounded ${
                      priceFlash === 'up'
                        ? 'bg-emerald-500/20 text-emerald-500'
                        : priceFlash === 'down'
                        ? 'bg-rose-500/20 text-rose-500'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {activeQuote ? formatForexRate(activeQuote.ask, activePair.digits) : '—'}
                  </div>
                </div>
                <div className="text-right hidden sm:block">
                  <div className="text-[10px] text-slate-500">24h</div>
                  <div
                    className={`text-xs font-bold inline-flex items-center gap-0.5 ${
                      activePriceUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                    }`}
                  >
                    {activePriceUp ? (
                      <TrendingUp className="w-3 h-3" />
                    ) : (
                      <TrendingDown className="w-3 h-3" />
                    )}
                    <span>
                      {activeQuote
                        ? `${activePriceUp ? '+' : ''}${activeQuote.change24h.toFixed(2)}%`
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Chart Toolbar */}
            <div className="px-4 py-2 border-b border-amber-900/8 dark:border-white/6 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1">
                {FOREX_TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeframe(tf)}
                    className={`px-2 py-1 rounded-md font-mono font-semibold transition-colors ${
                      timeframe === tf
                        ? 'bg-[#18122B] dark:bg-amber-400/20 text-white dark:text-amber-200'
                        : 'text-slate-500 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-white'
                    }`}
                  >
                    {tf.toUpperCase()}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setChartMode(chartMode === 'candles' ? 'line' : 'candles')}
                  className="px-2 py-1 rounded-md border border-amber-900/10 dark:border-white/10 text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                >
                  {chartMode === 'candles' ? (
                    <CandlestickChart className="w-3.5 h-3.5 text-amber-500" />
                  ) : (
                    <LineChart className="w-3.5 h-3.5 text-amber-500" />
                  )}
                  <span>{chartMode === 'candles' ? 'Candles' : 'Line'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowEma((v) => !v)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold border ${
                    showEma
                      ? 'border-amber-400/50 bg-amber-400/12 text-amber-700 dark:text-amber-200'
                      : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                  }`}
                >
                  EMA
                </button>
                <button
                  type="button"
                  onClick={() => setShowBoll((v) => !v)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold border ${
                    showBoll
                      ? 'border-sky-400/50 bg-sky-400/12 text-sky-600 dark:text-sky-300'
                      : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                  }`}
                >
                  BOLL
                </button>
                <button
                  type="button"
                  onClick={() => setShowRsi((v) => !v)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold border ${
                    showRsi
                      ? 'border-violet-400/50 bg-violet-400/12 text-violet-600 dark:text-violet-300'
                      : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                  }`}
                >
                  RSI
                </button>
              </div>
            </div>

            {/* Live 1-Second Chart Canvas */}
            <div className="p-2 sm:p-3">
              {chartError ? (
                <div className="h-[340px] flex flex-col items-center justify-center gap-2 text-xs text-rose-500 text-center px-4">
                  <span>{chartError}</span>
                  <button
                    type="button"
                    onClick={() => void loadActiveChart(false)}
                    className="px-3 py-1.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold"
                  >
                    Retry Live Feed
                  </button>
                </div>
              ) : (
                <TradingChart
                  candles={candles}
                  pairLabel={activePair.symbol}
                  mode={chartMode}
                  showEma={showEma}
                  showBoll={showBoll}
                  showRsi={showRsi}
                  loading={chartLoading && candles.length === 0}
                  currencySymbol=""
                  fxRate={1}
                  priceDecimals={activePair.digits}
                  liveStreaming={streamConnected}
                  signalLevels={
                    botSignalOverlay
                      ? {
                          entryUsd: botSignalOverlay.entryPriceUsd,
                          limitEntryUsd: botSignalOverlay.limitEntryPriceUsd,
                          tp1Usd: botSignalOverlay.tp1PriceUsd,
                          takeProfitUsd: botSignalOverlay.takeProfitUsd,
                          stopLossUsd: botSignalOverlay.stopLossUsd,
                          gridLevels: botSignalOverlay.gridLevels,
                          smcZones: botSignalOverlay.smcZones,
                          pocUsd: botSignalOverlay.pocUsd,
                          vahUsd: botSignalOverlay.vahUsd,
                          valUsd: botSignalOverlay.valUsd,
                          action: botSignalOverlay.action,
                          regime: botSignalOverlay.marketRegime,
                          activeTradeLines: botSignalOverlay.activeTradeLines,
                        }
                      : null
                  }
                />
              )}
            </div>
          </div>

          {/* LIVE PROFIT / LOSS & LEVERAGE MECHANICS PANEL ("UNAPATAJE FAIDA?") */}
          <div className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 text-amber-500 shrink-0" />
                <h3 className="text-sm font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  How On-Chain Forex Profit &amp; Leverage Work ({activePair.symbol})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowProfitGuide((v) => !v)}
                className="text-xs font-semibold text-amber-700 dark:text-amber-300 hover:underline"
              >
                {showProfitGuide ? 'Hide' : 'Show'}
              </button>
            </div>

            {showProfitGuide && (
              <div className="space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300 tabular-nums">
                  <span>
                    Entry:{' '}
                    <strong className="font-mono text-[#18122B] dark:text-white">
                      {formatForexRate(guideBaseRate, activePair.digits)}
                    </strong>{' '}
                    → Move ({simMovePips >= 0 ? '+' : ''}
                    {simMovePips} pips):{' '}
                    <strong className="font-mono text-[#18122B] dark:text-white">
                      {formatForexRate(guideMovedRate, activePair.digits)}
                    </strong>
                  </span>
                  <div className="flex items-center gap-1 font-mono">
                    {[-50, -25, 25, 50, 100].map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setSimMovePips(p)}
                        className={`px-2 py-0.5 rounded border text-[11px] ${
                          simMovePips === p
                            ? 'border-amber-400 bg-amber-400/15 text-amber-700 dark:text-amber-200 font-bold'
                            : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                        }`}
                      >
                        {p > 0 ? `+${p}p` : `${p}p`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 tabular-nums">
                  <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/8 p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#18122B] dark:text-white inline-flex items-center gap-1">
                        <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500" />
                        <span>If you BUY (Long)</span>
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          guideBuyPnlUsd >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                        }`}
                      >
                        {guideBuyPnlUsd >= 0 ? '+' : ''}
                        {formatFiat(guideBuyPnlUsd, currency, false, fxRates)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {simMovePips >= 0
                        ? `Price rose +${simMovePips} pips → smart contract settles profit in real USDC to your wallet.`
                        : `Price dropped ${simMovePips} pips → BUY position takes a loss.`}
                    </p>
                  </div>

                  <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/8 p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#18122B] dark:text-white inline-flex items-center gap-1">
                        <ArrowDownRight className="w-3.5 h-3.5 text-rose-500" />
                        <span>If you SELL (Short)</span>
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          guideSellPnlUsd >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                        }`}
                      >
                        {guideSellPnlUsd >= 0 ? '+' : ''}
                        {formatFiat(guideSellPnlUsd, currency, false, fxRates)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {simMovePips >= 0
                        ? `Price rose +${simMovePips} pips → SELL position takes a loss.`
                        : `Price dropped ${simMovePips} pips → smart contract settles profit in real USDC to your wallet.`}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-amber-500/8 border border-amber-500/20 px-3 py-2 flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    <strong>Leverage Risk ({leverage}x · {guideSampleCollateral.toFixed(0)} USDC collateral):</strong>{' '}
                    Position size is ${guidePosSizeUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })} ({formatFiat(guidePipVal, currency, false, fxRates)}/pip). A {Math.abs(simMovePips)}-pip move shifts your USDC collateral by{' '}
                    <strong className="font-mono">{Math.abs(guideRoePct).toFixed(1)}%</strong> — leverage magnifies both profit and loss equally. Always set an on-chain Stop-Loss.
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: REAL ON-CHAIN ORDER TICKET / AHRAXHY BOT PRO / COPY TRADING DESK */}
        <section className="xl:col-span-4 rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 p-4 space-y-3.5">
          {/* 3-Tab Execution Dock Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#141122] text-xs font-bold">
            <button
              type="button"
              onClick={() => setRightDeskMode('manual')}
              className={`py-2 rounded-lg transition-colors ${
                rightDeskMode === 'manual'
                  ? 'bg-white dark:bg-[#231C3A] text-[#18122B] dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              On-Chain Order
            </button>
            <button
              type="button"
              onClick={() => {
                setRightDeskMode('bot');
                setTradingStyle('algorithmic');
              }}
              className={`py-2 rounded-lg transition-colors inline-flex items-center justify-center gap-1 ${
                rightDeskMode === 'bot'
                  ? 'bg-gradient-to-r from-amber-500 to-amber-400 text-[#120D1E]'
                  : 'text-amber-700 dark:text-amber-300'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>Ahraxhy Bot</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setRightDeskMode('copy');
                setTradingStyle('copy');
              }}
              className={`py-2 rounded-lg transition-colors ${
                rightDeskMode === 'copy'
                  ? 'bg-white dark:bg-[#231C3A] text-[#18122B] dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Copy Desk
            </button>
          </div>

          {/* MODE A: REAL ON-CHAIN gTrade FOREX ORDER TICKET */}
          {rightDeskMode === 'manual' && (
            <div className="space-y-3.5">
              {!pairIsOnChain && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-bold">{activePair.symbol} — Live Quote &amp; AI Research Only</div>
                  <p className="text-[11px] opacity-90">
                    gTrade on-chain USDC settlement supports 13 of our 15 FX pairs (all 7 Majors, all 4 Minors, plus USD/ZAR &amp; USD/MXN). Switch pair to execute live on-chain.
                  </p>
                </div>
              )}

              {/* Dual Live SELL / BUY Quote Buttons */}
              <div className="grid grid-cols-2 gap-2 tabular-nums">
                <button
                  type="button"
                  onClick={() => setOrderSide('sell')}
                  className={`rounded-xl p-3 border text-left transition-all ${
                    orderSide === 'sell'
                      ? 'bg-rose-500 text-white border-rose-500 shadow-sm'
                      : 'bg-rose-500/8 border-rose-500/25 text-rose-600 dark:text-rose-400 hover:bg-rose-500/15'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-85">
                    SELL · Short
                  </div>
                  <div className="font-mono text-base font-bold mt-0.5">
                    {activeQuote ? formatForexRate(activeQuote.bid, activePair.digits) : '—'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setOrderSide('buy')}
                  className={`rounded-xl p-3 border text-left transition-all ${
                    orderSide === 'buy'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-emerald-500/8 border-emerald-500/25 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/15'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-85">
                    BUY · Long
                  </div>
                  <div className="font-mono text-base font-bold mt-0.5">
                    {activeQuote ? formatForexRate(activeQuote.ask, activePair.digits) : '—'}
                  </div>
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1">
                <span>Spread: {activeQuote?.spreadPips ?? activePair.typicalSpreadPips} pips</span>
                <span>Fee: {activePair.gtradeFeePct}% · {chainCfg.name}</span>
              </div>

              {/* Real USDC Collateral Input (ZERO demo prefill) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-[#18122B] dark:text-slate-200">
                    USDC Collateral ({chainCfg.chainId})
                  </label>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    Avail: {realUsdcBalance.toFixed(2)} USDC
                  </span>
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={collateralUsdcStr}
                  onChange={(e) => {
                    setCollateralUsdcStr(e.target.value);
                    setOrderError(null);
                  }}
                  placeholder={`Min ${minCollateralAtLeverage.toFixed(2)} USDC at ${leverage}x`}
                  className="w-full h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/15 dark:border-amber-400/20 font-mono font-bold text-sm text-[#18122B] dark:text-white focus:outline-none focus:border-amber-400"
                />
                <div className="grid grid-cols-4 gap-1">
                  {[0.25, 0.5, 0.75, 1].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={realUsdcBalance <= 0}
                      onClick={() => {
                        const val = Math.floor(realUsdcBalance * pct * 100) / 100;
                        setCollateralUsdcStr(val > 0 ? val.toFixed(2) : '');
                        setOrderError(null);
                      }}
                      className="py-1 rounded-lg text-[11px] font-mono font-semibold border border-amber-900/10 dark:border-white/10 text-slate-500 hover:border-amber-400/40 disabled:opacity-40"
                    >
                      {pct === 1 ? 'MAX' : `${pct * 100}%`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Leverage Selector (gTrade v10 verified min 10x to max 500x) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#18122B] dark:text-slate-200">
                    Leverage
                  </span>
                  <span className="font-mono text-[11px] text-amber-700 dark:text-amber-300 font-bold">
                    {leverage}x (Min {activePair.minLeverage}x · Max {activePair.maxLeverage}x)
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {LEVERAGE_STEPS.filter(
                    (lv) => lv >= activePair.minLeverage && lv <= activePair.maxLeverage
                  ).map((lv) => (
                    <button
                      key={lv}
                      type="button"
                      onClick={() => setLeverage(lv)}
                      className={`py-1.5 rounded-lg text-[11px] font-mono font-bold border ${
                        leverage === lv
                          ? 'bg-[#18122B] dark:bg-amber-400/20 border-[#18122B] dark:border-amber-400 text-white dark:text-amber-200'
                          : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                      }`}
                    >
                      {lv}x
                    </button>
                  ))}
                </div>
              </div>

              {/* On-Chain Stop-Loss & Take-Profit in Pips */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-rose-500 block">
                    On-Chain SL (Pips)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={slPipsStr}
                    onChange={(e) => setSlPipsStr(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-rose-500/25 font-mono text-xs font-bold text-[#18122B] dark:text-white focus:outline-none"
                  />
                  <div className="text-[10px] font-mono text-slate-500">
                    SL: {computedSlPrice ? formatForexRate(computedSlPrice, activePair.digits) : 'None'}
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 block">
                    On-Chain TP (Pips)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={tpPipsStr}
                    onChange={(e) => setTpPipsStr(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-emerald-500/25 font-mono text-xs font-bold text-[#18122B] dark:text-white focus:outline-none"
                  />
                  <div className="text-[10px] font-mono text-slate-500">
                    TP: {computedTpPrice ? formatForexRate(computedTpPrice, activePair.digits) : 'None'}
                  </div>
                </div>
              </div>

              {/* Real On-Chain Position Summary */}
              <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/8 p-3 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-500">Position Size</span>
                  <span
                    className={`font-mono font-bold ${
                      ticketPositionUsd > 0 && ticketPositionUsd < activePair.gtradeMinPositionUsd
                        ? 'text-rose-500'
                        : 'text-[#18122B] dark:text-white'
                    }`}
                  >
                    ${ticketPositionUsd.toLocaleString(undefined, { maximumFractionDigits: 2 })} (Min $
                    {activePair.gtradeMinPositionUsd})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Protocol Open Fee</span>
                  <span className="font-mono text-slate-700 dark:text-slate-200">
                    ~${estProtocolFeeUsd.toFixed(2)} USDC
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Est. Profit at TP</span>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    +{formatFiat(estProfitAtTpUsd, currency, false, fxRates)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Max Risk at SL</span>
                  <span className="font-mono font-bold text-rose-500">
                    -{formatFiat(estLossAtSlUsd, currency, false, fxRates)}
                  </span>
                </div>
              </div>

              {orderError && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-500">
                  {orderError}
                </div>
              )}

              {realUsdcBalance <= 0 ? (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3 space-y-2 text-xs">
                  <div className="font-bold text-amber-800 dark:text-amber-200">
                    Deposit Real USDC on {chainCfg.name} to Trade On-Chain
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Every Forex trade settles on-chain via gTrade v10 smart contracts — profits are paid directly as real withdrawable USDC into your wallet (plus ~$0.50 {chainCfg.nativeGasSymbol} for gas).
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openReceiveModal(chainCfg.usdcTokenId)}
                      className="h-9 rounded-lg bg-white dark:bg-[#18132B] border border-amber-400/30 font-bold text-[#18122B] dark:text-amber-200"
                    >
                      Deposit USDC
                    </button>
                    <button
                      type="button"
                      onClick={() => openBuyModal(chainCfg.usdcTokenId)}
                      className="h-9 rounded-lg royal-gold-cta font-bold"
                    >
                      Fund {currency}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!pairIsOnChain || !activeQuote || enteredCollateralUsdc <= 0 || submittingOrder}
                  onClick={() => void handleManualSubmit(orderSide)}
                  className={`w-full h-11 rounded-xl font-bold text-sm transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-45 ${
                    orderSide === 'buy'
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-rose-600 hover:bg-rose-500 text-white'
                  }`}
                >
                  {submittingOrder && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {submittingOrder
                      ? 'Signing On-Chain Transaction...'
                      : `Sign ${orderSide === 'buy' ? 'BUY (Long)' : 'SELL (Short)'} ${activePair.symbol} On-Chain`}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* MODE B: AHRAXHY BOT PRO CONNECTED DIRECTLY TO REAL ON-CHAIN gTrade FOREX */}
          {rightDeskMode === 'bot' && (
            <div className="space-y-3">
              <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-400/25 px-3 py-2 flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold text-[#18122B] dark:text-amber-200">
                    On-Chain Target: {activePair.symbol} ({chainCfg.name})
                  </span>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    {realUsdcBalance.toFixed(2)} USDC · {leverage}x ·{' '}
                    {pairIsOnChain ? `gTrade #${activePair.gtradePairIndex}` : 'Quote Only'}
                  </div>
                </div>
                <span className="font-mono text-[10px] font-bold text-emerald-500">
                  REAL USDC
                </span>
              </div>

              <AhraxhyBotPanel
                baseToken={fallbackBaseToken}
                quoteToken={usdcToken}
                binanceSymbol={activePair.code}
                interval={timeframe}
                candles={candles}
                orderBook={null}
                spotPriceUsd={activeQuote?.mid || 0}
                onSignalUpdate={(sig) => setBotSignalOverlay(sig)}
                forexContext={forexBotContext}
                onSwitchToCryptoBot={onSwitchToCryptoBot}
                onSelectScreenerPair={(clickedPair, clickedType) => {
                  if (clickedType === 'forex') {
                    const code = clickedPair.replace(/[^A-Z]/gi, '').toUpperCase();
                    setSelectedPairCode(code);
                    pushToast(`Switched Forex Desk to ${clickedPair}`, 'info');
                  } else if (onSelectCryptoPair) {
                    onSelectCryptoPair(clickedPair);
                  } else if (onSwitchToCryptoBot) {
                    onSwitchToCryptoBot();
                  }
                }}
              />
            </div>
          )}

          {/* MODE C: REAL ON-CHAIN COPY TRADING DESK */}
          {rightDeskMode === 'copy' && (
            <div className="space-y-3">
              <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Mirror live institutional Forex setups directly onto <strong>gTrade ({chainCfg.name})</strong> using your real USDC. Profits settle directly back into your wallet on-chain.
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-[#18122B] dark:text-slate-200">
                    Copy Collateral (USDC)
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    Avail: {realUsdcBalance.toFixed(2)} USDC
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={copyCollateralStr}
                    onChange={(e) => setCopyCollateralStr(e.target.value)}
                    placeholder="USDC amount"
                    className="flex-1 h-9 px-3 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/15 dark:border-white/10 font-mono text-xs font-bold text-[#18122B] dark:text-white focus:outline-none"
                  />
                  {[0.25, 0.5].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      disabled={realUsdcBalance <= 0}
                      onClick={() => {
                        const v = Math.floor(realUsdcBalance * pct * 100) / 100;
                        setCopyCollateralStr(v > 0 ? v.toFixed(2) : '');
                      }}
                      className="px-2.5 h-9 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 font-mono text-[11px] font-semibold text-slate-600 dark:text-amber-200 disabled:opacity-40"
                    >
                      {pct * 100}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-0.5">
                {COPY_TRADING_DESKS.map((desk) => {
                  const sig = getCopyDeskSignal(desk);
                  const pairSpec =
                    FOREX_PAIRS.find((p) => p.code === sig.primaryPair) || FOREX_PAIRS[0];
                  const pairQuote = quotesByCode[pairSpec.code];
                  const isSelected = activeCopyDeskId === desk.id;
                  const deskLev = Math.max(pairSpec.minLeverage, desk.defaultLeverage * 2);

                  return (
                    <div
                      key={desk.id}
                      onClick={() => setActiveCopyDeskId(desk.id)}
                      className={`rounded-xl p-3 border space-y-2 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-amber-500/8 border-amber-400/50'
                          : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/10 dark:border-white/8 hover:border-amber-400/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#18122B] dark:text-white">
                            {desk.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {desk.deskType} · {desk.riskTier} · {deskLev}x On-Chain
                          </div>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-bold shrink-0 ${
                            sig.side === 'buy'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500'
                          }`}
                        >
                          {sig.side.toUpperCase()} {pairSpec.symbol}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        {desk.ruleDescription}
                      </p>

                      <button
                        type="button"
                        disabled={
                          submittingOrder ||
                          !pairQuote ||
                          (parseFloat(copyCollateralStr) || 0) <= 0
                        }
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (!pairQuote) return;
                          const collat = parseFloat(copyCollateralStr) || 0;
                          const entry = sig.side === 'buy' ? pairQuote.ask : pairQuote.bid;
                          const sl = Number(
                            (sig.side === 'buy'
                              ? entry - desk.slPips * pairSpec.pipSize
                              : entry + desk.slPips * pairSpec.pipSize
                            ).toFixed(pairSpec.digits)
                          );
                          const tp = Number(
                            (sig.side === 'buy'
                              ? entry + desk.tpPips * pairSpec.pipSize
                              : entry - desk.tpPips * pairSpec.pipSize
                            ).toFixed(pairSpec.digits)
                          );
                          setSubmittingOrder(true);
                          try {
                            const res = await openOnChainForexPosition({
                              pairCode: pairSpec.code,
                              side: sig.side,
                              collateralUsdc: collat,
                              leverageUsed: deskLev,
                              slPrice: sl,
                              tpPrice: tp,
                              note: `Copy Desk (${desk.name}) · ${sig.side.toUpperCase()} ${pairSpec.symbol}`,
                            });
                            if (!res.ok) {
                              pushToast(res.error || 'Unable to mirror trade on-chain', 'error');
                            } else {
                              setSelectedPairCode(pairSpec.code);
                            }
                          } finally {
                            setSubmittingOrder(false);
                          }
                        }}
                        className="w-full h-8 rounded-lg royal-gold-cta text-[11px] font-bold disabled:opacity-45"
                      >
                        Mirror On-Chain {sig.side.toUpperCase()} {pairSpec.symbol}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 4. REAL ON-CHAIN OPEN POSITIONS & TRANSACTION LEDGER (DIRECTLY FROM BLOCKCHAIN) */}
      <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 overflow-hidden">
        <div className="px-4 py-3 border-b border-amber-900/10 dark:border-white/8 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold">
            <button
              type="button"
              onClick={() => setLedgerTab('open')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                ledgerTab === 'open'
                  ? 'bg-[#18122B] dark:bg-amber-400/20 text-white dark:text-amber-200'
                  : 'text-slate-500 hover:text-[#18122B] dark:hover:text-white'
              }`}
            >
              Live On-Chain Positions ({onChainPositions.length})
            </button>
            <button
              type="button"
              onClick={() => setLedgerTab('txs')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                ledgerTab === 'txs'
                  ? 'bg-[#18122B] dark:bg-amber-400/20 text-white dark:text-amber-200'
                  : 'text-slate-500 hover:text-[#18122B] dark:hover:text-white'
              }`}
            >
              On-Chain Tx History ({gtradeTxHistory.length})
            </button>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span>Wallet: {shortenAddress(traderAddress, 6, 4)}</span>
            <button
              type="button"
              onClick={() => void loadOnChainPositions(false)}
              disabled={positionsLoading}
              className="text-amber-700 dark:text-amber-300 font-semibold inline-flex items-center gap-1 hover:underline"
            >
              <RefreshCw className={`w-3 h-3 ${positionsLoading ? 'animate-spin' : ''}`} />
              <span>Sync Chain</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {ledgerTab === 'open' ? (
            positionsWithLivePnl.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-1">
                <Activity className="w-5 h-5 text-slate-400 mx-auto" />
                <div className="text-sm font-semibold text-[#18122B] dark:text-slate-200">
                  No open on-chain Forex positions on {chainCfg.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Verified directly on gTrade Diamond ({shortenAddress(chainCfg.diamondAddress, 6, 4)}). Any position opened via Order Ticket, Ahraxhy Bot, or Copy Desk settles real USDC here.
                </div>
              </div>
            ) : (
              <table className="w-full text-xs text-left tabular-nums">
                <thead className="bg-[#FAF8F4] dark:bg-[#110E1D] text-[10px] font-mono uppercase text-slate-500 border-b border-amber-900/8 dark:border-white/8">
                  <tr>
                    <th className="px-4 py-2.5">Pair / Side</th>
                    <th className="px-3 py-2.5 text-right">Collateral / Lev</th>
                    <th className="px-3 py-2.5 text-right">Position Size</th>
                    <th className="px-3 py-2.5 text-right">Entry</th>
                    <th className="px-3 py-2.5 text-right">Live Price</th>
                    <th className="px-3 py-2.5 text-right">On-Chain SL / TP</th>
                    <th className="px-3 py-2.5 text-right">Pips</th>
                    <th className="px-3 py-2.5 text-right">Floating P&amp;L (USDC)</th>
                    <th className="px-4 py-2.5 text-right">Settle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-amber-900/8 dark:divide-white/8">
                  {positionsWithLivePnl.map(({ pos, livePrice, pnlUsdc, roePct, pips }) => (
                    <tr key={pos.id} className="hover:bg-[#FAF8F4]/70 dark:hover:bg-[#141122]/70">
                      <td className="px-4 py-3 font-bold">
                        <div className="text-[#18122B] dark:text-white">
                          {pos.symbol} <span className="text-[10px] font-mono text-slate-400">#{pos.tradeIndex}</span>
                        </div>
                        <div
                          className={`text-[10px] font-mono uppercase ${
                            pos.side === 'buy'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-500'
                          }`}
                        >
                          {pos.side === 'buy' ? 'BUY (Long)' : 'SELL (Short)'}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono">
                        <div>{pos.collateralUsdc.toFixed(2)} USDC</div>
                        <div className="text-[10px] text-slate-500">{pos.leverage}x</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono">
                        ${pos.positionSizeUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                      </td>
                      <td className="px-3 py-3 text-right font-mono">
                        {formatForexRate(pos.entryPrice, pos.digits)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold text-[#18122B] dark:text-white">
                        {formatForexRate(livePrice, pos.digits)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[11px]">
                        <div className="text-rose-500">
                          {pos.stopLossPrice ? formatForexRate(pos.stopLossPrice, pos.digits) : '—'}
                        </div>
                        <div className="text-emerald-600 dark:text-emerald-400">
                          {pos.takeProfitPrice
                            ? formatForexRate(pos.takeProfitPrice, pos.digits)
                            : '—'}
                        </div>
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-bold ${
                          pips >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                        }`}
                      >
                        {pips >= 0 ? '+' : ''}
                        {pips.toFixed(1)}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-bold ${
                          pnlUsdc >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                        }`}
                      >
                        <div>
                          {pnlUsdc >= 0 ? '+' : ''}
                          {formatFiat(pnlUsdc, currency, false, fxRates)}
                        </div>
                        <div className="text-[10px] opacity-80">
                          {roePct >= 0 ? '+' : ''}
                          {roePct.toFixed(1)}%
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={closingPosId === pos.id}
                          onClick={() => void closeOnChainPosition(pos.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1 disabled:opacity-45"
                        >
                          {closingPosId === pos.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <X className="w-3 h-3" />
                          )}
                          <span>Close</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          ) : gtradeTxHistory.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No on-chain gTrade Forex transactions submitted yet on this wallet.
            </div>
          ) : (
            <table className="w-full text-xs text-left tabular-nums">
              <thead className="bg-[#FAF8F4] dark:bg-[#110E1D] text-[10px] font-mono uppercase text-slate-500 border-b border-amber-900/8 dark:border-white/8">
                <tr>
                  <th className="px-4 py-2.5">Action / Pair</th>
                  <th className="px-3 py-2.5">Network</th>
                  <th className="px-3 py-2.5 text-right">Collateral</th>
                  <th className="px-3 py-2.5 text-right">Status</th>
                  <th className="px-4 py-2.5 text-right">Explorer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-900/8 dark:divide-white/8">
                {gtradeTxHistory.map((tx) => {
                  const explorerBase =
                    tx.chainId === 'polygon'
                      ? GTRADE_CONTRACTS.polygon.explorerTxBase
                      : GTRADE_CONTRACTS.arbitrum.explorerTxBase;
                  return (
                    <tr key={tx.id}>
                      <td className="px-4 py-2.5 font-semibold text-[#18122B] dark:text-white">
                        {tx.note || tx.toTokenSymbol}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] capitalize text-slate-500">
                        {tx.chainId}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {tx.amount > 0 ? `${tx.amount.toFixed(2)} USDC` : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] capitalize">
                        {tx.status}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono">
                        <a
                          href={`${explorerBase}${tx.txHash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-amber-700 dark:text-amber-300 hover:underline inline-flex items-center gap-1"
                        >
                          <span>{shortenAddress(tx.txHash, 6, 4)}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
