import { ethers } from 'ethers';
import type { ChainId, TokenAsset, WalletAccount, WalletTransaction } from '../types/wallet';
import { FIAT_META } from './cryptoEngine';
import {
  BROKER_BUYABLE_COINS,
  BrokerCoinHolding,
  BrokerCoinTradeRecord,
  VirtualCardRecord,
} from '../catalog/virtualCards';
import { getFirebaseAuthHeaders } from '../lib/firebase';

const NATIVE_SENTINEL = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const EVM_CHAINS: ChainId[] = ['ethereum', 'bsc', 'polygon', 'arbitrum', 'avalanche'];

export const DCA_UPDATED_EVENT = 'aurelia_dca_schedules_updated';

export type DcaCadence = '10m' | 'hourly' | 'daily' | 'weekly';
export type DcaFundingRail = 'onchain' | 'safewallet_card';

export interface InvestPosition {
  id: string;
  baseTokenId: string;
  quoteTokenId: string;
  baseSymbol: string;
  quoteSymbol: string;
  chainId: ChainId;
  investedUsd: number;
  amountBase: number;
  entryPriceUsd: number;
  txHash?: string;
  fundingRail?: DcaFundingRail;
  createdAt: number;
}

export interface DcaSchedule {
  id: string;
  baseTokenId: string;
  quoteTokenId: string;
  baseSymbol: string;
  quoteSymbol: string;
  amountFiat: number;
  currency: string;
  cadence: DcaCadence;
  fundingRail?: DcaFundingRail;
  active: boolean;
  nextRunAt: number;
  lastRunAt?: number;
  runCount?: number;
  lastTxHash?: string;
  lastError?: string;
}

export function getCadenceMs(cadence: DcaCadence): number {
  switch (cadence) {
    case '10m':
      return 10 * 60_000;
    case 'hourly':
      return 3600_000;
    case 'weekly':
      return 7 * 86400_000;
    case 'daily':
    default:
      return 86400_000;
  }
}

export function getPosStorageKey(walletId: string): string {
  return `aurelia_invest_pos_${walletId}`;
}

export function getDcaStorageKey(walletId: string): string {
  return `aurelia_invest_dca_${walletId}`;
}

export function readDcaSchedules(walletId: string): DcaSchedule[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(getDcaStorageKey(walletId)) || '[]');
    return Array.isArray(parsed) ? (parsed as DcaSchedule[]) : [];
  } catch {
    return [];
  }
}

export function writeDcaSchedules(walletId: string, schedules: DcaSchedule[]): void {
  try {
    localStorage.setItem(getDcaStorageKey(walletId), JSON.stringify(schedules));
    window.dispatchEvent(new CustomEvent(DCA_UPDATED_EVENT, { detail: { walletId } }));
  } catch {
    // ignore storage quota errors
  }
}

export function readInvestPositions(walletId: string): InvestPosition[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(getPosStorageKey(walletId)) || '[]');
    return Array.isArray(parsed) ? (parsed as InvestPosition[]) : [];
  } catch {
    return [];
  }
}

export function writeInvestPositions(walletId: string, positions: InvestPosition[]): void {
  try {
    localStorage.setItem(getPosStorageKey(walletId), JSON.stringify(positions));
    window.dispatchEvent(new CustomEvent(DCA_UPDATED_EVENT, { detail: { walletId } }));
  } catch {
    // ignore storage quota errors
  }
}

// Module-level mutex preventing duplicate concurrent auto-swaps across tabs/timers
const inFlightSchedules = new Set<string>();

export function isScheduleInFlight(scheduleId: string): boolean {
  return inFlightSchedules.has(scheduleId);
}

export interface AutoSwapRunnerDeps {
  activeWallet: WalletAccount;
  walletTokens: TokenAsset[];
  fxRates: Record<string, number>;
  zeroXConfigured: boolean;
  executeEvmDexTx: (params: {
    chainId: ChainId;
    fromToken: TokenAsset;
    toToken: TokenAsset;
    amountIn: number;
    amountInWei: string;
    expectedOut: number;
    allowanceTarget?: string | null;
    txData: {
      to: string;
      data: string;
      value?: string;
      gas?: string;
      gasPrice?: string;
    };
    providerLabel: string;
    isBridge?: boolean;
  }) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
  recordBrokerCoinTrade: (params: {
    side: 'buy' | 'sell';
    tokenId: string;
    tokenSymbol: string;
    chainId: ChainId;
    coinAmount: number;
    grossUsd: number;
    brokerFeeUsd: number;
    brokerFeePct: number;
    cardLast4: string;
    destinationAddress: string;
    receiptRef: string;
    timestamp?: number;
    updatedHoldings?: BrokerCoinHolding[];
  }) => WalletTransaction;
  pushToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
  refreshLive: () => Promise<void> | void;
}

export async function executeDcaScheduleHeadless(
  schedule: DcaSchedule,
  deps: AutoSwapRunnerDeps
): Promise<{ ok: boolean; txHash?: string; error?: string }> {
  const { activeWallet, walletTokens, fxRates, zeroXConfigured, executeEvmDexTx, recordBrokerCoinTrade, pushToast, refreshLive } =
    deps;

  if (inFlightSchedules.has(schedule.id)) {
    return { ok: false, error: 'Auto-swap already in progress' };
  }
  inFlightSchedules.add(schedule.id);

  const nowTs = Date.now();
  const intervalMs = getCadenceMs(schedule.cadence);
  const fxRate =
    fxRates[schedule.currency] ??
    FIAT_META[schedule.currency as keyof typeof FIAT_META]?.defaultRate ??
    1;
  const amountUsd = fxRate > 0 ? schedule.amountFiat / fxRate : schedule.amountFiat;
  const rail: DcaFundingRail = schedule.fundingRail || 'onchain';

  const patchSchedule = (patch: Partial<DcaSchedule>) => {
    const current = readDcaSchedules(activeWallet.id);
    const updated = current.map((item) => (item.id === schedule.id ? { ...item, ...patch } : item));
    writeDcaSchedules(activeWallet.id, updated);
  };

  try {
    if (!Number.isFinite(amountUsd) || amountUsd < 1) {
      throw new Error('Auto-swap amount must be at least $1.00 USD');
    }

    const baseTok = walletTokens.find((t) => t.id === schedule.baseTokenId);
    const quoteTok = walletTokens.find((t) => t.id === schedule.quoteTokenId);
    if (!baseTok) {
      throw new Error(`Target token ${schedule.baseSymbol} is not enabled in wallet`);
    }

    // RAIL 1: SafeWallet USD Card Instant Hands-Free Auto-Swap (Zero manual signing required)
    if (rail === 'safewallet_card') {
      const evmAddress = activeWallet.addresses.ethereum || activeWallet.addresses.bsc || '';
      if (!/^0x[a-fA-F0-9]{40}$/.test(evmAddress)) {
        throw new Error('Valid EVM wallet address required for SafeWallet Card auto-swap');
      }
      const brokerCoin =
        BROKER_BUYABLE_COINS.find((c) => c.tokenId === baseTok.id) ||
        BROKER_BUYABLE_COINS.find((c) => c.symbol.toUpperCase() === baseTok.symbol.toUpperCase());
      if (!brokerCoin) {
        throw new Error(`${baseTok.symbol} is not supported on SafeWallet Card instant rail`);
      }

      const listHeaders = await getFirebaseAuthHeaders();
      const wsRes = await fetch(
        `/api/cards/list?walletAddress=${encodeURIComponent(evmAddress)}`,
        { headers: listHeaders }
      );
      const wsJson = (await wsRes.json()) as {
        ok?: boolean;
        cards?: VirtualCardRecord[];
        error?: string;
      };
      const nativeCards = (wsJson.cards || []).filter(
        (c) => c.issuingMode === 'safewallet_native' && !c.frozen
      );
      const bestCard = [...nativeCards].sort((a, b) => (b.balanceUsd || 0) - (a.balanceUsd || 0))[0];
      if (!bestCard) {
        throw new Error('No active unfrozen SafeWallet USD Card found');
      }
      if (bestCard.balanceUsd + 0.0001 < amountUsd) {
        throw new Error(
          `SafeWallet Card balance ($${bestCard.balanceUsd.toFixed(2)}) is below $${amountUsd.toFixed(2)}`
        );
      }

      const destAddress =
        activeWallet.addresses[brokerCoin.chainId] ||
        activeWallet.addresses[baseTok.chainId] ||
        evmAddress;

      const buyHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const buyRes = await fetch('/api/cards/safewallet/buy-coin', {
        method: 'POST',
        headers: buyHeaders,
        body: JSON.stringify({
          walletAddress: evmAddress,
          cardId: bestCard.id,
          tokenId: brokerCoin.tokenId,
          spendUsd: Number(amountUsd.toFixed(2)),
          destinationAddress: destAddress,
        }),
      });
      const buyJson = (await buyRes.json()) as {
        ok?: boolean;
        trade?: BrokerCoinTradeRecord;
        brokerHoldings?: BrokerCoinHolding[];
        error?: string;
      };
      if (!buyRes.ok || !buyJson.ok || !buyJson.trade) {
        throw new Error(buyJson.error || 'SafeWallet Card auto-swap failed');
      }

      recordBrokerCoinTrade({
        side: 'buy',
        tokenId: buyJson.trade.tokenId,
        tokenSymbol: buyJson.trade.tokenSymbol,
        chainId: buyJson.trade.chainId || brokerCoin.chainId,
        coinAmount: buyJson.trade.coinAmount,
        grossUsd: buyJson.trade.grossUsd,
        brokerFeeUsd: buyJson.trade.brokerFeeUsd,
        brokerFeePct: buyJson.trade.brokerFeePct,
        cardLast4: buyJson.trade.cardLast4,
        destinationAddress: buyJson.trade.destinationAddress || destAddress,
        receiptRef: buyJson.trade.receiptRef || buyJson.trade.id,
        timestamp: buyJson.trade.createdAt,
        updatedHoldings: buyJson.brokerHoldings,
      });

      const newPos: InvestPosition = {
        id: `inv-auto-${Date.now()}`,
        baseTokenId: brokerCoin.tokenId,
        quoteTokenId: schedule.quoteTokenId,
        baseSymbol: brokerCoin.symbol,
        quoteSymbol: 'USD Card',
        chainId: brokerCoin.chainId,
        investedUsd: Number(amountUsd.toFixed(2)),
        amountBase: buyJson.trade.coinAmount,
        entryPriceUsd: buyJson.trade.spotPriceUsd || baseTok.priceUsd,
        txHash: buyJson.trade.receiptRef || buyJson.trade.id,
        fundingRail: 'safewallet_card',
        createdAt: nowTs,
      };
      const existingPos = readInvestPositions(activeWallet.id);
      writeInvestPositions(activeWallet.id, [newPos, ...existingPos]);

      patchSchedule({
        lastRunAt: nowTs,
        nextRunAt: nowTs + intervalMs,
        runCount: (schedule.runCount || 0) + 1,
        lastTxHash: buyJson.trade.receiptRef || buyJson.trade.id,
        lastError: undefined,
      });

      pushToast(
        `Auto-Swap executed: +${buyJson.trade.coinAmount.toFixed(6)} ${brokerCoin.symbol} via SafeWallet Card`,
        'success'
      );
      return { ok: true, txHash: buyJson.trade.receiptRef || buyJson.trade.id };
    }

    // RAIL 2: On-Chain 0x DEX Silent Auto-Sign Swap (Signs automatically via unlocked wallet signer)
    if (activeWallet.type === 'watchOnly') {
      throw new Error('Watch-only wallet cannot auto-sign on-chain swaps');
    }
    if (!quoteTok) {
      throw new Error(`Quote token ${schedule.quoteSymbol} not found in wallet`);
    }
    if (
      quoteTok.chainId !== baseTok.chainId ||
      !EVM_CHAINS.includes(quoteTok.chainId) ||
      !zeroXConfigured
    ) {
      throw new Error('On-chain auto-swap requires a same-chain EVM pair (e.g. BNB/USDT, ETH/USDT)');
    }
    const quoteTokensNeeded = quoteTok.priceUsd > 0 ? amountUsd / quoteTok.priceUsd : 0;
    if (quoteTokensNeeded <= 0 || quoteTokensNeeded > quoteTok.balance * 1.00001) {
      throw new Error(
        `Insufficient ${quoteTok.symbol} balance (${quoteTok.balance.toFixed(4)} available)`
      );
    }

    const clampedIn = Math.min(quoteTokensNeeded, quoteTok.balance);
    const amountBase = ethers
      .parseUnits(clampedIn.toFixed(Math.min(quoteTok.decimals, 8)), quoteTok.decimals)
      .toString();

    const qs = new URLSearchParams({
      chainId: quoteTok.chainId,
      tokenIn: quoteTok.contractAddress || NATIVE_SENTINEL,
      tokenOut: baseTok.contractAddress || NATIVE_SENTINEL,
      amountIn: amountBase,
      slippage: '0.8',
      taker: activeWallet.addresses[quoteTok.chainId],
      mode: 'tx',
    });

    const res = await fetch(`/api/swap/quote?${qs.toString()}`);
    const data = (await res.json()) as {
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
      throw new Error(data.error || '0x DEX route unavailable for auto-swap');
    }

    const outNum = data.amountOut
      ? Number(ethers.formatUnits(data.amountOut, baseTok.decimals))
      : baseTok.priceUsd > 0
      ? amountUsd / baseTok.priceUsd
      : 0;

    const execRes = await executeEvmDexTx({
      chainId: quoteTok.chainId,
      fromToken: quoteTok,
      toToken: baseTok,
      amountIn: clampedIn,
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
      providerLabel: 'Auto-Swap DCA (Auto-Sign)',
      isBridge: false,
    });

    if (!execRes.ok) {
      throw new Error(execRes.error || 'Automatic on-chain swap failed');
    }

    const newPos: InvestPosition = {
      id: `inv-auto-${Date.now()}`,
      baseTokenId: baseTok.id,
      quoteTokenId: quoteTok.id,
      baseSymbol: baseTok.symbol,
      quoteSymbol: quoteTok.symbol,
      chainId: baseTok.chainId,
      investedUsd: Number(amountUsd.toFixed(2)),
      amountBase: outNum,
      entryPriceUsd: baseTok.priceUsd,
      txHash: execRes.txHash,
      fundingRail: 'onchain',
      createdAt: nowTs,
    };
    const existingPos = readInvestPositions(activeWallet.id);
    writeInvestPositions(activeWallet.id, [newPos, ...existingPos]);

    patchSchedule({
      lastRunAt: nowTs,
      nextRunAt: nowTs + intervalMs,
      runCount: (schedule.runCount || 0) + 1,
      lastTxHash: execRes.txHash,
      lastError: undefined,
    });

    pushToast(
      `Auto-Swap executed: ${clampedIn.toFixed(4)} ${quoteTok.symbol} → ${outNum.toFixed(5)} ${baseTok.symbol}`,
      'success'
    );
    void refreshLive();
    return { ok: true, txHash: execRes.txHash };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Auto-swap failed';
    // Back off 2 minutes on transient error so we retry cleanly without spamming RPC
    patchSchedule({
      lastError: message,
      nextRunAt: nowTs + Math.min(intervalMs, 120_000),
    });
    return { ok: false, error: message };
  } finally {
    inFlightSchedules.delete(schedule.id);
  }
}
