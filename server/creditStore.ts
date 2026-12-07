import {parseCatalog,parsePropertyPolicy,allowanceFor} from './creditPlans.ts';
import type { Firestore } from 'firebase-admin/firestore';
import {newCreditState,advanceMonth,grantPurchased,reserve,settle,utcMonth,type CreditState,type Reservation,type Plan} from './creditLedger.ts';
// Not connected to any live endpoint. Every caller must establish property authorization,
// trusted plan/payment provenance and server-generated operation identity before invoking.
const validId=(id:string)=>{if(!/^[A-Za-z0-9_-]{1,128}$/.test(id))throw Error('Invalid ledger identifier');return id;};
export function creditStore(db:Firestore,hotelId:string){
 if(db.databaseId==='(default)')throw Error('Named database required');
 const hotel=db.collection('hotels').doc(validId(hotelId));
 const balance=hotel.collection('credit_accounts').doc('current');
 const records=hotel.collection('credit_operations');
 const policy=hotel.collection('credit_accounts').doc('policy');
 const catalog=db.collection('billing_config').doc('credit_catalog');
 const getState=(data:unknown,policyData:unknown,catalogData:unknown,month:string)=>{
  const p=parsePropertyPolicy(policyData),c=parseCatalog(catalogData),allowance=allowanceFor(c,p,month);
  return data?advanceMonth(data as CreditState,month,p.plan,allowance):newCreditState(p.plan,month,allowance);
 };
 return {
  async reserveAuthorizedOperation(id:string,uid:string,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   const employee=hotel.collection('employees').doc(validId(uid));
   // Only platform-managed plan configuration can grant a paid allowance.
   return db.runTransaction(async tx=>{
    const [h,b,o,e,p,c]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op),tx.get(employee),tx.get(policy),tx.get(catalog)]);
    if(!h.exists||h.data()?.isDemo!==false||e.data()?.status!=='active'||!['hotel_admin','manager','associate'].includes(e.data()?.role))throw Error('Property access required');
    if(o.exists)throw Error('Operation already exists');
    const current=getState(b.data(),p.data(),c.data(),month);
    const result=reserve(current,1,parsePropertyPolicy(p.data()).unlimited===true);
    tx.set(balance,result.state);tx.create(op,{kind:'reservation',...result.reservation,createdAtMs:now.getTime()});
    return result;
   });
  },
  async reserveOperation(id:string,plan:Plan,quantity=1,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   return db.runTransaction(async tx=>{
    const [h,b,o,p,c]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op),tx.get(policy),tx.get(catalog)]);
    if(!h.exists||h.data()?.isDemo!==false)throw Error('Live property required');
    if(o.exists)throw Error('Operation already exists');
    const current=getState(b.data(),p.data(),c.data(),month);
    if(parsePropertyPolicy(p.data()).plan!==plan)throw Error('Plan policy mismatch');
    const result=reserve(current,quantity,parsePropertyPolicy(p.data()).unlimited===true);
    tx.set(balance,result.state);tx.create(op,{kind:'reservation',...result.reservation});
    return result;
   });
  },
  async settleOperation(id:string,success:boolean,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   return db.runTransaction(async tx=>{
    const [h,b,o,p,c]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op),tx.get(policy),tx.get(catalog)]);
    if(!h.exists||h.data()?.isDemo!==false||!b.exists||o.data()?.kind!=='reservation')throw Error('Reservation unavailable');
    const current=getState(b.data(),p.data(),c.data(),month);
    const result=settle(current,o.data() as Reservation,success);
    tx.set(balance,result.state);tx.update(op,result.reservation);
    return result;
   });
  },
  // Future verified payment adapter only; use a stable fulfillment ID, not a webhook delivery ID.
  async grantPayment(id:string,plan:Plan,quantity:number,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   return db.runTransaction(async tx=>{
    const [h,b,o,p,c]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op),tx.get(policy),tx.get(catalog)]);
    if(!h.exists||h.data()?.isDemo!==false)throw Error('Live property required');
    const current=getState(b.data(),p.data(),c.data(),month);
    if(o.exists){if(o.data()?.kind!=='purchase'||o.data()?.quantity!==quantity)throw Error('Conflicting fulfillment');return current;}
    if(parsePropertyPolicy(p.data()).plan!==plan)throw Error('Plan policy mismatch');
    const next=grantPurchased(current,quantity);
    tx.set(balance,next);tx.create(op,{kind:'purchase',quantity,month});
    return next;
   });
  }
 };
}
