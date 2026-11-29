import React from 'react';
import {
  BarChart3,
  Building2,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Package,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { EmployeeRecord, HotelProperty, NavTab, UserMembership, UserRole } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AppShellProps {
  hotel: HotelProperty;
  employee: EmployeeRecord;
  effectiveRole: UserRole;
  demoRoleOverride: UserRole | null;
  onChangeDemoRole: (role: UserRole | null) => void;
  memberships: UserMembership[];
  activeTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  onSwitchHotel: (hotelId: string) => void;
  onSignOut: () => void;
  simulateOutage: boolean;
  onToggleOutage: (val: boolean) => void;
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({
  hotel,
  employee,
  effectiveRole,
  demoRoleOverride,
  onChangeDemoRole,
  memberships,
  activeTab,
  onNavigate,
  onSwitchHotel,
  onSignOut,
  simulateOutage,
  onToggleOutage,
  children,
}) => {
  const isOnline = useOnlineStatus();

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    visible: boolean;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
    { id: 'packages', label: 'Packages', icon: Package, visible: true },
    { id: 'lost_found', label: 'Lost & Found', icon: Sparkles, visible: true },
    { id: 'search', label: 'Search', icon: Search, visible: true },
    {
      id: 'reports',
      label: 'Reports',
      icon: BarChart3,
      visible: effectiveRole === 'hotel_admin' || effectiveRole === 'manager',
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
      visible: true,
    },
  ];

  const visibleNav = navItems.filter((item) => item.visible);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0A192F] text-white border-r border-slate-800 z-30">
        <div className="p-5 border-b border-slate-800/80">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-lg font-bold tracking-tight font-display">RenTrack</div>
              <div className="text-[11px] text-teal-300">by Team AIN · Capture. Track. Return.</div>
            </div>
          </div>

          {/* Property Switcher */}
          <div className="mt-4">
            <label htmlFor="property-switcher" className="sr-only">
              Active Hotel Property
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                id="property-switcher"
                value={hotel.id}
                onChange={(e) => onSwitchHotel(e.target.value)}
                className="w-full bg-[#112642] border border-slate-700/80 rounded-lg pl-9 pr-3 py-2 text-xs font-medium text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                {memberships.map((m) => (
                  <option key={m.hotelId} value={m.hotelId}>
                    {m.hotelName}
                  </option>
                ))}
                <option value="__onboarding__">+ Add / Switch Property</option>
              </select>
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors min-h-[44px] ${
                  active
                    ? 'bg-teal-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          {hotel.isDemo && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-400/30 p-2.5 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                <span>Demo Role Preview</span>
              </div>
              <select
                value={demoRoleOverride ?? employee.role}
                onChange={(e) =>
                  onChangeDemoRole(
                    e.target.value === employee.role ? null : (e.target.value as UserRole)
                  )
                }
                aria-label="Demo role preview selector"
                className="w-full bg-[#0A192F] border border-slate-700 rounded px-2 py-1 text-xs text-white"
              >
                <option value="hotel_admin">Hotel Administrator</option>
                <option value="manager">Manager</option>
                <option value="associate">Associate</option>
              </select>
            </div>
          )}

          <PWAInstallButton variant="sidebar" />

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">{employee.displayName}</div>
              <div className="text-[11px] text-slate-400 truncate">
                {effectiveRole.replace('_', ' ')} · {employee.department}
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Header (44px) */}
      <header className="lg:hidden sticky top-0 z-30 h-11 bg-[#0A192F] text-white px-4 flex items-center justify-between gap-3 border-b border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-bold text-base font-display whitespace-nowrap">RenTrack</span>
          <span className="text-slate-400 text-xs" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-300 truncate">{hotel.name}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton variant="compact" />
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="p-2 rounded-lg text-slate-300 hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Viewport */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Contextual Top Banners (Demo / AI Outage / Offline) */}
        {(hotel.isDemo || simulateOutage || !isOnline) && (
          <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              {hotel.isDemo && (
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-800">
                  <FlaskConical className="w-3.5 h-3.5" />
                  Isolated Demonstration Environment (Fictional Sample Data)
                </span>
              )}
              {simulateOutage && (
                <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  AI Outage Simulation Active — Manual fallback workflows engaged
                </span>
              )}
              {!isOnline && (
                <span className="inline-flex items-center gap-1.5 font-medium text-amber-800">
                  <WifiOff className="w-3.5 h-3.5" />
                  Offline — Cached records visible; writes sync when reconnected
                </span>
              )}
            </div>
            {(hotel.isDemo || effectiveRole === 'hotel_admin') && (
              <button
                type="button"
                onClick={() => onToggleOutage(!simulateOutage)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2"
              >
                {simulateOutage ? 'Restore AI Service' : 'Simulate AI Outage'}
              </button>
            )}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation Bar (52px height, under 15% mobile viewport cap) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div
          className={`grid ${
            effectiveRole === 'associate' ? 'grid-cols-4' : 'grid-cols-5'
          } h-13`}
        >
          {visibleNav
            .filter((item) => item.id !== 'settings')
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`flex flex-col items-center justify-center min-h-[44px] ${
                    active ? 'text-teal-700 font-semibold' : 'text-slate-500'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] mt-0.5 truncate max-w-[68px]">
                    {item.label}
                  </span>
                </button>
              );
            })}
        </div>
      </nav>
    </div>
  );
};
