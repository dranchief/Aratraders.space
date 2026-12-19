import { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Coins,
  DollarSign,
  Eye,
  Heart,
  Loader2,
  Radio,
  Send,
  TrendingUp,
  Users,
} from 'lucide-react';
import { api, formatCompactCount, formatRelativeTime } from '../lib/api';
import type { LiveRoomItem, PayoutRequestItem, PublicUser, VideoItem, WalletTransaction } from '../types';

interface CreatorDashboardProps {
  currentUser: PublicUser | null;
  onRequireAuth: () => void;
  onCurrentUserUpdated: (user: PublicUser) => void;
  onOpenVideo: (video: VideoItem, all: VideoItem[]) => void;
  onNotify: (msg: string) => void;
}

export function CreatorDashboard({
  currentUser,
  onRequireAuth,
  onCurrentUserUpdated,
  onOpenVideo,
  onNotify,
}: CreatorDashboardProps) {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<{
    totalViews: number;
    totalFollowers: number;
    profileVisits: number;
    totalLikes: number;
    totalComments: number;
    totalShares: number;
    engagementRate: number;
    coinBalance: number;
    creatorEarningsCoins: number;
    estimatedUsdCents: number;
    monetizationEnabled: boolean;
    premiumTier: 'free' | 'plus';
  } | null>(null);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [liveStreams, setLiveStreams] = useState<LiveRoomItem[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequestItem[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);

  const [payoutCoins, setPayoutCoins] = useState('100');
  const [payoutMethod, setPayoutMethod] = useState('Bank Transfer');
  const [payoutDest, setPayoutDest] = useState('');
  const [submittingPayout, setSubmittingPayout] = useState(false);

  const loadDashboard = async () => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.getCreatorDashboard();
      setSummary(res.summary);
      setVideos(res.videos);
      setLiveStreams(res.liveStreams);
      setPayouts(res.payouts);
      setTransactions(res.transactions);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load creator analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, [currentUser?.id]);

  if (!currentUser) {
    return (
      <div className="max-w-lg mx-auto px-6 py-24 text-center space-y-4">
        <BarChart3 className="w-10 h-10 text-[#fe2c55] mx-auto" />
        <h1 className="text-2xl font-bold">Creator Dashboard</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Sign in to track real video performance, engagement rate, live earnings, monetization, and payouts.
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

  const toggleMonetization = async () => {
    if (!summary) return;
    try {
      const res = await api.setMonetization(!summary.monetizationEnabled);
      onCurrentUserUpdated(res.user);
      setSummary({ ...summary, monetizationEnabled: !summary.monetizationEnabled });
      onNotify(
        !summary.monetizationEnabled
          ? 'Creator Monetization & Rewards enabled.'
          : 'Creator Monetization paused.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update monetization.');
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingPayout(true);
    try {
      await api.requestPayout({
        coinsAmount: Number(payoutCoins),
        method: payoutMethod,
        destination: payoutDest.trim(),
      });
      setPayoutDest('');
      onNotify('Creator payout request submitted for review.');
      await loadDashboard();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Payout request failed.');
    } finally {
      setSubmittingPayout(false);
    }
  };

  const handlePublishDraft = async (videoId: string) => {
    try {
      await api.publishDraft(videoId);
      onNotify('Draft published live!');
      await loadDashboard();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Publish failed.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-24 lg:pb-12 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Creator Studio & Analytics</h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Live performance metrics, monetization, gift earnings, and payout management for @{currentUser.username}.
          </p>
        </div>
        {summary && (
          <button
            type="button"
            onClick={() => void toggleMonetization()}
            className={`h-10 px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 self-start transition-colors ${
              summary.monetizationEnabled
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                : 'bg-[#fe2c55] text-white'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            {summary.monetizationEnabled ? 'Monetization Active' : 'Enable Creator Monetization'}
          </button>
        )}
      </div>

      {loading || !summary ? (
        <div className="py-20 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#fe2c55]" />
        </div>
      ) : (
        <>
          {/* KPI Metrics Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            {[
              { label: 'Video Views', value: formatCompactCount(summary.totalViews), icon: Eye },
              { label: 'Followers', value: formatCompactCount(summary.totalFollowers), icon: Users },
              { label: 'Profile Visits', value: formatCompactCount(summary.profileVisits), icon: TrendingUp },
              { label: 'Likes & Comments', value: formatCompactCount(summary.totalLikes + summary.totalComments), icon: Heart },
              { label: 'Engagement Rate', value: `${summary.engagementRate}%`, icon: BarChart3 },
              {
                label: 'Creator Earnings',
                value: `$${(summary.estimatedUsdCents / 100).toFixed(2)}`,
                sub: `${summary.creatorEarningsCoins} coins`,
                icon: DollarSign,
              },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[var(--text-muted)]">
                    <span className="text-[11px] font-semibold">{stat.label}</span>
                    <Icon className="w-4 h-4 text-[#fe2c55]" />
                  </div>
                  <p className="text-xl font-extrabold tabular-nums">{stat.value}</p>
                  {stat.sub && <p className="text-[11px] text-amber-400 font-semibold">{stat.sub}</p>}
                </div>
              );
            })}
          </div>

          {/* Payout Request & Monetization Streams */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleRequestPayout}
              className="lg:col-span-5 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <Coins className="w-4 h-4 text-amber-400" />
                  Request Creator Payout
                </h2>
                <span className="text-xs font-bold text-emerald-400">
                  {summary.creatorEarningsCoins} coins available
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Coins (min 100)</label>
                  <input
                    type="number"
                    min={100}
                    value={payoutCoins}
                    onChange={(e) => setPayoutCoins(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--text-muted)] mb-1">Payout Method</label>
                  <select
                    value={payoutMethod}
                    onChange={(e) => setPayoutMethod(e.target.value)}
                    className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm focus:outline-none"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Mobile Money (M-Pesa / Tigo)">Mobile Money</option>
                    <option value="PayPal">PayPal</option>
                    <option value="Wise">Wise</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">Account / Wallet Destination</label>
                <input
                  type="text"
                  required
                  value={payoutDest}
                  onChange={(e) => setPayoutDest(e.target.value)}
                  placeholder="Account number, mobile money number, or payout email"
                  className="w-full h-10 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3 text-sm focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submittingPayout || summary.creatorEarningsCoins < 100}
                className="w-full h-10 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                {submittingPayout ? 'Submitting...' : 'Submit Withdrawal Request'}
              </button>
            </form>

            {/* Payout & Earnings History */}
            <div className="lg:col-span-7 rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-3">
              <h2 className="text-base font-bold">Payout & Earnings Ledger</h2>
              {payouts.length === 0 && transactions.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-8 text-center">
                  No earnings or payout records yet. Receive live gifts or monetized engagement to build your ledger.
                </p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {payouts.map((p) => (
                    <div
                      key={p.id}
                      className="p-3 rounded-xl bg-[var(--surface-2)]/70 border border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold">
                          Payout: {p.coinsAmount} coins (${(p.usdCents / 100).toFixed(2)}) via {p.method}
                        </p>
                        <p className="text-[var(--text-muted)]">
                          {p.destination} · {formatRelativeTime(p.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-1 rounded-md font-bold uppercase text-[10px] ${
                          p.status === 'approved'
                            ? 'bg-emerald-500/20 text-emerald-400'
                            : p.status === 'rejected'
                            ? 'bg-rose-500/20 text-rose-400'
                            : 'bg-amber-500/20 text-amber-400'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                  ))}
                  {transactions.slice(0, 10).map((tx) => (
                    <div
                      key={tx.id}
                      className="p-3 rounded-xl bg-[var(--surface-2)]/40 border border-[var(--border-subtle)] flex items-center justify-between text-xs"
                    >
                      <span className="truncate">{tx.note}</span>
                      <span className="font-bold tabular-nums shrink-0">
                        {tx.coinsDelta >= 0 ? `+${tx.coinsDelta}` : tx.coinsDelta}c
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Video Performance & Drafts Table */}
          <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-4">
            <h2 className="text-base font-bold">Video Performance & Drafts ({videos.length})</h2>
            {videos.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-6 text-center">
                Upload your first video in the Creator Studio to see per-video analytics here.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                    <tr>
                      <th className="pb-2.5 pr-4">Video</th>
                      <th className="pb-2.5 pr-4">Status</th>
                      <th className="pb-2.5 pr-4">Views</th>
                      <th className="pb-2.5 pr-4">Likes</th>
                      <th className="pb-2.5 pr-4">Comments</th>
                      <th className="pb-2.5 pr-4">Shares</th>
                      <th className="pb-2.5">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {videos.map((v) => (
                      <tr key={v.id}>
                        <td className="py-3 pr-4 max-w-[260px]">
                          <button
                            type="button"
                            onClick={() => onOpenVideo(v, videos)}
                            className="font-semibold hover:text-[#fe2c55] truncate block max-w-[240px] text-left"
                          >
                            {v.caption || 'Untitled video'}
                          </button>
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {v.category} · {formatRelativeTime(v.createdAt)}
                          </span>
                        </td>
                        <td className="py-3 pr-4 uppercase font-bold text-[10px]">
                          <span
                            className={`px-2 py-0.5 rounded-md ${
                              v.status === 'published'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : 'bg-amber-500/20 text-amber-400'
                            }`}
                          >
                            {v.status}
                          </span>
                        </td>
                        <td className="py-3 pr-4 tabular-nums">{v.viewsCount}</td>
                        <td className="py-3 pr-4 tabular-nums">{v.likesCount}</td>
                        <td className="py-3 pr-4 tabular-nums">{v.commentsCount}</td>
                        <td className="py-3 pr-4 tabular-nums">{v.sharesCount}</td>
                        <td className="py-3">
                          {v.status !== 'published' ? (
                            <button
                              type="button"
                              onClick={() => void handlePublishDraft(v.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#fe2c55] text-white font-semibold"
                            >
                              Publish Now
                            </button>
                          ) : (
                            <span className="text-[var(--text-muted)]">{v.visibility}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Live Broadcast History */}
          {liveStreams.length > 0 && (
            <div className="rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] p-5 space-y-3">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#fe2c55]" />
                Live Performance History
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {liveStreams.map((ls) => (
                  <div
                    key={ls.id}
                    className="p-3.5 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] space-y-1 text-xs"
                  >
                    <p className="font-bold truncate">{ls.title}</p>
                    <p className="text-[var(--text-muted)]">
                      Peak Viewers: {ls.peakViewers} · Gifts: {ls.totalGiftsCoins} coins
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {ls.status.toUpperCase()} · {formatRelativeTime(ls.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
