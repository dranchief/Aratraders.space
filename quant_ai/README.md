# AHRAXHY QUANT AI — Institutional Multi-Market Trading Architecture

## Overview
AHRAXHY QUANT AI unifies two independent quantitative trading environments behind one **Mandatory Independent Unified Risk Engine**:
1. **Forex & Metals Engine (MetaTrader 4 & MetaTrader 5)** — Native compilable `AhraxhyQuantAI_MT4.mq4` and `AhraxhyQuantAI_MT5.mq5` Expert Advisors communicating securely over HTTPS with `/api/quant/ea/*` using `X-EA-Bridge-Key`.
2. **On-Chain DEX Intelligence Engine** — Multi-chain token liquidity, cross-DEX arbitrage cost analysis, and multi-factor contract security scanning (DexScreener + GoPlus Security) across Ethereum, BNB Smart Chain, Base, Arbitrum, Polygon, and Solana with strictly client-side non-custodial wallet signing.

## Compiling & Deploying Native MT4 / MT5 EAs
1. Download **`AhraxhyQuantAI_MT4.mq4`** or **`AhraxhyQuantAI_MT5.mq5`** directly from the **BOTS** page (`MT4 / MT5 EAs` tab).
2. Open MetaTrader 4/5 → `File` → `Open Data Folder` → copy the file into `MQL4/Experts/` (MT4) or `MQL5/Experts/` (MT5).
3. Open **MetaEditor** (F4), open the file, and press **Compile (F7)** to produce the native `.ex4` / `.ex5` binary with zero warnings.
4. In MetaTrader, go to `Tools` → `Options` → `Expert Advisors` → enable **Allow WebRequest for listed URL** and add your SafeWallet server URL.
5. Set `AHRAXHY_EA_BRIDGE_SECRET` in AI Studio **Settings → Secrets**, and paste the same key into `InpBridgeToken` inside the EA inputs.
6. Keep `InpLiveExecutionEnabled = false` until you have validated on **MT5 Strategy Tester (`Every tick based on real ticks`)** and a **Demo / Cent Account**.

## Mandatory Risk Invariants (Zero Bypass)
- **Zero Martingale, zero unlimited averaging down, zero hidden grid.**
- **Hard Stop-Loss & Take-Profit mandatory** on every trade (`SL < Entry < TP` for BUY; `TP < Entry < SL` for SELL).
- **Conservative defaults:** 0.5% risk per trade, 3.0% max daily loss, 8.0% max portfolio drawdown, Live Trading disabled by default.
- **Non-Custodial On-Chain Security:** Private keys and seed phrases NEVER leave the user's browser or touch AI/backend APIs.

## Standalone Python Quantitative Module
Run the Python quantitative intelligence & Monte Carlo validator directly:
```bash
python3 quant_ai/ahraxhy_quant_brain.py
```
