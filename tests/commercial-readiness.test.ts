import test from 'node:test';
import assert from 'node:assert/strict';
import {commercialReadiness,monitoredFlags,launchBlockers} from '../server/commercialReadiness.ts';
const baseline={env:{},namedDatabase:true,adminInitialized:true,releaseId:'qa-release',frontendBuildId:'0123456789abcdef',buildGitCommit:null,runtimeRevision:null,legacyBillingPolicy:undefined,onboardingPolicy:undefined};
test('missing configuration cannot authorize commercial release',()=>{
 const r=commercialReadiness(baseline);
 assert.equal(r.commercialActivationAllowed,false);assert.equal(r.evidenceVerified,false);assert.equal(r.state,'blocked');
 assert.ok(r.flags.every(x=>x.state==='disabled'));assert.ok(r.configured.every(x=>!x.present));
 assert.equal(r.blockers.length,launchBlockers.length);assert.ok(r.blockers.every(x=>x.state==='unverified_or_incomplete'));
});
test('all enabled flags and present secrets never authorize release or expose values',()=>{
 const env=Object.fromEntries(monitoredFlags.map(k=>[k,'true']));
 for(const key of commercialReadiness(baseline).configured)env[key.name]='private-value-'+key.name;
 const r=commercialReadiness({...baseline,env,legacyBillingPolicy:{enforced:true},onboardingPolicy:{liveOnboardingEnabled:true,subscriptionBillingActive:true}});
 assert.equal(r.commercialActivationAllowed,false);assert.equal(r.evidenceVerified,false);
 assert.ok(r.flags.every(x=>x.state==='enabled'));assert.ok(r.configured.every(x=>x.present));
 assert.equal(r.legacyBillingPolicy,'enabled');assert.equal(r.onboarding.subscriptionBilling,'enabled');assert.ok(!JSON.stringify(r).includes('private-value-'));
});
test('malformed flag and policy values are surfaced, never treated as approval',()=>{
 const r=commercialReadiness({...baseline,env:{RENTRACK_AI_CREDIT_ENFORCEMENT:'TRUE',RENTRACK_SANDBOX_SECRET_KEY:' '},legacyBillingPolicy:{enforced:'false'},onboardingPolicy:null});
 assert.equal(r.flags.find(x=>x.name==='RENTRACK_AI_CREDIT_ENFORCEMENT')?.state,'invalid');
 assert.equal(r.configured.find(x=>x.name==='RENTRACK_SANDBOX_SECRET_KEY')?.present,false);
 assert.equal(r.legacyBillingPolicy,'unknown');assert.equal(r.onboarding.liveOnboarding,'unknown');assert.equal(r.commercialActivationAllowed,false);
});
test('absence and explicit disabled policies remain distinct',()=>{
 assert.equal(commercialReadiness(baseline).legacyBillingPolicy,'not_configured');
 const r=commercialReadiness({...baseline,legacyBillingPolicy:{enforced:false},onboardingPolicy:{liveOnboardingEnabled:false,subscriptionBillingActive:false}});
 assert.equal(r.legacyBillingPolicy,'disabled');assert.equal(r.onboarding.liveOnboarding,'disabled');assert.equal(r.onboarding.subscriptionBilling,'disabled');
});
