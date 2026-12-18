import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { SystemTelemetrySnapshot } from './aiCouncilEngine.ts';

export type LiveScreenshotViewType =
  | 'admin_dashboard'
  | 'treasury'
  | 'partners'
  | 'users_cards'
  | 'user_profile'
  | 'activity_errors'
  | 'legal_verdicts';

export interface CouncilMessageScreenshot {
  id: string;
  view: LiveScreenshotViewType;
  title: string;
  caption: string;
  width: number;
  height: number;
  createdAt: number;
}

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'data', 'council-screenshots');
const MAX_STORED_SCREENSHOTS = 60;
const SHOT_WIDTH = 960;
const SHOT_HEIGHT = 640;

export function getCouncilScreenshotDir(): string {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  return SCREENSHOT_DIR;
}

export function resolveConfinedScreenshotPath(screenshotId: string): string | null {
  const cleanId = String(screenshotId || '').trim();
  if (!/^shot_[0-9]+_[a-f0-9]{8}$/.test(cleanId)) {
    return null;
  }
  const baseDir = getCouncilScreenshotDir();
  const resolved = path.resolve(baseDir, `${cleanId}.svg`);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function esc(value: unknown, maxLen = 84): string {
  const str = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  const clipped = str.length > maxLen ? `${str.slice(0, Math.max(1, maxLen - 1))}…` : str;
  return clipped
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtUsd(value?: number): string {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtShortAddr(addr?: string): string {
  const s = String(addr || '').trim();
  if (s.length <= 16) return s || '—';
  return `${s.slice(0, 8)}...${s.slice(-6)}`;
}

function fmtTimeUtc(ts?: number): string {
  try {
    const d = new Date(ts || Date.now());
    return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  } catch {
    return 'LIVE UTC';
  }
}

function statusPillColors(status: string): { bg: string; fg: string; border: string } {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'active' || s === 'healthy' || s === 'on') {
    return { bg: '#064E3B', fg: '#34D399', border: '#10B981' };
  }
  if (s === 'suspended' || s === 'pending' || s === 'pending_review' || s === 'warning' || s === 'moderate') {
    return { bg: '#451A03', fg: '#FBBF24', border: '#F59E0B' };
  }
  if (s === 'rejected' || s === 'blocked' || s === 'frozen' || s === 'critical' || s === 'severe') {
    return { bg: '#4C0519', fg: '#FB7185', border: '#F43F5E' };
  }
  return { bg: '#1E293B', fg: '#94A3B8', border: '#475569' };
}

function renderStatusBadge(x: number, y: number, label: string, status: string, width = 104): string {
  const c = statusPillColors(status);
  return `
    <rect x="${x}" y="${y}" width="${width}" height="22" rx="11" fill="${c.bg}" stroke="${c.border}" stroke-opacity="0.55" stroke-width="1"/>
    <text x="${x + width / 2}" y="${y + 15}" text-anchor="middle" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="700" fill="${c.fg}">${esc(label.toUpperCase(), 16)}</text>
  `;
}

function renderKpiCard(
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  sub: string,
  accent: string
): string {
  return `
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#141024" stroke="#F59E0B" stroke-opacity="0.18" stroke-width="1"/>
    <rect x="${x}" y="${y}" width="4" height="${h}" rx="2" fill="${accent}"/>
    <text x="${x + 16}" y="${y + 24}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10.5" font-weight="700" letter-spacing="0.8" fill="#94A3B8">${esc(label.toUpperCase(), 28)}</text>
    <text x="${x + 16}" y="${y + 56}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="22" font-weight="800" fill="#F8FAFC">${esc(value, 22)}</text>
    <text x="${x + 16}" y="${y + 77}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" fill="#CBD5E1">${esc(sub, 34)}</text>
  `;
}

function wrapFrame(title: string, subtitle: string, tabLabel: string, capturedAt: number, bodySvg: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" viewBox="0 0 ${SHOT_WIDTH} ${SHOT_HEIGHT}">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0B0714"/>
      <stop offset="55%" stop-color="#110C1F"/>
      <stop offset="100%" stop-color="#0B141A"/>
    </linearGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#F59E0B"/>
      <stop offset="100%" stop-color="#FDE047"/>
    </linearGradient>
    <linearGradient id="treasuryCardGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1F170A"/>
      <stop offset="50%" stop-color="#2D200B"/>
      <stop offset="100%" stop-color="#120D05"/>
    </linearGradient>
  </defs>

  <!-- Canvas Background -->
  <rect x="0" y="0" width="${SHOT_WIDTH}" height="${SHOT_HEIGHT}" fill="url(#bgGrad)"/>

  <!-- Browser / Live App Chrome Bar -->
  <rect x="0" y="0" width="${SHOT_WIDTH}" height="42" fill="#090611"/>
  <line x1="0" y1="42" x2="${SHOT_WIDTH}" y2="42" stroke="#FFFFFF" stroke-opacity="0.08"/>
  <circle cx="22" cy="21" r="5.5" fill="#EF4444" fill-opacity="0.85"/>
  <circle cx="40" cy="21" r="5.5" fill="#F59E0B" fill-opacity="0.85"/>
  <circle cx="58" cy="21" r="5.5" fill="#10B981" fill-opacity="0.85"/>

  <rect x="84" y="9" width="330" height="24" rx="12" fill="#1A142B" stroke="#FFFFFF" stroke-opacity="0.08"/>
  <circle cx="101" cy="21" r="4" fill="#10B981"/>
  <text x="113" y="25" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" fill="#E2E8F0">https://aratraders.space · LIVE ADMIN</text>

  <rect x="752" y="10" width="188" height="22" rx="11" fill="#064E3B" stroke="#10B981" stroke-opacity="0.5"/>
  <circle cx="767" cy="21" r="3.5" fill="#34D399"/>
  <text x="777" y="24.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" font-weight="700" fill="#A7F3D0">REAL SERVER CAPTURE</text>

  <!-- Founder Admin Dashboard Header -->
  <rect x="24" y="56" width="912" height="66" rx="16" fill="#151024" stroke="#F59E0B" stroke-opacity="0.22"/>
  <rect x="40" y="70" width="38" height="38" rx="10" fill="url(#goldGrad)"/>
  <text x="59" y="95" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="18" font-weight="900" fill="#120D05">SW</text>
  <text x="92" y="86" font-family="ui-sans-serif, system-ui, sans-serif" font-size="17" font-weight="800" fill="#FFFFFF">${esc(title, 56)}</text>
  <text x="92" y="106" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" fill="#94A3B8">${esc(subtitle, 78)}</text>

  <rect x="742" y="72" width="178" height="34" rx="10" fill="#0B141A" stroke="#00A884" stroke-opacity="0.45"/>
  <text x="831" y="93" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="700" fill="#34D399">${esc(tabLabel.toUpperCase(), 22)}</text>

  <!-- Main Live Data Canvas -->
  ${bodySvg}

  <!-- Verified Footer Stamp -->
  <line x1="24" y1="606" x2="936" y2="606" stroke="#FFFFFF" stroke-opacity="0.08"/>
  <text x="24" y="626" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#64748B">SafeWallet Institutional AI Council · 100% Real Verified Live Telemetry (Zero Demo)</text>
  <text x="936" y="626" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#94A3B8">Captured: ${esc(fmtTimeUtc(capturedAt), 30)}</text>
</svg>`;
}

function buildAdminDashboardBody(snap: SystemTelemetrySnapshot): string {
  const m = snap.metrics;
  const rt = snap.serverRuntime;
  const kpis = [
    renderKpiCard(
      24,
      138,
      216,
      92,
      'Admin Treasury',
      fmtUsd(snap.treasuryCard?.balanceUsd || 0),
      `Revenue: ${fmtUsd(snap.treasuryCard?.totalRevenueCollectedUsd || 0)}`,
      '#F59E0B'
    ),
    renderKpiCard(
      256,
      138,
      216,
      92,
      'Users & SW88 Cards',
      `${m.totalUsers} / ${m.totalCards}`,
      `Liquidity: ${fmtUsd(m.totalRealLiquidityUsd)}`,
      '#10B981'
    ),
    renderKpiCard(
      488,
      138,
      216,
      92,
      'Global Partners',
      `${m.totalPartners} Total`,
      `${m.approvedPartners} Appr · ${m.pendingPartners} Pend · ${m.suspendedPartners} Susp`,
      '#3B82F6'
    ),
    renderKpiCard(
      720,
      138,
      216,
      92,
      'Live Server Health',
      `${snap.unresolvedErrors.length} Errors`,
      `Uptime ${rt?.serverUptimeMinutes ?? 0}m · ${rt?.memoryUsedMb ?? 0} MB`,
      snap.unresolvedErrors.length > 0 ? '#EF4444' : '#00A884'
    ),
  ].join('\n');

  // Left Panel: Active Partners
  const partners = snap.partnersSummary.slice(0, 5);
  const partnerRows =
    partners.length === 0
      ? `<text x="42" y="316" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" fill="#64748B">No registered partners in live ledger yet.</text>`
      : partners
          .map((p, idx) => {
            const ry = 294 + idx * 54;
            return `
              <rect x="38" y="${ry}" width="424" height="46" rx="10" fill="#1C1630" stroke="#FFFFFF" stroke-opacity="0.06"/>
              <text x="50" y="${ry + 19}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" font-weight="700" fill="#F8FAFC">${esc(p.businessName, 26)}</text>
              <text x="50" y="${ry + 36}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#94A3B8">${esc(p.countryCode, 6)} · Daily ${fmtUsd(p.dailyVolumeLimitUsd)} · Payouts ${fmtUsd(p.totalPayoutsUsd)}</text>
              ${renderStatusBadge(354, ry + 12, p.status, p.status, 98)}
            `;
          })
          .join('\n');

  // Right Panel: Cards & Recent Global Activity
  const cards = snap.cardsSummary.slice(0, 5);
  const cardRows =
    cards.length === 0
      ? `<text x="506" y="316" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" fill="#64748B">No SW88 cards issued yet.</text>`
      : cards
          .map((c, idx) => {
            const ry = 294 + idx * 54;
            const st = c.frozen ? 'frozen' : 'active';
            return `
              <rect x="500" y="${ry}" width="422" height="46" rx="10" fill="#1C1630" stroke="#FFFFFF" stroke-opacity="0.06"/>
              <text x="512" y="${ry + 19}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" font-weight="700" fill="#F8FAFC">${esc(c.cardholderName, 22)} · ${esc(c.maskedPan, 20)}</text>
              <text x="512" y="${ry + 36}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#94A3B8">${esc(c.planTier.toUpperCase(), 14)} · Bal ${fmtUsd(c.balanceUsd)} · ${fmtShortAddr(c.ownerWallet)}</text>
              ${renderStatusBadge(822, ry + 12, c.isPermanentTreasury ? 'TREASURY' : st, c.isPermanentTreasury ? 'approved' : st, 88)}
            `;
          })
          .join('\n');

  return `
    ${kpis}
    <rect x="24" y="248" width="452" height="342" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="276" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="800" letter-spacing="0.8" fill="#FBBF24">REGISTERED PARTNERS (${snap.partnersSummary.length})</text>
    ${partnerRows}

    <rect x="488" y="248" width="448" height="342" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="506" y="276" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="800" letter-spacing="0.8" fill="#34D399">ACTIVE SW88 CARDS (${snap.cardsSummary.length}) · TRASH: ${m.trashCount}</text>
    ${cardRows}
  `;
}

function buildTreasuryBody(snap: SystemTelemetrySnapshot): string {
  const tc = snap.treasuryCard;
  const entries = tc?.recentRevenueSummary?.slice(0, 6) || [];
  const ledgerRows =
    entries.length === 0
      ? `
        <rect x="40" y="392" width="880" height="58" rx="12" fill="#1B152C" stroke="#FFFFFF" stroke-opacity="0.06"/>
        <text x="480" y="426" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="13" fill="#94A3B8">Real Balance is $0.00 — Zero verified fee or profit inflows recorded yet.</text>
      `
      : entries
          .map((e, idx) => {
            const ry = 382 + idx * 34;
            return `
              <rect x="40" y="${ry}" width="880" height="29" rx="7" fill="#1B152C"/>
              <text x="54" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" fill="#FBBF24">${esc(e.sourceType.toUpperCase(), 20)}</text>
              <text x="230" y="${ry + 19}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" fill="#E2E8F0">${esc(e.description, 52)}</text>
              <text x="740" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700" fill="#34D399">+${fmtUsd(e.amountUsd)}</text>
              <text x="908" y="${ry + 19}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#94A3B8">${esc(fmtTimeUtc(e.createdAt).slice(5, 16), 16)}</text>
            `;
          })
          .join('\n');

  return `
    <!-- Visual Permanent Admin Treasury Card -->
    <rect x="24" y="138" width="470" height="202" rx="18" fill="url(#treasuryCardGrad)" stroke="#F59E0B" stroke-opacity="0.6" stroke-width="1.5"/>
    <text x="46" y="168" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="800" letter-spacing="1.2" fill="#FBBF24">SAFEWALLET PERMANENT ADMIN TREASURY CARD</text>
    <text x="46" y="218" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="24" font-weight="800" letter-spacing="2" fill="#FFFBEB">${esc(tc?.maskedPan || 'SW88 •••• •••• —', 26)}</text>
    <text x="46" y="256" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" fill="#D97706">AVAILABLE REAL BALANCE</text>
    <text x="46" y="290" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="30" font-weight="800" fill="#34D399">${fmtUsd(tc?.balanceUsd || 0)}</text>
    <text x="46" y="322" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#FDE68A">ON-CHAIN: ${esc(fmtShortAddr(tc?.onChainAddress || 'Not configured'), 28)}</text>
    ${renderStatusBadge(374, 152, tc?.frozen ? 'FROZEN' : 'PERMANENT', tc?.frozen ? 'frozen' : 'approved', 102)}

    <!-- Treasury Metrics Right Column -->
    ${renderKpiCard(514, 138, 422, 94, 'Total Revenue Collected', fmtUsd(tc?.totalRevenueCollectedUsd || 0), `Verified Ledger Entries: ${tc?.recentRevenueEntriesCount || 0}`, '#10B981')}
    ${renderKpiCard(514, 246, 422, 94, 'Platform Liquidity & Receivables', fmtUsd(snap.metrics.totalRealLiquidityUsd), `Partner Receivable: ${fmtUsd(snap.metrics.totalPlatformReceivableUsd)} · Pending Payouts: ${snap.metrics.pendingPartnerPayoutsCount}`, '#3B82F6')}

    <!-- Recent Revenue Ledger -->
    <rect x="24" y="352" width="912" height="240" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="374" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="800" letter-spacing="0.8" fill="#FBBF24">VERIFIED TREASURY REVENUE LEDGER (REAL FUNDS ONLY)</text>
    ${ledgerRows}
  `;
}

function buildPartnersBody(snap: SystemTelemetrySnapshot, partnerFilter?: string): string {
  const filterLower = String(partnerFilter || '').trim().toLowerCase();
  const list = filterLower
    ? snap.partnersSummary.filter(
        (p) =>
          p.id.toLowerCase().includes(filterLower) ||
          p.businessName.toLowerCase().includes(filterLower) ||
          p.contactEmail.toLowerCase().includes(filterLower)
      )
    : snap.partnersSummary;
  const shown = (list.length > 0 ? list : snap.partnersSummary).slice(0, 4);

  const cards =
    shown.length === 0
      ? `
        <rect x="24" y="150" width="912" height="120" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
        <text x="480" y="216" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="14" fill="#94A3B8">No active partners registered in SafeWallet Admin Dashboard.</text>
      `
      : shown
          .map((p, idx) => {
            const ry = 140 + idx * 112;
            return `
              <rect x="24" y="${ry}" width="912" height="100" rx="14" fill="#141024" stroke="#FFFFFF" stroke-opacity="0.1"/>
              <text x="44" y="${ry + 28}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="16" font-weight="800" fill="#FFFFFF">${esc(p.businessName, 36)}</text>
              ${renderStatusBadge(330, ry + 11, p.status, p.status, 108)}
              ${renderStatusBadge(448, ry + 11, p.allowPlatformBalanceWithdrawals ? 'WD: ON' : 'WD: OFF', p.allowPlatformBalanceWithdrawals ? 'approved' : 'suspended', 82)}
              <text x="916" y="${ry + 27}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#94A3B8">ID: ${esc(p.id, 26)}</text>

              <text x="44" y="${ry + 53}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" fill="#CBD5E1">${esc(p.websiteUrl, 34)}  ·  ${esc(p.contactEmail, 28)}  ·  ${esc(p.countryCode, 6)} / ${esc(p.category, 16)}</text>
              <text x="44" y="${ry + 76}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" fill="#94A3B8">Treasury: ${esc(p.treasuryCardNumber || '—', 22)}  ·  Daily: ${fmtUsd(p.dailyVolumeLimitUsd)}  ·  Max Tx: ${fmtUsd(p.maxSingleTxUsd)}  ·  Charges: ${fmtUsd(p.totalChargesUsd)}  ·  Payouts: ${fmtUsd(p.totalPayoutsUsd)}  ·  Fraud: ${p.blockedFraudCount}</text>
            `;
          })
          .join('\n');

  return cards;
}

function buildUsersCardsBody(snap: SystemTelemetrySnapshot): string {
  const m = snap.metrics;
  const topBar = [
    renderKpiCard(24, 136, 216, 82, 'Registered Users', String(m.totalUsers), `Blocked: ${m.blockedWalletsCount}`, '#10B981'),
    renderKpiCard(256, 136, 216, 82, 'Active SW88 Cards', String(m.totalCards), `Frozen: ${m.frozenCards}`, '#3B82F6'),
    renderKpiCard(488, 136, 216, 82, 'Real Liquidity', fmtUsd(m.totalRealLiquidityUsd), 'Verified On-Chain Only', '#F59E0B'),
    renderKpiCard(720, 136, 216, 82, 'Admin Trash', String(m.trashCount), 'Deleted Cards/Partners', '#A855F7'),
  ].join('\n');

  const users = snap.usersSummary.slice(0, 4);
  const userRows =
    users.length === 0
      ? `<text x="42" y="294" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" fill="#64748B">No user wallets recorded yet.</text>`
      : users
          .map((u, idx) => {
            const ry = 272 + idx * 36;
            const st = u.blocked ? 'blocked' : 'active';
            return `
              <rect x="38" y="${ry}" width="884" height="30" rx="7" fill="#1C1630"/>
              <text x="50" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700" fill="#F8FAFC">${esc(fmtShortAddr(u.walletAddress), 24)}${u.isAdminFounder ? ' (FOUNDER)' : ''}</text>
              <text x="310" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#FBBF24">${esc(u.planTier.toUpperCase(), 14)}</text>
              <text x="440" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#CBD5E1">Cards: ${u.cardsCount}</text>
              <text x="530" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#34D399">Bal: ${fmtUsd(u.totalBalanceUsd)}</text>
              <text x="690" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#94A3B8">Warn: ${u.warningsCount}</text>
              ${renderStatusBadge(814, ry + 4, st, st, 98)}
            `;
          })
          .join('\n');

  const cards = snap.cardsSummary.slice(0, 4);
  const cardRows =
    cards.length === 0
      ? `<text x="42" y="486" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" fill="#64748B">No SW88 cards issued yet.</text>`
      : cards
          .map((c, idx) => {
            const ry = 460 + idx * 32;
            const st = c.frozen ? 'frozen' : 'active';
            return `
              <rect x="38" y="${ry}" width="884" height="27" rx="7" fill="#1C1630"/>
              <text x="50" y="${ry + 18}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" fill="#F8FAFC">${esc(c.maskedPan, 22)}</text>
              <text x="240" y="${ry + 18}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" fill="#E2E8F0">${esc(c.cardholderName, 22)}</text>
              <text x="430" y="${ry + 18}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#34D399">${fmtUsd(c.balanceUsd)}</text>
              <text x="550" y="${ry + 18}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#94A3B8">Limit/Day: ${fmtUsd(c.dailyLimitUsd)}</text>
              <text x="720" y="${ry + 18}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#94A3B8">${esc(c.planTier.toUpperCase(), 12)}</text>
              ${renderStatusBadge(822, ry + 2.5, c.isPermanentTreasury ? 'TREASURY' : st, c.isPermanentTreasury ? 'approved' : st, 90)}
            `;
          })
          .join('\n');

  return `
    ${topBar}
    <rect x="24" y="232" width="912" height="190" rx="14" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="256" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="0.8" fill="#34D399">WORLDWIDE USER WALLETS (${snap.usersSummary.length})</text>
    ${userRows}

    <rect x="24" y="432" width="912" height="162" rx="14" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="451" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="0.8" fill="#FBBF24">ISSUED SW88 CARDS (${snap.cardsSummary.length})</text>
    ${cardRows}
  `;
}

function buildUserProfileBody(snap: SystemTelemetrySnapshot, walletFilter?: string, cardFilter?: string): string {
  const wf = String(walletFilter || '').trim().toLowerCase();
  const cf = String(cardFilter || '').trim().toLowerCase();
  const targetUser =
    snap.usersSummary.find((u) => wf && u.walletAddress.toLowerCase().includes(wf)) ||
    snap.usersSummary[0];

  if (!targetUser) {
    return `
      <rect x="24" y="150" width="912" height="120" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
      <text x="480" y="216" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="14" fill="#94A3B8">No matching user account found in live ledger.</text>
    `;
  }

  const ownedCards = snap.cardsSummary.filter(
    (c) =>
      c.ownerWallet.toLowerCase() === targetUser.walletAddress.toLowerCase() ||
      (cf && (c.id.toLowerCase().includes(cf) || c.last4.includes(cf)))
  );
  const verdicts = snap.recentVerdicts
    .filter((v) => v.walletAddress.toLowerCase() === targetUser.walletAddress.toLowerCase())
    .slice(0, 4);

  const cardLines =
    ownedCards.length === 0
      ? `<text x="42" y="346" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" fill="#64748B">This user currently has 0 SW88 cards.</text>`
      : ownedCards
          .slice(0, 4)
          .map((c, idx) => {
            const ry = 324 + idx * 42;
            const st = c.frozen ? 'frozen' : 'active';
            return `
              <rect x="38" y="${ry}" width="884" height="35" rx="8" fill="#1C1630"/>
              <text x="52" y="${ry + 22}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" fill="#F8FAFC">${esc(c.maskedPan, 24)} · ${esc(c.cardholderName, 22)}</text>
              <text x="470" y="${ry + 22}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="#34D399">${fmtUsd(c.balanceUsd)}</text>
              <text x="610" y="${ry + 22}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#94A3B8">Daily ${fmtUsd(c.dailyLimitUsd)}</text>
              ${renderStatusBadge(814, ry + 6.5, c.isPermanentTreasury ? 'TREASURY' : st, c.isPermanentTreasury ? 'approved' : st, 96)}
            `;
          })
          .join('\n');

  const verdictLines =
    verdicts.length === 0
      ? `<text x="42" y="556" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" fill="#34D399">Clean Compliance Record — Zero disciplinary verdicts issued against this wallet.</text>`
      : verdicts
          .slice(0, 2)
          .map((v, idx) => {
            const ry = 534 + idx * 28;
            return `
              <text x="42" y="${ry + 16}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" fill="#FDA4AF">[${esc(v.severity.toUpperCase(), 10)}] ${esc(v.verdictAction, 20)} — ${esc(v.offense, 56)}</text>
            `;
          })
          .join('\n');

  return `
    <rect x="24" y="138" width="912" height="132" rx="16" fill="#141024" stroke="#F59E0B" stroke-opacity="0.25"/>
    <text x="44" y="168" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="800" letter-spacing="0.9" fill="#FBBF24">USER WALLET FORENSIC DOSSIER</text>
    <text x="44" y="198" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="16" font-weight="800" fill="#FFFFFF">${esc(targetUser.walletAddress, 48)}</text>
    ${renderStatusBadge(806, 154, targetUser.blocked ? 'BLOCKED' : 'ACTIVE', targetUser.blocked ? 'blocked' : 'approved', 108)}
    <text x="44" y="230" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" fill="#CBD5E1">Plan: ${esc(targetUser.planTier.toUpperCase(), 16)}  ·  Balance: ${fmtUsd(targetUser.totalBalanceUsd)}  ·  Funded: ${fmtUsd(targetUser.totalFundedUsd)}  ·  Spent: ${fmtUsd(targetUser.totalSpentUsd)}</text>
    <text x="44" y="254" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" fill="#94A3B8">Warnings: ${targetUser.warningsCount}  ·  Cards: ${targetUser.cardsCount}${targetUser.blockedReason ? `  ·  Block Reason: ${esc(targetUser.blockedReason, 42)}` : ''}</text>

    <rect x="24" y="284" width="912" height="214" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="309" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="0.8" fill="#34D399">OWNED SW88 CARDS (${ownedCards.length})</text>
    ${cardLines}

    <rect x="24" y="510" width="912" height="84" rx="14" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="530" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="800" letter-spacing="0.8" fill="#F472B6">DISCIPLINARY VERDICT HISTORY (${verdicts.length})</text>
    ${verdictLines}
  `;
}

function buildActivityErrorsBody(snap: SystemTelemetrySnapshot): string {
  const activities = (snap.recentGlobalActivities || []).slice(0, 6);
  const errors = snap.unresolvedErrors.slice(0, 5);
  const rt = snap.serverRuntime;

  const actRows =
    activities.length === 0
      ? `<text x="42" y="206" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" fill="#64748B">Waiting for live worldwide user/card/partner activity events...</text>`
      : activities
          .map((a, idx) => {
            const ry = 180 + idx * 64;
            return `
              <rect x="38" y="${ry}" width="444" height="56" rx="10" fill="#1C1630" stroke="#FFFFFF" stroke-opacity="0.06"/>
              <text x="50" y="${ry + 19}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="700" fill="#F8FAFC">${esc(a.title, 34)}</text>
              <text x="470" y="${ry + 18}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#34D399">${esc(a.region || 'GLOBAL', 10)}</text>
              <text x="50" y="${ry + 35}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10.5" fill="#CBD5E1">${esc(a.summary, 58)}</text>
              <text x="50" y="${ry + 49}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" fill="#94A3B8">AI: ${esc(a.aiVerdictNote, 62)}</text>
            `;
          })
          .join('\n');

  const errRows =
    errors.length === 0
      ? `
        <rect x="524" y="264" width="398" height="74" rx="12" fill="#064E3B" fill-opacity="0.4" stroke="#10B981" stroke-opacity="0.4"/>
        <text x="723" y="297" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="14" font-weight="800" fill="#34D399">ZERO ACTIVE SYSTEM ERRORS</text>
        <text x="723" y="319" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" fill="#A7F3D0">All SafeWallet APIs &amp; settlement rails are healthy.</text>
      `
      : errors
          .map((e, idx) => {
            const ry = 264 + idx * 60;
            return `
              <rect x="524" y="${ry}" width="398" height="52" rx="10" fill="#2A121D" stroke="#F43F5E" stroke-opacity="0.4"/>
              <text x="536" y="${ry + 19}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700" fill="#FDA4AF">[${esc(e.code, 22)}] ×${e.count}</text>
              <text x="536" y="${ry + 36}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10.5" fill="#FECDD3">${esc(e.endpoint, 24)} — ${esc(e.message, 32)}</text>
            `;
          })
          .join('\n');

  return `
    <rect x="24" y="138" width="472" height="456" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="164" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="800" letter-spacing="0.8" fill="#34D399">WORLDWIDE LIVE ACTIVITY WATCH (${activities.length})</text>
    ${actRows}

    ${renderKpiCard(510, 138, 426, 86, 'Server Runtime', `Uptime ${rt?.serverUptimeMinutes ?? 0}m · ${rt?.memoryUsedMb ?? 0} MB`, `Transfers: ${rt?.totalCardTransfersCount ?? 0} · On-Chain Tx: ${rt?.verifiedOnChainTxCount ?? 0}`, '#3B82F6')}

    <rect x="510" y="236" width="426" height="358" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="528" y="256" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" font-weight="800" letter-spacing="0.8" fill="${errors.length > 0 ? '#FB7185' : '#34D399'}">UNRESOLVED SERVER ERRORS (${snap.unresolvedErrors.length})</text>
    ${errRows}
  `;
}

function buildLegalVerdictsBody(snap: SystemTelemetrySnapshot): string {
  const lp = snap.legalPolicySummary;
  const verdicts = snap.recentVerdicts.slice(0, 5);
  const verdictRows =
    verdicts.length === 0
      ? `<text x="42" y="346" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12.5" fill="#34D399">No disciplinary verdicts issued yet — zero active violations.</text>`
      : verdicts
          .map((v, idx) => {
            const ry = 318 + idx * 50;
            return `
              <rect x="38" y="${ry}" width="884" height="42" rx="9" fill="#1C1630"/>
              <text x="52" y="${ry + 18}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700" fill="#F8FAFC">${esc(fmtShortAddr(v.walletAddress), 22)} · ${esc(v.verdictAction.toUpperCase(), 20)}</text>
              <text x="52" y="${ry + 34}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10.5" fill="#CBD5E1">${esc(v.offense, 74)}</text>
              ${renderStatusBadge(814, ry + 10, v.severity, v.severity, 96)}
            `;
          })
          .join('\n');

  return `
    <rect x="24" y="138" width="912" height="126" rx="16" fill="#141024" stroke="#10B981" stroke-opacity="0.35"/>
    <text x="44" y="166" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" font-weight="800" letter-spacing="0.9" fill="#34D399">LIVE SAFEWALLET PRIVACY POLICY &amp; TERMS · VERSION ${esc(lp.version, 10)}</text>
    <text x="44" y="196" font-family="ui-sans-serif, system-ui, sans-serif" font-size="16" font-weight="800" fill="#FFFFFF">${esc(lp.title, 62)}</text>
    <text x="44" y="222" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11.5" fill="#CBD5E1">${esc(lp.summary, 94)}</text>
    <text x="44" y="246" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#94A3B8">Effective: ${esc(lp.effectiveDate, 16)} · Updated By: ${esc(lp.updatedBy, 24)} · Trash Archive Items: ${snap.metrics.trashCount}</text>

    <rect x="24" y="278" width="912" height="314" rx="16" fill="#130E22" stroke="#FFFFFF" stroke-opacity="0.09"/>
    <text x="42" y="304" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="800" letter-spacing="0.8" fill="#F472B6">INSTANT DISCIPLINARY VERDICTS LOG (${snap.recentVerdicts.length})</text>
    ${verdictRows}
  `;
}

function pruneOldScreenshots(): void {
  try {
    const dir = getCouncilScreenshotDir();
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('shot_') && f.endsWith('.svg'))
      .map((f) => ({
        name: f,
        fullPath: path.join(dir, f),
        mtime: fs.statSync(path.join(dir, f)).mtimeMs,
      }))
      .sort((a, b) => b.mtime - a.mtime);

    for (const stale of files.slice(MAX_STORED_SCREENSHOTS)) {
      fs.unlinkSync(stale.fullPath);
    }
  } catch {
    // Ignore prune errors
  }
}

export function captureLiveCouncilScreenshot(params: {
  snapshot: SystemTelemetrySnapshot;
  view: LiveScreenshotViewType;
  customTitle?: string;
  caption?: string;
  partnerFilter?: string;
  walletFilter?: string;
  cardFilter?: string;
}): CouncilMessageScreenshot {
  const now = Date.now();
  const id = `shot_${now}_${randomBytes(4).toString('hex')}`;

  let title = params.customTitle?.trim() || 'SafeWallet Founder Admin Dashboard';
  let subtitle = 'Live Server Telemetry Snapshot · aratraders.space';
  let tabLabel = 'ADMIN OVERVIEW';
  let bodySvg = '';

  switch (params.view) {
    case 'treasury':
      title = params.customTitle?.trim() || 'Permanent Admin Treasury & Revenue Ledger';
      subtitle = 'Real Verified Fee & Profit Settlement Account (Zero Demo Funds)';
      tabLabel = 'TREASURY LEDGER';
      bodySvg = buildTreasuryBody(params.snapshot);
      break;
    case 'partners':
      title = params.customTitle?.trim() || 'Global Partners & Merchant Settlement Rails';
      subtitle = 'Live Partner Statuses, Daily Limits, Withdrawals & Fraud Telemetry';
      tabLabel = 'PARTNERS CONTROL';
      bodySvg = buildPartnersBody(params.snapshot, params.partnerFilter);
      break;
    case 'users_cards':
      title = params.customTitle?.trim() || 'Worldwide Users & SW88 Cards Registry';
      subtitle = 'Live Global User Wallets, VIP Plans, Issued Cards & Real Balances';
      tabLabel = 'USERS & CARDS';
      bodySvg = buildUsersCardsBody(params.snapshot);
      break;
    case 'user_profile':
      title = params.customTitle?.trim() || 'Forensic User Account Inspection';
      subtitle = 'Direct Wallet Controls, Owned SW88 Cards & Disciplinary History';
      tabLabel = 'USER INSPECTION';
      bodySvg = buildUserProfileBody(params.snapshot, params.walletFilter, params.cardFilter);
      break;
    case 'activity_errors':
      title = params.customTitle?.trim() || 'Worldwide Live Activity & Server Health';
      subtitle = '24/7 7-Expert Activity Watch, Runtime Metrics & Error Monitor';
      tabLabel = 'LIVE WATCH';
      bodySvg = buildActivityErrorsBody(params.snapshot);
      break;
    case 'legal_verdicts':
      title = params.customTitle?.trim() || 'Privacy Policy Governance & Instant Verdicts';
      subtitle = 'Published SafeWallet Legal Policy & User Compliance Rulings';
      tabLabel = 'GOVERNANCE';
      bodySvg = buildLegalVerdictsBody(params.snapshot);
      break;
    case 'admin_dashboard':
    default:
      title = params.customTitle?.trim() || 'SafeWallet Founder Admin Control Dashboard';
      subtitle = 'Master Live View: Treasury, Users, SW88 Cards, Partners & Server Health';
      tabLabel = 'MASTER DASHBOARD';
      bodySvg = buildAdminDashboardBody(params.snapshot);
      break;
  }

  const svg = wrapFrame(title, subtitle, tabLabel, now, bodySvg);
  const targetPath = resolveConfinedScreenshotPath(id);
  if (!targetPath) {
    throw new Error('Failed to generate safe screenshot path.');
  }
  fs.writeFileSync(targetPath, svg, 'utf-8');
  pruneOldScreenshots();

  return {
    id,
    view: params.view,
    title: title.slice(0, 110),
    caption:
      String(params.caption || '').trim().slice(0, 220) ||
      `${title} — captured live at ${fmtTimeUtc(now)}`,
    width: SHOT_WIDTH,
    height: SHOT_HEIGHT,
    createdAt: now,
  };
}
