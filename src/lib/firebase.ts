import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  initializeFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  BrokerWithdrawalRecord,
  CardPlanSubscription,
  CardPlanTierId,
  CardThemeId,
  VirtualCardRecord,
} from '../catalog/virtualCards';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
  },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);

export async function getFirebaseAuthHeaders(
  base: Record<string, string> = {}
): Promise<Record<string, string>> {
  try {
    const user = auth.currentUser;
    if (user && user.emailVerified) {
      const token = await user.getIdToken();
      if (token) {
        return { ...base, Authorization: `Bearer ${token}` };
      }
    }
  } catch {
    // non-fatal; proceed without bearer header if offline
  }
  return { ...base };
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface CloudCardProfileSnapshot {
  uid: string;
  walletAddress: string;
  planTier: CardPlanTierId;
  billingCycle: 'free' | 'monthly' | 'yearly' | 'founder';
  planExpiresAt?: number;
  cardsCount: number;
  totalUsdBalance: number;
}

export interface CloudCardSnapshot {
  cardId: string;
  ownerUid: string;
  ownerWallet: string;
  cardholderName: string;
  cardNumber?: string;
  maskedPan: string;
  last4: string;
  expiryMonth?: string;
  expiryYear?: string;
  planTier: CardPlanTierId;
  theme: CardThemeId;
  balanceUsd: number;
  frozen: boolean;
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
}

export interface CloudCardDirectoryEntry {
  cardNumberId: string;
  cardId: string;
  ownerUid: string;
  ownerWallet: string;
  cardholderLabel: string;
  maskedPan: string;
  last4: string;
  planTier: CardPlanTierId;
  theme: CardThemeId;
  active: boolean;
}

export interface CloudCardTransferRecord {
  transferId: string;
  fromUid: string;
  toUid: string;
  fromWallet: string;
  toWallet: string;
  fromCardId: string;
  fromCardLast4: string;
  toCardId: string;
  toCardNumber: string;
  toCardLast4: string;
  grossUsd: number;
  brokerFeePct: number;
  brokerFeeUsd: number;
  netReceivedUsd: number;
  note?: string;
  status: 'completed';
  createdAtMs?: number;
}

export interface CloudSafeWalletHydrationPayload {
  profile: CloudCardProfileSnapshot | null;
  cards: CloudCardSnapshot[];
  incomingTransfers: CloudCardTransferRecord[];
}

export function normalizeSafeWalletCardNumber(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^SW88[0-9]{12}$/.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Startup connectivity test (required by Firebase integration guide)
async function testConnection(retryCount = 0) {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error || '');
    if (msg.includes('the client is offline') || msg.includes('Could not reach Cloud Firestore')) {
      if (retryCount < 1) {
        setTimeout(() => {
          void testConnection(retryCount + 1);
        }, 2500);
        return;
      }
      console.warn('Firestore connection check deferred (network offline or restricted proxy).');
    }
  }
}
void testConnection();

export { onAuthStateChanged };

export async function signInWithGoogleCloud(): Promise<{ user: User; idToken: string }> {
  const cred = await signInWithPopup(auth, googleProvider);
  const idToken = await cred.user.getIdToken(true);
  return { user: cred.user, idToken };
}

export async function signOutGoogleCloud(): Promise<void> {
  await signOut(auth);
}

/**
 * Load cloud-persisted SafeWallet profile, cards, and incoming cross-version transfers
 * from Firestore so any app version or container restores full card state.
 */
export async function loadCloudSafeWalletState(
  user: User
): Promise<CloudSafeWalletHydrationPayload | null> {
  if (!user?.uid || !user.emailVerified) return null;

  let profile: CloudCardProfileSnapshot | null = null;
  const cards: CloudCardSnapshot[] = [];
  const incomingTransfers: CloudCardTransferRecord[] = [];

  try {
    const profileSnap = await getDoc(doc(db, 'cardProfiles', user.uid));
    if (profileSnap.exists()) {
      const d = profileSnap.data();
      profile = {
        uid: String(d.uid || user.uid),
        walletAddress: String(d.walletAddress || ''),
        planTier: (d.planTier as CardPlanTierId) || 'starter',
        billingCycle:
          (d.billingCycle as 'free' | 'monthly' | 'yearly' | 'founder') || 'free',
        planExpiresAt: typeof d.planExpiresAt === 'number' ? d.planExpiresAt : undefined,
        cardsCount: Number(d.cardsCount || 0),
        totalUsdBalance: Number(d.totalUsdBalance || 0),
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `cardProfiles/${user.uid}`);
  }

  try {
    const cardsQuery = query(
      collection(db, 'cardProfiles', user.uid, 'cards'),
      where('ownerUid', '==', user.uid),
      limit(20)
    );
    const cardsSnap = await getDocs(cardsQuery);
    cardsSnap.forEach((docSnap) => {
      const d = docSnap.data();
      cards.push({
        cardId: String(d.cardId || docSnap.id),
        ownerUid: String(d.ownerUid || user.uid),
        ownerWallet: String(d.ownerWallet || ''),
        cardholderName: String(d.cardholderName || 'SAFEWALLET HOLDER'),
        cardNumber: typeof d.cardNumber === 'string' ? d.cardNumber : undefined,
        maskedPan: String(d.maskedPan || ''),
        last4: String(d.last4 || ''),
        expiryMonth: typeof d.expiryMonth === 'string' ? d.expiryMonth : undefined,
        expiryYear: typeof d.expiryYear === 'string' ? d.expiryYear : undefined,
        planTier: (d.planTier as CardPlanTierId) || 'starter',
        theme: (d.theme as CardThemeId) || 'obsidian_gold',
        balanceUsd: Number(d.balanceUsd || 0),
        frozen: Boolean(d.frozen),
        dailyLimitUsd: Number(d.dailyLimitUsd || 500),
        monthlyLimitUsd: Number(d.monthlyLimitUsd || 3000),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `cardProfiles/${user.uid}/cards`);
  }

  try {
    const transfersQuery = query(
      collection(db, 'cardTransfers'),
      where('toUid', '==', user.uid),
      limit(50)
    );
    const transfersSnap = await getDocs(transfersQuery);
    transfersSnap.forEach((docSnap) => {
      const d = docSnap.data();
      const createdAtMs =
        d.createdAt && typeof d.createdAt.toMillis === 'function'
          ? d.createdAt.toMillis()
          : Date.now();
      incomingTransfers.push({
        transferId: String(d.transferId || docSnap.id),
        fromUid: String(d.fromUid || ''),
        toUid: String(d.toUid || user.uid),
        fromWallet: String(d.fromWallet || ''),
        toWallet: String(d.toWallet || ''),
        fromCardId: String(d.fromCardId || ''),
        fromCardLast4: String(d.fromCardLast4 || ''),
        toCardId: String(d.toCardId || ''),
        toCardNumber: String(d.toCardNumber || ''),
        toCardLast4: String(d.toCardLast4 || ''),
        grossUsd: Number(d.grossUsd || 0),
        brokerFeePct: Number(d.brokerFeePct || 0),
        brokerFeeUsd: Number(d.brokerFeeUsd || 0),
        netReceivedUsd: Number(d.netReceivedUsd || 0),
        note: typeof d.note === 'string' ? d.note : undefined,
        status: 'completed',
        createdAtMs,
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'cardTransfers');
  }

  return { profile, cards, incomingTransfers };
}

/**
 * Subscribe in real time to incoming worldwide card transfers (/cardTransfers where toUid == user.uid)
 * so recipients receive live USD credits instantaneously on any device without page refresh.
 */
export function subscribeToIncomingCloudTransfers(
  user: User,
  onTransfers: (transfers: CloudCardTransferRecord[]) => void
): () => void {
  if (!user?.uid || !user.emailVerified) return () => {};
  const q = query(
    collection(db, 'cardTransfers'),
    where('toUid', '==', user.uid),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const incoming: CloudCardTransferRecord[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        const createdAtMs =
          d.createdAt && typeof d.createdAt.toMillis === 'function'
            ? d.createdAt.toMillis()
            : Date.now();
        incoming.push({
          transferId: String(d.transferId || docSnap.id),
          fromUid: String(d.fromUid || ''),
          toUid: String(d.toUid || user.uid),
          fromWallet: String(d.fromWallet || ''),
          toWallet: String(d.toWallet || ''),
          fromCardId: String(d.fromCardId || ''),
          fromCardLast4: String(d.fromCardLast4 || ''),
          toCardId: String(d.toCardId || ''),
          toCardNumber: String(d.toCardNumber || ''),
          toCardLast4: String(d.toCardLast4 || ''),
          grossUsd: Number(d.grossUsd || 0),
          brokerFeePct: Number(d.brokerFeePct || 0),
          brokerFeeUsd: Number(d.brokerFeeUsd || 0),
          netReceivedUsd: Number(d.netReceivedUsd || 0),
          note: typeof d.note === 'string' ? d.note : undefined,
          status: 'completed',
          createdAtMs,
        });
      });
      onTransfers(incoming);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'cardTransfers');
      } catch {
        // Logged via structured Firestore error handler; keep UI alive
      }
    }
  );
}

/**
 * Look up any active SafeWallet SW88 card across ALL versions/deployments
 * via the global non-PII /cardDirectory/{cardNumberId} collection.
 */
export async function lookupCardInDirectory(
  rawCardNumber: string
): Promise<CloudCardDirectoryEntry | null> {
  const user = auth.currentUser;
  if (!user?.uid || !user.emailVerified) return null;
  const normalized = normalizeSafeWalletCardNumber(rawCardNumber);
  if (!normalized) return null;

  const path = `cardDirectory/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'cardDirectory', normalized));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      cardNumberId: String(d.cardNumberId || normalized),
      cardId: String(d.cardId || ''),
      ownerUid: String(d.ownerUid || ''),
      ownerWallet: String(d.ownerWallet || ''),
      cardholderLabel: String(d.cardholderLabel || 'SAFEWALLET HOLDER'),
      maskedPan: String(d.maskedPan || ''),
      last4: String(d.last4 || normalized.slice(-4)),
      planTier: (d.planTier as CardPlanTierId) || 'starter',
      theme: (d.theme as CardThemeId) || 'obsidian_gold',
      active: Boolean(d.active),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Write an immutable cross-version transfer receipt to /cardTransfers/{transferId}
 * so the recipient's device/version automatically receives the credited USD balance.
 */
export async function recordCloudCardTransfer(params: {
  user: User;
  transferId: string;
  toUid: string;
  fromWallet: string;
  toWallet: string;
  fromCardId: string;
  fromCardLast4: string;
  toCardId: string;
  toCardNumber: string;
  toCardLast4: string;
  grossUsd: number;
  brokerFeePct: number;
  brokerFeeUsd: number;
  netReceivedUsd: number;
  note?: string;
}): Promise<void> {
  const { user, transferId } = params;
  if (!user?.uid || !user.emailVerified) return;
  const normalizedTarget = normalizeSafeWalletCardNumber(params.toCardNumber);
  if (!normalizedTarget) return;
  if (!/^0x[a-fA-F0-9]{40}$/.test(params.fromWallet)) return;
  if (!/^0x[a-fA-F0-9]{40}$/.test(params.toWallet)) return;

  const safeTransferId = transferId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  const path = `cardTransfers/${safeTransferId}`;
  try {
    const payload: Record<string, unknown> = {
      transferId: safeTransferId,
      fromUid: user.uid,
      toUid: params.toUid,
      fromWallet: params.fromWallet,
      toWallet: params.toWallet,
      fromCardId: params.fromCardId.slice(0, 64),
      fromCardLast4: params.fromCardLast4.slice(0, 8),
      toCardId: params.toCardId.slice(0, 64),
      toCardNumber: normalizedTarget,
      toCardLast4: params.toCardLast4.slice(0, 8),
      grossUsd: Number(params.grossUsd.toFixed(2)),
      brokerFeePct: Math.min(5, Math.max(0, Number(params.brokerFeePct))),
      brokerFeeUsd: Math.min(5000, Math.max(0, Number(params.brokerFeeUsd.toFixed(2)))),
      netReceivedUsd: Number(params.netReceivedUsd.toFixed(2)),
      status: 'completed',
      createdAt: serverTimestamp(),
    };
    const trimmedNote = (params.note || '').trim().slice(0, 140);
    if (trimmedNote) {
      payload.note = trimmedNote;
    }
    await setDoc(doc(db, 'cardTransfers', safeTransferId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

const cardSyncQueueByUid = new Map<string, Promise<void>>();
const lastSyncedFingerprintByUid = new Map<string, string>();

function sanitizeCardTheme(theme?: string): CardThemeId {
  return theme === 'emerald_sovereign' ||
    theme === 'platinum_carbon' ||
    theme === 'royal_amethyst'
    ? theme
    : 'obsidian_gold';
}

function sanitizeCardPlanTier(tier?: string): CardPlanTierId {
  return tier === 'premium_vip' || tier === 'pro_vip' ? tier : 'starter';
}

function isPermissionDeniedError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    code === 'permission-denied' ||
    msg.toLowerCase().includes('missing or insufficient permissions')
  );
}

/**
 * Sync active user's SafeWallet card profile, card snapshots, global cardDirectory routing, and
 * withdrawal snapshots to Firestore strictly matching firebase-blueprint.json & firestore.rules.
 * Serialized per user and fingerprint-deduplicated to prevent concurrent create/update races and
 * eliminate redundant polling writes.
 */
export async function syncSafeWalletCardsToFirestore(params: {
  user: User;
  walletAddress: string;
  subscription: CardPlanSubscription;
  nativeCards: VirtualCardRecord[];
  withdrawals: BrokerWithdrawalRecord[];
  force?: boolean;
  allowZeroBalanceOverwrite?: boolean;
  preserveExistingWalletAddress?: boolean;
}): Promise<void> {
  const {
    user,
    walletAddress,
    subscription,
    nativeCards,
    withdrawals,
    force,
    allowZeroBalanceOverwrite,
    preserveExistingWalletAddress,
  } = params;
  if (!user.uid || !user.emailVerified) return;
  if (!/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) return;

  const isFounderAdmin = user.email?.toLowerCase() === 'dranchief@gmail.com';
  const safeCycle: 'free' | 'monthly' | 'yearly' | 'founder' =
    subscription.billingCycle === 'founder' && !isFounderAdmin
      ? 'free'
      : subscription.billingCycle === 'monthly' ||
        subscription.billingCycle === 'yearly' ||
        subscription.billingCycle === 'founder'
      ? subscription.billingCycle
      : 'free';
  const safeSubTier = sanitizeCardPlanTier(subscription.tier);

  const validCards = nativeCards
    .filter((c) => Boolean(c?.id && /^[a-zA-Z0-9_-]{1,128}$/.test(c.id)))
    .slice(0, 5);
  const validWithdrawals = withdrawals
    .filter((w) => Boolean(w?.id && /^[a-zA-Z0-9_-]{1,128}$/.test(w.id)))
    .slice(0, 10);

  const fingerprint = JSON.stringify({
    w: walletAddress,
    t: safeSubTier,
    c: safeCycle,
    e: subscription.expiresAt ?? 0,
    cards: validCards.map((c) => [
      c.id,
      c.displayPan,
      c.planTier || safeSubTier,
      c.theme,
      Number((Number(c.balanceUsd) || 0).toFixed(2)),
      Boolean(c.frozen),
      Math.round(Number(c.dailyLimitUsd) || 500),
      Math.round(Number(c.monthlyLimitUsd) || 2500),
      c.expiryMonth || '',
      c.expiryYear || '',
    ]),
    wd: validWithdrawals.map((w) => [w.id, w.status, w.txHash || '']),
  });

  if (!force && lastSyncedFingerprintByUid.get(user.uid) === fingerprint) {
    return;
  }

  const runSync = async () => {
    if (!force && lastSyncedFingerprintByUid.get(user.uid) === fingerprint) {
      return;
    }

    const profilePath = `cardProfiles/${user.uid}`;
    const profileRef = doc(db, 'cardProfiles', user.uid);
    const totalUsdBalance = Math.min(
      10000000,
      Math.max(
        0,
        Number(
          validCards.reduce((sum, c) => sum + Math.max(0, Number(c.balanceUsd) || 0), 0).toFixed(2)
        )
      )
    );
    const planExpiresAt =
      typeof subscription.expiresAt === 'number' && Number.isFinite(subscription.expiresAt) && subscription.expiresAt >= 0
        ? subscription.expiresAt
        : 0;

    const profileUpdatePayload = {
      walletAddress,
      planTier: safeSubTier,
      billingCycle: safeCycle,
      planExpiresAt,
      cardsCount: Math.min(20, validCards.length),
      totalUsdBalance,
      updatedAt: serverTimestamp(),
    };

    try {
      const existingSnap = await getDoc(profileRef);
      if (!existingSnap.exists()) {
        try {
          await setDoc(profileRef, {
            uid: user.uid,
            ...profileUpdatePayload,
            createdAt: serverTimestamp(),
          });
        } catch (createErr) {
          if (isPermissionDeniedError(createErr)) {
            const retrySnap = await getDoc(profileRef);
            if (retrySnap.exists()) {
              await updateDoc(profileRef, profileUpdatePayload);
            } else {
              throw createErr;
            }
          } else {
            throw createErr;
          }
        }
      } else {
        const existingData = existingSnap.data();
        const existingWallet = String(existingData?.walletAddress || '');
        const existingTotalUsd = Math.max(0, Number(existingData?.totalUsdBalance || 0));
        const safeUpdatePayload = {
          ...profileUpdatePayload,
          ...(preserveExistingWalletAddress && /^0x[a-fA-F0-9]{40}$/.test(existingWallet)
            ? { walletAddress: existingWallet }
            : {}),
          ...(!allowZeroBalanceOverwrite && existingTotalUsd > 0 && totalUsdBalance === 0
            ? { totalUsdBalance: existingTotalUsd }
            : {}),
        };
        await updateDoc(profileRef, safeUpdatePayload);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, profilePath);
    }

    // Sync up to 5 active SafeWallet cards + global cardDirectory routing entry
    for (const card of validCards) {
      const cardPath = `cardProfiles/${user.uid}/cards/${card.id}`;
      const cardRef = doc(db, 'cardProfiles', user.uid, 'cards', card.id);
      const normalizedNumber = normalizeSafeWalletCardNumber(card.displayPan);
      const validExpMonth = /^(0[1-9]|1[0-2])$/.test(card.expiryMonth || '')
        ? card.expiryMonth
        : undefined;
      const validExpYear = /^[0-9]{2}$/.test(card.expiryYear || '')
        ? card.expiryYear
        : undefined;
      const safeLast4 =
        String(card.last4 || normalizedNumber?.slice(-4) || '0000')
          .trim()
          .slice(0, 8)
          .padStart(4, '0');
      const rawHolder = String(card.cardholderName || 'SAFEWALLET HOLDER').trim().slice(0, 40);
      const safeHolder = rawHolder.length >= 2 ? rawHolder : 'SAFEWALLET HOLDER';
      const rawMasked = String(card.maskedPan || `SW88 •••• •••• ${safeLast4}`).trim().slice(0, 32);
      const safeMasked = rawMasked.length >= 8 ? rawMasked : `SW88 •••• •••• ${safeLast4}`;
      const safePlanTier = sanitizeCardPlanTier(card.planTier || safeSubTier);
      const safeTheme = sanitizeCardTheme(card.theme);
      const safeBalanceUsd = Math.min(
        10000000,
        Math.max(0, Number((Number(card.balanceUsd) || 0).toFixed(2)))
      );
      const safeDailyLimit = Math.min(
        100000,
        Math.max(50, Math.round(Number(card.dailyLimitUsd) || 500))
      );
      const safeMonthlyLimit = Math.min(
        500000,
        Math.max(50, Math.round(Number(card.monthlyLimitUsd) || 2500))
      );

      const updatePayload: Record<string, unknown> = {
        planTier: safePlanTier,
        theme: safeTheme,
        balanceUsd: safeBalanceUsd,
        frozen: Boolean(card.frozen),
        dailyLimitUsd: safeDailyLimit,
        monthlyLimitUsd: safeMonthlyLimit,
        updatedAt: serverTimestamp(),
      };
      if (normalizedNumber) updatePayload.cardNumber = normalizedNumber;
      if (validExpMonth) updatePayload.expiryMonth = validExpMonth;
      if (validExpYear) updatePayload.expiryYear = validExpYear;

      try {
        const snap = await getDoc(cardRef);
        if (!snap.exists()) {
          const createPayload: Record<string, unknown> = {
            cardId: card.id,
            ownerUid: user.uid,
            ownerWallet: walletAddress,
            cardholderName: safeHolder,
            maskedPan: safeMasked,
            last4: safeLast4,
            ...updatePayload,
            createdAt: serverTimestamp(),
          };
          try {
            await setDoc(cardRef, createPayload);
          } catch (createErr) {
            if (isPermissionDeniedError(createErr)) {
              const retrySnap = await getDoc(cardRef);
              if (retrySnap.exists()) {
                const retryExistingBalance = Math.max(0, Number(retrySnap.data()?.balanceUsd || 0));
                const guardedPayload =
                  !allowZeroBalanceOverwrite && retryExistingBalance > 0 && safeBalanceUsd === 0
                    ? { ...updatePayload, balanceUsd: retryExistingBalance }
                    : updatePayload;
                await updateDoc(cardRef, guardedPayload);
              } else {
                throw createErr;
              }
            } else {
              throw createErr;
            }
          }
        } else {
          // NEVER allow a passive cold-start $0 container sync to wipe out a real positive balance in Firestore
          const existingBalance = Math.max(0, Number(snap.data()?.balanceUsd || 0));
          const guardedPayload =
            !allowZeroBalanceOverwrite && existingBalance > 0 && safeBalanceUsd === 0
              ? { ...updatePayload, balanceUsd: existingBalance }
              : updatePayload;
          await updateDoc(cardRef, guardedPayload);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, cardPath);
      }

      // Register / update global non-PII /cardDirectory/{SW88...} routing record
      if (normalizedNumber) {
        const dirPath = `cardDirectory/${normalizedNumber}`;
        const dirRef = doc(db, 'cardDirectory', normalizedNumber);
        const dirUpdatePayload = {
          cardholderLabel: safeHolder,
          planTier: safePlanTier,
          theme: safeTheme,
          active: !card.frozen,
          updatedAt: serverTimestamp(),
        };
        try {
          const dirSnap = await getDoc(dirRef);
          if (!dirSnap.exists()) {
            try {
              await setDoc(dirRef, {
                cardNumberId: normalizedNumber,
                cardId: card.id,
                ownerUid: user.uid,
                ownerWallet: walletAddress,
                maskedPan: safeMasked,
                last4: safeLast4,
                ...dirUpdatePayload,
                createdAt: serverTimestamp(),
              });
            } catch (createErr) {
              if (isPermissionDeniedError(createErr)) {
                const retryDir = await getDoc(dirRef);
                if (retryDir.exists() && (retryDir.data()?.ownerUid === user.uid || isFounderAdmin)) {
                  await updateDoc(dirRef, dirUpdatePayload);
                }
              } else {
                throw createErr;
              }
            }
          } else if (dirSnap.data()?.ownerUid === user.uid || isFounderAdmin) {
            await updateDoc(dirRef, dirUpdatePayload);
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, dirPath);
        }
      }
    }

    // Sync latest 10 withdrawal records
    for (const w of validWithdrawals) {
      const wPath = `cardProfiles/${user.uid}/withdrawals/${w.id}`;
      const wRef = doc(db, 'cardProfiles', user.uid, 'withdrawals', w.id);
      if (!/^0x[a-fA-F0-9]{40}$/.test(w.destinationAddress || '')) continue;
      const safeCoinAmt = Math.min(1000000000, Math.max(0.000001, Number(w.grossCoinAmount) || 0));
      if (!(safeCoinAmt > 0)) continue;
      try {
        const snap = await getDoc(wRef);
        if (!snap.exists()) {
          await setDoc(wRef, {
            withdrawalId: w.id,
            ownerUid: user.uid,
            tokenId: String(w.tokenId || 'usdt').slice(0, 40),
            tokenSymbol: String(w.tokenSymbol || 'USDT').slice(0, 16),
            coinAmount: safeCoinAmt,
            destinationAddress: w.destinationAddress,
            chainId: String(w.chainId || 'ethereum').slice(0, 24),
            feePct: Math.min(5, Math.max(0, Number(w.feePct) || 0)),
            feeUsd: Math.min(500000, Math.max(0, Number(w.feeUsd) || 0)),
            status: w.status,
            txHash: (w.txHash || '').slice(0, 80),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (snap.data()?.status !== 'completed') {
          await updateDoc(wRef, {
            status: w.status,
            txHash: (w.txHash || '').slice(0, 80),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, wPath);
      }
    }

    lastSyncedFingerprintByUid.set(user.uid, fingerprint);
  };

  // Serialize sync calls per user so concurrent renders/tabs never race on create vs update
  const prev = cardSyncQueueByUid.get(user.uid) || Promise.resolve();
  const next = prev.catch(() => undefined).then(runSync);
  cardSyncQueueByUid.set(user.uid, next);
  try {
    await next;
  } finally {
    if (cardSyncQueueByUid.get(user.uid) === next) {
      cardSyncQueueByUid.delete(user.uid);
    }
  }
}

export async function deleteSafeWalletCardFromFirestore(
  user: User | null,
  cardId: string,
  displayPan?: string | null
): Promise<void> {
  if (!user?.uid || !user.emailVerified || !cardId) return;
  const cardPath = `cardProfiles/${user.uid}/cards/${cardId}`;
  try {
    await deleteDoc(doc(db, 'cardProfiles', user.uid, 'cards', cardId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, cardPath);
  }

  const normalizedNumber = normalizeSafeWalletCardNumber(displayPan);
  if (normalizedNumber) {
    const dirPath = `cardDirectory/${normalizedNumber}`;
    try {
      await deleteDoc(doc(db, 'cardDirectory', normalizedNumber));
    } catch (error) {
      console.warn(`Could not delete ${dirPath}:`, error);
    }
  }
}

export async function fetchCloudCardCount(user: User): Promise<number> {
  if (!user.uid || !user.emailVerified) return 0;
  const path = `cardProfiles/${user.uid}/cards`;
  try {
    const q = query(
      collection(db, 'cardProfiles', user.uid, 'cards'),
      where('ownerUid', '==', user.uid),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export type PartnerCategory =
  | 'ecommerce'
  | 'gaming'
  | 'saas'
  | 'fintech'
  | 'marketplace'
  | 'services';

export type PartnerStatus = 'pending_review' | 'approved' | 'rejected' | 'suspended';

export interface CloudPartnerApplication {
  partnerId: string;
  ownerUid: string;
  businessName: string;
  legalEntity: string;
  countryCode: string;
  category: PartnerCategory;
  websiteUrl: string;
  webhookUrl?: string;
  contactEmail: string;
  treasuryWallet: string;
  treasuryCardId: string;
  treasuryCardNumber: string;
  status: PartnerStatus;
  antiScamChecklistAccepted: boolean;
  apiKeyPrefix?: string;
  dailyVolumeLimitUsd: number;
  maxSingleTxUsd: number;
  adminReviewNote?: string;
}

export async function syncPartnerApplicationToFirestore(
  user: User,
  partner: CloudPartnerApplication
): Promise<void> {
  if (!user?.uid || !user.emailVerified) return;
  const normalizedCardNum = normalizeSafeWalletCardNumber(partner.treasuryCardNumber);
  if (!normalizedCardNum) return;
  if (!/^0x[a-fA-F0-9]{40}$/.test(partner.treasuryWallet)) return;

  const isFounderAdmin = user.email?.toLowerCase() === 'dranchief@gmail.com';
  const partnerPath = `partnerApplications/${partner.partnerId}`;
  const partnerRef = doc(db, 'partnerApplications', partner.partnerId);

  try {
    const snap = await getDoc(partnerRef);
    const cleanWebhook = (partner.webhookUrl || '').trim().slice(0, 200);
    const cleanNote = (partner.adminReviewNote || '').trim().slice(0, 240);
    const cleanPrefix = (partner.apiKeyPrefix || '').trim().slice(0, 32);

    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        partnerId: partner.partnerId.slice(0, 64),
        ownerUid: isFounderAdmin ? partner.ownerUid : user.uid,
        businessName: partner.businessName.slice(0, 80),
        legalEntity: partner.legalEntity.slice(0, 100),
        countryCode: partner.countryCode.toUpperCase().slice(0, 4),
        category: partner.category,
        websiteUrl: partner.websiteUrl.slice(0, 200),
        contactEmail: partner.contactEmail.slice(0, 120),
        treasuryWallet: partner.treasuryWallet,
        treasuryCardId: partner.treasuryCardId.slice(0, 64),
        treasuryCardNumber: normalizedCardNum,
        status: isFounderAdmin ? partner.status : 'pending_review',
        antiScamChecklistAccepted: true,
        dailyVolumeLimitUsd: isFounderAdmin
          ? Math.min(5000000, Math.max(100, Math.round(partner.dailyVolumeLimitUsd)))
          : Math.min(10000, Math.max(100, Math.round(partner.dailyVolumeLimitUsd))),
        maxSingleTxUsd: isFounderAdmin
          ? Math.min(100000, Math.max(10, Math.round(partner.maxSingleTxUsd)))
          : Math.min(2500, Math.max(10, Math.round(partner.maxSingleTxUsd))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (cleanWebhook) payload.webhookUrl = cleanWebhook;
      if (isFounderAdmin && cleanPrefix) payload.apiKeyPrefix = cleanPrefix;
      if (isFounderAdmin && cleanNote) payload.adminReviewNote = cleanNote;
      await setDoc(partnerRef, payload);
    } else if (isFounderAdmin) {
      const updatePayload: Record<string, unknown> = {
        status: partner.status,
        dailyVolumeLimitUsd: Math.min(5000000, Math.max(100, Math.round(partner.dailyVolumeLimitUsd))),
        maxSingleTxUsd: Math.min(100000, Math.max(10, Math.round(partner.maxSingleTxUsd))),
        updatedAt: serverTimestamp(),
      };
      if (cleanPrefix) updatePayload.apiKeyPrefix = cleanPrefix;
      if (cleanNote) updatePayload.adminReviewNote = cleanNote;
      if (cleanWebhook) updatePayload.webhookUrl = cleanWebhook;
      await setDoc(partnerRef, updatePayload, { merge: true });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, partnerPath);
  }
}

export async function loadCloudPartnerApplications(
  user: User,
  isAdminView: boolean
): Promise<CloudPartnerApplication[]> {
  if (!user?.uid || !user.emailVerified) return [];
  const path = 'partnerApplications';
  try {
    const q = isAdminView
      ? query(collection(db, 'partnerApplications'), limit(50))
      : query(
          collection(db, 'partnerApplications'),
          where('ownerUid', '==', user.uid),
          limit(20)
        );
    const snap = await getDocs(q);
    const results: CloudPartnerApplication[] = [];
    snap.forEach((dSnap) => {
      const d = dSnap.data();
      results.push({
        partnerId: String(d.partnerId || dSnap.id),
        ownerUid: String(d.ownerUid || ''),
        businessName: String(d.businessName || ''),
        legalEntity: String(d.legalEntity || ''),
        countryCode: String(d.countryCode || 'US'),
        category: (d.category as PartnerCategory) || 'ecommerce',
        websiteUrl: String(d.websiteUrl || ''),
        webhookUrl: typeof d.webhookUrl === 'string' ? d.webhookUrl : undefined,
        contactEmail: String(d.contactEmail || ''),
        treasuryWallet: String(d.treasuryWallet || ''),
        treasuryCardId: String(d.treasuryCardId || ''),
        treasuryCardNumber: String(d.treasuryCardNumber || ''),
        status: (d.status as PartnerStatus) || 'pending_review',
        antiScamChecklistAccepted: Boolean(d.antiScamChecklistAccepted),
        apiKeyPrefix: typeof d.apiKeyPrefix === 'string' ? d.apiKeyPrefix : undefined,
        dailyVolumeLimitUsd: Number(d.dailyVolumeLimitUsd || 10000),
        maxSingleTxUsd: Number(d.maxSingleTxUsd || 2500),
        adminReviewNote: typeof d.adminReviewNote === 'string' ? d.adminReviewNote : undefined,
      });
    });
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// ============================================================================
// Permanent Encrypted Cloud Wallet Vault (/userVaults/{userId})
// Keeps each user's first wallet, private key, and recovery phrase permanently
// intact across code updates, preview URL changes, and devices (AES-256-GCM).
// ============================================================================

export interface CloudVaultWalletEntry {
  id: string;
  name: string;
  type: 'mnemonic' | 'privateKey' | 'watchOnly';
  mnemonic?: string;
  privateKey?: string;
  watchAddress?: string;
  createdAt: number;
  backedUp: boolean;
}

export interface PersistedTreasuryPayoutEntry {
  privateKey: string;
  address: string;
  createdAt: number;
}

export interface CloudVaultTransactionEntry {
  id: string;
  walletId: string;
  type: 'send' | 'receive' | 'swap' | 'buy' | 'sell' | 'stake' | 'unstake' | 'claim' | 'contract';
  status: 'confirmed' | 'pending' | 'failed';
  timestamp: number;
  chainId: string;
  tokenId: string;
  tokenSymbol: string;
  amount: number;
  fiatValueUsd: number;
  fromAddress: string;
  toAddress: string;
  feeAmount: number;
  feeSymbol: string;
  feeUsd: number;
  txHash: string;
  blockNumber: number;
  nonce?: number;
  note?: string;
}

export interface PersistedCloudVaultData {
  primaryWalletAddress: string;
  activeWalletId: string;
  wallets: CloudVaultWalletEntry[];
  contacts?: Array<{
    id: string;
    name: string;
    address: string;
    chainId: string;
    note?: string;
  }>;
  brokerHoldingsByWallet?: Record<string, Record<string, number>>;
  transactions?: CloudVaultTransactionEntry[];
  currency?: string;
  language?: string;
  theme?: string;
  permanentTreasuryPayout?: PersistedTreasuryPayoutEntry;
  savedAt: number;
}

export interface PermanentCloudVaultLoadResult {
  exists: boolean;
  primaryWalletAddress: string | null;
  data: PersistedCloudVaultData | null;
  legacyProfileWalletAddress: string | null;
  createdAtMs?: number;
  updatedAtMs?: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveVaultAesKey(uid: string, saltBytes: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterialSeed = `${uid}:${firebaseConfig.projectId}:${firebaseConfig.firestoreDatabaseId}:safewallet-permanent-vault-v1`;
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyMaterialSeed),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations: 210000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptCloudVaultPayload(
  uid: string,
  payload: PersistedCloudVaultData
): Promise<{
  cipherVersion: 'aes-256-gcm-v1';
  saltHex: string;
  ivHex: string;
  encryptedPayload: string;
}> {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveVaultAesKey(uid, saltBytes);
  const plaintextBytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes as BufferSource },
    aesKey,
    plaintextBytes as BufferSource
  );
  const encryptedPayload = bytesToBase64(new Uint8Array(cipherBuffer));
  if (encryptedPayload.length < 24 || encryptedPayload.length > 131072) {
    throw new Error('Encrypted vault payload exceeds Firestore security size limit.');
  }
  return {
    cipherVersion: 'aes-256-gcm-v1',
    saltHex: bytesToHex(saltBytes),
    ivHex: bytesToHex(ivBytes),
    encryptedPayload,
  };
}

async function decryptCloudVaultPayload(
  uid: string,
  saltHex: string,
  ivHex: string,
  encryptedPayload: string
): Promise<PersistedCloudVaultData | null> {
  try {
    const saltBytes = hexToBytes(saltHex);
    const ivBytes = hexToBytes(ivHex);
    const cipherBytes = base64ToBytes(encryptedPayload);
    const aesKey = await deriveVaultAesKey(uid, saltBytes);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes as BufferSource },
      aesKey,
      cipherBytes as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuffer)) as PersistedCloudVaultData;
    if (!parsed || !Array.isArray(parsed.wallets) || parsed.wallets.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const vaultSaveQueueByUid = new Map<string, Promise<void>>();

export async function loadPermanentCloudVault(
  user: User
): Promise<PermanentCloudVaultLoadResult> {
  if (!user?.uid || !user.emailVerified) {
    return {
      exists: false,
      primaryWalletAddress: null,
      data: null,
      legacyProfileWalletAddress: null,
    };
  }

  const vaultPath = `userVaults/${user.uid}`;
  let legacyProfileWalletAddress: string | null = null;

  try {
    const vaultSnap = await getDoc(doc(db, 'userVaults', user.uid));
    if (vaultSnap.exists()) {
      const d = vaultSnap.data();
      const primaryWalletAddress = String(d.primaryWalletAddress || '');
      const saltHex = String(d.saltHex || '');
      const ivHex = String(d.ivHex || '');
      const encryptedPayload = String(d.encryptedPayload || '');
      const decrypted = await decryptCloudVaultPayload(
        user.uid,
        saltHex,
        ivHex,
        encryptedPayload
      );
      const createdAtMs =
        d.createdAt && typeof d.createdAt.toMillis === 'function'
          ? d.createdAt.toMillis()
          : undefined;
      const updatedAtMs =
        d.updatedAt && typeof d.updatedAt.toMillis === 'function'
          ? d.updatedAt.toMillis()
          : undefined;
      return {
        exists: true,
        primaryWalletAddress: /^0x[a-fA-F0-9]{40}$/.test(primaryWalletAddress)
          ? primaryWalletAddress
          : decrypted?.primaryWalletAddress || null,
        data: decrypted,
        legacyProfileWalletAddress: null,
        createdAtMs,
        updatedAtMs,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, vaultPath);
  }

  // Vault does not exist yet: check if user already has a linked wallet in cardProfiles/{uid}
  try {
    const profileSnap = await getDoc(doc(db, 'cardProfiles', user.uid));
    if (profileSnap.exists()) {
      const w = String(profileSnap.data()?.walletAddress || '');
      if (/^0x[a-fA-F0-9]{40}$/.test(w)) {
        legacyProfileWalletAddress = w;
      }
    }
  } catch {
    // Non-fatal: continue
  }

  return {
    exists: false,
    primaryWalletAddress: null,
    data: null,
    legacyProfileWalletAddress,
  };
}

export async function savePermanentCloudVault(
  user: User,
  data: PersistedCloudVaultData,
  options?: { allowEmptyHoldingsOverwrite?: boolean }
): Promise<{ saved: boolean; primaryWalletAddress: string }> {
  if (!user?.uid || !user.emailVerified) {
    return { saved: false, primaryWalletAddress: '' };
  }
  const normalizedPrimary = String(data.primaryWalletAddress || '').trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(normalizedPrimary)) {
    return { saved: false, primaryWalletAddress: '' };
  }
  const boundedWallets = (data.wallets || []).slice(0, 20);
  if (boundedWallets.length === 0) {
    return { saved: false, primaryWalletAddress: '' };
  }

  const sanitizeBrokerHoldings = (
    raw?: Record<string, Record<string, number>>
  ): Record<string, Record<string, number>> | undefined => {
    if (!raw || typeof raw !== 'object') return undefined;
    const out: Record<string, Record<string, number>> = {};
    for (const [wKey, tokenMap] of Object.entries(raw).slice(0, 30)) {
      if (!tokenMap || typeof tokenMap !== 'object') continue;
      const cleanTokens: Record<string, number> = {};
      for (const [tid, amt] of Object.entries(tokenMap).slice(0, 50)) {
        const num = Number(amt);
        if (tid && Number.isFinite(num) && num > 0.00000001) {
          cleanTokens[tid.slice(0, 64)] = Number(num.toFixed(8));
        }
      }
      if (Object.keys(cleanTokens).length > 0) {
        out[wKey.slice(0, 64)] = cleanTokens;
      }
    }
    return out;
  };

  const sanitizeVaultTxs = (
    raw?: CloudVaultTransactionEntry[]
  ): CloudVaultTransactionEntry[] | undefined => {
    if (!Array.isArray(raw)) return undefined;
    return raw
      .filter((t) => t && typeof t.txHash === 'string' && t.txHash.trim().length > 0)
      .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
      .slice(0, 150)
      .map((t) => ({
        id: String(t.id || '').slice(0, 64),
        walletId: String(t.walletId || '').slice(0, 64),
        type: t.type,
        status: t.status === 'confirmed' || t.status === 'failed' ? t.status : 'pending',
        timestamp: Number(t.timestamp || Date.now()),
        chainId: String(t.chainId || 'ethereum').slice(0, 24),
        tokenId: String(t.tokenId || '').slice(0, 64),
        tokenSymbol: String(t.tokenSymbol || '').slice(0, 16),
        amount: Number(t.amount || 0),
        fiatValueUsd: Number(t.fiatValueUsd || 0),
        fromAddress: String(t.fromAddress || '').slice(0, 80),
        toAddress: String(t.toAddress || '').slice(0, 80),
        feeAmount: Number(t.feeAmount || 0),
        feeSymbol: String(t.feeSymbol || '').slice(0, 16),
        feeUsd: Number(t.feeUsd || 0),
        txHash: String(t.txHash || '').slice(0, 128),
        blockNumber: Number(t.blockNumber || 0),
        ...(typeof t.nonce === 'number' ? { nonce: t.nonce } : {}),
        ...(t.note ? { note: String(t.note).slice(0, 140) } : {}),
      }));
  };

  const cleanPayload: PersistedCloudVaultData = {
    primaryWalletAddress: normalizedPrimary,
    activeWalletId: data.activeWalletId || boundedWallets[0].id,
    wallets: boundedWallets,
    contacts: Array.isArray(data.contacts) ? data.contacts.slice(0, 50) : undefined,
    brokerHoldingsByWallet: sanitizeBrokerHoldings(data.brokerHoldingsByWallet),
    transactions: sanitizeVaultTxs(data.transactions),
    currency: data.currency,
    language: data.language,
    theme: data.theme,
    savedAt: Date.now(),
    permanentTreasuryPayout: data.permanentTreasuryPayout,
  };

  let result = { saved: false, primaryWalletAddress: normalizedPrimary };

  const runSave = async () => {
    const vaultPath = `userVaults/${user.uid}`;
    const vaultRef = doc(db, 'userVaults', user.uid);
    try {
      const existingSnap = await getDoc(vaultRef);
      if (existingSnap.exists()) {
        const existingDoc = existingSnap.data();
        const existingPrimary = String(existingDoc?.primaryWalletAddress || '');
        if (
          /^0x[a-fA-F0-9]{40}$/.test(existingPrimary) &&
          existingPrimary.toLowerCase() !== normalizedPrimary.toLowerCase()
        ) {
          // Strict immutability safeguard: never silently overwrite a user's original permanent wallet
          result = { saved: false, primaryWalletAddress: existingPrimary };
          return;
        }
        // Preserve previously locked fields (permanentTreasuryPayout, brokerHoldings, transactions) so partial saves never drop them
        let mergedTreasuryPayout = cleanPayload.permanentTreasuryPayout;
        let mergedBrokerHoldings = cleanPayload.brokerHoldingsByWallet;
        let mergedTransactions = cleanPayload.transactions;
        if (existingDoc?.encryptedPayload && existingDoc?.saltHex && existingDoc?.ivHex) {
          const prevDecrypted = await decryptCloudVaultPayload(
            user.uid,
            String(existingDoc.saltHex),
            String(existingDoc.ivHex),
            String(existingDoc.encryptedPayload)
          );
          if (prevDecrypted) {
            if (!mergedTreasuryPayout && prevDecrypted.permanentTreasuryPayout) {
              mergedTreasuryPayout = prevDecrypted.permanentTreasuryPayout;
            }
            const prevHoldings = sanitizeBrokerHoldings(prevDecrypted.brokerHoldingsByWallet);
            const prevHasHoldings = Boolean(prevHoldings && Object.keys(prevHoldings).length > 0);
            const nextHasHoldings = Boolean(
              mergedBrokerHoldings && Object.keys(mergedBrokerHoldings).length > 0
            );
            if (!options?.allowEmptyHoldingsOverwrite && prevHasHoldings) {
              if (!nextHasHoldings) {
                // CRITICAL ANTI-WIPE GUARD: Never let a cold-start or pre-hydration empty {} wipe saved crypto holdings!
                mergedBrokerHoldings = prevHoldings;
              } else {
                // Merge any wallets present in cloud that weren't in the current partial save
                const combined: Record<string, Record<string, number>> = { ...prevHoldings };
                for (const [wKey, tMap] of Object.entries(mergedBrokerHoldings || {})) {
                  combined[wKey] = tMap;
                }
                mergedBrokerHoldings = combined;
              }
            }
            if (mergedTransactions === undefined && prevDecrypted.transactions) {
              mergedTransactions = prevDecrypted.transactions;
            } else if (Array.isArray(mergedTransactions) && Array.isArray(prevDecrypted.transactions)) {
              // Merge historical transactions by txHash so refreshes/rebuilds never drop past history
              const txByKey = new Map<string, CloudVaultTransactionEntry>();
              for (const pt of prevDecrypted.transactions) {
                if (pt?.txHash) {
                  txByKey.set(`${pt.walletId}:${pt.txHash.toLowerCase()}`, pt);
                }
              }
              for (const nt of mergedTransactions) {
                if (!nt?.txHash) continue;
                const k = `${nt.walletId}:${nt.txHash.toLowerCase()}`;
                const existingTx = txByKey.get(k);
                if (
                  existingTx &&
                  existingTx.status !== 'pending' &&
                  nt.status === 'pending'
                ) {
                  txByKey.set(k, {
                    ...nt,
                    status: existingTx.status,
                    blockNumber: Math.max(nt.blockNumber || 0, existingTx.blockNumber || 0),
                    note: nt.note || existingTx.note,
                  });
                } else {
                  txByKey.set(k, {
                    ...existingTx,
                    ...nt,
                    note: nt.note || existingTx?.note,
                    fiatValueUsd: nt.fiatValueUsd || existingTx?.fiatValueUsd || 0,
                  });
                }
              }
              mergedTransactions = Array.from(txByKey.values())
                .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
                .slice(0, 150);
            }
          }
        }
        const encrypted = await encryptCloudVaultPayload(user.uid, {
          ...cleanPayload,
          primaryWalletAddress: existingPrimary || normalizedPrimary,
          permanentTreasuryPayout: mergedTreasuryPayout,
          brokerHoldingsByWallet: mergedBrokerHoldings,
          transactions: mergedTransactions,
        });
        await updateDoc(vaultRef, {
          cipherVersion: encrypted.cipherVersion,
          saltHex: encrypted.saltHex,
          ivHex: encrypted.ivHex,
          encryptedPayload: encrypted.encryptedPayload,
          walletCount: boundedWallets.length,
          updatedAt: serverTimestamp(),
        });
        result = { saved: true, primaryWalletAddress: existingPrimary || normalizedPrimary };
      } else {
        const encrypted = await encryptCloudVaultPayload(user.uid, cleanPayload);
        await setDoc(vaultRef, {
          uid: user.uid,
          primaryWalletAddress: normalizedPrimary,
          cipherVersion: encrypted.cipherVersion,
          saltHex: encrypted.saltHex,
          ivHex: encrypted.ivHex,
          encryptedPayload: encrypted.encryptedPayload,
          walletCount: boundedWallets.length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        result = { saved: true, primaryWalletAddress: normalizedPrimary };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, vaultPath);
    }
  };

  const prev = vaultSaveQueueByUid.get(user.uid) || Promise.resolve();
  const next = prev.catch(() => undefined).then(runSave);
  vaultSaveQueueByUid.set(user.uid, next);
  try {
    await next;
  } finally {
    if (vaultSaveQueueByUid.get(user.uid) === next) {
      vaultSaveQueueByUid.delete(user.uid);
    }
  }
  return result;
}

export async function deletePermanentCloudVault(user: User): Promise<boolean> {
  if (!user?.uid || !user.emailVerified) return false;
  const vaultPath = `userVaults/${user.uid}`;
  try {
    await deleteDoc(doc(db, 'userVaults', user.uid));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, vaultPath);
  }
}

export async function loadFounderPermanentTreasuryPayout(
  user: User
): Promise<PersistedTreasuryPayoutEntry | null> {
  if (!user?.uid || !user.emailVerified) return null;
  if (user.email?.toLowerCase() !== 'dranchief@gmail.com') return null;
  const loaded = await loadPermanentCloudVault(user);
  const entry = loaded.data?.permanentTreasuryPayout;
  if (
    entry &&
    /^0x[0-9a-fA-F]{64}$/.test(entry.privateKey) &&
    /^0x[a-fA-F0-9]{40}$/.test(entry.address)
  ) {
    return entry;
  }
  return null;
}

export async function saveFounderPermanentTreasuryPayout(
  user: User,
  entry: PersistedTreasuryPayoutEntry,
  fallbackWallets?: CloudVaultWalletEntry[],
  fallbackPrimaryWalletAddress?: string
): Promise<PersistedTreasuryPayoutEntry | null> {
  if (!user?.uid || !user.emailVerified) return null;
  if (user.email?.toLowerCase() !== 'dranchief@gmail.com') return null;
  if (!/^0x[0-9a-fA-F]{64}$/.test(entry.privateKey) || !/^0x[a-fA-F0-9]{40}$/.test(entry.address)) {
    return null;
  }

  const loaded = await loadPermanentCloudVault(user);
  // Strict single-key guarantee: if a permanent treasury payout key is ALREADY locked in Firestore, NEVER replace it
  if (
    loaded.data?.permanentTreasuryPayout &&
    /^0x[0-9a-fA-F]{64}$/.test(loaded.data.permanentTreasuryPayout.privateKey) &&
    /^0x[a-fA-F0-9]{40}$/.test(loaded.data.permanentTreasuryPayout.address)
  ) {
    return loaded.data.permanentTreasuryPayout;
  }

  if (loaded.exists && loaded.data && loaded.primaryWalletAddress) {
    await savePermanentCloudVault(user, {
      ...loaded.data,
      primaryWalletAddress: loaded.primaryWalletAddress,
      permanentTreasuryPayout: entry,
      savedAt: Date.now(),
    });
    return entry;
  }

  const validFallbackAddr =
    fallbackPrimaryWalletAddress && /^0x[a-fA-F0-9]{40}$/.test(fallbackPrimaryWalletAddress)
      ? fallbackPrimaryWalletAddress
      : entry.address;
  const walletsToStore: CloudVaultWalletEntry[] =
    fallbackWallets && fallbackWallets.length > 0
      ? fallbackWallets
      : [
          {
            id: `treasury-anchor-${Date.now()}`,
            name: 'Founder Treasury Anchor',
            type: 'watchOnly',
            watchAddress: validFallbackAddr,
            createdAt: Date.now(),
            backedUp: true,
          },
        ];

  await savePermanentCloudVault(user, {
    primaryWalletAddress: validFallbackAddr,
    activeWalletId: walletsToStore[0].id,
    wallets: walletsToStore,
    permanentTreasuryPayout: entry,
    savedAt: Date.now(),
  });
  return entry;
}

// ============================================================================
// 8) LIVE SYSTEM UI, BRANDING, SEO & FEATURE FLAGS (/systemConfig/live_ui_config)
//    Managed by Founder Admin & the 7-AI Executive Council — synced live worldwide
//    and persisted permanently across deployments/publishes.
// ============================================================================
export type LiveUiIconId =
  | 'sparkles'
  | 'crown'
  | 'flame'
  | 'shield'
  | 'gift'
  | 'globe'
  | 'zap'
  | 'star'
  | 'book'
  | 'rocket'
  | 'send'
  | 'external';

export type LiveUiToneId = 'gold' | 'emerald' | 'violet' | 'sky' | 'rose';

export interface LiveCustomPageSection {
  title: string;
  body: string;
  metric?: string;
  ctaLabel?: string;
  ctaAction?: 'home' | 'trending' | 'swap' | 'cards' | 'earn' | 'discover' | 'settings' | 'receive' | 'url';
  ctaTarget?: string;
}

export interface LiveCustomPage {
  id: string;
  title: string;
  navLabel: string;
  subtitle: string;
  icon: LiveUiIconId;
  accentTone: LiveUiToneId;
  showInNav: boolean;
  sections: LiveCustomPageSection[];
  updatedAt: number;
}

export interface LiveCustomButton {
  id: string;
  label: string;
  placement: 'banner_bar' | 'home' | 'cards' | 'header';
  tone: LiveUiToneId;
  animation: 'none' | 'shimmer' | 'glow' | 'float' | 'pulse';
  actionType: 'navigate_tab' | 'open_custom_page' | 'open_url' | 'open_receive' | 'open_settings' | 'toast';
  target: string;
  icon: LiveUiIconId;
}

export interface LiveVisualEffectsConfig {
  preset:
    | 'none'
    | 'aurora_gold'
    | 'starfield_particles'
    | 'emerald_matrix'
    | 'royal_confetti'
    | 'neon_waves'
    | 'floating_orbs';
  intensity: 'subtle' | 'medium' | 'vibrant';
  cardShimmer: boolean;
  smoothTransitions: boolean;
  celebrationBurstId: number;
  celebrationMessage: string;
}

export interface LiveSystemUiConfig {
  configId: 'live_ui_config';
  version: number;
  brandName: string;
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  accentColorHex: string;
  secondaryColorHex: string;
  backgroundHex: string;
  defaultTheme: 'dark' | 'light';
  announcementEnabled: boolean;
  announcementText: string;
  announcementTone: 'gold' | 'info' | 'warning' | 'emerald';
  maintenanceMode: boolean;
  maintenanceMessage: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  hiddenTabs: string[];
  cardsEnabled: boolean;
  swapEnabled: boolean;
  earnEnabled: boolean;
  discoverEnabled: boolean;
  partnerPortalEnabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  customCssOverrides: string;
  customPages: LiveCustomPage[];
  customButtons: LiveCustomButton[];
  visualEffects: LiveVisualEffectsConfig;
  updatedBy: string;
  changeSummary: string;
}

export const DEFAULT_LIVE_VISUAL_EFFECTS: LiveVisualEffectsConfig = {
  preset: 'aurora_gold',
  intensity: 'subtle',
  cardShimmer: false,
  smoothTransitions: true,
  celebrationBurstId: 0,
  celebrationMessage: '',
};

export const DEFAULT_LIVE_SYSTEM_UI_CONFIG: LiveSystemUiConfig = {
  configId: 'live_ui_config',
  version: 1,
  brandName: 'Aratraders',
  tagline: 'Institutional AI Trading, Multi-Chain Wallet & SW88 Cards',
  heroTitle: 'Aratraders Treasury',
  heroSubtitle: 'Autonomous MT4/MT5 & On-Chain AI Trading, multi-chain crypto assets & SW88 USD Cards.',
  accentColorHex: '#D4AF37',
  secondaryColorHex: '#7C3AED',
  backgroundHex: '#06050B',
  defaultTheme: 'dark',
  announcementEnabled: false,
  announcementText: '',
  announcementTone: 'gold',
  maintenanceMode: false,
  maintenanceMessage: 'Aratraders is performing a brief scheduled upgrade. Your funds and keys remain 100% safe.',
  seoTitle: 'Aratraders — Institutional AI Trading, Multi-Chain Wallet & SW88 Card',
  seoDescription:
    'Aratraders is a global institutional AI trading platform (MT4/MT5 & On-Chain Bots), self-custody multi-chain crypto wallet, SW88 USD Cards, DEX swap, and Partner Settlement API.',
  seoKeywords:
    'Aratraders, aratraders.space, AI trading bots, MT4 MT5 Expert Advisor, AHRAXHY QUANT AI, SW88 USD card, multi-chain crypto wallet, self-custody wallet, Ethereum wallet, BSC wallet, Solana wallet, USDT card',
  hiddenTabs: [],
  cardsEnabled: true,
  swapEnabled: true,
  earnEnabled: true,
  discoverEnabled: true,
  partnerPortalEnabled: true,
  depositsEnabled: true,
  withdrawalsEnabled: true,
  customCssOverrides: '',
  customPages: [],
  customButtons: [],
  visualEffects: { ...DEFAULT_LIVE_VISUAL_EFFECTS },
  updatedBy: 'system',
  changeSummary: 'Initial SafeWallet production UI & SEO configuration',
};

function sanitizeHexColor(value: unknown, fallback: string): string {
  const clean = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

export function sanitizeSafeExternalUrl(rawUrl: unknown): string {
  const clean = String(rawUrl || '').trim().slice(0, 200);
  if (!clean) return '';
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:') {
      return parsed.toString().slice(0, 200);
    }
  } catch {
    // reject non-https or malformed URLs
  }
  return '';
}

const VALID_LIVE_ICONS: ReadonlySet<LiveUiIconId> = new Set([
  'sparkles',
  'crown',
  'flame',
  'shield',
  'gift',
  'globe',
  'zap',
  'star',
  'book',
  'rocket',
  'send',
  'external',
]);

const VALID_LIVE_TONES: ReadonlySet<LiveUiToneId> = new Set([
  'gold',
  'emerald',
  'violet',
  'sky',
  'rose',
]);

export function sanitizeLiveCustomPages(raw: unknown): LiveCustomPage[] {
  if (!Array.isArray(raw)) return [];
  const out: LiveCustomPage[] = [];
  const seenIds = new Set<string>();
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cleanId = String(obj.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 32);
    if (cleanId.length < 2 || seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    const title = String(obj.title || '').trim().slice(0, 48);
    if (!title) continue;
    const navLabel = String(obj.navLabel || title).trim().slice(0, 20) || title.slice(0, 20);
    const subtitle = String(obj.subtitle || '').trim().slice(0, 180);
    const iconRaw = String(obj.icon || 'sparkles').trim().toLowerCase() as LiveUiIconId;
    const icon: LiveUiIconId = VALID_LIVE_ICONS.has(iconRaw) ? iconRaw : 'sparkles';
    const toneRaw = String(obj.accentTone || 'gold').trim().toLowerCase() as LiveUiToneId;
    const accentTone: LiveUiToneId = VALID_LIVE_TONES.has(toneRaw) ? toneRaw : 'gold';
    const sectionsRaw = Array.isArray(obj.sections) ? obj.sections.slice(0, 8) : [];
    const sections: LiveCustomPageSection[] = [];
    for (const sec of sectionsRaw) {
      if (!sec || typeof sec !== 'object') continue;
      const s = sec as Record<string, unknown>;
      const sTitle = String(s.title || '').trim().slice(0, 80);
      const sBody = String(s.body || '').trim().slice(0, 500);
      if (!sTitle && !sBody) continue;
      const ctaActionRaw = String(s.ctaAction || '').trim().toLowerCase();
      const validCtaAction = (
        ['home', 'trending', 'swap', 'cards', 'earn', 'discover', 'settings', 'receive', 'url'] as const
      ).find((a) => a === ctaActionRaw);
      const rawTarget = String(s.ctaTarget || '').trim().slice(0, 200);
      const safeTarget = validCtaAction === 'url' ? sanitizeSafeExternalUrl(rawTarget) : rawTarget;
      sections.push({
        title: sTitle || title,
        body: sBody,
        ...(s.metric ? { metric: String(s.metric).trim().slice(0, 40) } : {}),
        ...(s.ctaLabel ? { ctaLabel: String(s.ctaLabel).trim().slice(0, 40) } : {}),
        ...(validCtaAction ? { ctaAction: validCtaAction } : {}),
        ...(safeTarget ? { ctaTarget: safeTarget } : {}),
      });
    }
    out.push({
      id: cleanId,
      title,
      navLabel,
      subtitle,
      icon,
      accentTone,
      showInNav: obj.showInNav !== false,
      sections,
      updatedAt: Number(obj.updatedAt) || Date.now(),
    });
  }
  return out;
}

export function sanitizeLiveCustomButtons(raw: unknown): LiveCustomButton[] {
  if (!Array.isArray(raw)) return [];
  const out: LiveCustomButton[] = [];
  const seenIds = new Set<string>();
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cleanId = String(obj.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 32);
    if (cleanId.length < 2 || seenIds.has(cleanId)) continue;
    seenIds.add(cleanId);
    const label = String(obj.label || '').trim().slice(0, 32);
    if (!label) continue;
    const placementRaw = String(obj.placement || 'banner_bar').trim().toLowerCase();
    const placement: LiveCustomButton['placement'] =
      placementRaw === 'home' || placementRaw === 'cards' || placementRaw === 'header'
        ? placementRaw
        : 'banner_bar';
    const toneRaw = String(obj.tone || 'gold').trim().toLowerCase() as LiveUiToneId;
    const tone: LiveUiToneId = VALID_LIVE_TONES.has(toneRaw) ? toneRaw : 'gold';
    const animRaw = String(obj.animation || 'none').trim().toLowerCase();
    const animation: LiveCustomButton['animation'] =
      animRaw === 'shimmer' || animRaw === 'glow' || animRaw === 'float' || animRaw === 'pulse'
        ? animRaw
        : 'none';
    const actionRaw = String(obj.actionType || 'toast').trim().toLowerCase();
    const actionType: LiveCustomButton['actionType'] =
      actionRaw === 'navigate_tab' ||
      actionRaw === 'open_custom_page' ||
      actionRaw === 'open_url' ||
      actionRaw === 'open_receive' ||
      actionRaw === 'open_settings'
        ? actionRaw
        : 'toast';
    const rawTarget = String(obj.target || '').trim().slice(0, 200);
    const target = actionType === 'open_url' ? sanitizeSafeExternalUrl(rawTarget) : rawTarget;
    if (actionType === 'open_url' && !target) continue;
    const iconRaw = String(obj.icon || 'sparkles').trim().toLowerCase() as LiveUiIconId;
    const icon: LiveUiIconId = VALID_LIVE_ICONS.has(iconRaw) ? iconRaw : 'sparkles';
    out.push({
      id: cleanId,
      label,
      placement,
      tone,
      animation,
      actionType,
      target,
      icon,
    });
  }
  return out;
}

export function sanitizeLiveVisualEffects(raw: unknown): LiveVisualEffectsConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const presetRaw = String(src.preset || DEFAULT_LIVE_VISUAL_EFFECTS.preset).trim().toLowerCase();
  const preset: LiveVisualEffectsConfig['preset'] =
    presetRaw === 'none' ||
    presetRaw === 'aurora_gold' ||
    presetRaw === 'starfield_particles' ||
    presetRaw === 'emerald_matrix' ||
    presetRaw === 'royal_confetti' ||
    presetRaw === 'neon_waves' ||
    presetRaw === 'floating_orbs'
      ? presetRaw
      : DEFAULT_LIVE_VISUAL_EFFECTS.preset;
  const intensityRaw = String(src.intensity || DEFAULT_LIVE_VISUAL_EFFECTS.intensity)
    .trim()
    .toLowerCase();
  const intensity: LiveVisualEffectsConfig['intensity'] =
    intensityRaw === 'medium' || intensityRaw === 'vibrant' ? intensityRaw : 'subtle';
  return {
    preset,
    intensity,
    cardShimmer: Boolean(src.cardShimmer),
    smoothTransitions: src.smoothTransitions !== false,
    celebrationBurstId: Math.max(0, Math.round(Number(src.celebrationBurstId) || 0)),
    celebrationMessage: String(src.celebrationMessage || '').trim().slice(0, 120),
  };
}

export function sanitizeLiveCssOverrides(rawCss: unknown): string {
  const text = String(rawCss || '').slice(0, 8192);
  // Strip any script/html tags, @import, javascript:, expression(), behavior:, or remote url(...) calls
  return text
    .replace(/<\/?style[^>]*>/gi, '')
    .replace(/<\/?script[^>]*>/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/behavior\s*:[^;]*;?/gi, '')
    .replace(/url\s*\(\s*['"]?\s*(https?:|data:|javascript:)[^)]*\)/gi, '')
    .trim();
}

export function normalizeLiveSystemUiConfig(
  raw?: Partial<LiveSystemUiConfig> | Record<string, unknown> | null
): LiveSystemUiConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawHidden = Array.isArray(src.hiddenTabs)
    ? src.hiddenTabs
        .map((t) => String(t || '').trim().toLowerCase())
        .filter((t) => ['home', 'trending', 'swap', 'cards', 'earn', 'discover'].includes(t))
        .slice(0, 6)
    : DEFAULT_LIVE_SYSTEM_UI_CONFIG.hiddenTabs;

  const tone = String(src.announcementTone || '').trim();
  const announcementTone: LiveSystemUiConfig['announcementTone'] =
    tone === 'info' || tone === 'warning' || tone === 'emerald' ? tone : 'gold';

  const themeVal = String(src.defaultTheme || '').trim();
  const defaultTheme: 'dark' | 'light' = themeVal === 'light' ? 'light' : 'dark';

  const brandName = String(src.brandName || DEFAULT_LIVE_SYSTEM_UI_CONFIG.brandName).trim().slice(0, 48);
  const seoTitle = String(src.seoTitle || DEFAULT_LIVE_SYSTEM_UI_CONFIG.seoTitle).trim().slice(0, 100);
  const seoDescription = String(src.seoDescription || DEFAULT_LIVE_SYSTEM_UI_CONFIG.seoDescription)
    .trim()
    .slice(0, 240);
  const updatedBy = String(src.updatedBy || DEFAULT_LIVE_SYSTEM_UI_CONFIG.updatedBy).trim().slice(0, 80);

  return {
    configId: 'live_ui_config',
    version: Math.max(1, Math.min(1000000, Math.round(Number(src.version) || 1))),
    brandName: brandName.length >= 2 ? brandName : DEFAULT_LIVE_SYSTEM_UI_CONFIG.brandName,
    tagline: String(src.tagline ?? DEFAULT_LIVE_SYSTEM_UI_CONFIG.tagline).trim().slice(0, 140),
    heroTitle: String(src.heroTitle ?? DEFAULT_LIVE_SYSTEM_UI_CONFIG.heroTitle).trim().slice(0, 120),
    heroSubtitle: String(src.heroSubtitle ?? DEFAULT_LIVE_SYSTEM_UI_CONFIG.heroSubtitle).trim().slice(0, 240),
    accentColorHex: sanitizeHexColor(src.accentColorHex, DEFAULT_LIVE_SYSTEM_UI_CONFIG.accentColorHex),
    secondaryColorHex: sanitizeHexColor(src.secondaryColorHex, DEFAULT_LIVE_SYSTEM_UI_CONFIG.secondaryColorHex),
    backgroundHex: sanitizeHexColor(src.backgroundHex, DEFAULT_LIVE_SYSTEM_UI_CONFIG.backgroundHex),
    defaultTheme,
    announcementEnabled: Boolean(src.announcementEnabled),
    announcementText: String(src.announcementText ?? '').trim().slice(0, 240),
    announcementTone,
    maintenanceMode: Boolean(src.maintenanceMode),
    maintenanceMessage: String(
      src.maintenanceMessage ?? DEFAULT_LIVE_SYSTEM_UI_CONFIG.maintenanceMessage
    )
      .trim()
      .slice(0, 240),
    seoTitle: seoTitle.length >= 4 ? seoTitle : DEFAULT_LIVE_SYSTEM_UI_CONFIG.seoTitle,
    seoDescription:
      seoDescription.length >= 10 ? seoDescription : DEFAULT_LIVE_SYSTEM_UI_CONFIG.seoDescription,
    seoKeywords: String(src.seoKeywords ?? DEFAULT_LIVE_SYSTEM_UI_CONFIG.seoKeywords).trim().slice(0, 320),
    hiddenTabs: rawHidden,
    cardsEnabled: src.cardsEnabled !== false,
    swapEnabled: src.swapEnabled !== false,
    earnEnabled: src.earnEnabled !== false,
    discoverEnabled: src.discoverEnabled !== false,
    partnerPortalEnabled: src.partnerPortalEnabled !== false,
    depositsEnabled: src.depositsEnabled !== false,
    withdrawalsEnabled: src.withdrawalsEnabled !== false,
    customCssOverrides: sanitizeLiveCssOverrides(src.customCssOverrides),
    customPages: sanitizeLiveCustomPages(src.customPages),
    customButtons: sanitizeLiveCustomButtons(src.customButtons),
    visualEffects: sanitizeLiveVisualEffects(src.visualEffects),
    updatedBy: updatedBy.length >= 2 ? updatedBy : 'ai_council',
    changeSummary: String(src.changeSummary ?? DEFAULT_LIVE_SYSTEM_UI_CONFIG.changeSummary)
      .trim()
      .slice(0, 280),
  };
}

export async function loadLiveSystemUiConfig(): Promise<LiveSystemUiConfig | null> {
  const path = 'systemConfig/live_ui_config';
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'live_ui_config'));
    if (!snap.exists()) return null;
    return normalizeLiveSystemUiConfig(snap.data() as Record<string, unknown>);
  } catch (error) {
    // Non-fatal on unauthenticated/offline read; fall back gracefully to server/default config
    console.warn(`[SafeWallet] LiveSystemUiConfig read skipped (${path}):`, error);
    return null;
  }
}

export function subscribeLiveSystemUiConfig(
  onUpdate: (config: LiveSystemUiConfig) => void
): () => void {
  const docRef = doc(db, 'systemConfig', 'live_ui_config');
  return onSnapshot(
    docRef,
    (snap) => {
      if (snap.exists()) {
        onUpdate(normalizeLiveSystemUiConfig(snap.data() as Record<string, unknown>));
      }
    },
    (error) => {
      console.warn('[SafeWallet] LiveSystemUiConfig listener fallback:', error);
    }
  );
}

export async function saveLiveSystemUiConfig(
  user: User,
  config: Partial<LiveSystemUiConfig>
): Promise<LiveSystemUiConfig | null> {
  if (!user?.uid || !user.emailVerified) return null;
  const path = 'systemConfig/live_ui_config';
  const normalized = normalizeLiveSystemUiConfig(config);
  const docRef = doc(db, 'systemConfig', 'live_ui_config');

  try {
    const existing = await getDoc(docRef);
    const payload: Record<string, unknown> = {
      configId: 'live_ui_config',
      version: normalized.version,
      brandName: normalized.brandName,
      tagline: normalized.tagline,
      heroTitle: normalized.heroTitle,
      heroSubtitle: normalized.heroSubtitle,
      accentColorHex: normalized.accentColorHex,
      secondaryColorHex: normalized.secondaryColorHex,
      backgroundHex: normalized.backgroundHex,
      defaultTheme: normalized.defaultTheme,
      announcementEnabled: normalized.announcementEnabled,
      announcementText: normalized.announcementText,
      announcementTone: normalized.announcementTone,
      maintenanceMode: normalized.maintenanceMode,
      maintenanceMessage: normalized.maintenanceMessage,
      seoTitle: normalized.seoTitle,
      seoDescription: normalized.seoDescription,
      seoKeywords: normalized.seoKeywords,
      hiddenTabs: normalized.hiddenTabs,
      cardsEnabled: normalized.cardsEnabled,
      swapEnabled: normalized.swapEnabled,
      earnEnabled: normalized.earnEnabled,
      discoverEnabled: normalized.discoverEnabled,
      partnerPortalEnabled: normalized.partnerPortalEnabled,
      depositsEnabled: normalized.depositsEnabled,
      withdrawalsEnabled: normalized.withdrawalsEnabled,
      customCssOverrides: normalized.customCssOverrides,
      customPages: normalized.customPages,
      customButtons: normalized.customButtons,
      visualEffects: normalized.visualEffects,
      updatedBy: normalized.updatedBy,
      changeSummary: normalized.changeSummary,
      updatedAt: serverTimestamp(),
    };

    if (existing.exists()) {
      await updateDoc(docRef, payload);
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// PHASE 6: OWNER-ONLY CROSS-DEVICE AHRAXHY BOT CLOUD SYNC (/botStates/{uid})
// =========================================================================

export interface BotCloudStatePayload {
  schemaVersion: number;
  paperBalanceUsd: number;
  paperPositions: unknown[];
  activeStrategy: unknown | null;
  liveGridSession: unknown | null;
  liveDcaSession: unknown | null;
  propFirmConfig?: unknown;
  autoSniperConfig?: unknown;
  fleetBackup?: unknown[];
  journalTrades?: unknown[];
  settings?: {
    stopLossPct?: number;
    takeProfitPct?: number;
    riskPerTradePct?: number;
    minConfidence?: number;
    engineSpeedMode?: string;
    orderType?: string;
    kellyGuardEnabled?: boolean;
    mlFilterEnabled?: boolean;
    mevProtectEnabled?: boolean;
    autoCompoundEnabled?: boolean;
    chandelierTrailingEnabled?: boolean;
    audioAlertsEnabled?: boolean;
    mtfConfluenceGuardEnabled?: boolean;
  };
  updatedAtMs: number;
}

const lastBotStateFingerprintByUid = new Map<string, string>();

export async function loadBotCloudState(user: User | null): Promise<BotCloudStatePayload | null> {
  if (!user?.uid || !user.emailVerified) return null;
  const path = `botStates/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'botStates', user.uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    const rawJson = typeof d.stateJson === 'string' ? d.stateJson : '';
    if (!rawJson) return null;
    const parsed = JSON.parse(rawJson) as Partial<BotCloudStatePayload>;
    return {
      schemaVersion: Number(d.schemaVersion || 1),
      paperBalanceUsd: Number.isFinite(Number(d.paperBalanceUsd)) ? Number(d.paperBalanceUsd) : 1000,
      paperPositions: Array.isArray(parsed.paperPositions) ? parsed.paperPositions.slice(0, 20) : [],
      activeStrategy: parsed.activeStrategy ?? null,
      liveGridSession: parsed.liveGridSession ?? null,
      liveDcaSession: parsed.liveDcaSession ?? null,
      propFirmConfig: parsed.propFirmConfig,
      autoSniperConfig: parsed.autoSniperConfig,
      fleetBackup: Array.isArray(parsed.fleetBackup) ? parsed.fleetBackup.slice(0, 12) : [],
      journalTrades: Array.isArray(parsed.journalTrades) ? parsed.journalTrades.slice(0, 60) : [],
      settings: parsed.settings,
      updatedAtMs: Number(d.updatedAtMs || parsed.updatedAtMs || Date.now()),
    };
  } catch (error) {
    console.warn(`[BotCloudSync] Unable to load ${path}:`, error instanceof Error ? error.message : error);
    return null;
  }
}

export async function saveBotCloudState(
  user: User | null,
  state: BotCloudStatePayload,
  force = false
): Promise<boolean> {
  if (!user?.uid || !user.emailVerified) return false;
  const safeBalance = Math.max(0, Math.min(100000000, Number((Number(state.paperBalanceUsd) || 0).toFixed(2))));

  const compactObj = {
    paperPositions: Array.isArray(state.paperPositions) ? state.paperPositions.slice(0, 16) : [],
    activeStrategy: state.activeStrategy ?? null,
    liveGridSession: state.liveGridSession ?? null,
    liveDcaSession: state.liveDcaSession ?? null,
    propFirmConfig: state.propFirmConfig ?? null,
    autoSniperConfig: state.autoSniperConfig ?? null,
    fleetBackup: Array.isArray(state.fleetBackup) ? state.fleetBackup.slice(0, 12) : [],
    journalTrades: Array.isArray(state.journalTrades) ? state.journalTrades.slice(0, 40) : [],
    settings: state.settings ?? null,
  };

  let stateJson = JSON.stringify(compactObj);
  if (stateJson.length > 60000) {
    compactObj.journalTrades = compactObj.journalTrades.slice(0, 15);
    stateJson = JSON.stringify(compactObj);
  }
  if (stateJson.length < 2 || stateJson.length > 65536) return false;

  const fingerprint = `${safeBalance}:${stateJson}`;
  if (!force && lastBotStateFingerprintByUid.get(user.uid) === fingerprint) {
    return false;
  }

  const path = `botStates/${user.uid}`;
  const docRef = doc(db, 'botStates', user.uid);
  const updatedAtMs = Date.now();
  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, {
        schemaVersion: 1,
        paperBalanceUsd: safeBalance,
        stateJson,
        updatedAtMs,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        uid: user.uid,
        schemaVersion: 1,
        paperBalanceUsd: safeBalance,
        stateJson,
        updatedAtMs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    lastBotStateFingerprintByUid.set(user.uid, fingerprint);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}




