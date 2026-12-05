import {useState} from 'react';
import type {User} from 'firebase/auth';
type Catalog={version:number;essential:number;professional:number};
export function CreditCatalogPanel({user}:{user:User}){
 const [catalog,setCatalog]=useState<Catalog|null>(null),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [essential,setEssential]=useState(''),[professional,setProfessional]=useState(''),[reason,setReason]=useState(''),[confirmation,setConfirmation]=useState('');
 const apply=(c:Catalog)=>{setCatalog(c);setEssential(String(c.essential));setProfessional(String(c.professional));};
 async function load(){
  setBusy(true);setMessage('');setEnabled(false);
  try{const token=await user.getIdToken(true);const res=await fetch('/api/platform/credit-catalog',{headers:{Authorization:'Bearer '+token},cache:'no-store'});if(!res.ok)throw Error('Catalog unavailable. Verify platform permissions.');const data=await res.json();apply(data.catalog);setEnabled(data.mutationEnabled===true);}
  catch(e){setCatalog(null);setMessage(e instanceof Error?e.message:'Catalog unavailable.');}finally{setBusy(false);}
 }
 async function save(){
  if(!catalog||!enabled||busy||confirmation!=='UPDATE CREDIT CATALOG'||essential.trim()===''||professional.trim()==='')return;
  setBusy(true);setMessage('');
  try{const token=await user.getIdToken(true);const res=await fetch('/api/platform/credit-catalog',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({essential:Number(essential),professional:Number(professional),expectedVersion:catalog.version,reason,confirmation})});if(!res.ok)throw Error('Catalog not changed. Refresh and verify recent MFA and authorization.');const data=await res.json();apply(data.catalog);setReason('');setConfirmation('');setMessage('Catalog saved and audited. Existing monthly balances are unchanged.');}
  catch(e){setMessage(e instanceof Error?e.message:'Catalog not changed.');}finally{setBusy(false);}
 }
 return <section className="bg-white border rounded-xl p-4 space-y-3">
  <div className="flex flex-wrap justify-between items-center gap-2"><h2 className="font-bold text-lg">AI credit plans</h2><button disabled={busy} onClick={()=>void load()} className="border rounded-lg px-3 py-2">Load / refresh catalog</button></div>
  <p className="text-sm text-slate-600">Provisional monthly allowances, not prices or payment entitlements. Changes apply to new ledgers and future UTC months; purchased credits and existing monthly allowances are preserved.</p>
  {message&&<p role="status" className="text-sm">{message}</p>}
  {catalog&&<><p className="text-xs text-slate-500">Catalog version {catalog.version}{catalog.version===0?' · default proposal':''}</p>
  <form className="space-y-3" onSubmit={e=>{e.preventDefault();void save();}}>
   <div className="grid sm:grid-cols-2 gap-3">
    <label className="block text-sm">Essential monthly credits<input type="number" required min={0} max={100000} step={1} disabled={!enabled||busy} value={essential} onChange={e=>setEssential(e.target.value)} className="block border rounded-lg p-2 w-full"/></label>
    <label className="block text-sm">Professional monthly credits<input type="number" required min={0} max={100000} step={1} disabled={!enabled||busy} value={professional} onChange={e=>setProfessional(e.target.value)} className="block border rounded-lg p-2 w-full"/></label>
   </div>
   {enabled?<><label className="block text-sm">Change reason<textarea required minLength={10} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} className="block border rounded-lg p-2 w-full"/></label><label className="block text-sm">Type UPDATE CREDIT CATALOG to confirm<input required value={confirmation} onChange={e=>setConfirmation(e.target.value)} className="block border rounded-lg p-2 w-full"/></label><p className="text-xs text-slate-600">Recent MFA required. This does not activate billing.</p><button type="submit" disabled={busy||confirmation!=='UPDATE CREDIT CATALOG'} className="bg-teal-800 text-white rounded-lg px-4 py-2 disabled:opacity-50">Save catalog</button></>:<p className="text-sm text-slate-600">Read-only preview. Catalog mutations are disabled.</p>}
  </form></>}
 </section>;
}
