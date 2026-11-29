import { initializeApp } from 'firebase/app';
import {
  applyActionCode,
  browserLocalPersistence,
  browserSessionPersistence,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  verifyPasswordResetCode,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, Timestamp } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

function resolveAuthContinueUrl(publicAppUrl?: string): string | null {
  if (typeof window === 'undefined') return null;
  if (window.location.hostname.startsWith('ais-dev-')) {
    return null;
  }
  const raw = (publicAppUrl || window.location.origin).trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function hasPasswordProvider(user: User | null): boolean {
  return Boolean(user?.providerData?.some((p) => p.providerId === 'password'));
}

export function hasGoogleProvider(user: User | null): boolean {
  return Boolean(user?.providerData?.some((p) => p.providerId === 'google.com'));
}

export async function applyAuthPersistence(rememberMe: boolean): Promise<void> {
  await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
}

export async function sendVerificationEmail(
  user: User,
  publicAppUrl?: string
): Promise<void> {
  const continueUrl = resolveAuthContinueUrl(publicAppUrl);
  if (!continueUrl) {
    await sendEmailVerification(user);
    return;
  }
  try {
    await sendEmailVerification(user, {
      url: continueUrl,
      handleCodeInApp: false,
    });
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri') {
      await sendEmailVerification(user);
      return;
    }
    throw err;
  }
}

export async function signInWithEmail(
  email: string,
  password: string,
  rememberMe = true
): Promise<UserCredential> {
  await applyAuthPersistence(rememberMe);
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName?: string,
  rememberMe = true,
  publicAppUrl?: string
): Promise<UserCredential> {
  await applyAuthPersistence(rememberMe);
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = displayName?.trim().slice(0, 120);
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {
      // Non-fatal if profile displayName update fails transiently
    });
  }
  await sendVerificationEmail(cred.user, publicAppUrl);
  return cred;
}

export async function signInWithGoogle(rememberMe = true): Promise<UserCredential> {
  await applyAuthPersistence(rememberMe);
  return signInWithPopup(auth, googleProvider);
}

export async function requestPasswordReset(
  email: string,
  publicAppUrl?: string
): Promise<void> {
  const trimmedEmail = email.trim();
  const continueUrl = resolveAuthContinueUrl(publicAppUrl);
  if (!continueUrl) {
    await sendPasswordResetEmail(auth, trimmedEmail);
    return;
  }
  try {
    await sendPasswordResetEmail(auth, trimmedEmail, {
      url: continueUrl,
      handleCodeInApp: false,
    });
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'auth/unauthorized-continue-uri' || code === 'auth/invalid-continue-uri') {
      await sendPasswordResetEmail(auth, trimmedEmail);
      return;
    }
    throw err;
  }
}

export async function verifyResetCode(oobCode: string): Promise<string> {
  return verifyPasswordResetCode(auth, oobCode);
}

export async function confirmResetPassword(
  oobCode: string,
  newPassword: string
): Promise<void> {
  await confirmPasswordReset(auth, oobCode, newPassword);
}

export async function verifyEmailWithCode(oobCode: string): Promise<void> {
  await applyActionCode(auth, oobCode);
  if (auth.currentUser) {
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
  }
}

export async function linkEmailPasswordToCurrentUser(password: string): Promise<User> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || !user.email) {
    throw new Error('Sign in with your verified account before linking a password.');
  }
  if (!user.emailVerified) {
    throw new Error('Verify your email address before linking a password.');
  }
  if (hasPasswordProvider(user)) {
    throw new Error('Email and password sign-in is already linked to this account.');
  }
  const credential = EmailAuthProvider.credential(user.email, password);
  const res = await linkWithCredential(user, credential);
  await reload(res.user);
  return res.user;
}

export async function reauthenticateWithGoogleForCurrentUser(): Promise<UserCredential> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    throw new Error('Sign in with your Google account first.');
  }
  return reauthenticateWithPopup(user, googleProvider);
}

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

export function reportClientDiagnostic(details: {
  operationType?: string;
  path?: string | null;
  errorMessage: string;
  context?: string;
}): void {
  const currentUser = auth.currentUser;
  if (!currentUser) return;
  void currentUser
    .getIdToken()
    .then((token) =>
      fetch('/api/diagnostics/client-error', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          operationType: details.operationType ?? 'unknown',
          path: details.path ?? null,
          errorMessage: details.errorMessage.slice(0, 600),
          context: details.context?.slice(0, 300),
        }),
      })
    )
    .catch(() => {
      // Never block user flow if diagnostic logging fails
    });
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: rawMessage,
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
  console.error('Firestore Error:', JSON.stringify(errInfo));
  reportClientDiagnostic({
    operationType,
    path,
    errorMessage: rawMessage,
    context: 'firestore_operation',
  });
  throw new Error(JSON.stringify(errInfo));
}

export function getFriendlyErrorMessage(
  error: unknown,
  fallback = 'Something went wrong while completing your request. Please try again.'
): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  let innerError = trimmed;
  let opType: string | undefined;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown; operationType?: unknown };
      if (typeof parsed.error === 'string') {
        innerError = parsed.error;
      }
      if (typeof parsed.operationType === 'string') {
        opType = parsed.operationType;
      }
    } catch {
      return fallback;
    }
  }

  const lower = innerError.toLowerCase();

  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied') ||
    lower.includes('permission_denied')
  ) {
    if (opType === 'delete') {
      return 'You do not have permission to remove this record.';
    }
    if (opType === 'get' || opType === 'list') {
      return 'Unable to load property records with your current permissions. Please verify your property access or sign in again.';
    }
    return 'Unable to save changes because your account lacks permission for this action. Please contact your Hotel Administrator or try signing in again.';
  }

  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'Database usage capacity has been temporarily reached. Please try again later or contact your administrator.';
  }

  if (
    lower.includes('offline') ||
    lower.includes('network') ||
    lower.includes('unavailable') ||
    lower.includes('failed to fetch') ||
    lower.includes('client is offline')
  ) {
    return 'Connection to the server was interrupted. Please check your internet connection and try again.';
  }

  if (lower.includes('auth/popup-closed-by-user') || lower.includes('auth/cancelled-popup-request')) {
    return 'Google sign-in was canceled before finishing. Try again or sign in with your email and password.';
  }
  if (lower.includes('auth/popup-blocked')) {
    return 'Your browser blocked the Google sign-in window. Allow pop-ups for this site or sign in with your email and password.';
  }
  if (lower.includes('auth/network-request-failed')) {
    return 'Network connection failed during authentication. Please check your connection and try again.';
  }
  if (
    lower.includes('auth/invalid-credential') ||
    lower.includes('auth/wrong-password') ||
    lower.includes('auth/user-not-found')
  ) {
    return 'Incorrect email address or password. If you previously signed in only with Google, use Continue with Google once and add a password in Settings.';
  }
  if (lower.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (lower.includes('auth/email-already-in-use')) {
    return 'An account already exists with this email address. Sign in instead or use Forgot Password.';
  }
  if (lower.includes('auth/weak-password')) {
    return 'Please choose a stronger password (at least 6 characters).';
  }
  if (lower.includes('auth/operation-not-allowed')) {
    return 'Email/password sign-in is not enabled yet in Firebase Console (Authentication → Sign-in method).';
  }
  if (lower.includes('auth/too-many-requests')) {
    return 'Too many attempts in a short time. Please wait a few minutes and try again.';
  }
  if (lower.includes('auth/expired-action-code')) {
    return 'This verification or password reset link has expired. Please request a new one.';
  }
  if (lower.includes('auth/invalid-action-code')) {
    return 'This link is invalid, has already been used, or was replaced by a newer email.';
  }
  if (lower.includes('auth/requires-recent-login')) {
    return 'For your security, please re-verify your Google session before linking a password.';
  }
  if (lower.includes('auth/provider-already-linked') || lower.includes('auth/credential-already-in-use')) {
    return 'Email and password sign-in is already linked to this account.';
  }
  if (lower.includes('auth/user-disabled')) {
    return 'This account has been disabled. Contact your Hotel Administrator.';
  }
  if (lower.includes('auth/') || lower.includes('unauthenticated')) {
    return 'Your sign-in session needs attention. Please sign out and sign back in.';
  }

  // Never leak raw Firebase/Firestore/JSON/technical strings to end users
  if (
    trimmed.startsWith('{') ||
    lower.includes('firebase') ||
    lower.includes('firestore') ||
    lower.includes('econnrefused') ||
    lower.includes('typeerror:') ||
    lower.includes('syntaxerror:')
  ) {
    return fallback;
  }

  return trimmed;
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Firestore connection check: client appears offline or misconfigured.');
    }
  }
}

export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (value instanceof Timestamp) return value.toDate();
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export function formatShortDateTime(value: unknown): string {
  const date = toDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(): string {
  return todayDateKey().slice(0, 7);
}

export function addDaysDateKey(dateKey: string, days: number): string {
  const base = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    return todayDateKey();
  }
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}
