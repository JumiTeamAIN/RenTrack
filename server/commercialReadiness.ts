// Read-only readiness report. This module cannot authorize a rollout.
export const monitoredFlags=['RENTRACK_STRIPE_SANDBOX_ENABLED','RENTRACK_SANDBOX_FULFILLMENT_ENABLED','RENTRACK_SANDBOX_SUBSCRIPTIONS_ENABLED','RENTRACK_SANDBOX_RECONCILIATION_ENABLED','RENTRACK_TEST_CHECKOUT_ENABLED','RENTRACK_AI_CREDIT_ENFORCEMENT','RENTRACK_FREEMIUM_PILOT_ENABLED','RENTRACK_PROPERTY_CREDIT_MUTATIONS_ENABLED','RENTRACK_CREDIT_CATALOG_MUTATIONS_ENABLED','RENTRACK_PLATFORM_RECOVERY_ENABLED','RENTRACK_PLATFORM_PILOT_ENABLED'] as const;
export const launchBlockers=[
 {id:'runtime',label:'Dedicated runtime identity, least privilege and verified revocation checks'},
 {id:'deployment',label:'Deployed revision, rules and browser cache verification'},
 {id:'stripe',label:'Independent signed Stripe sandbox payment and renewal audit'},
 {id:'recovery',label:'Durable checkout recovery, safe lock release and resubscription'},
 {id:'refunds',label:'Subscription refund/dispute reconciliation and approved refund policy'},
 {id:'reservations',label:'Durable AI operation identities and uncertain reservation reconciliation'},
 {id:'entitlements',label:'Verified live payment adapter and subscription entitlement lifecycle'},
 {id:'freemium',label:'Free onboarding and non-disruptive operational billing policy'},
 {id:'economics',label:'Approved pricing, storage, usage and accounting period policies'},
 {id:'rollback',label:'Independent release acceptance and exercised rollback plan'}
] as const;
type Inputs={env:Record<string,string|undefined>;namedDatabase:boolean;adminInitialized:boolean;releaseId:string;frontendBuildId:string|null;buildGitCommit:string|null;runtimeRevision:string|null;legacyBillingPolicy:unknown;onboardingPolicy:unknown};
function flag(v:string|undefined){return v===undefined||v==='false'?'disabled':v==='true'?'enabled':'invalid';}
function policyFlag(v:unknown,key:string){
 if(v===undefined)return 'not_configured';
 if(!v||typeof v!=='object')return 'unknown';
 const value=(v as Record<string,unknown>)[key];
 return value===true?'enabled':value===false?'disabled':'unknown';
}
export function commercialReadiness(input:Inputs){
 const flags=monitoredFlags.map(name=>({name,state:flag(input.env[name])}));
 const keys=['RENTRACK_SANDBOX_ACCOUNT_ID','RENTRACK_SANDBOX_PRO_PRICE','RENTRACK_SANDBOX_PACK_PRICE','RENTRACK_SANDBOX_PACK_CENTS','RENTRACK_SANDBOX_RETURN_ORIGIN','RENTRACK_SANDBOX_SECRET_KEY','RENTRACK_SANDBOX_WEBHOOK_SECRET'];
 // Only presence is reported; never expose any credential or configured value.
 const configured=keys.map(name=>({name,present:Boolean(input.env[name]?.trim())}));
 return {
  commercialActivationAllowed:false as const,
  state:'blocked' as const,
  flags,configured,
  infrastructure:{namedDatabase:input.namedDatabase,adminInitialized:input.adminInitialized,releaseId:input.releaseId,frontendBuildId:input.frontendBuildId,buildGitCommit:input.buildGitCommit,runtimeRevision:input.runtimeRevision},
  legacyBillingPolicy:policyFlag(input.legacyBillingPolicy,'enforced'),
  onboarding:{liveOnboarding:policyFlag(input.onboardingPolicy,'liveOnboardingEnabled'),subscriptionBilling:policyFlag(input.onboardingPolicy,'subscriptionBillingActive')},
  blockers:launchBlockers.map(x=>({...x,state:'unverified_or_incomplete' as const})),
  // Even if all flags are configured, evidence and a separate reviewed activation change are required.
  evidenceVerified:false as const
 };
}
