import './polyfills';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { SystemAutoRecoveryBoundary } from './components/SystemAutoRecoveryGuardian';
import './index.css';

// Lightweight, deduplicated, rate-limited browser runtime error reporter for 7-AI autonomous monitoring
(() => {
  if (typeof window === 'undefined') return;
  let sentCount = 0;
  let windowStart = Date.now();
  const seen = new Set<string>();

  const reportClientError = (code: string, message: string, source?: string) => {
    const clean = String(message || '').trim().slice(0, 200);
    if (!clean || clean.length < 4) return;
    const lower = clean.toLowerCase();
    if (
      lower.includes('resizeobserver') ||
      lower.includes('websocket') ||
      lower.includes('hmr') ||
      lower.includes('script error.')
    ) {
      return;
    }
    const now = Date.now();
    if (now - windowStart > 60_000) {
      windowStart = now;
      sentCount = 0;
      seen.clear();
    }
    if (sentCount >= 3) return;
    const key = `${code}:${clean}`;
    if (seen.has(key)) return;
    seen.add(key);
    sentCount += 1;

    try {
      void fetch('/api/system/report-client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          message: clean,
          route: window.location.pathname || '/ui',
          source: source ? String(source).slice(0, 80) : undefined,
        }),
        keepalive: true,
      }).catch(() => {
        // Ignore network errors inside error reporter
      });
    } catch {
      // Ignore reporter errors
    }
  };

  window.addEventListener('error', (event) => {
    const msg = event.message || (event.error instanceof Error ? event.error.message : '');
    const src = event.filename ? `${event.filename.split('/').pop()}:${event.lineno || 0}` : undefined;
    reportClientError('UI_RUNTIME_ERROR', msg, src);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || '');
    reportClientError('UI_UNHANDLED_REJECTION', msg);
  });
})();

createRoot(document.getElementById('root')!).render(
  <SystemAutoRecoveryBoundary>
    <App />
  </SystemAutoRecoveryBoundary>
);
