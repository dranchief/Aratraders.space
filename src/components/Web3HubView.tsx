import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Unplug,
  Wallet,
  Wifi,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import { copyTextSafe, shortenAddress } from '../utils/cryptoEngine';
import {
  buildWcRequestPreview,
  CAIP2_TO_CHAIN,
  EXTRA_CAIP2_LABELS,
  isCompleteWcUri,
  normalizeWcUri,
  SUPPORTED_WC_CHAINS,
} from '../utils/walletConnectService';

interface CuratedWeb3App {
  id: string;
  name: string;
  category: 'DEX' | 'DeFi' | 'Perps' | 'Bridge' | 'NFT' | 'Markets';
  url: string;
  chainLabel: string;
  description: string;
}

const CURATED_WEB3_DAPPS: CuratedWeb3App[] = [
  {
    id: 'pancakeswap',
    name: 'PancakeSwap',
    category: 'DEX',
    url: 'https://pancakeswap.finance/swap',
    chainLabel: 'BNB Chain · Arbitrum · Base',
    description: 'Swap BEP-20 and multi-chain tokens directly with WalletConnect v2.',
  },
  {
    id: 'uniswap',
    name: 'Uniswap',
    category: 'DEX',
    url: 'https://app.uniswap.org',
    chainLabel: 'Ethereum · Arbitrum · Polygon · Base',
    description: 'Deepest automated liquidity protocol for ERC-20 spot trading.',
  },
  {
    id: 'aave',
    name: 'Aave V3',
    category: 'DeFi',
    url: 'https://app.aave.com',
    chainLabel: 'Ethereum · Arbitrum · Polygon · Optimism',
    description: 'Supply collateral and borrow stablecoins on non-custodial money markets.',
  },
  {
    id: 'gmx',
    name: 'GMX Perps',
    category: 'Perps',
    url: 'https://app.gmx.io',
    chainLabel: 'Arbitrum One · Avalanche',
    description: 'Decentralized spot and perpetual exchange with on-chain liquidity.',
  },
  {
    id: 'oneinch',
    name: '1inch Aggregator',
    category: 'DEX',
    url: 'https://app.1inch.io',
    chainLabel: 'Ethereum · BSC · Arbitrum · Polygon',
    description: 'Multi-DEX smart order router for minimal slippage execution.',
  },
  {
    id: 'arb-bridge',
    name: 'Arbitrum Bridge',
    category: 'Bridge',
    url: 'https://bridge.arbitrum.io',
    chainLabel: 'Ethereum <-> Arbitrum One',
    description: 'Canonical Layer-2 token bridge for ETH, USDC, and Arbitrum assets.',
  },
  {
    id: 'opensea',
    name: 'OpenSea',
    category: 'NFT',
    url: 'https://opensea.io',
    chainLabel: 'Ethereum · Polygon · Arbitrum · Base',
    description: 'Explore, collect, and sign NFT marketplace orders via WalletConnect.',
  },
  {
    id: 'polymarket',
    name: 'Polymarket',
    category: 'Markets',
    url: 'https://polymarket.com',
    chainLabel: 'Polygon PoS',
    description: 'On-chain prediction markets settled in USDC on Polygon.',
  },
];

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const Web3HubView: React.FC = () => {
  const {
    activeWallet,
    language,
    wcSessions,
    wcConfigured,
    wcReady,
    wcRelayConnected,
    wcInitError,
    pairWalletConnectUri,
    reconnectWcRelay,
    disconnectWalletConnect,
    disconnectAllWalletConnect,
    pendingWcProposal,
    pendingWcAuth,
    pendingWcRequest,
    approvePendingWcProposal,
    rejectPendingWcProposal,
    approvePendingWcAuth,
    rejectPendingWcAuth,
    approvePendingWcRequest,
    rejectPendingWcRequest,
    pushToast,
  } = useWallet();

  const [uriInput, setUriInput] = useState('');
  const [pairing, setPairing] = useState(false);
  const [pairFeedback, setPairFeedback] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | CuratedWeb3App['category']>('ALL');

  const evmAddress = activeWallet.addresses.ethereum || activeWallet.addresses.bsc || '';
  const isWatchOnly = activeWallet.type === 'watchOnly';

  const reqPreview = useMemo(
    () => (pendingWcRequest ? buildWcRequestPreview(pendingWcRequest) : null),
    [pendingWcRequest]
  );

  const filteredDapps = useMemo(
    () =>
      categoryFilter === 'ALL'
        ? CURATED_WEB3_DAPPS
        : CURATED_WEB3_DAPPS.filter((d) => d.category === categoryFilter),
    [categoryFilter]
  );

  const supportedChainList = useMemo(
    () =>
      SUPPORTED_WC_CHAINS.map((caip2) => {
        const internal = CAIP2_TO_CHAIN[caip2];
        if (internal) {
          return {
            caip2,
            name: NETWORKS[internal].name,
            symbol: NETWORKS[internal].nativeSymbol,
          };
        }
        const extra = EXTRA_CAIP2_LABELS[caip2];
        return {
          caip2,
          name: extra?.name || caip2,
          symbol: extra?.nativeSymbol || 'ETH',
        };
      }),
    []
  );

  useEffect(() => {
    if (pendingWcProposal) {
      setPairFeedback({
        tone: 'success',
        text: `Incoming connection request from ${pendingWcProposal.params.proposer.metadata.name || 'DApp'} — review and approve below.`,
      });
    } else if (pendingWcAuth) {
      setPairFeedback({
        tone: 'success',
        text: `Incoming One-Click Auth request from ${pendingWcAuth.params.requester.metadata.name || 'DApp'} — review and approve below.`,
      });
    }
  }, [pendingWcProposal, pendingWcAuth]);

  const handlePairUri = async (rawValue?: string) => {
    const targetRaw = (rawValue ?? uriInput).trim();
    if (!targetRaw || pairing) return;

    const clean = normalizeWcUri(targetRaw);
    if (!clean.startsWith('wc:')) {
      const msg =
        language === 'sw'
          ? 'Bandika link sahihi ya WalletConnect v2 inayoanza na wc:'
          : 'Paste a valid WalletConnect v2 code starting with wc:';
      setPairFeedback({ tone: 'error', text: msg });
      pushToast(msg, 'error');
      return;
    }

    if (!wcConfigured) {
      const msg =
        language === 'sw'
          ? 'WALLETCONNECT_PROJECT_ID haijawekwa kwenye server secrets.'
          : 'WALLETCONNECT_PROJECT_ID is not configured on the server.';
      setPairFeedback({ tone: 'error', text: msg });
      pushToast(msg, 'error');
      return;
    }

    setPairing(true);
    setPairFeedback({
      tone: 'info',
      text:
        language === 'sw'
          ? 'Inaunganisha na DApp kupitia WalletConnect v2 relay...'
          : 'Pairing with DApp over WalletConnect v2 relay...',
    });

    try {
      const res = await pairWalletConnectUri(clean);
      if (res.ok) {
        setUriInput('');
        setPairFeedback({
          tone: 'success',
          text:
            language === 'sw'
              ? 'Muunganiko umetumwa! Kubali ombi la DApp hapa chini (weka dirisha la QR la DApp wazi).'
              : 'Pairing sent! Approve the DApp prompt below (keep the DApp QR window open until connected).',
        });
      } else {
        setPairFeedback({
          tone: 'error',
          text: res.error || 'Unable to pair WalletConnect URI.',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'WalletConnect pairing failed';
      setPairFeedback({ tone: 'error', text: msg });
    } finally {
      setPairing(false);
    }
  };

  const handlePasteClipboard = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        pushToast(
          language === 'sw'
            ? 'Gusa ndani ya kisanduku na u-paste code yako ya wc: moja kwa moja'
            : 'Tap inside the input box and paste your wc: code directly',
          'info'
        );
        return;
      }
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        pushToast(
          language === 'sw'
            ? 'Clipboard haina kitu — nakili link ya WalletConnect kwenye DApp kwanza'
            : 'Clipboard is empty — copy a WalletConnect link from your DApp first',
          'info'
        );
        return;
      }
      setUriInput(text);
      if (isCompleteWcUri(text) && wcReady) {
        await handlePairUri(text);
      }
    } catch {
      pushToast(
        language === 'sw'
          ? 'Ruhusa ya clipboard imezuiwa — paste moja kwa moja kwenye kisanduku'
          : 'Clipboard permission blocked — paste directly into the box',
        'info'
      );
    }
  };

  const handleCopyAddress = async () => {
    if (!evmAddress) return;
    await copyTextSafe(evmAddress);
    setCopiedAddr(true);
    pushToast(language === 'sw' ? 'Anwani ya EVM imenakiliwa' : 'EVM address copied', 'success');
    window.setTimeout(() => setCopiedAddr(false), 1800);
  };

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      await reconnectWcRelay();
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* HERO HEADER & WALLETCONNECT INSTANT PAIRING WORKSPACE */}
      <section className="rounded-2xl bg-white dark:bg-[#0E0B18] border border-amber-900/12 dark:border-amber-400/18 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-amber-700 dark:text-amber-300/90">
              {language === 'sw' ? 'Web3 Gateway · WalletConnect v2 Protocol' : 'Web3 Gateway · WalletConnect v2 Protocol'}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#18122B] dark:text-[#FAF5E8] text-balance">
              {language === 'sw' ? 'Web3 & WalletConnect' : 'Web3 & WalletConnect'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
              {language === 'sw'
                ? 'Bandika code yoyote ya WalletConnect (wc:...) kutoka Uniswap, PancakeSwap, Aave, GMX au DApp yoyote ya EVM ili kuunganisha SafeWallet yako mara moja na kusaini miamala kwa usalama.'
                : 'Paste any WalletConnect v2 URI (wc:...) from Uniswap, PancakeSwap, Aave, GMX, or any EVM DApp to connect SafeWallet instantly and sign transactions non-custodially.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyAddress}
              className="h-10 px-3.5 rounded-xl bg-[#F5F1E8] dark:bg-[#171326] border border-amber-900/15 dark:border-amber-400/20 text-xs font-mono font-semibold text-[#18122B] dark:text-amber-100 inline-flex items-center gap-2 whitespace-nowrap hover:border-amber-400/50 transition-colors"
            >
              <Wallet className="w-3.5 h-3.5 text-amber-500" />
              <span>{shortenAddress(evmAddress, 6, 4)}</span>
              {copiedAddr ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 opacity-60" />}
            </button>

            <button
              type="button"
              onClick={() => void handleReconnect()}
              disabled={reconnecting}
              className="h-10 px-3.5 rounded-xl border border-amber-900/15 dark:border-white/12 text-xs font-semibold text-[#18122B] dark:text-slate-200 hover:bg-amber-500/10 inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
              <span>{language === 'sw' ? 'Onyesha Relay' : 'Reconnect Relay'}</span>
            </button>
          </div>
        </div>

        {/* LIVE RELAY STATUS LINE (Clean unboxed metadata) */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-3 border-t border-amber-900/10 dark:border-white/8 text-xs tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            {wcRelayConnected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">
                  {language === 'sw' ? 'WalletConnect v2 Relay Imeunganishwa' : 'WalletConnect v2 Relay Connected'}
                </span>
              </>
            ) : wcReady ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-500" />
                <span className="text-amber-600 dark:text-amber-300">
                  {language === 'sw' ? 'Relay Inajiunganisha...' : 'Relay Reconnecting...'}
                </span>
              </>
            ) : (
              <>
                <Loader2 className="w-3.5 h-3.5 text-amber-500 animate-spin" />
                <span className="text-slate-500 dark:text-slate-400">
                  {wcConfigured
                    ? language === 'sw'
                      ? 'Inaanzisha WalletKit...'
                      : 'Initializing WalletKit...'
                    : language === 'sw'
                    ? 'Project ID Haijawekwa'
                    : 'Project ID Not Configured'}
                </span>
              </>
            )}
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="text-slate-600 dark:text-slate-400">
            {wcSessions.length} {language === 'sw' ? 'DApps zilizounganishwa' : 'active sessions'}
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="text-slate-600 dark:text-slate-400">
            {supportedChainList.length} {language === 'sw' ? 'Mitandao ya EVM' : 'EVM chains ready'}
          </span>
          {isWatchOnly && (
            <>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-amber-600 dark:text-amber-300 font-medium">
                {language === 'sw' ? 'Watch-Only (haiwezi kusaini miamala)' : 'Watch-Only (cannot sign transactions)'}
              </span>
            </>
          )}
        </div>

        {wcInitError && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
            <span>{wcInitError}</span>
          </div>
        )}

        {/* WALLETCONNECT PASTE & INSTANT PAIR BAR */}
        <div className="space-y-3">
          <label
            htmlFor="web3-wc-uri-input"
            className="block text-xs font-semibold text-[#18122B] dark:text-amber-100"
          >
            {language === 'sw'
              ? 'Bandika WalletConnect Code / URI (inaanza na wc:...)'
              : 'Paste WalletConnect Code / URI (starts with wc:...)'}
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Link2 className="w-4 h-4 text-amber-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="web3-wc-uri-input"
                type="text"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={uriInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setUriInput(val);
                  if (pairFeedback) setPairFeedback(null);
                  if (isCompleteWcUri(val) && wcReady && !pairing) {
                    void handlePairUri(val);
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text') || '';
                  if (pasted && isCompleteWcUri(pasted) && wcReady && !pairing) {
                    e.preventDefault();
                    setUriInput(pasted.trim());
                    void handlePairUri(pasted.trim());
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && uriInput.trim()) {
                    e.preventDefault();
                    void handlePairUri();
                  }
                }}
                placeholder="wc:7f6e504bfad60b485450578e05678ed3e8e8c4751d3c6160be17160d63ec90f9@2?relay-protocol=irn&symKey=..."
                className="w-full h-12 pl-10 pr-10 rounded-xl bg-[#FAF8F4] dark:bg-[#151123] border border-amber-900/18 dark:border-amber-400/25 focus:border-amber-400 focus:outline-none text-xs sm:text-sm font-mono text-[#18122B] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
              {uriInput && (
                <button
                  type="button"
                  onClick={() => {
                    setUriInput('');
                    setPairFeedback(null);
                  }}
                  aria-label="Clear URI"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-amber-400 hover:bg-white/5 transition-colors"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handlePasteClipboard()}
                disabled={pairing}
                className="h-12 px-4 rounded-xl bg-[#F5F1E8] dark:bg-[#1A152B] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-100 hover:border-amber-400/50 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <ClipboardPaste className="w-4 h-4 text-amber-500" />
                <span>{language === 'sw' ? 'Paste Code' : 'Paste URI'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handlePairUri()}
                disabled={pairing || !uriInput.trim() || !wcReady}
                className="h-12 px-5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                {pairing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Zap className="w-4 h-4" />
                )}
                <span>
                  {pairing
                    ? language === 'sw'
                      ? 'Inaunganisha...'
                      : 'Connecting...'
                    : language === 'sw'
                    ? 'Unganisha Sasa'
                    : 'Connect DApp'}
                </span>
              </button>
            </div>
          </div>

          {pairFeedback && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start gap-2 border ${
                pairFeedback.tone === 'error'
                  ? 'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-200'
                  : pairFeedback.tone === 'success'
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-200'
                  : 'bg-sky-500/10 border-sky-500/25 text-sky-700 dark:text-sky-200'
              }`}
            >
              {pairFeedback.tone === 'error' ? (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-500" />
              )}
              <span>{pairFeedback.text}</span>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {language === 'sw'
              ? 'Kidokezo: Kwenye DApp (mfano PancakeSwap au Uniswap), bonyeza Connect -> WalletConnect -> nakili link (Copy Link) huku ukiacha dirisha la QR wazi, kisha u-paste hapa.'
              : 'Tip: On any DApp (e.g. PancakeSwap or Uniswap), tap Connect -> WalletConnect -> Copy Link while keeping the QR modal open, then paste it above.'}
          </p>
        </div>
      </section>

      {/* INLINE PENDING WALLETCONNECT APPROVALS (PROPOSAL / AUTH / SIGN REQUEST) */}
      {pendingWcProposal && (
        <section className="rounded-2xl bg-amber-500/8 dark:bg-[#161124] border border-amber-500/40 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                {language === 'sw' ? 'Ombi Jipya la WalletConnect' : 'Incoming WalletConnect Proposal'}
              </div>
              <h2 className="text-lg font-bold text-[#18122B] dark:text-white">
                {pendingWcProposal.params.proposer.metadata.name || 'Web3 DApp'}
              </h2>
              <p className="text-xs font-mono text-slate-600 dark:text-slate-400 break-all">
                {pendingWcProposal.params.proposer.metadata.url}
              </p>
            </div>
            <ShieldCheck className="w-6 h-6 text-amber-500 shrink-0" />
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
            <span>Wallet: <strong className="font-mono">{shortenAddress(evmAddress, 8, 6)}</strong></span>
            <span>Permissions: View address, request transaction &amp; message signatures</span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busyAction}
              onClick={async () => {
                setBusyAction(true);
                await approvePendingWcProposal();
                setBusyAction(false);
              }}
              className="h-10 px-5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{language === 'sw' ? 'Kubali & Unganisha' : 'Approve & Connect'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={async () => {
                setBusyAction(true);
                await rejectPendingWcProposal();
                setBusyAction(false);
              }}
              className="h-10 px-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs font-semibold"
            >
              {language === 'sw' ? 'Kataa' : 'Reject'}
            </button>
          </div>
        </section>
      )}

      {pendingWcAuth && (
        <section className="rounded-2xl bg-amber-500/8 dark:bg-[#161124] border border-amber-500/40 p-5 space-y-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              WalletConnect One-Click Sign-In
            </div>
            <h2 className="text-lg font-bold text-[#18122B] dark:text-white">
              {pendingWcAuth.params.requester.metadata.name || 'Web3 DApp'}
            </h2>
            <p className="text-xs font-mono text-slate-600 dark:text-slate-400 break-all">
              {pendingWcAuth.params.requester.metadata.url}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busyAction || isWatchOnly}
              onClick={async () => {
                setBusyAction(true);
                await approvePendingWcAuth();
                setBusyAction(false);
              }}
              className="h-10 px-5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{language === 'sw' ? 'Saini & Ingia' : 'Sign & Authenticate'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={async () => {
                setBusyAction(true);
                await rejectPendingWcAuth();
                setBusyAction(false);
              }}
              className="h-10 px-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs font-semibold"
            >
              {language === 'sw' ? 'Kataa' : 'Decline'}
            </button>
          </div>
        </section>
      )}

      {pendingWcRequest && reqPreview && (
        <section className="rounded-2xl bg-amber-500/8 dark:bg-[#161124] border border-amber-500/40 p-5 space-y-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-300">
              {reqPreview.chainName} · {reqPreview.method}
            </div>
            <h2 className="text-lg font-bold text-[#18122B] dark:text-white">{reqPreview.title}</h2>
          </div>
          {reqPreview.toAddress && (
            <div className="text-xs font-mono text-slate-700 dark:text-slate-300 space-y-1">
              <div>To: {reqPreview.toAddress}</div>
              {reqPreview.valueNative && (
                <div>
                  Value: {reqPreview.valueNative} {reqPreview.nativeSymbol}
                </div>
              )}
            </div>
          )}
          {reqPreview.messageText && (
            <pre className="p-3 rounded-xl bg-black/5 dark:bg-black/30 text-[11px] font-mono text-slate-700 dark:text-slate-200 max-h-40 overflow-auto whitespace-pre-wrap break-all">
              {reqPreview.messageText}
            </pre>
          )}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busyAction || (reqPreview.requiresSigningKey && isWatchOnly)}
              onClick={async () => {
                setBusyAction(true);
                await approvePendingWcRequest();
                setBusyAction(false);
              }}
              className="h-10 px-5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {busyAction ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{language === 'sw' ? 'Saini & Tuma' : 'Approve & Sign'}</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={async () => {
                setBusyAction(true);
                await rejectPendingWcRequest();
                setBusyAction(false);
              }}
              className="h-10 px-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs font-semibold"
            >
              {language === 'sw' ? 'Kataa' : 'Reject'}
            </button>
          </div>
        </section>
      )}

      {/* ACTIVE SESSIONS + SUPPORTED NETWORKS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#0E0B18] border border-amber-900/12 dark:border-amber-400/15 p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                {language === 'sw' ? 'DApps Zilizounganishwa' : 'Connected DApp Sessions'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {language === 'sw'
                  ? 'Dhibiti session zote zilizo wazi za WalletConnect v2.'
                  : 'Manage all active WalletConnect v2 sessions linked to your vault.'}
              </p>
            </div>
            {wcSessions.length > 0 && (
              <button
                type="button"
                onClick={() => void disconnectAllWalletConnect()}
                className="h-9 px-3 rounded-xl border border-rose-500/25 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/10 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Unplug className="w-3.5 h-3.5" />
                <span>{language === 'sw' ? 'Kata Zote' : 'Disconnect All'}</span>
              </button>
            )}
          </div>

          {wcSessions.length === 0 ? (
            <div className="py-10 text-center space-y-2 border-t border-amber-900/10 dark:border-white/8">
              <Globe className="w-8 h-8 text-amber-500/60 mx-auto" />
              <div className="text-sm font-semibold text-[#18122B] dark:text-slate-200">
                {language === 'sw' ? 'Hakuna DApp iliyounganishwa bado' : 'No DApps connected yet'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {language === 'sw'
                  ? 'Nakili WalletConnect code kutoka DApp yoyote unayotumia na u-paste kwenye kisanduku hapo juu.'
                  : 'Copy a WalletConnect v2 link from any Web3 app and paste it in the pairing box above.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-amber-900/10 dark:divide-white/8">
              {wcSessions.map((sess) => (
                <div key={sess.id} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8] truncate">
                      {sess.dappName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {NETWORKS[sess.chainId]?.name || sess.chainId} · {sess.dappUrl}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => disconnectWalletConnect(sess.id)}
                    className="h-9 px-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-300 text-xs font-semibold hover:bg-rose-500/15 shrink-0"
                  >
                    {language === 'sw' ? 'Tenganisha' : 'Disconnect'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#0E0B18] border border-amber-900/12 dark:border-amber-400/15 p-5 space-y-4">
          <div>
            <h2 className="text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
              {language === 'sw' ? 'Mitandao Inayokubalika' : 'Supported EVM Networks'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'sw'
                ? 'Inaunga mkono kubadilisha mtandao moja kwa moja (wallet_switchEthereumChain).'
                : 'Automatic chain switching enabled across all 9 EVM namespaces.'}
            </p>
          </div>
          <div className="divide-y divide-amber-900/10 dark:divide-white/8 text-xs tabular-nums">
            {supportedChainList.map((net) => (
              <div key={net.caip2} className="py-2.5 flex items-center justify-between gap-2">
                <span className="font-semibold text-[#18122B] dark:text-slate-100">{net.name}</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">
                  {net.symbol} · {net.caip2}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* CURATED WEB3 DAPPS DIRECTORY */}
      <section className="rounded-2xl bg-white dark:bg-[#0E0B18] border border-amber-900/12 dark:border-amber-400/15 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
              {language === 'sw' ? 'Web3 DApps Maarufu' : 'Web3 DApp Directory'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {language === 'sw'
                ? 'Fungua DApp yoyote, chagua WalletConnect, nakili link yake na u-paste hapa juu.'
                : 'Launch any verified Web3 protocol, select WalletConnect, copy the URI, and paste above.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
            {(['ALL', 'DEX', 'DeFi', 'Perps', 'Bridge', 'NFT', 'Markets'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#0A0812]'
                    : 'text-slate-600 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {filteredDapps.map((dapp) => (
            <div
              key={dapp.id}
              className="rounded-xl bg-[#FAF8F4] dark:bg-[#141022] border border-amber-900/12 dark:border-white/8 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-amber-700 dark:text-amber-300/90">
                  {dapp.category} · {dapp.chainLabel}
                </div>
                <h3 className="text-sm font-bold text-[#18122B] dark:text-[#FAF5E8]">{dapp.name}</h3>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {dapp.description}
                </p>
              </div>
              {isSafeHttpsUrl(dapp.url) && (
                <a
                  href={dapp.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-9 px-3 rounded-lg border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-200 hover:bg-amber-500/10 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span>{language === 'sw' ? 'Fungua DApp' : 'Open DApp'}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
