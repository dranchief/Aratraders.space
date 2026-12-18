import { desc, eq } from 'drizzle-orm';
import { db, isCloudSqlConfigured } from './index.ts';
import {
  botAccounts,
  botAuditLogs,
  botBacktestRuns,
  botPositions,
  marketplaceStrategies,
  users,
} from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, role = 'trader') {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, role })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getOrCreateBotAccount(userId: number) {
  try {
    const existing = await db
      .select()
      .from(botAccounts)
      .where(eq(botAccounts.userId, userId))
      .limit(1);
    if (existing[0]) return existing[0];

    const inserted = await db
      .insert(botAccounts)
      .values({ userId })
      .onConflictDoUpdate({
        target: botAccounts.userId,
        set: { updatedAt: new Date() },
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database bot account fetch/create failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function loadCrashRecoveredBotState(uid: string, email: string) {
  try {
    const user = await getOrCreateUser(uid, email);
    const account = await getOrCreateBotAccount(user.id);
    const openPositions = await db
      .select()
      .from(botPositions)
      .where(eq(botPositions.userId, user.id))
      .orderBy(desc(botPositions.openedAt))
      .limit(100);
    const recentAudits = await db
      .select()
      .from(botAuditLogs)
      .where(eq(botAuditLogs.userId, user.id))
      .orderBy(desc(botAuditLogs.createdAt))
      .limit(50);
    const recentBacktests = await db
      .select()
      .from(botBacktestRuns)
      .where(eq(botBacktestRuns.userId, user.id))
      .orderBy(desc(botBacktestRuns.createdAt))
      .limit(20);
    return {
      user,
      account,
      positions: openPositions,
      audits: recentAudits,
      backtests: recentBacktests,
    };
  } catch (error) {
    console.error('Database crash-recovery state load failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertBotPositionRecord(params: {
  externalId: string;
  userId: number;
  exchange: string;
  marketType: string;
  symbol: string;
  side: string;
  status: string;
  entryPrice: number;
  markPrice: number;
  quantity: number;
  notionalUsd: number;
  leverage: number;
  stopLoss: number;
  takeProfit: number;
  partialTpTaken?: boolean;
  breakevenArmed?: boolean;
  realizedPnlUsd?: number;
  unrealizedPnlUsd?: number;
  exchangeOrderId?: string | null;
  slOrderId?: string | null;
  tpOrderId?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  try {
    const now = new Date();
    const result = await db
      .insert(botPositions)
      .values({
        externalId: params.externalId,
        userId: params.userId,
        exchange: params.exchange,
        marketType: params.marketType,
        symbol: params.symbol,
        side: params.side,
        status: params.status,
        entryPrice: params.entryPrice,
        markPrice: params.markPrice,
        quantity: params.quantity,
        notionalUsd: params.notionalUsd,
        leverage: params.leverage,
        stopLoss: params.stopLoss,
        takeProfit: params.takeProfit,
        partialTpTaken: Boolean(params.partialTpTaken),
        breakevenArmed: Boolean(params.breakevenArmed),
        realizedPnlUsd: params.realizedPnlUsd ?? 0,
        unrealizedPnlUsd: params.unrealizedPnlUsd ?? 0,
        exchangeOrderId: params.exchangeOrderId ?? null,
        slOrderId: params.slOrderId ?? null,
        tpOrderId: params.tpOrderId ?? null,
        metadata: params.metadata ?? null,
        closedAt: params.status === 'CLOSED' ? now : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: botPositions.externalId,
        set: {
          status: params.status,
          markPrice: params.markPrice,
          stopLoss: params.stopLoss,
          takeProfit: params.takeProfit,
          partialTpTaken: Boolean(params.partialTpTaken),
          breakevenArmed: Boolean(params.breakevenArmed),
          realizedPnlUsd: params.realizedPnlUsd ?? 0,
          unrealizedPnlUsd: params.unrealizedPnlUsd ?? 0,
          slOrderId: params.slOrderId ?? null,
          tpOrderId: params.tpOrderId ?? null,
          closedAt: params.status === 'CLOSED' ? now : null,
          updatedAt: now,
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database bot position upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function recordBotAuditLog(params: {
  userId?: number | null;
  eventType: string;
  severity?: string;
  symbol?: string | null;
  summary: string;
  payload?: Record<string, unknown> | null;
}) {
  if (!isCloudSqlConfigured()) return null;
  try {
    const result = await db
      .insert(botAuditLogs)
      .values({
        userId: params.userId ?? null,
        eventType: params.eventType,
        severity: params.severity || 'info',
        symbol: params.symbol ?? null,
        summary: params.summary,
        payload: params.payload ?? null,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database bot audit insert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function recordQuantBacktestRun(params: {
  userId?: number | null;
  symbol: string;
  timeframe: string;
  strategyModel: string;
  barsEvaluated: number;
  riskPerTradePct: number;
  totalTrades: number;
  winRatePct: number;
  profitFactor: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  p95DrawdownPct: number;
  riskOfRuin25Pct: number;
  sharpeRatio: number;
  propFirmStatus: string;
}) {
  if (!isCloudSqlConfigured()) return null;
  try {
    const result = await db
      .insert(botBacktestRuns)
      .values({
        userId: params.userId ?? null,
        symbol: params.symbol,
        timeframe: params.timeframe,
        strategyModel: params.strategyModel,
        barsEvaluated: params.barsEvaluated,
        riskPerTradePct: params.riskPerTradePct,
        totalTrades: params.totalTrades,
        winRatePct: params.winRatePct,
        profitFactor: params.profitFactor,
        netReturnPct: params.netReturnPct,
        maxDrawdownPct: params.maxDrawdownPct,
        p95DrawdownPct: params.p95DrawdownPct,
        riskOfRuin25Pct: params.riskOfRuin25Pct,
        sharpeRatio: params.sharpeRatio,
        propFirmStatus: params.propFirmStatus,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database backtest run insert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function listVerifiedMarketplaceStrategies() {
  if (!isCloudSqlConfigured()) return [];
  try {
    return await db
      .select()
      .from(marketplaceStrategies)
      .where(eq(marketplaceStrategies.isVerified, true))
      .orderBy(desc(marketplaceStrategies.verifiedProfitFactor))
      .limit(50);
  } catch (error) {
    console.error('Database marketplace strategies query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
