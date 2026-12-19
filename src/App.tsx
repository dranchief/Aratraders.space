import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Coins,
  Compass,
  Home,
  MessageSquare,
  Moon,
  Plus,
  Radio,
  Search,
  Shield,
  Sun,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import { AccountSettingsModal } from './components/AccountSettingsModal';
import { AdminPanel } from './components/AdminPanel';
import { AuthModal } from './components/AuthModal';
import { Avatar } from './components/Avatar';
import { CommentsDrawer } from './components/CommentsDrawer';
import { CreatorDashboard } from './components/CreatorDashboard';
import { ExploreView } from './components/ExploreView';
import { InboxView } from './components/InboxView';
import { LiveView } from './components/LiveView';
import { MessagesView } from './components/MessagesView';
import { ProfileView } from './components/ProfileView';
import { UploadStudio } from './components/UploadStudio';
import { VideoFeed } from './components/VideoFeed';
import { WalletModal } from './components/WalletModal';
import { api } from './lib/api';
import { signOutFirebase } from './lib/firebase';
import { wsClient } from './lib/ws';
import type { AppView, PublicUser, VideoItem } from './types';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return localStorage.getItem('aratraders_theme') === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [view, setView] = useState<AppView>('foryou');
  const [profileUsername, setProfileUsername] = useState<string | null>(null);
  const [exploreTag, setExploreTag] = useState<string>('');

  const [currentUser, setCurrentUser] = useState<PublicUser | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [announcements, setAnnouncements] = useState<
    Array<{ id: string; title: string; body: string; createdAt: number }>
  >([]);
  const [canShowAdminNav, setCanShowAdminNav] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [remixSource, setRemixSource] = useState<{
    video: VideoItem;
    mode: 'duet' | 'stitch';
  } | null>(null);
  const [pendingMessageTarget, setPendingMessageTarget] = useState<{
    userId: string;
    initialText?: string;
  } | null>(null);

  const [feedVideos, setFeedVideos] = useState<VideoItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [muted, setMuted] = useState(true);
  const [commentsVideo, setCommentsVideo] = useState<VideoItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3400);
  }, []);

  // Apply dark / light theme class on html root
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(theme);
    try {
      localStorage.setItem('aratraders_theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  // Boot session + platform announcements
  useEffect(() => {
    api
      .getMe()
      .then((res) => {
        setCurrentUser(res.user);
        setUnreadCount(res.unreadNotifications || 0);
        setUnreadMessages(res.unreadMessages || 0);
      })
      .catch(() => {});

    api
      .getHealth()
      .then((res) => {
        if (res.announcements) setAnnouncements(res.announcements);
      })
      .catch(() => {});
  }, []);

  // Check if user is staff or if first-run admin bootstrap is still open
  useEffect(() => {
    if (!currentUser) {
      setCanShowAdminNav(false);
      return;
    }
    if (['super_admin', 'admin', 'moderator'].includes(currentUser.role)) {
      setCanShowAdminNav(true);
      return;
    }
    api
      .getAdminBootstrapStatus()
      .then((res) => {
        setCanShowAdminNav(res.canClaimBootstrap || !res.hasSuperAdmin);
      })
      .catch(() => setCanShowAdminNav(false));
  }, [currentUser]);

  // Real-time WebSocket connection & event handlers
  useEffect(() => {
    if (!currentUser) {
      wsClient.disconnect();
      return;
    }
    wsClient.connect();
    const unsub = wsClient.subscribe((ev) => {
      if (ev.type === 'notification:new') {
        setUnreadCount((c) => c + 1);
        const text =
          typeof ev.text === 'string' && ev.text
            ? ev.text
            : 'You have a new notification on Aratraders.';
        showToast(text);
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted' &&
          document.hidden
        ) {
          try {
            new Notification('ARATRADERS', { body: text });
          } catch {
            // ignore notification errors in sandboxed frames
          }
        }
      } else if (ev.type === 'dm:message') {
        setUnreadMessages((c) => c + 1);
      } else if (ev.type === 'wallet:updated') {
        setCurrentUser((prev) =>
          prev
            ? {
                ...prev,
                coinBalance:
                  typeof ev.coinBalance === 'number' ? ev.coinBalance : prev.coinBalance,
                creatorEarningsCoins:
                  typeof ev.creatorEarningsCoins === 'number'
                    ? ev.creatorEarningsCoins
                    : prev.creatorEarningsCoins,
              }
            : prev
        );
      }
    });
    return () => {
      unsub();
    };
  }, [currentUser?.id, showToast]);

  const refreshFeed = useCallback(async (tab: 'foryou' | 'following') => {
    setFeedLoading(true);
    try {
      const params = new URLSearchParams(window.location.search);
      const sharedId = params.get('v');
      const res = await api.getVideos({ tab });
      let list = res.videos;
      if (sharedId && tab === 'foryou') {
        const idx = list.findIndex((v) => v.id === sharedId);
        if (idx > 0) {
          const [target] = list.splice(idx, 1);
          list = [target, ...list];
        } else if (idx < 0) {
          try {
            const single = await api.getVideoById(sharedId);
            if (single.video) list = [single.video, ...list];
          } catch {
            // ignore
          }
        }
      }
      setFeedVideos(list);
    } catch {
      setFeedVideos([]);
    } finally {
      setFeedLoading(false);
    }
  }, []);

  useEffect(() => {
    if (view === 'foryou' || view === 'following') {
      void refreshFeed(view);
    }
  }, [view, currentUser?.id, refreshFeed]);

  const handleVideoUpdated = useCallback((videoId: string, patch: Partial<VideoItem>) => {
    setFeedVideos((prev) => prev.map((v) => (v.id === videoId ? { ...v, ...patch } : v)));
    setCommentsVideo((prev) => (prev && prev.id === videoId ? { ...prev, ...patch } : prev));
  }, []);

  const handleAuthorFollowChanged = useCallback(
    (authorId: string, isFollowing: boolean, followersCount: number) => {
      setFeedVideos((prev) =>
        prev.map((v) =>
          v.author.id === authorId
            ? { ...v, author: { ...v.author, isFollowing, followersCount } }
            : v
        )
      );
    },
    []
  );

  const handleVideoDeleted = useCallback((videoId: string) => {
    setFeedVideos((prev) => prev.filter((v) => v.id !== videoId));
    setCommentsVideo((prev) => (prev && prev.id === videoId ? null : prev));
  }, []);

  const handleAuthorHidden = useCallback((authorId: string) => {
    setFeedVideos((prev) => prev.filter((v) => v.author.id !== authorId));
  }, []);

  const handleAiReorder = useCallback((rankedIds: string[]) => {
    setFeedVideos((prev) => {
      const byId = new Map(prev.map((v) => [v.id, v]));
      const ordered: VideoItem[] = [];
      for (const id of rankedIds) {
        const found = byId.get(id);
        if (found) {
          ordered.push(found);
          byId.delete(id);
        }
      }
      return [...ordered, ...Array.from(byId.values())];
    });
  }, []);

  const openProfile = (username: string) => {
    setProfileUsername(username);
    setView('profile');
  };

  const openVideoInFeed = (target: VideoItem, sourceList: VideoItem[]) => {
    const rest = sourceList.filter((v) => v.id !== target.id);
    setFeedVideos([target, ...rest]);
    setView('foryou');
  };

  const openVideoById = async (videoId: string) => {
    try {
      const res = await api.getVideoById(videoId);
      if (res.video) {
        setFeedVideos((prev) => [res.video, ...prev.filter((v) => v.id !== res.video.id)]);
        setView('foryou');
      }
    } catch {
      showToast('Video is no longer available.');
    }
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    await signOutFirebase().catch(() => {});
    wsClient.disconnect();
    setCurrentUser(null);
    setUnreadCount(0);
    setUnreadMessages(0);
    setProfileUsername(null);
    setSettingsOpen(false);
    setView('foryou');
    showToast('Signed out.');
  };

  const isFeedView = view === 'foryou' || view === 'following';

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: typeof Home;
    badge?: number;
  }> = [
    { id: 'foryou', label: 'For You', icon: Home },
    { id: 'following', label: 'Following', icon: Users },
    { id: 'live', label: 'LIVE', icon: Radio },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'upload', label: 'Create', icon: Upload },
    { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessages },
    { id: 'inbox', label: 'Inbox', icon: Bell, badge: unreadCount },
    { id: 'creator', label: 'Creator Studio', icon: BarChart3 },
    ...(canShowAdminNav ? [{ id: 'admin' as AppView, label: 'Admin Panel', icon: Shield }] : []),
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-0)] text-[var(--text-primary)] flex">
      {/* Desktop Left Navigation Sidebar (244px) */}
      <aside className="hidden lg:flex flex-col w-[244px] fixed inset-y-0 left-0 z-30 bg-[var(--surface-0)] border-r border-[var(--border-subtle)] px-3 py-4 justify-between overflow-y-auto no-scrollbar">
        <div className="space-y-4">
          <div className="flex items-center justify-between px-2">
            <button
              type="button"
              onClick={() => setView('foryou')}
              className="text-left text-lg font-extrabold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0 flex items-center gap-2"
            >
              <span className="w-7 h-7 rounded-lg bg-[#fe2c55] text-white inline-flex items-center justify-center text-sm font-extrabold">
                A
              </span>
              <span>ARATRADERS</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label="Toggle dark or light theme"
              className="w-8 h-8 rounded-lg bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          <nav className="space-y-0.5" aria-label="Primary navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                view === item.id &&
                (item.id !== 'profile' || !profileUsername || profileUsername === currentUser?.username);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'profile') {
                      setProfileUsername(currentUser?.username || null);
                    }
                    if (item.id === 'messages') setUnreadMessages(0);
                    setView(item.id);
                  }}
                  className={`w-full min-h-[42px] px-3 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--surface-2)] text-[#fe2c55]'
                      : 'text-[var(--text-muted)] hover:bg-[var(--surface-1)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#fe2c55] text-white text-[10px] font-bold tabular-nums">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 px-1 pt-4">
          <button
            type="button"
            onClick={() => setWalletOpen(true)}
            className="w-full h-10 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 flex items-center justify-between text-xs font-semibold text-amber-400 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Coins className="w-4 h-4" />
              Coins & Gifts
            </span>
            <span className="tabular-nums font-bold">{currentUser?.coinBalance ?? 0}</span>
          </button>

          {currentUser ? (
            <button
              type="button"
              onClick={() => openProfile(currentUser.username)}
              className="w-full p-2.5 rounded-xl bg-[var(--surface-1)] hover:bg-[var(--surface-2)] border border-[var(--border-subtle)] flex items-center gap-2.5 text-left transition-colors"
            >
              <Avatar src={currentUser.avatarUrl} name={currentUser.displayName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {currentUser.displayName}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  @{currentUser.username}
                </p>
              </div>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full h-11 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] text-white text-sm font-semibold transition-colors"
            >
              Log in
            </button>
          )}
          <p className="text-[11px] text-[var(--text-muted)] opacity-70 px-1">aratraders.space</p>
        </div>
      </aside>

      {/* Mobile Compact Top Header */}
      <header className="lg:hidden fixed top-0 inset-x-0 z-30 h-12 px-3 bg-[var(--surface-0)]/90 backdrop-blur-md border-b border-[var(--border-subtle)] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setView('live')}
            className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
              view === 'live'
                ? 'bg-[#fe2c55] text-white'
                : 'bg-[var(--surface-1)] text-[#fe2c55] border border-[var(--border-subtle)]'
            }`}
          >
            <Radio className="w-3 h-3" /> LIVE
          </button>
          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            aria-label="Toggle theme"
            className="w-8 h-8 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setView('following')}
            className={`text-xs font-bold transition-colors ${
              view === 'following'
                ? 'text-[var(--text-primary)] border-b-2 border-[#fe2c55] pb-0.5'
                : 'text-[var(--text-muted)]'
            }`}
          >
            Following
          </button>
          <button
            type="button"
            onClick={() => setView('foryou')}
            className={`text-xs font-bold transition-colors ${
              view === 'foryou'
                ? 'text-[var(--text-primary)] border-b-2 border-[#fe2c55] pb-0.5'
                : 'text-[var(--text-muted)]'
            }`}
          >
            For You
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setWalletOpen(true)}
            aria-label="Wallet"
            className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-400 flex items-center justify-center"
          >
            <Coins className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setView('explore')}
            aria-label="Search"
            className="w-8 h-8 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-primary)]"
          >
            <Search className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Stage */}
      <main className="flex-1 lg:pl-[244px] min-w-0 pt-12 lg:pt-0">
        {isFeedView && (
          <div className="-mt-12 lg:mt-0">
            <VideoFeed
              videos={feedVideos}
              loading={feedLoading}
              feedMode={view}
              currentUser={currentUser}
              muted={muted}
              announcements={announcements}
              onToggleMute={() => setMuted((prev) => !prev)}
              onRequireAuth={() => setAuthModalOpen(true)}
              onOpenComments={(v) => setCommentsVideo(v)}
              onOpenProfile={openProfile}
              onSelectHashtag={(tag) => {
                setExploreTag(tag);
                setView('explore');
              }}
              onStartUpload={() => {
                if (!currentUser) setAuthModalOpen(true);
                else setView('upload');
              }}
              onStartRemix={(video, mode) => {
                if (!currentUser) {
                  setAuthModalOpen(true);
                  return;
                }
                setRemixSource({ video, mode });
                setView('upload');
              }}
              onReplyToStory={(authorId, initialText) => {
                setPendingMessageTarget({ userId: authorId, initialText });
                setView('messages');
              }}
              onOpenWallet={() => setWalletOpen(true)}
              onAiReorder={handleAiReorder}
              onVideoUpdated={handleVideoUpdated}
              onAuthorFollowChanged={handleAuthorFollowChanged}
              onVideoDeleted={handleVideoDeleted}
              onAuthorHidden={handleAuthorHidden}
              onUserCoinsUpdated={(coinBalance) =>
                setCurrentUser((prev) => (prev ? { ...prev, coinBalance } : prev))
              }
              onNotify={showToast}
            />
          </div>
        )}

        {view === 'live' && (
          <LiveView
            currentUser={currentUser}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenWallet={() => setWalletOpen(true)}
            onOpenProfile={openProfile}
            onUserUpdated={(patch) =>
              setCurrentUser((prev) => (prev ? { ...prev, ...patch } : prev))
            }
            onNotify={showToast}
          />
        )}

        {view === 'explore' && (
          <ExploreView
            initialTag={exploreTag}
            onSelectVideo={openVideoInFeed}
            onOpenProfile={openProfile}
            onStartUpload={() => {
              if (!currentUser) setAuthModalOpen(true);
              else setView('upload');
            }}
          />
        )}

        {view === 'upload' && (
          <UploadStudio
            currentUser={currentUser}
            remixSource={remixSource}
            onClearRemixSource={() => setRemixSource(null)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onUploaded={(newVideo) => {
              setRemixSource(null);
              if (newVideo.status === 'published') {
                setFeedVideos((prev) => [newVideo, ...prev]);
                setView('foryou');
                showToast('Your video is now live.');
              } else {
                setProfileUsername(currentUser?.username || null);
                setView('profile');
                showToast(
                  newVideo.status === 'scheduled' ? 'Video scheduled.' : 'Saved to drafts.'
                );
              }
            }}
            onNotify={showToast}
          />
        )}

        {view === 'messages' && (
          <MessagesView
            currentUser={currentUser}
            pendingTarget={pendingMessageTarget}
            onConsumedPendingTarget={() => setPendingMessageTarget(null)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenProfile={openProfile}
            onNotify={showToast}
          />
        )}

        {view === 'inbox' && (
          <InboxView
            currentUser={currentUser}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenProfile={openProfile}
            onOpenVideoById={(id) => void openVideoById(id)}
            onOpenMessages={() => setView('messages')}
            onOpenLive={() => setView('live')}
            onUnreadCleared={() => setUnreadCount(0)}
            onNotify={showToast}
          />
        )}

        {view === 'creator' && (
          <CreatorDashboard
            currentUser={currentUser}
            onRequireAuth={() => setAuthModalOpen(true)}
            onCurrentUserUpdated={(u) => setCurrentUser(u)}
            onOpenVideo={openVideoInFeed}
            onNotify={showToast}
          />
        )}

        {view === 'admin' && (
          <AdminPanel
            currentUser={currentUser}
            onRequireAuth={() => setAuthModalOpen(true)}
            onCurrentUserUpdated={(u) => setCurrentUser(u)}
            onNotify={showToast}
          />
        )}

        {view === 'profile' && (
          <div className="space-y-4">
            {/* Mobile quick links to Creator Studio & Admin when viewing own profile */}
            {currentUser && (!profileUsername || profileUsername === currentUser.username) && (
              <div className="lg:hidden max-w-5xl mx-auto px-4 pt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView('creator')}
                  className="flex-1 h-9 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5"
                >
                  <BarChart3 className="w-3.5 h-3.5 text-[#fe2c55]" /> Creator Studio
                </button>
                {canShowAdminNav && (
                  <button
                    type="button"
                    onClick={() => setView('admin')}
                    className="flex-1 h-9 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center justify-center gap-1.5"
                  >
                    <Shield className="w-3.5 h-3.5 text-[#fe2c55]" /> Admin Panel
                  </button>
                )}
              </div>
            )}
            <ProfileView
              username={profileUsername}
              currentUser={currentUser}
              onRequireAuth={() => setAuthModalOpen(true)}
              onSelectVideo={openVideoInFeed}
              onStartUpload={() => setView('upload')}
              onMessageUser={(userId) => {
                setPendingMessageTarget({ userId });
                setView('messages');
              }}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenWallet={() => setWalletOpen(true)}
              onCurrentUserUpdated={(u) => setCurrentUser(u)}
              onLogout={() => void handleLogout()}
              onNotify={showToast}
            />
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--surface-0)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-14">
          <button
            type="button"
            onClick={() => setView('foryou')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              isFeedView ? 'text-[#fe2c55]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[10px] font-medium">Home</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setUnreadMessages(0);
              setView('messages');
            }}
            className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              view === 'messages' ? 'text-[#fe2c55]' : 'text-[var(--text-muted)]'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            <span className="text-[10px] font-medium">Chat</span>
            {unreadMessages > 0 && (
              <span className="absolute top-1.5 right-4 text-[10px] font-bold text-[#fe2c55] tabular-nums">
                {unreadMessages > 9 ? '9+' : unreadMessages}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setView('upload')}
            aria-label="Create video"
            className="min-h-[44px] flex items-center justify-center"
          >
            <span className="w-11 h-8 rounded-lg bg-[#fe2c55] text-white flex items-center justify-center shadow-sm active:scale-95 transition-transform">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => setView('inbox')}
            className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              view === 'inbox' ? 'text-[#fe2c55]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Bell className="w-5 h-5" />
            <span className="text-[10px] font-medium">Inbox</span>
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-4 text-[10px] font-bold text-[#fe2c55] tabular-nums">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setProfileUsername(currentUser?.username || null);
              setView('profile');
            }}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              view === 'profile' ? 'text-[#fe2c55]' : 'text-[var(--text-muted)]'
            }`}
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] font-medium">Profile</span>
          </button>
        </div>
      </nav>

      {/* Modals & Drawers */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(user) => {
          setCurrentUser(user);
          showToast(`Welcome, @${user.username}!`);
        }}
      />

      <WalletModal
        open={walletOpen}
        currentUser={currentUser}
        onClose={() => setWalletOpen(false)}
        onRequireAuth={() => {
          setWalletOpen(false);
          setAuthModalOpen(true);
        }}
        onNotify={showToast}
      />

      {currentUser && (
        <AccountSettingsModal
          open={settingsOpen}
          currentUser={currentUser}
          onClose={() => setSettingsOpen(false)}
          onUserUpdated={(u) => setCurrentUser(u)}
          onAccountDeleted={() => void handleLogout()}
          onNotify={showToast}
        />
      )}

      <CommentsDrawer
        video={commentsVideo}
        currentUser={currentUser}
        onClose={() => setCommentsVideo(null)}
        onRequireAuth={() => setAuthModalOpen(true)}
        onOpenProfile={openProfile}
        onCommentsCountChange={(videoId, commentsCount) =>
          handleVideoUpdated(videoId, { commentsCount })
        }
      />

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed top-14 lg:top-5 right-4 z-50 max-w-xs bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-sm px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3">
          <span className="flex-1">{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
