export type ForexCategory = 'major' | 'minor' | 'exotic';

export type ForexTradingStyleId =
  | 'scalping'
  | 'day'
  | 'swing'
  | 'position'
  | 'algorithmic'
  | 'copy';

export type ForexTimeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

export type GtradeChainId = 'arbitrum' | 'polygon';

export interface GtradeContractConfig {
  chainId: GtradeChainId;
  evmChainId: number;
  name: string;
  diamondAddress: string;
  usdcAddress: string;
  usdcTokenId: string;
  nativeGasTokenId: string;
  nativeGasSymbol: string;
  collateralIndex: number; // 3 = Native USDC on both Arbitrum & Polygon
  explorerTxBase: string;
}

export const GTRADE_CONTRACTS: Record<GtradeChainId, GtradeContractConfig> = {
  arbitrum: {
    chainId: 'arbitrum',
    evmChainId: 42161,
    name: 'Arbitrum One',
    diamondAddress: '0xFF162c694eAA571f685030649814282eA457f169',
    usdcAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    usdcTokenId: 'usdc-arbitrum',
    nativeGasTokenId: 'eth-arbitrum',
    nativeGasSymbol: 'ETH',
    collateralIndex: 3,
    explorerTxBase: 'https://arbiscan.io/tx/',
  },
  polygon: {
    chainId: 'polygon',
    evmChainId: 137,
    name: 'Polygon Mainnet',
    diamondAddress: '0x209A9A01980377916851af2cA075C2b170452018',
    usdcAddress: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    usdcTokenId: 'usdc-polygon',
    nativeGasTokenId: 'pol-polygon',
    nativeGasSymbol: 'POL',
    collateralIndex: 3,
    explorerTxBase: 'https://polygonscan.com/tx/',
  },
};

export interface ForexPairSpec {
  code: string;
  symbol: string;
  category: ForexCategory;
  base: string;
  quote: string;
  pipSize: number;
  digits: number;
  typicalSpreadPips: number;
  minLeverage: number;
  maxLeverage: number;
  description: string;
  gtradePairIndex: number | null; // Verified GNSMultiCollatDiamond v10 pairIndex (null = quote/AI only)
  gtradeMinPositionUsd: number; // Protocol minimum collateral * leverage in USD
  gtradeFeePct: number; // Protocol open/close fee percentage (e.g. 0.012 = 0.012%)
}

export interface ForexLiveQuote extends ForexPairSpec {
  mid: number;
  bid: number;
  ask: number;
  spreadPips: number;
  change24h: number;
  high24h: number;
  low24h: number;
  updatedAt: number;
}

export interface ForexTradingStyleSpec {
  id: ForexTradingStyleId;
  name: string;
  horizon: string;
  defaultTimeframe: ForexTimeframe;
  defaultSlPips: number;
  defaultTpPips: number;
  recommendedLeverage: number;
  summary: string;
  howItWorks: string;
}

export interface OnChainForexPosition {
  id: string; // `${chainId}-${index}`
  chainId: GtradeChainId;
  tradeIndex: number;
  pairIndex: number;
  pairCode: string;
  symbol: string;
  side: 'buy' | 'sell';
  leverage: number;
  collateralUsdc: number;
  positionSizeUsd: number;
  entryPrice: number;
  stopLossPrice: number | null;
  takeProfitPrice: number | null;
  pipSize: number;
  digits: number;
  txHash?: string;
}

export interface ForexPosition {
  id: string;
  pairCode: string;
  symbol: string;
  side: 'buy' | 'sell';
  style: ForexTradingStyleId;
  lotSize: number;
  units: number;
  leverage: number;
  entryPrice: number;
  stopLossPrice: number | null;
  takeProfitPrice: number | null;
  marginUsd: number;
  pipSize: number;
  digits: number;
  openedAt: number;
  openedBy: 'manual' | 'ahraxhy-bot' | 'copy-strategy';
  strategyLabel?: string;
  status: 'open' | 'closed';
  closePrice?: number;
  closedAt?: number;
  closeReason?: string;
  realizedPnlUsd?: number;
  realizedPips?: number;
}

export interface CopyStrategySpec {
  id: string;
  name: string;
  deskType: string;
  style: ForexTradingStyleId;
  pairs: string[];
  timeframe: ForexTimeframe;
  defaultLeverage: number;
  slPips: number;
  tpPips: number;
  riskTier: 'Conservative' | 'Balanced' | 'Dynamic';
  ruleDescription: string;
}

export const FOREX_PAIRS: ForexPairSpec[] = [
  // Major Pairs (7 — ALL 7 LIVE ON-CHAIN ON gTrade ARBITRUM & POLYGON)
  {
    code: 'EURUSD',
    symbol: 'EUR/USD',
    category: 'major',
    base: 'EUR',
    quote: 'USD',
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPips: 0.6,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'Euro / US Dollar',
    gtradePairIndex: 21,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'GBPUSD',
    symbol: 'GBP/USD',
    category: 'major',
    base: 'GBP',
    quote: 'USD',
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPips: 0.9,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'British Pound / US Dollar',
    gtradePairIndex: 23,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'USDJPY',
    symbol: 'USD/JPY',
    category: 'major',
    base: 'USD',
    quote: 'JPY',
    pipSize: 0.01,
    digits: 3,
    typicalSpreadPips: 0.8,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'US Dollar / Japanese Yen',
    gtradePairIndex: 22,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'USDCHF',
    symbol: 'USD/CHF',
    category: 'major',
    base: 'USD',
    quote: 'CHF',
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPips: 1.0,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'US Dollar / Swiss Franc',
    gtradePairIndex: 24,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'AUDUSD',
    symbol: 'AUD/USD',
    category: 'major',
    base: 'AUD',
    quote: 'USD',
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPips: 0.9,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'Australian Dollar / US Dollar',
    gtradePairIndex: 25,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'USDCAD',
    symbol: 'USD/CAD',
    category: 'major',
    base: 'USD',
    quote: 'CAD',
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPips: 1.1,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'US Dollar / Canadian Dollar',
    gtradePairIndex: 26,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'NZDUSD',
    symbol: 'NZD/USD',
    category: 'major',
    base: 'NZD',
    quote: 'USD',
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPips: 1.2,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'New Zealand Dollar / US Dollar',
    gtradePairIndex: 27,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  // Minor Pairs (4 — ALL 4 LIVE ON-CHAIN ON gTrade ARBITRUM & POLYGON)
  {
    code: 'EURGBP',
    symbol: 'EUR/GBP',
    category: 'minor',
    base: 'EUR',
    quote: 'GBP',
    pipSize: 0.0001,
    digits: 5,
    typicalSpreadPips: 1.4,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'Euro / British Pound',
    gtradePairIndex: 30,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'EURJPY',
    symbol: 'EUR/JPY',
    category: 'minor',
    base: 'EUR',
    quote: 'JPY',
    pipSize: 0.01,
    digits: 3,
    typicalSpreadPips: 1.5,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'Euro / Japanese Yen',
    gtradePairIndex: 29,
    gtradeMinPositionUsd: 835,
    gtradeFeePct: 0.012,
  },
  {
    code: 'GBPJPY',
    symbol: 'GBP/JPY',
    category: 'minor',
    base: 'GBP',
    quote: 'JPY',
    pipSize: 0.01,
    digits: 3,
    typicalSpreadPips: 2.0,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'British Pound / Japanese Yen',
    gtradePairIndex: 117,
    gtradeMinPositionUsd: 626,
    gtradeFeePct: 0.016,
  },
  {
    code: 'AUDJPY',
    symbol: 'AUD/JPY',
    category: 'minor',
    base: 'AUD',
    quote: 'JPY',
    pipSize: 0.01,
    digits: 3,
    typicalSpreadPips: 1.6,
    minLeverage: 10,
    maxLeverage: 500,
    description: 'Australian Dollar / Japanese Yen',
    gtradePairIndex: 121,
    gtradeMinPositionUsd: 626,
    gtradeFeePct: 0.016,
  },
  // Exotic Pairs (USD/ZAR & USD/MXN LIVE ON-CHAIN ON gTrade; USD/TRY & USD/THB Live Quotes + AI Research)
  {
    code: 'USDZAR',
    symbol: 'USD/ZAR',
    category: 'exotic',
    base: 'USD',
    quote: 'ZAR',
    pipSize: 0.0001,
    digits: 4,
    typicalSpreadPips: 22,
    minLeverage: 10,
    maxLeverage: 250,
    description: 'US Dollar / South African Rand',
    gtradePairIndex: 100,
    gtradeMinPositionUsd: 501,
    gtradeFeePct: 0.02,
  },
  {
    code: 'USDMXN',
    symbol: 'USD/MXN',
    category: 'exotic',
    base: 'USD',
    quote: 'MXN',
    pipSize: 0.0001,
    digits: 4,
    typicalSpreadPips: 16,
    minLeverage: 10,
    maxLeverage: 250,
    description: 'US Dollar / Mexican Peso',
    gtradePairIndex: 98,
    gtradeMinPositionUsd: 501,
    gtradeFeePct: 0.02,
  },
  {
    code: 'USDTRY',
    symbol: 'USD/TRY',
    category: 'exotic',
    base: 'USD',
    quote: 'TRY',
    pipSize: 0.0001,
    digits: 4,
    typicalSpreadPips: 18,
    minLeverage: 10,
    maxLeverage: 20,
    description: 'US Dollar / Turkish Lira',
    gtradePairIndex: null,
    gtradeMinPositionUsd: 501,
    gtradeFeePct: 0.02,
  },
  {
    code: 'USDTHB',
    symbol: 'USD/THB',
    category: 'exotic',
    base: 'USD',
    quote: 'THB',
    pipSize: 0.01,
    digits: 3,
    typicalSpreadPips: 12,
    minLeverage: 10,
    maxLeverage: 20,
    description: 'US Dollar / Thai Baht',
    gtradePairIndex: null,
    gtradeMinPositionUsd: 501,
    gtradeFeePct: 0.02,
  },
];

export const FOREX_TRADING_STYLES: ForexTradingStyleSpec[] = [
  {
    id: 'scalping',
    name: 'Scalping',
    horizon: 'Seconds – Minutes',
    defaultTimeframe: '1m',
    defaultSlPips: 10,
    defaultTpPips: 20,
    recommendedLeverage: 30,
    summary: 'Ultra-fast micro-pip entries targeting rapid liquidity bursts on tight-spread Majors.',
    howItWorks: 'Uses 1m live candles, tight 10-pip SL & 20-pip TP targets, best on EUR/USD, GBP/USD & USD/JPY.',
  },
  {
    id: 'day',
    name: 'Day Trading',
    horizon: 'Intraday (Hours)',
    defaultTimeframe: '15m',
    defaultSlPips: 25,
    defaultTpPips: 55,
    recommendedLeverage: 20,
    summary: 'Captures London & New York session directional waves with zero overnight rollover risk.',
    howItWorks: 'Uses 15m trend structure confirmed by 1H/4H momentum with 1:2.2 minimum pip reward-to-risk.',
  },
  {
    id: 'swing',
    name: 'Swing Trading',
    horizon: '2 – 7 Days',
    defaultTimeframe: '1h',
    defaultSlPips: 60,
    defaultTpPips: 150,
    recommendedLeverage: 10,
    summary: 'Rides multi-day institutional order flow and central-bank momentum shifts.',
    howItWorks: 'Combines 1H & 4H support/resistance breakouts with wide breathing room and lower leverage.',
  },
  {
    id: 'position',
    name: 'Position Trading',
    horizon: 'Weeks – Months',
    defaultTimeframe: '1d',
    defaultSlPips: 180,
    defaultTpPips: 450,
    recommendedLeverage: 5,
    summary: 'Long-term macro currency positioning driven by interest-rate differentials and CPI trends.',
    howItWorks: 'Uses Daily charts and conservative 1:5 leverage to capture major macroeconomic currency cycles.',
  },
  {
    id: 'algorithmic',
    name: 'Algorithmic Trading',
    horizon: 'Automated (Ahraxhy Bot)',
    defaultTimeframe: '15m',
    defaultSlPips: 20,
    defaultTpPips: 50,
    recommendedLeverage: 20,
    summary: 'Autonomous execution powered by Ahraxhy Bot PRO with Multi-Timeframe AI & Loss-Avoidance Shield.',
    howItWorks: 'Scans live global FX candles + 1H/4H confluence + macro news and only executes safe profit setups.',
  },
  {
    id: 'copy',
    name: 'Copy Trading',
    horizon: 'Mirror Live Desks',
    defaultTimeframe: '15m',
    defaultSlPips: 30,
    defaultTpPips: 70,
    recommendedLeverage: 10,
    summary: 'Mirror real-time quantitative FX strategy desks directly into your own account with strict SL caps.',
    howItWorks: 'Select an active live FX desk rule-set, choose your real lot size, and execute mirrored BUY/SELL trades.',
  },
];

export const COPY_TRADING_DESKS: CopyStrategySpec[] = [
  {
    id: 'london-major-momentum',
    name: 'London Institutional Majors Desk',
    deskType: 'Trend Momentum · Majors',
    style: 'day',
    pairs: ['EURUSD', 'GBPUSD', 'USDCHF'],
    timeframe: '15m',
    defaultLeverage: 15,
    slPips: 22,
    tpPips: 52,
    riskTier: 'Balanced',
    ruleDescription: 'Follows live directional breakouts across EUR/USD, GBP/USD & USD/CHF when 24h momentum exceeds 0.12%.',
  },
  {
    id: 'tokyo-jpy-cross-desk',
    name: 'JPY Carry & Cross-Flow Desk',
    deskType: 'Swing Crosses · Minors',
    style: 'swing',
    pairs: ['USDJPY', 'EURJPY', 'GBPJPY', 'AUDJPY'],
    timeframe: '1h',
    defaultLeverage: 10,
    slPips: 45,
    tpPips: 110,
    riskTier: 'Dynamic',
    ruleDescription: 'Tracks live Yen yield-spread momentum across USD/JPY, EUR/JPY, GBP/JPY & AUD/JPY with strict 1:2.4 R:R.',
  },
  {
    id: 'commodity-fx-guard',
    name: 'Commodity Currencies Shield Desk',
    deskType: 'Conservative · AUD/CAD/NZD',
    style: 'position',
    pairs: ['AUDUSD', 'USDCAD', 'NZDUSD'],
    timeframe: '4h',
    defaultLeverage: 5,
    slPips: 40,
    tpPips: 100,
    riskTier: 'Conservative',
    ruleDescription: 'Low-leverage macro positioning on AUD/USD, USD/CAD & NZD/USD aligned with global commodity trends.',
  },
  {
    id: 'exotic-macro-desk',
    name: 'Emerging Markets Exotic Desk',
    deskType: 'Macro Volatility · Exotics',
    style: 'swing',
    pairs: ['USDTRY', 'USDZAR', 'USDTHB', 'USDMXN'],
    timeframe: '1h',
    defaultLeverage: 5,
    slPips: 90,
    tpPips: 220,
    riskTier: 'Dynamic',
    ruleDescription: 'Strict low-leverage macro trend strategy built specifically for wide-spread USD/TRY, USD/ZAR, USD/THB & USD/MXN.',
  },
];

export function formatForexRate(rate: number, digits = 5): string {
  if (!Number.isFinite(rate) || rate <= 0) return '—';
  return rate.toFixed(digits);
}

/**
 * Exact institutional Forex calculations in USD:
 * - Standard Lot (1.00) = 100,000 base units
 * - Mini Lot (0.10) = 10,000 base units
 * - Micro Lot (0.01) = 1,000 base units
 */
export function computeForexOrderMetrics(params: {
  pair: ForexPairSpec;
  entryPrice: number;
  lotSize: number;
  leverage: number;
  allQuotesByCode?: Record<string, ForexLiveQuote>;
}) {
  const { pair, entryPrice, lotSize, leverage, allQuotesByCode } = params;
  const safePrice = entryPrice > 0 ? entryPrice : 1;
  const safeLots = Math.max(0, lotSize);
  const safeLev = Math.max(1, Math.min(pair.maxLeverage, leverage));
  const units = safeLots * 100_000;

  // Convert 1 unit of quote currency to USD
  let quoteToUsd = 1;
  if (pair.quote === 'USD') {
    quoteToUsd = 1;
  } else if (pair.base === 'USD') {
    quoteToUsd = 1 / safePrice;
  } else {
    // Cross pairs like EUR/GBP, EUR/JPY, GBP/JPY, AUD/JPY
    if (pair.quote === 'GBP') {
      const gbpUsd = allQuotesByCode?.GBPUSD?.mid || 1.30;
      quoteToUsd = gbpUsd;
    } else if (pair.quote === 'JPY') {
      const usdJpy = allQuotesByCode?.USDJPY?.mid || 160;
      quoteToUsd = 1 / usdJpy;
    } else if (pair.quote === 'CHF') {
      const usdChf = allQuotesByCode?.USDCHF?.mid || 0.85;
      quoteToUsd = 1 / usdChf;
    }
  }

  // Convert 1 unit of base currency to USD for notional & margin
  let baseToUsd = safePrice * quoteToUsd;
  if (pair.base === 'USD') {
    baseToUsd = 1;
  } else if (pair.quote === 'USD') {
    baseToUsd = safePrice;
  }

  const notionalUsd = units * baseToUsd;
  const requiredMarginUsd = notionalUsd / safeLev;
  const pipValueUsd = units * pair.pipSize * quoteToUsd;

  return {
    units,
    notionalUsd,
    requiredMarginUsd,
    pipValueUsd,
    quoteToUsd,
  };
}

export function computeForexPositionPnl(params: {
  pos: ForexPosition;
  currentBid: number;
  currentAsk: number;
  allQuotesByCode?: Record<string, ForexLiveQuote>;
}) {
  const { pos, currentBid, currentAsk, allQuotesByCode } = params;
  // BUY closes at Bid; SELL closes at Ask
  const exitPrice = pos.side === 'buy' ? currentBid : currentAsk;
  const priceDiff = pos.side === 'buy' ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice;
  const pips = pos.pipSize > 0 ? priceDiff / pos.pipSize : 0;

  const pair = FOREX_PAIRS.find((p) => p.code === pos.pairCode) || FOREX_PAIRS[0];
  const { pipValueUsd } = computeForexOrderMetrics({
    pair,
    entryPrice: exitPrice > 0 ? exitPrice : pos.entryPrice,
    lotSize: pos.lotSize,
    leverage: pos.leverage,
    allQuotesByCode,
  });

  const pnlUsd = pips * pipValueUsd;
  const roePct = pos.marginUsd > 0 ? (pnlUsd / pos.marginUsd) * 100 : 0;
  return {
    exitPrice,
    pips: Number(pips.toFixed(1)),
    pnlUsd,
    roePct,
    pipValueUsd,
  };
}
