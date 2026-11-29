import { useEffect, useState } from 'react';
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
import { AppShell } from './components/AppShell';
import { AuthGate } from './components/AuthGate';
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
import { updateActiveHotelPointer } from './lib/hotelService';
import type {
  AuditLogEntry,
  EmployeeInvite,
  EmployeeRecord,
  GuestClaimReport,
  HotelProperty,
  LostFoundItem,
  NavTab,
  PackageRecord,
  StorageLocation,
  UserMembership,
  UserRole,
} from './types';

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeHotelId, setActiveHotelId] = useState<string | null>(null);
  const [forceOnboarding, setForceOnboarding] = useState(false);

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
  const [openPkgScannerSignal, setOpenPkgScannerSignal] = useState(0);
  const [openLfLogSignal, setOpenLfLogSignal] = useState(0);
  const [demoRoleOverride, setDemoRoleOverride] = useState<UserRole | null>(null);
  const [simulateOutage, setSimulateOutage] = useState(false);

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setActiveHotelId(null);
        setHotel(null);
        setEmployee(null);
        setMemberships([]);
        setPendingInvites([]);
        return;
      }

      if (nextUser.email && nextUser.emailVerified) {
        try {
          const userRef = doc(db, 'users', nextUser.uid);
          const snap = await getDoc(userRef);
          const displayName =
            nextUser.displayName || nextUser.email.split('@')[0] || 'Employee';
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: nextUser.uid,
              email: nextUser.email.toLowerCase(),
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
      }
    });
    return unsub;
  }, []);

  // User profile, memberships, and pending invites listeners
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !user.email) return;

    const unsubProfile = onSnapshot(
      doc(db, 'users', user.uid),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { activeHotelId?: string };
          if (data.activeHotelId && !forceOnboarding) {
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
        if (!activeHotelId && !forceOnboarding && list.length > 0) {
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
        setPendingInvites(snap.docs.map((d) => d.data() as EmployeeInvite));
      },
      () => {
        // Gracefully ignore if index/no invites yet
        setPendingInvites([]);
      }
    );

    return () => {
      unsubProfile();
      unsubMemberships();
      unsubInvites();
    };
  }, [authReady, user, forceOnboarding, activeHotelId]);

  // Property-isolated real-time data listeners
  useEffect(() => {
    if (!authReady || !user || !activeHotelId || forceOnboarding) {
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

    const sortNewestFirst = <T extends { createdAt?: unknown }>(rows: T[]): T[] =>
      rows.sort((a, b) => (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0));

    const unsubEmployees = onSnapshot(
      query(collection(db, 'hotels', activeHotelId, 'employees'), where('hotelId', '==', activeHotelId)),
      (snap) => setEmployees(snap.docs.map((d) => d.data() as EmployeeRecord)),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${activeHotelId}/employees`)
    );

    const unsubLocations = onSnapshot(
      query(
        collection(db, 'hotels', activeHotelId, 'storage_locations'),
        where('hotelId', '==', activeHotelId)
      ),
      (snap) => setStorageLocations(snap.docs.map((d) => d.data() as StorageLocation)),
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `hotels/${activeHotelId}/storage_locations`)
    );

    const unsubPackages = onSnapshot(
      query(collection(db, 'hotels', activeHotelId, 'packages'), where('hotelId', '==', activeHotelId)),
      (snap) => setPackages(sortNewestFirst(snap.docs.map((d) => d.data() as PackageRecord))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${activeHotelId}/packages`)
    );

    const unsubLostFound = onSnapshot(
      query(collection(db, 'hotels', activeHotelId, 'lost_found'), where('hotelId', '==', activeHotelId)),
      (snap) => setLostFound(sortNewestFirst(snap.docs.map((d) => d.data() as LostFoundItem))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${activeHotelId}/lost_found`)
    );

    const unsubClaims = onSnapshot(
      query(collection(db, 'hotels', activeHotelId, 'guest_claims'), where('hotelId', '==', activeHotelId)),
      (snap) => setClaims(sortNewestFirst(snap.docs.map((d) => d.data() as GuestClaimReport))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${activeHotelId}/guest_claims`)
    );

    const unsubAudit = onSnapshot(
      query(collection(db, 'hotels', activeHotelId, 'audit_logs'), where('hotelId', '==', activeHotelId)),
      (snap) => setAuditLogs(sortNewestFirst(snap.docs.map((d) => d.data() as AuditLogEntry))),
      (err) => handleFirestoreError(err, OperationType.LIST, `hotels/${activeHotelId}/audit_logs`)
    );

    return () => {
      unsubHotel();
      unsubSelfEmployee();
      unsubEmployees();
      unsubLocations();
      unsubPackages();
      unsubLostFound();
      unsubClaims();
      unsubAudit();
    };
  }, [authReady, user, activeHotelId, forceOnboarding]);

  // Invites list listener only when user is Hotel Admin
  useEffect(() => {
    if (!hotel || !employee || employee.role !== 'hotel_admin') {
      setInvites([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'hotels', hotel.id, 'invites'), where('hotelId', '==', hotel.id)),
      (snap) => setInvites(snap.docs.map((d) => d.data() as EmployeeInvite)),
      () => setInvites([])
    );
    return unsub;
  }, [hotel, employee]);

  const handleSelectHotel = async (hotelId: string) => {
    if (!user) return;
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

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-600">
        Loading RenTrack workspace...
      </div>
    );
  }

  if (!user || !activeHotelId || forceOnboarding || !hotel || !employee) {
    return (
      <AuthGate
        user={user}
        pendingInvites={pendingInvites}
        memberships={memberships}
        onSelectHotel={handleSelectHotel}
      />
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
    if (prefill !== undefined) {
      setSearchPrefill(prefill);
    }
    setActiveTab(tab);
  };

  return (
    <AppShell
      hotel={hotel}
      employee={employee}
      effectiveRole={effectiveRole}
      demoRoleOverride={demoRoleOverride}
      onChangeDemoRole={setDemoRoleOverride}
      memberships={memberships}
      activeTab={activeTab}
      onNavigate={(t) => handleNavigate(t)}
      onSwitchHotel={handleSwitchHotel}
      onSignOut={() => void signOut(auth)}
      simulateOutage={simulateOutage}
      onToggleOutage={setSimulateOutage}
    >
      {activeTab === 'dashboard' && (
        <DashboardView
          hotel={hotel}
          employee={employee}
          packages={packages}
          lostFound={lostFound}
          claims={claims}
          auditLogs={auditLogs}
          onStartScanPackage={() => {
            setActiveTab('packages');
            setOpenPkgScannerSignal((n) => n + 1);
          }}
          onStartLogFoundItem={() => {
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
          storageLocations={storageLocations}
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
          hotel={hotel}
          employee={employee}
          effectiveRole={effectiveRole}
          employees={employees}
          invites={invites}
          storageLocations={storageLocations}
          simulateOutage={simulateOutage}
          onToggleOutage={setSimulateOutage}
          onSignOut={() => void signOut(auth)}
        />
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
