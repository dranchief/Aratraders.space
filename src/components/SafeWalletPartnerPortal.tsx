import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  auth,
  loadCloudPartnerApplications,
  onAuthStateChanged,
  PartnerCategory,
  PartnerStatus,
  signInWithGoogleCloud,
  syncPartnerApplicationToFirestore,
} from '../lib/firebase';
import type { CardPlanSubscription, VirtualCardRecord } from '../catalog/virtualCards';

type PartnerSubTab = 'guidelines' | 'apply' | 'credentials' | 'admin';

interface PartnerAntiScamChecks {
  httpsVerified: boolean;
  publicHostVerified: boolean;
  treasuryOwnershipVerified: boolean;
  vipCardVerified: boolean;
  riskLevel: 'low' | 'medium' | 'high';
  flags: string[];
}

interface PartnerEnvVars {
  SAFEWALLET_API_URL: string;
  SAFEWALLET_MERCHANT_CHARGE_URL: string;
  SAFEWALLET_MERCHANT_PAYOUT_URL: string;
  SAFEWALLET_API_KEY: string;
  SAFEWALLET_TREASURY_WALLET: string;
  SAFEWALLET_TREASURY_CARD_ID: string;
  SAFEWALLET_TREASURY_CARD_NUMBER: string;
}

interface PartnerRecordView {
  id: string;
  ownerUid: string;
  ownerEmail: string;
  businessName: string;
  legalEntity: string;
  countryCode: string;
  category: PartnerCategory;
  websiteUrl: string;
  webhookUrl?: string;
  contactEmail: string;
  treasuryWallet: string;
  treasuryCardId: string;
  treasuryCardNumber: string;
  status: PartnerStatus;
  antiScamChecklistAccepted: boolean;
  antiScamChecks: PartnerAntiScamChecks;
  apiKeyPrefix?: string;
  dailyVolumeLimitUsd: number;
  maxSingleTxUsd: number;
  dailyProcessedUsd: number;
  dailyProcessedDate: string;
  totalChargesCount: number;
  totalChargesUsd: number;
  totalPayoutsCount: number;
  totalPayoutsUsd: number;
  allowPlatformBalanceWithdrawals?: boolean;
  platformSettlementOwedUsd?: number;
  blockedFraudCount: number;
  adminReviewNote?: string;
  autoApproveAt?: number;
  approvalSource?: 'admin' | 'auto_24h';
  createdAt: number;
  updatedAt: number;
  approvedAt?: number;
  envVars: PartnerEnvVars;
  envBlock: string;
  creditUrl: string;
}

interface MerchantTxRecordView {
  id: string;
  partnerId: string;
  partnerOwnerUid: string;
  businessName: string;
  type: 'merchant_charge' | 'merchant_payout';
  settlementSource?: 'treasury_card' | 'platform_withdrawal';
  reference: string;
  customerCardLast4: string;
  customerCardMasked: string;
  treasuryCardLast4: string;
  grossUsd: number;
  brokerFeePct: number;
  brokerFeeUsd: number;
  netUsd: number;
  note?: string;
  status: 'completed' | 'blocked_fraud';
  fraudReason?: string;
  createdAt: number;
}

interface LiveStatusProbeResult {
  ok: boolean;
  partnerName?: string;
  status?: string;
  treasuryCardNumber?: string;
  treasuryCardBalanceUsd?: number;
  dailyRemainingUsd?: number;
  maxSingleTxUsd?: number;
  error?: string;
}

const REQUIRED_CREDENTIAL_SPECS: Array<{
  key: keyof PartnerEnvVars;
  purposeEn: string;
  purposeSw: string;
}> = [
  {
    key: 'SAFEWALLET_TREASURY_CARD_NUMBER',
    purposeEn: 'Your verified VIP SW88 card number that receives customer deposits.',
    purposeSw: 'Namba yako ya kadi ya VIP (SW88...) itakayopokea malipo ya wateja.',
  },
  {
    key: 'SAFEWALLET_TREASURY_CARD_ID',
    purposeEn: 'Internal SafeWallet VIP card ID that authorizes outbound payouts.',
    purposeSw: 'Kitambulisho (ID) cha kadi yako ya VIP kinachotoa pesa kwenda kwa wateja.',
  },
  {
    key: 'SAFEWALLET_TREASURY_WALLET',
    purposeEn: 'Your 0x SafeWallet EVM address linked to your VIP treasury account.',
    purposeSw: 'Anwani yako ya 0x ya wallet ya VIP iliyounganishwa na kadi yako.',
  },
  {
    key: 'SAFEWALLET_MERCHANT_PAYOUT_URL',
    purposeEn: 'Live HTTPS endpoint to credit USD payouts to any customer SW88 card (/payout & /credit).',
    purposeSw: 'Kiungo halisi cha HTTPS cha kutuma pesa (payout/credit) kwenda kadi yoyote ya mteja ya SW88.',
  },
  {
    key: 'SAFEWALLET_MERCHANT_CHARGE_URL',
    purposeEn: 'Live HTTPS endpoint to charge Starter & VIP SW88 cards using Card Number + 3-digit PIN.',
    purposeSw: 'Kiungo halisi cha HTTPS cha kukata kadi ya Starter na VIP kwa Namba ya Kadi + PIN ya tarakimu 3.',
  },
  {
    key: 'SAFEWALLET_API_KEY',
    purposeEn: 'Secret Bearer token issued ONLY after Anti-Scam KYB approval (hashed with SHA-256).',
    purposeSw: 'Ufunguo wa siri wa API unaotolewa BAADA ya ukaguzi wa Anti-Scam (hauonekani tena baada ya kutolewa).',
  },
  {
    key: 'SAFEWALLET_API_URL',
    purposeEn: 'Base HTTPS origin of the live SafeWallet Worldwide Payment Gateway.',
    purposeSw: 'Anwani kuu ya HTTPS ya mfumo wa malipo wa kimataifa wa SafeWallet.',
  },
];

const PARTNER_CATEGORIES: Array<{ id: PartnerCategory; labelEn: string; labelSw: string }> = [
  { id: 'ecommerce', labelEn: 'E-Commerce & Retail', labelSw: 'Biashara ya Mtandaoni (E-Commerce)' },
  { id: 'gaming', labelEn: 'Gaming & Sportsbook', labelSw: 'Michezo & Betting (Gaming)' },
  { id: 'saas', labelEn: 'SaaS & Digital Software', labelSw: 'Programu & SaaS' },
  { id: 'fintech', labelEn: 'Fintech & Exchanges', labelSw: 'Fintech & Masoko ya Fedha' },
  { id: 'marketplace', labelEn: 'Global Marketplace', labelSw: 'Soko la Kimataifa (Marketplace)' },
  { id: 'services', labelEn: 'Digital Services & Creators', labelSw: 'Huduma za Kidijitali' },
];

function isSafeHttpsDisplayUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function SafeWalletPartnerPortal({
  walletAddress,
  subscription,
  nativeCards,
  onRefreshWorkspace,
}: {
  walletAddress: string;
  subscription: CardPlanSubscription | null;
  nativeCards: VirtualCardRecord[];
  onRefreshWorkspace: () => void;
}) {
  const { language, pushToast } = useWallet();
  const isSw = language === 'sw';

  const [subTab, setSubTab] = useState<PartnerSubTab>('guidelines');
  const [fbUser, setFbUser] = useState<User | null>(auth.currentUser);
  const [signingIn, setSigningIn] = useState(false);

  const [loading, setLoading] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [apiUrl, setApiUrl] = useState<string>('https://aratraders.space');
  const [myPartners, setMyPartners] = useState<PartnerRecordView[]>([]);
  const [adminPartners, setAdminPartners] = useState<PartnerRecordView[]>([]);
  const [transactions, setTransactions] = useState<MerchantTxRecordView[]>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);

  // One-time revealed secrets held strictly in React state (never saved to localStorage)
  const [oneTimeSecrets, setOneTimeSecrets] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // KYB Partner Application Form State
  const [businessName, setBusinessName] = useState('');
  const [legalEntity, setLegalEntity] = useState('');
  const [countryCode, setCountryCode] = useState('TZ');
  const [category, setCategory] = useState<PartnerCategory>('ecommerce');
  const [websiteUrl, setWebsiteUrl] = useState('https://');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [treasuryCardId, setTreasuryCardId] = useState('');
  const [settlementSource, setSettlementSource] = useState<
    'auto' | 'treasury_card' | 'platform_balance' | 'platform_withdrawal'
  >('auto');
  const [antiScamAccepted, setAntiScamAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Key rotation & admin review busy flags
  const [rotatingId, setRotatingId] = useState<string | null>(null);
  const [adminActionId, setAdminActionId] = useState<string | null>(null);
  const [adminEdits, setAdminEdits] = useState<
    Record<string, { dailyLimit: string; singleTx: string; note: string }>
  >({});

  // Live Gateway Verification Probe
  const [probeApiKey, setProbeApiKey] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<LiveStatusProbeResult | null>(null);
  const [confirmDeletePartnerId, setConfirmDeletePartnerId] = useState<string | null>(null);
  const [deletingPartnerId, setDeletingPartnerId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      if (u?.email && !contactEmail) {
        setContactEmail(u.email);
      }
    });
    return () => unsub();
  }, [contactEmail]);

  const isFounderEmail = fbUser?.email?.toLowerCase() === 'dranchief@gmail.com';
  const hasVipPlan =
    subscription?.tier === 'pro_vip' ||
    subscription?.tier === 'premium_vip' ||
    isFounderEmail;

  const eligibleTreasuryCards = useMemo(() => {
    if (isFounderEmail || hasVipPlan) return nativeCards;
    return nativeCards.filter(
      (c) => c.planTier === 'pro_vip' || c.planTier === 'premium_vip'
    );
  }, [nativeCards, hasVipPlan, isFounderEmail]);

  useEffect(() => {
    if (!treasuryCardId && eligibleTreasuryCards.length > 0) {
      setTreasuryCardId(eligibleTreasuryCards[0].id);
    }
  }, [eligibleTreasuryCards, treasuryCardId]);

  const loadPartnerWorkspace = useCallback(
    async (userOverride?: User | null) => {
      const activeUser = userOverride ?? auth.currentUser;
      if (!activeUser || !activeUser.emailVerified) {
        setMyPartners([]);
        setAdminPartners([]);
        setTransactions([]);
        setIsAdmin(false);
        return;
      }

      setLoading(true);
      try {
        const idToken = await activeUser.getIdToken();
        const isFounder = activeUser.email?.toLowerCase() === 'dranchief@gmail.com';
        let cloudPartners: Awaited<ReturnType<typeof loadCloudPartnerApplications>> = [];
        try {
          cloudPartners = await loadCloudPartnerApplications(activeUser, isFounder);
        } catch {
          cloudPartners = [];
        }

        const res = await fetch('/api/partners/workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firebaseIdToken: idToken,
            cloudPartners,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          isAdmin?: boolean;
          apiUrl?: string;
          myPartners?: PartnerRecordView[];
          adminPartners?: PartnerRecordView[];
          transactions?: MerchantTxRecordView[];
          error?: string;
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to load partner workspace');
        }
        setIsAdmin(Boolean(data.isAdmin));
        if (data.apiUrl) setApiUrl(data.apiUrl);
        const nextMine = data.myPartners || [];
        const nextAdmin = data.adminPartners || [];
        setMyPartners(nextMine);
        setAdminPartners(nextAdmin);
        setTransactions(data.transactions || []);

        setSelectedPartnerId((prev) => {
          const pool = data.isAdmin && nextAdmin.length > 0 ? nextAdmin : nextMine;
          if (prev && pool.some((p) => p.id === prev)) return prev;
          return pool[0]?.id || null;
        });

        // Pre-seed editable limits for Admin review rows
        if (nextAdmin.length > 0) {
          setAdminEdits((prev) => {
            const merged = { ...prev };
            for (const p of nextAdmin) {
              if (!merged[p.id]) {
                merged[p.id] = {
                  dailyLimit: String(p.dailyVolumeLimitUsd),
                  singleTx: String(p.maxSingleTxUsd),
                  note: p.adminReviewNote || '',
                };
              }
            }
            return merged;
          });
        }
      } catch (err) {
        pushToast(
          err instanceof Error ? err.message : 'Failed to load partner portal',
          'error'
        );
      } finally {
        setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    if (fbUser?.emailVerified) {
      loadPartnerWorkspace(fbUser);
    }
  }, [fbUser, loadPartnerWorkspace]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    try {
      const { user } = await signInWithGoogleCloud();
      setFbUser(user);
      if (user.email && !contactEmail) setContactEmail(user.email);
      pushToast(
        isSw ? 'Umeingia na Google Cloud Sync' : 'Signed in with Google Cloud Sync',
        'success'
      );
      await loadPartnerWorkspace(user);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Google sign-in failed',
        'error'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleCopy = (label: string, text: string) => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopiedKey(label);
      pushToast(isSw ? `Imenakiliwa: ${label}` : `Copied ${label}`, 'success');
      setTimeout(() => setCopiedKey(null), 1600);
    });
  };

  const handleApplyPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fbUser || !fbUser.emailVerified) {
      pushToast(
        isSw
          ? 'Ingia kwanza na Google Cloud Sync ili kuomba ushirikiano.'
          : 'Sign in with Google Cloud Sync first to apply.',
        'error'
      );
      return;
    }
    if (!walletAddress) {
      pushToast('Active SafeWallet 0x address is required.', 'error');
      return;
    }
    if (!treasuryCardId) {
      pushToast(
        isSw
          ? 'Chagua kadi yako ya VIP (SW88) kwanza.'
          : 'Select a Pro VIP or Premium Black VIP Treasury Card first.',
        'error'
      );
      return;
    }
    if (!antiScamAccepted) {
      pushToast(
        isSw
          ? 'Lazima ukubali masharti ya Anti-Scam ya SafeWallet.'
          : 'You must accept SafeWallet Anti-Scam Guidelines.',
        'error'
      );
      return;
    }

    setSubmitting(true);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch('/api/partners/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseIdToken: idToken,
          businessName: businessName.trim(),
          legalEntity: legalEntity.trim(),
          countryCode: countryCode.trim().toUpperCase(),
          category,
          websiteUrl: websiteUrl.trim(),
          webhookUrl: webhookUrl.trim() || undefined,
          contactEmail: (contactEmail.trim() || fbUser.email || '').toLowerCase(),
          treasuryWallet: walletAddress,
          treasuryCardId,
          settlementSource,
          antiScamChecklistAccepted: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        partner?: PartnerRecordView;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.partner) {
        throw new Error(data.error || 'Partner application rejected');
      }

      // Persist non-secret metadata to Firestore for cross-version / cross-device continuity
      try {
        await syncPartnerApplicationToFirestore(fbUser, {
          partnerId: data.partner.id,
          ownerUid: data.partner.ownerUid,
          businessName: data.partner.businessName,
          legalEntity: data.partner.legalEntity,
          countryCode: data.partner.countryCode,
          category: data.partner.category,
          websiteUrl: data.partner.websiteUrl,
          webhookUrl: data.partner.webhookUrl,
          contactEmail: data.partner.contactEmail,
          treasuryWallet: data.partner.treasuryWallet,
          treasuryCardId: data.partner.treasuryCardId,
          treasuryCardNumber: data.partner.treasuryCardNumber,
          status: data.partner.status,
          antiScamChecklistAccepted: true,
          dailyVolumeLimitUsd: data.partner.dailyVolumeLimitUsd,
          maxSingleTxUsd: data.partner.maxSingleTxUsd,
        });
      } catch {
        // Server store already persisted; Firestore failure does not lose application
      }

      pushToast(
        isSw
          ? 'Ombi la ushirikiano limewasilishwa! Linasubiri idhini ya Anti-Scam ya Admin.'
          : 'Partner application submitted for Anti-Scam compliance review!',
        'success'
      );
      setBusinessName('');
      setLegalEntity('');
      setWebsiteUrl('https://');
      setWebhookUrl('');
      setAntiScamAccepted(false);
      await loadPartnerWorkspace(fbUser);
      setSelectedPartnerId(data.partner.id);
      setSubTab(isAdmin ? 'admin' : 'credentials');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Application failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRotateKey = async (partnerId: string) => {
    if (!fbUser) return;
    setRotatingId(partnerId);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch('/api/partners/rotate-key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ firebaseIdToken: idToken, partnerId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        partner?: PartnerRecordView;
        issuedApiKey?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.issuedApiKey) {
        throw new Error(data.error || 'Failed to rotate API key');
      }
      setOneTimeSecrets((prev) => ({ ...prev, [partnerId]: data.issuedApiKey! }));
      setProbeApiKey(data.issuedApiKey);
      pushToast(
        isSw
          ? 'SAFEWALLET_API_KEY mpya imetengenezwa! Inakili sasa hivi (itaonekana mara moja tu).'
          : 'New SAFEWALLET_API_KEY issued! Copy it now — shown once only.',
        'success'
      );
      await loadPartnerWorkspace(fbUser);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Key rotation failed', 'error');
    } finally {
      setRotatingId(null);
    }
  };

  const handleDeletePartner = async (partner: PartnerRecordView) => {
    if (!fbUser) return;
    setDeletingPartnerId(partner.id);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch(`/api/partners/${encodeURIComponent(partner.id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseIdToken: idToken,
          confirmDelete: true,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not delete partner account');
      }
      setConfirmDeletePartnerId(null);
      setOneTimeSecrets((prev) => {
        const next = { ...prev };
        delete next[partner.id];
        return next;
      });
      pushToast(
        isSw
          ? `Akaunti ya partner "${partner.businessName}" imefutwa kabisa na API Key imezimwa.`
          : `Partner account "${partner.businessName}" permanently deleted and API key revoked.`,
        'success'
      );
      await loadPartnerWorkspace(fbUser);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Delete failed', 'error');
    } finally {
      setDeletingPartnerId(null);
    }
  };

  const handleAdminReview = async (
    partner: PartnerRecordView,
    action:
      | 'approve'
      | 'reject'
      | 'suspend'
      | 'reactivate'
      | 'update_limits'
      | 'settle_platform_balance',
    allowPlatformOverride?: boolean
  ) => {
    if (!fbUser || !isAdmin) return;
    setAdminActionId(`${partner.id}:${action}`);
    const edits = adminEdits[partner.id];
    const dailyVolumeLimitUsd = edits ? Number(edits.dailyLimit) : partner.dailyVolumeLimitUsd;
    const maxSingleTxUsd = edits ? Number(edits.singleTx) : partner.maxSingleTxUsd;
    const adminReviewNote = edits ? edits.note : partner.adminReviewNote || '';

    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch('/api/partners/admin/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firebaseIdToken: idToken,
          partnerId: partner.id,
          action,
          dailyVolumeLimitUsd: Number.isFinite(dailyVolumeLimitUsd)
            ? dailyVolumeLimitUsd
            : partner.dailyVolumeLimitUsd,
          maxSingleTxUsd: Number.isFinite(maxSingleTxUsd)
            ? maxSingleTxUsd
            : partner.maxSingleTxUsd,
          adminReviewNote,
          ...(typeof allowPlatformOverride === 'boolean'
            ? { allowPlatformBalanceWithdrawals: allowPlatformOverride }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        partner?: PartnerRecordView;
        issuedApiKey?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.partner) {
        throw new Error(data.error || 'Admin review failed');
      }

      if (data.issuedApiKey) {
        setOneTimeSecrets((prev) => ({ ...prev, [partner.id]: data.issuedApiKey! }));
        setProbeApiKey(data.issuedApiKey);
        setSelectedPartnerId(partner.id);
      }

      // Sync approved/rejected/suspended status + limits to Firestore
      try {
        await syncPartnerApplicationToFirestore(fbUser, {
          partnerId: data.partner.id,
          ownerUid: data.partner.ownerUid,
          businessName: data.partner.businessName,
          legalEntity: data.partner.legalEntity,
          countryCode: data.partner.countryCode,
          category: data.partner.category,
          websiteUrl: data.partner.websiteUrl,
          webhookUrl: data.partner.webhookUrl,
          contactEmail: data.partner.contactEmail,
          treasuryWallet: data.partner.treasuryWallet,
          treasuryCardId: data.partner.treasuryCardId,
          treasuryCardNumber: data.partner.treasuryCardNumber,
          status: data.partner.status,
          antiScamChecklistAccepted: true,
          apiKeyPrefix: data.partner.apiKeyPrefix,
          dailyVolumeLimitUsd: data.partner.dailyVolumeLimitUsd,
          maxSingleTxUsd: data.partner.maxSingleTxUsd,
          adminReviewNote: data.partner.adminReviewNote,
        });
      } catch {
        // Non-blocking cloud backup sync
      }

      pushToast(
        data.issuedApiKey
          ? isSw
            ? `${data.partner.businessName} imeidhinishwa na API Key mpya imetolewa!`
            : `${data.partner.businessName} approved & live API Key issued!`
          : isSw
          ? `Hali ya ${data.partner.businessName} imesasishwa (${data.partner.status}).`
          : `Updated ${data.partner.businessName} (${data.partner.status}).`,
        'success'
      );
      await loadPartnerWorkspace(fbUser);
      onRefreshWorkspace();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Admin action failed', 'error');
    } finally {
      setAdminActionId(null);
    }
  };

  const handleLiveGatewayProbe = async () => {
    const key = probeApiKey.trim();
    if (key.length < 16) {
      pushToast(
        isSw
          ? 'Weka SAFEWALLET_API_KEY halali ili kupima muunganisho.'
          : 'Enter a valid SAFEWALLET_API_KEY to verify live gateway connectivity.',
        'error'
      );
      return;
    }
    setProbing(true);
    setProbeResult(null);
    try {
      const res = await fetch('/api/cards/safewallet/merchant/status', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
        },
      });
      const json = (await res.json()) as {
        ok?: boolean;
        partner?: {
          businessName?: string;
          status?: string;
          dailyRemainingUsd?: number;
          maxSingleTxUsd?: number;
        };
        treasuryCard?: {
          cardNumber?: string;
          balanceUsd?: number;
        };
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setProbeResult({
          ok: false,
          error: json.error || `HTTP ${res.status} rejected`,
        });
      } else {
        setProbeResult({
          ok: true,
          partnerName: json.partner?.businessName,
          status: json.partner?.status,
          treasuryCardNumber: json.treasuryCard?.cardNumber,
          treasuryCardBalanceUsd: json.treasuryCard?.balanceUsd,
          dailyRemainingUsd: json.partner?.dailyRemainingUsd,
          maxSingleTxUsd: json.partner?.maxSingleTxUsd,
        });
      }
    } catch (err) {
      setProbeResult({
        ok: false,
        error: err instanceof Error ? err.message : 'Network error',
      });
    } finally {
      setProbing(false);
    }
  };

  const visiblePartnersPool = isAdmin && adminPartners.length > 0 ? adminPartners : myPartners;
  const activePartner =
    visiblePartnersPool.find((p) => p.id === selectedPartnerId) ||
    visiblePartnersPool[0] ||
    null;

  const activeSecret = activePartner ? oneTimeSecrets[activePartner.id] : undefined;
  const resolvedEnvVars: PartnerEnvVars | null = activePartner
    ? {
        ...activePartner.envVars,
        SAFEWALLET_API_KEY: activeSecret || activePartner.envVars.SAFEWALLET_API_KEY,
      }
    : null;

  const resolvedEnvBlock = resolvedEnvVars
    ? [
        `SAFEWALLET_API_URL=${resolvedEnvVars.SAFEWALLET_API_URL}`,
        `SAFEWALLET_MERCHANT_CHARGE_URL=${resolvedEnvVars.SAFEWALLET_MERCHANT_CHARGE_URL}`,
        `SAFEWALLET_MERCHANT_PAYOUT_URL=${resolvedEnvVars.SAFEWALLET_MERCHANT_PAYOUT_URL}`,
        `SAFEWALLET_API_KEY=${resolvedEnvVars.SAFEWALLET_API_KEY}`,
        `SAFEWALLET_TREASURY_WALLET=${resolvedEnvVars.SAFEWALLET_TREASURY_WALLET}`,
        `SAFEWALLET_TREASURY_CARD_ID=${resolvedEnvVars.SAFEWALLET_TREASURY_CARD_ID}`,
        `SAFEWALLET_TREASURY_CARD_NUMBER=${resolvedEnvVars.SAFEWALLET_TREASURY_CARD_NUMBER}`,
      ].join('\n')
    : '';

  const statusTextClass = (st: PartnerStatus) => {
    switch (st) {
      case 'approved':
        return 'text-emerald-700 dark:text-emerald-400';
      case 'pending_review':
        return 'text-amber-700 dark:text-amber-300';
      case 'suspended':
      case 'rejected':
        return 'text-rose-700 dark:text-rose-400';
    }
  };

  const statusLabel = (st: PartnerStatus) => {
    if (st === 'approved') return isSw ? 'Imeidhinishwa (LIVE)' : 'Approved (LIVE)';
    if (st === 'pending_review') return isSw ? 'Inasubiri Ukaguzi' : 'Pending Review';
    if (st === 'suspended') return isSw ? 'Imesimamishwa (Kill-Switch)' : 'Suspended';
    return isSw ? 'Imekataliwa' : 'Rejected';
  };

  return (
    <div className="space-y-6">
      {/* GATEWAY HEADER & SUB-NAVIGATION */}
      <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-amber-200/70">
              <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                <Globe className="w-3.5 h-3.5" />
                {isSw ? 'Mfumo Halisi wa Kimataifa' : 'Worldwide Live Merchant Gateway'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{isSw ? 'Starter + VIP Cards' : 'Starter + VIP Cards'}</span>
              <span aria-hidden="true">·</span>
              <span>{isSw ? 'Ulinzi wa Anti-Scam' : 'Zero-Simulation Anti-Scam Shield'}</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#18122B] dark:text-[#FAF5E8]">
              {isSw
                ? 'Ushirikiano wa Kimataifa wa SafeWallet (Partner API)'
                : 'SafeWallet Worldwide Partner & Merchant API'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-3xl">
              {isSw
                ? 'Kila platform au website duniani inayotaka kupokea malipo ya SafeWallet Card (hata Starter Card kwa Namba + PIN ya tarakimu 3) na kutuma payouts za papo hapo lazima ifuate miongozo ya SafeWallet, ipite ukaguzi wa Anti-Scam, na kupokea taarifa zote 7 za muunganisho.'
                : 'Any external website or platform worldwide can accept live SafeWallet Card deposits (including Starter Cards via Card Number + 3-digit PIN) and send instant USD payouts after completing SafeWallet KYB onboarding and Anti-Scam verification.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!fbUser?.emailVerified ? (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 hover:bg-[#241B40] dark:bg-amber-400 dark:text-[#18122B] dark:hover:bg-amber-300 transition-colors disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4" />
                {signingIn
                  ? isSw
                    ? 'Inaunganisha...'
                    : 'Connecting...'
                  : isSw
                  ? 'Ingia na Google Cloud Sync'
                  : 'Sign In with Google Cloud Sync'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => loadPartnerWorkspace(fbUser)}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-amber-100 hover:bg-amber-950/[0.04] dark:hover:bg-white/[0.05] transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                {isSw ? 'Onyesha Upya' : 'Refresh'}
              </button>
            )}
          </div>
        </div>

        {/* CLEAN HORIZONTAL SUB-TABS */}
        <div className="mt-5 pt-4 border-t border-amber-900/10 dark:border-amber-400/12 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('guidelines')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              subTab === 'guidelines'
                ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
            }`}
          >
            {isSw ? '1. Miongozo & Anti-Scam' : '1. Guidelines & Anti-Scam'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('apply')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              subTab === 'apply'
                ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
            }`}
          >
            {isSw ? '2. Omba Ushirikiano (KYB)' : '2. Apply as Partner (KYB)'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('credentials')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
              subTab === 'credentials'
                ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
            }`}
          >
            {isSw
              ? `3. Taarifa 7 & API (${myPartners.length})`
              : `3. 7 Credentials & API (${myPartners.length})`}
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => setSubTab('admin')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                subTab === 'admin'
                  ? 'bg-emerald-700 text-white dark:bg-emerald-500/25 dark:text-emerald-200'
                  : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
              }`}
            >
              {isSw
                ? `4. Admin Compliance (${adminPartners.length})`
                : `4. Admin Compliance (${adminPartners.length})`}
            </button>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: MANDATORY ONBOARDING GUIDELINES & ANTI-SCAM SPECIFICATION  */}
      {/* ================================================================= */}
      {subTab === 'guidelines' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* LEFT: 5-STEP OFFICIAL ONBOARDING PROTOCOL */}
          <div className="xl:col-span-7 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6 space-y-5">
            <div>
              <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                {isSw
                  ? 'Taratibu za Lazima za Kufungua Akaunti ya Ushirikiano'
                  : 'Mandatory SafeWallet Partner Onboarding Protocol'}
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {isSw
                  ? 'Kila platform ya nje lazima ipite hatua hizi 5 kabla ya kupewa SAFEWALLET_API_KEY halisi.'
                  : 'Every external platform worldwide must complete these 5 verified steps before receiving a live SAFEWALLET_API_KEY.'}
              </p>
            </div>

            <ol className="divide-y divide-amber-900/10 dark:divide-amber-400/10">
              {[
                {
                  step: '01',
                  titleEn: 'Create a SafeWallet Account & Enable Google Cloud Sync',
                  titleSw: 'Fungua Akaunti ya SafeWallet & Washa Google Cloud Sync',
                  descEn:
                    'Generate or import your self-custody wallet and verify your identity via Google Cloud Sync so your Treasury Card is synced across all SafeWallet versions worldwide.',
                  descSw:
                    'Tengeneza wallet yako ya SafeWallet kisha ingia na Google Cloud Sync ili kadi yako ya Hazina (Treasury) itambulike kwenye matoleo yote duniani bila "Card Not Found".',
                },
                {
                  step: '02',
                  titleEn: 'Activate Pro VIP or Premium Black VIP & Issue Your Treasury Card',
                  titleSw: 'Washa Pro VIP au Premium Black VIP na Tengeneza Kadi ya Treasury',
                  descEn:
                    'Under SafeWallet USD ($0), activate a VIP plan and create your SW88 Treasury Card. This card receives customer charges and funds outbound customer payouts.',
                  descSw:
                    'Kwenye SafeWallet USD ($0), washa mpango wa VIP na tengeneza kadi yako ya SW88 Treasury. Hii ndiyo kadi itakayopokea amana za wateja na kutoa payouts za wateja.',
                },
                {
                  step: '03',
                  titleEn: 'Fund Treasury Liquidity On-Chain',
                  titleSw: 'Weka Salio la Awali (Liquidity) On-Chain',
                  descEn:
                    'Deposit supported crypto on-chain (USDT, USDC, ETH, BNB, SOL, BTC, etc.) into your VIP Treasury Card so customer withdrawals/payouts settle instantaneously.',
                  descSw:
                    'Weka coin halisi on-chain kwenye kadi yako ya VIP ili malipo ya wateja (withdrawals/payouts) yakamilike papo hapo bila uchelewaji.',
                },
                {
                  step: '04',
                  titleEn: 'Submit KYB & Pass Automated Anti-Scam Screening',
                  titleSw: 'Wasilisha Taarifa za Biashara (KYB) & Ukaguzi wa Anti-Scam',
                  descEn:
                    'Provide your registered legal entity, country, verified public HTTPS domain (no localhost, raw IPs, or URL shorteners), contact email, and accept SafeWallet Zero-Scam rules.',
                  descSw:
                    'Jaza jina la biashara, mmiliki halali, nchi, tovuti halali ya HTTPS (bila localhost, IP au viungo vifupi vya utapeli), barua pepe na ukubali masharti ya Anti-Scam.',
                },
                {
                  step: '05',
                  titleEn: 'Compliance Approval, Receive All 7 Secrets & Go Live',
                  titleSw: 'Idhini ya Admin, Pokea Taarifa Zote 7 na Anza Kufanya Kazi',
                  descEn:
                    'Once approved by SafeWallet Founder Admin, copy your one-time SAFEWALLET_API_KEY and all 7 environment variables into your platform Secrets and redeploy.',
                  descSw:
                    'Ukishaidhinishwa na Admin wa SafeWallet, nakili SAFEWALLET_API_KEY yako (huonekana mara moja tu) pamoja na taarifa zote 7 kisha weka kwenye Secrets za website yako.',
                },
              ].map((item) => (
                <li key={item.step} className="py-3.5 first:pt-0 last:pb-0 flex gap-3.5">
                  <span className="font-mono text-xs font-bold tabular-nums text-amber-700 dark:text-amber-300 pt-0.5 shrink-0">
                    {item.step}
                  </span>
                  <div className="space-y-0.5">
                    <div className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                      {isSw ? item.titleSw : item.titleEn}
                    </div>
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {isSw ? item.descSw : item.descEn}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="pt-3 border-t border-amber-900/10 dark:border-amber-400/12 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 dark:text-slate-400">
                {isSw
                  ? 'Tayari una kadi ya VIP? Wasilisha ombi lako sasa.'
                  : 'Have your VIP Treasury Card ready? Submit your partner KYB now.'}
              </div>
              <button
                type="button"
                onClick={() => setSubTab('apply')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 hover:bg-[#241B40] dark:bg-amber-400 dark:text-[#18122B] dark:hover:bg-amber-300 transition-colors"
              >
                <Building2 className="w-3.5 h-3.5" />
                {isSw ? 'Anza Ombi la Ushirikiano' : 'Start Partner Application'}
              </button>
            </div>
          </div>

          {/* RIGHT: ALL 7 MANDATORY CREDENTIALS + ANTI-SCAM ENGINE SPECS */}
          <div className="xl:col-span-5 space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw
                    ? 'Taarifa 7 za Lazima za Muunganisho'
                    : '7 Official Partner Integration Secrets'}
                </h3>
                <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  LIVE REST API
                </span>
              </div>
              <div className="divide-y divide-amber-900/10 dark:divide-amber-400/10">
                {REQUIRED_CREDENTIAL_SPECS.map((spec) => (
                  <div key={spec.key} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="font-mono text-xs font-semibold text-[#18122B] dark:text-amber-200 break-all">
                      {spec.key}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {isSw ? spec.purposeSw : spec.purposeEn}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <h3 className="font-display text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw ? 'Ulinzi wa Anti-Scam (No Scam Detection)' : 'Active Anti-Scam & Fraud Controls'}
                </h3>
              </div>
              <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <span>
                    {isSw
                      ? 'Domain halali ya HTTPS pekee — localhost, IP binafsi, na URL shorteners (bit.ly, t.me, ngrok) zinazuiwa moja kwa moja.'
                      : 'Public HTTPS domains only — localhost, private/raw IPs, and redirect shorteners (bit.ly, t.me, ngrok) are automatically blocked.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <span>
                    {isSw
                      ? 'Kadi yoyote (hata Starter Card) inalindwa kwa PIN ya tarakimu 3: makosa 5 mfululizo yanafunga kadi kwa dakika 30.'
                      : 'Every card charge (Starter & VIP) enforces timing-safe 3-digit PIN verification with automatic 30-minute lockout after 5 failed attempts.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <span>
                    {isSw
                      ? 'Ulinzi wa Idempotency huzuia mteja kukatwa mara mbili, na kikomo cha muamala mmoja / siku huzuia wizi wa haraka.'
                      : 'Strict idempotency replay guards prevent double-charging, while per-transaction and daily volume caps halt sudden drain attacks.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <span>
                    {isSw
                      ? 'Ufunguo wa API unahifadhiwa kama SHA-256 hash pekee, na Admin ana kitufe cha dharura cha kusimamisha (Kill-Switch) papo hapo.'
                      : 'API keys are stored exclusively as SHA-256 hashes, CORS allowlists approved partner origins only, and Founder Admin has an instant Kill-Switch.'}
                  </span>
                </li>
              </ul>
            </div>

            <div className="rounded-2xl bg-amber-500/[0.06] dark:bg-amber-400/[0.06] border border-amber-500/25 p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <h3 className="font-display text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw
                    ? 'Sheria Mbili za Lazima za Miamala kwa Kila Partner'
                    : 'Two Mandatory SafeWallet Partner Transaction Rules'}
                </h3>
              </div>
              <ol className="space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0">1.</span>
                  <span>
                    {isSw
                      ? 'Partner akifanya withdrawal, salio hukatwa kiotomatiki kwenye SafeWallet Card yake kwanza; kama salio halitoshi (au anatoa kwenda kwenye kadi yake mwenyewe), mfumo hukata moja kwa moja kutoka kwenye salio la platform ya partner (operating balance) na kumlipa mteja au partner kwenye SafeWallet Card bila kuandika deni lolote kwenye SafeWallet.'
                      : 'On every withdrawal, SafeWallet automatically debits the Partner’s SafeWallet Card first; if funds are insufficient (or withdrawing to the partner’s own card), settlement automatically deducts directly from the Partner’s platform operating balance into the recipient SafeWallet Card (customer or partner) with $0.00 debt recorded on SafeWallet.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-300 shrink-0">2.</span>
                  <span>
                    {isSw
                      ? 'Platform Withdrawals zimewashwa KUDUMU (Permanently ON) kwa kila partner anayejiunga na wote waliopo.'
                      : 'Platform Balance Withdrawals are permanently ON for every existing and newly onboarded partner.'}
                  </span>
                </li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PARTNER KYB ONBOARDING APPLICATION FORM                    */}
      {/* ================================================================= */}
      {subTab === 'apply' && (
        <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-amber-900/10 dark:border-amber-400/12">
            <div>
              <h3 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                {isSw
                  ? 'Ombi la Ushirikiano wa Biashara (Partner KYB)'
                  : 'Worldwide Partner KYB Application'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {isSw
                  ? 'Taarifa hizi zote zinakaguliwa na mfumo wa Anti-Scam pamoja na Founder Admin kabla ya kutoa SAFEWALLET_API_KEY.'
                  : 'All fields undergo automated Anti-Scam screening and Founder Admin verification before your live API key is issued.'}
              </p>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              {fbUser?.emailVerified
                ? `Verified: ${fbUser.email}`
                : isSw
                ? 'Google Cloud Sync inahitajika'
                : 'Google Cloud Sync required'}
            </div>
          </div>

          {/* PRE-FLIGHT REQUIREMENTS STRIP */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-amber-950/[0.03] dark:bg-white/[0.03] border border-amber-900/10 dark:border-amber-400/12">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                1. Google Cloud Identity
              </div>
              <div
                className={`mt-1 text-xs font-semibold ${
                  fbUser?.emailVerified
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {fbUser?.emailVerified
                  ? fbUser.email
                  : isSw
                  ? 'Hujaingia — bofya juu kuingia'
                  : 'Not signed in — sign in above'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-950/[0.03] dark:bg-white/[0.03] border border-amber-900/10 dark:border-amber-400/12">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                2. SAFEWALLET_TREASURY_WALLET
              </div>
              <div className="mt-1 font-mono text-xs font-semibold text-[#18122B] dark:text-[#FAF5E8] truncate">
                {walletAddress || 'No active 0x wallet'}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-amber-950/[0.03] dark:bg-white/[0.03] border border-amber-900/10 dark:border-amber-400/12">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                3. VIP Treasury Card
              </div>
              <div
                className={`mt-1 text-xs font-semibold ${
                  eligibleTreasuryCards.length > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                }`}
              >
                {eligibleTreasuryCards.length > 0
                  ? `${eligibleTreasuryCards.length} VIP card(s) ready`
                  : isSw
                  ? 'Inahitaji Pro VIP / Premium Black VIP kwanza'
                  : 'Upgrade to Pro VIP / Premium Black VIP first'}
              </div>
            </div>
          </div>

          {!fbUser?.emailVerified ? (
            <div className="p-5 rounded-xl border border-amber-500/30 bg-amber-50/60 dark:bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[#18122B] dark:text-amber-100">
                  {isSw
                    ? 'Ingia na Google Cloud Sync kuendelea'
                    : 'Sign in with Google Cloud Sync to apply'}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {isSw
                    ? 'Uthibitisho wa akaunti yako ya Google unahitajika ili kulinda ushirikiano wako na kuzuia maombi bandia.'
                    : 'Verified Google identity is required to bind partner ownership and prevent fraudulent applications.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#18122B] shrink-0"
              >
                {signingIn
                  ? isSw
                    ? 'Inaunganisha...'
                    : 'Signing in...'
                  : isSw
                  ? 'Ingia Sasa'
                  : 'Sign In Now'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleApplyPartner} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                    {isSw ? 'Jina la Platform / Biashara *' : 'Business / Platform Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Starbet Global, NovaShop"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                    {isSw
                      ? 'Jina la Kisheria / Mmiliki Aliyesajiliwa *'
                      : 'Legal Entity / Registered Owner Name *'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={legalEntity}
                    onChange={(e) => setLegalEntity(e.target.value)}
                    placeholder="e.g. Starbet Interactive Ltd"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                    {isSw ? 'Tovuti Halali ya HTTPS *' : 'Production Website URL (HTTPS Only) *'}
                  </label>
                  <input
                    type="url"
                    required
                    value={websiteUrl}
                    onChange={(e) => setWebsiteUrl(e.target.value)}
                    placeholder="https://starbet.ai.studio"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                    {isSw ? 'Webhook URL (Hiari · HTTPS pekee)' : 'Webhook URL (Optional · HTTPS Only)'}
                  </label>
                  <input
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://yourplatform.com/api/webhooks/safewallet"
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                    {isSw ? 'Sekta ya Biashara *' : 'Business Category *'}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PartnerCategory)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-white dark:bg-[#171226] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                  >
                    {PARTNER_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {isSw ? c.labelSw : c.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                      {isSw ? 'Nchi (ISO) *' : 'Country *'}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={3}
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                      placeholder="TZ"
                      className="w-full px-3 py-2.5 rounded-xl text-sm font-mono uppercase bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                      {isSw ? 'Barua Pepe ya Biashara *' : 'Business Contact Email *'}
                    </label>
                    <input
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="ops@yourplatform.com"
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>

              {/* TREASURY CARD SELECTION */}
              <div>
                <label className="block text-xs font-semibold text-[#18122B] dark:text-amber-100 mb-1.5">
                  {isSw
                    ? 'Chagua Kadi ya VIP Treasury (SAFEWALLET_TREASURY_CARD_ID & NUMBER) *'
                    : 'Select VIP Treasury Card (SAFEWALLET_TREASURY_CARD_ID & NUMBER) *'}
                </label>
                {eligibleTreasuryCards.length === 0 ? (
                  <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {isSw
                        ? 'Huna kadi ya Pro VIP au Premium Black VIP bado. Rudi kwenye tab ya SafeWallet USD ($0) uwashe mpango wa VIP na kutengeneza kadi yako.'
                        : 'No Pro VIP or Premium Black VIP card found on this wallet. Switch to SafeWallet USD ($0) to activate VIP and issue your Treasury Card.'}
                    </span>
                  </div>
                ) : (
                  <select
                    value={treasuryCardId}
                    onChange={(e) => setTreasuryCardId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono bg-white dark:bg-[#171226] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                  >
                    {eligibleTreasuryCards.map((card) => (
                      <option key={card.id} value={card.id}>
                        {card.displayPan.replace(/\s+/g, '')} · {card.cardholderName} · $
                        {card.balanceUsd.toFixed(2)} USD ({card.id})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* SAFEWALLET_SETTLEMENT_SOURCE SELECTOR */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw
                    ? 'Chanzo cha Malipo (SAFEWALLET_SETTLEMENT_SOURCE)'
                    : 'Default Payout Clearing Mode (SAFEWALLET_SETTLEMENT_SOURCE)'}
                </label>
                <select
                  value={settlementSource}
                  onChange={(e) =>
                    setSettlementSource(
                      e.target.value as 'auto' | 'treasury_card' | 'platform_balance' | 'platform_withdrawal'
                    )
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono bg-white dark:bg-[#171226] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] focus:outline-none focus:border-amber-500"
                >
                  <option value="auto">
                    auto — {isSw ? 'Kiotomatiki (Treasury Card kwanza, kisha Platform Balance)' : 'Auto (Treasury Card first, fallback to Platform Withdrawal)'}
                  </option>
                  <option value="platform_withdrawal">
                    platform_withdrawal — {isSw ? 'Toa moja kwa moja kutoka salio la platform yako' : 'Direct Platform Balance Withdrawal to SW88 Card'}
                  </option>
                  <option value="platform_balance">
                    platform_balance — {isSw ? 'Salio la Platform (Clearing Account)' : 'Platform Balance Clearing'}
                  </option>
                  <option value="treasury_card">
                    treasury_card — {isSw ? 'Kadi yako ya VIP Treasury pekee' : 'Strict Partner VIP Treasury Card Only'}
                  </option>
                </select>
              </div>

              {/* MANDATORY ANTI-SCAM CHECKBOX */}
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-amber-900/12 dark:border-amber-400/15 bg-amber-950/[0.02] dark:bg-white/[0.02] cursor-pointer">
                <input
                  type="checkbox"
                  checked={antiScamAccepted}
                  onChange={(e) => setAntiScamAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-amber-600"
                />
                <span className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {isSw
                    ? 'Ninathibitisha kuwa biashara/platform yangu ni halali, inatumia domain ya umma ya HTTPS, na ninakubali Sheria Mbili za Miamala za SafeWallet: (1) Withdrawal hukatwa kiotomatiki kwenye SafeWallet Card kwanza na kama salio halitoshi hukatwa moja kwa moja kwenye salio la platform yangu kwenda SafeWallet Card ya mteja au yangu bila deni; (2) Platform Withdrawals zipo ON kudumu, pamoja na ulinzi wa Anti-Scam na Kill-Switch.'
                    : 'I certify that my platform is legitimate with a public HTTPS domain, and I accept SafeWallet’s Two Mandatory Partner Rules: (1) Withdrawals auto-debit my SafeWallet Card first and automatically deduct directly from my platform operating balance on insufficient funds into the customer’s or my own SafeWallet Card with zero debt; (2) Platform Withdrawals are permanently ON, alongside Anti-Scam and Kill-Switch controls.'}
                </span>
              </label>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting || eligibleTreasuryCards.length === 0 || !antiScamAccepted}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 hover:bg-[#241B40] dark:bg-amber-400 dark:text-[#18122B] dark:hover:bg-amber-300 transition-colors disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {submitting
                    ? isSw
                      ? 'Inakagua & Kuwasilisha...'
                      : 'Running Anti-Scam Check & Submitting...'
                    : isSw
                    ? 'Wasilisha Ombi la Ushirikiano'
                    : 'Submit Worldwide Partner Application'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: MY PARTNER CREDENTIALS (ALL 7 VARS), LIVE TEST & LEDGER    */}
      {/* ================================================================= */}
      {subTab === 'credentials' && (
        <div className="space-y-5">
          {!fbUser?.emailVerified ? (
            <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-6 text-center space-y-3">
              <Lock className="w-7 h-7 mx-auto text-amber-600 dark:text-amber-300" />
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                {isSw
                  ? 'Ingia na Google Cloud Sync kuona taarifa zako 7 za API'
                  : 'Sign in with Google Cloud Sync to access your 7 Partner Credentials'}
              </div>
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#18122B]"
              >
                {isSw ? 'Ingia na Google' : 'Sign In with Google'}
              </button>
            </div>
          ) : visiblePartnersPool.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-6 text-center space-y-3">
              <Building2 className="w-7 h-7 mx-auto text-slate-400" />
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                {isSw
                  ? 'Bado hujawasilisha ombi la ushirikiano'
                  : 'No partner accounts submitted yet'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {isSw
                  ? 'Jaza fomu ya KYB kwenye tab ya "2. Omba Ushirikiano" ili upate taarifa zote 7 za muunganisho wa SafeWallet.'
                  : 'Complete the KYB application in tab 2 to receive all 7 official SafeWallet integration credentials.'}
              </p>
              <button
                type="button"
                onClick={() => setSubTab('apply')}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#18122B]"
              >
                {isSw ? 'Omba Sasa' : 'Apply Now'}
              </button>
            </div>
          ) : (
            <>
              {/* PARTNER SELECTOR BAR IF MULTIPLE */}
              {visiblePartnersPool.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  {visiblePartnersPool.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPartnerId(p.id)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        activePartner?.id === p.id
                          ? 'bg-[#18122B] text-amber-200 border-[#18122B] dark:bg-amber-400/20 dark:text-amber-200 dark:border-amber-400/40'
                          : 'bg-white dark:bg-[#110E1B] text-slate-600 dark:text-slate-300 border-amber-900/12 dark:border-amber-400/15'
                      }`}
                    >
                      {p.businessName} ·{' '}
                      <span className={statusTextClass(p.status)}>{p.status.replace('_', ' ')}</span>
                    </button>
                  ))}
                </div>
              )}

              {activePartner && resolvedEnvVars && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
                  {/* LEFT: 7-VARIABLE LIVE SECRETS KIT */}
                  <div className="xl:col-span-7 rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-amber-900/10 dark:border-amber-400/12">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`font-semibold ${statusTextClass(activePartner.status)}`}>
                            {statusLabel(activePartner.status)}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {activePartner.countryCode} · {activePartner.category}
                          </span>
                          {isSafeHttpsDisplayUrl(activePartner.websiteUrl) && (
                            <>
                              <span className="text-slate-400">·</span>
                              <a
                                href={activePartner.websiteUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300 hover:underline font-mono"
                              >
                                {activePartner.websiteUrl.replace(/^https:\/\//, '')}
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </>
                          )}
                        </div>
                        <h3 className="mt-1 font-display text-xl font-bold text-[#18122B] dark:text-[#FAF5E8]">
                          {activePartner.businessName}
                        </h3>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {activePartner.legalEntity} · {activePartner.contactEmail}
                        </div>
                        {activePartner.status === 'pending_review' && (
                          <div className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                            {isSw
                              ? `Inasubiri uidhinishaji wa Admin · Itakuwa automatic approved ndani ya masaa 24 (${
                                  activePartner.autoApproveAt
                                    ? new Date(activePartner.autoApproveAt).toLocaleString()
                                    : '24h'
                                }) kisha Partner Dashboard itafunguka kwenye Settings.`
                              : `Awaiting Admin review · Automatically approves within 24 hours (${
                                  activePartner.autoApproveAt
                                    ? new Date(activePartner.autoApproveAt).toLocaleString()
                                    : '24h'
                                }) and unlocks your Partner Control Dashboard in Settings.`}
                          </div>
                        )}
                        {activePartner.status === 'approved' && (
                          <div className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">
                            {activePartner.approvalSource === 'auto_24h'
                              ? isSw
                                ? 'Imeidhinishwa moja kwa moja baada ya masaa 24 · Fungua Settings → Partner Control Dashboard kudhibiti taarifa zako.'
                                : 'Auto-Approved after 24h review window · Open Settings → Partner Control Dashboard to manage all your partner settings.'
                              : isSw
                                ? 'Imeidhinishwa na Admin · Fungua Settings → Partner Control Dashboard kudhibiti taarifa zako.'
                                : 'Approved by Admin · Open Settings → Partner Control Dashboard to manage all your partner settings.'}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {activePartner.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleRotateKey(activePartner.id)}
                            disabled={rotatingId === activePartner.id}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-amber-900/15 dark:border-amber-400/25 text-[#18122B] dark:text-amber-200 hover:bg-amber-950/[0.04] dark:hover:bg-white/[0.05] transition-colors disabled:opacity-50"
                          >
                            <RotateCw
                              className={`w-3.5 h-3.5 ${
                                rotatingId === activePartner.id ? 'animate-spin' : ''
                              }`}
                            />
                            {isSw ? 'Tengeneza API Key Mpya' : 'Rotate API Key'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopy('.env (All 7)', resolvedEnvBlock)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 hover:bg-[#241B40] dark:bg-amber-400 dark:text-[#18122B] dark:hover:bg-amber-300 transition-colors"
                        >
                          {copiedKey === '.env (All 7)' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {isSw ? 'Nakili Zote 7 (.env)' : 'Copy All 7 (.env)'}
                        </button>
                        {confirmDeletePartnerId === activePartner.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeletePartner(activePartner)}
                              disabled={deletingPartnerId === activePartner.id}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              {deletingPartnerId === activePartner.id
                                ? isSw
                                  ? 'Inafuta...'
                                  : 'Deleting...'
                                : isSw
                                  ? 'Thibitisha Futa Moja kwa Moja'
                                  : 'Confirm Permanent Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePartnerId(null)}
                              disabled={deletingPartnerId === activePartner.id}
                              className="px-2.5 py-2 rounded-xl text-xs font-semibold border border-amber-900/15 dark:border-white/15 text-[#6B5F7A] dark:text-[#9C91AD] hover:bg-amber-950/[0.04] dark:hover:bg-white/[0.05]"
                            >
                              {isSw ? 'Ghairi' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePartnerId(activePartner.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {isSw ? 'Futa Partner' : 'Delete Partner'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* ONE-TIME REVEALED SECRET NOTICE */}
                    {activeSecret && (
                      <div className="p-4 rounded-xl border border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                            <KeyRound className="w-4 h-4" />
                            {isSw
                              ? 'SAFEWALLET_API_KEY YAKO MPYA (INAKILI SASA — HUONEKANA MARA MOJA TU)'
                              : 'LIVE SAFEWALLET_API_KEY ISSUED (COPY NOW — SHOWN ONCE ONLY)'}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCopy('SAFEWALLET_API_KEY', activeSecret)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-700 text-white hover:bg-emerald-800"
                          >
                            <Copy className="w-3 h-3" />
                            {isSw ? 'Nakili Key' : 'Copy Key'}
                          </button>
                        </div>
                        <div className="font-mono text-xs break-all text-emerald-950 dark:text-emerald-100 select-all">
                          {activeSecret}
                        </div>
                      </div>
                    )}

                    {/* ALL 7 EXACT ENVIRONMENT VARIABLES */}
                    <div className="divide-y divide-amber-900/10 dark:divide-amber-400/10">
                      {REQUIRED_CREDENTIAL_SPECS.map((spec) => {
                        const value = resolvedEnvVars[spec.key];
                        return (
                          <div
                            key={spec.key}
                            className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-300">
                                {spec.key}
                              </div>
                              <div className="font-mono text-xs text-[#18122B] dark:text-[#FAF5E8] break-all mt-0.5 select-all">
                                {value}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(spec.key, value)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-amber-900/12 dark:border-amber-400/20 text-slate-700 dark:text-slate-200 hover:bg-amber-950/[0.04] dark:hover:bg-white/[0.05] shrink-0 self-start sm:self-center"
                            >
                              {copiedKey === spec.key ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              {isSw ? 'Nakili' : 'Copy'}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {/* REAL USAGE & ANTI-SCAM LIMITS STRIP */}
                    <div className="pt-4 border-t border-amber-900/10 dark:border-amber-400/12 grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isSw ? 'Kikomo / Siku' : 'Daily Cap'}
                        </div>
                        <div className="font-mono text-sm font-bold tabular-nums text-[#18122B] dark:text-[#FAF5E8]">
                          ${activePartner.dailyVolumeLimitUsd.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isSw ? 'Kikomo / Muamala' : 'Max Single Tx'}
                        </div>
                        <div className="font-mono text-sm font-bold tabular-nums text-[#18122B] dark:text-[#FAF5E8]">
                          ${activePartner.maxSingleTxUsd.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isSw ? 'Deposits (Charges)' : 'Total Charges'}
                        </div>
                        <div className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          ${activePartner.totalChargesUsd.toFixed(2)} ({activePartner.totalChargesCount})
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {isSw ? 'Payouts' : 'Total Payouts'}
                        </div>
                        <div className="font-mono text-sm font-bold tabular-nums text-amber-700 dark:text-amber-300">
                          ${activePartner.totalPayoutsUsd.toFixed(2)} ({activePartner.totalPayoutsCount})
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* RIGHT: LIVE API VERIFICATION PROBE & REAL CODE EXAMPLES */}
                  <div className="xl:col-span-5 space-y-5">
                    {/* REAL LIVE STATUS PROBE */}
                    <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 space-y-3">
                      <div className="flex items-center gap-2">
                        <Terminal className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <h4 className="font-display text-sm font-bold text-[#18122B] dark:text-[#FAF5E8]">
                          {isSw
                            ? 'Pima Muunganisho Halisi (/merchant/status)'
                            : 'Live Gateway Verification (/merchant/status)'}
                        </h4>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {isSw
                          ? 'Inatuma ombi halisi la HTTPS kwenda kwenye server ya SafeWallet kuthibitisha ufunguo wako wa API na salio la kadi yako ya Treasury.'
                          : 'Sends a real authenticated HTTP request to SafeWallet Merchant Gateway to confirm your API key and live Treasury balance.'}
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="password"
                          value={probeApiKey}
                          onChange={(e) => setProbeApiKey(e.target.value)}
                          placeholder="sw_live_..."
                          className="flex-1 min-w-0 px-3 py-2 rounded-xl text-xs font-mono bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8]"
                        />
                        <button
                          type="button"
                          onClick={handleLiveGatewayProbe}
                          disabled={probing}
                          className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#18122B] shrink-0 disabled:opacity-50"
                        >
                          {probing ? '...' : isSw ? 'Pima Live' : 'Test Live'}
                        </button>
                      </div>
                      {probeResult && (
                        <div
                          className={`p-3 rounded-xl text-xs font-mono ${
                            probeResult.ok
                              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 border border-emerald-500/30'
                              : 'bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200 border border-rose-500/30'
                          }`}
                        >
                          {probeResult.ok ? (
                            <div className="space-y-1">
                              <div className="font-bold">
                                HTTP 200 OK · {probeResult.partnerName} ({probeResult.status})
                              </div>
                              <div>
                                Treasury: {probeResult.treasuryCardNumber} · $
                                {(probeResult.treasuryCardBalanceUsd ?? 0).toFixed(2)} USD
                              </div>
                              <div>
                                Remaining Today: ${(probeResult.dailyRemainingUsd ?? 0).toLocaleString()} · Max Tx: $
                                {(probeResult.maxSingleTxUsd ?? 0).toLocaleString()}
                              </div>
                            </div>
                          ) : (
                            <div>ERROR: {probeResult.error}</div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* INTEGRATION CODE SNIPPET */}
                    <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Code2 className="w-4 h-4 text-amber-600 dark:text-amber-300" />
                          <h4 className="font-display text-sm font-bold text-[#18122B] dark:text-[#FAF5E8]">
                            {isSw ? 'Mfano Halisi: Charge & Payout' : 'Live Integration: Charge & Payout'}
                          </h4>
                        </div>
                        <span className="font-mono text-[10px] text-slate-500">
                          /card-lookup · /charge · /payout · /credit
                        </span>
                      </div>
                      <pre className="p-3.5 rounded-xl bg-[#141022] text-amber-100 text-[11px] font-mono overflow-x-auto leading-relaxed">
{`// 0) Verify ANY Unique SW88 Card & Read Plan (Free vs Premium)
await fetch(process.env.SAFEWALLET_API_URL + "/api/cards/safewallet/merchant/card-lookup?cardNumber=SW88XXXXXXXXXXXX", {
  headers: { "Authorization": "Bearer " + process.env.SAFEWALLET_API_KEY }
});

// 1) Deposit: Charge Starter (Free) or VIP Card (Number + 3-digit PIN)
await fetch(process.env.SAFEWALLET_MERCHANT_CHARGE_URL, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "Bearer " + process.env.SAFEWALLET_API_KEY
  },
  body: JSON.stringify({
    cardNumber: "SW88XXXXXXXXXXXX",
    pin: "123",
    amountUsd: 25,
    reference: "dep_order_1001"
  })
});

// 2) Withdraw: Instant Payout to ANY SW88 Card (/payout or /credit)
await fetch(process.env.SAFEWALLET_MERCHANT_PAYOUT_URL, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "Bearer " + process.env.SAFEWALLET_API_KEY
  },
  body: JSON.stringify({
    toCardNumber: "SW88XXXXXXXXXXXX",
    amountUsd: 50,
    settlementSource: process.env.SAFEWALLET_SETTLEMENT_SOURCE || "auto", // "auto" (Recommended) or "platform_balance"
    reference: "wd_payout_2002"
  })
});`}
                      </pre>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isSw
                          ? `Njia zote zinakubaliwa papo hapo: ${apiUrl}/api/cards/safewallet/merchant/payout, /credit, na /withdraw. Kadi ya Treasury ya mshirika aliyepitishwa husawazishwa moja kwa moja kwenye hadhi ya VIP na chaguo la SAFEWALLET_SETTLEMENT_SOURCE=auto.`
                          : `All aliases live: ${apiUrl}/api/cards/safewallet/merchant/payout, /credit, and /withdraw. Approved partner Treasury cards are automatically synced to VIP settlement tier with SAFEWALLET_SETTLEMENT_SOURCE=auto (or platform_balance) ready out of the box.`}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* LIVE MERCHANT TRANSACTION & ANTI-SCAM AUDIT LEDGER */}
              <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                      {isSw
                        ? 'Historia ya Miamala ya Merchant & Ukaguzi wa Anti-Scam'
                        : 'Live Merchant Settlement & Anti-Scam Ledger'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isSw
                        ? 'Miamala halisi ya deposits (/charge), payouts (/payout & /credit), na majaribio ya utapeli yaliyozuiwa.'
                        : 'Real-time record of card charges, customer payouts, and blocked fraud attempts.'}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {transactions.length} {isSw ? 'miamala' : 'records'}
                  </span>
                </div>

                {transactions.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {isSw
                      ? 'Hakuna muamala wa merchant bado. Mara tu platform yako itakapoanza kutuma maombi ya /charge au /payout, yataonekana hapa papo hapo.'
                      : 'No merchant settlements yet. As soon as an approved partner calls /merchant/charge or /merchant/payout, receipts appear here instantly.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-amber-900/10 dark:border-amber-400/12 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 pr-4">{isSw ? 'Aina' : 'Type'}</th>
                          <th className="py-2.5 pr-4">{isSw ? 'Partner' : 'Partner'}</th>
                          <th className="py-2.5 pr-4">{isSw ? 'Kadi ya Mteja' : 'Customer Card'}</th>
                          <th className="py-2.5 pr-4">{isSw ? 'Rejea' : 'Reference'}</th>
                          <th className="py-2.5 pr-4 text-right">{isSw ? 'Kiasi' : 'Gross / Net'}</th>
                          <th className="py-2.5 text-right">{isSw ? 'Hali' : 'Status'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-900/8 dark:divide-amber-400/8 text-xs">
                        {transactions.map((tx) => (
                          <tr key={tx.id}>
                            <td className="py-3 pr-4 whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                                {tx.type === 'merchant_charge' ? (
                                  <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <ArrowUpRight className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
                                )}
                                {tx.type === 'merchant_charge'
                                  ? 'Charge'
                                  : tx.settlementSource === 'platform_withdrawal'
                                  ? 'Platform Withdrawal'
                                  : 'Treasury Payout'}
                              </span>
                            </td>
                            <td className="py-3 pr-4 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {tx.businessName}
                            </td>
                            <td className="py-3 pr-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {tx.customerCardMasked || `•••• ${tx.customerCardLast4}`}
                            </td>
                            <td className="py-3 pr-4 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {tx.reference}
                            </td>
                            <td className="py-3 pr-4 text-right font-mono tabular-nums whitespace-nowrap">
                              <div className="font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                                ${tx.grossUsd.toFixed(2)}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                Net ${tx.netUsd.toFixed(2)} (Fee {tx.brokerFeePct}%)
                              </div>
                            </td>
                            <td className="py-3 text-right whitespace-nowrap">
                              {tx.status === 'completed' ? (
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  Completed
                                </span>
                              ) : (
                                <span className="font-semibold text-rose-700 dark:text-rose-400">
                                  Blocked ({tx.fraudReason || 'Fraud'})
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: FOUNDER ADMIN COMPLIANCE & ANTI-SCAM OVERSIGHT CONSOLE     */}
      {/* ================================================================= */}
      {subTab === 'admin' && isAdmin && (
        <div className="rounded-2xl bg-white dark:bg-[#110E1B] border border-amber-900/12 dark:border-amber-400/15 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-amber-900/10 dark:border-amber-400/12">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldAlert className="w-4 h-4" />
                Founder Admin Anti-Scam Oversight
              </div>
              <h3 className="mt-1 font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                {isSw
                  ? 'Idhinisha Washirika, Weka Vikomo & Kill-Switch'
                  : 'Approve Worldwide Partners, Set Velocity Caps & Kill-Switch'}
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {adminPartners.length} {isSw ? 'maombi yote' : 'total applications'}
            </span>
          </div>

          {adminPartners.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {isSw
                ? 'Hakuna maombi ya washirika bado. Unaweza pia kuwasilisha ombi la platform yako mwenyewe (mfano Starbet) kwenye tab ya "2. Omba Ushirikiano" kisha uidhinishe hapa.'
                : 'No partner applications yet. Submit an application in tab 2 (for example Starbet) and approve it here to issue all 7 live credentials.'}
            </div>
          ) : (
            <div className="divide-y divide-amber-900/12 dark:divide-amber-400/12">
              {adminPartners.map((p) => {
                const edit = adminEdits[p.id] || {
                  dailyLimit: String(p.dailyVolumeLimitUsd),
                  singleTx: String(p.maxSingleTxUsd),
                  note: p.adminReviewNote || '',
                };
                const issuedKey = oneTimeSecrets[p.id];
                return (
                  <div key={p.id} className="py-5 first:pt-0 last:pb-0 space-y-3.5">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-display text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                            {p.businessName}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className={`font-semibold ${statusTextClass(p.status)}`}>
                            {statusLabel(p.status)}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-slate-500">
                            {p.countryCode} · {p.category}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-400">
                          {p.legalEntity} · {p.contactEmail} · Treasury:{' '}
                          <span className="font-mono text-[#18122B] dark:text-amber-200">
                            {p.treasuryCardNumber}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span>URL: {p.websiteUrl}</span>
                          <span>·</span>
                          <span className="text-emerald-700 dark:text-emerald-400">
                            HTTPS OK · Public Host OK · VIP Owner OK
                          </span>
                          {p.blockedFraudCount > 0 && (
                            <>
                              <span>·</span>
                              <span className="text-rose-600 dark:text-rose-400 font-semibold">
                                Blocked Fraud: {p.blockedFraudCount}
                              </span>
                            </>
                          )}
                        </div>
                        {p.antiScamChecks.flags.length > 0 && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-300">
                            Flags: {p.antiScamChecks.flags.join(' · ')}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {p.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleAdminReview(p, 'approve')}
                            disabled={adminActionId !== null}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 transition-colors disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isSw ? 'Idhinisha & Toa API Key' : 'Approve & Issue Key'}
                          </button>
                        )}
                        {p.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => handleAdminReview(p, 'suspend')}
                            disabled={adminActionId !== null}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-rose-700 text-white hover:bg-rose-800 transition-colors disabled:opacity-50"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            {isSw ? 'Simamisha (Kill-Switch)' : 'Suspend (Kill-Switch)'}
                          </button>
                        )}
                        {p.status === 'suspended' && (
                          <button
                            type="button"
                            onClick={() => handleAdminReview(p, 'reactivate')}
                            disabled={adminActionId !== null}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-700 text-white hover:bg-emerald-800 transition-colors disabled:opacity-50"
                          >
                            {isSw ? 'Washa Tena' : 'Reactivate'}
                          </button>
                        )}
                        {p.status === 'pending_review' && (
                          <button
                            type="button"
                            onClick={() => handleAdminReview(p, 'reject')}
                            disabled={adminActionId !== null}
                            className="px-3 py-2 rounded-xl text-xs font-semibold border border-rose-500/35 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10 transition-colors disabled:opacity-50"
                          >
                            {isSw ? 'Kataa' : 'Reject'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* LIMIT CONTROLS */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Daily Limit (USD)
                        </label>
                        <input
                          type="number"
                          min={100}
                          max={5000000}
                          value={edit.dailyLimit}
                          onChange={(e) =>
                            setAdminEdits((prev) => ({
                              ...prev,
                              [p.id]: { ...edit, dailyLimit: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg text-xs font-mono tabular-nums bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8]"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Max Single Tx (USD)
                        </label>
                        <input
                          type="number"
                          min={10}
                          max={100000}
                          value={edit.singleTx}
                          onChange={(e) =>
                            setAdminEdits((prev) => ({
                              ...prev,
                              [p.id]: { ...edit, singleTx: e.target.value },
                            }))
                          }
                          className="w-full px-3 py-2 rounded-lg text-xs font-mono tabular-nums bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8]"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                          Compliance Note
                        </label>
                        <input
                          type="text"
                          value={edit.note}
                          onChange={(e) =>
                            setAdminEdits((prev) => ({
                              ...prev,
                              [p.id]: { ...edit, note: e.target.value },
                            }))
                          }
                          placeholder="KYB verified..."
                          className="w-full px-3 py-2 rounded-lg text-xs bg-amber-950/[0.03] dark:bg-white/[0.04] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <button
                          type="button"
                          onClick={() => handleAdminReview(p, 'update_limits')}
                          disabled={adminActionId !== null}
                          className="w-full px-3 py-2 rounded-lg text-xs font-semibold border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-amber-100 hover:bg-amber-950/[0.04] dark:hover:bg-white/[0.05] disabled:opacity-50"
                        >
                          {isSw ? 'Hifadhi' : 'Save'}
                        </button>
                      </div>
                    </div>

                    {/* PLATFORM BALANCE WITHDRAWAL SETTLEMENT STATUS (PERMANENTLY ON · ZERO DEBT) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-amber-900/8 dark:border-amber-400/8 text-xs">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="text-slate-600 dark:text-slate-400">
                          {isSw ? 'Platform Balance Withdrawals:' : 'Platform Balance Withdrawals:'}{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {isSw ? 'ON Kudumu (Permanent ON)' : 'Permanently ON'}
                          </strong>
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                          {isSw ? 'Deni la SafeWallet: $0.00 (Direct Platform Deduction)' : 'SafeWallet Debt: $0.00 (Direct Platform Deduction)'}
                        </span>
                      </div>
                    </div>

                    {issuedKey && (
                      <div className="p-3.5 rounded-xl border border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                            LIVE SAFEWALLET_API_KEY (One-Time Secret):
                          </div>
                          <div className="font-mono text-xs break-all text-emerald-950 dark:text-emerald-100">
                            {issuedKey}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPartnerId(p.id);
                            setSubTab('credentials');
                          }}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 text-white shrink-0"
                        >
                          {isSw ? 'Fungua Taarifa Zote 7' : 'Open All 7 Secrets'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
