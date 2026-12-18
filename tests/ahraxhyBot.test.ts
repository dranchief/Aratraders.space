import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  buildTwapSlices,
  checkEconomicNewsBlackout,
  computeAdaptiveMetaLearnerSignal,
  computePearsonCorrelation,
  estimateDynamicSlippageBps,
  evaluateLiveCorrelationGuard,
  getMevProtectedRpcUrl,
  getPersistedIdempotentOrder,
  getUserBotIsolationRecord,
  readAtomicJsonSafe,
  recordPersistedIdempotentOrder,
  runInstitutionalWalkForwardAndMonteCarlo,
  setCustomNewsBlackouts,
  updateUserBotIsolationRecord,
  writeAtomicJsonSafe,
  type SimpleCandle,
} from '../server/ahraxhyReliabilityCore';

function buildSyntheticCandles(count: number, drift = 0.0012): SimpleCandle[] {
  const candles: SimpleCandle[] = [];
  let price = 100;
  const startTs = Date.now() - count * 3600_000;
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i * 0.35) * 0.008 + drift;
    const open = price;
    const close = Math.max(1, open * (1 + wave));
    const high = Math.max(open, close) * 1.004;
    const low = Math.min(open, close) * 0.996;
    candles.push({
      ts: startTs + i * 3600_000,
      open: Number(open.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: 1000 + (i % 7) * 250,
    });
    price = close;
  }
  return candles;
}

test('1. Atomic JSON persistence & corrupt-file .bak auto-recovery', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahraxhy-atomic-'));
  const target = path.join(tmpDir, 'state.json');

  try {
    const ok1 = writeAtomicJsonSafe(target, { version: 1, balance: 5000 }, { keepBackup: true });
    assert.equal(ok1, true);
    const ok2 = writeAtomicJsonSafe(target, { version: 2, balance: 7500 }, { keepBackup: true });
    assert.equal(ok2, true);

    assert.deepEqual(readAtomicJsonSafe(target, { version: 0, balance: 0 }), {
      version: 2,
      balance: 7500,
    });

    // Simulate power loss / truncated write corrupting primary JSON file
    fs.writeFileSync(target, '{ "version": 2, "balan', 'utf8');
    const recovered = readAtomicJsonSafe(target, { version: 0, balance: 0 });
    assert.deepEqual(recovered, { version: 1, balance: 5000 });

    // Verify primary file was auto-healed on disk
    const healedRaw = JSON.parse(fs.readFileSync(target, 'utf8'));
    assert.equal(healedRaw.version, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('2. Disk-persisted SHA-256 order idempotency ledger blocks duplicate fills', () => {
  const uniqueKey = `test_order_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  assert.equal(getPersistedIdempotentOrder(uniqueKey).hit, false);

  recordPersistedIdempotentOrder({
    rawKey: uniqueKey,
    venue: 'bybit',
    symbol: 'BTCUSDT',
    result: { orderId: 'ORD-9991', filled: true },
    ttlMs: 120_000,
  });

  const hit = getPersistedIdempotentOrder(uniqueKey);
  assert.equal(hit.hit, true);
  assert.deepEqual(hit.result, { orderId: 'ORD-9991', filled: true });
});

test('3. Multi-tenant per-user bot isolation keeps risk & kill-switch independent', () => {
  const uidA = `tenant_a_${Date.now()}`;
  const uidB = `tenant_b_${Date.now()}`;

  const recA = updateUserBotIsolationRecord(uidA, {
    killSwitchActive: true,
    killSwitchReason: 'User A manual stop',
    riskPerTradePct: 0.25,
  });
  const recB = getUserBotIsolationRecord(uidB);

  assert.equal(recA.killSwitchActive, true);
  assert.equal(recA.riskPerTradePct, 0.25);
  assert.equal(recB.killSwitchActive, false);
  assert.equal(recB.riskPerTradePct, 0.5);
});

test('4. Live Pearson return correlation & FX base/quote currency exposure guard', () => {
  const seriesA = [100, 101, 102, 101.5, 103, 104, 103.2, 105, 106, 107, 106.5, 108, 109, 110];
  const seriesB = seriesA.map((v) => v * 1.15);
  const corr = computePearsonCorrelation(seriesA, seriesB);
  assert.ok(corr > 0.99, `Expected strong positive correlation, got ${corr}`);

  // EURUSD BUY + GBPUSD BUY both short USD -> exceeds maxCorrelatedExposure = 1
  const blocked = evaluateLiveCorrelationGuard({
    candidateSymbol: 'GBPUSD',
    candidateSide: 'BUY',
    candidateCloses: seriesB,
    openPositions: [{ symbol: 'EURUSD', side: 'BUY', closes: seriesA }],
    maxCorrelatedExposure: 1,
  });
  assert.equal(blocked.passed, false);
  assert.ok(blocked.sameCurrencyDirectionCount >= 2);

  // Opposite USD exposure (USDJPY BUY = Long USD vs EURUSD BUY = Short USD) cancels USD concentration
  const oppositeSeries = seriesA.map((v, i) => 150 - (v - 100) * 1.1 - i * 0.05);
  const allowed = evaluateLiveCorrelationGuard({
    candidateSymbol: 'USDJPY',
    candidateSide: 'BUY',
    candidateCloses: oppositeSeries,
    openPositions: [{ symbol: 'EURUSD', side: 'BUY', closes: seriesA }],
    maxCorrelatedExposure: 2,
  });
  assert.equal(allowed.passed, true);
});

test('5. High-impact macro news (NFP) & FX rollover blackout filter', () => {
  // First Friday of Jan 2027 is Jan 1, 2027 — 13:00 UTC is inside NFP blackout (12:15-13:45 UTC)
  const nfpMs = Date.UTC(2027, 0, 1, 13, 0, 0);
  const nfpStatus = checkEconomicNewsBlackout('EURUSD', nfpMs);
  assert.equal(nfpStatus.blocked, true);
  assert.match(String(nfpStatus.activeEvent), /NFP/i);

  // Daily FX rollover window 22:00 UTC
  const rolloverMs = Date.UTC(2027, 0, 12, 22, 0, 0);
  const rolloverStatus = checkEconomicNewsBlackout('GBPUSD', rolloverMs);
  assert.equal(rolloverStatus.blocked, true);
  assert.match(String(rolloverStatus.activeEvent), /Rollover/i);

  // Normal liquid London/NY session Tuesday 14:30 UTC
  const normalMs = Date.UTC(2027, 0, 12, 14, 30, 0);
  const normalStatus = checkEconomicNewsBlackout('EURUSD', normalMs);
  assert.equal(normalStatus.blocked, false);

  // Custom blackout window check (and clean up afterwards)
  const customStart = new Date(normalMs - 60_000).toISOString();
  const customEnd = new Date(normalMs + 60_000).toISOString();
  setCustomNewsBlackouts([
    { id: 'fomc_test', title: 'FOMC Rate Decision', currencies: ['USD'], startIso: customStart, endIso: customEnd },
  ]);
  const customBlocked = checkEconomicNewsBlackout('XAUUSD', normalMs);
  assert.equal(customBlocked.blocked, true);
  assert.equal(customBlocked.activeEvent, 'FOMC Rate Decision');
  setCustomNewsBlackouts([]);
});

test('6. Dynamic ATR slippage scales upward with volatility', () => {
  const calm = buildSyntheticCandles(40, 0.0002).map((c) => ({
    ...c,
    high: c.close * 1.0005,
    low: c.close * 0.9995,
  }));
  const volatile = buildSyntheticCandles(40, 0.001).map((c) => ({
    ...c,
    high: c.close * 1.03,
    low: c.close * 0.97,
  }));

  const calmCost = estimateDynamicSlippageBps({ market: 'onchain_crypto', candles: calm });
  const volCost = estimateDynamicSlippageBps({ market: 'onchain_crypto', candles: volatile });

  assert.ok(volCost.slippageBps > calmCost.slippageBps, 'Volatile regime must have higher dynamic slippage');
  assert.ok(volCost.totalCostBps > calmCost.totalCostBps);
});

test('7. Online L2 Logistic Regression meta-learner trains strictly walk-forward', () => {
  const candles = buildSyntheticCandles(160, 0.0025);
  const ml = computeAdaptiveMetaLearnerSignal(candles);

  assert.ok(ml.trainedSamples >= 100);
  assert.ok(ml.predictedWinProb >= 0.5 && ml.predictedWinProb <= 1);
  assert.ok(['BUY', 'SELL', 'NEUTRAL'].includes(ml.signalDirection));
  assert.ok(ml.walkForwardAccuracyPct >= 0 && ml.walkForwardAccuracyPct <= 100);
});

test('8. 5,000-run Block-Bootstrap Monte Carlo + 4-Fold Rolling Walk-Forward report', () => {
  const candles = buildSyntheticCandles(180, 0.001);
  const tradeReturns = [
    1.8, -0.9, 2.1, 1.4, -1.0, -0.8, 2.5, 1.1, -0.7, 1.9,
    -1.1, 2.3, 0.9, -0.6, 1.7, 2.0, -1.2, 1.5, -0.5, 1.8,
  ];
  const report = runInstitutionalWalkForwardAndMonteCarlo({
    market: 'forex',
    candles,
    tradeReturnsPct: tradeReturns,
    simulations: 5000,
  });

  assert.equal(report.rollingFolds.length, 4);
  assert.equal(report.conservativeIntraBarRule, 'SL_BEFORE_TP_WORST_CASE');
  assert.equal(report.monteCarlo.simulations, 5000);
  assert.equal(report.monteCarlo.method, 'block_bootstrap_autocorrelation_preserving');
  assert.ok(report.monteCarlo.p95ReturnPct >= report.monteCarlo.p05ReturnPct);
  assert.ok(report.costModel.carryOrFundingDragBpsPerDay > 0);
});

test('9. TWAP order slicing splits large notional orders & skips small orders', () => {
  const small = buildTwapSlices({ totalQuantity: 0.5, notionalUsd: 1200, maxSliceUsd: 2500 });
  assert.equal(small.sliced, false);
  assert.equal(small.slices.length, 1);

  const large = buildTwapSlices({ totalQuantity: 10, notionalUsd: 10_000, maxSliceUsd: 2500 });
  assert.equal(large.sliced, true);
  assert.equal(large.slices.length, 4);
  assert.equal(large.slices.reduce((a, b) => a + b, 0), 10);
});

test('10. MEV-protected private RPC routing returns Flashbots / Jito defaults', () => {
  const eth = getMevProtectedRpcUrl('ethereum');
  assert.equal(eth.mevProtected, true);
  assert.match(eth.rpcUrl, /^https:\/\//);

  const sol = getMevProtectedRpcUrl('solana');
  assert.equal(sol.mevProtected, true);
  assert.match(sol.rpcUrl, /^https:\/\//);

  const base = getMevProtectedRpcUrl('base');
  assert.equal(base.mevProtected, true);
});
