import {useEffect,useState} from 'react';
import type {User} from 'firebase/auth';
type Summary={kind:'demo'}|{kind:'live';plan:string;allowance:number;included:number|null;purchased:number|null;complimentary?:number|null;unlimited?:boolean;pending:number|null;enforced:boolean;initialized:boolean;projected?:boolean;resetAt:string;canManageBilling:boolean};
export function AiCreditCounter({user,hotelId,onManage}:{user:User;hotelId:string;onManage:()=>void}){
 const [data,setData]=useState<Summary|null>(null),[error,setError]=useState(false);
 useEffect(()=>{
  let active=true,sequence=0;let timer:ReturnType<typeof setTimeout>|undefined;
  const load=async()=>{
   const seq=++sequence;
   try{
    const token=await user.getIdToken();
    const res=await fetch('/api/billing/summary?hotelId='+encodeURIComponent(hotelId),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
    if(!res.ok)throw Error('Unavailable');
    const result=await res.json() as Summary;
    if(active&&seq===sequence){setData(result);setError(false);}
   }catch{if(active&&seq===sequence){setData(null);setError(true);}}
  };
  const refresh=()=>{clearTimeout(timer);timer=setTimeout(()=>void load(),500);};
  const onAi=(event:Event)=>{if((event as CustomEvent).detail?.hotelId===hotelId)refresh();};
  void load();
  const interval=setInterval(()=>{if(document.visibilityState==='visible')refresh();},60000);
  window.addEventListener('focus',refresh);window.addEventListener('rentrack:ai-credit-refresh',onAi);
  return()=>{active=false;sequence++;clearTimeout(timer);clearInterval(interval);window.removeEventListener('focus',refresh);window.removeEventListener('rentrack:ai-credit-refresh',onAi);};
 },[user,hotelId]);
 if(data?.kind==='demo')return <section className="mb-4 rounded-xl border p-3 text-sm">Demo property — live AI credits do not apply.</section>;
 if(!data)return <section role="status" className="mb-4 rounded-xl border p-3 text-sm">{error?'AI credit balance unavailable. Manual entry remains available.':'Loading AI credit allowance…'}</section>;
 const known=!data.unlimited&&data.enforced&&data.initialized&&!data.projected&&data.included!==null&&data.purchased!==null;
 const remaining=known?data.included!+data.purchased!+(data.complimentary??0):null;
 const percent=known&&data.allowance>0?Math.min(100,100*data.included!/data.allowance):0;
 const reset=new Date(data.resetAt);
 return <section aria-label="AI credit allowance" className="mb-4 rounded-xl bg-[#0A192F] text-white p-4 space-y-2">
  <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold">AI credits · {data.plan==='professional'?'Professional':'Essential'}</h2>{data.canManageBilling&&<button onClick={onManage} className="underline text-sm">Plans &amp; credits</button>}</div>
  <div className="text-2xl font-bold">{data.unlimited?'Unlimited AI credits':remaining===null?data.allowance.toLocaleString()+' monthly allowance (preview)':remaining.toLocaleString()+' credits remaining'}</div>
  {data.unlimited?<p className="text-sm text-slate-200">AI usage is tracked without deducting credits.</p>:known?<><div className="h-2 rounded bg-slate-600 overflow-hidden" role="progressbar" aria-label="Included credits remaining" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><div className="h-full bg-teal-400" style={{width:percent+'%'}}/></div><p className="text-sm">{data.included} included / {data.allowance} monthly · {data.complimentary??0} complimentary · {data.purchased} purchased · {data.pending??0} pending</p></>:<p className="text-sm text-slate-200">{!data.enforced?'Credit metering is disabled; this is not a spendable balance.':data.projected?'Monthly rollover is projected, not yet persisted.':'Ledger initializes on first metered operation.'}</p>}
  <p className="text-xs text-slate-200">Monthly allowance resets {Number.isFinite(reset.getTime())?reset.toLocaleString(): 'on the first day of the next UTC month'}. Purchased and complimentary credits carry over.</p>
  {remaining!==null&&remaining<=5&&<p role="status" className="text-amber-200 text-sm">{remaining===0?'AI credits exhausted.':'AI credits running low.'} Manual entry remains available. {data.canManageBilling?'View plans in Settings; live purchases are not available yet.':'Contact your hotel administrator.'}</p>}
 </section>;
}
