import React from 'react';
import { Check, Copy, Snowflake } from 'lucide-react';
import type { CardNetwork } from '../catalog/virtualCards';

export type SupportedCryptoAssetId = 'BTC' | 'ETH' | 'BNB' | 'SOL' | 'TRX' | 'USDT';

export const DEFAULT_SUPPORTED_CRYPTO_ASSETS: SupportedCryptoAssetId[] = [
  'BTC',
  'ETH',
  'BNB',
  'SOL',
  'TRX',
  'USDT',
];

/**
 * Reusable Top-Left Golden Shield + Royal Crown + Stylized "S" + Orbital Ring Logo
 * plus Brand Wordmark ("Safe" in metallic silver, "Wallet" in metallic gold) & tagline.
 */
export function SafeWalletLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2 sm:gap-3 min-w-0">
      {/* Golden Shield, Crown, Stylized S & Orbital Ring */}
      <svg
        viewBox="0 0 116 116"
        className={compact ? 'w-10 h-10 sm:w-12 sm:h-12 shrink-0' : 'w-11 h-11 sm:w-14 sm:h-14 shrink-0'}
        aria-label="SafeWallet Golden Shield Logo"
      >
        <defs>
          <linearGradient id="swGoldMain" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFF5B8" />
            <stop offset="28%" stopColor="#FFD700" />
            <stop offset="65%" stopColor="#D4AF37" />
            <stop offset="100%" stopColor="#8A6211" />
          </linearGradient>
          <linearGradient id="swGoldDeep" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#261B06" />
            <stop offset="50%" stopColor="#140E04" />
            <stop offset="100%" stopColor="#2A1D06" />
          </linearGradient>
          <linearGradient id="swOrbitGold" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#B8860B" />
            <stop offset="45%" stopColor="#FFF3A8" />
            <stop offset="75%" stopColor="#FFD700" />
            <stop offset="100%" stopColor="#C9971A" />
          </linearGradient>
          <filter id="swGoldGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#FFD700" floodOpacity="0.45" />
          </filter>
        </defs>

        {/* Back arc of orbital ring */}
        <path
          d="M 18 70 C 12 46, 84 36, 98 52"
          fill="none"
          stroke="url(#swOrbitGold)"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity="0.45"
        />

        {/* Royal 5-Point Crown above Shield */}
        <g filter="url(#swGoldGlow)">
          <path
            d="M 35 28 L 31 15 L 44 21 L 58 10 L 72 21 L 85 15 L 81 28 Z"
            fill="url(#swGoldMain)"
            stroke="#FFF4B0"
            strokeWidth="0.9"
            strokeLinejoin="round"
          />
          <circle cx="31" cy="13.5" r="2.2" fill="#FFF3A8" />
          <circle cx="58" cy="8.5" r="2.8" fill="#FFF7C4" />
          <circle cx="85" cy="13.5" r="2.2" fill="#FFF3A8" />
          <rect x="35" y="26.5" width="46" height="3.2" rx="1.4" fill="url(#swGoldMain)" />
        </g>

        {/* Outer Beveled Golden Shield */}
        <path
          d="M 27 33 Q 58 26 89 33 L 86 68 C 84 85 72 98 58 106 C 44 98 32 85 30 68 Z"
          fill="url(#swGoldMain)"
          filter="url(#swGoldGlow)"
        />
        {/* Inner Deep Obsidian-Gold Shield Recess */}
        <path
          d="M 32 37.5 Q 58 31.5 84 37.5 L 81.5 67 C 79.8 81.5 69.5 92.5 58 99.5 C 46.5 92.5 36.2 81.5 34.5 67 Z"
          fill="url(#swGoldDeep)"
          stroke="#D4AF37"
          strokeWidth="1.2"
        />

        {/* Bold Stylized 3D Letter S */}
        <path
          d="M 75 45 L 47 45 C 40 45 38 51 42 56 L 67 64 C 74 66.5 76 74 71 80 C 67 84.5 61 86 53 86 L 39 84 L 41 75 L 57 76.5 C 62 76.5 63.5 73 59.5 71 L 39 63 C 33 60 33 49 38 43.5 C 42 39 48 38 56 38 L 76 39 Z"
          fill="url(#swGoldMain)"
          stroke="#FFF5B8"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />

        {/* Front sweeping golden orbital ring */}
        <path
          d="M 20 56 C 4 74, 24 91, 64 81 C 94 73, 111 59, 100 47 C 96 42, 89 41, 84 42 C 95 45, 97 56, 74 68 C 44 82, 16 79, 20 56 Z"
          fill="url(#swOrbitGold)"
          filter="url(#swGoldGlow)"
        />
      </svg>

      {/* Subtle Vertical Gold Hairline Separator */}
      <div
        aria-hidden="true"
        className="w-[1px] h-9 sm:h-11 bg-gradient-to-b from-transparent via-[#D4AF37]/80 to-transparent shrink-0"
      />

      {/* Brand Wordmark & Tagline */}
      <div className="min-w-0 leading-none">
        <div className="font-display font-extrabold tracking-tight text-lg sm:text-2xl md:text-[26px] leading-none flex items-baseline whitespace-nowrap">
          <span
            className="bg-gradient-to-b from-[#FFFFFF] via-[#E8ECF0] to-[#9EA4AD] bg-clip-text text-transparent drop-shadow-[0_1px_6px_rgba(255,255,255,0.2)]"
          >
            Safe
          </span>
          <span
            className="bg-gradient-to-b from-[#FFF3A8] via-[#FFD700] to-[#B8860B] bg-clip-text text-transparent drop-shadow-[0_1px_8px_rgba(255,215,0,0.3)]"
          >
            Wallet
          </span>
        </div>
        <div className="mt-1 text-[7px] sm:text-[9px] font-semibold tracking-[0.2em] uppercase whitespace-nowrap">
          <span className="text-[#E0E0E0]">YOUR CRYPTO, YOUR </span>
          <span className="text-[#FFD700]">CONTROL</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Brushed Metallic Gold EMV Chip
 */
export function CardChip() {
  return (
    <div
      className="w-10 h-7 sm:w-12 sm:h-9 rounded-[6px] sm:rounded-[8px] p-[1.2px] bg-gradient-to-br from-[#FFF3A8] via-[#FFD700] to-[#7A540B] shadow-[inset_0_1px_1px_rgba(255,255,255,0.65),0_4px_12px_rgba(0,0,0,0.65)] shrink-0"
      aria-label="Metallic EMV Chip"
    >
      <svg viewBox="0 0 56 42" className="w-full h-full rounded-[5px] sm:rounded-[7px]" aria-hidden="true">
        <defs>
          <linearGradient id="swEmvGold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFE885" />
            <stop offset="35%" stopColor="#D4AF37" />
            <stop offset="65%" stopColor="#F8DB70" />
            <stop offset="100%" stopColor="#9A6F14" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="56" height="42" rx="6" fill="url(#swEmvGold)" />
        <path
          d="M 18 0 V 14 Q 18 18 22 18 H 34 Q 38 18 38 14 V 0
             M 18 42 V 28 Q 18 24 22 24 H 34 Q 38 24 38 28 V 42
             M 0 14 H 18 M 38 14 H 56
             M 0 28 H 18 M 38 28 H 56
             M 28 18 V 24"
          fill="none"
          stroke="#4A3306"
          strokeWidth="1.5"
          strokeOpacity="0.72"
        />
      </svg>
    </div>
  );
}

/**
 * Crisp White Contactless NFC Payment Waves
 */
export function ContactlessIcon() {
  return (
    <svg
      viewBox="0 0 28 28"
      className="w-5 h-5 sm:w-6 sm:h-6 text-[#FFFFFF] shrink-0 drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]"
      fill="none"
      aria-label="Contactless Payment"
    >
      <path d="M 6.5 11.2 a 5.2 5.2 0 0 1 0 5.6" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M 10.5 8.8 a 9.2 9.2 0 0 1 0 10.4" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M 14.5 6.4 a 13.2 13.2 0 0 1 0 15.2" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M 18.5 4.0 a 17.2 17.2 0 0 1 0 20.0" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Top-Right Multi-Chain Card Badge & Bottom-Right Authorized Network Mark
 * Strictly enforces: NEVER display Visa/Mastercard logos unless officially authorized by a live issuer.
 */
export function CardNetworkBadge({
  position,
  network = 'safewallet',
  isAuthorizedPaymentNetwork = false,
  cardTypeLabel = 'Crypto Card',
  badgeText = 'Multi-Chain Card',
}: {
  position: 'top-right' | 'bottom-right';
  network?: CardNetwork;
  isAuthorizedPaymentNetwork?: boolean;
  cardTypeLabel?: string;
  badgeText?: string;
}) {
  if (position === 'top-right') {
    return (
      <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-[#090A0F]/85 border border-[#D4AF37]/80 shadow-[0_0_16px_rgba(255,215,0,0.18)] shrink-0">
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FFD700] shrink-0" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.6" />
          <ellipse cx="12" cy="12" rx="4.5" ry="9.5" stroke="currentColor" strokeWidth="1.4" />
          <path d="M 2.8 9 h 18.4 M 2.8 15 h 18.4 M 12 2.5 v 19" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        <span className="text-[9px] sm:text-[11px] font-semibold tracking-wide text-[#F3D578] whitespace-nowrap">
          {badgeText}
        </span>
      </div>
    );
  }

  // Bottom-Right: Authorized payment network mark ONLY when officially live-issued & authorized
  const showOfficialVisa = isAuthorizedPaymentNetwork && network === 'visa';
  const showOfficialMc = isAuthorizedPaymentNetwork && network === 'mastercard';

  return (
    <div className="text-right shrink-0 select-none">
      {showOfficialVisa ? (
        <div className="font-display italic font-black text-xl sm:text-2xl tracking-wider text-[#FFFFFF] leading-none drop-shadow-[0_2px_8px_rgba(0,0,0,0.75)]">
          VISA
        </div>
      ) : showOfficialMc ? (
        <div className="inline-flex items-center justify-end" aria-label="Mastercard">
          <svg viewBox="0 0 42 26" className="w-10 h-6 sm:w-12 sm:h-7" aria-hidden="true">
            <circle cx="15" cy="13" r="10" fill="#EB001B" fillOpacity="0.95" />
            <circle cx="27" cy="13" r="10" fill="#F79E1B" fillOpacity="0.95" />
            <path d="M21 5.1a10 10 0 0 0 0 15.8 10 10 0 0 0 0-15.8z" fill="#FF5F00" />
          </svg>
        </div>
      ) : (
        <div className="font-display font-extrabold text-sm sm:text-base tracking-wider leading-none bg-gradient-to-b from-[#FFFFFF] to-[#C0C0C0] bg-clip-text text-transparent">
          SW88 USD
        </div>
      )}
      <div className="mt-0.5 text-[9px] sm:text-[11px] font-semibold tracking-wide text-[#F3D578] leading-none">
        {cardTypeLabel}
      </div>
    </div>
  );
}

/**
 * Glossy Gold-Rimmed Supported Cryptocurrency Icons (BTC, ETH, BNB, SOL, TRX, USDT)
 * Displays ONLY networks/assets actually supported by this card.
 */
export function CryptoAssetIcons({
  supportedAssets = DEFAULT_SUPPORTED_CRYPTO_ASSETS,
}: {
  supportedAssets?: SupportedCryptoAssetId[];
}) {
  const uniqueAssets = Array.from(new Set(supportedAssets));
  if (uniqueAssets.length === 0) return null;

  const renderGlyph = (asset: SupportedCryptoAssetId) => {
    switch (asset) {
      case 'BTC':
        return (
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#FFA726] via-[#F7931A] to-[#B85E00] flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-3/5 h-3/5 text-white" fill="currentColor" aria-hidden="true">
              <path d="M14.8 11.4c1-.5 1.6-1.4 1.4-2.7-.2-1.7-1.5-2.4-3.3-2.6V4h-1.4v2h-1.2V4H9v2H6.5v1.5h1.2c.6 0 .8.3.8.7v7.5c0 .4-.2.7-.8.7H6.5V18H9v2h1.3v-2h1.2v2h1.4v-2c2.4-.2 4-1.2 4.2-3.3.1-1.6-.6-2.8-2.3-3.3zM10.4 7.7h1.9c1.1 0 1.8.4 1.8 1.3s-.7 1.4-1.8 1.4h-1.9V7.7zm2.2 8.6h-2.2v-3.1h2.2c1.3 0 2.1.5 2.1 1.6 0 1.1-.8 1.5-2.1 1.5z" />
            </svg>
          </div>
        );
      case 'ETH':
        return (
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#3A4352] via-[#1C222B] to-[#0B0E14] flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-3/5 h-3/5" fill="none" aria-hidden="true">
              <path d="M12 3L6.5 12.2L12 15.4L17.5 12.2L12 3Z" fill="#E6ECF5" />
              <path d="M12 16.7L6.5 13.5L12 21L17.5 13.5L12 16.7Z" fill="#A9B6C8" />
            </svg>
          </div>
        );
      case 'BNB':
        return (
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#FFE066] via-[#F3BA2F] to-[#A87606] flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-3/5 h-3/5 text-white" fill="currentColor" aria-hidden="true">
              <path d="M12 4.5L15.1 7.6L13.3 9.4L12 8.1L10.7 9.4L8.9 7.6L12 4.5ZM6.9 9.6L8.7 11.4L6.9 13.2L5.1 11.4L6.9 9.6ZM17.1 9.6L18.9 11.4L17.1 13.2L15.3 11.4L17.1 9.6ZM12 9.6L13.8 11.4L12 13.2L10.2 11.4L12 9.6ZM12 19.5L8.9 16.4L10.7 14.6L12 15.9L13.3 14.6L15.1 16.4L12 19.5Z" />
            </svg>
          </div>
        );
      case 'SOL':
        return (
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#181B24] via-[#0B0D12] to-[#050507] flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-3/5 h-3/5" aria-hidden="true">
              <defs>
                <linearGradient id="swSolBar" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#00FFA3" />
                  <stop offset="50%" stopColor="#03E1FF" />
                  <stop offset="100%" stopColor="#DC1FFF" />
                </linearGradient>
              </defs>
              <path d="M6.5 7.5L8.2 5.8H18L16.3 7.5H6.5Z" fill="url(#swSolBar)" />
              <path d="M6.5 12.8H16.3L18 11.1H8.2L6.5 12.8Z" fill="url(#swSolBar)" />
              <path d="M6.5 18.2L8.2 16.5H18L16.3 18.2H6.5Z" fill="url(#swSolBar)" />
            </svg>
          </div>
        );
      case 'TRX':
        return (
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#FF3B3B] via-[#DC1414] to-[#7F0606] flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-3/5 h-3/5 text-white" fill="none" aria-hidden="true">
              <path d="M5.2 6.2L18.8 8.8L11.4 19.2L5.2 6.2Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
              <path d="M5.2 6.2L12.6 11.5L18.8 8.8M12.6 11.5L11.4 19.2" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </div>
        );
      case 'USDT':
        return (
          <div className="w-full h-full rounded-full bg-gradient-to-br from-[#32C59B] via-[#26A17B] to-[#115E46] flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-3/5 h-3/5 text-white" fill="currentColor" aria-hidden="true">
              <path d="M6.5 6.5H17.5V9H13.3V11.2C16.1 11.3 18.2 11.9 18.2 12.6C18.2 13.3 16.1 13.9 13.3 14.1V18.5H10.7V14.1C7.9 13.9 5.8 13.3 5.8 12.6C5.8 11.9 7.9 11.3 10.7 11.2V9H6.5V6.5ZM12 13.4C14.7 13.4 16.7 13 16.7 12.6C16.7 12.2 14.7 11.9 12 11.9C9.3 11.9 7.3 12.2 7.3 12.6C7.3 13 9.3 13.4 12 13.4Z" />
            </svg>
          </div>
        );
    }
  };

  return (
    <div className="flex items-center gap-1 sm:gap-1.5" aria-label="Supported Cryptocurrencies">
      {uniqueAssets.map((asset) => (
        <div key={asset} className="relative flex flex-col items-center" title={asset}>
          <div className="w-6 h-6 sm:w-8 sm:h-8 rounded-full p-[1.5px] bg-gradient-to-br from-[#FFF4B0] via-[#D4AF37] to-[#6B4A08] shadow-[0_6px_14px_rgba(0,0,0,0.8)]">
            {renderGlyph(asset)}
          </div>
          {/* Glossy subtle gold-black surface reflection */}
          <div
            aria-hidden="true"
            className="w-4 sm:w-6 h-1 mt-0.5 rounded-full bg-gradient-to-r from-transparent via-[#FFD700]/35 to-transparent blur-[1px]"
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Dynamic Cardholder Details Section
 * Never generates fake numbers/CVVs/expiries. Unissued/preview cards are clearly labeled VIRTUAL PREVIEW / DEMO.
 */
export function CardholderDetails({
  cardholderName,
  cardNumberDisplay,
  expiryDisplay,
  isIssuedCard,
  previewLabel = 'VIRTUAL PREVIEW',
  statusLabel,
  onCopyNumber,
  copied,
}: {
  cardholderName: string;
  cardNumberDisplay?: string | null;
  expiryDisplay?: string | null;
  isIssuedCard: boolean;
  previewLabel?: string;
  statusLabel?: string;
  onCopyNumber?: () => void;
  copied?: boolean;
}) {
  return (
    <div className="space-y-1 sm:space-y-1.5 min-w-0">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-[8px] sm:text-[10px] font-semibold tracking-[0.18em] uppercase text-[#D4AF37]">
            CARD HOLDER
          </span>
          {!isIssuedCard && (
            <span className="text-[8px] sm:text-[9px] font-bold tracking-wider uppercase px-1.5 py-0.5 rounded bg-[#FFD700]/15 border border-[#FFD700]/45 text-[#FFD700]">
              {previewLabel}
            </span>
          )}
          {isIssuedCard && statusLabel && (
            <span className="text-[8px] sm:text-[9px] font-semibold tracking-wider uppercase text-[#C0C0C0]">
              {statusLabel}
            </span>
          )}
        </div>
        <div className="text-sm sm:text-lg font-bold tracking-wide text-[#FFFFFF] truncate drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
          {cardholderName || 'SAFEWALLET HOLDER'}
        </div>
      </div>

      {/* Card Number — strictly provider-issued or clearly marked preview */}
      <div className="flex items-center gap-2">
        <div
          className="font-mono text-xs sm:text-base md:text-[17px] font-bold tracking-[0.14em] tabular-nums truncate bg-gradient-to-b from-[#FFF6BF] via-[#FFD700] to-[#C69214] bg-clip-text text-transparent drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
        >
          {isIssuedCard && cardNumberDisplay ? cardNumberDisplay : 'NOT ACTIVATED · PREVIEW'}
        </div>
        {isIssuedCard && cardNumberDisplay && onCopyNumber && (
          <button
            type="button"
            onClick={onCopyNumber}
            aria-label="Copy card number"
            className="p-1 rounded-md bg-white/10 hover:bg-[#FFD700]/25 text-[#FFF2A8] transition-colors shrink-0"
          >
            {copied ? (
              <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-300" />
            ) : (
              <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            )}
          </button>
        )}
      </div>

      {/* VALID THRU — strictly only shown when provider-issued */}
      <div className="flex items-center gap-2 text-[9px] sm:text-[11px] text-[#C0C0C0]">
        {isIssuedCard && expiryDisplay ? (
          <>
            <span className="text-[7px] sm:text-[8px] leading-[1.05] uppercase tracking-wider text-[#C0C0C0]">
              VALID
              <br />
              THRU
            </span>
            <span className="w-[1px] h-4 bg-[#D4AF37]/50" aria-hidden="true" />
            <span className="font-mono text-xs sm:text-sm font-semibold tabular-nums text-[#FFFFFF]">
              {expiryDisplay}
            </span>
          </>
        ) : (
          <span className="text-[9px] sm:text-[10px] tracking-wide text-[#C0C0C0]">
            {isIssuedCard ? 'ACTIVE WALLET CARD' : 'DEMO / VIRTUAL PREVIEW — NO PAYMENT CREDENTIALS'}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Lower-Left Security & Trust Features Bar
 */
export function CardSecurityFeatures() {
  return (
    <div className="flex items-center gap-2 sm:gap-3 text-[8px] sm:text-[10px] leading-tight text-[#E5E7EB]">
      <div className="flex items-center gap-1 sm:gap-1.5">
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FFD700] shrink-0" fill="none" aria-hidden="true">
          <path d="M12 3L5 6V11.5C5 16.2 8 20.1 12 21.5C16 20.1 19 16.2 19 11.5V6L12 3Z" stroke="currentColor" strokeWidth="1.7" />
          <rect x="9.5" y="11" width="5" height="4.2" rx="0.8" fill="currentColor" />
          <path d="M10.5 11V9.5A1.5 1.5 0 0 1 13.5 9.5V11" stroke="currentColor" strokeWidth="1.4" />
        </svg>
        <span className="whitespace-nowrap">
          Secure
          <br />
          &amp; Trusted
        </span>
      </div>

      <span aria-hidden="true" className="w-[1px] h-5 bg-[#C0C0C0]/30 shrink-0" />

      <div className="flex items-center gap-1 sm:gap-1.5">
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FFD700] shrink-0" fill="currentColor" aria-hidden="true">
          <path d="M13.5 2L5 13.5H11.5L10.5 22L19 10.5H12.5L13.5 2Z" />
        </svg>
        <span className="whitespace-nowrap">
          Fast
          <br />
          Transactions
        </span>
      </div>

      <span aria-hidden="true" className="w-[1px] h-5 bg-[#C0C0C0]/30 shrink-0" />

      <div className="flex items-center gap-1 sm:gap-1.5">
        <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#FFD700] shrink-0" fill="none" aria-hidden="true">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
          <ellipse cx="12" cy="12" rx="4.2" ry="9" stroke="currentColor" strokeWidth="1.3" />
          <path d="M3.5 9H20.5M3.5 15H20.5" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        <span className="whitespace-nowrap">
          Worldwide
          <br />
          Payments
        </span>
      </div>
    </div>
  );
}

/**
 * 3D Illuminated Golden Globe & Orbital Light Rings (Center-Right Visual)
 */
function GoldenOrbitalGlobeSvg() {
  return (
    <svg
      viewBox="0 0 360 220"
      className="w-full h-full pointer-events-none select-none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="swGlobeAura" cx="56%" cy="55%" r="50%">
          <stop offset="0%" stopColor="#FFD700" stopOpacity="0.45" />
          <stop offset="48%" stopColor="#D4AF37" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#050505" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="swGlobeBody" cx="54%" cy="34%" r="58%">
          <stop offset="0%" stopColor="#5C4008" />
          <stop offset="45%" stopColor="#1D1506" />
          <stop offset="85%" stopColor="#09080A" />
          <stop offset="100%" stopColor="#050505" />
        </radialGradient>
        <linearGradient id="swGlobeRim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF5B8" />
          <stop offset="45%" stopColor="#FFD700" />
          <stop offset="100%" stopColor="#8A6211" stopOpacity="0.25" />
        </linearGradient>
        <linearGradient id="swRingLight" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#FFD700" stopOpacity="0.15" />
          <stop offset="35%" stopColor="#FFF4B0" stopOpacity="0.95" />
          <stop offset="70%" stopColor="#FFD700" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#D4AF37" stopOpacity="0.1" />
        </linearGradient>
        <clipPath id="swGlobeClip">
          <circle cx="200" cy="138" r="88" />
        </clipPath>
      </defs>

      {/* Outer Golden Atmospheric Glow */}
      <circle cx="200" cy="135" r="115" fill="url(#swGlobeAura)" />

      {/* Back Orbital Light Ring */}
      <ellipse
        cx="196"
        cy="126"
        rx="145"
        ry="34"
        transform="rotate(-14 196 126)"
        fill="none"
        stroke="url(#swRingLight)"
        strokeWidth="1.6"
        opacity="0.72"
      />
      <ellipse
        cx="206"
        cy="132"
        rx="132"
        ry="46"
        transform="rotate(9 206 132)"
        fill="none"
        stroke="url(#swRingLight)"
        strokeWidth="1.15"
        opacity="0.52"
      />

      {/* Main 3D Dark-Gold Globe Sphere */}
      <circle
        cx="200"
        cy="138"
        r="88"
        fill="url(#swGlobeBody)"
        stroke="url(#swGlobeRim)"
        strokeWidth="1.8"
      />

      {/* Illuminated Dotted Continent Lights inside Globe */}
      <g clipPath="url(#swGlobeClip)" fill="#FFE066">
        {/* Subtle latitude/longitude golden mesh */}
        <ellipse cx="200" cy="138" rx="88" ry="30" fill="none" stroke="#D4AF37" strokeOpacity="0.14" strokeWidth="0.8" />
        <ellipse cx="200" cy="138" rx="46" ry="88" fill="none" stroke="#D4AF37" strokeOpacity="0.14" strokeWidth="0.8" />
        {/* North America & Europe/Africa/Asia stylized glowing city-light clusters */}
        {[
          [148, 92, 2.2], [156, 86, 2.6], [164, 82, 2.4], [173, 78, 2.8], [182, 74, 2.2],
          [158, 96, 2.1], [167, 93, 2.5], [176, 89, 2.3], [184, 86, 2.0], [168, 104, 2.4],
          [178, 100, 2.7], [188, 96, 2.2], [175, 112, 2.1], [184, 108, 2.5], [193, 104, 1.9],
          [204, 72, 2.2], [214, 76, 2.5], [223, 81, 2.6], [233, 88, 2.4], [242, 95, 2.1],
          [210, 88, 2.4], [220, 92, 2.8], [231, 98, 2.5], [244, 105, 2.2], [254, 112, 2.0],
          [214, 106, 2.2], [225, 110, 2.6], [236, 115, 2.3], [248, 120, 2.1],
          [152, 114, 1.8], [162, 119, 2.0], [195, 82, 2.3], [202, 94, 2.1], [238, 82, 1.8],
          [190, 68, 2.1], [199, 64, 2.4], [218, 69, 2.0], [228, 74, 2.2], [161, 76, 1.9],
        ].map(([cx, cy, r], idx) => (
          <circle
            key={idx}
            cx={cx}
            cy={cy}
            r={r}
            opacity={idx % 3 === 0 ? 0.95 : idx % 2 === 0 ? 0.72 : 0.5}
          />
        ))}
        {/* Top Hemisphere Golden Rim Highlight */}
        <path
          d="M 122 108 A 88 88 0 0 1 278 108"
          fill="none"
          stroke="#FFF4B0"
          strokeWidth="2.4"
          opacity="0.7"
        />
      </g>

      {/* Front Orbital Light Sweep */}
      <path
        d="M 64 150 C 115 178, 265 148, 336 96"
        fill="none"
        stroke="url(#swRingLight)"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
      />
    </svg>
  );
}

export interface SafeWalletCardProps {
  cardholderName: string;
  /** Real provider-issued card number (masked or revealed). Omit or pass null for preview/unissued cards. */
  cardNumberDisplay?: string | null;
  /** Provider-issued expiry (MM/YY). Omit or pass null for preview/unissued cards. */
  expiryDisplay?: string | null;
  /** Whether a real card has been issued by SafeWallet or a licensed payment issuer */
  isIssuedCard?: boolean;
  /** Label shown when card is NOT yet issued/activated */
  previewLabel?: string;
  /** Official network ('safewallet' | 'visa' | 'mastercard') */
  network?: CardNetwork;
  /** Set true ONLY when officially issued by a licensed Visa/Mastercard issuer */
  isAuthorizedPaymentNetwork?: boolean;
  /** Card type label in bottom right (default: 'Crypto Card') */
  cardTypeLabel?: string;
  /** Card status text (e.g. 'ACTIVE · VIP', 'FROZEN', etc.) */
  statusLabel?: string;
  /** Balance text shown subtly if desired (e.g. '$1,250.00') */
  balanceDisplay?: string | null;
  /** Only display networks/assets actually supported by the card */
  supportedAssets?: SupportedCryptoAssetId[];
  /** Optional security PIN / CVV for back side when flipped */
  pinOrCvvLabel?: string;
  pinOrCvvValue?: string | null;
  revealed?: boolean;
  flipped?: boolean;
  frozen?: boolean;
  backSummary?: string;
  footerRef?: string;
  onCopyNumber?: () => void;
  onCopyPin?: () => void;
  copiedField?: string | null;
  className?: string;
}

/**
 * Permanent Visual Design Standard: SafeWallet — Premium Black & Gold Edition (3:2 aspect ratio)
 */
export function SafeWalletCard({
  cardholderName,
  cardNumberDisplay,
  expiryDisplay,
  isIssuedCard = false,
  previewLabel = 'VIRTUAL PREVIEW',
  network = 'safewallet',
  isAuthorizedPaymentNetwork = false,
  cardTypeLabel = 'Crypto Card',
  statusLabel,
  balanceDisplay,
  supportedAssets = DEFAULT_SUPPORTED_CRYPTO_ASSETS,
  pinOrCvvLabel = 'PIN',
  pinOrCvvValue,
  revealed = false,
  flipped = false,
  frozen = false,
  backSummary = 'SafeWallet Multi-Chain Card. All credentials remain cryptographically protected.',
  footerRef = 'SAFEWALLET BLACK & GOLD',
  onCopyNumber,
  onCopyPin,
  copiedField,
  className = '',
}: SafeWalletCardProps) {
  return (
    <div
      className={`relative aspect-[3/2] w-full max-w-[540px] rounded-[20px] sm:rounded-[28px] overflow-hidden select-none border-[1.75px] border-[#D4AF37]/85 bg-gradient-to-br from-[#050505] via-[#111318] to-[#050505] shadow-[0_28px_70px_-24px_rgba(0,0,0,0.88),inset_0_1px_1px_rgba(255,243,168,0.4),inset_0_-1px_1px_rgba(212,175,55,0.28)] ${className}`}
    >
      {/* Subtle Carbon-Fiber Diagonal Micro-Texture & Deep Metallic Sheen */}
      <div
        aria-hidden="true"
        className="absolute inset-0 opacity-35 pointer-events-none"
        style={{
          backgroundImage:
            'repeating-linear-gradient(135deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 2px, transparent 2px, transparent 8px), radial-gradient(circle at 74% 48%, rgba(255,215,0,0.16), transparent 52%), radial-gradient(circle at 14% 16%, rgba(212,175,55,0.14), transparent 44%)',
        }}
      />

      {/* Top-Right Diagonal Gold Edge Highlight & Bottom-Right Sweeping Metallic Gold Ribbon */}
      <svg
        viewBox="0 0 600 400"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="swGoldRibbon" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#8A6211" />
            <stop offset="45%" stopColor="#FFD700" />
            <stop offset="75%" stopColor="#FFF3A8" />
            <stop offset="100%" stopColor="#D4AF37" />
          </linearGradient>
          <linearGradient id="swCornerCarbon" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#14161D" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#050505" stopOpacity="0.98" />
          </linearGradient>
        </defs>
        {/* Top-Right Subtle Gold Slash */}
        <path d="M 480 0 L 535 0 L 495 45 L 470 45 Z" fill="url(#swGoldRibbon)" opacity="0.55" />
        {/* Bottom-Right Sweeping Metallic Gold Arc */}
        <path
          d="M 310 400 Q 430 302 600 250 L 600 400 Z"
          fill="url(#swCornerCarbon)"
        />
        <path
          d="M 306 400 Q 430 296 600 242 L 600 264 Q 445 314 338 400 Z"
          fill="url(#swGoldRibbon)"
          opacity="0.92"
        />
        <path
          d="M 358 400 Q 465 326 600 278"
          fill="none"
          stroke="#FFF4B0"
          strokeWidth="1.2"
          opacity="0.45"
        />
      </svg>

      {/* Frozen State Overlay */}
      {frozen && (
        <div className="absolute inset-0 z-30 bg-[#050505]/78 backdrop-blur-[3px] flex flex-col items-center justify-center gap-2 text-center px-6">
          <Snowflake className="w-8 h-8 text-sky-300" />
          <div className="text-sm font-bold text-[#FFFFFF]">Card Frozen</div>
          <div className="text-xs text-[#C0C0C0]">
            Authorizations and transfers are paused until unfrozen.
          </div>
        </div>
      )}

      {!flipped ? (
        <div className="relative z-10 h-full p-3.5 sm:p-5 flex flex-col justify-between text-[#FFFFFF]">
          {/* TOP ROW: Shield Logo + Brand Wordmark + Multi-Chain Badge */}
          <div className="flex items-start justify-between gap-2">
            <SafeWalletLogo />
            <div className="flex flex-col items-end gap-1 shrink-0">
              <CardNetworkBadge position="top-right" />
              {balanceDisplay && (
                <div className="font-mono text-xs sm:text-sm font-bold tabular-nums text-[#FFF3A8] drop-shadow-[0_1px_6px_rgba(0,0,0,0.8)]">
                  {balanceDisplay}
                </div>
              )}
            </div>
          </div>

          {/* MIDDLE ROW: Left EMV Chip + Contactless + Cardholder | Right 3D Globe + Crypto Icons */}
          <div className="relative flex-1 grid grid-cols-12 items-center gap-1 my-1">
            {/* LEFT SECTION (cols 1-7) */}
            <div className="col-span-7 relative z-20 flex flex-col justify-center gap-2 sm:gap-2.5 pr-1">
              <div className="flex items-center gap-2.5 sm:gap-3">
                <CardChip />
                <ContactlessIcon />
              </div>

              <CardholderDetails
                cardholderName={cardholderName}
                cardNumberDisplay={cardNumberDisplay}
                expiryDisplay={expiryDisplay}
                isIssuedCard={isIssuedCard}
                previewLabel={previewLabel}
                statusLabel={statusLabel}
                onCopyNumber={onCopyNumber}
                copied={copiedField === 'sw_pan' || copiedField === 'primary'}
              />
            </div>

            {/* CENTER-RIGHT SECTION: 3D Golden Globe + Orbital Rings + Supported Crypto Icons */}
            <div className="col-span-5 relative h-full flex flex-col items-end justify-end">
              <div className="absolute -inset-y-5 -left-14 -right-4 sm:-inset-y-6 sm:-left-16 sm:-right-5 z-10 pointer-events-none">
                <GoldenOrbitalGlobeSvg />
              </div>
              <div className="relative z-20 mb-0.5 sm:mb-1">
                <CryptoAssetIcons supportedAssets={supportedAssets} />
              </div>
            </div>
          </div>

          {/* LOWER ROW: Security Trust Features | Bottom-Right Authorized Network + Crypto Card */}
          <div className="relative z-20 flex items-end justify-between gap-2 pt-1">
            <CardSecurityFeatures />
            <CardNetworkBadge
              position="bottom-right"
              network={network}
              isAuthorizedPaymentNetwork={isAuthorizedPaymentNetwork}
              cardTypeLabel={cardTypeLabel}
            />
          </div>
        </div>
      ) : (
        /* FLIPPED BACK SIDE — Maintains Exact Black & Gold Luxury Identity */
        <div className="relative z-10 h-full py-4 sm:py-5 flex flex-col justify-between text-[#FFFFFF]">
          <div className="w-full h-10 sm:h-12 bg-[#020203] border-y border-[#D4AF37]/40" />

          <div className="px-4 sm:px-6 space-y-2.5 sm:space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="flex-1 h-9 rounded-md bg-gradient-to-r from-[#F5F5F5] to-[#DCDCDC] px-3 flex items-center justify-between text-[#111318]">
                <span className="text-[11px] font-semibold italic truncate">
                  {cardholderName || 'SAFEWALLET HOLDER'}
                </span>
                <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-600 shrink-0">
                  Authorized Signature
                </span>
              </div>
              <div className="h-9 px-3 rounded-md bg-[#FFF8DB] border border-[#D4AF37] text-[#111318] flex items-center gap-2 shrink-0">
                <span className="text-[10px] font-bold text-[#7A540B]">{pinOrCvvLabel}</span>
                <span className="font-mono text-sm font-bold tabular-nums">
                  {isIssuedCard && revealed && pinOrCvvValue ? pinOrCvvValue : '•••'}
                </span>
                {isIssuedCard && pinOrCvvValue && onCopyPin && (
                  <button
                    type="button"
                    onClick={onCopyPin}
                    aria-label="Copy security code"
                    className="text-[#7A540B] hover:text-[#050505]"
                  >
                    {copiedField === 'sw_pin' || copiedField === 'pin' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
            <p className="text-[10px] sm:text-[11px] leading-relaxed text-[#C0C0C0]">{backSummary}</p>
          </div>

          <div className="px-4 sm:px-6 flex items-center justify-between text-[10px] sm:text-[11px] text-[#D4AF37]">
            <span className="font-semibold tracking-wider">SAFEWALLET · BLACK &amp; GOLD EDITION</span>
            <span className="font-mono tabular-nums text-[#C0C0C0]">{footerRef}</span>
          </div>
        </div>
      )}
    </div>
  );
}
