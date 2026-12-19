import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  BellOff,
  CandlestickChart,
  Check,
  Copy,
  CreditCard,
  Sprout,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { NETWORKS } from '../catalog/seedWallet';
import {
  copyTextSafe,
  formatFiat,
  formatTokenAmount,
  formatTokenPrice,
  shortenAddress,
} from '../utils/cryptoEngine';
import { InteractivePriceChart } from './SparklineChart';
import { TokenLogo } from './TokenLogo';

export function TokenDetailModal() {
  const {
    selectedTokenId,
    setSelectedTokenId,
    walletTokens,
    walletTransactions,
    activeWallet,
    currency,
    fxRates,
    hideBalance,
    priceAlerts,
    togglePriceAlert,
    openSendModal,
    openReceiveModal,
    openBuyModal,
    setActiveTab,
    openTradeTerminal,
    setSelectedTx,
    pushToast,
  } = useWallet();

  const [timeframe, setTimeframe] = useState<'1D' | '1W' | '1M' | '1Y' | 'ALL'>('1D');
  const [chartPoints, setChartPoints] = useState<{ label: string; price: number }[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState<string | null>(null);
  const [hoverPrice, setHoverPrice] = useState<number | null>(null);
  const [copiedContract, setCopiedContract] = useState(false);

  const token = useMemo(
    () => walletTokens.find((t) => t.id === selectedTokenId) || null,
    [walletTokens, selectedTokenId]
  );

  useEffect(() => {
    if (!token || (token.isCustom && !token.coingeckoId)) {
      setChartPoints([]);
      return;
    }
    const daysMap: Record<typeof timeframe, string> = {
      '1D': '1',
      '1W': '7',
      '1M': '30',
      '1Y': '365',
      ALL: 'max',
    };
    let cancelled = false;
    setChartLoading(true);
    setChartError(null);
    const cgQuery = token.coingeckoId ? `&coingeckoId=${encodeURIComponent(token.coingeckoId)}` : '';
    fetch(`/api/chart/${encodeURIComponent(token.id)}?days=${daysMap[timeframe]}${cgQuery}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('Historical chart temporarily unavailable');
        return (await res.json()) as { points: { label: string; price: number }[] };
      })
      .then((json) => {
        if (!cancelled) setChartPoints(json.points || []);
      })
      .catch((err) => {
        if (!cancelled) {
          setChartPoints(token.sparkline.map((p, idx) => ({ label: String(idx), price: p })));
          setChartError(err instanceof Error ? err.message : 'Chart unavailable');
        }
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token?.id, token?.coingeckoId, timeframe]);

  if (!token) return null;

  const net = NETWORKS[token.chainId];
  const assetTxs = walletTransactions.filter((tx) => tx.tokenId === token.id);
  const hasAlert = priceAlerts.some((a) => a.tokenId === token.id);
  const up = token.change24h >= 0;
  const displayPrice = hoverPrice ?? token.priceUsd;
  const addr = activeWallet.addresses[token.chainId];

  const copyContract = async () => {
    if (!token.contractAddress) return;
    const ok = await copyTextSafe(token.contractAddress);
    if (ok) {
      setCopiedContract(true);
      pushToast('Contract address copied');
      setTimeout(() => setCopiedContract(false), 1600);
    } else {
      pushToast('Clipboard blocked — select and copy contract manually', 'info');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-xl bg-white dark:bg-[#0D0B17] rounded-t-2xl sm:rounded-2xl border border-amber-900/15 dark:border-amber-400/25 royal-aura-card max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <TokenLogo
              symbol={token.symbol}
              chainId={token.chainId}
              imageUrl={token.imageUrl}
              size={36}
              showChainBadge={!token.marketOnly}
            />
            <div className="min-w-0">
              <div className="font-display text-xl font-bold text-[#18122B] dark:text-amber-100 truncate">
                {token.name} ({token.symbol})
              </div>
              <div className="text-xs text-slate-500 dark:text-amber-100/60">
                {token.marketOnly
                  ? `Live Market Tracker (${token.nativeChainLabel || token.name})`
                  : `${net.name} · ${net.standard}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => togglePriceAlert(token.id)}
              aria-label="Toggle price alert"
              className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors ${
                hasAlert
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'text-slate-500 hover:bg-amber-500/10'
              }`}
            >
              {hasAlert ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
            </button>
            <button
              onClick={() => setSelectedTokenId(null)}
              aria-label="Close"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-amber-500/10"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-5 space-y-6">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-display text-3xl sm:text-4xl font-bold royal-text-gold tabular-nums">
                {formatTokenPrice(displayPrice, currency, fxRates)}
              </div>
              <div
                className={`text-sm font-semibold tabular-nums ${
                  up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                }`}
              >
                {up ? '+' : ''}
                {token.change24h.toFixed(2)}% (24h)
              </div>
            </div>

            <div className="mt-3 min-h-[176px] flex items-center justify-center">
              {chartLoading ? (
                <span className="text-xs text-slate-400">Loading CoinGecko market chart...</span>
              ) : chartPoints.length >= 2 ? (
                <InteractivePriceChart points={chartPoints} positive={up} onHoverPrice={setHoverPrice} />
              ) : (
                <span className="text-xs text-slate-400">{chartError || 'No chart data available'}</span>
              )}
            </div>

            <div className="mt-2 grid grid-cols-5 gap-1 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123]">
              {(['1D', '1W', '1M', '1Y', 'ALL'] as const).map((tf) => (
                <button
                  key={tf}
                  onClick={() => setTimeframe(tf)}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    timeframe === tf
                      ? 'bg-white dark:bg-[#211B36] text-[#18122B] dark:text-amber-200 shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-[#18122B] dark:hover:text-amber-100'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          {token.marketOnly ? (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
              Tracked live from global markets. {token.name} runs on its own standalone chain ({token.nativeChainLabel || 'Native L1'}) without a mapped ERC20/BEP20/SOL/TRON contract, so direct deposit/send is disabled for safety.
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
              {[
                {
                  label: 'Send',
                  icon: ArrowUpRight,
                  onClick: () => {
                    setSelectedTokenId(null);
                    openSendModal(token.id);
                  },
                },
                {
                  label: 'Receive',
                  icon: ArrowDownLeft,
                  onClick: () => {
                    setSelectedTokenId(null);
                    openReceiveModal(token.id);
                  },
                },
                {
                  label: 'Live Trade',
                  icon: CandlestickChart,
                  onClick: () => {
                    setSelectedTokenId(null);
                    openTradeTerminal(token.id);
                  },
                },
                {
                  label: 'Buy/Sell',
                  icon: CreditCard,
                  onClick: () => {
                    setSelectedTokenId(null);
                    openBuyModal(token.id);
                  },
                },
              ].map((b) => {
                const Icon = b.icon;
                return (
                  <button
                    key={b.label}
                    onClick={b.onClick}
                    className="py-2.5 px-2 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/18 hover:border-amber-400/55 flex flex-col items-center gap-1.5 transition-colors"
                  >
                    <Icon className="w-4 h-4 text-amber-700 dark:text-amber-300" />
                    <span className="text-xs font-semibold text-[#18122B] dark:text-amber-100 whitespace-nowrap">
                      {b.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#141122] border border-amber-900/12 dark:border-amber-400/15 p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Your On-Chain Balance</div>
              <div className="mt-1 text-lg font-bold text-[#18122B] dark:text-amber-100 tabular-nums">
                {formatTokenAmount(token.balance, hideBalance)} {token.symbol}
              </div>
              <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                {addr ? shortenAddress(addr, 8, 6) : 'Not configured for this wallet'}
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-xs text-slate-500 dark:text-slate-400">Value</div>
              <div className="mt-1 text-lg font-bold text-[#18122B] dark:text-white">
                {formatFiat(token.balance * token.priceUsd, currency, hideBalance, fxRates)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-xl border border-amber-900/12 dark:border-amber-400/15 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Market Cap</div>
              <div className="mt-1 font-semibold text-[#18122B] dark:text-white tabular-nums">
                {token.marketCapUsd > 0 ? `$${(token.marketCapUsd / 1e9).toFixed(2)}B` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-amber-900/12 dark:border-amber-400/15 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">24h Volume</div>
              <div className="mt-1 font-semibold text-[#18122B] dark:text-white tabular-nums">
                {token.volume24hUsd > 0 ? `$${(token.volume24hUsd / 1e9).toFixed(2)}B` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-amber-900/12 dark:border-amber-400/15 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">Circulating Supply</div>
              <div className="mt-1 font-semibold text-[#18122B] dark:text-white tabular-nums">
                {token.circulatingSupply}
              </div>
            </div>
            <div className="rounded-xl border border-amber-900/12 dark:border-amber-400/15 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {token.contractAddress ? 'Contract Address' : 'Network'}
              </div>
              {token.contractAddress ? (
                <button
                  onClick={copyContract}
                  className="mt-1 inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-amber-700 dark:text-amber-300"
                >
                  <span>{shortenAddress(token.contractAddress, 6, 4)}</span>
                  {copiedContract ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              ) : (
                <div className="mt-1 font-semibold text-[#18122B] dark:text-white">{net.name}</div>
              )}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold text-[#18122B] dark:text-amber-100 mb-2">
              {token.symbol} Transaction History
            </h3>
            {assetTxs.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-amber-900/15 dark:border-amber-400/15 rounded-xl">
                No {token.symbol} transactions found yet for this address.
              </div>
            ) : (
              <div className="divide-y divide-amber-900/8 dark:divide-white/8 border border-amber-900/12 dark:border-amber-400/15 rounded-xl overflow-hidden">
                {assetTxs.map((tx) => {
                  const isIncoming = tx.type === 'receive' || tx.type === 'buy';
                  const typeLabel =
                    tx.type === 'buy'
                      ? 'Card Buy'
                      : tx.type === 'sell'
                      ? 'Card Sell'
                      : tx.type;
                  return (
                    <button
                      key={tx.id}
                      onClick={() => setSelectedTx(tx)}
                      className="w-full px-4 py-3 flex items-center justify-between text-left royal-row-hover gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold capitalize text-[#18122B] dark:text-white truncate">
                          {typeLabel}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {new Date(tx.timestamp).toLocaleString()} · {tx.status}
                        </div>
                      </div>
                      <div className="text-right tabular-nums shrink-0">
                        <div
                          className={`text-sm font-semibold ${
                            isIncoming
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-[#18122B] dark:text-amber-100'
                          }`}
                        >
                          {isIncoming ? '+' : ''}
                          {formatTokenAmount(tx.amount, hideBalance)} {tx.tokenSymbol}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {formatFiat(tx.fiatValueUsd, currency, hideBalance, fxRates)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
