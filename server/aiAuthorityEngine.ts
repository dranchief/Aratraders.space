import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { triggerPassengerRestart } from './cpanelBridge.ts';
import { readAtomicJsonSafe, writeAtomicJsonSafe } from './ahraxhyReliabilityCore.ts';
import {
  generateUnifiedCodeDiff,
  sanitizeCustomCssOverridesSafe,
} from './aiCouncilHardeningCore.ts';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(WORKSPACE_ROOT, 'server', '.data');
const LIVE_UI_CONFIG_FILE = path.join(DATA_DIR, 'live-system-ui-config.json');
const CODE_BACKUPS_DIR = path.join(DATA_DIR, 'ai-code-backups');

export type LiveUiIconId =
  | 'sparkles'
  | 'crown'
  | 'flame'
  | 'shield'
  | 'gift'
  | 'globe'
  | 'zap'
  | 'star'
  | 'book'
  | 'rocket'
  | 'send'
  | 'external';

export type LiveUiToneId = 'gold' | 'emerald' | 'violet' | 'sky' | 'rose';

export interface LiveCustomPageSectionRecord {
  title: string;
  body: string;
  metric?: string;
  ctaLabel?: string;
  ctaAction?: 'home' | 'trending' | 'swap' | 'cards' | 'earn' | 'discover' | 'settings' | 'receive' | 'url';
  ctaTarget?: string;
}

export interface LiveCustomPageRecord {
  id: string;
  title: string;
  navLabel: string;
  subtitle: string;
  icon: LiveUiIconId;
  accentTone: LiveUiToneId;
  showInNav: boolean;
  sections: LiveCustomPageSectionRecord[];
  updatedAt: number;
}

export interface LiveCustomButtonRecord {
  id: string;
  label: string;
  placement: 'banner_bar' | 'home' | 'cards' | 'header';
  tone: LiveUiToneId;
  animation: 'none' | 'shimmer' | 'glow' | 'float' | 'pulse';
  actionType: 'navigate_tab' | 'open_custom_page' | 'open_url' | 'open_receive' | 'open_settings' | 'toast';
  target: string;
  icon: LiveUiIconId;
}

export interface LiveVisualEffectsRecord {
  preset:
    | 'none'
    | 'aurora_gold'
    | 'starfield_particles'
    | 'emerald_matrix'
    | 'royal_confetti'
    | 'neon_waves'
    | 'floating_orbs';
  intensity: 'subtle' | 'medium' | 'vibrant';
  cardShimmer: boolean;
  smoothTransitions: boolean;
  celebrationBurstId: number;
  celebrationMessage: string;
}

export interface LiveSystemUiConfigRecord {
  configId: 'live_ui_config';
  version: number;
  brandName: string;
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  accentColorHex: string;
  secondaryColorHex: string;
  backgroundHex: string;
  defaultTheme: 'dark' | 'light';
  announcementEnabled: boolean;
  announcementText: string;
  announcementTone: 'gold' | 'info' | 'warning' | 'emerald';
  maintenanceMode: boolean;
  maintenanceMessage: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  hiddenTabs: string[];
  cardsEnabled: boolean;
  swapEnabled: boolean;
  earnEnabled: boolean;
  discoverEnabled: boolean;
  partnerPortalEnabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  customCssOverrides: string;
  customPages: LiveCustomPageRecord[];
  customButtons: LiveCustomButtonRecord[];
  visualEffects: LiveVisualEffectsRecord;
  updatedBy: string;
  changeSummary: string;
  updatedAt: number;
}

export interface LivePlatformFeeOverrides {
  cardTransferFeePct?: number;
  brokerTradeFeePct?: number;
  onChainWithdrawFeePct?: number;
  updatedBy: string;
  updatedAt: number;
  reason: string;
}

export interface WorkspaceCodeBackupMeta {
  backupId: string;
  relativePath: string;
  editedBy: string;
  reason: string;
  createdAt: number;
  bytesBefore: number;
  bytesAfter: number;
  typeCheckPassed: boolean;
  rolledBack?: boolean;
}

interface PersistedLiveAuthorityStore {
  config: LiveSystemUiConfigRecord;
  history: LiveSystemUiConfigRecord[];
  feeOverrides: LivePlatformFeeOverrides | null;
  codeEditLog: WorkspaceCodeBackupMeta[];
}

export const DEFAULT_SERVER_VISUAL_EFFECTS: LiveVisualEffectsRecord = {
  preset: 'aurora_gold',
  intensity: 'subtle',
  cardShimmer: false,
  smoothTransitions: true,
  celebrationBurstId: 0,
  celebrationMessage: '',
};

export const DEFAULT_SERVER_LIVE_UI_CONFIG: LiveSystemUiConfigRecord = {
  configId: 'live_ui_config',
  version: 1,
  brandName: 'Aratraders',
  tagline: 'Institutional AI Trading, Multi-Chain Wallet & SW88 Cards',
  heroTitle: 'Aratraders Treasury',
  heroSubtitle:
    'Autonomous MT4/MT5 & On-Chain AI Trading, multi-chain crypto assets & SW88 USD Cards.',
  accentColorHex: '#D4AF37',
  secondaryColorHex: '#7C3AED',
  backgroundHex: '#06050B',
  defaultTheme: 'dark',
  announcementEnabled: false,
  announcementText: '',
  announcementTone: 'gold',
  maintenanceMode: false,
  maintenanceMessage:
    'Aratraders is performing a brief scheduled upgrade. Your funds and keys remain 100% safe.',
  seoTitle: 'Aratraders — Institutional AI Trading, Multi-Chain Wallet & SW88 Card',
  seoDescription:
    'Aratraders is a global institutional AI trading platform (MT4/MT5 & On-Chain Bots), self-custody multi-chain crypto wallet, SW88 USD Cards, DEX swap, and Partner Settlement API.',
  seoKeywords:
    'Aratraders, aratraders.space, AI trading bots, MT4 MT5 Expert Advisor, AHRAXHY QUANT AI, SW88 USD card, multi-chain crypto wallet, self-custody wallet, Ethereum wallet, BSC wallet, Solana wallet, USDT card',
  hiddenTabs: [],
  cardsEnabled: true,
  swapEnabled: true,
  earnEnabled: true,
  discoverEnabled: true,
  partnerPortalEnabled: true,
  depositsEnabled: true,
  withdrawalsEnabled: true,
  customCssOverrides: '',
  customPages: [],
  customButtons: [],
  visualEffects: { ...DEFAULT_SERVER_VISUAL_EFFECTS },
  updatedBy: 'system',
  changeSummary: 'Initial SafeWallet production UI & SEO configuration',
  updatedAt: Date.now(),
};

function ensureDir(dir: string): void {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // ignore read-only container fs errors
  }
}

function sanitizeHexColor(value: unknown, fallback: string): string {
  const clean = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

function sanitizeSafeHttpsUrl(rawUrl: unknown): string {
  const clean = String(rawUrl || '').trim().slice(0, 200);
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 200);
    }
  } catch {
    // reject non-https or malformed URLs
  }
  return '';
}

const VALID_SERVER_ICONS: ReadonlySet<LiveUiIconId> = new Set([
  'sparkles',
  'crown',
  'flame',
  'shield',
  'gift',
  'globe',
  'zap',
  'star',
  'book',
  'rocket',
  'send',
  'external',
]);

const VALID_SERVER_TONES: ReadonlySet<LiveUiToneId> = new Set([
  'gold',
  'emerald',
  'violet',
  'sky',
  'rose',
]);

export function sanitizeServerCustomPages(raw: unknown): LiveCustomPageRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: LiveCustomPageRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cleanId = String(obj.id || obj.title || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    if (cleanId.length < 2 || seen.has(cleanId)) continue;
    seen.add(cleanId);
    const title = String(obj.title || '').trim().slice(0, 48);
    if (!title) continue;
    const navLabel = String(obj.navLabel || title).trim().slice(0, 20) || title.slice(0, 20);
    const subtitle = String(obj.subtitle || '').trim().slice(0, 180);
    const iconRaw = String(obj.icon || 'sparkles').trim().toLowerCase() as LiveUiIconId;
    const icon: LiveUiIconId = VALID_SERVER_ICONS.has(iconRaw) ? iconRaw : 'sparkles';
    const toneRaw = String(obj.accentTone || 'gold').trim().toLowerCase() as LiveUiToneId;
    const accentTone: LiveUiToneId = VALID_SERVER_TONES.has(toneRaw) ? toneRaw : 'gold';
    const sectionsRaw = Array.isArray(obj.sections) ? obj.sections.slice(0, 8) : [];
    const sections: LiveCustomPageSectionRecord[] = [];
    for (const sec of sectionsRaw) {
      if (!sec || typeof sec !== 'object') continue;
      const s = sec as Record<string, unknown>;
      const sTitle = String(s.title || '').trim().slice(0, 80);
      const sBody = String(s.body || '').trim().slice(0, 500);
      if (!sTitle && !sBody) continue;
      const ctaActionRaw = String(s.ctaAction || '').trim().toLowerCase();
      const validCtaAction = (
        ['home', 'trending', 'swap', 'cards', 'earn', 'discover', 'settings', 'receive', 'url'] as const
      ).find((a) => a === ctaActionRaw);
      const rawTarget = String(s.ctaTarget || '').trim().slice(0, 200);
      const safeTarget = validCtaAction === 'url' ? sanitizeSafeHttpsUrl(rawTarget) : rawTarget;
      sections.push({
        title: sTitle || title,
        body: sBody,
        ...(s.metric ? { metric: String(s.metric).trim().slice(0, 40) } : {}),
        ...(s.ctaLabel ? { ctaLabel: String(s.ctaLabel).trim().slice(0, 40) } : {}),
        ...(validCtaAction ? { ctaAction: validCtaAction } : {}),
        ...(safeTarget ? { ctaTarget: safeTarget } : {}),
      });
    }
    out.push({
      id: cleanId,
      title,
      navLabel,
      subtitle,
      icon,
      accentTone,
      showInNav: obj.showInNav !== false,
      sections,
      updatedAt: Number(obj.updatedAt) || Date.now(),
    });
  }
  return out;
}

export function sanitizeServerCustomButtons(raw: unknown): LiveCustomButtonRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: LiveCustomButtonRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cleanId = String(obj.id || obj.label || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    if (cleanId.length < 2 || seen.has(cleanId)) continue;
    seen.add(cleanId);
    const label = String(obj.label || '').trim().slice(0, 32);
    if (!label) continue;
    const placementRaw = String(obj.placement || 'banner_bar').trim().toLowerCase();
    const placement: LiveCustomButtonRecord['placement'] =
      placementRaw === 'home' || placementRaw === 'cards' || placementRaw === 'header'
        ? placementRaw
        : 'banner_bar';
    const toneRaw = String(obj.tone || 'gold').trim().toLowerCase() as LiveUiToneId;
    const tone: LiveUiToneId = VALID_SERVER_TONES.has(toneRaw) ? toneRaw : 'gold';
    const animRaw = String(obj.animation || 'none').trim().toLowerCase();
    const animation: LiveCustomButtonRecord['animation'] =
      animRaw === 'shimmer' || animRaw === 'glow' || animRaw === 'float' || animRaw === 'pulse'
        ? animRaw
        : 'none';
    const actionRaw = String(obj.actionType || 'toast').trim().toLowerCase();
    const actionType: LiveCustomButtonRecord['actionType'] =
      actionRaw === 'navigate_tab' ||
      actionRaw === 'open_custom_page' ||
      actionRaw === 'open_url' ||
      actionRaw === 'open_receive' ||
      actionRaw === 'open_settings'
        ? actionRaw
        : 'toast';
    const rawTarget = String(obj.target || '').trim().slice(0, 200);
    const target = actionType === 'open_url' ? sanitizeSafeHttpsUrl(rawTarget) : rawTarget;
    if (actionType === 'open_url' && !target) continue;
    const iconRaw = String(obj.icon || 'sparkles').trim().toLowerCase() as LiveUiIconId;
    const icon: LiveUiIconId = VALID_SERVER_ICONS.has(iconRaw) ? iconRaw : 'sparkles';
    out.push({
      id: cleanId,
      label,
      placement,
      tone,
      animation,
      actionType,
      target,
      icon,
    });
  }
  return out;
}

export function sanitizeServerVisualEffects(
  raw: unknown,
  base: LiveVisualEffectsRecord = DEFAULT_SERVER_VISUAL_EFFECTS
): LiveVisualEffectsRecord {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const presetRaw = String(src.preset ?? base.preset).trim().toLowerCase();
  const preset: LiveVisualEffectsRecord['preset'] =
    presetRaw === 'none' ||
    presetRaw === 'aurora_gold' ||
    presetRaw === 'starfield_particles' ||
    presetRaw === 'emerald_matrix' ||
    presetRaw === 'royal_confetti' ||
    presetRaw === 'neon_waves' ||
    presetRaw === 'floating_orbs'
      ? presetRaw
      : base.preset;
  const intensityRaw = String(src.intensity ?? base.intensity).trim().toLowerCase();
  const intensity: LiveVisualEffectsRecord['intensity'] =
    intensityRaw === 'subtle' || intensityRaw === 'medium' || intensityRaw === 'vibrant'
      ? intensityRaw
      : base.intensity;
  return {
    preset,
    intensity,
    cardShimmer: typeof src.cardShimmer === 'boolean' ? src.cardShimmer : base.cardShimmer,
    smoothTransitions:
      typeof src.smoothTransitions === 'boolean' ? src.smoothTransitions : base.smoothTransitions,
    celebrationBurstId:
      typeof src.celebrationBurstId === 'number' && Number.isFinite(src.celebrationBurstId)
        ? Math.max(0, Math.round(src.celebrationBurstId))
        : base.celebrationBurstId,
    celebrationMessage: String(src.celebrationMessage ?? base.celebrationMessage)
      .trim()
      .slice(0, 120),
  };
}

export function sanitizeCssForLiveUi(rawCss: unknown): string {
  return sanitizeCustomCssOverridesSafe(rawCss).css;
}

export function normalizeServerLiveUiConfig(
  raw?: Partial<LiveSystemUiConfigRecord> | Record<string, unknown> | null,
  base: LiveSystemUiConfigRecord = DEFAULT_SERVER_LIVE_UI_CONFIG
): LiveSystemUiConfigRecord {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hiddenRaw = Array.isArray(src.hiddenTabs)
    ? src.hiddenTabs
        .map((t) => String(t || '').trim().toLowerCase())
        .filter((t) => ['home', 'trending', 'swap', 'cards', 'earn', 'discover'].includes(t))
        .slice(0, 6)
    : base.hiddenTabs;

  const tone = String(src.announcementTone ?? base.announcementTone).trim();
  const announcementTone: LiveSystemUiConfigRecord['announcementTone'] =
    tone === 'info' || tone === 'warning' || tone === 'emerald' ? tone : 'gold';

  const themeVal = String(src.defaultTheme ?? base.defaultTheme).trim();
  const defaultTheme: 'dark' | 'light' = themeVal === 'light' ? 'light' : 'dark';

  const brandName = String(src.brandName ?? base.brandName).trim().slice(0, 48);
  const seoTitle = String(src.seoTitle ?? base.seoTitle).trim().slice(0, 100);
  const seoDescription = String(src.seoDescription ?? base.seoDescription).trim().slice(0, 240);
  const updatedBy = String(src.updatedBy ?? base.updatedBy).trim().slice(0, 80);

  return {
    configId: 'live_ui_config',
    version: Math.max(1, Math.min(1000000, Math.round(Number(src.version ?? base.version) || 1))),
    brandName: brandName.length >= 2 ? brandName : base.brandName,
    tagline: String(src.tagline ?? base.tagline).trim().slice(0, 140),
    heroTitle: String(src.heroTitle ?? base.heroTitle).trim().slice(0, 120),
    heroSubtitle: String(src.heroSubtitle ?? base.heroSubtitle).trim().slice(0, 240),
    accentColorHex: sanitizeHexColor(src.accentColorHex, base.accentColorHex),
    secondaryColorHex: sanitizeHexColor(src.secondaryColorHex, base.secondaryColorHex),
    backgroundHex: sanitizeHexColor(src.backgroundHex, base.backgroundHex),
    defaultTheme,
    announcementEnabled:
      typeof src.announcementEnabled === 'boolean'
        ? src.announcementEnabled
        : base.announcementEnabled,
    announcementText: String(src.announcementText ?? base.announcementText).trim().slice(0, 240),
    announcementTone,
    maintenanceMode:
      typeof src.maintenanceMode === 'boolean' ? src.maintenanceMode : base.maintenanceMode,
    maintenanceMessage: String(src.maintenanceMessage ?? base.maintenanceMessage)
      .trim()
      .slice(0, 240),
    seoTitle: seoTitle.length >= 4 ? seoTitle : base.seoTitle,
    seoDescription: seoDescription.length >= 10 ? seoDescription : base.seoDescription,
    seoKeywords: String(src.seoKeywords ?? base.seoKeywords).trim().slice(0, 320),
    hiddenTabs: hiddenRaw,
    cardsEnabled: typeof src.cardsEnabled === 'boolean' ? src.cardsEnabled : base.cardsEnabled,
    swapEnabled: typeof src.swapEnabled === 'boolean' ? src.swapEnabled : base.swapEnabled,
    earnEnabled: typeof src.earnEnabled === 'boolean' ? src.earnEnabled : base.earnEnabled,
    discoverEnabled:
      typeof src.discoverEnabled === 'boolean' ? src.discoverEnabled : base.discoverEnabled,
    partnerPortalEnabled:
      typeof src.partnerPortalEnabled === 'boolean'
        ? src.partnerPortalEnabled
        : base.partnerPortalEnabled,
    depositsEnabled:
      typeof src.depositsEnabled === 'boolean' ? src.depositsEnabled : base.depositsEnabled,
    withdrawalsEnabled:
      typeof src.withdrawalsEnabled === 'boolean'
        ? src.withdrawalsEnabled
        : base.withdrawalsEnabled,
    customCssOverrides:
      src.customCssOverrides !== undefined
        ? sanitizeCssForLiveUi(src.customCssOverrides)
        : base.customCssOverrides,
    customPages:
      src.customPages !== undefined
        ? sanitizeServerCustomPages(src.customPages)
        : base.customPages || [],
    customButtons:
      src.customButtons !== undefined
        ? sanitizeServerCustomButtons(src.customButtons)
        : base.customButtons || [],
    visualEffects:
      src.visualEffects !== undefined
        ? sanitizeServerVisualEffects(src.visualEffects, base.visualEffects || DEFAULT_SERVER_VISUAL_EFFECTS)
        : base.visualEffects || { ...DEFAULT_SERVER_VISUAL_EFFECTS },
    updatedBy: updatedBy.length >= 2 ? updatedBy : 'ai_council',
    changeSummary: String(src.changeSummary ?? base.changeSummary).trim().slice(0, 280),
    updatedAt: Number(src.updatedAt) || Date.now(),
  };
}

let inMemoryAuthorityStore: PersistedLiveAuthorityStore | null = null;

function readAuthorityStore(): PersistedLiveAuthorityStore {
  if (inMemoryAuthorityStore) return inMemoryAuthorityStore;
  try {
    const parsed = readAtomicJsonSafe<Partial<PersistedLiveAuthorityStore> | null>(
      LIVE_UI_CONFIG_FILE,
      null
    );
    if (parsed && typeof parsed === 'object') {
      const store: PersistedLiveAuthorityStore = {
        config: normalizeServerLiveUiConfig(parsed?.config),
        history: Array.isArray(parsed?.history)
          ? parsed.history.slice(0, 15).map((h: unknown) =>
              normalizeServerLiveUiConfig(h as Record<string, unknown>)
            )
          : [],
        feeOverrides: parsed?.feeOverrides || null,
        codeEditLog: Array.isArray(parsed?.codeEditLog) ? parsed.codeEditLog.slice(0, 40) : [],
      };
      inMemoryAuthorityStore = store;
      return store;
    }
  } catch {
    // fallback to defaults
  }
  const fresh: PersistedLiveAuthorityStore = {
    config: { ...DEFAULT_SERVER_LIVE_UI_CONFIG },
    history: [],
    feeOverrides: null,
    codeEditLog: [],
  };
  inMemoryAuthorityStore = fresh;
  return fresh;
}

function writeAuthorityStore(store: PersistedLiveAuthorityStore): void {
  inMemoryAuthorityStore = store;
  try {
    writeAtomicJsonSafe(LIVE_UI_CONFIG_FILE, store, { mode: 0o600, keepBackup: true });
  } catch {
    // Read-only container fallback: in-memory state remains active and client syncs to Firestore
  }
}

export function getLiveSystemUiConfigOnServer(): LiveSystemUiConfigRecord {
  return { ...readAuthorityStore().config };
}

export function getLiveUiRollbackHistory(): LiveSystemUiConfigRecord[] {
  return readAuthorityStore().history.slice(0, 12);
}

export function getPlatformFeeOverrides(): LivePlatformFeeOverrides | null {
  return readAuthorityStore().feeOverrides;
}

export function getWorkspaceCodeEditLog(): WorkspaceCodeBackupMeta[] {
  return readAuthorityStore().codeEditLog.slice(0, 25);
}

export function hydrateLiveUiConfigFromCloud(
  cloudConfig: Partial<LiveSystemUiConfigRecord>
): LiveSystemUiConfigRecord {
  const store = readAuthorityStore();
  const normalized = normalizeServerLiveUiConfig(cloudConfig, store.config);
  // Prevent stale browser tabs from overwriting newer server edits (#32)
  const isStrictlyNewer =
    normalized.version > store.config.version ||
    (normalized.version === store.config.version && normalized.updatedAt > store.config.updatedAt);
  if (isStrictlyNewer) {
    store.config = normalized;
    writeAuthorityStore(store);
  }
  return { ...store.config };
}

export function applyLiveUiConfigPatch(
  patch: Partial<LiveSystemUiConfigRecord>,
  initiatedBy: string,
  changeSummary: string
): { config: LiveSystemUiConfigRecord; changedFields: string[] } {
  const store = readAuthorityStore();
  const prev = { ...store.config };
  const merged = normalizeServerLiveUiConfig(
    {
      ...prev,
      ...patch,
      version: prev.version + 1,
      updatedBy: initiatedBy,
      changeSummary: String(changeSummary || `Updated by ${initiatedBy}`).slice(0, 280),
      updatedAt: Date.now(),
    },
    prev
  );

  const changedFields: string[] = [];
  for (const key of Object.keys(merged) as Array<keyof LiveSystemUiConfigRecord>) {
    if (key === 'version' || key === 'updatedAt' || key === 'updatedBy' || key === 'changeSummary') {
      continue;
    }
    if (JSON.stringify(prev[key]) !== JSON.stringify(merged[key])) {
      changedFields.push(key);
    }
  }

  store.history.unshift(prev);
  store.history = store.history.slice(0, 15);
  store.config = merged;
  writeAuthorityStore(store);
  return { config: { ...merged }, changedFields };
}

export function rollbackLiveUiConfigOnServer(
  initiatedBy: string,
  targetVersion?: number
): { ok: boolean; config: LiveSystemUiConfigRecord; details: string } {
  const store = readAuthorityStore();
  if (store.history.length === 0) {
    return {
      ok: false,
      config: { ...store.config },
      details: 'No previous UI config snapshot exists to roll back to.',
    };
  }
  const idx =
    typeof targetVersion === 'number' && Number.isFinite(targetVersion)
      ? store.history.findIndex((h) => h.version === targetVersion)
      : 0;
  const chosen = idx >= 0 ? store.history[idx] : store.history[0];
  const prev = { ...store.config };
  const restored: LiveSystemUiConfigRecord = {
    ...chosen,
    version: prev.version + 1,
    updatedBy: initiatedBy,
    changeSummary: `Rolled back UI config to v${chosen.version} by ${initiatedBy}`,
    updatedAt: Date.now(),
  };
  store.history.unshift(prev);
  store.history = store.history.slice(0, 15);
  store.config = restored;
  writeAuthorityStore(store);
  return {
    ok: true,
    config: { ...restored },
    details: `Restored Live UI config from v${chosen.version} (now live as v${restored.version}).`,
  };
}

export function updatePlatformFeeOverridesOnServer(
  params: {
    cardTransferFeePct?: number;
    brokerTradeFeePct?: number;
    onChainWithdrawFeePct?: number;
  },
  initiatedBy: string,
  reason: string
): { ok: boolean; overrides: LivePlatformFeeOverrides; details: string } {
  const store = readAuthorityStore();
  const prev = store.feeOverrides || {
    updatedBy: initiatedBy,
    updatedAt: Date.now(),
    reason: '',
  };
  const next: LivePlatformFeeOverrides = {
    ...prev,
    updatedBy: initiatedBy,
    updatedAt: Date.now(),
    reason: String(reason || 'CFO fee calibration').slice(0, 220),
  };

  const parts: string[] = [];
  if (typeof params.cardTransferFeePct === 'number' && Number.isFinite(params.cardTransferFeePct)) {
    next.cardTransferFeePct = Number(Math.min(5, Math.max(0, params.cardTransferFeePct)).toFixed(2));
    parts.push(`cardTransferFee=${next.cardTransferFeePct}%`);
  }
  if (typeof params.brokerTradeFeePct === 'number' && Number.isFinite(params.brokerTradeFeePct)) {
    next.brokerTradeFeePct = Number(Math.min(5, Math.max(0, params.brokerTradeFeePct)).toFixed(2));
    parts.push(`brokerTradeFee=${next.brokerTradeFeePct}%`);
  }
  if (
    typeof params.onChainWithdrawFeePct === 'number' &&
    Number.isFinite(params.onChainWithdrawFeePct)
  ) {
    next.onChainWithdrawFeePct = Number(
      Math.min(5, Math.max(0, params.onChainWithdrawFeePct)).toFixed(2)
    );
    parts.push(`onChainWithdrawFee=${next.onChainWithdrawFeePct}%`);
  }

  if (parts.length === 0) {
    return {
      ok: false,
      overrides: next,
      details: 'No valid fee percentages provided (must be between 0% and 5%).',
    };
  }

  store.feeOverrides = next;
  writeAuthorityStore(store);
  return {
    ok: true,
    overrides: next,
    details: `Updated live platform fee schedule: ${parts.join(', ')}.`,
  };
}

// ============================================================================
// SECURE WORKSPACE SOURCE-CODE INSPECT, EDIT & ROLLBACK ENGINE (DEV AUTHORITY)
// Strictly confined inside WORKSPACE_ROOT; hard-blocks secrets/env/rules/keys.
// Automatically backs up before edit & rolls back if TypeScript compilation fails.
// ============================================================================
const ALLOWED_CODE_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.css',
  '.html',
  '.json',
  '.svg',
  '.txt',
  '.xml',
  '.md',
  '.rules',
]);

const PROTECTED_EXACT_PATHS = new Set([
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  'firebase-applet-config.json',
  'package-lock.json',
]);

const ALLOWED_ROOT_PROJECT_FILES = new Set([
  'index.html',
  'server.ts',
  'vite.config.ts',
  'tsconfig.json',
  'package.json',
  'metadata.json',
  'firebase-blueprint.json',
  'firestore.rules',
]);

function normalizeAndValidateWorkspacePath(
  relativePathInput: string,
  _mode: 'read' | 'write'
): { ok: true; relativePath: string; absolutePath: string } | { ok: false; error: string } {
  const raw = String(relativePathInput || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!raw || raw.length > 180 || raw.includes('..') || raw.includes('\0')) {
    return { ok: false, error: 'Invalid or unsafe file path.' };
  }

  const lower = raw.toLowerCase();
  if (
    PROTECTED_EXACT_PATHS.has(lower) ||
    lower.startsWith('.env') ||
    lower.startsWith('node_modules/') ||
    lower.startsWith('dist/') ||
    lower.startsWith('.git/') ||
    lower.startsWith('data/') ||
    lower.startsWith('server/.data/')
  ) {
    return {
      ok: false,
      error: `Protected secrets/data path "${raw}" cannot be overwritten by code editing tools.`,
    };
  }

  const allowedPrefix =
    ALLOWED_ROOT_PROJECT_FILES.has(lower) ||
    lower.startsWith('src/') ||
    lower.startsWith('public/') ||
    lower.startsWith('server/');
  if (!allowedPrefix) {
    return {
      ok: false,
      error: `Path "${raw}" is outside allowed project directories (src/, public/, server/, or root config files).`,
    };
  }

  const ext = path.extname(lower);
  if (!ALLOWED_CODE_EXTENSIONS.has(ext)) {
    return { ok: false, error: `File extension "${ext}" is not permitted for source edits.` };
  }

  const resolved = path.resolve(WORKSPACE_ROOT, raw);
  if (!resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    return { ok: false, error: 'Path traversal blocked outside workspace root.' };
  }

  return { ok: true, relativePath: raw, absolutePath: resolved };
}

export function isWorkspaceCodeEditable(): boolean {
  // Explicit kill-switch if an operator wants read-only source code in production
  if (String(process.env.ALLOW_LIVE_SELF_EDIT || '').toLowerCase() === 'false') {
    return false;
  }
  // Allow live self-editing whenever the workspace src/ directory is writable on disk
  // (works both in Dev Preview and on self-hosted cPanel/VPS Node.js servers like aratraders.space).
  try {
    fs.accessSync(path.join(WORKSPACE_ROOT, 'src'), fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function listAllowedWorkspaceFiles(subDir = 'src'): {
  ok: boolean;
  files: string[];
  editableInCurrentEnv: boolean;
  error?: string;
} {
  const cleanSub = String(subDir || 'src')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const allowedRoots = ['src', 'public', 'server'];
  const rootTarget = allowedRoots.includes(cleanSub) ? cleanSub : 'src';
  const startAbs = path.resolve(WORKSPACE_ROOT, rootTarget);
  if (!startAbs.startsWith(WORKSPACE_ROOT + path.sep) || !fs.existsSync(startAbs)) {
    return { ok: false, files: [], editableInCurrentEnv: isWorkspaceCodeEditable(), error: 'Directory not found.' };
  }

  const results: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4 || results.length >= 120) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'dist') continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(WORKSPACE_ROOT, full).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        if (rel === 'server/.data') continue;
        walk(full, depth + 1);
      } else if (ent.isFile() && ALLOWED_CODE_EXTENSIONS.has(path.extname(ent.name).toLowerCase())) {
        results.push(rel);
      }
    }
  };
  walk(startAbs, 0);
  if (rootTarget === 'src') {
    results.unshift('index.html');
  }
  return {
    ok: true,
    files: results.slice(0, 120),
    editableInCurrentEnv: isWorkspaceCodeEditable(),
  };
}

export function readWorkspaceSourceFile(
  relativePathInput: string,
  startLine = 1,
  endLine = 220
): {
  ok: boolean;
  relativePath?: string;
  totalLines?: number;
  snippet?: string;
  error?: string;
} {
  const check = normalizeAndValidateWorkspacePath(relativePathInput, 'read');
  if (!check.ok) return { ok: false, error: check.error };
  if (!fs.existsSync(check.absolutePath)) {
    return { ok: false, error: `File "${check.relativePath}" does not exist.` };
  }
  try {
    const raw = fs.readFileSync(check.absolutePath, 'utf8');
    const lines = raw.split('\n');
    const s = Math.max(1, Math.min(lines.length, Math.round(startLine) || 1));
    const e = Math.max(s, Math.min(lines.length, Math.round(endLine) || s + 200));
    const boundedEnd = Math.min(e, s + 240);
    const numbered = lines
      .slice(s - 1, boundedEnd)
      .map((line, idx) => `${s + idx}: ${line}`)
      .join('\n')
      .slice(0, 18000);
    return {
      ok: true,
      relativePath: check.relativePath,
      totalLines: lines.length,
      snippet: numbered,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unable to read source file.' };
  }
}

function runQuickTypeScriptCheck(): { ok: true } | { ok: false; output: string } {
  try {
    const tscBin = path.join(WORKSPACE_ROOT, 'node_modules', '.bin', 'tsc');
    const cmd = fs.existsSync(tscBin) ? tscBin : 'npx';
    const args = fs.existsSync(tscBin) ? ['--noEmit'] : ['tsc', '--noEmit'];
    execFileSync(cmd, args, {
      cwd: WORKSPACE_ROOT,
      timeout: 25000,
      stdio: 'pipe',
      encoding: 'utf8',
    });
    return { ok: true };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const combined = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim();
    return { ok: false, output: combined.slice(0, 1400) };
  }
}

const CORE_SELF_MODIFY_PROTECTED_FILES = new Set([
  'server/aicouncilengine.ts',
  'server/aicouncilhardeningcore.ts',
  'server/aiauthorityengine.ts',
  'server.ts',
]);

function applyWhitespaceTolerantPatch(
  original: string,
  findText: string,
  replaceText: string
): { matched: boolean; nextContent: string; ambiguous?: boolean } {
  if (original.includes(findText)) {
    const firstIdx = original.indexOf(findText);
    const secondIdx = original.indexOf(findText, firstIdx + 1);
    if (secondIdx >= 0) {
      return { matched: false, nextContent: original, ambiguous: true };
    }
    return {
      matched: true,
      nextContent: original.slice(0, firstIdx) + replaceText + original.slice(firstIdx + findText.length),
    };
  }
  // Fallback: line-trimmed match to survive minor indentation/CRLF differences (#40)
  const origLines = original.split(/\r?\n/);
  const targetLines = findText.split(/\r?\n/).map((l) => l.trim());
  if (targetLines.length === 0 || targetLines.every((l) => !l)) {
    return { matched: false, nextContent: original };
  }
  const matchStarts: number[] = [];
  for (let i = 0; i <= origLines.length - targetLines.length; i += 1) {
    let ok = true;
    for (let j = 0; j < targetLines.length; j += 1) {
      if (origLines[i + j].trim() !== targetLines[j]) {
        ok = false;
        break;
      }
    }
    if (ok) matchStarts.push(i);
  }
  if (matchStarts.length === 1) {
    const idx = matchStarts[0];
    const nextLines = [
      ...origLines.slice(0, idx),
      ...replaceText.split(/\r?\n/),
      ...origLines.slice(idx + targetLines.length),
    ];
    return { matched: true, nextContent: nextLines.join('\n') };
  }
  return { matched: false, nextContent: original, ambiguous: matchStarts.length > 1 };
}

export function editWorkspaceSourceFile(params: {
  relativePath: string;
  findText?: string;
  replaceText?: string;
  fullFileContent?: string;
  editedBy: string;
  reason: string;
  allowCoreSelfModify?: boolean;
}): {
  ok: boolean;
  backupId?: string;
  relativePath?: string;
  diffPreview?: string;
  details: string;
} {
  if (!isWorkspaceCodeEditable()) {
    return {
      ok: false,
      details:
        'Published production container serves compiled read-only code. Use `manage_custom_pages`, `manage_custom_buttons`, `update_visual_effects`, `update_live_ui_config`, `update_seo_metadata`, or `toggle_feature_flags` for instant live Firestore updates across all users, or run `edit_workspace_code` inside AI Studio Dev Preview before clicking Publish.',
    };
  }

  const check = normalizeAndValidateWorkspacePath(params.relativePath, 'write');
  if (!check.ok) {
    return { ok: false, details: check.error };
  }

  // Self-modification safety lock (#23): prevent AI 7 from accidentally bricking its own core/boot files
  if (
    CORE_SELF_MODIFY_PROTECTED_FILES.has(check.relativePath.toLowerCase()) &&
    !params.allowCoreSelfModify &&
    String(process.env.ALLOW_AI_CORE_SELF_MODIFY || '').toLowerCase() !== 'true'
  ) {
    return {
      ok: false,
      relativePath: check.relativePath,
      details: `SELF-MODIFICATION GUARD: "${check.relativePath}" is a core runtime boot/AI-engine file and cannot be edited autonomously without explicit CEO Approval Queue confirmation.`,
    };
  }

  const exists = fs.existsSync(check.absolutePath);
  const originalContent = exists ? fs.readFileSync(check.absolutePath, 'utf8') : '';
  let nextContent = '';

  if (typeof params.findText === 'string' && params.findText.length > 0) {
    if (!exists) {
      return { ok: false, details: `Cannot patch "${check.relativePath}" because file does not exist.` };
    }
    const patchRes = applyWhitespaceTolerantPatch(
      originalContent,
      params.findText,
      String(params.replaceText ?? '')
    );
    if (!patchRes.matched) {
      return {
        ok: false,
        details: patchRes.ambiguous
          ? `Ambiguous target snippet matched multiple locations in "${check.relativePath}". Provide more surrounding context lines.`
          : `Exact target snippet not found in "${check.relativePath}". Inspect the file first with inspect_workspace_files.`,
      };
    }
    nextContent = patchRes.nextContent;
  } else if (typeof params.fullFileContent === 'string' && params.fullFileContent.trim().length > 0) {
    if (params.fullFileContent.length > 180000) {
      return { ok: false, details: 'Full file content exceeds 180KB safety cap.' };
    }
    nextContent = params.fullFileContent;
  } else {
    return {
      ok: false,
      details: 'Either `findText` + `replaceText` or `fullFileContent` is required for edit_workspace_code.',
    };
  }

  if (nextContent === originalContent) {
    return { ok: false, details: `No change detected in "${check.relativePath}".` };
  }

  const diffPreview = generateUnifiedCodeDiff(check.relativePath, originalContent, nextContent);

  // Save atomic pre-edit backup so CEO or DevOps can roll back at any time
  ensureDir(CODE_BACKUPS_DIR);
  const backupId = `bk_${Date.now()}_${randomBytes(3).toString('hex')}`;
  const backupFile = path.join(CODE_BACKUPS_DIR, `${backupId}.json`);
  writeAtomicJsonSafe(backupFile, {
    backupId,
    relativePath: check.relativePath,
    existedBefore: exists,
    originalContent,
    editedBy: params.editedBy,
    reason: params.reason,
    createdAt: Date.now(),
  });

  // Apply write
  ensureDir(path.dirname(check.absolutePath));
  fs.writeFileSync(check.absolutePath, nextContent, 'utf8');

  // Verify TypeScript compiles cleanly — auto-revert immediately if edit breaks compilation!
  const ext = path.extname(check.relativePath).toLowerCase();
  let typeCheckPassed = true;
  if (ext === '.ts' || ext === '.tsx') {
    const checkResult = runQuickTypeScriptCheck();
    if (!checkResult.ok) {
      typeCheckPassed = false;
      if (exists) {
        fs.writeFileSync(check.absolutePath, originalContent, 'utf8');
      } else {
        try {
          fs.unlinkSync(check.absolutePath);
        } catch {
          // ignore
        }
      }
      return {
        ok: false,
        backupId,
        relativePath: check.relativePath,
        diffPreview,
        details: `Edit to "${check.relativePath}" was AUTO-REVERTED because TypeScript check failed: ${checkResult.output.slice(0, 420)}`,
      };
    }
  }

  const store = readAuthorityStore();
  store.codeEditLog.unshift({
    backupId,
    relativePath: check.relativePath,
    editedBy: params.editedBy,
    reason: String(params.reason || 'CEO directive code update').slice(0, 220),
    createdAt: Date.now(),
    bytesBefore: Buffer.byteLength(originalContent, 'utf8'),
    bytesAfter: Buffer.byteLength(nextContent, 'utf8'),
    typeCheckPassed,
  });
  store.codeEditLog = store.codeEditLog.slice(0, 40);
  writeAuthorityStore(store);

  return {
    ok: true,
    backupId,
    relativePath: check.relativePath,
    diffPreview,
    details: `Updated "${check.relativePath}" cleanly (TypeScript verified, backup=${backupId}). Ready for live build & auto-restart.`,
  };
}

export interface LiveBuildAndRestartResult {
  ok: boolean;
  typeCheckOk: boolean;
  buildOk: boolean;
  restarted: boolean;
  rolledBackIds: string[];
  details: string;
}

/**
 * Non-blocking async TypeScript + automated smoke test + Vite build + Passenger restart (#28, #29, #41).
 * Uses bounded heap (`--max-old-space-size=512`) so shared cPanel RAM never OOM-kills live users.
 */
export async function buildAndRestartLiveServerAsync(params?: {
  reason?: string;
  autoRollbackBackupIds?: string[];
  skipRestart?: boolean;
}): Promise<LiveBuildAndRestartResult> {
  const rolledBackIds: string[] = [];
  if (!isWorkspaceCodeEditable()) {
    return {
      ok: false,
      typeCheckOk: false,
      buildOk: false,
      restarted: false,
      rolledBackIds,
      details: 'Live build & restart unavailable: workspace is read-only or ALLOW_LIVE_SELF_EDIT=false.',
    };
  }

  const safeEnv = {
    ...process.env,
    NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=512',
  };

  const rollbackAll = () => {
    for (const bid of [...(params?.autoRollbackBackupIds || [])].reverse()) {
      const rb = rollbackWorkspaceSourceFile(bid);
      if (rb.ok) rolledBackIds.push(bid);
    }
  };

  // 1. Non-blocking TypeScript check
  try {
    const tscBin = path.join(WORKSPACE_ROOT, 'node_modules', '.bin', 'tsc');
    const cmd = fs.existsSync(tscBin) ? tscBin : 'npx';
    const args = fs.existsSync(tscBin) ? ['--noEmit'] : ['tsc', '--noEmit'];
    await execFileAsync(cmd, args, { cwd: WORKSPACE_ROOT, timeout: 40_000, env: safeEnv });
  } catch (err: unknown) {
    rollbackAll();
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const out = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim().slice(0, 320);
    return {
      ok: false,
      typeCheckOk: false,
      buildOk: false,
      restarted: false,
      rolledBackIds,
      details: `Live deploy aborted because TypeScript check failed${rolledBackIds.length > 0 ? ` (AUTO-ROLLED BACK ${rolledBackIds.length} file(s))` : ''}: ${out}`,
    };
  }

  // 2. Automated Smoke Tests before deploy (#41)
  const testFiles = ['tests/aiCouncil.test.ts', 'tests/ahraxhyBot.test.ts'].filter((tf) =>
    fs.existsSync(path.join(WORKSPACE_ROOT, tf))
  );
  if (testFiles.length > 0) {
    try {
      const tsxBin = path.join(WORKSPACE_ROOT, 'node_modules', '.bin', 'tsx');
      const cmd = fs.existsSync(tsxBin) ? tsxBin : 'npx';
      const args = fs.existsSync(tsxBin) ? ['--test', ...testFiles] : ['tsx', '--test', ...testFiles];
      await execFileAsync(cmd, args, { cwd: WORKSPACE_ROOT, timeout: 30_000, env: safeEnv });
    } catch (err: unknown) {
      rollbackAll();
      const e = err as { stdout?: string; stderr?: string; message?: string };
      const out = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim().slice(0, 320);
      return {
        ok: false,
        typeCheckOk: true,
        buildOk: false,
        restarted: false,
        rolledBackIds,
        details: `Live deploy aborted because automated tests failed${rolledBackIds.length > 0 ? ` (AUTO-ROLLED BACK ${rolledBackIds.length} file(s))` : ''}: ${out}`,
      };
    }
  }

  // 3. Non-blocking Vite production build
  try {
    const viteBin = path.join(WORKSPACE_ROOT, 'node_modules', '.bin', 'vite');
    const cmd = fs.existsSync(viteBin) ? viteBin : 'npx';
    const args = fs.existsSync(viteBin) ? ['build'] : ['vite', 'build'];
    await execFileAsync(cmd, args, { cwd: WORKSPACE_ROOT, timeout: 90_000, env: safeEnv });
  } catch (err: unknown) {
    rollbackAll();
    const e = err as { stdout?: string; stderr?: string; message?: string };
    const out = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim().slice(0, 420);
    return {
      ok: false,
      typeCheckOk: true,
      buildOk: false,
      restarted: false,
      rolledBackIds,
      details: `Live Vite build failed${rolledBackIds.length > 0 ? ` (AUTO-ROLLED BACK ${rolledBackIds.length} file(s))` : ''}: ${out}`,
    };
  }

  let restarted = false;
  let restartNote = 'Skipped restart as requested.';
  if (!params?.skipRestart) {
    const restartRes = triggerPassengerRestart(params?.reason || 'Aratraders AI 7 autonomous live build');
    restarted = restartRes.ok;
    restartNote = restartRes.details;
  }

  return {
    ok: true,
    typeCheckOk: true,
    buildOk: true,
    restarted,
    rolledBackIds,
    details: `LIVE BUILD SUCCEEDED (tsc + ${testFiles.length} test suite(s) + vite build 0 errors). ${restartNote}`,
  };
}

export function buildAndRestartLiveServer(params?: {
  reason?: string;
  autoRollbackBackupIds?: string[];
  skipRestart?: boolean;
}): LiveBuildAndRestartResult {
  const rolledBackIds: string[] = [];
  if (!isWorkspaceCodeEditable()) {
    return {
      ok: false,
      typeCheckOk: false,
      buildOk: false,
      restarted: false,
      rolledBackIds,
      details: 'Live build & restart unavailable: workspace is read-only or ALLOW_LIVE_SELF_EDIT=false.',
    };
  }

  const tsRes = runQuickTypeScriptCheck();
  if (!tsRes.ok) {
    for (const bid of [...(params?.autoRollbackBackupIds || [])].reverse()) {
      const rb = rollbackWorkspaceSourceFile(bid);
      if (rb.ok) rolledBackIds.push(bid);
    }
    return {
      ok: false,
      typeCheckOk: false,
      buildOk: false,
      restarted: false,
      rolledBackIds,
      details: `Live deploy aborted because TypeScript check failed${rolledBackIds.length > 0 ? ` (AUTO-ROLLED BACK ${rolledBackIds.length} file(s))` : ''}: ${tsRes.output.slice(0, 320)}`,
    };
  }

  let buildOk = false;
  let buildErrMsg = '';
  try {
    const viteBin = path.join(WORKSPACE_ROOT, 'node_modules', '.bin', 'vite');
    const cmd = fs.existsSync(viteBin) ? viteBin : 'npx';
    const args = fs.existsSync(viteBin) ? ['build'] : ['vite', 'build'];
    execFileSync(cmd, args, {
      cwd: WORKSPACE_ROOT,
      timeout: 90_000,
      stdio: 'pipe',
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: process.env.NODE_OPTIONS || '--max-old-space-size=512' },
    });
    buildOk = true;
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string };
    buildErrMsg = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim().slice(0, 420);
    buildOk = false;
  }

  if (!buildOk) {
    for (const bid of [...(params?.autoRollbackBackupIds || [])].reverse()) {
      const rb = rollbackWorkspaceSourceFile(bid);
      if (rb.ok) rolledBackIds.push(bid);
    }
    return {
      ok: false,
      typeCheckOk: true,
      buildOk: false,
      restarted: false,
      rolledBackIds,
      details: `Live Vite build failed${rolledBackIds.length > 0 ? ` (AUTO-ROLLED BACK ${rolledBackIds.length} file(s) to keep aratraders.space online)` : ''}: ${buildErrMsg}`,
    };
  }

  let restarted = false;
  let restartNote = 'Skipped restart as requested.';
  if (!params?.skipRestart) {
    const restartRes = triggerPassengerRestart(params?.reason || 'Aratraders AI 7 autonomous live build');
    restarted = restartRes.ok;
    restartNote = restartRes.details;
  }

  return {
    ok: true,
    typeCheckOk: true,
    buildOk: true,
    restarted,
    rolledBackIds,
    details: `LIVE BUILD SUCCEEDED (tsc + vite build 0 errors). ${restartNote}`,
  };
}

export function rollbackWorkspaceSourceFile(
  backupId?: string
): { ok: boolean; details: string } {
  if (!isWorkspaceCodeEditable()) {
    return { ok: false, details: 'Workspace code rollback is only available in Dev mode.' };
  }
  const store = readAuthorityStore();
  const targetMeta = backupId
    ? store.codeEditLog.find((b) => b.backupId === backupId)
    : store.codeEditLog.find((b) => !b.rolledBack);
  if (!targetMeta) {
    return { ok: false, details: 'No matching code backup found to roll back.' };
  }

  const backupPath = path.resolve(CODE_BACKUPS_DIR, `${targetMeta.backupId}.json`);
  if (!backupPath.startsWith(CODE_BACKUPS_DIR + path.sep) || !fs.existsSync(backupPath)) {
    return { ok: false, details: `Backup snapshot ${targetMeta.backupId} not found on disk.` };
  }

  try {
    const snap = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    const check = normalizeAndValidateWorkspacePath(snap.relativePath, 'write');
    if (!check.ok) return { ok: false, details: check.error };
    if (snap.existedBefore) {
      fs.writeFileSync(check.absolutePath, String(snap.originalContent || ''), 'utf8');
    } else if (fs.existsSync(check.absolutePath)) {
      fs.unlinkSync(check.absolutePath);
    }
    targetMeta.rolledBack = true;
    writeAuthorityStore(store);
    return {
      ok: true,
      details: `Rolled back "${check.relativePath}" to snapshot ${targetMeta.backupId}.`,
    };
  } catch (err) {
    return {
      ok: false,
      details: err instanceof Error ? err.message : 'Rollback failed.',
    };
  }
}

export interface WorkspaceSearchMatch {
  file: string;
  line: number;
  preview: string;
}

export function searchWorkspaceCode(
  queryInput: string,
  subDir = 'all'
): {
  ok: boolean;
  query: string;
  matches: WorkspaceSearchMatch[];
  truncated: boolean;
  error?: string;
} {
  const query = String(queryInput || '').trim();
  if (query.length < 2 || query.length > 160) {
    return {
      ok: false,
      query,
      matches: [],
      truncated: false,
      error: 'Search query must be between 2 and 160 characters.',
    };
  }

  const lowerQuery = query.toLowerCase();
  const cleanSub = String(subDir || 'all').trim().replace(/\\/g, '/').replace(/^\/+/, '');
  const roots: string[] =
    cleanSub === 'src' || cleanSub === 'server' || cleanSub === 'public'
      ? [cleanSub]
      : ['src', 'server', 'public'];

  const filesToScan: string[] = [];
  if (cleanSub === 'all' || cleanSub === '' || cleanSub === '.') {
    filesToScan.push('server.ts', 'index.html');
  }

  const walk = (dirAbs: string, depth: number) => {
    if (depth > 6 || filesToScan.length >= 450) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dirAbs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name.startsWith('.') || ent.name === 'node_modules' || ent.name === 'dist') continue;
      const full = path.join(dirAbs, ent.name);
      const rel = path.relative(WORKSPACE_ROOT, full).replace(/\\/g, '/');
      if (ent.isDirectory()) {
        if (rel === 'server/.data' || rel === 'data') continue;
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        const check = normalizeAndValidateWorkspacePath(rel, 'read');
        if (check.ok) {
          filesToScan.push(check.relativePath);
        }
      }
    }
  };

  for (const r of roots) {
    const abs = path.resolve(WORKSPACE_ROOT, r);
    if (abs.startsWith(WORKSPACE_ROOT + path.sep) && fs.existsSync(abs)) {
      walk(abs, 0);
    }
  }

  const matches: WorkspaceSearchMatch[] = [];
  let truncated = false;
  const MAX_MATCHES = 100;

  for (const rel of filesToScan) {
    if (matches.length >= MAX_MATCHES) {
      truncated = true;
      break;
    }
    const check = normalizeAndValidateWorkspacePath(rel, 'read');
    if (!check.ok || !fs.existsSync(check.absolutePath)) continue;
    try {
      const stat = fs.statSync(check.absolutePath);
      // Raise cap to 2.6MB so large monorepo files like server.ts are always searchable (#38)
      if (stat.size > 2_600_000) continue;
      const raw = fs.readFileSync(check.absolutePath, 'utf8');
      const lines = raw.split('\n');
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(lowerQuery)) {
          matches.push({
            file: check.relativePath,
            line: i + 1,
            preview: lines[i].trim().slice(0, 180),
          });
          if (matches.length >= MAX_MATCHES) {
            truncated = true;
            break;
          }
        }
      }
    } catch {
      // skip unreadable file
    }
  }

  return { ok: true, query, matches, truncated };
}

export interface FullDiagnosticsResult {
  ok: boolean;
  workspaceCodeEditable: boolean;
  typeCheckRan: boolean;
  typeCheckOk: boolean;
  typeCheckErrors: string[];
  buildRan: boolean;
  buildOk: boolean;
  buildOutput: string;
  summary: string;
}

export function runTypeScriptAndBuildDiagnostics(includeViteBuild = false): FullDiagnosticsResult {
  const editable = isWorkspaceCodeEditable();
  if (!editable) {
    return {
      ok: true,
      workspaceCodeEditable: false,
      typeCheckRan: false,
      typeCheckOk: true,
      typeCheckErrors: [],
      buildRan: false,
      buildOk: true,
      buildOutput: '',
      summary:
        'Running in published production container (code already compiled). Runtime health & Firestore live UI authority are active.',
    };
  }

  const tsRes = runQuickTypeScriptCheck();
  const typeCheckOk = tsRes.ok;
  const typeCheckErrors = tsRes.ok
    ? []
    : tsRes.output
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0)
        .slice(0, 25);

  let buildRan = false;
  let buildOk = true;
  let buildOutput = '';

  if (includeViteBuild && typeCheckOk) {
    buildRan = true;
    try {
      const viteBin = path.join(WORKSPACE_ROOT, 'node_modules', '.bin', 'vite');
      const cmd = fs.existsSync(viteBin) ? viteBin : 'npx';
      const args = fs.existsSync(viteBin) ? ['build'] : ['vite', 'build'];
      const out = execFileSync(cmd, args, {
        cwd: WORKSPACE_ROOT,
        timeout: 45000,
        stdio: 'pipe',
        encoding: 'utf8',
      });
      buildOk = true;
      buildOutput = String(out || 'Vite build succeeded.').slice(-600);
    } catch (err: unknown) {
      const e = err as { stdout?: string; stderr?: string; message?: string };
      buildOk = false;
      buildOutput = `${e.stdout || ''}\n${e.stderr || ''}\n${e.message || ''}`.trim().slice(0, 1200);
    }
  }

  const ok = typeCheckOk && buildOk;
  const summary = ok
    ? buildRan
      ? 'TypeScript (tsc --noEmit) PASSED with 0 errors and Vite production build PASSED with 0 errors.'
      : 'TypeScript (tsc --noEmit) PASSED with 0 errors.'
    : !typeCheckOk
    ? `TypeScript found ${typeCheckErrors.length} diagnostic line(s): ${typeCheckErrors.slice(0, 3).join(' | ')}`
    : `Vite build failed: ${buildOutput.slice(0, 260)}`;

  return {
    ok,
    workspaceCodeEditable: editable,
    typeCheckRan: true,
    typeCheckOk,
    typeCheckErrors,
    buildRan,
    buildOk,
    buildOutput,
    summary,
  };
}

export interface EndpointProbeResult {
  path: string;
  status: number;
  ok: boolean;
  latencyMs: number;
  error?: string;
}

const HEALTH_PROBE_PATHS = [
  '/api/cards/config',
  '/api/system/version',
  '/api/system/live-ui-config',
  '/api/legal/policy',
  '/api/quant/hardening-audit',
  '/robots.txt',
  '/sitemap.xml',
  '/.well-known/safewallet-compliance.json',
] as const;

export async function probeLocalEndpointsHealth(portInput?: number): Promise<{
  allHealthy: boolean;
  passengerSocketMode?: boolean;
  results: EndpointProbeResult[];
}> {
  const isPassengerUnixSocket = Boolean(
    process.env.PASSENGER_APP_ENV ||
      process.env.IN_PASSENGER ||
      (process.env.PORT && String(process.env.PORT).startsWith('/'))
  );
  const port = Number(portInput || process.env.PORT || 3000) || 3000;
  const baseUrl =
    isPassengerUnixSocket && /^https:\/\//i.test(String(process.env.APP_URL || ''))
      ? String(process.env.APP_URL).replace(/\/+$/, '')
      : `http://127.0.0.1:${port}`;
  const results: EndpointProbeResult[] = [];

  for (const endpointPath of HEALTH_PROBE_PATHS) {
    const started = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${baseUrl}${endpointPath}`, {
        method: 'GET',
        signal: controller.signal,
        headers: { 'User-Agent': 'Aratraders-AI-Council-HealthProbe/2.0' },
      });
      clearTimeout(timer);
      results.push({
        path: endpointPath,
        status: res.status,
        ok: res.status >= 200 && res.status < 400,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      results.push({
        path: endpointPath,
        status: 0,
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message.slice(0, 140) : 'Probe failed',
      });
    }
  }

  return {
    allHealthy: results.every((r) => r.ok),
    passengerSocketMode: isPassengerUnixSocket,
    results,
  };
}

export interface JsonStoreIntegrityReport {
  checkedFiles: string[];
  repairedFiles: string[];
  healthy: boolean;
  notes: string[];
}

export function verifyAndHealJsonStores(): JsonStoreIntegrityReport {
  const dataDir = path.join(WORKSPACE_ROOT, 'data');
  const backupsDir = path.join(dataDir, 'backups');
  const storeFiles = [
    'safewallet-ai-council.json',
    'safewallet-cards.json',
    'safewallet-partners.json',
    'safewallet-admin-control.json',
  ];

  const checkedFiles: string[] = [];
  const repairedFiles: string[] = [];
  const notes: string[] = [];

  for (const name of storeFiles) {
    const filePath = path.join(dataDir, name);
    if (!fs.existsSync(filePath)) continue;
    checkedFiles.push(name);
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      JSON.parse(raw);
    } catch (parseErr) {
      // Corrupt JSON detected: quarantine corrupt copy first, then restore newest valid backup if available
      const corruptCopy = path.join(dataDir, `${name}.corrupt.${Date.now()}`);
      try {
        fs.copyFileSync(filePath, corruptCopy);
      } catch {
        // ignore quarantine error
      }
      let restored = false;
      if (fs.existsSync(backupsDir)) {
        try {
          const candidates = fs
            .readdirSync(backupsDir)
            .filter((f) => f.includes(name.replace('.json', '')) && f.endsWith('.json'))
            .sort()
            .reverse();
          for (const cand of candidates) {
            const candPath = path.join(backupsDir, cand);
            try {
              const rawCand = fs.readFileSync(candPath, 'utf8');
              JSON.parse(rawCand);
              const tmp = `${filePath}.recover.tmp`;
              fs.writeFileSync(tmp, rawCand, 'utf8');
              fs.renameSync(tmp, filePath);
              repairedFiles.push(name);
              notes.push(`Recovered corrupt "${name}" from verified backup "${cand}".`);
              restored = true;
              break;
            } catch {
              continue;
            }
          }
        } catch {
          // ignore backup walk error
        }
      }
      if (!restored) {
        notes.push(
          `Detected corrupt JSON in "${name}" (${parseErr instanceof Error ? parseErr.message.slice(0, 80) : 'parse error'}); quarantined copy saved.`
        );
      }
    }
  }

  return {
    checkedFiles,
    repairedFiles,
    healthy: notes.length === 0 || repairedFiles.length === notes.length,
    notes,
  };
}

