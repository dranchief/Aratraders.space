export interface FilterPreset {
  id: string;
  label: string;
  css: string;
  tint: string;
}

export const FILTER_PRESETS: FilterPreset[] = [
  { id: 'normal', label: 'Normal', css: '', tint: 'from-zinc-700 to-zinc-900' },
  {
    id: 'beauty',
    label: 'Beautify',
    css: 'brightness(1.07) contrast(0.95) saturate(1.12)',
    tint: 'from-rose-400 to-pink-600',
  },
  {
    id: 'vivid',
    label: 'Vivid',
    css: 'contrast(1.16) saturate(1.38)',
    tint: 'from-amber-400 to-rose-500',
  },
  {
    id: 'cinema',
    label: 'Cinema',
    css: 'contrast(1.18) saturate(0.88) sepia(0.14)',
    tint: 'from-sky-600 to-indigo-900',
  },
  {
    id: 'mono',
    label: 'Noir B&W',
    css: 'grayscale(1) contrast(1.22)',
    tint: 'from-zinc-400 to-zinc-950',
  },
  {
    id: 'warm',
    label: 'Sunset',
    css: 'sepia(0.26) saturate(1.28) brightness(1.04)',
    tint: 'from-orange-400 to-red-600',
  },
  {
    id: 'cool',
    label: 'Arctic',
    css: 'hue-rotate(185deg) saturate(0.85) brightness(1.04)',
    tint: 'from-cyan-500 to-blue-700',
  },
  {
    id: 'vintage',
    label: 'Retro',
    css: 'sepia(0.38) contrast(1.08) brightness(0.96)',
    tint: 'from-amber-600 to-stone-800',
  },
];

export const STICKER_OPTIONS = [
  '',
  '🔥',
  '✨',
  '💯',
  '❤️',
  '😂',
  '🎵',
  '🎬',
  '🚀',
  '👑',
  '🌍',
  '⚡',
  '💎',
  '🙌',
  '🎉',
];

export const TEXT_ANIMATION_OPTIONS: Array<{
  id: 'none' | 'bounce' | 'pulse' | 'slide';
  label: string;
}> = [
  { id: 'none', label: 'Static' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'slide', label: 'Glow' },
];

export function buildVideoFilterCss(opts: {
  filterPreset?: string;
  brightness?: number;
  contrast?: number;
  saturation?: number;
}): string {
  const parts: string[] = [];
  const preset = FILTER_PRESETS.find((f) => f.id === opts.filterPreset);
  if (preset?.css) parts.push(preset.css);
  const b = typeof opts.brightness === 'number' ? opts.brightness : 100;
  const c = typeof opts.contrast === 'number' ? opts.contrast : 100;
  const s = typeof opts.saturation === 'number' ? opts.saturation : 100;
  if (b !== 100) parts.push(`brightness(${(b / 100).toFixed(2)})`);
  if (c !== 100) parts.push(`contrast(${(c / 100).toFixed(2)})`);
  if (s !== 100) parts.push(`saturate(${(s / 100).toFixed(2)})`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function getTextAnimationClass(animation?: string): string {
  if (animation === 'bounce') return 'animate-bounce';
  if (animation === 'pulse') return 'animate-pulse';
  if (animation === 'slide') return 'ring-2 ring-[#fe2c55]/80 shadow-[0_0_20px_rgba(254,44,85,0.6)]';
  return '';
}

export function getCropAspectClass(aspect?: string): string {
  if (aspect === '1:1') return 'aspect-square';
  if (aspect === '4:5') return 'aspect-[4/5]';
  if (aspect === '16:9') return 'aspect-video';
  return 'aspect-[9/16]';
}

export function formatDurationClock(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatTransferSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '—';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
  }
  return `${Math.round(bytesPerSec / 1024)} KB/s`;
}
