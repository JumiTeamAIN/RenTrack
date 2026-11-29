import React, { useEffect, useState } from 'react';
import {
  Building2,
  Cpu,
  FlaskConical,
  LogOut,
  MapPin,
  Plus,
  QrCode,
  RotateCcw,
  Shield,
  Users,
} from 'lucide-react';
import { provisionOrResetDemoHotel } from '../lib/demoData';
import {
  inviteEmployeeToHotel,
  saveStorageLocation,
  updateEmployeeAccount,
  updateHotelConfiguration,
} from '../lib/hotelService';
import type {
  AIModelId,
  EmployeeInvite,
  EmployeeRecord,
  HotelProperty,
  StorageLocation,
  UserRole,
} from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  hotel: HotelProperty;
  employee: EmployeeRecord;
  effectiveRole: UserRole;
  employees: EmployeeRecord[];
  invites: EmployeeInvite[];
  storageLocations: StorageLocation[];
  simulateOutage: boolean;
  onToggleOutage: (val: boolean) => void;
  onSignOut: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  hotel,
  employee,
  effectiveRole,
  employees,
  invites,
  storageLocations,
  simulateOutage,
  onToggleOutage,
  onSignOut,
}) => {
  const isAdmin = effectiveRole === 'hotel_admin';

  const [tab, setTab] = useState<'property' | 'locations' | 'team' | 'ai'>('property');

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

  // Invite form
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invRole, setInvRole] = useState<UserRole>('associate');
  const [invDept, setInvDept] = useState(hotel.departments[0] ?? 'Front Desk');

  // AI Settings
  const [aiModel, setAiModel] = useState<AIModelId>(hotel.aiModel);
  const [aiLimit, setAiLimit] = useState(hotel.aiMonthlyLimit);
  const [aiEnabled, setAiEnabled] = useState(hotel.aiEnabled);

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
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

  const showNotice = (msg: string) => {
    setStatusMsg(msg);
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save settings.');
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save AI settings.');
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to add storage location.');
    } finally {
      setBusy(false);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || busy || !invEmail.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await inviteEmployeeToHotel({
        hotel,
        actor: employee,
        email: invEmail,
        displayName: invName,
        role: invRole,
        department: invDept,
      });
      setInvEmail('');
      setInvName('');
      showNotice('Employee invitation created. They can join upon Google sign-in.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create invitation.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    if (!hotel.isDemo || busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await provisionOrResetDemoHotel({
        uid: employee.uid,
        email: employee.email,
        displayName: employee.displayName,
      });
      showNotice('Demonstration hotel data reset to clean baseline.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reset demo data.');
    } finally {
      setBusy(false);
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
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
            tab === 'property' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Property &amp; Policies</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('locations')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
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
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
                tab === 'team' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Team &amp; Roles</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('ai')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
                tab === 'ai' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Cpu className="w-3.5 h-3.5" />
              <span>AI &amp; Platform</span>
            </button>
          </>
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
                        })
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
            <h2 className="text-sm font-semibold text-slate-900">Invite Employee Account</h2>
            <div className="grid sm:grid-cols-5 gap-3">
              <input
                type="email"
                required
                placeholder="Employee Google Email *"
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
                className="px-4 py-2.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 min-h-[40px]"
              >
                Send Property Invite
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-100 text-xs font-semibold text-slate-600">
              Active &amp; Deactivated Property Accounts ({employees.length})
            </div>
            <div className="divide-y divide-slate-100">
              {employees.map((emp) => (
                <div
                  key={emp.uid}
                  className="p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{emp.displayName}</div>
                    <div className="text-xs text-slate-500">
                      {emp.email} · {emp.department} · {emp.status}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={emp.role}
                      disabled={emp.uid === employee.uid}
                      onChange={(e) =>
                        void updateEmployeeAccount({
                          hotelId: hotel.id,
                          actor: employee,
                          target: emp,
                          role: e.target.value as UserRole,
                          department: emp.department,
                          status: emp.status,
                        })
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
                          })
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
            <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
              <div className="text-xs font-semibold text-slate-600">Invitations</div>
              {invites.map((inv) => (
                <div key={inv.id} className="text-xs text-slate-700 flex justify-between">
                  <span>
                    {inv.email} ({inv.role} · {inv.department})
                  </span>
                  <span className="font-medium text-slate-500">{inv.status}</span>
                </div>
              ))}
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
    </div>
  );
};
