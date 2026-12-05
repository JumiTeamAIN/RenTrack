import { useCallback, useEffect, useState } from 'react';
import { compareDeployment, readBuildId, RELEASE_ID, type DeploymentHealth } from '../lib/releaseInfo';

declare const __RENTRACK_BUILD_ID__: string;
const localBuild = readBuildId(typeof __RENTRACK_BUILD_ID__ === 'undefined' ? null : __RENTRACK_BUILD_ID__);

export function DeploymentStatus() {
  const [health, setHealth] = useState<DeploymentHealth | null>(null);
  const [busy, setBusy] = useState(true);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    try {
      const response = await fetch('/api/health', { cache: 'no-store', signal });
      if (!response.ok) throw new Error('Health unavailable');
      const data = await response.json();
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid health response');
      if (!signal?.aborted) setHealth(data);
    } catch {
      if (!signal?.aborted) setHealth(null);
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);
  const state = compareDeployment(health, RELEASE_ID, localBuild);
  const status = {
    unreachable: 'Backend health unavailable',
    legacy: 'Backend does not report a release version',
    mismatch: 'Version mismatch — verify publishing and refresh',
    'release-only': 'Release labels match; build fingerprint unavailable',
    matched: 'Release and served frontend build match',
  }[state];
  return (
    <section aria-label="Deployment information" className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-600 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">RenTrack · {RELEASE_ID}</span>
        <button type="button" onClick={() => void refresh()} disabled={busy} className="min-h-[44px] px-3 rounded-lg border border-slate-300 hover:bg-slate-50">Refresh deployment status</button>
      </div>
      <p role="status" className={state === 'mismatch' || state === 'legacy' ? 'font-semibold text-amber-800' : ''}>{busy ? 'Checking deployment…' : status}</p>
      <p>Browser build: {localBuild || 'Unavailable'} · Backend release: {typeof health?.releaseId === 'string' ? health.releaseId : 'Unavailable'}</p>
      <p>Served frontend build: {readBuildId(health?.frontendBuildId) || 'Unavailable'} · Runtime revision: {typeof health?.runtimeRevision === 'string' ? health.runtimeRevision : 'Unavailable'}</p>
      <p>Build checkout commit: {typeof health?.buildGitCommit === 'string' && /^[a-f0-9]{40}$/.test(health.buildGitCommit) ? health.buildGitCommit : 'Unavailable (not provided by build environment)'}</p>
      <p>Permanent photo storage: {health?.durableMediaConfigured === true ? 'Configured (upload verification required)' : health?.durableMediaConfigured === false ? 'Not configured' : 'Unknown'}</p>
    </section>
  );
}
