import assert from 'node:assert/strict';
import { initializeApp as initAdmin, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as getAdminDb, Timestamp } from 'firebase-admin/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, getDoc, serverTimestamp, writeBatch, terminate } from 'firebase/firestore';
import { validateReleaseSignature } from './src/lib/releaseSignature';

const projectId = 'demo-rentrack-release';
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
if (!emulator || !/^(127\.0\.0\.1|localhost):\d+$/.test(emulator)) {
  throw new Error('This test must run against a local Firestore emulator, never a live database.');
}
const [host, port] = emulator.split(':');
const adminApp = initAdmin({ projectId }, 'release-test-admin');
const adminDb = getAdminDb(adminApp);
const signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAuoAAAAASUVORK5CYII=';
assert.equal(validateReleaseSignature(signature), signature);
assert.throws(() => validateReleaseSignature('data:image/png;base64,' + 'A'.repeat(60000)), /too large/);
assert.throws(() => validateReleaseSignature('data:image/png;base64,abc'), /invalid/);
assert.equal(validateReleaseSignature(undefined), undefined);

async function scenario(role: 'associate' | 'manager' | 'hotel_admin', options: {
  allowed: boolean; label: string; employeeStatus?: string; emailVerified?: boolean; crossProperty?: boolean; signature?: boolean; signatureRequired?: boolean; extraField?: boolean; wrongActor?: boolean; auditRoleMismatch?: boolean;
}) {
  const hotelId = 'hotel_' + options.label;
  const memberHotel = options.crossProperty ? 'other_' + options.label : hotelId;
  const uid = 'uid_' + options.label;
  const email = uid + '@example.test';
  const recordId = 'pkg_' + options.label;
  const auditId = 'aud_' + options.label;
  const base = 'hotels/' + hotelId;
  const now = Timestamp.now();
  await adminDb.doc('hotels/' + memberHotel + '/employees/' + uid).set({
    uid, hotelId: memberHotel, email, displayName: 'Test Employee', department: 'Front Desk',
    role, status: options.employeeStatus ?? 'active', createdAt: now, updatedAt: now,
  });
  await adminDb.doc(base).set({ id: hotelId, signatureRequiredForRelease: options.signatureRequired !== false });
  await adminDb.doc(base + '/packages/' + recordId).set({
    id: recordId, hotelId, packageCode: 'PKG-TEST', recipientName: 'Test Guest', recipientType: 'guest',
    carrier: 'Amazon', trackingNumber: 'TBA123', trackingNormalized: 'TBA123',
    packageCount: 1, condition: 'Good', storageLocationId: 'receiving', storageLocationName: 'Receiving',
    status: 'Awaiting Pickup', aiExtracted: false, barcodeDetected: false,
    receivedByUid: 'original_receiver', receivedByName: 'Original Receiver', receivedDepartment: 'Front Desk',
    receivedDateKey: '2026-11-29', createdAt: now, updatedAt: now,
  });

  const client = initializeApp({ projectId, apiKey: 'fake-emulator-key', appId: 'test-app' }, options.label);
  const db = getFirestore(client);
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: {
    sub: uid, email, email_verified: options.emailVerified !== false,
    firebase: { sign_in_provider: 'password', identities: {} },
  } });
  try {
    const packageRef = doc(db, base + '/packages/' + recordId);
    const batch = writeBatch(db);
    batch.update(packageRef, {
      status: 'Collected', releasedByUid: options.wrongActor ? 'someone_else' : uid, releasedByName: 'Test Employee',
      ...(options.extraField ? { recipientName: 'Changed Guest' } : {}),
      releasedToName: 'Test Guest', releaseVerification: 'Photo ID Verified',
      ...(options.signature === false ? {} : { releaseSignatureData: signature }),
      releasedAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, base + '/audit_logs/' + auditId), {
      id: auditId, hotelId, entityType: 'package', entityId: recordId,
      action: 'released', actorUid: uid, actorName: 'Test Employee', actorRole: options.auditRoleMismatch ? 'other_role' : role,
      actorDepartment: 'Front Desk', summary: 'Released PKG-TEST (Photo ID Verified)', createdAt: serverTimestamp(),
    });
    if (options.allowed) {
      await batch.commit();
      const saved = (await getDoc(packageRef)).data();
      assert.equal(saved?.status, 'Collected');
      if (options.signature !== false) assert.equal(saved?.releaseSignatureData, signature);
      assert.equal((await adminDb.doc(base + '/audit_logs/' + auditId).get()).exists, true);
    } else {
      await assert.rejects(batch.commit(), (error: any) => error?.code === 'permission-denied');
      assert.equal((await adminDb.doc(base + '/packages/' + recordId).get()).data()?.status, 'Awaiting Pickup');
      assert.equal((await adminDb.doc(base + '/audit_logs/' + auditId).get()).exists, false);
    }
    console.log('PASS', options.label);
  } finally {
    await terminate(db);
    await deleteApp(client);
  }
}

async function intakeScenario(role: 'associate' | 'manager' | 'hotel_admin', options: {
  label: string; allowed: boolean; unknown?: boolean; crossProperty?: boolean;
  deactivated?: boolean; unverified?: boolean; wrongActor?: boolean; badAudit?: boolean;
  injectedRelease?: boolean; noPhoto?: boolean;
}) {
  const hotelId = 'intake_' + options.label;
  const memberHotel = options.crossProperty ? 'other_' + options.label : hotelId;
  const uid = 'intake_uid_' + options.label;
  const email = uid + '@example.test';
  const id = 'lf_' + options.label;
  const auditId = 'aud_intake_' + options.label;
  const base = 'hotels/' + hotelId;
  const now = Timestamp.now();
  await adminDb.doc(base).set({ id: hotelId, signatureRequiredForRelease: true });
  await adminDb.doc('hotels/' + memberHotel + '/employees/' + uid).set({
    uid, hotelId: memberHotel, email, displayName: 'Test Employee', department: 'Front Desk',
    role, status: options.deactivated ? 'deactivated' : 'active', createdAt: now, updatedAt: now,
  });
  const client = initializeApp({ projectId, apiKey: 'fake-emulator-key', appId: 'test-app' }, 'intake_' + options.label);
  const db = getFirestore(client);
  connectFirestoreEmulator(db, host, Number(port), { mockUserToken: {
    sub: uid, email, email_verified: !options.unverified,
    firebase: { sign_in_provider: 'password', identities: {} },
  } });
  try {
    const ref = doc(db, base + '/lost_found/' + id);
    const batch = writeBatch(db);
    batch.set(ref, {
      id, hotelId, itemCode: 'LF-20261129-TEST', category: 'Eyewear', itemType: 'Sunglasses',
      color: 'Tortoiseshell', distinguishingCharacteristics: 'Dark lenses and metal rivets',
      description: 'A pair of tortoiseshell sunglasses.', keywords: ['sunglasses', 'eyewear', 'glasses'],
      isSensitive: false, foundByName: options.unknown ? 'Unknown' : 'Marie',
      loggedByUid: options.wrongActor ? 'someone_else' : uid, loggedByName: 'Test Employee',
      loggedDepartment: 'Front Desk', dateFound: '2026-11-29',
      locationFound: options.unknown ? 'Unknown' : 'Guest Room 506',
      ...(options.unknown ? {} : { roomNumber: '506' }),
      storageLocationId: 'loc_cabinet', storageLocationName: 'Front Desk Cabinet A',
      condition: 'Good', status: 'Unclaimed',
      mediaRefs: options.noPhoto ? [] : [{ mediaId: 'test-media', accessToken: 'test-token' }],
      retentionDays: 90, retentionDeadline: '2027-02-27',
      ...(options.injectedRelease ? { releasedByUid: uid, releasedAt: serverTimestamp() } : {}),
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, base + '/audit_logs/' + auditId), {
      id: auditId, hotelId, entityType: 'lost_found', entityId: id,
      action: 'created', actorUid: uid, actorName: 'Test Employee',
      actorRole: options.badAudit ? 'invalid_role' : role, actorDepartment: 'Front Desk',
      summary: 'Logged LF-20261129-TEST (Eyewear) stored at Front Desk Cabinet A',
      createdAt: serverTimestamp(),
    });
    if (options.allowed) {
      await batch.commit();
      const saved = (await getDoc(ref)).data();
      assert.equal(saved?.foundByName, options.unknown ? 'Unknown' : 'Marie');
      assert.equal(saved?.locationFound, options.unknown ? 'Unknown' : 'Guest Room 506');
      assert.equal(saved?.loggedByUid, uid);
      assert.equal(saved?.mediaRefs.length, options.noPhoto ? 0 : 1);
      assert.equal((await adminDb.doc(base + '/audit_logs/' + auditId).get()).exists, true);
    } else {
      await assert.rejects(batch.commit(), (error: any) => error?.code === 'permission-denied');
      assert.equal((await adminDb.doc(base + '/lost_found/' + id).get()).exists, false);
      assert.equal((await adminDb.doc(base + '/audit_logs/' + auditId).get()).exists, false);
    }
    console.log('PASS lost-found intake', options.label);
  } finally {
    await terminate(db);
    await deleteApp(client);
  }
}

async function transferScenario(role: 'associate' | 'manager' | 'hotel_admin', options: {
  label: string; allowed: boolean; crossProperty?: boolean; deactivated?: boolean;
  unverified?: boolean; terminal?: boolean; inactiveLocation?: boolean;
  missingLocation?: boolean; wrongName?: boolean; badAudit?: boolean; extraField?: boolean;
}) {
  const hotelId = 'transfer_' + options.label;
  const uid = 'transfer_uid_' + options.label;
  const email = uid + '@example.test';
  const base = 'hotels/' + hotelId;
  const memberHotel = options.crossProperty ? 'other_' + options.label : hotelId;
  const now = Timestamp.now();
  await adminDb.doc(base).set({id: hotelId, signatureRequiredForRelease: true});
  await adminDb.doc('hotels/' + memberHotel + '/employees/' + uid).set({
    uid, hotelId: memberHotel, email, displayName: 'Test Employee', department: 'Front Desk',
    role, status: options.deactivated ? 'deactivated' : 'active', createdAt: now, updatedAt: now,
  });
  const location = {id:'loc_housekeeping', hotelId, name:'Housekeeping Lost & Found Room', code:'LOC-HK-LF', zone:'Housekeeping', isRestricted:false, active:!options.inactiveLocation, qrPayload:'test', createdAt:now, updatedAt:now};
  if (!options.missingLocation) await adminDb.doc(base + '/storage_locations/loc_housekeeping').set(location);
  const original = {
    id:'lf_test', hotelId, itemCode:'LF-TEST', category:'Eyewear', itemType:'Sunglasses',
    description:'Tortoiseshell sunglasses', color:'Brown', brand:'', distinguishingCharacteristics:'Dark lenses',
    keywords:['glasses'], isSensitive:false, foundByName:'Marie', loggedByUid:'original_logger',
    loggedByName:'Original Logger', loggedDepartment:'Front Desk', dateFound:'2026-11-29',
    locationFound:'Guest Room 506', roomNumber:'506', storageLocationId:'loc_cabinet',
    storageLocationName:'Front Desk Cabinet A', status:options.terminal ? 'Claimed' : 'Unclaimed',
    mediaRefs:[{mediaId:'legacy-photo',accessToken:'legacy-token'}], retentionDays:90,
    retentionDeadline:'2027-02-27', createdAt:now, updatedAt:now,
  };
  await adminDb.doc(base + '/lost_found/lf_test').set(original);
  const client = initializeApp({projectId,apiKey:'fake-emulator-key',appId:'test-app'},'transfer_' + options.label);
  const db = getFirestore(client);
  connectFirestoreEmulator(db,host,Number(port),{mockUserToken:{
    sub:uid,email,email_verified:!options.unverified,firebase:{sign_in_provider:'password',identities:{}},
  }});
  try {
    const ref = doc(db,base + '/lost_found/lf_test');
    const batch = writeBatch(db);
    batch.update(ref,{
      storageLocationId:location.id, storageLocationName:options.wrongName ? 'Forged Location' : location.name,
      status:'Transferred', notes:'Moved to housekeeping', updatedAt:serverTimestamp(),
      ...(options.extraField ? {description:'Altered item'} : {}),
    });
    batch.set(doc(db,base + '/audit_logs/aud_transfer'),{
      id:'aud_transfer',hotelId,entityType:'lost_found',entityId:'lf_test',action:'transferred',
      actorUid:uid,actorName:'Test Employee',actorRole:options.badAudit ? 'invalid_role' : role,
      actorDepartment:'Front Desk',summary:'Moved LF-TEST to housekeeping',createdAt:serverTimestamp(),
    });
    if (options.allowed) {
      await batch.commit();
      const saved = (await getDoc(ref)).data();
      assert.equal(saved?.status,'Transferred');
      assert.equal(saved?.storageLocationId,location.id);
      assert.equal(saved?.storageLocationName,location.name);
      assert.equal(saved?.loggedByUid,'original_logger');
      assert.deepEqual(saved?.mediaRefs,original.mediaRefs);
      assert.equal(saved?.description,original.description);
      assert.equal((await adminDb.doc(base + '/audit_logs/aud_transfer').get()).exists,true);
    } else {
      await assert.rejects(batch.commit(),(error:any)=>error?.code==='permission-denied');
      const saved = (await adminDb.doc(base + '/lost_found/lf_test').get()).data();
      assert.equal(saved?.status,original.status);
      assert.equal(saved?.storageLocationId,original.storageLocationId);
      assert.equal((await adminDb.doc(base + '/audit_logs/aud_transfer').get()).exists,false);
    }
    console.log('PASS lost-found transfer',options.label);
  } finally {
    await terminate(db);
    await deleteApp(client);
  }
}

async function attachmentScenario(role: 'associate' | 'manager' | 'hotel_admin', options: {
  label: string; allowed: boolean; crossProperty?: boolean; deactivated?: boolean;
  unverified?: boolean; terminal?: boolean; inactiveLocation?: boolean;
  missingLocation?: boolean; wrongName?: boolean; badAudit?: boolean; extraField?: boolean;
  sensitive?: boolean; missingAudit?: boolean; replaceOld?: boolean; full?: boolean; noPhoto?: boolean; badToken?: boolean;
}) {
  const hotelId = 'attach_' + options.label;
  const uid = 'attach_uid_' + options.label;
  const email = uid + '@example.test';
  const base = 'hotels/' + hotelId;
  const memberHotel = options.crossProperty ? 'other_' + options.label : hotelId;
  const now = Timestamp.now();
  await adminDb.doc(base).set({id: hotelId, signatureRequiredForRelease: true});
  await adminDb.doc('hotels/' + memberHotel + '/employees/' + uid).set({
    uid, hotelId: memberHotel, email, displayName: 'Test Employee', department: 'Front Desk',
    role, status: options.deactivated ? 'deactivated' : 'active', createdAt: now, updatedAt: now,
  });
  const location = {id:'loc_housekeeping', hotelId, name:'Housekeeping Lost & Found Room', code:'LOC-HK-LF', zone:'Housekeeping', isRestricted:false, active:!options.inactiveLocation, qrPayload:'test', createdAt:now, updatedAt:now};
  if (!options.missingLocation) await adminDb.doc(base + '/storage_locations/loc_housekeeping').set(location);
  const original = {
    id:'lf_test', hotelId, itemCode:'LF-TEST', category:'Eyewear', itemType:'Sunglasses',
    description:'Tortoiseshell sunglasses', color:'Brown', brand:'', distinguishingCharacteristics:'Dark lenses',
    keywords:['glasses'], isSensitive:!!options.sensitive, foundByName:'Marie', loggedByUid:'original_logger',
    loggedByName:'Original Logger', loggedDepartment:'Front Desk', dateFound:'2026-11-29',
    locationFound:'Guest Room 506', roomNumber:'506', storageLocationId:'loc_cabinet',
    storageLocationName:'Front Desk Cabinet A', status:options.terminal ? 'Claimed' : 'Unclaimed',
    mediaRefs:options.noPhoto ? [] : Array.from({length:options.full ? 5 : 1},(_,n)=>({mediaId:'legacy-photo-'+n,accessToken:'legacy-token'})), retentionDays:90,
    retentionDeadline:'2027-02-27', createdAt:now, updatedAt:now,
  };
  await adminDb.doc(base + '/lost_found/lf_test').set(original);
  const client = initializeApp({projectId,apiKey:'fake-emulator-key',appId:'test-app'},'attach_' + options.label);
  const db = getFirestore(client);
  connectFirestoreEmulator(db,host,Number(port),{mockUserToken:{
    sub:uid,email,email_verified:!options.unverified,firebase:{sign_in_provider:'password',identities:{}},
  }});
  try {
    const ref = doc(db,base + '/lost_found/lf_test');
    const batch = writeBatch(db);
    const photo = {mediaId:'new_photo',accessToken:options.badToken ? 'invalid' : 'a'.repeat(48)};
    const next = [photo,...(options.replaceOld ? [] : original.mediaRefs)];
    batch.update(ref,{mediaRefs:next,updatedAt:serverTimestamp(),...(options.extraField ? {description:'Altered item'} : {})});
    if (!options.missingAudit) batch.set(doc(db,base + '/audit_logs/photo_new_photo'),{
      id:'photo_new_photo',hotelId,entityType:'lost_found',entityId:'lf_test',action:'photo_attached',
      actorUid:uid,actorName:'Test Employee',actorRole:options.badAudit ? 'invalid_role' : role,
      actorDepartment:'Front Desk',summary:'Attached photo to LF-TEST',createdAt:serverTimestamp(),
    });
    if (options.allowed) {
      await batch.commit();
      const saved = (await getDoc(ref)).data();
      assert.equal(saved?.status,original.status);
      assert.equal(saved?.storageLocationId,original.storageLocationId);
      assert.equal(saved?.storageLocationName,original.storageLocationName);
      assert.equal(saved?.loggedByUid,'original_logger');
      assert.deepEqual(saved?.mediaRefs,next);
      assert.equal(saved?.description,original.description);
      assert.equal((await adminDb.doc(base + '/audit_logs/photo_new_photo').get()).exists,true);
    } else {
      await assert.rejects(batch.commit(),(error:any)=>error?.code==='permission-denied');
      const saved = (await adminDb.doc(base + '/lost_found/lf_test').get()).data();
      assert.equal(saved?.status,original.status);
      assert.equal(saved?.storageLocationId,original.storageLocationId);
      assert.deepEqual(saved?.mediaRefs,original.mediaRefs);
      assert.equal((await adminDb.doc(base + '/audit_logs/photo_new_photo').get()).exists,false);
    }
    console.log('PASS lost-found photo attachment',options.label);
  } finally {
    await terminate(db);
    await deleteApp(client);
  }
}

try {
  for (const role of ['associate', 'manager', 'hotel_admin'] as const) {
    await scenario(role, { allowed: true, label: role });
  }
  await scenario('associate', { allowed: false, label: 'deactivated', employeeStatus: 'deactivated' });
  await scenario('associate', { allowed: false, label: 'unverified', emailVerified: false });
  await scenario('hotel_admin', { allowed: false, label: 'cross_property', crossProperty: true });
  await scenario('associate', { allowed: false, label: 'missing_required_signature', signature: false });
  await scenario('hotel_admin', { allowed: false, label: 'admin_missing_signature', signature: false });
  await scenario('associate', { allowed: true, label: 'optional_signature', signature: false, signatureRequired: false });
  await scenario('hotel_admin', { allowed: false, label: 'unrelated_field_change', extraField: true });
  await scenario('associate', { allowed: false, label: 'wrong_actor', wrongActor: true });
  await scenario('associate', { allowed: false, label: 'audit_batch_rejected', auditRoleMismatch: true });
  for (const role of ['associate', 'manager', 'hotel_admin'] as const) {
    await intakeScenario(role, { label: role, allowed: true });
  }
  await intakeScenario('associate', { label: 'unknown', allowed: true, unknown: true });
  await intakeScenario('associate', { label: 'manual_no_photo', allowed: true, noPhoto: true });
  await intakeScenario('associate', { label: 'cross_property', allowed: false, crossProperty: true });
  await intakeScenario('associate', { label: 'deactivated', allowed: false, deactivated: true });
  await intakeScenario('associate', { label: 'unverified', allowed: false, unverified: true });
  await intakeScenario('associate', { label: 'wrong_actor', allowed: false, wrongActor: true });
  await intakeScenario('hotel_admin', { label: 'preloaded_release', allowed: false, injectedRelease: true });
  await intakeScenario('associate', { label: 'invalid_audit', allowed: false, badAudit: true });
  for (const role of ['associate','manager','hotel_admin'] as const) {
    await transferScenario(role,{label:role,allowed:true});
  }
  await transferScenario('hotel_admin',{label:'cross_property',allowed:false,crossProperty:true});
  await transferScenario('associate',{label:'deactivated',allowed:false,deactivated:true});
  await transferScenario('associate',{label:'unverified',allowed:false,unverified:true});
  await transferScenario('hotel_admin',{label:'terminal',allowed:false,terminal:true});
  await transferScenario('hotel_admin',{label:'inactive_location',allowed:false,inactiveLocation:true});
  await transferScenario('hotel_admin',{label:'missing_location',allowed:false,missingLocation:true});
  await transferScenario('hotel_admin',{label:'wrong_name',allowed:false,wrongName:true});
  await transferScenario('associate',{label:'audit_rejected',allowed:false,badAudit:true});
  await transferScenario('associate',{label:'extra_field',allowed:false,extraField:true});
  for (const role of ['associate','manager','hotel_admin'] as const) {
    await attachmentScenario(role,{label:role,allowed:true});
  }
  await attachmentScenario('associate',{label:'no_photo',allowed:true,noPhoto:true});
  await attachmentScenario('manager',{label:'sensitive_manager',allowed:true,sensitive:true});
  await attachmentScenario('associate',{label:'sensitive_associate',allowed:false,sensitive:true});
  await attachmentScenario('hotel_admin',{label:'cross_property',allowed:false,crossProperty:true});
  await attachmentScenario('associate',{label:'deactivated',allowed:false,deactivated:true});
  await attachmentScenario('associate',{label:'unverified',allowed:false,unverified:true});
  await attachmentScenario('hotel_admin',{label:'terminal',allowed:false,terminal:true});
  await attachmentScenario('hotel_admin',{label:'missing_audit',allowed:false,missingAudit:true});
  await attachmentScenario('associate',{label:'bad_audit',allowed:false,badAudit:true});
  await attachmentScenario('hotel_admin',{label:'replace_old',allowed:false,replaceOld:true});
  await attachmentScenario('hotel_admin',{label:'full',allowed:false,full:true});
  await attachmentScenario('hotel_admin',{label:'bad_token',allowed:false,badToken:true});
  await attachmentScenario('hotel_admin',{label:'extra_field',allowed:false,extraField:true});
} finally {
  await deleteAdmin(adminApp);
}
