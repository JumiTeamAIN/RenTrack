import {advanceMonth,utcMonth,type CreditState} from './creditLedger.ts';
import {parseCatalog,parsePropertyPolicy,allowanceFor} from './creditPlans.ts';
export function billingSummary(raw:unknown,policy:unknown,catalog:unknown,now:Date,enforced:boolean){
 const month=utcMonth(now),p=parsePropertyPolicy(policy),c=parseCatalog(catalog);
 const unlimited=p.unlimited===true;
 if(raw===undefined)return {month,initialized:false,plan:p.plan,allowance:allowanceFor(c,p,month),included:null,purchased:null,complimentary:null,pending:null,enforced,unlimited};
 const s=advanceMonth(raw as CreditState,month,p.plan,allowanceFor(c,p,month));
 return {month,initialized:true,plan:s.plan,allowance:s.allowance,included:s.included,purchased:s.purchased,complimentary:s.complimentary??0,pending:s.pending,enforced,unlimited,projected:(raw as CreditState).month!==month};
}
export function sandboxSummary(balance:any,subscription:any,account:string,hotelId:string,now:number){
 const matches=(v:any)=>v?.testMode===true&&v.account===account&&v.hotelId===hotelId;
 if(balance!==undefined&&(!matches(balance)||!Number.isSafeInteger(balance.purchased)||balance.purchased<0))throw Error('Invalid test balance');
 if(subscription!==undefined&&(!matches(subscription)||!Number.isSafeInteger(subscription.included)||subscription.included<0||!Number.isSafeInteger(subscription.periodEndMs)||!Number.isSafeInteger(subscription.periodStartMs)||subscription.periodEndMs<=subscription.periodStartMs||!['essential','professional'].includes(subscription.plan)))throw Error('Invalid test subscription');
 const active=subscription?.plan==='professional'&&subscription.status==='active'&&subscription.periodStartMs<=now&&subscription.periodEndMs>now;
 return {testMode:true,purchased:balance?.purchased??0,plan:active?'professional':'essential',included:active?subscription.included:0,status:subscription?.status??'not_started',periodEndMs:subscription?.periodEndMs??null,cancelAtPeriodEnd:subscription?.cancelAtPeriodEnd===true};
}
