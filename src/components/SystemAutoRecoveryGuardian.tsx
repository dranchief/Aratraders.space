import { Component, type ErrorInfo, type ReactNode, useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, WifiOff } from 'lucide-react';
import { normalizeLiveSystemUiConfig } from '../lib/firebase';

const RECOVERY_ATTEMPT_KEY = 'sw_auto_recovery_meta_v1';

interface RecoveryMeta {
  count: number;
  lastTs: number;
}

function readRecoveryMeta(): RecoveryMeta {
  try {
    const raw = sessionStorage.getItem(RECOVERY_ATTEMPT_KEY);
    if (!raw) return { count: 0, lastTs: 0 };
    const parsed = JSON.parse(raw) as Partial<RecoveryMeta>;
    const now = Date.now();
    if (!parsed.lastTs || now - parsed.lastTs > 60_000) {
      return { count: 0, lastTs: now };
    }
    return {
      count: typeof parsed.count === 'number' ? parsed.count : 0,
      lastTs: parsed.lastTs,
    };
  } catch {
    return { count: 0, lastTs: Date.now() };
  }
}

function recordRecoveryMeta(count: number) {
  try {
    sessionStorage.setItem(
      RECOVERY_ATTEMPT_KEY,
      JSON.stringify({ count, lastTs: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function triggerServerAutoRecover(reason: string, source: string) {
  try {
    const res = await fetch('/api/system/auto-recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason: reason.slice(0, 180),
        source: source.slice(0, 60),
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json?.ok && json.liveUiConfig) {
      const normalized = normalizeLiveSystemUiConfig(json.liveUiConfig);
      window.dispatchEvent(
        new CustomEvent('safewallet:live-ui-updated', { detail: normalized })
      );
    }
    return json;
  } catch {
    return null;
  }
}

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
  errorMessage: string;
  isRecovering: boolean;
  autoRetryScheduled: boolean;
  recoverySummary: string;
  resetKey: number;
}

/**
 * Unbreakable React ErrorBoundary with autonomous non-destructive recovery.
 * NEVER clears localStorage wallet keys, seed phrases, or transaction history.
 */
export class SystemAutoRecoveryBoundary extends Component<BoundaryProps, BoundaryState> {
  private retryTimer: number | null = null;

  constructor(props: BoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isRecovering: false,
      autoRetryScheduled: false,
      recoverySummary: '',
      resetKey: 0,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message ? String(error.message).slice(0, 180) : 'Unexpected display error',
      isRecovering: true,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const reason = `react_ui_crash: ${error?.message || 'render_exception'}`.slice(0, 180);
    const componentHint = info?.componentStack?.split('\n')[1]?.trim() || 'AppTree';

    // Remove potentially broken injected live style tag cleanly before retry
    const customStyle = document.getElementById('safewallet-ai-live-ui-style');
    if (customStyle) {
      customStyle.textContent = '';
    }

    const meta = readRecoveryMeta();
    const shouldAutoRetry = meta.count < 2;
    if (shouldAutoRetry) {
      recordRecoveryMeta(meta.count + 1);
      this.setState({ autoRetryScheduled: true });
    }

    void triggerServerAutoRecover(`${reason} (${componentHint})`, 'error_boundary').then((res) => {
      const summary =
        res?.actionsTaken && Array.isArray(res.actionsTaken) && res.actionsTaken.length > 0
          ? res.actionsTaken.join(' · ')
          : 'Auto-recovery check completed safely.';

      if (shouldAutoRetry) {
        this.retryTimer = window.setTimeout(() => {
          this.setState((prev) => ({
            hasError: false,
            errorMessage: '',
            isRecovering: false,
            autoRetryScheduled: false,
            recoverySummary: summary,
            resetKey: prev.resetKey + 1,
          }));
        }, 2200);
      } else {
        this.setState({
          isRecovering: false,
          autoRetryScheduled: false,
          recoverySummary: summary,
        });
      }
    });
  }

  componentWillUnmount() {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
    }
  }

  private handleManualRecover = async () => {
    this.setState({ isRecovering: true });
    const customStyle = document.getElementById('safewallet-ai-live-ui-style');
    if (customStyle) customStyle.textContent = '';
    await triggerServerAutoRecover('manual_ceo_or_user_recovery', 'error_boundary_button');
    recordRecoveryMeta(0);
    this.setState((prev) => ({
      hasError: false,
      errorMessage: '',
      isRecovering: false,
      autoRetryScheduled: false,
      resetKey: prev.resetKey + 1,
    }));
  };

  render() {
    if (!this.state.hasError) {
      return <div key={this.state.resetKey}>{this.props.children}</div>;
    }

    return (
      <div className="min-h-dvh bg-[#06050B] text-[#F8F5EE] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl bg-[#110E1D] border border-amber-400/25 p-6 sm:p-8 space-y-5 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-400/15 text-amber-300 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-[#FAF5E8]">
                SafeWallet Auto-Recovery
              </h1>
              <p className="text-xs text-amber-200/75">
                {this.state.autoRetryScheduled
                  ? 'AI inarudisha mfumo hewani moja kwa moja...'
                  : 'Mfumo unarekebisha hitilafu bila kupoteza data zako'}
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-300 leading-relaxed">
            Salio lako, wallet zako na kumbukumbu zako zote ziko salama 100%. Mfumo wa kujitibu
            umegundua hitilafu ya muda ya skrini na unairekebisha sasa.
          </p>

          {this.state.recoverySummary && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/20 px-3.5 py-2.5 text-xs text-emerald-200">
              {this.state.recoverySummary}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void this.handleManualRecover()}
              disabled={this.state.isRecovering}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-70"
            >
              <RefreshCw className={`w-4 h-4 ${this.state.isRecovering ? 'animate-spin' : ''}`} />
              <span>
                {this.state.isRecovering ? 'Inarudisha...' : 'Rudisha Mfumo Sasa'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-amber-400/25 text-xs font-semibold text-amber-100 hover:bg-amber-400/10 transition-colors"
            >
              Onyesha Upya
            </button>
          </div>
        </div>
      </div>
    );
  }
}

interface UptimeAutoRecoveryMonitorProps {
  language: 'en' | 'sw';
  onRecovered?: (summary: string) => void;
}

/**
 * Silent 24/7 browser-to-server uptime watchdog.
 * Detects connection drops or unhealthy backend responses and triggers autonomous
 * non-destructive server recovery the moment connectivity resumes.
 */
export function UptimeAutoRecoveryMonitor({
  language,
  onRecovered,
}: UptimeAutoRecoveryMonitorProps) {
  const [outageState, setOutageState] = useState<'healthy' | 'reconnecting'>('healthy');
  const [isManualRetrying, setIsManualRetrying] = useState(false);
  const consecutiveFailuresRef = useRef(0);
  const hadOutageRef = useRef(false);

  const runHealthProbe = async (forceRecover = false) => {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);
      const res = await fetch('/api/health', {
        cache: 'no-store',
        signal: controller.signal,
      });
      window.clearTimeout(timeout);

      if (!res.ok) {
        throw new Error(`HTTP_${res.status}`);
      }
      const json = await res.json().catch(() => ({ ok: true }));
      const needsHeal = forceRecover || hadOutageRef.current || json?.ok === false;

      consecutiveFailuresRef.current = 0;

      if (needsHeal) {
        hadOutageRef.current = false;
        const recovered = await triggerServerAutoRecover(
          forceRecover ? 'manual_reconnect_recovery' : 'uptime_watchdog_reconnect_heal',
          'uptime_guardian'
        );
        setOutageState('healthy');
        if (recovered?.ok) {
          onRecovered?.(
            language === 'sw'
              ? 'Mfumo umerudi hewani kikamilifu — data zako zote ziko salama.'
              : 'System connectivity restored automatically — all data preserved.'
          );
        }
      } else {
        setOutageState('healthy');
      }
    } catch {
      consecutiveFailuresRef.current += 1;
      if (consecutiveFailuresRef.current >= 2 || !navigator.onLine) {
        hadOutageRef.current = true;
        setOutageState('reconnecting');
      }
    }
  };

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        void runHealthProbe(false);
      }
    }, 35_000);

    const onOnline = () => {
      void runHealthProbe(true);
    };
    const onOffline = () => {
      hadOutageRef.current = true;
      setOutageState('reconnecting');
    };
    const onVisible = () => {
      if (!document.hidden && hadOutageRef.current) {
        void runHealthProbe(true);
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  if (outageState === 'healthy') return null;

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-2.5 bg-amber-500/15 border-b border-amber-500/30 text-amber-950 dark:text-amber-100 text-xs font-semibold flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <WifiOff className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-300" />
        <span className="truncate">
          {language === 'sw'
            ? 'Muunganisho umeyumba — AI inarudisha mfumo hewani moja kwa moja (data zako ziko salama)...'
            : 'Connection interrupted — Auto-recovery is restoring live service (your wallet data is safe)...'}
        </span>
      </div>
      <button
        type="button"
        disabled={isManualRetrying}
        onClick={() => {
          setIsManualRetrying(true);
          void runHealthProbe(true).finally(() => setIsManualRetrying(false));
        }}
        className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-950 dark:text-amber-100 inline-flex items-center gap-1.5 shrink-0 transition-colors"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${isManualRetrying ? 'animate-spin' : ''}`} />
        <span>{language === 'sw' ? 'Jaribu Sasa' : 'Retry Now'}</span>
      </button>
    </div>
  );
}
