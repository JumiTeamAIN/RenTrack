import test from 'node:test';
import assert from 'node:assert/strict';
import {meteredAi,CreditGateError} from '../server/meteredAi.ts';
test('disabled meter preserves existing behavior',async()=>assert.equal(await meteredAi(null,async()=>42),42));
test('reservation precedes provider and success settles once',async()=>{
 const events:string[]=[];
 assert.equal(await meteredAi({reserve:async()=>events.push('reserve'),settle:async ok=>events.push(String(ok))},async()=>{events.push('provider');return 42;}),42);
 assert.deepEqual(events,['reserve','provider','true']);
});
test('exhausted or duplicate reservation prevents provider invocation',async()=>{
 for(const [message,code] of [['Insufficient credits','AI_CREDITS_EXHAUSTED'],['Operation already exists','AI_REQUEST_DUPLICATE'],['permission denied','AI_CREDIT_UNAVAILABLE']]){
 let calls=0;
 await assert.rejects(meteredAi({reserve:async()=>{throw Error(message)},settle:async()=>{throw Error('unexpected settlement')}},async()=>++calls),e=>e instanceof CreditGateError&&e.code===code);
 assert.equal(calls,0);
 }
});
test('provider failure releases reservation',async()=>{
 const outcomes:boolean[]=[];
 await assert.rejects(meteredAi({reserve:async()=>{},settle:async ok=>outcomes.push(ok)},async()=>{throw Error('provider failed')}),/provider failed/);
 assert.deepEqual(outcomes,[false]);
});
test('settlement outage does not retry provider or refund a successful call',async()=>{
 let calls=0;const outcomes:boolean[]=[];
 await assert.rejects(meteredAi({reserve:async()=>{},settle:async ok=>{outcomes.push(ok);throw Error('offline')}},async()=>++calls),e=>e instanceof CreditGateError&&e.code==='AI_CREDIT_UNAVAILABLE');
 assert.equal(calls,1);assert.deepEqual(outcomes,[true]);
});
