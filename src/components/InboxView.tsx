import { useEffect, useState } from 'react';
import {
  AtSign,
  BadgeCheck,
  Bell,
  BellRing,
  CheckCheck,
  Coins,
  Gift,
  Heart,
  Loader2,
  Mail,
  MessageCircle,
  Radio,
  Repeat2,
  Share2,
  ShieldAlert,
  UserPlus,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { NotificationItem, PublicUser } from '../types';
import { Avatar } from './Avatar';

interface InboxViewProps {
  currentUser: PublicUser | null;
  onRequireAuth: () => void;
  onOpenProfile: (username: string) => void;
  onOpenVideoById: (videoId: string) => void;
  onOpenMessages: () => void;
  onOpenLive: () => void;
  onUnreadCleared: () => void;
  onNotify: (msg: string) => void;
}

export function InboxView({
  currentUser,
  onRequireAuth,
  onOpenProfile,
  onOpenVideoById,
  onOpenMessages,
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
    return () => {
      active = false;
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
    if (result === 'granted') {
      onNotify('Browser push notifications enabled.');
    } else {
      onNotify('Notification permission was not granted.');
    }
  };

  if (!currentUser) {
    return (
      <div className="max-w-xl mx-auto px-6 py-24 text-center space-y-5">
        <div className="w-16 h-16 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center mx-auto text-[var(--text-primary)]">
          <Bell className="w-7 h-7" />
        </div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">
          Activity & Inbox
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Log in to receive real-time notifications for followers, likes, comments, gifts, messages, live invites, and security alerts.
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
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-12 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-[var(--text-primary)] tracking-tight">Inbox</h1>
        <div className="flex items-center gap-2">
          {pushStatus !== 'granted' && pushStatus !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void handleEnablePush()}
              className="min-h-[38px] px-3 rounded-lg bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5"
            >
              <BellRing className="w-3.5 h-3.5 text-[#fe2c55]" />
              Enable push alerts
            </button>
          )}
          {items.some((i) => !i.read) && (
            <button
              type="button"
              onClick={() => void handleMarkAllRead()}
              className="min-h-[38px] px-3 rounded-lg bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5"
            >
              <CheckCheck className="w-4 h-4" />
              Mark all read
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-16 flex items-center justify-center text-[var(--text-muted)]">
          <Loader2 className="w-6 h-6 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <div className="py-20 px-6 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-center space-y-2.5">
          <Bell className="w-9 h-9 text-[var(--text-muted)] opacity-50 mx-auto" />
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            No notifications yet
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            Likes, comments, replies, gifts, messages, live invites, and security alerts will appear here in real time.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] overflow-hidden">
          {items.map((item) => {
            const Icon = getIcon(item.type);
            return (
              <div
                key={item.id}
                className={`flex items-center gap-3.5 p-4 transition-colors ${
                  item.read ? 'bg-transparent' : 'bg-[#fe2c55]/[0.06]'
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
                  <p className="text-sm text-[var(--text-primary)] leading-snug">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(item.actor.username)}
                      className="font-semibold hover:underline"
                    >
                      @{item.actor.username}
                    </button>{' '}
                    <span className="text-[var(--text-muted)]">{describeNotification(item)}</span>
                  </p>
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] mt-1">
                    <Icon className="w-3.5 h-3.5 text-[#fe2c55]" />
                    <span>{formatRelativeTime(item.createdAt)}</span>
                  </div>
                </div>
                {item.videoId && (
                  <button
                    type="button"
                    onClick={() => onOpenVideoById(item.videoId!)}
                    className="w-11 h-14 rounded-lg overflow-hidden bg-black border border-[var(--border-subtle)] shrink-0 flex items-center justify-center text-xs text-white"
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
                    className="px-3 h-8 rounded-lg bg-[var(--surface-2)] text-xs font-semibold text-[var(--text-primary)] shrink-0"
                  >
                    Chat
                  </button>
                )}
                {item.roomId && !item.videoId && (
                  <button
                    type="button"
                    onClick={onOpenLive}
                    className="px-3 h-8 rounded-lg bg-[#fe2c55] text-xs font-semibold text-white shrink-0"
                  >
                    Join LIVE
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
