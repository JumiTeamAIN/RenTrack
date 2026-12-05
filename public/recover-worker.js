(() => {
 const button=document.getElementById('recover'), result=document.getElementById('result');
 if (!button || !result) return;
 button.addEventListener('click',async()=>{
  if (!window.confirm('Have you saved your work and closed other RenTrack windows?')) return;
  button.disabled=true;
  try {
   if (!('serviceWorker' in navigator)) { result.textContent='No service worker support. Open RenTrack normally.'; return; }
   const scope=new URL('/',location.origin).href, script=new URL('/sw.js',location.origin).href;
   const reg=await navigator.serviceWorker.getRegistration(scope);
   if (!reg) { result.textContent='No registered worker found. Open RenTrack normally.'; return; }
   if (reg.scope!==scope || ![reg.active,reg.waiting,reg.installing].filter(Boolean).length || [reg.active,reg.waiting,reg.installing].filter(Boolean).some(w=>w.scriptURL!==script)) { result.textContent='Unexpected worker; no changes made. Contact Team AIN.'; return; }
   const removed=await reg.unregister();
   result.textContent=removed?'Worker unregistered. Close this tab and reopen RenTrack.':'Worker was not removed. Close other RenTrack windows and try again.';
  } catch { result.textContent='Recovery failed. No browser storage was cleared.'; }
  finally { button.disabled=false; }
 });
})();
