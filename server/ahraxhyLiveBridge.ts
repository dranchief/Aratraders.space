import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'crypto';
import path from 'path';
import { verifyExchangeApiKeyNoWithdrawals } from './ahraxhyInstitutionalCore.ts';
import {
  buildTwapSlices,
  getPersistedIdempotentOrder,
  readAtomicJsonSafe,
  recordPersistedIdempotentOrder,
  resolveHardenedMasterKey,
  writeAtomicJsonSafe,
} from './ahraxhyReliabilityCore.ts';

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
  return resolveHardenedMasterKey('ahraxhy-quant-live-vault-v1');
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
  const loaded = readAtomicJsonSafe<StoredLiveConnector[]>(CONNECTORS_FILE, []);
  return Array.isArray(loaded) ? loaded : [];
}

function writeConnectors(items: StoredLiveConnector[]): void {
  writeAtomicJsonSafe(CONNECTORS_FILE, items, { mode: 0o600, keepBackup: true });
}

function formatGeoBlockedMessage(venue: string, status: number, fallbackMsg?: string): string {
  if (status === 451 || status === 403) {
    return `${venue} HTTP ${status} (Geo-restriction / IP policy from hosting region). Use OANDA/Bybit or non-US VPS egress IP. ${fallbackMsg || ''}`.trim();
  }
  return fallbackMsg || `${venue} rejected request (HTTP ${status}).`;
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
  idempotencyKey?: string;
  enableNativeTrailingStop?: boolean;
}): Promise<LiveDispatchResult> {
  // Crash-safe disk-persisted order idempotency check (prevents duplicate broker fills across restarts)
  const idemKey =
    params.idempotencyKey ||
    `live:${params.market}:${params.symbol}:${params.side}:${Math.floor(Date.now() / 60_000)}`;
  const cachedHit = getPersistedIdempotentOrder(idemKey);
  const cachedOrder = cachedHit.hit ? (cachedHit.result as LiveDispatchResult | undefined) : undefined;
  if (cachedOrder && cachedOrder.dispatched) {
    return {
      ...cachedOrder,
      message: `${cachedOrder.message} (Deduplicated via disk idempotency ledger)`,
    };
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 14000);

  try {
    // 1. FOREX / METALS LIVE ROUTING -> OANDA v20 REST API (with TWAP slicing + Native Trailing Stop)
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
      const rawUnits = Math.max(1, Math.round(params.units));
      // TWAP slice large orders (> $25,000 notional) to reduce market impact & slippage
      const twap = buildTwapSlices({
        totalQuantity: rawUnits,
        notionalUsd: Math.max(10, rawUnits * params.entryPrice),
        maxSliceUsd: 25_000,
        maxSlices: 4,
      });
      const slices = twap.slices;
      const trailDist = Math.abs(params.entryPrice - params.stopLoss);
      let lastOrderId = '';
      let weightedFillSum = 0;
      let filledUnits = 0;

      for (const sliceUnits of slices) {
        const unitInt = Math.max(1, Math.round(sliceUnits));
        const signedUnits = params.side === 'BUY' ? String(unitInt) : String(-unitInt);
        const orderObj: Record<string, unknown> = {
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
        };
        if (params.enableNativeTrailingStop !== false && trailDist > 0) {
          orderObj.trailingStopLossOnFill = {
            distance: Math.max(trailDist * 0.9, Math.pow(10, -params.digits) * 5).toFixed(params.digits),
            timeInForce: 'GTC',
          };
        }

        const resp = await fetch(`${host}/v3/accounts/${encodeURIComponent(oanda.accountId)}/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${oanda.apiKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ order: orderObj }),
          signal: ac.signal,
        });

        const json = (await resp.json().catch(() => ({}))) as {
          orderFillTransaction?: { id?: string; price?: string };
          orderCancelTransaction?: { reason?: string };
          errorMessage?: string;
        };

        if (!resp.ok || !json.orderFillTransaction?.id) {
          if (filledUnits > 0) break;
          return {
            dispatched: false,
            venue: `OANDA (${oanda.testnet ? 'Practice' : 'LIVE'})`,
            status: 'VENUE_ERROR',
            message: formatGeoBlockedMessage(
              'OANDA',
              resp.status,
              json.errorMessage || json.orderCancelTransaction?.reason
            ),
          };
        }

        lastOrderId = json.orderFillTransaction.id;
        const px = Number(json.orderFillTransaction.price || params.entryPrice);
        weightedFillSum += px * unitInt;
        filledUnits += unitInt;
      }

      const avgFill = filledUnits > 0 ? weightedFillSum / filledUnits : params.entryPrice;
      const out: LiveDispatchResult = {
        dispatched: true,
        venue: `OANDA/${oanda.testnet ? 'PRACTICE' : 'LIVE'}`,
        status: 'FILLED_LIVE',
        externalOrderId: lastOrderId,
        fillPrice: Number(avgFill.toFixed(params.digits)),
        message: `Live OANDA order filled (#${lastOrderId}${slices.length > 1 ? ` · TWAP ${slices.length} slices` : ''}) with broker-side Hard SL, TP & Native Trailing Stop.`,
      };
      recordPersistedIdempotentOrder({
        rawKey: idemKey,
        venue: out.venue,
        symbol: params.symbol,
        result: out,
      });
      return out;
    }

    // 2. CRYPTO LIVE ROUTING -> BYBIT V5 UNIFIED OR BINANCE SPOT (with TWAP slicing + Geo-block diagnostics)
    const bybit = resolveActiveConnectorCredentials('bybit');
    if (bybit && bybit.apiKey && bybit.apiSecret) {
      const host = bybit.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
      const totalNotionalUsd = Math.max(10, Math.min(params.riskUsd * 4, 2500));
      const twap = buildTwapSlices({
        totalQuantity: totalNotionalUsd,
        notionalUsd: totalNotionalUsd,
        maxSliceUsd: 1000,
        maxSlices: 3,
      });
      const slices = twap.slices;
      let lastOrderId = '';
      let filledSlices = 0;

      for (const sliceNotional of slices) {
        const ts = String(Date.now());
        const recv = '5000';
        const qty = Math.max(0.0001, sliceNotional / Math.max(1e-8, params.entryPrice));
        const orderBody = JSON.stringify({
          category: 'spot',
          symbol: params.symbol,
          side: params.side === 'BUY' ? 'Buy' : 'Sell',
          orderType: 'Market',
          qty: params.side === 'BUY' ? sliceNotional.toFixed(2) : qty.toFixed(5),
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
          if (filledSlices > 0) break;
          return {
            dispatched: false,
            venue: `BYBIT/${bybit.testnet ? 'TESTNET' : 'LIVE'}`,
            status: 'VENUE_ERROR',
            message: formatGeoBlockedMessage('Bybit', resp.status, json.retMsg),
          };
        }
        lastOrderId = json.result.orderId;
        filledSlices++;
      }

      const out: LiveDispatchResult = {
        dispatched: true,
        venue: `BYBIT/${bybit.testnet ? 'TESTNET' : 'LIVE'}`,
        status: 'FILLED_LIVE',
        externalOrderId: lastOrderId,
        fillPrice: params.entryPrice,
        message: `Live Bybit V5 order submitted (#${lastOrderId}${filledSlices > 1 ? ` · TWAP ${filledSlices} slices` : ''}) with Hard SL & TP attached.`,
      };
      recordPersistedIdempotentOrder({
        rawKey: idemKey,
        venue: out.venue,
        symbol: params.symbol,
        result: out,
      });
      return out;
    }

    const binance = resolveActiveConnectorCredentials('binance');
    if (binance && binance.apiKey && binance.apiSecret) {
      const host = binance.testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
      const totalNotionalUsd = Math.max(12, Math.min(params.riskUsd * 4, 2500));
      const twap = buildTwapSlices({
        totalQuantity: totalNotionalUsd,
        notionalUsd: totalNotionalUsd,
        maxSliceUsd: 1000,
        maxSlices: 3,
      });
      const slices = twap.slices;
      let lastOrderId = '';
      let fillPriceSum = 0;
      let filledSlices = 0;

      for (const sliceNotional of slices) {
        const qtyParam =
          params.side === 'BUY'
            ? `quoteOrderQty=${sliceNotional.toFixed(2)}`
            : `quantity=${Math.max(0.0001, sliceNotional / Math.max(1e-8, params.entryPrice)).toFixed(5)}`;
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
          if (filledSlices > 0) break;
          return {
            dispatched: false,
            venue: `BINANCE/${binance.testnet ? 'TESTNET' : 'LIVE'}`,
            status: 'VENUE_ERROR',
            message: formatGeoBlockedMessage('Binance', resp.status, json.msg),
          };
        }
        lastOrderId = String(json.orderId);
        fillPriceSum += Number(json.fills?.[0]?.price || params.entryPrice);
        filledSlices++;
      }

      const avgFill = filledSlices > 0 ? fillPriceSum / filledSlices : params.entryPrice;
      const out: LiveDispatchResult = {
        dispatched: true,
        venue: `BINANCE/${binance.testnet ? 'TESTNET' : 'LIVE'}`,
        status: 'FILLED_LIVE',
        externalOrderId: lastOrderId,
        fillPrice: Number(avgFill.toFixed(params.digits)),
        message: `Live Binance Spot order filled (#${lastOrderId}${filledSlices > 1 ? ` · TWAP ${filledSlices} slices` : ''}) @ ${avgFill.toFixed(params.digits)}. Server daemon tracking Hard SL/TP.`,
      };
      recordPersistedIdempotentOrder({
        rawKey: idemKey,
        venue: out.venue,
        symbol: params.symbol,
        result: out,
      });
      return out;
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

// ============================================================================
// KILL-SWITCH OPEN ORDER CANCELLATION ACROSS LIVE BROKERS / EXCHANGES (#37)
// ============================================================================
export async function cancelAllOpenBrokerOrders(openSymbols: string[] = []): Promise<{
  cancelledCount: number;
  venueReports: Array<{ venue: string; ok: boolean; detail: string }>;
}> {
  const venueReports: Array<{ venue: string; ok: boolean; detail: string }> = [];
  let cancelledCount = 0;

  // 1. OANDA: Cancel all pending orders
  const oanda = resolveActiveConnectorCredentials('oanda');
  if (oanda && oanda.accountId && oanda.apiKey) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 7000);
    try {
      const host = oanda.testnet ? 'https://api-fxpractice.oanda.com' : 'https://api-fxtrade.oanda.com';
      const listRes = await fetch(`${host}/v3/accounts/${encodeURIComponent(oanda.accountId)}/pendingOrders`, {
        headers: { Authorization: `Bearer ${oanda.apiKey}`, Accept: 'application/json' },
        signal: ac.signal,
      });
      if (listRes.ok) {
        const j = (await listRes.json()) as { orders?: Array<{ id?: string }> };
        const pending = j.orders || [];
        let oandaCancelled = 0;
        for (const ord of pending.slice(0, 20)) {
          if (!ord.id) continue;
          const cRes = await fetch(
            `${host}/v3/accounts/${encodeURIComponent(oanda.accountId)}/orders/${encodeURIComponent(ord.id)}/cancel`,
            {
              method: 'PUT',
              headers: { Authorization: `Bearer ${oanda.apiKey}`, Accept: 'application/json' },
              signal: ac.signal,
            }
          ).catch(() => null);
          if (cRes?.ok) {
            oandaCancelled++;
            cancelledCount++;
          }
        }
        venueReports.push({
          venue: 'OANDA',
          ok: true,
          detail: `Cancelled ${oandaCancelled}/${pending.length} pending OANDA orders.`,
        });
      } else {
        venueReports.push({ venue: 'OANDA', ok: false, detail: `HTTP ${listRes.status}` });
      }
    } catch (err) {
      venueReports.push({ venue: 'OANDA', ok: false, detail: err instanceof Error ? err.message : 'Timeout' });
    } finally {
      clearTimeout(t);
    }
  }

  // 2. Bybit V5: Cancel all open spot/linear orders
  const bybit = resolveActiveConnectorCredentials('bybit');
  if (bybit && bybit.apiKey && bybit.apiSecret) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 7000);
    try {
      const host = bybit.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
      const bodyStr = JSON.stringify({ category: 'spot' });
      const ts = String(Date.now());
      const recv = '5000';
      const sig = createHmac('sha256', bybit.apiSecret).update(`${ts}${bybit.apiKey}${recv}${bodyStr}`).digest('hex');
      const r = await fetch(`${host}/v5/order/cancel-all`, {
        method: 'POST',
        headers: {
          'X-BAPI-API-KEY': bybit.apiKey,
          'X-BAPI-TIMESTAMP': ts,
          'X-BAPI-RECV-WINDOW': recv,
          'X-BAPI-SIGN': sig,
          'Content-Type': 'application/json',
        },
        body: bodyStr,
        signal: ac.signal,
      });
      const j = (await r.json().catch(() => ({}))) as { retCode?: number; retMsg?: string; result?: { list?: unknown[] } };
      const count = Array.isArray(j.result?.list) ? j.result!.list!.length : 0;
      cancelledCount += count;
      venueReports.push({
        venue: 'BYBIT',
        ok: r.ok && j.retCode === 0,
        detail: r.ok && j.retCode === 0 ? `Cancelled ${count} Bybit open order(s).` : j.retMsg || `HTTP ${r.status}`,
      });
    } catch (err) {
      venueReports.push({ venue: 'BYBIT', ok: false, detail: err instanceof Error ? err.message : 'Timeout' });
    } finally {
      clearTimeout(t);
    }
  }

  // 3. Binance Spot: Cancel open orders for tracked symbols
  const binance = resolveActiveConnectorCredentials('binance');
  if (binance && binance.apiKey && binance.apiSecret && openSymbols.length > 0) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 7000);
    try {
      const host = binance.testnet ? 'https://testnet.binance.vision' : 'https://api.binance.com';
      const uniqueSyms = Array.from(new Set(openSymbols.filter((s) => /USDT$|USDC$/i.test(s)))).slice(0, 6);
      let binCancelled = 0;
      for (const sym of uniqueSyms) {
        const qs = `symbol=${encodeURIComponent(sym)}&timestamp=${Date.now()}&recvWindow=5000`;
        const sig = createHmac('sha256', binance.apiSecret).update(qs).digest('hex');
        const r = await fetch(`${host}/api/v3/openOrders?${qs}&signature=${sig}`, {
          method: 'DELETE',
          headers: { 'X-MBX-APIKEY': binance.apiKey, Accept: 'application/json' },
          signal: ac.signal,
        }).catch(() => null);
        if (r?.ok) {
          const arr = (await r.json().catch(() => [])) as unknown[];
          binCancelled += Array.isArray(arr) ? arr.length : 1;
        }
      }
      cancelledCount += binCancelled;
      venueReports.push({
        venue: 'BINANCE',
        ok: true,
        detail: `Cancelled ${binCancelled} Binance open order(s) across ${uniqueSyms.length} symbol(s).`,
      });
    } catch (err) {
      venueReports.push({ venue: 'BINANCE', ok: false, detail: err instanceof Error ? err.message : 'Timeout' });
    } finally {
      clearTimeout(t);
    }
  }

  return { cancelledCount, venueReports };
}

// ============================================================================
// REAL BROKER POSITION & MARGIN / LIQUIDATION RECONCILIATION (#11, #36)
// ============================================================================
export interface BrokerMarginReconciliationResult {
  checkedAt: number;
  criticalMarginDanger: boolean;
  dangerReason: string | null;
  venues: Array<{
    venue: string;
    connected: boolean;
    equityUsd: number | null;
    marginUsagePct: number | null;
    openBrokerTrades: number | null;
    status: 'HEALTHY' | 'WARNING' | 'CRITICAL_MARGIN' | 'UNREACHABLE';
    note: string;
  }>;
}

export async function reconcileBrokerPositionsAndMargin(): Promise<BrokerMarginReconciliationResult> {
  const venues: BrokerMarginReconciliationResult['venues'] = [];
  let criticalMarginDanger = false;
  let dangerReason: string | null = null;

  // 1. OANDA Live Account Summary & Margin Closeout Health
  const oanda = resolveActiveConnectorCredentials('oanda');
  if (oanda && oanda.accountId && oanda.apiKey) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 6000);
    try {
      const host = oanda.testnet ? 'https://api-fxpractice.oanda.com' : 'https://api-fxtrade.oanda.com';
      const r = await fetch(`${host}/v3/accounts/${encodeURIComponent(oanda.accountId)}/summary`, {
        headers: { Authorization: `Bearer ${oanda.apiKey}`, Accept: 'application/json' },
        signal: ac.signal,
      });
      if (r.ok) {
        const j = (await r.json()) as {
          account?: {
            NAV?: string;
            marginCloseoutPercent?: string;
            openTradeCount?: number;
          };
        };
        const nav = Number(j.account?.NAV || 0);
        const marginPct = Number(j.account?.marginCloseoutPercent || 0) * 100;
        const openTrades = Number(j.account?.openTradeCount || 0);
        const status =
          marginPct >= 75 ? 'CRITICAL_MARGIN' : marginPct >= 50 ? 'WARNING' : 'HEALTHY';
        if (status === 'CRITICAL_MARGIN') {
          criticalMarginDanger = true;
          dangerReason = `OANDA Margin Closeout at ${marginPct.toFixed(1)}% (>=75% danger threshold).`;
        }
        venues.push({
          venue: `OANDA/${oanda.testnet ? 'PRACTICE' : 'LIVE'}`,
          connected: true,
          equityUsd: Number.isFinite(nav) ? Number(nav.toFixed(2)) : null,
          marginUsagePct: Number(marginPct.toFixed(2)),
          openBrokerTrades: openTrades,
          status,
          note: `NAV $${nav.toFixed(2)} | Margin ${marginPct.toFixed(1)}% | Open trades: ${openTrades}`,
        });
      } else {
        venues.push({
          venue: 'OANDA',
          connected: false,
          equityUsd: null,
          marginUsagePct: null,
          openBrokerTrades: null,
          status: 'UNREACHABLE',
          note: `HTTP ${r.status}`,
        });
      }
    } catch {
      venues.push({
        venue: 'OANDA',
        connected: false,
        equityUsd: null,
        marginUsagePct: null,
        openBrokerTrades: null,
        status: 'UNREACHABLE',
        note: 'Timeout checking OANDA margin summary',
      });
    } finally {
      clearTimeout(t);
    }
  }

  // 2. Bybit V5 Unified Maintenance Margin Rate (accountMMRate)
  const bybit = resolveActiveConnectorCredentials('bybit');
  if (bybit && bybit.apiKey && bybit.apiSecret) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 6000);
    try {
      const host = bybit.testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';
      const ts = String(Date.now());
      const recv = '5000';
      const qs = 'accountType=UNIFIED';
      const sig = createHmac('sha256', bybit.apiSecret).update(`${ts}${bybit.apiKey}${recv}${qs}`).digest('hex');
      const r = await fetch(`${host}/v5/account/wallet-balance?${qs}`, {
        headers: {
          'X-BAPI-API-KEY': bybit.apiKey,
          'X-BAPI-TIMESTAMP': ts,
          'X-BAPI-RECV-WINDOW': recv,
          'X-BAPI-SIGN': sig,
        },
        signal: ac.signal,
      });
      if (r.ok) {
        const j = (await r.json()) as {
          retCode?: number;
          result?: { list?: Array<{ totalEquity?: string; accountMMRate?: string }> };
        };
        const acct = j.result?.list?.[0];
        const eq = Number(acct?.totalEquity || 0);
        const mmRatePct = Number(acct?.accountMMRate || 0) * 100;
        const status = mmRatePct >= 75 ? 'CRITICAL_MARGIN' : mmRatePct >= 50 ? 'WARNING' : 'HEALTHY';
        if (status === 'CRITICAL_MARGIN') {
          criticalMarginDanger = true;
          dangerReason = `Bybit Unified Maintenance Margin at ${mmRatePct.toFixed(1)}% (>=75% liquidation risk).`;
        }
        venues.push({
          venue: `BYBIT/${bybit.testnet ? 'TESTNET' : 'LIVE'}`,
          connected: j.retCode === 0,
          equityUsd: Number.isFinite(eq) ? Number(eq.toFixed(2)) : null,
          marginUsagePct: Number(mmRatePct.toFixed(2)),
          openBrokerTrades: null,
          status,
          note: `Equity $${eq.toFixed(2)} | MM Rate ${mmRatePct.toFixed(1)}%`,
        });
      }
    } catch {
      venues.push({
        venue: 'BYBIT',
        connected: false,
        equityUsd: null,
        marginUsagePct: null,
        openBrokerTrades: null,
        status: 'UNREACHABLE',
        note: 'Timeout checking Bybit margin health',
      });
    } finally {
      clearTimeout(t);
    }
  }

  return {
    checkedAt: Date.now(),
    criticalMarginDanger,
    dangerReason,
    venues,
  };
}
