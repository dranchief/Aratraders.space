import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Loader2,
  Music2,
  Pause,
  Play,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDurationClock } from '../lib/videoFilters';
import type { PublicUser, SoundLibraryItem } from '../types';

interface SoundLibrarySheetProps {
  open: boolean;
  currentUser: PublicUser | null;
  selectedSoundTitle: string;
  soundStartSec: number;
  originalVolume: number;
  musicVolume: number;
  onSelectSound: (payload: {
    soundTitle: string;
    soundStartSec: number;
    originalVolume: number;
    musicVolume: number;
  }) => void;
  onRequireAuth?: () => void;
  onClose: () => void;
}

export function SoundLibrarySheet({
  open,
  currentUser,
  selectedSoundTitle,
  soundStartSec,
  originalVolume,
  musicVolume,
  onSelectSound,
  onRequireAuth,
  onClose,
}: SoundLibrarySheetProps) {
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [tab, setTab] = useState<'trending' | 'recommended' | 'saved' | 'recent' | 'original'>(
    'trending'
  );
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [trending, setTrending] = useState<SoundLibraryItem[]>([]);
  const [recommended, setRecommended] = useState<SoundLibraryItem[]>([]);
  const [saved, setSaved] = useState<SoundLibraryItem[]>([]);
  const [recent, setRecent] = useState<SoundLibraryItem[]>([]);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);

  const [customTitle, setCustomTitle] = useState(selectedSoundTitle);
  const [startSec, setStartSec] = useState(soundStartSec);
  const [origVol, setOrigVol] = useState(originalVolume);
  const [musVol, setMusVol] = useState(musicVolume);

  useEffect(() => {
    setCustomTitle(selectedSoundTitle);
    setStartSec(soundStartSec);
    setOrigVol(originalVolume);
    setMusVol(musicVolume);
  }, [selectedSoundTitle, soundStartSec, originalVolume, musicVolume, open]);

  useEffect(() => {
    if (!open) {
      if (previewVideoRef.current) {
        previewVideoRef.current.pause();
      }
      setPlayingUrl(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = window.setTimeout(() => {
      api
        .getSounds(query.trim())
        .then((res) => {
          if (cancelled) return;
          setTrending(res.trending || []);
          setRecommended(res.recommended || []);
          setSaved(res.saved || []);
          setRecent(res.recent || []);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const activeList =
    tab === 'trending'
      ? trending
      : tab === 'recommended'
      ? recommended
      : tab === 'saved'
      ? saved
      : recent;

  const togglePreview = (item: SoundLibraryItem) => {
    const el = previewVideoRef.current;
    if (!el || !item.sampleVideoUrl) return;
    if (playingUrl === item.sampleVideoUrl && !el.paused) {
      el.pause();
      setPlayingUrl(null);
      return;
    }
    el.src = item.sampleVideoUrl;
    el.currentTime = startSec;
    el.volume = Math.max(0, Math.min(1, musVol / 100));
    el.play().catch(() => {});
    setPlayingUrl(item.sampleVideoUrl);
  };

  const handleToggleSave = async (title: string) => {
    if (!currentUser) {
      onRequireAuth?.();
      return;
    }
    try {
      const res = await api.toggleSaveSound(title);
      const savedSet = new Set(res.savedSounds);
      const patch = (list: SoundLibraryItem[]) =>
        list.map((s) => (s.title === title ? { ...s, isSaved: savedSet.has(s.title) } : s));
      setTrending(patch);
      setRecommended(patch);
      setRecent(patch);
      if (res.saved) {
        const match =
          trending.find((s) => s.title === title) ||
          recommended.find((s) => s.title === title) ||
          recent.find((s) => s.title === title);
        if (match && !saved.some((s) => s.title === title)) {
          setSaved((prev) => [{ ...match, isSaved: true }, ...prev]);
        }
      } else {
        setSaved((prev) => prev.filter((s) => s.title !== title));
      }
    } catch {
      // ignore
    }
  };

  const applySelection = (title: string) => {
    if (previewVideoRef.current) previewVideoRef.current.pause();
    setPlayingUrl(null);
    onSelectSound({
      soundTitle: title.trim() || (currentUser ? `Original sound - @${currentUser.username}` : 'Original sound'),
      soundStartSec: startSec,
      originalVolume: origVol,
      musicVolume: musVol,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      {/* Hidden audio-only preview video element */}
      <video
        ref={previewVideoRef}
        playsInline
        className="hidden"
        onEnded={() => setPlayingUrl(null)}
      />

      <div
        className="w-full sm:max-w-lg max-h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-[#141519] text-white border border-white/10 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Music2 className="w-4 h-4 text-[#fe2c55]" />
            <h3 className="text-sm font-bold">Sound Library</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sounds"
            className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        <div className="px-4 pt-3 pb-2 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-white/45 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search eligible public creator sounds..."
              className="w-full h-10 rounded-xl bg-white/10 border border-white/10 pl-9 pr-3 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[#fe2c55]"
            />
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'trending', label: 'Trending' },
                { id: 'recommended', label: 'Recommended' },
                { id: 'saved', label: `Saved (${saved.length})` },
                { id: 'recent', label: 'Recent' },
                { id: 'original', label: 'Original Audio' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                  tab === t.id
                    ? 'bg-[#fe2c55] text-white'
                    : 'bg-white/8 text-white/70 hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Content List */}
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-2 min-h-[200px]">
          {tab === 'original' ? (
            <div className="space-y-3 py-2">
              <p className="text-xs text-white/65">
                Use your own original recorded audio and give it a custom credit title.
              </p>
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                maxLength={90}
                placeholder={
                  currentUser ? `Original sound - @${currentUser.username}` : 'Original sound'
                }
                className="w-full h-11 rounded-xl bg-white/10 border border-white/15 px-3.5 text-sm text-white"
              />
              <button
                type="button"
                onClick={() => applySelection(customTitle)}
                className="w-full h-10 rounded-xl bg-[#fe2c55] text-white text-sm font-semibold"
              >
                Use Original Audio
              </button>
            </div>
          ) : loading ? (
            <div className="py-12 flex items-center justify-center text-white/60">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : activeList.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Music2 className="w-8 h-8 text-white/30 mx-auto" />
              <p className="text-sm font-semibold text-white/80">No eligible sounds yet</p>
              <p className="text-xs text-white/50 max-w-xs mx-auto">
                Only creator-authorized public sounds appear here to respect music licensing. Switch to Original Audio to name your own sound.
              </p>
              <button
                type="button"
                onClick={() => setTab('original')}
                className="mt-2 h-9 px-4 rounded-full bg-white/15 text-xs font-semibold text-white"
              >
                Use Original Audio
              </button>
            </div>
          ) : (
            activeList.map((item) => {
              const isPlaying = playingUrl === item.sampleVideoUrl && Boolean(item.sampleVideoUrl);
              const isSelected = selectedSoundTitle === item.title;
              return (
                <div
                  key={`${tab}_${item.title}`}
                  className={`p-2.5 rounded-2xl border flex items-center gap-3 transition-colors ${
                    isSelected
                      ? 'bg-[#fe2c55]/15 border-[#fe2c55]/50'
                      : 'bg-white/5 border-white/10 hover:bg-white/8'
                  }`}
                >
                  <button
                    type="button"
                    disabled={!item.sampleVideoUrl}
                    onClick={() => togglePreview(item)}
                    aria-label={isPlaying ? 'Pause sound preview' : 'Play sound preview'}
                    className="w-11 h-11 rounded-xl bg-white/10 overflow-hidden relative flex items-center justify-center shrink-0"
                  >
                    {item.samplePosterUrl && (
                      <img
                        src={item.samplePosterUrl}
                        alt=""
                        className="w-full h-full object-cover opacity-70"
                      />
                    )}
                    <span className="absolute inset-0 flex items-center justify-center bg-black/35">
                      {isPlaying ? (
                        <Pause className="w-4 h-4 text-white" />
                      ) : (
                        <Play className="w-4 h-4 text-white fill-white" />
                      )}
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{item.title}</p>
                    <p className="text-[11px] text-white/55 truncate">
                      {item.creatorUsername ? `@${item.creatorUsername}` : item.creatorDisplayName}
                      {item.durationSec > 0 ? ` · ${formatDurationClock(item.durationSec)}` : ''}
                      {item.videosCount > 0 ? ` · ${item.videosCount} posts` : ''}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleToggleSave(item.title)}
                    aria-label={item.isSaved ? 'Remove saved sound' : 'Save sound'}
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      item.isSaved ? 'text-amber-400 bg-amber-400/15' : 'text-white/60 hover:bg-white/10'
                    }`}
                  >
                    <Bookmark className={`w-4 h-4 ${item.isSaved ? 'fill-current' : ''}`} />
                  </button>

                  <button
                    type="button"
                    onClick={() => applySelection(item.title)}
                    className="h-9 px-3 rounded-xl bg-[#fe2c55] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    {isSelected && <Check className="w-3.5 h-3.5" />}
                    Use
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Start Position & Volume Mixer Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-black/35 space-y-2.5">
          <div className="grid grid-cols-3 gap-3 text-[11px]">
            <div>
              <div className="flex justify-between text-white/65 mb-1">
                <span>Start at</span>
                <span className="tabular-nums">{startSec}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                value={startSec}
                onChange={(e) => setStartSec(Number(e.target.value))}
                className="w-full accent-[#fe2c55]"
              />
            </div>
            <div>
              <div className="flex justify-between text-white/65 mb-1">
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="w-3 h-3" /> Original
                </span>
                <span className="tabular-nums">{origVol}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={origVol}
                onChange={(e) => setOrigVol(Number(e.target.value))}
                className="w-full accent-[#fe2c55]"
              />
            </div>
            <div>
              <div className="flex justify-between text-white/65 mb-1">
                <span>Sound</span>
                <span className="tabular-nums">{musVol}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={musVol}
                onChange={(e) => setMusVol(Number(e.target.value))}
                className="w-full accent-[#fe2c55]"
              />
            </div>
          </div>
          <p className="text-[10px] text-white/45 text-center">
            Only creator-authorized public sounds &amp; original recordings are licensed for use.
          </p>
        </div>
      </div>
    </div>
  );
}
