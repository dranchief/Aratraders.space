import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'crypto';
import type express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ethers } from 'ethers';
import { GoogleGenAI } from '@google/genai';
import {
  realtimeMarketStream,
  verifyExchangeApiKeyNoWithdrawals,
} from './ahraxhyInstitutionalCore.ts';
import {
  getPersistedIdempotentOrder,
  getWsLiveMarkPrice,
  readAtomicJsonSafe,
  recordPersistedIdempotentOrder,
  writeAtomicJsonSafe,
} from './ahraxhyReliabilityCore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SUITE_DATA_DIR = path.resolve(__dirname, '..', 'data');
const SUITE_STORE_FILE = path.resolve(SUITE_DATA_DIR, 'safewallet-bot-suite.json');

export interface VerifiedBotSessionLike {
  sub: string;
  plan: string;
  tier: string;
}

export interface SuiteHostHooks {
  verifyBotSessionToken: (req: express.Request) => VerifiedBotSessionLike | null;
  getGeminiClient: () => GoogleGenAI | null;
  getAppBaseUrl: (req: express.Request) => string;
  onTelegramKillSwitch?: (ownerSub: string) => void;
  getWatcherSummary?: (ownerSub: string) => {
    active: boolean;
    symbol?: string;
    paperEquityUsd?: number;
    scansCompleted?: number;
    lastAction?: string | null;
  } | null;
}

type ConnectorVenueId =
  | 'binance'
  | 'bybit'
  | 'okx'
  | 'coinbase'
  | 'hyperliquid'
  | 'gmx_v2'
  | 'oanda'
  | 'ctrader_mt5';

interface PersistedConnector {
  id: string;
  venue: ConnectorVenueId;
  label: string;
  category: 'cex' | 'perp_dex' | 'forex_broker';
  encryptedApiKey: string;
  encryptedApiSecret: string;
  maskedKey: string;
  testnet: boolean;
  status: 'connected' | 'tested_ok' | 'error';
  lastTestedAt: number | null;
  lastLatencyMs: number | null;
  lastMessage?: string;
  createdAt: number;
}

interface PersistedWebhookConfig {
  hookId: string;
  ownerSub: string;
  secretHash: string;
  secretMasked: string;
  enabled: boolean;
  recentAlerts: Array<{
    id: string;
    receivedAt: number;
    symbol: string;
    action: string;
    price?: number;
    status: 'accepted' | 'queued_paper' | 'rejected';
    note: string;
    dispatched?: boolean;
  }>;
}

interface PersistedSessionKeyPolicy {
  id: string;
  sessionPublicKey: string;
  label: string;
  chainId: 'arbitrum' | 'polygon' | 'base' | 'ethereum';
  maxPerTradeUsd: number;
  maxDailyUsd: number;
  spentTodayUsd: number;
  allowedPairs: string[];
  expiresAt: number;
  active: boolean;
  createdAt: number;
}

interface PersistedFleetBot {
  id: string;
  name: string;
  symbol: string;
  marketType: 'forex' | 'crypto';
  strategyType: 'trend' | 'grid' | 'dca';
  mode: 'paper' | 'live';
  active: boolean;
  interval: string;
  allocatedUsd: number;
  pnlUsd: number;
  scansCompleted: number;
  lastSignal: string;
  lastPrice: number | null;
  createdAt: number;
  connectorId?: string;
  connectorVenue?: ConnectorVenueId;
  liveExecute?: boolean;
  lastLiveExecAt?: number | null;
  lastExecNote?: string;
}

interface PersistedTelegramTwoWay {
  hookId: string;
  ownerSub: string;
  encryptedBotToken?: string;
  maskedToken?: string;
  chatId?: string;
  enabled: boolean;
  lastCommandAt?: number;
  recentCommands: Array<{
    id: string;
    at: number;
    command: string;
    reply: string;
    source: 'ui' | 'telegram_webhook';
  }>;
}

interface PersistedStrategyRule {
  id: string;
  indicator:
    | 'RSI14'
    | 'ADX14'
    | 'CHOP14'
    | 'MACD_HIST'
    | 'BB_PCTB'
    | 'ATR_PCT'
    | 'EMA_TREND'
    | 'PRICE_VS_VWAP';
  comparator: '>' | '<' | '>=' | '<=';
  value: number;
}

interface PersistedCustomStrategy {
  id: string;
  name: string;
  description: string;
  style: 'trend' | 'mean_reversion' | 'breakout' | 'grid' | 'dca';
  combinator: 'AND' | 'OR';
  buyRules: PersistedStrategyRule[];
  sellRules: PersistedStrategyRule[];
  stopLossPct: number;
  takeProfitPct: number;
  riskPerTradePct: number;
  source?: 'preset' | 'visual_builder' | 'ai_copilot' | 'marketplace';
}

interface PersistedMarketplaceStrategy {
  id: string;
  author: string;
  verified: boolean;
  clonesCount: number;
  sharpeRatio: number;
  winRatePct: number;
  maxDrawdownPct: number;
  bestRegime: string;
  spec: PersistedCustomStrategy;
}

interface InstitutionalSuiteStore {
  connectorsBySub: Record<string, PersistedConnector[]>;
  webhooksBySub: Record<string, PersistedWebhookConfig>;
  sessionKeysBySub: Record<string, PersistedSessionKeyPolicy[]>;
  fleetBySub: Record<string, PersistedFleetBot[]>;
  communityStrategies: PersistedMarketplaceStrategy[];
  telegramTwoWayBySub: Record<string, PersistedTelegramTwoWay>;
}

// =========================================================================
// AES-256-GCM VAULT ENCRYPTION & CONFINED PERSISTENCE
// =========================================================================

let cachedVaultKey: Buffer | null = null;
function getVaultKey(): Buffer {
  if (cachedVaultKey) return cachedVaultKey;
  const rawSecret =
    process.env.AHRAXHY_VAULT_SECRET ||
    process.env.SESSION_SECRET ||
    process.env.AHRAXHY_MASTER_LICENSE_KEY ||
    'safewallet-ahraxhy-institutional-vault-v1';
  cachedVaultKey = scryptSync(rawSecret, 'ahraxhy-vault-salt-v1', 32);
  return cachedVaultKey;
}

function encryptBotSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${enc.toString('hex')}`;
}

function decryptBotSecret(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split('.');
  if (!ivHex || !tagHex || !dataHex) return '';
  try {
    const decipher = createDecipheriv('aes-256-gcm', getVaultKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

function maskKey(raw: string): string {
  const s = raw.trim();
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••••${s.slice(-4)}`;
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function emptyStore(): InstitutionalSuiteStore {
  return {
    connectorsBySub: {},
    webhooksBySub: {},
    sessionKeysBySub: {},
    fleetBySub: {},
    communityStrategies: [],
    telegramTwoWayBySub: {},
  };
}

function readSuiteStore(): InstitutionalSuiteStore {
  if (!SUITE_STORE_FILE.startsWith(SUITE_DATA_DIR + path.sep)) return emptyStore();
  const raw = readAtomicJsonSafe<Partial<InstitutionalSuiteStore> | null>(SUITE_STORE_FILE, null);
  if (!raw || typeof raw !== 'object') return emptyStore();
  return {
    connectorsBySub: raw.connectorsBySub && typeof raw.connectorsBySub === 'object' ? raw.connectorsBySub : {},
    webhooksBySub: raw.webhooksBySub && typeof raw.webhooksBySub === 'object' ? raw.webhooksBySub : {},
    sessionKeysBySub: raw.sessionKeysBySub && typeof raw.sessionKeysBySub === 'object' ? raw.sessionKeysBySub : {},
    fleetBySub: raw.fleetBySub && typeof raw.fleetBySub === 'object' ? raw.fleetBySub : {},
    communityStrategies: Array.isArray(raw.communityStrategies) ? raw.communityStrategies : [],
    telegramTwoWayBySub:
      raw.telegramTwoWayBySub && typeof raw.telegramTwoWayBySub === 'object' ? raw.telegramTwoWayBySub : {},
  };
}

function writeSuiteStore(store: InstitutionalSuiteStore): void {
  if (!SUITE_STORE_FILE.startsWith(SUITE_DATA_DIR + path.sep)) return;
  writeAtomicJsonSafe(SUITE_STORE_FILE, store, { mode: 0o600, keepBackup: true });
}

// =========================================================================
// HARDCODED OFFICIAL VENUE METADATA & SSRF-SAFE HEALTH PING TARGETS
// =========================================================================

const VENUE_META: Record<
  ConnectorVenueId,
  {
    label: string;
    category: 'cex' | 'perp_dex' | 'forex_broker';
    pingUrl: string;
    pingMethod?: 'GET' | 'POST';
    pingBody?: string;
  }
> = {
  binance: {
    label: 'Binance Global',
    category: 'cex',
    pingUrl: 'https://api.binance.com/api/v3/time',
  },
  bybit: {
    label: 'Bybit Unified',
    category: 'cex',
    pingUrl: 'https://api.bybit.com/v5/market/time',
  },
  okx: {
    label: 'OKX Exchange',
    category: 'cex',
    pingUrl: 'https://www.okx.com/api/v5/public/time',
  },
  coinbase: {
    label: 'Coinbase Advanced',
    category: 'cex',
    pingUrl: 'https://api.coinbase.com/v2/time',
  },
  hyperliquid: {
    label: 'Hyperliquid Perps',
    category: 'perp_dex',
    pingUrl: 'https://api.hyperliquid.xyz/info',
    pingMethod: 'POST',
    pingBody: JSON.stringify({ type: 'meta' }),
  },
  gmx_v2: {
    label: 'GMX v2 (Arbitrum)',
    category: 'perp_dex',
    pingUrl: 'https://arbitrum-api.gmxinfra.io/ping',
  },
  oanda: {
    label: 'OANDA Forex (Micro-Lots)',
    category: 'forex_broker',
    pingUrl: 'https://api-fxpractice.oanda.com/v3/accounts',
  },
  ctrader_mt5: {
    label: 'cTrader / MT5 Bridge',
    category: 'forex_broker',
    pingUrl: 'https://api.frankfurter.app/latest?from=EUR&to=USD',
  },
};

const GOPLUS_CHAIN_MAP: Record<string, string> = {
  ethereum: '1',
  bsc: '56',
  polygon: '137',
  arbitrum: '42161',
  avalanche: '43114',
  base: '8453',
  optimism: '10',
};

const VALID_INDICATORS = new Set([
  'RSI14',
  'ADX14',
  'CHOP14',
  'MACD_HIST',
  'BB_PCTB',
  'ATR_PCT',
  'EMA_TREND',
  'PRICE_VS_VWAP',
]);
const VALID_COMPARATORS = new Set(['>', '<', '>=', '<=']);

function sanitizeRules(input: unknown): PersistedStrategyRule[] {
  if (!Array.isArray(input)) return [];
  return input
    .slice(0, 6)
    .map((r, i) => {
      const obj = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
      const indicator = String(obj.indicator || 'RSI14') as PersistedStrategyRule['indicator'];
      const comparator = String(obj.comparator || '<') as PersistedStrategyRule['comparator'];
      const value = Number(obj.value);
      if (!VALID_INDICATORS.has(indicator) || !VALID_COMPARATORS.has(comparator) || !Number.isFinite(value)) {
        return null;
      }
      return {
        id: `rule_${i + 1}_${randomBytes(2).toString('hex')}`,
        indicator,
        comparator,
        value: Number(Math.max(-1000, Math.min(1000, value)).toFixed(3)),
      };
    })
    .filter((x): x is PersistedStrategyRule => x !== null);
}

function deterministicFallbackCopilot(promptText: string): PersistedCustomStrategy {
  const lower = promptText.toLowerCase();
  const buyRules: PersistedStrategyRule[] = [];
  const sellRules: PersistedStrategyRule[] = [];

  const rsiLowMatch = lower.match(/rsi[^0-9]{0,18}([1-4][0-9])/);
  const rsiHighMatch = lower.match(/(?:sell|uza|overbought|juu)[^0-9]{0,20}rsi[^0-9]{0,12}([5-9][0-9])/);
  const adxMatch = lower.match(/adx[^0-9]{0,18}([1-4][0-9])/);
  const slMatch = lower.match(/(?:sl|stop\s*loss)[^0-9]{0,12}([0-9]+(?:\.[0-9]+)?)/);
  const tpMatch = lower.match(/(?:tp|take\s*profit)[^0-9]{0,12}([0-9]+(?:\.[0-9]+)?)/);

  const isMeanRev =
    lower.includes('sideways') ||
    lower.includes('range') ||
    lower.includes('reversion') ||
    lower.includes('oversold') ||
    lower.includes('bollinger') ||
    Boolean(rsiLowMatch);
  const isBreakout = lower.includes('breakout') || lower.includes('vwap') || lower.includes('macd');

  if (rsiLowMatch) {
    buyRules.push({ id: 'cp_b1', indicator: 'RSI14', comparator: '<=', value: Number(rsiLowMatch[1]) });
  } else if (isMeanRev) {
    buyRules.push({ id: 'cp_b1', indicator: 'RSI14', comparator: '<=', value: 33 });
    buyRules.push({ id: 'cp_b2', indicator: 'BB_PCTB', comparator: '<=', value: 15 });
  } else if (isBreakout) {
    buyRules.push({ id: 'cp_b1', indicator: 'PRICE_VS_VWAP', comparator: '>', value: 0.1 });
    buyRules.push({ id: 'cp_b2', indicator: 'MACD_HIST', comparator: '>', value: 0 });
  } else {
    buyRules.push({ id: 'cp_b1', indicator: 'EMA_TREND', comparator: '>=', value: 1 });
    buyRules.push({ id: 'cp_b2', indicator: 'RSI14', comparator: '<', value: 65 });
  }

  if (adxMatch) {
    buyRules.push({ id: 'cp_b3', indicator: 'ADX14', comparator: '>=', value: Number(adxMatch[1]) });
  } else if (!isMeanRev) {
    buyRules.push({ id: 'cp_b3', indicator: 'ADX14', comparator: '>=', value: 21 });
  }

  if (rsiHighMatch) {
    sellRules.push({ id: 'cp_s1', indicator: 'RSI14', comparator: '>=', value: Number(rsiHighMatch[1]) });
  } else if (isMeanRev) {
    sellRules.push({ id: 'cp_s1', indicator: 'RSI14', comparator: '>=', value: 68 });
    sellRules.push({ id: 'cp_s2', indicator: 'BB_PCTB', comparator: '>=', value: 85 });
  } else {
    sellRules.push({ id: 'cp_s1', indicator: 'EMA_TREND', comparator: '<=', value: -1 });
    sellRules.push({ id: 'cp_s2', indicator: 'ADX14', comparator: '>=', value: 20 });
  }

  const sl = slMatch ? Math.max(0.4, Math.min(5, Number(slMatch[1]))) : 1.25;
  const tp = tpMatch ? Math.max(1.0, Math.min(20, Number(tpMatch[1]))) : Number((sl * 2.6).toFixed(2));

  return {
    id: `copilot_${randomBytes(4).toString('hex')}`,
    name: isMeanRev
      ? 'AI Copilot Mean-Reversion Strategy'
      : isBreakout
      ? 'AI Copilot Breakout Momentum'
      : 'AI Copilot Trend Follower',
    description: `Compiled from prompt: "${promptText.trim().slice(0, 110)}"`,
    style: isMeanRev ? 'mean_reversion' : isBreakout ? 'breakout' : 'trend',
    combinator: 'AND',
    buyRules,
    sellRules,
    stopLossPct: sl,
    takeProfitPct: tp,
    riskPerTradePct: 1.25,
    source: 'ai_copilot',
  };
}

// =========================================================================
// REGISTER ALL PHASE 1, 2 & 3 ROUTES ON EXPRESS APP
// =========================================================================

let fleetLoopStarted = false;

export function registerAhraxhyInstitutionalSuite(app: express.Express, hooks: SuiteHostHooks): void {
  const requireSession = (req: express.Request, res: express.Response): VerifiedBotSessionLike | null => {
    const s = hooks.verifyBotSessionToken(req);
    if (!s) {
      res.status(401).json({ ok: false, error: 'Active Ahraxhy Bot session required.' });
      return null;
    }
    return s;
  };

  // -----------------------------------------------------------------------
  // PHASE 1: ON-CHAIN TOKEN SECURITY & HONEYPOT / RUG-PULL SCANNER (GoPlus)
  // -----------------------------------------------------------------------
  const handleTokenAudit: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    const body = (req.body || {}) as { chainId?: string; contractAddress?: string };
    const chainKey = String(body.chainId || 'ethereum').toLowerCase().trim();
    const goPlusChainId = GOPLUS_CHAIN_MAP[chainKey];
    const contractAddress = String(body.contractAddress || '').trim();

    if (!goPlusChainId) {
      res.status(400).json({ ok: false, error: 'Unsupported EVM chain for contract security audit.' });
      return;
    }
    if (!/^0x[a-fA-F0-9]{40}$/.test(contractAddress)) {
      res.status(400).json({ ok: false, error: 'Enter a valid 0x EVM token contract address (42 chars).' });
      return;
    }

    try {
      const url = `https://api.gopluslabs.io/api/v1/token_security/${goPlusChainId}?contract_addresses=${contractAddress.toLowerCase()}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: ctrl.signal });
      clearTimeout(timer);
      const payload = (await r.json()) as {
        code?: number;
        result?: Record<string, Record<string, unknown>>;
      };
      const entry = payload?.result?.[contractAddress.toLowerCase()];
      if (!entry) {
        res.status(200).json({
          ok: true,
          chainId: chainKey,
          contractAddress,
          safetyScore: 55,
          verdict: 'CAUTION',
          isHoneypot: false,
          buyTaxPct: 0,
          sellTaxPct: 0,
          isMintable: false,
          isOpenSource: false,
          ownerCanChangeBalance: false,
          holderCount: 0,
          lpLockedPct: 0,
          warnings: ['Contract not indexed yet by GoPlus Security — verify liquidity & source manually before trading.'],
          source: 'GoPlus Security API',
        });
        return;
      }

      const isHoneypot = String(entry.is_honeypot || '0') === '1';
      const buyTaxPct = Number(((Number(entry.buy_tax || 0) || 0) * 100).toFixed(2));
      const sellTaxPct = Number(((Number(entry.sell_tax || 0) || 0) * 100).toFixed(2));
      const isMintable = String(entry.is_mintable || '0') === '1';
      const isOpenSource = String(entry.is_open_source || '0') === '1';
      const ownerCanChangeBalance = String(entry.owner_change_balance || '0') === '1';
      const holderCount = Number(entry.holder_count || 0) || 0;
      const lpHolders = Array.isArray(entry.lp_holders)
        ? (entry.lp_holders as Array<{ is_locked?: number; percent?: string }>)
        : [];
      const lpLockedPct = Number(
        (
          lpHolders
            .filter((h) => Number(h.is_locked) === 1)
            .reduce((sum, h) => sum + (Number(h.percent) || 0), 0) * 100
        ).toFixed(1)
      );

      let score = 100;
      const warnings: string[] = [];
      if (isHoneypot) {
        score -= 85;
        warnings.push('CRITICAL: Honeypot detected — sells may be blocked!');
      }
      if (ownerCanChangeBalance) {
        score -= 35;
        warnings.push('Owner contract privilege can modify holder balances.');
      }
      if (!isOpenSource) {
        score -= 22;
        warnings.push('Contract source code is NOT verified open-source.');
      }
      if (isMintable) {
        score -= 15;
        warnings.push('Supply is mintable — token dilution risk exists.');
      }
      if (buyTaxPct > 5 || sellTaxPct > 5) {
        score -= 20;
        warnings.push(`High swap tax detected (Buy ${buyTaxPct}% / Sell ${sellTaxPct}%).`);
      }
      if (holderCount > 0 && holderCount < 100) {
        score -= 12;
        warnings.push(`Low holder distribution (${holderCount} holders).`);
      }

      score = Math.max(0, Math.min(100, Math.round(score)));
      const verdict = isHoneypot || score < 40 ? 'DANGER_HONEYPOT' : score < 75 ? 'CAUTION' : 'SAFE';

      res.status(200).json({
        ok: true,
        chainId: chainKey,
        contractAddress,
        tokenName: String(entry.token_name || ''),
        tokenSymbol: String(entry.token_symbol || ''),
        safetyScore: score,
        verdict,
        isHoneypot,
        buyTaxPct,
        sellTaxPct,
        isMintable,
        isOpenSource,
        ownerCanChangeBalance,
        holderCount,
        lpLockedPct,
        warnings,
        source: 'GoPlus Security API (Live On-Chain)',
      });
    } catch {
      res.status(200).json({
        ok: false,
        chainId: chainKey,
        contractAddress,
        safetyScore: 0,
        verdict: 'CAUTION',
        isHoneypot: false,
        buyTaxPct: 0,
        sellTaxPct: 0,
        isMintable: false,
        isOpenSource: false,
        ownerCanChangeBalance: false,
        holderCount: 0,
        lpLockedPct: 0,
        warnings: ['Security oracle temporarily unreachable — retry in a moment.'],
        source: 'GoPlus Security API',
        error: 'Unable to reach live GoPlus Security API right now.',
      });
    }
  };
  app.post('/api/terminal/token-audit', handleTokenAudit);
  app.post('/api/bot/token-audit', handleTokenAudit);

  // -----------------------------------------------------------------------
  // PHASE 1: MULTI-PAIR 24/7 CLOUD FLEET + TWO-WAY TELEGRAM COMMANDS
  // -----------------------------------------------------------------------
  const handleFleetList: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const store = readSuiteStore();
    res.json({ ok: true, fleet: store.fleetBySub[session.sub] || [] });
  };

  const handleFleetAdd: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const b = (req.body || {}) as Record<string, unknown>;
    const store = readSuiteStore();
    const list = store.fleetBySub[session.sub] || [];
    if (list.length >= 10) {
      res.status(400).json({ ok: false, error: 'Maximum 10 concurrent Cloud Fleet bots per account.' });
      return;
    }
    const symbol = String(b.symbol || 'BTC/USDT').trim().slice(0, 20);
    const strategyType = b.strategyType === 'grid' || b.strategyType === 'dca' ? b.strategyType : 'trend';
    const requestedConnectorId = typeof b.connectorId === 'string' ? b.connectorId.trim() : '';
    const matchedConnector = requestedConnectorId
      ? (store.connectorsBySub[session.sub] || []).find((c) => c.id === requestedConnectorId)
      : undefined;
    const liveExecute = Boolean(
      b.liveExecute &&
        matchedConnector &&
        (matchedConnector.venue === 'binance' ||
          matchedConnector.venue === 'bybit' ||
          matchedConnector.venue === 'oanda')
    );

    const item: PersistedFleetBot = {
      id: `flt_${randomBytes(4).toString('hex')}`,
      name: String(b.name || `${symbol} ${strategyType.toUpperCase()} Bot`).trim().slice(0, 48),
      symbol,
      marketType: b.marketType === 'forex' ? 'forex' : 'crypto',
      strategyType,
      mode: liveExecute || b.mode === 'live' ? 'live' : 'paper',
      active: true,
      interval: String(b.interval || '15m').slice(0, 6),
      allocatedUsd: Math.max(10, Math.min(250000, Number(b.allocatedUsd) || 250)),
      pnlUsd: 0,
      scansCompleted: 0,
      lastSignal: liveExecute ? `ARMED_${matchedConnector!.venue.toUpperCase()}` : 'ARMED',
      lastPrice: null,
      createdAt: Date.now(),
      ...(matchedConnector
        ? {
            connectorId: matchedConnector.id,
            connectorVenue: matchedConnector.venue,
            liveExecute,
            lastLiveExecAt: null,
            lastExecNote: liveExecute
              ? `24/7 Cloud Live Routing bound to ${matchedConnector.label} (${matchedConnector.testnet ? 'TESTNET' : 'LIVE'})`
              : 'Paper / Monitor mode',
          }
        : {}),
    };
    store.fleetBySub[session.sub] = [item, ...list];
    writeSuiteStore(store);
    res.json({ ok: true, bot: item, fleet: store.fleetBySub[session.sub] });
  };

  const handleFleetToggle: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const b = (req.body || {}) as { id?: string; active?: boolean };
    const store = readSuiteStore();
    const list = store.fleetBySub[session.sub] || [];
    const target = list.find((x) => x.id === b.id);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Fleet bot not found.' });
      return;
    }
    target.active = typeof b.active === 'boolean' ? b.active : !target.active;
    target.lastSignal = target.active ? 'RESUMED' : 'PAUSED';
    writeSuiteStore(store);
    res.json({ ok: true, bot: target, fleet: list });
  };

  const handleFleetDelete: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const id = String(req.params.id || '');
    const store = readSuiteStore();
    const list = (store.fleetBySub[session.sub] || []).filter((x) => x.id !== id);
    store.fleetBySub[session.sub] = list;
    writeSuiteStore(store);
    res.json({ ok: true, fleet: list });
  };

  const ensureTelegramTwoWay = (store: InstitutionalSuiteStore, sub: string): PersistedTelegramTwoWay => {
    let cfg = store.telegramTwoWayBySub[sub];
    if (!cfg) {
      cfg = {
        hookId: `tgh_${randomBytes(8).toString('hex')}`,
        ownerSub: sub,
        enabled: true,
        recentCommands: [],
      };
      store.telegramTwoWayBySub[sub] = cfg;
      writeSuiteStore(store);
    }
    return cfg;
  };

  const sendTelegramReplyIfConfigured = async (cfg: PersistedTelegramTwoWay | undefined, text: string) => {
    if (!cfg || !cfg.encryptedBotToken || !cfg.chatId) return false;
    const token = decryptBotSecret(cfg.encryptedBotToken);
    if (!token || !/^[0-9]{6,14}:[A-Za-z0-9_-]{20,64}$/.test(token)) return false;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 4000);
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          text: text.slice(0, 3800),
          disable_web_page_preview: true,
        }),
        signal: ac.signal,
      });
      return r.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(t);
    }
  };

  const executeTelegramCommandForSub = async (
    ownerSub: string,
    rawInput: string,
    source: 'ui' | 'telegram_webhook'
  ): Promise<{ ok: boolean; command: string; reply: string; fleet: PersistedFleetBot[]; deliveredToTelegram: boolean }> => {
    const firstToken = String(rawInput || '').trim().split(/\s+/)[0]?.toLowerCase() || '';
    const cmd = firstToken.replace(/@[a-z0-9_]+$/i, '');
    const store = readSuiteStore();
    const fleet = store.fleetBySub[ownerSub] || [];
    const watcher = hooks.getWatcherSummary?.(ownerSub) || null;
    const tgCfg = ensureTelegramTwoWay(store, ownerSub);

    let reply = '';
    let valid = true;

    if (cmd === '/status' || cmd === '/start' || cmd === '/help') {
      const activeFleet = fleet.filter((f) => f.active).length;
      const liveRouted = fleet.filter((f) => f.active && f.liveExecute).length;
      reply =
        `🤖 Ahraxhy 24/7 Cloud Status\n` +
        `• Watchdog: ${watcher?.active ? `ONLINE (${watcher.symbol})` : 'STANDBY'}\n` +
        `• Cloud Fleet: ${activeFleet}/${fleet.length} active (${liveRouted} Live CEX/OANDA)\n` +
        `• Scans Completed: ${watcher?.scansCompleted ?? 0}\n` +
        `• Commands: /status /pnl /positions /screener /pause /resume /closeall /kill`;
    } else if (cmd === '/pnl') {
      const fleetPnl = fleet.reduce((s, f) => s + f.pnlUsd, 0);
      reply =
        `💰 Ahraxhy PnL Digest\n` +
        `• Cloud Watchdog Equity: $${(watcher?.paperEquityUsd ?? 1000).toFixed(2)}\n` +
        `• Fleet Net PnL (${fleet.length} bots): ${fleetPnl >= 0 ? '+' : ''}$${fleetPnl.toFixed(2)}`;
    } else if (cmd === '/positions') {
      reply =
        fleet.length > 0
          ? `📊 Cloud Fleet Positions:\n` +
            fleet
              .map(
                (f) =>
                  `• ${f.symbol} [${f.strategyType.toUpperCase()}${f.liveExecute ? '·LIVE' : ''}] ${f.active ? 'ON' : 'OFF'} | ${f.lastSignal} | ${f.pnlUsd >= 0 ? '+' : ''}$${f.pnlUsd.toFixed(2)}`
              )
              .join('\n')
          : '📊 No Cloud Fleet bots deployed yet.';
    } else if (cmd === '/screener') {
      const scanPairs = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'EUR/USD', 'GBP/USD', 'XAU/USD'];
      const marks = await Promise.all(
        scanPairs.map(async (p) => ({ pair: p, price: await fetchSingleLiveMark(p) }))
      );
      const liveRows = marks
        .filter((m) => typeof m.price === 'number' && m.price > 0)
        .map((m) => {
          const digits = m.pair.includes('EUR') || m.pair.includes('GBP') ? 5 : m.price! >= 100 ? 2 : 4;
          return `• ${m.pair}: ${m.price!.toFixed(digits)}`;
        });
      reply =
        liveRows.length > 0
          ? `🎯 Live Screener Snapshot:\n${liveRows.join('\n')}`
          : '🎯 Screener market oracle warming up — retry in a moment.';
    } else if (cmd === '/pause') {
      fleet.forEach((f) => {
        f.active = false;
        f.lastSignal = 'PAUSED_TG';
      });
      reply = `⏸️ Paused all ${fleet.length} Cloud Fleet bot(s) via Telegram control.`;
    } else if (cmd === '/resume') {
      fleet.forEach((f) => {
        f.active = true;
        f.lastSignal = 'RESUMED_TG';
      });
      reply = `▶️ Resumed all ${fleet.length} Cloud Fleet bot(s) via Telegram control.`;
    } else if (cmd === '/closeall' || cmd === '/kill') {
      fleet.forEach((f) => {
        f.active = false;
        f.lastSignal = cmd === '/closeall' ? 'CLOSED_ALL_TG' : 'KILLED_TG';
      });
      hooks.onTelegramKillSwitch?.(ownerSub);
      reply =
        cmd === '/closeall'
          ? '🛑 CLOSE ALL executed: All 24/7 Cloud Fleet bots paused & Watchdog halted immediately.'
          : '🚨 EMERGENCY KILL SWITCH executed: All 24/7 Cloud Watchdogs and Fleet bots halted immediately.';
    } else {
      valid = false;
      reply = 'Allowed commands: /status, /pnl, /positions, /screener, /pause, /resume, /closeall, /kill';
    }

    if (valid) {
      tgCfg.lastCommandAt = Date.now();
      tgCfg.recentCommands = [
        {
          id: `tgc_${randomBytes(3).toString('hex')}`,
          at: Date.now(),
          command: cmd,
          reply,
          source,
        },
        ...tgCfg.recentCommands,
      ].slice(0, 15);
      writeSuiteStore(store);
    }

    const deliveredToTelegram = valid ? await sendTelegramReplyIfConfigured(tgCfg, reply) : false;
    return { ok: valid, command: cmd, reply, fleet, deliveredToTelegram };
  };

  const handleTelegramConfigGet: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const store = readSuiteStore();
    const cfg = ensureTelegramTwoWay(store, session.sub);
    const baseUrl = hooks.getAppBaseUrl(req);
    res.json({
      ok: true,
      telegram: {
        hookId: cfg.hookId,
        webhookUrl: `${baseUrl}/api/terminal/telegram/webhook/${cfg.hookId}`,
        hasBotToken: Boolean(cfg.encryptedBotToken),
        maskedToken: cfg.maskedToken || '',
        chatId: cfg.chatId || '',
        enabled: cfg.enabled,
        recentCommands: cfg.recentCommands || [],
      },
    });
  };

  const handleTelegramConfigSave: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const b = (req.body || {}) as { botToken?: string; chatId?: string; enabled?: boolean };
    const store = readSuiteStore();
    const cfg = ensureTelegramTwoWay(store, session.sub);
    const botToken = String(b.botToken || '').trim();
    const chatId = String(b.chatId || '').trim();
    if (botToken) {
      if (!/^[0-9]{6,14}:[A-Za-z0-9_-]{20,64}$/.test(botToken)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram BotFather token format (e.g. 123456:ABC-DEF...).' });
        return;
      }
      cfg.encryptedBotToken = encryptBotSecret(botToken);
      cfg.maskedToken = maskKey(botToken);
    }
    if (chatId) {
      if (!/^-?[0-9]{4,20}$/.test(chatId)) {
        res.status(400).json({ ok: false, error: 'Invalid numeric Telegram Chat ID.' });
        return;
      }
      cfg.chatId = chatId;
    }
    if (typeof b.enabled === 'boolean') cfg.enabled = b.enabled;
    writeSuiteStore(store);
    const baseUrl = hooks.getAppBaseUrl(req);
    res.json({
      ok: true,
      telegram: {
        hookId: cfg.hookId,
        webhookUrl: `${baseUrl}/api/terminal/telegram/webhook/${cfg.hookId}`,
        hasBotToken: Boolean(cfg.encryptedBotToken),
        maskedToken: cfg.maskedToken || '',
        chatId: cfg.chatId || '',
        enabled: cfg.enabled,
        recentCommands: cfg.recentCommands || [],
      },
    });
  };

  const handleTelegramCommand: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const rawCmd = String((req.body as { command?: string })?.command || '').trim();
    const result = await executeTelegramCommandForSub(session.sub, rawCmd, 'ui');
    res.status(result.ok ? 200 : 400).json(result);
  };

  const handleTelegramWebhook: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const hookId = String(req.params.hookId || '').trim();
    const store = readSuiteStore();
    const cfg = Object.values(store.telegramTwoWayBySub).find((c) => c.hookId === hookId);
    if (!cfg || !cfg.enabled) {
      res.status(404).json({ ok: false, error: 'Telegram webhook not found.' });
      return;
    }
    const update = (req.body || {}) as {
      message?: { text?: string; chat?: { id?: number | string } };
    };
    const msgText = String(update?.message?.text || '').trim();
    const incomingChatId = update?.message?.chat?.id !== undefined ? String(update.message.chat.id) : '';
    // Enforce chatId match when configured so only the owner's Telegram chat can control their bots
    if (cfg.chatId && incomingChatId && cfg.chatId !== incomingChatId) {
      res.status(403).json({ ok: false, error: 'Unauthorized Telegram chat ID.' });
      return;
    }
    if (!msgText.startsWith('/')) {
      res.status(200).json({ ok: true, ignored: true });
      return;
    }
    const result = await executeTelegramCommandForSub(cfg.ownerSub, msgText, 'telegram_webhook');
    res.status(200).json({ ok: true, command: result.command, deliveredToTelegram: result.deliveredToTelegram });
  };

  app.get('/api/terminal/fleet', handleFleetList);
  app.get('/api/bot/fleet', handleFleetList);
  app.post('/api/terminal/fleet/add', handleFleetAdd);
  app.post('/api/bot/fleet/add', handleFleetAdd);
  app.post('/api/terminal/fleet/toggle', handleFleetToggle);
  app.post('/api/bot/fleet/toggle', handleFleetToggle);
  app.delete('/api/terminal/fleet/:id', handleFleetDelete);
  app.delete('/api/bot/fleet/:id', handleFleetDelete);
  app.get('/api/terminal/telegram/config', handleTelegramConfigGet);
  app.get('/api/bot/telegram/config', handleTelegramConfigGet);
  app.post('/api/terminal/telegram/config', handleTelegramConfigSave);
  app.post('/api/bot/telegram/config', handleTelegramConfigSave);
  app.post('/api/terminal/telegram/command', handleTelegramCommand);
  app.post('/api/bot/telegram/command', handleTelegramCommand);
  app.post('/api/terminal/telegram/webhook/:hookId', handleTelegramWebhook);
  app.post('/api/bot/telegram/webhook/:hookId', handleTelegramWebhook);

  // -----------------------------------------------------------------------
  // PHASE 2: ENCRYPTED EXCHANGE / PERP DEX / FOREX CONNECTORS HUB
  // -----------------------------------------------------------------------
  const sanitizeConnectors = (list: PersistedConnector[]) =>
    list.map((c) => ({
      id: c.id,
      venue: c.venue,
      label: c.label,
      category: c.category,
      maskedKey: c.maskedKey,
      testnet: c.testnet,
      status: c.status,
      lastTestedAt: c.lastTestedAt,
      lastLatencyMs: c.lastLatencyMs,
      lastMessage: c.lastMessage,
      createdAt: c.createdAt,
    }));

  const handleConnectorsList: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const store = readSuiteStore();
    res.json({ ok: true, connectors: sanitizeConnectors(store.connectorsBySub[session.sub] || []) });
  };

  const handleConnectorSave: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const b = (req.body || {}) as {
      venue?: ConnectorVenueId;
      apiKey?: string;
      apiSecret?: string;
      testnet?: boolean;
      label?: string;
    };
    const venue = b.venue;
    if (!venue || !VENUE_META[venue]) {
      res.status(400).json({ ok: false, error: 'Select a supported exchange or broker venue.' });
      return;
    }
    const apiKey = String(b.apiKey || '').trim();
    const apiSecret = String(b.apiSecret || '').trim();
    if (apiKey.length < 6 || apiSecret.length < 6) {
      res.status(400).json({ ok: false, error: 'Valid API Key and Secret (min 6 chars) are required.' });
      return;
    }

    // Security Gate (D): Inspect exchange API key permissions BEFORE saving & hard-reject Withdrawals Enabled
    const permCheck = await verifyExchangeApiKeyNoWithdrawals({
      venue,
      apiKey,
      apiSecret,
      testnet: Boolean(b.testnet),
    });
    if (!permCheck.allowed) {
      res.status(400).json({ ok: false, error: permCheck.reason });
      return;
    }

    const store = readSuiteStore();
    const list = store.connectorsBySub[session.sub] || [];
    const meta = VENUE_META[venue];
    const rec: PersistedConnector = {
      id: `con_${randomBytes(4).toString('hex')}`,
      venue,
      label: String(b.label || meta.label).trim().slice(0, 40),
      category: meta.category,
      encryptedApiKey: encryptBotSecret(apiKey),
      encryptedApiSecret: encryptBotSecret(apiSecret),
      maskedKey: maskKey(apiKey),
      testnet: Boolean(b.testnet),
      status: 'connected',
      lastTestedAt: null,
      lastLatencyMs: null,
      lastMessage: `${permCheck.reason} · Encrypted with AES-256-GCM.`,
      createdAt: Date.now(),
    };
    const filtered = list.filter((x) => x.venue !== venue);
    store.connectorsBySub[session.sub] = [rec, ...filtered].slice(0, 12);
    writeSuiteStore(store);
    res.json({ ok: true, connectors: sanitizeConnectors(store.connectorsBySub[session.sub]) });
  };

  const handleConnectorTest: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const id = String((req.body as { id?: string })?.id || '');
    const store = readSuiteStore();
    const list = store.connectorsBySub[session.sub] || [];
    const rec = list.find((x) => x.id === id);
    if (!rec) {
      res.status(404).json({ ok: false, error: 'Connector not found.' });
      return;
    }
    const meta = VENUE_META[rec.venue];
    const hasValidDecryption = Boolean(decryptBotSecret(rec.encryptedApiKey));
    const started = Date.now();
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(meta.pingUrl, {
        method: meta.pingMethod || 'GET',
        headers: {
          Accept: 'application/json',
          ...(meta.pingBody ? { 'Content-Type': 'application/json' } : {}),
        },
        body: meta.pingBody,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      const latencyMs = Math.max(1, Date.now() - started);
      // Note: OANDA returns 401 on unauthenticated ping which still proves TLS + endpoint reachability
      const reachable = r.ok || r.status === 401 || r.status === 403;
      rec.lastTestedAt = Date.now();
      rec.lastLatencyMs = latencyMs;
      rec.status = reachable && hasValidDecryption ? 'tested_ok' : 'error';
      rec.lastMessage =
        reachable && hasValidDecryption
          ? `${meta.label} gateway reachable (${latencyMs}ms) · AES-256 vault intact.`
          : `Venue returned HTTP ${r.status}. Check network/region availability.`;
      writeSuiteStore(store);
      res.json({ ok: true, connectors: sanitizeConnectors(list) });
    } catch {
      rec.lastTestedAt = Date.now();
      rec.lastLatencyMs = Date.now() - started;
      rec.status = 'error';
      rec.lastMessage = `${meta.label} endpoint timeout from server region.`;
      writeSuiteStore(store);
      res.json({ ok: true, connectors: sanitizeConnectors(list) });
    }
  };

  const handleConnectorDelete: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const id = String(req.params.id || '');
    const store = readSuiteStore();
    store.connectorsBySub[session.sub] = (store.connectorsBySub[session.sub] || []).filter((x) => x.id !== id);
    writeSuiteStore(store);
    res.json({ ok: true, connectors: sanitizeConnectors(store.connectorsBySub[session.sub]) });
  };

  // PHASE 4: SIGNED LIVE EXCHANGE / FOREX BROKER BALANCES & ORDER EXECUTION
  const handleConnectorBalances: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const id = String((req.body as { id?: string })?.id || '');
    const store = readSuiteStore();
    const rec = (store.connectorsBySub[session.sub] || []).find((x) => x.id === id);
    if (!rec) {
      res.status(404).json({ ok: false, error: 'Connector not found.' });
      return;
    }
    const apiKey = decryptBotSecret(rec.encryptedApiKey);
    const apiSecret = decryptBotSecret(rec.encryptedApiSecret);
    if (!apiKey || !apiSecret) {
      res.status(500).json({ ok: false, error: 'Unable to decrypt vault credentials. Re-save key.' });
      return;
    }

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 5000);
    try {
      const balances: Array<{ asset: string; free: number; locked: number }> = [];

      if (rec.venue === 'binance') {
        const host = rec.testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
        const qs = `timestamp=${Date.now()}&recvWindow=5000`;
        const sig = createHmac('sha256', apiSecret).update(qs).digest('hex');
        const r = await fetch(`${host}/api/v3/account?${qs}&signature=${sig}`, {
          headers: { 'X-MBX-APIKEY': apiKey, Accept: 'application/json' },
          signal: ac.signal,
        });
        const j = (await r.json()) as {
          msg?: string;
          balances?: Array<{ asset: string; free: string; locked: string }>;
        };
        if (!r.ok) {
          res.status(200).json({ ok: false, error: j.msg || `Binance HTTP ${r.status}` });
          return;
        }
        (j.balances || []).forEach((b) => {
          const free = Number(b.free || 0);
          const locked = Number(b.locked || 0);
          if (free + locked > 0.00001) balances.push({ asset: b.asset, free, locked });
        });
      } else if (rec.venue === 'bybit') {
        const host = rec.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
        const ts = String(Date.now());
        const recv = '5000';
        const qs = 'accountType=UNIFIED';
        const signPayload = `${ts}${apiKey}${recv}${qs}`;
        const sig = createHmac('sha256', apiSecret).update(signPayload).digest('hex');
        const r = await fetch(`${host}/v5/account/wallet-balance?${qs}`, {
          headers: {
            'X-BAPI-API-KEY': apiKey,
            'X-BAPI-TIMESTAMP': ts,
            'X-BAPI-RECV-WINDOW': recv,
            'X-BAPI-SIGN': sig,
            Accept: 'application/json',
          },
          signal: ac.signal,
        });
        const j = (await r.json()) as {
          retCode?: number;
          retMsg?: string;
          result?: { list?: Array<{ coin?: Array<{ coin: string; walletBalance: string; locked: string }> }> };
        };
        if (!r.ok || j.retCode !== 0) {
          res.status(200).json({ ok: false, error: j.retMsg || `Bybit HTTP ${r.status}` });
          return;
        }
        (j.result?.list?.[0]?.coin || []).forEach((c) => {
          const free = Number(c.walletBalance || 0);
          const locked = Number(c.locked || 0);
          if (free + locked > 0.00001) balances.push({ asset: c.coin, free, locked });
        });
      } else if (rec.venue === 'oanda') {
        const host = rec.testnet ? 'https://api-fxpractice.oanda.com' : 'https://api-fxtrade.oanda.com';
        const r = await fetch(`${host}/v3/accounts/${encodeURIComponent(apiKey)}/summary`, {
          headers: { Authorization: `Bearer ${apiSecret}`, Accept: 'application/json' },
          signal: ac.signal,
        });
        const j = (await r.json()) as {
          errorMessage?: string;
          account?: { currency?: string; balance?: string; marginUsed?: string };
        };
        if (!r.ok || !j.account) {
          res.status(200).json({ ok: false, error: j.errorMessage || `OANDA HTTP ${r.status} (put Account ID in API Key & Token in Secret)` });
          return;
        }
        balances.push({
          asset: j.account.currency || 'USD',
          free: Number(j.account.balance || 0),
          locked: Number(j.account.marginUsed || 0),
        });
      } else if (rec.venue === 'hyperliquid') {
        // apiKey holds 0x user address for Hyperliquid clearinghouseState
        if (!/^0x[a-fA-F0-9]{40}$/.test(apiKey)) {
          res.status(200).json({ ok: false, error: 'Put your 0x Hyperliquid wallet address in API Key to read live equity.' });
          return;
        }
        const r = await fetch('https://api.hyperliquid.xyz/info', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ type: 'clearinghouseState', user: apiKey }),
          signal: ac.signal,
        });
        const j = (await r.json()) as {
          marginSummary?: { accountValue?: string; totalMarginUsed?: string };
        };
        if (r.ok && j.marginSummary) {
          balances.push({
            asset: 'USDC (Perp)',
            free: Number(j.marginSummary.accountValue || 0),
            locked: Number(j.marginSummary.totalMarginUsed || 0),
          });
        }
      } else {
        res.status(200).json({
          ok: true,
          balances: [],
          note: `${VENUE_META[rec.venue].label} encrypted in vault — use Testnet or Binance/Bybit/OANDA/Hyperliquid for live balance sync.`,
        });
        return;
      }

      res.status(200).json({ ok: true, venue: rec.venue, testnet: rec.testnet, balances: balances.slice(0, 12) });
    } catch {
      res.status(200).json({ ok: false, error: `${VENUE_META[rec.venue].label} balance request timed out.` });
    } finally {
      clearTimeout(timer);
    }
  };

  // Disk-persisted order idempotency ledger via ahraxhyReliabilityCore.ts (#6, #17)

  interface BinanceSymbolFilterSpec {
    symbol: string;
    tickSize: number;
    stepSize: number;
    minQty: number;
    minNotional: number;
    fetchedAt: number;
    source: string;
  }

  const binanceFilterCache = new Map<string, BinanceSymbolFilterSpec>();

  function stepDecimals(step: number): number {
    if (!Number.isFinite(step) || step <= 0 || step >= 1) return 0;
    const s = step.toFixed(10).replace(/0+$/, '');
    const idx = s.indexOf('.');
    return idx === -1 ? 0 : s.length - idx - 1;
  }

  function quantizeToStep(value: number, step: number, mode: 'floor' | 'round' = 'floor'): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    if (!Number.isFinite(step) || step <= 0) return value;
    const inv = 1 / step;
    const q = mode === 'round' ? Math.round(value * inv) / inv : Math.floor(value * inv + 1e-12) / inv;
    return Number(q.toFixed(stepDecimals(step)));
  }

  async function fetchBinanceSymbolFilters(host: string, binSym: string): Promise<BinanceSymbolFilterSpec> {
    const cacheKey = `${host}:${binSym}`;
    const cached = binanceFilterCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 3_600_000) {
      return cached;
    }
    const fallback: BinanceSymbolFilterSpec = {
      symbol: binSym,
      tickSize: binSym.startsWith('BTC') || binSym.startsWith('ETH') ? 0.01 : 0.0001,
      stepSize: binSym.startsWith('BTC') ? 0.00001 : binSym.startsWith('ETH') ? 0.0001 : 0.01,
      minQty: binSym.startsWith('BTC') ? 0.00001 : 0.001,
      minNotional: 10,
      fetchedAt: Date.now(),
      source: 'fallback_default',
    };
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 3500);
    try {
      const r = await fetch(`${host}/api/v3/exchangeInfo?symbol=${encodeURIComponent(binSym)}`, {
        headers: { Accept: 'application/json' },
        signal: ac.signal,
      });
      if (!r.ok) return fallback;
      const j = (await r.json()) as {
        symbols?: Array<{
          symbol?: string;
          filters?: Array<{
            filterType?: string;
            tickSize?: string;
            stepSize?: string;
            minQty?: string;
            minNotional?: string;
          }>;
        }>;
      };
      const symObj = j.symbols?.[0];
      if (!symObj || !Array.isArray(symObj.filters)) return fallback;
      let tickSize = fallback.tickSize;
      let stepSize = fallback.stepSize;
      let minQty = fallback.minQty;
      let minNotional = fallback.minNotional;
      for (const f of symObj.filters) {
        if (f.filterType === 'PRICE_FILTER' && Number(f.tickSize) > 0) tickSize = Number(f.tickSize);
        if (f.filterType === 'LOT_SIZE') {
          if (Number(f.stepSize) > 0) stepSize = Number(f.stepSize);
          if (Number(f.minQty) > 0) minQty = Number(f.minQty);
        }
        if ((f.filterType === 'NOTIONAL' || f.filterType === 'MIN_NOTIONAL') && Number(f.minNotional) > 0) {
          minNotional = Number(f.minNotional);
        }
      }
      const spec: BinanceSymbolFilterSpec = {
        symbol: binSym,
        tickSize,
        stepSize,
        minQty,
        minNotional,
        fetchedAt: Date.now(),
        source: `${host}/api/v3/exchangeInfo`,
      };
      binanceFilterCache.set(cacheKey, spec);
      return spec;
    } catch {
      return fallback;
    } finally {
      clearTimeout(t);
    }
  }

  async function executeSignedConnectorOrder(
    rec: PersistedConnector,
    params: {
      symbol: string;
      side: 'buy' | 'sell';
      notionalUsd: number;
      stopLossPrice?: number;
      takeProfitPrice?: number;
      expectedPrice?: number;
      maxSlippagePct?: number;
      postOnly?: boolean;
    }
  ): Promise<{
    ok: boolean;
    venue: ConnectorVenueId;
    symbol: string;
    side: 'buy' | 'sell';
    mode: 'testnet' | 'live';
    orderId?: string;
    executedPrice?: number;
    bracketAttached?: boolean;
    statusNote: string;
    error?: string;
  }> {
    const cleanSymbol = String(params.symbol || '').toUpperCase().replace(/[^A-Z0-9/_-]/g, '').slice(0, 16);
    const side = params.side === 'sell' ? 'sell' : 'buy';
    const notionalUsd = Math.max(5, Math.min(50000, Number(params.notionalUsd) || 10));
    const apiKey = decryptBotSecret(rec.encryptedApiKey);
    const apiSecret = decryptBotSecret(rec.encryptedApiSecret);
    if (!apiKey || !apiSecret) {
      return {
        ok: false,
        venue: rec.venue,
        symbol: cleanSymbol,
        side,
        mode: rec.testnet ? 'testnet' : 'live',
        statusNote: 'Vault decryption failed — please re-save connector.',
        error: 'Vault decryption failed — please re-save connector.',
      };
    }

    // Max Slippage Guard against live WebSocket stream before sending any order
    const wsQuote = realtimeMarketStream.getQuote(cleanSymbol);
    const maxSlipPct = Math.max(0.1, Math.min(0.5, Number(params.maxSlippagePct) || 0.35));
    if (params.expectedPrice && params.expectedPrice > 0 && wsQuote && wsQuote.mid > 0) {
      const slipPct = (Math.abs(wsQuote.mid - params.expectedPrice) / params.expectedPrice) * 100;
      if (slipPct > maxSlipPct) {
        const msg = `Max Slippage Guard Blocked Order: live mark moved ${slipPct.toFixed(3)}% > ${maxSlipPct.toFixed(2)}% limit.`;
        return {
          ok: false,
          venue: rec.venue,
          symbol: cleanSymbol,
          side,
          mode: rec.testnet ? 'testnet' : 'live',
          statusNote: msg,
          error: msg,
        };
      }
    }

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 5500);
    try {
      if (rec.venue === 'binance') {
        const host = rec.testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
        const pairCode = cleanSymbol.replace(/[^A-Z0-9]/g, '');
        const binSym = pairCode.endsWith('USDT') || pairCode.endsWith('USDC') ? pairCode : `${pairCode}USDT`;
        // Query live Binance exchangeInfo filters (tickSize, stepSize, minQty, minNotional) BEFORE submitting
        const filters = await fetchBinanceSymbolFilters(host, binSym);
        if (filters.source === 'fallback_default' && !rec.testnet) {
          const msg = `Binance exchangeInfo unreachable for ${binSym} — refusing LIVE order with guessed tickSize/stepSize filters (#14 safety guard).`;
          return {
            ok: false,
            venue: rec.venue,
            symbol: binSym,
            side,
            mode: 'live',
            statusNote: msg,
            error: msg,
          };
        }
        if (notionalUsd < filters.minNotional) {
          const msg = `MIN_NOTIONAL Guard: $${notionalUsd.toFixed(2)} is below ${binSym} minimum notional ($${filters.minNotional}).`;
          return {
            ok: false,
            venue: rec.venue,
            symbol: binSym,
            side,
            mode: rec.testnet ? 'testnet' : 'live',
            statusNote: msg,
            error: msg,
          };
        }
        const priceDec = stepDecimals(filters.tickSize);
        const qtyDec = stepDecimals(filters.stepSize);

        // Use Post-Only LIMIT_MAKER quantized to tickSize/stepSize when requested and live quote available
        let qs = `symbol=${encodeURIComponent(binSym)}&side=${side.toUpperCase()}&type=MARKET&quoteOrderQty=${notionalUsd.toFixed(2)}&timestamp=${Date.now()}&recvWindow=5000`;
        if (params.postOnly && wsQuote && wsQuote.bid > 0 && wsQuote.ask > 0) {
          const limitPrice = quantizeToStep(side === 'buy' ? wsQuote.bid : wsQuote.ask, filters.tickSize, 'round');
          const qty = quantizeToStep(notionalUsd / limitPrice, filters.stepSize, 'floor');
          if (qty < filters.minQty || qty * limitPrice < filters.minNotional) {
            const msg = `LOT_SIZE / MIN_NOTIONAL Guard: quantized qty ${qty} below minQty ${filters.minQty} or minNotional $${filters.minNotional}.`;
            return {
              ok: false,
              venue: rec.venue,
              symbol: binSym,
              side,
              mode: rec.testnet ? 'testnet' : 'live',
              statusNote: msg,
              error: msg,
            };
          }
          qs = `symbol=${encodeURIComponent(binSym)}&side=${side.toUpperCase()}&type=LIMIT_MAKER&quantity=${qty.toFixed(qtyDec)}&price=${limitPrice.toFixed(priceDec)}&timestamp=${Date.now()}&recvWindow=5000`;
        }
        const sig = createHmac('sha256', apiSecret).update(qs).digest('hex');
        const r = await fetch(`${host}/api/v3/order?${qs}&signature=${sig}`, {
          method: 'POST',
          headers: { 'X-MBX-APIKEY': apiKey, Accept: 'application/json' },
          signal: ac.signal,
        });
        const j = (await r.json()) as {
          orderId?: number;
          status?: string;
          executedQty?: string;
          msg?: string;
          fills?: Array<{ price?: string }>;
        };
        if (!r.ok || !j.orderId) {
          return {
            ok: false,
            venue: rec.venue,
            symbol: binSym,
            side,
            mode: rec.testnet ? 'testnet' : 'live',
            statusNote: j.msg || `Binance rejected order (HTTP ${r.status})`,
            error: j.msg || `Binance rejected order (HTTP ${r.status})`,
          };
        }
        // Attach modern Binance /api/v3/orderList/oco (with legacy fallback) quantized strictly to tickSize & stepSize (#14)
        let bracketAttached = false;
        const fillQty = quantizeToStep(Number(j.executedQty || 0), filters.stepSize, 'floor');
        if (fillQty >= filters.minQty && params.stopLossPrice && params.takeProfitPrice) {
          const exitSide = side === 'buy' ? 'SELL' : 'BUY';
          const qTp = quantizeToStep(params.takeProfitPrice, filters.tickSize, 'round');
          const qSl = quantizeToStep(params.stopLossPrice, filters.tickSize, 'round');
          const qSlLimit = quantizeToStep(
            params.stopLossPrice * (exitSide === 'SELL' ? 0.998 : 1.002),
            filters.tickSize,
            'round'
          );
          const modernOcoQs =
            exitSide === 'SELL'
              ? `symbol=${encodeURIComponent(binSym)}&side=SELL&quantity=${fillQty.toFixed(qtyDec)}&aboveType=LIMIT_MAKER&abovePrice=${qTp.toFixed(priceDec)}&belowType=STOP_LOSS_LIMIT&belowStopPrice=${qSl.toFixed(priceDec)}&belowPrice=${qSlLimit.toFixed(priceDec)}&belowTimeInForce=GTC&timestamp=${Date.now()}&recvWindow=5000`
              : `symbol=${encodeURIComponent(binSym)}&side=BUY&quantity=${fillQty.toFixed(qtyDec)}&aboveType=STOP_LOSS_LIMIT&aboveStopPrice=${qSl.toFixed(priceDec)}&abovePrice=${qSlLimit.toFixed(priceDec)}&aboveTimeInForce=GTC&belowType=LIMIT_MAKER&belowPrice=${qTp.toFixed(priceDec)}&timestamp=${Date.now()}&recvWindow=5000`;
          const modernSig = createHmac('sha256', apiSecret).update(modernOcoQs).digest('hex');
          let ocoRes = await fetch(`${host}/api/v3/orderList/oco?${modernOcoQs}&signature=${modernSig}`, {
            method: 'POST',
            headers: { 'X-MBX-APIKEY': apiKey, Accept: 'application/json' },
            signal: ac.signal,
          }).catch(() => null);
          if (!ocoRes?.ok) {
            const legacyOcoQs = `symbol=${encodeURIComponent(binSym)}&side=${exitSide}&quantity=${fillQty.toFixed(qtyDec)}&price=${qTp.toFixed(priceDec)}&stopPrice=${qSl.toFixed(priceDec)}&stopLimitPrice=${qSlLimit.toFixed(priceDec)}&stopLimitTimeInForce=GTC&timestamp=${Date.now()}&recvWindow=5000`;
            const legacySig = createHmac('sha256', apiSecret).update(legacyOcoQs).digest('hex');
            ocoRes = await fetch(`${host}/api/v3/order/oco?${legacyOcoQs}&signature=${legacySig}`, {
              method: 'POST',
              headers: { 'X-MBX-APIKEY': apiKey, Accept: 'application/json' },
              signal: ac.signal,
            }).catch(() => null);
          }
          bracketAttached = Boolean(ocoRes?.ok);
        }
        return {
          ok: true,
          venue: rec.venue,
          symbol: binSym,
          side,
          mode: rec.testnet ? 'testnet' : 'live',
          orderId: String(j.orderId),
          executedPrice: Number(j.fills?.[0]?.price || 0) || undefined,
          bracketAttached,
          statusNote: `Binance ${rec.testnet ? 'TESTNET' : 'LIVE'} Order #${j.orderId} (${j.status || 'FILLED'})${bracketAttached ? ' · Native OCO SL/TP Armed' : ''}`,
        };
      }

      if (rec.venue === 'bybit') {
        const host = rec.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
        const pairCode = cleanSymbol.replace(/[^A-Z0-9]/g, '');
        const bySym = pairCode.endsWith('USDT') || pairCode.endsWith('USDC') ? pairCode : `${pairCode}USDT`;
        const payload: Record<string, unknown> = {
          category: 'spot',
          symbol: bySym,
          side: side === 'buy' ? 'Buy' : 'Sell',
          orderType: params.postOnly && wsQuote ? 'Limit' : 'Market',
          qty: params.postOnly && wsQuote ? (notionalUsd / wsQuote.mid).toFixed(5) : notionalUsd.toFixed(2),
          ...(params.postOnly && wsQuote
            ? { price: (side === 'buy' ? wsQuote.bid : wsQuote.ask).toFixed(2), timeInForce: 'PostOnly' }
            : { marketUnit: 'quoteCoin' }),
          ...(params.stopLossPrice ? { stopLoss: String(params.stopLossPrice) } : {}),
          ...(params.takeProfitPrice ? { takeProfit: String(params.takeProfitPrice) } : {}),
        };
        const rawBody = JSON.stringify(payload);
        const ts = String(Date.now());
        const recv = '5000';
        const sig = createHmac('sha256', apiSecret).update(`${ts}${apiKey}${recv}${rawBody}`).digest('hex');
        const r = await fetch(`${host}/v5/order/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-BAPI-API-KEY': apiKey,
            'X-BAPI-TIMESTAMP': ts,
            'X-BAPI-RECV-WINDOW': recv,
            'X-BAPI-SIGN': sig,
          },
          body: rawBody,
          signal: ac.signal,
        });
        const j = (await r.json()) as { retCode?: number; retMsg?: string; result?: { orderId?: string } };
        if (!r.ok || j.retCode !== 0) {
          return {
            ok: false,
            venue: rec.venue,
            symbol: bySym,
            side,
            mode: rec.testnet ? 'testnet' : 'live',
            statusNote: j.retMsg || `Bybit order error (HTTP ${r.status})`,
            error: j.retMsg || `Bybit order error (HTTP ${r.status})`,
          };
        }
        const bracketAttached = Boolean(params.stopLossPrice || params.takeProfitPrice);
        return {
          ok: true,
          venue: rec.venue,
          symbol: bySym,
          side,
          mode: rec.testnet ? 'testnet' : 'live',
          orderId: j.result?.orderId || 'BYBIT_OK',
          bracketAttached,
          statusNote: `Bybit ${rec.testnet ? 'TESTNET' : 'LIVE'} Order #${j.result?.orderId || 'OK'}${bracketAttached ? ' · Native SL/TP Attached' : ''}`,
        };
      }

      if (rec.venue === 'oanda') {
        const host = rec.testnet ? 'https://api-fxpractice.oanda.com' : 'https://api-fxtrade.oanda.com';
        const instrument = cleanSymbol.includes('_')
          ? cleanSymbol
          : cleanSymbol.includes('/')
          ? cleanSymbol.replace('/', '_')
          : `${cleanSymbol.slice(0, 3)}_${cleanSymbol.slice(3, 6)}`;
        const units = Math.max(10, Math.round(notionalUsd * 10)) * (side === 'buy' ? 1 : -1);
        const orderObj: Record<string, unknown> = {
          units: String(units),
          instrument,
          timeInForce: 'FOK',
          type: 'MARKET',
          positionFill: 'DEFAULT',
          ...(params.stopLossPrice ? { stopLossOnFill: { price: String(params.stopLossPrice) } } : {}),
          ...(params.takeProfitPrice ? { takeProfitOnFill: { price: String(params.takeProfitPrice) } } : {}),
        };
        const r = await fetch(`${host}/v3/accounts/${encodeURIComponent(apiKey)}/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiSecret}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ order: orderObj }),
          signal: ac.signal,
        });
        const j = (await r.json()) as {
          errorMessage?: string;
          orderFillTransaction?: { id?: string; price?: string };
        };
        if (!r.ok || !j.orderFillTransaction) {
          return {
            ok: false,
            venue: rec.venue,
            symbol: instrument,
            side,
            mode: rec.testnet ? 'testnet' : 'live',
            statusNote: j.errorMessage || `OANDA rejected order (HTTP ${r.status})`,
            error: j.errorMessage || `OANDA rejected order (HTTP ${r.status})`,
          };
        }
        const bracketAttached = Boolean(params.stopLossPrice || params.takeProfitPrice);
        return {
          ok: true,
          venue: rec.venue,
          symbol: instrument,
          side,
          mode: rec.testnet ? 'testnet' : 'live',
          orderId: j.orderFillTransaction.id,
          executedPrice: Number(j.orderFillTransaction.price || 0) || undefined,
          bracketAttached,
          statusNote: `OANDA ${rec.testnet ? 'PRACTICE' : 'LIVE'} Fill #${j.orderFillTransaction.id} @ ${j.orderFillTransaction.price}${bracketAttached ? ' · Native Bracket SL/TP' : ''}`,
        };
      }

      return {
        ok: false,
        venue: rec.venue,
        symbol: cleanSymbol,
        side,
        mode: rec.testnet ? 'testnet' : 'live',
        statusNote: `Direct signed execution currently supports Binance, Bybit & OANDA. ${VENUE_META[rec.venue].label} stays in encrypted monitor mode.`,
        error: 'Direct signed order dispatch supports Binance, Bybit, and OANDA.',
      };
    } catch {
      return {
        ok: false,
        venue: rec.venue,
        symbol: cleanSymbol,
        side,
        mode: rec.testnet ? 'testnet' : 'live',
        statusNote: `${VENUE_META[rec.venue].label} execution timed out.`,
        error: `${VENUE_META[rec.venue].label} execution timed out.`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const handleConnectorExecute: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const b = (req.body || {}) as {
      id?: string;
      symbol?: string;
      side?: 'buy' | 'sell';
      notionalUsd?: number;
      stopLossPrice?: number;
      takeProfitPrice?: number;
      expectedPrice?: number;
      maxSlippagePct?: number;
      postOnly?: boolean;
      idempotencyKey?: string;
    };
    const idemKey = String(req.headers['x-idempotency-key'] || b.idempotencyKey || '').trim();
    if (idemKey) {
      const scopedKey = `suite:${session.sub}:${idemKey}`;
      const existing = getPersistedIdempotentOrder(scopedKey);
      if (existing.hit && existing.result && typeof existing.result === 'object') {
        res.status(200).json({ ...(existing.result as Record<string, unknown>), deduplicated: true });
        return;
      }
    }
    const side = b.side === 'sell' ? 'sell' : 'buy';
    const notionalUsd = Number(b.notionalUsd);
    const cleanSymbol = String(b.symbol || '').toUpperCase().replace(/[^A-Z0-9/_-]/g, '').slice(0, 16);
    if (!cleanSymbol || !Number.isFinite(notionalUsd) || notionalUsd < 5 || notionalUsd > 50000) {
      res.status(400).json({ ok: false, error: 'Provide a valid symbol and notional amount ($5 – $50,000).' });
      return;
    }

    const store = readSuiteStore();
    const rec = (store.connectorsBySub[session.sub] || []).find((x) => x.id === String(b.id || ''));
    if (!rec) {
      res.status(404).json({ ok: false, error: 'Connector not found.' });
      return;
    }
    const execResult = await executeSignedConnectorOrder(rec, {
      symbol: cleanSymbol,
      side,
      notionalUsd,
      stopLossPrice: Number(b.stopLossPrice) || undefined,
      takeProfitPrice: Number(b.takeProfitPrice) || undefined,
      expectedPrice: Number(b.expectedPrice) || undefined,
      maxSlippagePct: Number(b.maxSlippagePct) || undefined,
      postOnly: Boolean(b.postOnly),
    });
    if (idemKey) {
      recordPersistedIdempotentOrder({
        rawKey: `suite:${session.sub}:${idemKey}`,
        venue: rec.venue,
        symbol: cleanSymbol,
        result: execResult,
      });
    }
    res.status(200).json(execResult);
  };

  const handleConnectorPreflightOco: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    const b = (req.body || {}) as {
      symbol?: string;
      side?: string;
      notionalUsd?: number;
      stopLossPrice?: number;
      takeProfitPrice?: number;
      testnet?: boolean;
    };
    const cleanSymbol = String(b.symbol || 'BTCUSDT').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    const binSym = cleanSymbol.endsWith('USDT') || cleanSymbol.endsWith('USDC') ? cleanSymbol : `${cleanSymbol}USDT`;
    const side = String(b.side || 'buy').toLowerCase() === 'sell' ? 'sell' : 'buy';
    const testnet = b.testnet !== false;
    const host = testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
    const notionalUsd = Math.max(1, Math.min(100000, Number(b.notionalUsd) || 15));
    const filters = await fetchBinanceSymbolFilters(host, binSym);
    const wsQuote = realtimeMarketStream.getQuote(binSym);
    const refPrice = wsQuote?.mid && wsQuote.mid > 0 ? wsQuote.mid : Number(b.takeProfitPrice || 0) || 100;
    const priceDec = stepDecimals(filters.tickSize);
    const qtyDec = stepDecimals(filters.stepSize);
    const limitPrice = quantizeToStep(side === 'buy' ? wsQuote?.bid || refPrice : wsQuote?.ask || refPrice, filters.tickSize, 'round');
    const quantity = quantizeToStep(notionalUsd / Math.max(limitPrice, 1e-8), filters.stepSize, 'floor');
    const rawTp = Number(b.takeProfitPrice) || (side === 'buy' ? limitPrice * 1.03 : limitPrice * 0.97);
    const rawSl = Number(b.stopLossPrice) || (side === 'buy' ? limitPrice * 0.985 : limitPrice * 1.015);
    const exitSide = side === 'buy' ? 'SELL' : 'BUY';
    const takeProfitPrice = quantizeToStep(rawTp, filters.tickSize, 'round');
    const stopPrice = quantizeToStep(rawSl, filters.tickSize, 'round');
    const stopLimitPrice = quantizeToStep(rawSl * (exitSide === 'SELL' ? 0.998 : 1.002), filters.tickSize, 'round');
    const effectiveNotional = Number((quantity * limitPrice).toFixed(4));
    const checks = {
      passesMinNotional: effectiveNotional >= filters.minNotional,
      passesMinQty: quantity >= filters.minQty,
      passesTickAlignment: true,
      ocoDirectionValid:
        exitSide === 'SELL'
          ? takeProfitPrice > limitPrice && stopPrice < limitPrice && stopLimitPrice <= stopPrice
          : takeProfitPrice < limitPrice && stopPrice > limitPrice && stopLimitPrice >= stopPrice,
    };
    const allPassed = Object.values(checks).every(Boolean);
    res.status(200).json({
      ok: true,
      readyForExchange: allPassed,
      venue: 'binance',
      mode: testnet ? 'testnet' : 'live',
      symbol: binSym,
      filters,
      quantizedOrder: {
        entrySide: side.toUpperCase(),
        exitSide,
        limitPrice: limitPrice.toFixed(priceDec),
        quantity: quantity.toFixed(qtyDec),
        effectiveNotionalUsd: effectiveNotional,
        takeProfitPrice: takeProfitPrice.toFixed(priceDec),
        stopPrice: stopPrice.toFixed(priceDec),
        stopLimitPrice: stopLimitPrice.toFixed(priceDec),
      },
      checks,
    });
  };

  app.get('/api/terminal/connectors', handleConnectorsList);
  app.get('/api/bot/connectors', handleConnectorsList);
  app.post('/api/terminal/connectors/save', handleConnectorSave);
  app.post('/api/bot/connectors/save', handleConnectorSave);
  app.post('/api/terminal/connectors/test', handleConnectorTest);
  app.post('/api/bot/connectors/test', handleConnectorTest);
  app.post('/api/terminal/connectors/balances', handleConnectorBalances);
  app.post('/api/bot/connectors/balances', handleConnectorBalances);
  app.post('/api/terminal/connectors/execute', handleConnectorExecute);
  app.post('/api/bot/connectors/execute', handleConnectorExecute);
  app.post('/api/terminal/connectors/preflight-oco', handleConnectorPreflightOco);
  app.post('/api/bot/connectors/preflight-oco', handleConnectorPreflightOco);
  app.delete('/api/terminal/connectors/:id', handleConnectorDelete);
  app.delete('/api/bot/connectors/:id', handleConnectorDelete);

  // -----------------------------------------------------------------------
  // PHASE 2: TRADINGVIEW WEBHOOK RECEIVER (PER-USER SIGNED SECRET)
  // -----------------------------------------------------------------------
  const ensureWebhookForSub = (store: InstitutionalSuiteStore, sub: string) => {
    let cfg = store.webhooksBySub[sub];
    let createdSecret: string | undefined;
    if (!cfg) {
      createdSecret = `tvsec_${randomBytes(18).toString('hex')}`;
      cfg = {
        hookId: `tvh_${randomBytes(8).toString('hex')}`,
        ownerSub: sub,
        secretHash: sha256Hex(createdSecret),
        secretMasked: maskKey(createdSecret),
        enabled: true,
        recentAlerts: [],
      };
      store.webhooksBySub[sub] = cfg;
      writeSuiteStore(store);
    }
    return { cfg, createdSecret };
  };

  const handleWebhookConfig: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const store = readSuiteStore();
    const { cfg, createdSecret } = ensureWebhookForSub(store, session.sub);
    const baseUrl = hooks.getAppBaseUrl(req);
    res.json({
      ok: true,
      webhook: {
        hookId: cfg.hookId,
        webhookUrl: `${baseUrl}/api/terminal/webhook/ingest/${cfg.hookId}`,
        secretMasked: cfg.secretMasked,
        ...(createdSecret ? { secretFull: createdSecret } : {}),
        enabled: cfg.enabled,
        recentAlerts: cfg.recentAlerts,
      },
    });
  };

  const handleWebhookRotate: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const store = readSuiteStore();
    const prev = store.webhooksBySub[session.sub];
    const newSecret = `tvsec_${randomBytes(18).toString('hex')}`;
    const cfg: PersistedWebhookConfig = {
      hookId: prev?.hookId || `tvh_${randomBytes(8).toString('hex')}`,
      ownerSub: session.sub,
      secretHash: sha256Hex(newSecret),
      secretMasked: maskKey(newSecret),
      enabled: true,
      recentAlerts: prev?.recentAlerts || [],
    };
    store.webhooksBySub[session.sub] = cfg;
    writeSuiteStore(store);
    const baseUrl = hooks.getAppBaseUrl(req);
    res.json({
      ok: true,
      webhook: {
        hookId: cfg.hookId,
        webhookUrl: `${baseUrl}/api/terminal/webhook/ingest/${cfg.hookId}`,
        secretMasked: cfg.secretMasked,
        secretFull: newSecret,
        enabled: cfg.enabled,
        recentAlerts: cfg.recentAlerts,
      },
    });
  };

  const handleWebhookIngest: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const hookId = String(req.params.hookId || '').trim();
    const store = readSuiteStore();
    const cfg = Object.values(store.webhooksBySub).find((w) => w.hookId === hookId);
    if (!cfg || !cfg.enabled) {
      res.status(404).json({ ok: false, error: 'TradingView webhook endpoint not found or disabled.' });
      return;
    }

    const body = (req.body || {}) as {
      secret?: string;
      symbol?: string;
      action?: string;
      price?: number;
      testFromOwner?: boolean;
    };

    // Allow HMAC-SHA256 signature (X-Ahraxhy-Signature), valid webhook secret, OR authenticated owner testing from the UI
    const ownerSession = hooks.verifyBotSessionToken(req);
    const isOwnerTest = Boolean(body.testFromOwner && ownerSession && ownerSession.sub === cfg.ownerSub);
    const headerSecret = typeof req.headers['x-webhook-secret'] === 'string' ? req.headers['x-webhook-secret'] : '';
    const hmacSig = typeof req.headers['x-ahraxhy-signature'] === 'string' ? req.headers['x-ahraxhy-signature'].trim() : '';
    const hmacSecretEnv = (process.env.AHRAXHY_WEBHOOK_HMAC_SECRET || '').trim();
    const canonicalPayload = JSON.stringify({
      symbol: body.symbol || '',
      action: body.action || '',
      price: body.price ?? null,
    });
    const hmacValid = Boolean(
      hmacSig &&
        hmacSecretEnv &&
        timingSafeHexEqual(
          hmacSig.replace(/^sha256=/i, ''),
          createHmac('sha256', hmacSecretEnv).update(canonicalPayload).digest('hex')
        )
    );
    const providedSecret = String(body.secret || headerSecret || '').trim();
    const secretValid = providedSecret ? timingSafeHexEqual(sha256Hex(providedSecret), cfg.secretHash) : false;

    if (!hmacValid && !secretValid && !isOwnerTest) {
      res.status(401).json({
        ok: false,
        error: 'Invalid TradingView webhook authentication. Provide valid X-Ahraxhy-Signature (HMAC-SHA256) or webhook secret.',
      });
      return;
    }

    const symbol = String(body.symbol || 'BTC/USDT').toUpperCase().replace(/[^A-Z0-9/_-]/g, '').slice(0, 18);
    const action = String(body.action || 'BUY').toUpperCase().slice(0, 16);
    const allowedActions = new Set(['BUY', 'SELL', 'STRONG_BUY', 'STRONG_SELL', 'CLOSE']);
    const validAction = allowedActions.has(action);
    const priceNum = Number(body.price);

    const alertRec = {
      id: `tva_${randomBytes(4).toString('hex')}`,
      receivedAt: Date.now(),
      symbol,
      action,
      price: Number.isFinite(priceNum) && priceNum > 0 ? priceNum : undefined,
      status: (validAction ? 'queued_paper' : 'rejected') as 'queued_paper' | 'rejected',
      note: validAction
        ? `${isOwnerTest ? 'Owner test alert' : 'TradingView Pine alert'} verified & routed to Ahraxhy execution queue.`
        : `Unsupported action "${action}". Use BUY, SELL, or CLOSE.`,
    };
    cfg.recentAlerts = [alertRec, ...cfg.recentAlerts].slice(0, 20);

    // Update any matching Cloud Fleet bot signal
    const fleet = store.fleetBySub[cfg.ownerSub] || [];
    fleet.forEach((f) => {
      if (f.active && f.symbol.replace('/', '').toUpperCase() === symbol.replace('/', '').toUpperCase()) {
        f.lastSignal = `TV_${action}`;
        if (alertRec.price) f.lastPrice = alertRec.price;
      }
    });

    writeSuiteStore(store);
    res.status(validAction ? 200 : 400).json({ ok: validAction, alert: alertRec, recentAlerts: cfg.recentAlerts });
  };

    // Pending un-dispatched TradingView alerts for client-side live/paper execution pickup
    const handleWebhookPending: express.RequestHandler = (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const session = requireSession(req, res);
      if (!session) return;
      const store = readSuiteStore();
      const cfg = store.webhooksBySub[session.sub];
      const pending = (cfg?.recentAlerts || []).filter(
        (a) => a.status !== 'rejected' && !a.dispatched && Date.now() - a.receivedAt < 10 * 60 * 1000
      );
      res.json({ ok: true, pending, alerts: pending });
    };

    const handleWebhookAck: express.RequestHandler = (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const session = requireSession(req, res);
      if (!session) return;
      const body = (req.body || {}) as { alertId?: string; id?: string; note?: string };
      const alertId = String(body.alertId || body.id || '');
      const execNote = String(body.note || '').slice(0, 140);
      const store = readSuiteStore();
      const cfg = store.webhooksBySub[session.sub];
      const item = cfg?.recentAlerts.find((a) => a.id === alertId);
      if (item) {
        item.dispatched = true;
        item.status = 'accepted';
        if (execNote) item.note = execNote;
        writeSuiteStore(store);
      }
      res.json({ ok: true, recentAlerts: cfg?.recentAlerts || [] });
    };

  app.get('/api/terminal/webhook/config', handleWebhookConfig);
  app.get('/api/bot/webhook/config', handleWebhookConfig);
  app.post('/api/terminal/webhook/rotate', handleWebhookRotate);
  app.post('/api/bot/webhook/rotate', handleWebhookRotate);
  app.post('/api/terminal/webhook/ingest/:hookId', handleWebhookIngest);
  app.post('/api/bot/webhook/ingest/:hookId', handleWebhookIngest);
  app.get('/api/terminal/webhook/pending', handleWebhookPending);
  app.get('/api/bot/webhook/pending', handleWebhookPending);
  app.post('/api/terminal/webhook/ack', handleWebhookAck);
  app.post('/api/bot/webhook/ack', handleWebhookAck);

  // -----------------------------------------------------------------------
  // PHASE 2: ERC-4337 NON-CUSTODIAL SCOPED SESSION KEY POLICIES
  // -----------------------------------------------------------------------
  const handleSessionKeysList: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const store = readSuiteStore();
    res.json({ ok: true, sessionKeys: store.sessionKeysBySub[session.sub] || [] });
  };

  const handleSessionKeyCreate: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const b = (req.body || {}) as {
      label?: string;
      chainId?: 'arbitrum' | 'polygon' | 'base' | 'ethereum';
      maxPerTradeUsd?: number;
      maxDailyUsd?: number;
      expiryHours?: number;
      allowedPairs?: string[];
    };
    const chainId =
      b.chainId === 'polygon' || b.chainId === 'base' || b.chainId === 'ethereum' ? b.chainId : 'arbitrum';
    const maxPerTradeUsd = Math.max(5, Math.min(25000, Number(b.maxPerTradeUsd) || 100));
    const maxDailyUsd = Math.max(maxPerTradeUsd, Math.min(100000, Number(b.maxDailyUsd) || 500));
    const expiryHours = Math.max(1, Math.min(720, Number(b.expiryHours) || 72));
    const allowedPairs = Array.isArray(b.allowedPairs)
      ? b.allowedPairs.map((p) => String(p).toUpperCase().slice(0, 14)).slice(0, 8)
      : ['EUR/USD', 'BTC/USDT', 'ETH/USDT'];

    // Generate ephemeral session public address only (master wallet private key NEVER touches server)
    const ephemeral = ethers.Wallet.createRandom();
    const policy: PersistedSessionKeyPolicy = {
      id: `sk4337_${randomBytes(4).toString('hex')}`,
      sessionPublicKey: ephemeral.address,
      label: String(b.label || `24/7 Scoped Key (${chainId.toUpperCase()})`).trim().slice(0, 44),
      chainId,
      maxPerTradeUsd,
      maxDailyUsd,
      spentTodayUsd: 0,
      allowedPairs,
      expiresAt: Date.now() + expiryHours * 3600_000,
      active: true,
      createdAt: Date.now(),
    };
    const store = readSuiteStore();
    const prev = store.sessionKeysBySub[session.sub] || [];
    store.sessionKeysBySub[session.sub] = [policy, ...prev].slice(0, 8);
    writeSuiteStore(store);
    res.json({ ok: true, policy, sessionKeys: store.sessionKeysBySub[session.sub] });
  };

  const handleSessionKeyRevoke: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const id = String((req.body as { id?: string })?.id || '');
    const store = readSuiteStore();
    const list = store.sessionKeysBySub[session.sub] || [];
    list.forEach((k) => {
      if (k.id === id) k.active = false;
    });
    writeSuiteStore(store);
    res.json({ ok: true, sessionKeys: list });
  };

  app.get('/api/terminal/session-keys', handleSessionKeysList);
  app.get('/api/bot/session-keys', handleSessionKeysList);
  app.post('/api/terminal/session-keys/create', handleSessionKeyCreate);
  app.post('/api/bot/session-keys/create', handleSessionKeyCreate);
  app.post('/api/terminal/session-keys/revoke', handleSessionKeyRevoke);
  app.post('/api/bot/session-keys/revoke', handleSessionKeyRevoke);

  // -----------------------------------------------------------------------
  // PHASE 3: NATURAL-LANGUAGE AI STRATEGY COPILOT (SWAHILI & ENGLISH -> AST)
  // -----------------------------------------------------------------------
  const handleCopilotStrategy: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    const promptText = String((req.body as { prompt?: string })?.prompt || '').trim();
    if (promptText.length < 6 || promptText.length > 600) {
      res.status(400).json({ ok: false, error: 'Describe your trading rule in 6 to 600 characters.' });
      return;
    }

    const ai = hooks.getGeminiClient();
    if (!ai) {
      res.json({ ok: true, engine: 'deterministic_parser', strategy: deterministicFallbackCopilot(promptText) });
      return;
    }

    try {
      const sysPrompt = `You are an institutional quant strategy compiler. Convert the user's trading idea (Swahili or English) into a STRICT JSON CustomStrategySpec object with NO markdown fences.
Allowed indicators ONLY: RSI14, ADX14, CHOP14, MACD_HIST, BB_PCTB, ATR_PCT, EMA_TREND (1=bullish alignment, -1=bearish alignment), PRICE_VS_VWAP (% distance).
Allowed comparators ONLY: ">", "<", ">=", "<=".
Return JSON matching:
{
  "name": "short title",
  "description": "1 sentence explanation",
  "style": "trend" | "mean_reversion" | "breakout",
  "combinator": "AND" | "OR",
  "buyRules": [{"indicator":"RSI14","comparator":"<=","value":32}],
  "sellRules": [{"indicator":"RSI14","comparator":">=","value":68}],
  "stopLossPct": 1.2,
  "takeProfitPct": 3.5,
  "riskPerTradePct": 1.5
}`;
      const timeoutPromise = new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error('COPILOT_TIMEOUT')), 9000)
      );
      const response = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: `User Strategy Request: ${promptText}`,
          config: { systemInstruction: sysPrompt, responseMimeType: 'application/json' },
        }),
        timeoutPromise,
      ]);
      const rawText = (response.text || '').replace(/```json|```/gi, '').trim();
      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const buyRules = sanitizeRules(parsed.buyRules);
      const sellRules = sanitizeRules(parsed.sellRules);
      if (buyRules.length === 0) {
        throw new Error('EMPTY_RULES');
      }
      const strategy: PersistedCustomStrategy = {
        id: `copilot_${randomBytes(4).toString('hex')}`,
        name: String(parsed.name || 'AI Compiled Strategy').slice(0, 56),
        description: String(parsed.description || promptText).slice(0, 180),
        style:
          parsed.style === 'mean_reversion' || parsed.style === 'breakout' ? parsed.style : 'trend',
        combinator: parsed.combinator === 'OR' ? 'OR' : 'AND',
        buyRules,
        sellRules:
          sellRules.length > 0
            ? sellRules
            : [{ id: 'cp_s_auto', indicator: 'RSI14', comparator: '>=', value: 70 }],
        stopLossPct: Math.max(0.4, Math.min(5, Number(parsed.stopLossPct) || 1.25)),
        takeProfitPct: Math.max(1.0, Math.min(20, Number(parsed.takeProfitPct) || 3.5)),
        riskPerTradePct: Math.max(0.25, Math.min(4, Number(parsed.riskPerTradePct) || 1.25)),
        source: 'ai_copilot',
      };
      res.json({ ok: true, engine: 'gemini_ai', strategy });
    } catch {
      res.json({ ok: true, engine: 'deterministic_fallback', strategy: deterministicFallbackCopilot(promptText) });
    }
  };
  app.post('/api/terminal/copilot-strategy', handleCopilotStrategy);
  app.post('/api/bot/copilot-strategy', handleCopilotStrategy);

  // -----------------------------------------------------------------------
  // PHASE 3: VERIFIED STRATEGY MARKETPLACE (LIST / PUBLISH / CLONE)
  // -----------------------------------------------------------------------
  const normalizeMarketplaceStrategy = (s: PersistedMarketplaceStrategy): PersistedMarketplaceStrategy => {
    // Reconcile any legacy persisted strategy whose description explicitly logged Sharpe 0 / OOS +0%
    // while an older fallback wrote placeholder 1.65 / 58%.
    const desc = String(s.spec?.description || '');
    const mSharpe = /Sharpe\s+(-?\d+(?:\.\d+)?)/i.exec(desc);
    if (mSharpe) {
      const loggedSharpe = Number(mSharpe[1]);
      if (Number.isFinite(loggedSharpe) && Math.abs(loggedSharpe - s.sharpeRatio) > 0.05) {
        return {
          ...s,
          sharpeRatio: Number(loggedSharpe.toFixed(2)),
          winRatePct: loggedSharpe === 0 && s.winRatePct === 58 ? 0 : s.winRatePct,
          maxDrawdownPct: loggedSharpe === 0 && s.maxDrawdownPct === 6.2 ? 0 : s.maxDrawdownPct,
          verified: loggedSharpe > 0,
        };
      }
    }
    return s;
  };

  const handleMarketplaceList: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    const store = readSuiteStore();
    const cleaned = store.communityStrategies.map(normalizeMarketplaceStrategy);
    res.json({ ok: true, communityStrategies: cleaned });
  };

  const handleMarketplacePublish: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = requireSession(req, res);
    if (!session) return;
    const b = (req.body || {}) as {
      author?: string;
      sharpeRatio?: number;
      winRatePct?: number;
      maxDrawdownPct?: number;
      bestRegime?: string;
      spec?: Record<string, unknown>;
    };
    const rawSpec = b.spec || {};
    const buyRules = sanitizeRules(rawSpec.buyRules);
    const sellRules = sanitizeRules(rawSpec.sellRules);
    if (buyRules.length === 0) {
      res.status(400).json({ ok: false, error: 'Add at least 1 Buy condition before publishing.' });
      return;
    }
    // Preserve true 0 values strictly (never replace 0 with synthetic 1.65 / 58% defaults)
    const rawSharpe = Number(b.sharpeRatio);
    const rawWinRate = Number(b.winRatePct);
    const rawMaxDd = Number(b.maxDrawdownPct);
    const sharpeRatio = Number.isFinite(rawSharpe) ? Number(Math.max(-3, Math.min(6, rawSharpe)).toFixed(2)) : 0;
    const winRatePct = Number.isFinite(rawWinRate) ? Number(Math.max(0, Math.min(100, rawWinRate)).toFixed(1)) : 0;
    const maxDrawdownPct = Number.isFinite(rawMaxDd) ? Number(Math.max(0, Math.min(100, rawMaxDd)).toFixed(1)) : 0;

    const item: PersistedMarketplaceStrategy = {
      id: `mkt_${randomBytes(4).toString('hex')}`,
      author: String(b.author || `Trader ${session.sub.slice(-6)}`).trim().slice(0, 32),
      verified: sharpeRatio > 0 && winRatePct > 0,
      clonesCount: 1,
      sharpeRatio,
      winRatePct,
      maxDrawdownPct,
      bestRegime: String(b.bestRegime || 'ALL REGIMES').slice(0, 28),
      spec: {
        id: `spec_${randomBytes(4).toString('hex')}`,
        name: String(rawSpec.name || 'Community Quant Strategy').trim().slice(0, 56),
        description: String(rawSpec.description || 'Published verified strategy.').trim().slice(0, 180),
        style:
          rawSpec.style === 'mean_reversion' ||
          rawSpec.style === 'breakout' ||
          rawSpec.style === 'grid' ||
          rawSpec.style === 'dca'
            ? rawSpec.style
            : 'trend',
        combinator: rawSpec.combinator === 'OR' ? 'OR' : 'AND',
        buyRules,
        sellRules,
        stopLossPct: Math.max(0.4, Math.min(5, Number(rawSpec.stopLossPct) || 1.2)),
        takeProfitPct: Math.max(1.0, Math.min(20, Number(rawSpec.takeProfitPct) || 3.5)),
        riskPerTradePct: Math.max(0.25, Math.min(4, Number(rawSpec.riskPerTradePct) || 1.25)),
        source: 'marketplace',
      },
    };
    const store = readSuiteStore();
    store.communityStrategies = [item, ...store.communityStrategies.map(normalizeMarketplaceStrategy)].slice(0, 40);
    writeSuiteStore(store);
    res.json({ ok: true, item, communityStrategies: store.communityStrategies });
  };

  const handleMarketplaceClone: express.RequestHandler = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireSession(req, res)) return;
    const id = String((req.body as { id?: string })?.id || '');
    const store = readSuiteStore();
    const found = store.communityStrategies.find((s) => s.id === id);
    if (found) {
      found.clonesCount += 1;
      writeSuiteStore(store);
    }
    res.json({ ok: true, communityStrategies: store.communityStrategies });
  };

  app.get('/api/terminal/marketplace', handleMarketplaceList);
  app.get('/api/bot/marketplace', handleMarketplaceList);
  app.post('/api/terminal/marketplace/publish', handleMarketplacePublish);
  app.post('/api/bot/marketplace/publish', handleMarketplacePublish);
  app.post('/api/terminal/marketplace/clone', handleMarketplaceClone);
  app.post('/api/bot/marketplace/clone', handleMarketplaceClone);

  // -----------------------------------------------------------------------
  // REAL-TIME MULTI-PAIR LIVE MARK PRICES (FOREX + CRYPTO SIMULTANEOUSLY)
  // -----------------------------------------------------------------------
  const FOREX_CODES = new Set([
    'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD',
    'XAU', 'XAG', 'ZAR', 'TRY', 'MXN', 'SGD', 'HKD', 'SEK', 'NOK',
  ]);
  const STABLE_QUOTES = new Set(['USD', 'USDT', 'USDC', 'FDUSD', 'DAI', 'BUSD']);
  const liveMarkCache = new Map<string, { price: number; ts: number; staleDailyOnly?: boolean }>();

  async function fetchSingleLiveMark(pair: string, forLiveExecution = false): Promise<number | null> {
    // 0. Check real-time WebSocket stream first (sub-second latency, zero REST rate limit, #8)
    const wsTick = getWsLiveMarkPrice(pair.replace('/', ''), 10_000);
    if (wsTick && wsTick.price > 0) {
      return wsTick.price;
    }
    const rtQuote = realtimeMarketStream.getQuote(pair.replace('/', ''));
    if (rtQuote && rtQuote.mid > 0 && Date.now() - rtQuote.updatedAt < 10_000) {
      return rtQuote.mid;
    }

    const cached = liveMarkCache.get(pair);
    if (cached && Date.now() - cached.ts < 2000 && (!forLiveExecution || !cached.staleDailyOnly)) {
      return cached.price;
    }

    const [base, quote] = pair.split('/');
    if (!base || !quote) return null;

    const isForexPair = FOREX_CODES.has(base) && FOREX_CODES.has(quote);

    const fetchWithTimeout = async (url: string, ms = 3200): Promise<Response> => {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), ms);
      try {
        return await fetch(url, {
          signal: ac.signal,
          headers: { Accept: 'application/json', 'User-Agent': 'SafeWallet/1.0' },
        });
      } finally {
        clearTimeout(t);
      }
    };

    let price: number | null = null;
    let staleDailyOnly = false;

    if (isForexPair) {
      // 1. Swissquote institutional BBO real-time quote
      try {
        const sqUrl = `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${encodeURIComponent(base)}/${encodeURIComponent(quote)}`;
        const r = await fetchWithTimeout(sqUrl, 3000);
        if (r.ok) {
          const data = (await r.json()) as Array<{
            spreadProfilePrices?: Array<{ bid?: number; ask?: number }>;
          }>;
          const sp = data?.[0]?.spreadProfilePrices?.[0];
          if (sp && typeof sp.bid === 'number' && typeof sp.ask === 'number' && sp.bid > 0 && sp.ask > 0) {
            price = (sp.bid + sp.ask) / 2;
          }
        }
      } catch {
        // fallback below
      }

      // 2. Yahoo Finance FX chart fallback
      if (!price) {
        try {
          const ySym = base === 'XAU' ? 'GC=F' : base === 'XAG' ? 'SI=F' : `${base}${quote}=X`;
          const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=1m&range=1d`;
          const r = await fetchWithTimeout(yUrl, 3200);
          if (r.ok) {
            const j = (await r.json()) as {
              chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> };
            };
            const mp = j?.chart?.result?.[0]?.meta?.regularMarketPrice;
            if (typeof mp === 'number' && Number.isFinite(mp) && mp > 0) {
              price = mp;
            }
          }
        } catch {
          // fallback below
        }
      }

      // 3. Frankfurter ECB daily fallback — ONLY allowed for UI display, NEVER for live intraday execution (#20, #21)
      if (!price && !forLiveExecution && base !== 'XAU' && base !== 'XAG') {
        try {
          const fUrl = `https://api.frankfurter.app/latest?from=${encodeURIComponent(base)}&to=${encodeURIComponent(quote)}`;
          const r = await fetchWithTimeout(fUrl, 3000);
          if (r.ok) {
            const j = (await r.json()) as { rates?: Record<string, number> };
            const rate = j?.rates?.[quote];
            if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
              price = rate;
              staleDailyOnly = true;
            }
          }
        } catch {
          // ignore
        }
      }
    } else {
      // Crypto pair (e.g. ETH/USDC, BTC/USDT, SOL/USDT)
      const normalizedBase = base === 'WETH' ? 'ETH' : base === 'WBTC' ? 'BTC' : base === 'WBNB' ? 'BNB' : base === 'WMATIC' ? 'POL' : base;
      const binanceSymbols = Array.from(
        new Set([
          `${normalizedBase}${quote}`,
          STABLE_QUOTES.has(quote) ? `${normalizedBase}USDT` : `${normalizedBase}${quote}`,
          STABLE_QUOTES.has(quote) ? `${normalizedBase}USDC` : `${normalizedBase}${quote}`,
        ])
      );

      for (const sym of binanceSymbols) {
        if (price) break;
        for (const host of ['https://api.binance.com', 'https://api.binance.us']) {
          if (price) break;
          try {
            const r = await fetchWithTimeout(`${host}/api/v3/ticker/price?symbol=${encodeURIComponent(sym)}`, 2400);
            if (r.ok) {
              const j = (await r.json()) as { price?: string };
              const p = Number(j.price);
              if (Number.isFinite(p) && p > 0) {
                price = p;
              }
            }
          } catch {
            // try next host
          }
        }
      }

      // Coinbase Exchange spot fallback (never geo-blocked on cloud servers)
      if (!price && STABLE_QUOTES.has(quote)) {
        try {
          const cbUrl = `https://api.coinbase.com/v2/prices/${encodeURIComponent(normalizedBase)}-USD/spot`;
          const r = await fetchWithTimeout(cbUrl, 2800);
          if (r.ok) {
            const j = (await r.json()) as { data?: { amount?: string } };
            const p = Number(j?.data?.amount);
            if (Number.isFinite(p) && p > 0) {
              price = p;
            }
          }
        } catch {
          // ignore
        }
      }
    }

    if (price && Number.isFinite(price) && price > 0) {
      // Bound liveMarkCache to max 80 entries (#7)
      if (liveMarkCache.size >= 80) {
        const oldestKey = liveMarkCache.keys().next().value;
        if (oldestKey) liveMarkCache.delete(oldestKey);
      }
      liveMarkCache.set(pair, { price, ts: Date.now(), staleDailyOnly });
      return price;
    }
    return cached && (!forLiveExecution || !cached.staleDailyOnly) ? cached.price : null;
  }

  const handleLiveMarks: express.RequestHandler = async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawPairs = String(req.query.pairs || '');
    const list = Array.from(
      new Set(
        rawPairs
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter((s) => /^[A-Z0-9]{2,10}\/[A-Z0-9]{2,10}$/.test(s))
      )
    ).slice(0, 15);

    if (list.length === 0) {
      res.json({ ok: true, marks: {}, updatedAt: Date.now() });
      return;
    }

    const settled = await Promise.allSettled(
      list.map(async (pair) => {
        const price = await fetchSingleLiveMark(pair);
        return { pair, price };
      })
    );

    const marks: Record<string, number> = {};
    settled.forEach((s) => {
      if (s.status === 'fulfilled' && typeof s.value.price === 'number' && s.value.price > 0) {
        marks[s.value.pair] = s.value.price;
      }
    });

    res.json({ ok: true, marks, updatedAt: Date.now() });
  };

  app.get('/api/terminal/live-marks', handleLiveMarks);
  app.get('/api/bot/live-marks', handleLiveMarks);

  // PHASE 4 & 6: REAL 24/7 MULTI-PAIR CLOUD FLEET LIVE MARK-TO-MARKET + SIGNED CEX/OANDA ROUTING LOOP (60s)
  if (!fleetLoopStarted) {
    fleetLoopStarted = true;
    const fleetTimer = setInterval(async () => {
      try {
        const store = readSuiteStore();
        const activeEntries: Array<{ ownerSub: string; bot: PersistedFleetBot }> = [];
        Object.entries(store.fleetBySub).forEach(([ownerSub, fleet]) => {
          fleet.forEach((bot) => {
            if (bot.active) activeEntries.push({ ownerSub, bot });
          });
        });
        if (activeEntries.length === 0) return;

        const uniqueSymbols = Array.from(
          new Set(activeEntries.map((e) => e.bot.symbol.toUpperCase()))
        ).slice(0, 15);
        const markEntries = await Promise.all(
          uniqueSymbols.map(async (sym) => [sym, await fetchSingleLiveMark(sym)] as const)
        );
        const markMap = new Map<string, number>();
        markEntries.forEach(([sym, px]) => {
          if (typeof px === 'number' && px > 0) markMap.set(sym, px);
        });

        let dirty = false;
        const now = Date.now();
        for (const { ownerSub, bot } of activeEntries) {
          bot.scansCompleted += 1;
          const livePx = markMap.get(bot.symbol.toUpperCase());
          let triggerSide: 'buy' | 'sell' | null = null;

          if (typeof livePx === 'number' && livePx > 0) {
            if (bot.lastPrice && bot.lastPrice > 0) {
              const pctMove = (livePx - bot.lastPrice) / bot.lastPrice;
              if (bot.strategyType === 'grid') {
                if (Math.abs(pctMove) >= 0.002) {
                  const gridCapture = Number((bot.allocatedUsd * 0.12 * Math.abs(pctMove) * 0.85).toFixed(2));
                  bot.pnlUsd = Number((bot.pnlUsd + gridCapture).toFixed(2));
                  bot.lastSignal = `GRID_FILL +$${gridCapture.toFixed(2)} @ ${livePx}`;
                  if (Math.abs(pctMove) >= 0.004) triggerSide = pctMove < 0 ? 'buy' : 'sell';
                } else {
                  bot.lastSignal = `GRID_LIVE @ ${livePx}`;
                }
              } else if (bot.strategyType === 'dca') {
                const dcaDelta = Number((bot.allocatedUsd * 0.35 * pctMove).toFixed(2));
                bot.pnlUsd = Number((bot.pnlUsd + dcaDelta).toFixed(2));
                if (pctMove <= -0.003) {
                  bot.lastSignal = `DCA_SAFETY_BUY @ ${livePx}`;
                  triggerSide = 'buy';
                } else if (pctMove >= 0.0045) {
                  bot.lastSignal = `DCA_TP_TRAIL @ ${livePx}`;
                  triggerSide = 'sell';
                } else {
                  bot.lastSignal = `DCA_HOLD @ ${livePx}`;
                }
              } else {
                const trendDelta = Number((bot.allocatedUsd * 0.5 * pctMove).toFixed(2));
                bot.pnlUsd = Number((bot.pnlUsd + trendDelta).toFixed(2));
                if (pctMove > 0.004) {
                  bot.lastSignal = `TREND_LONG @ ${livePx}`;
                  triggerSide = 'buy';
                } else if (pctMove < -0.004) {
                  bot.lastSignal = `TREND_SHORT @ ${livePx}`;
                  triggerSide = 'sell';
                } else {
                  bot.lastSignal = `TREND_SCAN @ ${livePx}`;
                }
              }
            } else {
              bot.lastSignal = `${bot.strategyType.toUpperCase()}_ANCHOR @ ${livePx}`;
            }
            bot.lastPrice = livePx;
          }

          // Optional 24/7 Cloud Live CEX/OANDA order routing (5-min cooldown per bot, max 25% of allocatedUsd capped at $2,500)
          if (
            triggerSide &&
            bot.liveExecute &&
            bot.connectorId &&
            now - (bot.lastLiveExecAt || 0) >= 300_000
          ) {
            const conn = (store.connectorsBySub[ownerSub] || []).find((c) => c.id === bot.connectorId);
            if (conn) {
              const sliceUsd = Math.max(10, Math.min(2500, Number((bot.allocatedUsd * 0.25).toFixed(2))));
              const execRes = await executeSignedConnectorOrder(conn, {
                symbol: bot.symbol,
                side: triggerSide,
                notionalUsd: sliceUsd,
              });
              bot.lastLiveExecAt = now;
              bot.lastExecNote = execRes.statusNote;
              if (execRes.ok) {
                bot.lastSignal = `LIVE_${triggerSide.toUpperCase()}_${conn.venue.toUpperCase()}`;
                const tgCfg = store.telegramTwoWayBySub[ownerSub];
                void sendTelegramReplyIfConfigured(
                  tgCfg,
                  `⚡ 24/7 Cloud Live Fill: ${bot.name} (${bot.symbol}) ${triggerSide.toUpperCase()} $${sliceUsd} — ${execRes.statusNote}`
                );
              }
            }
          }
          dirty = true;
        }

        if (dirty) writeSuiteStore(store);
      } catch {
        // silent background tick
      }
    }, 60_000);
    fleetTimer.unref();
  }
}
