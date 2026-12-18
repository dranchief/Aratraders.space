import { useMemo, useState } from 'react';

export interface OhlcvCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type ChartMode = 'candles' | 'line';

interface ActiveChartTradeLineOverlay {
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

interface SignalOverlayLevels {
  entryUsd?: number;
  limitEntryUsd?: number;
  tp1Usd?: number;
  takeProfitUsd?: number;
  stopLossUsd?: number;
  gridLevels?: number[];
  smcZones?: Array<{ id?: string; kind: string; top: number; bottom: number }>;
  pocUsd?: number;
  vahUsd?: number;
  valUsd?: number;
  action?: string;
  regime?: string;
  activeTradeLines?: ActiveChartTradeLineOverlay[];
}

interface TradingChartProps {
  candles: OhlcvCandle[];
  mode: ChartMode;
  showEma: boolean;
  showBoll: boolean;
  showRsi: boolean;
  loading?: boolean;
  pairLabel: string;
  currencySymbol?: string;
  fxRate?: number;
  priceDecimals?: number;
  liveStreaming?: boolean;
  signalLevels?: SignalOverlayLevels | null;
  tall?: boolean;
  expanded?: boolean;
}

function computeEma(values: number[], period: number): (number | null)[] {
  if (values.length < period) return values.map(() => null);
  const k = 2 / (period + 1);
  const out: (number | null)[] = new Array(values.length).fill(null);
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

function computeBollinger(values: number[], period = 20, mult = 2) {
  return values.map((_, idx) => {
    if (idx < period - 1) return { mid: null, upper: null, lower: null };
    const slice = values.slice(idx - period + 1, idx + 1);
    const mean = slice.reduce((s, v) => s + v, 0) / period;
    const variance = slice.reduce((s, v) => s + (v - mean) ** 2, 0) / period;
    const std = Math.sqrt(variance);
    return {
      mid: mean,
      upper: mean + mult * std,
      lower: mean - mult * std,
    };
  });
}

function computeRsi(values: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function formatChartPrice(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 10000) return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (v >= 1000) return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (v >= 1) return v.toFixed(4);
  if (v >= 0.01) return v.toFixed(5);
  return v.toFixed(8);
}

export function TradingChart({
  candles,
  mode,
  showEma,
  showBoll,
  showRsi,
  loading,
  pairLabel,
  currencySymbol = '$',
  fxRate = 1,
  priceDecimals,
  liveStreaming = false,
  signalLevels = null,
  tall = false,
  expanded = false,
}: TradingChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [zoomBars, setZoomBars] = useState<40 | 75 | 0>(40);
  const safeRate = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1;
  const fmtPrice = (val: number) =>
    typeof priceDecimals === 'number'
      ? `${currencySymbol}${Number.isFinite(val) ? (val * safeRate).toFixed(priceDecimals) : '0'}`
      : `${currencySymbol}${formatChartPrice(val * safeRate)}`;

  const visibleCandles = useMemo(() => {
    if (!tall || zoomBars === 0 || candles.length <= zoomBars) return candles;
    return candles.slice(-zoomBars);
  }, [candles, tall, zoomBars]);

  const indicators = useMemo(() => {
    const closes = candles.map((c) => c.close);
    const offset = candles.length - visibleCandles.length;
    return {
      ema9: computeEma(closes, 9).slice(offset),
      ema21: computeEma(closes, 21).slice(offset),
      boll: computeBollinger(closes, 20, 2).slice(offset),
      rsi: computeRsi(closes, 14).slice(offset),
    };
  }, [candles, visibleCandles.length]);

  if (loading && candles.length === 0) {
    return (
      <div className={`${tall ? 'h-[460px] lg:h-[560px]' : 'h-[360px]'} flex items-center justify-center text-sm text-slate-500 dark:text-amber-100/70`}>
        Loading live {pairLabel} market candles...
      </div>
    );
  }

  if (visibleCandles.length < 2) {
    return (
      <div className={`${tall ? 'h-[460px] lg:h-[560px]' : 'h-[360px]'} flex items-center justify-center text-sm text-slate-500 dark:text-amber-100/70`}>
        No live candle history returned for {pairLabel}.
      </div>
    );
  }

  const displayCandles = visibleCandles;
  const W = tall ? 960 : 860;
  const H = expanded ? 580 : tall ? 520 : 340;
  const padLeft = tall ? 14 : 12;
  const padRight = tall ? 132 : 92;
  const padTop = tall ? 24 : 18;
  const volBottom = tall ? 28 : 18;
  const volHeight = tall ? 76 : 56;
  const priceHeight = H - padTop - volHeight - (tall ? 34 : 24);
  const plotW = W - padLeft - padRight;
  const axisFontSize = tall ? 14.5 : 10;
  const timeFontSize = tall ? 13.5 : 10;
  const overlayFontSize = tall ? 13 : 9;
  const badgeHeight = tall ? 26 : 18;

  const allValues: number[] = [];
  displayCandles.forEach((c, i) => {
    allValues.push(c.high, c.low);
    if (showBoll && indicators.boll[i]?.upper !== null && indicators.boll[i]?.lower !== null) {
      allValues.push(indicators.boll[i].upper!, indicators.boll[i].lower!);
    }
  });
  const baseMinP = Math.min(...allValues);
  const baseMaxP = Math.max(...allValues);
  const baseRangeP = baseMaxP - baseMinP || baseMinP * 0.01 || 1;
  // Gently include active open position Entry/TP/SL lines if reasonably close to current candle range
  if (Array.isArray(signalLevels?.activeTradeLines)) {
    signalLevels.activeTradeLines.slice(0, 4).forEach((pos) => {
      [pos.entryPrice, pos.tp1Price, pos.tp2Price, pos.stopLossPrice].forEach((lv) => {
        if (
          typeof lv === 'number' &&
          Number.isFinite(lv) &&
          lv > 0 &&
          lv >= baseMinP - baseRangeP * 1.4 &&
          lv <= baseMaxP + baseRangeP * 1.4
        ) {
          allValues.push(lv);
        }
      });
    });
  }
  const minP = Math.min(...allValues);
  const maxP = Math.max(...allValues);
  const rangeP = maxP - minP || minP * 0.01 || 1;
  const paddedMin = minP - rangeP * 0.06;
  const paddedMax = maxP + rangeP * 0.06;
  const paddedRange = paddedMax - paddedMin || 1;

  const maxVol = Math.max(...displayCandles.map((c) => c.volume), 1e-9);
  const stepX = plotW / displayCandles.length;
  const candleW = tall
    ? Math.max(4, Math.min(16, stepX * 0.68))
    : Math.max(2.5, Math.min(11, stepX * 0.66));

  const yOf = (price: number) => padTop + ((paddedMax - price) / paddedRange) * priceHeight;
  const xOf = (idx: number) => padLeft + idx * stepX + stepX / 2;

  const buildPath = (series: (number | null)[]) => {
    let d = '';
    series.forEach((val, idx) => {
      if (val === null) return;
      d += `${d === '' ? 'M' : 'L'} ${xOf(idx).toFixed(1)} ${yOf(val).toFixed(1)} `;
    });
    return d;
  };

  const activeIdx = hoverIdx !== null && hoverIdx < displayCandles.length ? hoverIdx : displayCandles.length - 1;
  const activeCandle = displayCandles[activeIdx];
  const activeBull = activeCandle.close >= activeCandle.open;
  const activeEma9 = indicators.ema9[activeIdx];
  const activeEma21 = indicators.ema21[activeIdx];
  const activeRsi = indicators.rsi[activeIdx];

  const handlePointer = (clientX: number, rect: DOMRect) => {
    const relX = ((clientX - rect.left) / rect.width) * W;
    const rawIdx = Math.floor((relX - padLeft) / stepX);
    setHoverIdx(Math.max(0, Math.min(displayCandles.length - 1, rawIdx)));
  };

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const price = paddedMax - frac * paddedRange;
    const y = padTop + frac * priceHeight;
    return { price, y };
  });

  const linePath = displayCandles
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(c.close).toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${xOf(displayCandles.length - 1).toFixed(1)} ${padTop + priceHeight} L ${xOf(0).toFixed(1)} ${padTop + priceHeight} Z`;

  return (
    <div className="space-y-2.5 select-none">
      {/* LIVE OHLCV READOUT HEADER */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 font-mono tabular-nums px-1 ${
          tall ? 'text-xs sm:text-sm' : 'text-[11px]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-slate-700 dark:text-slate-200">
          <span className="text-slate-500 dark:text-slate-400 font-semibold">
            {new Date(activeCandle.time).toLocaleString([], {
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}
          </span>
          <span>
            O <strong className={activeBull ? 'text-emerald-500' : 'text-rose-500'}>{fmtPrice(activeCandle.open)}</strong>
          </span>
          <span>
            H <strong className={activeBull ? 'text-emerald-500' : 'text-rose-500'}>{fmtPrice(activeCandle.high)}</strong>
          </span>
          <span>
            L <strong className={activeBull ? 'text-emerald-500' : 'text-rose-500'}>{fmtPrice(activeCandle.low)}</strong>
          </span>
          <span>
            C <strong className={activeBull ? 'text-emerald-500' : 'text-rose-500'}>{fmtPrice(activeCandle.close)}</strong>
          </span>
          <span>
            Vol <strong className="text-[#18122B] dark:text-amber-100">{activeCandle.volume >= 1000 ? `${(activeCandle.volume / 1000).toFixed(2)}K` : activeCandle.volume.toFixed(2)}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {showEma && activeEma9 !== null && (
            <span className="text-amber-500 font-semibold">EMA9 {fmtPrice(activeEma9)}</span>
          )}
          {showEma && activeEma21 !== null && (
            <span className="text-violet-400 font-semibold">EMA21 {fmtPrice(activeEma21)}</span>
          )}
          {showRsi && activeRsi !== null && (
            <span className="text-sky-400 font-semibold">RSI14 {activeRsi.toFixed(1)}</span>
          )}
          {tall && candles.length > 40 && (
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/90 p-0.5 text-[11px]">
              <span className="px-1.5 text-slate-500 dark:text-slate-400 font-sans font-semibold">Zoom:</span>
              {(
                [
                  { v: 40 as const, label: 'Kubwa' },
                  { v: 75 as const, label: 'Kati' },
                  { v: 0 as const, label: 'Zote' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    setHoverIdx(null);
                    setZoomBars(opt.v);
                  }}
                  className={`px-2 py-0.5 rounded font-sans font-bold transition ${
                    zoomBars === opt.v
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* MAIN SVG CANDLESTICK + VOLUME CANVAS (HORIZONTALLY SCROLLABLE ON NARROW SCREENS WHEN TALL FOR CRISP TEXT) */}
      <div className={tall ? 'w-full overflow-x-auto pb-1' : 'w-full'}>
        <div className={tall ? (expanded ? 'min-w-[820px] w-full' : 'min-w-[700px] w-full') : 'w-full'}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className={`w-full ${
              expanded
                ? 'h-[60vh] min-h-[460px] max-h-[760px]'
                : tall
                  ? 'h-[430px] sm:h-[520px] lg:h-[590px]'
                  : 'h-[290px] sm:h-[340px]'
            } cursor-crosshair touch-pan-x`}
            onMouseMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
            onTouchMove={(e) => {
              if (e.touches[0]) handlePointer(e.touches[0].clientX, e.currentTarget.getBoundingClientRect());
            }}
            onMouseLeave={() => setHoverIdx(null)}
          >
        <defs>
          <linearGradient id="tradeAreaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D4AF37" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#D4AF37" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal price gridlines & right price axis */}
        {yTicks.map((t, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={t.y}
              x2={W - padRight}
              y2={t.y}
              stroke="currentColor"
              strokeOpacity={tall ? '0.12' : '0.08'}
              strokeDasharray="3 3"
            />
            <text
              x={W - padRight + 8}
              y={t.y + (tall ? 5 : 3)}
              fontSize={axisFontSize}
              fontWeight={tall ? '700' : '500'}
              className={tall ? 'fill-slate-700 dark:fill-slate-200 font-mono' : 'fill-slate-400 dark:fill-slate-500 font-mono'}
            >
              {fmtPrice(t.price)}
            </text>
          </g>
        ))}

        {/* Bollinger Bands */}
        {showBoll && (
          <g fill="none" strokeWidth={tall ? '1.5' : '1.15'}>
            <path
              d={buildPath(indicators.boll.map((b) => b.upper))}
              stroke="#8B5CF6"
              strokeOpacity="0.65"
            />
            <path
              d={buildPath(indicators.boll.map((b) => b.mid))}
              stroke="#8B5CF6"
              strokeOpacity="0.35"
              strokeDasharray="3 3"
            />
            <path
              d={buildPath(indicators.boll.map((b) => b.lower))}
              stroke="#8B5CF6"
              strokeOpacity="0.65"
            />
          </g>
        )}

        {/* Candles or Line */}
        {mode === 'line' ? (
          <g>
            <path d={areaPath} fill="url(#tradeAreaFill)" />
            <path
              d={linePath}
              fill="none"
              stroke="#D4AF37"
              strokeWidth={tall ? '2.6' : '2'}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        ) : (
          <g>
            {displayCandles.map((c, idx) => {
              const bull = c.close >= c.open;
              const color = bull ? '#10B981' : '#EF4444';
              const cx = xOf(idx);
              const yOpen = yOf(c.open);
              const yClose = yOf(c.close);
              const yHigh = yOf(c.high);
              const yLow = yOf(c.low);
              const bodyTop = Math.min(yOpen, yClose);
              const bodyH = Math.max(2, Math.abs(yClose - yOpen));
              return (
                <g key={c.time}>
                  <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth={tall ? '1.6' : '1.2'} />
                  <rect
                    x={cx - candleW / 2}
                    y={bodyTop}
                    width={candleW}
                    height={bodyH}
                    rx="1"
                    fill={color}
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* EMA 9 & EMA 21 */}
        {showEma && (
          <g fill="none" strokeWidth={tall ? '2' : '1.4'}>
            <path d={buildPath(indicators.ema9)} stroke="#F59E0B" />
            <path d={buildPath(indicators.ema21)} stroke="#A78BFA" />
          </g>
        )}

        {/* Volume Histogram */}
        <g>
          {displayCandles.map((c, idx) => {
            const bull = c.close >= c.open;
            const vh = Math.max(1.5, (c.volume / maxVol) * volHeight);
            const vy = H - volBottom - vh;
            return (
              <rect
                key={`v-${c.time}`}
                x={xOf(idx) - candleW / 2}
                y={vy}
                width={candleW}
                height={vh}
                fill={bull ? '#10B981' : '#EF4444'}
                fillOpacity="0.38"
              />
            );
          })}
        </g>

        {/* Bottom Time Labels */}
        {[0, Math.floor(displayCandles.length / 3), Math.floor((displayCandles.length * 2) / 3), displayCandles.length - 1].map(
          (idx) => {
            const c = displayCandles[idx];
            if (!c) return null;
            return (
              <text
                key={`t-${idx}`}
                x={idx === 0 ? Math.max(padLeft + 36, xOf(idx)) : idx === displayCandles.length - 1 ? Math.min(W - padRight - 36, xOf(idx)) : xOf(idx)}
                y={H - (tall ? 6 : 3)}
                textAnchor="middle"
                fontSize={timeFontSize}
                fontWeight={tall ? '600' : '500'}
                className={tall ? 'fill-slate-600 dark:fill-slate-300 font-mono' : 'fill-slate-400 dark:fill-slate-500 font-mono'}
              >
                {new Date(c.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </text>
            );
          }
        )}

        {/* AHRAXHY BOT ACTIVE GRID LINES */}
        {Array.isArray(signalLevels?.gridLevels) &&
          signalLevels.gridLevels.slice(0, 16).map((lvl, idx) => {
            if (!Number.isFinite(lvl) || lvl < paddedMin || lvl > paddedMax) return null;
            const gy = yOf(lvl);
            return (
              <g key={`grid-${idx}`}>
                <line
                  x1={padLeft}
                  y1={gy}
                  x2={W - padRight}
                  y2={gy}
                  stroke="#F59E0B"
                  strokeOpacity="0.32"
                  strokeWidth="1"
                  strokeDasharray="2 4"
                />
                {idx % 2 === 0 && (
                  <text
                    x={W - padRight - 64}
                    y={gy - 2}
                    fontSize="8"
                    className="fill-amber-500/80 font-mono"
                  >
                    G{idx + 1} {fmtPrice(lvl)}
                  </text>
                )}
              </g>
            );
          })}

        {/* PHASE 5: SMART MONEY CONCEPTS (ORDER BLOCKS & FAIR VALUE GAPS) */}
        {Array.isArray(signalLevels?.smcZones) &&
          signalLevels.smcZones.slice(0, 6).map((z, idx) => {
            const top = Math.max(z.top, z.bottom);
            const bottom = Math.min(z.top, z.bottom);
            if (bottom > paddedMax || top < paddedMin) return null;
            const yTop = yOf(Math.min(paddedMax, top));
            const yBot = yOf(Math.max(paddedMin, bottom));
            const rectH = Math.max(3, yBot - yTop);
            const isBull = z.kind.startsWith('BULL');
            const isFvg = z.kind.includes('FVG');
            const fill = isBull ? (isFvg ? '#06B6D4' : '#10B981') : isFvg ? '#F59E0B' : '#EF4444';
            const label = z.kind.replace('_', ' ');
            return (
              <g key={z.id || `smc-${idx}`}>
                <rect
                  x={padLeft + plotW * 0.42}
                  y={yTop}
                  width={plotW * 0.58}
                  height={rectH}
                  fill={fill}
                  fillOpacity="0.11"
                  stroke={fill}
                  strokeOpacity="0.4"
                  strokeWidth="0.75"
                />
                <text
                  x={W - padRight - 58}
                  y={yTop + Math.min(10, rectH - 1)}
                  fontSize="7.5"
                  fontWeight="700"
                  fill={fill}
                  className="font-mono"
                >
                  {label}
                </text>
              </g>
            );
          })}

        {/* PHASE 5: VOLUME PROFILE POC / VAH / VAL OVERLAYS */}
        {signalLevels?.pocUsd &&
          signalLevels.pocUsd >= paddedMin &&
          signalLevels.pocUsd <= paddedMax && (
            <g>
              <line
                x1={padLeft}
                y1={yOf(signalLevels.pocUsd)}
                x2={W - padRight}
                y2={yOf(signalLevels.pocUsd)}
                stroke="#A855F7"
                strokeOpacity="0.75"
                strokeWidth="1.25"
                strokeDasharray="6 3"
              />
              <text
                x={W - padRight - 88}
                y={yOf(signalLevels.pocUsd) - 3}
                fontSize="8.5"
                fontWeight="700"
                className="fill-purple-400 font-mono"
              >
                POC {fmtPrice(signalLevels.pocUsd)}
              </text>
            </g>
          )}
        {signalLevels?.vahUsd &&
          signalLevels.vahUsd >= paddedMin &&
          signalLevels.vahUsd <= paddedMax && (
            <line
              x1={padLeft}
              y1={yOf(signalLevels.vahUsd)}
              x2={W - padRight}
              y2={yOf(signalLevels.vahUsd)}
              stroke="#A855F7"
              strokeOpacity="0.32"
              strokeWidth="0.9"
              strokeDasharray="2 4"
            />
          )}
        {signalLevels?.valUsd &&
          signalLevels.valUsd >= paddedMin &&
          signalLevels.valUsd <= paddedMax && (
            <line
              x1={padLeft}
              y1={yOf(signalLevels.valUsd)}
              x2={W - padRight}
              y2={yOf(signalLevels.valUsd)}
              stroke="#A855F7"
              strokeOpacity="0.32"
              strokeWidth="0.9"
              strokeDasharray="2 4"
            />
          )}

        {/* AHRAXHY BOT SMART LIMIT ENTRY OVERLAY */}
        {signalLevels?.limitEntryUsd &&
          signalLevels.limitEntryUsd >= paddedMin &&
          signalLevels.limitEntryUsd <= paddedMax && (
            <g>
              <line
                x1={padLeft}
                y1={yOf(signalLevels.limitEntryUsd)}
                x2={W - padRight}
                y2={yOf(signalLevels.limitEntryUsd)}
                stroke="#38BDF8"
                strokeOpacity="0.7"
                strokeWidth="1.15"
                strokeDasharray="4 3"
              />
              <text
                x={padLeft + 4}
                y={yOf(signalLevels.limitEntryUsd) - 4}
                fontSize="9"
                fontWeight="700"
                className="fill-sky-400 font-mono"
              >
                LIMIT {fmtPrice(signalLevels.limitEntryUsd)}
              </text>
            </g>
          )}

        {/* AHRAXHY BOT ENTRY OVERLAY */}
        {signalLevels?.entryUsd &&
          signalLevels.entryUsd >= paddedMin &&
          signalLevels.entryUsd <= paddedMax && (
            <g>
              <line
                x1={padLeft}
                y1={yOf(signalLevels.entryUsd)}
                x2={W - padRight}
                y2={yOf(signalLevels.entryUsd)}
                stroke="#D4AF37"
                strokeOpacity="0.75"
                strokeWidth={tall ? '1.6' : '1.1'}
                strokeDasharray="4 3"
              />
              {tall && (
                <rect
                  x={padLeft + 4}
                  y={yOf(signalLevels.entryUsd) - 21}
                  width="172"
                  height="19"
                  rx="4"
                  fill="#0B0E17"
                  fillOpacity="0.86"
                  stroke="#D4AF37"
                  strokeOpacity="0.6"
                  strokeWidth="0.8"
                />
              )}
              <text
                x={padLeft + (tall ? 10 : 4)}
                y={yOf(signalLevels.entryUsd) - (tall ? 7 : 4)}
                fontSize={overlayFontSize}
                fontWeight="700"
                className="fill-amber-400 font-mono"
              >
                ENTRY {fmtPrice(signalLevels.entryUsd)}
              </text>
            </g>
          )}

        {/* AHRAXHY BOT TP1 (50% + BREAKEVEN) OVERLAY */}
        {signalLevels?.tp1Usd &&
          signalLevels.tp1Usd >= paddedMin &&
          signalLevels.tp1Usd <= paddedMax && (
            <g>
              <line
                x1={padLeft}
                y1={yOf(signalLevels.tp1Usd)}
                x2={W - padRight}
                y2={yOf(signalLevels.tp1Usd)}
                stroke="#14B8A6"
                strokeOpacity="0.78"
                strokeWidth={tall ? '1.6' : '1.15'}
                strokeDasharray="3 3"
              />
              <text
                x={padLeft + (tall ? 10 : 4)}
                y={yOf(signalLevels.tp1Usd) - (tall ? 7 : 4)}
                fontSize={overlayFontSize}
                fontWeight="700"
                className="fill-teal-400 font-mono"
              >
                TP1 (50%+BE) {fmtPrice(signalLevels.tp1Usd)}
              </text>
            </g>
          )}

        {/* AHRAXHY BOT TP2 / SL OVERLAY LINES */}
        {signalLevels?.takeProfitUsd &&
          signalLevels.takeProfitUsd >= paddedMin &&
          signalLevels.takeProfitUsd <= paddedMax && (
            <g>
              <line
                x1={padLeft}
                y1={yOf(signalLevels.takeProfitUsd)}
                x2={W - padRight}
                y2={yOf(signalLevels.takeProfitUsd)}
                stroke="#10B981"
                strokeOpacity="0.82"
                strokeWidth={tall ? '1.7' : '1.25'}
                strokeDasharray="5 3"
              />
              {tall && (
                <rect
                  x={padLeft + 4}
                  y={yOf(signalLevels.takeProfitUsd) - 21}
                  width="156"
                  height="19"
                  rx="4"
                  fill="#06281E"
                  fillOpacity="0.88"
                  stroke="#10B981"
                  strokeOpacity="0.6"
                  strokeWidth="0.8"
                />
              )}
              <text
                x={padLeft + (tall ? 10 : 4)}
                y={yOf(signalLevels.takeProfitUsd) - (tall ? 7 : 4)}
                fontSize={overlayFontSize}
                fontWeight="700"
                className="fill-emerald-400 font-mono"
              >
                {signalLevels.tp1Usd ? 'TP2' : 'TP'} {fmtPrice(signalLevels.takeProfitUsd)}
              </text>
            </g>
          )}
        {signalLevels?.stopLossUsd &&
          signalLevels.stopLossUsd >= paddedMin &&
          signalLevels.stopLossUsd <= paddedMax && (
            <g>
              <line
                x1={padLeft}
                y1={yOf(signalLevels.stopLossUsd)}
                x2={W - padRight}
                y2={yOf(signalLevels.stopLossUsd)}
                stroke="#EF4444"
                strokeOpacity="0.82"
                strokeWidth={tall ? '1.7' : '1.25'}
                strokeDasharray="5 3"
              />
              {tall && (
                <rect
                  x={padLeft + 4}
                  y={yOf(signalLevels.stopLossUsd) + 4}
                  width="156"
                  height="19"
                  rx="4"
                  fill="#2C0B13"
                  fillOpacity="0.88"
                  stroke="#EF4444"
                  strokeOpacity="0.6"
                  strokeWidth="0.8"
                />
              )}
              <text
                x={padLeft + (tall ? 10 : 4)}
                y={yOf(signalLevels.stopLossUsd) + (tall ? 18 : 11)}
                fontSize={overlayFontSize}
                fontWeight="700"
                className="fill-rose-400 font-mono"
              >
                SL {fmtPrice(signalLevels.stopLossUsd)}
              </text>
            </g>
          )}

        {/* PHASE 7: LIVE OPEN POSITION TRADE LINES (ENTRY · TP1 · TP2 · SL/BE) */}
        {Array.isArray(signalLevels?.activeTradeLines) &&
          signalLevels.activeTradeLines.slice(0, 4).map((pos, idx) => {
            const tagPrefix = pos.mode === 'live' ? 'LIVE' : 'PAPER';
            const sideColor = pos.side === 'buy' ? '#38BDF8' : '#FB923C';
            const offsetX = padLeft + 6 + idx * 140;
            return (
              <g key={`active_trade_line_${pos.id}`}>
                {pos.entryPrice >= paddedMin && pos.entryPrice <= paddedMax && (
                  <g>
                    <line
                      x1={padLeft}
                      y1={yOf(pos.entryPrice)}
                      x2={W - padRight}
                      y2={yOf(pos.entryPrice)}
                      stroke={sideColor}
                      strokeOpacity="0.9"
                      strokeWidth="1.45"
                    />
                    <rect
                      x={Math.min(W - padRight - 134, offsetX)}
                      y={yOf(pos.entryPrice) - 13}
                      width="132"
                      height="13"
                      rx="2"
                      fill={sideColor}
                      fillOpacity="0.92"
                    />
                    <text
                      x={Math.min(W - padRight - 130, offsetX + 4)}
                      y={yOf(pos.entryPrice) - 3.5}
                      fontSize="8.5"
                      fontWeight="700"
                      fill="#0B0915"
                      className="font-mono"
                    >
                      {tagPrefix} {pos.side.toUpperCase()} {fmtPrice(pos.entryPrice)}
                    </text>
                  </g>
                )}
                {pos.tp1Price &&
                  !pos.tp1Hit &&
                  pos.tp1Price >= paddedMin &&
                  pos.tp1Price <= paddedMax && (
                    <g>
                      <line
                        x1={padLeft}
                        y1={yOf(pos.tp1Price)}
                        x2={W - padRight}
                        y2={yOf(pos.tp1Price)}
                        stroke="#14B8A6"
                        strokeOpacity="0.88"
                        strokeWidth="1.2"
                        strokeDasharray="4 2"
                      />
                      <text
                        x={W - padRight - 104}
                        y={yOf(pos.tp1Price) - 3}
                        fontSize="8.5"
                        fontWeight="700"
                        className="fill-teal-400 font-mono"
                      >
                        POS TP1 {fmtPrice(pos.tp1Price)}
                      </text>
                    </g>
                  )}
                {pos.tp2Price &&
                  pos.tp2Price >= paddedMin &&
                  pos.tp2Price <= paddedMax && (
                    <g>
                      <line
                        x1={padLeft}
                        y1={yOf(pos.tp2Price)}
                        x2={W - padRight}
                        y2={yOf(pos.tp2Price)}
                        stroke="#10B981"
                        strokeOpacity="0.92"
                        strokeWidth="1.35"
                        strokeDasharray="6 3"
                      />
                      <text
                        x={W - padRight - 104}
                        y={yOf(pos.tp2Price) - 3}
                        fontSize="8.5"
                        fontWeight="700"
                        className="fill-emerald-400 font-mono"
                      >
                        POS TP2 {fmtPrice(pos.tp2Price)}
                      </text>
                    </g>
                  )}
                {pos.stopLossPrice &&
                  pos.stopLossPrice >= paddedMin &&
                  pos.stopLossPrice <= paddedMax && (
                    <g>
                      <line
                        x1={padLeft}
                        y1={yOf(pos.stopLossPrice)}
                        x2={W - padRight}
                        y2={yOf(pos.stopLossPrice)}
                        stroke={pos.breakevenLocked ? '#34D399' : '#F43F5E'}
                        strokeOpacity="0.92"
                        strokeWidth="1.35"
                        strokeDasharray="4 2"
                      />
                      <text
                        x={W - padRight - 110}
                        y={yOf(pos.stopLossPrice) + 10}
                        fontSize="8.5"
                        fontWeight="700"
                        className={pos.breakevenLocked ? 'fill-emerald-400 font-mono' : 'fill-rose-400 font-mono'}
                      >
                        {pos.breakevenLocked ? 'SL·BE' : 'POS SL'} {fmtPrice(pos.stopLossPrice)}
                      </text>
                    </g>
                  )}
              </g>
            );
          })}

        {/* LIVE REAL-TIME MARKET PRICE LINE & PULSING ACTIVE CANDLE DOT */}
        {(() => {
          const lastC = displayCandles[displayCandles.length - 1];
          const lastBull = lastC.close >= lastC.open;
          const liveColor = lastBull ? '#10B981' : '#EF4444';
          const liveY = yOf(lastC.close);
          const liveX = xOf(displayCandles.length - 1);
          return (
            <g>
              <line
                x1={padLeft}
                y1={liveY}
                x2={W - padRight}
                y2={liveY}
                stroke={liveColor}
                strokeOpacity="0.65"
                strokeWidth={tall ? '1.5' : '1.15'}
                strokeDasharray="4 3"
              />
              {liveStreaming && (
                <circle
                  cx={liveX}
                  cy={liveY}
                  r={tall ? '7' : '6'}
                  fill={liveColor}
                  fillOpacity="0.25"
                  className="animate-ping"
                  style={{ transformOrigin: `${liveX}px ${liveY}px` }}
                />
              )}
              <circle cx={liveX} cy={liveY} r={tall ? '4' : '3'} fill={liveColor} />
              {hoverIdx === null && (
                <g>
                  <rect
                    x={W - padRight + 3}
                    y={liveY - badgeHeight / 2}
                    width={padRight - 6}
                    height={badgeHeight}
                    rx="5"
                    fill={liveColor}
                  />
                  <text
                    x={W - padRight + 9}
                    y={liveY + (tall ? 5 : 3)}
                    fontSize={axisFontSize}
                    fontWeight="700"
                    fill="#FFFFFF"
                    className="font-mono"
                  >
                    {fmtPrice(lastC.close)}
                  </text>
                </g>
              )}
            </g>
          );
        })()}

        {/* Interactive Crosshair & Current Price Pill */}
        {hoverIdx !== null && (
          <g>
            <line
              x1={xOf(activeIdx)}
              y1={padTop}
              x2={xOf(activeIdx)}
              y2={H - volBottom}
              stroke="#D4AF37"
              strokeOpacity="0.6"
              strokeDasharray="3 3"
            />
            <line
              x1={padLeft}
              y1={yOf(activeCandle.close)}
              x2={W - padRight}
              y2={yOf(activeCandle.close)}
              stroke="#D4AF37"
              strokeOpacity="0.5"
              strokeDasharray="3 3"
            />
            <rect
              x={W - padRight + 3}
              y={yOf(activeCandle.close) - badgeHeight / 2}
              width={padRight - 6}
              height={badgeHeight}
              rx="5"
              fill="#D4AF37"
            />
            <text
              x={W - padRight + 9}
              y={yOf(activeCandle.close) + (tall ? 5 : 3)}
              fontSize={axisFontSize}
              fontWeight="700"
              fill="#120D05"
              className="font-mono"
            >
              {fmtPrice(activeCandle.close)}
            </text>
          </g>
        )}
          </svg>

          {/* RSI(14) SUB-CHART */}
          {showRsi && (
            <div className="pt-1 border-t border-amber-900/10 dark:border-amber-400/15">
              <svg viewBox={`0 0 ${W} ${tall ? 88 : 68}`} className={`w-full ${tall ? 'h-[82px]' : 'h-[64px]'}`}>
                <line x1={padLeft} y1={tall ? 18 : 14} x2={W - padRight} y2={tall ? 18 : 14} stroke="#EF4444" strokeOpacity="0.32" strokeDasharray="3 3" />
                <line x1={padLeft} y1={tall ? 68 : 54} x2={W - padRight} y2={tall ? 68 : 54} stroke="#10B981" strokeOpacity="0.32" strokeDasharray="3 3" />
                {tall && (
                  <text x={padLeft + 4} y={16} fontSize="12" fontWeight="700" className="fill-sky-400 font-mono">
                    RSI(14)
                  </text>
                )}
                <text x={W - padRight + 8} y={tall ? 23 : 17} fontSize={tall ? 13 : 9} fontWeight={tall ? '700' : '500'} className="fill-rose-400 font-mono">
                  70
                </text>
                <text x={W - padRight + 8} y={tall ? 73 : 57} fontSize={tall ? 13 : 9} fontWeight={tall ? '700' : '500'} className="fill-emerald-400 font-mono">
                  30
                </text>
                <path
                  d={(() => {
                    let d = '';
                    const hSpan = tall ? 74 : 56;
                    const baseY = tall ? 80 : 62;
                    indicators.rsi.forEach((v, idx) => {
                      if (v === null) return;
                      const y = baseY - (v / 100) * hSpan;
                      d += `${d === '' ? 'M' : 'L'} ${xOf(idx).toFixed(1)} ${y.toFixed(1)} `;
                    });
                    return d;
                  })()}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={tall ? '2' : '1.5'}
                />
              </svg>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
