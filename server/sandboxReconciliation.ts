import type {Firestore} from 'firebase-admin/firestore';
import {stripeRequest,type SandboxConfig} from './stripeSandbox.ts';
import {createHash} from 'node:crypto';
import type {PackOrder} from './sandboxFulfillment.ts';
export function classifyReconciliationEvent(event:any){
 if(event?.livemode!==false||typeof event.id!=='string'||!/^evt_[A-Za-z0-9]+$/.test(event.id))return {kind:'invalid'} as const;
 const o=event.data?.object;
 if(['invoice.paid','invoice.payment_failed','invoice.voided','invoice.marked_uncollectible'].includes(event.type)){
  const parent=o?.parent?.subscription_details;
  const metadata=parent?.metadata??o?.subscription_details?.metadata;
  if(metadata?.app!=='rentrack'||metadata?.environment!=='sandbox'||metadata?.offer!=='professional')return {kind:'ignore'} as const;
  const subscriptionId=parent?.subscription??o.subscription;
  if(o?.livemode!==false||typeof subscriptionId!=='string'||!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)||typeof metadata.order_id!=='string'||! /^[a-f0-9]{64}$/.test(metadata.order_id))return {kind:'invalid'} as const;
  return {kind:'invoice',subscriptionId,orderId:metadata.order_id} as const;
 }
 if(!['charge.refunded','charge.dispute.created','charge.dispute.closed'].includes(event.type))return {kind:'ignore'} as const;
 const intent=o?.payment_intent;
 if(o?.livemode!==false||typeof intent!=='string'||!/^pi_[A-Za-z0-9]+$/.test(intent))return {kind:'invalid'} as const;
 return {kind:'charge',paymentIntentId:intent} as const;
}
// Conservative test-only policy: any refund or dispute requires review; never auto restore.
export function packRisk(intent:any){
 const charge=intent?.latest_charge;
 if(intent?.livemode!==false||!charge||typeof charge!=='object'||charge.livemode!==false||charge.payment_intent!==intent.id||typeof charge.disputed!=='boolean'||!Number.isSafeInteger(charge.amount_refunded)||charge.amount_refunded<0||typeof charge.refunded!=='boolean')throw Error('Unverified charge');
 return charge.disputed?'disputed':charge.refunded||charge.amount_refunded>0?'refunded':'clear';
}
export function reverseSandboxGrant(purchased:unknown,alreadyReversed:boolean){
 if(typeof purchased!=='number'||!Number.isSafeInteger(purchased)||purchased<0||purchased>100000000)throw Error('Invalid sandbox balance');
 if(alreadyReversed)return {purchased,reversed:0,shortfall:0};
 const reversed=Math.min(100,purchased);return {purchased:purchased-reversed,reversed,shortfall:100-reversed};
}
export async function reconcileSandboxCharge(db:Firestore,c:SandboxConfig,paymentIntentId:string,transport:typeof fetch=fetch){
 if(db.databaseId==='(default)'||!/^pi_[A-Za-z0-9]+$/.test(paymentIntentId))throw Error('Invalid reconciliation');
 const account=await stripeRequest(c,'account',undefined,undefined,transport);if(account?.id!==c.account)throw Error('Wrong account');
 const intent=await stripeRequest(c,'payment_intents/'+paymentIntentId+'?expand[]=latest_charge',undefined,undefined,transport);
 if(intent?.id!==paymentIntentId||intent.livemode!==false)throw Error('Invalid intent');
 const meta=intent.metadata;
 if(meta?.app!=='rentrack'||meta?.environment!=='sandbox'||meta?.offer!=='credits100')return 'ignored';
 const orderId=meta.order_id;
 if(typeof orderId!=='string'||! /^[a-f0-9]{64}$/.test(orderId))throw Error('Invalid order');
 const risk=packRisk(intent);
 if(risk==='clear')return 'clear_no_restore';
 const orderRef=db.collection('rentrack_sandbox_orders').doc(orderId),initial=(await orderRef.get()).data() as PackOrder|undefined;
 if(!initial||initial.testMode!==true||initial.account!==c.account||initial.offer!=='credits100'||initial.hotelId!=='demo_'+initial.uid||! /^[A-Za-z0-9_-]{1,128}$/.test(initial.uid)||initial.customerId!==intent.customer||intent.currency!=='usd'||intent.amount!==initial.amount)throw Error('Unbound payment');
 const hotel=db.collection('hotels').doc(initial.hotelId),balance=db.collection('rentrack_sandbox_credit_balances').doc(initial.hotelId),grant=db.collection('rentrack_sandbox_credit_grants').doc(orderId),claim=db.collection('rentrack_sandbox_payment_claims').doc(createHash('sha256').update(JSON.stringify([c.account,paymentIntentId])).digest('hex')),review=db.collection('rentrack_sandbox_payment_reviews').doc(orderId);
 return db.runTransaction(async tx=>{
  const [o,h,b,g,p,r,m,a,e]=await Promise.all([tx.get(orderRef),tx.get(hotel),tx.get(balance),tx.get(grant),tx.get(claim),tx.get(review),tx.get(db.collection('rentrack_sandbox_customers').doc(initial.hotelId)),tx.get(db.collection('platform_owners').doc(initial.uid)),tx.get(hotel.collection('employees').doc(initial.uid))]);
  for(const k of ['hotelId','uid','account','customerId','offer','priceId','amount','testMode','sessionId'] as const)if(o.data()?.[k]!==initial[k])throw Error('Order changed');
  if(h.data()?.isDemo!==true||h.data()?.ownerUid!==initial.uid||m.data()?.account!==c.account||m.data()?.customerId!==initial.customerId||m.data()?.hotelId!==initial.hotelId||m.data()?.uid!==initial.uid||m.data()?.testMode!==true||a.data()?.uid!==initial.uid||a.data()?.email!=='jumi@teamain.org'||a.data()?.role!=='platform_owner'||a.data()?.status!=='active'||e.data()?.role!=='hotel_admin'||e.data()?.status!=='active')throw Error('Demo binding unavailable');
  if(r.exists){if(r.data()?.paymentIntentId!==paymentIntentId||r.data()?.account!==c.account||r.data()?.hotelId!==initial.hotelId)throw Error('Conflicting review');return 'already_reviewed';}
  if(g.exists!==p.exists)throw Error('Incomplete grant');
  let reversal={purchased:0,reversed:0,shortfall:0};
  if(g.exists){
   if(g.data()?.paymentIntentId!==paymentIntentId||g.data()?.hotelId!==initial.hotelId||g.data()?.account!==c.account||g.data()?.credits!==100||p.data()?.orderId!==orderId||b.data()?.account!==c.account||b.data()?.hotelId!==initial.hotelId||b.data()?.testMode!==true)throw Error('Invalid grant binding');
   reversal=reverseSandboxGrant(b.data()?.purchased,false);
   tx.update(balance,{purchased:reversal.purchased});
  }
  tx.create(review,{orderId,paymentIntentId,account:c.account,hotelId:initial.hotelId,testMode:true,risk,reversed:reversal.reversed,shortfall:reversal.shortfall,reviewRequired:true,createdAtMs:Date.now()});
  tx.update(orderRef,{fulfillmentStatus:'review_required'});
  return 'review_required';
 });
}
