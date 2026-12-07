import assert from 'node:assert/strict';
import {test} from 'node:test';
import {commercialReadiness,monitoredFlags} from '../server/commercialReadiness.ts';
import {initializeFreemiumPilot,isFreemiumPilot} from '../server/freemiumPilot.ts';
import {advanceMonth,reserve,settle} from '../server/creditLedger.ts';
import {fulfillSandboxPack} from '../server/sandboxFulfillment.ts';
import {subscriptionAllowance,verifiedSubscription} from '../server/sandboxSubscriptions.ts';

// Stages writes until the callback succeeds. Real transaction concurrency is a deployment check.
function memoryDatabase(seed){
 const docs=new Map(Object.entries(seed));
 const snapshot=path=>({exists:docs.has(path),data:()=>docs.get(path)});
 const ref=path=>({path,collection:name=>ref(path+'/'+name),doc:id=>ref(path+'/'+id),get:async()=>snapshot(path)});
 return {docs,databaseId:'fixture',collection:ref,async runTransaction(callback){
  const writes=[];
  const result=await callback({
   get:async r=>snapshot(r.path),
   create:(r,data)=>writes.push(()=>{assert.equal(docs.has(r.path),false);docs.set(r.path,data);}),
   set:(r,data)=>writes.push(()=>docs.set(r.path,data)),
   update:(r,data)=>writes.push(()=>docs.set(r.path,{...docs.get(r.path),...data})),
  });
  for(const write of writes)write();
  return result;
 }};
}

test('approved owner can initialize Essential once and keep the balance through retries',async()=>{
 const hotel='hotels/pilot';
 const db=memoryDatabase({
  [hotel]:{isDemo:false,ownerUid:'owner'},
  [hotel+'/employees/owner']:{uid:'owner',hotelId:'pilot',status:'active',role:'hotel_admin'},
 });
 const env={RENTRACK_FREEMIUM_PILOT_ENABLED:'true',RENTRACK_AI_CREDIT_ENFORCEMENT:'true',RENTRACK_AI_CREDIT_PROPERTIES:'pilot'};
 assert.equal(isFreemiumPilot(env,'another-hotel'),false);
 assert.equal(isFreemiumPilot({...env,RENTRACK_AI_CREDIT_ENFORCEMENT:'false'},'pilot'),false);
 assert.equal(isFreemiumPilot(env,'pilot'),true);
 assert.equal(await initializeFreemiumPilot(db,'pilot','another-owner'),false);
 assert.equal(await initializeFreemiumPilot(db,'pilot','owner'),true);
 const account=hotel+'/credit_accounts/current';
 const initial=db.docs.get(account);
 assert.equal(initial.included,50);
 const scan=reserve(initial);
 assert.equal(settle(scan.state,scan.reservation,false).state.included,50);
 const finalScan=reserve(initial,50);
 const exhausted=settle(finalScan.state,finalScan.reservation,true).state;
 assert.throws(()=>reserve(exhausted),/Insufficient credits/);
 db.docs.set(account,exhausted);
 assert.equal(await initializeFreemiumPilot(db,'pilot','owner'),true);
 assert.equal(db.docs.get(account).included,0);
 assert.equal(advanceMonth(exhausted,'9999-01').included,50);
});

const config={account:'acct_fixture',key:'rk_test_fixture',origin:'https://example.com',prices:{credits100:'price_pack',professional:'price_pro'},amounts:{credits100:999,professional:4900}};
const orderId='a'.repeat(64);
const base={testMode:true,uid:'owner',hotelId:'demo_owner',account:config.account,customerId:'cus_fixture',sessionId:'cs_test_fixture'};
const metadata=offer=>({app:'rentrack',environment:'sandbox',offer,order_id:orderId});

test('sandbox pack fulfillment grants 100 exactly once and has no live balance writes',async()=>{
 const order={...base,offer:'credits100',priceId:config.prices.credits100,amount:999};
 const db=memoryDatabase({
  ['rentrack_sandbox_orders/'+orderId]:order,
  'hotels/demo_owner':{isDemo:true,ownerUid:'owner'},
  'hotels/demo_owner/employees/owner':{status:'active',role:'hotel_admin'},
  'platform_owners/owner':{uid:'owner',email:'jumi@teamain.org',status:'active',role:'platform_owner'},
  'rentrack_sandbox_customers/demo_owner':base,
 });
 const session={id:base.sessionId,livemode:false,mode:'payment',status:'complete',payment_status:'paid',customer:base.customerId,client_reference_id:orderId,currency:'usd',amount_total:999,metadata:metadata(order.offer),payment_intent:'pi_fixture'};
 const items={has_more:false,data:[{quantity:1,amount_total:999,price:{id:order.priceId,livemode:false,currency:'usd',unit_amount:999}}]};
 const intent={id:'pi_fixture',livemode:false,status:'succeeded',customer:base.customerId,currency:'usd',amount:999,amount_received:999,metadata:metadata(order.offer),latest_charge:{livemode:false,paid:true,refunded:false,amount_refunded:0,disputed:false,payment_intent:'pi_fixture'}};
 const transport=async url=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/account'))return Response.json({id:config.account});
  if(path.endsWith('/line_items'))return Response.json(items);
  if(path.includes('/payment_intents/'))return Response.json(intent);
  return Response.json(session);
 };
 session.payment_status='unpaid';
 assert.equal(await fulfillSandboxPack(db,config,orderId,base.sessionId,transport),'unpaid');
 session.payment_status='paid';
 assert.equal(await fulfillSandboxPack(db,config,orderId,base.sessionId,transport),'fulfilled');
 assert.equal(await fulfillSandboxPack(db,config,orderId,base.sessionId,transport),'duplicate');
 assert.equal(db.docs.get('rentrack_sandbox_credit_balances/demo_owner').purchased,100);
 assert.equal([...db.docs.keys()].some(path=>path.includes('/credit_accounts/')),false);
});

test('Professional requires a paid period, replenishes at renewal and ends on cancellation',()=>{
 const order={...base,offer:'professional',priceId:config.prices.professional,amount:4900};
 const session={id:base.sessionId,livemode:false,mode:'subscription',status:'complete',customer:base.customerId,client_reference_id:orderId,metadata:metadata(order.offer),subscription:'sub_fixture'};
 const period=(start,end,status='active',invoiceStatus='paid')=>({
  id:session.subscription,livemode:false,customer:base.customerId,metadata:metadata(order.offer),status,
  items:{has_more:false,data:[{quantity:1,current_period_start:start,current_period_end:end,price:{id:order.priceId,livemode:false,currency:'usd',unit_amount:4900,recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}}]},
  latest_invoice:{status:invoiceStatus,livemode:false,currency:'usd',customer:base.customerId,amount_paid:4900,lines:{has_more:false,data:[{period:{start,end},price:{id:order.priceId}}]}},
 });
 const verify=(sub,now)=>verifiedSubscription(config,order,orderId,session,sub,now);
 const initial=verify(period(100,200),150000);
 const allowance=subscriptionAllowance(undefined,initial,2000);
 assert.equal(initial.plan,'professional');
 assert.equal(allowance.included,2000);
 assert.equal(subscriptionAllowance({...allowance,included:1200},initial,2000).included,1200);
 assert.equal(verify(period(200,300,'active','open'),250000).plan,'essential');
 const renewal=verify(period(200,300),250000);
 assert.equal(subscriptionAllowance(allowance,renewal,2000).included,2000);
 const cancelled=verify(period(200,300,'canceled'),250000);
 assert.equal(cancelled.plan,'essential');
 assert.equal(subscriptionAllowance(allowance,cancelled,2000).included,0);
});

test('readiness never enables commercial activation or exposes configured credentials',()=>{
 const secret='fixture-value';
 const report=commercialReadiness({
  env:{...Object.fromEntries(monitoredFlags.map(name=>[name,'true'])),RENTRACK_SANDBOX_SECRET_KEY:secret},
  namedDatabase:true,adminInitialized:true,releaseId:'fixture',frontendBuildId:'fixture',buildGitCommit:'fixture',
  runtimeRevision:'fixture',legacyBillingPolicy:{enforced:true},onboardingPolicy:{liveOnboardingEnabled:true,subscriptionBillingActive:true},
 });
 assert.equal(report.commercialActivationAllowed,false);
 assert.equal(report.evidenceVerified,false);
 assert.equal(JSON.stringify(report).includes(secret),false);
});
