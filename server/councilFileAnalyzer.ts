import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { createPartFromUri, type GoogleGenAI, type Part } from '@google/genai';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

export type CouncilAttachmentKind =
  | 'video'
  | 'image'
  | 'pdf'
  | 'audio'
  | 'document'
  | 'spreadsheet'
  | 'code'
  | 'other';

export interface CouncilMessageAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: CouncilAttachmentKind;
}

export interface UploadedCouncilFileInput {
  tempPath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface PreparedCouncilMediaResult {
  parts: Part[];
  attachments: CouncilMessageAttachment[];
  remoteGeminiFileNames: string[];
  externalVisionImages: Array<{ mimeType: string; base64: string; name: string }>;
  manifestSummary: string;
}

const COUNCIL_TMP_DIR = path.resolve(process.cwd(), 'data', 'tmp-council-uploads');
const INLINE_MAX_BYTES = 12 * 1024 * 1024; // 12 MB inline threshold; larger files use Gemini Files API
const MAX_EXTRACTED_TEXT_CHARS = 55_000;

const VIDEO_EXTS = new Set([
  '.mp4',
  '.mov',
  '.webm',
  '.mkv',
  '.avi',
  '.mpeg',
  '.mpg',
  '.3gp',
  '.3gpp',
  '.flv',
  '.wmv',
  '.m4v',
]);

const IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.heic',
  '.heif',
  '.bmp',
  '.avif',
]);

const AUDIO_EXTS = new Set([
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.aac',
  '.flac',
  '.opus',
  '.amr',
]);

const SPREADSHEET_EXTS = new Set(['.xlsx', '.xls', '.xlsm', '.xlsb', '.ods']);

const TEXT_CODE_EXTS = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.jsonl',
  '.xml',
  '.yaml',
  '.yml',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.py',
  '.sql',
  '.log',
  '.sh',
  '.bash',
  '.zsh',
  '.sol',
  '.rs',
  '.go',
  '.java',
  '.kt',
  '.swift',
  '.c',
  '.cpp',
  '.h',
  '.hpp',
  '.cs',
  '.php',
  '.rb',
  '.toml',
  '.ini',
  '.cfg',
  '.conf',
  '.env',
  '.svg',
  '.rtf',
  '.graphql',
  '.prisma',
  '.dockerfile',
]);

const EXT_MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mpeg': 'video/mpeg',
  '.mpg': 'video/mpeg',
  '.3gp': 'video/3gpp',
  '.3gpp': 'video/3gpp',
  '.flv': 'video/x-flv',
  '.wmv': 'video/x-ms-wmv',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.json': 'application/json',
  '.md': 'text/markdown',
};

export function getCouncilUploadTmpDir(): string {
  fs.mkdirSync(COUNCIL_TMP_DIR, { recursive: true });
  return COUNCIL_TMP_DIR;
}

export function assertConfinedTmpUploadPath(filePath: string): string {
  const baseDir = getCouncilUploadTmpDir();
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Uploaded temp path escaped confined upload directory.');
  }
  return resolved;
}

export function sanitizeDisplayFilename(raw: string): string {
  const base = path.basename(String(raw || 'attachment'));
  const clean = base.replace(/[^\w.\- ()[\]]+/g, '_').trim();
  return (clean || 'attachment').slice(0, 120);
}

function resolveEffectiveMime(originalName: string, incomingMime: string): string {
  const ext = path.extname(originalName).toLowerCase();
  const cleanIncoming = String(incomingMime || '').split(';')[0].trim().toLowerCase();
  if (cleanIncoming && cleanIncoming !== 'application/octet-stream') {
    return cleanIncoming;
  }
  return EXT_MIME_MAP[ext] || cleanIncoming || 'application/octet-stream';
}

export function classifyAttachmentKind(originalName: string, mimeType: string): CouncilAttachmentKind {
  const ext = path.extname(originalName).toLowerCase();
  const m = mimeType.toLowerCase();
  if (m.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
  if (m.startsWith('image/') && ext !== '.svg') return 'image';
  if (IMAGE_EXTS.has(ext)) return 'image';
  if (m === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (m.startsWith('audio/') || AUDIO_EXTS.has(ext)) return 'audio';
  if (SPREADSHEET_EXTS.has(ext) || m.includes('spreadsheet') || m.includes('excel') || ext === '.csv' || ext === '.tsv') {
    return 'spreadsheet';
  }
  if (ext === '.docx' || ext === '.doc' || ext === '.pptx' || ext === '.ppt' || ext === '.odt' || m.includes('wordprocessing')) {
    return 'document';
  }
  if (TEXT_CODE_EXTS.has(ext) || m.startsWith('text/') || m.includes('json') || m.includes('xml') || m.includes('javascript')) {
    return 'code';
  }
  return 'other';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function uploadToGeminiFilesAndWait(
  ai: GoogleGenAI,
  filePath: string,
  mimeType: string,
  displayName: string
): Promise<{ uri: string; mimeType: string; remoteName: string }> {
  const uploaded = await ai.files.upload({
    file: filePath,
    config: {
      mimeType,
      displayName,
    },
  });

  if (!uploaded?.name) {
    throw new Error(`Gemini Files API did not return a file handle for ${displayName}.`);
  }

  let current = uploaded;
  const maxWaitMs = 95_000;
  const startTs = Date.now();

  while (current.state === 'PROCESSING') {
    if (Date.now() - startTs > maxWaitMs) {
      throw new Error(`Timed out waiting for Gemini to process media file "${displayName}". Try a shorter clip or retry.`);
    }
    await sleep(2200);
    current = await ai.files.get({ name: uploaded.name });
  }

  if (current.state === 'FAILED') {
    throw new Error(
      `Gemini media processor could not decode "${displayName}" (${mimeType}). Ensure the file is not corrupted.`
    );
  }

  if (!current.uri) {
    throw new Error(`Processed Gemini file "${displayName}" is missing a valid URI.`);
  }

  return {
    uri: current.uri,
    mimeType: current.mimeType || mimeType,
    remoteName: uploaded.name,
  };
}

function extractReadableStringsFromBinary(buf: Buffer, maxChars = 16_000): string {
  // Useful fallback for .doc, .pptx, or generic binary files so experts still see embedded readable text
  const ascii = buf.toString('latin1');
  const matches = ascii.match(/[ -~\n\r\t]{6,}/g) || [];
  const joined = matches
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 6)
    .slice(0, 600)
    .join('\n');
  return joined.slice(0, maxChars);
}

export async function prepareCouncilMediaParts(
  ai: GoogleGenAI | null,
  files: UploadedCouncilFileInput[]
): Promise<PreparedCouncilMediaResult> {
  const parts: Part[] = [];
  const attachments: CouncilMessageAttachment[] = [];
  const remoteGeminiFileNames: string[] = [];
  const externalVisionImages: Array<{ mimeType: string; base64: string; name: string }> = [];
  const manifestLines: string[] = [];

  for (const item of files) {
    const safePath = assertConfinedTmpUploadPath(item.tempPath);
    const displayName = sanitizeDisplayFilename(item.originalName);
    const mimeType = resolveEffectiveMime(displayName, item.mimeType);
    const kind = classifyAttachmentKind(displayName, mimeType);
    const ext = path.extname(displayName).toLowerCase();
    const stat = fs.statSync(safePath);
    const sizeBytes = stat.size;

    const attachmentMeta: CouncilMessageAttachment = {
      id: `att_${randomBytes(5).toString('hex')}`,
      name: displayName,
      mimeType,
      sizeBytes,
      kind,
    };
    attachments.push(attachmentMeta);

    // 1) VIDEO: Uses Gemini Files API if Gemini is active; otherwise provides metadata notice
    if (kind === 'video') {
      const videoMime = mimeType.startsWith('video/') ? mimeType : 'video/mp4';
      if (ai) {
        const uploaded = await uploadToGeminiFilesAndWait(ai, safePath, videoMime, displayName);
        remoteGeminiFileNames.push(uploaded.remoteName);
        parts.push({
          text: `[ATTACHED VIDEO: "${displayName}" · ${videoMime} · ${formatBytes(sizeBytes)}] — Watch all visual frames, on-screen text, actions, and listen to the full audio track carefully.`,
        });
        parts.push(createPartFromUri(uploaded.uri, uploaded.mimeType));
        manifestLines.push(`• VIDEO: ${displayName} (${videoMime}, ${formatBytes(sizeBytes)}) — loaded via Gemini Video Vision & Audio`);
      } else {
        parts.push({
          text: `[ATTACHED VIDEO: "${displayName}" · ${videoMime} · ${formatBytes(sizeBytes)}] — Note: Direct video frame decoding requires GEMINI_API_KEY; active provider is text/image-only.`,
        });
        manifestLines.push(`• VIDEO: ${displayName} (${videoMime}, ${formatBytes(sizeBytes)}) — metadata only (Gemini key not set)`);
      }
      continue;
    }

    // 2) IMAGE / PDF / AUDIO: Native Gemini multimodal + Base64 Vision fallback for external providers (#4, #5)
    if (kind === 'image' || kind === 'pdf' || kind === 'audio') {
      const effectiveMime =
        kind === 'pdf'
          ? 'application/pdf'
          : kind === 'audio' && !mimeType.startsWith('audio/')
          ? 'audio/mpeg'
          : kind === 'image' && !mimeType.startsWith('image/')
          ? 'image/png'
          : mimeType;

      parts.push({
        text: `[ATTACHED ${kind.toUpperCase()}: "${displayName}" · ${effectiveMime} · ${formatBytes(sizeBytes)}] — Inspect every visual/document/audio detail thoroughly.`,
      });

      if (kind === 'image' && sizeBytes <= 6 * 1024 * 1024) {
        const imgBuf = fs.readFileSync(safePath);
        const b64 = imgBuf.toString('base64');
        externalVisionImages.push({ mimeType: effectiveMime, base64: b64, name: displayName });
        if (ai) {
          parts.push({ inlineData: { mimeType: effectiveMime, data: b64 } });
        }
        manifestLines.push(`• IMAGE: ${displayName} (${effectiveMime}, ${formatBytes(sizeBytes)}) — vision ready (Gemini + OpenAI-compatible Vision)`);
      } else if (ai && sizeBytes > INLINE_MAX_BYTES) {
        const uploaded = await uploadToGeminiFilesAndWait(ai, safePath, effectiveMime, displayName);
        remoteGeminiFileNames.push(uploaded.remoteName);
        parts.push(createPartFromUri(uploaded.uri, uploaded.mimeType));
        manifestLines.push(`• ${kind.toUpperCase()}: ${displayName} (${effectiveMime}, ${formatBytes(sizeBytes)}) — loaded via Gemini Files API`);
      } else if (ai) {
        const buf = fs.readFileSync(safePath);
        parts.push({
          inlineData: {
            mimeType: effectiveMime,
            data: buf.toString('base64'),
          },
        });
        manifestLines.push(`• ${kind.toUpperCase()}: ${displayName} (${effectiveMime}, ${formatBytes(sizeBytes)}) — loaded natively`);
      } else {
        // Non-Gemini readable text extraction fallback for PDFs/other binaries
        const buf = fs.readFileSync(safePath);
        const readable = extractReadableStringsFromBinary(buf, 16_000);
        if (readable) {
          parts.push({
            text: `[EXTRACTED TEXT FROM "${displayName}"]\n${readable}\n[END OF "${displayName}"]`,
          });
        }
        manifestLines.push(`• ${kind.toUpperCase()}: ${displayName} (${effectiveMime}, ${formatBytes(sizeBytes)}) — text-extracted fallback`);
      }
      continue;
    }

    // 3) WORD DOCX: Full text extraction via mammoth
    if (ext === '.docx') {
      const extracted = await mammoth.extractRawText({ path: safePath });
      const textBody = String(extracted.value || '').trim().slice(0, MAX_EXTRACTED_TEXT_CHARS);
      parts.push({
        text: [
          `[ATTACHED WORD DOCUMENT: "${displayName}" · ${formatBytes(sizeBytes)}]`,
          textBody || '(Document contained no extractable plain text.)',
          `[END OF "${displayName}"]`,
        ].join('\n\n'),
      });
      manifestLines.push(`• WORD DOC: ${displayName} (${formatBytes(sizeBytes)}, ${textBody.length} chars extracted)`);
      continue;
    }

    // 4) EXCEL / SPREADSHEETS (.xlsx, .xls, .ods): Sheet-by-sheet CSV table extraction via xlsx
    if (SPREADSHEET_EXTS.has(ext)) {
      const workbook = XLSX.readFile(safePath, { cellDates: true });
      const sheetBlocks: string[] = [];
      let totalChars = 0;
      for (const sheetName of workbook.SheetNames.slice(0, 15)) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
        const block = `--- SHEET: ${sheetName} ---\n${csv}`;
        if (totalChars + block.length > MAX_EXTRACTED_TEXT_CHARS) {
          sheetBlocks.push(block.slice(0, Math.max(500, MAX_EXTRACTED_TEXT_CHARS - totalChars)));
          break;
        }
        sheetBlocks.push(block);
        totalChars += block.length;
      }
      parts.push({
        text: [
          `[ATTACHED SPREADSHEET: "${displayName}" · ${workbook.SheetNames.length} sheet(s) · ${formatBytes(sizeBytes)}]`,
          sheetBlocks.join('\n\n') || '(Workbook was empty.)',
          `[END OF "${displayName}"]`,
        ].join('\n\n'),
      });
      manifestLines.push(`• SPREADSHEET: ${displayName} (${workbook.SheetNames.length} sheets, ${formatBytes(sizeBytes)})`);
      continue;
    }

    // 5) TEXT / CSV / JSON / CODE / LOGS / MARKDOWN / SVG / CONFIGS
    if (TEXT_CODE_EXTS.has(ext) || mimeType.startsWith('text/') || mimeType.includes('json') || mimeType.includes('xml')) {
      const rawText = fs.readFileSync(safePath, 'utf-8');
      const truncated = rawText.length > MAX_EXTRACTED_TEXT_CHARS;
      const body = rawText.slice(0, MAX_EXTRACTED_TEXT_CHARS);
      parts.push({
        text: [
          `[ATTACHED FILE: "${displayName}" · ${mimeType} · ${formatBytes(sizeBytes)}${truncated ? ' · truncated to 55k chars' : ''}]`,
          body,
          `[END OF "${displayName}"]`,
        ].join('\n\n'),
      });
      manifestLines.push(`• TEXT/CODE: ${displayName} (${formatBytes(sizeBytes)}, ${rawText.length} chars)`);
      continue;
    }

    // 6) ANY OTHER FILE TYPE (.pptx, .doc, .zip, binary dumps, unknown extensions)
    const buf = fs.readFileSync(safePath);
    const sha256 = createHash('sha256').update(buf).digest('hex').slice(0, 24);
    const magicHex = buf.subarray(0, 16).toString('hex').toUpperCase();
    const readableSnippets = extractReadableStringsFromBinary(buf, 18_000);
    parts.push({
      text: [
        `[ATTACHED FILE: "${displayName}" · MIME: ${mimeType} · Size: ${formatBytes(sizeBytes)} · SHA256-prefix: ${sha256} · Magic: ${magicHex}]`,
        readableSnippets
          ? `EXTRACTED READABLE CONTENT:\n${readableSnippets}`
          : '(Binary file with no plain UTF-8 text strings; inspect metadata, type, and security implications.)',
        `[END OF "${displayName}"]`,
      ].join('\n\n'),
    });
    manifestLines.push(`• FILE: ${displayName} (${mimeType}, ${formatBytes(sizeBytes)})`);
  }

  return {
    parts,
    attachments,
    remoteGeminiFileNames,
    externalVisionImages,
    manifestSummary: manifestLines.join('\n'),
  };
}

export function cleanupTempUploadedFiles(files: UploadedCouncilFileInput[]): void {
  for (const f of files) {
    try {
      const safePath = assertConfinedTmpUploadPath(f.tempPath);
      if (fs.existsSync(safePath)) {
        fs.unlinkSync(safePath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Sweeps orphaned temp upload files older than maxAgeMs left behind after server restarts/crashes (#37).
 */
export function sweepOrphanedCouncilTempUploads(maxAgeMs = 30 * 60_000): number {
  let removed = 0;
  try {
    if (!fs.existsSync(COUNCIL_TMP_DIR)) return 0;
    const now = Date.now();
    for (const ent of fs.readdirSync(COUNCIL_TMP_DIR)) {
      const full = path.resolve(COUNCIL_TMP_DIR, ent);
      if (!full.startsWith(COUNCIL_TMP_DIR + path.sep)) continue;
      try {
        const stat = fs.statSync(full);
        if (stat.isFile() && now - stat.mtimeMs > maxAgeMs) {
          fs.unlinkSync(full);
          removed += 1;
        }
      } catch {
        // ignore individual file errors
      }
    }
  } catch {
    // ignore dir errors
  }
  return removed;
}

export async function cleanupRemoteGeminiFiles(
  ai: GoogleGenAI,
  remoteNames: string[]
): Promise<void> {
  for (const name of remoteNames) {
    try {
      await ai.files.delete({ name });
    } catch {
      // Remote Gemini files auto-expire in 48h anyway; ignore cleanup errors
    }
  }
}
