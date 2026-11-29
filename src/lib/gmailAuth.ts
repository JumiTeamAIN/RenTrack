import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth } from 'firebase/auth';
import gmailOAuthConfig from '../../gmail-oauth-config.json';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

const GMAIL_APP_NAME = 'rentrack-gmail-oauth';
const TOKEN_TTL_MS = 50 * 60 * 1000; // Refresh proactively before 60-min OAuth expiry

let gmailApp: FirebaseApp | null = null;
let gmailAuth: Auth | null = null;

// Strictly in-memory OAuth access token cache (never persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedAuthorizedEmail: string | null = null;
let cachedTokenExpiresAtMs = 0;

export type GmailAuthorizationResult =
  | { status: 'authorized'; accessToken: string; senderEmail: string }
  | { status: 'declined'; message: string }
  | { status: 'mismatch'; message: string }
  | { status: 'unavailable'; message: string };

export function isGmailOAuthConfigured(): boolean {
  const cfg = gmailOAuthConfig as {
    projectId?: string;
    apiKey?: string;
    authDomain?: string;
  };
  return Boolean(
    cfg &&
      typeof cfg.projectId === 'string' &&
      cfg.projectId.trim().length > 0 &&
      cfg.projectId !== 'remixed-project-id' &&
      typeof cfg.apiKey === 'string' &&
      cfg.apiKey.trim().length > 0 &&
      typeof cfg.authDomain === 'string' &&
      cfg.authDomain.trim().length > 0
  );
}

function getGmailAuthInstance(): Auth {
  if (!gmailAuth) {
    const existing = getApps().find((a) => a.name === GMAIL_APP_NAME);
    gmailApp = existing ?? initializeApp(gmailOAuthConfig, GMAIL_APP_NAME);
    gmailAuth = getAuth(gmailApp);
  }
  return gmailAuth;
}

export function clearCachedGmailAccessToken(): void {
  cachedAccessToken = null;
  cachedAuthorizedEmail = null;
  cachedTokenExpiresAtMs = 0;
}

export function getCachedGmailAccessToken(expectedAdminEmail?: string): string | null {
  if (!cachedAccessToken || Date.now() >= cachedTokenExpiresAtMs) {
    clearCachedGmailAccessToken();
    return null;
  }
  if (expectedAdminEmail) {
    const normalizedExpected = expectedAdminEmail.trim().toLowerCase();
    if (!cachedAuthorizedEmail || cachedAuthorizedEmail !== normalizedExpected) {
      return null;
    }
  }
  return cachedAccessToken;
}

export function hasCachedGmailAuthorization(expectedAdminEmail?: string): boolean {
  return Boolean(getCachedGmailAccessToken(expectedAdminEmail));
}

/**
 * Requests on-demand Google OAuth authorization with ONLY the `gmail.send` scope
 * for the currently signed-in Hotel Administrator's Google account.
 * Must be invoked directly from a user click handler so pop-ups are not blocked.
 */
export async function requestGmailSendAuthorization(
  expectedAdminEmail: string
): Promise<GmailAuthorizationResult> {
  const normalizedExpected = expectedAdminEmail.trim().toLowerCase();
  if (!normalizedExpected) {
    return {
      status: 'unavailable',
      message: 'Your administrator email address could not be verified. Please sign in again.',
    };
  }

  const cached = getCachedGmailAccessToken(normalizedExpected);
  if (cached) {
    return {
      status: 'authorized',
      accessToken: cached,
      senderEmail: normalizedExpected,
    };
  }

  if (!isGmailOAuthConfigured()) {
    return {
      status: 'unavailable',
      message:
        'Direct Gmail sending is not enabled in this workspace configuration. Use "Open in Gmail" or "Copy Invitation Link" below.',
    };
  }

  const secondaryAuth = getGmailAuthInstance();
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SEND_SCOPE);
  provider.setCustomParameters({
    prompt: 'consent',
    login_hint: normalizedExpected,
  });

  try {
    const result = await signInWithPopup(secondaryAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken?.trim() ?? '';
    const authorizedEmail = (result.user.email ?? '').trim().toLowerCase();

    if (!authorizedEmail || authorizedEmail !== normalizedExpected) {
      clearCachedGmailAccessToken();
      return {
        status: 'mismatch',
        message: `Please authorize with your signed-in administrator account (${normalizedExpected}) rather than ${
          result.user.email || 'a different account'
        }.`,
      };
    }

    if (!accessToken) {
      clearCachedGmailAccessToken();
      return {
        status: 'declined',
        message:
          'Gmail send permission was not granted. You can still send via "Open in Gmail" or share the invitation link.',
      };
    }

    cachedAccessToken = accessToken;
    cachedAuthorizedEmail = authorizedEmail;
    cachedTokenExpiresAtMs = Date.now() + TOKEN_TTL_MS;

    return {
      status: 'authorized',
      accessToken,
      senderEmail: authorizedEmail,
    };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const msg = err instanceof Error ? err.message.toLowerCase() : '';

    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      msg.includes('access_denied')
    ) {
      return {
        status: 'declined',
        message:
          'Gmail authorization was canceled or declined. Use "Open in Gmail" or "Copy Invitation Link" to share the invite.',
      };
    }

    if (code === 'auth/popup-blocked') {
      return {
        status: 'unavailable',
        message:
          'Your browser blocked the Google authorization window. Allow pop-ups for this site or use "Open in Gmail" below.',
      };
    }

    return {
      status: 'unavailable',
      message:
        'Gmail authorization could not be completed right now. Use "Open in Gmail" or "Copy Invitation Link" instead.',
    };
  } finally {
    // Keep the secondary OAuth app stateless so it never interferes with primary Firebase Auth
    void signOut(secondaryAuth).catch(() => {
      // Ignore cleanup errors
    });
  }
}
