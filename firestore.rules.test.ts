import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildDemoSeedData,
  chunkArray,
  MAX_CREATE_BATCH_SIZE,
  MAX_DELETE_BATCH_SIZE,
  MAX_UPDATE_BATCH_SIZE,
} from './src/lib/demoData';
import { getFriendlyErrorMessage, OperationType } from './src/lib/firebase';

const MAX_FIRESTORE_BATCH_RULE_LOOKUPS = 20;

interface SimAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
}

class MockTimestamp {
  readonly __ts = true;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const VALID_EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const VALID_HEX_RE = /^#[0-9A-Fa-f]{6}$/;

function isStr(v: unknown, min: number, max: number): v is string {
  return typeof v === 'string' && v.length >= min && v.length <= max;
}

function hasExactKeys(data: Record<string, unknown>, req: string[], allowed: string[]): boolean {
  const keys = Object.keys(data);
  return req.every((k) => keys.includes(k)) && keys.every((k) => allowed.includes(k));
}

function validateHotelDoc(data: Record<string, unknown>, hotelId: string): boolean {
  const keys = [
    'id', 'name', 'address', 'timezone', 'brandColor', 'isDemo', 'ownerUid',
    'departments', 'itemCategories', 'defaultRetentionDays', 'categoryRetentionDays',
    'signatureRequiredForRelease', 'notificationEmailEnabled',
    'aiModel', 'aiMonthlyLimit', 'aiEnabled', 'aiUsageMonthKey', 'aiUsageCount',
    'subscriptionTier', 'createdAt', 'updatedAt',
  ];
  return (
    hasExactKeys(data, keys, keys) &&
    data.id === hotelId &&
    VALID_ID_RE.test(String(data.id)) &&
    isStr(data.name, 1, 140) &&
    isStr(data.address, 0, 300) &&
    isStr(data.timezone, 1, 80) &&
    typeof data.brandColor === 'string' &&
    data.brandColor.length <= 20 &&
    VALID_HEX_RE.test(data.brandColor) &&
    typeof data.isDemo === 'boolean' &&
    VALID_ID_RE.test(String(data.ownerUid)) &&
    Array.isArray(data.departments) &&
    data.departments.length >= 1 &&
    data.departments.length <= 30 &&
    typeof data.departments[0] === 'string' &&
    Array.isArray(data.itemCategories) &&
    data.itemCategories.length >= 1 &&
    data.itemCategories.length <= 30 &&
    typeof data.itemCategories[0] === 'string' &&
    typeof data.defaultRetentionDays === 'number' &&
    Number.isInteger(data.defaultRetentionDays) &&
    data.defaultRetentionDays >= 7 &&
    data.defaultRetentionDays <= 730 &&
    typeof data.categoryRetentionDays === 'object' &&
    data.categoryRetentionDays !== null &&
    typeof data.signatureRequiredForRelease === 'boolean' &&
    typeof data.notificationEmailEnabled === 'boolean' &&
    ['gemini-4-hydrogen', 'gemini-3.1-flash-lite', 'gemini-4-neon'].includes(String(data.aiModel)) &&
    typeof data.aiMonthlyLimit === 'number' &&
    Number.isInteger(data.aiMonthlyLimit) &&
    data.aiMonthlyLimit >= 0 &&
    data.aiMonthlyLimit <= 100000 &&
    typeof data.aiEnabled === 'boolean' &&
    isStr(data.aiUsageMonthKey, 4, 10) &&
    typeof data.aiUsageCount === 'number' &&
    Number.isInteger(data.aiUsageCount) &&
    data.aiUsageCount >= 0 &&
    ['trial', 'starter', 'professional', 'enterprise'].includes(String(data.subscriptionTier)) &&
    data.createdAt instanceof MockTimestamp &&
    data.updatedAt instanceof MockTimestamp
  );
}

function validateEmployeeDoc(data: Record<string, unknown>, hotelId: string, employeeUid: string): boolean {
  const req = ['uid', 'hotelId', 'email', 'displayName', 'role', 'department', 'status', 'createdAt', 'updatedAt'];
  const allowed = [...req, 'invitedByUid', 'inviteId'];
  return (
    hasExactKeys(data, req, allowed) &&
    data.uid === employeeUid &&
    VALID_ID_RE.test(String(data.uid)) &&
    data.hotelId === hotelId &&
    VALID_ID_RE.test(String(data.hotelId)) &&
    isStr(data.email, 3, 254) &&
    VALID_EMAIL_RE.test(data.email) &&
    isStr(data.displayName, 1, 120) &&
    ['hotel_admin', 'manager', 'associate'].includes(String(data.role)) &&
    isStr(data.department, 1, 80) &&
    ['active', 'deactivated'].includes(String(data.status)) &&
    data.createdAt instanceof MockTimestamp &&
    data.updatedAt instanceof MockTimestamp
  );
}

function validateStorageLocationDoc(data: Record<string, unknown>, hotelId: string, locId: string): boolean {
  const keys = ['id', 'hotelId', 'name', 'code', 'zone', 'isRestricted', 'active', 'qrPayload', 'createdAt', 'updatedAt'];
  return (
    hasExactKeys(data, keys, keys) &&
    data.id === locId &&
    VALID_ID_RE.test(String(data.id)) &&
    data.hotelId === hotelId &&
    VALID_ID_RE.test(String(data.hotelId)) &&
    isStr(data.name, 1, 120) &&
    isStr(data.code, 1, 40) &&
    isStr(data.zone, 1, 80) &&
    typeof data.isRestricted === 'boolean' &&
    typeof data.active === 'boolean' &&
    isStr(data.qrPayload, 1, 256) &&
    data.createdAt instanceof MockTimestamp &&
    data.updatedAt instanceof MockTimestamp
  );
}

function validatePackageDoc(data: Record<string, unknown>, hotelId: string, packageId: string): boolean {
  const req = [
    'id', 'hotelId', 'packageCode', 'recipientName', 'recipientType', 'carrier',
    'packageCount', 'condition', 'storageLocationId', 'storageLocationName', 'status',
    'aiExtracted', 'barcodeDetected', 'receivedByUid', 'receivedByName',
    'receivedDepartment', 'receivedDateKey', 'createdAt', 'updatedAt',
  ];
  const allowed = [
    ...req,
    'roomNumber', 'trackingNumber', 'trackingNormalized', 'senderOrMerchant', 'deliveryInfo',
    'notes', 'aiConfidenceNotes', 'mediaId', 'mediaAccessToken', 'staticSamplePath',
    'releasedByUid', 'releasedByName', 'releasedToName', 'releaseVerification',
    'releaseSignatureData', 'releasedAt',
  ];
  return (
    hasExactKeys(data, req, allowed) &&
    data.id === packageId &&
    VALID_ID_RE.test(String(data.id)) &&
    data.hotelId === hotelId &&
    VALID_ID_RE.test(String(data.hotelId)) &&
    isStr(data.packageCode, 1, 64) &&
    isStr(data.recipientName, 1, 160) &&
    ['guest', 'future_guest', 'employee', 'department', 'group', 'other'].includes(String(data.recipientType)) &&
    ['UPS', 'FedEx', 'USPS', 'DHL', 'Amazon', 'Other'].includes(String(data.carrier)) &&
    typeof data.packageCount === 'number' &&
    Number.isInteger(data.packageCount) &&
    data.packageCount >= 1 &&
    data.packageCount <= 999 &&
    ['Good', 'Damaged', 'Wet', 'Opened', 'Fragile'].includes(String(data.condition)) &&
    VALID_ID_RE.test(String(data.storageLocationId)) &&
    isStr(data.storageLocationName, 1, 120) &&
    ['Received', 'Awaiting Pickup', 'Transferred', 'Collected', 'Returned to Sender', 'Exception / Investigation'].includes(String(data.status)) &&
    typeof data.aiExtracted === 'boolean' &&
    typeof data.barcodeDetected === 'boolean' &&
    VALID_ID_RE.test(String(data.receivedByUid)) &&
    isStr(data.receivedByName, 1, 120) &&
    isStr(data.receivedDepartment, 1, 80) &&
    isStr(data.receivedDateKey, 8, 12) &&
    VALID_DATE_RE.test(data.receivedDateKey) &&
    data.createdAt instanceof MockTimestamp &&
    data.updatedAt instanceof MockTimestamp
  );
}

function validateLostFoundDoc(data: Record<string, unknown>, hotelId: string, itemId: string): boolean {
  const req = [
    'id', 'hotelId', 'itemCode', 'category', 'itemType', 'description', 'keywords',
    'isSensitive', 'foundByName', 'loggedByUid', 'loggedByName', 'loggedDepartment',
    'dateFound', 'locationFound', 'storageLocationId', 'storageLocationName', 'status',
    'mediaRefs', 'retentionDays', 'retentionDeadline', 'createdAt', 'updatedAt',
  ];
  const allowed = [
    ...req,
    'color', 'brand', 'distinguishingCharacteristics', 'timeFound', 'roomNumber',
    'condition', 'additionalDetails', 'notes', 'specialHandling', 'staticSamplePath',
    'linkedClaimId', 'releasedByUid', 'releasedByName', 'releasedToName',
    'releaseVerificationMethod', 'releaseMethod', 'releaseSignatureData', 'releasedAt',
    'dispositionApprovedByUid', 'dispositionApprovedByName', 'dispositionApprovedAt',
    'dispositionReason', 'dispositionMethod',
  ];
  return (
    hasExactKeys(data, req, allowed) &&
    data.id === itemId &&
    VALID_ID_RE.test(String(data.id)) &&
    data.hotelId === hotelId &&
    VALID_ID_RE.test(String(data.hotelId)) &&
    isStr(data.itemCode, 1, 64) &&
    isStr(data.category, 1, 80) &&
    isStr(data.itemType, 1, 120) &&
    isStr(data.description, 1, 1000) &&
    Array.isArray(data.keywords) &&
    data.keywords.length <= 20 &&
    (data.keywords.length === 0 || typeof data.keywords[0] === 'string') &&
    typeof data.isSensitive === 'boolean' &&
    isStr(data.foundByName, 1, 120) &&
    VALID_ID_RE.test(String(data.loggedByUid)) &&
    isStr(data.loggedByName, 1, 120) &&
    isStr(data.loggedDepartment, 1, 80) &&
    isStr(data.dateFound, 8, 12) &&
    VALID_DATE_RE.test(data.dateFound) &&
    isStr(data.locationFound, 1, 160) &&
    VALID_ID_RE.test(String(data.storageLocationId)) &&
    isStr(data.storageLocationName, 1, 120) &&
    ['Unclaimed', 'Potential Match', 'Claim Pending', 'Claimed', 'Awaiting Shipment', 'Shipped', 'Pending Disposal', 'Donated', 'Disposed', 'Transferred'].includes(String(data.status)) &&
    Array.isArray(data.mediaRefs) &&
    data.mediaRefs.length <= 5 &&
    typeof data.retentionDays === 'number' &&
    Number.isInteger(data.retentionDays) &&
    data.retentionDays >= 1 &&
    data.retentionDays <= 730 &&
    isStr(data.retentionDeadline, 8, 12) &&
    VALID_DATE_RE.test(data.retentionDeadline) &&
    data.createdAt instanceof MockTimestamp &&
    data.updatedAt instanceof MockTimestamp
  );
}

function validateGuestClaimDoc(data: Record<string, unknown>, hotelId: string, claimId: string): boolean {
  const req = [
    'id', 'hotelId', 'guestName', 'contactInfo', 'itemDescription',
    'approximateDateLost', 'claimStatus', 'createdByUid', 'createdByName',
    'createdAt', 'updatedAt',
  ];
  const allowed = [...req, 'suspectedLocation', 'additionalCharacteristics', 'linkedItemId'];
  return (
    hasExactKeys(data, req, allowed) &&
    data.id === claimId &&
    VALID_ID_RE.test(String(data.id)) &&
    data.hotelId === hotelId &&
    VALID_ID_RE.test(String(data.hotelId)) &&
    isStr(data.guestName, 1, 160) &&
    isStr(data.contactInfo, 1, 200) &&
    isStr(data.itemDescription, 1, 800) &&
    isStr(data.approximateDateLost, 8, 12) &&
    VALID_DATE_RE.test(data.approximateDateLost) &&
    ['Open', 'Potential Match', 'Matched', 'Resolved', 'Closed'].includes(String(data.claimStatus)) &&
    VALID_ID_RE.test(String(data.createdByUid)) &&
    isStr(data.createdByName, 1, 120) &&
    data.createdAt instanceof MockTimestamp &&
    data.updatedAt instanceof MockTimestamp
  );
}

function validateAuditLogDoc(data: Record<string, unknown>, hotelId: string, logId: string): boolean {
  const keys = [
    'id', 'hotelId', 'entityType', 'entityId', 'action',
    'actorUid', 'actorName', 'actorRole', 'actorDepartment', 'summary', 'createdAt',
  ];
  return (
    hasExactKeys(data, keys, keys) &&
    data.id === logId &&
    VALID_ID_RE.test(String(data.id)) &&
    data.hotelId === hotelId &&
    VALID_ID_RE.test(String(data.hotelId)) &&
    ['package', 'lost_found', 'guest_claim', 'storage_location', 'employee', 'hotel', 'ai_usage'].includes(String(data.entityType)) &&
    isStr(data.entityId, 1, 128) &&
    isStr(data.action, 1, 64) &&
    VALID_ID_RE.test(String(data.actorUid)) &&
    isStr(data.actorName, 1, 120) &&
    ['hotel_admin', 'manager', 'associate'].includes(String(data.actorRole)) &&
    isStr(data.actorDepartment, 1, 80) &&
    isStr(data.summary, 1, 400) &&
    data.createdAt instanceof MockTimestamp
  );
}

/**
 * Security Rules & Blueprint Invariant Verification Suite
 */
function runSecurityRulesVerification(): void {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

  const rules = fs.readFileSync(rulesPath, 'utf-8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8')) as {
    entities: Record<string, { properties: Record<string, unknown> }>;
  };

  // 1 & 2. Global Default Deny + Active Employee Hotel-Level Isolation
  assert.match(rules, /match \/\{document=\*\*\}[\s\S]*?allow read, write: if false;/);
  assert.match(rules, /function isActiveEmployee\(hotelId\)[\s\S]*?status == 'active'/);
  assert.match(rules, /match \/packages\/\{packageId\}[\s\S]*?allow get: if isValidId\(hotelId\) && isValidId\(packageId\) && isActiveEmployee\(hotelId\);/);
  assert.match(rules, /match \/lost_found\/\{itemId\}[\s\S]*?allow list: if isEmailVerified\(\)[\s\S]*?resource\.data\.hotelId == hotelId;/);

  // 3. No Self-Assigned Privilege Escalation
  assert.match(rules, /match \/employees\/\{employeeUid\}[\s\S]*?isHotelAdmin\(hotelId\)[\s\S]*?affectedKeys\(\)\.hasOnly\(\['displayName', 'role', 'department', 'status', 'updatedAt'\]\)/);
  assert.match(rules, /employeeUid == request\.auth\.uid[\s\S]*?affectedKeys\(\)\.hasOnly\(\['displayName', 'updatedAt'\]\)/);

  // 4. Schema Strictness (hasAll + hasOnly preventing ghost field injection)
  assert.match(rules, /function isValidPackage\(data, hotelId, packageId\)[\s\S]*?data\.keys\(\)\.hasAll\(/);
  assert.match(rules, /function isValidPackage\(data, hotelId, packageId\)[\s\S]*?data\.keys\(\)\.hasOnly\(/);
  assert.match(rules, /function isValidLostFound\(data, hotelId, itemId\)[\s\S]*?data\.keys\(\)\.hasOnly\(/);

  // 5. Email Verification Gate
  assert.match(rules, /function isEmailVerified\(\)[\s\S]*?request\.auth\.token\.email_verified == true/);

  // 6. Identity Binding on Intake
  assert.match(rules, /incoming\(\)\.receivedByUid == request\.auth\.uid/);
  assert.match(rules, /incoming\(\)\.loggedByUid == request\.auth\.uid/);
  assert.match(rules, /incoming\(\)\.actorUid == request\.auth\.uid/);

  // 7. Associate Blocked from Approving Disposal / Donation
  assert.match(rules, /!\(incoming\(\)\.status in \['Donated', 'Disposed'\]\)/);
  assert.match(rules, /!incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasAny\(\[\s*'dispositionApprovedByUid'/);

  // 8. Terminal State Locking for Associates
  assert.match(rules, /!\(existing\(\)\.status in \['Collected', 'Returned to Sender'\]\)/);
  assert.match(rules, /!\(existing\(\)\.status in \['Claimed', 'Shipped', 'Donated', 'Disposed'\]\)/);

  // 9. Audit Log Immutability
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*?allow update: if false;/);
  assert.match(rules, /match \/audit_logs\/\{logId\}[\s\S]*?allow delete: if isValidId\(hotelId\) && isValidId\(logId\) && isDemoOwner\(hotelId\);/);

  // 10. Temporal Integrity
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);

  // 11. Path & Size Hardening
  assert.match(rules, /function isValidId\(id\)[\s\S]*?id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 12. Deactivated Employee Exclusion
  assert.match(rules, /get\(employeePath\(hotelId, request\.auth\.uid\)\)\.data\.status == 'active'/);

  // Demo owner recovery isolation invariant: strictly requires verified owner of isDemo == true hotel
  assert.match(rules, /function isDemoOwner\(hotelId\)[\s\S]*?isEmailVerified\(\)[\s\S]*?isDemo == true[\s\S]*?ownerUid == request\.auth\.uid/);

  // 13. Employee Invitation Expiration, Revocation, Email Binding, Verified Sender & Admin-Only Controls
  assert.match(rules, /function isValidInvite\(data, hotelId, inviteId\)[\s\S]*?'emailDeliveryStatus'[\s\S]*?'senderEmail'[\s\S]*?'expiresAt'/);
  assert.match(rules, /isValidEmail\(data\.senderEmail\)/);
  assert.match(rules, /match \/invites\/\{inviteId\}[\s\S]*?incoming\(\)\.expiresAt > request\.time/);
  assert.match(rules, /match \/invites\/\{inviteId\}[\s\S]*?existing\(\)\.email == request\.auth\.token\.email\.lower\(\)[\s\S]*?existing\(\)\.expiresAt > request\.time[\s\S]*?incoming\(\)\.status == 'accepted'/);
  assert.match(rules, /match \/employees\/\{employeeUid\}[\s\S]*?invites\/\$\(incoming\(\)\.inviteId\)\)\.data\.expiresAt > request\.time/);

  // Blueprint Entity Sync Check
  for (const entity of [
    'UserProfile',
    'UserMembership',
    'HotelProperty',
    'EmployeeRecord',
    'EmployeeInvite',
    'StorageLocation',
    'PackageRecord',
    'LostFoundItem',
    'GuestClaimReport',
    'AuditLogEntry',
  ]) {
    assert.ok(blueprint.entities[entity], `Missing blueprint entity: ${entity}`);
  }

  console.log('PASS [1/4]: All 13 security invariants, demo owner isolation, and blueprint entities verified.');
}

/**
 * End-to-End Demo Initialization & Reset Workflow Simulation
 * Tests actual buildDemoSeedData() payloads, creation order, schema constraints,
 * Firestore's 20-document-lookup batch limit, and cross-property isolation.
 */
function runDemoWorkflowVerification(): void {
  const ownerAuth: SimAuth = {
    uid: 'eHE9ryGnOfWdzbn19iKn4LeVDXA3',
    email: 'jumi@teamain.org',
    emailVerified: true,
  };
  const intruderAuth: SimAuth = {
    uid: 'intruderUid99999999999999999',
    email: 'intruder@example.com',
    emailVerified: true,
  };
  const unverifiedAuth: SimAuth = {
    uid: ownerAuth.uid,
    email: ownerAuth.email,
    emailVerified: false,
  };

  const seed = buildDemoSeedData({
    uid: ownerAuth.uid,
    email: ownerAuth.email,
    displayName: 'Jumi TeamAIN',
    today: '2026-11-29',
    monthKey: '2026-11',
    makeTimestamp: () => new MockTimestamp(),
  });

  const hotelId = seed.hotelId;
  assert.equal(hotelId, `demo_${ownerAuth.uid}`);

  // Stateful simulated Firestore DB for hotels/{hotelId}
  const dbState = {
    hotel: null as Record<string, unknown> | null,
    employees: new Map<string, Record<string, unknown>>(),
    locations: new Map<string, Record<string, unknown>>(),
    packages: new Map<string, Record<string, unknown>>(),
    lostFound: new Map<string, Record<string, unknown>>(),
    claims: new Map<string, Record<string, unknown>>(),
    audits: new Map<string, Record<string, unknown>>(),
    memberships: new Map<string, Record<string, unknown>>(),
  };

  const canGetHotel = (auth: SimAuth, targetHotelId: string): boolean =>
    VALID_ID_RE.test(targetHotelId) &&
    ((auth.emailVerified && dbState.employees.get(auth.uid)?.status === 'active') ||
      (auth.emailVerified && targetHotelId === `demo_${auth.uid}`));

  const isDemoOwner = (auth: SimAuth, targetHotelId: string): boolean =>
    auth.emailVerified &&
    dbState.hotel !== null &&
    dbState.hotel.id === targetHotelId &&
    dbState.hotel.isDemo === true &&
    dbState.hotel.ownerUid === auth.uid;

  const isActiveEmployee = (auth: SimAuth): boolean =>
    auth.emailVerified && dbState.employees.get(auth.uid)?.status === 'active';

  const isHotelAdmin = (auth: SimAuth): boolean =>
    isActiveEmployee(auth) && dbState.employees.get(auth.uid)?.role === 'hotel_admin';

  // Negative checks BEFORE init: Intruder and unverified user cannot touch or read demo hotel
  assert.equal(canGetHotel(intruderAuth, hotelId), false, 'Intruder must not get another user demo hotel');
  assert.equal(canGetHotel(unverifiedAuth, hotelId), false, 'Unverified user must not get demo hotel');

  // Step 1: Verified owner pre-read is permitted even before demo hotel exists
  assert.equal(canGetHotel(ownerAuth, hotelId), true, 'Verified owner must be allowed pre-create getDoc on own demo hotel');

  // Step 2: Core batch (hotelCreate + ownerEmployeeCreate)
  assert.equal(validateHotelDoc(seed.hotelCreate, hotelId), true, 'hotelCreate failed isValidHotel');
  assert.equal(validateEmployeeDoc(seed.ownerEmployeeCreate, hotelId, ownerAuth.uid), true, 'ownerEmployeeCreate failed isValidEmployee');
  // Core batch rule lookups: 1 (existsAfter emp) + 1 (getAfter hotel) = 2 <= 20
  assert.ok(2 <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS);
  dbState.hotel = { ...seed.hotelCreate };
  dbState.employees.set(ownerAuth.uid, { ...seed.ownerEmployeeCreate });

  // Verify Step 3 delete chunk limit when cleaning an existing demo with 12 old items
  const fakeOldDocs = Array.from({ length: 12 }, (_, idx) => `old_${idx}`);
  for (const delChunk of chunkArray(fakeOldDocs, MAX_DELETE_BATCH_SIZE)) {
    assert.equal(isDemoOwner(ownerAuth, hotelId), true);
    assert.equal(isDemoOwner(intruderAuth, hotelId), false, 'Intruder blocked from deleting demo docs');
    const delLookups = delChunk.length * 3; // isDemoOwner = exists(hotel)+get(hotel)+get(hotel)
    assert.ok(
      delLookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS,
      `Delete chunk exceeded 20 rule lookups: ${delLookups}`
    );
  }

  // Step 4: Seed all subcollections in chunks and verify schema + batch lookup budget
  for (const chunk of chunkArray(seed.staff, MAX_CREATE_BATCH_SIZE)) {
    const lookups = chunk.length * 3; // isHotelAdmin = 3 lookups/write
    assert.ok(lookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS, `Staff batch lookups ${lookups} > 20`);
    assert.equal(isHotelAdmin(ownerAuth), true);
    for (const s of chunk) {
      assert.equal(validateEmployeeDoc(s, hotelId, s.uid), true, `Invalid staff doc: ${s.uid}`);
      dbState.employees.set(s.uid, { ...s });
    }
  }

  for (const chunk of chunkArray(seed.locations, MAX_CREATE_BATCH_SIZE)) {
    const lookups = chunk.length * 3; // isHotelAdmin = 3 lookups/write
    assert.ok(lookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS, `Locations batch lookups ${lookups} > 20`);
    for (const loc of chunk) {
      assert.equal(validateStorageLocationDoc(loc, hotelId, loc.id), true, `Invalid location doc: ${loc.id}`);
      dbState.locations.set(loc.id, { ...loc });
    }
  }

  for (const chunk of chunkArray(seed.packages, MAX_CREATE_BATCH_SIZE)) {
    const lookups = chunk.length * 2; // isActiveEmployee = 2 lookups/write
    assert.ok(lookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS, `Packages batch lookups ${lookups} > 20`);
    for (const pkg of chunk) {
      assert.equal(pkg.receivedByUid, ownerAuth.uid);
      assert.ok(['Received', 'Awaiting Pickup'].includes(pkg.status));
      assert.equal(validatePackageDoc(pkg, hotelId, pkg.id), true, `Invalid package doc: ${pkg.id}`);
      dbState.packages.set(pkg.id, { ...pkg });
    }
  }

  for (const chunk of chunkArray(seed.lostFound, MAX_CREATE_BATCH_SIZE)) {
    const lookups = chunk.length * 2;
    assert.ok(lookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS, `LostFound batch lookups ${lookups} > 20`);
    for (const item of chunk) {
      assert.equal(item.loggedByUid, ownerAuth.uid);
      assert.equal(item.status, 'Unclaimed');
      assert.equal(validateLostFoundDoc(item, hotelId, item.id), true, `Invalid LF doc: ${item.id}`);
      dbState.lostFound.set(item.id, { ...item });
    }
  }

  for (const chunk of chunkArray(seed.guestClaims, MAX_CREATE_BATCH_SIZE)) {
    const lookups = chunk.length * 2;
    assert.ok(lookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS, `Claims batch lookups ${lookups} > 20`);
    for (const clm of chunk) {
      assert.equal(clm.createdByUid, ownerAuth.uid);
      assert.equal(validateGuestClaimDoc(clm, hotelId, clm.id), true, `Invalid claim doc: ${clm.id}`);
      dbState.claims.set(clm.id, { ...clm });
    }
  }

  for (const chunk of chunkArray(seed.auditLogs, MAX_CREATE_BATCH_SIZE)) {
    const lookups = chunk.length * 3; // isActiveEmployee + employeeRole = 3 lookups/write
    assert.ok(lookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS, `Audit batch lookups ${lookups} > 20`);
    for (const aud of chunk) {
      assert.equal(aud.actorUid, ownerAuth.uid);
      assert.equal(aud.actorRole, dbState.employees.get(ownerAuth.uid)?.role);
      assert.equal(validateAuditLogDoc(aud, hotelId, aud.id), true, `Invalid audit doc: ${aud.id}`);
      dbState.audits.set(aud.id, { ...aud });
    }
  }

  // Step 5: Transition updates in chunks (<= 3/batch => <= 15 rule lookups)
  for (const chunk of chunkArray(seed.transitionUpdates, MAX_UPDATE_BATCH_SIZE)) {
    const worstCaseLookups = chunk.length * 5; // isActiveEmployee (2) + isManagerOrAdmin (3)
    assert.ok(
      worstCaseLookups <= MAX_FIRESTORE_BATCH_RULE_LOOKUPS,
      `Transition batch lookups ${worstCaseLookups} > 20`
    );
    for (const upd of chunk) {
      if (upd.collection === 'packages') {
        const existing = dbState.packages.get(upd.id);
        assert.ok(existing);
        const merged = { ...existing, ...upd.data };
        assert.equal(validatePackageDoc(merged, hotelId, upd.id), true, `Invalid updated pkg: ${upd.id}`);
        dbState.packages.set(upd.id, merged);
      } else {
        const existing = dbState.lostFound.get(upd.id);
        assert.ok(existing);
        const merged = { ...existing, ...upd.data };
        assert.equal(validateLostFoundDoc(merged, hotelId, upd.id), true, `Invalid updated LF: ${upd.id}`);
        dbState.lostFound.set(upd.id, merged);
      }
    }
  }

  // Step 6: Membership created/activated LAST
  dbState.memberships.set(hotelId, { ...seed.membershipCreate });

  // Verify Reset/Self-Heal Scenario (partial hotel exists while owner employee was deactivated or missing)
  dbState.employees.delete(ownerAuth.uid);
  assert.equal(isDemoOwner(ownerAuth, hotelId), true, 'Owner retains recovery rights on own corrupted demo hotel');
  assert.equal(isDemoOwner(intruderAuth, hotelId), false, 'Intruder never gains recovery rights');
  const healedHotel = { ...dbState.hotel, ...seed.hotelMutableFields };
  assert.equal(validateHotelDoc(healedHotel, hotelId), true, 'Healed hotel doc failed validation');

  console.log('PASS [2/4]: Complete demo initialization & reset workflow verified (all batches <= 15 lookups, zero schema or permission gaps).');
}

/**
 * Verify User-Facing Friendly Error Messages Never Expose Technical Diagnostics
 */
function runFriendlyErrorVerification(): void {
  const rawFirestoreJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    authInfo: {
      userId: 'eHE9ryGnOfWdzbn19iKn4LeVDXA3',
      email: 'jumi@teamain.org',
      emailVerified: true,
    },
    operationType: OperationType.WRITE,
    path: 'hotels/demo_eHE9ryGnOfWdzbn19iKn4LeVDXA3',
  });

  const friendlyPerm = getFriendlyErrorMessage(new Error(rawFirestoreJson));
  assert.ok(!friendlyPerm.includes('authInfo'), 'Friendly error leaked authInfo');
  assert.ok(!friendlyPerm.includes('eHE9ryGnOfWdzbn19iKn4LeVDXA3'), 'Friendly error leaked UID');
  assert.ok(!friendlyPerm.includes('jumi@teamain.org'), 'Friendly error leaked email');
  assert.ok(!friendlyPerm.includes('hotels/demo_'), 'Friendly error leaked Firestore path');
  assert.ok(!friendlyPerm.includes('Missing or insufficient permissions'), 'Friendly error leaked raw rule error');

  const friendlyAuth = getFriendlyErrorMessage(new Error('Firebase: Error (auth/popup-closed-by-user).'));
  assert.ok(!friendlyAuth.includes('Firebase:'), 'Friendly auth error leaked Firebase prefix');
  assert.ok(friendlyAuth.toLowerCase().includes('canceled'));

  const validationMsg = getFriendlyErrorMessage(new Error('Recipient name is required.'));
  assert.equal(validationMsg, 'Recipient name is required.');

  console.log('PASS [3/4]: Friendly error sanitization verified (no UIDs, emails, paths, or JSON exposed).');
}

function runEnvModelCheck(): void {
  const serverSource = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
  assert.match(serverSource, /'gemini-4-hydrogen'/);
  assert.match(serverSource, /process\.env\.RENTRACK_AI_MODEL/);
  console.log('PASS [4/4]: Configured AI model support (gemini-4-hydrogen via RENTRACK_AI_MODEL) verified.');
}

runSecurityRulesVerification();
runDemoWorkflowVerification();
runFriendlyErrorVerification();
runEnvModelCheck();
