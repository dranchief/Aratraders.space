import { useState } from 'react';
import { ChainId } from '../types/wallet';
import { NETWORKS } from '../catalog/seedWallet';

export function TrustShieldLogo({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-label="Sovereign Vault Crest">
      <defs>
        <linearGradient id="sovereign_bg" x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop stopColor="#161128" />
          <stop offset="1" stopColor="#08060F" />
        </linearGradient>
        <linearGradient id="sovereign_gold" x1="6" y1="6" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF0B8" />
          <stop offset="0.5" stopColor="#E0B145" />
          <stop offset="1" stopColor="#9A6C10" />
        </linearGradient>
      </defs>
      <rect width="36" height="36" rx="10" fill="url(#sovereign_bg)" />
      <rect x="0.75" y="0.75" width="34.5" height="34.5" rx="9.25" stroke="url(#sovereign_gold)" strokeOpacity="0.55" strokeWidth="1.2" />
      <polygon
        points="14,7 22,7 29,14 29,22 22,29 14,29 7,22 7,14"
        stroke="url(#sovereign_gold)"
        strokeWidth="1.8"
        fill="rgba(212,175,55,0.08)"
      />
      <polygon
        points="18,11 24.5,18 18,25 11.5,18"
        stroke="url(#sovereign_gold)"
        strokeWidth="1.4"
        fill="rgba(139,92,246,0.22)"
      />
      <circle cx="18" cy="18" r="2.2" fill="#FDE68A" />
    </svg>
  );
}

const TOKEN_COLORS: Record<string, { bg: string; fg: string }> = {
  BTC: { bg: '#F7931A', fg: '#FFFFFF' },
  ETH: { bg: '#627EEA', fg: '#FFFFFF' },
  BNB: { bg: '#F0B90B', fg: '#111827' },
  SOL: { bg: '#141416', fg: '#14F195' },
  USDT: { bg: '#26A17B', fg: '#FFFFFF' },
  USDC: { bg: '#2775CA', fg: '#FFFFFF' },
  TRX: { bg: '#EB0029', fg: '#FFFFFF' },
  TON: { bg: '#0098EA', fg: '#FFFFFF' },
  POL: { bg: '#8247E5', fg: '#FFFFFF' },
  ARB: { bg: '#28A0F0', fg: '#FFFFFF' },
  AVAX: { bg: '#E84142', fg: '#FFFFFF' },
  XRP: { bg: '#23292F', fg: '#FFFFFF' },
  DOGE: { bg: '#C2A633', fg: '#FFFFFF' },
  UNI: { bg: '#FF007A', fg: '#FFFFFF' },
  AAVE: { bg: '#B6509E', fg: '#FFFFFF' },
  PEPE: { bg: '#3B9C3E', fg: '#FFFFFF' },
};

export function TokenLogo({
  symbol,
  chainId,
  size = 40,
  showChainBadge = false,
  imageUrl,
}: {
  symbol: string;
  chainId?: ChainId;
  size?: number;
  showChainBadge?: boolean;
  imageUrl?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const palette = TOKEN_COLORS[symbol.toUpperCase()] || { bg: '#3375BB', fg: '#FFFFFF' };
  const chainColor = chainId ? NETWORKS[chainId]?.color : undefined;
  const showBadge = showChainBadge && chainId && NETWORKS[chainId]?.nativeSymbol !== symbol;

  const renderGlyph = () => {
    switch (symbol.toUpperCase()) {
      case 'BTC':
        return (
          <path
            d="M19.8 14.3c.3-2-1.2-3.1-3.3-3.8l.7-2.7-1.6-.4-.7 2.6c-.4-.1-.9-.2-1.3-.3l.7-2.6-1.6-.4-.7 2.7c-.4-.1-.7-.2-1-.2l-2.2-.6-.4 1.7s1.2.3 1.2.3c.7.2.8.6.8 1l-.8 3.1c.1 0 .1 0 .2.1h-.2l-1.1 4.4c-.1.2-.3.5-.8.4 0 0-1.2-.3-1.2-.3l-.8 1.8 2.1.5c.4.1.8.2 1.2.3l-.7 2.7 1.6.4.7-2.7c.4.1.9.2 1.3.3l-.7 2.7 1.6.4.7-2.7c2.8.5 4.9.3 5.8-2.2.7-2-.1-3.2-1.5-4 1.1-.2 1.9-1 2.1-2.5zm-3.7 5.2c-.5 2-3.9.9-5 .6l.9-3.6c1.1.3 4.6.8 4.1 3zm.5-5.3c-.5 1.8-3.3.9-4.2.7l.8-3.3c.9.2 3.9.7 3.4 2.6z"
            fill={palette.fg}
          />
        );
      case 'ETH':
        return (
          <g fill={palette.fg}>
            <path d="M16 6.5L10.2 16.2L16 19.6L21.8 16.2L16 6.5Z" opacity="0.95" />
            <path d="M16 20.9L10.2 17.5L16 25.5L21.8 17.5L16 20.9Z" opacity="0.8" />
          </g>
        );
      case 'BNB':
        return (
          <path
            d="M16 8.5l2.5 2.5-4.3 4.3-2.5-2.5L16 8.5zm-4.5 4.5l2.5 2.5-2.5 2.5-2.5-2.5 2.5-2.5zm9 0l2.5 2.5-2.5 2.5-2.5-2.5 2.5-2.5zm-4.5 4.5l2.5 2.5-2.5 2.5-2.5-2.5 2.5-2.5z"
            fill={palette.fg}
          />
        );
      case 'SOL':
        return (
          <g fill={palette.fg}>
            <path d="M10.5 11.2h11.6l-1.8 2H8.7l1.8-2z" />
            <path d="M8.7 15h11.6l1.8 2H10.5l-1.8-2z" />
            <path d="M10.5 18.8h11.6l-1.8 2H8.7l1.8-2z" />
          </g>
        );
      case 'USDT':
        return (
          <path
            d="M10.5 10.5h11v2.6h-4v2.1c2.7.2 4.7.8 4.7 1.5s-2 1.3-4.7 1.5v4.3h-3v-4.3c-2.7-.2-4.7-.8-4.7-1.5s2-1.3 4.7-1.5v-2.1h-4v-2.6zm5.5 7.2c2.2 0 4-.4 4-.9s-1.8-.9-4-.9-4 .4-4 .9 1.8.9 4 .9z"
            fill={palette.fg}
          />
        );
      case 'TON':
        return (
          <path
            d="M10.5 11.5h11c1.1 0 1.7 1.2 1.1 2.1L16 24.2L9.4 13.6c-.6-.9 0-2.1 1.1-2.1zm1.3 2l4.2 6.8 4.2-6.8h-8.4z"
            fill={palette.fg}
          />
        );
      case 'TRX':
        return (
          <path
            d="M9.5 10.5l13 2.3-7.5 11.2-5.5-13.5zm2.4 2.1l3.4 8.2 4.8-7.1-8.2-1.1z"
            fill={palette.fg}
          />
        );
      default:
        return (
          <text
            x="16"
            y="20"
            textAnchor="middle"
            fill={palette.fg}
            fontSize={symbol.length > 3 ? '8.5' : '10.5'}
            fontWeight="700"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {symbol.slice(0, 4)}
          </text>
        );
    }
  };

  return (
    <div className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {imageUrl && !imgFailed ? (
        <img
          src={imageUrl}
          alt={symbol}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full rounded-full object-cover bg-[#F5F1E8] dark:bg-[#151123]"
        />
      ) : (
        <svg viewBox="0 0 32 32" className="w-full h-full rounded-full">
          <circle cx="16" cy="16" r="16" fill={palette.bg} />
          {renderGlyph()}
        </svg>
      )}
      {showBadge && chainColor && (
        <span
          className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full border-2 border-[#FAF8F4] dark:border-[#0D0B17] flex items-center justify-center text-[8px] font-bold text-white"
          style={{ backgroundColor: chainColor }}
          title={NETWORKS[chainId!]?.name}
        >
          {NETWORKS[chainId!]?.shortName.slice(0, 1)}
        </span>
      )}
    </div>
  );
}
