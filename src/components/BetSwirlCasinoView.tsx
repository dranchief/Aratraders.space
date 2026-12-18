import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Coins,
  Copy,
  Dices,
  ExternalLink,
  Grid3X3,
  History,
  Info,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Triangle,
  Wallet,
} from 'lucide-react';
import { BP_VALUE, COINTOSS_FACE, Dice, GAS_TOKEN_ADDRESS, Roulette, type DiceNumber, type KenoConfiguration, type RouletteNumber } from '@betswirl/sdk-core';
import type { Address } from 'viem';
import { useWallet } from '../context/WalletContext';
import {
  BETSWIRL_BANK_CONTRACT,
  BETSWIRL_CHAIN_MAP,
  BETSWIRL_DEFAULT_AFFILIATE,
  BETSWIRL_SUPPORTED_CHAINS,
  FALLBACK_KENO_MULTIPLIER_TABLE,
  ROULETTE_BLACK_NUMBERS,
  ROULETTE_RED_NUMBERS,
  computeTargetMultiplierBp,
  connectExternalEvmWallet,
  deriveSafeWalletEvmAccount,
  executeBetSwirlOnChainPlay,
  fetchBetSwirlKenoConfig,
  fetchBetSwirlLiveQuote,
  fetchBetSwirlWalletBalances,
  getPlinkoConfigs,
  getWheelConfigs,
  simulateBetSwirlPreviewPlay,
  type BetSwirlBankToken,
  type BetSwirlExternalEvmWallet,
  type BetSwirlGameId,
  type BetSwirlLiveQuote,
  type BetSwirlPlayResult,
  type BetSwirlStatusResponse,
  type BetSwirlSupportedChainId,
} from '../utils/betswirlEvmEngine';

const BETSWIRL_GAMES: Array<{
  id: BetSwirlGameId;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'coin-toss', label: 'CoinToss', shortDesc: '50/50 · 1.93×', icon: Coins },
  { id: 'dice', label: 'Dice', shortDesc: 'Roll 1–100', icon: Dices },
  { id: 'roulette', label: 'Roulette', shortDesc: '0–36 · 35×', icon: Target },
  { id: 'keno', label: 'Keno', shortDesc: '1–40 Balls', icon: Grid3X3 },
  { id: 'wheel', label: 'Wheel', shortDesc: 'Spin 3.1×', icon: Sparkles },
  { id: 'plinko', label: 'Plinko', shortDesc: 'Up to 104×', icon: Triangle },
];

const DEFAULT_STAKE_BY_SYMBOL = (symbol: string, isNative: boolean): number => {
  if (/USDC|USDT|DAI/i.test(symbol)) return 1;
  if (/POL|MATIC/i.test(symbol)) return 1;
  if (/AVAX/i.test(symbol)) return 0.05;
  if (/BNB/i.test(symbol)) return 0.005;
  if (isNative) return 0.001; // ETH on Base / Arbitrum
  return 1;
};

const STAKE_STEP_BY_SYMBOL = (symbol: string, isNative: boolean): number => {
  if (/USDC|USDT|DAI/i.test(symbol)) return 0.5;
  if (/POL|MATIC/i.test(symbol)) return 0.5;
  if (/AVAX/i.test(symbol)) return 0.02;
  if (/BNB/i.test(symbol)) return 0.002;
  if (isNative) return 0.0005;
  return 0.5;
};

const HISTORY_STORAGE_KEY = 'safewallet_betswirl_history_v1';

export const BetSwirlCasinoView: React.FC = () => {
  const { activeWallet, pushToast } = useWallet();

  // Chain & Mode state
  const [chainId, setChainId] = useState<BetSwirlSupportedChainId>(8453);
  const [mode, setMode] = useState<'real' | 'preview'>('real');
  const [activeGame, setActiveGame] = useState<BetSwirlGameId>('coin-toss');
  const [bottomTab, setBottomTab] = useState<'history' | 'wallet'>('history');

  // Signer state
  const [signerMode, setSignerMode] = useState<'safewallet' | 'external'>('safewallet');
  const [externalWallet, setExternalWallet] = useState<BetSwirlExternalEvmWallet | null>(null);
  const [connectingExternal, setConnectingExternal] = useState(false);

  // Live BetSwirl telemetry & balances
  const [statusData, setStatusData] = useState<BetSwirlStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [selectedTokenAddr, setSelectedTokenAddr] = useState<string>(GAS_TOKEN_ADDRESS.toLowerCase());
  const [nativeBalance, setNativeBalance] = useState<number>(0);
  const [tokenBalances, setTokenBalances] = useState<Record<string, number>>({});
  const [loadingBalances, setLoadingBalances] = useState(false);
  const [previewBalance, setPreviewBalance] = useState<number>(100);

  // Live quote (VRF cost + BetSwirl Bank maxBetAmount)
  const [liveQuote, setLiveQuote] = useState<BetSwirlLiveQuote | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [kenoConfig, setKenoConfig] = useState<KenoConfiguration | null>(null);

  // Stake & Game-specific controls
  const [stakeInput, setStakeInput] = useState<string>('0.001');
  const [coinFace, setCoinFace] = useState<COINTOSS_FACE>(COINTOSS_FACE.HEADS);
  const [diceCap, setDiceCap] = useState<number>(50);
  const [rouletteNumbers, setRouletteNumbers] = useState<number[]>(ROULETTE_RED_NUMBERS);
  const [roulettePreset, setRoulettePreset] = useState<string>('red');
  const [showRouletteGrid, setShowRouletteGrid] = useState<boolean>(false);
  const [kenoBalls, setKenoBalls] = useState<number[]>([7, 14, 21, 28, 35]);
  const [wheelConfigIndex, setWheelConfigIndex] = useState<number>(0);
  const [plinkoConfigIndex, setPlinkoConfigIndex] = useState<number>(0);

  // Execution & visual animation state
  const [playing, setPlaying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [lastResult, setLastResult] = useState<BetSwirlPlayResult | null>(null);
  const [wheelRotation, setWheelRotation] = useState<number>(0);
  const [copiedAddr, setCopiedAddr] = useState(false);

  const [history, setHistory] = useState<BetSwirlPlayResult[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(0, 30);
      }
    } catch {
      // ignore
    }
    return [];
  });

  const quoteReqIdRef = useRef(0);

  const chainConfig = BETSWIRL_CHAIN_MAP[chainId];

  const safeWalletEvmAccount = useMemo(() => {
    if (!activeWallet) return null;
    return deriveSafeWalletEvmAccount({
      type: activeWallet.type,
      mnemonic: activeWallet.mnemonic,
      privateKey: activeWallet.privateKey,
    });
  }, [activeWallet]);

  const activeEvmAddress: Address | null = useMemo(() => {
    if (signerMode === 'external' && externalWallet) return externalWallet.address;
    if (safeWalletEvmAccount) return safeWalletEvmAccount.address;
    const addr = activeWallet?.addresses?.ethereum;
    return addr && /^0x[a-fA-F0-9]{40}$/.test(addr) ? (addr as Address) : null;
  }, [signerMode, externalWallet, safeWalletEvmAccount, activeWallet]);

  const activeTokens = useMemo<BetSwirlBankToken[]>(() => {
    if (statusData?.tokens && statusData.tokens.length > 0) return statusData.tokens;
    return [
      {
        address: GAS_TOKEN_ADDRESS,
        symbol: chainConfig.nativeSymbol,
        name: `${chainConfig.name} ${chainConfig.nativeSymbol}`,
        decimals: chainConfig.nativeDecimals,
        isNative: true,
        allowed: true,
        paused: false,
        balanceRiskPercent: 5,
        bankrollLiquidity: 0,
        bankrollLiquidityFormatted: '0',
      },
    ];
  }, [statusData, chainConfig]);

  const selectedToken = useMemo<BetSwirlBankToken>(() => {
    return (
      activeTokens.find((t) => t.address.toLowerCase() === selectedTokenAddr.toLowerCase()) ||
      activeTokens[0]
    );
  }, [activeTokens, selectedTokenAddr]);

  const wheelConfigs = useMemo(() => getWheelConfigs(chainId), [chainId]);
  const plinkoConfigs = useMemo(() => getPlinkoConfigs(chainId), [chainId]);
  const activeWheelConfig = wheelConfigs[wheelConfigIndex] || wheelConfigs[0];
  const activePlinkoConfig = plinkoConfigs[plinkoConfigIndex] || plinkoConfigs[0];

  const selectedGamePaused = useMemo(() => {
    return statusData?.games?.find((g) => g.id === activeGame)?.paused ?? false;
  }, [statusData, activeGame]);

  const parsedStake = useMemo(() => {
    const n = Number(stakeInput);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [stakeInput]);

  const activeWalletTokenBalance = useMemo(() => {
    if (mode === 'preview') return previewBalance;
    return tokenBalances[selectedToken.address.toLowerCase()] ?? 0;
  }, [mode, previewBalance, tokenBalances, selectedToken.address]);

  const targetMultiplierBp = useMemo(
    () =>
      computeTargetMultiplierBp({
        game: activeGame,
        chainId,
        diceCap,
        rouletteNumbers,
        kenoBalls,
        kenoConfig,
        wheelConfigIndex,
        plinkoConfigIndex,
      }),
    [activeGame, chainId, diceCap, rouletteNumbers, kenoBalls, kenoConfig, wheelConfigIndex, plinkoConfigIndex]
  );

  // Persist history
  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 30)));
    } catch {
      // ignore
    }
  }, [history]);

  // Fetch BetSwirl chain status (tokens, bankroll liquidity, game paused status)
  const loadChainStatus = useCallback(async (targetChainId: BetSwirlSupportedChainId) => {
    setLoadingStatus(true);
    setErrorMessage('');
    try {
      const resp = await fetch(`/api/casino/betswirl/status?chainId=${targetChainId}`, {
        cache: 'no-store',
      });
      if (!resp.ok) throw new Error('Imeshindwa kusoma hali ya BetSwirl Bank.');
      const data = (await resp.json()) as BetSwirlStatusResponse;
      setStatusData(data);
      if (data.tokens && data.tokens.length > 0) {
        const defaultTok = data.tokens[0];
        setSelectedTokenAddr(defaultTok.address.toLowerCase());
        setStakeInput(String(DEFAULT_STAKE_BY_SYMBOL(defaultTok.symbol, defaultTok.isNative)));
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Hitilafu ya mtandao wa BetSwirl.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadChainStatus(chainId);
  }, [chainId, loadChainStatus]);

  // Fetch wallet balances for active chain & tokens
  const loadBalances = useCallback(async () => {
    if (!activeEvmAddress) {
      setNativeBalance(0);
      setTokenBalances({});
      return;
    }
    setLoadingBalances(true);
    try {
      const res = await fetchBetSwirlWalletBalances(chainId, activeEvmAddress, activeTokens);
      setNativeBalance(res.nativeBalance);
      setTokenBalances(res.tokenBalances);
    } catch {
      // keep previous
    } finally {
      setLoadingBalances(false);
    }
  }, [chainId, activeEvmAddress, activeTokens]);

  useEffect(() => {
    loadBalances();
  }, [loadBalances]);

  // Fetch live Keno configuration when Keno is active
  useEffect(() => {
    if (activeGame !== 'keno') return;
    let cancelled = false;
    fetchBetSwirlKenoConfig(chainId, selectedToken)
      .then((cfg) => {
        if (!cancelled) setKenoConfig(cfg);
      })
      .catch(() => {
        if (!cancelled) setKenoConfig(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeGame, chainId, selectedToken]);

  // Fetch live VRF fee + BetSwirl Bank maxBetAmount whenever game/token/multiplier changes
  useEffect(() => {
    const reqId = ++quoteReqIdRef.current;
    setLoadingQuote(true);
    const timer = window.setTimeout(() => {
      fetchBetSwirlLiveQuote(chainId, activeGame, selectedToken, targetMultiplierBp)
        .then((q) => {
          if (quoteReqIdRef.current === reqId) {
            setLiveQuote(q);
          }
        })
        .catch(() => {
          if (quoteReqIdRef.current === reqId) {
            setLiveQuote(null);
          }
        })
        .finally(() => {
          if (quoteReqIdRef.current === reqId) {
            setLoadingQuote(false);
          }
        });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [chainId, activeGame, selectedToken, targetMultiplierBp]);

  const handleSelectToken = (tok: BetSwirlBankToken) => {
    setSelectedTokenAddr(tok.address.toLowerCase());
    setStakeInput(String(DEFAULT_STAKE_BY_SYMBOL(tok.symbol, tok.isNative)));
    setErrorMessage('');
  };

  const adjustStake = (deltaOrFactor: number, isMultiplier = false) => {
    const step = STAKE_STEP_BY_SYMBOL(selectedToken.symbol, selectedToken.isNative);
    const current = parsedStake || DEFAULT_STAKE_BY_SYMBOL(selectedToken.symbol, selectedToken.isNative);
    const next = isMultiplier ? current * deltaOrFactor : current + deltaOrFactor * step;
    const clamped = Math.max(step / 5, Number(next.toFixed(Math.min(6, selectedToken.decimals))));
    setStakeInput(String(clamped));
  };

  const handleSetMaxSafe = () => {
    if (mode === 'real' && liveQuote && liveQuote.maxBetAmount > 0) {
      // Leave small safety headroom for native VRF fee if native token
      const vrfReserve = selectedToken.isNative ? Math.max(liveQuote.vrfCostNative * 2.2, 0.0002) : 0;
      const walletCap = Math.max(0, activeWalletTokenBalance - vrfReserve);
      const bankCap = liveQuote.maxBetAmount * 0.95;
      const safe = walletCap > 0 ? Math.min(walletCap, bankCap) : bankCap;
      setStakeInput(safe > 0 ? safe.toFixed(Math.min(5, selectedToken.decimals)) : stakeInput);
    } else if (mode === 'preview') {
      setStakeInput(String(Number((previewBalance * 0.25).toFixed(2))));
    }
  };

  const handleConnectExternal = async () => {
    setConnectingExternal(true);
    setErrorMessage('');
    try {
      const ext = await connectExternalEvmWallet(chainId);
      setExternalWallet(ext);
      setSignerMode('external');
      pushToast(`${ext.providerLabel} imeunganishwa (${ext.address.slice(0, 6)}...${ext.address.slice(-4)})`, 'success');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Imeshindwa kuunganisha EVM wallet.');
    } finally {
      setConnectingExternal(false);
    }
  };

  const handleCopyAddress = () => {
    if (!activeEvmAddress) return;
    navigator.clipboard.writeText(activeEvmAddress).then(() => {
      setCopiedAddr(true);
      pushToast('Anuani ya EVM imenakiliwa!', 'success');
      window.setTimeout(() => setCopiedAddr(false), 1600);
    });
  };

  // Roulette quick preset handler
  const applyRoulettePreset = (preset: string) => {
    setRoulettePreset(preset);
    if (preset === 'red') setRouletteNumbers(ROULETTE_RED_NUMBERS);
    else if (preset === 'black') setRouletteNumbers(ROULETTE_BLACK_NUMBERS);
    else if (preset === 'even') setRouletteNumbers(Array.from({ length: 18 }, (_, i) => (i + 1) * 2));
    else if (preset === 'odd') setRouletteNumbers(Array.from({ length: 18 }, (_, i) => i * 2 + 1));
    else if (preset === 'low') setRouletteNumbers(Array.from({ length: 18 }, (_, i) => i + 1));
    else if (preset === 'high') setRouletteNumbers(Array.from({ length: 18 }, (_, i) => i + 19));
    else if (preset === 'zero') setRouletteNumbers([0]);
  };

  const toggleRouletteNumber = (num: number) => {
    setRoulettePreset('custom');
    setRouletteNumbers((prev) => {
      if (prev.includes(num)) {
        return prev.length > 1 ? prev.filter((n) => n !== num) : prev;
      }
      if (prev.length >= 35) return prev;
      return [...prev, num].sort((a, b) => a - b);
    });
  };

  const toggleKenoBall = (ball: number) => {
    const maxBalls = kenoConfig?.maxSelectableBalls || 10;
    setKenoBalls((prev) => {
      if (prev.includes(ball)) {
        return prev.length > 1 ? prev.filter((b) => b !== ball) : prev;
      }
      if (prev.length >= maxBalls) return prev;
      return [...prev, ball].sort((a, b) => a - b);
    });
  };

  const pickRandomKenoBalls = (count = 5) => {
    const maxBall = kenoConfig?.biggestSelectableBall || 40;
    const pool = Array.from({ length: maxBall }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setKenoBalls(pool.slice(0, count).sort((a, b) => a - b));
  };

  // Primary Play Action (Real On-Chain OR Preview Mode)
  const handlePlay = async () => {
    if (playing) return;
    setErrorMessage('');

    if (parsedStake <= 0) {
      setErrorMessage('Weka kiasi sahihi cha dau.');
      return;
    }

    if (mode === 'real' && selectedGamePaused) {
      setErrorMessage(`Mchezo huu umesimamishwa kwa muda na BetSwirl kwenye ${chainConfig.name}.`);
      return;
    }

    const receiver: Address =
      activeEvmAddress || '0x0000000000000000000000000000000000000001';

    const playRequest = {
      chainId,
      game: activeGame,
      token: selectedToken,
      stake: parsedStake,
      receiver,
      affiliate: statusData?.affiliateAddress || BETSWIRL_DEFAULT_AFFILIATE,
      coinFace,
      diceCap,
      rouletteNumbers,
      kenoBalls,
      kenoConfig,
      wheelConfigIndex,
      plinkoConfigIndex,
    };

    if (mode === 'preview') {
      if (parsedStake > previewBalance) {
        setErrorMessage('Salio la Preview limeisha — bonyeza Reset Preview Balance (+100).');
        return;
      }
      setPlaying(true);
      setStatusMessage('Inazungusha Preview (CSPRNG)...');
      window.setTimeout(() => {
        const res = simulateBetSwirlPreviewPlay(playRequest);
        if (activeGame === 'wheel' && typeof res.rolledIndex === 'number') {
          const segAngle = 360 / activeWheelConfig.multipliers.length;
          setWheelRotation((prev) => prev + 720 + (360 - res.rolledIndex! * segAngle - segAngle / 2));
        }
        setPreviewBalance((b) => Math.max(0, Number((b - res.stake + res.payout).toFixed(4))));
        setLastResult(res);
        setHistory((prev) => [res, ...prev].slice(0, 30));
        setPlaying(false);
        setStatusMessage('');
      }, 420);
      return;
    }

    // REAL ON-CHAIN BETSWIRL EXECUTION
    if (!activeEvmAddress) {
      setErrorMessage('Hakuna EVM wallet iliyounganishwa. Fungua SafeWallet Vault au unganisha MetaMask.');
      return;
    }

    setPlaying(true);
    setStatusMessage('Inaandaa muamala wa BetSwirl on-chain...');

    try {
      const result = await executeBetSwirlOnChainPlay({
        request: playRequest,
        signerMode,
        safeWalletAccount: safeWalletEvmAccount,
        externalWallet,
        onStatus: (msg) => setStatusMessage(msg),
      });

      if (activeGame === 'wheel' && typeof result.rolledIndex === 'number') {
        const segAngle = 360 / activeWheelConfig.multipliers.length;
        setWheelRotation((prev) => prev + 1080 + (360 - result.rolledIndex! * segAngle - segAngle / 2));
      }

      setLastResult(result);
      setHistory((prev) => [result, ...prev].slice(0, 30));
      setStatusMessage('');

      if (result.isWin) {
        pushToast(
          `UMESHINDA ${result.payout.toFixed(5)} ${result.tokenSymbol}! Malipo yametumwa moja kwa moja kutoka BetSwirl Bank.`,
          'success'
        );
      } else {
        pushToast(`Matokeo ya Chainlink VRF: ${result.rolledDisplay}`, 'info');
      }

      // Refresh wallet balances after on-chain Bank settlement
      window.setTimeout(() => {
        loadBalances();
      }, 1500);
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Muamala wa BetSwirl umeshindwa.';
      const clean = raw.length > 220 ? `${raw.slice(0, 220)}…` : raw;
      setErrorMessage(clean);
      setStatusMessage('');
    } finally {
      setPlaying(false);
    }
  };

  // Pre-computed display multipliers
  const diceWinChance = Math.max(1, 100 - diceCap);
  const diceNetMult = Number(((Dice.getMultiplier(diceCap as DiceNumber) / BP_VALUE) * 0.965).toFixed(2));
  const rouletteNetMult = Number(
    ((Roulette.getMultiplier(rouletteNumbers as RouletteNumber[]) / BP_VALUE) * 0.965).toFixed(2)
  );
  const rouletteWinChance = Number(((rouletteNumbers.length / 37) * 100).toFixed(1));
  const activeKenoRow =
    (kenoConfig?.multiplierTable || FALLBACK_KENO_MULTIPLIER_TABLE)[kenoBalls.length] ||
    FALLBACK_KENO_MULTIPLIER_TABLE[kenoBalls.length] ||
    [];

  const exceedsBankMax =
    mode === 'real' &&
    liveQuote !== null &&
    liveQuote.maxBetAmount > 0 &&
    parsedStake > liveQuote.maxBetAmount;

  return (
    <div className="space-y-3 pb-24 lg:pb-8">
      {/* SLIM TOP CONTROL BAR: 5 Mainnets + Token + Real/Preview */}
      <div className="rounded-2xl bg-[#110E1B] border border-amber-400/20 p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 5 Official BetSwirl Mainnets */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {BETSWIRL_SUPPORTED_CHAINS.map((c) => {
              const active = c.chainId === chainId;
              return (
                <button
                  key={c.chainId}
                  type="button"
                  onClick={() => setChainId(c.chainId)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold transition shrink-0 ${
                    active
                      ? 'bg-amber-400 text-[#0B0914] shadow-sm'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: c.color }}
                  />
                  {c.shortName}
                </button>
              );
            })}
          </div>

          {/* Real vs Preview Switch + Refresh */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center bg-black/40 border border-white/10 rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => setMode('real')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  mode === 'real'
                    ? 'bg-emerald-500 text-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Real
              </button>
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  mode === 'preview'
                    ? 'bg-amber-400 text-black'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Preview
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                loadChainStatus(chainId);
                loadBalances();
              }}
              aria-label="Refresh BetSwirl"
              className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus || loadingBalances ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Active Bankroll Token Row + Live Wallet Balance */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/5">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {activeTokens.slice(0, 6).map((tok) => {
              const selected = tok.address.toLowerCase() === selectedToken.address.toLowerCase();
              return (
                <button
                  key={tok.address}
                  type="button"
                  onClick={() => handleSelectToken(tok)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition shrink-0 border ${
                    selected
                      ? 'bg-indigo-500/25 border-indigo-400 text-indigo-200'
                      : 'bg-white/5 border-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  {tok.symbol}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 text-[11px]">
            <span className="text-slate-400">
              {mode === 'preview' ? 'Salio Preview:' : 'Salio:'}
            </span>
            <span className="font-mono font-bold text-white">
              {activeWalletTokenBalance.toFixed(mode === 'preview' ? 2 : 5)} {selectedToken.symbol}
            </span>
            {mode === 'preview' && previewBalance < 10 && (
              <button
                type="button"
                onClick={() => setPreviewBalance(100)}
                className="px-2 py-0.5 rounded-md bg-amber-400/20 text-amber-300 font-bold text-[10px]"
              >
                +100 Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* SINGLE-ROW 6-GAME SELECTOR (ALL OFFICIAL BETSWIRL CASINO GAMES) */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
        {BETSWIRL_GAMES.map((g) => {
          const Icon = g.icon;
          const active = activeGame === g.id;
          const paused = statusData?.games?.find((x) => x.id === g.id)?.paused;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setActiveGame(g.id);
                setErrorMessage('');
              }}
              className={`flex items-center justify-center sm:flex-col gap-1.5 px-2 py-2 rounded-xl border text-left sm:text-center transition ${
                active
                  ? 'bg-gradient-to-br from-amber-400/20 to-indigo-500/20 border-amber-400/70 text-white shadow-sm'
                  : 'bg-[#110E1B] border-white/10 text-slate-300 hover:border-white/25'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-300' : 'text-slate-400'}`} />
              <div className="min-w-0">
                <div className="text-[11px] font-bold leading-tight truncate">
                  {g.label}
                  {paused ? ' ⏸' : ''}
                </div>
                <div className="hidden sm:block text-[9px] text-slate-400 leading-tight mt-0.5">
                  {g.shortDesc}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* COMPACT SINGLE-SCREEN GAME CABINET (BOARD + PLAY BUTTON TOGETHER) */}
      <div className="rounded-2xl bg-[#0D0B16] border border-amber-400/25 overflow-hidden shadow-xl">
        {/* Cabinet Header Strip */}
        <div className="px-3 py-2 bg-gradient-to-r from-[#171226] to-[#110E1B] border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-extrabold text-amber-300 tracking-wide uppercase">
              BetSwirl · {BETSWIRL_GAMES.find((g) => g.id === activeGame)?.label}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold border border-emerald-500/30 truncate">
              Direct Bank Payout
            </span>
          </div>
          <span className="text-[10px] text-slate-400 font-mono shrink-0">
            {chainConfig.shortName} · VRF 2.5
          </span>
        </div>

        {/* INTERACTIVE GAME STAGE */}
        <div className="p-3 sm:p-4 bg-gradient-to-b from-[#131021] to-[#0D0B16]">
          {/* 1. COINTOSS */}
          {activeGame === 'coin-toss' && (
            <div className="space-y-3">
              <div className="flex items-center justify-center py-2">
                <div
                  className={`w-24 h-24 rounded-full flex flex-col items-center justify-center border-4 shadow-lg transition-transform duration-500 ${
                    playing ? 'animate-spin' : ''
                  } ${
                    coinFace === COINTOSS_FACE.HEADS
                      ? 'bg-gradient-to-br from-amber-300 via-amber-500 to-yellow-700 border-amber-200 text-[#120D05]'
                      : 'bg-gradient-to-br from-indigo-300 via-indigo-500 to-purple-800 border-indigo-200 text-white'
                  }`}
                >
                  <Coins className="w-7 h-7 mb-0.5" />
                  <span className="text-xs font-black tracking-wider">
                    {coinFace === COINTOSS_FACE.HEADS ? 'HEADS' : 'TAILS'}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCoinFace(COINTOSS_FACE.HEADS)}
                  className={`py-2.5 rounded-xl font-extrabold text-xs border transition ${
                    coinFace === COINTOSS_FACE.HEADS
                      ? 'bg-amber-400 text-[#0B0914] border-amber-300'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  HEADS (Kichwa) · 1.93×
                </button>
                <button
                  type="button"
                  onClick={() => setCoinFace(COINTOSS_FACE.TAILS)}
                  className={`py-2.5 rounded-xl font-extrabold text-xs border transition ${
                    coinFace === COINTOSS_FACE.TAILS
                      ? 'bg-indigo-500 text-white border-indigo-300'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                  }`}
                >
                  TAILS (Mkia) · 1.93×
                </button>
              </div>
            </div>
          )}

          {/* 2. DICE */}
          {activeGame === 'dice' && (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-black/40 border border-white/10 p-2">
                  <div className="text-[10px] text-slate-400">Roll Over</div>
                  <div className="text-lg font-black text-amber-300">&gt; {diceCap}</div>
                </div>
                <div className="rounded-xl bg-black/40 border border-white/10 p-2">
                  <div className="text-[10px] text-slate-400">Multiplier</div>
                  <div className="text-lg font-black text-emerald-400">{diceNetMult}×</div>
                </div>
                <div className="rounded-xl bg-black/40 border border-white/10 p-2">
                  <div className="text-[10px] text-slate-400">Win Chance</div>
                  <div className="text-lg font-black text-indigo-300">{diceWinChance}%</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="relative h-3 rounded-full overflow-hidden bg-rose-500/35 border border-white/10">
                  <div
                    className="absolute top-0 bottom-0 right-0 bg-emerald-500/80 transition-all"
                    style={{ width: `${diceWinChance}%` }}
                  />
                  {lastResult?.game === 'dice' && lastResult.rolledNumbers?.[0] !== undefined && (
                    <div
                      className="absolute top-0 bottom-0 w-1.5 bg-white shadow-[0_0_8px_#fff]"
                      style={{ left: `calc(${lastResult.rolledNumbers[0]}% - 3px)` }}
                    />
                  )}
                </div>
                <input
                  type="range"
                  min={1}
                  max={99}
                  value={diceCap}
                  onChange={(e) => setDiceCap(Number(e.target.value))}
                  className="w-full accent-amber-400 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                  <span>1 (1.0×)</span>
                  <span>50 (1.93×)</span>
                  <span>95 (19.3×)</span>
                  <span>99 (96.5×)</span>
                </div>
              </div>
            </div>
          )}

          {/* 3. ROULETTE */}
          {activeGame === 'roulette' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 bg-black/40 border border-white/10 rounded-xl px-3 py-2">
                <div>
                  <div className="text-[10px] text-slate-400">
                    Umechagua namba <strong className="text-white">{rouletteNumbers.length}</strong> / 37
                  </div>
                  <div className="text-xs font-bold text-emerald-400">
                    Malipo: {rouletteNetMult}× · Nafasi {rouletteWinChance}%
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRouletteGrid((s) => !s)}
                  className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-amber-300"
                >
                  {showRouletteGrid ? 'Funga Jedwali' : 'Chagua Namba 0–36'}
                </button>
              </div>

              {/* Quick European Roulette Presets */}
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                {[
                  { id: 'red', label: 'Red', cls: 'bg-rose-600/80 text-white' },
                  { id: 'black', label: 'Black', cls: 'bg-slate-800 text-white' },
                  { id: 'even', label: 'Even', cls: 'bg-white/10 text-slate-200' },
                  { id: 'odd', label: 'Odd', cls: 'bg-white/10 text-slate-200' },
                  { id: 'low', label: '1–18', cls: 'bg-white/10 text-slate-200' },
                  { id: 'high', label: '19–36', cls: 'bg-white/10 text-slate-200' },
                  { id: 'zero', label: '0 (35×)', cls: 'bg-emerald-600/80 text-white' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyRoulettePreset(p.id)}
                    className={`py-1.5 rounded-lg text-[11px] font-extrabold border transition ${p.cls} ${
                      roulettePreset === p.id ? 'ring-2 ring-amber-400 border-amber-300' : 'border-white/10'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {showRouletteGrid && (
                <div className="grid grid-cols-9 sm:grid-cols-13 gap-1 pt-1">
                  {Array.from({ length: 37 }, (_, n) => {
                    const picked = rouletteNumbers.includes(n);
                    const isRed = ROULETTE_RED_NUMBERS.includes(n);
                    const hit = lastResult?.game === 'roulette' && lastResult.rolledNumbers?.[0] === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => toggleRouletteNumber(n)}
                        className={`py-1 rounded text-[10px] font-bold border transition ${
                          n === 0
                            ? 'bg-emerald-600/80 text-white'
                            : isRed
                              ? 'bg-rose-600/75 text-white'
                              : 'bg-slate-800 text-slate-200'
                        } ${
                          picked
                            ? 'ring-2 ring-amber-400 border-amber-200'
                            : 'opacity-45 hover:opacity-90 border-transparent'
                        } ${hit ? 'ring-2 ring-emerald-300 scale-105' : ''}`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 4. KENO */}
          {activeGame === 'keno' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-300">
                  Chagua mpira <strong className="text-amber-300">{kenoBalls.length}</strong> /{' '}
                  {kenoConfig?.maxSelectableBalls || 10}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => pickRandomKenoBalls(5)}
                    className="px-2 py-0.5 rounded-md bg-indigo-500/25 text-indigo-200 font-bold border border-indigo-400/30"
                  >
                    Auto 5
                  </button>
                  <button
                    type="button"
                    onClick={() => setKenoBalls([7])}
                    className="px-2 py-0.5 rounded-md bg-white/10 text-slate-300 font-bold"
                  >
                    Futa
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-8 sm:grid-cols-10 gap-1">
                {Array.from({ length: kenoConfig?.biggestSelectableBall || 40 }, (_, i) => i + 1).map(
                  (num) => {
                    const picked = kenoBalls.includes(num);
                    const drawn =
                      lastResult?.game === 'keno' && lastResult.rolledNumbers?.includes(num);
                    const hit = picked && drawn;
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => toggleKenoBall(num)}
                        className={`py-1.5 rounded-lg text-[11px] font-bold border transition ${
                          hit
                            ? 'bg-emerald-500 text-black border-emerald-200 shadow-sm'
                            : picked
                              ? 'bg-amber-400 text-[#0B0914] border-amber-200'
                              : drawn
                                ? 'bg-indigo-500/35 text-indigo-100 border-indigo-400/50'
                                : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {num}
                      </button>
                    );
                  }
                )}
              </div>

              {/* Live Keno Multiplier Strip */}
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pt-0.5">
                {activeKenoRow.map((bp, hits) => {
                  const mult = Number(bp) / BP_VALUE;
                  if (hits === 0 && mult === 0) return null;
                  return (
                    <div
                      key={hits}
                      className={`px-2 py-1 rounded-lg text-[10px] font-mono shrink-0 border ${
                        mult > 0
                          ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                          : 'bg-white/5 border-white/10 text-slate-500'
                      }`}
                    >
                      {hits}×Hit: <strong>{mult >= 10 ? mult.toFixed(1) : mult.toFixed(2)}×</strong>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5. WHEEL */}
          {activeGame === 'wheel' && (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-4 py-1">
              <div className="relative w-36 h-36 shrink-0">
                {/* Top Pointer */}
                <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 z-10 w-0 h-0 border-l-[7px] border-r-[7px] border-t-[12px] border-l-transparent border-r-transparent border-t-amber-300 drop-shadow" />
                <svg
                  viewBox="0 0 100 100"
                  className="w-full h-full rounded-full border-2 border-amber-400/50 shadow-lg transition-transform duration-1000 ease-out"
                  style={{ transform: `rotate(${wheelRotation}deg)` }}
                >
                  {activeWheelConfig.multipliers.map((m, idx) => {
                    const count = activeWheelConfig.multipliers.length;
                    const startDeg = (idx * 360) / count - 90;
                    const endDeg = ((idx + 1) * 360) / count - 90;
                    const startRad = (startDeg * Math.PI) / 180;
                    const endRad = (endDeg * Math.PI) / 180;
                    const x1 = 50 + 50 * Math.cos(startRad);
                    const y1 = 50 + 50 * Math.sin(startRad);
                    const x2 = 50 + 50 * Math.cos(endRad);
                    const y2 = 50 + 50 * Math.sin(endRad);
                    const color = activeWheelConfig.colors?.[idx] || '#29384C';
                    const multNum = Number(m) / BP_VALUE;
                    const midRad = (((startDeg + endDeg) / 2) * Math.PI) / 180;
                    const tx = 50 + 33 * Math.cos(midRad);
                    const ty = 50 + 33 * Math.sin(midRad);
                    return (
                      <g key={idx}>
                        <path
                          d={`M 50 50 L ${x1} ${y1} A 50 50 0 0 1 ${x2} ${y2} Z`}
                          fill={color}
                          stroke="#0D0B16"
                          strokeWidth="0.8"
                        />
                        <text
                          x={tx}
                          y={ty}
                          fill="#FFFFFF"
                          fontSize="5.2"
                          fontWeight="800"
                          textAnchor="middle"
                          dominantBaseline="middle"
                        >
                          {multNum > 0 ? `${multNum.toFixed(1)}x` : '0x'}
                        </text>
                      </g>
                    );
                  })}
                  <circle cx="50" cy="50" r="10" fill="#0D0B16" stroke="#FBBF24" strokeWidth="1.5" />
                </svg>
              </div>

              <div className="space-y-1.5 text-center sm:text-left">
                <div className="text-xs font-bold text-white">
                  BetSwirl Official Wheel ({activeWheelConfig.label || 'Normal'})
                </div>
                <div className="flex flex-wrap justify-center sm:justify-start gap-1">
                  {Array.from(new Set(activeWheelConfig.multipliers.map((m) => Number(m) / BP_VALUE)))
                    .sort((a, b) => a - b)
                    .map((mult) => (
                      <span
                        key={mult}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                          mult > 0
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                            : 'bg-white/5 text-slate-400 border border-white/10'
                        }`}
                      >
                        {mult.toFixed(2)}×
                      </span>
                    ))}
                </div>
                {wheelConfigs.length > 1 && (
                  <div className="flex gap-1 pt-1">
                    {wheelConfigs.map((wc, idx) => (
                      <button
                        key={wc.configId}
                        type="button"
                        onClick={() => setWheelConfigIndex(idx)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${
                          idx === wheelConfigIndex
                            ? 'bg-amber-400 text-black'
                            : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        {wc.label || `Mode ${idx + 1}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 6. PLINKO */}
          {activeGame === 'plinko' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-300">
                  Kiwango cha Hatari (Risk):
                </span>
                <div className="flex gap-1.5">
                  {plinkoConfigs.map((pc, idx) => {
                    const maxM =
                      pc.multipliers.reduce((a, b) => Math.max(a, Number(b)), 0) / BP_VALUE;
                    return (
                      <button
                        key={pc.configId}
                        type="button"
                        onClick={() => setPlinkoConfigIndex(idx)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold border transition ${
                          idx === plinkoConfigIndex
                            ? 'bg-amber-400 text-[#0B0914] border-amber-300'
                            : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        {pc.label || `Config ${idx + 1}`} (max {maxM.toFixed(0)}×)
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Compact Visual Peg Pyramid */}
              <div className="flex flex-col items-center gap-1.5 py-2 bg-black/35 rounded-xl border border-white/5">
                {[3, 5, 7, 9, 11].map((dots, rowIdx) => (
                  <div key={rowIdx} className="flex items-center gap-2.5 sm:gap-3.5">
                    {Array.from({ length: dots }, (_, d) => (
                      <span
                        key={d}
                        className={`w-1.5 h-1.5 rounded-full ${
                          playing ? 'bg-amber-300 animate-pulse' : 'bg-slate-400/70'
                        }`}
                      />
                    ))}
                  </div>
                ))}

                {/* Official 13 Plinko Buckets */}
                <div className="grid grid-cols-13 gap-0.5 w-full px-1.5 pt-1">
                  {activePlinkoConfig.multipliers.map((m, idx) => {
                    const mult = Number(m) / BP_VALUE;
                    const bg = activePlinkoConfig.colors?.[idx] || '#ff6020';
                    const landed =
                      lastResult?.game === 'plinko' && lastResult.rolledIndex === idx;
                    return (
                      <div
                        key={idx}
                        style={{ backgroundColor: bg }}
                        className={`py-1 rounded text-center text-[8px] sm:text-[9px] font-black text-black leading-none transition ${
                          landed ? 'ring-2 ring-white scale-110 shadow-lg' : 'opacity-90'
                        }`}
                      >
                        {mult >= 10 ? `${mult.toFixed(0)}x` : `${mult.toFixed(1)}x`}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* BET CONTROLS DIRECTLY BENEATH GAME BOARD (SINGLE-SCREEN CABINET) */}
        <div className="p-3 bg-[#110E1B] border-t border-white/10 space-y-2.5">
          {/* Stake Stepper + Quick Chips */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center flex-1 min-w-[180px] bg-black/50 border border-white/15 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => adjustStake(-1)}
                className="px-3 py-2.5 text-slate-300 hover:bg-white/10"
                aria-label="Decrease stake"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="number"
                step="any"
                min="0"
                value={stakeInput}
                onChange={(e) => setStakeInput(e.target.value)}
                className="w-full bg-transparent text-center font-mono text-sm font-black text-white focus:outline-none"
              />
              <span className="text-[11px] font-bold text-amber-300 pr-2 shrink-0">
                {selectedToken.symbol}
              </span>
              <button
                type="button"
                onClick={() => adjustStake(1)}
                className="px-3 py-2.5 text-slate-300 hover:bg-white/10"
                aria-label="Increase stake"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => adjustStake(0.5, true)}
                className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] font-bold text-slate-300 border border-white/10"
              >
                ½
              </button>
              <button
                type="button"
                onClick={() => adjustStake(2, true)}
                className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] font-bold text-slate-300 border border-white/10"
              >
                2×
              </button>
              <button
                type="button"
                onClick={handleSetMaxSafe}
                className="px-2.5 py-2 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 text-[11px] font-bold text-amber-300 border border-amber-400/30"
              >
                Max Safe
              </button>
            </div>
          </div>

          {/* Live Chainlink VRF 2.5 Cost + BetSwirl Bank Max Bet Guard */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 px-1">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Malipo Direct: <strong className="text-slate-200">BetSwirl Bank → Wallet yako</strong>
            </span>
            <span className="font-mono">
              {loadingQuote ? (
                'Inasoma VRF & Bank cap...'
              ) : liveQuote ? (
                <>
                  VRF: <strong className="text-amber-300">{liveQuote.vrfCostFormatted} {liveQuote.nativeSymbol}</strong>
                  {' · '}Max: <strong className="text-slate-200">{liveQuote.maxBetAmount.toFixed(4)} {selectedToken.symbol}</strong>
                </>
              ) : (
                `Chain: ${chainConfig.shortName}`
              )}
            </span>
          </div>

          {exceedsBankMax && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-200">
              <span>
                Dau limezidi kikomo cha BetSwirl Bank ({liveQuote?.maxBetAmount.toFixed(5)} {selectedToken.symbol}).
              </span>
              <button
                type="button"
                onClick={handleSetMaxSafe}
                className="px-2 py-0.5 rounded-md bg-amber-400 text-black font-bold shrink-0"
              >
                Weka Max Safe
              </button>
            </div>
          )}

          {errorMessage && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-[11px] text-rose-200">
              {errorMessage}
            </div>
          )}

          {/* PRIMARY THUMB PLAY BUTTON */}
          <button
            type="button"
            disabled={playing || (mode === 'real' && (selectedGamePaused || exceedsBankMax))}
            onClick={handlePlay}
            className={`w-full py-3.5 rounded-xl font-black text-sm tracking-wide transition flex items-center justify-center gap-2 shadow-lg disabled:opacity-50 ${
              mode === 'real'
                ? 'bg-gradient-to-r from-emerald-400 via-teal-400 to-amber-300 text-[#090B12] hover:brightness-105'
                : 'bg-gradient-to-r from-amber-400 to-orange-400 text-[#090B12] hover:brightness-105'
            }`}
          >
            {playing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{statusMessage || 'Inachakata on-chain...'}</span>
              </>
            ) : mode === 'real' ? (
              <span>
                CHEZA REAL · {parsedStake} {selectedToken.symbol} ({chainConfig.shortName})
              </span>
            ) : (
              <span>
                JARIBU (PREVIEW) · {parsedStake} {selectedToken.symbol}
              </span>
            )}
          </button>

          {/* LAST ROUND RESULT BANNER */}
          {lastResult && (
            <div
              className={`rounded-xl px-3 py-2 border flex flex-wrap items-center justify-between gap-2 text-xs ${
                lastResult.isWin
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-white/5 border-white/10 text-slate-300'
              }`}
            >
              <div>
                <div className="font-extrabold">
                  {lastResult.isWin
                    ? `UMESHINDA +${lastResult.payout.toFixed(5)} ${lastResult.tokenSymbol} (${lastResult.multiplier.toFixed(2)}×)`
                    : `Haukushinda · ${lastResult.rolledDisplay}`}
                </div>
                <div className="text-[10px] opacity-80">
                  {lastResult.isPreview
                    ? 'Preview Mode (Hakuna fedha halisi iliyotumika)'
                    : `${lastResult.rolledDisplay} · Malipo direct kutoka BetSwirl Bank`}
                </div>
              </div>
              {!lastResult.isPreview && (
                <div className="flex items-center gap-2 text-[10px] font-bold">
                  {lastResult.explorerRollTxUrl && (
                    <a
                      href={lastResult.explorerRollTxUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                    >
                      Payout TX <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {lastResult.betswirlBetUrl && (
                    <a
                      href={lastResult.betswirlBetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
                    >
                      BetSwirl <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM DRAWER: MY BETS HISTORY & WALLET / BANKROLL LIQUIDITY */}
      <div className="rounded-2xl bg-[#110E1B] border border-white/10 overflow-hidden">
        <div className="grid grid-cols-2 border-b border-white/10">
          <button
            type="button"
            onClick={() => setBottomTab('history')}
            className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              bottomTab === 'history'
                ? 'bg-amber-400/15 text-amber-300 border-b-2 border-amber-400'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Bet Zangu ({history.length})
          </button>
          <button
            type="button"
            onClick={() => setBottomTab('wallet')}
            className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition ${
              bottomTab === 'wallet'
                ? 'bg-amber-400/15 text-amber-300 border-b-2 border-amber-400'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Wallet className="w-3.5 h-3.5" />
            Waleti & BetSwirl Bank
          </button>
        </div>

        {bottomTab === 'history' ? (
          <div className="p-3 space-y-1.5 max-h-64 overflow-y-auto">
            {history.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400">
                Bado hujacheza mchezo wowote wa BetSwirl hapa. Chagua mchezo hapo juu uanze!
              </div>
            ) : (
              history.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-black/35 border border-white/5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-white">
                      <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-amber-300">
                        {item.chainShortName}
                      </span>
                      <span className="capitalize">{item.game}</span>
                      {item.isPreview && (
                        <span className="text-[9px] px-1 py-0.5 rounded bg-amber-400/15 text-amber-300">
                          PREVIEW
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5">
                      {item.rolledDisplay} · Dau: {item.stake} {item.tokenSymbol}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono font-extrabold ${
                        item.isWin ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {item.isWin
                        ? `+${item.payout.toFixed(5)} ${item.tokenSymbol}`
                        : `-${item.stake} ${item.tokenSymbol}`}
                    </div>
                    {!item.isPreview && item.explorerTxUrl && (
                      <div className="flex items-center justify-end gap-2 mt-0.5 text-[10px]">
                        <a
                          href={item.explorerRollTxUrl || item.explorerTxUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-indigo-300 hover:underline inline-flex items-center gap-0.5"
                        >
                          TX <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                        {item.betswirlBetUrl && (
                          <a
                            href={item.betswirlBetUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-amber-300 hover:underline inline-flex items-center gap-0.5"
                          >
                            Verify <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="p-3 space-y-3 text-xs">
            {/* EVM Signer Switcher */}
            <div className="rounded-xl bg-black/40 border border-white/10 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <Wallet className="w-4 h-4 text-amber-300" />
                  EVM Wallet ya Malipo (Receiver)
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSignerMode('safewallet')}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                      signerMode === 'safewallet'
                        ? 'bg-amber-400 text-black'
                        : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    SafeWallet Vault
                  </button>
                  <button
                    type="button"
                    disabled={connectingExternal}
                    onClick={handleConnectExternal}
                    className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                      signerMode === 'external' && externalWallet
                        ? 'bg-emerald-500 text-black'
                        : 'bg-white/10 text-slate-300 hover:bg-white/15'
                    }`}
                  >
                    {connectingExternal
                      ? 'Inaunganisha...'
                      : externalWallet
                        ? externalWallet.providerLabel
                        : 'Unganisha MetaMask'}
                  </button>
                </div>
              </div>

              {activeEvmAddress ? (
                <div className="flex items-center justify-between gap-2 bg-white/5 rounded-lg px-2.5 py-2 font-mono text-[11px] text-slate-200">
                  <span className="truncate">{activeEvmAddress}</span>
                  <button
                    type="button"
                    onClick={handleCopyAddress}
                    className="p-1 rounded bg-white/10 hover:bg-white/20 text-amber-300 shrink-0"
                    aria-label="Copy EVM address"
                  >
                    {copiedAddr ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-amber-300">
                  Fungua au import wallet kwenye SafeWallet ili upate anuani ya 0x EVM.
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  Gas Balance ({chainConfig.shortName}):{' '}
                  <strong className="text-white font-mono">
                    {nativeBalance.toFixed(5)} {chainConfig.nativeSymbol}
                  </strong>
                </span>
                <span className="text-emerald-400">Non-Custodial · Local Sign</span>
              </div>
            </div>

            {/* Live BetSwirl Bankroll Liquidity Table */}
            <div className="rounded-xl bg-black/40 border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  BetSwirl Bankroll ({chainConfig.name})
                </div>
                <a
                  href={`${chainConfig.explorerBaseUrl}/address/${BETSWIRL_BANK_CONTRACT}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[10px] font-mono text-amber-300 hover:underline inline-flex items-center gap-1"
                >
                  0x8FB3...9CFA <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {activeTokens.map((tok) => (
                  <div
                    key={tok.address}
                    className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/5 text-[11px]"
                  >
                    <div>
                      <span className="font-bold text-white">{tok.symbol}</span>
                      <span className="text-[10px] text-slate-400 ml-1.5">
                        Risk {tok.balanceRiskPercent.toFixed(1)}%
                      </span>
                    </div>
                    <span className="font-mono font-bold text-emerald-300">
                      {tok.bankrollLiquidityFormatted} {tok.symbol}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-start gap-1.5 text-[10px] text-slate-400 pt-1">
                <Info className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <span>
                  Kila ushindi unalipwa moja kwa moja na smart contract ya <strong>BetSwirl Bank</strong> kwenda kwenye anuani yako ya 0x pindi <strong>Chainlink VRF 2.5</strong> inapothibitisha namba ya bahati — SafeWallet haishiki fedha zako.
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
