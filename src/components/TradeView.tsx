import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeftRight,
  CandlestickChart,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Crown,
  ExternalLink,
  Globe,
  LineChart,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sprout,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { ethers } from 'ethers';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import { ChainId, FiatCurrency, TokenAsset } from '../types/wallet';
import {
  FIAT_META,
  formatFiat,
  formatTokenAmount,
  formatTokenPrice,
  getExplorerTxUrl,
  shortenAddress,
} from '../utils/cryptoEngine';
import { AhraxhyBotPanel, AhraxhySignal } from './AhraxhyBotPanel';
import { ForexTradeDesk } from './ForexTradeDesk';
import { InvestDeskPanel } from './InvestDeskPanel';
import { TokenLogo } from './TokenLogo';
import { ChartMode, formatChartPrice, OhlcvCandle, TradingChart } from './TradingChart';

const NATIVE_SENTINEL = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const EVM_CHAINS: ChainId[] = ['ethereum', 'bsc', 'polygon', 'arbitrum', 'avalanche'];
const LIFI_SUPPORTED_CHAINS: ChainId[] = [...EVM_CHAINS, 'solana'];

const ZEROX_ALLOWANCE_HOLDER = '0x0000000000001fF3684f28c0443524270C82c325';

const WRAPPED_NATIVE_CONTRACT: Partial<Record<ChainId, string>> = {
  ethereum: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  bsc: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
  polygon: '0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270',
  arbitrum: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  avalanche: '0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7',
};

const BINANCE_SYMBOL_BY_TOKEN_ID: Record<string, string> = {
  'btc-bitcoin': 'BTCUSDT',
  'eth-ethereum': 'ETHUSDT',
  'eth-arbitrum': 'ETHUSDT',
  'bnb-bsc': 'BNBUSDT',
  'sol-solana': 'SOLUSDT',
  'pol-polygon': 'POLUSDT',
  'arb-arbitrum': 'ARBUSDT',
  'avax-avalanche': 'AVAXUSDT',
  'uni-ethereum': 'UNIUSDT',
  'aave-ethereum': 'AAVEUSDT',
  'pepe-ethereum': 'PEPEUSDT',
  'cake-bsc': 'CAKEUSDT',
  'link-ethereum': 'LINKUSDT',
  'trx-tron': 'TRXUSDT',
  'ton-ton': 'TONUSDT',
  'xrp-xrpl': 'XRPUSDT',
  'doge-dogecoin': 'DOGEUSDT',
};

const STABLE_DEFAULT_BY_CHAIN: Partial<Record<ChainId, string>> = {
  ethereum: 'usdt-erc20',
  bsc: 'usdt-bep20',
  arbitrum: 'usdc-arbitrum',
  polygon: 'usdc-polygon',
};

interface MarketFeedPayload {
  source: string;
  symbol: string;
  interval: string;
  poolAddress?: string;
  poolLiquidityUsd?: number;
  ticker: {
    lastPrice: number;
    change24h: number;
    high24h: number;
    low24h: number;
    volumeBase: number;
    volumeQuote: number;
  };
  candles: OhlcvCandle[];
  orderBook: {
    bids: { price: number; qty: number }[];
    asks: { price: number; qty: number }[];
  } | null;
  recentTrades: {
    id: string;
    price: number;
    qty: number;
    quoteQty: number;
    time: number;
    side: 'buy' | 'sell';
    txHash?: string;
  }[];
}

interface QuoteResult {
  source: string;
  amountOutFormatted: number;
  minAmountOutFormatted: number;
  gasUsd: number;
  exchanges: string[];
  allowanceTarget?: string | null;
  executionDuration?: number;
  executable?: boolean;
  isBridge?: boolean;
}

const TIMEFRAMES = ['1s', '1m', '5m', '15m', '1h', '4h', '1d'] as const;
type Timeframe = (typeof TIMEFRAMES)[number];

const CURATED_PAIR_PRESETS: Array<{ label: string; baseId: string; quoteId: string; chain: ChainId }> = [
  { label: 'BNB / USDT', baseId: 'bnb-bsc', quoteId: 'usdt-bep20', chain: 'bsc' },
  { label: 'CAKE / USDT', baseId: 'cake-bsc', quoteId: 'usdt-bep20', chain: 'bsc' },
  { label: 'CAKE / BNB', baseId: 'cake-bsc', quoteId: 'bnb-bsc', chain: 'bsc' },
  { label: 'ETH / USDT', baseId: 'eth-ethereum', quoteId: 'usdt-erc20', chain: 'ethereum' },
  { label: 'ETH / USDC', baseId: 'eth-ethereum', quoteId: 'usdc-erc20', chain: 'ethereum' },
  { label: 'UNI / ETH', baseId: 'uni-ethereum', quoteId: 'eth-ethereum', chain: 'ethereum' },
  { label: 'LINK / ETH', baseId: 'link-ethereum', quoteId: 'eth-ethereum', chain: 'ethereum' },
  { label: 'PEPE / ETH', baseId: 'pepe-ethereum', quoteId: 'eth-ethereum', chain: 'ethereum' },
  { label: 'ARB / USDC', baseId: 'arb-arbitrum', quoteId: 'usdc-arbitrum', chain: 'arbitrum' },
  { label: 'POL / USDC', baseId: 'pol-polygon', quoteId: 'usdc-polygon', chain: 'polygon' },
  { label: 'AVAX / ETH', baseId: 'avax-avalanche', quoteId: 'eth-ethereum', chain: 'avalanche' },
  { label: 'SOL / USDC', baseId: 'sol-solana', quoteId: 'usdc-erc20', chain: 'solana' },
];

const SUPPORTED_CURRENCIES: FiatCurrency[] = ['USD', 'TZS', 'KES', 'NGN', 'EUR', 'GBP'];

export function TradeView() {
  const {
    activeWallet,
    walletTokens,
    walletTransactions,
    totalBalanceUsd,
    hideBalance,
    currency,
    setCurrency,
    fxRates,
    gasPricesGwei,
    zeroXConfigured,
    executeEvmDexTx,
    openReceiveModal,
    openBuyModal,
    tradeFocusTokenId,
    updateTxStatus,
    refreshLive,
    addCustomToken,
    revokeErc20Allowance,
    pushToast,
  } = useWallet();

  const activeCurrencyMeta = FIAT_META[currency] || FIAT_META.USD;
  const activeFxRate = fxRates[currency] ?? activeCurrencyMeta.defaultRate;

  const tradableTokens = useMemo(
    () => walletTokens.filter((t) => !t.marketOnly),
    [walletTokens]
  );

  const fundedTokens = useMemo(
    () =>
      tradableTokens
        .filter((t) => t.balance > 0)
        .sort((a, b) => b.balance * b.priceUsd - a.balance * a.priceUsd),
    [tradableTokens]
  );

  // Top-level market terminal mode: Forex Terminal (default) | Crypto Spot DEX
  const [marketTerminal, setMarketTerminal] = useState<'forex' | 'crypto'>('forex');
  const [pendingForexPairCode, setPendingForexPairCode] = useState<string | null>(null);
  // Primary trading desk mode: Trading | Investing | Ahraxhy Bot Pro
  const [deskTab, setDeskTab] = useState<'trade' | 'invest' | 'bot'>('trade');
  const [tradeMode, setTradeMode] = useState<'spot' | 'bridge'>('spot');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [baseId, setBaseId] = useState<string>('bnb-bsc');
  const [quoteId, setQuoteId] = useState<string>('usdt-bep20');

  // Chart & real-time market feed state (default 1m with sub-second live streaming)
  const [interval, setIntervalState] = useState<Timeframe>('1m');
  const [chartMode, setChartMode] = useState<ChartMode>('candles');
  const [showEma, setShowEma] = useState(true);
  const [showBoll, setShowBoll] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const [marketFeed, setMarketFeed] = useState<MarketFeedPayload | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [botSignalOverlay, setBotSignalOverlay] = useState<AhraxhySignal | null>(null);
  const [syncingAccount, setSyncingAccount] = useState(false);

  // Orderbook / Trades panel tabs (on mobile/smaller screens)
  const [bookTab, setBookTab] = useState<'book' | 'trades'>('book');

  // Order execution ticket state — ZERO demo prefilled amount
  const [inputUnit, setInputUnit] = useState<'fiat' | 'token'>('fiat');
  const [payAmountStr, setPayAmountStr] = useState('');
  const [slippage, setSlippage] = useState(0.5);
  const [customSlippage, setCustomSlippage] = useState('');
  const [dexQuote, setDexQuote] = useState<QuoteResult | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [activeTxTrack, setActiveTxTrack] = useState<{
    txHash: string;
    chainId: ChainId;
    status: 'pending' | 'confirmed' | 'failed';
    blockNumber?: number;
  } | null>(null);

  // Pair selector & custom contract modal
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [pairSearch, setPairSearch] = useState('');
  const [pairChainFilter, setPairChainFilter] = useState<ChainId | 'all'>('all');
  const [customContractInput, setCustomContractInput] = useState('');
  const [customContractChain, setCustomContractChain] = useState<ChainId>('bsc');
  const [inspectingCustom, setInspectingCustom] = useState(false);

  // Bottom ledger tabs
  const [ledgerTab, setLedgerTab] = useState<'trades' | 'balances' | 'allowances'>('trades');
  const [allowanceMap, setAllowanceMap] = useState<Record<string, { raw: string; formatted: number }>>({});
  const [checkingAllowances, setCheckingAllowances] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const autoSelectedWalletRef = useRef<string | null>(null);

  // Helper to load any funded wallet token directly as the active Pay asset
  const selectFundedTokenForTrade = useCallback(
    (tok: TokenAsset) => {
      if (tok.symbol === 'USDT' || tok.symbol === 'USDC') {
        const nativeMatch =
          tradableTokens.find((t) => t.chainId === tok.chainId && !t.contractAddress && t.id !== tok.id) ||
          tradableTokens.find((t) => t.chainId === tok.chainId && t.id !== tok.id);
        if (nativeMatch) {
          setTradeMode('spot');
          setSide('buy');
          setBaseId(nativeMatch.id);
          setQuoteId(tok.id);
          return;
        }
      }
      const qId =
        STABLE_DEFAULT_BY_CHAIN[tok.chainId] ||
        tradableTokens.find((t) => t.chainId === tok.chainId && t.id !== tok.id)?.id ||
        'usdt-erc20';
      const qTok = tradableTokens.find((t) => t.id === qId);
      setBaseId(tok.id);
      setQuoteId(qId);
      setTradeMode(qTok && qTok.chainId !== tok.chainId ? 'bridge' : 'spot');
      setSide('sell');
    },
    [tradableTokens]
  );

  // Sync if user jumped here from TokenDetailModal or HomeView
  useEffect(() => {
    if (!tradeFocusTokenId) return;
    const target = tradableTokens.find((t) => t.id === tradeFocusTokenId);
    if (!target) return;
    setMarketTerminal('crypto');
    autoSelectedWalletRef.current = activeWallet.id;
    if (target.symbol === 'USDT' || target.symbol === 'USDC') {
      const nativeMatch = tradableTokens.find((t) => t.chainId === target.chainId && !t.contractAddress);
      if (nativeMatch) {
        setTradeMode('spot');
        setSide('buy');
        setBaseId(nativeMatch.id);
        setQuoteId(target.id);
      }
      return;
    }
    const matchingQuoteId =
      STABLE_DEFAULT_BY_CHAIN[target.chainId] ||
      tradableTokens.find((t) => t.chainId === target.chainId && t.id !== target.id)?.id ||
      'usdt-erc20';
    const quoteTok = tradableTokens.find((t) => t.id === matchingQuoteId);
    if (quoteTok && quoteTok.chainId !== target.chainId) {
      setTradeMode('bridge');
    } else {
      setTradeMode('spot');
    }
    setBaseId(target.id);
    setQuoteId(matchingQuoteId);
  }, [tradeFocusTokenId, tradableTokens, activeWallet.id]);

  // Auto-select user's highest funded live balance once per wallet if default pair has 0 balance
  useEffect(() => {
    if (tradeFocusTokenId) return;
    if (autoSelectedWalletRef.current === activeWallet.id) return;
    if (fundedTokens.length === 0) return;
    const currentPay =
      tradeMode === 'spot' && side === 'buy'
        ? tradableTokens.find((t) => t.id === quoteId)
        : tradableTokens.find((t) => t.id === baseId);
    if (!currentPay || currentPay.balance <= 0) {
      selectFundedTokenForTrade(fundedTokens[0]);
    }
    autoSelectedWalletRef.current = activeWallet.id;
  }, [
    activeWallet.id,
    fundedTokens,
    tradeFocusTokenId,
    tradeMode,
    side,
    baseId,
    quoteId,
    tradableTokens,
    selectFundedTokenForTrade,
  ]);

  const baseToken = useMemo(
    () => tradableTokens.find((t) => t.id === baseId) || tradableTokens[0],
    [tradableTokens, baseId]
  );
  const quoteToken = useMemo(
    () => tradableTokens.find((t) => t.id === quoteId) || tradableTokens[1] || tradableTokens[0],
    [tradableTokens, quoteId]
  );

  // In Spot Buy: pay quoteToken -> receive baseToken
  // In Spot Sell / Bridge: pay baseToken -> receive quoteToken
  const payToken: TokenAsset = tradeMode === 'spot' && side === 'buy' ? quoteToken : baseToken;
  const receiveToken: TokenAsset = tradeMode === 'spot' && side === 'buy' ? baseToken : quoteToken;

  const isCrossChain = payToken.chainId !== receiveToken.chainId;
  const isEvmSameChain =
    !isCrossChain && EVM_CHAINS.includes(payToken.chainId) && payToken.id !== receiveToken.id;
  const isLiFiCrossChain =
    isCrossChain &&
    LIFI_SUPPORTED_CHAINS.includes(payToken.chainId) &&
    LIFI_SUPPORTED_CHAINS.includes(receiveToken.chainId);

  // Live currency-aware conversion between active Fiat Currency and on-chain Token units
  const payTokenPriceUsd =
    payToken.id === baseToken.id && marketFeed?.ticker.lastPrice
      ? marketFeed.ticker.lastPrice
      : payToken.priceUsd;
  const receiveTokenPriceUsd =
    receiveToken.id === baseToken.id && marketFeed?.ticker.lastPrice
      ? marketFeed.ticker.lastPrice
      : receiveToken.priceUsd;

  const payTokenPriceInCurrency = payTokenPriceUsd * activeFxRate;
  const payBalanceInCurrency = payToken.balance * payTokenPriceInCurrency;

  const rawInputNumber = parseFloat(payAmountStr);
  const validInputNumber = Number.isFinite(rawInputNumber) && rawInputNumber > 0 ? rawInputNumber : 0;

  const payAmount =
    inputUnit === 'fiat'
      ? payTokenPriceInCurrency > 0
        ? validInputNumber / payTokenPriceInCurrency
        : 0
      : validInputNumber;

  // Clamp execution amount to exact real wallet balance when user taps MAX in fiat mode
  const execPayAmount =
    payToken.balance > 0 && payAmount > payToken.balance && payAmount <= payToken.balance * 1.0005
      ? payToken.balance
      : payAmount;

  // Derive Binance symbol & on-chain pool lookup params for baseToken
  const feedQueryParams = useMemo(() => {
    const cleanBaseSym = baseToken.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const directMap = BINANCE_SYMBOL_BY_TOKEN_ID[baseToken.id];
    const binanceSym =
      directMap ||
      (cleanBaseSym && cleanBaseSym !== 'USDT' && cleanBaseSym !== 'USDC' ? `${cleanBaseSym}USDT` : 'BNBUSDT');
    const contractAddr = baseToken.contractAddress || WRAPPED_NATIVE_CONTRACT[baseToken.chainId] || '';
    return {
      symbol: binanceSym,
      chainId: baseToken.chainId,
      contractAddress: contractAddr,
    };
  }, [baseToken]);

  const loadMarketFeed = useCallback(
    async (silent = false) => {
      if (!silent) setFeedLoading(true);
      try {
        const qs = new URLSearchParams({
          symbol: feedQueryParams.symbol,
          interval,
          limit: '80',
          chainId: feedQueryParams.chainId,
        });
        if (feedQueryParams.contractAddress) {
          qs.set('contractAddress', feedQueryParams.contractAddress);
        }
        const res = await fetch(`/api/trade/market-feed?${qs.toString()}`);
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Market feed HTTP ${res.status}`);
        }
        const payload = (await res.json()) as MarketFeedPayload;
        setMarketFeed(payload);
        setFeedError(null);
      } catch (err) {
        if (!silent) {
          setFeedError(err instanceof Error ? err.message : 'Unable to load live market feed');
        }
      } finally {
        if (!silent) setFeedLoading(false);
      }
    },
    [feedQueryParams, interval]
  );

  useEffect(() => {
    loadMarketFeed(false);
  }, [loadMarketFeed]);

  // Real-time sub-second SSE stream bridged from Binance Vision WebSocket so chart never stalls
  useEffect(() => {
    const isBinanceBacked = Boolean(BINANCE_SYMBOL_BY_TOKEN_ID[baseToken.id]);
    if (!isBinanceBacked) {
      setStreamConnected(false);
      // Poll on-chain DEX pools every 30s while visible for non-Binance tokens
      const pollId = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        loadMarketFeed(true);
      }, 30_000);
      return () => window.clearInterval(pollId);
    }

    let es: EventSource | null = null;
    try {
      const qs = new URLSearchParams({
        symbol: feedQueryParams.symbol,
        interval,
      });
      es = new EventSource(`/api/trade/stream?${qs.toString()}`);

      es.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as
            | { type: 'status'; connected: boolean }
            | { type: 'kline'; candle: OhlcvCandle & { isFinal?: boolean } }
            | {
                type: 'trade';
                trade: {
                  id: string;
                  price: number;
                  qty: number;
                  quoteQty: number;
                  time: number;
                  side: 'buy' | 'sell';
                };
              }
            | {
                type: 'depth';
                orderBook: {
                  bids: { price: number; qty: number }[];
                  asks: { price: number; qty: number }[];
                };
              }
            | {
                type: 'ticker';
                ticker: MarketFeedPayload['ticker'];
              };

          if (msg.type === 'status') {
            setStreamConnected(Boolean(msg.connected));
            return;
          }

          setMarketFeed((prev) => {
            if (!prev) return prev;
            if (msg.type === 'kline') {
              const incoming: OhlcvCandle = {
                time: msg.candle.time,
                open: msg.candle.open,
                high: msg.candle.high,
                low: msg.candle.low,
                close: msg.candle.close,
                volume: msg.candle.volume,
              };
              const list = prev.candles.slice();
              const last = list[list.length - 1];
              if (last && last.time === incoming.time) {
                list[list.length - 1] = incoming;
              } else if (!last || incoming.time > last.time) {
                list.push(incoming);
                if (list.length > 90) list.shift();
              }
              return {
                ...prev,
                candles: list,
                ticker: {
                  ...prev.ticker,
                  lastPrice: incoming.close,
                },
              };
            }
            if (msg.type === 'trade') {
              const nextTrades = [msg.trade, ...prev.recentTrades.slice(0, 23)];
              const list = prev.candles.slice();
              if (list.length > 0) {
                const last = { ...list[list.length - 1] };
                last.close = msg.trade.price;
                if (msg.trade.price > last.high) last.high = msg.trade.price;
                if (msg.trade.price < last.low) last.low = msg.trade.price;
                list[list.length - 1] = last;
              }
              return {
                ...prev,
                candles: list,
                ticker: {
                  ...prev.ticker,
                  lastPrice: msg.trade.price,
                },
                recentTrades: nextTrades,
              };
            }
            if (msg.type === 'depth') {
              return {
                ...prev,
                orderBook: msg.orderBook,
              };
            }
            if (msg.type === 'ticker') {
              return {
                ...prev,
                ticker: msg.ticker,
              };
            }
            return prev;
          });
        } catch {
          // ignore malformed event
        }
      };

      es.onerror = () => {
        setStreamConnected(false);
      };
    } catch {
      setStreamConnected(false);
    }

    // Periodic safety resync every 90s while visible in case of transient stream gaps
    const resyncId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      loadMarketFeed(true);
    }, 90_000);

    return () => {
      setStreamConnected(false);
      es?.close();
      window.clearInterval(resyncId);
    };
  }, [baseToken.id, feedQueryParams.symbol, interval, loadMarketFeed]);

  // Clear stale execution errors when inputs change
  useEffect(() => {
    setExecError(null);
  }, [payToken.id, receiveToken.id, payAmountStr, side, tradeMode]);

  // Live 0x DEX / LI.FI Quote Polling
  useEffect(() => {
    if ((!isEvmSameChain && !isLiFiCrossChain) || execPayAmount <= 0) {
      setDexQuote(null);
      setQuoteLoading(false);
      return;
    }

    let amountBase = '0';
    try {
      amountBase = ethers
        .parseUnits(execPayAmount.toFixed(Math.min(payToken.decimals, 8)), payToken.decimals)
        .toString();
    } catch {
      setDexQuote(null);
      return;
    }
    if (BigInt(amountBase) <= 0n) {
      setDexQuote(null);
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);

    const timer = setTimeout(() => {
      if (isEvmSameChain) {
        const tokenIn = payToken.contractAddress || NATIVE_SENTINEL;
        const tokenOut = receiveToken.contractAddress || NATIVE_SENTINEL;
        if (tokenIn.toLowerCase() === tokenOut.toLowerCase()) {
          setDexQuote(null);
          setQuoteLoading(false);
          return;
        }
        const qs = new URLSearchParams({
          chainId: payToken.chainId,
          tokenIn,
          tokenOut,
          amountIn: amountBase,
          slippage: String(slippage),
          taker: activeWallet.addresses[payToken.chainId] || activeWallet.addresses.ethereum || '',
        });
        fetch(`/api/swap/quote?${qs.toString()}`)
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              data: {
                source?: string;
                amountOut?: string;
                minAmountOut?: string;
                gasUsd?: number;
                exchanges?: string[];
                allowanceTarget?: string | null;
              } | null
            ) => {
              if (cancelled || !data?.amountOut) {
                if (!cancelled) setDexQuote(null);
                return;
              }
              const outNum = Number(ethers.formatUnits(data.amountOut, receiveToken.decimals));
              const minOutNum = data.minAmountOut
                ? Number(ethers.formatUnits(data.minAmountOut, receiveToken.decimals))
                : outNum * (1 - slippage / 100);
              setDexQuote({
                source: data.source || '0x DEX v2',
                amountOutFormatted: outNum,
                minAmountOutFormatted: minOutNum,
                gasUsd: data.gasUsd || 0,
                exchanges: data.exchanges || [],
                allowanceTarget: data.allowanceTarget || null,
                executable: zeroXConfigured,
                isBridge: false,
              });
            }
          )
          .catch(() => {
            if (!cancelled) setDexQuote(null);
          })
          .finally(() => {
            if (!cancelled) setQuoteLoading(false);
          });
      } else if (isLiFiCrossChain) {
        const fromTok =
          payToken.chainId === 'solana'
            ? payToken.contractAddress || '11111111111111111111111111111111'
            : payToken.contractAddress || NATIVE_SENTINEL;
        const toTok =
          receiveToken.chainId === 'solana'
            ? receiveToken.contractAddress || '11111111111111111111111111111111'
            : receiveToken.contractAddress || NATIVE_SENTINEL;
        const qs = new URLSearchParams({
          fromChain: payToken.chainId,
          toChain: receiveToken.chainId,
          fromToken: fromTok,
          toToken: toTok,
          fromAmount: amountBase,
          fromAddress: activeWallet.addresses[payToken.chainId] || '',
          toAddress: activeWallet.addresses[receiveToken.chainId] || '',
          slippage: String(slippage),
        });
        fetch(`/api/bridge/quote?${qs.toString()}`)
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              data: {
                source?: string;
                tool?: string;
                amountOut?: string;
                minAmountOut?: string;
                gasUsd?: number;
                executionDuration?: number;
                approvalAddress?: string | null;
                executable?: boolean;
              } | null
            ) => {
              if (cancelled || !data?.amountOut) {
                if (!cancelled) setDexQuote(null);
                return;
              }
              const outNum = Number(ethers.formatUnits(data.amountOut, receiveToken.decimals));
              const minOutNum = data.minAmountOut
                ? Number(ethers.formatUnits(data.minAmountOut, receiveToken.decimals))
                : outNum * (1 - slippage / 100);
              setDexQuote({
                source: data.source || 'LI.FI Bridge',
                amountOutFormatted: outNum,
                minAmountOutFormatted: minOutNum,
                gasUsd: data.gasUsd || 0,
                exchanges: data.tool ? [data.tool] : ['LI.FI Bridge'],
                executionDuration: data.executionDuration || 0,
                allowanceTarget: data.approvalAddress || null,
                executable: Boolean(data.executable && EVM_CHAINS.includes(payToken.chainId)),
                isBridge: true,
              });
            }
          )
          .catch(() => {
            if (!cancelled) setDexQuote(null);
          })
          .finally(() => {
            if (!cancelled) setQuoteLoading(false);
          });
      }
    }, 380);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    isEvmSameChain,
    isLiFiCrossChain,
    payToken,
    receiveToken,
    execPayAmount,
    slippage,
    activeWallet.addresses,
    zeroXConfigured,
  ]);

  // Poll pending on-chain transaction receipt automatically
  useEffect(() => {
    if (!activeTxTrack || activeTxTrack.status !== 'pending') return;
    if (!EVM_CHAINS.includes(activeTxTrack.chainId)) return;

    let cancelled = false;
    const pollId = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/trade/tx-status?chainId=${encodeURIComponent(activeTxTrack.chainId)}&txHash=${encodeURIComponent(
            activeTxTrack.txHash
          )}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { status?: string; blockNumber?: number };
        if (cancelled) return;
        if (data.status === 'confirmed' || data.status === 'failed') {
          const finalStatus = data.status;
          setActiveTxTrack((prev) =>
            prev ? { ...prev, status: finalStatus, blockNumber: data.blockNumber } : null
          );
          updateTxStatus(activeTxTrack.txHash, finalStatus, data.blockNumber);
          refreshLive();
          pushToast(
            finalStatus === 'confirmed'
              ? `Trade confirmed in Block #${data.blockNumber}`
              : 'On-chain trade reverted',
            finalStatus === 'confirmed' ? 'success' : 'error'
          );
        }
      } catch {
        // retry on next interval
      }
    }, 8_000);

    return () => {
      cancelled = true;
      window.clearInterval(pollId);
    };
  }, [activeTxTrack, updateTxStatus, refreshLive, pushToast]);

  // Load real on-chain ERC20 allowances for 0x AllowanceHolder when switching to Allowances tab
  const loadAllowances = useCallback(async () => {
    const owner = activeWallet.addresses.ethereum;
    if (!owner) return;
    const erc20s = tradableTokens.filter((t) => t.contractAddress && EVM_CHAINS.includes(t.chainId));
    setCheckingAllowances(true);
    try {
      const results = await Promise.all(
        erc20s.map(async (tok) => {
          try {
            const res = await fetch('/api/chain/erc20-allowance', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chainId: tok.chainId,
                tokenAddress: tok.contractAddress,
                ownerAddress: owner,
                spenderAddress: ZEROX_ALLOWANCE_HOLDER,
              }),
            });
            const data = (await res.json()) as { allowance?: string };
            const raw = data.allowance || '0';
            const formatted = Number(ethers.formatUnits(raw, tok.decimals));
            return [tok.id, { raw, formatted }] as const;
          } catch {
            return [tok.id, { raw: '0', formatted: 0 }] as const;
          }
        })
      );
      setAllowanceMap(Object.fromEntries(results));
    } finally {
      setCheckingAllowances(false);
    }
  }, [activeWallet.addresses.ethereum, tradableTokens]);

  useEffect(() => {
    if (ledgerTab === 'allowances') {
      loadAllowances();
    }
  }, [ledgerTab, loadAllowances]);

  const spotPriceUsd = marketFeed?.ticker.lastPrice || baseToken.priceUsd;
  const change24h = marketFeed?.ticker.change24h ?? baseToken.change24h;
  const priceUp = change24h >= 0;

  const payUsd = execPayAmount * payTokenPriceUsd;
  const fallbackOut =
    receiveTokenPriceUsd > 0 && payTokenPriceUsd > 0 ? payUsd / receiveTokenPriceUsd : 0;
  const receiveAmount = dexQuote ? dexQuote.amountOutFormatted : fallbackOut;
  const receiveUsd = receiveAmount * receiveTokenPriceUsd;
  const minReceived = dexQuote ? dexQuote.minAmountOutFormatted : receiveAmount * (1 - slippage / 100);
  const effectiveRate = execPayAmount > 0 && receiveAmount > 0 ? receiveAmount / execPayAmount : 0;

  const gwei = gasPricesGwei[payToken.chainId];
  const estGasUsd = dexQuote?.gasUsd
    ? dexQuote.gasUsd
    : EVM_CHAINS.includes(payToken.chainId) && gwei
    ? ((gwei * 150000) / 1e9) *
      (walletTokens.find((t) => t.chainId === payToken.chainId && !t.contractAddress)?.priceUsd || 0)
    : 0;

  const insufficient =
    execPayAmount > 0 && (payToken.balance <= 0 || execPayAmount > payToken.balance * 1.0000001);
  const canDirectExecute =
    activeWallet.type !== 'watchOnly' &&
    execPayAmount > 0 &&
    !insufficient &&
    ((isEvmSameChain && zeroXConfigured) ||
      (isLiFiCrossChain && EVM_CHAINS.includes(payToken.chainId)));

  const handleToggleInputUnit = (nextUnit: 'fiat' | 'token') => {
    if (nextUnit === inputUnit) return;
    setInputUnit(nextUnit);
    if (!payAmountStr.trim() || validInputNumber <= 0) return;
    if (nextUnit === 'fiat') {
      const fiatVal = payAmount * payTokenPriceInCurrency;
      const dec = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
      setPayAmountStr(fiatVal > 0 ? fiatVal.toFixed(dec) : '');
    } else {
      setPayAmountStr(payAmount > 0 ? String(Number(payAmount.toFixed(6))) : '');
    }
  };

  const handleApplyBalancePct = (pct: number) => {
    if (payToken.balance <= 0) {
      setPayAmountStr('');
      return;
    }
    if (inputUnit === 'fiat' && payTokenPriceInCurrency > 0) {
      const rawFiat = payBalanceInCurrency * pct;
      const dec = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
      const factor = 10 ** dec;
      const floored = Math.floor(rawFiat * factor) / factor;
      setPayAmountStr(floored > 0 ? floored.toFixed(dec) : '');
    } else {
      const factor = 1e6;
      const floored = Math.floor(payToken.balance * pct * factor) / factor;
      setPayAmountStr(floored > 0 ? String(floored) : '');
    }
  };

  const handleSyncAccountBalances = async () => {
    setSyncingAccount(true);
    try {
      await refreshLive();
    } finally {
      setSyncingAccount(false);
    }
  };

  const handleExecuteTrade = async () => {
    if (!canDirectExecute || executing) return;
    setExecuting(true);
    setExecError(null);
    setActiveTxTrack(null);

    try {
      const amountBase = ethers
        .parseUnits(execPayAmount.toFixed(Math.min(payToken.decimals, 8)), payToken.decimals)
        .toString();

      if (isEvmSameChain) {
        const tokenIn = payToken.contractAddress || NATIVE_SENTINEL;
        const tokenOut = receiveToken.contractAddress || NATIVE_SENTINEL;
        const qs = new URLSearchParams({
          chainId: payToken.chainId,
          tokenIn,
          tokenOut,
          amountIn: amountBase,
          slippage: String(slippage),
          taker: activeWallet.addresses[payToken.chainId],
          mode: 'tx',
        });
        const res = await fetch(`/api/swap/quote?${qs.toString()}`);
        const data = (await res.json()) as {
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
          error?: string;
        };
        if (!res.ok || !data.transaction?.to || !data.transaction?.data) {
          throw new Error(data.error || '0x DEX did not return executable transaction data');
        }
        const outNum = data.amountOut
          ? Number(ethers.formatUnits(data.amountOut, receiveToken.decimals))
          : receiveAmount;
        const execRes = await executeEvmDexTx({
          chainId: payToken.chainId,
          fromToken: payToken,
          toToken: receiveToken,
          amountIn: execPayAmount,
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
          providerLabel: data.source || '0x DEX v2',
          isBridge: false,
        });
        if (!execRes.ok) throw new Error(execRes.error || 'Trade execution failed');
        if (execRes.txHash) {
          setActiveTxTrack({
            txHash: execRes.txHash,
            chainId: payToken.chainId,
            status: 'pending',
          });
        }
      } else if (isLiFiCrossChain) {
        const fromTok = payToken.contractAddress || NATIVE_SENTINEL;
        const toTok =
          receiveToken.chainId === 'solana'
            ? receiveToken.contractAddress || '11111111111111111111111111111111'
            : receiveToken.contractAddress || NATIVE_SENTINEL;
        const qs = new URLSearchParams({
          fromChain: payToken.chainId,
          toChain: receiveToken.chainId,
          fromToken: fromTok,
          toToken: toTok,
          fromAmount: amountBase,
          fromAddress: activeWallet.addresses[payToken.chainId],
          toAddress: activeWallet.addresses[receiveToken.chainId],
          slippage: String(slippage),
          mode: 'tx',
        });
        const res = await fetch(`/api/bridge/quote?${qs.toString()}`);
        const data = (await res.json()) as {
          source?: string;
          amountOut?: string;
          approvalAddress?: string | null;
          transactionRequest?: {
            to?: string;
            data?: string;
            value?: string;
            gasLimit?: string;
            gasPrice?: string;
          };
          error?: string;
        };
        if (!res.ok || !data.transactionRequest?.to || !data.transactionRequest?.data) {
          throw new Error(data.error || 'LI.FI Bridge did not return executable payload');
        }
        const outNum = data.amountOut
          ? Number(ethers.formatUnits(data.amountOut, receiveToken.decimals))
          : receiveAmount;
        const execRes = await executeEvmDexTx({
          chainId: payToken.chainId,
          fromToken: payToken,
          toToken: receiveToken,
          amountIn: execPayAmount,
          amountInWei: amountBase,
          expectedOut: outNum,
          allowanceTarget: data.approvalAddress,
          txData: {
            to: data.transactionRequest.to,
            data: data.transactionRequest.data,
            value: data.transactionRequest.value,
            gasLimit: data.transactionRequest.gasLimit,
            gasPrice: data.transactionRequest.gasPrice,
          },
          providerLabel: data.source || 'LI.FI Bridge',
          isBridge: true,
        });
        if (!execRes.ok) throw new Error(execRes.error || 'Bridge execution failed');
        if (execRes.txHash) {
          setActiveTxTrack({
            txHash: execRes.txHash,
            chainId: payToken.chainId,
            status: 'pending',
          });
        }
      }
    } catch (err) {
      setExecError(err instanceof Error ? err.message : 'Unable to execute live trade');
    } finally {
      setExecuting(false);
    }
  };

  const handleSelectPreset = (preset: (typeof CURATED_PAIR_PRESETS)[number]) => {
    setBaseId(preset.baseId);
    setQuoteId(preset.quoteId);
    setTradeMode(preset.chain === 'solana' ? 'bridge' : 'spot');
    setPairModalOpen(false);
  };

  const handleLoadCustomContract = async () => {
    const addr = customContractInput.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) {
      pushToast('Enter a valid 0x ERC-20 / BEP-20 contract address', 'error');
      return;
    }
    setInspectingCustom(true);
    try {
      const existing = tradableTokens.find(
        (t) =>
          t.chainId === customContractChain &&
          t.contractAddress?.toLowerCase() === addr.toLowerCase()
      );
      if (existing) {
        const quoteMatch = STABLE_DEFAULT_BY_CHAIN[existing.chainId] || `${existing.chainId === 'bsc' ? 'bnb-bsc' : 'eth-ethereum'}`;
        setBaseId(existing.id);
        setQuoteId(quoteMatch);
        setTradeMode('spot');
        setPairModalOpen(false);
        return;
      }

      const res = await fetch('/api/chain/inspect-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId: customContractChain, contractAddress: addr }),
      });
      const data = (await res.json()) as {
        name?: string;
        symbol?: string;
        decimals?: number;
        priceUsd?: number;
        change24h?: number;
        error?: string;
      };
      if (!res.ok || !data.symbol) {
        throw new Error(data.error || 'Contract metadata could not be verified on-chain');
      }
      const createdId = addCustomToken({
        chainId: customContractChain,
        contractAddress: addr,
        name: data.name || data.symbol,
        symbol: data.symbol,
        decimals: data.decimals ?? 18,
        priceUsd: data.priceUsd || 0,
        change24h: data.change24h || 0,
      });
      const quoteMatch =
        STABLE_DEFAULT_BY_CHAIN[customContractChain] ||
        tradableTokens.find((t) => t.chainId === customContractChain)?.id ||
        'bnb-bsc';
      setBaseId(createdId);
      setQuoteId(quoteMatch);
      setTradeMode('spot');
      setCustomContractInput('');
      setPairModalOpen(false);
      pushToast(`Loaded ${data.symbol} live DEX market`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load contract', 'error');
    } finally {
      setInspectingCustom(false);
    }
  };

  const tradeHistory = useMemo(
    () => walletTransactions.filter((tx) => tx.type === 'swap' || tx.type === 'contract'),
    [walletTransactions]
  );

  const filteredTokensForPairModal = useMemo(() => {
    return tradableTokens.filter((t) => {
      if (pairChainFilter !== 'all' && t.chainId !== pairChainFilter) return false;
      if (!pairSearch.trim()) return true;
      const q = pairSearch.toLowerCase();
      return (
        t.symbol.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.contractAddress || '').toLowerCase().includes(q)
      );
    });
  }, [tradableTokens, pairChainFilter, pairSearch]);

  // Compute order book spread and max cumulative depth bar widths
  const asksAsc = useMemo(() => {
    const raw = marketFeed?.orderBook?.asks || [];
    return raw.slice(0, 8).slice().reverse();
  }, [marketFeed]);
  const bidsDesc = useMemo(() => {
    return (marketFeed?.orderBook?.bids || []).slice(0, 8);
  }, [marketFeed]);
  const maxBookQty = useMemo(() => {
    const all = [...asksAsc, ...bidsDesc].map((x) => x.qty);
    return Math.max(...all, 1e-9);
  }, [asksAsc, bidsDesc]);

  const lowestAsk = asksAsc.length > 0 ? asksAsc[asksAsc.length - 1].price : 0;
  const highestBid = bidsDesc.length > 0 ? bidsDesc[0].price : 0;
  const spreadAbs = lowestAsk > 0 && highestBid > 0 ? lowestAsk - highestBid : 0;
  const spreadPct = lowestAsk > 0 ? (spreadAbs / lowestAsk) * 100 : 0;

  return (
    <div className="space-y-4">
      {/* MARKET TERMINAL SWITCHER: FOREX TERMINAL (PRIMARY) | CRYPTO SPOT DEX */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 text-xs font-bold">
          <button
            type="button"
            onClick={() => setMarketTerminal('forex')}
            className={`px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 transition-colors ${
              marketTerminal === 'forex'
                ? 'royal-gold-cta'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#18122B] dark:hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Forex Terminal</span>
          </button>
          <button
            type="button"
            onClick={() => setMarketTerminal('crypto')}
            className={`px-3.5 py-2 rounded-lg inline-flex items-center gap-1.5 transition-colors ${
              marketTerminal === 'crypto'
                ? 'royal-gold-cta'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#18122B] dark:hover:text-white'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Crypto Spot DEX</span>
          </button>
        </div>
        <div className="text-xs text-slate-500 dark:text-amber-100/65">
          {marketTerminal === 'forex'
            ? '15 Global FX Pairs · Major, Minor & Exotic · 6 Trading Styles · Ahraxhy Bot PRO'
            : 'Non-Custodial On-Chain Spot DEX (0x / LI.FI) · Ahraxhy Bot PRO'}
        </div>
      </div>

      {marketTerminal === 'forex' ? (
        <ForexTradeDesk
          fallbackBaseToken={baseToken}
          fallbackQuoteToken={quoteToken}
          initialPairCode={pendingForexPairCode || undefined}
          onSwitchToCryptoBot={() => {
            setMarketTerminal('crypto');
            setDeskTab('bot');
          }}
          onSelectCryptoPair={(clickedPair) => {
            const baseSym = clickedPair.split('/')[0]?.toUpperCase() || '';
            const match = tradableTokens.find(
              (t) => t.symbol.toUpperCase() === baseSym || (baseSym === 'POL' && t.symbol.toUpperCase() === 'MATIC')
            );
            if (match) setBaseId(match.id);
            setMarketTerminal('crypto');
            setDeskTab('bot');
          }}
        />
      ) : (
        <>
      {/* 1. LIVE MARKET TICKER BAR */}
      <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <button
            type="button"
            onClick={() => setPairModalOpen(true)}
            className="flex items-center gap-3 text-left group"
          >
            <TokenLogo
              symbol={baseToken.symbol}
              chainId={baseToken.chainId}
              imageUrl={baseToken.imageUrl}
              size={34}
              showChainBadge
            />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-display text-xl font-bold text-[#18122B] dark:text-[#FAF5E8] whitespace-nowrap">
                  {baseToken.symbol} / {quoteToken.symbol}
                </span>
                <ChevronDown className="w-4 h-4 text-amber-600 dark:text-amber-300 group-hover:translate-y-0.5 transition-transform" />
              </div>
              <div className="text-[11px] text-slate-500 dark:text-amber-100/60 whitespace-nowrap">
                {NETWORKS[baseToken.chainId].name} · {NETWORKS[baseToken.chainId].standard}
              </div>
            </div>
          </button>

          <div className="h-8 w-px bg-amber-900/10 dark:bg-amber-400/15 hidden sm:block" />

          <div className="tabular-nums font-mono">
            <div
              className={`text-lg sm:text-xl font-bold ${
                priceUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
              }`}
            >
              {spotPriceUsd > 0 ? formatTokenPrice(spotPriceUsd, currency, fxRates) : '—'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {currency !== 'USD' && spotPriceUsd > 0
                ? `$${formatChartPrice(spotPriceUsd)} USD`
                : `Live ${currency} Spot`}
            </div>
          </div>

          <div className="hidden md:flex items-center gap-5 text-xs tabular-nums">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">24h Change</div>
              <div
                className={`font-mono font-semibold inline-flex items-center gap-0.5 ${
                  priceUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                }`}
              >
                {priceUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                <span>
                  {priceUp ? '+' : ''}
                  {change24h.toFixed(2)}%
                </span>
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">24h High ({currency})</div>
              <div className="font-mono font-semibold text-[#18122B] dark:text-white">
                {marketFeed?.ticker.high24h
                  ? formatTokenPrice(marketFeed.ticker.high24h, currency, fxRates)
                  : '—'}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">24h Low ({currency})</div>
              <div className="font-mono font-semibold text-[#18122B] dark:text-white">
                {marketFeed?.ticker.low24h
                  ? formatTokenPrice(marketFeed.ticker.low24h, currency, fxRates)
                  : '—'}
              </div>
            </div>

            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">24h Vol ({currency})</div>
              <div className="font-mono font-semibold text-[#18122B] dark:text-white">
                {marketFeed?.ticker.volumeQuote
                  ? `${activeCurrencyMeta.symbol}${((marketFeed.ticker.volumeQuote * activeFxRate) / 1e6).toFixed(2)}M`
                  : baseToken.volume24hUsd > 0
                  ? `${activeCurrencyMeta.symbol}${((baseToken.volume24hUsd * activeFxRate) / 1e6).toFixed(1)}M`
                  : '—'}
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 text-xs">
          <div className="hidden sm:flex items-center gap-2 text-slate-500 dark:text-amber-100/65 whitespace-nowrap">
            <span
              className={`w-2 h-2 rounded-full ${
                streamConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span>
              {streamConnected
                ? 'Live Global Stream (Real-Time)'
                : marketFeed?.source || 'Connecting Live Feed'}
            </span>
            {gwei !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">
                  {NETWORKS[payToken.chainId].shortName} {gwei} {NETWORKS[payToken.chainId].gasUnit}
                </span>
              </>
            )}
          </div>
          <select
            aria-label="Select trading currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as FiatCurrency)}
            className="h-9 px-2.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/18 text-xs font-mono font-bold text-[#18122B] dark:text-amber-200 focus:outline-none"
          >
            {SUPPORTED_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => loadMarketFeed(false)}
            disabled={feedLoading}
            aria-label="Refresh live feed"
            className="h-9 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/18 text-xs font-semibold text-[#18122B] dark:text-amber-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${feedLoading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </section>

      {/* 2. MAIN 3-ZONE LIVE TERMINAL WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_350px] xl:grid-cols-[minmax(0,1fr)_280px_355px] gap-4 items-start">
        {/* LEFT: LIVE OHLCV CANDLESTICK CHART */}
        <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-amber-900/8 dark:border-amber-400/12">
            {/* Timeframes */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setIntervalState(tf)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-semibold transition-colors ${
                    interval === tf
                      ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {/* Chart style & Real Mathematical Indicators */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
                <button
                  type="button"
                  onClick={() => setChartMode('candles')}
                  aria-label="Candlestick view"
                  className={`px-2 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                    chartMode === 'candles'
                      ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200'
                      : 'text-slate-500'
                  }`}
                >
                  <CandlestickChart className="w-3.5 h-3.5" />
                  <span>Candles</span>
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('line')}
                  aria-label="Line view"
                  className={`px-2 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
                    chartMode === 'line'
                      ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200'
                      : 'text-slate-500'
                  }`}
                >
                  <LineChart className="w-3.5 h-3.5" />
                  <span>Line</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowEma((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                  showEma
                    ? 'border-amber-500/45 bg-amber-500/12 text-amber-700 dark:text-amber-200'
                    : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                }`}
              >
                EMA
              </button>
              <button
                type="button"
                onClick={() => setShowBoll((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                  showBoll
                    ? 'border-violet-500/45 bg-violet-500/12 text-violet-700 dark:text-violet-200'
                    : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                }`}
              >
                BOLL
              </button>
              <button
                type="button"
                onClick={() => setShowRsi((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                  showRsi
                    ? 'border-sky-500/45 bg-sky-500/12 text-sky-700 dark:text-sky-200'
                    : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                }`}
              >
                RSI
              </button>
            </div>
          </div>

          {feedError && (!marketFeed || marketFeed.candles.length === 0) ? (
            <div className="h-[340px] flex flex-col items-center justify-center gap-3 text-center px-4">
              <p className="text-xs text-rose-500">{feedError}</p>
              <button
                type="button"
                onClick={() => loadMarketFeed(false)}
                className="px-4 py-2 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] text-xs font-semibold text-[#18122B] dark:text-amber-200"
              >
                Retry Live Feed
              </button>
            </div>
          ) : (
            <TradingChart
              candles={marketFeed?.candles || []}
              mode={chartMode}
              showEma={showEma}
              showBoll={showBoll}
              showRsi={showRsi}
              loading={feedLoading}
              pairLabel={`${baseToken.symbol}/${quoteToken.symbol}`}
              currencySymbol={activeCurrencyMeta.symbol}
              fxRate={activeFxRate}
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
        </section>

        {/* MIDDLE: REAL ORDER BOOK & LIVE MARKET TRADES TAPE */}
        <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/18 p-4 space-y-3 lg:order-3 xl:order-2">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-amber-900/8 dark:border-amber-400/12">
            <div className="grid grid-cols-2 w-full gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
              <button
                type="button"
                onClick={() => setBookTab('book')}
                className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  bookTab === 'book'
                    ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {marketFeed?.orderBook ? 'Order Book' : 'Pool Depth'}
              </button>
              <button
                type="button"
                onClick={() => setBookTab('trades')}
                className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  bookTab === 'trades'
                    ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Market Trades
              </button>
            </div>
          </div>

          {bookTab === 'book' ? (
            marketFeed?.orderBook ? (
              <div className="space-y-1.5 font-mono text-[11px] tabular-nums">
                <div className="flex justify-between text-[10px] text-slate-400 px-1">
                  <span>Price ({currency})</span>
                  <span>Qty ({baseToken.symbol})</span>
                </div>

                {/* ASKS */}
                <div className="space-y-0.5">
                  {asksAsc.map((row, idx) => {
                    const widthPct = Math.min(100, (row.qty / maxBookQty) * 100);
                    return (
                      <div
                        key={`ask-${idx}`}
                        className="relative flex items-center justify-between px-1.5 py-0.5 rounded overflow-hidden"
                      >
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-rose-500/12 pointer-events-none"
                          style={{ width: `${widthPct}%` }}
                        />
                        <span className="relative z-10 text-rose-500 font-medium">
                          {activeCurrencyMeta.symbol}{formatChartPrice(row.price * activeFxRate)}
                        </span>
                        <span className="relative z-10 text-slate-700 dark:text-slate-300">
                          {row.qty >= 100 ? row.qty.toFixed(1) : row.qty.toFixed(4)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* SPREAD BAR */}
                <div className="my-1.5 px-2 py-2 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
                  <span
                    className={`text-sm font-bold ${
                      priceUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                    }`}
                  >
                    {formatTokenPrice(spotPriceUsd, currency, fxRates)}
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-amber-100/60">
                    Spread {spreadPct.toFixed(3)}%
                  </span>
                </div>

                {/* BIDS */}
                <div className="space-y-0.5">
                  {bidsDesc.map((row, idx) => {
                    const widthPct = Math.min(100, (row.qty / maxBookQty) * 100);
                    return (
                      <div
                        key={`bid-${idx}`}
                        className="relative flex items-center justify-between px-1.5 py-0.5 rounded overflow-hidden"
                      >
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-emerald-500/12 pointer-events-none"
                          style={{ width: `${widthPct}%` }}
                        />
                        <span className="relative z-10 text-emerald-600 dark:text-emerald-400 font-medium">
                          {activeCurrencyMeta.symbol}{formatChartPrice(row.price * activeFxRate)}
                        </span>
                        <span className="relative z-10 text-slate-700 dark:text-slate-300">
                          {row.qty >= 100 ? row.qty.toFixed(1) : row.qty.toFixed(4)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs py-2">
                <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-amber-400/15 p-3.5 space-y-2">
                  <div className="font-semibold text-[#18122B] dark:text-amber-100">
                    On-Chain AMM Liquidity Pool
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Reserve TVL</span>
                    <span className="font-mono font-semibold text-[#18122B] dark:text-white tabular-nums">
                      {marketFeed?.poolLiquidityUsd
                        ? formatFiat(marketFeed.poolLiquidityUsd, currency, false, fxRates)
                        : 'Live DEX Pool'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">24h Pool Volume</span>
                    <span className="font-mono font-semibold text-[#18122B] dark:text-white tabular-nums">
                      {marketFeed?.ticker.volumeQuote
                        ? formatFiat(marketFeed.ticker.volumeQuote, currency, false, fxRates)
                        : '—'}
                    </span>
                  </div>
                  {marketFeed?.poolAddress && (
                    <div className="flex justify-between">
                      <span className="text-slate-500 dark:text-slate-400">Pool Contract</span>
                      <span className="font-mono text-amber-700 dark:text-amber-300">
                        {shortenAddress(marketFeed.poolAddress, 6, 4)}
                      </span>
                    </div>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  This token settles on-chain through AMM liquidity pools rather than a centralized order book. Switch to Market Trades to inspect live on-chain swaps.
                </p>
              </div>
            )
          ) : (
            <div className="space-y-1 font-mono text-[11px] tabular-nums max-h-[348px] overflow-y-auto pr-0.5">
              <div className="flex justify-between text-[10px] text-slate-400 px-1 pb-1">
                <span>Price ({currency})</span>
                <span>Amount</span>
                <span>Time</span>
              </div>
              {(marketFeed?.recentTrades || []).length === 0 ? (
                <div className="py-10 text-center text-xs font-sans text-slate-400">
                  Waiting for live market prints...
                </div>
              ) : (
                marketFeed?.recentTrades.map((tr) => (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between px-1.5 py-1 rounded hover:bg-amber-500/5"
                  >
                    <span
                      className={
                        tr.side === 'buy'
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'text-rose-500 font-medium'
                      }
                    >
                      {activeCurrencyMeta.symbol}{formatChartPrice(tr.price * activeFxRate)}
                    </span>
                    <span className="text-slate-700 dark:text-slate-300">
                      {tr.qty >= 100 ? tr.qty.toFixed(1) : tr.qty.toFixed(4)}
                    </span>
                    {tr.txHash ? (
                      <a
                        href={getExplorerTxUrl(baseToken.chainId, tr.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-amber-600 dark:text-amber-300 hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>
                          {new Date(tr.time).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    ) : (
                      <span className="text-slate-400">
                        {new Date(tr.time).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* RIGHT: EXCLUSIVE IN-APP TRADING, INVESTING & AHRAXHY BOT PRO DESK */}
        <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/15 dark:border-amber-400/22 royal-violet-glow p-4 sm:p-5 space-y-4 lg:order-2 xl:order-3">
          {/* 3-MODE EXECUTIVE TERMINAL SWITCH: TRADING | INVESTING | AHRAXHY BOT PRO */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/10 dark:border-amber-400/15">
            <button
              type="button"
              onClick={() => setDeskTab('trade')}
              className={`py-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                deskTab === 'trade'
                  ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <CandlestickChart className="w-3.5 h-3.5" />
              <span>Trade</span>
            </button>
            <button
              type="button"
              onClick={() => setDeskTab('invest')}
              className={`py-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                deskTab === 'invest'
                  ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Sprout className="w-3.5 h-3.5" />
              <span>Invest</span>
            </button>
            <button
              type="button"
              onClick={() => setDeskTab('bot')}
              className={`py-2 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition-colors ${
                deskTab === 'bot'
                  ? 'bg-[#18122B] text-amber-300 dark:bg-amber-400/20 dark:text-amber-200 shadow-sm'
                  : 'text-amber-700 dark:text-amber-300/80'
              }`}
            >
              <Crown className="w-3.5 h-3.5" />
              <span>Ahraxhy Bot</span>
            </button>
          </div>

          {/* LIVE ACCOUNT BALANCE READER */}
          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-amber-400/15 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 shrink-0" />
                <span className="text-xs font-semibold text-[#18122B] dark:text-amber-100 truncate">
                  {activeWallet.name}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs font-mono font-bold tabular-nums text-[#18122B] dark:text-white">
                  {formatFiat(totalBalanceUsd, currency, hideBalance, fxRates)}
                </span>
                <button
                  type="button"
                  onClick={handleSyncAccountBalances}
                  disabled={syncingAccount}
                  aria-label="Sync live wallet balances"
                  className="p-1 rounded-lg text-slate-500 hover:text-amber-600 dark:hover:text-amber-300"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingAccount ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {fundedTokens.length > 0 ? (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {fundedTokens.slice(0, 5).map((tok) => {
                  const isPaying = payToken.id === tok.id;
                  return (
                    <button
                      key={`funded-${tok.id}`}
                      type="button"
                      onClick={() => selectFundedTokenForTrade(tok)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-mono tabular-nums whitespace-nowrap border transition-colors ${
                        isPaying
                          ? 'border-amber-500 bg-amber-500/15 text-[#18122B] dark:text-amber-100 font-semibold'
                          : 'border-amber-900/10 dark:border-white/10 bg-white dark:bg-[#0B0915] text-slate-600 dark:text-slate-300 hover:border-amber-400/50'
                      }`}
                    >
                      {tok.symbol} {formatTokenAmount(tok.balance, hideBalance, 4)}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Live on-chain balance: 0 ({currency})</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openReceiveModal(payToken.id)}
                    className="font-semibold text-amber-700 dark:text-amber-300 hover:underline"
                  >
                    Deposit
                  </button>
                  <button
                    type="button"
                    onClick={() => openBuyModal(payToken.id)}
                    className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Buy {currency}
                  </button>
                </div>
              </div>
            )}
          </div>

          {deskTab === 'bot' ? (
            <AhraxhyBotPanel
              baseToken={baseToken}
              quoteToken={quoteToken}
              binanceSymbol={feedQueryParams.symbol}
              interval={interval}
              candles={marketFeed?.candles || []}
              orderBook={marketFeed?.orderBook || null}
              spotPriceUsd={spotPriceUsd}
              onSignalUpdate={setBotSignalOverlay}
              onSelectScreenerPair={(clickedPair, clickedType) => {
                if (clickedType === 'forex') {
                  setPendingForexPairCode(clickedPair.replace(/[^A-Z]/gi, '').toUpperCase());
                  setMarketTerminal('forex');
                  return;
                }
                const baseSym = clickedPair.split('/')[0]?.toUpperCase() || '';
                const match = tradableTokens.find(
                  (t) =>
                    t.symbol.toUpperCase() === baseSym ||
                    (baseSym === 'POL' && t.symbol.toUpperCase() === 'MATIC')
                );
                if (match) {
                  setBaseId(match.id);
                }
              }}
            />
          ) : deskTab === 'invest' ? (
            <InvestDeskPanel
              baseToken={baseToken}
              quoteToken={quoteToken}
              spotPriceUsd={spotPriceUsd}
              onSelectPair={(bId, qId) => {
                setBaseId(bId);
                setQuoteId(qId);
                setTradeMode('spot');
              }}
            />
          ) : (
            <div className="space-y-4">

          {/* Mode: Spot vs Cross-Chain */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
            <button
              type="button"
              onClick={() => {
                setTradeMode('spot');
                if (baseToken.chainId !== quoteToken.chainId) {
                  const sameChainQuote =
                    STABLE_DEFAULT_BY_CHAIN[baseToken.chainId] ||
                    tradableTokens.find(
                      (t) => t.chainId === baseToken.chainId && t.id !== baseToken.id
                    )?.id;
                  if (sameChainQuote) setQuoteId(sameChainQuote);
                }
              }}
              className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                tradeMode === 'spot'
                  ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Spot DEX (0x)
            </button>
            <button
              type="button"
              onClick={() => setTradeMode('bridge')}
              className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                tradeMode === 'bridge'
                  ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Cross-Chain (LI.FI)
            </button>
          </div>

          {tradeMode === 'spot' ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSide('buy')}
                className={`py-2.5 rounded-xl text-xs font-bold border transition-all ${
                  side === 'buy'
                    ? 'bg-emerald-600 text-white border-emerald-500 shadow-[0_6px_20px_-6px_rgba(16,185,129,0.55)]'
                    : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                Buy {baseToken.symbol}
              </button>
              <button
                type="button"
                onClick={() => setSide('sell')}
                className={`py-2.5 rounded-xl text-xs font-bold border transition-all ${
                  side === 'sell'
                    ? 'bg-rose-600 text-white border-rose-500 shadow-[0_6px_20px_-6px_rgba(239,68,68,0.55)]'
                    : 'bg-[#FAF8F4] dark:bg-[#141122] border-amber-900/10 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                Sell {baseToken.symbol}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <select
                value={baseToken.id}
                onChange={(e) => setBaseId(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 text-xs font-semibold text-[#18122B] dark:text-white focus:outline-none"
              >
                {tradableTokens.map((t) => (
                  <option key={`from-${t.id}`} value={t.id}>
                    {t.symbol} ({NETWORKS[t.chainId].shortName})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  const prevBase = baseId;
                  setBaseId(quoteId);
                  setQuoteId(prevBase);
                }}
                aria-label="Swap bridge assets"
                className="w-8 h-8 rounded-lg bg-[#F5F1E8] dark:bg-[#151123] flex items-center justify-center text-amber-600 dark:text-amber-300"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
              <select
                value={quoteToken.id}
                onChange={(e) => setQuoteId(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 text-xs font-semibold text-[#18122B] dark:text-white focus:outline-none"
              >
                {tradableTokens.map((t) => (
                  <option key={`to-${t.id}`} value={t.id}>
                    {t.symbol} ({NETWORKS[t.chainId].shortName})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* PAY VESSEL WITH CURRENCY / TOKEN INPUT UNIT SWITCH */}
          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-white dark:bg-[#0B0915] border border-amber-900/10 dark:border-amber-400/15">
                <button
                  type="button"
                  onClick={() => handleToggleInputUnit('fiat')}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition-colors ${
                    inputUnit === 'fiat'
                      ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                      : 'text-slate-500'
                  }`}
                >
                  {currency}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleInputUnit('token')}
                  className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-bold transition-colors ${
                    inputUnit === 'token'
                      ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                      : 'text-slate-500'
                  }`}
                >
                  {payToken.symbol}
                </button>
              </div>
              <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px]">
                <span className="text-slate-600 dark:text-slate-300">
                  Bal:{' '}
                  {inputUnit === 'fiat'
                    ? formatFiat(payToken.balance * payTokenPriceUsd, currency, hideBalance, fxRates)
                    : `${formatTokenAmount(payToken.balance, hideBalance)} ${payToken.symbol}`}
                </span>
                {payToken.balance <= 0 && (
                  <button
                    type="button"
                    onClick={() => openReceiveModal(payToken.id)}
                    className="text-amber-700 dark:text-amber-300 font-sans font-semibold hover:underline inline-flex items-center gap-0.5"
                  >
                    <ArrowDownLeft className="w-3 h-3" />
                    <span>Deposit</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-2 shrink-0">
                <TokenLogo
                  symbol={payToken.symbol}
                  chainId={payToken.chainId}
                  imageUrl={payToken.imageUrl}
                  size={28}
                  showChainBadge
                />
                <div>
                  <div className="text-sm font-bold text-[#18122B] dark:text-white leading-tight">
                    {inputUnit === 'fiat' ? currency : payToken.symbol}
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                    {inputUnit === 'fiat'
                      ? `From ${payToken.symbol}`
                      : NETWORKS[payToken.chainId].shortName}
                  </div>
                </div>
              </div>
              <input
                type="number"
                step="any"
                min="0"
                value={payAmountStr}
                onChange={(e) => setPayAmountStr(e.target.value)}
                placeholder="0.00"
                className="flex-1 min-w-0 bg-transparent text-right text-xl font-bold font-mono tabular-nums text-[#18122B] dark:text-amber-100 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {[0.25, 0.5, 0.75, 1].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    disabled={payToken.balance <= 0}
                    onClick={() => handleApplyBalancePct(pct)}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/15 text-[11px] font-mono font-semibold text-slate-600 dark:text-amber-200/80 hover:border-amber-400/50 disabled:opacity-40"
                  >
                    {pct === 1 ? 'MAX' : `${pct * 100}%`}
                  </button>
                ))}
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 truncate">
                {inputUnit === 'fiat'
                  ? `≈ ${formatTokenAmount(execPayAmount, false, 6)} ${payToken.symbol}`
                  : `≈ ${formatFiat(payUsd, currency, false, fxRates)}`}
              </span>
            </div>
          </div>

          {/* RECEIVE VESSEL */}
          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-amber-100/60">
              <span>Receive ({receiveToken.symbol})</span>
              <span className="font-mono tabular-nums text-[11px]">
                Bal: {formatTokenAmount(receiveToken.balance, hideBalance)} (
                {formatFiat(receiveToken.balance * receiveTokenPriceUsd, currency, hideBalance, fxRates)})
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 shrink-0">
                <TokenLogo
                  symbol={receiveToken.symbol}
                  chainId={receiveToken.chainId}
                  imageUrl={receiveToken.imageUrl}
                  size={28}
                  showChainBadge
                />
                <span className="text-sm font-bold text-[#18122B] dark:text-white">
                  {receiveToken.symbol}
                </span>
              </div>
              <div className="text-right text-xl font-bold font-mono tabular-nums text-[#18122B] dark:text-amber-200 flex items-center gap-2 truncate">
                {quoteLoading && <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />}
                <span>{receiveAmount > 0 ? formatTokenAmount(receiveAmount, false, 6) : '0.00'}</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
              <span>{dexQuote ? dexQuote.source : 'Spot Reference'}</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                +{formatFiat(receiveUsd, currency, false, fxRates)}
              </span>
            </div>
          </div>

          {/* ACCOUNT SETTLEMENT BREAKDOWN (REAL DEDUCTION & PAYOUT IN USER CURRENCY) */}
          {execPayAmount > 0 && (
            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-amber-400/15 px-3.5 py-2.5 space-y-1.5 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Account Debit ({currency})</span>
                <span className="font-mono font-semibold text-rose-500">
                  -{formatFiat(payUsd, currency, false, fxRates)} ({formatTokenAmount(execPayAmount, false, 5)} {payToken.symbol})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Account Payout ({currency})</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  +{formatFiat(receiveUsd, currency, false, fxRates)} ({formatTokenAmount(receiveAmount, false, 5)} {receiveToken.symbol})
                </span>
              </div>
            </div>
          )}

          {/* SLIPPAGE CONTROLS */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">Slippage</span>
            <div className="flex items-center gap-1">
              {[0.1, 0.5, 1.0, 3.0].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    setSlippage(v);
                    setCustomSlippage('');
                  }}
                  className={`px-2 py-1 rounded-lg font-mono text-[11px] font-semibold border transition-colors ${
                    slippage === v && !customSlippage
                      ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                      : 'border-amber-900/12 dark:border-white/10 text-slate-500'
                  }`}
                >
                  {v}%
                </button>
              ))}
              <input
                type="number"
                step="0.1"
                min="0.05"
                max="15"
                value={customSlippage}
                onChange={(e) => {
                  setCustomSlippage(e.target.value);
                  const n = parseFloat(e.target.value);
                  if (Number.isFinite(n) && n >= 0.05 && n <= 15) setSlippage(n);
                }}
                placeholder="Custom"
                className="w-14 h-7 px-1.5 rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-[11px] font-mono text-center text-[#18122B] dark:text-white focus:outline-none"
              />
            </div>
          </div>

          {/* LIVE ROUTE DETAILS */}
          <div className="pt-2 border-t border-amber-900/10 dark:border-amber-400/12 space-y-1.5 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Rate</span>
              <span className="font-mono text-[#18122B] dark:text-white">
                {effectiveRate > 0
                  ? `1 ${payToken.symbol} = ${effectiveRate.toFixed(5)} ${receiveToken.symbol}`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Min. Received</span>
              <span className="font-mono text-[#18122B] dark:text-white">
                {minReceived > 0 ? `${minReceived.toFixed(6)} ${receiveToken.symbol}` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Est. Network Fee</span>
              <span className="font-mono text-[#18122B] dark:text-white">
                {estGasUsd > 0 ? formatFiat(estGasUsd, currency, false, fxRates) : 'On submit'}
              </span>
            </div>
            {dexQuote && dexQuote.exchanges.length > 0 && (
              <div className="flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 shrink-0">Liquidity Route</span>
                <span className="font-mono text-right text-amber-700 dark:text-amber-300 truncate">
                  {dexQuote.exchanges.join(' · ')}
                </span>
              </div>
            )}
          </div>

          {/* WATCH-ONLY / BALANCE WARNINGS */}
          {activeWallet.type === 'watchOnly' && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
              Watch-only wallet active. Switch to a Mnemonic or Private-Key wallet to sign live trades on-chain.
            </div>
          )}

          {insufficient && activeWallet.type !== 'watchOnly' && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>
                Insufficient {payToken.symbol} (
                {formatFiat(payToken.balance * payTokenPriceUsd, currency, false, fxRates)} /{' '}
                {formatTokenAmount(payToken.balance)} available).
              </span>
              <button
                type="button"
                onClick={() => openReceiveModal(payToken.id)}
                className="font-bold underline shrink-0"
              >
                Deposit
              </button>
            </div>
          )}

          {execError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-500">
              {execError}
            </div>
          )}

          {/* LIVE ON-CHAIN TX RECEIPT TRACKER */}
          {activeTxTrack && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3 py-2.5 text-xs space-y-1">
              <div className="flex items-center justify-between font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="inline-flex items-center gap-1.5">
                  {activeTxTrack.status === 'pending' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {activeTxTrack.status === 'pending'
                      ? 'Confirming on-chain...'
                      : activeTxTrack.status === 'confirmed'
                      ? `Confirmed in Block #${activeTxTrack.blockNumber || 'Live'}`
                      : 'Reverted on-chain'}
                  </span>
                </span>
                <a
                  href={getExplorerTxUrl(activeTxTrack.chainId, activeTxTrack.txHash)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline"
                >
                  <span>Explorer</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="font-mono text-[11px] text-slate-600 dark:text-emerald-200/80 break-all">
                {activeTxTrack.txHash}
              </div>
            </div>
          )}

          {/* EXECUTION BUTTON & FIAT CASH IN / CASH OUT */}
          <div className="space-y-2">
            {(isEvmSameChain && zeroXConfigured) ||
            (isLiFiCrossChain && EVM_CHAINS.includes(payToken.chainId)) ? (
              <button
                type="button"
                disabled={!canDirectExecute || executing || quoteLoading}
                onClick={handleExecuteTrade}
                className="w-full h-12 rounded-xl royal-gold-cta font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-45"
              >
                {executing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                <span>
                  {executing
                    ? 'Signing & Broadcasting...'
                    : execPayAmount <= 0
                    ? `Enter ${inputUnit === 'fiat' ? currency : payToken.symbol} Amount`
                    : tradeMode === 'bridge'
                    ? `Bridge ${formatFiat(payUsd, currency, false, fxRates)} Live`
                    : side === 'buy'
                    ? `Buy ${baseToken.symbol} (${formatFiat(payUsd, currency, false, fxRates)})`
                    : `Sell ${baseToken.symbol} (${formatFiat(payUsd, currency, false, fxRates)})`}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBaseId('bnb-bsc');
                  setQuoteId('usdt-bep20');
                  setTradeMode('spot');
                }}
                className="w-full h-12 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/25 font-bold text-xs text-[#18122B] dark:text-amber-200 inline-flex items-center justify-center gap-2"
              >
                <Zap className="w-4 h-4 text-amber-500" />
                <span>Switch to In-App EVM Liquidity Pair (BNB / USDT)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openBuyModal(payToken.id)}
              className="w-full h-9 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 text-xs font-semibold text-slate-600 dark:text-amber-200/85 hover:border-amber-400/45 inline-flex items-center justify-center gap-1.5"
            >
              <CreditCard className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
              <span>Cash In / Cash Out ({currency})</span>
            </button>
          </div>
            </div>
          )}
        </section>
      </div>

      {/* 3. BOTTOM FULL-WIDTH REAL PORTFOLIO, EXECUTED TRADES & ALLOWANCE LEDGER */}
      <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/15 overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-amber-900/10 dark:border-amber-400/12 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
            {(
              [
                { id: 'trades', label: `Executed Trades (${tradeHistory.length})` },
                { id: 'balances', label: `Vault Balances (${tradableTokens.length})` },
                { id: 'allowances', label: '0x Allowances' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setLedgerTab(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  ledgerTab === t.id
                    ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-amber-100/60">
            <Activity className="w-3.5 h-3.5 text-amber-500" />
            <span className="font-mono">{shortenAddress(activeWallet.addresses.ethereum, 6, 4)}</span>
          </div>
        </div>

        {ledgerTab === 'trades' && (
          <div className="divide-y divide-amber-900/8 dark:divide-white/6">
            {tradeHistory.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-2">
                <p className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                  No on-chain trades executed yet on this wallet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Every trade submitted from this terminal signs real non-custodial calldata via 0x DEX v2 or LI.FI and appears here with live block explorer verification.
                </p>
              </div>
            ) : (
              tradeHistory.map((tx) => (
                <div
                  key={tx.id}
                  className="px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 royal-row-hover"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <TokenLogo symbol={tx.tokenSymbol} chainId={tx.chainId} size={32} showChainBadge />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8] truncate">
                        {tx.amount} {tx.tokenSymbol}
                        {tx.toTokenSymbol
                          ? ` → ${tx.toAmount ? tx.toAmount.toFixed(5) : ''} ${tx.toTokenSymbol}`
                          : ''}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {new Date(tx.timestamp).toLocaleString()} · {NETWORKS[tx.chainId].name}
                        {tx.note ? ` · ${tx.note}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <span
                      className={`font-semibold capitalize ${
                        tx.status === 'confirmed'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : tx.status === 'failed'
                          ? 'text-rose-500'
                          : 'text-amber-500'
                      }`}
                    >
                      {tx.status}
                    </span>
                    <a
                      href={getExplorerTxUrl(tx.chainId, tx.txHash)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:underline"
                    >
                      <span>{shortenAddress(tx.txHash, 6, 4)}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {ledgerTab === 'balances' && (
          <div className="divide-y divide-amber-900/8 dark:divide-white/6 max-h-[380px] overflow-y-auto">
            {tradableTokens.map((tok) => (
              <div
                key={`bal-${tok.id}`}
                className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 royal-row-hover"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <TokenLogo
                    symbol={tok.symbol}
                    chainId={tok.chainId}
                    imageUrl={tok.imageUrl}
                    size={30}
                    showChainBadge
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#18122B] dark:text-white truncate">
                      {tok.symbol} · {tok.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {NETWORKS[tok.chainId].name} · {formatTokenPrice(tok.priceUsd, currency, fxRates)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-[#18122B] dark:text-amber-100">
                      {formatTokenAmount(tok.balance)} {tok.symbol}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {formatFiat(tok.balance * tok.priceUsd, currency, false, fxRates)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const qId =
                        STABLE_DEFAULT_BY_CHAIN[tok.chainId] ||
                        tradableTokens.find((x) => x.chainId === tok.chainId && x.id !== tok.id)?.id ||
                        'usdt-erc20';
                      setBaseId(tok.id);
                      setQuoteId(qId);
                      setTradeMode(tok.chainId === (tradableTokens.find((x) => x.id === qId)?.chainId || tok.chainId) ? 'spot' : 'bridge');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-200 hover:border-amber-400/50"
                  >
                    Trade
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {ledgerTab === 'allowances' && (
          <div className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-amber-500" />
                <span>
                  Live on-chain ERC-20/BEP-20 spender allowance on 0x AllowanceHolder ({shortenAddress(ZEROX_ALLOWANCE_HOLDER, 6, 4)})
                </span>
              </span>
              <button
                type="button"
                onClick={loadAllowances}
                disabled={checkingAllowances}
                className="px-3 py-1.5 rounded-lg bg-[#F5F1E8] dark:bg-[#151123] text-xs font-semibold text-[#18122B] dark:text-amber-200 inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingAllowances ? 'animate-spin' : ''}`} />
                <span>Refresh On-Chain</span>
              </button>
            </div>

            <div className="divide-y divide-amber-900/8 dark:divide-white/6 border border-amber-900/10 dark:border-amber-400/12 rounded-xl overflow-hidden">
              {tradableTokens
                .filter((t) => t.contractAddress && EVM_CHAINS.includes(t.chainId))
                .map((tok) => {
                  const info = allowanceMap[tok.id];
                  const hasAllowance = info && info.formatted > 0;
                  return (
                    <div
                      key={`allow-${tok.id}`}
                      className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TokenLogo symbol={tok.symbol} chainId={tok.chainId} imageUrl={tok.imageUrl} size={26} />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#18122B] dark:text-white truncate">
                            {tok.symbol} ({NETWORKS[tok.chainId].shortName})
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 truncate">
                            {shortenAddress(tok.contractAddress || '', 6, 4)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                        <span
                          className={
                            hasAllowance
                              ? 'text-amber-600 dark:text-amber-300 font-semibold'
                              : 'text-slate-400'
                          }
                        >
                          {checkingAllowances && !info
                            ? 'Checking...'
                            : hasAllowance
                            ? `${info.formatted > 1e12 ? 'Unlimited' : info.formatted.toFixed(4)} ${tok.symbol}`
                            : '0 (Safe)'}
                        </span>
                        {hasAllowance && activeWallet.type !== 'watchOnly' && (
                          <button
                            type="button"
                            disabled={revokingId === tok.id}
                            onClick={async () => {
                              setRevokingId(tok.id);
                              await revokeErc20Allowance({
                                chainId: tok.chainId,
                                token: tok,
                                spenderAddress: ZEROX_ALLOWANCE_HOLDER,
                              });
                              setRevokingId(null);
                              setTimeout(loadAllowances, 4000);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-500/12 border border-rose-500/30 text-rose-500 font-sans font-semibold hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            {revokingId === tok.id ? 'Revoking...' : 'Revoke'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </section>

      {/* PAIR SELECTOR & CUSTOM CONTRACT TOKEN MODAL */}
      {pairModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white dark:bg-[#0D0B17] rounded-t-2xl sm:rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
              <h3 className="font-display text-xl font-bold text-[#18122B] dark:text-amber-100">
                Select Live Market Pair
              </h3>
              <button
                type="button"
                onClick={() => setPairModalOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto">
              {/* Curated Live Markets */}
              <div>
                <div className="text-xs font-semibold text-amber-800/75 dark:text-amber-200/70 mb-2">
                  Top Live DEX & Spot Pairs
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {CURATED_PAIR_PRESETS.map((p) => {
                    const active = baseId === p.baseId && quoteId === p.quoteId;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => handleSelectPreset(p)}
                        className={`px-3 py-2 rounded-xl text-left border transition-colors ${
                          active
                            ? 'border-amber-500 bg-amber-500/12 text-[#18122B] dark:text-amber-100'
                            : 'border-amber-900/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#141122] text-slate-700 dark:text-slate-200 hover:border-amber-400/40'
                        }`}
                      >
                        <div className="text-xs font-bold">{p.label}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {NETWORKS[p.chain].name}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Paste Any Custom Contract Address */}
              <div className="pt-3 border-t border-amber-900/10 dark:border-amber-400/12 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800/80 dark:text-amber-200">
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Trade ANY Contract Token (BSC / ETH / ARB / POL / AVAX)</span>
                </div>
                <div className="flex gap-2">
                  <select
                    value={customContractChain}
                    onChange={(e) => setCustomContractChain(e.target.value as ChainId)}
                    className="h-10 px-2.5 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-xs font-semibold text-[#18122B] dark:text-white"
                  >
                    {EVM_CHAINS.map((cid) => (
                      <option key={cid} value={cid}>
                        {NETWORKS[cid].shortName}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={customContractInput}
                    onChange={(e) => setCustomContractInput(e.target.value)}
                    placeholder="Paste 0x token contract..."
                    className="flex-1 h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-xs font-mono text-[#18122B] dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleLoadCustomContract}
                    disabled={inspectingCustom || !customContractInput.trim()}
                    className="px-3.5 h-10 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-1 disabled:opacity-45 shrink-0"
                  >
                    {inspectingCustom ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Load</span>
                  </button>
                </div>
              </div>

              {/* Search All Vault Tokens */}
              <div className="pt-3 border-t border-amber-900/10 dark:border-amber-400/12 space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={pairSearch}
                    onChange={(e) => setPairSearch(e.target.value)}
                    placeholder="Search tradable token or contract..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-white/10 text-xs text-[#18122B] dark:text-white focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-1">
                  {(['all', ...EVM_CHAINS, 'solana'] as const).map((cid) => (
                    <button
                      key={cid}
                      type="button"
                      onClick={() => setPairChainFilter(cid)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
                        pairChainFilter === cid
                          ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20'
                          : 'bg-[#FAF8F4] dark:bg-[#141122] text-slate-500'
                      }`}
                    >
                      {cid === 'all' ? 'All' : NETWORKS[cid].shortName}
                    </button>
                  ))}
                </div>

                <div className="divide-y divide-amber-900/8 dark:divide-white/6 max-h-56 overflow-y-auto">
                  {filteredTokensForPairModal.map((tok) => (
                    <button
                      key={`pair-${tok.id}`}
                      type="button"
                      onClick={() => {
                        const qId =
                          STABLE_DEFAULT_BY_CHAIN[tok.chainId] ||
                          tradableTokens.find((x) => x.chainId === tok.chainId && x.id !== tok.id)?.id ||
                          'usdt-erc20';
                        setBaseId(tok.id);
                        setQuoteId(qId);
                        setTradeMode(
                          tok.chainId === (tradableTokens.find((x) => x.id === qId)?.chainId || tok.chainId)
                            ? 'spot'
                            : 'bridge'
                        );
                        setPairModalOpen(false);
                      }}
                      className="w-full py-2.5 px-2 flex items-center justify-between text-left royal-row-hover"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <TokenLogo
                          symbol={tok.symbol}
                          chainId={tok.chainId}
                          imageUrl={tok.imageUrl}
                          size={28}
                          showChainBadge
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#18122B] dark:text-white truncate">
                            {tok.symbol} · {tok.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {NETWORKS[tok.chainId].name}
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums text-xs">
                        <div className="font-semibold text-[#18122B] dark:text-amber-100">
                          {formatTokenPrice(tok.priceUsd, currency, fxRates)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatTokenAmount(tok.balance)} {tok.symbol}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
