import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  Ban,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  auth,
  loadFounderPermanentTreasuryPayout,
  onAuthStateChanged,
  PersistedTreasuryPayoutEntry,
  saveFounderPermanentTreasuryPayout,
  signInWithGoogleCloud,
} from '../lib/firebase';
import { useWallet } from '../context/WalletContext';
import { shortenAddress } from '../utils/cryptoEngine';
import { CeoAiCouncilPage } from './CeoAiCouncilPage';

const FOUNDER_ADMIN_EMAIL = 'dranchief@gmail.com';

type AdminTab = 'overview' | 'users' | 'partners' | 'trash' | 'audit';
type CardPlanTier = 'starter' | 'pro_vip' | 'premium_vip';

interface AdminOverview {
  totalUsers: number;
  totalCards: number;
  frozenCards: number;
  blockedWalletsCount: number;
  totalRealLiquidityUsd: number;
  totalPartners: number;
  approvedPartners: number;
  pendingPartners: number;
  suspendedPartners: number;
  totalMerchantTx: number;
  totalPlatformReceivableUsd: number;
  trashCount: number;
}

interface AdminAutoUpdateInfo {
  systemVersion: string;
  intervalHours: number;
  lastRunAt: number;
  nextRunAt: number;
  cycleCount: number;
  lastReason: string;
  cardsBackedUp: number;
  partnersBackedUp: number;
  backupFilesCount: number;
  zeroDataLossVerified: boolean;
}

interface AdminUserRow {
  walletAddress: string;
  planTier: CardPlanTier;
  billingCycle: string;
  isAdminFounder: boolean;
  cardsCount: number;
  totalBalanceUsd: number;
  totalFundedUsd: number;
  totalSpentUsd: number;
  blocked: boolean;
  blockedReason?: string;
  lastUpdatedAt: number;
}

interface AdminCardRow {
  id: string;
  ownerWallet: string;
  cardholderName: string;
  maskedPan: string;
  last4: string;
  planTier: CardPlanTier;
  theme: string;
  balanceUsd: number;
  totalFundedUsd: number;
  totalSpentUsd: number;
  frozen: boolean;
  isAdminCard: boolean;
  isPermanentTreasury?: boolean;
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
  createdAt: number;
  updatedAt: number;
  walletBlocked: boolean;
}

interface AdminPartnerRow {
  id: string;
  businessName: string;
  legalEntity: string;
  countryCode: string;
  category: string;
  websiteUrl: string;
  contactEmail: string;
  treasuryWallet: string;
  treasuryCardId: string;
  treasuryCardNumber: string;
  status: 'pending_review' | 'approved' | 'rejected' | 'suspended';
  apiKeyPrefix?: string | null;
  dailyVolumeLimitUsd: number;
  maxSingleTxUsd: number;
  dailyProcessedUsd: number;
  totalChargesUsd: number;
  totalPayoutsUsd: number;
  allowPlatformBalanceWithdrawals?: boolean;
  platformSettlementOwedUsd?: number;
  blockedFraudCount: number;
  adminReviewNote?: string;
  updatedAt: number;
}

interface AdminTrashItem {
  id: string;
  itemType: 'user_card' | 'partner_account' | 'user_contact' | 'user_wallet_record';
  originalId: string;
  label: string;
  subtitle: string;
  ownerWallet?: string;
  ownerUid?: string;
  deletedBy: 'user' | 'partner' | 'admin';
  deletedByEmail?: string;
  reason: string;
  deletedAt: number;
  payload: Record<string, unknown>;
}

interface AdminAuditLog {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  actorEmail: string;
  createdAt: number;
}

interface GlobalActivityEventRow {
  id: string;
  type: string;
  severity: 'info' | 'notice' | 'warning' | 'critical';
  title: string;
  summary: string;
  walletAddress?: string;
  cardNumberMasked?: string;
  amountUsd?: number;
  region?: string;
  aiInspected: boolean;
  aiVerdictNote: string;
  createdAt: number;
}

interface TreasuryOnChainChainBalance {
  chainId: string;
  nativeSymbol: string;
  nativeBalance: number;
  usdtBalance: number;
  usdcBalance: number;
  rpcOk: boolean;
}

interface AdminTreasuryPayoutInfo {
  hasTreasuryPayoutKey: boolean;
  secretEnvName: string;
  activeEnvVar: string | null;
  treasuryPayoutAddress: string | null;
  lockedPermanentAddress?: string | null;
  lockedPermanentAt?: number | null;
  isPermanentlyLocked?: boolean;
  supportedChains: string[];
  onChainBalances: TreasuryOnChainChainBalance[];
}

interface AdminLiveSyncReport {
  syncedProfiles: number;
  syncedCards: number;
  syncedPartners: number;
  syncedMerchantTx: number;
  publishedMirrorOk: boolean;
  publishedPartnersMirrored: number;
  publishedCardsMirrored: number;
  syncedAt: number;
}

interface AdminDashboardPayload {
  ok: boolean;
  adminEmail: string;
  overview: AdminOverview;
  autoUpdate: AdminAutoUpdateInfo;
  liveSyncReport?: AdminLiveSyncReport;
  treasuryPayout?: AdminTreasuryPayoutInfo;
  users: AdminUserRow[];
  cards: AdminCardRow[];
  partners: AdminPartnerRow[];
  trash: AdminTrashItem[];
  auditLogs: AdminAuditLog[];
  globalActivityFeed?: GlobalActivityEventRow[];
  error?: string;
}

function formatDateTime(ts: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '—';
  }
}

export function AdminControlDashboardModal({ onClose }: { onClose: () => void }) {
  const { language, pushToast, wallets, activeWallet } = useWallet();
  const isSw = language === 'sw';

  const [fbUser, setFbUser] = useState<User | null>(auth.currentUser);
  const [signingIn, setSigningIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<AdminDashboardPayload | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [showCeoCouncilPage, setShowCeoCouncilPage] = useState(false);
  const [search, setSearch] = useState('');
  const [trashFilter, setTrashFilter] = useState<'all' | 'user_card' | 'partner_account' | 'user_records'>('all');
  const [partnerStatusFilter, setPartnerStatusFilter] = useState<string>('all');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmDeleteCardId, setConfirmDeleteCardId] = useState<string | null>(null);
  const [confirmDeletePartnerId, setConfirmDeletePartnerId] = useState<string | null>(null);
  const [confirmPurgeTrashId, setConfirmPurgeTrashId] = useState<string | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [expandedTrashId, setExpandedTrashId] = useState<string | null>(null);
  const [issuedKeyBanner, setIssuedKeyBanner] = useState<{ partnerName: string; apiKey: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [vaultTreasuryKey, setVaultTreasuryKey] = useState<PersistedTreasuryPayoutEntry | null>(null);
  const [vaultTreasuryLoaded, setVaultTreasuryLoaded] = useState(false);
  const [revealVaultTreasuryKey, setRevealVaultTreasuryKey] = useState(false);
  const [copiedTreasuryField, setCopiedTreasuryField] = useState<string | null>(null);
  const [partnerLimitEdits, setPartnerLimitEdits] = useState<
    Record<string, { daily: string; single: string }>
  >({});

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
    });
    return () => unsub();
  }, []);

  // Load Founder's single permanent treasury key from AES-256-GCM encrypted Firestore Cloud Vault
  useEffect(() => {
    let cancelled = false;
    if (!fbUser?.emailVerified || fbUser.email?.toLowerCase() !== FOUNDER_ADMIN_EMAIL) {
      setVaultTreasuryKey(null);
      setVaultTreasuryLoaded(true);
      return;
    }
    setVaultTreasuryLoaded(false);
    loadFounderPermanentTreasuryPayout(fbUser)
      .then((entry) => {
        if (!cancelled) {
          setVaultTreasuryKey(entry);
          setVaultTreasuryLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVaultTreasuryLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [fbUser]);

  const isFounderSignedIn = Boolean(
    fbUser?.emailVerified && fbUser.email?.toLowerCase() === FOUNDER_ADMIN_EMAIL
  );

  const loadDashboard = useCallback(
    async (userOverride?: User | null, forceSync = false) => {
      const activeUser = userOverride ?? fbUser;
      if (!activeUser?.emailVerified || activeUser.email?.toLowerCase() !== FOUNDER_ADMIN_EMAIL) {
        setData(null);
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const idToken = await activeUser.getIdToken(true);
        const res = await fetch('/api/admin/dashboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ firebaseIdToken: idToken, forceSync }),
        });
        const json = (await res.json()) as AdminDashboardPayload;
        if (!res.ok || !json.ok) {
          throw new Error(json.error || 'Could not load Admin Dashboard');
        }
        setData(json);
        setPartnerLimitEdits((prev) => {
          const next = { ...prev };
          for (const p of json.partners) {
            if (!next[p.id]) {
              next[p.id] = {
                daily: String(p.dailyVolumeLimitUsd),
                single: String(p.maxSingleTxUsd),
              };
            }
          }
          return next;
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Admin verification failed');
      } finally {
        setLoading(false);
      }
    },
    [fbUser]
  );

  useEffect(() => {
    if (!isFounderSignedIn) return;
    void loadDashboard(fbUser);
    const onAdminUpdated = () => {
      void loadDashboard(fbUser, true);
    };
    window.addEventListener('safewallet:admin-state-updated', onAdminUpdated);
    const pollId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadDashboard(fbUser);
    }, 90_000);
    return () => {
      window.removeEventListener('safewallet:admin-state-updated', onAdminUpdated);
      window.clearInterval(pollId);
    };
  }, [isFounderSignedIn, fbUser, loadDashboard]);

  const handleAdminSignIn = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      const { user } = await signInWithGoogleCloud();
      setFbUser(user);
      if (user.email?.toLowerCase() !== FOUNDER_ADMIN_EMAIL) {
        setErrorMsg(
          isSw
            ? 'Akaunti hii haina ruhusa ya Founder Admin. Ingia kwa akaunti ya Founder Admin pekee.'
            : 'This Google account is not authorized as Founder Admin.'
        );
      } else {
        await loadDashboard(user);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in cancelled');
    } finally {
      setSigningIn(false);
    }
  };

  const callAdminEndpoint = async <T extends { ok?: boolean; error?: string }>(
    url: string,
    payload: Record<string, unknown>,
    key: string
  ): Promise<T | null> => {
    if (!fbUser) return null;
    setBusyKey(key);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firebaseIdToken: idToken, ...payload }),
      });
      const json = (await res.json()) as T;
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Admin action failed');
      }
      return json;
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Admin action failed', 'error');
      return null;
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunAutoUpdateNow = async () => {
    const res = await callAdminEndpoint<{ ok?: boolean; cycleCount?: number }>(
      '/api/system/auto-update',
      {},
      'system:autoupdate'
    );
    if (res?.ok) {
      pushToast(
        isSw
          ? `Auto-Update #${res.cycleCount || ''} imekamilika bila kupoteza data yoyote.`
          : `Zero-loss Auto-Update #${res.cycleCount || ''} completed.`,
        'success'
      );
      await loadDashboard(undefined, true);
    }
  };

  // If Founder already has a permanent treasury key locked in Cloud Vault, register its public 0x address on fresh containers
  useEffect(() => {
    if (
      !fbUser?.emailVerified ||
      !vaultTreasuryKey?.address ||
      !data ||
      data.treasuryPayout?.isPermanentlyLocked
    ) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const idToken = await fbUser.getIdToken();
        const res = await fetch('/api/admin/treasury-payout-key', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firebaseIdToken: idToken,
            action: 'register_locked_address',
            lockedAddress: vaultTreasuryKey.address,
          }),
        });
        if (res.ok && !cancelled) {
          await loadDashboard();
        }
      } catch {
        // non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fbUser, vaultTreasuryKey, data, loadDashboard]);

  const handleGenerateTreasuryPayoutKey = async () => {
    // Hard client guard: never generate another key if one already exists in Secrets, server lock, or encrypted Cloud Vault
    if (
      data?.treasuryPayout?.hasTreasuryPayoutKey ||
      data?.treasuryPayout?.isPermanentlyLocked ||
      vaultTreasuryKey
    ) {
      pushToast(
        isSw
          ? 'Treasury Key ya kudumu tayari imefungwa. Haiwezi kutengenezwa mpya ovyo.'
          : 'Your single permanent Treasury Payout Key is already locked and cannot be regenerated.',
        'info'
      );
      return;
    }

    const res = await callAdminEndpoint<{
      ok?: boolean;
      alreadyLocked?: boolean;
      secretEnvName?: string;
      generatedPrivateKey?: string;
      treasuryPayoutAddress?: string;
      lockedPermanentAddress?: string;
      supportedChains?: string[];
      error?: string;
    }>('/api/admin/treasury-payout-key', { action: 'generate' }, 'treasury:generate_key');

    if (res?.ok && res.alreadyLocked) {
      pushToast(
        isSw
          ? `Treasury Key ya kudumu tayari imefungwa kwa anwani ${res.lockedPermanentAddress || res.treasuryPayoutAddress || ''}.`
          : `Single permanent Treasury Key is already locked to ${res.lockedPermanentAddress || res.treasuryPayoutAddress || ''}.`,
        'info'
      );
      await loadDashboard();
      return;
    }

    if (res?.ok && res.generatedPrivateKey && res.treasuryPayoutAddress) {
      const permanentEntry: PersistedTreasuryPayoutEntry = {
        privateKey: res.generatedPrivateKey,
        address: res.treasuryPayoutAddress,
        createdAt: Date.now(),
      };
      let finalEntry = permanentEntry;
      if (fbUser?.emailVerified) {
        try {
          const saved = await saveFounderPermanentTreasuryPayout(
            fbUser,
            permanentEntry,
            wallets.slice(0, 20).map((w) => ({
              id: w.id,
              name: w.name,
              type: w.type,
              mnemonic: w.mnemonic,
              privateKey: w.privateKey,
              watchAddress: w.watchAddress,
              createdAt: w.createdAt || Date.now(),
              backedUp: Boolean(w.backedUp),
            })),
            activeWallet?.addresses?.ethereum
          );
          if (saved) finalEntry = saved;
        } catch {
          // still display the generated key in UI so Founder can copy it to Settings > Secrets
        }
      }
      setVaultTreasuryKey(finalEntry);
      setRevealVaultTreasuryKey(true);
      pushToast(
        isSw
          ? 'SAFEWALLET_TREASURY_PAYOUT_KEY ya kudumu imefungwa (moja pekee)! Inakili na uihifadhi kwenye Settings > Secrets.'
          : 'Single permanent SAFEWALLET_TREASURY_PAYOUT_KEY created & locked! Copy and save it in Settings > Secrets.',
        'success'
      );
      await loadDashboard();
    }
  };

  const copyTreasuryText = (field: string, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedTreasuryField(field);
    setTimeout(() => setCopiedTreasuryField((prev) => (prev === field ? null : prev)), 1800);
  };

  const handleCardAction = async (
    cardId: string,
    action: 'freeze' | 'unfreeze' | 'set_plan' | 'delete_to_trash',
    extra?: { planTier?: CardPlanTier }
  ) => {
    const res = await callAdminEndpoint(
      '/api/admin/users/card-action',
      { cardId, action, ...extra },
      `card:${cardId}:${action}`
    );
    if (res?.ok) {
      setConfirmDeleteCardId(null);
      pushToast(
        action === 'delete_to_trash'
          ? isSw
            ? 'Kadi imefutwa kabisa kwa mtumiaji na kuhamishiwa Admin Trash.'
            : 'Card permanently deleted for user and archived to Admin Trash.'
          : isSw
          ? 'Mabadiliko ya kadi yamehifadhiwa.'
          : 'Card updated.',
        'success'
      );
      await loadDashboard();
    }
  };

  const handleWalletBlockToggle = async (walletAddress: string, blocked: boolean) => {
    const res = await callAdminEndpoint(
      '/api/admin/users/wallet-block',
      {
        walletAddress,
        blocked,
        reason: blocked
          ? 'Blocked via SafeWallet Admin Control Dashboard'
          : 'Unblocked via SafeWallet Admin Control Dashboard',
      },
      `wallet:${walletAddress}`
    );
    if (res?.ok) {
      pushToast(
        blocked
          ? isSw
            ? 'Wallet imezuiwa na kadi zake zimefungwa (frozen).'
            : 'Wallet blocked and associated cards frozen.'
          : isSw
          ? 'Zuio la wallet limeondolewa.'
          : 'Wallet unblocked.',
        'success'
      );
      await loadDashboard();
    }
  };

  const handlePartnerAction = async (
    partner: AdminPartnerRow,
    action:
      | 'approve'
      | 'reject'
      | 'suspend'
      | 'reactivate'
      | 'update_limits'
      | 'toggle_platform_withdrawals'
      | 'rotate_key'
      | 'delete_to_trash'
  ) => {
    const edits = partnerLimitEdits[partner.id];
    const extra: Record<string, unknown> = {};
    if (action === 'update_limits' && edits) {
      extra.dailyVolumeLimitUsd = Number(edits.daily);
      extra.maxSingleTxUsd = Number(edits.single);
    }
    if (action === 'toggle_platform_withdrawals') {
      extra.allowPlatformBalanceWithdrawals = partner.allowPlatformBalanceWithdrawals === false;
    }

    const res = await callAdminEndpoint<{ ok?: boolean; issuedApiKey?: string | null; error?: string }>(
      '/api/admin/partners/action',
      { partnerId: partner.id, action, ...extra },
      `partner:${partner.id}:${action}`
    );
    if (res?.ok) {
      setConfirmDeletePartnerId(null);
      if (res.issuedApiKey) {
        setIssuedKeyBanner({ partnerName: partner.businessName, apiKey: res.issuedApiKey });
      }
      pushToast(
        action === 'delete_to_trash'
          ? isSw
            ? `Partner "${partner.businessName}" amefutwa kabisa na kuhamishiwa Admin Trash.`
            : `Partner "${partner.businessName}" permanently deleted and archived to Admin Trash.`
          : isSw
          ? `Hatua "${action}" kwa ${partner.businessName} imekamilika.`
          : `Partner ${partner.businessName}: ${action} completed.`,
        'success'
      );
      await loadDashboard();
    }
  };

  const handleRestoreTrash = async (item: AdminTrashItem) => {
    const res = await callAdminEndpoint(
      '/api/admin/trash/restore',
      { trashId: item.id },
      `trash:restore:${item.id}`
    );
    if (res?.ok) {
      pushToast(
        isSw
          ? `"${item.label}" imerejeshwa kutoka Admin Trash.`
          : `"${item.label}" restored from Admin Trash.`,
        'success'
      );
      await loadDashboard();
    }
  };

  const handlePurgeTrash = async (trashId?: string, emptyAll = false) => {
    const res = await callAdminEndpoint(
      '/api/admin/trash/purge',
      { trashId, emptyAll, confirmPurge: true },
      emptyAll ? 'trash:empty' : `trash:purge:${trashId}`
    );
    if (res?.ok) {
      setConfirmPurgeTrashId(null);
      setConfirmEmptyTrash(false);
      pushToast(
        emptyAll
          ? isSw
            ? 'Admin Trash yote imesafishwa kabisa.'
            : 'Admin Trash permanently emptied.'
          : isSw
          ? 'Taarifa imefutwa kabisa kutoka Admin Trash.'
          : 'Item permanently destroyed from Admin Trash.',
        'success'
      );
      await loadDashboard();
    }
  };

  const q = search.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    const list = data?.users || [];
    if (!q) return list;
    return list.filter(
      (u) =>
        u.walletAddress.toLowerCase().includes(q) ||
        u.planTier.toLowerCase().includes(q) ||
        (u.blockedReason || '').toLowerCase().includes(q)
    );
  }, [data?.users, q]);

  const filteredCards = useMemo(() => {
    const list = data?.cards || [];
    if (!q) return list;
    return list.filter(
      (c) =>
        c.maskedPan.toLowerCase().includes(q) ||
        c.last4.includes(q) ||
        c.cardholderName.toLowerCase().includes(q) ||
        c.ownerWallet.toLowerCase().includes(q) ||
        c.planTier.toLowerCase().includes(q)
    );
  }, [data?.cards, q]);

  const filteredPartners = useMemo(() => {
    const list = data?.partners || [];
    return list.filter((p) => {
      if (partnerStatusFilter !== 'all' && p.status !== partnerStatusFilter) return false;
      if (!q) return true;
      return (
        p.businessName.toLowerCase().includes(q) ||
        p.websiteUrl.toLowerCase().includes(q) ||
        p.countryCode.toLowerCase().includes(q) ||
        p.treasuryWallet.toLowerCase().includes(q) ||
        p.treasuryCardNumber.toLowerCase().includes(q)
      );
    });
  }, [data?.partners, partnerStatusFilter, q]);

  const filteredTrash = useMemo(() => {
    const list = data?.trash || [];
    return list.filter((t) => {
      if (trashFilter === 'user_card' && t.itemType !== 'user_card') return false;
      if (trashFilter === 'partner_account' && t.itemType !== 'partner_account') return false;
      if (
        trashFilter === 'user_records' &&
        t.itemType !== 'user_contact' &&
        t.itemType !== 'user_wallet_record'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.label.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        t.reason.toLowerCase().includes(q) ||
        (t.ownerWallet || '').toLowerCase().includes(q)
      );
    });
  }, [data?.trash, trashFilter, q]);

  const modalContent = (
    <div className="fixed inset-0 z-[9999] bg-[#040308]/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-5xl h-[100dvh] sm:h-[90dvh] royal-aura-card bg-[#FAF8F4] dark:bg-[#0B0914] rounded-none sm:rounded-3xl border-0 sm:border border-amber-900/15 dark:border-amber-400/25 flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-3.5 sm:px-6 py-2.5 sm:py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#D49B28] to-[#F5C451] text-[#090612] flex items-center justify-center shrink-0">
              <Crown className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#18122B] dark:text-[#F8F5EE] truncate">
                {isSw ? 'Admin Control Dashboard' : 'Founder Admin Control Dashboard'}
              </h2>
              <p className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                {isSw
                  ? 'Udhibiti kamili wa Watumiaji, Partners, Usalama na Admin Trash'
                  : 'Secure master controls for Users, Cards, Partners, Audit Log & Admin Trash'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isFounderSignedIn && (
              <button
                type="button"
                onClick={() => void loadDashboard(fbUser, true)}
                disabled={loading}
                className="px-3 py-2 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] inline-flex items-center gap-1.5 hover:border-amber-400/50 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSw ? 'Onyesha Upya' : 'Refresh'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10 hover:text-amber-600 dark:hover:text-amber-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Auth Gate */}
        {!isFounderSignedIn ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-3xl bg-white dark:bg-[#120F1F] border border-amber-900/15 dark:border-amber-400/20 p-6 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-600 dark:text-amber-300 flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="font-display text-xl font-bold text-[#18122B] dark:text-[#F8F5EE]">
                {isSw ? 'Uthibitisho wa Founder Admin Unahitajika' : 'Founder Admin Authentication Required'}
              </h3>
              <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] leading-relaxed">
                {isSw
                  ? 'Dashibodi hii inalindwa na uthibitisho wa server. Ingia kwa akaunti iliyothibitishwa ya Founder Admin kufungua udhibiti wa watumiaji, partners na Admin Trash.'
                  : 'All Admin Control routes and Admin Trash records are strictly verified server-side. Sign in with the verified Founder Admin Google account to continue.'}
              </p>
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}
              <button
                type="button"
                onClick={() => void handleAdminSignIn()}
                disabled={signingIn}
                className="w-full h-11 rounded-xl royal-gold-cta font-bold text-sm disabled:opacity-50"
              >
                {signingIn
                  ? isSw
                    ? 'Inathibitisha...'
                    : 'Verifying...'
                  : isSw
                  ? 'Ingia kama Founder Admin (Google)'
                  : 'Sign In as Founder Admin (Google)'}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Tabs + Search */}
            <div className="px-3.5 sm:px-6 py-2 sm:py-3 border-b border-amber-900/10 dark:border-white/8 flex flex-col md:flex-row md:items-center justify-between gap-2 shrink-0 bg-white/50 dark:bg-[#0F0C1B]/80">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setShowCeoCouncilPage(true)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap bg-[#075E54] hover:bg-[#00A884] text-white transition-colors shrink-0"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>{isSw ? 'CEO AI Council (7)' : 'CEO AI Council (7)'}</span>
                </button>
                {(
                  [
                    { id: 'overview', label: isSw ? 'Muhtasari' : 'Overview', icon: ShieldCheck },
                    {
                      id: 'users',
                      label: `${isSw ? 'Watumiaji' : 'Users'} (${data?.overview.totalCards ?? 0})`,
                      icon: Users,
                    },
                    {
                      id: 'partners',
                      label: `Partners (${data?.overview.totalPartners ?? 0})`,
                      icon: Building2,
                    },
                    {
                      id: 'trash',
                      label: `Admin Trash (${data?.overview.trashCount ?? 0})`,
                      icon: Trash2,
                    },
                    { id: 'audit', label: isSw ? 'Audit Log' : 'Audit Log', icon: Activity },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#18122B]'
                          : 'text-[#6B5F7A] dark:text-[#A99EBE] hover:bg-amber-500/10'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {(activeTab === 'users' || activeTab === 'partners' || activeTab === 'trash') && (
                <div className="relative w-full md:w-64">
                  <Search className="w-3.5 h-3.5 text-[#8B7E96] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={isSw ? 'Tafuta wallet, kadi, partner...' : 'Search wallet, card, partner...'}
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-400"
                  />
                </div>
              )}
            </div>

            {/* One-Time Issued Partner API Key Banner */}
            {issuedKeyBanner && (
              <div className="mx-5 sm:mx-6 mt-3 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    {isSw
                      ? `API Key Mpya ya ${issuedKeyBanner.partnerName} (Inakili sasa — inaonekana mara moja tu)`
                      : `New Live API Key for ${issuedKeyBanner.partnerName} (Copy now — shown once)`}
                  </div>
                  <div className="font-mono text-xs text-[#18122B] dark:text-white break-all mt-0.5">
                    {issuedKeyBanner.apiKey}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(issuedKeyBanner.apiKey);
                      setCopiedKey(true);
                      setTimeout(() => setCopiedKey(false), 1800);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIssuedKeyBanner(null)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Main Scrollable Body */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-24 space-y-5">
              {errorMsg && (
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300 shrink-0 mb-2">
                  {errorMsg}
                </div>
              )}

              {loading && !data ? (
                <div className="py-16 text-center text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                  {isSw ? 'Inapakia Admin Control Dashboard...' : 'Loading Admin Control Dashboard...'}
                </div>
              ) : !data ? null : (
                <>
                  {/* TAB 1: OVERVIEW */}
                  {activeTab === 'overview' && (
                    <div className="space-y-5">
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                        <div className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15">
                          <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Watumiaji / Wallets' : 'Users / Wallets'}
                          </div>
                          <div className="font-display text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE] mt-1">
                            {data.overview.totalUsers}
                          </div>
                          <div className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5">
                            {data.overview.blockedWalletsCount} {isSw ? 'zimezuiwa' : 'blocked'}
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15">
                          <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Kadi za SW88 Hai' : 'Active SW88 Cards'}
                          </div>
                          <div className="font-display text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE] mt-1">
                            {data.overview.totalCards}
                          </div>
                          <div className="text-[11px] text-amber-600 dark:text-amber-300 mt-0.5">
                            ${data.overview.totalRealLiquidityUsd.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD · {data.overview.frozenCards} frozen
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15">
                          <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Global Partners' : 'Global Partners'}
                          </div>
                          <div className="font-display text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE] mt-1">
                            {data.overview.totalPartners}
                          </div>
                          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                            {data.overview.approvedPartners} active · {data.overview.pendingPartners} pending · {data.overview.suspendedPartners} suspended
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15">
                          <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">Admin Trash</div>
                          <div className="font-display text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE] mt-1">
                            {data.overview.trashCount}
                          </div>
                          <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                            {isSw ? 'Zilizofutwa na watumiaji/partners' : 'Archived permanent deletes'}
                          </div>
                        </div>
                      </div>

                      {/* Zero-Loss 3-Hour Auto-Update Engine Control */}
                      <div className="p-5 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            <ShieldCheck className="w-4 h-4" />
                            <span>
                              {isSw
                                ? `Zero-Loss Auto-Update (Kila Masaa ${data.autoUpdate.intervalHours})`
                                : `Zero-Loss Auto-Update Engine (Every ${data.autoUpdate.intervalHours} Hours)`}
                            </span>
                          </div>
                          <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                            Version <span className="font-mono text-[#18122B] dark:text-white">{data.autoUpdate.systemVersion}</span> · Cycle #{data.autoUpdate.cycleCount} · {data.autoUpdate.backupFilesCount} backup snapshots
                          </div>
                          <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">
                            Last run: {formatDateTime(data.autoUpdate.lastRunAt)} · Next scheduled: {formatDateTime(data.autoUpdate.nextRunAt)}
                          </div>
                          {data.liveSyncReport && (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              {isSw
                                ? `Live Sync: Firestore + aratraders.space (${data.liveSyncReport.publishedMirrorOk ? 'Imeunganishwa Live' : 'Firestore Live'}) · Partners: ${data.overview.totalPartners} · Kadi: ${data.overview.totalCards}`
                                : `Live Sync: Firestore + aratraders.space (${data.liveSyncReport.publishedMirrorOk ? 'Published Mirror Live' : 'Firestore Live'}) · Partners: ${data.overview.totalPartners} · Cards: ${data.overview.totalCards}`}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRunAutoUpdateNow()}
                          disabled={busyKey === 'system:autoupdate'}
                          className="px-4 py-2.5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-2 shrink-0 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busyKey === 'system:autoupdate' ? 'animate-spin' : ''}`} />
                          <span>{isSw ? 'Endesha Auto-Update & Backup Sasa' : 'Run Auto-Update & Backup Now'}</span>
                        </button>
                      </div>

                      {/* Permanent Single Treasury On-Chain Payout Key (SAFEWALLET_TREASURY_PAYOUT_KEY) */}
                      {(() => {
                        const isSecretActive = Boolean(data.treasuryPayout?.hasTreasuryPayoutKey);
                        const permanentAddr =
                          data.treasuryPayout?.treasuryPayoutAddress ||
                          data.treasuryPayout?.lockedPermanentAddress ||
                          vaultTreasuryKey?.address ||
                          null;
                        const isLockedSingleKey = Boolean(
                          isSecretActive || data.treasuryPayout?.isPermanentlyLocked || vaultTreasuryKey
                        );
                        return (
                          <div className="p-5 rounded-2xl bg-white dark:bg-[#131020] border border-amber-500/30 space-y-3.5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <KeyRound className="w-4 h-4 text-amber-600 dark:text-amber-300" />
                                  <span className="text-xs font-bold text-[#18122B] dark:text-[#F8F5EE]">
                                    {isSw
                                      ? 'Treasury Payout Key ya Kudumu (Moja Pekee — Haibadiliki)'
                                      : 'Single Permanent On-Chain Treasury Payout Key'}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                                      isSecretActive
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                                    }`}
                                  >
                                    hasTreasuryPayoutKey: {isSecretActive ? 'true' : 'false'}
                                  </span>
                                  {isLockedSingleKey && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                      <Lock className="w-3 h-3" />
                                      <span>{isSw ? 'IMEFUNGWA KUDUMU' : 'LOCKED PERMANENTLY'}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                                  {isSw
                                    ? 'Funguo moja ya kudumu kwa mfumo mzima wa SafeWallet Card on-chain (Ethereum, BSC, Polygon, Arbitrum, Avalanche) kwenda Binance, Trust Wallet na MetaMask.'
                                    : 'One single permanent signer for all SafeWallet Card on-chain payouts (Ethereum, BSC, Polygon, Arbitrum, Avalanche) to Binance, Trust Wallet & MetaMask.'}
                                </div>
                              </div>

                              {!isLockedSingleKey && vaultTreasuryLoaded && (
                                <button
                                  type="button"
                                  onClick={() => void handleGenerateTreasuryPayoutKey()}
                                  disabled={busyKey === 'treasury:generate_key'}
                                  className="px-4 py-2.5 rounded-xl bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#18122B] text-xs font-bold inline-flex items-center gap-2 shrink-0 hover:opacity-90 disabled:opacity-50"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                  <span>
                                    {busyKey === 'treasury:generate_key'
                                      ? isSw
                                        ? 'Inatengeneza...'
                                        : 'Creating...'
                                      : isSw
                                      ? 'Tengeneza Key Moja ya Kudumu'
                                      : 'Create Single Permanent Key'}
                                  </span>
                                </button>
                              )}
                            </div>

                            {permanentAddr ? (
                              <div className="p-3.5 rounded-xl bg-emerald-500/8 border border-emerald-500/25 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                      {isSecretActive
                                        ? isSw
                                          ? `Imewashwa Kudumu Kupitia Secret: ${data.treasuryPayout?.activeEnvVar || 'SAFEWALLET_TREASURY_PAYOUT_KEY'}`
                                          : `Active Permanently via Secret: ${data.treasuryPayout?.activeEnvVar || 'SAFEWALLET_TREASURY_PAYOUT_KEY'}`
                                        : isSw
                                        ? 'Anwani Moja ya Kudumu ya Hazina (Weka Secret kwenye Settings > Secrets ili iwashe true)'
                                        : 'Locked Permanent Treasury Address (Save key in Settings > Secrets to activate true)'}
                                    </div>
                                    <div className="font-mono text-xs text-[#18122B] dark:text-white break-all mt-0.5">
                                      {permanentAddr}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => copyTreasuryText('active_addr', permanentAddr)}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                                  >
                                    {copiedTreasuryField === 'active_addr' ? (
                                      <Check className="w-3 h-3" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>
                                      {copiedTreasuryField === 'active_addr'
                                        ? 'Copied'
                                        : isSw
                                        ? 'Nakili Anwani 0x'
                                        : 'Copy 0x Address'}
                                    </span>
                                  </button>
                                </div>

                                {(data.treasuryPayout?.onChainBalances || []).length > 0 && (
                                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                                    {(data.treasuryPayout?.onChainBalances || []).map((b) => (
                                      <div
                                        key={b.chainId}
                                        className="p-2 rounded-lg bg-white/80 dark:bg-[#0D0A16] border border-amber-900/10 dark:border-white/8 text-[11px]"
                                      >
                                        <div className="font-bold uppercase text-[#18122B] dark:text-white">
                                          {b.chainId}
                                        </div>
                                        <div className="font-mono text-[#4D425E] dark:text-[#CFC6DF]">
                                          {b.nativeBalance} {b.nativeSymbol}
                                        </div>
                                        {(b.usdtBalance > 0 || b.usdcBalance > 0) && (
                                          <div className="font-mono text-emerald-700 dark:text-emerald-400 text-[10px]">
                                            {b.usdtBalance > 0 ? `${b.usdtBalance} USDT` : ''}{' '}
                                            {b.usdcBalance > 0 ? `${b.usdcBalance} USDC` : ''}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="p-3 rounded-xl bg-amber-500/8 border border-amber-400/25 text-xs text-[#6B5F7A] dark:text-[#D5CBE3]">
                                {isSw
                                  ? 'Bonyeza "Tengeneza Key Moja ya Kudumu" mara moja pekee. Itafungwa kabisa kwenye mfumo na haitabadilika tena, kisha uiweke kwenye Settings > Secrets kwa jina SAFEWALLET_TREASURY_PAYOUT_KEY ili hasTreasuryPayoutKey isome true daima.'
                                  : 'Click "Create Single Permanent Key" once. It locks permanently into the system and will never regenerate—then save it in Settings > Secrets as SAFEWALLET_TREASURY_PAYOUT_KEY so hasTreasuryPayoutKey reads true permanently.'}
                              </div>
                            )}

                            {!isSecretActive && vaultTreasuryKey && (
                              <div className="p-4 rounded-xl bg-[#141022] border border-emerald-400/40 text-amber-50 space-y-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <div className="text-xs font-bold text-emerald-400">
                                      {isSw
                                        ? 'SAFEWALLET_TREASURY_PAYOUT_KEY Yako Moja ya Kudumu (Imefungwa Cloud Vault)'
                                        : 'Your Single Permanent SAFEWALLET_TREASURY_PAYOUT_KEY (Locked in Cloud Vault)'}
                                    </div>
                                    <div className="text-[11px] text-amber-200/80 mt-0.5">
                                      {isSw
                                        ? 'Hii ndiyo funguo moja tu ya kudumu na haibadiliki. Inakili ukaweke kwenye AI Studio Settings > Secrets kwa jina SAFEWALLET_TREASURY_PAYOUT_KEY.'
                                        : 'This single permanent key stays identical forever. Copy and paste it into AI Studio Settings > Secrets as SAFEWALLET_TREASURY_PAYOUT_KEY.'}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setRevealVaultTreasuryKey((v) => !v)}
                                    className="px-2.5 py-1.5 rounded-lg bg-white/10 text-amber-100 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 hover:bg-white/15"
                                  >
                                    {revealVaultTreasuryKey ? (
                                      <EyeOff className="w-3.5 h-3.5" />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" />
                                    )}
                                    <span>
                                      {revealVaultTreasuryKey
                                        ? isSw
                                          ? 'Ficha'
                                          : 'Hide'
                                        : isSw
                                        ? 'Onyesha Key'
                                        : 'Reveal Key'}
                                    </span>
                                  </button>
                                </div>

                                <div className="p-2.5 rounded-lg bg-black/40 border border-white/10 flex items-center justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="text-[10px] uppercase text-amber-300 font-bold">
                                      Secret Name: SAFEWALLET_TREASURY_PAYOUT_KEY
                                    </div>
                                    <div
                                      className={`font-mono text-xs text-white break-all mt-0.5 ${
                                        revealVaultTreasuryKey ? '' : 'blur-sm select-none'
                                      }`}
                                    >
                                      {revealVaultTreasuryKey
                                        ? vaultTreasuryKey.privateKey
                                        : '0x••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••'}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyTreasuryText('gen_priv', vaultTreasuryKey.privateKey)
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                                  >
                                    {copiedTreasuryField === 'gen_priv' ? (
                                      <Check className="w-3 h-3" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>
                                      {copiedTreasuryField === 'gen_priv'
                                        ? 'Copied'
                                        : isSw
                                        ? 'Nakili Key'
                                        : 'Copy Key'}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Live Worldwide Activity Feed (Instant 7 AI Inspection) */}
                      <div className="p-5 rounded-2xl bg-white dark:bg-[#131020] border border-emerald-500/25 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                            <Activity className="w-4 h-4" />
                            <span>
                              {isSw
                                ? 'Shughuli za Moja kwa Moja Duniani (7 AI Wanafuatilia Papo Hapo)'
                                : 'Live Worldwide Activity Feed (7 AI Instant Watch)'}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-[#6B5F7A] dark:text-[#9C91AD]">
                            {(data.globalActivityFeed || []).length} {isSw ? 'matukio halisi' : 'live events'}
                          </span>
                        </div>
                        {!data.globalActivityFeed || data.globalActivityFeed.length === 0 ? (
                          <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] py-3">
                            {isSw
                              ? 'Inasubiri shughuli za watumiaji duniani kote (kufungua akaunti, kadi, kutuma pesa, partner)...'
                              : 'Listening for real worldwide user activity (account signups, cards issued, transfers, deposits, partners)...'}
                          </div>
                        ) : (
                          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                            {data.globalActivityFeed.slice(0, 15).map((ev) => (
                              <div
                                key={ev.id}
                                className={`p-3 rounded-xl border text-xs space-y-1 ${
                                  ev.severity === 'critical'
                                    ? 'border-rose-500/35 bg-rose-500/10'
                                    : ev.severity === 'warning'
                                    ? 'border-amber-500/30 bg-amber-500/8'
                                    : 'border-amber-900/10 dark:border-amber-400/12 bg-[#FAF8F4] dark:bg-[#0D0A16]'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-bold text-[#18122B] dark:text-white">
                                      {ev.title}
                                    </span>
                                    {ev.region && (
                                      <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-mono text-[10px] font-bold">
                                        {ev.region}
                                      </span>
                                    )}
                                    {ev.aiInspected && (
                                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-bold">
                                        ✓ 7 AI Inspected
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] font-mono text-[#6B5F7A] dark:text-[#9C91AD]">
                                    {formatDateTime(ev.createdAt)}
                                  </span>
                                </div>
                                <div className="text-[#4D425E] dark:text-[#CFC6DF]">{ev.summary}</div>
                                <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                  {ev.aiVerdictNote}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Quick Navigation Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <button
                          type="button"
                          onClick={() => setActiveTab('users')}
                          className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15 hover:border-amber-400/50 text-left transition-colors"
                        >
                          <CreditCard className="w-5 h-5 text-amber-600 dark:text-amber-300 mb-2" />
                          <div className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                            {isSw ? 'Dhibiti Watumiaji & Kadi' : 'Manage Users & Cards'}
                          </div>
                          <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                            {isSw
                              ? 'Freeze/Unfreeze, badili VIP plan, zuia wallet au futa kadi.'
                              : 'Freeze/unfreeze cards, change plans, block wallets, or delete to trash.'}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActiveTab('partners')}
                          className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15 hover:border-amber-400/50 text-left transition-colors"
                        >
                          <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mb-2" />
                          <div className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                            {isSw ? 'Dhibiti Partners Wote' : 'Manage Global Partners'}
                          </div>
                          <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                            {isSw
                              ? 'Idhinisha, simamisha, badili limit, rotate API key au futa partner.'
                              : 'Approve, suspend, edit limits, rotate keys, or remove partners.'}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActiveTab('trash')}
                          className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15 hover:border-amber-400/50 text-left transition-colors"
                        >
                          <Trash2 className="w-5 h-5 text-rose-600 dark:text-rose-400 mb-2" />
                          <div className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                            {isSw ? 'Fungua Admin Trash' : 'Open Admin Trash'}
                          </div>
                          <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                            {isSw
                              ? 'Kagua, rejesha au futa moja kwa moja taarifa zilizofutwa.'
                              : 'Inspect, restore, or permanently destroy deleted user/partner items.'}
                          </div>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* TAB 2: USERS & CARDS */}
                  {activeTab === 'users' && (
                    <div className="space-y-6">
                      {/* Wallets Section */}
                      <div className="space-y-2.5">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B5F7A] dark:text-[#9C91AD]">
                          {isSw ? `Wallets za Watumiaji (${filteredUsers.length})` : `User Wallets (${filteredUsers.length})`}
                        </h3>
                        {filteredUsers.length === 0 ? (
                          <div className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-white/8 text-xs text-[#6B5F7A]">
                            {isSw ? 'Hakuna wallet iliyopatikana.' : 'No wallets found.'}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {filteredUsers.map((u) => (
                              <div
                                key={u.walletAddress}
                                className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-xs font-bold text-[#18122B] dark:text-[#F8F5EE]">
                                      {shortenAddress(u.walletAddress, 8)}
                                    </span>
                                    <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-300 uppercase">
                                      {u.planTier.replace('_', ' ')}
                                    </span>
                                    {u.isAdminFounder && (
                                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                        Founder
                                      </span>
                                    )}
                                    {u.blocked && (
                                      <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1">
                                        <Ban className="w-3 h-3" /> Blocked
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                                    {u.cardsCount} cards · Real Balance: ${u.totalBalanceUsd.toFixed(2)} USD · Funded: ${u.totalFundedUsd.toFixed(2)}
                                  </div>
                                </div>
                                {!u.isAdminFounder && (
                                  <button
                                    type="button"
                                    onClick={() => void handleWalletBlockToggle(u.walletAddress, !u.blocked)}
                                    disabled={busyKey === `wallet:${u.walletAddress}`}
                                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 ${
                                      u.blocked
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                        : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/25'
                                    }`}
                                  >
                                    {u.blocked ? <Unlock className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                                    <span>
                                      {u.blocked
                                        ? isSw
                                          ? 'Ondoa Zuio'
                                          : 'Unblock Wallet'
                                        : isSw
                                        ? 'Zuia Wallet'
                                        : 'Block Wallet'}
                                    </span>
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Cards Section */}
                      <div className="space-y-2.5">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B5F7A] dark:text-[#9C91AD]">
                          {isSw ? `Kadi Zote za SafeWallet (${filteredCards.length})` : `All SafeWallet Cards (${filteredCards.length})`}
                        </h3>
                        {filteredCards.length === 0 ? (
                          <div className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-white/8 text-xs text-[#6B5F7A]">
                            {isSw ? 'Hakuna kadi iliyopatikana.' : 'No cards found.'}
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {filteredCards.map((c) => (
                              <div
                                key={c.id}
                                className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-mono text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                                      {c.maskedPan}
                                    </span>
                                    <span className="text-xs font-semibold text-[#6B5F7A] dark:text-[#C8BED8]">
                                      {c.cardholderName}
                                    </span>
                                    {c.frozen && (
                                      <span className="text-[11px] font-bold text-sky-600 dark:text-sky-400 inline-flex items-center gap-1">
                                        <Snowflake className="w-3 h-3" /> Frozen
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                                    Wallet: <span className="font-mono">{shortenAddress(c.ownerWallet, 6)}</span> · Balance: <span className="font-semibold text-[#18122B] dark:text-white">${c.balanceUsd.toFixed(2)}</span> · Limits: ${c.dailyLimitUsd.toLocaleString()}/d · ${c.monthlyLimitUsd.toLocaleString()}/m
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <select
                                    value={c.planTier}
                                    onChange={(e) =>
                                      void handleCardAction(c.id, 'set_plan', {
                                        planTier: e.target.value as CardPlanTier,
                                      })
                                    }
                                    disabled={busyKey === `card:${c.id}:set_plan`}
                                    className="h-8 px-2.5 rounded-xl bg-[#F5F1E8] dark:bg-[#1B162C] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]"
                                  >
                                    <option value="starter">Starter (Free)</option>
                                    <option value="pro_vip">Pro VIP</option>
                                    <option value="premium_vip">Premium Black VIP</option>
                                  </select>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCardAction(c.id, c.frozen ? 'unfreeze' : 'freeze')
                                    }
                                    disabled={busyKey === `card:${c.id}:freeze` || busyKey === `card:${c.id}:unfreeze`}
                                    className="h-8 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/25 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] hover:bg-amber-500/10 inline-flex items-center gap-1.5"
                                  >
                                    <Snowflake className="w-3.5 h-3.5" />
                                    <span>{c.frozen ? (isSw ? 'Fungua' : 'Unfreeze') : isSw ? 'Funga' : 'Freeze'}</span>
                                  </button>

                                  {c.isPermanentTreasury || c.id === 'swadmin_treasury_permanent' ? (
                                    <span className="h-8 px-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1">
                                      <Crown className="w-3.5 h-3.5" />
                                      <span>{isSw ? 'Treasury ya Kudumu' : 'Permanent Treasury'}</span>
                                    </span>
                                  ) : confirmDeleteCardId === c.id ? (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => void handleCardAction(c.id, 'delete_to_trash')}
                                        disabled={busyKey === `card:${c.id}:delete_to_trash`}
                                        className="h-8 px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                                      >
                                        {isSw ? 'Thibitisha Futa' : 'Confirm Delete'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteCardId(null)}
                                        className="h-8 px-2.5 rounded-xl border border-amber-900/15 dark:border-white/15 text-xs"
                                      >
                                        {isSw ? 'Ghairi' : 'Cancel'}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteCardId(c.id)}
                                      className="h-8 px-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>{isSw ? 'Futa' : 'Delete'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* TAB 3: PARTNERS */}
                  {activeTab === 'partners' && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {(['all', 'pending_review', 'approved', 'suspended', 'rejected'] as const).map(
                          (st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setPartnerStatusFilter(st)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                partnerStatusFilter === st
                                  ? 'bg-[#18122B] text-amber-200 border-[#18122B] dark:bg-amber-400 dark:text-[#18122B]'
                                  : 'bg-white dark:bg-[#131020] text-[#6B5F7A] dark:text-[#A99EBE] border-amber-900/12 dark:border-white/10'
                              }`}
                            >
                              {st === 'all' ? (isSw ? 'Wote' : 'All') : st.replace('_', ' ')}
                            </button>
                          )
                        )}
                      </div>

                      {filteredPartners.length === 0 ? (
                        <div className="p-6 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-white/8 text-center text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                          {isSw ? 'Hakuna partner aliyepatikana.' : 'No partner accounts found.'}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {filteredPartners.map((p) => {
                            const edits = partnerLimitEdits[p.id] || {
                              daily: String(p.dailyVolumeLimitUsd),
                              single: String(p.maxSingleTxUsd),
                            };
                            const platformWdOn = p.allowPlatformBalanceWithdrawals !== false;
                            return (
                              <div
                                key={p.id}
                                className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15 space-y-3"
                              >
                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-display text-base font-bold text-[#18122B] dark:text-[#F8F5EE]">
                                        {p.businessName}
                                      </span>
                                      <span
                                        className={`text-[11px] font-bold uppercase ${
                                          p.status === 'approved'
                                            ? 'text-emerald-600 dark:text-emerald-400'
                                            : p.status === 'pending_review'
                                            ? 'text-amber-600 dark:text-amber-300'
                                            : 'text-rose-600 dark:text-rose-400'
                                        }`}
                                      >
                                        {p.status.replace('_', ' ')}
                                      </span>
                                      <span className="font-mono text-[11px] text-[#6B5F7A]">
                                        {p.countryCode} · {p.category}
                                      </span>
                                    </div>
                                    <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5 break-all">
                                      {p.websiteUrl} · {p.contactEmail} · Treasury: <span className="font-mono">{p.treasuryCardNumber}</span>
                                    </div>
                                    <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] mt-1">
                                      Charges: ${p.totalChargesUsd.toFixed(2)} · Payouts: ${p.totalPayoutsUsd.toFixed(2)} · Platform Receivable: ${(p.platformSettlementOwedUsd || 0).toFixed(2)} · Fraud Blocks: {p.blockedFraudCount}
                                    </div>
                                  </div>
                                </div>

                                {/* Limit Inputs + Controls */}
                                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-900/8 dark:border-white/8">
                                  <div className="flex items-center gap-1.5 text-xs">
                                    <span className="text-[#6B5F7A]">Daily $:</span>
                                    <input
                                      type="number"
                                      value={edits.daily}
                                      onChange={(e) =>
                                        setPartnerLimitEdits((prev) => ({
                                          ...prev,
                                          [p.id]: { ...edits, daily: e.target.value },
                                        }))
                                      }
                                      className="w-24 h-8 px-2 rounded-lg bg-[#F5F1E8] dark:bg-[#1B162C] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono"
                                    />
                                    <span className="text-[#6B5F7A]">Max Tx $:</span>
                                    <input
                                      type="number"
                                      value={edits.single}
                                      onChange={(e) =>
                                        setPartnerLimitEdits((prev) => ({
                                          ...prev,
                                          [p.id]: { ...edits, single: e.target.value },
                                        }))
                                      }
                                      className="w-20 h-8 px-2 rounded-lg bg-[#F5F1E8] dark:bg-[#1B162C] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void handlePartnerAction(p, 'update_limits')}
                                      disabled={busyKey === `partner:${p.id}:update_limits`}
                                      className="h-8 px-2.5 rounded-lg border border-amber-900/15 dark:border-amber-400/25 text-xs font-semibold hover:bg-amber-500/10"
                                    >
                                      {isSw ? 'Hifadhi' : 'Save'}
                                    </button>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                                    {p.status !== 'approved' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handlePartnerAction(
                                            p,
                                            p.status === 'suspended' ? 'reactivate' : 'approve'
                                          )
                                        }
                                        className="h-8 px-3 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>{p.status === 'suspended' ? 'Reactivate' : 'Approve'}</span>
                                      </button>
                                    )}
                                    {p.status === 'approved' && (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() => void handlePartnerAction(p, 'rotate_key')}
                                          className="h-8 px-2.5 rounded-xl border border-amber-900/15 dark:border-amber-400/25 text-xs font-semibold inline-flex items-center gap-1"
                                        >
                                          <KeyRound className="w-3.5 h-3.5" />
                                          <span>Rotate Key</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handlePartnerAction(p, 'suspend')}
                                          className="h-8 px-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1"
                                        >
                                          <ShieldAlert className="w-3.5 h-3.5" />
                                          <span>Suspend</span>
                                        </button>
                                      </>
                                    )}
                                    <span className="h-8 px-2.5 rounded-xl text-xs font-semibold border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 inline-flex items-center">
                                      {isSw ? 'Platform WD: ON Kudumu' : 'Platform WD: Permanent ON'}
                                    </span>
                                    {confirmDeletePartnerId === p.id ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => void handlePartnerAction(p, 'delete_to_trash')}
                                          className="h-8 px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                                        >
                                          {isSw ? 'Thibitisha Futa' : 'Confirm Delete'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeletePartnerId(null)}
                                          className="h-8 px-2 rounded-xl border border-amber-900/15 dark:border-white/15 text-xs"
                                        >
                                          {isSw ? 'Ghairi' : 'Cancel'}
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeletePartnerId(p.id)}
                                        className="h-8 px-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>{isSw ? 'Futa' : 'Delete'}</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 4: ADMIN TRASH */}
                  {activeTab === 'trash' && (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              { id: 'all', label: isSw ? 'Zote' : 'All' },
                              { id: 'user_card', label: isSw ? 'Kadi za Watumiaji' : 'User Cards' },
                              { id: 'partner_account', label: 'Partners' },
                              { id: 'user_records', label: isSw ? 'Taarifa za Watumiaji' : 'User Records' },
                            ] as const
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setTrashFilter(f.id)}
                              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                trashFilter === f.id
                                  ? 'bg-[#18122B] text-amber-200 border-[#18122B] dark:bg-amber-400 dark:text-[#18122B]'
                                  : 'bg-white dark:bg-[#131020] text-[#6B5F7A] dark:text-[#A99EBE] border-amber-900/12 dark:border-white/10'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>

                        {data.trash.length > 0 && (
                          confirmEmptyTrash ? (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handlePurgeTrash(undefined, true)}
                                disabled={busyKey === 'trash:empty'}
                                className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                              >
                                {isSw ? 'Thibitisha Safisha Trash Yote' : 'Confirm Empty All Trash'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmEmptyTrash(false)}
                                className="px-2.5 py-1.5 rounded-xl border border-amber-900/15 dark:border-white/15 text-xs"
                              >
                                {isSw ? 'Ghairi' : 'Cancel'}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmEmptyTrash(true)}
                              className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{isSw ? 'Safisha Admin Trash' : 'Empty Admin Trash'}</span>
                            </button>
                          )
                        )}
                      </div>

                      <div className="p-3.5 rounded-2xl bg-amber-500/8 border border-amber-400/25 text-xs text-[#6B5F7A] dark:text-[#D5CBE3] flex items-start gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0 mt-0.5" />
                        <span>
                          {isSw
                            ? 'Kila kitu kilichofutwa na mtumiaji au partner kimefutwa kabisa upande wao na hakitarejea kwao, lakini nakala yake salama huhifadhiwa hapa kwenye Admin Trash kwa ukaguzi, urejeshaji wa Admin pekee, au ufuta wa mwisho.'
                            : 'Every item deleted by a user or partner is permanently gone on their side and blocked from auto-hydration, while archived securely here in Admin Trash for Founder Admin inspection, recovery, or final destruction.'}
                        </span>
                      </div>

                      {filteredTrash.length === 0 ? (
                        <div className="p-8 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-white/8 text-center text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                          {isSw ? 'Admin Trash ni tupu.' : 'Admin Trash is empty.'}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {filteredTrash.map((item) => {
                            const canRestore =
                              item.itemType === 'user_card' || item.itemType === 'partner_account';
                            const isExpanded = expandedTrashId === item.id;
                            return (
                              <div
                                key={item.id}
                                className="p-4 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-amber-400/15 space-y-2.5"
                              >
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                                        {item.label}
                                      </span>
                                      <span className="text-[11px] font-mono uppercase text-amber-600 dark:text-amber-300">
                                        {item.itemType.replace('_', ' ')}
                                      </span>
                                      <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                        Deleted by {item.deletedBy}
                                      </span>
                                    </div>
                                    <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                                      {item.subtitle || item.originalId} · {formatDateTime(item.deletedAt)}
                                    </div>
                                    <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                                      {item.reason}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedTrashId(isExpanded ? null : item.id)
                                      }
                                      className="h-8 px-2.5 rounded-xl border border-amber-900/15 dark:border-white/15 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]"
                                    >
                                      {isExpanded ? (isSw ? 'Ficha' : 'Hide') : isSw ? 'Kagua' : 'Inspect'}
                                    </button>
                                    {canRestore && (
                                      <button
                                        type="button"
                                        onClick={() => void handleRestoreTrash(item)}
                                        disabled={busyKey === `trash:restore:${item.id}`}
                                        className="h-8 px-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5" />
                                        <span>{isSw ? 'Rejesha' : 'Restore'}</span>
                                      </button>
                                    )}
                                    {confirmPurgeTrashId === item.id ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => void handlePurgeTrash(item.id, false)}
                                          disabled={busyKey === `trash:purge:${item.id}`}
                                          className="h-8 px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold"
                                        >
                                          {isSw ? 'Futa Moja kwa Moja' : 'Destroy Forever'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmPurgeTrashId(null)}
                                          className="h-8 px-2 rounded-xl border border-amber-900/15 dark:border-white/15 text-xs"
                                        >
                                          {isSw ? 'Ghairi' : 'Cancel'}
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmPurgeTrashId(item.id)}
                                        className="h-8 px-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                        <span>{isSw ? 'Futa Kabisa' : 'Purge'}</span>
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {isExpanded && (
                                  <pre className="p-3 rounded-xl bg-[#141022] text-amber-100 text-[11px] font-mono overflow-x-auto max-h-56">
                                    {JSON.stringify(item.payload, null, 2)}
                                  </pre>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 5: AUDIT LOG */}
                  {activeTab === 'audit' && (
                    <div className="space-y-2">
                      {data.auditLogs.length === 0 ? (
                        <div className="p-6 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-white/8 text-center text-xs text-[#6B5F7A]">
                          {isSw ? 'Hakuna kumbukumbu za ukaguzi bado.' : 'No security audit entries yet.'}
                        </div>
                      ) : (
                        data.auditLogs.map((log) => (
                          <div
                            key={log.id}
                            className="p-3.5 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/12 dark:border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs">
                                <Shield className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 shrink-0" />
                                <span className="font-mono font-bold text-[#18122B] dark:text-[#F8F5EE]">
                                  {log.action}
                                </span>
                                <span className="text-[#6B5F7A] dark:text-[#9C91AD]">
                                  · {log.actorEmail}
                                </span>
                              </div>
                              <div className="text-xs text-[#6B5F7A] dark:text-[#C8BED8] mt-0.5">
                                {log.summary}
                              </div>
                            </div>
                            <span className="text-[11px] font-mono text-[#8B7E96] shrink-0">
                              {formatDateTime(log.createdAt)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                </>
              )}
            </div>
          </>
        )}
      </div>
      {showCeoCouncilPage && (
        <CeoAiCouncilPage
          onClose={() => {
            setShowCeoCouncilPage(false);
            void loadDashboard(fbUser);
          }}
          onAfterServerAction={() => void loadDashboard(fbUser)}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
