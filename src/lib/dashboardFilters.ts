// Shared dashboard and inventory predicates. Receipt keys are already stored as local dates.
export type PackageMetric = 'received-today' | 'awaiting-pickup' | 'collected-today';
export type FoundMetric = 'unclaimed' | 'retention' | 'attention';
type PackageFields = {status:string; receivedDateKey:string; releasedAt?:unknown};
type FoundFields = {status:string; retentionDeadline:string};
export function localDateKey(date: Date): string {
  if (!Number.isFinite(date.getTime())) return '';
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}
export function collectedDateKey(value: unknown): string {
  try {
    if (value instanceof Date) return localDateKey(value);
    if (typeof value === 'string') return localDateKey(new Date(value));
    if (value && typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
      const date = value.toDate();
      return date instanceof Date ? localDateKey(date) : '';
    }
  } catch { /* invalid historical timestamp */ }
  return '';
}
export function matchesPackageMetric(p: PackageFields, metric: PackageMetric, today:string): boolean {
  if (metric === 'received-today') return p.receivedDateKey === today;
  if (metric === 'awaiting-pickup') return ['Received','Awaiting Pickup','Transferred'].includes(p.status);
  return p.status === 'Collected' && collectedDateKey(p.releasedAt) === today;
}
export function matchesFoundMetric(item: FoundFields, metric: FoundMetric, today:string, soon:string): boolean {
  if (metric === 'unclaimed') return ['Unclaimed','Potential Match','Claim Pending','Transferred'].includes(item.status);
  const open = !['Claimed','Shipped','Donated','Disposed'].includes(item.status);
  const deadline = /^\d{4}-\d{2}-\d{2}$/.test(item.retentionDeadline);
  if (metric === 'retention') return open && deadline && item.retentionDeadline <= soon;
  return open && (item.status === 'Pending Disposal' || (deadline && item.retentionDeadline <= today));
}
export function isPackageAttention(p: {status:string}): boolean { return p.status === 'Exception / Investigation'; }
export function initialPackageFilters(metric?:string) {
  return {status:metric==='received-today'?'all':metric==='collected-today'?'Collected':metric==='awaiting-pickup'?'pickup':metric==='exceptions'?'Exception / Investigation':'active',
    age:metric==='received-today'?'today':metric==='collected-today'?'collected-today':'all'};
}
