import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Loader2,
  Pause,
  Play,
  Sprout,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { ethers } from 'ethers';
import { useWallet } from '../context/WalletContext';
import { ChainId, TokenAsset } from '../types/wallet';
import {
  FIAT_META,
  formatFiat,
  formatTokenAmount,
  formatTokenPrice,
} from '../utils/cryptoEngine';
import {
  DCA_UPDATED_EVENT,
  DcaCadence,
  DcaFundingRail,
  DcaSchedule,
  InvestPosition,
  executeDcaScheduleHeadless,
  getCadenceMs,
  readDcaSchedules,
  readInvestPositions,
  writeDcaSchedules,
  writeInvestPositions,
} from '../utils/autoSwapRunner';
import { BROKER_BUYABLE_COINS } from '../catalog/virtualCards';
import { TokenLogo } from './TokenLogo';

const NATIVE_SENTINEL = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const EVM_CHAINS: ChainId[] = ['ethereum', 'bsc', 'polygon', 'arbitrum', 'avalanche'];

interface InvestDeskPanelProps {
  baseToken: TokenAsset;
  quoteToken: TokenAsset;
  spotPriceUsd: number;
  onSelectPair?: (baseId: string, quoteId: string) => void;
}

export function InvestDeskPanel({
  baseToken,
  quoteToken,
  spotPriceUsd,
  onSelectPair,
}: InvestDeskPanelProps) {
  const {
    activeWallet,
    walletTokens,
    currency,
    fxRates,
    hideBalance,
    zeroXConfigured,
    language,
    executeEvmDexTx,
    recordBrokerCoinTrade,
    openReceiveModal,
    openBuyModal,
    refreshLive,
    pushToast,
  } = useWallet();
  const isSw = language === 'sw';

  const activeCurrencyMeta = FIAT_META[currency] || FIAT_META.USD;
  const activeFxRate = fxRates[currency] ?? activeCurrencyMeta.defaultRate;

  const [positions, setPositions] = useState<InvestPosition[]>(() =>
    readInvestPositions(activeWallet.id)
  );
  const [schedules, setSchedules] = useState<DcaSchedule[]>(() =>
    readDcaSchedules(activeWallet.id)
  );

  // Keep UI synchronized with background Auto-Swap execution in WalletContext
  useEffect(() => {
    const syncFromStorage = () => {
      setPositions(readInvestPositions(activeWallet.id));
      setSchedules(readDcaSchedules(activeWallet.id));
    };
    syncFromStorage();
    window.addEventListener(DCA_UPDATED_EVENT, syncFromStorage);
    return () => window.removeEventListener(DCA_UPDATED_EVENT, syncFromStorage);
  }, [activeWallet.id]);

  const persistPositions = (next: InvestPosition[]) => {
    setPositions(next);
    writeInvestPositions(activeWallet.id, next);
  };

  const persistSchedules = (next: DcaSchedule[]) => {
    setSchedules(next);
    writeDcaSchedules(activeWallet.id, next);
  };

  const [investMode, setInvestMode] = useState<'lumpsum' | 'dca'>('dca');
  const [amountCurrencyStr, setAmountCurrencyStr] = useState('');
  const [dcaCadence, setDcaCadence] = useState<DcaCadence>('hourly');
  const [dcaRail, setDcaRail] = useState<DcaFundingRail>('onchain');
  const [runFirstImmediately, setRunFirstImmediately] = useState(true);
  const [investing, setInvesting] = useState(false);
  const [runningScheduleId, setRunningScheduleId] = useState<string | null>(null);
  const [liquidatingId, setLiquidatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const amountFiat = parseFloat(amountCurrencyStr) || 0;
  const amountUsd = activeFxRate > 0 ? amountFiat / activeFxRate : 0;
  const quoteTokensNeeded = quoteToken.priceUsd > 0 ? amountUsd / quoteToken.priceUsd : 0;
  const estBaseReceive =
    (spotPriceUsd || baseToken.priceUsd) > 0 ? amountUsd / (spotPriceUsd || baseToken.priceUsd) : 0;
  const quoteBalanceFiat = quoteToken.balance * quoteToken.priceUsd * activeFxRate;
  const insufficient = quoteTokensNeeded > 0 && quoteTokensNeeded > quoteToken.balance * 1.00001;

  const isCardRailSupported = useMemo(
    () =>
      BROKER_BUYABLE_COINS.some(
        (c) => c.tokenId === baseToken.id || c.symbol.toUpperCase() === baseToken.symbol.toUpperCase()
      ),
    [baseToken.id, baseToken.symbol]
  );

  const curatedInvestAssets = useMemo(
    () =>
      [
        { label: 'BNB', baseId: 'bnb-bsc', quoteId: 'usdt-bep20' },
        { label: 'ETH', baseId: 'eth-ethereum', quoteId: 'usdt-erc20' },
        { label: 'BTC', baseId: 'btc-bitcoin', quoteId: 'usdt-bep20' },
        { label: 'SOL', baseId: 'sol-solana', quoteId: 'usdt-bep20' },
        { label: 'CAKE', baseId: 'cake-bsc', quoteId: 'usdt-bep20' },
        { label: 'ARB', baseId: 'arb-arbitrum', quoteId: 'usdc-arbitrum' },
      ].filter((a) => walletTokens.some((t) => t.id === a.baseId)),
    [walletTokens]
  );

  const handleRunScheduleNow = useCallback(
    async (sc: DcaSchedule) => {
      setRunningScheduleId(sc.id);
      setErrorMsg(null);
      try {
        const res = await executeDcaScheduleHeadless(sc, {
          activeWallet,
          walletTokens,
          fxRates,
          zeroXConfigured,
          executeEvmDexTx,
          recordBrokerCoinTrade,
          pushToast,
          refreshLive,
        });
        if (!res.ok && res.error) {
          pushToast(res.error, 'error');
        }
      } finally {
        setRunningScheduleId(null);
      }
    },
    [
      activeWallet,
      walletTokens,
      fxRates,
      zeroXConfigured,
      executeEvmDexTx,
      recordBrokerCoinTrade,
      pushToast,
      refreshLive,
    ]
  );

  const handleInvestNow = async () => {
    setErrorMsg(null);
    if (activeWallet.type === 'watchOnly') {
      setErrorMsg('Switch to an active Mnemonic or Private-Key wallet to invest on-chain.');
      return;
    }
    if (quoteToken.chainId !== baseToken.chainId || !EVM_CHAINS.includes(quoteToken.chainId) || !zeroXConfigured) {
      setErrorMsg('Select a same-chain EVM investment pair (e.g. BNB/USDT, ETH/USDT, CAKE/USDT).');
      return;
    }
    if (quoteTokensNeeded <= 0 || insufficient) {
      setErrorMsg(`Insufficient ${quoteToken.symbol} balance for this investment amount.`);
      return;
    }

    setInvesting(true);
    try {
      const clampedIn = Math.min(quoteTokensNeeded, quoteToken.balance);
      const amountBase = ethers
        .parseUnits(clampedIn.toFixed(Math.min(quoteToken.decimals, 8)), quoteToken.decimals)
        .toString();
      const qs = new URLSearchParams({
        chainId: quoteToken.chainId,
        tokenIn: quoteToken.contractAddress || NATIVE_SENTINEL,
        tokenOut: baseToken.contractAddress || NATIVE_SENTINEL,
        amountIn: amountBase,
        slippage: '0.5',
        taker: activeWallet.addresses[quoteToken.chainId],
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
        throw new Error(data.error || '0x liquidity route unavailable');
      }
      const outNum = data.amountOut
        ? Number(ethers.formatUnits(data.amountOut, baseToken.decimals))
        : estBaseReceive;
      const execRes = await executeEvmDexTx({
        chainId: quoteToken.chainId,
        fromToken: quoteToken,
        toToken: baseToken,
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
        providerLabel: 'Smart Invest Allocation',
        isBridge: false,
      });
      if (!execRes.ok) throw new Error(execRes.error || 'Investment transaction failed');

      const entry = spotPriceUsd || baseToken.priceUsd;
      const newPos: InvestPosition = {
        id: `inv-${Date.now()}`,
        baseTokenId: baseToken.id,
        quoteTokenId: quoteToken.id,
        baseSymbol: baseToken.symbol,
        quoteSymbol: quoteToken.symbol,
        chainId: baseToken.chainId,
        investedUsd: amountUsd,
        amountBase: outNum,
        entryPriceUsd: entry,
        txHash: execRes.txHash,
        fundingRail: 'onchain',
        createdAt: Date.now(),
      };
      persistPositions([newPos, ...positions]);
      setAmountCurrencyStr('');
      pushToast(`Invested ${formatFiat(amountUsd, currency, false, fxRates)} into ${baseToken.symbol}`, 'success');
      void refreshLive();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to execute live investment');
    } finally {
      setInvesting(false);
    }
  };

  const handleLiquidatePosition = async (pos: InvestPosition) => {
    const bTok = walletTokens.find((t) => t.id === pos.baseTokenId);
    const qTok = walletTokens.find((t) => t.id === pos.quoteTokenId);
    if (!bTok || !qTok || bTok.balance <= 0) {
      pushToast(`No ${pos.baseSymbol} balance available to liquidate`, 'error');
      return;
    }
    setLiquidatingId(pos.id);
    try {
      const sellQty = Math.min(pos.amountBase, bTok.balance);
      const amountBase = ethers
        .parseUnits(sellQty.toFixed(Math.min(bTok.decimals, 8)), bTok.decimals)
        .toString();
      const qs = new URLSearchParams({
        chainId: bTok.chainId,
        tokenIn: bTok.contractAddress || NATIVE_SENTINEL,
        tokenOut: qTok.contractAddress || NATIVE_SENTINEL,
        amountIn: amountBase,
        slippage: '0.8',
        taker: activeWallet.addresses[bTok.chainId],
        mode: 'tx',
      });
      const res = await fetch(`/api/swap/quote?${qs.toString()}`);
      const data = (await res.json()) as {
        amountOut?: string;
        allowanceTarget?: string | null;
        transaction?: { to?: string; data?: string; value?: string; gas?: string; gasPrice?: string };
        error?: string;
      };
      if (!res.ok || !data.transaction?.to || !data.transaction?.data) {
        throw new Error(data.error || 'Unable to fetch exit route');
      }
      const outNum = data.amountOut ? Number(ethers.formatUnits(data.amountOut, qTok.decimals)) : 0;
      const execRes = await executeEvmDexTx({
        chainId: bTok.chainId,
        fromToken: bTok,
        toToken: qTok,
        amountIn: sellQty,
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
        providerLabel: 'Invest Take-Profit Exit',
        isBridge: false,
      });
      if (!execRes.ok) throw new Error(execRes.error || 'Exit transaction failed');
      persistPositions(positions.filter((p) => p.id !== pos.id));
      pushToast(`Liquidated ${pos.baseSymbol} back to ${pos.quoteSymbol}`, 'success');
      void refreshLive();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to liquidate position', 'error');
    } finally {
      setLiquidatingId(null);
    }
  };

  const handleCreateDcaPlan = async () => {
    setErrorMsg(null);
    if (amountFiat <= 0 || amountUsd < 1) {
      setErrorMsg(
        isSw
          ? `Weka kiasi cha chini cha thamani ya $1.00 USD (${currency}).`
          : `Enter a recurring auto-swap amount of at least $1.00 USD in ${currency}.`
      );
      return;
    }
    if (dcaRail === 'safewallet_card' && !isCardRailSupported) {
      setErrorMsg(`${baseToken.symbol} is not available on SafeWallet Card rail. Switch to On-Chain DEX.`);
      return;
    }
    if (dcaRail === 'onchain' && activeWallet.type === 'watchOnly') {
      setErrorMsg('Watch-only wallet cannot auto-sign on-chain swaps.');
      return;
    }

    const intervalMs = getCadenceMs(dcaCadence);
    const plan: DcaSchedule = {
      id: `dca-${Date.now()}`,
      baseTokenId: baseToken.id,
      quoteTokenId: quoteToken.id,
      baseSymbol: baseToken.symbol,
      quoteSymbol: dcaRail === 'safewallet_card' ? 'USD Card' : quoteToken.symbol,
      amountFiat,
      currency,
      cadence: dcaCadence,
      fundingRail: dcaRail,
      active: true,
      nextRunAt: runFirstImmediately ? Date.now() : Date.now() + intervalMs,
      runCount: 0,
    };
    persistSchedules([plan, ...schedules]);
    setAmountCurrencyStr('');
    pushToast(
      isSw
        ? `Auto-Swap imewashwa kwa ${baseToken.symbol} (${dcaCadence}) — inaswap automatic bila kusaini!`
        : `Hands-free Auto-Swap active for ${baseToken.symbol} (${dcaCadence}) — zero manual signing!`,
      'success'
    );

    if (runFirstImmediately) {
      await handleRunScheduleNow(plan);
    }
  };

  const formatCountdown = (nextRunAt: number) => {
    const diffSec = Math.max(0, Math.round((nextRunAt - Date.now()) / 1000));
    if (diffSec < 60) return isSw ? `Inaswap baada ya ${diffSec}s` : `Next in ${diffSec}s`;
    const mins = Math.round(diffSec / 60);
    if (mins < 60) return isSw ? `Baada ya dak ${mins}` : `Next in ${mins}m`;
    const hrs = Math.round(mins / 60);
    return isSw ? `Baada ya saa ${hrs}` : `Next in ${hrs}h`;
  };

  return (
    <div className="space-y-3.5">
      {/* INVEST MODE HEADER */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
        <button
          type="button"
          onClick={() => setInvestMode('dca')}
          className={`py-2 rounded-lg text-xs font-bold transition-colors ${
            investMode === 'dca'
              ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
              : 'text-slate-500'
          }`}
        >
          {isSw ? 'Auto-Swap (Automatic)' : 'Auto-Swap (Hands-Free)'}
        </button>
        <button
          type="button"
          onClick={() => setInvestMode('lumpsum')}
          className={`py-2 rounded-lg text-xs font-bold transition-colors ${
            investMode === 'lumpsum'
              ? 'bg-white dark:bg-[#231D38] text-[#18122B] dark:text-amber-200 shadow-sm'
              : 'text-slate-500'
          }`}
        >
          {isSw ? 'Wekeza Sasa (Spot)' : 'Invest Now (Spot)'}
        </button>
      </div>

      {/* BLUE-CHIP QUICK TARGETS */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {curatedInvestAssets.map((a) => (
          <button
            key={a.baseId}
            type="button"
            onClick={() => onSelectPair?.(a.baseId, a.quoteId)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border whitespace-nowrap transition-colors ${
              baseToken.id === a.baseId
                ? 'border-amber-500 bg-amber-500/15 text-[#18122B] dark:text-amber-200'
                : 'border-amber-900/12 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#141122] text-slate-600 dark:text-slate-300'
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>

      {/* AUTO-SWAP FUNDING RAIL SELECTOR */}
      {investMode === 'dca' && (
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setDcaRail('onchain')}
            className={`px-2.5 py-2 rounded-xl border text-left transition-colors ${
              dcaRail === 'onchain'
                ? 'border-amber-500 bg-amber-500/12 text-[#18122B] dark:text-amber-100'
                : 'border-amber-900/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#141122] text-slate-500'
            }`}
          >
            <div className="text-[11px] font-bold inline-flex items-center gap-1">
              <Zap className="w-3 h-3 text-amber-500" />
              <span>On-Chain Auto-Sign</span>
            </div>
            <div className="text-[10px] opacity-75">
              {quoteToken.symbol} → {baseToken.symbol} (0x DEX)
            </div>
          </button>
          <button
            type="button"
            disabled={!isCardRailSupported}
            onClick={() => setDcaRail('safewallet_card')}
            className={`px-2.5 py-2 rounded-xl border text-left transition-colors disabled:opacity-40 ${
              dcaRail === 'safewallet_card'
                ? 'border-amber-500 bg-amber-500/12 text-[#18122B] dark:text-amber-100'
                : 'border-amber-900/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#141122] text-slate-500'
            }`}
          >
            <div className="text-[11px] font-bold inline-flex items-center gap-1">
              <CreditCard className="w-3 h-3 text-emerald-500" />
              <span>SafeWallet Card</span>
            </div>
            <div className="text-[10px] opacity-75">
              USD Card → {baseToken.symbol} (0ms)
            </div>
          </button>
        </div>
      )}

      {/* INVESTMENT AMOUNT BOX (ZERO DEMO AMOUNT) */}
      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-500 dark:text-amber-100/65">
            {investMode === 'lumpsum'
              ? `Invest Amount (${currency})`
              : isSw
              ? `Kiasi cha Auto-Swap (${currency})`
              : `Auto-Swap Amount (${currency})`}
          </span>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {investMode === 'dca' && dcaRail === 'safewallet_card'
              ? 'SafeWallet USD Card'
              : `Bal: ${formatFiat(quoteToken.balance * quoteToken.priceUsd, currency, hideBalance, fxRates)}`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 shrink-0">
            <TokenLogo
              symbol={baseToken.symbol}
              chainId={baseToken.chainId}
              imageUrl={baseToken.imageUrl}
              size={28}
              showChainBadge
            />
            <div>
              <div className="text-sm font-bold text-[#18122B] dark:text-white leading-tight">
                {baseToken.symbol}
              </div>
              <div className="text-[10px] text-slate-500 leading-tight">
                Via {investMode === 'dca' && dcaRail === 'safewallet_card' ? 'SW88 Card' : quoteToken.symbol}
              </div>
            </div>
          </div>
          <input
            type="number"
            step="any"
            min="0"
            value={amountCurrencyStr}
            onChange={(e) => setAmountCurrencyStr(e.target.value)}
            placeholder={`0.00 ${currency}`}
            className="flex-1 min-w-0 bg-transparent text-right text-xl font-bold font-mono tabular-nums text-[#18122B] dark:text-amber-100 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {[0.25, 0.5, 1].map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={quoteBalanceFiat <= 0}
                onClick={() => {
                  const dec = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
                  const val = Math.floor(quoteBalanceFiat * pct * 10 ** dec) / 10 ** dec;
                  setAmountCurrencyStr(val > 0 ? val.toFixed(dec) : '');
                }}
                className="px-2 py-1 rounded-lg bg-white dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/15 text-[11px] font-mono font-semibold text-slate-600 dark:text-amber-200 disabled:opacity-40"
              >
                {pct === 1 ? 'MAX' : `${pct * 100}%`}
              </button>
            ))}
          </div>
          <span className="text-[11px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            ≈ {formatTokenAmount(estBaseReceive, false, 6)} {baseToken.symbol}
          </span>
        </div>

        {investMode === 'dca' && (
          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: '10m', label: '10 Min' },
                  { id: 'hourly', label: 'Hourly' },
                  { id: 'daily', label: 'Daily' },
                  { id: 'weekly', label: 'Weekly' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setDcaCadence(c.id)}
                  className={`py-1.5 rounded-lg text-[11px] font-semibold border ${
                    dcaCadence === c.id
                      ? 'border-amber-500 bg-amber-500/15 text-[#18122B] dark:text-amber-200'
                      : 'border-amber-900/10 dark:border-white/10 text-slate-500'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <label className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-amber-100/75 cursor-pointer pt-0.5">
              <span>
                {isSw
                  ? 'Fanya swap ya kwanza papo hapo (bila kusaini)'
                  : 'Run first auto-swap immediately (no manual signing)'}
              </span>
              <input
                type="checkbox"
                checked={runFirstImmediately}
                onChange={(e) => setRunFirstImmediately(e.target.checked)}
                className="accent-amber-500 w-3.5 h-3.5"
              />
            </label>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3 py-2 text-xs text-rose-500">
          {errorMsg}
        </div>
      )}

      {insufficient && (investMode === 'lumpsum' || dcaRail === 'onchain') && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
          <span>Fund {quoteToken.symbol} to execute this live swap.</span>
          <div className="flex items-center gap-2 shrink-0 font-bold underline">
            <button type="button" onClick={() => openReceiveModal(quoteToken.id)}>
              Deposit
            </button>
            <button type="button" onClick={() => openBuyModal(quoteToken.id)}>
              Buy {currency}
            </button>
          </div>
        </div>
      )}

      {investMode === 'lumpsum' ? (
        <button
          type="button"
          disabled={investing || amountFiat <= 0 || insufficient}
          onClick={handleInvestNow}
          className="w-full h-11 rounded-xl royal-gold-cta font-bold text-xs inline-flex items-center justify-center gap-2 disabled:opacity-45"
        >
          {investing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sprout className="w-4 h-4" />}
          <span>
            {investing
              ? 'Allocating On-Chain...'
              : amountFiat > 0
              ? `Invest ${formatFiat(amountUsd, currency, false, fxRates)} in ${baseToken.symbol}`
              : `Enter ${currency} Investment Amount`}
          </span>
        </button>
      ) : (
        <button
          type="button"
          disabled={amountFiat <= 0}
          onClick={() => void handleCreateDcaPlan()}
          className="w-full h-11 rounded-xl royal-gold-cta font-bold text-xs inline-flex items-center justify-center gap-2 disabled:opacity-45"
        >
          <CalendarClock className="w-4 h-4" />
          <span>
            {isSw
              ? `Washa Auto-Swap (${dcaCadence.toUpperCase()}) · Automatic`
              : `Start ${dcaCadence.toUpperCase()} Hands-Free Auto-Swap`}
          </span>
        </button>
      )}

      {/* ACTIVE ON-CHAIN INVESTMENT POSITIONS WITH LIVE PnL */}
      {positions.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-amber-900/10 dark:border-white/10">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#18122B] dark:text-amber-200">
            <span className="inline-flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
              <span>Active Investments ({positions.length})</span>
            </span>
          </div>
          <div className="space-y-2 max-h-44 overflow-y-auto">
            {positions.map((pos) => {
              const liveTok = walletTokens.find((t) => t.id === pos.baseTokenId);
              const curPrice =
                pos.baseTokenId === baseToken.id && spotPriceUsd > 0
                  ? spotPriceUsd
                  : liveTok?.priceUsd || pos.entryPriceUsd;
              const curValUsd = pos.amountBase * curPrice;
              const pnlUsd = curValUsd - pos.investedUsd;
              const pnlPct = pos.investedUsd > 0 ? (pnlUsd / pos.investedUsd) * 100 : 0;
              const up = pnlUsd >= 0;
              return (
                <div
                  key={pos.id}
                  className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 p-2.5 text-xs space-y-1.5 tabular-nums"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#18122B] dark:text-white">
                      {formatTokenAmount(pos.amountBase, false, 5)} {pos.baseSymbol}
                    </span>
                    <span className={`font-mono font-bold ${up ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {up ? '+' : ''}
                      {pnlPct.toFixed(2)}% ({up ? '+' : ''}
                      {formatFiat(pnlUsd, currency, false, fxRates)})
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono">
                    <span>Entry {formatTokenPrice(pos.entryPriceUsd, currency, fxRates)}</span>
                    {pos.fundingRail !== 'safewallet_card' && (
                      <button
                        type="button"
                        disabled={liquidatingId === pos.id}
                        onClick={() => void handleLiquidatePosition(pos)}
                        className="text-amber-700 dark:text-amber-300 font-sans font-bold hover:underline inline-flex items-center gap-0.5"
                      >
                        {liquidatingId === pos.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <ArrowUpRight className="w-3 h-3" />
                        )}
                        <span>Take Profit / Exit</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ACTIVE AUTO-SWAP SCHEDULES */}
      {schedules.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-amber-900/10 dark:border-white/10">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>{isSw ? 'Ratiba za Auto-Swap (Bila Kusaini)' : 'Hands-Free Auto-Swap Schedules'}</span>
            <span className="text-[10px] text-emerald-500 font-mono">Auto-Sign ON</span>
          </div>
          {schedules.map((sc) => {
            const isRunning = runningScheduleId === sc.id;
            return (
              <div
                key={sc.id}
                className="rounded-lg bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/10 dark:border-white/10 px-2.5 py-2 space-y-1 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[#18122B] dark:text-white truncate">
                      {sc.baseSymbol} · {sc.amountFiat} {sc.currency} ({sc.cadence})
                    </div>
                    <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2
                          className={`w-3 h-3 ${sc.active ? 'text-emerald-500' : 'text-slate-400'}`}
                        />
                        <span>
                          {sc.active
                            ? formatCountdown(sc.nextRunAt)
                            : isSw
                            ? 'Imesimamishwa'
                            : 'Paused'}
                        </span>
                      </span>
                      <span>·</span>
                      <span className="font-mono">
                        {sc.fundingRail === 'safewallet_card' ? 'SW88 Card' : '0x Auto-Sign'}
                      </span>
                      {(sc.runCount || 0) > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                            {sc.runCount}x done
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => void handleRunScheduleNow(sc)}
                      title={isSw ? 'Fanya Swap Sasa' : 'Run Auto-Swap Now'}
                      className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {isRunning ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Zap className="w-3 h-3" />
                      )}
                      <span>{isSw ? 'Swap' : 'Run'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        persistSchedules(
                          schedules.map((x) =>
                            x.id === sc.id
                              ? {
                                  ...x,
                                  active: !x.active,
                                  lastError: undefined,
                                  nextRunAt: !x.active ? Date.now() + 5000 : x.nextRunAt,
                                }
                              : x
                          )
                        )
                      }
                      aria-label="Toggle Auto-Swap"
                      className="p-1.5 rounded-lg bg-white dark:bg-[#0B0915] text-amber-600 dark:text-amber-300"
                    >
                      {sc.active ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => persistSchedules(schedules.filter((x) => x.id !== sc.id))}
                      aria-label="Remove Auto-Swap"
                      className="p-1.5 rounded-lg bg-white dark:bg-[#0B0915] text-rose-500"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {sc.lastError && (
                  <div className="text-[10px] text-rose-500 flex items-start gap-1 pt-0.5">
                    <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
                    <span className="leading-snug">{sc.lastError}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
