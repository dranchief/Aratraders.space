import {
  ArrowUpRight,
  BookOpen,
  Crown,
  ExternalLink,
  Flame,
  Gift,
  Globe,
  Rocket,
  Send,
  Shield,
  Sparkles,
  Star,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  sanitizeSafeExternalUrl,
  type LiveCustomButton,
  type LiveCustomPage,
  type LiveCustomPageSection,
  type LiveUiIconId,
  type LiveUiToneId,
} from '../lib/firebase';
import type { MainTab } from '../types/wallet';

const ICON_MAP: Record<LiveUiIconId, LucideIcon> = {
  sparkles: Sparkles,
  crown: Crown,
  flame: Flame,
  shield: Shield,
  gift: Gift,
  globe: Globe,
  zap: Zap,
  star: Star,
  book: BookOpen,
  rocket: Rocket,
  send: Send,
  external: ExternalLink,
};

export function resolveLiveUiIcon(iconId?: LiveUiIconId): LucideIcon {
  if (!iconId) return Sparkles;
  return ICON_MAP[iconId] || Sparkles;
}

const VALID_MAIN_TABS = new Set<MainTab>([
  'home',
  'trending',
  'swap',
  'cards',
  'casino',
  'settings',
]);

export interface LiveUiActionHandlers {
  onNavigateTab: (tab: MainTab) => void;
  onOpenCustomPage: (pageId: string) => void;
  onOpenReceive: () => void;
  onOpenSettings: () => void;
  onToast: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

export function triggerLiveUiAction(
  actionType: LiveCustomButton['actionType'],
  actionTarget: string,
  fallbackLabel: string,
  handlers: LiveUiActionHandlers
) {
  const target = (actionTarget || '').trim();
  if (actionType === 'navigate_tab') {
    const cleanTab = target.toLowerCase() as MainTab;
    if (VALID_MAIN_TABS.has(cleanTab)) {
      handlers.onNavigateTab(cleanTab);
      return;
    }
    handlers.onNavigateTab('home');
    return;
  }
  if (actionType === 'open_custom_page') {
    if (target) {
      handlers.onOpenCustomPage(target);
    }
    return;
  }
  if (actionType === 'open_receive') {
    handlers.onOpenReceive();
    return;
  }
  if (actionType === 'open_settings') {
    handlers.onOpenSettings();
    return;
  }
  if (actionType === 'toast') {
    handlers.onToast(target || fallbackLabel, 'info');
  }
}

function triggerSectionCta(
  ctaAction: NonNullable<LiveCustomPageSection['ctaAction']>,
  ctaTarget: string,
  fallbackLabel: string,
  handlers: LiveUiActionHandlers
) {
  if (ctaAction === 'receive') {
    handlers.onOpenReceive();
    return;
  }
  if (ctaAction === 'settings') {
    handlers.onOpenSettings();
    return;
  }
  if (VALID_MAIN_TABS.has(ctaAction as MainTab)) {
    handlers.onNavigateTab(ctaAction as MainTab);
    return;
  }
  handlers.onToast(ctaTarget || fallbackLabel, 'info');
}

function getToneButtonClasses(tone: LiveUiToneId): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400/40 shadow-[0_8px_22px_-8px_rgba(16,185,129,0.5)]';
    case 'violet':
      return 'bg-violet-600 hover:bg-violet-500 text-white border-violet-400/40 shadow-[0_8px_22px_-8px_rgba(124,58,237,0.5)]';
    case 'sky':
      return 'bg-sky-600 hover:bg-sky-500 text-white border-sky-400/40 shadow-[0_8px_22px_-8px_rgba(14,165,233,0.48)]';
    case 'rose':
      return 'bg-rose-600 hover:bg-rose-500 text-white border-rose-400/40 shadow-[0_8px_22px_-8px_rgba(244,63,94,0.48)]';
    case 'gold':
    default:
      return 'royal-gold-cta border-amber-300/40';
  }
}

function getToneAccentClasses(tone: LiveUiToneId): string {
  switch (tone) {
    case 'emerald':
      return 'border-emerald-500/25 dark:border-emerald-400/25';
    case 'violet':
      return 'border-violet-500/25 dark:border-violet-400/25';
    case 'sky':
      return 'border-sky-500/25 dark:border-sky-400/25';
    case 'rose':
      return 'border-rose-500/25 dark:border-rose-400/25';
    case 'gold':
    default:
      return 'border-amber-600/20 dark:border-amber-400/25';
  }
}

function getToneIconBg(tone: LiveUiToneId): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300';
    case 'violet':
      return 'bg-violet-500/12 text-violet-600 dark:text-violet-300';
    case 'sky':
      return 'bg-sky-500/12 text-sky-600 dark:text-sky-300';
    case 'rose':
      return 'bg-rose-500/12 text-rose-600 dark:text-rose-300';
    case 'gold':
    default:
      return 'bg-amber-500/14 text-amber-700 dark:text-amber-300';
  }
}

function getAnimationClass(anim: LiveCustomButton['animation']): string {
  switch (anim) {
    case 'shimmer':
      return 'sw-anim-shimmer';
    case 'glow':
      return 'sw-anim-glow';
    case 'float':
      return 'sw-anim-float';
    case 'pulse':
      return 'sw-anim-pulse';
    default:
      return '';
  }
}

interface LiveCustomButtonBarProps {
  buttons: LiveCustomButton[];
  placements: Array<'banner_bar' | 'home' | 'cards' | 'header'>;
  handlers: LiveUiActionHandlers;
  compact?: boolean;
}

export function LiveCustomButtonBar({
  buttons,
  placements,
  handlers,
  compact = false,
}: LiveCustomButtonBarProps) {
  const allowed = new Set(placements);
  const visible = (buttons || []).filter((btn) => allowed.has(btn.placement));
  if (visible.length === 0) return null;

  return (
    <div
      className={
        compact
          ? 'flex flex-wrap items-center gap-2'
          : 'px-4 sm:px-6 lg:px-8 py-2.5 border-b border-amber-900/10 dark:border-amber-400/12 bg-white/65 dark:bg-[#0D0A17]/70 backdrop-blur-md flex flex-wrap items-center gap-2.5'
      }
    >
      {visible.map((btn) => {
        const Icon = resolveLiveUiIcon(btn.icon);
        const cls = `relative overflow-hidden inline-flex items-center gap-2 rounded-xl border font-semibold transition-all whitespace-nowrap ${
          compact ? 'h-9 px-3.5 text-xs' : 'min-h-[38px] px-4 py-2 text-xs'
        } ${getToneButtonClasses(btn.tone)} ${getAnimationClass(btn.animation)}`;

        if (btn.actionType === 'open_url') {
          const safeUrl = sanitizeSafeExternalUrl(btn.target);
          if (!safeUrl) return null;
          return (
            <a
              key={btn.id}
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cls}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{btn.label}</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-80 shrink-0" />
            </a>
          );
        }

        return (
          <button
            key={btn.id}
            type="button"
            onClick={() => triggerLiveUiAction(btn.actionType, btn.target, btn.label, handlers)}
            className={cls}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{btn.label}</span>
          </button>
        );
      })}
    </div>
  );
}

interface DynamicCustomPageViewProps {
  page: LiveCustomPage;
  brandName: string;
  handlers: LiveUiActionHandlers;
}

export function DynamicCustomPageView({
  page,
  brandName,
  handlers,
}: DynamicCustomPageViewProps) {
  const PageIcon = resolveLiveUiIcon(page.icon);

  return (
    <div className="sw-page-enter space-y-6">
      {/* Page Hero Header — Single-Elevation Hairline Architecture */}
      <section
        className={`relative overflow-hidden rounded-2xl bg-white dark:bg-[#110E1D] border p-6 sm:p-8 royal-aura-card sw-shimmer-surface ${getToneAccentClasses(page.accentTone)}`}
      >
        <div className="space-y-2.5 max-w-3xl">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${getToneIconBg(page.accentTone)}`}
            >
              <PageIcon className="w-5 h-5" />
            </div>
            <span className="text-xs font-semibold uppercase tracking-[0.14em] text-amber-800/75 dark:text-amber-300/80">
              {brandName}
            </span>
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#18122B] dark:text-[#FAF5E8]">
            {page.title}
          </h1>

          {page.subtitle && (
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              {page.subtitle}
            </p>
          )}
        </div>
      </section>

      {/* Dynamic Content Sections Grid */}
      {page.sections && page.sections.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {page.sections.map((section, idx) => {
            const safeUrl =
              section.ctaAction === 'url' ? sanitizeSafeExternalUrl(section.ctaTarget || '') : '';
            return (
              <article
                key={`${page.id}-sec-${idx}`}
                className="rounded-2xl bg-white dark:bg-[#110E1D] border border-amber-900/10 dark:border-amber-400/14 p-5 sm:p-6 flex flex-col justify-between gap-4 sw-shimmer-surface transition-colors hover:border-amber-500/35"
              >
                <div className="space-y-2.5">
                  {section.metric && (
                    <div className="pb-2 border-b border-amber-900/8 dark:border-white/8">
                      <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#18122B] dark:text-amber-200">
                        {section.metric}
                      </div>
                    </div>
                  )}

                  <h2 className="text-base font-bold text-[#18122B] dark:text-[#FAF5E8]">
                    {section.title}
                  </h2>

                  {section.body && (
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                      {section.body}
                    </p>
                  )}
                </div>

                {section.ctaLabel && section.ctaAction && (
                  <div className="pt-2">
                    {section.ctaAction === 'url' ? (
                      safeUrl ? (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`min-h-[38px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-all ${getToneButtonClasses(page.accentTone)}`}
                        >
                          <span>{section.ctaLabel}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                        </a>
                      ) : null
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          triggerSectionCta(
                            section.ctaAction!,
                            section.ctaTarget || '',
                            section.ctaLabel || section.title,
                            handlers
                          )
                        }
                        className={`min-h-[38px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-all ${getToneButtonClasses(page.accentTone)}`}
                      >
                        <span>{section.ctaLabel}</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
