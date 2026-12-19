import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DAPPS_DIRECTORY,
  INITIAL_CONTACTS,
  INITIAL_TOKENS,
  NETWORKS,
} from '../catalog/seedWallet';
import {
  AppLanguage,
  AppTheme,
  ChainId,
  ContactEntry,
  FiatCurrency,
  MainTab,
  NftCollectible,
  PriceAlert,
  StakingPosition,
  TokenApproval,
  TokenAsset,
  WalletAccount,
  WalletConnectSession,
  WalletNotification,
  WalletTransaction,
} from '../types/wallet';
import {
  buildAndSignBitcoinTx,
  buildAndSignSolanaTransfer,
  deriveAddressesFromMnemonic,
  deriveAddressesFromPrivateKey,
  deriveWatchOnlyAddresses,
  encodeErc20Transfer,
  generateMnemonic,
  getSignerWallet,
  signTronTxId,
} from '../utils/cryptoEngine';
import {
  executeDcaScheduleHeadless,
  isScheduleInFlight,
  readDcaSchedules,
} from '../utils/autoSwapRunner';
import {
  initSoundUnlockListeners,
  isSoundNotificationsEnabled,
  playNotificationSound,
  setSoundNotificationsEnabled,
  type NotificationSoundTone,
} from '../utils/soundFx';
import {
  approveWcProposal,
  approveWcSessionAuthenticate,
  CAIP2_TO_CHAIN,
  disconnectAllWcSessions,
  disconnectWcSessionTopic,
  ensureWcRelayConnected,
  executeWcSessionRequest,
  getLoadedWalletKit,
  getNormalizedPendingProposals,
  handleAutoWcSessionRequest,
  initWalletKitClient,
  pairWalletConnectUri as wcPairUri,
  rejectWcProposal,
  rejectWcSessionAuthenticate,
  respondWcError,
  respondWcSuccess,
  WcProposal,
  WcSessionAuth,
  WcSessionRequest,
} from '../utils/walletConnectService';
import { ethers } from 'ethers';
import type { User } from 'firebase/auth';
import {
  auth,
  CloudVaultWalletEntry,
  deletePermanentCloudVault,
  getFirebaseAuthHeaders,
  loadPermanentCloudVault,
  onAuthStateChanged,
  PersistedCloudVaultData,
  savePermanentCloudVault,
  signInWithGoogleCloud,
} from '../lib/firebase';

const STORAGE_KEY = 'safewallet_live_state_v2';
const LEGACY_WALLET_STORAGE_KEY = 'trust_wallet_live_state_v2';
const LEGACY_BROKER_BALANCES_KEY = 'safewallet_broker_balances_v1';
const BROKER_BALANCES_STORAGE_KEY = 'safewallet_broker_balances_v2';
const SYSTEM_AUTO_SYNC_INTERVAL_MS = 3 * 60 * 60 * 1000; // Every 3 hours

function loadStoredBrokerBalances(): Record<string, Record<string, number>> {
  try {
    // STRICT REAL-ONCHAIN-ONLY POLICY: Purge all unbacked virtual broker ledger caches
    localStorage.removeItem(LEGACY_BROKER_BALANCES_KEY);
    localStorage.removeItem(BROKER_BALANCES_STORAGE_KEY);
  } catch {
    // ignore
  }
  return {};
}

interface PersistedState {
  wallets: Array<WalletAccount & { privateKey?: string }>;
  activeWalletId: string;
  tokens: TokenAsset[];
  transactions: WalletTransaction[];
  nfts: NftCollectible[];
  stakes: StakingPosition[];
  approvals: TokenApproval[];
  contacts: ContactEntry[];
  wcSessions: WalletConnectSession[];
  notifications: WalletNotification[];
  priceAlerts: PriceAlert[];
  currency: FiatCurrency;
  theme: AppTheme;
  language: AppLanguage;
  hideBalance: boolean;
  liveTicker: boolean;
  pinCode: string | null;
  biometricsEnabled: boolean;
  autoLockMinutes: number;
  txSigningEnabled: boolean;
  dappHistory: string[];
}

function createFreshDefaultWallet(): WalletAccount & { privateKey?: string } {
  const mnemonic = generateMnemonic(12);
  return {
    id: `wallet-${Date.now()}`,
    name: 'Main Wallet 1',
    type: 'mnemonic',
    mnemonic,
    createdAt: Date.now(),
    backedUp: false,
    addresses: deriveAddressesFromMnemonic(mnemonic),
    balances: {},
  };
}

function getInitialState(): PersistedState {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_WALLET_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (parsed.wallets && parsed.wallets.length > 0 && parsed.tokens && parsed.tokens.length > 0) {
        const upgradedWallets = parsed.wallets.map((w) => {
          if (w.type === 'mnemonic' && w.mnemonic) {
            try {
              return { ...w, addresses: deriveAddressesFromMnemonic(w.mnemonic) };
            } catch {
              return w;
            }
          }
          return w;
        });
        const existingIds = new Set(parsed.tokens.map((t) => t.id));
        const mergedTokens = [
          ...parsed.tokens,
          ...INITIAL_TOKENS.filter((t) => !existingIds.has(t.id)),
        ];
        return {
          wallets: upgradedWallets,
          activeWalletId: parsed.activeWalletId || upgradedWallets[0].id,
          tokens: mergedTokens,
          transactions: parsed.transactions || [],
          nfts: parsed.nfts || [],
          stakes: parsed.stakes || [],
          approvals: parsed.approvals || [],
          contacts: parsed.contacts || INITIAL_CONTACTS,
          wcSessions: parsed.wcSessions || [],
          notifications: parsed.notifications || [],
          priceAlerts: parsed.priceAlerts || [],
          currency: parsed.currency || 'USD',
          theme: parsed.theme || 'dark',
          language: parsed.language || 'en',
          hideBalance: parsed.hideBalance ?? false,
          liveTicker: parsed.liveTicker ?? true,
          pinCode: parsed.pinCode ?? null,
          biometricsEnabled: parsed.biometricsEnabled ?? true,
          autoLockMinutes: parsed.autoLockMinutes ?? 5,
          txSigningEnabled: parsed.txSigningEnabled ?? true,
          dappHistory: parsed.dappHistory || [],
        };
      }
    }
  } catch {
    // Fallback to clean state
  }

  const freshWallet = createFreshDefaultWallet();
  return {
    wallets: [freshWallet],
    activeWalletId: freshWallet.id,
    tokens: INITIAL_TOKENS,
    transactions: [],
    nfts: [],
    stakes: [],
    approvals: [],
    contacts: INITIAL_CONTACTS,
    wcSessions: [],
    notifications: [],
    priceAlerts: [],
    currency: 'USD',
    theme: 'dark',
    language: 'en',
    hideBalance: false,
    liveTicker: true,
    pinCode: null,
    biometricsEnabled: true,
    autoLockMinutes: 5,
    txSigningEnabled: true,
    dappHistory: [],
  };
}

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'info' | 'error';
}

export type StoredWallet = WalletAccount & { privateKey?: string };

interface WalletContextValue {
  activeTab: MainTab;
  setActiveTab: (tab: MainTab) => void;
  wallets: StoredWallet[];
  activeWallet: StoredWallet;
  tokens: TokenAsset[];
  walletTokens: TokenAsset[];
  brokerBalances: Record<string, number>;
  totalBalanceUsd: number;
  portfolioChange24hUsd: number;
  portfolioChange24hPct: number;
  transactions: WalletTransaction[];
  walletTransactions: WalletTransaction[];
  nfts: NftCollectible[];
  walletNfts: NftCollectible[];
  stakes: StakingPosition[];
  walletStakes: StakingPosition[];
  approvals: TokenApproval[];
  contacts: ContactEntry[];
  wcSessions: WalletConnectSession[];
  notifications: WalletNotification[];
  priceAlerts: PriceAlert[];
  currency: FiatCurrency;
  theme: AppTheme;
  language: AppLanguage;
  hideBalance: boolean;
  liveTicker: boolean;
  pinCode: string | null;
  isLocked: boolean;
  biometricsEnabled: boolean;
  autoLockMinutes: number;
  txSigningEnabled: boolean;
  dappHistory: string[];
  toasts: ToastMessage[];
  pushToast: (text: string, tone?: 'success' | 'info' | 'error') => void;
  dismissToast: (id: string) => void;
  soundEnabled: boolean;
  toggleSound: () => void;
  // Live sync metadata
  isSyncing: boolean;
  lastSyncedAt: number | null;
  marketSource: string | null;
  marketError: string | null;
  fxRates: Record<string, number>;
  blockHeights: Record<string, number>;
  gasPricesGwei: Record<string, number>;
  chainStatus: Record<string, { ok: boolean; error?: string }>;
  refreshLive: () => Promise<void>;
  // Navigation / Modal triggers
  selectedTokenId: string | null;
  setSelectedTokenId: (id: string | null) => void;
  sendModalTokenId: string | null;
  openSendModal: (tokenId?: string) => void;
  closeSendModal: () => void;
  receiveModalTokenId: string | null;
  openReceiveModal: (tokenId?: string) => void;
  closeReceiveModal: () => void;
  buyModalOpen: boolean;
  buyModalTokenId: string | null;
  openBuyModal: (tokenId?: string) => void;
  closeBuyModal: () => void;
  selectedTx: WalletTransaction | null;
  setSelectedTx: (tx: WalletTransaction | null) => void;
  tradeFocusTokenId: string | null;
  openTradeTerminal: (tokenId?: string) => void;
  updateTxStatus: (txHash: string, status: 'confirmed' | 'failed', blockNumber?: number) => void;
  revokeErc20Allowance: (params: {
    chainId: ChainId;
    token: TokenAsset;
    spenderAddress: string;
  }) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
  // Actions
  setCurrency: (c: FiatCurrency) => void;
  setTheme: (t: AppTheme) => void;
  toggleTheme: () => void;
  setLanguage: (l: AppLanguage) => void;
  toggleHideBalance: () => void;
  toggleLiveTicker: () => void;
  toggleTokenEnabled: (tokenId: string) => void;
  addCustomToken: (params: {
    chainId: ChainId;
    contractAddress: string;
    name: string;
    symbol: string;
    decimals: number;
    priceUsd?: number;
    change24h?: number;
    coingeckoId?: string;
    imageUrl?: string;
  }) => string;
  addGlobalCoin: (
    coingeckoId: string,
    preferredChainId?: ChainId
  ) => Promise<{ ok: boolean; token?: TokenAsset; error?: string }>;
  sendCrypto: (params: {
    tokenId: string;
    toAddress: string;
    amount: number;
    note?: string;
  }) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
  signWalletMessage: (message: string) => Promise<{ ok: boolean; signature?: string; error?: string }>;
  switchWallet: (walletId: string) => void;
  createWallet: (name: string, mnemonic?: string) => StoredWallet;
  importWallet: (params: {
    name: string;
    type: 'mnemonic' | 'privateKey' | 'watchOnly';
    secret: string;
  }) => StoredWallet;
  renameWallet: (walletId: string, name: string) => void;
  markWalletBackedUp: (walletId: string) => void;
  deleteWallet: (walletId: string) => void;
  addContact: (entry: Omit<ContactEntry, 'id'>) => void;
  deleteContact: (id: string) => void;
  togglePriceAlert: (tokenId: string) => void;
  markAllNotificationsRead: () => void;
  connectWalletConnect: (dappName: string, dappUrl: string, chainId: ChainId) => void;
  disconnectWalletConnect: (sessionId: string) => void;
  disconnectAllWalletConnect: () => Promise<void>;
  wcConfigured: boolean;
  wcReady: boolean;
  wcRelayConnected: boolean;
  wcInitError: string | null;
  zeroXConfigured: boolean;
  lifiConfigured: boolean;
  pendingWcProposal: WcProposal | null;
  pendingWcAuth: WcSessionAuth | null;
  pendingWcRequest: WcSessionRequest | null;
  pairWalletConnectUri: (uri: string) => Promise<{ ok: boolean; error?: string }>;
  reconnectWcRelay: () => Promise<boolean>;
  approvePendingWcProposal: () => Promise<void>;
  rejectPendingWcProposal: () => Promise<void>;
  approvePendingWcAuth: () => Promise<void>;
  rejectPendingWcAuth: () => Promise<void>;
  approvePendingWcRequest: () => Promise<void>;
  rejectPendingWcRequest: () => Promise<void>;
  executeEvmDexTx: (params: {
    chainId: ChainId;
    fromToken: TokenAsset;
    toToken: TokenAsset;
    amountIn: number;
    amountInWei: string;
    expectedOut: number;
    allowanceTarget?: string | null;
    txData: {
      to: string;
      data: string;
      value?: string;
      gas?: string;
      gasLimit?: string;
      gasPrice?: string;
    };
    providerLabel: string;
    isBridge?: boolean;
  }) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
  executeGtradeForexTx: (params:
    | {
        action: 'open';
        chainId: 'arbitrum' | 'polygon';
        pairIndex: number;
        pairSymbol: string;
        long: boolean;
        collateralUsdc: number;
        leverage: number;
        openPrice: number;
        takeProfitPrice: number | null;
        stopLossPrice: number | null;
        maxSlippageP?: number;
        note?: string;
      }
    | {
        action: 'close';
        chainId: 'arbitrum' | 'polygon';
        tradeIndex: number;
        pairSymbol: string;
        expectedPrice: number;
        note?: string;
      }
    | {
        action: 'updateSl';
        chainId: 'arbitrum' | 'polygon';
        tradeIndex: number;
        pairSymbol: string;
        newSlPrice: number;
        note?: string;
      }
    | {
        action: 'updateTp';
        chainId: 'arbitrum' | 'polygon';
        tradeIndex: number;
        pairSymbol: string;
        newTpPrice: number;
        note?: string;
      }
  ) => Promise<{ ok: boolean; txHash?: string; error?: string }>;
  recordBrokerCoinTrade: (params: {
    side: 'buy' | 'sell';
    tokenId: string;
    tokenSymbol: string;
    chainId: ChainId;
    coinAmount: number;
    grossUsd: number;
    brokerFeeUsd: number;
    brokerFeePct: number;
    cardLast4: string;
    destinationAddress: string;
    receiptRef: string;
    onChainTxHash?: string | null;
    onChainSettled?: boolean;
    timestamp?: number;
    updatedHoldings?: Array<{ tokenId: string; amount: number }>;
  }) => WalletTransaction;
  syncBrokerHoldingsToWallet: (
    holdings: Array<{ tokenId: string; amount: number }>,
    options?: { allowEmptyOverwrite?: boolean }
  ) => void;
  recordDappVisit: (url: string) => void;
  setPinCode: (pin: string | null) => void;
  unlockWithPin: (pin: string) => boolean;
  lockNow: () => void;
  setBiometricsEnabled: (v: boolean) => void;
  setAutoLockMinutes: (m: number) => void;
  setTxSigningEnabled: (v: boolean) => void;
  resetWalletApp: (options?: { deleteCloudVault?: boolean }) => Promise<void>;
  // Permanent Cloud Wallet Vault state (preserves first wallet & private key permanently across updates/devices)
  cloudAuthUser: User | null;
  cloudVaultReady: boolean;
  cloudVaultStatus: 'unsigned' | 'loading' | 'locked_synced' | 'mismatch_needs_original' | 'error';
  cloudPrimaryWalletAddress: string | null;
  cloudVaultSyncedAt: number | null;
  lockCurrentWalletToCloudVault: () => Promise<boolean>;
  signInForPermanentVault: () => Promise<boolean>;
}

const WalletContext = createContext<WalletContextValue | null>(null);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedState>(getInitialState);
  const [activeTab, setActiveTab] = useState<MainTab>('home');
  const [isLocked, setIsLocked] = useState<boolean>(() => Boolean(getInitialState().pinCode));
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Real-time network state
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [marketSource, setMarketSource] = useState<string | null>(null);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [fxRates, setFxRates] = useState<Record<string, number>>({});
  const [blockHeights, setBlockHeights] = useState<Record<string, number>>({});
  const [gasPricesGwei, setGasPricesGwei] = useState<Record<string, number>>({});
  const [chainStatus, setChainStatus] = useState<Record<string, { ok: boolean; error?: string }>>({});
  const [brokerBalancesByWallet, setBrokerBalancesByWallet] = useState<
    Record<string, Record<string, number>>
  >(loadStoredBrokerBalances);

  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [sendModalTokenId, setSendModalTokenId] = useState<string | null>(null);
  const [receiveModalTokenId, setReceiveModalTokenId] = useState<string | null>(null);
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [buyModalTokenId, setBuyModalTokenId] = useState<string | null>(null);
  const [selectedTx, setSelectedTx] = useState<WalletTransaction | null>(null);
  const [tradeFocusTokenId, setTradeFocusTokenId] = useState<string | null>(null);

  // Live WalletConnect v2 & Aggregator API state
  const [wcConfigured, setWcConfigured] = useState(false);
  const [wcReady, setWcReady] = useState(false);
  const [wcRelayConnected, setWcRelayConnected] = useState(false);
  const [wcInitError, setWcInitError] = useState<string | null>(null);
  const [zeroXConfigured, setZeroXConfigured] = useState(false);
  const [lifiConfigured, setLifiConfigured] = useState(false);
  const [pendingWcProposal, setPendingWcProposal] = useState<WcProposal | null>(null);
  const [pendingWcAuth, setPendingWcAuth] = useState<WcSessionAuth | null>(null);
  const [pendingWcRequest, setPendingWcRequest] = useState<WcSessionRequest | null>(null);

  const [cloudAuthUser, setCloudAuthUser] = useState<User | null>(null);
  const [cloudVaultReady, setCloudVaultReady] = useState<boolean>(false);
  const [cloudVaultStatus, setCloudVaultStatus] = useState<
    'unsigned' | 'loading' | 'locked_synced' | 'mismatch_needs_original' | 'error'
  >('loading');
  const [cloudPrimaryWalletAddress, setCloudPrimaryWalletAddress] = useState<string | null>(null);
  const [cloudVaultSyncedAt, setCloudVaultSyncedAt] = useState<number | null>(null);
  const lastCloudVaultFingerprintRef = useRef<string>('');
  const latestStateRef = useRef<PersistedState>(state);
  latestStateRef.current = state;
  const latestBrokerBalancesRef = useRef<Record<string, Record<string, number>>>(
    brokerBalancesByWallet
  );
  latestBrokerBalancesRef.current = brokerBalancesByWallet;

  // Sync theme to documentElement
  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.theme]);

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [state]);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isSoundNotificationsEnabled());

  useEffect(() => {
    initSoundUnlockListeners();
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((text: string, tone: 'success' | 'info' | 'error' = 'success') => {
    const id = `toast-${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);

    // Play distinct synthesized Web Audio chime for every notification
    const lower = text.toLowerCase();
    const soundTone: NotificationSoundTone =
      tone === 'error'
        ? 'error'
        : tone === 'info'
        ? 'info'
        : lower.includes('receiv') ||
          lower.includes('credit') ||
          lower.includes('deposit') ||
          lower.includes('imeingia') ||
          lower.includes('umepokea') ||
          lower.startsWith('+')
        ? 'receive'
        : 'success';
    playNotificationSound(soundTone);

    // Record into in-app Notification Center history (skip ephemeral clipboard copies)
    if (!lower.startsWith('copied') && !lower.startsWith('imenakiliwa')) {
      const notif: WalletNotification = {
        id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title:
          tone === 'error'
            ? 'SafeWallet Alert'
            : tone === 'info'
            ? 'SafeWallet Notice'
            : soundTone === 'receive'
            ? 'Funds Credited'
            : 'Action Completed',
        message: text,
        timestamp: Date.now(),
        read: false,
        type:
          tone === 'error'
            ? 'security'
            : lower.includes('tx') || lower.includes('broadcast') || lower.includes('confirm') || lower.includes('bought') || lower.includes('withdraw') || lower.includes('transfer')
            ? 'tx'
            : 'alert',
      };
      setState((prev) => ({
        ...prev,
        notifications: [notif, ...(prev.notifications || [])].slice(0, 50),
      }));
    }

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4600);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      setSoundNotificationsEnabled(next);
      if (next) {
        playNotificationSound('success');
      }
      return next;
    });
  }, []);

  const activeWallet = useMemo(
    () => state.wallets.find((w) => w.id === state.activeWalletId) || state.wallets[0],
    [state.wallets, state.activeWalletId]
  );

  const buildVaultPayloadFromState = useCallback(
    (
      srcState: PersistedState,
      primaryAddr: string,
      srcBrokerBalances?: Record<string, Record<string, number>>
    ): { payload: PersistedCloudVaultData; fingerprint: string } => {
      const compactWallets: CloudVaultWalletEntry[] = srcState.wallets.slice(0, 20).map((w) => ({
        id: w.id,
        name: w.name,
        type: w.type,
        mnemonic: w.mnemonic,
        privateKey: w.privateKey,
        watchAddress: w.watchAddress,
        createdAt: w.createdAt || Date.now(),
        backedUp: Boolean(w.backedUp),
      }));
      const compactContacts = srcState.contacts.slice(0, 50).map((c) => ({
        id: c.id,
        name: c.name,
        address: c.address,
        chainId: c.chainId,
      }));
      const sourceHoldings = srcBrokerBalances ?? latestBrokerBalancesRef.current;
      const compactHoldings: Record<string, Record<string, number>> = {};
      for (const [wId, map] of Object.entries(sourceHoldings || {}).slice(0, 20)) {
        if (!map || typeof map !== 'object') continue;
        const cleanMap: Record<string, number> = {};
        for (const [tid, amt] of Object.entries(map).slice(0, 40)) {
          if (Number.isFinite(amt) && amt > 0.00000001) {
            cleanMap[tid] = Number(amt.toFixed(8));
          }
        }
        if (Object.keys(cleanMap).length > 0) {
          compactHoldings[wId] = cleanMap;
          const matchedW = compactWallets.find((w) => w.id === wId);
          const matchedAddr =
            srcState.wallets.find((w) => w.id === wId)?.addresses?.ethereum?.toLowerCase() ||
            (matchedW ? '' : '');
          if (matchedAddr && /^0x[a-f0-9]{40}$/.test(matchedAddr)) {
            compactHoldings[matchedAddr] = cleanMap;
          }
        }
      }
      const compactTransactions = (srcState.transactions || [])
        .filter((tx) => tx && typeof tx.txHash === 'string' && tx.txHash.trim().length > 0)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
        .slice(0, 150)
        .map((tx) => ({
          id: tx.id,
          walletId: tx.walletId,
          type: tx.type,
          status: tx.status,
          timestamp: tx.timestamp,
          chainId: tx.chainId,
          tokenId: tx.tokenId,
          tokenSymbol: tx.tokenSymbol,
          amount: tx.amount,
          fiatValueUsd: tx.fiatValueUsd,
          fromAddress: tx.fromAddress,
          toAddress: tx.toAddress,
          feeAmount: tx.feeAmount,
          feeSymbol: tx.feeSymbol,
          feeUsd: tx.feeUsd,
          txHash: tx.txHash,
          blockNumber: tx.blockNumber || 0,
          ...(typeof tx.nonce === 'number' ? { nonce: tx.nonce } : {}),
          ...(tx.note ? { note: tx.note.slice(0, 140) } : {}),
        }));
      const payload: PersistedCloudVaultData = {
        primaryWalletAddress: primaryAddr,
        activeWalletId: srcState.activeWalletId,
        wallets: compactWallets,
        contacts: compactContacts,
        brokerHoldingsByWallet: compactHoldings,
        transactions: compactTransactions,
        currency: srcState.currency,
        language: srcState.language,
        theme: srcState.theme,
        savedAt: Date.now(),
      };
      const fingerprint = JSON.stringify({
        p: primaryAddr.toLowerCase(),
        a: srcState.activeWalletId,
        w: compactWallets.map((w) => [
          w.id,
          w.name,
          w.type,
          w.mnemonic || '',
          w.privateKey || '',
          w.watchAddress || '',
          w.backedUp,
        ]),
        c: compactContacts.map((c) => [c.id, c.name, c.address, c.chainId]),
        h: compactHoldings,
        tx: compactTransactions.map((t) => [t.walletId, t.txHash, t.status, t.blockNumber]),
      });
      return { payload, fingerprint };
    },
    []
  );
  const allowEmptyHoldingsOverwriteRef = useRef<boolean>(false);

  // Permanent Cloud Wallet Vault hydration on Firebase Auth sign-in:
  // Always restores the user's original permanent wallet & private key before card sync runs,
  // so code updates, rebuilds, new preview domains, or device switches NEVER alter their key.
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (!active) return;
      setCloudAuthUser(u);
      if (!u || !u.emailVerified) {
        setCloudVaultStatus('unsigned');
        setCloudPrimaryWalletAddress(null);
        setCloudVaultReady(true);
        lastCloudVaultFingerprintRef.current = '';
        return;
      }

      setCloudVaultReady(false);
      setCloudVaultStatus('loading');
      try {
        const loaded = await loadPermanentCloudVault(u);
        if (!active) return;

        // CASE A: Permanent encrypted vault already exists in Firestore -> ALWAYS restore it!
        if (loaded.exists && loaded.data && loaded.data.wallets.length > 0) {
          const restoredWallets: StoredWallet[] = loaded.data.wallets.map((cw) => {
            const derivedAddresses =
              cw.type === 'mnemonic' && cw.mnemonic
                ? deriveAddressesFromMnemonic(cw.mnemonic)
                : cw.type === 'privateKey' && cw.privateKey
                ? deriveAddressesFromPrivateKey(cw.privateKey)
                : deriveWatchOnlyAddresses(cw.watchAddress || '');
            const existingMatch = latestStateRef.current.wallets.find(
              (lw) =>
                lw.id === cw.id ||
                (lw.addresses.ethereum &&
                  derivedAddresses.ethereum &&
                  lw.addresses.ethereum.toLowerCase() === derivedAddresses.ethereum.toLowerCase())
            );
            return {
              id: cw.id,
              name: cw.name,
              type: cw.type,
              mnemonic: cw.mnemonic,
              privateKey: cw.privateKey,
              watchAddress: cw.watchAddress,
              createdAt: cw.createdAt || Date.now(),
              backedUp: Boolean(cw.backedUp),
              addresses: derivedAddresses,
              balances: existingMatch?.balances || {},
            };
          });

          const targetActiveId = restoredWallets.some((w) => w.id === loaded.data?.activeWalletId)
            ? loaded.data.activeWalletId
            : restoredWallets[0].id;
          const prevActiveAddr = (
            latestStateRef.current.wallets.find((w) => w.id === latestStateRef.current.activeWalletId)
              ?.addresses.ethereum || ''
          ).toLowerCase();
          const restoredActiveAddr = (
            restoredWallets.find((w) => w.id === targetActiveId)?.addresses.ethereum ||
            restoredWallets[0].addresses.ethereum ||
            ''
          ).toLowerCase();

          const primaryAddr =
            loaded.primaryWalletAddress ||
            restoredWallets[0].addresses.ethereum ||
            '';

          // STRICT REAL-ONCHAIN-ONLY POLICY: Never restore unbacked virtual broker coin ledger holdings
          const restoredEnabledTokens = new Set<string>();
          setBrokerBalancesByWallet({});

          setState((prev) => {
            const mergedContactsMap = new Map<string, ContactEntry>();
            for (const c of prev.contacts) mergedContactsMap.set(c.id, c);
            for (const c of loaded.data?.contacts || []) {
              mergedContactsMap.set(c.id, {
                id: c.id,
                name: c.name,
                address: c.address,
                chainId: c.chainId as ChainId,
              });
            }

            // Merge encrypted cloud transactions with local transactions (zero history loss across rebuilds/refreshes)
            const mergedTxMap = new Map<string, WalletTransaction>();
            for (const t of loaded.data?.transactions || []) {
              if (!t?.txHash) continue;
              restoredEnabledTokens.add(t.tokenId);
              mergedTxMap.set(`${t.walletId}:${t.txHash.toLowerCase()}`, {
                ...t,
                chainId: t.chainId as ChainId,
              });
            }
            for (const t of prev.transactions) {
              if (!t?.txHash) continue;
              const k = `${t.walletId}:${t.txHash.toLowerCase()}`;
              const existingCloud = mergedTxMap.get(k);
              if (
                existingCloud &&
                existingCloud.status !== 'pending' &&
                t.status === 'pending'
              ) {
                mergedTxMap.set(k, {
                  ...t,
                  status: existingCloud.status,
                  blockNumber: Math.max(t.blockNumber || 0, existingCloud.blockNumber || 0),
                });
              } else {
                mergedTxMap.set(k, t);
              }
            }
            const mergedTransactions = Array.from(mergedTxMap.values())
              .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
              .slice(0, 120);

            const nextTokens =
              restoredEnabledTokens.size > 0
                ? prev.tokens.map((tok) =>
                    restoredEnabledTokens.has(tok.id) ? { ...tok, enabled: true } : tok
                  )
                : prev.tokens;

            const nextState: PersistedState = {
              ...prev,
              wallets: restoredWallets,
              activeWalletId: targetActiveId,
              contacts: Array.from(mergedContactsMap.values()),
              tokens: nextTokens,
              transactions: mergedTransactions,
            };
            const { fingerprint } = buildVaultPayloadFromState(
              nextState,
              primaryAddr,
              {}
            );
            lastCloudVaultFingerprintRef.current = fingerprint;
            return nextState;
          });

          setCloudPrimaryWalletAddress(primaryAddr || null);
          setCloudVaultSyncedAt(loaded.updatedAtMs || Date.now());
          setCloudVaultStatus('locked_synced');
          setCloudVaultReady(true);

          if (prevActiveAddr && restoredActiveAddr && prevActiveAddr !== restoredActiveAddr) {
            pushToast(
              `Permanent wallet restored (${restoredActiveAddr.slice(0, 6)}...${restoredActiveAddr.slice(-4)})`,
              'success'
            );
          }
          return;
        }

        // CASE B: No /userVaults/{uid} yet. Check if an older cardProfiles/{uid} already has a linked wallet.
        const currentLocal = latestStateRef.current;
        const legacyAddr = loaded.legacyProfileWalletAddress;
        if (legacyAddr) {
          const matchingLocal = currentLocal.wallets.find(
            (w) => w.addresses.ethereum?.toLowerCase() === legacyAddr.toLowerCase()
          );
          if (matchingLocal) {
            const nextState: PersistedState = {
              ...currentLocal,
              activeWalletId: matchingLocal.id,
            };
            if (currentLocal.activeWalletId !== matchingLocal.id) {
              setState(nextState);
            }
            const { payload, fingerprint } = buildVaultPayloadFromState(
              nextState,
              matchingLocal.addresses.ethereum
            );
            const saved = await savePermanentCloudVault(u, payload);
            if (!active) return;
            if (saved.saved) {
              lastCloudVaultFingerprintRef.current = fingerprint;
              setCloudPrimaryWalletAddress(saved.primaryWalletAddress);
              setCloudVaultSyncedAt(Date.now());
              setCloudVaultStatus('locked_synced');
              pushToast('Original wallet permanently locked to Cloud Vault', 'success');
            } else {
              setCloudVaultStatus('error');
            }
            setCloudVaultReady(true);
            return;
          }

          // Local browser does NOT hold the legacy original wallet yet -> DO NOT overwrite!
          setCloudPrimaryWalletAddress(legacyAddr);
          setCloudVaultStatus('mismatch_needs_original');
          setCloudVaultReady(true);
          return;
        }

        // CASE C: Brand-new authenticated user -> lock their very first wallet permanently!
        const firstActive =
          currentLocal.wallets.find((w) => w.id === currentLocal.activeWalletId) ||
          currentLocal.wallets[0];
        const firstAddr = firstActive?.addresses.ethereum || '';
        if (/^0x[a-fA-F0-9]{40}$/.test(firstAddr)) {
          const { payload, fingerprint } = buildVaultPayloadFromState(currentLocal, firstAddr);
          const saved = await savePermanentCloudVault(u, payload);
          if (!active) return;
          if (saved.saved) {
            lastCloudVaultFingerprintRef.current = fingerprint;
            setCloudPrimaryWalletAddress(saved.primaryWalletAddress);
            setCloudVaultSyncedAt(Date.now());
            setCloudVaultStatus('locked_synced');
          } else {
            setCloudVaultStatus('error');
          }
        } else {
          setCloudVaultStatus('error');
        }
        setCloudVaultReady(true);
      } catch {
        if (!active) return;
        setCloudVaultStatus('error');
        setCloudVaultReady(true);
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [buildVaultPayloadFromState, pushToast]);

  // Auto-sync deliberate user wallet changes (add/import/rename/contacts) to encrypted /userVaults/{uid},
  // AND automatically heal 'mismatch_needs_original' as soon as the user imports their original key/phrase!
  useEffect(() => {
    if (!cloudAuthUser || !cloudAuthUser.emailVerified || !cloudVaultReady) return;

    if (cloudVaultStatus === 'mismatch_needs_original' && cloudPrimaryWalletAddress) {
      const matched = state.wallets.find(
        (w) => w.addresses.ethereum?.toLowerCase() === cloudPrimaryWalletAddress.toLowerCase()
      );
      if (matched) {
        let cancelled = false;
        (async () => {
          const { payload, fingerprint } = buildVaultPayloadFromState(
            state,
            matched.addresses.ethereum
          );
          try {
            const saved = await savePermanentCloudVault(cloudAuthUser, payload);
            if (!cancelled && saved.saved) {
              lastCloudVaultFingerprintRef.current = fingerprint;
              setCloudPrimaryWalletAddress(saved.primaryWalletAddress);
              setCloudVaultSyncedAt(Date.now());
              setCloudVaultStatus('locked_synced');
              pushToast('Original wallet verified & permanently locked to Cloud Vault!', 'success');
            }
          } catch {
            // logged in firebase helper
          }
        })();
        return () => {
          cancelled = true;
        };
      }
      return;
    }

    if (cloudVaultStatus !== 'locked_synced' || !cloudPrimaryWalletAddress) return;
    // Never overwrite cloud vault if current local state doesn't still hold the locked primary wallet
    const hasPrimary = state.wallets.some(
      (w) => w.addresses.ethereum?.toLowerCase() === cloudPrimaryWalletAddress.toLowerCase()
    );
    if (!hasPrimary) return;

    const { payload, fingerprint } = buildVaultPayloadFromState(
      state,
      cloudPrimaryWalletAddress,
      brokerBalancesByWallet
    );
    if (fingerprint === lastCloudVaultFingerprintRef.current) return;

    const allowEmptyOverwrite = allowEmptyHoldingsOverwriteRef.current;
    const timer = window.setTimeout(() => {
      savePermanentCloudVault(cloudAuthUser, payload, {
        allowEmptyHoldingsOverwrite: allowEmptyOverwrite,
      })
        .then((res) => {
          if (res.saved) {
            allowEmptyHoldingsOverwriteRef.current = false;
            lastCloudVaultFingerprintRef.current = fingerprint;
            setCloudVaultSyncedAt(Date.now());
          }
        })
        .catch(() => {
          // logged in firebase helper
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [
    cloudAuthUser,
    cloudVaultReady,
    cloudVaultStatus,
    cloudPrimaryWalletAddress,
    state,
    brokerBalancesByWallet,
    buildVaultPayloadFromState,
    pushToast,
  ]);

  const lockCurrentWalletToCloudVault = useCallback(async (): Promise<boolean> => {
    if (!cloudAuthUser || !cloudAuthUser.emailVerified) {
      pushToast('Sign in with Google first to lock your permanent wallet vault.', 'info');
      return false;
    }
    const targetAddr = activeWallet?.addresses.ethereum || '';
    if (!/^0x[a-fA-F0-9]{40}$/.test(targetAddr)) return false;
    try {
      const { payload, fingerprint } = buildVaultPayloadFromState(latestStateRef.current, targetAddr);
      const saved = await savePermanentCloudVault(cloudAuthUser, payload);
      if (saved.saved) {
        lastCloudVaultFingerprintRef.current = fingerprint;
        setCloudPrimaryWalletAddress(saved.primaryWalletAddress);
        setCloudVaultSyncedAt(Date.now());
        setCloudVaultStatus('locked_synced');
        pushToast('Wallet permanently locked to encrypted Cloud Vault!', 'success');
        return true;
      }
      pushToast(
        'Another permanent wallet is already locked on this account. Delete Cloud Vault in Settings first to replace it.',
        'error'
      );
      return false;
    } catch {
      pushToast('Could not lock wallet to Cloud Vault right now.', 'error');
      return false;
    }
  }, [cloudAuthUser, activeWallet, buildVaultPayloadFromState, pushToast]);

  const signInForPermanentVault = useCallback(async (): Promise<boolean> => {
    try {
      await signInWithGoogleCloud();
      return true;
    } catch {
      pushToast('Google sign-in cancelled or blocked.', 'info');
      return false;
    }
  }, [pushToast]);

  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastRefreshAtRef = useRef<number>(0);
  const lastRefreshWalletIdRef = useRef<string>('');

  // Real Market + On-Chain RPC Sync (deduplicated to prevent burst rate-limits)
  const refreshLive = useCallback(async () => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }
    const now = Date.now();
    if (
      lastRefreshWalletIdRef.current === activeWallet.id &&
      now - lastRefreshAtRef.current < 12_000
    ) {
      return;
    }

    const run = (async () => {
      setIsSyncing(true);
      try {
        const currentTokens = latestStateRef.current.tokens;
        const extraCgIds = Array.from(
          new Set(
            currentTokens
              .map((t) => t.coingeckoId)
              .filter((id): id is string => Boolean(id))
          )
        ).slice(0, 80);
        const marketsUrl = extraCgIds.length
          ? `/api/markets?extraIds=${encodeURIComponent(extraCgIds.join(','))}`
          : '/api/markets';

        const [mktRes, chainRes] = await Promise.all([
          fetch(marketsUrl),
          fetch('/api/chain/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              addresses: activeWallet.addresses,
              customTokens: currentTokens
                .filter((t) => t.isCustom && t.contractAddress)
                .map((t) => ({
                  id: t.id,
                  chainId: t.chainId,
                  contractAddress: t.contractAddress,
                  decimals: t.decimals,
                })),
            }),
          }),
        ]);

        let latestPrices: Record<string, number> = {};

        if (mktRes.ok) {
          const mktJson = (await mktRes.json()) as {
            source: string;
            updatedAt: number;
            fxRates: Record<string, number>;
            tokens: Record<
              string,
              {
                priceUsd: number;
                change24h: number;
                marketCapUsd: number;
                volume24hUsd: number;
                circulatingSupply?: string;
                sparkline: number[];
                imageUrl?: string;
              }
            >;
            byCoingeckoId?: Record<
              string,
              {
                priceUsd: number;
                change24h: number;
                marketCapUsd: number;
                volume24hUsd: number;
                circulatingSupply?: string;
                sparkline: number[];
                imageUrl?: string;
              }
            >;
          };
          setMarketSource(mktJson.source);
          setMarketError(null);
          if (mktJson.fxRates) setFxRates(mktJson.fxRates);

          setState((prev) => ({
            ...prev,
            tokens: prev.tokens.map((tok) => {
              const live =
                mktJson.tokens[tok.id] ||
                (tok.coingeckoId ? mktJson.byCoingeckoId?.[tok.coingeckoId] : undefined);
              if (!live) return tok;
              latestPrices[tok.id] = live.priceUsd;
              return {
                ...tok,
                priceUsd: live.priceUsd,
                change24h: live.change24h,
                marketCapUsd: live.marketCapUsd || tok.marketCapUsd,
                volume24hUsd: live.volume24hUsd || tok.volume24hUsd,
                circulatingSupply: live.circulatingSupply || tok.circulatingSupply,
                imageUrl: live.imageUrl || tok.imageUrl,
                sparkline: live.sparkline.length >= 2 ? live.sparkline : tok.sparkline,
              };
            }),
          }));
        } else {
          setMarketError('Live market feed temporarily unavailable');
        }

        if (chainRes.ok) {
          const chainJson = (await chainRes.json()) as {
            syncedAt: number;
            balances: Record<string, number>;
            blockHeights: Record<string, number>;
            gasPricesGwei: Record<string, number>;
            chainStatus: Record<string, { ok: boolean; error?: string }>;
            transactions: Array<{
              id: string;
              chainId: ChainId;
              type: 'send' | 'receive' | 'contract';
              status: 'confirmed' | 'pending' | 'failed';
              timestamp: number;
              tokenId: string;
              tokenSymbol: string;
              amount: number;
              fromAddress: string;
              toAddress: string;
              feeAmount: number;
              feeSymbol: string;
              txHash: string;
              blockNumber: number;
            }>;
          };

          setBlockHeights(chainJson.blockHeights || {});
          setGasPricesGwei(chainJson.gasPricesGwei || {});
          setChainStatus(chainJson.chainStatus || {});
          setLastSyncedAt(chainJson.syncedAt || Date.now());

          setState((prev) => {
            const currentPriceFor = (tid: string) =>
              latestPrices[tid] ?? prev.tokens.find((t) => t.id === tid)?.priceUsd ?? 0;

            const incomingTxs: WalletTransaction[] = (chainJson.transactions || []).map((tx) => ({
              ...tx,
              walletId: activeWallet.id,
              fiatValueUsd: tx.amount * currentPriceFor(tx.tokenId),
              feeUsd: tx.feeAmount * currentPriceFor(tx.tokenId),
            }));

            // Merge real explorer txs without duplicating hashes or erasing local notes/fiat metadata
            const otherWalletTxs = prev.transactions.filter((t) => t.walletId !== activeWallet.id);
            const existingWalletTxs = prev.transactions.filter((t) => t.walletId === activeWallet.id);
            const hadPriorSyncForWallet = lastRefreshWalletIdRef.current === activeWallet.id;
            const existingByHash = new Map(
              existingWalletTxs.map((t) => [t.txHash.toLowerCase(), t])
            );
            const newlyReceivedTxs: WalletTransaction[] = [];
            for (const tx of incomingTxs) {
              const hashKey = tx.txHash.toLowerCase();
              const prevTx = existingByHash.get(hashKey);
              if (prevTx) {
                existingByHash.set(hashKey, {
                  ...prevTx,
                  ...tx,
                  status: tx.status === 'pending' && prevTx.status !== 'pending' ? prevTx.status : tx.status,
                  fiatValueUsd: tx.fiatValueUsd > 0 ? tx.fiatValueUsd : prevTx.fiatValueUsd,
                  note: prevTx.note || tx.note,
                });
              } else {
                existingByHash.set(hashKey, tx);
                if (hadPriorSyncForWallet && tx.type === 'receive' && tx.amount > 0) {
                  newlyReceivedTxs.push(tx);
                }
              }
            }

            if (newlyReceivedTxs.length > 0) {
              const latestRx = newlyReceivedTxs[0];
              setTimeout(() => {
                pushToast(
                  `Received +${latestRx.amount.toFixed(6)} ${latestRx.tokenSymbol} on ${NETWORKS[latestRx.chainId]?.shortName || latestRx.chainId} (${latestRx.txHash.slice(0, 10)}...)`,
                  'success'
                );
              }, 80);
            }

            return {
              ...prev,
              wallets: prev.wallets.map((w) =>
                w.id === activeWallet.id
                  ? {
                      ...w,
                      balances: {
                        ...w.balances,
                        ...chainJson.balances,
                      },
                    }
                  : w
              ),
              transactions: [...otherWalletTxs, ...Array.from(existingByHash.values())],
            };
          });
        }
        lastRefreshAtRef.current = Date.now();
        lastRefreshWalletIdRef.current = activeWallet.id;
      } catch {
        setMarketError('Network connection unavailable');
      } finally {
        setIsSyncing(false);
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = run;
    return run;
  }, [activeWallet.id, activeWallet.addresses]);

  // Live Multi-Chain Receipt Confirmation Checker — flips real pending broadcasts & queued broker withdrawals automatically
  const checkPendingTransactions = useCallback(async () => {
    const currentTxs = latestStateRef.current.transactions || [];
    const pendingOnChain = currentTxs.filter((tx) => {
      if (tx.status !== 'pending' || !tx.txHash) return false;
      const h = tx.txHash.trim();
      if (tx.chainId === 'bitcoin' || tx.chainId === 'tron') return /^[a-fA-F0-9]{64}$/.test(h);
      if (tx.chainId === 'solana') return h.length >= 64 && h.length <= 100 && !h.startsWith('sw');
      return /^0x[a-fA-F0-9]{64}$/.test(h);
    });
    const pendingBrokerWithdrawals = currentTxs.filter(
      (tx) => tx.status === 'pending' && tx.txHash && tx.txHash.trim().startsWith('swwd_')
    );
    if (pendingOnChain.length === 0 && pendingBrokerWithdrawals.length === 0) return;

    if (pendingOnChain.length > 0) {
      try {
        const res = await fetch('/api/chain/tx-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            checks: pendingOnChain.slice(0, 20).map((tx) => ({
              chainId: tx.chainId,
              txHash: tx.txHash,
              timestamp: tx.timestamp,
            })),
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            ok?: boolean;
            results?: Record<
              string,
              { status: 'confirmed' | 'pending' | 'failed'; blockNumber?: number; reason?: string }
            >;
          };
          const results = json?.results;
          if (results && Object.keys(results).length > 0) {
            let newlyConfirmedCount = 0;
            let newlyFailedCount = 0;
            setState((prev) => {
              let changed = false;
              const nextTxs = prev.transactions.map((tx) => {
                if (tx.status !== 'pending' || !tx.txHash) return tx;
                const key = `${tx.chainId}:${tx.txHash.toLowerCase()}`;
                const r = results[key];
                if (!r || r.status === 'pending') return tx;
                changed = true;
                if (r.status === 'confirmed') newlyConfirmedCount += 1;
                if (r.status === 'failed') newlyFailedCount += 1;
                return {
                  ...tx,
                  status: r.status,
                  blockNumber: r.blockNumber || tx.blockNumber,
                  note: r.reason && r.status === 'failed' ? r.reason : tx.note,
                };
              });
              return changed ? { ...prev, transactions: nextTxs } : prev;
            });

            if (newlyConfirmedCount > 0) {
              pushToast(
                newlyConfirmedCount === 1
                  ? 'On-chain transaction confirmed on blockchain!'
                  : `${newlyConfirmedCount} on-chain transactions confirmed!`,
                'success'
              );
            } else if (newlyFailedCount > 0) {
              pushToast('An on-chain transaction failed or was dropped by the network.', 'error');
            }
          }
        }
      } catch {
        // non-fatal background receipt poll
      }
    }

    // Reconcile any legacy queued SafeWallet Broker Vault withdrawals (swwd_...) so they never hang in pending forever
    if (pendingBrokerWithdrawals.length > 0) {
      const activeEvm = activeWallet.addresses.ethereum || activeWallet.addresses.arbitrum || '';
      if (activeEvm) {
        try {
          const authHeaders = await getFirebaseAuthHeaders();
          const wRes = await fetch(`/api/cards/list?walletAddress=${encodeURIComponent(activeEvm)}`, {
            headers: authHeaders,
          });
          if (wRes.ok) {
            const wJson = (await wRes.json()) as {
              withdrawals?: Array<{ id: string; status: string; txHash?: string | null; note?: string }>;
            };
            const wdById = new Map((wJson.withdrawals || []).map((w) => [w.id, w]));
            setState((prev) => {
              let changed = false;
              const nextTxs = prev.transactions.map((tx) => {
                if (tx.status !== 'pending' || !tx.txHash.startsWith('swwd_')) return tx;
                const matched = wdById.get(tx.txHash);
                if (!matched) {
                  // If older than 30 min and no longer in server queue, mark failed clearly
                  if (Date.now() - (tx.timestamp || 0) > 30 * 60 * 1000) {
                    changed = true;
                    return {
                      ...tx,
                      status: 'failed' as const,
                      note: 'Queued withdrawal expired (Treasury Payout Wallet requires real on-chain balance).',
                    };
                  }
                  return tx;
                }
                if (matched.status === 'completed') {
                  changed = true;
                  return {
                    ...tx,
                    status: 'confirmed' as const,
                    txHash: matched.txHash || tx.txHash,
                    note: matched.note || tx.note,
                  };
                }
                if (matched.status === 'failed' || matched.status === 'cancelled' || matched.status === 'refunded') {
                  changed = true;
                  return {
                    ...tx,
                    status: 'failed' as const,
                    note: matched.note || 'Withdrawal failed or refunded to Card Vault.',
                  };
                }
                return tx;
              });
              return changed ? { ...prev, transactions: nextTxs } : prev;
            });
          }
        } catch {
          // non-fatal
        }
      }
    }
  }, [activeWallet.addresses.arbitrum, activeWallet.addresses.ethereum, pushToast]);

  const schedulePendingReceiptChecks = useCallback(() => {
    window.setTimeout(() => void checkPendingTransactions(), 5_000);
    window.setTimeout(() => void checkPendingTransactions(), 15_000);
    window.setTimeout(() => void checkPendingTransactions(), 35_000);
    window.setTimeout(() => void checkPendingTransactions(), 75_000);
    window.setTimeout(() => void checkPendingTransactions(), 150_000);
  }, [checkPendingTransactions]);

  // Initial sync ONLY AFTER cloudVaultReady so we never burn RPC/proxy quota on a temporary pre-hydration wallet
  useEffect(() => {
    if (!cloudVaultReady) return;
    refreshLive();
    void checkPendingTransactions();
  }, [cloudVaultReady, activeWallet.id, refreshLive, checkPendingTransactions]);

  useEffect(() => {
    if (!state.liveTicker || !cloudVaultReady) return;
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      refreshLive();
      void checkPendingTransactions();
    }, 90_000);
    return () => clearInterval(id);
  }, [state.liveTicker, cloudVaultReady, refreshLive, checkPendingTransactions]);

  // 3-Hour Automatic Full-System Sync (Zero Data Loss — preserves all wallets, keys & history)
  useEffect(() => {
    let lastKnownVersion: string | null = null;
    const runThreeHourSync = async () => {
      try {
        const res = await fetch('/api/system/version', { cache: 'no-store' });
        if (res.ok) {
          const v = (await res.json()) as { ok?: boolean; systemVersion?: string };
          if (v.ok && v.systemVersion) {
            lastKnownVersion = v.systemVersion;
          }
        }
      } catch {
        // silent background check
      }
      void lastKnownVersion;
      refreshLive();
    };
    const id = setInterval(() => {
      void runThreeHourSync();
    }, SYSTEM_AUTO_SYNC_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refreshLive]);

  // Ensure legacy unbacked broker ledger storage stays purged
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_BROKER_BALANCES_KEY);
      localStorage.removeItem(BROKER_BALANCES_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [brokerBalancesByWallet]);

  const syncBrokerHoldingsToWallet = useCallback(
    (
      _holdings: Array<{ tokenId: string; amount: number }>,
      _options?: { allowEmptyOverwrite?: boolean }
    ) => {
      // STRICT REAL-ONCHAIN-ONLY POLICY: Never inject unbacked virtual broker coin balances into wallet state
      setBrokerBalancesByWallet((prev) => (Object.keys(prev).length === 0 ? prev : {}));
    },
    []
  );

  const recordBrokerCoinTrade = useCallback<WalletContextValue['recordBrokerCoinTrade']>(
    ({
      side,
      tokenId,
      tokenSymbol,
      chainId,
      coinAmount,
      grossUsd,
      brokerFeeUsd,
      brokerFeePct,
      cardLast4,
      destinationAddress,
      receiptRef,
      onChainTxHash,
      onChainSettled,
      timestamp,
      updatedHoldings,
    }) => {
      const ts = timestamp || Date.now();
      const hasRealOnChainHash = Boolean(onChainTxHash && /^0x[a-fA-F0-9]{64}$/.test(onChainTxHash));
      const txHash = hasRealOnChainHash ? (onChainTxHash as string) : receiptRef || `swrcpt_${ts.toString(16)}`;
      const txRecord: WalletTransaction = {
        id: `swtx-${ts}-${Math.random().toString(36).slice(2, 7)}`,
        walletId: activeWallet.id,
        type: side === 'buy' ? 'buy' : 'sell',
        status: 'confirmed',
        timestamp: ts,
        chainId,
        tokenId,
        tokenSymbol,
        amount: Number(coinAmount.toFixed(8)),
        fiatValueUsd: Number(grossUsd.toFixed(2)),
        fromAddress:
          side === 'buy'
            ? hasRealOnChainHash
              ? 'SafeWallet On-Chain Treasury'
              : `SafeWallet Card SW88 •••• ${cardLast4}`
            : destinationAddress,
        toAddress:
          side === 'buy' ? destinationAddress : `SafeWallet Card SW88 •••• ${cardLast4}`,
        feeAmount: Number(brokerFeeUsd.toFixed(2)),
        feeSymbol: 'USD',
        feeUsd: Number(brokerFeeUsd.toFixed(2)),
        txHash,
        blockNumber: blockHeights[chainId] || 0,
        note:
          side === 'buy'
            ? hasRealOnChainHash
              ? `Bought & Settled On-Chain: ${coinAmount.toFixed(6)} ${tokenSymbol} (Verifiable TX on ${NETWORKS[chainId]?.shortName || chainId}) · SW88 •••• ${cardLast4}`
              : `Bought ${coinAmount.toFixed(6)} ${tokenSymbol} with SafeWallet USD Card (SW88 •••• ${cardLast4}) · Fee ${brokerFeePct}%`
            : `Sold ${coinAmount.toFixed(6)} ${tokenSymbol} back to SafeWallet USD Card (SW88 •••• ${cardLast4}) · Fee ${brokerFeePct}%`,
      };

      // STRICT REAL-ONCHAIN-ONLY POLICY: Never add unbacked virtual coin balances; real on-chain settlement
      // is read directly from blockchain RPC via refreshLive().
      void onChainSettled;
      void updatedHoldings;
      setBrokerBalancesByWallet((prev) => (Object.keys(prev).length === 0 ? prev : {}));

      // Enable coin & insert confirmed transaction receipt immediately (deduplicated by txHash)
      setState((prev) => {
        const exists = prev.transactions.some(
          (t) =>
            t.walletId === activeWallet.id &&
            t.txHash.toLowerCase() === txHash.toLowerCase()
        );
        const nextTokens = prev.tokens.map((t) =>
          t.id === tokenId ? { ...t, enabled: true } : t
        );
        return {
          ...prev,
          tokens: nextTokens,
          transactions: exists ? prev.transactions : [txRecord, ...prev.transactions],
        };
      });

      if (hasRealOnChainHash) {
        setTimeout(() => {
          void refreshLive();
        }, 2500);
      }

      return txRecord;
    },
    [activeWallet.id, activeWallet.addresses.ethereum, blockHeights, refreshLive]
  );

  // STRICT REAL-ONCHAIN-ONLY POLICY: Never hydrate unbacked virtual broker holdings into wallet balances
  useEffect(() => {
    setBrokerBalancesByWallet((prev) => (Object.keys(prev).length === 0 ? prev : {}));
  }, [activeWallet.id]);

  const activeBrokerBalances = useMemo<Record<string, number>>(() => ({}), []);

  const walletTokens = useMemo(() => {
    return state.tokens.map((t) => ({
      ...t,
      // 100% pure real on-chain balance read from live blockchain RPC — zero internal ledger balances
      balance: Number((activeWallet.balances[t.id] ?? 0).toFixed(8)),
    }));
  }, [state.tokens, activeWallet]);

  const totalBalanceUsd = useMemo(() => {
    return walletTokens
      .filter((t) => t.enabled)
      .reduce((sum, t) => sum + t.balance * t.priceUsd, 0);
  }, [walletTokens]);

  const { portfolioChange24hUsd, portfolioChange24hPct } = useMemo(() => {
    let prevTotal = 0;
    for (const t of walletTokens) {
      if (!t.enabled) continue;
      const valNow = t.balance * t.priceUsd;
      const factor = 1 + t.change24h / 100;
      prevTotal += factor > 0 ? valNow / factor : valNow;
    }
    const diff = totalBalanceUsd - prevTotal;
    const pct = prevTotal > 0 ? (diff / prevTotal) * 100 : 0;
    return { portfolioChange24hUsd: diff, portfolioChange24hPct: pct };
  }, [walletTokens, totalBalanceUsd]);

  const walletTransactions = useMemo(() => {
    const activeAddrs = new Set(
      Object.values(activeWallet.addresses || {})
        .filter((a): a is string => Boolean(a))
        .map((a) => a.toLowerCase())
    );
    return state.transactions
      .filter(
        (tx) =>
          tx.walletId === activeWallet.id ||
          (tx.fromAddress && activeAddrs.has(tx.fromAddress.toLowerCase())) ||
          (tx.toAddress && activeAddrs.has(tx.toAddress.toLowerCase()))
      )
      .sort((a, b) => b.timestamp - a.timestamp);
  }, [state.transactions, activeWallet.id, activeWallet.addresses]);

  const walletNfts = useMemo(
    () => state.nfts.filter((n) => n.walletId === activeWallet.id),
    [state.nfts, activeWallet.id]
  );

  const walletStakes = useMemo(
    () => state.stakes.filter((s) => s.walletId === activeWallet.id),
    [state.stakes, activeWallet.id]
  );

  const openSendModal = (tokenId?: string) => {
    setSendModalTokenId(
      tokenId || walletTokens.find((t) => t.enabled && t.balance > 0)?.id || 'eth-ethereum'
    );
  };
  const closeSendModal = () => setSendModalTokenId(null);

  const openReceiveModal = (tokenId?: string) => {
    setReceiveModalTokenId(tokenId || 'eth-ethereum');
  };
  const closeReceiveModal = () => setReceiveModalTokenId(null);

  const openBuyModal = (tokenId?: string) => {
    setBuyModalTokenId(tokenId || 'btc-bitcoin');
    setBuyModalOpen(true);
  };
  const closeBuyModal = () => setBuyModalOpen(false);

  // REAL Multi-Chain Transaction Signing & Mainnet RPC Broadcast (EVM, Bitcoin, TRON, Solana)
  const sendCrypto: WalletContextValue['sendCrypto'] = async ({ tokenId, toAddress, amount, note }) => {
    if (activeWallet.type === 'watchOnly') {
      const msg = 'Watch-only wallets cannot sign transactions';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }

    const token = walletTokens.find((t) => t.id === tokenId);
    if (!token || amount <= 0) {
      return { ok: false, error: 'Invalid token or amount' };
    }

    const onChainBalance = Number((activeWallet.balances[tokenId] ?? 0).toFixed(8));
    const brokerBalance = Number((activeBrokerBalances[tokenId] ?? 0).toFixed(8));

    if (amount > token.balance) {
      const msg = `Insufficient ${token.symbol} balance (${token.balance.toFixed(6)} available).`;
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }

    const cleanTo = toAddress.trim();
    const net = NETWORKS[token.chainId];

    // If the user's coins live in the SafeWallet Card Broker Vault (bought with SW88 Card) rather than on-chain in their EOA,
    // route cleanly through /api/cards/safewallet/withdraw so the Treasury Payout Signer broadcasts on-chain (zero raw gas=0 errors).
    if (amount > onChainBalance) {
      const isSupportedEvmWithdraw =
        token.chainId === 'ethereum' ||
        token.chainId === 'bsc' ||
        token.chainId === 'polygon' ||
        token.chainId === 'arbitrum' ||
        token.chainId === 'avalanche';

      if (brokerBalance + 0.00000001 >= amount && isSupportedEvmWithdraw && activeWallet.addresses.ethereum) {
        try {
          const authHeaders = await getFirebaseAuthHeaders();
          const wRes = await fetch('/api/cards/safewallet/withdraw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders },
            body: JSON.stringify({
              walletAddress: activeWallet.addresses.ethereum,
              tokenId: token.id,
              coinAmount: amount,
              destinationAddress: cleanTo,
              chainId: token.chainId,
              requireImmediateBroadcast: true,
            }),
          });
          const wJson = (await wRes.json()) as {
            ok?: boolean;
            code?: string;
            error?: string;
            payoutFallbackReason?: string | null;
            brokerHoldings?: Array<{ tokenId: string; amount: number }>;
            withdrawal?: {
              id: string;
              netCoinAmount: number;
              feeCoinAmount: number;
              feeUsd: number;
              grossUsd: number;
              status: string;
              txHash: string | null;
            };
          };
          if (!wRes.ok || !wJson.ok || !wJson.withdrawal) {
            const errMsg = wJson.error || `Unable to dispatch ${token.symbol} from SafeWallet Card Vault.`;
            pushToast(errMsg, 'error');
            return { ok: false, error: errMsg };
          }
          if (wJson.brokerHoldings) {
            syncBrokerHoldingsToWallet(wJson.brokerHoldings, { allowEmptyOverwrite: true });
          }
          const wd = wJson.withdrawal;
          const isConfirmedNow = wd.status === 'completed';
          const txRecord: WalletTransaction = {
            id: `tx-wd-${wd.id}`,
            walletId: activeWallet.id,
            type: 'send',
            status: isConfirmedNow ? 'confirmed' : 'pending',
            timestamp: Date.now(),
            chainId: token.chainId,
            tokenId: token.id,
            tokenSymbol: token.symbol,
            amount: wd.netCoinAmount,
            fiatValueUsd: wd.grossUsd,
            fromAddress: 'SafeWallet Card Vault',
            toAddress: cleanTo,
            feeAmount: wd.feeCoinAmount,
            feeSymbol: token.symbol,
            feeUsd: wd.feeUsd,
            txHash: wd.txHash || wd.id,
            blockNumber: blockHeights[token.chainId] || 0,
            note: note || (isConfirmedNow ? 'Confirmed On-Chain Treasury Broadcast' : 'On-Chain Treasury Broadcast'),
          };
          setState((prev) => ({ ...prev, transactions: [txRecord, ...prev.transactions] }));
          if (wd.txHash) {
            pushToast(
              isConfirmedNow
                ? `Confirmed ${wd.netCoinAmount} ${token.symbol} on-chain (${wd.txHash.slice(0, 10)}...)`
                : `Broadcasted ${wd.netCoinAmount} ${token.symbol} on-chain (${wd.txHash.slice(0, 10)}...)`
            );
            if (!isConfirmedNow) {
              schedulePendingReceiptChecks();
            }
          }
          return { ok: true, txHash: wd.txHash || wd.id };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Card Vault withdrawal failed.';
          pushToast(msg, 'error');
          return { ok: false, error: msg };
        }
      }

      const msg =
        brokerBalance > 0
          ? `On-chain wallet has ${onChainBalance.toFixed(6)} ${token.symbol} (${brokerBalance.toFixed(6)} ${token.symbol} is in SafeWallet Card Vault). Use Cards -> Withdraw or Cards -> Trade -> Sell.`
          : `Insufficient on-chain ${token.symbol} balance (${onChainBalance.toFixed(6)} available).`;
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }

    // 1. BITCOIN (Native SegWit P2WPKH)
    if (token.chainId === 'bitcoin') {
      if (!activeWallet.mnemonic) {
        return { ok: false, error: 'Bitcoin sending requires a BIP39 mnemonic wallet' };
      }
      try {
        const fromAddr = activeWallet.addresses.bitcoin;
        const prepRes = await fetch('/api/chain/btc-prepare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ address: fromAddr }),
        });
        const prep = (await prepRes.json()) as {
          utxos?: Array<{ txid: string; vout: number; value: number }>;
          feeRateSatVb?: number;
          error?: string;
        };
        if (!prepRes.ok || !prep.utxos) {
          throw new Error(prep.error || 'Unable to fetch Bitcoin UTXOs');
        }
        const amountSats = BigInt(Math.round(amount * 1e8));
        const signed = buildAndSignBitcoinTx({
          mnemonic: activeWallet.mnemonic,
          utxos: prep.utxos,
          toAddress: cleanTo,
          amountSats,
          feeRateSatVb: prep.feeRateSatVb || 10,
        });
        const bRes = await fetch('/api/chain/btc-broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rawHex: signed.rawHex }),
        });
        const bJson = (await bRes.json()) as { txHash?: string; error?: string };
        if (!bRes.ok || !bJson.txHash) {
          throw new Error(bJson.error || 'Bitcoin broadcast rejected');
        }
        const feeBtc = Number(signed.feeSats) / 1e8;
        const txRecord: WalletTransaction = {
          id: `tx-${Date.now()}`,
          walletId: activeWallet.id,
          type: 'send',
          status: 'pending',
          timestamp: Date.now(),
          chainId: 'bitcoin',
          tokenId: token.id,
          tokenSymbol: 'BTC',
          amount,
          fiatValueUsd: amount * token.priceUsd,
          fromAddress: fromAddr,
          toAddress: cleanTo,
          feeAmount: Number(feeBtc.toFixed(8)),
          feeSymbol: 'BTC',
          feeUsd: feeBtc * token.priceUsd,
          txHash: bJson.txHash,
          blockNumber: blockHeights.bitcoin || 0,
          note,
        };
        setState((prev) => ({ ...prev, transactions: [txRecord, ...prev.transactions] }));
        pushToast(`Broadcasted ${amount} BTC (${bJson.txHash.slice(0, 10)}...)`);
        schedulePendingReceiptChecks();
        setTimeout(() => refreshLive(), 6000);
        return { ok: true, txHash: bJson.txHash };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Bitcoin transaction failed';
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }
    }

    // 2. TRON (TRX & USDT-TRC20)
    if (token.chainId === 'tron') {
      if (!activeWallet.mnemonic) {
        return { ok: false, error: 'TRON sending requires a BIP39 mnemonic wallet' };
      }
      if (token.id !== 'trx-tron' && token.id !== 'usdt-trc20') {
        const msg = `Direct TRON broadcast supports TRX and USDT (TRC20)`;
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }
      try {
        const fromAddr = activeWallet.addresses.tron;
        const units = BigInt(Math.round(amount * 1e6)).toString();
        const prepRes = await fetch('/api/chain/tron-prepare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fromAddress: fromAddr,
            toAddress: cleanTo,
            amountUnits: units,
            tokenId: token.id,
          }),
        });
        const prep = (await prepRes.json()) as {
          unsignedTx?: Record<string, unknown> & { txID?: string };
          error?: string;
        };
        if (!prepRes.ok || !prep.unsignedTx?.txID) {
          throw new Error(prep.error || 'Failed to prepare TRON transaction');
        }
        const sigHex = signTronTxId(activeWallet.mnemonic, prep.unsignedTx.txID);
        const signedTx = {
          ...prep.unsignedTx,
          signature: [sigHex],
        };
        const bRes = await fetch('/api/chain/tron-broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ signedTx }),
        });
        const bJson = (await bRes.json()) as { txHash?: string; error?: string };
        if (!bRes.ok || !bJson.txHash) {
          throw new Error(bJson.error || 'TRON broadcast rejected');
        }
        const txRecord: WalletTransaction = {
          id: `tx-${Date.now()}`,
          walletId: activeWallet.id,
          type: 'send',
          status: 'pending',
          timestamp: Date.now(),
          chainId: 'tron',
          tokenId: token.id,
          tokenSymbol: token.symbol,
          amount,
          fiatValueUsd: amount * token.priceUsd,
          fromAddress: fromAddr,
          toAddress: cleanTo,
          feeAmount: 0,
          feeSymbol: 'TRX',
          feeUsd: 0,
          txHash: bJson.txHash,
          blockNumber: 0,
          note,
        };
        setState((prev) => ({ ...prev, transactions: [txRecord, ...prev.transactions] }));
        pushToast(`Broadcasted ${amount} ${token.symbol} (${bJson.txHash.slice(0, 10)}...)`);
        schedulePendingReceiptChecks();
        setTimeout(() => refreshLive(), 6000);
        return { ok: true, txHash: bJson.txHash };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'TRON transaction failed';
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }
    }

    // 3. SOLANA (Native SOL)
    if (token.chainId === 'solana') {
      if (!activeWallet.mnemonic) {
        return { ok: false, error: 'Solana sending requires a BIP39 mnemonic wallet' };
      }
      if (token.contractAddress) {
        const msg = 'SPL token transfers require an Associated Token Account builder; native SOL send is supported.';
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }
      try {
        const prepRes = await fetch('/api/chain/sol-prepare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        const prep = (await prepRes.json()) as {
          blockhash?: string;
          feeLamports?: number;
          error?: string;
        };
        if (!prepRes.ok || !prep.blockhash) {
          throw new Error(prep.error || 'Unable to fetch Solana blockhash');
        }
        const lamports = BigInt(Math.round(amount * 1e9));
        const signed = buildAndSignSolanaTransfer({
          mnemonic: activeWallet.mnemonic,
          toAddress: cleanTo,
          lamports,
          recentBlockhash: prep.blockhash,
        });
        const bRes = await fetch('/api/chain/sol-broadcast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serializedBase64: signed.serializedBase64 }),
        });
        const bJson = (await bRes.json()) as { txHash?: string; error?: string };
        if (!bRes.ok || !bJson.txHash) {
          throw new Error(bJson.error || 'Solana broadcast rejected');
        }
        const feeSol = (prep.feeLamports || 5000) / 1e9;
        const txRecord: WalletTransaction = {
          id: `tx-${Date.now()}`,
          walletId: activeWallet.id,
          type: 'send',
          status: 'pending',
          timestamp: Date.now(),
          chainId: 'solana',
          tokenId: token.id,
          tokenSymbol: 'SOL',
          amount,
          fiatValueUsd: amount * token.priceUsd,
          fromAddress: signed.fromAddress,
          toAddress: cleanTo,
          feeAmount: feeSol,
          feeSymbol: 'SOL',
          feeUsd: feeSol * token.priceUsd,
          txHash: bJson.txHash,
          blockNumber: blockHeights.solana || 0,
          note,
        };
        setState((prev) => ({ ...prev, transactions: [txRecord, ...prev.transactions] }));
        pushToast(`Broadcasted ${amount} SOL (${bJson.txHash.slice(0, 10)}...)`);
        schedulePendingReceiptChecks();
        setTimeout(() => refreshLive(), 6000);
        return { ok: true, txHash: bJson.txHash };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Solana transaction failed';
        pushToast(msg, 'error');
        return { ok: false, error: msg };
      }
    }

    // 4. EVM CHAINS (Ethereum, BSC, Polygon, Arbitrum, Avalanche + ERC20/BEP20/Custom Tokens)
    const evmChains = new Set<ChainId>(['ethereum', 'bsc', 'polygon', 'arbitrum', 'avalanche']);
    if (!evmChains.has(token.chainId)) {
      const msg = `${net.name} is currently synced in read-only mode. Direct mainnet sending is active for BTC, ETH, BNB, SOL, TRX, USDT (TRC20/ERC20/BEP20), Polygon, Arbitrum, and Avalanche.`;
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }

    const signer = getSignerWallet(activeWallet);
    if (!signer) {
      return { ok: false, error: 'No private key or mnemonic available for signing' };
    }

    try {
      const isContract = Boolean(token.contractAddress);
      const txTarget = isContract ? token.contractAddress! : cleanTo;
      const valueHex = isContract
        ? '0x0'
        : ethers.toBeHex(ethers.parseEther(amount.toFixed(18)));
      const dataHex = isContract
        ? encodeErc20Transfer(cleanTo, amount, token.decimals)
        : '0x';

      const prepRes = await fetch('/api/chain/prepare-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId: token.chainId,
          fromAddress: signer.address,
          toAddress: txTarget,
          valueHex,
          dataHex,
        }),
      });
      const prep = (await prepRes.json()) as {
        chainId?: number;
        nonce?: number;
        gasPriceWei?: string;
        gasLimit?: string;
        error?: string;
      };
      if (!prepRes.ok || !prep.chainId || prep.nonce === undefined) {
        throw new Error(prep.error || 'Failed to query gas & nonce from RPC');
      }

      const gasPriceBig = BigInt(prep.gasPriceWei || '1000000000');
      const gasLimitBig = BigInt(prep.gasLimit || '21000');
      const estFeeNative = Number(gasPriceBig * gasLimitBig) / 1e18;
      const nativeGasToken = state.tokens.find(
        (t) => t.chainId === token.chainId && !t.contractAddress
      );
      const nativeGasBal = nativeGasToken
        ? Number((activeWallet.balances[nativeGasToken.id] ?? 0).toFixed(8))
        : onChainBalance;

      if (isContract) {
        if (nativeGasBal < estFeeNative) {
          throw new Error(
            `Insufficient ${net.nativeSymbol} for network gas fee (need ~${estFeeNative.toFixed(6)} ${net.nativeSymbol}, wallet has ${nativeGasBal.toFixed(6)} ${net.nativeSymbol}). Deposit ${net.nativeSymbol} to pay gas.`
          );
        }
      } else if (amount + estFeeNative > onChainBalance + 0.00000001) {
        const maxSendable = Math.max(0, onChainBalance - estFeeNative);
        throw new Error(
          `Insufficient ${net.nativeSymbol} to cover transfer + gas fee (~${estFeeNative.toFixed(6)} ${net.nativeSymbol}). Max sendable is ${maxSendable.toFixed(6)} ${net.nativeSymbol}.`
        );
      }

      const signedTx = await signer.signTransaction({
        to: txTarget,
        value: isContract ? 0n : ethers.parseEther(amount.toFixed(18)),
        data: dataHex,
        nonce: prep.nonce,
        gasPrice: gasPriceBig,
        gasLimit: gasLimitBig,
        chainId: prep.chainId,
      });

      const bRes = await fetch('/api/chain/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId: token.chainId, signedTx }),
      });
      const bJson = (await bRes.json()) as { txHash?: string; error?: string };
      if (!bRes.ok || !bJson.txHash) {
        throw new Error(bJson.error || 'Transaction rejected by network');
      }

      const feeEth =
        Number(BigInt(prep.gasPriceWei || '0') * BigInt(prep.gasLimit || '21000')) / 1e18;

      const txRecord: WalletTransaction = {
        id: `tx-${Date.now()}`,
        walletId: activeWallet.id,
        type: 'send',
        status: 'pending',
        timestamp: Date.now(),
        chainId: token.chainId,
        tokenId: token.id,
        tokenSymbol: token.symbol,
        amount,
        fiatValueUsd: amount * token.priceUsd,
        fromAddress: signer.address,
        toAddress: cleanTo,
        feeAmount: Number(feeEth.toFixed(6)),
        feeSymbol: net.nativeSymbol,
        feeUsd: feeEth * token.priceUsd,
        txHash: bJson.txHash,
        blockNumber: blockHeights[token.chainId] || 0,
        nonce: prep.nonce,
        note,
      };

      setState((prev) => ({
        ...prev,
        transactions: [txRecord, ...prev.transactions],
      }));
      pushToast(`Broadcasted ${amount} ${token.symbol} (${bJson.txHash.slice(0, 10)}...)`);
      schedulePendingReceiptChecks();
      setTimeout(() => refreshLive(), 6000);
      return { ok: true, txHash: bJson.txHash };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transaction failed';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const signWalletMessage: WalletContextValue['signWalletMessage'] = async (message) => {
    const signer = getSignerWallet(activeWallet);
    if (!signer) {
      const msg = 'Watch-only wallets cannot sign messages';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
    try {
      const signature = await signer.signMessage(message);
      pushToast('Signed message with wallet key');
      return { ok: true, signature };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Signing failed';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const toggleTokenEnabled = (tokenId: string) => {
    setState((prev) => ({
      ...prev,
      tokens: prev.tokens.map((t) => (t.id === tokenId ? { ...t, enabled: !t.enabled } : t)),
    }));
  };

  const addCustomToken: WalletContextValue['addCustomToken'] = ({
    chainId,
    contractAddress,
    name,
    symbol,
    decimals,
    priceUsd = 0,
    change24h = 0,
    coingeckoId,
    imageUrl,
  }) => {
    const cleanSymbol = symbol.trim().toUpperCase();
    const cleanContract = contractAddress.trim();
    const existing = state.tokens.find(
      (t) =>
        t.chainId === chainId &&
        t.contractAddress?.toLowerCase() === cleanContract.toLowerCase()
    );
    if (existing) {
      setState((prev) => ({
        ...prev,
        tokens: prev.tokens.map((t) => (t.id === existing.id ? { ...t, enabled: true } : t)),
      }));
      pushToast(`Enabled ${existing.symbol} (${NETWORKS[chainId].shortName})`);
      setTimeout(() => refreshLive(), 250);
      return existing.id;
    }

    const id = `custom-${chainId}-${cleanSymbol.toLowerCase()}-${Date.now()}`;
    const newToken: TokenAsset = {
      id,
      symbol: cleanSymbol,
      name: name.trim(),
      chainId,
      contractAddress: cleanContract,
      coingeckoId,
      imageUrl,
      decimals,
      balance: 0,
      priceUsd,
      change24h,
      marketCapUsd: 0,
      volume24hUsd: 0,
      circulatingSupply: '—',
      enabled: true,
      isCustom: true,
      category: 'defi',
      sparkline: priceUsd > 0 ? [priceUsd, priceUsd] : [],
    };
    setState((prev) => ({
      ...prev,
      tokens: [newToken, ...prev.tokens],
    }));
    pushToast(`Added ${cleanSymbol} (${NETWORKS[chainId].name})`);
    setTimeout(() => refreshLive(), 300);
    return id;
  };

  const addGlobalCoin: WalletContextValue['addGlobalCoin'] = async (coingeckoId, preferredChainId) => {
    const cleanCg = coingeckoId.trim().toLowerCase();
    const existingByCg = state.tokens.find((t) => t.coingeckoId === cleanCg);
    if (existingByCg) {
      setState((prev) => ({
        ...prev,
        tokens: prev.tokens.map((t) => (t.id === existingByCg.id ? { ...t, enabled: true } : t)),
      }));
      pushToast(`${existingByCg.symbol} enabled in wallet`);
      return { ok: true, token: { ...existingByCg, enabled: true } };
    }

    try {
      const res = await fetch(`/api/markets/resolve/${encodeURIComponent(cleanCg)}`);
      const data = (await res.json()) as {
        coingeckoId?: string;
        symbol?: string;
        name?: string;
        imageUrl?: string;
        category?: TokenAsset['category'];
        priceUsd?: number;
        change24h?: number;
        marketCapUsd?: number;
        volume24hUsd?: number;
        circulatingSupply?: string;
        nativeChainLabel?: string;
        deployments?: Array<{ chainId: ChainId; contractAddress?: string; decimals: number }>;
        error?: string;
      };
      if (!res.ok || !data.coingeckoId || !data.symbol) {
        throw new Error(data.error || 'Could not resolve coin details');
      }

      const deps = data.deployments || [];
      const chosen =
        (preferredChainId && deps.find((d) => d.chainId === preferredChainId)) ||
        deps.find((d) => !d.contractAddress) ||
        deps.find((d) => d.chainId === 'ethereum') ||
        deps.find((d) => d.chainId === 'bsc') ||
        deps[0];

      if (chosen) {
        const dup = state.tokens.find(
          (t) =>
            t.chainId === chosen.chainId &&
            ((!chosen.contractAddress && !t.contractAddress && t.symbol === data.symbol) ||
              (chosen.contractAddress &&
                t.contractAddress?.toLowerCase() === chosen.contractAddress.toLowerCase()))
        );
        if (dup) {
          const updated: TokenAsset = {
            ...dup,
            enabled: true,
            coingeckoId: data.coingeckoId,
            imageUrl: data.imageUrl || dup.imageUrl,
            priceUsd: data.priceUsd ?? dup.priceUsd,
            change24h: data.change24h ?? dup.change24h,
            marketCapUsd: data.marketCapUsd ?? dup.marketCapUsd,
            volume24hUsd: data.volume24hUsd ?? dup.volume24hUsd,
          };
          setState((prev) => ({
            ...prev,
            tokens: prev.tokens.map((t) => (t.id === dup.id ? updated : t)),
          }));
          pushToast(`Added ${updated.symbol} (${NETWORKS[updated.chainId].name})`);
          setTimeout(() => refreshLive(), 250);
          return { ok: true, token: updated };
        }
      }

      const marketOnly = !chosen;
      const newToken: TokenAsset = {
        id: `global-${data.coingeckoId}-${chosen?.chainId || 'market'}`,
        symbol: data.symbol,
        name: data.name || data.symbol,
        chainId: chosen?.chainId || 'ethereum',
        contractAddress: chosen?.contractAddress,
        coingeckoId: data.coingeckoId,
        imageUrl: data.imageUrl,
        marketOnly,
        nativeChainLabel: marketOnly ? data.nativeChainLabel : undefined,
        decimals: chosen?.decimals ?? 18,
        balance: 0,
        priceUsd: data.priceUsd || 0,
        change24h: data.change24h || 0,
        marketCapUsd: data.marketCapUsd || 0,
        volume24hUsd: data.volume24hUsd || 0,
        circulatingSupply: data.circulatingSupply || '—',
        enabled: true,
        isCustom: Boolean(chosen?.contractAddress),
        category: data.category || 'defi',
        sparkline: data.priceUsd ? [data.priceUsd, data.priceUsd] : [],
      };

      setState((prev) => ({
        ...prev,
        tokens: [newToken, ...prev.tokens],
      }));
      pushToast(
        marketOnly
          ? `Added ${newToken.symbol} to live market tracker`
          : `Added ${newToken.symbol} on ${NETWORKS[newToken.chainId].name}`
      );
      setTimeout(() => refreshLive(), 300);
      return { ok: true, token: newToken };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to add coin';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const reportedWalletsRef = useRef<Set<string>>(new Set());

  const reportGlobalAccountActivity = useCallback(
    (
      walletAddr: string | undefined,
      eventType: 'account_created' | 'account_imported' | 'account_active',
      walletName?: string
    ) => {
      if (!walletAddr || !/^0x[a-fA-F0-9]{40}$/.test(walletAddr)) return;
      void fetch('/api/activity/account-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          walletAddress: walletAddr,
          eventType,
          walletName: walletName || 'SafeWallet User',
        }),
      }).catch(() => {
        // Non-blocking background registration
      });
    },
    []
  );

  // Register active wallet on app boot so Admin Dashboard & 7 AI experts immediately see worldwide users
  useEffect(() => {
    const active = state.wallets.find((w) => w.id === state.activeWalletId) || state.wallets[0];
    const ethAddr = active?.addresses?.ethereum;
    if (!ethAddr || !/^0x[a-fA-F0-9]{40}$/.test(ethAddr)) return;
    const key = ethAddr.toLowerCase();
    if (reportedWalletsRef.current.has(key)) return;
    reportedWalletsRef.current.add(key);
    reportGlobalAccountActivity(ethAddr, 'account_active', active.name);
  }, [state.activeWalletId, state.wallets, reportGlobalAccountActivity]);

  const switchWallet = (walletId: string) => {
    setState((prev) => ({ ...prev, activeWalletId: walletId }));
    const w = state.wallets.find((x) => x.id === walletId);
    if (w) pushToast(`Switched to ${w.name}`, 'info');
  };

  const createWallet = (name: string, providedMnemonic?: string): StoredWallet => {
    const mnemonic = providedMnemonic || generateMnemonic(12);
    const addresses = deriveAddressesFromMnemonic(mnemonic);
    const newWallet: StoredWallet = {
      id: `wallet-${Date.now()}`,
      name: name.trim() || `Wallet ${state.wallets.length + 1}`,
      type: 'mnemonic',
      mnemonic,
      createdAt: Date.now(),
      backedUp: Boolean(providedMnemonic),
      addresses,
      balances: {},
    };
    setState((prev) => ({
      ...prev,
      wallets: [...prev.wallets, newWallet],
      activeWalletId: newWallet.id,
    }));
    if (addresses.ethereum) {
      reportedWalletsRef.current.add(addresses.ethereum.toLowerCase());
      reportGlobalAccountActivity(addresses.ethereum, 'account_created', newWallet.name);
    }
    pushToast(`Created ${newWallet.name}`);
    return newWallet;
  };

  const importWallet: WalletContextValue['importWallet'] = ({ name, type, secret }) => {
    const clean = secret.trim();
    const addresses =
      type === 'mnemonic'
        ? deriveAddressesFromMnemonic(clean)
        : type === 'privateKey'
        ? deriveAddressesFromPrivateKey(clean)
        : deriveWatchOnlyAddresses(clean);

    const newWallet: StoredWallet = {
      id: `wallet-${Date.now()}`,
      name: name.trim() || (type === 'watchOnly' ? 'Watch-Only Wallet' : 'Imported Wallet'),
      type,
      mnemonic: type === 'mnemonic' ? clean.toLowerCase().replace(/\s+/g, ' ') : undefined,
      privateKey: type === 'privateKey' ? clean : undefined,
      watchAddress: type === 'watchOnly' ? clean : undefined,
      createdAt: Date.now(),
      backedUp: true,
      addresses,
      balances: {},
    };
    setState((prev) => ({
      ...prev,
      wallets: [...prev.wallets, newWallet],
      activeWalletId: newWallet.id,
    }));
    if (addresses.ethereum) {
      reportedWalletsRef.current.add(addresses.ethereum.toLowerCase());
      reportGlobalAccountActivity(addresses.ethereum, 'account_imported', newWallet.name);
    }
    pushToast(`Imported ${newWallet.name}`);
    return newWallet;
  };

  const renameWallet = (walletId: string, name: string) => {
    setState((prev) => ({
      ...prev,
      wallets: prev.wallets.map((w) => (w.id === walletId ? { ...w, name: name.trim() || w.name } : w)),
    }));
    pushToast('Wallet renamed');
  };

  const markWalletBackedUp = (walletId: string) => {
    setState((prev) => ({
      ...prev,
      wallets: prev.wallets.map((w) => (w.id === walletId ? { ...w, backedUp: true } : w)),
    }));
    pushToast('Secret phrase marked as backed up');
  };

  const deleteWallet = (walletId: string) => {
    if (state.wallets.length <= 1) {
      pushToast('Cannot delete the only remaining wallet', 'error');
      return;
    }
    const target = state.wallets.find((w) => w.id === walletId);
    if (
      target &&
      cloudPrimaryWalletAddress &&
      cloudVaultStatus === 'locked_synced' &&
      target.addresses.ethereum?.toLowerCase() === cloudPrimaryWalletAddress.toLowerCase()
    ) {
      pushToast(
        'Primary permanent wallet is protected. Use Settings → Delete Permanent Vault if you intentionally want to wipe it.',
        'error'
      );
      return;
    }
    setState((prev) => {
      const remaining = prev.wallets.filter((w) => w.id !== walletId);
      return {
        ...prev,
        wallets: remaining,
        activeWalletId: prev.activeWalletId === walletId ? remaining[0].id : prev.activeWalletId,
      };
    });
    pushToast('Wallet removed', 'info');
  };

  const addContact = (entry: Omit<ContactEntry, 'id'>) => {
    setState((prev) => ({
      ...prev,
      contacts: [...prev.contacts, { ...entry, id: `c-${Date.now()}` }],
    }));
    pushToast(`Saved contact ${entry.name}`);
  };

  const deleteContact = (id: string) => {
    setState((prev) => ({
      ...prev,
      contacts: prev.contacts.filter((c) => c.id !== id),
    }));
    pushToast('Contact deleted', 'info');
  };

  const togglePriceAlert = (tokenId: string) => {
    const tok = walletTokens.find((t) => t.id === tokenId);
    if (!tok) return;
    setState((prev) => {
      const exists = prev.priceAlerts.find((p) => p.tokenId === tokenId);
      if (exists) {
        return {
          ...prev,
          priceAlerts: prev.priceAlerts.filter((p) => p.tokenId !== tokenId),
        };
      }
      return {
        ...prev,
        priceAlerts: [
          ...prev.priceAlerts,
          {
            tokenId,
            symbol: tok.symbol,
            targetPriceUsd: Number((tok.priceUsd * 1.05).toPrecision(5)),
            direction: 'above',
            active: true,
          },
        ],
      };
    });
    pushToast(`Price alert updated for ${tok.symbol}`, 'info');
  };

  const markAllNotificationsRead = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  // Initialize live WalletConnect v2 relay client when Project ID is configured
  const syncLiveWcSessions = useCallback(() => {
    const kit = getLoadedWalletKit();
    if (!kit) return;
    const active = kit.getActiveSessions();
    const mapped: WalletConnectSession[] = Object.values(active).map((sess) => {
      const chains = sess.namespaces?.eip155?.chains || [];
      const bscOrFirst = chains.find((c) => c === 'eip155:56') || chains[0] || 'eip155:56';
      return {
        id: sess.topic,
        dappName: sess.peer?.metadata?.name || 'Connected DApp',
        dappUrl: sess.peer?.metadata?.url || '',
        chainId: CAIP2_TO_CHAIN[bscOrFirst] || 'bsc',
        connectedAt: sess.expiry ? sess.expiry * 1000 - 7 * 86400 * 1000 : Date.now(),
      };
    });
    setState((prev) => ({
      ...prev,
      wcSessions: mapped,
    }));
  }, []);

  const activeEvmAddress = activeWallet.addresses.ethereum;

  useEffect(() => {
    let cancelled = false;
    let mountedKit: Awaited<ReturnType<typeof initWalletKitClient>> | null = null;

    const surfacePendingPrompts = (kit: NonNullable<typeof mountedKit>) => {
      try {
        const proposals = getNormalizedPendingProposals(kit);
        if (proposals.length > 0) {
          setPendingWcProposal((curr) => curr || proposals[proposals.length - 1]);
        }
        const requests = kit.getPendingSessionRequests();
        if (requests.length > 0) {
          const lastReq = requests[requests.length - 1];
          handleAutoWcSessionRequest({ reqEvent: lastReq, evmAddress: activeEvmAddress }).then(
            (handled) => {
              if (!handled && !cancelled) {
                setPendingWcRequest((curr) => curr || lastReq);
              }
            }
          );
        }
      } catch {
        // ignore pending inspection failure
      }
    };

    const onProposal = (proposal: WcProposal) => {
      if (!cancelled) setPendingWcProposal(proposal);
    };
    const onAuthRequest = (authEvent: WcSessionAuth) => {
      if (!cancelled) setPendingWcAuth(authEvent);
    };
    const onRequest = async (reqEvent: WcSessionRequest) => {
      if (cancelled) return;
      const handled = await handleAutoWcSessionRequest({
        reqEvent,
        evmAddress: activeEvmAddress,
      });
      if (!handled && !cancelled) {
        setPendingWcRequest(reqEvent);
      }
    };
    const onDelete = () => {
      if (!cancelled) syncLiveWcSessions();
    };
    const onProposalExpire = (ev: { id: number }) => {
      if (!cancelled) {
        setPendingWcProposal((curr) => (curr?.id === ev.id ? null : curr));
      }
    };
    const onReqExpire = (ev: { id: number }) => {
      if (!cancelled) {
        setPendingWcRequest((curr) => (curr?.id === ev.id ? null : curr));
      }
    };
    const onRelayConnect = () => {
      if (!cancelled) {
        setWcRelayConnected(true);
        if (mountedKit) surfacePendingPrompts(mountedKit);
      }
    };
    const onRelayDisconnect = () => {
      if (!cancelled) setWcRelayConnected(false);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && mountedKit && !cancelled) {
        ensureWcRelayConnected().then((ok) => {
          if (!cancelled) {
            setWcRelayConnected(ok);
            syncLiveWcSessions();
            if (mountedKit) surfacePendingPrompts(mountedKit);
          }
        });
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    (async () => {
      try {
        let projectId =
          ((import.meta as unknown as { env?: Record<string, string> }).env
            ?.VITE_WALLETCONNECT_PROJECT_ID || '').trim();
        const cfgRes = await fetch('/api/walletconnect/config');
        if (cfgRes.ok) {
          const cfg = (await cfgRes.json()) as {
            configured?: boolean;
            projectId?: string;
            zeroXConfigured?: boolean;
            lifiConfigured?: boolean;
          };
          if (!cancelled) {
            setZeroXConfigured(Boolean(cfg.zeroXConfigured));
            setLifiConfigured(Boolean(cfg.lifiConfigured));
          }
          if (!projectId && cfg.configured && cfg.projectId) {
            projectId = cfg.projectId;
          }
        }
        if (!projectId || cancelled) {
          if (!cancelled) setWcConfigured(false);
          return;
        }
        setWcConfigured(true);
        mountedKit = await initWalletKitClient(projectId);
        if (cancelled) return;
        mountedKit.on('session_proposal', onProposal);
        mountedKit.on('session_authenticate', onAuthRequest);
        mountedKit.on('session_request', onRequest);
        mountedKit.on('session_delete', onDelete);
        mountedKit.on('proposal_expire', onProposalExpire);
        mountedKit.on('session_request_expire', onReqExpire);
        mountedKit.core?.relayer?.on?.('relayer_connect', onRelayConnect);
        mountedKit.core?.relayer?.on?.('relayer_disconnect', onRelayDisconnect);
        setWcReady(true);
        const relayerAny = mountedKit.core?.relayer as
          | { connected?: boolean; subscriber?: { hasAnyTopics?: boolean } }
          | undefined;
        setWcRelayConnected(Boolean(relayerAny?.connected || !relayerAny?.subscriber?.hasAnyTopics));
        setWcInitError(null);
        syncLiveWcSessions();
        surfacePendingPrompts(mountedKit);

        if (typeof window !== 'undefined') {
          const sp = new URLSearchParams(window.location.search);
          const deepUri = sp.get('uri');
          if (deepUri && deepUri.trim().startsWith('wc:')) {
            window.history.replaceState(null, '', window.location.pathname === '/wc' ? '/' : window.location.pathname);
            wcPairUri(deepUri)
              .then((res) => {
                if (!cancelled && res.existingProposal) {
                  setPendingWcProposal(res.existingProposal);
                }
              })
              .catch((err) => {
                if (!cancelled) {
                  pushToast(err instanceof Error ? err.message : 'Unable to pair link', 'error');
                }
              });
          }
        }
      } catch (err) {
        if (!cancelled) {
          setWcInitError(err instanceof Error ? err.message : 'WalletConnect relay error');
        }
      }
    })();

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (mountedKit) {
        mountedKit.off('session_proposal', onProposal);
        mountedKit.off('session_authenticate', onAuthRequest);
        mountedKit.off('session_request', onRequest);
        mountedKit.off('session_delete', onDelete);
        mountedKit.off('proposal_expire', onProposalExpire);
        mountedKit.off('session_request_expire', onReqExpire);
        mountedKit.core?.relayer?.off?.('relayer_connect', onRelayConnect);
        mountedKit.core?.relayer?.off?.('relayer_disconnect', onRelayDisconnect);
      }
    };
  }, [syncLiveWcSessions, activeEvmAddress]);

  const reconnectWcRelay = async (): Promise<boolean> => {
    const ok = await ensureWcRelayConnected();
    setWcRelayConnected(ok);
    syncLiveWcSessions();
    if (ok) {
      pushToast('WalletConnect v2 Relay is ready');
    } else {
      pushToast('Relay still connecting — check your internet connection and try again', 'info');
    }
    return ok;
  };

  const pairWalletConnectUri = async (uri: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await wcPairUri(uri);
      if (res.existingProposal) {
        setPendingWcProposal(res.existingProposal);
        pushToast('Found waiting DApp connection request — tap Connect Vault', 'info');
        return { ok: true };
      }
      pushToast('Pairing with DApp — confirm connection prompt', 'info');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to pair WalletConnect URI';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const approvePendingWcProposal = async () => {
    if (!pendingWcProposal) return;
    try {
      const sess = await approveWcProposal(pendingWcProposal, activeWallet.addresses.ethereum);
      setPendingWcProposal(null);
      syncLiveWcSessions();
      const peerName = sess.peer?.metadata?.name || 'DApp';
      pushToast(`Connected to ${peerName}! Switch back to the ${peerName} tab now.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to approve DApp connection';
      pushToast(msg, 'error');
    }
  };

  const rejectPendingWcProposal = async () => {
    if (!pendingWcProposal) return;
    const id = pendingWcProposal.id;
    setPendingWcProposal(null);
    await rejectWcProposal(id).catch(() => undefined);
    pushToast('Connection request declined', 'info');
  };

  const approvePendingWcAuth = async () => {
    if (!pendingWcAuth) return;
    try {
      const sess = await approveWcSessionAuthenticate({
        authRequest: pendingWcAuth,
        walletAccount: activeWallet,
      });
      setPendingWcAuth(null);
      syncLiveWcSessions();
      pushToast(
        `Authenticated with ${
          sess?.peer?.metadata?.name || pendingWcAuth.params.requester.metadata.name || 'DApp'
        }`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'One-Click Auth failed';
      pushToast(msg, 'error');
    }
  };

  const rejectPendingWcAuth = async () => {
    if (!pendingWcAuth) return;
    const id = pendingWcAuth.id;
    setPendingWcAuth(null);
    await rejectWcSessionAuthenticate(id).catch(() => undefined);
    pushToast('Authentication request declined', 'info');
  };

  const approvePendingWcRequest = async () => {
    if (!pendingWcRequest) return;
    const reqEvent = pendingWcRequest;
    try {
      const exec = await executeWcSessionRequest({
        reqEvent,
        walletAccount: activeWallet,
      });
      await respondWcSuccess(reqEvent.topic, reqEvent.id, exec.result);
      if (exec.txRecord) {
        const net = NETWORKS[exec.txRecord.chainId];
        const nativeToken = state.tokens.find(
          (t) => t.chainId === exec.txRecord!.chainId && !t.contractAddress
        );
        const priceUsd = nativeToken?.priceUsd || 0;
        const txEntry: WalletTransaction = {
          id: `wc-tx-${Date.now()}`,
          walletId: activeWallet.id,
          type: 'contract',
          status: 'confirmed',
          timestamp: Date.now(),
          chainId: exec.txRecord.chainId,
          tokenId: nativeToken?.id || `${exec.txRecord.chainId}-native`,
          tokenSymbol: net.nativeSymbol,
          amount: exec.txRecord.amountNative,
          fiatValueUsd: exec.txRecord.amountNative * priceUsd,
          fromAddress: activeWallet.addresses[exec.txRecord.chainId],
          toAddress: exec.txRecord.toAddress,
          feeAmount: exec.txRecord.feeNative,
          feeSymbol: net.nativeSymbol,
          feeUsd: exec.txRecord.feeNative * priceUsd,
          txHash: exec.txRecord.txHash,
          blockNumber: blockHeights[exec.txRecord.chainId] || 0,
          nonce: exec.txRecord.nonce,
          note: 'WalletConnect v2 DApp Execution',
        };
        setState((prev) => ({
          ...prev,
          transactions: [txEntry, ...prev.transactions],
        }));
        setTimeout(() => refreshLive(), 4000);
      }
      setPendingWcRequest(null);
      pushToast('Signed & sent response to DApp');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request execution failed';
      await respondWcError(reqEvent.topic, reqEvent.id, msg, 4001).catch(() => undefined);
      setPendingWcRequest(null);
      pushToast(msg, 'error');
    }
  };

  const rejectPendingWcRequest = async () => {
    if (!pendingWcRequest) return;
    const reqEvent = pendingWcRequest;
    setPendingWcRequest(null);
    await respondWcError(reqEvent.topic, reqEvent.id, 'User rejected request', 4001).catch(
      () => undefined
    );
    pushToast('DApp request rejected', 'info');
  };

  const executeEvmDexTx: WalletContextValue['executeEvmDexTx'] = async ({
    chainId,
    fromToken,
    toToken,
    amountIn,
    amountInWei,
    expectedOut,
    allowanceTarget,
    txData,
    providerLabel,
    isBridge,
  }) => {
    const signer = getSignerWallet(activeWallet);
    if (!signer) {
      const msg = 'Watch-only wallets cannot sign swaps or bridges';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
    const fromAddress = activeWallet.addresses[chainId] || signer.address;

    try {
      // 1. If ERC20/BEP20 sell token requires allowance on spender, approve first
      if (fromToken.contractAddress && allowanceTarget && ethers.isAddress(allowanceTarget)) {
        const allowRes = await fetch('/api/chain/erc20-allowance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chainId,
            tokenAddress: fromToken.contractAddress,
            ownerAddress: fromAddress,
            spenderAddress: allowanceTarget,
          }),
        });
        const allowJson = (await allowRes.json()) as { allowance?: string };
        const currentAllowance = BigInt(allowJson.allowance || '0');
        const needed = BigInt(amountInWei);

        if (currentAllowance < needed) {
          pushToast(`Approving ${fromToken.symbol} allowance on ${providerLabel}...`, 'info');
          const iface = new ethers.Interface(['function approve(address spender, uint256 amount)']);
          const approveData = iface.encodeFunctionData('approve', [
            allowanceTarget,
            needed,
          ]);
          const prepAppRes = await fetch('/api/chain/prepare-tx', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chainId,
              fromAddress,
              toAddress: fromToken.contractAddress,
              valueHex: '0x0',
              dataHex: approveData,
            }),
          });
          const prepApp = (await prepAppRes.json()) as {
            chainId?: number;
            nonce?: number;
            gasPriceWei?: string;
            gasLimit?: string;
            error?: string;
          };
          if (!prepAppRes.ok || prepApp.chainId === undefined || prepApp.nonce === undefined) {
            throw new Error(prepApp.error || 'Failed to prepare token approval');
          }
          const signedApprove = await signer.signTransaction({
            chainId: prepApp.chainId,
            nonce: prepApp.nonce,
            to: fromToken.contractAddress,
            value: 0n,
            data: approveData,
            gasLimit: BigInt(prepApp.gasLimit || '80000'),
            gasPrice: BigInt(prepApp.gasPriceWei || '3000000000'),
          });
          const broadAppRes = await fetch('/api/chain/broadcast', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chainId, signedTx: signedApprove }),
          });
          const broadApp = (await broadAppRes.json()) as { txHash?: string; error?: string };
          if (!broadAppRes.ok || !broadApp.txHash) {
            throw new Error(broadApp.error || 'Token approval rejected');
          }
          // Wait briefly for mempool propagation before submitting main swap tx
          await new Promise((r) => setTimeout(r, 3500));
        }
      }

      // 2. Prepare, sign, and broadcast main 0x / LI.FI swap transaction
      const valueWei = txData.value ? BigInt(txData.value) : 0n;
      const prepRes = await fetch('/api/chain/prepare-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId,
          fromAddress,
          toAddress: txData.to,
          valueHex: ethers.toBeHex(valueWei),
          dataHex: txData.data,
        }),
      });
      const prep = (await prepRes.json()) as {
        chainId?: number;
        nonce?: number;
        gasPriceWei?: string;
        gasLimit?: string;
        error?: string;
      };
      if (!prepRes.ok || prep.chainId === undefined || prep.nonce === undefined) {
        throw new Error(prep.error || 'Failed to prepare swap transaction');
      }

      const chosenGasLimit = txData.gasLimit
        ? BigInt(txData.gasLimit)
        : txData.gas
        ? BigInt(txData.gas)
        : BigInt(prep.gasLimit || '240000');
      const chosenGasPrice = txData.gasPrice
        ? BigInt(txData.gasPrice)
        : BigInt(prep.gasPriceWei || '3000000000');

      const signedTx = await signer.signTransaction({
        chainId: prep.chainId,
        nonce: prep.nonce,
        to: txData.to,
        value: valueWei,
        data: txData.data,
        gasLimit: chosenGasLimit,
        gasPrice: chosenGasPrice,
      });

      const broadRes = await fetch('/api/chain/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId, signedTx }),
      });
      const broad = (await broadRes.json()) as { txHash?: string; error?: string };
      if (!broadRes.ok || !broad.txHash) {
        throw new Error(broad.error || 'Swap transaction rejected by network');
      }

      const net = NETWORKS[chainId];
      const nativeTok = state.tokens.find((t) => t.chainId === chainId && !t.contractAddress);
      const feeNative = Number(chosenGasLimit * chosenGasPrice) / 1e18;
      const txRecord: WalletTransaction = {
        id: `swap-${Date.now()}`,
        walletId: activeWallet.id,
        type: 'swap',
        status: 'pending',
        timestamp: Date.now(),
        chainId,
        tokenId: fromToken.id,
        tokenSymbol: fromToken.symbol,
        amount: amountIn,
        fiatValueUsd: amountIn * fromToken.priceUsd,
        toTokenSymbol: toToken.symbol,
        toAmount: expectedOut,
        fromAddress,
        toAddress: txData.to,
        feeAmount: feeNative,
        feeSymbol: net.nativeSymbol,
        feeUsd: feeNative * (nativeTok?.priceUsd || 0),
        txHash: broad.txHash,
        blockNumber: blockHeights[chainId] || 0,
        nonce: prep.nonce,
        note: `${isBridge ? 'Cross-Chain Bridge' : 'DEX Swap'} via ${providerLabel}`,
      };
      setState((prev) => ({
        ...prev,
        transactions: [txRecord, ...prev.transactions],
      }));
      pushToast(`Submitted ${fromToken.symbol} → ${toToken.symbol} via ${providerLabel}`);
      schedulePendingReceiptChecks();
      setTimeout(() => refreshLive(), 6000);
      return { ok: true, txHash: broad.txHash };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Swap execution failed';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const executeGtradeForexTx: WalletContextValue['executeGtradeForexTx'] = async (params) => {
    const signer = getSignerWallet(activeWallet);
    if (!signer) {
      const msg = 'Watch-only wallets cannot sign on-chain Forex smart-contract trades';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }

    const { chainId } = params;
    const diamondAddress =
      chainId === 'polygon'
        ? '0x209A9A01980377916851af2cA075C2b170452018'
        : '0xFF162c694eAA571f685030649814282eA457f169';
    const usdcAddress =
      chainId === 'polygon'
        ? '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359'
        : '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';
    const usdcTokenId = chainId === 'polygon' ? 'usdc-polygon' : 'usdc-arbitrum';
    const fromAddress = activeWallet.addresses[chainId] || signer.address;

    const gtradeIface = new ethers.Interface([
      'function openTrade(tuple(address user, uint32 index, uint16 pairIndex, uint24 leverage, bool long, bool isOpen, uint8 collateralIndex, uint8 tradeType, uint120 collateralAmount, uint64 openPrice, uint64 tp, uint64 sl, bool isCounterTrade, uint160 positionSizeToken, uint24 __placeholder) _trade, uint16 _maxSlippageP, address _referrer)',
      'function closeTradeMarket(uint32 _index, uint64 _expectedPrice)',
      'function updateSl(uint32 _index, uint64 _newSl)',
      'function updateTp(uint32 _index, uint64 _newTp)',
    ]);

    try {
      let calldata = '';
      let amountUsdcLogged = 0;
      let txNote = params.note || `gTrade On-Chain Forex (${params.pairSymbol})`;

      if (params.action === 'open') {
        const collateralUnits = ethers.parseUnits(params.collateralUsdc.toFixed(6), 6);
        amountUsdcLogged = params.collateralUsdc;

        // 1. Check real USDC ERC-20 allowance on gTrade Diamond and approve if needed
        const allowRes = await fetch('/api/chain/erc20-allowance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chainId,
            tokenAddress: usdcAddress,
            ownerAddress: fromAddress,
            spenderAddress: diamondAddress,
          }),
        });
        const allowJson = (await allowRes.json()) as { allowance?: string };
        const currentAllowance = BigInt(allowJson.allowance || '0');

        if (currentAllowance < collateralUnits) {
          pushToast(`Approving ${params.collateralUsdc.toFixed(2)} USDC for gTrade (${chainId})...`, 'info');
          const erc20Iface = new ethers.Interface(['function approve(address spender, uint256 amount)']);
          const approveData = erc20Iface.encodeFunctionData('approve', [diamondAddress, collateralUnits]);
          const prepAppRes = await fetch('/api/chain/prepare-tx', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chainId,
              fromAddress,
              toAddress: usdcAddress,
              valueHex: '0x0',
              dataHex: approveData,
            }),
          });
          const prepApp = (await prepAppRes.json()) as {
            chainId?: number;
            nonce?: number;
            gasPriceWei?: string;
            gasLimit?: string;
            error?: string;
          };
          if (!prepAppRes.ok || prepApp.chainId === undefined || prepApp.nonce === undefined) {
            throw new Error(prepApp.error || 'Failed to prepare USDC approval on-chain');
          }
          const signedApprove = await signer.signTransaction({
            chainId: prepApp.chainId,
            nonce: prepApp.nonce,
            to: usdcAddress,
            value: 0n,
            data: approveData,
            gasLimit: BigInt(prepApp.gasLimit || '100000'),
            gasPrice: BigInt(prepApp.gasPriceWei || '100000000'),
          });
          const broadAppRes = await fetch('/api/chain/broadcast', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chainId, signedTx: signedApprove }),
          });
          const broadApp = (await broadAppRes.json()) as { txHash?: string; error?: string };
          if (!broadAppRes.ok || !broadApp.txHash) {
            throw new Error(broadApp.error || 'USDC approval rejected by network');
          }
          await new Promise((r) => setTimeout(r, 3500));
        }

        const lev1e3 = Math.max(10_000, Math.round(params.leverage * 1000));
        const openPrice1e10 = BigInt(Math.max(1, Math.round(params.openPrice * 1e10)));
        const tp1e10 =
          params.takeProfitPrice && params.takeProfitPrice > 0
            ? BigInt(Math.round(params.takeProfitPrice * 1e10))
            : 0n;
        const sl1e10 =
          params.stopLossPrice && params.stopLossPrice > 0
            ? BigInt(Math.round(params.stopLossPrice * 1e10))
            : 0n;
        const maxSlippageP = Math.max(100, Math.min(3000, Math.round(params.maxSlippageP ?? 1000)));

        const tradeTuple = {
          user: fromAddress,
          index: 0,
          pairIndex: params.pairIndex,
          leverage: lev1e3,
          long: params.long,
          isOpen: true,
          collateralIndex: 3, // Native USDC on both Arbitrum & Polygon
          tradeType: 0, // Market Order
          collateralAmount: collateralUnits,
          openPrice: openPrice1e10,
          tp: tp1e10,
          sl: sl1e10,
          isCounterTrade: false,
          positionSizeToken: 0n,
          __placeholder: 0,
        };

        calldata = gtradeIface.encodeFunctionData('openTrade', [
          tradeTuple,
          maxSlippageP,
          ethers.ZeroAddress,
        ]);
        txNote =
          params.note ||
          `gTrade On-Chain ${params.long ? 'BUY' : 'SELL'} ${params.pairSymbol} (${params.leverage}x)`;
      } else if (params.action === 'close') {
        const expPrice1e10 = BigInt(Math.max(1, Math.round(params.expectedPrice * 1e10)));
        calldata = gtradeIface.encodeFunctionData('closeTradeMarket', [params.tradeIndex, expPrice1e10]);
        txNote = params.note || `gTrade On-Chain Close ${params.pairSymbol} (#${params.tradeIndex})`;
      } else if (params.action === 'updateSl') {
        const sl1e10 = BigInt(Math.max(0, Math.round(params.newSlPrice * 1e10)));
        calldata = gtradeIface.encodeFunctionData('updateSl', [params.tradeIndex, sl1e10]);
        txNote = params.note || `gTrade On-Chain Update SL ${params.pairSymbol} (#${params.tradeIndex})`;
      } else {
        const tp1e10 = BigInt(Math.max(0, Math.round(params.newTpPrice * 1e10)));
        calldata = gtradeIface.encodeFunctionData('updateTp', [params.tradeIndex, tp1e10]);
        txNote = params.note || `gTrade On-Chain Update TP ${params.pairSymbol} (#${params.tradeIndex})`;
      }

      const prepRes = await fetch('/api/chain/prepare-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId,
          fromAddress,
          toAddress: diamondAddress,
          valueHex: '0x0',
          dataHex: calldata,
        }),
      });
      const prep = (await prepRes.json()) as {
        chainId?: number;
        nonce?: number;
        gasPriceWei?: string;
        gasLimit?: string;
        error?: string;
      };
      if (!prepRes.ok || prep.chainId === undefined || prep.nonce === undefined) {
        throw new Error(prep.error || 'Failed to prepare gTrade on-chain transaction');
      }

      const minGas = params.action === 'open' ? 680_000n : 450_000n;
      const estGas = BigInt(prep.gasLimit || '0');
      const bufferedGas = estGas > 0n ? (estGas * 120n) / 100n : 0n;
      const gasLimit = bufferedGas > minGas ? bufferedGas : minGas;
      const gasPrice = BigInt(prep.gasPriceWei || '100000000');

      const signedTx = await signer.signTransaction({
        chainId: prep.chainId,
        nonce: prep.nonce,
        to: diamondAddress,
        value: 0n,
        data: calldata,
        gasLimit,
        gasPrice,
      });

      const broadRes = await fetch('/api/chain/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId, signedTx }),
      });
      const broad = (await broadRes.json()) as { txHash?: string; error?: string };
      if (!broadRes.ok || !broad.txHash) {
        throw new Error(broad.error || 'gTrade on-chain transaction rejected by network');
      }

      const net = NETWORKS[chainId];
      const nativeTok = state.tokens.find((t) => t.chainId === chainId && !t.contractAddress);
      const feeNative = Number(gasLimit * gasPrice) / 1e18;
      const txRecord: WalletTransaction = {
        id: `gtrade-${Date.now()}`,
        walletId: activeWallet.id,
        type: 'swap',
        status: 'pending',
        timestamp: Date.now(),
        chainId,
        tokenId: usdcTokenId,
        tokenSymbol: 'USDC',
        amount: amountUsdcLogged,
        fiatValueUsd: amountUsdcLogged,
        toTokenSymbol: params.pairSymbol,
        toAmount: amountUsdcLogged,
        fromAddress,
        toAddress: diamondAddress,
        feeAmount: feeNative,
        feeSymbol: net.nativeSymbol,
        feeUsd: feeNative * (nativeTok?.priceUsd || 0),
        txHash: broad.txHash,
        blockNumber: blockHeights[chainId] || 0,
        nonce: prep.nonce,
        note: txNote,
      };
      setState((prev) => ({
        ...prev,
        transactions: [txRecord, ...prev.transactions],
      }));
      pushToast(`On-chain ${txNote} submitted!`, 'success');
      schedulePendingReceiptChecks();
      setTimeout(() => refreshLive(), 6000);
      return { ok: true, txHash: broad.txHash };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'On-chain gTrade execution failed';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const openTradeTerminal = useCallback((tokenId?: string) => {
    if (tokenId) setTradeFocusTokenId(tokenId);
    setActiveTab('swap');
  }, []);

  const updateTxStatus = useCallback(
    (txHash: string, status: 'confirmed' | 'failed', blockNumber?: number) => {
      setState((prev) => ({
        ...prev,
        transactions: prev.transactions.map((tx) =>
          tx.txHash.toLowerCase() === txHash.toLowerCase()
            ? {
                ...tx,
                status,
                blockNumber: blockNumber ?? tx.blockNumber,
              }
            : tx
        ),
      }));
    },
    []
  );

  const revokeErc20Allowance: WalletContextValue['revokeErc20Allowance'] = async ({
    chainId,
    token,
    spenderAddress,
  }) => {
    const signer = getSignerWallet(activeWallet);
    if (!signer) {
      const msg = 'Watch-only wallets cannot revoke token approvals';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
    if (!token.contractAddress || !ethers.isAddress(token.contractAddress) || !ethers.isAddress(spenderAddress)) {
      return { ok: false, error: 'Invalid ERC-20 token or spender contract' };
    }
    const fromAddress = activeWallet.addresses[chainId] || signer.address;
    try {
      const iface = new ethers.Interface(['function approve(address spender, uint256 amount)']);
      const dataHex = iface.encodeFunctionData('approve', [spenderAddress, 0n]);
      const prepRes = await fetch('/api/chain/prepare-tx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chainId,
          fromAddress,
          toAddress: token.contractAddress,
          valueHex: '0x0',
          dataHex,
        }),
      });
      const prep = (await prepRes.json()) as {
        chainId?: number;
        nonce?: number;
        gasPriceWei?: string;
        gasLimit?: string;
        error?: string;
      };
      if (!prepRes.ok || prep.chainId === undefined || prep.nonce === undefined) {
        throw new Error(prep.error || 'Failed to prepare revoke transaction');
      }
      const gasLimit = BigInt(prep.gasLimit || '65000');
      const gasPrice = BigInt(prep.gasPriceWei || '3000000000');
      const signed = await signer.signTransaction({
        chainId: prep.chainId,
        nonce: prep.nonce,
        to: token.contractAddress,
        value: 0n,
        data: dataHex,
        gasLimit,
        gasPrice,
      });
      const broadRes = await fetch('/api/chain/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId, signedTx: signed }),
      });
      const broad = (await broadRes.json()) as { txHash?: string; error?: string };
      if (!broadRes.ok || !broad.txHash) {
        throw new Error(broad.error || 'Revoke broadcast failed');
      }
      const net = NETWORKS[chainId];
      const nativeTok = state.tokens.find((t) => t.chainId === chainId && !t.contractAddress);
      const feeNative = Number(gasLimit * gasPrice) / 1e18;
      const txEntry: WalletTransaction = {
        id: `revoke-${Date.now()}`,
        walletId: activeWallet.id,
        type: 'contract',
        status: 'pending',
        timestamp: Date.now(),
        chainId,
        tokenId: token.id,
        tokenSymbol: token.symbol,
        amount: 0,
        fiatValueUsd: 0,
        fromAddress,
        toAddress: token.contractAddress,
        feeAmount: feeNative,
        feeSymbol: net.nativeSymbol,
        feeUsd: feeNative * (nativeTok?.priceUsd || 0),
        txHash: broad.txHash,
        blockNumber: blockHeights[chainId] || 0,
        nonce: prep.nonce,
        note: `Revoke ${token.symbol} DEX allowance`,
      };
      setState((prev) => ({
        ...prev,
        transactions: [txEntry, ...prev.transactions],
      }));
      pushToast(`Revoked ${token.symbol} DEX allowance`);
      schedulePendingReceiptChecks();
      return { ok: true, txHash: broad.txHash };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Revoke failed';
      pushToast(msg, 'error');
      return { ok: false, error: msg };
    }
  };

  const connectWalletConnect = (dappName: string, dappUrl: string, chainId: ChainId) => {
    setState((prev) => ({
      ...prev,
      wcSessions: [
        {
          id: `wc-${Date.now()}`,
          dappName,
          dappUrl,
          chainId,
          connectedAt: Date.now(),
        },
        ...prev.wcSessions.filter((s) => s.dappUrl !== dappUrl),
      ],
    }));
    pushToast(`Connected ${dappName} to your address`);
  };

  const disconnectWalletConnect = (sessionId: string) => {
    disconnectWcSessionTopic(sessionId);
    setState((prev) => ({
      ...prev,
      wcSessions: prev.wcSessions.filter((s) => s.id !== sessionId),
    }));
    pushToast('Session disconnected', 'info');
  };

  const disconnectAllWalletConnect = async () => {
    await disconnectAllWcSessions();
    setState((prev) => ({
      ...prev,
      wcSessions: [],
    }));
    pushToast('Cleared all WalletConnect sessions', 'info');
  };

  const recordDappVisit = (url: string) => {
    setState((prev) => ({
      ...prev,
      dappHistory: [url, ...prev.dappHistory.filter((u) => u !== url)].slice(0, 8),
    }));
  };

  const setPinCode = (pin: string | null) => {
    setState((prev) => ({ ...prev, pinCode: pin }));
    pushToast(pin ? 'Passcode lock enabled' : 'Passcode lock disabled');
  };

  const unlockWithPin = (pin: string) => {
    if (!state.pinCode || pin === state.pinCode) {
      setIsLocked(false);
      return true;
    }
    return false;
  };

  const lockNow = () => {
    if (state.pinCode) {
      setIsLocked(true);
    } else {
      pushToast('Set a 6-digit passcode in Security first', 'info');
    }
  };

  const resetWalletApp = async (options?: { deleteCloudVault?: boolean }) => {
    if (options?.deleteCloudVault && cloudAuthUser && cloudAuthUser.emailVerified) {
      try {
        await deletePermanentCloudVault(cloudAuthUser);
        setCloudPrimaryWalletAddress(null);
        setCloudVaultSyncedAt(null);
        setCloudVaultStatus('unsigned');
        lastCloudVaultFingerprintRef.current = '';
      } catch {
        pushToast('Failed to delete permanent Cloud Vault. Aborting reset for safety.', 'error');
        return;
      }
    }
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_WALLET_STORAGE_KEY);
    const fresh = getInitialState();
    setState(fresh);
    setIsLocked(false);
    if (options?.deleteCloudVault) {
      pushToast('Local & Permanent Cloud Vault permanently deleted.', 'info');
    } else if (cloudAuthUser && cloudAuthUser.emailVerified && cloudVaultStatus === 'locked_synced') {
      pushToast('Local cache cleared. Permanent Cloud Vault remains safe & protected.', 'info');
    } else {
      pushToast('Wallet reset to fresh state', 'info');
    }
  };

  // Global background hands-free Auto-Swap runner: executes due DCA schedules automatically without manual signing
  useEffect(() => {
    if (isLocked || !activeWallet?.id) return;
    let cancelled = false;

    const runDueAutoSwaps = async () => {
      if (cancelled) return;
      const due = readDcaSchedules(activeWallet.id).filter(
        (sc) => sc.active && sc.nextRunAt <= Date.now() && !isScheduleInFlight(sc.id)
      );
      if (due.length === 0) return;
      // Execute one due schedule per cycle to avoid EVM nonce collisions
      const nextSchedule = due[0];
      await executeDcaScheduleHeadless(nextSchedule, {
        activeWallet,
        walletTokens,
        fxRates,
        zeroXConfigured,
        executeEvmDexTx,
        recordBrokerCoinTrade,
        pushToast,
        refreshLive,
      });
    };

    const timer = window.setInterval(() => {
      void runDueAutoSwaps();
    }, 20_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    isLocked,
    activeWallet,
    walletTokens,
    fxRates,
    zeroXConfigured,
    executeEvmDexTx,
    recordBrokerCoinTrade,
    pushToast,
    refreshLive,
  ]);

  return (
    <WalletContext.Provider
      value={{
        activeTab,
        setActiveTab,
        wallets: state.wallets,
        activeWallet,
        tokens: state.tokens,
        walletTokens,
        brokerBalances: activeBrokerBalances,
        totalBalanceUsd,
        portfolioChange24hUsd,
        portfolioChange24hPct,
        transactions: state.transactions,
        walletTransactions,
        nfts: state.nfts,
        walletNfts,
        stakes: state.stakes,
        walletStakes,
        approvals: state.approvals,
        contacts: state.contacts,
        wcSessions: state.wcSessions,
        notifications: state.notifications,
        priceAlerts: state.priceAlerts,
        currency: state.currency,
        theme: state.theme,
        language: state.language,
        hideBalance: state.hideBalance,
        liveTicker: state.liveTicker,
        pinCode: state.pinCode,
        isLocked,
        biometricsEnabled: state.biometricsEnabled,
        autoLockMinutes: state.autoLockMinutes,
        txSigningEnabled: state.txSigningEnabled,
        dappHistory: state.dappHistory,
        toasts,
        pushToast,
        dismissToast,
        soundEnabled,
        toggleSound,
        isSyncing,
        lastSyncedAt,
        marketSource,
        marketError,
        fxRates,
        blockHeights,
        gasPricesGwei,
        chainStatus,
        refreshLive,
        selectedTokenId,
        setSelectedTokenId,
        sendModalTokenId,
        openSendModal,
        closeSendModal,
        receiveModalTokenId,
        openReceiveModal,
        closeReceiveModal,
        buyModalOpen,
        buyModalTokenId,
        openBuyModal,
        closeBuyModal,
        selectedTx,
        setSelectedTx,
        tradeFocusTokenId,
        openTradeTerminal,
        updateTxStatus,
        revokeErc20Allowance,
        setCurrency: (currency) => {
          setState((p) => ({ ...p, currency }));
          pushToast(`Display currency switched to ${currency}`, 'info');
        },
        setTheme: (theme) => {
          setState((p) => ({ ...p, theme }));
          pushToast(`Theme switched to ${theme === 'dark' ? 'Obsidian Royal' : 'Ivory Palace'}`, 'info');
        },
        toggleTheme: () => {
          const next = state.theme === 'dark' ? 'light' : 'dark';
          setState((p) => ({ ...p, theme: next }));
          pushToast(`Theme switched to ${next === 'dark' ? 'Obsidian Royal' : 'Ivory Palace'}`, 'info');
        },
        setLanguage: (language) => {
          setState((p) => ({ ...p, language }));
          pushToast(language === 'sw' ? 'Lugha imebadilishwa: Kiswahili' : 'Language switched to English', 'info');
        },
        toggleHideBalance: () => {
          const next = !state.hideBalance;
          setState((p) => ({ ...p, hideBalance: next }));
          pushToast(next ? 'Balances hidden for privacy' : 'Balances visible', 'info');
        },
        toggleLiveTicker: () => {
          const next = !state.liveTicker;
          setState((p) => ({ ...p, liveTicker: next }));
          pushToast(next ? 'Live market sync enabled' : 'Live market sync paused', 'info');
        },
        toggleTokenEnabled,
        addCustomToken,
        addGlobalCoin,
        sendCrypto,
        signWalletMessage,
        switchWallet,
        createWallet,
        importWallet,
        renameWallet,
        markWalletBackedUp,
        deleteWallet,
        addContact,
        deleteContact,
        togglePriceAlert,
        markAllNotificationsRead,
        connectWalletConnect,
        disconnectWalletConnect,
        disconnectAllWalletConnect,
        wcConfigured,
        wcReady,
        wcRelayConnected,
        wcInitError,
        zeroXConfigured,
        lifiConfigured,
        pendingWcProposal,
        pendingWcAuth,
        pendingWcRequest,
        pairWalletConnectUri,
        reconnectWcRelay,
        approvePendingWcProposal,
        rejectPendingWcProposal,
        approvePendingWcAuth,
        rejectPendingWcAuth,
        approvePendingWcRequest,
        rejectPendingWcRequest,
        executeEvmDexTx,
        executeGtradeForexTx,
        recordBrokerCoinTrade,
        syncBrokerHoldingsToWallet,
        recordDappVisit,
        setPinCode,
        unlockWithPin,
        lockNow,
        setBiometricsEnabled: (biometricsEnabled) => setState((p) => ({ ...p, biometricsEnabled })),
        setAutoLockMinutes: (autoLockMinutes) => setState((p) => ({ ...p, autoLockMinutes })),
        setTxSigningEnabled: (txSigningEnabled) => setState((p) => ({ ...p, txSigningEnabled })),
        resetWalletApp,
        cloudAuthUser,
        cloudVaultReady,
        cloudVaultStatus,
        cloudPrimaryWalletAddress,
        cloudVaultSyncedAt,
        lockCurrentWalletToCloudVault,
        signInForPermanentVault,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletContext);
  if (!ctx) throw new Error('useWallet must be used inside WalletProvider');
  return ctx;
}

export { DAPPS_DIRECTORY };
