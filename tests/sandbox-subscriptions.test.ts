import test from 'node:test';
import assert from 'node:assert/strict';
import {classifySubscriptionEvent,verifiedSubscription,subscriptionAllowance,type SubscriptionOrder} from '../server/sandboxSubscriptions.ts';
import type {SandboxConfig} from '../server/stripeSandbox.ts';
const orderId='a'.repeat(64),start=1796428800,end=start+31*86400,now=start*1000+1000;
const c:SandboxConfig={key:'sk_test_example',account:'acct_demo',origin:'https://example.com',prices:{professional:'price_pro',credits100:'price_pack'},amounts:{professional:4900,credits100:999}};
const order:SubscriptionOrder={hotelId:'demo_owner',uid:'owner',account:'acct_demo',customerId:'cus_demo',offer:'professional',priceId:'price_pro',amount:4900,testMode:true,sessionId:'cs_test_demo'};
const metadata={app:'rentrack',environment:'sandbox',offer:'professional',order_id:orderId};
const session={id:order.sessionId,livemode:false,mode:'subscription',status:'complete',customer:order.customerId,client_reference_id:orderId,metadata,subscription:'sub_demo'};
const item={quantity:1,current_period_start:start,current_period_end:end,price:{id:'price_pro',livemode:false,currency:'usd',unit_amount:4900,recurring:{interval:'month',interval_count:1,usage_type:'licensed'}}};
const invoice={livemode:false,status:'paid',currency:'usd',customer:'cus_demo',amount_paid:4900,lines:{has_more:false,data:[{period:{start,end},pricing:{price_details:{price:'price_pro'}}}]}};
const sub={id:'sub_demo',livemode:false,customer:'cus_demo',metadata,status:'active',items:{has_more:false,data:[item]},latest_invoice:invoice,cancel_at_period_end:false};
const verify=(s:any=sub,t=now)=>verifiedSubscription(c,order,orderId,session,s,t);
test('routes signed event payload types without trusting payment status',()=>{
 const event={id:'evt_demo',livemode:false,type:'customer.subscription.updated',data:{object:sub}};
 assert.equal(classifySubscriptionEvent(event).kind,'subscription');
 assert.equal(classifySubscriptionEvent({...event,livemode:true}).kind,'invalid');
 assert.equal(classifySubscriptionEvent({...event,data:{object:{...sub,metadata:{...metadata,app:'taxly'}}}}).kind,'ignore');
 assert.equal(classifySubscriptionEvent({...event,type:'checkout.session.completed',data:{object:session}}).kind,'subscription');
});
test('active paid current period earns Professional sandbox entitlement',()=>{
 assert.equal(verify()?.plan,'professional');
 assert.equal(verify({...sub,cancel_at_period_end:true})?.plan,'professional');
 assert.equal(verify(sub,end*1000)?.plan,'essential');
});
test('unpaid, canceled, past due or trialing never earns paid allowance',()=>{
 for(const status of ['past_due','unpaid','canceled','trialing','incomplete','paused'])assert.equal(verify({...sub,status})?.plan,'essential');
 assert.equal(verify({...sub,latest_invoice:{...invoice,status:'open'}})?.plan,'essential');
 assert.equal(verify({...sub,latest_invoice:{...invoice,amount_paid:0}})?.plan,'essential');
 assert.equal(verify({...sub,latest_invoice:{...invoice,lines:{has_more:false,data:[]}}})?.plan,'essential');
});
test('reject cross-property, wrong price, live subscription and conflicting session',()=>{
 assert.equal(verify({...sub,livemode:true}),null);
 assert.equal(verify({...sub,customer:'cus_other'}),null);
 assert.equal(verify({...sub,items:{has_more:false,data:[{...item,price:{...item.price,id:'price_other'}}]}}),null);
 assert.equal(verifiedSubscription(c,order,orderId,{...session,subscription:'sub_other'},sub,now),null);
});
test('period allowance is allocated once and same-period retries cannot replenish',()=>{
 const state=verify()!;
 const first=subscriptionAllowance(undefined,state,2000);
 assert.equal(first.included,2000);
 assert.equal(subscriptionAllowance({...first,included:42},state,1000).included,42);
 const next={...state,periodStartMs:state.periodEndMs,periodEndMs:state.periodEndMs+31*86400000};
 assert.equal(subscriptionAllowance(first,next,1000).included,1000);
});
test('downgrade never touches purchased pack balances and same-period recovery does not mint credits',()=>{
 const state=verify()!,first=subscriptionAllowance(undefined,state,2000);
 const down=subscriptionAllowance({...first,purchased:100},{...state,plan:'essential'},2000);
 assert.equal(down.included,0);assert.equal(down.periodKey,first.periodKey);
 assert.equal(subscriptionAllowance(down,state,2000).included,0);
});
