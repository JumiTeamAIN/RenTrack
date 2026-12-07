// Catalog configuration is trusted server data, not a customer entitlement.
export const DEFAULT_ALLOWANCES=Object.freeze({essential:50,professional:2000});
export type Plan=keyof typeof DEFAULT_ALLOWANCES;
export const MAX_MONTHLY_ALLOWANCE=100000;
export function validAllowance(value:unknown):value is number{
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=MAX_MONTHLY_ALLOWANCE;
}
export type PlanCatalog={version:number;essential:number;professional:number};
export const DEFAULT_CATALOG:PlanCatalog=Object.freeze({version:0,...DEFAULT_ALLOWANCES});
export function parseCatalog(data:unknown):PlanCatalog{
 if(data===undefined)return {...DEFAULT_CATALOG};
 if(!data||typeof data!=='object')throw Error('Invalid credit catalog');
 const d=data as Record<string,unknown>;
 if(typeof d.version!=='number'||!Number.isSafeInteger(d.version)||d.version<1||!validAllowance(d.essential)||!validAllowance(d.professional)||d.professional<d.essential)throw Error('Invalid credit catalog');
 return {version:d.version,essential:d.essential,professional:d.professional};
}
export type PropertyPolicy={plan:Plan;override?:number;overrideUntilMonth?:string;unlimited?:true;customAllowance?:number;version?:number};
export function parsePropertyPolicy(data:unknown):PropertyPolicy{
 if(data===undefined)return {plan:'essential'};
 if(!data||typeof data!=='object')throw Error('Invalid property credit policy');
 const d=data as Record<string,unknown>;
 if(d.plan!=='essential'&&d.plan!=='professional')throw Error('Invalid plan');
 const extras: Omit<PropertyPolicy,'plan'>={};
 if(d.version!==undefined){
  if(typeof d.version!=='number'||!Number.isSafeInteger(d.version)||d.version<1)throw Error('Invalid policy version');
  extras.version=d.version;
 }
 if(d.unlimited!==undefined){
  if(d.unlimited!==true)throw Error('Invalid unlimited policy');
  extras.unlimited=true;
 }
 if(d.customAllowance!==undefined){
  if(!validAllowance(d.customAllowance)||extras.unlimited)throw Error('Invalid custom allowance');
  extras.customAllowance=d.customAllowance;
 }
 if(d.override===undefined&&d.overrideUntilMonth===undefined)return {plan:d.plan,...extras};
 if(!validAllowance(d.override)||typeof d.overrideUntilMonth!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(d.overrideUntilMonth))throw Error('Invalid allowance override');
 return {plan:d.plan,...extras,override:d.override,overrideUntilMonth:d.overrideUntilMonth};
}
export function allowanceFor(catalog:PlanCatalog,policy:PropertyPolicy,month:string):number{
 return policy.customAllowance??(policy.override!==undefined&&policy.overrideUntilMonth!==undefined&&month<=policy.overrideUntilMonth?policy.override:catalog[policy.plan]);
}
