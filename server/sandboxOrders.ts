import type {Firestore} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';
import {sandboxCheckout,type SandboxConfig,type Offer} from './stripeSandbox.ts';
// Dedicated sandbox collections. No production credit or entitlement writes.
// Customer mapping must be provisioned by an approved, separate sandbox setup.
export async function createSandboxOrder(db:Firestore,c:SandboxConfig,uid:string,offer:Offer,attempt:string,transport:typeof fetch=fetch){
 if(db.databaseId==='(default)'||! /^[A-Za-z0-9_-]{1,128}$/.test(uid)||! /^[0-9a-f-]{36}$/.test(attempt))throw Error('Invalid sandbox order');
 const hotelId='demo_'+uid,hotel=db.collection('hotels').doc(hotelId),employee=hotel.collection('employees').doc(uid),owner=db.collection('platform_owners').doc(uid);
 const mapping=db.collection('rentrack_sandbox_customers').doc(hotelId);
 const orderId=createHash('sha256').update(JSON.stringify([c.account,hotelId,attempt])).digest('hex');
 const ref=db.collection('rentrack_sandbox_orders').doc(orderId);
 const lock=db.collection('rentrack_sandbox_subscription_locks').doc(hotelId);
 const order=await db.runTransaction(async tx=>{
  const [h,e,m,o,a,l]=await Promise.all([tx.get(hotel),tx.get(employee),tx.get(mapping),tx.get(ref),tx.get(owner),tx.get(lock)]);
  const member=e.data(),customer=m.data(),actor=a.data();
  if(h.data()?.isDemo!==true||h.data()?.ownerUid!==uid||member?.status!=='active'||member?.role!=='hotel_admin'||actor?.uid!==uid||actor?.email!=='jumi@teamain.org'||actor?.role!=='platform_owner'||actor?.status!=='active')throw Error('Sandbox access denied');
  if(customer?.hotelId!==hotelId||customer?.uid!==uid||customer?.account!==c.account||customer?.testMode!==true||typeof customer?.customerId!=='string'||!/^cus_[A-Za-z0-9]+$/.test(customer.customerId))throw Error('Sandbox customer mapping unavailable');
  const next={hotelId,uid,account:c.account,customerId:customer.customerId,offer,priceId:c.prices[offer],amount:c.amounts[offer],testMode:true,createdAtMs:Date.now()};
  if(offer==='professional'){
   if(l.exists&&(l.data()?.orderId!==orderId||l.data()?.account!==c.account))throw Error('Subscription attempt already reserved; reconciliation required');
   if(!l.exists)tx.create(lock,{orderId,account:c.account,hotelId,testMode:true});
  }
  if(o.exists){
   const previous=o.data()!;
   if(previous.fulfillmentStatus==='review_required'||previous.fulfillmentStatus==='fulfilled'||previous.checkoutClosed===true)throw Error('Order no longer available');
   for(const k of ['hotelId','uid','account','customerId','offer','priceId','amount','testMode'] as const)if(previous[k]!==next[k])throw Error('Conflicting order');
   if(typeof previous.createdAtMs!=='number'||Date.now()-previous.createdAtMs>12*3600000)throw Error('Expired sandbox attempt; start new order');
   return {...next,createdAtMs:previous.createdAtMs};
  }
  tx.create(ref,next);return next;
 });
 const session=await sandboxCheckout(c,offer,orderId,order.customerId,transport);
 await db.runTransaction(async tx=>{
  const current=await tx.get(ref);
  if(!current.exists||current.data()?.customerId!==order.customerId||current.data()?.offer!==offer||current.data()?.priceId!==order.priceId)throw Error('Order changed');
  if(current.data()?.sessionId&&current.data()?.sessionId!==session.id)throw Error('Conflicting session');
  tx.update(ref,{sessionId:session.id});
 });
 return {url:session.url,orderId,testMode:true};
}
