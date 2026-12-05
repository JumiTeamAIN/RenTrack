import assert from 'node:assert/strict';
import { before, after, beforeEach, test } from 'node:test';
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as getAdminDb } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, updateDoc, serverTimestamp, writeBatch, terminate } from 'firebase/firestore';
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
const dbFor=(uid,verified=true)=>{
 const app=initializeApp({projectId,apiKey:'fake-emulator-key',appId:'test-app'},'client-'+clients.length);
 const db=getFirestore(app);connectFirestoreEmulator(db,host,Number(port),{mockUserToken:{sub:uid,email:uid+'@example.com',email_verified:verified,firebase:{sign_in_provider:'password',identities:{}}}});clients.push([app,db]);return db;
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
