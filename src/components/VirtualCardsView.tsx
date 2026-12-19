import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  RotateCw,
  ShoppingBag,
  Sliders,
  Snowflake,
  Unlock,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { shortenAddress } from '../utils/cryptoEngine';
import { SafeWalletCard } from './SafeWalletCardSystem';
import { SafeWalletUsdCardPanel } from './SafeWalletUsdCardPanel';
import { SafeWalletPartnerPortal } from './SafeWalletPartnerPortal';
import {
  BrokerCoinHolding,
  BrokerCoinTradeRecord,
  BrokerWithdrawalRecord,
  CARD_DEPOSIT_COINS,
  CARD_FUNDING_STABLECOINS,
  CardFundingSettlement,
  CardIssuerProviderId,
  CardNetwork,
  CardPlanSubscription,
  CardThemeId,
  SafeWalletCardTransferRecord,
  VirtualCardRecord,
  VirtualCardsConfigResponse,
  formatCardNumber,
} from '../catalog/virtualCards';

type CardWorkspaceTab = 'safewallet' | 'partners' | 'reloadable' | 'bridges';

export function VirtualCardsView() {
  const {
    activeWallet,
    tokens,
    sendCrypto,
    pushToast,
    refreshLive,
    language,
    syncBrokerHoldingsToWallet,
    cloudAuthUser,
    cloudVaultReady,
  } = useWallet();
  const isSw = language === 'sw';

  const walletAddress =
    activeWallet.addresses.arbitrum ||
    activeWallet.addresses.ethereum ||
    activeWallet.addresses.polygon ||
    '';

  const [subTab, setSubTab] = useState<CardWorkspaceTab>('safewallet');
  const [config, setConfig] = useState<VirtualCardsConfigResponse | null>(null);
  const [cards, setCards] = useState<VirtualCardRecord[]>([]);
  const [settlements, setSettlements] = useState<CardFundingSettlement[]>([]);
  const [brokerHoldings, setBrokerHoldings] = useState<BrokerCoinHolding[]>([]);
  const [brokerTrades, setBrokerTrades] = useState<BrokerCoinTradeRecord[]>([]);
  const [cardTransfers, setCardTransfers] = useState<SafeWalletCardTransferRecord[]>([]);
  const [subscription, setSubscription] = useState<CardPlanSubscription | null>(null);
  const [withdrawals, setWithdrawals] = useState<BrokerWithdrawalRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Reloadable Live Issuer Card Form (shown ONLY when a real reloadable issuer key is connected)
  const [showReloadableForm, setShowReloadableForm] = useState(false);
  const [genName, setGenName] = useState(activeWallet.name.toUpperCase() || 'SAFEWALLET HOLDER');
  const [genNetwork, setGenNetwork] = useState<CardNetwork>('visa');
  const [genTheme] = useState<CardThemeId>('obsidian_gold');
  const [genProvider, setGenProvider] = useState<CardIssuerProviderId>('bridgecard');
  const [genDailyLimit] = useState('1000');
  const [genMonthlyLimit] = useState('5000');
  const [issuing, setIssuing] = useState(false);

  const [savingControls, setSavingControls] = useState(false);
  const [editDailyLimit, setEditDailyLimit] = useState('');
  const [editMonthlyLimit, setEditMonthlyLimit] = useState('');

  const [fundTokenId, setFundTokenId] = useState<string>('usdc-arbitrum');
  const [fundNetUsd, setFundNetUsd] = useState<string>('50');
  const [fundingBusy, setFundingBusy] = useState(false);
  const [fundingStatusMsg, setFundingStatusMsg] = useState<string | null>(null);

  const loadWorkspace = useCallback(
    async (silent = false) => {
      if (!cloudVaultReady) return;
      if (!silent) setLoading(true);
      try {
        let authHeaders: Record<string, string> | undefined;
        if (cloudAuthUser && cloudAuthUser.emailVerified) {
          try {
            const idToken = await cloudAuthUser.getIdToken();
            authHeaders = { Authorization: `Bearer ${idToken}` };
          } catch {
            // proceed with walletAddress query
          }
        }
        const [cfgRes, listRes] = await Promise.all([
          silent ? Promise.resolve(null) : fetch('/api/cards/config'),
          walletAddress
            ? fetch(`/api/cards/list?walletAddress=${encodeURIComponent(walletAddress)}`, {
                headers: authHeaders,
              })
            : Promise.resolve(null),
        ]);

        if (cfgRes && cfgRes.ok) {
          const cfgJson = (await cfgRes.json()) as VirtualCardsConfigResponse;
          setConfig(cfgJson);
          const firstLiveIssuer = cfgJson.bridges.find(
            (b) => b.category === 'card_issuer' && b.configured
          );
          if (firstLiveIssuer) {
            setGenProvider(firstLiveIssuer.id as CardIssuerProviderId);
          }
        }
        if (listRes && listRes.ok) {
          const listJson = (await listRes.json()) as {
            subscription?: CardPlanSubscription;
            cards?: VirtualCardRecord[];
            settlements?: CardFundingSettlement[];
            brokerHoldings?: BrokerCoinHolding[];
            brokerTrades?: BrokerCoinTradeRecord[];
            cardTransfers?: SafeWalletCardTransferRecord[];
            withdrawals?: BrokerWithdrawalRecord[];
          };
          const nextCards = listJson.cards || [];
          const nextLiveIssuerCards = nextCards.filter((c) => c.issuingMode === 'live_issuer');
          const nextHoldings = listJson.brokerHoldings || [];
          setSubscription(listJson.subscription || null);
          setCards(nextCards);
          setSettlements(listJson.settlements || []);
          setBrokerHoldings((prev) => (nextHoldings.length > 0 ? nextHoldings : prev));
          syncBrokerHoldingsToWallet(nextHoldings);
          setBrokerTrades(listJson.brokerTrades || []);
          setCardTransfers(listJson.cardTransfers || []);
          setWithdrawals(listJson.withdrawals || []);
          setSelectedCardId((prev) =>
            prev && nextLiveIssuerCards.some((c) => c.id === prev)
              ? prev
              : nextLiveIssuerCards[0]?.id || null
          );
        }
      } catch {
        if (!silent) pushToast('Failed to load live card configuration', 'error');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [walletAddress, cloudAuthUser, cloudVaultReady, pushToast, syncBrokerHoldingsToWallet]
  );

  const handleInstantTradeApplied = useCallback(
    (payload: {
      card?: VirtualCardRecord;
      trade?: BrokerCoinTradeRecord;
      brokerHoldings?: BrokerCoinHolding[];
    }) => {
      if (payload.card) {
        setCards((prev) => prev.map((c) => (c.id === payload.card!.id ? payload.card! : c)));
      }
      if (payload.trade) {
        setBrokerTrades((prev) => [payload.trade!, ...prev.filter((t) => t.id !== payload.trade!.id)]);
      }
      if (payload.brokerHoldings) {
        setBrokerHoldings(payload.brokerHoldings);
      }
    },
    []
  );

  useEffect(() => {
    loadWorkspace(false);
  }, [loadWorkspace]);

  // Throttled live sync
  useEffect(() => {
    if (!walletAddress) return;
    let lastSyncAt = Date.now();
    const safeSync = (minGapMs: number) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastSyncAt < minGapMs) return;
      lastSyncAt = now;
      void loadWorkspace(true);
    };
    const intervalId = window.setInterval(() => safeSync(85_000), 90_000);
    const onFocus = () => safeSync(45_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') safeSync(45_000);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [walletAddress, loadWorkspace]);

  const nativeCards = useMemo(
    () => cards.filter((c) => c.issuingMode === 'safewallet_native'),
    [cards]
  );

  const liveIssuerCards = useMemo(
    () => cards.filter((c) => c.issuingMode === 'live_issuer'),
    [cards]
  );

  const totalSafeWalletUsdBalance = useMemo(
    () => nativeCards.reduce((sum, c) => sum + c.balanceUsd, 0),
    [nativeCards]
  );

  const selectedCard = useMemo(
    () => liveIssuerCards.find((c) => c.id === selectedCardId) || liveIssuerCards[0] || null,
    [liveIssuerCards, selectedCardId]
  );

  useEffect(() => {
    if (selectedCard) {
      setEditDailyLimit(String(selectedCard.dailyLimitUsd));
      setEditMonthlyLimit(String(selectedCard.monthlyLimitUsd));
    }
  }, [selectedCard]);

  const stablecoinBalances = useMemo(() => {
    const map: Record<string, number> = {};
    for (const opt of CARD_FUNDING_STABLECOINS) {
      const liveTok = tokens.find((t) => t.id === opt.tokenId);
      map[opt.tokenId] = liveTok?.balance ?? activeWallet.balances[opt.tokenId] ?? 0;
    }
    return map;
  }, [tokens, activeWallet.balances]);

  const selectedStablecoin = useMemo(
    () => CARD_FUNDING_STABLECOINS.find((c) => c.tokenId === fundTokenId) || CARD_FUNDING_STABLECOINS[0],
    [fundTokenId]
  );

  const brokerFeePct = config?.brokerFeePct ?? 2.0;
  const parsedFundNet = Math.max(0, Number(fundNetUsd) || 0);
  const computedBrokerFeeUsd = Number(((parsedFundNet * brokerFeePct) / 100).toFixed(2));
  const computedGrossDebitUsd = Number((parsedFundNet + computedBrokerFeeUsd).toFixed(2));

  const handleCopy = (field: string, value: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(value).then(() => {
      setCopiedField(field);
      pushToast('Copied to clipboard', 'success');
      setTimeout(() => setCopiedField(null), 1600);
    });
  };

  const handleIssueReloadableCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress) return;
    setIssuing(true);
    try {
      const res = await fetch('/api/cards/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress,
          cardholderName: genName.trim(),
          network: genNetwork,
          theme: genTheme,
          provider: genProvider,
          dailyLimitUsd: Number(genDailyLimit) || 1000,
          monthlyLimitUsd: Number(genMonthlyLimit) || 5000,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; card?: VirtualCardRecord; error?: string };
      if (!res.ok || !json.ok || !json.card) {
        pushToast(json.error || 'Live card issuer rejected request', 'error');
        return;
      }
      setCards((prev) => [json.card!, ...prev]);
      setSelectedCardId(json.card.id);
      setShowReloadableForm(false);
      pushToast(`Real ${json.card.network.toUpperCase()} card issued (•••• ${json.card.last4})`, 'success');
      loadWorkspace();
    } catch {
      pushToast('Network error while issuing live card', 'error');
    } finally {
      setIssuing(false);
    }
  };

  const handleUpdateControls = async (patch: {
    frozen?: boolean;
    onlinePaymentsEnabled?: boolean;
    internationalEnabled?: boolean;
    dailyLimitUsd?: number;
    monthlyLimitUsd?: number;
    theme?: CardThemeId;
  }) => {
    if (!selectedCard || !walletAddress) return;
    setSavingControls(true);
    try {
      const res = await fetch(`/api/cards/${encodeURIComponent(selectedCard.id)}/controls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress, ...patch }),
      });
      const json = (await res.json()) as { ok?: boolean; card?: VirtualCardRecord; error?: string };
      if (!res.ok || !json.ok || !json.card) {
        pushToast(json.error || 'Failed to update controls', 'error');
        return;
      }
      setCards((prev) => prev.map((c) => (c.id === json.card!.id ? json.card! : c)));
      pushToast('Live card controls updated', 'success');
    } catch {
      pushToast('Failed to update live card controls', 'error');
    } finally {
      setSavingControls(false);
    }
  };

  const handleFundReloadableCardOnChain = async () => {
    if (!selectedCard || !walletAddress || !config?.adminFeeWallet || !config?.fundingPoolWallet) return;
    if (activeWallet.type === 'watchOnly') {
      pushToast('Watch-only wallets cannot sign on-chain funding transactions', 'error');
      return;
    }
    const avail = stablecoinBalances[selectedStablecoin.tokenId] || 0;
    if (avail < computedGrossDebitUsd) {
      pushToast(`Insufficient ${selectedStablecoin.symbol}. Need ${computedGrossDebitUsd.toFixed(2)}.`, 'error');
      return;
    }

    setFundingBusy(true);
    setFundingStatusMsg('Signing real on-chain stablecoin settlement...');
    try {
      let feeTxHash = '';
      let principalTxHash: string | undefined;

      if (config.splitSettlement) {
        const feeSend = await sendCrypto({
          tokenId: selectedStablecoin.tokenId,
          toAddress: config.adminFeeWallet,
          amount: computedBrokerFeeUsd,
          note: `SafeWallet Card Broker Fee (${brokerFeePct}%) · •••• ${selectedCard.last4}`,
        });
        if (!feeSend.ok || !feeSend.txHash) throw new Error(feeSend.error || 'Admin fee tx failed');
        feeTxHash = feeSend.txHash;

        const princSend = await sendCrypto({
          tokenId: selectedStablecoin.tokenId,
          toAddress: config.fundingPoolWallet,
          amount: parsedFundNet,
          note: `SafeWallet Card Top-Up ($${parsedFundNet.toFixed(2)}) · •••• ${selectedCard.last4}`,
        });
        if (!princSend.ok || !princSend.txHash) throw new Error(princSend.error || 'Principal tx failed');
        principalTxHash = princSend.txHash;
      } else {
        const sendRes = await sendCrypto({
          tokenId: selectedStablecoin.tokenId,
          toAddress: config.adminFeeWallet,
          amount: computedGrossDebitUsd,
          note: `SafeWallet Card Top-Up ($${parsedFundNet.toFixed(2)} + $${computedBrokerFeeUsd.toFixed(2)} Admin Fee)`,
        });
        if (!sendRes.ok || !sendRes.txHash) throw new Error(sendRes.error || 'Transfer rejected');
        feeTxHash = sendRes.txHash;
      }

      setFundingStatusMsg('Verifying confirmed on-chain ERC-20 receipt & crediting card...');
      const verifyRes = await fetch('/api/cards/fund-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress,
          cardId: selectedCard.id,
          tokenId: selectedStablecoin.tokenId,
          netTargetUsd: parsedFundNet,
          txHash: feeTxHash,
          principalTxHash,
        }),
      });
      const verifyJson = (await verifyRes.json()) as {
        ok?: boolean;
        card?: VirtualCardRecord;
        settlement?: CardFundingSettlement;
        error?: string;
      };
      if (!verifyRes.ok || !verifyJson.ok || !verifyJson.card || !verifyJson.settlement) {
        throw new Error(verifyJson.error || 'Settlement verification failed');
      }

      setCards((prev) => prev.map((c) => (c.id === verifyJson.card!.id ? verifyJson.card! : c)));
      setSettlements((prev) => [verifyJson.settlement!, ...prev]);
      pushToast(`Card funded +$${verifyJson.settlement.netCreditedUsd.toFixed(2)} on-chain`, 'success');
      refreshLive();
      loadWorkspace();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Card funding failed', 'error');
    } finally {
      setFundingBusy(false);
      setFundingStatusMsg(null);
    }
  };

  const explorerLink = (chainId: string, hash: string) => {
    const found =
      CARD_DEPOSIT_COINS.find((c) => c.chainId === chainId) ||
      CARD_FUNDING_STABLECOINS.find((c) => c.chainId === chainId);
    return `${found?.explorerTxPrefix || 'https://arbiscan.io/tx/'}${hash}`;
  };

  const liveReloadableIssuers = (config?.bridges || []).filter(
    (b) => b.category === 'card_issuer' && b.configured
  );

  return (
    <div className="space-y-6">
      {/* HEADER + WORKSPACE MODE SWITCHER */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-amber-900/12 dark:border-amber-400/15">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-amber-200/70">
            <span>SafeWallet Card System</span>
            <span aria-hidden="true">·</span>
            <span>Premium Black &amp; Gold Edition</span>
            <span aria-hidden="true">·</span>
            <span>Max Fee Cap 5.0%</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18122B] dark:text-[#FAF5E8]">
            {isSw ? 'SafeWallet Multi-Chain Crypto Cards' : 'SafeWallet Multi-Chain Crypto Cards'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            {isSw
              ? 'Tengeneza SafeWallet USD Card yako ya Black & Gold BURE ($0) — pokea coin yoyote on-chain isome kama Dola ($), nunua/uza coin yoyote kwenye mfumo (makato mwisho 5% max), au unganisha Live Bank Issuers.'
              : 'Generate your personalized SafeWallet Premium Black & Gold Multi-Chain Card free ($0) — receive supported coins on-chain as USD, trade crypto seamlessly (tiered fee capped strictly at 5.0% max), or connect licensed live card issuers.'}
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center p-1 rounded-xl bg-amber-950/[0.05] dark:bg-white/[0.04] border border-amber-900/12 dark:border-amber-400/15 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('safewallet')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              subTab === 'safewallet'
                ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
            }`}
          >
            SafeWallet USD ($0)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('partners')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              subTab === 'partners'
                ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
            }`}
          >
            Partner API (Global)
          </button>
          <button
            type="button"
            onClick={() => setSubTab('reloadable')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              subTab === 'reloadable'
                ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
            }`}
          >
            Issuers
          </button>
          <button
            type="button"
            onClick={() => setSubTab('bridges')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              subTab === 'bridges'
                ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
            }`}
          >
            Admin Ledger
          </button>
        </div>
      </div>

      {/* 4-COLUMN LIVE KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isSw ? 'Salio la SafeWallet Card (USD)' : 'SafeWallet USD Card Balance'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-[#18122B] dark:text-[#FAF5E8]">
            ${totalSafeWalletUsdBalance.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {nativeCards.length} SafeWallet card{nativeCards.length === 1 ? '' : 's'} · $0 issue fee
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isSw ? 'Makato ya Broker (Kikomo)' : 'Tiered Broker Fee Cap'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-amber-300">
            {brokerFeePct.toFixed(1)}% – 5.0% MAX
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
            {config?.adminFeeWallet
              ? `Treasury · ${shortenAddress(config.adminFeeWallet, 6, 4)}`
              : 'Set CARD_ADMIN_FEE_WALLET'}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isSw ? 'Benki za Kadi (Live Issuers)' : 'Licensed Card Issuers'}
          </div>
          <div
            className={`mt-1 text-base font-bold ${
              config?.hasAnyLiveIssuer
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-300'
            }`}
          >
            {config?.hasAnyLiveIssuer
              ? `${liveReloadableIssuers.length} Live Connected`
              : 'SafeWallet Native Active'}
          </div>
          <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Stripe · Maplerad · Bridgecard · Rain
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isSw ? 'Jumla ya Faida ya Admin' : 'Admin Broker Fees Earned'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            ${(config?.platformTotals.totalAdminBrokerFeesUsd ?? 0).toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Deposits · Coin Trades · Card Transfers
          </div>
        </div>
      </div>

      {/* TAB 1 (DEFAULT): ZERO-DEPENDENCY SAFEWALLET NATIVE USD BROKER CARD */}
      {subTab === 'safewallet' && (
        <SafeWalletUsdCardPanel
          walletAddress={walletAddress}
          config={config}
          subscription={subscription}
          nativeCards={nativeCards}
          settlements={settlements}
          brokerHoldings={brokerHoldings}
          brokerTrades={brokerTrades}
          cardTransfers={cardTransfers}
          withdrawals={withdrawals}
          onRefreshWorkspace={() => loadWorkspace(true)}
          onInstantTradeApplied={handleInstantTradeApplied}
        />
      )}

      {/* TAB 2: WORLDWIDE PARTNER & MERCHANT GATEWAY + ANTI-SCAM ONBOARDING */}
      {subTab === 'partners' && (
        <SafeWalletPartnerPortal
          walletAddress={walletAddress}
          subscription={subscription}
          nativeCards={nativeCards}
          onRefreshWorkspace={() => loadWorkspace(true)}
        />
      )}

      {/* TAB 3: RELOADABLE VIRTUAL CARDS (STRICTLY LIVE ISSUERS ONLY — ZERO FAKE CARDS) */}
      {subTab === 'reloadable' && (
        <div className="space-y-6">
          {!config?.hasAnyLiveIssuer ? (
            <div className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/15 dark:border-amber-400/20 space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-6 space-y-3">
                  <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    100% Real-Only Enforcement Active
                  </div>
                  <h2 className="font-display text-2xl font-bold text-[#18122B] dark:text-[#FAF5E8]">
                    {isSw
                      ? 'Kadi za Kujaza Salio (Licensed Bank Issuers)'
                      : 'Licensed Bank Issuer Cards Require Live API Credentials'}
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isSw
                      ? 'SafeWallet haitengenezi namba feki za Visa au Mastercard. Tumia SafeWallet USD Card (SW88) sasa hivi bila mtoa huduma wa nje, au unganisha API Key ya Bridgecard, Maplerad, Stripe Issuing, au Rain kwenye Settings > Secrets ili kufungua kadi za benki halisi.'
                      : 'SafeWallet never fabricates card numbers, CVVs, expiry dates, or unauthorized network logos. Use your SafeWallet USD Card (SW88) right now, or connect Bridgecard, Maplerad, Stripe Issuing, or Rain in Settings > Secrets to issue live provider-authorized cards.'}
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setSubTab('safewallet')}
                      className="h-10 px-5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-2"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>{isSw ? 'Fungua SafeWallet USD Card' : 'Open SafeWallet USD Card'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubTab('bridges')}
                      className="h-10 px-4 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-100 hover:bg-amber-500/10"
                    >
                      View Issuer Keys
                    </button>
                  </div>
                </div>
                <div className="lg:col-span-6 flex justify-center">
                  <SafeWalletCard
                    cardholderName={activeWallet.name.toUpperCase() || 'SAFEWALLET HOLDER'}
                    isIssuedCard={false}
                    previewLabel="VIRTUAL PREVIEW"
                    network="safewallet"
                    isAuthorizedPaymentNetwork={false}
                    cardTypeLabel="Crypto Card"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowReloadableForm((v) => !v)}
                  className="h-10 px-4 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Issue Live Reloadable Card</span>
                </button>
              </div>

              {(showReloadableForm || liveIssuerCards.length === 0) && (
                <form
                  onSubmit={handleIssueReloadableCard}
                  className="p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/15 dark:border-amber-400/20 space-y-4"
                >
                  <h3 className="font-display text-xl font-bold text-[#18122B] dark:text-[#FAF5E8]">
                    Issue Live Reloadable Card (Black &amp; Gold Edition)
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <input
                      type="text"
                      required
                      value={genName}
                      onChange={(e) => setGenName(e.target.value)}
                      placeholder="Cardholder Name"
                      className="h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold"
                    />
                    <select
                      value={genProvider}
                      onChange={(e) => setGenProvider(e.target.value as CardIssuerProviderId)}
                      className="h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold"
                    >
                      {liveReloadableIssuers.map((iss) => (
                        <option key={iss.id} value={iss.id}>
                          {iss.name} (Live)
                        </option>
                      ))}
                    </select>
                    <select
                      value={genNetwork}
                      onChange={(e) => setGenNetwork(e.target.value as CardNetwork)}
                      className="h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold"
                    >
                      <option value="visa">VISA (Authorized)</option>
                      <option value="mastercard">MASTERCARD (Authorized)</option>
                    </select>
                    <button
                      type="submit"
                      disabled={issuing}
                      className="h-10 rounded-xl royal-gold-cta text-xs font-bold disabled:opacity-50"
                    >
                      {issuing ? 'Issuing Live...' : 'Issue Real Card'}
                    </button>
                  </div>
                </form>
              )}

              {selectedCard && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <div className="xl:col-span-7 space-y-5">
                    <div className="p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-4">
                      <SafeWalletCard
                        cardholderName={selectedCard.cardholderName}
                        cardNumberDisplay={formatCardNumber(selectedCard.displayPan, revealed)}
                        expiryDisplay={`${selectedCard.expiryMonth}/${selectedCard.expiryYear}`}
                        isIssuedCard={true}
                        network={selectedCard.network}
                        isAuthorizedPaymentNetwork={selectedCard.issuingMode === 'live_issuer'}
                        cardTypeLabel="Crypto Card"
                        statusLabel={`LIVE · ${selectedCard.provider.toUpperCase()}`}
                        balanceDisplay={`$${selectedCard.balanceUsd.toFixed(2)}`}
                        pinOrCvvLabel="CVV"
                        pinOrCvvValue={selectedCard.cvv}
                        frozen={selectedCard.frozen}
                        flipped={flipped}
                        revealed={revealed}
                        backSummary="Provider-authorized live reloadable card backed by verified on-chain USDC/USDT."
                        footerRef={`ID · ${selectedCard.externalCardId || selectedCard.id.slice(-8)}`}
                        onCopyNumber={() => handleCopy('primary', selectedCard.displayPan)}
                        onCopyPin={() => handleCopy('pin', selectedCard.cvv)}
                        copiedField={copiedField}
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setRevealed((v) => !v)}
                          className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          <span>{revealed ? 'Hide' : 'Reveal'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFlipped((v) => !v)}
                          className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          <span>Flip</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingControls}
                          onClick={() => handleUpdateControls({ frozen: !selectedCard.frozen })}
                          className="h-9 px-3.5 rounded-xl bg-sky-600/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 text-xs font-bold inline-flex items-center gap-1.5"
                        >
                          {selectedCard.frozen ? <Unlock className="w-3.5 h-3.5" /> : <Snowflake className="w-3.5 h-3.5" />}
                          <span>{selectedCard.frozen ? 'Unfreeze' : 'Freeze Card'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-4">
                      <div className="flex items-center gap-2 text-sm font-bold">
                        <Sliders className="w-4 h-4 text-amber-500" />
                        <span>Live Spending Controls</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateControls({
                              onlinePaymentsEnabled: !selectedCard.onlinePaymentsEnabled,
                            })
                          }
                          className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 flex items-center justify-between text-xs font-semibold"
                        >
                          <span className="inline-flex items-center gap-2">
                            <ShoppingBag className="w-4 h-4 text-amber-500" /> Online Payments
                          </span>
                          <span>{selectedCard.onlinePaymentsEnabled ? 'ON' : 'OFF'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateControls({
                              internationalEnabled: !selectedCard.internationalEnabled,
                            })
                          }
                          className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 flex items-center justify-between text-xs font-semibold"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Globe className="w-4 h-4 text-amber-500" /> International
                          </span>
                          <span>{selectedCard.internationalEnabled ? 'ON' : 'OFF'}</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <input
                          type="number"
                          value={editDailyLimit}
                          onChange={(e) => setEditDailyLimit(e.target.value)}
                          className="h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/15 dark:border-amber-400/20 font-mono text-xs"
                        />
                        <input
                          type="number"
                          value={editMonthlyLimit}
                          onChange={(e) => setEditMonthlyLimit(e.target.value)}
                          className="h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/15 dark:border-amber-400/20 font-mono text-xs"
                        />
                        <button
                          type="button"
                          disabled={savingControls}
                          onClick={() =>
                            handleUpdateControls({
                              dailyLimitUsd: Number(editDailyLimit) || selectedCard.dailyLimitUsd,
                              monthlyLimitUsd: Number(editMonthlyLimit) || selectedCard.monthlyLimitUsd,
                            })
                          }
                          className="h-10 rounded-xl bg-[#18122B] dark:bg-amber-400/20 text-amber-200 text-xs font-bold"
                        >
                          Save Limits
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="xl:col-span-5 p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/15 dark:border-amber-400/20 space-y-4">
                    <h3 className="font-display text-xl font-bold">Fund Live Card On-Chain</h3>
                    <select
                      value={fundTokenId}
                      onChange={(e) => setFundTokenId(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold"
                    >
                      {CARD_FUNDING_STABLECOINS.map((opt) => (
                        <option key={opt.tokenId} value={opt.tokenId}>
                          {opt.symbol} ({opt.chainLabel}) — Bal:{' '}
                          {(stablecoinBalances[opt.tokenId] || 0).toFixed(2)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={5}
                      value={fundNetUsd}
                      onChange={(e) => setFundNetUsd(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/15 dark:border-amber-400/20 font-mono font-bold"
                    />
                    <div className="text-xs space-y-1">
                      <div className="flex justify-between">
                        <span>Broker Fee ({brokerFeePct}% → Admin)</span>
                        <span className="font-mono">+${computedBrokerFeeUsd.toFixed(2)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Total On-Chain Debit</span>
                        <span className="font-mono">
                          {computedGrossDebitUsd.toFixed(2)} {selectedStablecoin.symbol}
                        </span>
                      </div>
                    </div>
                    {fundingStatusMsg && (
                      <div className="text-xs text-amber-600 dark:text-amber-300">{fundingStatusMsg}</div>
                    )}
                    <button
                      type="button"
                      disabled={fundingBusy || parsedFundNet < 5}
                      onClick={handleFundReloadableCardOnChain}
                      className="w-full h-11 rounded-xl royal-gold-cta text-xs font-bold disabled:opacity-50"
                    >
                      {fundingBusy ? 'Settling...' : `Fund $${parsedFundNet.toFixed(2)} On-Chain`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: LICENSED ISSUER BRIDGES + VERIFIED ADMIN BROKER LEDGER */}
      {subTab === 'bridges' && (
        <div className="space-y-6">
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  Live Card Issuer API Bridges
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  All API keys stay strictly on the server in Settings &gt; Secrets. Only live connected providers can issue authorized cards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => loadWorkspace(false)}
                className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(config?.bridges || []).map((bridge) => (
                <div
                  key={bridge.id}
                  className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                    bridge.configured
                      ? 'bg-emerald-500/[0.06] border-emerald-500/35'
                      : 'bg-[#FAF8F4] dark:bg-[#0A0812] border-amber-900/12 dark:border-amber-400/15'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#18122B] dark:text-white">
                        {bridge.name}
                      </span>
                      <span
                        className={`text-[11px] font-bold ${
                          bridge.configured
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {bridge.configured ? 'Live Connected' : 'Not Connected'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {bridge.region} · {bridge.networks.map((n) => n.toUpperCase()).join(' / ')}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {bridge.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-amber-900/10 dark:border-amber-400/12 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-slate-600 dark:text-slate-400 truncate">
                      {bridge.envKeys.join(' + ')}
                    </span>
                    <a
                      href={bridge.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-amber-700 dark:text-amber-300 font-semibold inline-flex items-center gap-0.5 hover:underline shrink-0"
                    >
                      <span>Docs</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* VERIFIED ADMIN BROKER FEE LEDGER (ALL OPERATIONS, MAX 5.0% CAP) */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#18122B] dark:text-white">
                  Verified Admin Broker Fee Ledger (5.0% Max Cap)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tracks every SafeWallet USD Card coin deposit, coin buy/sell, and card-to-card transfer.
                </p>
              </div>
              {config?.adminFeeWallet && (
                <div className="text-xs font-mono text-slate-600 dark:text-amber-200/80">
                  Admin Wallet: {shortenAddress(config.adminFeeWallet, 6, 4)}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/12">
                <div className="text-[11px] text-slate-500">SafeWallet Cards</div>
                <div className="font-mono text-base font-bold text-[#18122B] dark:text-white">
                  {config?.platformTotals.totalSafeWalletCards ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/12">
                <div className="text-[11px] text-slate-500">Deposit Volume</div>
                <div className="font-mono text-base font-bold text-[#18122B] dark:text-white">
                  ${(config?.platformTotals.totalFundedVolumeUsd ?? 0).toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/12">
                <div className="text-[11px] text-slate-500">Coin Broker Vol</div>
                <div className="font-mono text-base font-bold text-[#18122B] dark:text-white">
                  ${(config?.platformTotals.totalCoinBrokerVolumeUsd ?? 0).toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/12">
                <div className="text-[11px] text-slate-500">On-Chain Withdraws</div>
                <div className="font-mono text-base font-bold text-[#18122B] dark:text-white">
                  ${(config?.platformTotals.totalWithdrawalsUsd ?? 0).toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/12">
                <div className="text-[11px] text-slate-500">VIP Plan Revenue</div>
                <div className="font-mono text-base font-bold text-amber-700 dark:text-amber-300">
                  ${(config?.platformTotals.totalVipSubscriptionRevenueUsd ?? 0).toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/12">
                <div className="text-[11px] text-slate-500">Total Admin Fees</div>
                <div className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                  ${(config?.platformTotals.totalAdminBrokerFeesUsd ?? 0).toFixed(2)}
                </div>
              </div>
            </div>

            {settlements.length === 0 && brokerTrades.length === 0 && cardTransfers.length === 0 ? (
              <div className="py-10 text-center space-y-2 border-t border-amber-900/10 dark:border-amber-400/12">
                <Lock className="w-6 h-6 mx-auto text-slate-400" />
                <div className="text-sm font-semibold text-[#18122B] dark:text-white">
                  No settled broker transactions yet
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Every on-chain coin deposit to a SafeWallet USD Card, coin buy/sell, and card transfer records its exact Admin Broker Fee (2.0%–5.0% max) here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-amber-900/12 dark:border-amber-400/15 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pr-4 font-semibold">Date</th>
                      <th className="py-2.5 pr-4 font-semibold">Operation / Card</th>
                      <th className="py-2.5 pr-4 font-semibold">Asset</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Gross USD</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Admin Fee</th>
                      <th className="py-2.5 pr-4 font-semibold text-right">Net USD</th>
                      <th className="py-2.5 font-semibold text-right">Proof / Ref</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-900/10 dark:divide-amber-400/10">
                    {settlements.map((s) => (
                      <tr key={s.id} className="royal-row-hover">
                        <td className="py-3 pr-4 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                          {new Date(s.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[#18122B] dark:text-white">
                          {s.issuerSyncStatus === 'safewallet_usd_credited'
                            ? `SW88 •••• ${s.cardLast4} Deposit`
                            : `Reloadable •••• ${s.cardLast4}`}
                        </td>
                        <td className="py-3 pr-4 capitalize text-slate-600 dark:text-slate-300">
                          {s.chainId} · {s.tokenSymbol}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right">
                          ${s.grossCryptoUsd.toFixed(2)}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right text-amber-700 dark:text-amber-300 font-semibold">
                          +${s.brokerFeeUsd.toFixed(2)} ({s.brokerFeePct}%)
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right text-emerald-700 dark:text-emerald-400 font-semibold">
                          ${s.netCreditedUsd.toFixed(2)}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <a
                            href={explorerLink(s.chainId, s.txHash)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono text-amber-700 dark:text-amber-300 hover:underline inline-flex items-center gap-1"
                          >
                            <span>{s.txHash.slice(0, 10)}...</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </a>
                        </td>
                      </tr>
                    ))}
                    {brokerTrades.map((t) => (
                      <tr key={t.id} className="royal-row-hover">
                        <td className="py-3 pr-4 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                          {new Date(t.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-[#18122B] dark:text-white">
                          {t.side === 'buy' ? 'Buy' : 'Sell'} {t.tokenSymbol} · SW88 •••• {t.cardLast4}
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-600 dark:text-slate-300">
                          {t.coinAmount.toFixed(5)} {t.tokenSymbol}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right">
                          ${t.grossUsd.toFixed(2)}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right text-amber-700 dark:text-amber-300 font-semibold">
                          +${t.brokerFeeUsd.toFixed(2)} ({t.brokerFeePct}%)
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right text-emerald-700 dark:text-emerald-400 font-semibold">
                          ${t.netUsd.toFixed(2)}
                        </td>
                        <td className="py-3 text-right font-mono text-slate-500">
                          {t.id.slice(-8)}
                        </td>
                      </tr>
                    ))}
                    {cardTransfers.map((tr) => (
                      <tr key={tr.id} className="royal-row-hover">
                        <td className="py-3 pr-4 whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-300">
                          {new Date(tr.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-[#18122B] dark:text-white">
                          SW88 •••• {tr.fromCardLast4} → •••• {tr.toCardLast4}
                        </td>
                        <td className="py-3 pr-4 text-slate-600 dark:text-slate-300">USD Transfer</td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right">
                          ${tr.grossUsd.toFixed(2)}
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right text-amber-700 dark:text-amber-300 font-semibold">
                          +${tr.brokerFeeUsd.toFixed(2)} ({tr.brokerFeePct}%)
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums text-right text-emerald-700 dark:text-emerald-400 font-semibold">
                          ${tr.netReceivedUsd.toFixed(2)}
                        </td>
                        <td className="py-3 text-right font-mono text-slate-500">
                          {tr.id.slice(-8)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
