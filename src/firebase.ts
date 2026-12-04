import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  onSnapshot,
  query,
  where,
  orderBy,
  serverTimestamp,
  Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

// Validation constants synchronized with firebase-blueprint.json
const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const VALID_THEMES = ['light', 'dark'] as const;
const VALID_LANGS = ['English', 'Hinglish', 'Hindi'] as const;
const VALID_PAGE_SIZES = ['A4', 'Letter'] as const;
const VALID_ORIENTATIONS = ['portrait', 'landscape'] as const;
const VALID_FONTS = ['Helvetica', 'Times-Roman', 'Courier'] as const;
const VALID_ROTATIONS = [0, 90, 180, 270] as const;

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned && ID_REGEX.test(cleaned) ? cleaned : 'doc_' + Date.now();
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val : String(val ?? fallback);
  return s.slice(0, maxLen);
}

export interface SyncedPage {
  type: 'text' | 'image';
  title: string;
  text: string;
  header: string;
  watermark: string;
  rotation: 0 | 90 | 180 | 270;
}

export interface SyncedPdfPayload {
  id: string;
  name: string;
  date: string;
  sizeBytes: number;
  displaySize: string;
  pageSize?: string;
  orientation?: string;
  font?: string;
  fontSize?: number;
  lockPin?: string | null;
  pages?: Array<Record<string, unknown>>;
}

function sanitizePages(pages: Array<Record<string, unknown>> | undefined): SyncedPage[] {
  const list = Array.isArray(pages) && pages.length ? pages.slice(0, 50) : [{ type: 'text', text: '' }];
  return list.map((p, idx) => {
    const type = p?.type === 'image' ? 'image' : 'text';
    const rawRot = Number(p?.rotation || 0);
    const rot = (VALID_ROTATIONS.includes(rawRot as 0 | 90 | 180 | 270) ? rawRot : 0) as 0 | 90 | 180 | 270;
    return {
      type,
      title: clampStr(p?.title || (type === 'image' ? `Image Page ${idx + 1}` : ''), 300),
      text: clampStr(
        type === 'image' && !p?.text ? 'Scanned / Photo Page (stored locally)' : p?.text || '',
        20000
      ),
      header: clampStr(p?.header || '', 200),
      watermark: clampStr(p?.watermark || '', 100),
      rotation: rot,
    };
  });
}

export interface ProfilePrefs {
  displayName?: string;
  email?: string;
  theme?: 'light' | 'dark';
  language?: 'English' | 'Hinglish' | 'Hindi';
  notifications?: boolean;
}

async function ensureUserDoc(user: User, prefs: ProfilePrefs = {}) {
  const uid = sanitizeId(user.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    const theme = VALID_THEMES.includes(prefs.theme as 'light' | 'dark') ? prefs.theme! : 'light';
    const language = VALID_LANGS.includes(prefs.language as 'English' | 'Hinglish' | 'Hindi')
      ? prefs.language!
      : 'English';
    const notifications = typeof prefs.notifications === 'boolean' ? prefs.notifications : true;
    const displayName = clampStr(prefs.displayName || user.displayName || 'PDF Maker User', 100) || 'PDF Maker User';
    const email = clampStr(prefs.email || user.email || 'user@example.com', 160) || 'user@example.com';

    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName,
        email,
        theme,
        language,
        notifications,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return snap.exists() ? snap.data() : { uid, displayName, email, theme, language, notifications };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(prefs: ProfilePrefs) {
  const user = auth.currentUser;
  if (!user) return;
  const uid = sanitizeId(user.uid);
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    await ensureUserDoc(user, prefs);
    const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (prefs.displayName !== undefined) {
      patch.displayName = clampStr(prefs.displayName.trim() || user.displayName || 'User', 100);
    }
    if (prefs.email !== undefined) {
      patch.email = clampStr(prefs.email.trim() || user.email || 'user@example.com', 160);
    }
    if (prefs.theme !== undefined && VALID_THEMES.includes(prefs.theme)) {
      patch.theme = prefs.theme;
    }
    if (prefs.language !== undefined && VALID_LANGS.includes(prefs.language)) {
      patch.language = prefs.language;
    }
    if (typeof prefs.notifications === 'boolean') {
      patch.notifications = prefs.notifications;
    }
    await updateDoc(ref, patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function savePdfToCloud(pdf: SyncedPdfPayload) {
  const user = auth.currentUser;
  if (!user) return;
  const uid = sanitizeId(user.uid);
  const pdfId = sanitizeId(pdf.id);
  const path = `users/${uid}/pdfs/${pdfId}`;
  try {
    await ensureUserDoc(user);
    const ref = doc(db, 'users', uid, 'pdfs', pdfId);
    const existing = await getDoc(ref);
    const pageSize = VALID_PAGE_SIZES.includes(pdf.pageSize as 'A4' | 'Letter') ? pdf.pageSize! : 'A4';
    const orientation = VALID_ORIENTATIONS.includes(pdf.orientation as 'portrait' | 'landscape')
      ? pdf.orientation!
      : 'portrait';
    const font = VALID_FONTS.includes(pdf.font as 'Helvetica' | 'Times-Roman' | 'Courier')
      ? pdf.font!
      : 'Helvetica';
    const fontSize = Math.min(36, Math.max(8, Math.round(Number(pdf.fontSize) || 12)));
    const sizeBytes = Math.min(52428800, Math.max(0, Math.round(Number(pdf.sizeBytes) || 0)));
    const pages = sanitizePages(pdf.pages);
    const lockPin = clampStr(pdf.lockPin || '', 64);
    const displaySize = clampStr(pdf.displaySize || '1 KB', 32) || '1 KB';
    const date = clampStr(pdf.date || 'Today', 40) || 'Today';
    const name = clampStr(pdf.name || 'Document.pdf', 160) || 'Document.pdf';

    if (!existing.exists()) {
      await setDoc(ref, {
        id: pdfId,
        ownerId: uid,
        name,
        date,
        sizeBytes,
        displaySize,
        pageSize,
        orientation,
        font,
        fontSize,
        lockPin,
        pages,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        pages,
        date,
        sizeBytes,
        displaySize,
        lockPin,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function renamePdfInCloud(pdfIdRaw: string, newNameRaw: string) {
  const user = auth.currentUser;
  if (!user) return;
  const uid = sanitizeId(user.uid);
  const pdfId = sanitizeId(pdfIdRaw);
  const path = `users/${uid}/pdfs/${pdfId}`;
  try {
    const ref = doc(db, 'users', uid, 'pdfs', pdfId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      name: clampStr(newNameRaw.trim() || 'Document.pdf', 160),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deletePdfFromCloud(pdfIdRaw: string) {
  const user = auth.currentUser;
  if (!user) return;
  const uid = sanitizeId(user.uid);
  const pdfId = sanitizeId(pdfIdRaw);
  const path = `users/${uid}/pdfs/${pdfId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'pdfs', pdfId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface FirebaseBridgeAPI {
  isReady: boolean;
  getCurrentUser: () => { uid: string; name: string; email: string } | null;
  signInWithGoogle: () => Promise<{ uid: string; name: string; email: string }>;
  signOutUser: () => Promise<void>;
  subscribeAuth: (
    cb: (user: { uid: string; name: string; email: string } | null, profile?: Record<string, unknown> | null) => void
  ) => Unsubscribe;
  subscribePdfs: (cb: (docs: Array<Record<string, unknown>>) => void, onError?: (err: Error) => void) => Unsubscribe;
  updateUserProfile: (prefs: ProfilePrefs) => Promise<void>;
  savePdfToCloud: (pdf: SyncedPdfPayload) => Promise<void>;
  renamePdfInCloud: (pdfId: string, newName: string) => Promise<void>;
  deletePdfFromCloud: (pdfId: string) => Promise<void>;
}

declare global {
  interface Window {
    FirebaseBridge?: FirebaseBridgeAPI;
    onFirebaseBridgeReady?: (bridge: FirebaseBridgeAPI) => void;
  }
}

let activePdfUnsub: Unsubscribe | null = null;

export const FirebaseBridge: FirebaseBridgeAPI = {
  isReady: true,

  getCurrentUser() {
    const u = auth.currentUser;
    if (!u) return null;
    return {
      uid: u.uid,
      name: u.displayName || 'PDF Maker User',
      email: u.email || '',
    };
  },

  async signInWithGoogle() {
    const cred = await signInWithPopup(auth, googleProvider);
    const u = cred.user;
    await ensureUserDoc(u);
    return {
      uid: u.uid,
      name: u.displayName || 'PDF Maker User',
      email: u.email || '',
    };
  },

  async signOutUser() {
    if (activePdfUnsub) {
      activePdfUnsub();
      activePdfUnsub = null;
    }
    await signOut(auth);
  },

  subscribeAuth(cb) {
    return onAuthStateChanged(auth, async (u) => {
      if (!u) {
        if (activePdfUnsub) {
          activePdfUnsub();
          activePdfUnsub = null;
        }
        cb(null, null);
        return;
      }
      let profile: Record<string, unknown> | null = null;
      try {
        profile = (await ensureUserDoc(u)) || null;
      } catch {
        profile = null;
      }
      cb(
        {
          uid: u.uid,
          name: u.displayName || 'PDF Maker User',
          email: u.email || '',
        },
        profile
      );
    });
  },

  subscribePdfs(cb, onError) {
    if (activePdfUnsub) {
      activePdfUnsub();
      activePdfUnsub = null;
    }
    const u = auth.currentUser;
    if (!u) return () => {};
    const uid = sanitizeId(u.uid);
    const colPath = `users/${uid}/pdfs`;
    const q = query(
      collection(db, 'users', uid, 'pdfs'),
      where('ownerId', '==', uid)
    );
    activePdfUnsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs
          .map((d) => {
            const data = d.data();
            const ts = data.updatedAt && typeof data.updatedAt.toMillis === 'function' ? data.updatedAt.toMillis() : Date.now();
            return {
              ...data,
              createdAt: ts,
            };
          })
          .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        cb(items);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, colPath);
        } catch (wrapped) {
          if (onError && wrapped instanceof Error) onError(wrapped);
        }
      }
    );
    return activePdfUnsub;
  },

  updateUserProfile,
  savePdfToCloud,
  renamePdfInCloud,
  deletePdfFromCloud,
};

window.FirebaseBridge = FirebaseBridge;
if (typeof window.onFirebaseBridgeReady === 'function') {
  window.onFirebaseBridgeReady(FirebaseBridge);
}
