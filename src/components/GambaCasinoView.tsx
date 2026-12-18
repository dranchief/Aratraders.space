import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bomb,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Coins,
  Copy,
  Dices,
  ExternalLink,
  Flame,
  Grid2x2,
  Info,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Spade,
  Sparkles,
  Star,
  TrendingUp,
  Trophy,
  Wallet,
} from 'lucide-react';
import type { GambaProviderWallet } from 'gamba-core-v2';
import { useWallet } from '../context/WalletContext';
import { copyTextSafe, shortenAddress } from '../utils/cryptoEngine';
import {
  GAMBA_DEFAULT_CREATOR_FEE,
  GAMBA_PLATFORM_CREATOR_ADDRESS,
  GAMBA_PROGRAM_ID,
  GAMBA_TOKENS,
  ROULETTE_RED_NUMBERS,
  buildBlackjackBet,
  buildCrashBet,
  buildDiceBet,
  buildFlipBet,
  buildHiLoBet,
  buildMinesBet,
  buildPlinkoBet,
  buildRouletteBet,
  buildSlotsBet,
  computeGambaGameHash,
  connectExternalSolanaSigner,
  createSafeWalletSolanaSigner,
  deriveGambaResultFromHash,
  deriveOnChainCrashPointFromHash,
  derivePreviewCrashPointFromHash,
  detectExternalSolanaWallets,
  executeGambaV2OnChainPlay,
  fetchOnChainGambaProvablyFairState,
  fetchSolanaCasinoBalances,
  generateClientSeed,
  generatePreviewServerSeed,
  sha256Hex,
  unwrapSafeWalletWsol,
  type GambaGameId,
  type GambaOnChainFairState,
  type GambaSignerMode,
  type GambaTokenSymbol,
  type SolanaWalletBalances,
} from '../utils/gambaSolanaEngine';

interface GambaPoolInfo {
  symbol: GambaTokenSymbol;
  name: string;
  mint: string;
  decimals: number;
  poolAddress: string;
  liquidity: number;
  minWager: number;
  maxPayout: number;
  plays: number;
}

interface GambaStatusPayload {
  ok: boolean;
  protocol: string;
  programId: string;
  creatorAddress: string;
  creatorFeeRate: number;
  creatorFeePct: number;
  jackpotFeeRate: number;
  dedicatedRpcConfigured: boolean;
  explorerBaseUrl: string;
  pools: Record<GambaTokenSymbol, GambaPoolInfo>;
}

interface PlayHistoryEntry {
  id: string;
  gameId: GambaGameId;
  gameName: string;
  token: GambaTokenSymbol;
  wager: number;
  payout: number;
  multiplier: number;
  won: boolean;
  mode: 'onchain' | 'preview';
  signature?: string;
  solscanUrl?: string;
  detail: string;
  clientSeed: string;
  rngSeed?: string;
  rngSeedHash?: string;
  nonce?: number;
  gameHash?: string;
  betLength?: number;
  resultIndex?: number;
  resultNumber?: number;
  crashPoint?: number;
  createdAt: number;
}

interface SettledFairProof {
  mode: 'onchain' | 'preview';
  gameId: GambaGameId;
  gameHash: string;
  rngSeed: string;
  rngSeedHash: string;
  clientSeed: string;
  nonce: number;
  betLength: number;
  resultIndex: number;
  resultNumber: number;
  crashPoint?: number;
}

const DEFAULT_STATUS: GambaStatusPayload = {
  ok: true,
  protocol: 'Gamba V2 (Solana Mainnet On-Chain Liquidity Pools)',
  programId: GAMBA_PROGRAM_ID,
  creatorAddress: GAMBA_PLATFORM_CREATOR_ADDRESS,
  creatorFeeRate: GAMBA_DEFAULT_CREATOR_FEE,
  creatorFeePct: 2.0,
  jackpotFeeRate: 0.001,
  dedicatedRpcConfigured: false,
  explorerBaseUrl: 'https://solscan.io',
  pools: {
    SOL: {
      symbol: 'SOL',
      name: 'Solana',
      mint: GAMBA_TOKENS.SOL.mint,
      decimals: 9,
      poolAddress: 'EHZWpW2qq4C6hDbKzuAydZudHXowtMdQJ8kdfBztxUhS',
      liquidity: 0,
      minWager: 0.005,
      maxPayout: 0,
      plays: 0,
    },
    USDC: {
      symbol: 'USDC',
      name: 'USD Coin (SPL)',
      mint: GAMBA_TOKENS.USDC.mint,
      decimals: 6,
      poolAddress: 'ZpG62yjYQHgmfCZnUMewTALskHGzNGgT4nU1AFoTVho',
      liquidity: 0,
      minWager: 0.5,
      maxPayout: 0,
      plays: 0,
    },
  },
};

const INTERACTIVE_PREVIEW_GAMES = new Set<GambaGameId>(['crash', 'mines', 'blackjack', 'hilo']);

const GAMES_CATALOG: Array<{
  id: GambaGameId;
  name: string;
  maxMultLabel: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'crash', name: 'Crash', maxMultLabel: '25×', icon: Rocket },
  { id: 'mines', name: 'Mines', maxMultLabel: '24×', icon: Bomb },
  { id: 'plinko', name: 'Plinko', maxMultLabel: '5.5×', icon: Flame },
  { id: 'dice', name: 'Dice', maxMultLabel: '19.6×', icon: Dices },
  { id: 'flip', name: 'Flip', maxMultLabel: '2.0×', icon: Coins },
  { id: 'hilo', name: 'HiLo', maxMultLabel: '12.7×', icon: TrendingUp },
  { id: 'roulette', name: 'Roulette', maxMultLabel: '36×', icon: Grid2x2 },
  { id: 'blackjack', name: 'Blackjack', maxMultLabel: '2.5×', icon: Spade },
  { id: 'slots', name: 'Slots', maxMultLabel: '6.0×', icon: Sparkles },
];

const CARD_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const CARD_SUITS = ['♠', '♥', '♦', '♣'];
const SLOT_SYMBOLS = ['💎', '👑', '⚡', '🪙', '7️⃣', '🍀'];

function drawRandomCard(): { rank: string; suit: string; value: number; label: string } {
  const buf = new Uint32Array(2);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    buf[0] = Math.floor(Math.random() * 13);
    buf[1] = Math.floor(Math.random() * 4);
  }
  const idx = buf[0] % 13;
  const suit = CARD_SUITS[buf[1] % 4];
  const rank = CARD_RANKS[idx];
  const value = idx === 0 ? 11 : Math.min(10, idx + 1);
  return { rank, suit, value, label: `${rank}${suit}` };
}

function calcBlackjackTotal(cards: Array<{ value: number; rank: string }>): number {
  let total = cards.reduce((sum, c) => sum + c.value, 0);
  let aces = cards.filter((c) => c.rank === 'A').length;
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function computeMinesMultiplier(bombs: number, gemsFound: number): number {
  if (gemsFound <= 0) return 1.0;
  let prob = 1;
  const safe = 25 - bombs;
  for (let i = 0; i < gemsFound; i++) {
    prob *= (safe - i) / (25 - i);
  }
  return prob > 0 ? Number((0.98 / prob).toFixed(2)) : 1.0;
}

function formatAmount(value: number, token: GambaTokenSymbol): string {
  if (!Number.isFinite(value)) return '0';
  return token === 'SOL' ? value.toFixed(4) : value.toFixed(2);
}

function floorToTokenPrecision(value: number, token: GambaTokenSymbol): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const factor = token === 'SOL' ? 10_000 : 100;
  return Math.floor(value * factor) / factor;
}

function derivePreviewOutcome(bet: number[]): { resultIndex: number; multiplier: number } {
  const arr = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    arr[0] = Math.floor(Math.random() * 0xffffffff);
  }
  const idx = arr[0] % Math.max(1, bet.length);
  return { resultIndex: idx, multiplier: bet[idx] ?? 0 };
}

export const GambaCasinoView: React.FC = () => {
  const { activeWallet, language, pushToast } = useWallet();
  const isSw = language === 'sw';

  const [status, setStatus] = useState<GambaStatusPayload>(DEFAULT_STATUS);
  const [selectedToken, setSelectedToken] = useState<GambaTokenSymbol>('SOL');
  const [playMode, setPlayMode] = useState<'onchain' | 'preview'>('onchain');
  const [activeGame, setActiveGame] = useState<GambaGameId>('mines');
  const [footerTab, setFooterTab] = useState<'bets' | 'fair' | 'wallet'>('bets');
  const [showModeInfo, setShowModeInfo] = useState<boolean>(false);

  // Signer state: SafeWallet BIP39 Solana Adapter (default) or Phantom / Solflare
  const [signerMode, setSignerMode] = useState<GambaSignerMode>('safewallet');
  const [externalWallet, setExternalWallet] = useState<{
    wallet: GambaProviderWallet;
    address: string;
  } | null>(null);
  const externalDetected = useMemo(() => detectExternalSolanaWallets(), []);

  const safeWalletSolana = useMemo(() => {
    if (activeWallet.type === 'mnemonic' && activeWallet.mnemonic) {
      try {
        return createSafeWalletSolanaSigner(activeWallet.mnemonic);
      } catch {
        return null;
      }
    }
    return null;
  }, [activeWallet.type, activeWallet.mnemonic]);

  const activeSigner: GambaProviderWallet | null =
    signerMode === 'safewallet' ? safeWalletSolana?.wallet || null : externalWallet?.wallet || null;

  const activeSolAddress =
    signerMode === 'safewallet'
      ? safeWalletSolana?.address || activeWallet.addresses.solana || ''
      : externalWallet?.address || '';

  const [balances, setBalances] = useState<SolanaWalletBalances>({
    solNative: 0,
    wsolWrapped: 0,
    solTotalPlayable: 0,
    usdcSpl: 0,
  });
  const [loadingBalances, setLoadingBalances] = useState(false);
  const [unwrapping, setUnwrapping] = useState(false);
  const [copiedSol, setCopiedSol] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // REAL On-Chain Gamba V2 Provably Fair state (read from Solana Game PDA)
  const [onChainFair, setOnChainFair] = useState<GambaOnChainFairState | null>(null);

  // REAL Cryptographic Commit-Reveal state for Preview Mode (HMAC-SHA256 auto-shift: NEXT -> CURRENT)
  const previewSecretSeedRef = useRef<string>(generatePreviewServerSeed());
  const previewNonceRef = useRef<number>(1);
  const [previewNextSeedHash, setPreviewNextSeedHash] = useState<string>('');
  const [previewNextGameHash, setPreviewNextGameHash] = useState<string>('');
  const [lastSettledFair, setLastSettledFair] = useState<SettledFairProof | null>(null);

  // Independent Provably Fair Hash Verifier state
  const [verifyMode, setVerifyMode] = useState<'preview_crash' | 'onchain'>('preview_crash');
  const [verifyHashInput, setVerifyHashInput] = useState<string>('');
  const [verifyRngSeed, setVerifyRngSeed] = useState<string>('');
  const [verifyClientSeed, setVerifyClientSeed] = useState<string>('');
  const [verifyNonce, setVerifyNonce] = useState<string>('1');
  const [verifyBetLength, setVerifyBetLength] = useState<string>('100');
  const [verifyComputed, setVerifyComputed] = useState<{
    seedSha256: string;
    gameHash: string;
    resultNumber: number;
    resultIndex: number;
    previewCrashPoint: number;
    onChainCrashPoint: number;
  } | null>(null);

  // Shared bet controls
  const [wagerInput, setWagerInput] = useState<string>('0.02');
  const [clientSeed, setClientSeed] = useState<string>(() => generateClientSeed());
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastPlay, setLastPlay] = useState<PlayHistoryEntry | null>(null);
  const [history, setHistory] = useState<PlayHistoryEntry[]>([]);

  // Per-game controls & interactive state
  const [crashTarget, setCrashTarget] = useState<number>(2.0);
  const [crashDisplay, setCrashDisplay] = useState<number>(1.0);
  const [crashFlightActive, setCrashFlightActive] = useState<boolean>(false);
  const [crashFlightCrashedAt, setCrashFlightCrashedAt] = useState<number | null>(null);
  const [crashRecentPoints, setCrashRecentPoints] = useState<number[]>([1.84, 3.12, 1.19, 6.45, 2.08]);
  const crashTimerRef = useRef<number | null>(null);
  const crashFlightRef = useRef<{
    crashPoint: number;
    wager: number;
    mult: number;
    fairProof: SettledFairProof;
  } | null>(null);

  const [plinkoRisk, setPlinkoRisk] = useState<'low' | 'medium' | 'high'>('medium');
  const [plinkoHitBucket, setPlinkoHitBucket] = useState<number | null>(null);

  const [minesCount, setMinesCount] = useState<number>(3);
  const [minesGems, setMinesGems] = useState<number>(3);
  const [minesBoard, setMinesBoard] = useState<Array<'hidden' | 'gem' | 'bomb'>>(() =>
    new Array(25).fill('hidden')
  );
  const [minesSelectedTiles, setMinesSelectedTiles] = useState<number[]>([0, 4, 12]);
  const [minesSession, setMinesSession] = useState<{
    active: boolean;
    bombs: number[];
    revealed: number[];
    wager: number;
  } | null>(null);

  const [diceUnder, setDiceUnder] = useState<number>(50);
  const [diceRolled, setDiceRolled] = useState<number | null>(null);

  const [flipChoice, setFlipChoice] = useState<'heads' | 'tails'>('heads');
  const [flipResultSide, setFlipResultSide] = useState<'heads' | 'tails' | null>(null);

  const [hiloRank, setHiloRank] = useState<number>(7);
  const [hiloGuess, setHiloGuess] = useState<'high' | 'low'>('high');
  const [hiloDrawnRank, setHiloDrawnRank] = useState<number | null>(null);
  const [hiloStreak, setHiloStreak] = useState<{
    active: boolean;
    steps: number;
    cumulativeMult: number;
    wager: number;
  } | null>(null);

  const [rouletteBetType, setRouletteBetType] = useState<
    'red' | 'black' | 'green' | 'even' | 'odd' | 'number'
  >('red');
  const [rouletteNumber, setRouletteNumber] = useState<number>(7);
  const [rouletteLanded, setRouletteLanded] = useState<number | null>(null);

  const [bjHands, setBjHands] = useState<{
    player: string[];
    playerTotal: number;
    dealer: string[];
    dealerTotal: number;
    verdict: string;
  } | null>(null);
  const [bjLiveSession, setBjLiveSession] = useState<{
    active: boolean;
    playerCards: Array<{ rank: string; suit: string; value: number; label: string }>;
    dealerCards: Array<{ rank: string; suit: string; value: number; label: string }>;
    wager: number;
  } | null>(null);

  const [slotReels, setSlotReels] = useState<[string, string, string]>(['💎', '👑', '⚡']);

  useEffect(() => {
    let active = true;
    const secret = previewSecretSeedRef.current;
    const nonce = previewNonceRef.current;
    void Promise.all([
      sha256Hex(secret),
      computeGambaGameHash(secret, clientSeed, nonce),
    ]).then(([digest, nextGh]) => {
      if (!active) return;
      setPreviewNextSeedHash(digest);
      setPreviewNextGameHash(nextGh);
    });
    return () => {
      active = false;
    };
  }, [clientSeed]);

  useEffect(() => {
    return () => {
      if (crashTimerRef.current !== null) {
        window.clearInterval(crashTimerRef.current);
      }
    };
  }, []);

  const rotatePreviewCommitSeed = useCallback(async (nextClientSeed: string) => {
    const nextSecret = generatePreviewServerSeed();
    previewSecretSeedRef.current = nextSecret;
    const nonce = previewNonceRef.current;
    const [digest, nextGh] = await Promise.all([
      sha256Hex(nextSecret),
      computeGambaGameHash(nextSecret, nextClientSeed, nonce),
    ]);
    setPreviewNextSeedHash(digest);
    setPreviewNextGameHash(nextGh);
  }, []);

  // Recompute Verifier live whenever inputs change
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const cleanDirectHash = verifyHashInput.trim().toLowerCase();
      const betLen = Math.max(1, Number(verifyBetLength) || 100);
      if (verifyRngSeed.trim() && verifyClientSeed.trim()) {
        const nonceNum = Math.max(0, Math.floor(Number(verifyNonce) || 0));
        const [seedSha, gh] = await Promise.all([
          sha256Hex(verifyRngSeed.trim()),
          computeGambaGameHash(verifyRngSeed.trim(), verifyClientSeed.trim(), nonceNum),
        ]);
        if (cancelled) return;
        const { resultNumber, resultIndex } = deriveGambaResultFromHash(gh, betLen);
        setVerifyComputed({
          seedSha256: seedSha,
          gameHash: gh,
          resultNumber,
          resultIndex,
          previewCrashPoint: derivePreviewCrashPointFromHash(gh),
          onChainCrashPoint: deriveOnChainCrashPointFromHash(gh),
        });
        return;
      }
      if (/^[0-9a-f]{13,}$/.test(cleanDirectHash)) {
        const { resultNumber, resultIndex } = deriveGambaResultFromHash(cleanDirectHash, betLen);
        if (cancelled) return;
        setVerifyComputed({
          seedSha256: '',
          gameHash: cleanDirectHash,
          resultNumber,
          resultIndex,
          previewCrashPoint: derivePreviewCrashPointFromHash(cleanDirectHash),
          onChainCrashPoint: deriveOnChainCrashPointFromHash(cleanDirectHash),
        });
        return;
      }
      if (!cancelled) setVerifyComputed(null);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [verifyHashInput, verifyRngSeed, verifyClientSeed, verifyNonce, verifyBetLength]);

  const loadStatusAndBalances = useCallback(async () => {
    setLoadingBalances(true);
    try {
      const [statusRes, bal, fair] = await Promise.all([
        fetch('/api/casino/gamba/status', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        activeSolAddress ? fetchSolanaCasinoBalances(activeSolAddress) : Promise.resolve(null),
        activeSolAddress
          ? fetchOnChainGambaProvablyFairState(activeSolAddress)
          : Promise.resolve(null),
      ]);
      if (statusRes?.ok) {
        setStatus(statusRes as GambaStatusPayload);
      }
      if (bal) {
        setBalances(bal);
      }
      if (fair) {
        setOnChainFair(fair);
      }
    } finally {
      setLoadingBalances(false);
    }
  }, [activeSolAddress]);

  useEffect(() => {
    void loadStatusAndBalances();
  }, [loadStatusAndBalances]);

  useEffect(() => {
    setWagerInput(String(GAMBA_TOKENS[selectedToken].defaultWager));
  }, [selectedToken]);

  const handleCopyHashValue = async (key: string, value: string, label: string) => {
    if (!value) return;
    await copyTextSafe(value);
    setCopiedKey(key);
    pushToast(isSw ? `${label} imenakiliwa` : `${label} copied`, 'success');
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const openProofInVerifier = (proof: {
    mode: 'onchain' | 'preview';
    gameId?: GambaGameId;
    gameHash?: string;
    rngSeed?: string;
    clientSeed?: string;
    nonce?: number;
    betLength?: number;
  }) => {
    setVerifyMode(proof.mode === 'onchain' ? 'onchain' : 'preview_crash');
    setVerifyHashInput(proof.gameHash || '');
    setVerifyRngSeed(proof.rngSeed || '');
    setVerifyClientSeed(proof.clientSeed || '');
    setVerifyNonce(proof.nonce !== undefined ? String(proof.nonce) : '0');
    setVerifyBetLength(proof.betLength ? String(proof.betLength) : '100');
    setFooterTab('fair');
  };

  const currentPool = status.pools[selectedToken];
  const currentBalance =
    selectedToken === 'SOL' ? balances.solTotalPlayable : balances.usdcSpl;

  const currentBetConfig = useMemo(() => {
    switch (activeGame) {
      case 'crash': {
        const bet = buildCrashBet(crashTarget);
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: `${maxMult.toFixed(2)}×` };
      }
      case 'plinko': {
        const bet = buildPlinkoBet(plinkoRisk);
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: `Up to ${maxMult.toFixed(1)}×` };
      }
      case 'mines': {
        const bet = buildMinesBet(minesCount, minesGems);
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: `${maxMult.toFixed(2)}×` };
      }
      case 'dice': {
        const bet = buildDiceBet(diceUnder);
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: `${maxMult.toFixed(2)}×` };
      }
      case 'flip': {
        const bet = buildFlipBet();
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: '2.00×' };
      }
      case 'hilo': {
        const bet = buildHiLoBet(hiloRank, hiloGuess);
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: `${maxMult.toFixed(2)}×` };
      }
      case 'roulette': {
        const bet = buildRouletteBet(rouletteBetType, rouletteNumber);
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: `${maxMult.toFixed(0)}×` };
      }
      case 'blackjack': {
        const bet = buildBlackjackBet();
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: '2.0× / 2.5×' };
      }
      case 'slots': {
        const bet = buildSlotsBet();
        const maxMult = Math.max(...bet);
        return { bet, maxMult, headlineMult: `Up to ${maxMult.toFixed(1)}×` };
      }
    }
  }, [
    activeGame,
    crashTarget,
    plinkoRisk,
    minesCount,
    minesGems,
    diceUnder,
    flipChoice,
    hiloRank,
    hiloGuess,
    rouletteBetType,
    rouletteNumber,
  ]);

  // Pre-flight maxPayout guard calculations
  const parsedWager = Number(wagerInput);
  const safeParsedWager = Number.isFinite(parsedWager) && parsedWager > 0 ? parsedWager : 0;
  const projectedMaxPayout = safeParsedWager * currentBetConfig.maxMult;
  const poolMaxPayout = currentPool.maxPayout > 0 ? currentPool.maxPayout : 0;
  const maxSafeWager =
    poolMaxPayout > 0 && currentBetConfig.maxMult > 0
      ? floorToTokenPrecision((poolMaxPayout * 0.99) / currentBetConfig.maxMult, selectedToken)
      : 0;
  const exceedsPoolMaxPayout =
    playMode === 'onchain' && poolMaxPayout > 0 && projectedMaxPayout > poolMaxPayout;

  const handleConnectExternal = async (name: 'phantom' | 'solflare') => {
    try {
      const conn = await connectExternalSolanaSigner(name);
      setExternalWallet(conn);
      setSignerMode(name);
      pushToast(
        isSw
          ? `${name === 'phantom' ? 'Phantom' : 'Solflare'} imeunganishwa!`
          : `${name === 'phantom' ? 'Phantom' : 'Solflare'} connected!`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to connect wallet', 'error');
    }
  };

  const handleCopySolanaAddress = async () => {
    if (!activeSolAddress) return;
    await copyTextSafe(activeSolAddress);
    setCopiedSol(true);
    pushToast(isSw ? 'Anwani ya Solana imenakiliwa' : 'Solana address copied', 'success');
    window.setTimeout(() => setCopiedSol(false), 1800);
  };

  const handleUnwrapWsol = async () => {
    if (!activeSigner) {
      pushToast(isSw ? 'Hakuna Solana signer hai' : 'No active Solana signer', 'error');
      return;
    }
    setUnwrapping(true);
    try {
      const res = await unwrapSafeWalletWsol(activeSigner);
      if (res.ok) {
        pushToast(
          isSw ? 'WSOL imerudishwa kuwa SOL halisi!' : 'Unwrapped WSOL back to native SOL!',
          'success'
        );
        await loadStatusAndBalances();
      } else {
        pushToast(res.error || 'Unwrap failed', 'error');
      }
    } finally {
      setUnwrapping(false);
    }
  };

  const applyGameVisualOutcome = (
    gameId: GambaGameId,
    resultIndex: number,
    multiplier: number,
    gameHash?: string
  ): string => {
    const won = multiplier > 0;
    switch (gameId) {
      case 'crash': {
        const landed = gameHash
          ? deriveOnChainCrashPointFromHash(gameHash)
          : Number(Math.min(25, Math.max(1.0, 100 / (resultIndex + 1))).toFixed(2));
        setCrashDisplay(landed);
        setCrashRecentPoints((prev) => [landed, ...prev].slice(0, 6));
        return won
          ? `Cashed out @ ${crashTarget.toFixed(2)}× (crashed at ${landed.toFixed(2)}×)`
          : `Crashed at ${landed.toFixed(2)}× before ${crashTarget.toFixed(2)}×`;
      }
      case 'plinko': {
        const bucket = Math.min(15, Math.max(0, resultIndex));
        setPlinkoHitBucket(bucket);
        return `Bucket #${bucket + 1} (${multiplier.toFixed(2)}×)`;
      }
      case 'mines': {
        const board: Array<'hidden' | 'gem' | 'bomb'> = new Array(25).fill('hidden');
        const targetTiles =
          minesSelectedTiles.length === minesGems
            ? minesSelectedTiles
            : Array.from({ length: minesGems }, (_, i) => (resultIndex + i * 3) % 25);
        targetTiles.forEach((tileIdx, i) => {
          board[tileIdx] = won || i < targetTiles.length - 1 ? 'gem' : 'bomb';
        });
        if (!won && targetTiles.length > 0) {
          board[targetTiles[targetTiles.length - 1]] = 'bomb';
        }
        setMinesBoard(board);
        return won
          ? `Cleared ${targetTiles.length} stars (${multiplier.toFixed(2)}×)`
          : `Mine on tile #${(targetTiles[targetTiles.length - 1] ?? 0) + 1}`;
      }
      case 'dice': {
        const rolled = Math.max(0, Math.min(99, resultIndex));
        setDiceRolled(rolled);
        return `Rolled ${rolled} (target < ${diceUnder})`;
      }
      case 'flip': {
        const landedSide = won ? flipChoice : flipChoice === 'heads' ? 'tails' : 'heads';
        setFlipResultSide(landedSide);
        return `Landed ${landedSide.toUpperCase()} (picked ${flipChoice.toUpperCase()})`;
      }
      case 'hilo': {
        const drawn = Math.max(1, Math.min(13, (resultIndex % 13) + 1));
        setHiloDrawnRank(drawn);
        const detail = `Drew ${CARD_RANKS[drawn - 1]} vs ${CARD_RANKS[hiloRank - 1]} (${hiloGuess.toUpperCase()})`;
        setHiloRank(drawn);
        return detail;
      }
      case 'roulette': {
        const pocket = Math.max(0, Math.min(36, resultIndex % 37));
        setRouletteLanded(pocket);
        const color = pocket === 0 ? 'GREEN' : ROULETTE_RED_NUMBERS.has(pocket) ? 'RED' : 'BLACK';
        return `Wheel landed on ${pocket} (${color})`;
      }
      case 'blackjack': {
        if (multiplier >= 2.4) {
          setBjHands({
            player: ['A♠', 'K♦'],
            playerTotal: 21,
            dealer: ['9♣', '8♥'],
            dealerTotal: 17,
            verdict: 'NATURAL BLACKJACK (2.5×)',
          });
          return 'Natural Blackjack 21 vs Dealer 17';
        }
        if (multiplier >= 1.5) {
          setBjHands({
            player: ['10♠', 'Q♥'],
            playerTotal: 20,
            dealer: ['10♣', '8♦'],
            dealerTotal: 18,
            verdict: 'PLAYER WINS (2.0×)',
          });
          return 'Player 20 beats Dealer 18';
        }
        if (multiplier >= 0.9) {
          setBjHands({
            player: ['9♠', '9♦'],
            playerTotal: 18,
            dealer: ['10♥', '8♣'],
            dealerTotal: 18,
            verdict: 'PUSH (1.0× REFUND)',
          });
          return 'Push 18 vs 18';
        }
        setBjHands({
          player: ['10♦', '7♣'],
          playerTotal: 17,
          dealer: ['K♠', '9♥'],
          dealerTotal: 19,
          verdict: 'DEALER WINS',
        });
        return 'Dealer 19 beats Player 17';
      }
      case 'slots': {
        if (multiplier >= 3.5) {
          setSlotReels(['👑', '👑', '👑']);
          return `JACKPOT 3× 👑 (${multiplier.toFixed(2)}×)`;
        }
        if (multiplier >= 2.0) {
          setSlotReels(['💎', '💎', '💎']);
          return `TRIPLE 💎 (${multiplier.toFixed(2)}×)`;
        }
        if (multiplier >= 1.0) {
          setSlotReels(['7️⃣', '7️⃣', '⚡']);
          return `PAIR HIT (${multiplier.toFixed(2)}×)`;
        }
        if (multiplier > 0) {
          setSlotReels(['🪙', '🍀', '🪙']);
          return `MINI RETURN (${multiplier.toFixed(2)}×)`;
        }
        const a = SLOT_SYMBOLS[resultIndex % SLOT_SYMBOLS.length];
        const b = SLOT_SYMBOLS[(resultIndex + 2) % SLOT_SYMBOLS.length];
        const c = SLOT_SYMBOLS[(resultIndex + 4) % SLOT_SYMBOLS.length];
        setSlotReels([a, b, c]);
        return `No line match (${a} ${b} ${c})`;
      }
    }
  };

  const recordPreviewEntry = (
    gameId: GambaGameId,
    wager: number,
    multiplier: number,
    detail: string,
    fairProof?: SettledFairProof
  ) => {
    const payout = Number((wager * multiplier).toFixed(selectedToken === 'SOL' ? 4 : 2));
    const entry: PlayHistoryEntry = {
      id: `prev_${Date.now()}`,
      gameId,
      gameName: GAMES_CATALOG.find((g) => g.id === gameId)?.name || gameId,
      token: selectedToken,
      wager,
      payout,
      multiplier,
      won: payout > 0,
      mode: 'preview',
      detail,
      clientSeed: fairProof?.clientSeed || clientSeed,
      rngSeed: fairProof?.rngSeed,
      rngSeedHash: fairProof?.rngSeedHash,
      nonce: fairProof?.nonce,
      gameHash: fairProof?.gameHash,
      betLength: fairProof?.betLength,
      resultIndex: fairProof?.resultIndex,
      resultNumber: fairProof?.resultNumber,
      crashPoint: fairProof?.crashPoint,
      createdAt: Date.now(),
    };
    if (fairProof) {
      setLastSettledFair(fairProof);
    }
    setLastPlay(entry);
    setHistory((prev) => [entry, ...prev].slice(0, 20));
    if (!fairProof) {
      setClientSeed(generateClientSeed());
    }
  };

  // Interactive Practice Crash (Aviator style: REAL HMAC-SHA256 auto-shift NEXT -> CURRENT + morphing CASH OUT!)
  const handleStartInteractiveCrash = async (wager: number) => {
    if (crashTimerRef.current !== null) window.clearInterval(crashTimerRef.current);
    const roundServerSeed = previewSecretSeedRef.current;
    const roundServerSeedHash =
      previewNextSeedHash || (await sha256Hex(roundServerSeed));
    const roundClientSeed = clientSeed;
    const roundNonce = previewNonceRef.current;
    previewNonceRef.current += 1;

    const roundGameHash = await computeGambaGameHash(
      roundServerSeed,
      roundClientSeed,
      roundNonce
    );
    const { resultNumber, resultIndex } = deriveGambaResultFromHash(roundGameHash, 100);
    const crashPoint = derivePreviewCrashPointFromHash(roundGameHash);

    const fairProof: SettledFairProof = {
      mode: 'preview',
      gameId: 'crash',
      gameHash: roundGameHash,
      rngSeed: roundServerSeed,
      rngSeedHash: roundServerSeedHash,
      clientSeed: roundClientSeed,
      nonce: roundNonce,
      betLength: 100,
      resultIndex,
      resultNumber,
      crashPoint,
    };

    // Auto-shift: NEXT GAME HASH moves up to CURRENT / LAST immediately, and a fresh NEXT GAME HASH is generated
    setLastSettledFair(fairProof);
    const nextClientSeed = generateClientSeed();
    setClientSeed(nextClientSeed);
    void rotatePreviewCommitSeed(nextClientSeed);

    crashFlightRef.current = { crashPoint, wager, mult: 1.0, fairProof };
    setCrashFlightCrashedAt(null);
    setCrashDisplay(1.0);
    setCrashFlightActive(true);
    crashTimerRef.current = window.setInterval(() => {
      const cur = crashFlightRef.current;
      if (!cur) return;
      const next = Number((cur.mult * 1.038 + 0.01).toFixed(2));
      if (next >= cur.crashPoint) {
        if (crashTimerRef.current !== null) window.clearInterval(crashTimerRef.current);
        crashTimerRef.current = null;
        setCrashDisplay(cur.crashPoint);
        setCrashFlightCrashedAt(cur.crashPoint);
        setCrashRecentPoints((prev) => [cur.crashPoint, ...prev].slice(0, 6));
        setCrashFlightActive(false);
        const settledProof = cur.fairProof;
        crashFlightRef.current = null;
        recordPreviewEntry(
          'crash',
          cur.wager,
          0,
          `Flew away at ${cur.crashPoint.toFixed(2)}×`,
          settledProof
        );
      } else {
        cur.mult = next;
        setCrashDisplay(next);
      }
    }, 90);
  };

  const handleManualCrashCashout = () => {
    const cur = crashFlightRef.current;
    if (!cur || !crashFlightActive) return;
    if (crashTimerRef.current !== null) window.clearInterval(crashTimerRef.current);
    crashTimerRef.current = null;
    const lockedMult = cur.mult;
    const settledProof = cur.fairProof;
    setCrashFlightActive(false);
    setCrashFlightCrashedAt(cur.crashPoint);
    setCrashRecentPoints((prev) => [cur.crashPoint, ...prev].slice(0, 6));
    crashFlightRef.current = null;
    recordPreviewEntry(
      'crash',
      cur.wager,
      lockedMult,
      `Cashed out @ ${lockedMult.toFixed(2)}× (flew away @ ${cur.crashPoint.toFixed(2)}×)`,
      settledProof
    );
  };

  // Interactive Practice Mines (1win / CaveMines style: same thumb button morphs to CASH OUT!)
  const handleStartInteractiveMines = (wager: number) => {
    const indices = Array.from({ length: 25 }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const bombs = indices.slice(0, minesCount);
    setMinesBoard(new Array(25).fill('hidden'));
    setMinesSession({ active: true, bombs, revealed: [], wager });
  };

  const handleMinesTileClick = (tileIdx: number) => {
    if (playMode === 'onchain') {
      setMinesSelectedTiles((prev) => {
        const maxSelectable = Math.max(1, 25 - minesCount);
        const exists = prev.includes(tileIdx);
        const next = exists
          ? prev.length > 1
            ? prev.filter((t) => t !== tileIdx)
            : prev
          : prev.length < maxSelectable
          ? [...prev, tileIdx]
          : prev;
        setMinesGems(next.length);
        return next;
      });
      setMinesBoard(new Array(25).fill('hidden'));
      return;
    }

    if (!minesSession?.active || minesSession.revealed.includes(tileIdx)) return;
    if (minesSession.bombs.includes(tileIdx)) {
      const revealedBoard: Array<'hidden' | 'gem' | 'bomb'> = new Array(25).fill('hidden');
      minesSession.revealed.forEach((r) => (revealedBoard[r] = 'gem'));
      minesSession.bombs.forEach((b) => (revealedBoard[b] = 'bomb'));
      setMinesBoard(revealedBoard);
      const wager = minesSession.wager;
      setMinesSession(null);
      recordPreviewEntry('mines', wager, 0, `Hit a trap on tile #${tileIdx + 1}`);
      return;
    }

    const nextRevealed = [...minesSession.revealed, tileIdx];
    const nextBoard = [...minesBoard];
    nextBoard[tileIdx] = 'gem';
    setMinesBoard(nextBoard);
    const maxSafe = 25 - minesSession.bombs.length;
    if (nextRevealed.length >= maxSafe) {
      const mult = computeMinesMultiplier(minesSession.bombs.length, nextRevealed.length);
      const wager = minesSession.wager;
      setMinesSession(null);
      recordPreviewEntry('mines', wager, mult, `Cleared ALL ${nextRevealed.length} stars (${mult.toFixed(2)}×)`);
    } else {
      setMinesSession({ ...minesSession, revealed: nextRevealed });
    }
  };

  const handleMinesCashout = () => {
    if (!minesSession?.active || minesSession.revealed.length === 0) return;
    const mult = computeMinesMultiplier(minesSession.bombs.length, minesSession.revealed.length);
    const revealedBoard: Array<'hidden' | 'gem' | 'bomb'> = [...minesBoard];
    minesSession.bombs.forEach((b) => (revealedBoard[b] = 'bomb'));
    setMinesBoard(revealedBoard);
    const wager = minesSession.wager;
    const found = minesSession.revealed.length;
    setMinesSession(null);
    recordPreviewEntry('mines', wager, mult, `Cashed out ${found} stars (${mult.toFixed(2)}×)`);
  };

  // Interactive Practice Blackjack
  const handleStartInteractiveBlackjack = (wager: number) => {
    const p = [drawRandomCard(), drawRandomCard()];
    const d = [drawRandomCard(), drawRandomCard()];
    const pTotal = calcBlackjackTotal(p);
    if (pTotal === 21) {
      const dTotal = calcBlackjackTotal(d);
      const mult = dTotal === 21 ? 1.0 : 2.5;
      setBjHands({
        player: p.map((c) => c.label),
        playerTotal: pTotal,
        dealer: d.map((c) => c.label),
        dealerTotal: dTotal,
        verdict: dTotal === 21 ? 'PUSH 21 (1.0×)' : 'NATURAL BLACKJACK (2.5×)',
      });
      setBjLiveSession(null);
      recordPreviewEntry('blackjack', wager, mult, dTotal === 21 ? 'Push 21 vs 21' : 'Natural Blackjack 21!');
      return;
    }
    setBjHands(null);
    setBjLiveSession({ active: true, playerCards: p, dealerCards: d, wager });
  };

  const settleBlackjackHand = (
    pCards: Array<{ rank: string; suit: string; value: number; label: string }>,
    dCards: Array<{ rank: string; suit: string; value: number; label: string }>,
    wager: number
  ) => {
    const dealer = [...dCards];
    while (calcBlackjackTotal(dealer) < 17) {
      dealer.push(drawRandomCard());
    }
    const pTotal = calcBlackjackTotal(pCards);
    const dTotal = calcBlackjackTotal(dealer);
    let mult = 0;
    let verdict = 'DEALER WINS';
    if (pTotal > 21) {
      mult = 0;
      verdict = 'BUST (DEALER WINS)';
    } else if (dTotal > 21 || pTotal > dTotal) {
      mult = 2.0;
      verdict = 'PLAYER WINS (2.0×)';
    } else if (pTotal === dTotal) {
      mult = 1.0;
      verdict = 'PUSH (1.0× REFUND)';
    }
    setBjHands({
      player: pCards.map((c) => c.label),
      playerTotal: pTotal,
      dealer: dealer.map((c) => c.label),
      dealerTotal: dTotal,
      verdict,
    });
    setBjLiveSession(null);
    recordPreviewEntry('blackjack', wager, mult, `Player ${pTotal} vs Dealer ${dTotal} — ${verdict}`);
  };

  const handleBjHit = () => {
    if (!bjLiveSession?.active) return;
    const nextPlayer = [...bjLiveSession.playerCards, drawRandomCard()];
    if (calcBlackjackTotal(nextPlayer) >= 21) {
      settleBlackjackHand(nextPlayer, bjLiveSession.dealerCards, bjLiveSession.wager);
    } else {
      setBjLiveSession({ ...bjLiveSession, playerCards: nextPlayer });
    }
  };

  const handleBjStand = () => {
    if (!bjLiveSession?.active) return;
    settleBlackjackHand(bjLiveSession.playerCards, bjLiveSession.dealerCards, bjLiveSession.wager);
  };

  const handleBjDouble = () => {
    if (!bjLiveSession?.active) return;
    const nextPlayer = [...bjLiveSession.playerCards, drawRandomCard()];
    settleBlackjackHand(nextPlayer, bjLiveSession.dealerCards, bjLiveSession.wager * 2);
  };

  // Interactive Practice HiLo
  const handleInteractiveHiLoStep = (guess: 'high' | 'low', wager: number) => {
    const bet = buildHiLoBet(hiloRank, guess);
    const { resultIndex, multiplier } = derivePreviewOutcome(bet);
    const drawn = Math.max(1, Math.min(13, (resultIndex % 13) + 1));
    setHiloDrawnRank(drawn);
    const prevCardName = CARD_RANKS[hiloRank - 1];
    const nextCardName = CARD_RANKS[drawn - 1];
    setHiloRank(drawn);

    if (multiplier <= 0) {
      const lostWager = hiloStreak?.wager || wager;
      setHiloStreak(null);
      recordPreviewEntry(
        'hilo',
        lostWager,
        0,
        `Drew ${nextCardName} vs ${prevCardName} (${guess.toUpperCase()}) — Streak ended`
      );
      return;
    }

    const baseMult = hiloStreak?.active ? hiloStreak.cumulativeMult : 1.0;
    const nextMult = Number(Math.min(50, baseMult * multiplier).toFixed(2));
    setHiloStreak({
      active: true,
      steps: (hiloStreak?.steps || 0) + 1,
      cumulativeMult: nextMult,
      wager: hiloStreak?.wager || wager,
    });
  };

  const handleHiLoCashout = () => {
    if (!hiloStreak?.active) return;
    recordPreviewEntry(
      'hilo',
      hiloStreak.wager,
      hiloStreak.cumulativeMult,
      `Cashed out ${hiloStreak.steps}-card HiLo streak (${hiloStreak.cumulativeMult.toFixed(2)}×)`
    );
    setHiloStreak(null);
  };

  const handlePlay = async () => {
    setLastError(null);
    const wager = Number(wagerInput);
    if (!Number.isFinite(wager) || wager <= 0) {
      setLastError(isSw ? 'Weka kiasi halali cha bet.' : 'Enter a valid wager amount.');
      return;
    }

    if (playMode === 'preview') {
      if (activeGame === 'crash') {
        await handleStartInteractiveCrash(wager);
        return;
      }
      if (activeGame === 'mines') {
        handleStartInteractiveMines(wager);
        return;
      }
      if (activeGame === 'blackjack') {
        handleStartInteractiveBlackjack(wager);
        return;
      }
      if (activeGame === 'hilo') {
        handleInteractiveHiLoStep(hiloGuess, wager);
        return;
      }
      setBusy(true);
      setStatusMessage(isSw ? 'Inacheza...' : 'Playing...');
      const roundServerSeed = previewSecretSeedRef.current;
      const roundServerSeedHash =
        previewNextSeedHash || (await sha256Hex(roundServerSeed));
      const roundClientSeed = clientSeed;
      const roundNonce = previewNonceRef.current;
      previewNonceRef.current += 1;
      const roundGameHash = await computeGambaGameHash(
        roundServerSeed,
        roundClientSeed,
        roundNonce
      );
      const nextClientSeed = generateClientSeed();
      setClientSeed(nextClientSeed);
      void rotatePreviewCommitSeed(nextClientSeed);
      await new Promise((r) => setTimeout(r, 320));
      const betLen = Math.max(1, currentBetConfig.bet.length);
      const { resultNumber, resultIndex } = deriveGambaResultFromHash(roundGameHash, betLen);
      const multiplier = currentBetConfig.bet[resultIndex] ?? 0;
      const detail = applyGameVisualOutcome(activeGame, resultIndex, multiplier, roundGameHash);
      recordPreviewEntry(activeGame, wager, multiplier, detail, {
        mode: 'preview',
        gameId: activeGame,
        gameHash: roundGameHash,
        rngSeed: roundServerSeed,
        rngSeedHash: roundServerSeedHash,
        clientSeed: roundClientSeed,
        nonce: roundNonce,
        betLength: betLen,
        resultIndex,
        resultNumber,
      });
      setStatusMessage(null);
      setBusy(false);
      return;
    }

    // REAL ON-CHAIN SOLANA GAMBA V2 EXECUTION
    if (!activeSigner) {
      const msg = isSw
        ? 'Waleti hii haina Solana signing key (Watch-Only). Chagua SafeWallet yenye mnemonic au unganisha Phantom/Solflare.'
        : 'Active wallet has no Solana signing key. Switch to a SafeWallet vault with mnemonic or connect Phantom/Solflare.';
      setLastError(msg);
      pushToast(msg, 'error');
      return;
    }

    if (wager < currentPool.minWager) {
      const msg = isSw
        ? `Kiwango cha chini cha Gamba Pool ni ${currentPool.minWager} ${selectedToken}.`
        : `Gamba Pool minimum wager is ${currentPool.minWager} ${selectedToken}.`;
      setLastError(msg);
      return;
    }

    // Pre-flight maxPayout guard
    if (poolMaxPayout > 0 && wager * currentBetConfig.maxMult > poolMaxPayout) {
      const msg = isSw
        ? `Ushindi unaotarajiwa (${formatAmount(wager * currentBetConfig.maxMult, selectedToken)} ${selectedToken}) unazidi Max Payout ya Pool (${formatAmount(poolMaxPayout, selectedToken)} ${selectedToken}). Punguza dau hadi ${formatAmount(maxSafeWager, selectedToken)} ${selectedToken}.`
        : `Projected win (${formatAmount(wager * currentBetConfig.maxMult, selectedToken)} ${selectedToken}) exceeds Pool Max Payout (${formatAmount(poolMaxPayout, selectedToken)} ${selectedToken}). Max safe stake is ${formatAmount(maxSafeWager, selectedToken)} ${selectedToken}.`;
      setLastError(msg);
      pushToast(msg, 'error');
      return;
    }

    setBusy(true);
    setStatusMessage(
      isSw ? 'Inasaini muamala wa Gamba V2...' : 'Signing Gamba V2 Solana transaction...'
    );

    const outcome = await executeGambaV2OnChainPlay({
      wallet: activeSigner,
      token: selectedToken,
      wagerUi: wager,
      bet: currentBetConfig.bet,
      clientSeed,
      gameId: activeGame,
      creatorAddress: status.creatorAddress,
      creatorFeeRate: status.creatorFeeRate,
      jackpotFeeRate: status.jackpotFeeRate,
      onStatus: (m) => setStatusMessage(m),
    });

    setBusy(false);
    setStatusMessage(null);

    if (!outcome.ok || !outcome.result) {
      const errMsg = outcome.error || 'On-chain transaction did not complete.';
      setLastError(errMsg);
      pushToast(errMsg, 'error');
      return;
    }

    const r = outcome.result;
    const crashPt =
      activeGame === 'crash' ? deriveOnChainCrashPointFromHash(r.gameHash) : undefined;
    const detail = applyGameVisualOutcome(activeGame, r.resultIndex, r.multiplier, r.gameHash);
    const settledFair: SettledFairProof = {
      mode: 'onchain',
      gameId: activeGame,
      gameHash: r.gameHash,
      rngSeed: r.rngSeed,
      rngSeedHash: r.rngSeedHash,
      clientSeed: r.clientSeed,
      nonce: r.nonce,
      betLength: r.betLength,
      resultIndex: r.resultIndex,
      resultNumber: r.resultNumber,
      crashPoint: crashPt,
    };
    setLastSettledFair(settledFair);
    const entry: PlayHistoryEntry = {
      id: outcome.signature || `tx_${Date.now()}`,
      gameId: activeGame,
      gameName: GAMES_CATALOG.find((g) => g.id === activeGame)?.name || activeGame,
      token: selectedToken,
      wager: r.wagerUi,
      payout: r.payoutUi,
      multiplier: r.multiplier,
      won: r.payoutUi > 0,
      mode: 'onchain',
      signature: outcome.signature,
      solscanUrl: outcome.solscanUrl,
      detail,
      clientSeed: r.clientSeed,
      rngSeed: r.rngSeed,
      rngSeedHash: r.rngSeedHash,
      nonce: r.nonce,
      gameHash: r.gameHash,
      betLength: r.betLength,
      resultIndex: r.resultIndex,
      resultNumber: r.resultNumber,
      crashPoint: crashPt,
      createdAt: Date.now(),
    };
    setLastPlay(entry);
    setHistory((prev) => [entry, ...prev].slice(0, 25));
    setClientSeed(generateClientSeed());

    if (r.payoutUi > 0) {
      pushToast(
        isSw
          ? `Umeshinda ${formatAmount(r.payoutUi, selectedToken)} ${selectedToken} (${r.multiplier.toFixed(2)}×) On-Chain!`
          : `Won ${formatAmount(r.payoutUi, selectedToken)} ${selectedToken} (${r.multiplier.toFixed(2)}×) On-Chain!`,
        'success'
      );
    } else {
      pushToast(
        isSw ? 'Muamala umethibitishwa kwenye Solscan!' : 'Round settled on Solana — verified on Solscan.',
        'info'
      );
    }

    void loadStatusAndBalances();
  };

  const stepStake = (dir: -1 | 1) => {
    const step = selectedToken === 'SOL' ? 0.01 : 1;
    const next = Math.max(
      currentPool.minWager,
      floorToTokenPrecision((safeParsedWager || currentPool.minWager) + dir * step, selectedToken)
    );
    setWagerInput(String(next));
    setLastError(null);
  };

  const plinkoBuckets = useMemo(() => buildPlinkoBet(plinkoRisk), [plinkoRisk]);
  const minesCurrentMult = minesSession?.active
    ? computeMinesMultiplier(minesSession.bombs.length, minesSession.revealed.length)
    : 1.0;
  const minesNextMult = minesSession?.active
    ? computeMinesMultiplier(minesSession.bombs.length, minesSession.revealed.length + 1)
    : computeMinesMultiplier(minesCount, 1);
  const minesLivePayout = minesSession?.active ? minesSession.wager * minesCurrentMult : 0;
  const crashLivePayout = crashFlightActive && crashFlightRef.current
    ? crashFlightRef.current.wager * crashDisplay
    : 0;

  const isAnyInteractiveRoundActive =
    (activeGame === 'crash' && crashFlightActive) ||
    (activeGame === 'mines' && Boolean(minesSession?.active)) ||
    (activeGame === 'blackjack' && Boolean(bjLiveSession?.active)) ||
    (activeGame === 'hilo' && Boolean(hiloStreak?.active));

  const switchGame = (id: GambaGameId) => {
    if (crashTimerRef.current !== null) {
      window.clearInterval(crashTimerRef.current);
      crashTimerRef.current = null;
    }
    setCrashFlightActive(false);
    setMinesSession(null);
    setBjLiveSession(null);
    setHiloStreak(null);
    setActiveGame(id);
    setLastError(null);
  };

  return (
    <div className="max-w-xl mx-auto space-y-3 pb-10">
      {/* 1. COMPACT TOP BAR: CASINO + BALANCE + REAL/PREVIEW (exact 1win / Spribe top header) */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <h1 className="font-display text-lg sm:text-xl font-black tracking-tight text-white">
            CASINO
          </h1>
          <div className="inline-flex items-center rounded-lg bg-[#0D1A2F] border border-[#1E3559] p-0.5 text-[11px] font-bold">
            {(['SOL', 'USDC'] as GambaTokenSymbol[]).map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setSelectedToken(sym)}
                className={`px-2 py-1 rounded-md transition-colors tabular-nums ${
                  selectedToken === sym
                    ? 'bg-[#1F75FE] text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {sym === 'SOL'
                  ? `${balances.solTotalPlayable.toFixed(3)} SOL`
                  : `$${balances.usdcSpl.toFixed(2)}`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg bg-[#0D1A2F] border border-[#1E3559] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => {
                setPlayMode('onchain');
                setCrashFlightActive(false);
                setMinesSession(null);
                setBjLiveSession(null);
                setHiloStreak(null);
                setLastError(null);
              }}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                playMode === 'onchain' ? 'bg-[#22C55E] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Real
            </button>
            <button
              type="button"
              onClick={() => {
                setPlayMode('preview');
                setLastError(null);
              }}
              className={`px-2.5 py-1 rounded-md transition-colors ${
                playMode === 'preview' ? 'bg-[#1F75FE] text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Preview
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadStatusAndBalances()}
            disabled={loadingBalances}
            aria-label="Refresh balances"
            className="w-8 h-8 rounded-lg bg-[#0D1A2F] border border-[#1E3559] text-sky-200 hover:border-sky-400 flex items-center justify-center"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingBalances ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 2. COMPACT SINGLE-ROW SWIPEABLE 9-GAME BAR */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {GAMES_CATALOG.map((g) => {
          const Icon = g.icon;
          const active = activeGame === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => switchGame(g.id)}
              className={`shrink-0 h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-all ${
                active
                  ? 'bg-[#1F75FE] border-sky-300 text-white shadow-[0_6px_18px_-6px_rgba(31,117,254,0.8)]'
                  : 'bg-[#0D1A2F] border-[#1E3559] text-slate-300 hover:text-white hover:border-sky-400/50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{g.name}</span>
            </button>
          );
        })}
      </div>

      {/* 3. UNIFIED SINGLE-SCREEN GAME CABINET (GAME + CONTROLS + MORPHING BET/CASHOUT BUTTON TOGETHER!) */}
      <section className="rounded-2xl bg-gradient-to-b from-[#101D33] via-[#0B1526] to-[#08101E] border border-[#1E3559] p-3 sm:p-4 space-y-3 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)]">
        {/* Slim Cabinet Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-white">
              {GAMES_CATALOG.find((g) => g.id === activeGame)?.name}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#162947] border border-[#264675] text-[10px] font-mono font-bold text-[#F5B700] tabular-nums">
              {currentBetConfig.headlineMult}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                playMode === 'onchain'
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                  : 'bg-sky-500/15 text-sky-300 border border-sky-400/30'
              }`}
            >
              {playMode === 'onchain'
                ? isSw
                  ? 'On-Chain (Single-Shot)'
                  : 'On-Chain (Single-Shot)'
                : isSw
                ? 'Interactive Preview'
                : 'Interactive Preview'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setShowModeInfo((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white"
          >
            <Info className="w-3.5 h-3.5 text-sky-400" />
            <span>{isSw ? 'Maelezo' : 'How it works'}</span>
          </button>
        </div>

        {showModeInfo && (
          <div className="rounded-xl bg-[#0D1D36] border border-sky-400/30 px-3 py-2 text-[11px] text-sky-100 leading-snug">
            {INTERACTIVE_PREVIEW_GAMES.has(activeGame)
              ? isSw
                ? 'Real Mode (On-Chain): Gamba V2 inathibitisha raundi kwa muamala mmoja tu wa Solana kulingana na shabaha/miraba yako. Preview Mode: Inacheza hatua kwa hatua (Live Cash Out, Hit/Stand, kubonyeza mraba mmoja-mmoja) bila pesa halisi.'
                : 'Real Mode (On-Chain): Gamba V2 settles in 1 atomic Solana TX at your selected target/tiles. Preview Mode: Interactive live Cash Out, Hit/Stand, and tile-by-tile play with no real funds.'
              : isSw
              ? 'Kila raundi ya Real Mode inasainiwa kwenye Solana kupitia Gamba V2 na kulipwa papo hapo na liquidity pool.'
              : 'Every Real Mode round signs on Solana via Gamba V2 and pays directly from the shared liquidity pool.'}
          </div>
        )}

        {/* ===== GAME STAGE (COMPACT SO BUTTONS STAY RIGHT BELOW YOUR THUMB!) ===== */}
        <div className="rounded-2xl bg-[#070E1A] border border-[#192D4E] p-3">
          {/* MINES — Exact 1win / CaveMines 5×5 Teal Bevel Tiles + Golden Stars */}
          {activeGame === 'mines' && (
            <div className="grid grid-cols-5 gap-2 max-w-[340px] mx-auto">
              {minesBoard.map((cell, idx) => {
                const isPickedOnChain = playMode === 'onchain' && minesSelectedTiles.includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleMinesTileClick(idx)}
                    className={`aspect-square rounded-xl flex items-center justify-center transition-all active:scale-95 ${
                      cell === 'gem'
                        ? 'bg-[#121F36] border border-amber-400/50 shadow-[inset_0_0_16px_rgba(245,183,0,0.28)]'
                        : cell === 'bomb'
                        ? 'bg-rose-950/80 border border-rose-500 shadow-[0_0_14px_rgba(244,63,94,0.45)]'
                        : isPickedOnChain
                        ? 'bg-gradient-to-b from-[#38BDF8] to-[#0284C7] border border-sky-200/70 shadow-[0_4px_0_#075985] text-white'
                        : 'bg-gradient-to-b from-[#2BC0C8] via-[#1B99A3] to-[#11737D] border-t border-cyan-200/45 shadow-[0_4px_0_#0A4A52] hover:brightness-110'
                    }`}
                  >
                    {cell === 'gem' ? (
                      <Star className="w-7 h-7 text-[#F59E0B] fill-[#FBBF24] drop-shadow-[0_0_10px_rgba(251,191,36,0.85)]" />
                    ) : cell === 'bomb' ? (
                      <Bomb className="w-6 h-6 text-rose-400" />
                    ) : isPickedOnChain ? (
                      <Star className="w-5 h-5 text-white/95 fill-white/80" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {/* CRASH — Exact Spribe Aviator Flight Radar Screen */}
          {activeGame === 'crash' && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {crashRecentPoints.map((pt, i) => (
                  <span
                    key={i}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold tabular-nums ${
                      pt >= 2
                        ? 'bg-purple-500/20 text-purple-300 border border-purple-400/30'
                        : 'bg-sky-500/15 text-sky-300 border border-sky-400/25'
                    }`}
                  >
                    {pt.toFixed(2)}×
                  </span>
                ))}
              </div>
              <div className="relative h-[196px] rounded-xl bg-[radial-gradient(ellipse_at_bottom_left,_rgba(239,68,68,0.22),_rgba(8,14,27,0.98)_70%)] border border-[#1E3559] overflow-hidden flex flex-col items-center justify-center">
                {/* Rising Flight Curve */}
                <svg
                  viewBox="0 0 320 150"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  preserveAspectRatio="none"
                >
                  <path
                    d={`M 0 150 Q ${Math.min(220, 40 + crashDisplay * 32)} ${Math.max(
                      30,
                      145 - crashDisplay * 18
                    )} ${Math.min(310, 20 + crashDisplay * 55)} ${Math.max(
                      16,
                      142 - crashDisplay * 26
                    )}`}
                    fill="none"
                    stroke={crashFlightActive ? '#22C55E' : '#EF4444'}
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </svg>

                <Rocket
                  className={`w-7 h-7 mb-1 relative z-10 ${
                    crashFlightActive
                      ? 'text-emerald-400 animate-bounce'
                      : 'text-rose-400'
                  }`}
                />
                <div
                  className={`relative z-10 font-mono text-5xl font-black tracking-tight tabular-nums ${
                    crashFlightActive
                      ? 'text-white drop-shadow-[0_0_20px_rgba(34,197,94,0.55)]'
                      : crashFlightCrashedAt !== null && !lastPlay?.won
                      ? 'text-rose-400'
                      : 'text-white'
                  }`}
                >
                  {crashDisplay.toFixed(2)}×
                </div>
                <div className="relative z-10 text-[11px] font-bold uppercase tracking-wider mt-1 text-slate-300">
                  {crashFlightActive
                    ? isSw
                      ? 'INARUKA LIVE — BONYEZA CASH OUT CHINI!'
                      : 'FLYING LIVE — TAP CASH OUT BELOW!'
                    : crashFlightCrashedAt !== null && !lastPlay?.won
                    ? 'FLEW AWAY!'
                    : playMode === 'onchain'
                    ? `AUTO-CASHOUT @ ${crashTarget.toFixed(2)}×`
                    : isSw
                    ? 'TAYARI KURUKA'
                    : 'READY FOR TAKEOFF'}
                </div>
              </div>
            </div>
          )}

          {/* PLINKO */}
          {activeGame === 'plinko' && (
            <div className="space-y-3 py-1">
              <div className="flex flex-col items-center gap-2">
                {[3, 4, 5, 6, 7, 8].map((rowCount) => (
                  <div key={rowCount} className="flex items-center gap-3.5">
                    {Array.from({ length: rowCount }).map((_, idx) => (
                      <span
                        key={idx}
                        className="w-2 h-2 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.8)]"
                      />
                    ))}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {plinkoBuckets.map((m, idx) => (
                  <div
                    key={idx}
                    className={`py-1.5 rounded text-center font-mono text-[10px] font-bold tabular-nums border transition-all ${
                      plinkoHitBucket === idx
                        ? 'bg-[#F59E0B] text-[#08101E] border-amber-200 scale-105'
                        : m >= 2
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35'
                        : m >= 1
                        ? 'bg-sky-500/20 text-sky-200 border-sky-400/30'
                        : 'bg-[#101D33] text-slate-400 border-[#1E3559]'
                    }`}
                  >
                    {m.toFixed(1)}×
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* DICE */}
          {activeGame === 'dice' && (
            <div className="py-4 px-2 space-y-4 text-center">
              <div className="font-mono text-5xl font-black text-white tabular-nums">
                {diceRolled !== null ? diceRolled : '--'}
              </div>
              <div className="relative h-4 rounded-full bg-rose-500/30 border border-[#234876] overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#22C55E] to-emerald-400"
                  style={{ width: `${diceUnder}%` }}
                />
                {diceRolled !== null && (
                  <div
                    className="absolute top-0 bottom-0 w-1.5 bg-[#F5B700] shadow-[0_0_12px_#F5B700]"
                    style={{ left: `${diceRolled}%` }}
                  />
                )}
              </div>
              <div className="flex justify-between text-[11px] font-mono text-slate-300">
                <span>0</span>
                <span className="text-emerald-400 font-bold">Win &lt; {diceUnder} ({diceUnder}%)</span>
                <span>99</span>
              </div>
            </div>
          )}

          {/* FLIP */}
          {activeGame === 'flip' && (
            <div className="py-5 text-center space-y-3">
              <div
                className={`w-24 h-24 mx-auto rounded-full bg-gradient-to-br from-[#FBBF24] via-[#D97706] to-[#92400E] border-4 border-amber-200/70 flex items-center justify-center shadow-[0_0_32px_rgba(245,158,11,0.35)] ${
                  busy ? 'animate-spin' : ''
                }`}
              >
                <span className="font-display text-3xl font-black text-[#08101E] uppercase">
                  {(flipResultSide || flipChoice).slice(0, 1)}
                </span>
              </div>
              <div className="text-xs font-black uppercase tracking-widest text-white">
                {flipResultSide ? `Landed: ${flipResultSide}` : `Picked: ${flipChoice}`}
              </div>
            </div>
          )}

          {/* HILO */}
          {activeGame === 'hilo' && (
            <div className="py-3 flex items-center justify-center gap-5">
              <div className="text-center space-y-1">
                <div className="text-[10px] text-sky-300 uppercase font-bold">Current</div>
                <div className="w-20 h-28 rounded-xl bg-white text-[#08101E] border-2 border-sky-400 flex flex-col items-center justify-center shadow-lg">
                  <span className="text-3xl font-black">{CARD_RANKS[hiloRank - 1]}</span>
                  <span className="text-base text-[#1F75FE]">♠</span>
                </div>
              </div>
              {hiloDrawnRank !== null && (
                <div className="text-center space-y-1">
                  <div className="text-[10px] text-amber-300 uppercase font-bold">Drawn</div>
                  <div className="w-20 h-28 rounded-xl bg-[#112442] text-white border-2 border-emerald-400 flex flex-col items-center justify-center shadow-lg">
                    <span className="text-3xl font-black">{CARD_RANKS[hiloDrawnRank - 1]}</span>
                    <span className="text-base text-emerald-400">♦</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ROULETTE */}
          {activeGame === 'roulette' && (
            <div className="py-4 text-center space-y-2">
              <div
                className={`w-24 h-24 mx-auto rounded-full border-4 flex items-center justify-center ${
                  rouletteLanded === null
                    ? 'border-sky-400/60 bg-[#112442] text-sky-200'
                    : rouletteLanded === 0
                    ? 'border-emerald-400 bg-emerald-600/35 text-emerald-100'
                    : ROULETTE_RED_NUMBERS.has(rouletteLanded)
                    ? 'border-rose-400 bg-rose-600/35 text-rose-100'
                    : 'border-slate-300 bg-slate-800 text-white'
                } ${busy ? 'animate-spin' : ''}`}
              >
                <span className="font-mono text-3xl font-black tabular-nums">
                  {rouletteLanded !== null ? rouletteLanded : '0–36'}
                </span>
              </div>
              <div className="text-[11px] text-slate-400">European Single-Zero Wheel (0–36)</div>
            </div>
          )}

          {/* BLACKJACK */}
          {activeGame === 'blackjack' && (
            <div className="space-y-2 py-1">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-[#0A2424] border border-emerald-500/30 p-3 text-center">
                  <div className="text-[10px] uppercase font-bold text-emerald-300">Your Hand</div>
                  <div className="text-xl font-black text-white mt-1">
                    {bjLiveSession?.active
                      ? bjLiveSession.playerCards.map((c) => c.label).join(' ')
                      : bjHands
                      ? bjHands.player.join(' ')
                      : 'A♠ K♦'}
                  </div>
                  <div className="text-[11px] font-mono font-bold text-[#F5B700] mt-0.5">
                    {bjLiveSession?.active
                      ? calcBlackjackTotal(bjLiveSession.playerCards)
                      : bjHands
                      ? bjHands.playerTotal
                      : 21}
                  </div>
                </div>
                <div className="rounded-xl bg-[#0D1A2F] border border-[#1E3559] p-3 text-center">
                  <div className="text-[10px] uppercase font-bold text-slate-400">Dealer</div>
                  <div className="text-xl font-black text-slate-100 mt-1">
                    {bjLiveSession?.active
                      ? `${bjLiveSession.dealerCards[0].label} ??`
                      : bjHands
                      ? bjHands.dealer.join(' ')
                      : '10♣ ?'}
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 mt-0.5">
                    {bjLiveSession?.active
                      ? bjLiveSession.dealerCards[0].value
                      : bjHands
                      ? bjHands.dealerTotal
                      : '--'}
                  </div>
                </div>
              </div>
              {bjHands && !bjLiveSession?.active && (
                <div className="text-center text-xs font-black text-[#F5B700]">{bjHands.verdict}</div>
              )}
            </div>
          )}

          {/* SLOTS */}
          {activeGame === 'slots' && (
            <div className="py-4 flex justify-center">
              <div className="inline-flex items-center gap-2.5 p-3 rounded-xl bg-[#101D33] border-2 border-[#F5B700]/45">
                {slotReels.map((sym, i) => (
                  <div
                    key={i}
                    className={`w-16 h-20 rounded-lg bg-[#070E1A] border border-[#1E3559] flex items-center justify-center text-3xl ${
                      busy ? 'animate-pulse' : ''
                    }`}
                  >
                    {sym}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ===== NEXT-STEP / GAME PARAMETER STRIP (DIRECTLY TOUCHING THE GAME BOARD!) ===== */}
        <div className="rounded-xl bg-[#0D1A2F] border border-[#1D3357] px-3 py-2">
          {activeGame === 'mines' && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Star className="w-4 h-4 text-[#FBBF24] fill-[#FBBF24] shrink-0" />
                <div className="truncate">
                  <div className="text-[10px] text-slate-400 leading-none">
                    {minesSession?.active
                      ? isSw
                        ? 'Hatua Inayofuata'
                        : 'Next Star'
                      : isSw
                      ? 'Ushindi (Max)'
                      : 'Max Win'}
                  </div>
                  <div className="font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
                    {minesSession?.active
                      ? `${formatAmount(minesSession.wager * minesNextMult, selectedToken)} ${selectedToken} (${minesNextMult.toFixed(2)}×)`
                      : `${formatAmount(projectedMaxPayout, selectedToken)} ${selectedToken}`}
                  </div>
                </div>
              </div>

              {minesSession?.active ? (
                <div className="flex items-center gap-1 font-mono text-[11px] font-bold">
                  <span className="px-2 py-1 rounded-md bg-[#162B4D] text-white">
                    {minesNextMult.toFixed(2)}×
                  </span>
                  <span className="px-2 py-1 rounded-md bg-[#101F3A] text-slate-400">
                    {computeMinesMultiplier(
                      minesSession.bombs.length,
                      minesSession.revealed.length + 2
                    ).toFixed(2)}
                    ×
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.max(1, minesCount - 1);
                      setMinesCount(next);
                    }}
                    className="w-7 h-7 rounded-lg bg-[#162947] text-white flex items-center justify-center hover:bg-[#1F3A63]"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <div className="text-center min-w-[46px]">
                    <div className="text-xs font-black text-white leading-none">{minesCount}</div>
                    <div className="text-[9px] text-slate-400">{isSw ? 'Mabomu' : 'Traps'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = Math.min(20, minesCount + 1);
                      setMinesCount(next);
                      if (minesGems > 25 - next) setMinesGems(Math.max(1, 25 - next));
                    }}
                    className="w-7 h-7 rounded-lg bg-[#162947] text-white flex items-center justify-center hover:bg-[#1F3A63]"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {activeGame === 'crash' && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-[11px] font-semibold text-slate-300">
                {isSw ? 'Auto-Cashout:' : 'Auto-Cashout:'}
              </span>
              <div className="flex items-center gap-1.5">
                {[1.5, 2.0, 3.0, 5.0].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCrashTarget(m)}
                    className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold ${
                      Math.abs(crashTarget - m) < 0.05
                        ? 'bg-[#1F75FE] text-white'
                        : 'bg-[#162947] text-slate-300 hover:text-white'
                    }`}
                  >
                    {m.toFixed(1)}×
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeGame === 'plinko' && (
            <div className="grid grid-cols-3 gap-1.5">
              {(['low', 'medium', 'high'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setPlinkoRisk(r)}
                  className={`h-8 rounded-lg text-xs font-bold capitalize ${
                    plinkoRisk === r
                      ? 'bg-[#1F75FE] text-white'
                      : 'bg-[#162947] text-slate-300'
                  }`}
                >
                  {r} Risk
                </button>
              ))}
            </div>
          )}

          {activeGame === 'dice' && (
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-bold text-slate-300 whitespace-nowrap">
                Under {diceUnder}
              </span>
              <input
                type="range"
                min={5}
                max={95}
                value={diceUnder}
                onChange={(e) => setDiceUnder(Number(e.target.value))}
                className="flex-1 accent-[#22C55E]"
              />
              <span className="text-[11px] font-mono font-bold text-[#F5B700]">
                {currentBetConfig.maxMult.toFixed(2)}×
              </span>
            </div>
          )}

          {activeGame === 'flip' && (
            <div className="grid grid-cols-2 gap-2">
              {(['heads', 'tails'] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => setFlipChoice(side)}
                  className={`h-8 rounded-lg text-xs font-black uppercase ${
                    flipChoice === side
                      ? 'bg-[#1F75FE] text-white'
                      : 'bg-[#162947] text-slate-300'
                  }`}
                >
                  {side}
                </button>
              ))}
            </div>
          )}

          {activeGame === 'hilo' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setHiloGuess('high');
                  if (hiloStreak?.active) handleInteractiveHiLoStep('high', hiloStreak.wager);
                }}
                className={`h-9 rounded-lg text-xs font-black ${
                  hiloGuess === 'high'
                    ? 'bg-emerald-500/25 border border-emerald-400 text-emerald-200'
                    : 'bg-[#162947] text-slate-300'
                }`}
              >
                HIGHER ({CARD_RANKS[hiloRank - 1]}+)
              </button>
              <button
                type="button"
                onClick={() => {
                  setHiloGuess('low');
                  if (hiloStreak?.active) handleInteractiveHiLoStep('low', hiloStreak.wager);
                }}
                className={`h-9 rounded-lg text-xs font-black ${
                  hiloGuess === 'low'
                    ? 'bg-rose-500/25 border border-rose-400 text-rose-200'
                    : 'bg-[#162947] text-slate-300'
                }`}
              >
                LOWER ({CARD_RANKS[hiloRank - 1]}-)
              </button>
            </div>
          )}

          {activeGame === 'roulette' && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-6 gap-1">
                {(['red', 'black', 'green', 'even', 'odd', 'number'] as const).map((bt) => (
                  <button
                    key={bt}
                    type="button"
                    onClick={() => setRouletteBetType(bt)}
                    className={`h-7 rounded text-[10px] font-bold uppercase ${
                      rouletteBetType === bt
                        ? 'bg-[#1F75FE] text-white'
                        : 'bg-[#162947] text-slate-300'
                    }`}
                  >
                    {bt === 'number' ? `#${rouletteNumber}` : bt}
                  </button>
                ))}
              </div>
              {rouletteBetType === 'number' && (
                <div className="flex items-center justify-between text-[11px] pt-1">
                  <span className="text-slate-300">Number (0–36):</span>
                  <input
                    type="number"
                    min={0}
                    max={36}
                    value={rouletteNumber}
                    onChange={(e) =>
                      setRouletteNumber(Math.max(0, Math.min(36, Number(e.target.value) || 0)))
                    }
                    className="w-16 h-7 rounded bg-[#08101E] border border-[#264675] text-center font-mono text-white"
                  />
                </div>
              )}
            </div>
          )}

          {(activeGame === 'blackjack' || activeGame === 'slots') && (
            <div className="flex items-center justify-between text-[11px] tabular-nums">
              <span className="text-slate-300">
                {activeGame === 'blackjack'
                  ? 'Win 2.0× · Blackjack 2.5× · Push 1.0×'
                  : 'Triple 👑 6.0× · Triple 💎 2.5×'}
              </span>
              <span className="font-mono font-bold text-emerald-400">
                Max {formatAmount(projectedMaxPayout, selectedToken)} {selectedToken}
              </span>
            </div>
          )}
        </div>

        {/* ===== UNIFIED THUMB DOCK: [- STAKE +] + ONE MORPHING PLAY / CASH OUT BUTTON ===== */}
        <div className="rounded-xl bg-[#0D1A2F] border border-[#1D3357] p-2.5 space-y-2.5">
          {/* Compact - [ Stake ] + Stepper (Exact 1win Mines / Spribe Aviator Style!) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isAnyInteractiveRoundActive}
              onClick={() => stepStake(-1)}
              className="w-10 h-10 rounded-xl bg-[#162947] text-white hover:bg-[#1E3963] disabled:opacity-40 flex items-center justify-center shrink-0"
            >
              <Minus className="w-4 h-4" />
            </button>

            <div className="flex-1 relative">
              <input
                type="number"
                step="any"
                disabled={isAnyInteractiveRoundActive}
                min={currentPool.minWager}
                value={wagerInput}
                onChange={(e) => {
                  setWagerInput(e.target.value);
                  setLastError(null);
                }}
                className={`w-full h-10 px-3 pr-14 rounded-xl bg-[#070E1A] border text-center font-mono text-sm font-black text-white tabular-nums focus:outline-none disabled:opacity-60 ${
                  exceedsPoolMaxPayout
                    ? 'border-rose-400'
                    : 'border-[#213B63] focus:border-sky-400'
                }`}
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-black text-[#F5B700]">
                {selectedToken}
              </span>
            </div>

            <button
              type="button"
              disabled={isAnyInteractiveRoundActive}
              onClick={() => stepStake(1)}
              className="w-10 h-10 rounded-xl bg-[#162947] text-white hover:bg-[#1E3963] disabled:opacity-40 flex items-center justify-center shrink-0"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Pre-flight maxPayout Warning (only shown when stake exceeds pool cap) */}
          {exceedsPoolMaxPayout && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-400/45 px-2.5 py-2 text-[11px] text-rose-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span>
                  {isSw
                    ? `Inazidi Pool Max (${formatAmount(poolMaxPayout, selectedToken)} ${selectedToken})`
                    : `Exceeds Pool Max (${formatAmount(poolMaxPayout, selectedToken)} ${selectedToken})`}
                </span>
              </div>
              {maxSafeWager >= currentPool.minWager && (
                <button
                  type="button"
                  onClick={() => {
                    setWagerInput(String(maxSafeWager));
                    setLastError(null);
                  }}
                  className="px-2 py-1 rounded bg-rose-500 text-white font-bold whitespace-nowrap"
                >
                  Set {formatAmount(maxSafeWager, selectedToken)}
                </button>
              )}
            </div>
          )}

          {lastError && !exceedsPoolMaxPayout && (
            <div className="rounded-lg bg-rose-500/15 border border-rose-400/40 px-2.5 py-1.5 text-[11px] text-rose-100 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>{lastError}</span>
            </div>
          )}

          {/* === THE MORPHING PRIMARY THUMB BUTTON (SAME EXACT POSITION FOR BET & CASH OUT!) === */}
          {activeGame === 'crash' && crashFlightActive ? (
            <button
              type="button"
              onClick={handleManualCrashCashout}
              className="w-full h-14 rounded-xl bg-gradient-to-r from-[#F97316] via-[#FB923C] to-[#EA580C] text-white font-black text-base tracking-wide shadow-[0_10px_28px_-6px_rgba(249,115,22,0.8)] hover:brightness-110 active:scale-[0.99] flex flex-col items-center justify-center leading-tight"
            >
              <span>
                {isSw ? 'CASH OUT SASA' : 'CASH OUT'} · {crashDisplay.toFixed(2)}×
              </span>
              <span className="text-xs font-mono opacity-95">
                +{formatAmount(crashLivePayout, selectedToken)} {selectedToken}
              </span>
            </button>
          ) : activeGame === 'mines' && minesSession?.active ? (
            minesSession.revealed.length > 0 ? (
              <button
                type="button"
                onClick={handleMinesCashout}
                className="w-full h-14 rounded-xl bg-gradient-to-r from-[#F97316] via-[#FB923C] to-[#EA580C] text-white font-black text-base tracking-wide shadow-[0_10px_28px_-6px_rgba(249,115,22,0.8)] hover:brightness-110 active:scale-[0.99] flex flex-col items-center justify-center leading-tight"
              >
                <span>
                  {formatAmount(minesLivePayout, selectedToken)} {selectedToken}
                </span>
                <span className="text-xs font-bold uppercase opacity-95">
                  {isSw ? 'CHUKUA USHINDI (CASH OUT)' : 'CASH OUT'} ({minesCurrentMult.toFixed(2)}×)
                </span>
              </button>
            ) : (
              <div className="w-full h-14 rounded-xl bg-[#162947] border border-cyan-400/35 text-cyan-200 font-bold text-sm flex items-center justify-center">
                {isSw ? 'Bonyeza kigae kimoja juu kufungua nyota ★' : 'Tap any tile above to reveal a star ★'}
              </div>
            )
          ) : activeGame === 'blackjack' && bjLiveSession?.active ? (
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleBjHit}
                className="h-14 rounded-xl bg-gradient-to-b from-[#22C55E] to-[#16A34A] text-white font-black text-sm uppercase shadow-lg active:scale-95"
              >
                HIT
              </button>
              <button
                type="button"
                onClick={handleBjStand}
                className="h-14 rounded-xl bg-gradient-to-b from-[#F97316] to-[#EA580C] text-white font-black text-sm uppercase shadow-lg active:scale-95"
              >
                STAND
              </button>
              <button
                type="button"
                onClick={handleBjDouble}
                className="h-14 rounded-xl bg-gradient-to-b from-[#2388FF] to-[#1D4ED8] text-white font-black text-sm uppercase shadow-lg active:scale-95"
              >
                2× DBL
              </button>
            </div>
          ) : activeGame === 'hilo' && hiloStreak?.active ? (
            <button
              type="button"
              onClick={handleHiLoCashout}
              className="w-full h-14 rounded-xl bg-gradient-to-r from-[#F97316] via-[#FB923C] to-[#EA580C] text-white font-black text-base shadow-[0_10px_28px_-6px_rgba(249,115,22,0.8)] flex flex-col items-center justify-center leading-tight"
            >
              <span>
                {formatAmount(hiloStreak.wager * hiloStreak.cumulativeMult, selectedToken)}{' '}
                {selectedToken}
              </span>
              <span className="text-xs uppercase opacity-95">
                CASH OUT ({hiloStreak.cumulativeMult.toFixed(2)}× · {hiloStreak.steps} streak)
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || exceedsPoolMaxPayout}
              onClick={() => void handlePlay()}
              className={`w-full h-14 rounded-xl font-black text-base tracking-wide inline-flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed ${
                playMode === 'onchain'
                  ? 'bg-gradient-to-r from-[#22C55E] via-[#1CA94C] to-[#15803D] text-white shadow-[0_10px_28px_-8px_rgba(34,197,94,0.75)] hover:brightness-110'
                  : 'bg-gradient-to-r from-[#2388FF] via-[#1F75FE] to-[#1A56B0] text-white shadow-[0_10px_28px_-8px_rgba(35,136,255,0.75)] hover:brightness-110'
              }`}
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span className="text-sm">{statusMessage || (isSw ? 'Inathibitisha...' : 'Confirming...')}</span>
                </>
              ) : playMode === 'onchain' ? (
                <>
                  <ShieldCheck className="w-5 h-5" />
                  <span>
                    {isSw
                      ? `CHEZA ON-CHAIN · ${wagerInput} ${selectedToken}`
                      : `PLAY ON-CHAIN · ${wagerInput} ${selectedToken}`}
                  </span>
                </>
              ) : (
                <span>
                  {isSw
                    ? `CHEZA (PREVIEW) · ${wagerInput} ${selectedToken}`
                    : `PLAY (PREVIEW) · ${wagerInput} ${selectedToken}`}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Compact Last Result Strip (1 line inside cabinet) */}
        {lastPlay && (
          <div
            className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 text-xs ${
              lastPlay.won
                ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-100'
                : 'bg-[#08101E] border-[#1D3357] text-slate-300'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Trophy
                className={`w-3.5 h-3.5 shrink-0 ${
                  lastPlay.won ? 'text-[#FBBF24]' : 'text-slate-500'
                }`}
              />
              <span className="truncate font-semibold">
                {lastPlay.gameName}: {lastPlay.detail} (
                <strong className="text-[#FBBF24]">
                  {formatAmount(lastPlay.payout, lastPlay.token)} {lastPlay.token}
                </strong>
                )
              </span>
            </div>
            {lastPlay.solscanUrl && (
              <a
                href={lastPlay.solscanUrl}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 inline-flex items-center gap-1 text-[11px] font-bold text-sky-300 hover:text-white"
              >
                <span>TX</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}

        {/* ===== SPRIBE / 1WIN STYLE READ-ONLY PROVABLY FAIR HASH STRIP (VISIBLE ALWAYS · NO COPY BUTTON) ===== */}
        {(() => {
          const isRealMode = playMode === 'onchain';
          const activeNextHash = isRealMode
            ? onChainFair?.nextRngSeedHashed || null
            : previewNextGameHash || null;
          const activeDisplayProof: {
            mode: 'onchain' | 'preview';
            gameHash: string;
            rngSeed: string;
            clientSeed: string;
            nonce: number;
            betLength: number;
            resultIndex: number | null;
            crashPoint?: number | null;
          } | null =
            lastSettledFair && lastSettledFair.mode === playMode
              ? lastSettledFair
              : isRealMode &&
                onChainFair?.lastGameHash &&
                onChainFair.lastRngSeed &&
                onChainFair.lastClientSeed &&
                onChainFair.lastNonce !== null
              ? {
                  mode: 'onchain',
                  gameHash: onChainFair.lastGameHash,
                  rngSeed: onChainFair.lastRngSeed,
                  clientSeed: onChainFair.lastClientSeed,
                  nonce: onChainFair.lastNonce,
                  betLength: onChainFair.lastBetLength || 100,
                  resultIndex: onChainFair.lastResultIndex,
                  crashPoint: onChainFair.lastCrashPoint,
                }
              : null;

          return (
            <div className="rounded-xl bg-[#070E1A] border border-[#1B3154] p-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>
                    {isSw
                      ? 'Provably Fair · Hash Halisi (Read-Only)'
                      : 'Provably Fair · Real Game Hash (Read-Only)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (activeDisplayProof) {
                      openProofInVerifier(activeDisplayProof);
                    } else {
                      setFooterTab('fair');
                    }
                  }}
                  className="text-[10px] font-bold text-sky-300 hover:text-white underline underline-offset-2"
                >
                  {isSw ? 'Hakiki Hash' : 'Verify Hash'}
                </button>
              </div>

              {/* 1. TOP: CURRENT / LAST GAME HASH (HMAC-SHA256 · Read-Only · ALWAYS VISIBLE, NO COPY BUTTON) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-bold uppercase tracking-wide text-emerald-300">
                    CURRENT / LAST GAME HASH (HMAC-SHA256 · Read-Only)
                  </span>
                  {activeDisplayProof && (
                    <span className="font-mono text-[#F5B700] font-bold shrink-0">
                      {!crashFlightActive &&
                      activeDisplayProof.crashPoint !== undefined &&
                      activeDisplayProof.crashPoint !== null
                        ? `${isSw ? 'Kidege' : 'Crash'}: ${activeDisplayProof.crashPoint.toFixed(2)}×`
                        : `#${activeDisplayProof.nonce}`}
                    </span>
                  )}
                </div>

                {activeDisplayProof ? (
                  <input
                    type="text"
                    readOnly
                    value={activeDisplayProof.gameHash}
                    aria-label="Current or Last Game Hash Read-Only"
                    className="w-full h-7 px-2 rounded-lg bg-[#0B1526] border border-emerald-500/30 font-mono text-[10px] text-emerald-200 select-text focus:outline-none cursor-default"
                  />
                ) : (
                  <div className="rounded-lg bg-[#0B1526] border border-[#1E3559] px-2.5 py-1.5 text-[10px] text-slate-400">
                    {isRealMode
                      ? isSw
                        ? 'Inasubiri bet yako ya 1 ya Solana (hakuna hash fake — itaonekana baada ya raundi ya 1 on-chain).'
                        : 'Awaiting your 1st Solana bet (no fake hash — appears once your 1st on-chain round settles).'
                      : isSw
                      ? 'Bonyeza Cheza (Preview) — NEXT GAME HASH hapa chini itapanda hapa moja kwa moja.'
                      : 'Press Play (Preview) — NEXT GAME HASH below shifts here automatically.'}
                  </div>
                )}
              </div>

              {/* 2. BOTTOM: NEXT GAME HASH (HMAC-SHA256 · Read-Only · ALWAYS VISIBLE, NO COPY BUTTON) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-bold uppercase tracking-wide text-amber-300 inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    <span>NEXT GAME HASH (HMAC-SHA256 · Read-Only)</span>
                  </span>
                  <span className="font-mono text-slate-400 shrink-0">
                    {isRealMode
                      ? `Solana #${onChainFair?.nextNonce ?? 0}`
                      : `Next #${previewNonceRef.current}`}
                  </span>
                </div>

                {activeNextHash ? (
                  <input
                    type="text"
                    readOnly
                    value={activeNextHash}
                    aria-label="Next Game Hash Read-Only"
                    className="w-full h-7 px-2 rounded-lg bg-[#0B1526] border border-[#1E3559] font-mono text-[10px] text-sky-200 select-text focus:outline-none cursor-default"
                  />
                ) : (
                  <div className="rounded-lg bg-[#0B1526] border border-[#1E3559] px-2.5 py-1.5 text-[10px] text-slate-400">
                    {isSw
                      ? 'Inasubiri bet yako ya 1 ya Solana — Gamba V2 hutoa hash halisi ya raundi ijayo on-chain (hakuna hash fake).'
                      : 'Awaiting your 1st Solana bet — Gamba V2 commits the real next-round hash on-chain (no fake hash).'}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </section>

      {/* 4. BOTTOM DRAWER TABS (My Bets | Fair Hash | Wallet & Pools) */}
      <section className="rounded-2xl bg-[#0B1526] border border-[#1E3559] overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 bg-[#0E1B31] border-b border-[#1E3559] gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFooterTab('bets')}
              className={`h-8 px-2.5 rounded-lg text-xs font-bold transition-colors ${
                footerTab === 'bets'
                  ? 'bg-[#1F75FE] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {isSw ? `Bet (${history.length})` : `Bets (${history.length})`}
            </button>
            <button
              type="button"
              onClick={() => setFooterTab('fair')}
              className={`h-8 px-2.5 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1 ${
                footerTab === 'fair'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isSw ? 'Fair Hash' : 'Fair Hash'}</span>
            </button>
            <button
              type="button"
              onClick={() => setFooterTab('wallet')}
              className={`h-8 px-2.5 rounded-lg text-xs font-bold transition-colors ${
                footerTab === 'wallet'
                  ? 'bg-[#1F75FE] text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {isSw ? 'Waleti' : 'Wallet'}
            </button>
          </div>
          <a
            href={`https://solscan.io/account/${currentPool.poolAddress}`}
            target="_blank"
            rel="noreferrer"
            className="text-[11px] font-mono text-sky-300 hover:text-white inline-flex items-center gap-1 shrink-0"
          >
            <span>Pool {shortenAddress(currentPool.poolAddress, 4, 4)}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        <div className="p-3.5">
          {footerTab === 'bets' ? (
            history.length === 0 ? (
              <p className="text-xs text-slate-400 py-3 text-center">
                {isSw
                  ? 'Historia ya bet zako, Game Hash, na viungo vya Solscan vitaonekana hapa.'
                  : 'Your settled bets, Game Hashes, and Solscan TX proofs will appear here.'}
              </p>
            ) : (
              <div className="space-y-1.5">
                {history.slice(0, 12).map((h) => (
                  <div
                    key={h.id}
                    className="rounded-xl bg-[#08101E] border border-[#172A47] px-3 py-2 flex items-center justify-between gap-2 text-xs tabular-nums"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white flex items-center gap-1.5">
                        <span>{h.gameName}</span>
                        <span className="text-[10px] font-mono text-[#F5B700]">
                          {h.multiplier.toFixed(2)}×
                        </span>
                        {h.gameHash && (
                          <button
                            type="button"
                            onClick={() =>
                              openProofInVerifier({
                                mode: h.mode,
                                gameId: h.gameId,
                                gameHash: h.gameHash,
                                rngSeed: h.rngSeed,
                                clientSeed: h.clientSeed,
                                nonce: h.nonce,
                                betLength: h.betLength,
                              })
                            }
                            className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[9px] font-bold text-emerald-300 hover:bg-emerald-500/25"
                          >
                            {isSw ? 'Hakiki Hash' : 'Verify Hash'}
                          </button>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{h.detail}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`font-bold ${h.won ? 'text-emerald-400' : 'text-slate-500'}`}
                      >
                        {h.won ? '+' : ''}
                        {formatAmount(h.payout, h.token)} {h.token}
                      </div>
                      {h.solscanUrl ? (
                        <a
                          href={h.solscanUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[10px] font-mono text-sky-300 hover:underline inline-flex items-center gap-0.5"
                        >
                          <span>Solscan</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ) : (
                        <span className="text-[10px] text-slate-500">Preview</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : footerTab === 'fair' ? (
            <div className="space-y-3 text-xs">
              <div className="rounded-xl bg-[#08101E] border border-emerald-500/25 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-black text-emerald-300 uppercase text-[11px]">
                    {isSw
                      ? 'Uthibitisho wa Provably Fair (Read-Only)'
                      : 'Provably Fair Proof (Read-Only)'}
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {playMode === 'onchain' ? 'Solana Gamba V2' : 'Preview Commit-Reveal'}
                  </span>
                </div>

                {/* Full Read-Only Fields for Last Settled Round */}
                {(() => {
                  const proof =
                    lastSettledFair && lastSettledFair.mode === playMode
                      ? lastSettledFair
                      : playMode === 'onchain' &&
                        onChainFair?.lastGameHash &&
                        onChainFair.lastRngSeed &&
                        onChainFair.lastClientSeed &&
                        onChainFair.lastNonce !== null
                      ? {
                          mode: 'onchain' as const,
                          gameHash: onChainFair.lastGameHash,
                          rngSeed: onChainFair.lastRngSeed,
                          rngSeedHash: onChainFair.lastRngSeedHash || '',
                          clientSeed: onChainFair.lastClientSeed,
                          nonce: onChainFair.lastNonce,
                          betLength: onChainFair.lastBetLength || 100,
                          resultIndex: onChainFair.lastResultIndex ?? 0,
                          crashPoint: onChainFair.lastCrashPoint ?? undefined,
                        }
                      : null;

                  if (!proof) {
                    return (
                      <p className="text-[11px] text-slate-400">
                        {isSw
                          ? 'Cheza raundi 1 ili uone RNG Seed iliyofichuliwa, Client Seed, Nonce na Game Hash halisi hapa.'
                          : 'Play 1 round to inspect its revealed RNG Seed, Client Seed, Nonce, and real Game Hash here.'}
                      </p>
                    );
                  }

                  const rows = [
                    {
                      key: 'fair_game_hash',
                      label: isSw ? 'Game Hash (HMAC-SHA256 · Read-Only)' : 'Game Hash (HMAC-SHA256 · Read-Only)',
                      value: proof.gameHash,
                    },
                    {
                      key: 'fair_rng_seed',
                      label: isSw ? 'RNG / Server Seed Iliyofichuliwa (Read-Only)' : 'Revealed RNG / Server Seed (Read-Only)',
                      value: proof.rngSeed,
                    },
                    {
                      key: 'fair_rng_sha',
                      label: isSw ? 'SHA-256 ya RNG Seed (Inalingana na Next Round Hash)' : 'SHA-256(RNG Seed) (Matches Next Round Hash)',
                      value: proof.rngSeedHash,
                    },
                    {
                      key: 'fair_client',
                      label: `Client Seed + Nonce (${proof.clientSeed}-${proof.nonce})`,
                      value: `${proof.clientSeed}-${proof.nonce}`,
                    },
                  ];

                  return (
                    <div className="space-y-2">
                      {rows.map((row) => (
                        <div key={row.key} className="space-y-0.5">
                          <div className="text-[10px] font-semibold text-slate-400">{row.label}</div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              readOnly
                              value={row.value}
                              className="flex-1 h-7 px-2 rounded-lg bg-[#0D1A2F] border border-[#1E3559] font-mono text-[10px] text-sky-100 select-all focus:outline-none cursor-default"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyHashValue(row.key, row.value, row.label)
                              }
                              className="h-7 px-2 rounded-lg bg-[#162947] text-sky-200 text-[10px] font-bold"
                            >
                              {copiedKey === row.key ? '✓' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={() => openProofInVerifier(proof)}
                        className="w-full h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold text-[11px]"
                      >
                        {isSw
                          ? 'Jaza Kwenye Kikokotoo cha Uhakiki Chini ↓'
                          : 'Load Into Verifier Calculator Below ↓'}
                      </button>
                    </div>
                  );
                })()}
              </div>

              {/* Independent Hash Verifier ("Hakiki Hash") */}
              <div className="rounded-xl bg-[#08101E] border border-[#1E3559] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-black text-white text-[11px] uppercase">
                    {isSw
                      ? 'Hakiki Hash (Kikokotoo Huru)'
                      : 'Independent Hash Verifier'}
                  </span>
                  <div className="inline-flex rounded-md bg-[#0D1A2F] border border-[#1E3559] p-0.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setVerifyMode('preview_crash')}
                      className={`px-2 py-0.5 rounded ${
                        verifyMode === 'preview_crash'
                          ? 'bg-[#1F75FE] text-white'
                          : 'text-slate-400'
                      }`}
                    >
                      Crash Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => setVerifyMode('onchain')}
                      className={`px-2 py-0.5 rounded ${
                        verifyMode === 'onchain'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400'
                      }`}
                    >
                      On-Chain
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-0.5">
                      {isSw
                        ? 'Bandika Game Hash (herufi 64 za hex) — inatosha pekee kupata namba ya kidege:'
                        : 'Paste Game Hash (64-char hex) — alone reproduces exact Crash multiplier:'}
                    </label>
                    <input
                      type="text"
                      value={verifyHashInput}
                      onChange={(e) => {
                        setVerifyHashInput(e.target.value);
                        if (e.target.value.trim()) {
                          setVerifyRngSeed('');
                          setVerifyClientSeed('');
                        }
                      }}
                      placeholder="e.g. a3f9c2..."
                      className="w-full h-8 px-2.5 rounded-lg bg-[#0D1A2F] border border-[#213B63] font-mono text-[11px] text-emerald-200 focus:outline-none focus:border-emerald-400"
                    />
                  </div>

                  <div className="text-[10px] text-slate-500 text-center font-bold">
                    {isSw ? '— AU HAKIKI KWA SEEDS ZOTE 3 —' : '— OR VERIFY FROM ALL 3 SEEDS —'}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={verifyRngSeed}
                      onChange={(e) => setVerifyRngSeed(e.target.value)}
                      placeholder="RNG / Server Seed"
                      className="h-8 px-2.5 rounded-lg bg-[#0D1A2F] border border-[#1E3559] font-mono text-[10px] text-white focus:outline-none focus:border-sky-400"
                    />
                    <input
                      type="text"
                      value={verifyClientSeed}
                      onChange={(e) => setVerifyClientSeed(e.target.value)}
                      placeholder="Client Seed"
                      className="h-8 px-2.5 rounded-lg bg-[#0D1A2F] border border-[#1E3559] font-mono text-[10px] text-white focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="number"
                      value={verifyNonce}
                      onChange={(e) => setVerifyNonce(e.target.value)}
                      placeholder="Nonce"
                      className="h-8 px-2.5 rounded-lg bg-[#0D1A2F] border border-[#1E3559] font-mono text-[10px] text-white focus:outline-none"
                    />
                    <input
                      type="number"
                      value={verifyBetLength}
                      onChange={(e) => setVerifyBetLength(e.target.value)}
                      placeholder="Slots (100)"
                      className="h-8 px-2.5 rounded-lg bg-[#0D1A2F] border border-[#1E3559] font-mono text-[10px] text-white focus:outline-none"
                    />
                  </div>
                </div>

                {verifyComputed && (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/35 p-2.5 space-y-1.5 tabular-nums">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isSw ? 'Matokeo Halisi ya Hash:' : 'Exact Verified Outcome:'}
                      </span>
                      <span className="font-mono text-base font-black text-[#F5B700]">
                        {verifyMode === 'preview_crash'
                          ? `${verifyComputed.previewCrashPoint.toFixed(2)}×`
                          : `${verifyComputed.onChainCrashPoint.toFixed(2)}×`}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-300 font-mono space-y-0.5 break-all">
                      <div>
                        {isSw ? 'Kidege (Crash Point):' : 'Crash Point:'}{' '}
                        <strong className="text-white">
                          {verifyMode === 'preview_crash'
                            ? `${verifyComputed.previewCrashPoint.toFixed(2)}× (52-bit HMAC)`
                            : `${verifyComputed.onChainCrashPoint.toFixed(2)}× (Gamba V2 Slot #${verifyComputed.resultIndex})`}
                        </strong>
                      </div>
                      <div>
                        Gamba V2 ResultNumber (5 hex):{' '}
                        <strong className="text-sky-200">{verifyComputed.resultNumber}</strong> → Slot{' '}
                        <strong className="text-emerald-300">#{verifyComputed.resultIndex}</strong>
                      </div>
                      {verifyComputed.seedSha256 && (
                        <div>
                          SHA-256(RNG Seed):{' '}
                          <span className="text-amber-200">{verifyComputed.seedSha256}</span>
                        </div>
                      )}
                      <div>
                        Game Hash:{' '}
                        <span className="text-emerald-200">{verifyComputed.gameHash}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              {/* Signer Selector + Address */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSignerMode('safewallet')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      signerMode === 'safewallet'
                        ? 'bg-[#1F75FE]/25 border-sky-400 text-sky-100'
                        : 'border-[#1E3559] text-slate-400'
                    }`}
                  >
                    SafeWallet Vault
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConnectExternal('phantom')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      signerMode === 'phantom'
                        ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                        : 'border-[#1E3559] text-slate-400'
                    }`}
                  >
                    Phantom{externalDetected.phantom ? ' •' : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleConnectExternal('solflare')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                      signerMode === 'solflare'
                        ? 'bg-orange-500/25 border-orange-400 text-orange-100'
                        : 'border-[#1E3559] text-slate-400'
                    }`}
                  >
                    Solflare{externalDetected.solflare ? ' •' : ''}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopySolanaAddress()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#08101E] border border-[#1E3559] font-mono text-[11px] text-sky-200"
                >
                  <Wallet className="w-3 h-3 text-sky-400" />
                  <span>{activeSolAddress ? shortenAddress(activeSolAddress, 5, 4) : 'No Address'}</span>
                  {copiedSol ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-70" />
                  )}
                </button>
              </div>

              {balances.wsolWrapped > 0.0001 && (
                <button
                  type="button"
                  onClick={() => void handleUnwrapWsol()}
                  disabled={unwrapping}
                  className="w-full h-9 rounded-lg bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-bold"
                >
                  {unwrapping
                    ? 'Unwrapping...'
                    : `Unwrap ${balances.wsolWrapped.toFixed(4)} WSOL → Native SOL`}
                </button>
              )}

              {/* Pool Liquidity Grid */}
              <div className="grid grid-cols-3 gap-2 tabular-nums">
                <div className="rounded-xl bg-[#08101E] border border-[#172A47] p-2.5">
                  <div className="text-[10px] text-slate-400">SOL Pool</div>
                  <div className="font-black text-white">
                    {status.pools.SOL.liquidity > 0
                      ? `${status.pools.SOL.liquidity.toFixed(1)} SOL`
                      : 'Live'}
                  </div>
                  <div className="text-[10px] text-emerald-400">
                    Max {status.pools.SOL.maxPayout.toFixed(1)} SOL
                  </div>
                </div>
                <div className="rounded-xl bg-[#08101E] border border-[#172A47] p-2.5">
                  <div className="text-[10px] text-slate-400">USDC Pool</div>
                  <div className="font-black text-white">
                    {status.pools.USDC.liquidity > 0
                      ? `$${status.pools.USDC.liquidity.toFixed(0)}`
                      : 'Live'}
                  </div>
                  <div className="text-[10px] text-emerald-400">
                    Max ${status.pools.USDC.maxPayout.toFixed(0)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#08101E] border border-[#F5B700]/25 p-2.5">
                  <div className="text-[10px] text-[#F5B700]">Creator Fee</div>
                  <div className="font-black text-[#F5B700]">{status.creatorFeePct.toFixed(1)}%</div>
                  <div className="text-[10px] font-mono text-slate-400 truncate">
                    {shortenAddress(status.creatorAddress, 4, 4)}
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-snug">
                {isSw
                  ? 'Kucheza USDC (SPL) on-chain kunahitaji angalau ~0.005–0.01 SOL kwenye waleti yako kwa ada ya mtandao wa Solana.'
                  : 'Playing with USDC (SPL) on-chain still requires ~0.005–0.01 SOL in your wallet for Solana network gas.'}
              </p>

              {/* Provably Fair Client Seed */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={clientSeed}
                  onChange={(e) => setClientSeed(e.target.value.slice(0, 64))}
                  className="flex-1 h-8 px-2.5 rounded-lg bg-[#08101E] border border-[#1E3559] text-[11px] font-mono text-slate-300"
                />
                <button
                  type="button"
                  onClick={() => setClientSeed(generateClientSeed())}
                  className="h-8 px-3 rounded-lg bg-[#162947] text-sky-300 text-[11px] font-bold"
                >
                  Rotate Seed
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
