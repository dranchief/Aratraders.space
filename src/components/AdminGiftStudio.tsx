import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Edit3,
  Eye,
  Gift,
  Plus,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  GiftAnalyticsResponse,
  GiftAnimationStyle,
  GiftCategory,
  GiftDisplayStyle,
  GiftItem,
  GiftRarity,
  LiveGiftEventItem,
  PublicUser,
} from '../types';
import { LiveGiftEngine } from './LiveGiftEngine';

interface AdminGiftStudioProps {
  gifts: GiftItem[];
  currentUser: PublicUser;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const EFFECT_PRESETS = [
  { key: 'rose', label: 'Rose Petals' },
  { key: 'heart', label: 'Heart Sparkle' },
  { key: 'crown', label: 'Royal Crown' },
  { key: 'diamond', label: 'Diamond Prism' },
  { key: 'super_car', label: 'Super Car Sweep' },
  { key: 'sports_car', label: 'Sports Car Neon' },
  { key: 'lion', label: 'Lion Roar' },
  { key: 'golden_lion', label: 'Golden Lion Roar' },
  { key: 'rocket', label: 'Rocket Launch' },
  { key: 'space_shuttle', label: 'Space Shuttle' },
  { key: 'castle', label: 'Royal Castle' },
  { key: 'royal_palace', label: 'Royal Palace' },
  { key: 'luxury_mansion', label: 'Luxury Mansion' },
  { key: 'universe', label: 'Cosmic Universe (Canvas)' },
  { key: 'galaxy', label: 'Spiral Galaxy (Canvas)' },
  { key: 'diamond_galaxy', label: 'Diamond Galaxy (Canvas)' },
  { key: 'planet', label: 'Ringed Planet (Canvas)' },
  { key: 'dragon', label: 'Dragon Flame' },
  { key: 'phoenix', label: 'Phoenix Rebirth' },
  { key: 'yacht', label: 'Luxury Yacht' },
  { key: 'private_jet', label: 'Private Jet' },
];

export const AdminGiftStudio: React.FC<AdminGiftStudioProps> = ({
  gifts,
  currentUser,
  onRefresh,
  onNotify,
}) => {
  const [analytics, setAnalytics] = useState<GiftAnalyticsResponse | null>(null);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingField, setUploadingField] = useState<'thumbnail' | 'animation' | 'sound' | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('💎');
  const [coinCost, setCoinCost] = useState('100');
  const [category, setCategory] = useState<GiftCategory>('custom');
  const [animationStyle, setAnimationStyle] = useState<GiftAnimationStyle>('premium');
  const [effectKey, setEffectKey] = useState('diamond');
  const [displayStyle, setDisplayStyle] = useState<GiftDisplayStyle>('banner');
  const [rarity, setRarity] = useState<GiftRarity>('epic');
  const [durationMs, setDurationMs] = useState('3800');
  const [priority, setPriority] = useState('60');
  const [eventTag, setEventTag] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [animationAssetUrl, setAnimationAssetUrl] = useState('');
  const [soundAssetUrl, setSoundAssetUrl] = useState('');
  const [enabled, setEnabled] = useState(true);

  // Local animation preview modal
  const [previewGift, setPreviewGift] = useState<GiftItem | null>(null);
  const [previewEvents, setPreviewEvents] = useState<LiveGiftEventItem[]>([]);

  const loadAnalytics = async () => {
    try {
      const res = await api.adminGetGiftAnalytics();
      setAnalytics({ summary: res.summary, topGifts: res.topGifts });
    } catch {
      // ignore if moderator without finance role
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, [gifts.length]);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setIcon('💎');
    setCoinCost('100');
    setCategory('custom');
    setAnimationStyle('premium');
    setEffectKey('diamond');
    setDisplayStyle('banner');
    setRarity('epic');
    setDurationMs('3800');
    setPriority('60');
    setEventTag('');
    setThumbnailUrl('');
    setAnimationAssetUrl('');
    setSoundAssetUrl('');
    setEnabled(true);
  };

  const startEdit = (g: GiftItem) => {
    setEditingId(g.id);
    setName(g.name);
    setIcon(g.icon);
    setCoinCost(String(g.coinCost));
    setCategory(g.category || 'basic');
    setAnimationStyle(g.animationStyle || 'basic');
    setEffectKey(g.effectKey || 'rose');
    setDisplayStyle(g.displayStyle || 'pill');
    setRarity(g.rarity || 'common');
    setDurationMs(String(g.durationMs || 3200));
    setPriority(String(g.priority || 20));
    setEventTag(g.eventTag || '');
    setThumbnailUrl(g.thumbnailUrl || '');
    setAnimationAssetUrl(g.animationAssetUrl || '');
    setSoundAssetUrl(g.soundAssetUrl || '');
    setEnabled(g.enabled !== false);
  };

  const triggerPreview = (g: GiftItem) => {
    setPreviewGift(g);
    const nowTs = Date.now();
    setPreviewEvents([
      {
        eventId: `admin_preview_${g.id}_${nowTs}`,
        roomId: 'admin_preview',
        senderId: currentUser.id,
        recipientId: currentUser.id,
        giftId: g.id,
        giftName: g.name,
        giftIcon: g.icon,
        giftCategory: g.category || 'basic',
        animationStyle: g.animationStyle || 'basic',
        effectKey: g.effectKey || 'rose',
        displayStyle: g.displayStyle || 'pill',
        rarity: g.rarity || 'common',
        durationMs: g.durationMs || 3800,
        priority: 100,
        thumbnailUrl: g.thumbnailUrl || null,
        animationAssetUrl: g.animationAssetUrl || null,
        soundAssetUrl: g.soundAssetUrl || null,
        quantity: 1,
        unitCoinCost: g.coinCost,
        totalCoins: g.coinCost,
        comboCount: 1,
        comboKey: `admin_preview:${g.id}`,
        createdAt: nowTs,
        sender: currentUser,
        isLocalPreview: true,
      },
    ]);
  };

  const handleUploadAsset = async (
    field: 'thumbnail' | 'animation' | 'sound',
    file: File | undefined
  ) => {
    if (!file) return;
    setUploadingField(field);
    try {
      const res = await api.adminUploadGiftAsset(file);
      if (field === 'thumbnail') setThumbnailUrl(res.url);
      if (field === 'animation') setAnimationAssetUrl(res.url);
      if (field === 'sound') setSoundAssetUrl(res.url);
      onNotify(`Uploaded ${field} asset persistently.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Asset upload failed.');
    } finally {
      setUploadingField(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    const payload = {
      name: name.trim(),
      icon: icon.trim() || '🎁',
      coinCost: Math.max(1, Number(coinCost) || 1),
      category,
      animationStyle,
      effectKey,
      displayStyle,
      rarity,
      durationMs: Math.max(1500, Math.min(8000, Number(durationMs) || 3200)),
      priority: Math.max(1, Math.min(100, Number(priority) || 20)),
      eventTag: eventTag.trim() || null,
      thumbnailUrl: thumbnailUrl.trim() || null,
      animationAssetUrl: animationAssetUrl.trim() || null,
      soundAssetUrl: soundAssetUrl.trim() || null,
      enabled,
      animationType:
        animationStyle === 'cosmic' || animationStyle === 'super'
          ? ('rocket' as const)
          : animationStyle === 'premium'
          ? ('crown' as const)
          : ('sparkle' as const),
    };

    try {
      if (editingId) {
        await api.adminUpdateGift(editingId, payload);
        onNotify(`Updated gift "${payload.name}".`);
      } else {
        await api.adminCreateGift(payload);
        onNotify(`Created new gift "${payload.name}" in live catalog.`);
      }
      resetForm();
      await onRefresh();
      await loadAnalytics();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save gift.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (g: GiftItem) => {
    try {
      await api.adminUpdateGift(g.id, { enabled: !g.enabled });
      onNotify(`${g.name} ${g.enabled ? 'disabled' : 'enabled'}.`);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Toggle failed.');
    }
  };

  const filteredGifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return gifts.filter((g) => {
      if (catFilter !== 'all' && (g.category || 'basic') !== catFilter) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        (g.effectKey || '').toLowerCase().includes(q) ||
        (g.eventTag || '').toLowerCase().includes(q)
      );
    });
  }, [gifts, search, catFilter]);

  return (
    <div className="space-y-5">
      {/* Gift Economy Analytics KPI Row */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5">
            <p className="text-[11px] text-[var(--text-muted)]">Gift Volume</p>
            <p className="text-lg font-extrabold text-amber-400 tabular-nums mt-0.5">
              🪙 {analytics.summary.totalCoinsVolume.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5">
            <p className="text-[11px] text-[var(--text-muted)]">Gifts Sent</p>
            <p className="text-lg font-extrabold tabular-nums mt-0.5">
              {analytics.summary.totalGiftQuantity.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5">
            <p className="text-[11px] text-[var(--text-muted)]">Creator Share</p>
            <p className="text-lg font-extrabold text-emerald-400 tabular-nums mt-0.5">
              🪙 {analytics.summary.creatorEarningsCoins.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5">
            <p className="text-[11px] text-[var(--text-muted)]">Platform Commission</p>
            <p className="text-lg font-extrabold text-sky-400 tabular-nums mt-0.5">
              🪙 {analytics.summary.platformCommissionCoins.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3.5">
            <p className="text-[11px] text-[var(--text-muted)]">Active Catalog</p>
            <p className="text-lg font-extrabold tabular-nums mt-0.5">
              {analytics.summary.activeCatalogCount} / {analytics.summary.totalCatalogCount}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Create / Edit Gift Studio Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Gift className="w-4 h-4 text-[#fe2c55]" />
              {editingId ? 'Edit Gift Configuration' : 'Create Custom Virtual Gift'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-[var(--text-muted)] hover:text-white inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> Cancel
              </button>
            )}
          </div>

          <div className="grid grid-cols-4 gap-2">
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Icon</label>
              <input
                type="text"
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] text-center text-base"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Gift Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Royal Falcon"
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Coins</label>
              <input
                type="number"
                min={1}
                required
                value={coinCost}
                onChange={(e) => setCoinCost(e.target.value)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as GiftCategory)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              >
                <option value="basic">Basic</option>
                <option value="premium">Premium</option>
                <option value="super">Super</option>
                <option value="seasonal">Seasonal / Special</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Animation Tier</label>
              <select
                value={animationStyle}
                onChange={(e) => setAnimationStyle(e.target.value as GiftAnimationStyle)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              >
                <option value="basic">Basic (Floating Pill + Particles)</option>
                <option value="premium">Premium (Glowing Showcase)</option>
                <option value="super">Super (Cinematic Stage)</option>
                <option value="cosmic">Cosmic (Full-Screen Canvas)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Visual Effect Preset</label>
              <select
                value={effectKey}
                onChange={(e) => setEffectKey(e.target.value)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              >
                {EFFECT_PRESETS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Rarity</label>
              <select
                value={rarity}
                onChange={(e) => setRarity(e.target.value as GiftRarity)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              >
                <option value="common">Common</option>
                <option value="rare">Rare</option>
                <option value="epic">Epic</option>
                <option value="legendary">Legendary</option>
                <option value="mythic">Mythic</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Display</label>
              <select
                value={displayStyle}
                onChange={(e) => setDisplayStyle(e.target.value as GiftDisplayStyle)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              >
                <option value="pill">Pill</option>
                <option value="banner">Banner</option>
                <option value="fullscreen">Full-screen</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Duration (ms)</label>
              <input
                type="number"
                min={1500}
                max={8000}
                value={durationMs}
                onChange={(e) => setDurationMs(e.target.value)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[var(--text-muted)] mb-1">Priority (1-100)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] text-[var(--text-muted)] mb-1">
              Optional Event Badge (e.g. Christmas, New Year, VIP)
            </label>
            <input
              type="text"
              value={eventTag}
              onChange={(e) => setEventTag(e.target.value)}
              placeholder="Optional event tag"
              className="w-full h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2.5 text-xs"
            />
          </div>

          {/* Persistent Asset Uploaders */}
          <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
            <p className="text-[11px] font-semibold text-[var(--text-muted)]">
              Persistent Custom Assets (Optional — stored permanently on server)
            </p>
            <div className="grid grid-cols-3 gap-2">
              <label className="flex flex-col items-center justify-center p-2 rounded-xl bg-[var(--surface-2)] border border-dashed border-[var(--border-subtle)] hover:border-[#fe2c55] cursor-pointer text-[10px] text-center">
                <Upload className="w-3.5 h-3.5 mb-1 text-[#fe2c55]" />
                <span>{uploadingField === 'thumbnail' ? 'Uploading...' : thumbnailUrl ? 'Artwork ✓' : 'Artwork PNG'}</span>
                <input
                  type="file"
                  accept="image/png,image/webp,image/jpeg,image/gif"
                  className="hidden"
                  onChange={(e) => void handleUploadAsset('thumbnail', e.target.files?.[0])}
                />
              </label>
              <label className="flex flex-col items-center justify-center p-2 rounded-xl bg-[var(--surface-2)] border border-dashed border-[var(--border-subtle)] hover:border-[#fe2c55] cursor-pointer text-[10px] text-center">
                <Sparkles className="w-3.5 h-3.5 mb-1 text-amber-400" />
                <span>{uploadingField === 'animation' ? 'Uploading...' : animationAssetUrl ? 'Anim ✓' : 'Anim WebM/GIF'}</span>
                <input
                  type="file"
                  accept="image/gif,image/webp,video/webm,video/mp4"
                  className="hidden"
                  onChange={(e) => void handleUploadAsset('animation', e.target.files?.[0])}
                />
              </label>
              <label className="flex flex-col items-center justify-center p-2 rounded-xl bg-[var(--surface-2)] border border-dashed border-[var(--border-subtle)] hover:border-[#fe2c55] cursor-pointer text-[10px] text-center">
                <BarChart3 className="w-3.5 h-3.5 mb-1 text-sky-400" />
                <span>{uploadingField === 'sound' ? 'Uploading...' : soundAssetUrl ? 'Audio ✓' : 'SFX MP3/WAV'}</span>
                <input
                  type="file"
                  accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4"
                  className="hidden"
                  onChange={(e) => void handleUploadAsset('sound', e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="accent-[#fe2c55]"
            />
            <span>Gift is active &amp; available in LIVE Gift Shop</span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full h-10 rounded-xl bg-[#fe2c55] hover:bg-[#e5264c] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            {editingId ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {saving ? 'Saving...' : editingId ? 'Save Gift Changes' : 'Add Gift to Live Catalog'}
          </button>
        </form>

        {/* Right: Complete Gift Catalog Manager */}
        <div className="lg:col-span-7 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold">
              ARATRADERS Gift Catalog ({filteredGifts.length} / {gifts.length})
            </h2>
            <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
              <div className="relative flex-1 sm:w-48">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search gifts..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs"
                />
              </div>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
              >
                <option value="all">All</option>
                <option value="basic">Basic</option>
                <option value="premium">Premium</option>
                <option value="super">Super</option>
                <option value="seasonal">Seasonal</option>
                <option value="custom">Custom</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {filteredGifts.map((g) => (
              <div
                key={g.id}
                className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition ${
                  g.enabled === false
                    ? 'bg-[var(--surface-2)]/30 border-[var(--border-subtle)] opacity-60'
                    : 'bg-[var(--surface-2)]/65 border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-black/30 flex items-center justify-center shrink-0">
                    {g.thumbnailUrl ? (
                      <img src={g.thumbnailUrl} alt={g.name} className="w-8 h-8 object-contain" />
                    ) : (
                      <span className="text-2xl leading-none">{g.icon}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold truncate">{g.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 uppercase font-semibold">
                        {g.category || 'basic'}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-bold">
                        🪙 {g.coinCost.toLocaleString()}
                      </span>
                      {g.eventTag && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-fuchsia-500/20 text-fuchsia-300 font-bold">
                          {g.eventTag}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">
                      Tier: {g.animationStyle || 'basic'} · FX: {g.effectKey || 'rose'} · Priority:{' '}
                      {g.priority ?? 20} · {g.durationMs ?? 3200}ms
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => triggerPreview(g)}
                    title="Test animation & sound locally"
                    className="p-1.5 rounded-lg bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(g)}
                    title="Edit gift"
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleEnabled(g)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                      g.enabled !== false
                        ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                        : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
                    }`}
                  >
                    {g.enabled !== false ? 'Active' : 'Disabled'}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {analytics && analytics.topGifts.length > 0 && (
            <div className="pt-3 border-t border-[var(--border-subtle)]">
              <p className="text-xs font-bold mb-2">Top Performing Gifts</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {analytics.topGifts.slice(0, 6).map((tg) => (
                  <div
                    key={tg.giftId}
                    className="px-3 py-2 rounded-xl bg-[var(--surface-2)]/50 flex items-center justify-between text-xs"
                  >
                    <span className="truncate">
                      {tg.giftIcon} <strong>{tg.giftName}</strong> ({tg.totalQuantity}×)
                    </span>
                    <span className="font-bold text-amber-400 shrink-0">
                      🪙 {tg.totalCoins.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Admin Local Gift Animation Preview Stage Modal */}
      {previewGift && (
        <div
          className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewGift(null)}
        >
          <div
            className="relative w-full max-w-[400px] h-[640px] rounded-3xl overflow-hidden bg-gradient-to-b from-zinc-900 via-slate-950 to-black border border-white/15 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="absolute top-3 inset-x-3 z-40 flex items-center justify-between">
              <span className="px-3 py-1 rounded-full bg-black/60 text-xs font-bold text-white">
                Admin Stage Preview · {previewGift.name}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerPreview(previewGift)}
                  className="px-2.5 py-1 rounded-full bg-[#fe2c55] text-white text-[11px] font-bold"
                >
                  Replay
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewGift(null)}
                  className="p-1.5 rounded-full bg-black/60 text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <LiveGiftEngine
              incomingEvents={previewEvents}
              onEventsConsumed={() => setPreviewEvents([])}
              pillsPositionClassName="left-3 bottom-16"
            />
          </div>
        </div>
      )}
    </div>
  );
};
