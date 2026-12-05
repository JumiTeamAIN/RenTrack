import test from 'node:test';
import assert from 'node:assert/strict';
import {newCreditState,advanceMonth,grantPurchased,reserve,settle,utcMonth} from '../server/creditLedger.ts';
test('provisional plans and UTC monthly boundaries',()=>{
 assert.equal(newCreditState('essential','2026-12').included,50);
 assert.equal(newCreditState('professional','2026-12').included,2000);
 assert.equal(utcMonth(new Date('2026-12-31T23:59:59Z')),'2026-12');
 assert.throws(()=>advanceMonth(newCreditState('essential','2026-12'),'2026-11'));
});
test('monthly credits consumed first and purchased credits survive reset',()=>{
 const s=grantPurchased(newCreditState('essential','2026-12'),100);
 const r=reserve(s,55);
 assert.equal(r.state.included,0);assert.equal(r.state.purchased,95);assert.equal(r.state.pending,55);
 const next=advanceMonth(r.state,'2027-01');assert.equal(next.included,50);assert.equal(next.purchased,95);
 const released=settle(next,r.reservation,false);assert.equal(released.state.included,50);assert.equal(released.state.purchased,100);assert.equal(released.state.pending,0);
});
test('successful settlement and duplicate settlement do not refund credits',()=>{
 const r=reserve(newCreditState('essential','2026-12'));
 const done=settle(r.state,r.reservation,true);assert.equal(done.state.included,49);assert.equal(done.state.pending,0);
 assert.deepEqual(settle(done.state,done.reservation,false),done);
});
test('failed calls refund same-period credits once',()=>{
 const r=reserve(newCreditState('essential','2026-12'),50);
 const done=settle(r.state,r.reservation,false);assert.equal(done.state.included,50);
 assert.deepEqual(settle(done.state,done.reservation,false),done);
});
test('rejects insufficient, fractional, negative and invalid quantities',()=>{
 const s=newCreditState('essential','2026-12');
 for(const n of [0,-1,0.5,51,Infinity,NaN])assert.throws(()=>reserve(s,n));
 assert.throws(()=>grantPurchased(s,-1));assert.throws(()=>grantPurchased(s,0));
 assert.throws(()=>newCreditState('essential','2026-13'));
});
