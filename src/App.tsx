import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  Bell,
  Bot,
  CandlestickChart,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Crown,
  Dices,
  Flame,
  Globe,
  Info,
  Lock,
  Moon,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { WalletProvider, useWallet } from './context/WalletContext';
import {
  auth,
  DEFAULT_LIVE_SYSTEM_UI_CONFIG,
  normalizeLiveSystemUiConfig,
  sanitizeLiveCssOverrides,
  saveLiveSystemUiConfig,
  subscribeLiveSystemUiConfig,
  type LiveSystemUiConfig,
} from './lib/firebase';
import { shortenAddress } from './utils/cryptoEngine';
import { useTranslations } from './utils/i18n';
import { BuySellModal, ReceiveModal, SendModal, TxReceiptModal } from './components/ActionModals';
import { HomeView } from './components/HomeView';
import { LockScreen } from './components/LockScreen';
import { SettingsView } from './components/SettingsView';
import { TradeView } from './components/TradeView';
import { TokenDetailModal } from './components/TokenDetailModal';
import { TrustShieldLogo } from './components/TokenLogo';
import { TrendingView } from './components/TrendingView';
import { VirtualCardsView } from './components/VirtualCardsView';
import { Web3HubView } from './components/Web3HubView';
import { CasinoHubView } from './components/CasinoHubView';
import { AhraxhyQuantBotsPage } from './components/AhraxhyQuantBotsPage';
import { WalletConnectModal } from './components/WalletConnectModal';
import { WalletManagerModal } from './components/WalletManagerModal';
import { LiveVisualEffectsLayer } from './components/LiveVisualEffectsLayer';
import {
  DynamicCustomPageView,
  LiveCustomButtonBar,
  resolveLiveUiIcon,
  type LiveUiActionHandlers,
} from './components/DynamicCustomPageView';
import { UptimeAutoRecoveryMonitor } from './components/SystemAutoRecoveryGuardian';
import type { MainTab } from './types/wallet';

function VaultTerminalShell() {
  const {
    activeTab,
    setActiveTab,
    activeWallet,
    theme,
    toggleTheme,
    language,
    notifications,
    pinCode,
    lockNow,
    toasts,
    pushToast,
    dismissToast,
    soundEnabled,
    toggleSound,
    isSyncing,
    refreshLive,
    gasPricesGwei,
    openReceiveModal,
  } = useWallet();

  const t = useTranslations(language);
  const [walletManagerOpen, setWalletManagerOpen] = useState(false);
  const [liveUi, setLiveUi] = useState<LiveSystemUiConfig>(DEFAULT_LIVE_SYSTEM_UI_CONFIG);
  const [dismissedAnnouncement, setDismissedAnnouncement] = useState<string>('');
  const [activeCustomPageId, setActiveCustomPageId] = useState<string | null>(null);

  // Real-time 7-AI Executive Council Live UI, Branding, Feature Flags & SEO Sync (Firestore + Server)
  useEffect(() => {
    let active = true;
    void fetch('/api/system/live-ui-config', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.ok && json.config) {
          setLiveUi((prev) => {
            const incoming = normalizeLiveSystemUiConfig(json.config);
            return incoming.version >= prev.version ? incoming : prev;
          });
        }
      })
      .catch(() => {
        // non-fatal offline fallback
      });

    let lastAppliedUiVersion = 1;
    let pushedServerVersionToCloud = 0;
    const unsub = subscribeLiveSystemUiConfig((cloudCfg) => {
      if (active) {
        setLiveUi((prev) => {
          if (cloudCfg.version > Math.max(prev.version, lastAppliedUiVersion)) {
            lastAppliedUiVersion = cloudCfg.version;
            if (prev.version >= 1 && cloudCfg.changeSummary) {
              pushToast(
                `Live Update v${cloudCfg.version}: ${cloudCfg.changeSummary}`,
                'info'
              );
            }
            return cloudCfg;
          }
          if (
            prev.version > cloudCfg.version &&
            pushedServerVersionToCloud < prev.version &&
            auth.currentUser?.emailVerified &&
            auth.currentUser.email?.toLowerCase() === 'dranchief@gmail.com'
          ) {
            pushedServerVersionToCloud = prev.version;
            void saveLiveSystemUiConfig(auth.currentUser, prev).catch(() => {
              // non-fatal cloud sync
            });
          }
          return cloudCfg.version >= prev.version ? cloudCfg : prev;
        });
      }
    });

    const onLocalPush = (ev: Event) => {
      const detail = (ev as CustomEvent<LiveSystemUiConfig>).detail;
      if (active && detail) {
        const normalized = normalizeLiveSystemUiConfig(detail);
        lastAppliedUiVersion = Math.max(lastAppliedUiVersion, normalized.version);
        setLiveUi(normalized);
      }
    };
    window.addEventListener('safewallet:live-ui-updated', onLocalPush);
    return () => {
      active = false;
      unsub();
      window.removeEventListener('safewallet:live-ui-updated', onLocalPush);
    };
  }, [pushToast]);

  // Apply Live SEO metadata, canonical URL, and sanitized CSS overrides cleanly
  useEffect(() => {
    if (liveUi.seoTitle) {
      document.title = liveUi.seoTitle;
    }
    const upsertMeta = (attr: 'name' | 'property', key: string, value: string) => {
      if (!value) return;
      let el = document.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', value);
    };
    upsertMeta('name', 'description', liveUi.seoDescription);
    upsertMeta('name', 'keywords', liveUi.seoKeywords);
    upsertMeta('property', 'og:title', liveUi.seoTitle);
    upsertMeta('property', 'og:description', liveUi.seoDescription);
    upsertMeta('property', 'og:site_name', liveUi.brandName);
    upsertMeta('name', 'twitter:title', liveUi.seoTitle);
    upsertMeta('name', 'twitter:description', liveUi.seoDescription);

    // Sync canonical URL for public custom domains
    if (window.location.hostname && !window.location.hostname.includes('localhost')) {
      const canonicalHref =
        window.location.hostname === 'aratraders.space' ||
        window.location.hostname === 'www.aratraders.space'
          ? 'https://aratraders.space/'
          : `${window.location.origin}${window.location.pathname}`;
      let link = document.querySelector('link[rel="canonical"]');
      if (!link) {
        link = document.createElement('link');
        link.setAttribute('rel', 'canonical');
        document.head.appendChild(link);
      }
      link.setAttribute('href', canonicalHref);
      upsertMeta('property', 'og:url', canonicalHref);
    }

    // Apply CSS variables & sanitized live overrides safely via textContent (never innerHTML)
    const styleId = 'safewallet-ai-live-ui-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    const safeCustomCss = sanitizeLiveCssOverrides(liveUi.customCssOverrides);
    styleEl.textContent = `:root { --sw-accent: ${liveUi.accentColorHex}; --sw-secondary: ${liveUi.secondaryColorHex}; --sw-bg: ${liveUi.backgroundHex}; }\n${safeCustomCss}`;
  }, [liveUi]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const navItems = useMemo(() => {
    const hidden = new Set(liveUi.hiddenTabs || []);
    const base = [
      { id: 'home', label: language === 'sw' ? 'Hazina' : 'Treasury', icon: Crown, enabled: true },
      { id: 'trending', label: language === 'sw' ? 'Masoko' : 'Markets', icon: Flame, enabled: !hidden.has('trending') },
      { id: 'swap', label: language === 'sw' ? 'Biashara' : 'Trade', icon: CandlestickChart, enabled: liveUi.swapEnabled && !hidden.has('swap') },
      { id: 'bots', label: language === 'sw' ? 'Bots AI' : 'Quant Bots', icon: Bot, enabled: !hidden.has('bots') },
      { id: 'cards', label: language === 'sw' ? 'Kadi' : 'Cards', icon: CreditCard, enabled: liveUi.cardsEnabled && !hidden.has('cards') },
      { id: 'web3', label: 'Web3', icon: Globe, enabled: !hidden.has('web3') },
      { id: 'casino', label: 'CASINO', icon: Dices, enabled: !hidden.has('casino') },
    ] as const;
    return base.filter((item) => item.enabled);
  }, [language, liveUi]);

  const customNavPages = useMemo(
    () =>
      (liveUi.customPages || []).filter(
        (p) => p.showInNav && p.id !== 'vip_signals' && !/vip\s*signals/i.test(`${p.title} ${p.navLabel}`)
      ),
    [liveUi.customPages]
  );

  const activeCustomPage = useMemo(
    () =>
      activeCustomPageId
        ? (liveUi.customPages || []).find(
            (p) => p.id === activeCustomPageId && p.id !== 'vip_signals'
          ) || null
        : null,
    [activeCustomPageId, liveUi.customPages]
  );

  useEffect(() => {
    if (activeCustomPageId && !activeCustomPage) {
      setActiveCustomPageId(null);
    }
  }, [activeCustomPageId, activeCustomPage]);

  const selectBuiltInTab = (tab: MainTab) => {
    setActiveCustomPageId(null);
    setActiveTab(tab);
  };

  const liveUiActionHandlers: LiveUiActionHandlers = useMemo(
    () => ({
      onNavigateTab: (tab) => {
        setActiveCustomPageId(null);
        setActiveTab(tab);
      },
      onOpenCustomPage: (pageId) => {
        const target = (liveUi.customPages || []).find((p) => p.id === pageId);
        if (target) {
          setActiveCustomPageId(target.id);
        }
      },
      onOpenReceive: () => openReceiveModal(),
      onOpenSettings: () => {
        setActiveCustomPageId(null);
        setActiveTab('settings');
      },
      onToast: (message, tone) => pushToast(message, tone || 'info'),
    }),
    [liveUi.customPages, openReceiveModal, pushToast, setActiveTab]
  );

  const sectionTitle = activeCustomPage
    ? activeCustomPage.title
    : activeTab === 'home'
    ? liveUi.heroTitle || (language === 'sw' ? 'Hazina ya Mali' : 'Sovereign Treasury')
    : activeTab === 'trending'
    ? language === 'sw'
      ? 'Masoko ya Dunia'
      : 'Imperial Market Gallery'
    : activeTab === 'swap'
    ? language === 'sw'
      ? 'Ukurasa wa Trading Live'
      : 'Live Trading Terminal'
    : activeTab === 'bots'
    ? 'AHRAXHY QUANT AI · Trading Bots'
    : activeTab === 'cards'
    ? language === 'sw'
      ? `Kadi za ${liveUi.brandName}`
      : `${liveUi.brandName} Virtual Cards`
    : activeTab === 'web3'
    ? 'Web3 & WalletConnect'
    : activeTab === 'casino'
    ? 'CASINO'
    : t.settings;

  const primaryAddr =
    activeWallet.addresses.ethereum ||
    activeWallet.addresses.bitcoin ||
    activeWallet.addresses.solana ||
    activeWallet.addresses.tron ||
    '';

  const showAnnouncement =
    liveUi.announcementEnabled &&
    Boolean(liveUi.announcementText) &&
    dismissedAnnouncement !== `${liveUi.version}:${liveUi.announcementText}`;

  const accentRgb = liveUi.accentColorHex || '#D4AF37';
  const secondaryRgb = liveUi.secondaryColorHex || '#7C3AED';

  return (
    <div
      className="relative min-h-dvh bg-[#FAF8F4] dark:bg-[#06050B] text-[#18122B] dark:text-[#F8F5EE] lg:flex overflow-x-clip"
      style={theme === 'dark' && liveUi.backgroundHex !== '#06050B' ? { backgroundColor: liveUi.backgroundHex } : undefined}
    >
      {/* Subtle Ambient Royal Aura Backdrop (Dark Mode) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 hidden dark:block"
        style={{
          background: `radial-gradient(620px circle at 84% 8%, ${accentRgb}1C, transparent 65%), radial-gradient(560px circle at 24% 12%, ${secondaryRgb}1C, transparent 65%)`,
        }}
      />

      {/* AI-Controlled Live Visual Effects & Animations Engine */}
      <LiveVisualEffectsLayer
        effects={liveUi.visualEffects}
        accentHex={accentRgb}
        secondaryHex={secondaryRgb}
        onCelebrationBurst={() =>
          pushToast(
            liveUi.visualEffects.celebrationMessage ||
              (language === 'sw'
                ? 'Athari za sherehe za AI zimewaka live!'
                : 'Live celebration effects triggered!'),
            'success'
          )
        }
      />

      {/* MOBILE TOP BAR (< lg) */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-4 bg-[#FAF8F4]/92 dark:bg-[#0A0812]/92 backdrop-blur-xl border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between gap-2">
        <button
          onClick={() => setWalletManagerOpen(true)}
          className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#13101F] border border-amber-900/15 dark:border-amber-400/20 inline-flex items-center gap-2 max-w-[200px]"
        >
          <TrustShieldLogo className="w-5 h-5 shrink-0" />
          <span className="text-xs font-semibold truncate">{activeWallet.name}</span>
          <ChevronDown className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 shrink-0" />
        </button>

        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              toggleSound();
              pushToast(
                !soundEnabled
                  ? language === 'sw'
                    ? 'Sauti za arifa zimewashwa'
                    : 'Notification sounds enabled'
                  : language === 'sw'
                  ? 'Sauti za arifa zimezimwa'
                  : 'Notification sounds muted',
                'info'
              );
            }}
            aria-label={soundEnabled ? 'Mute notification sounds' : 'Enable notification sounds'}
            title={soundEnabled ? 'Sound Alerts ON' : 'Sound Alerts OFF'}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-amber-200/80 hover:bg-amber-500/10"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-amber-500" /> : <VolumeX className="w-4 h-4 opacity-60" />}
          </button>
          <button
            onClick={() => refreshLive()}
            disabled={isSyncing}
            aria-label="Sync"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-amber-200/80 hover:bg-amber-500/10"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-amber-200/80 hover:bg-amber-500/10"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            onClick={() => selectBuiltInTab('settings')}
            aria-label="Settings"
            className="relative w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-amber-200/80 hover:bg-amber-500/10"
          >
            <Settings className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-amber-400" />
            )}
          </button>
        </div>
      </header>

      {/* DESKTOP ROYAL SIDEBAR RAIL (258px) */}
      <aside className="hidden lg:flex relative z-20 flex-col justify-between w-[258px] shrink-0 sticky top-0 h-screen bg-white/95 dark:bg-[#0A0812]/95 backdrop-blur-xl border-r border-amber-900/10 dark:border-amber-400/14 px-4 py-6">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2">
            <TrustShieldLogo className="w-8 h-8 shrink-0 drop-shadow-[0_0_12px_rgba(212,175,55,0.45)]" />
            <span className="font-display text-2xl font-bold tracking-tight royal-text-gold whitespace-nowrap">
              {liveUi.brandName}
            </span>
          </div>

          <button
            onClick={() => setWalletManagerOpen(true)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#F5F1E8] dark:bg-[#13101F] border border-amber-900/15 dark:border-amber-400/20 hover:border-amber-400/50 flex items-center justify-between gap-2 text-left transition-all dark:hover:shadow-[0_0_24px_-8px_rgba(212,175,55,0.4)]"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#18122B] dark:text-[#FAF5E8] truncate">
                {activeWallet.name}
              </div>
              <div className="text-[11px] font-mono text-amber-800/75 dark:text-amber-200/65 truncate mt-0.5">
                {shortenAddress(primaryAddr, 6, 4)}
              </div>
            </div>
            <ChevronDown className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" />
          </button>

          <nav className="space-y-1.5 overflow-y-auto max-h-[calc(100vh-270px)] pr-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = !activeCustomPage && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => selectBuiltInTab(item.id)}
                  className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-[#18122B] text-amber-200 dark:bg-gradient-to-r dark:from-amber-400/18 dark:via-violet-500/12 dark:to-transparent dark:text-amber-200 border border-amber-500/30 dark:shadow-[0_0_24px_-6px_rgba(212,175,55,0.42)]'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-amber-500/8 dark:hover:bg-white/[0.04] hover:text-[#18122B] dark:hover:text-amber-100 border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-amber-300' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}

            {customNavPages.map((page) => {
              const Icon = resolveLiveUiIcon(page.icon);
              const active = activeCustomPage?.id === page.id;
              return (
                <button
                  key={`custom-nav-${page.id}`}
                  onClick={() => setActiveCustomPageId(page.id)}
                  className={`w-full px-3.5 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-all whitespace-nowrap ${
                    active
                      ? 'bg-[#18122B] text-amber-200 dark:bg-gradient-to-r dark:from-amber-400/18 dark:via-violet-500/12 dark:to-transparent dark:text-amber-200 border border-amber-500/30 dark:shadow-[0_0_24px_-6px_rgba(212,175,55,0.42)]'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-amber-500/8 dark:hover:bg-white/[0.04] hover:text-[#18122B] dark:hover:text-amber-100 border border-transparent'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-amber-300' : 'text-amber-600/80 dark:text-amber-300/75'
                    }`}
                  />
                  <span className="truncate">{page.navLabel || page.title}</span>
                </button>
              );
            })}

            <button
              onClick={() => selectBuiltInTab('settings')}
              className={`w-full px-3.5 py-2.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-all whitespace-nowrap ${
                !activeCustomPage && activeTab === 'settings'
                  ? 'bg-[#18122B] text-amber-200 dark:bg-gradient-to-r dark:from-amber-400/18 dark:via-violet-500/12 dark:to-transparent dark:text-amber-200 border border-amber-500/30 dark:shadow-[0_0_24px_-6px_rgba(212,175,55,0.42)]'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-amber-500/8 dark:hover:bg-white/[0.04] hover:text-[#18122B] dark:hover:text-amber-100 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-3">
                <Settings
                  className={`w-4 h-4 shrink-0 ${
                    !activeCustomPage && activeTab === 'settings'
                      ? 'text-amber-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                />
                <span>{t.settings}</span>
              </span>
              {unreadCount > 0 && (
                <span className="text-[11px] font-mono text-amber-600 dark:text-amber-300">
                  {unreadCount}
                </span>
              )}
            </button>
          </nav>
        </div>

        <div className="space-y-1.5 pt-4 border-t border-amber-900/10 dark:border-amber-400/12">
          <button
            onClick={toggleTheme}
            className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-amber-100/75 hover:bg-amber-500/10 flex items-center justify-between transition-colors"
          >
            <span>{theme === 'dark' ? 'Obsidian Royal' : 'Ivory Palace'}</span>
            {theme === 'dark' ? (
              <Moon className="w-4 h-4 text-amber-300" />
            ) : (
              <Sun className="w-4 h-4 text-amber-700" />
            )}
          </button>
          {pinCode && (
            <button
              onClick={lockNow}
              className="w-full px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-amber-100/75 hover:bg-amber-500/10 flex items-center justify-between transition-colors"
            >
              <span>{t.lockWallet}</span>
              <Lock className="w-4 h-4 text-amber-600 dark:text-amber-300" />
            </button>
          )}
        </div>
      </aside>

      {/* MAIN WORKSPACE COLUMN */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* DESKTOP TOP WORKSPACE HEADER (3-Zone Contract) */}
        <header className="hidden lg:flex h-16 px-8 border-b border-amber-900/10 dark:border-amber-400/14 bg-white/80 dark:bg-[#0A0812]/80 backdrop-blur-xl sticky top-0 z-20 items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-xs font-medium text-amber-800/70 dark:text-amber-200/60 whitespace-nowrap">
              {liveUi.brandName}
            </span>
            <span className="text-amber-900/25 dark:text-amber-300/25">/</span>
            <h2 className="font-display text-xl font-bold tracking-tight text-[#18122B] dark:text-[#FAF5E8] truncate">
              {sectionTitle}
            </h2>
          </div>

          <div className="hidden xl:flex items-center gap-4 text-xs text-slate-500 dark:text-amber-100/60 tabular-nums whitespace-nowrap">
            {gasPricesGwei.ethereum !== undefined && (
              <span>ETH {gasPricesGwei.ethereum} Gwei</span>
            )}
            {gasPricesGwei.bitcoin !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span>BTC {gasPricesGwei.bitcoin} sat/vB</span>
              </>
            )}
            {gasPricesGwei.bsc !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span>BSC {gasPricesGwei.bsc} Gwei</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => {
                toggleSound();
                pushToast(
                  !soundEnabled
                    ? language === 'sw'
                      ? 'Sauti za arifa zimewashwa'
                      : 'Notification sounds enabled'
                    : language === 'sw'
                    ? 'Sauti za arifa zimezimwa'
                    : 'Notification sounds muted',
                  'info'
                );
              }}
              title={soundEnabled ? 'Sound Alerts ON' : 'Sound Alerts OFF'}
              className="h-9 px-3 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-100 hover:bg-amber-500/10 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-amber-500" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{soundEnabled ? (language === 'sw' ? 'Sauti ON' : 'Sound ON') : (language === 'sw' ? 'Sauti OFF' : 'Muted')}</span>
            </button>
            <button
              onClick={() => refreshLive()}
              disabled={isSyncing}
              className="h-9 px-3.5 rounded-xl border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-100 hover:bg-amber-500/10 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? 'Syncing' : 'Sync RPC'}</span>
            </button>
            {liveUi.depositsEnabled && (
              <button
                onClick={() => openReceiveModal()}
                className="h-9 px-4 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>Deposit</span>
              </button>
            )}
          </div>
        </header>

        {/* AI-MANAGED GLOBAL LIVE ANNOUNCEMENT BANNER (Persisted in Firestore) */}
        {showAnnouncement && (
          <div
            className={`px-4 sm:px-6 lg:px-8 py-2.5 border-b text-xs font-semibold flex items-center justify-between gap-3 ${
              liveUi.announcementTone === 'warning'
                ? 'bg-rose-500/12 border-rose-500/25 text-rose-800 dark:text-rose-200'
                : liveUi.announcementTone === 'emerald'
                ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
                : liveUi.announcementTone === 'info'
                ? 'bg-sky-500/12 border-sky-500/25 text-sky-800 dark:text-sky-200'
                : 'bg-amber-500/12 border-amber-500/25 text-amber-900 dark:text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{liveUi.announcementText}</span>
            </div>
            <button
              onClick={() => setDismissedAnnouncement(`${liveUi.version}:${liveUi.announcementText}`)}
              aria-label="Dismiss announcement"
              className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* AI-MANAGED MAINTENANCE NOTICE BANNER */}
        {liveUi.maintenanceMode && (
          <div className="px-4 sm:px-6 lg:px-8 py-2.5 bg-amber-500/15 border-b border-amber-500/30 text-amber-900 dark:text-amber-100 text-xs font-semibold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-500" />
            <span>{liveUi.maintenanceMessage}</span>
          </div>
        )}

        {/* 24/7 SILENT UPTIME & AUTO-RECOVERY GUARDIAN */}
        <UptimeAutoRecoveryMonitor
          language={language}
          onRecovered={(summary) => pushToast(summary, 'success')}
        />

        {/* AI-AUTHORED LIVE INTERACTIVE BUTTONS BAR */}
        <LiveCustomButtonBar
          buttons={liveUi.customButtons}
          placements={
            !activeCustomPage && activeTab === 'cards'
              ? ['banner_bar', 'header', 'cards']
              : !activeCustomPage && activeTab === 'home'
              ? ['banner_bar', 'header', 'home']
              : ['banner_bar', 'header']
          }
          handlers={liveUiActionHandlers}
        />

        {/* ACTIVE VIEWPORT */}
        <main
          className={`flex-1 w-full mx-auto py-5 sm:py-7 pb-40 sm:pb-32 lg:pb-16 scroll-pb-32 ${
            activeTab === 'bots'
              ? 'max-w-[1520px] px-3 sm:px-5 lg:px-7'
              : 'max-w-[1340px] px-4 sm:px-6 lg:px-8'
          }`}
        >
          {activeCustomPage ? (
            <DynamicCustomPageView
              page={activeCustomPage}
              brandName={liveUi.brandName}
              handlers={liveUiActionHandlers}
            />
          ) : (
            <>
              {activeTab === 'home' && <HomeView onOpenWalletManager={() => setWalletManagerOpen(true)} />}
              {activeTab === 'trending' && <TrendingView />}
              {activeTab === 'swap' && <TradeView />}
              {activeTab === 'bots' && <AhraxhyQuantBotsPage />}
              {activeTab === 'cards' && <VirtualCardsView />}
              {activeTab === 'web3' && <Web3HubView />}
              {activeTab === 'casino' && <CasinoHubView />}
              {activeTab === 'settings' && (
                <SettingsView onOpenWalletManager={() => setWalletManagerOpen(true)} />
              )}
            </>
          )}
        </main>
      </div>

      {/* MOBILE BOTTOM TAB BAR (< lg) */}
      <nav
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#FAF8F4]/95 dark:bg-[#0A0812]/95 backdrop-blur-xl border-t border-amber-900/10 dark:border-amber-400/18 px-1 ${
          navItems.length + customNavPages.length > 6
            ? 'flex items-center overflow-x-auto gap-1'
            : 'grid items-center'
        }`}
        style={
          navItems.length + customNavPages.length <= 6
            ? {
                gridTemplateColumns: `repeat(${Math.max(
                  1,
                  navItems.length + customNavPages.length
                )}, minmax(0, 1fr))`,
              }
            : undefined
        }
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = !activeCustomPage && activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => selectBuiltInTab(item.id)}
              className={`min-h-[44px] ${
                navItems.length + customNavPages.length > 6 ? 'min-w-[64px] px-2 shrink-0' : ''
              } flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'drop-shadow-[0_0_8px_rgba(212,175,55,0.6)]' : ''}`} />
              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
        {customNavPages.map((page) => {
          const Icon = resolveLiveUiIcon(page.icon);
          const active = activeCustomPage?.id === page.id;
          return (
            <button
              key={`mobile-custom-${page.id}`}
              onClick={() => setActiveCustomPageId(page.id)}
              className={`min-h-[44px] ${
                navItems.length + customNavPages.length > 6 ? 'min-w-[68px] px-2 shrink-0' : ''
              } flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? 'text-amber-700 dark:text-amber-300'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'drop-shadow-[0_0_8px_rgba(212,175,55,0.6)]' : ''}`} />
              <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap truncate max-w-[66px]">
                {page.navLabel || page.title}
              </span>
            </button>
          );
        })}
      </nav>

      {/* MODALS & OVERLAYS */}
      <TokenDetailModal />
      <SendModal />
      <ReceiveModal />
      <BuySellModal />
      <TxReceiptModal />
      <WalletManagerModal open={walletManagerOpen} onClose={() => setWalletManagerOpen(false)} />
      <WalletConnectModal />
      <LockScreen />

      {/* INTERACTIVE POP-UP NOTIFICATIONS WITH SOUND */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed top-16 lg:top-20 right-3 sm:right-5 left-3 sm:left-auto z-[110] flex flex-col gap-2.5 sm:max-w-sm w-auto sm:w-full pointer-events-none"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role="status"
              className={`pointer-events-auto px-3.5 py-3 rounded-2xl text-xs font-semibold shadow-2xl border backdrop-blur-xl flex items-start gap-2.5 transition-all ${
                toast.tone === 'error'
                  ? 'bg-rose-950/95 text-rose-50 border-rose-500/50 shadow-[0_12px_32px_-8px_rgba(244,63,94,0.45)]'
                  : toast.tone === 'info'
                  ? 'bg-[#13101F]/95 text-sky-50 border-sky-400/40 shadow-[0_12px_32px_-8px_rgba(56,189,248,0.3)]'
                  : 'bg-[#120F1D]/95 text-amber-100 border-amber-400/50 shadow-[0_12px_34px_-8px_rgba(212,175,55,0.48)]'
              }`}
            >
              <div
                className={`mt-0.5 w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                  toast.tone === 'error'
                    ? 'bg-rose-500/20 text-rose-300'
                    : toast.tone === 'info'
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'bg-amber-400/20 text-amber-300'
                }`}
              >
                {toast.tone === 'error' ? (
                  <AlertTriangle className="w-3.5 h-3.5" />
                ) : toast.tone === 'info' ? (
                  <Info className="w-3.5 h-3.5" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider opacity-75 mb-0.5">
                  <Bell className="w-2.5 h-2.5" />
                  <span>
                    {toast.tone === 'error'
                      ? language === 'sw'
                        ? 'Tahadhari'
                        : 'Alert'
                      : toast.tone === 'info'
                      ? language === 'sw'
                        ? 'Taarifa'
                        : 'Update'
                      : language === 'sw'
                      ? 'Imekamilika'
                      : 'Confirmed'}
                  </span>
                </div>
                <p className="leading-snug break-words">{toast.text}</p>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 rounded-lg hover:bg-white/10 opacity-70 hover:opacity-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <WalletProvider>
      <VaultTerminalShell />
    </WalletProvider>
  );
}
