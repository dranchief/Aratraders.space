import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogleFirebase(): Promise<{
  firebaseUser: FirebaseUser;
  idToken: string;
}> {
  const credential = await signInWithPopup(auth, googleProvider);
  const idToken = await credential.user.getIdToken();
  return { firebaseUser: credential.user, idToken };
}

export async function signOutFirebase(): Promise<void> {
  if (auth.currentUser) {
    await firebaseSignOut(auth).catch(() => {});
  }
}

/**
 * Syncs verified Firebase user profile & private preferences into Cloud Firestore
 * strictly adhering to the firebase-blueprint.json schema & Eight Pillars rules.
 */
export async function syncFirebaseUserProfile(params: {
  username: string;
  displayName: string;
  bio: string;
  avatarUrl?: string | null;
  coverUrl?: string | null;
  phone?: string | null;
  twoFactorEnabled?: boolean;
  privateAccount?: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const uid = user.uid;
  const cleanUsername = params.username.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 24);
  const safeUsername = cleanUsername.length >= 3 ? cleanUsername : `user_${uid.slice(0, 8).toLowerCase()}`;
  const safeDisplay = (params.displayName || 'Creator').trim().slice(0, 48) || 'Creator';
  const safeBio = (params.bio || '').trim().slice(0, 180);

  const profilePath = `userProfiles/${uid}`;
  const profileRef = doc(db, 'userProfiles', uid);
  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      const payload: Record<string, unknown> = {
        uid,
        username: safeUsername,
        displayName: safeDisplay,
        bio: safeBio,
        verified: false,
        role: 'user',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.avatarUrl) payload.avatarUrl = params.avatarUrl.slice(0, 512);
      if (params.coverUrl) payload.coverUrl = params.coverUrl.slice(0, 512);
      await setDoc(profileRef, payload);
    } else {
      const patch: Record<string, unknown> = {
        displayName: safeDisplay,
        bio: safeBio,
        updatedAt: serverTimestamp(),
      };
      if (typeof params.avatarUrl === 'string') patch.avatarUrl = params.avatarUrl.slice(0, 512);
      if (typeof params.coverUrl === 'string') patch.coverUrl = params.coverUrl.slice(0, 512);
      await updateDoc(profileRef, patch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, profilePath);
  }

  const privatePath = `userPrivate/${uid}`;
  const privateRef = doc(db, 'userPrivate', uid);
  try {
    const payload: Record<string, unknown> = {
      uid,
      email: (user.email || '').slice(0, 120),
      twoFactorEnabled: Boolean(params.twoFactorEnabled),
      privateAccount: Boolean(params.privateAccount),
      updatedAt: serverTimestamp(),
    };
    if (params.phone) payload.phone = params.phone.slice(0, 32);
    await setDoc(privateRef, payload, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}
