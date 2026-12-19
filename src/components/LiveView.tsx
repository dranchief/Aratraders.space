import { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  CameraOff,
  ChevronRight,
  Flame,
  Gift,
  Mic,
  MicOff,
  Pin,
  Radio,
  Send,
  Share2,
  ShieldAlert,
  Swords,
  UserPlus,
  Users,
  VideoOff,
  X,
} from 'lucide-react';
import { api, formatCompactCount } from '../lib/api';
import { wsClient, type WsEventPayload } from '../lib/ws';
import type { GiftItem, LiveMessageItem, LiveRoomItem, PublicUser } from '../types';
import { Avatar } from './Avatar';

interface LiveViewProps {
  currentUser: PublicUser | null;
  onRequireAuth: () => void;
  onOpenWallet: () => void;
  onOpenProfile: (username: string) => void;
  onUserUpdated: (patch: Partial<PublicUser>) => void;
  onNotify: (msg: string) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export function LiveView({
  currentUser,
  onRequireAuth,
  onOpenWallet,
  onOpenProfile,
  onUserUpdated,
  onNotify,
}: LiveViewProps) {
  const [rooms, setRooms] = useState<LiveRoomItem[]>([]);
  const [activeRoom, setActiveRoom] = useState<LiveRoomItem | null>(null);
  const [messages, setMessages] = useState<LiveMessageItem[]>([]);
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [giftBanner, setGiftBanner] = useState<{
    icon: string;
    name: string;
    sender: string;
    senderAvatar?: string | null;
    combo: number;
  } | null>(null);

  // Start Live form
  const [goLiveOpen, setGoLiveOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [starting, setStarting] = useState(false);

  // Chat, Gift Sheet & Host Tools
  const [chatText, setChatText] = useState('');
  const [giftOpen, setGiftOpen] = useState(false);
  const [giftTab, setGiftTab] = useState<'gifts' | 'exclusive'>('gifts');
  const [selectedGiftId, setSelectedGiftId] = useState<string | null>(null);
  const [hostToolsOpen, setHostToolsOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [modTargetQuery, setModTargetQuery] = useState('');
  const [modCandidates, setModCandidates] = useState<PublicUser[]>([]);

  // Real Camera / Mic + WebRTC + Replay Recording
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const [camEnabled, setCamEnabled] = useState(true);
  const [micEnabled, setMicEnabled] = useState(true);
  const [remoteConnected, setRemoteConnected] = useState(false);

  const loadRooms = () => {
    api
      .getLiveRooms(false)
      .then((res) => setRooms(res.rooms))
      .catch(() => {});
  };

  useEffect(() => {
    loadRooms();
    api
      .getWalletCatalog()
      .then((res) => {
        const enabled = res.gifts.filter((g) => g.enabled);
        setGifts(enabled);
        if (enabled[0]) setSelectedGiftId(enabled[0].id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  const stopMediaAndPeers = () => {
    for (const pc of peersRef.current.values()) {
      pc.close();
    }
    peersRef.current.clear();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    recorderRef.current = null;
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setRemoteConnected(false);
  };

  useEffect(() => {
    return () => {
      stopMediaAndPeers();
      wsClient.send({ type: 'live:leave' });
    };
  }, []);

  useEffect(() => {
    if (!activeRoom) return;
    wsClient.send({ type: 'live:join', roomId: activeRoom.id });
    api
      .getLiveMessages(activeRoom.id)
      .then((res) => setMessages(res.messages))
      .catch(() => {});

    const unsub = wsClient.subscribe((ev: WsEventPayload) => {
      if (ev.roomId && ev.roomId !== activeRoom.id) return;

      if (ev.type === 'live:viewers') {
        const count = Number(ev.viewerCount || 0);
        setActiveRoom((prev) => (prev ? { ...prev, viewerCount: count } : prev));
        if (activeRoom.isHost && localStreamRef.current && typeof ev.joinedSocketId === 'string') {
          const targetSocketId = ev.joinedSocketId;
          if (targetSocketId !== wsClient.getSocketId()) {
            void initiateOfferToViewer(targetSocketId);
          }
        }
      } else if (ev.type === 'live:message' && ev.message) {
        const msg = ev.message as LiveMessageItem;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      } else if (ev.type === 'live:gift' && ev.message && ev.gift) {
        const msg = ev.message as LiveMessageItem;
        const g = ev.gift as { icon: string; name: string; totalCost: number };
        const sender = ev.sender as PublicUser | undefined;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                totalGiftsCoins: Number(ev.totalGiftsCoins ?? prev.totalGiftsCoins),
                pkHostScore: Number(ev.pkHostScore ?? prev.pkHostScore),
                pkOpponentScore: Number(ev.pkOpponentScore ?? prev.pkOpponentScore),
              }
            : prev
        );
        const senderName = sender?.displayName || sender?.username || 'Viewer';
        setGiftBanner((prev) => ({
          icon: g.icon,
          name: g.name,
          sender: senderName,
          senderAvatar: sender?.avatarUrl || null,
          combo: prev && prev.sender === senderName && prev.name === g.name ? prev.combo + 1 : 1,
        }));
        window.setTimeout(() => {
          setGiftBanner((prev) => (prev && prev.sender === senderName && prev.name === g.name ? null : prev));
        }, 4000);
      } else if (ev.type === 'live:pin') {
        setActiveRoom((prev) =>
          prev ? { ...prev, pinnedMessage: String(ev.pinnedMessage || '') } : prev
        );
      } else if (ev.type === 'live:pk_update') {
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                pkOpponentId: String(ev.pkOpponentId || ''),
                pkHostScore: Number(ev.pkHostScore || 0),
                pkOpponentScore: Number(ev.pkOpponentScore || 0),
              }
            : prev
        );
      } else if (ev.type === 'live:ended') {
        onNotify('This LIVE stream has ended.');
        stopMediaAndPeers();
        setActiveRoom(null);
        loadRooms();
      } else if (ev.type === 'live:blocked') {
        onNotify('You have been removed from this LIVE room.');
        stopMediaAndPeers();
        setActiveRoom(null);
      } else if (ev.type === 'webrtc:offer' && !activeRoom.isHost && typeof ev.fromSocketId === 'string') {
        void handleIncomingOffer(ev.fromSocketId, ev.payload as RTCSessionDescriptionInit);
      } else if (ev.type === 'webrtc:answer' && activeRoom.isHost && typeof ev.fromSocketId === 'string') {
        const pc = peersRef.current.get(ev.fromSocketId);
        if (pc && ev.payload) {
          void pc.setRemoteDescription(new RTCSessionDescription(ev.payload as RTCSessionDescriptionInit)).catch(() => {});
        }
      } else if (ev.type === 'webrtc:ice' && typeof ev.fromSocketId === 'string') {
        const pc = peersRef.current.get(ev.fromSocketId);
        if (pc && ev.payload) {
          void pc.addIceCandidate(new RTCIceCandidate(ev.payload as RTCIceCandidateInit)).catch(() => {});
        }
      }
    });

    return () => {
      unsub();
      wsClient.send({ type: 'live:leave' });
    };
  }, [activeRoom?.id]);

  const initiateOfferToViewer = async (targetSocketId: string) => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const pc = new RTCPeerConnection(RTC_CONFIG);
    peersRef.current.set(targetSocketId, pc);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        wsClient.send({ type: 'webrtc:ice', targetSocketId, payload: e.candidate.toJSON() });
      }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    wsClient.send({ type: 'webrtc:offer', targetSocketId, payload: offer });
  };

  const handleIncomingOffer = async (hostSocketId: string, offer: RTCSessionDescriptionInit) => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    peersRef.current.set(hostSocketId, pc);
    pc.ontrack = (e) => {
      if (remoteVideoRef.current && e.streams[0]) {
        remoteVideoRef.current.srcObject = e.streams[0];
        setRemoteConnected(true);
      }
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) {
        wsClient.send({ type: 'webrtc:ice', targetSocketId: hostSocketId, payload: e.candidate.toJSON() });
      }
    };
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    wsClient.send({ type: 'webrtc:answer', targetSocketId: hostSocketId, payload: answer });
  };

  const handleGoLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (title.trim().length < 2) {
      onNotify('Enter a title for your LIVE broadcast.');
      return;
    }
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 } },
        audio: true,
      });
      localStreamRef.current = stream;
      setCamEnabled(true);
      setMicEnabled(true);

      recordedChunksRef.current = [];
      try {
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
          ? 'video/webm;codecs=vp8,opus'
          : 'video/webm';
        const recorder = new MediaRecorder(stream, { mimeType: mime });
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
        };
        recorder.start(1000);
        recorderRef.current = recorder;
      } catch {
        // Replay optional
      }

      const res = await api.startLiveRoom({ title: title.trim(), category });
      setActiveRoom(res.room);
      setGoLiveOpen(false);
      setTitle('');
      window.setTimeout(() => {
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
      }, 100);
      onNotify('You are now LIVE!');
    } catch (err) {
      stopMediaAndPeers();
      onNotify(
        err instanceof Error ? err.message : 'Camera and microphone access is required to go LIVE.'
      );
    } finally {
      setStarting(false);
    }
  };

  const handleEndLive = async (saveReplay: boolean) => {
    if (!activeRoom) return;
    let replayVideoId: string | undefined;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      await new Promise<void>((resolve) => {
        recorderRef.current!.onstop = () => resolve();
        recorderRef.current!.stop();
      });
    }
    if (saveReplay && recordedChunksRef.current.length > 0) {
      try {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        const fd = new FormData();
        fd.append('video', new File([blob], `live-replay-${activeRoom.id}.webm`, { type: 'video/webm' }));
        fd.append('caption', `LIVE Replay: ${activeRoom.title} #live #replay`);
        fd.append('category', activeRoom.category);
        fd.append('visibility', 'public');
        const up = await api.uploadVideoWithProgress(fd, () => {});
        replayVideoId = up.video.id;
      } catch {
        // Proceed ending room even if replay upload skipped
      }
    }
    await api.endLiveRoom(activeRoom.id, replayVideoId).catch(() => {});
    stopMediaAndPeers();
    setActiveRoom(null);
    setHostToolsOpen(false);
    loadRooms();
    onNotify(replayVideoId ? 'LIVE ended and replay saved.' : 'LIVE stream ended.');
  };

  const handleToggleCam = () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setCamEnabled(track.enabled);
    }
  };

  const handleToggleMic = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = !track.enabled;
      setMicEnabled(track.enabled);
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    const clean = chatText.trim();
    if (!clean) return;
    setChatText('');
    try {
      await api.sendLiveMessage(activeRoom.id, clean);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send message.');
    }
  };

  const handleSendGift = async (gift: GiftItem) => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.sendGift({
        giftId: gift.id,
        recipientId: activeRoom.hostId,
        roomId: activeRoom.id,
      });
      onUserUpdated({ coinBalance: res.coinBalance });
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Insufficient coins.');
    }
  };

  const handleFollowHost = async () => {
    if (!activeRoom) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleFollow(activeRoom.hostId);
      setActiveRoom((prev) =>
        prev
          ? {
              ...prev,
              host: { ...prev.host, isFollowing: res.following, followersCount: res.followersCount },
            }
          : prev
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update follow.');
    }
  };

  const handleShareLive = async () => {
    if (!activeRoom) return;
    const url = `${window.location.origin}/?live=${encodeURIComponent(activeRoom.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      onNotify('LIVE stream link copied.');
    } catch {
      onNotify(url);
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
      setModCandidates(res.users.filter((u) => u.id !== currentUser?.id));
    } catch {
      setModCandidates([]);
    }
  };

  const handleModerate = async (action: string, targetUserId?: string, text?: string) => {
    if (!activeRoom) return;
    try {
      const res = await api.moderateLiveRoom(activeRoom.id, { action, targetUserId, text });
      setActiveRoom(res.room);
      if (action === 'pin') setPinInput('');
      onNotify('LIVE room updated.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Moderation failed.');
    }
  };

  // ── ACTIVE FULL-SCREEN TIKTOK LIVE VIEW (Matching Screenshots 155941, 160022, 160420, 160423) ──
  if (activeRoom) {
    const pkTotal = Math.max(1, activeRoom.pkHostScore + activeRoom.pkOpponentScore);
    const hostPct = Math.round((activeRoom.pkHostScore / pkTotal) * 100);
    const giftGoalTarget = 30;
    const visibleGifts =
      giftTab === 'exclusive' ? gifts.filter((g) => g.coinCost >= 100) : gifts;
    const roseGift = gifts.find((g) => g.name.toLowerCase().includes('rose')) || gifts[0];

    return (
      <div className="fixed inset-0 lg:left-[244px] z-40 bg-black text-white flex items-center justify-center">
        <div className="relative w-full h-full lg:max-w-[460px] lg:h-[95dvh] lg:rounded-3xl overflow-hidden bg-zinc-950">
          {/* Live Video Surface */}
          {activeRoom.isHost ? (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover scale-x-[-1]"
            />
          ) : (
            <div className="relative w-full h-full">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="w-full h-full object-cover"
              />
              {!remoteConnected && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/85 text-center p-6 gap-2">
                  <Radio className="w-10 h-10 text-[#fe2c55] animate-pulse" />
                  <p className="text-sm font-bold">Connecting to @{activeRoom.host.username}&apos;s LIVE...</p>
                  <p className="text-xs text-white/60 max-w-xs">
                    Live video connects automatically via WebRTC when the host camera is active.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Top & Bottom Scrims */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/65 via-black/25 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-80 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />

          {/* TOP OVERLAY BAR */}
          <div className="absolute top-0 inset-x-0 z-20 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              {/* Top-left Host Pill */}
              <div className="flex items-center gap-2 bg-black/40 backdrop-blur-md rounded-full pl-1 pr-1.5 py-1 min-w-0 max-w-[66%]">
                <button
                  type="button"
                  onClick={() => onOpenProfile(activeRoom.host.username)}
                  className="shrink-0"
                >
                  <Avatar
                    src={activeRoom.host.avatarUrl}
                    name={activeRoom.host.displayName}
                    size="sm"
                  />
                </button>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate inline-flex items-center gap-1">
                    {activeRoom.host.displayName}
                    {activeRoom.host.verified && (
                      <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    )}
                  </p>
                  <p className="text-[10px] text-white/75 tabular-nums">
                    {formatCompactCount(activeRoom.totalGiftsCoins)} coins
                  </p>
                </div>
                {!activeRoom.isHost && !activeRoom.host.isFollowing && (
                  <button
                    type="button"
                    onClick={() => void handleFollowHost()}
                    className="h-7 px-3 rounded-full bg-[#fe2c55] text-white text-[11px] font-bold whitespace-nowrap shrink-0"
                  >
                    + Follow
                  </button>
                )}
              </div>

              {/* Top-right Viewers Pill + Close */}
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="h-8 px-2.5 rounded-full bg-black/45 backdrop-blur-md inline-flex items-center gap-1 text-xs font-bold tabular-nums">
                  <Users className="w-3.5 h-3.5 text-white/80" />
                  {formatCompactCount(activeRoom.viewerCount)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (activeRoom.isHost) {
                      setHostToolsOpen(true);
                    } else {
                      stopMediaAndPeers();
                      setActiveRoom(null);
                      loadRooms();
                    }
                  }}
                  aria-label="Close LIVE"
                  className="w-8 h-8 rounded-full bg-black/45 backdrop-blur-md flex items-center justify-center text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Second Row: Daily Ranking (left) & Gift Goal (right) */}
            <div className="flex items-center justify-between text-[11px]">
              <button
                type="button"
                onClick={onOpenWallet}
                className="px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-md inline-flex items-center gap-1 font-semibold"
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                Daily Ranking
              </button>
              <div className="px-2.5 py-1 rounded-xl bg-black/40 backdrop-blur-md font-semibold tabular-nums">
                {Math.min(giftGoalTarget, activeRoom.totalGiftsCoins)}/{giftGoalTarget} 🎁
              </div>
            </div>

            {/* PK Battle Score Bar when active */}
            {activeRoom.pkOpponentId && (
              <div className="rounded-xl bg-black/55 backdrop-blur-md p-2 space-y-1">
                <div className="flex justify-between text-[11px] font-bold tabular-nums">
                  <span className="text-[#fe2c55]">Host: {activeRoom.pkHostScore}</span>
                  <span className="inline-flex items-center gap-1">
                    <Swords className="w-3.5 h-3.5 text-amber-400" /> PK BATTLE
                  </span>
                  <span className="text-sky-400">Challenger: {activeRoom.pkOpponentScore}</span>
                </div>
                <div className="h-2 rounded-full overflow-hidden flex bg-white/15">
                  <div style={{ width: `${hostPct}%` }} className="bg-[#fe2c55] transition-all" />
                  <div style={{ width: `${100 - hostPct}%` }} className="bg-sky-500 transition-all" />
                </div>
              </div>
            )}
          </div>

          {/* Host Floating Camera/Mic Controls */}
          {activeRoom.isHost && (
            <div className="absolute right-3 top-28 z-20 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleToggleCam}
                aria-label="Toggle camera"
                className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center"
              >
                {camEnabled ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4 text-[#fe2c55]" />}
              </button>
              <button
                type="button"
                onClick={handleToggleMic}
                aria-label="Toggle mic"
                className="w-10 h-10 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center"
              >
                {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-[#fe2c55]" />}
              </button>
            </div>
          )}

          {/* MIDDLE-LEFT FLOATING GIFT COMBO BANNER (Matching Screenshots 160420 & 160423) */}
          {giftBanner && (
            <div className="absolute left-3 bottom-60 z-30 animate-gift-pop flex items-center gap-2">
              <div className="flex items-center gap-2 bg-black/55 backdrop-blur-md border border-white/15 rounded-full pl-1.5 pr-3 py-1">
                <Avatar src={giftBanner.senderAvatar || null} name={giftBanner.sender} size="xs" />
                <div className="leading-tight">
                  <p className="text-xs font-bold text-white max-w-[110px] truncate">
                    {giftBanner.sender}
                  </p>
                  <p className="text-[10px] text-white/80">Sent {giftBanner.name}</p>
                </div>
                <span className="text-2xl ml-1">{giftBanner.icon}</span>
              </div>
              <span className="text-3xl font-black italic text-white drop-shadow-[0_2px_8px_rgba(254,44,85,0.85)] tabular-nums">
                x{giftBanner.combo}
              </span>
            </div>
          )}

          {/* BOTTOM FLOATING TRANSPARENT LIVE CHAT + ACTION BAR */}
          <div className="absolute inset-x-0 bottom-0 z-20 p-3 pb-safe space-y-2.5">
            {activeRoom.pinnedMessage && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-amber-500/25 backdrop-blur-md text-xs text-amber-100 max-w-full">
                <Pin className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                <span className="truncate">{activeRoom.pinnedMessage}</span>
              </div>
            )}

            {/* Floating Chat Messages */}
            <div
              ref={chatScrollRef}
              className="max-h-44 overflow-y-auto no-scrollbar space-y-1.5 pr-8 text-[13px] leading-snug"
            >
              <p className="text-xs text-white/80 bg-black/30 rounded-xl px-2.5 py-1.5 inline-block">
                Welcome to ARATRADERS LIVE! Be respectful and follow Community Guidelines.
              </p>
              {messages.map((m) => (
                <div key={m.id} className="flex items-start gap-1.5">
                  <span className="bg-black/30 rounded-xl px-2.5 py-1 inline-block max-w-full break-words">
                    {m.sender && (
                      <span className="font-bold text-white/80 mr-1.5">
                        {m.sender.username}
                        {m.senderId === activeRoom.hostId && (
                          <span className="ml-1 px-1.5 py-0.5 rounded bg-white/20 text-[10px] font-bold">
                            Host
                          </span>
                        )}
                      </span>
                    )}
                    <span className={m.type === 'gift' ? 'text-amber-300 font-semibold' : 'text-white'}>
                      {m.text}
                    </span>
                  </span>
                </div>
              ))}
            </div>

            {/* Bottom Comment Input + TikTok Quick Action Icons */}
            <div className="flex items-center gap-2">
              <form onSubmit={handleSendChat} className="flex-1 flex items-center gap-1.5">
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Add comment"
                  maxLength={200}
                  className="w-full h-10 rounded-full bg-black/45 backdrop-blur-md border border-white/15 px-4 text-sm text-white placeholder:text-white/65 focus:outline-none focus:border-white/40"
                />
                {chatText.trim() && (
                  <button
                    type="submit"
                    aria-label="Send chat"
                    className="w-10 h-10 rounded-full bg-[#fe2c55] text-white flex items-center justify-center shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                )}
              </form>

              {(activeRoom.isHost || activeRoom.isModerator) && (
                <button
                  type="button"
                  onClick={() => setHostToolsOpen(true)}
                  className="flex flex-col items-center gap-0.5 text-[10px] text-white/90 min-w-[42px]"
                >
                  <ShieldAlert className="w-5 h-5" />
                  <span>Host</span>
                </button>
              )}

              {!activeRoom.isHost && roseGift && (
                <button
                  type="button"
                  onClick={() => void handleSendGift(roseGift)}
                  className="flex flex-col items-center gap-0.5 text-[10px] text-white/90 min-w-[42px] active:scale-90 transition-transform"
                >
                  <span className="text-xl leading-none">{roseGift.icon}</span>
                  <span>{roseGift.name}</span>
                </button>
              )}

              {!activeRoom.isHost && (
                <button
                  type="button"
                  onClick={() => setGiftOpen(true)}
                  className="flex flex-col items-center gap-0.5 text-[10px] text-white/90 min-w-[42px] active:scale-90 transition-transform"
                >
                  <Gift className="w-5 h-5 text-[#fe2c55]" />
                  <span>Gift</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleShareLive()}
                className="flex flex-col items-center gap-0.5 text-[10px] text-white/90 min-w-[42px]"
              >
                <Share2 className="w-5 h-5" />
                <span>Share</span>
              </button>
            </div>
          </div>

          {/* HALF-SCREEN TIKTOK GIFT BOTTOM SHEET (Matching Screenshot 160022) */}
          {giftOpen && (
            <div
              className="absolute inset-0 z-30 flex items-end bg-black/30"
              onClick={() => setGiftOpen(false)}
            >
              <div
                className="w-full rounded-t-3xl bg-[#16171b] text-white border-t border-white/10 overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Level / XP Progress Strip */}
                <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    {currentUser && (
                      <Avatar
                        src={currentUser.avatarUrl}
                        name={currentUser.displayName}
                        size="xs"
                      />
                    )}
                    <div className="flex-1 min-w-0 space-y-1">
                      <p className="text-xs font-medium text-white/90 truncate">
                        Send gifts to support @{activeRoom.host.username}
                      </p>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          style={{
                            width: `${Math.min(100, ((activeRoom.totalGiftsCoins % 500) / 500) * 100)}%`,
                          }}
                          className="h-full bg-gradient-to-r from-indigo-400 to-[#fe2c55]"
                        />
                      </div>
                    </div>
                  </div>
                  <button type="button" onClick={() => setGiftOpen(false)}>
                    <X className="w-4 h-4 text-white/60" />
                  </button>
                </div>

                {/* 4-Column Gift Grid with Inline Pink Send Button */}
                <div className="grid grid-cols-4 gap-2 p-3 max-h-64 overflow-y-auto">
                  {visibleGifts.map((g) => {
                    const selected = selectedGiftId === g.id;
                    return (
                      <div
                        key={g.id}
                        onClick={() => setSelectedGiftId(g.id)}
                        className={`rounded-xl p-2 flex flex-col items-center justify-between gap-1 cursor-pointer transition-colors ${
                          selected
                            ? 'bg-white/10 ring-1 ring-white/25'
                            : 'hover:bg-white/5'
                        }`}
                      >
                        <span className="text-3xl leading-none py-1">{g.icon}</span>
                        {!selected && (
                          <span className="text-[11px] font-medium text-white/90 truncate w-full text-center">
                            {g.name}
                          </span>
                        )}
                        <span className="text-[11px] text-amber-400 font-bold tabular-nums">
                          🪙 {g.coinCost}
                        </span>
                        {selected && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleSendGift(g);
                            }}
                            className="w-full h-7 rounded-lg bg-[#fe2c55] hover:bg-[#e8264d] text-white text-xs font-bold mt-0.5"
                          >
                            Send
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Bottom Sheet Footer: Gifts | Exclusive & Coin Balance */}
                <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between pb-safe">
                  <div className="flex items-center gap-5 text-sm font-bold">
                    <button
                      type="button"
                      onClick={() => setGiftTab('gifts')}
                      className={giftTab === 'gifts' ? 'text-white' : 'text-white/50'}
                    >
                      Gifts
                    </button>
                    <button
                      type="button"
                      onClick={() => setGiftTab('exclusive')}
                      className={giftTab === 'exclusive' ? 'text-white' : 'text-white/50'}
                    >
                      Exclusive
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setGiftOpen(false);
                      onOpenWallet();
                    }}
                    className="h-8 px-3 rounded-full bg-white/10 hover:bg-white/15 text-xs font-bold text-white inline-flex items-center gap-1 tabular-nums"
                  >
                    🪙 {currentUser?.coinBalance ?? 0}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* HOST MODERATION & END LIVE SHEET */}
          {hostToolsOpen && (activeRoom.isHost || activeRoom.isModerator) && (
            <div
              className="absolute inset-0 z-30 bg-black/70 flex items-end"
              onClick={() => setHostToolsOpen(false)}
            >
              <div
                className="w-full rounded-t-3xl bg-[#16171b] text-white p-5 space-y-4 border-t border-white/10 max-h-[80dvh] overflow-y-auto"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold">Host & Moderation Controls</h4>
                  <button type="button" onClick={() => setHostToolsOpen(false)}>
                    <X className="w-5 h-5 text-white/60" />
                  </button>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="Pin a message to chat..."
                    className="flex-1 h-10 rounded-xl bg-white/10 px-3 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleModerate('pin', undefined, pinInput)}
                    className="px-4 h-10 rounded-xl bg-white/15 text-xs font-semibold"
                  >
                    Pin
                  </button>
                </div>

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
                              onClick={() => void handleModerate('start_pk', u.id)}
                              className="px-2 py-1 rounded bg-amber-500/20 text-amber-300"
                            >
                              PK
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleModerate('invite_guest', u.id)}
                              className="px-2 py-1 rounded bg-sky-500/20 text-sky-300"
                            >
                              Guest
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleModerate('add_mod', u.id)}
                              className="px-2 py-1 rounded bg-white/15"
                            >
                              Mod
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleModerate('mute', u.id)}
                          className="px-2 py-1 rounded bg-white/10"
                        >
                          Mute
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleModerate('block', u.id)}
                          className="px-2 py-1 rounded bg-[#fe2c55]/25 text-[#fe2c55]"
                        >
                          Block
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {activeRoom.isHost && (
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => void handleEndLive(true)}
                      className="h-11 rounded-xl bg-white/15 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <VideoOff className="w-4 h-4" /> End & Save Replay
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEndLive(false)}
                      className="h-11 rounded-xl bg-[#fe2c55] text-xs font-bold"
                    >
                      End LIVE Now
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── LIVE LOBBY (Active real LIVE streams + Go LIVE CTA) ────────────────────
  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-24 lg:pb-12">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight flex items-center gap-2">
              <Radio className="w-5 h-5 text-[#fe2c55]" /> ARATRADERS LIVE
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Real-time camera broadcasts, gifts, and PK battles. Zero simulated streams.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) onRequireAuth();
              else setGoLiveOpen(true);
            }}
            className="h-10 px-5 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold inline-flex items-center gap-1.5 shrink-0"
          >
            <Radio className="w-4 h-4" /> Go LIVE
          </button>
        </div>

        {rooms.length === 0 ? (
          <div className="py-20 px-6 rounded-2xl bg-[var(--surface-1)] text-center space-y-4">
            <Radio className="w-10 h-10 text-[var(--text-muted)] opacity-45 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-base font-bold">No creators are LIVE right now</h2>
              <p className="text-sm text-[var(--text-muted)] max-w-sm mx-auto">
                Start a real broadcast with your camera and mic to appear here instantly.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!currentUser) onRequireAuth();
                else setGoLiveOpen(true);
              }}
              className="h-11 px-7 rounded-full bg-[#fe2c55] text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Radio className="w-4 h-4" /> Start LIVE stream
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {rooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => setActiveRoom(room)}
                className="relative aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-950 text-left p-3 flex flex-col justify-between group"
              >
                <div className="flex items-center justify-between gap-1.5 z-10">
                  <span className="px-2 py-0.5 rounded bg-[#fe2c55] text-white text-[10px] font-extrabold">
                    LIVE
                  </span>
                  <span className="px-2 py-0.5 rounded bg-black/55 text-white text-[10px] font-semibold tabular-nums">
                    {formatCompactCount(room.viewerCount)} watching
                  </span>
                </div>
                <div className="z-10 space-y-1.5">
                  <p className="text-sm font-bold text-white line-clamp-2">{room.title}</p>
                  <div className="flex items-center gap-1.5">
                    <Avatar src={room.host.avatarUrl} name={room.host.displayName} size="xs" />
                    <span className="text-xs text-white/80 truncate">@{room.host.username}</span>
                  </div>
                </div>
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-black/30" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Go LIVE Setup Modal */}
      {goLiveOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setGoLiveOpen(false)}
        >
          <form
            onSubmit={handleGoLive}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">Start LIVE Broadcast</h2>
              <button type="button" onClick={() => setGoLiveOpen(false)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                Stream title
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="What are you streaming today?"
                className="w-full h-11 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-11 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3.5 text-sm"
              >
                {['General', 'Music', 'Gaming', 'Education', 'Talk', 'Sports', 'Tech'].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={starting}
              className="w-full h-12 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <UserPlus className="w-4 h-4 hidden" />
              {starting ? 'Starting camera...' : 'Go LIVE Now'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
