import type { ChainId } from '../types/wallet';

export type CardNetwork = 'safewallet' | 'visa' | 'mastercard';

export type CardThemeId =
  | 'obsidian_gold'
  | 'emerald_sovereign'
  | 'platinum_carbon'
  | 'royal_amethyst';

export type CardIssuerProviderId =
  | 'safewallet_native'
  | 'stripe_issuing'
  | 'maplerad'
  | 'bridgecard'
  | 'rain'
  | 'safewallet_bridge';

export type PrepaidProviderId = 'bitrefill';

export type CardPlanTierId = 'starter' | 'pro_vip' | 'premium_vip';
export type CardBillingCycle = 'free' | 'monthly' | 'yearly' | 'founder';

export interface CardPlanSpec {
  id: CardPlanTierId;
  name: string;
  badge?: string;
  tagline: string;
  isFree: boolean;
  monthlyPriceUsd: number;
  yearlyPriceUsd: number;
  yearlySavingsLabel?: string;
  maxCards: number;
  allowedThemes: CardThemeId[];
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
  allowCardTransfers: boolean;
  allowOnChainWithdraw: boolean;
  allowAllCoins: boolean;
  standardFeePct: number;
  midLargeFeePct: number;
  whaleMaxFeePct: number;
  features: string[];
  limitations: string[];
  upgradeHook?: string;
}

export const STARTER_ALLOWED_COINS = [
  'btc-bitcoin',
  'eth-ethereum',
  'sol-solana',
  'bnb-bsc',
  'usdc-arbitrum',
  'usdt-bep20',
];

export const CARD_PLAN_CATALOG: CardPlanSpec[] = [
  {
    id: 'starter',
    name: 'Starter Card',
    badge: 'FREE FOREVER',
    tagline: 'Entry SafeWallet USD Card — $0 cost to get started',
    isFree: true,
    monthlyPriceUsd: 0,
    yearlyPriceUsd: 0,
    maxCards: 1,
    allowedThemes: ['obsidian_gold', 'platinum_carbon'],
    dailyLimitUsd: 500,
    monthlyLimitUsd: 2500,
    allowCardTransfers: true,
    allowOnChainWithdraw: false,
    allowAllCoins: false,
    standardFeePct: 2.0,
    midLargeFeePct: 3.5,
    whaleMaxFeePct: 5.0,
    features: [
      '1 Free SafeWallet USD Card (SW88) — $0 issue & $0 monthly fee',
      'Instant Card-to-Card USD Transfers (SW88 → SW88) worldwide with zero gas fee',
      'Receive supported stablecoins & major coins → auto-convert to USD ($)',
      'Buy & Sell top 6 coins (BTC, ETH, SOL, BNB, USDC, USDT) with Card USD',
      '2 classic luxury finishes (Obsidian Gold & Platinum Carbon)',
      'Instant Freeze/Unfreeze & 3-digit Security PIN',
      'Tiered Broker Fee: 2.0% (<$1k) · 3.5% ($1k–$4.9k) · 5.0% MAX ($5k+)',
    ],
    limitations: [
      'Maximum 1 SafeWallet card per wallet',
      'Daily limit capped at $500 · Monthly $2,500',
      'On-Chain Withdraw from Broker Coin Vault locked (VIP required)',
    ],
    upgradeHook: 'Upgrade to Pro VIP for up to 3 cards, $5,000/day limits, On-Chain Withdrawals & all 18 coins.',
  },
  {
    id: 'pro_vip',
    name: 'Pro VIP Card',
    badge: 'MOST POPULAR VIP',
    tagline: 'Full Crypto Broker + On-Chain Withdrawals + Reduced VIP Fees',
    isFree: false,
    monthlyPriceUsd: 15,
    yearlyPriceUsd: 140,
    yearlySavingsLabel: 'Save 22% Yearly',
    maxCards: 3,
    allowedThemes: ['obsidian_gold', 'emerald_sovereign', 'platinum_carbon', 'royal_amethyst'],
    dailyLimitUsd: 5000,
    monthlyLimitUsd: 25000,
    allowCardTransfers: true,
    allowOnChainWithdraw: true,
    allowAllCoins: true,
    standardFeePct: 1.5,
    midLargeFeePct: 3.0,
    whaleMaxFeePct: 4.5,
    features: [
      'Up to 3 SafeWallet USD Cards + All 4 luxury finishes (including Emerald & Royal Amethyst)',
      'Deposit ALL 17 on-chain coins (Native + ERC-20) → USD ($)',
      'Buy & Sell ALL 18 SafeWallet coins (BTC, ETH, SOL, BNB, TON, TRX, XRP, POL, ARB, AVAX, DOGE, LINK, UNI, AAVE, CAKE, PEPE, USDC, USDT)',
      'Instant Card-to-Card USD Transfers (SW88 → SW88) — Unlimited (No Min / No Max)',
      'On-Chain Withdraw from Broker Coin Vault directly to your EVM wallet — No Min / No Max',
      'VIP Discounted Broker Fees: 1.5% (<$1k) · 3.0% ($1k–$4.9k) · 4.5% MAX ($5k+)',
      'Unlimited VIP Withdrawals & Transfers + Firebase Cloud Backup',
    ],
    limitations: [
      'Zero minimum or maximum withdrawal limits on VIP cards',
      'Standard withdrawal dispatch queue (vs Priority VIP on Premium Black)',
    ],
    upgradeHook: 'Upgrade to Premium Black VIP for 1.0% lowest fees, 5 cards & priority on-chain settlement.',
  },
  {
    id: 'premium_vip',
    name: 'Premium Black VIP',
    badge: 'INSTITUTIONAL VIP',
    tagline: 'Unlimited (No Min / No Max) · Lowest 1.0% VIP Fees · Priority On-Chain Payouts',
    isFree: false,
    monthlyPriceUsd: 39,
    yearlyPriceUsd: 350,
    yearlySavingsLabel: 'Save 25% Yearly',
    maxCards: 5,
    allowedThemes: ['obsidian_gold', 'emerald_sovereign', 'platinum_carbon', 'royal_amethyst'],
    dailyLimitUsd: 50000,
    monthlyLimitUsd: 250000,
    allowCardTransfers: true,
    allowOnChainWithdraw: true,
    allowAllCoins: true,
    standardFeePct: 1.0,
    midLargeFeePct: 2.5,
    whaleMaxFeePct: 4.0,
    features: [
      'Up to 5 SafeWallet USD Cards with Premium Black VIP Crown emblem',
      'Lowest VIP Broker Fees: 1.0% (<$1k) · 2.5% ($1k–$4.9k) · 4.0% MAX ($5k+)',
      'Priority On-Chain Withdrawals from Broker Coin Vault — ZERO Minimum & ZERO Maximum',
      'Unlimited Instant Card-to-Card USD Transfers (SW88 → SW88) — No Min / No Max',
      'ALL 17 deposit coins + ALL 18 buy/sell coins unlocked with zero restrictions',
      'Unlimited VIP Withdrawals, Purchases & Transfers + Auto On-Chain BscScan/Explorer Settlement',
      'Priority Global Multi-Chain Card rails + Firebase Cloud Sync',
    ],
    limitations: [
      'Zero minimum, zero maximum, zero tier restrictions — highest VIP privileges permanently while active',
    ],
  },
];

export interface CardPlanSubscription {
  walletAddress: string;
  tier: CardPlanTierId;
  billingCycle: CardBillingCycle;
  isAdminFounder: boolean;
  paidAmountUsd: number;
  txHash?: string | null;
  activatedAt: number;
  expiresAt: number | null;
}

export interface BrokerWithdrawalRecord {
  id: string;
  ownerWallet: string;
  tokenId: string;
  tokenSymbol: string;
  tokenName: string;
  chainId: 'arbitrum' | 'polygon' | 'bsc' | 'ethereum' | 'avalanche';
  destinationAddress: string;
  grossCoinAmount: number;
  feePct: number;
  feeCoinAmount: number;
  feeUsd: number;
  netCoinAmount: number;
  spotPriceUsd: number;
  grossUsd: number;
  status: 'queued_for_treasury' | 'broadcast_onchain' | 'completed';
  txHash?: string | null;
  priority: 'standard' | 'vip_priority';
  createdAt: number;
  updatedAt: number;
}

export interface CardThemeSpec {
  id: CardThemeId;
  name: string;
  subtitle: string;
  imageUrl?: string;
  imageScaleClass?: string;
  fallbackGradient: string;
  accentText: string;
  chipGradient: string;
}

export const CARD_THEMES: CardThemeSpec[] = [
  {
    id: 'obsidian_gold',
    name: 'Obsidian Gold',
    subtitle: 'Brushed black titanium & 24k guilloché',
    imageUrl: '/src/assets/images/card_bg_obsidian_gold_1796893963529.jpg',
    imageScaleClass: 'scale-[1.72] object-center',
    fallbackGradient: 'from-[#0E0C14] via-[#1B1624] to-[#0A090F]',
    accentText: 'text-amber-300',
    chipGradient: 'from-[#F6DC8C] via-[#CFA034] to-[#8C6413]',
  },
  {
    id: 'emerald_sovereign',
    name: 'Emerald Sovereign',
    subtitle: 'Forest anodized aluminum & champagne gold',
    imageUrl: '/src/assets/images/card_bg_emerald_sovereign_1796893964362.jpg',
    imageScaleClass: 'scale-[1.48] object-center',
    fallbackGradient: 'from-[#07261C] via-[#0F4231] to-[#061C15]',
    accentText: 'text-emerald-200',
    chipGradient: 'from-[#F5E0A3] via-[#D4AE4E] to-[#8F6E1E]',
  },
  {
    id: 'platinum_carbon',
    name: 'Platinum Carbon',
    subtitle: 'Forged carbon weave & gunmetal satin',
    imageUrl: '/src/assets/images/card_bg_platinum_carbon_1796893965060.jpg',
    imageScaleClass: 'scale-[1.45] object-center',
    fallbackGradient: 'from-[#161920] via-[#272D38] to-[#0E1015]',
    accentText: 'text-slate-200',
    chipGradient: 'from-[#ECEFF4] via-[#B4BECB] to-[#6E7785]',
  },
  {
    id: 'royal_amethyst',
    name: 'Royal Amethyst',
    subtitle: 'Sovereign violet metallic & imperial gold',
    fallbackGradient: 'from-[#1A0D2E] via-[#2E1652] to-[#110820]',
    accentText: 'text-violet-200',
    chipGradient: 'from-[#F7E097] via-[#D8AC40] to-[#8D6513]',
  },
];

export interface BrokerFeeTier {
  id: 'standard' | 'mid_large' | 'whale_max';
  label: string;
  rangeLabel: string;
  minUsd: number;
  maxUsd: number | null;
  feePct: number;
}

export function getCardPlanSpec(tier: CardPlanTierId): CardPlanSpec {
  return CARD_PLAN_CATALOG.find((p) => p.id === tier) || CARD_PLAN_CATALOG[0];
}

/**
 * Tiered SafeWallet Broker Fee — strictly capped at 5.0% MAX for large transactions,
 * with VIP fee discounts for Pro VIP (1.5%–4.5%) and Premium Black VIP (1.0%–4.0%).
 */
export function computeTieredBrokerFeePct(
  amountUsd: number,
  baseFeePct = 2.0,
  planTier: CardPlanTierId = 'starter'
): number {
  const spec = getCardPlanSpec(planTier);
  const stdFee =
    planTier === 'starter'
      ? Number.isFinite(baseFeePct)
        ? Math.min(5.0, Math.max(0.5, Number(baseFeePct.toFixed(2))))
        : spec.standardFeePct
      : spec.standardFeePct;
  if (!Number.isFinite(amountUsd) || amountUsd < 1000) {
    return Math.min(5.0, stdFee);
  }
  if (amountUsd < 5000) {
    return Math.min(5.0, Math.max(stdFee, spec.midLargeFeePct));
  }
  return Math.min(5.0, spec.whaleMaxFeePct);
}

export interface VirtualCardRecord {
  id: string;
  ownerWallet: string;
  cardholderName: string;
  network: CardNetwork;
  theme: CardThemeId;
  planTier?: CardPlanTierId;
  isAdminCard?: boolean;
  isPermanentTreasury?: boolean;
  issuedManually?: boolean;
  treasuryOnChainAddress?: string | null;
  provider: CardIssuerProviderId;
  issuingMode: 'safewallet_native' | 'live_issuer' | 'bridge_ready';
  externalCardId: string | null;
  maskedPan: string;
  displayPan: string;
  last4: string;
  expiryMonth: string;
  expiryYear: string;
  cvv: string;
  currency: 'USD';
  balanceUsd: number;
  totalFundedUsd: number;
  totalSpentUsd?: number;
  totalBrokerFeesPaidUsd: number;
  frozen: boolean;
  onlinePaymentsEnabled: boolean;
  internationalEnabled: boolean;
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
  createdAt: number;
  updatedAt: number;
}

export interface CardFundingSettlement {
  id: string;
  cardId: string;
  cardLast4: string;
  ownerWallet: string;
  chainId: string;
  tokenId: string;
  tokenSymbol: string;
  depositedCoinAmount?: number;
  spotPriceUsd?: number;
  grossCryptoUsd: number;
  brokerFeePct: number;
  brokerFeeUsd: number;
  netCreditedUsd: number;
  adminFeeWallet: string;
  fundingPoolWallet: string;
  txHash: string;
  principalTxHash?: string | null;
  blockNumber: number;
  issuerSyncStatus: 'safewallet_usd_credited' | 'synced_live_issuer' | 'credited_vault_bridge';
  createdAt: number;
}

export interface BrokerCoinHolding {
  tokenId: string;
  symbol: string;
  name: string;
  chainId?: ChainId;
  destinationAddress?: string;
  amount: number;
  avgCostUsd: number;
  updatedAt: number;
}

export interface BrokerCoinTradeRecord {
  id: string;
  receiptRef?: string;
  side: 'buy' | 'sell';
  ownerWallet: string;
  cardId: string;
  cardLast4: string;
  tokenId: string;
  tokenSymbol: string;
  tokenName: string;
  chainId?: ChainId;
  destinationAddress?: string;
  spotPriceUsd: number;
  coinAmount: number;
  grossUsd: number;
  brokerFeePct: number;
  brokerFeeUsd: number;
  netUsd: number;
  onChainSettled?: boolean;
  onChainTxHash?: string | null;
  explorerUrl?: string | null;
  onChainSettlementNote?: string | null;
  createdAt: number;
}

export interface SafeWalletCardTransferRecord {
  id: string;
  fromWallet: string;
  fromCardId: string;
  fromCardLast4: string;
  toWallet: string;
  toCardId: string;
  toCardNumberMasked: string;
  toCardLast4: string;
  grossUsd: number;
  brokerFeePct: number;
  brokerFeeUsd: number;
  netReceivedUsd: number;
  note?: string;
  createdAt: number;
}

export interface PrepaidCatalogItem {
  id: string;
  provider: PrepaidProviderId;
  network: CardNetwork;
  category?: 'visa_mc' | 'gift_card';
  name: string;
  region: string;
  currency: string;
  denominations: number[];
  minDenomination?: number | null;
  maxDenomination?: number | null;
  liveAvailable: boolean;
  productId?: string | number;
  logoUrl?: string | null;
  redeemConcise?: string | null;
  description: string;
}

export interface PrepaidOrderRecord {
  id: string;
  ownerWallet: string;
  cardholderName?: string;
  theme?: CardThemeId;
  provider: PrepaidProviderId;
  network: CardNetwork;
  productName: string;
  faceValueUsd: number;
  brokerFeePct: number;
  brokerFeeUsd: number;
  totalPaidUsd: number;
  chainId: string;
  tokenSymbol: string;
  txHash: string;
  paymentMethod?: 'safewallet_card' | 'onchain_stablecoin';
  paidCardId?: string | null;
  paidCardLast4?: string | null;
  status: 'fulfilled' | 'pending';
  externalOrderId: string;
  cardNumber?: string | null;
  pinCode?: string | null;
  redemptionCode?: string | null;
  redeemInstructions?: string | null;
  claimUrl?: string | null;
  createdAt: number;
}

export interface IssuerBridgeStatus {
  id: CardIssuerProviderId | PrepaidProviderId;
  name: string;
  category: 'card_issuer' | 'prepaid_voucher';
  region: string;
  networks: CardNetwork[];
  configured: boolean;
  envKeys: string[];
  description: string;
  docsUrl: string;
}

export interface VirtualCardsConfigResponse {
  ok: boolean;
  brokerFeePct: number;
  maxBrokerFeePct: number;
  feeTiers: BrokerFeeTier[];
  planCatalog: CardPlanSpec[];
  prepaidBrokerFeePct: number;
  adminFeeWallet: string | null;
  fundingPoolWallet: string | null;
  splitSettlement: boolean;
  hasAnyLiveIssuer: boolean;
  hasAnyLivePrepaid: boolean;
  bridges: IssuerBridgeStatus[];
  platformTotals: {
    totalSafeWalletCards: number;
    totalCardsIssued: number;
    totalFundedVolumeUsd: number;
    totalCoinBrokerVolumeUsd: number;
    totalCardTransfersVolumeUsd: number;
    totalWithdrawalsUsd: number;
    totalVipSubscriptionRevenueUsd: number;
    totalAdminBrokerFeesUsd: number;
    totalPrepaidOrders: number;
  };
}

export interface StablecoinFundingOption {
  tokenId: string;
  symbol: string;
  chainId: 'arbitrum' | 'polygon' | 'bsc' | 'ethereum';
  chainLabel: string;
  contractAddress: string;
  decimals: number;
  explorerTxPrefix: string;
}

export interface AnyCoinDepositOption {
  tokenId: string;
  symbol: string;
  name: string;
  chainId: 'arbitrum' | 'polygon' | 'bsc' | 'ethereum' | 'avalanche';
  chainLabel: string;
  isNative: boolean;
  contractAddress?: string;
  decimals: number;
  explorerTxPrefix: string;
}

export interface BrokerBuyableCoin {
  tokenId: string;
  symbol: string;
  name: string;
  chainId: ChainId;
  contractAddress?: string;
  networkLabel: string;
  accentHex: string;
  withdrawChainId?: 'arbitrum' | 'polygon' | 'bsc' | 'ethereum' | 'avalanche';
}

export const CARD_FUNDING_STABLECOINS: StablecoinFundingOption[] = [
  {
    tokenId: 'usdc-arbitrum',
    symbol: 'USDC',
    chainId: 'arbitrum',
    chainLabel: 'Arbitrum One',
    contractAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    decimals: 6,
    explorerTxPrefix: 'https://arbiscan.io/tx/',
  },
  {
    tokenId: 'usdc-polygon',
    symbol: 'USDC',
    chainId: 'polygon',
    chainLabel: 'Polygon Mainnet',
    contractAddress: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    decimals: 6,
    explorerTxPrefix: 'https://polygonscan.com/tx/',
  },
  {
    tokenId: 'usdt-bep20',
    symbol: 'USDT',
    chainId: 'bsc',
    chainLabel: 'BNB Smart Chain',
    contractAddress: '0x55d398326f99059fF775485246999027B3197955',
    decimals: 18,
    explorerTxPrefix: 'https://bscscan.com/tx/',
  },
  {
    tokenId: 'usdc-bep20',
    symbol: 'USDC',
    chainId: 'bsc',
    chainLabel: 'BNB Smart Chain',
    contractAddress: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    decimals: 18,
    explorerTxPrefix: 'https://bscscan.com/tx/',
  },
  {
    tokenId: 'usdc-erc20',
    symbol: 'USDC',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    contractAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    decimals: 6,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  {
    tokenId: 'usdt-erc20',
    symbol: 'USDT',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    contractAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    decimals: 6,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
];

export const CARD_DEPOSIT_COINS: AnyCoinDepositOption[] = [
  {
    tokenId: 'usdc-arbitrum',
    symbol: 'USDC',
    name: 'USD Coin',
    chainId: 'arbitrum',
    chainLabel: 'Arbitrum One',
    isNative: false,
    contractAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    decimals: 6,
    explorerTxPrefix: 'https://arbiscan.io/tx/',
  },
  {
    tokenId: 'usdt-bep20',
    symbol: 'USDT',
    name: 'Tether USD',
    chainId: 'bsc',
    chainLabel: 'BNB Smart Chain',
    isNative: false,
    contractAddress: '0x55d398326f99059fF775485246999027B3197955',
    decimals: 18,
    explorerTxPrefix: 'https://bscscan.com/tx/',
  },
  {
    tokenId: 'usdc-polygon',
    symbol: 'USDC',
    name: 'USD Coin',
    chainId: 'polygon',
    chainLabel: 'Polygon',
    isNative: false,
    contractAddress: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    decimals: 6,
    explorerTxPrefix: 'https://polygonscan.com/tx/',
  },
  {
    tokenId: 'eth-arbitrum',
    symbol: 'ETH',
    name: 'Ethereum (Arbitrum)',
    chainId: 'arbitrum',
    chainLabel: 'Arbitrum One',
    isNative: true,
    decimals: 18,
    explorerTxPrefix: 'https://arbiscan.io/tx/',
  },
  {
    tokenId: 'bnb-bsc',
    symbol: 'BNB',
    name: 'BNB',
    chainId: 'bsc',
    chainLabel: 'BNB Smart Chain',
    isNative: true,
    decimals: 18,
    explorerTxPrefix: 'https://bscscan.com/tx/',
  },
  {
    tokenId: 'pol-polygon',
    symbol: 'POL',
    name: 'Polygon',
    chainId: 'polygon',
    chainLabel: 'Polygon',
    isNative: true,
    decimals: 18,
    explorerTxPrefix: 'https://polygonscan.com/tx/',
  },
  {
    tokenId: 'eth-ethereum',
    symbol: 'ETH',
    name: 'Ethereum',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    isNative: true,
    decimals: 18,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  {
    tokenId: 'avax-avalanche',
    symbol: 'AVAX',
    name: 'Avalanche',
    chainId: 'avalanche',
    chainLabel: 'Avalanche C-Chain',
    isNative: true,
    decimals: 18,
    explorerTxPrefix: 'https://snowtrace.io/tx/',
  },
  {
    tokenId: 'usdc-bep20',
    symbol: 'USDC',
    name: 'USD Coin',
    chainId: 'bsc',
    chainLabel: 'BNB Smart Chain',
    isNative: false,
    contractAddress: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    decimals: 18,
    explorerTxPrefix: 'https://bscscan.com/tx/',
  },
  {
    tokenId: 'usdc-erc20',
    symbol: 'USDC',
    name: 'USD Coin',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    isNative: false,
    contractAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    decimals: 6,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  {
    tokenId: 'usdt-erc20',
    symbol: 'USDT',
    name: 'Tether USD',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    isNative: false,
    contractAddress: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
    decimals: 6,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  {
    tokenId: 'arb-arbitrum',
    symbol: 'ARB',
    name: 'Arbitrum',
    chainId: 'arbitrum',
    chainLabel: 'Arbitrum One',
    isNative: false,
    contractAddress: '0x912CE59144191C1204E64559FE8253a0e49E6548',
    decimals: 18,
    explorerTxPrefix: 'https://arbiscan.io/tx/',
  },
  {
    tokenId: 'cake-bsc',
    symbol: 'CAKE',
    name: 'PancakeSwap',
    chainId: 'bsc',
    chainLabel: 'BNB Smart Chain',
    isNative: false,
    contractAddress: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82',
    decimals: 18,
    explorerTxPrefix: 'https://bscscan.com/tx/',
  },
  {
    tokenId: 'link-ethereum',
    symbol: 'LINK',
    name: 'Chainlink',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    isNative: false,
    contractAddress: '0x514910771AF9Ca656af840dff83E8264EcF986CA',
    decimals: 18,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  {
    tokenId: 'uni-ethereum',
    symbol: 'UNI',
    name: 'Uniswap',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    isNative: false,
    contractAddress: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984',
    decimals: 18,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  {
    tokenId: 'aave-ethereum',
    symbol: 'AAVE',
    name: 'Aave',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    isNative: false,
    contractAddress: '0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9',
    decimals: 18,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
  {
    tokenId: 'pepe-ethereum',
    symbol: 'PEPE',
    name: 'Pepe',
    chainId: 'ethereum',
    chainLabel: 'Ethereum',
    isNative: false,
    contractAddress: '0x6982508145454Ce325dDbE47a25d4ec3d2311933',
    decimals: 18,
    explorerTxPrefix: 'https://etherscan.io/tx/',
  },
];

export const BROKER_BUYABLE_COINS: BrokerBuyableCoin[] = [
  { tokenId: 'btc-bitcoin', symbol: 'BTC', name: 'Bitcoin', chainId: 'bitcoin', networkLabel: 'Bitcoin Native SegWit', accentHex: '#F7931A', withdrawChainId: 'bsc' },
  { tokenId: 'eth-ethereum', symbol: 'ETH', name: 'Ethereum', chainId: 'ethereum', networkLabel: 'Ethereum Mainnet', accentHex: '#627EEA', withdrawChainId: 'arbitrum' },
  { tokenId: 'sol-solana', symbol: 'SOL', name: 'Solana', chainId: 'solana', networkLabel: 'Solana Mainnet', accentHex: '#9945FF', withdrawChainId: 'arbitrum' },
  { tokenId: 'bnb-bsc', symbol: 'BNB', name: 'BNB', chainId: 'bsc', networkLabel: 'BNB Smart Chain', accentHex: '#F3BA2F', withdrawChainId: 'bsc' },
  { tokenId: 'usdc-arbitrum', symbol: 'USDC', name: 'USD Coin', chainId: 'arbitrum', contractAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', networkLabel: 'Arbitrum One', accentHex: '#2775CA', withdrawChainId: 'arbitrum' },
  { tokenId: 'usdt-bep20', symbol: 'USDT', name: 'Tether USD', chainId: 'bsc', contractAddress: '0x55d398326f99059fF775485246999027B3197955', networkLabel: 'BNB Smart Chain (BEP20)', accentHex: '#26A17B', withdrawChainId: 'bsc' },
  { tokenId: 'ton-ton', symbol: 'TON', name: 'Toncoin', chainId: 'ton', networkLabel: 'TON Mainnet', accentHex: '#0098EA', withdrawChainId: 'bsc' },
  { tokenId: 'trx-tron', symbol: 'TRX', name: 'TRON', chainId: 'tron', networkLabel: 'TRON Mainnet', accentHex: '#FF0013', withdrawChainId: 'bsc' },
  { tokenId: 'xrp-xrpl', symbol: 'XRP', name: 'XRP', chainId: 'xrp', networkLabel: 'XRP Ledger', accentHex: '#23292F', withdrawChainId: 'bsc' },
  { tokenId: 'pol-polygon', symbol: 'POL', name: 'Polygon', chainId: 'polygon', networkLabel: 'Polygon Mainnet', accentHex: '#8247E5', withdrawChainId: 'polygon' },
  { tokenId: 'arb-arbitrum', symbol: 'ARB', name: 'Arbitrum', chainId: 'arbitrum', contractAddress: '0x912CE59144191C1204E64559FE8253a0e49E6548', networkLabel: 'Arbitrum One', accentHex: '#28A0F0', withdrawChainId: 'arbitrum' },
  { tokenId: 'avax-avalanche', symbol: 'AVAX', name: 'Avalanche', chainId: 'avalanche', networkLabel: 'Avalanche C-Chain', accentHex: '#E84142', withdrawChainId: 'avalanche' },
  { tokenId: 'doge-dogecoin', symbol: 'DOGE', name: 'Dogecoin', chainId: 'dogecoin', networkLabel: 'Dogecoin Mainnet', accentHex: '#C2A633', withdrawChainId: 'bsc' },
  { tokenId: 'link-ethereum', symbol: 'LINK', name: 'Chainlink', chainId: 'ethereum', contractAddress: '0x514910771AF9Ca656af840dff83E8264EcF986CA', networkLabel: 'Ethereum (ERC20)', accentHex: '#375BD2', withdrawChainId: 'ethereum' },
  { tokenId: 'uni-ethereum', symbol: 'UNI', name: 'Uniswap', chainId: 'ethereum', contractAddress: '0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984', networkLabel: 'Ethereum (ERC20)', accentHex: '#FF007A', withdrawChainId: 'ethereum' },
  { tokenId: 'aave-ethereum', symbol: 'AAVE', name: 'Aave', chainId: 'ethereum', contractAddress: '0x7Fc66500c84A76Ad7e9c93437bFc5Ac33E2DDaE9', networkLabel: 'Ethereum (ERC20)', accentHex: '#B6509E', withdrawChainId: 'ethereum' },
  { tokenId: 'cake-bsc', symbol: 'CAKE', name: 'PancakeSwap', chainId: 'bsc', contractAddress: '0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', networkLabel: 'BNB Smart Chain (BEP20)', accentHex: '#D1884F', withdrawChainId: 'bsc' },
  { tokenId: 'pepe-ethereum', symbol: 'PEPE', name: 'Pepe', chainId: 'ethereum', contractAddress: '0x6982508145454Ce325dDbE47a25d4ec3d2311933', networkLabel: 'Ethereum (ERC20)', accentHex: '#4C9A2A', withdrawChainId: 'ethereum' },
];

export function formatCardNumber(raw: string, revealed: boolean): string {
  const clean = raw.replace(/\s+/g, '').toUpperCase();
  if (clean.startsWith('SW')) {
    const last4 = clean.slice(-4) || '0000';
    if (!revealed) {
      return `SW88  ••••  ••••  ${last4}`;
    }
    return clean.replace(/(.{4})/g, '$1  ').trim();
  }
  const digits = clean.replace(/\D/g, '');
  if (!revealed) {
    const last4 = digits.slice(-4) || '0000';
    return `••••  ••••  ••••  ${last4}`;
  }
  return digits.replace(/(.{4})/g, '$1  ').trim();
}
