import { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { PUBLIC_WATCH_PRESETS } from '../catalog/seedWallet';
import {
  copyTextSafe,
  deriveWatchOnlyAddresses,
  generateMnemonic,
  getSignerWallet,
  isValidPrivateKey,
  shortenAddress,
  validateMnemonic,
} from '../utils/cryptoEngine';

export function WalletManagerModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    wallets,
    activeWallet,
    switchWallet,
    createWallet,
    importWallet,
    renameWallet,
    markWalletBackedUp,
    deleteWallet,
    pushToast,
    language,
    cloudVaultStatus,
    cloudPrimaryWalletAddress,
    lockCurrentWalletToCloudVault,
    signInForPermanentVault,
  } = useWallet();
  const isSw = language === 'sw';

  const [mode, setMode] = useState<'list' | 'create' | 'import' | 'backup'>('list');
  const [newName, setNewName] = useState('');
  const [generatedPhrase, setGeneratedPhrase] = useState(() => generateMnemonic(12));
  const [importType, setImportType] = useState<'mnemonic' | 'privateKey' | 'watchOnly'>('mnemonic');
  const [importSecret, setImportSecret] = useState('');
  const [backupWalletId, setBackupWalletId] = useState<string | null>(null);
  const [revealPhrase, setRevealPhrase] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNameVal, setEditNameVal] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedPrivKey, setCopiedPrivKey] = useState(false);
  const [lockingCloud, setLockingCloud] = useState(false);

  if (!open) return null;

  const targetBackupWallet = wallets.find((w) => w.id === backupWalletId) || activeWallet;

  const handleCopyPhrase = async (phrase: string) => {
    const ok = await copyTextSafe(phrase);
    if (ok) {
      setCopied(true);
      pushToast('Secret phrase copied');
      setTimeout(() => setCopied(false), 1800);
    } else {
      pushToast('Clipboard blocked — record words manually', 'info');
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createWallet(newName || `Sovereign Vault ${wallets.length + 1}`, generatedPhrase);
    setNewName('');
    setGeneratedPhrase(generateMnemonic(12));
    setMode('list');
    onClose();
  };

  const handleImportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (importType === 'mnemonic' && !validateMnemonic(importSecret)) {
      pushToast('Invalid BIP39 recovery phrase checksum (must be real 12 or 24 words)', 'error');
      return;
    }
    if (importType === 'privateKey' && !isValidPrivateKey(importSecret)) {
      pushToast('Invalid EVM hex private key', 'error');
      return;
    }
    if (importType === 'watchOnly') {
      const derived = deriveWatchOnlyAddresses(importSecret);
      const anyValid = Object.values(derived).some(Boolean);
      if (!anyValid) {
        pushToast('Enter a valid ETH, BTC, SOL, TRX, TON, XRP, or DOGE public address', 'error');
        return;
      }
    }
    importWallet({
      name: newName || (importType === 'watchOnly' ? 'Watch-Only Vault' : 'Imported Vault'),
      type: importType,
      secret: importSecret,
    });
    setNewName('');
    setImportSecret('');
    setMode('list');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#040308]/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg royal-aura-card bg-[#FAF8F4] dark:bg-[#0D0B17] rounded-t-3xl sm:rounded-3xl border border-amber-900/15 dark:border-amber-400/20 max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-amber-900/10 dark:border-amber-400/15 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-600 dark:text-amber-300 flex items-center justify-center">
              <Crown className="w-4 h-4" />
            </span>
            <h2 className="font-display text-xl font-bold text-[#18122B] dark:text-[#F8F5EE]">
              {mode === 'list'
                ? 'Sovereign Vaults'
                : mode === 'create'
                ? 'Forge New Vault'
                : mode === 'import'
                ? 'Import or Watch Address'
                : 'Secret Recovery Phrase'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {mode !== 'list' && (
              <button
                onClick={() => {
                  setMode('list');
                  setRevealPhrase(false);
                }}
                className="px-3 py-1.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-xs font-semibold text-[#18122B] dark:text-[#F8F5EE]"
              >
                Back
              </button>
            )}
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#8B7E96] hover:bg-amber-500/10 hover:text-amber-600 dark:hover:text-amber-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {mode === 'list' && (
          <div className="p-6 space-y-4 overflow-y-auto">
            {cloudVaultStatus === 'locked_synced' && cloudPrimaryWalletAddress && (
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/25 p-3.5 flex items-start gap-2.5 text-xs">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-bold text-emerald-700 dark:text-emerald-300">
                    {isSw
                      ? 'Vault ya Kudumu Imefungwa Salama (AES-256 Cloud)'
                      : 'Permanent Cloud Vault Locked (AES-256)'}
                  </div>
                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-200/80 mt-0.5 leading-relaxed">
                    {isSw
                      ? `Private key na wallet yako ya kwanza (${shortenAddress(cloudPrimaryWalletAddress, 6, 4)}) hazitabadilika milele hata mfumo ukiboreshwa, labda uamue mwenyewe kuzifuta kwenye Settings.`
                      : `Your original wallet & private key (${shortenAddress(cloudPrimaryWalletAddress, 6, 4)}) stay permanently locked across updates and devices unless you explicitly delete them in Settings.`}
                  </p>
                </div>
              </div>
            )}

            {cloudVaultStatus === 'mismatch_needs_original' && cloudPrimaryWalletAddress && (
              <div className="rounded-2xl bg-amber-500/10 border border-amber-400/35 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-bold text-amber-800 dark:text-amber-300">
                      {isSw
                        ? 'Akaunti Hii Ina Wallet ya Awali Iliyohifadhiwa'
                        : 'Original Linked Wallet Detected'}
                    </div>
                    <p className="text-[11px] text-amber-800/85 dark:text-amber-200/85 mt-0.5 leading-relaxed">
                      {isSw
                        ? `Akaunti yako tayari imeunganishwa na ${shortenAddress(cloudPrimaryWalletAddress, 8, 6)}. Ingiza maneno 12 au Private Key ya awali kuifunga milele, au funga wallet hii ya sasa.`
                        : `Your account is already linked to ${shortenAddress(cloudPrimaryWalletAddress, 8, 6)}. Import your original recovery phrase or private key to lock it permanently, or confirm locking this wallet.`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('import')}
                    className="px-3 py-1.5 rounded-xl royal-gold-cta text-[11px] font-bold"
                  >
                    {isSw ? 'Ingiza Key / Maneno ya Awali' : 'Import Original Key / Phrase'}
                  </button>
                  <button
                    type="button"
                    disabled={lockingCloud}
                    onClick={async () => {
                      setLockingCloud(true);
                      await lockCurrentWalletToCloudVault();
                      setLockingCloud(false);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/80 dark:bg-[#151123] border border-amber-400/30 text-[11px] font-semibold text-[#18122B] dark:text-[#F8F5EE] disabled:opacity-50"
                  >
                    {lockingCloud
                      ? isSw
                        ? 'Inahifadhi...'
                        : 'Locking...'
                      : isSw
                      ? 'Funga Wallet Hii Kudumu'
                      : 'Lock Current Wallet Permanently'}
                  </button>
                </div>
              </div>
            )}

            {cloudVaultStatus === 'unsigned' && (
              <div className="rounded-2xl bg-amber-500/8 border border-amber-400/20 p-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">
                    {isSw ? 'Hifadhi Wallet ya Kudumu (Cloud Vault)' : 'Lock Wallet Permanently'}
                  </div>
                  <div className="text-[11px] text-[#6B5F7A] dark:text-[#9C91AD]">
                    {isSw
                      ? 'Ingia na Google ili private key yako isibadilike kamwe.'
                      : 'Sign in with Google so your private key never changes across devices.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void signInForPermanentVault()}
                  className="shrink-0 px-3 py-1.5 rounded-xl royal-gold-cta text-[11px] font-bold"
                >
                  {isSw ? 'Ingia Google' : 'Sign In'}
                </button>
              </div>
            )}

            <div className="space-y-2.5">
              {wallets.map((w) => {
                const isActive = w.id === activeWallet.id;
                const isEditing = editingId === w.id;
                const isLockedPermanentPrimary =
                  cloudVaultStatus === 'locked_synced' &&
                  Boolean(cloudPrimaryWalletAddress) &&
                  w.addresses.ethereum?.toLowerCase() === cloudPrimaryWalletAddress?.toLowerCase();
                const displayAddr =
                  w.addresses.ethereum || w.addresses.bitcoin || w.addresses.solana || w.addresses.tron;
                return (
                  <div
                    key={w.id}
                    className={`rounded-2xl border p-3.5 transition-all ${
                      isActive
                        ? 'border-amber-500/60 dark:border-amber-400/50 bg-gradient-to-r from-amber-500/10 via-amber-400/5 to-violet-500/10 shadow-[0_0_24px_-10px_rgba(245,196,81,0.45)]'
                        : 'border-amber-900/12 dark:border-white/10 bg-white/75 dark:bg-[#151123]/80 hover:border-amber-400/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        onClick={() => {
                          switchWallet(w.id);
                          onClose();
                        }}
                        className="flex-1 text-left min-w-0"
                      >
                        {isEditing ? (
                          <input
                            type="text"
                            value={editNameVal}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setEditNameVal(e.target.value)}
                            className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#0D0B17] text-sm font-semibold text-[#18122B] dark:text-[#F8F5EE] border border-amber-400/35 focus:outline-none"
                          />
                        ) : (
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#18122B] dark:text-[#F8F5EE] truncate">
                              {w.name}
                            </span>
                            {isActive && (
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/25">
                                Active
                              </span>
                            )}
                            {isLockedPermanentPrimary && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-400/25">
                                <Lock className="w-2.5 h-2.5" />
                                {isSw ? 'Kudumu' : 'Permanent'}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] font-mono mt-0.5">
                          {shortenAddress(displayAddr, 6, 4)} ·{' '}
                          {w.type === 'mnemonic'
                            ? w.backedUp
                              ? 'BIP39 Mnemonic'
                              : 'Backup needed'
                            : w.type === 'watchOnly'
                            ? 'Watch-only'
                            : 'Private key'}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {isEditing ? (
                          <button
                            onClick={() => {
                              renameWallet(w.id, editNameVal);
                              setEditingId(null);
                            }}
                            className="w-8 h-8 rounded-lg royal-gold-cta flex items-center justify-center"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              setEditingId(w.id);
                              setEditNameVal(w.name);
                            }}
                            aria-label="Rename wallet"
                            className="w-8 h-8 rounded-lg text-[#8B7E96] hover:text-amber-600 dark:hover:text-amber-300 flex items-center justify-center"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {(w.mnemonic || w.privateKey) && (
                          <button
                            onClick={() => {
                              setBackupWalletId(w.id);
                              setRevealPhrase(false);
                              setCopiedPrivKey(false);
                              setMode('backup');
                            }}
                            aria-label="Show recovery phrase and private key"
                            className="w-8 h-8 rounded-lg text-[#8B7E96] hover:text-amber-600 dark:hover:text-amber-300 flex items-center justify-center"
                          >
                            <KeyRound className="w-4 h-4" />
                          </button>
                        )}
                        {wallets.length > 1 && !isLockedPermanentPrimary && (
                          <button
                            onClick={() => deleteWallet(w.id)}
                            aria-label="Delete wallet"
                            className="w-8 h-8 rounded-lg text-[#8B7E96] hover:text-rose-500 flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                onClick={() => {
                  setGeneratedPhrase(generateMnemonic(12));
                  setMode('create');
                }}
                className="h-11 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Forge New Vault</span>
              </button>
              <button
                onClick={() => setMode('import')}
                className="h-11 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-[#18122B] dark:text-[#F8F5EE] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:border-amber-400/40"
              >
                <Download className="w-4 h-4" />
                <span>Import / Watch</span>
              </button>
            </div>
          </div>
        )}

        {mode === 'create' && (
          <form onSubmit={handleCreateSubmit} className="p-6 space-y-4 overflow-y-auto">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B5F7A] dark:text-[#9C91AD] mb-1.5">
                Vault Name
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={`Sovereign Vault ${wallets.length + 1}`}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-sm text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-3.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <span>
                Generated with real BIP39 cryptographic entropy. Write down these 12 words offline
                — anyone with this phrase controls your assets.
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {generatedPhrase.split(' ').map((word, idx) => (
                <div
                  key={`${word}-${idx}`}
                  className="px-2.5 py-2 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-xs font-mono flex items-center gap-1.5"
                >
                  <span className="text-amber-600 dark:text-amber-400/70 w-4">{idx + 1}.</span>
                  <span className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">{word}</span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => handleCopyPhrase(generatedPhrase)}
                className="text-xs font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Secret Phrase'}</span>
              </button>
              <button
                type="button"
                onClick={() => setGeneratedPhrase(generateMnemonic(12))}
                className="text-xs font-medium text-[#6B5F7A] dark:text-[#9C91AD] hover:text-amber-600 dark:hover:text-amber-300"
              >
                Regenerate Entropy
              </button>
            </div>

            <button type="submit" className="w-full h-11 rounded-xl royal-gold-cta font-bold text-sm">
              I Saved My Phrase — Seal Vault
            </button>
          </form>
        )}

        {mode === 'import' && (
          <form onSubmit={handleImportSubmit} className="p-6 space-y-4 overflow-y-auto">
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15">
              {(
                [
                  { id: 'mnemonic', label: 'Secret Phrase' },
                  { id: 'privateKey', label: 'Private Key' },
                  { id: 'watchOnly', label: 'Watch-Only' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setImportType(t.id)}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    importType === t.id
                      ? 'bg-white dark:bg-[#0D0B17] text-amber-700 dark:text-amber-300 border border-amber-400/25 shadow-sm'
                      : 'text-[#6B5F7A] dark:text-[#9C91AD]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B5F7A] dark:text-[#9C91AD] mb-1.5">
                Vault Name
              </label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={importType === 'watchOnly' ? 'e.g. Public Explorer' : 'e.g. Imperial Treasury'}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-sm text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#6B5F7A] dark:text-[#9C91AD] mb-1.5">
                {importType === 'mnemonic'
                  ? 'Valid 12 or 24-word BIP39 Phrase'
                  : importType === 'privateKey'
                  ? 'Hex Private Key (0x...)'
                  : 'Public Address (ETH, BTC, SOL, TRX, or TON)'}
              </label>
              <textarea
                rows={3}
                value={importSecret}
                onChange={(e) => setImportSecret(e.target.value)}
                placeholder={
                  importType === 'mnemonic'
                    ? 'Enter real BIP39 words separated by spaces...'
                    : importType === 'privateKey'
                    ? '0x...'
                    : '0x... or bc1q...'
                }
                className="w-full p-3.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/15 dark:border-amber-400/20 text-sm font-mono text-[#18122B] dark:text-[#F8F5EE] focus:outline-none focus:border-amber-400"
              />
            </div>

            {importType === 'watchOnly' && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[#6B5F7A] dark:text-[#9C91AD]">
                  Inspect live blockchain balances with a verified public address:
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {PUBLIC_WATCH_PRESETS.map((p) => (
                    <button
                      key={p.address}
                      type="button"
                      onClick={() => {
                        setNewName(p.label);
                        setImportSecret(p.address);
                      }}
                      className="px-3.5 py-2.5 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-left text-xs hover:border-amber-400/40 transition-colors"
                    >
                      <div className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">{p.label}</div>
                      <div className="font-mono text-[11px] text-[#6B5F7A] dark:text-[#9C91AD] truncate">
                        {p.address}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button type="submit" className="w-full h-11 rounded-xl royal-gold-cta font-bold text-sm">
              {importType === 'watchOnly' ? 'Inspect Live On-Chain Balance' : 'Import Vault'}
            </button>
          </form>
        )}

        {mode === 'backup' && (targetBackupWallet.mnemonic || targetBackupWallet.privateKey) && (() => {
          const derivedPrivKey =
            getSignerWallet(targetBackupWallet)?.privateKey || targetBackupWallet.privateKey || '';
          return (
            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-3.5 text-xs text-rose-700 dark:text-rose-300">
                {isSw
                  ? 'Usishiriki Secret Recovery Phrase wala Private Key yako na mtu yeyote. Hizi ni funguo zako za kudumu.'
                  : 'Never share your Secret Recovery Phrase or Private Key with anyone. Keep them strictly private.'}
              </div>

              {targetBackupWallet.mnemonic && (
                <div className="relative">
                  <div
                    className={`grid grid-cols-3 gap-2 transition-all ${
                      revealPhrase ? 'blur-0' : 'blur-md select-none'
                    }`}
                  >
                    {targetBackupWallet.mnemonic.split(' ').map((word, idx) => (
                      <div
                        key={`${word}-${idx}`}
                        className="px-2.5 py-2 rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 text-xs font-mono flex items-center gap-1.5"
                      >
                        <span className="text-amber-600 dark:text-amber-400/70 w-4">{idx + 1}.</span>
                        <span className="font-semibold text-[#18122B] dark:text-[#F8F5EE]">{word}</span>
                      </div>
                    ))}
                  </div>
                  {!revealPhrase && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <button
                        onClick={() => setRevealPhrase(true)}
                        className="px-4 py-2.5 rounded-xl royal-gold-cta text-xs font-bold inline-flex items-center gap-2"
                      >
                        <Eye className="w-4 h-4" />
                        <span>{isSw ? 'Bonyeza Kuona Funguo' : 'Tap to Reveal Secrets'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {derivedPrivKey && (
                <div className="rounded-xl bg-[#F5F1E8] dark:bg-[#151123] border border-amber-900/12 dark:border-amber-400/15 p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#6B5F7A] dark:text-[#9C91AD]">
                      EVM Private Key
                    </span>
                    {!targetBackupWallet.mnemonic && !revealPhrase && (
                      <button
                        onClick={() => setRevealPhrase(true)}
                        className="text-xs font-bold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{isSw ? 'Onyesha' : 'Reveal'}</span>
                      </button>
                    )}
                    {revealPhrase && (
                      <button
                        onClick={async () => {
                          const ok = await copyTextSafe(derivedPrivKey);
                          if (ok) {
                            setCopiedPrivKey(true);
                            pushToast(isSw ? 'Private key imenakiliwa' : 'Private key copied');
                            setTimeout(() => setCopiedPrivKey(false), 1800);
                          }
                        }}
                        className="text-xs font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1"
                      >
                        {copiedPrivKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{isSw ? 'Nakili Key' : 'Copy Key'}</span>
                      </button>
                    )}
                  </div>
                  <div
                    className={`font-mono text-[11px] break-all text-[#18122B] dark:text-[#F8F5EE] transition-all ${
                      revealPhrase ? 'blur-0' : 'blur-md select-none'
                    }`}
                  >
                    {derivedPrivKey}
                  </div>
                </div>
              )}

              {revealPhrase && (
                <div className="flex items-center justify-between pt-1">
                  {targetBackupWallet.mnemonic ? (
                    <button
                      onClick={() => handleCopyPhrase(targetBackupWallet.mnemonic!)}
                      className="text-xs font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1.5"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{isSw ? 'Nakili Maneno 12' : 'Copy Phrase'}</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    onClick={() => setRevealPhrase(false)}
                    className="text-xs text-[#6B5F7A] dark:text-[#9C91AD] inline-flex items-center gap-1"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>{isSw ? 'Ficha' : 'Hide'}</span>
                  </button>
                </div>
              )}

              {!targetBackupWallet.backedUp && (
                <button
                  onClick={() => {
                    markWalletBackedUp(targetBackupWallet.id);
                    setMode('list');
                  }}
                  className="w-full h-11 rounded-xl royal-gold-cta text-sm font-bold"
                >
                  {isSw ? 'Thibitisha Nimehifadhi' : 'Mark as Backed Up'}
                </button>
              )}
            </div>
          );
        })()}
      </div>
    </div>
  );
}
