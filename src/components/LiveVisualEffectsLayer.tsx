import { useEffect, useRef } from 'react';
import type { LiveVisualEffectsConfig } from '../lib/firebase';

interface LiveVisualEffectsLayerProps {
  effects: LiveVisualEffectsConfig;
  accentHex?: string;
  secondaryHex?: string;
  onCelebrationBurst?: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  color: string;
  char?: string;
  rotation?: number;
  vRot?: number;
}

const MATRIX_GLYPHS = '01₿Ξ◈✦∑§$£€'.split('');

function resolveIntensityScale(intensity?: LiveVisualEffectsConfig['intensity']): number {
  if (intensity === 'vibrant') return 1;
  if (intensity === 'subtle') return 0.42;
  return 0.72;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#D4AF37').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9A-Fa-f]{6}$/.test(full)) {
    return `rgba(212, 175, 55, ${alpha})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function LiveVisualEffectsLayer({
  effects,
  accentHex = '#D4AF37',
  secondaryHex = '#7C3AED',
  onCelebrationBurst,
}: LiveVisualEffectsLayerProps) {
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const burstCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const initialBurstIdRef = useRef<number | null>(null);
  const lastBurstIdRef = useRef<number>(0);

  // Sync shimmer & smooth transition flags onto root dataset cleanly
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.swShimmer = effects.cardShimmer ? 'true' : 'false';
    root.dataset.swSmooth = effects.smoothTransitions ? 'true' : 'false';
    return () => {
      delete root.dataset.swShimmer;
      delete root.dataset.swSmooth;
    };
  }, [effects.cardShimmer, effects.smoothTransitions]);

  // Ambient canvas presets: starfield_particles, emerald_matrix, royal_confetti, floating_orbs
  useEffect(() => {
    const preset = effects.preset;
    const isCanvasPreset =
      preset === 'starfield_particles' ||
      preset === 'emerald_matrix' ||
      preset === 'royal_confetti' ||
      preset === 'floating_orbs';

    if (!isCanvasPreset) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const canvas = ambientCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const intensityScale = resolveIntensityScale(effects.intensity);
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const palette =
      preset === 'emerald_matrix'
        ? ['#10B981', '#34D399', accentHex]
        : preset === 'royal_confetti'
        ? [accentHex, '#F4D36E', secondaryHex, '#38BDF8', '#10B981']
        : preset === 'floating_orbs'
        ? [accentHex, secondaryHex, '#38BDF8']
        : [accentHex, '#FFF3CC', secondaryHex, '#E2E8F0'];

    const count =
      preset === 'floating_orbs'
        ? Math.round(10 + 12 * intensityScale)
        : preset === 'emerald_matrix'
        ? Math.round(28 + 38 * intensityScale)
        : preset === 'royal_confetti'
        ? Math.round(24 + 34 * intensityScale)
        : Math.round(45 + 65 * intensityScale);

    const particles: Particle[] = Array.from({ length: count }, (_, idx) => {
      const color = palette[idx % palette.length];
      if (preset === 'floating_orbs') {
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.35,
          vy: (Math.random() - 0.5) * 0.3,
          size: 44 + Math.random() * 90,
          alpha: 0.08 + Math.random() * 0.1 * intensityScale,
          phase: Math.random() * Math.PI * 2,
          color,
        };
      }
      if (preset === 'emerald_matrix') {
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: 0,
          vy: 0.8 + Math.random() * 1.9,
          size: 11 + Math.random() * 5,
          alpha: 0.14 + Math.random() * 0.24 * intensityScale,
          phase: Math.random() * Math.PI * 2,
          color,
          char: MATRIX_GLYPHS[idx % MATRIX_GLYPHS.length],
        };
      }
      if (preset === 'royal_confetti') {
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.7,
          vy: 0.55 + Math.random() * 1.15,
          size: 4 + Math.random() * 5,
          alpha: 0.35 + Math.random() * 0.45 * intensityScale,
          phase: Math.random() * Math.PI * 2,
          color,
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.06,
        };
      }
      // starfield_particles
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.18,
        vy: -0.08 - Math.random() * 0.24,
        size: 1 + Math.random() * 2.2,
        alpha: 0.22 + Math.random() * 0.55 * intensityScale,
        phase: Math.random() * Math.PI * 2,
        color,
      };
    });

    let rafId = 0;
    let tick = 0;

    const frame = () => {
      if (document.hidden) {
        rafId = window.requestAnimationFrame(frame);
        return;
      }
      tick += 0.018;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;

        if (preset === 'floating_orbs') {
          if (p.x < -p.size) p.x = width + p.size;
          if (p.x > width + p.size) p.x = -p.size;
          if (p.y < -p.size) p.y = height + p.size;
          if (p.y > height + p.size) p.y = -p.size;

          const pulse = 0.8 + 0.2 * Math.sin(tick + p.phase);
          const grad = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.size);
          grad.addColorStop(0, hexToRgba(p.color, p.alpha * pulse));
          grad.addColorStop(1, hexToRgba(p.color, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (preset === 'emerald_matrix') {
          if (p.y > height + 20) {
            p.y = -20;
            p.x = Math.random() * width;
            p.char = MATRIX_GLYPHS[Math.floor(Math.random() * MATRIX_GLYPHS.length)];
          }
          ctx.font = `600 ${Math.round(p.size)}px ui-monospace, SFMono-Regular, monospace`;
          ctx.fillStyle = hexToRgba(p.color, p.alpha);
          ctx.fillText(p.char || '1', p.x, p.y);
        } else if (preset === 'royal_confetti') {
          p.x += Math.sin(tick * 1.4 + p.phase) * 0.45;
          p.rotation = (p.rotation || 0) + (p.vRot || 0.03);
          if (p.y > height + 16) {
            p.y = -16;
            p.x = Math.random() * width;
          }
          if (p.x < -16) p.x = width + 16;
          if (p.x > width + 16) p.x = -16;

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = hexToRgba(p.color, p.alpha);
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
          ctx.restore();
        } else {
          // starfield_particles
          if (p.y < -8) {
            p.y = height + 8;
            p.x = Math.random() * width;
          }
          if (p.x < -8) p.x = width + 8;
          if (p.x > width + 8) p.x = -8;
          const twinkle = 0.45 + 0.55 * Math.sin(tick * 2.1 + p.phase);
          ctx.fillStyle = hexToRgba(p.color, p.alpha * twinkle);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    window.addEventListener('resize', resize);
    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [effects.preset, effects.intensity, accentHex, secondaryHex]);

  // One-shot golden celebration burst when AI increments celebrationBurstId
  useEffect(() => {
    const burstId = effects.celebrationBurstId || 0;
    if (initialBurstIdRef.current === null) {
      initialBurstIdRef.current = burstId;
      lastBurstIdRef.current = burstId;
      return;
    }
    if (burstId <= lastBurstIdRef.current) return;
    lastBurstIdRef.current = burstId;

    onCelebrationBurst?.();

    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const canvas = burstCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = [accentHex, '#F4D36E', secondaryHex, '#34D399', '#38BDF8', '#FFFFFF'];
    const burstParticles: Particle[] = Array.from({ length: 110 }, (_, idx) => {
      const originX = idx % 2 === 0 ? width * 0.25 : width * 0.75;
      const originY = height * 0.22;
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.4 + Math.random() * 8.5;
      return {
        x: originX + (Math.random() - 0.5) * 80,
        y: originY + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.2,
        size: 4 + Math.random() * 6,
        alpha: 1,
        phase: Math.random() * Math.PI * 2,
        color: colors[idx % colors.length],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.2,
      };
    });

    const start = performance.now();
    let rafId = 0;

    const animateBurst = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, width, height);
      if (elapsed > 3200) return;

      const fade = elapsed > 2100 ? Math.max(0, 1 - (elapsed - 2100) / 1100) : 1;
      for (const p of burstParticles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.16;
        p.vx *= 0.99;
        p.rotation = (p.rotation || 0) + (p.vRot || 0.08);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = hexToRgba(p.color, p.alpha * fade);
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
        ctx.restore();
      }
      rafId = window.requestAnimationFrame(animateBurst);
    };

    rafId = window.requestAnimationFrame(animateBurst);
    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [effects.celebrationBurstId, accentHex, secondaryHex, onCelebrationBurst]);

  const opacityScale = resolveIntensityScale(effects.intensity);

  return (
    <>
      {effects.preset === 'aurora_gold' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[1] overflow-hidden"
          style={{ opacity: 0.65 * opacityScale }}
        >
          <div
            className="sw-aurora-flow absolute -top-1/3 -left-1/4 w-[140%] h-[72%] rounded-full blur-3xl"
            style={{
              background: `radial-gradient(ellipse at 35% 45%, ${hexToRgba(accentHex, 0.32)}, ${hexToRgba(secondaryHex, 0.22)} 45%, transparent 74%)`,
            }}
          />
          <div
            className="sw-aurora-flow-alt absolute -bottom-1/3 -right-1/4 w-[125%] h-[68%] rounded-full blur-3xl"
            style={{
              background: `radial-gradient(ellipse at 65% 55%, ${hexToRgba(secondaryHex, 0.26)}, ${hexToRgba(accentHex, 0.22)} 48%, transparent 72%)`,
            }}
          />
        </div>
      )}

      {effects.preset === 'neon_waves' && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[1] overflow-hidden"
          style={{ opacity: 0.55 * opacityScale }}
        >
          <div
            className="sw-neon-wave absolute inset-x-[-20%] top-0 h-[42%]"
            style={{
              background: `linear-gradient(125deg, transparent 15%, ${hexToRgba(accentHex, 0.22)} 42%, ${hexToRgba(secondaryHex, 0.28)} 64%, transparent 85%)`,
              filter: 'blur(42px)',
            }}
          />
          <div
            className="sw-neon-wave-alt absolute inset-x-[-20%] bottom-0 h-[38%]"
            style={{
              background: `linear-gradient(60deg, transparent 10%, ${hexToRgba(secondaryHex, 0.24)} 38%, rgba(56,189,248,0.22) 65%, transparent 90%)`,
              filter: 'blur(46px)',
            }}
          />
        </div>
      )}

      {(effects.preset === 'starfield_particles' ||
        effects.preset === 'emerald_matrix' ||
        effects.preset === 'royal_confetti' ||
        effects.preset === 'floating_orbs') && (
        <canvas
          ref={ambientCanvasRef}
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[1]"
        />
      )}

      <canvas
        ref={burstCanvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[95]"
      />
    </>
  );
}
