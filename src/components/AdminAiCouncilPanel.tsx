import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bot,
  Camera,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crown,
  Download,
  File as FileIcon,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  Gavel,
  Image as ImageIcon,
  Info,
  Landmark,
  Lock,
  Maximize2,
  MessageCircle,
  Music,
  Paperclip,
  Play,
  RefreshCw,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import {
  loadLiveSystemUiConfig,
  saveLiveSystemUiConfig,
  type LiveSystemUiConfig,
} from '../lib/firebase';
import aiCooAvatar from '../assets/images/ai_coo_mercer_1797625993146.jpg';
import aiCfoAvatar from '../assets/images/ai_cfo_sterling_1797625993735.jpg';
import aiCisoAvatar from '../assets/images/ai_ciso_kovacs_1797625994979.jpg';
import aiDevAvatar from '../assets/images/ai_dev_chen_1797625994971.jpg';
import aiDevopsAvatar from '../assets/images/ai_devops_amina_1797625997201.jpg';
import aiPartnerAvatar from '../assets/images/ai_partner_priya_1797625998401.jpg';

type AiExpertRoleId =
  | 'cfo_accountant'
  | 'ciso_security'
  | 'lead_developer'
  | 'devops_updater'
  | 'chief_compliance'
  | 'partner_api_lead'
  | 'coo_orchestrator';

interface AiExpertProfile {
  id: AiExpertRoleId;
  name: string;
  title: string;
  shortTitle: string;
  credentials: string;
  department: string;
  accentColor: string;
  mandate: string;
  dependencies: AiExpertRoleId[];
}

type CouncilAttachmentKind =
  | 'video'
  | 'image'
  | 'pdf'
  | 'audio'
  | 'document'
  | 'spreadsheet'
  | 'code'
  | 'other';

interface CouncilMessageAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: CouncilAttachmentKind;
}

interface PendingUploadItem {
  id: string;
  file: File;
  kind: CouncilAttachmentKind;
  previewUrl?: string;
}

interface CouncilMessageScreenshot {
  id: string;
  view: string;
  title: string;
  caption: string;
  width: number;
  height: number;
  createdAt: number;
}

interface AiCouncilChatMessage {
  id: string;
  sessionId: string;
  senderType: 'ceo' | 'ai_expert' | 'system';
  senderId: 'ceo' | 'system' | AiExpertRoleId;
  senderName: string;
  senderTitle: string;
  replyToRole?: AiExpertRoleId | 'ceo' | 'all';
  kind: string;
  content: string;
  attachments?: CouncilMessageAttachment[];
  screenshots?: CouncilMessageScreenshot[];
  decisions?: string[];
  actionsExecuted?: string[];
  createdAt: number;
}

interface LiveSystemErrorRecord {
  id: string;
  severity: 'info' | 'warning' | 'high' | 'critical';
  category: string;
  endpoint: string;
  statusCode: number;
  code: string;
  message: string;
  count: number;
  firstSeenAt: number;
  lastSeenAt: number;
  resolved: boolean;
  resolvedBy?: string;
  resolutionNote?: string;
  resolvedAt?: number;
}

interface AiCouncilActionLog {
  id: string;
  actionType: string;
  initiatedBy: string;
  reason: string;
  outcome: 'executed' | 'noop' | 'blocked';
  details: string;
  createdAt: number;
}

interface TreasuryRevenueEntry {
  id: string;
  referenceId: string;
  sourceType: string;
  amountUsd: number;
  fromWallet: string;
  description: string;
  treasuryCardId: string;
  treasuryBalanceAfterUsd: number;
  createdAt: number;
}

interface UserDisciplinaryVerdict {
  id: string;
  walletAddress: string;
  cardId?: string;
  offense: string;
  severity: 'minor' | 'moderate' | 'severe' | 'critical';
  verdictAction: string;
  enforcementSummary: string;
  reason: string;
  issuedBy: string;
  createdAt: number;
}

interface SafeWalletLegalPolicy {
  version: string;
  effectiveDate: string;
  title: string;
  summary: string;
  privacyPolicy: string;
  termsOfService: string;
  updatedBy: string;
  changeNote: string;
  updatedAt: number;
  history: Array<{
    version: string;
    changeNote: string;
    updatedBy: string;
    updatedAt: number;
  }>;
}

interface CouncilStatePayload {
  ok: boolean;
  ceoEmail: string;
  experts: AiExpertProfile[];
  messages: AiCouncilChatMessage[];
  errors: LiveSystemErrorRecord[];
  actionHistory: AiCouncilActionLog[];
  userVerdicts?: UserDisciplinaryVerdict[];
  legalPolicy?: SafeWalletLegalPolicy;
  schedule: {
    roundtableIntervalMs: number;
    hourlyAuditIntervalMs: number;
    lastRoundtableAt: number;
    nextRoundtableAt: number;
    roundtableCount: number;
    lastHourlyAuditAt: number;
    nextHourlyAuditAt: number;
    hourlyAuditCount: number;
    lastGeminiModel: string;
    lastGeminiError: string | null;
    lastGeminiSuccessAt: number;
    lastZeroErrorSweepAt?: number;
    zeroErrorSweepCount?: number;
    selfHealRecoveriesCount?: number;
    systemZeroErrorOnline?: boolean;
  };
  treasuryCard: {
    id: string;
    maskedPan: string;
    last4: string;
    balanceUsd: number;
    totalRevenueCollectedUsd: number;
    recentRevenueEntriesCount: number;
    onChainAddress: string | null;
    frozen: boolean;
  } | null;
  treasuryLedger: TreasuryRevenueEntry[];
  globalActivityFeed?: Array<{
    id: string;
    type: string;
    severity: 'info' | 'notice' | 'warning' | 'critical';
    title: string;
    summary: string;
    walletAddress?: string;
    cardNumberMasked?: string;
    amountUsd?: number;
    region?: string;
    aiInspected: boolean;
    aiVerdictNote: string;
    createdAt: number;
  }>;
  metrics: {
    totalCards: number;
    duplicateAdminCardsDetected: number;
    pendingPartnerPayoutsCount: number;
    pendingPartnerPayoutsUsd: number;
    approvedPartners: number;
  };
  pendingApprovals?: Array<{
    id: string;
    actionType: string;
    initiatedBy: string;
    reason: string;
    status: 'pending' | 'approved' | 'rejected';
    createdAt: number;
  }>;
  providerTelemetry?: {
    totalCalls: number;
    totalEstimatedTokens: number;
    totalEstimatedCostUsd: number;
    providers: Array<{
      provider: string;
      calls: number;
      successes: number;
      failures: number;
      avgLatencyMs: number;
      estimatedCostUsd: number;
    }>;
  };
  error?: string;
}

type CouncilSubTab = 'chat' | 'governance' | 'errors' | 'treasury' | 'roster';

const EXPERT_STYLE_MAP: Record<
  AiExpertRoleId,
  {
    nameText: string;
    dotBg: string;
    ringClass: string;
    quoteBorder: string;
    initials: string;
    avatarSrc?: string;
    zoomCrop?: boolean;
  }
> = {
  cfo_accountant: {
    nameText: 'text-amber-700 dark:text-amber-300',
    dotBg: 'bg-amber-500',
    ringClass: 'ring-amber-400/70',
    quoteBorder: 'border-l-amber-500',
    initials: 'VS',
    avatarSrc: aiCfoAvatar,
  },
  ciso_security: {
    nameText: 'text-rose-700 dark:text-rose-400',
    dotBg: 'bg-rose-500',
    ringClass: 'ring-rose-400/70',
    quoteBorder: 'border-l-rose-500',
    initials: 'EK',
    avatarSrc: aiCisoAvatar,
  },
  lead_developer: {
    nameText: 'text-sky-700 dark:text-sky-400',
    dotBg: 'bg-sky-500',
    ringClass: 'ring-sky-400/70',
    quoteBorder: 'border-l-sky-500',
    initials: 'MC',
    avatarSrc: aiDevAvatar,
  },
  devops_updater: {
    nameText: 'text-emerald-700 dark:text-emerald-400',
    dotBg: 'bg-emerald-500',
    ringClass: 'ring-emerald-400/70',
    quoteBorder: 'border-l-emerald-500',
    initials: 'AA',
    avatarSrc: aiDevopsAvatar,
    zoomCrop: true,
  },
  chief_compliance: {
    nameText: 'text-purple-700 dark:text-purple-400',
    dotBg: 'bg-purple-500',
    ringClass: 'ring-purple-400/70',
    quoteBorder: 'border-l-purple-500',
    initials: 'HL',
  },
  partner_api_lead: {
    nameText: 'text-cyan-700 dark:text-cyan-400',
    dotBg: 'bg-cyan-500',
    ringClass: 'ring-cyan-400/70',
    quoteBorder: 'border-l-cyan-500',
    initials: 'PS',
    avatarSrc: aiPartnerAvatar,
  },
  coo_orchestrator: {
    nameText: 'text-yellow-700 dark:text-yellow-300',
    dotBg: 'bg-yellow-500',
    ringClass: 'ring-yellow-400/70',
    quoteBorder: 'border-l-yellow-500',
    initials: 'JM',
    avatarSrc: aiCooAvatar,
  },
};

function AiExpertAvatar({
  roleId,
  name,
  size = 'md',
}: {
  roleId?: string;
  name?: string;
  size?: 'xs' | 'md' | 'lg';
}) {
  const style =
    EXPERT_STYLE_MAP[(roleId as AiExpertRoleId) || 'coo_orchestrator'] ||
    EXPERT_STYLE_MAP.coo_orchestrator;
  const dim =
    size === 'xs'
      ? 'w-4 h-4'
      : size === 'lg'
      ? 'w-11 h-11'
      : 'w-8 h-8';
  const ring = size === 'xs' ? 'ring-1' : 'ring-2';

  if (style.avatarSrc) {
    return (
      <div
        className={`${dim} rounded-full overflow-hidden shrink-0 ${ring} ${style.ringClass} bg-[#111B21] shadow-sm`}
      >
        <img
          src={style.avatarSrc}
          alt={name || style.initials}
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover object-top ${style.zoomCrop ? 'scale-125' : ''}`}
        />
      </div>
    );
  }

  // Bespoke illustrated executive portrait avatar for Dr. Henrik Lindqvist (Chief Compliance)
  return (
    <div
      className={`${dim} rounded-full overflow-hidden shrink-0 ${ring} ${style.ringClass} bg-gradient-to-br from-[#2B174D] via-[#1C1233] to-[#0D0A1A] shadow-sm flex items-center justify-center`}
      title={name || 'Dr. Henrik Lindqvist'}
    >
      <svg viewBox="0 0 64 64" className="w-full h-full" aria-hidden="true">
        <defs>
          <radialGradient id="henrikBg" cx="50%" cy="35%" r="65%">
            <stop offset="0%" stopColor="#6D28D9" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#120B24" stopOpacity="1" />
          </radialGradient>
        </defs>
        <rect width="64" height="64" fill="url(#henrikBg)" />
        {/* Tailored Suit & Collar */}
        <path d="M12 64 C13 49 21 44 32 44 C43 44 51 49 52 64 Z" fill="#1E1B2E" />
        <path d="M25 45 L32 56 L39 45 Z" fill="#F8FAFC" />
        <path d="M30 49 L32 60 L34 49 L32 47 Z" fill="#A855F7" />
        {/* Neck & Face */}
        <rect x="28" y="36" width="8" height="10" rx="3" fill="#E8C3A8" />
        <ellipse cx="32" cy="27" rx="11.5" ry="13.5" fill="#F1CFB6" />
        {/* Silver-Blonde Executive Hair */}
        <path
          d="M20 24 C20 14 26 11 33 11 C40 11 44 15 44 24 C42 19 38 17 32 17 C26 17 22 19 20 24 Z"
          fill="#CBD5E1"
        />
        {/* Minimalist Glasses & Calm Expression */}
        <rect x="23.5" y="24" width="7" height="4.5" rx="1.5" fill="none" stroke="#334155" strokeWidth="1.2" />
        <rect x="33.5" y="24" width="7" height="4.5" rx="1.5" fill="none" stroke="#334155" strokeWidth="1.2" />
        <line x1="30.5" y1="26" x2="33.5" y2="26" stroke="#334155" strokeWidth="1.2" />
        <circle cx="27" cy="26.3" r="1.1" fill="#1E293B" />
        <circle cx="37" cy="26.3" r="1.1" fill="#1E293B" />
        <path d="M28.5 33.5 Q32 35.8 35.5 33.5" fill="none" stroke="#9A6B54" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function fmtFullDateTime(ts?: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '—';
  }
}

function fmtWaClock(ts?: number): string {
  if (!ts) return '';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function fmtWaDateLabel(ts: number, isSw: boolean): string {
  try {
    const d = new Date(ts);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const sameDay = (a: Date, b: Date) =>
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate();
    if (sameDay(d, today)) return isSw ? 'Leo' : 'Today';
    if (sameDay(d, yesterday)) return isSw ? 'Jana' : 'Yesterday';
    return d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

const MAX_UPLOAD_FILES = 5;
const MAX_UPLOAD_FILE_BYTES = 100 * 1024 * 1024; // 100 MB

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function classifyClientFileKind(file: File): CouncilAttachmentKind {
  const name = (file.name || '').toLowerCase();
  const m = (file.type || '').toLowerCase();
  if (m.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|mpeg|mpg|3gp|m4v|flv|wmv)$/.test(name)) {
    return 'video';
  }
  if ((m.startsWith('image/') && !name.endsWith('.svg')) || /\.(png|jpe?g|webp|gif|heic|heif|bmp|avif)$/.test(name)) {
    return 'image';
  }
  if (m === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (m.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac|opus|amr)$/.test(name)) return 'audio';
  if (/\.(xlsx|xls|xlsm|xlsb|ods|csv|tsv)$/.test(name) || m.includes('spreadsheet') || m.includes('excel')) {
    return 'spreadsheet';
  }
  if (/\.(docx?|pptx?|odt|rtf)$/.test(name) || m.includes('wordprocessing')) return 'document';
  if (/\.(txt|md|json|jsonl|xml|ya?ml|html?|css|scss|jsx?|tsx?|py|sql|log|sh|sol|rs|go|java|kt|swift|c|cpp|h|php|rb|svg)$/.test(name) || m.startsWith('text/')) {
    return 'code';
  }
  return 'other';
}

function getAttachmentVisualMeta(kind: CouncilAttachmentKind): {
  label: string;
  badgeClass: string;
  Icon: typeof FileIcon;
} {
  switch (kind) {
    case 'video':
      return { label: 'VIDEO', badgeClass: 'bg-rose-500/20 text-rose-700 dark:text-rose-300', Icon: Film };
    case 'image':
      return { label: 'IMAGE', badgeClass: 'bg-sky-500/20 text-sky-700 dark:text-sky-300', Icon: ImageIcon };
    case 'pdf':
      return { label: 'PDF', badgeClass: 'bg-red-500/20 text-red-700 dark:text-red-300', Icon: FileText };
    case 'audio':
      return { label: 'AUDIO', badgeClass: 'bg-purple-500/20 text-purple-700 dark:text-purple-300', Icon: Music };
    case 'spreadsheet':
      return { label: 'SHEET', badgeClass: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300', Icon: FileSpreadsheet };
    case 'document':
      return { label: 'DOC', badgeClass: 'bg-blue-500/20 text-blue-700 dark:text-blue-300', Icon: FileText };
    case 'code':
      return { label: 'CODE/TEXT', badgeClass: 'bg-amber-500/20 text-amber-700 dark:text-amber-300', Icon: FileCode };
    default:
      return { label: 'FILE', badgeClass: 'bg-slate-500/20 text-slate-700 dark:text-slate-300', Icon: FileIcon };
  }
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  // Safely parses **bold**, *bold*, and `code` tokens into pure React elements (no raw HTML)
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const inner = part.slice(2, -2);
      return (
        <strong
          key={idx}
          className="font-extrabold tracking-[0.015em] text-[#0B141A] dark:text-white"
        >
          {inner}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      const inner = part.slice(1, -1);
      return (
        <strong
          key={idx}
          className="font-bold tracking-[0.01em] text-[#0B141A] dark:text-white"
        >
          {inner}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      const inner = part.slice(1, -1);
      return (
        <code
          key={idx}
          className="font-mono text-[11.5px] px-1.5 py-0.5 rounded bg-black/[0.07] dark:bg-white/10 text-[#075E54] dark:text-emerald-300"
        >
          {inner}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedCouncilText({ content }: { content: string }) {
  const normalized = String(content || '').replace(/\r\n/g, '\n').trim();
  const blocks = normalized.split(/\n{2,}/).filter((b) => b.trim().length > 0);

  return (
    <div className="space-y-2.5 text-[13px] leading-[1.55] break-words">
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n').filter((l) => l.trim().length > 0);
        return (
          <div key={bIdx} className="space-y-1.5">
            {lines.map((rawLine, lIdx) => {
              const trimmed = rawLine.trim();
              const bulletMatch = trimmed.match(/^(?:•|-|\*)\s+(.*)$/);
              if (bulletMatch) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 pl-0.5">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-[#00A884] shrink-0" />
                    <span className="min-w-0 flex-1">{renderInlineFormatting(bulletMatch[1])}</span>
                  </div>
                );
              }
              const headingLine =
                trimmed.startsWith('**') &&
                trimmed.endsWith('**') &&
                trimmed.indexOf('**', 2) === trimmed.length - 2;
              if (headingLine) {
                return (
                  <div
                    key={lIdx}
                    className="text-[12px] font-extrabold uppercase tracking-[0.04em] text-[#075E54] dark:text-emerald-300 pt-0.5"
                  >
                    {trimmed.slice(2, -2)}
                  </div>
                );
              }
              return (
                <p key={lIdx} className="whitespace-pre-wrap">
                  {renderInlineFormatting(trimmed)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

async function downloadScreenshotAsPng(objectUrl: string, shot: CouncilMessageScreenshot): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => {
      try {
        const scale = 2;
        const canvas = document.createElement('canvas');
        canvas.width = (shot.width || 960) * scale;
        canvas.height = (shot.height || 640) * scale;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          if (!blob) {
            reject(new Error('PNG export failed'));
            return;
          }
          const dlUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = dlUrl;
          a.download = `safewallet-${shot.view}-${shot.id}.png`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
          resolve();
        }, 'image/png');
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('Image load error'));
    img.src = objectUrl;
  });
}

function CouncilScreenshotCard({
  shot,
  fbUser,
  isSw,
  onZoom,
  onDownloadError,
}: {
  shot: CouncilMessageScreenshot;
  fbUser: User | null;
  isSw: boolean;
  onZoom: (url: string, shot: CouncilMessageScreenshot) => void;
  onDownloadError: () => void;
}) {
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    let localUrl: string | null = null;
    async function load() {
      if (!fbUser) return;
      try {
        const idToken = await fbUser.getIdToken();
        const res = await fetch(`/api/admin/ai-council/screenshot/${encodeURIComponent(shot.id)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (!res.ok) throw new Error('Screenshot unavailable');
        const blob = await res.blob();
        localUrl = URL.createObjectURL(blob);
        if (active) {
          setImgUrl(localUrl);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      }
    }
    void load();
    return () => {
      active = false;
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [shot.id, fbUser]);

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!imgUrl || downloading) return;
    setDownloading(true);
    try {
      await downloadScreenshotAsPng(imgUrl, shot);
    } catch {
      onDownloadError();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="rounded-xl overflow-hidden border border-black/15 dark:border-white/15 bg-[#0B0714] shadow-sm">
      <div className="relative aspect-[3/2] w-full bg-[#0B0714] flex items-center justify-center group">
        {imgUrl ? (
          <button
            type="button"
            onClick={() => onZoom(imgUrl, shot)}
            className="w-full h-full block text-left cursor-zoom-in focus:outline-none"
            aria-label={isSw ? 'Kuza screenshot' : 'Zoom screenshot'}
          >
            <img
              src={imgUrl}
              alt={shot.title}
              className="w-full h-full object-cover"
            />
            <div className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/75 border border-emerald-400/40 text-[9.5px] font-mono font-bold text-emerald-300 inline-flex items-center gap-1">
              <Camera className="w-2.5 h-2.5" />
              <span>LIVE SCREENSHOT</span>
            </div>
            <div className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 text-white flex items-center justify-center opacity-85 group-hover:opacity-100 transition-opacity">
              <Maximize2 className="w-3.5 h-3.5" />
            </div>
          </button>
        ) : failed ? (
          <div className="p-4 text-center text-[11px] text-slate-400">
            {isSw ? 'Screenshot hii haipatikani tena (imeisha muda).' : 'This screenshot has expired.'}
          </div>
        ) : (
          <div className="p-4 text-center text-[11px] text-emerald-300/80 inline-flex items-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>{isSw ? 'Inapakia screenshot halisi...' : 'Loading live screenshot...'}</span>
          </div>
        )}
      </div>

      <div className="px-2.5 py-2 bg-[#141024] text-slate-200 flex items-center justify-between gap-2 border-t border-white/10">
        <div className="min-w-0">
          <div className="text-[11.5px] font-bold text-white truncate">{shot.title}</div>
          <div className="text-[10px] text-slate-400 truncate">{shot.caption}</div>
        </div>
        {imgUrl && (
          <button
            type="button"
            disabled={downloading}
            onClick={(e) => void handleDownload(e)}
            className="h-7 px-2.5 rounded-lg bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
          >
            <Download className="w-3 h-3" />
            <span>PNG</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function AdminAiCouncilPanel({
  fbUser,
  onAfterServerAction,
  standaloneFullPage = false,
  onClose,
}: {
  fbUser: User | null;
  onAfterServerAction?: () => void;
  standaloneFullPage?: boolean;
  onClose?: () => void;
}) {
  const { language, pushToast } = useWallet();
  const isSw = language === 'sw';

  const [subTab, setSubTab] = useState<CouncilSubTab>('chat');
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<CouncilStatePayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTelemetryDrawer, setShowTelemetryDrawer] = useState(false);

  const [ceoInput, setCeoInput] = useState('');
  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);
  const [isDragActive, setIsDragActive] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [targetRole, setTargetRole] = useState<AiExpertRoleId | 'all'>('all');
  const [sending, setSending] = useState(false);
  const [runningRoundtable, setRunningRoundtable] = useState(false);
  const [runningHourly, setRunningHourly] = useState(false);
  const [runningZeroErrorSweep, setRunningZeroErrorSweep] = useState(false);
  const [resolvingErrorId, setResolvingErrorId] = useState<string | null>(null);
  const [resolvingApprovalId, setResolvingApprovalId] = useState<string | null>(null);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatRoleFilter, setChatRoleFilter] = useState<string>('all');
  const [sseConnected, setSseConnected] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [lightboxShot, setLightboxShot] = useState<{
    url: string;
    shot: CouncilMessageScreenshot;
  } | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadsRef = useRef<PendingUploadItem[]>([]);

  useEffect(() => {
    pendingUploadsRef.current = pendingUploads;
  }, [pendingUploads]);

  useEffect(() => {
    return () => {
      pendingUploadsRef.current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      });
    };
  }, []);

  const addSelectedFiles = useCallback(
    (incoming: FileList | File[]) => {
      const list = Array.from(incoming || []);
      if (list.length === 0) return;

      setPendingUploads((prev) => {
        const remaining = MAX_UPLOAD_FILES - prev.length;
        if (remaining <= 0) {
          pushToast(
            isSw
              ? `Upeo ni mafaili ${MAX_UPLOAD_FILES} kwa ujumbe mmoja.`
              : `Maximum ${MAX_UPLOAD_FILES} files per message.`,
            'error'
          );
          return prev;
        }
        const next: PendingUploadItem[] = [...prev];
        let skippedOversize = 0;

        for (const file of list.slice(0, remaining)) {
          if (file.size > MAX_UPLOAD_FILE_BYTES) {
            skippedOversize += 1;
            continue;
          }
          const kind = classifyClientFileKind(file);
          const previewUrl =
            kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : undefined;
          next.push({
            id: `up_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            file,
            kind,
            previewUrl,
          });
        }

        if (skippedOversize > 0) {
          pushToast(
            isSw
              ? 'Faili moja au zaidi limezidi 100 MB na halijaongezwa.'
              : 'One or more files exceeded 100 MB and were skipped.',
            'error'
          );
        }
        if (list.length > remaining) {
          pushToast(
            isSw
              ? `Mafaili ${remaining} tu yameongezwa (upeo ni ${MAX_UPLOAD_FILES}).`
              : `Only ${remaining} file(s) added (max ${MAX_UPLOAD_FILES}).`,
            'info'
          );
        }
        return next;
      });
    },
    [isSw, pushToast]
  );

  const removePendingUpload = useCallback((id: string) => {
    setPendingUploads((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  }, []);

  const clearPendingUploads = useCallback(() => {
    setPendingUploads((prev) => {
      prev.forEach((p) => {
        if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
      });
      return [];
    });
  }, []);

  const loadState = useCallback(
    async (silent = false) => {
      if (!fbUser) return;
      if (!silent) setLoading(true);
      try {
        const idToken = await fbUser.getIdToken();
        // Hydrate latest Firestore live UI config into server memory on initial load so fresh containers match Cloud
        if (!silent) {
          try {
            const cloudUi = await loadLiveSystemUiConfig();
            if (cloudUi) {
              await fetch('/api/admin/live-ui-config/hydrate', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({ config: cloudUi }),
              });
            }
          } catch {
            // non-fatal hydration fallback
          }
        }
        const res = await fetch('/api/admin/ai-council/state', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({}),
        });
        const json = (await res.json()) as CouncilStatePayload;
        if (!res.ok || !json.ok) {
          throw new Error(json.error || 'Failed to load CEO AI Council state.');
        }
        setState(json);
        setErrorMsg(null);
      } catch (err) {
        if (!silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Unable to reach AI Council');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [fbUser]
  );

  useEffect(() => {
    void loadState(false);
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadState(true);
    }, 90_000);
    return () => window.clearInterval(timer);
  }, [loadState]);

  // Authenticated SSE real-time push subscription (uses Bearer header, never puts tokens in URLs) (#20, #46)
  useEffect(() => {
    if (!fbUser) return;
    const abortCtrl = new AbortController();
    let active = true;

    const connectStream = async () => {
      try {
        const idToken = await fbUser.getIdToken();
        const res = await fetch('/api/admin/ai-council/stream', {
          headers: {
            Authorization: `Bearer ${idToken}`,
            Accept: 'text/event-stream',
          },
          signal: abortCtrl.signal,
        });
        if (!res.ok || !res.body) return;
        if (active) setSseConnected(true);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (active) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() || '';
          for (const frame of frames) {
            if (/^event:\s*(council_updated|approval_queued|approval_resolved)/m.test(frame)) {
              void loadState(true);
            }
          }
        }
      } catch {
        // Fallback polling continues silently
      } finally {
        if (active) setSseConnected(false);
      }
    };

    void connectStream();
    return () => {
      active = false;
      abortCtrl.abort();
    };
  }, [fbUser, loadState]);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    if (chatEndRef.current) {
      chatEndRef.current.scrollIntoView({ behavior, block: 'end' });
    } else if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    if (subTab === 'chat') {
      const id = window.requestAnimationFrame(() => scrollToBottom('auto'));
      return () => window.cancelAnimationFrame(id);
    }
  }, [state?.messages.length, subTab, scrollToBottom]);

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 120);
  };

  const handleSendCeoMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = ceoInput.trim();
    const hasFiles = pendingUploads.length > 0;
    if ((!text && !hasFiles) || !fbUser || sending) return;
    setSending(true);
    setUploadingMedia(hasFiles);
    try {
      const idToken = await fbUser.getIdToken(true);
      let res: Response;
      if (hasFiles) {
        const formData = new FormData();
        formData.append('message', text);
        formData.append('targetRoleId', targetRole);
        pendingUploads.forEach((item) => {
          formData.append('files', item.file, item.file.name);
        });
        res = await fetch('/api/admin/ai-council/ceo-message-upload', {
          method: 'POST',
          headers: { Authorization: `Bearer ${idToken}` },
          body: formData,
        });
      } else {
        res = await fetch('/api/admin/ai-council/ceo-message', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            message: text,
            targetRoleId: targetRole,
          }),
        });
      }
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        actionsExecuted?: string[];
        liveUiConfig?: LiveSystemUiConfig;
        liveUiChanged?: boolean;
        codeEdited?: boolean;
      };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'AI Council could not respond right now.', 'error');
      } else {
        setCeoInput('');
        if (hasFiles) {
          clearPendingUploads();
        }
        if (json.liveUiChanged && json.liveUiConfig) {
          try {
            const saved = await saveLiveSystemUiConfig(fbUser, json.liveUiConfig);
            const activeUi = saved || json.liveUiConfig;
            window.dispatchEvent(new CustomEvent('safewallet:live-ui-updated', { detail: activeUi }));
            pushToast(
              isSw
                ? `Mabadiliko ya UI/SEO (v${activeUi.version}) yamehifadhiwa kudumu kwenye Firestore na yako live duniani kote.`
                : `Live UI/SEO v${activeUi.version} saved permanently to Firestore for all users & deployments.`,
              'success'
            );
          } catch {
            window.dispatchEvent(
              new CustomEvent('safewallet:live-ui-updated', { detail: json.liveUiConfig })
            );
          }
        }
        if (json.codeEdited) {
          pushToast(
            isSw
              ? 'Code za mfumo zimehaririwa na kuhakikiwa (TypeScript OK) — ziko tayari ku-Publish.'
              : 'Workspace source code updated & TypeScript-verified — ready for Publish/Deploy.',
            'success'
          );
        }
        if (json.actionsExecuted && json.actionsExecuted.length > 0) {
          pushToast(
            isSw
              ? `Wataalamu wa AI wametekeleza hatua ${json.actionsExecuted.length} kwenye mfumo.`
              : `AI Council executed ${json.actionsExecuted.length} system action(s).`,
            'success'
          );
          window.dispatchEvent(new CustomEvent('safewallet:admin-state-updated'));
          onAfterServerAction?.();
        }
      }
      await loadState(true);
      window.setTimeout(() => scrollToBottom('smooth'), 60);
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error contacting AI Council.', 'error');
    } finally {
      setSending(false);
      setUploadingMedia(false);
    }
  };

  const handleRunRoundtable = async () => {
    if (!fbUser || runningRoundtable) return;
    setRunningRoundtable(true);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch('/api/admin/ai-council/run-roundtable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        messagesAdded?: number;
        actionsExecuted?: string[];
        liveUiChanged?: boolean;
        liveUiConfig?: LiveSystemUiConfig;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Roundtable could not complete.', 'error');
      } else {
        if (json.liveUiChanged && json.liveUiConfig) {
          try {
            const saved = await saveLiveSystemUiConfig(fbUser, json.liveUiConfig);
            window.dispatchEvent(new CustomEvent('safewallet:live-ui-updated', { detail: saved || json.liveUiConfig }));
          } catch {
            window.dispatchEvent(new CustomEvent('safewallet:live-ui-updated', { detail: json.liveUiConfig }));
          }
        }
        pushToast(
          isSw
            ? `Kikao cha wataalamu 7 kimekamilika (${json.messagesAdded || 0} michango halisi).`
            : `7-Expert Roundtable completed (${json.messagesAdded || 0} live turns).`,
          'success'
        );
        if (json.actionsExecuted && json.actionsExecuted.length > 0) {
          onAfterServerAction?.();
        }
      }
      await loadState(true);
      window.setTimeout(() => scrollToBottom('smooth'), 60);
    } catch {
      pushToast('Network error running roundtable.', 'error');
    } finally {
      setRunningRoundtable(false);
    }
  };

  const handleRunHourlyAudit = async () => {
    if (!fbUser || runningHourly) return;
    setRunningHourly(true);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch('/api/admin/ai-council/run-hourly-audit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        deterministicActions?: string[];
        aiActions?: string[];
        liveUiChanged?: boolean;
        liveUiConfig?: LiveSystemUiConfig;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Hourly server audit failed.', 'error');
      } else {
        if (json.liveUiChanged && json.liveUiConfig) {
          try {
            const saved = await saveLiveSystemUiConfig(fbUser, json.liveUiConfig);
            window.dispatchEvent(new CustomEvent('safewallet:live-ui-updated', { detail: saved || json.liveUiConfig }));
          } catch {
            window.dispatchEvent(new CustomEvent('safewallet:live-ui-updated', { detail: json.liveUiConfig }));
          }
        }
        const count = (json.deterministicActions?.length || 0) + (json.aiActions?.length || 0);
        pushToast(
          isSw
            ? `Ukaguzi wa saa 1 & Auto-Update ya seva umekamilika (hatua ${count}).`
            : `1-Hour Server Audit & Auto-Update completed (${count} action(s)).`,
          'success'
        );
        onAfterServerAction?.();
      }
      await loadState(true);
      window.setTimeout(() => scrollToBottom('smooth'), 60);
    } catch {
      pushToast('Network error running hourly audit.', 'error');
    } finally {
      setRunningHourly(false);
    }
  };

  const handleRunZeroErrorSweep = async () => {
    if (!fbUser || runningZeroErrorSweep) return;
    setRunningZeroErrorSweep(true);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch('/api/admin/ai-council/zero-error-sweep', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        systemZeroErrorOnline?: boolean;
        unresolvedErrorsAfter?: number;
        liveUiChanged?: boolean;
        liveUiConfig?: LiveSystemUiConfig;
        summary?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Autonomous Zero-Error Sweep failed.', 'error');
      } else {
        if (json.liveUiChanged && json.liveUiConfig) {
          try {
            const saved = await saveLiveSystemUiConfig(fbUser, json.liveUiConfig);
            window.dispatchEvent(new CustomEvent('safewallet:live-ui-updated', { detail: saved || json.liveUiConfig }));
          } catch {
            window.dispatchEvent(new CustomEvent('safewallet:live-ui-updated', { detail: json.liveUiConfig }));
          }
        }
        pushToast(
          json.systemZeroErrorOnline
            ? isSw
              ? 'AI 7 wamekamilisha self-heal: Mfumo mzima uko ONLINE bila errors (0 errors).'
              : '7-AI Self-Heal complete: Entire system is ONLINE with 0 errors.'
            : json.summary || (isSw ? 'Ukaguzi wa self-heal umekamilika.' : 'Self-heal sweep completed.'),
          'success'
        );
        onAfterServerAction?.();
      }
      await loadState(true);
      window.setTimeout(() => scrollToBottom('smooth'), 60);
    } catch {
      pushToast(isSw ? 'Hitilafu ya mtandao.' : 'Network error running zero-error sweep.', 'error');
    } finally {
      setRunningZeroErrorSweep(false);
    }
  };

  const handleResolveError = async (errorId: string) => {
    if (!fbUser) return;
    setResolvingErrorId(errorId);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch('/api/admin/ai-council/resolve-error', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          errorId,
          note: 'Verified & resolved by CEO',
        }),
      });
      if (res.ok) {
        pushToast(isSw ? 'Kosa limewekwa alama kuwa limetatuliwa.' : 'Error marked resolved.', 'success');
        await loadState(true);
      }
    } finally {
      setResolvingErrorId(null);
    }
  };

  const handleApprovalDecision = async (approvalId: string, decision: 'approve' | 'reject') => {
    if (!fbUser) return;
    setResolvingApprovalId(approvalId);
    try {
      const idToken = await fbUser.getIdToken(true);
      const res = await fetch(`/api/admin/ai-council/approvals/${encodeURIComponent(approvalId)}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ decision }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        pushToast(json.error || 'Unable to process approval decision.', 'error');
      } else {
        pushToast(
          decision === 'approve'
            ? isSw
              ? 'Hatua imeidhinishwa na kutekelezwa.'
              : 'Action approved and executed.'
            : isSw
            ? 'Ombi limekataliwa.'
            : 'Approval request rejected.',
          decision === 'approve' ? 'success' : 'info'
        );
        onAfterServerAction?.();
        await loadState(true);
      }
    } finally {
      setResolvingApprovalId(null);
    }
  };

  const handleExportChatCsv = () => {
    const rows = state?.messages || [];
    if (rows.length === 0) return;
    const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const header = ['Timestamp', 'Sender', 'Role', 'Kind', 'Message', 'Actions'];
    const lines = [
      header.join(','),
      ...rows.map((m) =>
        [
          esc(new Date(m.createdAt).toISOString()),
          esc(m.senderName),
          esc(m.senderId),
          esc(m.kind),
          esc(m.content),
          esc((m.actionsExecuted || []).join(' | ')),
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aratraders-ai7-chat-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const expertsMap = useMemo(
    () => new Map((state?.experts || []).map((e) => [e.id, e])),
    [state?.experts]
  );
  const unresolvedErrors = useMemo(
    () => (state?.errors || []).filter((e) => !e.resolved),
    [state?.errors]
  );
  const filteredMessages = useMemo(() => {
    const list = state?.messages || [];
    const q = chatSearchQuery.trim().toLowerCase();
    return list.filter((m) => {
      if (chatRoleFilter !== 'all' && m.senderId !== chatRoleFilter) return false;
      if (!q) return true;
      const hay = `${m.senderName} ${m.content} ${(m.decisions || []).join(' ')} ${(m.actionsExecuted || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [state?.messages, chatSearchQuery, chatRoleFilter]);

  const isBusyTyping = sending || runningRoundtable || runningHourly || runningZeroErrorSweep;

  if (loading && !state) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-center text-xs text-slate-500 dark:text-slate-400">
        {isSw ? 'Inapakia Baraza la Siri la CEO (Wataalamu 7 wa AI)...' : 'Loading Private CEO AI Council (7 PhD+ Experts)...'}
      </div>
    );
  }

  if (errorMsg && !state) {
    return (
      <div className="p-4">
        <div className="p-5 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 space-y-2">
          <div className="font-bold">{errorMsg}</div>
          <button
            type="button"
            onClick={() => void loadState(false)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
          >
            {isSw ? 'Jaribu Tena' : 'Retry'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={
        standaloneFullPage
          ? 'flex-1 min-h-0 flex flex-col overflow-hidden bg-[#EFEAE2] dark:bg-[#0B141A]'
          : 'flex-1 min-h-0 flex flex-col overflow-hidden gap-2.5'
      }
    >
      {/* STANDALONE TOP BAR WHEN NOT ON CHAT TAB (so Back button is always accessible) */}
      {standaloneFullPage && subTab !== 'chat' && (
        <div className="shrink-0 bg-[#075E54] dark:bg-[#202C33] text-white px-3 py-2.5 flex items-center justify-between gap-2 border-b border-black/10 dark:border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Back"
                className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <Crown className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="text-sm font-bold truncate">
              {isSw ? 'CEO AI Council (7 Experts)' : 'CEO AI Council (7 Experts)'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadState(true)}
            className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center"
            aria-label="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SLIM SUB-NAVIGATION BAR */}
      <div
        className={`shrink-0 flex items-center gap-1.5 overflow-x-auto ${
          standaloneFullPage
            ? 'px-2.5 py-2 bg-[#064E46] dark:bg-[#111B21] border-b border-black/15 dark:border-white/10'
            : 'pb-0.5'
        }`}
      >
        {(
          [
            { id: 'chat', label: isSw ? 'WhatsApp Chat' : 'WhatsApp Chat', icon: MessageCircle },
            {
              id: 'governance',
              label: `${isSw ? 'Policy & Hukumu' : 'Policy & Verdicts'} (${state?.userVerdicts?.length || 0})`,
              icon: Scale,
            },
            {
              id: 'errors',
              label: `${isSw ? 'Errors' : 'Errors'} (${unresolvedErrors.length})`,
              icon: ShieldAlert,
            },
            { id: 'treasury', label: isSw ? 'Treasury' : 'Treasury', icon: Landmark },
            { id: 'roster', label: isSw ? 'AI 7' : '7 Experts', icon: Bot },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`h-8 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#00A884] text-[#0B141A] border-[#00A884] font-bold'
                  : standaloneFullPage
                  ? 'bg-white/10 text-emerald-50 border-white/10 hover:bg-white/15'
                  : 'bg-white dark:bg-[#141022] text-slate-600 dark:text-slate-300 border-amber-900/15 dark:border-amber-400/15'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SUB-TAB 1: AUTHENTIC WHATSAPP GROUP CHAT INTERFACE */}
      {subTab === 'chat' && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDragActive) setIsDragActive(true);
          }}
          onDragLeave={(e) => {
            if (e.currentTarget === e.target) setIsDragActive(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragActive(false);
            if (e.dataTransfer?.files?.length) {
              addSelectedFiles(e.dataTransfer.files);
            }
          }}
          className={`relative flex-1 min-h-0 flex flex-col overflow-hidden bg-[#EFEAE2] dark:bg-[#0B141A] ${
            standaloneFullPage
              ? 'rounded-none'
              : 'rounded-2xl border border-black/15 dark:border-white/10 shadow-md'
          } ${isDragActive ? 'ring-2 ring-[#00A884] ring-inset' : ''}`}
        >
          {isDragActive && (
            <div className="absolute inset-0 z-30 bg-[#0B141A]/80 backdrop-blur-xs flex items-center justify-center p-6 pointer-events-none">
              <div className="rounded-2xl border-2 border-dashed border-[#00A884] bg-[#202C33] px-6 py-5 text-center text-white space-y-1.5 shadow-xl">
                <Paperclip className="w-7 h-7 mx-auto text-[#00A884]" />
                <div className="text-sm font-bold">
                  {isSw ? 'Achilia video, picha au faili lolote hapa' : 'Drop any video, image, PDF, or file here'}
                </div>
                <div className="text-[11px] text-emerald-200/80">
                  {isSw ? 'Hadi mafaili 5 · Upeo 100 MB kwa faili' : 'Up to 5 files · Max 100 MB each'}
                </div>
              </div>
            </div>
          )}
          {/* WHATSAPP GROUP HEADER */}
          <div className="shrink-0 bg-[#075E54] dark:bg-[#202C33] text-white px-2.5 sm:px-4 py-2.5 flex items-center justify-between gap-2 border-b border-black/10 dark:border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              {standaloneFullPage && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={isSw ? 'Rudi nyuma' : 'Back'}
                  className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}
              <div className="relative w-10 h-10 rounded-full bg-[#00A884] text-[#0B141A] flex items-center justify-center shrink-0 shadow-inner">
                <Crown className="w-5 h-5" />
                <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#25D366] border-2 border-[#075E54] dark:border-[#202C33]" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight truncate flex items-center gap-1.5">
                  <span>{isSw ? 'Aratraders CEO & AI 7' : 'Aratraders CEO & 7 Experts'}</span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/15 text-emerald-100 shrink-0">
                    REAL ONLY
                  </span>
                </div>
                <div className="text-[11px] truncate text-emerald-100/85 dark:text-[#8696A0]">
                  {isBusyTyping ? (
                    <span className="text-[#25D366] font-semibold">
                      {runningRoundtable
                        ? isSw
                          ? 'Wataalamu 7 wanajadiliana data halisi...'
                          : '7 PhD Experts analyzing live telemetry...'
                        : runningZeroErrorSweep
                        ? isSw
                          ? 'AI 7 wanachunguza na kutatua errors zote za mfumo...'
                          : '7 Experts running autonomous zero-error self-heal...'
                        : runningHourly
                        ? isSw
                          ? 'Seva inafanya ukaguzi wa saa 1 & auto-update...'
                          : 'Running 1h server audit & auto-update...'
                        : uploadingMedia
                        ? isSw
                          ? 'Inapakia & kutazama video/faili na wataalamu 7...'
                          : 'Analyzing video/file(s) with 7 PhD Experts...'
                        : isSw
                        ? 'Wataalamu wa AI wanaandika...'
                        : 'AI Experts typing...'}
                    </span>
                  ) : (
                    <span>
                      Vance, Elena, Marcus, Amina, Henrik, Priya, Julian · 24/7
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* WHATSAPP HEADER ACTIONS */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={runningZeroErrorSweep}
                onClick={() => void handleRunZeroErrorSweep()}
                title={
                  isSw
                    ? 'AI 7: Tatua Errors Zote & Rudi Online (Zero-Error Self-Heal)'
                    : '7-AI Autonomous Zero-Error Self-Heal Sweep'
                }
                className="h-8 px-2.5 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-300/40 text-emerald-100 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
              >
                {runningZeroErrorSweep ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                <span className="hidden md:inline">{isSw ? 'Self-Heal' : 'Zero-Error'}</span>
              </button>
              <button
                type="button"
                disabled={runningRoundtable}
                onClick={() => void handleRunRoundtable()}
                title={isSw ? 'Anzisha Kikao cha Wataalamu 7 Sasa' : 'Run 7-AI Roundtable Now'}
                className="h-8 px-2.5 rounded-full bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50"
              >
                {runningRoundtable ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{isSw ? 'Kikao' : 'Roundtable'}</span>
              </button>
              <button
                type="button"
                disabled={runningHourly}
                onClick={() => void handleRunHourlyAudit()}
                title={isSw ? 'Ukaguzi wa Seva (1h) & Auto-Update' : 'Run 1h Server Audit & Auto-Update'}
                className="w-8 h-8 rounded-full hover:bg-white/10 text-emerald-100 flex items-center justify-center disabled:opacity-50"
              >
                {runningHourly ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Wrench className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowTelemetryDrawer((v) => !v)}
                title={isSw ? 'Takwimu Halisi za Seva' : 'Live Server Telemetry'}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                  showTelemetryDrawer
                    ? 'bg-white/20 text-white'
                    : 'hover:bg-white/10 text-emerald-100'
                }`}
              >
                <Info className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void loadState(true)}
                title={isSw ? 'Onyesha Upya' : 'Refresh'}
                className="w-8 h-8 rounded-full hover:bg-white/10 text-emerald-100 flex items-center justify-center"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* SLIM LIVE REAL-TELEMETRY BAR (EXPANDABLE) */}
          <div className="shrink-0 bg-[#E2DDD5] dark:bg-[#182229] border-b border-black/10 dark:border-white/5 px-3 py-1.5 text-[11px] flex flex-wrap items-center justify-between gap-2 text-[#3B4A54] dark:text-[#AEBAC1]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono">
              <span>
                Treasury:{' '}
                <strong className="text-[#111B21] dark:text-emerald-400">
                  ${(state?.treasuryCard?.balanceUsd || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </strong>
              </span>
              <span>
                10m: <strong>#{state?.schedule.roundtableCount || 0}</strong>
              </span>
              <span>
                1h: <strong>#{state?.schedule.hourlyAuditCount || 0}</strong>
              </span>
              <span className={unresolvedErrors.length > 0 ? 'text-rose-600 dark:text-rose-400 font-bold' : ''}>
                Errors: <strong>{unresolvedErrors.length}</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowTelemetryDrawer((v) => !v)}
              className="text-[10px] font-semibold text-[#075E54] dark:text-[#00A884] underline"
            >
              {showTelemetryDrawer
                ? isSw
                  ? 'Ficha Maelezo'
                  : 'Hide Details'
                : isSw
                ? 'Maelezo Halisi'
                : 'Live Details'}
            </button>
          </div>

          {showTelemetryDrawer && (
            <div className="shrink-0 bg-[#F5F2EC] dark:bg-[#111B21] border-b border-black/10 dark:border-white/10 p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="p-2 rounded-xl bg-white dark:bg-[#202C33] border border-black/5 dark:border-white/5">
                <div className="text-[10px] uppercase text-slate-500">Permanent Treasury</div>
                <div className="font-mono font-bold text-[#111B21] dark:text-white">
                  {state?.treasuryCard?.maskedPan || 'Synced'}
                </div>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-[#202C33] border border-black/5 dark:border-white/5">
                <div className="text-[10px] uppercase text-slate-500">Last 10m Session</div>
                <div className="font-mono text-[#111B21] dark:text-slate-200 truncate">
                  {state?.schedule.lastRoundtableAt ? fmtFullDateTime(state.schedule.lastRoundtableAt) : 'Scheduled'}
                </div>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-[#202C33] border border-black/5 dark:border-white/5">
                <div className="text-[10px] uppercase text-slate-500">Last 1h Auto-Update</div>
                <div className="font-mono text-[#111B21] dark:text-slate-200 truncate">
                  {state?.schedule.lastHourlyAuditAt ? fmtFullDateTime(state.schedule.lastHourlyAuditAt) : 'Scheduled'}
                </div>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-[#202C33] border border-black/5 dark:border-white/5">
                <div className="text-[10px] uppercase text-slate-500">Auto-Heal Actions</div>
                <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {state?.actionHistory.length || 0} executed
                </div>
              </div>
              {state?.providerTelemetry && (
                <div className="col-span-2 sm:col-span-4 p-2 rounded-xl bg-white dark:bg-[#202C33] border border-black/5 dark:border-white/5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] uppercase text-slate-500 font-semibold">
                    {isSw ? 'Matumizi ya AI & Live Stream' : 'AI Token Telemetry & Live Stream'}
                  </span>
                  <span className="font-mono text-[11px] text-[#111B21] dark:text-slate-200">
                    {state.providerTelemetry.totalCalls} calls · ~{state.providerTelemetry.totalEstimatedTokens.toLocaleString()} tok · ~${state.providerTelemetry.totalEstimatedCostUsd.toFixed(4)} · {sseConnected ? 'SSE Live' : 'Polling'}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* IN-CHAT SEARCH, EXPERT FILTER & CSV EXPORT TOOLBAR (#47) */}
          <div className="shrink-0 bg-[#EAE5DC] dark:bg-[#141E24] border-b border-black/10 dark:border-white/5 px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <div className="relative flex-1 min-w-[140px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={chatSearchQuery}
                onChange={(e) => setChatSearchQuery(e.target.value)}
                placeholder={isSw ? 'Tafuta ujumbe wa AI 7...' : 'Search AI 7 chat...'}
                className="w-full h-7 pl-7 pr-2 rounded-lg bg-white/90 dark:bg-[#202C33] text-[#111B21] dark:text-[#E9EDEF] border border-black/10 dark:border-white/10 text-[11px] focus:outline-none focus:border-[#00A884]"
              />
            </div>
            <select
              value={chatRoleFilter}
              onChange={(e) => setChatRoleFilter(e.target.value)}
              aria-label="Filter by role"
              className="h-7 px-2 rounded-lg bg-white/90 dark:bg-[#202C33] text-[#111B21] dark:text-[#E9EDEF] border border-black/10 dark:border-white/10 text-[11px]"
            >
              <option value="all">{isSw ? 'Wote (AI 7 + CEO)' : 'All Speakers'}</option>
              <option value="ceo">CEO</option>
              {(state?.experts || []).map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.shortTitle}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExportChatCsv}
              className="h-7 px-2.5 rounded-lg bg-white/90 dark:bg-[#202C33] hover:bg-white dark:hover:bg-[#2A3942] border border-black/10 dark:border-white/10 text-[#111B21] dark:text-[#E9EDEF] text-[11px] font-semibold inline-flex items-center gap-1"
            >
              <Download className="w-3 h-3" />
              <span>CSV</span>
            </button>
          </div>

          {/* TWO-STEP PENDING CEO HIGH-RISK APPROVALS BANNER (#18) */}
          {state?.pendingApprovals && state.pendingApprovals.length > 0 && (
            <div className="shrink-0 bg-amber-500/15 border-b border-amber-500/30 px-3 py-2 space-y-1.5">
              <div className="text-[11px] font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
                <span>
                  {isSw
                    ? `Maombi ${state.pendingApprovals.length} ya Hatari Kubwa Yanayosubiri Ruhusa ya CEO:`
                    : `${state.pendingApprovals.length} High-Risk Action(s) Awaiting CEO Approval:`}
                </span>
              </div>
              {state.pendingApprovals.slice(0, 3).map((apr) => (
                <div
                  key={apr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 dark:bg-[#182229] px-2.5 py-1.5 text-[11px] border border-amber-500/20"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-mono font-bold text-amber-800 dark:text-amber-300">
                      {apr.actionType}
                    </span>{' '}
                    <span className="text-slate-600 dark:text-slate-300">({apr.initiatedBy}) — {apr.reason}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={resolvingApprovalId === apr.id}
                      onClick={() => void handleApprovalDecision(apr.id, 'approve')}
                      className="h-6 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] disabled:opacity-50"
                    >
                      {isSw ? 'Idhinisha' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      disabled={resolvingApprovalId === apr.id}
                      onClick={() => void handleApprovalDecision(apr.id, 'reject')}
                      className="h-6 px-2.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-bold text-[10px] disabled:opacity-50"
                    >
                      {isSw ? 'Kataa' : 'Reject'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {state?.schedule.lastGeminiError && (
            <div className="shrink-0 px-3 py-2 bg-amber-500/15 border-b border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
                <span className="leading-snug break-words">
                  {state.schedule.lastGeminiError.includes('503') ||
                  state.schedule.lastGeminiError.toLowerCase().includes('high demand')
                    ? isSw
                      ? 'Seva ya AI ilikuwa na msongamano wa muda mfupi. Bonyeza "Jaribu Tena" — sasa mfumo unatumia auto-retry & fallback.'
                      : 'AI server hit a brief high-demand spike. Tap Retry — auto-retry & fallback are active.'
                    : state.schedule.lastGeminiError}
                </span>
              </div>
              <button
                type="button"
                disabled={isBusyTyping}
                onClick={() => {
                  const lastMsg = state.messages[state.messages.length - 1];
                  if (lastMsg && lastMsg.senderType === 'ceo' && !ceoInput.trim()) {
                    setCeoInput(lastMsg.content);
                    inputRef.current?.focus();
                  } else if (ceoInput.trim()) {
                    void handleSendCeoMessage({ preventDefault: () => {} } as React.FormEvent);
                  } else {
                    void handleRunRoundtable();
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-500 text-[#120D05] text-[10px] font-bold shrink-0 disabled:opacity-50"
              >
                {isSw ? 'Jaribu Tena' : 'Retry'}
              </button>
            </div>
          )}

          {/* WHATSAPP SCROLLABLE CHAT CANVAS */}
          <div className="relative flex-1 min-h-0 flex flex-col">
            <div
              ref={chatScrollRef}
              onScroll={handleChatScroll}
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 sm:px-5 py-3 space-y-2 bg-[#EFEAE2] dark:bg-[#0B141A] bg-[radial-gradient(#00000010_1px,transparent_1px)] dark:bg-[radial-gradient(#ffffff0d_1px,transparent_1px)] [background-size:18px_18px]"
            >
              {/* WHATSAPP PRIVACY & ZERO-DEMO SYSTEM BANNER */}
              <div className="flex justify-center pb-1">
                <div className="max-w-md px-3 py-1.5 rounded-lg bg-[#FFEECD] dark:bg-[#182229] text-[#54656F] dark:text-[#FFD279] text-[11px] text-center shadow-sm inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>
                    {isSw
                      ? 'Siri ya CEO pekee · Ripoti 100% halisi za seva tu (Hakuna Demo wala Simulation).'
                      : 'Private CEO-only group · 100% real live server telemetry only (Zero Demo / Zero Simulation).'}
                  </span>
                </div>
              </div>

              {(!state?.messages || state.messages.length === 0) && (
                <div className="py-10 flex justify-center">
                  <div className="max-w-sm rounded-2xl bg-white/95 dark:bg-[#202C33] p-5 text-center space-y-2.5 shadow-sm border border-black/5 dark:border-white/5">
                    <Sparkles className="w-6 h-6 mx-auto text-[#00A884]" />
                    <div className="text-sm font-bold text-[#111B21] dark:text-[#E9EDEF]">
                      {isSw
                        ? 'Baraza la Wataalamu 7 lipo live 24/7'
                        : '7 PhD+ AI Council is live 24/7'}
                    </div>
                    <p className="text-xs text-[#667781] dark:text-[#8696A0]">
                      {isSw
                        ? 'Andika ujumbe wako kama CEO hapa chini au bonyeza kitufe cha "Kikao" juu kuanza uchambuzi halisi.'
                        : 'Type your CEO message below or tap "Roundtable" above to run a live server telemetry briefing.'}
                    </p>
                  </div>
                </div>
              )}

              {filteredMessages.map((msg, idx, list) => {
                const isCeo = msg.senderType === 'ceo';
                const expert =
                  msg.senderType === 'ai_expert'
                    ? expertsMap.get(msg.senderId as AiExpertRoleId)
                    : null;
                const roleStyle =
                  msg.senderType === 'ai_expert'
                    ? EXPERT_STYLE_MAP[msg.senderId as AiExpertRoleId] ||
                      EXPERT_STYLE_MAP.coo_orchestrator
                    : null;

                const prevMsg = idx > 0 ? list[idx - 1] : null;
                const curDay = fmtWaDateLabel(msg.createdAt, isSw);
                const prevDay = prevMsg ? fmtWaDateLabel(prevMsg.createdAt, isSw) : '';
                const showDateChip = curDay && curDay !== prevDay;

                const replyTargetName =
                  msg.replyToRole && msg.replyToRole !== 'all'
                    ? msg.replyToRole === 'ceo'
                      ? 'Founder Admin (CEO)'
                      : expertsMap.get(msg.replyToRole as AiExpertRoleId)?.name ||
                        expertsMap.get(msg.replyToRole as AiExpertRoleId)?.shortTitle ||
                        msg.replyToRole
                    : null;

                const replyBorderClass =
                  msg.replyToRole && msg.replyToRole !== 'all' && msg.replyToRole !== 'ceo'
                    ? EXPERT_STYLE_MAP[msg.replyToRole as AiExpertRoleId]?.quoteBorder ||
                      'border-l-[#00A884]'
                    : 'border-l-[#00A884]';

                return (
                  <div key={msg.id} className="space-y-2">
                    {showDateChip && (
                      <div className="flex justify-center my-2">
                        <span className="px-3 py-1 rounded-lg bg-white/90 dark:bg-[#182229] text-[#54656F] dark:text-[#8696A0] text-[11px] font-medium shadow-sm">
                          {curDay}
                        </span>
                      </div>
                    )}

                    <div className={`flex items-end gap-1.5 ${isCeo ? 'justify-end' : 'justify-start'}`}>
                      {/* Executive Studio DP Avatar for incoming AI expert */}
                      {!isCeo && (
                        <div className="mb-0.5 shrink-0">
                          <AiExpertAvatar
                            roleId={msg.senderId}
                            name={msg.senderName}
                            size="md"
                          />
                        </div>
                      )}

                      {/* WHATSAPP MESSAGE BUBBLE */}
                      <div
                        className={`relative max-w-[86%] sm:max-w-[78%] rounded-xl px-3 py-2 shadow-sm text-[13px] leading-[1.45] ${
                          isCeo
                            ? 'bg-[#D9FDD3] dark:bg-[#005C4B] text-[#111B21] dark:text-[#E9EDEF] rounded-tr-none'
                            : 'bg-white dark:bg-[#202C33] text-[#111B21] dark:text-[#E9EDEF] rounded-tl-none'
                        }`}
                      >
                        {/* Incoming Sender Name + PhD Role */}
                        {!isCeo && (
                          <div className="flex flex-wrap items-baseline gap-x-1.5 mb-1">
                            <span className={`text-[12px] font-bold ${roleStyle?.nameText || 'text-emerald-600'}`}>
                              {msg.senderName}
                            </span>
                            <span className="text-[10px] text-[#667781] dark:text-[#8696A0]">
                              ~ {expert?.shortTitle || msg.senderTitle}
                            </span>
                          </div>
                        )}

                        {/* WhatsApp-Style Quoted Reply Block */}
                        {replyTargetName && (
                          <div
                            className={`mb-1.5 px-2.5 py-1 rounded-md border-l-4 ${replyBorderClass} ${
                              isCeo
                                ? 'bg-black/[0.06] dark:bg-black/25'
                                : 'bg-black/[0.04] dark:bg-[#111B21]/70'
                            }`}
                          >
                            <div className="text-[10px] font-bold text-[#075E54] dark:text-[#00A884]">
                              {isCeo ? `To @${replyTargetName}` : `Replying to @${replyTargetName}`}
                            </div>
                          </div>
                        )}

                        {/* Attached Files / Videos / Docs Cards (WhatsApp Style) */}
                        {msg.attachments && msg.attachments.length > 0 && (
                          <div className="mb-2 space-y-1.5">
                            {msg.attachments.map((att) => {
                              const meta = getAttachmentVisualMeta(att.kind);
                              const AttIcon = meta.Icon;
                              return (
                                <div
                                  key={att.id}
                                  className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg border ${
                                    isCeo
                                      ? 'bg-black/[0.06] dark:bg-black/25 border-black/10 dark:border-white/10'
                                      : 'bg-black/[0.04] dark:bg-[#111B21]/75 border-black/10 dark:border-white/10'
                                  }`}
                                >
                                  <div
                                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                                  >
                                    <AttIcon className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[12px] font-semibold truncate">
                                      {att.name}
                                    </div>
                                    <div className="text-[10px] opacity-75 font-mono flex items-center gap-1.5">
                                      <span className="font-bold">{meta.label}</span>
                                      <span>·</span>
                                      <span>{formatFileSize(att.sizeBytes)}</span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Live Screenshots Captured & Sent by AI Experts */}
                        {msg.screenshots && msg.screenshots.length > 0 && (
                          <div className="mb-2.5 space-y-2">
                            {msg.screenshots.map((shot) => (
                              <CouncilScreenshotCard
                                key={shot.id}
                                shot={shot}
                                fbUser={fbUser}
                                isSw={isSw}
                                onZoom={(url, s) => setLightboxShot({ url, shot: s })}
                                onDownloadError={() =>
                                  pushToast(
                                    isSw ? 'Imeshindwa kupakua PNG.' : 'Unable to download PNG.',
                                    'error'
                                  )
                                }
                              />
                            ))}
                          </div>
                        )}

                        {/* Message Body — Clean Executive Typography */}
                        <FormattedCouncilText content={msg.content} />

                        {/* Executive Decisions Block */}
                        {msg.decisions && msg.decisions.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-black/10 dark:border-white/10 space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#075E54] dark:text-[#00A884]">
                              {isSw ? 'Maamuzi ya Pamoja:' : 'Executive Decisions:'}
                            </div>
                            {msg.decisions.map((d, i) => (
                              <div key={i} className="text-[12px] flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#00A884] shrink-0 mt-0.5" />
                                <span>{d}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Live Executed Server Actions */}
                        {msg.actionsExecuted && msg.actionsExecuted.length > 0 && (
                          <div className="mt-2 pt-2 border-t border-emerald-500/25 space-y-1">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                              {isSw ? 'Hatua Zilizotekelezwa Kwenye Seva:' : 'Live Server Actions Executed:'}
                            </div>
                            {msg.actionsExecuted.map((a, i) => (
                              <div key={i} className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 break-words">
                                ✓ {a}
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Bottom-Right WhatsApp Timestamp & Blue Double Ticks */}
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#667781] dark:text-[#8696A0] select-none">
                          <span>{fmtWaClock(msg.createdAt)}</span>
                          {isCeo && <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* WHATSAPP TYPING INDICATOR */}
              {isBusyTyping && (
                <div className="flex items-end gap-1.5 justify-start pt-1">
                  <div className="w-7 h-7 rounded-full bg-[#00A884] text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                    AI
                  </div>
                  <div className="rounded-xl rounded-tl-none bg-white dark:bg-[#202C33] px-3.5 py-2.5 shadow-sm inline-flex items-center gap-2 text-xs text-[#667781] dark:text-[#8696A0]">
                    <span className="inline-flex gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00A884] animate-bounce" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00A884] animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#00A884] animate-bounce [animation-delay:300ms]" />
                    </span>
                    <span>
                      {uploadingMedia
                        ? isSw
                          ? 'Wataalamu 7 wanakagua video/faili ulizotuma (picha, sauti na maudhui yote)...'
                          : '7 PhD Experts inspecting your uploaded video/file(s) in full detail...'
                        : isSw
                        ? 'Wataalamu wa AI wanakagua data halisi ya seva...'
                        : 'AI Experts verifying live server telemetry...'}
                    </span>
                  </div>
                </div>
              )}

              <div ref={chatEndRef} className="h-2" />
            </div>

            {/* FLOATING WHATSAPP SCROLL-TO-BOTTOM BUTTON */}
            {showScrollBottom && (
              <button
                type="button"
                onClick={() => scrollToBottom('smooth')}
                aria-label="Scroll to latest messages"
                className="absolute right-3 bottom-3 w-10 h-10 rounded-full bg-white dark:bg-[#202C33] border border-black/10 dark:border-white/15 shadow-lg text-[#54656F] dark:text-[#AEBAC1] flex items-center justify-center hover:text-[#00A884]"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* PINNED BOTTOM WHATSAPP COMPOSER BAR — ALWAYS VISIBLE & REACHABLE */}
          <div className="shrink-0 bg-[#F0F2F5] dark:bg-[#202C33] border-t border-black/10 dark:border-white/10">
            {/* Compact @Mention Target Strip */}
            <div className="px-2.5 pt-2 pb-1 flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => {
                  setTargetRole('all');
                  inputRef.current?.focus();
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 transition-colors ${
                  targetRole === 'all'
                    ? 'bg-[#00A884] text-white'
                    : 'bg-white dark:bg-[#2A3942] text-[#54656F] dark:text-[#AEBAC1]'
                }`}
              >
                @All 7
              </button>
              {(state?.experts || []).map((exp) => {
                const active = targetRole === exp.id;
                return (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => {
                      setTargetRole(exp.id);
                      inputRef.current?.focus();
                    }}
                    className={`pl-1.5 pr-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[#075E54] dark:bg-[#00A884] text-white dark:text-[#0B141A]'
                        : 'bg-white dark:bg-[#2A3942] text-[#54656F] dark:text-[#AEBAC1]'
                    }`}
                  >
                    <AiExpertAvatar roleId={exp.id} name={exp.name} size="xs" />
                    <span>{exp.shortTitle}</span>
                  </button>
                );
              })}
            </div>

            {/* Pending Video / File Attachment Preview Tray */}
            {pendingUploads.length > 0 && (
              <div className="px-2.5 pt-2 pb-1 flex items-center gap-2 overflow-x-auto border-b border-black/5 dark:border-white/10">
                {pendingUploads.map((item) => {
                  const meta = getAttachmentVisualMeta(item.kind);
                  const AttIcon = meta.Icon;
                  return (
                    <div
                      key={item.id}
                      className="relative flex items-center gap-2 pl-1.5 pr-7 py-1.5 rounded-xl bg-white dark:bg-[#2A3942] border border-black/10 dark:border-white/10 shadow-xs shrink-0 max-w-[220px]"
                    >
                      {item.kind === 'image' && item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="w-9 h-9 rounded-lg object-cover shrink-0 bg-black/10"
                        />
                      ) : item.kind === 'video' && item.previewUrl ? (
                        <div className="relative w-9 h-9 rounded-lg overflow-hidden shrink-0 bg-black flex items-center justify-center">
                          <video
                            src={item.previewUrl}
                            muted
                            playsInline
                            className="w-full h-full object-cover opacity-80"
                          />
                          <Film className="w-4 h-4 text-white absolute drop-shadow" />
                        </div>
                      ) : (
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                        >
                          <AttIcon className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#111B21] dark:text-[#E9EDEF] truncate">
                          {item.file.name}
                        </div>
                        <div className="text-[10px] text-[#667781] dark:text-[#8696A0] font-mono">
                          {meta.label} · {formatFileSize(item.file.size)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => removePendingUpload(item.id)}
                        aria-label="Remove attachment"
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-black/10 dark:bg-white/10 hover:bg-rose-500 hover:text-white text-[#54656F] dark:text-[#AEBAC1] flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Hidden Universal File Input (Videos, Images, PDFs, Word, Excel, Audio, Code, Any File) */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="*/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addSelectedFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />

            {/* WhatsApp Paperclip Button + Pill Input + Circular Green Send Button */}
            <form
              onSubmit={handleSendCeoMessage}
              className="px-2.5 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-2"
            >
              <button
                type="button"
                disabled={sending || pendingUploads.length >= MAX_UPLOAD_FILES}
                onClick={() => fileInputRef.current?.click()}
                title={
                  isSw
                    ? 'Ambatanisha video, picha, PDF, Word, Excel, sauti au faili lolote'
                    : 'Attach any video, image, PDF, Word, Excel, audio, or file'
                }
                aria-label={isSw ? 'Ambatanisha faili au video' : 'Attach file or video'}
                className="relative w-11 h-11 rounded-full bg-white dark:bg-[#2A3942] border border-black/10 dark:border-white/10 hover:border-[#00A884] text-[#54656F] dark:text-[#AEBAC1] hover:text-[#00A884] flex items-center justify-center shrink-0 transition-colors disabled:opacity-45"
              >
                <Paperclip className="w-5 h-5" />
                {pendingUploads.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#00A884] text-[#0B141A] text-[10px] font-extrabold flex items-center justify-center shadow">
                    {pendingUploads.length}
                  </span>
                )}
              </button>
              <input
                ref={inputRef}
                type="text"
                value={ceoInput}
                onChange={(e) => setCeoInput(e.target.value)}
                onPaste={(e) => {
                  const files = e.clipboardData?.files;
                  if (files && files.length > 0) {
                    e.preventDefault();
                    addSelectedFiles(files);
                  }
                }}
                placeholder={
                  pendingUploads.length > 0
                    ? isSw
                      ? 'Uliza chochote kuhusu video/faili hizi (au tuma moja kwa moja)...'
                      : 'Ask anything about attached video/file(s) (or tap Send)...'
                    : isSw
                    ? `Andika ujumbe au ambatanisha video/faili kwenda ${targetRole === 'all' ? 'AI wote 7' : expertsMap.get(targetRole)?.shortTitle || targetRole}...`
                    : `Message or attach video/files for ${targetRole === 'all' ? 'all 7 PhD experts' : expertsMap.get(targetRole)?.shortTitle || targetRole}...`
                }
                className="flex-1 min-w-0 h-11 px-4 rounded-full bg-white dark:bg-[#2A3942] border border-black/10 dark:border-white/5 text-[13px] text-[#111B21] dark:text-[#E9EDEF] placeholder:text-[#667781] dark:placeholder:text-[#8696A0] focus:outline-none focus:ring-2 focus:ring-[#00A884]/50"
              />
              <button
                type="submit"
                disabled={sending || (!ceoInput.trim() && pendingUploads.length === 0)}
                aria-label={isSw ? 'Tuma ujumbe' : 'Send message'}
                className="w-11 h-11 rounded-full bg-[#00A884] hover:bg-[#06CF9C] active:scale-95 text-white flex items-center justify-center shrink-0 shadow-md transition-all disabled:opacity-45"
              >
                {sending ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 translate-x-0.5" />
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: PRIVACY POLICY & USER DISCIPLINARY VERDICTS */}
      {subTab === 'governance' && (
        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pb-12 ${standaloneFullPage ? 'p-3 sm:p-5' : ''}`}>
          {/* Live Privacy Policy Card */}
          <div className="rounded-2xl border border-emerald-500/30 bg-white dark:bg-[#111B21] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  <span>
                    {isSw
                      ? `Sera Hai ya Faragha & Masharti · v${state?.legalPolicy?.version || '1.0'}`
                      : `Live Privacy Policy & Terms · v${state?.legalPolicy?.version || '1.0'}`}
                  </span>
                </div>
                <h4 className="font-display text-base font-bold text-[#111B21] dark:text-[#E9EDEF] mt-0.5">
                  {state?.legalPolicy?.title || 'Aratraders Privacy Policy & Terms'}
                </h4>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  Effective: {state?.legalPolicy?.effectiveDate || '—'} · Updated by: {state?.legalPolicy?.updatedBy || 'chief_compliance'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTargetRole('chief_compliance');
                  setCeoInput(
                    isSw
                      ? 'Kagua na usasishe Privacy Policy & Terms of Service za Aratraders ziendane na sheria za sasa na ulindaji wa fedha halisi.'
                      : 'Review and publish an updated Aratraders Privacy Policy & Terms of Service aligned with current compliance and real-funds governance.'
                  );
                  setSubTab('chat');
                }}
                className="h-8 px-3 rounded-xl bg-[#00A884] text-[#0B141A] text-xs font-bold shrink-0"
              >
                {isSw ? 'Agiza AI Wasasishe Policy' : 'Order AI Policy Update'}
              </button>
            </div>

            {state?.legalPolicy?.summary && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-[#111B21] dark:text-emerald-100">
                {state.legalPolicy.summary}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] dark:bg-[#0B141A] border border-black/10 dark:border-white/10 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#075E54] dark:text-[#00A884]">
                  Privacy Policy
                </div>
                <div className="text-xs text-[#111B21] dark:text-slate-300 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                  {state?.legalPolicy?.privacyPolicy || '—'}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FAF8F4] dark:bg-[#0B141A] border border-black/10 dark:border-white/10 space-y-1.5">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#075E54] dark:text-[#00A884]">
                  Terms of Service
                </div>
                <div className="text-xs text-[#111B21] dark:text-slate-300 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                  {state?.legalPolicy?.termsOfService || '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Instant User Disciplinary Verdicts Ledger */}
          <div className="rounded-2xl border border-amber-500/30 bg-white dark:bg-[#111B21] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[#111B21] dark:text-[#E9EDEF] inline-flex items-center gap-2">
                <Gavel className="w-4 h-4 text-amber-500" />
                <span>
                  {isSw
                    ? 'Hukumu za Papo kwa Hapo kwa Watumiaji (User Verdicts)'
                    : 'Instant Proportional User Disciplinary Verdicts'}
                </span>
              </h4>
              <span className="text-xs font-mono text-slate-500">
                {state?.userVerdicts?.length || 0} total
              </span>
            </div>

            {!state?.userVerdicts || state.userVerdicts.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500">
                {isSw
                  ? 'Bado hakuna hukumu ya kinidhamu iliyotolewa. Unaweza kuwaagiza AI kwenye WhatsApp Chat kuchunguza mteja yeyote na kutoa hukumu kulingana na uzito wa kosa.'
                  : 'No user disciplinary verdicts issued yet. Ask the AI Council in WhatsApp Chat to inspect any user and issue proportional enforcement rulings.'}
              </div>
            ) : (
              <div className="space-y-2">
                {state.userVerdicts.map((v) => (
                  <div
                    key={v.id}
                    className="p-3 rounded-xl border border-black/10 dark:border-white/10 bg-[#FAF8F4] dark:bg-[#0B141A] text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 font-mono font-bold">
                        <span
                          className={`uppercase text-[10px] px-2 py-0.5 rounded-md ${
                            v.severity === 'critical'
                              ? 'bg-rose-600 text-white'
                              : v.severity === 'severe'
                              ? 'bg-amber-600 text-white'
                              : v.severity === 'moderate'
                              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                              : 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                          }`}
                        >
                          {v.severity} · {v.verdictAction}
                        </span>
                        <span className="text-[#111B21] dark:text-white">{v.walletAddress}</span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">
                        {fmtFullDateTime(v.createdAt)}
                      </span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 font-semibold">{v.offense}</div>
                    <div className="text-emerald-700 dark:text-emerald-400 text-[11px]">
                      ✓ {v.enforcementSummary} ({v.issuedBy})
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: LIVE ERROR DETECTOR, WORLDWIDE WATCH & AUTO-HEALER */}
      {subTab === 'errors' && (
        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain space-y-4 pb-12 ${standaloneFullPage ? 'p-3 sm:p-5' : ''}`}>
          {/* Live Worldwide Activity Watch */}
          <div className="rounded-2xl border border-emerald-500/25 bg-white dark:bg-[#120F1F] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[#18122B] dark:text-[#FAF5E8] inline-flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-500" />
                <span>
                  {isSw
                    ? 'Ufuatiliaji wa Moja kwa Moja Duniani (7 AI Live Watch)'
                    : 'Live Worldwide Activity Watch (All 7 AI Experts)'}
                </span>
              </h4>
              <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                {(state?.globalActivityFeed || []).length} {isSw ? 'matukio' : 'events'}
              </span>
            </div>
            {!state?.globalActivityFeed || state.globalActivityFeed.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                {isSw
                  ? 'Bado hakuna shughuli mpya ya mtumiaji iliyorekodiwa. Kila akaunti mpya, kadi mpya, au muamala duniani utaonekana hapa papo hapo.'
                  : 'Listening worldwide — every new account, card issued, transfer, deposit, and partner event appears here instantaneously.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {state.globalActivityFeed.slice(0, 20).map((ev) => (
                  <div
                    key={ev.id}
                    className={`p-3 rounded-xl border text-xs space-y-1 ${
                      ev.severity === 'critical'
                        ? 'border-rose-500/35 bg-rose-500/10'
                        : ev.severity === 'warning'
                        ? 'border-amber-500/30 bg-amber-500/8'
                        : 'border-emerald-500/20 bg-emerald-500/5'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[#18122B] dark:text-white">{ev.title}</span>
                        {ev.region && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-mono text-[10px] font-bold">
                            {ev.region}
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-bold">
                          ✓ 7 AI Inspected
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-500">
                        {fmtFullDateTime(ev.createdAt)}
                      </span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300">{ev.summary}</div>
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      {ev.aiVerdictNote}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-amber-900/15 dark:border-amber-400/20 bg-white dark:bg-[#120F1F] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[#18122B] dark:text-[#FAF5E8] inline-flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-500" />
                <span>
                  {isSw
                    ? 'Kifuatiliaji cha Makosa ya Seva (Live Error Detector)'
                    : 'Live Server Error & Anomaly Detector'}
                </span>
              </h4>
              <span className="text-xs font-mono text-slate-500">
                {unresolvedErrors.length} {isSw ? 'haijatatuliwa' : 'unresolved'}
              </span>
            </div>

            {!state?.errors || state.errors.length === 0 ? (
              <div className="p-6 text-center text-xs text-emerald-700 dark:text-emerald-400 inline-flex items-center justify-center gap-2 w-full">
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {isSw ? 'Hakuna kosa lolote la seva lililonaswa.' : 'Zero runtime server errors recorded.'}
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                {state.errors.slice(0, 25).map((err) => (
                  <div
                    key={err.id}
                    className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      err.resolved
                        ? 'border-emerald-500/20 bg-emerald-500/5 opacity-75'
                        : err.severity === 'critical'
                        ? 'border-rose-500/40 bg-rose-500/10'
                        : 'border-amber-500/30 bg-amber-500/8'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 font-mono font-bold">
                        <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10">
                          {err.severity}
                        </span>
                        <span>{err.code}</span>
                        <span className="text-[11px] opacity-75">{err.endpoint}</span>
                        <span className="text-[10px] opacity-65">×{err.count}</span>
                      </div>
                      <div className="text-slate-700 dark:text-slate-300">{err.message}</div>
                      {err.resolved && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          ✓ Resolved by {err.resolvedBy}: {err.resolutionNote}
                        </div>
                      )}
                    </div>
                    {!err.resolved && (
                      <button
                        type="button"
                        disabled={resolvingErrorId === err.id}
                        onClick={() => void handleResolveError(err.id)}
                        className="h-8 px-3 rounded-lg bg-[#18122B] dark:bg-amber-400 text-amber-200 dark:text-[#120D05] text-[11px] font-bold shrink-0"
                      >
                        {isSw ? 'Weka Imetatuliwa' : 'Mark Resolved'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-amber-900/15 dark:border-amber-400/20 bg-white dark:bg-[#120F1F] p-4 space-y-3">
            <h4 className="text-sm font-bold text-[#18122B] dark:text-[#FAF5E8] inline-flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-500" />
              <span>
                {isSw ? 'Kumbukumbu ya Hatua Zilizotekelezwa na AI' : 'Autonomous Self-Healing Action Log'}
              </span>
            </h4>
            {!state?.actionHistory || state.actionHistory.length === 0 ? (
              <div className="text-xs text-slate-500">
                {isSw ? 'Bado hakuna hatua ya kiotomatiki iliyotekelezwa.' : 'No autonomous actions logged yet.'}
              </div>
            ) : (
              <div className="space-y-2">
                {state.actionHistory.slice(0, 20).map((act) => (
                  <div
                    key={act.id}
                    className="p-3 rounded-xl border border-amber-900/10 dark:border-white/10 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                  >
                    <div>
                      <div className="font-mono font-bold text-[#18122B] dark:text-amber-200">
                        {act.actionType}{' '}
                        <span className="font-normal opacity-75">({act.initiatedBy})</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">{act.details}</div>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 shrink-0">
                      {fmtFullDateTime(act.createdAt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: PERMANENT TREASURY ACCOUNTANT LEDGER */}
      {subTab === 'treasury' && (
        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain pb-12 ${standaloneFullPage ? 'p-3 sm:p-5' : ''}`}>
          <div className="rounded-2xl border border-amber-500/30 bg-white dark:bg-[#120F1F] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-amber-900/10 dark:border-amber-400/15">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  {isSw
                    ? 'Usimamizi wa Chief AI Accountant (Dr. Vance Sterling)'
                    : 'Audited by Chief AI Accountant (Dr. Vance Sterling)'}
                </div>
                <h4 className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8]">
                  {isSw
                    ? 'Permanent Admin Treasury Card & Mapato Halisi'
                    : 'Permanent Admin Treasury Card & Real Revenue Ledger'}
                </h4>
              </div>
              <div className="text-right font-mono">
                <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  $
                  {(state?.treasuryCard?.totalRevenueCollectedUsd || 0).toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div className="text-[10px] text-slate-500">
                  {isSw ? 'Jumla ya Ada & Faida Halisi' : 'Total Verified Fees & Profits'}
                </div>
              </div>
            </div>

            {state?.treasuryCard && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0B0914] border border-amber-900/10 dark:border-white/10">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">Treasury Card</div>
                  <div className="font-mono font-bold text-[#18122B] dark:text-amber-200 mt-0.5">
                    {state.treasuryCard.maskedPan} (ID: {state.treasuryCard.id})
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-[#0B0914] border border-amber-900/10 dark:border-white/10">
                  <div className="text-[10px] uppercase text-slate-500 font-semibold">
                    On-Chain Treasury Address
                  </div>
                  <div className="font-mono text-[11px] text-[#18122B] dark:text-slate-200 truncate mt-0.5">
                    {state.treasuryCard.onChainAddress || '—'}
                  </div>
                </div>
              </div>
            )}

            {!state?.treasuryLedger || state.treasuryLedger.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                {isSw
                  ? 'Bado hakuna ada halisi iliyoingia (0% pesa bandia). Kila ada ya deposit, trade, transfer, VIP, au partner itaonekana hapa papo hapo.'
                  : 'No real fees recorded yet (zero synthetic funds). Every verified deposit, trade, transfer, withdrawal, VIP, and partner fee credits here instantly.'}
              </div>
            ) : (
              <div className="space-y-2">
                {state.treasuryLedger.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 rounded-xl border border-amber-900/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#18122B] dark:text-white">
                        {entry.description}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {entry.sourceType} · Ref: {entry.referenceId} · {fmtFullDateTime(entry.createdAt)}
                      </div>
                    </div>
                    <div className="text-right font-mono shrink-0">
                      <div className="font-bold text-emerald-600 dark:text-emerald-400">
                        +${entry.amountUsd.toFixed(2)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        Bal: ${entry.treasuryBalanceAfterUsd.toFixed(2)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 5: 7 PHD+ EXPERTS ROSTER */}
      {subTab === 'roster' && (
        <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain pb-12 ${standaloneFullPage ? 'p-3 sm:p-5' : ''}`}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(state?.experts || []).map((exp) => {
              return (
                <div
                  key={exp.id}
                  className="p-4 rounded-2xl border border-amber-900/12 dark:border-amber-400/15 bg-white dark:bg-[#120F1F] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <AiExpertAvatar roleId={exp.id} name={exp.name} size="lg" />
                      <div>
                        <div className="text-sm font-bold text-[#18122B] dark:text-[#FAF5E8]">
                          {exp.name}
                        </div>
                        <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          {exp.title}
                        </div>
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> 24/7
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {exp.credentials}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {exp.mandate}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {/* FULLSCREEN WHATSAPP PHOTO LIGHTBOX FOR AI SCREENSHOTS */}
      {lightboxShot && (
        <div
          onClick={() => setLightboxShot(null)}
          className="fixed inset-0 z-[120] bg-black/90 backdrop-blur-xs flex flex-col p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="shrink-0 flex items-center justify-between gap-3 pb-3 text-white max-w-5xl w-full mx-auto"
          >
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{lightboxShot.shot.title}</div>
              <div className="text-[11px] text-slate-300 truncate">{lightboxShot.shot.caption}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void downloadScreenshotAsPng(lightboxShot.url, lightboxShot.shot).catch(() =>
                    pushToast(isSw ? 'Imeshindwa kupakua PNG.' : 'Unable to download PNG.', 'error')
                  )
                }
                className="h-9 px-3.5 rounded-full bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isSw ? 'Pakua PNG' : 'Download PNG'}</span>
              </button>
              <button
                type="button"
                onClick={() => setLightboxShot(null)}
                aria-label="Close"
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center">
            <img
              src={lightboxShot.url}
              alt={lightboxShot.shot.title}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-full rounded-xl border border-white/15 shadow-2xl object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
