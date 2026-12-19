import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookUser,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  QrCode,
  Receipt,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { getFirebaseAuthHeaders } from '../lib/firebase';
import { NETWORKS } from '../catalog/seedWallet';
import {
  BROKER_BUYABLE_COINS,
  BrokerCoinHolding,
  BrokerCoinTradeRecord,
  CardPlanSubscription,
  STARTER_ALLOWED_COINS,
  VirtualCardRecord,
  computeTieredBrokerFeePct,
  getCardPlanSpec,
} from '../catalog/virtualCards';
import { NftCollectible, WalletTransaction } from '../types/wallet';
import {
  copyTextSafe,
  FIAT_META,
  formatFiat,
  formatTokenAmount,
  isValidAddressForChain,
  shortenAddress,
} from '../utils/cryptoEngine';
import { QrCodeSvg } from './QrCodeSvg';
import { TokenLogo } from './TokenLogo';

export function SendModal() {
  const {
    sendModalTokenId,
    closeSendModal,
    walletTokens,
    activeWallet,
    brokerBalances,
    contacts,
    currency,
    fxRates,
    gasPricesGwei,
    sendCrypto,
  } = useWallet();

  const [selectedId, setSelectedId] = useState<string>(sendModalTokenId || 'eth-ethereum');
  const [recipient, setRecipient] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [memo, setMemo] = useState('');
  const [step, setStep] = useState<'form' | 'confirm'>('form');
  const [showContacts, setShowContacts] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (sendModalTokenId) {
      setSelectedId(sendModalTokenId);
      setStep('form');
      setErrorMsg(null);
    }
  }, [sendModalTokenId]);

  const token = useMemo(
    () => walletTokens.find((t) => t.id === selectedId) || walletTokens[0],
    [walletTokens, selectedId]
  );

  if (!sendModalTokenId) return null;

  const net = NETWORKS[token.chainId];
  const amount = parseFloat(amountStr) || 0;
  const gwei = gasPricesGwei[token.chainId];
  const isEvm =
    token.chainId === 'ethereum' ||
    token.chainId === 'bsc' ||
    token.chainId === 'polygon' ||
    token.chainId === 'arbitrum' ||
    token.chainId === 'avalanche';
  const estGasUnits = token.contractAddress ? 65000 : 21000;
  const estFeeNative =
    token.chainId === 'bitcoin'
      ? ((gwei || 10) * 141) / 1e8
      : token.chainId === 'solana'
      ? 0.000005
      : token.chainId === 'tron'
      ? 0
      : isEvm && gwei
      ? (gwei * estGasUnits) / 1e9
      : 0;
  const estFeeUsd = estFeeNative * (token.contractAddress ? 0 : token.priceUsd);
  const addrValid = isValidAddressForChain(token.chainId, recipient);
  const onChainBalance = Number((activeWallet.balances[token.id] ?? 0).toFixed(8));
  const brokerBalance = Number((brokerBalances[token.id] ?? 0).toFixed(8));
  const usesBrokerVaultRoute = amount > onChainBalance && brokerBalance + 0.00000001 >= amount && isEvm;
  const sendSupported =
    isEvm ||
    token.chainId === 'bitcoin' ||
    token.chainId === 'solana' ||
    token.id === 'trx-tron' ||
    token.id === 'usdt-trc20';
  const valid = addrValid && amount > 0 && amount <= token.balance && sendSupported;

  const handleConfirmSend = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    const res = await sendCrypto({
      tokenId: token.id,
      toAddress: recipient.trim(),
      amount,
      note: memo.trim() || undefined,
    });
    setSubmitting(false);
    if (res.ok) {
      setRecipient('');
      setAmountStr('');
      setMemo('');
      setStep('form');
      closeSendModal();
    } else {
      setErrorMsg(res.error || 'Broadcast failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-[#0D0B17] rounded-t-2xl sm:rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <TokenLogo symbol={token.symbol} chainId={token.chainId} imageUrl={token.imageUrl} size={28} />
            <h2 className="font-display text-xl font-bold text-[#18122B] dark:text-amber-100">
              {step === 'confirm' ? 'Sign & Broadcast' : `Send ${token.symbol}`}
            </h2>
          </div>
          <button
            onClick={() => {
              setStep('form');
              closeSendModal();
            }}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-amber-500/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {step === 'form' ? (
          <div className="p-5 space-y-4 overflow-y-auto">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                Asset & Network
              </label>
              <select
                value={token.id}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm font-medium text-[#18122B] dark:text-white focus:outline-none"
              >
                {walletTokens
                  .filter((t) => !t.marketOnly)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.symbol} ({NETWORKS[t.chainId].name}) — Bal: {formatTokenAmount(t.balance)}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Recipient ({net.standard})
                </label>
                {contacts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowContacts(!showContacts)}
                    className="text-xs font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1"
                  >
                    <BookUser className="w-3.5 h-3.5" />
                    <span>Address Book</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder={`Enter valid ${net.name} address`}
                className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm font-mono text-[#18122B] dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
              {recipient && !addrValid && (
                <p className="mt-1 text-xs text-rose-500">Invalid {net.name} address format.</p>
              )}
              {showContacts && contacts.length > 0 && (
                <div className="mt-2 rounded-xl border border-amber-900/15 dark:border-amber-400/15 divide-y divide-amber-900/8 dark:divide-white/8 overflow-hidden">
                  {contacts.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setRecipient(c.address);
                        setShowContacts(false);
                      }}
                      className="w-full px-3 py-2 text-left text-xs royal-row-hover flex items-center justify-between"
                    >
                      <span className="font-semibold text-[#18122B] dark:text-white">{c.name}</span>
                      <span className="font-mono text-slate-500">{shortenAddress(c.address)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400">Amount</label>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  Available: {formatTokenAmount(token.balance)} {token.symbol}
                </span>
              </div>
              <div className="relative">
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-12 pl-3 pr-20 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-base font-semibold tabular-nums text-[#18122B] dark:text-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setAmountStr(String(token.balance))}
                  className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-bold"
                >
                  MAX
                </button>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>≈ {formatFiat(amount * token.priceUsd, currency, false, fxRates)}</span>
                {brokerBalance > 0 && (
                  <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                    Wallet: {formatTokenAmount(onChainBalance)} · Card Vault: {formatTokenAmount(brokerBalance)}
                  </span>
                )}
              </div>
              {usesBrokerVaultRoute && (
                <div className="mt-2 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                  Sending from your <strong>SafeWallet Card Broker Vault</strong> via Permanent On-Chain Treasury Payout Signer (requires real {net.nativeSymbol} on Treasury Payout Wallet for instant broadcast).
                </div>
              )}
            </div>

            {(gwei !== undefined || token.chainId === 'tron') && (
              <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 px-3.5 py-2.5 text-xs flex justify-between">
                <span className="text-slate-500">Live Network Fee</span>
                <span className="font-semibold tabular-nums text-[#18122B] dark:text-white">
                  {token.chainId === 'bitcoin'
                    ? `${gwei || 10} sat/vB (~${estFeeNative.toFixed(6)} BTC)`
                    : token.chainId === 'solana'
                    ? `~0.000005 SOL`
                    : token.chainId === 'tron'
                    ? `Bandwidth / Energy (TRX)`
                    : `${gwei} Gwei (~${estFeeNative.toFixed(6)} ${net.nativeSymbol})`}
                </span>
              </div>
            )}

            {!sendSupported && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                {net.name} is synced in read-only mode. Direct broadcast supports BTC, ETH, BNB, SOL, TRX, USDT (TRC20/ERC20/BEP20), Polygon, Arbitrum, and Avalanche.
              </div>
            )}

            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="Optional local note"
              className="w-full h-10 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-xs text-[#18122B] dark:text-white focus:outline-none"
            />

            <button
              type="button"
              disabled={!valid}
              onClick={() => setStep('confirm')}
              className="w-full h-12 rounded-xl royal-gold-cta font-bold text-sm disabled:opacity-40"
            >
              {amount > token.balance
                ? `Insufficient ${token.symbol} Balance`
                : !sendSupported
                ? `${net.shortName} Read-Only Sync`
                : 'Review Transfer'}
            </button>
          </div>
        ) : (
          <div className="p-5 space-y-5">
            <div className="text-center py-2">
              <div className="text-xs text-slate-500 dark:text-slate-400">Mainnet Transaction</div>
              <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                -{amount} {token.symbol}
              </div>
              <div className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                {formatFiat(amount * token.priceUsd, currency, false, fxRates)}
              </div>
            </div>

            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 divide-y divide-amber-900/8 dark:divide-white/8 text-sm">
              <div className="px-4 py-3 flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Asset</span>
                <span className="font-semibold text-[#18122B] dark:text-white">
                  {token.name} ({net.shortName})
                </span>
              </div>
              <div className="px-4 py-3 flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">To</span>
                <span className="font-mono text-xs font-medium text-[#18122B] dark:text-white">
                  {shortenAddress(recipient, 8, 6)}
                </span>
              </div>
              <div className="px-4 py-3 flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Est. Network Fee</span>
                <span className="font-semibold tabular-nums text-[#18122B] dark:text-white">
                  {token.chainId === 'tron'
                    ? 'Bandwidth / TRX Energy'
                    : estFeeNative > 0
                    ? `${estFeeNative.toFixed(6)} ${net.nativeSymbol}${
                        estFeeUsd > 0 ? ` (${formatFiat(estFeeUsd, currency, false, fxRates)})` : ''
                      }`
                    : 'Fetched on sign'}
                </span>
              </div>
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 p-3 text-xs text-rose-600 dark:text-rose-300">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => setStep('form')}
                disabled={submitting}
                className="h-12 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] font-semibold text-sm text-[#18122B] dark:text-slate-200"
              >
                Back
              </button>
              <button
                onClick={handleConfirmSend}
                disabled={submitting}
                className="h-12 rounded-xl royal-gold-cta font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Send className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Broadcasting...'
                    : usesBrokerVaultRoute
                    ? 'Withdraw & Broadcast'
                    : 'Sign & Broadcast'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function ReceiveModal() {
  const {
    receiveModalTokenId,
    closeReceiveModal,
    walletTokens,
    activeWallet,
    pushToast,
  } = useWallet();

  const [selectedId, setSelectedId] = useState(receiveModalTokenId || 'eth-ethereum');
  const [reqAmount, setReqAmount] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (receiveModalTokenId) setSelectedId(receiveModalTokenId);
  }, [receiveModalTokenId]);

  if (!receiveModalTokenId) return null;
  const token = walletTokens.find((t) => t.id === selectedId) || walletTokens[0];
  const net = NETWORKS[token.chainId];
  const address = activeWallet.addresses[token.chainId];
  const qrPayload = address ? (reqAmount ? `${token.chainId}:${address}?amount=${reqAmount}` : address) : '';

  const copyAddr = async () => {
    if (!address) return;
    const ok = await copyTextSafe(address);
    if (ok) {
      setCopied(true);
      pushToast(`Copied ${net.name} address`);
      setTimeout(() => setCopied(false), 1800);
    } else {
      pushToast('Clipboard blocked — select and copy address manually', 'info');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-[#0D0B17] rounded-t-2xl sm:rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <TokenLogo symbol={token.symbol} chainId={token.chainId} imageUrl={token.imageUrl} size={28} />
            <h2 className="font-display text-xl font-bold text-[#18122B] dark:text-amber-100">
              Receive {token.symbol}
            </h2>
          </div>
          <button
            onClick={closeReceiveModal}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-amber-500/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-center">
          <select
            value={token.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm font-medium text-[#18122B] dark:text-white focus:outline-none"
          >
            {walletTokens
              .filter((t) => !t.marketOnly)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.symbol} ({NETWORKS[t.chainId].name} · {NETWORKS[t.chainId].standard})
                </option>
              ))}
          </select>

          {!address ? (
            <div className="py-10 px-3 text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p className="font-semibold text-[#18122B] dark:text-slate-200">
                No local {net.name} deposit address configured
              </p>
              <p>
                {token.chainId === 'ton'
                  ? 'TON smart-contract addresses can be inspected using Watch-Only mode in Wallet Manager.'
                  : `Switch to a Multi-Coin BIP39 Mnemonic wallet or import a ${net.name} Watch-Only address.`}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-2.5 text-left rounded-xl bg-amber-500/10 border border-amber-500/20 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                <span>
                  Only send <strong>{token.symbol} ({net.standard})</strong> assets to this address.
                </span>
              </div>

              <div className="flex justify-center pt-1">
                <QrCodeSvg value={qrPayload} size={196} />
              </div>

              <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 p-3.5">
                <div className="text-xs font-mono break-all text-[#18122B] dark:text-amber-100 select-all">
                  {address}
                </div>
              </div>

              <input
                type="number"
                min="0"
                step="any"
                value={reqAmount}
                onChange={(e) => setReqAmount(e.target.value)}
                placeholder={`Optional request amount (${token.symbol})`}
                className="w-full h-10 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-xs text-[#18122B] dark:text-white focus:outline-none"
              />

              <button
                onClick={copyAddr}
                className="w-full h-12 rounded-xl royal-gold-cta font-bold text-sm inline-flex items-center justify-center gap-2"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Address Copied' : 'Copy Deposit Address'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const FIAT_GATEWAYS = [
  {
    id: 'binance',
    name: 'Binance Fiat',
    subtitle: 'Cards, Bank & P2P · Zero Partner Key Errors',
    buildUrl: (mode: 'buy' | 'sell', symbol: string, fiat: string) => {
      const cleanFiat = ['USD', 'EUR', 'GBP', 'NGN', 'KES', 'TZS'].includes(fiat) ? fiat : 'USD';
      return mode === 'buy'
        ? `https://www.binance.com/en/crypto/buy/${cleanFiat}/${encodeURIComponent(symbol)}`
        : `https://www.binance.com/en/crypto/sell/${cleanFiat}/${encodeURIComponent(symbol)}`;
    },
  },
  {
    id: 'paybis',
    name: 'Paybis',
    subtitle: 'Visa / Mastercard / Apple Pay Worldwide',
    buildUrl: (mode: 'buy' | 'sell', symbol: string) =>
      mode === 'buy'
        ? `https://paybis.com/?crypto=${encodeURIComponent(symbol.toLowerCase())}`
        : `https://paybis.com/sell-bitcoin/`,
  },
  {
    id: 'changelly',
    name: 'Changelly',
    subtitle: 'Instant Card On-Ramp & Off-Ramp',
    buildUrl: (mode: 'buy' | 'sell', symbol: string) =>
      mode === 'buy'
        ? `https://changelly.com/buy/${encodeURIComponent(symbol.toLowerCase())}`
        : `https://changelly.com/sell/${encodeURIComponent(symbol.toLowerCase())}`,
  },
  {
    id: 'coinbase',
    name: 'Coinbase',
    subtitle: 'Bank Transfer & Debit Card',
    buildUrl: (_mode: 'buy' | 'sell', symbol: string) =>
      `https://www.coinbase.com/how-to-buy/${encodeURIComponent(symbol.toLowerCase())}`,
  },
] as const;

export function BuySellModal() {
  const {
    buyModalOpen,
    buyModalTokenId,
    closeBuyModal,
    walletTokens,
    brokerBalances,
    activeWallet,
    currency,
    language,
    fxRates,
    pushToast,
    setActiveTab,
    setSelectedTx,
    recordBrokerCoinTrade,
    syncBrokerHoldingsToWallet,
  } = useWallet();

  const isSw = language === 'sw';
  const [mode, setMode] = useState<'buy' | 'sell'>('buy');
  const [tokenId, setTokenId] = useState(buyModalTokenId || 'btc-bitcoin');
  const [fiatInput, setFiatInput] = useState('100');
  const [providerId, setProviderId] = useState<string>('safewallet_card');
  const [copiedDest, setCopiedDest] = useState(false);
  const [showQr, setShowQr] = useState(false);

  // SafeWallet USD Card state
  const [cardsLoading, setCardsLoading] = useState(false);
  const [safeCards, setSafeCards] = useState<VirtualCardRecord[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string>('');
  const [subscription, setSubscription] = useState<CardPlanSubscription | null>(null);
  const [brokerHoldings, setBrokerHoldings] = useState<BrokerCoinHolding[]>([]);
  const [baseFeePct, setBaseFeePct] = useState<number>(2.0);
  const [cardBusy, setCardBusy] = useState(false);
  const [cardError, setCardError] = useState<string | null>(null);
  const [lastReceipt, setLastReceipt] = useState<WalletTransaction | null>(null);

  const depositableTokens = useMemo(
    () => walletTokens.filter((t) => !t.marketOnly),
    [walletTokens]
  );

  const evmWalletAddress =
    activeWallet.addresses.arbitrum ||
    activeWallet.addresses.ethereum ||
    activeWallet.addresses.polygon ||
    '';

  useEffect(() => {
    if (buyModalOpen && buyModalTokenId) {
      const found = depositableTokens.find((t) => t.id === buyModalTokenId);
      setTokenId(found ? found.id : depositableTokens[0]?.id || 'btc-bitcoin');
      setShowQr(false);
      setCardError(null);
      setLastReceipt(null);
    }
  }, [buyModalOpen, buyModalTokenId, depositableTokens]);

  // Fetch user's SafeWallet USD Cards & broker holdings whenever BuySellModal opens
  useEffect(() => {
    if (!buyModalOpen || !evmWalletAddress) return;
    let cancelled = false;
    setCardsLoading(true);
    setCardError(null);

    getFirebaseAuthHeaders()
      .then((authHeaders) =>
        Promise.all([
          fetch(`/api/cards/list?walletAddress=${encodeURIComponent(evmWalletAddress)}`, {
            headers: authHeaders,
          }).then((r) => (r.ok ? r.json() : null)),
          fetch('/api/cards/config').then((r) => (r.ok ? r.json() : null)),
        ])
      )
      .then(([listJson, cfgJson]) => {
        if (cancelled) return;
        const native = ((listJson?.cards || []) as VirtualCardRecord[]).filter(
          (c) => c.issuingMode === 'safewallet_native'
        );
        setSafeCards(native);
        if (listJson?.subscription) {
          setSubscription(listJson.subscription as CardPlanSubscription);
        }
        const holdings = (listJson?.brokerHoldings || []) as BrokerCoinHolding[];
        setBrokerHoldings(holdings);
        if (holdings.length > 0) {
          syncBrokerHoldingsToWallet(holdings);
        }
        if (typeof cfgJson?.brokerFeePct === 'number') {
          setBaseFeePct(cfgJson.brokerFeePct);
        }
        if (native.length > 0) {
          const preferred =
            [...native].sort((a, b) => Number(b.balanceUsd) - Number(a.balanceUsd))[0] || native[0];
          setSelectedCardId((prev) =>
            prev && native.some((c) => c.id === prev) ? prev : preferred.id
          );
          if (preferred.balanceUsd >= 1) {
            setProviderId('safewallet_card');
          }
        } else {
          setSelectedCardId('');
        }
      })
      .catch(() => {
        // Keep external gateways available even if card fetch fails
      })
      .finally(() => {
        if (!cancelled) setCardsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [buyModalOpen, evmWalletAddress, syncBrokerHoldingsToWallet]);

  if (!buyModalOpen) return null;

  const token = depositableTokens.find((t) => t.id === tokenId) || depositableTokens[0];
  if (!token) return null;

  const net = NETWORKS[token.chainId];
  const rate = fxRates[currency] ?? FIAT_META[currency].defaultRate;
  const fiatAmount = parseFloat(fiatInput) || 0;
  const fiatUsd = rate > 0 ? fiatAmount / rate : 0;
  const spotPriceUsd =
    token.symbol === 'USDC' || token.symbol === 'USDT' ? 1.0 : token.priceUsd;
  const estAmount = spotPriceUsd > 0 ? fiatUsd / spotPriceUsd : 0;
  const destAddr = activeWallet.addresses[token.chainId] || '';
  const selectedGateway = FIAT_GATEWAYS.find((g) => g.id === providerId) || FIAT_GATEWAYS[0];
  const checkoutUrl = selectedGateway.buildUrl(mode, token.symbol, currency);

  // SafeWallet Card derived state
  const isSafeWalletCard = providerId === 'safewallet_card';
  const selectedCard =
    safeCards.find((c) => c.id === selectedCardId) || safeCards[0] || null;
  const activeTier = subscription?.tier || selectedCard?.planTier || 'starter';
  const activePlan = getCardPlanSpec(activeTier);

  const exactBrokerCoin = BROKER_BUYABLE_COINS.find((c) => c.tokenId === token.id) || null;
  const symbolBrokerCoin =
    !exactBrokerCoin
      ? BROKER_BUYABLE_COINS.find(
          (c) => c.symbol.toUpperCase() === token.symbol.toUpperCase()
        ) || null
      : null;

  const coinLockedForStarter =
    Boolean(exactBrokerCoin) &&
    !activePlan.allowAllCoins &&
    !STARTER_ALLOWED_COINS.includes(exactBrokerCoin!.tokenId);

  const buySpendUsd = Number(Math.max(0, fiatUsd).toFixed(2));
  const cardFeePct = computeTieredBrokerFeePct(buySpendUsd, baseFeePct, activeTier);
  const cardFeeUsd = Number(((buySpendUsd * cardFeePct) / 100).toFixed(2));
  const cardNetUsd = Number(Math.max(0, buySpendUsd - cardFeeUsd).toFixed(2));
  const cardEstBuyCoin = spotPriceUsd > 0 ? cardNetUsd / spotPriceUsd : 0;

  const matchingHolding = exactBrokerCoin
    ? brokerHoldings.find((h) => h.tokenId === exactBrokerCoin.tokenId) || null
    : null;
  const heldCoinQty = exactBrokerCoin
    ? matchingHolding?.amount ?? brokerBalances[exactBrokerCoin.tokenId] ?? 0
    : 0;
  const sellCoinQty =
    spotPriceUsd > 0 ? Number(Math.min(heldCoinQty, fiatUsd / spotPriceUsd).toFixed(8)) : 0;
  const sellGrossUsd = Number((sellCoinQty * spotPriceUsd).toFixed(2));
  const sellFeePct = computeTieredBrokerFeePct(sellGrossUsd, baseFeePct, activeTier);
  const sellFeeUsd = Number(((sellGrossUsd * sellFeePct) / 100).toFixed(2));
  const sellNetUsd = Number(Math.max(0, sellGrossUsd - sellFeeUsd).toFixed(2));

  const copyDepositAddress = async () => {
    if (!destAddr) return;
    const ok = await copyTextSafe(destAddr);
    if (ok) {
      setCopiedDest(true);
      pushToast(`Copied ${token.symbol} (${net.standard}) deposit address`);
      setTimeout(() => setCopiedDest(false), 1800);
    } else {
      pushToast('Clipboard blocked — select and copy address above', 'info');
    }
  };

  const handleSafeWalletCardTrade = async () => {
    if (!selectedCard || !exactBrokerCoin || !evmWalletAddress) return;
    setCardError(null);
    setLastReceipt(null);

    if (selectedCard.frozen) {
      setCardError(
        isSw
          ? 'Kadi yako imefungwa (Frozen). Ifungue kwenye tab ya Cards kwanza.'
          : 'Your SafeWallet Card is frozen. Unfreeze it in the Cards tab first.'
      );
      return;
    }

    if (mode === 'buy') {
      if (coinLockedForStarter) {
        setCardError(
          isSw
            ? `${exactBrokerCoin.symbol} inahitaji Pro VIP au Premium Black VIP.`
            : `${exactBrokerCoin.symbol} requires Pro VIP or Premium Black VIP.`
        );
        return;
      }
      if (buySpendUsd < 1) {
        setCardError(isSw ? 'Kiasi cha chini kununua ni $1.00 USD.' : 'Minimum buy amount is $1.00 USD.');
        return;
      }
      if (buySpendUsd > selectedCard.dailyLimitUsd) {
        setCardError(
          isSw
            ? `Kiasi ($${buySpendUsd.toFixed(2)}) kinazidi kikomo cha siku ($${selectedCard.dailyLimitUsd.toLocaleString()}).`
            : `Amount ($${buySpendUsd.toFixed(2)}) exceeds your card daily limit ($${selectedCard.dailyLimitUsd.toLocaleString()}).`
        );
        return;
      }
      if (selectedCard.balanceUsd + 0.0001 < buySpendUsd) {
        setCardError(
          isSw
            ? `Salio la SafeWallet Card ($${selectedCard.balanceUsd.toFixed(2)}) halitoshi.`
            : `Insufficient SafeWallet Card balance ($${selectedCard.balanceUsd.toFixed(2)} available).`
        );
        return;
      }

      setCardBusy(true);
      try {
        const linkedAddress = activeWallet.addresses[exactBrokerCoin.chainId] || evmWalletAddress;
        const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/cards/safewallet/buy-coin', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            walletAddress: evmWalletAddress,
            cardId: selectedCard.id,
            tokenId: exactBrokerCoin.tokenId,
            spendUsd: buySpendUsd,
            destinationAddress: linkedAddress,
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
          setCardError(json.error || 'SafeWallet Card purchase failed.');
          return;
        }

        if (json.card) {
          setSafeCards((prev) => prev.map((c) => (c.id === json.card!.id ? json.card! : c)));
        }
        if (json.brokerHoldings) {
          setBrokerHoldings(json.brokerHoldings);
        }

        const receiptTx = recordBrokerCoinTrade({
          side: 'buy',
          tokenId: json.trade.tokenId,
          tokenSymbol: json.trade.tokenSymbol,
          chainId: json.trade.chainId || exactBrokerCoin.chainId,
          coinAmount: json.trade.coinAmount,
          grossUsd: json.trade.grossUsd,
          brokerFeeUsd: json.trade.brokerFeeUsd,
          brokerFeePct: json.trade.brokerFeePct,
          cardLast4: json.trade.cardLast4,
          destinationAddress: json.trade.destinationAddress || linkedAddress,
          receiptRef: json.trade.receiptRef || json.trade.id,
          timestamp: json.trade.createdAt,
          updatedHoldings: json.brokerHoldings,
        });
        setLastReceipt(receiptTx);
        pushToast(
          isSw
            ? `+${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} imeingia kwenye wallet yako! Risiti iko tayari.`
            : `+${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} credited to your wallet! Receipt ready.`,
          'success'
        );
      } catch {
        setCardError(
          isSw ? 'Hitilafu ya mtandao wakati wa kununua kwa kadi.' : 'Network error completing SafeWallet Card purchase.'
        );
      } finally {
        setCardBusy(false);
      }
    } else {
      // SELL crypto from SafeWallet Broker holding back to SafeWallet USD Card
      if (heldCoinQty <= 0.00000001) {
        setCardError(
          isSw
            ? `Huna salio la ${exactBrokerCoin.symbol} kwenye SafeWallet Broker Vault la kuuza.`
            : `No ${exactBrokerCoin.symbol} balance in your SafeWallet Broker Vault to sell.`
        );
        return;
      }
      if (sellCoinQty <= 0 || sellGrossUsd < 0.5) {
        setCardError(
          isSw ? 'Kiasi cha chini kuuza ni thamani ya $0.50 USD.' : 'Minimum sell value is $0.50 USD.'
        );
        return;
      }

      setCardBusy(true);
      try {
        const linkedAddress = activeWallet.addresses[exactBrokerCoin.chainId] || evmWalletAddress;
        const authHeaders = await getFirebaseAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/cards/safewallet/sell-coin', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            walletAddress: evmWalletAddress,
            cardId: selectedCard.id,
            tokenId: exactBrokerCoin.tokenId,
            coinAmount: sellCoinQty,
            destinationAddress: linkedAddress,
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
          setCardError(json.error || 'SafeWallet Card sell failed.');
          return;
        }

        if (json.card) {
          setSafeCards((prev) => prev.map((c) => (c.id === json.card!.id ? json.card! : c)));
        }
        if (json.brokerHoldings) {
          setBrokerHoldings(json.brokerHoldings);
        }

        const receiptTx = recordBrokerCoinTrade({
          side: 'sell',
          tokenId: json.trade.tokenId,
          tokenSymbol: json.trade.tokenSymbol,
          chainId: json.trade.chainId || exactBrokerCoin.chainId,
          coinAmount: json.trade.coinAmount,
          grossUsd: json.trade.grossUsd,
          brokerFeeUsd: json.trade.brokerFeeUsd,
          brokerFeePct: json.trade.brokerFeePct,
          cardLast4: json.trade.cardLast4,
          destinationAddress: json.trade.destinationAddress || linkedAddress,
          receiptRef: json.trade.receiptRef || json.trade.id,
          timestamp: json.trade.createdAt,
          updatedHoldings: json.brokerHoldings,
        });
        setLastReceipt(receiptTx);
        pushToast(
          isSw
            ? `Umeuza ${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} → +$${json.trade.netUsd.toFixed(2)} USD kwenye kadi`
            : `Sold ${json.trade.coinAmount.toFixed(6)} ${json.trade.tokenSymbol} → +$${json.trade.netUsd.toFixed(2)} USD to card`,
          'success'
        );
      } catch {
        setCardError(
          isSw ? 'Hitilafu ya mtandao wakati wa kuuza kwenda kadi.' : 'Network error selling crypto to SafeWallet Card.'
        );
      } finally {
        setCardBusy(false);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-[#0D0B17] rounded-t-2xl sm:rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
            {(['buy', 'sell'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setCardError(null);
                  setLastReceipt(null);
                }}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  mode === m
                    ? 'bg-white dark:bg-[#211B36] text-[#18122B] dark:text-amber-200 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                {m} Crypto
              </button>
            ))}
          </div>
          <button
            onClick={closeBuyModal}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-amber-500/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              Asset & Network
            </label>
            <select
              value={token.id}
              onChange={(e) => {
                setTokenId(e.target.value);
                setCardError(null);
                setLastReceipt(null);
              }}
              className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm font-medium text-[#18122B] dark:text-white focus:outline-none"
            >
              {depositableTokens.map((t) => {
                const isCardReady = BROKER_BUYABLE_COINS.some((c) => c.tokenId === t.id);
                return (
                  <option key={t.id} value={t.id}>
                    {t.symbol} — {t.name} ({NETWORKS[t.chainId].standard})
                    {isCardReady ? ' · SafeWallet Card' : ''}
                  </option>
                );
              })}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Amount ({currency})
              </label>
              {isSafeWalletCard && mode === 'buy' && selectedCard && (
                <div className="flex items-center gap-1">
                  {[25, 100, 500].map((usdPreset) => (
                    <button
                      key={usdPreset}
                      type="button"
                      onClick={() => {
                        const val = Number((usdPreset * rate).toFixed(currency === 'TZS' || currency === 'NGN' ? 0 : 2));
                        setFiatInput(String(val));
                        setCardError(null);
                      }}
                      className="px-2 py-0.5 rounded-md bg-[#F5F1E8] dark:bg-[#151123] text-[10px] font-semibold text-[#18122B] dark:text-amber-200 hover:bg-amber-500/20 tabular-nums"
                    >
                      ${usdPreset}
                    </button>
                  ))}
                </div>
              )}
              {isSafeWalletCard && mode === 'sell' && heldCoinQty > 0 && spotPriceUsd > 0 && (
                <div className="flex items-center gap-1">
                  {[0.25, 0.5, 1].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        const usdVal = heldCoinQty * pct * spotPriceUsd;
                        const val = Number((usdVal * rate).toFixed(currency === 'TZS' || currency === 'NGN' ? 0 : 2));
                        setFiatInput(String(val));
                        setCardError(null);
                      }}
                      className="px-2 py-0.5 rounded-md bg-[#F5F1E8] dark:bg-[#151123] text-[10px] font-semibold text-[#18122B] dark:text-amber-200 hover:bg-amber-500/20 tabular-nums"
                    >
                      {Math.round(pct * 100)}%
                    </button>
                  ))}
                </div>
              )}
            </div>
            <input
              type="number"
              min="1"
              step="any"
              value={fiatInput}
              onChange={(e) => {
                setFiatInput(e.target.value);
                setCardError(null);
              }}
              className="w-full h-12 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-lg font-bold tabular-nums text-[#18122B] dark:text-amber-100 focus:outline-none"
            />
            <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                {isSafeWalletCard && mode === 'buy'
                  ? `Net ≈ ${cardEstBuyCoin.toFixed(6)} ${token.symbol}`
                  : `Live Spot ≈ ${estAmount.toFixed(6)} ${token.symbol}`}
              </span>
              {currency !== 'USD' && <span>≈ ${fiatUsd.toFixed(2)} USD</span>}
            </div>
          </div>

          {/* PAYMENT METHOD SELECTOR: SafeWallet Card (Instant Native) + Verified External Fiat Gateways */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              {isSw ? 'Njia ya Malipo (Payment Method)' : 'Payment Method'}
            </label>

            {/* Featured Native SafeWallet Card Option */}
            <button
              type="button"
              onClick={() => {
                setProviderId('safewallet_card');
                setCardError(null);
              }}
              className={`w-full p-3 rounded-xl border text-left transition-colors flex items-center justify-between gap-3 ${
                isSafeWalletCard
                  ? 'border-amber-500 bg-amber-500/12'
                  : 'border-amber-900/15 dark:border-amber-400/20 hover:border-amber-500/50 bg-[#FAF8F4] dark:bg-[#141122]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#18122B] dark:bg-amber-400/15 text-amber-300 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#18122B] dark:text-amber-100 flex items-center gap-1.5">
                    <span>SafeWallet Card</span>
                    <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      · {isSw ? 'Papohapo' : 'Instant'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {cardsLoading
                      ? isSw
                        ? 'Inapakia kadi...'
                        : 'Loading card...'
                      : selectedCard
                      ? `SW88 •••• ${selectedCard.last4} · Bal $${selectedCard.balanceUsd.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}`
                      : isSw
                      ? 'Tengeneza kadi ya bure ya SafeWallet USD (SW88)'
                      : 'Create a free SafeWallet USD Card (SW88)'}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                  {activePlan.standardFeePct}%+ Fee
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {activePlan.name}
                </div>
              </div>
            </button>

            {/* Verified External Public Fiat Gateways */}
            <div className="grid grid-cols-2 gap-2">
              {FIAT_GATEWAYS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setProviderId(g.id);
                    setCardError(null);
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                    providerId === g.id
                      ? 'border-amber-500 bg-amber-500/12'
                      : 'border-amber-900/12 dark:border-white/10 hover:border-amber-500/40'
                  }`}
                >
                  <div className="text-xs font-bold text-[#18122B] dark:text-amber-100">{g.name}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                    {g.subtitle}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {isSafeWalletCard ? (
            <div className="space-y-3">
              {cardsLoading ? (
                <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 p-4 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
                  <span>{isSw ? 'Inasoma kadi zako za SafeWallet...' : 'Loading your SafeWallet cards...'}</span>
                </div>
              ) : safeCards.length === 0 ? (
                <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/15 dark:border-amber-400/20 p-4 space-y-3">
                  <div className="text-xs font-bold text-[#18122B] dark:text-amber-100">
                    {isSw ? 'Huna SafeWallet Card Bado' : 'No SafeWallet Card Yet'}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {isSw
                      ? 'Tengeneza SafeWallet USD Card (SW88) bure kwenye tab ya Cards, weka salio la USD, kisha nunua na kuuza coin papohapo hapa.'
                      : 'Create a free SafeWallet USD Card (SW88) in the Cards tab, load USD, then buy and sell crypto instantly right here.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      closeBuyModal();
                      setActiveTab('cards');
                    }}
                    className="w-full h-11 rounded-xl royal-gold-cta font-bold text-xs inline-flex items-center justify-center gap-2"
                  >
                    <CreditCard className="w-4 h-4" />
                    <span>{isSw ? 'Fungua SafeWallet Cards' : 'Open SafeWallet Cards'}</span>
                  </button>
                </div>
              ) : (
                <>
                  {safeCards.length > 1 && (
                    <div>
                      <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                        {isSw ? 'Chagua Kadi ya SafeWallet' : 'Select SafeWallet Card'}
                      </label>
                      <select
                        value={selectedCard?.id || ''}
                        onChange={(e) => {
                          setSelectedCardId(e.target.value);
                          setCardError(null);
                        }}
                        className="w-full h-10 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-xs font-semibold text-[#18122B] dark:text-white focus:outline-none tabular-nums"
                      >
                        {safeCards.map((c) => (
                          <option key={c.id} value={c.id}>
                            SW88 •••• {c.last4} — ${c.balanceUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                            {c.frozen ? ' (Frozen)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {!exactBrokerCoin ? (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 space-y-2.5 text-xs">
                      <p className="text-amber-900 dark:text-amber-200 leading-relaxed">
                        {symbolBrokerCoin
                          ? isSw
                            ? `SafeWallet Card inasapoti ${symbolBrokerCoin.symbol} kwenye mtandao wa ${symbolBrokerCoin.networkLabel}. Badilisha mtandao huo ili kununua papohapo.`
                            : `SafeWallet Card settles ${symbolBrokerCoin.symbol} on ${symbolBrokerCoin.networkLabel}. Switch to that network for instant card settlement.`
                          : isSw
                          ? `${token.symbol} haipo kwenye orodha ya coin 18 za SafeWallet Card. Chagua BTC, ETH, SOL, BNB, USDC, USDT n.k., au tumia gateway ya nje.`
                          : `${token.symbol} is not in the 18 SafeWallet Card instant coins. Pick BTC, ETH, SOL, BNB, USDC, USDT, etc., or use an external gateway.`}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setTokenId(symbolBrokerCoin ? symbolBrokerCoin.tokenId : 'btc-bitcoin');
                          setCardError(null);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#18122B] dark:bg-amber-400/20 text-amber-200 font-semibold text-[11px]"
                      >
                        {symbolBrokerCoin
                          ? isSw
                            ? `Tumia ${symbolBrokerCoin.symbol} (${symbolBrokerCoin.networkLabel})`
                            : `Switch to ${symbolBrokerCoin.symbol} (${symbolBrokerCoin.networkLabel})`
                          : isSw
                          ? 'Chagua Bitcoin (BTC)'
                          : 'Switch to Bitcoin (BTC)'}
                      </button>
                    </div>
                  ) : coinLockedForStarter && mode === 'buy' ? (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 space-y-2.5 text-xs">
                      <p className="text-amber-900 dark:text-amber-200">
                        {isSw
                          ? `${exactBrokerCoin.symbol} inahitaji Pro VIP au Premium Black VIP. Starter ya bure inasapoti BTC, ETH, SOL, BNB, USDC na USDT.`
                          : `${exactBrokerCoin.symbol} requires Pro VIP or Premium Black VIP. Free Starter supports BTC, ETH, SOL, BNB, USDC & USDT.`}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          closeBuyModal();
                          setActiveTab('cards');
                        }}
                        className="px-3 py-1.5 rounded-lg royal-gold-cta font-bold text-[11px]"
                      >
                        {isSw ? 'Boresha kwenda VIP' : 'Upgrade to VIP'}
                      </button>
                    </div>
                  ) : (
                    <>
                      {/* Live SafeWallet Card Order Summary */}
                      <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/18 divide-y divide-amber-900/8 dark:divide-white/8 text-xs tabular-nums">
                        <div className="px-3.5 py-2.5 flex justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            {mode === 'buy'
                              ? isSw
                                ? 'Salio la Kadi'
                                : 'Card Balance'
                              : isSw
                              ? `Salio la ${token.symbol} (Vault)`
                              : `${token.symbol} Broker Holding`}
                          </span>
                          <span className="font-bold text-[#18122B] dark:text-amber-100">
                            {mode === 'buy'
                              ? `$${selectedCard?.balanceUsd.toLocaleString('en-US', {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })} USD`
                              : `${formatTokenAmount(heldCoinQty)} ${token.symbol}`}
                          </span>
                        </div>

                        <div className="px-3.5 py-2.5 flex justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            {isSw ? 'Anwani Iliyounganishwa' : 'Linked Real Address'}
                          </span>
                          <span className="font-mono text-[#18122B] dark:text-white">
                            {destAddr ? shortenAddress(destAddr, 7, 5) : shortenAddress(evmWalletAddress, 7, 5)}
                          </span>
                        </div>

                        <div className="px-3.5 py-2.5 flex justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            Broker Fee ({mode === 'buy' ? cardFeePct : sellFeePct}%)
                          </span>
                          <span className="font-semibold text-[#18122B] dark:text-white">
                            ${(mode === 'buy' ? cardFeeUsd : sellFeeUsd).toFixed(2)} USD
                          </span>
                        </div>

                        <div className="px-3.5 py-2.5 flex justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">
                            {mode === 'buy'
                              ? isSw
                                ? 'Utapokea'
                                : 'You Receive'
                              : isSw
                              ? 'Itaingia Kwenye Kadi'
                              : 'Credited to Card'}
                          </span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            {mode === 'buy'
                              ? `+${cardEstBuyCoin.toFixed(6)} ${token.symbol}`
                              : `+$${sellNetUsd.toFixed(2)} USD`}
                          </span>
                        </div>
                      </div>

                      {cardError && (
                        <div className="rounded-xl bg-rose-500/10 border border-rose-500/20 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
                          {cardError}
                        </div>
                      )}

                      {lastReceipt && (
                        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                              <ShieldCheck className="w-4 h-4 shrink-0" />
                              <span>
                                {mode === 'buy'
                                  ? isSw
                                    ? 'Imenunuliwa & Salio Limesoma!'
                                    : 'Purchased & Balance Credited!'
                                  : isSw
                                  ? 'Imeuzwa & USD Imeingia!'
                                  : 'Sold & USD Credited!'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 truncate tabular-nums">
                              {lastReceipt.amount} {lastReceipt.tokenSymbol} · Ref {shortenAddress(lastReceipt.txHash, 6, 4)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTx(lastReceipt);
                              closeBuyModal();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                          >
                            <Receipt className="w-3.5 h-3.5" />
                            <span>{isSw ? 'Risiti' : 'Receipt'}</span>
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={
                          cardBusy ||
                          !selectedCard ||
                          (mode === 'buy'
                            ? buySpendUsd < 1 || selectedCard.balanceUsd + 0.0001 < buySpendUsd
                            : heldCoinQty <= 0 || sellGrossUsd < 0.5)
                        }
                        onClick={handleSafeWalletCardTrade}
                        className="w-full h-12 rounded-xl royal-gold-cta font-bold text-sm inline-flex items-center justify-center gap-2 disabled:opacity-45"
                      >
                        {cardBusy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CreditCard className="w-4 h-4" />
                        )}
                        <span>
                          {cardBusy
                            ? isSw
                              ? 'Inachakata Muamala...'
                              : 'Processing Instant Settlement...'
                            : mode === 'buy'
                            ? isSw
                              ? `Nunua ${token.symbol} kwa SafeWallet Card`
                              : `Buy ${token.symbol} with SafeWallet Card`
                            : isSw
                            ? `Uza ${token.symbol} kwenda SafeWallet Card`
                            : `Sell ${token.symbol} to SafeWallet Card`}
                        </span>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              {destAddr ? (
                <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/15 dark:border-amber-400/18 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#18122B] dark:text-amber-200">
                      {mode === 'buy'
                        ? `Your ${net.standard} Deposit Address`
                        : `Your ${net.name} Wallet Balance`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowQr(!showQr)}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-[#0D0B17] border border-amber-900/15 dark:border-amber-400/20 text-[11px] font-semibold text-[#18122B] dark:text-amber-200 inline-flex items-center gap-1"
                      >
                        <QrCode className="w-3 h-3" />
                        <span>{showQr ? 'Hide QR' : 'QR'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={copyDepositAddress}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        {copiedDest ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedDest ? 'Copied' : 'Copy Address'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] font-mono break-all text-slate-600 dark:text-amber-100/80 select-all">
                    {destAddr}
                  </div>
                  {showQr && (
                    <div className="flex justify-center pt-1">
                      <QrCodeSvg value={destAddr} size={140} />
                    </div>
                  )}
                  {mode === 'buy' && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Copy this {net.standard} address before continuing, then paste it as the withdrawal/receiving wallet at checkout so your balance syncs automatically.
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 text-xs text-amber-800 dark:text-amber-200">
                  No local {net.name} address configured in this wallet. Switch to a Multi-Coin BIP39 wallet to receive {token.symbol}.
                </div>
              )}

              <a
                href={checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={async () => {
                  if (mode === 'buy' && destAddr) {
                    const ok = await copyTextSafe(destAddr);
                    pushToast(
                      ok
                        ? `Copied ${token.symbol} address & opening ${selectedGateway.name}`
                        : `Opening ${selectedGateway.name}`,
                      'info'
                    );
                  }
                }}
                className="w-full h-12 rounded-xl royal-gold-cta font-bold text-sm inline-flex items-center justify-center gap-2"
              >
                <span>
                  {mode === 'buy' ? 'Buy' : 'Sell'} {token.symbol} on {selectedGateway.name}
                </span>
                <ExternalLink className="w-4 h-4" />
              </a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function TxReceiptModal() {
  const { selectedTx, setSelectedTx, currency, fxRates, pushToast } = useWallet();
  const [copiedHash, setCopiedHash] = useState(false);

  if (!selectedTx) return null;
  const net = NETWORKS[selectedTx.chainId];
  const isCardBrokerReceipt =
    selectedTx.txHash.startsWith('swrcpt_') ||
    selectedTx.txHash.startsWith('swbuy_') ||
    selectedTx.txHash.startsWith('swsell_');

  const realLinkedAddress =
    selectedTx.type === 'sell' ? selectedTx.fromAddress : selectedTx.toAddress;

  const explorerAddressUrl =
    selectedTx.chainId === 'bitcoin'
      ? `https://mempool.space/address/${realLinkedAddress}`
      : selectedTx.chainId === 'ethereum'
      ? `https://etherscan.io/address/${realLinkedAddress}`
      : selectedTx.chainId === 'bsc'
      ? `https://bscscan.com/address/${realLinkedAddress}`
      : selectedTx.chainId === 'polygon'
      ? `https://polygonscan.com/address/${realLinkedAddress}`
      : selectedTx.chainId === 'arbitrum'
      ? `https://arbiscan.io/address/${realLinkedAddress}`
      : selectedTx.chainId === 'tron'
      ? `https://tronscan.org/#/address/${realLinkedAddress}`
      : selectedTx.chainId === 'solana'
      ? `https://solscan.io/account/${realLinkedAddress}`
      : selectedTx.chainId === 'ton'
      ? `https://tonviewer.com/${realLinkedAddress}`
      : selectedTx.chainId === 'xrp'
      ? `https://xrpscan.com/account/${realLinkedAddress}`
      : selectedTx.chainId === 'dogecoin'
      ? `https://dogechain.info/address/${realLinkedAddress}`
      : `https://snowtrace.io/address/${realLinkedAddress}`;

  const explorerUrl = isCardBrokerReceipt
    ? explorerAddressUrl
    : selectedTx.chainId === 'bitcoin'
    ? `https://mempool.space/tx/${selectedTx.txHash}`
    : selectedTx.chainId === 'ethereum'
    ? `https://etherscan.io/tx/${selectedTx.txHash}`
    : selectedTx.chainId === 'bsc'
    ? `https://bscscan.com/tx/${selectedTx.txHash}`
    : selectedTx.chainId === 'polygon'
    ? `https://polygonscan.com/tx/${selectedTx.txHash}`
    : selectedTx.chainId === 'arbitrum'
    ? `https://arbiscan.io/tx/${selectedTx.txHash}`
    : selectedTx.chainId === 'tron'
    ? `https://tronscan.org/#/transaction/${selectedTx.txHash}`
    : selectedTx.chainId === 'solana'
    ? `https://solscan.io/tx/${selectedTx.txHash}`
    : selectedTx.chainId === 'ton'
    ? `https://tonviewer.com/transaction/${selectedTx.txHash}`
    : selectedTx.chainId === 'xrp'
    ? `https://xrpscan.com/tx/${selectedTx.txHash}`
    : selectedTx.chainId === 'dogecoin'
    ? `https://dogechain.info/tx/${selectedTx.txHash}`
    : `https://snowtrace.io/tx/${selectedTx.txHash}`;

  const formatParty = (val: string) =>
    val.startsWith('SafeWallet') ? val : shortenAddress(val, 7, 5);

  const copyHash = async () => {
    const ok = await copyTextSafe(selectedTx.txHash);
    if (ok) {
      setCopiedHash(true);
      pushToast(isCardBrokerReceipt ? 'Receipt reference copied' : 'Transaction hash copied');
      setTimeout(() => setCopiedHash(false), 1600);
    } else {
      pushToast('Clipboard blocked — select and copy hash manually', 'info');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-white dark:bg-[#0D0B17] rounded-t-2xl sm:rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card overflow-hidden">
        <div className="px-5 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#18122B] dark:text-amber-100 capitalize">
              {isCardBrokerReceipt
                ? selectedTx.type === 'buy'
                  ? 'SafeWallet Card Buy Receipt'
                  : 'SafeWallet Card Sell Receipt'
                : `${selectedTx.type} Receipt`}
            </h2>
            {isCardBrokerReceipt && (
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                Instant SafeWallet Broker Settlement
              </div>
            )}
          </div>
          <button
            onClick={() => setSelectedTx(null)}
            aria-label="Close"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-amber-500/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          <div className="text-center">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              <span className="capitalize">{selectedTx.status}</span>
            </div>
            <div className="mt-2 font-display text-3xl font-bold royal-text-gold tabular-nums">
              {selectedTx.type === 'buy' || selectedTx.type === 'receive' ? '+' : ''}
              {selectedTx.amount} {selectedTx.tokenSymbol}
            </div>
            <div className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {formatFiat(selectedTx.fiatValueUsd, currency, false, fxRates)}
            </div>
          </div>

          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 divide-y divide-amber-900/8 dark:divide-white/8 text-xs sm:text-sm">
            <div className="px-4 py-3 flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Date</span>
              <span className="font-medium text-[#18122B] dark:text-white">
                {new Date(selectedTx.timestamp).toLocaleString()}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Network</span>
              <span className="font-medium text-[#18122B] dark:text-white">{net.name}</span>
            </div>
            <div className="px-4 py-3 flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">From</span>
              <span className="font-mono text-[#18122B] dark:text-white text-right">
                {formatParty(selectedTx.fromAddress)}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">To</span>
              <span className="font-mono text-[#18122B] dark:text-white text-right">
                {formatParty(selectedTx.toAddress)}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                {isCardBrokerReceipt ? 'Broker Fee' : 'Network Fee'}
              </span>
              <span className="font-medium tabular-nums text-[#18122B] dark:text-white">
                {selectedTx.feeSymbol === 'USD'
                  ? `$${selectedTx.feeAmount.toFixed(2)} USD`
                  : `${selectedTx.feeAmount} ${selectedTx.feeSymbol}`}
              </span>
            </div>
            {!isCardBrokerReceipt && (
              <div className="px-4 py-3 flex justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">Block</span>
                <span className="font-mono text-[#18122B] dark:text-white">#{selectedTx.blockNumber}</span>
              </div>
            )}
            <div className="px-4 py-3 flex justify-between items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400">
                {isCardBrokerReceipt ? 'Receipt Ref' : 'Tx Hash'}
              </span>
              <button
                onClick={copyHash}
                className="inline-flex items-center gap-1.5 font-mono text-amber-700 dark:text-amber-300"
              >
                <span>{shortenAddress(selectedTx.txHash, 8, 6)}</span>
                {copiedHash ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
            {selectedTx.note && (
              <div className="px-4 py-3 space-y-1">
                <div className="text-slate-500 dark:text-slate-400 text-[11px]">Details</div>
                <div className="text-xs text-[#18122B] dark:text-slate-200 leading-relaxed">
                  {selectedTx.note}
                </div>
              </div>
            )}
          </div>

          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full h-11 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-sm font-semibold text-[#18122B] dark:text-amber-200 inline-flex items-center justify-center gap-2"
          >
            <ExternalLink className="w-4 h-4" />
            <span>
              {isCardBrokerReceipt
                ? `View Linked Address on ${net.explorerName}`
                : `View on ${net.explorerName}`}
            </span>
          </a>
        </div>
      </div>
    </div>
  );
}

export function NftDetailModal({
  nft,
  onClose,
}: {
  nft: NftCollectible | null;
  onClose: () => void;
}) {
  if (!nft) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#0D0B17] rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card p-5">
        <div className="flex justify-between items-center">
          <h3 className="font-display text-lg font-bold">{nft.name}</h3>
          <button onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
