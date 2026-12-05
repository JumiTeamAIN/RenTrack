import React, { useEffect, useState } from 'react';
import { signOut, type User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  LogOut,
  MailCheck,
  Package,
  RefreshCw,
  Shield,
} from 'lucide-react';
import {
  auth,
  confirmResetPassword,
  formatShortDateTime,
  getFriendlyErrorMessage,
  hasGoogleProvider,
  hasPasswordProvider,
  requestPasswordReset,
  sendVerificationEmail,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  verifyEmailWithCode,
  verifyResetCode,
} from '../lib/firebase';
import { acceptEmployeeInvite, createNewHotelProperty } from '../lib/hotelService';
import { provisionOrResetDemoHotel } from '../lib/demoData';
import type { EmployeeInvite, UserMembership } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

export interface InviteLinkNotice {
  state: 'ready' | 'expired' | 'revoked' | 'accepted' | 'email_mismatch';
  hotelId: string;
  inviteId: string;
  invite?: EmployeeInvite;
}

export type AuthScreenMode = 'signin' | 'signup' | 'forgot' | 'confirm-reset' | 'verify-action';

interface AuthGateProps {
  user: User | null;
  pendingInvites: EmployeeInvite[];
  memberships: UserMembership[];
  hasInviteLink?: boolean;
  inviteLinkNotice?: InviteLinkNotice | null;
  initialAuthMode?: AuthScreenMode;
  oobCode?: string | null;
  publicAppUrl?: string;
  isPlatformOwner?: boolean;
  canOnboardLiveProperty?: boolean;
  authNotice?: string | null;
  onClearAuthAction?: () => void;
  onRefreshUserVerification?: () => Promise<void>;
  onDismissInviteNotice?: () => void;
  onSelectHotel: (hotelId: string) => Promise<void>;
  onDemoProvisioningChange?: (active: boolean) => void;
}

const LOGIN_LOBBY_IMG = '/src/assets/images/login_hotel_lobby_1795907994132.jpg';

const GoogleMark: React.FC = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.09.73-2.49 1.16-4.23 1.16-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.04 21.18 7.21 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.02 14.01c-.25-.73-.39-1.51-.39-2.31s.14-1.58.39-2.31V6.25H1.01C.37 7.53 0 8.97 0 10.5v2.4c0 1.53.37 2.97 1.01 4.25l4.01-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.04 2.82 1.01 6.85l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
    />
  </svg>
);

export const AuthGate: React.FC<AuthGateProps> = ({
  user,
  pendingInvites,
  memberships,
  hasInviteLink,
  inviteLinkNotice,
  initialAuthMode = 'signin',
  oobCode,
  publicAppUrl,
  isPlatformOwner = false,
  canOnboardLiveProperty = false,
  authNotice,
  onClearAuthAction,
  onRefreshUserVerification,
  onDismissInviteNotice,
  onSelectHotel,
  onDemoProvisioningChange,
}) => {
  const [authMode, setAuthMode] = useState<AuthScreenMode>(initialAuthMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [signingIn, setSigningIn] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  // Forgot / Reset Password state
  const [resetSent, setResetSent] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verifyingCode, setVerifyingCode] = useState(false);
  const [codeVerified, setCodeVerified] = useState(false);
  const [codeEmail, setCodeEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetCompleted, setResetCompleted] = useState(false);

  // Email verification action state
  const [verifyActionBusy, setVerifyActionBusy] = useState(false);
  const [verifyActionDone, setVerifyActionDone] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);

  // New property form state
  const [hotelName, setHotelName] = useState('');
  const [address, setAddress] = useState('');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles'
  );
  const [department, setDepartment] = useState('Management');

  useEffect(() => {
    setAuthMode(initialAuthMode);
  }, [initialAuthMode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const t = setTimeout(() => setVerifyCooldown((prev) => prev - 1), 1000);
    return () => clearTimeout(t);
  }, [verifyCooldown]);

  // Handle ?mode=resetPassword&oobCode=...
  useEffect(() => {
    if (authMode !== 'confirm-reset' || !oobCode) return;
    let canceled = false;
    setVerifyingCode(true);
    setCodeVerified(false);
    setResetCompleted(false);
    setError(null);

    verifyResetCode(oobCode)
      .then((verifiedEmail) => {
        if (canceled) return;
        setCodeEmail(verifiedEmail);
        setEmail(verifiedEmail);
        setCodeVerified(true);
      })
      .catch((err) => {
        if (canceled) return;
        setError(
          getFriendlyErrorMessage(err, 'This password reset link is invalid or has expired.')
        );
      })
      .finally(() => {
        if (!canceled) setVerifyingCode(false);
      });

    return () => {
      canceled = true;
    };
  }, [authMode, oobCode]);

  // Handle ?mode=verifyEmail&oobCode=...
  useEffect(() => {
    if (authMode !== 'verify-action' || !oobCode) return;
    let canceled = false;
    setVerifyActionBusy(true);
    setVerifyActionDone(false);
    setError(null);

    verifyEmailWithCode(oobCode)
      .then(async () => {
        if (canceled) return;
        setVerifyActionDone(true);
        await onRefreshUserVerification?.();
      })
      .catch((err) => {
        if (canceled) return;
        setError(
          getFriendlyErrorMessage(err, 'This email verification link is invalid or has expired.')
        );
      })
      .finally(() => {
        if (!canceled) setVerifyActionBusy(false);
      });

    return () => {
      canceled = true;
    };
  }, [authMode, oobCode, onRefreshUserVerification]);

  const switchAuthMode = (next: AuthScreenMode) => {
    if (authMode === 'confirm-reset' || authMode === 'verify-action') {
      onClearAuthAction?.();
    }
    setError(null);
    setInfoMessage(null);
    setResetSent(false);
    setResetCompleted(false);
    setAuthMode(next);
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn) return;
    setError(null);
    setInfoMessage(null);
    setSigningIn(true);
    try {
      const cred = await signInWithEmail(email, password, rememberMe);
      if (!cred.user.emailVerified) {
        setInfoMessage(
          `Signed in as ${cred.user.email}. Verify your email address to access hotel operations.`
        );
      }
      setPassword('');
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'Unable to sign in right now. Please try again.'));
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signingIn) return;
    setError(null);
    setInfoMessage(null);

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSigningIn(true);
    try {
      const cred = await signUpWithEmail(email, password, fullName, rememberMe, publicAppUrl);
      setPassword('');
      setConfirmPassword('');
      setVerifyCooldown(60);
      setInfoMessage(
        `Account created for ${cred.user.email}. We sent a verification email—open the link in your inbox, then select "I've Verified — Continue".`
      );
    } catch (err) {
      setError(
        getFriendlyErrorMessage(err, 'Unable to create your account right now. Please try again.')
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (signingIn) return;
    setError(null);
    setInfoMessage(null);
    setSigningIn(true);
    try {
      await signInWithGoogle(rememberMe);
    } catch (err) {
      setError(
        getFriendlyErrorMessage(err, 'Unable to sign in with Google right now. Please try again.')
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || signingIn) return;
    setError(null);
    setInfoMessage(null);
    setSigningIn(true);
    try {
      await requestPasswordReset(email, publicAppUrl);
      setResetSent(true);
      setResendCooldown(60);
    } catch (err) {
      setError(
        getFriendlyErrorMessage(err, 'Unable to send password reset email right now.')
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oobCode || signingIn) return;
    setError(null);
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSigningIn(true);
    try {
      await confirmResetPassword(oobCode, newPassword);
      setNewPassword('');
      setConfirmNewPassword('');
      setResetCompleted(true);
      onClearAuthAction?.();
    } catch (err) {
      const friendly = getFriendlyErrorMessage(err, 'Unable to update password right now.');
      setError(friendly);
      const code = (err as { code?: string } | null)?.code;
      if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
        setCodeVerified(false);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user || verifyCooldown > 0 || busyAction) return;
    setError(null);
    setInfoMessage(null);
    setBusyAction('resend_verify');
    try {
      await sendVerificationEmail(user, publicAppUrl);
      setVerifyCooldown(60);
      setInfoMessage(`Verification email sent to ${user.email}. Check your inbox and spam folder.`);
    } catch (err) {
      setError(
        getFriendlyErrorMessage(err, 'Unable to send verification email right now. Please try again shortly.')
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckVerified = async () => {
    if (!user || busyAction) return;
    setError(null);
    setInfoMessage(null);
    setBusyAction('check_verify');
    try {
      await user.reload();
      await user.getIdToken(true);
      await onRefreshUserVerification?.();
      if (!auth.currentUser?.emailVerified) {
        setInfoMessage(
          'Your email is not marked verified yet. Open the verification link sent to your inbox, then click this button again.'
        );
      }
    } catch (err) {
      setError(
        getFriendlyErrorMessage(err, 'Unable to refresh verification status right now.')
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email || !user.emailVerified || !hotelName.trim() || !canOnboardLiveProperty) return;
    setError(null);
    setBusyAction('create_hotel');
    try {
      const hotelId = await createNewHotelProperty({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0] || 'Hotel Admin',
        hotelName: hotelName.trim(),
        address: address.trim(),
        timezone,
        department,
      });
      await onSelectHotel(hotelId);
    } catch (err) {
      setError(
        getFriendlyErrorMessage(
          err,
          'Unable to create this hotel property right now. Please verify onboarding authorization or try again.'
        )
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleAcceptInvite = async (invite: EmployeeInvite) => {
    if (!user || !user.email || !user.emailVerified) return;
    setError(null);
    setBusyAction(`invite_${invite.id}`);
    try {
      await acceptEmployeeInvite({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0] || 'Team Member',
        invite,
      });
      onDismissInviteNotice?.();
      await onSelectHotel(invite.hotelId);
    } catch (err) {
      setError(
        getFriendlyErrorMessage(
          err,
          'Unable to join this hotel property right now. Please contact your administrator.'
        )
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleLaunchDemo = async () => {
    if (!user || !user.email || !user.emailVerified) return;
    setError(null);
    setBusyAction('demo');
    onDemoProvisioningChange?.(true);
    try {
      const demoId = await provisionOrResetDemoHotel({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || 'Demo Director',
      });
      onDemoProvisioningChange?.(false);
      await onSelectHotel(demoId);
    } catch (err) {
      onDemoProvisioningChange?.(false);
      setError(
        getFriendlyErrorMessage(
          err,
          'Unable to prepare the demonstration hotel right now. Please try again.'
        )
      );
    } finally {
      setBusyAction(null);
    }
  };

  const renderAuthActionCards = () => {
    if (authMode === 'confirm-reset') {
      return (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
              <KeyRound className="w-4 h-4" />
              <span>Password Recovery</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 font-display">Set a new password</h2>
          </div>

          {verifyingCode ? (
            <div className="py-10 flex flex-col items-center gap-3 text-sm text-slate-600">
              <div className="animate-spin rounded-full h-7 w-7 border-2 border-slate-200 border-t-teal-600" />
              <span>Verifying password reset link...</span>
            </div>
          ) : resetCompleted ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Password updated</span>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Your password has been updated. Return to Sign In to access RenTrack with your new password.
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchAuthMode('signin')}
                className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 min-h-[48px]"
              >
                Continue to Sign In
              </button>
            </div>
          ) : !codeVerified ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
                {error || 'This password reset link is invalid or has expired.'}
              </div>
              <button
                type="button"
                onClick={() => switchAuthMode('forgot')}
                className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 min-h-[48px]"
              >
                Request a New Reset Link
              </button>
              <button
                type="button"
                onClick={() => switchAuthMode('signin')}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
              >
                Back to Sign In
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleConfirmResetPassword(e)} className="space-y-4">
              <p className="text-sm text-slate-600">
                Create a new password for <span className="font-semibold text-slate-900">{codeEmail}</span>.
              </p>

              <div>
                <label htmlFor="reset-new-password" className="block text-xs font-medium text-slate-700 mb-1">
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="reset-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center"
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="reset-confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
                  Confirm New Password
                </label>
                <input
                  id="reset-confirm-password"
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
              </div>

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={signingIn}
                className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 min-h-[48px]"
              >
                {signingIn ? 'Updating Password...' : 'Save New Password'}
              </button>
            </form>
          )}
        </div>
      );
    }

    if (authMode === 'verify-action') {
      return (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
              <MailCheck className="w-4 h-4" />
              <span>Email Verification</span>
            </div>
            <h2 className="text-2xl font-bold text-slate-900 font-display">Verify your work email</h2>
          </div>

          {verifyActionBusy ? (
            <div className="py-10 flex flex-col items-center gap-3 text-sm text-slate-600">
              <div className="animate-spin rounded-full h-7 w-7 border-2 border-slate-200 border-t-teal-600" />
              <span>Confirming verification link...</span>
            </div>
          ) : verifyActionDone ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Email address verified</span>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  Your email address has been verified. Continue to sign in or access your hotel workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchAuthMode('signin')}
                className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 min-h-[48px]"
              >
                Continue to RenTrack
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
                {error || 'This verification link is invalid or has expired.'}
              </div>
              <button
                type="button"
                onClick={() => switchAuthMode('signin')}
                className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 min-h-[48px]"
              >
                Return to Sign In
              </button>
            </div>
          )}
        </div>
      );
    }

    return null;
  };

  const renderUnauthenticatedForm = () => {
    if (authMode === 'confirm-reset' || authMode === 'verify-action') {
      return renderAuthActionCards();
    }

    if (authMode === 'forgot') {
      return (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => switchAuthMode('signin')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:text-teal-800 min-h-[36px]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
            <h2 className="text-2xl font-bold text-slate-900 font-display">Forgot Password</h2>
            <p className="text-sm text-slate-600">
              Enter your account email address and we will send a password reset link.
            </p>
          </div>

          {resetSent ? (
            <div className="space-y-5">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Password reset email sent</span>
                </div>
                <p className="text-xs text-emerald-800 leading-relaxed">
                  We sent reset instructions to <span className="font-semibold">{email.trim()}</span>. Check your inbox and spam folder. Only the most recent link remains valid.
                </p>
              </div>
              <button
                type="button"
                onClick={() => switchAuthMode('signin')}
                className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 min-h-[48px]"
              >
                Back to Sign In
              </button>
              <button
                type="button"
                disabled={resendCooldown > 0}
                onClick={() => setResetSent(false)}
                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
              >
                {resendCooldown > 0
                  ? `Resend available in ${resendCooldown}s`
                  : 'Try another email or resend'}
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void handleForgotPassword(e)} className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email Address
                </label>
                <input
                  id="forgot-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@hotel.com"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
              </div>

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={signingIn}
                className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 min-h-[48px]"
              >
                {signingIn ? 'Sending Reset Link...' : 'Send Reset Link'}
              </button>
            </form>
          )}
        </div>
      );
    }

    if (authMode === 'signup') {
      return (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-2xl font-bold text-slate-900 font-display">Create Account</h2>
            <p className="text-sm text-slate-600">
              Create a free account to accept an employee invitation or explore a fictional demo. New live hotel properties require Team AIN approval. Paid subscriptions are not yet available.
            </p>
          </div>

          {hasInviteLink && (
            <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-950 space-y-1">
              <div className="font-semibold flex items-center gap-1.5">
                <MailCheck className="w-4 h-4 text-teal-700" />
                <span>Property Invitation Link Detected</span>
              </div>
              <p className="text-teal-900">
                Create your account using the exact email address that received your RenTrack invitation, then verify your email to join your hotel team.
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}

          <form onSubmit={(e) => void handleEmailSignUp(e)} className="space-y-3.5">
            <div>
              <label htmlFor="signup-name" className="block text-xs font-medium text-slate-700 mb-1">
                Full Name
              </label>
              <input
                id="signup-name"
                type="text"
                maxLength={120}
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Jordan Alvarez"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="signup-email" className="block text-xs font-medium text-slate-700 mb-1">
                Work Email Address *
              </label>
              <input
                id="signup-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@hotelgroup.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="block text-xs font-medium text-slate-700 mb-1">
                Password *
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="signup-confirm-password" className="block text-xs font-medium text-slate-700 mb-1">
                Confirm Password *
              </label>
              <div className="relative">
                <input
                  id="signup-confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((v) => !v)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 min-h-[40px] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 accent-teal-600"
              />
              <span>Remember me on this device</span>
            </label>

            <button
              type="submit"
              disabled={signingIn}
              className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white font-semibold text-sm hover:bg-slate-800 disabled:opacity-60 transition-colors min-h-[48px]"
            >
              {signingIn ? 'Creating Account...' : 'Create Account'}
            </button>
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink mx-3 text-xs font-medium text-slate-400">or</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="w-full flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm hover:bg-slate-50 disabled:opacity-60 transition-colors min-h-[48px]"
          >
            <GoogleMark />
            <span>Continue with Google</span>
          </button>

          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => switchAuthMode('signin')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 min-h-[40px] px-2"
            >
              Already have an account? Sign In
            </button>
          </div>
        </div>
      );
    }

    // Default: 'signin'
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-bold text-slate-900 font-display">Sign in to RenTrack</h2>
          <p className="text-sm text-slate-600">
            Sign in with your verified work email and password, or optionally continue with Google.
          </p>
        </div>

        {hasInviteLink && (
          <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-950 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <MailCheck className="w-4 h-4 text-teal-700" />
              <span>Property Invitation Link Detected</span>
            </div>
            <p className="text-teal-900">
              Sign in—or select Create Account—using the exact email address that received your RenTrack invitation (Microsoft 365, corporate email, or Google) to join your hotel team.
            </p>
          </div>
        )}

        {authNotice && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
            {authNotice}
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleEmailSignIn(e)} className="space-y-3.5">
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1">
              Email Address
            </label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@hotelgroup.com"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1">
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-700 min-h-[44px] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 accent-teal-600"
              />
              <span>Remember me</span>
            </label>
            <button
              type="button"
              onClick={() => switchAuthMode('forgot')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 min-h-[44px] px-1"
            >
              Forgot Password?
            </button>
          </div>

          <button
            type="submit"
            disabled={signingIn}
            className="w-full px-5 py-3 rounded-xl bg-[#0A192F] text-white font-semibold text-sm hover:bg-slate-800 disabled:opacity-60 transition-colors min-h-[48px]"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-slate-200" />
          <span className="shrink mx-3 text-xs font-medium text-slate-400">or</span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <button
          type="button"
          disabled={signingIn}
          onClick={() => void handleGoogleSignIn()}
          className="w-full flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm hover:bg-slate-50 disabled:opacity-60 transition-colors min-h-[48px]"
        >
          <GoogleMark />
          <span>{signingIn ? 'Signing in...' : 'Continue with Google'}</span>
        </button>

        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => switchAuthMode('signup')}
            className="font-semibold text-teal-700 hover:text-teal-800 min-h-[40px] text-left"
          >
            Create Account
          </button>
          <div className="flex items-center gap-1.5 text-slate-500">
            <Package className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>Desktop, iPhone &amp; Android PWA ready</span>
          </div>
        </div>
      </div>
    );
  };

  const renderEmailVerificationGate = () => {
    if (!user) return null;
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
              <MailCheck className="w-4 h-4" />
              <span>Email Verification Required</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 font-display">
              Verify your email address
            </h2>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[40px] shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">
          We require verified email ownership before granting access to hotel properties or pending invitations. Open the verification link sent to{' '}
          <span className="font-semibold text-slate-900">{user.email}</span>, then select Continue below.
        </p>

        {hasInviteLink && (
          <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-900">
            Once your email is verified, your pending property invitation will appear automatically so you can join your hotel team.
          </div>
        )}

        {infoMessage && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-900">
            {infoMessage}
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleCheckVerified()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-60 min-h-[48px]"
          >
            <RefreshCw className={`w-4 h-4 ${busyAction === 'check_verify' ? 'animate-spin' : ''}`} />
            <span>
              {busyAction === 'check_verify'
                ? 'Checking Verification...'
                : "I've Verified My Email — Continue"}
            </span>
          </button>

          <button
            type="button"
            disabled={verifyCooldown > 0 || busyAction !== null}
            onClick={() => void handleResendVerification()}
            className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
          >
            {busyAction === 'resend_verify'
              ? 'Sending Verification Email...'
              : verifyCooldown > 0
                ? `Resend Verification Email (${verifyCooldown}s)`
                : 'Resend Verification Email'}
          </button>
        </div>
      </div>
    );
  };

  const renderVerifiedWorkspace = () => {
    if (!user) return null;
    const providerSummary = [
      hasPasswordProvider(user) ? 'Email & Password' : null,
      hasGoogleProvider(user) ? 'Google' : null,
    ]
      .filter(Boolean)
      .join(' · ');

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-slate-900 truncate">
                {user.displayName || user.email}
              </span>
              {isPlatformOwner && (
                <span className="text-[11px] font-semibold text-[#0A192F] bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                  Platform Owner
                </span>
              )}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {user.email}
              {providerSummary ? ` · ${providerSummary}` : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[44px] shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* Existing Property Memberships */}
        {memberships.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Your Hotel Properties</h3>
            <div className="divide-y divide-slate-100">
              {memberships.map((m) => (
                <div key={m.hotelId} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{m.hotelName}</div>
                    <div className="text-xs text-slate-500">
                      {m.role.replace('_', ' ')} · {m.department}
                      {m.isDemo ? ' · Isolated Demo' : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onSelectHotel(m.hotelId)}
                    className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 min-h-[44px] shrink-0"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {inviteLinkNotice && inviteLinkNotice.state !== 'ready' && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs text-amber-950">
                <div className="font-semibold text-sm">
                  {inviteLinkNotice.state === 'expired'
                    ? 'This Property Invitation Has Expired'
                    : inviteLinkNotice.state === 'revoked'
                      ? 'This Property Invitation Was Revoked'
                      : inviteLinkNotice.state === 'accepted'
                        ? 'Invitation Already Accepted'
                        : 'Signed-In Account Does Not Match This Invitation'}
                </div>
                <p className="text-amber-900 leading-relaxed">
                  {inviteLinkNotice.state === 'expired'
                    ? 'Invitations expire after 7 days for security. Ask your Hotel Administrator to resend a fresh invitation from Team & Roles.'
                    : inviteLinkNotice.state === 'revoked'
                      ? 'A Hotel Administrator revoked this invitation. Contact your property administrator if you still need access.'
                      : inviteLinkNotice.state === 'accepted'
                        ? 'This invitation link has already been redeemed. Open your hotel property from "Your Hotel Properties" above.'
                        : `You are currently signed in as ${user.email}, which does not match this invitation or it is no longer available. Sign out and sign in using the exact email address that received your invitation.`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {inviteLinkNotice.state === 'email_mismatch' && (
                <button
                  type="button"
                  onClick={() => void signOut(auth)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0A192F] text-white text-xs font-semibold hover:bg-slate-800 min-h-[40px]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Switch Account</span>
                </button>
              )}
              {onDismissInviteNotice && (
                <button
                  type="button"
                  onClick={onDismissInviteNotice}
                  className="px-3.5 py-2 rounded-lg border border-amber-300 bg-white text-xs font-medium text-amber-900 hover:bg-amber-100 min-h-[40px]"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

        {/* Pending Invitations */}
        {pendingInvites.length > 0 && (
          <div className="bg-white border border-teal-200 rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-teal-800">
              <MailCheck className="w-4 h-4" />
              <h3 className="text-sm font-semibold">Pending Property Invitations</h3>
            </div>
            <div className="space-y-3">
              {pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {inv.hotelName}
                    </div>
                    <div className="text-xs text-slate-600">
                      Role: <span className="font-medium">{inv.role.replace('_', ' ')}</span> · Dept:{' '}
                      <span className="font-medium">{inv.department}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {inv.invitedByName ? `Invited by ${inv.invitedByName}` : 'Property team invitation'}
                      {inv.expiresAt ? ` · Expires ${formatShortDateTime(inv.expiresAt)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction === `invite_${inv.id}`}
                    onClick={() => void handleAcceptInvite(inv)}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 min-h-[44px] shrink-0"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{busyAction === `invite_${inv.id}` ? 'Joining...' : 'Join Property'}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Isolated Demonstration Environment */}
        <div className="bg-[#0A192F] text-white rounded-2xl p-6 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300">
                <FlaskConical className="w-4 h-4" />
                <span>Demonstration Environment</span>
              </div>
              <h3 className="text-base font-bold font-display">
                Grand Harbor Hotel (Sample Data)
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Explore RenTrack immediately with fictional guests, sample packages, lost &amp; found photos, storage locations, and analytics. Completely isolated from live properties and resettable anytime.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleLaunchDemo()}
            className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-500 disabled:opacity-50 transition-colors min-h-[44px]"
          >
            {busyAction === 'demo' ? 'Preparing Demo Property...' : 'Launch Isolated Demo Hotel'}
          </button>
        </div>

        {/* Create New Live Hotel Property (Subject to Platform Onboarding Authorization) */}
        {canOnboardLiveProperty ? (
          <form
            onSubmit={(e) => void handleCreateProperty(e)}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0A192F]" />
              <h3 className="text-sm font-semibold text-slate-900">
                Register a New Live Hotel Property
              </h3>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hotel Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={hotelName}
                  onChange={(e) => setHotelName(e.target.value)}
                  placeholder="e.g., Harborview Inn & Suites"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Property Address
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, City, State / Country"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Time Zone</label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Your Department
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busyAction !== null || !hotelName.trim()}
              className="w-full px-4 py-2.5 rounded-lg bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors min-h-[44px]"
            >
              {busyAction === 'create_hotel' ? 'Creating Property...' : 'Create Property as Hotel Admin'}
            </button>
          </form>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Shield className="w-4 h-4 text-teal-700 shrink-0" />
              <span>Authorized Property Access Required</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your RenTrack account is verified, but creating new live hotel properties is currently managed by the Platform Owner. To join an existing hotel, ask your Hotel Administrator to send an invitation to <span className="font-medium text-slate-900">{user.email}</span>, or explore the isolated demonstration hotel above.
            </p>
          </div>
        )}
      </div>
    );
  };

  const renderRightContent = () => {
    if (authMode === 'confirm-reset' || authMode === 'verify-action') {
      return renderAuthActionCards();
    }
    if (!user) {
      return renderUnauthenticatedForm();
    }
    if (!user.emailVerified) {
      return renderEmailVerificationGate();
    }
    return renderVerifiedWorkspace();
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12 items-stretch">
      {/* Left Architectural Brand Column */}
      <div className="lg:col-span-6 relative bg-[#0A192F] text-white flex flex-col justify-between overflow-hidden min-h-[260px] lg:min-h-screen">
        <img
          src={LOGIN_LOBBY_IMG}
          alt="Modern hotel concierge reception desk"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-40"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A192F] via-[#0A192F]/80 to-[#0A192F]/60" />

        <div className="relative z-10 p-6 sm:p-10 flex items-center justify-between">
          <div>
            <div className="text-xl font-bold tracking-tight font-display">RenTrack</div>
            <div className="text-xs text-teal-300 mt-0.5">by Team AIN · Capture. Track. Return.</div>
          </div>
          <PWAInstallButton variant="compact" />
        </div>

        <div className="relative z-10 p-6 sm:p-10 max-w-xl space-y-5">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance font-display">
            Eliminate paper package logs and lost &amp; found binders.
          </h1>
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
            Built for hotel front desk, concierge, receiving, and housekeeping teams. Capture shipping labels and found items in seconds with full chain-of-custody accountability.
          </p>
          <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-white/15 text-xs text-slate-200">
            <div className="space-y-1">
              <div className="font-semibold text-white">AI Label Intake</div>
              <div className="text-slate-300">Barcode + Gemini extraction with manual fallback</div>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-white">Property Isolation</div>
              <div className="text-slate-300">Separate encrypted records per hotel</div>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-white">Full Audit Trail</div>
              <div className="text-slate-300">Employee, storage move, and release tracking</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Interactive Auth / Property Workspace Column */}
      <div className="lg:col-span-6 flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-lg space-y-6">{renderRightContent()}</div>
      </div>
    </div>
  );
};
