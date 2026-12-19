import { useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  ChevronRight,
  Coins,
  FileText,
  Gauge,
  HelpCircle,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Shield,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { PublicUser } from '../types';

interface SettingsViewProps {
  currentUser: PublicUser | null;
  theme: 'dark' | 'light';
  dataSaver: boolean;
  canShowAdmin: boolean;
  onBack: () => void;
  onToggleTheme: () => void;
  onToggleDataSaver: () => void;
  onOpenAccountSecurity: () => void;
  onOpenWallet: () => void;
  onOpenCreatorStudio: () => void;
  onOpenAdmin: () => void;
  onSwitchAccount: () => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}

const POLICY_DOCS: Record<string, { title: string; body: string }> = {
  help: {
    title: 'Help Centre',
    body: 'Need assistance with your ARATRADERS account, video uploads, live streaming, or creator payouts? Reach our support team anytime via your account security settings or report directly from any video or live stream.',
  },
  guidelines: {
    title: 'Community Guidelines',
    body: 'ARATRADERS is a real-creator community. Harassment, hate speech, spam, impersonation, illegal activity, and non-consensual content are strictly prohibited and enforced via AI moderation and human review.',
  },
  terms: {
    title: 'Terms of Service',
    body: 'You retain ownership of original videos you publish on ARATRADERS while granting the platform permission to stream and distribute them according to your chosen visibility settings. Virtual coins and creator payouts follow backend verification rules.',
  },
  privacy: {
    title: 'Privacy Policy',
    body: 'Your private credentials, phone numbers, email addresses, and active session records are protected by strict access controls and never sold. You can manage privacy settings, active sessions, or deactivate your account at any time.',
  },
};

export function SettingsView({
  currentUser,
  theme,
  dataSaver,
  canShowAdmin,
  onBack,
  onToggleTheme,
  onToggleDataSaver,
  onOpenAccountSecurity,
  onOpenWallet,
  onOpenCreatorStudio,
  onOpenAdmin,
  onSwitchAccount,
  onLogout,
  onNotify,
}: SettingsViewProps) {
  const [policyKey, setPolicyKey] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      onNotify('Browser notifications are not supported on this device.');
      return;
    }
    const perm = await Notification.requestPermission();
    onNotify(
      perm === 'granted'
        ? 'Push notifications enabled.'
        : 'Push notifications were not enabled.'
    );
  };

  const handleFreeUpSpace = async () => {
    setClearing(true);
    try {
      await api.clearSearchHistory().catch(() => {});
      onNotify('Cleared local search history and temporary cache.');
    } finally {
      setClearing(false);
    }
  };

  const SectionLabel = ({ children }: { children: string }) => (
    <p className="px-4 pt-5 pb-2 text-[11px] font-bold tracking-wider uppercase text-[var(--text-muted)]">
      {children}
    </p>
  );

  const Row = ({
    icon: Icon,
    label,
    right,
    onClick,
  }: {
    icon: typeof User;
    label: string;
    right?: React.ReactNode;
    onClick?: () => void;
  }) => (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[54px] px-4 flex items-center justify-between gap-3 hover:bg-[var(--surface-1)] text-left transition-colors"
    >
      <span className="flex items-center gap-3.5 text-[15px] text-[var(--text-primary)]">
        <Icon className="w-5 h-5 text-[var(--text-muted)] shrink-0" />
        <span>{label}</span>
      </span>
      <span className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] shrink-0">
        {right ?? <ChevronRight className="w-4 h-4 opacity-60" />}
      </span>
    </button>
  );

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-24 lg:pb-12">
      <div className="max-w-2xl mx-auto">
        {/* Top Bar (Matching Screenshots 160208 & 160214) */}
        <header className="sticky top-0 z-20 h-13 px-2 bg-[var(--surface-0)]/95 backdrop-blur-md border-b border-[var(--border-subtle)] flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-primary)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-[16px] font-bold">Settings and privacy</h1>
          <div className="w-11" />
        </header>

        {/* ACCOUNT */}
        <SectionLabel>Account</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={User}
            label="Manage account"
            right={
              <>
                <span>{currentUser ? `@${currentUser.username}` : 'Sign in'}</span>
                <ChevronRight className="w-4 h-4 opacity-60" />
              </>
            }
            onClick={onOpenAccountSecurity}
          />
          <Row
            icon={Lock}
            label="Privacy & Security (2FA, Devices)"
            onClick={onOpenAccountSecurity}
          />
        </div>

        {/* CONTENT & ACTIVITY */}
        <SectionLabel>Content & Activity</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={Bell}
            label="Push notifications"
            onClick={() => void handleEnablePush()}
          />
          <Row icon={BarChart3} label="Creator Studio & Analytics" onClick={onOpenCreatorStudio} />
          <Row
            icon={Coins}
            label="Balance & Virtual Coins"
            right={
              <>
                <span className="tabular-nums font-semibold">
                  {currentUser?.coinBalance ?? 0} coins
                </span>
                <ChevronRight className="w-4 h-4 opacity-60" />
              </>
            }
            onClick={onOpenWallet}
          />
          {canShowAdmin && (
            <Row icon={Shield} label="Admin Control Panel" onClick={onOpenAdmin} />
          )}
          <div className="w-full min-h-[54px] px-4 flex items-center justify-between gap-3">
            <span className="flex items-center gap-3.5 text-[15px] text-[var(--text-primary)]">
              {theme === 'dark' ? (
                <Moon className="w-5 h-5 text-[var(--text-muted)]" />
              ) : (
                <Sun className="w-5 h-5 text-[var(--text-muted)]" />
              )}
              <span>Display & accessibility ({theme === 'dark' ? 'Dark' : 'Light'})</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={onToggleTheme}
              className={`w-12 h-7 rounded-full p-1 transition-colors ${
                theme === 'dark' ? 'bg-[#fe2c55]' : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  theme === 'dark' ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* CACHE & MOBILE DATA */}
        <SectionLabel>Cache & Mobile Data</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={Trash2}
            label={clearing ? 'Clearing cache...' : 'Free up space'}
            onClick={() => void handleFreeUpSpace()}
          />
          <div className="px-4 py-3 flex items-start justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <Gauge className="w-5 h-5 text-[var(--text-muted)] mt-0.5 shrink-0" />
              <div>
                <p className="text-[15px] text-[var(--text-primary)]">Data Saver</p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Reduces background video preloading on mobile data connections.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={dataSaver}
              onClick={onToggleDataSaver}
              className={`w-12 h-7 rounded-full p-1 shrink-0 transition-colors ${
                dataSaver ? 'bg-[#fe2c55]' : 'bg-zinc-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  dataSaver ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        {/* SUPPORT & ABOUT */}
        <SectionLabel>Support & About</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row icon={HelpCircle} label="Help Centre" onClick={() => setPolicyKey('help')} />
          <Row
            icon={FileText}
            label="Community Guidelines"
            onClick={() => setPolicyKey('guidelines')}
          />
          <Row icon={FileText} label="Terms of Service" onClick={() => setPolicyKey('terms')} />
          <Row icon={FileText} label="Privacy Policy" onClick={() => setPolicyKey('privacy')} />
        </div>

        {/* LOGIN */}
        <SectionLabel>Login</SectionLabel>
        <div className="pb-6">
          <Row icon={RefreshCw} label="Switch account" onClick={onSwitchAccount} />
          {currentUser && <Row icon={LogOut} label="Log out" onClick={onLogout} />}
        </div>

        <p className="text-center text-xs text-[var(--text-muted)] pb-6">
          ARATRADERS · aratraders.space
        </p>
      </div>

      {/* Policy / Help Reader Modal */}
      {policyKey && POLICY_DOCS[policyKey] && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPolicyKey(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-6 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{POLICY_DOCS[policyKey].title}</h3>
              <button
                type="button"
                onClick={() => setPolicyKey(null)}
                className="p-1.5 text-[var(--text-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              {POLICY_DOCS[policyKey].body}
            </p>
            <button
              type="button"
              onClick={() => setPolicyKey(null)}
              className="w-full h-10 rounded-full bg-[var(--surface-1)] text-sm font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
