import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
  GambaProvider,
  NATIVE_MINT,
  PROGRAM_ID,
  decodeGame,
  getGameAddress,
  getGameHash,
  getPlayerAddress,
  getPoolAddress,
  getUserWsolAccount,
  parseResult,
  unwrapSol,
  wrapSol,
  type GambaProviderWallet,
  type GameResult,
} from 'gamba-core-v2';
import { getSolanaSecretKey64 } from './cryptoEngine';

export type GambaTokenSymbol = 'SOL' | 'USDC';
export type GambaSignerMode = 'safewallet' | 'phantom' | 'solflare';

export type GambaGameId =
  | 'crash'
  | 'plinko'
  | 'mines'
  | 'dice'
  | 'flip'
  | 'hilo'
  | 'roulette'
  | 'blackjack'
  | 'slots';

export const GAMBA_PLATFORM_CREATOR_ADDRESS =
  'BxDgniYwqkx9CG6XfnFQfUQi5UoPhWS6YScpsnLCwZaK';
export const GAMBA_DEFAULT_CREATOR_FEE = 0.02; // 2%
export const GAMBA_JACKPOT_FEE = 0.001; // 0.1%

export const GAMBA_TOKENS: Record<
  GambaTokenSymbol,
  {
    symbol: GambaTokenSymbol;
    name: string;
    mint: string;
    decimals: number;
    defaultWager: number;
    quickBets: number[];
  }
> = {
  SOL: {
    symbol: 'SOL',
    name: 'Solana (SOL)',
    mint: NATIVE_MINT.toBase58(),
    decimals: 9,
    defaultWager: 0.02,
    quickBets: [0.01, 0.05, 0.1, 0.25],
  },
  USDC: {
    symbol: 'USDC',
    name: 'USD Coin (SPL)',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    decimals: 6,
    defaultWager: 2,
    quickBets: [1, 5, 10, 25],
  },
};

export const GAMBA_PROGRAM_ID = PROGRAM_ID.toBase58();

export interface SolanaExternalProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: PublicKey | null;
  connect: () => Promise<{ publicKey: PublicKey }>;
  disconnect?: () => Promise<void>;
  signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
  signAllTransactions: <T extends Transaction | VersionedTransaction>(txs: T[]) => Promise<T[]>;
}

declare global {
  interface Window {
    solana?: SolanaExternalProvider;
    phantom?: { solana?: SolanaExternalProvider };
    solflare?: SolanaExternalProvider;
  }
}

export function getGambaConnection(): Connection {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://127.0.0.1:3000';
  return new Connection(`${origin}/api/casino/solana-rpc`, {
    commitment: 'confirmed',
    confirmTransactionInitialTimeout: 45_000,
  });
}

/**
 * SafeWallet Non-Custodial Solana Signer Adapter
 * Wraps the active SafeWallet BIP39 Ed25519 Keypair into a GambaProviderWallet
 * so Gamba V2 Smart Contract transactions are signed locally in browser memory.
 */
export function createSafeWalletSolanaSigner(mnemonic: string): {
  wallet: GambaProviderWallet;
  keypair: Keypair;
  address: string;
} {
  const { secretKey, address } = getSolanaSecretKey64(mnemonic);
  const keypair = Keypair.fromSecretKey(secretKey);

  const wallet: GambaProviderWallet = {
    publicKey: keypair.publicKey,
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T): Promise<T> => {
      if (tx instanceof VersionedTransaction) {
        tx.sign([keypair]);
      } else {
        tx.partialSign(keypair);
      }
      return tx;
    },
    signAllTransactions: async <T extends Transaction | VersionedTransaction>(
      txs: T[]
    ): Promise<T[]> => {
      return txs.map((tx) => {
        if (tx instanceof VersionedTransaction) {
          tx.sign([keypair]);
        } else {
          tx.partialSign(keypair);
        }
        return tx;
      });
    },
  };

  return { wallet, keypair, address };
}

export function detectExternalSolanaWallets(): { phantom: boolean; solflare: boolean } {
  if (typeof window === 'undefined') return { phantom: false, solflare: false };
  return {
    phantom: Boolean(window.phantom?.solana?.isPhantom || window.solana?.isPhantom),
    solflare: Boolean(window.solflare?.isSolflare),
  };
}

export async function connectExternalSolanaSigner(
  providerName: 'phantom' | 'solflare'
): Promise<{ wallet: GambaProviderWallet; address: string }> {
  if (typeof window === 'undefined') {
    throw new Error('Browser environment required for external Solana wallets.');
  }
  const provider =
    providerName === 'phantom'
      ? window.phantom?.solana || (window.solana?.isPhantom ? window.solana : undefined)
      : window.solflare;

  if (!provider) {
    throw new Error(
      providerName === 'phantom'
        ? 'Phantom wallet not detected. Install Phantom or use your built-in SafeWallet Solana vault.'
        : 'Solflare wallet not detected. Install Solflare or use your built-in SafeWallet Solana vault.'
    );
  }

  const resp = await provider.connect();
  const pk = resp?.publicKey || provider.publicKey;
  if (!pk) {
    throw new Error('Wallet connection was cancelled.');
  }

  const wallet: GambaProviderWallet = {
    publicKey: pk,
    signTransaction: (tx) => provider.signTransaction(tx),
    signAllTransactions: (txs) => provider.signAllTransactions(txs),
  };

  return { wallet, address: pk.toBase58() };
}

export interface SolanaWalletBalances {
  solNative: number;
  wsolWrapped: number;
  solTotalPlayable: number;
  usdcSpl: number;
}

export async function fetchSolanaCasinoBalances(
  addressStr: string
): Promise<SolanaWalletBalances> {
  if (!addressStr) {
    return { solNative: 0, wsolWrapped: 0, solTotalPlayable: 0, usdcSpl: 0 };
  }
  try {
    const conn = getGambaConnection();
    const owner = new PublicKey(addressStr);
    const usdcMint = new PublicKey(GAMBA_TOKENS.USDC.mint);
    const wsolAta = getUserWsolAccount(owner);
    const usdcAta = getAssociatedTokenAddressSync(usdcMint, owner);

    const [lamports, wsolBal, usdcBal] = await Promise.all([
      conn.getBalance(owner, 'confirmed').catch(() => 0),
      conn.getTokenAccountBalance(wsolAta, 'confirmed').catch(() => null),
      conn.getTokenAccountBalance(usdcAta, 'confirmed').catch(() => null),
    ]);

    const solNative = lamports / 1e9;
    const wsolWrapped = Number(wsolBal?.value?.uiAmount ?? 0);
    const usdcSpl = Number(usdcBal?.value?.uiAmount ?? 0);

    return {
      solNative,
      wsolWrapped,
      solTotalPlayable: solNative + wsolWrapped,
      usdcSpl,
    };
  } catch {
    return { solNative: 0, wsolWrapped: 0, solTotalPlayable: 0, usdcSpl: 0 };
  }
}

export interface GambaOnChainPlayOutcome {
  ok: boolean;
  signature?: string;
  solscanUrl?: string;
  result?: {
    resultIndex: number;
    resultNumber: number;
    betLength: number;
    wagerUi: number;
    payoutUi: number;
    profitUi: number;
    multiplier: number;
    rngSeed: string;
    rngSeedHash: string;
    clientSeed: string;
    nonce: number;
    gameHash: string;
    nextRngSeedHashed: string | null;
    jackpotWinUi: number;
  };
  error?: string;
}

export interface GambaOnChainFairState {
  initialized: boolean;
  gamePda: string;
  nextRngSeedHashed: string | null;
  nextNonce: number;
  lastRngSeed: string | null;
  lastRngSeedHash: string | null;
  lastClientSeed: string | null;
  lastNonce: number | null;
  lastGameHash: string | null;
  lastResultNumber: number | null;
  lastResultIndex: number | null;
  lastBetLength: number | null;
  lastCrashPoint: number | null;
}

/**
 * Generates a cryptographically strong random client seed for Gamba V2 provably-fair VRF.
 */
export function generateClientSeed(): string {
  const arr = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a 32-byte (64-char hex) server/RNG seed for local Preview Provably Fair commit-reveal.
 */
export function generatePreviewServerSeed(): string {
  const arr = new Uint8Array(32);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Computes standard SHA-256 hex digest (64 lowercase hex chars) using Web Crypto.
 */
export async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Computes the official Gamba V2 game hash: HMAC-SHA256(key = rngSeed, message = `${clientSeed}-${nonce}`).
 */
export async function computeGambaGameHash(
  rngSeed: string,
  clientSeed: string,
  nonce: number
): Promise<string> {
  return getGameHash(rngSeed, clientSeed, nonce);
}

/**
 * Official Gamba V2 on-chain outcome derivation from the 64-char hex gameHash:
 * resultNumber = parseInt(gameHash.slice(0, 5), 16), resultIndex = resultNumber % betLength.
 */
export function deriveGambaResultFromHash(
  gameHash: string,
  betLength: number
): { resultNumber: number; resultIndex: number } {
  const clean = gameHash.trim().toLowerCase();
  const resultNumber = parseInt(clean.slice(0, 5), 16);
  const safeNum = Number.isFinite(resultNumber) ? resultNumber : 0;
  const len = Math.max(1, Math.floor(betLength));
  return { resultNumber: safeNum, resultIndex: safeNum % len };
}

/**
 * Exact deterministic Crash Point for Gamba V2 On-Chain Crash (100 slots):
 * Matches buildCrashBet(target) win/loss boundary 100% identically and depends ONLY on gameHash.
 */
export function deriveOnChainCrashPointFromHash(gameHash: string): number {
  const { resultIndex } = deriveGambaResultFromHash(gameHash, 100);
  const raw = 100 / (resultIndex + 1);
  return Number(Math.min(25, Math.max(1.0, raw)).toFixed(2));
}

/**
 * Exact deterministic 52-bit Spribe-style Crash Point from a 64-char hex HMAC-SHA256 gameHash
 * (used for Interactive Preview Crash so copying gameHash & verifying reproduces the EXACT multiplier).
 */
export function derivePreviewCrashPointFromHash(gameHash: string): number {
  const clean = gameHash.trim().toLowerCase();
  if (!/^[0-9a-f]{13,}$/.test(clean)) return 1.0;
  const h = parseInt(clean.slice(0, 13), 16);
  const e = Math.pow(2, 52);
  if (!Number.isFinite(h) || h % 50 === 0) return 1.0;
  const raw = Math.floor(((100 * e - h) / (e - h)) * 0.98) / 100;
  return Number(Math.min(25, Math.max(1.01, raw)).toFixed(2));
}

/**
 * Reads the player's REAL on-chain Gamba V2 Game PDA account from Solana Mainnet
 * to retrieve the committed nextRngSeedHashed (SHA-256 of next round's RNG seed)
 * and the last settled round's revealed rngSeed, clientSeed, nonce, and exact HMAC-SHA256 gameHash.
 */
export async function fetchOnChainGambaProvablyFairState(
  addressStr: string
): Promise<GambaOnChainFairState> {
  if (!addressStr) {
    return {
      initialized: false,
      gamePda: '',
      nextRngSeedHashed: null,
      nextNonce: 0,
      lastRngSeed: null,
      lastRngSeedHash: null,
      lastClientSeed: null,
      lastNonce: null,
      lastGameHash: null,
      lastResultNumber: null,
      lastResultIndex: null,
      lastBetLength: null,
      lastCrashPoint: null,
    };
  }
  try {
    const conn = getGambaConnection();
    const owner = new PublicKey(addressStr);
    const gamePda = getGameAddress(owner);
    const info = await conn.getAccountInfo(gamePda, 'confirmed').catch(() => null);
    if (!info) {
      return {
        initialized: false,
        gamePda: gamePda.toBase58(),
        nextRngSeedHashed: null,
        nextNonce: 0,
        lastRngSeed: null,
        lastRngSeedHash: null,
        lastClientSeed: null,
        lastNonce: null,
        lastGameHash: null,
        lastResultNumber: null,
        lastResultIndex: null,
        lastBetLength: null,
        lastCrashPoint: null,
      };
    }
    const decoded = decodeGame(info);
    if (!decoded) {
      return {
        initialized: false,
        gamePda: gamePda.toBase58(),
        nextRngSeedHashed: null,
        nextNonce: 0,
        lastRngSeed: null,
        lastRngSeedHash: null,
        lastClientSeed: null,
        lastNonce: null,
        lastGameHash: null,
        lastResultNumber: null,
        lastResultIndex: null,
        lastBetLength: null,
        lastCrashPoint: null,
      };
    }

    const nextNonce = decoded.nonce.toNumber();
    const nextRngSeedHashed =
      typeof decoded.nextRngSeedHashed === 'string' && decoded.nextRngSeedHashed.length > 0
        ? decoded.nextRngSeedHashed
        : null;
    const lastRngSeed =
      typeof decoded.rngSeed === 'string' && decoded.rngSeed.length > 0 ? decoded.rngSeed : null;
    const lastClientSeed =
      typeof decoded.clientSeed === 'string' && decoded.clientSeed.length > 0
        ? decoded.clientSeed
        : null;
    const lastNonce = nextNonce > 0 ? nextNonce - 1 : null;
    const lastBetLength = Array.isArray(decoded.bet) ? decoded.bet.length : null;
    const lastResultIndex =
      decoded.result && typeof decoded.result.toNumber === 'function'
        ? decoded.result.toNumber()
        : null;

    let lastGameHash: string | null = null;
    let lastRngSeedHash: string | null = null;
    let lastResultNumber: number | null = null;
    let lastCrashPoint: number | null = null;

    if (lastRngSeed && lastClientSeed && lastNonce !== null && lastNonce >= 0) {
      const [gh, rsh] = await Promise.all([
        computeGambaGameHash(lastRngSeed, lastClientSeed, lastNonce),
        sha256Hex(lastRngSeed),
      ]);
      lastGameHash = gh;
      lastRngSeedHash = rsh;
      lastResultNumber = deriveGambaResultFromHash(gh, lastBetLength || 100).resultNumber;
      lastCrashPoint = deriveOnChainCrashPointFromHash(gh);
    }

    return {
      initialized: true,
      gamePda: gamePda.toBase58(),
      nextRngSeedHashed,
      nextNonce,
      lastRngSeed,
      lastRngSeedHash,
      lastClientSeed,
      lastNonce,
      lastGameHash,
      lastResultNumber,
      lastResultIndex,
      lastBetLength,
      lastCrashPoint,
    };
  } catch {
    return {
      initialized: false,
      gamePda: '',
      nextRngSeedHashed: null,
      nextNonce: 0,
      lastRngSeed: null,
      lastRngSeedHash: null,
      lastClientSeed: null,
      lastNonce: null,
      lastGameHash: null,
      lastResultNumber: null,
      lastResultIndex: null,
      lastBetLength: null,
      lastCrashPoint: null,
    };
  }
}

/**
 * Normalizes a Gamba V2 bet array so every entry is non-negative and the mathematical
 * expected value (sum / length) stays strictly <= 1.00 (protocol requirement).
 */
export function normalizeGambaBetArray(raw: number[]): number[] {
  if (!raw.length) return [2, 0];
  const clean = raw.map((v) => (Number.isFinite(v) && v > 0 ? Number(v.toFixed(4)) : 0));
  const sum = clean.reduce((a, b) => a + b, 0);
  const maxAllowedSum = clean.length * 0.9999;
  if (sum > maxAllowedSum && sum > 0) {
    const scale = maxAllowedSum / sum;
    return clean.map((v) => Number((v * scale).toFixed(4)));
  }
  return clean;
}

/**
 * Official Gamba V2 bet-array builders for all 9 Solana On-Chain Casino Games.
 */
export function buildCrashBet(targetMultiplier: number): number[] {
  const mult = Math.max(1.1, Math.min(25, Number(targetMultiplier) || 2));
  const slots = 100;
  const winSlots = Math.max(1, Math.min(90, Math.floor(slots / mult)));
  const exactMult = Number(((slots * 0.98) / winSlots).toFixed(4));
  const bet = new Array<number>(slots).fill(0);
  for (let i = 0; i < winSlots; i++) bet[i] = exactMult;
  return normalizeGambaBetArray(bet);
}

export function buildPlinkoBet(risk: 'low' | 'medium' | 'high'): number[] {
  // 16-bucket weighted distribution mirroring classic Plinko binomial peg probabilities
  if (risk === 'low') {
    return normalizeGambaBetArray([
      2.2, 1.4, 1.1, 1.0, 0.7, 0.6, 0.5, 0.5, 0.5, 0.5, 0.6, 0.7, 1.0, 1.1, 1.4, 2.2,
    ]);
  }
  if (risk === 'high') {
    return normalizeGambaBetArray([
      5.5, 2.0, 0.5, 0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.2, 0.5, 2.0, 5.5,
    ]);
  }
  return normalizeGambaBetArray([
    3.4, 1.8, 1.1, 0.6, 0.4, 0.3, 0.2, 0.2, 0.2, 0.2, 0.3, 0.4, 0.6, 1.1, 1.8, 3.4,
  ]);
}

export function buildMinesBet(minesCount: number, gemsTarget: number): number[] {
  const mines = Math.max(1, Math.min(20, Math.floor(minesCount)));
  const safeTotal = 25 - mines;
  const gems = Math.max(1, Math.min(safeTotal, Math.floor(gemsTarget)));
  let winProb = 1;
  for (let i = 0; i < gems; i++) {
    winProb *= (safeTotal - i) / (25 - i);
  }
  const slots = 100;
  const winSlots = Math.max(1, Math.min(95, Math.round(winProb * slots)));
  const payoutMult = Number(((slots * 0.98) / winSlots).toFixed(4));
  const bet = new Array<number>(slots).fill(0);
  for (let i = 0; i < winSlots; i++) bet[i] = payoutMult;
  return normalizeGambaBetArray(bet);
}

export function buildDiceBet(rollUnder: number): number[] {
  const target = Math.max(5, Math.min(95, Math.floor(rollUnder)));
  const mult = Number((98 / target).toFixed(4));
  const bet = new Array<number>(100).fill(0);
  for (let i = 0; i < target; i++) bet[i] = mult;
  return normalizeGambaBetArray(bet);
}

export function buildFlipBet(): number[] {
  return [2, 0];
}

export function buildHiLoBet(currentRank: number, guess: 'high' | 'low'): number[] {
  // Ranks 1 (Ace) .. 13 (King)
  const r = Math.max(1, Math.min(13, Math.floor(currentRank)));
  const bet = new Array<number>(13).fill(0);
  const winIndices: number[] = [];
  for (let card = 1; card <= 13; card++) {
    if (guess === 'high' && card > r) winIndices.push(card - 1);
    if (guess === 'low' && card < r) winIndices.push(card - 1);
  }
  if (winIndices.length === 0) {
    // Edge case (e.g. high on King) -> equal or higher
    winIndices.push(r - 1);
  }
  const mult = Number(((13 * 0.98) / winIndices.length).toFixed(4));
  for (const idx of winIndices) bet[idx] = mult;
  return normalizeGambaBetArray(bet);
}

export const ROULETTE_RED_NUMBERS = new Set<number>([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

export function buildRouletteBet(
  betType: 'red' | 'black' | 'green' | 'even' | 'odd' | 'number',
  pickedNumber = 7
): number[] {
  const bet = new Array<number>(37).fill(0);
  if (betType === 'green') {
    bet[0] = 36;
  } else if (betType === 'number') {
    const n = Math.max(0, Math.min(36, Math.floor(pickedNumber)));
    bet[n] = 36;
  } else if (betType === 'red') {
    for (let i = 1; i <= 36; i++) if (ROULETTE_RED_NUMBERS.has(i)) bet[i] = 2;
  } else if (betType === 'black') {
    for (let i = 1; i <= 36; i++) if (!ROULETTE_RED_NUMBERS.has(i)) bet[i] = 2;
  } else if (betType === 'even') {
    for (let i = 2; i <= 36; i += 2) bet[i] = 2;
  } else {
    for (let i = 1; i <= 35; i += 2) bet[i] = 2;
  }
  return normalizeGambaBetArray(bet);
}

export function buildBlackjackBet(): number[] {
  // 20-slot on-chain 21 distribution: 10 dealer wins (0x), 2 pushes (1x), 7 player wins (2x), 1 Natural Blackjack (2.5x) -> EV = 18.5/20 = 0.925 <= 1.0
  return normalizeGambaBetArray([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2.5,
  ]);
}

export function buildSlotsBet(): number[] {
  // 20-slot Gamba V2 reel paytable: 11 misses (0x), 9 hits from 0.5x up to 7x -> EV = 19.5/20 = 0.975
  return normalizeGambaBetArray([
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 1, 1.5, 2, 2, 2.5, 3.5, 6,
  ]);
}

/**
 * Confirms a Solana transaction over HTTP JSON-RPC (`getSignatureStatuses`) so it never
 * opens a browser WebSocket against our HTTP-only `/api/casino/solana-rpc` proxy.
 */
async function confirmTransactionViaHttpRpc(
  connection: Connection,
  signature: string,
  timeoutMs = 35_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const resp = await connection
      .getSignatureStatuses([signature], { searchTransactionHistory: true })
      .catch(() => null);
    const status = resp?.value?.[0];
    if (status) {
      if (status.err) {
        throw new Error(`Solana transaction failed on-chain: ${JSON.stringify(status.err)}`);
      }
      if (
        status.confirmationStatus === 'confirmed' ||
        status.confirmationStatus === 'finalized'
      ) {
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error('Solana transaction confirmation timed out — check Solscan for status.');
}

/**
 * Waits for Gamba V2's on-chain RNG oracle to settle the game via HTTP polling
 * (works cleanly through our server-side /api/casino/solana-rpc proxy without browser WS keys).
 */
async function waitForGambaOnChainSettlement(
  connection: Connection,
  user: PublicKey,
  prevNonce: number,
  timeoutMs = 32_000
): Promise<{ parsed: GameResult; nextRngSeedHashed: string | null }> {
  const gamePda = getGameAddress(user);
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const info = await connection.getAccountInfo(gamePda, 'confirmed').catch(() => null);
    if (info) {
      const decoded = decodeGame(info);
      if (decoded) {
        const currentNonce = decoded.nonce.toNumber();
        const isSettled = !('resultRequested' in (decoded.status as Record<string, unknown>));
        if (currentNonce > prevNonce && isSettled) {
          const nextRngSeedHashed =
            typeof decoded.nextRngSeedHashed === 'string' && decoded.nextRngSeedHashed.length > 0
              ? decoded.nextRngSeedHashed
              : null;
          return { parsed: parseResult(decoded), nextRngSeedHashed };
        }
      }
    }
    await new Promise((r) => setTimeout(r, 650));
  }

  throw new Error(
    'Transaction confirmed on Solana, but Gamba RNG oracle is still finalizing — check Solscan for your settled payout.'
  );
}

/**
 * Executes a REAL Solana On-Chain Gamba V2 bet against the official Global SOL or USDC Pool.
 * Creator fees route automatically on-chain to PLATFORM_CREATOR_ADDRESS.
 */
export async function executeGambaV2OnChainPlay(params: {
  wallet: GambaProviderWallet;
  token: GambaTokenSymbol;
  wagerUi: number;
  bet: number[];
  clientSeed: string;
  gameId: GambaGameId;
  creatorAddress?: string;
  creatorFeeRate?: number;
  jackpotFeeRate?: number;
  onStatus?: (msg: string) => void;
}): Promise<GambaOnChainPlayOutcome> {
  const {
    wallet,
    token,
    wagerUi,
    bet,
    clientSeed,
    gameId,
    creatorAddress = GAMBA_PLATFORM_CREATOR_ADDRESS,
    creatorFeeRate = GAMBA_DEFAULT_CREATOR_FEE,
    jackpotFeeRate = GAMBA_JACKPOT_FEE,
    onStatus,
  } = params;

  try {
    const tokenMeta = GAMBA_TOKENS[token];
    const decimals = tokenMeta.decimals;
    const scale = Math.pow(10, decimals);
    const wagerBaseUnits = Math.round(wagerUi * scale);
    if (!Number.isFinite(wagerBaseUnits) || wagerBaseUnits <= 0) {
      return { ok: false, error: 'Enter a valid wager amount.' };
    }

    const connection = getGambaConnection();
    const user = wallet.publicKey;
    const mint = new PublicKey(tokenMeta.mint);
    const pool = getPoolAddress(mint);
    const creator = new PublicKey(creatorAddress);
    const safeBet = normalizeGambaBetArray(bet);

    onStatus?.('Inspecting Solana balances & Gamba V2 player state...');
    const gambaProvider = new GambaProvider(connection, wallet, {
      commitment: 'confirmed',
      preflightCommitment: 'confirmed',
    });

    const playerPda = getPlayerAddress(user);
    const gamePda = getGameAddress(user);
    const [playerInfo, gameInfo, nativeLamports, wsolBal, usdcBal] = await Promise.all([
      connection.getAccountInfo(playerPda, 'confirmed'),
      connection.getAccountInfo(gamePda, 'confirmed'),
      connection.getBalance(user, 'confirmed'),
      token === 'SOL'
        ? connection.getTokenAccountBalance(getUserWsolAccount(user), 'confirmed').catch(() => null)
        : Promise.resolve(null),
      token === 'USDC'
        ? connection
            .getTokenAccountBalance(getAssociatedTokenAddressSync(mint, user), 'confirmed')
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const prevGame = decodeGame(gameInfo);
    const prevNonce = prevGame ? prevGame.nonce.toNumber() : 0;

    // Pre-flight balance guard so we never fail mid-tx
    const minGasLamports = playerInfo ? 3_000_000 : 8_000_000; // ~0.003–0.008 SOL rent + gas
    if (nativeLamports < minGasLamports) {
      return {
        ok: false,
        error: `Insufficient SOL for Solana transaction fees. Deposit at least ${(
          minGasLamports / 1e9
        ).toFixed(3)} SOL into ${user.toBase58().slice(0, 6)}...${user.toBase58().slice(-4)}.`,
      };
    }

    const tx = new Transaction();
    tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 120_000 }));

    if (!playerInfo) {
      const createPlayerIx = await gambaProvider.createPlayer();
      tx.add(createPlayerIx);
    }

    if (token === 'SOL') {
      const existingWsolLamports = Number(wsolBal?.value?.amount ?? 0);
      const totalRequiredWsol = Math.ceil(wagerBaseUnits * (1 + creatorFeeRate + jackpotFeeRate + 0.01));
      if (existingWsolLamports < totalRequiredWsol) {
        const wrapDeficit = totalRequiredWsol - existingWsolLamports;
        if (nativeLamports - minGasLamports < wrapDeficit) {
          return {
            ok: false,
            error: `Insufficient SOL balance. Need ~${(
              (wrapDeficit + minGasLamports) /
              1e9
            ).toFixed(4)} SOL (including gas & creator fee).`,
          };
        }
        const wsolInfo = await connection.getAccountInfo(getUserWsolAccount(user), 'confirmed');
        const wrapIxs = await wrapSol(user, wrapDeficit, !wsolInfo);
        tx.add(...wrapIxs);
      }
    } else {
      const usdcAmount = Number(usdcBal?.value?.amount ?? 0);
      const totalRequiredUsdc = Math.ceil(wagerBaseUnits * (1 + creatorFeeRate + jackpotFeeRate));
      if (usdcAmount < totalRequiredUsdc) {
        return {
          ok: false,
          error: `Insufficient USDC (SPL) balance. Need ${(totalRequiredUsdc / 1e6).toFixed(2)} USDC.`,
        };
      }
    }

    const playIx = await gambaProvider.play(
      wagerBaseUnits,
      safeBet,
      clientSeed,
      pool,
      mint,
      creator,
      creatorFeeRate,
      jackpotFeeRate,
      `0:${gameId}:safewallet`,
      false
    );
    tx.add(playIx);

    onStatus?.('Signing Gamba V2 Smart Contract transaction...');
    const { blockhash } = await connection.getLatestBlockhash('confirmed');
    tx.recentBlockhash = blockhash;
    tx.feePayer = user;

    const signedTx = await wallet.signTransaction(tx);
    onStatus?.('Broadcasting to Solana Mainnet...');
    const signature = await connection.sendRawTransaction(signedTx.serialize(), {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
      maxRetries: 3,
    });

    onStatus?.('Confirming on Solana & awaiting Gamba V2 RNG settlement...');
    await confirmTransactionViaHttpRpc(connection, signature);

    const { parsed: settled, nextRngSeedHashed } = await waitForGambaOnChainSettlement(
      connection,
      user,
      prevNonce
    );

    const [gameHash, rngSeedHash] = await Promise.all([
      computeGambaGameHash(settled.rngSeed, settled.clientSeed, settled.nonce),
      sha256Hex(settled.rngSeed),
    ]);
    const betLength = Math.max(1, settled.bet.length);
    const { resultNumber } = deriveGambaResultFromHash(gameHash, betLength);

    return {
      ok: true,
      signature,
      solscanUrl: `https://solscan.io/tx/${signature}`,
      result: {
        resultIndex: settled.resultIndex,
        resultNumber,
        betLength,
        wagerUi: settled.wager / scale,
        payoutUi: settled.payout / scale,
        profitUi: settled.profit / scale,
        multiplier: settled.multiplier,
        rngSeed: settled.rngSeed,
        rngSeedHash,
        clientSeed: settled.clientSeed,
        nonce: settled.nonce,
        gameHash,
        nextRngSeedHashed,
        jackpotWinUi: settled.jackpotWin / scale,
      },
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: rawMsg.slice(0, 260),
    };
  }
}

/**
 * Unwraps accumulated WSOL winnings back into native SOL in 1 transaction.
 */
export async function unwrapSafeWalletWsol(
  wallet: GambaProviderWallet
): Promise<{ ok: boolean; signature?: string; error?: string }> {
  try {
    const connection = getGambaConnection();
    const user = wallet.publicKey;
    const wsolInfo = await connection.getAccountInfo(getUserWsolAccount(user), 'confirmed');
    if (!wsolInfo) {
      return { ok: false, error: 'No Wrapped SOL (WSOL) account to unwrap.' };
    }
    const tx = new Transaction();
    tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 80_000 }));
    tx.add(await unwrapSol(user));
    const { blockhash } = await connection.getLatestBlockhash('confirmed');
    tx.recentBlockhash = blockhash;
    tx.feePayer = user;
    const signed = await wallet.signTransaction(tx);
    const sig = await connection.sendRawTransaction(signed.serialize(), {
      skipPreflight: false,
      preflightCommitment: 'confirmed',
    });
    await confirmTransactionViaHttpRpc(connection, sig);
    return { ok: true, signature: sig };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unwrap failed' };
  }
}
