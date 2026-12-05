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
 const getState=(data:unknown,plan:Plan,month:string)=>advanceMonth(data?data as CreditState:newCreditState(plan,month),month);
 return {
  async reserveAuthorizedOperation(id:string,uid:string,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   const employee=hotel.collection('employees').doc(validId(uid));
   // Only platform-managed plan configuration can grant a paid allowance.
   const policy=hotel.collection('credit_accounts').doc('policy');
   return db.runTransaction(async tx=>{
    const [h,b,o,e,p]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op),tx.get(employee),tx.get(policy)]);
    if(!h.exists||h.data()?.isDemo!==false||e.data()?.status!=='active'||!['hotel_admin','manager','associate'].includes(e.data()?.role))throw Error('Property access required');
    if(o.exists)throw Error('Operation already exists');
    const plan=p.exists?p.data()?.plan:'essential';
    if(plan!=='essential'&&plan!=='professional')throw Error('Invalid plan');
    const current=getState(b.data(),plan,month);
    if(current.plan!==plan)throw Error('Plan migration required');
    const result=reserve(current);
    tx.set(balance,result.state);tx.create(op,{kind:'reservation',...result.reservation,createdAtMs:now.getTime()});
    return result;
   });
  },
  async reserveOperation(id:string,plan:Plan,quantity=1,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   return db.runTransaction(async tx=>{
    const [h,b,o]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op)]);
    if(!h.exists||h.data()?.isDemo!==false)throw Error('Live property required');
    if(o.exists)throw Error('Operation already exists');
    const current=getState(b.data(),plan,month);
    if(current.plan!==plan)throw Error('Plan migration required');
    const result=reserve(current,quantity);
    tx.set(balance,result.state);tx.create(op,{kind:'reservation',...result.reservation});
    return result;
   });
  },
  async settleOperation(id:string,success:boolean,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   return db.runTransaction(async tx=>{
    const [h,b,o]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op)]);
    if(!h.exists||h.data()?.isDemo!==false||!b.exists||o.data()?.kind!=='reservation')throw Error('Reservation unavailable');
    const current=advanceMonth(b.data() as CreditState,month);
    const result=settle(current,o.data() as Reservation,success);
    tx.set(balance,result.state);tx.update(op,result.reservation);
    return result;
   });
  },
  // Future verified payment adapter only; use a stable fulfillment ID, not a webhook delivery ID.
  async grantPayment(id:string,plan:Plan,quantity:number,now=new Date()){
   const op=records.doc(validId(id)),month=utcMonth(now);
   return db.runTransaction(async tx=>{
    const [h,b,o]=await Promise.all([tx.get(hotel),tx.get(balance),tx.get(op)]);
    if(!h.exists||h.data()?.isDemo!==false)throw Error('Live property required');
    const current=getState(b.data(),plan,month);
    if(o.exists){if(o.data()?.kind!=='purchase'||o.data()?.quantity!==quantity)throw Error('Conflicting fulfillment');return current;}
    if(current.plan!==plan)throw Error('Plan migration required');
    const next=grantPurchased(current,quantity);
    tx.set(balance,next);tx.create(op,{kind:'purchase',quantity,month});
    return next;
   });
  }
 };
}
