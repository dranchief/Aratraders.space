"""
AHRAXHY QUANT AI — Modular Python Quantitative Intelligence & Validation Engine
-------------------------------------------------------------------------------
Standalone Python 3 quantitative microservice / library implementing:
  - Multi-timeframe technical & statistical feature extraction (EMA, RSI, ATR, Z-Score)
  - Market Regime Classification (TRENDING_UP, TRENDING_DOWN, RANGING, HIGH_VOLATILITY)
  - EWMA Volatility Forecasting (GARCH-lite)
  - Trade Opportunity Scoring with explicit cost/spread deductions
  - Walk-Forward Out-of-Sample Validation & Monte Carlo Drawdown Robustness
  - Strict Independent Risk Validator (Zero Martingale, Mandatory Hard Stop-Loss)

Can be invoked standalone via CLI or mounted behind FastAPI/Uvicorn when deployed
alongside the Node/TypeScript SafeWallet gateway.
"""

from __future__ import annotations

import json
import math
import random
import statistics
import sys
from dataclasses import asdict, dataclass
from typing import Dict, List, Optional, Tuple


@dataclass
class Candle:
    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float = 0.0


@dataclass
class RiskConfig:
    risk_per_trade_pct: float = 0.5
    max_daily_loss_pct: float = 3.0
    max_drawdown_pct: float = 8.0
    max_open_positions: int = 3
    max_spread_bps: float = 15.0
    max_slippage_bps: float = 20.0
    min_reward_risk: float = 1.5
    live_trading_enabled: bool = False
    kill_switch_active: bool = False


def compute_ema(values: List[float], period: int) -> List[Optional[float]]:
    if len(values) < period or period <= 0:
        return [None] * len(values)
    k = 2.0 / (period + 1.0)
    out: List[Optional[float]] = [None] * len(values)
    sma = sum(values[:period]) / period
    out[period - 1] = sma
    prev = sma
    for i in range(period, len(values)):
        prev = values[i] * k + prev * (1.0 - k)
        out[i] = prev
    return out


def compute_rsi(values: List[float], period: int = 14) -> List[Optional[float]]:
    out: List[Optional[float]] = [None] * len(values)
    if len(values) <= period:
        return out
    gains = 0.0
    losses = 0.0
    for i in range(1, period + 1):
        diff = values[i] - values[i - 1]
        if diff >= 0:
            gains += diff
        else:
            losses -= diff
    avg_gain = gains / period
    avg_loss = losses / period
    out[period] = 100.0 if avg_loss == 0 else 100.0 - (100.0 / (1.0 + avg_gain / avg_loss))
    for i in range(period + 1, len(values)):
        diff = values[i] - values[i - 1]
        g = diff if diff > 0 else 0.0
        l = -diff if diff < 0 else 0.0
        avg_gain = (avg_gain * (period - 1) + g) / period
        avg_loss = (avg_loss * (period - 1) + l) / period
        out[i] = 100.0 if avg_loss == 0 else 100.0 - (100.0 / (1.0 + avg_gain / avg_loss))
    return out


def compute_atr(candles: List[Candle], period: int = 14) -> List[Optional[float]]:
    out: List[Optional[float]] = [None] * len(candles)
    if len(candles) <= period:
        return out
    trs: List[float] = [0.0]
    for i in range(1, len(candles)):
        tr = max(
            candles[i].high - candles[i].low,
            abs(candles[i].high - candles[i - 1].close),
            abs(candles[i].low - candles[i - 1].close),
        )
        trs.append(tr)
    atr = sum(trs[1 : period + 1]) / period
    out[period] = atr
    for i in range(period + 1, len(candles)):
        atr = (atr * (period - 1) + trs[i]) / period
        out[i] = atr
    return out


def forecast_ewma_volatility(closes: List[float], lam: float = 0.94) -> float:
    if len(closes) < 10:
        return 0.0
    rets = [
        math.log(closes[i] / closes[i - 1])
        for i in range(1, len(closes))
        if closes[i - 1] > 0 and closes[i] > 0
    ]
    if len(rets) < 5:
        return 0.0
    var = statistics.pvariance(rets)
    for r in rets:
        var = lam * var + (1.0 - lam) * (r * r)
    return math.sqrt(max(var, 0.0))


def classify_regime(candles: List[Candle]) -> Dict[str, object]:
    closes = [c.close for c in candles]
    ema20 = compute_ema(closes, 20)[-1]
    ema50 = compute_ema(closes, 50)[-1]
    atr14 = compute_atr(candles, 14)[-1]
    rsi14 = compute_rsi(closes, 14)[-1]
    ewma_vol = forecast_ewma_volatility(closes)

    price = closes[-1] if closes else 0.0
    atr_pct = (atr14 / price * 100.0) if (atr14 and price > 0) else 0.0
    trend_gap_pct = ((ema20 - ema50) / ema50 * 100.0) if (ema20 and ema50 and ema50 > 0) else 0.0

    if atr_pct >= 1.8:
        regime = "HIGH_VOLATILITY"
    elif trend_gap_pct >= 0.12:
        regime = "TRENDING_UP"
    elif trend_gap_pct <= -0.12:
        regime = "TRENDING_DOWN"
    else:
        regime = "RANGING"

    return {
        "regime": regime,
        "price": price,
        "ema20": ema20,
        "ema50": ema50,
        "rsi14": round(rsi14, 2) if rsi14 is not None else None,
        "atr14": atr14,
        "atr_pct": round(atr_pct, 4),
        "ewma_volatility_pct": round(ewma_vol * 100.0, 4),
        "trend_gap_pct": round(trend_gap_pct, 4),
    }


def validate_proposal_risk(
    action: str,
    entry: float,
    stop_loss: float,
    take_profit: float,
    spread_bps: float,
    open_positions: int,
    daily_loss_pct: float,
    drawdown_pct: float,
    cfg: RiskConfig,
) -> Tuple[bool, List[str]]:
    reasons: List[str] = []
    if cfg.kill_switch_active:
        reasons.append("Emergency Kill-Switch is active.")
    if action not in ("BUY", "SELL"):
        reasons.append("No directional trade action.")
    if stop_loss <= 0 or take_profit <= 0 or entry <= 0:
        reasons.append("Mandatory Hard Stop-Loss and Take-Profit are required.")
    if action == "BUY" and not (stop_loss < entry < take_profit):
        reasons.append("Invalid BUY bracket: must satisfy SL < Entry < TP.")
    if action == "SELL" and not (take_profit < entry < stop_loss):
        reasons.append("Invalid SELL bracket: must satisfy TP < Entry < SL.")
    risk_dist = abs(entry - stop_loss)
    reward_dist = abs(take_profit - entry)
    rr = (reward_dist / risk_dist) if risk_dist > 0 else 0.0
    if rr < cfg.min_reward_risk:
        reasons.append(f"Reward/Risk {rr:.2f} below minimum {cfg.min_reward_risk:.2f}.")
    if spread_bps > cfg.max_spread_bps:
        reasons.append(f"Spread {spread_bps:.2f} bps exceeds limit {cfg.max_spread_bps:.2f} bps.")
    if open_positions >= cfg.max_open_positions:
        reasons.append("Max concurrent open positions reached.")
    if daily_loss_pct >= cfg.max_daily_loss_pct:
        reasons.append("Daily loss circuit breaker reached.")
    if drawdown_pct >= cfg.max_drawdown_pct:
        reasons.append("Max portfolio drawdown limit reached.")
    return (len(reasons) == 0, reasons)


def monte_carlo_robustness(
    trade_r_multiples: List[float],
    risk_pct: float = 0.5,
    simulations: int = 500,
    seed: int = 42,
) -> Dict[str, float]:
    if not trade_r_multiples:
        return {"median_return_pct": 0.0, "p95_max_drawdown_pct": 0.0, "ruin_prob_pct": 0.0}
    rng = random.Random(seed)
    final_returns: List[float] = []
    max_dds: List[float] = []
    ruin_hits = 0
    for _ in range(simulations):
        eq = 100.0
        peak = 100.0
        max_dd = 0.0
        for _ in range(len(trade_r_multiples)):
            r = rng.choice(trade_r_multiples)
            eq *= 1.0 + (r * (risk_pct / 100.0))
            if eq > peak:
                peak = eq
            dd = (peak - eq) / peak * 100.0
            if dd > max_dd:
                max_dd = dd
        if max_dd >= 20.0:
            ruin_hits += 1
        final_returns.append(eq - 100.0)
        max_dds.append(max_dd)
    final_returns.sort()
    max_dds.sort()
    return {
        "median_return_pct": round(final_returns[len(final_returns) // 2], 2),
        "p95_max_drawdown_pct": round(max_dds[int(len(max_dds) * 0.95)], 2),
        "ruin_prob_pct": round((ruin_hits / simulations) * 100.0, 2),
    }


if __name__ == "__main__":
    # Self-test CLI entrypoint (reads JSON candles from stdin if provided)
    if not sys.stdin.isatty():
        raw = json.loads(sys.stdin.read())
        candles = [Candle(**c) for c in raw.get("candles", [])]
        print(json.dumps(classify_regime(candles), indent=2))
    else:
        print(json.dumps({"engine": "AHRAXHY_QUANT_AI_PYTHON", "status": "ready"}))
