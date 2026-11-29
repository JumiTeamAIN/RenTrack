import React, { useState } from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Building2,
  CheckCircle2,
  FlaskConical,
  LogOut,
  MailCheck,
  Package,
  ShieldCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { acceptEmployeeInvite, createNewHotelProperty } from '../lib/hotelService';
import { provisionOrResetDemoHotel } from '../lib/demoData';
import type { EmployeeInvite, UserMembership } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  user: User | null;
  pendingInvites: EmployeeInvite[];
  memberships: UserMembership[];
  onSelectHotel: (hotelId: string) => Promise<void>;
}

const LOGIN_LOBBY_IMG = '/src/assets/images/login_hotel_lobby_1795907994132.jpg';

export const AuthGate: React.FC<AuthGateProps> = ({
  user,
  pendingInvites,
  memberships,
  onSelectHotel,
}) => {
  const [signingIn, setSigningIn] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [hotelName, setHotelName] = useState('');
  const [address, setAddress] = useState('');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Los_Angeles'
  );
  const [department, setDepartment] = useState('Management');

  const handleGoogleSignIn = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleCreateProperty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.email || !hotelName.trim()) return;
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
      setError(err instanceof Error ? err.message : 'Unable to create hotel property.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAcceptInvite = async (invite: EmployeeInvite) => {
    if (!user || !user.email) return;
    setError(null);
    setBusyAction(`invite_${invite.id}`);
    try {
      await acceptEmployeeInvite({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0] || 'Team Member',
        invite,
      });
      await onSelectHotel(invite.hotelId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept property invitation.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLaunchDemo = async () => {
    if (!user || !user.email) return;
    setError(null);
    setBusyAction('demo');
    try {
      const demoId = await provisionOrResetDemoHotel({
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || 'Demo Director',
      });
      await onSelectHotel(demoId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch demonstration property.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12 items-stretch">
      {/* Left Architectural Brand Column */}
      <div className="lg:col-span-6 relative bg-[#0A192F] text-white flex flex-col justify-between overflow-hidden min-h-[280px] lg:min-h-screen">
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
      <div className="lg:col-span-6 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-lg space-y-6">
          {!user ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-slate-900 font-display">
                  Sign in to RenTrack
                </h2>
                <p className="text-sm text-slate-600">
                  Authenticate with your verified Google work account to access your hotel property or launch the isolated demonstration environment.
                </p>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={signingIn}
                onClick={handleGoogleSignIn}
                className="w-full flex items-center justify-center gap-3 px-5 py-3.5 rounded-xl bg-[#0A192F] text-white font-semibold text-sm hover:bg-slate-800 disabled:opacity-60 transition-colors min-h-[48px]"
              >
                <ShieldCheck className="w-5 h-5 text-teal-400" />
                {signingIn ? 'Signing in...' : 'Continue with Google'}
              </button>

              <div className="pt-4 border-t border-slate-100 space-y-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Works on desktop, iPhone, and Android browsers as an installable PWA.</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-slate-900 truncate">
                    {user.displayName || user.email}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{user.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void signOut(auth)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[40px] shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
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
                          <div className="text-sm font-medium text-slate-900 truncate">
                            {m.hotelName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {m.role.replace('_', ' ')} · {m.department}
                            {m.isDemo ? ' · Isolated Demo' : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onSelectHotel(m.hotelId)}
                          className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 min-h-[40px] shrink-0"
                        >
                          Open
                        </button>
                      </div>
                    ))}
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
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {inv.hotelName}
                          </div>
                          <div className="text-xs text-slate-600">
                            Role: {inv.role.replace('_', ' ')} · Dept: {inv.department}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction === `invite_${inv.id}`}
                          onClick={() => void handleAcceptInvite(inv)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 min-h-[40px]"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          Join Property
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
                      Demonstration Environment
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

              {/* Create New Live Hotel Property */}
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
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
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
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Time Zone
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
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
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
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
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
