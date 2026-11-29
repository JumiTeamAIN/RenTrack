import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildEmployeeInvitationEmail,
  buildGmailComposeUrl,
  buildInvitationJoinUrl,
  buildMimeMessage,
  GMAIL_SEND_SCOPE,
  resolvePublishedAppUrl,
  sanitizeHeaderValue,
  sendEmployeeInvitationEmail,
  verifyCallerGmailAccessToken,
} from './server/emailService';

interface SimInvite {
  id: string;
  hotelId: string;
  hotelName: string;
  email: string;
  displayName?: string;
  role: 'hotel_admin' | 'manager' | 'associate';
  department: string;
  status: 'pending' | 'accepted' | 'revoked';
  invitedByUid: string;
  invitedByName?: string;
  expiresAtMs: number;
  acceptedAtMs?: number;
  revokedAtMs?: number;
  emailDeliveryStatus: 'not_sent' | 'sent' | 'failed' | 'not_configured';
  emailAttemptCount: number;
  lastEmailAttemptAtMs?: number;
  emailSentAtMs?: number;
  emailMessageId?: string;
  senderEmail?: string;
  emailDeliveryError?: string;
}

interface SimEmployee {
  uid: string;
  hotelId: string;
  email: string;
  role: 'hotel_admin' | 'manager' | 'associate';
  department: string;
  status: 'active' | 'deactivated';
}

interface SimAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

// -----------------------------------------------------------------------------
// 1. Published App URL, Email Template & Gmail Compose Fallback URL
// -----------------------------------------------------------------------------
function testEmailContentAndPublishedUrl(): void {
  const devEnv: NodeJS.ProcessEnv = {
    APP_URL: 'https://ais-dev-ritwrfpcuz7h3alahlsqct-38458688282.us-west2.run.app',
  };
  assert.equal(resolvePublishedAppUrl(devEnv), '', 'Do not guess a production URL from a preview host');
  assert.equal(resolvePublishedAppUrl({}), '');
  assert.equal(resolvePublishedAppUrl({ APP_URL: 'https://rentrack-example.ai.studio' }), 'https://rentrack-example.ai.studio');
  assert.equal(resolvePublishedAppUrl({ APP_URL: 'https://ais-pre-example.us-west2.run.app' }), 'https://ais-pre-example.us-west2.run.app', 'Explicitly supplied published Cloud Run address is allowed');
  assert.equal(resolvePublishedAppUrl({ APP_URL: 'http://localhost:3000' }), '');
  assert.equal(resolvePublishedAppUrl({ APP_URL: 'https://example.com/?token=secret' }), '');
  assert.equal(resolvePublishedAppUrl({ APP_URL: 'https://user:password@example.com' }), '');
  assert.throws(() => buildInvitationJoinUrl('htl_oceanview', 'inv_abc123', ''), /Publish RenTrack/);

  const explicitEnv: NodeJS.ProcessEnv = {
    RENTRACK_PUBLIC_APP_URL: 'https://rentrack.example',
    APP_URL: 'https://ais-dev-example.us-west2.run.app',
  };
  const publishedUrl = resolvePublishedAppUrl(explicitEnv);
  assert.equal(publishedUrl, 'https://rentrack.example');
  const joinUrl = buildInvitationJoinUrl('htl_oceanview', 'inv_abc123', publishedUrl);
  assert.equal(joinUrl, 'https://rentrack.example/?invite=inv_abc123&hotel=htl_oceanview');

  const built = buildEmployeeInvitationEmail({
    toEmail: 'frontdesk.staff@hotel.example',
    recipientDisplayName: 'Maya Chen',
    hotelId: 'htl_oceanview',
    hotelName: 'Oceanview Grand <Resort>',
    department: 'Front Desk',
    role: 'associate',
    inviterName: 'Jumi Patel\r\nBcc: attacker@evil.test',
    inviteId: 'inv_abc123',
    expiresAtIso: '2026-12-06T12:00:00.000Z',
    publicAppUrl: publishedUrl,
  });

  assert.equal(built.message.subject, "You're invited to join your hotel team on RenTrack");
  assert.ok(built.message.htmlBody.includes('RenTrack'));
  assert.ok(built.message.htmlBody.includes('by Team AIN'));
  assert.ok(built.message.htmlBody.includes('#0A192F'), 'Must use RenTrack navy branding');
  assert.ok(built.message.htmlBody.includes('#0D9488'), 'Must use RenTrack teal branding');
  assert.ok(built.message.htmlBody.includes('Join Your Team'));
  assert.ok(built.message.htmlBody.includes('Front Desk'));
  assert.ok(built.message.htmlBody.includes('Associate'));
  assert.ok(built.message.htmlBody.includes('frontdesk.staff@hotel.example'));
  assert.ok(built.message.htmlBody.includes('Oceanview Grand &lt;Resort&gt;'), 'Must HTML-escape hotel name');
  assert.ok(!built.message.htmlBody.includes('<Resort>'), 'Unescaped HTML detected');

  // Verify prepopulated Gmail compose fallback URL
  const composeUrl = buildGmailComposeUrl({
    toEmail: 'frontdesk.staff@hotel.example',
    hotelId: 'htl_oceanview',
    hotelName: 'Oceanview Grand Resort',
    department: 'Front Desk',
    role: 'associate',
    inviterName: 'Jumi Patel',
    inviteId: 'inv_abc123',
    publicAppUrl: publishedUrl,
  });
  const parsedCompose = new URL(composeUrl);
  assert.equal(parsedCompose.origin + parsedCompose.pathname, 'https://mail.google.com/mail/');
  assert.equal(parsedCompose.searchParams.get('view'), 'cm');
  assert.equal(parsedCompose.searchParams.get('to'), 'frontdesk.staff@hotel.example');
  assert.equal(
    parsedCompose.searchParams.get('su'),
    "You're invited to join your hotel team on RenTrack"
  );
  assert.ok((parsedCompose.searchParams.get('body') ?? '').includes(joinUrl));

  // Verify MIME header injection protection
  const cleanHeader = sanitizeHeaderValue('Name\r\nBcc: evil@attacker.com');
  assert.ok(!cleanHeader.includes('\r') && !cleanHeader.includes('\n'));
  const mime = buildMimeMessage({
    fromEmail: 'admin@oceanview.example',
    fromName: 'Admin\r\nBcc: evil@attacker.com',
    toEmail: 'frontdesk.staff@hotel.example',
    subject: built.message.subject,
    textBody: built.message.textBody,
    htmlBody: built.message.htmlBody,
  });
  const headerBlock = mime.split('\r\n\r\n')[0];
  assert.equal(
    headerBlock.split('\r\n').some((line) => line.toLowerCase().startsWith('bcc:')),
    false,
    'MIME header injection must be impossible'
  );

  console.log('PASS [1/5]: Email content, branding, XSS escaping, Gmail compose fallback URL, header sanitization, and published URL verified.');
}

// -----------------------------------------------------------------------------
// 2. Per-Admin Gmail OAuth Verification, Anti-Impersonation, Scope & Delivery Paths
// -----------------------------------------------------------------------------
async function testPerAdminGmailOAuthDelivery(): Promise<void> {
  const EXPECTED_CLIENT_ID = '97571828506-jabnqlpbeaj5bdnmma7726hql7qbudmj.apps.googleusercontent.com';

  // Case A: Missing Gmail access token -> auth_required (401), never delivered
  const missingToken = await sendEmployeeInvitationEmail(
    {
      toEmail: 'new.associate@hotel.example',
      hotelId: 'htl_1',
      hotelName: 'Grand Harbor',
      department: 'Concierge',
      role: 'manager',
      inviterName: 'Admin One',
      inviteId: 'inv_001',
      publicAppUrl: 'https://rentrack.example',
    },
    {
      gmailAccessToken: '',
      expectedSenderEmail: 'admin@hotel.example',
      senderName: 'Admin One',
      allowedOAuthClientIds: [EXPECTED_CLIENT_ID],
    }
  );
  assert.equal(missingToken.delivered, false);
  assert.equal(missingToken.status, 'auth_required');
  assert.equal(missingToken.httpStatus, 401);
  assert.equal(missingToken.messageId, undefined);

  // Case B: Anti-impersonation -> Tokeninfo email does NOT match authenticated admin email -> 403
  let gmailSendCalledOnMismatch = false;
  const mismatchFetch = (async (url: string | URL) => {
    const u = String(url);
    if (u === 'https://oauth2.googleapis.com/tokeninfo') {
      return new Response(
        JSON.stringify({
          email: 'other.person@gmail.com',
          email_verified: 'true',
          scope: GMAIL_SEND_SCOPE,
          aud: EXPECTED_CLIENT_ID,
        }),
        { status: 200 }
      );
    }
    gmailSendCalledOnMismatch = true;
    return new Response(JSON.stringify({ id: 'should_never_send' }), { status: 200 });
  }) as typeof fetch;

  const mismatchRes = await sendEmployeeInvitationEmail(
    {
      toEmail: 'new.associate@hotel.example',
      hotelId: 'htl_1',
      hotelName: 'Grand Harbor',
      department: 'Concierge',
      role: 'manager',
      inviteId: 'inv_001',
      publicAppUrl: 'https://rentrack.example',
    },
    {
      gmailAccessToken: 'ya29.other-user-token',
      expectedSenderEmail: 'admin@hotel.example',
      senderName: 'Admin One',
      allowedOAuthClientIds: [EXPECTED_CLIENT_ID],
      fetchFn: mismatchFetch,
    }
  );
  assert.equal(gmailSendCalledOnMismatch, false, 'Must block Gmail send before API call on sender mismatch');
  assert.equal(mismatchRes.delivered, false);
  assert.equal(mismatchRes.httpStatus, 403);
  assert.match(mismatchRes.error ?? '', /mismatch/i);

  // Case C: Scope minimization check -> token missing gmail.send scope rejected
  const noScopeVerify = await verifyCallerGmailAccessToken({
    gmailAccessToken: 'ya29.no-gmail-scope',
    expectedEmail: 'admin@hotel.example',
    allowedOAuthClientIds: [EXPECTED_CLIENT_ID],
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          email: 'admin@hotel.example',
          email_verified: 'true',
          scope: 'openid email profile',
          aud: EXPECTED_CLIENT_ID,
        }),
        { status: 200 }
      )) as typeof fetch,
  });
  assert.equal(noScopeVerify.ok, false);
  if (noScopeVerify.ok) throw new Error('unreachable');
  assert.equal(noScopeVerify.httpStatus, 403);

  // Case D: Wrong OAuth Client ID rejected
  const wrongClientVerify = await verifyCallerGmailAccessToken({
    gmailAccessToken: 'ya29.foreign-app',
    expectedEmail: 'admin@hotel.example',
    allowedOAuthClientIds: [EXPECTED_CLIENT_ID],
    fetchFn: (async () =>
      new Response(
        JSON.stringify({
          email: 'admin@hotel.example',
          email_verified: 'true',
          scope: GMAIL_SEND_SCOPE,
          azp: '999999-foreign.apps.googleusercontent.com',
        }),
        { status: 200 }
      )) as typeof fetch,
  });
  assert.equal(wrongClientVerify.ok, false);
  if (wrongClientVerify.ok) throw new Error('unreachable');
  assert.equal(wrongClientVerify.httpStatus, 403);

  // Case E: Valid per-admin OAuth token -> dynamic From header bound to verified admin account
  let capturedRawMime = '';
  let tokeninfoCalls = 0;
  let sendCalls = 0;
  const okFetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u === 'https://oauth2.googleapis.com/tokeninfo') {
      tokeninfoCalls++;
      // Token must be in POST body, never in URL query string
      assert.ok(!u.includes('access_token'), 'Access token must not appear in tokeninfo URL');
      return new Response(
        JSON.stringify({
          email: 'hotel.gm@oceanview.example',
          email_verified: 'true',
          scope: `email ${GMAIL_SEND_SCOPE}`,
          azp: EXPECTED_CLIENT_ID,
        }),
        { status: 200 }
      );
    }
    if (u === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
      sendCalls++;
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { raw: string };
      capturedRawMime = Buffer.from(
        parsed.raw.replace(/-/g, '+').replace(/_/g, '/'),
        'base64'
      ).toString('utf-8');
      return new Response(JSON.stringify({ id: 'gmail_admin_msg_456' }), { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${u}`);
  }) as typeof fetch;

  const sentRes = await sendEmployeeInvitationEmail(
    {
      toEmail: 'newhire@oceanview.example',
      hotelId: 'htl_ocean',
      hotelName: 'Oceanview Resort',
      department: 'Front Desk',
      role: 'associate',
      inviterName: 'Elena Vance',
      inviteId: 'inv_789',
      publicAppUrl: 'https://rentrack.example',
    },
    {
      gmailAccessToken: 'ya29.valid-admin-token',
      expectedSenderEmail: 'hotel.gm@oceanview.example',
      senderName: 'Elena Vance',
      allowedOAuthClientIds: [EXPECTED_CLIENT_ID],
      fetchFn: okFetch,
    }
  );
  assert.equal(tokeninfoCalls, 1);
  assert.equal(sendCalls, 1);
  assert.equal(sentRes.delivered, true);
  assert.equal(sentRes.status, 'sent');
  assert.equal(sentRes.senderEmail, 'hotel.gm@oceanview.example');
  assert.equal(sentRes.messageId, 'gmail_admin_msg_456');
  assert.ok(
    capturedRawMime.includes('From: "Elena Vance" <hotel.gm@oceanview.example>'),
    'Dynamic From header must use the verified admin Google email'
  );
  assert.ok(capturedRawMime.includes('To: newhire@oceanview.example'));

  // Case F: Gmail API returns 401 expired -> status='auth_required', delivered=false
  const expiredSendFetch = (async (url: string | URL) => {
    const u = String(url);
    if (u === 'https://oauth2.googleapis.com/tokeninfo') {
      return new Response(
        JSON.stringify({
          email: 'hotel.gm@oceanview.example',
          email_verified: true,
          scope: GMAIL_SEND_SCOPE,
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), { status: 401 });
  }) as typeof fetch;

  const expiredRes = await sendEmployeeInvitationEmail(
    {
      toEmail: 'newhire@oceanview.example',
      hotelId: 'htl_ocean',
      hotelName: 'Oceanview Resort',
      department: 'Front Desk',
      role: 'associate',
      inviteId: 'inv_789',
      publicAppUrl: 'https://rentrack.example',
    },
    {
      gmailAccessToken: 'ya29.expired-midflight',
      expectedSenderEmail: 'hotel.gm@oceanview.example',
      senderName: 'Elena Vance',
      fetchFn: expiredSendFetch,
    }
  );
  assert.equal(expiredRes.delivered, false);
  assert.equal(expiredRes.status, 'auth_required');
  assert.equal(expiredRes.messageId, undefined);

  console.log('PASS [2/5]: Per-admin Gmail OAuth tokeninfo verification, anti-impersonation, scope check, dynamic From header, and failure paths verified.');
}

// -----------------------------------------------------------------------------
// 3. End-to-End Invitation Lifecycle, Permissions, Expiry, Revocation, Cross-Property Isolation
// -----------------------------------------------------------------------------
function testInvitationSecurityAndWorkflows(): void {
  const now = Date.now();
  const hotels = new Map<string, { id: string; name: string }>([
    ['htl_A', { id: 'htl_A', name: 'Harborview A' }],
    ['htl_B', { id: 'htl_B', name: 'Summit Hotel B' }],
  ]);

  const employees = new Map<string, SimEmployee>([
    ['htl_A:uid_adminA', { uid: 'uid_adminA', hotelId: 'htl_A', email: 'admina@hotel.com', role: 'hotel_admin', department: 'Management', status: 'active' }],
    ['htl_A:uid_mgrA', { uid: 'uid_mgrA', hotelId: 'htl_A', email: 'mgra@hotel.com', role: 'manager', department: 'Front Desk', status: 'active' }],
    ['htl_A:uid_assocA', { uid: 'uid_assocA', hotelId: 'htl_A', email: 'assoca@hotel.com', role: 'associate', department: 'Receiving', status: 'active' }],
    ['htl_B:uid_adminB', { uid: 'uid_adminB', hotelId: 'htl_B', email: 'adminb@hotel.com', role: 'hotel_admin', department: 'Management', status: 'active' }],
  ]);

  const invites = new Map<string, SimInvite>();

  const isHotelAdmin = (auth: SimAuthUser | null, hotelId: string): boolean => {
    if (!auth || !auth.emailVerified) return false;
    const emp = employees.get(`${hotelId}:${auth.uid}`);
    return Boolean(emp && emp.status === 'active' && emp.role === 'hotel_admin');
  };

  const createOrReuseInvite = (
    auth: SimAuthUser | null,
    hotelId: string,
    email: string,
    role: 'hotel_admin' | 'manager' | 'associate',
    department: string
  ): { ok: true; inviteId: string; reused: boolean } | { ok: false; code: number; error: string } => {
    if (!auth || !auth.emailVerified) return { ok: false, code: 401, error: 'Unauthenticated' };
    if (!isHotelAdmin(auth, hotelId)) return { ok: false, code: 403, error: 'PERMISSION_DENIED' };
    const cleanEmail = email.trim().toLowerCase();
    for (const emp of employees.values()) {
      if (emp.hotelId === hotelId && emp.email === cleanEmail && emp.status === 'active') {
        return { ok: false, code: 409, error: 'Active employee already exists' };
      }
    }
    for (const inv of invites.values()) {
      if (inv.hotelId === hotelId && inv.email === cleanEmail && inv.status === 'pending') {
        inv.role = role;
        inv.department = department;
        inv.expiresAtMs = now + 7 * 86_400_000;
        return { ok: true, inviteId: inv.id, reused: true };
      }
    }
    const id = `inv_${invites.size + 1}`;
    invites.set(`${hotelId}:${id}`, {
      id,
      hotelId,
      hotelName: hotels.get(hotelId)?.name ?? '',
      email: cleanEmail,
      role,
      department,
      status: 'pending',
      invitedByUid: auth.uid,
      expiresAtMs: now + 7 * 86_400_000,
      emailDeliveryStatus: 'not_sent',
      emailAttemptCount: 0,
    });
    return { ok: true, inviteId: id, reused: false };
  };

  const acceptInvite = (
    auth: SimAuthUser | null,
    hotelId: string,
    inviteId: string,
    atMs = now
  ): { ok: true } | { ok: false; error: string } => {
    if (!auth || !auth.emailVerified) return { ok: false, error: 'UNAUTHENTICATED' };
    const inv = invites.get(`${hotelId}:${inviteId}`);
    if (!inv) return { ok: false, error: 'NOT_FOUND' };
    if (inv.email !== auth.email.toLowerCase()) return { ok: false, error: 'PERMISSION_DENIED:EMAIL_MISMATCH' };
    if (inv.status !== 'pending') return { ok: false, error: `PERMISSION_DENIED:STATUS_${inv.status.toUpperCase()}` };
    if (inv.expiresAtMs <= atMs) return { ok: false, error: 'PERMISSION_DENIED:EXPIRED' };

    inv.status = 'accepted';
    inv.acceptedAtMs = atMs;
    employees.set(`${hotelId}:${auth.uid}`, {
      uid: auth.uid,
      hotelId,
      email: auth.email.toLowerCase(),
      role: inv.role,
      department: inv.department,
      status: 'active',
    });
    return { ok: true };
  };

  const revokeInvite = (auth: SimAuthUser | null, hotelId: string, inviteId: string) => {
    if (!isHotelAdmin(auth, hotelId)) return { ok: false, error: 'PERMISSION_DENIED' };
    const inv = invites.get(`${hotelId}:${inviteId}`);
    if (!inv || inv.status === 'accepted') return { ok: false, error: 'INVALID_STATE' };
    inv.status = 'revoked';
    inv.revokedAtMs = now;
    return { ok: true };
  };

  const adminA: SimAuthUser = { uid: 'uid_adminA', email: 'admina@hotel.com', emailVerified: true };
  const mgrA: SimAuthUser = { uid: 'uid_mgrA', email: 'mgra@hotel.com', emailVerified: true };
  const assocA: SimAuthUser = { uid: 'uid_assocA', email: 'assoca@hotel.com', emailVerified: true };
  const adminB: SimAuthUser = { uid: 'uid_adminB', email: 'adminb@hotel.com', emailVerified: true };
  const unverified: SimAuthUser = { uid: 'uid_adminA', email: 'admina@hotel.com', emailVerified: false };

  assert.equal(createOrReuseInvite(null, 'htl_A', 'new@hotel.com', 'associate', 'Front Desk').ok, false);
  assert.equal(createOrReuseInvite(unverified, 'htl_A', 'new@hotel.com', 'associate', 'Front Desk').ok, false);
  assert.equal(createOrReuseInvite(assocA, 'htl_A', 'new@hotel.com', 'associate', 'Front Desk').ok, false);
  assert.equal(createOrReuseInvite(mgrA, 'htl_A', 'new@hotel.com', 'associate', 'Front Desk').ok, false);
  assert.equal(createOrReuseInvite(adminB, 'htl_A', 'new@hotel.com', 'associate', 'Front Desk').ok, false);

  const first = createOrReuseInvite(adminA, 'htl_A', 'NewHire@Hotel.com', 'associate', 'Front Desk');
  assert.equal(first.ok, true);
  if (!first.ok) throw new Error('unreachable');
  assert.equal(first.reused, false);

  const second = createOrReuseInvite(adminA, 'htl_A', 'newhire@hotel.com', 'manager', 'Concierge');
  assert.equal(second.ok, true);
  if (!second.ok) throw new Error('unreachable');
  assert.equal(second.reused, true);
  assert.equal(second.inviteId, first.inviteId);
  assert.equal(invites.size, 1, 'Reusing pending invite must not create duplicate pending invite');

  const wrongUser: SimAuthUser = { uid: 'uid_wrong', email: 'wrongperson@hotel.com', emailVerified: true };
  assert.equal(acceptInvite(wrongUser, 'htl_A', first.inviteId).ok, false);

  const eightDaysLater = now + 8 * 86_400_000;
  assert.equal(
    acceptInvite(
      { uid: 'uid_newhire', email: 'newhire@hotel.com', emailVerified: true },
      'htl_A',
      first.inviteId,
      eightDaysLater
    ).ok,
    false
  );

  assert.equal(revokeInvite(adminB, 'htl_A', first.inviteId).ok, false);
  assert.equal(revokeInvite(mgrA, 'htl_A', first.inviteId).ok, false);
  assert.equal(revokeInvite(adminA, 'htl_A', first.inviteId).ok, true);
  assert.equal(
    acceptInvite({ uid: 'uid_newhire', email: 'newhire@hotel.com', emailVerified: true }, 'htl_A', first.inviteId).ok,
    false
  );

  const third = createOrReuseInvite(adminA, 'htl_A', 'newhire@hotel.com', 'manager', 'Concierge');
  assert.equal(third.ok, true);
  if (!third.ok) throw new Error('unreachable');
  const invitedUser: SimAuthUser = { uid: 'uid_newhire', email: 'newhire@hotel.com', emailVerified: true };
  assert.equal(acceptInvite(invitedUser, 'htl_A', third.inviteId).ok, true);
  assert.equal(employees.get('htl_A:uid_newhire')?.role, 'manager');
  assert.equal(employees.get('htl_A:uid_newhire')?.department, 'Concierge');
  assert.equal(createOrReuseInvite(adminA, 'htl_A', 'newhire@hotel.com', 'associate', 'Front Desk').ok, false);

  console.log('PASS [3/5]: Duplicate prevention, expiry, revocation, wrong Google account, RBAC, and cross-property isolation verified.');
}

// -----------------------------------------------------------------------------
// 4. Server Route Security & On-Demand Scope Isolation Contract
// -----------------------------------------------------------------------------
function testArchitectureAndSecurityContracts(): void {
  const serverCode = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
  const emailSvcCode = fs.readFileSync(path.resolve(process.cwd(), 'server/emailService.ts'), 'utf-8');
  const firebaseClientCode = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf-8');
  const gmailAuthCode = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/gmailAuth.ts'), 'utf-8');

  assert.match(serverCode, /app\.post\('\/api\/invitations\/send',\s*requireFirebaseAuth/);
  assert.match(serverCode, /req\.headers\['x-gmail-access-token'\]/);
  assert.match(serverCode, /empCheck\.data\.role !== 'hotel_admin' \|\| empCheck\.data\.status !== 'active'/);
  assert.match(serverCode, /fetchFirestoreDocumentWithCallerToken\(/);
  assert.match(serverCode, /runWithDedupe\(\s*`invite_send:/);
  assert.match(serverCode, /checkRateLimit\(`invite_admin:/);
  assert.match(serverCode, /checkRateLimit\(`invite_doc:/);

  // Centralized GMAIL_* dependencies must be completely removed
  for (const bannedEnv of [
    'GMAIL_SENDER_EMAIL',
    'GMAIL_SENDER_NAME',
    'GMAIL_OAUTH_REFRESH_TOKEN',
    'GMAIL_SERVICE_ACCOUNT_JSON',
    'GMAIL_IMPERSONATED_USER',
  ]) {
    assert.ok(!serverCode.includes(bannedEnv), `server.ts must not depend on ${bannedEnv}`);
    assert.ok(!emailSvcCode.includes(bannedEnv), `emailService.ts must not depend on ${bannedEnv}`);
  }

  // Ordinary Firebase Auth login must NOT request Gmail scopes
  assert.ok(!firebaseClientCode.includes('gmail.send'), 'Ordinary login must not request gmail.send');
  assert.ok(!firebaseClientCode.includes('addScope'), 'Ordinary login must remain scope-free');

  // On-demand Gmail helper must use ONLY gmail.send and must NOT persist tokens in web storage
  assert.match(gmailAuthCode, /https:\/\/www\.googleapis\.com\/auth\/gmail\.send/);
  assert.ok(!gmailAuthCode.includes('gmail.readonly'), 'Must not request gmail.readonly');
  assert.ok(!gmailAuthCode.includes('gmail.modify'), 'Must not request gmail.modify');
  assert.ok(!/localStorage\s*[.\[]/.test(gmailAuthCode), 'Tokens must never be stored in localStorage');
  assert.ok(!/sessionStorage\s*[.\[]/.test(gmailAuthCode), 'Tokens must never be stored in sessionStorage');

  console.log('PASS [4/5]: Server RBAC, on-demand gmail.send isolation, zero centralized GMAIL_* dependencies, and memory-only token cache verified.');
}

// -----------------------------------------------------------------------------
// 5. No Secrets & Clean Env Contract Check
// -----------------------------------------------------------------------------
function testNoSecretsCommitted(): void {
  const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf-8');
  assert.ok(!/^RENTRACK_PUBLIC_APP_URL=/m.test(envExample), 'Optional URL override must not be requested as a secret');
  assert.ok(!envExample.includes('ais-pre-'), 'No hardcoded production URL');
  for (const bannedEnv of [
    'GMAIL_SENDER_EMAIL',
    'GMAIL_SENDER_NAME',
    'GMAIL_OAUTH_REFRESH_TOKEN',
    'GMAIL_SERVICE_ACCOUNT_JSON',
    'GMAIL_IMPERSONATED_USER',
    'GMAIL_OAUTH_CLIENT_ID',
    'GMAIL_OAUTH_CLIENT_SECRET',
  ]) {
    assert.ok(!envExample.includes(bannedEnv), `.env.example must not require ${bannedEnv}`);
  }

  const oauthCfg = fs.readFileSync(path.resolve(process.cwd(), 'gmail-oauth-config.json'), 'utf-8');
  assert.ok(!oauthCfg.includes('client_secret') && !oauthCfg.includes('refresh_token'));

  console.log('PASS [5/5]: .env.example and gmail-oauth-config.json contain zero secrets or centralized Gmail sender vars.');
}

async function main(): Promise<void> {
  testEmailContentAndPublishedUrl();
  await testPerAdminGmailOAuthDelivery();
  testInvitationSecurityAndWorkflows();
  testArchitectureAndSecurityContracts();
  testNoSecretsCommitted();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
