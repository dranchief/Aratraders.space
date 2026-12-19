import { useEffect, useState } from 'react';
import { Coins, Gift, History, Loader2, ShieldCheck, Trophy, X } from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { CoinPack, GiftItem, PublicUser, WalletTransaction } from '../types';
import { Avatar } from './Avatar';

interface WalletModalProps {
  open: boolean;
  currentUser: PublicUser | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onNotify: (msg: string) => void;
}

export function WalletModal({
  open,
  currentUser,
  onClose,
  onRequireAuth,
  onNotify,
}: WalletModalProps) {
  const [tab, setTab] = useState<'coins' | 'gifts' | 'history' | 'rankings'>('coins');
  const [coinPacks, setCoinPacks] = useState<CoinPack[]>([]);
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [balance, setBalance] = useState(0);
  const [earnings, setEarnings] = useState(0);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [rankings, setRankings] = useState<Array<{ user: PublicUser; coinsEarned: number }>>([]);
  const [selectedPack, setSelectedPack] = useState<string>('pack_500');
  const [paymentRef, setPaymentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadWallet = async () => {
    try {
      const cat = await api.getWalletCatalog();
      setCoinPacks(cat.coinPacks);
      setGifts(cat.gifts);
      const rankRes = await api.getGiftRankings();
      setRankings(rankRes.rankings);
      if (currentUser) {
        const sum = await api.getWalletSummary();
        setBalance(sum.coinBalance);
        setEarnings(sum.creatorEarningsCoins);
        setTransactions(sum.transactions);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (open) void loadWallet();
  }, [open, currentUser?.id]);

  if (!open) return null;

  const handleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createCoinPurchaseOrder(selectedPack, paymentRef.trim());
      setPaymentRef('');
      onNotify(res.message);
      await loadWallet();
      setTab('history');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Order submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[88dvh] rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Coins className="w-5 h-5 text-amber-400" />
            <h2 className="text-base font-extrabold">ARATRADERS Virtual Economy</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--surface-2)]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Balance Banner */}
        <div className="px-5 py-4 bg-[var(--surface-2)]/70 border-b border-[var(--border-subtle)] grid grid-cols-2 gap-4">
          <div>
            <p className="text-[11px] text-[var(--text-muted)] uppercase tracking-wider font-semibold">
              Spending Coins
            </p>
            <p className="text-2xl font-extrabold tabular-nums text-amber-400">{balance}</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-muted)] uppercase tracking-wider font-semibold">
              Creator Earnings
            </p>
            <p className="text-2xl font-extrabold tabular-nums text-emerald-400">{earnings}</p>
          </div>
        </div>

        <div className="grid grid-cols-4 border-b border-[var(--border-subtle)] text-xs font-semibold">
          {[
            { id: 'coins', label: 'Buy Coins', icon: Coins },
            { id: 'gifts', label: 'Gift Shop', icon: Gift },
            { id: 'history', label: 'Ledger', icon: History },
            { id: 'rankings', label: 'Rankings', icon: Trophy },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`py-3 flex items-center justify-center gap-1.5 border-b-2 ${
                  tab === item.id
                    ? 'border-[#fe2c55] text-[#fe2c55]'
                    : 'border-transparent text-[var(--text-muted)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'coins' && (
            <form onSubmit={handleOrder} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {coinPacks.map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => setSelectedPack(pack.id)}
                    className={`p-4 rounded-xl border text-left transition-colors ${
                      selectedPack === pack.id
                        ? 'border-[#fe2c55] bg-[#fe2c55]/10'
                        : 'border-[var(--border-subtle)] bg-[var(--surface-2)]/50'
                    }`}
                  >
                    <p className="text-xs text-[var(--text-muted)]">{pack.label}</p>
                    <p className="text-lg font-extrabold text-amber-400 mt-0.5">{pack.coins} Coins</p>
                    <p className="text-xs font-semibold mt-1">${(pack.priceUsdCents / 100).toFixed(2)} USD</p>
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-muted)] mb-1.5">
                  Payment Receipt / Transaction Reference
                </label>
                <input
                  type="text"
                  required
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="Enter payment reference ID (verified server-side by finance admin)"
                  className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm focus:outline-none"
                />
                <p className="text-[11px] text-[var(--text-muted)] mt-1.5 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Balances are strictly verified and credited on the backend ledger.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Submit Verified Purchase Order
              </button>
            </form>
          )}

          {tab === 'gifts' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {gifts.map((g) => (
                <div
                  key={g.id}
                  className="p-4 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] text-center space-y-1"
                >
                  <p className="text-3xl">{g.icon}</p>
                  <p className="text-sm font-bold">{g.name}</p>
                  <p className="text-xs font-bold text-amber-400">{g.coinCost} Coins</p>
                </div>
              ))}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2">
              {transactions.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-8">No transactions yet.</p>
              ) : (
                transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="p-3 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{tx.note}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {formatRelativeTime(tx.createdAt)} · {tx.status.toUpperCase()}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-bold tabular-nums shrink-0 ${
                        tx.coinsDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {tx.coinsDelta >= 0 ? `+${tx.coinsDelta}` : tx.coinsDelta}c
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'rankings' && (
            <div className="space-y-2">
              {rankings.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-8">
                  No creator gift rankings recorded yet.
                </p>
              ) : (
                rankings.map((row, idx) => (
                  <div
                    key={row.user.id}
                    className="p-3 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 text-center text-xs font-extrabold text-amber-400">#{idx + 1}</span>
                      <Avatar src={row.user.avatarUrl} name={row.user.displayName} size="sm" />
                      <div>
                        <p className="text-xs font-bold">{row.user.displayName}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">@{row.user.username}</p>
                      </div>
                    </div>
                    <span className="text-xs font-bold text-amber-400 tabular-nums">{row.coinsEarned} coins</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
