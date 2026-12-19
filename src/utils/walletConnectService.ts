import { Core } from '@walletconnect/core';
import { WalletKit, WalletKitTypes } from '@reown/walletkit';
import {
  buildApprovedNamespaces,
  buildAuthObject,
  getSdkError,
  populateAuthPayload,
} from '@walletconnect/utils';
import { ethers } from 'ethers';
import { ChainId } from '../types/wallet';
import { NETWORKS } from '../catalog/seedWallet';
import { getSignerWallet } from './cryptoEngine';

export const CAIP2_TO_CHAIN: Record<string, ChainId> = {
  'eip155:56': 'bsc',
  'eip155:1': 'ethereum',
  'eip155:42161': 'arbitrum',
  'eip155:137': 'polygon',
  'eip155:43114': 'avalanche',
};

export const EXTRA_CAIP2_LABELS: Record<string, { name: string; nativeSymbol: string; numericChainId: number }> = {
  'eip155:8453': { name: 'Base', nativeSymbol: 'ETH', numericChainId: 8453 },
  'eip155:10': { name: 'Optimism', nativeSymbol: 'ETH', numericChainId: 10 },
  'eip155:204': { name: 'opBNB', nativeSymbol: 'BNB', numericChainId: 204 },
  'eip155:59144': { name: 'Linea', nativeSymbol: 'ETH', numericChainId: 59144 },
};

export const NUMERIC_TO_CHAIN: Record<number, ChainId> = {
  56: 'bsc',
  1: 'ethereum',
  42161: 'arbitrum',
  137: 'polygon',
  43114: 'avalanche',
};

export const SUPPORTED_WC_CHAINS = [
  ...Object.keys(CAIP2_TO_CHAIN),
  ...Object.keys(EXTRA_CAIP2_LABELS),
];

export const SUPPORTED_NUMERIC_EVM_CHAINS = new Set<number>([
  1, 56, 137, 42161, 43114, 8453, 10, 204, 59144,
]);

export const SUPPORTED_WC_METHODS = [
  'eth_sendTransaction',
  'eth_signTransaction',
  'personal_sign',
  'eth_sign',
  'eth_signTypedData',
  'eth_signTypedData_v3',
  'eth_signTypedData_v4',
  'eth_accounts',
  'eth_requestAccounts',
  'eth_chainId',
  'net_version',
  'wallet_getCapabilities',
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
];

export const AUTO_RESPONDER_WC_METHODS = new Set<string>([
  'eth_accounts',
  'eth_requestAccounts',
  'eth_chainId',
  'net_version',
  'wallet_getCapabilities',
  'wallet_switchEthereumChain',
  'wallet_addEthereumChain',
]);

export const SUPPORTED_WC_EVENTS = ['accountsChanged', 'chainChanged'];

export type WcProposal = WalletKitTypes.SessionProposal;
export type WcSessionRequest = WalletKitTypes.SessionRequest;
export type WcSessionAuth = WalletKitTypes.SessionAuthenticate;
export type WalletKitInstance = Awaited<ReturnType<typeof WalletKit.init>>;
export type WcSessionStruct = ReturnType<WalletKitInstance['getActiveSessions']>[string];

let kitInstance: WalletKitInstance | null = null;
let initPromise: Promise<WalletKitInstance> | null = null;
let activeProjectId = '';

export function getLoadedWalletKit(): WalletKitInstance | null {
  return kitInstance;
}

export async function initWalletKitClient(projectId: string): Promise<WalletKitInstance> {
  const cleanId = projectId.trim();
  if (!cleanId) {
    throw new Error('WalletConnect Project ID is not configured');
  }
  if (kitInstance && activeProjectId === cleanId) {
    return kitInstance;
  }
  if (initPromise && activeProjectId === cleanId) {
    return initPromise;
  }

  activeProjectId = cleanId;
  initPromise = (async () => {
    const core = new Core({
      projectId: cleanId,
    });
    const appOrigin =
      typeof window !== 'undefined' ? window.location.origin : 'https://aratraders.space';
    const kit = await WalletKit.init({
      core,
      metadata: {
        name: 'Aratraders',
        description: 'Aratraders Institutional AI Trading, Multi-Chain Wallet & SW88 Cards',
        url: appOrigin,
        icons: [`${appOrigin}/favicon.ico`],
      },
    });
    kitInstance = kit;
    return kit;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export function isWcRelayStandbyReady(): boolean {
  if (!kitInstance) return false;
  const relayer = kitInstance.core?.relayer as
    | { connected?: boolean; subscriber?: { hasAnyTopics?: boolean } }
    | undefined;
  if (!relayer) return false;
  return Boolean(relayer.connected || !relayer.subscriber?.hasAnyTopics);
}

export async function ensureWcRelayConnected(): Promise<boolean> {
  if (!kitInstance) return false;
  try {
    const relayer = kitInstance.core?.relayer as
      | (typeof kitInstance.core.relayer & { subscriber?: { hasAnyTopics?: boolean } })
      | undefined;
    if (!relayer) return false;
    if (relayer.connected) return true;

    // @walletconnect/core intentionally uses lazy WS opening: when there are 0 topics/sessions,
    // transportOpen() is a no-op until pair() subscribes to the first topic. Standby == Ready!
    if (!relayer.subscriber?.hasAnyTopics) {
      return true;
    }

    await Promise.race([
      (async () => {
        await relayer.restartTransport();
        // Wait briefly for WebSocket handshake if restartTransport resolves before open
        const deadline = Date.now() + 2800;
        while (!relayer.connected && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 120));
        }
      })(),
      new Promise<void>((resolve) => setTimeout(resolve, 3500)),
    ]);

    return Boolean(kitInstance.core?.relayer?.connected);
  } catch {
    return false;
  }
}

export function normalizeWcUri(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('wc:')) return trimmed;
  if (trimmed.startsWith('wc://')) return trimmed.replace(/^wc:\/\//, 'wc:');
  try {
    const parsed = new URL(trimmed);
    const inner = parsed.searchParams.get('uri');
    if (inner) {
      const decoded = decodeURIComponent(inner).trim();
      if (decoded.startsWith('wc:')) return decoded;
      if (decoded.startsWith('wc://')) return decoded.replace(/^wc:\/\//, 'wc:');
    }
  } catch {
    // not a URL
  }
  const idx = trimmed.indexOf('wc:');
  if (idx >= 0) return trimmed.slice(idx).trim();
  return trimmed;
}

export function isCompleteWcUri(rawInput: string): boolean {
  const clean = normalizeWcUri(rawInput);
  return /^wc:[^@]+@2\?/.test(clean) && clean.includes('symKey=');
}

/**
 * Strip `expiryTimestamp` from a WalletConnect v2 URI before passing to Core.pair().
 * Why: If a user's phone/browser clock is skewed ahead of the DApp's clock (or slightly past 5m
 * while the DApp QR session is still open on the relay), Core.pair() rejects locally BEFORE ever
 * attempting to subscribe on the relay. Removing expiryTimestamp lets the live relay decide.
 */
function stripUriExpiryParam(cleanUri: string): string {
  const qIdx = cleanUri.indexOf('?');
  if (qIdx < 0) return cleanUri;
  try {
    const prefix = cleanUri.slice(0, qIdx);
    const params = new URLSearchParams(cleanUri.slice(qIdx + 1));
    if (!params.has('expiryTimestamp')) return cleanUri;
    params.delete('expiryTimestamp');
    const qs = params.toString();
    return qs ? `${prefix}?${qs}` : prefix;
  } catch {
    return cleanUri;
  }
}

function extractWcTopic(cleanUri: string): string {
  const m = cleanUri.match(/^wc:([^@]+)@2\?/);
  return m?.[1] || '';
}

export function getNormalizedPendingProposals(kit: WalletKitInstance): WcProposal[] {
  return Object.values(kit.getPendingSessionProposals()).map((p) => ({
    id: p.id,
    params: p,
    verifyContext: {
      verified: {
        verifyUrl: '',
        validation: 'UNKNOWN' as const,
        origin: p.proposer?.metadata?.url || '',
      },
    },
  }));
}

async function pruneDuplicateOriginSessions(keepTopic: string, peerUrl?: string): Promise<void> {
  if (!kitInstance || !peerUrl) return;
  let targetOrigin = '';
  try {
    targetOrigin = new URL(peerUrl).origin;
  } catch {
    targetOrigin = peerUrl.trim().toLowerCase();
  }
  if (!targetOrigin) return;

  const active = kitInstance.getActiveSessions();
  for (const sess of Object.values(active)) {
    if (sess.topic === keepTopic) continue;
    const sessUrl = sess.peer?.metadata?.url || '';
    let sessOrigin = '';
    try {
      sessOrigin = new URL(sessUrl).origin;
    } catch {
      sessOrigin = sessUrl.trim().toLowerCase();
    }
    if (sessOrigin && sessOrigin === targetOrigin) {
      await kitInstance
        .disconnectSession({
          topic: sess.topic,
          reason: getSdkError('USER_DISCONNECTED'),
        })
        .catch(() => undefined);
    }
  }
}

export async function pairWalletConnectUri(uri: string): Promise<{ existingProposal?: WcProposal }> {
  const clean = normalizeWcUri(uri);
  if (!clean.startsWith('wc:')) {
    throw new Error('Paste a valid WalletConnect v2 link starting with wc:');
  }
  if (!kitInstance && initPromise) {
    await initPromise;
  }
  if (!kitInstance) {
    throw new Error('WalletConnect v2 relay is not initialized yet');
  }

  // Strip local expiryTimestamp so phone clock skew never falsely blocks a valid live QR code
  const pairableUri = stripUriExpiryParam(clean);
  const topic = extractWcTopic(pairableUri);

  // Only restart transport proactively if there are existing topics with a dropped socket;
  // when 0 topics exist, pair() itself adds the pairing topic and opens the WebSocket immediately.
  const relayer = kitInstance.core?.relayer as
    | (typeof kitInstance.core.relayer & { subscriber?: { hasAnyTopics?: boolean } })
    | undefined;
  if (relayer?.subscriber?.hasAnyTopics && !relayer.connected) {
    await ensureWcRelayConnected().catch(() => false);
  }

  try {
    await kitInstance.pair({ uri: pairableUri });
    const pending = getNormalizedPendingProposals(kitInstance);
    if (pending.length > 0) {
      return { existingProposal: pending[pending.length - 1] };
    }
    return {};
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/pairing already exists/i.test(msg)) {
      const pending = getNormalizedPendingProposals(kitInstance);
      if (pending.length > 0) {
        return { existingProposal: pending[pending.length - 1] };
      }
      // Clear stale cached pairing for this topic and retry once before telling user to refresh QR
      if (topic) {
        try {
          await kitInstance.core.pairing.disconnect({ topic }).catch(() => undefined);
          await kitInstance.pair({ uri: pairableUri });
          const retried = getNormalizedPendingProposals(kitInstance);
          if (retried.length > 0) {
            return { existingProposal: retried[retried.length - 1] };
          }
          return {};
        } catch {
          // fall through to clear user guidance
        }
      }
      throw new Error(
        'That WalletConnect QR code was already used or closed — close (X) the WalletConnect popup on the DApp, reopen it to generate a NEW QR code, and paste the fresh link.'
      );
    }
    throw err;
  }
}

export async function approveWcProposal(
  proposal: WcProposal,
  evmAddress: string
): Promise<WcSessionStruct> {
  if (!kitInstance) throw new Error('WalletKit not initialized');
  if (!ethers.isAddress(evmAddress)) {
    throw new Error('Active vault does not have a valid EVM address');
  }
  await ensureWcRelayConnected();

  const checksumAddr = ethers.getAddress(evmAddress);
  // Dynamically include every EVM chain (eip155:*) requested by the DApp (e.g. Arbitrum 42161,
  // BSC 56, Base 8453, etc.) alongside our default chains so any EVM DApp connects seamlessly.
  const reqChains = proposal.params.requiredNamespaces?.eip155?.chains || [];
  const optChains = proposal.params.optionalNamespaces?.eip155?.chains || [];
  const dynamicChains = Array.from(
    new Set([
      ...SUPPORTED_WC_CHAINS,
      ...reqChains.filter((c) => /^eip155:\d+$/.test(c)),
      ...optChains.filter((c) => /^eip155:\d+$/.test(c)),
    ])
  );
  const reqMethods = proposal.params.requiredNamespaces?.eip155?.methods || [];
  const optMethods = proposal.params.optionalNamespaces?.eip155?.methods || [];
  const dynamicMethods = Array.from(
    new Set([...SUPPORTED_WC_METHODS, ...reqMethods, ...optMethods])
  );
  const accounts = dynamicChains.map((chain) => `${chain}:${checksumAddr}`);

  const approvedNamespaces = buildApprovedNamespaces({
    proposal: proposal.params,
    supportedNamespaces: {
      eip155: {
        chains: dynamicChains,
        methods: dynamicMethods,
        events: SUPPORTED_WC_EVENTS,
        accounts,
      },
    },
  });

  const session = await kitInstance.approveSession({
    id: proposal.id,
    namespaces: approvedNamespaces,
  });

  await pruneDuplicateOriginSessions(session.topic, proposal.params.proposer?.metadata?.url).catch(
    () => undefined
  );

  return session;
}

export async function rejectWcProposal(proposalId: number): Promise<void> {
  if (!kitInstance) return;
  await kitInstance.rejectSession({
    id: proposalId,
    reason: getSdkError('USER_REJECTED'),
  });
}

export async function approveWcSessionAuthenticate(params: {
  authRequest: WcSessionAuth;
  walletAccount: {
    type: 'mnemonic' | 'privateKey' | 'watchOnly';
    mnemonic?: string;
    privateKey?: string;
    addresses: Record<ChainId, string>;
  };
}): Promise<WcSessionStruct | null> {
  if (!kitInstance) throw new Error('WalletKit not initialized');
  const { authRequest, walletAccount } = params;
  const signer = getSignerWallet(walletAccount);
  if (!signer) {
    throw new Error('Watch-only wallets cannot sign One-Click Auth messages');
  }
  await ensureWcRelayConnected();

  const checksumAddr = ethers.getAddress(signer.address);
  const requestedChains = (authRequest.params.authPayload.chains || []).filter((c) =>
    /^eip155:\d+$/.test(c)
  );
  const chainsToApprove =
    requestedChains.length > 0 ? requestedChains : ['eip155:42161', 'eip155:56', 'eip155:1'];
  const primaryChain = chainsToApprove[0] || 'eip155:1';
  const iss = `did:pkh:${primaryChain}:${checksumAddr}`;

  const authPayload = populateAuthPayload({
    authPayload: authRequest.params.authPayload,
    chains: chainsToApprove,
    methods: SUPPORTED_WC_METHODS,
  });
  const message = kitInstance.formatAuthMessage({
    request: authPayload,
    iss,
  });
  const signature = await signer.signMessage(message);
  const authObj = buildAuthObject(authPayload, { t: 'eip191', s: signature }, iss);

  const res = await kitInstance.approveSessionAuthenticate({
    id: authRequest.id,
    auths: [authObj],
  });
  if (res?.session) {
    await pruneDuplicateOriginSessions(
      res.session.topic,
      authRequest.params.requester?.metadata?.url
    ).catch(() => undefined);
  }
  return res?.session || null;
}

export async function rejectWcSessionAuthenticate(authId: number): Promise<void> {
  if (!kitInstance) return;
  await kitInstance.rejectSessionAuthenticate({
    id: authId,
    reason: getSdkError('USER_REJECTED'),
  });
}

export async function disconnectWcSessionTopic(topic: string): Promise<void> {
  if (!kitInstance) return;
  try {
    await kitInstance.disconnectSession({
      topic,
      reason: getSdkError('USER_DISCONNECTED'),
    });
  } catch {
    // Session may already be expired/closed remotely
  }
}

export async function disconnectAllWcSessions(): Promise<void> {
  if (!kitInstance) return;
  const active = kitInstance.getActiveSessions();
  await Promise.allSettled(
    Object.keys(active).map((topic) =>
      kitInstance!.disconnectSession({
        topic,
        reason: getSdkError('USER_DISCONNECTED'),
      })
    )
  );
}

export async function respondWcSuccess(topic: string, id: number, result: unknown): Promise<void> {
  if (!kitInstance) throw new Error('WalletKit not initialized');
  await ensureWcRelayConnected();
  await kitInstance.respondSessionRequest({
    topic,
    response: {
      id,
      jsonrpc: '2.0',
      result,
    },
  });
}

export async function respondWcError(
  topic: string,
  id: number,
  message = 'User rejected request',
  code = 4001
): Promise<void> {
  if (!kitInstance) return;
  await ensureWcRelayConnected();
  await kitInstance.respondSessionRequest({
    topic,
    response: {
      id,
      jsonrpc: '2.0',
      error: {
        code,
        message,
      },
    },
  });
}

export async function handleAutoWcSessionRequest(params: {
  reqEvent: WcSessionRequest;
  evmAddress: string;
}): Promise<boolean> {
  const { reqEvent, evmAddress } = params;
  const { topic, id, params: evParams } = reqEvent;
  const { method, params: rpcParams } = evParams.request;
  if (!AUTO_RESPONDER_WC_METHODS.has(method)) {
    return false;
  }

  const caip2 = evParams.chainId || 'eip155:56';
  const parsedNumeric = Number(caip2.split(':')[1] || 56);
  const numericChain = Number.isFinite(parsedNumeric) ? parsedNumeric : 56;
  const checksumAddr = ethers.isAddress(evmAddress) ? ethers.getAddress(evmAddress) : evmAddress;

  try {
    if (method === 'eth_accounts' || method === 'eth_requestAccounts') {
      await respondWcSuccess(topic, id, [checksumAddr]);
      return true;
    }
    if (method === 'eth_chainId') {
      await respondWcSuccess(topic, id, `0x${numericChain.toString(16)}`);
      return true;
    }
    if (method === 'net_version') {
      await respondWcSuccess(topic, id, String(numericChain));
      return true;
    }
    if (method === 'wallet_getCapabilities') {
      const caps: Record<string, Record<string, { supported: boolean }>> = {};
      for (const ch of SUPPORTED_WC_CHAINS) {
        const num = Number(ch.split(':')[1]);
        if (Number.isFinite(num)) {
          caps[`0x${num.toString(16)}`] = { atomicBatch: { supported: false } };
        }
      }
      await respondWcSuccess(topic, id, caps);
      return true;
    }
    if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain') {
      const arr = Array.isArray(rpcParams) ? rpcParams : [];
      const targetHex = String((arr[0] as { chainId?: string })?.chainId || '0x38');
      const targetNum = targetHex.startsWith('0x') ? parseInt(targetHex, 16) : Number(targetHex);
      if (!SUPPORTED_NUMERIC_EVM_CHAINS.has(targetNum)) {
        await respondWcError(topic, id, `Chain ${targetNum} is not supported in this vault`, 4902);
        return true;
      }
      if (kitInstance) {
        await kitInstance
          .emitSessionEvent({
            topic,
            chainId: `eip155:${targetNum}`,
            event: { name: 'chainChanged', data: targetNum },
          })
          .catch(() => undefined);
      }
      await respondWcSuccess(topic, id, null);
      return true;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Auto RPC response failed';
    await respondWcError(topic, id, msg, -32603).catch(() => undefined);
    return true;
  }

  return false;
}

function decodeSignMessagePayload(raw: string): string | Uint8Array {
  if (!raw) return '';
  if (raw.startsWith('0x') && /^0x[0-9a-fA-F]*$/.test(raw)) {
    try {
      const bytes = ethers.getBytes(raw);
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return ethers.getBytes(raw);
    }
  }
  return raw;
}

export function decodeSignMessageDisplay(raw: string): string {
  const decoded = decodeSignMessagePayload(raw);
  if (typeof decoded === 'string') return decoded;
  return ethers.hexlify(decoded);
}

export interface WcRequestPreview {
  title: string;
  method: string;
  chainId: ChainId;
  numericChainId: number;
  chainName: string;
  nativeSymbol: string;
  toAddress?: string;
  valueNative?: string;
  dataHex?: string;
  messageText?: string;
  requiresSigningKey: boolean;
}

function getChainPresentation(caip2: string): {
  chainId: ChainId;
  numericChainId: number;
  chainName: string;
  nativeSymbol: string;
} {
  const chainId = CAIP2_TO_CHAIN[caip2];
  if (chainId) {
    const net = NETWORKS[chainId];
    return {
      chainId,
      numericChainId: Number(caip2.split(':')[1] || 56),
      chainName: net.name,
      nativeSymbol: net.nativeSymbol,
    };
  }
  const extra = EXTRA_CAIP2_LABELS[caip2];
  if (extra) {
    return {
      chainId: 'ethereum',
      numericChainId: extra.numericChainId,
      chainName: extra.name,
      nativeSymbol: extra.nativeSymbol,
    };
  }
  const fallbackNum = Number(caip2.split(':')[1] || 56) || 56;
  return {
    chainId: 'bsc',
    numericChainId: fallbackNum,
    chainName: NETWORKS.bsc.name,
    nativeSymbol: NETWORKS.bsc.nativeSymbol,
  };
}

export function buildWcRequestPreview(reqEvent: WcSessionRequest): WcRequestPreview {
  const { params } = reqEvent;
  const caip2 = params.chainId || 'eip155:56';
  const pres = getChainPresentation(caip2);
  const { method, params: rpcParams } = params.request;

  if (method === 'eth_sendTransaction' || method === 'eth_signTransaction') {
    const tx = (Array.isArray(rpcParams) ? rpcParams[0] : rpcParams) as {
      to?: string;
      value?: string;
      data?: string;
    };
    const wei = tx?.value ? BigInt(tx.value) : 0n;
    return {
      title: method === 'eth_signTransaction' ? 'Sign DApp Transaction' : 'Confirm DApp Transaction',
      method,
      ...pres,
      toAddress: tx?.to || 'Contract Deployment',
      valueNative: ethers.formatEther(wei),
      dataHex: tx?.data || '0x',
      requiresSigningKey: true,
    };
  }

  if (method === 'personal_sign' || method === 'eth_sign') {
    const arr = Array.isArray(rpcParams) ? rpcParams : [];
    const rawMsg =
      method === 'personal_sign' ? String(arr[0] || '') : String(arr[1] || arr[0] || '');
    return {
      title: 'Sign Personal Message',
      method,
      ...pres,
      messageText: decodeSignMessageDisplay(rawMsg),
      requiresSigningKey: true,
    };
  }

  if (
    method === 'eth_signTypedData' ||
    method === 'eth_signTypedData_v3' ||
    method === 'eth_signTypedData_v4'
  ) {
    const arr = Array.isArray(rpcParams) ? rpcParams : [];
    const rawTyped =
      typeof arr[1] === 'string' ? arr[1] : JSON.stringify(arr[1] || arr[0], null, 2);
    let formatted = rawTyped;
    try {
      const parsed = JSON.parse(rawTyped) as { domain?: { name?: string }; message?: unknown };
      formatted = JSON.stringify(parsed, null, 2);
    } catch {
      // keep raw
    }
    return {
      title: 'Sign EIP-712 Typed Data',
      method,
      ...pres,
      messageText: formatted,
      requiresSigningKey: true,
    };
  }

  return {
    title: 'DApp RPC Request',
    method,
    ...pres,
    messageText: JSON.stringify(rpcParams, null, 2),
    requiresSigningKey: false,
  };
}

export async function executeWcSessionRequest(params: {
  reqEvent: WcSessionRequest;
  walletAccount: {
    type: 'mnemonic' | 'privateKey' | 'watchOnly';
    mnemonic?: string;
    privateKey?: string;
    addresses: Record<ChainId, string>;
  };
}): Promise<{
  result: unknown;
  txRecord?: {
    chainId: ChainId;
    toAddress: string;
    amountNative: number;
    feeNative: number;
    txHash: string;
    nonce: number;
  };
}> {
  const { reqEvent, walletAccount } = params;
  const { params: evParams } = reqEvent;
  const caip2 = evParams.chainId || 'eip155:56';
  const pres = getChainPresentation(caip2);
  const { method, params: rpcParams } = evParams.request;

  const signer = getSignerWallet(walletAccount);
  if (!signer) {
    throw new Error('Watch-only wallets cannot sign transactions or messages');
  }

  if (method === 'personal_sign' || method === 'eth_sign') {
    const arr = Array.isArray(rpcParams) ? rpcParams : [];
    const rawMsg =
      method === 'personal_sign' ? String(arr[0] || '') : String(arr[1] || arr[0] || '');
    const sig = await signer.signMessage(decodeSignMessagePayload(rawMsg));
    return { result: sig };
  }

  if (
    method === 'eth_signTypedData' ||
    method === 'eth_signTypedData_v3' ||
    method === 'eth_signTypedData_v4'
  ) {
    const arr = Array.isArray(rpcParams) ? rpcParams : [];
    const payloadRaw = arr[1] ?? arr[0];
    const parsed =
      typeof payloadRaw === 'string'
        ? (JSON.parse(payloadRaw) as {
            domain: ethers.TypedDataDomain;
            types: Record<string, ethers.TypedDataField[]>;
            message: Record<string, unknown>;
          })
        : (payloadRaw as {
            domain: ethers.TypedDataDomain;
            types: Record<string, ethers.TypedDataField[]>;
            message: Record<string, unknown>;
          });
    const cleanTypes = { ...(parsed.types || {}) };
    delete cleanTypes.EIP712Domain;
    const sig = await signer.signTypedData(parsed.domain || {}, cleanTypes, parsed.message || {});
    return { result: sig };
  }

  if (method === 'eth_sendTransaction' || method === 'eth_signTransaction') {
    const txParam = (Array.isArray(rpcParams) ? rpcParams[0] : rpcParams) as {
      from?: string;
      to?: string;
      value?: string;
      data?: string;
      gas?: string;
      gasLimit?: string;
      gasPrice?: string;
    };
    const fromAddress = walletAccount.addresses.ethereum || signer.address;
    if (!txParam?.to || !ethers.isAddress(txParam.to)) {
      throw new Error('Invalid destination contract or recipient address');
    }
    const valueWei = txParam.value ? BigInt(txParam.value) : 0n;
    const valueHex = ethers.toBeHex(valueWei);
    const dataHex = txParam.data || '0x';

    const prepRes = await fetch('/api/chain/prepare-tx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chainId: pres.chainId,
        evmChainId: pres.numericChainId,
        fromAddress,
        toAddress: txParam.to,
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
    if (!prepRes.ok || prep.chainId === undefined || prep.nonce === undefined) {
      throw new Error(prep.error || 'Failed to prepare DApp transaction');
    }

    const chosenGasLimit = txParam.gasLimit
      ? BigInt(txParam.gasLimit)
      : txParam.gas
      ? BigInt(txParam.gas)
      : BigInt(prep.gasLimit || '150000');
    const chosenGasPrice = txParam.gasPrice
      ? BigInt(txParam.gasPrice)
      : BigInt(prep.gasPriceWei || '3000000000');

    const signedTx = await signer.signTransaction({
      chainId: prep.chainId,
      nonce: prep.nonce,
      to: txParam.to,
      value: valueWei,
      data: dataHex,
      gasLimit: chosenGasLimit,
      gasPrice: chosenGasPrice,
    });

    if (method === 'eth_signTransaction') {
      return { result: signedTx };
    }

    const broadRes = await fetch('/api/chain/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chainId: pres.chainId,
        evmChainId: pres.numericChainId,
        signedTx,
      }),
    });
    const broad = (await broadRes.json()) as { txHash?: string; error?: string };
    if (!broadRes.ok || !broad.txHash) {
      throw new Error(broad.error || 'Network rejected DApp transaction');
    }

    const feeNative = Number(chosenGasLimit * chosenGasPrice) / 1e18;
    const amountNative = Number(ethers.formatEther(valueWei));

    return {
      result: broad.txHash,
      txRecord: {
        chainId: pres.chainId,
        toAddress: txParam.to,
        amountNative,
        feeNative,
        txHash: broad.txHash,
        nonce: prep.nonce,
      },
    };
  }

  throw new Error(`Unsupported WalletConnect method: ${method}`);
}
