import { useEffect, useState } from 'react';
import {
  AtSign,
  BadgeCheck,
  Bell,
  BellRing,
  CheckCheck,
  ChevronRight,
  Coins,
  Gift,
  Heart,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Radio,
  Repeat2,
  Share2,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import { wsClient } from '../lib/ws';
import type { NotificationItem, PublicUser } from '../types';
import { Avatar } from './Avatar';
import { StoriesBar } from './StoriesBar';

interface InboxViewProps {
  currentUser: PublicUser | null;
  unreadMessages?: number;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onOpenVideoById: (videoId: string) => void;
  onOpenMessages: () => void;
  onReplyToStory: (authorId: string, initialText: string) => void;
  onOpenLive: () => void;
  onUnreadCleared: () => void;
  onNotify: (msg: string) => void;
}

export function InboxView({
  currentUser,
  unreadMessages = 0,
  onRequireAuth,
  onOpenProfile,
  onOpenVideoById,
  onOpenMessages,
  onReplyToStory,
  onOpenLive,
  onUnreadCleared,
  onNotify,
}: InboxViewProps) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [pushStatus, setPushStatus] = useState<string>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  useEffect(() => {
    if (!currentUser) return;
    let active = true;
    setLoading(true);
    api
      .getNotifications()
      .then((res) => {
        if (active) setItems(res.notifications);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const unsub = wsClient.subscribe((ev) => {
      if (ev.type === 'notification:new' && ev.notification) {
        const incoming = ev.notification as NotificationItem;
        if (incoming.id && incoming.actor) {
          setItems((prev) => (prev.some((n) => n.id === incoming.id) ? prev : [incoming, ...prev]));
        }
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [currentUser]);

  const handleMarkAllRead = async () => {
    await api.markNotificationsRead().catch(() => {});
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    onUnreadCleared();
  };

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      onNotify('Browser push notifications are not supported on this device.');
      return;
    }
    const result = await Notification.requestPermission();
    setPushStatus(result);
    onNotify(
      result === 'granted' ? 'Push notifications enabled.' : 'Push permission was not granted.'
    );
  };

  if (!currentUser) {
    return (
      <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] flex items-center justify-center px-6 pb-20">
        <div className="max-w-sm text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-[var(--surface-1)] flex items-center justify-center mx-auto">
            <Bell className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight">Inbox & Messages</h1>
            <p className="text-sm text-[var(--text-muted)]">
              Sign in to view direct messages, 24-hour stories, new followers, likes, comments, and gifts.
            </p>
          </div>
          <button
            type="button"
            onClick={onRequireAuth}
            className="h-11 px-8 rounded-full bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold"
          >
            Log in or Sign up
          </button>
        </div>
      </div>
    );
  }

  const describeNotification = (item: NotificationItem) => {
    if (item.text) return item.text;
    switch (item.type) {
      case 'like':
        return 'liked your video';
      case 'comment':
        return `commented: "${item.commentText || ''}"`;
      case 'reply':
        return `replied: "${item.commentText || ''}"`;
      case 'mention':
        return 'mentioned you';
      case 'follow':
        return 'started following you';
      case 'share':
        return 'shared your video';
      case 'repost':
        return 'reposted your video';
      case 'message':
        return 'sent you a direct message';
      case 'live_invite':
        return 'invited you to a LIVE stream';
      case 'gift':
        return 'sent you a virtual gift';
      case 'earnings':
        return 'updated your creator earnings';
      case 'verification':
        return 'updated your account verification status';
      case 'security':
        return 'security alert on your account';
      default:
        return 'sent an update';
    }
  };

  const getIcon = (type: NotificationItem['type']) => {
    switch (type) {
      case 'like':
        return Heart;
      case 'comment':
      case 'reply':
        return MessageCircle;
      case 'mention':
        return AtSign;
      case 'follow':
        return UserPlus;
      case 'share':
        return Share2;
      case 'repost':
        return Repeat2;
      case 'message':
        return Mail;
      case 'live_invite':
        return Radio;
      case 'gift':
        return Gift;
      case 'earnings':
        return Coins;
      case 'verification':
        return BadgeCheck;
      case 'security':
        return ShieldAlert;
      default:
        return Bell;
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] pb-24 lg:pb-12">
      <div className="max-w-2xl mx-auto">
        {/* Clean Centered TikTok Inbox Header */}
        <header className="sticky top-0 z-20 h-13 px-4 bg-[var(--surface-0)]/95 backdrop-blur-md border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="w-16" />
          <h1 className="text-[16px] font-bold">Inbox</h1>
          <div className="flex items-center justify-end gap-1 w-16">
            {items.some((i) => !i.read) && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                aria-label="Mark all read"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--text-primary)]"
              >
                <CheckCheck className="w-5 h-5" />
              </button>
            )}
          </div>
        </header>

        {/* Stories Row at Top of Inbox (matching TikTok Inbox UX) */}
        <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
          <StoriesBar
            currentUser={currentUser}
            onRequireAuth={onRequireAuth}
            onReplyToAuthor={onReplyToStory}
            onNotify={onNotify}
          />
        </div>

        {/* Direct Messages Quick Entry Row */}
        <button
          type="button"
          onClick={onOpenMessages}
          className="w-full px-4 py-3.5 flex items-center gap-3.5 hover:bg-[var(--surface-1)] border-b border-[var(--border-subtle)] text-left transition-colors"
        >
          <span className="w-12 h-12 rounded-full bg-sky-500 text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-5 h-5" />
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] font-bold text-[var(--text-primary)]">Direct Messages</p>
            <p className="text-xs text-[var(--text-muted)]">
              Private chats, group conversations, voice notes & message requests
            </p>
          </div>
          {unreadMessages > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#fe2c55] text-white text-xs font-bold tabular-nums">
              {unreadMessages > 99 ? '99+' : unreadMessages}
            </span>
          )}
          <ChevronRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
        </button>

        {/* Push Notifications Opt-In Banner */}
        {pushStatus !== 'granted' && pushStatus !== 'unsupported' && (
          <div className="px-4 py-2.5 bg-[var(--surface-1)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-muted)] flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#fe2c55] shrink-0" />
              Turn on push notifications for live alerts & DMs
            </span>
            <button
              type="button"
              onClick={() => void handleEnablePush()}
              className="px-3 h-7 rounded-full bg-[#fe2c55] text-white text-xs font-semibold shrink-0"
            >
              Enable
            </button>
          </div>
        )}

        {/* Activity Feed */}
        {loading ? (
          <div className="py-16 flex items-center justify-center text-[var(--text-muted)]">
            <Loader2 className="w-6 h-6 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <div className="py-20 px-6 text-center space-y-2.5">
            <Bell className="w-9 h-9 text-[var(--text-muted)] opacity-45 mx-auto" />
            <h2 className="text-base font-bold">No activity yet</h2>
            <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto">
              New followers, likes, comments, gifts, and live invitations will show up here in real time.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {items.map((item) => {
              const Icon = getIcon(item.type);
              return (
                <div
                  key={item.id}
                  className={`flex items-center gap-3.5 px-4 py-3.5 transition-colors ${
                    item.read ? 'bg-transparent' : 'bg-[#fe2c55]/[0.05]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile(item.actor.username)}
                    className="shrink-0"
                  >
                    <Avatar src={item.actor.avatarUrl} name={item.actor.displayName} size="md" />
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] text-[var(--text-primary)] leading-snug">
                      <button
                        type="button"
                        onClick={() => onOpenProfile(item.actor.username)}
                        className="font-bold hover:underline"
                      >
                        {item.actor.displayName}
                      </button>{' '}
                      <span className="text-[var(--text-muted)]">{describeNotification(item)}</span>
                    </p>
                    <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)] mt-0.5">
                      <Icon className="w-3.5 h-3.5 text-[#fe2c55]" />
                      <span>{formatRelativeTime(item.createdAt)}</span>
                    </div>
                  </div>
                  {item.videoId && (
                    <button
                      type="button"
                      onClick={() => onOpenVideoById(item.videoId!)}
                      className="w-11 h-14 rounded-lg overflow-hidden bg-black shrink-0 flex items-center justify-center text-[11px] text-white"
                    >
                      {item.videoPosterUrl ? (
                        <img
                          src={item.videoPosterUrl}
                          alt="Video thumbnail"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        'View'
                      )}
                    </button>
                  )}
                  {item.conversationId && !item.videoId && (
                    <button
                      type="button"
                      onClick={onOpenMessages}
                      className="px-3 h-8 rounded-full bg-[var(--surface-1)] text-xs font-semibold shrink-0"
                    >
                      Reply
                    </button>
                  )}
                  {item.roomId && !item.videoId && (
                    <button
                      type="button"
                      onClick={onOpenLive}
                      className="px-3 h-8 rounded-full bg-[#fe2c55] text-xs font-semibold text-white shrink-0"
                    >
                      LIVE
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
