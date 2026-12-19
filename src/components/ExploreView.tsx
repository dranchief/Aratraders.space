import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Clock,
  Film,
  Music2,
  Play,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { api, formatCompactCount } from '../lib/api';
import type { HashtagStat, PublicUser, VideoItem } from '../types';
import { Avatar } from './Avatar';

interface ExploreViewProps {
  initialTag?: string;
  onSelectVideo: (video: VideoItem, list: VideoItem[]) => void;
  onOpenProfile: (username: string) => void;
  onStartUpload: () => void;
}

export function ExploreView({
  initialTag = '',
  onSelectVideo,
  onOpenProfile,
  onStartUpload,
}: ExploreViewProps) {
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState(initialTag);
  const [activeCategory, setActiveCategory] = useState('');
  const [hashtags, setHashtags] = useState<HashtagStat[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [sounds, setSounds] = useState<Array<{ title: string; videosCount: number }>>([]);
  const [suggestedCreators, setSuggestedCreators] = useState<PublicUser[]>([]);
  const [searchHistory, setSearchHistory] = useState<string[]>([]);

  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [matchedUsers, setMatchedUsers] = useState<PublicUser[]>([]);
  const [matchedSounds, setMatchedSounds] = useState<Array<{ title: string; videosCount: number }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setActiveTag(initialTag);
  }, [initialTag]);

  useEffect(() => {
    api
      .getHashtags()
      .then((res) => {
        setHashtags(res.hashtags);
        if (res.categories) setCategories(res.categories);
      })
      .catch(() => {});

    api
      .getDiscoverOverview()
      .then((res) => {
        setSounds(res.sounds);
        setSuggestedCreators(res.creators);
        if (res.categories?.length) setCategories(res.categories);
        setSearchHistory(res.searchHistory || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const trimmed = query.trim();
    const timer = window.setTimeout(() => {
      if (trimmed) {
        api
          .search(trimmed)
          .then((res) => {
            if (!active) return;
            setMatchedUsers(res.users);
            setVideos(res.videos);
            setMatchedSounds(res.sounds || []);
            setSearchHistory((prev) =>
              [trimmed, ...prev.filter((h) => h.toLowerCase() !== trimmed.toLowerCase())].slice(0, 12)
            );
          })
          .catch(() => {
            if (!active) return;
            setMatchedUsers([]);
            setVideos([]);
            setMatchedSounds([]);
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      } else {
        setMatchedUsers([]);
        setMatchedSounds([]);
        api
          .getVideos({
            tab: 'explore',
            tag: activeTag || undefined,
            category: activeCategory || undefined,
          })
          .then((res) => {
            if (active) setVideos(res.videos);
          })
          .catch(() => {
            if (active) setVideos([]);
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      }
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, activeTag, activeCategory]);

  const handleClearHistory = async () => {
    await api.clearSearchHistory().catch(() => {});
    setSearchHistory([]);
  };

  const displaySounds = query.trim() ? matchedSounds : sounds;
  const displayCreators = query.trim() ? matchedUsers : suggestedCreators;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-6 pb-24 lg:pb-12 space-y-6">
      {/* Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Discover & Search
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Search real videos, creators, hashtags, sounds, and categories.
          </p>
        </div>
        <div className="relative w-full sm:max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search creators, captions, sounds, or #hashtags..."
            className="w-full h-11 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] pl-10 pr-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Search History */}
      {!query.trim() && searchHistory.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-[var(--text-muted)] inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> Recent:
          </span>
          {searchHistory.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => setQuery(term)}
              className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)] hover:border-[#fe2c55]"
            >
              {term}
            </button>
          ))}
          <button
            type="button"
            onClick={() => void handleClearHistory()}
            className="px-2 py-1 text-xs text-[var(--text-muted)] hover:text-[#fe2c55] inline-flex items-center gap-1"
          >
            <Trash2 className="w-3 h-3" /> Clear
          </button>
        </div>
      )}

      {/* Categories Filter */}
      {!query.trim() && categories.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => {
              setActiveCategory('');
              setActiveTag('');
            }}
            className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              !activeCategory && !activeTag
                ? 'bg-[#fe2c55] text-white'
                : 'bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--surface-2)]'
            }`}
          >
            All Categories
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActiveTag('');
                setActiveCategory(activeCategory === cat ? '' : cat);
              }}
              className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeCategory === cat
                  ? 'bg-[#fe2c55] text-white'
                  : 'bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--surface-2)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Trending Hashtags */}
      {!query.trim() && hashtags.length > 0 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {hashtags.map((h) => (
            <button
              key={h.tag}
              type="button"
              onClick={() => {
                setActiveCategory('');
                setActiveTag(activeTag === h.tag ? '' : h.tag);
              }}
              className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                activeTag === h.tag
                  ? 'bg-[var(--text-primary)] text-[var(--surface-0)]'
                  : 'bg-[var(--surface-2)] text-[var(--text-primary)] hover:opacity-85'
              }`}
            >
              #{h.tag} <span className="opacity-60">({h.count})</span>
            </button>
          ))}
        </div>
      )}

      {/* Creators (Matched or Suggested) */}
      {displayCreators.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            {query.trim() ? 'Matching Creators' : 'Trending & Suggested Creators'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {displayCreators.slice(0, 6).map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => onOpenProfile(u.username)}
                className="flex items-center gap-3 p-3.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-left transition-colors"
              >
                <Avatar src={u.avatarUrl} name={u.displayName} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate inline-flex items-center gap-1">
                    {u.displayName}
                    {u.verified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    @{u.username} · {formatCompactCount(u.followersCount)} followers ·{' '}
                    {formatCompactCount(u.videosCount)} videos
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Sounds */}
      {displaySounds.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Music2 className="w-3.5 h-3.5" />
            {query.trim() ? 'Matching Sounds' : 'Active Sounds'}
          </h2>
          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {displaySounds.slice(0, 10).map((s) => (
              <button
                key={s.title}
                type="button"
                onClick={() => setQuery(s.title)}
                className="px-3.5 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] hover:border-[#fe2c55] text-left shrink-0 flex items-center gap-2.5"
              >
                <span className="w-8 h-8 rounded-lg bg-[#fe2c55]/15 text-[#fe2c55] flex items-center justify-center shrink-0">
                  <Music2 className="w-4 h-4" />
                </span>
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)] max-w-[160px] truncate">
                    {s.title}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {s.videosCount} {s.videosCount === 1 ? 'video' : 'videos'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Videos Grid */}
      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="aspect-[9/16] rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] animate-pulse"
            />
          ))}
        </div>
      ) : videos.length === 0 ? (
        <div className="py-20 px-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-center space-y-4">
          <Film className="w-10 h-10 text-[var(--text-muted)] opacity-50 mx-auto" />
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-semibold text-[var(--text-primary)]">
              {query.trim() || activeTag || activeCategory
                ? 'No matching videos found'
                : 'Explore is empty'}
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              {query.trim() || activeTag || activeCategory
                ? 'Try a different keyword or clear the active filter.'
                : 'Real videos uploaded by creators will appear here automatically. Nothing is simulated.'}
            </p>
          </div>
          {!query.trim() && !activeTag && !activeCategory && (
            <button
              type="button"
              onClick={onStartUpload}
              className="h-11 px-5 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              Upload a video
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {videos.map((video) => (
            <button
              key={video.id}
              type="button"
              onClick={() => onSelectVideo(video, videos)}
              className="group text-left space-y-2 focus-visible:outline-none"
            >
              <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-black border border-[var(--border-subtle)]">
                {video.posterUrl ? (
                  <img
                    src={video.posterUrl}
                    alt={video.caption || `Video by @${video.author.username}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                  />
                ) : (
                  <video
                    src={video.videoUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 to-transparent" />
                <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1 text-xs font-semibold text-white tabular-nums">
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>{formatCompactCount(video.viewsCount)}</span>
                </div>
              </div>
              <div className="px-0.5 space-y-1">
                {video.caption && (
                  <p className="text-xs text-[var(--text-primary)] line-clamp-2 leading-snug">
                    {video.caption}
                  </p>
                )}
                <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <Avatar src={video.author.avatarUrl} name={video.author.displayName} size="xs" />
                  <span className="truncate">@{video.author.username}</span>
                  {video.author.verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
