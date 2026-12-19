import { useEffect, useState } from 'react';
import { BadgeCheck, Film, Heart, Search, Upload } from 'lucide-react';
import { api, formatCompactCount } from '../lib/api';
import type { VideoItem } from '../types';
import { Avatar } from './Avatar';

interface ExploreViewProps {
  initialTag?: string;
  onSelectVideo: (video: VideoItem, list: VideoItem[]) => void;
  onOpenProfile: (username: string) => void;
  onOpenSearch: (prefill?: string) => void;
  onStartUpload: () => void;
}

export function ExploreView({
  initialTag = '',
  onSelectVideo,
  onOpenProfile,
  onOpenSearch,
  onStartUpload,
}: ExploreViewProps) {
  const [activeCategory, setActiveCategory] = useState('');
  const [activeTag, setActiveTag] = useState(initialTag);
  const [categories, setCategories] = useState<string[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setActiveTag(initialTag);
  }, [initialTag]);

  useEffect(() => {
    api
      .getDiscoverOverview()
      .then((res) => {
        if (res.categories?.length) setCategories(res.categories);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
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
    return () => {
      active = false;
    };
  }, [activeCategory, activeTag]);

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-20 lg:pb-12">
      <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-5 space-y-3.5">
        {/* Top TikTok-style Search Trigger Bar (matching Screenshot 155924) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenSearch(activeTag ? `#${activeTag}` : '')}
            className="flex-1 h-11 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] px-3.5 flex items-center justify-between text-left transition-colors"
          >
            <span className="flex items-center gap-2.5 text-sm text-[var(--text-muted)] truncate">
              <Search className="w-4 h-4 text-[var(--text-primary)] shrink-0" />
              <span className="truncate">
                {activeTag ? `#${activeTag}` : 'Discover new topics'}
              </span>
            </span>
            <span className="text-sm font-semibold text-[var(--text-primary)] pl-3 shrink-0">
              Search
            </span>
          </button>
          {activeTag && (
            <button
              type="button"
              onClick={() => setActiveTag('')}
              className="h-11 px-3 rounded-xl bg-[var(--surface-1)] text-xs font-semibold text-[#fe2c55] whitespace-nowrap"
            >
              Clear
            </button>
          )}
        </div>

        {/* Horizontal Category Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => {
              setActiveCategory('');
              setActiveTag('');
            }}
            className={`min-h-[38px] px-4 rounded-xl text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              !activeCategory && !activeTag
                ? 'bg-[var(--surface-2)] text-[var(--text-primary)]'
                : 'bg-[var(--surface-1)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            All
          </button>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setActiveTag('');
                setActiveCategory(activeCategory === cat ? '' : cat);
              }}
              className={`min-h-[38px] px-4 rounded-xl text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                activeCategory === cat
                  ? 'bg-[var(--text-primary)] text-[var(--surface-0)]'
                  : 'bg-[var(--surface-1)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* 2-Column Mobile / 4-Column Desktop Masonry-Style Video Grid */}
        {loading ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
            {[0, 1, 2, 3].map((slot) => (
              <div key={slot} className="space-y-2">
                <div className="aspect-[3/4] rounded-xl bg-[var(--surface-1)] animate-pulse" />
                <div className="h-3.5 w-3/4 rounded bg-[var(--surface-1)] animate-pulse" />
              </div>
            ))}
          </div>
        ) : videos.length === 0 ? (
          <div className="py-20 px-6 rounded-2xl bg-[var(--surface-1)] text-center space-y-4 mt-4">
            <Film className="w-10 h-10 text-[var(--text-muted)] opacity-50 mx-auto" />
            <div className="space-y-1.5 max-w-sm mx-auto">
              <h2 className="text-base font-bold text-[var(--text-primary)]">
                {activeCategory || activeTag ? 'No videos in this category yet' : 'Explore is empty'}
              </h2>
              <p className="text-sm text-[var(--text-muted)]">
                Real videos uploaded by ARATRADERS creators will appear here automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={onStartUpload}
              className="h-11 px-6 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              Upload video
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
            {videos.map((video) => (
              <div key={video.id} className="group flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectVideo(video, videos)}
                  className="relative aspect-[3/4] rounded-xl overflow-hidden bg-black w-full text-left"
                >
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
                </button>

                {video.caption && (
                  <button
                    type="button"
                    onClick={() => onSelectVideo(video, videos)}
                    className="text-left text-[13px] font-medium text-[var(--text-primary)] leading-snug line-clamp-2 px-0.5"
                  >
                    {video.caption}
                  </button>
                )}

                <div className="flex items-center justify-between gap-2 px-0.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(video.author.username)}
                    className="flex items-center gap-1.5 min-w-0 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <Avatar src={video.author.avatarUrl} name={video.author.displayName} size="xs" />
                    <span className="truncate">{video.author.displayName}</span>
                    {video.author.verified && (
                      <BadgeCheck className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    )}
                  </button>
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums shrink-0">
                    <Heart className="w-3.5 h-3.5" />
                    {formatCompactCount(video.likesCount)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
