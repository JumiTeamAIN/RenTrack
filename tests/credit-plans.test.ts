import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCatalog,parsePropertyPolicy,allowanceFor} from '../server/creditPlans.ts';
import {newCreditState,advanceMonth,reserve,settle,grantPurchased} from '../server/creditLedger.ts';
test('default catalog and strict bounds',()=>{
 assert.deepEqual(parseCatalog(undefined),{version:0,essential:50,professional:2000});
 for(const d of [null,{}, {version:1,essential:-1,professional:20},{version:1,essential:51,professional:50},{version:1,essential:5,professional:100001},{version:1,essential:5.5,professional:10}])assert.throws(()=>parseCatalog(d));
});
test('property overrides are bounded and expire by UTC month',()=>{
 const c=parseCatalog({version:1,essential:50,professional:1000});
 const p=parsePropertyPolicy({plan:'essential',override:500,overrideUntilMonth:'2027-01'});
 assert.equal(allowanceFor(c,p,'2027-01'),500);
 assert.equal(allowanceFor(c,p,'2027-02'),50);
 assert.throws(()=>parsePropertyPolicy({plan:'essential',override:100001,overrideUntilMonth:'2027-01'}));
 assert.throws(()=>parsePropertyPolicy({plan:'enterprise'}));
});
test('catalog changes never replenish or confiscate current-month credits',()=>{
 const r=reserve(grantPurchased(newCreditState('essential','2026-12',100),40),80);
 const same=advanceMonth(r.state,'2026-12','professional',1000);
 assert.equal(same.included,20);assert.equal(same.plan,'essential');
 const next=advanceMonth(same,'2027-01','professional',1000);
 assert.equal(next.included,1000);assert.equal(next.purchased,40);assert.equal(next.pending,80);
 assert.equal(settle(next,r.reservation,false).state.included,1000);
});
test('same-month failed request refunds under original allowance, not new lower catalog',()=>{
 const r=reserve(newCreditState('professional','2026-12',1000),800);
 const same=advanceMonth(r.state,'2026-12','essential',25);
 assert.equal(settle(same,r.reservation,false).state.included,1000);
});
test('legacy accounts without snapshot remain compatible',()=>{
 const old={month:'2026-12',plan:'essential' as const,included:10,purchased:20,pending:0};
 const same=advanceMonth(old,'2026-12','essential',25);assert.equal(same.allowance,50);assert.equal(same.included,10);
 assert.equal(advanceMonth(same,'2027-01','essential',25).included,25);
});
