// Compatibility bridge for legacy HTML that still references /registerSW.js.
// Never reload a tab or activate a waiting worker without explicit user consent.
(() => {
  if (!('serviceWorker' in navigator)) return;
  const scope = new URL('/', location.origin).href;
  const workerURL = new URL('/sw.js', location.origin).href;
  let registration;
  let button;
  const show = () => {
    if (!registration?.waiting || button) return;
    button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'RenTrack update available — save work, then update';
    Object.assign(button.style, {position:'fixed',bottom:'16px',left:'16px',zIndex:'2147483647',padding:'12px',background:'#0A192F',color:'white',borderRadius:'8px'});
    button.addEventListener('click', async () => {
      if (!window.confirm('Save your work in all RenTrack tabs before updating. Reload this tab after activation?')) return;
      const worker = registration.waiting;
      if (!worker) { button.textContent = 'Close all RenTrack tabs and reopen to update.'; return; }
      button.disabled = true;
      try {
        await new Promise((resolve,reject) => {
          let timer;
          const cleanup = () => { clearTimeout(timer); worker.removeEventListener('statechange',onState); };
          const onState = () => {
            if (worker.state === 'activated') { cleanup(); resolve(); }
            if (worker.state === 'redundant') { cleanup(); reject(new Error('replaced')); }
          };
          timer = setTimeout(() => { cleanup(); reject(new Error('timeout')); },15000);
          worker.addEventListener('statechange',onState);
          worker.postMessage({type:'SKIP_WAITING'});
          onState();
        });
        location.reload();
      } catch { button.textContent = 'Update not ready — save work, close all RenTrack tabs, then reopen.'; button.disabled = false; }
    });
    document.body.append(button);
  };
  navigator.serviceWorker.register(workerURL,{scope,updateViaCache:'none'}).then(reg => {
    registration = reg;
    const watch = () => { reg.installing?.addEventListener('statechange',show); show(); };
    reg.addEventListener('updatefound',watch);
    watch();
    return reg.update();
  }).catch(() => { /* Existing online workflows remain available. */ });
})();
