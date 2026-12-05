// USD per million tokens. No inferred prices for preview/unknown models.
export type TokenRates={input:number;output:number;cachedInput:number};
export type Usage={input:number|null;output:number|null;thinking:number|null;cached:number|null;toolInput:number|null};
const count=(v:unknown):number|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
export function normalizeUsage(raw:unknown):Usage{
 const v=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};
 return {input:count(v.promptTokenCount),output:count(v.candidatesTokenCount),thinking:count(v.thoughtsTokenCount),cached:count(v.cachedContentTokenCount),toolInput:count(v.toolUsePromptTokenCount)};
}
export function parseRates(raw:string|undefined,model:string):TokenRates|null{
 try{
  const all=JSON.parse(raw||'{}');
  if(!all||typeof all!=='object'||!Object.hasOwn(all,model))return null;
  const r=all[model];
  if(!r||!['input','output','cachedInput'].every(k=>typeof r[k]==='number'&&Number.isFinite(r[k])&&r[k]>=0&&r[k]<=10000))return null;
  return {input:r.input,output:r.output,cachedInput:r.cachedInput};
 }catch{return null;}
}
// Conservative: absence of any required field is not proof of zero.
// Optional categories may be normalized to zero only by explicit provider evidence/policy.
export function estimateUsd(u:Usage,r:TokenRates|null):number|null{
 if(!r||u.input===null||u.output===null||u.thinking===null||u.cached===null||u.toolInput===null||u.cached>u.input||u.toolInput!==0)return null;
 return ((u.input-u.cached)*r.input+u.cached*r.cachedInput+(u.output+u.thinking)*r.output)/1000000;
}
export type CostObservation={event:'RENTRACK_AI_COST',operationId:string,propertyId:string,endpoint:string,model:string,attempt:number,outcome:string,usage:Usage,estimatedUsd:number|null,pricingVersion:string|null,observedAt:string};
export function summarizeCosts(rows:CostObservation[]){
 const operations=new Map<string,boolean>();let known=0,unpriced=0,total=0;
 for(const row of rows){operations.set(row.operationId,(operations.get(row.operationId)||false)||row.outcome==='success');if(row.estimatedUsd===null)unpriced++;else{known++;total+=row.estimatedUsd;}}
 const successful=[...operations.values()].filter(Boolean).length;
 return {attempts:rows.length,operations:operations.size,successful,failedOrIncomplete:operations.size-successful,pricedAttempts:known,unpricedAttempts:unpriced,knownEstimatedUsd:known?total:null,estimatedCostPerSuccess:successful&&unpriced===0?total/successful:null};
}
