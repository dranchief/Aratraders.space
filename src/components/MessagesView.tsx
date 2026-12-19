import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Flag,
  Image as ImageIcon,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Palette,
  Plus,
  Search,
  Send,
  Smile,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api, formatCompactCount, formatRelativeTime } from '../lib/api';
import { wsClient, type WsEventPayload } from '../lib/ws';
import type { ConversationItem, DirectMessageItem, PublicUser } from '../types';
import { Avatar } from './Avatar';

interface MessagesViewProps {
  currentUser: PublicUser | null;
  pendingTarget?: { userId: string; initialText?: string } | null;
  onConsumedPendingTarget: () => void;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onNotify: (msg: string) => void;
}

const WALLPAPERS: Array<{ id: string; label: string; cls: string }> = [
  { id: 'default', label: 'Default', cls: 'bg-[var(--surface-0)]' },
  { id: 'rose', label: 'Soft Rose', cls: 'bg-rose-500/[0.06]' },
  { id: 'sky', label: 'Ocean Mist', cls: 'bg-sky-500/[0.07]' },
  { id: 'amber', label: 'Warm Sand', cls: 'bg-amber-500/[0.07]' },
];

export function MessagesView({
  currentUser,
  pendingTarget,
  onConsumedPendingTarget,
  onRequireAuth,
  onOpenProfile,
  onNotify,
}: MessagesViewProps) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessageItem[]>([]);
  const [tab, setTab] = useState<'inbox' | 'requests'>('inbox');
  const [draft, setDraft] = useState('');
  const [typingUsers, setTypingUsers] = useState<Record<string, boolean>>({});
  const [sending, setSending] = useState(false);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [groupTitle, setGroupTitle] = useState('');

  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [wallpaper, setWallpaper] = useState('default');
  const [hideWaveHint, setHideWaveHint] = useState(false);
  const [emojiBarOpen, setEmojiBarOpen] = useState(false);

  const [recordingVoice, setRecordingVoice] = useState(false);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = async () => {
    if (!currentUser) return;
    try {
      const res = await api.getConversations();
      setConversations(res.conversations);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadConversations();
  }, [currentUser?.id]);

  // Handle pending DM target (from Profile Message button or Story Reply)
  useEffect(() => {
    if (!currentUser || !pendingTarget) return;
    (async () => {
      try {
        const res = await api.createConversation({ targetUserId: pendingTarget.userId });
        await loadConversations();
        setActiveConvId(res.conversation.id);
        if (pendingTarget.initialText) {
          setDraft(pendingTarget.initialText);
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not open chat.');
      } finally {
        onConsumedPendingTarget();
      }
    })();
  }, [pendingTarget, currentUser?.id]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    setHideWaveHint(false);
    api
      .getDirectMessages(activeConvId)
      .then((res) => setMessages(res.messages))
      .catch(() => setMessages([]));
  }, [activeConvId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!currentUser) return;
    const unsub = wsClient.subscribe((ev: WsEventPayload) => {
      if (ev.type === 'dm:message' && ev.message) {
        const m = ev.message as DirectMessageItem;
        if (m.conversationId === activeConvId) {
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        }
        void loadConversations();
      } else if (ev.type === 'dm:typing' && ev.conversationId === activeConvId) {
        const uid = String(ev.userId || '');
        if (uid && uid !== currentUser.id) {
          setTypingUsers((prev) => ({ ...prev, [uid]: Boolean(ev.isTyping) }));
        }
      } else if (ev.type === 'dm:deleted' && ev.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === ev.messageId ? { ...m, deleted: true, text: '' } : m))
        );
      } else if (ev.type === 'dm:reaction' && ev.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === ev.messageId
              ? { ...m, reactions: (ev.reactions as DirectMessageItem['reactions']) || [] }
              : m
          )
        );
      }
    });
    return () => unsub();
  }, [currentUser?.id, activeConvId]);

  if (!currentUser) {
    return (
      <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] flex items-center justify-center px-6 pb-20">
        <div className="max-w-sm text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-[var(--surface-1)] flex items-center justify-center mx-auto">
            <MessageCircle className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-bold">Direct Messages</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Sign in to send real-time text, photos, videos, and voice notes.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="h-11 px-8 rounded-full bg-[#fe2c55] text-white text-sm font-semibold"
          >
            Log in or Sign up
          </button>
        </div>
      </div>
    );
  }

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const otherParticipant =
    activeConv && !activeConv.isGroup
      ? activeConv.participants.find((p) => p.id !== currentUser.id) || activeConv.participants[0]
      : null;

  const filteredConversations = conversations.filter((c) =>
    tab === 'requests' ? c.isRequest : !c.isRequest
  );

  const sendTextOrMedia = async (textToSend: string, file?: File, mediaType?: 'image' | 'video' | 'voice') => {
    if (!activeConvId || sending) return;
    if (!textToSend.trim() && !file) return;
    setSending(true);
    try {
      const fd = new FormData();
      if (textToSend.trim()) fd.append('text', textToSend.trim());
      if (file) {
        fd.append('media', file, file.name);
        if (mediaType) fd.append('mediaType', mediaType);
      }
      const res = await api.sendDirectMessage(activeConvId, fd);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setDraft('');
      setEmojiBarOpen(false);
      void loadConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Message failed.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleVoice = async () => {
    if (recordingVoice) {
      voiceRecorderRef.current?.stop();
      setRecordingVoice(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunksRef.current = [];
      const rec = new MediaRecorder(stream);
      voiceRecorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0) {
          const voiceFile = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
          void sendTextOrMedia('', voiceFile, 'voice');
        }
      };
      rec.start();
      setRecordingVoice(true);
    } catch {
      onNotify('Microphone permission is required for voice notes.');
    }
  };

  const handleSearchUsers = async (q: string) => {
    setUserSearch(q);
    if (!q.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await api.search(q.trim());
      setSearchResults(res.users.filter((u) => u.id !== currentUser.id));
    } catch {
      setSearchResults([]);
    }
  };

  const handleStartChat = async (targetIds: string[]) => {
    if (targetIds.length === 0) return;
    try {
      const res = await api.createConversation(
        targetIds.length === 1
          ? { targetUserId: targetIds[0] }
          : { participantIds: targetIds, isGroup: true, title: groupTitle.trim() || 'Group Chat' }
      );
      await loadConversations();
      setActiveConvId(res.conversation.id);
      setNewChatOpen(false);
      setSelectedGroupIds([]);
      setGroupTitle('');
      setUserSearch('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create conversation.');
    }
  };

  const activeWallpaperCls = WALLPAPERS.find((w) => w.id === wallpaper)?.cls || 'bg-[var(--surface-0)]';
  const anyoneTyping = Object.values(typingUsers).some(Boolean);

  return (
    <div className="h-[calc(100dvh-56px)] lg:h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] flex overflow-hidden">
      {/* Left Conversations List (hidden on mobile when a chat is open) */}
      <aside
        className={`${
          activeConv ? 'hidden lg:flex' : 'flex'
        } flex-col w-full lg:w-[340px] border-r border-[var(--border-subtle)] bg-[var(--surface-0)]`}
      >
        <div className="h-13 px-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h1 className="text-[16px] font-bold">Messages</h1>
          <button
            type="button"
            onClick={() => setNewChatOpen(true)}
            aria-label="New message"
            className="w-9 h-9 rounded-full bg-[var(--surface-1)] hover:bg-[var(--surface-2)] flex items-center justify-center"
          >
            <Plus className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 border-b border-[var(--border-subtle)] text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`h-10 border-b-2 ${
              tab === 'inbox'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)]'
            }`}
          >
            Primary
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`h-10 border-b-2 ${
              tab === 'requests'
                ? 'border-[var(--text-primary)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)]'
            }`}
          >
            Requests ({conversations.filter((c) => c.isRequest).length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
          {filteredConversations.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <MessageCircle className="w-9 h-9 text-[var(--text-muted)] opacity-45 mx-auto" />
              <p className="text-sm font-semibold">
                {tab === 'requests' ? 'No message requests' : 'No conversations yet'}
              </p>
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="h-9 px-5 rounded-full bg-[#fe2c55] text-white text-xs font-semibold"
              >
                Start a chat
              </button>
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const other = conv.participants.find((p) => p.id !== currentUser.id) || conv.participants[0];
              const displayTitle = conv.isGroup ? conv.title : other?.displayName || 'Chat';
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConvId(conv.id)}
                  className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors ${
                    activeConvId === conv.id ? 'bg-[var(--surface-1)]' : 'hover:bg-[var(--surface-1)]'
                  }`}
                >
                  <div className="relative shrink-0">
                    <Avatar src={other?.avatarUrl || null} name={displayTitle} size="md" />
                    {!conv.isGroup && other?.isOnline && (
                      <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-[var(--surface-0)]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold truncate">{displayTitle}</p>
                      {conv.lastMessage && (
                        <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                          {formatRelativeTime(conv.lastMessage.createdAt)}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">
                      {conv.lastMessage
                        ? conv.lastMessage.text || `Sent ${conv.lastMessage.mediaType}`
                        : `Say hi to ${displayTitle}`}
                    </p>
                  </div>
                  {conv.unreadCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#fe2c55] text-white text-[10px] font-bold tabular-nums">
                      {conv.unreadCount}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Focused TikTok Chat Thread (Matching Screenshot 155806) */}
      <section
        className={`${
          activeConv ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-w-0 ${activeWallpaperCls}`}
      >
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center px-6 space-y-3">
            <MessageCircle className="w-10 h-10 text-[var(--text-muted)] opacity-40" />
            <p className="text-sm font-semibold">Select a conversation</p>
            <p className="text-xs text-[var(--text-muted)] max-w-xs">
              Send real-time messages, photos, videos, and voice notes to creators on ARATRADERS.
            </p>
          </div>
        ) : (
          <>
            {/* Minimal Chat Header */}
            <header className="h-14 px-2.5 bg-[var(--surface-0)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveConvId(null)}
                  aria-label="Back to messages"
                  className="lg:hidden min-h-[44px] min-w-[40px] flex items-center justify-center"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => otherParticipant && onOpenProfile(otherParticipant.username)}
                  className="flex items-center gap-2.5 min-w-0 text-left"
                >
                  <Avatar
                    src={otherParticipant?.avatarUrl || null}
                    name={activeConv.isGroup ? activeConv.title : otherParticipant?.displayName || 'Chat'}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold truncate leading-tight">
                      {activeConv.isGroup ? activeConv.title : otherParticipant?.displayName}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {anyoneTyping
                        ? 'Typing...'
                        : activeConv.isGroup
                        ? `${activeConv.participants.length} members`
                        : otherParticipant?.isOnline
                        ? 'Active now'
                        : 'Active today'}
                    </p>
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setChatMenuOpen(true)}
                aria-label="Chat options"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--text-primary)]"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>
            </header>

            {activeConv.isRequest && (
              <div className="px-4 py-2.5 bg-[var(--surface-1)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs">
                <span className="text-[var(--text-muted)]">Accept this message request to reply.</span>
                <button
                  type="button"
                  onClick={async () => {
                    await api.acceptConversation(activeConv.id).catch(() => {});
                    void loadConversations();
                  }}
                  className="px-3.5 h-8 rounded-full bg-[#fe2c55] text-white font-semibold"
                >
                  Accept
                </button>
              </div>
            )}

            {/* Chat Messages Body */}
            <div className="flex-1 overflow-y-auto px-4 py-5 space-y-3">
              {/* Centered Profile Card Header (Matching Screenshot 155806) */}
              {otherParticipant && (
                <div className="py-4 flex flex-col items-center text-center space-y-2">
                  <button
                    type="button"
                    onClick={() => onOpenProfile(otherParticipant.username)}
                  >
                    <Avatar
                      src={otherParticipant.avatarUrl}
                      name={otherParticipant.displayName}
                      size="xl"
                    />
                  </button>
                  <p className="text-[17px] font-extrabold">{otherParticipant.displayName}</p>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">
                    {formatCompactCount(otherParticipant.followingCount)} following ·{' '}
                    {formatCompactCount(otherParticipant.followersCount)} followers
                  </p>
                </div>
              )}

              {/* Empty Chat Personalize Wallpaper + Wave Sticker Prompt */}
              {messages.length === 0 && (
                <div className="pt-8 pb-4 flex flex-col items-center text-center space-y-5">
                  <p className="text-xs text-[var(--text-muted)]">
                    <button
                      type="button"
                      onClick={() => setChatMenuOpen(true)}
                      className="text-sky-500 font-medium hover:underline"
                    >
                      Set a wallpaper
                    </button>{' '}
                    to personalise your chats!
                  </p>

                  {!hideWaveHint && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                        <span>Say hi by sending a sticker</span>
                        <button
                          type="button"
                          onClick={() => setHideWaveHint(true)}
                          aria-label="Dismiss hint"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void sendTextOrMedia('👋')}
                        aria-label="Send wave sticker"
                        className="text-6xl hover:scale-110 active:scale-95 transition-transform"
                      >
                        👋
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Message Bubbles */}
              {messages.map((m) => {
                const mine = m.senderId === currentUser.id;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'} gap-1`}
                  >
                    <div
                      className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm ${
                        m.deleted
                          ? 'bg-[var(--surface-1)] italic text-[var(--text-muted)]'
                          : mine
                          ? 'bg-[#fe2c55] text-white'
                          : 'bg-[var(--surface-1)] text-[var(--text-primary)]'
                      }`}
                    >
                      {!mine && activeConv.isGroup && m.sender && (
                        <p className="text-[11px] font-bold opacity-75 mb-0.5">
                          @{m.sender.username}
                        </p>
                      )}
                      {m.deleted ? (
                        <span>Message removed</span>
                      ) : (
                        <>
                          {m.mediaUrl && m.mediaType === 'image' && (
                            <img
                              src={m.mediaUrl}
                              alt="Attachment"
                              className="rounded-xl max-h-60 mb-1.5 object-cover"
                            />
                          )}
                          {m.mediaUrl && m.mediaType === 'video' && (
                            <video
                              src={m.mediaUrl}
                              controls
                              playsInline
                              className="rounded-xl max-h-60 mb-1.5"
                            />
                          )}
                          {m.mediaUrl && m.mediaType === 'voice' && (
                            <audio src={m.mediaUrl} controls className="max-w-[220px] mb-1" />
                          )}
                          {m.text && (
                            <p className={m.text === '👋' ? 'text-4xl leading-none' : 'break-words'}>
                              {m.text}
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[10px] text-[var(--text-muted)] px-1">
                      <span>{formatRelativeTime(m.createdAt)}</span>
                      {mine &&
                        (m.readByIds.length > 1 ? (
                          <CheckCheck className="w-3.5 h-3.5 text-sky-500" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        ))}
                      {!m.deleted && (
                        <button
                          type="button"
                          onClick={() => void api.reactDirectMessage(m.id, '❤️').catch(() => {})}
                          className="hover:text-[#fe2c55]"
                        >
                          ❤️
                        </button>
                      )}
                      {mine && !m.deleted && (
                        <button
                          type="button"
                          onClick={() => void api.deleteDirectMessage(m.id).catch(() => {})}
                          aria-label="Delete message"
                          className="hover:text-[#fe2c55]"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>

            {/* Quick Emoji Row */}
            {emojiBarOpen && (
              <div className="px-4 py-2 bg-[var(--surface-0)] border-t border-[var(--border-subtle)] flex items-center justify-around text-2xl">
                {['👋', '❤️', '😂', '🔥', '👏', '🙌', '💯'].map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => void sendTextOrMedia(em)}
                    className="hover:scale-110 transition-transform"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            {/* Rounded TikTok Message Input Bar (Matching Screenshot 155806) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendTextOrMedia(draft);
              }}
              className="px-3 py-2.5 bg-[var(--surface-0)] border-t border-[var(--border-subtle)] flex items-center gap-2"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    const mt = f.type.startsWith('video/') ? 'video' : 'image';
                    void sendTextOrMedia('', f, mt);
                  }
                }}
                className="hidden"
              />

              <div className="flex-1 h-11 rounded-full bg-[var(--surface-1)] px-4 flex items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    wsClient.send({
                      type: 'dm:typing',
                      conversationId: activeConv.id,
                      isTyping: e.target.value.length > 0,
                    });
                  }}
                  placeholder="Message..."
                  maxLength={1000}
                  className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Send image or video"
                  className="text-[var(--text-primary)] hover:text-[#fe2c55] p-1"
                >
                  <ImageIcon className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEmojiBarOpen((o) => !o)}
                  aria-label="Stickers and emoji"
                  className="text-[var(--text-primary)] hover:text-[#fe2c55] p-1"
                >
                  <Smile className="w-5 h-5" />
                </button>
              </div>

              {draft.trim() ? (
                <button
                  type="submit"
                  disabled={sending}
                  aria-label="Send message"
                  className="w-11 h-11 rounded-full bg-[#fe2c55] text-white flex items-center justify-center shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleToggleVoice()}
                  aria-label="Record voice message"
                  className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                    recordingVoice
                      ? 'bg-[#fe2c55] text-white'
                      : 'bg-[var(--surface-1)] text-[var(--text-primary)]'
                  }`}
                >
                  {recordingVoice ? <Square className="w-4 h-4 fill-white" /> : <Mic className="w-5 h-5" />}
                </button>
              )}
            </form>
          </>
        )}
      </section>

      {/* Chat Options / Wallpaper Sheet */}
      {chatMenuOpen && activeConv && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center"
          onClick={() => setChatMenuOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-[var(--surface-0)] p-5 space-y-4 pb-safe"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Chat settings</h3>
              <button type="button" onClick={() => setChatMenuOpen(false)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <Palette className="w-3.5 h-3.5" /> Chat Wallpaper
              </p>
              <div className="grid grid-cols-4 gap-2">
                {WALLPAPERS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setWallpaper(w.id)}
                    className={`h-10 rounded-xl border text-xs font-semibold ${
                      wallpaper === w.id
                        ? 'border-[#fe2c55] text-[#fe2c55]'
                        : 'border-[var(--border-subtle)]'
                    }`}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                await api.reportConversation(activeConv.id, 'Reported conversation from chat').catch(() => {});
                setChatMenuOpen(false);
                onNotify('Conversation reported to moderation.');
              }}
              className="w-full h-11 rounded-xl bg-[var(--surface-1)] text-[#fe2c55] text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <Flag className="w-4 h-4" /> Report conversation
            </button>
          </div>
        </div>
      )}

      {/* New Chat / Group Modal */}
      {newChatOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setNewChatOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--surface-0)] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">New message</h3>
              <button type="button" onClick={() => setNewChatOpen(false)}>
                <X className="w-5 h-5 text-[var(--text-muted)]" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => void handleSearchUsers(e.target.value)}
                placeholder="Search @username..."
                className="w-full h-10 rounded-xl bg-[var(--surface-1)] pl-9 pr-3 text-sm"
              />
            </div>
            {selectedGroupIds.length > 1 && (
              <input
                type="text"
                value={groupTitle}
                onChange={(e) => setGroupTitle(e.target.value)}
                placeholder="Group name..."
                className="w-full h-10 rounded-xl bg-[var(--surface-1)] px-3 text-sm"
              />
            )}
            <div className="max-h-60 overflow-y-auto space-y-1">
              {searchResults.map((u) => {
                const picked = selectedGroupIds.includes(u.id);
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between p-2 rounded-xl hover:bg-[var(--surface-1)]"
                  >
                    <button
                      type="button"
                      onClick={() => void handleStartChat([u.id])}
                      className="flex items-center gap-2.5 flex-1 text-left"
                    >
                      <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                      <div>
                        <p className="text-sm font-semibold">{u.displayName}</p>
                        <p className="text-xs text-[var(--text-muted)]">@{u.username}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedGroupIds((prev) =>
                          picked ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                        )
                      }
                      className={`px-2.5 h-7 rounded-full text-xs font-semibold ${
                        picked ? 'bg-[#fe2c55] text-white' : 'bg-[var(--surface-2)]'
                      }`}
                    >
                      {picked ? 'Added' : 'Group'}
                    </button>
                  </div>
                );
              })}
            </div>
            {selectedGroupIds.length > 1 && (
              <button
                type="button"
                onClick={() => void handleStartChat(selectedGroupIds)}
                className="w-full h-11 rounded-full bg-[#fe2c55] text-white text-sm font-bold"
              >
                Create Group ({selectedGroupIds.length})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
