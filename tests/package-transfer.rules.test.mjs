import { readFileSync } from 'node:fs';
import { before, after, beforeEach, test } from 'node:test';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
let env;
const hotel='hotel_test', other='hotel_other', pkg='pkg_test', loc='loc_test';
const ref=(db,id=hotel)=>doc(db,'hotels',id,'packages',pkg);
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-rentrack-regression',firestore:{rules:readFileSync('firestore.rules','utf8')}})});
after(async()=>{await env?.cleanup()});
beforeEach(async()=>{
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();
  for(const [uid,role,status] of [['admin','hotel_admin','active'],['manager','manager','active'],['associate','associate','active'],['inactive','associate','deactivated']]){
   await setDoc(doc(db,'hotels',hotel,'employees',uid),{uid,hotelId:hotel,role,status});
  }
  for(const [id,active] of [[loc,true],['loc_inactive',false]]) await setDoc(doc(db,'hotels',hotel,'storage_locations',id),{id,hotelId:hotel,name:'Storage Room',active});
  await setDoc(ref(db),{id:pkg,hotelId:hotel,status:'Awaiting Pickup',storageLocationId:'old',storageLocationName:'Old',legacyField:true});
  await setDoc(ref(db,other),{id:pkg,hotelId:other,status:'Awaiting Pickup'});
 });
});
const dbFor=(uid,verified=true)=>env.authenticatedContext(uid,{email:uid+'@example.com',email_verified:verified}).firestore();
const update=(overrides={})=>({storageLocationId:loc,storageLocationName:'Storage Room',status:'Awaiting Pickup',notes:'test',updatedAt:serverTimestamp(),...overrides});
for(const role of ['admin','manager','associate']) test(role+' can transfer legacy package with audit',async()=>{
 const db=dbFor(role), batch=writeBatch(db);
 batch.update(ref(db),update());
 batch.set(doc(db,'hotels',hotel,'audit_logs','audit_test'),{id:'audit_test',hotelId:hotel,entityType:'package',entityId:pkg,action:'transferred',actorUid:role,actorName:role,actorRole:role==='admin'?'hotel_admin':role,actorDepartment:'Front Desk',summary:'Transfer test',createdAt:serverTimestamp()});
 await assertSucceeds(batch.commit());
});
test('inactive employee denied',async()=>assertFails(updateDoc(ref(dbFor('inactive')),update())));
test('unverified employee denied',async()=>assertFails(updateDoc(ref(dbFor('admin',false)),update())));
test('cross-property denied',async()=>assertFails(updateDoc(ref(dbFor('admin'),other),update())));
test('inactive destination denied',async()=>assertFails(updateDoc(ref(dbFor('admin')),update({storageLocationId:'loc_inactive'}))));
test('wrong destination name denied',async()=>assertFails(updateDoc(ref(dbFor('associate')),update({storageLocationName:'Wrong'}))));
test('terminal package cannot transfer',async()=>{
 await env.withSecurityRulesDisabled(c=>updateDoc(ref(c.firestore()),{status:'Collected'}));
 await assertFails(updateDoc(ref(dbFor('admin')),update()));
});
test('transfer cannot overwrite immutable intake fields',async()=>assertFails(updateDoc(ref(dbFor('associate')),update({recipientName:'Changed'}))));
