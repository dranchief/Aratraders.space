import { ethers } from 'ethers';
import { ed25519 } from '@noble/curves/ed25519.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { base58, base58xrp, base64, bech32, createBase58check, hex } from '@scure/base';
import * as btc from '@scure/btc-signer';
import { ChainId, FiatCurrency } from '../types/wallet';

const b58check = createBase58check(sha256);

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((s, a) => s + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

/**
 * SLIP-0010 Ed25519 hardened key derivation (used by Trust Wallet for Solana m/44'/501'/0')
 */
function deriveSlip10Ed25519(seed: Uint8Array, indices: number[]): Uint8Array {
  const edSeedKey = new TextEncoder().encode('ed25519 seed');
  let I = hmac(sha512, edSeedKey, seed);
  let key = I.slice(0, 32);
  let chainCode = I.slice(32, 64);

  for (const idx of indices) {
    const hardened = (idx | 0x80000000) >>> 0;
    const data = new Uint8Array(37);
    data[0] = 0x00;
    data.set(key, 1);
    new DataView(data.buffer).setUint32(33, hardened, false);
    I = hmac(sha512, chainCode, data);
    key = I.slice(0, 32);
    chainCode = I.slice(32, 64);
  }
  return key;
}

function getBitcoinKeyPair(phrase: string): { privateKey: Uint8Array; publicKey: Uint8Array; address: string } {
  const clean = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const btcNode = ethers.HDNodeWallet.fromPhrase(clean, undefined, "m/84'/0'/0'/0/0");
  const privateKey = ethers.getBytes(btcNode.privateKey);
  const publicKey = ethers.getBytes(btcNode.publicKey);
  const pay = btc.p2wpkh(publicKey, btc.NETWORK);
  if (!pay.address) throw new Error('Failed to derive Bitcoin SegWit address');
  return { privateKey, publicKey, address: pay.address };
}

function getTronKeyPair(phrase: string): { privateKeyHex: string; address: string; hexAddress: string } {
  const clean = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const tronNode = ethers.HDNodeWallet.fromPhrase(clean, undefined, "m/44'/195'/0'/0/0");
  const uncompressedHex = ethers.SigningKey.computePublicKey(tronNode.privateKey, false);
  const pubNoPrefix = ethers.getBytes('0x' + uncompressedHex.slice(4));
  const keccak = ethers.getBytes(ethers.keccak256(pubNoPrefix));
  const addr21 = concatBytes(new Uint8Array([0x41]), keccak.slice(12));
  return {
    privateKeyHex: tronNode.privateKey,
    address: b58check.encode(addr21),
    hexAddress: hex.encode(addr21),
  };
}

function getSolanaKeyPair(phrase: string): { privateKey: Uint8Array; publicKey: Uint8Array; address: string } {
  const clean = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const seedHex = ethers.Mnemonic.fromPhrase(clean).computeSeed();
  const seedBytes = ethers.getBytes(seedHex);
  const privateKey = deriveSlip10Ed25519(seedBytes, [44, 501, 0]);
  const publicKey = ed25519.getPublicKey(privateKey);
  return {
    privateKey,
    publicKey,
    address: base58.encode(publicKey),
  };
}

/**
 * Returns the 64-byte Ed25519 secret key ([32-byte private || 32-byte public])
 * compatible with @solana/web3.js Keypair.fromSecretKey(...) for SafeWallet's
 * non-custodial Solana Smart Contract Signer Adapter (Gamba V2 & SPL programs).
 */
export function getSolanaSecretKey64(phrase: string): {
  secretKey: Uint8Array;
  address: string;
} {
  const { privateKey, publicKey, address } = getSolanaKeyPair(phrase);
  const secretKey = new Uint8Array(64);
  secretKey.set(privateKey, 0);
  secretKey.set(publicKey, 32);
  return { secretKey, address };
}

function getDogecoinAddress(phrase: string): string {
  const clean = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const dogeNode = ethers.HDNodeWallet.fromPhrase(clean, undefined, "m/44'/3'/0'/0/0");
  const pubBytes = ethers.getBytes(dogeNode.publicKey);
  const hash160 = ethers.getBytes(ethers.ripemd160(ethers.sha256(pubBytes)));
  return b58check.encode(concatBytes(new Uint8Array([0x1e]), hash160));
}

function getXrpAddress(phrase: string): string {
  const clean = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const xrpNode = ethers.HDNodeWallet.fromPhrase(clean, undefined, "m/44'/144'/0'/0/0");
  const pubBytes = ethers.getBytes(xrpNode.publicKey);
  const hash160 = ethers.getBytes(ethers.ripemd160(ethers.sha256(pubBytes)));
  const payload = concatBytes(new Uint8Array([0x00]), hash160);
  const chk = sha256(sha256(payload)).slice(0, 4);
  return base58xrp.encode(concatBytes(payload, chk));
}

export function generateMnemonic(wordCount: 12 | 24 = 12): string {
  const entropyBytes = wordCount === 24 ? 32 : 16;
  return ethers.Mnemonic.fromEntropy(ethers.randomBytes(entropyBytes)).phrase;
}

export function validateMnemonic(phrase: string): boolean {
  return ethers.Mnemonic.isValidMnemonic(phrase.trim().toLowerCase().replace(/\s+/g, ' '));
}

export function isValidPrivateKey(pk: string): boolean {
  try {
    new ethers.Wallet(pk.trim());
    return true;
  } catch {
    return false;
  }
}

export function isValidAddressForChain(chainId: ChainId, address: string): boolean {
  const a = address.trim();
  if (!a) return false;
  if (
    chainId === 'ethereum' ||
    chainId === 'bsc' ||
    chainId === 'polygon' ||
    chainId === 'arbitrum' ||
    chainId === 'avalanche'
  ) {
    return ethers.isAddress(a);
  }
  if (chainId === 'bitcoin') {
    try {
      if (a.toLowerCase().startsWith('bc1')) {
        const dec = bech32.decode(a.toLowerCase());
        return dec.prefix === 'bc' && dec.words.length >= 2;
      }
      const raw = b58check.decode(a);
      return raw.length === 21 && (raw[0] === 0x00 || raw[0] === 0x05);
    } catch {
      return false;
    }
  }
  if (chainId === 'solana') {
    try {
      return base58.decode(a).length === 32;
    } catch {
      return false;
    }
  }
  if (chainId === 'tron') {
    try {
      const raw = b58check.decode(a);
      return raw.length === 21 && raw[0] === 0x41;
    } catch {
      return false;
    }
  }
  if (chainId === 'ton') return /^(UQ|EQ)[a-zA-Z0-9_-]{46}$/.test(a);
  if (chainId === 'xrp') {
    try {
      const raw = base58xrp.decode(a);
      if (raw.length !== 25 || raw[0] !== 0x00) return false;
      const payload = raw.slice(0, 21);
      const chk = sha256(sha256(payload)).slice(0, 4);
      return chk.every((b, i) => b === raw[21 + i]);
    } catch {
      return false;
    }
  }
  if (chainId === 'dogecoin') {
    try {
      const raw = b58check.decode(a);
      return raw.length === 21 && (raw[0] === 0x1e || raw[0] === 0x16);
    } catch {
      return false;
    }
  }
  return false;
}

export function deriveAddressesFromMnemonic(phrase: string): Record<ChainId, string> {
  const clean = phrase.trim().toLowerCase().replace(/\s+/g, ' ');
  const hd = ethers.HDNodeWallet.fromPhrase(clean);
  const evm = hd.address;
  const btcAddr = getBitcoinKeyPair(clean).address;
  const tronAddr = getTronKeyPair(clean).address;
  const solAddr = getSolanaKeyPair(clean).address;
  const dogeAddr = getDogecoinAddress(clean);
  const xrpAddr = getXrpAddress(clean);

  return {
    bitcoin: btcAddr,
    ethereum: evm,
    bsc: evm,
    polygon: evm,
    arbitrum: evm,
    avalanche: evm,
    solana: solAddr,
    tron: tronAddr,
    ton: '', // TON v4r2 smart-contract wallets require TON BoC derivation; use Watch-Only to inspect TON
    xrp: xrpAddr,
    dogecoin: dogeAddr,
  };
}

export function deriveAddressesFromPrivateKey(pk: string): Record<ChainId, string> {
  const w = new ethers.Wallet(pk.trim());
  const evm = w.address;
  return {
    bitcoin: '',
    ethereum: evm,
    bsc: evm,
    polygon: evm,
    arbitrum: evm,
    avalanche: evm,
    solana: '',
    tron: '',
    ton: '',
    xrp: '',
    dogecoin: '',
  };
}

export function deriveWatchOnlyAddresses(addr: string): Record<ChainId, string> {
  const clean = addr.trim();
  const base: Record<ChainId, string> = {
    bitcoin: '',
    ethereum: '',
    bsc: '',
    polygon: '',
    arbitrum: '',
    avalanche: '',
    solana: '',
    tron: '',
    ton: '',
    xrp: '',
    dogecoin: '',
  };
  if (ethers.isAddress(clean)) {
    base.ethereum = clean;
    base.bsc = clean;
    base.polygon = clean;
    base.arbitrum = clean;
    base.avalanche = clean;
  } else if (isValidAddressForChain('bitcoin', clean)) {
    base.bitcoin = clean;
  } else if (isValidAddressForChain('solana', clean)) {
    base.solana = clean;
  } else if (isValidAddressForChain('tron', clean)) {
    base.tron = clean;
  } else if (isValidAddressForChain('ton', clean)) {
    base.ton = clean;
  } else if (isValidAddressForChain('xrp', clean)) {
    base.xrp = clean;
  } else if (isValidAddressForChain('dogecoin', clean)) {
    base.dogecoin = clean;
  }
  return base;
}

export function getSignerWallet(params: {
  type: 'mnemonic' | 'privateKey' | 'watchOnly';
  mnemonic?: string;
  privateKey?: string;
}): ethers.Wallet | ethers.HDNodeWallet | null {
  if (params.type === 'mnemonic' && params.mnemonic) {
    return ethers.HDNodeWallet.fromPhrase(params.mnemonic);
  }
  if (params.type === 'privateKey' && params.privateKey) {
    return new ethers.Wallet(params.privateKey);
  }
  return null;
}

export function encodeErc20Transfer(toAddress: string, amount: number, decimals: number): string {
  const iface = new ethers.Interface(['function transfer(address to, uint256 value) returns (bool)']);
  const units = ethers.parseUnits(amount.toFixed(Math.min(decimals, 8)), decimals);
  return iface.encodeFunctionData('transfer', [toAddress, units]);
}

export interface BtcUtxoInput {
  txid: string;
  vout: number;
  value: number;
}

/**
 * Builds and signs a real Native SegWit (P2WPKH) Bitcoin mainnet transaction locally.
 */
export function buildAndSignBitcoinTx(params: {
  mnemonic: string;
  utxos: BtcUtxoInput[];
  toAddress: string;
  amountSats: bigint;
  feeRateSatVb: number;
}): { rawHex: string; txid: string; feeSats: bigint } {
  const { privateKey, publicKey, address: fromAddress } = getBitcoinKeyPair(params.mnemonic);
  const spend = btc.p2wpkh(publicKey, btc.NETWORK);
  const sorted = [...params.utxos].sort((a, b) => b.value - a.value);

  const selected: BtcUtxoInput[] = [];
  let totalIn = 0n;
  const estFeeForInputs = (count: number, hasChange: boolean) => {
    const vbytes = 11 + count * 68 + (hasChange ? 2 : 1) * 31;
    return BigInt(Math.ceil(vbytes * Math.max(1, params.feeRateSatVb)));
  };

  for (const u of sorted) {
    selected.push(u);
    totalIn += BigInt(u.value);
    const needed = params.amountSats + estFeeForInputs(selected.length, true);
    if (totalIn >= needed) break;
  }

  let feeSats = estFeeForInputs(selected.length, true);
  if (totalIn < params.amountSats + feeSats) {
    // Check if sending exact without dust change fits
    const feeNoChange = estFeeForInputs(selected.length, false);
    if (totalIn >= params.amountSats + feeNoChange) {
      feeSats = totalIn - params.amountSats;
    } else {
      throw new Error(
        `Insufficient confirmed BTC UTXOs (have ${totalIn.toString()} sats, need ${(params.amountSats + feeSats).toString()} sats incl. fee)`
      );
    }
  }

  const changeSats = totalIn - params.amountSats - feeSats;
  const tx = new btc.Transaction();
  for (const u of selected) {
    tx.addInput({
      txid: u.txid,
      index: u.vout,
      witnessUtxo: {
        amount: BigInt(u.value),
        script: spend.script,
      },
    });
  }
  tx.addOutputAddress(params.toAddress.trim(), params.amountSats, btc.NETWORK);
  if (changeSats > 546n) {
    tx.addOutputAddress(fromAddress, changeSats, btc.NETWORK);
  } else {
    feeSats += changeSats;
  }

  tx.sign(privateKey);
  tx.finalize();
  return {
    rawHex: tx.hex,
    txid: tx.id,
    feeSats,
  };
}

/**
 * Signs a TRON txID (32-byte SHA-256 digest of raw_data) with m/44'/195'/0'/0/0 secp256k1 key.
 */
export function signTronTxId(mnemonic: string, txID: string): string {
  const { privateKeyHex } = getTronKeyPair(mnemonic);
  const signingKey = new ethers.SigningKey(privateKeyHex);
  const sig = signingKey.sign('0x' + txID.replace(/^0x/, ''));
  const vByte = sig.yParity === 0 ? '1b' : '1c';
  return `${sig.r.slice(2)}${sig.s.slice(2)}${vByte}`;
}

export function tronAddressToHex(addr: string): string {
  const raw = b58check.decode(addr.trim());
  return hex.encode(raw);
}

/**
 * Builds and signs a real Solana SystemProgram.transfer transaction locally (returns Base64).
 */
export function buildAndSignSolanaTransfer(params: {
  mnemonic: string;
  toAddress: string;
  lamports: bigint;
  recentBlockhash: string;
}): { serializedBase64: string; fromAddress: string } {
  const { privateKey, publicKey, address: fromAddress } = getSolanaKeyPair(params.mnemonic);
  const toPub = base58.decode(params.toAddress.trim());
  if (toPub.length !== 32) throw new Error('Invalid Solana recipient address');
  if (fromAddress === params.toAddress.trim()) {
    throw new Error('Cannot send SOL to the exact same source address');
  }
  const blockhashBytes = base58.decode(params.recentBlockhash);
  if (blockhashBytes.length !== 32) throw new Error('Invalid Solana recent blockhash');

  const systemProgramId = new Uint8Array(32); // 11111111111111111111111111111111
  const ixData = new Uint8Array(12);
  const view = new DataView(ixData.buffer);
  view.setUint32(0, 2, true); // SystemProgram::Transfer = 2
  view.setBigUint64(4, params.lamports, true);

  const message = concatBytes(
    new Uint8Array([1, 0, 1]), // Header: 1 signer, 0 ro-signed, 1 ro-unsigned
    new Uint8Array([3]), // 3 accounts
    publicKey,
    toPub,
    systemProgramId,
    blockhashBytes,
    new Uint8Array([1]), // 1 instruction
    new Uint8Array([2]), // programIdIndex = 2
    new Uint8Array([2, 0, 1]), // 2 account indices: [0 (from), 1 (to)]
    new Uint8Array([12]), // data len = 12
    ixData
  );

  const signature = ed25519.sign(message, privateKey);
  const fullTx = concatBytes(new Uint8Array([1]), signature, message);
  return {
    serializedBase64: base64.encode(fullTx),
    fromAddress,
  };
}

export function shortenAddress(addr: string, start = 6, end = 4): string {
  if (!addr) return 'Not configured';
  if (addr.length <= start + end + 3) return addr;
  return `${addr.slice(0, start)}...${addr.slice(-end)}`;
}

export const FIAT_META: Record<FiatCurrency, { symbol: string; label: string; defaultRate: number }> = {
  USD: { symbol: '$', label: 'US Dollar', defaultRate: 1 },
  EUR: { symbol: '€', label: 'Euro', defaultRate: 0.92 },
  GBP: { symbol: '£', label: 'British Pound', defaultRate: 0.79 },
  TZS: { symbol: 'TSh ', label: 'Tanzanian Shilling', defaultRate: 2650 },
  KES: { symbol: 'KSh ', label: 'Kenyan Shilling', defaultRate: 129 },
  NGN: { symbol: '₦', label: 'Nigerian Naira', defaultRate: 1580 },
};

export function formatFiat(
  usdAmount: number,
  currency: FiatCurrency,
  hidden = false,
  fxRates?: Record<string, number>
): string {
  if (hidden) return '••••••';
  const meta = FIAT_META[currency] || FIAT_META.USD;
  const rate = fxRates?.[currency] ?? meta.defaultRate;
  const val = usdAmount * rate;
  const decimals = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
  const absFormatted = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${val < 0 ? '-' : ''}${meta.symbol}${absFormatted}`;
}

export function formatTokenAmount(amount: number, hidden = false, maxDecimals = 6): string {
  if (hidden) return '••••';
  if (amount === 0) return '0';
  if (Math.abs(amount) < 0.0001) return amount.toFixed(6);
  if (Math.abs(amount) >= 1000) {
    return amount.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return amount.toLocaleString('en-US', { maximumFractionDigits: maxDecimals });
}

export function formatTokenPrice(
  usdPrice: number,
  currency: FiatCurrency,
  fxRates?: Record<string, number>
): string {
  if (!usdPrice || usdPrice <= 0) return '—';
  const meta = FIAT_META[currency] || FIAT_META.USD;
  const rate = fxRates?.[currency] ?? meta.defaultRate;
  const val = usdPrice * rate;
  if (val < 0.001) return `${meta.symbol}${val.toFixed(7)}`;
  if (val < 1) return `${meta.symbol}${val.toFixed(4)}`;
  const decimals = currency === 'TZS' || currency === 'NGN' ? 0 : 2;
  return `${meta.symbol}${val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

/**
 * Safely copies text to the clipboard without throwing unhandled
 * `DOMException: Write permission denied.` in restricted iframe contexts.
 */
export async function copyTextSafe(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback to document.execCommand when Clipboard API permission is denied
  }

  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.className = 'fixed -left-[9999px] top-0 opacity-0 pointer-events-none';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    }
  } catch {
    // Ignore clipboard fallback error
  }
  return false;
}

export function getExplorerTxUrl(chainId: ChainId, txHash: string): string {
  switch (chainId) {
    case 'ethereum':
      return `https://etherscan.io/tx/${txHash}`;
    case 'bsc':
      return `https://bscscan.com/tx/${txHash}`;
    case 'polygon':
      return `https://polygonscan.com/tx/${txHash}`;
    case 'arbitrum':
      return `https://arbiscan.io/tx/${txHash}`;
    case 'avalanche':
      return `https://snowtrace.io/tx/${txHash}`;
    case 'solana':
      return `https://solscan.io/tx/${txHash}`;
    case 'bitcoin':
      return `https://mempool.space/tx/${txHash}`;
    case 'tron':
      return `https://tronscan.org/#/transaction/${txHash}`;
    case 'ton':
      return `https://tonviewer.com/transaction/${txHash}`;
    case 'xrp':
      return `https://xrpscan.com/tx/${txHash}`;
    case 'dogecoin':
      return `https://dogechain.info/tx/${txHash}`;
  }
}
