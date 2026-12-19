import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Crown,
  ExternalLink,
  Link2,
  Loader2,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import { copyTextSafe, shortenAddress } from '../utils/cryptoEngine';
import {
  buildWcRequestPreview,
  CAIP2_TO_CHAIN,
  EXTRA_CAIP2_LABELS,
  isCompleteWcUri,
  SUPPORTED_WC_CHAINS,
} from '../utils/walletConnectService';

export function WalletConnectModal({
  pairOpen = false,
  onClosePair,
}: {
  pairOpen?: boolean;
  onClosePair?: () => void;
}) {
  const {
    activeWallet,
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

  const [busy, setBusy] = useState(false);
  const [uriInput, setUriInput] = useState('');
  const [pairing, setPairing] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const triggerPairUri = async (rawUri: string) => {
    const clean = rawUri.trim();
    if (!clean || pairing || !wcReady) return;
    setPairing(true);
    const res = await pairWalletConnectUri(clean);
    if (res.ok) {
      setUriInput('');
    }
    setPairing(false);
  };

  const handleClipboardPaste = async () => {
    try {
      if (!navigator.clipboard?.readText) {
        pushToast('Tap inside the input field and paste the wc: link manually', 'info');
        return;
      }
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        pushToast('Clipboard is empty — tap Copy Link on PancakeSwap first', 'info');
        return;
      }
      setUriInput(clip);
      if (isCompleteWcUri(clip)) {
        await triggerPairUri(clip);
      }
    } catch {
      pushToast('Clipboard read blocked — tap inside the input box and paste', 'info');
    }
  };

  const reqPreview = useMemo(
    () => (pendingWcRequest ? buildWcRequestPreview(pendingWcRequest) : null),
    [pendingWcRequest]
  );

  // Close the pairing prompt automatically once a live DApp proposal or auth prompt arrives
  useEffect(() => {
    if ((pendingWcProposal || pendingWcAuth) && pairOpen && onClosePair) {
      onClosePair();
    }
  }, [pendingWcProposal, pendingWcAuth, pairOpen, onClosePair]);

  if (!pendingWcProposal && !pendingWcAuth && !pendingWcRequest && !pairOpen) return null;

  if (pendingWcProposal) {
    const meta = pendingWcProposal.params.proposer.metadata;
    const verifyCtx = pendingWcProposal.verifyContext?.verified;
    const isWatchOnly = activeWallet.type === 'watchOnly';

    return (
      <div className="fixed inset-0 z-50 bg-[#040308]/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="w-full sm:max-w-md royal-aura-card bg-[#FAF8F4] dark:bg-[#0D0B17] rounded-t-3xl sm:rounded-3xl border border-amber-900/15 dark:border-amber-400/25 overflow-hidden">
          <div className="px-6 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <Crown className="w-4 h-4" />
              <span>WalletConnect v2 Proposal</span>
            </div>
            <button
              onClick={() => rejectPendingWcProposal()}
              disabled={busy}
              aria-label="Reject"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-5">
            <div className="flex items-center gap-3.5">
              {meta.icons?.[0] ? (
                <img
                  src={meta.icons[0]}
                  alt={meta.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-2xl object-cover bg-[#F5F1E8] dark:bg-[#151123] border border-amber-400/20"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400 font-bold">
                  {meta.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h3 className="font-display text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE] truncate">
                  {meta.name}
                </h3>
                <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] flex items-center gap-1.5 truncate">
                  <span className="truncate">{meta.url}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </div>
              </div>
            </div>

            {verifyCtx?.validation === 'VALID' ? (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Verified domain origin via Reown Verify API</span>
              </div>
            ) : verifyCtx?.validation === 'INVALID' ? (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-500 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Domain mismatch warning — confirm URL carefully before connecting</span>
              </div>
            ) : null}

            <div className="rounded-2xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#6B5F7A] dark:text-[#9C91AD]">Vault Account</span>
                <span className="font-mono font-semibold text-[#18122B] dark:text-amber-200">
                  {activeWallet.name} ({shortenAddress(activeWallet.addresses.ethereum, 6, 4)})
                </span>
              </div>
              <div>
                <div className="text-[#6B5F7A] dark:text-[#9C91AD] mb-1.5">
                  Authorized EVM Networks
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUPPORTED_WC_CHAINS.map((caip) => {
                    const cid = CAIP2_TO_CHAIN[caip];
                    const label = cid
                      ? NETWORKS[cid].name
                      : EXTRA_CAIP2_LABELS[caip]?.name || caip;
                    return (
                      <span
                        key={caip}
                        className="px-2.5 py-1 rounded-lg bg-white/80 dark:bg-[#0D0B17] border border-amber-900/10 dark:border-amber-400/15 text-[11px] font-semibold text-[#18122B] dark:text-[#F8F5EE]"
                      >
                        {label}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            {isWatchOnly && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
                Active vault is Watch-Only: the DApp will read your address, but cannot sign swaps.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await rejectPendingWcProposal();
                  setBusy(false);
                }}
                className="h-11 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-white/10 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={busy || !activeWallet.addresses.ethereum}
                onClick={async () => {
                  setBusy(true);
                  await approvePendingWcProposal();
                  setBusy(false);
                }}
                className="h-11 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Connect Vault</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (pendingWcAuth) {
    const meta = pendingWcAuth.params.requester.metadata;
    const isWatchOnly = activeWallet.type === 'watchOnly';

    return (
      <div className="fixed inset-0 z-50 bg-[#040308]/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="w-full sm:max-w-md royal-aura-card bg-[#FAF8F4] dark:bg-[#0D0B17] rounded-t-3xl sm:rounded-3xl border border-amber-900/15 dark:border-amber-400/25 overflow-hidden">
          <div className="px-6 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <Crown className="w-4 h-4" />
              <span>WalletConnect One-Click Auth</span>
            </div>
            <button
              onClick={() => rejectPendingWcAuth()}
              disabled={busy}
              aria-label="Reject"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-5">
            <div className="flex items-center gap-3.5">
              {meta.icons?.[0] ? (
                <img
                  src={meta.icons[0]}
                  alt={meta.name}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-2xl object-cover bg-[#F5F1E8] dark:bg-[#151123] border border-amber-400/20"
                />
              ) : (
                <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center text-amber-400 font-bold">
                  {meta.name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h3 className="font-display text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE] truncate">
                  {meta.name}
                </h3>
                <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                  {meta.url}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B5F7A] dark:text-[#9C91AD]">Signer Vault</span>
                <span className="font-mono font-semibold text-[#18122B] dark:text-amber-200">
                  {shortenAddress(activeWallet.addresses.ethereum, 6, 4)}
                </span>
              </div>
              <div className="text-[#6B5F7A] dark:text-[#9C91AD]">
                Requests sign-in authentication + active session on BNB Smart Chain / EVM.
              </div>
            </div>

            {isWatchOnly && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-500">
                Watch-only vaults cannot sign authentication messages.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await rejectPendingWcAuth();
                  setBusy(false);
                }}
                className="h-11 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-white/10 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]"
              >
                Decline
              </button>
              <button
                type="button"
                disabled={busy || isWatchOnly}
                onClick={async () => {
                  setBusy(true);
                  await approvePendingWcAuth();
                  setBusy(false);
                }}
                className="h-11 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>Sign &amp; Connect</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (pendingWcRequest && reqPreview) {
    const isWatchOnly = activeWallet.type === 'watchOnly' && reqPreview.requiresSigningKey;

    return (
      <div className="fixed inset-0 z-50 bg-[#040308]/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="w-full sm:max-w-lg royal-violet-glow bg-[#FAF8F4] dark:bg-[#0D0B17] rounded-t-3xl sm:rounded-3xl border border-amber-900/15 dark:border-violet-400/30 overflow-hidden max-h-[90vh] flex flex-col">
          <div className="px-6 py-4 border-b border-amber-900/10 dark:border-white/10 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-600 dark:text-violet-300">
                {reqPreview.chainName} · {reqPreview.method}
              </div>
              <h3 className="font-display text-2xl font-bold text-[#18122B] dark:text-[#F8F5EE]">
                {reqPreview.title}
              </h3>
            </div>
            <button
              onClick={() => rejectPendingWcRequest()}
              disabled={busy}
              aria-label="Reject"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="rounded-2xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6B5F7A] dark:text-[#9C91AD]">Signer</span>
                <span className="font-mono font-semibold text-[#18122B] dark:text-amber-200">
                  {shortenAddress(activeWallet.addresses.ethereum, 6, 4)}
                </span>
              </div>
              {reqPreview.toAddress && (
                <div className="flex justify-between gap-3">
                  <span className="text-[#6B5F7A] dark:text-[#9C91AD]">Contract / To</span>
                  <span className="font-mono text-[#18122B] dark:text-[#F8F5EE] break-all text-right">
                    {reqPreview.toAddress}
                  </span>
                </div>
              )}
              {reqPreview.valueNative !== undefined && (
                <div className="flex justify-between">
                  <span className="text-[#6B5F7A] dark:text-[#9C91AD]">Value</span>
                  <span className="font-bold text-[#18122B] dark:text-amber-300 tabular-nums">
                    {reqPreview.valueNative} {reqPreview.nativeSymbol}
                  </span>
                </div>
              )}
            </div>

            {reqPreview.messageText && (
              <div className="rounded-2xl bg-white/80 dark:bg-[#131021] border border-amber-900/12 dark:border-white/10 p-3.5">
                <div className="text-[11px] font-semibold text-[#6B5F7A] dark:text-[#9C91AD] mb-1.5">
                  Payload Preview
                </div>
                <pre className="text-[11px] font-mono text-[#18122B] dark:text-amber-100 whitespace-pre-wrap break-all max-h-44 overflow-y-auto">
                  {reqPreview.messageText}
                </pre>
              </div>
            )}

            {reqPreview.dataHex && reqPreview.dataHex !== '0x' && (
              <div className="rounded-2xl bg-white/80 dark:bg-[#131021] border border-amber-900/12 dark:border-white/10 p-3.5">
                <div className="text-[11px] font-semibold text-[#6B5F7A] dark:text-[#9C91AD] mb-1">
                  Contract Calldata
                </div>
                <div className="text-[11px] font-mono text-[#18122B] dark:text-[#9C91AD] break-all max-h-28 overflow-y-auto">
                  {reqPreview.dataHex}
                </div>
              </div>
            )}

            {isWatchOnly && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-500">
                Watch-only vaults cannot sign requests. Switch to a BIP39 or Private Key vault.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await rejectPendingWcRequest();
                  setBusy(false);
                }}
                className="h-11 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-white/10 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]"
              >
                Reject
              </button>
              <button
                type="button"
                disabled={busy || isWatchOnly}
                onClick={async () => {
                  setBusy(true);
                  await approvePendingWcRequest();
                  setBusy(false);
                }}
                className="h-11 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{reqPreview.method === 'eth_sendTransaction' ? 'Sign & Broadcast' : 'Approve & Sign'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (pairOpen) {
    return (
      <div className="fixed inset-0 z-50 bg-[#040308]/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
        <div className="w-full sm:max-w-lg royal-aura-card bg-[#FAF8F4] dark:bg-[#0D0B17] rounded-t-3xl sm:rounded-3xl border border-amber-900/15 dark:border-amber-400/25 overflow-hidden max-h-[90vh] flex flex-col">
          <div className="px-6 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-600 dark:text-amber-300 flex items-center justify-center">
                <Link2 className="w-4 h-4" />
              </span>
              <div>
                <h3 className="font-display text-xl font-bold text-[#18122B] dark:text-[#F8F5EE]">
                  Connect to PancakeSwap & DApps
                </h3>
                <div className="flex items-center gap-2 text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      wcRelayConnected
                        ? 'bg-emerald-400'
                        : wcReady
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-slate-400'
                    }`}
                  />
                  <span>
                    {wcRelayConnected
                      ? 'WalletConnect v2 Relay Connected'
                      : wcReady
                      ? 'Relay idle / reconnecting...'
                      : wcConfigured
                      ? 'Initializing relay...'
                      : 'Relay waiting for Project ID'}
                  </span>
                  {wcReady && !wcRelayConnected && (
                    <button
                      type="button"
                      onClick={() => reconnectWcRelay()}
                      className="text-amber-600 dark:text-amber-300 font-semibold underline"
                    >
                      Reconnect
                    </button>
                  )}
                </div>
              </div>
            </div>
            <button
              onClick={onClosePair}
              aria-label="Close"
              className="w-8 h-8 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 space-y-4 overflow-y-auto">
            <div className="flex items-center justify-between rounded-2xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 px-4 py-3 text-xs">
              <div>
                <div className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">{activeWallet.name}</div>
                <div className="font-mono text-[#6B5F7A] dark:text-amber-200/75">
                  {shortenAddress(activeWallet.addresses.ethereum, 8, 6)}
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextSafe(activeWallet.addresses.ethereum);
                  if (ok) {
                    setCopiedAddr(true);
                    pushToast('BSC / EVM address copied');
                    setTimeout(() => setCopiedAddr(false), 1600);
                  } else {
                    pushToast('Clipboard blocked — select address manually', 'info');
                  }
                }}
                className="px-3 py-1.5 rounded-xl bg-white/80 dark:bg-[#0D0B17] border border-amber-900/10 dark:border-amber-400/20 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {copiedAddr ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>Copy 0x</span>
              </button>
            </div>

            {!wcConfigured ? (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                <div className="font-bold">Reown / WalletConnect Project ID Missing</div>
                <p>
                  Add <code className="font-mono">WALLETCONNECT_PROJECT_ID</code> in AI Studio Secrets and restart the server to connect with PancakeSwap.
                </p>
              </div>
            ) : wcInitError ? (
              <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-4 text-xs text-rose-500">
                {wcInitError}
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await triggerPairUri(uriInput);
                }}
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B5F7A] dark:text-[#9C91AD]">
                    Paste WalletConnect Link (wc:...)
                  </label>
                  <button
                    type="button"
                    onClick={handleClipboardPaste}
                    disabled={!wcReady || pairing}
                    className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 hover:underline disabled:opacity-50"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Paste &amp; Pair</span>
                  </button>
                </div>
                <input
                  type="text"
                  autoFocus
                  value={uriInput}
                  onChange={(e) => setUriInput(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (isCompleteWcUri(pasted)) {
                      e.preventDefault();
                      setUriInput(pasted.trim());
                      void triggerPairUri(pasted);
                    }
                  }}
                  placeholder="wc:7b8c9d...@2?relay-protocol=irn&symKey=..."
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/25 text-xs font-mono text-[#18122B] dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-400/40"
                />

                <div className="flex items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={!wcReady || pairing || !uriInput.trim()}
                    className="flex-1 h-11 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {pairing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                    <span>{wcReady ? 'Pair & Connect' : 'Initializing Relay...'}</span>
                  </button>
                  <a
                    href="https://pancake.xyz/swap"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-11 px-4 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-200 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <span>PancakeSwap</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 px-3.5 py-2.5 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
                  <span>
                    Keep the WalletConnect QR popup <strong>open</strong> on PancakeSwap after copying — closing it (<code className="font-mono">X</code> or Back) cancels PancakeSwap with <em>&ldquo;Error connecting&rdquo;</em>.
                  </span>
                </div>

                <ol className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] space-y-1 list-decimal list-inside pt-0.5">
                  <li>Open PancakeSwap &rarr; tap <strong>Connect</strong> &rarr; <strong>WalletConnect</strong> &rarr; QR icon.</li>
                  <li>Tap <strong>Copy link</strong>, then switch straight back here without closing that popup.</li>
                  <li>Paste <code className="font-mono">wc:</code> above, tap <strong>Connect Vault</strong>, then return to PancakeSwap.</li>
                </ol>
              </form>
            )}

            {wcSessions.length > 0 && (
              <div className="pt-3 border-t border-amber-900/10 dark:border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#18122B] dark:text-amber-200">
                    Connected Sessions ({wcSessions.length})
                  </div>
                  {wcSessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void disconnectAllWalletConnect()}
                      className="text-[11px] font-semibold text-rose-500 hover:underline"
                    >
                      Disconnect All
                    </button>
                  )}
                </div>
                {wcSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-emerald-500/25 px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#18122B] dark:text-[#F8F5EE] truncate">
                        {sess.dappName}
                      </div>
                      <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                        {NETWORKS[sess.chainId]?.name || sess.chainId} · {sess.dappUrl}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => disconnectWalletConnect(sess.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-500 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      <Unplug className="w-3 h-3" />
                      <span>Disconnect</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
