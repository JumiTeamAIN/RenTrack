import {useCallback,useEffect,useState} from 'react';
import type {User} from 'firebase/auth';
type Property={id:string;name:string;isDemo:boolean;ownerName:string|null;ownerEmail:string|null;ownerStatus:string;billingStatus:string;validUntil:string|null;aiUsageCount:number|null;aiMonthlyLimit:number|null};
export function PlatformOwnerConsole({user,onBack,onSignOut}:{user:User;onBack:()=>void;onSignOut:()=>void}){
 const [rows,setRows]=useState<Property[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[search,setSearch]=useState(''),[includeDemo,setIncludeDemo]=useState(false);
 const [recovery,setRecovery]=useState<Property|null>(null),[targetEmail,setTargetEmail]=useState(''),[action,setAction]=useState('transfer'),[previousAccess,setPreviousAccess]=useState('deactivate'),[reason,setReason]=useState(''),[authorizationReference,setAuthorizationReference]=useState(''),[confirmation,setConfirmation]=useState(''),[recoveryBusy,setRecoveryBusy]=useState(false),[recoveryMessage,setRecoveryMessage]=useState('');
 const openRecovery=(p:Property)=>{setRecovery(p);setTargetEmail('');setAction('transfer');setPreviousAccess('deactivate');setReason('');setAuthorizationReference('');setConfirmation('');setRecoveryMessage('');};
 const load=useCallback(async(next?:string)=>{
  setBusy(true);setError('');
  try{
   const token=await user.getIdToken(true);
   const response=await fetch('/api/platform/properties'+(next?'?cursor='+encodeURIComponent(next):''),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
   if(!response.ok)throw new Error(response.status===403?'Platform access denied.':response.status===503?'Platform directory unavailable. Verify owner UID and service-account configuration.':'Unable to load properties. Try again.');
   const data=await response.json();
   if(!Array.isArray(data.properties))throw new Error('Invalid directory response.');
   setRows(old=>next?[...old,...data.properties.filter((p:Property)=>!old.some(x=>x.id===p.id))]:data.properties);
   setCursor(data.nextCursor||null);
  }catch(e){setError(e instanceof Error?e.message:'Unable to load directory.');if(!next){setRows([]);setCursor(null);}}
  finally{setBusy(false);}
 },[user]);
 useEffect(()=>{void load();},[load]);
 async function submitRecovery(){
  if(!recovery||recoveryBusy||confirmation!==recovery.id)return;
  setRecoveryBusy(true);setRecoveryMessage('');
  try{
   const token=await user.getIdToken(true);
   const response=await fetch('/api/platform/recover-property',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({hotelId:recovery.id,targetEmail:action==='restore'?recovery.ownerEmail:targetEmail,expectedOwnerEmail:recovery.ownerEmail,action,previousAccess,reason,authorizationReference,confirmation})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.completed!==true)throw new Error(data.error||'Recovery denied or unavailable.');
   setRecovery(null);setRecoveryMessage('Recovery completed and recorded in platform audit history.');await load();
  }catch(e){setRecoveryMessage(e instanceof Error?e.message:'Recovery unavailable.');}
  finally{setRecoveryBusy(false);}
 }
 const visible=rows.filter(p=>(includeDemo||!p.isDemo)&&[p.name,p.id,p.ownerName,p.ownerEmail,p.billingStatus].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 return <div className="min-h-screen bg-slate-50 text-slate-900">
  <header className="bg-[#0A192F] text-white px-5 py-5 flex flex-wrap justify-between items-center gap-4"><div><h1 className="text-xl font-bold">RenTrack Control Center</h1><p className="text-teal-300 text-sm">Team AIN · Platform Administration</p></div><div className="flex gap-3"><button className="border border-slate-500 rounded-lg px-3 py-2" onClick={onBack}>Hotel workspace</button><button className="border border-slate-500 rounded-lg px-3 py-2" onClick={onSignOut}>Sign out</button></div></header>
  <main className="max-w-7xl mx-auto p-5 space-y-5">
   <div><h2 className="text-xl font-bold">Property directory</h2><p className="text-sm text-slate-600">Support workspace. Guest records and payment credentials are not exposed. Recovery is subject to additional authorization.</p></div>
   <div className="grid grid-cols-2 md:grid-cols-4 gap-3">{[['Live properties loaded',rows.filter(p=>!p.isDemo).length],['Demo properties loaded',rows.filter(p=>p.isDemo).length],['Active paid grants',rows.filter(p=>!p.isDemo&&p.billingStatus==='active').length],['Owners requiring review',rows.filter(p=>!p.isDemo&&p.ownerStatus!=='active').length]].map(([label,n])=><div key={label} className="bg-white border rounded-xl p-4"><p className="text-sm text-slate-600">{label}</p><p className="text-2xl font-bold">{n}</p></div>)}</div>
   <div className="bg-white border rounded-xl p-4 space-y-4"><div className="flex flex-wrap gap-3 items-center"><input aria-label="Search loaded properties" placeholder="Search loaded properties or administrators" className="border rounded-lg p-2 flex-1 min-w-[220px]" value={search} onChange={e=>setSearch(e.target.value)}/><label className="text-sm"><input type="checkbox" checked={includeDemo} onChange={e=>setIncludeDemo(e.target.checked)}/> Include demo properties</label><button disabled={busy} onClick={()=>void load()} className="border rounded-lg px-3 py-2">Refresh</button></div>
   <p className="text-xs text-slate-500">Showing {visible.length} of {rows.length} loaded properties. {cursor?'More properties available; search covers loaded pages only.':'End of directory.'} Counts are not revenue totals.</p>
   {error&&<p role="alert" className="bg-red-50 text-red-800 rounded-lg p-3">{error}</p>}
   {busy&&<p role="status">Loading properties…</p>}
   <div className="overflow-x-auto"><table className="w-full text-sm text-left"><thead><tr className="border-b">{['Property','Recorded owner','Owner access','Billing grant','AI usage','Support'].map(h=><th key={h} className="p-3">{h}</th>)}</tr></thead><tbody>{visible.map(p=><tr key={p.id} className="border-b"><td className="p-3 font-semibold">{p.name}<div className="text-xs font-normal text-slate-500">{p.id}{p.isDemo?' · Demo':''}</div></td><td className="p-3">{p.ownerName||'Unknown'}<div className="text-xs text-slate-500">{p.ownerEmail||'Not available'}</div></td><td className="p-3">{p.ownerStatus}</td><td className="p-3">{p.billingStatus}<div className="text-xs text-slate-500">{p.validUntil?new Date(p.validUntil).toLocaleDateString():''}</div></td><td className="p-3">{p.aiUsageCount??'—'} / {p.aiMonthlyLimit??'—'}</td><td className="p-3">{!p.isDemo && p.ownerEmail && <button onClick={()=>openRecovery(p)} className="underline text-teal-800">Recover access</button>}</td></tr>)}</tbody></table></div>
   {!busy&&!error&&!visible.length&&<p className="text-sm text-slate-500">No matching properties in loaded pages.</p>}
   {cursor&&<button disabled={busy} onClick={()=>void load(cursor)} className="bg-teal-700 text-white rounded-lg px-4 py-2">Load more properties</button>}
   </div><p className="text-xs text-slate-500">Billing overrides and guest record support access are not enabled.</p>
   {recoveryMessage&&<p role="status" className="border rounded-lg p-3">{recoveryMessage}</p>}
   {recovery&&<section role="dialog" aria-label="Property access recovery" className="bg-white border border-amber-300 rounded-xl p-5 space-y-4 max-w-2xl">
    <h2 className="font-bold text-lg">Recover {recovery.name}</h2>
    <p className="text-sm">Current recorded owner: {recovery.ownerEmail}. Verify the hotel's authorization through an independent contact before proceeding. No guest records will be deleted.</p>
    <p className="text-sm text-amber-800">Requires recent MFA sign-in and server activation. The replacement must already have a verified RenTrack account.</p>
    <form className="space-y-3" onSubmit={e=>{e.preventDefault();void submitRecovery();}}>
     <label className="block text-sm">Action<select value={action} onChange={e=>setAction(e.target.value)} className="block border rounded-lg p-2 w-full"><option value="transfer">Transfer hotel ownership</option><option value="restore">Restore current owner's property access</option></select></label>
     {action==='transfer'&&<><label className="block text-sm">Replacement administrator email<input required type="email" value={targetEmail} onChange={e=>setTargetEmail(e.target.value)} className="block border rounded-lg p-2 w-full"/></label><label className="block text-sm">Previous administrator access<select value={previousAccess} onChange={e=>setPreviousAccess(e.target.value)} className="block border rounded-lg p-2 w-full"><option value="deactivate">Deactivate</option><option value="manager">Manager</option><option value="associate">Associate</option><option value="keep">Keep administrator</option></select></label></>}
     <label className="block text-sm">Reason<textarea required minLength={10} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} className="block border rounded-lg p-2 w-full"/></label>
     <label className="block text-sm">Verified hotel authorization reference<input required minLength={5} maxLength={200} value={authorizationReference} onChange={e=>setAuthorizationReference(e.target.value)} className="block border rounded-lg p-2 w-full"/></label>
     <label className="block text-sm">Type property ID to confirm: {recovery.id}<input required value={confirmation} onChange={e=>setConfirmation(e.target.value)} className="block border rounded-lg p-2 w-full"/></label>
     <div className="flex gap-3"><button type="submit" disabled={recoveryBusy||confirmation!==recovery.id} className="bg-teal-800 text-white rounded-lg px-4 py-2 disabled:opacity-50">{recoveryBusy?'Processing…':'Confirm recovery'}</button><button type="button" disabled={recoveryBusy} onClick={()=>setRecovery(null)} className="border rounded-lg px-4 py-2">Cancel</button></div>
    </form>
   </section>}
  </main></div>;
}
