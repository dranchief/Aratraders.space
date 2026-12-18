import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  scryptSync,
} from 'crypto';
import fs from 'fs';
import path from 'path';
import { verifyExchangeApiKeyNoWithdrawals } from './ahraxhyInstitutionalCore.ts';

// ============================================================================
// AHRAXHY QUANT AI — REAL LIVE BROKER, EXCHANGE, MT4/MT5 & NON-CUSTODIAL DEX ROUTER
// Security invariants:
//   - All broker/exchange API secrets encrypted with AES-256-GCM at rest.
//   - Raw secrets are NEVER returned to the frontend or logged.
//   - CEX API keys are pre-checked to verify Withdrawals are DISABLED.
//   - Non-custodial wallet private keys are NEVER sent to or stored on the server.
// ============================================================================

export type LiveConnectorVenue = 'oanda' | 'binance' | 'bybit';

export interface StoredLiveConnector {
  id: string;
  venue: LiveConnectorVenue;
  label: string;
  testnet: boolean;
  accountId?: string; // Used by OANDA
  encryptedApiKey: string;
  encryptedApiSecret: string;
  maskedKey: string;
  enabled: boolean;
  status: 'connected' | 'verified' | 'error';
  lastBalanceUsd: number | null;
  lastTestedAt: number | null;
  lastMessage: string;
  createdAt: number;
}

export interface PublicLiveConnector {
  id: string;
  venue: LiveConnectorVenue;
  label: string;
  testnet: boolean;
  accountId?: string;
  maskedKey: string;
  enabled: boolean;
  status: 'connected' | 'verified' | 'error';
  lastBalanceUsd: number | null;
  lastTestedAt: number | null;
  lastMessage: string;
  createdAt: number;
  source: 'vault' | 'env';
}

export interface LiveDispatchResult {
  dispatched: boolean;
  venue: string;
  status: 'FILLED_LIVE' | 'QUEUED_FOR_EA' | 'QUEUED_FOR_WALLET_SIGN' | 'NO_LIVE_VENUE' | 'VENUE_ERROR';
  externalOrderId?: string;
  fillPrice?: number;
  message: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'server', '.data');
const CONNECTORS_FILE = path.join(DATA_DIR, 'ahraxhy_live_connectors.json');
const KEY_FILE = path.join(DATA_DIR, '.ahraxhy_vault_seed');

function getVaultMasterKey(): Buffer {
  const envSeed =
    String(process.env.AHRAXHY_CONNECTOR_MASTER_KEY || '').trim() ||
    String(process.env.AHRAXHY_EA_BRIDGE_SECRET || '').trim();
  if (envSeed) {
    return scryptSync(envSeed, 'ahraxhy-quant-live-vault-v1', 32);
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(KEY_FILE)) {
    fs.writeFileSync(KEY_FILE, randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  const seed = fs.readFileSync(KEY_FILE, 'utf8').trim();
  return scryptSync(seed, 'ahraxhy-quant-live-vault-v1', 32);
}

function encryptSecret(plain: string): string {
  if (!plain) return '';
  const key = getVaultMasterKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptSecret(payload: string): string {
  if (!payload || !payload.includes(':')) return '';
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    const key = getVaultMasterKey();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return '';
  }
}

function maskApiKey(raw: string): string {
  const s = raw.trim();
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function readConnectors(): StoredLiveConnector[] {
  try {
    if (!fs.existsSync(CONNECTORS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(CONNECTORS_FILE, 'utf8')) as unknown;
    return Array.isArray(parsed) ? (parsed as StoredLiveConnector[]) : [];
  } catch {
    return [];
  }
}

function writeConnectors(items: StoredLiveConnector[]): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CONNECTORS_FILE, JSON.stringify(items, null, 2), { mode: 0o600 });
  } catch {
    // non-fatal
  }
}

function getEnvFallbackConnectors(): Array<{
  meta: PublicLiveConnector;
  apiKey: string;
  apiSecret: string;
  accountId?: string;
}> {
  const out: Array<{
    meta: PublicLiveConnector;
    apiKey: string;
    apiSecret: string;
    accountId?: string;
  }> = [];

  const oandaToken = String(process.env.OANDA_API_TOKEN || '').trim();
  const oandaAcct = String(process.env.OANDA_ACCOUNT_ID || '').trim();
  if (oandaToken && oandaAcct) {
    const testnet = String(process.env.OANDA_PRACTICE || 'false').toLowerCase() === 'true';
    out.push({
      meta: {
        id: 'env-oanda',
        venue: 'oanda',
        label: `OANDA ${testnet ? 'Practice' : 'Live'} (ENV)`,
        testnet,
        accountId: oandaAcct,
        maskedKey: maskApiKey(oandaToken),
        enabled: true,
        status: 'connected',
        lastBalanceUsd: null,
        lastTestedAt: null,
        lastMessage: 'Loaded securely from server environment variables.',
        createdAt: Date.now(),
        source: 'env',
      },
      apiKey: oandaToken,
      apiSecret: '',
      accountId: oandaAcct,
    });
  }

  const binKey = String(process.env.BINANCE_API_KEY || '').trim();
  const binSec = String(process.env.BINANCE_API_SECRET || '').trim();
  if (binKey && binSec) {
    const testnet = String(process.env.BINANCE_TESTNET || 'false').toLowerCase() === 'true';
    out.push({
      meta: {
        id: 'env-binance',
        venue: 'binance',
        label: `Binance ${testnet ? 'Testnet' : 'Live'} (ENV)`,
        testnet,
        maskedKey: maskApiKey(binKey),
        enabled: true,
        status: 'connected',
        lastBalanceUsd: null,
        lastTestedAt: null,
        lastMessage: 'Loaded securely from server environment variables.',
        createdAt: Date.now(),
        source: 'env',
      },
      apiKey: binKey,
      apiSecret: binSec,
    });
  }

  const bybKey = String(process.env.BYBIT_API_KEY || '').trim();
  const bybSec = String(process.env.BYBIT_API_SECRET || '').trim();
  if (bybKey && bybSec) {
    const testnet = String(process.env.BYBIT_TESTNET || 'false').toLowerCase() === 'true';
    out.push({
      meta: {
        id: 'env-bybit',
        venue: 'bybit',
        label: `Bybit ${testnet ? 'Testnet' : 'Live'} (ENV)`,
        testnet,
        maskedKey: maskApiKey(bybKey),
        enabled: true,
        status: 'connected',
        lastBalanceUsd: null,
        lastTestedAt: null,
        lastMessage: 'Loaded securely from server environment variables.',
        createdAt: Date.now(),
        source: 'env',
      },
      apiKey: bybKey,
      apiSecret: bybSec,
    });
  }

  return out;
}

export function listPublicLiveConnectors(): PublicLiveConnector[] {
  const vault = readConnectors().map((c): PublicLiveConnector => ({
    id: c.id,
    venue: c.venue,
    label: c.label,
    testnet: c.testnet,
    accountId: c.accountId,
    maskedKey: c.maskedKey,
    enabled: c.enabled,
    status: c.status,
    lastBalanceUsd: c.lastBalanceUsd,
    lastTestedAt: c.lastTestedAt,
    lastMessage: c.lastMessage,
    createdAt: c.createdAt,
    source: 'vault',
  }));
  const envFallback = getEnvFallbackConnectors()
    .filter((e) => !vault.some((v) => v.venue === e.meta.venue && v.enabled))
    .map((e) => e.meta);
  return [...vault, ...envFallback];
}

function resolveActiveConnectorCredentials(venue: LiveConnectorVenue): {
  id: string;
  venue: LiveConnectorVenue;
  label: string;
  testnet: boolean;
  apiKey: string;
  apiSecret: string;
  accountId?: string;
} | null {
  const vault = readConnectors().find((c) => c.venue === venue && c.enabled);
  if (vault) {
    return {
      id: vault.id,
      venue: vault.venue,
      label: vault.label,
      testnet: vault.testnet,
      apiKey: decryptSecret(vault.encryptedApiKey),
      apiSecret: decryptSecret(vault.encryptedApiSecret),
      accountId: vault.accountId,
    };
  }
  const envItem = getEnvFallbackConnectors().find((e) => e.meta.venue === venue);
  if (envItem) {
    return {
      id: envItem.meta.id,
      venue: envItem.meta.venue,
      label: envItem.meta.label,
      testnet: envItem.meta.testnet,
      apiKey: envItem.apiKey,
      apiSecret: envItem.apiSecret,
      accountId: envItem.accountId,
    };
  }
  return null;
}

// ============================================================================
// REAL BROKER / EXCHANGE LIVE CONNECTIVITY VERIFICATION
// ============================================================================
async function testLiveConnectorCredentials(params: {
  venue: LiveConnectorVenue;
  apiKey: string;
  apiSecret: string;
  accountId?: string;
  testnet: boolean;
}): Promise<{ ok: boolean; balanceUsd: number | null; message: string }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 9000);
  try {
    if (params.venue === 'oanda') {
      if (!params.accountId) {
        return { ok: false, balanceUsd: null, message: 'OANDA Account ID is required.' };
      }
      const host = params.testnet ? 'https://api-fxpractice.oanda.com' : 'https://api-fxtrade.oanda.com';
      const resp = await fetch(`${host}/v3/accounts/${encodeURIComponent(params.accountId)}/summary`, {
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          Accept: 'application/json',
        },
        signal: ac.signal,
      });
      const json = (await resp.json().catch(() => ({}))) as {
        account?: { NAV?: string; balance?: string; currency?: string };
        errorMessage?: string;
      };
      if (!resp.ok || !json.account) {
        return {
          ok: false,
          balanceUsd: null,
          message: json.errorMessage || `OANDA auth failed (HTTP ${resp.status}). Check API Token & Account ID.`,
        };
      }
      const nav = Number(json.account.NAV || json.account.balance || 0);
      return {
        ok: true,
        balanceUsd: Number.isFinite(nav) ? Number(nav.toFixed(2)) : null,
        message: `Connected to OANDA ${params.testnet ? 'Practice' : 'LIVE'} (${json.account.currency || 'USD'} NAV: ${nav.toFixed(2)}).`,
      };
    }

    if (params.venue === 'binance') {
      const permCheck = await verifyExchangeApiKeyNoWithdrawals({
        venue: 'binance',
        apiKey: params.apiKey,
        apiSecret: params.apiSecret,
        testnet: params.testnet,
      });
      if (!permCheck.allowed) {
        return { ok: false, balanceUsd: null, message: permCheck.reason };
      }
      const host = params.testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
      const qs = `timestamp=${Date.now()}&recvWindow=5000`;
      const sig = createHmac('sha256', params.apiSecret).update(qs).digest('hex');
      const resp = await fetch(`${host}/api/v3/account?${qs}&signature=${sig}`, {
        headers: { 'X-MBX-APIKEY': params.apiKey, Accept: 'application/json' },
        signal: ac.signal,
      });
      const json = (await resp.json().catch(() => ({}))) as {
        canTrade?: boolean;
        balances?: Array<{ asset: string; free: string }>;
        msg?: string;
      };
      if (!resp.ok || !Array.isArray(json.balances)) {
        return {
          ok: false,
          balanceUsd: null,
          message: json.msg || `Binance auth failed (HTTP ${resp.status}). Check API Key, Secret & IP Whitelist.`,
        };
      }
      if (json.canTrade === false) {
        return {
          ok: false,
          balanceUsd: null,
          message: 'Binance API Key does not have Spot Trading permission enabled.',
        };
      }
      const usdt = json.balances.find((b) => b.asset === 'USDT');
      const bal = Number(usdt?.free || 0);
      return {
        ok: true,
        balanceUsd: Number(bal.toFixed(2)),
        message: `Verified Binance ${params.testnet ? 'Testnet' : 'LIVE'} (Free USDT: $${bal.toFixed(2)}). ${permCheck.reason}`,
      };
    }

    if (params.venue === 'bybit') {
      const permCheck = await verifyExchangeApiKeyNoWithdrawals({
        venue: 'bybit',
        apiKey: params.apiKey,
        apiSecret: params.apiSecret,
        testnet: params.testnet,
      });
      if (!permCheck.allowed) {
        return { ok: false, balanceUsd: null, message: permCheck.reason };
      }
      const host = params.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
      const ts = String(Date.now());
      const recv = '5000';
      const qs = 'accountType=UNIFIED';
      const sig = createHmac('sha256', params.apiSecret).update(`${ts}${params.apiKey}${recv}${qs}`).digest('hex');
      const resp = await fetch(`${host}/v5/account/wallet-balance?${qs}`, {
        headers: {
          'X-BAPI-API-KEY': params.apiKey,
          'X-BAPI-TIMESTAMP': ts,
          'X-BAPI-RECV-WINDOW': recv,
          'X-BAPI-SIGN': sig,
        },
        signal: ac.signal,
      });
      const json = (await resp.json().catch(() => ({}))) as {
        retCode?: number;
        retMsg?: string;
        result?: { list?: Array<{ totalEquity?: string }> };
      };
      if (!resp.ok || json.retCode !== 0) {
        return {
          ok: false,
          balanceUsd: null,
          message: json.retMsg || `Bybit auth failed (HTTP ${resp.status}). Check API Key & Secret.`,
        };
      }
      const eq = Number(json.result?.list?.[0]?.totalEquity || 0);
      return {
        ok: true,
        balanceUsd: Number(eq.toFixed(2)),
        message: `Verified Bybit ${params.testnet ? 'Testnet' : 'LIVE'} (Unified Equity: $${eq.toFixed(2)}). ${permCheck.reason}`,
      };
    }

    return { ok: false, balanceUsd: null, message: 'Unsupported live connector venue.' };
  } catch (err) {
    return {
      ok: false,
      balanceUsd: null,
      message: err instanceof Error ? err.message : 'Live venue connectivity check failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function saveAndVerifyLiveConnector(input: {
  venue: LiveConnectorVenue;
  label?: string;
  apiKey: string;
  apiSecret?: string;
  accountId?: string;
  testnet?: boolean;
}): Promise<{ ok: boolean; connector?: PublicLiveConnector; error?: string }> {
  const venue = input.venue;
  const apiKey = String(input.apiKey || '').trim();
  const apiSecret = String(input.apiSecret || '').trim();
  const accountId = String(input.accountId || '').trim();
  const testnet = Boolean(input.testnet);

  if (!['oanda', 'binance', 'bybit'].includes(venue)) {
    return { ok: false, error: 'Unsupported venue. Choose oanda, binance, or bybit.' };
  }
  if (!apiKey || apiKey.length < 8) {
    return { ok: false, error: 'Enter a valid API key / token.' };
  }
  if (venue !== 'oanda' && (!apiSecret || apiSecret.length < 8)) {
    return { ok: false, error: `API Secret is required for ${venue.toUpperCase()}.` };
  }
  if (venue === 'oanda' && !accountId) {
    return { ok: false, error: 'OANDA Account ID (e.g. 101-001-1234567-001) is required.' };
  }

  const check = await testLiveConnectorCredentials({
    venue,
    apiKey,
    apiSecret,
    accountId: accountId || undefined,
    testnet,
  });

  if (!check.ok) {
    return { ok: false, error: check.message };
  }

  const all = readConnectors().filter((c) => c.venue !== venue);
  const record: StoredLiveConnector = {
    id: `conn-${venue}-${randomBytes(4).toString('hex')}`,
    venue,
    label:
      String(input.label || '').trim().slice(0, 48) ||
      `${venue.toUpperCase()} ${testnet ? 'Demo/Testnet' : 'LIVE'}`,
    testnet,
    accountId: accountId || undefined,
    encryptedApiKey: encryptSecret(apiKey),
    encryptedApiSecret: encryptSecret(apiSecret),
    maskedKey: maskApiKey(apiKey),
    enabled: true,
    status: 'verified',
    lastBalanceUsd: check.balanceUsd,
    lastTestedAt: Date.now(),
    lastMessage: check.message,
    createdAt: Date.now(),
  };

  all.unshift(record);
  writeConnectors(all);

  return {
    ok: true,
    connector: {
      id: record.id,
      venue: record.venue,
      label: record.label,
      testnet: record.testnet,
      accountId: record.accountId,
      maskedKey: record.maskedKey,
      enabled: record.enabled,
      status: record.status,
      lastBalanceUsd: record.lastBalanceUsd,
      lastTestedAt: record.lastTestedAt,
      lastMessage: record.lastMessage,
      createdAt: record.createdAt,
      source: 'vault',
    },
  };
}

export function deleteLiveConnector(connectorId: string): boolean {
  const existing = readConnectors();
  const next = existing.filter((c) => c.id !== connectorId);
  if (next.length === existing.length) return false;
  writeConnectors(next);
  return true;
}

export async function retestLiveConnector(connectorId: string): Promise<{ ok: boolean; message: string; balanceUsd?: number | null }> {
  const existing = readConnectors();
  const item = existing.find((c) => c.id === connectorId);
  if (!item) return { ok: false, message: 'Connector not found in vault.' };
  const check = await testLiveConnectorCredentials({
    venue: item.venue,
    apiKey: decryptSecret(item.encryptedApiKey),
    apiSecret: decryptSecret(item.encryptedApiSecret),
    accountId: item.accountId,
    testnet: item.testnet,
  });
  item.status = check.ok ? 'verified' : 'error';
  item.lastBalanceUsd = check.balanceUsd;
  item.lastTestedAt = Date.now();
  item.lastMessage = check.message;
  writeConnectors(existing);
  return { ok: check.ok, message: check.message, balanceUsd: check.balanceUsd };
}

// ============================================================================
// REAL LIVE ORDER DISPATCH (OANDA FOREX / BINANCE SPOT / BYBIT UNIFIED)
// ============================================================================
function toOandaInstrument(symbol: string): string {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  if (s.length === 6) return `${s.slice(0, 3)}_${s.slice(3)}`;
  return s;
}

export async function dispatchLiveOrderToBrokerOrExchange(params: {
  market: 'forex' | 'onchain';
  symbol: string;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  units: number;
  riskUsd: number;
  digits: number;
}): Promise<LiveDispatchResult> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 10000);

  try {
    // 1. FOREX / METALS LIVE ROUTING -> OANDA v20 REST API (if connected)
    if (params.market === 'forex') {
      const oanda = resolveActiveConnectorCredentials('oanda');
      if (!oanda || !oanda.accountId || !oanda.apiKey) {
        return {
          dispatched: false,
          venue: 'MT4/MT5',
          status: 'NO_LIVE_VENUE',
          message: 'No OANDA live broker API configured (checking connected MT4/MT5 terminals next).',
        };
      }

      const host = oanda.testnet ? 'https://api-fxpractice.oanda.com' : 'https://api-fxtrade.oanda.com';
      const instrument = toOandaInstrument(params.symbol);
      // Conservative micro-unit calculation bounded by Risk Engine
      const rawUnits = Math.max(1, Math.round(params.units));
      const signedUnits = params.side === 'BUY' ? String(rawUnits) : String(-rawUnits);
      const bodyPayload = {
        order: {
          type: 'MARKET',
          instrument,
          units: signedUnits,
          timeInForce: 'FOK',
          positionFill: 'DEFAULT',
          stopLossOnFill: {
            price: params.stopLoss.toFixed(params.digits),
            timeInForce: 'GTC',
          },
          takeProfitOnFill: {
            price: params.takeProfit.toFixed(params.digits),
            timeInForce: 'GTC',
          },
        },
      };

      const resp = await fetch(`${host}/v3/accounts/${encodeURIComponent(oanda.accountId)}/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${oanda.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(bodyPayload),
        signal: ac.signal,
      });

      const json = (await resp.json().catch(() => ({}))) as {
        orderFillTransaction?: { id?: string; price?: string };
        orderCancelTransaction?: { reason?: string };
        errorMessage?: string;
      };

      if (!resp.ok || !json.orderFillTransaction?.id) {
        return {
          dispatched: false,
          venue: `OANDA (${oanda.testnet ? 'Practice' : 'LIVE'})`,
          status: 'VENUE_ERROR',
          message:
            json.errorMessage ||
            json.orderCancelTransaction?.reason ||
            `OANDA rejected order (HTTP ${resp.status}).`,
        };
      }

      return {
        dispatched: true,
        venue: `OANDA/${oanda.testnet ? 'PRACTICE' : 'LIVE'}`,
        status: 'FILLED_LIVE',
        externalOrderId: json.orderFillTransaction.id,
        fillPrice: Number(json.orderFillTransaction.price || params.entryPrice),
        message: `Live OANDA order filled (#${json.orderFillTransaction.id}) with broker-side Hard SL & TP attached.`,
      };
    }

    // 2. CRYPTO LIVE ROUTING -> BYBIT V5 UNIFIED OR BINANCE SPOT (if connected)
    const bybit = resolveActiveConnectorCredentials('bybit');
    if (bybit && bybit.apiKey && bybit.apiSecret) {
      const host = bybit.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
      const ts = String(Date.now());
      const recv = '5000';
      const notionalUsd = Math.max(10, Math.min(params.riskUsd * 4, 2500));
      const qty = Math.max(0.0001, notionalUsd / Math.max(1e-8, params.entryPrice));
      const orderBody = JSON.stringify({
        category: 'spot',
        symbol: params.symbol,
        side: params.side === 'BUY' ? 'Buy' : 'Sell',
        orderType: 'Market',
        qty: params.side === 'BUY' ? notionalUsd.toFixed(2) : qty.toFixed(5),
        marketUnit: params.side === 'BUY' ? 'quoteCoin' : 'baseCoin',
        stopLoss: params.stopLoss.toFixed(params.digits),
        takeProfit: params.takeProfit.toFixed(params.digits),
      });
      const sig = createHmac('sha256', bybit.apiSecret).update(`${ts}${bybit.apiKey}${recv}${orderBody}`).digest('hex');

      const resp = await fetch(`${host}/v5/order/create`, {
        method: 'POST',
        headers: {
          'X-BAPI-API-KEY': bybit.apiKey,
          'X-BAPI-TIMESTAMP': ts,
          'X-BAPI-RECV-WINDOW': recv,
          'X-BAPI-SIGN': sig,
          'Content-Type': 'application/json',
        },
        body: orderBody,
        signal: ac.signal,
      });
      const json = (await resp.json().catch(() => ({}))) as {
        retCode?: number;
        retMsg?: string;
        result?: { orderId?: string };
      };
      if (!resp.ok || json.retCode !== 0 || !json.result?.orderId) {
        return {
          dispatched: false,
          venue: `BYBIT/${bybit.testnet ? 'TESTNET' : 'LIVE'}`,
          status: 'VENUE_ERROR',
          message: json.retMsg || `Bybit order rejected (HTTP ${resp.status}).`,
        };
      }
      return {
        dispatched: true,
        venue: `BYBIT/${bybit.testnet ? 'TESTNET' : 'LIVE'}`,
        status: 'FILLED_LIVE',
        externalOrderId: json.result.orderId,
        fillPrice: params.entryPrice,
        message: `Live Bybit V5 order submitted (#${json.result.orderId}) with Hard SL & TP attached.`,
      };
    }

    const binance = resolveActiveConnectorCredentials('binance');
    if (binance && binance.apiKey && binance.apiSecret) {
      const host = binance.testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
      const notionalUsd = Math.max(12, Math.min(params.riskUsd * 4, 2500));
      const qtyParam =
        params.side === 'BUY'
          ? `quoteOrderQty=${notionalUsd.toFixed(2)}`
          : `quantity=${Math.max(0.0001, notionalUsd / Math.max(1e-8, params.entryPrice)).toFixed(5)}`;
      const qs = `symbol=${encodeURIComponent(params.symbol)}&side=${params.side}&type=MARKET&${qtyParam}&timestamp=${Date.now()}&recvWindow=5000`;
      const sig = createHmac('sha256', binance.apiSecret).update(qs).digest('hex');

      const resp = await fetch(`${host}/api/v3/order?${qs}&signature=${sig}`, {
        method: 'POST',
        headers: {
          'X-MBX-APIKEY': binance.apiKey,
          Accept: 'application/json',
        },
        signal: ac.signal,
      });
      const json = (await resp.json().catch(() => ({}))) as {
        orderId?: number;
        fills?: Array<{ price?: string }>;
        msg?: string;
      };
      if (!resp.ok || !json.orderId) {
        return {
          dispatched: false,
          venue: `BINANCE/${binance.testnet ? 'TESTNET' : 'LIVE'}`,
          status: 'VENUE_ERROR',
          message: json.msg || `Binance order rejected (HTTP ${resp.status}).`,
        };
      }
      const fillPrice = Number(json.fills?.[0]?.price || params.entryPrice);
      return {
        dispatched: true,
        venue: `BINANCE/${binance.testnet ? 'TESTNET' : 'LIVE'}`,
        status: 'FILLED_LIVE',
        externalOrderId: String(json.orderId),
        fillPrice,
        message: `Live Binance Spot order filled (#${json.orderId}) @ ${fillPrice}. Server daemon tracking Hard SL/TP.`,
      };
    }

    return {
      dispatched: false,
      venue: 'DEX/WALLET',
      status: 'NO_LIVE_VENUE',
      message: 'No live CEX connector (Binance/Bybit) configured.',
    };
  } catch (err) {
    return {
      dispatched: false,
      venue: 'LIVE_ROUTER',
      status: 'VENUE_ERROR',
      message: err instanceof Error ? err.message : 'Live broker/exchange dispatch failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}
