import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  BookUser,
  Bot,
  Building2,
  ChevronRight,
  Clock,
  Crown,
  Globe,
  Link2,
  Lock,
  Moon,
  Plus,
  RotateCcw,
  Scale,
  Server,
  Shield,
  ShieldCheck,
  Sun,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import { auth, onAuthStateChanged } from '../lib/firebase';
import { ChainId, FiatCurrency } from '../types/wallet';
import { FIAT_META, shortenAddress } from '../utils/cryptoEngine';
import { useTranslations } from '../utils/i18n';
import { AdminControlDashboardModal } from './AdminControlDashboardModal';
import { CeoAiCouncilPage } from './CeoAiCouncilPage';
import { LegalPolicyModal } from './LegalPolicyModal';
import { PartnerControlDashboardModal } from './PartnerControlDashboardModal';

function formatCountdownRemaining(targetTs: number | null, isSw: boolean): string {
  if (!targetTs) return isSw ? 'ndani ya masaa 24' : 'within 24 hours';
  const diffMs = Math.max(0, targetTs - Date.now());
  if (diffMs === 0) return isSw ? 'inakamilika sasa hivi' : 'completing shortly';
  const hours = Math.floor(diffMs / (60 * 60 * 1000));
  const mins = Math.floor((diffMs % (60 * 60 * 1000)) / (60 * 1000));
  if (hours > 0) {
    return isSw ? `baada ya saa ${hours} na dak ${mins}` : `in ${hours}h ${mins}m`;
  }
  return isSw ? `baada ya dakika ${Math.max(1, mins)}` : `in ${Math.max(1, mins)}m`;
}

export function SettingsView({ onOpenWalletManager }: { onOpenWalletManager: () => void }) {
  const {
    activeWallet,
    wallets,
    currency,
    setCurrency,
    theme,
    toggleTheme,
    language,
    setLanguage,
    liveTicker,
    toggleLiveTicker,
    pinCode,
    setPinCode,
    lockNow,
    autoLockMinutes,
    setAutoLockMinutes,
    txSigningEnabled,
    setTxSigningEnabled,
    contacts,
    addContact,
    deleteContact,
    wcSessions,
    disconnectWalletConnect,
    notifications,
    markAllNotificationsRead,
    priceAlerts,
    togglePriceAlert,
    blockHeights,
    gasPricesGwei,
    chainStatus,
    resetWalletApp,
    cloudVaultStatus,
    cloudPrimaryWalletAddress,
  } = useWallet();

  const t = useTranslations(language);
  const [subModal, setSubModal] = useState<
    null | 'security' | 'contacts' | 'walletconnect' | 'nodes' | 'notifications' | 'pin'
  >(null);

  const [newPin, setNewPin] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactChain, setContactChain] = useState<ChainId>('ethereum');
  const [contactAddr, setContactAddr] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);
  const [showCeoAiCouncil, setShowCeoAiCouncil] = useState(false);
  const [showPartnerDashboard, setShowPartnerDashboard] = useState(false);
  const [showLegalPolicy, setShowLegalPolicy] = useState(false);
  const [roleAccess, setRoleAccess] = useState<{
    isAdmin: boolean;
    hasApprovedPartner: boolean;
    approvedPartnersCount: number;
    pendingPartnersCount: number;
    nextAutoApproveAt: number | null;
  }>({
    isAdmin: false,
    hasApprovedPartner: false,
    approvedPartnersCount: 0,
    pendingPartnersCount: 0,
    nextAutoApproveAt: null,
  });
  const isSw = language === 'sw';

  const refreshRoleAccess = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) {
      setRoleAccess({
        isAdmin: false,
        hasApprovedPartner: false,
        approvedPartnersCount: 0,
        pendingPartnersCount: 0,
        nextAutoApproveAt: null,
      });
      setShowAdminDashboard(false);
      setShowPartnerDashboard(false);
      return;
    }
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/settings/access-roles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ firebaseIdToken: token }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        isAdmin?: boolean;
        hasApprovedPartner?: boolean;
        approvedPartnersCount?: number;
        pendingPartnersCount?: number;
        nextAutoApproveAt?: number | null;
      };
      if (res.ok && json.ok) {
        setRoleAccess({
          isAdmin: Boolean(json.isAdmin),
          hasApprovedPartner: Boolean(json.hasApprovedPartner),
          approvedPartnersCount: Number(json.approvedPartnersCount || 0),
          pendingPartnersCount: Number(json.pendingPartnersCount || 0),
          nextAutoApproveAt: json.nextAutoApproveAt ?? null,
        });
      }
    } catch {
      // Fail closed: never expose admin or partner dashboards if role check fails
      setRoleAccess({
        isAdmin: false,
        hasApprovedPartner: false,
        approvedPartnersCount: 0,
        pendingPartnersCount: 0,
        nextAutoApproveAt: null,
      });
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, () => {
      void refreshRoleAccess();
    });
    return () => unsub();
  }, [refreshRoleAccess]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const archiveClientDelete = (payload: {
    itemType: 'user_contact' | 'user_wallet_record';
    originalId: string;
    label: string;
    subtitle: string;
    reason: string;
    metadata: Record<string, string | number | boolean>;
  }) => {
    const ownerWallet = activeWallet?.addresses?.ethereum;
    void fetch('/api/trash/archive-client-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        ownerWallet,
      }),
    }).catch(() => {
      // Non-blocking audit archive
    });
  };

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.length === 6 && /^\d{6}$/.test(newPin)) {
      setPinCode(newPin);
      setNewPin('');
      setSubModal('security');
    }
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || contactAddr.trim().length < 8) return;
    addContact({
      name: contactName.trim(),
      chainId: contactChain,
      address: contactAddr.trim(),
    });
    setContactName('');
    setContactAddr('');
  };

  const handlePermanentDeleteContact = (c: {
    id: string;
    name: string;
    chainId: ChainId;
    address: string;
  }) => {
    archiveClientDelete({
      itemType: 'user_contact',
      originalId: c.id,
      label: c.name,
      subtitle: `${NETWORKS[c.chainId].shortName} · ${c.address}`,
      reason: 'Permanently deleted contact by user in Settings',
      metadata: {
        name: c.name,
        chainId: c.chainId,
        address: c.address,
      },
    });
    deleteContact(c.id);
  };

  const handleConfirmResetVault = async (deleteCloudVault: boolean) => {
    archiveClientDelete({
      itemType: 'user_wallet_record',
      originalId: activeWallet.id,
      label: deleteCloudVault
        ? `Permanent Cloud + Local Vault Reset: ${activeWallet.name}`
        : `Local Cache Clear: ${activeWallet.name}`,
      subtitle: `${wallets.length} wallet(s) · ${activeWallet.addresses.ethereum}`,
      reason: deleteCloudVault
        ? 'User explicitly deleted both local and permanent cloud vault in Settings (non-secret metadata only)'
        : 'User cleared local browser cache only (permanent cloud vault preserved)',
      metadata: {
        walletName: activeWallet.name,
        walletsCount: wallets.length,
        evmAddress: activeWallet.addresses.ethereum,
        contactsCount: contacts.length,
        deleteCloudVault,
      },
    });
    await resetWalletApp({ deleteCloudVault });
    setConfirmReset(false);
  };

  const syncedChainsCount = Object.values(chainStatus).filter((s) => s.ok).length;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="px-1 flex items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-amber-600 dark:text-amber-300/80 mb-1">
            <Crown className="w-3.5 h-3.5" />
            <span>Chamber Preferences</span>
          </div>
          <h1 className="font-display text-3xl font-bold text-[#18122B] dark:text-[#F8F5EE]">
            {t.settings}
          </h1>
          <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-1">
            Security preferences, live mainnet RPC node telemetry, address book, and local vault controls
          </p>
        </div>
      </div>

      <section className="royal-aura-card rounded-3xl bg-white/90 dark:bg-[#0D0B17]/95 border border-amber-900/12 dark:border-amber-400/20 divide-y divide-amber-900/10 dark:divide-white/6 overflow-hidden">
        <button
          onClick={onOpenWalletManager}
          className="w-full px-6 py-4 flex items-center justify-between hover:bg-amber-500/[0.04] text-left transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-600 dark:text-amber-300 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">{t.wallets}</div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {activeWallet.name} · {wallets.length} total
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-500/70" />
        </button>

        <div className="px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-amber-600 dark:text-amber-300 flex items-center justify-center">
              {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">{t.darkMode}</div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {theme === 'dark' ? 'Royal Obsidian dark surface active' : 'Ivory Palace light surface active'}
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={theme === 'dark'}
            onClick={toggleTheme}
            className={`w-12 h-7 rounded-full p-1 transition-all ${
              theme === 'dark'
                ? 'bg-gradient-to-r from-[#D49B28] to-[#F5C451] shadow-[0_0_16px_-4px_rgba(245,196,81,0.65)]'
                : 'bg-[#D6CFC2]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full transition-transform ${
                theme === 'dark' ? 'translate-x-5 bg-[#090612]' : 'translate-x-0 bg-white'
              }`}
            />
          </button>
        </div>

        <button
          onClick={() => setSubModal('security')}
          className="w-full px-6 py-4 flex items-center justify-between hover:bg-amber-500/[0.04] text-left transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-400/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Shield className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">{t.security}</div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {pinCode ? 'Strict 6-Digit Passcode Active' : 'Passcode not set'} · Signing{' '}
                {txSigningEnabled ? 'Confirm On' : 'Instant'}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-500/70" />
        </button>
      </section>

      <section className="royal-aura-card rounded-3xl bg-white/90 dark:bg-[#0D0B17]/95 border border-amber-900/12 dark:border-amber-400/20 divide-y divide-amber-900/10 dark:divide-white/6 overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-[#18122B] dark:text-[#F8F5EE] flex items-center justify-center">
              <Globe className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">{t.currency}</div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">Live FX conversion</div>
            </div>
          </div>
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as FiatCurrency)}
            className="h-9 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
          >
            {Object.entries(FIAT_META).map(([code, meta]) => (
              <option key={code} value={code}>
                {code} — {meta.label}
              </option>
            ))}
          </select>
        </div>

        <div className="px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-amber-600 dark:text-amber-300 flex items-center justify-center font-bold text-xs">
              {language.toUpperCase()}
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">{t.language}</div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">English / Kiswahili</div>
            </div>
          </div>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as 'en' | 'sw')}
            className="h-9 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
          >
            <option value="en">English</option>
            <option value="sw">Kiswahili</option>
          </select>
        </div>

        <div className="px-6 py-4 flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
              Auto-Refresh Live Prices
            </div>
            <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
              Poll market feeds & mainnet RPCs every 60s
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={liveTicker}
            onClick={toggleLiveTicker}
            className={`w-12 h-7 rounded-full p-1 transition-all ${
              liveTicker
                ? 'bg-gradient-to-r from-[#D49B28] to-[#F5C451] shadow-[0_0_16px_-4px_rgba(245,196,81,0.65)]'
                : 'bg-[#D6CFC2] dark:bg-[#231D38]'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full transition-transform ${
                liveTicker ? 'translate-x-5 bg-[#090612]' : 'translate-x-0 bg-white'
              }`}
            />
          </button>
        </div>
      </section>

      <section className="royal-aura-card rounded-3xl bg-white/90 dark:bg-[#0D0B17]/95 border border-amber-900/12 dark:border-amber-400/20 divide-y divide-amber-900/10 dark:divide-white/6 overflow-hidden">
        <button
          onClick={() => setSubModal('contacts')}
          className="w-full px-6 py-4 flex items-center justify-between hover:bg-amber-500/[0.04] text-left transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-[#18122B] dark:text-[#F8F5EE] flex items-center justify-center">
              <BookUser className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                {t.addressBook}
              </div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {contacts.length} saved contacts
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-500/70" />
        </button>

        <button
          onClick={() => setSubModal('walletconnect')}
          className="w-full px-6 py-4 flex items-center justify-between hover:bg-amber-500/[0.04] text-left transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-400/25 text-violet-600 dark:text-violet-300 flex items-center justify-center">
              <Link2 className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                Saved DApp Permissions
              </div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {wcSessions.length} active entries
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-500/70" />
        </button>

        <button
          onClick={() => setSubModal('notifications')}
          className="w-full px-6 py-4 flex items-center justify-between hover:bg-amber-500/[0.04] text-left transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-600 dark:text-amber-300 flex items-center justify-center">
              <Bell className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                {t.notifications} & {t.priceAlerts}
              </div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {unreadCount} unread · {priceAlerts.length} price alerts
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-500/70" />
        </button>

        <button
          onClick={() => setSubModal('nodes')}
          className="w-full px-6 py-4 flex items-center justify-between hover:bg-amber-500/[0.04] text-left transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-[#18122B] dark:text-[#F8F5EE] flex items-center justify-center">
              <Server className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">{t.nodes}</div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {syncedChainsCount} live RPC endpoints synced
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-500/70" />
        </button>

        <button
          type="button"
          onClick={() => setShowLegalPolicy(true)}
          className="w-full px-6 py-4 flex items-center justify-between gap-4 hover:bg-amber-500/[0.04] text-left transition-colors"
        >
          <div className="flex items-center gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <Scale className="w-4 h-4" />
            </span>
            <div>
              <div className="text-sm font-medium text-[#18122B] dark:text-[#F8F5EE]">
                {isSw ? 'Sera ya Faragha & Masharti (Privacy Policy)' : 'Privacy Policy & Terms of Governance'}
              </div>
              <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                {isSw
                  ? 'Soma sera halisi ya SafeWallet inayosasishwa moja kwa moja'
                  : 'Read live SafeWallet Privacy Policy, Terms & compliance updates'}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-500/70" />
        </button>
      </section>

      {/* STRICT ROLE-BASED DASHBOARDS: Admin Dashboard + Standalone CEO AI Council ONLY for verified Founder Admin */}
      {roleAccess.isAdmin && (
        <div className="space-y-3">
          <section className="royal-aura-card rounded-3xl bg-gradient-to-br from-[#075E54] via-[#0A4D46] to-[#0B141A] border border-emerald-400/35 overflow-hidden shadow-[0_18px_45px_-20px_rgba(0,168,132,0.45)]">
            <button
              type="button"
              onClick={() => setShowCeoAiCouncil(true)}
              className="w-full px-6 py-5 flex items-center justify-between gap-4 hover:bg-white/[0.06] text-left transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="w-11 h-11 rounded-2xl bg-[#00A884] text-[#0B141A] flex items-center justify-center shrink-0 shadow-[0_0_20px_-4px_rgba(0,168,132,0.75)]">
                  <Bot className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <span>{isSw ? 'CEO AI Council (7 Experts)' : 'CEO AI Council (7 Experts)'}</span>
                    <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-white/15 text-emerald-100">
                      FULL PAGE
                    </span>
                  </div>
                  <div className="text-xs text-emerald-100/80 mt-0.5">
                    {isSw
                      ? 'Siri ya CEO Pekee · WhatsApp Group ya Wataalamu 7 wenye Full Control ya Admin, Hukumu & Privacy Policy'
                      : 'Private CEO Only · Standalone Full-Page WhatsApp Executive Council with Full Admin, Verdict & Policy Authority'}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-emerald-200 shrink-0" />
            </button>
          </section>

          <section className="royal-aura-card rounded-3xl bg-gradient-to-br from-[#18122B] via-[#1C1433] to-[#120D22] border border-amber-400/30 overflow-hidden shadow-[0_18px_45px_-20px_rgba(245,196,81,0.35)]">
            <button
              type="button"
              onClick={() => setShowAdminDashboard(true)}
              className="w-full px-6 py-5 flex items-center justify-between gap-4 hover:bg-amber-400/[0.06] text-left transition-colors"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#D49B28] to-[#F5C451] text-[#090612] flex items-center justify-center shrink-0 shadow-[0_0_20px_-4px_rgba(245,196,81,0.65)]">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#FAF5E8]">
                    {isSw ? 'Admin Control Dashboard' : 'Admin Control Dashboard'}
                  </div>
                  <div className="text-xs text-[#C6BBD6] mt-0.5">
                    {isSw
                      ? 'Founder Admin Pekee · Udhibiti kamili wa Users, Kadi, Partners, Admin Trash na Audit Log'
                      : 'Founder Admin Only · Central control for Users, Cards, Partners, Admin Trash, and Audit Log'}
                  </div>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-amber-300 shrink-0" />
            </button>
          </section>
        </div>
      )}

      {/* APPROVED PARTNER SELF-CONTROL DASHBOARD: Visible ONLY after Admin approval or 24h auto-approval */}
      {roleAccess.hasApprovedPartner && (
        <section className="royal-aura-card rounded-3xl bg-white/95 dark:bg-[#0D0B17]/95 border border-emerald-500/30 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPartnerDashboard(true)}
            className="w-full px-6 py-5 flex items-center justify-between gap-4 hover:bg-emerald-500/[0.05] text-left transition-colors"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span className="w-11 h-11 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE]">
                  {isSw ? 'Partner Control Dashboard' : 'Partner Control Dashboard'}
                </div>
                <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
                  {isSw
                    ? `Akaunti ${roleAccess.approvedPartnersCount} iliyoidhinishwa · Dhibiti biashara yako, API Keys, Webhooks, Treasury, vikomo na miamala yako pekee`
                    : `${roleAccess.approvedPartnersCount} approved partner account${roleAccess.approvedPartnersCount > 1 ? 's' : ''} · Control your own profile, API keys, webhooks, treasury, limits & CSV exports`}
                </div>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </button>
        </section>
      )}

      {/* PENDING 24-HOUR PARTNER REVIEW NOTICE (before approval unlocks Partner Dashboard) */}
      {!roleAccess.hasApprovedPartner && roleAccess.pendingPartnersCount > 0 && (
        <section className="rounded-3xl bg-white/90 dark:bg-[#0D0B17]/95 border border-amber-500/25 px-6 py-4 flex items-center gap-3.5">
          <span className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
              {isSw
                ? 'Maombi ya Partner Yanasubiri Uidhinishaji (24h Auto-Approval)'
                : 'Partner Application Pending Review (24h Auto-Approval)'}
            </div>
            <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">
              {isSw
                ? `Partner Control Dashboard itafunguka hapa kwenye Settings mara tu Admin atakapokuidhinisha au moja kwa moja ${formatCountdownRemaining(roleAccess.nextAutoApproveAt, true)}.`
                : `Your Partner Control Dashboard will automatically unlock here in Settings once approved by Admin or automatically ${formatCountdownRemaining(roleAccess.nextAutoApproveAt, false)}.`}
            </div>
          </div>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <button
          onClick={lockNow}
          className="px-4 py-2.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE] inline-flex items-center gap-2 hover:border-amber-400/50 transition-colors"
        >
          <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
          <span>{t.lockWallet}</span>
        </button>

        {confirmReset ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => void handleConfirmResetVault(false)}
              className="px-3.5 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold"
            >
              {language === 'sw' ? 'Futa Cache ya Kivinjari Tu' : 'Clear Local Cache Only'}
            </button>
            {cloudVaultStatus === 'locked_synced' && cloudPrimaryWalletAddress && (
              <button
                onClick={() => void handleConfirmResetVault(true)}
                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold"
              >
                {language === 'sw'
                  ? 'Futa Kabisa (Local + Cloud Vault)'
                  : 'Delete Permanent Vault (Local + Cloud)'}
              </button>
            )}
            <button
              onClick={() => setConfirmReset(false)}
              className="px-3 py-2 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-white/10 text-xs font-semibold"
            >
              {language === 'sw' ? 'Ghairi' : 'Cancel'}
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmReset(true)}
            className="px-3.5 py-2 rounded-xl text-xs font-medium text-[#8B7E96] hover:text-rose-500 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{language === 'sw' ? 'Futa / Reset Vault' : 'Reset / Delete Vault'}</span>
          </button>
        )}
      </div>

      {subModal && (
        <div className="fixed inset-0 z-50 bg-[#040308]/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg royal-aura-card bg-[#FAF8F4] dark:bg-[#0D0B17] rounded-t-3xl sm:rounded-3xl border border-amber-900/15 dark:border-amber-400/20 max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
              <h3 className="font-display text-xl font-bold text-[#18122B] dark:text-[#F8F5EE] capitalize">
                {subModal === 'pin' ? 'Set 6-Digit Passcode' : subModal}
              </h3>
              <button
                onClick={() => setSubModal(null)}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10 hover:text-amber-600 dark:hover:text-amber-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {subModal === 'security' && (
                <>
                  <div className="flex items-center justify-between py-2">
                    <div>
                      <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        Passcode Lock
                      </div>
                      <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        {pinCode ? 'Strict 6-digit PIN enabled' : 'Protect vault on startup'}
                      </div>
                    </div>
                    {pinCode ? (
                      <button
                        onClick={() => setPinCode(null)}
                        className="px-3.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs font-semibold"
                      >
                        Disable PIN
                      </button>
                    ) : (
                      <button
                        onClick={() => setSubModal('pin')}
                        className="px-3.5 py-1.5 rounded-xl royal-gold-cta text-xs font-bold"
                      >
                        Enable PIN
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between py-2 border-t border-amber-900/10 dark:border-white/8">
                    <div>
                      <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                        Transaction Signing Confirmation
                      </div>
                      <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        Require review screen before signing
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTxSigningEnabled(!txSigningEnabled)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-all ${
                        txSigningEnabled
                          ? 'bg-gradient-to-r from-[#D49B28] to-[#F5C451]'
                          : 'bg-[#D6CFC2] dark:bg-[#231D38]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full transition-transform ${
                          txSigningEnabled ? 'translate-x-5 bg-[#090612]' : 'translate-x-0 bg-white'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between py-2 border-t border-amber-900/10 dark:border-white/8">
                    <span className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                      Auto-Lock
                    </span>
                    <select
                      value={autoLockMinutes}
                      onChange={(e) => setAutoLockMinutes(Number(e.target.value))}
                      className="h-9 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]"
                    >
                      <option value={0}>Immediate</option>
                      <option value={1}>1 minute</option>
                      <option value={5}>5 minutes</option>
                      <option value={15}>15 minutes</option>
                    </select>
                  </div>
                </>
              )}

              {subModal === 'pin' && (
                <form onSubmit={handleSavePin} className="space-y-4">
                  <p className="text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                    Enter a 6-digit numeric passcode to strictly lock vault access.
                  </p>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="w-full h-12 text-center tracking-[0.5em] text-xl font-bold rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/25 text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    disabled={newPin.length !== 6}
                    className="w-full h-12 rounded-xl royal-gold-cta font-bold text-sm disabled:opacity-40"
                  >
                    Save Passcode
                  </button>
                </form>
              )}

              {subModal === 'contacts' && (
                <>
                  <form
                    onSubmit={handleAddContact}
                    className="space-y-2.5 pb-4 border-b border-amber-900/10 dark:border-white/8"
                  >
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={contactName}
                        onChange={(e) => setContactName(e.target.value)}
                        placeholder="Contact name"
                        className="h-10 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
                      />
                      <select
                        value={contactChain}
                        onChange={(e) => setContactChain(e.target.value as ChainId)}
                        className="h-10 px-2.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
                      >
                        {Object.values(NETWORKS).map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={contactAddr}
                        onChange={(e) => setContactAddr(e.target.value)}
                        placeholder="Wallet address"
                        className="flex-1 h-10 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono text-[#18122B] dark:text-[#F8F5EE] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-4 h-10 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </form>

                  <div className="divide-y divide-amber-900/10 dark:divide-white/8">
                    {contacts.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                        No saved contacts yet.
                      </div>
                    ) : (
                      contacts.map((c) => (
                        <div key={c.id} className="py-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                              {c.name}
                            </div>
                            <div className="text-xs font-mono text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                              {NETWORKS[c.chainId].shortName} · {shortenAddress(c.address, 8, 6)}
                            </div>
                          </div>
                          <button
                            onClick={() => handlePermanentDeleteContact(c)}
                            aria-label="Delete contact"
                            className="w-8 h-8 rounded-lg text-[#8B7E96] hover:text-rose-500 flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {subModal === 'walletconnect' && (
                <div className="space-y-3">
                  {wcSessions.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                      No saved DApp entries.
                    </div>
                  ) : (
                    wcSessions.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-2xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE] truncate">
                            {s.dappName}
                          </div>
                          <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                            {NETWORKS[s.chainId].name} · {s.dappUrl}
                          </div>
                        </div>
                        <button
                          onClick={() => disconnectWalletConnect(s.id)}
                          className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-semibold shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {subModal === 'notifications' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B5F7A] dark:text-[#9C91AD]">
                      Activity Alerts
                    </span>
                    <button
                      onClick={markAllNotificationsRead}
                      className="text-xs font-semibold text-amber-700 dark:text-amber-300"
                    >
                      Mark all read
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[#6B5F7A] dark:text-[#9C91AD]">
                      No notifications yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`rounded-xl p-3 text-xs ${
                            n.read
                              ? 'bg-[#F5F1E8] dark:bg-[#151123]'
                              : 'bg-amber-500/10 border border-amber-400/25'
                          }`}
                        >
                          <div className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                            {n.title}
                          </div>
                          <div className="text-[#6B5F7A] dark:text-[#9C91AD] mt-0.5">{n.message}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  {priceAlerts.length > 0 && (
                    <div className="pt-2 border-t border-amber-900/10 dark:border-white/8 space-y-2">
                      <span className="text-xs font-semibold text-[#6B5F7A] dark:text-[#9C91AD]">
                        Price Alerts
                      </span>
                      {priceAlerts.map((pa) => (
                        <div
                          key={pa.tokenId}
                          className="flex items-center justify-between rounded-xl bg-[#F5F1E8] dark:bg-[#151123] px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                            {pa.symbol} target ${pa.targetPriceUsd}
                          </span>
                          <button
                            onClick={() => togglePriceAlert(pa.tokenId)}
                            className="text-rose-500 font-semibold"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {subModal === 'nodes' && (
                <div className="divide-y divide-amber-900/10 dark:divide-white/8">
                  {Object.values(NETWORKS).map((n) => {
                    const height = blockHeights[n.id];
                    const gas = gasPricesGwei[n.id];
                    const status = chainStatus[n.id];
                    const feeDisplay =
                      gas !== undefined
                        ? n.id === 'bitcoin'
                          ? `${gas} sat/vB`
                          : n.id === 'solana'
                          ? `${gas} SOL`
                          : `${gas} ${n.gasUnit}`
                        : n.avgBlockTime;
                    return (
                      <div key={n.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                            {n.name}
                          </div>
                          <div className="font-mono text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                            {n.rpcUrl}
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div
                            className={`font-mono font-semibold ${
                              status?.ok === false
                                ? 'text-rose-500'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {height ? `#${height.toLocaleString()}` : status?.ok === false ? 'Offline' : '—'}
                          </div>
                          <div className="text-[#8B7E96]">{feeDisplay}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {roleAccess.isAdmin && showAdminDashboard && (
        <AdminControlDashboardModal onClose={() => setShowAdminDashboard(false)} />
      )}

      {roleAccess.isAdmin && showCeoAiCouncil && (
        <CeoAiCouncilPage
          onClose={() => setShowCeoAiCouncil(false)}
          onAfterServerAction={() => void refreshRoleAccess()}
        />
      )}

      {roleAccess.hasApprovedPartner && showPartnerDashboard && (
        <PartnerControlDashboardModal
          onClose={() => setShowPartnerDashboard(false)}
          onPartnerListChanged={() => void refreshRoleAccess()}
        />
      )}

      {showLegalPolicy && <LegalPolicyModal onClose={() => setShowLegalPolicy(false)} />}
    </div>
  );
}
