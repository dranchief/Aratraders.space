import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { api } from '../lib/api';
import { signInWithGoogleFirebase, syncFirebaseUserProfile } from '../lib/firebase';
import type { PublicUser } from '../types';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (user: PublicUser) => void;
}

type ModalMode = 'login' | 'register' | 'reset' | 'recover';

export function AuthModal({
  open,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<ModalMode>(initialMode);
  const [registerMethod, setRegisterMethod] = useState<'email' | 'phone'>('email');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // 2FA login challenge state
  const [needs2fa, setNeeds2fa] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');

  // Password reset state
  const [resetRequested, setResetRequested] = useState(false);
  const [resetCode, setResetCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!open) return null;

  const switchMode = (next: ModalMode) => {
    setMode(next);
    setError(null);
    setInfo(null);
    setNeeds2fa(false);
    setTwoFactorCode('');
    setResetRequested(false);
    setResetCode('');
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setInfo(null);
    setGoogleBusy(true);
    try {
      const { idToken } = await signInWithGoogleFirebase();
      const res = await api.loginWithGoogleToken(idToken);
      void syncFirebaseUserProfile({
        username: res.user.username,
        displayName: res.user.displayName,
        bio: res.user.bio,
        avatarUrl: res.user.avatarUrl,
        coverUrl: res.user.coverUrl,
        phone: res.user.phone,
        twoFactorEnabled: res.user.twoFactorEnabled,
        privateAccount: res.user.privateAccount,
      }).catch(() => {});
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      if (mode === 'register') {
        const res = await api.register({
          displayName,
          username,
          email: registerMethod === 'email' ? email : undefined,
          phone: registerMethod === 'phone' ? phone : undefined,
          password,
        });
        onAuthenticated(res.user);
        onClose();
      } else if (mode === 'login') {
        const res = await api.login({
          identifier,
          password,
          twoFactorCode: needs2fa ? twoFactorCode.trim() : undefined,
        });
        if (res.requiresTwoFactor) {
          setNeeds2fa(true);
          setInfo(
            res.deliveryHint
              ? `${res.message || 'Enter your 2FA code.'} (${res.deliveryHint})`
              : res.message || 'Enter your 6-digit 2FA verification code.'
          );
          return;
        }
        if (res.user) {
          onAuthenticated(res.user);
          onClose();
        }
      } else if (mode === 'reset') {
        if (!resetRequested) {
          const res = await api.requestPasswordReset(identifier);
          setResetRequested(true);
          setInfo(res.deliveryHint ? `${res.message} (${res.deliveryHint})` : res.message);
        } else {
          const res = await api.confirmPasswordReset({
            identifier,
            code: resetCode.trim(),
            newPassword,
          });
          setInfo(res.message);
          setMode('login');
          setResetRequested(false);
          setResetCode('');
          setNewPassword('');
        }
      } else if (mode === 'recover') {
        const res = await api.recoverAccount({ identifier, password });
        onAuthenticated(res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto bg-[var(--surface-1)] border-t sm:border border-[var(--border-subtle)] rounded-t-3xl sm:rounded-2xl p-6 sm:p-7 shadow-2xl">
        <div className="w-10 h-1.5 bg-zinc-600/50 rounded-full mx-auto mb-4 sm:hidden" />

        <div className="flex items-center justify-between mb-5">
          <div>
            <h2
              id="auth-modal-title"
              className="text-xl font-bold text-[var(--text-primary)] tracking-tight"
            >
              {mode === 'login'
                ? 'Log in to Aratraders'
                : mode === 'register'
                ? 'Create your account'
                : mode === 'reset'
                ? 'Reset password'
                : 'Recover deactivated account'}
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {mode === 'login'
                ? 'Access videos, live streams, DMs, gifts, and creator tools.'
                : mode === 'register'
                ? 'Register with email, phone number, or Google.'
                : mode === 'reset'
                ? 'Verify your identity to set a new password.'
                : 'Restore your previously deactivated Aratraders account.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-2)] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(mode === 'login' || mode === 'register') && (
          <>
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={googleBusy || submitting}
              className="w-full h-11 mb-4 rounded-xl bg-[var(--surface-2)] hover:opacity-90 border border-[var(--border-subtle)] text-sm font-semibold text-[var(--text-primary)] flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50"
            >
              {googleBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.02h3.88c2.27-2.09 3.54-5.17 3.54-8.89Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.02c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.12A12 12 0 0 0 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.27A7.21 7.21 0 0 1 4.9 12c0-.79.14-1.56.38-2.27V6.61H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l3.99-3.12Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.77c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.99 3.12C6.23 6.88 8.88 4.77 12 4.77Z"
                  />
                </svg>
              )}
              Continue with Google
            </button>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--surface-0)] border border-[var(--border-subtle)] mb-5">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`min-h-[38px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-[var(--surface-2)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`min-h-[38px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-[var(--surface-2)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                Sign up
              </button>
            </div>
          </>
        )}

        {error && (
          <div className="mb-4 rounded-xl bg-[#fe2c55]/12 border border-[#fe2c55]/40 px-4 py-3 text-xs text-[#fe2c55]">
            {error}
          </div>
        )}

        {info && (
          <div className="mb-4 rounded-xl bg-emerald-500/12 border border-emerald-500/40 px-4 py-3 text-xs text-emerald-400">
            {info}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                  Display name
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Amina Hassan"
                  maxLength={48}
                  className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                  Username
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] text-sm">
                    @
                  </span>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) =>
                      setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))
                    }
                    placeholder="aminahassan"
                    maxLength={24}
                    className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] pl-8 pr-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
                  />
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRegisterMethod('email')}
                  className={`flex-1 h-9 rounded-lg text-xs font-semibold border ${
                    registerMethod === 'email'
                      ? 'border-[#fe2c55] text-[#fe2c55] bg-[#fe2c55]/10'
                      : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  Use Email
                </button>
                <button
                  type="button"
                  onClick={() => setRegisterMethod('phone')}
                  className={`flex-1 h-9 rounded-lg text-xs font-semibold border ${
                    registerMethod === 'phone'
                      ? 'border-[#fe2c55] text-[#fe2c55] bg-[#fe2c55]/10'
                      : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                  }`}
                >
                  Use Phone
                </button>
              </div>

              {registerMethod === 'email' ? (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                    Email address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    maxLength={120}
                    className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                    Phone number (with country code)
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+255712345678"
                    maxLength={24}
                    className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
                  />
                </div>
              )}
            </>
          )}

          {(mode === 'login' || mode === 'reset' || mode === 'recover') && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                Email, phone, or @username
              </label>
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="you@example.com, +255..., or @username"
                className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
              />
            </div>
          )}

          {mode !== 'reset' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] pl-3.5 pr-11 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[#fe2c55]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === 'login' && needs2fa && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-muted)] mb-1 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#fe2c55]" />
                6-digit 2FA verification code
              </label>
              <input
                type="text"
                required
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                placeholder="123456"
                maxLength={10}
                className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[#fe2c55] px-3.5 text-sm text-[var(--text-primary)] tracking-widest font-mono"
              />
            </div>
          )}

          {mode === 'reset' && resetRequested && (
            <>
              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                  Verification code
                </label>
                <input
                  type="text"
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  placeholder="6-digit reset code"
                  className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)] font-mono tracking-widest"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                  New password
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 6 chars)"
                  className="w-full h-11 rounded-xl bg-[var(--surface-2)] border border-[var(--border-subtle)] px-3.5 text-sm text-[var(--text-primary)]"
                />
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl bg-[#fe2c55] hover:bg-[#e8264d] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors mt-2"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'login'
              ? needs2fa
                ? 'Verify & Log in'
                : 'Log in'
              : mode === 'register'
              ? 'Create account'
              : mode === 'reset'
              ? resetRequested
                ? 'Confirm new password'
                : 'Send reset code'
              : 'Recover account'}
          </button>
        </form>

        <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          {mode !== 'reset' ? (
            <button
              type="button"
              onClick={() => switchMode('reset')}
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
            >
              <KeyRound className="w-3.5 h-3.5" />
              Forgot password?
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="hover:text-[var(--text-primary)]"
            >
              Back to Log in
            </button>
          )}

          {mode !== 'recover' ? (
            <button
              type="button"
              onClick={() => switchMode('recover')}
              className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recover deleted account
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="hover:text-[var(--text-primary)]"
            >
              Back to Log in
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
