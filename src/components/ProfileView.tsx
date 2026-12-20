import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  BarChart3,
  Bookmark,
  Coins,
  Copy,
  Edit3,
  ExternalLink,
  Film,
  Heart,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Lock,
  MessageSquare,
  MoreVertical,
  Play,
  Plus,
  QrCode,
  Repeat2,
  Send,
  Shield,
  Trash2,
  Upload,
  User,
  UserPlus,
  VolumeX,
  X,
} from 'lucide-react';
import { api, formatCompactCount } from '../lib/api';
import type { PublicUser, SocialLinks, VideoItem } from '../types';
import { Avatar } from './Avatar';

interface ProfileViewProps {
  username: string | null;
  currentUser: PublicUser | null;
  canShowAdmin?: boolean;
  onBack?: () => void;
  onRequireAuth: () => void;
  onSelectVideo: (video: VideoItem, list: VideoItem[]) => void;
  onStartUpload: () => void;
  onOpenExplore: () => void;
  onOpenCreatorStudio: () => void;
  onOpenAdmin: () => void;
  onOpenSettingsPage: () => void;
  onMessageUser: (userId: string) => void;
  onOpenWallet: () => void;
  onCurrentUserUpdated: (user: PublicUser) => void;
  onNotify: (msg: string) => void;
}

export function ProfileView({
  username,
  currentUser,
  canShowAdmin = false,
  onBack,
  onRequireAuth,
  onSelectVideo,
  onStartUpload,
  onOpenExplore,
  onOpenCreatorStudio,
  onOpenAdmin,
  onOpenSettingsPage,
  onMessageUser,
  onOpenWallet,
  onCurrentUserUpdated,
  onNotify,
}: ProfileViewProps) {
  const targetUsername = username || currentUser?.username || null;
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [privateVideos, setPrivateVideos] = useState<VideoItem[]>([]);
  const [likedVideos, setLikedVideos] = useState<VideoItem[]>([]);
  const [bookmarkedVideos, setBookmarkedVideos] = useState<VideoItem[]>([]);
  const [repostedVideos, setRepostedVideos] = useState<VideoItem[]>([]);
  const [activeTab, setActiveTab] = useState<'videos' | 'saved' | 'reposts' | 'liked' | 'private'>('videos');
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const [editing, setEditing] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [otherMenuOpen, setOtherMenuOpen] = useState(false);

  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLinks, setEditLinks] = useState<SocialLinks>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  // Own Post Management Modal
  const [editingPost, setEditingPost] = useState<VideoItem | null>(null);
  const [postCaption, setPostCaption] = useState('');
  const [postCategory, setPostCategory] = useState('General');
  const [postVisibility, setPostVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [postAllowComments, setPostAllowComments] = useState(true);
  const [postAllowDownload, setPostAllowDownload] = useState(true);
  const [savingPost, setSavingPost] = useState(false);

  const isOwnProfile = Boolean(currentUser && profile && currentUser.id === profile.id);

  const loadProfile = async (uname: string) => {
    setLoading(true);
    setNotFound(false);
    try {
      const res = await api.getProfile(uname);
      setProfile(res.profile);
      setVideos(res.videos || []);
      setPrivateVideos(res.privateVideos || []);
      setLikedVideos(res.likedVideos || []);
      setBookmarkedVideos(res.bookmarkedVideos || []);
      setRepostedVideos(res.repostedVideos || []);
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!targetUsername) {
      setProfile(null);
      return;
    }
    setActiveTab('videos');
    void loadProfile(targetUsername);
  }, [targetUsername]);

  if (!targetUsername) {
    return (
      <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] flex items-center justify-center px-6 pb-20">
        <div className="max-w-sm text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-[var(--surface-1)] flex items-center justify-center mx-auto text-[var(--text-primary)]">
            <User className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">Sign in to your profile</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Upload real videos, customize your profile, message creators, and track your earnings.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="h-11 px-8 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold transition-colors"
          >
            Log in or Sign up
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[var(--surface-0)] flex items-center justify-center text-[var(--text-muted)]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] flex flex-col items-center justify-center px-6 text-center space-y-2">
        <h1 className="text-lg font-bold">Account not found</h1>
        <p className="text-sm text-[var(--text-muted)]">
          No active creator exists with username @{targetUsername}.
        </p>
      </div>
    );
  }

  const handleAvatarChange = async (file: File | null) => {
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const res = await api.uploadAvatar(file);
      setProfile(res.user);
      onCurrentUserUpdated(res.user);
      onNotify('Profile photo updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to upload avatar.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleCoverChange = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    try {
      const res = await api.uploadCover(file);
      setProfile(res.user);
      onCurrentUserUpdated(res.user);
      onNotify('Cover image updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to upload cover.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEdit(true);
    try {
      const res = await api.updateProfile({
        displayName: editName,
        bio: editBio,
        socialLinks: editLinks,
      });
      setProfile(res.user);
      onCurrentUserUpdated(res.user);
      setEditing(false);
      onNotify('Profile updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleFollowToggle = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleFollow(profile.id);
      setProfile((prev) =>
        prev ? { ...prev, isFollowing: res.following, followersCount: res.followersCount } : prev
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update follow status.');
    }
  };

  const handleMuteToggle = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleMute(profile.id);
      setProfile((prev) => (prev ? { ...prev, isMuted: res.muted } : prev));
      setOtherMenuOpen(false);
      onNotify(res.muted ? `Muted @${profile.username}` : `Unmuted @${profile.username}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update mute.');
    }
  };

  const handleBlockToggle = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleBlock(profile.id);
      setProfile((prev) => (prev ? { ...prev, isBlocked: res.blocked, isFollowing: false } : prev));
      setOtherMenuOpen(false);
      onNotify(res.blocked ? `Blocked @${profile.username}` : `Unblocked @${profile.username}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update block.');
    }
  };

  const handlePublishDraft = async (videoId: string) => {
    try {
      await api.publishDraft(videoId);
      onNotify('Draft published live.');
      if (targetUsername) void loadProfile(targetUsername);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not publish draft.');
    }
  };

  const openEditModal = () => {
    setEditName(profile.displayName);
    setEditBio(profile.bio);
    setEditLinks(profile.socialLinks || {});
    setEditing(true);
  };

  const openEditPostModal = (v: VideoItem) => {
    setEditingPost(v);
    setPostCaption(v.caption);
    setPostCategory(v.category || 'General');
    setPostVisibility(v.visibility);
    setPostAllowComments(v.allowComments);
    setPostAllowDownload(v.allowDownload);
  };

  const handleSavePostChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPost) return;
    setSavingPost(true);
    try {
      await api.updateVideo(editingPost.id, {
        caption: postCaption,
        category: postCategory,
        visibility: postVisibility,
        allowComments: postAllowComments,
        allowDownload: postAllowDownload,
      });
      setEditingPost(null);
      onNotify('Post updated permanently.');
      if (targetUsername) void loadProfile(targetUsername);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update post.');
    } finally {
      setSavingPost(false);
    }
  };

  const handleDeleteOwnPost = async (videoId: string) => {
    try {
      await api.deleteVideo(videoId);
      setEditingPost(null);
      onNotify('Post permanently deleted.');
      if (targetUsername) void loadProfile(targetUsername);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete post.');
    }
  };

  const copyProfileLink = async () => {
    const link = `${window.location.origin}/@${encodeURIComponent(profile.username)}`;
    try {
      await navigator.clipboard.writeText(link);
      onNotify('Profile link copied.');
    } catch {
      onNotify(link);
    }
  };

  const currentList =
    activeTab === 'videos'
      ? videos
      : activeTab === 'saved'
      ? bookmarkedVideos
      : activeTab === 'reposts'
      ? repostedVideos
      : activeTab === 'liked'
      ? likedVideos
      : privateVideos;

  const linkEntries = Object.entries(profile.socialLinks || {}).filter(
    ([, val]) => typeof val === 'string' && val.trim().length > 0
  );

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-24 lg:pb-12">
      <div className="max-w-4xl mx-auto">
        {/* Top Bar (Matching Screenshot 155740: Add Friend left, Settings Menu right) */}
        <header className="sticky top-0 z-20 h-13 px-3 bg-[var(--surface-0)]/95 backdrop-blur-md flex items-center justify-between">
          {isOwnProfile ? (
            <button
              type="button"
              onClick={onOpenExplore}
              aria-label="Find creators"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-primary)]"
            >
              <UserPlus className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-primary)]"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}

          <span className="text-sm font-bold truncate max-w-[180px] sm:hidden">
            {isOwnProfile ? '' : profile.displayName}
          </span>

          <div className="flex items-center gap-1">
            {isOwnProfile ? (
              <button
                type="button"
                onClick={onOpenSettingsPage}
                aria-label="Settings and privacy"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-primary)]"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setOtherMenuOpen(true)}
                aria-label="User options"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-primary)]"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
            )}
          </div>
        </header>

        {/* Optional Custom Cover Banner if user set one */}
        {profile.coverUrl && (
          <div className="mx-3 mb-3 h-32 sm:h-40 rounded-2xl overflow-hidden bg-[var(--surface-1)]">
            <img
              src={profile.coverUrl}
              alt="Profile cover"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* Centered TikTok Profile Identity Block (Matching Screenshot 155740) */}
        <div className="px-4 pt-1 pb-5 flex flex-col items-center text-center space-y-3">
          {/* Avatar + Cyan + Badge */}
          <div className="relative">
            <Avatar src={profile.avatarUrl} name={profile.displayName} size="xl" />
            {isOwnProfile && (
              <>
                <button
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  aria-label="Update profile photo"
                  className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[#20d5ec] text-white border-2 border-[var(--surface-0)] flex items-center justify-center shadow"
                >
                  {uploadingAvatar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4 stroke-[3]" />
                  )}
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleAvatarChange(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </>
            )}
          </div>

          {/* Name + inline Edit & QR buttons */}
          <div className="space-y-0.5">
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <h1 className="text-[19px] font-extrabold tracking-tight text-[var(--text-primary)] inline-flex items-center gap-1">
                {profile.displayName}
                {profile.verified && <BadgeCheck className="w-4 h-4 text-sky-500" />}
              </h1>
              {isOwnProfile && (
                <>
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="h-7 px-3 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] text-xs font-semibold text-[var(--text-primary)]"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    aria-label="Share profile QR"
                    className="w-7 h-7 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-primary)]"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
            <p className="text-[13px] text-[var(--text-muted)]">@{profile.username}</p>
          </div>

          {/* 3-Column Centered Tabular Stats */}
          <div className="flex items-center justify-center gap-6 pt-1 tabular-nums">
            <div className="min-w-[68px]">
              <p className="text-[17px] font-extrabold text-[var(--text-primary)] leading-tight">
                {formatCompactCount(profile.followingCount)}
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">Following</p>
            </div>
            <div className="w-px h-5 bg-[var(--border-subtle)]" />
            <div className="min-w-[68px]">
              <p className="text-[17px] font-extrabold text-[var(--text-primary)] leading-tight">
                {formatCompactCount(profile.followersCount)}
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">Followers</p>
            </div>
            <div className="w-px h-5 bg-[var(--border-subtle)]" />
            <div className="min-w-[68px]">
              <p className="text-[17px] font-extrabold text-[var(--text-primary)] leading-tight">
                {formatCompactCount(profile.totalLikes)}
              </p>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">Likes</p>
            </div>
          </div>

          {/* Other User Primary Actions: Follow & Message */}
          {!isOwnProfile && (
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleFollowToggle()}
                className={`h-10 min-w-[130px] px-6 rounded-lg text-sm font-semibold transition-colors ${
                  profile.isFollowing
                    ? 'bg-[var(--surface-1)] text-[var(--text-primary)]'
                    : 'bg-[#fe2c55] hover:bg-[#e8264d] text-white'
                }`}
              >
                {profile.isFollowing ? 'Following' : 'Follow'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) onRequireAuth();
                  else onMessageUser(profile.id);
                }}
                className="h-10 px-5 rounded-lg bg-[var(--surface-1)] hover:bg-[var(--surface-2)] text-sm font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
              >
                <MessageSquare className="w-4 h-4" />
                Message
              </button>
            </div>
          )}

          {/* Bio or "+ Add bio" Pill */}
          {profile.bio ? (
            <p className="text-[13px] text-[var(--text-primary)] max-w-md leading-relaxed">
              {profile.bio}
            </p>
          ) : isOwnProfile ? (
            <button
              type="button"
              onClick={openEditModal}
              className="h-8 px-4 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] text-xs font-medium text-[var(--text-primary)]"
            >
              + Add bio
            </button>
          ) : null}

          {/* Social Links */}
          {linkEntries.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {linkEntries.map(([platform, url]) => (
                <a
                  key={platform}
                  href={url.startsWith('http') ? url : `https://${url}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-[var(--text-primary)] hover:text-[#fe2c55] inline-flex items-center gap-1 capitalize"
                >
                  <ExternalLink className="w-3 h-3 text-[#fe2c55]" />
                  {platform}
                </a>
              ))}
            </div>
          )}

          {/* Own-Profile Quick Feature Shortcuts (Creator Studio, Coins Wallet, Admin) */}
          {isOwnProfile && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenCreatorStudio}
                className="h-9 px-4 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
              >
                <BarChart3 className="w-3.5 h-3.5 text-[#fe2c55]" />
                Creator Studio
              </button>
              <button
                type="button"
                onClick={onOpenWallet}
                className="h-9 px-4 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
              >
                <Coins className="w-3.5 h-3.5 text-amber-500" />
                {currentUser?.coinBalance ?? 0} Coins
              </button>
              {canShowAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="h-9 px-4 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
                >
                  <Shield className="w-3.5 h-3.5 text-[#fe2c55]" />
                  Admin
                </button>
              )}
            </div>
          )}
        </div>

        {/* 5 Icon-Only TikTok Profile Tabs (Matching Screenshot 155740) */}
        <div
          className={`grid ${
            isOwnProfile ? 'grid-cols-5' : 'grid-cols-3'
          } border-b border-[var(--border-subtle)]`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('videos')}
            aria-label="Videos"
            className={`h-11 flex items-center justify-center border-b-2 transition-colors ${
              activeTab === 'videos'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)]'
            }`}
          >
            <LayoutGrid className="w-5 h-5" />
          </button>

          {isOwnProfile && (
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              aria-label="Saved videos"
              className={`h-11 flex items-center justify-center border-b-2 transition-colors ${
                activeTab === 'saved'
                  ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              <Bookmark className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('reposts')}
            aria-label="Reposted videos"
            className={`h-11 flex items-center justify-center border-b-2 transition-colors ${
              activeTab === 'reposts'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)]'
            }`}
          >
            <Repeat2 className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('liked')}
            aria-label="Liked videos"
            className={`h-11 flex items-center justify-center border-b-2 transition-colors ${
              activeTab === 'liked'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)]'
            }`}
          >
            <Heart className="w-5 h-5" />
          </button>

          {isOwnProfile && (
            <button
              type="button"
              onClick={() => setActiveTab('private')}
              aria-label="Private videos and drafts"
              className={`h-11 flex items-center justify-center border-b-2 transition-colors ${
                activeTab === 'private'
                  ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              <Lock className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Tight 3-Column TikTok Video Grid or Clean Centered Empty State */}
        {currentList.length === 0 ? (
          <div className="py-20 px-6 text-center space-y-4">
            <Film className="w-10 h-10 text-[var(--text-muted)] opacity-45 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-[16px] font-bold text-[var(--text-primary)]">
                {activeTab === 'videos'
                  ? isOwnProfile
                    ? 'Upload your moments'
                    : 'No videos posted yet'
                  : activeTab === 'saved'
                  ? 'No saved videos'
                  : activeTab === 'reposts'
                  ? 'No reposted videos'
                  : activeTab === 'liked'
                  ? 'No liked videos'
                  : 'No private videos or drafts'}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                {activeTab === 'videos' && isOwnProfile
                  ? 'Videos you record or upload will appear right here.'
                  : 'Nothing to show here yet.'}
              </p>
            </div>
            {activeTab === 'videos' && isOwnProfile && (
              <button
                type="button"
                onClick={onStartUpload}
                className="h-10 px-7 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                <Upload className="w-4 h-4" />
                Upload now
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-0.5 sm:gap-2 sm:p-2">
            {currentList.map((video) => (
              <div key={video.id} className="relative">
                <button
                  type="button"
                  onClick={() => onSelectVideo(video, currentList)}
                  className="group relative w-full aspect-[3/4] overflow-hidden bg-black block text-left"
                >
                  {video.posterUrl ? (
                    <img
                      src={video.posterUrl}
                      alt={video.caption || 'Video'}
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
                  <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 to-transparent" />
                  {(video.status !== 'published' || video.visibility === 'private') && (
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-bold uppercase text-white">
                      {video.status !== 'published' ? video.status : 'private'}
                    </span>
                  )}
                  <div className="absolute bottom-1.5 left-2 flex items-center gap-1 text-xs font-semibold text-white tabular-nums">
                    <Play className="w-3 h-3 fill-white" />
                    <span>{formatCompactCount(video.viewsCount)}</span>
                  </div>
                </button>
                {isOwnProfile && (activeTab === 'videos' || activeTab === 'private') && (
                  <button
                    type="button"
                    onClick={() => openEditPostModal(video)}
                    aria-label="Edit post"
                    className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 hover:bg-black/90 text-white flex items-center justify-center"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
                {activeTab === 'private' && video.status !== 'published' && (
                  <button
                    type="button"
                    onClick={() => void handlePublishDraft(video.id)}
                    className="w-full h-8 bg-[#fe2c55] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Send className="w-3 h-3" /> Publish
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Other User Options Sheet (Mute / Block) */}
      {otherMenuOpen && !isOwnProfile && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center"
          onClick={() => setOtherMenuOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-[var(--surface-0)] p-5 space-y-2 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-[var(--border-subtle)] rounded-full mx-auto mb-2" />
            <button
              type="button"
              onClick={() => {
                setOtherMenuOpen(false);
                void copyProfileLink();
              }}
              className="w-full h-12 px-4 rounded-xl hover:bg-[var(--surface-1)] flex items-center gap-3 text-sm font-medium"
            >
              <Copy className="w-4 h-4" /> Copy profile link
            </button>
            <button
              type="button"
              onClick={() => void handleMuteToggle()}
              className="w-full h-12 px-4 rounded-xl hover:bg-[var(--surface-1)] flex items-center gap-3 text-sm font-medium"
            >
              <VolumeX className="w-4 h-4" />
              {profile.isMuted ? `Unmute @${profile.username}` : `Mute @${profile.username}`}
            </button>
            <button
              type="button"
              onClick={() => void handleBlockToggle()}
              className="w-full h-12 px-4 rounded-xl hover:bg-[var(--surface-1)] flex items-center gap-3 text-sm font-medium text-[#fe2c55]"
            >
              <Ban className="w-4 h-4" />
              {profile.isBlocked ? `Unblock @${profile.username}` : `Block @${profile.username}`}
            </button>
          </div>
        </div>
      )}

      {/* Share Profile QR / Link Sheet */}
      {qrOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setQrOpen(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-[var(--surface-0)] border border-[var(--border-subtle)] p-6 text-center space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end -mt-2 -mr-2">
              <button
                type="button"
                onClick={() => setQrOpen(false)}
                className="p-2 text-[var(--text-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex flex-col items-center gap-2 -mt-4">
              <Avatar src={profile.avatarUrl} name={profile.displayName} size="lg" />
              <p className="text-base font-bold">{profile.displayName}</p>
              <p className="text-xs text-[var(--text-muted)]">@{profile.username}</p>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--surface-1)] text-xs font-mono text-[var(--text-primary)] break-all">
              {window.location.origin}/@{profile.username}
            </div>
            <button
              type="button"
              onClick={() => void copyProfileLink()}
              className="w-full h-11 rounded-full bg-[#fe2c55] text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Copy className="w-4 h-4" /> Copy Profile Link
            </button>
          </div>
        </div>
      )}

      {/* Edit Profile Modal (Name, Bio, Cover Banner, Social Links) */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[var(--surface-0)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">Edit profile</h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--text-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleCoverChange(e.target.files?.[0] || null)}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingCover}
                onClick={() => coverInputRef.current?.click()}
                className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                {uploadingCover ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImagePlus className="w-4 h-4 text-[#fe2c55]" />
                )}
                {profile.coverUrl ? 'Change cover banner' : 'Add cover banner (optional)'}
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                Display name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={48}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-11 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                Bio
              </label>
              <textarea
                rows={3}
                maxLength={180}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="Tell people about your channel..."
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3 text-sm"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[var(--text-muted)]">
                Social Media Links
              </label>
              {(['website', 'instagram', 'youtube', 'x'] as const).map((field) => (
                <input
                  key={field}
                  type="url"
                  value={editLinks[field] || ''}
                  onChange={(e) =>
                    setEditLinks((prev) => ({ ...prev, [field]: e.target.value }))
                  }
                  placeholder={`https://${field === 'website' ? 'yoursite.com' : `${field}.com/yourhandle`}`}
                  className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3.5 text-xs"
                />
              ))}
            </div>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="h-10 px-4 rounded-xl bg-[var(--surface-1)] text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-10 px-6 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                Save
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Edit Own Post Modal */}
      {editingPost && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setEditingPost(null)}
        >
          <form
            onSubmit={handleSavePostChanges}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[var(--surface-0)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Manage post</h3>
              <button
                type="button"
                onClick={() => setEditingPost(null)}
                className="p-1 text-[var(--text-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                Caption &amp; #hashtags
              </label>
              <textarea
                rows={3}
                maxLength={500}
                value={postCaption}
                onChange={(e) => setPostCaption(e.target.value)}
                className="w-full rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  Visibility
                </label>
                <select
                  value={postVisibility}
                  onChange={(e) =>
                    setPostVisibility(e.target.value as 'public' | 'followers' | 'private')
                  }
                  className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-xs"
                >
                  <option value="public">Public (Worldwide)</option>
                  <option value="followers">Followers only</option>
                  <option value="private">Private (Only me)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  Category
                </label>
                <input
                  type="text"
                  value={postCategory}
                  onChange={(e) => setPostCategory(e.target.value)}
                  className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                <span>Allow comments</span>
                <input
                  type="checkbox"
                  checked={postAllowComments}
                  onChange={(e) => setPostAllowComments(e.target.checked)}
                  className="accent-[#fe2c55]"
                />
              </label>
              <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)]">
                <span>Allow download</span>
                <input
                  type="checkbox"
                  checked={postAllowDownload}
                  onChange={(e) => setPostAllowDownload(e.target.checked)}
                  className="accent-[#fe2c55]"
                />
              </label>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => void handleDeleteOwnPost(editingPost.id)}
                className="h-10 px-3.5 rounded-xl bg-rose-500/15 text-rose-500 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete post
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingPost(null)}
                  className="h-10 px-4 rounded-xl bg-[var(--surface-1)] text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPost}
                  className="h-10 px-5 rounded-xl bg-[#fe2c55] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {savingPost ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
