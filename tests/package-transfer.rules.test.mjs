import assert from 'node:assert/strict';
import { before, after, beforeEach, test } from 'node:test';
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as getAdminDb } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, updateDoc, deleteField, serverTimestamp, writeBatch, terminate } from 'firebase/firestore';
const projectId='demo-rentrack-regression';
const emulator=process.env.FIRESTORE_EMULATOR_HOST;
if (!emulator || !/^(127\.0\.0\.1|localhost):\d+$/.test(emulator)) throw new Error('Local emulator required');
const [host,port]=emulator.split(':');
let admin, adminDb, clients=[];
const hotel='hotel_test', other='hotel_other', pkg='pkg_test', loc='loc_test';
const ref=(db,id=hotel)=>doc(db,'hotels',id,'packages',pkg);
before(()=>{admin=initAdmin({projectId},'regression-admin');adminDb=getAdminDb(admin)});
after(async()=>{for(const [app,db] of clients){await terminate(db);await deleteApp(app)}await deleteAdmin(admin)});
beforeEach(async()=>{
 for(const [uid,role,status] of [['admin','hotel_admin','active'],['manager','manager','active'],['associate','associate','active'],['inactive','associate','deactivated']]){
  await adminDb.doc('hotels/'+hotel+'/employees/'+uid).set({uid,hotelId:hotel,role,status});
 }
 for(const [id,active] of [[loc,true],['loc_inactive',false]]) await adminDb.doc('hotels/'+hotel+'/storage_locations/'+id).set({id,hotelId:hotel,name:'Storage Room',active});
 await adminDb.doc('hotels/'+hotel+'/packages/'+pkg).set({id:pkg,hotelId:hotel,status:'Awaiting Pickup',storageLocationId:'old',storageLocationName:'Old',legacyField:true});
 await adminDb.doc('hotels/'+other+'/packages/'+pkg).set({id:pkg,hotelId:other,status:'Awaiting Pickup'});
});
const dbFor=(uid,verified=true,email=uid+'@example.com')=>{
 const app=initializeApp({projectId,apiKey:'fake-emulator-key',appId:'test-app'},'client-'+clients.length);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(port),{mockUserToken:{sub:uid,email,email_verified:verified,firebase:{sign_in_provider:'password',identities:{}}}});clients.push([app,db]);return db;
};
const denied=p=>assert.rejects(p,e=>e?.code==='permission-denied');
const update=(overrides={})=>({storageLocationId:loc,storageLocationName:'Storage Room',status:'Awaiting Pickup',notes:'test',updatedAt:serverTimestamp(),...overrides});
for(const role of ['admin','manager','associate']) test(role+' can transfer legacy package with audit',async()=>{
 const db=dbFor(role), batch=writeBatch(db);
 batch.update(ref(db),update());
 batch.set(doc(db,'hotels',hotel,'audit_logs','audit_'+role),{id:'audit_'+role,hotelId:hotel,entityType:'package',entityId:pkg,action:'transferred',actorUid:role,actorName:role,actorRole:role==='admin'?'hotel_admin':role,actorDepartment:'Front Desk',summary:'Transfer test',createdAt:serverTimestamp()});
 await batch.commit();
 assert.equal((await adminDb.doc('hotels/'+hotel+'/packages/'+pkg).get()).data().storageLocationId,loc);
 assert.equal((await adminDb.doc('hotels/'+hotel+'/audit_logs/audit_'+role).get()).exists,true);
});
test('inactive employee denied',async()=>denied(updateDoc(ref(dbFor('inactive')),update())));
test('unverified employee denied',async()=>denied(updateDoc(ref(dbFor('admin',false)),update())));
test('cross-property denied',async()=>denied(updateDoc(ref(dbFor('admin'),other),update())));
test('inactive destination denied',async()=>denied(updateDoc(ref(dbFor('admin')),update({storageLocationId:'loc_inactive'}))));
test('wrong destination name denied',async()=>denied(updateDoc(ref(dbFor('associate')),update({storageLocationName:'Wrong'}))));
test('terminal package cannot transfer',async()=>{
 await adminDb.doc('hotels/'+hotel+'/packages/'+pkg).update({status:'Collected'});
 await denied(updateDoc(ref(dbFor('admin')),update()));
});
test('transfer cannot overwrite immutable intake fields',async()=>denied(updateDoc(ref(dbFor('associate')),update({recipientName:'Changed'}))));

for (const [label,role,allowed,flags] of [
 ['admin','admin',true,{}],['manager','manager',true,{}],['associate','associate',false,{}],
 ['no_audit','admin',false,{noAudit:true}],['wrong_entity','admin',false,{wrongEntity:true}],
 ['immutable','admin',false,{immutable:true}],['terminal','admin',false,{terminal:true}],
 ['cross_property','admin',false,{crossProperty:true}]
]) test('documented correction '+label,async()=>{
 const db=dbFor(role), id=flags.crossProperty?other:hotel, batch=writeBatch(db);
 if(flags.crossProperty)await adminDb.doc('hotels/'+other+'/packages/'+pkg).set({id:pkg,hotelId:other,status:'Awaiting Pickup',legacyField:true});
 const auditId='correct_'+label;
 batch.update(ref(db,id),{roomNumber:'218',correctionAuditId:auditId,updatedAt:serverTimestamp(),...(flags.immutable?{receivedByUid:'forged'}:{}),...(flags.terminal?{status:'Collected'}:{})});
 if(!flags.noAudit)batch.set(doc(db,'hotels',id,'audit_logs',auditId),{id:auditId,hotelId:id,entityType:'package',entityId:flags.wrongEntity?'other':pkg,action:'corrected',actorUid:role,actorName:role,actorRole:role==='admin'?'hotel_admin':role,actorDepartment:'Front Desk',summary:'Manager/Admin correction on QA package: verified room number',createdAt:serverTimestamp()});
 if(allowed){await batch.commit();const saved=(await adminDb.doc('hotels/'+id+'/packages/'+pkg).get()).data();assert.equal(saved.roomNumber,'218');assert.equal(saved.legacyField,true);assert.equal(saved.correctionAuditId,auditId);assert.equal((await adminDb.doc('hotels/'+id+'/audit_logs/'+auditId).get()).exists,true);}
 else {await denied(batch.commit());assert.equal((await adminDb.doc('hotels/'+id+'/packages/'+pkg).get()).data().roomNumber,undefined);assert.equal((await adminDb.doc('hotels/'+id+'/audit_logs/'+auditId).get()).exists,false);}
});
test('undocumented room correction denied',async()=>denied(updateDoc(ref(dbFor('admin')),{roomNumber:'218',updatedAt:serverTimestamp()})));

for (const [label,role,mode,allowed,omitAudit,omitItem] of [
 ['manager reopen','manager','reopen',true,false,false],
 ['associate reopen','associate','reopen',false,false,false],
 ['reopen without audit','admin','reopen',false,true,false],
 ['manager unlink','manager','unlink',true,false,false],
 ['associate unlink','associate','unlink',false,false,false],
 ['unlink without item','admin','unlink',false,false,true],
 ['unlink without audit','admin','unlink',false,true,false],
]) test('claim lifecycle '+label,async()=>{
 const id='claim_lifecycle', item='item_lifecycle', audit='life_'+label.replaceAll(' ','_');
 const base={id,hotelId:hotel,guestName:'QA Guest',contactInfo:'555-0100',itemDescription:'QA case',approximateDateLost:'2026-12-05',createdByUid:'admin',createdByName:'Admin',createdAt:new Date(),updatedAt:new Date()};
 await adminDb.doc('hotels/'+hotel+'/guest_claims/'+id).set({...base,...(mode==='reopen'?{claimStatus:'Closed',closureReason:'Guest found item',closedByUid:'admin',closedByName:'Admin',closedAt:new Date()}:{claimStatus:'Matched',linkedItemId:item})});
 if(mode==='unlink')await adminDb.doc('hotels/'+hotel+'/lost_found/'+item).set({id:item,hotelId:hotel,status:'Claim Pending',linkedClaimId:id});
 const db=dbFor(role), batch=writeBatch(db);
 batch.update(doc(db,'hotels',hotel,'guest_claims',id),{claimStatus:'Open',linkedItemId:deleteField(),closureReason:deleteField(),closedByUid:deleteField(),closedByName:deleteField(),closedAt:deleteField(),lifecycleAuditId:audit,updatedAt:serverTimestamp()});
 if(mode==='unlink'&&!omitItem)batch.update(doc(db,'hotels',hotel,'lost_found',item),{status:'Unclaimed',linkedClaimId:deleteField(),updatedAt:serverTimestamp()});
 if(!omitAudit)batch.set(doc(db,'hotels',hotel,'audit_logs',audit),{id:audit,hotelId:hotel,entityType:'guest_claim',entityId:id,action:mode==='reopen'?'claim_reopened':'claim_unlinked',actorUid:role,actorName:role,actorRole:role==='admin'?'hotel_admin':role,actorDepartment:'Front Desk',summary:'Documented reason',createdAt:serverTimestamp()});
 if(allowed){await batch.commit();assert.equal((await adminDb.doc('hotels/'+hotel+'/guest_claims/'+id).get()).data().claimStatus,'Open');if(mode==='unlink')assert.equal((await adminDb.doc('hotels/'+hotel+'/lost_found/'+item).get()).data().linkedClaimId,undefined);}
 else await denied(batch.commit());
});

for(const [label,settings,email,allowed] of [
 ['missing settings',null,'new@example.com',false],
 ['closed onboarding',{liveOnboardingEnabled:false,allowedAdminEmails:['new@example.com']},'new@example.com',false],
 ['legacy open settings',{liveOnboardingEnabled:true,requireAdminApprovalForNewHotels:false,allowedAdminEmails:[]},'new@example.com',false],
 ['approved pilot',{liveOnboardingEnabled:true,requireAdminApprovalForNewHotels:true,allowedAdminEmails:['new@example.com']},'new@example.com',true],
]) test('commercial gate '+label,async()=>{
 const uid='new',id='htl_commercial_test',settingsRef=adminDb.doc('platform_settings/onboarding');
 await adminDb.doc('hotels/'+id+'/employees/'+uid).delete();
 await adminDb.doc('hotels/'+id).delete();
 if(settings) await settingsRef.set(settings);else await settingsRef.delete();
 const db=dbFor(uid),batch=writeBatch(db);
 batch.set(doc(db,'hotels',id),{id,name:'QA Hotel',address:'',timezone:'America/New_York',brandColor:'#0A192F',isDemo:false,ownerUid:uid,departments:['Front Desk'],itemCategories:['Other'],defaultRetentionDays:90,categoryRetentionDays:{},signatureRequiredForRelease:true,notificationEmailEnabled:false,aiModel:'gemini-4-hydrogen',aiMonthlyLimit:1000,aiEnabled:true,aiUsageMonthKey:'2026-12',aiUsageCount:0,subscriptionTier:'trial',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
 batch.set(doc(db,'hotels',id,'employees',uid),{uid,hotelId:id,email,displayName:'QA Admin',role:'hotel_admin',department:'Front Desk',status:'active',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
 if(allowed)await batch.commit();else await denied(batch.commit());
});
test('hotel administrator cannot self-upgrade subscription tier',async()=>{
 const id='htl_commercial_test';
 const prior=await adminDb.doc('hotels/'+id).get();
 assert.equal(prior.exists,true);
 await adminDb.doc('hotels/'+id+'/employees/admin').set({uid:'admin',hotelId:id,role:'hotel_admin',status:'active'});
 await denied(updateDoc(doc(dbFor('admin'),'hotels',id),{subscriptionTier:'enterprise',updatedAt:serverTimestamp()}));
});

for(const [label,policy,grant,allowed] of [
 ['rollout disabled',false,null,true],
 ['missing grant',true,null,false],
 ['active pilot',true,{status:'pilot',validUntil:new Date(Date.now()+86400000)},true],
 ['expired trial',true,{status:'trialing',validUntil:new Date(Date.now()-86400000)},false],
 ['cancelled',true,{status:'cancelled',validUntil:new Date(Date.now()+86400000)},false],
 ['grace period',true,{status:'grace',validUntil:new Date(Date.now()+86400000)},true],
])test('billing access '+label,async()=>{
 const config=adminDb.doc('billing_config/access'), access=adminDb.doc('hotels/'+hotel+'/billing/access');
 await config.set({enforced:policy});if(grant)await access.set(grant);else await access.delete();
 try{const db=dbFor('associate');const operation=updateDoc(ref(db),update());if(allowed)await operation;else await denied(operation);}
 finally{await config.delete();await access.delete();}
});
test('client cannot grant own subscription access',async()=>{
 const db=dbFor('admin'),batch=writeBatch(db);
 batch.set(doc(db,'hotels',hotel,'billing','access'),{status:'active',validUntil:new Date(Date.now()+86400000)});
 await denied(batch.commit());
});

test('new verified user can provision isolated professional-tier demo with live onboarding closed',async()=>{
 const uid='demoqa',id='demo_'+uid;
 await adminDb.doc('platform_settings/onboarding').delete();
 await adminDb.doc('hotels/'+id+'/employees/'+uid).delete();
 await adminDb.doc('hotels/'+id).delete();
 const db=dbFor(uid),batch=writeBatch(db);
 batch.set(doc(db,'hotels',id),{id,name:'QA Demo',address:'',timezone:'America/New_York',brandColor:'#0A192F',isDemo:true,ownerUid:uid,departments:['Front Desk'],itemCategories:['Other'],defaultRetentionDays:90,categoryRetentionDays:{},signatureRequiredForRelease:true,notificationEmailEnabled:false,aiModel:'gemini-4-hydrogen',aiMonthlyLimit:1000,aiEnabled:true,aiUsageMonthKey:'2026-12',aiUsageCount:0,subscriptionTier:'professional',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
 batch.set(doc(db,'hotels',id,'employees',uid),{uid,hotelId:id,email:uid+'@example.com',displayName:'QA Demo',role:'hotel_admin',department:'Front Desk',status:'active',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
 await batch.commit();
 assert.equal((await adminDb.doc('hotels/'+id).get()).data().isDemo,true);
});
test('existing live property owner cannot recreate missing membership via bootstrap',async()=>{
 const uid='formerowner',id='htl_existing_owner';
 await adminDb.doc('hotels/'+id).set({id,ownerUid:uid,isDemo:false});
 await adminDb.doc('hotels/'+id+'/employees/'+uid).delete();
 const db=dbFor(uid);await denied(writeBatch(db).set(doc(db,'hotels',id,'employees',uid),{uid,hotelId:id,email:uid+'@example.com',displayName:'Former Owner',role:'hotel_admin',department:'Management',status:'active',createdAt:serverTimestamp(),updatedAt:serverTimestamp()}).commit());
});

test('platform owner email alone cannot change governance or create owner record',async()=>{
 const uid='platformqa',db=dbFor(uid,true,'jumi@teamain.org');
 const owner=adminDb.doc('platform_owners/'+uid);
 await owner.delete();
 const data={uid,email:'jumi@teamain.org',displayName:'QA Owner',role:'platform_owner',status:'active'};
 await denied(writeBatch(db).set(doc(db,'platform_owners',uid),{...data,createdAt:serverTimestamp(),updatedAt:serverTimestamp()}).commit());
 const settings={id:'onboarding',liveOnboardingEnabled:false,requireAdminApprovalForNewHotels:true,allowedAdminEmails:[],subscriptionBillingActive:false,defaultTrialDays:14,updatedByUid:uid,updatedAt:serverTimestamp()};
 await denied(writeBatch(db).set(doc(db,'platform_settings','onboarding'),settings).commit());
 await owner.set(data);
 try{
  await writeBatch(db).set(doc(db,'platform_settings','onboarding'),settings).commit();
  await denied(writeBatch(db).set(doc(db,'platform_owners','otherowner'),{...data,uid:'otherowner',createdAt:serverTimestamp(),updatedAt:serverTimestamp()}).commit());
  await owner.update({status:'deactivated'});
  await denied(writeBatch(db).set(doc(db,'platform_settings','onboarding'),{...settings,liveOnboardingEnabled:true,updatedAt:serverTimestamp()}).commit());
 }finally{await owner.delete();await adminDb.doc('platform_settings/onboarding').delete();}
});
