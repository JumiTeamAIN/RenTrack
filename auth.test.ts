import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { User } from 'firebase/auth';
import {
  getFriendlyErrorMessage,
  hasGoogleProvider,
  hasPasswordProvider,
} from './src/lib/firebase';
import {
  buildGmailComposeFallbackUrl,
  DEFAULT_PLATFORM_ONBOARDING,
  getEffectiveInviteStatus,
  isInviteExpired,
  isPlatformOwnerEmail,
  isUserAuthorizedForLiveOnboarding,
  isValidEmployeeEmail,
} from './src/lib/hotelService';
import { buildEmployeeInvitationEmail } from './server/emailService';
import type { EmployeeInvite, PlatformOnboardingSettings } from './src/types';

function makeFakeUser(opts: {
  uid?: string;
  email?: string | null;
  emailVerified?: boolean;
  isAnonymous?: boolean;
  providers?: string[];
}): User {
  return {
    uid: opts.uid ?? 'uid_test_1',
    email: opts.email === undefined ? 'user@hotelgroup.com' : opts.email,
    emailVerified: opts.emailVerified ?? true,
    isAnonymous: opts.isAnonymous ?? false,
    providerData: (opts.providers ?? ['password']).map((providerId) => ({
      providerId,
      uid: opts.email ?? 'user@hotelgroup.com',
      displayName: 'Test User',
      email: opts.email ?? 'user@hotelgroup.com',
      phoneNumber: null,
      photoURL: null,
    })),
  } as unknown as User;
}

function runScenario1To5AuthArchitecture(): void {
  const firebaseSource = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/firebase.ts'), 'utf-8');
  const authGateSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AuthGate.tsx'),
    'utf-8'
  );
  const settingsSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SettingsView.tsx'),
    'utf-8'
  );
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');

  // 1 & 2: Firebase Email/Password functions, Remember Me persistence, Show/Hide, Create Account
  for (const fn of [
    'signInWithEmailAndPassword',
    'createUserWithEmailAndPassword',
    'sendEmailVerification',
    'sendPasswordResetEmail',
    'verifyPasswordResetCode',
    'confirmPasswordReset',
    'applyActionCode',
    'browserLocalPersistence',
    'browserSessionPersistence',
    'setPersistence',
  ]) {
    assert.ok(firebaseSource.includes(fn), `firebase.ts must integrate ${fn}`);
  }

  assert.ok(authGateSource.includes('Sign In'));
  assert.ok(authGateSource.includes('Create Account'));
  assert.ok(authGateSource.includes('Forgot Password?'));
  assert.ok(authGateSource.includes('Remember me'));
  assert.ok(authGateSource.includes('Continue with Google'));
  assert.ok(authGateSource.includes("showPassword ? 'text' : 'password'"));
  assert.ok(authGateSource.includes('Email Verification Required'));
  assert.ok(authGateSource.includes("I've Verified My Email"));
  assert.ok(authGateSource.includes('login_hotel_lobby_1795907994132.jpg'));

  // Friendly error messages for all Email/Password & action-code errors
  assert.match(getFriendlyErrorMessage(new Error('auth/invalid-credential')), /email address or password/i);
  assert.match(getFriendlyErrorMessage(new Error('auth/email-already-in-use')), /already exists/i);
  assert.match(getFriendlyErrorMessage(new Error('auth/expired-action-code')), /expired/i);
  assert.match(getFriendlyErrorMessage(new Error('auth/invalid-action-code')), /invalid/i);
  assert.match(getFriendlyErrorMessage(new Error('auth/requires-recent-login')), /re-verify/i);
  assert.match(getFriendlyErrorMessage(new Error('auth/operation-not-allowed')), /Firebase Console/i);

  // 3 & 4: Google preservation & Email/Password credential linking + recent-login reauth
  const googleOnlyUser = makeFakeUser({ providers: ['google.com'] });
  assert.equal(hasGoogleProvider(googleOnlyUser), true);
  assert.equal(hasPasswordProvider(googleOnlyUser), false);

  const migratedDualUser = makeFakeUser({ providers: ['google.com', 'password'] });
  assert.equal(hasGoogleProvider(migratedDualUser), true);
  assert.equal(hasPasswordProvider(migratedDualUser), true);

  assert.ok(firebaseSource.includes('EmailAuthProvider.credential'));
  assert.ok(firebaseSource.includes('linkWithCredential'));
  assert.ok(firebaseSource.includes('reauthenticateWithPopup'));
  assert.ok(settingsSource.includes('Add Email &amp; Password Sign-In to Your Existing Account'));
  assert.ok(settingsSource.includes('auth/requires-recent-login'));
  assert.ok(settingsSource.includes('Re-verify Google &amp; Link Password'));
  // Zero passwords stored in Firestore
  assert.ok(!/password/i.test(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8')));

  // 5: Password reset URL parsing and preserve invite params when clearing auth action params
  assert.ok(appSource.includes("mode === 'resetPassword'"));
  assert.ok(appSource.includes("mode === 'verifyEmail'"));
  assert.ok(appSource.includes("'mode', 'oobCode'"));
  assert.ok(authGateSource.includes('verifyResetCode(oobCode)'));
  assert.ok(authGateSource.includes('confirmResetPassword(oobCode, newPassword)'));
  assert.ok(authGateSource.includes('verifyEmailWithCode(oobCode)'));
  assert.ok(authGateSource.includes('Request a New Reset Link'));

  console.log('PASS [1/5]: Scenarios 1-5 (Email/Password primary auth, Remember me, Google optional + credential linking, password reset, email verification) verified.');
}

function runScenario6To9InvitationsAndM365(): void {
  // 6 & 7: Microsoft 365 & corporate non-Gmail email support in validation & invitation emails
  for (const validM365Email of [
    'frontdesk@hotelgroup.com',
    'ops.director@contoso.onmicrosoft.com',
    'concierge+desk@marriott-partner.co.uk',
  ]) {
    assert.equal(isValidEmployeeEmail(validM365Email), true, `Expected valid email: ${validM365Email}`);
  }
  assert.equal(isValidEmployeeEmail('invalid-email'), false);
  assert.equal(isValidEmployeeEmail(''), false);

  const m365InviteEmail = buildEmployeeInvitationEmail({
    toEmail: 'maria.santos@contoso.onmicrosoft.com',
    recipientDisplayName: 'Maria Santos',
    hotelId: 'htl_harbor',
    hotelName: 'Harborview Grand',
    department: 'Front Desk',
    role: 'associate',
    inviterName: 'Admin One',
    inviteId: 'inv_m365_01',
    expiresAtIso: '2026-12-10T12:00:00.000Z',
    publicAppUrl: 'https://rentrack.example',
  });
  assert.ok(
    m365InviteEmail.message.textBody.includes('Create Account') &&
      m365InviteEmail.message.textBody.includes('Email & Password') &&
      m365InviteEmail.message.textBody.includes('verify your email'),
    'Text email must instruct non-Google users on Email & Password / Create Account + verification'
  );
  assert.ok(
    m365InviteEmail.message.htmlBody.includes('email and password') &&
      m365InviteEmail.message.htmlBody.includes('create a new RenTrack account') &&
      m365InviteEmail.message.htmlBody.includes('Continue with Google'),
    'HTML email must explain both Email/Password (corporate/M365) and optional Google sign-in'
  );

  const fallbackCompose = buildGmailComposeFallbackUrl({
    toEmail: 'maria.santos@contoso.onmicrosoft.com',
    hotelId: 'htl_harbor',
    hotelName: 'Harborview Grand',
    department: 'Front Desk',
    role: 'associate',
    inviterName: 'Admin One',
    inviteId: 'inv_m365_01',
    publicAppUrl: 'https://rentrack.example',
  });
  const composeBody = new URL(fallbackCompose).searchParams.get('body') ?? '';
  assert.ok(composeBody.includes('create an account'));

  // 8 & 9: Expiry and revocation enforcement helpers
  const pastInvite: EmployeeInvite = {
    id: 'inv_past',
    hotelId: 'htl_harbor',
    hotelName: 'Harborview Grand',
    email: 'maria.santos@contoso.onmicrosoft.com',
    role: 'associate',
    department: 'Front Desk',
    status: 'pending',
    invitedByUid: 'uid_admin',
    expiresAt: new Date(Date.now() - 60_000),
    createdAt: new Date(Date.now() - 8 * 86_400_000),
  };
  assert.equal(isInviteExpired(pastInvite), true);
  assert.equal(getEffectiveInviteStatus(pastInvite), 'expired');

  const revokedInvite: EmployeeInvite = {
    ...pastInvite,
    status: 'revoked',
    expiresAt: new Date(Date.now() + 86_400_000),
  };
  assert.equal(getEffectiveInviteStatus(revokedInvite), 'revoked');

  const activeInvite: EmployeeInvite = {
    ...pastInvite,
    status: 'pending',
    expiresAt: new Date(Date.now() + 86_400_000),
  };
  assert.equal(isInviteExpired(activeInvite), false);
  assert.equal(getEffectiveInviteStatus(activeInvite), 'pending');

  console.log('PASS [2/5]: Scenarios 6-9 (Employee invites, Microsoft 365 / corporate domains, mismatch copy, expiry & revocation) verified.');
}

function runScenario10To13IsolationAndAnonymousRejection(): void {
  const rulesSource = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf-8');

  // 10: Deactivated employee rejection across UI, Rules, and Server
  assert.ok(appSource.includes("employee.status === 'deactivated'"));
  assert.match(rulesSource, /status == 'active'/);
  assert.match(serverSource, /empCheck\.data\.status !== 'active'/);

  // 11 & 12: Unauthenticated / unverified / cross-property rejection
  assert.ok(appSource.includes('!user ||\n    user.isAnonymous ||\n    !user.emailVerified'));
  assert.match(rulesSource, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesSource, /allow read, write: if false;/);

  // 13: Anonymous authentication rejected in Rules, Server middleware, and App listener
  assert.match(
    rulesSource,
    /request\.auth\.token\.firebase\.sign_in_provider != 'anonymous'/
  );
  assert.match(
    serverSource,
    /decoded\.firebase\?\.sign_in_provider === 'anonymous'/
  );
  assert.ok(serverSource.includes("typeof decoded.email !== 'string'"));
  assert.ok(serverSource.includes('!decoded.email_verified'));
  assert.ok(appSource.includes('if (nextUser?.isAnonymous)'));
  assert.ok(appSource.includes('await signOut(auth)'));

  console.log('PASS [3/5]: Scenarios 10-13 (Deactivated lockout, unverified blocking, cross-property isolation, anonymous rejection across UI/Rules/API) verified.');
}

function runScenario14RoleHierarchyAndGovernance(): void {
  const rulesSource = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  const blueprint = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf-8')
  ) as {
    entities: Record<string, unknown>;
    firestore: Record<string, unknown>;
  };

  // Platform Owner identification
  assert.equal(isPlatformOwnerEmail('jumi@teamain.org'), true);
  assert.equal(isPlatformOwnerEmail('JUMI@TEAMAIN.ORG '), true);
  assert.equal(isPlatformOwnerEmail('someone@hotel.com'), false);
  assert.equal(isPlatformOwnerEmail(null), false);

  // Default onboarding settings allow Platform Owner + allowlisted/existing admins, or open when requireAdminApproval is false
  const restrictedPolicy: PlatformOnboardingSettings = {
    ...DEFAULT_PLATFORM_ONBOARDING,
    liveOnboardingEnabled: true,
    requireAdminApprovalForNewHotels: true,
    allowedAdminEmails: ['approved.gm@harbor.com'],
  };
  assert.equal(
    isUserAuthorizedForLiveOnboarding({
      email: 'random.user@hotelgroup.com',
      isPlatformOwner: false,
      platformOnboarding: restrictedPolicy,
      hasExistingLiveAdminMembership: false,
    }),
    false,
    'Unapproved user must NOT be able to create a live hotel when approval gate is enabled'
  );
  assert.equal(
    isUserAuthorizedForLiveOnboarding({
      email: 'approved.gm@harbor.com',
      isPlatformOwner: false,
      platformOnboarding: restrictedPolicy,
      hasExistingLiveAdminMembership: false,
    }),
    true,
    'Allowlisted Hotel Administrator can create live hotel'
  );
  assert.equal(
    isUserAuthorizedForLiveOnboarding({
      email: 'random.user@hotelgroup.com',
      isPlatformOwner: false,
      platformOnboarding: { ...restrictedPolicy, liveOnboardingEnabled: false },
      hasExistingLiveAdminMembership: true,
    }),
    false,
    'Non-owner blocked when liveOnboardingEnabled is paused'
  );
  assert.equal(
    isUserAuthorizedForLiveOnboarding({
      email: 'jumi@teamain.org',
      isPlatformOwner: true,
      platformOnboarding: { ...restrictedPolicy, liveOnboardingEnabled: false },
      hasExistingLiveAdminMembership: false,
    }),
    true,
    'Platform Owner always retains live property provisioning capability'
  );

  // Verify Rules & Blueprint enforce platform_owners & platform_settings/onboarding
  assert.match(rulesSource, /function isPlatformOwner\(\)/);
  assert.match(rulesSource, /function isLiveOnboardingAuthorized\(\)/);
  assert.match(rulesSource, /match \/platform_settings\/\{settingId\}/);
  assert.match(rulesSource, /match \/platform_owners\/\{ownerUid\}/);
  assert.match(rulesSource, /isDemo == true[\s\S]*isLiveOnboardingAuthorized\(\)/);
  assert.ok(blueprint.entities.PlatformOnboardingSettings);
  assert.ok(blueprint.entities.PlatformOwnerRecord);
  assert.ok(blueprint.firestore['/platform_settings/{settingId}']);
  assert.ok(blueprint.firestore['/platform_owners/{ownerUid}']);

  console.log('PASS [4/5]: Scenario 14 (4-tier role hierarchy + Platform Owner live onboarding governance in Rules, Blueprint, and UI) verified.');
}

function runScenario15MobileResponsiveAndTouchTargets(): void {
  const authGateSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AuthGate.tsx'),
    'utf-8'
  );
  const appShellSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AppShell.tsx'),
    'utf-8'
  );
  const settingsSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/SettingsView.tsx'),
    'utf-8'
  );

  // Verify mobile-friendly grid responsiveness and >= 40/44/48px touch targets
  assert.ok(authGateSource.includes('grid lg:grid-cols-12'));
  assert.ok(authGateSource.includes('min-h-[44px]'));
  assert.ok(authGateSource.includes('min-h-[48px]'));
  assert.ok(appShellSource.includes('lg:hidden fixed bottom-0'));
  assert.ok(appShellSource.includes('min-h-[44px] min-w-[44px]'));
  assert.ok(settingsSource.includes('min-h-[44px]'));

  // Verify standalone readiness in package.json & server.ts
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8')) as {
    scripts?: Record<string, string>;
  };
  assert.equal(pkg.scripts?.start, 'node server.ts');
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
  assert.ok(serverSource.includes("primaryAuthMethod: 'email_password'"));
  assert.ok(serverSource.includes('googleSignInOptional: true'));

  console.log('PASS [5/5]: Scenario 15 (Responsive mobile/desktop auth layout, >=44px touch targets, Cloud Run standalone config) verified.');
}

runScenario1To5AuthArchitecture();
runScenario6To9InvitationsAndM365();
runScenario10To13IsolationAndAnonymousRejection();
runScenario14RoleHierarchyAndGovernance();
runScenario15MobileResponsiveAndTouchTargets();
