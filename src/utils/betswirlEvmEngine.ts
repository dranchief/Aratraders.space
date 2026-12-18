import { ethers } from 'ethers';
import {
  createPublicClient,
  createWalletClient,
  custom,
  erc20Abi,
  formatUnits,
  http,
  parseUnits,
  type Address,
  type Chain,
  type Hash,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { arbitrum, avalanche, base, bsc, polygon } from 'viem/chains';
import {
  ALLOWANCE_TYPE,
  BP_VALUE,
  CASINO_GAME_TYPE,
  COINTOSS_FACE,
  CoinToss,
  Dice,
  FORMAT_TYPE,
  GAS_TOKEN_ADDRESS,
  Roulette,
  formatTxnUrl,
  getBetSwirlBetUrl,
  initViemBetSwirlClient,
  plinkoCachedConfigurations,
  wheelCachedConfigurations,
  type CasinoChainId,
  type DiceNumber,
  type KenoBall,
  type KenoConfiguration,
  type RouletteNumber,
  type Token,
  type WeightedGameConfiguration,
} from '@betswirl/sdk-core';

export type BetSwirlSupportedChainId = 8453 | 42161 | 137 | 56 | 43114;

export type BetSwirlGameId =
  | 'coin-toss'
  | 'dice'
  | 'roulette'
  | 'keno'
  | 'wheel'
  | 'plinko';

export const BETSWIRL_BANK_CONTRACT: Address = '0x8FB3110015FBCAA469ee45B64dcd2BdF544B9CFA';
export const BETSWIRL_DEFAULT_AFFILIATE: Address = '0xBf1998e1F1cD52fBfb63e7E646bb39c091A7B70A';

export interface BetSwirlChainConfig {
  chainId: BetSwirlSupportedChainId;
  name: string;
  shortName: string;
  nativeSymbol: string;
  nativeDecimals: number;
  explorerBaseUrl: string;
  viemChain: Chain;
  color: string;
}

export const BETSWIRL_CHAIN_MAP: Record<BetSwirlSupportedChainId, BetSwirlChainConfig> = {
  8453: {
    chainId: 8453,
    name: 'Base',
    shortName: 'Base',
    nativeSymbol: 'ETH',
    nativeDecimals: 18,
    explorerBaseUrl: 'https://basescan.org',
    viemChain: base,
    color: '#0052FF',
  },
  42161: {
    chainId: 42161,
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    nativeSymbol: 'ETH',
    nativeDecimals: 18,
    explorerBaseUrl: 'https://arbiscan.io',
    viemChain: arbitrum,
    color: '#28A0F0',
  },
  137: {
    chainId: 137,
    name: 'Polygon PoS',
    shortName: 'Polygon',
    nativeSymbol: 'POL',
    nativeDecimals: 18,
    explorerBaseUrl: 'https://polygonscan.com',
    viemChain: polygon,
    color: '#8247E5',
  },
  56: {
    chainId: 56,
    name: 'BNB Smart Chain',
    shortName: 'BNB',
    nativeSymbol: 'BNB',
    nativeDecimals: 18,
    explorerBaseUrl: 'https://bscscan.com',
    viemChain: bsc,
    color: '#F3BA2F',
  },
  43114: {
    chainId: 43114,
    name: 'Avalanche C-Chain',
    shortName: 'Avalanche',
    nativeSymbol: 'AVAX',
    nativeDecimals: 18,
    explorerBaseUrl: 'https://snowtrace.io',
    viemChain: avalanche,
    color: '#E84142',
  },
};

export const BETSWIRL_SUPPORTED_CHAINS: BetSwirlChainConfig[] = [
  BETSWIRL_CHAIN_MAP[8453],
  BETSWIRL_CHAIN_MAP[42161],
  BETSWIRL_CHAIN_MAP[137],
  BETSWIRL_CHAIN_MAP[56],
  BETSWIRL_CHAIN_MAP[43114],
];

export interface BetSwirlBankToken {
  address: Address;
  symbol: string;
  name: string;
  decimals: number;
  isNative: boolean;
  allowed: boolean;
  paused: boolean;
  balanceRiskPercent: number;
  bankrollLiquidity: number;
  bankrollLiquidityFormatted: string;
}

export interface BetSwirlStatusResponse {
  ok: boolean;
  protocol: string;
  chainId: BetSwirlSupportedChainId;
  chainName: string;
  shortName: string;
  nativeSymbol: string;
  nativeDecimals: number;
  explorerBaseUrl: string;
  rpcProxyEndpoint: string;
  bankAddress: Address;
  affiliateAddress: Address;
  activeRpcSource: string;
  directPayoutFlow: string;
  games: Array<{ id: BetSwirlGameId; contractAddress: Address; paused: boolean }>;
  tokens: BetSwirlBankToken[];
}

export interface BetSwirlLiveQuote {
  isAllowed: boolean;
  maxBetAmountWei: bigint;
  maxBetAmount: number;
  maxBetCount: number;
  vrfCostWei: bigint;
  vrfCostNative: number;
  vrfCostFormatted: string;
  nativeSymbol: string;
}

export interface BetSwirlPlayRequest {
  chainId: BetSwirlSupportedChainId;
  game: BetSwirlGameId;
  token: BetSwirlBankToken;
  stake: number;
  receiver: Address;
  affiliate: Address;
  // Game-specific inputs
  coinFace?: COINTOSS_FACE;
  diceCap?: number; // 1..99
  rouletteNumbers?: number[]; // 0..36
  kenoBalls?: number[]; // 1..40 (max 10)
  kenoConfig?: KenoConfiguration | null;
  wheelConfigIndex?: number;
  plinkoConfigIndex?: number;
}

export interface BetSwirlPlayResult {
  id: string;
  betId: string;
  chainId: BetSwirlSupportedChainId;
  chainShortName: string;
  game: BetSwirlGameId;
  tokenSymbol: string;
  stake: number;
  payout: number;
  profit: number;
  multiplier: number;
  isWin: boolean;
  rolledDisplay: string;
  rolledIndex?: number;
  rolledNumbers?: number[];
  placeTxHash?: string;
  rollTxHash?: string;
  explorerTxUrl?: string;
  explorerRollTxUrl?: string;
  betswirlBetUrl?: string;
  vrfFeeFormatted?: string;
  nativeSymbol: string;
  bankAddress: Address;
  receiver: Address;
  isPreview: boolean;
  timestamp: number;
}

export interface BetSwirlExternalEvmWallet {
  address: Address;
  providerLabel: string;
  ethereum: {
    request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  };
}

// European Roulette red numbers
export const ROULETTE_RED_NUMBERS: number[] = [
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
];

export const ROULETTE_BLACK_NUMBERS: number[] = [
  2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35,
];

export function mapGameIdToSdkType(game: BetSwirlGameId): CASINO_GAME_TYPE {
  switch (game) {
    case 'coin-toss':
      return CASINO_GAME_TYPE.COINTOSS;
    case 'dice':
      return CASINO_GAME_TYPE.DICE;
    case 'roulette':
      return CASINO_GAME_TYPE.ROULETTE;
    case 'keno':
      return CASINO_GAME_TYPE.KENO;
    case 'wheel':
      return CASINO_GAME_TYPE.WHEEL;
    case 'plinko':
      return CASINO_GAME_TYPE.PLINKO;
  }
}

export function getWheelConfigs(chainId: BetSwirlSupportedChainId): WeightedGameConfiguration[] {
  const configs = wheelCachedConfigurations[chainId as CasinoChainId];
  return configs && configs.length > 0 ? configs : wheelCachedConfigurations[8453];
}

export function getPlinkoConfigs(chainId: BetSwirlSupportedChainId): WeightedGameConfiguration[] {
  const configs = plinkoCachedConfigurations[chainId as CasinoChainId];
  return configs && configs.length > 0 ? configs : plinkoCachedConfigurations[8453];
}

/**
 * Default Keno multiplier table (Basis Points, 10000 = 1.00x) used as instant preview fallback
 * until live on-chain `getKenoConfiguration(token)` returns from the Keno smart contract.
 */
export const FALLBACK_KENO_MULTIPLIER_TABLE: number[][] = [
  [0], // 0 balls
  [0, 38400], // 1 ball (0 match, 1 match)
  [0, 17500, 50500], // 2 balls
  [0, 0, 27400, 480000], // 3 balls
  [0, 0, 16600, 96000, 960000], // 4 balls
  [0, 0, 11000, 38400, 134400, 2880000], // 5 balls
  [0, 0, 0, 28800, 86400, 576000, 4800000], // 6 balls
  [0, 0, 0, 19200, 48000, 201600, 960000, 6720000], // 7 balls
  [0, 0, 0, 14400, 38400, 105600, 480000, 1920000, 7680000], // 8 balls
  [0, 0, 0, 11500, 24000, 57600, 240000, 960000, 3840000, 8640000], // 9 balls
  [0, 0, 0, 9600, 19200, 48000, 144000, 480000, 1920000, 4800000, 9600000], // 10 balls
];

export function createBetSwirlPublicClient(chainId: BetSwirlSupportedChainId): PublicClient {
  const cfg = BETSWIRL_CHAIN_MAP[chainId];
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return createPublicClient({
    chain: cfg.viemChain,
    transport: http(`${origin}/api/casino/betswirl/rpc/${chainId}`, {
      timeout: 25_000,
      retryCount: 2,
    }),
  });
}

/**
 * Derive a non-custodial local EVM signing account in client memory from SafeWallet's active vault.
 * Private keys NEVER leave the browser.
 */
export function deriveSafeWalletEvmAccount(
  wallet: { type: 'mnemonic' | 'privateKey' | 'watchOnly'; mnemonic?: string; privateKey?: string } | null
): PrivateKeyAccount | null {
  if (!wallet || wallet.type === 'watchOnly') return null;
  try {
    if (wallet.type === 'mnemonic' && wallet.mnemonic?.trim()) {
      const hd = ethers.HDNodeWallet.fromPhrase(wallet.mnemonic.trim());
      return privateKeyToAccount(hd.privateKey as `0x${string}`);
    }
    if (wallet.type === 'privateKey' && wallet.privateKey?.trim()) {
      const raw = wallet.privateKey.trim();
      const normalized = raw.startsWith('0x') ? raw : `0x${raw}`;
      if (/^0x[a-fA-F0-9]{64}$/.test(normalized)) {
        return privateKeyToAccount(normalized as `0x${string}`);
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Connect an external EIP-1193 EVM browser wallet (MetaMask / Rabby / Coinbase / Trust)
 * and ensure it is switched to the target BetSwirl mainnet.
 */
export async function connectExternalEvmWallet(
  chainId: BetSwirlSupportedChainId
): Promise<BetSwirlExternalEvmWallet> {
  const eth = (window as unknown as {
    ethereum?: {
      isMetaMask?: boolean;
      isRabby?: boolean;
      isCoinbaseWallet?: boolean;
      isTrust?: boolean;
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }).ethereum;

  if (!eth) {
    throw new Error(
      'Hakuna browser EVM wallet (MetaMask / Rabby / Coinbase) iliyogunduliwa. Tumia SafeWallet EVM Vault moja kwa moja!'
    );
  }

  const accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  const address = accounts?.[0];
  if (!address || !/^0x[a-fA-F0-9]{40}$/.test(address)) {
    throw new Error('Imeshindwa kupata anuani ya wallet kutoka kwa browser extension.');
  }

  await ensureExternalWalletChain(eth, chainId);

  const providerLabel = eth.isRabby
    ? 'Rabby Wallet'
    : eth.isCoinbaseWallet
      ? 'Coinbase Wallet'
      : eth.isTrust
        ? 'Trust Wallet'
        : eth.isMetaMask
          ? 'MetaMask'
          : 'EVM Wallet';

  return {
    address: address as Address,
    providerLabel,
    ethereum: eth,
  };
}

export async function ensureExternalWalletChain(
  ethereum: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  chainId: BetSwirlSupportedChainId
): Promise<void> {
  const hexChainId = `0x${chainId.toString(16)}`;
  const cfg = BETSWIRL_CHAIN_MAP[chainId];
  try {
    await ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexChainId }],
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await ethereum.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: hexChainId,
            chainName: cfg.name,
            nativeCurrency: {
              name: cfg.nativeSymbol,
              symbol: cfg.nativeSymbol,
              decimals: cfg.nativeDecimals,
            },
            rpcUrls: [cfg.viemChain.rpcUrls.default.http[0]],
            blockExplorerUrls: [cfg.explorerBaseUrl],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

export async function fetchBetSwirlWalletBalances(
  chainId: BetSwirlSupportedChainId,
  address: Address,
  tokens: BetSwirlBankToken[]
): Promise<{ nativeBalance: number; tokenBalances: Record<string, number> }> {
  const publicClient = createBetSwirlPublicClient(chainId);
  const cfg = BETSWIRL_CHAIN_MAP[chainId];
  const tokenBalances: Record<string, number> = {};

  let nativeBalance = 0;
  try {
    const rawNative = await publicClient.getBalance({ address });
    nativeBalance = Number(formatUnits(rawNative, cfg.nativeDecimals));
    tokenBalances[GAS_TOKEN_ADDRESS.toLowerCase()] = Number.isFinite(nativeBalance) ? nativeBalance : 0;
  } catch {
    tokenBalances[GAS_TOKEN_ADDRESS.toLowerCase()] = 0;
  }

  const erc20Tokens = tokens.filter((t) => !t.isNative).slice(0, 10);
  await Promise.all(
    erc20Tokens.map(async (tok) => {
      try {
        const raw = await publicClient.readContract({
          address: tok.address,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [address],
        });
        const num = Number(formatUnits(raw, tok.decimals));
        tokenBalances[tok.address.toLowerCase()] = Number.isFinite(num) ? num : 0;
      } catch {
        tokenBalances[tok.address.toLowerCase()] = 0;
      }
    })
  );

  return {
    nativeBalance: Number.isFinite(nativeBalance) ? nativeBalance : 0,
    tokenBalances,
  };
}

export function computeTargetMultiplierBp(params: {
  game: BetSwirlGameId;
  chainId: BetSwirlSupportedChainId;
  diceCap?: number;
  rouletteNumbers?: number[];
  kenoBalls?: number[];
  kenoConfig?: KenoConfiguration | null;
  wheelConfigIndex?: number;
  plinkoConfigIndex?: number;
}): number {
  switch (params.game) {
    case 'coin-toss':
      return CoinToss.getMultiplier(COINTOSS_FACE.HEADS); // 20000 BP (2.00x gross)
    case 'dice': {
      const cap = Math.max(1, Math.min(99, Math.round(params.diceCap ?? 50))) as DiceNumber;
      return Dice.getMultiplier(cap);
    }
    case 'roulette': {
      const nums = (params.rouletteNumbers && params.rouletteNumbers.length > 0
        ? params.rouletteNumbers
        : ROULETTE_RED_NUMBERS) as RouletteNumber[];
      return Roulette.getMultiplier(nums);
    }
    case 'keno': {
      const count = Math.max(1, Math.min(10, params.kenoBalls?.length || 1));
      const table = params.kenoConfig?.multiplierTable || FALLBACK_KENO_MULTIPLIER_TABLE;
      const row = table[count] || FALLBACK_KENO_MULTIPLIER_TABLE[count] || [0, 20000];
      const maxBp = row.reduce((acc, v) => Math.max(acc, Number(v || 0)), 20000);
      return Math.max(10000, maxBp);
    }
    case 'wheel': {
      const configs = getWheelConfigs(params.chainId);
      const cfg = configs[params.wheelConfigIndex ?? 0] || configs[0];
      const maxBp = cfg.multipliers.reduce((acc, m) => Math.max(acc, Number(m)), 20000);
      return Math.max(10000, maxBp);
    }
    case 'plinko': {
      const configs = getPlinkoConfigs(params.chainId);
      const cfg = configs[params.plinkoConfigIndex ?? 0] || configs[0];
      const maxBp = cfg.multipliers.reduce((acc, m) => Math.max(acc, Number(m)), 20000);
      return Math.max(10000, maxBp);
    }
  }
}

export async function fetchBetSwirlLiveQuote(
  chainId: BetSwirlSupportedChainId,
  game: BetSwirlGameId,
  token: BetSwirlBankToken,
  multiplierBp: number
): Promise<BetSwirlLiveQuote> {
  const publicClient = createBetSwirlPublicClient(chainId);
  const cfg = BETSWIRL_CHAIN_MAP[chainId];
  const sdkGame = mapGameIdToSdkType(game);
  const client = initViemBetSwirlClient(publicClient, undefined, {
    chainId: chainId as CasinoChainId,
  });

  const sdkToken: Token = {
    address: token.address,
    symbol: token.symbol,
    decimals: token.decimals,
  };

  const [reqs, vrfCostWei] = await Promise.all([
    client.getBetRequirements(sdkToken, Math.max(10100, Math.round(multiplierBp)), sdkGame),
    client.getChainlinkVrfCost(sdkGame, token.address, 1),
  ]);

  const maxBetAmount = Number(formatUnits(reqs.maxBetAmount, token.decimals));
  const vrfCostNative = Number(formatUnits(vrfCostWei, cfg.nativeDecimals));

  return {
    isAllowed: reqs.isAllowed,
    maxBetAmountWei: reqs.maxBetAmount,
    maxBetAmount: Number.isFinite(maxBetAmount) ? maxBetAmount : 0,
    maxBetCount: reqs.maxBetCount,
    vrfCostWei,
    vrfCostNative: Number.isFinite(vrfCostNative) ? vrfCostNative : 0,
    vrfCostFormatted:
      vrfCostNative > 0 && vrfCostNative < 0.0001
        ? vrfCostNative.toFixed(6)
        : vrfCostNative.toFixed(5),
    nativeSymbol: cfg.nativeSymbol,
  };
}

export async function fetchBetSwirlKenoConfig(
  chainId: BetSwirlSupportedChainId,
  token: BetSwirlBankToken
): Promise<KenoConfiguration> {
  const publicClient = createBetSwirlPublicClient(chainId);
  const client = initViemBetSwirlClient(publicClient, undefined, {
    chainId: chainId as CasinoChainId,
  });
  return client.getKenoConfiguration({
    address: token.address,
    symbol: token.symbol,
    decimals: token.decimals,
  });
}

function getSecureRandomFloat(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 0x100000000;
}

/**
 * Preview Mode simulation using official BetSwirl odds & weighted tables (Web Crypto CSPRNG).
 * Zero real funds spent — lets users practice every BetSwirl game before going On-Chain.
 */
export function simulateBetSwirlPreviewPlay(req: BetSwirlPlayRequest): BetSwirlPlayResult {
  const cfg = BETSWIRL_CHAIN_MAP[req.chainId];
  const houseEdgeFactor = 0.965; // ~3.5% BetSwirl house edge
  let isWin = false;
  let multiplier = 0;
  let rolledDisplay = '';
  let rolledIndex: number | undefined;
  let rolledNumbers: number[] | undefined;

  if (req.game === 'coin-toss') {
    const face = req.coinFace || COINTOSS_FACE.HEADS;
    const landed = getSecureRandomFloat() < 0.5 ? COINTOSS_FACE.HEADS : COINTOSS_FACE.TAILS;
    isWin = landed === face;
    multiplier = isWin ? Number((2 * houseEdgeFactor).toFixed(4)) : 0;
    rolledDisplay = landed === COINTOSS_FACE.HEADS ? 'HEADS (Kichwa)' : 'TAILS (Mkia)';
  } else if (req.game === 'dice') {
    const cap = Math.max(1, Math.min(99, Math.round(req.diceCap ?? 50))) as DiceNumber;
    const rolled = Math.floor(getSecureRandomFloat() * 100) + 1;
    // BetSwirl Dice wins when rolled > cap
    isWin = rolled > cap;
    const grossMult = Dice.getMultiplier(cap) / BP_VALUE;
    multiplier = isWin ? Number((grossMult * houseEdgeFactor).toFixed(4)) : 0;
    rolledDisplay = `Rolled ${rolled} (Target > ${cap})`;
    rolledNumbers = [rolled];
  } else if (req.game === 'roulette') {
    const picked = req.rouletteNumbers && req.rouletteNumbers.length > 0 ? req.rouletteNumbers : ROULETTE_RED_NUMBERS;
    const rolled = Math.floor(getSecureRandomFloat() * 37);
    isWin = picked.includes(rolled);
    const grossMult = Roulette.getMultiplier(picked as RouletteNumber[]) / BP_VALUE;
    multiplier = isWin ? Number((grossMult * houseEdgeFactor).toFixed(4)) : 0;
    const colorTag = rolled === 0 ? 'Green' : ROULETTE_RED_NUMBERS.includes(rolled) ? 'Red' : 'Black';
    rolledDisplay = `#${rolled} (${colorTag})`;
    rolledNumbers = [rolled];
  } else if (req.game === 'keno') {
    const picked = (req.kenoBalls && req.kenoBalls.length > 0 ? req.kenoBalls : [7, 14, 21]).slice(0, 10);
    const maxBall = req.kenoConfig?.biggestSelectableBall || 40;
    const pool = Array.from({ length: maxBall }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(getSecureRandomFloat() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const drawn = pool.slice(0, 10).sort((a, b) => a - b);
    const hits = picked.filter((b) => drawn.includes(b)).length;
    const table = req.kenoConfig?.multiplierTable || FALLBACK_KENO_MULTIPLIER_TABLE;
    const row = table[picked.length] || FALLBACK_KENO_MULTIPLIER_TABLE[picked.length] || [0];
    const multBp = Number(row[hits] ?? 0);
    multiplier = Number((multBp / BP_VALUE).toFixed(4));
    isWin = multiplier > 0;
    rolledDisplay = `${hits}/${picked.length} Hits (${drawn.slice(0, 5).join(', ')}…)`;
    rolledNumbers = drawn;
  } else if (req.game === 'wheel') {
    const configs = getWheelConfigs(req.chainId);
    const wCfg = configs[req.wheelConfigIndex ?? 0] || configs[0];
    const totalWeight = wCfg.weights.reduce((acc, w) => acc + Number(w), 0);
    let r = getSecureRandomFloat() * totalWeight;
    let idx = 0;
    for (let i = 0; i < wCfg.weights.length; i++) {
      r -= Number(wCfg.weights[i]);
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    rolledIndex = idx;
    const rawMult = Number(wCfg.multipliers[idx] ?? 0) / BP_VALUE;
    multiplier = Number((rawMult * houseEdgeFactor).toFixed(4));
    isWin = multiplier > 0;
    rolledDisplay = `Segment #${idx + 1} (${multiplier.toFixed(2)}×)`;
  } else {
    // Plinko
    const configs = getPlinkoConfigs(req.chainId);
    const pCfg = configs[req.plinkoConfigIndex ?? 0] || configs[0];
    const totalWeight = pCfg.weights.reduce((acc, w) => acc + Number(w), 0);
    let r = getSecureRandomFloat() * totalWeight;
    let idx = Math.floor(pCfg.weights.length / 2);
    for (let i = 0; i < pCfg.weights.length; i++) {
      r -= Number(pCfg.weights[i]);
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    rolledIndex = idx;
    const rawMult = Number(pCfg.multipliers[idx] ?? 0) / BP_VALUE;
    multiplier = Number((rawMult * houseEdgeFactor).toFixed(4));
    isWin = multiplier >= 1;
    rolledDisplay = `Bucket #${idx + 1} (${multiplier.toFixed(2)}×)`;
  }

  const payout = Number((req.stake * multiplier).toFixed(Math.min(6, req.token.decimals)));
  const profit = Number((payout - req.stake).toFixed(Math.min(6, req.token.decimals)));

  return {
    id: `bs-prev-${Date.now()}-${Math.floor(Math.random() * 9999)}`,
    betId: `PREVIEW-${Date.now().toString(36).toUpperCase()}`,
    chainId: req.chainId,
    chainShortName: cfg.shortName,
    game: req.game,
    tokenSymbol: req.token.symbol,
    stake: req.stake,
    payout,
    profit,
    multiplier,
    isWin,
    rolledDisplay,
    rolledIndex,
    rolledNumbers,
    nativeSymbol: cfg.nativeSymbol,
    bankAddress: BETSWIRL_BANK_CONTRACT,
    receiver: req.receiver,
    isPreview: true,
    timestamp: Date.now(),
  };
}

/**
 * REAL ON-CHAIN BETSWIRL EXECUTION:
 * - Signs & broadcasts wager directly to BetSwirl's official game contract on the chosen EVM Mainnet
 * - Sets `receiver = playerAddress` so BetSwirl's Bank smart contract (0x8FB3...9CFA) sends
 *   winnings DIRECTLY to the player's wallet when Chainlink VRF 2.5 fulfills the roll!
 */
export async function executeBetSwirlOnChainPlay(params: {
  request: BetSwirlPlayRequest;
  signerMode: 'safewallet' | 'external';
  safeWalletAccount?: PrivateKeyAccount | null;
  externalWallet?: BetSwirlExternalEvmWallet | null;
  onStatus?: (message: string) => void;
}): Promise<BetSwirlPlayResult> {
  const { request, signerMode, safeWalletAccount, externalWallet, onStatus } = params;
  const cfg = BETSWIRL_CHAIN_MAP[request.chainId];
  const publicClient = createBetSwirlPublicClient(request.chainId);

  let walletClient: WalletClient;
  let playerAddress: Address;

  if (signerMode === 'external') {
    if (!externalWallet) {
      throw new Error('Unganisha MetaMask / Rabby kwanza kabla ya kucheza Real Mode.');
    }
    onStatus?.(`Inahakikisha mtandao wa ${cfg.name}...`);
    await ensureExternalWalletChain(externalWallet.ethereum, request.chainId);
    playerAddress = externalWallet.address;
    walletClient = createWalletClient({
      account: playerAddress,
      chain: cfg.viemChain,
      transport: custom(externalWallet.ethereum),
    });
  } else {
    if (!safeWalletAccount) {
      throw new Error(
        'SafeWallet EVM Vault haina private key (Watch-Only). Tengeneza/Import wallet au unganisha MetaMask.'
      );
    }
    playerAddress = safeWalletAccount.address;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    walletClient = createWalletClient({
      account: safeWalletAccount,
      chain: cfg.viemChain,
      transport: http(`${origin}/api/casino/betswirl/rpc/${request.chainId}`, {
        timeout: 25_000,
        retryCount: 2,
      }),
    });
  }

  const stakeStr = request.stake.toFixed(Math.min(8, request.token.decimals));
  const betAmountWei = parseUnits(stakeStr, request.token.decimals);
  if (betAmountWei <= 0n) {
    throw new Error('Weka kiasi cha dau kikubwa zaidi ya 0.');
  }

  const client = initViemBetSwirlClient(publicClient, walletClient, {
    chainId: request.chainId as CasinoChainId,
    affiliate: request.affiliate || BETSWIRL_DEFAULT_AFFILIATE,
    allowanceType: ALLOWANCE_TYPE.AUTO,
    pollingInterval: 2500,
    formatType: FORMAT_TYPE.PRECISE,
  });

  const sdkGame = mapGameIdToSdkType(request.game);

  onStatus?.('Inakagua Chainlink VRF 2.5 fee & kikomo cha BetSwirl Bank...');
  const multBp = computeTargetMultiplierBp({
    game: request.game,
    chainId: request.chainId,
    diceCap: request.diceCap,
    rouletteNumbers: request.rouletteNumbers,
    kenoBalls: request.kenoBalls,
    kenoConfig: request.kenoConfig,
    wheelConfigIndex: request.wheelConfigIndex,
    plinkoConfigIndex: request.plinkoConfigIndex,
  });

  const quote = await fetchBetSwirlLiveQuote(request.chainId, request.game, request.token, multBp);
  if (!quote.isAllowed) {
    throw new Error(`Token ${request.token.symbol} hairuhusiwi kwa sasa kwenye BetSwirl ${cfg.name}.`);
  }
  if (quote.maxBetAmountWei > 0n && betAmountWei > quote.maxBetAmountWei) {
    throw new Error(
      `Dau limezidi kikomo cha sasa cha BetSwirl Bank (${quote.maxBetAmount.toFixed(5)} ${request.token.symbol}). Punguza dau chini ya kikomo hicho.`
    );
  }

  // Add 10% VRF safety buffer (unused VRF excess is refunded automatically on-chain by BetSwirl)
  const vrfFeesWithBuffer = (quote.vrfCostWei * 110n) / 100n;

  // Balance sanity check before broadcasting
  const nativeBal = await publicClient.getBalance({ address: playerAddress });
  if (request.token.isNative) {
    const needed = betAmountWei + vrfFeesWithBuffer;
    if (nativeBal < needed) {
      const neededNum = Number(formatUnits(needed, cfg.nativeDecimals));
      const haveNum = Number(formatUnits(nativeBal, cfg.nativeDecimals));
      throw new Error(
        `Salio la ${cfg.nativeSymbol} halitoshi (Una ${haveNum.toFixed(5)} ${cfg.nativeSymbol}, inahitajika ~${neededNum.toFixed(5)} ${cfg.nativeSymbol} pamoja na Chainlink VRF fee + gas).`
      );
    }
  } else {
    if (nativeBal < vrfFeesWithBuffer) {
      const neededVrf = Number(formatUnits(vrfFeesWithBuffer, cfg.nativeDecimals));
      throw new Error(
        `Unahitaji angalau ~${neededVrf.toFixed(5)} ${cfg.nativeSymbol} kwenye ${cfg.name} kulipia gas & Chainlink VRF 2.5 fee.`
      );
    }
    const tokenBal = await publicClient.readContract({
      address: request.token.address,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [playerAddress],
    });
    if (tokenBal < betAmountWei) {
      const haveTok = Number(formatUnits(tokenBal, request.token.decimals));
      throw new Error(
        `Salio la ${request.token.symbol} halitoshi (Una ${haveTok.toFixed(4)} ${request.token.symbol}).`
      );
    }
  }

  const callbacks = {
    onApprovePending: () => {
      onStatus?.(`Inaidhinisha ${request.token.symbol} kwa BetSwirl smart contract...`);
    },
    onApproved: () => {
      onStatus?.(`${request.token.symbol} imeidhinishwa! Inatuma bet on-chain...`);
    },
    onBetPlacedPending: (tx: Hash) => {
      onStatus?.(`Bet imetumwa (${tx.slice(0, 10)}...)! Inasubiri uthibitisho wa block...`);
    },
  };

  const baseBetParams = {
    betAmount: betAmountWei,
    betCount: 1,
    tokenAddress: request.token.address,
    vrfFees: vrfFeesWithBuffer,
    receiver: playerAddress, // DIRECT payout from BetSwirl Bank -> Player Wallet!
    affiliate: request.affiliate || BETSWIRL_DEFAULT_AFFILIATE,
  };

  const waitOptions = {
    pollingInterval: 2500,
    timeout: 120_000,
    formatType: FORMAT_TYPE.PRECISE,
  };

  let betIdStr = '';
  let placeTxHash: Hash = '0x' as Hash;
  let rollTxHash: Hash | undefined;
  let payoutWei = 0n;
  let chargedVrfWei = quote.vrfCostWei;
  let isWin = false;
  let rolledDisplay = '';
  let rolledIndex: number | undefined;
  let rolledNumbers: number[] | undefined;

  if (request.game === 'coin-toss') {
    onStatus?.('Inasaini CoinToss on-chain...');
    const { placedBet } = await client.playCoinToss(
      { ...baseBetParams, face: request.coinFace || COINTOSS_FACE.HEADS },
      undefined,
      callbacks
    );
    betIdStr = placedBet.id.toString();
    placeTxHash = placedBet.betTxnHash;
    chargedVrfWei = placedBet.chargedVRFCost;
    onStatus?.('Bet imethibitishwa! Inasubiri Chainlink VRF 2.5 & malipo ya moja kwa moja kutoka BetSwirl Bank...');
    const { rolledBet } = await client.waitCoinToss(placedBet, waitOptions);
    rollTxHash = rolledBet.rollTxnHash;
    payoutWei = rolledBet.payout;
    isWin = rolledBet.isWin;
    const faceOut = rolledBet.rolled?.[0];
    rolledDisplay = faceOut === COINTOSS_FACE.HEADS ? 'HEADS (Kichwa)' : 'TAILS (Mkia)';
  } else if (request.game === 'dice') {
    onStatus?.('Inasaini Dice on-chain...');
    const cap = Math.max(1, Math.min(99, Math.round(request.diceCap ?? 50))) as DiceNumber;
    const { placedBet } = await client.playDice({ ...baseBetParams, cap }, undefined, callbacks);
    betIdStr = placedBet.id.toString();
    placeTxHash = placedBet.betTxnHash;
    chargedVrfWei = placedBet.chargedVRFCost;
    onStatus?.('Bet imethibitishwa! Inasubiri Chainlink VRF 2.5 & malipo ya moja kwa moja kutoka BetSwirl Bank...');
    const { rolledBet } = await client.waitDice(placedBet, waitOptions);
    rollTxHash = rolledBet.rollTxnHash;
    payoutWei = rolledBet.payout;
    isWin = rolledBet.isWin;
    const rolledVal = Number(rolledBet.rolled?.[0] ?? 0);
    rolledDisplay = `Rolled ${rolledVal} (Target > ${cap})`;
    rolledNumbers = [rolledVal];
  } else if (request.game === 'roulette') {
    onStatus?.('Inasaini Roulette on-chain...');
    const numbers = (request.rouletteNumbers && request.rouletteNumbers.length > 0
      ? request.rouletteNumbers
      : ROULETTE_RED_NUMBERS) as RouletteNumber[];
    const { placedBet } = await client.playRoulette({ ...baseBetParams, numbers }, undefined, callbacks);
    betIdStr = placedBet.id.toString();
    placeTxHash = placedBet.betTxnHash;
    chargedVrfWei = placedBet.chargedVRFCost;
    onStatus?.('Bet imethibitishwa! Inasubiri Chainlink VRF 2.5 & malipo ya moja kwa moja kutoka BetSwirl Bank...');
    const { rolledBet } = await client.waitRoulette(placedBet, waitOptions);
    rollTxHash = rolledBet.rollTxnHash;
    payoutWei = rolledBet.payout;
    isWin = rolledBet.isWin;
    const rolledNum = Number(rolledBet.rolled?.[0] ?? 0);
    const colorTag = rolledNum === 0 ? 'Green' : ROULETTE_RED_NUMBERS.includes(rolledNum) ? 'Red' : 'Black';
    rolledDisplay = `#${rolledNum} (${colorTag})`;
    rolledNumbers = [rolledNum];
  } else if (request.game === 'keno') {
    onStatus?.('Inasoma mipangilio halisi ya Keno on-chain...');
    const kenoConfig =
      request.kenoConfig || (await fetchBetSwirlKenoConfig(request.chainId, request.token));
    const balls = (request.kenoBalls && request.kenoBalls.length > 0
      ? request.kenoBalls
      : [7, 14, 21]).slice(0, kenoConfig.maxSelectableBalls) as KenoBall[];
    onStatus?.('Inasaini Keno on-chain...');
    const { placedBet } = await client.playKeno(
      { ...baseBetParams, balls, kenoConfig },
      undefined,
      callbacks
    );
    betIdStr = placedBet.id.toString();
    placeTxHash = placedBet.betTxnHash;
    chargedVrfWei = placedBet.chargedVRFCost;
    onStatus?.('Bet imethibitishwa! Inasubiri Chainlink VRF 2.5 & malipo ya moja kwa moja kutoka BetSwirl Bank...');
    const { rolledBet } = await client.waitKeno(placedBet, waitOptions);
    rollTxHash = rolledBet.rollTxnHash;
    payoutWei = rolledBet.payout;
    isWin = rolledBet.isWin;
    const drawn = (rolledBet.rolled?.[0] || []).map((n) => Number(n));
    const hits = balls.filter((b) => drawn.includes(b)).length;
    rolledDisplay = `${hits}/${balls.length} Hits (${drawn.slice(0, 5).join(', ')}…)`;
    rolledNumbers = drawn;
  } else if (request.game === 'wheel') {
    const configs = getWheelConfigs(request.chainId);
    const weightedGameConfig = configs[request.wheelConfigIndex ?? 0] || configs[0];
    onStatus?.('Inasaini Wheel on-chain...');
    const { placedBet } = await client.playWheel(
      { ...baseBetParams, weightedGameConfig },
      undefined,
      callbacks
    );
    betIdStr = placedBet.id.toString();
    placeTxHash = placedBet.betTxnHash;
    chargedVrfWei = placedBet.chargedVRFCost;
    onStatus?.('Bet imethibitishwa! Inasubiri Chainlink VRF 2.5 & malipo ya moja kwa moja kutoka BetSwirl Bank...');
    const { rolledBet } = await client.waitWheel(placedBet, weightedGameConfig, 350, waitOptions);
    rollTxHash = rolledBet.rollTxnHash;
    payoutWei = rolledBet.payout;
    isWin = rolledBet.isWin;
    const encodedIdx = Number(rolledBet.encodedRolled?.[0] ?? 0);
    rolledIndex = Number.isFinite(encodedIdx) ? encodedIdx : 0;
    rolledDisplay = `Segment #${rolledIndex + 1} (${rolledBet.formattedPayoutMultiplier || '0'}×)`;
  } else {
    // Plinko
    const configs = getPlinkoConfigs(request.chainId);
    const weightedGameConfig = configs[request.plinkoConfigIndex ?? 0] || configs[0];
    onStatus?.('Inasaini Plinko on-chain...');
    const { placedBet } = await client.playPlinko(
      { ...baseBetParams, weightedGameConfig },
      undefined,
      callbacks
    );
    betIdStr = placedBet.id.toString();
    placeTxHash = placedBet.betTxnHash;
    chargedVrfWei = placedBet.chargedVRFCost;
    onStatus?.('Bet imethibitishwa! Inasubiri Chainlink VRF 2.5 & malipo ya moja kwa moja kutoka BetSwirl Bank...');
    const { rolledBet } = await client.waitPlinko(placedBet, weightedGameConfig, 350, waitOptions);
    rollTxHash = rolledBet.rollTxnHash;
    payoutWei = rolledBet.payout;
    isWin = rolledBet.isWin;
    const encodedIdx = Number(rolledBet.encodedRolled?.[0] ?? 0);
    rolledIndex = Number.isFinite(encodedIdx) ? encodedIdx : Math.floor(weightedGameConfig.multipliers.length / 2);
    rolledDisplay = `Bucket #${rolledIndex + 1} (${rolledBet.formattedPayoutMultiplier || '0'}×)`;
  }

  const payout = Number(formatUnits(payoutWei, request.token.decimals));
  const stake = request.stake;
  const profit = Number((payout - stake).toFixed(Math.min(6, request.token.decimals)));
  const multiplier = stake > 0 ? Number((payout / stake).toFixed(4)) : 0;
  const vrfNum = Number(formatUnits(chargedVrfWei, cfg.nativeDecimals));

  return {
    id: `bs-live-${betIdStr}-${Date.now()}`,
    betId: betIdStr,
    chainId: request.chainId,
    chainShortName: cfg.shortName,
    game: request.game,
    tokenSymbol: request.token.symbol,
    stake,
    payout: Number.isFinite(payout) ? payout : 0,
    profit: Number.isFinite(profit) ? profit : 0,
    multiplier: Number.isFinite(multiplier) ? multiplier : 0,
    isWin,
    rolledDisplay,
    rolledIndex,
    rolledNumbers,
    placeTxHash,
    rollTxHash,
    explorerTxUrl: formatTxnUrl(placeTxHash, request.chainId as CasinoChainId),
    explorerRollTxUrl: rollTxHash ? formatTxnUrl(rollTxHash, request.chainId as CasinoChainId) : undefined,
    betswirlBetUrl: getBetSwirlBetUrl(betIdStr, sdkGame, request.chainId as CasinoChainId),
    vrfFeeFormatted: vrfNum > 0 && vrfNum < 0.0001 ? vrfNum.toFixed(6) : vrfNum.toFixed(5),
    nativeSymbol: cfg.nativeSymbol,
    bankAddress: BETSWIRL_BANK_CONTRACT,
    receiver: playerAddress,
    isPreview: false,
    timestamp: Date.now(),
  };
}
