import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

export interface CpanelBridgeConfigStatus {
  configured: boolean;
  host: string | null;
  username: string | null;
  port: number;
  passengerRestartAvailable: boolean;
  restartFilePath: string;
}

export interface CpanelServerHealthSnapshot {
  ok: boolean;
  configured: boolean;
  host: string | null;
  checkedAt: string;
  passengerRestartReady: boolean;
  diskQuota?: {
    megabytesUsed: number | null;
    megabytesLimit: number | null;
    inodesUsed: number | null;
    inodesLimit: number | null;
  };
  resourceUsageSummary?: Array<{
    id: string;
    description: string;
    usage: string;
    maximum: string;
  }>;
  note: string;
}

function isDisallowedPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === '::1' ||
    h.startsWith('[') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(h)
  ) {
    return true;
  }
  return false;
}

function resolveValidatedCpanelConfig(): {
  ok: true;
  host: string;
  port: number;
  username: string;
  token: string;
} | { ok: false; reason: string } {
  const rawHost = String(process.env.CPANEL_HOST || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '');
  const username = String(process.env.CPANEL_USERNAME || '').trim();
  const token = String(process.env.CPANEL_API_TOKEN || '').trim();
  const port = Math.min(65535, Math.max(1, Number(process.env.CPANEL_PORT || 2083) || 2083));

  if (!rawHost || !username || !token) {
    return {
      ok: false,
      reason: 'Optional CPANEL_HOST, CPANEL_USERNAME, or CPANEL_API_TOKEN not configured in .env.',
    };
  }

  const hostOnly = rawHost.split(':')[0].toLowerCase();
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(hostOnly) || isDisallowedPrivateOrLocalHost(hostOnly)) {
    return {
      ok: false,
      reason: 'CPANEL_HOST must be a valid public HTTPS domain (e.g. server179.web-hosting.com).',
    };
  }

  if (!/^[a-zA-Z0-9._-]{2,64}$/.test(username)) {
    return { ok: false, reason: 'CPANEL_USERNAME format is invalid.' };
  }

  return { ok: true, host: hostOnly, port, username, token };
}

export function getCpanelBridgeStatus(): CpanelBridgeConfigStatus {
  const cfg = resolveValidatedCpanelConfig();
  const restartFile = path.resolve(WORKSPACE_ROOT, 'tmp', 'restart.txt');
  let writable = false;
  try {
    fs.accessSync(WORKSPACE_ROOT, fs.constants.W_OK);
    writable = true;
  } catch {
    writable = false;
  }

  return {
    configured: cfg.ok,
    host: cfg.ok ? cfg.host : null,
    username: cfg.ok ? cfg.username : null,
    port: cfg.ok ? cfg.port : 2083,
    passengerRestartAvailable: writable,
    restartFilePath: 'tmp/restart.txt',
  };
}

/**
 * Triggers cPanel Phusion Passenger zero-downtime live application reload
 * by creating/updating `tmp/restart.txt` strictly inside the app root.
 */
export function triggerPassengerRestart(reason: string): {
  ok: boolean;
  restartedAt: string;
  restartFile: string;
  details: string;
} {
  const now = new Date();
  const nowIso = now.toISOString();
  const tmpDir = path.resolve(WORKSPACE_ROOT, 'tmp');
  const restartFile = path.resolve(tmpDir, 'restart.txt');

  if (!restartFile.startsWith(WORKSPACE_ROOT + path.sep)) {
    return {
      ok: false,
      restartedAt: nowIso,
      restartFile: 'tmp/restart.txt',
      details: 'Path boundary check failed for tmp/restart.txt.',
    };
  }

  try {
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    const cleanReason = String(reason || 'Aratraders AI live deploy').replace(/[\r\n]+/g, ' ').slice(0, 180);
    fs.writeFileSync(restartFile, `restarted_at=${nowIso}\nreason=${cleanReason}\n`, 'utf8');
    fs.utimesSync(restartFile, now, now);
    return {
      ok: true,
      restartedAt: nowIso,
      restartFile: 'tmp/restart.txt',
      details: `Touched tmp/restart.txt at ${nowIso} — cPanel Passenger will hot-reload Aratraders automatically on the next request.`,
    };
  } catch (err) {
    return {
      ok: false,
      restartedAt: nowIso,
      restartFile: 'tmp/restart.txt',
      details: `Unable to touch tmp/restart.txt: ${err instanceof Error ? err.message : 'write error'}`,
    };
  }
}

async function callCpanelUapi(moduleName: string, funcName: string): Promise<Record<string, unknown> | null> {
  const cfg = resolveValidatedCpanelConfig();
  if (!cfg.ok) return null;

  const safeMod = moduleName.replace(/[^a-zA-Z0-9_]/g, '');
  const safeFn = funcName.replace(/[^a-zA-Z0-9_]/g, '');
  const url = `https://${cfg.host}:${cfg.port}/execute/${safeMod}/${safeFn}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `cpanel ${cfg.username}:${cfg.token}`,
        Accept: 'application/json',
        'User-Agent': 'Aratraders-Server-Bridge/1.0',
      },
    });
    if (!res.ok) return null;
    const parsed = (await res.json()) as Record<string, unknown>;
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches live cPanel hosting telemetry (disk quota + CPU/RAM/entry-process usage)
 * when optional CPANEL_HOST + CPANEL_USERNAME + CPANEL_API_TOKEN are set in server .env.
 */
export async function fetchCpanelServerHealth(): Promise<CpanelServerHealthSnapshot> {
  const checkedAt = new Date().toISOString();
  const status = getCpanelBridgeStatus();
  const cfg = resolveValidatedCpanelConfig();

  if (!cfg.ok) {
    return {
      ok: true,
      configured: false,
      host: null,
      checkedAt,
      passengerRestartReady: status.passengerRestartAvailable,
      note:
        'Local cPanel Passenger auto-restart (tmp/restart.txt) is READY. Optional cPanel UAPI telemetry is not configured yet (set CPANEL_HOST, CPANEL_USERNAME, CPANEL_API_TOKEN in .env to enable remote UAPI quota/resource monitoring).',
    };
  }

  const [quotaResp, usageResp] = await Promise.all([
    callCpanelUapi('Quota', 'get_quota_info'),
    callCpanelUapi('ResourceUsage', 'get_usages'),
  ]);

  const quotaData = (quotaResp?.data && typeof quotaResp.data === 'object'
    ? quotaResp.data
    : null) as Record<string, unknown> | null;

  const usageArr = Array.isArray(usageResp?.data) ? usageResp.data : [];
  const resourceUsageSummary = usageArr.slice(0, 10).map((item) => {
    const r = (item || {}) as Record<string, unknown>;
    return {
      id: String(r.id || 'metric'),
      description: String(r.description || r.id || 'Resource'),
      usage: String(r.usage ?? '0'),
      maximum: String(r.maximum ?? 'unlimited'),
    };
  });

  const reachedApi = Boolean(quotaResp || usageResp);

  return {
    ok: reachedApi,
    configured: true,
    host: cfg.host,
    checkedAt,
    passengerRestartReady: status.passengerRestartAvailable,
    diskQuota: quotaData
      ? {
          megabytesUsed: Number.isFinite(Number(quotaData.megabytes_used))
            ? Number(quotaData.megabytes_used)
            : null,
          megabytesLimit: Number.isFinite(Number(quotaData.megabyte_limit))
            ? Number(quotaData.megabyte_limit)
            : null,
          inodesUsed: Number.isFinite(Number(quotaData.inodes_used))
            ? Number(quotaData.inodes_used)
            : null,
          inodesLimit: Number.isFinite(Number(quotaData.inode_limit))
            ? Number(quotaData.inode_limit)
            : null,
        }
      : undefined,
    resourceUsageSummary: resourceUsageSummary.length > 0 ? resourceUsageSummary : undefined,
    note: reachedApi
      ? `Connected live to cPanel UAPI on ${cfg.host}:${cfg.port} as ${cfg.username}.`
      : `cPanel UAPI credentials are set for ${cfg.host}:${cfg.port}, but the UAPI request timed out or was rejected (verify API token permissions). Local tmp/restart.txt remains active.`,
  };
}
