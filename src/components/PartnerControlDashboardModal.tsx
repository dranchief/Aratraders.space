import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  Building2,
  Check,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Trash2,
  Webhook,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { useWallet } from '../context/WalletContext';
import { shortenAddress } from '../utils/cryptoEngine';

type PartnerTab = 'overview' | 'profile' | 'treasury' | 'credentials' | 'transactions';
type PartnerCategory = 'ecommerce' | 'gaming' | 'saas' | 'fintech' | 'marketplace' | 'services';

interface TreasuryCardSummary {
  id: string;
  cardholderName: string;
  maskedPan: string;
  last4: string;
  planTier: string;
  balanceUsd: number;
  frozen: boolean;
}

interface SelfPartnerRecord {
  id: string;
  businessName: string;
  legalEntity: string;
  countryCode: string;
  category: PartnerCategory;
  websiteUrl: string;
  webhookUrl?: string;
  contactEmail: string;
  supportEmail?: string;
  treasuryWallet: string;
  treasuryCardId: string;
  treasuryCardNumber: string;
  status: 'approved';
  approvalSource?: 'admin' | 'auto_24h';
  approvedAt?: number;
  apiKeyPrefix?: string;
  webhookSecretPrefix?: string;
  dailyVolumeLimitUsd: number;
  maxSingleTxUsd: number;
  adminCapDailyVolumeUsd: number;
  adminCapMaxSingleTxUsd: number;
  dailyProcessedUsd: number;
  totalChargesCount: number;
  totalChargesUsd: number;
  totalPayoutsCount: number;
  totalPayoutsUsd: number;
  allowPlatformBalanceWithdrawals?: boolean;
  settlementSource?: 'auto' | 'treasury_card' | 'platform_balance' | 'platform_withdrawal';
  platformSettlementOwedUsd?: number;
  blockedFraudCount: number;
  selfPaused: boolean;
  selfPausedReason?: string;
  allowedOrigins: string[];
  lastWebhookTestAt?: number;
  lastWebhookTestStatus?: string;
  adminReviewNote?: string;
  createdAt: number;
  updatedAt: number;
  envVars: Record<string, string>;
  envBlock: string;
  treasuryCardSnapshot: TreasuryCardSummary | null;
  eligibleTreasuryCards: TreasuryCardSummary[];
}

interface PartnerMerchantTx {
  id: string;
  partnerId: string;
  businessName: string;
  type: 'charge' | 'payout' | 'credit';
  cardLast4?: string;
  amountUsd: number;
  feeUsd?: number;
  status: string;
  reference?: string;
  description?: string;
  createdAt: number;
}

interface PartnerDashboardPayload {
  ok: boolean;
  ownerEmail: string;
  apiUrl: string;
  endpoints: {
    chargeUrl: string;
    payoutUrl: string;
    creditUrl: string;
    statusUrl: string;
    guidelinesUrl: string;
  };
  partners: SelfPartnerRecord[];
  transactions: PartnerMerchantTx[];
  error?: string;
}

function formatDateTime(ts?: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '—';
  }
}

function formatUsd(val?: number): string {
  const num = Number(val || 0);
  return `$${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Neutralize CSV formula injection (=, +, -, @, tab, CR)
function sanitizeCsvCell(raw: unknown): string {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function PartnerControlDashboardModal({
  onClose,
  onPartnerListChanged,
}: {
  onClose: () => void;
  onPartnerListChanged?: () => void;
}) {
  const { language, pushToast } = useWallet();
  const isSw = language === 'sw';

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<PartnerDashboardPayload | null>(null);
  const [activeTab, setActiveTab] = useState<PartnerTab>('overview');
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('');

  // Action & one-time secret reveal states
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingControls, setSavingControls] = useState(false);
  const [rotatingApiKey, setRotatingApiKey] = useState(false);
  const [rotatingWebhookSecret, setRotatingWebhookSecret] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [deletingPartner, setDeletingPartner] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [revealedApiKey, setRevealedApiKey] = useState<string | null>(null);
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Editable profile form state (bound to selectedPartner)
  const [formBusinessName, setFormBusinessName] = useState('');
  const [formLegalEntity, setFormLegalEntity] = useState('');
  const [formCountryCode, setFormCountryCode] = useState('');
  const [formCategory, setFormCategory] = useState<PartnerCategory>('ecommerce');
  const [formContactEmail, setFormContactEmail] = useState('');
  const [formSupportEmail, setFormSupportEmail] = useState('');
  const [formWebsiteUrl, setFormWebsiteUrl] = useState('');
  const [formWebhookUrl, setFormWebhookUrl] = useState('');
  const [formAllowedOriginsText, setFormAllowedOriginsText] = useState('');

  // Editable operational controls state
  const [ctrlTreasuryCardId, setCtrlTreasuryCardId] = useState('');
  const [ctrlDailyLimit, setCtrlDailyLimit] = useState('');
  const [ctrlMaxSingleTx, setCtrlMaxSingleTx] = useState('');
  const [ctrlAllowWithdrawals, setCtrlAllowWithdrawals] = useState(true);
  const [ctrlSettlementSource, setCtrlSettlementSource] = useState<
    'auto' | 'treasury_card' | 'platform_balance' | 'platform_withdrawal'
  >('auto');
  const [ctrlSelfPaused, setCtrlSelfPaused] = useState(false);
  const [ctrlSelfPausedReason, setCtrlSelfPausedReason] = useState('');

  // Transactions filter state
  const [txSearch, setTxSearch] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState<'all' | 'charge' | 'payout'>('all');

  const getIdToken = useCallback(async (): Promise<string | null> => {
    const user = auth.currentUser;
    if (!user) return null;
    try {
      return await user.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      if (!token) {
        setErrorMsg(
          isSw
            ? 'Tafadhali ingia kwa Google Cloud Sync ili kufungua Partner Dashboard yako.'
            : 'Please sign in with Google Cloud Sync to open your Partner Dashboard.'
        );
        setLoading(false);
        return;
      }
      const res = await fetch('/api/partners/self/dashboard', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ firebaseIdToken: token }),
      });
      const json = (await res.json()) as PartnerDashboardPayload;
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || 'Unable to load Partner Dashboard.');
        setData(null);
      } else {
        setData(json);
        setSelectedPartnerId((prev) => {
          if (prev && json.partners.some((p) => p.id === prev)) return prev;
          return json.partners[0]?.id || '';
        });
      }
    } catch {
      setErrorMsg(isSw ? 'Hitilafu ya mtandao wakati wa kupakia Partner Dashboard.' : 'Network error loading Partner Dashboard.');
    } finally {
      setLoading(false);
    }
  }, [getIdToken, isSw]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const activePartner = useMemo(() => {
    if (!data?.partners.length) return null;
    return data.partners.find((p) => p.id === selectedPartnerId) || data.partners[0];
  }, [data, selectedPartnerId]);

  // Sync form fields whenever selected partner changes or refreshes
  useEffect(() => {
    if (!activePartner) return;
    setFormBusinessName(activePartner.businessName || '');
    setFormLegalEntity(activePartner.legalEntity || '');
    setFormCountryCode(activePartner.countryCode || 'US');
    setFormCategory(activePartner.category || 'ecommerce');
    setFormContactEmail(activePartner.contactEmail || '');
    setFormSupportEmail(activePartner.supportEmail || '');
    setFormWebsiteUrl(activePartner.websiteUrl || '');
    setFormWebhookUrl(activePartner.webhookUrl || '');
    setFormAllowedOriginsText((activePartner.allowedOrigins || []).join('\n'));

    setCtrlTreasuryCardId(activePartner.treasuryCardId || '');
    setCtrlDailyLimit(String(activePartner.dailyVolumeLimitUsd || 10000));
    setCtrlMaxSingleTx(String(activePartner.maxSingleTxUsd || 2500));
    setCtrlAllowWithdrawals(activePartner.allowPlatformBalanceWithdrawals !== false);
    setCtrlSettlementSource(activePartner.settlementSource || 'auto');
    setCtrlSelfPaused(Boolean(activePartner.selfPaused));
    setCtrlSelfPausedReason(activePartner.selfPausedReason || '');
    setConfirmDelete(false);
  }, [activePartner]);

  const partnerTransactions = useMemo(() => {
    if (!data || !activePartner) return [];
    const q = txSearch.trim().toLowerCase();
    return data.transactions.filter((tx) => {
      if (tx.partnerId !== activePartner.id) return false;
      if (txTypeFilter === 'charge' && tx.type !== 'charge') return false;
      if (txTypeFilter === 'payout' && tx.type === 'charge') return false;
      if (q) {
        const hay = `${tx.id} ${tx.reference || ''} ${tx.description || ''} ${tx.cardLast4 || ''} ${tx.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, activePartner, txSearch, txTypeFilter]);

  const handleCopy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(label);
      pushToast(isSw ? `Imenakiliwa: ${label}` : `Copied ${label}`, 'success');
      setTimeout(() => setCopiedKey((prev) => (prev === label ? null : prev)), 1800);
    } catch {
      pushToast(isSw ? 'Imeshindwa kunakili' : 'Copy failed', 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePartner) return;
    setSavingProfile(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in required');
      const allowedOrigins = formAllowedOriginsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/partners/self/update-profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firebaseIdToken: token,
          partnerId: activePartner.id,
          businessName: formBusinessName,
          legalEntity: formLegalEntity,
          countryCode: formCountryCode,
          category: formCategory,
          contactEmail: formContactEmail,
          supportEmail: formSupportEmail,
          websiteUrl: formWebsiteUrl,
          webhookUrl: formWebhookUrl,
          allowedOrigins,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Failed to update business profile.', 'error');
      } else {
        pushToast(
          isSw ? 'Taarifa za biashara zimehifadhiwa.' : 'Partner profile updated successfully.',
          'success'
        );
        await loadDashboard();
      }
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error saving profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveControls = async (override?: { selfPaused?: boolean; selfPausedReason?: string }) => {
    if (!activePartner) return;
    setSavingControls(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in required');

      const nextPaused = typeof override?.selfPaused === 'boolean' ? override.selfPaused : ctrlSelfPaused;
      const nextReason =
        typeof override?.selfPausedReason === 'string' ? override.selfPausedReason : ctrlSelfPausedReason;

      const res = await fetch('/api/partners/self/update-controls', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firebaseIdToken: token,
          partnerId: activePartner.id,
          treasuryCardId: ctrlTreasuryCardId,
          dailyVolumeLimitUsd: Number(ctrlDailyLimit),
          maxSingleTxUsd: Number(ctrlMaxSingleTx),
          allowPlatformBalanceWithdrawals: ctrlAllowWithdrawals,
          settlementSource: ctrlSettlementSource,
          selfPaused: nextPaused,
          selfPausedReason: nextReason,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Failed to save operational controls.', 'error');
      } else {
        pushToast(
          isSw ? 'Mipangilio ya uendeshaji imehifadhiwa.' : 'Partner operational controls saved.',
          'success'
        );
        await loadDashboard();
      }
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error saving controls.', 'error');
    } finally {
      setSavingControls(false);
    }
  };

  const handleRotateApiKey = async () => {
    if (!activePartner) return;
    setRotatingApiKey(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in required');
      const res = await fetch('/api/partners/rotate-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseIdToken: token,
          partnerId: activePartner.id,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; issuedApiKey?: string; error?: string };
      if (!res.ok || !json.ok || !json.issuedApiKey) {
        pushToast(json.error || 'Unable to rotate API key.', 'error');
      } else {
        setRevealedApiKey(json.issuedApiKey);
        pushToast(
          isSw ? 'API Key mpya imetolewa — inakili sasa.' : 'New live API key issued — copy it now.',
          'success'
        );
        await loadDashboard();
      }
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error rotating API key.', 'error');
    } finally {
      setRotatingApiKey(false);
    }
  };

  const handleRotateWebhookSecret = async () => {
    if (!activePartner) return;
    setRotatingWebhookSecret(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in required');
      const res = await fetch('/api/partners/self/rotate-webhook-secret', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firebaseIdToken: token,
          partnerId: activePartner.id,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        issuedWebhookSecret?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.issuedWebhookSecret) {
        pushToast(json.error || 'Unable to rotate webhook secret.', 'error');
      } else {
        setRevealedWebhookSecret(json.issuedWebhookSecret);
        pushToast(
          isSw ? 'Webhook Signing Secret mpya imetolewa.' : 'New webhook signing secret issued.',
          'success'
        );
        await loadDashboard();
      }
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error rotating webhook secret.', 'error');
    } finally {
      setRotatingWebhookSecret(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!activePartner) return;
    setTestingWebhook(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in required');
      const res = await fetch('/api/partners/self/test-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firebaseIdToken: token,
          partnerId: activePartner.id,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        statusLabel?: string;
        error?: string;
      };
      if (json.ok) {
        pushToast(
          isSw
            ? `Webhook inafanya kazi: ${json.statusLabel || '200 OK'}`
            : `Webhook ping succeeded: ${json.statusLabel || '200 OK'}`,
          'success'
        );
      } else {
        pushToast(json.error || json.statusLabel || 'Webhook test failed.', 'error');
      }
      await loadDashboard();
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error testing webhook.', 'error');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleExportCsv = () => {
    if (!activePartner || partnerTransactions.length === 0) return;
    const headers = ['Transaction ID', 'Timestamp', 'Type', 'Card Last4', 'Amount USD', 'Status', 'Reference', 'Description'];
    const rows = partnerTransactions.map((tx) => [
      sanitizeCsvCell(tx.id),
      sanitizeCsvCell(new Date(tx.createdAt).toISOString()),
      sanitizeCsvCell(tx.type),
      sanitizeCsvCell(tx.cardLast4 || ''),
      sanitizeCsvCell(Number(tx.amountUsd || 0).toFixed(2)),
      sanitizeCsvCell(tx.status),
      sanitizeCsvCell(tx.reference || ''),
      sanitizeCsvCell(tx.description || ''),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `safewallet-partner-${activePartner.id}-transactions.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    pushToast(
      isSw ? 'Ripoti ya CSV imepakuliwa.' : 'Partner transactions CSV exported.',
      'success'
    );
  };

  const handlePermanentDeletePartner = async () => {
    if (!activePartner) return;
    setDeletingPartner(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in required');
      const res = await fetch(`/api/partners/${encodeURIComponent(activePartner.id)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          firebaseIdToken: token,
          confirmDelete: true,
          reason: 'Partner permanently deleted their account from Settings Partner Dashboard',
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Failed to delete partner account.', 'error');
      } else {
        pushToast(
          isSw
            ? 'Akaunti ya Partner imefutwa moja kwa moja na API Key imezimwa.'
            : 'Partner account permanently deleted and API key revoked.',
          'info'
        );
        onPartnerListChanged?.();
        const remaining = (data?.partners || []).filter((p) => p.id !== activePartner.id);
        if (remaining.length === 0) {
          onClose();
        } else {
          setSelectedPartnerId(remaining[0].id);
          await loadDashboard();
        }
      }
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error deleting partner account.', 'error');
    } finally {
      setDeletingPartner(false);
    }
  };

  const resolvedEnvVars = useMemo(() => {
    if (!activePartner) return {};
    const base = { ...(activePartner.envVars || {}) };
    if (revealedApiKey) {
      base.SAFEWALLET_API_KEY = revealedApiKey;
    }
    return base;
  }, [activePartner, revealedApiKey]);

  const resolvedEnvBlock = useMemo(() => {
    return Object.entries(resolvedEnvVars)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
  }, [resolvedEnvVars]);

  const dailyUsagePct = useMemo(() => {
    if (!activePartner || !activePartner.dailyVolumeLimitUsd) return 0;
    return Math.min(100, Math.round((activePartner.dailyProcessedUsd / activePartner.dailyVolumeLimitUsd) * 100));
  }, [activePartner]);

  const tabs: Array<{ id: PartnerTab; label: string }> = [
    { id: 'overview', label: isSw ? 'Muhtasari' : 'Overview' },
    { id: 'profile', label: isSw ? 'Biashara & Webhook' : 'Profile & Webhook' },
    { id: 'treasury', label: isSw ? 'Treasury & Vikomo' : 'Treasury & Limits' },
    { id: 'credentials', label: isSw ? 'API Keys & .env' : 'API & Credentials' },
    { id: 'transactions', label: isSw ? 'Miamala & CSV' : 'Transactions' },
  ];

  const modalContent = (
    <div className="fixed inset-0 z-[9999] bg-[#040308]/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-5xl bg-[#FAF8F4] dark:bg-[#0D0B17] rounded-none sm:rounded-3xl border-0 sm:border border-amber-900/15 dark:border-amber-400/20 h-[100dvh] sm:h-auto sm:max-h-[92dvh] flex flex-col overflow-hidden">
        {/* TOP HEADER */}
        <div className="px-6 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {isSw ? 'Partner Self-Control Workspace' : 'Partner Self-Control Workspace'}
              </span>
              {activePartner && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                    {activePartner.id}
                  </span>
                </>
              )}
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE] truncate mt-0.5">
              {activePartner
                ? activePartner.businessName
                : isSw
                  ? 'Partner Control Dashboard'
                  : 'Partner Control Dashboard'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {data && data.partners.length > 1 && (
              <select
                value={selectedPartnerId}
                onChange={(e) => {
                  setSelectedPartnerId(e.target.value);
                  setRevealedApiKey(null);
                  setRevealedWebhookSecret(null);
                }}
                aria-label="Select partner account"
                className="h-9 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
              >
                {data.partners.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.businessName} ({p.countryCode})
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={loading}
              aria-label="Refresh dashboard"
              className="h-9 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] hover:bg-amber-500/10 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{isSw ? 'Onyesha Upya' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Partner Dashboard"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#6B5F7A] dark:text-[#9C91AD] hover:bg-amber-500/10 hover:text-[#18122B] dark:hover:text-[#F8F5EE]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* NAVIGATION TABS */}
        {activePartner && (
          <div className="px-6 py-2.5 border-b border-amber-900/10 dark:border-white/8 flex items-center gap-1 overflow-x-auto">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#090612]'
                    : 'text-[#6B5F7A] dark:text-[#9C91AD] hover:text-[#18122B] dark:hover:text-[#F8F5EE] hover:bg-amber-950/[0.04] dark:hover:bg-white/[0.05]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        {/* CONTENT BODY */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 pb-14 space-y-6">
          {loading && !data && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-2xl bg-amber-950/[0.04] dark:bg-white/[0.04] animate-pulse"
                  />
                ))}
              </div>
              <div className="h-44 rounded-2xl bg-amber-950/[0.04] dark:bg-white/[0.04] animate-pulse" />
            </div>
          )}

          {!loading && errorMsg && (
            <div className="p-6 rounded-2xl border border-rose-500/25 bg-rose-500/5 text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" />
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                {errorMsg}
              </div>
              <button
                type="button"
                onClick={() => void loadDashboard()}
                className="px-4 py-2 rounded-xl bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#090612] text-xs font-semibold"
              >
                {isSw ? 'Jaribu Tena' : 'Try Again'}
              </button>
            </div>
          )}

          {activePartner && (
            <>
              {/* ONE-TIME REVEALED SECRETS BANNERS */}
              {revealedApiKey && (
                <div className="p-4 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <KeyRound className="w-4 h-4 shrink-0" />
                      <span>
                        {isSw
                          ? 'SAFEWALLET_API_KEY mpya (inakili sasa — huonekana mara moja pekee)'
                          : 'New live SAFEWALLET_API_KEY (copy now — shown once only)'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('SAFEWALLET_API_KEY', revealedApiKey)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{isSw ? 'Nakili Key' : 'Copy Key'}</span>
                    </button>
                  </div>
                  <div className="font-mono text-xs break-all text-emerald-950 dark:text-emerald-100 select-all">
                    {revealedApiKey}
                  </div>
                </div>
              )}

              {revealedWebhookSecret && (
                <div className="p-4 rounded-2xl border border-amber-500/35 bg-amber-500/10 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
                      <Webhook className="w-4 h-4 shrink-0" />
                      <span>
                        {isSw
                          ? 'Webhook Signing Secret mpya (inakili sasa — kwa X-SafeWallet-Signature)'
                          : 'New Webhook Signing Secret (copy now — used for X-SafeWallet-Signature)'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopy('WEBHOOK_SECRET', revealedWebhookSecret)}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{isSw ? 'Nakili Secret' : 'Copy Secret'}</span>
                    </button>
                  </div>
                  <div className="font-mono text-xs break-all text-[#18122B] dark:text-amber-100 select-all">
                    {revealedWebhookSecret}
                  </div>
                </div>
              )}

              {/* TAB 1: OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-6">
                  {/* Status Strip (clean unboxed metadata + single quick pause toggle) */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-amber-900/10 dark:border-white/8">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        <span
                          className={`font-semibold ${
                            activePartner.selfPaused
                              ? 'text-amber-600 dark:text-amber-300'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {activePartner.selfPaused
                            ? isSw
                              ? 'Operesheni Zimesimamishwa (Self-Paused)'
                              : 'API Operations Self-Paused'
                            : isSw
                              ? 'Imeidhinishwa & Inafanya Kazi Live'
                              : 'Approved & Live'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {activePartner.approvalSource === 'auto_24h'
                            ? isSw
                              ? 'Auto-Approved baada ya masaa 24'
                              : 'Auto-Approved (24h Window)'
                            : isSw
                              ? 'Imeidhinishwa na Admin'
                              : 'Approved by Admin'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatDateTime(activePartner.approvedAt)}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        <span>{activePartner.legalEntity}</span>
                        <span aria-hidden="true">·</span>
                        <span>{activePartner.countryCode}</span>
                        <span aria-hidden="true">·</span>
                        {activePartner.websiteUrl.startsWith('https://') && (
                          <a
                            href={activePartner.websiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:underline font-mono"
                          >
                            {activePartner.websiteUrl.replace(/^https:\/\//, '')}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={savingControls}
                        onClick={() =>
                          void handleSaveControls({
                            selfPaused: !activePartner.selfPaused,
                            selfPausedReason: !activePartner.selfPaused
                              ? 'Paused by Partner for scheduled maintenance'
                              : '',
                          })
                        }
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 ${
                          activePartner.selfPaused
                            ? 'border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10'
                            : 'border-amber-500/35 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10'
                        }`}
                      >
                        {activePartner.selfPaused ? (
                          <PlayCircle className="w-3.5 h-3.5" />
                        ) : (
                          <PauseCircle className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {activePartner.selfPaused
                            ? isSw
                              ? 'Rejesha API Live'
                              : 'Resume Live API'
                            : isSw
                              ? 'Simamisha Muda API'
                              : 'Pause Live API'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={rotatingApiKey}
                        onClick={() => void handleRotateApiKey()}
                        className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 hover:bg-[#241B40] dark:bg-amber-400 dark:text-[#090612] dark:hover:bg-amber-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <RotateCw className={`w-3.5 h-3.5 ${rotatingApiKey ? 'animate-spin' : ''}`} />
                        <span>{isSw ? 'Tengeneza API Key Mpya' : 'Rotate API Key'}</span>
                      </button>
                    </div>
                  </div>

                  {/* 4-Column Tabular KPI Strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-4 rounded-2xl border border-amber-900/12 dark:border-white/10 bg-white/70 dark:bg-[#130F21]">
                      <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        {isSw ? 'Jumla ya Malipo (Charges)' : 'Total Charges Volume'}
                      </div>
                      <div className="mt-1.5 font-mono text-xl font-bold text-[#18122B] dark:text-[#F8F5EE] tabular-nums">
                        {formatUsd(activePartner.totalChargesUsd)}
                      </div>
                      <div className="mt-1 text-xs text-[#6B5F7A] dark:text-[#9C91AD] tabular-nums">
                        {activePartner.totalChargesCount.toLocaleString()} {isSw ? 'miamala' : 'transactions'}
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-amber-900/12 dark:border-white/10 bg-white/70 dark:bg-[#130F21]">
                      <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        {isSw ? 'Jumla ya Payouts / Withdrawals' : 'Total Payouts Sent'}
                      </div>
                      <div className="mt-1.5 font-mono text-xl font-bold text-[#18122B] dark:text-[#F8F5EE] tabular-nums">
                        {formatUsd(activePartner.totalPayoutsUsd)}
                      </div>
                      <div className="mt-1 text-xs text-[#6B5F7A] dark:text-[#9C91AD] tabular-nums">
                        {activePartner.totalPayoutsCount.toLocaleString()} {isSw ? 'miamala' : 'payouts'}
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-amber-900/12 dark:border-white/10 bg-white/70 dark:bg-[#130F21]">
                      <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        {isSw ? 'Matumizi ya Leo (UTC)' : 'Daily Volume Used'}
                      </div>
                      <div className="mt-1.5 font-mono text-xl font-bold text-[#18122B] dark:text-[#F8F5EE] tabular-nums">
                        {formatUsd(activePartner.dailyProcessedUsd)}
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-amber-950/10 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-amber-500 transition-all"
                          style={{ width: `${dailyUsagePct}%` }}
                        />
                      </div>
                      <div className="mt-1 text-xs text-[#6B5F7A] dark:text-[#9C91AD] tabular-nums">
                        {dailyUsagePct}% / {formatUsd(activePartner.dailyVolumeLimitUsd)}
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-amber-900/12 dark:border-white/10 bg-white/70 dark:bg-[#130F21]">
                      <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        {isSw ? 'Salio la Kadi ya Treasury' : 'Linked Treasury Balance'}
                      </div>
                      <div className="mt-1.5 font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {activePartner.treasuryCardSnapshot
                          ? formatUsd(activePartner.treasuryCardSnapshot.balanceUsd)
                          : '$0.00'}
                      </div>
                      <div className="mt-1 text-xs font-mono text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                        {activePartner.treasuryCardSnapshot?.maskedPan || activePartner.treasuryCardNumber}
                      </div>
                    </div>
                  </div>

                  {/* Two-Column Clean Detail Grid (No nested cards) */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
                    <div className="space-y-3 border-t border-amber-900/10 dark:border-white/10 pt-4">
                      <h3 className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Usalama & Udhibiti wa Akaunti Yako' : 'Your Account Scope & Security'}
                      </h3>
                      <dl className="divide-y divide-amber-900/8 dark:divide-white/6 text-xs">
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Treasury Wallet' : 'Treasury Wallet'}
                          </dt>
                          <dd className="font-mono font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                            {shortenAddress(activePartner.treasuryWallet, 8, 6)}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Kikomo cha Muamala Mmoja' : 'Max Single Transaction'}
                          </dt>
                          <dd className="font-mono font-semibold text-[#18122B] dark:text-[#F8F5EE] tabular-nums">
                            {formatUsd(activePartner.maxSingleTxUsd)} (max {formatUsd(activePartner.adminCapMaxSingleTxUsd)})
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Platform Balance Withdrawals' : 'Platform Balance Withdrawals'}
                          </dt>
                          <dd className="font-semibold text-emerald-700 dark:text-emerald-400">
                            {isSw ? 'ON Kudumu (Permanent ON)' : 'Permanently ON'}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Deni la SafeWallet (Zero-Debt Mode)' : 'SafeWallet Debt Balance'}
                          </dt>
                          <dd className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            $0.00 USD
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Majaribio ya Udanganyifu Yaliyozuiwa' : 'Blocked Fraud Attempts'}
                          </dt>
                          <dd className="font-mono font-semibold text-[#18122B] dark:text-[#F8F5EE] tabular-nums">
                            {activePartner.blockedFraudCount}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="space-y-3 border-t border-amber-900/10 dark:border-white/10 pt-4">
                      <h3 className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Muunganisho wa API & Webhook' : 'API & Webhook Connectivity'}
                      </h3>
                      <dl className="divide-y divide-amber-900/8 dark:divide-white/6 text-xs">
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">API Key Prefix</dt>
                          <dd className="font-mono font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                            {activePartner.apiKeyPrefix || (isSw ? 'Bonyeza Rotate Key' : 'Click Rotate Key')}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">Webhook URL</dt>
                          <dd className="font-mono text-[#18122B] dark:text-[#F8F5EE] truncate max-w-[260px]">
                            {activePartner.webhookUrl || (isSw ? 'Haijawekwa' : 'Not configured')}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">Webhook Secret</dt>
                          <dd className="font-mono font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                            {activePartner.webhookSecretPrefix || (isSw ? 'Haijatengenezwa' : 'Not issued yet')}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Jaribio la Mwisho la Webhook' : 'Last Webhook Ping'}
                          </dt>
                          <dd className="font-mono text-[#18122B] dark:text-[#F8F5EE]">
                            {activePartner.lastWebhookTestStatus || '—'}
                          </dd>
                        </div>
                        <div className="py-2.5 flex items-center justify-between gap-4">
                          <dt className="text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw ? 'Allowed CORS Origins' : 'Allowed CORS Origins'}
                          </dt>
                          <dd className="font-mono font-semibold text-[#18122B] dark:text-[#F8F5EE] tabular-nums">
                            {1 + (activePartner.allowedOrigins?.length || 0)} HTTPS domain(s)
                          </dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: BUSINESS PROFILE & WEBHOOK */}
              {activeTab === 'profile' && (
                <form onSubmit={handleSaveProfile} className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Jina la Biashara / Platform' : 'Business / Platform Name'}
                      </span>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        value={formBusinessName}
                        onChange={(e) => setFormBusinessName(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                      />
                    </label>

                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Jina Rasmi la Kampuni / Mmiliki' : 'Legal Entity / Registered Owner'}
                      </span>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={100}
                        value={formLegalEntity}
                        onChange={(e) => setFormLegalEntity(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                      />
                    </label>

                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Nchi (2-Letter Code)' : 'Country Code (ISO 2-Letter)'}
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={3}
                        value={formCountryCode}
                        onChange={(e) => setFormCountryCode(e.target.value.toUpperCase())}
                        placeholder="TZ, KE, US, GB"
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                      />
                    </label>

                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Aina ya Biashara' : 'Business Category'}
                      </span>
                      <select
                        value={formCategory}
                        onChange={(e) => setFormCategory(e.target.value as PartnerCategory)}
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                      >
                        <option value="ecommerce">E-Commerce</option>
                        <option value="saas">SaaS / Software</option>
                        <option value="fintech">Fintech / Broker</option>
                        <option value="marketplace">Marketplace</option>
                        <option value="gaming">Gaming / Entertainment</option>
                        <option value="services">Digital Services</option>
                      </select>
                    </label>

                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Barua Pepe ya Biashara' : 'Primary Contact Email'}
                      </span>
                      <input
                        type="email"
                        required
                        value={formContactEmail}
                        onChange={(e) => setFormContactEmail(e.target.value)}
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                      />
                    </label>

                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Barua Pepe ya Huduma kwa Wateja (Hiari)' : 'Customer Support Email (Optional)'}
                      </span>
                      <input
                        type="email"
                        value={formSupportEmail}
                        onChange={(e) => setFormSupportEmail(e.target.value)}
                        placeholder="support@yourdomain.com"
                        className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                      />
                    </label>
                  </div>

                  <div className="space-y-4 pt-4 border-t border-amber-900/10 dark:border-white/10">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                          {isSw ? 'Tovuti Rasmi (HTTPS Pekee)' : 'Official Website URL (HTTPS Only)'}
                        </span>
                        <input
                          type="url"
                          required
                          value={formWebsiteUrl}
                          onChange={(e) => setFormWebsiteUrl(e.target.value)}
                          placeholder="https://platform.example.com"
                          className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                        />
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                          {isSw ? 'Webhook Callback URL (HTTPS Hiari)' : 'Webhook Callback URL (Optional HTTPS)'}
                        </span>
                        <input
                          type="url"
                          value={formWebhookUrl}
                          onChange={(e) => setFormWebhookUrl(e.target.value)}
                          placeholder="https://api.example.com/webhooks/safewallet"
                          className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                        />
                      </label>
                    </div>

                    <label className="space-y-1.5 block">
                      <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw
                          ? 'Vikoa vya Ziada Vinavyoruhusiwa (CORS Allowed HTTPS Origins — kikoa kimoja kwa mstari)'
                          : 'Additional Allowed HTTPS Origins for Checkout CORS (one URL per line, max 8)'}
                      </span>
                      <textarea
                        rows={3}
                        value={formAllowedOriginsText}
                        onChange={(e) => setFormAllowedOriginsText(e.target.value)}
                        placeholder={'https://checkout.yourdomain.com\nhttps://app.yourdomain.com'}
                        className="w-full p-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={testingWebhook || !activePartner.webhookUrl}
                        onClick={() => void handleTestWebhook()}
                        className="px-3.5 py-2 rounded-xl border border-amber-900/15 dark:border-amber-400/25 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] hover:bg-amber-500/10 inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {testingWebhook
                            ? isSw
                              ? 'Inajaribu Webhook...'
                              : 'Pinging Webhook...'
                            : isSw
                              ? 'Jaribu Webhook (Live Ping)'
                              : 'Send Test Webhook Ping'}
                        </span>
                      </button>
                      {activePartner.lastWebhookTestStatus && (
                        <span className="text-xs font-mono text-[#6B5F7A] dark:text-[#9C91AD]">
                          {activePartner.lastWebhookTestStatus}
                        </span>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={savingProfile}
                      className="px-5 py-2.5 rounded-xl bg-[#18122B] text-amber-200 hover:bg-[#241B40] dark:bg-amber-400 dark:text-[#090612] dark:hover:bg-amber-300 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {savingProfile
                          ? isSw
                            ? 'Inahifadhi...'
                            : 'Saving...'
                          : isSw
                            ? 'Hifadhi Taarifa za Biashara'
                            : 'Save Business Profile'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 3: TREASURY & OPERATIONAL CONTROLS */}
              {activeTab === 'treasury' && (
                <div className="space-y-6">
                  {/* Linked Treasury Card Picker */}
                  <div className="space-y-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Kadi Yako ya VIP Treasury Iliyounganishwa' : 'Linked VIP Treasury Card'}
                      </h3>
                      <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                        {isSw
                          ? 'Malipo yote kutoka kwa wateja na payouts yanatumia kadi hii ya SafeWallet kutoka wallet yako pekee.'
                          : 'Incoming merchant payments and outgoing partner payouts settle directly against your selected own VIP SafeWallet card.'}
                      </p>
                    </div>

                    {activePartner.eligibleTreasuryCards.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {activePartner.eligibleTreasuryCards.map((card) => {
                          const selected = ctrlTreasuryCardId === card.id;
                          return (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => setCtrlTreasuryCardId(card.id)}
                              className={`p-4 rounded-2xl border text-left transition-colors ${
                                selected
                                  ? 'border-amber-500 bg-amber-500/10'
                                  : 'border-amber-900/12 dark:border-white/10 bg-white/70 dark:bg-[#130F21] hover:border-amber-500/40'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#18122B] dark:text-[#F8F5EE] inline-flex items-center gap-1.5">
                                  <CreditCard className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
                                  {card.cardholderName}
                                </span>
                                <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  {formatUsd(card.balanceUsd)}
                                </span>
                              </div>
                              <div className="mt-1.5 text-xs font-mono text-[#6B5F7A] dark:text-[#9C91AD]">
                                {card.maskedPan} · {card.planTier.replace('_', ' ')}
                                {card.frozen ? ' · Frozen' : ''}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="p-4 rounded-2xl border border-amber-900/12 dark:border-white/10 text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        {isSw
                          ? `Kadi ya sasa: ${activePartner.treasuryCardNumber}`
                          : `Current linked card: ${activePartner.treasuryCardNumber}`}
                      </div>
                    )}
                  </div>

                  {/* Self-Imposed Risk & Safety Limits */}
                  <div className="pt-5 border-t border-amber-900/10 dark:border-white/10 space-y-4">
                    <div>
                      <h3 className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE] inline-flex items-center gap-1.5">
                        <Sliders className="w-4 h-4 text-amber-600 dark:text-amber-300" />
                        <span>{isSw ? 'Vikomo Vyako vya Usalama (Safety Caps)' : 'Self-Managed Safety Limits'}</span>
                      </h3>
                      <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                        {isSw
                          ? 'Unaweza kupunguza au kurekebisha vikomo vyako hadi kiwango cha juu kilichoidhinishwa na Admin.'
                          : 'Tighten or adjust your active daily and per-transaction caps up to your Admin-approved ceiling.'}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                          {isSw ? 'Kikomo cha Siku (USD)' : 'Daily Volume Limit (USD)'}
                        </span>
                        <input
                          type="number"
                          min={100}
                          max={activePartner.adminCapDailyVolumeUsd}
                          value={ctrlDailyLimit}
                          onChange={(e) => setCtrlDailyLimit(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono tabular-nums text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                        />
                        <span className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] tabular-nums">
                          {isSw ? 'Kiwango cha juu kilichoidhinishwa:' : 'Approved ceiling:'}{' '}
                          {formatUsd(activePartner.adminCapDailyVolumeUsd)}
                        </span>
                      </label>

                      <label className="space-y-1.5 block">
                        <span className="text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                          {isSw ? 'Kikomo cha Muamala Mmoja (USD)' : 'Max Single Transaction (USD)'}
                        </span>
                        <input
                          type="number"
                          min={10}
                          max={activePartner.adminCapMaxSingleTxUsd}
                          value={ctrlMaxSingleTx}
                          onChange={(e) => setCtrlMaxSingleTx(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono tabular-nums text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-500"
                        />
                        <span className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] tabular-nums">
                          {isSw ? 'Kiwango cha juu kilichoidhinishwa:' : 'Approved ceiling:'}{' '}
                          {formatUsd(activePartner.adminCapMaxSingleTxUsd)}
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* Operational Toggles */}
                  <div className="pt-5 border-t border-amber-900/10 dark:border-white/10 divide-y divide-amber-900/10 dark:divide-white/8">
                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                          {isSw
                            ? 'Sheria #2: Platform Balance Withdrawals (ON Kudumu)'
                            : 'Rule #2: Platform Balance Withdrawals (Permanently ON)'}
                        </div>
                        <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                          {isSw
                            ? 'Sheria #1: Withdrawal hukatwa kiotomatiki kwenye SafeWallet Card kwanza; kama salio halitoshi, hukatwa moja kwa moja kutoka kwenye salio la platform yako kwenda SafeWallet Card ya mteja au yako bila deni.'
                            : 'Rule #1: Withdrawals auto-debit your SafeWallet Card first; on insufficient funds or self-card payouts, settlement deducts directly from your platform operating balance into the customer’s or your own SafeWallet Card with zero debt.'}
                        </div>
                      </div>
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold shrink-0">
                        {isSw ? 'ON Kudumu' : 'Permanent ON'}
                      </span>
                    </div>

                    <div className="py-3 space-y-2 border-t border-amber-900/10 dark:border-amber-400/10">
                      <label className="block text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw
                          ? 'SAFEWALLET_SETTLEMENT_SOURCE (Njia Kuu ya Payout)'
                          : 'SAFEWALLET_SETTLEMENT_SOURCE (Default Payout Rail)'}
                      </label>
                      <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        {isSw
                          ? 'Inatumika moja kwa moja kwenye .env yako na kwenye API ya /merchant/payout.'
                          : 'Automatically exported to your .env block and used by /merchant/payout when no per-request override is sent.'}
                      </p>
                      <select
                        value={ctrlSettlementSource === 'treasury_card' ? 'auto' : ctrlSettlementSource}
                        onChange={(e) =>
                          setCtrlSettlementSource(
                            e.target.value as 'auto' | 'platform_balance' | 'platform_withdrawal'
                          )
                        }
                        className="w-full px-3.5 py-2.5 rounded-xl text-xs font-mono bg-white dark:bg-[#171226] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                      >
                        <option value="auto">auto (Treasury Card -&gt; Direct Platform Balance, Zero Debt)</option>
                        <option value="platform_withdrawal">platform_withdrawal (Direct Platform Balance Deduction)</option>
                        <option value="platform_balance">platform_balance (Direct Platform Operating Balance)</option>
                      </select>
                    </div>

                    <div className="py-3 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                            {isSw ? 'Simamisha Muda Operesheni za API (Maintenance Pause)' : 'Temporary API Maintenance Pause'}
                          </div>
                          <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                            {isSw
                              ? 'Ukiwasha, miamala yote mipya ya API ya platform yako itasitishwa kwa muda hadi uwashe tena.'
                              : 'When enabled, incoming charge/payout requests using your API key are temporarily rejected until you resume.'}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={ctrlSelfPaused}
                          onClick={() => setCtrlSelfPaused((v) => !v)}
                          className={`w-12 h-7 rounded-full p-1 transition-all shrink-0 ${
                            ctrlSelfPaused ? 'bg-amber-600' : 'bg-[#D6CFC2] dark:bg-[#231D38]'
                          }`}
                        >
                          <span
                            className={`block w-5 h-5 rounded-full transition-transform ${
                              ctrlSelfPaused ? 'translate-x-5 bg-white' : 'translate-x-0 bg-white'
                            }`}
                          />
                        </button>
                      </div>

                      {ctrlSelfPaused && (
                        <input
                          type="text"
                          maxLength={160}
                          value={ctrlSelfPausedReason}
                          onChange={(e) => setCtrlSelfPausedReason(e.target.value)}
                          placeholder={
                            isSw
                              ? 'Sababu ya kusimamisha (mfano: Matengenezo ya seva)'
                              : 'Optional maintenance notice (e.g. Scheduled server maintenance)'
                          }
                          className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-500/35 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingControls}
                      onClick={() => void handleSaveControls()}
                      className="px-5 py-2.5 rounded-xl bg-[#18122B] text-amber-200 hover:bg-[#241B40] dark:bg-amber-400 dark:text-[#090612] dark:hover:bg-amber-300 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>
                        {savingControls
                          ? isSw
                            ? 'Inahifadhi...'
                            : 'Saving...'
                          : isSw
                            ? 'Hifadhi Mipangilio ya Udhibiti'
                            : 'Save Operational Controls'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 4: API KEYS & CREDENTIALS */}
              {activeTab === 'credentials' && (
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Vifunguo vya API & Mazingira (.env)' : 'Live API Keys & Environment Variables'}
                      </h3>
                      <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                        {isSw
                          ? 'Vifunguo hivi ni vya akaunti yako pekee. Usiweke SAFEWALLET_API_KEY kwenye frontend.'
                          : 'Scoped strictly to your own partner account. Keep SAFEWALLET_API_KEY and webhook secrets server-side only.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={rotatingApiKey}
                        onClick={() => void handleRotateApiKey()}
                        className="px-3.5 py-2 rounded-xl border border-amber-900/15 dark:border-amber-400/25 text-xs font-semibold text-[#18122B] dark:text-amber-200 hover:bg-amber-500/10 inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <RotateCw className={`w-3.5 h-3.5 ${rotatingApiKey ? 'animate-spin' : ''}`} />
                        <span>{isSw ? 'Rotate API Key' : 'Rotate API Key'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={rotatingWebhookSecret}
                        onClick={() => void handleRotateWebhookSecret()}
                        className="px-3.5 py-2 rounded-xl border border-amber-900/15 dark:border-amber-400/25 text-xs font-semibold text-[#18122B] dark:text-amber-200 hover:bg-amber-500/10 inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Webhook className={`w-3.5 h-3.5 ${rotatingWebhookSecret ? 'animate-spin' : ''}`} />
                        <span>{isSw ? 'Rotate Webhook Secret' : 'Rotate Webhook Secret'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopy('.env Bundle', resolvedEnvBlock)}
                        className="px-3.5 py-2 rounded-xl bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#090612] text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        {copiedKey === '.env Bundle' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{isSw ? 'Nakili .env Zote' : 'Copy All (.env)'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Clean Table of All 7 Env Vars */}
                  <div className="rounded-2xl border border-amber-900/12 dark:border-white/10 divide-y divide-amber-900/10 dark:divide-white/8 overflow-hidden bg-white/70 dark:bg-[#130F21]">
                    {Object.entries(resolvedEnvVars).map(([key, val]) => (
                      <div
                        key={key}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-xs font-bold text-[#18122B] dark:text-amber-300">
                            {key}
                          </div>
                          <div className="font-mono text-xs text-[#6B5F7A] dark:text-[#C6BBD6] break-all mt-0.5">
                            {val}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(key, val)}
                          className="px-2.5 py-1.5 rounded-lg border border-amber-900/12 dark:border-white/15 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] hover:bg-amber-500/10 inline-flex items-center gap-1 self-start sm:self-center shrink-0"
                        >
                          {copiedKey === key ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          <span>{isSw ? 'Nakili' : 'Copy'}</span>
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Public Endpoints Quick Reference */}
                  {data?.endpoints && (
                    <div className="pt-2 space-y-2">
                      <div className="text-xs font-bold text-[#18122B] dark:text-[#F8F5EE] inline-flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
                        <span>{isSw ? 'Endpoints Rasmi za SafeWallet API' : 'Live SafeWallet Partner Endpoints'}</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono text-[#6B5F7A] dark:text-[#9C91AD]">
                        <div className="p-3 rounded-xl border border-amber-900/10 dark:border-white/8 truncate">
                          POST {data.endpoints.chargeUrl}
                        </div>
                        <div className="p-3 rounded-xl border border-amber-900/10 dark:border-white/8 truncate">
                          POST {data.endpoints.payoutUrl}
                        </div>
                        <div className="p-3 rounded-xl border border-amber-900/10 dark:border-white/8 truncate">
                          POST {data.endpoints.creditUrl}
                        </div>
                        <div className="p-3 rounded-xl border border-amber-900/10 dark:border-white/8 truncate">
                          GET {data.endpoints.statusUrl}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: TRANSACTIONS, CSV EXPORT & DANGER ZONE */}
              {activeTab === 'transactions' && (
                <div className="space-y-6">
                  {/* Filter & Export Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                      <div className="relative flex-1 min-w-[180px] max-w-xs">
                        <Search className="w-3.5 h-3.5 text-[#8B7E96] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={txSearch}
                          onChange={(e) => setTxSearch(e.target.value)}
                          placeholder={isSw ? 'Tafuta ID, kadi, rejea...' : 'Search ID, card last4, reference...'}
                          className="w-full h-9 pl-8 pr-3 rounded-xl bg-white dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
                        />
                      </div>

                      <div className="flex items-center gap-1 p-1 rounded-xl bg-amber-950/[0.05] dark:bg-white/[0.05]">
                        {(['all', 'charge', 'payout'] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setTxTypeFilter(t)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                              txTypeFilter === t
                                ? 'bg-white dark:bg-[#1C1630] text-[#18122B] dark:text-amber-300 shadow-sm'
                                : 'text-[#6B5F7A] dark:text-[#9C91AD]'
                            }`}
                          >
                            {t === 'all'
                              ? isSw
                                ? 'Zote'
                                : 'All'
                              : t === 'charge'
                                ? isSw
                                  ? 'Malipo'
                                  : 'Charges'
                                : isSw
                                  ? 'Payouts'
                                  : 'Payouts'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={partnerTransactions.length === 0}
                      onClick={handleExportCsv}
                      className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/25 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] hover:bg-amber-500/10 inline-flex items-center gap-1.5 disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isSw ? 'Pakua CSV' : 'Export CSV'}</span>
                    </button>
                  </div>

                  {/* Transactions Table */}
                  {partnerTransactions.length === 0 ? (
                    <div className="py-12 px-4 rounded-2xl border border-amber-900/10 dark:border-white/10 text-center space-y-2">
                      <Activity className="w-7 h-7 text-[#8B7E96] mx-auto" />
                      <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        {isSw ? 'Hakuna miamala halali bado' : 'No live partner transactions yet'}
                      </div>
                      <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] max-w-md mx-auto">
                        {isSw
                          ? 'Miamala halali ya malipo na withdrawals za platform yako itaonekana hapa papo hapo.'
                          : 'Real customer charges and platform balance withdrawals processed through your partner API key will appear here instantly.'}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-amber-900/12 dark:border-white/10 overflow-x-auto bg-white/70 dark:bg-[#130F21]">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-amber-900/10 dark:border-white/10 text-[#6B5F7A] dark:text-[#9C91AD]">
                            <th className="py-3 px-4 font-semibold">{isSw ? 'Tarehe' : 'Date'}</th>
                            <th className="py-3 px-4 font-semibold">{isSw ? 'Aina' : 'Type'}</th>
                            <th className="py-3 px-4 font-semibold">{isSw ? 'Kadi' : 'Card'}</th>
                            <th className="py-3 px-4 font-semibold">{isSw ? 'Rejea' : 'Reference'}</th>
                            <th className="py-3 px-4 font-semibold text-right">{isSw ? 'Kiasi (USD)' : 'Amount'}</th>
                            <th className="py-3 px-4 font-semibold text-right">{isSw ? 'Hali' : 'Status'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-amber-900/8 dark:divide-white/6">
                          {partnerTransactions.map((tx) => (
                            <tr
                              key={tx.id}
                              className="hover:bg-amber-500/[0.04] transition-colors"
                            >
                              <td className="py-3 px-4 font-mono tabular-nums text-[#6B5F7A] dark:text-[#9C91AD] whitespace-nowrap">
                                {formatDateTime(tx.createdAt)}
                              </td>
                              <td className="py-3 px-4 font-semibold text-[#18122B] dark:text-[#F8F5EE] capitalize">
                                {tx.type}
                              </td>
                              <td className="py-3 px-4 font-mono text-[#6B5F7A] dark:text-[#9C91AD]">
                                {tx.cardLast4 ? `•••• ${tx.cardLast4}` : '—'}
                              </td>
                              <td className="py-3 px-4 font-mono text-[#18122B] dark:text-[#F8F5EE] max-w-[200px] truncate">
                                {tx.reference || tx.id}
                              </td>
                              <td className="py-3 px-4 font-mono font-bold tabular-nums text-right text-[#18122B] dark:text-[#F8F5EE]">
                                {formatUsd(tx.amountUsd)}
                              </td>
                              <td className="py-3 px-4 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                                {tx.status}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Danger Zone: Permanent Delete Own Partner Account */}
                  <div className="pt-5 border-t border-rose-500/20 flex flex-wrap items-center justify-between gap-4">
                    <div className="max-w-xl">
                      <div className="text-sm font-bold text-rose-600 dark:text-rose-400">
                        {isSw ? 'Futa Akaunti Hii ya Partner Moja kwa Moja' : 'Permanently Delete This Partner Account'}
                      </div>
                      <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                        {isSw
                          ? 'Hii itazima API Key yako papo hapo na kuondoa akaunti hii moja kwa moja upande wako (nakala ya ukaguzi itahifadhiwa Admin Trash kwa usalama).'
                          : 'Immediately revokes your API key and permanently deletes this partner account on your side.'}
                      </p>
                    </div>

                    {confirmDelete ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={deletingPartner}
                          onClick={() => void handlePermanentDeletePartner()}
                          className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            {deletingPartner
                              ? isSw
                                ? 'Inafuta...'
                                : 'Deleting...'
                              : isSw
                                ? 'Thibitisha Futa Kabisa'
                                : 'Confirm Permanent Delete'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingPartner}
                          onClick={() => setConfirmDelete(false)}
                          className="px-3 py-2 rounded-xl border border-amber-900/15 dark:border-white/15 text-xs font-semibold text-[#6B5F7A] dark:text-[#9C91AD]"
                        >
                          {isSw ? 'Ghairi' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="px-4 py-2 rounded-xl border border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Futa Partner' : 'Delete Partner'}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* QUIET FOOTER */}
        <div className="px-6 py-3 border-t border-amber-900/10 dark:border-white/8 flex items-center justify-between gap-3 text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              {isSw
                ? 'Udhibiti huu umezuiliwa kwa taarifa zako za Partner pekee.'
                : 'Isolated strictly to your own approved SafeWallet Partner account.'}
            </span>
          </span>
          {data?.ownerEmail && <span className="font-mono truncate">{data.ownerEmail}</span>}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
