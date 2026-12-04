import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { provisionOrResetDemoHotel } from '../lib/demoData';
import {
  auth,
  formatShortDateTime,
  toDate,
  getFriendlyErrorMessage,
  hasGoogleProvider,
  hasPasswordProvider,
  linkEmailPasswordToCurrentUser,
  reauthenticateWithGoogleForCurrentUser,
  requestPasswordReset,
} from '../lib/firebase';
import {
  hasCachedGmailAuthorization,
  isGmailOAuthConfigured,
  requestGmailSendAuthorization,
} from '../lib/gmailAuth';
import {
  buildGmailComposeFallbackUrl,
  buildInvitationLink,
  getPublishedAppBaseUrl,
  DEFAULT_PLATFORM_ONBOARDING,
  getEffectiveInviteStatus,
  inviteEmployeeToHotel,
  isValidEmployeeEmail,
  resendEmployeeInvitation,
  revokeEmployeeInvitation,
  savePlatformOnboardingSettings,
  saveStorageLocation,
  updateEmployeeAccount,
  updateHotelConfiguration,
} from '../lib/hotelService';
import type {
  AIModelId,
  EmployeeInvite,
  EmployeeRecord,
  HotelProperty,
  PlatformOnboardingSettings,
  StorageLocation,
  UserRole,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  user?: User | null;
  hotel: HotelProperty;
  employee: EmployeeRecord;
  effectiveRole: UserRole;
  isPlatformOwner?: boolean;
  platformOnboarding?: PlatformOnboardingSettings;
  employees: EmployeeRecord[];
  invites: EmployeeInvite[];
  storageLocations: StorageLocation[];
  publicAppUrl?: string;
  gmailOAuthConfigured?: boolean;
  simulateOutage: boolean;
  onToggleOutage: (val: boolean) => void;
  onDemoProvisioningChange?: (active: boolean) => void;
  onAuthRefresh?: () => Promise<void>;
  onSignOut: () => void;
}

type InviteConfirmState =
  | {
      mode: 'create';
      email: string;
      displayName: string;
      role: UserRole;
      department: string;
    }
  | {
      mode: 'resend';
      invite: EmployeeInvite;
    };

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  hotel,
  employee,
  effectiveRole,
  isPlatformOwner = false,
  platformOnboarding = DEFAULT_PLATFORM_ONBOARDING,
  employees,
  invites,
  storageLocations,
  publicAppUrl,
  gmailOAuthConfigured,
  simulateOutage,
  onToggleOutage,
  onDemoProvisioningChange,
  onAuthRefresh,
  onSignOut,
}) => {
  const isAdmin = effectiveRole === 'hotel_admin';
  const currentUser = user ?? auth.currentUser;
  const passwordLinked = hasPasswordProvider(currentUser);
  const googleLinked = hasGoogleProvider(currentUser);
  const publicLinkAvailable = Boolean(getPublishedAppBaseUrl(publicAppUrl));
  const gmailSendSupported = Boolean(publicAppUrl) && isGmailOAuthConfigured() && gmailOAuthConfigured !== false;
  const gmailAuthorizedInSession = hasCachedGmailAuthorization(employee.email);

  const [tab, setTab] = useState<'property' | 'locations' | 'team' | 'ai' | 'account' | 'platform'>(
    'property'
  );

  // Archival is a read-only roster classification; access remains deactivated.
  const [employeeFilter, setEmployeeFilter] = useState<'active' | 'inactive' | 'archived'>('active');
  const [inviteFilter, setInviteFilter] = useState<'pending' | 'recent' | 'archived'>('pending');
  const [rosterSearch, setRosterSearch] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    setEmployeeFilter('active');
    setInviteFilter('pending');
    setRosterSearch('');
  }, [hotel.id]);
  const daysSince = (value: unknown) => {
    const date = toDate(value);
    return date ? Math.max(0, Math.floor((nowMs - date.getTime()) / 86400000)) : null;
  };
  const employeeGroup = (emp: EmployeeRecord) => {
    if (emp.status === 'active') return 'active';
    const age = daysSince(emp.deactivatedAt);
    return age !== null && age >= 90 ? 'archived' : 'inactive';
  };
  const inviteGroup = (inv: EmployeeInvite) => {
    const status = getEffectiveInviteStatus(inv, nowMs);
    if (status === 'pending') return 'pending';
    const age = daysSince(status === 'accepted' ? inv.acceptedAt : status === 'revoked' ? inv.revokedAt : inv.expiresAt);
    return age !== null && age >= 30 ? 'archived' : 'recent';
  };
  const employeeGroups = {
    active: employees.filter(e => employeeGroup(e) === 'active'),
    inactive: employees.filter(e => employeeGroup(e) === 'inactive'),
    archived: employees.filter(e => employeeGroup(e) === 'archived'),
  };
  const inviteGroups = {
    pending: invites.filter(i => inviteGroup(i) === 'pending'),
    recent: invites.filter(i => inviteGroup(i) === 'recent'),
    archived: invites.filter(i => inviteGroup(i) === 'archived'),
  };
  const visibleEmployees = employeeGroups[employeeFilter].filter(e =>
    [e.displayName, e.email, e.department, e.role].some(value => value.toLowerCase().includes(rosterSearch.trim().toLowerCase()))
  );
  // Property settings state
  const [hotelName, setHotelName] = useState(hotel.name);
  const [address, setAddress] = useState(hotel.address);
  const [timezone, setTimezone] = useState(hotel.timezone);
  const [deptsText, setDeptsText] = useState(hotel.departments.join(', '));
  const [catsText, setCatsText] = useState(hotel.itemCategories.join(', '));
  const [defaultRetention, setDefaultRetention] = useState(hotel.defaultRetentionDays);
  const [signatureReq, setSignatureReq] = useState(hotel.signatureRequiredForRelease);
  const [notifEnabled, setNotifEnabled] = useState(hotel.notificationEmailEnabled);

  // Storage location form
  const [locName, setLocName] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locZone, setLocZone] = useState('Front Desk');
  const [locRestricted, setLocRestricted] = useState(false);

  // Invite form & confirmation modal state
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<UserRole>('associate');
  const [invDept, setInvDept] = useState(hotel.departments[0] ?? 'Front Desk');
  const [inviteBusyId, setInviteBusyId] = useState<string | null>(null);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [confirmInvite, setConfirmInvite] = useState<InviteConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [lastFallbackInviteId, setLastFallbackInviteId] = useState<string | null>(null);

  // AI Settings
  const [aiModel, setAiModel] = useState<AIModelId>(hotel.aiModel);
  const [aiLimit, setAiLimit] = useState(hotel.aiMonthlyLimit);
  const [aiEnabled, setAiEnabled] = useState(hotel.aiEnabled);

  // Account & Sign-In credential linking state
  const [linkPassword, setLinkPassword] = useState('');
  const [linkConfirmPassword, setLinkConfirmPassword] = useState('');
  const [showLinkPassword, setShowLinkPassword] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [requiresRecentLogin, setRequiresRecentLogin] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  // Platform Owner governance state
  const [liveOnboardingEnabled, setLiveOnboardingEnabled] = useState(
    platformOnboarding.liveOnboardingEnabled
  );
  const [requireAdminApproval, setRequireAdminApproval] = useState(
    platformOnboarding.requireAdminApprovalForNewHotels
  );
  const [allowedEmailsText, setAllowedEmailsText] = useState(
    platformOnboarding.allowedAdminEmails.join(', ')
  );
  const [subscriptionBillingActive, setSubscriptionBillingActive] = useState(
    platformOnboarding.subscriptionBillingActive
  );
  const [defaultTrialDays, setDefaultTrialDays] = useState(platformOnboarding.defaultTrialDays);
  const [platformBusy, setPlatformBusy] = useState(false);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setHotelName(hotel.name);
    setAddress(hotel.address);
    setTimezone(hotel.timezone);
    setDeptsText(hotel.departments.join(', '));
    setCatsText(hotel.itemCategories.join(', '));
    setDefaultRetention(hotel.defaultRetentionDays);
    setSignatureReq(hotel.signatureRequiredForRelease);
    setNotifEnabled(hotel.notificationEmailEnabled);
    setAiModel(hotel.aiModel);
    setAiLimit(hotel.aiMonthlyLimit);
    setAiEnabled(hotel.aiEnabled);
    setInvDept(hotel.departments[0] ?? 'Front Desk');
  }, [hotel]);

  useEffect(() => {
    setLiveOnboardingEnabled(platformOnboarding.liveOnboardingEnabled);
    setRequireAdminApproval(platformOnboarding.requireAdminApprovalForNewHotels);
    setAllowedEmailsText(platformOnboarding.allowedAdminEmails.join(', '));
    setSubscriptionBillingActive(platformOnboarding.subscriptionBillingActive);
    setDefaultTrialDays(platformOnboarding.defaultTrialDays);
  }, [platformOnboarding]);

  const showNotice = (msg: string) => {
    setStatusMsg(msg);
    setWarningMsg(null);
    setErrorMsg(null);
  };

  const showWarning = (msg: string) => {
    setWarningMsg(msg);
    setStatusMsg(null);
    setErrorMsg(null);
  };

  const handleSaveProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const departments = deptsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const itemCategories = catsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await updateHotelConfiguration({
        hotel,
        actor: employee,
        updates: {
          name: hotelName,
          address,
          timezone,
          departments: departments.length > 0 ? departments : hotel.departments,
          itemCategories: itemCategories.length > 0 ? itemCategories : hotel.itemCategories,
          defaultRetentionDays: defaultRetention,
          signatureRequiredForRelease: signatureReq,
          notificationEmailEnabled: notifEnabled,
        },
      });
      showNotice('Property configuration and retention policies saved.');
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to save property settings right now.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await updateHotelConfiguration({
        hotel,
        actor: employee,
        updates: {
          aiModel,
          aiMonthlyLimit: aiLimit,
          aiEnabled,
        },
      });
      showNotice('AI model and monthly usage guardrails updated.');
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to save AI settings right now.'));
    } finally {
      setBusy(false);
    }
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || busy || !locName.trim() || !locCode.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await saveStorageLocation({
        hotelId: hotel.id,
        actor: employee,
        name: locName.trim(),
        code: locCode.trim().toUpperCase(),
        zone: locZone,
        isRestricted: locRestricted,
        active: true,
      });
      setLocName('');
      setLocCode('');
      setLocRestricted(false);
      showNotice('Storage location added with QR label identifier.');
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to add storage location right now.'));
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || busy || confirmBusy) return;
    const submittedEmail = invEmail.trim().toLowerCase();
    setStatusMsg(null);
    setWarningMsg(null);
    setErrorMsg(null);

    if (!isValidEmployeeEmail(submittedEmail)) {
      setErrorMsg('Please enter a valid employee email address.');
      return;
    }

    const activeMatch = employees.find(
      (emp) => emp.email.trim().toLowerCase() === submittedEmail && emp.status === 'active'
    );
    if (activeMatch) {
      setErrorMsg('An active employee account already exists for this email address.');
      return;
    }

    setConfirmError(null);
    setConfirmInvite({
      mode: 'create',
      email: submittedEmail,
      displayName: invName.trim(),
      role: invRole,
      department: invDept,
    });
  };

  const handleResendInvite = (inv: EmployeeInvite) => {
    if (!isAdmin || busy || inviteBusyId || confirmBusy) return;
    setStatusMsg(null);
    setWarningMsg(null);
    setErrorMsg(null);
    setConfirmError(null);
    setConfirmInvite({
      mode: 'resend',
      invite: inv,
    });
  };

  const persistInviteAction = async (
    target: InviteConfirmState,
    options: { gmailAccessToken?: string; skipEmailDelivery?: boolean }
  ) => {
    if (target.mode === 'create') {
      const result = await inviteEmployeeToHotel({
        hotel,
        actor: employee,
        email: target.email,
        displayName: target.displayName,
        role: target.role,
        department: target.department,
        existingEmployees: employees,
        existingInvites: invites,
        gmailAccessToken: options.gmailAccessToken,
        skipEmailDelivery: options.skipEmailDelivery,
        publicAppUrl,
      });
      setInvEmail('');
      setInvName('');
      return {
        inviteId: result.inviteId,
        reusedExisting: result.reusedExisting,
        delivery: result.delivery,
        email: target.email,
      };
    }

    const result = await resendEmployeeInvitation({
      hotel,
      actor: employee,
      invite: target.invite,
      gmailAccessToken: options.gmailAccessToken,
      skipEmailDelivery: options.skipEmailDelivery,
      publicAppUrl,
    });
    return {
      inviteId: result.inviteId,
      reusedExisting: true,
      delivery: result.delivery,
      email: target.invite.email,
    };
  };

  const handleConfirmSendViaGmail = async () => {
    if (!confirmInvite || confirmBusy) return;
    // Call OAuth popup synchronously at start of click handler to prevent popup blockers
    const authPromise = requestGmailSendAuthorization(employee.email);
    setConfirmBusy(true);
    setConfirmError(null);

    try {
      const authRes = await authPromise;

      if (authRes.status === 'mismatch') {
        setConfirmError(authRes.message);
        return;
      }

      if (authRes.status === 'declined' || authRes.status === 'unavailable') {
        const saved = await persistInviteAction(confirmInvite, { skipEmailDelivery: true });
        setConfirmInvite(null);
        setLastFallbackInviteId(saved.inviteId);
        showWarning(
          `${authRes.message} Invitation saved for ${saved.email} without sending an email—use "Open in Gmail" or "Copy Invitation Link" below.`
        );
        return;
      }

      const result = await persistInviteAction(confirmInvite, {
        gmailAccessToken: authRes.accessToken,
      });
      setConfirmInvite(null);

      if (result.delivery.delivered) {
        setLastFallbackInviteId(null);
        const sender = result.delivery.senderEmail || authRes.senderEmail;
        showNotice(
          confirmInvite.mode === 'resend'
            ? `Invitation email resent to ${result.email} from ${sender}.`
            : result.reusedExisting
              ? `Updated pending invitation and sent email to ${result.email} from ${sender}.`
              : `Invitation created and email sent to ${result.email} from ${sender}.`
        );
      } else {
        setLastFallbackInviteId(result.inviteId);
        showWarning(
          `Invitation saved for ${result.email}, but Gmail delivery failed (${
            result.delivery.error || 'Gmail API error'
          }). Use "Open in Gmail" or "Copy Invitation Link" below.`
        );
      }
    } catch (err) {
      setConfirmError(
        getFriendlyErrorMessage(err, 'Unable to process employee invitation right now.')
      );
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleSaveManualFallback = async () => {
    if (!confirmInvite || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError(null);
    try {
      const saved = await persistInviteAction(confirmInvite, { skipEmailDelivery: true });
      setConfirmInvite(null);
      setLastFallbackInviteId(saved.inviteId);
      showWarning(
        `Invitation saved for ${saved.email}. No email was sent automatically. ${publicLinkAvailable ? 'Use "Open in Gmail" or "Copy Invitation Link" below.' : 'Publish RenTrack before sharing the invitation.'}`
      );
    } catch (err) {
      setConfirmError(getFriendlyErrorMessage(err, 'Unable to save invitation right now.'));
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleCopyInviteLink = async (inv: EmployeeInvite) => {
    const link = buildInvitationLink(hotel.id, inv.id, publicAppUrl);
    if (!link) { showWarning('Publish RenTrack and open the public app before sharing an invitation link.'); return; }
    try {
      await navigator.clipboard.writeText(link);
      setCopiedInviteId(inv.id);
      setTimeout(() => setCopiedInviteId((curr) => (curr === inv.id ? null : curr)), 2500);
    } catch {
      showWarning(`Copy the invitation link manually: ${link}`);
    }
  };

  const handleRevokeInvite = async (inv: EmployeeInvite) => {
    if (!isAdmin || busy || inviteBusyId) return;
    setInviteBusyId(inv.id);
    setErrorMsg(null);
    try {
      await revokeEmployeeInvitation({
        hotelId: hotel.id,
        actor: employee,
        invite: inv,
      });
      showNotice(`Invitation for ${inv.email} has been revoked.`);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to revoke invitation right now.'));
    } finally {
      setInviteBusyId(null);
    }
  };

  const handleResetDemo = async () => {
    if (!hotel.isDemo || busy) return;
    setBusy(true);
    setErrorMsg(null);
    onDemoProvisioningChange?.(true);
    try {
      await provisionOrResetDemoHotel({
        uid: employee.uid,
        email: employee.email,
        displayName: employee.displayName,
      });
      showNotice('Demonstration hotel data reset to clean baseline.');
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to reset demonstration data right now.'));
    } finally {
      onDemoProvisioningChange?.(false);
      setBusy(false);
    }
  };

  const handleLinkPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (linkBusy || passwordLinked) return;
    setStatusMsg(null);
    setWarningMsg(null);
    setErrorMsg(null);
    setRequiresRecentLogin(false);

    if (linkPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters long.');
      return;
    }
    if (linkPassword !== linkConfirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setLinkBusy(true);
    try {
      await linkEmailPasswordToCurrentUser(linkPassword);
      await onAuthRefresh?.();
      setLinkPassword('');
      setLinkConfirmPassword('');
      showNotice(
        `Email & Password sign-in is now linked to ${employee.email}. Your UID, hotel memberships, and audit history are preserved.`
      );
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'auth/requires-recent-login') {
        setRequiresRecentLogin(true);
        showWarning(
          'Your Google sign-in session needs a quick confirmation before adding a password. Click "Re-verify Google & Link Password" below.'
        );
      } else {
        setErrorMsg(getFriendlyErrorMessage(err, 'Unable to link password right now.'));
      }
    } finally {
      setLinkBusy(false);
    }
  };

  const handleReauthAndLinkPassword = async () => {
    if (linkBusy || passwordLinked) return;
    if (linkPassword.length < 6 || linkPassword !== linkConfirmPassword) {
      setErrorMsg('Enter and confirm your new password (at least 6 characters) before re-verifying.');
      return;
    }
    // Initiate popup synchronously on click to avoid browser popup blockers
    const reauthPromise = reauthenticateWithGoogleForCurrentUser();
    setLinkBusy(true);
    setErrorMsg(null);
    setWarningMsg(null);
    try {
      await reauthPromise;
      await linkEmailPasswordToCurrentUser(linkPassword);
      await onAuthRefresh?.();
      setRequiresRecentLogin(false);
      setLinkPassword('');
      setLinkConfirmPassword('');
      showNotice(
        `Google session re-verified and Email & Password sign-in linked to ${employee.email}.`
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to verify your Google session right now.'));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleSendSelfPasswordReset = async () => {
    if (!currentUser?.email || resetBusy) return;
    setResetBusy(true);
    setErrorMsg(null);
    setWarningMsg(null);
    try {
      await requestPasswordReset(currentUser.email, publicAppUrl);
      showNotice(`Password reset link sent to ${currentUser.email}.`);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to send password reset email right now.'));
    } finally {
      setResetBusy(false);
    }
  };

  const handleSavePlatformGovernance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPlatformOwner || platformBusy) return;
    setPlatformBusy(true);
    setErrorMsg(null);
    setWarningMsg(null);
    try {
      const parsedEmails = allowedEmailsText
        .split(/[\n,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      await savePlatformOnboardingSettings({
        actorUid: employee.uid,
        liveOnboardingEnabled,
        requireAdminApprovalForNewHotels: requireAdminApproval,
        allowedAdminEmails: parsedEmails,
        subscriptionBillingActive,
        defaultTrialDays,
      });
      showNotice('Platform onboarding governance policy updated.');
    } catch (err) {
      setErrorMsg(
        getFriendlyErrorMessage(err, 'Unable to update platform governance policy right now.')
      );
    } finally {
      setPlatformBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Property Administration &amp; Settings
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isAdmin
              ? 'Configure hotel policies, storage locations, team roles, and AI usage controls.'
              : 'View property policies and manage your RenTrack session.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px]"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {!isAdmin && (
        <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 flex items-center gap-2">
          <Shield className="w-4 h-4 text-slate-600 shrink-0" />
          <span>
            You are signed in with <strong>{effectiveRole.replace('_', ' ')}</strong> permissions. Property configuration, employee invites, and AI policy edits are restricted to Hotel Administrators.
          </span>
        </div>
      )}

      {statusMsg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs font-medium text-emerald-900">
          {statusMsg}
        </div>
      )}
      {warningMsg && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-medium text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>{warningMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
          {errorMsg}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setTab('property')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[44px] ${
            tab === 'property' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Property &amp; Policies</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('locations')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[44px] ${
            tab === 'locations' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>Storage Locations</span>
        </button>
        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setTab('team')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[44px] ${
                tab === 'team' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Team &amp; Roles</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('ai')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[44px] ${
                tab === 'ai' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>AI &amp; Platform</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setTab('account')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[44px] ${
            tab === 'account' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          <span>Account &amp; Sign-In</span>
        </button>
        {isPlatformOwner && (
          <button
            type="button"
            onClick={() => setTab('platform')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[44px] ${
              tab === 'platform' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Platform Governance</span>
          </button>
        )}
      </div>

      {/* Tab 1: Property & Retention Policies */}
      {tab === 'property' && (
        <form
          onSubmit={(e) => void handleSaveProperty(e)}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 max-w-3xl"
        >
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Hotel Name</label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={140}
                value={hotelName}
                onChange={(e) => setHotelName(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50 min-h-[44px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Address</label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={300}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50 min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Time Zone</label>
              <input
                type="text"
                disabled={!isAdmin}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50 min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Default Lost &amp; Found Retention (Days)
              </label>
              <input
                type="number"
                min={7}
                max={730}
                disabled={!isAdmin}
                value={defaultRetention}
                onChange={(e) => setDefaultRetention(Number(e.target.value) || 90)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums disabled:bg-slate-50 min-h-[44px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Departments (Comma-Separated)
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={deptsText}
                onChange={(e) => setDeptsText(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50 min-h-[44px]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Lost &amp; Found Categories (Comma-Separated)
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                value={catsText}
                onChange={(e) => setCatsText(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50 min-h-[44px]"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={signatureReq}
                onChange={(e) => setSignatureReq(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300"
              />
              <span>Require recipient digital signature when releasing packages or found items</span>
            </label>
            <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={notifEnabled}
                onChange={(e) => setNotifEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300"
              />
              <span>Enable guest notification workflow readiness (future PMS/email integration)</span>
            </label>
          </div>

          {isAdmin && (
            <div className="pt-2">
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
              >
                {busy ? 'Saving...' : 'Save Property Configuration'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* Tab 2: Storage Locations */}
      {tab === 'locations' && (
        <div className="space-y-6 max-w-4xl">
          {isAdmin && (
            <form
              onSubmit={(e) => void handleAddLocation(e)}
              className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-900">Add Storage Location</h2>
              <div className="grid sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Location Name (e.g. Shelf C-02)"
                  value={locName}
                  onChange={(e) => setLocName(e.target.value)}
                  className="sm:col-span-2 px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  required
                  placeholder="Code (LOC-FD-C2)"
                  value={locCode}
                  onChange={(e) => setLocCode(e.target.value)}
                  className="px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                />
                <input
                  type="text"
                  required
                  placeholder="Zone"
                  value={locZone}
                  onChange={(e) => setLocZone(e.target.value)}
                  className="px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={locRestricted}
                    onChange={(e) => setLocRestricted(e.target.checked)}
                    className="w-4 h-4 rounded"
                  />
                  <span>Restricted Access (Valuables Safe / Security Office)</span>
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 min-h-[40px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Location</span>
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="divide-y divide-slate-100">
              {storageLocations.map((loc) => (
                <div
                  key={loc.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{loc.name}</span>
                      <span className="text-xs font-mono text-slate-500">{loc.code}</span>
                      {loc.isRestricted && (
                        <span className="text-xs font-semibold text-amber-700">· Restricted</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5 font-mono">
                      <QrCode className="w-3.5 h-3.5 text-slate-400" />
                      <span>{loc.qrPayload}</span>
                    </div>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        void saveStorageLocation({
                          hotelId: hotel.id,
                          actor: employee,
                          existing: loc,
                          name: loc.name,
                          code: loc.code,
                          zone: loc.zone,
                          isRestricted: loc.isRestricted,
                          active: !loc.active,
                        }).catch((err) =>
                          setErrorMsg(getFriendlyErrorMessage(err, 'Unable to update storage location.'))
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[36px] shrink-0"
                    >
                      {loc.active ? 'Active (Deactivate)' : 'Inactive (Reactivate)'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Team & Roles (Admin Only) */}
      {tab === 'team' && isAdmin && (
        <div className="space-y-6 max-w-4xl">
          <form
            onSubmit={(e) => void handleInvite(e)}
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Invite Employee Account</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Send invitations directly from your Google account ({employee.email}) with on-demand Gmail permission, or use Open in Gmail / Copy Link fallbacks (7-day expiry). Invited employees can sign in with Email &amp; Password (any Microsoft 365 or corporate domain) or Google.
                </p>
              </div>
              {gmailSendSupported && gmailAuthorizedInSession && (
                <span className="text-[11px] font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md shrink-0">
                  Gmail ready for {employee.email}
                </span>
              )}
            </div>
            {!publicLinkAvailable && <p className="text-xs text-amber-800">You can save invitations now. Publish RenTrack and open the public app before sharing them.</p>}
            {publicLinkAvailable && !publicAppUrl && <p className="text-xs text-amber-800">Use Copy Invitation Link or Open in Gmail from this published page. Automatic sending needs a public URL supplied by the hosting platform.</p>}
            <div className="grid sm:grid-cols-5 gap-3">
              <input
                type="email"
                required
                placeholder="Employee Work Email (M365, Google, etc.) *"
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                className="sm:col-span-2 px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
              />
              <input
                type="text"
                maxLength={120}
                placeholder="Full Name (Optional)"
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                className="px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
              />
              <select
                value={invRole}
                onChange={(e) => setInvRole(e.target.value as UserRole)}
                className="px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
              >
                <option value="associate">Associate</option>
                <option value="manager">Manager</option>
                <option value="hotel_admin">Hotel Administrator</option>
              </select>
              <select
                value={invDept}
                onChange={(e) => setInvDept(e.target.value)}
                className="px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
              >
                {hotel.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 min-h-[40px]"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{busy ? 'Sending Invite...' : 'Send Property Invite'}</span>
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 text-xs font-semibold text-slate-600">
              Property Accounts
              <div className="flex flex-wrap gap-2 mt-3">
                {(['active', 'inactive', 'archived'] as const).map(group => (
                  <button key={group} type="button" aria-pressed={employeeFilter === group} onClick={() => setEmployeeFilter(group)} className={`px-3 py-2 rounded-lg border text-xs ${employeeFilter === group ? 'bg-teal-50 border-teal-300 text-teal-800' : 'bg-white border-slate-200'}`}>
                    {group === 'active' ? 'Active' : group === 'inactive' ? 'Deactivated' : 'Archived'} ({employeeGroups[group].length})
                  </button>
                ))}
              </div>
              <input aria-label="Search property accounts" value={rosterSearch} onChange={e => setRosterSearch(e.target.value)} placeholder="Search name, email, or department" className="mt-3 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
              <p className="mt-2 font-normal">Deactivated accounts move to Archived after 90 days. No records or global accounts are deleted.</p>
            </div>
            <div className="divide-y divide-slate-100">
              {visibleEmployees.length === 0 && <p className="p-4 text-sm text-slate-500">No accounts in this view.</p>}
              {visibleEmployees.map((emp) => (
                <div
                  key={emp.uid}
                  className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{emp.displayName}</div>
                    <div className="text-xs text-slate-500">
                      {emp.email} · {emp.department} · {employeeGroup(emp) === 'archived' ? 'archived (access deactivated)' : emp.status}
                      {emp.status === 'deactivated' && (
                        <div className="mt-1">{daysSince(emp.deactivatedAt) === null ? 'Deactivation date unknown (legacy record)' : `Deactivated ${daysSince(emp.deactivatedAt)} days ago · ${formatShortDateTime(emp.deactivatedAt)}`}
                          {daysSince(emp.deactivatedAt) !== null && daysSince(emp.deactivatedAt)! >= 365 && ' · Retention review eligible'}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={emp.role}
                      disabled={emp.uid === employee.uid || emp.status !== 'active'}
                      onChange={(e) =>
                        void updateEmployeeAccount({
                          hotelId: hotel.id,
                          actor: employee,
                          target: emp,
                          role: e.target.value as UserRole,
                          department: emp.department,
                          status: emp.status,
                        }).catch((err) =>
                          setErrorMsg(getFriendlyErrorMessage(err, 'Unable to update employee role.'))
                        )
                      }
                      aria-label={`Role for ${emp.displayName}`}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white disabled:opacity-60"
                    >
                      <option value="associate">Associate</option>
                      <option value="manager">Manager</option>
                      <option value="hotel_admin">Hotel Admin</option>
                    </select>
                    {emp.uid !== employee.uid && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateEmployeeAccount({
                            hotelId: hotel.id,
                            actor: employee,
                            target: emp,
                            role: emp.role,
                            department: emp.department,
                            status: emp.status === 'active' ? 'deactivated' : 'active',
                          }).catch((err) =>
                            setErrorMsg(getFriendlyErrorMessage(err, 'Unable to update employee access.'))
                          )
                        }
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {emp.status === 'active' ? 'Deactivate' : 'Reactivate'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {invites.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-100 text-xs font-semibold text-slate-600">
                Property Invitations
                <div className="flex flex-wrap gap-2 mt-3">
                  {(['pending', 'recent', 'archived'] as const).map(group => (
                    <button key={group} type="button" aria-pressed={inviteFilter === group} onClick={() => setInviteFilter(group)} className={`px-3 py-2 rounded-lg border text-xs ${inviteFilter === group ? 'bg-teal-50 border-teal-300 text-teal-800' : 'bg-white border-slate-200'}`}>
                      {group === 'pending' ? 'Pending' : group === 'recent' ? 'Recent history' : 'Archived'} ({inviteGroups[group].length})
                    </button>
                  ))}
                </div>
                <p className="mt-2 font-normal">Completed or expired invitations move to Archived after 30 days.</p>
              </div>
              <div className="divide-y divide-slate-100">
                {inviteGroups[inviteFilter].length === 0 && <p className="p-4 text-sm text-slate-500">No invitations in this view.</p>}
                {inviteGroups[inviteFilter].map((inv) => {
                  const effectiveStatus = getEffectiveInviteStatus(inv, nowMs);
                  const deliveryStatus = inv.emailDeliveryStatus ?? 'not_sent';
                  const isInviteBusy = inviteBusyId === inv.id;
                  const canManagePending =
                    effectiveStatus === 'pending' || effectiveStatus === 'expired';
                  const isHighlightedFallback = lastFallbackInviteId === inv.id;

                  const gmailComposeHref = buildGmailComposeFallbackUrl({
                    toEmail: inv.email,
                    recipientDisplayName: inv.displayName,
                    hotelId: hotel.id,
                    hotelName: hotel.name,
                    department: inv.department,
                    role: inv.role,
                    inviterName: inv.invitedByName || employee.displayName,
                    inviteId: inv.id,
                    publicAppUrl,
                  });

                  const acceptanceClass =
                    effectiveStatus === 'accepted'
                      ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                      : effectiveStatus === 'revoked'
                        ? 'text-slate-600 bg-slate-100 border-slate-200'
                        : effectiveStatus === 'expired'
                          ? 'text-amber-800 bg-amber-50 border-amber-200'
                          : 'text-teal-800 bg-teal-50 border-teal-200';

                  const deliveryLabel =
                    deliveryStatus === 'sent'
                      ? inv.senderEmail
                        ? `Email Sent (${inv.senderEmail})`
                        : 'Email Sent'
                      : deliveryStatus === 'failed'
                        ? 'Email Delivery Failed'
                        : 'Email Not Sent';

                  const deliveryClass =
                    deliveryStatus === 'sent'
                      ? 'text-emerald-700'
                      : deliveryStatus === 'failed'
                        ? 'text-amber-800'
                        : 'text-slate-500';

                  return (
                    <div
                      key={inv.id}
                      className={`p-4 flex flex-col gap-3 ${
                        isHighlightedFallback ? 'bg-amber-50/40' : ''
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {inv.displayName ? `${inv.displayName} (${inv.email})` : inv.email}
                            </span>
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border capitalize ${acceptanceClass}`}
                            >
                              Invite: {effectiveStatus}
                            </span>
                            <span className={`text-[11px] font-semibold ${deliveryClass}`}>
                              · {deliveryLabel}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600">
                            Role: <span className="font-medium">{inv.role.replace('_', ' ')}</span> · Dept:{' '}
                            <span className="font-medium">{inv.department}</span>
                            {inv.invitedByName ? ` · Invited by ${inv.invitedByName}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4 gap-y-1">
                            <span>Created: {formatShortDateTime(inv.createdAt)}</span>
                            <span>
                              Last email attempt: {formatShortDateTime(inv.lastEmailAttemptAt)}
                              {typeof inv.emailAttemptCount === 'number' && inv.emailAttemptCount > 0
                                ? ` (${inv.emailAttemptCount})`
                                : ''}
                            </span>
                            {inv.expiresAt ? (
                              <span>Expires: {formatShortDateTime(inv.expiresAt)}</span>
                            ) : null}
                          </div>
                          {inv.emailDeliveryError && deliveryStatus !== 'sent' && (
                            <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                              {inv.emailDeliveryError}
                            </div>
                          )}
                        </div>

                        {canManagePending && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                              type="button"
                              disabled={isInviteBusy || confirmBusy}
                              onClick={() => handleResendInvite(inv)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A192F] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[34px]"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${isInviteBusy ? 'animate-spin' : ''}`} />
                              <span>{deliveryStatus === 'sent' ? 'Resend Invitation' : 'Send via Gmail'}</span>
                            </button>
                            {gmailComposeHref && <a
                              href={gmailComposeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-800 hover:bg-teal-100 min-h-[34px]"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open in Gmail</span>
                            </a>}
                            <button
                              type="button"
                              disabled={!publicLinkAvailable}
                              onClick={() => void handleCopyInviteLink(inv)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[34px]"
                            >
                              {copiedInviteId === inv.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span className="text-emerald-700">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy Invitation Link</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isInviteBusy}
                              onClick={() => void handleRevokeInvite(inv)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-white text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 min-h-[34px]"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>Revoke Invitation</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Explicit Confirmation Dialog Before Sending Invitation Email via Admin's Gmail */}
          {confirmInvite && (
            <div
              className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-invite-title"
            >
              <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-6 space-y-4 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 id="confirm-invite-title" className="text-base font-bold text-slate-900">
                      {confirmInvite.mode === 'resend'
                        ? 'Confirm Resend Invitation Email'
                        : 'Confirm & Send Employee Invitation'}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">
                      Review the invitation details before sending through your Google account.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={confirmBusy}
                    onClick={() => setConfirmInvite(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                    aria-label="Close confirmation dialog"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">From (Your Account)</span>
                    <span className="font-mono font-semibold text-slate-900 text-right">
                      {employee.email}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">To (Employee)</span>
                    <span className="font-mono font-semibold text-slate-900 text-right">
                      {confirmInvite.mode === 'create'
                        ? confirmInvite.email
                        : confirmInvite.invite.email}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Property</span>
                    <span className="font-semibold text-slate-900 text-right">{hotel.name}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Role &amp; Department</span>
                    <span className="font-semibold text-teal-800 text-right capitalize">
                      {(confirmInvite.mode === 'create'
                        ? confirmInvite.role
                        : confirmInvite.invite.role
                      ).replace('_', ' ')}{' '}
                      ·{' '}
                      {confirmInvite.mode === 'create'
                        ? confirmInvite.department
                        : confirmInvite.invite.department}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Subject</span>
                    <span className="font-medium text-slate-800 text-right">
                      You&apos;re invited to join your hotel team on RenTrack
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 bg-teal-50/70 border border-teal-200 rounded-lg px-3 py-2">
                  {gmailAuthorizedInSession
                    ? `Your session is already authorized to send via Gmail as ${employee.email}.`
                    : `Clicking "Authorize Gmail & Send Email" requests only the minimal gmail.send permission for ${employee.email} so you can send invitations from your own Google account.`}
                </div>

                {confirmError && (
                  <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                    {confirmError}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={confirmBusy}
                    onClick={() => setConfirmInvite(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[38px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={confirmBusy}
                    onClick={() => void handleSaveManualFallback()}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-slate-100 text-xs font-semibold text-slate-800 hover:bg-slate-200 min-h-[38px]"
                  >
                    Save Only (Use Open in Gmail / Link)
                  </button>
                  {gmailSendSupported && (
                    <button
                      type="button"
                      disabled={confirmBusy}
                      onClick={() => void handleConfirmSendViaGmail()}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 min-h-[38px]"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>
                        {confirmBusy
                          ? 'Sending...'
                          : gmailAuthorizedInSession
                            ? 'Confirm & Send via Gmail'
                            : 'Authorize Gmail & Send Email'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: AI Controls, Demo Reset, and Architecture Readiness */}
      {tab === 'ai' && isAdmin && (
        <div className="space-y-6 max-w-3xl">
          <form
            onSubmit={(e) => void handleSaveAiSettings(e)}
            className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-sm font-semibold text-slate-900">
              AI Model Configuration &amp; Cost Management
            </h2>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Configured Gemini Model
                </label>
                <select
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value as AIModelId)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                >
                  <option value="gemini-4-hydrogen">gemini-4-hydrogen (Fast Multimodal)</option>
                  <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite (Lowest Cost)</option>
                  <option value="gemini-4-neon">gemini-4-neon (High Reasoning)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Monthly Property Request Limit
                </label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={aiLimit}
                  onChange={(e) => setAiLimit(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums min-h-[44px]"
                />
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs flex items-center justify-between">
              <span className="text-slate-600">
                Current Month AI Usage ({hotel.aiUsageMonthKey})
              </span>
              <span className="font-mono font-bold text-slate-900 tabular-nums">
                {hotel.aiUsageCount} / {hotel.aiMonthlyLimit} requests
              </span>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={aiEnabled}
                  onChange={(e) => setAiEnabled(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>Enable AI image extraction and natural language search</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs font-medium text-amber-800">
                <input
                  type="checkbox"
                  checked={simulateOutage}
                  onChange={(e) => onToggleOutage(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>Simulate AI Outage (verify manual intake and keyword search fallback)</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 min-h-[44px]"
            >
              Save AI Settings
            </button>
          </form>

          {hotel.isDemo && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 space-y-3">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                <FlaskConical className="w-4 h-4" />
                <span>Demonstration Environment Controls</span>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                Reset Grand Harbor Hotel back to its initial fictional sample packages, lost &amp; found items, guest claims, and storage locations. Live hotel properties are never affected.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleResetDemo()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-800 text-white text-xs font-semibold hover:bg-amber-900 min-h-[40px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Demonstration Data</span>
              </button>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2 text-xs text-slate-600">
            <div className="font-semibold text-slate-900 text-sm">
              SaaS &amp; Integration Architecture Readiness
            </div>
            <div>
              Property Plan Tier: <strong className="text-slate-900">{hotel.subscriptionTier}</strong> (billing deferred post-MVP)
            </div>
            <div>
              Integration Boundary: Authenticated scoped gateway at <code className="font-mono">/api/integration/v1/capabilities</code> ready for future RenLite and PMS connectors without exposing private media or raw Firestore access.
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Account & Sign-In Methods (All Authenticated Roles) */}
      {tab === 'account' && (
        <div className="space-y-6 max-w-3xl">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Account Identity &amp; Sign-In Methods</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Manage how you authenticate to RenTrack without changing your User ID or property history.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md w-fit">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Verified Email</span>
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Account Email</span>
                <span className="font-mono font-semibold text-slate-900">{employee.email}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Property Role</span>
                <span className="font-semibold text-slate-900 capitalize">
                  {effectiveRole.replace('_', ' ')} · {employee.department}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-500">Linked Sign-In Methods</span>
                <span className="font-semibold text-slate-900">
                  {[
                    passwordLinked ? 'Email & Password' : null,
                    googleLinked ? 'Google' : null,
                  ]
                    .filter(Boolean)
                    .join(' + ') || 'Active Session'}
                </span>
              </div>
            </div>

            {passwordLinked ? (
              <div className="rounded-xl bg-teal-50/70 border border-teal-200 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-teal-950">
                    Email &amp; Password Sign-In Active
                  </div>
                  <p className="text-xs text-teal-900">
                    You can sign in with your email and password on any browser or device, or send yourself a password reset link anytime.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => void handleSendSelfPasswordReset()}
                  className="px-4 py-2.5 rounded-lg bg-[#0A192F] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[44px] shrink-0"
                >
                  {resetBusy ? 'Sending...' : 'Send Password Reset Email'}
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => void handleLinkPassword(e)}
                className="border border-slate-200 rounded-xl p-5 space-y-4 bg-slate-50/50"
              >
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Add Email &amp; Password Sign-In to Your Existing Account
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    You currently sign in with Google. Linking a password lets you sign in directly with{' '}
                    <span className="font-medium text-slate-900">{employee.email}</span> and a password while preserving your existing UID, hotel memberships, and audit history.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="link-new-password"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      New Password
                    </label>
                    <div className="relative">
                      <input
                        id="link-new-password"
                        type={showLinkPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={linkPassword}
                        onChange={(e) => setLinkPassword(e.target.value)}
                        placeholder="At least 6 characters"
                        className="w-full px-3 py-2.5 pr-11 rounded-lg border border-slate-300 bg-white text-sm min-h-[44px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLinkPassword((v) => !v)}
                        aria-label={showLinkPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-1 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 min-w-[40px] min-h-[40px] flex items-center justify-center"
                      >
                        {showLinkPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="link-confirm-password"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="link-confirm-password"
                      type={showLinkPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={linkConfirmPassword}
                      onChange={(e) => setLinkConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={linkBusy}
                    className="px-4 py-2.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 min-h-[44px]"
                  >
                    {linkBusy ? 'Linking Password...' : 'Link Email & Password'}
                  </button>
                  {requiresRecentLogin && (
                    <button
                      type="button"
                      disabled={linkBusy}
                      onClick={() => void handleReauthAndLinkPassword()}
                      className="px-4 py-2.5 rounded-lg bg-[#0A192F] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
                    >
                      Re-verify Google &amp; Link Password
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Tab 6: Platform Governance (Platform Owner Only) */}
      {tab === 'platform' && isPlatformOwner && (
        <div className="space-y-6 max-w-3xl">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                <Lock className="w-3.5 h-3.5" />
                <span>Platform Owner Controls</span>
              </div>
              <h2 className="text-base font-semibold text-slate-900">
                Role Hierarchy &amp; Live Property Onboarding Governance
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Separate general user account creation from live hotel property provisioning until commercial subscription billing or explicit approval is active.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-900">1. Platform Owner</div>
                <div className="text-slate-600">
                  Governs live hotel onboarding approvals, subscription readiness, and platform-wide policy.
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-900">2. Hotel Administrator</div>
                <div className="text-slate-600">
                  Owns a specific hotel property, invites employees, manages storage QR zones, and configures AI budgets.
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-900">3. Manager</div>
                <div className="text-slate-600">
                  Approves item dispositions, performs record corrections, and reviews property analytics.
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-900">4. Associate</div>
                <div className="text-slate-600">
                  Executes daily package intake, lost &amp; found logging, storage transfers, and verified guest releases.
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleSavePlatformGovernance(e)}
              className="space-y-4 pt-2 border-t border-slate-100"
            >
              <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveOnboardingEnabled}
                  onChange={(e) => setLiveOnboardingEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 mt-0.5"
                />
                <span>
                  Enable live hotel property creation (when unchecked, only the Platform Owner can create live properties; all verified users can still join invited properties or launch isolated demo hotels)
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireAdminApproval}
                  onChange={(e) => setRequireAdminApproval(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 mt-0.5"
                />
                <span>
                  Require Platform Owner pre-approval allowlist for new live Hotel Administrators
                </span>
              </label>

              <div>
                <label
                  htmlFor="platform-allowed-admins"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Approved Live Hotel Administrator Emails (comma or line separated)
                </label>
                <textarea
                  id="platform-allowed-admins"
                  rows={3}
                  value={allowedEmailsText}
                  onChange={(e) => setAllowedEmailsText(e.target.value)}
                  placeholder="director@harborhotel.com, gm@seasideinn.com"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label
                    htmlFor="platform-trial-days"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Default Trial Period (Days)
                  </label>
                  <input
                    id="platform-trial-days"
                    type="number"
                    min={1}
                    max={365}
                    value={defaultTrialDays}
                    onChange={(e) => setDefaultTrialDays(Number(e.target.value) || 14)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums min-h-[44px]"
                  />
                </div>
                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-800 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subscriptionBillingActive}
                    onChange={(e) => setSubscriptionBillingActive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  <span>Commercial subscription billing active</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={platformBusy}
                className="px-5 py-2.5 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
              >
                {platformBusy ? 'Saving Governance Policy...' : 'Save Platform Governance'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
