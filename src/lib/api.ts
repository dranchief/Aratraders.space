import type {
  CoinPack,
  CommentItem,
  ConversationItem,
  DatabaseBackupItem,
  DirectMessageItem,
  GiftAnalyticsResponse,
  GiftItem,
  HashtagStat,
  LiveEndReport,
  LiveGiftEventItem,
  LiveMessageItem,
  LiveRoomItem,
  LiveViewerItem,
  NotificationItem,
  PayoutRequestItem,
  PublicUser,
  SessionInfo,
  SocialLinks,
  SoundLibraryItem,
  StorageHealthSummary,
  StoryItem,
  UploadProgressInfo,
  UserPreferences,
  UserRole,
  VideoItem,
  WalletTransaction,
} from '../types';
import { compressImageFile } from './media';

let memoryBearerToken: string | null = null;

export function setInMemoryAuthToken(token: string | null): void {
  memoryBearerToken = token;
}

export function getInMemoryAuthToken(): string | null {
  return memoryBearerToken;
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    isFormData?: boolean;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (memoryBearerToken) {
    headers.Authorization = `Bearer ${memoryBearerToken}`;
  }
  let body: BodyInit | undefined;
  if (options.isFormData && options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body,
    credentials: 'include',
    signal: options.signal,
  });

  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & T;
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function formatCompactCount(num: number): string {
  const n = Math.max(0, Math.floor(Number(num) || 0));
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const api = {
  getHealth: () =>
    apiRequest<{
      ok: true;
      usersCount: number;
      videosCount: number;
      liveRoomsCount: number;
      maxVideoMb: number;
      maxVideoDurationSec?: number;
      externalStorageActive?: boolean;
      categories: string[];
      announcements: Array<{ id: string; title: string; body: string; createdAt: number }>;
    }>('/api/health'),

  // ── Auth & Security ────────────────────────────────────────────────────────
  getMe: () =>
    apiRequest<{
      ok: true;
      user: PublicUser | null;
      unreadNotifications: number;
      unreadMessages: number;
    }>('/api/auth/me'),

  register: async (payload: {
    displayName: string;
    username: string;
    email?: string;
    phone?: string;
    password: string;
  }) => {
    const res = await apiRequest<{ ok: true; token: string; user: PublicUser }>('/api/auth/register', {
      method: 'POST',
      body: payload,
    });
    setInMemoryAuthToken(res.token);
    return res;
  },

  loginWithGoogleToken: async (idToken: string) => {
    const res = await apiRequest<{ ok: true; token: string; user: PublicUser }>('/api/auth/google', {
      method: 'POST',
      body: { idToken },
    });
    setInMemoryAuthToken(res.token);
    return res;
  },

  login: async (payload: { identifier: string; password: string; twoFactorCode?: string }) => {
    const res = await apiRequest<{
      ok: true;
      token?: string;
      user?: PublicUser;
      requiresTwoFactor?: boolean;
      message?: string;
      deliveryHint?: string;
    }>('/api/auth/login', {
      method: 'POST',
      body: payload,
    });
    if (res.token) setInMemoryAuthToken(res.token);
    return res;
  },

  logout: async () => {
    await apiRequest<{ ok: true }>('/api/auth/logout', { method: 'POST' });
    setInMemoryAuthToken(null);
  },

  requestPasswordReset: (identifier: string) =>
    apiRequest<{ ok: true; message: string; deliveryHint?: string }>('/api/auth/password-reset/request', {
      method: 'POST',
      body: { identifier },
    }),

  confirmPasswordReset: (payload: { identifier: string; code: string; newPassword: string }) =>
    apiRequest<{ ok: true; message: string }>('/api/auth/password-reset/confirm', {
      method: 'POST',
      body: payload,
    }),

  recoverAccount: async (payload: { identifier: string; password: string }) => {
    const res = await apiRequest<{ ok: true; token: string; user: PublicUser }>('/api/auth/recover', {
      method: 'POST',
      body: payload,
    });
    setInMemoryAuthToken(res.token);
    return res;
  },

  requestVerificationCode: (channel: 'email' | 'phone', phone?: string) =>
    apiRequest<{ ok: true; message: string; deliveryHint?: string }>('/api/auth/verify/request', {
      method: 'POST',
      body: { channel, phone },
    }),

  confirmVerificationCode: (channel: 'email' | 'phone', code: string) =>
    apiRequest<{ ok: true; user: PublicUser }>('/api/auth/verify/confirm', {
      method: 'POST',
      body: { channel, code },
    }),

  setTwoFactor: (enabled: boolean) =>
    apiRequest<{ ok: true; user: PublicUser }>('/api/auth/2fa', {
      method: 'POST',
      body: { enabled },
    }),

  getSessions: () => apiRequest<{ ok: true; sessions: SessionInfo[] }>('/api/auth/sessions'),
  revokeSession: (id: string) =>
    apiRequest<{ ok: true }>(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  revokeOtherSessions: () =>
    apiRequest<{ ok: true }>('/api/auth/sessions/revoke-others', { method: 'POST' }),
  deleteMyAccount: (password: string) =>
    apiRequest<{ ok: true; message: string }>('/api/users/me', { method: 'DELETE', body: { password } }),

  // ── Videos & Social Interactions ──────────────────────────────────────────
  getVideos: (
    params: {
      tab?: 'foryou' | 'following' | 'explore' | 'trending' | 'latest';
      tag?: string;
      category?: string;
      sound?: string;
      country?: string;
      language?: string;
      q?: string;
      cursor?: string;
      limit?: number;
    } = {}
  ) => {
    const sp = new URLSearchParams();
    if (params.tab) sp.set('tab', params.tab);
    if (params.tag) sp.set('tag', params.tag);
    if (params.category) sp.set('category', params.category);
    if (params.sound) sp.set('sound', params.sound);
    if (params.country) sp.set('country', params.country);
    if (params.language) sp.set('language', params.language);
    if (params.q) sp.set('q', params.q);
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.limit) sp.set('limit', String(params.limit));
    return apiRequest<{
      ok: true;
      videos: VideoItem[];
      totalCount?: number;
      hasMore?: boolean;
      nextCursor?: string | null;
    }>(`/api/videos?${sp.toString()}`);
  },

  getMyVideos: (status: 'all' | 'published' | 'draft' | 'scheduled' = 'all') =>
    apiRequest<{ ok: true; videos: VideoItem[] }>(
      `/api/videos/mine?status=${encodeURIComponent(status)}`
    ),

  getRelatedVideos: (id: string) =>
    apiRequest<{ ok: true; videos: VideoItem[] }>(
      `/api/videos/${encodeURIComponent(id)}/related`
    ),

  getVideoById: (id: string) =>
    apiRequest<{ ok: true; video: VideoItem }>(`/api/videos/${encodeURIComponent(id)}`),

  updateVideo: (
    id: string,
    payload: {
      caption?: string;
      soundTitle?: string;
      category?: string;
      visibility?: 'public' | 'followers' | 'private';
      status?: 'published' | 'draft';
      allowComments?: boolean;
      allowDuet?: boolean;
      allowStitch?: boolean;
      allowDownload?: boolean;
      overlayText?: string;
      subtitles?: string;
      filterPreset?: string;
      country?: string;
      language?: string;
    }
  ) =>
    apiRequest<{ ok: true; video: VideoItem }>(`/api/videos/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),

  publishDraft: (id: string) =>
    apiRequest<{ ok: true; video: VideoItem }>(`/api/videos/${encodeURIComponent(id)}/publish`, {
      method: 'POST',
    }),

  deleteVideo: (id: string) =>
    apiRequest<{ ok: true; deletedId: string }>(`/api/videos/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // ── Sound Library (Real Public Creator Audio) ─────────────────────────────
  getSounds: (q = '') =>
    apiRequest<{
      ok: true;
      trending: SoundLibraryItem[];
      recommended: SoundLibraryItem[];
      saved: SoundLibraryItem[];
      recent: SoundLibraryItem[];
    }>(`/api/sounds${q ? `?q=${encodeURIComponent(q)}` : ''}`),

  toggleSaveSound: (title: string) =>
    apiRequest<{ ok: true; saved: boolean; savedSounds: string[] }>('/api/sounds/save', {
      method: 'POST',
      body: { title },
    }),

  toggleLike: (id: string) =>
    apiRequest<{ ok: true; liked: boolean; likesCount: number }>(
      `/api/videos/${encodeURIComponent(id)}/like`,
      { method: 'POST' }
    ),

  toggleBookmark: (id: string) =>
    apiRequest<{ ok: true; bookmarked: boolean; bookmarksCount: number }>(
      `/api/videos/${encodeURIComponent(id)}/bookmark`,
      { method: 'POST' }
    ),

  toggleRepost: (id: string) =>
    apiRequest<{ ok: true; reposted: boolean; repostsCount: number }>(
      `/api/videos/${encodeURIComponent(id)}/repost`,
      { method: 'POST' }
    ),

  recordView: (id: string) =>
    apiRequest<{ ok: true; viewsCount: number }>(`/api/videos/${encodeURIComponent(id)}/view`, {
      method: 'POST',
    }),

  recordShare: (id: string) =>
    apiRequest<{ ok: true; sharesCount: number }>(`/api/videos/${encodeURIComponent(id)}/share`, {
      method: 'POST',
    }),

  reportVideo: (id: string, reason: string) =>
    apiRequest<{ ok: true }>(`/api/videos/${encodeURIComponent(id)}/report`, {
      method: 'POST',
      body: { reason },
    }),

  getComments: (videoId: string) =>
    apiRequest<{ ok: true; comments: CommentItem[] }>(
      `/api/videos/${encodeURIComponent(videoId)}/comments`
    ),

  addComment: (videoId: string, text: string, parentId?: string | null) =>
    apiRequest<{ ok: true; comment: CommentItem; commentsCount: number }>(
      `/api/videos/${encodeURIComponent(videoId)}/comments`,
      { method: 'POST', body: { text, parentId } }
    ),

  toggleCommentLike: (videoId: string, commentId: string) =>
    apiRequest<{ ok: true; liked: boolean; likesCount: number }>(
      `/api/videos/${encodeURIComponent(videoId)}/comments/${encodeURIComponent(commentId)}/like`,
      { method: 'POST' }
    ),

  deleteComment: (videoId: string, commentId: string) =>
    apiRequest<{ ok: true; commentsCount: number }>(
      `/api/videos/${encodeURIComponent(videoId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' }
    ),

  // ── Profile, Cover, Follow, Block, Mute ───────────────────────────────────
  getProfile: (username: string) =>
    apiRequest<{
      ok: true;
      profile: PublicUser;
      videos: VideoItem[];
      privateVideos: VideoItem[];
      likedVideos: VideoItem[];
      bookmarkedVideos: VideoItem[];
      repostedVideos: VideoItem[];
    }>(`/api/users/${encodeURIComponent(username)}`),

  updateProfile: (payload: {
    displayName?: string;
    bio?: string;
    socialLinks?: SocialLinks;
    privateAccount?: boolean;
    allowMessages?: 'everyone' | 'followers' | 'none';
  }) =>
    apiRequest<{ ok: true; user: PublicUser }>('/api/users/me', {
      method: 'PATCH',
      body: payload,
    }),

  uploadAvatar: async (file: File) => {
    const optimized = await compressImageFile(file, {
      maxDimension: 512,
      quality: 0.85,
      outputName: 'avatar',
    });
    const fd = new FormData();
    fd.append('avatar', optimized, optimized.name);
    return apiRequest<{ ok: true; user: PublicUser }>('/api/users/me/avatar', {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },

  uploadCover: async (file: File) => {
    const optimized = await compressImageFile(file, {
      maxDimension: 1280,
      quality: 0.84,
      outputName: 'cover',
    });
    const fd = new FormData();
    fd.append('cover', optimized, optimized.name);
    return apiRequest<{ ok: true; user: PublicUser }>('/api/users/me/cover', {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },

  getBlockedAndMuted: () =>
    apiRequest<{ ok: true; blocked: PublicUser[]; muted: PublicUser[] }>('/api/users/me/blocked'),
  getUserSettings: () =>
    apiRequest<{
      ok: true;
      preferences: UserPreferences;
      privateAccount: boolean;
      allowMessages: 'everyone' | 'followers' | 'none';
    }>('/api/users/me/settings'),
  updateUserSettings: (
    payload: Partial<UserPreferences> & {
      privateAccount?: boolean;
      allowMessages?: 'everyone' | 'followers' | 'none';
    }
  ) =>
    apiRequest<{ ok: true; preferences: UserPreferences; user: PublicUser }>('/api/users/me/settings', {
      method: 'PATCH',
      body: payload,
    }),
  exportMyData: () => apiRequest<{ ok: true; data: Record<string, unknown> }>('/api/users/me/export'),
  reportSupportProblem: (category: string, details: string) =>
    apiRequest<{ ok: true; reportId: string }>('/api/support/report-problem', {
      method: 'POST',
      body: { category, details },
    }),
  toggleFollow: (userId: string) =>
    apiRequest<{ ok: true; following: boolean; followersCount: number }>(
      `/api/users/${encodeURIComponent(userId)}/follow`,
      { method: 'POST' }
    ),
  toggleBlock: (userId: string) =>
    apiRequest<{ ok: true; blocked: boolean }>(`/api/users/${encodeURIComponent(userId)}/block`, {
      method: 'POST',
    }),
  toggleMute: (userId: string) =>
    apiRequest<{ ok: true; muted: boolean }>(`/api/users/${encodeURIComponent(userId)}/mute`, {
      method: 'POST',
    }),

  // ── Discovery & Search ────────────────────────────────────────────────────
  getHashtags: () =>
    apiRequest<{ ok: true; hashtags: HashtagStat[]; categories: string[] }>('/api/hashtags'),
  getDiscoverOverview: () =>
    apiRequest<{
      ok: true;
      sounds: Array<{ title: string; videosCount: number }>;
      creators: PublicUser[];
      categories: string[];
      searchHistory: string[];
    }>('/api/discover/overview'),
  getSearchSuggestions: (q = '') =>
    apiRequest<{
      ok: true;
      suggestions: Array<{
        type: 'hashtag' | 'user' | 'sound' | 'category';
        label: string;
        query: string;
      }>;
    }>(`/api/search/suggestions?q=${encodeURIComponent(q)}`),
  search: (
    q: string,
    filters: { country?: string; language?: string; category?: string } = {}
  ) => {
    const sp = new URLSearchParams();
    sp.set('q', q);
    if (filters.country && filters.country !== 'all') sp.set('country', filters.country);
    if (filters.language && filters.language !== 'all') sp.set('language', filters.language);
    if (filters.category && filters.category !== 'all') sp.set('category', filters.category);
    return apiRequest<{
      ok: true;
      users: PublicUser[];
      videos: VideoItem[];
      sounds: Array<{ title: string; videosCount: number }>;
      hashtags?: Array<{ tag: string; videosCount: number }>;
    }>(`/api/search?${sp.toString()}`);
  },
  clearSearchHistory: () => apiRequest<{ ok: true }>('/api/search/history', { method: 'DELETE' }),

  // ── Notifications ─────────────────────────────────────────────────────────
  getNotifications: () =>
    apiRequest<{ ok: true; notifications: NotificationItem[] }>('/api/notifications'),
  markNotificationsRead: () =>
    apiRequest<{ ok: true }>('/api/notifications/read', { method: 'POST' }),

  // ── 24h Stories ───────────────────────────────────────────────────────────
  getStories: () => apiRequest<{ ok: true; stories: StoryItem[] }>('/api/stories'),
  createStory: (fd: FormData) =>
    apiRequest<{ ok: true; story: StoryItem }>('/api/stories', {
      method: 'POST',
      body: fd,
      isFormData: true,
    }),
  viewStory: (id: string) =>
    apiRequest<{ ok: true; viewsCount: number }>(`/api/stories/${encodeURIComponent(id)}/view`, {
      method: 'POST',
    }),
  reactStory: (id: string, emoji: string) =>
    apiRequest<{ ok: true; reactions: StoryItem['reactions'] }>(
      `/api/stories/${encodeURIComponent(id)}/react`,
      { method: 'POST', body: { emoji } }
    ),
  deleteStory: (id: string) =>
    apiRequest<{ ok: true }>(`/api/stories/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ── Live Streaming ────────────────────────────────────────────────────────
  getLiveRooms: (includeEnded = false) =>
    apiRequest<{ ok: true; rooms: LiveRoomItem[] }>(`/api/live${includeEnded ? '?includeEnded=1' : ''}`),
  startLiveRoom: (payload: {
    title: string;
    category: string;
    goalTitle?: string;
    goalTarget?: number;
    goalUnit?: 'gifts' | 'coins' | 'likes';
    allowComments?: boolean;
    allowGifts?: boolean;
    allowGuests?: boolean;
    allowPk?: boolean;
    slowModeSec?: number;
    blockedWords?: string[];
  }) => apiRequest<{ ok: true; room: LiveRoomItem }>('/api/live/start', { method: 'POST', body: payload }),
  getLiveViewers: (roomId: string) =>
    apiRequest<{
      ok: true;
      viewerCount: number;
      viewers: LiveViewerItem[];
      topSupporters: Array<{ rank: number; coins: number; user: PublicUser }>;
      dailyRanking: Array<{ rank: number; points: number; user: PublicUser }>;
      guestRequests: PublicUser[];
      activeGuests: PublicUser[];
    }>(`/api/live/${encodeURIComponent(roomId)}/viewers`),
  likeLiveRoom: (roomId: string, count = 1) =>
    apiRequest<{ ok: true; likesCount: number; goalProgress: number }>(
      `/api/live/${encodeURIComponent(roomId)}/like`,
      { method: 'POST', body: { count } }
    ),
  shareLiveRoom: (roomId: string) =>
    apiRequest<{ ok: true; sharesCount: number }>(`/api/live/${encodeURIComponent(roomId)}/share`, {
      method: 'POST',
    }),
  requestLiveGuest: (roomId: string) =>
    apiRequest<{ ok: true; requested: boolean }>(
      `/api/live/${encodeURIComponent(roomId)}/guest-request`,
      { method: 'POST' }
    ),
  reportLiveRoom: (roomId: string, reason: string) =>
    apiRequest<{ ok: true }>(`/api/live/${encodeURIComponent(roomId)}/report`, {
      method: 'POST',
      body: { reason },
    }),
  getLiveMessages: (roomId: string) =>
    apiRequest<{ ok: true; messages: Array<LiveMessageItem & { supporterRank?: number | null }> }>(
      `/api/live/${encodeURIComponent(roomId)}/messages`
    ),
  getLiveGiftEvents: (roomId: string, since = 0) =>
    apiRequest<{
      ok: true;
      roomStatus: 'live' | 'ended';
      viewerCount: number;
      likesCount: number;
      totalGiftsCoins: number;
      goalProgress: number;
      goalTarget: number;
      pkHostScore: number;
      pkOpponentScore: number;
      events: LiveGiftEventItem[];
    }>(`/api/live/${encodeURIComponent(roomId)}/gift-events?since=${encodeURIComponent(String(since))}`),
  sendLiveMessage: (roomId: string, text: string) =>
    apiRequest<{ ok: true; message: LiveMessageItem & { supporterRank?: number | null } }>(
      `/api/live/${encodeURIComponent(roomId)}/messages`,
      {
        method: 'POST',
        body: { text },
      }
    ),
  moderateLiveRoom: (
    roomId: string,
    payload: {
      action: string;
      targetUserId?: string;
      text?: string;
      seconds?: number;
      enabled?: boolean;
      words?: string[];
      goalTitle?: string;
      goalTarget?: number;
      goalUnit?: 'gifts' | 'coins' | 'likes';
    }
  ) =>
    apiRequest<{ ok: true; room: LiveRoomItem }>(`/api/live/${encodeURIComponent(roomId)}/moderate`, {
      method: 'POST',
      body: payload,
    }),
  endLiveRoom: (roomId: string, replayVideoId?: string) =>
    apiRequest<{ ok: true; room: LiveRoomItem; report?: LiveEndReport }>(
      `/api/live/${encodeURIComponent(roomId)}/end`,
      {
        method: 'POST',
        body: { replayVideoId },
      }
    ),

  // ── Direct Messages ───────────────────────────────────────────────────────
  getConversations: () =>
    apiRequest<{ ok: true; conversations: ConversationItem[] }>('/api/messages/conversations'),
  createConversation: (payload: { targetUserId?: string; participantIds?: string[]; isGroup?: boolean; title?: string }) =>
    apiRequest<{ ok: true; conversation: ConversationItem }>('/api/messages/conversations', {
      method: 'POST',
      body: payload,
    }),
  acceptConversation: (id: string) =>
    apiRequest<{ ok: true }>(`/api/messages/conversations/${encodeURIComponent(id)}/accept`, {
      method: 'POST',
    }),
  getDirectMessages: (conversationId: string) =>
    apiRequest<{ ok: true; messages: DirectMessageItem[] }>(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/messages`
    ),
  sendDirectMessage: (conversationId: string, fd: FormData) =>
    apiRequest<{ ok: true; message: DirectMessageItem }>(
      `/api/messages/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: 'POST', body: fd, isFormData: true }
    ),
  reactDirectMessage: (messageId: string, emoji: string) =>
    apiRequest<{ ok: true; reactions: DirectMessageItem['reactions'] }>(
      `/api/messages/${encodeURIComponent(messageId)}/react`,
      { method: 'POST', body: { emoji } }
    ),
  deleteDirectMessage: (messageId: string) =>
    apiRequest<{ ok: true }>(`/api/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' }),
  reportConversation: (conversationId: string, reason: string) =>
    apiRequest<{ ok: true }>(`/api/messages/conversations/${encodeURIComponent(conversationId)}/report`, {
      method: 'POST',
      body: { reason },
    }),

  // ── Virtual Economy, Gifts & Creator Dashboard ────────────────────────────
  getWalletCatalog: () =>
    apiRequest<{
      ok: true;
      gifts: GiftItem[];
      favoriteGiftIds?: string[];
      recentGiftIds?: string[];
      popularGiftIds?: string[];
      coinPacks: CoinPack[];
      creatorSharePercent: number;
      coinRateUsdCentsPer100: number;
    }>('/api/wallet/catalog'),
  toggleFavoriteGift: (giftId: string) =>
    apiRequest<{ ok: true; favorited: boolean; favoriteGiftIds: string[] }>('/api/gifts/favorite', {
      method: 'POST',
      body: { giftId },
    }),
  getWalletSummary: () =>
    apiRequest<{
      ok: true;
      coinBalance: number;
      creatorEarningsCoins: number;
      estimatedEarningsUsdCents: number;
      transactions: WalletTransaction[];
      payouts: PayoutRequestItem[];
    }>('/api/wallet/summary'),
  createCoinPurchaseOrder: (packId: string, paymentReference: string) =>
    apiRequest<{ ok: true; transaction: WalletTransaction; message: string }>('/api/wallet/purchase-order', {
      method: 'POST',
      body: { packId, paymentReference },
    }),
  sendGift: (payload: {
    giftId: string;
    recipientId: string;
    roomId?: string;
    videoId?: string;
    quantity?: number;
    idempotencyKey?: string;
  }) =>
    apiRequest<{ ok: true; coinBalance: number; giftEvent?: LiveGiftEventItem | null }>('/api/gifts/send', {
      method: 'POST',
      body: {
        ...payload,
        idempotencyKey:
          payload.idempotencyKey || `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
      },
    }),
  getGiftRankings: () =>
    apiRequest<{ ok: true; rankings: Array<{ user: PublicUser; coinsEarned: number }> }>('/api/gifts/rankings'),

  getCreatorDashboard: () =>
    apiRequest<{
      ok: true;
      summary: {
        totalViews: number;
        totalFollowers: number;
        profileVisits: number;
        totalLikes: number;
        totalComments: number;
        totalShares: number;
        engagementRate: number;
        coinBalance: number;
        creatorEarningsCoins: number;
        estimatedUsdCents: number;
        monetizationEnabled: boolean;
        premiumTier: 'free' | 'plus';
      };
      videos: VideoItem[];
      liveStreams: LiveRoomItem[];
      payouts: PayoutRequestItem[];
      transactions: WalletTransaction[];
    }>('/api/creator/dashboard'),
  setMonetization: (enabled: boolean) =>
    apiRequest<{ ok: true; user: PublicUser }>('/api/creator/monetization', {
      method: 'POST',
      body: { enabled },
    }),
  requestPayout: (payload: { coinsAmount: number; method: string; destination: string }) =>
    apiRequest<{ ok: true; payout: PayoutRequestItem; remainingEarningsCoins: number }>('/api/creator/payouts', {
      method: 'POST',
      body: payload,
    }),

  // ── ARATRADERS Gemini AI ──────────────────────────────────────────────────
  aiVideoAssist: (payload: {
    topic: string;
    existingCaption?: string;
    posterBase64?: string | null;
    posterMime?: string | null;
  }) =>
    apiRequest<{
      ok: true;
      assist: {
        suggestedCaption: string;
        hashtags: string[];
        category: string;
        autoSubtitles: string;
      };
    }>('/api/ai/video-assist', { method: 'POST', body: payload }),

  aiModerate: (text: string, contentType: 'video' | 'comment' | 'message' | 'profile' | 'report') =>
    apiRequest<{
      ok: true;
      moderation: {
        safe: boolean;
        riskScore: number;
        spamDetected: boolean;
        harmfulDetected: boolean;
        flags: string[];
        summary: string;
      };
    }>('/api/ai/moderate', { method: 'POST', body: { text, contentType } }),

  aiRecommendFeed: () =>
    apiRequest<{ ok: true; rankedIds: string[] }>('/api/ai/recommend', { method: 'POST' }),

  // ── Admin Control Panel ───────────────────────────────────────────────────
  getAdminBootstrapStatus: () =>
    apiRequest<{ ok: true; hasSuperAdmin: boolean; canClaimBootstrap: boolean; currentRole: UserRole }>(
      '/api/admin/bootstrap-status'
    ),
  claimSuperAdmin: (passcode?: string) =>
    apiRequest<{ ok: true; user: PublicUser }>('/api/admin/claim', {
      method: 'POST',
      body: { passcode },
    }),
  getAdminOverview: () =>
    apiRequest<{
      ok: true;
      stats: {
        totalUsers: number;
        onlineUsers: number;
        totalVideos: number;
        totalViews: number;
        activeLiveRooms: number;
        openReports: number;
        pendingCoinOrders: number;
        pendingPayouts: number;
      };
      users: PublicUser[];
      reports: Array<{
        id: string;
        targetType: string;
        targetId: string;
        videoId?: string;
        reporterUsername: string;
        videoCaption: string | null;
        reason: string;
        status: string;
        aiModerationSummary?: string;
        createdAt: number;
      }>;
      gifts: GiftItem[];
      payoutRequests: PayoutRequestItem[];
      transactions: WalletTransaction[];
      settings: {
        categories: string[];
        featuredHashtags: string[];
        announcements: Array<{ id: string; title: string; body: string; active: boolean; createdAt: number }>;
        coinRateUsdCentsPer100: number;
        creatorSharePercent: number;
        maxVideoDurationSec?: number;
      };
      auditLogs: Array<{
        id: string;
        actorUsername: string;
        action: string;
        targetType: string;
        targetId: string;
        details: string;
        ip: string;
        createdAt: number;
      }>;
    }>('/api/admin/overview'),
  adminUpdateUser: (id: string, payload: { verified?: boolean; status?: string; role?: UserRole }) =>
    apiRequest<{ ok: true; user: PublicUser }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  adminResolveReport: (id: string, action: 'remove_video' | 'dismiss' | 'resolve', aiSummary?: string) =>
    apiRequest<{ ok: true }>(`/api/admin/reports/${encodeURIComponent(id)}/resolve`, {
      method: 'POST',
      body: { action, aiSummary },
    }),
  adminVerifyCoinOrder: (txId: string, approve: boolean) =>
    apiRequest<{ ok: true }>(`/api/admin/transactions/${encodeURIComponent(txId)}/verify`, {
      method: 'POST',
      body: { approve },
    }),
  adminReviewPayout: (payoutId: string, approve: boolean, note?: string) =>
    apiRequest<{ ok: true }>(`/api/admin/payouts/${encodeURIComponent(payoutId)}/review`, {
      method: 'POST',
      body: { approve, note },
    }),
  adminCreateGift: (payload: Partial<GiftItem> & { name: string; coinCost: number }) =>
    apiRequest<{ ok: true; gift: GiftItem }>('/api/admin/gifts', { method: 'POST', body: payload }),
  adminUpdateGift: (id: string, payload: Partial<GiftItem>) =>
    apiRequest<{ ok: true; gift: GiftItem }>(`/api/admin/gifts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: payload,
    }),
  adminDeleteGift: (id: string) =>
    apiRequest<{ ok: true; gift: GiftItem }>(`/api/admin/gifts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminUploadGiftAsset: (file: File) => {
    const fd = new FormData();
    fd.append('asset', file, file.name);
    return apiRequest<{ ok: true; url: string; kind: 'image' | 'animation' | 'audio'; filename: string }>(
      '/api/admin/gifts/upload-asset',
      { method: 'POST', body: fd, isFormData: true }
    );
  },
  adminGetGiftAnalytics: () =>
    apiRequest<{ ok: true } & GiftAnalyticsResponse>('/api/admin/gifts/analytics'),
  adminUpdateSettings: (payload: {
    categories?: string[];
    featuredHashtags?: string[];
    creatorSharePercent?: number;
    maxVideoDurationSec?: number;
    newAnnouncement?: { title: string; body: string };
  }) => apiRequest<{ ok: true }>('/api/admin/settings', { method: 'PATCH', body: payload }),
  getAdminStorageHealth: () =>
    apiRequest<{
      ok: true;
      health: StorageHealthSummary;
      maxVideoDurationSec: number;
    }>('/api/admin/storage-health'),
  getAdminBackups: () =>
    apiRequest<{ ok: true; backups: DatabaseBackupItem[] }>('/api/admin/backups'),
  createAdminBackup: () =>
    apiRequest<{ ok: true; backup: DatabaseBackupItem; backups: DatabaseBackupItem[] }>(
      '/api/admin/backups/create',
      { method: 'POST' }
    ),

  // ── Resumable Chunked Video Upload with Live Speed, Cancellation & Idempotency ─
  uploadVideoWithProgress: async (
    formData: FormData,
    onProgress: (pct: number, info?: UploadProgressInfo) => void,
    options: { signal?: AbortSignal; idempotencyKey?: string } = {}
  ): Promise<{ ok: true; video: VideoItem; deduplicated?: boolean }> => {
    const videoEntry = formData.get('video');
    if (!(videoEntry instanceof Blob)) {
      throw new Error('Select or record a video file before posting.');
    }
    const signal = options.signal;
    const ensureNotAborted = () => {
      if (signal?.aborted) {
        throw new DOMException('Upload cancelled by user.', 'AbortError');
      }
    };
    ensureNotAborted();

    const CHUNK_SIZE = Math.floor(1.2 * 1024 * 1024); // 1.2 MB — safe on cPanel & fast on 5G
    const totalSize = videoEntry.size;
    const totalChunks = Math.max(1, Math.ceil(totalSize / CHUNK_SIZE));
    const mimeType = (videoEntry.type || 'video/mp4').split(';')[0].trim().toLowerCase();
    const startedAt = performance.now();

    const emit = (
      percent: number,
      phase: UploadProgressInfo['phase'],
      bytesDone: number
    ) => {
      const elapsedSec = Math.max(0.25, (performance.now() - startedAt) / 1000);
      const speedBytesPerSec = phase === 'uploading' ? Math.round(bytesDone / elapsedSec) : 0;
      onProgress(percent, {
        percent,
        phase,
        uploadedBytes: Math.min(totalSize, bytesDone),
        totalBytes: totalSize,
        speedBytesPerSec,
      });
    };

    emit(1, 'uploading', 0);
    const initRes = await apiRequest<{ ok: true; uploadId: string }>('/api/videos/upload/init', {
      method: 'POST',
      body: { mimeType, totalSize, totalChunks },
      signal,
    });

    const uploadId = initRes.uploadId;
    let uploadedBytes = 0;

    const uploadSingleChunk = (chunkIndex: number, blob: Blob): Promise<void> =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Upload cancelled by user.', 'AbortError'));
          return;
        }
        const chunkFd = new FormData();
        chunkFd.append('uploadId', uploadId);
        chunkFd.append('chunkIndex', String(chunkIndex));
        chunkFd.append('chunk', blob, `chunk_${chunkIndex}.part`);

        const xhr = new XMLHttpRequest();
        const onAbort = () => {
          xhr.abort();
          reject(new DOMException('Upload cancelled by user.', 'AbortError'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        xhr.open('POST', '/api/videos/upload/chunk', true);
        xhr.withCredentials = true;
        xhr.timeout = 45000;
        xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
        if (memoryBearerToken) {
          xhr.setRequestHeader('Authorization', `Bearer ${memoryBearerToken}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            const currentTotal = uploadedBytes + ev.loaded;
            const pct = Math.min(92, Math.max(2, Math.round((currentTotal / totalSize) * 92)));
            emit(pct, 'uploading', currentTotal);
          }
        };
        xhr.onload = () => {
          signal?.removeEventListener('abort', onAbort);
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve();
            return;
          }
          try {
            const parsed = JSON.parse(xhr.responseText || '{}') as { error?: string };
            reject(new Error(parsed.error || `Chunk ${chunkIndex + 1} failed (${xhr.status})`));
          } catch {
            reject(new Error(`Chunk ${chunkIndex + 1} failed (${xhr.status})`));
          }
        };
        xhr.onerror = () => {
          signal?.removeEventListener('abort', onAbort);
          reject(new Error('Network interrupted during chunk upload.'));
        };
        xhr.ontimeout = () => {
          signal?.removeEventListener('abort', onAbort);
          reject(new Error('Chunk upload timed out.'));
        };
        xhr.send(chunkFd);
      });

    for (let i = 0; i < totalChunks; i++) {
      ensureNotAborted();
      const start = i * CHUNK_SIZE;
      const end = Math.min(totalSize, start + CHUNK_SIZE);
      const slice = videoEntry.slice(start, end);

      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        ensureNotAborted();
        try {
          await uploadSingleChunk(i, slice);
          lastErr = null;
          break;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          lastErr = err;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
          }
        }
      }
      if (lastErr) {
        throw lastErr instanceof Error ? lastErr : new Error('Video upload failed. Please try again.');
      }
      uploadedBytes += slice.size;
      emit(Math.min(93, Math.round((uploadedBytes / totalSize) * 92)), 'uploading', uploadedBytes);
    }

    ensureNotAborted();
    emit(95, 'processing', totalSize);

    // Complete upload with metadata + optional compressed poster + optional voiceover
    const completeFd = new FormData();
    completeFd.append('uploadId', uploadId);
    if (options.idempotencyKey && !formData.get('idempotencyKey')) {
      completeFd.append('idempotencyKey', options.idempotencyKey);
    }
    for (const [key, value] of formData.entries()) {
      if (key === 'video') continue;
      if (key === 'poster' && value instanceof File) {
        const compressedPoster = await compressImageFile(value, {
          maxDimension: 960,
          quality: 0.82,
          outputName: 'poster',
        });
        completeFd.append('poster', compressedPoster, compressedPoster.name);
      } else {
        completeFd.append(key, value);
      }
    }

    ensureNotAborted();
    emit(98, 'publishing', totalSize);
    const completeRes = await apiRequest<{ ok: true; video: VideoItem; deduplicated?: boolean }>(
      '/api/videos/upload/complete',
      {
        method: 'POST',
        body: completeFd,
        isFormData: true,
        signal,
      }
    );
    emit(100, 'publishing', totalSize);
    return completeRes;
  },
};
