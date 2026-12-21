import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  CameraOff,
  ChevronRight,
  Clock,
  Crown,
  Flag,
  Flame,
  Gift,
  Heart,
  Mic,
  MicOff,
  Pin,
  Radio,
  RefreshCw,
  Send,
  Share2,
  Shield,
  Sliders,
  Swords,
  Target,
  UserPlus,
  Users,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, formatCompactCount } from '../lib/api';
import { wsClient, type WsEventPayload } from '../lib/ws';
import { giftAudio } from '../lib/giftAudio';
import type {
  GiftItem,
  LiveEndReport,
  LiveGiftEventItem,
  LiveMessageItem,
  LiveRoomItem,
  LiveViewerItem,
  PublicUser,
} from '../types';
import { Avatar } from './Avatar';
import { LiveGiftEngine } from './LiveGiftEngine';
import { LiveGiftShop } from './LiveGiftShop';

interface LiveViewProps {
  currentUser: PublicUser | null;
  onRequireAuth: () => void;
  onOpenWallet: () => void;
  onOpenProfile: (username: string) => void;
  onUserUpdated: (patch: Partial<PublicUser>) => void;
  onActiveRoomChange?: (isActive: boolean) => void;
  onNotify: (msg: string) => void;
}

interface FloatingHeart {
  id: string;
  leftPct: number;
  color: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

const REDUCED_FX_KEY = 'aratraders_live_reduced_fx';

const LIVE_CATEGORIES = ['All', 'General', 'Music', 'Comedy', 'Gaming', 'Sports', 'Education', 'Tech', 'Travel', 'Fashion'];
const HEART_COLORS = ['#fe2c55', '#ff6b81', '#ffd166', '#25f4ee', '#ff8fab'];

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m${String(rem).padStart(2, '0')}s`;
  return `${rem}s`;
}

export function LiveView({
  currentUser,
  onRequireAuth,
  onOpenWallet,
  onOpenProfile,
  onUserUpdated,
  onActiveRoomChange,
  onNotify,
}: LiveViewProps) {
  const [rooms, setRooms] = useState<LiveRoomItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [discoveryCategory, setDiscoveryCategory] = useState('All');
  const [activeRoom, setActiveRoom] = useState<LiveRoomItem | null>(null);
  const [messages, setMessages] = useState<Array<LiveMessageItem & { supporterRank?: number | null }>>([]);
  const [chatInput, setChatInput] = useState('');
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [popularGiftIds, setPopularGiftIds] = useState<string[]>([]);
  const [favoriteGiftIds, setFavoriteGiftIds] = useState<string[]>([]);
  const [recentGiftIds, setRecentGiftIds] = useState<string[]>([]);
  const [giftSoundMuted, setGiftSoundMuted] = useState(() => giftAudio.isMuted());
  const [giftSoundVolume, setGiftSoundVolume] = useState(() => giftAudio.getVolume());
  const [reducedEffects, setReducedEffects] = useState(() => {
    try {
      return localStorage.getItem(REDUCED_FX_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Panels / Sheets
  const [giftOpen, setGiftOpen] = useState(false);
  const [hostToolsOpen, setHostToolsOpen] = useState(false);
  const [viewersPanelOpen, setViewersPanelOpen] = useState<'viewers' | 'ranking' | null>(null);
  const [multiGuestOpen, setMultiGuestOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Inappropriate content');
  const [endReport, setEndReport] = useState<LiveEndReport | null>(null);

  // Real viewer list & rankings data
  const [viewersData, setViewersData] = useState<{
    viewers: LiveViewerItem[];
    topSupporters: Array<{ rank: number; coins: number; user: PublicUser }>;
    dailyRanking: Array<{ rank: number; points: number; user: PublicUser }>;
    guestRequests: PublicUser[];
    activeGuests: PublicUser[];
  }>({ viewers: [], topSupporters: [], dailyRanking: [], guestRequests: [], activeGuests: [] });
  const [guestLayout, setGuestLayout] = useState<'full' | 'split' | 'grid' | 'audio'>('full');
  const [guestRequested, setGuestRequested] = useState(false);

  // Pre-LIVE Creator Control Center modal state
  const [goLiveModal, setGoLiveModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('General');
  const [newGoalTitle, setNewGoalTitle] = useState('LIVE Goal');
  const [newGoalTarget, setNewGoalTarget] = useState(20);
  const [newGoalUnit, setNewGoalUnit] = useState<'gifts' | 'coins' | 'likes'>('gifts');
  const [newAllowComments, setNewAllowComments] = useState(true);
  const [newAllowGifts, setNewAllowGifts] = useState(true);
  const [newAllowGuests, setNewAllowGuests] = useState(true);
  const [newAllowPk, setNewAllowPk] = useState(true);
  const [newSlowModeSec, setNewSlowModeSec] = useState(0);
  const [newBlockedWordsInput, setNewBlockedWordsInput] = useState('');
  const [streamQuality, setStreamQuality] = useState<'hd' | 'sd' | 'saver'>('hd');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [starting, setStarting] = useState(false);

  // Gift animation engine queue & floating hearts
  const [incomingGiftEvents, setIncomingGiftEvents] = useState<LiveGiftEventItem[]>([]);
  const [hearts, setHearts] = useState<FloatingHeart[]>([]);
  const pendingLikesRef = useRef(0);
  const likeFlushTimerRef = useRef<number | null>(null);
  const lastGiftEventTsRef = useRef<number>(Date.now());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());

  // Live elapsed clock & PK countdown
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pkRemainingSec, setPkRemainingSec] = useState<number | null>(null);

  // Moderation & Host Tools state
  const [pinInput, setPinInput] = useState('');
  const [modTargetQuery, setModTargetQuery] = useState('');
  const [modCandidates, setModCandidates] = useState<PublicUser[]>([]);
  const [wordsInput, setWordsInput] = useState('');
  const [goalEditTarget, setGoalEditTarget] = useState(20);
  const [filteredNotice, setFilteredNotice] = useState(false);

  // Real WebRTC & Media state
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [webrtcStatus, setWebrtcStatus] = useState<string>('Ready');
  const [sendingGift, setSendingGift] = useState(false);
  const [followingHost, setFollowingHost] = useState(false);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerMapRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const hostRecorderRef = useRef<MediaRecorder | null>(null);
  const replayChunksRef = useRef<Blob[]>([]);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Inform App.tsx when active room opens/closes so bottom nav bar hides completely
  useEffect(() => {
    onActiveRoomChange?.(Boolean(activeRoom));
    return () => {
      onActiveRoomChange?.(false);
    };
  }, [activeRoom, onActiveRoomChange]);

  const enqueueGiftEvent = (ev: LiveGiftEventItem) => {
    setIncomingGiftEvents((prev) => [...prev, ev]);
  };

  const handleToggleGiftSound = () => {
    const next = !giftSoundMuted;
    giftAudio.setMuted(next);
    setGiftSoundMuted(next);
  };

  const handleChangeGiftVolume = (vol: number) => {
    giftAudio.setVolume(vol);
    setGiftSoundVolume(vol);
    if (vol > 0 && giftSoundMuted) {
      giftAudio.setMuted(false);
      setGiftSoundMuted(false);
    }
  };

  const handleToggleReducedEffects = () => {
    setReducedEffects((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(REDUCED_FX_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Elapsed LIVE timer & PK countdown
  useEffect(() => {
    if (!activeRoom) return;
    const tick = () => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - activeRoom.createdAt) / 1000)));
      if (activeRoom.pkEndsAt) {
        const rem = Math.max(0, Math.ceil((activeRoom.pkEndsAt - Date.now()) / 1000));
        setPkRemainingSec(rem);
      } else {
        setPkRemainingSec(null);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [activeRoom?.id, activeRoom?.createdAt, activeRoom?.pkEndsAt]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const loadRooms = async () => {
    setLoading(true);
    try {
      const [liveRes, catRes] = await Promise.all([api.getLiveRooms(false), api.getWalletCatalog()]);
      setRooms(liveRes.rooms);
      setGifts(catRes.gifts);
      setPopularGiftIds(catRes.popularGiftIds || []);
      setFavoriteGiftIds(catRes.favoriteGiftIds || []);
      setRecentGiftIds(catRes.recentGiftIds || []);
    } catch {
      setRooms([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRooms();
  }, []);

  const loadViewersAndRankings = async (roomId: string) => {
    try {
      const res = await api.getLiveViewers(roomId);
      setViewersData({
        viewers: res.viewers,
        topSupporters: res.topSupporters,
        dailyRanking: res.dailyRanking,
        guestRequests: res.guestRequests,
        activeGuests: res.activeGuests,
      });
    } catch {
      // ignore transient error
    }
  };

  const cleanupMediaAndPeers = () => {
    if (likeFlushTimerRef.current) {
      window.clearTimeout(likeFlushTimerRef.current);
      likeFlushTimerRef.current = null;
    }
    for (const pc of peerMapRef.current.values()) {
      try {
        pc.close();
      } catch {
        // ignore
      }
    }
    peerMapRef.current.clear();
    if (hostRecorderRef.current && hostRecorderRef.current.state !== 'inactive') {
      try {
        hostRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    hostRecorderRef.current = null;
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
  };

  useEffect(() => {
    return () => {
      wsClient.send({ type: 'live:leave' });
      cleanupMediaAndPeers();
    };
  }, []);

  const spawnFloatingHeart = (count = 1) => {
    const batch: FloatingHeart[] = [];
    for (let i = 0; i < Math.min(count, 6); i++) {
      batch.push({
        id: `${Date.now()}_${Math.random()}`,
        leftPct: 68 + Math.random() * 24,
        color: HEART_COLORS[Math.floor(Math.random() * HEART_COLORS.length)],
      });
    }
    setHearts((prev) => [...prev.slice(-16), ...batch]);
    window.setTimeout(() => {
      const ids = new Set(batch.map((b) => b.id));
      setHearts((prev) => prev.filter((h) => !ids.has(h.id)));
    }, 1300);
  };

  const handleTapLike = () => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    spawnFloatingHeart(2);
    pendingLikesRef.current += 1;
    setActiveRoom((prev) =>
      prev
        ? {
            ...prev,
            likesCount: (prev.likesCount || 0) + 1,
            goalProgress: prev.goalUnit === 'likes' ? (prev.goalProgress || 0) + 1 : prev.goalProgress,
          }
        : prev
    );
    if (!likeFlushTimerRef.current) {
      likeFlushTimerRef.current = window.setTimeout(() => {
        const count = pendingLikesRef.current;
        pendingLikesRef.current = 0;
        likeFlushTimerRef.current = null;
        if (count > 0 && activeRoom) {
          void api.likeLiveRoom(activeRoom.id, Math.min(25, count)).catch(() => {});
        }
      }, 450);
    }
  };

  // WebSocket real-time synchronization, reliable WebRTC signaling & gift catch-up sync
  useEffect(() => {
    if (!activeRoom) return;
    const roomId = activeRoom.id;
    const isHostRoom = activeRoom.isHost;
    lastGiftEventTsRef.current = Date.now() - 2000;
    pendingIceRef.current.clear();

    wsClient.connect();
    wsClient.joinLiveRoom(roomId);

    const flushPendingIce = async (socketId: string, pc: RTCPeerConnection) => {
      const queued = pendingIceRef.current.get(socketId);
      if (!queued || queued.length === 0) return;
      pendingIceRef.current.delete(socketId);
      for (const candidate of queued) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
    };

    const createOfferForViewer = async (viewerSocketId: string) => {
      if (!localStreamRef.current) return;
      if (!viewerSocketId || viewerSocketId === wsClient.getSocketId()) return;

      // Close any stale connection for this viewer before negotiating a fresh offer
      const prevPc = peerMapRef.current.get(viewerSocketId);
      if (prevPc) {
        try {
          prevPc.close();
        } catch {
          // ignore
        }
        peerMapRef.current.delete(viewerSocketId);
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peerMapRef.current.set(viewerSocketId, pc);
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          wsClient.send({
            type: 'webrtc:ice',
            targetSocketId: viewerSocketId,
            payload: ev.candidate,
          });
        }
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          peerMapRef.current.delete(viewerSocketId);
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsClient.send({
        type: 'webrtc:offer',
        targetSocketId: viewerSocketId,
        payload: offer,
      });
    };

    const syncMissedGifts = async () => {
      try {
        const res = await api.getLiveGiftEvents(roomId, lastGiftEventTsRef.current);
        if (res.events && res.events.length > 0) {
          let maxTs = lastGiftEventTsRef.current;
          for (const gEv of res.events) {
            if (gEv.createdAt > maxTs) maxTs = gEv.createdAt;
            enqueueGiftEvent(gEv);
          }
          lastGiftEventTsRef.current = maxTs;
        }
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                totalGiftsCoins: Math.max(prev.totalGiftsCoins, res.totalGiftsCoins ?? 0),
                likesCount: Math.max(prev.likesCount || 0, res.likesCount ?? 0),
                viewerCount: Math.max(1, res.viewerCount ?? prev.viewerCount),
                pkHostScore: typeof res.pkHostScore === 'number' ? res.pkHostScore : prev.pkHostScore,
                pkOpponentScore:
                  typeof res.pkOpponentScore === 'number' ? res.pkOpponentScore : prev.pkOpponentScore,
                goalProgress: typeof res.goalProgress === 'number' ? res.goalProgress : prev.goalProgress,
              }
            : prev
        );
      } catch {
        // Ignore transient network hiccups
      }
    };

    // Viewer WebRTC stream request retry loop (eliminates late-join / proxy race black screens)
    let rtcRetries = 0;
    const requestStreamFromHost = () => {
      if (isHostRoom) return;
      const hasLiveVideo =
        remoteVideoRef.current &&
        remoteVideoRef.current.srcObject instanceof MediaStream &&
        remoteVideoRef.current.srcObject.getTracks().some((t) => t.readyState === 'live');
      if (hasLiveVideo) return;
      wsClient.send({ type: 'live:rtc_request', roomId });
    };

    const rtcRetryTimer: number | null = !isHostRoom
      ? window.setInterval(() => {
          rtcRetries += 1;
          if (rtcRetries > 5) {
            if (rtcRetryTimer !== null) window.clearInterval(rtcRetryTimer);
            return;
          }
          requestStreamFromHost();
        }, 3200)
      : null;

    // Periodic lightweight catch-up sync so gifts ALWAYS reach host & viewers even on flaky proxies
    const giftCatchupTimer = window.setInterval(() => {
      void syncMissedGifts();
    }, 3500);

    const unsub = wsClient.subscribe(async (ev: WsEventPayload) => {
      if (ev.type === 'ws:ready') {
        void syncMissedGifts();
        if (!isHostRoom) {
          window.setTimeout(requestStreamFromHost, 350);
        }
        return;
      }

      if (ev.roomId && ev.roomId !== roomId) return;

      if (ev.type === 'live:joined') {
        if (typeof ev.viewerCount === 'number') {
          setActiveRoom((prev) => (prev ? { ...prev, viewerCount: ev.viewerCount as number } : prev));
        }
        if (!isHostRoom) {
          setWebrtcStatus(ev.hostOnline ? 'Connecting video...' : 'Live chat active');
          if (ev.hostOnline) {
            window.setTimeout(requestStreamFromHost, 200);
          }
        }
      } else if (ev.type === 'live:rtc_request') {
        if (
          isHostRoom &&
          typeof ev.fromSocketId === 'string' &&
          ev.fromSocketId !== wsClient.getSocketId() &&
          localStreamRef.current
        ) {
          try {
            await createOfferForViewer(ev.fromSocketId);
          } catch {
            // ignore transient peer failure
          }
        }
      } else if (ev.type === 'live:viewers') {
        const viewerCount = typeof ev.viewerCount === 'number' ? ev.viewerCount : activeRoom.viewerCount;
        setActiveRoom((prev) => (prev ? { ...prev, viewerCount } : prev));
        void loadViewersAndRankings(roomId);
        if (
          isHostRoom &&
          typeof ev.joinedSocketId === 'string' &&
          ev.joinedSocketId !== wsClient.getSocketId() &&
          localStreamRef.current
        ) {
          try {
            await createOfferForViewer(ev.joinedSocketId);
          } catch {
            // ignore peer setup failure
          }
        }
      } else if (ev.type === 'live:like') {
        if (ev.userId !== currentUser?.id) {
          spawnFloatingHeart(Math.min(4, Number(ev.delta || 1)));
          setActiveRoom((prev) =>
            prev
              ? {
                  ...prev,
                  likesCount: typeof ev.likesCount === 'number' ? ev.likesCount : prev.likesCount,
                  goalProgress: typeof ev.goalProgress === 'number' ? ev.goalProgress : prev.goalProgress,
                }
              : prev
          );
        }
      } else if (ev.type === 'live:share') {
        setActiveRoom((prev) =>
          prev && typeof ev.sharesCount === 'number' ? { ...prev, sharesCount: ev.sharesCount } : prev
        );
      } else if (ev.type === 'live:message' && ev.message) {
        const msg = ev.message as LiveMessageItem & { supporterRank?: number | null };
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-119), msg]));
      } else if (ev.type === 'live:gift') {
        const msg = ev.message as (LiveMessageItem & { supporterRank?: number | null }) | undefined;
        if (msg) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-119), msg]));
        }
        const hydrated = ev.giftEvent as LiveGiftEventItem | undefined;
        if (hydrated && hydrated.eventId) {
          if (hydrated.createdAt > lastGiftEventTsRef.current) {
            lastGiftEventTsRef.current = hydrated.createdAt;
          }
          enqueueGiftEvent(hydrated);
        } else {
          const gift = ev.gift as GiftItem & { quantity?: number; totalCost?: number };
          const sender = ev.sender as PublicUser | undefined;
          if (gift) {
            const nowTs = Date.now();
            enqueueGiftEvent({
              eventId: (ev.eventId as string) || `ws_${nowTs}_${Math.random()}`,
              roomId,
              senderId: sender?.id || 'unknown',
              recipientId: activeRoom.host.id,
              giftId: gift.id,
              giftName: gift.name,
              giftIcon: gift.icon,
              giftCategory: gift.category || 'basic',
              animationStyle: gift.animationStyle || 'basic',
              effectKey: gift.effectKey || 'rose',
              displayStyle: gift.displayStyle || 'pill',
              rarity: gift.rarity || 'common',
              durationMs: gift.durationMs || 3200,
              priority: gift.priority || 20,
              thumbnailUrl: gift.thumbnailUrl || null,
              animationAssetUrl: gift.animationAssetUrl || null,
              soundAssetUrl: gift.soundAssetUrl || null,
              quantity: gift.quantity || 1,
              unitCoinCost: gift.coinCost,
              totalCoins: gift.totalCost || gift.coinCost,
              comboCount: gift.quantity || 1,
              comboKey: `${sender?.id || 'u'}:${gift.id}`,
              createdAt: nowTs,
              sender: sender || null,
            });
          }
        }
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                totalGiftsCoins:
                  typeof ev.totalGiftsCoins === 'number' ? ev.totalGiftsCoins : prev.totalGiftsCoins,
                pkHostScore: typeof ev.pkHostScore === 'number' ? ev.pkHostScore : prev.pkHostScore,
                pkOpponentScore:
                  typeof ev.pkOpponentScore === 'number' ? ev.pkOpponentScore : prev.pkOpponentScore,
                goalProgress: typeof ev.goalProgress === 'number' ? ev.goalProgress : prev.goalProgress,
              }
            : prev
        );
      } else if (ev.type === 'live:pin') {
        setActiveRoom((prev) =>
          prev ? { ...prev, pinnedMessage: String(ev.pinnedMessage || '') } : prev
        );
      } else if (ev.type === 'live:settings') {
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                slowModeSec: typeof ev.slowModeSec === 'number' ? ev.slowModeSec : prev.slowModeSec,
                allowComments: typeof ev.allowComments === 'boolean' ? ev.allowComments : prev.allowComments,
                allowGifts: typeof ev.allowGifts === 'boolean' ? ev.allowGifts : prev.allowGifts,
                goalTitle: typeof ev.goalTitle === 'string' ? ev.goalTitle : prev.goalTitle,
                goalTarget: typeof ev.goalTarget === 'number' ? ev.goalTarget : prev.goalTarget,
                goalUnit:
                  ev.goalUnit === 'gifts' || ev.goalUnit === 'coins' || ev.goalUnit === 'likes'
                    ? ev.goalUnit
                    : prev.goalUnit,
                goalProgress: typeof ev.goalProgress === 'number' ? ev.goalProgress : prev.goalProgress,
              }
            : prev
        );
      } else if (ev.type === 'live:guest_request') {
        void loadViewersAndRankings(roomId);
        if (isHostRoom) {
          const reqUser = ev.requester as PublicUser | undefined;
          onNotify(`@${reqUser?.username || 'A viewer'} requested to join as a guest.`);
        }
      } else if (ev.type === 'live:guest_update') {
        const guestIds = Array.isArray(ev.guestIds) ? (ev.guestIds as string[]) : [];
        setActiveRoom((prev) => (prev ? { ...prev, guestIds } : prev));
        void loadViewersAndRankings(roomId);
      } else if (ev.type === 'live:pk_update') {
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                pkOpponentId: (ev.pkOpponentId as string | null) ?? null,
                pkHostScore: Number(ev.pkHostScore || 0),
                pkOpponentScore: Number(ev.pkOpponentScore || 0),
                pkEndsAt: (ev.pkEndsAt as number | null) ?? null,
              }
            : prev
        );
      } else if (ev.type === 'live:blocked') {
        onNotify('You were removed from this live stream by a moderator.');
        leaveRoom();
      } else if (ev.type === 'live:ended') {
        const rep = ev.report as LiveEndReport | undefined;
        onNotify('The live stream has ended.');
        leaveRoom();
        if (rep) setEndReport(rep);
        void loadRooms();
      } else if (ev.type === 'webrtc:offer' && !isHostRoom && typeof ev.fromSocketId === 'string') {
        const existingPc = peerMapRef.current.get(ev.fromSocketId);
        if (existingPc) {
          try {
            existingPc.close();
          } catch {
            // ignore
          }
        }
        const pc = new RTCPeerConnection(RTC_CONFIG);
        peerMapRef.current.set(ev.fromSocketId, pc);
        pc.ontrack = (trackEv) => {
          if (remoteVideoRef.current && trackEv.streams[0]) {
            remoteVideoRef.current.srcObject = trackEv.streams[0];
            void remoteVideoRef.current.play().catch(() => {});
            setWebrtcStatus('LIVE');
          }
        };
        pc.onicecandidate = (iceEv) => {
          if (iceEv.candidate) {
            wsClient.send({
              type: 'webrtc:ice',
              targetSocketId: ev.fromSocketId,
              payload: iceEv.candidate,
            });
          }
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setWebrtcStatus('LIVE');
          } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
            setWebrtcStatus('Reconnecting...');
            window.setTimeout(requestStreamFromHost, 1200);
          }
        };
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(ev.payload as RTCSessionDescriptionInit));
          await flushPendingIce(ev.fromSocketId, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          wsClient.send({
            type: 'webrtc:answer',
            targetSocketId: ev.fromSocketId,
            payload: answer,
          });
        } catch {
          setWebrtcStatus('Live chat active');
        }
      } else if (ev.type === 'webrtc:answer' && typeof ev.fromSocketId === 'string') {
        const pc = peerMapRef.current.get(ev.fromSocketId);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(ev.payload as RTCSessionDescriptionInit)).catch(() => {});
          await flushPendingIce(ev.fromSocketId, pc);
        }
      } else if (ev.type === 'webrtc:ice' && typeof ev.fromSocketId === 'string' && ev.payload) {
        const pc = peerMapRef.current.get(ev.fromSocketId);
        const candidate = ev.payload as RTCIceCandidateInit;
        if (pc && pc.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        } else {
          const list = pendingIceRef.current.get(ev.fromSocketId) || [];
          list.push(candidate);
          pendingIceRef.current.set(ev.fromSocketId, list.slice(-40));
        }
      }
    });

    return () => {
      unsub();
      if (rtcRetryTimer) window.clearInterval(rtcRetryTimer);
      window.clearInterval(giftCatchupTimer);
      wsClient.leaveLiveRoom();
    };
  }, [activeRoom?.id]);

  const leaveRoom = () => {
    wsClient.leaveLiveRoom();
    cleanupMediaAndPeers();
    setActiveRoom(null);
    setMessages([]);
    setIncomingGiftEvents([]);
    setGiftOpen(false);
    setHostToolsOpen(false);
    setViewersPanelOpen(null);
    setMultiGuestOpen(false);
    setReportOpen(false);
    setGuestRequested(false);
    setWebrtcStatus('Ready');
  };

  const joinRoom = async (room: LiveRoomItem) => {
    cleanupMediaAndPeers();
    setActiveRoom(room);
    setGoalEditTarget(room.goalTarget || 20);
    setWordsInput((room.blockedWords || []).join(', '));
    setWebrtcStatus(room.isHost ? 'Broadcasting' : 'Connecting...');
    try {
      const [msgRes] = await Promise.all([
        api.getLiveMessages(room.id),
        loadViewersAndRankings(room.id),
      ]);
      setMessages(msgRes.messages);
    } catch {
      setMessages([]);
    }
  };

  const acquireCameraStream = async (facing: 'user' | 'environment', quality: 'hd' | 'sd' | 'saver') => {
    const constraints: MediaStreamConstraints = {
      video: {
        facingMode: facing,
        width: quality === 'hd' ? { ideal: 1080 } : quality === 'sd' ? { ideal: 720 } : { ideal: 480 },
        height: quality === 'hd' ? { ideal: 1920 } : quality === 'sd' ? { ideal: 1280 } : { ideal: 854 },
      },
      audio: true,
    };
    return navigator.mediaDevices.getUserMedia(constraints);
  };

  const handleStartLive = async () => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (newTitle.trim().length < 2) {
      onNotify('Enter a title for your LIVE stream.');
      return;
    }
    setStarting(true);
    try {
      let stream: MediaStream | null = null;
      if (typeof navigator.mediaDevices?.getUserMedia === 'function') {
        try {
          stream = await acquireCameraStream(facingMode, streamQuality);
          localStreamRef.current = stream;
        } catch {
          onNotify('Camera/mic permission unavailable — starting LIVE with chat & audio controls.');
        }
      }

      const blockedWords = newBlockedWordsInput
        .split(',')
        .map((w) => w.trim().toLowerCase())
        .filter(Boolean);

      const res = await api.startLiveRoom({
        title: newTitle.trim(),
        category: newCategory,
        goalTitle: newGoalTitle.trim() || 'LIVE Goal',
        goalTarget: Math.max(1, Number(newGoalTarget || 20)),
        goalUnit: newGoalUnit,
        allowComments: newAllowComments,
        allowGifts: newAllowGifts,
        allowGuests: newAllowGuests,
        allowPk: newAllowPk,
        slowModeSec: newSlowModeSec,
        blockedWords,
      });

      setGoLiveModal(false);
      setNewTitle('');
      setActiveRoom(res.room);
      setGoalEditTarget(res.room.goalTarget || 20);
      setWordsInput((res.room.blockedWords || []).join(', '));
      setMessages([]);
      setWebrtcStatus(stream ? 'LIVE' : 'LIVE (Chat Mode)');
      void loadViewersAndRankings(res.room.id);

      window.setTimeout(() => {
        if (localVideoRef.current && stream) {
          localVideoRef.current.srcObject = stream;
          void localVideoRef.current.play().catch(() => {});
        }
      }, 100);

      if (stream && typeof MediaRecorder !== 'undefined') {
        replayChunksRef.current = [];
        try {
          const rec = new MediaRecorder(stream, {
            mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
              ? 'video/webm;codecs=vp8,opus'
              : 'video/webm',
          });
          rec.ondataavailable = (ev) => {
            if (ev.data.size > 0) replayChunksRef.current.push(ev.data);
          };
          rec.start(1000);
          hostRecorderRef.current = rec;
        } catch {
          // ignore if MediaRecorder codec unavailable
        }
      }

      onNotify('You are now LIVE on ARATRADERS!');
    } catch (err) {
      cleanupMediaAndPeers();
      onNotify(err instanceof Error ? err.message : 'Failed to start LIVE.');
    } finally {
      setStarting(false);
    }
  };

  const handleFlipCamera = async () => {
    if (!activeRoom?.isHost || !navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const nextStream = await acquireCameraStream(nextFacing, streamQuality);
      const nextVideoTrack = nextStream.getVideoTracks()[0];
      const oldStream = localStreamRef.current;
      if (oldStream && nextVideoTrack) {
        oldStream.getVideoTracks().forEach((t) => {
          t.stop();
          oldStream.removeTrack(t);
        });
        oldStream.addTrack(nextVideoTrack);
        for (const pc of peerMapRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) await sender.replaceTrack(nextVideoTrack);
        }
        nextStream.getAudioTracks().forEach((t) => t.stop());
      } else {
        localStreamRef.current = nextStream;
      }
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      setFacingMode(nextFacing);
    } catch {
      onNotify('Could not switch camera on this device.');
    }
  };

  const handleEndLive = async (saveReplay: boolean) => {
    if (!activeRoom) return;
    let replayVideoId: string | undefined;
    try {
      if (saveReplay && hostRecorderRef.current && hostRecorderRef.current.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          if (!hostRecorderRef.current) return resolve();
          hostRecorderRef.current.onstop = () => resolve();
          hostRecorderRef.current.stop();
        });
      }
      if (saveReplay && replayChunksRef.current.length > 0) {
        const blob = new Blob(replayChunksRef.current, { type: 'video/webm' });
        const fd = new FormData();
        fd.append('video', blob, `live-replay-${Date.now()}.webm`);
        fd.append('caption', `LIVE Replay: ${activeRoom.title} #live #aratraders`);
        fd.append('category', activeRoom.category);
        fd.append('visibility', 'public');
        const up = await api.uploadVideoWithProgress(fd, () => {});
        replayVideoId = up.video.id;
      }
      const ended = await api.endLiveRoom(activeRoom.id, replayVideoId);
      onNotify(replayVideoId ? 'LIVE ended and replay published!' : 'LIVE stream ended.');
      leaveRoom();
      if (ended.report) setEndReport(ended.report);
      void loadRooms();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to end LIVE.');
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !chatInput.trim()) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const text = chatInput.trim();
    setChatInput('');
    try {
      await api.sendLiveMessage(activeRoom.id, text);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to send comment.';
      if (message.toLowerCase().includes('filtered')) {
        setFilteredNotice(true);
      }
      onNotify(message);
    }
  };

  const handleFollowHost = async () => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (activeRoom.isHost || followingHost) return;
    setFollowingHost(true);
    try {
      const res = await api.toggleFollow(activeRoom.host.id);
      setActiveRoom((prev) =>
        prev
          ? {
              ...prev,
              host: { ...prev.host, isFollowing: res.following, followersCount: res.followersCount },
            }
          : prev
      );
      onNotify(res.following ? `Following @${activeRoom.host.username}` : `Unfollowed @${activeRoom.host.username}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update follow.');
    } finally {
      setFollowingHost(false);
    }
  };

  const handleLocalPreviewGift = (gift: GiftItem, qty: number) => {
    if (!activeRoom) return;
    setGiftOpen(false);
    const nowTs = Date.now();
    // Local-only preview: NEVER calls backend or broadcasts to room
    enqueueGiftEvent({
      eventId: `preview_${gift.id}_${nowTs}`,
      roomId: activeRoom.id,
      senderId: currentUser?.id || 'preview',
      recipientId: activeRoom.host.id,
      giftId: gift.id,
      giftName: gift.name,
      giftIcon: gift.icon,
      giftCategory: gift.category || 'basic',
      animationStyle: gift.animationStyle || 'basic',
      effectKey: gift.effectKey || 'rose',
      displayStyle: gift.displayStyle || 'pill',
      rarity: gift.rarity || 'common',
      durationMs: gift.durationMs || 3600,
      priority: (gift.priority || 50) + 100,
      thumbnailUrl: gift.thumbnailUrl || null,
      animationAssetUrl: gift.animationAssetUrl || null,
      soundAssetUrl: gift.soundAssetUrl || null,
      quantity: qty,
      unitCoinCost: gift.coinCost,
      totalCoins: gift.coinCost * qty,
      comboCount: qty,
      comboKey: `preview:${gift.id}`,
      createdAt: nowTs,
      sender: currentUser || {
        id: 'preview',
        username: 'preview',
        displayName: 'You (Preview)',
        bio: '',
        avatarUrl: null,
        verified: false,
        role: 'user',
        status: 'active',
        followersCount: 0,
        followingCount: 0,
        totalLikes: 0,
        videosCount: 0,
        createdAt: nowTs,
      },
      isLocalPreview: true,
    });
  };

  const handleToggleFavoriteGift = async (giftId: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleFavoriteGift(giftId);
      setFavoriteGiftIds(res.favoriteGiftIds);
    } catch {
      // ignore transient failure
    }
  };

  const handleSendGift = async (giftOrId: GiftItem | string, qty = 1) => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const chosen = typeof giftOrId === 'string' ? gifts.find((g) => g.id === giftOrId) : giftOrId;
    if (!chosen) return;

    const totalCost = chosen.coinCost * qty;
    if ((currentUser.coinBalance ?? 0) < totalCost) {
      onNotify(`Insufficient coins (${totalCost.toLocaleString()} needed). Opening recharge...`);
      setGiftOpen(false);
      onOpenWallet();
      return;
    }

    setSendingGift(true);
    try {
      const idempotencyKey = `g_${activeRoom.id}_${chosen.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await api.sendGift({
        giftId: chosen.id,
        recipientId: activeRoom.host.id,
        roomId: activeRoom.id,
        quantity: qty,
        idempotencyKey,
      });
      onUserUpdated({ coinBalance: res.coinBalance });
      setRecentGiftIds((prev) => [chosen.id, ...prev.filter((id) => id !== chosen.id)].slice(0, 16));

      // Feed server-confirmed giftEvent immediately for zero-latency sender feedback
      // (LiveGiftEngine deduplicates by eventId when the WS broadcast arrives milliseconds later)
      if (res.giftEvent) {
        if (res.giftEvent.createdAt > lastGiftEventTsRef.current) {
          lastGiftEventTsRef.current = res.giftEvent.createdAt;
        }
        enqueueGiftEvent(res.giftEvent);
      }

      // Close shop automatically for big cinematic gifts so sender enjoys full-screen stage
      if (chosen.animationStyle === 'super' || chosen.animationStyle === 'cosmic') {
        setGiftOpen(false);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to send gift.');
    } finally {
      setSendingGift(false);
    }
  };

  const handleShareLive = async () => {
    if (!activeRoom) return;
    const url = `${window.location.origin}/?live=${encodeURIComponent(activeRoom.id)}`;
    void api.shareLiveRoom(activeRoom.id).catch(() => {});
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${activeRoom.host.displayName} is LIVE on ARATRADERS`,
          text: activeRoom.title,
          url,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(url).catch(() => {});
    onNotify('LIVE link copied to clipboard!');
  };

  const handleRequestGuest = async () => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.requestLiveGuest(activeRoom.id);
      setGuestRequested(true);
      onNotify('Guest request sent to host!');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send guest request.');
    }
  };

  const handleSubmitReport = async () => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.reportLiveRoom(activeRoom.id, reportReason);
      setReportOpen(false);
      onNotify('Report submitted to ARATRADERS moderation team.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Report failed.');
    }
  };

  const handleSearchModUser = async (q: string) => {
    setModTargetQuery(q);
    if (!q.trim()) {
      setModCandidates([]);
      return;
    }
    try {
      const res = await api.search(q.trim());
      setModCandidates(res.users);
    } catch {
      setModCandidates([]);
    }
  };

  const handleModerate = async (
    action: string,
    payload: {
      targetUserId?: string;
      text?: string;
      seconds?: number;
      enabled?: boolean;
      words?: string[];
      goalTitle?: string;
      goalTarget?: number;
      goalUnit?: 'gifts' | 'coins' | 'likes';
    } = {}
  ) => {
    if (!activeRoom) return;
    try {
      const res = await api.moderateLiveRoom(activeRoom.id, { action, ...payload });
      setActiveRoom((prev) => (prev ? { ...prev, ...res.room } : prev));
      if (action === 'pin') setPinInput('');
      void loadViewersAndRankings(activeRoom.id);
      onNotify('LIVE settings updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    const next = !micOn;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicOn(next);
  };

  const toggleCam = () => {
    if (!localStreamRef.current) return;
    const next = !camOn;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamOn(next);
  };

  const toggleSpeaker = () => {
    const next = !speakerMuted;
    setSpeakerMuted(next);
    if (remoteVideoRef.current) remoteVideoRef.current.muted = next;
  };

  const roseGift = gifts.find((g) => g.name.toLowerCase().includes('rose')) || gifts[0];

  // ── FULL-SCREEN TIKTOK-STYLE LIVE ROOM OVERLAY (Matching Reference Screenshot) ──
  if (activeRoom) {
    const goalTarget = Math.max(1, activeRoom.goalTarget || 20);
    const goalProgress = Math.max(0, activeRoom.goalProgress || 0);
    const goalPct = Math.min(100, Math.round((goalProgress / goalTarget) * 100));
    const pkTotal = Math.max(1, activeRoom.pkHostScore + activeRoom.pkOpponentScore);
    const pkHostPct = Math.round((activeRoom.pkHostScore / pkTotal) * 100);

    return (
      <div className="fixed inset-0 lg:left-[244px] z-[55] bg-black text-white flex items-center justify-center select-none">
        <div className="relative w-full h-full lg:max-w-[500px] lg:h-[94dvh] lg:rounded-3xl overflow-hidden bg-black shadow-2xl">
          {/* FULL-SCREEN LIVE VIDEO STAGE (Tap anywhere to send heart likes!) */}
          <div
            onClick={handleTapLike}
            className="absolute inset-0 cursor-pointer"
          >
            {activeRoom.isHost ? (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <video
                ref={remoteVideoRef}
                autoPlay
                muted={speakerMuted}
                playsInline
                className="w-full h-full object-cover"
              />
            )}

            {/* Subtle top & bottom gradient scrims for crisp readability over bright/dark video */}
            <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/65 via-black/25 to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-80 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />
          </div>

          {/* FLOATING TAP HEARTS */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden z-20">
            {hearts.map((h) => (
              <span
                key={h.id}
                style={{ left: `${h.leftPct}%`, color: h.color }}
                className="absolute bottom-24 text-2xl animate-bounce opacity-90 drop-shadow"
              >
                ❤️
              </span>
            ))}
          </div>

          {/* TOP OVERLAY HEADER — EXACT REFERENCE SCREENSHOT STRUCTURE */}
          <div className="absolute top-3 inset-x-3 z-20 flex items-start justify-between gap-2">
            {/* Top-Left: Host Profile Pill + Follow + Daily Ranking Pill */}
            <div className="flex flex-col gap-1.5 min-w-0">
              <div className="flex items-center gap-2 bg-black/40 backdrop-blur-md rounded-full pl-1 pr-2 py-1 max-w-[235px]">
                <button
                  type="button"
                  onClick={() => onOpenProfile(activeRoom.host.username)}
                  className="flex items-center gap-1.5 min-w-0 text-left"
                >
                  <Avatar
                    src={activeRoom.host.avatarUrl}
                    name={activeRoom.host.displayName}
                    size="sm"
                  />
                  <div className="min-w-0 pr-0.5">
                    <p className="text-[12px] font-bold leading-tight truncate flex items-center gap-1 text-white">
                      <span className="truncate">{activeRoom.host.displayName}</span>
                      {activeRoom.host.verified && (
                        <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      )}
                    </p>
                    <p className="text-[10px] text-white/80 leading-tight tabular-nums">
                      {formatCompactCount(activeRoom.likesCount || 0)} likes
                    </p>
                  </div>
                </button>
                {!activeRoom.isHost && (
                  <button
                    type="button"
                    onClick={() => void handleFollowHost()}
                    className={`h-7 px-3 rounded-full text-[11px] font-bold shrink-0 transition-colors ${
                      activeRoom.host.isFollowing
                        ? 'bg-white/20 text-white'
                        : 'bg-[#fe2c55] hover:bg-[#e8264d] text-white shadow'
                    }`}
                  >
                    {activeRoom.host.isFollowing ? 'Following' : '+ Follow'}
                  </button>
                )}
              </div>

              {/* Daily Ranking Floating Badge */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void loadViewersAndRankings(activeRoom.id);
                    setViewersPanelOpen('ranking');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/38 backdrop-blur-md text-[11px] font-semibold text-white/95 hover:bg-black/55"
                >
                  <Flame className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                  <span>
                    {activeRoom.dailyRank ? `Daily Ranking #${activeRoom.dailyRank}` : 'Daily Ranking'}
                  </span>
                </button>
                <span className="px-2 py-0.5 rounded-full bg-black/35 backdrop-blur-md text-[10px] font-medium text-emerald-300">
                  ● {webrtcStatus}
                </span>
              </div>
            </div>

            {/* Top-Right: Viewer Mini Avatars + Viewer Count + Close X + LIVE Goal Widget */}
            <div className="flex flex-col items-end gap-2 shrink-0">
              <div className="flex items-center gap-1.5">
                {/* Connected viewer mini avatars */}
                {(activeRoom.activeViewerAvatars || []).slice(0, 2).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      void loadViewersAndRankings(activeRoom.id);
                      setViewersPanelOpen('viewers');
                    }}
                    className="w-7 h-7 rounded-full ring-1 ring-white/40 overflow-hidden bg-black/40"
                    title={`@${v.username}`}
                  >
                    <Avatar src={v.avatarUrl} name={v.displayName} size="xs" />
                  </button>
                ))}
                {/* Real viewer count pill */}
                <button
                  type="button"
                  onClick={() => {
                    void loadViewersAndRankings(activeRoom.id);
                    setViewersPanelOpen('viewers');
                  }}
                  className="h-8 px-2.5 rounded-full bg-black/40 backdrop-blur-md text-[12px] font-bold inline-flex items-center gap-1 tabular-nums text-white"
                  aria-label="Active viewers"
                >
                  <Users className="w-3.5 h-3.5 text-white/85" />
                  <span>{activeRoom.viewerCount}</span>
                </button>
                {/* Close LIVE */}
                <button
                  type="button"
                  onClick={leaveRoom}
                  aria-label="Leave LIVE"
                  className="w-8 h-8 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white hover:bg-black/60"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Floating LIVE Goal Widget (Matching Screenshot 5/20 + duration!) */}
              <button
                type="button"
                onClick={() => {
                  if (activeRoom.isHost) setHostToolsOpen(true);
                  else setGiftOpen(true);
                }}
                className="px-2.5 py-1.5 rounded-xl bg-black/45 backdrop-blur-md border border-white/10 text-right min-w-[104px]"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-extrabold tabular-nums">
                  <span className="text-amber-300">
                    {goalProgress}/{goalTarget}
                  </span>
                  <span className="text-[10px] font-medium text-white/75 inline-flex items-center gap-0.5">
                    <Clock className="w-2.5 h-2.5" />
                    {formatDuration(elapsedSec)}
                  </span>
                </div>
                <div className="mt-1 h-1 w-full rounded-full bg-white/20 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-400 to-[#fe2c55] transition-all"
                    style={{ width: `${goalPct}%` }}
                  />
                </div>
                <p className="text-[9px] text-white/75 mt-0.5 truncate max-w-[110px]">
                  {activeRoom.goalTitle || 'LIVE Goal'} ({activeRoom.goalUnit || 'gifts'})
                </p>
              </button>

              {/* Floating Side Controls (Camera/Mic/Flip for Host, Speaker/Report for Viewer) */}
              <div className="flex flex-col gap-1.5">
                {activeRoom.isHost ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleFlipCamera()}
                      aria-label="Flip camera"
                      className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white"
                    >
                      <RefreshCw className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={toggleCam}
                      aria-label="Toggle camera"
                      className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white"
                    >
                      {camOn ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4 text-[#fe2c55]" />}
                    </button>
                    <button
                      type="button"
                      onClick={toggleMic}
                      aria-label="Toggle microphone"
                      className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white"
                    >
                      {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-[#fe2c55]" />}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={toggleSpeaker}
                      aria-label="Toggle speaker"
                      className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white"
                    >
                      {speakerMuted ? <VolumeX className="w-4 h-4 text-[#fe2c55]" /> : <Volume2 className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      aria-label="Report LIVE"
                      className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-white/85"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleToggleGiftSound}
                  aria-label="Toggle gift sound effects"
                  className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-xs text-white/90"
                  title={giftSoundMuted ? 'Gift sounds muted' : 'Gift sounds on'}
                >
                  {giftSoundMuted ? '🔕' : '🔔'}
                </button>
              </div>
            </div>
          </div>

          {/* PK BATTLE PROGRESS BAR & COUNTDOWN (When active) */}
          {activeRoom.pkOpponentId && (
            <div className="absolute top-[110px] inset-x-3 z-20 rounded-xl bg-black/65 backdrop-blur-md p-2.5 border border-white/15">
              <div className="flex items-center justify-between text-[11px] font-bold mb-1.5">
                <span className="text-[#fe2c55] tabular-nums">
                  Team A: {formatCompactCount(activeRoom.pkHostScore)}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/25 text-amber-300 text-[10px]">
                  <Swords className="w-3 h-3" />
                  {pkRemainingSec !== null && pkRemainingSec > 0
                    ? `PK ${Math.floor(pkRemainingSec / 60)}:${String(pkRemainingSec % 60).padStart(2, '0')}`
                    : activeRoom.pkHostScore >= activeRoom.pkOpponentScore
                    ? 'Team A Wins!'
                    : 'Team B Wins!'}
                </span>
                <span className="text-sky-400 tabular-nums">
                  Team B: {formatCompactCount(activeRoom.pkOpponentScore)}
                </span>
              </div>
              <div className="h-2.5 rounded-full overflow-hidden bg-sky-500/85 flex">
                <div
                  className="h-full bg-[#fe2c55] transition-all duration-300"
                  style={{ width: `${pkHostPct}%` }}
                />
              </div>
              {activeRoom.isHost && pkRemainingSec === 0 && (
                <div className="flex justify-end gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => void handleModerate('start_pk', { targetUserId: activeRoom.pkOpponentId! })}
                    className="px-2.5 py-1 rounded-full bg-amber-500/25 text-amber-200 text-[10px] font-bold"
                  >
                    Rematch
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleModerate('end_pk')}
                    className="px-2.5 py-1 rounded-full bg-white/15 text-white text-[10px] font-semibold"
                  >
                    End PK
                  </button>
                </div>
              )}
            </div>
          )}

          {/* MULTI-GUEST OVERLAY STRIP (When guests are active) */}
          {viewersData.activeGuests.length > 0 && (
            <div className="absolute top-[158px] left-3 z-20 flex items-center gap-1.5">
              {viewersData.activeGuests.slice(0, 4).map((g) => (
                <div
                  key={g.id}
                  className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-black/55 backdrop-blur-md border border-sky-400/40 text-[11px]"
                >
                  <Avatar src={g.avatarUrl} name={g.displayName} size="xs" />
                  <span className="font-semibold truncate max-w-[70px]">{g.displayName}</span>
                </div>
              ))}
            </div>
          )}

          {/* LIVE GIFT ENGINE: Stacked Translucent Floating Pills + Priority Super/Cosmic Stage */}
          <LiveGiftEngine
            incomingEvents={incomingGiftEvents}
            onEventsConsumed={() => setIncomingGiftEvents([])}
            reducedEffects={reducedEffects}
            pillsPositionClassName="left-3 bottom-[232px]"
          />

          {/* LOWER TRANSPARENT COMMENT STREAM & BOTTOM FLOATING TOOLBAR */}
          <div className="absolute inset-x-0 bottom-0 z-20 px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] space-y-2.5">
            {activeRoom.pinnedMessage && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-md text-[11px] text-amber-200 max-w-full">
                <Pin className="w-3 h-3 shrink-0" />
                <span className="truncate">{activeRoom.pinnedMessage}</span>
              </div>
            )}

            {/* Transparent Real-Time Comments Stream */}
            <div
              ref={chatScrollRef}
              className="max-h-[200px] w-[86%] overflow-y-auto no-scrollbar space-y-1.5 text-[13px]"
            >
              {/* System Welcome & Community Guidelines */}
              <p className="text-[11.5px] leading-snug text-white/85 drop-shadow">
                Welcome to ARATRADERS LIVE! Have fun interacting in real time. Creators and viewers
                must follow our Community Guidelines.
              </p>

              {filteredNotice && (
                <div className="flex items-start gap-2 text-[11.5px] text-white/85">
                  <span className="w-5 h-5 rounded-full bg-white/15 inline-flex items-center justify-center text-[10px] font-black shrink-0 mt-0.5">
                    A
                  </span>
                  <span>
                    Some comments in this LIVE were filtered to protect the community&apos;s experience.
                  </span>
                </div>
              )}

              {messages.slice(-80).map((m) => (
                <div
                  key={m.id}
                  className="flex items-start gap-2 leading-snug"
                >
                  <button
                    type="button"
                    onClick={() => m.sender && onOpenProfile(m.sender.username)}
                    className="shrink-0 mt-0.5"
                  >
                    <Avatar
                      src={m.sender?.avatarUrl || null}
                      name={m.sender?.displayName || 'User'}
                      size="xs"
                    />
                  </button>
                  <div className="min-w-0 drop-shadow">
                    <div className="flex items-center gap-1 flex-wrap">
                      {m.senderId === activeRoom.hostId && (
                        <span className="px-1.5 py-0.5 rounded bg-[#fe2c55] text-[9px] font-bold text-white uppercase">
                          Host
                        </span>
                      )}
                      {m.senderId !== activeRoom.hostId && activeRoom.moderatorIds.includes(m.senderId) && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500 text-[9px] font-bold text-white uppercase">
                          Mod
                        </span>
                      )}
                      {m.supporterRank && m.supporterRank <= 3 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#fe2c55]/90 text-[9px] font-bold text-white inline-flex items-center gap-0.5">
                          <Crown className="w-2.5 h-2.5" /> No. {m.supporterRank}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => m.sender && onOpenProfile(m.sender.username)}
                        className="font-semibold text-white/75 text-[12px] hover:underline"
                      >
                        {m.sender?.displayName || m.sender?.username || 'Viewer'}
                      </button>
                      {m.sender?.verified && (
                        <BadgeCheck className="w-3 h-3 text-sky-400 inline shrink-0" />
                      )}
                    </div>
                    <p
                      className={`text-[13px] break-words ${
                        m.type === 'gift' ? 'text-amber-300 font-semibold' : 'text-white'
                      }`}
                    >
                      {m.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* BOTTOM FLOATING TOOLBAR (Exact Reference Screenshot Order!) */}
            <div className="flex items-center gap-2 pt-1">
              <form onSubmit={handleSendChat} className="flex-1 min-w-0 relative">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  disabled={activeRoom.allowComments === false && !activeRoom.isModerator}
                  placeholder={
                    activeRoom.allowComments === false && !activeRoom.isModerator
                      ? 'Comments off'
                      : activeRoom.slowModeSec
                      ? `Add comment (${activeRoom.slowModeSec}s slow)...`
                      : 'Add comment'
                  }
                  className="w-full h-10 rounded-full bg-black/45 backdrop-blur-md border border-white/15 pl-3.5 pr-9 text-[13px] text-white placeholder:text-white/70 focus:outline-none focus:border-white/40"
                />
                {chatInput.trim() && (
                  <button
                    type="submit"
                    aria-label="Send comment"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#fe2c55] flex items-center justify-center text-white"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                )}
              </form>

              {/* 1. Multi-Guest Button */}
              <button
                type="button"
                onClick={() => {
                  void loadViewersAndRankings(activeRoom.id);
                  setMultiGuestOpen(true);
                }}
                className="relative flex flex-col items-center justify-center min-w-[44px] text-white/95"
              >
                <span className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </span>
                <span className="text-[9.5px] font-medium mt-0.5 truncate max-w-[46px]">
                  Multi-g...
                </span>
                {activeRoom.isHost && viewersData.guestRequests.length > 0 && (
                  <span className="absolute -top-0.5 right-0 w-4 h-4 rounded-full bg-[#fe2c55] text-[9px] font-bold flex items-center justify-center">
                    {viewersData.guestRequests.length}
                  </span>
                )}
              </button>

              {/* 2. Host Controls (for Host/Mod) OR Quick Rose 1-Tap (for Viewers) */}
              {activeRoom.isHost || activeRoom.isModerator ? (
                <button
                  type="button"
                  onClick={() => setHostToolsOpen(true)}
                  className="flex flex-col items-center justify-center min-w-[44px] text-white"
                >
                  <span className="w-9 h-9 rounded-full bg-[#fe2c55]/85 backdrop-blur-md flex items-center justify-center">
                    <Sliders className="w-4 h-4" />
                  </span>
                  <span className="text-[9.5px] font-medium mt-0.5">Host</span>
                </button>
              ) : (
                roseGift && (
                  <button
                    type="button"
                    disabled={sendingGift}
                    onClick={() => void handleSendGift(roseGift.id, 1)}
                    className="flex flex-col items-center justify-center min-w-[42px] text-white"
                  >
                    <span className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center text-lg">
                      {roseGift.icon}
                    </span>
                    <span className="text-[9.5px] font-medium mt-0.5">{roseGift.name}</span>
                  </button>
                )
              )}

              {/* 3. Gift Shop Button */}
              <button
                type="button"
                onClick={() => setGiftOpen(true)}
                className="flex flex-col items-center justify-center min-w-[42px] text-white"
              >
                <span className="w-9 h-9 rounded-full bg-gradient-to-tr from-[#fe2c55] to-pink-400 flex items-center justify-center shadow">
                  <Gift className="w-4 h-4" />
                </span>
                <span className="text-[9.5px] font-medium mt-0.5">Gift</span>
              </button>

              {/* 4. Share Button */}
              <button
                type="button"
                onClick={() => void handleShareLive()}
                className="flex flex-col items-center justify-center min-w-[42px] text-white"
              >
                <span className="w-9 h-9 rounded-full bg-black/40 backdrop-blur-md flex items-center justify-center">
                  <Share2 className="w-4 h-4" />
                </span>
                <span className="text-[9.5px] font-medium mt-0.5 tabular-nums">
                  {activeRoom.sharesCount ? formatCompactCount(activeRoom.sharesCount) : 'Share'}
                </span>
              </button>
            </div>
          </div>

          {/* ── ADVANCED TIKTOK-STYLE LIVE GIFT SHOP SHEET ── */}
          <LiveGiftShop
            open={giftOpen}
            onClose={() => setGiftOpen(false)}
            gifts={gifts}
            popularGiftIds={popularGiftIds}
            favoriteGiftIds={favoriteGiftIds}
            recentGiftIds={recentGiftIds}
            coinBalance={currentUser?.coinBalance ?? 0}
            sending={sendingGift}
            soundMuted={giftSoundMuted}
            soundVolume={giftSoundVolume}
            reducedEffects={reducedEffects}
            onToggleSoundMuted={handleToggleGiftSound}
            onChangeSoundVolume={handleChangeGiftVolume}
            onToggleReducedEffects={handleToggleReducedEffects}
            onToggleFavorite={(id) => void handleToggleFavoriteGift(id)}
            onLocalPreview={handleLocalPreviewGift}
            onSendGift={(gift, qty) => void handleSendGift(gift, qty)}
            onOpenRecharge={() => {
              setGiftOpen(false);
              onOpenWallet();
            }}
          />

          {/* ── VIEWER LIST & DAILY SUPPORTER RANKINGS SHEET (z-[65]) ── */}
          {viewersPanelOpen && (
            <div
              className="absolute inset-0 z-[65] bg-black/65 flex items-end"
              onClick={() => setViewersPanelOpen(null)}
            >
              <div
                className="w-full rounded-t-3xl bg-[#16171b] text-white p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-3 border-t border-white/10 max-h-[72dvh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-4 text-sm font-bold">
                    <button
                      type="button"
                      onClick={() => setViewersPanelOpen('viewers')}
                      className={
                        viewersPanelOpen === 'viewers'
                          ? 'text-white border-b-2 border-[#fe2c55] pb-1'
                          : 'text-white/50 pb-1'
                      }
                    >
                      Viewers ({activeRoom.viewerCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewersPanelOpen('ranking')}
                      className={
                        viewersPanelOpen === 'ranking'
                          ? 'text-white border-b-2 border-[#fe2c55] pb-1'
                          : 'text-white/50 pb-1'
                      }
                    >
                      Daily Ranking
                    </button>
                  </div>
                  <button type="button" onClick={() => setViewersPanelOpen(null)}>
                    <X className="w-5 h-5 text-white/60" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {viewersPanelOpen === 'viewers' ? (
                    viewersData.viewers.length === 0 ? (
                      <p className="text-xs text-white/55 text-center py-8">
                        Connected signed-in viewers will appear here in real time.
                      </p>
                    ) : (
                      viewersData.viewers.map((v) => (
                        <div
                          key={v.user.id}
                          className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/5"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenProfile(v.user.username)}
                            className="flex items-center gap-2.5 min-w-0 text-left"
                          >
                            <Avatar src={v.user.avatarUrl} name={v.user.displayName} size="sm" />
                            <div className="min-w-0">
                              <p className="text-xs font-bold truncate flex items-center gap-1">
                                <span>{v.user.displayName}</span>
                                {v.user.verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-400" />}
                                {v.rank && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#fe2c55] text-[9px]">
                                    #{v.rank}
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-white/55">
                                @{v.user.username}
                                {v.giftsCoins > 0 ? ` · 🪙 ${v.giftsCoins}` : ''}
                              </p>
                            </div>
                          </button>
                          {activeRoom.isModerator && v.user.id !== activeRoom.hostId && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleModerate('mute', { targetUserId: v.user.id })}
                                className="px-2 py-1 rounded bg-white/10 text-[10px]"
                              >
                                Mute
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleModerate('block', { targetUserId: v.user.id })}
                                className="px-2 py-1 rounded bg-[#fe2c55]/25 text-[#fe2c55] text-[10px]"
                              >
                                Ban
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )
                  ) : (
                    <>
                      {viewersData.topSupporters.length > 0 && (
                        <div className="space-y-1.5 pb-2 border-b border-white/10">
                          <p className="text-[11px] font-bold uppercase text-amber-300">
                            Top Supporters in This LIVE
                          </p>
                          {viewersData.topSupporters.map((s) => (
                            <div
                              key={s.user.id}
                              className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white/5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-6 text-center text-xs font-black text-amber-300">
                                  #{s.rank}
                                </span>
                                <Avatar src={s.user.avatarUrl} name={s.user.displayName} size="xs" />
                                <span className="text-xs font-semibold truncate">{s.user.displayName}</span>
                              </div>
                              <span className="text-xs font-bold text-amber-300 tabular-nums">
                                🪙 {formatCompactCount(s.coins)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <p className="text-[11px] font-bold uppercase text-white/60 pt-1">
                        Daily LIVE Creators Ranking
                      </p>
                      {viewersData.dailyRanking.length === 0 ? (
                        <p className="text-xs text-white/55 text-center py-6">
                          Rankings update in real time from LIVE gifts &amp; likes.
                        </p>
                      ) : (
                        viewersData.dailyRanking.map((r) => (
                          <div
                            key={r.user.id}
                            className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white/5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-6 text-center text-xs font-black text-[#fe2c55]">
                                #{r.rank}
                              </span>
                              <Avatar src={r.user.avatarUrl} name={r.user.displayName} size="xs" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold truncate">{r.user.displayName}</p>
                                <p className="text-[10px] text-white/50">@{r.user.username}</p>
                              </div>
                            </div>
                            <span className="text-xs font-bold text-white/90 tabular-nums">
                              {formatCompactCount(r.points)} pts
                            </span>
                          </div>
                        ))
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── MULTI-GUEST LIVE PANEL (z-[65]) ── */}
          {multiGuestOpen && (
            <div
              className="absolute inset-0 z-[65] bg-black/65 flex items-end"
              onClick={() => setMultiGuestOpen(false)}
            >
              <div
                className="w-full rounded-t-3xl bg-[#16171b] text-white p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] space-y-4 border-t border-white/10 max-h-[72dvh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold flex items-center gap-2">
                    <Users className="w-4 h-4 text-sky-400" /> Multi-Guest LIVE
                  </h4>
                  <button type="button" onClick={() => setMultiGuestOpen(false)}>
                    <X className="w-5 h-5 text-white/60" />
                  </button>
                </div>

                {activeRoom.isHost && (
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="text-white/60 mr-1">Layout:</span>
                    {(['full', 'split', 'grid', 'audio'] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => setGuestLayout(l)}
                        className={`px-2.5 py-1 rounded-full capitalize font-semibold ${
                          guestLayout === l ? 'bg-[#fe2c55] text-white' : 'bg-white/10 text-white/75'
                        }`}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                )}

                {!activeRoom.isHost && (
                  <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold">Join as a LIVE Guest</p>
                      <p className="text-[11px] text-white/60">
                        {activeRoom.allowGuests === false
                          ? 'Host has paused guest requests.'
                          : 'Request a video or audio seat on stage.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={activeRoom.allowGuests === false || guestRequested}
                      onClick={() => void handleRequestGuest()}
                      className="px-4 h-9 rounded-full bg-[#fe2c55] disabled:opacity-50 text-xs font-bold shrink-0"
                    >
                      {guestRequested ? 'Requested' : 'Request'}
                    </button>
                  </div>
                )}

                {activeRoom.isHost && viewersData.guestRequests.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase text-amber-300">
                      Guest Requests ({viewersData.guestRequests.length})
                    </p>
                    {viewersData.guestRequests.map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar src={u.avatarUrl} name={u.displayName} size="xs" />
                          <span className="text-xs font-semibold truncate">@{u.username}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleModerate('approve_guest', { targetUserId: u.id })}
                            className="px-3 py-1 rounded-full bg-emerald-500 text-white text-[11px] font-bold"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleModerate('reject_guest', { targetUserId: u.id })}
                            className="px-2.5 py-1 rounded-full bg-white/10 text-white/75 text-[11px]"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase text-white/60">
                    Active Guests ({viewersData.activeGuests.length})
                  </p>
                  {viewersData.activeGuests.length === 0 ? (
                    <p className="text-xs text-white/50">No guests on stage yet.</p>
                  ) : (
                    viewersData.activeGuests.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/5"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar src={g.avatarUrl} name={g.displayName} size="xs" />
                          <span className="text-xs font-semibold truncate">{g.displayName}</span>
                        </div>
                        {activeRoom.isHost && (
                          <button
                            type="button"
                            onClick={() => void handleModerate('remove_guest', { targetUserId: g.id })}
                            className="px-3 py-1 rounded-full bg-[#fe2c55]/25 text-[#fe2c55] text-[11px] font-bold"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ── HOST & MODERATION CONTROLS SHEET (z-[65], FULLY ABOVE BOTTOM SAFE AREA!) ── */}
          {hostToolsOpen && (activeRoom.isHost || activeRoom.isModerator) && (
            <div
              className="absolute inset-0 z-[65] bg-black/70 flex items-end"
              onClick={() => setHostToolsOpen(false)}
            >
              <div
                className="w-full rounded-t-3xl bg-[#16171b] text-white p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-4 border-t border-white/10 max-h-[82dvh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#fe2c55]" /> Host &amp; Moderation Controls
                  </h4>
                  <button type="button" onClick={() => setHostToolsOpen(false)}>
                    <X className="w-5 h-5 text-white/60" />
                  </button>
                </div>

                {/* Quick Room Toggles: Comments, Gifts, Slow Mode */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      void handleModerate('toggle_comments', { enabled: activeRoom.allowComments === false })
                    }
                    className={`h-10 rounded-xl font-semibold border ${
                      activeRoom.allowComments !== false
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                        : 'bg-white/5 border-white/10 text-white/60'
                    }`}
                  >
                    Comments: {activeRoom.allowComments !== false ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleModerate('toggle_gifts', { enabled: activeRoom.allowGifts === false })
                    }
                    className={`h-10 rounded-xl font-semibold border ${
                      activeRoom.allowGifts !== false
                        ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                        : 'bg-white/5 border-white/10 text-white/60'
                    }`}
                  >
                    Gifts: {activeRoom.allowGifts !== false ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* Slow Mode Selector */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-white/70">Slow mode:</span>
                  <div className="flex items-center gap-1.5">
                    {[0, 3, 5, 15].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => void handleModerate('slow_mode', { seconds: sec })}
                        className={`px-2.5 py-1 rounded-full font-bold ${
                          (activeRoom.slowModeSec || 0) === sec
                            ? 'bg-[#fe2c55] text-white'
                            : 'bg-white/10 text-white/75'
                        }`}
                      >
                        {sec === 0 ? 'Off' : `${sec}s`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pin a Comment */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Pin a message to LIVE chat..."
                    className="flex-1 h-10 rounded-xl bg-white/10 px-3 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleModerate('pin', { text: pinInput })}
                    className="px-4 h-10 rounded-xl bg-white/15 text-xs font-semibold"
                  >
                    Pin
                  </button>
                </div>

                {/* Blocked Words Filter */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={wordsInput}
                    onChange={(e) => setWordsInput(e.target.value)}
                    placeholder="Blocked words (comma separated)..."
                    className="flex-1 h-10 rounded-xl bg-white/10 px-3 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      void handleModerate('set_words', {
                        words: wordsInput
                          .split(',')
                          .map((w) => w.trim().toLowerCase())
                          .filter(Boolean),
                      })
                    }
                    className="px-3.5 h-10 rounded-xl bg-white/15 text-xs font-semibold"
                  >
                    Filter
                  </button>
                </div>

                {/* Edit LIVE Goal */}
                {activeRoom.isHost && (
                  <div className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-amber-300 shrink-0" />
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={goalEditTarget}
                      onChange={(e) => setGoalEditTarget(Number(e.target.value) || 20)}
                      className="w-24 h-10 rounded-xl bg-white/10 px-3 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void handleModerate('set_goal', {
                          goalTarget: goalEditTarget,
                          goalTitle: activeRoom.goalTitle || 'LIVE Goal',
                          goalUnit: activeRoom.goalUnit || 'gifts',
                        })
                      }
                      className="flex-1 h-10 rounded-xl bg-amber-500/20 text-amber-200 text-xs font-bold"
                    >
                      Update LIVE Goal Target
                    </button>
                  </div>
                )}

                {/* Search User for PK Battle / Guest / Mod / Mute / Block */}
                <div className="space-y-2">
                  <input
                    type="text"
                    value={modTargetQuery}
                    onChange={(e) => void handleSearchModUser(e.target.value)}
                    placeholder="Search user for PK Battle, Guest, Mod, Mute, or Block..."
                    className="w-full h-10 rounded-xl bg-white/10 px-3 text-xs text-white"
                  />
                  {modCandidates.slice(0, 4).map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-xl bg-white/5 text-xs"
                    >
                      <span className="font-semibold truncate">@{u.username}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {activeRoom.isHost && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleModerate('start_pk', { targetUserId: u.id })}
                              className="px-2 py-1 rounded bg-amber-500/20 text-amber-300 font-bold"
                            >
                              PK
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleModerate('invite_guest', { targetUserId: u.id })}
                              className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 font-bold"
                            >
                              Guest
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleModerate('add_mod', { targetUserId: u.id })}
                              className="px-2 py-1 rounded bg-white/15"
                            >
                              Mod
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleModerate('mute', { targetUserId: u.id })}
                          className="px-2 py-1 rounded bg-white/10"
                        >
                          Mute
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleModerate('block', { targetUserId: u.id })}
                          className="px-2 py-1 rounded bg-[#fe2c55]/25 text-[#fe2c55] font-bold"
                        >
                          Block
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Clearly Visible End & Save Replay / End LIVE Buttons */}
                {activeRoom.isHost && (
                  <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => void handleEndLive(true)}
                      className="h-12 rounded-xl bg-white/15 hover:bg-white/20 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <VideoOff className="w-4 h-4" /> End &amp; Save Replay
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEndLive(false)}
                      className="h-12 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-xs font-bold"
                    >
                      End LIVE
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── REPORT LIVE SHEET ── */}
          {reportOpen && (
            <div
              className="absolute inset-0 z-[65] bg-black/70 flex items-end"
              onClick={() => setReportOpen(false)}
            >
              <div
                className="w-full rounded-t-3xl bg-[#16171b] text-white p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-3 border-t border-white/10"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold">Report this LIVE</h4>
                  <button type="button" onClick={() => setReportOpen(false)}>
                    <X className="w-5 h-5 text-white/60" />
                  </button>
                </div>
                {['Inappropriate content', 'Harassment or hate speech', 'Spam or scam', 'Underage user', 'Dangerous behavior'].map(
                  (reason) => (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setReportReason(reason)}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
                        reportReason === reason
                          ? 'bg-[#fe2c55]/20 border-[#fe2c55] text-white'
                          : 'bg-white/5 border-white/10 text-white/75'
                      }`}
                    >
                      {reason}
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => void handleSubmitReport()}
                  className="w-full h-11 rounded-xl bg-[#fe2c55] text-white text-sm font-bold"
                >
                  Submit Report
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── LIVE DISCOVERY LOBBY (Real active streams only) ──
  const visibleRooms =
    discoveryCategory === 'All'
      ? rooms
      : rooms.filter((r) => r.category.toLowerCase() === discoveryCategory.toLowerCase());

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-24 lg:pb-12">
      <div className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold flex items-center gap-2">
              <Radio className="w-5 h-5 text-[#fe2c55]" />
              ARATRADERS LIVE
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Real-time live broadcasts, multi-guest rooms, PK battles &amp; virtual gifts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) onRequireAuth();
              else setGoLiveModal(true);
            }}
            className="h-10 px-4 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
          >
            <Radio className="w-3.5 h-3.5" /> Go LIVE
          </button>
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {LIVE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setDiscoveryCategory(cat)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                discoveryCategory === cat
                  ? 'bg-[var(--text-primary)] text-[var(--surface-0)]'
                  : 'bg-[var(--surface-1)] text-[var(--text-muted)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="aspect-[3/4] rounded-2xl bg-[var(--surface-1)] animate-pulse"
              />
            ))}
          </div>
        ) : visibleRooms.length === 0 ? (
          <div className="rounded-3xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-10 text-center space-y-3">
            <Radio className="w-10 h-10 text-[#fe2c55] mx-auto opacity-85" />
            <h2 className="text-base font-bold">No creators are LIVE right now</h2>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
              ARATRADERS never simulates fake live streams. Start a real broadcast with your camera
              and invite your followers to join live.
            </p>
            <button
              type="button"
              onClick={() => {
                if (!currentUser) onRequireAuth();
                else setGoLiveModal(true);
              }}
              className="h-11 px-6 rounded-full bg-[#fe2c55] text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <Radio className="w-4 h-4" /> Start LIVE Broadcast
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {visibleRooms.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void joinRoom(r)}
                className="group relative aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-900 text-left border border-[var(--border-subtle)]"
              >
                <div className="absolute inset-0 bg-gradient-to-br from-[#fe2c55]/30 via-zinc-900 to-black flex items-center justify-center">
                  <Avatar src={r.host.avatarUrl} name={r.host.displayName} size="lg" />
                </div>
                <div className="absolute inset-x-0 top-0 p-2.5 flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded bg-[#fe2c55] text-white text-[10px] font-extrabold tracking-wide">
                    LIVE
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-black/55 text-white text-[10px] font-bold inline-flex items-center gap-1 tabular-nums">
                    <Users className="w-3 h-3" /> {r.viewerCount}
                  </span>
                </div>
                <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/90 via-black/45 to-transparent text-white">
                  <p className="text-xs font-bold line-clamp-2">{r.title}</p>
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-white/80">
                    <span className="truncate flex items-center gap-1">
                      @{r.host.username}
                      {r.host.verified && <BadgeCheck className="w-3 h-3 text-sky-400 shrink-0" />}
                    </span>
                    <span className="inline-flex items-center gap-0.5 tabular-nums">
                      <Heart className="w-3 h-3 text-[#fe2c55] fill-[#fe2c55]" />
                      {formatCompactCount(r.likesCount || 0)}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── PRE-LIVE CREATOR CONTROL CENTER MODAL (z-[65]) ── */}
      {goLiveModal && (
        <div
          className="fixed inset-0 z-[65] bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setGoLiveModal(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] text-[var(--text-primary)] border border-[var(--border-subtle)] p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] space-y-4 max-h-[88dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#fe2c55]" /> Go LIVE Studio
              </h3>
              <button type="button" onClick={() => setGoLiveModal(false)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  LIVE Title
                </label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="What are we talking about today?"
                  maxLength={120}
                  className="w-full h-11 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                    Category
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-xs"
                  >
                    {LIVE_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                    Camera &amp; Quality
                  </label>
                  <select
                    value={`${facingMode}:${streamQuality}`}
                    onChange={(e) => {
                      const [f, q] = e.target.value.split(':') as ['user' | 'environment', 'hd' | 'sd' | 'saver'];
                      setFacingMode(f);
                      setStreamQuality(q);
                    }}
                    className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-xs"
                  >
                    <option value="user:hd">Front · HD</option>
                    <option value="user:sd">Front · Standard</option>
                    <option value="user:saver">Front · Data Saver</option>
                    <option value="environment:hd">Rear · HD</option>
                    <option value="environment:sd">Rear · Standard</option>
                  </select>
                </div>
              </div>

              {/* LIVE Goal Configuration */}
              <div className="p-3 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] space-y-2">
                <p className="text-xs font-bold flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-[#fe2c55]" /> LIVE Goal Widget
                </p>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newGoalTitle}
                    onChange={(e) => setNewGoalTitle(e.target.value)}
                    placeholder="Goal name"
                    className="col-span-1 h-9 rounded-lg bg-[var(--surface-0)] border border-[var(--border-subtle)] px-2 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    value={newGoalTarget}
                    onChange={(e) => setNewGoalTarget(Number(e.target.value) || 20)}
                    className="h-9 rounded-lg bg-[var(--surface-0)] border border-[var(--border-subtle)] px-2 text-xs"
                  />
                  <select
                    value={newGoalUnit}
                    onChange={(e) => setNewGoalUnit(e.target.value as 'gifts' | 'coins' | 'likes')}
                    className="h-9 rounded-lg bg-[var(--surface-0)] border border-[var(--border-subtle)] px-2 text-xs"
                  >
                    <option value="gifts">Gifts</option>
                    <option value="coins">Coins</option>
                    <option value="likes">Likes</option>
                  </select>
                </div>
              </div>

              {/* Permissions Grid */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { label: 'Allow Comments', val: newAllowComments, set: setNewAllowComments },
                  { label: 'Allow Gifts', val: newAllowGifts, set: setNewAllowGifts },
                  { label: 'Multi-Guest', val: newAllowGuests, set: setNewAllowGuests },
                  { label: 'PK Battles', val: newAllowPk, set: setNewAllowPk },
                ].map((opt) => (
                  <label
                    key={opt.label}
                    className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] cursor-pointer"
                  >
                    <span className="font-medium">{opt.label}</span>
                    <input
                      type="checkbox"
                      checked={opt.val}
                      onChange={(e) => opt.set(e.target.checked)}
                      className="accent-[#fe2c55]"
                    />
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                    Slow Mode
                  </label>
                  <select
                    value={newSlowModeSec}
                    onChange={(e) => setNewSlowModeSec(Number(e.target.value))}
                    className="w-full h-9 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs"
                  >
                    <option value={0}>Off</option>
                    <option value={3}>3 seconds</option>
                    <option value={5}>5 seconds</option>
                    <option value={15}>15 seconds</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                    Blocked Words
                  </label>
                  <input
                    type="text"
                    value={newBlockedWordsInput}
                    onChange={(e) => setNewBlockedWordsInput(e.target.value)}
                    placeholder="spam, scam..."
                    className="w-full h-9 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStartLive()}
              className="w-full h-12 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <Radio className="w-4 h-4" /> {starting ? 'Starting LIVE...' : 'Go LIVE Now'}
            </button>
          </div>
        </div>
      )}

      {/* ── POST-LIVE ANALYTICS SUMMARY REPORT MODAL ── */}
      {endReport && (
        <div
          className="fixed inset-0 z-[65] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setEndReport(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[var(--surface-0)] text-[var(--text-primary)] border border-[var(--border-subtle)] p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">LIVE Summary Report</h3>
              <button type="button" onClick={() => setEndReport(null)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'Duration', val: formatDuration(endReport.durationSec) },
                { label: 'Total Viewers', val: formatCompactCount(endReport.totalViewers) },
                { label: 'Peak Viewers', val: formatCompactCount(endReport.peakViewers) },
                { label: 'Total Likes', val: formatCompactCount(endReport.totalLikes) },
                { label: 'Comments', val: formatCompactCount(endReport.totalComments) },
                { label: 'Gifts (Coins)', val: formatCompactCount(endReport.totalGiftsCoins) },
                { label: 'Creator Earnings', val: `${formatCompactCount(endReport.eligibleEarningsCoins)} coins` },
                { label: 'Shares', val: formatCompactCount(endReport.sharesCount) },
              ].map((s) => (
                <div
                  key={s.label}
                  className="p-3 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)]"
                >
                  <p className="text-[11px] text-[var(--text-muted)]">{s.label}</p>
                  <p className="text-base font-extrabold tabular-nums mt-0.5">{s.val}</p>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setEndReport(null)}
              className="w-full h-11 rounded-full bg-[#fe2c55] text-white text-sm font-bold"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
