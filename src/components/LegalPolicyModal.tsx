import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, RefreshCw, Scale, ShieldCheck, X } from 'lucide-react';
import { useWallet } from '../context/WalletContext';

interface LiveLegalPolicyPayload {
  version: string;
  effectiveDate: string;
  title: string;
  summary: string;
  privacyPolicy: string;
  termsOfService: string;
  updatedBy: string;
  changeNote: string;
  updatedAt: number;
  history: Array<{
    version: string;
    changeNote: string;
    updatedBy: string;
    updatedAt: number;
  }>;
}

export function LegalPolicyModal({ onClose }: { onClose: () => void }) {
  const { language } = useWallet();
  const isSw = language === 'sw';
  const [policy, setPolicy] = useState<LiveLegalPolicyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeDoc, setActiveDoc] = useState<'privacy' | 'terms' | 'history'>('privacy');

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch('/api/legal/policy')
      .then((r) => r.json())
      .then((json: { ok?: boolean; policy?: LiveLegalPolicyPayload }) => {
        if (active && json.ok && json.policy) {
          setPolicy(json.policy);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const modalContent = (
    <div className="fixed inset-0 z-[9999] bg-[#040308]/90 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-3xl h-[100dvh] sm:h-[88dvh] royal-aura-card bg-[#FAF8F4] dark:bg-[#0B0914] rounded-none sm:rounded-3xl border-0 sm:border border-amber-900/15 dark:border-amber-400/25 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <Scale className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#18122B] dark:text-[#F8F5EE] truncate">
                {policy?.title || (isSw ? 'Sera ya Faragha & Masharti ya SafeWallet' : 'SafeWallet Privacy Policy & Terms')}
              </h2>
              <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] font-mono">
                {policy ? `v${policy.version} · Effective ${policy.effectiveDate}` : isSw ? 'Inapakia toleo halisi...' : 'Loading live version...'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10 hover:text-amber-600 dark:hover:text-amber-300 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Doc Switcher */}
        <div className="px-4 sm:px-6 py-2.5 border-b border-amber-900/10 dark:border-white/8 flex items-center gap-2 shrink-0 bg-white/60 dark:bg-[#0F0C1B]/80">
          {(
            [
              { id: 'privacy', label: isSw ? 'Privacy Policy' : 'Privacy Policy', icon: ShieldCheck },
              { id: 'terms', label: isSw ? 'Terms of Service' : 'Terms of Service', icon: FileText },
              { id: 'history', label: isSw ? 'Historia ya Mabadiliko' : 'Revision History', icon: RefreshCw },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeDoc === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveDoc(t.id)}
                className={`h-8 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400 dark:text-[#120D05]'
                    : 'text-[#6B5F7A] dark:text-[#A99EBE] hover:bg-amber-500/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 pb-16 space-y-4">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {isSw ? 'Inapakia sera halisi ya SafeWallet...' : 'Loading live SafeWallet legal policy...'}
            </div>
          ) : !policy ? (
            <div className="py-12 text-center text-xs text-rose-500">
              {isSw ? 'Imeshindwa kupakia sera kwa sasa.' : 'Could not load policy right now.'}
            </div>
          ) : (
            <>
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-[#18122B] dark:text-emerald-100 leading-relaxed">
                <div className="font-bold uppercase tracking-wider text-[10px] text-emerald-700 dark:text-emerald-300 mb-1">
                  {isSw ? 'Muhtasari wa Toleo la Sasa' : 'Current Version Summary'} (v{policy.version})
                </div>
                {policy.summary}
              </div>

              {activeDoc === 'privacy' && (
                <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/10 dark:border-white/10 text-xs sm:text-[13px] text-[#18122B] dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {policy.privacyPolicy}
                </div>
              )}

              {activeDoc === 'terms' && (
                <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/10 dark:border-white/10 text-xs sm:text-[13px] text-[#18122B] dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {policy.termsOfService}
                </div>
              )}

              {activeDoc === 'history' && (
                <div className="space-y-2.5">
                  {(policy.history || []).map((h, i) => (
                    <div
                      key={`${h.version}-${i}`}
                      className="p-3.5 rounded-2xl bg-white dark:bg-[#131020] border border-amber-900/10 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-mono font-bold text-[#18122B] dark:text-amber-300">
                          v{h.version}
                        </div>
                        <div className="text-[#6B5F7A] dark:text-slate-300 mt-0.5">{h.changeNote}</div>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 shrink-0">
                        {new Date(h.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
