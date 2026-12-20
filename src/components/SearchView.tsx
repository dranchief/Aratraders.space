import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  ChevronDown,
  Clock,
  Film,
  Globe,
  Hash,
  Heart,
  Loader2,
  Music2,
  Search,
  User,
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

const REGION_OPTIONS = [
  { code: 'all', label: 'Worldwide' },
  { code: 'TZ', label: 'Tanzania' },
  { code: 'KE', label: 'Kenya' },
  { code: 'UG', label: 'Uganda' },
  { code: 'NG', label: 'Nigeria' },
  { code: 'ZA', label: 'South Africa' },
  { code: 'US', label: 'USA' },
  { code: 'GB', label: 'UK' },
];

const LANGUAGE_OPTIONS = [
  { code: 'all', label: 'All languages' },
  { code: 'en', label: 'English' },
  { code: 'sw', label: 'Swahili' },
  { code: 'fr', label: 'French' },
  { code: 'ar', label: 'Arabic' },
  { code: 'es', label: 'Spanish' },
];

export function SearchView({
  initialQuery = '',
  onBack,
  onSelectVideo,
  onOpenProfile,
}: SearchViewProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery.trim());
  const [tab, setTab] = useState<'top' | 'videos' | 'users' | 'sounds' | 'hashtags'>('top');
  const [countryFilter, setCountryFilter] = useState('all');
  const [languageFilter, setLanguageFilter] = useState('all');

  const [history, setHistory] = useState<string[]>([]);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [hashtags, setHashtags] = useState<HashtagStat[]>([]);
  const [suggestedCreators, setSuggestedCreators] = useState<PublicUser[]>([]);
  const [popularSounds, setPopularSounds] = useState<Array<{ title: string; videosCount: number }>>([]);
  const [liveSuggestions, setLiveSuggestions] = useState<
    Array<{ type: 'hashtag' | 'user' | 'sound' | 'category'; label: string; query: string }>
  >([]);

  const [loading, setLoading] = useState(false);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [sounds, setSounds] = useState<Array<{ title: string; videosCount: number }>>([]);
  const [matchedTags, setMatchedTags] = useState<Array<{ tag: string; videosCount: number }>>([]);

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

  // Debounced live autocomplete suggestions while typing
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || trimmed === submittedQuery) {
      setLiveSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .getSearchSuggestions(trimmed)
        .then((res) => setLiveSuggestions(res.suggestions || []))
        .catch(() => setLiveSuggestions([]));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query, submittedQuery]);

  const executeSearch = async (
    term: string,
    overrides?: { country?: string; language?: string }
  ) => {
    const clean = term.trim();
    const nextCountry = overrides?.country ?? countryFilter;
    const nextLanguage = overrides?.language ?? languageFilter;
    setSubmittedQuery(clean);
    setLiveSuggestions([]);
    if (!clean) {
      setVideos([]);
      setUsers([]);
      setSounds([]);
      setMatchedTags([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.search(clean, {
        country: nextCountry,
        language: nextLanguage,
      });
      setVideos(res.videos || []);
      setUsers(res.users || []);
      setSounds(res.sounds || []);
      setMatchedTags(res.hashtags || []);
      setHistory((prev) =>
        [clean, ...prev.filter((h) => h.toLowerCase() !== clean.toLowerCase())].slice(0, 15)
      );
    } catch {
      setVideos([]);
      setUsers([]);
      setSounds([]);
      setMatchedTags([]);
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
              placeholder="Search videos, @users, #hashtags, or paste video link..."
              className="w-full h-10 rounded-lg bg-[var(--surface-1)] pl-9 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSubmittedQuery('');
                  setLiveSuggestions([]);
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

        {/* Live autocomplete suggestions while typing */}
        {liveSuggestions.length > 0 && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-1.5">
            {liveSuggestions.map((s) => (
              <button
                key={`${s.type}:${s.label}`}
                type="button"
                onClick={() => {
                  setQuery(s.query);
                  void executeSearch(s.query);
                }}
                className="w-full min-h-[42px] flex items-center gap-3 px-2 rounded-lg hover:bg-[var(--surface-1)] text-left text-sm"
              >
                {s.type === 'hashtag' ? (
                  <Hash className="w-4 h-4 text-[#fe2c55] shrink-0" />
                ) : s.type === 'user' ? (
                  <User className="w-4 h-4 text-sky-500 shrink-0" />
                ) : s.type === 'sound' ? (
                  <Music2 className="w-4 h-4 text-amber-500 shrink-0" />
                ) : (
                  <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                )}
                <span className="truncate flex-1">{s.label}</span>
                <span className="text-[11px] text-[var(--text-muted)] capitalize">{s.type}</span>
              </button>
            ))}
          </div>
        )}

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
              <h2 className="text-[15px] font-bold text-[var(--text-primary)]">Trending worldwide</h2>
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
          <div>
            {/* Result Type Tabs */}
            <div className="flex items-center border-b border-[var(--border-subtle)] px-2 overflow-x-auto no-scrollbar">
              {(
                [
                  { id: 'top', label: 'Top' },
                  { id: 'videos', label: `Videos (${videos.length})` },
                  { id: 'users', label: `Users (${users.length})` },
                  { id: 'hashtags', label: `Tags (${matchedTags.length})` },
                  { id: 'sounds', label: `Sounds (${sounds.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex-1 min-h-[42px] px-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    tab === t.id
                      ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                      : 'border-transparent text-[var(--text-muted)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Region & Language Filters */}
            <div className="flex items-center gap-2 px-3 py-2 border-b border-[var(--border-subtle)] overflow-x-auto no-scrollbar">
              <Globe className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              <select
                aria-label="Filter by region"
                value={countryFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setCountryFilter(val);
                  void executeSearch(submittedQuery, { country: val });
                }}
                className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              >
                {REGION_OPTIONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter by language"
                value={languageFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setLanguageFilter(val);
                  void executeSearch(submittedQuery, { language: val });
                }}
                className="h-8 px-2 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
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
                      <h3 className="text-xs font-bold text-[var(--text-muted)]">Creators</h3>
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

                {(tab === 'top' || tab === 'hashtags') && matchedTags.length > 0 && (
                  <div className="space-y-2">
                    {tab === 'top' && (
                      <h3 className="text-xs font-bold text-[var(--text-muted)]">Hashtags</h3>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {matchedTags.map((h) => (
                        <button
                          key={h.tag}
                          type="button"
                          onClick={() => {
                            setQuery(`#${h.tag}`);
                            void executeSearch(`#${h.tag}`);
                          }}
                          className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--surface-1)] text-left hover:bg-[var(--surface-2)]"
                        >
                          <span className="w-9 h-9 rounded-lg bg-[#fe2c55]/15 text-[#fe2c55] flex items-center justify-center shrink-0">
                            <Hash className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">#{h.tag}</p>
                            <p className="text-xs text-[var(--text-muted)]">
                              {h.videosCount} {h.videosCount === 1 ? 'post' : 'posts'}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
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
                        <div className="aspect-[3/4] rounded-xl overflow-hidden bg-black relative">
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
                          {v.durationSec > 0 && (
                            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/65 text-white text-[10px] font-semibold tabular-nums">
                              {Math.floor(v.durationSec / 60)}:
                              {String(Math.floor(v.durationSec % 60)).padStart(2, '0')}
                            </span>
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

                {videos.length === 0 &&
                  users.length === 0 &&
                  sounds.length === 0 &&
                  matchedTags.length === 0 && (
                    <div className="py-16 text-center space-y-2">
                      <Film className="w-9 h-9 text-[var(--text-muted)] opacity-50 mx-auto" />
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        No results for "{submittedQuery}"
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Try another keyword, username, hashtag, or clear region filters.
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
