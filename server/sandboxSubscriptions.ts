import type {Firestore} from 'firebase-admin/firestore';
import {stripeRequest,type SandboxConfig} from './stripeSandbox.ts';
import {parseCatalog} from './creditPlans.ts';
const orderPattern=/^[a-f0-9]{64}$/;
const subPattern=/^sub_[A-Za-z0-9]+$/;
export type SubscriptionEvent={kind:'subscription';orderId:string;subscriptionId:string;sessionId?:string}|{kind:'ignore'|'invalid'};
export function classifySubscriptionEvent(event:any):SubscriptionEvent{
 if(event?.livemode!==false||!/^evt_[A-Za-z0-9]+$/.test(event.id||''))return {kind:'invalid'};
 const o=event.data?.object,m=o?.metadata;
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded','customer.subscription.created','customer.subscription.updated','customer.subscription.deleted'].includes(event.type))return {kind:'ignore'};
 if(m?.app!=='rentrack'||m?.environment!=='sandbox'||m?.offer!=='professional')return {kind:'ignore'};
 if(o?.livemode!==false||!orderPattern.test(m.order_id||''))return {kind:'invalid'};
 const checkout=event.type.startsWith('checkout.');
 const id=checkout?o.subscription:o.id;
 if(typeof id!=='string'||!subPattern.test(id))return {kind:'invalid'};
 if(checkout&&(typeof o.id!=='string'||!/^cs_test_[A-Za-z0-9_]+$/.test(o.id)))return {kind:'invalid'};
 return {kind:'subscription',orderId:m.order_id,subscriptionId:id,...(checkout?{sessionId:o.id}:{})};
}
export type SubscriptionOrder={hotelId:string;uid:string;account:string;customerId:string;offer:string;priceId:string;amount:number;testMode:boolean;sessionId:string};
export function verifiedSubscription(c:SandboxConfig,o:SubscriptionOrder,orderId:string,session:any,sub:any,now:number){
 const metadata=(x:any)=>x?.metadata?.app==='rentrack'&&x.metadata.environment==='sandbox'&&x.metadata.offer==='professional'&&x.metadata.order_id===orderId;
 if(o?.testMode!==true||o.account!==c.account||o.offer!=='professional'||o.hotelId!=='demo_'+o.uid||!orderPattern.test(orderId)||!/^cs_test_[A-Za-z0-9_]+$/.test(o.sessionId||'')||!/^cus_[A-Za-z0-9]+$/.test(o.customerId||'')||!/^price_[A-Za-z0-9]+$/.test(o.priceId||'')||o.amount!==4900)return null;
 if(session?.id!==o.sessionId||session.livemode!==false||session.mode!=='subscription'||session.status!=='complete'||session.customer!==o.customerId||session.client_reference_id!==orderId||!metadata(session)||session.subscription!==sub?.id||!subPattern.test(sub?.id||''))return null;
 if(sub.livemode!==false||sub.customer!==o.customerId||!metadata(sub)||sub.items?.has_more!==false||sub.items?.data?.length!==1)return null;
 const item=sub.items.data[0],price=item.price;
 if(item.quantity!==1||price?.id!==o.priceId||price.livemode!==false||price.currency!=='usd'||price.unit_amount!==o.amount||price.recurring?.interval!=='month'||price.recurring?.interval_count!==1||price.recurring?.usage_type!=='licensed')return null;
 const status=sub.status;
 if(!['active','past_due','unpaid','canceled','incomplete','incomplete_expired','paused','trialing'].includes(status))return null;
 const start=item.current_period_start??sub.current_period_start,end=item.current_period_end??sub.current_period_end;
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start)return null;
 const invoice=sub.latest_invoice;
 // No trial or grace credit in this sandbox. Require paid invoice covering current period.
 const paid=invoice&&typeof invoice==='object'&&invoice.livemode===false&&invoice.status==='paid'&&invoice.currency==='usd'&&invoice.customer===o.customerId&&invoice.amount_paid>=o.amount&&invoice.lines?.has_more===false&&invoice.lines?.data?.some((line:any)=>line.period?.start===start&&line.period?.end===end&&(line.pricing?.price_details?.price??line.price?.id)===o.priceId);
 return {subscriptionId:sub.id as string,status:status as string,periodStartMs:start*1000,periodEndMs:end*1000,cancelAtPeriodEnd:sub.cancel_at_period_end===true,plan:status==='active'&&paid&&start*1000<=now&&end*1000>now?'professional' as const:'essential' as const};
}
// Same paid period never replenishes twice. Purchased pack balances live in another collection.
export function subscriptionAllowance(previous:any,state:NonNullable<ReturnType<typeof verifiedSubscription>>,allowance:number){
 const periodKey=state.subscriptionId+':'+state.periodStartMs;
 if(state.plan!=='professional')return {periodKey:previous?.periodKey??null,included:0};
 if(previous?.periodKey===periodKey)return {periodKey,included:previous.included};
 return {periodKey,included:allowance};
}
export async function syncSandboxSubscription(db:Firestore,c:SandboxConfig,event:Extract<SubscriptionEvent,{kind:'subscription'}>,transport:typeof fetch=fetch){
 if(db.databaseId==='(default)')throw Error('Named database required');
 const ref=db.collection('rentrack_sandbox_orders').doc(event.orderId),initial=(await ref.get()).data() as SubscriptionOrder|undefined;
 if(!initial||initial.account!==c.account||initial.offer!=='professional'||!/^cs_test_[A-Za-z0-9_]+$/.test(initial.sessionId||'')||(event.sessionId&&event.sessionId!==initial.sessionId))throw Error('Subscription order unavailable');
 const account=await stripeRequest(c,'account',undefined,undefined,transport);if(account?.id!==c.account)throw Error('Wrong account');
 const observedAt=Date.now();
 const [session,sub]=await Promise.all([stripeRequest(c,'checkout/sessions/'+initial.sessionId,undefined,undefined,transport),stripeRequest(c,'subscriptions/'+event.subscriptionId+'?expand[]=latest_invoice',undefined,undefined,transport)]);
 const state=verifiedSubscription(c,initial,event.orderId,session,sub,observedAt);if(!state)throw Error('Subscription verification failed');
 const hotel=db.collection('hotels').doc(initial.hotelId),owner=db.collection('platform_owners').doc(initial.uid),mapping=db.collection('rentrack_sandbox_customers').doc(initial.hotelId),lock=db.collection('rentrack_sandbox_subscription_locks').doc(initial.hotelId),snapshot=db.collection('rentrack_sandbox_subscriptions').doc(initial.hotelId),catalog=db.collection('billing_config').doc('credit_catalog');
 return db.runTransaction(async tx=>{
  const [o,h,a,m,e,l,s,p]=await Promise.all([tx.get(ref),tx.get(hotel),tx.get(owner),tx.get(mapping),tx.get(hotel.collection('employees').doc(initial.uid)),tx.get(lock),tx.get(snapshot),tx.get(catalog)]);
  for(const key of ['hotelId','uid','account','customerId','offer','priceId','amount','testMode','sessionId'] as const)if(o.data()?.[key]!==initial[key])throw Error('Order changed');
  if(h.data()?.isDemo!==true||h.data()?.ownerUid!==initial.uid||a.data()?.uid!==initial.uid||a.data()?.email!=='jumi@teamain.org'||a.data()?.role!=='platform_owner'||a.data()?.status!=='active'||e.data()?.status!=='active'||e.data()?.role!=='hotel_admin'||m.data()?.customerId!==initial.customerId||m.data()?.account!==c.account||m.data()?.uid!==initial.uid||m.data()?.hotelId!==initial.hotelId||m.data()?.testMode!==true||l.data()?.orderId!==event.orderId||l.data()?.account!==c.account)throw Error('Sandbox binding unavailable');
  const prior=s.data();
  if(prior&&prior.subscriptionId!==state.subscriptionId)throw Error('Duplicate subscription');
  if(prior&&prior.observedAtMs>=observedAt)return 'stale';
  const allowance=subscriptionAllowance(prior,state,parseCatalog(p.data()).professional);
  tx.set(snapshot,{...state,...allowance,account:c.account,hotelId:initial.hotelId,orderId:event.orderId,testMode:true,observedAtMs:observedAt});
  tx.update(ref,{subscriptionId:state.subscriptionId});
  return state.plan;
 });
}
