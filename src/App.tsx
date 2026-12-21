import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Coins,
  Compass,
  Home,
  LayoutGrid,
  MessageSquare,
  Moon,
  Plus,
  Radio,
  Search,
  Settings,
  Shield,
  Sun,
  Upload,
  User,
  Users,
  Users2,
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
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstall';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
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
      return localStorage.getItem('aratraders_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [dataSaver, setDataSaver] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aratraders_data_saver') === '1';
    } catch {
      return false;
    }
  });

  const [view, setView] = useState<AppView>('foryou');
  const [prevView, setPrevView] = useState<AppView>('foryou');
  const [profileUsername, setProfileUsername] = useState<string | null>(null);
  const [exploreTag, setExploreTag] = useState<string>('');
  const [searchPrefill, setSearchPrefill] = useState<string>('');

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
  const [liveRoomActive, setLiveRoomActive] = useState(false);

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
  const [feedCursor, setFeedCursor] = useState<string | null>(null);
  const [feedHasMore, setFeedHasMore] = useState(false);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const [maxVideoDurationSec, setMaxVideoDurationSec] = useState<number>(600);
  const [muted, setMuted] = useState(true);
  const [commentsVideo, setCommentsVideo] = useState<VideoItem | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3400);
  }, []);

  const syncUrlPath = useCallback((nextPath: string) => {
    try {
      if (window.location.pathname !== nextPath || window.location.search) {
        window.history.replaceState(null, '', nextPath);
      }
    } catch {
      // ignore history errors in sandboxed frames
    }
  }, []);

  const navigateTo = useCallback(
    (next: AppView) => {
      setPrevView(view);
      setView(next);
      if (next === 'foryou' || next === 'following' || next === 'friends') {
        syncUrlPath('/');
      }
    },
    [view, syncUrlPath]
  );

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

  // Persist data saver setting
  useEffect(() => {
    try {
      localStorage.setItem('aratraders_data_saver', dataSaver ? '1' : '0');
    } catch {
      // ignore storage failure
    }
  }, [dataSaver]);

  // Parse permanent shareable URLs (/v/:id, /@:username, ?v=, ?u=) on boot & popstate
  const resolveUrlTarget = useCallback(() => {
    const pathname = window.location.pathname || '/';
    const params = new URLSearchParams(window.location.search);

    const profilePathMatch = pathname.match(/^\/@([a-z0-9._-]+)\/?$/i);
    const sharedUser = profilePathMatch ? profilePathMatch[1] : params.get('u');
    if (sharedUser) {
      setProfileUsername(sharedUser.replace(/^@/, ''));
      setView('profile');
      return { videoId: null as string | null, username: sharedUser.replace(/^@/, '') };
    }

    const videoPathMatch = pathname.match(/^\/v\/([a-z0-9_-]+)\/?$/i);
    const sharedVideoId = videoPathMatch ? videoPathMatch[1] : params.get('v');
    return { videoId: sharedVideoId || null, username: null as string | null };
  }, []);

  useEffect(() => {
    resolveUrlTarget();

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
        if (typeof res.maxVideoDurationSec === 'number' && res.maxVideoDurationSec >= 15) {
          setMaxVideoDurationSec(res.maxVideoDurationSec);
        }
      })
      .catch(() => {});

    const onPopState = () => {
      const target = resolveUrlTarget();
      if (target.videoId) {
        setView('foryou');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [resolveUrlTarget]);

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

  // Real-time WebSocket connection & global event handlers (active for all visitors so LIVE & global feed stay instant)
  useEffect(() => {
    wsClient.connect();
    if (currentUser) {
      import('./lib/api').then(({ getInMemoryAuthToken }) => {
        const tok = getInMemoryAuthToken();
        if (tok) wsClient.authenticate(tok);
      });
    } else {
      wsClient.authenticate(null);
    }

    const unsub = wsClient.subscribe((ev) => {
      if (ev.type === 'notification:new' && currentUser) {
        setUnreadCount((c) => c + 1);
        const ntfObj = ev.notification as { text?: string; type?: string; actor?: { username?: string; displayName?: string } } | undefined;
        const actorLabel = ntfObj?.actor?.displayName || (ntfObj?.actor?.username ? `@${ntfObj.actor.username}` : 'Someone');
        const fallbackFromType =
          ntfObj?.type === 'follow'
            ? `${actorLabel} started following you`
            : ntfObj?.type === 'gift'
            ? `${actorLabel} sent you a gift`
            : ntfObj?.text
            ? `${actorLabel} ${ntfObj.text}`
            : 'You have a new notification on ARATRADERS.';
        const text = typeof ev.text === 'string' && ev.text ? ev.text : fallbackFromType;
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
      } else if (ev.type === 'dm:message' && currentUser) {
        setUnreadMessages((c) => c + 1);
      } else if (ev.type === 'wallet:updated' && currentUser) {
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
      } else if (ev.type === 'feed:new_video' && typeof ev.videoId === 'string') {
        const vidId = ev.videoId;
        api
          .getVideoById(vidId)
          .then((res) => {
            if (!res.video || res.video.visibility !== 'public') return;
            setFeedVideos((prev) => {
              if (prev.some((v) => v.id === res.video.id)) return prev;
              return [res.video, ...prev];
            });
          })
          .catch(() => {});
      }
    });
    return () => {
      unsub();
    };
  }, [currentUser?.id, showToast]);

  const refreshFeed = useCallback(async (tab: 'foryou' | 'following') => {
    setFeedLoading(true);
    try {
      const videoPathMatch = window.location.pathname.match(/^\/v\/([a-z0-9_-]+)\/?$/i);
      const params = new URLSearchParams(window.location.search);
      const sharedId = videoPathMatch ? videoPathMatch[1] : params.get('v');
      const res = await api.getVideos({ tab, limit: 24 });
      let list = res.videos;
      setFeedCursor(res.nextCursor || null);
      setFeedHasMore(Boolean(res.hasMore));
      if (sharedId && tab === 'foryou') {
        const idx = list.findIndex((v) => v.id === sharedId);
        if (idx > 0) {
          const [target] = list.splice(idx, 1);
          list = [target, ...list];
        } else if (idx < 0) {
          try {
            const [single, related] = await Promise.all([
              api.getVideoById(sharedId),
              api.getRelatedVideos(sharedId).catch(() => ({ ok: true as const, videos: [] })),
            ]);
            if (single.video) {
              const seen = new Set([single.video.id]);
              const merged = [single.video];
              for (const rv of [...related.videos, ...list]) {
                if (!seen.has(rv.id)) {
                  seen.add(rv.id);
                  merged.push(rv);
                }
              }
              list = merged;
            }
          } catch {
            // video may be private or removed
          }
        }
      }
      setFeedVideos(list);
    } catch {
      setFeedVideos([]);
      setFeedCursor(null);
      setFeedHasMore(false);
    } finally {
      setFeedLoading(false);
    }
  }, []);

  const loadMoreFeed = useCallback(async () => {
    if (feedLoadingMore || !feedHasMore || !feedCursor) return;
    const tab = view === 'following' || view === 'friends' ? 'following' : 'foryou';
    setFeedLoadingMore(true);
    try {
      const res = await api.getVideos({ tab, cursor: feedCursor, limit: 24 });
      setFeedVideos((prev) => {
        const seen = new Set(prev.map((v) => v.id));
        return [...prev, ...res.videos.filter((v) => !seen.has(v.id))];
      });
      setFeedCursor(res.nextCursor || null);
      setFeedHasMore(Boolean(res.hasMore));
    } catch {
      // ignore transient pagination failure
    } finally {
      setFeedLoadingMore(false);
    }
  }, [feedLoadingMore, feedHasMore, feedCursor, view]);

  useEffect(() => {
    if (view === 'foryou') {
      void refreshFeed('foryou');
    } else if (view === 'following' || view === 'friends') {
      void refreshFeed('following');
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
    syncUrlPath(`/@${encodeURIComponent(username)}`);
    navigateTo('profile');
  };

  const openSearch = (prefill = '') => {
    setSearchPrefill(prefill);
    navigateTo('search');
  };

  const openVideoInFeed = (target: VideoItem, sourceList: VideoItem[]) => {
    const rest = sourceList.filter((v) => v.id !== target.id);
    setFeedVideos([target, ...rest]);
    syncUrlPath(`/v/${encodeURIComponent(target.id)}`);
    setView('foryou');
  };

  const openVideoById = async (videoId: string) => {
    try {
      const [res, related] = await Promise.all([
        api.getVideoById(videoId),
        api.getRelatedVideos(videoId).catch(() => ({ ok: true as const, videos: [] })),
      ]);
      if (res.video) {
        setFeedVideos((prev) => {
          const seen = new Set([res.video.id]);
          const merged = [res.video];
          for (const rv of [...related.videos, ...prev]) {
            if (!seen.has(rv.id)) {
              seen.add(rv.id);
              merged.push(rv);
            }
          }
          return merged;
        });
        syncUrlPath(`/v/${encodeURIComponent(res.video.id)}`);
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

  const isFeedView = view === 'foryou' || view === 'following' || view === 'friends';
  const hideMobileBottomBar =
    view === 'upload' || view === 'search' || view === 'settings' || liveRoomActive;
  const isDarkBottomBar = isFeedView || view === 'live';
  const totalInboxUnread = unreadCount + unreadMessages;

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: typeof Home;
    badge?: number;
  }> = [
    { id: 'foryou', label: 'For You', icon: Home },
    { id: 'following', label: 'Following', icon: Users },
    { id: 'friends', label: 'Friends', icon: Users2 },
    { id: 'explore', label: 'Explore', icon: Compass },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'live', label: 'LIVE', icon: Radio },
    { id: 'upload', label: 'Create', icon: Upload },
    { id: 'messages', label: 'Messages', icon: MessageSquare, badge: unreadMessages },
    { id: 'inbox', label: 'Inbox', icon: Bell, badge: unreadCount },
    { id: 'creator', label: 'Creator Studio', icon: BarChart3 },
    ...(canShowAdminNav ? [{ id: 'admin' as AppView, label: 'Admin Panel', icon: Shield }] : []),
    { id: 'profile', label: 'Me', icon: User },
    { id: 'settings', label: 'Settings', icon: Settings },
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
                    if (item.id === 'search') setSearchPrefill('');
                    navigateTo(item.id);
                  }}
                  className={`w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors whitespace-nowrap ${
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
          <PWAInstallButton variant="sidebar" onNotify={showToast} />
          <button
            type="button"
            onClick={() => setWalletOpen(true)}
            className="w-full h-10 px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 flex items-center justify-between text-xs font-semibold text-amber-500 dark:text-amber-400 transition-colors"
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

      {/* Main Content Stage — edge-to-edge on mobile, sidebar-offset on desktop */}
      <main className="flex-1 lg:pl-[244px] min-w-0">
        {isFeedView && (
          <VideoFeed
            videos={feedVideos}
            loading={feedLoading}
            hasMore={feedHasMore}
            loadingMore={feedLoadingMore}
            onLoadMore={() => void loadMoreFeed()}
            feedMode={view}
            currentUser={currentUser}
            muted={muted}
            dataSaver={dataSaver}
            announcements={announcements}
            onSwitchFeedMode={(mode) => setView(mode)}
            onOpenLive={() => navigateTo('live')}
            onOpenSearch={() => openSearch('')}
            onToggleMute={() => setMuted((prev) => !prev)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenComments={(v) => setCommentsVideo(v)}
            onOpenProfile={openProfile}
            onSelectHashtag={(tag) => openSearch(`#${tag}`)}
            onStartUpload={() => {
              if (!currentUser) setAuthModalOpen(true);
              else navigateTo('upload');
            }}
            onStartRemix={(video, mode) => {
              if (!currentUser) {
                setAuthModalOpen(true);
                return;
              }
              setRemixSource({ video, mode });
              navigateTo('upload');
            }}
            onReplyToStory={(authorId, initialText) => {
              setPendingMessageTarget({ userId: authorId, initialText });
              navigateTo('messages');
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
            onActiveRoomChange={setLiveRoomActive}
            onNotify={showToast}
          />
        )}

        {view === 'explore' && (
          <ExploreView
            initialTag={exploreTag}
            onSelectVideo={openVideoInFeed}
            onOpenProfile={openProfile}
            onOpenSearch={(prefill) => {
              setExploreTag('');
              openSearch(prefill || '');
            }}
            onStartUpload={() => {
              if (!currentUser) setAuthModalOpen(true);
              else navigateTo('upload');
            }}
          />
        )}

        {view === 'search' && (
          <SearchView
            initialQuery={searchPrefill}
            onBack={() => setView(prevView === 'search' ? 'foryou' : prevView)}
            onSelectVideo={openVideoInFeed}
            onOpenProfile={openProfile}
          />
        )}

        {view === 'upload' && (
          <UploadStudio
            currentUser={currentUser}
            maxDurationSec={maxVideoDurationSec}
            remixSource={remixSource}
            onClearRemixSource={() => setRemixSource(null)}
            onClose={() => setView(prevView === 'upload' ? 'foryou' : prevView)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onUploaded={(newVideo) => {
              setRemixSource(null);
              if (newVideo.status === 'published') {
                setFeedVideos((prev) => [newVideo, ...prev.filter((v) => v.id !== newVideo.id)]);
                syncUrlPath(`/v/${encodeURIComponent(newVideo.id)}`);
                setView('foryou');
                showToast('Your video is now live worldwide.');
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
            unreadMessages={unreadMessages}
            onRequireAuth={() => setAuthModalOpen(true)}
            onOpenProfile={openProfile}
            onOpenVideoById={(id) => void openVideoById(id)}
            onOpenMessages={() => {
              setUnreadMessages(0);
              navigateTo('messages');
            }}
            onReplyToStory={(authorId, initialText) => {
              setPendingMessageTarget({ userId: authorId, initialText });
              navigateTo('messages');
            }}
            onOpenLive={() => navigateTo('live')}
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
          <ProfileView
            username={profileUsername}
            currentUser={currentUser}
            canShowAdmin={canShowAdminNav}
            onBack={() => setView(prevView === 'profile' ? 'foryou' : prevView)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onSelectVideo={openVideoInFeed}
            onStartUpload={() => {
              if (!currentUser) setAuthModalOpen(true);
              else navigateTo('upload');
            }}
            onOpenExplore={() => navigateTo('explore')}
            onOpenCreatorStudio={() => navigateTo('creator')}
            onOpenAdmin={() => navigateTo('admin')}
            onOpenSettingsPage={() => navigateTo('settings')}
            onMessageUser={(userId) => {
              setPendingMessageTarget({ userId });
              navigateTo('messages');
            }}
            onOpenWallet={() => setWalletOpen(true)}
            onCurrentUserUpdated={(u) => setCurrentUser(u)}
            onNotify={showToast}
          />
        )}

        {view === 'settings' && (
          <SettingsView
            currentUser={currentUser}
            theme={theme}
            dataSaver={dataSaver}
            canShowAdmin={canShowAdminNav}
            onBack={() => setView(prevView === 'settings' ? 'profile' : prevView)}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onToggleDataSaver={() => {
              setDataSaver((prev) => {
                const next = !prev;
                showToast(next ? 'Data Saver enabled.' : 'Data Saver disabled.');
                return next;
              });
            }}
            onOpenAccountSecurity={() => {
              if (!currentUser) setAuthModalOpen(true);
              else setSettingsOpen(true);
            }}
            onOpenWallet={() => setWalletOpen(true)}
            onOpenCreatorStudio={() => navigateTo('creator')}
            onOpenAdmin={() => navigateTo('admin')}
            onSwitchAccount={() => setAuthModalOpen(true)}
            onLogout={() => void handleLogout()}
            onCurrentUserUpdated={(u) => setCurrentUser(u)}
            onRefreshFeed={() => void refreshFeed('foryou')}
            onNotify={showToast}
          />
        )}
      </main>

      <OfflineIndicator />

      {/* Authentic 5-Tab TikTok Mobile Bottom Bar: Home | Explore | + | Inbox | Me */}
      {!hideMobileBottomBar && (
        <nav
          aria-label="Mobile navigation"
          className={`lg:hidden fixed bottom-0 inset-x-0 z-40 pb-safe transition-colors ${
            isDarkBottomBar
              ? 'bg-black text-white border-t border-white/10'
              : 'bg-[var(--surface-0)] text-[var(--text-primary)] border-t border-[var(--border-subtle)]'
          }`}
        >
          <div className="grid grid-cols-5 items-center h-14">
            <button
              type="button"
              onClick={() => setView('foryou')}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
                isFeedView
                  ? isDarkBottomBar
                    ? 'text-white'
                    : 'text-[var(--text-primary)]'
                  : isDarkBottomBar
                    ? 'text-white/55'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              <Home className={`w-5 h-5 ${isFeedView ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
              <span className={`text-[10px] ${isFeedView ? 'font-bold' : 'font-medium'}`}>Home</span>
            </button>

            <button
              type="button"
              onClick={() => setView('explore')}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
                view === 'explore'
                  ? isDarkBottomBar
                    ? 'text-white'
                    : 'text-[var(--text-primary)]'
                  : isDarkBottomBar
                    ? 'text-white/55'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              <LayoutGrid
                className={`w-5 h-5 ${view === 'explore' ? 'stroke-[2.4]' : 'stroke-[1.9]'}`}
              />
              <span className={`text-[10px] ${view === 'explore' ? 'font-bold' : 'font-medium'}`}>
                Explore
              </span>
            </button>

            <button
              type="button"
              onClick={() => navigateTo('upload')}
              aria-label="Create video"
              className="min-h-[44px] flex items-center justify-center"
            >
              <span
                className={`tiktok-plus-btn w-10 h-7 flex items-center justify-center active:scale-95 transition-transform ${
                  isDarkBottomBar
                    ? 'bg-white text-black'
                    : 'bg-black text-white dark:bg-white dark:text-black'
                }`}
              >
                <Plus className="w-5 h-5 stroke-[2.8]" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setView('inbox')}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
                view === 'inbox' || view === 'messages'
                  ? isDarkBottomBar
                    ? 'text-white'
                    : 'text-[var(--text-primary)]'
                  : isDarkBottomBar
                    ? 'text-white/55'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center">
                <MessageSquare
                  className={`w-5 h-5 ${
                    view === 'inbox' || view === 'messages' ? 'stroke-[2.4]' : 'stroke-[1.9]'
                  }`}
                />
                {totalInboxUnread > 0 && (
                  <span className="absolute -top-1.5 -right-3 min-w-[18px] h-[16px] px-1 rounded-full bg-[#fe2c55] text-white text-[10px] font-bold flex items-center justify-center tabular-nums leading-none">
                    {totalInboxUnread > 99 ? '99+' : totalInboxUnread}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] ${
                  view === 'inbox' || view === 'messages' ? 'font-bold' : 'font-medium'
                }`}
              >
                Inbox
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setProfileUsername(currentUser?.username || null);
                setView('profile');
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
                view === 'profile'
                  ? isDarkBottomBar
                    ? 'text-white'
                    : 'text-[var(--text-primary)]'
                  : isDarkBottomBar
                    ? 'text-white/55'
                    : 'text-[var(--text-muted)]'
              }`}
            >
              <User className={`w-5 h-5 ${view === 'profile' ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
              <span className={`text-[10px] ${view === 'profile' ? 'font-bold' : 'font-medium'}`}>
                Me
              </span>
            </button>
          </div>
        </nav>
      )}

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
        <div className="fixed top-4 right-4 z-[70] max-w-xs bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-sm px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3">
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
