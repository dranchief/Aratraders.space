import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  Coins,
  Database,
  Flag,
  Gift,
  HardDrive,
  KeyRound,
  Loader2,
  Save,
  ScrollText,
  Settings,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type {
  GiftItem,
  PayoutRequestItem,
  PublicUser,
  StorageHealthSummary,
  UserRole,
  WalletTransaction,
} from '../types';
import { AdminGiftStudio } from './AdminGiftStudio';

interface AdminPanelProps {
  currentUser: PublicUser | null;
  onRequireAuth: () => void;
  onCurrentUserUpdated: (user: PublicUser) => void;
  onNotify: (msg: string) => void;
}

export function AdminPanel({
  currentUser,
  onRequireAuth,
  onCurrentUserUpdated,
  onNotify,
}: AdminPanelProps) {
  const [tab, setTab] = useState<'users' | 'reports' | 'finance' | 'gifts' | 'settings' | 'storage' | 'audit'>('users');
  const [loading, setLoading] = useState(true);
  const [bootstrap, setBootstrap] = useState<{ hasSuperAdmin: boolean; canClaimBootstrap: boolean } | null>(null);
  const [passcode, setPasscode] = useState('');

  const [stats, setStats] = useState<{
    totalUsers: number;
    onlineUsers: number;
    totalVideos: number;
    totalViews: number;
    activeLiveRooms: number;
    openReports: number;
    pendingCoinOrders: number;
    pendingPayouts: number;
  } | null>(null);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [reports, setReports] = useState<
    Array<{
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
    }>
  >([]);
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequestItem[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: string;
      actorUsername: string;
      action: string;
      targetType: string;
      targetId: string;
      details: string;
      ip: string;
      createdAt: number;
    }>
  >([]);

  // Settings & Gift forms
  const [categoriesText, setCategoriesText] = useState('');
  const [creatorShare, setCreatorShare] = useState('70');
  const [maxDurationSecInput, setMaxDurationSecInput] = useState('600');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [giftName, setGiftName] = useState('');
  const [giftIcon, setGiftIcon] = useState('💎');
  const [giftCost, setGiftCost] = useState('100');
  const [scanningReportId, setScanningReportId] = useState<string | null>(null);
  const [storageHealth, setStorageHealth] = useState<StorageHealthSummary | null>(null);
  const [creatingBackup, setCreatingBackup] = useState(false);

  const isStaff = Boolean(currentUser && ['super_admin', 'admin', 'moderator'].includes(currentUser.role));

  const loadAdminData = async () => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const boot = await api.getAdminBootstrapStatus();
      setBootstrap({ hasSuperAdmin: boot.hasSuperAdmin, canClaimBootstrap: boot.canClaimBootstrap });
      if (['super_admin', 'admin', 'moderator'].includes(currentUser.role)) {
        const res = await api.getAdminOverview();
        setStats(res.stats);
        setUsers(res.users);
        setReports(res.reports);
        setGifts(res.gifts);
        setPayouts(res.payoutRequests);
        setTransactions(res.transactions);
        setAuditLogs(res.auditLogs);
        setCategoriesText(res.settings.categories.join(', '));
        setCreatorShare(String(res.settings.creatorSharePercent));
        setMaxDurationSecInput(String(res.settings.maxVideoDurationSec ?? 600));
        if (['super_admin', 'admin'].includes(currentUser.role)) {
          api
            .getAdminStorageHealth()
            .then((s) => setStorageHealth(s.health))
            .catch(() => {});
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load admin panel.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, [currentUser?.id, currentUser?.role]);

  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto px-6 py-24 text-center space-y-4">
        <Shield className="w-10 h-10 text-[#fe2c55] mx-auto" />
        <h1 className="text-2xl font-bold">Admin Control Panel</h1>
        <p className="text-sm text-[var(--text-muted)]">Sign in with an administrator account to continue.</p>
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

  if (!isStaff) {
    return (
      <div className="max-w-md mx-auto px-6 py-20 space-y-5">
        <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-6 space-y-4 text-center">
          <KeyRound className="w-9 h-9 text-[#fe2c55] mx-auto" />
          <h1 className="text-xl font-extrabold">Admin Authorization Required</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Your current role is <strong className="uppercase">{currentUser.role}</strong>. Sign in with the platform owner account, or claim initial Super Admin ownership if this deployment has no Super Admin yet.
          </p>
          {bootstrap?.canClaimBootstrap && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await api.claimSuperAdmin(passcode);
                  onCurrentUserUpdated(res.user);
                  onNotify('Super Admin role claimed!');
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Claim rejected.');
                }
              }}
              className="space-y-3 pt-2"
            >
              {bootstrap.hasSuperAdmin && (
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter ADMIN_BOOTSTRAP_PASSCODE"
                  className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm focus:outline-none"
                />
              )}
              <button
                type="submit"
                className="w-full h-10 rounded-xl bg-[#fe2c55] text-white text-xs font-bold"
              >
                Claim Super Admin Role
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const handleAiScanReport = async (rep: (typeof reports)[number]) => {
    setScanningReportId(rep.id);
    try {
      const res = await api.aiModerate(
        `Report reason: ${rep.reason}. Target caption: ${rep.videoCaption || rep.targetId}`,
        'report'
      );
      const summary = `Risk ${res.moderation.riskScore}/100 · ${res.moderation.safe ? 'SAFE' : 'FLAGGED'} · ${res.moderation.summary}`;
      setReports((prev) => prev.map((r) => (r.id === rep.id ? { ...r, aiModerationSummary: summary } : r)));
      onNotify(summary);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI moderation scan unavailable.');
    } finally {
      setScanningReportId(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 lg:pb-12 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight flex items-center gap-2.5">
            <Shield className="w-7 h-7 text-[#fe2c55]" />
            ARATRADERS Admin Control Panel
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Signed in as @{currentUser.username} · Role: <strong className="uppercase text-[#fe2c55]">{currentUser.role}</strong>
          </p>
        </div>
      </div>

      {loading || !stats ? (
        <div className="py-20 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#fe2c55]" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
            {[
              { label: 'Users', val: stats.totalUsers },
              { label: 'Online', val: stats.onlineUsers },
              { label: 'Videos', val: stats.totalVideos },
              { label: 'Views', val: stats.totalViews },
              { label: 'Live Now', val: stats.activeLiveRooms },
              { label: 'Open Reports', val: stats.openReports },
              { label: 'Coin Orders', val: stats.pendingCoinOrders },
              { label: 'Payouts', val: stats.pendingPayouts },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-3"
              >
                <p className="text-[11px] text-[var(--text-muted)] font-medium">{s.label}</p>
                <p className="text-lg font-extrabold tabular-nums mt-0.5">{s.val}</p>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {[
              { id: 'users', label: 'Users & RBAC', icon: Users },
              { id: 'reports', label: `Moderation (${stats.openReports})`, icon: Flag },
              { id: 'finance', label: 'Coins & Payouts', icon: Coins },
              { id: 'gifts', label: `Gift Studio (${gifts.length})`, icon: Gift },
              { id: 'settings', label: 'Platform Settings', icon: Settings },
              { id: 'storage', label: 'Storage & Backups', icon: HardDrive },
              { id: 'audit', label: 'Security Audit Logs', icon: ScrollText },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as typeof tab)}
                  className={`h-10 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 shrink-0 ${
                    tab === t.id
                      ? 'bg-[#fe2c55] text-white'
                      : 'bg-[var(--surface-1)] border border-[var(--border-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Users & Role Management */}
          {tab === 'users' && (
            <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="pb-2.5 pr-4">User</th>
                    <th className="pb-2.5 pr-4">Role</th>
                    <th className="pb-2.5 pr-4">Status</th>
                    <th className="pb-2.5 pr-4">Verified</th>
                    <th className="pb-2.5">Coins / Earnings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-4">
                        <p className="font-bold">@{u.username}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">{u.email}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <select
                          value={u.role}
                          disabled={u.role === 'super_admin' && currentUser.role !== 'super_admin'}
                          onChange={async (e) => {
                            try {
                              await api.adminUpdateUser(u.id, { role: e.target.value as UserRole });
                              onNotify(`Updated @${u.username} role.`);
                              await loadAdminData();
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Role update failed.');
                            }
                          }}
                          className="h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
                        >
                          {['user', 'creator', 'moderator', 'admin', 'super_admin'].map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 pr-4">
                        <select
                          value={u.status}
                          onChange={async (e) => {
                            try {
                              await api.adminUpdateUser(u.id, { status: e.target.value });
                              onNotify(`Updated @${u.username} status.`);
                              await loadAdminData();
                            } catch (err) {
                              onNotify(err instanceof Error ? err.message : 'Status update failed.');
                            }
                          }}
                          className="h-8 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
                        >
                          <option value="active">active</option>
                          <option value="suspended">suspended</option>
                          <option value="banned">banned</option>
                        </select>
                      </td>
                      <td className="py-3 pr-4">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.adminUpdateUser(u.id, { verified: !u.verified });
                            await loadAdminData();
                          }}
                          className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 ${
                            u.verified ? 'bg-sky-500/20 text-sky-400' : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                          }`}
                        >
                          <BadgeCheck className="w-3.5 h-3.5" />
                          {u.verified ? 'Verified' : 'Verify'}
                        </button>
                      </td>
                      <td className="py-3 tabular-nums">
                        {u.coinBalance ?? 0}c / {u.creatorEarningsCoins ?? 0}e
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Content Moderation Queue + Gemini AI Safety Scan */}
          {tab === 'reports' && (
            <div className="space-y-3">
              {reports.length === 0 ? (
                <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-10 text-center text-xs text-[var(--text-muted)]">
                  No user reports in the moderation queue.
                </div>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 text-xs">
                      <p className="font-bold">
                        [{rep.targetType.toUpperCase()}] {rep.reason}
                      </p>
                      <p className="text-[var(--text-muted)]">
                        Reported by @{rep.reporterUsername} · {formatRelativeTime(rep.createdAt)} · Status:{' '}
                        <strong>{rep.status}</strong>
                      </p>
                      {rep.videoCaption && <p className="text-[var(--text-muted)]">Caption: &ldquo;{rep.videoCaption}&rdquo;</p>}
                      {rep.aiModerationSummary && (
                        <p className="text-sky-400 font-medium">{rep.aiModerationSummary}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <button
                        type="button"
                        disabled={scanningReportId === rep.id}
                        onClick={() => void handleAiScanReport(rep)}
                        className="h-8 px-3 rounded-lg bg-sky-500/20 text-sky-400 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {scanningReportId === rep.id ? 'Scanning...' : 'AI Scan'}
                      </button>
                      {rep.status === 'open' && (
                        <>
                          {rep.videoId && (
                            <button
                              type="button"
                              onClick={async () => {
                                await api.adminResolveReport(rep.id, 'remove_video', rep.aiModerationSummary);
                                onNotify('Video removed and report resolved.');
                                await loadAdminData();
                              }}
                              className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                            >
                              Remove Video
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await api.adminResolveReport(rep.id, 'dismiss', rep.aiModerationSummary);
                              await loadAdminData();
                            }}
                            className="h-8 px-3 rounded-lg bg-[var(--surface-2)] text-xs font-semibold"
                          >
                            Dismiss
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Finance: Pending Coin Orders, Creator Payouts & Gift Shop Manager */}
          {tab === 'finance' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-5">
                <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-3">
                  <h2 className="text-sm font-bold">Pending Coin Purchase Orders</h2>
                  {transactions.filter((t) => t.type === 'coin_purchase' && t.status === 'pending').length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">No pending coin orders.</p>
                  ) : (
                    transactions
                      .filter((t) => t.type === 'coin_purchase' && t.status === 'pending')
                      .map((tx) => (
                        <div
                          key={tx.id}
                          className="p-3 rounded-xl bg-[var(--surface-2)]/70 flex items-center justify-between gap-3 text-xs"
                        >
                          <div>
                            <p className="font-bold">
                              @{tx.username} · +{tx.coinsDelta} coins
                            </p>
                            <p className="text-[var(--text-muted)]">{tx.note}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await api.adminVerifyCoinOrder(tx.id, true);
                                onNotify('Coin order verified and credited.');
                                await loadAdminData();
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.adminVerifyCoinOrder(tx.id, false);
                                await loadAdminData();
                              }}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))
                  )}
                </div>

                <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-3">
                  <h2 className="text-sm font-bold">Creator Payout Requests</h2>
                  {payouts.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">No payout requests yet.</p>
                  ) : (
                    payouts.map((p) => (
                      <div
                        key={p.id}
                        className="p-3 rounded-xl bg-[var(--surface-2)]/70 flex items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-bold">
                            @{p.creatorUsername} · {p.coinsAmount} coins (${(p.usdCents / 100).toFixed(2)})
                          </p>
                          <p className="text-[var(--text-muted)]">
                            {p.method}: {p.destination} · {p.status.toUpperCase()}
                          </p>
                        </div>
                        {p.status === 'pending' && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await api.adminReviewPayout(p.id, true);
                                onNotify('Payout approved.');
                                await loadAdminData();
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                            >
                              Pay
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.adminReviewPayout(p.id, false, 'Rejected by finance');
                                await loadAdminData();
                              }}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Manage Gift Shop Quick Summary */}
              <div className="lg:col-span-5 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold flex items-center gap-2">
                    <Gift className="w-4 h-4 text-[#fe2c55]" />
                    Virtual Gift Shop ({gifts.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('gifts')}
                    className="px-3 py-1.5 rounded-lg bg-[#fe2c55] text-white text-[11px] font-bold"
                  >
                    Open Gift Studio
                  </button>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await api.adminCreateGift({
                        name: giftName,
                        icon: giftIcon,
                        coinCost: Number(giftCost),
                        animationType: 'burst',
                      });
                      setGiftName('');
                      onNotify('New virtual gift added to shop.');
                      await loadAdminData();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Gift creation failed.');
                    }
                  }}
                  className="space-y-2.5"
                >
                  <div className="grid grid-cols-4 gap-2">
                    <input
                      type="text"
                      value={giftIcon}
                      onChange={(e) => setGiftIcon(e.target.value)}
                      className="h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] text-center text-base"
                    />
                    <input
                      type="text"
                      required
                      value={giftName}
                      onChange={(e) => setGiftName(e.target.value)}
                      placeholder="Quick add gift"
                      className="col-span-2 h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2.5 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      value={giftCost}
                      onChange={(e) => setGiftCost(e.target.value)}
                      placeholder="Coins"
                      className="h-9 rounded-lg bg-[var(--surface-2)] border border-[var(--border-subtle)] px-2 text-xs"
                    />
                  </div>
                  <button type="submit" className="w-full h-9 rounded-lg bg-[#fe2c55] text-white text-xs font-bold">
                    Quick Add Virtual Gift
                  </button>
                </form>

                <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                  {gifts.slice(0, 16).map((g) => (
                    <div
                      key={g.id}
                      className="px-3 py-2 rounded-lg bg-[var(--surface-2)]/60 flex items-center justify-between text-xs"
                    >
                      <span className="truncate">
                        {g.icon} <strong>{g.name}</strong>
                      </span>
                      <span className="font-bold text-amber-400 shrink-0">{g.coinCost} coins</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Full Admin Gift Management Studio */}
          {tab === 'gifts' && (
            <AdminGiftStudio
              gifts={gifts}
              currentUser={currentUser}
              onRefresh={loadAdminData}
              onNotify={onNotify}
            />
          )}

          {/* Platform Settings & Announcements */}
          {tab === 'settings' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await api.adminUpdateSettings({
                    categories: categoriesText
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                    creatorSharePercent: Number(creatorShare),
                    maxVideoDurationSec: Number(maxDurationSecInput),
                    newAnnouncement: annTitle.trim() ? { title: annTitle.trim(), body: annBody.trim() } : undefined,
                  });
                  setAnnTitle('');
                  setAnnBody('');
                  onNotify('Platform settings updated.');
                  await loadAdminData();
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Settings save failed.');
                }
              }}
              className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-4 max-w-2xl"
            >
              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                  Discovery Categories (comma-separated)
                </label>
                <input
                  type="text"
                  value={categoriesText}
                  onChange={(e) => setCategoriesText(e.target.value)}
                  className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                    Creator Gift Revenue Share (%)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={95}
                    value={creatorShare}
                    onChange={(e) => setCreatorShare(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1">
                    Max Video Duration (seconds: 15–3600)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={3600}
                    value={maxDurationSecInput}
                    onChange={(e) => setMaxDurationSecInput(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm"
                  />
                </div>
              </div>
              <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2.5">
                <p className="text-xs font-bold">Publish Platform Announcement / Sponsored Notice</p>
                <input
                  type="text"
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Announcement title (optional)"
                  className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm"
                />
                <textarea
                  rows={2}
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Announcement details..."
                  className="w-full rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] p-3 text-sm"
                />
              </div>
              <button type="submit" className="h-10 px-6 rounded-xl bg-[#fe2c55] text-white text-xs font-bold">
                Save Platform Settings
              </button>
            </form>
          )}

          {/* Permanent Storage Health & Database Backups */}
          {tab === 'storage' && (
            <div className="space-y-5 max-w-4xl">
              {!storageHealth ? (
                <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-6 text-xs text-[var(--text-muted)]">
                  Storage &amp; backup diagnostics require Admin or Super Admin access.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4">
                      <p className="text-[11px] text-[var(--text-muted)]">Storage Mode</p>
                      <p className="text-sm font-bold mt-1">
                        {storageHealth.externalDataRootConfigured
                          ? 'External Persistent'
                          : 'App Directory'}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4">
                      <p className="text-[11px] text-[var(--text-muted)]">Database Size</p>
                      <p className="text-sm font-bold tabular-nums mt-1">
                        {(storageHealth.dbSizeBytes / 1024).toFixed(1)} KB (v{storageHealth.schemaVersion})
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4">
                      <p className="text-[11px] text-[var(--text-muted)]">Videos on Disk</p>
                      <p className="text-sm font-bold tabular-nums mt-1">
                        {storageHealth.mediaStats.videos.files} files (
                        {(storageHealth.mediaStats.videos.bytes / (1024 * 1024)).toFixed(1)} MB)
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4">
                      <p className="text-[11px] text-[var(--text-muted)]">Media Integrity</p>
                      <p
                        className={`text-sm font-bold mt-1 ${
                          storageHealth.missingMediaCount === 0
                            ? 'text-emerald-500'
                            : 'text-rose-500'
                        }`}
                      >
                        {storageHealth.missingMediaCount === 0
                          ? 'All files verified'
                          : `${storageHealth.missingMediaCount} missing`}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold flex items-center gap-2">
                          <Database className="w-4 h-4 text-[#fe2c55]" />
                          Database Backups ({storageHealth.backupsCount})
                        </h2>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          Automatic rolling backups are created safely on disk. You can also take a manual snapshot before deployments.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={creatingBackup}
                        onClick={async () => {
                          setCreatingBackup(true);
                          try {
                            const res = await api.createAdminBackup();
                            setStorageHealth((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    backupsCount: res.backups.length,
                                    latestBackupAt: res.backup.createdAt,
                                    backups: res.backups.slice(0, 10),
                                  }
                                : prev
                            );
                            onNotify(`Backup created: ${res.backup.filename}`);
                          } catch (err) {
                            onNotify(err instanceof Error ? err.message : 'Backup failed.');
                          } finally {
                            setCreatingBackup(false);
                          }
                        }}
                        className="h-10 px-4 rounded-xl bg-[#fe2c55] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      >
                        {creatingBackup ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Save className="w-3.5 h-3.5" />
                        )}
                        Create Backup Now
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {storageHealth.backups.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                          No backups created yet. Click Create Backup Now to save your first snapshot.
                        </p>
                      ) : (
                        storageHealth.backups.map((b) => (
                          <div
                            key={b.filename}
                            className="px-3 py-2 rounded-xl bg-[var(--surface-2)]/60 flex items-center justify-between text-xs"
                          >
                            <span className="font-mono text-[11px] truncate">{b.filename}</span>
                            <span className="text-[var(--text-muted)] tabular-nums shrink-0 ml-3">
                              {(b.sizeBytes / 1024).toFixed(1)} KB · {formatRelativeTime(b.createdAt)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Security Audit Logs */}
          {tab === 'audit' && (
            <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-2">
              {auditLogs.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">No audit events logged yet.</p>
              ) : (
                auditLogs.map((a) => (
                  <div
                    key={a.id}
                    className="p-3 rounded-xl bg-[var(--surface-2)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-[#fe2c55]">@{a.actorUsername}</span>{' '}
                      <span className="font-mono text-[11px]">{a.action}</span> — {a.details}
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      {a.ip} · {formatRelativeTime(a.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
