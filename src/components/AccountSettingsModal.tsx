import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  Phone,
  Shield,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { PublicUser, SessionInfo } from '../types';

interface AccountSettingsModalProps {
  open: boolean;
  currentUser: PublicUser;
  onClose: () => void;
  onUserUpdated: (user: PublicUser) => void;
  onAccountDeleted: () => void;
  onNotify: (msg: string) => void;
}

export function AccountSettingsModal({
  open,
  currentUser,
  onClose,
  onUserUpdated,
  onAccountDeleted,
  onNotify,
}: AccountSettingsModalProps) {
  const [tab, setTab] = useState<'security' | 'devices' | 'privacy' | 'danger'>('security');
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [blockedUsers, setBlockedUsers] = useState<PublicUser[]>([]);
  const [mutedUsers, setMutedUsers] = useState<PublicUser[]>([]);

  const [phoneInput, setPhoneInput] = useState(currentUser.phone || '');
  const [emailCode, setEmailCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [codeHint, setCodeHint] = useState<string | null>(null);

  const [privateAccount, setPrivateAccount] = useState(Boolean(currentUser.privateAccount));
  const [allowMessages, setAllowMessages] = useState<'everyone' | 'followers' | 'none'>(
    currentUser.allowMessages || 'everyone'
  );
  const [deletePassword, setDeletePassword] = useState('');

  useEffect(() => {
    if (!open) return;
    api.getSessions().then((res) => setSessions(res.sessions)).catch(() => {});
    api
      .getBlockedAndMuted()
      .then((res) => {
        setBlockedUsers(res.blocked);
        setMutedUsers(res.muted);
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[88dvh] rounded-2xl bg-[var(--surface-1)] border border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-base font-extrabold flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#fe2c55]" />
            Account Security & Privacy
          </h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[var(--surface-2)]">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-4 border-b border-[var(--border-subtle)] text-xs font-semibold">
          {[
            { id: 'security', label: '2FA & OTP' },
            { id: 'devices', label: 'Devices' },
            { id: 'privacy', label: 'Privacy' },
            { id: 'danger', label: 'Deactivate' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`py-3 border-b-2 ${
                tab === t.id ? 'border-[#fe2c55] text-[#fe2c55]' : 'border-transparent text-[var(--text-muted)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {codeHint && (
            <div className="rounded-xl bg-sky-500/15 border border-sky-500/30 p-3 text-sky-400 font-medium">
              {codeHint}
            </div>
          )}

          {tab === 'security' && (
            <>
              {/* Email Verification */}
              <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5">
                    <Mail className="w-4 h-4 text-[#fe2c55]" /> Email Verification ({currentUser.email})
                  </span>
                  {currentUser.emailVerified ? (
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.requestVerificationCode('email');
                        setCodeHint(res.deliveryHint || res.message);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#fe2c55] text-white font-semibold"
                    >
                      Send Code
                    </button>
                  )}
                </div>
                {!currentUser.emailVerified && (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={emailCode}
                      onChange={(e) => setEmailCode(e.target.value)}
                      placeholder="Enter 6-digit email code"
                      className="flex-1 h-9 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await api.confirmVerificationCode('email', emailCode);
                          onUserUpdated(res.user);
                          setCodeHint(null);
                          onNotify('Email verified.');
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : 'Verification failed.');
                        }
                      }}
                      className="px-3 rounded-lg bg-emerald-600 text-white font-semibold"
                    >
                      Verify
                    </button>
                  </div>
                )}
              </div>

              {/* Phone OTP */}
              <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-[#fe2c55]" /> Phone OTP Verification
                  </span>
                  {currentUser.phoneVerified && (
                    <span className="text-emerald-400 font-bold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {currentUser.phone}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <input
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="+255712345678"
                    className="flex-1 h-9 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.requestVerificationCode('phone', phoneInput);
                        setCodeHint(res.deliveryHint || res.message);
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'OTP failed.');
                      }
                    }}
                    className="px-3 rounded-lg bg-[#fe2c55] text-white font-semibold"
                  >
                    Send OTP
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={phoneCode}
                    onChange={(e) => setPhoneCode(e.target.value)}
                    placeholder="Enter 6-digit OTP"
                    className="flex-1 h-9 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await api.confirmVerificationCode('phone', phoneCode);
                        onUserUpdated(res.user);
                        setCodeHint(null);
                        onNotify('Phone number verified.');
                      } catch (err) {
                        onNotify(err instanceof Error ? err.message : 'OTP invalid.');
                      }
                    }}
                    className="px-3 rounded-lg bg-emerald-600 text-white font-semibold"
                  >
                    Confirm OTP
                  </button>
                </div>
              </div>

              {/* Two-Factor Authentication */}
              <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="font-bold flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-[#fe2c55]" /> Two-Factor Authentication (2FA)
                  </p>
                  <p className="text-[var(--text-muted)] mt-0.5">
                    Require a one-time security code when signing in from any device.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api.setTwoFactor(!currentUser.twoFactorEnabled);
                    onUserUpdated(res.user);
                    onNotify(res.user.twoFactorEnabled ? '2FA enabled.' : '2FA disabled.');
                  }}
                  className={`px-3.5 py-2 rounded-lg font-bold shrink-0 ${
                    currentUser.twoFactorEnabled ? 'bg-emerald-600 text-white' : 'bg-[#fe2c55] text-white'
                  }`}
                >
                  {currentUser.twoFactorEnabled ? 'Enabled' : 'Enable 2FA'}
                </button>
              </div>
            </>
          )}

          {tab === 'devices' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-bold">Active Sessions ({sessions.length})</p>
                <button
                  type="button"
                  onClick={async () => {
                    await api.revokeOtherSessions();
                    const res = await api.getSessions();
                    setSessions(res.sessions);
                    onNotify('Signed out all other devices.');
                  }}
                  className="text-[#fe2c55] font-semibold hover:underline"
                >
                  Revoke Other Devices
                </button>
              </div>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5">
                    <Laptop className="w-4 h-4 text-[var(--text-muted)]" />
                    <div>
                      <p className="font-bold">
                        {s.deviceLabel} {s.current && <span className="text-emerald-400">(Current)</span>}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        IP: {s.ip} · Active {formatRelativeTime(s.lastActiveAt)}
                      </p>
                    </div>
                  </div>
                  {!s.current && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.revokeSession(s.id);
                        setSessions((prev) => prev.filter((x) => x.id !== s.id));
                      }}
                      className="text-rose-400 font-semibold"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'privacy' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] p-4 space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="font-bold flex items-center gap-1.5">
                    <Lock className="w-4 h-4 text-[#fe2c55]" /> Private Account
                  </span>
                  <input
                    type="checkbox"
                    checked={privateAccount}
                    onChange={(e) => setPrivateAccount(e.target.checked)}
                    className="accent-[#fe2c55]"
                  />
                </label>
                <div>
                  <label className="block font-semibold mb-1">Who can send Direct Messages</label>
                  <select
                    value={allowMessages}
                    onChange={(e) => setAllowMessages(e.target.value as typeof allowMessages)}
                    className="w-full h-9 rounded-lg bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="followers">Followers only</option>
                    <option value="none">No one</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api.updateProfile({ privateAccount, allowMessages });
                    onUserUpdated(res.user);
                    onNotify('Privacy settings saved.');
                  }}
                  className="h-9 px-4 rounded-lg bg-[#fe2c55] text-white font-bold"
                >
                  Save Privacy Preferences
                </button>
              </div>

              <div className="rounded-xl bg-[var(--surface-2)]/60 border border-[var(--border-subtle)] p-4 space-y-2">
                <p className="font-bold flex items-center gap-1.5">
                  <UserX className="w-4 h-4" /> Blocked ({blockedUsers.length}) & Muted ({mutedUsers.length})
                </p>
                {blockedUsers.map((u) => (
                  <div key={u.id} className="flex items-center justify-between">
                    <span>Blocked @{u.username}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.toggleBlock(u.id);
                        setBlockedUsers((prev) => prev.filter((x) => x.id !== u.id));
                      }}
                      className="text-sky-400 font-semibold"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
                {mutedUsers.map((u) => (
                  <div key={u.id} className="flex items-center justify-between">
                    <span>Muted @{u.username}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.toggleMute(u.id);
                        setMutedUsers((prev) => prev.filter((x) => x.id !== u.id));
                      }}
                      className="text-sky-400 font-semibold"
                    >
                      Unmute
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'danger' && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 space-y-3">
              <p className="font-bold text-rose-400 flex items-center gap-1.5">
                <Trash2 className="w-4 h-4" /> Deactivate / Delete Account
              </p>
              <p className="text-[var(--text-muted)]">
                Your profile and videos will be hidden and all sessions signed out. You can restore your account later using Account Recovery.
              </p>
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Confirm password (optional for Google accounts)"
                className="w-full h-10 rounded-xl bg-[var(--surface-1)] border border-[var(--border-subtle)] px-3"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    await api.deleteMyAccount(deletePassword);
                    onAccountDeleted();
                    onClose();
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : 'Account deactivation failed.');
                  }
                }}
                className="h-10 px-4 rounded-xl bg-rose-600 text-white font-bold"
              >
                Deactivate My Account
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
