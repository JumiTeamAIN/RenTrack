// Opt-in metering. Never retry a provider call because accounting failed.
export class CreditGateError extends Error {
 readonly code:'AI_CREDITS_EXHAUSTED'|'AI_CREDIT_UNAVAILABLE'|'AI_REQUEST_DUPLICATE';
 constructor(code:CreditGateError['code']){super(code);this.code=code;}
}
export interface Meter {
 reserve():Promise<unknown>;
 settle(success:boolean):Promise<unknown>;
}
export async function meteredAi<T>(meter:Meter|null,task:()=>Promise<T>):Promise<T>{
 if(!meter)return task();
 try{await meter.reserve();}catch(error){
  const message=error instanceof Error?error.message:'';
  throw new CreditGateError(message==='Insufficient credits'?'AI_CREDITS_EXHAUSTED':message==='Operation already exists'?'AI_REQUEST_DUPLICATE':'AI_CREDIT_UNAVAILABLE');
 }
 let result:T;
 try{result=await task();}catch(error){
  try{await meter.settle(false);}catch{console.warn('[RenTrack credit] settlement pending');}
  throw error;
 }
 try{await meter.settle(true);}catch{console.warn('[RenTrack credit] settlement pending');throw new CreditGateError('AI_CREDIT_UNAVAILABLE');}
 return result;
}
