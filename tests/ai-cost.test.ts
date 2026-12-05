import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeUsage,parseRates,estimateUsd,summarizeCosts,type CostObservation} from '../server/aiCost.ts';
import {executeReliableAi} from '../server/aiReliability.ts';
const rates={input:1,output:4,cachedInput:0.25};
const usage=normalizeUsage({promptTokenCount:1000,candidatesTokenCount:200,thoughtsTokenCount:100,cachedContentTokenCount:400,toolUsePromptTokenCount:0});
test('cache discount and thinking tokens priced without double counting',()=>assert.ok(Math.abs(estimateUsd(usage,rates)!-0.0019)<1e-12));
test('missing or malformed rates and usage remain unknown',()=>{
 assert.equal(parseRates('{"model":{"input":1,"output":4,"cachedInput":0.25}}','other'),null);
 assert.equal(parseRates('{"model":{"input":-1,"output":4,"cachedInput":0.25}}','model'),null);
 assert.deepEqual(parseRates(JSON.stringify({model:rates}),'model'),rates);
 assert.equal(estimateUsd(normalizeUsage({promptTokenCount:3}),rates),null);
 assert.equal(estimateUsd(usage,null),null);
 assert.equal(estimateUsd({...usage,cached:1001},rates),null);
 assert.equal(estimateUsd({...usage,toolInput:1},rates),null);
});
const row=(op:string,attempt:number,outcome:string,estimatedUsd:number|null):CostObservation=>({event:'RENTRACK_AI_COST',operationId:op,propertyId:'hotel',endpoint:'package',model:'model',attempt,outcome,usage,estimatedUsd,pricingVersion:'test',observedAt:'2026-12-05T00:00:00Z'});
test('retries and failures count toward cost per successful logical operation',()=>{
 const s=summarizeCosts([row('a',1,'failure',0.01),row('a',2,'success',0.02),row('b',1,'failure',0.03)]);
 assert.equal(s.attempts,3);assert.equal(s.operations,2);assert.equal(s.successful,1);assert.equal(s.failedOrIncomplete,1);assert.ok(Math.abs(s.estimatedCostPerSuccess!-0.06)<1e-12);
});
test('partial coverage cannot imply a complete cost per success',()=>{
 const s=summarizeCosts([row('a',1,'success',0.01),row('b',1,'failure',null)]);
 assert.equal(s.knownEstimatedUsd,0.01);assert.equal(s.unpricedAttempts,1);assert.equal(s.estimatedCostPerSuccess,null);
 assert.equal(summarizeCosts([]).knownEstimatedUsd,null);
});
test('provider metadata remains associated with its actual fallback attempt',async()=>{
 const events:any[]=[];
 const result=await executeReliableAi({primary:'primary',fallback:'fallback',catalogCompatibility:true,operation:async({includeTags,recordUsage})=>{
 recordUsage({promptTokenCount:includeTags?100:200});
 if(includeTags)throw Error('AI_INVALID_RESPONSE');
 return {ok:true};
 },onAttempt:e=>events.push(e)});
 assert.equal(result.aiAttempts,2);assert.equal(events.length,2);
 assert.equal(events[0].usage.promptTokenCount,100);assert.equal(events[1].usage.promptTokenCount,200);
});
