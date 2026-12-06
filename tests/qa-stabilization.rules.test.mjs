import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as getAdminDb, Timestamp } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, writeBatch, serverTimestamp, terminate } from 'firebase/firestore';
const projectId='demo-rentrack-regression';
const emulator=process.env.FIRESTORE_EMULATOR_HOST;
if (!emulator || !/^(127\.0\.0\.1|localhost):\d+$/.test(emulator)) throw new Error('Local emulator required');
const [host,port]=emulator.split(':');
const admin=initAdmin({projectId},'qa-stabilization-admin');
const adb=getAdminDb(admin);
after(()=>deleteAdmin(admin));
const roles=['hotel_admin','manager','associate'];
async function scenario(label, role, allowed, operation, flags={}) {
 const hotelId='qa_'+label, uid='uid_'+label, base='hotels/'+hotelId, now=Timestamp.now();
 await adb.doc(base).set({id:hotelId,isDemo:false,signatureRequiredForRelease:true});
 const memberBase=flags.crossProperty?'hotels/qa_other_'+label:base;
 await adb.doc(memberBase+'/employees/'+uid).set({uid,hotelId:flags.crossProperty?'qa_other_'+label:hotelId,role,status:flags.inactive?'deactivated':'active'});
 await adb.doc(base+'/storage_locations/loc').set({id:'loc',hotelId,name:'Cabinet',active:true});
 const claim={id:'claim',hotelId,guestName:'QA Guest',contactInfo:'qa@example.test',itemDescription:'QA sunglasses',approximateDateLost:'2026-12-05',claimStatus:flags.closed?'Closed':'Open',createdByUid:uid,createdByName:'QA Staff',createdAt:now,updatedAt:now};
 const item={id:'item',hotelId,status:flags.terminal?'Claimed':'Unclaimed',isSensitive:!!flags.sensitive,legacyField:true};
 await adb.doc(base+'/guest_claims/claim').set(claim);
 await adb.doc(base+'/lost_found/item').set(item);
 const app=initializeApp({projectId,apiKey:'fake-emulator-key',appId:'test-app'},label);
 const db=getFirestore(app);
 connectFirestoreEmulator(db,host,Number(port),{mockUserToken:{sub:uid,email:uid+'@example.test',email_verified:!flags.unverified,firebase:{sign_in_provider:'password',identities:{}}}});
 const batch=writeBatch(db), ref=p=>doc(db,base+'/'+p), ts=serverTimestamp;
 let entityType='guest_claim',entityId='claim',action='claim_linked';
 if(operation==='intake'){
  entityType='package';entityId='pkg';action='created';
  batch.set(ref('packages/pkg'),{id:'pkg',hotelId,packageCode:'PKG-QA',recipientName:'QA Guest',recipientType:'unknown',carrier:'UPS',packageCount:1,condition:'Good',storageLocationId:'loc',storageLocationName:'Cabinet',status:'Awaiting Pickup',aiExtracted:!!flags.photo,barcodeDetected:false,receivedByUid:uid,receivedByName:'QA Staff',receivedDepartment:'Front Desk',receivedDateKey:'2026-12-05',createdAt:ts(),updatedAt:ts(),...(flags.photo?{mediaId:'qa_media',mediaAccessToken:'a'.repeat(48)}:{}),...(flags.invalid?{recipientType:'invalid'}:{})});
 } else if(operation==='link'){
  if(!flags.itemOnly)batch.update(ref('guest_claims/claim'),{linkedItemId:'item',claimStatus:'Matched',updatedAt:ts()});
  if(!flags.claimOnly)batch.update(ref('lost_found/item'),{linkedClaimId:'claim',status:'Claim Pending',updatedAt:ts()});
 } else if(operation==='close'){
  action='claim_closed';batch.update(ref('guest_claims/claim'),{claimStatus:'Closed',closureReason:flags.invalid?'':'Item not found',closedByUid:uid,closedByName:'QA Staff',closedAt:ts(),updatedAt:ts()});
 } else if(operation==='donate'){
  entityType='lost_found';entityId='item';action='disposition_approved';
  batch.update(ref('lost_found/item'),{status:'Donated',dispositionApprovedByUid:uid,dispositionApprovedByName:'QA Staff',dispositionApprovedAt:ts(),dispositionMethod:'Charity',dispositionReason:'Retention expired',updatedAt:ts()});
 }
 batch.set(ref('audit_logs/audit'),{id:'audit',hotelId,entityType,entityId,action,actorUid:uid,actorName:'QA Staff',actorRole:flags.badAudit?'invalid':role,actorDepartment:'Front Desk',summary:'QA regression',createdAt:ts()});
 try {
  if(allowed){
   await batch.commit();
   assert.equal((await adb.doc(base+'/audit_logs/audit').get()).exists,true);
   if(operation==='intake'){const p=(await adb.doc(base+'/packages/pkg').get()).data();assert.equal(p.recipientName,'QA Guest');if(flags.photo)assert.equal(p.mediaId,'qa_media');}
   if(operation==='link'){assert.equal((await adb.doc(base+'/guest_claims/claim').get()).data().linkedItemId,'item');assert.equal((await adb.doc(base+'/lost_found/item').get()).data().linkedClaimId,'claim');}
   if(operation==='close')assert.equal((await adb.doc(base+'/guest_claims/claim').get()).data().claimStatus,'Closed');
   if(operation==='donate')assert.equal((await adb.doc(base+'/lost_found/item').get()).data().status,'Donated');
  }else{
   await assert.rejects(batch.commit(),e=>e?.code==='permission-denied');
   assert.equal((await adb.doc(base+'/audit_logs/audit').get()).exists,false);
   assert.equal((await adb.doc(base+'/packages/pkg').get()).exists,false);
   assert.deepEqual((await adb.doc(base+'/guest_claims/claim').get()).data(),claim);
   assert.deepEqual((await adb.doc(base+'/lost_found/item').get()).data(),item);
  }
 }finally{await terminate(db);await deleteApp(app);}
}
for(const role of roles){
 for(const operation of ['intake','link','close','donate'])test(role+' '+operation,()=>scenario(role+'_'+operation,role,true,operation));
 test(role+' photo intake',()=>scenario(role+'_photo',role,true,'intake',{photo:true}));
}
for(const [label,operation,flags] of [
 ['invalid_intake','intake',{invalid:true}],['intake_bad_audit','intake',{badAudit:true}],
 ['intake_cross_property','intake',{crossProperty:true}],['claim_only','link',{claimOnly:true}],
 ['item_only','link',{itemOnly:true}],['link_closed','link',{closed:true}],
 ['link_terminal','link',{terminal:true}],['link_cross_property','link',{crossProperty:true}],
 ['close_blank_reason','close',{invalid:true}],['close_inactive','close',{inactive:true}],
 ['donate_terminal','donate',{terminal:true}],['donate_unverified','donate',{unverified:true}],
 ['sensitive_associate','donate',{sensitive:true}]
])test(label,()=>scenario(label,'associate',false,operation,flags));
test('sensitive manager donation',()=>scenario('sensitive_manager','manager',true,'donate',{sensitive:true}));
