import {useEffect,useRef,useState} from 'react';
import type {User} from 'firebase/auth';
type Live={kind:'live';month:string;initialized:boolean;plan:string;allowance:number;included:number|null;purchased:number|null;complimentary?:number|null;unlimited?:boolean;pending:number|null;enforced:boolean;projected?:boolean;resetAt?:string;freemiumPilot?:boolean;canInitialize?:boolean;planAllowances?:{essential:number;professional:number}}|{kind:'demo';message:string;canPreviewCheckout?:boolean};
type Sandbox={testMode:true;purchased:number;plan:string;included:number;status:string;periodEndMs:number|null;cancelAtPeriodEnd:boolean;subscriptionLocked:boolean;packCents:number;proCents:number;fulfillmentEnabled:boolean;subscriptionsEnabled:boolean};
const money=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
export function BillingPanel({user,hotelId}:{user:User;hotelId:string}){
 const [data,setData]=useState<Live|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const request=useRef(0);
 useEffect(()=>{request.current++;setData(null);setError('');setBusy(false);void load();return()=>{request.current++;};},[user.uid,hotelId]);
 async function load(){
  const seq=++request.current;setBusy(true);setError('');setData(null);
  try{const token=await user.getIdToken(true),res=await fetch('/api/billing/summary?hotelId='+encodeURIComponent(hotelId),{headers:{Authorization:'Bearer '+token},cache:'no-store'});if(!res.ok)throw Error('Billing summary unavailable. Contact support.');const result=await res.json();if(seq===request.current)setData(result);}
  catch{if(seq===request.current)setError('Billing summary unavailable. Contact support.');}finally{if(seq===request.current)setBusy(false);}
 }
 async function initialize(){
  const seq=++request.current;
  setBusy(true);setError('');
  try{
   const token=await user.getIdToken();
   const response=await fetch('/api/billing/freemium-setup',{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({hotelId}),
   });
   const result=await response.json().catch(()=>null);
   if(!response.ok||result?.initialized!==true)throw Error(result?.error??'Free plan setup is unavailable.');
   if(seq!==request.current)return;
   window.dispatchEvent(new CustomEvent('rentrack:ai-credit-refresh',{detail:{hotelId}}));
   await load();
  }catch(cause){
   if(seq===request.current)setError(cause instanceof Error?cause.message:'Free plan setup is unavailable.');
  }finally{
   if(seq===request.current)setBusy(false);
  }
 }
 return <section className="bg-white border rounded-xl p-4 space-y-4">
  <div className="flex flex-wrap justify-between gap-2 items-center"><h2 className="font-bold text-lg">Plans &amp; AI credits</h2><button disabled={busy} onClick={()=>void load()} className="border rounded-lg px-3 py-2">Load / refresh balance</button></div>
  <p className="text-sm text-slate-600">{data?.kind==='live'&&data.freemiumPilot?'No payment card is required. Manual entry remains available when AI credits run out.':'Billing preview. Purchases and subscription changes are not available yet.'}</p>
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  {data?.kind==='demo'&&<><p>{data.message}</p>{data.canPreviewCheckout&&<SandboxBillingPanel key={hotelId} user={user} customerPreview/>}</>}
  {data?.kind==='live'&&<><p className="text-sm">{data.plan==='professional'?'Professional':'Essential'} · UTC month {data.month}{data.resetAt?' · Resets '+new Date(data.resetAt).toLocaleString():''} · {data.enforced?'AI credit metering enabled':'AI credit metering disabled'}</p>
   {data.canInitialize&&<button disabled={busy} onClick={()=>void initialize()} className="bg-teal-800 text-white rounded-lg px-3 py-2">Set up AI credits</button>}
   {data.unlimited&&<p className="text-sm">Unlimited AI credits</p>}
   {!data.initialized?<p className="text-sm">No ledger initialized. Proposed allowance: {data.allowance.toLocaleString()}. Actual balance is not available until metering initializes the ledger.</p>:<>
    {data.projected&&<p className="text-sm">Projected after next ledger rollover; not yet persisted.</p>}
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">{[['Monthly allowance',data.allowance],['Included remaining',data.included],['Complimentary remaining',data.complimentary],['Purchased remaining',data.purchased],['Pending reservations',data.pending]].map(([label,n])=><div key={label} className="border rounded-lg p-3"><p className="text-xs text-slate-600">{label}</p><p className="font-bold text-lg">{typeof n==='number'?n.toLocaleString():'Unavailable'}</p></div>)}</div>
   </>}
  </>}
  {data?.kind==='live'&&data.planAllowances&&<section aria-label="AI plans and credit packs" className="grid gap-3 sm:grid-cols-3">
   <article className="rounded-lg border p-3"><h3 className="font-semibold">Essential</h3><p className="text-sm">{data.planAllowances.essential.toLocaleString()} AI credits per month on the standard allowance.</p></article>
   <article className="rounded-lg border p-3"><h3 className="font-semibold">Professional</h3><p className="text-sm">{data.planAllowances.professional.toLocaleString()} AI credits per month on the standard allowance.</p><p className="mt-2 text-sm text-slate-600">Paid subscription coming soon.</p></article>
   <article className="rounded-lg border p-3"><h3 className="font-semibold">100 AI credits</h3><p className="text-sm">One-time pack. Unused purchased credits carry over.</p><p className="mt-2 text-sm text-slate-600">Purchases coming soon.</p></article>
  </section>}
 </section>;
}
export function SandboxBillingPanel({user,customerPreview=false}:{user:User;customerPreview?:boolean}){
 const [data,setData]=useState<Sandbox|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[attempt,setAttempt]=useState<{offer:'professional'|'credits100';id:string}|null>(null);
 const [returned,setReturned]=useState<'complete'|'cancelled'|null>(null);
 useEffect(()=>{
  if(!customerPreview)return;
  const url=new URL(window.location.href);
  const result=url.searchParams.get('rentrack_sandbox');
  if(result==='complete'||result==='cancelled'){
   setReturned(result);
   url.searchParams.delete('rentrack_sandbox');
   window.history.replaceState(window.history.state,'',url);
  }
  void load();
 // The preview is keyed to the selected demo workspace.
 },[customerPreview,user.uid]);
 async function load(){
  setBusy(true);setMessage('');setData(null);
  try{const token=await user.getIdToken(true),res=await fetch('/api/billing/sandbox-summary',{headers:{Authorization:'Bearer '+token},cache:'no-store'});if(!res.ok)throw Error();setData(await res.json());}
  catch{setMessage('Sandbox unavailable. Verify approved configuration and demo customer mapping.');}finally{setBusy(false);}
 }
 async function checkout(offer:'professional'|'credits100'){
  if(!data||busy||!data.fulfillmentEnabled||(offer==='professional'&&(!data.subscriptionsEnabled||data.subscriptionLocked)&&attempt?.offer!=='professional'))return;
  if(attempt&&attempt.offer!==offer){setMessage('Retry the existing attempt before starting a different offer.');return;}
  const id=attempt?.id??crypto.randomUUID();setAttempt({offer,id});setBusy(true);setMessage('');
  try{const token=await user.getIdToken(true),res=await fetch('/api/billing/sandbox-checkout',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({offer,attempt:id})});if(!res.ok)throw Error();const result=await res.json(),url=new URL(result.url);if(result.testMode!==true||url.protocol!=='https:'||url.host!=='checkout.stripe.com'||url.username||url.password)throw Error();window.location.assign(url.href);}
  catch{setMessage('Test checkout unavailable. Retry the same attempt; do not create a second subscription.');}finally{setBusy(false);}
 }
 return <section className="bg-white border border-amber-300 rounded-xl p-4 space-y-3">
 <div className="flex justify-between gap-2 items-center flex-wrap"><h2 className="font-bold text-lg">{customerPreview?'Test paid plans and credit packs':'Stripe sandbox — owner test only'}</h2><button disabled={busy} onClick={()=>void load()} className="border rounded-lg px-3 py-2">Load / refresh test balance</button></div>
 <p className="text-sm text-amber-800">Test payments only. These balances cannot be spent in live hotel operations. A successful redirect is not payment confirmation.</p>
 {returned&&<p role="status">{returned==='complete'?'Checkout returned. Refresh to see the latest balance and subscription status after Stripe confirmation.':'Test checkout was cancelled. Refresh to check the current test status.'}</p>}
 {message&&<p role="status">{message}</p>}
 {data&&<><div className="grid sm:grid-cols-3 gap-2">{[['Test plan',data.plan],['Test included credits',data.included],['Test purchased credits',data.purchased]].map(([label,n])=><div key={label} className="border rounded-lg p-3"><p className="text-xs">{label}</p><p className="font-semibold">{n}</p></div>)}</div>
 <p className="text-sm">Subscription status: {data.status}{data.periodEndMs?' · Period ends '+new Date(data.periodEndMs).toLocaleString():''}{data.cancelAtPeriodEnd?' · Cancellation scheduled':''}</p>
 {data.subscriptionLocked&&<p className="text-sm">Subscription checkout is reserved. A verified reset is required before a new subscription attempt.</p>}
 <div className="flex flex-wrap gap-2"><button disabled={busy||!data.fulfillmentEnabled||!!attempt&&attempt.offer!=='credits100'} onClick={()=>void checkout('credits100')} className="border rounded-lg px-3 py-2 disabled:opacity-50">Test 100 credits · {money(data.packCents)}</button><button disabled={busy||!data.fulfillmentEnabled||!data.subscriptionsEnabled||(data.subscriptionLocked&&attempt?.offer!=='professional')||!!attempt&&attempt.offer!=='professional'} onClick={()=>void checkout('professional')} className="border rounded-lg px-3 py-2 disabled:opacity-50">Test Professional · {money(data.proCents)}/month</button></div></>}
 </section>;
}
