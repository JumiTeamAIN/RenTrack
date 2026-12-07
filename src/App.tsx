import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  collectionGroup,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { PlatformOwnerConsole } from './components/PlatformOwnerConsole';
import { AiCreditCounter } from './components/AiCreditCounter';
import { AppShell } from './components/AppShell';
import { DeploymentStatus } from './components/DeploymentStatus';
import { AuthGate, type AuthScreenMode, type InviteLinkNotice } from './components/AuthGate';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LostFoundView } from './components/LostFoundView';
import { PackagesView } from './components/PackagesView';
import { ReportsView } from './components/ReportsView';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
  toDate,
} from './lib/firebase';
import { clearCachedGmailAccessToken } from './lib/gmailAuth';
import {
  DEFAULT_PLATFORM_ONBOARDING,
  isInviteExpired,
  isPlatformOwnerEmail,
  isUserAuthorizedForLiveOnboarding,
  updateActiveHotelPointer,
} from './lib/hotelService';
import type {
  AuditLogEntry,
  EmployeeInvite,
  EmployeeRecord,
  GuestClaimReport,
  HotelProperty,
  LostFoundItem,
  NavTab,
  PackageRecord,
  PlatformOnboardingSettings,
  PlatformOwnerRecord,
  StorageLocation,
  UserMembership,
  UserRole,
} from './types';

const VALID_URL_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

interface UrlAuthActionState {
  mode: Extract<AuthScreenMode, 'confirm-reset' | 'verify-action'>;
  oobCode: string;
}

function readInviteLinkFromUrl(): { hotelId: string; inviteId: string } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const inviteId = params.get('invite')?.trim() ?? '';
  const hotelId = params.get('hotel')?.trim() ?? '';
  if (VALID_URL_ID_RE.test(inviteId) && VALID_URL_ID_RE.test(hotelId)) {
    return { hotelId, inviteId };
  }
  return null;
}

function readAuthActionFromUrl(): UrlAuthActionState | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode')?.trim();
  const oobCode = params.get('oobCode')?.trim();
  if (!oobCode || oobCode.length > 512) return null;
  if (mode === 'resetPassword') {
    return { mode: 'confirm-reset', oobCode };
  }
  if (mode === 'verifyEmail') {
    return { mode: 'verify-action', oobCode };
  }
  return null;
}

function clearAuthActionFromUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  let changed = false;
  for (const key of ['mode', 'oobCode', 'apiKey', 'lang', 'continueUrl']) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  if (changed) {
    window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
  }
}

function clearInviteLinkFromUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('invite') || url.searchParams.has('hotel')) {
    url.searchParams.delete('invite');
    url.searchParams.delete('hotel');
    window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
  }
}

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userRefreshTick, setUserRefreshTick] = useState(0);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authActionState, setAuthActionState] = useState<UrlAuthActionState | null>(() =>
    readAuthActionFromUrl()
  );
  const [activeHotelId, setActiveHotelId] = useState<string | null>(null);
  const [forceOnboarding, setForceOnboarding] = useState(false);
  const [provisioningDemo, setProvisioningDemo] = useState(false);

  const [inviteLinkParam, setInviteLinkParam] = useState<{ hotelId: string; inviteId: string } | null>(() =>
    readInviteLinkFromUrl()
  );
  const [inviteLinkNotice, setInviteLinkNotice] = useState<InviteLinkNotice | null>(null);
  const [publicAppUrl, setPublicAppUrl] = useState<string | undefined>(undefined);
  const [gmailOAuthConfigured, setGmailOAuthConfigured] = useState<boolean | undefined>(undefined);

  const [platformOnboarding, setPlatformOnboarding] = useState<PlatformOnboardingSettings>(
    DEFAULT_PLATFORM_ONBOARDING
  );
  const [showPlatformConsole,setShowPlatformConsole]=useState(false);
  const [platformOwnerDoc, setPlatformOwnerDoc] = useState<PlatformOwnerRecord | null>(null);

  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [pendingInvites, setPendingInvites] = useState<EmployeeInvite[]>([]);

  const [hotel, setHotel] = useState<HotelProperty | null>(null);
  const [employee, setEmployee] = useState<EmployeeRecord | null>(null);
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [invites, setInvites] = useState<EmployeeInvite[]>([]);
  const [storageLocations, setStorageLocations] = useState<StorageLocation[]>([]);
  const [packages, setPackages] = useState<PackageRecord[]>([]);
  const [lostFound, setLostFound] = useState<LostFoundItem[]>([]);
  const [claims, setClaims] = useState<GuestClaimReport[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [searchPrefill, setSearchPrefill] = useState('');
  const [packageMetric, setPackageMetric] = useState<string | undefined>();
  const [foundMetric, setFoundMetric] = useState<string | undefined>();
  const [openPkgScannerSignal, setOpenPkgScannerSignal] = useState(0);
  const [openLfLogSignal, setOpenLfLogSignal] = useState(0);
  const [demoRoleOverride, setDemoRoleOverride] = useState<UserRole | null>(null);
  const [simulateOutage, setSimulateOutage] = useState(false);

  const syncVerifiedUserProfile = useCallback(async (verifiedUser: User) => {
    if (!verifiedUser.email || !verifiedUser.emailVerified || verifiedUser.isAnonymous) return;
    try {
      const userRef = doc(db, 'users', verifiedUser.uid);
      const snap = await getDoc(userRef);
      const displayName =
        (verifiedUser.displayName || verifiedUser.email.split('@')[0] || 'Employee')
          .trim()
          .slice(0, 120) || 'Employee';
      if (!snap.exists()) {
        await setDoc(userRef, {
          uid: verifiedUser.uid,
          email: verifiedUser.email.toLowerCase(),
          displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(userRef, {
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Ignore transient race if another tab is writing profile simultaneously
    }
  }, []);

  const refreshUserVerification = useCallback(async () => {
    const current = auth.currentUser;
    if (!current || current.isAnonymous) return;
    await current.reload();
    await current.getIdToken(true);
    setUser(auth.currentUser);
    setUserRefreshTick((t) => t + 1);
    if (auth.currentUser?.emailVerified) {
      await syncVerifiedUserProfile(auth.currentUser);
    }
  }, [syncVerifiedUserProfile]);

  useEffect(() => {
    void fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { publicAppUrl?: unknown; gmailOAuthConfigured?: unknown } | null) => {
        if (!data) return;
        if (typeof data.publicAppUrl === 'string') setPublicAppUrl(data.publicAppUrl);
        if (typeof data.gmailOAuthConfigured === 'boolean') {
          setGmailOAuthConfigured(data.gmailOAuthConfigured);
        }
      })
      .catch(() => {
        // Non-blocking fallback to client defaults
      });
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      clearCachedGmailAccessToken();

      if (nextUser?.isAnonymous) {
        await signOut(auth).catch(() => {});
        setUser(null);
        setAuthNotice('Anonymous sign-in is disabled. Sign in with your verified work email address.');
        setAuthReady(true);
        setShowPlatformConsole(false);
        setActiveHotelId(null);
        setHotel(null);
        setEmployee(null);
        setMemberships([]);
        setPendingInvites([]);
        setPlatformOwnerDoc(null);
        return;
      }

      setUser(nextUser);
      setUserRefreshTick((t) => t + 1);
      setAuthReady(true);

      if (!nextUser) {
        setActiveHotelId(null);
        setHotel(null);
        setEmployee(null);
        setMemberships([]);
        setPendingInvites([]);
        setPlatformOwnerDoc(null);
        setPlatformOnboarding(DEFAULT_PLATFORM_ONBOARDING);
        return;
      }

      setAuthNotice(null);
      if (nextUser.email && nextUser.emailVerified) {
        await syncVerifiedUserProfile(nextUser);
      }
    });
    return unsub;
  }, [syncVerifiedUserProfile]);

  // Platform governance & profile/membership/invites listeners (verified non-anonymous users only)
  useEffect(() => {
    if (!authReady || !user || user.isAnonymous || !user.emailVerified || !user.email) return;

    const unsubPlatformSettings = onSnapshot(
      doc(db, 'platform_settings', 'onboarding'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<PlatformOnboardingSettings>;
          setPlatformOnboarding({
            id: 'onboarding',
            liveOnboardingEnabled:
              typeof data.liveOnboardingEnabled === 'boolean'
                ? data.liveOnboardingEnabled
                : DEFAULT_PLATFORM_ONBOARDING.liveOnboardingEnabled,
            requireAdminApprovalForNewHotels:
              typeof data.requireAdminApprovalForNewHotels === 'boolean'
                ? data.requireAdminApprovalForNewHotels
                : DEFAULT_PLATFORM_ONBOARDING.requireAdminApprovalForNewHotels,
            allowedAdminEmails: Array.isArray(data.allowedAdminEmails)
              ? data.allowedAdminEmails.filter((e): e is string => typeof e === 'string')
              : [],
            subscriptionBillingActive: Boolean(data.subscriptionBillingActive),
            defaultTrialDays:
              typeof data.defaultTrialDays === 'number'
                ? data.defaultTrialDays
                : DEFAULT_PLATFORM_ONBOARDING.defaultTrialDays,
          });
        } else {
          setPlatformOnboarding(DEFAULT_PLATFORM_ONBOARDING);
        }
      },
      () => {
        setPlatformOnboarding(DEFAULT_PLATFORM_ONBOARDING);
      }
    );

    const unsubPlatformOwner = onSnapshot(
      doc(db, 'platform_owners', user.uid),
      (snap) => {
        if (snap.exists()) {
          setPlatformOwnerDoc(snap.data() as PlatformOwnerRecord);
        } else {
          setPlatformOwnerDoc(null);
        }
      },
      () => {
        setPlatformOwnerDoc(null);
      }
    );

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { activeHotelId?: string };
          if (data.activeHotelId && !forceOnboarding && !provisioningDemo && !inviteLinkParam) {
            setActiveHotelId(data.activeHotelId);
          }
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`)
    );

    const unsubMemberships = onSnapshot(
      collection(db, 'users', user.uid, 'memberships'),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserMembership);
        setMemberships(list);
        if (!activeHotelId && !forceOnboarding && !provisioningDemo && !inviteLinkParam && list.length > 0) {
          setActiveHotelId(list[0].hotelId);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/memberships`)
    );

    const invitesQuery = query(
      collectionGroup(db, 'invites'),
      where('email', '==', user.email.toLowerCase()),
      where('status', '==', 'pending')
    );
    const unsubInvites = onSnapshot(
      invitesQuery,
      (snap) => {
        const validPending = snap.docs
          .map((d) => d.data() as EmployeeInvite)
          .filter((inv) => !isInviteExpired(inv));
        validPending.sort((a, b) => {
          if (inviteLinkParam && a.id === inviteLinkParam.inviteId) return -1;
          if (inviteLinkParam && b.id === inviteLinkParam.inviteId) return 1;
          return (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0);
        });
        setPendingInvites(validPending);
      },
      () => {
        // Gracefully ignore if index/no invites yet
        setPendingInvites([]);
      }
    );

    return () => {
      unsubPlatformSettings();
      unsubPlatformOwner();
      unsubProfile();
      unsubMemberships();
      unsubInvites();
    };
  }, [authReady, user, userRefreshTick, forceOnboarding, provisioningDemo, activeHotelId, inviteLinkParam]);

  // Evaluate deep-linked invite (?invite=...&hotel=...) when signed in
  useEffect(() => {
    if (!authReady || !user || user.isAnonymous || !user.emailVerified || !inviteLinkParam) {
      setInviteLinkNotice(null);
      return;
    }

    let canceled = false;
    const { hotelId, inviteId } = inviteLinkParam;

    void getDoc(doc(db, 'hotels', hotelId, 'invites', inviteId))
      .then((snap) => {
        if (canceled) return;
        if (!snap.exists()) {
          setInviteLinkNotice({ state: 'email_mismatch', hotelId, inviteId });
          return;
        }
        const inv = snap.data() as EmployeeInvite;
        if (inv.status === 'accepted') {
          setInviteLinkNotice({ state: 'accepted', hotelId, inviteId, invite: inv });
        } else if (inv.status === 'revoked') {
          setInviteLinkNotice({ state: 'revoked', hotelId, inviteId, invite: inv });
        } else if (isInviteExpired(inv)) {
          setInviteLinkNotice({ state: 'expired', hotelId, inviteId, invite: inv });
        } else {
          setInviteLinkNotice({ state: 'ready', hotelId, inviteId, invite: inv });
        }
      })
      .catch(() => {
        if (canceled) return;
        // Permission denied means user's signed-in email does not match the invite email (or not admin)
        setInviteLinkNotice({ state: 'email_mismatch', hotelId, inviteId });
      });

    return () => {
      canceled = true;
    };
  }, [authReady, user, inviteLinkParam]);

  // Step 1: Listen to active hotel document and current user's employee record
  useEffect(() => {
    if (
      !authReady ||
      !user ||
      user.isAnonymous ||
      !user.emailVerified ||
      !activeHotelId ||
      forceOnboarding ||
      provisioningDemo
    ) {
      setHotel(null);
      setEmployee(null);
      return;
    }

    setDemoRoleOverride(null);

    const unsubHotel = onSnapshot(
      doc(db, 'hotels', activeHotelId),
      (snap) => {
        if (snap.exists()) {
          setHotel(snap.data() as HotelProperty);
        } else {
          setHotel(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `hotels/${activeHotelId}`)
    );

    const unsubSelfEmployee = onSnapshot(
      doc(db, 'hotels', activeHotelId, 'employees', user.uid),
      (snap) => {
        if (snap.exists()) {
          setEmployee(snap.data() as EmployeeRecord);
        } else {
          setEmployee(null);
        }
      },
      (err) =>
        handleFirestoreError(err, OperationType.GET, `hotels/${activeHotelId}/employees/${user.uid}`)
    );

    return () => {
      unsubHotel();
      unsubSelfEmployee();
    };
  }, [authReady, user, userRefreshTick, activeHotelId, forceOnboarding, provisioningDemo]);

  // Step 2: Mount property-isolated collection listeners only after active employee membership is verified
  useEffect(() => {
    if (
      !authReady ||
      !user ||
      user.isAnonymous ||
      !user.emailVerified ||
      !hotel ||
      !employee ||
      employee.status !== 'active' ||
      forceOnboarding ||
      provisioningDemo
    ) {
      setEmployees([]);
      setStorageLocations([]);
      setPackages([]);
      setLostFound([]);
      setClaims([]);
      setAuditLogs([]);
      return;
    }

    const hotelId = hotel.id;
    const sortNewestFirst = <T extends { createdAt?: unknown }>(rows: T[]): T[] =>
      rows.sort((a, b) => (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0));

    const unsubEmployees = onSnapshot(
      query(collection(db, 'hotels', hotelId, 'employees'), where('hotelId', '==', hotelId)),
      (snap) => setEmployees(snap.docs.map((d) => d.data() as EmployeeRecord)),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${hotelId}/employees`)
    );

    const unsubLocations = onSnapshot(
      query(
        collection(db, 'hotels', hotelId, 'storage_locations'),
        where('hotelId', '==', hotelId)
      ),
      (snap) => setStorageLocations(snap.docs.map((d) => d.data() as StorageLocation)),
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `hotels/${hotelId}/storage_locations`)
    );

    const unsubPackages = onSnapshot(
      query(collection(db, 'hotels', hotelId, 'packages'), where('hotelId', '==', hotelId)),
      { includeMetadataChanges: true },
      (snap) => setPackages(sortNewestFirst(snap.docs.filter(d => !d.metadata.hasPendingWrites).map((d) => d.data() as PackageRecord))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${hotelId}/packages`)
    );

    const unsubLostFound = onSnapshot(
      query(collection(db, 'hotels', hotelId, 'lost_found'), where('hotelId', '==', hotelId)),
      (snap) => setLostFound(sortNewestFirst(snap.docs.map((d) => d.data() as LostFoundItem))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${hotelId}/lost_found`)
    );

    const unsubClaims = onSnapshot(
      query(collection(db, 'hotels', hotelId, 'guest_claims'), where('hotelId', '==', hotelId)),
      (snap) => setClaims(sortNewestFirst(snap.docs.map((d) => d.data() as GuestClaimReport))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${hotelId}/guest_claims`)
    );

    const unsubAudit = onSnapshot(
      query(collection(db, 'hotels', hotelId, 'audit_logs'), where('hotelId', '==', hotelId)),
      (snap) => setAuditLogs(sortNewestFirst(snap.docs.map((d) => d.data() as AuditLogEntry))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${hotelId}/audit_logs`)
    );

    return () => {
      unsubEmployees();
      unsubLocations();
      unsubPackages();
      unsubLostFound();
      unsubClaims();
      unsubAudit();
    };
  }, [authReady, user, hotel, employee, forceOnboarding, provisioningDemo]);

  // Invites list listener only when user is Hotel Admin
  useEffect(() => {
    if (!hotel || !employee || employee.role !== 'hotel_admin') {
      setInvites([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'hotels', hotel.id, 'invites'), where('hotelId', '==', hotel.id)),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as EmployeeInvite);
        rows.sort((a, b) => (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0));
        setInvites(rows);
      },
      () => setInvites([])
    );
    return unsub;
  }, [hotel, employee]);

  const handleClearAuthAction = () => {
    clearAuthActionFromUrl();
    setAuthActionState(null);
  };

  const handleDismissInviteNotice = () => {
    clearInviteLinkFromUrl();
    setInviteLinkParam(null);
    setInviteLinkNotice(null);
  };

  const handleSelectHotel = async (hotelId: string) => {
    if (!user) return;
    handleDismissInviteNotice();
    setForceOnboarding(false);
    setActiveHotelId(hotelId);
    await updateActiveHotelPointer(user.uid, hotelId);
  };

  const handleSwitchHotel = (val: string) => {
    if (val === '__onboarding__') {
      setForceOnboarding(true);
      return;
    }
    void handleSelectHotel(val);
  };

  const isPlatformOwner = Boolean(
    user &&
      !user.isAnonymous &&
      user.emailVerified &&
      isPlatformOwnerEmail(user.email) &&
      platformOwnerDoc?.uid === user.uid && platformOwnerDoc?.email === 'jumi@teamain.org' &&
      platformOwnerDoc?.role === 'platform_owner' && platformOwnerDoc?.status === 'active'
  );

  useEffect(()=>{
    if(!isPlatformOwner||!user||hotel?.id!=='demo_'+user.uid||hotel.isDemo!==true)return;
    const result=new URLSearchParams(window.location.search).get('rentrack_sandbox');
    if(result==='complete'||result==='cancelled'){
      setDemoRoleOverride(null);
      setActiveTab('settings');
    }
  },[isPlatformOwner,user,hotel?.id,hotel?.isDemo]);

  const canOnboardLiveProperty = isUserAuthorizedForLiveOnboarding({
    email: user?.email,
    isPlatformOwner,
    platformOnboarding,
    hasExistingLiveAdminMembership: memberships.some(
      (m) => !m.isDemo && m.role === 'hotel_admin' && m.status === 'active'
    ),
  });

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Loading RenTrack workspace...
      </div>
    );
  }

  const canOpenConsole=Boolean(isPlatformOwner && !authActionState && !inviteLinkParam);
  if(canOpenConsole && showPlatformConsole && user) return <PlatformOwnerConsole key={user.uid} user={user} onBack={()=>setShowPlatformConsole(false)} onSignOut={()=>{setShowPlatformConsole(false);void signOut(auth);}}/>;
  const platformEntry=canOpenConsole?<button type="button" className="fixed bottom-4 right-4 z-50 bg-[#0A192F] text-white px-4 py-3 rounded-lg shadow-lg" onClick={()=>setShowPlatformConsole(true)}>Platform Control Center</button>:null;
  if (
    authActionState ||
    !user ||
    user.isAnonymous ||
    !user.emailVerified ||
    !activeHotelId ||
    forceOnboarding ||
    provisioningDemo ||
    !hotel ||
    !employee ||
    inviteLinkParam
  ) {
    return (
      <>{platformEntry}<AuthGate
        user={user}
        pendingInvites={pendingInvites}
        memberships={memberships}
        hasInviteLink={Boolean(inviteLinkParam)}
        inviteLinkNotice={inviteLinkNotice}
        initialAuthMode={authActionState?.mode ?? 'signin'}
        oobCode={authActionState?.oobCode ?? null}
        publicAppUrl={publicAppUrl}
        isPlatformOwner={isPlatformOwner}
        canOnboardLiveProperty={canOnboardLiveProperty}
        authNotice={authNotice}
        onClearAuthAction={handleClearAuthAction}
        onRefreshUserVerification={refreshUserVerification}
        onDismissInviteNotice={handleDismissInviteNotice}
        onSelectHotel={handleSelectHotel}
        onDemoProvisioningChange={setProvisioningDemo}
      /></>
    );
  }

  if (employee.status === 'deactivated') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4 text-center">
          <h2 className="text-lg font-bold text-slate-900">Account Deactivated</h2>
          <p className="text-sm text-slate-600">
            Your access to {hotel.name} has been deactivated by a Hotel Administrator.
          </p>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="px-4 py-2 rounded-lg bg-[#0A192F] text-white text-sm font-semibold"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const effectiveRole: UserRole =
    hotel.isDemo && demoRoleOverride ? demoRoleOverride : employee.role;

  const handleNavigate = (tab: NavTab, prefill?: string) => {
    setPackageMetric(tab === 'packages' ? prefill : undefined);
    setFoundMetric(tab === 'lost_found' ? prefill : undefined);
    if (tab === 'search' && prefill !== undefined) {
      setSearchPrefill(prefill);
    }
    setActiveTab(tab);
  };

  return (
    <>{platformEntry}<AppShell
      hotel={hotel}
      employee={employee}
      effectiveRole={effectiveRole}
      demoRoleOverride={demoRoleOverride}
      onChangeDemoRole={setDemoRoleOverride}
      memberships={memberships}
      activeTab={activeTab}
      onNavigate={(t) => handleNavigate(t)}
      onSwitchHotel={handleSwitchHotel}
      onSignOut={() => {
        clearCachedGmailAccessToken();
        void signOut(auth);
      }}
      simulateOutage={simulateOutage}
      onToggleOutage={setSimulateOutage}
    >
      <AiCreditCounter key={user.uid+':'+hotel.id} user={user} hotelId={hotel.id} onManage={()=>handleNavigate('settings')}/>
      {activeTab === 'dashboard' && (
        <DashboardView
          hotel={hotel}
          employee={employee}
          packages={packages}
          lostFound={lostFound}
          claims={claims}
          auditLogs={auditLogs}
          onStartScanPackage={() => {
            setPackageMetric(undefined);
            setActiveTab('packages');
            setOpenPkgScannerSignal((n) => n + 1);
          }}
          onStartLogFoundItem={() => {
            setFoundMetric(undefined);
            setActiveTab('lost_found');
            setOpenLfLogSignal((n) => n + 1);
          }}
          onNavigate={handleNavigate}
        />
      )}

      {activeTab === 'packages' && (
        <PackagesView
          hotel={hotel}
          employee={employee}
          effectiveRole={effectiveRole}
          packages={packages}
          storageLocations={storageLocations}
          employees={employees}
          openScannerSignal={openPkgScannerSignal}
          key={`${hotel.id}:${packageMetric ?? 'default'}`}
          dashboardMetric={packageMetric}
          simulateOutage={simulateOutage}
        />
      )}

      {activeTab === 'lost_found' && (
        <LostFoundView
          hotel={hotel}
          employee={employee}
          effectiveRole={effectiveRole}
          items={lostFound}
          claims={claims}
          auditLogs={auditLogs}
          storageLocations={storageLocations}
          key={`${hotel.id}:${foundMetric ?? 'default'}`}
          dashboardMetric={foundMetric}
          openLogSignal={openLfLogSignal}
          simulateOutage={simulateOutage}
        />
      )}

      {activeTab === 'search' && (
        <SearchView
          hotel={hotel}
          effectiveRole={effectiveRole}
          packages={packages}
          lostFound={lostFound}
          claims={claims}
          initialQuery={searchPrefill}
          simulateOutage={simulateOutage}
          onNavigate={(t) => handleNavigate(t)}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsView
          hotel={hotel}
          effectiveRole={effectiveRole}
          packages={packages}
          lostFound={lostFound}
          auditLogs={auditLogs}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          user={user}
          hotel={hotel}
          employee={employee}
          effectiveRole={effectiveRole}
          isPlatformOwner={isPlatformOwner}
          platformOnboarding={platformOnboarding}
          employees={employees}
          invites={invites}
          storageLocations={storageLocations}
          publicAppUrl={publicAppUrl}
          gmailOAuthConfigured={gmailOAuthConfigured}
          simulateOutage={simulateOutage}
          onToggleOutage={setSimulateOutage}
          onDemoProvisioningChange={setProvisioningDemo}
          onAuthRefresh={refreshUserVerification}
          onSignOut={() => {
            clearCachedGmailAccessToken();
            void signOut(auth);
          }}
        />
      )}
      <DeploymentStatus />
    </AppShell></>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
