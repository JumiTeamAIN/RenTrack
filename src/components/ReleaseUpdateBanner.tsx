import { useEffect, useRef, useState } from 'react';
import { compareDeployment, readBuildId, RELEASE_ID } from '../lib/releaseInfo';

declare const __RENTRACK_BUILD_ID__: string;
const localBuild = readBuildId(typeof __RENTRACK_BUILD_ID__ === 'undefined' ? null : __RENTRACK_BUILD_ID__);
const CHECK_INTERVAL = 5 * 60 * 1000;

// Only the tab whose user explicitly confirms an update requests a reload.
export function ReleaseUpdateBanner() {
  const registration = useRef<ServiceWorkerRegistration | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [mismatch, setMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let disposed = false;
    let checking = false;
    const controller = new AbortController();
    const sync = () => { if (!disposed) setWaiting(Boolean(registration.current?.waiting)); };
    const onInstalling = () => {
      const worker = registration.current?.installing;
      worker?.addEventListener('statechange', sync);
      sync();
    };
    const check = async () => {
      if (disposed || checking || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const response = await fetch('/api/health', {cache:'no-store', signal:controller.signal});
        if (response.ok) {
          const result = await response.json();
          if (!disposed) setMismatch(compareDeployment(result, RELEASE_ID, localBuild) === 'mismatch');
        }
      } catch { /* Offline or temporary health failure is not evidence of a new release. */ }
      try { await registration.current?.update(); } catch { /* Retry on next focus or interval. */ }
      finally { checking = false; sync(); }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', {scope:'/', updateViaCache:'none'}).then(reg => {
        if (disposed) return;
        registration.current = reg;
        reg.addEventListener('updatefound', onInstalling);
        onInstalling();
        void check();
      }).catch(() => { /* The online application remains usable without a worker. */ });
      navigator.serviceWorker.addEventListener('controllerchange', sync);
    }
    void check();
    const interval = window.setInterval(() => void check(), CHECK_INTERVAL);
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      disposed = true;
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      registration.current?.removeEventListener('updatefound', onInstalling);
      if ('serviceWorker' in navigator) navigator.serviceWorker.removeEventListener('controllerchange', sync);
    };
  }, []);
  async function applyUpdate() {
    if (busy || !window.confirm('Save or finish any work in progress in all RenTrack tabs before updating. Reload this tab now?')) return;
    setBusy(true); setError('');
    try {
      const reg = registration.current;
      if (reg) {
        await reg.update().catch(() => undefined);
        const worker = reg.waiting;
        if (worker) {
          await new Promise<void>((resolve,reject) => {
            const cleanup = () => { clearTimeout(timer); worker.removeEventListener('statechange', onState); };
            const onState = () => {
              if (worker.state === 'activated') { cleanup(); resolve(); }
              else if (worker.state === 'redundant') { cleanup(); reject(new Error('Update replaced')); }
            };
            const timer = window.setTimeout(() => { cleanup(); reject(new Error('Update activation timed out')); }, 15000);
            worker.addEventListener('statechange', onState);
            worker.postMessage({type:'SKIP_WAITING'});
            onState();
          });
        } else if (reg.installing) {
          throw new Error('Update still downloading');
        }
      }
      // No automatic reload on polling, focus or another tab's activation.
      window.location.reload();
    } catch {
      setError('Update is not ready yet. Your current work is unchanged. Try again after saving.');
      setBusy(false);
    }
  }
  if (!waiting && !mismatch) return null;
  return <aside role="status" className="sticky top-0 z-[100] bg-amber-50 border-b border-amber-300 px-4 py-3 text-sm text-amber-950 flex flex-wrap items-center justify-between gap-3">
    <div><strong>RenTrack update available.</strong> Save your current work in all open RenTrack tabs before updating. If the update remains stuck, close all RenTrack tabs and reopen, or use <a className="underline" href="/recover.html">browser recovery</a> after saving. {error && <span>{error}</span>}</div>
    <button type="button" disabled={busy} onClick={() => void applyUpdate()} className="rounded-lg bg-amber-900 text-white px-4 py-2 disabled:opacity-50">{busy?'Updating…':'Update now'}</button>
  </aside>;
}
