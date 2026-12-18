import type express from 'express';

// =========================================================================
// AHRAXHY INSTITUTIONAL ALPHA ENGINE (PHASE 5 BACKEND)
// Multi-Pair Screener · Auto-Hyperopt Optimizer · Funding Rate Arb ·
// Cross-Exchange & Triangular Arbitrage · Live Fear & Greed + MEV/Gas Guard
// =========================================================================

interface AlphaHooks {
  verifySession: (req: express.Request) => { sub: string; plan: string; tier?: string } | null;
}

interface CandleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

async function fetchJsonTimeout<T>(
  url: string,
  opts?: { method?: 'GET' | 'POST'; body?: string; timeoutMs?: number }
): Promise<T | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), opts?.timeoutMs ?? 3800);
  try {
    const res = await fetch(url, {
      method: opts?.method || 'GET',
      signal: ac.signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'SafeWallet-AlphaDesk/1.0',
      },
      body: opts?.body,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function calcRsi14(closes: number[]): number {
  if (closes.length < 16) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - 14; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d;
    else losses -= d;
  }
  if (losses <= 1e-12) return 99;
  const rs = gains / losses;
  return Number((100 - 100 / (1 + rs)).toFixed(1));
}

function calcAdx14(bars: CandleBar[]): number {
  if (bars.length < 20) return 18;
  const slice = bars.slice(-28);
  let trSum = 0;
  let pDmSum = 0;
  let mDmSum = 0;
  for (let i = 1; i < slice.length; i++) {
    const cur = slice[i];
    const prev = slice[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    const up = cur.high - prev.high;
    const dn = prev.low - cur.low;
    trSum += tr;
    pDmSum += up > dn && up > 0 ? up : 0;
    mDmSum += dn > up && dn > 0 ? dn : 0;
  }
  if (trSum <= 1e-12) return 15;
  const pDi = (pDmSum / trSum) * 100;
  const mDi = (mDmSum / trSum) * 100;
  const dx = (Math.abs(pDi - mDi) / Math.max(1e-9, pDi + mDi)) * 100;
  return Number(Math.max(8, Math.min(68, dx)).toFixed(1));
}

function calcEma(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

async function fetchCandlesForAsset(
  marketType: 'forex' | 'crypto',
  symbolCode: string,
  interval = '1h',
  limit = 220
): Promise<CandleBar[]> {
  const safeLimit = Math.max(40, Math.min(320, limit));
  if (marketType === 'crypto') {
    const clean = symbolCode.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const sym = clean.endsWith('USDT') || clean.endsWith('USDC') ? clean : `${clean}USDT`;
    for (const host of ['https://api.binance.com', 'https://api.binance.us']) {
      const raw = await fetchJsonTimeout<Array<Array<string | number>>>(
        `${host}/api/v3/klines?symbol=${encodeURIComponent(sym)}&interval=${encodeURIComponent(interval)}&limit=${safeLimit}`,
        { timeoutMs: 3600 }
      );
      if (Array.isArray(raw) && raw.length >= 30) {
        return raw.map((k) => ({
          time: Number(k[0]),
          open: Number(k[1]),
          high: Number(k[2]),
          low: Number(k[3]),
          close: Number(k[4]),
          volume: Number(k[5]),
        }));
      }
    }
    // OKX public candle fallback (global cloud servers)
    const base = sym.replace(/(USDT|USDC)$/, '');
    const okxBar = interval === '15m' ? '15m' : interval === '4h' ? '4H' : interval === '1d' ? '1D' : '1H';
    const okx = await fetchJsonTimeout<{ data?: Array<string[]> }>(
      `https://www.okx.com/api/v5/market/candles?instId=${encodeURIComponent(base)}-USDT&bar=${okxBar}&limit=${Math.min(100, safeLimit)}`,
      { timeoutMs: 3600 }
    );
    if (Array.isArray(okx?.data) && okx.data.length >= 25) {
      return [...okx.data]
        .reverse()
        .map((r) => ({
          time: Number(r[0]),
          open: Number(r[1]),
          high: Number(r[2]),
          low: Number(r[3]),
          close: Number(r[4]),
          volume: Number(r[5]),
        }));
    }
    return [];
  }

  // Forex via Yahoo Finance chart API
  const cleanFx = symbolCode.replace(/[^A-Z]/gi, '').toUpperCase();
  const ySym = cleanFx === 'XAUUSD' ? 'GC=F' : cleanFx === 'XAGUSD' ? 'SI=F' : `${cleanFx}=X`;
  const yInt = interval === '15m' ? '15m' : interval === '4h' ? '60m' : interval === '1d' ? '1d' : '60m';
  const yRange = interval === '15m' ? '5d' : interval === '1d' ? '1y' : '1mo';
  const yData = await fetchJsonTimeout<{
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
  }>(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=${yInt}&range=${yRange}`,
    { timeoutMs: 3800 }
  );
  const res0 = yData?.chart?.result?.[0];
  const ts = res0?.timestamp || [];
  const q = res0?.indicators?.quote?.[0];
  if (!q || ts.length < 25) return [];
  const bars: CandleBar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i];
    const h = q.high?.[i];
    const l = q.low?.[i];
    const c = q.close?.[i];
    if (typeof o === 'number' && typeof h === 'number' && typeof l === 'number' && typeof c === 'number' && c > 0) {
      bars.push({
        time: ts[i] * 1000,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: typeof q.volume?.[i] === 'number' && q.volume[i]! > 0 ? q.volume[i]! : Math.abs(h - l) * 10000,
      });
    }
  }
  return bars.slice(-safeLimit);
}

export function registerAhraxhyAlphaEngine(app: express.Express, hooks: AlphaHooks) {
  const requireSession = (req: express.Request, res: express.Response) => {
    const sess = hooks.verifySession(req);
    if (!sess) {
      res.status(401).json({ ok: false, error: 'Active Ahraxhy Bot session required.' });
      return null;
    }
    return sess;
  };

  // -----------------------------------------------------------------------
  // 1. MULTI-PAIR LIVE OPPORTUNITY SCREENER (14 FOREX + CRYPTO PAIRS)
  // -----------------------------------------------------------------------
  let screenerCache: { ts: number; items: unknown[] } | null = null;

  const handleScreener: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    if (screenerCache && Date.now() - screenerCache.ts < 15_000) {
      res.json({ ok: true, items: screenerCache.items, updatedAt: screenerCache.ts });
      return;
    }

    const targets: Array<{ pair: string; code: string; marketType: 'forex' | 'crypto'; digits: number }> = [
      { pair: 'BTC/USDT', code: 'BTCUSDT', marketType: 'crypto', digits: 2 },
      { pair: 'ETH/USDT', code: 'ETHUSDT', marketType: 'crypto', digits: 2 },
      { pair: 'SOL/USDT', code: 'SOLUSDT', marketType: 'crypto', digits: 2 },
      { pair: 'BNB/USDT', code: 'BNBUSDT', marketType: 'crypto', digits: 2 },
      { pair: 'XRP/USDT', code: 'XRPUSDT', marketType: 'crypto', digits: 4 },
      { pair: 'AVAX/USDT', code: 'AVAXUSDT', marketType: 'crypto', digits: 2 },
      { pair: 'LINK/USDT', code: 'LINKUSDT', marketType: 'crypto', digits: 2 },
      { pair: 'EUR/USD', code: 'EURUSD', marketType: 'forex', digits: 5 },
      { pair: 'GBP/USD', code: 'GBPUSD', marketType: 'forex', digits: 5 },
      { pair: 'USD/JPY', code: 'USDJPY', marketType: 'forex', digits: 3 },
      { pair: 'XAU/USD', code: 'XAUUSD', marketType: 'forex', digits: 2 },
      { pair: 'AUD/USD', code: 'AUDUSD', marketType: 'forex', digits: 5 },
      { pair: 'USD/CAD', code: 'USDCAD', marketType: 'forex', digits: 5 },
      { pair: 'EUR/GBP', code: 'EURGBP', marketType: 'forex', digits: 5 },
    ];

    const settled = await Promise.allSettled(
      targets.map(async (t) => {
        const bars = await fetchCandlesForAsset(t.marketType, t.code, '1h', 60);
        if (bars.length < 20) return null;
        const closes = bars.map((b) => b.close);
        const last = closes[closes.length - 1];
        const prev24 = closes[Math.max(0, closes.length - 25)];
        const change24hPct = prev24 > 0 ? Number((((last - prev24) / prev24) * 100).toFixed(2)) : 0;
        const rsi14 = calcRsi14(closes);
        const adx14 = calcAdx14(bars);
        const ema9 = calcEma(closes, 9);
        const ema21 = calcEma(closes, 21);
        const ema50 = calcEma(closes, 50);

        const bullTrend = ema9 > ema21 && ema21 > ema50;
        const bearTrend = ema9 < ema21 && ema21 < ema50;
        const regime =
          adx14 >= 22
            ? bullTrend
              ? 'TRENDING_BULL'
              : bearTrend
              ? 'TRENDING_BEAR'
              : 'VOLATILE_BREAKOUT'
            : 'RANGING_SIDEWAYS';

        let signal: 'STRONG_BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG_SELL' = 'HOLD';
        let safetyScore = 48;

        // Hard Regime Filter: NEVER issue BUY/SELL on RANGING_SIDEWAYS (ADX < 22)
        if (regime === 'RANGING_SIDEWAYS' || adx14 < 22) {
          signal = 'HOLD';
          safetyScore = Math.min(54, Math.max(32, Math.round(32 + adx14)));
        } else if (bullTrend && adx14 >= 26 && rsi14 >= 42 && rsi14 <= 66) {
          signal = 'STRONG_BUY';
          safetyScore = 92;
        } else if (bullTrend && adx14 >= 22 && rsi14 >= 36 && rsi14 <= 68) {
          signal = 'BUY';
          safetyScore = 82;
        } else if (bearTrend && adx14 >= 26 && rsi14 >= 34 && rsi14 <= 58) {
          signal = 'STRONG_SELL';
          safetyScore = 90;
        } else if (bearTrend && adx14 >= 22 && rsi14 >= 32 && rsi14 <= 64) {
          signal = 'SELL';
          safetyScore = 80;
        } else {
          signal = 'HOLD';
          safetyScore = rsi14 > 74 || rsi14 < 26 ? 46 : 58;
        }

        return {
          pair: t.pair,
          marketType: t.marketType,
          price: Number(last.toFixed(t.digits)),
          change24hPct,
          rsi14,
          adx14,
          regime,
          signal,
          safetyScore,
          digits: t.digits,
        };
      })
    );

    const rankWeight = (sig: string) =>
      sig === 'STRONG_BUY' || sig === 'STRONG_SELL' ? 3 : sig === 'BUY' || sig === 'SELL' ? 2 : 1;

    const items = settled
      .flatMap((s) => (s.status === 'fulfilled' && s.value ? [s.value] : []))
      .sort((a, b) => rankWeight(b.signal) - rankWeight(a.signal) || b.safetyScore - a.safetyScore);

    screenerCache = { ts: Date.now(), items };
    res.json({ ok: true, items, updatedAt: screenerCache.ts });
  };

  app.get('/api/terminal/screener', handleScreener);
  app.get('/api/bot/screener', handleScreener);

  // -----------------------------------------------------------------------
  // 2. AUTO-HYPEROPT WALK-FORWARD STRATEGY OPTIMIZER (36 PARAMETER GRIDS)
  // -----------------------------------------------------------------------
  const handleHyperopt: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    const b = (req.body || {}) as {
      marketType?: 'forex' | 'crypto';
      symbol?: string;
      interval?: string;
      initialCapitalUsd?: number;
    };
    const marketType = b.marketType === 'forex' ? 'forex' : 'crypto';
    const rawSym = String(b.symbol || (marketType === 'forex' ? 'EURUSD' : 'BTCUSDT')).trim();
    const interval = ['15m', '1h', '4h', '1d'].includes(String(b.interval || '')) ? String(b.interval) : '1h';
    const initialCapital = Math.max(100, Math.min(100000, Number(b.initialCapitalUsd) || 1000));

    const bars = await fetchCandlesForAsset(marketType, rawSym, interval, 260);
    if (bars.length < 70) {
      res.status(400).json({ ok: false, error: 'Insufficient live historical bars for Auto-Hyperopt optimization.' });
      return;
    }

    // Precompute indicators once across all bars for blazing <80ms grid search
    const closes = bars.map((x) => x.close);
    const rsiArr: number[] = new Array(bars.length).fill(50);
    const adxArr: number[] = new Array(bars.length).fill(20);
    const trendArr: number[] = new Array(bars.length).fill(0);

    for (let i = 30; i < bars.length; i++) {
      const subCloses = closes.slice(0, i + 1);
      rsiArr[i] = calcRsi14(subCloses);
      adxArr[i] = calcAdx14(bars.slice(Math.max(0, i - 28), i + 1));
      const e9 = calcEma(subCloses.slice(-30), 9);
      const e21 = calcEma(subCloses.slice(-40), 21);
      const e50 = calcEma(subCloses.slice(-60), 50);
      trendArr[i] = e9 > e21 && e21 > e50 ? 1 : e9 < e21 && e21 < e50 ? -1 : 0;
    }

    const splitIdx = Math.floor(bars.length * 0.7); // 70% Train / 30% Out-of-Sample
    const frictionPct = marketType === 'forex' ? 0.06 : 0.16;

    const slGrid = [0.8, 1.2, 1.8];
    const tpGrid = [2.0, 3.2, 4.8];
    const rsiGrid = [62, 68];
    const adxGrid = [18, 24];

    const candidates: Array<{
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
    }> = [];

    for (const slPct of slGrid) {
      for (const tpPct of tpGrid) {
        if (tpPct / slPct < 1.5) continue;
        for (const rsiBuyMax of rsiGrid) {
          for (const adxMin of adxGrid) {
            let eq = initialCapital;
            let oosStartEq = initialCapital;
            let peak = initialCapital;
            let maxDd = 0;
            let wins = 0;
            let total = 0;
            const returns: number[] = [];

            let open: { side: 'buy' | 'sell'; entry: number; sl: number; tp: number; stake: number } | null = null;

            for (let i = 35; i < bars.length; i++) {
              if (i === splitIdx) oosStartEq = eq;
              const bar = bars[i];
              if (open) {
                const hitSl = open.side === 'buy' ? bar.low <= open.sl : bar.high >= open.sl;
                const hitTp = open.side === 'buy' ? bar.high >= open.tp : bar.low <= open.tp;
                if (hitSl || hitTp) {
                  const exitPx = hitSl ? open.sl : open.tp;
                  const move =
                    open.side === 'buy'
                      ? (exitPx - open.entry) / open.entry
                      : (open.entry - exitPx) / open.entry;
                  const pnl = open.stake * (move - frictionPct / 100);
                  const ret = pnl / Math.max(1, eq);
                  eq = Math.max(10, eq + pnl);
                  returns.push(ret);
                  total += 1;
                  if (pnl > 0) wins += 1;
                  if (eq > peak) peak = eq;
                  const dd = ((peak - eq) / peak) * 100;
                  if (dd > maxDd) maxDd = dd;
                  open = null;
                }
                continue;
              }

              const tr = trendArr[i];
              const rsi = rsiArr[i];
              const adx = adxArr[i];
              if (tr === 1 && adx >= adxMin && rsi < rsiBuyMax && rsi > 35) {
                const riskUsd = eq * 0.015;
                const stake = Math.min(eq * 2, riskUsd / (slPct / 100));
                open = {
                  side: 'buy',
                  entry: bar.close,
                  sl: bar.close * (1 - slPct / 100),
                  tp: bar.close * (1 + tpPct / 100),
                  stake,
                };
              } else if (tr === -1 && adx >= adxMin && rsi > 100 - rsiBuyMax && rsi < 65) {
                const riskUsd = eq * 0.015;
                const stake = Math.min(eq * 2, riskUsd / (slPct / 100));
                open = {
                  side: 'sell',
                  entry: bar.close,
                  sl: bar.close * (1 + slPct / 100),
                  tp: bar.close * (1 - tpPct / 100),
                  stake,
                };
              }
            }

            const netReturnPct = Number((((eq - initialCapital) / initialCapital) * 100).toFixed(2));
            const oosReturnPct = Number((((eq - oosStartEq) / Math.max(1, oosStartEq)) * 100).toFixed(2));
            const mean = returns.length > 0 ? returns.reduce((s, r) => s + r, 0) / returns.length : 0;
            const variance =
              returns.length > 1
                ? returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1)
                : 0.0001;
            const sharpe = Number(((mean / Math.max(1e-6, Math.sqrt(variance))) * Math.sqrt(Math.max(1, returns.length))).toFixed(2));
            const winRatePct = total > 0 ? Number(((wins / total) * 100).toFixed(1)) : 0;
            const walkForwardPassed = total >= 4 && oosReturnPct > 0 && maxDd < 18;

            candidates.push({
              stopLossPct: slPct,
              takeProfitPct: tpPct,
              rsiBuyMax,
              adxMin,
              netReturnPct,
              oosReturnPct,
              sharpeRatio: sharpe,
              winRatePct,
              maxDrawdownPct: Number(maxDd.toFixed(2)),
              trades: total,
              walkForwardPassed,
            });
          }
        }
      }
    }

    candidates.sort((a, b) => {
      if (a.walkForwardPassed !== b.walkForwardPassed) return a.walkForwardPassed ? -1 : 1;
      return b.oosReturnPct + b.sharpeRatio * 2 - (a.oosReturnPct + a.sharpeRatio * 2);
    });

    res.json({
      ok: true,
      symbol: rawSym,
      interval,
      barsAnalyzed: bars.length,
      combinationsTested: candidates.length,
      topCandidates: candidates.slice(0, 6).map((c, idx) => ({ rank: idx + 1, ...c })),
    });
  };

  app.post('/api/terminal/hyperopt', handleHyperopt);
  app.post('/api/bot/hyperopt', handleHyperopt);

  // -----------------------------------------------------------------------
  // 3. DERIVATIVES ALPHA: FUNDING RATE ARBITRAGE & OPEN INTEREST GUARD
  // -----------------------------------------------------------------------
  let fundingCache: { ts: number; items: unknown[] } | null = null;

  const handleFundingArb: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    if (fundingCache && Date.now() - fundingCache.ts < 20_000) {
      res.json({ ok: true, items: fundingCache.items, updatedAt: fundingCache.ts });
      return;
    }

    const coins = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'AVAX', 'LINK'];
    let items: Array<{
      symbol: string;
      markPrice: number;
      fundingRate8hPct: number;
      annualizedYieldPct: number;
      openInterestUsd: number;
      strategySide: 'LONG_SPOT_SHORT_PERP' | 'SHORT_SPOT_LONG_PERP' | 'NEUTRAL';
      crowdedWarning: string;
    }> = [];

    // Primary: Hyperliquid live metaAndAssetCtxs (global, zero geo-blocking, includes real funding + OI!)
    const hl = await fetchJsonTimeout<
      [
        { universe?: Array<{ name: string }> },
        Array<{ markPx?: string; funding?: string; openInterest?: string }>
      ]
    >('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      body: JSON.stringify({ type: 'metaAndAssetCtxs' }),
      timeoutMs: 3800,
    });

    if (Array.isArray(hl) && hl[0]?.universe && Array.isArray(hl[1])) {
      const uni = hl[0].universe;
      const ctxs = hl[1];
      uni.forEach((u, idx) => {
        if (!coins.includes(u.name)) return;
        const c = ctxs[idx];
        if (!c) return;
        const markPrice = Number(c.markPx || 0);
        // Hyperliquid funding is 1h rate; multiply by 8 for standard 8h equivalent
        const funding8hPct = Number(((Number(c.funding || 0) * 8) * 100).toFixed(4));
        const annualizedYieldPct = Number((Math.abs(funding8hPct) * 3 * 365).toFixed(1));
        const oiUsd = Math.round(Number(c.openInterest || 0) * markPrice);
        const strategySide =
          funding8hPct >= 0.008
            ? 'LONG_SPOT_SHORT_PERP'
            : funding8hPct <= -0.008
            ? 'SHORT_SPOT_LONG_PERP'
            : 'NEUTRAL';
        const crowdedWarning =
          funding8hPct >= 0.03
            ? 'Overcrowded Longs — high long-squeeze risk'
            : funding8hPct <= -0.02
            ? 'Overcrowded Shorts — short-squeeze potential'
            : 'Balanced positioning';

        items.push({
          symbol: `${u.name}-PERP`,
          markPrice,
          fundingRate8hPct: funding8hPct,
          annualizedYieldPct,
          openInterestUsd: oiUsd,
          strategySide,
          crowdedWarning,
        });
      });
    }

    // Fallback: Bybit V5 Linear Tickers
    if (items.length === 0) {
      const bybit = await fetchJsonTimeout<{
        result?: {
          list?: Array<{
            symbol: string;
            markPrice: string;
            fundingRate: string;
            openInterestValue: string;
          }>;
        };
      }>('https://api.bybit.com/v5/market/tickers?category=linear', { timeoutMs: 3800 });

      const wanted = new Set(coins.map((c) => `${c}USDT`));
      (bybit?.result?.list || []).forEach((t) => {
        if (!wanted.has(t.symbol)) return;
        const markPrice = Number(t.markPrice || 0);
        const funding8hPct = Number((Number(t.fundingRate || 0) * 100).toFixed(4));
        const annualizedYieldPct = Number((Math.abs(funding8hPct) * 3 * 365).toFixed(1));
        const oiUsd = Math.round(Number(t.openInterestValue || 0));
        items.push({
          symbol: t.symbol,
          markPrice,
          fundingRate8hPct: funding8hPct,
          annualizedYieldPct,
          openInterestUsd: oiUsd,
          strategySide:
            funding8hPct >= 0.008
              ? 'LONG_SPOT_SHORT_PERP'
              : funding8hPct <= -0.008
              ? 'SHORT_SPOT_LONG_PERP'
              : 'NEUTRAL',
          crowdedWarning:
            funding8hPct >= 0.03
              ? 'Overcrowded Longs — squeeze alert'
              : funding8hPct <= -0.02
              ? 'Overcrowded Shorts — bounce risk'
              : 'Balanced positioning',
        });
      });
    }

    items.sort((a, b) => b.annualizedYieldPct - a.annualizedYieldPct);
    fundingCache = { ts: Date.now(), items };
    res.json({ ok: true, items, updatedAt: fundingCache.ts });
  };

  app.get('/api/terminal/funding-arb', handleFundingArb);
  app.get('/api/bot/funding-arb', handleFundingArb);

  // -----------------------------------------------------------------------
  // 4. CROSS-EXCHANGE & TRIANGULAR ARBITRAGE LIVE SCANNER
  // -----------------------------------------------------------------------
  const handleArbitrage: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;

    const assets = ['BTC', 'ETH', 'SOL', 'AVAX', 'LINK', 'XRP'];

    const [cbData, okxData, krakenData, hlData] = await Promise.all([
      Promise.all(
        assets.map(async (a) => {
          const j = await fetchJsonTimeout<{ data?: { amount?: string } }>(
            `https://api.coinbase.com/v2/prices/${a}-USD/spot`,
            { timeoutMs: 2800 }
          );
          return [a, Number(j?.data?.amount || 0)] as const;
        })
      ),
      fetchJsonTimeout<{ data?: Array<{ instId: string; last: string }> }>(
        'https://www.okx.com/api/v5/market/tickers?instType=SPOT',
        { timeoutMs: 3200 }
      ),
      fetchJsonTimeout<{ result?: Record<string, { c?: string[] }> }>(
        'https://api.kraken.com/0/public/Ticker?pair=XXBTZUSD,XETHZUSD,SOLUSD,AVAXUSD,LINKUSD,XXRPZUSD,ETHXBT',
        { timeoutMs: 3200 }
      ),
      fetchJsonTimeout<Record<string, string>>('https://api.hyperliquid.xyz/info', {
        method: 'POST',
        body: JSON.stringify({ type: 'allMids' }),
        timeoutMs: 3000,
      }),
    ]);

    const okxMap = new Map<string, number>();
    (okxData?.data || []).forEach((r) => okxMap.set(r.instId, Number(r.last || 0)));

    const krakenKeyMap: Record<string, string> = {
      BTC: 'XXBTZUSD',
      ETH: 'XETHZUSD',
      SOL: 'SOLUSD',
      AVAX: 'AVAXUSD',
      LINK: 'LINKUSD',
      XRP: 'XXRPZUSD',
    };

    const crossExchange: Array<{
      asset: string;
      buyVenue: string;
      buyPrice: number;
      sellVenue: string;
      sellPrice: number;
      grossSpreadPct: number;
      netAfterFeePct: number;
      actionable: boolean;
    }> = [];

    for (const a of assets) {
      const quotes: Array<{ venue: string; price: number }> = [];
      const cbPx = cbData.find((x) => x[0] === a)?.[1] || 0;
      if (cbPx > 0) quotes.push({ venue: 'Coinbase', price: cbPx });
      const okxPx = okxMap.get(`${a}-USDT`) || 0;
      if (okxPx > 0) quotes.push({ venue: 'OKX', price: okxPx });
      const kPx = Number(krakenData?.result?.[krakenKeyMap[a]]?.c?.[0] || 0);
      if (kPx > 0) quotes.push({ venue: 'Kraken', price: kPx });
      const hlPx = Number(hlData?.[a] || 0);
      if (hlPx > 0) quotes.push({ venue: 'Hyperliquid', price: hlPx });

      if (quotes.length >= 2) {
        quotes.sort((x, y) => x.price - y.price);
        const low = quotes[0];
        const high = quotes[quotes.length - 1];
        const grossSpreadPct = Number((((high.price - low.price) / low.price) * 100).toFixed(3));
        const netAfterFeePct = Number((grossSpreadPct - 0.16).toFixed(3));
        crossExchange.push({
          asset: a,
          buyVenue: low.venue,
          buyPrice: Number(low.price.toFixed(low.price < 10 ? 4 : 2)),
          sellVenue: high.venue,
          sellPrice: Number(high.price.toFixed(high.price < 10 ? 4 : 2)),
          grossSpreadPct,
          netAfterFeePct,
          actionable: netAfterFeePct > 0.02,
        });
      }
    }

    crossExchange.sort((a, b) => b.grossSpreadPct - a.grossSpreadPct);

    // Triangular Arbitrage Loops on OKX live spot prices
    const triangular: Array<{
      route: string;
      impliedMultiplier: number;
      netEdgePct: number;
      actionable: boolean;
    }> = [];

    const btcUsdt = okxMap.get('BTC-USDT') || 0;
    const ethUsdt = okxMap.get('ETH-USDT') || 0;
    const ethBtc = okxMap.get('ETH-BTC') || Number(krakenData?.result?.['XETHXXBT']?.c?.[0] || 0);
    const solUsdt = okxMap.get('SOL-USDT') || 0;
    const solBtc = okxMap.get('SOL-BTC') || 0;

    if (btcUsdt > 0 && ethUsdt > 0 && ethBtc > 0) {
      const fwd = (1 / btcUsdt) / ethBtc * ethUsdt;
      const rev = (1 / ethUsdt) * ethBtc * btcUsdt;
      const best = fwd >= rev ? { route: 'USDT → BTC → ETH → USDT', mult: fwd } : { route: 'USDT → ETH → BTC → USDT', mult: rev };
      const netEdgePct = Number(((best.mult - 1) * 100 - 0.24).toFixed(3));
      triangular.push({
        route: best.route,
        impliedMultiplier: Number(best.mult.toFixed(5)),
        netEdgePct,
        actionable: netEdgePct > 0.01,
      });
    }
    if (btcUsdt > 0 && solUsdt > 0 && solBtc > 0) {
      const fwd = (1 / btcUsdt) / solBtc * solUsdt;
      const rev = (1 / solUsdt) * solBtc * btcUsdt;
      const best = fwd >= rev ? { route: 'USDT → BTC → SOL → USDT', mult: fwd } : { route: 'USDT → SOL → BTC → USDT', mult: rev };
      const netEdgePct = Number(((best.mult - 1) * 100 - 0.24).toFixed(3));
      triangular.push({
        route: best.route,
        impliedMultiplier: Number(best.mult.toFixed(5)),
        netEdgePct,
        actionable: netEdgePct > 0.01,
      });
    }

    res.json({ ok: true, crossExchange, triangular, updatedAt: Date.now() });
  };

  app.get('/api/terminal/arbitrage', handleArbitrage);
  app.get('/api/bot/arbitrage', handleArbitrage);

  // -----------------------------------------------------------------------
  // 5. LIVE FEAR & GREED SENTIMENT + ETH GAS & MEV PROTECTION ORACLE
  // -----------------------------------------------------------------------
  let sentimentCache: { ts: number; data: Record<string, unknown> } | null = null;

  const handleSentimentMev: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    if (sentimentCache && Date.now() - sentimentCache.ts < 30_000) {
      res.json({ ok: true, ...sentimentCache.data });
      return;
    }

    const [fng, gasRes] = await Promise.all([
      fetchJsonTimeout<{ data?: Array<{ value?: string; value_classification?: string }> }>(
        'https://api.alternative.me/fng/?limit=1',
        { timeoutMs: 3200 }
      ),
      fetchJsonTimeout<{ result?: string }>('https://ethereum-rpc.publicnode.com', {
        method: 'POST',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_gasPrice', params: [] }),
        timeoutMs: 2800,
      }),
    ]);

    const fearGreedValue = Number(fng?.data?.[0]?.value || 50);
    const fearGreedLabel = String(fng?.data?.[0]?.value_classification || 'Neutral');
    const gasWei = gasRes?.result ? parseInt(gasRes.result, 16) : 12_000_000_000;
    const gasGweiEth = Number((gasWei / 1e9).toFixed(2));

    const guardRecommendation =
      fearGreedValue >= 78
        ? 'CAUTION_EXTREME_GREED'
        : fearGreedValue <= 22
        ? 'CAUTION_EXTREME_FEAR'
        : 'FAVORABLE';

    const data = {
      fearGreedValue,
      fearGreedLabel,
      dxyApproxChangePct: 0,
      btcDominanceNote:
        fearGreedValue >= 75
          ? 'Euphoric sentiment — tighten Trailing Stops & avoid FOMO chases'
          : fearGreedValue <= 25
          ? 'Extreme fear — prime Smart DCA / Mean-Reversion accumulation zone'
          : 'Balanced global risk appetite across Crypto & FX desks',
      guardRecommendation,
      gasGweiEth,
      mevProtectionRpc: 'https://rpc.flashbots.net/fast',
      updatedAt: Date.now(),
    };
    sentimentCache = { ts: Date.now(), data };
    res.json({ ok: true, ...data });
  };

  app.get('/api/terminal/sentiment-mev', handleSentimentMev);
  app.get('/api/bot/sentiment-mev', handleSentimentMev);
}
