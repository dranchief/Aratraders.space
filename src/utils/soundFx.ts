// Synthesized Web Audio notification sound engine for SafeWallet
// Zero external audio dependencies; unlocks cleanly on first user interaction.

export type NotificationSoundTone = 'success' | 'info' | 'error' | 'receive';

const SOUND_STORAGE_KEY = 'safewallet_sound_notifications_enabled_v1';

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let unlockListenersAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function isSoundNotificationsEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setSoundNotificationsEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function initSoundUnlockListeners(): void {
  if (typeof window === 'undefined' || unlockListenersAttached) return;
  unlockListenersAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        audioUnlocked = true;
      }).catch(() => undefined);
    } else {
      audioUnlocked = true;
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  window.addEventListener('touchstart', unlock, { passive: true });
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = 'sine'
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, volume), now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playNotificationSound(tone: NotificationSoundTone = 'success'): void {
  if (!isSoundNotificationsEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const runChime = () => {
    try {
      if (tone === 'receive') {
        // Ascending royal coin-drop arpeggio (E5 -> G5 -> B5 -> E6)
        scheduleTone(ctx, 659.25, 0.0, 0.14, 0.09, 'triangle');
        scheduleTone(ctx, 783.99, 0.08, 0.16, 0.1, 'triangle');
        scheduleTone(ctx, 987.77, 0.16, 0.18, 0.1, 'sine');
        scheduleTone(ctx, 1318.51, 0.24, 0.28, 0.11, 'sine');
      } else if (tone === 'success') {
        // Warm golden confirmation chime (C5 -> E5 -> G5)
        scheduleTone(ctx, 523.25, 0.0, 0.14, 0.085, 'sine');
        scheduleTone(ctx, 659.25, 0.085, 0.16, 0.095, 'sine');
        scheduleTone(ctx, 783.99, 0.17, 0.24, 0.09, 'triangle');
      } else if (tone === 'error') {
        // Clear low double-pulse warning alert (E4 -> C4)
        scheduleTone(ctx, 329.63, 0.0, 0.14, 0.09, 'triangle');
        scheduleTone(ctx, 261.63, 0.14, 0.22, 0.095, 'triangle');
      } else {
        // Soft glass info ping (A4 -> C5)
        scheduleTone(ctx, 440.0, 0.0, 0.12, 0.065, 'sine');
        scheduleTone(ctx, 523.25, 0.09, 0.18, 0.07, 'sine');
      }
    } catch {
      // non-fatal audio playback fallback
    }
  };

  if (ctx.state === 'suspended') {
    if (!audioUnlocked) {
      void ctx.resume().then(runChime).catch(() => undefined);
    } else {
      void ctx.resume().then(runChime).catch(() => undefined);
    }
    return;
  }
  runChime();
}
