import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyReconciliationEvent,packRisk,reverseSandboxGrant} from '../server/sandboxReconciliation.ts';
const metadata={app:'rentrack',environment:'sandbox',offer:'professional',order_id:'a'.repeat(64)};
const event={id:'evt_demo',livemode:false,type:'invoice.paid',data:{object:{livemode:false,parent:{subscription_details:{metadata,subscription:'sub_demo'}}}}};
test('renewal and failed invoices route to current subscription verification',()=>{
 for(const type of ['invoice.paid','invoice.payment_failed','invoice.voided','invoice.marked_uncollectible'])assert.deepEqual(classifyReconciliationEvent({...event,type}),{kind:'invoice',subscriptionId:'sub_demo',orderId:metadata.order_id});
 assert.equal(classifyReconciliationEvent({...event,livemode:true}).kind,'invalid');
 assert.equal(classifyReconciliationEvent({...event,data:{object:{livemode:false,parent:{subscription_details:{metadata:{...metadata,app:'taxly'},subscription:'sub_demo'}}}}}).kind,'ignore');
});
test('refund and dispute events require a test payment intent',()=>{
 for(const type of ['charge.refunded','charge.dispute.created','charge.dispute.closed'])assert.deepEqual(classifyReconciliationEvent({...event,type,data:{object:{livemode:false,payment_intent:'pi_demo'}}}),{kind:'charge',paymentIntentId:'pi_demo'});
 assert.equal(classifyReconciliationEvent({...event,type:'charge.refunded',data:{object:{livemode:true,payment_intent:'pi_demo'}}}).kind,'invalid');
});
const charge={livemode:false,payment_intent:'pi_demo',disputed:false,refunded:false,amount_refunded:0};
const intent={id:'pi_demo',livemode:false,latest_charge:charge};
test('provider risk distinguishes partial refund and dispute, rejects unknown evidence',()=>{
 assert.equal(packRisk(intent),'clear');
 assert.equal(packRisk({...intent,latest_charge:{...charge,amount_refunded:1}}),'refunded');
 assert.equal(packRisk({...intent,latest_charge:{...charge,disputed:true}}),'disputed');
 assert.throws(()=>packRisk({...intent,latest_charge:{...charge,payment_intent:'pi_other'}}));
 assert.throws(()=>packRisk({...intent,latest_charge:{...charge,amount_refunded:undefined}}));
});
test('credit reversal cannot overdraw and repeated reversal does not debit again',()=>{
 assert.deepEqual(reverseSandboxGrant(150,false),{purchased:50,reversed:100,shortfall:0});
 assert.deepEqual(reverseSandboxGrant(20,false),{purchased:0,reversed:20,shortfall:80});
 assert.deepEqual(reverseSandboxGrant(50,true),{purchased:50,reversed:0,shortfall:0});
 for(const value of [-1,undefined,1.5,'100'])assert.throws(()=>reverseSandboxGrant(value,false));
});
