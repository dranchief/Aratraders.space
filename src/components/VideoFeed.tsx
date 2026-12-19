import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Ban,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Flag,
  Gift,
  Heart,
  Loader2,
  Megaphone,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Play,
  Plus,
  Repeat2,
  Scissors,
  Share2,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Users2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, formatCompactCount, formatRelativeTime } from '../lib/api';
import type { GiftItem, PublicUser, VideoItem } from '../types';
import { Avatar } from './Avatar';
import { StoriesBar } from './StoriesBar';

const FILTER_CSS_MAP: Record<string, string> = {
  normal: 'none',
  beauty: 'brightness(1.08) contrast(0.95) saturate(1.12)',
  vivid: 'contrast(1.15) saturate(1.35)',
  cinema: 'contrast(1.18) saturate(0.88) sepia(0.14)',
  mono: 'grayscale(1) contrast(1.2)',
  warm: 'sepia(0.26) saturate(1.28) brightness(1.04)',
};

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  createdAt: number;
}

interface VideoFeedProps {
  videos: VideoItem[];
  loading: boolean;
  feedMode: 'foryou' | 'following';
  currentUser: PublicUser | null;
  muted: boolean;
  announcements?: AnnouncementItem[];
  onToggleMute: () => void;
  onRequireAuth: () => void;
  onOpenComments: (video: VideoItem) => void;
  onOpenProfile: (username: string) => void;
  onSelectHashtag: (tag: string) => void;
  onStartUpload: () => void;
  onStartRemix: (video: VideoItem, mode: 'duet' | 'stitch') => void;
  onReplyToStory: (authorId: string, initialText: string) => void;
  onOpenWallet: () => void;
  onAiReorder: (rankedIds: string[]) => void;
  onVideoUpdated: (videoId: string, patch: Partial<VideoItem>) => void;
  onAuthorFollowChanged: (authorId: string, isFollowing: boolean, followersCount: number) => void;
  onVideoDeleted: (videoId: string) => void;
  onAuthorHidden: (authorId: string) => void;
  onUserCoinsUpdated: (coinBalance: number) => void;
  onNotify: (msg: string) => void;
}

interface FeedCardProps {
  video: VideoItem;
  isActive: boolean;
  muted: boolean;
  currentUser: PublicUser | null;
  onToggleMute: () => void;
  onRequireAuth: () => void;
  onOpenComments: (video: VideoItem) => void;
  onOpenProfile: (username: string) => void;
  onSelectHashtag: (tag: string) => void;
  onStartRemix: (video: VideoItem, mode: 'duet' | 'stitch') => void;
  onOpenWallet: () => void;
  onVideoUpdated: (videoId: string, patch: Partial<VideoItem>) => void;
  onAuthorFollowChanged: (authorId: string, isFollowing: boolean, followersCount: number) => void;
  onVideoDeleted: (videoId: string) => void;
  onAuthorHidden: (authorId: string) => void;
  onUserCoinsUpdated: (coinBalance: number) => void;
  onNotify: (msg: string) => void;
}

function VideoSlide({
  video,
  isActive,
  muted,
  currentUser,
  onToggleMute,
  onRequireAuth,
  onOpenComments,
  onOpenProfile,
  onSelectHashtag,
  onStartRemix,
  onOpenWallet,
  onVideoUpdated,
  onAuthorFollowChanged,
  onVideoDeleted,
  onAuthorHidden,
  onUserCoinsUpdated,
  onNotify,
}: FeedCardProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const viewRecordedRef = useRef<boolean>(false);

  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(video.speedRate || 1);
  const [showSubtitles, setShowSubtitles] = useState<boolean>(Boolean(video.subtitles));
  const [heartBurst, setHeartBurst] = useState<{ x: number; y: number; key: number } | null>(null);

  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reportReason, setReportReason] = useState('');

  const [giftOpen, setGiftOpen] = useState(false);
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [sendingGiftId, setSendingGiftId] = useState<string | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
    if (isActive) {
      el.muted = muted;
      if (video.trimStartSec && el.currentTime < video.trimStartSec) {
        el.currentTime = video.trimStartSec;
      }
      const playPromise = el.play();
      if (playPromise) {
        playPromise
          .then(() => setPaused(false))
          .catch(() => {
            el.muted = true;
            el.play().then(() => setPaused(false)).catch(() => setPaused(true));
          });
      }
    } else {
      el.pause();
      el.currentTime = video.trimStartSec || 0;
      setPaused(false);
    }
  }, [isActive, playbackRate, video.trimStartSec]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted]);

  useEffect(() => {
    if (!isActive || viewRecordedRef.current) return;
    const timer = window.setTimeout(() => {
      if (!viewRecordedRef.current) {
        viewRecordedRef.current = true;
        api
          .recordView(video.id)
          .then((res) => onVideoUpdated(video.id, { viewsCount: res.viewsCount }))
          .catch(() => {});
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [isActive, video.id, onVideoUpdated]);

  const handleLike = async (forceLikeOnly = false) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (forceLikeOnly && video.isLiked) return;
    const optimisticLiked = !video.isLiked;
    const optimisticCount = Math.max(0, video.likesCount + (optimisticLiked ? 1 : -1));
    onVideoUpdated(video.id, { isLiked: optimisticLiked, likesCount: optimisticCount });
    try {
      const res = await api.toggleLike(video.id);
      onVideoUpdated(video.id, { isLiked: res.liked, likesCount: res.likesCount });
    } catch {
      onVideoUpdated(video.id, { isLiked: video.isLiked, likesCount: video.likesCount });
    }
  };

  const handleBookmark = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const optimistic = !video.isBookmarked;
    onVideoUpdated(video.id, {
      isBookmarked: optimistic,
      bookmarksCount: Math.max(0, video.bookmarksCount + (optimistic ? 1 : -1)),
    });
    try {
      const res = await api.toggleBookmark(video.id);
      onVideoUpdated(video.id, {
        isBookmarked: res.bookmarked,
        bookmarksCount: res.bookmarksCount,
      });
    } catch {
      onVideoUpdated(video.id, {
        isBookmarked: video.isBookmarked,
        bookmarksCount: video.bookmarksCount,
      });
    }
  };

  const handleRepost = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const optimistic = !video.isReposted;
    onVideoUpdated(video.id, {
      isReposted: optimistic,
      repostsCount: Math.max(0, (video.repostsCount || 0) + (optimistic ? 1 : -1)),
    });
    try {
      const res = await api.toggleRepost(video.id);
      onVideoUpdated(video.id, {
        isReposted: res.reposted,
        repostsCount: res.repostsCount,
      });
      onNotify(res.reposted ? 'Video reposted to your profile.' : 'Repost removed.');
    } catch {
      onVideoUpdated(video.id, {
        isReposted: video.isReposted,
        repostsCount: video.repostsCount,
      });
    }
  };

  const handleFollow = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (currentUser.id === video.author.id) return;
    try {
      const res = await api.toggleFollow(video.author.id);
      onAuthorFollowChanged(video.author.id, res.following, res.followersCount);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update follow status.');
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?v=${encodeURIComponent(video.id)}`;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
      }
      onNotify('Video link copied to clipboard.');
    } catch {
      onNotify(shareUrl);
    }
    api
      .recordShare(video.id)
      .then((res) => onVideoUpdated(video.id, { sharesCount: res.sharesCount }))
      .catch(() => {});
  };

  const handleDownload = () => {
    if (!video.allowDownload) {
      onNotify('Creator disabled downloads on this video.');
      return;
    }
    const a = document.createElement('a');
    a.href = `/api/videos/${encodeURIComponent(video.id)}/download`;
    a.download = `aratraders-${video.id}.mp4`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setMoreOpen(false);
    onNotify('Download started.');
  };

  const handleBlockCreator = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.toggleBlock(video.author.id);
      setMoreOpen(false);
      onAuthorHidden(video.author.id);
      onNotify(`Blocked @${video.author.username}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not block user.');
    }
  };

  const handleMuteCreator = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.toggleMute(video.author.id);
      setMoreOpen(false);
      onAuthorHidden(video.author.id);
      onNotify(`Muted @${video.author.username}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not mute user.');
    }
  };

  const handleOpenGifts = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setMoreOpen(false);
    setGiftOpen(true);
    if (gifts.length === 0) {
      try {
        const res = await api.getWalletCatalog();
        setGifts(res.gifts.filter((g) => g.enabled));
      } catch {
        onNotify('Could not load gifts.');
      }
    }
  };

  const handleSendGift = async (gift: GiftItem) => {
    setSendingGiftId(gift.id);
    try {
      const res = await api.sendGift({
        giftId: gift.id,
        recipientId: video.author.id,
        videoId: video.id,
      });
      onUserCoinsUpdated(res.coinBalance);
      onNotify(`Sent ${gift.icon} ${gift.name} to @${video.author.username}!`);
      setGiftOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send gift.');
    } finally {
      setSendingGiftId(null);
    }
  };

  const handleDelete = async () => {
    try {
      await api.deleteVideo(video.id);
      onVideoDeleted(video.id);
      onNotify('Video deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to delete video.');
    } finally {
      setConfirmDelete(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!reportReason.trim()) return;
    try {
      await api.reportVideo(video.id, reportReason.trim());
      setReporting(false);
      setReportReason('');
      onNotify('Report submitted for moderation review.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to submit report.');
    }
  };

  const handleVideoTap = (e: React.MouseEvent<HTMLDivElement>) => {
    const now = Date.now();
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (now - lastTapRef.current < 280) {
      lastTapRef.current = 0;
      setHeartBurst({ x, y, key: now });
      void handleLike(true);
      window.setTimeout(() => setHeartBurst(null), 750);
      return;
    }

    lastTapRef.current = now;
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().then(() => setPaused(false)).catch(() => {});
    } else {
      el.pause();
      setPaused(true);
    }
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    const el = videoRef.current;
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      el.currentTime = (val / 100) * el.duration;
      setProgress(val);
    }
  };

  const cycleSpeed = () => {
    const speeds = [0.75, 1, 1.25, 1.5, 2];
    const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const renderCaptionTokens = (caption: string) => {
    const parts = caption.split(/(#[a-zA-Z0-9_]{1,32})/g);
    return parts.map((part, idx) =>
      part.startsWith('#') ? (
        <button
          key={`${part}_${idx}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectHashtag(part.slice(1).toLowerCase());
          }}
          className="font-semibold text-white hover:underline"
        >
          {part}
        </button>
      ) : (
        <span key={idx}>{part}</span>
      )
    );
  };

  const filterCss = FILTER_CSS_MAP[video.filterPreset || 'normal'] || 'none';

  return (
    <article className="snap-start snap-always relative w-full h-[calc(100dvh-6rem)] lg:h-[calc(100dvh-7.5rem)] my-1 lg:my-2 flex items-center justify-center shrink-0">
      <div className="relative w-full h-full lg:w-auto lg:aspect-[9/16] lg:max-w-[440px] lg:rounded-2xl overflow-hidden bg-black lg:border lg:border-[var(--border-subtle)] shadow-2xl">
        {/* Video Surface */}
        <div
          onClick={handleVideoTap}
          className="relative w-full h-full cursor-pointer select-none bg-black"
        >
          <video
            ref={videoRef}
            src={video.videoUrl}
            poster={video.posterUrl || undefined}
            loop
            playsInline
            preload="metadata"
            style={{ filter: filterCss }}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              if (video.trimEndSec && video.trimEndSec > 0 && el.currentTime >= video.trimEndSec) {
                el.currentTime = video.trimStartSec || 0;
              }
              if (el.duration > 0) {
                setProgress((el.currentTime / el.duration) * 100);
              }
            }}
            className="w-full h-full object-cover"
          />

          <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/60 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-72 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

          {/* Creator Text Overlay */}
          {video.overlayText && (
            <div className="pointer-events-none absolute top-16 inset-x-6 flex justify-center">
              <span className="px-3 py-1.5 rounded-xl bg-black/65 backdrop-blur-sm text-white text-sm font-bold text-center shadow-lg">
                {video.overlayText}
              </span>
            </div>
          )}

          {/* Closed Captions / Subtitles */}
          {showSubtitles && video.subtitles && (
            <div className="pointer-events-none absolute bottom-44 inset-x-6 flex justify-center">
              <span className="px-3 py-1.5 rounded-lg bg-black/75 text-white text-xs leading-snug text-center max-w-xs">
                {video.subtitles}
              </span>
            </div>
          )}

          {paused && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center text-white">
                <Play className="w-8 h-8 fill-white ml-1" />
              </div>
            </div>
          )}

          {heartBurst && (
            <div
              key={heartBurst.key}
              style={{ left: heartBurst.x, top: heartBurst.y }}
              className="pointer-events-none absolute z-30 animate-heart-burst"
            >
              <Heart className="w-20 h-20 text-[#fe2c55] fill-[#fe2c55] drop-shadow-xl" />
            </div>
          )}
        </div>

        {/* Top-right Controls: Speed, Subtitles, Mute */}
        <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              cycleSpeed();
            }}
            className="h-9 px-2.5 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-sm text-white text-xs font-bold tabular-nums"
          >
            {playbackRate}x
          </button>
          {video.subtitles && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowSubtitles((prev) => !prev);
              }}
              aria-label="Toggle subtitles"
              className={`h-9 w-9 rounded-full backdrop-blur-sm flex items-center justify-center ${
                showSubtitles ? 'bg-[#fe2c55] text-white' : 'bg-black/45 text-white/80'
              }`}
            >
              <Subtitles className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute video' : 'Mute video'}
            className="h-9 w-9 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-sm text-white flex items-center justify-center"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        {/* Right-side TikTok Vertical Action Rail */}
        <div className="absolute right-2.5 bottom-16 lg:bottom-8 z-20 flex flex-col items-center gap-3">
          {/* Creator Avatar + Follow badge */}
          <div className="relative mb-1">
            <button
              type="button"
              onClick={() => onOpenProfile(video.author.username)}
              aria-label={`View @${video.author.username} profile`}
              className="block rounded-full ring-2 ring-white/90"
            >
              <Avatar src={video.author.avatarUrl} name={video.author.displayName} size="md" />
            </button>
            {(!currentUser || currentUser.id !== video.author.id) && (
              <button
                type="button"
                onClick={() => void handleFollow()}
                aria-label={video.author.isFollowing ? 'Unfollow creator' : 'Follow creator'}
                className={`absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full flex items-center justify-center shadow-md transition-transform active:scale-90 ${
                  video.author.isFollowing
                    ? 'bg-zinc-800 text-white border border-zinc-600'
                    : 'bg-[#fe2c55] text-white'
                }`}
              >
                {video.author.isFollowing ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
              </button>
            )}
          </div>

          {/* Like */}
          <button
            type="button"
            onClick={() => void handleLike(false)}
            aria-label={video.isLiked ? 'Unlike video' : 'Like video'}
            className="flex flex-col items-center gap-0.5 min-w-[44px] group"
          >
            <span className="w-10 h-10 rounded-full bg-black/40 group-hover:bg-black/60 backdrop-blur-sm flex items-center justify-center">
              <Heart
                className={`w-5 h-5 transition-colors ${
                  video.isLiked ? 'text-[#fe2c55] fill-[#fe2c55]' : 'text-white'
                }`}
              />
            </span>
            <span className="text-[11px] font-semibold text-white tabular-nums drop-shadow">
              {formatCompactCount(video.likesCount)}
            </span>
          </button>

          {/* Comments */}
          <button
            type="button"
            onClick={() => onOpenComments(video)}
            aria-label="Open comments"
            className="flex flex-col items-center gap-0.5 min-w-[44px] group"
          >
            <span className="w-10 h-10 rounded-full bg-black/40 group-hover:bg-black/60 backdrop-blur-sm flex items-center justify-center">
              <MessageCircle className="w-5 h-5 text-white" />
            </span>
            <span className="text-[11px] font-semibold text-white tabular-nums drop-shadow">
              {formatCompactCount(video.commentsCount)}
            </span>
          </button>

          {/* Bookmark */}
          <button
            type="button"
            onClick={() => void handleBookmark()}
            aria-label={video.isBookmarked ? 'Remove bookmark' : 'Save video'}
            className="flex flex-col items-center gap-0.5 min-w-[44px] group"
          >
            <span className="w-10 h-10 rounded-full bg-black/40 group-hover:bg-black/60 backdrop-blur-sm flex items-center justify-center">
              <Bookmark
                className={`w-5 h-5 transition-colors ${
                  video.isBookmarked ? 'text-amber-400 fill-amber-400' : 'text-white'
                }`}
              />
            </span>
            <span className="text-[11px] font-semibold text-white tabular-nums drop-shadow">
              {formatCompactCount(video.bookmarksCount)}
            </span>
          </button>

          {/* Repost */}
          <button
            type="button"
            onClick={() => void handleRepost()}
            aria-label="Repost video"
            className="flex flex-col items-center gap-0.5 min-w-[44px] group"
          >
            <span className="w-10 h-10 rounded-full bg-black/40 group-hover:bg-black/60 backdrop-blur-sm flex items-center justify-center">
              <Repeat2
                className={`w-5 h-5 transition-colors ${
                  video.isReposted ? 'text-emerald-400' : 'text-white'
                }`}
              />
            </span>
            <span className="text-[11px] font-semibold text-white tabular-nums drop-shadow">
              {formatCompactCount(video.repostsCount || 0)}
            </span>
          </button>

          {/* Share */}
          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Share video"
            className="flex flex-col items-center gap-0.5 min-w-[44px] group"
          >
            <span className="w-10 h-10 rounded-full bg-black/40 group-hover:bg-black/60 backdrop-blur-sm flex items-center justify-center">
              <Share2 className="w-5 h-5 text-white" />
            </span>
            <span className="text-[11px] font-semibold text-white tabular-nums drop-shadow">
              {formatCompactCount(video.sharesCount)}
            </span>
          </button>

          {/* More Menu (Duet, Stitch, Gift, Download, Block, Mute, Report, Delete) */}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="More video actions"
            className="w-10 h-10 rounded-full bg-black/40 hover:bg-black/65 backdrop-blur-sm flex items-center justify-center text-white"
          >
            <MoreHorizontal className="w-5 h-5" />
          </button>

          {/* Rotating Sound Disc */}
          <div
            className={`w-9 h-9 rounded-full bg-zinc-900 border-[5px] border-zinc-800 flex items-center justify-center overflow-hidden ${
              isActive && !paused ? 'animate-disc' : ''
            }`}
          >
            <Avatar src={video.author.avatarUrl} name={video.author.displayName} size="xs" />
          </div>
        </div>

        {/* Bottom-left Creator Info, Caption & Audio */}
        <div className="absolute left-4 right-16 bottom-12 lg:bottom-6 z-20 space-y-1.5 pointer-events-auto">
          <div className="flex items-center gap-1.5 text-sm flex-wrap">
            <button
              type="button"
              onClick={() => onOpenProfile(video.author.username)}
              className="font-bold text-white hover:underline inline-flex items-center gap-1"
            >
              @{video.author.username}
              {video.author.verified && <BadgeCheck className="w-4 h-4 text-sky-400" />}
            </button>
            <span className="text-xs text-zinc-300">· {formatRelativeTime(video.createdAt)}</span>
            <span className="text-xs text-zinc-300 tabular-nums">
              · {formatCompactCount(video.viewsCount)} views
            </span>
          </div>

          {(video.duetOfVideoId || video.stitchOfVideoId || video.isSponsored) && (
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white/90">
              {video.duetOfVideoId && (
                <span className="px-2 py-0.5 rounded bg-white/15 backdrop-blur-sm">Duet</span>
              )}
              {video.stitchOfVideoId && (
                <span className="px-2 py-0.5 rounded bg-white/15 backdrop-blur-sm">Stitch</span>
              )}
              {video.isSponsored && (
                <span className="px-2 py-0.5 rounded bg-amber-500/30 text-amber-200">Sponsored</span>
              )}
            </div>
          )}

          {video.caption && (
            <p className="text-sm text-zinc-100 leading-snug line-clamp-3">
              {renderCaptionTokens(video.caption)}
            </p>
          )}

          <div className="flex items-center gap-2 text-xs text-zinc-200">
            <Music2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{video.soundTitle}</span>
          </div>
        </div>

        {/* Interactive Scrubber */}
        <div className="absolute inset-x-0 bottom-0 z-20 px-1 py-1">
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={progress}
            onChange={handleScrub}
            aria-label="Video timeline"
            className="w-full h-1 accent-[#fe2c55] bg-white/25 rounded-full cursor-pointer"
          />
        </div>

        {/* More Actions Sheet */}
        {moreOpen && (
          <div
            className="absolute inset-0 z-30 bg-black/75 backdrop-blur-sm flex items-end p-3"
            onClick={() => setMoreOpen(false)}
          >
            <div
              className="w-full rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4 space-y-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-1">
                <h4 className="text-sm font-bold text-[var(--text-primary)]">Video actions</h4>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="text-[var(--text-muted)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
                {video.allowDuet && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onStartRemix(video, 'duet');
                    }}
                    className="h-10 px-3 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] flex items-center gap-2"
                  >
                    <Users2 className="w-4 h-4 text-[#fe2c55]" /> Duet
                  </button>
                )}
                {video.allowStitch && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onStartRemix(video, 'stitch');
                    }}
                    className="h-10 px-3 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] flex items-center gap-2"
                  >
                    <Scissors className="w-4 h-4 text-[#fe2c55]" /> Stitch
                  </button>
                )}
                {!video.isOwner && (
                  <button
                    type="button"
                    onClick={() => void handleOpenGifts()}
                    className="h-10 px-3 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] flex items-center gap-2"
                  >
                    <Gift className="w-4 h-4 text-amber-400" /> Send Gift
                  </button>
                )}
                {video.allowDownload && (
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="h-10 px-3 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] flex items-center gap-2"
                  >
                    <Download className="w-4 h-4 text-sky-400" /> Download
                  </button>
                )}
                {!video.isOwner && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleMuteCreator()}
                      className="h-10 px-3 rounded-xl bg-[var(--surface-2)] text-[var(--text-primary)] flex items-center gap-2"
                    >
                      <VolumeX className="w-4 h-4" /> Mute @{video.author.username}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBlockCreator()}
                      className="h-10 px-3 rounded-xl bg-[var(--surface-2)] text-[#fe2c55] flex items-center gap-2"
                    >
                      <Ban className="w-4 h-4" /> Block user
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        if (!currentUser) onRequireAuth();
                        else setReporting(true);
                      }}
                      className="col-span-2 h-10 px-3 rounded-xl bg-[var(--surface-2)] text-[#fe2c55] flex items-center justify-center gap-2"
                    >
                      <Flag className="w-4 h-4" /> Report video
                    </button>
                  </>
                )}
                {video.isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      setConfirmDelete(true);
                    }}
                    className="col-span-2 h-10 px-3 rounded-xl bg-[#fe2c55]/15 text-[#fe2c55] flex items-center justify-center gap-2"
                  >
                    <Trash2 className="w-4 h-4" /> Delete video
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Quick Send Gift Overlay */}
        {giftOpen && (
          <div
            className="absolute inset-0 z-30 bg-black/80 backdrop-blur-sm flex items-end p-3"
            onClick={() => setGiftOpen(false)}
          >
            <div
              className="w-full rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-[var(--text-primary)]">
                    Gift @{video.author.username}
                  </h4>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Balance: {currentUser?.coinBalance ?? 0} coins
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setGiftOpen(false);
                      onOpenWallet();
                    }}
                    className="text-xs font-semibold text-[#fe2c55]"
                  >
                    Top up
                  </button>
                  <button type="button" onClick={() => setGiftOpen(false)}>
                    <X className="w-4 h-4 text-[var(--text-muted)]" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 max-h-52 overflow-y-auto">
                {gifts.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    disabled={sendingGiftId === g.id}
                    onClick={() => void handleSendGift(g)}
                    className="p-2.5 rounded-xl bg-[var(--surface-2)] hover:border-[#fe2c55] border border-[var(--border-subtle)] flex flex-col items-center gap-1"
                  >
                    <span className="text-2xl">{g.icon}</span>
                    <span className="text-[11px] font-semibold text-[var(--text-primary)] truncate w-full text-center">
                      {g.name}
                    </span>
                    <span className="text-[10px] text-amber-400 font-bold">{g.coinCost} coins</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Delete Confirmation Overlay */}
        {confirmDelete && (
          <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="w-full max-w-xs bg-[var(--surface-1)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4 text-center">
              <h4 className="text-base font-semibold text-[var(--text-primary)]">Delete this video?</h4>
              <p className="text-xs text-[var(--text-muted)]">
                This permanently removes the video file and all its comments from the server.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-10 rounded-xl bg-[var(--surface-2)] text-sm font-medium text-[var(--text-primary)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="h-10 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-sm font-semibold text-white"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Report Video Overlay */}
        {reporting && (
          <div className="absolute inset-0 z-30 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
            <form
              onSubmit={handleReportSubmit}
              className="w-full max-w-xs bg-[var(--surface-1)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-3"
            >
              <h4 className="text-base font-semibold text-[var(--text-primary)]">Report video</h4>
              <textarea
                rows={3}
                required
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Describe why this video violates community guidelines..."
                maxLength={240}
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setReporting(false)}
                  className="h-10 rounded-xl bg-[var(--surface-2)] text-sm text-[var(--text-primary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[#fe2c55] text-sm font-semibold text-white"
                >
                  Submit
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </article>
  );
}

export function VideoFeed({
  videos,
  loading,
  feedMode,
  currentUser,
  muted,
  announcements = [],
  onToggleMute,
  onRequireAuth,
  onOpenComments,
  onOpenProfile,
  onSelectHashtag,
  onStartUpload,
  onStartRemix,
  onReplyToStory,
  onOpenWallet,
  onAiReorder,
  onVideoUpdated,
  onAuthorFollowChanged,
  onVideoDeleted,
  onAuthorHidden,
  onUserCoinsUpdated,
  onNotify,
}: VideoFeedProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [aiBusy, setAiBusy] = useState(false);

  useEffect(() => {
    setActiveIndex(0);
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0 });
    }
  }, [feedMode, videos.length]);

  const scrollToIndex = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(videos.length - 1, nextIdx));
      setActiveIndex(clamped);
      const container = containerRef.current;
      if (!container) return;
      const child = container.children[clamped] as HTMLElement | undefined;
      child?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [videos.length]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, scrollToIndex]);

  const handleScroll = () => {
    const container = containerRef.current;
    if (!container || videos.length === 0) return;
    const height = container.clientHeight || 1;
    const idx = Math.round(container.scrollTop / height);
    const clamped = Math.max(0, Math.min(videos.length - 1, idx));
    if (clamped !== activeIndex) {
      setActiveIndex(clamped);
    }
  };

  const handleAiPersonalize = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setAiBusy(true);
    try {
      const res = await api.aiRecommendFeed();
      if (res.rankedIds.length > 0) {
        onAiReorder(res.rankedIds);
        onNotify('For You feed personalized with ARATRADERS AI.');
      } else {
        onNotify('Post or watch videos to personalize recommendations.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI ranking unavailable right now.');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="relative w-full h-[100dvh] flex flex-col overflow-hidden pt-12 lg:pt-0 pb-14 lg:pb-0">
      {/* Compact Top Stories Strip + AI Personalize + Announcements */}
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-0)]/95 backdrop-blur-md px-3 py-1.5 flex items-center gap-3 z-20">
        <div className="flex-1 min-w-0">
          <StoriesBar
            currentUser={currentUser}
            onRequireAuth={onRequireAuth}
            onReplyToAuthor={onReplyToStory}
            onNotify={onNotify}
          />
        </div>
        {feedMode === 'foryou' && videos.length > 1 && (
          <button
            type="button"
            disabled={aiBusy}
            onClick={() => void handleAiPersonalize()}
            className="shrink-0 h-9 px-3 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
          >
            {aiBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#fe2c55]" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-[#fe2c55]" />
            )}
            <span className="hidden sm:inline">AI Rank</span>
          </button>
        )}
      </div>

      {announcements.length > 0 && (
        <div className="shrink-0 px-4 py-1.5 bg-[#fe2c55]/10 border-b border-[#fe2c55]/25 text-xs text-[var(--text-primary)] flex items-center justify-center gap-2">
          <Megaphone className="w-3.5 h-3.5 text-[#fe2c55] shrink-0" />
          <span className="truncate">
            <strong>{announcements[0].title}:</strong> {announcements[0].body}
          </span>
        </div>
      )}

      {/* Main Feed Area */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center">
        {loading ? (
          <div className="w-full h-full flex items-center justify-center p-6">
            <div className="w-full max-w-[360px] aspect-[9/16] rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] animate-pulse flex items-center justify-center">
              <Film className="w-8 h-8 text-[var(--text-muted)] opacity-40" />
            </div>
          </div>
        ) : videos.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center px-6 py-8">
            <div className="w-full max-w-[390px] rounded-3xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-8 flex flex-col items-center justify-center text-center gap-5 shadow-lg">
              <div className="w-16 h-16 rounded-2xl bg-[var(--surface-2)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]">
                <Film className="w-8 h-8" />
              </div>

              <div className="space-y-2 max-w-xs">
                <h2 className="text-xl font-bold text-[var(--text-primary)] tracking-tight">
                  {feedMode === 'following'
                    ? currentUser
                      ? 'No videos from accounts you follow'
                      : 'Log in to see creators you follow'
                    : 'No videos posted yet'}
                </h2>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {feedMode === 'following'
                    ? currentUser
                      ? 'Follow real creators when they publish videos and their clips will appear here.'
                      : 'Sign in to follow creators and build your personalized vertical feed.'
                    : 'ARATRADERS displays only real videos published by real members. Be the first creator to post.'}
                </p>
              </div>

              {feedMode === 'following' && !currentUser ? (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="h-11 px-6 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Log in or Sign up
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartUpload}
                  className="h-11 px-6 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  Post the first video
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div
              ref={containerRef}
              onScroll={handleScroll}
              className="w-full h-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
            >
              {videos.map((video, idx) => (
                <VideoSlide
                  key={video.id}
                  video={video}
                  isActive={idx === activeIndex}
                  muted={muted}
                  currentUser={currentUser}
                  onToggleMute={onToggleMute}
                  onRequireAuth={onRequireAuth}
                  onOpenComments={onOpenComments}
                  onOpenProfile={onOpenProfile}
                  onSelectHashtag={onSelectHashtag}
                  onStartRemix={onStartRemix}
                  onOpenWallet={onOpenWallet}
                  onVideoUpdated={onVideoUpdated}
                  onAuthorFollowChanged={onAuthorFollowChanged}
                  onVideoDeleted={onVideoDeleted}
                  onAuthorHidden={onAuthorHidden}
                  onUserCoinsUpdated={onUserCoinsUpdated}
                  onNotify={onNotify}
                />
              ))}
            </div>

            {videos.length > 1 && (
              <div className="hidden lg:flex flex-col gap-3 fixed right-7 top-1/2 -translate-y-1/2 z-20">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => scrollToIndex(activeIndex - 1)}
                  aria-label="Previous video"
                  className="w-11 h-11 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] disabled:opacity-30 border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center transition-colors shadow"
                >
                  <ChevronUp className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={activeIndex >= videos.length - 1}
                  onClick={() => scrollToIndex(activeIndex + 1)}
                  aria-label="Next video"
                  className="w-11 h-11 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] disabled:opacity-30 border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center transition-colors shadow"
                >
                  <ChevronDown className="w-5 h-5" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
