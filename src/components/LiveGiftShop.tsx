import React, { useMemo, useState } from 'react';
import {
  Coins,
  Eye,
  Heart,
  Search,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import type { GiftItem, GiftRarity } from '../types';

type ShopTab = 'popular' | 'basic' | 'premium' | 'super' | 'seasonal' | 'favorites' | 'recent';

interface LiveGiftShopProps {
  open: boolean;
  onClose: () => void;
  gifts: GiftItem[];
  popularGiftIds: string[];
  favoriteGiftIds: string[];
  recentGiftIds: string[];
  coinBalance: number;
  sending: boolean;
  soundMuted: boolean;
  soundVolume: number;
  reducedEffects: boolean;
  onToggleSoundMuted: () => void;
  onChangeSoundVolume: (vol: number) => void;
  onToggleReducedEffects: () => void;
  onToggleFavorite: (giftId: string) => void;
  onLocalPreview: (gift: GiftItem, quantity: number) => void;
  onSendGift: (gift: GiftItem, quantity: number) => void;
  onOpenRecharge: () => void;
}

const TABS: Array<{ id: ShopTab; label: string }> = [
  { id: 'popular', label: 'Popular' },
  { id: 'basic', label: 'Basic' },
  { id: 'premium', label: 'Premium' },
  { id: 'super', label: 'Super' },
  { id: 'seasonal', label: 'Special' },
  { id: 'favorites', label: 'Saved' },
  { id: 'recent', label: 'Recent' },
];

const QUANTITIES = [1, 5, 10, 28, 99];

const RARITY_DOT: Record<GiftRarity, string> = {
  common: 'bg-zinc-400',
  rare: 'bg-sky-400',
  epic: 'bg-fuchsia-400',
  legendary: 'bg-amber-400',
  mythic: 'bg-cyan-300 shadow-[0_0_8px_#67e8f9]',
};

const RARITY_CARD_RING: Record<GiftRarity, string> = {
  common: 'border-white/10 hover:border-white/25',
  rare: 'border-sky-400/25 hover:border-sky-400/60',
  epic: 'border-fuchsia-400/30 hover:border-fuchsia-400/70',
  legendary: 'border-amber-400/40 hover:border-amber-300/80',
  mythic: 'border-cyan-300/50 hover:border-cyan-200',
};

export const LiveGiftShop: React.FC<LiveGiftShopProps> = ({
  open,
  onClose,
  gifts,
  popularGiftIds,
  favoriteGiftIds,
  recentGiftIds,
  coinBalance,
  sending,
  soundMuted,
  soundVolume,
  reducedEffects,
  onToggleSoundMuted,
  onChangeSoundVolume,
  onToggleReducedEffects,
  onToggleFavorite,
  onLocalPreview,
  onSendGift,
  onOpenRecharge,
}) => {
  const [activeTab, setActiveTab] = useState<ShopTab>('popular');
  const [search, setSearch] = useState('');
  const [selectedGiftId, setSelectedGiftId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [showAudioPopover, setShowAudioPopover] = useState(false);

  const favSet = useMemo(() => new Set(favoriteGiftIds), [favoriteGiftIds]);

  const filteredGifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = gifts.filter((g) => g.enabled !== false);

    if (q) {
      list = list.filter(
        (g) =>
          g.name.toLowerCase().includes(q) ||
          (g.category || '').toLowerCase().includes(q) ||
          (g.eventTag || '').toLowerCase().includes(q) ||
          (g.rarity || '').toLowerCase().includes(q)
      );
      return list;
    }

    if (activeTab === 'popular') {
      const rank = new Map<string, number>();
      popularGiftIds.forEach((id, idx) => rank.set(id, idx));
      return [...list].sort((a, b) => {
        const ra = rank.has(a.id) ? rank.get(a.id)! : 9999;
        const rb = rank.has(b.id) ? rank.get(b.id)! : 9999;
        if (ra !== rb) return ra - rb;
        return (a.sortOrder ?? 100) - (b.sortOrder ?? 100);
      });
    }
    if (activeTab === 'favorites') {
      return list.filter((g) => favSet.has(g.id));
    }
    if (activeTab === 'recent') {
      const map = new Map(list.map((g) => [g.id, g]));
      return recentGiftIds.map((id) => map.get(id)).filter((g): g is GiftItem => !!g);
    }
    if (activeTab === 'seasonal') {
      return list.filter((g) => g.category === 'seasonal' || g.category === 'custom' || !!g.eventTag);
    }
    return list.filter((g) => (g.category || 'basic') === activeTab);
  }, [gifts, search, activeTab, popularGiftIds, favSet, recentGiftIds]);

  const selectedGift = useMemo(() => {
    const byId = gifts.find((g) => g.id === selectedGiftId);
    if (byId) return byId;
    return filteredGifts[0] || gifts[0] || null;
  }, [gifts, selectedGiftId, filteredGifts]);

  if (!open) return null;

  const totalCost = selectedGift ? selectedGift.coinCost * quantity : 0;
  const canAfford = coinBalance >= totalCost;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col justify-end bg-black/45 backdrop-blur-[2px]">
      {/* Clickable backdrop to dismiss */}
      <div className="flex-1" onClick={onClose} />

      <div className="w-full max-w-xl mx-auto bg-zinc-950/95 backdrop-blur-xl border-t border-x border-white/12 rounded-t-3xl text-white shadow-[0_-16px_48px_rgba(0,0,0,0.8)] flex flex-col max-h-[78vh] pb-safe">
        {/* Header Bar */}
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#FE2C55]" />
            <h3 className="text-sm font-bold tracking-tight">LIVE Gifts</h3>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-zinc-300 font-medium">
              {gifts.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5 relative">
            <button
              type="button"
              onClick={onToggleReducedEffects}
              title={reducedEffects ? 'Reduced effects ON (tap to enable full effects)' : 'Full effects ON (tap for reduced mode)'}
              className={`px-2 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1 transition ${
                reducedEffects
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  : 'bg-white/10 text-zinc-300 hover:bg-white/15'
              }`}
            >
              {reducedEffects ? <ZapOff className="w-3.5 h-3.5" /> : <Zap className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{reducedEffects ? 'Lite' : 'FX'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAudioPopover((v) => !v)}
              title="Gift sound settings"
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
            >
              {soundMuted ? (
                <VolumeX className="w-4 h-4 text-zinc-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-amber-300" />
              )}
            </button>

            {showAudioPopover && (
              <div className="absolute right-8 top-9 z-30 w-52 p-3 rounded-2xl bg-zinc-900 border border-white/15 shadow-2xl space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-200">Gift Sound</span>
                  <button
                    type="button"
                    onClick={onToggleSoundMuted}
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      soundMuted ? 'bg-zinc-700 text-zinc-300' : 'bg-[#FE2C55] text-white'
                    }`}
                  >
                    {soundMuted ? 'Muted' : 'On'}
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(soundVolume * 100)}
                  onChange={(e) => onChangeSoundVolume(Number(e.target.value) / 100)}
                  className="w-full accent-[#FE2C55]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search & Category Tabs */}
        <div className="px-4 pt-2.5 pb-2 space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Rose, Lion, Super Car, Universe..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white/8 border border-white/10 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {TABS.map((t) => {
              const active = activeTab === t.id && !search.trim();
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setActiveTab(t.id);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                    active
                      ? 'bg-white text-black'
                      : 'bg-white/8 text-zinc-300 hover:bg-white/15'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable 4-Column Gift Grid */}
        <div className="flex-1 overflow-y-auto px-3 py-2">
          {filteredGifts.length === 0 ? (
            <div className="py-12 text-center text-xs text-zinc-400">
              {activeTab === 'favorites'
                ? 'Tap the heart on any gift to save it to your favorites.'
                : activeTab === 'recent'
                ? 'Gifts you send will appear here for quick access.'
                : 'No gifts match your search.'}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {filteredGifts.map((gift) => {
                const isSelected = selectedGift?.id === gift.id;
                const isFav = favSet.has(gift.id);
                const rarity = gift.rarity || 'common';

                return (
                  <div
                    key={gift.id}
                    onClick={() => setSelectedGiftId(gift.id)}
                    className={`relative rounded-2xl p-2 flex flex-col items-center text-center cursor-pointer transition border ${
                      isSelected
                        ? 'bg-[#FE2C55]/20 border-[#FE2C55] shadow-[0_0_20px_rgba(254,44,85,0.28)] scale-[1.02]'
                        : `bg-white/[0.04] ${RARITY_CARD_RING[rarity]}`
                    }`}
                  >
                    {/* Rarity dot + Favorite toggle */}
                    <span
                      className={`absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full ${RARITY_DOT[rarity]}`}
                      title={rarity}
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(gift.id);
                      }}
                      title={isFav ? 'Remove from saved' : 'Save gift'}
                      className="absolute top-1 right-1 p-0.5 rounded-full hover:bg-white/10"
                    >
                      <Heart
                        className={`w-3 h-3 ${
                          isFav ? 'fill-[#FE2C55] text-[#FE2C55]' : 'text-zinc-500'
                        }`}
                      />
                    </button>

                    {gift.eventTag && (
                      <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 px-1.5 py-0.2 rounded-full bg-amber-400 text-black text-[8px] font-black uppercase tracking-wide whitespace-nowrap">
                        {gift.eventTag}
                      </span>
                    )}

                    <div className="w-11 h-11 flex items-center justify-center mt-1 mb-1">
                      {gift.thumbnailUrl ? (
                        <img
                          src={gift.thumbnailUrl}
                          alt={gift.name}
                          className="w-10 h-10 object-contain"
                        />
                      ) : (
                        <span className="text-[32px] leading-none select-none">{gift.icon}</span>
                      )}
                    </div>

                    <p className="text-[11px] font-semibold text-white truncate w-full leading-tight">
                      {gift.name}
                    </p>
                    <p className="text-[10px] font-bold text-amber-300 mt-0.5">
                      🪙 {gift.coinCost.toLocaleString()}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bottom Selection, Local Preview, Quantity & Send Bar */}
        <div className="px-4 pt-2.5 pb-3 border-t border-white/10 bg-black/50 space-y-2.5">
          {selectedGift && (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-2xl leading-none shrink-0">{selectedGift.icon}</span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-white truncate">{selectedGift.name}</span>
                    <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded bg-white/10 text-zinc-300">
                      {selectedGift.animationStyle || 'basic'}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-300 font-semibold">
                    Total: 🪙 {totalCost.toLocaleString()} coins
                  </p>
                </div>
              </div>

              {/* Local-only Preview button (never broadcasts to room) */}
              <button
                type="button"
                onClick={() => onLocalPreview(selectedGift, quantity)}
                className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-cyan-200 flex items-center gap-1 shrink-0 transition"
                title="Preview animation locally (only visible to you)"
              >
                <Eye className="w-3.5 h-3.5" />
                Preview
              </button>
            </div>
          )}

          {/* Quantity selector + Wallet Balance + Send CTA */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              {QUANTITIES.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQuantity(q)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-bold transition ${
                    quantity === q
                      ? 'bg-[#FE2C55] text-white'
                      : 'bg-white/8 text-zinc-300 hover:bg-white/15'
                  }`}
                >
                  ×{q}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onOpenRecharge}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-400/15 border border-amber-300/35 text-amber-300 text-xs font-bold hover:bg-amber-400/25 transition"
              >
                <Coins className="w-3.5 h-3.5" />
                <span>{coinBalance.toLocaleString()}</span>
                <span className="text-[10px] underline ml-0.5">Top up</span>
              </button>

              <button
                type="button"
                disabled={!selectedGift || sending}
                onClick={() => {
                  if (!selectedGift) return;
                  if (!canAfford) {
                    onOpenRecharge();
                    return;
                  }
                  onSendGift(selectedGift, quantity);
                }}
                className={`px-4 py-1.5 rounded-xl text-xs font-extrabold transition shadow-lg ${
                  !selectedGift || sending
                    ? 'bg-zinc-700 text-zinc-400 cursor-not-allowed'
                    : canAfford
                    ? 'bg-[#FE2C55] hover:bg-[#ff3b63] text-white'
                    : 'bg-amber-400 hover:bg-amber-300 text-black'
                }`}
              >
                {sending ? 'Sending...' : canAfford ? `Send ×${quantity}` : 'Recharge'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
