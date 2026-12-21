import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export type UserRole = 'user' | 'creator' | 'moderator' | 'admin' | 'super_admin';
export type AccountStatus = 'active' | 'suspended' | 'banned' | 'deleted';

export interface SocialLinks {
  website?: string;
  instagram?: string;
  youtube?: string;
  x?: string;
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

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  language: 'en',
  autoPlayNext: true,
  autoCaptions: false,
  defaultQuality: 'auto',
  restrictedMode: false,
  showOnlineStatus: true,
  reducedMotion: false,
  defaultAllowComments: true,
  defaultAllowDuet: true,
  defaultAllowStitch: true,
  defaultAllowDownload: true,
  commentFilterWords: [],
  notifyLikes: true,
  notifyComments: true,
  notifyFollows: true,
  notifyMessages: true,
  notifyLive: true,
  notifyGifts: true,
  giftSoundEffects: true,
};

export interface UserRecord {
  id: string;
  firebaseUid?: string | null;
  username: string;
  displayName: string;
  email: string;
  phone?: string | null;
  passwordHash: string;
  emailVerified: boolean;
  phoneVerified: boolean;
  twoFactorEnabled: boolean;
  twoFactorCodeHash?: string | null;
  role: UserRole;
  status: AccountStatus;
  deletedAt?: number | null;
  bio: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  socialLinks: SocialLinks;
  verified: boolean;
  privateAccount: boolean;
  allowMessages: 'everyone' | 'followers' | 'none';
  preferences?: UserPreferences;
  profileVisits: number;
  coinBalance: number;
  creatorEarningsCoins: number;
  monetizationEnabled: boolean;
  premiumTier: 'free' | 'plus';
  savedSounds?: string[];
  recentSounds?: string[];
  favoriteGiftIds?: string[];
  recentGiftIds?: string[];
  createdAt: number;
}

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  coverUrl: string | null;
  socialLinks: SocialLinks;
  verified: boolean;
  role: UserRole;
  status: AccountStatus;
  privateAccount: boolean;
  allowMessages: 'everyone' | 'followers' | 'none';
  premiumTier: 'free' | 'plus';
  monetizationEnabled: boolean;
  followersCount: number;
  followingCount: number;
  totalLikes: number;
  videosCount: number;
  profileVisits: number;
  isFollowing?: boolean;
  isBlocked?: boolean;
  isMuted?: boolean;
  isOnline?: boolean;
  createdAt: number;
  // Owner-only fields included strictly when viewerId === user.id
  email?: string;
  phone?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  twoFactorEnabled?: boolean;
  coinBalance?: number;
  creatorEarningsCoins?: number;
}

export interface SessionRecord {
  id: string;
  tokenHash: string;
  userId: string;
  deviceLabel: string;
  ip: string;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
}

export interface VideoRecord {
  id: string;
  authorId: string;
  caption: string;
  soundTitle: string;
  hashtags: string[];
  category: string;
  videoFilename: string;
  posterFilename: string | null;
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
  speedRate?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  rotationDeg?: number;
  cropAspect?: '9:16' | '1:1' | '4:5' | '16:9';
  overlayText?: string;
  textAnimation?: 'none' | 'bounce' | 'pulse' | 'slide';
  stickerOverlay?: string;
  subtitles?: string;
  trimStartSec?: number;
  trimEndSec?: number;
  originalVolume?: number;
  musicVolume?: number;
  voiceOverFilename?: string | null;
  soundStartSec?: number;
  country?: string;
  language?: string;
  idempotencyKey?: string | null;
  uploadVerifiedAt?: number | null;
  updatedAt?: number | null;
  isSponsored?: boolean;
  viewsCount: number;
  sharesCount: number;
  createdAt: number;
}

export interface UploadRecord {
  id: string;
  userId: string;
  videoId: string | null;
  filename: string;
  sizeBytes: number;
  mimeType: string;
  status: 'verified' | 'failed' | 'deleted';
  createdAt: number;
}

export interface CommentRecord {
  id: string;
  videoId: string;
  authorId: string;
  parentId?: string | null;
  text: string;
  likedByIds: string[];
  createdAt: number;
}

export interface StoryRecord {
  id: string;
  authorId: string;
  type: 'photo' | 'video' | 'text';
  mediaFilename: string | null;
  mimeType: string | null;
  textContent: string;
  bgGradient: string;
  soundTitle: string;
  visibility: 'public' | 'followers';
  viewerIds: string[];
  reactions: Array<{ userId: string; emoji: string; createdAt: number }>;
  createdAt: number;
  expiresAt: number;
}

export interface LiveRoomRecord {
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
  uniqueViewerIds?: string[];
  supporterTotals?: Record<string, number>;
  peakViewers: number;
  totalGiftsCoins: number;
  replayVideoId: string | null;
  createdAt: number;
  endedAt: number | null;
}

export interface LiveMessageRecord {
  id: string;
  roomId: string;
  senderId: string;
  text: string;
  type: 'chat' | 'gift' | 'system';
  giftName?: string;
  giftCoins?: number;
  createdAt: number;
}

export interface ConversationRecord {
  id: string;
  isGroup: boolean;
  title: string;
  participantIds: string[];
  acceptedByIds: string[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface DirectMessageRecord {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  mediaType?: 'image' | 'video' | 'voice' | null;
  mediaFilename?: string | null;
  reactions: Array<{ userId: string; emoji: string }>;
  readByIds: string[];
  deleted: boolean;
  createdAt: number;
}

export type GiftCategory = 'basic' | 'premium' | 'super' | 'seasonal' | 'custom';
export type GiftAnimationStyle = 'basic' | 'premium' | 'super' | 'cosmic';
export type GiftDisplayStyle = 'pill' | 'banner' | 'fullscreen';
export type GiftRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic';

export interface GiftItemRecord {
  id: string;
  name: string;
  icon: string;
  coinCost: number;
  animationType: 'sparkle' | 'burst' | 'crown' | 'rocket';
  category: GiftCategory;
  thumbnailUrl?: string | null;
  animationAssetUrl?: string | null;
  soundAssetUrl?: string | null;
  animationStyle: GiftAnimationStyle;
  effectKey: string;
  durationMs: number;
  priority: number;
  displayStyle: GiftDisplayStyle;
  rarity: GiftRarity;
  eventTag?: string | null;
  startsAt?: number | null;
  endsAt?: number | null;
  sortOrder?: number;
  enabled: boolean;
}

export interface LiveGiftEventRecord {
  id: string;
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
  creatorEarningsCoins: number;
  platformCommissionCoins: number;
  comboCount: number;
  comboKey: string;
  txId: string;
  createdAt: number;
}

export interface WalletTransactionRecord {
  id: string;
  userId: string;
  type:
    | 'coin_purchase'
    | 'gift_sent'
    | 'gift_received'
    | 'payout_request'
    | 'payout_approved'
    | 'payout_rejected'
    | 'subscription'
    | 'admin_adjustment';
  coinsDelta: number;
  amountUsdCents?: number;
  targetUserId?: string | null;
  roomId?: string | null;
  videoId?: string | null;
  giftId?: string | null;
  status: 'completed' | 'pending' | 'rejected';
  note: string;
  createdAt: number;
}

export interface PayoutRequestRecord {
  id: string;
  creatorId: string;
  coinsAmount: number;
  usdCents: number;
  method: string;
  destination: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string | null;
  reviewedAt?: number | null;
  note?: string;
  createdAt: number;
}

export interface NotificationRecord {
  id: string;
  recipientId: string;
  actorId: string;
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
  videoId?: string;
  roomId?: string;
  conversationId?: string;
  text?: string;
  read: boolean;
  createdAt: number;
}

export interface ReportRecord {
  id: string;
  targetType: 'video' | 'user' | 'conversation' | 'live' | 'support';
  targetId: string;
  videoId?: string;
  reporterId: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  aiModerationSummary?: string;
  resolvedBy?: string | null;
  createdAt: number;
}

export interface VerificationCodeRecord {
  id: string;
  userId: string;
  purpose: 'email_verify' | 'phone_otp' | 'password_reset' | 'two_factor' | 'account_recovery';
  codeHash: string;
  target: string;
  expiresAt: number;
  used: boolean;
  createdAt: number;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  ip: string;
  createdAt: number;
}

export interface PlatformAnnouncement {
  id: string;
  title: string;
  body: string;
  ctaLabel?: string;
  active: boolean;
  createdAt: number;
}

export interface PlatformSettings {
  categories: string[];
  featuredHashtags: string[];
  announcements: PlatformAnnouncement[];
  coinRateUsdCentsPer100: number;
  creatorSharePercent: number;
  maxVideoDurationSec: number;
}

export interface PlatformDatabase {
  version: number;
  users: UserRecord[];
  sessions: SessionRecord[];
  videos: VideoRecord[];
  uploadRecords: UploadRecord[];
  comments: CommentRecord[];
  likes: Array<{ userId: string; videoId: string; createdAt: number }>;
  bookmarks: Array<{ userId: string; videoId: string; createdAt: number }>;
  reposts: Array<{ userId: string; videoId: string; createdAt: number }>;
  follows: Array<{ followerId: string; followingId: string; createdAt: number }>;
  blocks: Array<{ blockerId: string; targetId: string; createdAt: number }>;
  mutes: Array<{ muterId: string; targetId: string; createdAt: number }>;
  searchHistory: Array<{ userId: string; query: string; createdAt: number }>;
  stories: StoryRecord[];
  liveRooms: LiveRoomRecord[];
  liveMessages: LiveMessageRecord[];
  liveGiftEvents: LiveGiftEventRecord[];
  conversations: ConversationRecord[];
  directMessages: DirectMessageRecord[];
  gifts: GiftItemRecord[];
  transactions: WalletTransactionRecord[];
  payoutRequests: PayoutRequestRecord[];
  notifications: NotificationRecord[];
  reports: ReportRecord[];
  verificationCodes: VerificationCodeRecord[];
  auditLogs: AuditLogRecord[];
  settings: PlatformSettings;
}

const configuredDataDir = String(process.env.ARATRADERS_DATA_DIR || '').trim();
export const DATA_ROOT = configuredDataDir ? path.resolve(configuredDataDir) : process.cwd();
export const IS_EXTERNAL_DATA_ROOT = Boolean(configuredDataDir);
export const STORAGE_ROOT = path.join(DATA_ROOT, 'storage');
export const BACKUPS_DIR = path.join(STORAGE_ROOT, 'backups');
export const UPLOADS_ROOT = path.join(DATA_ROOT, 'uploads');
export const VIDEOS_DIR = path.join(UPLOADS_ROOT, 'videos');
export const POSTERS_DIR = path.join(UPLOADS_ROOT, 'posters');
export const VOICEOVERS_DIR = path.join(UPLOADS_ROOT, 'voiceovers');
export const AVATARS_DIR = path.join(UPLOADS_ROOT, 'avatars');
export const COVERS_DIR = path.join(UPLOADS_ROOT, 'covers');
export const STORIES_DIR = path.join(UPLOADS_ROOT, 'stories');
export const MESSAGES_DIR = path.join(UPLOADS_ROOT, 'messages');
export const CHUNKS_DIR = path.join(UPLOADS_ROOT, 'chunks');
export const GIFTS_DIR = path.join(UPLOADS_ROOT, 'gifts');

const DB_FILE = path.join(STORAGE_ROOT, 'db.json');
const DB_BAK_FILE = `${DB_FILE}.bak`;
let lastAutoBackupAt = 0;

const DEFAULT_GIFTS: GiftItemRecord[] = [
  // ── BASIC GIFTS ──────────────────────────────────────────────────────────
  { id: 'gift_rose', name: 'Rose', icon: '🌹', coinCost: 1, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'rose', durationMs: 2800, priority: 10, displayStyle: 'pill', rarity: 'common', sortOrder: 1, enabled: true },
  { id: 'gift_heart', name: 'Heart', icon: '❤️', coinCost: 5, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'heart', durationMs: 2800, priority: 12, displayStyle: 'pill', rarity: 'common', sortOrder: 2, enabled: true },
  { id: 'gift_like', name: 'Like', icon: '👍', coinCost: 5, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'like', durationMs: 2600, priority: 11, displayStyle: 'pill', rarity: 'common', sortOrder: 3, enabled: true },
  { id: 'gift_finger_heart', name: 'Finger Heart', icon: '🫰', coinCost: 10, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'finger_heart', durationMs: 2800, priority: 13, displayStyle: 'pill', rarity: 'common', sortOrder: 4, enabled: true },
  { id: 'gift_flower_single', name: 'Flower', icon: '🌸', coinCost: 10, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'flower', durationMs: 2800, priority: 13, displayStyle: 'pill', rarity: 'common', sortOrder: 5, enabled: true },
  { id: 'gift_coffee', name: 'Coffee', icon: '☕', coinCost: 15, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'coffee', durationMs: 2900, priority: 14, displayStyle: 'pill', rarity: 'common', sortOrder: 6, enabled: true },
  { id: 'gift_hand', name: 'Wave', icon: '👋', coinCost: 15, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'wave', durationMs: 2800, priority: 14, displayStyle: 'pill', rarity: 'common', sortOrder: 7, enabled: true },
  { id: 'gift_hand_heart', name: 'Hand Heart', icon: '🫶', coinCost: 15, animationType: 'sparkle', category: 'basic', animationStyle: 'basic', effectKey: 'hand_heart', durationMs: 2900, priority: 15, displayStyle: 'pill', rarity: 'common', sortOrder: 8, enabled: true },
  { id: 'gift_chocolate', name: 'Chocolate', icon: '🍫', coinCost: 20, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'chocolate', durationMs: 3000, priority: 16, displayStyle: 'pill', rarity: 'common', sortOrder: 9, enabled: true },
  { id: 'gift_perfume', name: 'Perfume', icon: '🧴', coinCost: 20, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'perfume', durationMs: 3000, priority: 16, displayStyle: 'pill', rarity: 'common', sortOrder: 10, enabled: true },
  { id: 'gift_balloon', name: 'Balloon', icon: '🎈', coinCost: 25, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'balloon', durationMs: 3000, priority: 17, displayStyle: 'pill', rarity: 'common', sortOrder: 11, enabled: true },
  { id: 'gift_flower', name: 'Bouquet', icon: '💐', coinCost: 30, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'bouquet', durationMs: 3100, priority: 18, displayStyle: 'pill', rarity: 'common', sortOrder: 12, enabled: true },
  { id: 'gift_teddy_bear', name: 'Teddy Bear', icon: '🧸', coinCost: 35, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'teddy_bear', durationMs: 3100, priority: 19, displayStyle: 'pill', rarity: 'common', sortOrder: 13, enabled: true },
  { id: 'gift_cake', name: 'Cake', icon: '🎂', coinCost: 40, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'cake', durationMs: 3200, priority: 20, displayStyle: 'pill', rarity: 'common', sortOrder: 14, enabled: true },
  { id: 'gift_flame', name: 'Flame', icon: '🔥', coinCost: 50, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'flame', durationMs: 3200, priority: 21, displayStyle: 'pill', rarity: 'rare', sortOrder: 15, enabled: true },
  { id: 'gift_love_letter', name: 'Love Letter', icon: '💌', coinCost: 50, animationType: 'burst', category: 'basic', animationStyle: 'basic', effectKey: 'love_letter', durationMs: 3200, priority: 21, displayStyle: 'pill', rarity: 'rare', sortOrder: 16, enabled: true },

  // ── PREMIUM GIFTS ────────────────────────────────────────────────────────
  { id: 'gift_crown', name: 'Crown', icon: '👑', coinCost: 100, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'crown', durationMs: 3800, priority: 40, displayStyle: 'banner', rarity: 'rare', sortOrder: 20, enabled: true },
  { id: 'gift_luxury_perfume', name: 'Luxury Perfume', icon: '✨', coinCost: 120, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'luxury_perfume', durationMs: 3800, priority: 42, displayStyle: 'banner', rarity: 'rare', sortOrder: 21, enabled: true },
  { id: 'gift_diamond', name: 'Diamond', icon: '💎', coinCost: 199, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'diamond', durationMs: 4000, priority: 46, displayStyle: 'banner', rarity: 'epic', sortOrder: 22, enabled: true },
  { id: 'gift_ring', name: 'Ring', icon: '💍', coinCost: 250, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'ring', durationMs: 4000, priority: 48, displayStyle: 'banner', rarity: 'epic', sortOrder: 23, enabled: true },
  { id: 'gift_crystal_heart', name: 'Crystal Heart', icon: '💖', coinCost: 299, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'crystal_heart', durationMs: 4100, priority: 50, displayStyle: 'banner', rarity: 'epic', sortOrder: 24, enabled: true },
  { id: 'gift_luxury_watch', name: 'Luxury Watch', icon: '⌚', coinCost: 350, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'luxury_watch', durationMs: 4200, priority: 52, displayStyle: 'banner', rarity: 'epic', sortOrder: 25, enabled: true },
  { id: 'gift_gold_bar', name: 'Gold Bar', icon: '🪙', coinCost: 450, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'gold_bar', durationMs: 4200, priority: 54, displayStyle: 'banner', rarity: 'epic', sortOrder: 26, enabled: true },
  { id: 'gift_golden_crown', name: 'Golden Crown', icon: '👑', coinCost: 550, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'golden_crown', durationMs: 4400, priority: 56, displayStyle: 'banner', rarity: 'epic', sortOrder: 27, enabled: true },
  { id: 'gift_golden_wings', name: 'Golden Wings', icon: '🪽', coinCost: 680, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'golden_wings', durationMs: 4500, priority: 58, displayStyle: 'banner', rarity: 'legendary', sortOrder: 28, enabled: true },
  { id: 'gift_royal_throne', name: 'Royal Throne', icon: '🪑', coinCost: 800, animationType: 'crown', category: 'premium', animationStyle: 'premium', effectKey: 'royal_throne', durationMs: 4600, priority: 60, displayStyle: 'banner', rarity: 'legendary', sortOrder: 29, enabled: true },
  { id: 'gift_premium_car', name: 'Premium Car', icon: '🚘', coinCost: 950, animationType: 'rocket', category: 'premium', animationStyle: 'super', effectKey: 'super_car', durationMs: 4800, priority: 64, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 30, enabled: true },

  // ── SUPER & COSMIC GIFTS ─────────────────────────────────────────────────
  { id: 'gift_rocket', name: 'Rocket', icon: '🚀', coinCost: 500, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'rocket', durationMs: 5200, priority: 72, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 40, enabled: true },
  { id: 'gift_lion', name: 'Lion', icon: '🦁', coinCost: 1000, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'lion', durationMs: 5600, priority: 82, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 41, enabled: true },
  { id: 'gift_sports_car', name: 'Sports Car', icon: '🏁', coinCost: 1200, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'sports_car', durationMs: 5200, priority: 78, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 42, enabled: true },
  { id: 'gift_car', name: 'Super Car', icon: '🏎️', coinCost: 1500, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'super_car', durationMs: 5500, priority: 84, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 43, enabled: true },
  { id: 'gift_helicopter', name: 'Helicopter', icon: '🚁', coinCost: 1800, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'helicopter', durationMs: 5400, priority: 85, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 44, enabled: true },
  { id: 'gift_luxury_yacht', name: 'Luxury Yacht', icon: '🛥️', coinCost: 2200, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'yacht', durationMs: 5600, priority: 86, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 45, enabled: true },
  { id: 'gift_galaxy', name: 'Galaxy', icon: '🌌', coinCost: 2500, animationType: 'rocket', category: 'super', animationStyle: 'cosmic', effectKey: 'galaxy', durationMs: 6000, priority: 90, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 46, enabled: true },
  { id: 'gift_planet', name: 'Planet', icon: '🪐', coinCost: 2800, animationType: 'rocket', category: 'super', animationStyle: 'cosmic', effectKey: 'planet', durationMs: 5800, priority: 89, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 47, enabled: true },
  { id: 'gift_private_jet', name: 'Private Jet', icon: '🛩️', coinCost: 3000, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'private_jet', durationMs: 5800, priority: 91, displayStyle: 'fullscreen', rarity: 'legendary', sortOrder: 48, enabled: true },
  { id: 'gift_space_shuttle', name: 'Space Shuttle', icon: '🛸', coinCost: 3500, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'space_shuttle', durationMs: 6000, priority: 92, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 49, enabled: true },
  { id: 'gift_dragon', name: 'Dragon', icon: '🐉', coinCost: 4000, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'dragon', durationMs: 6200, priority: 93, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 50, enabled: true },
  { id: 'gift_phoenix', name: 'Phoenix', icon: '🔥', coinCost: 4200, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'phoenix', durationMs: 6200, priority: 94, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 51, enabled: true },
  { id: 'gift_golden_lion', name: 'Golden Lion', icon: '🦁', coinCost: 4500, animationType: 'rocket', category: 'super', animationStyle: 'super', effectKey: 'golden_lion', durationMs: 6400, priority: 95, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 52, enabled: true },
  { id: 'gift_castle', name: 'Castle', icon: '🏰', coinCost: 5000, animationType: 'crown', category: 'super', animationStyle: 'super', effectKey: 'castle', durationMs: 6400, priority: 96, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 53, enabled: true },
  { id: 'gift_royal_palace', name: 'Royal Palace', icon: '🏛️', coinCost: 6500, animationType: 'crown', category: 'super', animationStyle: 'super', effectKey: 'royal_palace', durationMs: 6600, priority: 97, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 54, enabled: true },
  { id: 'gift_luxury_mansion', name: 'Luxury Mansion', icon: '🏡', coinCost: 7500, animationType: 'crown', category: 'super', animationStyle: 'super', effectKey: 'luxury_mansion', durationMs: 6800, priority: 98, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 55, enabled: true },
  { id: 'gift_diamond_galaxy', name: 'Diamond Galaxy', icon: '💠', coinCost: 8500, animationType: 'rocket', category: 'super', animationStyle: 'cosmic', effectKey: 'diamond_galaxy', durationMs: 7000, priority: 99, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 56, enabled: true },
  { id: 'gift_universe', name: 'Universe', icon: '🌌', coinCost: 9999, animationType: 'rocket', category: 'super', animationStyle: 'cosmic', effectKey: 'universe', durationMs: 7400, priority: 100, displayStyle: 'fullscreen', rarity: 'mythic', sortOrder: 57, enabled: true },

  // ── SEASONAL & SPECIAL GIFTS ─────────────────────────────────────────────
  { id: 'gift_santa_helper', name: "Santa's Helper", icon: '🧝', coinCost: 10, animationType: 'sparkle', category: 'seasonal', animationStyle: 'basic', effectKey: 'santa', durationMs: 3000, priority: 25, displayStyle: 'pill', rarity: 'rare', eventTag: 'Christmas', sortOrder: 70, enabled: true },
  { id: 'gift_christmas_tree', name: 'Christmas Tree', icon: '🎄', coinCost: 150, animationType: 'crown', category: 'seasonal', animationStyle: 'premium', effectKey: 'christmas', durationMs: 4200, priority: 50, displayStyle: 'banner', rarity: 'epic', eventTag: 'Christmas', sortOrder: 71, enabled: true },
  { id: 'gift_birthday_party', name: 'Birthday Bash', icon: '🎉', coinCost: 99, animationType: 'burst', category: 'seasonal', animationStyle: 'premium', effectKey: 'birthday', durationMs: 4000, priority: 45, displayStyle: 'banner', rarity: 'rare', eventTag: 'Birthday', sortOrder: 72, enabled: true },
  { id: 'gift_valentine_rose', name: 'Valentine Heart', icon: '💘', coinCost: 199, animationType: 'crown', category: 'seasonal', animationStyle: 'premium', effectKey: 'valentine', durationMs: 4200, priority: 52, displayStyle: 'banner', rarity: 'epic', eventTag: 'Valentine', sortOrder: 73, enabled: true },
  { id: 'gift_halloween_pumpkin', name: 'Spooky Pumpkin', icon: '🎃', coinCost: 88, animationType: 'burst', category: 'seasonal', animationStyle: 'premium', effectKey: 'halloween', durationMs: 4000, priority: 44, displayStyle: 'banner', rarity: 'rare', eventTag: 'Halloween', sortOrder: 74, enabled: true },
  { id: 'gift_new_year_fireworks', name: 'New Year Fireworks', icon: '🎆', coinCost: 399, animationType: 'rocket', category: 'seasonal', animationStyle: 'super', effectKey: 'new_year', durationMs: 5200, priority: 75, displayStyle: 'fullscreen', rarity: 'legendary', eventTag: 'New Year', sortOrder: 75, enabled: true },
  { id: 'gift_celebration_champagne', name: 'Celebration', icon: '🥂', coinCost: 299, animationType: 'crown', category: 'seasonal', animationStyle: 'premium', effectKey: 'celebration', durationMs: 4300, priority: 55, displayStyle: 'banner', rarity: 'epic', eventTag: 'Celebration', sortOrder: 76, enabled: true },
  { id: 'gift_limited_trophy', name: 'ARATRADERS Trophy', icon: '🏆', coinCost: 1999, animationType: 'rocket', category: 'seasonal', animationStyle: 'super', effectKey: 'limited_trophy', durationMs: 5600, priority: 88, displayStyle: 'fullscreen', rarity: 'mythic', eventTag: 'Limited Edition', sortOrder: 77, enabled: true },
];

const DEFAULT_SETTINGS: PlatformSettings = {
  categories: ['General', 'Music', 'Comedy', 'Sports', 'Education', 'Tech', 'Food', 'Travel', 'Gaming', 'Fashion'],
  featuredHashtags: [],
  announcements: [],
  coinRateUsdCentsPer100: 149,
  creatorSharePercent: 70,
  maxVideoDurationSec: 600,
};

function migrateLegacyDataIfNeeded(): void {
  if (!IS_EXTERNAL_DATA_ROOT) return;
  const legacyStorage = path.resolve(process.cwd(), 'storage');
  const legacyUploads = path.resolve(process.cwd(), 'uploads');
  const legacyDb = path.join(legacyStorage, 'db.json');
  if (!fs.existsSync(DB_FILE) && fs.existsSync(legacyDb)) {
    try {
      fs.mkdirSync(STORAGE_ROOT, { recursive: true });
      fs.copyFileSync(legacyDb, DB_FILE);
      if (fs.existsSync(legacyUploads)) {
        fs.cpSync(legacyUploads, UPLOADS_ROOT, { recursive: true, force: false });
      }
      console.log(`[ARATRADERS] Safely migrated legacy database & uploads into persistent DATA_ROOT.`);
    } catch (err) {
      console.error('[ARATRADERS] Non-fatal legacy migration notice:', err);
    }
  }
}

export function ensureStorageDirectories(): void {
  for (const dir of [
    STORAGE_ROOT,
    BACKUPS_DIR,
    VIDEOS_DIR,
    POSTERS_DIR,
    VOICEOVERS_DIR,
    AVATARS_DIR,
    COVERS_DIR,
    STORIES_DIR,
    MESSAGES_DIR,
    CHUNKS_DIR,
    GIFTS_DIR,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  migrateLegacyDataIfNeeded();
}

export function createDatabaseBackup(label = 'manual'): { filename: string; sizeBytes: number; createdAt: number } | null {
  ensureStorageDirectories();
  if (!fs.existsSync(DB_FILE)) return null;
  try {
    const safeLabel = label.replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'snap';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `db-${stamp}-${safeLabel}.json`;
    const dest = path.resolve(BACKUPS_DIR, filename);
    if (!dest.startsWith(BACKUPS_DIR + path.sep)) return null;
    fs.copyFileSync(DB_FILE, dest);
    const stat = fs.statSync(dest);

    // Keep latest 25 rolling backups
    const all = fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.startsWith('db-') && f.endsWith('.json'))
      .sort()
      .reverse();
    for (const old of all.slice(25)) {
      try {
        fs.unlinkSync(path.join(BACKUPS_DIR, old));
      } catch {
        // non-fatal
      }
    }
    return { filename, sizeBytes: stat.size, createdAt: stat.mtimeMs };
  } catch {
    return null;
  }
}

export function listDatabaseBackups(): Array<{ filename: string; sizeBytes: number; createdAt: number }> {
  ensureStorageDirectories();
  try {
    return fs
      .readdirSync(BACKUPS_DIR)
      .filter((f) => f.startsWith('db-') && f.endsWith('.json'))
      .map((filename) => {
        const stat = fs.statSync(path.join(BACKUPS_DIR, filename));
        return { filename, sizeBytes: stat.size, createdAt: stat.mtimeMs };
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 25);
  } catch {
    return [];
  }
}

function getDirStats(dir: string): { files: number; bytes: number } {
  try {
    if (!fs.existsSync(dir)) return { files: 0, bytes: 0 };
    let files = 0;
    let bytes = 0;
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const st = fs.statSync(full);
      if (st.isFile()) {
        files += 1;
        bytes += st.size;
      }
    }
    return { files, bytes };
  } catch {
    return { files: 0, bytes: 0 };
  }
}

export function getStorageHealthSummary(db: PlatformDatabase) {
  const dbBytes = fs.existsSync(DB_FILE) ? fs.statSync(DB_FILE).size : 0;
  const videosDisk = getDirStats(VIDEOS_DIR);
  const postersDisk = getDirStats(POSTERS_DIR);
  const voiceoversDisk = getDirStats(VOICEOVERS_DIR);
  const avatarsDisk = getDirStats(AVATARS_DIR);
  const giftsDisk = getDirStats(GIFTS_DIR);
  const backups = listDatabaseBackups();
  let missingMediaCount = 0;
  for (const v of db.videos) {
    if (v.videoFilename) {
      const p = path.resolve(VIDEOS_DIR, v.videoFilename);
      if (!p.startsWith(VIDEOS_DIR + path.sep) || !fs.existsSync(p)) {
        missingMediaCount += 1;
      }
    }
  }
  return {
    externalDataRootConfigured: IS_EXTERNAL_DATA_ROOT,
    schemaVersion: db.version,
    dbSizeBytes: dbBytes,
    usersCount: db.users.length,
    videosCount: db.videos.length,
    uploadRecordsCount: db.uploadRecords.length,
    missingMediaCount,
    mediaStats: {
      videos: videosDisk,
      posters: postersDisk,
      voiceovers: voiceoversDisk,
      avatars: avatarsDisk,
      gifts: giftsDisk,
    },
    backupsCount: backups.length,
    latestBackupAt: backups[0]?.createdAt || null,
    backups: backups.slice(0, 10),
  };
}

export function verifyVideoMagicBytes(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, head, 0, 16, 0);
    fs.closeSync(fd);
    if (bytesRead < 8) return false;
    // MP4 / MOV / M4V / 3GP: ISO Base Media box at bytes 4..7 ('ftyp', 'moov', 'mdat', 'wide', 'free')
    const boxType = head.subarray(4, 8).toString('ascii');
    if (['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(boxType)) return true;
    // WebM / Matroska EBML header: 1A 45 DF A3
    if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return true;
    // Ogg video: 'OggS'
    if (head.subarray(0, 4).toString('ascii') === 'OggS') return true;
    // AVI: 'RIFF' ... 'AVI '
    if (
      head.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytesRead >= 12 &&
      head.subarray(8, 12).toString('ascii') === 'AVI '
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function verifyImageMagicBytes(buf: Buffer): boolean {
  if (!buf || buf.length < 8) return false;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  // GIF
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') return true;
  // WebP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  return false;
}

function createEmptyDatabase(): PlatformDatabase {
  return {
    version: 3,
    users: [],
    sessions: [],
    videos: [],
    uploadRecords: [],
    comments: [],
    likes: [],
    bookmarks: [],
    reposts: [],
    follows: [],
    blocks: [],
    mutes: [],
    searchHistory: [],
    stories: [],
    liveRooms: [],
    liveMessages: [],
    liveGiftEvents: [],
    conversations: [],
    directMessages: [],
    gifts: DEFAULT_GIFTS.map((g) => ({ ...g })),
    transactions: [],
    payoutRequests: [],
    notifications: [],
    reports: [],
    verificationCodes: [],
    auditLogs: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

let dbCache: PlatformDatabase | null = null;

function normalizeUser(u: Partial<UserRecord>): UserRecord {
  return {
    id: String(u.id || generateId('usr')),
    firebaseUid: u.firebaseUid || null,
    username: String(u.username || '').toLowerCase(),
    displayName: String(u.displayName || 'Creator'),
    email: String(u.email || '').toLowerCase(),
    phone: u.phone || null,
    passwordHash: String(u.passwordHash || ''),
    emailVerified: Boolean(u.emailVerified),
    phoneVerified: Boolean(u.phoneVerified),
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    twoFactorCodeHash: u.twoFactorCodeHash || null,
    role: u.role || 'user',
    status: u.status || 'active',
    deletedAt: u.deletedAt ?? null,
    bio: String(u.bio || ''),
    avatarUrl: u.avatarUrl || null,
    coverUrl: u.coverUrl || null,
    socialLinks: u.socialLinks && typeof u.socialLinks === 'object' ? u.socialLinks : {},
    verified: Boolean(u.verified),
    privateAccount: Boolean(u.privateAccount),
    allowMessages: u.allowMessages || 'everyone',
    preferences: {
      ...DEFAULT_USER_PREFERENCES,
      ...(u.preferences && typeof u.preferences === 'object' ? u.preferences : {}),
      commentFilterWords: Array.isArray(u.preferences?.commentFilterWords)
        ? u.preferences!.commentFilterWords.map((w) => String(w).trim().toLowerCase()).filter(Boolean).slice(0, 50)
        : [],
    },
    profileVisits: Number(u.profileVisits || 0),
    coinBalance: Math.max(0, Math.floor(Number(u.coinBalance || 0))),
    creatorEarningsCoins: Math.max(0, Math.floor(Number(u.creatorEarningsCoins || 0))),
    monetizationEnabled: Boolean(u.monetizationEnabled),
    premiumTier: u.premiumTier === 'plus' ? 'plus' : 'free',
    savedSounds: Array.isArray(u.savedSounds) ? u.savedSounds.map(String).slice(0, 100) : [],
    recentSounds: Array.isArray(u.recentSounds) ? u.recentSounds.map(String).slice(0, 40) : [],
    favoriteGiftIds: Array.isArray(u.favoriteGiftIds) ? u.favoriteGiftIds.map(String).slice(0, 60) : [],
    recentGiftIds: Array.isArray(u.recentGiftIds) ? u.recentGiftIds.map(String).slice(0, 20) : [],
    createdAt: Number(u.createdAt || Date.now()),
  };
}

function normalizeGift(g: Partial<GiftItemRecord>, fallback?: GiftItemRecord): GiftItemRecord {
  const coinCost = Math.max(1, Math.floor(Number(g.coinCost ?? fallback?.coinCost ?? 10)));
  const defaultStyle: GiftAnimationStyle =
    coinCost >= 2500 ? 'cosmic' : coinCost >= 500 ? 'super' : coinCost >= 100 ? 'premium' : 'basic';
  const defaultCategory: GiftCategory =
    coinCost >= 500 ? 'super' : coinCost >= 100 ? 'premium' : 'basic';
  const defaultDisplay: GiftDisplayStyle =
    defaultStyle === 'cosmic' || defaultStyle === 'super'
      ? 'fullscreen'
      : defaultStyle === 'premium'
      ? 'banner'
      : 'pill';
  const defaultRarity: GiftRarity =
    coinCost >= 2500
      ? 'mythic'
      : coinCost >= 500
      ? 'legendary'
      : coinCost >= 199
      ? 'epic'
      : coinCost >= 50
      ? 'rare'
      : 'common';
  return {
    id: String(g.id || fallback?.id || generateId('gift')),
    name: String(g.name || fallback?.name || 'Gift').slice(0, 40),
    icon: String(g.icon || fallback?.icon || '🎁').slice(0, 8),
    coinCost,
    animationType:
      g.animationType === 'sparkle' ||
      g.animationType === 'burst' ||
      g.animationType === 'crown' ||
      g.animationType === 'rocket'
        ? g.animationType
        : fallback?.animationType || 'sparkle',
    category:
      g.category === 'basic' ||
      g.category === 'premium' ||
      g.category === 'super' ||
      g.category === 'seasonal' ||
      g.category === 'custom'
        ? g.category
        : fallback?.category || defaultCategory,
    thumbnailUrl: g.thumbnailUrl ?? fallback?.thumbnailUrl ?? null,
    animationAssetUrl: g.animationAssetUrl ?? fallback?.animationAssetUrl ?? null,
    soundAssetUrl: g.soundAssetUrl ?? fallback?.soundAssetUrl ?? null,
    animationStyle:
      g.animationStyle === 'basic' ||
      g.animationStyle === 'premium' ||
      g.animationStyle === 'super' ||
      g.animationStyle === 'cosmic'
        ? g.animationStyle
        : fallback?.animationStyle || defaultStyle,
    effectKey: String(g.effectKey || fallback?.effectKey || 'generic').slice(0, 40),
    durationMs: Math.max(
      1500,
      Math.min(12000, Math.floor(Number(g.durationMs ?? fallback?.durationMs ?? 3200)))
    ),
    priority: Math.max(1, Math.min(100, Math.floor(Number(g.priority ?? fallback?.priority ?? 20)))),
    displayStyle:
      g.displayStyle === 'pill' || g.displayStyle === 'banner' || g.displayStyle === 'fullscreen'
        ? g.displayStyle
        : fallback?.displayStyle || defaultDisplay,
    rarity:
      g.rarity === 'common' ||
      g.rarity === 'rare' ||
      g.rarity === 'epic' ||
      g.rarity === 'legendary' ||
      g.rarity === 'mythic'
        ? g.rarity
        : fallback?.rarity || defaultRarity,
    eventTag: g.eventTag ?? fallback?.eventTag ?? null,
    startsAt: g.startsAt ?? fallback?.startsAt ?? null,
    endsAt: g.endsAt ?? fallback?.endsAt ?? null,
    sortOrder: Number(g.sortOrder ?? fallback?.sortOrder ?? 90),
    enabled: g.enabled !== false,
  };
}

function normalizeVideo(v: Partial<VideoRecord>): VideoRecord {
  return {
    id: String(v.id || generateId('vid')),
    authorId: String(v.authorId || ''),
    caption: String(v.caption || ''),
    soundTitle: String(v.soundTitle || 'Original sound'),
    hashtags: Array.isArray(v.hashtags) ? v.hashtags : [],
    category: String(v.category || 'General'),
    videoFilename: String(v.videoFilename || ''),
    posterFilename: v.posterFilename || null,
    mimeType: String(v.mimeType || 'video/mp4'),
    sizeBytes: Number(v.sizeBytes || 0),
    durationSec: Number(v.durationSec || 0),
    visibility: v.visibility === 'followers' || v.visibility === 'private' ? v.visibility : 'public',
    status:
      v.status === 'draft' || v.status === 'scheduled' || v.status === 'removed'
        ? v.status
        : 'published',
    scheduledAt: v.scheduledAt ?? null,
    allowDownload: v.allowDownload !== false,
    allowDuet: v.allowDuet !== false,
    allowStitch: v.allowStitch !== false,
    allowComments: v.allowComments !== false,
    duetOfVideoId: v.duetOfVideoId || null,
    stitchOfVideoId: v.stitchOfVideoId || null,
    filterPreset: v.filterPreset || 'normal',
    speedRate: Number(v.speedRate || 1),
    brightness: Number(v.brightness ?? 100),
    contrast: Number(v.contrast ?? 100),
    saturation: Number(v.saturation ?? 100),
    rotationDeg: [0, 90, 180, 270].includes(Number(v.rotationDeg)) ? Number(v.rotationDeg) : 0,
    cropAspect:
      v.cropAspect === '1:1' || v.cropAspect === '4:5' || v.cropAspect === '16:9'
        ? v.cropAspect
        : '9:16',
    overlayText: v.overlayText || '',
    textAnimation:
      v.textAnimation === 'bounce' || v.textAnimation === 'pulse' || v.textAnimation === 'slide'
        ? v.textAnimation
        : 'none',
    stickerOverlay: v.stickerOverlay || '',
    subtitles: v.subtitles || '',
    trimStartSec: Number(v.trimStartSec || 0),
    trimEndSec: Number(v.trimEndSec || 0),
    originalVolume: v.originalVolume !== undefined ? Number(v.originalVolume) : 100,
    musicVolume: v.musicVolume !== undefined ? Number(v.musicVolume) : 60,
    voiceOverFilename: v.voiceOverFilename || null,
    soundStartSec: Number(v.soundStartSec || 0),
    country: v.country ? String(v.country).slice(0, 32) : '',
    language: v.language ? String(v.language).slice(0, 16) : '',
    idempotencyKey: v.idempotencyKey || null,
    uploadVerifiedAt: v.uploadVerifiedAt ?? null,
    updatedAt: v.updatedAt ?? null,
    isSponsored: Boolean(v.isSponsored),
    viewsCount: Number(v.viewsCount || 0),
    sharesCount: Number(v.sharesCount || 0),
    createdAt: Number(v.createdAt || Date.now()),
  };
}

function normalizeDb(raw: Partial<PlatformDatabase> | null | undefined): PlatformDatabase {
  const empty = createEmptyDatabase();
  if (!raw || typeof raw !== 'object') return empty;
  return {
    version: 3,
    users: Array.isArray(raw.users) ? raw.users.map(normalizeUser) : [],
    sessions: Array.isArray(raw.sessions)
      ? raw.sessions.map((s) => ({
          id: s.id || generateId('ses'),
          tokenHash: s.tokenHash,
          userId: s.userId,
          deviceLabel: s.deviceLabel || 'Web Browser',
          ip: s.ip || 'unknown',
          createdAt: Number(s.createdAt || Date.now()),
          lastActiveAt: Number(s.lastActiveAt || s.createdAt || Date.now()),
          expiresAt: Number(s.expiresAt || Date.now()),
        }))
      : [],
    videos: Array.isArray(raw.videos) ? raw.videos.map(normalizeVideo) : [],
    uploadRecords: Array.isArray(raw.uploadRecords) ? raw.uploadRecords.slice(0, 2000) : [],
    comments: Array.isArray(raw.comments)
      ? raw.comments.map((c) => ({
          id: c.id,
          videoId: c.videoId,
          authorId: c.authorId,
          parentId: c.parentId || null,
          text: c.text,
          likedByIds: Array.isArray(c.likedByIds) ? c.likedByIds : [],
          createdAt: Number(c.createdAt || Date.now()),
        }))
      : [],
    likes: Array.isArray(raw.likes) ? raw.likes : [],
    bookmarks: Array.isArray(raw.bookmarks) ? raw.bookmarks : [],
    reposts: Array.isArray(raw.reposts) ? raw.reposts : [],
    follows: Array.isArray(raw.follows) ? raw.follows : [],
    blocks: Array.isArray(raw.blocks) ? raw.blocks : [],
    mutes: Array.isArray(raw.mutes) ? raw.mutes : [],
    searchHistory: Array.isArray(raw.searchHistory) ? raw.searchHistory : [],
    stories: Array.isArray(raw.stories) ? raw.stories : [],
    liveRooms: Array.isArray(raw.liveRooms)
      ? raw.liveRooms.map((r) => ({
          ...r,
          likesCount: Number(r.likesCount || 0),
          sharesCount: Number(r.sharesCount || 0),
          totalComments: Number(r.totalComments || 0),
          goalTitle: String(r.goalTitle || 'LIVE Goal'),
          goalTarget: Math.max(1, Number(r.goalTarget || 20)),
          goalProgress: Math.max(0, Number(r.goalProgress || 0)),
          goalUnit: r.goalUnit === 'coins' || r.goalUnit === 'likes' ? r.goalUnit : 'gifts',
          allowComments: r.allowComments !== false,
          allowGifts: r.allowGifts !== false,
          allowGuests: r.allowGuests !== false,
          allowPk: r.allowPk !== false,
          slowModeSec: Math.max(0, Number(r.slowModeSec || 0)),
          blockedWords: Array.isArray(r.blockedWords) ? r.blockedWords : [],
          guestRequests: Array.isArray(r.guestRequests) ? r.guestRequests : [],
          uniqueViewerIds: Array.isArray(r.uniqueViewerIds) ? r.uniqueViewerIds : [],
          supporterTotals: r.supporterTotals && typeof r.supporterTotals === 'object' ? r.supporterTotals : {},
          pkEndsAt: r.pkEndsAt ?? null,
        }))
      : [],
    liveMessages: Array.isArray(raw.liveMessages) ? raw.liveMessages : [],
    liveGiftEvents: Array.isArray(raw.liveGiftEvents) ? raw.liveGiftEvents.slice(0, 3000) : [],
    conversations: Array.isArray(raw.conversations) ? raw.conversations : [],
    directMessages: Array.isArray(raw.directMessages) ? raw.directMessages : [],
    gifts: (() => {
      const defById = new Map(DEFAULT_GIFTS.map((d) => [d.id, d]));
      const existingRaw = Array.isArray(raw.gifts) ? raw.gifts : [];
      const merged: GiftItemRecord[] = existingRaw.map((g) => normalizeGift(g, defById.get(g.id)));
      const presentIds = new Set(merged.map((g) => g.id));
      for (const def of DEFAULT_GIFTS) {
        if (!presentIds.has(def.id)) {
          merged.push({ ...def });
        }
      }
      return merged.sort((a, b) => (a.sortOrder ?? 90) - (b.sortOrder ?? 90) || a.coinCost - b.coinCost);
    })(),
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    payoutRequests: Array.isArray(raw.payoutRequests) ? raw.payoutRequests : [],
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    reports: Array.isArray(raw.reports)
      ? raw.reports.map((r) => ({
          id: r.id,
          targetType: r.targetType || 'video',
          targetId: r.targetId || r.videoId || '',
          videoId: r.videoId,
          reporterId: r.reporterId,
          reason: r.reason,
          status: r.status || 'open',
          aiModerationSummary: r.aiModerationSummary,
          resolvedBy: r.resolvedBy || null,
          createdAt: Number(r.createdAt || Date.now()),
        }))
      : [],
    verificationCodes: Array.isArray(raw.verificationCodes) ? raw.verificationCodes : [],
    auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
    settings: raw.settings
      ? {
          categories:
            Array.isArray(raw.settings.categories) && raw.settings.categories.length > 0
              ? raw.settings.categories
              : DEFAULT_SETTINGS.categories,
          featuredHashtags: Array.isArray(raw.settings.featuredHashtags)
            ? raw.settings.featuredHashtags
            : [],
          announcements: Array.isArray(raw.settings.announcements)
            ? raw.settings.announcements
            : [],
          coinRateUsdCentsPer100: Number(raw.settings.coinRateUsdCentsPer100 || 149),
          creatorSharePercent: Number(raw.settings.creatorSharePercent || 70),
          maxVideoDurationSec: Math.max(
            15,
            Math.min(3600, Number(raw.settings.maxVideoDurationSec || 600))
          ),
        }
      : { ...DEFAULT_SETTINGS },
  };
}

export function loadDb(): PlatformDatabase {
  if (dbCache) return dbCache;
  ensureStorageDirectories();
  for (const candidate of [DB_FILE, DB_BAK_FILE]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as Partial<PlatformDatabase>;
      dbCache = normalizeDb(parsed);
      return dbCache;
    } catch {
      // Fallback to .bak if primary is corrupted
    }
  }
  dbCache = createEmptyDatabase();
  saveDb(dbCache);
  return dbCache;
}

export function saveDb(db: PlatformDatabase): void {
  ensureStorageDirectories();
  const now = Date.now();
  db.sessions = db.sessions.filter((s) => s.expiresAt > now);
  db.verificationCodes = db.verificationCodes.filter((c) => c.expiresAt > now && !c.used);
  if (db.notifications.length > 5000) db.notifications = db.notifications.slice(0, 5000);
  if (db.auditLogs.length > 5000) db.auditLogs = db.auditLogs.slice(0, 5000);
  if (db.uploadRecords.length > 2000) db.uploadRecords = db.uploadRecords.slice(0, 2000);
  if (db.liveGiftEvents.length > 3000) db.liveGiftEvents = db.liveGiftEvents.slice(0, 3000);
  dbCache = db;
  const tmpFile = `${DB_FILE}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  if (fs.existsSync(DB_FILE)) {
    try {
      fs.copyFileSync(DB_FILE, DB_BAK_FILE);
    } catch {
      // non-fatal
    }
  }
  fs.renameSync(tmpFile, DB_FILE);

  // Rolling automated backup every 5 minutes when data changes
  if (now - lastAutoBackupAt > 5 * 60 * 1000 && (db.users.length > 0 || db.videos.length > 0)) {
    lastAutoBackupAt = now;
    createDatabaseBackup('auto');
  }
}

export function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`;
}

export function appendAuditLog(
  db: PlatformDatabase,
  entry: Omit<AuditLogRecord, 'id' | 'createdAt'>
): void {
  db.auditLogs.unshift({
    id: generateId('aud'),
    ...entry,
    createdAt: Date.now(),
  });
}

export function toPublicUser(
  db: PlatformDatabase,
  user: UserRecord,
  viewerId?: string | null,
  onlineUserIds?: Set<string>
): PublicUser {
  const followersCount = db.follows.filter((f) => f.followingId === user.id).length;
  const followingCount = db.follows.filter((f) => f.followerId === user.id).length;
  const userVideoIds = new Set(
    db.videos
      .filter((v) => v.authorId === user.id && v.status === 'published')
      .map((v) => v.id)
  );
  const totalLikes = db.likes.filter((l) => userVideoIds.has(l.videoId)).length;
  const isFollowing = viewerId
    ? db.follows.some((f) => f.followerId === viewerId && f.followingId === user.id)
    : false;
  const isBlocked = viewerId
    ? db.blocks.some((b) => b.blockerId === viewerId && b.targetId === user.id)
    : false;
  const isMuted = viewerId
    ? db.mutes.some((m) => m.muterId === viewerId && m.targetId === user.id)
    : false;

  const base: PublicUser = {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    coverUrl: user.coverUrl,
    socialLinks: user.socialLinks || {},
    verified: user.verified,
    role: user.role,
    status: user.status,
    privateAccount: user.privateAccount,
    allowMessages: user.allowMessages,
    premiumTier: user.premiumTier,
    monetizationEnabled: user.monetizationEnabled,
    followersCount,
    followingCount,
    totalLikes,
    videosCount: userVideoIds.size,
    profileVisits: user.profileVisits,
    isFollowing,
    isBlocked,
    isMuted,
    isOnline: onlineUserIds ? onlineUserIds.has(user.id) : false,
    createdAt: user.createdAt,
  };

  if (viewerId && viewerId === user.id) {
    base.email = user.email;
    base.phone = user.phone || null;
    base.emailVerified = user.emailVerified;
    base.phoneVerified = user.phoneVerified;
    base.twoFactorEnabled = user.twoFactorEnabled;
    base.coinBalance = user.coinBalance;
    base.creatorEarningsCoins = user.creatorEarningsCoins;
  }

  return base;
}

export interface HydratedVideo {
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
  speedRate?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  rotationDeg?: number;
  cropAspect?: '9:16' | '1:1' | '4:5' | '16:9';
  overlayText?: string;
  textAnimation?: 'none' | 'bounce' | 'pulse' | 'slide';
  stickerOverlay?: string;
  subtitles?: string;
  trimStartSec?: number;
  trimEndSec?: number;
  originalVolume?: number;
  musicVolume?: number;
  voiceOverUrl?: string | null;
  soundStartSec?: number;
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
  updatedAt?: number | null;
  author: PublicUser;
}

export function isVideoPublishedNow(video: VideoRecord, now = Date.now()): boolean {
  if (video.status === 'published') return true;
  if (video.status === 'scheduled' && video.scheduledAt && video.scheduledAt <= now) return true;
  return false;
}

export function hydrateVideo(
  db: PlatformDatabase,
  video: VideoRecord,
  viewerId?: string | null,
  onlineUserIds?: Set<string>
): HydratedVideo | null {
  const authorRecord = db.users.find((u) => u.id === video.authorId && u.status === 'active');
  if (!authorRecord) return null;
  const likesCount = db.likes.filter((l) => l.videoId === video.id).length;
  const commentsCount = db.comments.filter((c) => c.videoId === video.id).length;
  const bookmarksCount = db.bookmarks.filter((b) => b.videoId === video.id).length;
  const repostsCount = db.reposts.filter((r) => r.videoId === video.id).length;
  const isLiked = viewerId
    ? db.likes.some((l) => l.userId === viewerId && l.videoId === video.id)
    : false;
  const isBookmarked = viewerId
    ? db.bookmarks.some((b) => b.userId === viewerId && b.videoId === video.id)
    : false;
  const isReposted = viewerId
    ? db.reposts.some((r) => r.userId === viewerId && r.videoId === video.id)
    : false;

  return {
    id: video.id,
    caption: video.caption,
    soundTitle: video.soundTitle,
    hashtags: video.hashtags,
    category: video.category,
    videoUrl: `/api/media/videos/${encodeURIComponent(video.videoFilename)}`,
    posterUrl: video.posterFilename
      ? `/api/media/posters/${encodeURIComponent(video.posterFilename)}`
      : null,
    mimeType: video.mimeType,
    sizeBytes: video.sizeBytes,
    durationSec: video.durationSec,
    visibility: video.visibility,
    status: video.status,
    scheduledAt: video.scheduledAt,
    allowDownload: video.allowDownload,
    allowDuet: video.allowDuet,
    allowStitch: video.allowStitch,
    allowComments: video.allowComments,
    duetOfVideoId: video.duetOfVideoId,
    stitchOfVideoId: video.stitchOfVideoId,
    filterPreset: video.filterPreset,
    speedRate: video.speedRate,
    brightness: video.brightness ?? 100,
    contrast: video.contrast ?? 100,
    saturation: video.saturation ?? 100,
    rotationDeg: video.rotationDeg ?? 0,
    cropAspect: video.cropAspect || '9:16',
    overlayText: video.overlayText,
    textAnimation: video.textAnimation || 'none',
    stickerOverlay: video.stickerOverlay || '',
    subtitles: video.subtitles,
    trimStartSec: video.trimStartSec,
    trimEndSec: video.trimEndSec,
    originalVolume: video.originalVolume ?? 100,
    musicVolume: video.musicVolume ?? 60,
    voiceOverUrl: video.voiceOverFilename
      ? `/api/media/voiceovers/${encodeURIComponent(video.voiceOverFilename)}`
      : null,
    soundStartSec: video.soundStartSec ?? 0,
    country: video.country || '',
    language: video.language || '',
    isSponsored: video.isSponsored,
    viewsCount: video.viewsCount,
    likesCount,
    commentsCount,
    bookmarksCount,
    repostsCount,
    sharesCount: video.sharesCount,
    isLiked,
    isBookmarked,
    isReposted,
    isOwner: Boolean(viewerId && viewerId === video.authorId),
    createdAt: video.createdAt,
    updatedAt: video.updatedAt ?? null,
    author: toPublicUser(db, authorRecord, viewerId, onlineUserIds),
  };
}

export function extractHashtags(caption: string): string[] {
  const found = new Set<string>();
  const re = /#([a-zA-Z0-9_]{1,32})/g;
  let match: RegExpExecArray | null = re.exec(caption);
  while (match) {
    found.add(match[1].toLowerCase());
    if (found.size >= 10) break;
    match = re.exec(caption);
  }
  return Array.from(found);
}

export function extractMentions(text: string): string[] {
  const found = new Set<string>();
  const re = /@([a-z0-9_.]{3,24})/gi;
  let match: RegExpExecArray | null = re.exec(text);
  while (match) {
    found.add(match[1].toLowerCase());
    if (found.size >= 8) break;
    match = re.exec(text);
  }
  return Array.from(found);
}

export function safeDeleteMediaFile(dir: string, filename: string | null | undefined): void {
  if (!filename) return;
  const resolved = path.resolve(dir, filename);
  if (!resolved.startsWith(dir + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // non-fatal cleanup error
  }
}
