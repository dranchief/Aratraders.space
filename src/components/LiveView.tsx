import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Coins,
  Crown,
  Eye,
  Gift,
  Mic,
  MicOff,
  Pin,
  Radio,
  Send,
  ShieldAlert,
  Swords,
  UserPlus,
  Users,
  VideoOff,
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
  const [giftBanner, setGiftBanner] = useState<{ icon: string; name: string; sender: string; coins: number } | null>(null);

  // Start Live form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [starting, setStarting] = useState(false);

  // Chat & Mod inputs
  const [chatText, setChatText] = useState('');
  const [giftOpen, setGiftOpen] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [modTargetQuery, setModTargetQuery] = useState('');
  const [modCandidates, setModCandidates] = useState<PublicUser[]>([]);

  // Real Camera / Mic + WebRTC + Replay Recording
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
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
      .then((res) => setGifts(res.gifts))
      .catch(() => {});
  }, []);

  // Cleanup camera & peers on unmount or room switch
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

  // Attach WebSocket live events & WebRTC signaling when inside an active room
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
        // If we are the host broadcasting real camera media and a new viewer joined, send WebRTC Offer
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
        setGiftBanner({
          icon: g.icon,
          name: g.name,
          sender: sender?.username || 'viewer',
          coins: g.totalCost,
        });
        window.setTimeout(() => setGiftBanner(null), 3400);
      } else if (ev.type === 'live:pin') {
        setActiveRoom((prev) => (prev ? { ...prev, pinnedMessage: String(ev.pinnedMessage || '') } : prev));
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
        onNotify('This live stream has ended.');
        stopMediaAndPeers();
        setActiveRoom(null);
        loadRooms();
      } else if (ev.type === 'live:blocked') {
        onNotify('You have been removed from this live room.');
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
      onNotify('Enter a title for your live broadcast.');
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

      // Optional live replay recorder
      recordedChunksRef.current = [];
      if (typeof MediaRecorder !== 'undefined') {
        try {
          const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
          rec.ondataavailable = (ev) => {
            if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
          };
          rec.start(1000);
          recorderRef.current = rec;
        } catch {
          // Browser may not support webm MediaRecorder
        }
      }

      const res = await api.startLiveRoom({ title: title.trim(), category });
      setActiveRoom(res.room);
      setRooms((prev) => [res.room, ...prev.filter((r) => r.id !== res.room.id)]);
      setTitle('');
      window.setTimeout(() => {
        if (localVideoRef.current && localStreamRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
      }, 60);
      onNotify('You are now LIVE on ARATRADERS.');
    } catch (err) {
      stopMediaAndPeers();
      onNotify(
        err instanceof Error
          ? err.message
          : 'Camera & microphone permission is required to start a real live stream.'
      );
    } finally {
      setStarting(false);
    }
  };

  const handleEndLive = async (saveReplay: boolean) => {
    if (!activeRoom) return;
    let replayVideoId: string | undefined;
    if (saveReplay && recordedChunksRef.current.length > 0) {
      try {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        const fd = new FormData();
        fd.append('video', blob, `live_replay_${Date.now()}.webm`);
        fd.append('caption', `LIVE Replay: ${activeRoom.title} #live #aratraders`);
        fd.append('category', activeRoom.category);
        fd.append('visibility', 'public');
        const uploaded = await api.uploadVideoWithProgress(fd, () => {});
        replayVideoId = uploaded.video.id;
        onNotify('Live replay saved to your profile videos.');
      } catch {
        onNotify('Stream ended, but replay upload failed.');
      }
    }
    await api.endLiveRoom(activeRoom.id, replayVideoId).catch(() => {});
    stopMediaAndPeers();
    setActiveRoom(null);
    loadRooms();
  };

  const toggleCam = () => {
    if (!localStreamRef.current) return;
    const next = !camEnabled;
    localStreamRef.current.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    const next = !micEnabled;
    localStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoom || !chatText.trim()) return;
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.sendLiveMessage(activeRoom.id, chatText.trim());
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setChatText('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Message failed.');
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
        quantity: 1,
      });
      onUserUpdated({ coinBalance: res.coinBalance });
      setGiftOpen(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send gift.');
    }
  };

  const handlePin = async () => {
    if (!activeRoom || !pinInput.trim()) return;
    try {
      await api.moderateLiveRoom(activeRoom.id, { action: 'pin', text: pinInput.trim() });
      setPinInput('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not pin message.');
    }
  };

  const searchModUsers = async (q: string) => {
    setModTargetQuery(q);
    if (q.trim().length < 2) {
      setModCandidates([]);
      return;
    }
    try {
      const res = await api.search(q.trim());
      setModCandidates(res.users.filter((u) => u.id !== currentUser?.id).slice(0, 5));
    } catch {
      setModCandidates([]);
    }
  };

  // ── Inside an Active Live Room ────────────────────────────────────────────
  if (activeRoom) {
    const pkTotal = activeRoom.pkHostScore + activeRoom.pkOpponentScore;
    const pkHostPct = pkTotal > 0 ? Math.round((activeRoom.pkHostScore / pkTotal) * 100) : 50;

    return (
      <div className="max-w-6xl mx-auto px-4 py-4 pb-24 lg:pb-8 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Video Broadcast Stage */}
        <div className="lg:col-span-7 relative rounded-2xl overflow-hidden bg-black border border-[var(--border-subtle)] aspect-[9/16] max-h-[82dvh] w-full mx-auto">
          {activeRoom.isHost ? (
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover"
            />
          ) : (
            <>
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                controls={remoteConnected}
                className="w-full h-full object-cover"
              />
              {!remoteConnected && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-zinc-950/90">
                  <Radio className="w-10 h-10 text-[#fe2c55] animate-pulse mb-3" />
                  <p className="text-sm font-semibold text-white">
                    Connected to @{activeRoom.host.username}&apos;s live room
                  </p>
                  <p className="text-xs text-zinc-400 mt-1 max-w-xs">
                    Waiting for host WebRTC media stream handshake. Real-time chat and gifting are live.
                  </p>
                </div>
              )}
            </>
          )}

          {/* Top Bar */}
          <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 z-20">
            <button
              type="button"
              onClick={() => onOpenProfile(activeRoom.host.username)}
              className="flex items-center gap-2 bg-black/65 backdrop-blur-md rounded-full pl-1.5 pr-3 py-1 text-white"
            >
              <Avatar src={activeRoom.host.avatarUrl} name={activeRoom.host.displayName} size="sm" />
              <div className="text-left">
                <p className="text-xs font-bold leading-tight">@{activeRoom.host.username}</p>
                <p className="text-[10px] text-zinc-300 flex items-center gap-1">
                  <Coins className="w-3 h-3 text-amber-400" /> {formatCompactCount(activeRoom.totalGiftsCoins)} coins
                </p>
              </div>
            </button>

            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-full bg-[#fe2c55] text-white text-xs font-bold flex items-center gap-1">
                LIVE
              </span>
              <span className="px-2.5 py-1 rounded-full bg-black/65 text-white text-xs font-semibold flex items-center gap-1 tabular-nums">
                <Eye className="w-3.5 h-3.5" /> {activeRoom.viewerCount}
              </span>
              {!activeRoom.isHost && (
                <button
                  type="button"
                  onClick={() => {
                    stopMediaAndPeers();
                    setActiveRoom(null);
                  }}
                  className="px-3 py-1 rounded-full bg-black/70 text-white text-xs font-semibold"
                >
                  Leave
                </button>
              )}
            </div>
          </div>

          {/* PK Battle Score Bar */}
          {activeRoom.pkOpponentId && (
            <div className="absolute top-16 inset-x-3 z-20 bg-black/70 backdrop-blur-md rounded-xl p-2.5 text-white">
              <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                <span className="text-[#fe2c55]">Host PK: {activeRoom.pkHostScore}</span>
                <span className="flex items-center gap-1 text-amber-400">
                  <Swords className="w-3.5 h-3.5" /> PK BATTLE
                </span>
                <span className="text-sky-400">Challenger: {activeRoom.pkOpponentScore}</span>
              </div>
              <div className="w-full h-2 rounded-full bg-sky-500 overflow-hidden">
                <div style={{ width: `${pkHostPct}%` }} className="h-full bg-[#fe2c55] transition-all" />
              </div>
            </div>
          )}

          {/* Pinned Comment */}
          {activeRoom.pinnedMessage && (
            <div className="absolute bottom-20 inset-x-3 z-20 bg-black/70 backdrop-blur-md border border-amber-400/40 rounded-xl px-3 py-2 text-xs text-white flex items-center gap-2">
              <Pin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">{activeRoom.pinnedMessage}</span>
            </div>
          )}

          {/* Animated Gift Toast Overlay */}
          {giftBanner && (
            <div className="absolute inset-x-6 top-1/3 z-30 bg-gradient-to-r from-[#fe2c55] to-amber-500 text-white rounded-2xl p-4 shadow-2xl text-center animate-bounce">
              <p className="text-3xl">{giftBanner.icon}</p>
              <p className="text-sm font-extrabold mt-1">
                @{giftBanner.sender} sent {giftBanner.name}!
              </p>
              <p className="text-xs text-white/90">+{giftBanner.coins} ARATRADERS Coins</p>
            </div>
          )}

          {/* Host Live Controls */}
          {activeRoom.isHost && (
            <div className="absolute bottom-4 inset-x-3 z-20 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleCam}
                  className="p-2.5 rounded-full bg-black/70 text-white"
                  aria-label="Toggle camera"
                >
                  {camEnabled ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4 text-rose-400" />}
                </button>
                <button
                  type="button"
                  onClick={toggleMic}
                  className="p-2.5 rounded-full bg-black/70 text-white"
                  aria-label="Toggle microphone"
                >
                  {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4 text-rose-400" />}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleEndLive(true)}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  End & Save Replay
                </button>
                <button
                  type="button"
                  onClick={() => void handleEndLive(false)}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                >
                  End Live
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Live Chat, Gifts & Host Moderation */}
        <div className="lg:col-span-5 flex flex-col rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] h-[72dvh] lg:h-[82dvh] overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold truncate">{activeRoom.title}</h2>
              <p className="text-xs text-[var(--text-muted)]">{activeRoom.category} · Real-time WebSocket Chat</p>
            </div>
            <button
              type="button"
              onClick={onOpenWallet}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-2)] text-xs font-semibold flex items-center gap-1.5"
            >
              <Coins className="w-3.5 h-3.5 text-amber-400" />
              {currentUser?.coinBalance ?? 0}
            </button>
          </div>

          {/* Host Moderation Controls */}
          {activeRoom.isModerator && (
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-2)]/60 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Pin announcement to live room..."
                  className="flex-1 h-8 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handlePin()}
                  className="h-8 px-3 rounded-lg bg-[#fe2c55] text-white text-xs font-semibold"
                >
                  Pin
                </button>
              </div>
              {activeRoom.isHost && (
                <div className="space-y-1.5">
                  <input
                    type="text"
                    value={modTargetQuery}
                    onChange={(e) => void searchModUsers(e.target.value)}
                    placeholder="Find user to invite as Guest, PK Battle, or Moderator..."
                    className="w-full h-8 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2.5 text-xs focus:outline-none"
                  />
                  {modCandidates.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {modCandidates.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center gap-1 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-2 py-1 text-[11px]"
                        >
                          <span className="font-semibold">@{u.username}</span>
                          <button
                            type="button"
                            onClick={() =>
                              void api.moderateLiveRoom(activeRoom.id, { action: 'invite_guest', targetUserId: u.id }).then(() => {
                                onNotify(`Invited @${u.username} as guest`);
                                setModCandidates([]);
                              })
                            }
                            className="text-sky-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            <UserPlus className="w-3 h-3" /> Guest
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void api.moderateLiveRoom(activeRoom.id, { action: 'start_pk', targetUserId: u.id }).then(() => {
                                onNotify(`PK Battle started with @${u.username}`);
                                setModCandidates([]);
                              })
                            }
                            className="text-amber-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            <Swords className="w-3 h-3" /> PK
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void api.moderateLiveRoom(activeRoom.id, { action: 'add_mod', targetUserId: u.id }).then(() => {
                                onNotify(`Added @${u.username} as moderator`);
                                setModCandidates([]);
                              })
                            }
                            className="text-emerald-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            <Crown className="w-3 h-3" /> Mod
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Chat Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
            {messages.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] text-center py-10">
                Live chat is open. Say hello to @{activeRoom.host.username}!
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`text-xs rounded-xl px-3 py-2 flex items-start justify-between gap-2 ${
                    m.type === 'gift'
                      ? 'bg-[#fe2c55]/15 border border-[#fe2c55]/30'
                      : 'bg-[var(--surface-2)]/70'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="font-bold text-[#fe2c55] mr-1.5">
                      @{m.sender?.username || 'viewer'}
                    </span>
                    <span className="break-words">{m.text}</span>
                  </div>
                  {activeRoom.isModerator && m.senderId !== activeRoom.hostId && m.senderId !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() =>
                        void api.moderateLiveRoom(activeRoom.id, { action: 'mute', targetUserId: m.senderId }).then(() =>
                          onNotify(`Muted @${m.sender?.username || 'user'}`)
                        )
                      }
                      title="Mute viewer"
                      className="text-[var(--text-muted)] hover:text-rose-400 shrink-0"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Gift Drawer */}
          {giftOpen && !activeRoom.isHost && (
            <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--surface-2)] grid grid-cols-4 gap-2">
              {gifts.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => void handleSendGift(g)}
                  className="p-2 rounded-xl bg-[var(--surface-1)] hover:border-[#fe2c55] border border-[var(--border-subtle)] flex flex-col items-center gap-0.5 text-center transition-colors"
                >
                  <span className="text-xl">{g.icon}</span>
                  <span className="text-[11px] font-semibold truncate w-full">{g.name}</span>
                  <span className="text-[10px] text-amber-400 font-bold">{g.coinCost}c</span>
                </button>
              ))}
            </div>
          )}

          {/* Chat Input */}
          <form onSubmit={handleSendChat} className="p-3 border-t border-[var(--border-subtle)] flex items-center gap-2">
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              maxLength={300}
              placeholder="Send a live message..."
              className="flex-1 h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-xs focus:outline-none"
            />
            {!activeRoom.isHost && (
              <button
                type="button"
                onClick={() => setGiftOpen((v) => !v)}
                className="h-10 w-10 rounded-xl bg-amber-500/20 text-amber-400 hover:bg-amber-500/30 flex items-center justify-center"
                aria-label="Send virtual gift"
              >
                <Gift className="w-4 h-4" />
              </button>
            )}
            <button
              type="submit"
              className="h-10 w-10 rounded-xl bg-[#fe2c55] text-white flex items-center justify-center"
              aria-label="Send chat"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  // ── Live Lobby + Go LIVE Form ─────────────────────────────────────────────
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-24 lg:pb-12 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5">
            <Radio className="w-7 h-7 text-[#fe2c55]" />
            ARATRADERS LIVE
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Real-time WebRTC live streaming, interactive chat, PK battles, and creator gifts.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWallet}
          className="h-10 px-4 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-sm font-semibold inline-flex items-center gap-2 self-start"
        >
          <Coins className="w-4 h-4 text-amber-400" />
          <span>{currentUser?.coinBalance ?? 0} Coins</span>
        </button>
      </div>

      {/* Go LIVE Studio Card */}
      <form
        onSubmit={handleGoLive}
        className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end"
      >
        <div className="md:col-span-6">
          <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
            Stream Title
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            placeholder="e.g., Live Q&A with followers, Music Jam, Market Talk..."
            className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm focus:outline-none"
          />
        </div>
        <div className="md:col-span-3">
          <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
            Category
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm focus:outline-none"
          >
            {['General', 'Music', 'Comedy', 'Sports', 'Education', 'Tech', 'Gaming', 'Fashion'].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="md:col-span-3">
          <button
            type="submit"
            disabled={starting}
            className="w-full h-11 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
          >
            <Radio className="w-4 h-4" />
            {starting ? 'Starting camera...' : 'Go LIVE Now'}
          </button>
        </div>
      </form>

      {/* Active Live Rooms */}
      <div>
        <h2 className="text-base font-bold mb-4 flex items-center gap-2">
          <Users className="w-4 h-4 text-[#fe2c55]" />
          Active Live Broadcasts ({rooms.length})
        </h2>

        {rooms.length === 0 ? (
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-12 text-center space-y-2">
            <VideoOff className="w-9 h-9 text-[var(--text-muted)] mx-auto" />
            <p className="text-base font-semibold">No live streams right now</p>
            <p className="text-sm text-[var(--text-muted)] max-w-md mx-auto">
              ARATRADERS never simulates fake live broadcasts. Start a real broadcast above using your camera and microphone!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {rooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => setActiveRoom(room)}
                className="text-left rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] hover:border-[#fe2c55]/60 p-4 space-y-3 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="px-2 py-0.5 rounded-md bg-[#fe2c55] text-white text-[11px] font-bold">
                    LIVE
                  </span>
                  <span className="text-xs text-[var(--text-muted)] flex items-center gap-1 tabular-nums">
                    <Eye className="w-3.5 h-3.5" /> {room.viewerCount} watching
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <Avatar src={room.host.avatarUrl} name={room.host.displayName} size="md" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{room.title}</p>
                    <p className="text-xs text-[var(--text-muted)] truncate">
                      @{room.host.username} · {room.category}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
