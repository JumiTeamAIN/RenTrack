import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const origin='https://rentrack.example';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function recoveryHarness({consent=true,scope=origin+'/',scriptURL=origin+'/sw.js',hasRegistration=true}={}){
 let click,unregisters=0;
 const button={addEventListener:(event,fn)=>{assert.equal(event,'click');click=fn;}};
 const result={textContent:''};
 const reg={scope,active:{scriptURL},unregister:async()=>{unregisters++;return true;}};
 runInNewContext(read('public/recover-worker.js'),{URL,location:{origin},document:{getElementById:id=>id==='recover'?button:result},window:{confirm:()=>consent},navigator:{serviceWorker:{getRegistration:async()=>hasRegistration?reg:undefined}}});
 return {click:()=>click(),count:()=>unregisters,result};
}
test('recovery only unregisters exact root RenTrack worker after consent',async()=>{
 const good=recoveryHarness();assert.equal(good.count(),0);await good.click();assert.equal(good.count(),1);assert.match(good.result.textContent,/Close this tab/);
 for(const options of [{consent:false},{scope:origin+'/other/'},{scriptURL:origin+'/other-sw.js'},{hasRegistration:false}]){
  const h=recoveryHarness(options);await h.click();assert.equal(h.count(),0);
 }
});
function bridgeHarness(consent){
 let click,posted=0,reloads=0,updates=0,changed;
 const worker={state:'installed',addEventListener:(e,fn)=>{changed=fn;},removeEventListener:()=>{},postMessage:msg=>{assert.equal(msg.type,'SKIP_WAITING');posted++;worker.state='activated';changed();}};
 const reg={waiting:worker,addEventListener:()=>{},update:async()=>{updates++;}};
 const button={style:{},addEventListener:(e,fn)=>{click=fn;}};
 runInNewContext(read('public/registerSW.js'),{URL,location:{origin,reload:()=>{reloads++;}},document:{createElement:()=>button,body:{append:()=>{}}},window:{confirm:()=>consent},navigator:{serviceWorker:{register:async(url,options)=>{assert.equal(url,origin+'/sw.js');assert.equal(options.updateViaCache,'none');return reg;}}},setTimeout,clearTimeout});
 return {click:()=>click(),counts:()=>[posted,reloads,updates]};
}
test('legacy bridge checks for updates but does not activate or reload without consent',async()=>{
 const h=bridgeHarness(false);await flush();assert.deepEqual(h.counts(),[0,0,1]);await h.click();assert.deepEqual(h.counts(),[0,0,1]);
});
test('consenting tab reloads only after worker activation',async()=>{
 const h=bridgeHarness(true);await flush();await h.click();assert.deepEqual(h.counts(),[1,1,1]);
});
test('built worker never precaches recovery scripts or recovery HTML',()=>{
 const sw=read('dist/sw.js');
 for(const path of ['recover.html','recover-worker.js','registerSW.js'])assert.ok(!sw.includes(path),path);
 for(const path of ['recover.html','recover-worker.js','registerSW.js'])assert.equal(read('dist/'+path),read('public/'+path));
});
