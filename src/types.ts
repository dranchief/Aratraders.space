export type UserRole = 'user' | 'creator' | 'moderator' | 'admin' | 'super_admin';
export type AccountStatus = 'active' | 'suspended' | 'banned' | 'deleted';

export interface SocialLinks {
  website?: string;
  instagram?: string;
  youtube?: string;
  x?: string;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  coverUrl?: string | null;
  socialLinks?: SocialLinks;
  verified: boolean;
  role: UserRole;
  status: AccountStatus;
  privateAccount?: boolean;
  allowMessages?: 'everyone' | 'followers' | 'none';
  premiumTier?: 'free' | 'plus';
  monetizationEnabled?: boolean;
  followersCount: number;
  followingCount: number;
  totalLikes: number;
  videosCount: number;
  profileVisits?: number;
  isFollowing?: boolean;
  isBlocked?: boolean;
  isMuted?: boolean;
  isOnline?: boolean;
  createdAt: number;
  email?: string;
  phone?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  twoFactorEnabled?: boolean;
  coinBalance?: number;
  creatorEarningsCoins?: number;
}

export interface VideoItem {
  id: string;
  caption: string;
  soundTitle: string;
  hashtags: string[];
  category: string;
  videoUrl: string;
  posterUrl: string | null;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  visibility: 'public' | 'followers' | 'private';
  status: 'published' | 'draft' | 'scheduled' | 'removed';
  scheduledAt?: number | null;
  allowDownload: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  allowComments: boolean;
  duetOfVideoId?: string | null;
  stitchOfVideoId?: string | null;
  filterPreset?: string;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  rotationDeg?: number;
  cropAspect?: '9:16' | '1:1' | '4:5' | '16:9';
  speedRate?: number;
  overlayText?: string;
  textAnimation?: 'none' | 'bounce' | 'pulse' | 'slide';
  stickerOverlay?: string;
  subtitles?: string;
  originalVolume?: number;
  musicVolume?: number;
  voiceOverUrl?: string | null;
  soundStartSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  country?: string;
  language?: string;
  isSponsored?: boolean;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  bookmarksCount: number;
  repostsCount: number;
  sharesCount: number;
  isLiked: boolean;
  isBookmarked: boolean;
  isReposted: boolean;
  isOwner: boolean;
  createdAt: number;
  updatedAt?: number;
  author: PublicUser;
}

export interface SoundLibraryItem {
  title: string;
  videosCount: number;
  totalLikes: number;
  sampleVideoId: string;
  sampleVideoUrl: string;
  samplePosterUrl: string | null;
  creatorUsername: string;
  creatorDisplayName: string;
  durationSec: number;
  isSaved: boolean;
  isRecent: boolean;
}

export interface UploadProgressInfo {
  percent: number;
  phase: 'uploading' | 'processing' | 'publishing';
  uploadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
}

export interface DatabaseBackupItem {
  filename: string;
  sizeBytes: number;
  createdAt: number;
}

export interface StorageHealthSummary {
  externalDataRootConfigured: boolean;
  schemaVersion: number;
  dbSizeBytes: number;
  usersCount: number;
  videosCount: number;
  uploadRecordsCount: number;
  missingMediaCount: number;
  mediaStats: {
    videos: { files: number; bytes: number };
    posters: { files: number; bytes: number };
    voiceovers: { files: number; bytes: number };
    avatars: { files: number; bytes: number };
    gifts?: { files: number; bytes: number };
  };
  backupsCount: number;
  latestBackupAt: number | null;
  backups: DatabaseBackupItem[];
}

export interface CommentItem {
  id: string;
  videoId: string;
  parentId?: string | null;
  text: string;
  likesCount: number;
  isLiked: boolean;
  createdAt: number;
  canDelete: boolean;
  author: PublicUser;
}

export interface StoryItem {
  id: string;
  type: 'photo' | 'video' | 'text';
  mediaUrl: string | null;
  mimeType: string | null;
  textContent: string;
  bgGradient: string;
  soundTitle: string;
  visibility: 'public' | 'followers';
  viewsCount: number;
  hasViewed: boolean;
  viewers: PublicUser[];
  reactions: Array<{ userId: string; emoji: string; createdAt: number }>;
  createdAt: number;
  expiresAt: number;
  isOwner: boolean;
  author: PublicUser;
}

export interface UserPreferences {
  language: 'en' | 'sw';
  autoPlayNext: boolean;
  autoCaptions: boolean;
  defaultQuality: 'auto' | 'high' | 'saver';
  restrictedMode: boolean;
  showOnlineStatus: boolean;
  reducedMotion: boolean;
  defaultAllowComments: boolean;
  defaultAllowDuet: boolean;
  defaultAllowStitch: boolean;
  defaultAllowDownload: boolean;
  commentFilterWords: string[];
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyFollows: boolean;
  notifyMessages: boolean;
  notifyLive: boolean;
  notifyGifts: boolean;
  giftSoundEffects: boolean;
}

export interface LiveViewerItem {
  user: PublicUser;
  giftsCoins: number;
  rank: number | null;
  isGuest: boolean;
  isModerator: boolean;
}

export interface LiveEndReport {
  roomId: string;
  durationSec: number;
  totalViewers: number;
  peakViewers: number;
  totalLikes: number;
  totalComments: number;
  totalGiftsCoins: number;
  eligibleEarningsCoins: number;
  sharesCount: number;
}

export interface LiveRoomItem {
  id: string;
  hostId: string;
  title: string;
  category: string;
  status: 'live' | 'ended';
  pinnedMessage: string;
  pkOpponentId: string | null;
  pkHostScore: number;
  pkOpponentScore: number;
  pkEndsAt?: number | null;
  moderatorIds: string[];
  mutedUserIds: string[];
  blockedUserIds: string[];
  guestIds: string[];
  guestRequests?: string[];
  likesCount?: number;
  sharesCount?: number;
  totalComments?: number;
  goalTitle?: string;
  goalTarget?: number;
  goalProgress?: number;
  goalUnit?: 'gifts' | 'coins' | 'likes';
  allowComments?: boolean;
  allowGifts?: boolean;
  allowGuests?: boolean;
  allowPk?: boolean;
  slowModeSec?: number;
  blockedWords?: string[];
  dailyRank?: number | null;
  activeViewerAvatars?: Array<{ id: string; username: string; displayName: string; avatarUrl: string | null }>;
  peakViewers: number;
  viewerCount: number;
  totalGiftsCoins: number;
  replayVideoId: string | null;
  createdAt: number;
  endedAt: number | null;
  host: PublicUser;
  pkOpponent: PublicUser | null;
  isHost: boolean;
  isModerator: boolean;
}

export interface LiveMessageItem {
  id: string;
  roomId: string;
  senderId: string;
  text: string;
  type: 'chat' | 'gift' | 'system';
  giftName?: string;
  giftCoins?: number;
  createdAt: number;
  sender: PublicUser | null;
}

export interface ConversationItem {
  id: string;
  isGroup: boolean;
  title: string;
  participantIds: string[];
  acceptedByIds: string[];
  isRequest: boolean;
  unreadCount: number;
  participants: PublicUser[];
  lastMessage: {
    id: string;
    senderId: string;
    text: string;
    mediaType: 'image' | 'video' | 'voice' | null;
    createdAt: number;
  } | null;
  updatedAt: number;
}

export interface DirectMessageItem {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  mediaType?: 'image' | 'video' | 'voice' | null;
  mediaUrl?: string | null;
  reactions: Array<{ userId: string; emoji: string }>;
  readByIds: string[];
  deleted: boolean;
  createdAt: number;
  sender: PublicUser | null;
}

export type GiftCategory = 'basic' | 'premium' | 'super' | 'seasonal' | 'custom';
export type GiftAnimationStyle = 'basic' | 'premium' | 'super' | 'cosmic';
export type GiftDisplayStyle = 'pill' | 'banner' | 'fullscreen';
export type GiftRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export interface GiftItem {
  id: string;
  name: string;
  icon: string;
  coinCost: number;
  animationType: 'sparkle' | 'burst' | 'crown' | 'rocket';
  category?: GiftCategory;
  thumbnailUrl?: string | null;
  animationAssetUrl?: string | null;
  soundAssetUrl?: string | null;
  animationStyle?: GiftAnimationStyle;
  effectKey?: string;
  durationMs?: number;
  priority?: number;
  displayStyle?: GiftDisplayStyle;
  rarity?: GiftRarity;
  eventTag?: string | null;
  startsAt?: number | null;
  endsAt?: number | null;
  sortOrder?: number;
  enabled: boolean;
}

export interface LiveGiftEventItem {
  eventId: string;
  id?: string;
  roomId: string;
  senderId: string;
  recipientId: string;
  giftId: string;
  giftName: string;
  giftIcon: string;
  giftCategory: GiftCategory;
  animationStyle: GiftAnimationStyle;
  effectKey: string;
  displayStyle: GiftDisplayStyle;
  rarity: GiftRarity;
  durationMs: number;
  priority: number;
  thumbnailUrl?: string | null;
  animationAssetUrl?: string | null;
  soundAssetUrl?: string | null;
  quantity: number;
  unitCoinCost: number;
  totalCoins: number;
  creatorEarningsCoins?: number;
  comboCount: number;
  comboKey: string;
  supporterRank?: number | null;
  createdAt: number;
  sender: PublicUser | null;
  isLocalPreview?: boolean;
}

export interface GiftAnalyticsResponse {
  summary: {
    totalGiftEvents: number;
    totalGiftQuantity: number;
    totalCoinsVolume: number;
    creatorEarningsCoins: number;
    platformCommissionCoins: number;
    activeCatalogCount: number;
    totalCatalogCount: number;
  };
  topGifts: Array<{
    giftId: string;
    giftName: string;
    giftIcon: string;
    totalQuantity: number;
    totalCoins: number;
    creatorEarningsCoins: number;
    platformCommissionCoins: number;
    eventsCount: number;
  }>;
}

export interface CoinPack {
  id: string;
  coins: number;
  priceUsdCents: number;
  label: string;
}

export interface WalletTransaction {
  id: string;
  userId: string;
  username?: string;
  type: string;
  coinsDelta: number;
  amountUsdCents?: number;
  status: 'completed' | 'pending' | 'rejected';
  note: string;
  createdAt: number;
}

export interface PayoutRequestItem {
  id: string;
  creatorId: string;
  creatorUsername?: string;
  coinsAmount: number;
  usdCents: number;
  method: string;
  destination: string;
  status: 'pending' | 'approved' | 'rejected';
  note?: string;
  createdAt: number;
}

export interface NotificationItem {
  id: string;
  type:
    | 'like'
    | 'comment'
    | 'reply'
    | 'mention'
    | 'follow'
    | 'share'
    | 'repost'
    | 'message'
    | 'live_invite'
    | 'gift'
    | 'earnings'
    | 'verification'
    | 'security';
  read: boolean;
  createdAt: number;
  text?: string;
  commentText?: string;
  videoId?: string;
  roomId?: string;
  conversationId?: string;
  videoPosterUrl?: string | null;
  actor: PublicUser;
}

export interface SessionInfo {
  id: string;
  deviceLabel: string;
  ip: string;
  createdAt: number;
  lastActiveAt: number;
  current: boolean;
}

export interface HashtagStat {
  tag: string;
  count: number;
}

export type AppView =
  | 'foryou'
  | 'following'
  | 'friends'
  | 'live'
  | 'explore'
  | 'search'
  | 'upload'
  | 'messages'
  | 'inbox'
  | 'creator'
  | 'admin'
  | 'settings'
  | 'profile';
