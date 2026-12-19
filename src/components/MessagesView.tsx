import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Flag,
  MessageCircle,
  Mic,
  Paperclip,
  Plus,
  Search,
  Send,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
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

  const [text, setText] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [typingLabel, setTypingLabel] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Voice Note Recording
  const [recordingVoice, setRecordingVoice] = useState(false);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // New Conversation / Group Modal
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [selectedUsers, setSelectedUsers] = useState<PublicUser[]>([]);
  const [groupTitle, setGroupTitle] = useState('');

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

  // Handle incoming pendingTarget (e.g. from Story reply or Profile Message button)
  useEffect(() => {
    if (!pendingTarget || !currentUser) return;
    api
      .createConversation({ targetUserId: pendingTarget.userId })
      .then(async (res) => {
        await loadConversations();
        setActiveConvId(res.conversation.id);
        if (pendingTarget.initialText) {
          setText(pendingTarget.initialText);
        }
        onConsumedPendingTarget();
      })
      .catch((err) => {
        onNotify(err instanceof Error ? err.message : 'Unable to start conversation.');
        onConsumedPendingTarget();
      });
  }, [pendingTarget, currentUser?.id]);

  // Load messages for selected conversation
  useEffect(() => {
    if (!activeConvId || !currentUser) return;
    api
      .getDirectMessages(activeConvId)
      .then((res) => {
        setMessages(res.messages);
        setConversations((prev) =>
          prev.map((c) => (c.id === activeConvId ? { ...c, unreadCount: 0 } : c))
        );
      })
      .catch(() => {});
  }, [activeConvId, currentUser?.id]);

  // Real-time WebSocket updates for messages, typing, reactions, read receipts, deletion
  useEffect(() => {
    if (!currentUser) return;
    const unsub = wsClient.subscribe((ev: WsEventPayload) => {
      if (ev.type === 'dm:message' && ev.message) {
        const msg = ev.message as DirectMessageItem;
        if (msg.conversationId === activeConvId) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        }
        void loadConversations();
      } else if (ev.type === 'dm:typing' && ev.conversationId === activeConvId) {
        setTypingLabel(ev.isTyping ? `@${String(ev.username || 'user')} is typing...` : null);
      } else if (ev.type === 'dm:reaction' && ev.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === ev.messageId
              ? { ...m, reactions: (ev.reactions as DirectMessageItem['reactions']) || [] }
              : m
          )
        );
      } else if (ev.type === 'dm:deleted' && ev.conversationId === activeConvId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === ev.messageId ? { ...m, deleted: true, text: '', mediaUrl: null } : m))
        );
      } else if (ev.type === 'dm:read' && ev.conversationId === activeConvId && typeof ev.readerId === 'string') {
        const readerId = ev.readerId;
        setMessages((prev) =>
          prev.map((m) =>
            m.readByIds.includes(readerId) ? m : { ...m, readByIds: [...m.readByIds, readerId] }
          )
        );
      }
    });
    return unsub;
  }, [activeConvId, currentUser?.id]);

  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto px-6 py-24 text-center space-y-4">
        <MessageCircle className="w-10 h-10 text-[#fe2c55] mx-auto" />
        <h1 className="text-2xl font-bold">Direct Messages</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Sign in to chat in real time with creators, send voice notes, photos, videos, and create group chats.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="h-11 px-6 rounded-xl bg-[#fe2c55] text-white text-sm font-semibold"
        >
          Sign in
        </button>
      </div>
    );
  }

  const filteredConversations = conversations.filter((c) => (tab === 'requests' ? c.isRequest : !c.isRequest));
  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const otherParticipant = activeConv?.participants.find((p) => p.id !== currentUser.id) || null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || (!text.trim() && !attachment) || sending) return;
    setSending(true);
    try {
      const fd = new FormData();
      fd.append('text', text.trim());
      if (attachment) fd.append('media', attachment, attachment.name);
      const res = await api.sendDirectMessage(activeConv.id, fd);
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setText('');
      setAttachment(null);
      wsClient.send({ type: 'dm:typing', conversationId: activeConv.id, isTyping: false });
      void loadConversations();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Message failed.');
    } finally {
      setSending(false);
    }
  };

  const toggleVoiceRecording = async () => {
    if (recordingVoice) {
      voiceRecorderRef.current?.stop();
      setRecordingVoice(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunksRef.current = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(voiceChunksRef.current, { type: 'audio/webm' });
        const voiceFile = new File([blob], `voice_${Date.now()}.webm`, { type: 'audio/webm' });
        setAttachment(voiceFile);
        onNotify('Voice message recorded — press Send.');
      };
      rec.start();
      voiceRecorderRef.current = rec;
      setRecordingVoice(true);
    } catch {
      onNotify('Microphone permission is needed to record voice messages.');
    }
  };

  const handleSearchUsers = async (q: string) => {
    setSearchQuery(q);
    if (q.trim().length < 2) {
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

  const handleStartConversation = async () => {
    if (selectedUsers.length === 0) return;
    try {
      const res = await api.createConversation({
        participantIds: selectedUsers.map((u) => u.id),
        isGroup: selectedUsers.length > 1,
        title: selectedUsers.length > 1 ? groupTitle.trim() || 'ARATRADERS Group' : undefined,
      });
      await loadConversations();
      setActiveConvId(res.conversation.id);
      setNewChatOpen(false);
      setSelectedUsers([]);
      setGroupTitle('');
      setSearchQuery('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create conversation.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 pb-24 lg:pb-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] overflow-hidden min-h-[78dvh]">
        {/* Left: Conversations & Message Requests */}
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)] flex flex-col">
          <div className="p-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h1 className="text-lg font-extrabold">Messages</h1>
            <button
              type="button"
              onClick={() => setNewChatOpen((v) => !v)}
              className="h-9 px-3 rounded-xl bg-[#fe2c55] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> New Chat
            </button>
          </div>

          {newChatOpen && (
            <div className="p-3 border-b border-[var(--border-subtle)] bg-[var(--surface-2)]/70 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => void handleSearchUsers(e.target.value)}
                  placeholder="Search real users by @username..."
                  className="w-full h-9 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] pl-9 pr-3 text-xs focus:outline-none"
                />
              </div>
              {selectedUsers.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedUsers.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setSelectedUsers((prev) => prev.filter((x) => x.id !== u.id))}
                      className="px-2 py-1 rounded-lg bg-[#fe2c55]/20 text-[#fe2c55] text-xs font-semibold"
                    >
                      @{u.username} ×
                    </button>
                  ))}
                </div>
              )}
              {selectedUsers.length > 1 && (
                <input
                  type="text"
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="Group chat name..."
                  className="w-full h-9 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3 text-xs focus:outline-none"
                />
              )}
              {searchResults.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {searchResults.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        if (!selectedUsers.some((x) => x.id === u.id)) {
                          setSelectedUsers((prev) => [...prev, u]);
                        }
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-lg hover:bg-[var(--surface-1)] text-left text-xs"
                    >
                      <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                      <span className="font-semibold">@{u.username}</span>
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                disabled={selectedUsers.length === 0}
                onClick={() => void handleStartConversation()}
                className="w-full h-9 rounded-xl bg-[#fe2c55] disabled:opacity-40 text-white text-xs font-semibold"
              >
                {selectedUsers.length > 1 ? 'Create Group Chat' : 'Start Conversation'}
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 border-b border-[var(--border-subtle)] text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab('inbox')}
              className={`py-2.5 border-b-2 ${
                tab === 'inbox' ? 'border-[#fe2c55] text-[#fe2c55]' : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              Chats ({conversations.filter((c) => !c.isRequest).length})
            </button>
            <button
              type="button"
              onClick={() => setTab('requests')}
              className={`py-2.5 border-b-2 ${
                tab === 'requests' ? 'border-[#fe2c55] text-[#fe2c55]' : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              Requests ({conversations.filter((c) => c.isRequest).length})
            </button>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {filteredConversations.length === 0 ? (
              <p className="p-6 text-xs text-[var(--text-muted)] text-center">
                {tab === 'requests' ? 'No pending message requests.' : 'No conversations yet. Click "New Chat" to message a creator.'}
              </p>
            ) : (
              filteredConversations.map((c) => {
                const peer = c.participants.find((p) => p.id !== currentUser.id);
                const label = c.isGroup ? c.title : peer?.displayName || 'Chat';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setActiveConvId(c.id)}
                    className={`w-full p-3.5 flex items-center gap-3 text-left transition-colors ${
                      activeConvId === c.id ? 'bg-[var(--surface-2)]' : 'hover:bg-[var(--surface-2)]/50'
                    }`}
                  >
                    <div className="relative shrink-0">
                      {c.isGroup ? (
                        <div className="w-10 h-10 rounded-full bg-[#fe2c55]/20 text-[#fe2c55] flex items-center justify-center">
                          <Users className="w-5 h-5" />
                        </div>
                      ) : (
                        <Avatar src={peer?.avatarUrl} name={label} size="md" />
                      )}
                      {!c.isGroup && peer?.isOnline && (
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--surface-1)] absolute bottom-0 right-0" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold truncate">{label}</p>
                        {c.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#fe2c55] text-white text-[10px] font-bold">
                            {c.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-muted)] truncate">
                        {c.lastMessage
                          ? c.lastMessage.text || `[${c.lastMessage.mediaType}]`
                          : 'Start chatting'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Active Chat Thread */}
        <div className="lg:col-span-8 flex flex-col min-h-[55dvh]">
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
              <MessageCircle className="w-10 h-10 text-[var(--text-muted)]" />
              <p className="text-base font-semibold">Select a conversation</p>
              <p className="text-xs text-[var(--text-muted)]">
                Real-time WebSocket messaging with read receipts, typing indicators, voice notes, and media.
              </p>
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  {activeConv.isGroup ? (
                    <div className="w-9 h-9 rounded-full bg-[#fe2c55]/20 text-[#fe2c55] flex items-center justify-center">
                      <Users className="w-4 h-4" />
                    </div>
                  ) : (
                    <Avatar src={otherParticipant?.avatarUrl} name={otherParticipant?.displayName || 'Chat'} size="sm" />
                  )}
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => otherParticipant && onOpenProfile(otherParticipant.username)}
                      className="text-sm font-bold truncate hover:underline block"
                    >
                      {activeConv.isGroup ? activeConv.title : `@${otherParticipant?.username || 'user'}`}
                    </button>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {typingLabel ||
                        (activeConv.isGroup
                          ? `${activeConv.participants.length} participants`
                          : otherParticipant?.isOnline
                          ? 'Online now'
                          : 'Offline')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void api
                      .reportConversation(activeConv.id, 'Reported from direct messages')
                      .then(() => onNotify('Conversation reported to moderation.'))
                  }
                  className="p-2 rounded-lg text-[var(--text-muted)] hover:text-rose-400"
                  title="Report conversation"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>

              {activeConv.isRequest && (
                <div className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs">
                  <span>Message request — accept to move to your main inbox.</span>
                  <button
                    type="button"
                    onClick={() =>
                      void api.acceptConversation(activeConv.id).then(() => {
                        void loadConversations();
                        setTab('inbox');
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-[#fe2c55] text-white font-semibold"
                  >
                    Accept
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.map((m) => {
                  const mine = m.senderId === currentUser.id;
                  const seenByOthers = m.readByIds.some((id) => id !== currentUser.id);
                  return (
                    <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm space-y-1.5 ${
                          mine
                            ? 'bg-[#fe2c55] text-white'
                            : 'bg-[var(--surface-2)] text-[var(--text-primary)]'
                        }`}
                      >
                        {activeConv.isGroup && !mine && (
                          <p className="text-[10px] font-bold opacity-80">@{m.sender?.username}</p>
                        )}
                        {m.deleted ? (
                          <p className="italic text-xs opacity-70">Message deleted</p>
                        ) : (
                          <>
                            {m.mediaType === 'image' && m.mediaUrl && (
                              <img src={m.mediaUrl} alt="Attachment" className="max-h-60 rounded-xl object-cover" />
                            )}
                            {m.mediaType === 'video' && m.mediaUrl && (
                              <video src={m.mediaUrl} controls className="max-h-60 rounded-xl" />
                            )}
                            {m.mediaType === 'voice' && m.mediaUrl && (
                              <audio src={m.mediaUrl} controls className="max-w-full" />
                            )}
                            {m.text && <p className="break-words whitespace-pre-wrap">{m.text}</p>}
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-1 px-1 text-[10px] text-[var(--text-muted)]">
                        <span>{formatRelativeTime(m.createdAt)}</span>
                        {mine && (seenByOthers ? <CheckCheck className="w-3 h-3 text-sky-400" /> : <Check className="w-3 h-3" />)}
                        {!m.deleted && (
                          <>
                            <button
                              type="button"
                              onClick={() => void api.reactDirectMessage(m.id, '❤️')}
                              className="hover:scale-110"
                            >
                              ❤️
                            </button>
                            {mine && (
                              <button
                                type="button"
                                onClick={() => void api.deleteDirectMessage(m.id)}
                                className="hover:text-rose-400"
                                aria-label="Delete message"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </>
                        )}
                        {m.reactions.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[var(--surface-2)]">
                            {m.reactions.map((r) => r.emoji).join('')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleSend} className="p-3 border-t border-[var(--border-subtle)] space-y-2">
                {attachment && (
                  <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[var(--surface-2)] text-xs">
                    <span className="truncate">Attached: {attachment.name}</span>
                    <button type="button" onClick={() => setAttachment(null)} className="text-rose-400 font-semibold">
                      Remove
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-10 w-10 rounded-xl bg-[var(--surface-2)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    aria-label="Attach image or video"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/mp4,video/webm,audio/*"
                    onChange={(e) => setAttachment(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => void toggleVoiceRecording()}
                    className={`h-10 w-10 rounded-xl flex items-center justify-center ${
                      recordingVoice ? 'bg-rose-600 text-white animate-pulse' : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                    }`}
                    aria-label="Record voice message"
                  >
                    {recordingVoice ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <input
                    type="text"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      wsClient.send({
                        type: 'dm:typing',
                        conversationId: activeConv.id,
                        isTyping: e.target.value.length > 0,
                      });
                    }}
                    placeholder="Write a message..."
                    className="flex-1 h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || (!text.trim() && !attachment)}
                    className="h-10 w-10 rounded-xl bg-[#fe2c55] disabled:opacity-40 text-white flex items-center justify-center"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
