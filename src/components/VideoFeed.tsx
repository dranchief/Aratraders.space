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
  Link2,
  Loader2,
  Megaphone,
  MessageCircle,
  Music2,
  Play,
  Plus,
  Radio,
  Repeat2,
  Scissors,
  Search,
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
  feedMode: 'foryou' | 'following' | 'friends';
  currentUser: PublicUser | null;
  muted: boolean;
  dataSaver?: boolean;
  announcements?: AnnouncementItem[];
  onSwitchFeedMode: (mode: 'foryou' | 'following' | 'friends') => void;
  onOpenLive: () => void;
  onOpenSearch: () => void;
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
  dataSaver: boolean;
  currentUser: PublicUser | null;
  onToggleMute: () => void;
  onRequireAuth: () => void;
  onOpenComments: (video: VideoItem) => void;
  onOpenProfile: (username: string) => void;
  onSelectHashtag: (tag: string) => void;
  onStartRemix: (video: VideoItem, mode: 'duet' | 'stitch') => void;
  onOpenWallet: () => void;
  onAiPersonalize: () => void;
  aiBusy: boolean;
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
  dataSaver,
  currentUser,
  onToggleMute,
  onRequireAuth,
  onOpenComments,
  onOpenProfile,
  onSelectHashtag,
  onStartRemix,
  onOpenWallet,
  onAiPersonalize,
  aiBusy,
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

  const [shareSheetOpen, setShareSheetOpen] = useState(false);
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
      setShareSheetOpen(false);
      onNotify(res.reposted ? 'Reposted to your profile.' : 'Repost removed.');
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

  const handleCopyShareLink = async () => {
    const shareUrl = `${window.location.origin}/?v=${encodeURIComponent(video.id)}`;
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
      }
      onNotify('Video link copied.');
    } catch {
      onNotify(shareUrl);
    }
    setShareSheetOpen(false);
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
    setShareSheetOpen(false);
    onNotify('Download started.');
  };

  const handleBlockCreator = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.toggleBlock(video.author.id);
      setShareSheetOpen(false);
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
      setShareSheetOpen(false);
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
    setShareSheetOpen(false);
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
    <article className="snap-start snap-always relative w-full h-[calc(100dvh-56px)] lg:h-[100dvh] lg:py-3 flex items-center justify-center shrink-0 bg-black">
      <div className="relative w-full h-full lg:w-auto lg:aspect-[9/16] lg:max-w-[445px] lg:rounded-2xl overflow-hidden bg-black lg:border lg:border-white/10 shadow-2xl">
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
            preload={dataSaver ? 'none' : 'metadata'}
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

          {/* Top & Bottom subtle cinematic contrast scrims */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/55 via-black/20 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

          {/* Creator Text Overlay */}
          {video.overlayText && (
            <div className="pointer-events-none absolute top-20 inset-x-6 flex justify-center">
              <span className="px-3 py-1.5 rounded-xl bg-black/65 backdrop-blur-sm text-white text-sm font-bold text-center shadow-lg">
                {video.overlayText}
              </span>
            </div>
          )}

          {/* Closed Captions / Subtitles */}
          {showSubtitles && video.subtitles && (
            <div className="pointer-events-none absolute bottom-32 inset-x-6 flex justify-center">
              <span className="px-3 py-1.5 rounded-lg bg-black/75 text-white text-xs leading-snug text-center max-w-xs">
                {video.subtitles}
              </span>
            </div>
          )}

          {paused && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center text-white">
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

        {/* Subtle Mute / Sound button (top-right below overlay nav) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMute();
          }}
          aria-label={muted ? 'Unmute video' : 'Mute video'}
          className="absolute top-16 lg:top-4 right-3 z-20 w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-sm text-white flex items-center justify-center"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        {/* TikTok Right-side Floating Action Rail (matching Screenshot 155625) */}
        <div className="absolute right-2.5 bottom-4 z-20 flex flex-col items-center gap-4">
          {/* Creator Avatar + Red + Badge */}
          <div className="relative mb-1.5">
            <button
              type="button"
              onClick={() => onOpenProfile(video.author.username)}
              aria-label={`View @${video.author.username} profile`}
              className="block rounded-full ring-2 ring-white shadow-lg"
            >
              <Avatar src={video.author.avatarUrl} name={video.author.displayName} size="md" />
            </button>
            {(!currentUser || currentUser.id !== video.author.id) && (
              <button
                type="button"
                onClick={() => void handleFollow()}
                aria-label={video.author.isFollowing ? 'Following creator' : 'Follow creator'}
                className={`absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full flex items-center justify-center shadow-md transition-transform active:scale-90 ${
                  video.author.isFollowing ? 'bg-white text-black' : 'bg-[#fe2c55] text-white'
                }`}
              >
                {video.author.isFollowing ? (
                  <Check className="w-3 h-3 stroke-[3]" />
                ) : (
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                )}
              </button>
            )}
          </div>

          {/* Like */}
          <button
            type="button"
            onClick={() => void handleLike(false)}
            aria-label={video.isLiked ? 'Unlike video' : 'Like video'}
            className="flex flex-col items-center gap-0.5 min-w-[44px] active:scale-90 transition-transform"
          >
            <Heart
              className={`w-8 h-8 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] transition-colors ${
                video.isLiked ? 'text-[#fe2c55] fill-[#fe2c55]' : 'text-white fill-white/95'
              }`}
            />
            <span className="text-[12px] font-semibold text-white tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
              {formatCompactCount(video.likesCount)}
            </span>
          </button>

          {/* Comments */}
          <button
            type="button"
            onClick={() => onOpenComments(video)}
            aria-label="Open comments"
            className="flex flex-col items-center gap-0.5 min-w-[44px] active:scale-90 transition-transform"
          >
            <MessageCircle className="w-8 h-8 text-white fill-white/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]" />
            <span className="text-[12px] font-semibold text-white tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
              {formatCompactCount(video.commentsCount)}
            </span>
          </button>

          {/* Bookmark */}
          <button
            type="button"
            onClick={() => void handleBookmark()}
            aria-label={video.isBookmarked ? 'Remove bookmark' : 'Save video'}
            className="flex flex-col items-center gap-0.5 min-w-[44px] active:scale-90 transition-transform"
          >
            <Bookmark
              className={`w-8 h-8 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)] transition-colors ${
                video.isBookmarked ? 'text-amber-400 fill-amber-400' : 'text-white fill-white/95'
              }`}
            />
            <span className="text-[12px] font-semibold text-white tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
              {formatCompactCount(video.bookmarksCount)}
            </span>
          </button>

          {/* Share & Actions Sheet Trigger */}
          <button
            type="button"
            onClick={() => setShareSheetOpen(true)}
            aria-label="Share and video actions"
            className="flex flex-col items-center gap-0.5 min-w-[44px] active:scale-90 transition-transform"
          >
            <Share2 className="w-7 h-7 text-white fill-white/95 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]" />
            <span className="text-[12px] font-semibold text-white tabular-nums drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)]">
              {formatCompactCount(video.sharesCount)}
            </span>
          </button>

          {/* Rotating Sound Disc */}
          <div
            className={`w-10 h-10 mt-1 rounded-full bg-zinc-900 border-[6px] border-zinc-800 flex items-center justify-center overflow-hidden shadow-lg ${
              isActive && !paused ? 'animate-disc' : ''
            }`}
          >
            <Avatar src={video.author.avatarUrl} name={video.author.displayName} size="xs" />
          </div>
        </div>

        {/* Bottom-left Creator Name, Caption & Sound (clean & unboxed) */}
        <div className="absolute left-3.5 right-16 bottom-4 z-20 space-y-1.5 pointer-events-auto">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onOpenProfile(video.author.username)}
              className="text-[15px] font-bold text-white hover:underline inline-flex items-center gap-1 drop-shadow"
            >
              {video.author.displayName}
              {video.author.verified && <BadgeCheck className="w-4 h-4 text-sky-400" />}
            </button>
            <span className="text-xs text-white/75 drop-shadow">
              · {formatRelativeTime(video.createdAt)}
            </span>
          </div>

          {video.caption && (
            <p className="text-[13px] text-white/95 leading-snug line-clamp-2 drop-shadow">
              {renderCaptionTokens(video.caption)}
            </p>
          )}

          <div className="flex items-center gap-1.5 text-xs text-white/85 drop-shadow">
            <Music2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{video.soundTitle}</span>
            {video.duetOfVideoId && <span className="text-white/70">· Duet</span>}
            {video.stitchOfVideoId && <span className="text-white/70">· Stitch</span>}
          </div>
        </div>

        {/* Hairline Video Scrubber at bottom edge */}
        <div className="absolute inset-x-0 bottom-0 z-20">
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={progress}
            onChange={handleScrub}
            aria-label="Video timeline"
            className="w-full h-[3px] accent-white bg-white/25 cursor-pointer block"
          />
        </div>

        {/* TikTok-style Bottom Share & Actions Sheet */}
        {shareSheetOpen && (
          <div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-[2px] flex items-end justify-center"
            onClick={() => setShareSheetOpen(false)}
          >
            <div
              className="w-full max-w-lg rounded-t-3xl bg-[#16171b] text-white p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-4 border-t border-white/10 max-h-[82dvh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="w-10 h-1 bg-white/25 rounded-full mx-auto -mt-1" />
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold">Share & Actions</h4>
                <button
                  type="button"
                  onClick={() => setShareSheetOpen(false)}
                  className="text-white/60 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-3 text-center text-[11px]">
                <button
                  type="button"
                  onClick={() => void handleCopyShareLink()}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="w-12 h-12 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center">
                    <Link2 className="w-5 h-5" />
                  </span>
                  <span>Copy link</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleRepost()}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center">
                    <Repeat2 className="w-5 h-5" />
                  </span>
                  <span>{video.isReposted ? 'Unrepost' : 'Repost'}</span>
                </button>

                {video.allowDuet && (
                  <button
                    type="button"
                    onClick={() => {
                      setShareSheetOpen(false);
                      onStartRemix(video, 'duet');
                    }}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span className="w-12 h-12 rounded-full bg-white/10 text-white flex items-center justify-center">
                      <Users2 className="w-5 h-5" />
                    </span>
                    <span>Duet</span>
                  </button>
                )}

                {video.allowStitch && (
                  <button
                    type="button"
                    onClick={() => {
                      setShareSheetOpen(false);
                      onStartRemix(video, 'stitch');
                    }}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span className="w-12 h-12 rounded-full bg-white/10 text-white flex items-center justify-center">
                      <Scissors className="w-5 h-5" />
                    </span>
                    <span>Stitch</span>
                  </button>
                )}

                {!video.isOwner && (
                  <button
                    type="button"
                    onClick={() => void handleOpenGifts()}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span className="w-12 h-12 rounded-full bg-[#fe2c55]/20 text-[#fe2c55] flex items-center justify-center">
                      <Gift className="w-5 h-5" />
                    </span>
                    <span>Send Gift</span>
                  </button>
                )}

                {video.allowDownload && (
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span className="w-12 h-12 rounded-full bg-white/10 text-white flex items-center justify-center">
                      <Download className="w-5 h-5" />
                    </span>
                    <span>Save video</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={cycleSpeed}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="w-12 h-12 rounded-full bg-white/10 text-white font-bold text-xs flex items-center justify-center tabular-nums">
                    {playbackRate}x
                  </span>
                  <span>Speed</span>
                </button>

                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => {
                    setShareSheetOpen(false);
                    onAiPersonalize();
                  }}
                  className="flex flex-col items-center gap-1.5"
                >
                  <span className="w-12 h-12 rounded-full bg-white/10 text-[#fe2c55] flex items-center justify-center">
                    {aiBusy ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Sparkles className="w-5 h-5" />
                    )}
                  </span>
                  <span>AI Rank</span>
                </button>
              </div>

              <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2 text-xs">
                {video.subtitles && (
                  <button
                    type="button"
                    onClick={() => setShowSubtitles((s) => !s)}
                    className="px-3 h-9 rounded-xl bg-white/10 inline-flex items-center gap-1.5"
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    {showSubtitles ? 'Hide captions' : 'Show captions'}
                  </button>
                )}
                {!video.isOwner ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleMuteCreator()}
                      className="px-3 h-9 rounded-xl bg-white/10 inline-flex items-center gap-1.5"
                    >
                      <VolumeX className="w-3.5 h-3.5" /> Mute
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBlockCreator()}
                      className="px-3 h-9 rounded-xl bg-white/10 text-[#fe2c55] inline-flex items-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" /> Block
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShareSheetOpen(false);
                        if (!currentUser) onRequireAuth();
                        else setReporting(true);
                      }}
                      className="px-3 h-9 rounded-xl bg-white/10 text-[#fe2c55] inline-flex items-center gap-1.5"
                    >
                      <Flag className="w-3.5 h-3.5" /> Report
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShareSheetOpen(false);
                      setConfirmDelete(true);
                    }}
                    className="px-3 h-9 rounded-xl bg-[#fe2c55]/20 text-[#fe2c55] inline-flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete video
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Gift Bottom Sheet */}
        {giftOpen && (
          <div
            className="fixed inset-0 z-[60] bg-black/65 flex items-end justify-center"
            onClick={() => setGiftOpen(false)}
          >
            <div
              className="w-full max-w-lg rounded-t-3xl bg-[#16171b] text-white p-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-3 border-t border-white/10"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold">Gift @{video.author.username}</h4>
                  <p className="text-xs text-white/60">
                    Balance: {currentUser?.coinBalance ?? 0} coins
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setGiftOpen(false);
                      onOpenWallet();
                    }}
                    className="text-xs font-bold text-[#fe2c55]"
                  >
                    Recharge &gt;
                  </button>
                  <button type="button" onClick={() => setGiftOpen(false)}>
                    <X className="w-4 h-4 text-white/60" />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-2 max-h-56 overflow-y-auto">
                {gifts.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    disabled={sendingGiftId === g.id}
                    onClick={() => void handleSendGift(g)}
                    className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex flex-col items-center gap-1"
                  >
                    <span className="text-2xl">{g.icon}</span>
                    <span className="text-[11px] font-medium truncate w-full text-center">
                      {g.name}
                    </span>
                    <span className="text-[10px] text-amber-400 font-bold tabular-nums">
                      🪙 {g.coinCost}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Delete Confirmation */}
        {confirmDelete && (
          <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="w-full max-w-xs bg-[#16171b] border border-white/10 rounded-2xl p-5 space-y-4 text-center text-white">
              <h4 className="text-base font-semibold">Delete this video?</h4>
              <p className="text-xs text-white/65">
                This permanently removes the video file and all its comments from the server.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-10 rounded-xl bg-white/10 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="h-10 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-sm font-semibold"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Report Video Overlay */}
        {reporting && (
          <div className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-6">
            <form
              onSubmit={handleReportSubmit}
              className="w-full max-w-xs bg-[#16171b] border border-white/10 rounded-2xl p-5 space-y-3 text-white"
            >
              <h4 className="text-base font-semibold">Report video</h4>
              <textarea
                rows={3}
                required
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Describe why this video violates guidelines..."
                maxLength={240}
                className="w-full rounded-xl bg-white/10 border border-white/10 p-3 text-sm text-white placeholder:text-white/50 focus:outline-none focus:border-[#fe2c55]"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setReporting(false)}
                  className="h-10 rounded-xl bg-white/10 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-[#fe2c55] text-sm font-semibold"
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
  dataSaver = false,
  announcements = [],
  onSwitchFeedMode,
  onOpenLive,
  onOpenSearch,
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
        onNotify('Interact with videos to personalize recommendations.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI ranking unavailable right now.');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="relative w-full h-[calc(100dvh-56px)] lg:h-[100dvh] bg-black text-white overflow-hidden">
      {/* Authentic Transparent TikTok Top Overlay Header (LIVE | Following · Friends · For You | Search) */}
      <header className="absolute top-0 inset-x-0 z-30 h-14 px-3.5 flex items-center justify-between pointer-events-none">
        <button
          type="button"
          onClick={onOpenLive}
          aria-label="Open LIVE streams"
          className="pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]"
        >
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-white/80 text-[10px] font-extrabold tracking-wider">
            <Radio className="w-3 h-3 text-[#fe2c55]" />
            LIVE
          </span>
        </button>

        <nav
          aria-label="Feed tabs"
          className="pointer-events-auto flex items-center gap-4 text-[15px] font-bold drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
        >
          {(
            [
              { id: 'following', label: 'Following' },
              { id: 'friends', label: 'Friends' },
              { id: 'foryou', label: 'For You' },
            ] as const
          ).map((tab) => {
            const active = feedMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSwitchFeedMode(tab.id)}
                className={`relative py-2 whitespace-nowrap transition-colors ${
                  active ? 'text-white' : 'text-white/65 hover:text-white/90'
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute left-1/2 -translate-x-1/2 bottom-0.5 w-7 h-[3px] rounded-full bg-white" />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search ARATRADERS"
          className="pointer-events-auto min-h-[44px] min-w-[44px] flex items-center justify-center text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]"
        >
          <Search className="w-6 h-6" />
        </button>
      </header>

      {/* Stories Strip cleanly shown on the Friends tab */}
      {feedMode === 'friends' && (
        <div className="absolute top-14 inset-x-0 z-20 px-3 py-2 bg-black/75 backdrop-blur-md border-b border-white/10">
          <StoriesBar
            currentUser={currentUser}
            onRequireAuth={onRequireAuth}
            onReplyToAuthor={onReplyToStory}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* Optional Admin Announcement */}
      {announcements.length > 0 && feedMode !== 'friends' && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-20 max-w-[90%] px-3 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px] text-white flex items-center gap-1.5">
          <Megaphone className="w-3 h-3 text-[#fe2c55] shrink-0" />
          <span className="truncate">
            <strong>{announcements[0].title}:</strong> {announcements[0].body}
          </span>
        </div>
      )}

      {/* Feed Content */}
      {loading ? (
        <div className="w-full h-full flex items-center justify-center p-6">
          <div className="w-full max-w-[360px] aspect-[9/16] rounded-2xl bg-white/5 border border-white/10 animate-pulse flex items-center justify-center">
            <Film className="w-8 h-8 text-white/30" />
          </div>
        </div>
      ) : videos.length === 0 ? (
        <div className="w-full h-full flex items-center justify-center px-6">
          <div className="w-full max-w-[360px] rounded-3xl bg-white/[0.06] border border-white/10 p-8 flex flex-col items-center justify-center text-center gap-5">
            <div className="w-16 h-16 rounded-2xl bg-white/10 flex items-center justify-center text-white">
              <Film className="w-8 h-8" />
            </div>

            <div className="space-y-2 max-w-xs">
              <h2 className="text-xl font-bold text-white tracking-tight">
                {feedMode === 'following' || feedMode === 'friends'
                  ? currentUser
                    ? 'No videos from accounts you follow yet'
                    : 'Log in to see your feed'
                  : 'No videos posted yet'}
              </h2>
              <p className="text-sm text-white/65 leading-relaxed">
                {feedMode === 'following' || feedMode === 'friends'
                  ? currentUser
                    ? 'Follow real creators and their videos will show up right here.'
                    : 'Sign in with your account to follow real creators and view stories.'
                  : 'ARATRADERS only shows real videos published by real members. Be the first to post.'}
              </p>
            </div>

            {(feedMode === 'following' || feedMode === 'friends') && !currentUser ? (
              <button
                type="button"
                onClick={onRequireAuth}
                className="h-11 px-7 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold transition-colors whitespace-nowrap"
              >
                Log in or Sign up
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartUpload}
                className="h-11 px-7 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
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
                dataSaver={dataSaver}
                currentUser={currentUser}
                onToggleMute={onToggleMute}
                onRequireAuth={onRequireAuth}
                onOpenComments={onOpenComments}
                onOpenProfile={onOpenProfile}
                onSelectHashtag={onSelectHashtag}
                onStartRemix={onStartRemix}
                onOpenWallet={onOpenWallet}
                onAiPersonalize={() => void handleAiPersonalize()}
                aiBusy={aiBusy}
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
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 border border-white/15 text-white flex items-center justify-center transition-colors"
              >
                <ChevronUp className="w-5 h-5" />
              </button>
              <button
                type="button"
                disabled={activeIndex >= videos.length - 1}
                onClick={() => scrollToIndex(activeIndex + 1)}
                aria-label="Next video"
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 border border-white/15 text-white flex items-center justify-center transition-colors"
              >
                <ChevronDown className="w-5 h-5" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
