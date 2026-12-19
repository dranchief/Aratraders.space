import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Ban,
  Bookmark,
  Camera,
  Coins,
  Edit3,
  ExternalLink,
  Film,
  Heart,
  ImagePlus,
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Repeat2,
  Send,
  Settings,
  Upload,
  User,
  VolumeX,
  X,
} from 'lucide-react';
import { api, formatCompactCount } from '../lib/api';
import type { PublicUser, SocialLinks, VideoItem } from '../types';
import { Avatar } from './Avatar';

interface ProfileViewProps {
  username: string | null;
  currentUser: PublicUser | null;
  onRequireAuth: () => void;
  onSelectVideo: (video: VideoItem, list: VideoItem[]) => void;
  onStartUpload: () => void;
  onMessageUser: (userId: string) => void;
  onOpenSettings: () => void;
  onOpenWallet: () => void;
  onCurrentUserUpdated: (user: PublicUser) => void;
  onLogout: () => void;
  onNotify: (msg: string) => void;
}

export function ProfileView({
  username,
  currentUser,
  onRequireAuth,
  onSelectVideo,
  onStartUpload,
  onMessageUser,
  onOpenSettings,
  onOpenWallet,
  onCurrentUserUpdated,
  onLogout,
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
  const [activeTab, setActiveTab] = useState<'videos' | 'reposts' | 'liked' | 'saved' | 'private'>('videos');
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editLinks, setEditLinks] = useState<SocialLinks>({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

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
      <div className="max-w-xl mx-auto px-6 py-24 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center mx-auto text-[var(--text-primary)]">
          <User className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">Your Profile</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Sign in or create an account to upload videos, customize your cover & links, manage security, and save favorites.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="h-12 px-6 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold transition-colors"
        >
          Log in or Sign up
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-24 flex items-center justify-center text-[var(--text-muted)]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  if (notFound || !profile) {
    return (
      <div className="max-w-xl mx-auto px-6 py-24 text-center space-y-2">
        <h1 className="text-xl font-bold text-[var(--text-primary)]">Account not found</h1>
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

  const currentList =
    activeTab === 'videos'
      ? videos
      : activeTab === 'reposts'
      ? repostedVideos
      : activeTab === 'liked'
      ? likedVideos
      : activeTab === 'saved'
      ? bookmarkedVideos
      : privateVideos;

  const linkEntries = Object.entries(profile.socialLinks || {}).filter(
    ([, val]) => typeof val === 'string' && val.trim().length > 0
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 py-6 pb-24 lg:pb-12 space-y-6">
      {/* Cover Banner */}
      <div className="relative h-36 sm:h-48 rounded-2xl overflow-hidden bg-gradient-to-r from-[#fe2c55]/25 via-[var(--surface-2)] to-sky-500/20 border border-[var(--border-subtle)]">
        {profile.coverUrl && (
          <img
            src={profile.coverUrl}
            alt="Profile cover"
            className="w-full h-full object-cover"
          />
        )}
        {isOwnProfile && (
          <>
            <button
              type="button"
              disabled={uploadingCover}
              onClick={() => coverInputRef.current?.click()}
              className="absolute bottom-3 right-3 h-9 px-3 rounded-xl bg-black/65 hover:bg-black/80 text-white text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-sm"
            >
              {uploadingCover ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" />
              )}
              Change Cover
            </button>
            <input
              ref={coverInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleCoverChange(e.target.files?.[0] || null)}
              className="hidden"
            />
          </>
        )}
      </div>

      {/* Creator Header */}
      <div className="flex flex-col sm:flex-row sm:items-start gap-5 -mt-12 sm:-mt-10 px-2">
        <div className="relative w-24 h-24 shrink-0 rounded-full ring-4 ring-[var(--surface-0)] bg-[var(--surface-1)]">
          <Avatar src={profile.avatarUrl} name={profile.displayName} size="xl" />
          {isOwnProfile && (
            <>
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => avatarInputRef.current?.click()}
                aria-label="Upload profile photo"
                className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-center shadow-lg"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Camera className="w-4 h-4" />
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

        <div className="flex-1 min-w-0 space-y-3 sm:pt-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight inline-flex items-center gap-1.5">
                {profile.displayName}
                {profile.verified && <BadgeCheck className="w-5 h-5 text-sky-400" />}
              </h1>
              <div className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                <span>@{profile.username}</span>
                {profile.privateAccount && <Lock className="w-3.5 h-3.5" />}
                {profile.role !== 'user' && (
                  <span className="px-2 py-0.5 rounded bg-[var(--surface-2)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-primary)]">
                    {profile.role.replace('_', ' ')}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isOwnProfile ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditName(profile.displayName);
                      setEditBio(profile.bio);
                      setEditLinks(profile.socialLinks || {});
                      setEditing(true);
                    }}
                    className="h-10 px-3.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={onOpenWallet}
                    className="h-10 px-3.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-xs font-semibold text-amber-400 inline-flex items-center gap-1.5"
                  >
                    <Coins className="w-3.5 h-3.5" />
                    {currentUser?.coinBalance ?? 0} Coins
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="h-10 px-3.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Security
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="h-10 px-3.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-muted)] inline-flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Log out
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void handleFollowToggle()}
                    className={`h-10 px-5 rounded-xl text-sm font-semibold transition-colors ${
                      profile.isFollowing
                        ? 'bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]'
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
                    className="h-10 px-3.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Message
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleMuteToggle()}
                    aria-label="Mute user"
                    className={`h-10 w-10 rounded-xl border border-[var(--border-subtle)] flex items-center justify-center ${
                      profile.isMuted
                        ? 'bg-amber-500/20 text-amber-400'
                        : 'bg-[var(--surface-1)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <VolumeX className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleBlockToggle()}
                    aria-label="Block user"
                    className={`h-10 w-10 rounded-xl border border-[var(--border-subtle)] flex items-center justify-center ${
                      profile.isBlocked
                        ? 'bg-[#fe2c55]/20 text-[#fe2c55]'
                        : 'bg-[var(--surface-1)] text-[var(--text-muted)] hover:text-[#fe2c55]'
                    }`}
                  >
                    <Ban className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-6 text-sm tabular-nums">
            <div>
              <span className="font-bold text-[var(--text-primary)]">
                {formatCompactCount(profile.followingCount)}
              </span>{' '}
              <span className="text-[var(--text-muted)]">Following</span>
            </div>
            <div>
              <span className="font-bold text-[var(--text-primary)]">
                {formatCompactCount(profile.followersCount)}
              </span>{' '}
              <span className="text-[var(--text-muted)]">Followers</span>
            </div>
            <div>
              <span className="font-bold text-[var(--text-primary)]">
                {formatCompactCount(profile.totalLikes)}
              </span>{' '}
              <span className="text-[var(--text-muted)]">Likes</span>
            </div>
          </div>

          {profile.bio && (
            <p className="text-sm text-[var(--text-primary)] max-w-xl leading-relaxed">{profile.bio}</p>
          )}

          {linkEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {linkEntries.map(([platform, url]) => (
                <a
                  key={platform}
                  href={url.startsWith('http') ? url : `https://${url}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[#fe2c55] inline-flex items-center gap-1 capitalize"
                >
                  <ExternalLink className="w-3 h-3 text-[#fe2c55]" />
                  {platform}
                </a>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-[var(--border-subtle)] flex items-center gap-5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setActiveTab('videos')}
          className={`min-h-[44px] pb-3 text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeTab === 'videos'
              ? 'border-[#fe2c55] text-[var(--text-primary)]'
              : 'border-transparent text-[var(--text-muted)]'
          }`}
        >
          <Film className="w-4 h-4" />
          Videos <span className="text-xs opacity-60 tabular-nums">{videos.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('reposts')}
          className={`min-h-[44px] pb-3 text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeTab === 'reposts'
              ? 'border-[#fe2c55] text-[var(--text-primary)]'
              : 'border-transparent text-[var(--text-muted)]'
          }`}
        >
          <Repeat2 className="w-4 h-4" />
          Reposts <span className="text-xs opacity-60 tabular-nums">{repostedVideos.length}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('liked')}
          className={`min-h-[44px] pb-3 text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            activeTab === 'liked'
              ? 'border-[#fe2c55] text-[var(--text-primary)]'
              : 'border-transparent text-[var(--text-muted)]'
          }`}
        >
          <Heart className="w-4 h-4" />
          Liked <span className="text-xs opacity-60 tabular-nums">{likedVideos.length}</span>
        </button>
        {isOwnProfile && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`min-h-[44px] pb-3 text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'saved'
                  ? 'border-[#fe2c55] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              <Bookmark className="w-4 h-4" />
              Saved <span className="text-xs opacity-60 tabular-nums">{bookmarkedVideos.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('private')}
              className={`min-h-[44px] pb-3 text-sm font-semibold border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'private'
                  ? 'border-[#fe2c55] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              <Lock className="w-4 h-4" />
              Private & Drafts{' '}
              <span className="text-xs opacity-60 tabular-nums">{privateVideos.length}</span>
            </button>
          </>
        )}
      </div>

      {/* Video Grid */}
      {currentList.length === 0 ? (
        <div className="py-20 px-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-center space-y-4">
          <Film className="w-9 h-9 text-[var(--text-muted)] opacity-50 mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              {activeTab === 'videos'
                ? 'No videos uploaded yet'
                : activeTab === 'reposts'
                ? 'No reposted videos yet'
                : activeTab === 'liked'
                ? 'No liked videos yet'
                : activeTab === 'saved'
                ? 'No saved videos yet'
                : 'No private videos or drafts'}
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              {activeTab === 'videos' && isOwnProfile
                ? 'Your published videos will show up here.'
                : 'Nothing here yet.'}
            </p>
          </div>
          {activeTab === 'videos' && isOwnProfile && (
            <button
              type="button"
              onClick={onStartUpload}
              className="h-11 px-5 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Upload className="w-4 h-4" />
              Upload first video
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {currentList.map((video) => (
            <div key={video.id} className="space-y-1.5">
              <button
                type="button"
                onClick={() => onSelectVideo(video, currentList)}
                className="group relative w-full aspect-[9/16] rounded-xl overflow-hidden bg-black border border-[var(--border-subtle)] text-left"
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
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 to-transparent" />
                {(video.status === 'draft' || video.status === 'scheduled' || video.visibility === 'private') && (
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/75 text-[10px] font-bold uppercase text-white">
                    {video.status !== 'published' ? video.status : 'private'}
                  </span>
                )}
                <div className="absolute bottom-2 left-2.5 flex items-center gap-1 text-xs font-semibold text-white tabular-nums">
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>{formatCompactCount(video.viewsCount)}</span>
                </div>
              </button>
              {activeTab === 'private' && video.status !== 'published' && (
                <button
                  type="button"
                  onClick={() => void handlePublishDraft(video.id)}
                  className="w-full h-8 rounded-lg bg-[#fe2c55] hover:bg-[#e8264d] text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                >
                  <Send className="w-3 h-3" /> Publish Now
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Edit Profile Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto bg-[var(--surface-1)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[var(--text-primary)]">Edit profile</h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--text-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                Display name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={48}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">Bio</label>
              <textarea
                rows={3}
                maxLength={180}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                placeholder="Tell people about your channel..."
                className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] p-3.5 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[var(--text-muted)]">
                Social Media Links (optional)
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
                  className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-xs text-[var(--text-primary)]"
                />
              ))}
            </div>
            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="h-10 px-4 rounded-xl bg-[var(--surface-2)] text-sm text-[var(--text-primary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="h-10 px-5 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-sm font-semibold text-white inline-flex items-center gap-2"
              >
                {savingEdit && <Loader2 className="w-4 h-4 animate-spin" />}
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
