import test from 'node:test';
import assert from 'node:assert/strict';
import {billingSummary,sandboxSummary} from '../server/billingSummary.ts';
const now=new Date('2026-12-05T00:00:00Z');
test('uninitialized ledger is not a zero balance or a paid entitlement',()=>{
 const s=billingSummary(undefined,undefined,undefined,now,false);
 assert.equal(s.initialized,false);assert.equal(s.included,null);assert.equal(s.purchased,null);assert.equal(s.allowance,50);assert.equal(s.enforced,false);
});
test('existing ledger displays remaining included, purchased and pending independently',()=>{
 const s=billingSummary({month:'2026-12',plan:'essential',allowance:50,included:9,purchased:100,pending:2},undefined,undefined,now,true);
 assert.equal(s.included,9);assert.equal(s.purchased,100);assert.equal(s.pending,2);assert.equal(s.projected,false);
});
test('rollover is explicitly projected and preserves purchased credits',()=>{
 const raw={month:'2026-11',plan:'essential',allowance:50,included:9,purchased:100,pending:2};
 const s=billingSummary(raw,undefined,{version:1,essential:25,professional:1000},now,false);
 assert.equal(s.projected,true);assert.equal(s.included,25);assert.equal(s.purchased,100);assert.equal(raw.included,9);
});
const balance={testMode:true,account:'acct_demo',hotelId:'demo_owner',purchased:100};
const sub={...balance,plan:'professional',status:'active',included:2000,periodStartMs:now.getTime()-1000,periodEndMs:now.getTime()+1000};
test('sandbox expiry downgrades display while preserving purchased credits',()=>{
 assert.equal(sandboxSummary(balance,sub,'acct_demo','demo_owner',now.getTime()).plan,'professional');
 const s=sandboxSummary(balance,sub,'acct_demo','demo_owner',sub.periodEndMs);
 assert.equal(s.plan,'essential');assert.equal(s.included,0);assert.equal(s.purchased,100);assert.equal(s.testMode,true);
});
test('reject cross-account, cross-property and malformed sandbox records',()=>{
 for(const b of [{...balance,account:'acct_other'},{...balance,hotelId:'live_hotel'},{...balance,testMode:false},{...balance,purchased:-1}])assert.throws(()=>sandboxSummary(b,sub,'acct_demo','demo_owner',now.getTime()));
 assert.throws(()=>sandboxSummary(balance,{...sub,periodEndMs:0},'acct_demo','demo_owner',now.getTime()));
});
