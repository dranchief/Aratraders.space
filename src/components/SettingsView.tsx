import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BadgeCheck,
  Ban,
  BarChart3,
  Bell,
  BellRing,
  ChevronRight,
  Coins,
  Download,
  Eye,
  FileText,
  Filter,
  Gauge,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  MessageSquare,
  Moon,
  PlayCircle,
  RefreshCw,
  Scissors,
  Shield,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sparkles,
  Subtitles,
  Sun,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { PublicUser, UserPreferences } from '../types';
import { Avatar } from './Avatar';
import { PWAInstallButton } from './PWAInstall';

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
  onCurrentUserUpdated?: (user: PublicUser) => void;
  onRefreshFeed?: () => void;
  onNotify: (msg: string) => void;
}

const DEFAULT_PREFS: UserPreferences = {
  language: 'en',
  autoPlayNext: true,
  autoCaptions: false,
  defaultQuality: 'auto',
  restrictedMode: false,
  showOnlineStatus: true,
  reducedMotion: false,
  defaultAllowComments: true,
  defaultAllowDuet: true,
  defaultAllowStitch: true,
  defaultAllowDownload: true,
  commentFilterWords: [],
  notifyLikes: true,
  notifyComments: true,
  notifyFollows: true,
  notifyMessages: true,
  notifyLive: true,
  notifyGifts: true,
  giftSoundEffects: true,
};

const POLICY_DOCS: Record<string, { title: string; body: string }> = {
  help: {
    title: 'Help Centre',
    body: 'Need assistance with your ARATRADERS account, video uploads, live streaming, or creator payouts? Use Report a Problem below or manage your account security anytime from Settings.',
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
    body: 'Your private credentials, phone numbers, email addresses, and active session records are protected by strict access controls and never sold. You can export your data, manage active sessions, or deactivate your account at any time.',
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
  onCurrentUserUpdated,
  onRefreshFeed,
  onNotify,
}: SettingsViewProps) {
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [privateAccount, setPrivateAccount] = useState(Boolean(currentUser?.privateAccount));
  const [allowMessages, setAllowMessages] = useState<'everyone' | 'followers' | 'none'>(
    currentUser?.allowMessages || 'everyone'
  );
  const [policyKey, setPolicyKey] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Interactive sub-sheets
  const [activeSheet, setActiveSheet] = useState<
    'blocked' | 'words' | 'notifications' | 'report' | null
  >(null);
  const [blockedUsers, setBlockedUsers] = useState<PublicUser[]>([]);
  const [mutedUsers, setMutedUsers] = useState<PublicUser[]>([]);
  const [wordsText, setWordsText] = useState('');
  const [reportCategory, setReportCategory] = useState('Video Upload / Playback');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    api
      .getUserSettings()
      .then((res) => {
        setPrefs(res.preferences);
        setPrivateAccount(res.privateAccount);
        setAllowMessages(res.allowMessages);
        setWordsText(res.preferences.commentFilterWords.join(', '));
      })
      .catch(() => {});
  }, [currentUser?.id]);

  const saveSettingPatch = async (
    patch: Partial<UserPreferences> & {
      privateAccount?: boolean;
      allowMessages?: 'everyone' | 'followers' | 'none';
    },
    successMsg?: string
  ) => {
    if (!currentUser) {
      onOpenAccountSecurity();
      return;
    }
    const prevPrefs = prefs;
    setPrefs((p) => ({ ...p, ...patch }));
    if (typeof patch.privateAccount === 'boolean') setPrivateAccount(patch.privateAccount);
    if (patch.allowMessages) setAllowMessages(patch.allowMessages);
    try {
      const res = await api.updateUserSettings(patch);
      setPrefs(res.preferences);
      onCurrentUserUpdated?.(res.user);
      if (successMsg) onNotify(successMsg);
    } catch (err) {
      setPrefs(prevPrefs);
      onNotify(err instanceof Error ? err.message : 'Failed to save setting.');
    }
  };

  const openBlockedManager = async () => {
    if (!currentUser) {
      onOpenAccountSecurity();
      return;
    }
    setActiveSheet('blocked');
    try {
      const res = await api.getBlockedAndMuted();
      setBlockedUsers(res.blocked);
      setMutedUsers(res.muted);
    } catch {
      setBlockedUsers([]);
      setMutedUsers([]);
    }
  };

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

  const handleExportData = async () => {
    if (!currentUser) {
      onOpenAccountSecurity();
      return;
    }
    setExporting(true);
    try {
      const res = await api.exportMyData();
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aratraders-data-${currentUser.username}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('Your ARATRADERS data archive was downloaded.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not export account data.');
    } finally {
      setExporting(false);
    }
  };

  const handleFreeUpSpace = async () => {
    setClearing(true);
    try {
      await api.clearSearchHistory().catch(() => {});
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
      onNotify('Cleared temporary cache and search history.');
    } finally {
      setClearing(false);
    }
  };

  const handleSubmitProblem = async () => {
    if (!currentUser) {
      onOpenAccountSecurity();
      return;
    }
    if (reportDetails.trim().length < 5) {
      onNotify('Describe the problem in at least 5 characters.');
      return;
    }
    setSubmittingReport(true);
    try {
      await api.reportSupportProblem(reportCategory, reportDetails.trim());
      setReportDetails('');
      setActiveSheet(null);
      onNotify('Problem report sent to ARATRADERS support.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const SectionLabel = ({ children }: { children: string }) => (
    <p className="px-4 pt-5 pb-2 text-[11px] font-bold tracking-wider uppercase text-[var(--text-muted)]">
      {children}
    </p>
  );

  const Switch = ({ checked, onToggle }: { checked: boolean; onToggle: () => void }) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors ${
        checked ? 'bg-[#fe2c55]' : 'bg-zinc-300 dark:bg-zinc-700'
      }`}
    >
      <span
        className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );

  const Row = ({
    icon: Icon,
    label,
    sub,
    right,
    onClick,
  }: {
    icon: typeof User;
    label: string;
    sub?: string;
    right?: React.ReactNode;
    onClick?: () => void;
  }) => (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-[var(--surface-1)] text-left transition-colors"
    >
      <span className="flex items-start gap-3.5 min-w-0">
        <Icon className="w-5 h-5 text-[var(--text-muted)] shrink-0 mt-0.5" />
        <span className="min-w-0">
          <span className="block text-[15px] text-[var(--text-primary)] leading-snug">{label}</span>
          {sub && <span className="block text-xs text-[var(--text-muted)] mt-0.5">{sub}</span>}
        </span>
      </span>
      <span className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] shrink-0">
        {right ?? <ChevronRight className="w-4 h-4 opacity-60" />}
      </span>
    </button>
  );

  const ToggleRow = ({
    icon: Icon,
    label,
    sub,
    checked,
    onToggle,
  }: {
    icon: typeof User;
    label: string;
    sub?: string;
    checked: boolean;
    onToggle: () => void;
  }) => (
    <div className="w-full min-h-[54px] px-4 py-2.5 flex items-center justify-between gap-3">
      <div className="flex items-start gap-3.5 min-w-0">
        <Icon className="w-5 h-5 text-[var(--text-muted)] shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-[15px] text-[var(--text-primary)] leading-snug">{label}</p>
          {sub && <p className="text-xs text-[var(--text-muted)] mt-0.5">{sub}</p>}
        </div>
      </div>
      <Switch checked={checked} onToggle={onToggle} />
    </div>
  );

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-[calc(3rem+env(safe-area-inset-bottom,0px))]">
      <div className="max-w-2xl mx-auto">
        {/* Top Bar */}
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

        {/* 1. ACCOUNT & SECURITY */}
        <SectionLabel>Account &amp; Security</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={User}
            label="Manage account"
            sub="Username, email, phone number & account recovery"
            right={
              <>
                <span>{currentUser ? `@${currentUser.username}` : 'Sign in'}</span>
                <ChevronRight className="w-4 h-4 opacity-60" />
              </>
            }
            onClick={onOpenAccountSecurity}
          />
          <Row
            icon={KeyRound}
            label="Security & Two-Factor Authentication (2FA)"
            sub={currentUser?.twoFactorEnabled ? '2FA is enabled' : 'Protect login with verification codes'}
            onClick={onOpenAccountSecurity}
          />
          <Row
            icon={Smartphone}
            label="Active devices & login sessions"
            sub="Review and sign out other devices"
            onClick={onOpenAccountSecurity}
          />
          <Row
            icon={BadgeCheck}
            label="Verification badge"
            sub={currentUser?.verified ? 'Your account is verified' : 'Check creator verification eligibility'}
            onClick={() =>
              onNotify(
                currentUser?.verified
                  ? 'Your ARATRADERS account is verified.'
                  : 'Complete your profile, verify email, and stay active to qualify for verification.'
              )
            }
          />
          <Row
            icon={Download}
            label={exporting ? 'Preparing archive...' : 'Download your data'}
            sub="Export your profile, videos, sessions & wallet history (JSON)"
            onClick={() => void handleExportData()}
          />
        </div>

        {/* 2. PRIVACY & SAFETY */}
        <SectionLabel>Privacy &amp; Safety</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <ToggleRow
            icon={Lock}
            label="Private account"
            sub="Only approved followers can watch your follower-only videos"
            checked={privateAccount}
            onToggle={() =>
              void saveSettingPatch(
                { privateAccount: !privateAccount },
                !privateAccount ? 'Account set to Private.' : 'Account set to Public.'
              )
            }
          />
          <div className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <MessageSquare className="w-5 h-5 text-[var(--text-muted)] mt-0.5 shrink-0" />
              <div>
                <p className="text-[15px]">Direct messages</p>
                <p className="text-xs text-[var(--text-muted)]">Choose who can message you</p>
              </div>
            </div>
            <select
              value={allowMessages}
              onChange={(e) =>
                void saveSettingPatch(
                  { allowMessages: e.target.value as 'everyone' | 'followers' | 'none' },
                  'Direct message privacy updated.'
                )
              }
              className="h-9 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs font-semibold"
            >
              <option value="everyone">Everyone</option>
              <option value="followers">Followers</option>
              <option value="none">No one</option>
            </select>
          </div>
          <ToggleRow
            icon={Activity}
            label="Activity & online status"
            sub="Show when you are active in chats and LIVE"
            checked={prefs.showOnlineStatus}
            onToggle={() =>
              void saveSettingPatch({ showOnlineStatus: !prefs.showOnlineStatus })
            }
          />
          <ToggleRow
            icon={MessageCircle}
            label="Allow comments by default"
            sub="Default comment setting for newly uploaded videos"
            checked={prefs.defaultAllowComments}
            onToggle={() =>
              void saveSettingPatch({ defaultAllowComments: !prefs.defaultAllowComments })
            }
          />
          <ToggleRow
            icon={Scissors}
            label="Allow Duet & Stitch by default"
            sub="Let other creators remix your public videos"
            checked={prefs.defaultAllowDuet && prefs.defaultAllowStitch}
            onToggle={() => {
              const next = !(prefs.defaultAllowDuet && prefs.defaultAllowStitch);
              void saveSettingPatch({ defaultAllowDuet: next, defaultAllowStitch: next });
            }}
          />
          <ToggleRow
            icon={Download}
            label="Allow video downloads by default"
            sub="Allow viewers to save your public videos"
            checked={prefs.defaultAllowDownload}
            onToggle={() =>
              void saveSettingPatch({ defaultAllowDownload: !prefs.defaultAllowDownload })
            }
          />
          <Row
            icon={Ban}
            label="Blocked & muted accounts"
            sub="Manage users you have blocked or muted"
            onClick={() => void openBlockedManager()}
          />
          <Row
            icon={Filter}
            label="Comment keyword filter"
            sub={
              prefs.commentFilterWords.length > 0
                ? `${prefs.commentFilterWords.length} filtered keywords active`
                : 'Hide comments containing specific words'
            }
            onClick={() => setActiveSheet('words')}
          />
        </div>

        {/* 3. CONTENT, PLAYBACK & DISPLAY */}
        <SectionLabel>Content, Playback &amp; Display</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <ToggleRow
            icon={theme === 'dark' ? Moon : Sun}
            label={`Dark mode (${theme === 'dark' ? 'On' : 'Off'})`}
            sub="Switch between crisp Light mode and true Dark mode"
            checked={theme === 'dark'}
            onToggle={onToggleTheme}
          />
          <ToggleRow
            icon={PlayCircle}
            label="Auto-play next video"
            sub="Automatically advance through the For You feed"
            checked={prefs.autoPlayNext}
            onToggle={() => void saveSettingPatch({ autoPlayNext: !prefs.autoPlayNext })}
          />
          <ToggleRow
            icon={Subtitles}
            label="Always show captions"
            sub="Display video subtitles automatically when available"
            checked={prefs.autoCaptions}
            onToggle={() => void saveSettingPatch({ autoCaptions: !prefs.autoCaptions })}
          />
          <div className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <Sliders className="w-5 h-5 text-[var(--text-muted)] mt-0.5 shrink-0" />
              <div>
                <p className="text-[15px]">Video playback quality</p>
                <p className="text-xs text-[var(--text-muted)]">Adapt streaming quality on mobile</p>
              </div>
            </div>
            <select
              value={prefs.defaultQuality}
              onChange={(e) =>
                void saveSettingPatch(
                  { defaultQuality: e.target.value as 'auto' | 'high' | 'saver' },
                  'Playback quality updated.'
                )
              }
              className="h-9 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs font-semibold"
            >
              <option value="auto">Auto (4G/5G)</option>
              <option value="high">High HD</option>
              <option value="saver">Data Saver</option>
            </select>
          </div>
          <ToggleRow
            icon={ShieldAlert}
            label="Restricted mode"
            sub="Limit sensitive or mature content across feeds"
            checked={prefs.restrictedMode}
            onToggle={() =>
              void saveSettingPatch(
                { restrictedMode: !prefs.restrictedMode },
                !prefs.restrictedMode ? 'Restricted mode enabled.' : 'Restricted mode disabled.'
              )
            }
          />
          <div className="px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <Globe className="w-5 h-5 text-[var(--text-muted)] mt-0.5 shrink-0" />
              <div>
                <p className="text-[15px]">App language</p>
                <p className="text-xs text-[var(--text-muted)]">Preferred interface &amp; feed language</p>
              </div>
            </div>
            <select
              value={prefs.language}
              onChange={(e) =>
                void saveSettingPatch(
                  { language: e.target.value as 'en' | 'sw' },
                  e.target.value === 'sw' ? 'Lugha imehifadhiwa: Kiswahili' : 'Language saved: English'
                )
              }
              className="h-9 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs font-semibold"
            >
              <option value="en">English</option>
              <option value="sw">Kiswahili</option>
            </select>
          </div>
          <ToggleRow
            icon={Eye}
            label="Reduce motion (Accessibility)"
            sub="Minimize animated effects and transitions"
            checked={prefs.reducedMotion}
            onToggle={() => void saveSettingPatch({ reducedMotion: !prefs.reducedMotion })}
          />
          <Row
            icon={Sparkles}
            label="Refresh your For You feed"
            sub="Reset recommendation ordering for a fresh start"
            onClick={() => {
              onRefreshFeed?.();
              onNotify('Your For You feed recommendations were refreshed.');
            }}
          />
        </div>

        {/* 4. NOTIFICATIONS & SOUND */}
        <SectionLabel>Notifications &amp; Sound</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={Bell}
            label="Push notifications"
            sub="Allow browser & mobile notifications"
            onClick={() => void handleEnablePush()}
          />
          <Row
            icon={BellRing}
            label="Notification preferences"
            sub="Choose alerts for Likes, Comments, Follows, DMs, LIVE & Gifts"
            onClick={() => setActiveSheet('notifications')}
          />
          <ToggleRow
            icon={prefs.giftSoundEffects ? Volume2 : VolumeX}
            label="LIVE gift sound effects"
            sub="Play sparkle chime when gifts arrive in LIVE"
            checked={prefs.giftSoundEffects}
            onToggle={() =>
              void saveSettingPatch({ giftSoundEffects: !prefs.giftSoundEffects })
            }
          />
        </div>

        {/* 5. CREATOR, WALLET & ADMIN */}
        <SectionLabel>Creator &amp; Economy</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={BarChart3}
            label="Creator Studio & Analytics"
            sub="Views, watch insights, monetization & earnings"
            onClick={onOpenCreatorStudio}
          />
          <Row
            icon={Coins}
            label="Balance, Coins & Withdrawals"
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
            <Row
              icon={Shield}
              label="Admin Control Panel"
              sub="Moderation, users, payouts & audit logs"
              onClick={onOpenAdmin}
            />
          )}
        </div>

        {/* 6. CACHE, MOBILE DATA & APP */}
        <SectionLabel>Cache, Mobile Data &amp; App</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={Trash2}
            label={clearing ? 'Clearing cache...' : 'Free up space'}
            sub="Clear local cache and search history"
            onClick={() => void handleFreeUpSpace()}
          />
          <ToggleRow
            icon={Gauge}
            label="Data Saver"
            sub="Reduces background video preloading on 4G/5G connections"
            checked={dataSaver}
            onToggle={onToggleDataSaver}
          />
          <PWAInstallButton variant="settings" onNotify={onNotify} />
        </div>

        {/* 7. SUPPORT & ABOUT */}
        <SectionLabel>Support &amp; About</SectionLabel>
        <div className="border-b border-[var(--border-subtle)] pb-2">
          <Row
            icon={ShieldAlert}
            label="Report a problem"
            sub="Send bug reports or feedback directly to ARATRADERS support"
            onClick={() => setActiveSheet('report')}
          />
          <Row icon={HelpCircle} label="Help Centre" onClick={() => setPolicyKey('help')} />
          <Row
            icon={FileText}
            label="Community Guidelines"
            onClick={() => setPolicyKey('guidelines')}
          />
          <Row icon={FileText} label="Terms of Service" onClick={() => setPolicyKey('terms')} />
          <Row icon={FileText} label="Privacy Policy" onClick={() => setPolicyKey('privacy')} />
        </div>

        {/* 8. LOGIN */}
        <SectionLabel>Login</SectionLabel>
        <div className="pb-6">
          <Row icon={RefreshCw} label="Switch account" onClick={onSwitchAccount} />
          {currentUser && <Row icon={LogOut} label="Log out" onClick={onLogout} />}
        </div>

        <p className="text-center text-xs text-[var(--text-muted)] pb-6">
          ARATRADERS · aratraders.space
        </p>
      </div>

      {/* ── BLOCKED & MUTED ACCOUNTS MODAL ── */}
      {activeSheet === 'blocked' && (
        <div
          className="fixed inset-0 z-[65] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-4 max-h-[80dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Blocked &amp; Muted Accounts</h3>
              <button type="button" onClick={() => setActiveSheet(null)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase text-[var(--text-muted)]">
                Blocked ({blockedUsers.length})
              </p>
              {blockedUsers.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">You haven&apos;t blocked anyone.</p>
              ) : (
                blockedUsers.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-1)]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar src={u.avatarUrl} name={u.displayName} size="xs" />
                      <span className="text-xs font-semibold truncate">@{u.username}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.toggleBlock(u.id);
                        setBlockedUsers((prev) => prev.filter((x) => x.id !== u.id));
                        onNotify(`Unblocked @${u.username}`);
                      }}
                      className="px-3 py-1 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
                    >
                      Unblock
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
              <p className="text-xs font-bold uppercase text-[var(--text-muted)]">
                Muted ({mutedUsers.length})
              </p>
              {mutedUsers.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">You haven&apos;t muted anyone.</p>
              ) : (
                mutedUsers.map((u) => (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--surface-1)]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar src={u.avatarUrl} name={u.displayName} size="xs" />
                      <span className="text-xs font-semibold truncate">@{u.username}</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.toggleMute(u.id);
                        setMutedUsers((prev) => prev.filter((x) => x.id !== u.id));
                        onNotify(`Unmuted @${u.username}`);
                      }}
                      className="px-3 py-1 rounded-full bg-[var(--surface-2)] text-xs font-semibold"
                    >
                      Unmute
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── COMMENT KEYWORD FILTER MODAL ── */}
      {activeSheet === 'words' && (
        <div
          className="fixed inset-0 z-[65] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Comment Keyword Filter</h3>
              <button type="button" onClick={() => setActiveSheet(null)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Enter comma-separated words to filter from your comments and LIVE chat.
            </p>
            <textarea
              rows={3}
              value={wordsText}
              onChange={(e) => setWordsText(e.target.value)}
              placeholder="spam, scam, abuse..."
              className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3 text-sm"
            />
            <button
              type="button"
              onClick={async () => {
                const words = wordsText
                  .split(',')
                  .map((w) => w.trim().toLowerCase())
                  .filter(Boolean);
                await saveSettingPatch({ commentFilterWords: words }, 'Keyword filter saved.');
                setActiveSheet(null);
              }}
              className="w-full h-11 rounded-full bg-[#fe2c55] text-white text-sm font-bold"
            >
              Save Keywords
            </button>
          </div>
        </div>
      )}

      {/* ── NOTIFICATION PREFERENCES MODAL ── */}
      {activeSheet === 'notifications' && (
        <div
          className="fixed inset-0 z-[65] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Notification Preferences</h3>
              <button type="button" onClick={() => setActiveSheet(null)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            {(
              [
                ['notifyLikes', 'Likes on your videos & stories'],
                ['notifyComments', 'Comments & replies'],
                ['notifyFollows', 'New followers'],
                ['notifyMessages', 'Direct messages'],
                ['notifyLive', 'Followed creators going LIVE'],
                ['notifyGifts', 'Virtual gifts & creator earnings'],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="flex items-center justify-between py-1.5">
                <span className="text-sm">{label}</span>
                <Switch
                  checked={prefs[key]}
                  onToggle={() => void saveSettingPatch({ [key]: !prefs[key] })}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── REPORT A PROBLEM MODAL ── */}
      {activeSheet === 'report' && (
        <div
          className="fixed inset-0 z-[65] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveSheet(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Report a Problem</h3>
              <button type="button" onClick={() => setActiveSheet(null)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            <select
              value={reportCategory}
              onChange={(e) => setReportCategory(e.target.value)}
              className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
            >
              <option>Video Upload / Playback</option>
              <option>LIVE Streaming</option>
              <option>Coins, Gifts &amp; Payouts</option>
              <option>Account &amp; Login</option>
              <option>Safety &amp; Abuse</option>
            </select>
            <textarea
              rows={4}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Explain what happened..."
              className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3 text-sm"
            />
            <button
              type="button"
              disabled={submittingReport}
              onClick={() => void handleSubmitProblem()}
              className="w-full h-11 rounded-full bg-[#fe2c55] disabled:opacity-50 text-white text-sm font-bold"
            >
              {submittingReport ? 'Sending...' : 'Submit Report'}
            </button>
          </div>
        </div>
      )}

      {/* ── POLICY / HELP READER MODAL ── */}
      {policyKey && POLICY_DOCS[policyKey] && (
        <div
          className="fixed inset-0 z-[65] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPolicyKey(null)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-3"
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
