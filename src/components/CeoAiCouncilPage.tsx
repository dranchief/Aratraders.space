import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from 'firebase/auth';
import { ArrowLeft, Crown, Lock } from 'lucide-react';
import { auth, onAuthStateChanged, signInWithGoogleCloud } from '../lib/firebase';
import { useWallet } from '../context/WalletContext';
import { AdminAiCouncilPanel } from './AdminAiCouncilPanel';

const FOUNDER_ADMIN_EMAIL = 'dranchief@gmail.com';

export function CeoAiCouncilPage({
  onClose,
  onAfterServerAction,
}: {
  onClose: () => void;
  onAfterServerAction?: () => void;
}) {
  const { language } = useWallet();
  const isSw = language === 'sw';

  const [fbUser, setFbUser] = useState<User | null>(auth.currentUser);
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setFbUser(u));
    return () => unsub();
  }, []);

  const isFounderSignedIn = Boolean(
    fbUser?.emailVerified && fbUser.email?.toLowerCase() === FOUNDER_ADMIN_EMAIL
  );

  const handleSignIn = async () => {
    setSigningIn(true);
    setErrorMsg(null);
    try {
      const { user } = await signInWithGoogleCloud();
      setFbUser(user);
      if (user.email?.toLowerCase() !== FOUNDER_ADMIN_EMAIL) {
        setErrorMsg(
          isSw
            ? 'Akaunti hii haina ruhusa ya CEO / Founder Admin.'
            : 'This account is not authorized as Founder Admin (CEO).'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in cancelled');
    } finally {
      setSigningIn(false);
    }
  };

  const pageContent = (
    <div className="fixed inset-0 z-[10000] h-[100dvh] w-full bg-[#EFEAE2] dark:bg-[#0B141A] flex flex-col overflow-hidden">
      {!isFounderSignedIn ? (
        <div className="flex-1 flex flex-col">
          <div className="px-4 py-3 bg-[#075E54] dark:bg-[#202C33] text-white flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 font-bold text-sm">
              <Crown className="w-4 h-4 text-amber-300" />
              <span>{isSw ? 'CEO AI Council (7 Experts)' : 'CEO AI Council (7 Experts)'}</span>
            </div>
          </div>

          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-3xl bg-white dark:bg-[#111B21] border border-black/10 dark:border-white/10 p-6 text-center space-y-4 shadow-xl">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#00A884]/15 border border-[#00A884]/35 text-[#075E54] dark:text-[#00A884] flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="font-display text-xl font-bold text-[#111B21] dark:text-[#E9EDEF]">
                {isSw ? 'Uthibitisho wa CEO Unahitajika' : 'CEO Verification Required'}
              </h2>
              <p className="text-xs text-[#667781] dark:text-[#8696A0] leading-relaxed">
                {isSw
                  ? 'Ukurasa huu wa CEO AI Council ni siri ya Founder Admin pekee. Ingia kwa akaunti yako ya Founder Admin kuufungua.'
                  : 'This standalone CEO AI Council workspace is strictly private to the Founder Admin. Sign in with your verified Founder Admin Google account.'}
              </p>
              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300">
                  {errorMsg}
                </div>
              )}
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={signingIn}
                className="w-full h-11 rounded-full bg-[#00A884] hover:bg-[#06CF9C] text-[#0B141A] font-bold text-sm disabled:opacity-50"
              >
                {signingIn
                  ? isSw
                    ? 'Inathibitisha...'
                    : 'Verifying...'
                  : isSw
                  ? 'Ingia kama CEO (Google)'
                  : 'Sign In as CEO (Google)'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <AdminAiCouncilPanel
          fbUser={fbUser}
          standaloneFullPage
          onClose={onClose}
          onAfterServerAction={onAfterServerAction}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(pageContent, document.body) : pageContent;
}
