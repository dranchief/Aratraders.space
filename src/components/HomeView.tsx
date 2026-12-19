import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CandlestickChart,
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import { ChainId } from '../types/wallet';
import {
  copyTextSafe,
  formatFiat,
  formatTokenAmount,
  formatTokenPrice,
  shortenAddress,
} from '../utils/cryptoEngine';
import { useTranslations } from '../utils/i18n';
import { MiniSparkline } from './SparklineChart';
import { TokenLogo } from './TokenLogo';

export function HomeView({
  onOpenWalletManager,
}: {
  onOpenWalletManager: () => void;
}) {
  const {
    activeWallet,
    walletTokens,
    walletNfts,
    walletTransactions,
    totalBalanceUsd,
    portfolioChange24hUsd,
    portfolioChange24hPct,
    currency,
    fxRates,
    hideBalance,
    toggleHideBalance,
    language,
    marketSource,
    marketError,
    lastSyncedAt,
    refreshLive,
    openSendModal,
    openReceiveModal,
    openBuyModal,
    setActiveTab,
    setSelectedTokenId,
    setSelectedTx,
    toggleTokenEnabled,
    addCustomToken,
    addGlobalCoin,
    pushToast,
  } = useWallet();

  const t = useTranslations(language);
  const [subTab, setSubTab] = useState<'crypto' | 'nfts' | 'activity'>('crypto');
  const [searchQuery, setSearchQuery] = useState('');
  const [networkFilter, setNetworkFilter] = useState<ChainId | 'all'>('all');
  const [manageOpen, setManageOpen] = useState(false);
  const [manageSearch, setManageSearch] = useState('');
  const [customOpen, setCustomOpen] = useState(false);

  const [customChain, setCustomChain] = useState<ChainId>('ethereum');
  const [customContract, setCustomContract] = useState('');
  const [customName, setCustomName] = useState('');
  const [customSymbol, setCustomSymbol] = useState('');
  const [customDecimals, setCustomDecimals] = useState('18');
  const [customPriceUsd, setCustomPriceUsd] = useState<number>(0);
  const [customChange24h, setCustomChange24h] = useState<number>(0);
  const [inspectingContract, setInspectingContract] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [globalSearchResults, setGlobalSearchResults] = useState<
    Array<{ coingeckoId: string; name: string; symbol: string; rank: number | null; imageUrl?: string }>
  >([]);
  const [globalSearching, setGlobalSearching] = useState(false);
  const [addingCgId, setAddingCgId] = useState<string | null>(null);

  useEffect(() => {
    const q = manageSearch.trim();
    if (!manageOpen || customOpen || q.length < 2) {
      setGlobalSearchResults([]);
      setGlobalSearching(false);
      return;
    }
    let cancelled = false;
    setGlobalSearching(true);
    const timer = setTimeout(() => {
      fetch(`/api/markets/search?q=${encodeURIComponent(q)}`)
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results?: typeof globalSearchResults }) => {
          if (!cancelled) setGlobalSearchResults(data.results || []);
        })
        .catch(() => {
          if (!cancelled) setGlobalSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setGlobalSearching(false);
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [manageSearch, manageOpen, customOpen]);

  const enabledTokens = useMemo(() => {
    return walletTokens
      .filter((tok) => tok.enabled)
      .filter((tok) => (networkFilter === 'all' ? true : tok.chainId === networkFilter))
      .filter((tok) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.toLowerCase();
        return tok.symbol.toLowerCase().includes(q) || tok.name.toLowerCase().includes(q);
      })
      .sort((a, b) => b.balance * b.priceUsd - a.balance * a.priceUsd);
  }, [walletTokens, networkFilter, searchQuery]);

  const manageList = useMemo(() => {
    const q = manageSearch.trim().toLowerCase();
    if (!q) return walletTokens;
    return walletTokens.filter(
      (tok) =>
        tok.symbol.toLowerCase().includes(q) ||
        tok.name.toLowerCase().includes(q) ||
        NETWORKS[tok.chainId].name.toLowerCase().includes(q)
    );
  }, [walletTokens, manageSearch]);

  const allocationSlices = useMemo(() => {
    if (totalBalanceUsd <= 0) return [];
    const funded = enabledTokens
      .map((tok) => ({
        id: tok.id,
        symbol: tok.symbol,
        usd: tok.balance * tok.priceUsd,
        color: NETWORKS[tok.chainId].color,
      }))
      .filter((x) => x.usd > 0)
      .sort((a, b) => b.usd - a.usd);
    const top = funded.slice(0, 5);
    const restUsd = funded.slice(5).reduce((s, x) => s + x.usd, 0);
    const slices = top.map((x) => ({
      ...x,
      pct: Math.max(2, (x.usd / totalBalanceUsd) * 100),
    }));
    if (restUsd > 0) {
      slices.push({
        id: 'other',
        symbol: 'Other',
        usd: restUsd,
        color: '#8B5CF6',
        pct: Math.max(2, (restUsd / totalBalanceUsd) * 100),
      });
    }
    return slices;
  }, [enabledTokens, totalBalanceUsd]);

  const quickAddresses = useMemo(
    () =>
      [
        { key: 'ethereum', label: 'EVM (ETH/BSC/POL/ARB)', addr: activeWallet.addresses.ethereum },
        { key: 'bitcoin', label: 'Bitcoin (SegWit)', addr: activeWallet.addresses.bitcoin },
        { key: 'solana', label: 'Solana (SPL)', addr: activeWallet.addresses.solana },
        { key: 'tron', label: 'TRON (TRC20)', addr: activeWallet.addresses.tron },
      ].filter((a) => Boolean(a.addr)),
    [activeWallet.addresses]
  );

  const copyAddress = async (key: string, label: string, addr: string) => {
    const ok = await copyTextSafe(addr);
    if (ok) {
      setCopiedKey(key);
      pushToast(`Copied ${label} address`);
      setTimeout(() => setCopiedKey(null), 1600);
    } else {
      pushToast(`Clipboard blocked — select and copy ${label} address manually`, 'info');
    }
  };

  const handleInspectContract = async (addrOverride?: string) => {
    const addr = (addrOverride ?? customContract).trim();
    if (!addr) return;
    setInspectingContract(true);
    try {
      const res = await fetch('/api/chain/inspect-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chainId: customChain, contractAddress: addr }),
      });
      const data = (await res.json()) as {
        name?: string;
        symbol?: string;
        decimals?: number;
        priceUsd?: number;
        change24h?: number;
        error?: string;
      };
      if (!res.ok || !data.symbol) {
        pushToast(data.error || 'Could not detect contract metadata on-chain', 'error');
        return;
      }
      setCustomName(data.name || data.symbol);
      setCustomSymbol(data.symbol);
      setCustomDecimals(String(data.decimals ?? 18));
      setCustomPriceUsd(data.priceUsd || 0);
      setCustomChange24h(data.change24h || 0);
      pushToast(`Detected ${data.symbol} (${data.name}) on ${NETWORKS[customChain].name}`);
    } catch {
      pushToast('Failed to inspect contract on RPC', 'error');
    } finally {
      setInspectingContract(false);
    }
  };

  const handleAddCustomToken = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customContract.trim() || !customName.trim() || !customSymbol.trim()) {
      pushToast('Please fill all custom token fields', 'error');
      return;
    }
    addCustomToken({
      chainId: customChain,
      contractAddress: customContract,
      name: customName,
      symbol: customSymbol,
      decimals: Number(customDecimals) || 18,
      priceUsd: customPriceUsd,
      change24h: customChange24h,
    });
    setCustomContract('');
    setCustomName('');
    setCustomSymbol('');
    setCustomPriceUsd(0);
    setCustomChange24h(0);
    setCustomOpen(false);
  };

  const isPositive = portfolioChange24hUsd >= 0;

  return (
    <div className="space-y-6">
      {!activeWallet.backedUp && activeWallet.type === 'mnemonic' && (
        <div className="flex items-center justify-between gap-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <ShieldAlert className="w-5 h-5 text-amber-500 shrink-0" />
            <p className="text-sm font-medium text-amber-900 dark:text-amber-100 truncate">
              {t.backupNotice}
            </p>
          </div>
          <button
            onClick={onOpenWalletManager}
            className="px-3.5 py-1.5 rounded-xl royal-gold-cta text-xs font-bold whitespace-nowrap shrink-0"
          >
            {t.backupNow}
          </button>
        </div>
      )}

      {marketError && (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/25 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3">
          <span>{marketError}</span>
          <button onClick={() => refreshLive()} className="font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {/* SOVEREIGN TREASURY CHAMBER (BLACK DIAMOND & 24K GOLD HERO) */}
      <section className="relative rounded-2xl overflow-hidden bg-white dark:bg-[#0C0A15] royal-aura-card">
        <img
          src="/src/assets/images/royal_vault_backdrop_1796739804993.jpg"
          alt="Obsidian marble and gold vault texture"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-12 dark:opacity-55 pointer-events-none select-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#FAF8F4]/92 via-white/88 to-[#F5EFE3]/94 dark:from-[#080610]/88 dark:via-[#0E0B1A]/75 dark:to-[#07050E]/92 pointer-events-none"
        />

        <div className="relative z-10 p-6 sm:p-8 grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-7 items-stretch">
          {/* LEFT: ROYAL SERIF NET WORTH & GILDED COMMAND KEYS */}
          <div className="flex flex-col justify-between gap-7">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-amber-800/80 dark:text-amber-200/70">
                <span>{t.totalBalance}</span>
                <span className="tabular-nums font-mono text-[11px]">
                  {marketSource ? `${marketSource} Live` : 'Connecting'}
                  {lastSyncedAt ? ` · ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}
                </span>
              </div>

              <div className="mt-2.5 flex items-center gap-3">
                <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight royal-text-gold tabular-nums">
                  {formatFiat(totalBalanceUsd, currency, hideBalance, fxRates)}
                </h1>
                <button
                  onClick={toggleHideBalance}
                  aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                  className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center text-slate-500 dark:text-amber-200/70 hover:text-amber-700 dark:hover:text-amber-200 hover:bg-amber-500/10 transition-colors"
                >
                  {hideBalance ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>

              <div className="mt-2 flex items-center gap-2 text-xs font-semibold tabular-nums">
                <span className={isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                  {isPositive ? '+' : ''}
                  {formatFiat(portfolioChange24hUsd, currency, hideBalance, fxRates)} ({isPositive ? '+' : ''}
                  {portfolioChange24hPct.toFixed(2)}%)
                </span>
                <span className="text-slate-400 dark:text-slate-500 font-normal">24h performance</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                {
                  label: t.send,
                  sub: 'Broadcast Tx',
                  icon: ArrowUpRight,
                  primary: true,
                  onClick: () => openSendModal(),
                },
                {
                  label: t.receive,
                  sub: 'Deposit QR',
                  icon: ArrowDownLeft,
                  primary: false,
                  onClick: () => openReceiveModal(),
                },
                {
                  label: t.buySell,
                  sub: 'Fiat Gateways',
                  icon: CreditCard,
                  primary: false,
                  onClick: () => openBuyModal(),
                },
                {
                  label: 'Live Trade',
                  sub: 'Charts & 0x DEX',
                  icon: CandlestickChart,
                  primary: false,
                  onClick: () => setActiveTab('swap'),
                },
              ].map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.label}
                    onClick={act.onClick}
                    className={`p-3.5 rounded-xl text-left transition-all flex flex-col justify-between gap-2.5 ${
                      act.primary
                        ? 'royal-gold-cta'
                        : 'bg-white/80 dark:bg-[#131020]/85 backdrop-blur-md border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#FAF5E8] hover:border-amber-500/50 dark:hover:shadow-[0_0_24px_-8px_rgba(212,175,55,0.45)]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        act.primary ? 'text-[#120D05]' : 'text-amber-700 dark:text-amber-300'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-bold whitespace-nowrap">{act.label}</div>
                      <div
                        className={`text-[11px] whitespace-nowrap ${
                          act.primary ? 'text-[#120D05]/75' : 'text-slate-500 dark:text-amber-100/60'
                        }`}
                      >
                        {act.sub}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* RIGHT: EXPOSURE SPECTRUM & QUICK DEPOSIT VAULTS */}
          <div className="rounded-xl bg-white/75 dark:bg-[#0E0B18]/80 backdrop-blur-md border border-amber-900/12 dark:border-amber-400/18 p-5 flex flex-col justify-between gap-5">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#18122B] dark:text-amber-100">
                  Chain Exposure
                </span>
                <span className="text-slate-500 dark:text-amber-200/60 tabular-nums">
                  {enabledTokens.length} active assets
                </span>
              </div>

              {allocationSlices.length > 0 ? (
                <div className="mt-3 space-y-2.5">
                  <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200/80 dark:bg-[#1A152B] gap-0.5 p-0.5">
                    {allocationSlices.map((s) => (
                      <div
                        key={s.id}
                        className="rounded-full"
                        style={{ width: `${s.pct}%`, backgroundColor: s.color }}
                        title={`${s.symbol} (${s.pct.toFixed(1)}%)`}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
                    {allocationSlices.map((s) => (
                      <span
                        key={s.id}
                        className="inline-flex items-center gap-1.5 text-slate-700 dark:text-amber-100/85"
                      >
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
                        <span className="font-semibold">{s.symbol}</span>
                        <span className="text-slate-400">{s.pct.toFixed(1)}%</span>
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-slate-500 dark:text-amber-100/60">
                  Receive crypto on any derived vault address below to illuminate live portfolio exposure.
                </p>
              )}
            </div>

            <div className="space-y-2 pt-3 border-t border-amber-900/10 dark:border-amber-400/14">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#18122B] dark:text-amber-100">
                  Quick Deposit Vaults
                </span>
                <button
                  onClick={onOpenWalletManager}
                  className="text-amber-700 dark:text-amber-300 font-semibold hover:underline"
                >
                  {activeWallet.name}
                </button>
              </div>
              <div className="space-y-1.5">
                {quickAddresses.map((item) => (
                  <button
                    key={item.key}
                    onClick={() => copyAddress(item.key, item.label, item.addr)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F7F3EA] dark:bg-[#161224] hover:bg-[#EFE8D8] dark:hover:bg-[#1F1A33] border border-amber-900/10 dark:border-amber-400/12 flex items-center justify-between gap-3 text-xs transition-colors"
                  >
                    <span className="font-medium text-slate-700 dark:text-amber-100/80 truncate">
                      {item.label}
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[#18122B] dark:text-amber-200 shrink-0">
                      <span>{shortenAddress(item.addr, 6, 4)}</span>
                      {copiedKey === item.key ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-amber-600/70 dark:text-amber-300/70" />
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ROYAL VAULT ASSET LEDGER */}
      <section className="rounded-2xl bg-white dark:bg-[#0D0B17] border border-amber-900/12 dark:border-amber-400/15 overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-amber-900/10 dark:border-amber-400/12 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
            {(
              [
                { id: 'crypto', label: t.crypto },
                { id: 'nfts', label: `${t.nfts} (${walletNfts.length})` },
                { id: 'activity', label: `Activity (${walletTransactions.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  subTab === tab.id
                    ? 'bg-white dark:bg-[#211B36] text-[#18122B] dark:text-amber-200 shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {subTab === 'crypto' && (
            <button
              onClick={() => setManageOpen(true)}
              className="min-h-[38px] px-4 py-2 rounded-xl text-xs font-bold royal-gold-cta inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Manage 15,000+ Coins</span>
            </button>
          )}
        </div>

        {subTab === 'crypto' && (
          <div className="px-4 sm:px-6 py-3 border-b border-amber-900/8 dark:border-amber-400/10 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-amber-700/60 dark:text-amber-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchTokens}
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/10 dark:border-amber-400/12 text-xs text-[#18122B] dark:text-[#FAF5E8] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {(['all', 'ethereum', 'bitcoin', 'bsc', 'solana', 'tron', 'ton', 'polygon'] as const).map(
                (cid) => (
                  <button
                    key={cid}
                    onClick={() => setNetworkFilter(cid)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      networkFilter === cid
                        ? 'bg-[#18122B] text-amber-200 dark:bg-amber-400/20 dark:text-amber-200 border border-amber-400/30'
                        : 'bg-[#F5F1E8] dark:bg-[#151123] text-slate-600 dark:text-slate-300 hover:bg-amber-500/10'
                    }`}
                  >
                    {cid === 'all' ? t.allNetworks : NETWORKS[cid].shortName}
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* ASSET LEDGER ROWS */}
        {subTab === 'crypto' && (
          <div>
            <div className="hidden md:grid grid-cols-[1.6fr_0.9fr_100px_1fr_1fr] px-6 py-2.5 border-b border-amber-900/8 dark:border-amber-400/10 text-[11px] font-semibold text-amber-900/55 dark:text-amber-200/50">
              <span>Asset</span>
              <span>Network</span>
              <span>7D Trend</span>
              <span className="text-right">Spot Price</span>
              <span className="text-right">Balance & Value</span>
            </div>

            <div className="divide-y divide-amber-900/8 dark:divide-white/6">
              {enabledTokens.map((tok) => {
                const net = NETWORKS[tok.chainId];
                const fiatVal = tok.balance * tok.priceUsd;
                const up = tok.change24h >= 0;
                return (
                  <button
                    key={tok.id}
                    onClick={() => setSelectedTokenId(tok.id)}
                    className="w-full px-4 sm:px-6 py-3.5 flex md:grid md:grid-cols-[1.6fr_0.9fr_100px_1fr_1fr] items-center justify-between gap-3 royal-row-hover text-left"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <TokenLogo
                        symbol={tok.symbol}
                        chainId={tok.chainId}
                        imageUrl={tok.imageUrl}
                        size={36}
                        showChainBadge={!tok.marketOnly}
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-[#18122B] dark:text-[#FAF5E8] truncate">
                          {tok.symbol}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {tok.name}
                        </div>
                      </div>
                    </div>

                    <div className="hidden md:block text-xs text-slate-500 dark:text-slate-400 truncate">
                      {tok.marketOnly ? 'Market Track' : `${net.name} · ${net.standard}`}
                    </div>

                    <div className="hidden md:flex items-center">
                      <MiniSparkline data={tok.sparkline} positive={up} width={76} height={24} />
                    </div>

                    <div className="hidden md:block text-right tabular-nums">
                      <div className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                        {formatTokenPrice(tok.priceUsd, currency, fxRates)}
                      </div>
                      {tok.priceUsd > 0 && (
                        <div
                          className={`text-xs font-semibold ${
                            up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                          }`}
                        >
                          {up ? '+' : ''}
                          {tok.change24h.toFixed(2)}%
                        </div>
                      )}
                    </div>

                    <div className="text-right tabular-nums shrink-0">
                      <div className="font-bold text-sm text-[#18122B] dark:text-amber-100">
                        {formatTokenAmount(tok.balance, hideBalance)} {tok.symbol}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {formatFiat(fiatVal, currency, hideBalance, fxRates)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-4 border-t border-amber-900/8 dark:border-white/6 flex flex-wrap items-center justify-center gap-4">
              <button
                onClick={() => setManageOpen(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:underline py-1 px-3"
              >
                <Plus className="w-4 h-4" />
                <span>Add Any Coin or Smart Contract</span>
              </button>
            </div>
          </div>
        )}

        {subTab === 'nfts' && (
          <div className="py-12 px-6 text-center space-y-2">
            <p className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8]">
              No NFT collectibles detected on this address
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              Collectibles appear automatically when real ERC-721 or SPL NFTs exist on-chain.
            </p>
          </div>
        )}

        {subTab === 'activity' && (
          <div className="divide-y divide-amber-900/8 dark:divide-white/6">
            {walletTransactions.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-2">
                <p className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8]">
                  No on-chain transactions found
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  Live explorer checks run across Blockscout, Mempool.space, Solana RPC, and TronGrid for your active addresses.
                </p>
              </div>
            ) : (
              walletTransactions.map((tx) => {
                const incoming = tx.type === 'receive' || tx.type === 'buy';
                return (
                  <button
                    key={tx.id}
                    onClick={() => setSelectedTx(tx)}
                    className="w-full px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 royal-row-hover text-left"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <TokenLogo symbol={tx.tokenSymbol} chainId={tx.chainId} size={36} />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#18122B] dark:text-[#FAF5E8] capitalize truncate">
                          {tx.type === 'buy'
                            ? `Card Buy ${tx.tokenSymbol}`
                            : tx.type === 'sell'
                            ? `Card Sell ${tx.tokenSymbol}`
                            : `${tx.type} ${tx.tokenSymbol}`}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {NETWORKS[tx.chainId].name} · {new Date(tx.timestamp).toLocaleString()}
                        </div>
                      </div>
                    </div>
                    <div className="text-right tabular-nums shrink-0">
                      <div
                        className={`text-sm font-semibold ${
                          incoming ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#18122B] dark:text-amber-100'
                        }`}
                      >
                        {incoming ? '+' : ''}
                        {formatTokenAmount(tx.amount, hideBalance)} {tx.tokenSymbol}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {formatFiat(tx.fiatValueUsd, currency, hideBalance, fxRates)}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </section>

      {/* MANAGE CRYPTO & ADD CUSTOM TOKEN MODAL */}
      {manageOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white dark:bg-[#0D0B17] rounded-t-2xl sm:rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#18122B] dark:text-amber-100">
                {customOpen ? 'Add Custom Contract Token' : 'Manage Global Crypto Assets'}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCustomOpen(!customOpen)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/25"
                >
                  {customOpen ? 'Back to Search' : '+ Custom Token'}
                </button>
                <button
                  onClick={() => {
                    setManageOpen(false);
                    setCustomOpen(false);
                  }}
                  aria-label="Close"
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-amber-500/10"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {customOpen ? (
              <form onSubmit={handleAddCustomToken} className="p-5 space-y-4 overflow-y-auto">
                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Network
                  </label>
                  <select
                    value={customChain}
                    onChange={(e) => setCustomChain(e.target.value as ChainId)}
                    className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm text-[#18122B] dark:text-white focus:outline-none"
                  >
                    {Object.values(NETWORKS).map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.name} ({n.standard})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                      Contract Address
                    </label>
                    <button
                      type="button"
                      onClick={() => handleInspectContract()}
                      disabled={inspectingContract || !customContract.trim()}
                      className="text-xs font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1 disabled:opacity-40"
                    >
                      {inspectingContract ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>{inspectingContract ? 'Reading Chain...' : 'Auto-Detect On-Chain'}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={customContract}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomContract(val);
                      if (/^0x[a-fA-F0-9]{40}$/.test(val.trim())) {
                        handleInspectContract(val.trim());
                      }
                    }}
                    placeholder="Paste 0x..., TR..., or Solana Mint"
                    className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm font-mono text-[#18122B] dark:text-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      Name
                    </label>
                    <input
                      type="text"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      placeholder="e.g. Chainlink"
                      className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm text-[#18122B] dark:text-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      Symbol
                    </label>
                    <input
                      type="text"
                      value={customSymbol}
                      onChange={(e) => setCustomSymbol(e.target.value)}
                      placeholder="e.g. LINK"
                      className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm text-[#18122B] dark:text-white focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Decimals
                  </label>
                  <input
                    type="number"
                    value={customDecimals}
                    onChange={(e) => setCustomDecimals(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/15 text-sm text-[#18122B] dark:text-white focus:outline-none"
                  />
                </div>

                <button type="submit" className="w-full h-12 rounded-xl royal-gold-cta font-bold text-sm">
                  Save & Sync On-Chain Balance
                </button>
              </form>
            ) : (
              <>
                <div className="p-4 border-b border-amber-900/10 dark:border-amber-400/12">
                  <div className="relative">
                    <Search className="w-4 h-4 text-amber-700/60 dark:text-amber-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={manageSearch}
                      onChange={(e) => setManageSearch(e.target.value)}
                      placeholder="Search 15,000+ coins worldwide (e.g. ADA, LINK, SHIB, SUI)..."
                      className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] text-sm text-[#18122B] dark:text-white focus:outline-none"
                    />
                  </div>
                </div>
                <div className="divide-y divide-amber-900/8 dark:divide-white/6 overflow-y-auto flex-1">
                  {manageList.map((tok) => (
                    <div key={tok.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <TokenLogo
                          symbol={tok.symbol}
                          chainId={tok.chainId}
                          imageUrl={tok.imageUrl}
                          size={34}
                          showChainBadge={!tok.marketOnly}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#18122B] dark:text-white truncate">
                            {tok.symbol} · {tok.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {tok.marketOnly
                              ? `Market Tracker (${tok.nativeChainLabel || tok.name})`
                              : `${NETWORKS[tok.chainId].name} (${NETWORKS[tok.chainId].standard})`}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={tok.enabled}
                        onClick={() => toggleTokenEnabled(tok.id)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 ${
                          tok.enabled ? 'bg-amber-600 dark:bg-amber-400' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            tok.enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  ))}

                  {manageSearch.trim().length >= 2 && (
                    <div className="bg-[#FAF8F4] dark:bg-white/[0.02]">
                      <div className="px-5 py-2.5 text-xs font-semibold text-amber-800/70 dark:text-amber-200/70 flex items-center justify-between">
                        <span>All World Crypto Results</span>
                        {globalSearching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      </div>
                      {globalSearchResults.length === 0 && !globalSearching ? (
                        <div className="px-5 py-4 text-xs text-slate-500">
                          No additional coins matched "{manageSearch}". Paste any contract address in + Custom Token.
                        </div>
                      ) : (
                        globalSearchResults.map((coin) => {
                          const alreadyAdded = walletTokens.some(
                            (t) =>
                              t.coingeckoId === coin.coingeckoId ||
                              (t.symbol === coin.symbol && t.name.toLowerCase() === coin.name.toLowerCase())
                          );
                          return (
                            <div
                              key={coin.coingeckoId}
                              className="px-5 py-3 flex items-center justify-between gap-3 border-t border-amber-900/8 dark:border-white/6"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <TokenLogo symbol={coin.symbol} imageUrl={coin.imageUrl} size={32} />
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-[#18122B] dark:text-white truncate">
                                    {coin.symbol} · {coin.name}
                                  </div>
                                  <div className="text-xs text-slate-500 dark:text-slate-400">
                                    {coin.rank ? `Rank #${coin.rank} · ` : ''}Global Directory
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={alreadyAdded || addingCgId === coin.coingeckoId}
                                onClick={async () => {
                                  setAddingCgId(coin.coingeckoId);
                                  await addGlobalCoin(coin.coingeckoId);
                                  setAddingCgId(null);
                                }}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 inline-flex items-center gap-1 ${
                                  alreadyAdded
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'royal-gold-cta'
                                }`}
                              >
                                {addingCgId === coin.coingeckoId ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : alreadyAdded ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <Plus className="w-3.5 h-3.5" />
                                )}
                                <span>{alreadyAdded ? 'Added' : 'Add'}</span>
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
