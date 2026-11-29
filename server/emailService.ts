import crypto from 'node:crypto';

export type RenTrackEmailCategory =
  | 'employee.invitation'
  | 'package.arrival'
  | 'package.pickup_reminder'
  | 'lost_found.recovery'
  | 'admin.alert'
  | 'employee.onboarding';

export type InviteDeliveryStatus = 'sent' | 'failed' | 'auth_required';

export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';

export interface EmailMessagePayload {
  category: RenTrackEmailCategory;
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}

export interface EmailDeliveryResult {
  delivered: boolean;
  status: InviteDeliveryStatus;
  provider: 'gmail_api';
  senderEmail?: string;
  messageId?: string;
  error?: string;
  httpStatus?: number;
  attemptAt: string;
}

export interface EmployeeInvitationEmailInput {
  toEmail: string;
  recipientDisplayName?: string;
  hotelId: string;
  hotelName: string;
  department: string;
  role: 'hotel_admin' | 'manager' | 'associate';
  inviterName?: string;
  inviteId: string;
  expiresAtIso?: string;
  publicAppUrl?: string;
}

export interface CallerTokenVerificationSuccess {
  ok: true;
  email: string;
  scopes: string[];
}

export interface CallerTokenVerificationFailure {
  ok: false;
  status: 'failed' | 'auth_required';
  httpStatus: 401 | 403 | 502;
  error: string;
}

export type CallerTokenVerification =
  | CallerTokenVerificationSuccess
  | CallerTokenVerificationFailure;

const DEFAULT_PUBLISHED_APP_URL =
  'https://ais-pre-ritwrfpcuz7h3alahlsqct-38458688282.us-west2.run.app';
const EMAIL_SUBJECT_INVITE = "You're invited to join your hotel team on RenTrack";
const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatRoleLabel(role: 'hotel_admin' | 'manager' | 'associate'): string {
  switch (role) {
    case 'hotel_admin':
      return 'Hotel Administrator';
    case 'manager':
      return 'Manager';
    default:
      return 'Associate';
  }
}

export function resolvePublishedAppUrl(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [env.RENTRACK_PUBLIC_APP_URL, env.APP_URL];
  for (const raw of candidates) {
    if (!raw) continue;
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed || trimmed === 'MY_APP_URL') continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      // Never emit the AI Studio dev preview host in invitation emails
      if (parsed.hostname.startsWith('ais-dev-')) {
        parsed.hostname = parsed.hostname.replace(/^ais-dev-/, 'ais-pre-');
      }
      return parsed.toString().replace(/\/+$/, '');
    } catch {
      continue;
    }
  }
  return DEFAULT_PUBLISHED_APP_URL;
}

export function buildInvitationJoinUrl(
  hotelId: string,
  inviteId: string,
  baseUrl?: string
): string {
  if (!VALID_ID_RE.test(hotelId) || !VALID_ID_RE.test(inviteId)) {
    throw new Error('Invalid hotel or invitation identifier.');
  }
  const root = (baseUrl || resolvePublishedAppUrl()).replace(/\/+$/, '');
  return `${root}/?invite=${encodeURIComponent(inviteId)}&hotel=${encodeURIComponent(hotelId)}`;
}

function encodeHeaderUtf8(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (/^[\x20-\x7e]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, 'utf-8').toString('base64')}?=`;
}

function toBase64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function buildMimeMessage(params: {
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): string {
  const cleanFromEmail = sanitizeHeaderValue(params.fromEmail);
  const cleanFromName = sanitizeHeaderValue(params.fromName || 'RenTrack by Team AIN').replace(/["<>]/g, '');
  const cleanToEmail = sanitizeHeaderValue(params.toEmail);
  if (!VALID_EMAIL_RE.test(cleanToEmail)) {
    throw new Error('Invalid recipient email address.');
  }
  if (!VALID_EMAIL_RE.test(cleanFromEmail)) {
    throw new Error('Invalid sender email address.');
  }

  const boundary = `rentrack_${crypto.randomBytes(12).toString('hex')}`;
  const fromHeader = cleanFromName ? `"${cleanFromName}" <${cleanFromEmail}>` : cleanFromEmail;
  const headers = [
    `From: ${fromHeader}`,
    `To: ${cleanToEmail}`,
    `Subject: ${encodeHeaderUtf8(params.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];

  const textPart = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.textBody, 'utf-8').toString('base64'),
  ].join('\r\n');

  const htmlPart = [
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.htmlBody, 'utf-8').toString('base64'),
  ].join('\r\n');

  return `${headers.join('\r\n')}\r\n\r\n${textPart}\r\n${htmlPart}\r\n--${boundary}--`;
}

export function buildEmployeeInvitationEmail(
  input: EmployeeInvitationEmailInput
): { message: EmailMessagePayload; inviteUrl: string } {
  const cleanEmail = sanitizeHeaderValue(input.toEmail).toLowerCase();
  if (!VALID_EMAIL_RE.test(cleanEmail)) {
    throw new Error('Valid employee email address is required.');
  }

  const inviteUrl = buildInvitationJoinUrl(input.hotelId, input.inviteId, input.publicAppUrl);
  const hotelName = sanitizeHeaderValue(input.hotelName || 'Your Hotel Property').slice(0, 140);
  const department = sanitizeHeaderValue(input.department || 'Front Desk').slice(0, 80);
  const roleLabel = formatRoleLabel(input.role);
  const inviterName = sanitizeHeaderValue(input.inviterName || '').slice(0, 120);
  const recipientName = sanitizeHeaderValue(input.recipientDisplayName || '').slice(0, 120);

  let expiryText = 'This invitation expires in 7 days.';
  if (input.expiresAtIso) {
    const dt = new Date(input.expiresAtIso);
    if (!Number.isNaN(dt.getTime())) {
      expiryText = `This invitation expires on ${dt.toUTCString().replace(' GMT', ' UTC')}.`;
    }
  }

  const greetingLine = recipientName ? `Hello ${recipientName},` : 'Hello,';
  const invitedByLine = inviterName
    ? `${inviterName} has invited you to join ${hotelName} on RenTrack by Team AIN.`
    : `You have been invited to join ${hotelName} on RenTrack by Team AIN.`;

  const textBody = [
    'RenTrack by Team AIN — Capture. Track. Return.',
    '',
    greetingLine,
    '',
    invitedByLine,
    '',
    `Property: ${hotelName}`,
    `Assigned Department: ${department}`,
    `Assigned Role: ${roleLabel}`,
    ...(inviterName ? [`Invited By: ${inviterName}`] : []),
    `Invited Email Account: ${cleanEmail}`,
    '',
    'How to Join Your Team:',
    '1. Open RenTrack using the link below:',
    inviteUrl,
    `2. Sign in with your RenTrack Email & Password, select "Create Account" using ${cleanEmail} (and verify your email), or choose "Continue with Google" if your work email uses Google.`,
    `3. Review your pending invitation for ${hotelName} and click "Join Property".`,
    '',
    expiryText,
    'If you were not expecting this invitation, you may safely ignore this email.',
  ].join('\n');

  const safeHotel = escapeHtml(hotelName);
  const safeDept = escapeHtml(department);
  const safeRole = escapeHtml(roleLabel);
  const safeEmail = escapeHtml(cleanEmail);
  const safeUrl = escapeHtml(inviteUrl);
  const safeGreeting = escapeHtml(greetingLine);
  const safeInvitedByLine = escapeHtml(invitedByLine);
  const safeInviter = inviterName ? escapeHtml(inviterName) : '';
  const safeExpiry = escapeHtml(expiryText);

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(EMAIL_SUBJECT_INVITE)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F1F5F9;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td style="background-color:#0A192F;padding:28px 32px;border-bottom:4px solid #0D9488;">
              <div style="font-size:22px;font-weight:700;color:#FFFFFF;letter-spacing:-0.02em;">RenTrack</div>
              <div style="font-size:12px;color:#5EEAD4;margin-top:4px;font-weight:600;letter-spacing:0.04em;">by Team AIN &middot; Capture. Track. Return.</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 12px 0;font-size:15px;line-height:1.5;color:#334155;">${safeGreeting}</p>
              <h1 style="margin:0 0 16px 0;font-size:21px;line-height:1.3;font-weight:700;color:#0A192F;">Join your team at ${safeHotel}</h1>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#334155;">${safeInvitedByLine}</p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;margin-bottom:24px;">
                <tr>
                  <td style="padding:16px 20px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;line-height:1.6;">
                      <tr>
                        <td style="padding:4px 0;color:#64748B;width:165px;">Property</td>
                        <td style="padding:4px 0;color:#0A192F;font-weight:600;">${safeHotel}</td>
                      </tr>
                      <tr>
                        <td style="padding:4px 0;color:#64748B;">Assigned Department</td>
                        <td style="padding:4px 0;color:#0F172A;font-weight:600;">${safeDept}</td>
                      </tr>
                      <tr>
                        <td style="padding:4px 0;color:#64748B;">Assigned Role</td>
                        <td style="padding:4px 0;color:#0D9488;font-weight:700;">${safeRole}</td>
                      </tr>
                      ${
                        safeInviter
                          ? `<tr>
                        <td style="padding:4px 0;color:#64748B;">Invited By</td>
                        <td style="padding:4px 0;color:#0F172A;font-weight:600;">${safeInviter}</td>
                      </tr>`
                          : ''
                      }
                      <tr>
                        <td style="padding:4px 0;color:#64748B;">Invited Account</td>
                        <td style="padding:4px 0;color:#0F172A;font-family:monospace;font-size:13px;">${safeEmail}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px 0;">
                <tr>
                  <td style="background-color:#0D9488;border-radius:10px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;">Join Your Team</a>
                  </td>
                </tr>
              </table>

              <div style="background-color:#F0FDFA;border-left:4px solid #0D9488;padding:14px 16px;border-radius:6px;margin-bottom:20px;">
                <div style="font-size:13px;font-weight:700;color:#0A192F;margin-bottom:4px;">Sign-in instructions</div>
                <div style="font-size:13px;line-height:1.5;color:#1E293B;">
                  Open the link above and sign in with your email and password, create a new RenTrack account using your exact invited work email (<strong>${safeEmail}</strong>) and verify it, or use Continue with Google. Once signed in, confirm your property invitation to join with your assigned role and department.
                </div>
              </div>

              <p style="margin:0 0 8px 0;font-size:12px;color:#64748B;">
                Button not working? Copy and open the published RenTrack link in your browser:
              </p>
              <p style="margin:0 0 20px 0;font-size:12px;word-break:break-all;">
                <a href="${safeUrl}" style="color:#0D9488;text-decoration:underline;">${safeUrl}</a>
              </p>

              <p style="margin:0;font-size:12px;color:#64748B;border-top:1px solid #E2E8F0;padding-top:16px;">
                ${safeExpiry} If you did not expect this invitation, you can safely disregard this email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return {
    inviteUrl,
    message: {
      category: 'employee.invitation',
      to: cleanEmail,
      subject: EMAIL_SUBJECT_INVITE,
      textBody,
      htmlBody,
    },
  };
}

export function buildGmailComposeUrl(input: EmployeeInvitationEmailInput): string {
  const { message } = buildEmployeeInvitationEmail(input);
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: message.to,
    su: message.subject,
    body: message.textBody,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

/**
 * Verifies the caller-provided Google OAuth access token via tokeninfo,
 * guaranteeing ONLY `gmail.send` authorization, matching verified identity
 * (strictly blocking sender impersonation), and optional OAuth client audience binding.
 */
export async function verifyCallerGmailAccessToken(params: {
  gmailAccessToken: string;
  expectedEmail: string;
  allowedOAuthClientIds?: string[];
  fetchFn?: typeof fetch;
}): Promise<CallerTokenVerification> {
  const cleanToken = params.gmailAccessToken.trim();
  const normalizedExpected = params.expectedEmail.trim().toLowerCase();

  if (!cleanToken || cleanToken.length > 4096) {
    return {
      ok: false,
      status: 'auth_required',
      httpStatus: 401,
      error: 'Gmail sending authorization from your Google account is required.',
    };
  }
  if (!VALID_EMAIL_RE.test(normalizedExpected)) {
    return {
      ok: false,
      status: 'auth_required',
      httpStatus: 401,
      error: 'Verified administrator email is required before sending.',
    };
  }

  const fetchFn = params.fetchFn ?? fetch;

  let res: Response;
  try {
    res = await fetchFn('https://oauth2.googleapis.com/tokeninfo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ access_token: cleanToken }).toString(),
    });
  } catch {
    return {
      ok: false,
      status: 'failed',
      httpStatus: 502,
      error: 'Unable to verify Gmail authorization with Google right now.',
    };
  }

  if (!res.ok) {
    if (res.status >= 500) {
      return {
        ok: false,
        status: 'failed',
        httpStatus: 502,
        error: 'Google authorization verification service is temporarily unavailable.',
      };
    }
    return {
      ok: false,
      status: 'auth_required',
      httpStatus: 401,
      error: 'Gmail authorization expired or is invalid. Please authorize Gmail again.',
    };
  }

  const info = (await res.json().catch(() => ({}))) as {
    email?: unknown;
    email_verified?: unknown;
    scope?: unknown;
    aud?: unknown;
    azp?: unknown;
  };

  const tokenEmail = typeof info.email === 'string' ? info.email.trim().toLowerCase() : '';
  const emailVerified = info.email_verified === true || info.email_verified === 'true';

  if (!VALID_EMAIL_RE.test(tokenEmail) || !emailVerified) {
    return {
      ok: false,
      status: 'auth_required',
      httpStatus: 401,
      error: 'Gmail authorization token lacks a verified email identity.',
    };
  }

  if (tokenEmail !== normalizedExpected) {
    return {
      ok: false,
      status: 'failed',
      httpStatus: 403,
      error:
        'Gmail sender mismatch: invitations must be sent from your own signed-in administrator Google account.',
    };
  }

  const scopes =
    typeof info.scope === 'string' ? info.scope.split(/\s+/).filter(Boolean) : [];
  if (!scopes.includes(GMAIL_SEND_SCOPE)) {
    return {
      ok: false,
      status: 'auth_required',
      httpStatus: 403,
      error:
        'Gmail send permission (gmail.send) was not granted on this authorization token.',
    };
  }

  const allowList = (params.allowedOAuthClientIds ?? []).filter(Boolean);
  if (allowList.length > 0) {
    const tokenClient =
      typeof info.azp === 'string' && info.azp.trim()
        ? info.azp.trim()
        : typeof info.aud === 'string' && info.aud.trim()
          ? info.aud.trim()
          : '';
    if (tokenClient && !allowList.includes(tokenClient)) {
      return {
        ok: false,
        status: 'failed',
        httpStatus: 403,
        error: 'Gmail authorization token was not issued for this RenTrack application.',
      };
    }
  }

  return {
    ok: true,
    email: tokenEmail,
    scopes,
  };
}

/**
 * Shared Google-native Gmail API email transport using the authenticated user's
 * own short-lived OAuth access token (`gmail.send` scope).
 * Sender is always dynamically bound to the verified tokeninfo email (zero impersonation).
 */
export async function sendEmailWithCallerGmailToken(
  message: EmailMessagePayload,
  options: {
    gmailAccessToken: string;
    expectedSenderEmail: string;
    senderName?: string;
    allowedOAuthClientIds?: string[];
    fetchFn?: typeof fetch;
  }
): Promise<EmailDeliveryResult> {
  const attemptAt = new Date().toISOString();
  const fetchFn = options.fetchFn ?? fetch;

  const verified = await verifyCallerGmailAccessToken({
    gmailAccessToken: options.gmailAccessToken,
    expectedEmail: options.expectedSenderEmail,
    allowedOAuthClientIds: options.allowedOAuthClientIds,
    fetchFn,
  });

  if (!verified.ok) {
    return {
      delivered: false,
      status: verified.status,
      provider: 'gmail_api',
      error: verified.error,
      httpStatus: verified.httpStatus,
      attemptAt,
    };
  }

  try {
    const mimeRaw = buildMimeMessage({
      fromEmail: verified.email,
      fromName: options.senderName || verified.email,
      toEmail: message.to,
      subject: message.subject,
      textBody: message.textBody,
      htmlBody: message.htmlBody,
    });

    const sendRes = await fetchFn('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.gmailAccessToken.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        raw: toBase64Url(mimeRaw),
      }),
    });

    if (!sendRes.ok) {
      let detail = `HTTP ${sendRes.status}`;
      try {
        const errPayload = (await sendRes.json()) as { error?: { message?: unknown } };
        if (typeof errPayload?.error?.message === 'string' && errPayload.error.message.trim()) {
          detail = errPayload.error.message.trim().slice(0, 200);
        }
      } catch {
        // Ignore parse failures
      }
      const isAuthFailure = sendRes.status === 401;
      return {
        delivered: false,
        status: isAuthFailure ? 'auth_required' : 'failed',
        provider: 'gmail_api',
        senderEmail: verified.email,
        httpStatus: isAuthFailure ? 401 : 502,
        error: isAuthFailure
          ? 'Gmail authorization expired or was revoked. Please re-authorize Gmail and retry.'
          : `Gmail API rejected delivery: ${detail}`.slice(0, 400),
        attemptAt,
      };
    }

    const okJson = (await sendRes.json()) as { id?: unknown };
    if (typeof okJson.id !== 'string' || !okJson.id.trim()) {
      return {
        delivered: false,
        status: 'failed',
        provider: 'gmail_api',
        senderEmail: verified.email,
        httpStatus: 502,
        error: 'Gmail API did not return a confirmed message ID.',
        attemptAt,
      };
    }

    return {
      delivered: true,
      status: 'sent',
      provider: 'gmail_api',
      senderEmail: verified.email,
      messageId: okJson.id.slice(0, 200),
      httpStatus: 200,
      attemptAt,
    };
  } catch (err) {
    const safeMsg = err instanceof Error ? err.message : 'Unexpected Gmail API error.';
    return {
      delivered: false,
      status: 'failed',
      provider: 'gmail_api',
      senderEmail: verified.email,
      httpStatus: 502,
      error: safeMsg.slice(0, 400),
      attemptAt,
    };
  }
}

export async function sendEmployeeInvitationEmail(
  input: EmployeeInvitationEmailInput,
  options: {
    gmailAccessToken: string;
    expectedSenderEmail: string;
    senderName?: string;
    allowedOAuthClientIds?: string[];
    fetchFn?: typeof fetch;
  }
): Promise<EmailDeliveryResult & { inviteUrl: string }> {
  const { message, inviteUrl } = buildEmployeeInvitationEmail(input);
  const delivery = await sendEmailWithCallerGmailToken(message, options);
  return {
    ...delivery,
    inviteUrl,
  };
}
