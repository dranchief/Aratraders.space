import { useEffect, useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function PWAInstallButton({
  variant = 'sidebar',
  onNotify,
}: {
  variant?: 'sidebar' | 'settings';
  onNotify?: (msg: string) => void;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) onNotify?.('ARATRADERS app installed on your device!');
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'settings' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full min-h-[54px] px-4 flex items-center justify-between gap-3 hover:bg-[var(--surface-1)] text-left transition-colors"
        >
          <span className="flex items-center gap-3.5 text-[15px] text-[var(--text-primary)]">
            <Smartphone className="w-5 h-5 text-[#fe2c55] shrink-0" />
            <span>Install ARATRADERS App</span>
          </span>
          <span className="px-2.5 py-1 rounded-full bg-[#fe2c55] text-white text-[11px] font-bold">
            {isInstallable ? 'Install' : 'Guide'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full h-10 px-3 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] flex items-center justify-between text-xs font-semibold text-[var(--text-primary)] transition-colors"
        >
          <span className="inline-flex items-center gap-2">
            <Download className="w-4 h-4 text-[#fe2c55]" />
            Install App
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">PWA</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] text-[var(--text-primary)] border border-[var(--border-subtle)] p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Install ARATRADERS</h3>
              <button type="button" onClick={() => setShowGuide(false)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            {isIOS ? (
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
                <br />
                3. Tap <strong>Add</strong> to launch ARATRADERS full-screen.
              </p>
            ) : (
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Open your browser menu (<strong>⋮</strong>) and tap{' '}
                <strong>Install app</strong> or <strong>Add to Home screen</strong> to get the
                full-screen ARATRADERS mobile experience.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full h-10 rounded-full bg-[#fe2c55] text-white text-sm font-semibold"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[75] flex items-center gap-2 rounded-full bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      Offline — Reconnecting when network returns
    </div>
  );
}
