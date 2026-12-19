import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  Crown,
  Globe,
  Loader2,
  Plus,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import { formatTokenPrice } from '../utils/cryptoEngine';
import { MiniSparkline } from './SparklineChart';
import { TokenLogo } from './TokenLogo';

interface GlobalCoinEntry {
  coingeckoId: string;
  symbol: string;
  name: string;
  imageUrl?: string;
  priceUsd: number;
  change24h: number;
  marketCapUsd: number;
  volume24hUsd: number;
  rank: number | null;
  sparkline: number[];
}

export function TrendingView() {
  const {
    walletTokens,
    currency,
    fxRates,
    marketSource,
    priceAlerts,
    togglePriceAlert,
    setSelectedTokenId,
    addGlobalCoin,
  } = useWallet();

  const [viewMode, setViewMode] = useState<'global' | 'wallet'>('global');
  const [category, setCategory] = useState<'all' | 'gainers' | 'losers' | 'layer1' | 'defi' | 'meme'>('all');
  const [search, setSearch] = useState('');

  const [globalCoins, setGlobalCoins] = useState<GlobalCoinEntry[]>([]);
  const [globalPage, setGlobalPage] = useState(1);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalSource, setGlobalSource] = useState<string>('CoinGecko');
  const [addingId, setAddingId] = useState<string | null>(null);

  const [searchResults, setSearchResults] = useState<
    Array<{ coingeckoId: string; name: string; symbol: string; rank: number | null; imageUrl?: string }>
  >([]);
  const [searchingGlobal, setSearchingGlobal] = useState(false);

  const loadGlobalPage = async (pageNum: number, append = false) => {
    setGlobalLoading(true);
    try {
      const res = await fetch(`/api/markets/global?page=${pageNum}&perPage=100`);
      if (!res.ok) throw new Error('Market catalog unavailable');
      const data = (await res.json()) as { source?: string; coins?: GlobalCoinEntry[] };
      if (data.source) setGlobalSource(data.source);
      const list = data.coins || [];
      setGlobalCoins((prev) => {
        if (!append) return list;
        const seen = new Set(prev.map((c) => c.coingeckoId));
        return [...prev, ...list.filter((c) => !seen.has(c.coingeckoId))];
      });
      setGlobalPage(pageNum);
    } catch {
      // keep existing
    } finally {
      setGlobalLoading(false);
    }
  };

  useEffect(() => {
    loadGlobalPage(1, false);
  }, []);

  useEffect(() => {
    const q = search.trim();
    if (viewMode !== 'global' || q.length < 2) {
      setSearchResults([]);
      setSearchingGlobal(false);
      return;
    }
    let cancelled = false;
    setSearchingGlobal(true);
    const timer = setTimeout(() => {
      fetch(`/api/markets/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results?: typeof searchResults }) => {
          if (!cancelled) setSearchResults(data.results || []);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingGlobal(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [search, viewMode]);

  const filteredWallet = useMemo(() => {
    let list = [...walletTokens];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((t) => t.symbol.toLowerCase().includes(q) || t.name.toLowerCase().includes(q));
    }
    if (category === 'gainers') {
      list = list.filter((t) => t.change24h >= 0).sort((a, b) => b.change24h - a.change24h);
    } else if (category === 'losers') {
      list = list.filter((t) => t.change24h < 0).sort((a, b) => a.change24h - b.change24h);
    } else if (category === 'layer1' || category === 'defi' || category === 'meme') {
      list = list.filter((t) => t.category === category);
    } else {
      list.sort((a, b) => b.marketCapUsd - a.marketCapUsd);
    }
    return list;
  }, [walletTokens, category, search]);

  const filteredGlobal = useMemo(() => {
    let list = [...globalCoins];
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((c) => c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
    }
    if (category === 'gainers') {
      list = list.filter((c) => c.change24h >= 0).sort((a, b) => b.change24h - a.change24h);
    } else if (category === 'losers') {
      list = list.filter((c) => c.change24h < 0).sort((a, b) => a.change24h - b.change24h);
    }
    return list;
  }, [globalCoins, category, search]);

  const topGainer = useMemo(() => {
    const src = globalCoins.length > 0 ? globalCoins : walletTokens;
    return [...src].sort((a, b) => b.change24h - a.change24h)[0];
  }, [globalCoins, walletTokens]);

  const handleOpenOrAddGlobal = async (coingeckoId: string) => {
    const existing = walletTokens.find((t) => t.coingeckoId === coingeckoId);
    if (existing) {
      setSelectedTokenId(existing.id);
      return;
    }
    setAddingId(coingeckoId);
    const res = await addGlobalCoin(coingeckoId);
    setAddingId(null);
    if (res.ok && res.token) {
      setSelectedTokenId(res.token.id);
    }
  };

  return (
    <div className="space-y-6">
      {/* 3 IMPERIAL SPOTLIGHT PEDESTALS */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/20 royal-aura-card p-5">
          <div className="flex items-center gap-2 text-xs text-amber-800/80 dark:text-amber-300">
            <Crown className="w-4 h-4" />
            <span>Top 24h Sovereign Mover</span>
          </div>
          {topGainer && (
            <button
              onClick={() =>
                'id' in topGainer
                  ? setSelectedTokenId(topGainer.id)
                  : handleOpenOrAddGlobal(topGainer.coingeckoId)
              }
              className="mt-3 w-full flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <TokenLogo symbol={topGainer.symbol} imageUrl={topGainer.imageUrl} size={36} />
                <div className="min-w-0">
                  <div className="font-display text-lg font-bold text-[#18122B] dark:text-[#FAF5E8] truncate">
                    {topGainer.symbol}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{topGainer.name}</div>
                </div>
              </div>
              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                +{topGainer.change24h.toFixed(2)}%
              </span>
            </button>
          )}
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-violet-400/20 royal-violet-glow p-5">
          <div className="flex items-center gap-2 text-xs text-violet-700 dark:text-violet-300">
            <Globe className="w-4 h-4" />
            <span>Global Market Universe</span>
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold royal-text-gold tabular-nums">
            {globalCoins.length > 0 ? `${globalCoins.length}+ Live Coins` : `${walletTokens.length} Assets`}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Search 15,000+ coins · {globalSource || marketSource || 'Live'}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/15 p-5">
          <div className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
            <Bell className="w-4 h-4" />
            <span>Watchlist Price Alerts</span>
          </div>
          <div className="mt-2.5 font-display text-2xl font-bold text-[#18122B] dark:text-[#FAF5E8] tabular-nums">
            {priceAlerts.length} Watchers
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Tap any coin to inspect chart & add
          </div>
        </div>
      </div>

      {/* DIRECTORY TABLE */}
      <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/15 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-amber-900/10 dark:border-amber-400/12 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
              <button
                onClick={() => setViewMode('global')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  viewMode === 'global'
                    ? 'bg-white dark:bg-[#211B36] text-[#18122B] dark:text-amber-200 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                All World Coins
              </button>
              <button
                onClick={() => setViewMode('wallet')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  viewMode === 'wallet'
                    ? 'bg-white dark:bg-[#211B36] text-[#18122B] dark:text-amber-200 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                My Vault ({walletTokens.length})
              </button>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-amber-700/60 dark:text-amber-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ANY coin globally (BTC, ADA, SUI, KAS...)"
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/10 dark:border-amber-400/12 text-xs text-[#18122B] dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'Top Market Cap' },
                { id: 'gainers', label: 'Gainers' },
                { id: 'losers', label: 'Losers' },
                ...(viewMode === 'wallet'
                  ? ([
                      { id: 'layer1', label: 'Layer 1' },
                      { id: 'defi', label: 'DeFi' },
                      { id: 'meme', label: 'Memes' },
                    ] as const)
                  : []),
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                onClick={() => setCategory(cat.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  category === cat.id
                    ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200 border border-amber-400/30'
                    : 'bg-[#F5F1E8] dark:bg-[#151123] text-slate-600 dark:text-slate-300'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {viewMode === 'global' ? (
          <div className="divide-y divide-amber-900/8 dark:divide-white/6">
            {search.trim().length >= 2 && (
              <div className="bg-[#FAF8F4] dark:bg-white/[0.02]">
                <div className="px-4 sm:px-6 py-2.5 text-xs font-semibold text-amber-800/70 dark:text-amber-200/70 flex items-center justify-between">
                  <span>Global CoinGecko Search (15,000+ Assets)</span>
                  {searchingGlobal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                </div>
                {searchResults.map((c) => {
                  const inWallet = walletTokens.find(
                    (t) =>
                      t.coingeckoId === c.coingeckoId ||
                      (t.symbol === c.symbol && t.name.toLowerCase() === c.name.toLowerCase())
                  );
                  return (
                    <div
                      key={`sr-${c.coingeckoId}`}
                      className="px-4 sm:px-6 py-3 flex items-center justify-between gap-3 border-t border-amber-900/8 dark:border-white/6 royal-row-hover"
                    >
                      <button
                        onClick={() => handleOpenOrAddGlobal(c.coingeckoId)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                      >
                        <TokenLogo symbol={c.symbol} imageUrl={c.imageUrl} size={34} />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#18122B] dark:text-white truncate">
                            {c.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {c.symbol} {c.rank ? `· Rank #${c.rank}` : ''}
                          </div>
                        </div>
                      </button>
                      <button
                        onClick={async () => {
                          if (inWallet) {
                            setSelectedTokenId(inWallet.id);
                          } else {
                            setAddingId(c.coingeckoId);
                            await addGlobalCoin(c.coingeckoId);
                            setAddingId(null);
                          }
                        }}
                        disabled={addingId === c.coingeckoId}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 shrink-0 ${
                          inWallet
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'royal-gold-cta'
                        }`}
                      >
                        {addingId === c.coingeckoId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : inWallet ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>{inWallet ? 'In Vault' : 'Add'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {filteredGlobal.length === 0 && globalLoading ? (
              <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                <span>Loading global cryptocurrency market directory...</span>
              </div>
            ) : (
              filteredGlobal.map((coin, idx) => {
                const up = coin.change24h >= 0;
                const inWallet = walletTokens.find(
                  (t) =>
                    t.coingeckoId === coin.coingeckoId ||
                    (t.symbol === coin.symbol && t.name.toLowerCase() === coin.name.toLowerCase())
                );
                return (
                  <div
                    key={coin.coingeckoId}
                    className="px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 royal-row-hover"
                  >
                    <button
                      onClick={() => handleOpenOrAddGlobal(coin.coingeckoId)}
                      className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                    >
                      <span className="w-7 text-xs font-mono text-amber-800/50 dark:text-amber-300/50 tabular-nums shrink-0">
                        {coin.rank || idx + 1}
                      </span>
                      <TokenLogo symbol={coin.symbol} imageUrl={coin.imageUrl} size={36} />
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-[#18122B] dark:text-[#FAF5E8] truncate">
                          {coin.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {coin.symbol}
                          {coin.marketCapUsd > 0 ? ` · MCap $${(coin.marketCapUsd / 1e9).toFixed(2)}B` : ''}
                        </div>
                      </div>
                    </button>

                    <div className="hidden sm:block">
                      <MiniSparkline data={coin.sparkline} positive={up} width={76} height={24} />
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        onClick={() => handleOpenOrAddGlobal(coin.coingeckoId)}
                        className="text-right tabular-nums"
                      >
                        <div className="text-sm font-semibold text-[#18122B] dark:text-white">
                          {formatTokenPrice(coin.priceUsd, currency, fxRates)}
                        </div>
                        <div
                          className={`text-xs font-semibold inline-flex items-center gap-0.5 ${
                            up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                          }`}
                        >
                          {up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                          <span>
                            {up ? '+' : ''}
                            {coin.change24h.toFixed(2)}%
                          </span>
                        </div>
                      </button>

                      <button
                        onClick={async () => {
                          if (inWallet) {
                            setSelectedTokenId(inWallet.id);
                          } else {
                            setAddingId(coin.coingeckoId);
                            await addGlobalCoin(coin.coingeckoId);
                            setAddingId(null);
                          }
                        }}
                        disabled={addingId === coin.coingeckoId}
                        aria-label={inWallet ? 'In vault' : `Add ${coin.symbol}`}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-all ${
                          inWallet
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/10 dark:border-amber-400/15 text-[#18122B] dark:text-amber-200 hover:border-amber-400/50'
                        }`}
                      >
                        {addingId === coin.coingeckoId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : inWallet ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        <span>{inWallet ? 'Added' : 'Add'}</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            {globalCoins.length > 0 && !search.trim() && (
              <div className="p-4 text-center">
                <button
                  onClick={() => loadGlobalPage(globalPage + 1, true)}
                  disabled={globalLoading}
                  className="px-5 py-2.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-amber-200 inline-flex items-center gap-2 disabled:opacity-50"
                >
                  {globalLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Load Next 100 Global Coins (Page {globalPage + 1})</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-amber-900/8 dark:divide-white/6">
            {filteredWallet.map((tok, idx) => {
              const up = tok.change24h >= 0;
              const hasAlert = priceAlerts.some((a) => a.tokenId === tok.id);
              return (
                <div
                  key={tok.id}
                  className="px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 royal-row-hover"
                >
                  <button
                    onClick={() => setSelectedTokenId(tok.id)}
                    className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                  >
                    <span className="w-5 text-xs font-mono text-amber-800/50 dark:text-amber-300/50 tabular-nums shrink-0">
                      {idx + 1}
                    </span>
                    <TokenLogo
                      symbol={tok.symbol}
                      chainId={tok.chainId}
                      imageUrl={tok.imageUrl}
                      size={36}
                      showChainBadge={!tok.marketOnly}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#18122B] dark:text-[#FAF5E8] truncate">
                        {tok.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {tok.symbol} · {tok.marketOnly ? 'Market Track' : NETWORKS[tok.chainId].shortName}
                        {tok.marketCapUsd > 0 ? ` · MCap $${(tok.marketCapUsd / 1e9).toFixed(1)}B` : ''}
                      </div>
                    </div>
                  </button>

                  <div className="hidden sm:block">
                    <MiniSparkline data={tok.sparkline} positive={up} width={76} height={24} />
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <button onClick={() => setSelectedTokenId(tok.id)} className="text-right tabular-nums">
                      <div className="text-sm font-semibold text-[#18122B] dark:text-white">
                        {formatTokenPrice(tok.priceUsd, currency, fxRates)}
                      </div>
                      <div
                        className={`text-xs font-semibold inline-flex items-center gap-0.5 ${
                          up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                        }`}
                      >
                        {up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        <span>
                          {up ? '+' : ''}
                          {tok.change24h.toFixed(2)}%
                        </span>
                      </div>
                    </button>

                    <button
                      onClick={() => togglePriceAlert(tok.id)}
                      aria-label="Toggle alert"
                      className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                        hasAlert
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'text-slate-400 hover:bg-amber-500/10'
                      }`}
                    >
                      {hasAlert ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
