import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  PackageCheck,
  PackagePlus,
  PlusCircle,
  Search,
  Sparkles,
} from 'lucide-react';
import { addDaysDateKey, formatShortDateTime, toDate, todayDateKey } from '../lib/firebase';
import type {
  AuditLogEntry,
  EmployeeRecord,
  GuestClaimReport,
  HotelProperty,
  LostFoundItem,
  NavTab,
  PackageRecord,
} from '../types';

interface DashboardViewProps {
  hotel: HotelProperty;
  employee: EmployeeRecord;
  packages: PackageRecord[];
  lostFound: LostFoundItem[];
  claims: GuestClaimReport[];
  auditLogs: AuditLogEntry[];
  onStartScanPackage: () => void;
  onStartLogFoundItem: () => void;
  onNavigate: (tab: NavTab, searchPrefill?: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  hotel,
  employee,
  packages,
  lostFound,
  claims,
  auditLogs,
  onStartScanPackage,
  onStartLogFoundItem,
  onNavigate,
}) => {
  const [quickSearch, setQuickSearch] = useState('');
  const [today, setToday] = useState(() => todayDateKey());
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayDateKey()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const soonDate = addDaysDateKey(today, 7);
  const packageRetention = hotel.packageRetentionDays ?? 90;

  const metrics = useMemo(() => {
    const receivedToday = packages.filter((p) => p.receivedDateKey === today).length;
    const awaitingPickup = packages.filter(
      (p) => p.status === 'Received' || p.status === 'Awaiting Pickup' || p.status === 'Transferred'
    ).length;
    const collectedToday = packages.filter((p) => {
      if (p.status !== 'Collected') return false;
      const rel = toDate(p.releasedAt);
      if (!rel) return false;
      return rel.toISOString().slice(0, 10) === today;
    }).length;

    const unclaimedItems = lostFound.filter(
      (item) =>
        item.status === 'Unclaimed' ||
        item.status === 'Potential Match' ||
        item.status === 'Claim Pending' ||
        item.status === 'Transferred'
    );

    // A review deadline is advisory only. Never remove records or change item status here.
    const retentionQueue = [
      ...packages.filter((p) => !['Collected', 'Returned to Sender'].includes(p.status) && /^\d{4}-\d{2}-\d{2}$/.test(p.receivedDateKey)).map((p) => ({
        id: `pkg-${p.id}`, tab: 'packages' as const, name: `${p.recipientName} (${p.packageCode})`,
        location: p.storageLocationName, start: p.receivedDateKey, deadline: addDaysDateKey(p.receivedDateKey, packageRetention), status: p.status,
      })),
      ...lostFound.filter((i) => !['Claimed', 'Shipped', 'Donated', 'Disposed'].includes(i.status) && /^\d{4}-\d{2}-\d{2}$/.test(i.retentionDeadline)).map((i) => ({
        id: `lf-${i.id}`, tab: 'lost_found' as const, name: `${i.itemType} (${i.itemCode})`,
        location: i.storageLocationName, start: i.dateFound, deadline: i.retentionDeadline, status: i.status,
      })),
    ].filter((i) => i.deadline <= soonDate).sort((a, b) => a.deadline.localeCompare(b.deadline));
    const approachingRetention = retentionQueue.filter((i) => i.deadline > today);
    const dueRetention = retentionQueue.filter((i) => i.deadline <= today);

    const managementAttention = [
      ...packages.filter((p) => p.status === 'Exception / Investigation' && !dueRetention.some((i) => i.id === `pkg-${p.id}`)),
      ...lostFound.filter((i) => i.status === 'Pending Disposal' && !dueRetention.some((r) => r.id === `lf-${i.id}`)),
      ...dueRetention,
    ];

    return {
      receivedToday,
      awaitingPickup,
      collectedToday,
      unclaimedCount: unclaimedItems.length,
      approachingRetention,
      dueRetention,
      retentionQueue,
      attentionCount: managementAttention.length,
    };
  }, [packages, lostFound, today, soonDate, packageRetention]);

  const handleQuickSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickSearch.trim()) return;
    onNavigate('search', quickSearch.trim());
  };

  return (
    <div className="space-y-6">
      {/* Header & Two Prominent Primary Action Buttons */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight font-display">
            {hotel.name}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Signed in as {employee.displayName} · {employee.department} · {today}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onStartScanPackage}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors min-h-[48px] whitespace-nowrap"
          >
            <PackagePlus className="w-5 h-5 shrink-0" />
            <span>Scan Package</span>
          </button>
          <button
            type="button"
            onClick={onStartLogFoundItem}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 transition-colors min-h-[48px] whitespace-nowrap"
          >
            <PlusCircle className="w-5 h-5 shrink-0" />
            <span>Log Found Item</span>
          </button>
        </div>
      </div>

      {/* Universal Quick Search */}
      <form onSubmit={handleQuickSearch} className="relative">
        <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={quickSearch}
          onChange={(e) => setQuickSearch(e.target.value)}
          placeholder="Search packages by guest name or tracking, or describe a lost item..."
          className="w-full bg-white border border-slate-200 rounded-xl pl-12 pr-28 py-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[48px]"
        />
        <button
          type="submit"
          className="absolute right-2 top-1/2 -translate-y-1/2 px-4 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 transition-colors min-h-[36px]"
        >
          Search
        </button>
      </form>

      {/* 6 Operational KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('packages')}
          className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors"
        >
          <div className="text-xs font-medium text-slate-500">Packages Received Today</div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 font-mono tabular-nums">
            {metrics.receivedToday}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('packages')}
          className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors"
        >
          <div className="text-xs font-medium text-slate-500">Awaiting Pickup</div>
          <div className="text-2xl font-bold text-teal-700 mt-1.5 font-mono tabular-nums">
            {metrics.awaitingPickup}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('packages')}
          className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors"
        >
          <div className="text-xs font-medium text-slate-500">Collected Today</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1.5 font-mono tabular-nums">
            {metrics.collectedToday}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('lost_found')}
          className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors"
        >
          <div className="text-xs font-medium text-slate-500">Unclaimed Lost &amp; Found</div>
          <div className="text-2xl font-bold text-slate-900 mt-1.5 font-mono tabular-nums">
            {metrics.unclaimedCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('lost_found')}
          className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors"
        >
          <div className="text-xs font-medium text-slate-500">Approaching Retention</div>
          <div
            className={`text-2xl font-bold mt-1.5 font-mono tabular-nums ${
              metrics.approachingRetention.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {metrics.approachingRetention.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('lost_found')}
          className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors"
        >
          <div className="text-xs font-medium text-slate-500">Needs Attention</div>
          <div
            className={`text-2xl font-bold mt-1.5 font-mono tabular-nums ${
              metrics.attentionCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {metrics.attentionCount}
          </div>
        </button>
      </div>

      {/* Two-Column Operational Feed: Attention/Retention + Recent Activity */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Management Attention & Retention Deadlines */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Retention Deadlines &amp; Attention Queue
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('packages')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1"
            >
              <span>Packages</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="px-5 py-3 bg-amber-50 text-xs text-amber-900">{metrics.dueRetention.length} due for review · {metrics.approachingRetention.length} due within 7 days. Review hotel policy and any claims or holds before disposition. No items are automatically deleted.</div>
          <div className="divide-y divide-slate-100">
            {metrics.retentionQueue.length === 0 &&
            packages.filter((p) => p.status === 'Exception / Investigation').length === 0 &&
            claims.filter((c) => c.claimStatus === 'Open').length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No retention deadlines or exception flags require immediate attention.
              </div>
            ) : (
              <>
                {metrics.retentionQueue.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate(item.tab)}
                    className="w-full px-5 py-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{item.name}</div>
                      <div className="text-xs text-slate-500">{item.tab === 'packages' ? 'Package' : 'Lost & Found'} · {item.location} · Review {item.deadline}</div>
                      <div className="text-xs text-slate-500">Logged date: {item.start} · {item.status}</div>
                    </div>
                    <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${item.deadline <= today ? 'text-red-700' : 'text-amber-700'}`}>
                      {item.deadline <= today ? 'Review required' : 'Due within 7 days'}
                    </span>
                  </button>
                ))}

                {packages
                  .filter((p) => p.status === 'Exception / Investigation')
                  .slice(0, 3)
                  .map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => onNavigate('packages')}
                      className="w-full px-5 py-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {pkg.recipientName} ({pkg.packageCode})
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {pkg.carrier} · {pkg.condition} · {pkg.storageLocationName}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 whitespace-nowrap shrink-0">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Exception
                      </span>
                    </button>
                  ))}

                {claims
                  .filter((c) => c.claimStatus === 'Open')
                  .slice(0, 2)
                  .map((claim) => (
                    <button
                      key={claim.id}
                      type="button"
                      onClick={() => onNavigate('lost_found')}
                      className="w-full px-5 py-3.5 text-left hover:bg-slate-50 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          Guest Claim: {claim.guestName}
                        </div>
                        <div className="text-xs text-slate-500 truncate">
                          {claim.itemDescription}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 whitespace-nowrap shrink-0">
                        <Sparkles className="w-3.5 h-3.5" />
                        Open Claim
                      </span>
                    </button>
                  ))}
              </>
            )}
          </div>
        </section>

        {/* Recent Property Activity */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-teal-700" />
              <h2 className="text-sm font-semibold text-slate-900">Recent Activity</h2>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">
              {auditLogs.length} events
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {auditLogs.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No operational activity logged yet. Scan a package or log a found item to begin.
              </div>
            ) : (
              auditLogs.slice(0, 8).map((log) => (
                <div key={log.id} className="px-5 py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm text-slate-900">{log.summary}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {log.actorName} · {log.actorDepartment} · {log.action}
                    </div>
                  </div>
                  <span className="text-xs text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
                    {formatShortDateTime(log.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
