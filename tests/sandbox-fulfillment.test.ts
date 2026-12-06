import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyPackEvent,validatePaidPack,addSandboxCredits,retrievePaidPack,type PackOrder} from '../server/sandboxFulfillment.ts';
import {type SandboxConfig} from '../server/stripeSandbox.ts';
const orderId='a'.repeat(64);
const c:SandboxConfig={key:'sk_test_example',account:'acct_demo',origin:'https://example.com',prices:{professional:'price_pro',credits100:'price_pack'},amounts:{professional:4900,credits100:999}};
const order:PackOrder={hotelId:'demo_owner',uid:'owner',account:'acct_demo',customerId:'cus_demo',offer:'credits100',priceId:'price_pack',amount:999,testMode:true,sessionId:'cs_test_demo'};
const metadata={app:'rentrack',environment:'sandbox',offer:'credits100',order_id:orderId};
const session={id:order.sessionId,livemode:false,mode:'payment',status:'complete',payment_status:'paid',customer:order.customerId,client_reference_id:orderId,currency:'usd',amount_total:999,metadata,payment_intent:'pi_demo'};
const items={has_more:false,data:[{quantity:1,amount_total:999,price:{id:'price_pack',livemode:false,currency:'usd',unit_amount:999}}]};
const intent={id:'pi_demo',livemode:false,status:'succeeded',customer:order.customerId,currency:'usd',amount:999,amount_received:999,metadata,latest_charge:{livemode:false,paid:true,refunded:false,amount_refunded:0,disputed:false,payment_intent:'pi_demo'}};
const event={id:'evt_demo',livemode:false,type:'checkout.session.completed',data:{object:session}};
test('event routing rejects live and ignores unrelated app or subscription events',()=>{
 assert.deepEqual(classifyPackEvent(event),{kind:'pack',sessionId:order.sessionId,orderId});
 assert.equal(classifyPackEvent({...event,livemode:true}).kind,'invalid');
 assert.equal(classifyPackEvent({...event,data:{object:{...session,metadata:{...metadata,app:'taxly'}}}}).kind,'ignore');
 assert.equal(classifyPackEvent({...event,data:{object:{...session,metadata:{...metadata,offer:'professional'}}}}).kind,'ignore');
 assert.equal(classifyPackEvent({...event,data:{object:{...session,metadata:{...metadata,order_id:'bad'}}}}).kind,'invalid');
 assert.equal(classifyPackEvent({...event,type:'checkout.session.async_payment_succeeded'}).kind,'pack');
});
test('paid pack grants exactly 100 test credits using original order terms',()=>{
 assert.deepEqual(validatePaidPack(c,order,orderId,session,items,intent),{orderId,sessionId:order.sessionId,paymentIntentId:'pi_demo',credits:100});
 assert.ok(validatePaidPack({...c,amounts:{...c.amounts,credits100:1200}},order,orderId,session,items,intent));
});
test('reject unpaid, live, misbound and modified checkout sessions',()=>{
 for(const bad of [{...session,payment_status:'unpaid'},{...session,livemode:true},{...session,customer:'cus_other'},{...session,amount_total:1},{...session,client_reference_id:'other'},{...session,mode:'subscription'}])assert.equal(validatePaidPack(c,order,orderId,bad,items,intent),null);
 assert.equal(validatePaidPack(c,{...order,hotelId:'live_hotel'},orderId,session,items,intent),null);
});
test('reject wrong line items, amount, refunded or disputed charges',()=>{
 for(const bad of [{...items,has_more:true},{...items,data:[...items.data,...items.data]},{...items,data:[{...items.data[0],quantity:2}]},{...items,data:[{...items.data[0],price:{...items.data[0].price,id:'price_other'}}]}])assert.equal(validatePaidPack(c,order,orderId,session,bad,intent),null);
 for(const bad of [{...intent,amount_received:1},{...intent,status:'processing'},{...intent,latest_charge:{...intent.latest_charge,amount_refunded:1}},{...intent,latest_charge:{...intent.latest_charge,disputed:true}}])assert.equal(validatePaidPack(c,order,orderId,session,items,bad),null);
});
test('credit arithmetic rejects corrupted or overflowing balances',()=>{
 assert.equal(addSandboxCredits(undefined,100),100);assert.equal(addSandboxCredits(100,100),200);
 for(const v of [null,-1,0.5,'100',100000000])assert.throws(()=>addSandboxCredits(v,100));
});
test('provider retrieval checks account before fetching payment and ignores unpaid session',async()=>{
 const calls:string[]=[];
 const transport:typeof fetch=async(input)=>{const path=String(input).replace('https://api.stripe.com/v1/','');calls.push(path);return new Response(JSON.stringify(path==='account'?{id:c.account}:{...session,payment_status:'unpaid'}));};
 assert.equal(await retrievePaidPack(c,order,orderId,session.id,transport),null);
 assert.deepEqual(calls,['account','checkout/sessions/'+session.id]);
});
