import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {initializeApp as clientApp,deleteApp as deleteClient} from 'firebase/app';
import {getFirestore as clientDb,connectFirestoreEmulator,doc,getDoc,setDoc,terminate} from 'firebase/firestore';
import {fulfillSandboxPack} from '../server/sandboxFulfillment.ts';
import {reconcileSandboxCharge} from '../server/sandboxReconciliation.ts';
import {createSandboxOrder} from '../server/sandboxOrders.ts';
import {syncSandboxSubscription} from '../server/sandboxSubscriptions.ts';
import {creditStore} from '../server/creditStore.ts';
import type {SandboxConfig} from '../server/stripeSandbox.ts';
const projectId='demo-rentrack-regression',databaseId='billing-qa';
const host=process.env.FIRESTORE_EMULATOR_HOST;
if(!host||! /^(127\.0\.0\.1|localhost):\d+$/.test(host))throw Error('Local emulator required');
const app=initializeApp({projectId},'billing-transaction-qa'),db=getFirestore(app,databaseId);
after(async()=>{await db.terminate();await deleteApp(app);});
const c:SandboxConfig={account:'acct_qa',key:'sk_test_fake',origin:'https://example.test',prices:{professional:'price_pro',credits100:'price_pack'},amounts:{professional:4900,credits100:999}};
const id=()=>randomUUID().replace(/-/g,'');
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
async function fixture(){
 const uid='qa'+id(),hotelId='demo_'+uid,customerId='cus_'+id(),orderId=hash(id()),sessionId='cs_test_'+id(),paymentIntentId='pi_'+id();
 const hotel=db.collection('hotels').doc(hotelId),order=db.collection('rentrack_sandbox_orders').doc(orderId),balance=db.collection('rentrack_sandbox_credit_balances').doc(hotelId),review=db.collection('rentrack_sandbox_payment_reviews').doc(orderId);
 const metadata={app:'rentrack',environment:'sandbox',offer:'credits100',order_id:orderId};
 const orderData={hotelId,uid,account:c.account,customerId,offer:'credits100',priceId:c.prices.credits100,amount:999,testMode:true,sessionId,createdAtMs:Date.now()};
 await Promise.all([hotel.set({isDemo:true,ownerUid:uid}),hotel.collection('employees').doc(uid).set({uid,hotelId,role:'hotel_admin',status:'active'}),db.collection('platform_owners').doc(uid).set({uid,email:'jumi@teamain.org',role:'platform_owner',status:'active'}),db.collection('rentrack_sandbox_customers').doc(hotelId).set({uid,hotelId,account:c.account,customerId,testMode:true}),order.set(orderData)]);
 const session={id:sessionId,livemode:false,mode:'payment',status:'complete',payment_status:'paid',customer:customerId,client_reference_id:orderId,currency:'usd',amount_total:999,metadata,payment_intent:paymentIntentId};
 const items={has_more:false,data:[{quantity:1,amount_total:999,price:{id:c.prices.credits100,livemode:false,currency:'usd',unit_amount:999}}]};
 const intent={id:paymentIntentId,livemode:false,status:'succeeded',customer:customerId,currency:'usd',amount:999,amount_received:999,metadata,latest_charge:{livemode:false,paid:true,refunded:false,amount_refunded:0,disputed:false,payment_intent:paymentIntentId}};
 const transport=(refunded=false):typeof fetch=>async(input)=>{
  const path=String(input).replace('https://api.stripe.com/v1/','');
  let value:unknown;
  if(path==='account')value={id:c.account};
  else if(path==='checkout/sessions/'+sessionId)value=session;
  else if(path==='checkout/sessions/'+sessionId+'/line_items?limit=2')value=items;
  else if(path==='payment_intents/'+paymentIntentId+'?expand[]=latest_charge')value=refunded?{...intent,latest_charge:{...intent.latest_charge,amount_refunded:999,refunded:true}}:intent;
  else throw Error('Unexpected mock request '+path);
  return new Response(JSON.stringify(value));
 };
 return {uid,hotelId,customerId,orderId,sessionId,paymentIntentId,hotel,order,balance,review,transport,orderData};
}
test('parallel fulfillment creates exactly one grant and no live balance',async()=>{
 const f=await fixture();
 const outcomes=await Promise.all(Array.from({length:4},()=>fulfillSandboxPack(db,c,f.orderId,f.sessionId,f.transport())));
 assert.equal(outcomes.filter(x=>x==='fulfilled').length,1);
 assert.equal(outcomes.filter(x=>x==='duplicate').length,3);
 assert.equal((await f.balance.get()).data()?.purchased,100);
 assert.equal((await f.hotel.collection('credit_accounts').doc('current').get()).exists,false);
 assert.equal((await f.hotel.collection('billing').doc('access').get()).exists,false);
});
test('parallel refund reverses once and blocks a late paid event',async()=>{
 const f=await fixture();
 await fulfillSandboxPack(db,c,f.orderId,f.sessionId,f.transport());
 const outcomes=await Promise.all([1,2,3].map(()=>reconcileSandboxCharge(db,c,f.paymentIntentId,f.transport(true))));
 assert.equal(outcomes.filter(x=>x==='review_required').length,1);
 assert.equal((await f.balance.get()).data()?.purchased,0);
 assert.equal((await f.review.get()).data()?.reversed,100);
 await assert.rejects(fulfillSandboxPack(db,c,f.orderId,f.sessionId,f.transport()));
});
test('refund preceding fulfillment blocks grant with no balance write',async()=>{
 const f=await fixture();
 await reconcileSandboxCharge(db,c,f.paymentIntentId,f.transport(true));
 await assert.rejects(fulfillSandboxPack(db,c,f.orderId,f.sessionId,f.transport()));
 assert.equal((await f.balance.get()).exists,false);
});
test('wrong customer mapping and deactivated member deny fulfillment',async()=>{
 const f=await fixture();
 await db.collection('rentrack_sandbox_customers').doc(f.hotelId).update({customerId:'cus_other'});
 await assert.rejects(fulfillSandboxPack(db,c,f.orderId,f.sessionId,f.transport()));
 await db.collection('rentrack_sandbox_customers').doc(f.hotelId).update({customerId:f.customerId});
 await f.hotel.collection('employees').doc(f.uid).update({status:'deactivated'});
 await assert.rejects(fulfillSandboxPack(db,c,f.orderId,f.sessionId,f.transport()));
 assert.equal((await f.balance.get()).exists,false);
});
test('two checkout attempts cannot create two subscription sessions',async()=>{
 const f=await fixture();let calls=0;
 const transport:typeof fetch=async(input,init)=>{
  const path=String(input).replace('https://api.stripe.com/v1/','');
  const price=(offer:'professional'|'credits100')=>({id:c.prices[offer],active:true,livemode:false,currency:'usd',unit_amount:c.amounts[offer],billing_scheme:'per_unit',metadata:{app:'rentrack',environment:'sandbox',offer},type:offer==='professional'?'recurring':'one_time',recurring:offer==='professional'?{interval:'month',interval_count:1,usage_type:'licensed'}:null});
  let value:unknown;
  if(path==='account')value={id:c.account};
  else if(path==='prices/'+c.prices.professional)value=price('professional');
  else if(path==='prices/'+c.prices.credits100)value=price('credits100');
  else if(path==='customers/'+f.customerId)value={id:f.customerId,livemode:false,metadata:{app:'rentrack',environment:'sandbox'}};
  else if(path==='checkout/sessions'){calls++;const p=new URLSearchParams(String(init?.body));value={id:'cs_test_'+id(),livemode:false,customer:f.customerId,client_reference_id:p.get('client_reference_id'),mode:'subscription',url:'https://checkout.stripe.com/c/pay/test'};}
  else throw Error('Unexpected mock request');
  return new Response(JSON.stringify(value));
 };
 const outcomes=await Promise.allSettled([1,2].map(()=>createSandboxOrder(db,c,f.uid,'professional',randomUUID(),transport)));
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(calls,1);
});
test('renewal retries preserve used included credits; cancellation leaves purchased credits alone',async()=>{
 const f=await fixture(),now=Math.floor(Date.now()/1000),start=now-100,end=now+100000,subscriptionId='sub_'+id();
 const metadata={app:'rentrack',environment:'sandbox',offer:'professional',order_id:f.orderId};
 await f.order.update({offer:'professional',priceId:c.prices.professional,amount:4900});
 await db.collection('rentrack_sandbox_subscription_locks').doc(f.hotelId).set({orderId:f.orderId,account:c.account,testMode:true});
 await f.balance.set({hotelId:f.hotelId,account:c.account,testMode:true,purchased:100});
 const snapshot=db.collection('rentrack_sandbox_subscriptions').doc(f.hotelId);
 const transport=(status:string):typeof fetch=>async(input)=>{
  const path=String(input).replace('https://api.stripe.com/v1/','');let value:unknown;
  if(path==='account')value={id:c.account};
  else if(path==='checkout/sessions/'+f.sessionId)value={id:f.sessionId,livemode:false,mode:'subscription',status:'complete',customer:f.customerId,client_reference_id:f.orderId,subscription:subscriptionId,metadata};
  else if(path==='subscriptions/'+subscriptionId+'?expand[]=latest_invoice')value={id:subscriptionId,livemode:false,customer:f.customerId,metadata,status,items:{has_more:false,data:[{quantity:1,current_period_start:start,current_period_end:end,price:{id:c.prices.professional,livemode:false,currency:'usd',unit_amount:4900,recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}}]},latest_invoice:{livemode:false,status:'paid',currency:'usd',customer:f.customerId,amount_paid:4900,lines:{has_more:false,data:[{period:{start,end},pricing:{price_details:{price:c.prices.professional}}}]}}};
  else throw Error('Unexpected mock request');
  return new Response(JSON.stringify(value));
 };
 const event={kind:'subscription' as const,orderId:f.orderId,subscriptionId};
 await syncSandboxSubscription(db,c,event,transport('active'));
 assert.equal((await snapshot.get()).data()?.plan,'professional');
 await snapshot.update({included:42});
 await syncSandboxSubscription(db,c,event,transport('active'));
 assert.equal((await snapshot.get()).data()?.included,42);
 await syncSandboxSubscription(db,c,event,transport('canceled'));
 assert.equal((await snapshot.get()).data()?.included,0);
 assert.equal((await f.balance.get()).data()?.purchased,100);
});
test('last credit cannot be overspent and duplicate settlement releases only once',async()=>{
 const hotelId='live_'+id(),uid='qa'+id(),hotel=db.collection('hotels').doc(hotelId),now=new Date('2026-12-05T00:00:00Z');
 await hotel.set({isDemo:false});
 await hotel.collection('employees').doc(uid).set({uid,hotelId,role:'associate',status:'active'});
 await hotel.collection('credit_accounts').doc('current').set({month:'2026-12',plan:'essential',allowance:50,included:1,purchased:0,pending:0});
 const store=creditStore(db,hotelId),ids=[id(),id(),id()];
 const outcomes=await Promise.allSettled(ids.map(x=>store.reserveAuthorizedOperation(x,uid,now)));
 assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);
 const winner=ids[outcomes.findIndex(x=>x.status==='fulfilled')];
 await Promise.all([store.settleOperation(winner,false,now),store.settleOperation(winner,false,now)]);
 const state=(await hotel.collection('credit_accounts').doc('current').get()).data();
 assert.equal(state?.included,1);assert.equal(state?.pending,0);
 await assert.rejects(store.reserveAuthorizedOperation(id(),'other_user',now));
});
test('client cannot read or write server-owned billing collections',async()=>{
 // Default database has the checked-in rules loaded by firebase.json. Named database
 // above is used for Admin SDK transaction tests, not for rule coverage.
 const f=await fixture(),defaultDb=getFirestore(app);
 const paths=['rentrack_sandbox_orders/'+f.orderId,'rentrack_sandbox_credit_balances/'+f.hotelId,'rentrack_sandbox_payment_reviews/'+f.orderId,'rentrack_sandbox_customers/'+f.hotelId,'rentrack_sandbox_subscriptions/'+f.hotelId,'rentrack_sandbox_subscription_locks/'+f.hotelId,'rentrack_sandbox_payment_claims/'+id(),'rentrack_sandbox_credit_grants/'+f.orderId,'hotels/'+f.hotelId+'/credit_accounts/current','hotels/'+f.hotelId+'/credit_operations/'+id()];
 await Promise.all(paths.map(p=>defaultDb.doc(p).set({testMode:true})));
 await defaultDb.doc('hotels/'+f.hotelId).set({isDemo:true,ownerUid:f.uid});
 await defaultDb.doc('hotels/'+f.hotelId+'/employees/'+f.uid).set({uid:f.uid,hotelId:f.hotelId,role:'hotel_admin',status:'active'});
 const client=clientApp({projectId,apiKey:'fake-emulator-key',appId:'qa'},'billing-client-'+id()),browser=clientDb(client);
 const [hostname,port]=host!.split(':');
 connectFirestoreEmulator(browser,hostname,Number(port),{mockUserToken:{sub:f.uid,email:'qa@example.test',email_verified:true,firebase:{sign_in_provider:'password',identities:{}}}});
 try{for(const p of paths){await assert.rejects(getDoc(doc(browser,p)),(e:any)=>e.code==='permission-denied');await assert.rejects(setDoc(doc(browser,p),{testMode:false}),(e:any)=>e.code==='permission-denied');}}
 finally{await terminate(browser);await deleteClient(client);}
});
