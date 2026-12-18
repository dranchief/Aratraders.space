/**
 * Ahraxhy Bot — Dedicated 24/7 Always-On Worker Entrypoint
 * --------------------------------------------------------
 * Deploy this standalone process on a dedicated VPS / Cloud Run (min-instances=1)
 * with Redis + PostgreSQL + a Static Egress IP (AHRAXHY_STATIC_EGRESS_IP) so
 * live trades, trailing SL, auto-breakeven, partial TP, order reconciliation,
 * and Prop-Firm floating equity guards never sleep when the browser closes.
 *
 * Run: npx tsx server/ahraxhyWorker.ts
 */
import express from 'express';
import {
  realtimeMarketStream,
  startInstitutionalServerDaemon,
} from './ahraxhyInstitutionalCore.ts';

const WORKER_PORT = Number(process.env.AHRAXHY_WORKER_PORT || 4040);

startInstitutionalServerDaemon({
  verifySession: () => null,
});

const workerApp = express();
workerApp.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'ahraxhy-24-7-worker',
    uptimeSec: Math.round(process.uptime()),
    staticEgressIp: process.env.AHRAXHY_STATIC_EGRESS_IP || 'unconfigured',
    websocket: realtimeMarketStream.getSnapshot(),
  });
});

workerApp.listen(WORKER_PORT, '0.0.0.0', () => {
  console.log(`[Ahraxhy 24/7 Worker] Autonomous reconciliation & WebSocket daemon listening on :${WORKER_PORT}`);
});
