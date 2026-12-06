import {useState} from 'react';
import type {User} from 'firebase/auth';
type Report={commercialActivationAllowed:false;state:'blocked';evidenceVerified:false;flags:{name:string;state:string}[];configured:{name:string;present:boolean}[];infrastructure:{namedDatabase:boolean;adminInitialized:boolean;releaseId:string;frontendBuildId:string|null;buildGitCommit:string|null;runtimeRevision:string|null};legacyBillingPolicy:string;onboarding:{liveOnboarding:string;subscriptionBilling:string};blockers:{id:string;label:string;state:string}[]};
export function CommercialReadinessPanel({user}:{user:User}){
 const [report,setReport]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function load(){
  setBusy(true);setError('');setReport(null);
  try{
   const token=await user.getIdToken(true),res=await fetch('/api/platform/commercial-readiness',{headers:{Authorization:'Bearer '+token},cache:'no-store'});
   if(!res.ok)throw Error();
   const data=await res.json();
   if(data.commercialActivationAllowed!==false||data.evidenceVerified!==false||data.state!=='blocked')throw Error();
   setReport(data);
  }catch{setError('Readiness report unavailable. Commercial activation remains blocked.');}finally{setBusy(false);}
 }
 return <section className="bg-white border border-amber-300 rounded-xl p-4 space-y-4">
  <div className="flex flex-wrap justify-between gap-2 items-center"><h2 className="font-bold text-lg">Commercial release readiness</h2><button disabled={busy} onClick={()=>void load()} className="border rounded-lg px-3 py-2">{busy?'Loading…':'Load / refresh report'}</button></div>
  <p className="text-sm font-semibold text-amber-800">Commercial activation blocked — independent acceptance and a separate approved release are required.</p>
  <p className="text-sm text-slate-600">Read-only diagnostics. Configuration presence does not establish connectivity, permissions, successful payments or approval. No activation controls are available here.</p>
  {error&&<p role="alert">{error}</p>}
  {report&&<>
   <div className="grid sm:grid-cols-2 gap-2 text-sm">
   <div className="border rounded-lg p-3 break-all"><p>Release: {report.infrastructure.releaseId}</p><p>Build: {report.infrastructure.frontendBuildId??'Unavailable'}</p><p>Commit: {report.infrastructure.buildGitCommit??'Unavailable'}</p><p>Revision: {report.infrastructure.runtimeRevision??'Unavailable'}</p></div>
   <div className="border rounded-lg p-3"><p>Named database: {report.infrastructure.namedDatabase?'Configured':'Unavailable'}</p><p>Admin SDK: {report.infrastructure.adminInitialized?'Initialized':'Unavailable'}</p><p>Legacy billing policy: {report.legacyBillingPolicy}</p><p>Live onboarding: {report.onboarding.liveOnboarding}</p><p>Subscription billing: {report.onboarding.subscriptionBilling}</p></div></div>
   <h3 className="font-semibold">Runtime feature flags</h3>
   <div className="space-y-1 text-xs">{report.flags.map(f=><div key={f.name} className="flex flex-wrap justify-between gap-2 border-b py-1"><span className="break-all">{f.name}</span><strong className={f.state==='disabled'?'text-slate-600':'text-amber-800'}>{f.state}</strong></div>)}</div>
   <h3 className="font-semibold">Sandbox configuration presence</h3>
   <div className="space-y-1 text-xs">{report.configured.map(f=><div key={f.name} className="flex flex-wrap justify-between gap-2 border-b py-1"><span className="break-all">{f.name}</span><span>{f.present?'Present — unverified':'Missing'}</span></div>)}</div>
   <h3 className="font-semibold">Commercial acceptance requirements</h3>
   <ul className="space-y-2 text-sm">{report.blockers.map(b=><li key={b.id} className="border rounded-lg p-2">{b.label}<p className="text-xs text-amber-800">Unverified or incomplete</p></li>)}</ul>
  </>}
 </section>;
}
