import React, { useState } from 'react';
import { Flame, Sparkles } from 'lucide-react';
import { GambaCasinoView } from './GambaCasinoView';
import { BetSwirlCasinoView } from './BetSwirlCasinoView';

export const CasinoHubView: React.FC = () => {
  const [provider, setProvider] = useState<'betswirl' | 'gamba'>('betswirl');

  return (
    <div className="space-y-2.5">
      {/* COMPACT TOP CASINO PROVIDER SWITCHER */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#110E1B] border border-amber-400/20">
        <button
          type="button"
          onClick={() => setProvider('betswirl')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition ${
            provider === 'betswirl'
              ? 'bg-gradient-to-r from-amber-400 to-emerald-400 text-[#090B12] shadow-md'
              : 'text-slate-300 hover:bg-white/5'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">BetSwirl (EVM · 6 Games)</span>
        </button>

        <button
          type="button"
          onClick={() => setProvider('gamba')}
          className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition ${
            provider === 'gamba'
              ? 'bg-gradient-to-r from-amber-400 to-orange-400 text-[#090B12] shadow-md'
              : 'text-slate-300 hover:bg-white/5'
          }`}
        >
          <Flame className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Gamba V2 (Solana · 9 Games)</span>
        </button>
      </div>

      {provider === 'betswirl' ? <BetSwirlCasinoView /> : <GambaCasinoView />}
    </div>
  );
};
