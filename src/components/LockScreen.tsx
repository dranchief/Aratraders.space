import { useState } from 'react';
import { Delete, ShieldCheck } from 'lucide-react';
import { useWallet } from '../context/WalletContext';

export function LockScreen() {
  const { isLocked, unlockWithPin } = useWallet();
  const [entered, setEntered] = useState('');
  const [error, setError] = useState(false);

  if (!isLocked) return null;

  const pushDigit = (d: string) => {
    if (entered.length >= 6) return;
    const next = entered + d;
    setEntered(next);
    setError(false);
    if (next.length === 6) {
      const ok = unlockWithPin(next);
      if (!ok) {
        setError(true);
        setTimeout(() => setEntered(''), 400);
      } else {
        setEntered('');
      }
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-[#FAF8F4] dark:bg-[#06050B] flex flex-col items-center justify-center p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden dark:block"
        style={{
          background:
            'radial-gradient(460px circle at 50% 34%, rgba(212, 175, 55, 0.16), transparent 68%), radial-gradient(520px circle at 50% 60%, rgba(124, 58, 237, 0.12), transparent 70%)',
        }}
      />

      <div className="relative z-10 w-full max-w-xs flex flex-col items-center space-y-6">
        <div className="w-20 h-20 rounded-2xl overflow-hidden royal-aura-card border border-amber-400/35 bg-[#0D0B17]">
          <img
            src="/src/assets/images/sovereign_crown_emblem_1796739799265.jpg"
            alt="Aurelia Vault Crown Crest"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="text-center">
          <h2 className="font-display text-2xl font-bold royal-text-gold">Enter Vault Passcode</h2>
          <p className="text-xs text-slate-500 dark:text-amber-100/65 mt-1">
            {error ? 'Incorrect 6-digit passcode. Try again.' : 'Zero-bypass cryptographic PIN verification'}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span
              key={i}
              className={`w-3.5 h-3.5 rounded-full transition-all ${
                error
                  ? 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.65)]'
                  : i < entered.length
                  ? 'bg-amber-500 dark:bg-amber-300 shadow-[0_0_12px_rgba(244,211,110,0.75)]'
                  : 'bg-slate-200 dark:bg-white/15'
              }`}
            />
          ))}
        </div>

        <div className="grid grid-cols-3 gap-3 w-full pt-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              onClick={() => pushDigit(digit)}
              className="h-14 rounded-2xl bg-white dark:bg-[#110E1D] border border-amber-900/15 dark:border-amber-400/20 text-lg font-bold text-[#18122B] dark:text-amber-100 hover:border-amber-500/60 dark:hover:shadow-[0_0_20px_-6px_rgba(212,175,55,0.45)] active:scale-95 transition-all tabular-nums"
            >
              {digit}
            </button>
          ))}
          <div className="h-14 rounded-2xl flex items-center justify-center text-amber-600 dark:text-amber-300">
            <ShieldCheck className="w-5 h-5 opacity-75" />
          </div>
          <button
            onClick={() => pushDigit('0')}
            className="h-14 rounded-2xl bg-white dark:bg-[#110E1D] border border-amber-900/15 dark:border-amber-400/20 text-lg font-bold text-[#18122B] dark:text-amber-100 hover:border-amber-500/60 dark:hover:shadow-[0_0_20px_-6px_rgba(212,175,55,0.45)] active:scale-95 transition-all tabular-nums"
          >
            0
          </button>
          <button
            onClick={() => setEntered((e) => e.slice(0, -1))}
            aria-label="Delete digit"
            className="h-14 rounded-2xl flex items-center justify-center text-slate-500 hover:text-[#18122B] dark:hover:text-amber-200"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
