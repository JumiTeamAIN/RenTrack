import type {Firestore} from 'firebase-admin/firestore';
import {stripeRequest,type SandboxConfig} from './stripeSandbox.ts';
import {createHash} from 'node:crypto';

export type PackOrder={hotelId:string;uid:string;account:string;customerId:string;offer:string;priceId:string;amount:number;testMode:boolean;sessionId:string};
export type VerifiedPack={orderId:string;sessionId:string;paymentIntentId:string;credits:100};
export function classifyPackEvent(event:any):{kind:'ignore'}|{kind:'invalid'}|{kind:'pack';sessionId:string;orderId:string}{
 if(event?.livemode!==false||typeof event.id!=='string'||!/^evt_[A-Za-z0-9]+$/.test(event.id))return {kind:'invalid'};
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))return {kind:'ignore'};
 const s=event.data?.object,m=s?.metadata;
 if(m?.app!=='rentrack'||m?.environment!=='sandbox'||m?.offer!=='credits100')return {kind:'ignore'};
 if(s?.livemode!==false||typeof s.id!=='string'||!/^cs_test_[A-Za-z0-9_]+$/.test(s.id)||typeof m.order_id!=='string'||! /^[a-f0-9]{64}$/.test(m.order_id))return {kind:'invalid'};
 return {kind:'pack',sessionId:s.id,orderId:m.order_id};
}
export function validatePaidPack(c:SandboxConfig,order:PackOrder,orderId:string,session:any,items:any,intent:any):VerifiedPack|null{
 const meta=(x:any)=>x?.metadata?.app==='rentrack'&&x.metadata.environment==='sandbox'&&x.metadata.offer==='credits100'&&x.metadata.order_id===orderId;
 if(order?.testMode!==true||order.account!==c.account||order.offer!=='credits100'||! /^price_[A-Za-z0-9]+$/.test(order.priceId)||!Number.isSafeInteger(order.amount)||order.amount<50||! /^cus_[A-Za-z0-9]+$/.test(order.customerId)||order.hotelId!=='demo_'+order.uid||! /^[A-Za-z0-9_-]{1,128}$/.test(order.uid)||! /^[a-f0-9]{64}$/.test(orderId)||! /^cs_test_[A-Za-z0-9_]+$/.test(order.sessionId))return null;
 if(session?.id!==order.sessionId||session.livemode!==false||session.mode!=='payment'||session.status!=='complete'||session.payment_status!=='paid'||session.customer!==order.customerId||session.client_reference_id!==orderId||session.currency!=='usd'||session.amount_total!==order.amount||!meta(session))return null;
 const item=items?.data?.[0];
 if(items?.has_more!==false||items.data?.length!==1||item?.quantity!==1||item.price?.id!==order.priceId||item.price?.livemode!==false||item.price?.currency!=='usd'||item.price?.unit_amount!==order.amount||item.amount_total!==order.amount)return null;
 if(typeof session.payment_intent!=='string'||! /^pi_[A-Za-z0-9]+$/.test(session.payment_intent)||intent?.id!==session.payment_intent||intent.livemode!==false||intent.status!=='succeeded'||intent.customer!==order.customerId||intent.currency!=='usd'||intent.amount!==order.amount||intent.amount_received!==order.amount||!meta(intent))return null;
 // A refunded/disputed charge cannot create a new grant.
 const charge=intent.latest_charge;
 if(!charge||typeof charge!=='object'||charge.livemode!==false||charge.paid!==true||charge.refunded!==false||charge.amount_refunded!==0||charge.disputed!==false||charge.payment_intent!==intent.id)return null;
 return {orderId,sessionId:session.id,paymentIntentId:intent.id,credits:100};
}
export async function retrievePaidPack(c:SandboxConfig,order:PackOrder,orderId:string,sessionId:string,transport:typeof fetch=fetch){
 if(order.sessionId!==sessionId||! /^cs_test_[A-Za-z0-9_]+$/.test(sessionId))throw Error('Session binding unavailable');
 const account=await stripeRequest(c,'account',undefined,undefined,transport);
 if(account?.id!==c.account)throw Error('Unexpected Stripe account');
 const session=await stripeRequest(c,'checkout/sessions/'+sessionId,undefined,undefined,transport);
 if(session?.payment_status==='unpaid'&&session?.livemode===false&&session?.id===sessionId)return null;
 if(typeof session?.payment_intent!=='string'||! /^pi_[A-Za-z0-9]+$/.test(session.payment_intent))throw Error('Payment intent unavailable');
 const [items,intent]=await Promise.all([
  stripeRequest(c,'checkout/sessions/'+sessionId+'/line_items?limit=2',undefined,undefined,transport),
  stripeRequest(c,'payment_intents/'+session.payment_intent+'?expand[]=latest_charge',undefined,undefined,transport)
 ]);
 const verified=validatePaidPack(c,order,orderId,session,items,intent);
 if(!verified)throw Error('Payment verification failed');
 return verified;
}
export function addSandboxCredits(balance:unknown,credits:100):number{
 const current=balance===undefined?0:balance;
 if(credits!==100||typeof current!=='number'||!Number.isSafeInteger(current)||current<0||current>100000000-credits)throw Error('Invalid sandbox balance');
 return current+credits;
}
// One transaction per paid order and globally unique payment intent within this sandbox.
// No access to live credit_accounts, credit_operations, or billing/access.
export async function fulfillSandboxPack(db:Firestore,c:SandboxConfig,orderId:string,sessionId:string,transport:typeof fetch=fetch){
 if(db.databaseId==='(default)'||! /^[a-f0-9]{64}$/.test(orderId))throw Error('Invalid sandbox order');
 const orderRef=db.collection('rentrack_sandbox_orders').doc(orderId);
 const initial=(await orderRef.get()).data() as PackOrder|undefined;
 if(!initial||initial.account!==c.account||initial.offer!=='credits100'||initial.testMode!==true)throw Error('Sandbox order unavailable');
 const verified=await retrievePaidPack(c,initial,orderId,sessionId,transport);
 if(!verified)return 'unpaid';
 const hotel=db.collection('hotels').doc(initial.hotelId);
 const mapping=db.collection('rentrack_sandbox_customers').doc(initial.hotelId);
 const owner=db.collection('platform_owners').doc(initial.uid);
 const balance=db.collection('rentrack_sandbox_credit_balances').doc(initial.hotelId);
 const grant=db.collection('rentrack_sandbox_credit_grants').doc(orderId);
 const review=db.collection('rentrack_sandbox_payment_reviews').doc(orderId);
 const payment=db.collection('rentrack_sandbox_payment_claims').doc(createHash('sha256').update(JSON.stringify([c.account,verified.paymentIntentId])).digest('hex'));
 return db.runTransaction(async tx=>{
  const [o,h,m,a,e,b,g,p,r]=await Promise.all([tx.get(orderRef),tx.get(hotel),tx.get(mapping),tx.get(owner),tx.get(hotel.collection('employees').doc(initial.uid)),tx.get(balance),tx.get(grant),tx.get(payment),tx.get(review)]);
  if(r.exists)throw Error('Payment requires review');
  const current=o.data(),customer=m.data(),actor=a.data(),member=e.data();
  for(const key of ['hotelId','uid','account','customerId','offer','priceId','amount','testMode','sessionId'] as const)if(current?.[key]!==initial[key])throw Error('Order binding changed');
  if(g.exists||p.exists){
   if(!g.exists||!p.exists||g.data()?.paymentIntentId!==verified.paymentIntentId||g.data()?.sessionId!==sessionId||g.data()?.credits!==100||g.data()?.hotelId!==initial.hotelId||g.data()?.account!==c.account||p.data()?.orderId!==orderId)throw Error('Conflicting sandbox fulfillment');
   return 'duplicate';
  }
  if(h.data()?.isDemo!==true||h.data()?.ownerUid!==initial.uid||member?.status!=='active'||member?.role!=='hotel_admin'||actor?.uid!==initial.uid||actor?.email!=='jumi@teamain.org'||actor?.status!=='active'||actor?.role!=='platform_owner'||customer?.hotelId!==initial.hotelId||customer?.uid!==initial.uid||customer?.account!==c.account||customer?.customerId!==initial.customerId||customer?.testMode!==true)throw Error('Sandbox binding unavailable');
  if(b.exists&&(b.data()?.account!==c.account||b.data()?.hotelId!==initial.hotelId||b.data()?.testMode!==true||b.data()?.purchased===undefined))throw Error('Invalid sandbox balance');
  const purchased=addSandboxCredits(b.data()?.purchased,verified.credits);
  const record={...verified,hotelId:initial.hotelId,account:c.account,testMode:true,fulfilledAtMs:Date.now()};
  tx.create(grant,record);tx.create(payment,{orderId,account:c.account,testMode:true});
  tx.set(balance,{hotelId:initial.hotelId,account:c.account,testMode:true,purchased});
  tx.update(orderRef,{fulfillmentStatus:'fulfilled',fulfilledAtMs:record.fulfilledAtMs});
  return 'fulfilled';
 });
}
