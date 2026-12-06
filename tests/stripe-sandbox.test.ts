import test from 'node:test';
import assert from 'node:assert/strict';
import {sandboxConfig,validatePrice,sandboxParams,sandboxCheckout} from '../server/stripeSandbox.ts';
const env={RENTRACK_STRIPE_SANDBOX_ENABLED:'true',RENTRACK_SANDBOX_SECRET_KEY:'sk_test_example',RENTRACK_SANDBOX_ACCOUNT_ID:'acct_example',RENTRACK_SANDBOX_RETURN_ORIGIN:'https://example.com',RENTRACK_SANDBOX_PRO_PRICE:'price_pro',RENTRACK_SANDBOX_PACK_PRICE:'price_pack',RENTRACK_SANDBOX_PACK_CENTS:'999'};
const c=sandboxConfig(env)!;
const pro={id:'price_pro',livemode:false,active:true,currency:'usd',unit_amount:4900,billing_scheme:'per_unit',type:'recurring',recurring:{interval:'month',interval_count:1,usage_type:'licensed'},metadata:{app:'rentrack',environment:'sandbox',offer:'professional'}};
const pack={id:'price_pack',livemode:false,active:true,currency:'usd',unit_amount:999,billing_scheme:'per_unit',type:'one_time',recurring:null,metadata:{app:'rentrack',environment:'sandbox',offer:'credits100'}};
test('sandbox disabled by default and rejects live keys, mixed legacy configuration and invalid origins',()=>{
 assert.equal(sandboxConfig({}),null);
 for(const override of [{RENTRACK_SANDBOX_SECRET_KEY:'sk_live_example'},{RENTRACK_TEST_CHECKOUT_ENABLED:'true'},{RENTRACK_SANDBOX_RETURN_ORIGIN:'https://example.com/path'},{RENTRACK_SANDBOX_PACK_PRICE:'price_pro'},{RENTRACK_SANDBOX_PACK_CENTS:'0'}])assert.equal(sandboxConfig({...env,...override}),null);
 assert.ok(c);
});
test('catalog rejects wrong price, amount, app, environment or recurring mode',()=>{
 assert.ok(validatePrice(pro,c,'professional'));assert.ok(validatePrice(pack,c,'credits100'));
 for(const bad of [{...pro,livemode:true},{...pro,unit_amount:1500},{...pro,metadata:{app:'taxly',environment:'sandbox',offer:'professional'}},{...pro,recurring:{...pro.recurring,usage_type:'metered'}},{...pro,id:'price_other'}])assert.equal(validatePrice(bad,c,'professional'),false);
 assert.equal(validatePrice(pack,c,'professional'),false);
});
test('checkout uses server-controlled customer, price, quantity and order metadata',()=>{
 for(const offer of ['professional','credits100'] as const){
 const p=sandboxParams(c,offer,'order','cus_demo');
 assert.equal(p.get('customer'),'cus_demo');assert.equal(p.get('client_reference_id'),'order');assert.equal(p.get('line_items[0][quantity]'),'1');assert.equal(p.get('line_items[0][price]'),c.prices[offer]);assert.equal(p.get('metadata[app]'),'rentrack');assert.equal(p.get('mode'),offer==='professional'?'subscription':'payment');
 assert.equal(p.get((offer==='professional'?'subscription_data':'payment_intent_data')+'[metadata][order_id]'),'order');
 assert.equal(p.has('subscription_data[trial_period_days]'),false);
 }
});
function mock(overrides:Record<string,any>={}){
 const calls:{url:string;init:RequestInit|undefined}[]=[];
 const values:Record<string,any>={'account':{id:'acct_example'},'prices/price_pro':pro,'prices/price_pack':pack,'customers/cus_demo':{id:'cus_demo',livemode:false,metadata:{app:'rentrack',environment:'sandbox'}},'checkout/sessions':{id:'cs_test_demo',livemode:false,customer:'cus_demo',client_reference_id:'order',mode:'payment',url:'https://checkout.stripe.com/c/pay/test'},...overrides};
 const transport:typeof fetch=async(input,init)=>{const url=String(input);calls.push({url,init});const path=url.replace('https://api.stripe.com/v1/','');return new Response(JSON.stringify(values[path]),{status:200});};
 return {calls,transport};
}
test('checkout verifies account and both prices before creating isolated payment session',async()=>{
 const m=mock();const session=await sandboxCheckout(c,'credits100','order','cus_demo',m.transport);
 assert.equal(session.id,'cs_test_demo');assert.equal(m.calls.length,5);assert.equal((m.calls[4].init?.headers as Record<string,string>)['Idempotency-Key'],'rentrack-sandbox-order-order');
});
test('wrong account or unrelated customer prevents checkout',async()=>{
 for(const override of [{'account':{id:'acct_wrong'}},{'customers/cus_demo':{id:'cus_demo',livemode:false,metadata:{app:'taxly'}}}]){
 const m=mock(override);await assert.rejects(sandboxCheckout(c,'credits100','order','cus_demo',m.transport));assert.ok(!m.calls.some(x=>x.url.endsWith('checkout/sessions')));
 }
});
test('rejects unsafe or live session responses',async()=>{
 const m=mock({'checkout/sessions':{id:'cs_test_demo',livemode:false,customer:'cus_demo',client_reference_id:'order',mode:'payment',url:'https://checkout.stripe.com.evil.example/'}});
 await assert.rejects(sandboxCheckout(c,'credits100','order','cus_demo',m.transport));
});
