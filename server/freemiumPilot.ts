import type {Firestore} from 'firebase-admin/firestore';
import {newCreditState,utcMonth} from './creditLedger.ts';
import {allowanceFor,parseCatalog,parsePropertyPolicy} from './creditPlans.ts';

export function isCreditMetered(env:NodeJS.ProcessEnv,hotelId:string):boolean {
 return env.RENTRACK_AI_CREDIT_ENFORCEMENT==='true'&&
  (env.RENTRACK_AI_CREDIT_PROPERTIES??'').split(',').some(id=>id.trim()===hotelId);
}

export function isFreemiumPilot(env:NodeJS.ProcessEnv,hotelId:string):boolean {
 return env.RENTRACK_FREEMIUM_PILOT_ENABLED==='true'&&isCreditMetered(env,hotelId);
}

export async function initializeFreemiumPilot(db:Firestore,hotelId:string,uid:string):Promise<boolean>{
 const hotel=db.collection('hotels').doc(hotelId);
 const employee=hotel.collection('employees').doc(uid);
 const balance=hotel.collection('credit_accounts').doc('current');
 const policy=hotel.collection('credit_accounts').doc('policy');
 const catalog=db.collection('billing_config').doc('credit_catalog');
 return db.runTransaction(async tx=>{
  const [property,member,existing,rule,plans]=await Promise.all([
   tx.get(hotel),tx.get(employee),tx.get(balance),tx.get(policy),tx.get(catalog),
  ]);
  const h=property.data(),e=member.data();
  if(h?.isDemo!==false||h.ownerUid!==uid||e?.uid!==uid||e.hotelId!==hotelId||
    e.status!=='active'||e.role!=='hotel_admin')return false;
  if(existing.exists)return true;
  const month=utcMonth(new Date());
  const p=parsePropertyPolicy(rule.data());
  tx.create(balance,newCreditState(p.plan,month,allowanceFor(parseCatalog(plans.data()),p,month)));
  return true;
 });
}
