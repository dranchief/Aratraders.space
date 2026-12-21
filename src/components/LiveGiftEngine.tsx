import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { GiftRarity, LiveGiftEventItem } from '../types';
import { giftAudio } from '../lib/giftAudio';

interface LiveGiftEngineProps {
  /** Incoming queue of new confirmed (or local preview) gift events to process. */
  incomingEvents: LiveGiftEventItem[];
  /** Called after events in incomingEvents have been ingested by the engine. */
  onEventsConsumed: () => void;
  /** Low-bandwidth / accessibility toggle to skip heavy full-screen effects. */
  reducedEffects?: boolean;
  /** Optional custom bottom offset class for stacked lower-left gift pills. */
  pillsPositionClassName?: string;
}

interface ActiveGiftPill {
  comboKey: string;
  eventId: string;
  senderName: string;
  senderUsername: string;
  senderAvatar: string | null;
  senderVerified: boolean;
  supporterRank: number | null;
  giftName: string;
  giftIcon: string;
  thumbnailUrl: string | null;
  rarity: GiftRarity;
  comboCount: number;
  totalCoins: number;
  pulseKey: number;
  expiresAt: number;
  isLocalPreview?: boolean;
}

interface FloatingParticle {
  id: string;
  icon: string;
  leftPct: number;
  driftX: number;
  driftX2: number;
  sizePx: number;
}

const RARITY_PILL_RING: Record<GiftRarity, string> = {
  common: 'border-white/15 from-black/75 via-black/55 to-black/15',
  rare: 'border-sky-400/40 from-slate-950/85 via-sky-950/65 to-sky-500/15',
  epic: 'border-fuchsia-400/50 from-fuchsia-950/85 via-purple-950/70 to-pink-500/20',
  legendary: 'border-amber-400/65 from-amber-950/88 via-orange-950/70 to-amber-400/25',
  mythic: 'border-cyan-300/75 from-indigo-950/90 via-fuchsia-950/75 to-cyan-400/25',
};

const RARITY_TEXT_BADGE: Record<GiftRarity, string> = {
  common: 'text-white/80',
  rare: 'text-sky-300',
  epic: 'text-fuchsia-300',
  legendary: 'text-amber-300',
  mythic: 'text-cyan-200',
};

function GiftArtwork({
  thumbnailUrl,
  icon,
  alt,
  className,
}: {
  thumbnailUrl?: string | null;
  icon: string;
  alt: string;
  className?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (thumbnailUrl && !imgFailed) {
    return (
      <img
        src={thumbnailUrl}
        alt={alt}
        onError={() => setImgFailed(true)}
        className={`object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)] ${className || 'w-11 h-11'}`}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={alt}
      className={`inline-flex items-center justify-center select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.65)] ${
        className || 'text-4xl leading-none'
      }`}
    >
      {icon}
    </span>
  );
}

/** GPU-friendly HTML5 Canvas for Cosmic / Universe / Galaxy / Planet gifts */
const CosmicCanvasScene: React.FC<{ effectKey: string; active: boolean }> = ({ effectKey, active }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };
    resize();

    const isDiamond = effectKey.includes('diamond');
    const isPlanet = effectKey.includes('planet');

    const stars = Array.from({ length: 130 }, () => ({
      angle: Math.random() * Math.PI * 2,
      radius: 0.06 + Math.random() * 0.56,
      speed: 0.004 + Math.random() * 0.014,
      size: 1 + Math.random() * 2.4,
      hue: isDiamond ? 185 + Math.random() * 45 : 195 + Math.random() * 140,
      twinkle: Math.random() * Math.PI * 2,
    }));

    let rafId = 0;
    const start = performance.now();

    const draw = (now: number) => {
      const elapsed = (now - start) / 1000;
      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.5;
      const cy = h * 0.44;
      const minDim = Math.min(w, h);

      ctx.clearRect(0, 0, w, h);

      // Deep nebula backdrop
      const bgGrad = ctx.createRadialGradient(cx, cy, minDim * 0.04, cx, cy, minDim * 0.72);
      if (isDiamond) {
        bgGrad.addColorStop(0, 'rgba(34, 211, 238, 0.55)');
        bgGrad.addColorStop(0.4, 'rgba(139, 92, 246, 0.42)');
        bgGrad.addColorStop(1, 'rgba(2, 6, 23, 0.72)');
      } else {
        bgGrad.addColorStop(0, 'rgba(236, 72, 153, 0.46)');
        bgGrad.addColorStop(0.35, 'rgba(79, 70, 229, 0.48)');
        bgGrad.addColorStop(0.75, 'rgba(15, 23, 42, 0.72)');
        bgGrad.addColorStop(1, 'rgba(2, 6, 23, 0.82)');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Expanding cosmic shockwave rings
      for (let rIdx = 0; rIdx < 3; rIdx++) {
        const phase = ((elapsed * 0.65 + rIdx * 0.33) % 1);
        const radius = phase * minDim * 0.56;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(125, 211, 252, ${(1 - phase) * 0.48})`;
        ctx.lineWidth = Math.max(1.5, 4 * dpr * (1 - phase));
        ctx.stroke();
      }

      // Swirling spiral starfield
      for (const s of stars) {
        const a = s.angle + elapsed * s.speed * 18;
        const armOffset = Math.sin(a * 2 + s.radius * 8) * 0.07;
        const dist = (s.radius + armOffset) * minDim * 0.76;
        const x = cx + Math.cos(a) * dist;
        const y = cy + Math.sin(a) * dist * 0.68;
        const alpha = 0.35 + 0.65 * Math.abs(Math.sin(elapsed * 4 + s.twinkle));
        ctx.fillStyle = `hsla(${s.hue}, 95%, 78%, ${alpha})`;
        ctx.beginPath();
        ctx.arc(x, y, s.size * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Central luminous core / ringed planet
      const coreR = minDim * (isPlanet ? 0.13 : 0.11);
      const coreGrad = ctx.createRadialGradient(
        cx - coreR * 0.3,
        cy - coreR * 0.3,
        coreR * 0.1,
        cx,
        cy,
        coreR
      );
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(0.4, isDiamond ? '#67e8f9' : '#f472b6');
      coreGrad.addColorStop(0.85, '#6366f1');
      coreGrad.addColorStop(1, 'rgba(30, 27, 75, 0.2)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Tilted planetary ring
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.32 + Math.sin(elapsed * 1.4) * 0.08);
      ctx.beginPath();
      ctx.ellipse(0, 0, coreR * 2.05, coreR * 0.48, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(253, 224, 71, 0.75)';
      ctx.lineWidth = 3.5 * dpr;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, coreR * 2.35, coreR * 0.56, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.55)';
      ctx.lineWidth = 1.8 * dpr;
      ctx.stroke();
      ctx.restore();

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [active, effectKey]);

  return <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />;
};

/** Custom Super Car SVG with volumetric headlights & neon streaks */
const SuperCarVisual: React.FC<{ isSports?: boolean }> = ({ isSports }) => (
  <div className="relative w-[300px] sm:w-[370px] h-[155px] animate-gift-car-sweep">
    {/* Speed streaks behind car */}
    <div className="absolute -left-24 top-12 w-32 h-1 rounded-full bg-gradient-to-r from-transparent via-cyan-400 to-white opacity-80 blur-[1px]" />
    <div className="absolute -left-32 top-20 w-44 h-1 rounded-full bg-gradient-to-r from-transparent via-rose-500 to-amber-300 opacity-75 blur-[1px]" />
    {/* Volumetric headlight beams */}
    <div
      className="absolute right-[-75px] top-[58px] w-[140px] h-[56px] opacity-85 pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, rgba(254,249,195,0.85) 0%, rgba(56,189,248,0.35) 55%, rgba(56,189,248,0) 100%)',
        clipPath: 'polygon(0 38%, 100% 0%, 100% 100%, 0 62%)',
      }}
    />
    <svg viewBox="0 0 360 140" className="w-full h-full drop-shadow-[0_14px_24px_rgba(0,0,0,0.85)]">
      <defs>
        <linearGradient id="araCarBody" x1="0" y1="0" x2="1" y2="0.4">
          <stop offset="0%" stopColor={isSports ? '#06b6d4' : '#ef4444'} />
          <stop offset="50%" stopColor={isSports ? '#2563eb' : '#f43f5e'} />
          <stop offset="100%" stopColor={isSports ? '#a855f7' : '#f59e0b'} />
        </linearGradient>
        <linearGradient id="araCarGlass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#0f172a" stopOpacity="0.95" />
        </linearGradient>
      </defs>
      {/* Underbody neon glow */}
      <ellipse cx="180" cy="116" rx="140" ry="12" fill={isSports ? 'rgba(34,211,238,0.45)' : 'rgba(244,63,94,0.45)'} />
      {/* Aerodynamic coupe silhouette */}
      <path
        d="M32 94 L46 66 L108 42 C136 32 192 31 224 44 L298 66 C322 72 338 82 340 94 L334 106 L28 106 Z"
        fill="url(#araCarBody)"
        stroke="rgba(255,255,255,0.45)"
        strokeWidth="2"
      />
      {/* Spoiler */}
      <path d="M24 62 L52 60 L48 70 L28 70 Z" fill="#111827" />
      {/* Cabin glass */}
      <path
        d="M112 48 C142 38 186 38 214 48 L244 66 L96 66 Z"
        fill="url(#araCarGlass)"
      />
      {/* Headlight */}
      <ellipse cx="322" cy="84" rx="12" ry="5" fill="#fef08a" />
      {/* Taillight */}
      <rect x="30" y="76" width="16" height="6" rx="3" fill="#ff1e42" />
      {/* Racing stripe */}
      <path d="M56 84 L305 84" stroke="rgba(255,255,255,0.5)" strokeWidth="2.5" strokeDasharray="16 8" />
      {/* Rear wheel */}
      <circle cx="94" cy="104" r="22" fill="#09090b" stroke="#e4e4e7" strokeWidth="4" />
      <circle cx="94" cy="104" r="10" fill={isSports ? '#22d3ee' : '#fbbf24'} />
      {/* Front wheel */}
      <circle cx="272" cy="104" r="22" fill="#09090b" stroke="#e4e4e7" strokeWidth="4" />
      <circle cx="272" cy="104" r="10" fill={isSports ? '#22d3ee' : '#fbbf24'} />
    </svg>
  </div>
);

/** Dedicated Royal Lion / Golden Lion Roar Scene */
const GoldenLionVisual: React.FC<{ golden?: boolean; icon: string }> = ({ golden, icon }) => (
  <div className="relative flex items-center justify-center w-64 h-64">
    <div
      className="absolute inset-0 rounded-full opacity-55 animate-gift-light-rays"
      style={{
        background: golden
          ? 'conic-gradient(from 0deg, transparent, rgba(251,191,36,0.75), transparent, rgba(245,158,11,0.75), transparent)'
          : 'conic-gradient(from 0deg, transparent, rgba(249,115,22,0.75), transparent, rgba(250,204,21,0.75), transparent)',
      }}
    />
    <div className="absolute inset-4 rounded-full border-2 border-amber-300/75 animate-gift-shockwave" />
    <div
      className="absolute inset-8 rounded-full border border-yellow-200/60 animate-gift-shockwave"
      style={{ animationDelay: '0.45s' }}
    />
    <div
      className={`relative z-10 w-40 h-40 rounded-full flex items-center justify-center shadow-[0_0_60px_rgba(251,191,36,0.85)] border-4 ${
        golden
          ? 'bg-gradient-to-br from-yellow-200 via-amber-400 to-orange-600 border-yellow-100'
          : 'bg-gradient-to-br from-amber-300 via-orange-500 to-rose-700 border-amber-200'
      }`}
    >
      <span className="text-[84px] leading-none drop-shadow-[0_8px_16px_rgba(0,0,0,0.65)]">{icon || '🦁'}</span>
    </div>
  </div>
);

/** Dedicated Rocket / Space Shuttle Ignition Scene */
const RocketLaunchVisual: React.FC<{ icon: string }> = ({ icon }) => (
  <div className="relative flex items-center justify-center w-64 h-64 animate-gift-rocket-launch">
    {/* Exhaust flame plume */}
    <div
      className="absolute -bottom-10 -left-8 w-24 h-36 rounded-full blur-md opacity-90 rotate-[32deg]"
      style={{
        background: 'linear-gradient(180deg, #fef08a 0%, #f97316 45%, #ef4444 80%, transparent 100%)',
      }}
    />
    <div className="relative z-10 w-36 h-36 rounded-full bg-gradient-to-br from-sky-400/35 via-indigo-500/30 to-orange-500/40 border border-sky-300/60 backdrop-blur-md flex items-center justify-center shadow-[0_0_55px_rgba(56,189,248,0.65)]">
      <span className="text-[78px] leading-none drop-shadow-[0_10px_20px_rgba(0,0,0,0.7)]">{icon || '🚀'}</span>
    </div>
  </div>
);

/** Dedicated Royal Castle / Palace / Mansion Reveal Scene */
const RoyalCastleVisual: React.FC<{ icon: string }> = ({ icon }) => (
  <div className="relative flex items-center justify-center w-72 h-64">
    {/* Golden light beam */}
    <div
      className="absolute inset-x-10 -top-24 bottom-0 opacity-55 blur-xl"
      style={{
        background: 'linear-gradient(180deg, rgba(253,224,71,0.1) 0%, rgba(251,191,36,0.65) 60%, rgba(244,63,94,0.3) 100%)',
      }}
    />
    {/* Fireworks dots */}
    <span className="absolute top-3 left-6 text-2xl animate-ping">🎆</span>
    <span className="absolute top-5 right-6 text-2xl animate-ping" style={{ animationDelay: '0.35s' }}>
      🎇
    </span>
    <span className="absolute bottom-6 left-10 text-xl animate-bounce">✨</span>
    <span className="absolute bottom-6 right-10 text-xl animate-bounce" style={{ animationDelay: '0.2s' }}>
      ✨
    </span>
    <div className="relative z-10 w-44 h-44 rounded-3xl bg-gradient-to-b from-amber-300/30 via-fuchsia-600/35 to-indigo-950/75 border-2 border-amber-300/75 backdrop-blur-md flex items-center justify-center shadow-[0_0_65px_rgba(251,191,36,0.55)]">
      <span className="text-[84px] leading-none drop-shadow-[0_10px_20px_rgba(0,0,0,0.75)]">{icon || '🏰'}</span>
    </div>
  </div>
);

/** Generic Premium / Super Showcase with rotating rays & custom asset support */
const ShowcaseStageVisual: React.FC<{ event: LiveGiftEventItem }> = ({ event }) => {
  const [assetErr, setAssetErr] = useState(false);
  const isVideoAsset =
    !!event.animationAssetUrl &&
    /\.(webm|mp4)(\?|$)/i.test(event.animationAssetUrl);

  if (event.animationAssetUrl && !assetErr) {
    return (
      <div className="relative w-64 h-64 flex items-center justify-center">
        <div
          className="absolute inset-0 rounded-full opacity-45 animate-gift-light-rays"
          style={{
            background:
              'conic-gradient(from 0deg, transparent, rgba(254,44,85,0.5), transparent, rgba(37,244,238,0.55), transparent)',
          }}
        />
        {isVideoAsset ? (
          <video
            src={event.animationAssetUrl}
            autoPlay
            muted
            playsInline
            loop
            onError={() => setAssetErr(true)}
            className="relative z-10 max-w-[240px] max-h-[240px] rounded-2xl object-contain shadow-[0_0_45px_rgba(0,0,0,0.75)]"
          />
        ) : (
          <img
            src={event.animationAssetUrl}
            alt={event.giftName}
            onError={() => setAssetErr(true)}
            className="relative z-10 max-w-[240px] max-h-[240px] rounded-2xl object-contain drop-shadow-[0_12px_24px_rgba(0,0,0,0.75)]"
          />
        )}
      </div>
    );
  }

  const key = (event.effectKey || '').toLowerCase();
  if (key.includes('super_car') || key.includes('sports_car') || key === 'car') {
    return <SuperCarVisual isSports={key.includes('sports')} />;
  }
  if (key.includes('lion')) {
    return <GoldenLionVisual golden={key.includes('golden')} icon={event.giftIcon} />;
  }
  if (key.includes('rocket') || key.includes('shuttle')) {
    return <RocketLaunchVisual icon={event.giftIcon} />;
  }
  if (key.includes('castle') || key.includes('palace') || key.includes('mansion')) {
    return <RoyalCastleVisual icon={event.giftIcon} />;
  }

  const isSuper = event.animationStyle === 'super' || event.animationStyle === 'cosmic';
  return (
    <div className="relative flex items-center justify-center w-60 h-60">
      <div
        className="absolute inset-0 rounded-full opacity-55 animate-gift-light-rays"
        style={{
          background: isSuper
            ? 'conic-gradient(from 0deg, transparent, rgba(251,191,36,0.7), transparent, rgba(236,72,153,0.7), transparent, rgba(56,189,248,0.7), transparent)'
            : 'conic-gradient(from 0deg, transparent, rgba(251,191,36,0.55), transparent, rgba(168,85,247,0.55), transparent)',
        }}
      />
      <div className="absolute inset-6 rounded-full border border-white/40 animate-gift-shockwave" />
      <div
        className={`relative z-10 overflow-hidden rounded-3xl flex items-center justify-center border-2 shadow-[0_0_55px_rgba(254,44,85,0.45)] backdrop-blur-md ${
          isSuper
            ? 'w-40 h-40 bg-gradient-to-br from-amber-500/35 via-fuchsia-600/40 to-cyan-500/35 border-amber-300/80'
            : 'w-32 h-32 bg-gradient-to-br from-amber-400/25 via-rose-500/30 to-purple-600/35 border-amber-200/70'
        }`}
      >
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/35 to-transparent animate-gift-shimmer-sweep" />
        <GiftArtwork
          thumbnailUrl={event.thumbnailUrl}
          icon={event.giftIcon}
          alt={event.giftName}
          className={isSuper ? 'w-24 h-24 text-[76px] leading-none' : 'w-20 h-20 text-[64px] leading-none'}
        />
      </div>
    </div>
  );
};

export const LiveGiftEngine: React.FC<LiveGiftEngineProps> = ({
  incomingEvents,
  onEventsConsumed,
  reducedEffects = false,
  pillsPositionClassName = 'left-3 bottom-[216px]',
}) => {
  const [pills, setPills] = useState<ActiveGiftPill[]>([]);
  const [particles, setParticles] = useState<FloatingParticle[]>([]);
  const [activeStage, setActiveStage] = useState<LiveGiftEventItem | null>(null);
  const [stageQueueSize, setStageQueueSize] = useState(0);

  const stageQueueRef = useRef<LiveGiftEventItem[]>([]);
  const stageTimerRef = useRef<number | null>(null);
  const activeStageRef = useRef<LiveGiftEventItem | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());

  // Clean up expired floating pills on a gentle interval
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setPills((prev) => {
        const next = prev.filter((p) => p.expiresAt > now);
        return next.length === prev.length ? prev : next;
      });
    }, 350);
    return () => window.clearInterval(id);
  }, []);

  // Cleanup stage timer on unmount
  useEffect(() => {
    return () => {
      if (stageTimerRef.current) window.clearTimeout(stageTimerRef.current);
    };
  }, []);

  const playNextStage = () => {
    if (stageTimerRef.current) {
      window.clearTimeout(stageTimerRef.current);
      stageTimerRef.current = null;
    }

    if (stageQueueRef.current.length === 0) {
      activeStageRef.current = null;
      setActiveStage(null);
      setStageQueueSize(0);
      return;
    }

    // Highest priority first, FIFO within equal priority
    stageQueueRef.current.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.createdAt - b.createdAt;
    });

    const next = stageQueueRef.current.shift()!;
    activeStageRef.current = next;
    setActiveStage(next);
    setStageQueueSize(stageQueueRef.current.length);

    const duration = Math.max(2200, Math.min(7200, next.durationMs || 3800));
    stageTimerRef.current = window.setTimeout(() => {
      playNextStage();
    }, duration);
  };

  useEffect(() => {
    if (!incomingEvents || incomingEvents.length === 0) return;

    const fresh: LiveGiftEventItem[] = [];
    for (const ev of incomingEvents) {
      const idKey = ev.eventId || ev.id || `${ev.comboKey}:${ev.createdAt}`;
      if (!ev.isLocalPreview && seenIdsRef.current.has(idKey)) continue;
      if (!ev.isLocalPreview) {
        seenIdsRef.current.add(idKey);
        if (seenIdsRef.current.size > 400) {
          const first = seenIdsRef.current.values().next().value;
          if (first) seenIdsRef.current.delete(first);
        }
      }
      fresh.push(ev);
    }

    onEventsConsumed();
    if (fresh.length === 0) return;

    const now = Date.now();

    for (const ev of fresh) {
      const senderName = ev.sender?.displayName || ev.sender?.username || 'Supporter';
      const senderUsername = ev.sender?.username || 'user';
      const pillLifetime = ev.animationStyle === 'basic' ? 4400 : 5800;

      // 1. Play synchronized gift audio (unless reducedEffects is muted separately by giftAudio)
      giftAudio.play({
        effectKey: ev.effectKey,
        animationStyle: ev.animationStyle,
        soundAssetUrl: ev.soundAssetUrl,
        priority: ev.priority,
        comboCount: ev.comboCount,
      });

      // 2. Update / stack TikTok-style lower-left translucent gift pill (max 3 visible)
      setPills((prev) => {
        const existingIdx = prev.findIndex((p) => p.comboKey === ev.comboKey);
        if (existingIdx >= 0) {
          const existing = prev[existingIdx];
          const updated: ActiveGiftPill = {
            ...existing,
            eventId: ev.eventId,
            comboCount: Math.max(ev.comboCount, existing.comboCount + ev.quantity),
            totalCoins: existing.totalCoins + ev.totalCoins,
            pulseKey: existing.pulseKey + 1,
            expiresAt: now + pillLifetime,
          };
          const clone = [...prev];
          clone[existingIdx] = updated;
          return clone;
        }
        const created: ActiveGiftPill = {
          comboKey: ev.comboKey || `${ev.senderId}:${ev.giftId}`,
          eventId: ev.eventId,
          senderName,
          senderUsername,
          senderAvatar: ev.sender?.avatarUrl || null,
          senderVerified: !!ev.sender?.verified,
          supporterRank: ev.supporterRank ?? null,
          giftName: ev.giftName,
          giftIcon: ev.giftIcon,
          thumbnailUrl: ev.thumbnailUrl || null,
          rarity: ev.rarity || 'common',
          comboCount: Math.max(ev.comboCount || 1, ev.quantity || 1),
          totalCoins: ev.totalCoins || 0,
          pulseKey: 1,
          expiresAt: now + pillLifetime,
          isLocalPreview: ev.isLocalPreview,
        };
        const next = [...prev, created];
        return next.slice(-3);
      });

      // 3. Lightweight drifting micro-particles for basic gifts (or when reducedEffects is off)
      if (!reducedEffects && ev.animationStyle === 'basic') {
        const burstCount = Math.min(5, Math.max(2, Math.ceil((ev.quantity || 1) / 3)));
        const spawned: FloatingParticle[] = Array.from({ length: burstCount }, (_, i) => ({
          id: `${ev.eventId}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          icon: ev.giftIcon || '🌹',
          leftPct: 12 + Math.random() * 26,
          driftX: Math.round((Math.random() - 0.5) * 44),
          driftX2: Math.round((Math.random() - 0.5) * 68),
          sizePx: 22 + Math.round(Math.random() * 14),
        }));
        setParticles((prev) => [...prev.slice(-14), ...spawned]);
        window.setTimeout(() => {
          const ids = new Set(spawned.map((s) => s.id));
          setParticles((prev) => prev.filter((p) => !ids.has(p.id)));
        }, 2150);
      }

      // 4. Priority queue for Premium / Super / Cosmic cinematic stage effects
      const wantsStage =
        !reducedEffects &&
        (ev.animationStyle === 'premium' ||
          ev.animationStyle === 'super' ||
          ev.animationStyle === 'cosmic' ||
          ev.displayStyle === 'fullscreen' ||
          ev.displayStyle === 'banner');

      if (wantsStage) {
        // Keep queue bounded so spam never creates infinite lag
        if (stageQueueRef.current.length >= 12) {
          stageQueueRef.current.sort((a, b) => b.priority - a.priority);
          stageQueueRef.current = stageQueueRef.current.slice(0, 11);
        }
        stageQueueRef.current.push(ev);
        if (!activeStageRef.current) {
          playNextStage();
        } else if (ev.isLocalPreview || ev.priority >= activeStageRef.current.priority + 35) {
          // Local previews or Mythic/Cosmic gifts smoothly take the stage immediately
          playNextStage();
        } else {
          setStageQueueSize(stageQueueRef.current.length);
        }
      }
    }
  }, [incomingEvents, onEventsConsumed, reducedEffects]);

  const isCosmicStage =
    activeStage &&
    (activeStage.animationStyle === 'cosmic' ||
      activeStage.effectKey?.includes('universe') ||
      activeStage.effectKey?.includes('galaxy') ||
      activeStage.effectKey?.includes('planet'));

  return (
    <div className="absolute inset-0 pointer-events-none z-20 overflow-hidden select-none">
      {/* Layer 1: Full-screen / Center-Stage Cinematic Effect (Premium, Super, Cosmic) */}
      {activeStage && (
        <div
          key={`${activeStage.eventId}_${activeStage.createdAt}`}
          className="absolute inset-0 flex flex-col items-center justify-center"
        >
          {isCosmicStage && (
            <CosmicCanvasScene effectKey={activeStage.effectKey || 'universe'} active />
          )}

          {!isCosmicStage && activeStage.displayStyle === 'fullscreen' && (
            <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/25 to-black/55 backdrop-blur-[1.5px]" />
          )}

          <div
            className="relative z-10 flex flex-col items-center justify-center animate-gift-stage-enter px-4"
            style={
              {
                '--stage-duration': `${Math.max(2200, Math.min(7200, activeStage.durationMs || 3800))}ms`,
              } as React.CSSProperties
            }
          >
            <ShowcaseStageVisual event={activeStage} />

            {/* Luminous Cinematic Sender & Gift Nameplate */}
            <div className="mt-2 px-4 py-2 rounded-2xl bg-black/75 border border-amber-300/50 backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.75)] flex items-center gap-2.5 max-w-[320px]">
              <div className="w-9 h-9 rounded-full overflow-hidden border-2 border-amber-300 bg-zinc-800 shrink-0 flex items-center justify-center text-xs font-bold text-white">
                {activeStage.sender?.avatarUrl ? (
                  <img
                    src={activeStage.sender.avatarUrl}
                    alt={activeStage.sender.username}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (activeStage.sender?.displayName || 'U').slice(0, 1).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-extrabold text-white truncate">
                    {activeStage.sender?.displayName || activeStage.sender?.username || 'Supporter'}
                  </p>
                  {activeStage.isLocalPreview && (
                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-cyan-500/30 text-cyan-200 border border-cyan-400/40">
                      Preview
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-amber-200 font-semibold truncate">
                  sent {activeStage.giftName}
                  {activeStage.quantity > 1 ? ` ×${activeStage.quantity}` : ''} ·{' '}
                  {activeStage.totalCoins.toLocaleString()} coins
                </p>
              </div>
              <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
            </div>

            {stageQueueSize > 0 && (
              <div className="mt-1.5 text-[10px] font-semibold text-white/75 bg-black/50 px-2.5 py-0.5 rounded-full">
                +{stageQueueSize} more epic gift{stageQueueSize > 1 ? 's' : ''} queued
              </div>
            )}
          </div>
        </div>
      )}

      {/* Layer 2: Floating Basic Gift Micro-Particles */}
      {particles.map((pt) => (
        <span
          key={pt.id}
          className="absolute bottom-[225px] animate-gift-float-up"
          style={
            {
              left: `${pt.leftPct}%`,
              fontSize: `${pt.sizePx}px`,
              '--gift-drift-x': `${pt.driftX}px`,
              '--gift-drift-x2': `${pt.driftX2}px`,
            } as React.CSSProperties
          }
        >
          {pt.icon}
        </span>
      ))}

      {/* Layer 3: TikTok-Style Stacked Lower-Left Floating Gift Notification Pills */}
      {pills.length > 0 && (
        <div
          className={`absolute ${pillsPositionClassName} z-30 flex flex-col gap-2 max-w-[85vw] sm:max-w-[330px]`}
        >
          {pills.map((pill) => (
            <div
              key={pill.comboKey}
              className="flex items-center gap-2 animate-gift-pop"
            >
              {/* Dark Translucent Rounded Gift Pill matching the reference LIVE UI */}
              <div
                className={`relative flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-gradient-to-r ${
                  RARITY_PILL_RING[pill.rarity]
                } backdrop-blur-md border shadow-[0_6px_20px_rgba(0,0,0,0.45)] min-w-[186px] max-w-[245px]`}
              >
                {/* Sender Avatar */}
                <div className="relative w-9 h-9 rounded-full overflow-hidden border border-white/35 bg-zinc-800 shrink-0 flex items-center justify-center text-xs font-bold text-white">
                  {pill.senderAvatar ? (
                    <img
                      src={pill.senderAvatar}
                      alt={pill.senderUsername}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    pill.senderName.slice(0, 1).toUpperCase()
                  )}
                  {pill.supporterRank && pill.supporterRank <= 3 && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-amber-400 text-black text-[9px] font-black flex items-center justify-center border border-black/50">
                      {pill.supporterRank}
                    </span>
                  )}
                </div>

                {/* Username & Sent Gift text */}
                <div className="min-w-0 flex-1 pr-1">
                  <div className="flex items-center gap-1">
                    <span className="text-[13px] font-bold text-white truncate leading-tight">
                      {pill.senderName}
                    </span>
                    {pill.isLocalPreview && (
                      <span className="text-[8px] font-bold uppercase px-1 rounded bg-cyan-400/30 text-cyan-200">
                        Preview
                      </span>
                    )}
                  </div>
                  <p className={`text-[11px] truncate leading-tight ${RARITY_TEXT_BADGE[pill.rarity]}`}>
                    sent {pill.giftName}
                  </p>
                </div>

                {/* Gift Artwork popping slightly above the right edge of the pill */}
                <div className="-my-2 -mr-1 shrink-0 transform scale-105">
                  <GiftArtwork
                    thumbnailUrl={pill.thumbnailUrl}
                    icon={pill.giftIcon}
                    alt={pill.giftName}
                    className="w-11 h-11 text-[38px] leading-none"
                  />
                </div>
              </div>

              {/* Bold Italic White Animated Combo Multiplier (x1, x22, x28) */}
              <div
                key={`${pill.comboKey}_${pill.pulseKey}`}
                className="flex flex-col items-start animate-gift-combo-pop shrink-0"
              >
                <div className="flex items-baseline leading-none">
                  <span className="text-[17px] font-black italic text-white/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] mr-0.5">
                    x
                  </span>
                  <span
                    className={`font-black italic tracking-tight drop-shadow-[0_3px_8px_rgba(0,0,0,0.92)] ${
                      pill.comboCount >= 20
                        ? 'text-[30px] text-amber-300'
                        : pill.comboCount >= 5
                        ? 'text-[27px] text-white'
                        : 'text-[25px] text-white'
                    }`}
                  >
                    {pill.comboCount}
                  </span>
                </div>
                {pill.totalCoins >= 50 && (
                  <span className="text-[10px] font-bold text-amber-300/95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)] -mt-0.5">
                    🪙 {pill.totalCoins.toLocaleString()}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Compact reusable audio toggle button for LIVE controls / Gift Shop header */
export const GiftSoundControlButton: React.FC<{
  muted: boolean;
  onToggle: () => void;
}> = ({ muted, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    title={muted ? 'Unmute gift sounds' : 'Mute gift sounds'}
    className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
  >
    {muted ? <VolumeX className="w-4 h-4 text-zinc-400" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
  </button>
);
