import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  role: text('role').notNull().default('trader'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const botAccounts = pgTable('bot_accounts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  executionMode: text('execution_mode').notNull().default('paper'),
  equityUsd: doublePrecision('equity_usd').notNull().default(10000),
  peakEquityUsd: doublePrecision('peak_equity_usd').notNull().default(10000),
  dailyStartEquityUsd: doublePrecision('daily_start_equity_usd').notNull().default(10000),
  riskPerTradePct: doublePrecision('risk_per_trade_pct').notNull().default(0.35),
  maxLeverage: doublePrecision('max_leverage').notNull().default(5),
  propFirmDailyLossLimitPct: doublePrecision('prop_firm_daily_loss_limit_pct').notNull().default(4),
  propFirmMaxDrawdownPct: doublePrecision('prop_firm_max_drawdown_pct').notNull().default(8),
  killSwitchTripped: boolean('kill_switch_tripped').notNull().default(false),
  killSwitchReason: text('kill_switch_reason'),
  lastReconciledAt: timestamp('last_reconciled_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const botPositions = pgTable('bot_positions', {
  id: serial('id').primaryKey(),
  externalId: text('external_id').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  exchange: text('exchange').notNull().default('binance_paper'),
  marketType: text('market_type').notNull().default('crypto'),
  symbol: text('symbol').notNull(),
  side: text('side').notNull(),
  status: text('status').notNull().default('OPEN'),
  entryPrice: doublePrecision('entry_price').notNull(),
  markPrice: doublePrecision('mark_price').notNull(),
  quantity: doublePrecision('quantity').notNull(),
  notionalUsd: doublePrecision('notional_usd').notNull(),
  leverage: doublePrecision('leverage').notNull().default(1),
  stopLoss: doublePrecision('stop_loss').notNull(),
  takeProfit: doublePrecision('take_profit').notNull(),
  partialTpTaken: boolean('partial_tp_taken').notNull().default(false),
  breakevenArmed: boolean('breakeven_armed').notNull().default(false),
  realizedPnlUsd: doublePrecision('realized_pnl_usd').notNull().default(0),
  unrealizedPnlUsd: doublePrecision('unrealized_pnl_usd').notNull().default(0),
  exchangeOrderId: text('exchange_order_id'),
  slOrderId: text('sl_order_id'),
  tpOrderId: text('tp_order_id'),
  metadata: jsonb('metadata'),
  openedAt: timestamp('opened_at').defaultNow().notNull(),
  closedAt: timestamp('closed_at'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const botAuditLogs = pgTable('bot_audit_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  eventType: text('event_type').notNull(),
  severity: text('severity').notNull().default('info'),
  symbol: text('symbol'),
  summary: text('summary').notNull(),
  payload: jsonb('payload'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const botBacktestRuns = pgTable('bot_backtest_runs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  symbol: text('symbol').notNull(),
  timeframe: text('timeframe').notNull(),
  strategyModel: text('strategy_model').notNull(),
  barsEvaluated: integer('bars_evaluated').notNull(),
  riskPerTradePct: doublePrecision('risk_per_trade_pct').notNull(),
  totalTrades: integer('total_trades').notNull(),
  winRatePct: doublePrecision('win_rate_pct').notNull(),
  profitFactor: doublePrecision('profit_factor').notNull(),
  netReturnPct: doublePrecision('net_return_pct').notNull(),
  maxDrawdownPct: doublePrecision('max_drawdown_pct').notNull(),
  p95DrawdownPct: doublePrecision('p95_drawdown_pct').notNull(),
  riskOfRuin25Pct: doublePrecision('risk_of_ruin_25_pct').notNull(),
  sharpeRatio: doublePrecision('sharpe_ratio').notNull().default(0),
  propFirmStatus: text('prop_firm_status').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const marketplaceStrategies = pgTable('marketplace_strategies', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  symbol: text('symbol').notNull(),
  timeframe: text('timeframe').notNull(),
  description: text('description').notNull(),
  verifiedSharpe: doublePrecision('verified_sharpe').notNull().default(0),
  verifiedWinRatePct: doublePrecision('verified_win_rate_pct').notNull().default(0),
  verifiedProfitFactor: doublePrecision('verified_profit_factor').notNull().default(0),
  verifiedMaxDrawdownPct: doublePrecision('verified_max_drawdown_pct').notNull().default(0),
  verifiedTrades: integer('verified_trades').notNull().default(0),
  riskPerTradePct: doublePrecision('risk_per_trade_pct').notNull().default(0.35),
  isVerified: boolean('is_verified').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ one, many }) => ({
  botAccount: one(botAccounts, {
    fields: [users.id],
    references: [botAccounts.userId],
  }),
  positions: many(botPositions),
  auditLogs: many(botAuditLogs),
  backtestRuns: many(botBacktestRuns),
  strategies: many(marketplaceStrategies),
}));

export const botAccountsRelations = relations(botAccounts, ({ one }) => ({
  user: one(users, {
    fields: [botAccounts.userId],
    references: [users.id],
  }),
}));

export const botPositionsRelations = relations(botPositions, ({ one }) => ({
  user: one(users, {
    fields: [botPositions.userId],
    references: [users.id],
  }),
}));

export const botAuditLogsRelations = relations(botAuditLogs, ({ one }) => ({
  user: one(users, {
    fields: [botAuditLogs.userId],
    references: [users.id],
  }),
}));

export const botBacktestRunsRelations = relations(botBacktestRuns, ({ one }) => ({
  user: one(users, {
    fields: [botBacktestRuns.userId],
    references: [users.id],
  }),
}));

export const marketplaceStrategiesRelations = relations(marketplaceStrategies, ({ one }) => ({
  author: one(users, {
    fields: [marketplaceStrategies.userId],
    references: [users.id],
  }),
}));
