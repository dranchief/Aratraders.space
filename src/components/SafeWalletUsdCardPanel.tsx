import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Coins,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Info,
  Lock,
  LogOut,
  Plus,
  Receipt,
  RotateCw,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Snowflake,
  Trash2,
  Unlock,
  Wallet,
  Zap,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import type { WalletTransaction } from '../types/wallet';
import { shortenAddress } from '../utils/cryptoEngine';
import { TrustShieldLogo } from './TokenLogo';
import { SafeWalletCard, type SupportedCryptoAssetId } from './SafeWalletCardSystem';
import {
  auth,
  deleteSafeWalletCardFromFirestore,
  getFirebaseAuthHeaders,
  loadCloudSafeWalletState,
  lookupCardInDirectory,
  normalizeSafeWalletCardNumber,
  onAuthStateChanged,
  recordCloudCardTransfer,
  signInWithGoogleCloud,
  signOutGoogleCloud,
  subscribeToIncomingCloudTransfers,
  syncSafeWalletCardsToFirestore,
} from '../lib/firebase';
import {
  BROKER_BUYABLE_COINS,
  BrokerCoinHolding,
  BrokerCoinTradeRecord,
  BrokerWithdrawalRecord,
  CARD_DEPOSIT_COINS,
  CARD_FUNDING_STABLECOINS,
  CARD_PLAN_CATALOG,
  CARD_THEMES,
  CardFundingSettlement,
  CardPlanSubscription,
  CardPlanTierId,
  CardThemeId,
  STARTER_ALLOWED_COINS,
  SafeWalletCardTransferRecord,
  VirtualCardRecord,
  VirtualCardsConfigResponse,
  computeTieredBrokerFeePct,
  formatCardNumber,
  getCardPlanSpec,
} from '../catalog/virtualCards';

type BrokerActionMode = 'deposit' | 'trade' | 'transfer' | 'withdraw';

function SafeWalletUsdCardCanvas({
  card,
  previewName,
  planTier,
  revealed,
  flipped,
  copiedField,
  onCopyPan,
  onCopyPin,
}: {
  card: VirtualCardRecord | null;
  previewName: string;
  previewTheme: CardThemeId;
  planTier: CardPlanTierId;
  revealed: boolean;
  flipped: boolean;
  copiedField: string | null;
  onCopyPan?: () => void;
  onCopyPin?: () => void;
}) {
  const effectiveTier = card?.planTier || planTier;
  const holder = card?.cardholderName || previewName.trim().toUpperCase() || 'SAFEWALLET HOLDER';
  const panDisplay = card ? formatCardNumber(card.displayPan, revealed) : null;
  const expiryDisplay = card ? `${card.expiryMonth}/${card.expiryYear}` : null;
  const balanceText = card
    ? `$${card.balanceUsd.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`
    : null;

  const statusLabel = !card
    ? undefined
    : card.frozen
    ? 'FROZEN'
    : effectiveTier === 'premium_vip'
    ? card.isPermanentTreasury || card.id === 'swadmin_treasury_permanent'
      ? 'ADMIN TREASURY'
      : 'PREMIUM BLACK VIP'
    : effectiveTier === 'pro_vip'
    ? 'PRO VIP'
    : 'ACTIVE · STARTER';

  // Display ONLY networks and assets actually supported by the card tier
  const supportedAssets: SupportedCryptoAssetId[] =
    effectiveTier === 'starter'
      ? ['BTC', 'ETH', 'BNB', 'SOL', 'USDT']
      : ['BTC', 'ETH', 'BNB', 'SOL', 'TRX', 'USDT'];

  return (
    <SafeWalletCard
      cardholderName={holder}
      cardNumberDisplay={panDisplay}
      expiryDisplay={expiryDisplay}
      isIssuedCard={Boolean(card)}
      previewLabel="VIRTUAL PREVIEW"
      network="safewallet"
      isAuthorizedPaymentNetwork={false}
      cardTypeLabel="Crypto Card"
      statusLabel={statusLabel}
      balanceDisplay={balanceText}
      supportedAssets={supportedAssets}
      pinOrCvvLabel="PIN"
      pinOrCvvValue={card?.cvv || null}
      revealed={revealed}
      flipped={flipped}
      frozen={Boolean(card?.frozen)}
      backSummary="SafeWallet Premium Black & Gold USD Broker Card. Accepts supported on-chain crypto as USD dollars, trades assets inside SafeWallet, and transfers USD instantly to other SW88 cards. Max broker fee capped strictly at 5.0%."
      footerRef={card ? `ID · ${card.id.slice(-8)}` : 'VIRTUAL PREVIEW'}
      onCopyNumber={card && onCopyPan ? onCopyPan : undefined}
      onCopyPin={card && onCopyPin ? onCopyPin : undefined}
      copiedField={copiedField}
    />
  );
}

interface SafeWalletUsdCardPanelProps {
  walletAddress: string;
  config: VirtualCardsConfigResponse | null;
  subscription: CardPlanSubscription | null;
  nativeCards: VirtualCardRecord[];
  settlements: CardFundingSettlement[];
  brokerHoldings: BrokerCoinHolding[];
  brokerTrades: BrokerCoinTradeRecord[];
  cardTransfers: SafeWalletCardTransferRecord[];
  withdrawals: BrokerWithdrawalRecord[];
  onRefreshWorkspace: () => Promise<void> | void;
  onInstantTradeApplied?: (payload: {
    card?: VirtualCardRecord;
    trade?: BrokerCoinTradeRecord;
    brokerHoldings?: BrokerCoinHolding[];
  }) => void;
}

export function SafeWalletUsdCardPanel({
  walletAddress,
  config,
  subscription,
  nativeCards,
  settlements,
  brokerHoldings,
  brokerTrades,
  cardTransfers,
  withdrawals,
  onRefreshWorkspace,
  onInstantTradeApplied,
}: SafeWalletUsdCardPanelProps) {
  const {
    activeWallet,
    tokens,
    walletTokens,
    sendCrypto,
    pushToast,
    refreshLive,
    language,
    recordBrokerCoinTrade,
    syncBrokerHoldingsToWallet,
    setSelectedTx,
    setSelectedTokenId,
    cloudVaultReady,
    cloudVaultStatus,
  } = useWallet();
  const isSw = language === 'sw';
  const plansSectionRef = useRef<HTMLDivElement | null>(null);

  const planCatalog = config?.planCatalog?.length ? config.planCatalog : CARD_PLAN_CATALOG;
  const activeTier: CardPlanTierId = subscription?.tier || 'starter';
  const isVipUnlimitedTier = activeTier !== 'starter' || Boolean(subscription?.isAdminFounder);
  const currentPlan = useMemo(
    () => planCatalog.find((p) => p.id === activeTier) || getCardPlanSpec(activeTier),
    [planCatalog, activeTier]
  );

  // Firebase Cloud Sync & Founder Admin state
  const [cloudUser, setCloudUser] = useState<User | null>(auth.currentUser);
  const [cloudAuthBusy, setCloudAuthBusy] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudSyncedAt, setCloudSyncedAt] = useState<number | null>(null);
  const [cloudHydratedKey, setCloudHydratedKey] = useState<string>('');
  const [adminActivating, setAdminActivating] = useState(false);
  const adminAutoTriedRef = useRef<string>('');

  // 3-Tier Plans & VIP Checkout state
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [upgradeTargetTier, setUpgradeTargetTier] = useState<'pro_vip' | 'premium_vip' | null>(null);
  const [upgradeTokenId, setUpgradeTokenId] = useState<string>('usdc-arbitrum');
  const [upgradeBusy, setUpgradeBusy] = useState(false);
  const [upgradeStatus, setUpgradeStatus] = useState<string | null>(null);

  const [selectedCardId, setSelectedCardId] = useState<string | null>(nativeCards[0]?.id || null);
  const [showCreateForm, setShowCreateForm] = useState(nativeCards.length === 0);
  const [showGuide, setShowGuide] = useState<boolean>(nativeCards.length === 0);
  const [revealed, setRevealed] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [showControls, setShowControls] = useState(false);
  const [deleteTargetCard, setDeleteTargetCard] = useState<VirtualCardRecord | null>(null);
  const [deletingCard, setDeletingCard] = useState(false);

  // Free Card Creation state
  const [newName, setNewName] = useState(activeWallet.name.toUpperCase() || 'SAFEWALLET HOLDER');
  const [newTheme, setNewTheme] = useState<CardThemeId>('obsidian_gold');
  const [newDailyLimit, setNewDailyLimit] = useState(String(currentPlan.dailyLimitUsd));
  const [newMonthlyLimit, setNewMonthlyLimit] = useState(String(currentPlan.monthlyLimitUsd));
  const [creating, setCreating] = useState(false);

  // Controls state
  const [savingControls, setSavingControls] = useState(false);
  const [editDailyLimit, setEditDailyLimit] = useState(String(currentPlan.dailyLimitUsd));
  const [editMonthlyLimit, setEditMonthlyLimit] = useState(String(currentPlan.monthlyLimitUsd));

  // Right-side 4-mode Broker Action Panel
  const [actionMode, setActionMode] = useState<BrokerActionMode>('deposit');

  // Mode 1: Deposit ANY Coin -> USD
  const [depositTokenId, setDepositTokenId] = useState<string>('usdc-arbitrum');
  const [depositCoinAmount, setDepositCoinAmount] = useState<string>('25');
  const [depositBusy, setDepositBusy] = useState(false);
  const [depositStatus, setDepositStatus] = useState<string | null>(null);

  // Mode 2: Buy / Sell ANY Coin with SafeWallet Card USD
  const [tradeSide, setTradeSide] = useState<'buy' | 'sell'>('buy');
  const [buyTokenId, setBuyTokenId] = useState<string>('btc-bitcoin');
  const [buySpendUsd, setBuySpendUsd] = useState<string>('25');
  const [sellTokenId, setSellTokenId] = useState<string>('');
  const [sellCoinAmount, setSellCoinAmount] = useState<string>('');
  const [tradeBusy, setTradeBusy] = useState(false);
  const [pushingHoldingId, setPushingHoldingId] = useState<string | null>(null);
  const [lastTradeReceipt, setLastTradeReceipt] = useState<WalletTransaction | null>(null);

  // Mode 3: Card-to-Card SafeWallet USD Transfer + Live Worldwide Card Lookup
  const [transferToPan, setTransferToPan] = useState<string>('');
  const [transferUsd, setTransferUsd] = useState<string>('10');
  const [transferNote, setTransferNote] = useState<string>('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'searching' | 'found' | 'not_found'>('idle');
  const [lookedUpCard, setLookedUpCard] = useState<{
    cardNumber: string;
    maskedPan: string;
    cardholderLabel: string;
    planTier: string;
    active: boolean;
    frozen: boolean;
    blocked?: boolean;
  } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Mode 4: On-Chain Withdraw from Broker Coin Vault
  const [withdrawTokenId, setWithdrawTokenId] = useState<string>('');
  const [withdrawChainId, setWithdrawChainId] = useState<
    'arbitrum' | 'polygon' | 'bsc' | 'ethereum' | 'avalanche'
  >('arbitrum');
  const [withdrawDestAddress, setWithdrawDestAddress] = useState<string>(walletAddress);
  const [withdrawCoinAmount, setWithdrawCoinAmount] = useState<string>('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);

  // Admin Payout Completion
  const [completingWdId, setCompletingWdId] = useState<string | null>(null);
  const [completeTxHash, setCompleteTxHash] = useState<string>('');
  const [completeBusy, setCompleteBusy] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCloudUser(u);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (walletAddress && !withdrawDestAddress) {
      setWithdrawDestAddress(walletAddress);
    }
  }, [walletAddress, withdrawDestAddress]);

  useEffect(() => {
    setNewDailyLimit(String(currentPlan.dailyLimitUsd));
    setNewMonthlyLimit(String(currentPlan.monthlyLimitUsd));
  }, [currentPlan.dailyLimitUsd, currentPlan.monthlyLimitUsd]);

  const isFounderGoogle = cloudUser?.email?.toLowerCase() === 'dranchief@gmail.com';
  const isTreasuryWallet = Boolean(
    walletAddress &&
      config?.adminFeeWallet &&
      walletAddress.toLowerCase() === config.adminFeeWallet.toLowerCase()
  );
  const isAdminSession = Boolean(subscription?.isAdminFounder || isFounderGoogle || isTreasuryWallet);

  // Step 1: Hydrate cards & incoming cross-version transfers from Firestore + localStorage backup BEFORE syncing back
  useEffect(() => {
    if (!walletAddress || !cloudVaultReady) return;
    const targetKey = `${cloudUser?.uid || 'local'}:${walletAddress.toLowerCase()}`;
    if (cloudHydratedKey === targetKey) return;

    let cancelled = false;
    (async () => {
      try {
        const legacyKey = `safewallet_cards_backup_v1_${walletAddress.toLowerCase()}`;
        const storageKey = `safewallet_cards_backup_v2_${walletAddress.toLowerCase()}`;
        let localBackupCards: VirtualCardRecord[] = [];
        try {
          const raw = window.localStorage.getItem(storageKey) || window.localStorage.getItem(legacyKey);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              // Preserve card routing identity ONLY — never hydrate spendable balances from browser storage
              localBackupCards = parsed.map((item) => ({ ...item, balanceUsd: 0 }));
            }
          }
          window.localStorage.removeItem(legacyKey);
        } catch {
          // ignore localStorage read error
        }

        let firebaseIdToken: string | undefined;
        let cloudPayload: Awaited<ReturnType<typeof loadCloudSafeWalletState>> = null;

        if (cloudUser && cloudUser.emailVerified) {
          try {
            firebaseIdToken = await cloudUser.getIdToken();
            cloudPayload = await loadCloudSafeWalletState(cloudUser);
          } catch {
            // proceed with local backup hydration if offline
          }
        }

        const hasCloudData = Boolean(
          cloudPayload &&
            (cloudPayload.profile ||
              cloudPayload.cards.length > 0 ||
              cloudPayload.incomingTransfers.length > 0)
        );
        if (hasCloudData || localBackupCards.length > 0) {
          const hydrateRes = await fetch('/api/cards/safewallet/cloud-hydrate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              walletAddress,
              firebaseIdToken,
              profile: cloudPayload?.profile || null,
              cards: cloudPayload?.cards || [],
              incomingTransfers: cloudPayload?.incomingTransfers || [],
              localBackupCards,
            }),
          });
          if (hydrateRes.ok) {
            const hJson = (await hydrateRes.json()) as {
              ok?: boolean;
              restoredCards?: number;
              appliedTransfers?: number;
              creditedUsd?: number;
              purgedDuplicateCardIds?: string[];
            };
            // Clean up any legacy auto-duplicated $0.00 admin cards in Firestore so they never return
            if (
              cloudUser &&
              cloudUser.emailVerified &&
              Array.isArray(hJson.purgedDuplicateCardIds) &&
              hJson.purgedDuplicateCardIds.length > 0
            ) {
              for (const dupId of hJson.purgedDuplicateCardIds) {
                const dupMeta = cloudPayload?.cards?.find((c) => c.cardId === dupId);
                try {
                  await deleteSafeWalletCardFromFirestore(
                    cloudUser,
                    dupId,
                    dupMeta?.cardNumber
                  );
                } catch {
                  // non-fatal cleanup
                }
              }
            }
            if (
              !cancelled &&
              hJson.ok &&
              ((hJson.restoredCards || 0) > 0 ||
                (hJson.appliedTransfers || 0) > 0 ||
                (hJson.purgedDuplicateCardIds?.length || 0) > 0)
            ) {
              if ((hJson.creditedUsd || 0) > 0) {
                pushToast(
                  isSw
                    ? `+$${Number(hJson.creditedUsd).toFixed(2)} USD imepokelewa kwenye SafeWallet Card yako kutoka mtumiaji mwingine!`
                    : `+$${Number(hJson.creditedUsd).toFixed(2)} USD received on your SafeWallet Card from cloud transfer!`,
                  'success'
                );
              }
              await onRefreshWorkspace();
            }
          }
        }
      } catch {
        // non-fatal hydration error
      } finally {
        if (!cancelled) {
          setCloudHydratedKey(targetKey);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [cloudUser, walletAddress, cloudVaultReady, cloudHydratedKey, onRefreshWorkspace, pushToast, isSw]);

  // Real-time Firestore listener for incoming worldwide SW88 card transfers (instant credit without page reload)
  useEffect(() => {
    if (!cloudUser || !cloudUser.emailVerified || !walletAddress) return;
    let active = true;
    const unsub = subscribeToIncomingCloudTransfers(cloudUser, async (incoming) => {
      if (!active || incoming.length === 0) return;
      try {
        const idToken = await cloudUser.getIdToken();
        const res = await fetch('/api/cards/safewallet/cloud-hydrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            walletAddress,
            firebaseIdToken: idToken,
            incomingTransfers: incoming,
          }),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          appliedTransfers?: number;
          creditedUsd?: number;
        };
        if (active && json.ok && (json.appliedTransfers || 0) > 0) {
          pushToast(
            isSw
              ? `Umepokea +$${Number(json.creditedUsd || 0).toFixed(2)} USD kwenye SafeWallet Card yako!`
              : `Received +$${Number(json.creditedUsd || 0).toFixed(2)} USD on your SafeWallet Card!`,
            'success'
          );
          await onRefreshWorkspace();
        }
      } catch {
        // non-fatal real-time listener error
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [cloudUser, walletAddress, onRefreshWorkspace, pushToast, isSw]);

  // Live automatic worldwide card verification whenever a complete 16-char SW88 number is entered
  const runRecipientCardLookup = async (rawPan: string) => {
    const normalized = normalizeSafeWalletCardNumber(rawPan);
    if (!normalized) {
      setLookupStatus('idle');
      setLookedUpCard(null);
      setLookupError(null);
      return;
    }
    setLookupStatus('searching');
    setLookupError(null);
    try {
      let firebaseIdToken: string | undefined;
      if (cloudUser && cloudUser.emailVerified) {
        try {
          firebaseIdToken = await cloudUser.getIdToken();
        } catch {
          // continue
        }
      }
      const res = await fetch('/api/cards/safewallet/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardNumber: normalized, firebaseIdToken }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        card?: {
          cardNumber: string;
          maskedPan: string;
          cardholderLabel: string;
          planTier: string;
          active: boolean;
          frozen: boolean;
          blocked?: boolean;
        };
        error?: string;
      };
      if (res.ok && json.ok && json.card) {
        setLookedUpCard(json.card);
        setLookupStatus('found');
        setLookupError(null);
        return;
      }

      // Secondary direct Firestore /cardDirectory fallback when signed in
      if (cloudUser && cloudUser.emailVerified) {
        try {
          const dir = await lookupCardInDirectory(normalized);
          if (dir) {
            setLookedUpCard({
              cardNumber: dir.cardNumberId,
              maskedPan: dir.maskedPan,
              cardholderLabel: dir.cardholderLabel,
              planTier: dir.planTier,
              active: dir.active,
              frozen: !dir.active,
            });
            setLookupStatus('found');
            setLookupError(null);
            return;
          }
        } catch {
          // fall through to not_found
        }
      }

      setLookedUpCard(null);
      setLookupStatus('not_found');
      setLookupError(
        json.error ||
          (isSw
            ? 'Namba ya kadi haijapatikana. Hakikisha herufi zote 16 za SW88 ni sahihi.'
            : 'Card number not found in global registry. Double-check all 16 SW88 characters.')
      );
    } catch {
      setLookedUpCard(null);
      setLookupStatus('not_found');
      setLookupError(isSw ? 'Tatizo la mtandao wakati wa kutafuta kadi.' : 'Network error verifying card.');
    }
  };

  useEffect(() => {
    const normalized = normalizeSafeWalletCardNumber(transferToPan);
    if (!normalized) {
      setLookupStatus('idle');
      setLookedUpCard(null);
      setLookupError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      void runRecipientCardLookup(normalized);
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transferToPan, cloudUser]);

  // Keep lightweight localStorage routing backup of user's SafeWallet cards (identity only — never stale balanceUsd)
  useEffect(() => {
    if (!walletAddress || nativeCards.length === 0) return;
    try {
      const storageKey = `safewallet_cards_backup_v2_${walletAddress.toLowerCase()}`;
      const compact = nativeCards.slice(0, 5).map((c) => ({
        id: c.id,
        ownerWallet: c.ownerWallet,
        cardholderName: c.cardholderName,
        displayPan: c.displayPan,
        maskedPan: c.maskedPan,
        last4: c.last4,
        expiryMonth: c.expiryMonth,
        expiryYear: c.expiryYear,
        planTier: c.planTier,
        theme: c.theme,
        frozen: c.frozen,
        dailyLimitUsd: c.dailyLimitUsd,
        monthlyLimitUsd: c.monthlyLimitUsd,
      }));
      window.localStorage.setItem(storageKey, JSON.stringify(compact));
    } catch {
      // ignore storage quota errors
    }
  }, [walletAddress, nativeCards]);

  const latestCloudSyncDataRef = useRef({
    subscription,
    nativeCards,
    withdrawals,
  });
  latestCloudSyncDataRef.current = { subscription, nativeCards, withdrawals };

  const cloudSyncSignature = useMemo(() => {
    if (!subscription) return '';
    return JSON.stringify({
      w: walletAddress.toLowerCase(),
      t: subscription.tier,
      b: subscription.billingCycle,
      e: subscription.expiresAt ?? 0,
      cards: nativeCards.slice(0, 5).map((c) => [
        c.id,
        c.displayPan,
        c.planTier || subscription.tier,
        c.theme,
        Number((Number(c.balanceUsd) || 0).toFixed(2)),
        Boolean(c.frozen),
        Math.round(Number(c.dailyLimitUsd) || 500),
        Math.round(Number(c.monthlyLimitUsd) || 2500),
      ]),
      wd: withdrawals.slice(0, 10).map((w) => [w.id, w.status, w.txHash || '']),
    });
  }, [walletAddress, subscription, nativeCards, withdrawals]);

  // Step 2: Auto-sync SafeWallet Cards, Global Card Directory, Plan & Withdrawals to Firebase Firestore AFTER hydration
  useEffect(() => {
    if (!cloudUser || !cloudUser.emailVerified || !walletAddress || !cloudSyncSignature || !cloudVaultReady) return;
    const expectedKey = `${cloudUser.uid}:${walletAddress.toLowerCase()}`;
    if (cloudHydratedKey !== expectedKey) return;
    let cancelled = false;

    const runCloudSync = (force = false) => {
      const latest = latestCloudSyncDataRef.current;
      if (!latest.subscription) return;
      setCloudSyncing(true);
      syncSafeWalletCardsToFirestore({
        user: cloudUser,
        walletAddress,
        subscription: latest.subscription,
        nativeCards: latest.nativeCards,
        withdrawals: latest.withdrawals,
        force,
        preserveExistingWalletAddress: cloudVaultStatus === 'mismatch_needs_original',
      })
        .then(() => {
          if (!cancelled) setCloudSyncedAt(Date.now());
        })
        .catch(() => {
          // Structured error logged inside handleFirestoreError
        })
        .finally(() => {
          if (!cancelled) setCloudSyncing(false);
        });
    };

    runCloudSync(false);

    // 3-Hour Automatic Zero-Loss Cloud Mirror & Workspace Refresh
    const threeHourId = window.setInterval(() => {
      if (cancelled) return;
      void onRefreshWorkspace();
      runCloudSync(true);
    }, 3 * 60 * 60 * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(threeHourId);
    };
  }, [cloudUser, walletAddress, cloudSyncSignature, cloudVaultReady, cloudVaultStatus, cloudHydratedKey, onRefreshWorkspace]);

  // Ensure single Permanent Admin Treasury Card ONLY AFTER cloud hydration completes (never auto-duplicates)
  useEffect(() => {
    if (!isFounderGoogle || !walletAddress || !cloudUser) return;
    const expectedKey = `${cloudUser.uid}:${walletAddress.toLowerCase()}`;
    if (cloudHydratedKey !== expectedKey) return;
    const hasPermanentTreasury = nativeCards.some(
      (c) => c.isPermanentTreasury || c.id === 'swadmin_treasury_permanent'
    );
    if (subscription?.isAdminFounder && hasPermanentTreasury) return;
    if (adminAutoTriedRef.current === expectedKey) return;
    adminAutoTriedRef.current = expectedKey;

    (async () => {
      try {
        const idToken = await cloudUser.getIdToken(true);
        const res = await fetch('/api/cards/safewallet/admin-activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ walletAddress, firebaseIdToken: idToken }),
        });
        const json = (await res.json()) as { ok?: boolean };
        if (res.ok && json.ok) {
          pushToast(
            isSw
              ? 'Permanent Admin Treasury Card imeunganishwa (ada & faida zote za mfumo zinaingia hapa).'
              : 'Permanent Admin Treasury Card synced (all verified platform fees & profits settle here).',
            'success'
          );
          await onRefreshWorkspace();
        }
      } catch {
        // user can click manual button
      }
    })();
  }, [
    isFounderGoogle,
    walletAddress,
    cloudUser,
    cloudHydratedKey,
    subscription?.isAdminFounder,
    nativeCards,
    onRefreshWorkspace,
    pushToast,
    isSw,
  ]);

  useEffect(() => {
    if (nativeCards.length === 0) {
      setSelectedCardId(null);
      setShowCreateForm(true);
    } else if (!selectedCardId || !nativeCards.some((c) => c.id === selectedCardId)) {
      setSelectedCardId(nativeCards[0].id);
      setShowCreateForm(false);
    }
  }, [nativeCards, selectedCardId]);

  const selectedCard = useMemo(
    () => nativeCards.find((c) => c.id === selectedCardId) || nativeCards[0] || null,
    [nativeCards, selectedCardId]
  );

  useEffect(() => {
    if (selectedCard) {
      setEditDailyLimit(String(selectedCard.dailyLimitUsd));
      setEditMonthlyLimit(String(selectedCard.monthlyLimitUsd));
    }
  }, [selectedCard]);

  useEffect(() => {
    if (brokerHoldings.length > 0 && !brokerHoldings.some((h) => h.tokenId === sellTokenId)) {
      setSellTokenId(brokerHoldings[0].tokenId);
      setSellCoinAmount(String(brokerHoldings[0].amount));
    }
    if (brokerHoldings.length > 0 && !brokerHoldings.some((h) => h.tokenId === withdrawTokenId)) {
      const first = brokerHoldings[0];
      setWithdrawTokenId(first.tokenId);
      setWithdrawCoinAmount(String(first.amount));
      const buyMeta = BROKER_BUYABLE_COINS.find((c) => c.tokenId === first.tokenId);
      if (buyMeta?.withdrawChainId) setWithdrawChainId(buyMeta.withdrawChainId);
    }
  }, [brokerHoldings, sellTokenId, withdrawTokenId]);

  const tokenMetaMap = useMemo(() => {
    const map: Record<string, { balance: number; walletBalance: number; priceUsd: number }> = {};
    for (const t of tokens) {
      const wt = walletTokens.find((w) => w.id === t.id);
      map[t.id] = {
        balance: activeWallet.balances[t.id] ?? 0,
        walletBalance: wt?.balance ?? activeWallet.balances[t.id] ?? 0,
        priceUsd: wt?.priceUsd ?? t.priceUsd ?? 0,
      };
    }
    return map;
  }, [tokens, walletTokens, activeWallet.balances]);

  const baseFeePct = config?.brokerFeePct ?? 2.0;

  // Deposit calculations
  const selectedDepositCoin = useMemo(
    () => CARD_DEPOSIT_COINS.find((c) => c.tokenId === depositTokenId) || CARD_DEPOSIT_COINS[0],
    [depositTokenId]
  );
  const depositCoinBalance = tokenMetaMap[selectedDepositCoin.tokenId]?.balance ?? 0;
  const depositSpotUsd =
    selectedDepositCoin.symbol === 'USDC' || selectedDepositCoin.symbol === 'USDT'
      ? 1.0
      : tokenMetaMap[selectedDepositCoin.tokenId]?.priceUsd ?? 0;
  const parsedDepositCoinAmt = Math.max(0, Number(depositCoinAmount) || 0);
  const depositGrossUsd = Number((parsedDepositCoinAmt * depositSpotUsd).toFixed(2));
  const depositTierFeePct = computeTieredBrokerFeePct(depositGrossUsd, baseFeePct, activeTier);
  const depositFeeUsd = Number(((depositGrossUsd * depositTierFeePct) / 100).toFixed(2));
  const depositNetUsd = Number(Math.max(0, depositGrossUsd - depositFeeUsd).toFixed(2));

  // Buy Coin calculations (linked to the real coin network address & live wallet balance)
  const selectedBuyCoin = useMemo(
    () => BROKER_BUYABLE_COINS.find((c) => c.tokenId === buyTokenId) || BROKER_BUYABLE_COINS[0],
    [buyTokenId]
  );
  const selectedBuyCoinAddress =
    activeWallet.addresses[selectedBuyCoin.chainId] || walletAddress;
  const selectedBuyWalletBalance = tokenMetaMap[selectedBuyCoin.tokenId]?.walletBalance ?? 0;
  const buyCoinLockedForStarter =
    !currentPlan.allowAllCoins && !STARTER_ALLOWED_COINS.includes(selectedBuyCoin.tokenId);
  const buySpotUsd =
    selectedBuyCoin.symbol === 'USDC' || selectedBuyCoin.symbol === 'USDT'
      ? 1.0
      : tokenMetaMap[selectedBuyCoin.tokenId]?.priceUsd ?? 0;
  const parsedBuyUsd = Math.max(0, Number(buySpendUsd) || 0);
  const buyTierFeePct = computeTieredBrokerFeePct(parsedBuyUsd, baseFeePct, activeTier);
  const buyFeeUsd = Number(((parsedBuyUsd * buyTierFeePct) / 100).toFixed(2));
  const buyNetUsd = Number(Math.max(0, parsedBuyUsd - buyFeeUsd).toFixed(2));
  const buyEstimatedCoin = buySpotUsd > 0 ? buyNetUsd / buySpotUsd : 0;

  // Sell Coin calculations
  const selectedSellHolding = useMemo(
    () => brokerHoldings.find((h) => h.tokenId === sellTokenId) || brokerHoldings[0] || null,
    [brokerHoldings, sellTokenId]
  );
  const sellSpotUsd = selectedSellHolding
    ? selectedSellHolding.symbol === 'USDC' || selectedSellHolding.symbol === 'USDT'
      ? 1.0
      : tokenMetaMap[selectedSellHolding.tokenId]?.priceUsd || selectedSellHolding.avgCostUsd
    : 0;
  const parsedSellAmt = Math.max(0, Number(sellCoinAmount) || 0);
  const sellGrossUsd = Number((parsedSellAmt * sellSpotUsd).toFixed(2));
  const sellTierFeePct = computeTieredBrokerFeePct(sellGrossUsd, baseFeePct, activeTier);
  const sellFeeUsd = Number(((sellGrossUsd * sellTierFeePct) / 100).toFixed(2));
  const sellNetUsd = Number(Math.max(0, sellGrossUsd - sellFeeUsd).toFixed(2));

  // Transfer calculations
  const parsedTransferUsd = Math.max(0, Number(transferUsd) || 0);
  const transferTierFeePct = computeTieredBrokerFeePct(parsedTransferUsd, baseFeePct, activeTier);
  const transferFeeUsd = Number(((parsedTransferUsd * transferTierFeePct) / 100).toFixed(2));
  const transferNetUsd = Number(Math.max(0, parsedTransferUsd - transferFeeUsd).toFixed(2));

  // On-Chain Withdraw calculations
  const selectedWithdrawHolding = useMemo(
    () => brokerHoldings.find((h) => h.tokenId === withdrawTokenId) || brokerHoldings[0] || null,
    [brokerHoldings, withdrawTokenId]
  );
  const withdrawSpotUsd = selectedWithdrawHolding
    ? selectedWithdrawHolding.symbol === 'USDC' || selectedWithdrawHolding.symbol === 'USDT'
      ? 1.0
      : tokenMetaMap[selectedWithdrawHolding.tokenId]?.priceUsd || selectedWithdrawHolding.avgCostUsd
    : 0;
  const parsedWithdrawAmt = Math.max(0, Number(withdrawCoinAmount) || 0);
  const withdrawGrossUsd = Number((parsedWithdrawAmt * withdrawSpotUsd).toFixed(2));
  const withdrawTierFeePct = computeTieredBrokerFeePct(withdrawGrossUsd, baseFeePct, activeTier);
  const withdrawFeeCoin = Number(((parsedWithdrawAmt * withdrawTierFeePct) / 100).toFixed(8));
  const withdrawNetCoin = Number(Math.max(0, parsedWithdrawAmt - withdrawFeeCoin).toFixed(8));

  const selectedUpgradeStablecoin = useMemo(
    () =>
      CARD_FUNDING_STABLECOINS.find((c) => c.tokenId === upgradeTokenId) ||
      CARD_FUNDING_STABLECOINS[0],
    [upgradeTokenId]
  );
  const upgradeTargetPlan = useMemo(
    () => (upgradeTargetTier ? planCatalog.find((p) => p.id === upgradeTargetTier) || null : null),
    [planCatalog, upgradeTargetTier]
  );
  const upgradePriceUsd = upgradeTargetPlan
    ? billingCycle === 'yearly'
      ? upgradeTargetPlan.yearlyPriceUsd
      : upgradeTargetPlan.monthlyPriceUsd
    : 0;

  const scrollToPlans = () => {
    plansSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleGoogleCloudSignIn = async () => {
    setCloudAuthBusy(true);
    try {
      const { user, idToken } = await signInWithGoogleCloud();
      setCloudUser(user);
      pushToast(
        isSw
          ? `Imeunganishwa na Firebase Cloud (${user.email})`
          : `Signed in to Firebase Cloud (${user.email})`,
        'success'
      );
      if (user.email?.toLowerCase() === 'dranchief@gmail.com' && walletAddress) {
        const res = await fetch('/api/cards/safewallet/admin-activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ walletAddress, firebaseIdToken: idToken }),
        });
        const json = (await res.json()) as { ok?: boolean };
        if (res.ok && json.ok) {
          pushToast(
            isSw
              ? 'Admin Premium Black VIP iko tayari (pesa halali pekee)!'
              : 'Admin Premium Black VIP ready (real verified funds only)!',
            'success'
          );
          await onRefreshWorkspace();
        }
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Google Cloud Sign-In cancelled', 'error');
    } finally {
      setCloudAuthBusy(false);
    }
  };

  const handleActivateAdminPremium = async () => {
    if (!walletAddress) return;
    setAdminActivating(true);
    try {
      let idToken: string | undefined;
      if (cloudUser) {
        idToken = await cloudUser.getIdToken(true);
      } else if (!isTreasuryWallet) {
        const resAuth = await signInWithGoogleCloud();
        setCloudUser(resAuth.user);
        idToken = resAuth.idToken;
      }
      const res = await fetch('/api/cards/safewallet/admin-activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ walletAddress, firebaseIdToken: idToken }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Admin activation requires verified Founder login', 'error');
        return;
      }
      pushToast(
        isSw
          ? 'Admin Premium Black VIP iko active! Weka deposit halisi on-chain au pokea malipo ya partner.'
          : 'Admin Premium Black VIP active! Fund via real on-chain deposit or live partner settlements.',
        'success'
      );
      await onRefreshWorkspace();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Admin activation failed', 'error');
    } finally {
      setAdminActivating(false);
    }
  };

  const handleUpgradeVipPlan = async () => {
    if (!upgradeTargetPlan || !walletAddress) return;
    if (activeWallet.type === 'watchOnly') {
      pushToast('Watch-only wallets cannot sign on-chain VIP payments', 'error');
      return;
    }
    if (!config?.adminFeeWallet) {
      pushToast('Admin Wallet is not configured yet.', 'error');
      return;
    }
    const avail = tokenMetaMap[selectedUpgradeStablecoin.tokenId]?.balance ?? 0;
    if (avail < upgradePriceUsd) {
      pushToast(
        `Insufficient ${selectedUpgradeStablecoin.symbol} on ${selectedUpgradeStablecoin.chainLabel}. Need $${upgradePriceUsd}, have ${avail.toFixed(2)}.`,
        'error'
      );
      return;
    }

    setUpgradeBusy(true);
    setUpgradeStatus(
      isSw
        ? `Hatua 1/2: Inatuma $${upgradePriceUsd} ${selectedUpgradeStablecoin.symbol} kwenda Admin...`
        : `Step 1/2: Sending $${upgradePriceUsd} ${selectedUpgradeStablecoin.symbol} to Admin...`
    );
    try {
      const sendRes = await sendCrypto({
        tokenId: selectedUpgradeStablecoin.tokenId,
        toAddress: config.adminFeeWallet,
        amount: upgradePriceUsd,
        note: `SafeWallet Card ${upgradeTargetPlan.name} (${billingCycle}) VIP Upgrade`,
      });
      if (!sendRes.ok || !sendRes.txHash) {
        throw new Error(sendRes.error || 'On-chain VIP payment rejected');
      }
      setUpgradeStatus(
        isSw
          ? 'Hatua 2/2: Inathibitisha malipo on-chain na kufungua VIP...'
          : 'Step 2/2: Verifying on-chain receipt & unlocking VIP privileges...'
      );
      const res = await fetch('/api/cards/safewallet/plan/upgrade', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress,
          tier: upgradeTargetPlan.id,
          billingCycle,
          tokenId: selectedUpgradeStablecoin.tokenId,
          txHash: sendRes.txHash,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'VIP upgrade verification failed');
      }
      setUpgradeTargetTier(null);
      pushToast(
        isSw
          ? `Hongera! ${upgradeTargetPlan.name} (${billingCycle}) imefunguliwa!`
          : `Unlocked ${upgradeTargetPlan.name} (${billingCycle})!`,
        'success'
      );
      refreshLive();
      await onRefreshWorkspace();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'VIP upgrade failed', 'error');
    } finally {
      setUpgradeBusy(false);
      setUpgradeStatus(null);
    }
  };

  const handleWithdrawOnChain = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWithdrawHolding || !walletAddress) return;
    if (!currentPlan.allowOnChainWithdraw) {
      pushToast(
        isSw
          ? 'Kutoa coin on-chain kunahitaji Pro VIP au Premium Black VIP.'
          : 'On-Chain Withdrawals require Pro VIP or Premium Black VIP.',
        'error'
      );
      scrollToPlans();
      return;
    }
    if (parsedWithdrawAmt <= 0 || parsedWithdrawAmt > selectedWithdrawHolding.amount + 0.0000001) {
      pushToast(isSw ? 'Weka kiasi sahihi cha coin ya kutoa' : 'Enter a valid coin amount', 'error');
      return;
    }
    setWithdrawBusy(true);
    try {
      const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/cards/safewallet/withdraw', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          walletAddress,
          tokenId: selectedWithdrawHolding.tokenId,
          coinAmount: parsedWithdrawAmt,
          destinationAddress: withdrawDestAddress.trim(),
          chainId: withdrawChainId,
          requireImmediateBroadcast: true,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        withdrawal?: BrokerWithdrawalRecord;
        brokerHoldings?: BrokerCoinHolding[];
        payoutDiagnostics?: {
          hasTreasuryPayoutKey?: boolean;
          treasuryPayoutAddress?: string | null;
          broadcasted?: boolean;
          reason?: string | null;
        };
        error?: string;
      };
      if (!res.ok || !json.ok || !json.withdrawal) {
        pushToast(json.error || 'Withdrawal failed', 'error');
        return;
      }
      if (json.brokerHoldings) {
        syncBrokerHoldingsToWallet(json.brokerHoldings, { allowEmptyOverwrite: true });
        onInstantTradeApplied?.({ brokerHoldings: json.brokerHoldings });
      }
      pushToast(
        json.withdrawal.status === 'completed' || json.withdrawal.status === 'broadcast_onchain'
          ? isSw
            ? `Coin ${json.withdrawal.netCoinAmount.toFixed(6)} ${json.withdrawal.tokenSymbol} zimetumwa on-chain! TX: ${json.withdrawal.txHash?.slice(0, 14) || ''}`
            : `Broadcasted ${json.withdrawal.netCoinAmount.toFixed(6)} ${json.withdrawal.tokenSymbol} on-chain! TX: ${json.withdrawal.txHash?.slice(0, 14) || ''}`
          : json.payoutDiagnostics?.reason
          ? json.payoutDiagnostics.reason
          : isSw
          ? `Ombi la kutoa ${json.withdrawal.netCoinAmount.toFixed(6)} ${json.withdrawal.tokenSymbol} limehifadhiwa (${json.withdrawal.priority === 'vip_priority' ? 'VIP Priority' : 'Standard'})`
          : `Withdrawal of ${json.withdrawal.netCoinAmount.toFixed(6)} ${json.withdrawal.tokenSymbol} queued (${json.withdrawal.priority === 'vip_priority' ? 'VIP Priority' : 'Standard'})`,
        'success'
      );
      void refreshLive();
      await onRefreshWorkspace();
    } catch {
      pushToast('Network error submitting on-chain withdrawal', 'error');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const handlePushHoldingOnChain = async (holding: BrokerCoinHolding) => {
    if (!walletAddress || holding.amount <= 0) return;
    const meta = BROKER_BUYABLE_COINS.find((c) => c.tokenId === holding.tokenId);
    const targetChain = meta?.withdrawChainId || 'bsc';
    setPushingHoldingId(holding.tokenId);
    try {
      const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/cards/safewallet/push-holdings-onchain', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          walletAddress,
          tokenId: holding.tokenId,
          chainId: targetChain,
          destinationAddress: walletAddress,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        txHash?: string;
        explorerUrl?: string;
        pushedAmount?: number;
        symbol?: string;
        chainId?: string;
        brokerHoldings?: BrokerCoinHolding[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        pushToast(
          json.error ||
            (isSw
              ? 'Imeshindwa kusukuma coin on-chain. Hakikisha Treasury Payout Wallet ina salio halisi na gas.'
              : 'Could not push coin on-chain. Ensure Treasury Payout Wallet is funded with real coin + gas.'),
          'error'
        );
        return;
      }
      if (json.brokerHoldings) {
        syncBrokerHoldingsToWallet(json.brokerHoldings, { allowEmptyOverwrite: true });
        onInstantTradeApplied?.({ brokerHoldings: json.brokerHoldings });
      }
      pushToast(
        isSw
          ? `Imesukumwa On-Chain (${json.chainId || targetChain})! ${Number(json.pushedAmount || holding.amount).toFixed(6)} ${json.symbol || holding.symbol} · TX: ${json.txHash?.slice(0, 14) || ''}`
          : `Pushed On-Chain (${json.chainId || targetChain})! ${Number(json.pushedAmount || holding.amount).toFixed(6)} ${json.symbol || holding.symbol} · TX: ${json.txHash?.slice(0, 14) || ''}`,
        'success'
      );
      void refreshLive();
      await onRefreshWorkspace();
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao kusukuma coin on-chain' : 'Network error pushing coin on-chain', 'error');
    } finally {
      setPushingHoldingId(null);
    }
  };

  const handleCompleteWithdrawal = async (withdrawalId: string) => {
    if (!completeTxHash.trim()) return;
    setCompleteBusy(true);
    try {
      const idToken = cloudUser ? await cloudUser.getIdToken(true) : undefined;
      const res = await fetch(`/api/cards/safewallet/withdraw/${encodeURIComponent(withdrawalId)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminWalletAddress: walletAddress,
          firebaseIdToken: idToken,
          txHash: completeTxHash.trim(),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Could not complete payout', 'error');
        return;
      }
      setCompletingWdId(null);
      setCompleteTxHash('');
      pushToast(isSw ? 'Malipo ya on-chain yamethibitishwa!' : 'On-chain payout marked completed!', 'success');
      await onRefreshWorkspace();
    } catch {
      pushToast('Network error completing payout', 'error');
    } finally {
      setCompleteBusy(false);
    }
  };

  const copyValue = (field: string, value: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(value).then(() => {
      setCopiedField(field);
      pushToast(isSw ? 'Imenakiliwa' : 'Copied to clipboard', 'success');
      setTimeout(() => setCopiedField(null), 1600);
    });
  };

  const handleGenerateFreeCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletAddress) return;
    setCreating(true);
    try {
      const res = await fetch('/api/cards/safewallet/issue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress,
          cardholderName: newName.trim() || activeWallet.name,
          theme: newTheme,
          dailyLimitUsd: Number(newDailyLimit) || 5000,
          monthlyLimitUsd: Number(newMonthlyLimit) || 25000,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; card?: VirtualCardRecord; error?: string };
      if (!res.ok || !json.ok || !json.card) {
        pushToast(json.error || 'Could not generate SafeWallet USD Card', 'error');
        return;
      }
      setSelectedCardId(json.card.id);
      setShowCreateForm(false);
      setRevealed(true);
      setFlipped(false);

      // Immediately index the newly created card in Firestore /cardDirectory so it is searchable worldwide in milliseconds
      if (cloudUser && cloudUser.emailVerified && subscription) {
        try {
          await syncSafeWalletCardsToFirestore({
            user: cloudUser,
            walletAddress,
            subscription,
            nativeCards: [json.card, ...nativeCards.filter((c) => c.id !== json.card!.id)],
            withdrawals,
            force: true,
          });
        } catch {
          // Server already indexed card locally; background sync will retry
        }
      }

      pushToast(
        isSw
          ? `SafeWallet USD Card imetengenezwa BURE (${json.card.maskedPan}) — inapatikana duniani kote!`
          : `Free SafeWallet USD Card created (${json.card.maskedPan}) — globally searchable!`,
        'success'
      );
      await onRefreshWorkspace();
    } catch {
      pushToast('Network error creating SafeWallet USD Card', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateControls = async (patch: {
    frozen?: boolean;
    dailyLimitUsd?: number;
    monthlyLimitUsd?: number;
    theme?: CardThemeId;
  }) => {
    if (!selectedCard || !walletAddress) return;
    setSavingControls(true);
    try {
      const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/cards/${encodeURIComponent(selectedCard.id)}/controls`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ walletAddress, ...patch }),
      });
      const json = (await res.json()) as { ok?: boolean; card?: VirtualCardRecord; error?: string };
      if (!res.ok || !json.ok || !json.card) {
        pushToast(json.error || 'Failed to update card controls', 'error');
        return;
      }
      pushToast(isSw ? 'Mipangilio ya kadi imehifadhiwa' : 'Card settings updated', 'success');
      await onRefreshWorkspace();
    } catch {
      pushToast('Failed to update card controls', 'error');
    } finally {
      setSavingControls(false);
    }
  };

  const handleConfirmDeleteCard = async () => {
    if (!deleteTargetCard || !walletAddress) return;
    setDeletingCard(true);
    try {
      const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(
        `/api/cards/safewallet/${encodeURIComponent(deleteTargetCard.id)}`,
        {
          method: 'DELETE',
          headers: authHeaders,
          body: JSON.stringify({
            walletAddress,
            confirmDelete: true,
          }),
        }
      );
      const json = (await res.json()) as {
        ok?: boolean;
        deletedLast4?: string;
        transferredBalanceUsd?: number;
        targetCardLast4?: string | null;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        pushToast(
          json.error || (isSw ? 'Imeshindikana kufuta kadi' : 'Could not delete card'),
          'error'
        );
        return;
      }

      // Remove cloud snapshot & global cardDirectory routing entry from Firestore if signed into Google Cloud Sync
      if (cloudUser && cloudUser.emailVerified) {
        try {
          await deleteSafeWalletCardFromFirestore(
            cloudUser,
            deleteTargetCard.id,
            deleteTargetCard.displayPan
          );
        } catch {
          // Structured error already logged; server deletion succeeded
        }
      }

      // Also prune deleted card from local backup so it is never resurrected
      try {
        const legacyKey = `safewallet_cards_backup_v1_${walletAddress.toLowerCase()}`;
        const storageKey = `safewallet_cards_backup_v2_${walletAddress.toLowerCase()}`;
        window.localStorage.removeItem(legacyKey);
        const remaining = nativeCards.filter((c) => c.id !== deleteTargetCard.id);
        window.localStorage.setItem(storageKey, JSON.stringify(remaining));
      } catch {
        // ignore
      }

      const movedUsd = Number(json.transferredBalanceUsd || 0);
      const targetLast4 = json.targetCardLast4;
      pushToast(
        movedUsd > 0 && targetLast4
          ? isSw
            ? `Kadi SW88 •••• ${deleteTargetCard.last4} imefutwa. Salio la $${movedUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} limehamishiwa SW88 •••• ${targetLast4}.`
            : `Card SW88 •••• ${deleteTargetCard.last4} deleted. $${movedUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} swept to SW88 •••• ${targetLast4}.`
          : isSw
          ? `Kadi SW88 •••• ${deleteTargetCard.last4} imefutwa kabisa.`
          : `Card SW88 •••• ${deleteTargetCard.last4} permanently deleted.`,
        'success'
      );

      setDeleteTargetCard(null);
      setShowControls(false);
      setFlipped(false);
      setRevealed(false);
      await onRefreshWorkspace();
    } catch {
      pushToast(
        isSw ? 'Hitilafu ya mtandao wakati wa kufuta kadi' : 'Network error deleting card',
        'error'
      );
    } finally {
      setDeletingCard(false);
    }
  };

  const handleDepositAnyCoin = async () => {
    if (!selectedCard || !walletAddress) return;
    if (activeWallet.type === 'watchOnly') {
      pushToast(
        isSw
          ? 'Watch-only wallet haiwezi kusaini muamala on-chain'
          : 'Watch-only wallets cannot sign on-chain transactions',
        'error'
      );
      return;
    }
    if (!config?.adminFeeWallet) {
      pushToast('Configure CARD_ADMIN_FEE_WALLET or AHRAXHY_TREASURY_ADDRESS first', 'error');
      return;
    }
    if (parsedDepositCoinAmt <= 0 || depositGrossUsd < 1) {
      pushToast(
        isSw ? 'Kiasi cha chini ni thamani ya $1.00 USD' : 'Minimum deposit value is $1.00 USD',
        'error'
      );
      return;
    }
    if (depositCoinBalance < parsedDepositCoinAmt) {
      const heldInBroker = brokerHoldings.find((h) => h.tokenId === selectedDepositCoin.tokenId);
      if (heldInBroker && heldInBroker.amount > 0) {
        pushToast(
          isSw
            ? `Una ${heldInBroker.amount.toFixed(6)} ${selectedDepositCoin.symbol} kwenye Card Broker Holdings (sio on-chain). Bonyeza "Sell" kubadilisha kuwa USD kwenye kadi yako.`
            : `You hold ${heldInBroker.amount.toFixed(6)} ${selectedDepositCoin.symbol} in Card Broker Holdings (not on-chain wallet). Use Trade -> Sell to convert it back to Card USD.`,
          'info'
        );
      } else {
        pushToast(
          `Insufficient ${selectedDepositCoin.symbol} on ${selectedDepositCoin.chainLabel}. Available: ${depositCoinBalance.toFixed(6)}.`,
          'error'
        );
      }
      return;
    }

    setDepositBusy(true);
    setDepositStatus(
      isSw
        ? `Hatua 1/2: Inatuma ${parsedDepositCoinAmt} ${selectedDepositCoin.symbol} on-chain...`
        : `Step 1/2: Sending ${parsedDepositCoinAmt} ${selectedDepositCoin.symbol} on-chain...`
    );
    try {
      const sendRes = await sendCrypto({
        tokenId: selectedDepositCoin.tokenId,
        toAddress: config.adminFeeWallet,
        amount: parsedDepositCoinAmt,
        note: `SafeWallet USD Card Deposit (${selectedDepositCoin.symbol} -> USD) · •••• ${selectedCard.last4}`,
      });
      if (!sendRes.ok || !sendRes.txHash) {
        throw new Error(sendRes.error || 'On-chain deposit transfer rejected');
      }

      setDepositStatus(
        isSw
          ? 'Hatua 2/2: Inathibitisha blockchain & kubadili kwenda USD ($)...'
          : 'Step 2/2: Verifying blockchain receipt & converting to USD ($)...'
      );
      const verifyHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const verifyRes = await fetch('/api/cards/safewallet/deposit-verify', {
        method: 'POST',
        headers: verifyHeaders,
        body: JSON.stringify({
          walletAddress,
          cardId: selectedCard.id,
          tokenId: selectedDepositCoin.tokenId,
          txHash: sendRes.txHash,
        }),
      });
      const verifyJson = (await verifyRes.json()) as {
        ok?: boolean;
        settlement?: CardFundingSettlement;
        error?: string;
      };
      if (!verifyRes.ok || !verifyJson.ok || !verifyJson.settlement) {
        throw new Error(verifyJson.error || 'Deposit verification failed');
      }
      pushToast(
        isSw
          ? `+$${verifyJson.settlement.netCreditedUsd.toFixed(2)} USD imeongezwa kwenye SafeWallet Card yako!`
          : `+$${verifyJson.settlement.netCreditedUsd.toFixed(2)} USD credited to your SafeWallet Card!`,
        'success'
      );
      refreshLive();
      await onRefreshWorkspace();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Coin deposit failed', 'error');
    } finally {
      setDepositBusy(false);
      setDepositStatus(null);
    }
  };

  const handleBuyCoinWithCard = async () => {
    if (!selectedCard || !walletAddress) return;
    const isVipCard = isVipUnlimitedTier || Boolean(selectedCard.isPermanentTreasury);
    if (isVipCard ? parsedBuyUsd <= 0 : parsedBuyUsd < 1) {
      pushToast(
        isVipCard
          ? isSw
            ? 'Weka kiasi cha USD zaidi ya 0'
            : 'Enter a USD amount greater than 0'
          : isSw
          ? 'Kiasi cha chini kununua (Starter) ni $1.00 USD'
          : 'Minimum buy amount for Starter is $1.00 USD',
        'error'
      );
      return;
    }
    if (selectedCard.balanceUsd < parsedBuyUsd) {
      pushToast(
        isSw
          ? `Salio la USD kwenye kadi ($${selectedCard.balanceUsd.toFixed(2)}) halitoshi.`
          : `Insufficient Card USD balance ($${selectedCard.balanceUsd.toFixed(2)} available).`,
        'error'
      );
      return;
    }
    setTradeBusy(true);
    try {
      const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/cards/safewallet/buy-coin', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          walletAddress,
          cardId: selectedCard.id,
          tokenId: selectedBuyCoin.tokenId,
          spendUsd: parsedBuyUsd,
          destinationAddress: selectedBuyCoinAddress,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        card?: VirtualCardRecord;
        trade?: BrokerCoinTradeRecord;
        brokerHoldings?: BrokerCoinHolding[];
        onChainSettled?: boolean;
        onChainTxHash?: string | null;
        explorerUrl?: string | null;
        onChainSettlementNote?: string | null;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.trade) {
        pushToast(json.error || 'Coin purchase failed', 'error');
        return;
      }

      // Instant 0ms update of real wallet coin balance + official coin transaction receipt (with live BscScan/Explorer txHash if settled on-chain)
      const receiptTx = recordBrokerCoinTrade({
        side: 'buy',
        tokenId: json.trade.tokenId,
        tokenSymbol: json.trade.tokenSymbol,
        chainId: json.trade.chainId || selectedBuyCoin.chainId,
        coinAmount: json.trade.coinAmount,
        grossUsd: json.trade.grossUsd,
        brokerFeeUsd: json.trade.brokerFeeUsd,
        brokerFeePct: json.trade.brokerFeePct,
        cardLast4: json.trade.cardLast4,
        destinationAddress: json.trade.destinationAddress || selectedBuyCoinAddress,
        receiptRef: json.trade.receiptRef || json.trade.id,
        onChainTxHash: json.onChainTxHash || json.trade.onChainTxHash || null,
        onChainSettled: Boolean(json.onChainSettled || json.trade.onChainSettled),
        timestamp: json.trade.createdAt,
        updatedHoldings: json.brokerHoldings,
      });
      setLastTradeReceipt(receiptTx);

      // Instant 0ms card balance & holdings update (no loading flicker)
      onInstantTradeApplied?.({
        card: json.card,
        trade: json.trade,
        brokerHoldings: json.brokerHoldings,
      });

      // Immediately persist confirmed post-trade balance to Firestore across all deployments
      if (cloudUser && cloudUser.emailVerified && subscription && json.card) {
        const updatedNativeCards = nativeCards.map((c) => (c.id === json.card!.id ? json.card! : c));
        void syncSafeWalletCardsToFirestore({
          user: cloudUser,
          walletAddress,
          subscription,
          nativeCards: updatedNativeCards,
          withdrawals,
          force: true,
          allowZeroBalanceOverwrite: true,
          preserveExistingWalletAddress: cloudVaultStatus === 'mismatch_needs_original',
        }).catch(() => undefined);
      }

      if (json.onChainSettled && json.onChainTxHash) {
        pushToast(
          isSw
            ? `+${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} IMETUMWA ON-CHAIN! BscScan/Explorer TX: ${json.onChainTxHash.slice(0, 14)}...`
            : `+${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} SETTLED ON-CHAIN! TX: ${json.onChainTxHash.slice(0, 14)}...`,
          'success'
        );
        void refreshLive();
      } else {
        pushToast(
          isSw
            ? `+${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} imeingia kwenye Vault! Tumia "Push On-Chain" mara Treasury ikijazwa coin halisi.`
            : `+${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} credited to Vault! Use "Push On-Chain" once Treasury is funded.`,
          'success'
        );
      }

      // Silent background sync — never blocks user
      void onRefreshWorkspace();
    } catch {
      pushToast('Network error purchasing coin', 'error');
    } finally {
      setTradeBusy(false);
    }
  };

  const handleSellCoinToCard = async () => {
    if (!selectedCard || !selectedSellHolding || !walletAddress) return;
    if (parsedSellAmt <= 0 || parsedSellAmt > selectedSellHolding.amount + 0.0000001) {
      pushToast(isSw ? 'Kiasi cha coin si sahihi' : 'Enter a valid coin amount to sell', 'error');
      return;
    }
    const sellCatalogCoin = BROKER_BUYABLE_COINS.find(
      (c) => c.tokenId === selectedSellHolding.tokenId
    );
    const sellChainId = sellCatalogCoin?.chainId || selectedSellHolding.chainId || 'ethereum';
    const sellCoinAddress = activeWallet.addresses[sellChainId] || walletAddress;

    setTradeBusy(true);
    try {
      const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/cards/safewallet/sell-coin', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          walletAddress,
          cardId: selectedCard.id,
          tokenId: selectedSellHolding.tokenId,
          coinAmount: parsedSellAmt,
          destinationAddress: sellCoinAddress,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        card?: VirtualCardRecord;
        trade?: BrokerCoinTradeRecord;
        brokerHoldings?: BrokerCoinHolding[];
        error?: string;
      };
      if (!res.ok || !json.ok || !json.trade) {
        pushToast(json.error || 'Coin sell failed', 'error');
        return;
      }

      const receiptTx = recordBrokerCoinTrade({
        side: 'sell',
        tokenId: json.trade.tokenId,
        tokenSymbol: json.trade.tokenSymbol,
        chainId: json.trade.chainId || sellChainId,
        coinAmount: json.trade.coinAmount,
        grossUsd: json.trade.grossUsd,
        brokerFeeUsd: json.trade.brokerFeeUsd,
        brokerFeePct: json.trade.brokerFeePct,
        cardLast4: json.trade.cardLast4,
        destinationAddress: json.trade.destinationAddress || sellCoinAddress,
        receiptRef: json.trade.receiptRef || json.trade.id,
        timestamp: json.trade.createdAt,
        updatedHoldings: json.brokerHoldings,
      });
      setLastTradeReceipt(receiptTx);

      onInstantTradeApplied?.({
        card: json.card,
        trade: json.trade,
        brokerHoldings: json.brokerHoldings,
      });

      if (cloudUser && cloudUser.emailVerified && subscription && json.card) {
        const updatedNativeCards = nativeCards.map((c) => (c.id === json.card!.id ? json.card! : c));
        void syncSafeWalletCardsToFirestore({
          user: cloudUser,
          walletAddress,
          subscription,
          nativeCards: updatedNativeCards,
          withdrawals,
          force: true,
          preserveExistingWalletAddress: cloudVaultStatus === 'mismatch_needs_original',
        }).catch(() => undefined);
      }

      pushToast(
        isSw
          ? `Umeuza ${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} -> +$${json.trade.netUsd.toFixed(2)} USD kwenye kadi`
          : `Sold ${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} -> +$${json.trade.netUsd.toFixed(2)} USD to card`,
        'success'
      );

      void onRefreshWorkspace();
    } catch {
      pushToast('Network error selling coin', 'error');
    } finally {
      setTradeBusy(false);
    }
  };

  const handleCardToCardTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCard || !walletAddress) return;
    const isVipCard = isVipUnlimitedTier || Boolean(selectedCard.isPermanentTreasury);
    if (isVipCard ? parsedTransferUsd <= 0 : parsedTransferUsd < 1) {
      pushToast(
        isVipCard
          ? isSw
            ? 'Weka kiasi cha kutuma zaidi ya $0'
            : 'Enter a transfer amount greater than $0'
          : 'Minimum transfer for Starter is $1.00 USD',
        'error'
      );
      return;
    }
    setTransferBusy(true);
    try {
      let firebaseIdToken: string | undefined;
      if (cloudUser && cloudUser.emailVerified) {
        try {
          firebaseIdToken = await cloudUser.getIdToken();
        } catch {
          // proceed without token if refresh fails
        }
      }

      const res = await fetch('/api/cards/safewallet/transfer', {
        method: 'POST',
        headers: firebaseIdToken
          ? { 'Content-Type': 'application/json', Authorization: `Bearer ${firebaseIdToken}` }
          : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress,
          fromCardId: selectedCard.id,
          toCardNumber: transferToPan.trim(),
          amountUsd: parsedTransferUsd,
          note: transferNote.trim() || undefined,
          firebaseIdToken,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        code?: string;
        transfer?: SafeWalletCardTransferRecord;
        recipientUid?: string | null;
        toCardNumber?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.transfer) {
        if (json.code === 'CLOUD_SYNC_REQUIRED') {
          pushToast(
            isSw
              ? 'Kadi ipo kwenye toleo/kifaa kingine. Bonyeza "Google Cloud Sync" hapo juu ili kuitambua kadi hiyo moja kwa moja.'
              : 'Card lives on another version/device. Tap "Google Cloud Sync" above to resolve global cards automatically.',
            'info'
          );
          return;
        }
        pushToast(json.error || 'Card transfer failed', 'error');
        return;
      }

      // Write immutable cross-version transfer receipt to Firestore so the recipient gets credited on ANY app version/device
      if (cloudUser && cloudUser.emailVerified && json.recipientUid && json.toCardNumber) {
        try {
          await recordCloudCardTransfer({
            user: cloudUser,
            transferId: json.transfer.id,
            toUid: json.recipientUid,
            fromWallet: json.transfer.fromWallet,
            toWallet: json.transfer.toWallet,
            fromCardId: json.transfer.fromCardId,
            fromCardLast4: json.transfer.fromCardLast4,
            toCardId: json.transfer.toCardId,
            toCardNumber: json.toCardNumber,
            toCardLast4: json.transfer.toCardLast4,
            grossUsd: json.transfer.grossUsd,
            brokerFeePct: json.transfer.brokerFeePct,
            brokerFeeUsd: json.transfer.brokerFeeUsd,
            netReceivedUsd: json.transfer.netReceivedUsd,
            note: json.transfer.note,
          });
        } catch {
          // Local transfer already succeeded; cloud receipt log captured
        }
      }

      setTransferToPan('');
      setTransferNote('');
      pushToast(
        isSw
          ? `Umetuma $${json.transfer.netReceivedUsd.toFixed(2)} USD kwenda ${json.transfer.toCardNumberMasked}`
          : `Sent $${json.transfer.netReceivedUsd.toFixed(2)} USD to ${json.transfer.toCardNumberMasked}`,
        'success'
      );
      await onRefreshWorkspace();
    } catch {
      pushToast('Network error during USD card transfer', 'error');
    } finally {
      setTransferBusy(false);
    }
  };

  const nativeSettlements = useMemo(
    () => settlements.filter((s) => s.issuerSyncStatus === 'safewallet_usd_credited'),
    [settlements]
  );

  const explorerTxUrl = (chainId: string, hash: string) => {
    const found = CARD_DEPOSIT_COINS.find((c) => c.chainId === chainId);
    return `${found?.explorerTxPrefix || 'https://arbiscan.io/tx/'}${hash}`;
  };

  const totalVaultUsd = useMemo(() => {
    return brokerHoldings.reduce((sum, h) => {
      const px =
        h.symbol === 'USDC' || h.symbol === 'USDT'
          ? 1
          : tokenMetaMap[h.tokenId]?.priceUsd || h.avgCostUsd;
      return sum + h.amount * px;
    }, 0);
  }, [brokerHoldings, tokenMetaMap]);

  return (
    <div className="space-y-6">
      {/* ACTIVE PLAN STATUS, FIREBASE CLOUD SYNC & FOUNDER ADMIN PREMIUM BAR */}
      <div className="p-4 sm:px-5 rounded-2xl bg-gradient-to-r from-[#140F24] via-[#1C1433] to-[#110C1E] border border-amber-400/35 text-amber-50 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-400/15 border border-amber-300/35 flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5 text-amber-300" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-base font-bold text-white">
                {currentPlan.name}
              </span>
              <span
                className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded-md ${
                  activeTier === 'premium_vip'
                    ? 'bg-amber-400 text-[#140F24]'
                    : activeTier === 'pro_vip'
                    ? 'bg-emerald-400/20 text-emerald-300 border border-emerald-400/30'
                    : 'bg-white/10 text-amber-200'
                }`}
              >
                {subscription?.isAdminFounder
                  ? isSw
                    ? 'ADMIN FOUNDER · PREMIUM VIP'
                    : 'ADMIN FOUNDER · PERMANENT VIP'
                  : activeTier === 'starter'
                  ? isSw
                    ? 'BURE ($0)'
                    : 'FREE ($0)'
                  : subscription?.billingCycle === 'yearly'
                  ? 'VIP YEARLY'
                  : 'VIP MONTHLY'}
              </span>
            </div>
            <div className="text-[11px] text-amber-100/75 mt-0.5">
              {isSw
                ? `Kadi ${nativeCards.length}/${currentPlan.maxCards} · ${
                    isVipUnlimitedTier
                      ? 'VIP Bila Kikomo (Hakuna Min/Max)'
                      : `Kikomo $${currentPlan.dailyLimitUsd.toLocaleString()}/siku`
                  } · Makato ${currentPlan.standardFeePct.toFixed(1)}%–${currentPlan.whaleMaxFeePct.toFixed(1)}% MAX`
                : `Cards ${nativeCards.length}/${currentPlan.maxCards} · ${
                    isVipUnlimitedTier
                      ? 'VIP Unlimited (No Min / No Max)'
                      : `Limit $${currentPlan.dailyLimitUsd.toLocaleString()}/day`
                  } · Broker Fee ${currentPlan.standardFeePct.toFixed(1)}%–${currentPlan.whaleMaxFeePct.toFixed(1)}% MAX`}
              {subscription?.expiresAt && !subscription.isAdminFounder
                ? ` · Exp ${new Date(subscription.expiresAt).toLocaleDateString()}`
                : ''}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!subscription?.isAdminFounder && (isFounderGoogle || isTreasuryWallet) && (
            <button
              type="button"
              disabled={adminActivating}
              onClick={handleActivateAdminPremium}
              className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F2D57B] to-[#C89B2B] text-[#140F24] text-xs font-bold inline-flex items-center gap-1.5 shadow-md disabled:opacity-50"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>
                {adminActivating
                  ? isSw
                    ? 'Inawasha Admin VIP...'
                    : 'Activating Admin VIP...'
                  : isSw
                  ? 'Washa Admin Premium VIP'
                  : 'Activate Admin Premium VIP'}
              </span>
            </button>
          )}

          {activeTier !== 'premium_vip' && (
            <button
              type="button"
              onClick={scrollToPlans}
              className="h-9 px-3.5 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/40 text-amber-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{isSw ? 'Pandisha VIP' : 'Upgrade VIP'}</span>
            </button>
          )}

          {cloudUser ? (
            <div className="flex items-center gap-2 h-9 px-3 rounded-xl bg-white/8 border border-white/15 text-xs">
              <Cloud className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="truncate max-w-[160px] text-amber-50 font-medium">
                {cloudUser.email}
              </span>
              <span className="text-[10px] font-mono text-emerald-300">
                {cloudSyncing ? 'Syncing' : cloudSyncedAt ? 'Cloud OK' : 'Cloud'}
              </span>
              <button
                type="button"
                onClick={() => signOutGoogleCloud()}
                title="Sign out Cloud Sync"
                className="p-1 rounded-md hover:bg-white/10 text-amber-200/75 hover:text-white"
              >
                <LogOut className="w-3 h-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={cloudAuthBusy}
              onClick={handleGoogleCloudSignIn}
              className="h-9 px-3.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Cloud className="w-3.5 h-3.5 text-amber-300" />
              <span>
                {cloudAuthBusy
                  ? isSw
                    ? 'Inaunganisha...'
                    : 'Connecting...'
                  : isSw
                  ? 'Firebase Cloud / Admin Login'
                  : 'Firebase Cloud / Admin Login'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* PRE-ISSUANCE ROYAL GUIDE & BRIEFING (MATCHES AHRAXHY BOT PRO OVERVIEW) */}
      <div className="rounded-2xl overflow-hidden border border-amber-400/35 bg-white dark:bg-[#110E1B] shadow-[0_18px_40px_-28px_rgba(24,18,43,0.45)]">
        {/* Royal Hero Header */}
        <div className="bg-gradient-to-br from-[#140F24] via-[#1D1436] to-[#0D0A18] p-5 sm:p-6 text-amber-50">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1.5 max-w-3xl">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300">
                <Crown className="w-3.5 h-3.5" />
                <span>
                  {isSw
                    ? 'Mwongozo wa SafeWallet USD Broker Card · Bure ($0)'
                    : 'SafeWallet USD Broker Card Guide · Free ($0)'}
                </span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-bold royal-text-gold">
                {isSw
                  ? 'Inahusiana na Nini? Kazi Zake & Faida Kabla ya Kutengeneza Kadi'
                  : 'What It Is, What It Does & Key Benefits Before Creating Your Card'}
              </h2>
              <p className="text-xs sm:text-sm text-amber-100/80 leading-relaxed">
                {isSw
                  ? 'SafeWallet USD Broker Card (SW88) ni kadi ya kidijitali ya Dola ya mfumo wa SafeWallet inayofanya kazi kama Broker wako binafsi bila kutegemea benki wala mtoa huduma wa nje. Ukituma coin yoyote halisi on-chain, inageuzwa na kusoma kama Dola ($) — kisha unaweza kuitumia kununua au kuuza coin yoyote ndani ya SafeWallet au kutuma Dola papo hapo.'
                  : 'SafeWallet USD Broker Card (SW88) is SafeWallet’s built-in, zero-dependency USD dollar account card that works as your instant crypto-to-USD broker. Deposit any supported coin on-chain and it automatically reads as a stable USD ($) balance — ready to buy or sell any coin inside SafeWallet or send USD card-to-card instantly.'}
              </p>
            </div>

            {nativeCards.length > 0 && (
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                className="self-start px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-amber-300/25 text-xs font-semibold text-amber-200 inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <span>
                  {showGuide
                    ? isSw
                      ? 'Ficha Maelezo'
                      : 'Hide Guide'
                    : isSw
                    ? 'Soma Maelezo Yote'
                    : 'Read Full Guide'}
                </span>
                {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>
        </div>

        {/* 3 Structured Explanation Boxes (Functions / Benefits / How It Works & Scope) */}
        {(showGuide || nativeCards.length === 0) && (
          <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-3 gap-4 bg-[#FAF8F4] dark:bg-[#0C0915]">
            {/* Box 1: Kazi Zake Kuu (What It Does) */}
            <div className="p-4 rounded-xl bg-white dark:bg-[#141022] border border-amber-900/12 dark:border-amber-400/15 space-y-2.5">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                {isSw ? '1. Kazi Zake Kuu' : '1. Core Functions'}
              </div>
              <div className="font-display text-base font-bold text-[#18122B] dark:text-white">
                {isSw ? 'Kadi Hii Inafanya Kazi Gani?' : 'What Does This Card Do?'}
              </div>
              <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-snug">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Pokea Coin Yoyote → Soma Kama Dola ($): Weka ETH, BNB, POL, AVAX, USDC, USDT, ARB, LINK, UNI, AAVE au CAKE on-chain na salio lisome kwa USD.'
                      : 'Receive Any Coin as USD ($): Deposit ETH, BNB, POL, AVAX, USDC, USDT, ARB, LINK, UNI, AAVE, or CAKE on-chain and hold it as a live USD dollar balance.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Nunua Coin Yoyote Ndani ya Mfumo: Tumia salio la Dola la kadi kununua BTC, ETH, SOL, BNB, TON, TRX, XRP, DOGE, USDC/USDT na zingine papo hapo.'
                      : 'Buy Any Coin Inside SafeWallet: Spend your card’s USD balance to buy BTC, ETH, SOL, BNB, TON, TRX, XRP, DOGE, USDC/USDT and more at live market rates.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Uza Coin Kurudisha Dola ($): Uza coin zako za Broker Vault muda wowote na Dola zirudi moja kwa moja kwenye kadi.'
                      : 'Sell Coins Back to Card USD: Liquidate coins in your Broker Vault anytime and credit USD straight back to your card.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Tuma USD Kadi-kwa-Kadi (SW88 → SW88): Tuma Dola papo hapo kwa mtumiaji mwingine wa SafeWallet bila gas fee ya blockchain.'
                      : 'Instant Card-to-Card USD Transfers: Send USD directly to any SW88 SafeWallet card number inside the app with zero gas fees.'}
                  </span>
                </li>
              </ul>
            </div>

            {/* Box 2: Faida Zake Kwako (Benefits) */}
            <div className="p-4 rounded-xl bg-white dark:bg-[#141022] border border-amber-900/12 dark:border-amber-400/15 space-y-2.5">
              <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                {isSw ? '2. Faida Zake Kwako' : '2. Key Benefits'}
              </div>
              <div className="font-display text-base font-bold text-[#18122B] dark:text-white">
                {isSw ? 'Kwanini Utumie Kadi Hii?' : 'Why Use SafeWallet USD Card?'}
              </div>
              <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-snug">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Bure 100% Kutengeneza ($0): Hakuna gharama ya kufungua kadi wala ada ya kila mwezi (hadi kadi 5 bure kwa kila wallet).'
                      : '100% Free to Issue ($0): Zero card creation cost and zero monthly maintenance fee (up to 5 free cards per wallet).'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Hulinda Thamani Kama Dola ($): Mara tu coin inapoingia, salio linakaa kwa Dola ($) — hulindiwa dhidi ya soko la crypto kushuka.'
                      : 'Locks Value in USD Dollars: Once deposited, your value stays denominated in USD ($) so market dips do not erode your balance.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Hakuna Utegemezi wa Nje (24/7): Haitegemei benki wala kampuni ya nje; inathibitisha blockchain halisi na kutoa kadi papo hapo.'
                      : 'Zero External Dependency (24/7): No third-party bank delays or rejections — backed by real on-chain verification and live server pricing.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    {isSw
                      ? 'Udhibiti Kamili & Makato Wazi (Max 5%): Freeze/Unfreeze, weka mipaka ya siku/mwezi; makato ni 2.0% (<$1k), 3.5% ($1k–$4.9k), na mwisho 5.0% MAX ($5k+).'
                      : 'Full Card Control & 5.0% Max Fee Cap: Instant Freeze/Unfreeze & spend limits; transparent tiered fees of 2.0% (<$1k), 3.5% ($1k–$4.9k), capped at 5.0% MAX ($5k+).'}
                  </span>
                </li>
              </ul>
            </div>

            {/* Box 3: Hatua 3 & Uwazi wa Matumizi (How It Works & Scope) */}
            <div className="p-4 rounded-xl bg-white dark:bg-[#141022] border border-amber-900/12 dark:border-amber-400/15 flex flex-col justify-between gap-3">
              <div className="space-y-2.5">
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">
                  {isSw ? '3. Jinsi ya Kuanza (Hatua 3)' : '3. How It Works (3 Steps)'}
                </div>
                <div className="font-display text-base font-bold text-[#18122B] dark:text-white">
                  {isSw ? 'Anza Ndani ya Sekunde 30' : 'Get Started in 30 Seconds'}
                </div>
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-snug">
                  <li className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>
                      {isSw
                        ? 'Andika jina lako, chagua muonekano wa kadi, na ubonyeze "Tengeneza SafeWallet USD Card — BURE ($0)".'
                        : 'Enter your cardholder name, pick your luxury finish, and click "Generate SafeWallet USD Card — Free ($0)".'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>
                      {isSw
                        ? 'Tumia sehemu ya "Weka Coin" kutuma coin yoyote kutoka kwenye wallet yako iingie kama salio la USD ($).'
                        : 'Use "Deposit Coin" to send any supported coin on-chain and credit your card with a live USD ($) balance.'}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>
                      {isSw
                        ? 'Nunua au uza coin yoyote kwenye "Nunua / Uza" au tuma Dola kwenda kadi nyingine ya SW88.'
                        : 'Buy or sell any coin under "Buy / Sell" or send USD instantly to another SW88 card.'}
                    </span>
                  </li>
                </ol>
              </div>

              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2 leading-snug">
                <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {isSw
                    ? 'Muhimu: Kadi ya SW88 ni ya ndani ya mfumo wa SafeWallet (Crypto ↔ USD Broker & Card-to-Card). Kwa malipo ya Visa/Mastercard ya nje, unganisha API ya benki (Stripe Issuing, Maplerad, Bridgecard au Rain) kwenye tab ya "Issuers" hapo juu.'
                    : 'Scope Note: SW88 cards operate inside the SafeWallet ecosystem (Crypto ↔ USD Broker & Card-to-Card USD). For external global Visa/Mastercard checkouts, connect a licensed issuer (Stripe Issuing, Maplerad, Bridgecard, or Rain) under the "Issuers" tab above.'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT 7 COLS: FOCAL SAFEWALLET USD CARD STAGE + CONTROLS + FREE GENERATOR */}
        <div className="xl:col-span-7 space-y-6">
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw ? 'SafeWallet USD Broker Card (Bure · $0)' : 'SafeWallet USD Broker Card (Free · $0)'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSw
                    ? 'Haitaji mtoa huduma wa nje — inapokea coin yoyote on-chain na kuisoma kama Dola ($), na kununua coin yoyote kwenye mfumo.'
                    : 'Zero external issuer dependency — deposit any on-chain coin as USD dollars ($), buy/sell any coin in SafeWallet, or transfer USD card-to-card.'}
                </p>
              </div>
              {nativeCards.length > 0 && nativeCards.length < currentPlan.maxCards && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm((v) => !v)}
                  className="h-9 px-3.5 rounded-xl bg-[#18122B] dark:bg-amber-400 text-amber-200 dark:text-[#120E1E] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    {showCreateForm
                      ? isSw
                        ? 'Rudi Kwenye Kadi'
                        : 'Back to Card'
                      : isSw
                      ? `Tengeneza Kadi (${nativeCards.length}/${currentPlan.maxCards})`
                      : `New Card (${nativeCards.length}/${currentPlan.maxCards})`}
                  </span>
                </button>
              )}
              {nativeCards.length >= currentPlan.maxCards && activeTier !== 'premium_vip' && (
                <button
                  type="button"
                  onClick={scrollToPlans}
                  className="h-9 px-3.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>
                    {isSw
                      ? `Kikomo cha Kadi (${nativeCards.length}/${currentPlan.maxCards}) · Pandisha VIP`
                      : `Card Limit (${nativeCards.length}/${currentPlan.maxCards}) · Upgrade VIP`}
                  </span>
                </button>
              )}
            </div>

            {/* Multi-card switcher when user owns >1 SafeWallet USD cards */}
            {nativeCards.length > 1 && !showCreateForm && (
              <div className="flex flex-wrap gap-2">
                {nativeCards.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedCardId(c.id);
                      setFlipped(false);
                    }}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                      selectedCard?.id === c.id
                        ? 'border-amber-500 bg-amber-500/10 text-[#18122B] dark:text-amber-200'
                        : 'border-amber-900/12 dark:border-amber-400/15 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="font-mono">SW88 •••• {c.last4}</span>
                    <span className="ml-2 font-mono text-emerald-700 dark:text-emerald-400">
                      ${c.balanceUsd.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Focal Card Canvas + Side Finish / Limits */}
            <div className="flex flex-col md:flex-row items-start md:items-center gap-6">
              <div className="w-full max-w-[460px]">
                <SafeWalletUsdCardCanvas
                  card={showCreateForm ? null : selectedCard}
                  previewName={newName}
                  previewTheme={newTheme}
                  planTier={activeTier}
                  revealed={revealed}
                  flipped={flipped}
                  copiedField={copiedField}
                  onCopyPan={
                    selectedCard
                      ? () => copyValue('sw_pan', selectedCard.displayPan)
                      : undefined
                  }
                  onCopyPin={
                    selectedCard ? () => copyValue('sw_pin', selectedCard.cvv) : undefined
                  }
                />

                {selectedCard && !showCreateForm && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setRevealed((v) => !v)}
                      className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-amber-100 inline-flex items-center gap-1.5"
                    >
                      {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{revealed ? (isSw ? 'Ficha Namba' : 'Hide Details') : isSw ? 'Onyesha Namba & PIN' : 'Reveal Number & PIN'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlipped((v) => !v)}
                      className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-amber-100 inline-flex items-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{flipped ? (isSw ? 'Mbele' : 'Front') : isSw ? 'Geuza (PIN)' : 'Flip (PIN)'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingControls}
                      onClick={() => handleUpdateControls({ frozen: !selectedCard.frozen })}
                      className={`h-9 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 ${
                        selectedCard.frozen
                          ? 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                          : 'border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-[#18122B] dark:text-amber-100'
                      }`}
                    >
                      {selectedCard.frozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      <span>{selectedCard.frozen ? (isSw ? 'Fungua Kadi' : 'Unfreeze') : isSw ? 'Simamisha Kadi' : 'Freeze'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowControls((v) => !v)}
                      className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1.5"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>{isSw ? 'Mipaka' : 'Limits'}</span>
                    </button>
                    {selectedCard.isPermanentTreasury || selectedCard.id === 'swadmin_treasury_permanent' ? (
                      <span className="h-9 px-3.5 rounded-xl border border-amber-500/40 bg-amber-500/12 text-xs font-semibold text-amber-800 dark:text-amber-300 inline-flex items-center gap-1.5">
                        <Crown className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Treasury ya Kudumu (Haifutwi)' : 'Permanent Treasury (Locked)'}</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeleteTargetCard(selectedCard)}
                        className="h-9 px-3.5 rounded-xl border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-semibold text-rose-700 dark:text-rose-300 inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Futa Kadi' : 'Delete Card'}</span>
                      </button>
                    )}
                  </div>
                )}

                {selectedCard &&
                  !showCreateForm &&
                  (selectedCard.isPermanentTreasury ||
                    selectedCard.id === 'swadmin_treasury_permanent') && (
                    <div className="mt-3 p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/8 dark:bg-amber-500/10 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-amber-900 dark:text-amber-200 inline-flex items-center gap-1.5">
                          <Crown className="w-3.5 h-3.5 text-amber-500" />
                          <span>
                            {isSw
                              ? 'Kadi Rasmi ya Hazina ya Mfumo (System Treasury Vault)'
                              : 'Official System Treasury Vault (Fees & Profits)'}
                          </span>
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        {isSw
                          ? 'Ada zote halisi za mfumo (deposit, trade, transfer, withdrawal, VIP & partner fees) zinaingia moja kwa moja hapa. Kadi hii ni ya kudumu na haiwezi kufutwa.'
                          : 'All verified platform fees and profits (deposit, trade, transfer, withdrawal, VIP & partner fees) route directly here. Permanent & non-deletable.'}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-500/20">
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-amber-800/75 dark:text-amber-300/80 font-semibold">
                            {isSw ? 'Anuani ya Hazina (On-Chain Treasury Address)' : 'On-Chain Treasury Address'}
                          </div>
                          <div className="font-mono text-[11px] text-[#18122B] dark:text-amber-100 truncate">
                            {selectedCard.treasuryOnChainAddress || config?.adminFeeWallet || selectedCard.ownerWallet}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            copyValue(
                              'treasury_addr',
                              selectedCard.treasuryOnChainAddress ||
                                config?.adminFeeWallet ||
                                selectedCard.ownerWallet
                            )
                          }
                          className="h-8 px-2.5 rounded-lg border border-amber-500/35 bg-white/80 dark:bg-[#0D0A18] text-[11px] font-semibold text-amber-800 dark:text-amber-200 inline-flex items-center gap-1 shrink-0"
                        >
                          {copiedField === 'treasury_addr' ? (
                            <Check className="w-3 h-3 text-emerald-500" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{isSw ? 'Nakili' : 'Copy'}</span>
                        </button>
                      </div>
                    </div>
                  )}
              </div>

              {/* Card Finish Selector beside Card */}
              <div className="w-full md:w-44 shrink-0 space-y-2.5 text-xs border-t md:border-t-0 md:border-l border-amber-900/10 dark:border-amber-400/12 pt-4 md:pt-0 md:pl-5">
                <div className="font-semibold text-[#18122B] dark:text-white">
                  {isSw ? 'Chagua Mandhari' : 'Card Finish'}
                </div>
                <div className="space-y-2">
                  {CARD_THEMES.map((t) => {
                    const active = (showCreateForm ? newTheme : selectedCard?.theme || newTheme) === t.id;
                    const locked = !currentPlan.allowedThemes.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          if (locked) {
                            pushToast(
                              isSw
                                ? `Muonekano wa ${t.name} unahitaji Pro VIP au Premium Black VIP.`
                                : `${t.name} luxury finish requires Pro VIP or Premium Black VIP.`,
                              'error'
                            );
                            scrollToPlans();
                            return;
                          }
                          if (showCreateForm || !selectedCard) {
                            setNewTheme(t.id);
                          } else {
                            handleUpdateControls({ theme: t.id });
                          }
                        }}
                        className={`w-full p-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'border-amber-500 bg-amber-500/10'
                            : locked
                            ? 'border-amber-900/10 dark:border-amber-400/10 opacity-65'
                            : 'border-amber-900/12 dark:border-amber-400/15 hover:border-amber-500/40'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-md shrink-0 bg-gradient-to-br ${t.fallbackGradient} border border-white/15`}
                          />
                          <span className="font-semibold text-[11px] text-[#18122B] dark:text-slate-200 truncate">
                            {t.name}
                          </span>
                        </div>
                        {locked && <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Free SafeWallet Card Generator Form */}
            {(showCreateForm || !selectedCard) && (
              <form
                onSubmit={handleGenerateFreeCard}
                className="pt-4 border-t border-amber-900/10 dark:border-amber-400/12 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <div className="sm:col-span-3 flex items-center justify-between">
                  <div className="text-xs font-bold text-[#18122B] dark:text-white">
                    {isSw ? 'Tengeneza SafeWallet USD Card Mpya — BURE ($0)' : 'Generate New SafeWallet USD Card — FREE ($0)'}
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    $0 Issuing Fee · Instant SW88 Number
                  </span>
                </div>
                <div className="sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {isSw ? 'Jina Kwenye Kadi' : 'Cardholder Name'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={36}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="YOUR NAME"
                    className="w-full h-10 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {isSw ? 'Kikomo kwa Siku ($)' : 'Daily Limit (USD)'}
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={50000}
                    value={newDailyLimit}
                    onChange={(e) => setNewDailyLimit(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-xs font-semibold text-[#18122B] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    {isSw ? 'Kikomo kwa Mwezi ($)' : 'Monthly Limit (USD)'}
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={250000}
                    value={newMonthlyLimit}
                    onChange={(e) => setNewMonthlyLimit(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-xs font-semibold text-[#18122B] dark:text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    disabled={creating}
                    className="w-full h-11 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F2D57B] to-[#C89B2B] text-[#140F24] font-bold text-sm shadow-md hover:brightness-105 disabled:opacity-50 transition-all"
                  >
                    {creating
                      ? isSw
                        ? 'Inatengeneza Kadi...'
                        : 'Generating SafeWallet Card...'
                      : isSw
                      ? 'Tengeneza SafeWallet USD Card — BURE ($0)'
                      : 'Generate SafeWallet USD Card — Free ($0)'}
                  </button>
                </div>
              </form>
            )}

            {/* Spend Limits Editor */}
            {selectedCard && !showCreateForm && showControls && (
              <div className="pt-4 border-t border-amber-900/10 dark:border-amber-400/12 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Daily Spend Limit (USD)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={50000}
                    value={editDailyLimit}
                    onChange={(e) => setEditDailyLimit(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-xs font-semibold text-[#18122B] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Monthly Spend Limit (USD)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={250000}
                    value={editMonthlyLimit}
                    onChange={(e) => setEditMonthlyLimit(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-xs font-semibold text-[#18122B] dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={savingControls}
                  onClick={() =>
                    handleUpdateControls({
                      dailyLimitUsd: Number(editDailyLimit) || 5000,
                      monthlyLimitUsd: Number(editMonthlyLimit) || 25000,
                    })
                  }
                  className="h-9 rounded-xl bg-[#18122B] dark:bg-amber-400 text-amber-200 dark:text-[#120E1E] text-xs font-bold disabled:opacity-50"
                >
                  {savingControls ? 'Saving...' : 'Save Limits'}
                </button>
              </div>
            )}

            {/* Tiered Broker Fee Transparency Bar (STRICT 5.0% MAX · Plan Discounted) */}
            <div className="pt-4 border-t border-amber-900/10 dark:border-amber-400/12">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <span className="text-xs font-bold text-[#18122B] dark:text-white">
                  {isSw
                    ? `Makato ya Broker (${currentPlan.name} · Kikomo ${currentPlan.whaleMaxFeePct.toFixed(1)}% MAX)`
                    : `Broker Fee Schedule (${currentPlan.name} · Cap ${currentPlan.whaleMaxFeePct.toFixed(1)}% MAX)`}
                </span>
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {config?.adminFeeWallet
                    ? `Treasury · ${shortenAddress(config.adminFeeWallet, 6, 4)}`
                    : 'Set Admin Wallet'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5 text-xs">
                {[
                  {
                    id: 'standard',
                    label: 'Standard',
                    rangeLabel: '$1 – $999',
                    feePct: currentPlan.standardFeePct,
                  },
                  {
                    id: 'mid_large',
                    label: 'Mid-Large',
                    rangeLabel: '$1,000 – $4,999',
                    feePct: currentPlan.midLargeFeePct,
                  },
                  {
                    id: 'whale_max',
                    label: 'Large Cap (MAX)',
                    rangeLabel: '$5,000+',
                    feePct: currentPlan.whaleMaxFeePct,
                  },
                ].map((tier) => (
                  <div
                    key={tier.id}
                    className="p-2.5 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/10 dark:border-amber-400/12"
                  >
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">{tier.label}</div>
                    <div className="font-mono text-sm font-bold text-[#18122B] dark:text-amber-200 tabular-nums">
                      {tier.feePct.toFixed(1)}%
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                      {tier.rangeLabel}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* SAFEWALLET BROKER COIN VAULT (COINS BOUGHT USING CARD USD) */}
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw ? 'Coin Ulizonunua Kwa Kadi Yako (Broker Vault)' : 'Broker Coin Vault (Purchased via Card USD)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSw
                    ? 'Coin zote ulizonunua kwa salio la Dola la SafeWallet Card — unaweza kuziuza kurudisha USD muda wowote.'
                    : 'All coins bought with your SafeWallet USD Card balance — sell back to Card USD anytime at live market rates.'}
                </p>
              </div>
              <div className="text-right">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">Vault Live Value</div>
                <div className="font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  ${totalVaultUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
            </div>

            {brokerHoldings.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-dashed border-amber-900/15 dark:border-amber-400/15 text-center text-xs text-slate-500 dark:text-slate-400">
                {isSw
                  ? 'Bado hujanunua coin kwa kadi yako. Weka coin yoyote kwenye kadi (isome USD), kisha tumia "Buy / Sell Coin" upande wa kulia.'
                  : 'No broker coin holdings yet. Deposit any coin onto your SafeWallet USD Card, then buy BTC, ETH, SOL, BNB, or any coin on the right.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {brokerHoldings.map((h) => {
                  const livePrice =
                    h.symbol === 'USDC' || h.symbol === 'USDT'
                      ? 1
                      : tokenMetaMap[h.tokenId]?.priceUsd || h.avgCostUsd;
                  const liveValueUsd = h.amount * livePrice;
                  const costBasisUsd = h.amount * h.avgCostUsd;
                  const pnlUsd = liveValueUsd - costBasisUsd;
                  return (
                    <div
                      key={h.tokenId}
                      className="p-3.5 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-sm text-[#18122B] dark:text-white">
                            {h.symbol}
                          </span>
                          <span className="text-[11px] text-slate-500 truncate">{h.name}</span>
                        </div>
                        <div className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-300 mt-0.5">
                          {h.amount.toFixed(6)} {h.symbol}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-500">
                          Avg ${h.avgCostUsd.toFixed(h.avgCostUsd < 1 ? 5 : 2)} ·{' '}
                          <span className={pnlUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            {pnlUsd >= 0 ? '+' : ''}${pnlUsd.toFixed(2)}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-1.5">
                        <div className="font-mono text-sm font-bold tabular-nums text-[#18122B] dark:text-white">
                          ${liveValueUsd.toFixed(2)}
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={pushingHoldingId === h.tokenId}
                            onClick={() => void handlePushHoldingOnChain(h)}
                            className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                            title={isSw ? 'Sukuma salio hili on-chain (BscScan/Explorer TX)' : 'Push this balance live on-chain (real Explorer TX)'}
                          >
                            <Zap className="w-3 h-3" />
                            <span>
                              {pushingHoldingId === h.tokenId
                                ? isSw
                                  ? 'Inasukuma...'
                                  : 'Pushing...'
                                : isSw
                                ? 'On-Chain'
                                : 'Push On-Chain'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActionMode('trade');
                              setTradeSide('sell');
                              setSellTokenId(h.tokenId);
                              setSellCoinAmount(String(h.amount));
                            }}
                            className="px-2 py-1 rounded-lg bg-[#18122B] dark:bg-amber-400/20 text-amber-200 text-[11px] font-semibold"
                          >
                            {isSw ? 'Uza' : 'Sell'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActionMode('withdraw');
                              setWithdrawTokenId(h.tokenId);
                              setWithdrawCoinAmount(String(h.amount));
                              const meta = BROKER_BUYABLE_COINS.find((c) => c.tokenId === h.tokenId);
                              if (meta?.withdrawChainId) setWithdrawChainId(meta.withdrawChainId);
                            }}
                            className="px-2 py-1 rounded-lg border border-emerald-600/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <ArrowUpFromLine className="w-3 h-3" />
                            <span>{isSw ? 'Toa' : 'Withdraw'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT 5 COLS: INTERACTIVE 4-MODE BROKER ENGINE (DEPOSIT / BUY-SELL / SEND USD / ON-CHAIN WITHDRAW) */}
        <div className="xl:col-span-5 p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-5">
          {/* Mode Switcher */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-amber-950/[0.05] dark:bg-white/[0.04] border border-amber-900/10 dark:border-amber-400/12">
            <button
              type="button"
              onClick={() => setActionMode('deposit')}
              className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                actionMode === 'deposit'
                  ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isSw ? 'Weka' : 'Deposit'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActionMode('trade')}
              className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                actionMode === 'trade'
                  ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Coins className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isSw ? 'Nunua' : 'Trade'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActionMode('transfer')}
              className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                actionMode === 'transfer'
                  ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {!currentPlan.allowCardTransfers ? (
                <Lock className="w-3 h-3 text-amber-500 shrink-0" />
              ) : (
                <Send className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{isSw ? 'Tuma' : 'Send'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActionMode('withdraw')}
              className={`py-2 px-1.5 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors ${
                actionMode === 'withdraw'
                  ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {!currentPlan.allowOnChainWithdraw ? (
                <Lock className="w-3 h-3 text-amber-500 shrink-0" />
              ) : (
                <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{isSw ? 'Toa' : 'Withdraw'}</span>
            </button>
          </div>

          {!selectedCard ? (
            <div className="p-6 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 mx-auto text-amber-600 dark:text-amber-400" />
              <div className="text-sm font-bold text-[#18122B] dark:text-white">
                {isSw ? 'Tengeneza SafeWallet Card Kwanza ($0)' : 'Generate Your Free SafeWallet Card First'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isSw
                  ? 'Bonyeza "Tengeneza SafeWallet USD Card — BURE ($0)" upande wa kushoto ili uanze kupokea coin yoyote kama USD na kununua coin kwenye mfumo.'
                  : 'Click "Generate SafeWallet USD Card — Free ($0)" on the left to start receiving any coin as USD dollars and buying coins.'}
              </p>
            </div>
          ) : actionMode === 'deposit' ? (
            /* MODE 1: RECEIVE ANY COIN ON-CHAIN -> AUTO CONVERT TO USD DOLLAR BALANCE */
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw ? 'Weka Coin Yoyote → Soma Kama Dola ($)' : 'Deposit Any Coin → Auto-Convert to USD ($)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSw
                    ? 'Tuma ETH, BNB, POL, AVAX, USDC, USDT, ARB, LINK au coin yoyote on-chain; mfumo unathibitisha na kuongeza salio la Dola ($) kwenye kadi yako.'
                    : 'Send any supported coin on-chain; the server verifies the receipt at live market price and credits USD dollars directly to your card.'}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isSw ? 'Chagua Coin ya Kutuma' : 'Select Coin to Deposit'}
                </label>
                <select
                  value={depositTokenId}
                  onChange={(e) => setDepositTokenId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-white"
                >
                  {CARD_DEPOSIT_COINS.map((c) => {
                    const bal = tokenMetaMap[c.tokenId]?.balance ?? 0;
                    return (
                      <option key={c.tokenId} value={c.tokenId}>
                        {c.symbol} · {c.chainLabel} (Bal: {bal.toFixed(4)})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    {isSw ? `Kiasi cha ${selectedDepositCoin.symbol}` : `${selectedDepositCoin.symbol} Amount`}
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    Bal: {depositCoinBalance.toFixed(6)} {selectedDepositCoin.symbol}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={depositCoinAmount}
                    onChange={(e) => setDepositCoinAmount(e.target.value)}
                    placeholder="0.00"
                    className="flex-1 h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-sm font-bold text-[#18122B] dark:text-white"
                  />
                  {[0.25, 0.5, 1].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() =>
                        setDepositCoinAmount(
                          depositCoinBalance > 0 ? String(Number((depositCoinBalance * pct).toFixed(6))) : '0'
                        )
                      }
                      className="px-2.5 h-11 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-[11px] font-bold text-[#18122B] dark:text-amber-200 hover:bg-amber-500/10"
                    >
                      {pct === 1 ? 'MAX' : `${pct * 100}%`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Transparent USD Conversion & Tiered Fee Breakdown */}
              <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Live Market Rate</span>
                  <span className="font-mono font-semibold tabular-nums text-[#18122B] dark:text-white">
                    1 {selectedDepositCoin.symbol} = ${depositSpotUsd.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Gross USD Value</span>
                  <span className="font-mono font-semibold tabular-nums text-[#18122B] dark:text-white">
                    ${depositGrossUsd.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    Admin Broker Fee ({depositTierFeePct.toFixed(1)}% · Max 5%)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                    -${depositFeeUsd.toFixed(2)}
                  </span>
                </div>
                <div className="pt-2 border-t border-amber-900/10 dark:border-amber-400/12 flex justify-between items-center">
                  <span className="font-bold text-[#18122B] dark:text-white">
                    {isSw ? 'Dola Zitakazoingia Kwenye Kadi' : 'Net USD Credited to Card'}
                  </span>
                  <span className="font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    +${depositNetUsd.toFixed(2)} USD
                  </span>
                </div>
              </div>

              {depositStatus && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-medium text-amber-900 dark:text-amber-200">
                  {depositStatus}
                </div>
              )}

              {depositCoinBalance < parsedDepositCoinAmt &&
                brokerHoldings.some((h) => h.tokenId === selectedDepositCoin.tokenId && h.amount > 0) && (() => {
                  const held = brokerHoldings.find((h) => h.tokenId === selectedDepositCoin.tokenId)!;
                  return (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span>
                        {isSw
                          ? `Una ${held.amount.toFixed(6)} ${selectedDepositCoin.symbol} kwenye Card Broker Vault. Uza (Sell) kubadilisha kuwa USD ya kadi.`
                          : `You hold ${held.amount.toFixed(6)} ${selectedDepositCoin.symbol} in Card Broker Vault. Sell it directly to credit Card USD.`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSellTokenId(held.tokenId);
                          setSellCoinAmount(String(held.amount));
                          setTradeSide('sell');
                          setActionMode('trade');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold text-[11px] shrink-0"
                      >
                        {isSw ? `Uza ${selectedDepositCoin.symbol} -> USD` : `Sell ${selectedDepositCoin.symbol} -> USD`}
                      </button>
                    </div>
                  );
                })()}

              <button
                type="button"
                disabled={depositBusy || depositGrossUsd < 1}
                onClick={handleDepositAnyCoin}
                className="w-full h-11 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F2D57B] to-[#C89B2B] text-[#140F24] font-bold text-sm shadow-md hover:brightness-105 disabled:opacity-50 transition-all"
              >
                {depositBusy
                  ? isSw
                    ? 'Inathibitisha On-Chain...'
                    : 'Verifying On-Chain Deposit...'
                  : isSw
                  ? `Weka ${selectedDepositCoin.symbol} -> Pata $${depositNetUsd.toFixed(2)} USD`
                  : `Deposit ${selectedDepositCoin.symbol} -> Credit $${depositNetUsd.toFixed(2)} USD`}
              </button>
            </div>
          ) : actionMode === 'trade' ? (
            /* MODE 2: BUY / SELL ANY COIN INSIDE SAFEWALLET USING CARD USD BALANCE */
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                    {tradeSide === 'buy'
                      ? isSw
                        ? 'Nunua Coin Yoyote Kwa Kadi (USD)'
                        : 'Buy Any Coin With Card USD'
                      : isSw
                      ? 'Uza Coin Kurudisha Dola Kwenye Kadi'
                      : 'Sell Broker Coin Back to Card USD'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isSw
                      ? `Salio la Kadi: $${selectedCard.balanceUsd.toFixed(2)} USD · Makato 2%–5% max`
                      : `Card Balance: $${selectedCard.balanceUsd.toFixed(2)} USD · Tiered Fee 2%–5% max`}
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-amber-900/15 dark:border-amber-400/20 overflow-hidden text-xs font-bold shrink-0">
                  <button
                    type="button"
                    onClick={() => setTradeSide('buy')}
                    className={`px-3 py-1.5 ${
                      tradeSide === 'buy'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isSw ? 'Nunua' : 'Buy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTradeSide('sell')}
                    className={`px-3 py-1.5 ${
                      tradeSide === 'sell'
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isSw ? 'Uza' : 'Sell'}
                  </button>
                </div>
              </div>

              {tradeSide === 'buy' ? (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {isSw ? 'Chagua Coin ya Kununua' : 'Choose Coin to Buy'}
                    </label>
                    <select
                      value={buyTokenId}
                      onChange={(e) => setBuyTokenId(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-white"
                    >
                      {BROKER_BUYABLE_COINS.map((c) => {
                        const px =
                          c.symbol === 'USDC' || c.symbol === 'USDT'
                            ? 1
                            : tokenMetaMap[c.tokenId]?.priceUsd || 0;
                        const wBal = tokenMetaMap[c.tokenId]?.walletBalance ?? 0;
                        const locked =
                          !currentPlan.allowAllCoins && !STARTER_ALLOWED_COINS.includes(c.tokenId);
                        return (
                          <option key={c.tokenId} value={c.tokenId}>
                            {c.symbol} · {c.name} ({px > 0 ? `$${px.toLocaleString('en-US', { maximumFractionDigits: 4 })}` : 'Live'})
                            {wBal > 0 ? ` · Bal: ${wBal.toFixed(4)}` : ''}
                            {locked ? ' [VIP]' : ''}
                          </option>
                        );
                      })}
                    </select>

                    {/* Real Linked Coin Receiving Address & Live Wallet Coin Balance */}
                    <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0B0814] border border-amber-900/12 dark:border-amber-400/15 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                          <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>
                            {isSw ? 'Address Halisi ya Coin' : 'Linked Real Coin Address'} ·{' '}
                            <span className="text-[#18122B] dark:text-amber-200">
                              {selectedBuyCoin.networkLabel}
                            </span>
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => copyValue('buy_coin_addr', selectedBuyCoinAddress)}
                          className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-300 hover:underline shrink-0"
                        >
                          {copiedField === 'buy_coin_addr' ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{isSw ? 'Nakili' : 'Copy'}</span>
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-[#18122B] dark:text-amber-100 break-all bg-white/70 dark:bg-white/[0.04] px-2.5 py-1.5 rounded-lg border border-amber-900/10 dark:border-white/10">
                        {selectedBuyCoinAddress}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          {isSw ? 'Salio Kwenye Coin Yako:' : 'Current Coin Balance:'}{' '}
                          <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                            {selectedBuyWalletBalance.toFixed(6)} {selectedBuyCoin.symbol}
                          </strong>
                        </span>
                        {selectedBuyCoin.contractAddress && (
                          <button
                            type="button"
                            onClick={() =>
                              copyValue('buy_coin_contract', selectedBuyCoin.contractAddress!)
                            }
                            className="font-mono text-[10px] text-slate-500 hover:text-amber-600 dark:hover:text-amber-300"
                          >
                            Contract: {shortenAddress(selectedBuyCoin.contractAddress, 6, 4)}
                          </button>
                        )}
                      </div>
                    </div>

                    {buyCoinLockedForStarter && (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                        <span>
                          {isSw
                            ? `${selectedBuyCoin.symbol} inahitaji Pro VIP au Premium Black VIP.`
                            : `${selectedBuyCoin.symbol} requires Pro VIP or Premium Black VIP.`}
                        </span>
                        <button
                          type="button"
                          onClick={scrollToPlans}
                          className="font-bold underline shrink-0"
                        >
                          {isSw ? 'Pandisha' : 'Upgrade'}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <label className="font-semibold text-slate-700 dark:text-slate-300">
                        {isSw ? 'Kiasi cha Kutumia (USD $)' : 'Spend from Card (USD $)'}
                      </label>
                      <span className="font-mono text-[11px] text-slate-500">
                        Avail: ${selectedCard.balanceUsd.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="1"
                      value={buySpendUsd}
                      onChange={(e) => setBuySpendUsd(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-sm font-bold text-[#18122B] dark:text-white"
                    />
                    <div className="grid grid-cols-4 gap-1.5">
                      {[10, 25, 50, 100].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setBuySpendUsd(String(v))}
                          className="h-8 rounded-lg border border-amber-900/12 dark:border-amber-400/15 text-[11px] font-mono font-bold text-[#18122B] dark:text-amber-200 hover:bg-amber-500/10"
                        >
                          ${v}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Spot Price ({selectedBuyCoin.symbol})</span>
                      <span className="font-mono font-semibold tabular-nums text-[#18122B] dark:text-white">
                        ${buySpotUsd > 0 ? buySpotUsd.toLocaleString('en-US', { maximumFractionDigits: 4 }) : 'Live on server'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">
                        Admin Broker Fee ({buyTierFeePct.toFixed(1)}% · Max 5%)
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-300">
                        ${buyFeeUsd.toFixed(2)}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-amber-900/10 dark:border-amber-400/12 flex justify-between items-center">
                      <span className="font-bold text-[#18122B] dark:text-white">
                        {isSw ? 'Coin Utakayopata' : 'Estimated Coin Received'}
                      </span>
                      <span className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {buyEstimatedCoin > 0 ? `${buyEstimatedCoin.toFixed(6)} ${selectedBuyCoin.symbol}` : `Live ${selectedBuyCoin.symbol}`}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={
                      tradeBusy ||
                      (isVipUnlimitedTier || selectedCard.isPermanentTreasury ? parsedBuyUsd <= 0 : parsedBuyUsd < 1) ||
                      selectedCard.frozen
                    }
                    onClick={handleBuyCoinWithCard}
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-md disabled:opacity-50 transition-colors"
                  >
                    {tradeBusy
                      ? isSw
                        ? 'Inanunua Coin...'
                        : 'Executing Coin Buy...'
                      : isSw
                      ? `Nunua ${selectedBuyCoin.symbol} kwa $${parsedBuyUsd.toFixed(2)} USD`
                      : `Buy ${selectedBuyCoin.symbol} for $${parsedBuyUsd.toFixed(2)} USD`}
                  </button>

                  {lastTradeReceipt && (
                    <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/35 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div>
                            <div className="font-bold text-emerald-900 dark:text-emerald-200">
                              {lastTradeReceipt.type === 'buy'
                                ? isSw
                                  ? `+${lastTradeReceipt.amount.toFixed(6)} ${lastTradeReceipt.tokenSymbol} Imeingia Kwenye Coin Yako!`
                                  : `+${lastTradeReceipt.amount.toFixed(6)} ${lastTradeReceipt.tokenSymbol} Added to Your Coin!`
                                : isSw
                                ? `Umeuza ${lastTradeReceipt.amount.toFixed(6)} ${lastTradeReceipt.tokenSymbol} Kikamilifu`
                                : `Sold ${lastTradeReceipt.amount.toFixed(6)} ${lastTradeReceipt.tokenSymbol} Successfully`}
                            </div>
                            <div className="font-mono text-[10px] text-emerald-800/80 dark:text-emerald-300/80">
                              {isSw ? 'Risiti' : 'Receipt'}: {lastTradeReceipt.txHash}
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedTx(lastTradeReceipt)}
                          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{isSw ? 'Angalia Risiti' : 'View Receipt'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedTokenId(lastTradeReceipt.tokenId)}
                          className="h-8 px-3 rounded-lg border border-emerald-600/35 bg-white/80 dark:bg-[#0D0A18] text-emerald-800 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1.5"
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          <span>
                            {isSw
                              ? `Fungua ${lastTradeReceipt.tokenSymbol} (Salio & Historia)`
                              : `Open ${lastTradeReceipt.tokenSymbol} Balance & History`}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  {brokerHoldings.length === 0 ? (
                    <div className="p-5 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] text-xs text-slate-500 text-center">
                      {isSw
                        ? 'Huna coin kwenye Broker Vault ya kuuza bado.'
                        : 'You do not have any coins in your Broker Vault to sell yet.'}
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                          {isSw ? 'Chagua Coin ya Kuuza' : 'Select Coin to Sell'}
                        </label>
                        <select
                          value={sellTokenId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setSellTokenId(nextId);
                            const found = brokerHoldings.find((h) => h.tokenId === nextId);
                            if (found) setSellCoinAmount(String(found.amount));
                          }}
                          className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-white"
                        >
                          {brokerHoldings.map((h) => (
                            <option key={h.tokenId} value={h.tokenId}>
                              {h.symbol} ({h.amount.toFixed(6)} held)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <label className="font-semibold text-slate-700 dark:text-slate-300">
                            {isSw ? 'Kiasi cha Kuuza' : 'Coin Amount to Sell'}
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              selectedSellHolding && setSellCoinAmount(String(selectedSellHolding.amount))
                            }
                            className="text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:underline"
                          >
                            MAX ({selectedSellHolding?.amount.toFixed(6)})
                          </button>
                        </div>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={sellCoinAmount}
                          onChange={(e) => setSellCoinAmount(e.target.value)}
                          className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-sm font-bold text-[#18122B] dark:text-white"
                        />
                      </div>

                      <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 space-y-2 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Gross Sale USD</span>
                          <span className="font-mono font-semibold text-[#18122B] dark:text-white">
                            ${sellGrossUsd.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">
                            Admin Broker Fee ({sellTierFeePct.toFixed(1)}% · Max 5%)
                          </span>
                          <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                            -${sellFeeUsd.toFixed(2)}
                          </span>
                        </div>
                        <div className="pt-2 border-t border-amber-900/10 dark:border-amber-400/12 flex justify-between items-center">
                          <span className="font-bold text-[#18122B] dark:text-white">
                            Net USD Back to Card
                          </span>
                          <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                            +${sellNetUsd.toFixed(2)} USD
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={tradeBusy || parsedSellAmt <= 0 || selectedCard.frozen}
                        onClick={handleSellCoinToCard}
                        className="w-full h-11 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm shadow-md disabled:opacity-50 transition-colors"
                      >
                        {tradeBusy
                          ? 'Selling Coin...'
                          : isSw
                          ? `Uza ${selectedSellHolding?.symbol || ''} -> +$${sellNetUsd.toFixed(2)} USD`
                          : `Sell ${selectedSellHolding?.symbol || ''} -> +$${sellNetUsd.toFixed(2)} USD`}
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          ) : actionMode === 'transfer' ? (
            /* MODE 3: CARD-TO-CARD SAFEWALLET USD TRANSFER (ALL TIERS UNLOCKED) */
            !currentPlan.allowCardTransfers ? (
              <div className="p-5 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-500/30 text-center space-y-3">
                <Crown className="w-8 h-8 mx-auto text-amber-500" />
                <div className="font-display text-base font-bold text-[#18122B] dark:text-white">
                  {isSw ? 'Uhamisho wa SW88 → SW88 Unahitaji Kadi Hai' : 'SW88 → SW88 Transfers Require an Active Card'}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {isSw
                    ? 'Starter Card ($0), Pro VIP, na Premium Black VIP zote zinaruhusu uhamisho wa papo hapo wa SW88 → SW88. Pandisha kwenda VIP kwa vikomo vikubwa na makato madogo.'
                    : 'Starter Card ($0), Pro VIP, and Premium Black VIP all include instant SW88 → SW88 USD transfers. Upgrade to VIP for higher daily limits and lower broker fees.'}
                </p>
                <button
                  type="button"
                  onClick={scrollToPlans}
                  className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F2D57B] to-[#C89B2B] text-[#140F24] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>{isSw ? 'Angalia Plan za VIP' : 'View VIP Card Plans'}</span>
                </button>
              </div>
            ) : (
            <form onSubmit={handleCardToCardTransfer} className="space-y-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw ? 'Tuma USD Kwenda SafeWallet Card Nyingine' : 'Card-to-Card SafeWallet USD Transfer'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSw
                    ? 'Tuma Dola ($) papo hapo kwenda namba yoyote ya SafeWallet Card (SW88...) ndani ya mfumo bila gas fee.'
                    : 'Send USD dollars instantly to any SW88 SafeWallet Card number inside the ecosystem with zero blockchain gas.'}
                </p>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isSw ? 'Namba ya Kadi ya Mpokeaji (SW88...)' : 'Recipient SafeWallet Card Number'}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={transferToPan}
                    onChange={(e) => setTransferToPan(e.target.value)}
                    placeholder="SW88 0000 0000 0000"
                    className="flex-1 h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-xs font-bold text-[#18122B] dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void runRecipientCardLookup(transferToPan)}
                    disabled={lookupStatus === 'searching' || !normalizeSafeWalletCardNumber(transferToPan)}
                    className="h-11 px-3 rounded-xl border border-amber-900/20 dark:border-amber-400/25 bg-white dark:bg-[#161224] text-xs font-bold text-[#18122B] dark:text-amber-200 inline-flex items-center gap-1.5 shrink-0 disabled:opacity-45"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{lookupStatus === 'searching' ? '...' : isSw ? 'Hakiki' : 'Verify'}</span>
                  </button>
                </div>

                {lookupStatus === 'searching' && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                    {isSw ? 'Inatafuta kadi kwenye mtandao wa dunia...' : 'Searching worldwide SafeWallet card registry...'}
                  </div>
                )}

                {lookupStatus === 'found' && lookedUpCard && (
                  <div
                    className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                      lookedUpCard.active
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                        : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-bold inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{lookedUpCard.cardholderLabel}</span>
                      </div>
                      <div className="font-mono text-[11px] opacity-85">
                        {lookedUpCard.maskedPan} · {lookedUpCard.planTier.toUpperCase()} ·{' '}
                        {lookedUpCard.active
                          ? isSw
                            ? 'Kadi Iko Hai'
                            : 'Active Card'
                          : isSw
                          ? 'Imegandishwa / Imezuiwa'
                          : 'Frozen / Restricted'}
                      </div>
                    </div>
                  </div>
                )}

                {lookupStatus === 'not_found' && lookupError && (
                  <div className="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-[11px] text-rose-700 dark:text-rose-300">
                    {lookupError}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label className="font-semibold text-slate-700 dark:text-slate-300">
                    {isSw ? 'Kiasi cha USD ($)' : 'Amount (USD $)'}
                  </label>
                  <span className="font-mono text-[11px] text-slate-500">
                    Avail: ${selectedCard.balanceUsd.toFixed(2)}
                  </span>
                </div>
                <input
                  type="number"
                  step="any"
                  min="1"
                  required
                  value={transferUsd}
                  onChange={(e) => setTransferUsd(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-sm font-bold text-[#18122B] dark:text-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isSw ? 'Ujumbe (Si lazima)' : 'Reference Note (Optional)'}
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={transferNote}
                  onChange={(e) => setTransferNote(e.target.value)}
                  placeholder="Payment / Settlement note"
                  className="w-full h-10 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs text-[#18122B] dark:text-white"
                />
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    VIP Broker Fee ({transferTierFeePct.toFixed(1)}% · Max {currentPlan.whaleMaxFeePct.toFixed(1)}%)
                  </span>
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                    -${transferFeeUsd.toFixed(2)}
                  </span>
                </div>
                <div className="pt-2 border-t border-amber-900/10 dark:border-amber-400/12 flex justify-between items-center">
                  <span className="font-bold text-[#18122B] dark:text-white">
                    Recipient Receives
                  </span>
                  <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                    ${transferNetUsd.toFixed(2)} USD
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  transferBusy ||
                  (isVipUnlimitedTier || selectedCard.isPermanentTreasury ? parsedTransferUsd <= 0 : parsedTransferUsd < 1) ||
                  selectedCard.frozen
                }
                className="w-full h-11 rounded-xl bg-[#18122B] dark:bg-amber-400 text-amber-200 dark:text-[#120E1E] font-bold text-sm disabled:opacity-50"
              >
                {transferBusy
                  ? 'Sending USD...'
                  : isSw
                  ? `Tuma $${parsedTransferUsd.toFixed(2)} USD Papo Hapo`
                  : `Send $${parsedTransferUsd.toFixed(2)} USD Instantly`}
              </button>
            </form>
            )
          ) : (
            /* MODE 4: ON-CHAIN WITHDRAW FROM BROKER COIN VAULT (VIP ONLY) */
            !currentPlan.allowOnChainWithdraw ? (
              <div className="p-5 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-500/30 text-center space-y-3">
                <Crown className="w-8 h-8 mx-auto text-amber-500" />
                <div className="font-display text-base font-bold text-[#18122B] dark:text-white">
                  {isSw ? 'Kutoa Coin On-Chain ni Huduma ya VIP' : 'On-Chain Coin Withdrawals Require VIP'}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {isSw
                    ? 'Starter Card ni Bure ($0) na unaweza kuuza coin kurudisha USD kwenye kadi. Ili kutoa coin moja kwa moja kwenda wallet yako on-chain, pandisha kwenda Pro VIP au Premium Black VIP.'
                    : 'Free Starter ($0) lets you sell coins back to Card USD. To withdraw purchased coins directly to your external EVM wallet on-chain, upgrade to Pro VIP or Premium Black VIP.'}
                </p>
                <button
                  type="button"
                  onClick={scrollToPlans}
                  className="h-10 px-4 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F2D57B] to-[#C89B2B] text-[#140F24] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Crown className="w-3.5 h-3.5" />
                  <span>{isSw ? 'Fungua VIP Withdrawals' : 'Unlock VIP Withdrawals'}</span>
                </button>
              </div>
            ) : brokerHoldings.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 text-center space-y-2">
                <ArrowUpFromLine className="w-7 h-7 mx-auto text-emerald-500" />
                <div className="text-sm font-bold text-[#18122B] dark:text-white">
                  {isSw ? 'Broker Coin Vault Haina Coin Bado' : 'No Coins in Broker Vault Yet'}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSw
                    ? 'Nunua coin kwanza ukitumia salio la Dola la kadi yako kwenye tab ya "Nunua", kisha utaweza kuitoa kwenda wallet yako on-chain.'
                    : 'Buy any coin first using your Card USD balance under "Trade", then withdraw it on-chain to your EVM wallet here.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setActionMode('trade');
                    setTradeSide('buy');
                  }}
                  className="mt-1 h-9 px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  {isSw ? 'Nunua Coin Sasa' : 'Buy Coin First'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleWithdrawOnChain} className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                      {isSw ? 'Toa Coin Kwenda Wallet On-Chain' : 'On-Chain Withdraw From Broker Vault'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isSw
                        ? 'Toa coin ulizonunua kwa kadi moja kwa moja kwenda anwani yako ya EVM.'
                        : 'Withdraw coins purchased via your SafeWallet Card directly to your EVM wallet.'}
                    </p>
                  </div>
                  {activeTier === 'premium_vip' && (
                    <span className="px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-400/40 text-[10px] font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0">
                      VIP PRIORITY
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {isSw ? 'Coin ya Kutoa' : 'Select Vault Coin'}
                    </label>
                    <select
                      value={withdrawTokenId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setWithdrawTokenId(nextId);
                        const h = brokerHoldings.find((x) => x.tokenId === nextId);
                        if (h) setWithdrawCoinAmount(String(h.amount));
                        const meta = BROKER_BUYABLE_COINS.find((c) => c.tokenId === nextId);
                        if (meta?.withdrawChainId) setWithdrawChainId(meta.withdrawChainId);
                      }}
                      className="w-full h-10 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-white"
                    >
                      {brokerHoldings.map((h) => (
                        <option key={h.tokenId} value={h.tokenId}>
                          {h.symbol} ({h.amount.toFixed(6)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {isSw ? 'Mtandao (Chain)' : 'Target Network'}
                    </label>
                    <select
                      value={withdrawChainId}
                      onChange={(e) =>
                        setWithdrawChainId(
                          e.target.value as 'arbitrum' | 'polygon' | 'bsc' | 'ethereum' | 'avalanche'
                        )
                      }
                      className="w-full h-10 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-white"
                    >
                      <option value="arbitrum">Arbitrum One</option>
                      <option value="bsc">BNB Smart Chain (BEP-20)</option>
                      <option value="polygon">Polygon Mainnet</option>
                      <option value="ethereum">Ethereum Mainnet</option>
                      <option value="avalanche">Avalanche C-Chain</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-semibold text-slate-700 dark:text-slate-300">
                      {isSw ? 'Anwani ya Kupokea (0x...)' : 'Destination EVM Wallet (0x...)'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setWithdrawDestAddress(walletAddress)}
                      className="text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:underline"
                    >
                      {isSw ? 'Tumia Wallet Yangu' : 'Use My Wallet'}
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={withdrawDestAddress}
                    onChange={(e) => setWithdrawDestAddress(e.target.value)}
                    placeholder="0x..."
                    className="w-full h-10 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-xs font-semibold text-[#18122B] dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label className="font-semibold text-slate-700 dark:text-slate-300">
                      {isSw ? 'Kiasi cha Kutoa' : 'Amount to Withdraw'}
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        selectedWithdrawHolding &&
                        setWithdrawCoinAmount(String(selectedWithdrawHolding.amount))
                      }
                      className="text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:underline"
                    >
                      MAX ({selectedWithdrawHolding?.amount.toFixed(6)})
                    </button>
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={withdrawCoinAmount}
                    onChange={(e) => setWithdrawCoinAmount(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] font-mono text-sm font-bold text-[#18122B] dark:text-white"
                  />
                </div>

                <div className="p-4 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Estimated USD Value</span>
                    <span className="font-mono font-semibold text-[#18122B] dark:text-white">
                      ${withdrawGrossUsd.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      VIP Withdraw Fee ({withdrawTierFeePct.toFixed(1)}% · Max {currentPlan.whaleMaxFeePct.toFixed(1)}%)
                    </span>
                    <span className="font-mono font-semibold text-amber-700 dark:text-amber-300">
                      -{withdrawFeeCoin.toFixed(6)} {selectedWithdrawHolding?.symbol}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-amber-900/10 dark:border-amber-400/12 flex justify-between items-center">
                    <span className="font-bold text-[#18122B] dark:text-white">
                      {isSw ? 'Coin Utakazopokea On-Chain' : 'Net Coin Sent On-Chain'}
                    </span>
                    <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      {withdrawNetCoin.toFixed(6)} {selectedWithdrawHolding?.symbol}
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={withdrawBusy || parsedWithdrawAmt <= 0 || (!isVipUnlimitedTier && withdrawGrossUsd < 1)}
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-md disabled:opacity-50 transition-colors"
                >
                  {withdrawBusy
                    ? isSw
                      ? 'Inatuma Ombi la On-Chain...'
                      : 'Submitting On-Chain Withdrawal...'
                    : isSw
                    ? `Toa ${withdrawNetCoin.toFixed(6)} ${selectedWithdrawHolding?.symbol || ''} On-Chain`
                    : `Withdraw ${withdrawNetCoin.toFixed(6)} ${selectedWithdrawHolding?.symbol || ''} On-Chain`}
                </button>
              </form>
            )
          )}
        </div>
      </div>

      {/* 3-TIER SAFEWALLET CARD PLANS (STARTER FREE $0 · PRO VIP · PREMIUM BLACK VIP) */}
      <div
        ref={plansSectionRef}
        className="rounded-2xl overflow-hidden border border-amber-400/30 bg-white dark:bg-[#110E1B] shadow-[0_18px_40px_-28px_rgba(24,18,43,0.4)]"
      >
        <div className="p-5 sm:p-6 bg-gradient-to-br from-[#140F24] via-[#1E1538] to-[#0D0A18] text-amber-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-mono font-bold uppercase tracking-wider text-amber-300">
              <Crown className="w-3.5 h-3.5" />
              <span>
                {isSw
                  ? 'Plan 3 za SafeWallet Card · Starter Bure ($0) · VIP Lipia kwa Admin'
                  : '3 SafeWallet Card Plans · Starter Free ($0) · Paid VIP Tiers to Admin'}
              </span>
            </div>
            <h3 className="font-display text-xl font-bold text-white">
              {isSw
                ? 'Linganisha Plan 3 za Kadi Hadi Premium Black VIP'
                : 'Compare All 3 Card Plans up to Premium Black VIP'}
            </h3>
            <p className="text-xs text-amber-100/75 max-w-2xl">
              {isSw
                ? 'Plan ndogo (Starter Card) ni BURE kabisa ($0 milele) na tayari inajumuisha kutuma USD kadi-kwa-kadi (SW88 → SW88). Pro VIP na Premium Black VIP zinalipiwa moja kwa moja kwa Admin kufungua kutoa coin on-chain, sarafu zote 18, Kadi ya Partner Treasury, makato madogo zaidi, na vikomo vikubwa.'
                : 'Starter Card is 100% FREE ($0 forever) and already includes instant worldwide SW88 → SW88 Card-to-Card USD transfers. Upgrade to Pro VIP or Premium Black VIP to unlock On-Chain Withdrawals, all 18 coins, Partner API Treasury eligibility, lower VIP fees, and institutional limits.'}
            </p>
          </div>

          {/* Monthly / Yearly Billing Toggle */}
          <div className="inline-flex p-1 rounded-xl bg-white/10 border border-amber-300/25 shrink-0 self-start sm:self-center">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                billingCycle === 'monthly'
                  ? 'bg-amber-400 text-[#140F24]'
                  : 'text-amber-100/80 hover:text-white'
              }`}
            >
              {isSw ? 'Kwa Mwezi' : 'Monthly'}
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                billingCycle === 'yearly'
                  ? 'bg-amber-400 text-[#140F24]'
                  : 'text-amber-100/80 hover:text-white'
              }`}
            >
              <span>{isSw ? 'Kwa Mwaka' : 'Yearly'}</span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/25 text-emerald-200">
                -25%
              </span>
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-3 gap-4 bg-[#FAF8F4] dark:bg-[#0C0915]">
          {planCatalog.map((plan) => {
            const isCurrent = activeTier === plan.id;
            const isPremium = plan.id === 'premium_vip';
            const price = billingCycle === 'yearly' ? plan.yearlyPriceUsd : plan.monthlyPriceUsd;
            return (
              <div
                key={plan.id}
                className={`p-5 rounded-2xl border flex flex-col justify-between gap-4 transition-all ${
                  isPremium
                    ? 'bg-gradient-to-b from-[#171128] to-[#0E0A1B] border-amber-400/55 text-amber-50 shadow-[0_20px_45px_-28px_rgba(212,175,55,0.55)]'
                    : isCurrent
                    ? 'bg-white dark:bg-[#141022] border-amber-500 shadow-sm'
                    : 'bg-white dark:bg-[#141022] border-amber-900/12 dark:border-amber-400/15'
                }`}
              >
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        {isPremium && <Crown className="w-4 h-4 text-amber-300" />}
                        <h4
                          className={`font-display text-lg font-bold ${
                            isPremium ? 'text-white' : 'text-[#18122B] dark:text-white'
                          }`}
                        >
                          {plan.name}
                        </h4>
                      </div>
                      <p
                        className={`text-[11px] mt-0.5 ${
                          isPremium ? 'text-amber-100/75' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {plan.tagline}
                      </p>
                    </div>
                    {plan.badge && (
                      <span
                        className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md shrink-0 ${
                          isPremium
                            ? 'bg-amber-400 text-[#140F24]'
                            : plan.isFree
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  {/* Price Block */}
                  <div
                    className={`p-3 rounded-xl border ${
                      isPremium
                        ? 'bg-white/[0.06] border-amber-300/25'
                        : 'bg-[#FAF8F4] dark:bg-[#0A0812] border-amber-900/10 dark:border-amber-400/12'
                    }`}
                  >
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={`font-mono text-2xl font-bold tabular-nums ${
                          isPremium ? 'text-amber-300' : 'text-[#18122B] dark:text-white'
                        }`}
                      >
                        ${price}
                      </span>
                      <span
                        className={`text-xs ${
                          isPremium ? 'text-amber-100/70' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {plan.isFree
                          ? isSw
                            ? '/ Bure Milele'
                            : '/ Free Forever'
                          : billingCycle === 'yearly'
                          ? isSw
                            ? '/ mwaka (Lipia Admin)'
                            : '/ year (Paid to Admin)'
                          : isSw
                          ? '/ mwezi (Lipia Admin)'
                          : '/ month (Paid to Admin)'}
                      </span>
                    </div>
                    <div
                      className={`mt-1.5 grid grid-cols-3 gap-1.5 text-[10px] font-mono ${
                        isPremium ? 'text-amber-100/80' : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span>{plan.maxCards} Card{plan.maxCards > 1 ? 's' : ''}</span>
                      <span>
                        {plan.id === 'starter'
                          ? `$${plan.dailyLimitUsd.toLocaleString()}/d`
                          : isSw
                          ? 'No Min/Max'
                          : 'No Min/Max'}
                      </span>
                      <span>Fee {plan.standardFeePct.toFixed(1)}%–{plan.whaleMaxFeePct.toFixed(1)}%</span>
                    </div>
                  </div>

                  {/* Supported Features */}
                  <div className="space-y-1.5">
                    <div
                      className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                        isPremium ? 'text-emerald-300' : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {isSw ? 'Huduma Zinazosapotiwa' : 'Included Features'}
                    </div>
                    <ul className="space-y-1.5 text-xs">
                      {plan.features.map((feat) => (
                        <li
                          key={feat}
                          className={`flex items-start gap-2 leading-snug ${
                            isPremium ? 'text-amber-50/90' : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              isPremium ? 'text-amber-300' : 'text-emerald-500'
                            }`}
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Limitations */}
                  <div className="space-y-1.5 pt-2 border-t border-amber-400/15">
                    <div
                      className={`text-[10px] font-mono font-bold uppercase tracking-wider ${
                        isPremium ? 'text-amber-200/75' : 'text-slate-500'
                      }`}
                    >
                      {isSw ? 'Mipaka ya Plan Hii' : 'Tier Notes & Limits'}
                    </div>
                    <ul className="space-y-1 text-[11px]">
                      {plan.limitations.map((lim) => (
                        <li
                          key={lim}
                          className={`flex items-start gap-1.5 leading-snug ${
                            isPremium ? 'text-amber-100/70' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span className="mt-0.5">•</span>
                          <span>{lim}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Action Button */}
                <div className="pt-2">
                  {isCurrent ? (
                    <div
                      className={`w-full h-10 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 ${
                        isPremium
                          ? 'border-amber-300/50 bg-amber-400/15 text-amber-200'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {subscription?.isAdminFounder && isPremium
                          ? isSw
                            ? 'Plan Yako · Admin Founder VIP'
                            : 'Active · Admin Founder VIP'
                          : isSw
                          ? 'Plan Yako ya Sasa'
                          : 'Current Active Plan'}
                      </span>
                    </div>
                  ) : plan.isFree ? (
                    <div className="w-full h-10 rounded-xl border border-amber-900/12 dark:border-amber-400/15 text-xs font-semibold text-slate-500 flex items-center justify-center">
                      {isSw ? 'Imeshapitwa na VIP Yako' : 'Included in Your VIP Tier'}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setUpgradeTargetTier(plan.id as 'pro_vip' | 'premium_vip')
                      }
                      className={`w-full h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                        isPremium
                          ? 'bg-gradient-to-r from-[#D4AF37] via-[#F2D57B] to-[#C89B2B] text-[#140F24] hover:brightness-105 shadow-md'
                          : 'bg-[#18122B] dark:bg-amber-400 text-amber-200 dark:text-[#120E1E] hover:opacity-95'
                      }`}
                    >
                      <Crown className="w-3.5 h-3.5" />
                      <span>
                        {isSw
                          ? `Lipia Admin $${price} — Fungua ${plan.name}`
                          : `Pay Admin $${price} — Unlock ${plan.name}`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Inline On-Chain VIP Upgrade Payment Drawer (Direct to Admin Wallet) */}
        {upgradeTargetPlan && (
          <div className="p-5 sm:p-6 border-t border-amber-400/30 bg-white dark:bg-[#141022] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-base font-bold text-[#18122B] dark:text-white flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-500" />
                  <span>
                    {isSw
                      ? `Malipo ya VIP kwenda Admin: ${upgradeTargetPlan.name} (${billingCycle === 'yearly' ? 'Mwaka' : 'Mwezi'})`
                      : `VIP Upgrade Payment to Admin: ${upgradeTargetPlan.name} (${billingCycle})`}
                  </span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isSw
                    ? `Tuma $${upgradePriceUsd} USDC/USDT moja kwa moja kwenda Admin Wallet (${config?.adminFeeWallet ? shortenAddress(config.adminFeeWallet, 6, 4) : 'Admin'}) ili ufungue VIP papo hapo.`
                    : `Send $${upgradePriceUsd} USDC/USDT directly on-chain to the Admin Treasury (${config?.adminFeeWallet ? shortenAddress(config.adminFeeWallet, 6, 4) : 'Admin'}) to activate VIP immediately.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUpgradeTargetTier(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white"
              >
                {isSw ? 'Funga' : 'Cancel'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isSw ? 'Chagua Stablecoin ya Kulipia' : 'Pay With Stablecoin'}
                </label>
                <select
                  value={upgradeTokenId}
                  onChange={(e) => setUpgradeTokenId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 bg-[#FAF8F4] dark:bg-[#0A0812] text-xs font-semibold text-[#18122B] dark:text-white"
                >
                  {CARD_FUNDING_STABLECOINS.map((c) => {
                    const bal = tokenMetaMap[c.tokenId]?.balance ?? 0;
                    return (
                      <option key={c.tokenId} value={c.tokenId}>
                        {c.symbol} · {c.chainLabel} (Bal: {bal.toFixed(2)})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0A0812] border border-amber-900/12 dark:border-amber-400/15 text-xs flex items-center justify-between">
                <span className="text-slate-500">Total to Admin</span>
                <span className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                  ${upgradePriceUsd.toFixed(2)} {selectedUpgradeStablecoin.symbol}
                </span>
              </div>

              <button
                type="button"
                disabled={upgradeBusy}
                onClick={handleUpgradeVipPlan}
                className="h-11 rounded-xl bg-gradient-to-r from-[#D4AF37] via-[#F2D57B] to-[#C89B2B] text-[#140F24] font-bold text-xs shadow-md hover:brightness-105 disabled:opacity-50"
              >
                {upgradeBusy
                  ? upgradeStatus || 'Processing VIP Payment...'
                  : isSw
                  ? `Lipa $${upgradePriceUsd} & Fungua ${upgradeTargetPlan.name}`
                  : `Pay $${upgradePriceUsd} & Unlock ${upgradeTargetPlan.name}`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* RECENT SAFEWALLET USD CARD ACTIVITY (DEPOSITS, COIN TRADES, TRANSFERS & ON-CHAIN WITHDRAWALS) */}
      {(nativeSettlements.length > 0 ||
        brokerTrades.length > 0 ||
        cardTransfers.length > 0 ||
        withdrawals.length > 0) && (
        <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
              {isSw ? 'Historia ya Miamala ya SafeWallet USD Card' : 'SafeWallet USD Card Ledger'}
            </h3>
            <span className="text-xs text-slate-500">
              {nativeSettlements.length} deposits · {brokerTrades.length} trades · {cardTransfers.length} transfers · {withdrawals.length} withdrawals
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-amber-900/10 dark:border-amber-400/12 text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Activity</th>
                  <th className="py-2 pr-3 font-semibold">Details</th>
                  <th className="py-2 pr-3 font-semibold text-right">Gross USD</th>
                  <th className="py-2 pr-3 font-semibold text-right">Broker Fee</th>
                  <th className="py-2 font-semibold text-right">Net / Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-900/8 dark:divide-amber-400/10">
                {nativeSettlements.slice(0, 8).map((s) => (
                  <tr key={s.id}>
                    <td className="py-2.5 pr-3 font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      Coin → USD Deposit
                    </td>
                    <td className="py-2.5 pr-3 text-[#18122B] dark:text-slate-200 font-mono">
                      {s.depositedCoinAmount ? `${s.depositedCoinAmount.toFixed(6)} ` : ''}
                      {s.tokenSymbol} → SW88 •••• {s.cardLast4}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      ${s.grossCryptoUsd.toFixed(2)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">
                      ${s.brokerFeeUsd.toFixed(2)} ({s.brokerFeePct}%)
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <a
                        href={explorerTxUrl(s.chainId, s.txHash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-bold"
                      >
                        +${s.netCreditedUsd.toFixed(2)}
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))}

                {brokerTrades.slice(0, 8).map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                      <span
                        className={
                          t.side === 'buy'
                            ? 'text-sky-700 dark:text-sky-400'
                            : 'text-amber-700 dark:text-amber-300'
                        }
                      >
                        {t.side === 'buy' ? 'Card Buy Coin' : 'Sell Coin → USD'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 text-[#18122B] dark:text-slate-200 font-mono">
                      {t.coinAmount.toFixed(6)} {t.tokenSymbol} @ ${t.spotPriceUsd.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      ${t.grossUsd.toFixed(2)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">
                      ${t.brokerFeeUsd.toFixed(2)} ({t.brokerFeePct}%)
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-bold text-[#18122B] dark:text-white">
                      {t.side === 'buy' ? `-$${t.grossUsd.toFixed(2)}` : `+$${t.netUsd.toFixed(2)}`}
                    </td>
                  </tr>
                ))}

                {cardTransfers.slice(0, 8).map((x) => {
                  const isIncoming = x.toWallet === walletAddress.toLowerCase();
                  return (
                    <tr key={x.id}>
                      <td className="py-2.5 pr-3 font-semibold text-violet-700 dark:text-violet-300 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <ArrowLeftRight className="w-3 h-3" />
                          {isIncoming ? 'USD Received' : 'USD Sent'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-[#18122B] dark:text-slate-200 font-mono">
                        •••• {x.fromCardLast4} → {x.toCardNumberMasked}
                        {x.note ? ` · ${x.note}` : ''}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        ${x.grossUsd.toFixed(2)}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">
                        ${x.brokerFeeUsd.toFixed(2)} ({x.brokerFeePct}%)
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {isIncoming ? `+$${x.netReceivedUsd.toFixed(2)}` : `-$${x.grossUsd.toFixed(2)}`}
                      </td>
                    </tr>
                  );
                })}
                {withdrawals.slice(0, 10).map((w) => (
                  <tr key={w.id}>
                    <td className="py-2.5 pr-3 font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <ArrowUpFromLine className="w-3 h-3" />
                        <span>On-Chain Withdraw</span>
                      </span>
                      {w.priority === 'vip_priority' && (
                        <span className="ml-1.5 text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-700 dark:text-amber-300">
                          VIP
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-[#18122B] dark:text-slate-200 font-mono">
                      {w.netCoinAmount.toFixed(6)} {w.tokenSymbol} → {shortenAddress(w.destinationAddress, 6, 4)} ({w.chainId})
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      ${w.grossUsd.toFixed(2)}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">
                      ${w.feeUsd.toFixed(2)} ({w.feePct}%)
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {w.txHash ? (
                        <a
                          href={explorerTxUrl(w.chainId, w.txHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-bold"
                        >
                          {w.status === 'completed' ? 'Completed' : 'On-Chain'}
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      ) : isAdminSession ? (
                        completingWdId === w.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="text"
                              value={completeTxHash}
                              onChange={(e) => setCompleteTxHash(e.target.value)}
                              placeholder="0x payout hash"
                              className="w-32 h-7 px-2 rounded border border-amber-400/40 bg-[#FAF8F4] dark:bg-[#0A0812] text-[10px]"
                            />
                            <button
                              type="button"
                              disabled={completeBusy}
                              onClick={() => handleCompleteWithdrawal(w.id)}
                              className="px-2 h-7 rounded bg-emerald-600 text-white text-[10px] font-bold"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setCompletingWdId(w.id);
                              setCompleteTxHash('');
                            }}
                            className="px-2 py-1 rounded bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                          >
                            Queued · Attach TxHash
                          </button>
                        )
                      ) : (
                        <span className="text-amber-700 dark:text-amber-300 font-semibold">
                          Queued for Treasury
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE CARD MODAL */}
      {deleteTargetCard && (() => {
        const otherOwnedCard = nativeCards.find((c) => c.id !== deleteTargetCard.id) || null;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-card-title"
          >
            <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141022] border border-rose-500/35 shadow-2xl overflow-hidden">
              <div className="p-5 border-b border-amber-900/10 dark:border-white/10 flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                </div>
                <div className="space-y-1">
                  <h3
                    id="confirm-delete-card-title"
                    className="font-display text-lg font-bold text-[#18122B] dark:text-white"
                  >
                    {isSw ? 'Thibitisha Kufuta Kadi' : 'Confirm Card Deletion'}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {isSw
                      ? 'Je, una uhakika unataka kufuta kadi hii kabisa? Hatua hii haiwezi kurudishwa nyuma.'
                      : 'Are you sure you want to permanently delete this SafeWallet card? This action cannot be undone.'}
                  </p>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="p-3.5 rounded-xl bg-[#FAF8F4] dark:bg-[#0B0814] border border-amber-900/12 dark:border-amber-400/15 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isSw ? 'Namba ya Kadi' : 'Card Number'}
                    </span>
                    <span className="font-mono font-bold text-[#18122B] dark:text-amber-100">
                      SW88 •••• {deleteTargetCard.last4}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isSw ? 'Mmiliki' : 'Cardholder'}
                    </span>
                    <span className="font-semibold text-[#18122B] dark:text-white">
                      {deleteTargetCard.cardholderName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-amber-900/10 dark:border-white/10">
                    <span className="text-slate-500 dark:text-slate-400">
                      {isSw ? 'Salio la Sasa' : 'Current Balance'}
                    </span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      ${deleteTargetCard.balanceUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      USD
                    </span>
                  </div>
                </div>

                {deleteTargetCard.balanceUsd > 0 && (
                  <div
                    className={`p-3 rounded-xl border text-xs leading-relaxed ${
                      otherOwnedCard
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                        : 'bg-rose-500/10 border-rose-500/35 text-rose-900 dark:text-rose-200'
                    }`}
                  >
                    {otherOwnedCard
                      ? isSw
                        ? `Salio lako la $${deleteTargetCard.balanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} litahamishwa moja kwa moja kwenda kwenye kadi yako nyingine (SW88 •••• ${otherOwnedCard.last4}).`
                        : `Your remaining $${deleteTargetCard.balanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} balance will be automatically transferred to your other card (SW88 •••• ${otherOwnedCard.last4}).`
                      : isSw
                      ? `Tahadhari: Hii ndiyo kadi yako pekee na ina salio la $${deleteTargetCard.balanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Ukiifuta kabla ya kununua coin au kuhamisha, salio hili litaondolewa.`
                      : `Warning: This is your only card and still holds $${deleteTargetCard.balanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}. Deleting it now will forfeit any unwithdrawn card balance.`}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={deletingCard}
                    onClick={() => setDeleteTargetCard(null)}
                    className="h-10 px-4 rounded-xl border border-amber-900/15 dark:border-white/15 bg-[#FAF8F4] dark:bg-white/5 text-xs font-semibold text-[#18122B] dark:text-slate-200 hover:bg-amber-900/5 dark:hover:bg-white/10 transition-colors disabled:opacity-50"
                  >
                    {isSw ? 'Ghairi' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={deletingCard}
                    onClick={handleConfirmDeleteCard}
                    className="h-10 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-md transition-colors disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {deletingCard
                        ? isSw
                          ? 'Inafuta...'
                          : 'Deleting...'
                        : isSw
                        ? 'Ndio, Futa Kadi'
                        : 'Yes, Delete Card'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
