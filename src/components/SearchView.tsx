import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  ChevronDown,
  Clock,
  Film,
  Heart,
  Loader2,
  Music2,
  Search,
  X,
} from 'lucide-react';
import { api, formatCompactCount } from '../lib/api';
import type { HashtagStat, PublicUser, VideoItem } from '../types';
import { Avatar } from './Avatar';

interface SearchViewProps {
  initialQuery?: string;
  onBack: () => void;
  onSelectVideo: (video: VideoItem, list: VideoItem[]) => void;
  onOpenProfile: (username: string) => void;
}

export function SearchView({
  initialQuery = '',
  onBack,
  onSelectVideo,
  onOpenProfile,
}: SearchViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery.trim());
  const [tab, setTab] = useState<'top' | 'videos' | 'users' | 'sounds'>('top');

  const [history, setHistory] = useState<string[]>([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [hashtags, setHashtags] = useState<HashtagStat[]>([]);
  const [suggestedCreators, setSuggestedCreators] = useState<PublicUser[]>([]);
  const [popularSounds, setPopularSounds] = useState<Array<{ title: string; videosCount: number }>>([]);

  const [loading, setLoading] = useState(false);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [sounds, setSounds] = useState<Array<{ title: string; videosCount: number }>>([]);

  useEffect(() => {
    inputRef.current?.focus();
    api
      .getDiscoverOverview()
      .then((res) => {
        setHistory(res.searchHistory || []);
        setSuggestedCreators(res.creators || []);
        setPopularSounds(res.sounds || []);
      })
      .catch(() => {});
    api
      .getHashtags()
      .then((res) => setHashtags(res.hashtags || []))
      .catch(() => {});
  }, []);

  const executeSearch = async (term: string) => {
    const clean = term.trim();
    setSubmittedQuery(clean);
    if (!clean) {
      setVideos([]);
      setUsers([]);
      setSounds([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.search(clean);
      setVideos(res.videos || []);
      setUsers(res.users || []);
      setSounds(res.sounds || []);
      setHistory((prev) =>
        [clean, ...prev.filter((h) => h.toLowerCase() !== clean.toLowerCase())].slice(0, 15)
      );
    } catch {
      setVideos([]);
      setUsers([]);
      setSounds([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery.trim()) {
      void executeSearch(initialQuery);
    }
  }, [initialQuery]);

  const handleRemoveHistoryItem = (term: string) => {
    setHistory((prev) => prev.filter((item) => item !== term));
    if (history.length <= 1) {
      void api.clearSearchHistory().catch(() => {});
    }
  };

  const handleClearAllHistory = async () => {
    setHistory([]);
    await api.clearSearchHistory().catch(() => {});
  };

  // Build real "You may like" suggestions purely from real server hashtags, sounds, and creators
  const suggestions: Array<{ label: string; query: string }> = [
    ...hashtags.map((h) => ({ label: `#${h.tag}`, query: `#${h.tag}` })),
    ...popularSounds.map((s) => ({ label: s.title, query: s.title })),
    ...suggestedCreators.map((c) => ({ label: c.displayName, query: c.username })),
  ].slice(0, 10);

  const dotColor = (idx: number) => {
    if (idx === 0) return 'bg-[#fe2c55]';
    if (idx === 1) return 'bg-orange-500';
    if (idx === 2) return 'bg-amber-400';
    return 'bg-zinc-400';
  };

  const visibleHistory = showAllHistory ? history : history.slice(0, 5);

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-20 lg:pb-12">
      <div className="max-w-3xl mx-auto">
        {/* Top TikTok Search Header (matching Screenshot 160039) */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeSearch(query);
          }}
          className="sticky top-0 z-20 bg-[var(--surface-0)] px-3 py-2.5 flex items-center gap-2 border-b border-[var(--border-subtle)]"
        >
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className="min-h-[44px] min-w-[40px] flex items-center justify-center text-[var(--text-primary)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) {
                  setSubmittedQuery('');
                }
              }}
              placeholder="Search videos, creators, sounds..."
              className="w-full h-10 rounded-lg bg-[var(--surface-1)] pl-9 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSubmittedQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear input"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-[var(--text-muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="submit"
            className="min-h-[44px] px-2 text-sm font-semibold text-[#fe2c55] whitespace-nowrap"
          >
            Search
          </button>
        </form>

        {/* Empty Query State: Recent History + "You may like" */}
        {!submittedQuery ? (
          <div className="px-4 py-3 space-y-6">
            {history.length > 0 && (
              <section className="space-y-1">
                {visibleHistory.map((term) => (
                  <div
                    key={term}
                    className="flex items-center justify-between min-h-[44px] gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setQuery(term);
                        void executeSearch(term);
                      }}
                      className="flex-1 flex items-center gap-3 text-left text-[15px] text-[var(--text-primary)] truncate"
                    >
                      <Clock className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                      <span className="truncate">{term}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveHistoryItem(term)}
                      aria-label={`Remove ${term}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}

                <div className="flex items-center justify-center gap-4 pt-1">
                  {history.length > 5 && (
                    <button
                      type="button"
                      onClick={() => setShowAllHistory((s) => !s)}
                      className="text-xs font-medium text-[var(--text-muted)] inline-flex items-center gap-1 py-1"
                    >
                      {showAllHistory ? 'Show less' : 'See more'}
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          showAllHistory ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleClearAllHistory()}
                    className="text-xs font-medium text-[var(--text-muted)] hover:text-[#fe2c55] py-1"
                  >
                    Clear history
                  </button>
                </div>
              </section>
            )}

            <section className="space-y-2.5">
              <h2 className="text-[15px] font-bold text-[var(--text-primary)]">You may like</h2>
              {suggestions.length === 0 ? (
                <p className="text-sm text-[var(--text-muted)] py-6 text-center">
                  No trending topics yet. As real creators upload videos and hashtags, trending suggestions will appear here.
                </p>
              ) : (
                <div className="space-y-1">
                  {suggestions.map((item, idx) => (
                    <button
                      key={`${item.label}_${idx}`}
                      type="button"
                      onClick={() => {
                        setQuery(item.query);
                        void executeSearch(item.query);
                      }}
                      className="w-full min-h-[44px] flex items-center gap-3 text-left text-[15px] text-[var(--text-primary)] hover:bg-[var(--surface-1)] rounded-lg px-1.5 transition-colors"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor(idx)}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* Active Search Results */
          <div>
            <div className="flex items-center border-b border-[var(--border-subtle)] px-3">
              {(
                [
                  { id: 'top', label: 'Top' },
                  { id: 'videos', label: `Videos (${videos.length})` },
                  { id: 'users', label: `Users (${users.length})` },
                  { id: 'sounds', label: `Sounds (${sounds.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex-1 min-h-[42px] text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    tab === t.id
                      ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                      : 'border-transparent text-[var(--text-muted)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="py-20 flex items-center justify-center text-[var(--text-muted)]">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
            ) : (
              <div className="p-3 sm:p-4 space-y-5">
                {(tab === 'top' || tab === 'users') && users.length > 0 && (
                  <div className="space-y-2.5">
                    {tab === 'top' && (
                      <h3 className="text-xs font-bold text-[var(--text-muted)]">Users</h3>
                    )}
                    {users.map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => onOpenProfile(u.username)}
                        className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-[var(--surface-1)] text-left"
                      >
                        <Avatar src={u.avatarUrl} name={u.displayName} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[var(--text-primary)] truncate inline-flex items-center gap-1">
                            {u.displayName}
                            {u.verified && <BadgeCheck className="w-4 h-4 text-sky-500" />}
                          </p>
                          <p className="text-xs text-[var(--text-muted)] truncate">
                            @{u.username} · {formatCompactCount(u.followersCount)} followers
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {(tab === 'top' || tab === 'sounds') && sounds.length > 0 && (
                  <div className="space-y-2">
                    {tab === 'top' && (
                      <h3 className="text-xs font-bold text-[var(--text-muted)]">Sounds</h3>
                    )}
                    {sounds.map((s) => (
                      <button
                        key={s.title}
                        type="button"
                        onClick={() => {
                          setQuery(s.title);
                          void executeSearch(s.title);
                        }}
                        className="w-full flex items-center gap-3 p-2.5 rounded-xl bg-[var(--surface-1)] text-left"
                      >
                        <span className="w-10 h-10 rounded-lg bg-[#fe2c55]/15 text-[#fe2c55] flex items-center justify-center shrink-0">
                          <Music2 className="w-5 h-5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                            {s.title}
                          </p>
                          <p className="text-xs text-[var(--text-muted)]">
                            {s.videosCount} {s.videosCount === 1 ? 'video' : 'videos'}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {(tab === 'top' || tab === 'videos') && videos.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {videos.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onSelectVideo(v, videos)}
                        className="text-left space-y-1.5"
                      >
                        <div className="aspect-[3/4] rounded-xl overflow-hidden bg-black">
                          {v.posterUrl ? (
                            <img
                              src={v.posterUrl}
                              alt={v.caption || 'Video'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <video
                              src={v.videoUrl}
                              muted
                              playsInline
                              preload="metadata"
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        {v.caption && (
                          <p className="text-xs font-medium text-[var(--text-primary)] line-clamp-2">
                            {v.caption}
                          </p>
                        )}
                        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                          <span className="truncate">@{v.author.username}</span>
                          <span className="inline-flex items-center gap-0.5 tabular-nums shrink-0">
                            <Heart className="w-3 h-3" /> {formatCompactCount(v.likesCount)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {videos.length === 0 && users.length === 0 && sounds.length === 0 && (
                  <div className="py-16 text-center space-y-2">
                    <Film className="w-9 h-9 text-[var(--text-muted)] opacity-50 mx-auto" />
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      No results for "{submittedQuery}"
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Try another keyword, username, or hashtag.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
