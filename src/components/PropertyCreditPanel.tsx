import {useEffect,useState} from 'react';
import type {User} from 'firebase/auth';

type Action='standard'|'custom'|'unlimited'|'grant';
type CreditPolicy={
 policy:{plan:string;unlimited?:boolean;customAllowance?:number;override?:number;overrideUntilMonth?:string};
 version:number;
 complimentary:number;
 mutationEnabled:boolean;
};

export function PropertyCreditPanel({user,property,onClose,onChanged}:{
 user:User;
 property:{id:string;name:string};
 onClose:()=>void;
 onChanged:()=>void;
}){
 const [policy,setPolicy]=useState<CreditPolicy|null>(null);
 const [action,setAction]=useState<Action>('standard');
 const [quantity,setQuantity]=useState('');
 const [reason,setReason]=useState('');
 const [confirmation,setConfirmation]=useState('');
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 const [saved,setSaved]=useState(false);

 useEffect(()=>{
  const controller=new AbortController();
  async function load(){
   try{
    const token=await user.getIdToken();
    const response=await fetch('/api/platform/property-credits?hotelId='+encodeURIComponent(property.id),{
     headers:{Authorization:'Bearer '+token},cache:'no-store',signal:controller.signal,
    });
    if(!response.ok)throw Error('Property credit policy unavailable.');
    const result:CreditPolicy=await response.json();
    if(!controller.signal.aborted)setPolicy(result);
   }catch{
    if(!controller.signal.aborted)setError('Property credit policy unavailable.');
   }
  }
  void load();
  return ()=>controller.abort();
 },[user,property.id]);

 async function save(){
  if(!policy?.mutationEnabled||busy)return;
  setBusy(true);
  setError('');
  setSaved(false);
  try{
   const token=await user.getIdToken(true);
   const response=await fetch('/api/platform/property-credits',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({hotelId:property.id,action,quantity:Number(quantity),reason,confirmation,expectedVersion:policy.version}),
   });
   const result=await response.json().catch(()=>null);
   if(!response.ok||!result)throw Error(result?.error??'Credit change could not be confirmed. Reopen the property before retrying.');
   setPolicy(result);
   setSaved(true);
   setQuantity('');setConfirmation('');setReason('');
   onChanged();
  }catch(cause){
   setError(cause instanceof Error?cause.message:'Credit change could not be confirmed.');
  }finally{
   setBusy(false);
  }
 }

 const current=policy?.policy;
 const mode=current?.unlimited?'Unlimited':current?.customAllowance!==undefined?`${current.customAllowance.toLocaleString()} monthly`:
  current?.overrideUntilMonth?`${current.override} monthly through ${current.overrideUntilMonth} (UTC)`:'Standard';
 return <section aria-label="Property AI credit management" className="bg-white border rounded-xl p-5 space-y-4 max-w-2xl">
  <div className="flex items-center justify-between gap-3">
   <h2 className="font-bold text-lg">AI credits for {property.name}</h2>
   <button type="button" disabled={busy} onClick={onClose} className="border rounded-lg px-3 py-2">Close</button>
  </div>
  {error&&<p role="alert" className="text-red-800">{error}</p>}
  {saved&&<p role="status" className="text-teal-800">Credit change saved and recorded in the audit history.</p>}
  {!policy&&!error&&<p role="status">Loading credit policy…</p>}
  {current&&policy&&<>
   <p className="text-sm">{mode} · {policy.complimentary.toLocaleString()} complimentary credits available</p>
   {!policy.mutationEnabled?<p className="text-sm">Credit changes are disabled.</p>:
   <form className="space-y-3" onSubmit={event=>{event.preventDefault();void save();}}>
    <fieldset disabled={busy} className="space-y-3">
     <label className="block text-sm">Credit action
      <select value={action} onChange={event=>setAction(event.target.value as Action)} className="block border rounded-lg p-2 w-full">
       <option value="standard">Restore standard allowance</option>
       <option value="custom">Set custom monthly allowance</option>
       <option value="unlimited">Enable unlimited AI credits</option>
       <option value="grant">Grant complimentary credits</option>
      </select>
     </label>
     {(action==='custom'||action==='grant')&&<label className="block text-sm">{action==='custom'?'Monthly credits':'Complimentary credits'}
      <input type="number" min={action==='grant'?1:0} max={100000} step={1} required value={quantity} onChange={event=>setQuantity(event.target.value)} className="block border rounded-lg p-2 w-full"/>
     </label>}
     <p className="text-sm text-slate-600">{action==='grant'?'Complimentary credits are added immediately and carry over.':
      action==='unlimited'?'AI credit deductions stop immediately. Usage and cost tracking continue.':
      'Existing monthly balances retain their allowance until the next UTC reset. Restoring standard removes unlimited access immediately.'}</p>
     <label className="block text-sm">Reason<textarea required minLength={10} maxLength={500} value={reason} onChange={event=>setReason(event.target.value)} className="block border rounded-lg p-2 w-full"/></label>
     <label className="block text-sm">Type the property ID to confirm ({property.id})<input required value={confirmation} onChange={event=>setConfirmation(event.target.value)} className="block border rounded-lg p-2 w-full"/></label>
     <button type="submit" disabled={confirmation!==property.id} className="bg-teal-800 text-white rounded-lg px-4 py-2 disabled:opacity-50">Save credit change</button>
    </fieldset>
   </form>}
  </>}
 </section>;
}
