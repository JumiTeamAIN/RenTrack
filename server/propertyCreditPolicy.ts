import type {Request, Response} from 'express';
import type {App} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {FieldValue,getFirestore} from 'firebase-admin/firestore';
import {advanceMonth,grantComplimentary,newCreditState,utcMonth,type CreditState} from './creditLedger.ts';
import {allowanceFor,parseCatalog,parsePropertyPolicy,validAllowance,type PropertyPolicy} from './creditPlans.ts';

type OwnerRequest=Request & {authUser?:{uid:string;email?:string|null};authToken?:string};

export function propertyCreditPolicyHandler({adminApp,firestoreDatabaseId,checkRateLimit}:{
 adminApp:App|null|undefined;
 firestoreDatabaseId:string;
 checkRateLimit:(key:string,limit:number,windowMs:number)=>boolean;
}){
 return async (req:OwnerRequest,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  const uid=(process.env.RENTRACK_PLATFORM_OWNER_UID??'').trim();
  const mutationEnabled=process.env.RENTRACK_PROPERTY_CREDIT_MUTATIONS_ENABLED==='true';
  const write=req.method==='POST';
  if(!uid||!adminApp||firestoreDatabaseId==='(default)'||(write&&!mutationEnabled)){
   res.status(503).json({error:'Property credit administration is unavailable.'});return;
  }
  if(req.authUser?.uid!==uid||req.authUser.email?.toLowerCase()!=='jumi@teamain.org'||!req.authToken){
   res.sendStatus(403);return;
  }
  if(!checkRateLimit('property-credits:'+req.method+':'+uid,write?5:30,60000)){
   res.sendStatus(429);return;
  }
  const {action,quantity,expectedVersion,reason,confirmation}=req.body??{};
  const hotelId=write?req.body?.hotelId:req.query.hotelId;
  if(typeof hotelId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(hotelId)||
   (write&&(!['standard','custom','unlimited','grant'].includes(action)||confirmation!==hotelId||
    !Number.isSafeInteger(expectedVersion)||expectedVersion<0||expectedVersion>=Number.MAX_SAFE_INTEGER||
    typeof reason!=='string'||reason.trim().length<10||reason.length>500||
    ((action==='custom'||action==='grant')&&(!validAllowance(quantity)||(action==='grant'&&quantity===0)))))){
   res.status(400).json({error:'Verify the property ID, amount and reason.'});return;
  }
  try{
   const verified=await getAuth(adminApp).verifyIdToken(req.authToken,true);
   if(verified.uid!==uid||!verified.email_verified||verified.email?.toLowerCase()!=='jumi@teamain.org'){
    res.sendStatus(403);return;
   }
   const authAge=Date.now()/1000-verified.auth_time;
   if(write&&(!verified.firebase?.sign_in_second_factor||authAge<0||authAge>300)){
    res.status(403).json({error:'Recent MFA sign-in required.'});return;
   }
  }catch{
   res.status(403).json({error:'Platform Owner session could not be verified.'});return;
  }

  const db=getFirestore(adminApp,firestoreDatabaseId);
  const hotel=db.collection('hotels').doc(hotelId);
  const policy=hotel.collection('credit_accounts').doc('policy');
  const balance=hotel.collection('credit_accounts').doc('current');
  const owner=db.collection('platform_owners').doc(uid);
  const catalog=db.collection('billing_config').doc('credit_catalog');
  const audit=db.collection('platform_audit_logs').doc();
  try{
   const result=await db.runTransaction(async tx=>{
    const [h,p,b,o,c]=await Promise.all([tx.get(hotel),tx.get(policy),tx.get(balance),tx.get(owner),tx.get(catalog)]);
    const actor=o.data();
    if(actor?.uid!==uid||actor.email!=='jumi@teamain.org'||actor.status!=='active'||actor.role!=='platform_owner')return {status:403} as const;
    if(!h.exists||h.data()?.isDemo!==false)return {status:404} as const;
    const previous=parsePropertyPolicy(p.data());
    const version=previous.version??0;
    const month=utcMonth(new Date());
    const current=b.data() as CreditState|undefined;
    if(!write)return {status:200,policy:previous,version,complimentary:current?.complimentary??0} as const;
    if(version!==expectedVersion)return {status:409} as const;

    const next:PropertyPolicy={plan:previous.plan,version:version+1};
    if(action==='custom')next.customAllowance=quantity;
    if(action==='unlimited')next.unlimited=true;
    if(action==='grant')Object.assign(next,{...previous,version:version+1});

    const allowance=allowanceFor(parseCatalog(c.data()),previous,month);
    let complimentary=current?.complimentary??0;
    if(action==='grant'){
     const state=current?advanceMonth(current,month,previous.plan,allowance):newCreditState(previous.plan,month,allowance);
     const updated=grantComplimentary(state,quantity);
     complimentary=updated.complimentary!;
     tx.set(balance,updated);
    }
    tx.set(policy,next);
    tx.create(audit,{
     id:audit.id,hotelId,actorUid:uid,action:'property_credits_'+action,reason:reason.trim(),
     authorizationReference:'Credit policy version '+next.version,
     previous,next,previousComplimentary:current?.complimentary??0,complimentary,
     createdAt:FieldValue.serverTimestamp(),
    });
    return {status:200,policy:next,version:next.version,complimentary} as const;
   },write?{readOnly:false}:{readOnly:true});
   if(result.status===409){res.status(409).json({error:'Credit policy changed. Reopen the property before retrying.'});return;}
   if(result.status!==200){res.sendStatus(result.status);return;}
   const {status,...details}=result;
   res.json({...details,mutationEnabled});
  }catch{
   res.status(503).json({error:'Credit request could not be confirmed. Reopen the property before retrying.'});
  }
 };
}
