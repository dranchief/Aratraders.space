export type ChainId =
  | 'bitcoin'
  | 'ethereum'
  | 'bsc'
  | 'solana'
  | 'polygon'
  | 'arbitrum'
  | 'tron'
  | 'ton'
  | 'avalanche'
  | 'xrp'
  | 'dogecoin';

export type FiatCurrency = 'USD' | 'EUR' | 'GBP' | 'TZS' | 'KES' | 'NGN';
export type AppTheme = 'light' | 'dark';
export type AppLanguage = 'en' | 'sw';
export type MainTab = 'home' | 'trending' | 'swap' | 'bots' | 'cards' | 'web3' | 'casino' | 'settings';

export interface NetworkInfo {
  id: ChainId;
  name: string;
  shortName: string;
  nativeSymbol: string;
  standard: string;
  color: string;
  rpcUrl: string;
  blockHeight: number;
  avgBlockTime: string;
  gasUnit: string;
  explorerName: string;
}

export interface TokenAsset {
  id: string;
  symbol: string;
  name: string;
  chainId: ChainId;
  contractAddress?: string;
  coingeckoId?: string;
  imageUrl?: string;
  marketOnly?: boolean;
  nativeChainLabel?: string;
  decimals: number;
  balance: number;
  priceUsd: number;
  change24h: number;
  marketCapUsd: number;
  volume24hUsd: number;
  circulatingSupply: string;
  enabled: boolean;
  isCustom?: boolean;
  category: 'layer1' | 'stablecoin' | 'defi' | 'meme' | 'layer2';
  stakeApr?: number;
  minStake?: number;
  lockupDays?: number;
  sparkline: number[];
}

export interface WalletAccount {
  id: string;
  name: string;
  type: 'mnemonic' | 'privateKey' | 'watchOnly';
  mnemonic?: string;
  watchAddress?: string;
  createdAt: number;
  backedUp: boolean;
  addresses: Record<ChainId, string>;
  balances: Record<string, number>; // tokenId -> balance
}

export type TxType = 'send' | 'receive' | 'swap' | 'buy' | 'sell' | 'stake' | 'unstake' | 'claim' | 'contract';
export type TxStatus = 'confirmed' | 'pending' | 'failed';

export interface WalletTransaction {
  id: string;
  walletId: string;
  type: TxType;
  status: TxStatus;
  timestamp: number;
  chainId: ChainId;
  tokenId: string;
  tokenSymbol: string;
  amount: number;
  fiatValueUsd: number;
  toTokenSymbol?: string;
  toAmount?: number;
  fromAddress: string;
  toAddress: string;
  feeAmount: number;
  feeSymbol: string;
  feeUsd: number;
  txHash: string;
  blockNumber: number;
  nonce?: number;
  note?: string;
}

export interface NftCollectible {
  id: string;
  walletId: string;
  name: string;
  collection: string;
  tokenId: string;
  chainId: ChainId;
  contractAddress: string;
  imageUrl: string;
  floorPrice: number;
  floorSymbol: string;
  floorUsd: number;
  description: string;
  attributes: { trait: string; value: string }[];
}

export interface StakingPosition {
  id: string;
  walletId: string;
  tokenId: string;
  tokenSymbol: string;
  chainId: ChainId;
  validator: string;
  stakedAmount: number;
  apr: number;
  pendingRewards: number;
  startedAt: number;
  lockupDays: number;
}

export interface TokenApproval {
  id: string;
  tokenSymbol: string;
  chainId: ChainId;
  spenderName: string;
  spenderAddress: string;
  allowance: string;
  risk: 'low' | 'medium' | 'high';
  approvedAt: number;
}

export interface ContactEntry {
  id: string;
  name: string;
  chainId: ChainId;
  address: string;
  memo?: string;
}

export interface DAppItem {
  id: string;
  name: string;
  url: string;
  category: 'DEX' | 'DeFi' | 'NFT' | 'Yield' | 'Bridge' | 'Social';
  chainId: ChainId;
  description: string;
  tvl?: string;
  accentColor: string;
  featured?: boolean;
}

export interface WalletConnectSession {
  id: string;
  dappName: string;
  dappUrl: string;
  chainId: ChainId;
  connectedAt: number;
}

export interface WalletNotification {
  id: string;
  title: string;
  message: string;
  timestamp: number;
  read: boolean;
  type: 'tx' | 'alert' | 'security';
}

export interface PriceAlert {
  tokenId: string;
  symbol: string;
  targetPriceUsd: number;
  direction: 'above' | 'below';
  active: boolean;
}
