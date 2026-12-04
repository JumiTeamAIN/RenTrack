import React, { useMemo, useState } from 'react';
import { BarChart3, Download, ShieldCheck } from 'lucide-react';
import { downloadCsv } from '../lib/csvExport';
import { addDaysDateKey, formatShortDateTime, toDate, todayDateKey } from '../lib/firebase';
import type {
  AuditLogEntry,
  HotelProperty,
  LostFoundItem,
  PackageRecord,
  UserRole,
} from '../types';

interface ReportsViewProps {
  hotel: HotelProperty;
  effectiveRole: UserRole;
  packages: PackageRecord[];
  lostFound: LostFoundItem[];
  auditLogs: AuditLogEntry[];
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  hotel,
  effectiveRole,
  packages,
  lostFound,
  auditLogs,
}) => {
  const [reportTab, setReportTab] = useState<'packages' | 'lost_found' | 'audit'>('packages');
  const today = todayDateKey();
  const weekAgo = addDaysDateKey(today, -7);
  const monthAgo = addDaysDateKey(today, -30);
  const soonDate = addDaysDateKey(today, 14);

  const pkgStats = useMemo(() => {
    const receivedToday = packages.filter((p) => p.receivedDateKey === today).length;
    const receivedWeek = packages.filter((p) => p.receivedDateKey >= weekAgo).length;
    const receivedMonth = packages.filter((p) => p.receivedDateKey >= monthAgo).length;
    const collected = packages.filter((p) => p.status === 'Collected');
    const outstanding = packages.filter(
      (p) => !['Collected', 'Returned to Sender', 'Disposed', 'Donated'].includes(p.status)
    );

    // Average hours before collection
    const durationsHrs: number[] = [];
    for (const p of collected) {
      const start = toDate(p.createdAt);
      const end = toDate(p.releasedAt);
      if (start && end && end.getTime() >= start.getTime()) {
        durationsHrs.push((end.getTime() - start.getTime()) / 3600_000);
      }
    }
    const avgCollectionHrs =
      durationsHrs.length > 0
        ? (durationsHrs.reduce((a, b) => a + b, 0) / durationsHrs.length).toFixed(1)
        : '—';

    const aging7Plus = outstanding.filter((p) => p.receivedDateKey <= weekAgo).length;

    const byCarrier = new Map<string, number>();
    const byDept = new Map<string, number>();
    for (const p of packages) {
      byCarrier.set(p.carrier, (byCarrier.get(p.carrier) ?? 0) + 1);
      byDept.set(p.receivedDepartment, (byDept.get(p.receivedDepartment) ?? 0) + 1);
    }

    return {
      receivedToday,
      receivedWeek,
      receivedMonth,
      collectedCount: collected.length,
      outstandingCount: outstanding.length,
      avgCollectionHrs,
      aging7Plus,
      byCarrier: Array.from(byCarrier.entries()).sort((a, b) => b[1] - a[1]),
      byDept: Array.from(byDept.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [packages, today, weekAgo, monthAgo]);

  const lfStats = useMemo(() => {
    const total = lostFound.length;
    const returned = lostFound.filter((i) => i.status === 'Claimed' || i.status === 'Shipped').length;
    const reunionRate = total > 0 ? Math.round((returned / total) * 100) : 0;
    const unclaimed = lostFound.filter((i) =>
      ['Unclaimed', 'Potential Match', 'Claim Pending', 'Transferred'].includes(i.status)
    ).length;
    const approaching = lostFound.filter(
      (i) => !['Claimed', 'Shipped', 'Donated', 'Disposed'].includes(i.status) && i.retentionDeadline <= soonDate
    ).length;
    const disposedOrDonated = lostFound.filter(
      (i) => i.status === 'Donated' || i.status === 'Disposed'
    ).length;

    const byCategory = new Map<string, number>();
    const byLocation = new Map<string, number>();
    for (const i of lostFound) {
      byCategory.set(i.category, (byCategory.get(i.category) ?? 0) + 1);
      byLocation.set(i.locationFound, (byLocation.get(i.locationFound) ?? 0) + 1);
    }

    return {
      total,
      returned,
      reunionRate,
      unclaimed,
      approaching,
      disposedOrDonated,
      byCategory: Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1]),
      byLocation: Array.from(byLocation.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8),
    };
  }, [lostFound, soonDate]);

  if (effectiveRole === 'associate') {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900">Manager or Admin Access Required</h2>
        <p className="text-xs text-slate-500">
          Operational analytics and audit history reports are restricted to Managers and Hotel Administrators.
        </p>
      </div>
    );
  }

  const exportPackagesCsv = () => {
    downloadCsv(
      `rentrack-packages-${hotel.id}-${today}.csv`,
      [
        'Package Code',
        'Recipient Name',
        'Recipient Type',
        'Room',
        'Carrier',
        'Tracking Number',
        'Storage Location',
        'Status',
        'Received Date',
        'Received By',
        'Department',
        'Released To',
        'Released By',
        'Disposition Approved By',
        'Disposition Reason',
      ],
      packages.map((p) => [
        p.packageCode,
        p.recipientName,
        p.recipientType,
        p.roomNumber ?? '',
        p.carrier,
        p.trackingNumber ?? '',
        p.storageLocationName,
        p.status,
        p.receivedDateKey,
        p.receivedByName,
        p.receivedDepartment,
        p.releasedToName ?? '',
        p.releasedByName ?? '',
        p.dispositionApprovedByName ?? '',
        p.dispositionReason ?? '',
      ])
    );
  };

  const exportLostFoundCsv = () => {
    downloadCsv(
      `rentrack-lost-found-${hotel.id}-${today}.csv`,
      [
        'Item Code',
        'Category',
        'Item Type',
        'Color',
        'Brand',
        'Location Found',
        'Date Found',
        'Storage Location',
        'Status',
        'Retention Deadline',
        'Logged By',
        'Released To',
        'Disposition Approved By',
      ],
      lostFound.map((i) => [
        i.itemCode,
        i.category,
        i.itemType,
        i.color ?? '',
        i.brand ?? '',
        i.locationFound,
        i.dateFound,
        i.storageLocationName,
        i.status,
        i.retentionDeadline,
        i.loggedByName,
        i.releasedToName ?? '',
        i.dispositionApprovedByName ?? '',
      ])
    );
  };

  const exportAuditCsv = () => {
    downloadCsv(
      `rentrack-audit-log-${hotel.id}-${today}.csv`,
      ['Timestamp', 'Entity Type', 'Entity ID', 'Action', 'Actor', 'Role', 'Department', 'Summary'],
      auditLogs.map((a) => [
        formatShortDateTime(a.createdAt),
        a.entityType,
        a.entityId,
        a.action,
        a.actorName,
        a.actorRole,
        a.actorDepartment,
        a.summary,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Reports &amp; Operational Analytics
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Live database metrics and accountability records for {hotel.name}.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={exportPackagesCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Packages CSV</span>
          </button>
          <button
            type="button"
            onClick={exportLostFoundCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 min-h-[40px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Lost &amp; Found CSV</span>
          </button>
          <button
            type="button"
            onClick={exportAuditCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0A192F] text-xs font-semibold text-white hover:bg-slate-800 min-h-[40px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Audit CSV</span>
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setReportTab('packages')}
          className={`px-4 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
            reportTab === 'packages' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Package Analytics
        </button>
        <button
          type="button"
          onClick={() => setReportTab('lost_found')}
          className={`px-4 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
            reportTab === 'lost_found' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Lost &amp; Found Analytics
        </button>
        <button
          type="button"
          onClick={() => setReportTab('audit')}
          className={`px-4 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
            reportTab === 'audit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          Operational Audit Trail ({auditLogs.length})
        </button>
      </div>

      {reportTab === 'packages' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Received Today</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                {pkgStats.receivedToday}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Last 7 Days</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                {pkgStats.receivedWeek}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Last 30 Days</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                {pkgStats.receivedMonth}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Collected</div>
              <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
                {pkgStats.collectedCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Outstanding</div>
              <div className="text-2xl font-bold text-teal-700 font-mono tabular-nums mt-1">
                {pkgStats.outstandingCount}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Avg Pickup Time</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                {pkgStats.avgCollectionHrs === '—' ? '—' : `${pkgStats.avgCollectionHrs}h`}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-teal-700" />
                <h2 className="text-sm font-semibold text-slate-900">Packages by Carrier</h2>
              </div>
              {pkgStats.byCarrier.length === 0 ? (
                <div className="text-xs text-slate-500">No package records yet.</div>
              ) : (
                <div className="space-y-2.5">
                  {pkgStats.byCarrier.map(([carrier, count]) => (
                    <div key={carrier} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-medium text-slate-800">{carrier}</span>
                        <span className="font-mono tabular-nums text-slate-600">{count}</span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-600 rounded-full"
                          style={{ width: `${Math.round((count / packages.length) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Receiving Department Activity &amp; Aging
              </h2>
              <div className="text-xs text-slate-600">
                Outstanding packages 7+ days old:{' '}
                <strong className="font-mono tabular-nums text-amber-700">
                  {pkgStats.aging7Plus}
                </strong>
              </div>
              <div className="divide-y divide-slate-100 pt-1">
                {pkgStats.byDept.map(([dept, count]) => (
                  <div key={dept} className="py-2 flex justify-between text-xs">
                    <span className="text-slate-700">{dept}</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900">
                      {count} packages
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {reportTab === 'lost_found' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total Found</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">{lfStats.total}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Returned</div>
              <div className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1">
                {lfStats.returned}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Reunited Rate</div>
              <div className="text-2xl font-bold text-teal-700 font-mono tabular-nums mt-1">
                {lfStats.reunionRate}%
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Unclaimed</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                {lfStats.unclaimed}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Retention Alerts</div>
              <div className="text-2xl font-bold text-amber-700 font-mono tabular-nums mt-1">
                {lfStats.approaching}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Donated / Disposed</div>
              <div className="text-2xl font-bold font-mono tabular-nums mt-1">
                {lfStats.disposedOrDonated}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Items by Category</h2>
              <div className="divide-y divide-slate-100">
                {lfStats.byCategory.map(([cat, count]) => (
                  <div key={cat} className="py-2 flex justify-between text-xs">
                    <span className="text-slate-700">{cat}</span>
                    <span className="font-mono tabular-nums font-semibold">{count}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Top Locations Found</h2>
              <div className="divide-y divide-slate-100">
                {lfStats.byLocation.map(([loc, count]) => (
                  <div key={loc} className="py-2 flex justify-between text-xs">
                    <span className="text-slate-700">{loc}</span>
                    <span className="font-mono tabular-nums font-semibold">{count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {reportTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4">Time</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Module</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatShortDateTime(log.createdAt)}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{log.actorName}</div>
                    <div className="text-slate-500">
                      {log.actorRole} · {log.actorDepartment}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{log.entityType}</td>
                  <td className="py-3 px-4 font-medium text-slate-800">{log.action}</td>
                  <td className="py-3 px-4 text-slate-700">{log.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
