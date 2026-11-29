import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import {
  addDaysDateKey,
  currentMonthKey,
  db,
  handleFirestoreError,
  OperationType,
  todayDateKey,
} from './firebase';
import { DEFAULT_DEPARTMENTS, DEFAULT_ITEM_CATEGORIES } from '../types';

export const DEMO_SAMPLE_ASSETS = {
  shippingLabel: '/src/assets/images/demo_shipping_label_1795907994774.jpg',
  headphones: '/src/assets/images/demo_headphones_1795907995037.jpg',
  eyeglasses: '/src/assets/images/demo_eyeglasses_1795907994580.jpg',
  jacket: '/src/assets/images/demo_jacket_1795907995594.jpg',
} as const;

export const MAX_DELETE_BATCH_SIZE = 5;
export const MAX_CREATE_BATCH_SIZE = 4;
export const MAX_UPDATE_BATCH_SIZE = 3;

export function getDemoHotelId(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return `demo_${clean}`;
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function buildDemoSeedData(params: {
  uid: string;
  email: string;
  displayName: string;
  today?: string;
  monthKey?: string;
  makeTimestamp?: () => unknown;
}) {
  const hotelId = getDemoHotelId(params.uid);
  const cleanName = (params.displayName || '').trim().slice(0, 120) || 'Demo Director';
  const cleanEmail = params.email.trim().toLowerCase();
  const ts = params.makeTimestamp ?? (() => serverTimestamp());
  const today = params.today ?? todayDateKey();
  const monthKey = params.monthKey ?? currentMonthKey();

  const yesterday = addDaysDateKey(today, -1);
  const fiveDaysAgo = addDaysDateKey(today, -5);
  const twelveDaysAgo = addDaysDateKey(today, -12);
  const eightyFiveDaysAgo = addDaysDateKey(today, -85);

  const hotelMutableFields = {
    name: 'Grand Harbor Hotel (Demo)',
    address: '450 Pier Avenue, Key West, FL 33040',
    timezone: 'America/New_York',
    brandColor: '#0A192F',
    departments: [...DEFAULT_DEPARTMENTS],
    itemCategories: [...DEFAULT_ITEM_CATEGORIES],
    defaultRetentionDays: 90,
    categoryRetentionDays: {
      Electronics: 90,
      'Cash and valuables': 180,
      Documents: 30,
      Toiletries: 14,
    },
    signatureRequiredForRelease: true,
    notificationEmailEnabled: false,
    aiModel: 'gemini-4-hydrogen',
    aiMonthlyLimit: 500,
    aiEnabled: true,
    aiUsageMonthKey: monthKey,
    aiUsageCount: 0,
    subscriptionTier: 'professional',
    updatedAt: ts(),
  };

  const hotelCreate = {
    id: hotelId,
    ...hotelMutableFields,
    isDemo: true,
    ownerUid: params.uid,
    createdAt: ts(),
  };

  const ownerEmployeeCreate = {
    uid: params.uid,
    hotelId,
    email: cleanEmail,
    displayName: cleanName,
    role: 'hotel_admin',
    department: 'Management',
    status: 'active',
    createdAt: ts(),
    updatedAt: ts(),
  };

  const ownerEmployeeUpdate = {
    displayName: cleanName,
    role: 'hotel_admin',
    department: 'Management',
    status: 'active',
    updatedAt: ts(),
  };

  const staff = [
    { uid: 'demo_staff_maya', name: 'Maya Lin', email: 'maya.lin@grandharbor.demo', role: 'manager', dept: 'Front Desk' },
    { uid: 'demo_staff_carlos', name: 'Carlos Rivera', email: 'carlos.rivera@grandharbor.demo', role: 'associate', dept: 'Concierge' },
    { uid: 'demo_staff_priya', name: 'Priya Nair', email: 'priya.nair@grandharbor.demo', role: 'associate', dept: 'Housekeeping' },
  ].map((s) => ({
    uid: s.uid,
    hotelId,
    email: s.email,
    displayName: s.name,
    role: s.role,
    department: s.dept,
    status: 'active',
    createdAt: ts(),
    updatedAt: ts(),
  }));

  const locations = [
    { id: 'demo_loc_fda', name: 'Front Desk Cabinet A', code: 'LOC-FD-A', zone: 'Front Desk', isRestricted: false },
    { id: 'demo_loc_fdb03', name: 'Front Desk Shelf B-03', code: 'LOC-FD-B03', zone: 'Front Desk', isRestricted: false },
    { id: 'demo_loc_hklf', name: 'Housekeeping Lost & Found Room', code: 'LOC-HK-LF', zone: 'Housekeeping', isRestricted: false },
    { id: 'demo_loc_sec', name: 'Security Office', code: 'LOC-SEC-01', zone: 'Security', isRestricted: false },
    { id: 'demo_loc_safe', name: 'Valuables Safe', code: 'LOC-SAFE-01', zone: 'Security', isRestricted: true },
    { id: 'demo_loc_rcv', name: 'Receiving Department', code: 'LOC-RCV-01', zone: 'Receiving', isRestricted: false },
  ].map((loc) => ({
    id: loc.id,
    hotelId,
    name: loc.name,
    code: loc.code,
    zone: loc.zone,
    isRestricted: loc.isRestricted,
    active: true,
    qrPayload: `rentrack://loc/${hotelId}/${loc.id}`,
    createdAt: ts(),
    updatedAt: ts(),
  }));

  const packages = [
    {
      id: 'demo_pkg_01',
      hotelId,
      packageCode: `PKG-${today.replace(/-/g, '')}-101`,
      recipientName: 'Elena Vance',
      recipientType: 'future_guest',
      roomNumber: '',
      trackingNumber: '1Z999AA10123456784',
      trackingNormalized: '1Z999AA10123456784',
      carrier: 'UPS',
      senderOrMerchant: 'Nordstrom Fulfillment',
      deliveryInfo: 'UPS Ground — Pre-arrival guest check-in Dec 1',
      packageCount: 1,
      condition: 'Good',
      notes: 'Hold at Front Desk until check-in.',
      storageLocationId: 'demo_loc_fdb03',
      storageLocationName: 'Front Desk Shelf B-03',
      status: 'Awaiting Pickup',
      aiExtracted: true,
      barcodeDetected: true,
      staticSamplePath: DEMO_SAMPLE_ASSETS.shippingLabel,
      receivedByUid: params.uid,
      receivedByName: 'Carlos Rivera',
      receivedDepartment: 'Concierge',
      receivedDateKey: today,
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_pkg_02',
      hotelId,
      packageCode: `PKG-${today.replace(/-/g, '')}-102`,
      recipientName: 'Marcus Holloway',
      recipientType: 'guest',
      roomNumber: '412',
      trackingNumber: '784512903411',
      trackingNormalized: '784512903411',
      carrier: 'FedEx',
      senderOrMerchant: 'Apple Store Online',
      deliveryInfo: 'Priority Overnight — Signature Required',
      packageCount: 1,
      condition: 'Good',
      notes: 'Guest notified via front desk.',
      storageLocationId: 'demo_loc_fda',
      storageLocationName: 'Front Desk Cabinet A',
      status: 'Awaiting Pickup',
      aiExtracted: true,
      barcodeDetected: true,
      receivedByUid: params.uid,
      receivedByName: 'Maya Lin',
      receivedDepartment: 'Front Desk',
      receivedDateKey: today,
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_pkg_03',
      hotelId,
      packageCode: `PKG-${yesterday.replace(/-/g, '')}-103`,
      recipientName: 'Oceanic Biotech Summit',
      recipientType: 'group',
      roomNumber: 'Grand Ballroom B',
      trackingNumber: 'TBA884920194821',
      trackingNormalized: 'TBA884920194821',
      carrier: 'Amazon',
      senderOrMerchant: 'Amazon Business',
      deliveryInfo: '3-box conference AV cables shipment',
      packageCount: 3,
      condition: 'Good',
      notes: 'Multi-parcel shipment (3 of 3 received).',
      storageLocationId: 'demo_loc_rcv',
      storageLocationName: 'Receiving Department',
      status: 'Awaiting Pickup',
      aiExtracted: false,
      barcodeDetected: true,
      receivedByUid: params.uid,
      receivedByName: 'Carlos Rivera',
      receivedDepartment: 'Receiving',
      receivedDateKey: yesterday,
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_pkg_04',
      hotelId,
      packageCode: `PKG-${fiveDaysAgo.replace(/-/g, '')}-104`,
      recipientName: 'Sora Takahashi',
      recipientType: 'guest',
      roomNumber: '708',
      trackingNumber: '9400111899223849102931',
      trackingNormalized: '9400111899223849102931',
      carrier: 'USPS',
      senderOrMerchant: 'Patagonia',
      deliveryInfo: 'USPS Priority Mail',
      packageCount: 1,
      condition: 'Damaged',
      notes: 'Corner crushed on arrival; contents appear intact. Needs follow-up.',
      storageLocationId: 'demo_loc_fda',
      storageLocationName: 'Front Desk Cabinet A',
      status: 'Awaiting Pickup',
      aiExtracted: true,
      barcodeDetected: false,
      receivedByUid: params.uid,
      receivedByName: 'Maya Lin',
      receivedDepartment: 'Front Desk',
      receivedDateKey: fiveDaysAgo,
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_pkg_05',
      hotelId,
      packageCode: `PKG-${twelveDaysAgo.replace(/-/g, '')}-105`,
      recipientName: 'Julian Mercer',
      recipientType: 'guest',
      roomNumber: '205',
      trackingNumber: '4298103948',
      trackingNormalized: '4298103948',
      carrier: 'DHL',
      senderOrMerchant: 'Harrods London',
      deliveryInfo: 'DHL Express Worldwide',
      packageCount: 1,
      condition: 'Good',
      notes: 'Guest departed early; awaiting forwarding instructions.',
      storageLocationId: 'demo_loc_sec',
      storageLocationName: 'Security Office',
      status: 'Awaiting Pickup',
      aiExtracted: true,
      barcodeDetected: true,
      receivedByUid: params.uid,
      receivedByName: 'Carlos Rivera',
      receivedDepartment: 'Concierge',
      receivedDateKey: twelveDaysAgo,
      createdAt: ts(),
      updatedAt: ts(),
    },
  ];

  const lostFound = [
    {
      id: 'demo_lf_01',
      hotelId,
      itemCode: `LF-${yesterday.replace(/-/g, '')}-201`,
      category: 'Electronics',
      itemType: 'Wireless Over-Ear Headphones',
      color: 'Matte Black',
      brand: 'Sennheiser',
      distinguishingCharacteristics: 'Matte black ear cups with subtle logo on headband hinge',
      description: 'Matte black wireless over-ear headphones found at the lobby lounge sofa.',
      keywords: ['headphones', 'wireless', 'black', 'audio', 'lobby', 'electronics'],
      isSensitive: false,
      foundByName: 'Carlos Rivera',
      loggedByUid: params.uid,
      loggedByName: 'Carlos Rivera',
      loggedDepartment: 'Concierge',
      dateFound: yesterday,
      timeFound: '14:30',
      locationFound: 'Lobby Lounge',
      storageLocationId: 'demo_loc_fda',
      storageLocationName: 'Front Desk Cabinet A',
      condition: 'Good',
      status: 'Unclaimed',
      mediaRefs: [],
      staticSamplePath: DEMO_SAMPLE_ASSETS.headphones,
      retentionDays: 90,
      retentionDeadline: addDaysDateKey(yesterday, 90),
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_lf_02',
      hotelId,
      itemCode: `LF-${fiveDaysAgo.replace(/-/g, '')}-202`,
      category: 'Eyewear',
      itemType: 'Prescription Eyeglasses',
      color: 'Brown Tortoiseshell',
      brand: '',
      distinguishingCharacteristics: 'Round tortoiseshell acetate frames with navy pebbled leather case',
      description: 'Brown tortoiseshell prescription eyeglasses with an open navy leather case.',
      keywords: ['glasses', 'eyeglasses', 'tortoiseshell', 'brown', 'case', 'navy', 'eyewear'],
      isSensitive: false,
      foundByName: 'Priya Nair',
      loggedByUid: params.uid,
      loggedByName: 'Priya Nair',
      loggedDepartment: 'Housekeeping',
      dateFound: fiveDaysAgo,
      timeFound: '11:15',
      locationFound: 'Guest Room 614',
      roomNumber: '614',
      storageLocationId: 'demo_loc_hklf',
      storageLocationName: 'Housekeeping Lost & Found Room',
      condition: 'Good',
      status: 'Unclaimed',
      mediaRefs: [],
      staticSamplePath: DEMO_SAMPLE_ASSETS.eyeglasses,
      retentionDays: 90,
      retentionDeadline: addDaysDateKey(fiveDaysAgo, 90),
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_lf_03',
      hotelId,
      itemCode: `LF-${today.replace(/-/g, '')}-203`,
      category: 'Clothing',
      itemType: 'Quilted Travel Jacket',
      color: 'Navy Blue',
      brand: '',
      distinguishingCharacteristics: 'Diamond quilted navy fabric with silver metal zipper hardware',
      description: 'Folded navy blue quilted travel jacket with silver zippers found near the terrace restaurant.',
      keywords: ['jacket', 'navy', 'blue', 'quilted', 'clothing', 'restaurant'],
      isSensitive: false,
      foundByName: 'Carlos Rivera',
      loggedByUid: params.uid,
      loggedByName: 'Carlos Rivera',
      loggedDepartment: 'Concierge',
      dateFound: today,
      timeFound: '09:45',
      locationFound: 'Harbor Terrace Restaurant',
      storageLocationId: 'demo_loc_hklf',
      storageLocationName: 'Housekeeping Lost & Found Room',
      condition: 'Good',
      status: 'Unclaimed',
      mediaRefs: [],
      staticSamplePath: DEMO_SAMPLE_ASSETS.jacket,
      retentionDays: 90,
      retentionDeadline: addDaysDateKey(today, 90),
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_lf_04',
      hotelId,
      itemCode: `LF-${eightyFiveDaysAgo.replace(/-/g, '')}-204`,
      category: 'Personal accessories',
      itemType: 'Leather Travel Pouch',
      color: 'Espresso Brown',
      brand: 'Tumi',
      distinguishingCharacteristics: 'Monogrammed leather charging cable organizer pouch',
      description: 'Brown leather cable organizer pouch approaching 90-day retention policy deadline.',
      keywords: ['pouch', 'leather', 'brown', 'cables', 'tumi', 'charger'],
      isSensitive: false,
      foundByName: 'Priya Nair',
      loggedByUid: params.uid,
      loggedByName: 'Priya Nair',
      loggedDepartment: 'Housekeeping',
      dateFound: eightyFiveDaysAgo,
      locationFound: 'Business Center',
      storageLocationId: 'demo_loc_hklf',
      storageLocationName: 'Housekeeping Lost & Found Room',
      condition: 'Good',
      status: 'Unclaimed',
      mediaRefs: [],
      retentionDays: 90,
      retentionDeadline: addDaysDateKey(eightyFiveDaysAgo, 90),
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_lf_05',
      hotelId,
      itemCode: `LF-${yesterday.replace(/-/g, '')}-205`,
      category: 'Documents',
      itemType: 'Passport & Travel Wallet',
      color: 'Burgundy',
      brand: '',
      distinguishingCharacteristics: 'Protected sensitive travel document secured in Valuables Safe',
      description: 'Sensitive guest travel document folder found in room safe. Restricted handling enabled.',
      keywords: ['passport', 'document', 'wallet', 'sensitive', 'safe'],
      isSensitive: true,
      specialHandling: 'Restricted: Verify government photo ID with Security Manager before release.',
      foundByName: 'Priya Nair',
      loggedByUid: params.uid,
      loggedByName: 'Priya Nair',
      loggedDepartment: 'Housekeeping',
      dateFound: yesterday,
      locationFound: 'Guest Room 802',
      roomNumber: '802',
      storageLocationId: 'demo_loc_safe',
      storageLocationName: 'Valuables Safe',
      condition: 'Good',
      status: 'Unclaimed',
      mediaRefs: [],
      retentionDays: 30,
      retentionDeadline: addDaysDateKey(yesterday, 30),
      createdAt: ts(),
      updatedAt: ts(),
    },
  ];

  const guestClaims = [
    {
      id: 'demo_clm_01',
      hotelId,
      guestName: 'Arthur Pendelton',
      contactInfo: 'arthur.p@example.com · (305) 555-0194',
      itemDescription: 'Brown tortoiseshell prescription glasses inside a navy leather case, likely left in Room 614.',
      approximateDateLost: fiveDaysAgo,
      suspectedLocation: 'Guest Room 614',
      additionalCharacteristics: 'Round frames with slight gold hinge detail',
      claimStatus: 'Potential Match',
      linkedItemId: 'demo_lf_02',
      createdByUid: params.uid,
      createdByName: 'Maya Lin',
      createdAt: ts(),
      updatedAt: ts(),
    },
    {
      id: 'demo_clm_02',
      hotelId,
      guestName: 'Nadia Al-Mansoor',
      contactInfo: 'nadia.m@example.com · (415) 555-0148',
      itemDescription: 'Black wireless noise-canceling headphones left near the lobby seating area.',
      approximateDateLost: yesterday,
      suspectedLocation: 'Lobby Lounge',
      additionalCharacteristics: 'Matte black finish, over-ear design',
      claimStatus: 'Open',
      createdByUid: params.uid,
      createdByName: 'Carlos Rivera',
      createdAt: ts(),
      updatedAt: ts(),
    },
  ];

  const auditLogs = [
    {
      id: 'demo_aud_01',
      hotelId,
      entityType: 'package',
      entityId: 'demo_pkg_01',
      action: 'created',
      actorUid: params.uid,
      actorName: 'Carlos Rivera',
      actorRole: 'hotel_admin',
      actorDepartment: 'Concierge',
      summary: 'Logged demo_pkg_01 (UPS) at Front Desk Shelf B-03',
      createdAt: ts(),
    },
    {
      id: 'demo_aud_02',
      hotelId,
      entityType: 'package',
      entityId: 'demo_pkg_02',
      action: 'released',
      actorUid: params.uid,
      actorName: 'Maya Lin',
      actorRole: 'hotel_admin',
      actorDepartment: 'Front Desk',
      summary: 'Released demo_pkg_02 (Photo ID & Room Key Verified)',
      createdAt: ts(),
    },
    {
      id: 'demo_aud_03',
      hotelId,
      entityType: 'lost_found',
      entityId: 'demo_lf_05',
      action: 'created',
      actorUid: params.uid,
      actorName: 'Priya Nair',
      actorRole: 'hotel_admin',
      actorDepartment: 'Housekeeping',
      summary: 'Logged sensitive document item into Valuables Safe',
      createdAt: ts(),
    },
  ];

  const transitionUpdates = [
    {
      collection: 'packages' as const,
      id: 'demo_pkg_02',
      data: {
        status: 'Collected',
        releasedByUid: params.uid,
        releasedByName: 'Maya Lin',
        releasedToName: 'Marcus Holloway',
        releaseVerification: 'Photo ID & Room Key Verified',
        releasedAt: ts(),
        updatedAt: ts(),
      },
    },
    {
      collection: 'packages' as const,
      id: 'demo_pkg_04',
      data: {
        status: 'Exception / Investigation',
        updatedAt: ts(),
      },
    },
    {
      collection: 'lost_found' as const,
      id: 'demo_lf_02',
      data: {
        status: 'Potential Match',
        linkedClaimId: 'demo_clm_01',
        updatedAt: ts(),
      },
    },
    {
      collection: 'lost_found' as const,
      id: 'demo_lf_04',
      data: {
        status: 'Pending Disposal',
        updatedAt: ts(),
      },
    },
    {
      collection: 'lost_found' as const,
      id: 'demo_lf_05',
      data: {
        status: 'Claim Pending',
        updatedAt: ts(),
      },
    },
  ];

  const membershipCreate = {
    hotelId,
    hotelName: 'Grand Harbor Hotel (Demo)',
    role: 'hotel_admin',
    department: 'Management',
    status: 'active',
    isDemo: true,
    joinedAt: ts(),
  };

  const membershipUpdate = {
    hotelName: 'Grand Harbor Hotel (Demo)',
    role: 'hotel_admin',
    department: 'Management',
    status: 'active',
  };

  return {
    hotelId,
    cleanName,
    cleanEmail,
    hotelCreate,
    hotelMutableFields,
    ownerEmployeeCreate,
    ownerEmployeeUpdate,
    staff,
    locations,
    packages,
    lostFound,
    guestClaims,
    auditLogs,
    transitionUpdates,
    membershipCreate,
    membershipUpdate,
  };
}

async function runStep<T>(
  operationType: OperationType,
  path: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    handleFirestoreError(err, operationType, path);
  }
}

async function commitSetChunks<T extends Record<string, unknown>>(
  pathPrefix: string,
  docs: Array<{ ref: DocumentReference; data: T }>
): Promise<void> {
  for (const chunk of chunkArray(docs, MAX_CREATE_BATCH_SIZE)) {
    const batch = writeBatch(db);
    chunk.forEach(({ ref, data }) => batch.set(ref, data));
    await runStep(OperationType.CREATE, pathPrefix, () => batch.commit());
  }
}

async function commitDeleteChunks(
  pathPrefix: string,
  refs: DocumentReference[]
): Promise<void> {
  for (const chunk of chunkArray(refs, MAX_DELETE_BATCH_SIZE)) {
    const batch = writeBatch(db);
    chunk.forEach((ref) => batch.delete(ref));
    await runStep(OperationType.DELETE, pathPrefix, () => batch.commit());
  }
}

export async function provisionOrResetDemoHotel(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<string> {
  const seed = buildDemoSeedData(params);
  const { hotelId, cleanName, cleanEmail } = seed;

  const hotelRef = doc(db, 'hotels', hotelId);
  const ownerEmpRef = doc(db, 'hotels', hotelId, 'employees', params.uid);
  const membershipRef = doc(db, 'users', params.uid, 'memberships', hotelId);
  const userRef = doc(db, 'users', params.uid);

  // Step 1: Inspect existing core documents using exact diagnostic paths
  const [hotelSnap, ownerEmpSnap, membershipSnap, userSnap] = await Promise.all([
    runStep(OperationType.GET, `hotels/${hotelId}`, () => getDoc(hotelRef)),
    runStep(OperationType.GET, `hotels/${hotelId}/employees/${params.uid}`, () => getDoc(ownerEmpRef)),
    runStep(OperationType.GET, `users/${params.uid}/memberships/${hotelId}`, () => getDoc(membershipRef)),
    runStep(OperationType.GET, `users/${params.uid}`, () => getDoc(userRef)),
  ]);

  // Step 2: Establish/repair core demo hotel + owner hotel_admin entry (2 writes, <= 4 rule lookups)
  const coreBatch = writeBatch(db);
  if (!hotelSnap.exists()) {
    coreBatch.set(hotelRef, seed.hotelCreate);
  } else {
    coreBatch.update(hotelRef, seed.hotelMutableFields);
  }

  if (!ownerEmpSnap.exists()) {
    coreBatch.set(ownerEmpRef, seed.ownerEmployeeCreate);
  } else {
    coreBatch.update(ownerEmpRef, seed.ownerEmployeeUpdate);
  }
  await runStep(OperationType.WRITE, `hotels/${hotelId}`, () => coreBatch.commit());

  // Step 3: Clean existing demo subcollections in small chunks (<= 5 deletes/batch => <= 15 rule lookups)
  const subcollections = [
    'packages',
    'lost_found',
    'guest_claims',
    'storage_locations',
    'audit_logs',
    'invites',
  ];
  for (const sub of subcollections) {
    const subPath = `hotels/${hotelId}/${sub}`;
    const snap = await runStep(OperationType.LIST, subPath, () =>
      getDocs(query(collection(db, 'hotels', hotelId, sub), where('hotelId', '==', hotelId)))
    );
    if (!snap.empty) {
      await commitDeleteChunks(
        subPath,
        snap.docs.map((d) => d.ref)
      );
    }
  }

  const empPath = `hotels/${hotelId}/employees`;
  const existingEmployees = await runStep(OperationType.LIST, empPath, () =>
    getDocs(query(collection(db, 'hotels', hotelId, 'employees'), where('hotelId', '==', hotelId)))
  );
  const extraEmployeeRefs = existingEmployees.docs
    .filter((d) => d.id !== params.uid)
    .map((d) => d.ref);
  if (extraEmployeeRefs.length > 0) {
    await commitDeleteChunks(empPath, extraEmployeeRefs);
  }

  // Step 4: Seed demo records in chunked batches (<= 4 writes/batch => <= 12 rule lookups << 20 limit)
  await commitSetChunks(
    `hotels/${hotelId}/employees`,
    seed.staff.map((s) => ({
      ref: doc(db, 'hotels', hotelId, 'employees', s.uid),
      data: s,
    }))
  );

  await commitSetChunks(
    `hotels/${hotelId}/storage_locations`,
    seed.locations.map((loc) => ({
      ref: doc(db, 'hotels', hotelId, 'storage_locations', loc.id),
      data: loc,
    }))
  );

  await commitSetChunks(
    `hotels/${hotelId}/packages`,
    seed.packages.map((pkg) => ({
      ref: doc(db, 'hotels', hotelId, 'packages', pkg.id),
      data: pkg,
    }))
  );

  await commitSetChunks(
    `hotels/${hotelId}/lost_found`,
    seed.lostFound.map((item) => ({
      ref: doc(db, 'hotels', hotelId, 'lost_found', item.id),
      data: item,
    }))
  );

  await commitSetChunks(
    `hotels/${hotelId}/guest_claims`,
    seed.guestClaims.map((clm) => ({
      ref: doc(db, 'hotels', hotelId, 'guest_claims', clm.id),
      data: clm,
    }))
  );

  await commitSetChunks(
    `hotels/${hotelId}/audit_logs`,
    seed.auditLogs.map((aud) => ({
      ref: doc(db, 'hotels', hotelId, 'audit_logs', aud.id),
      data: aud,
    }))
  );

  // Step 5: Advance selected demo records through realistic workflow states (<= 3 updates/batch => <= 15 rule lookups)
  for (const chunk of chunkArray(seed.transitionUpdates, MAX_UPDATE_BATCH_SIZE)) {
    const updateBatch = writeBatch(db);
    for (const item of chunk) {
      updateBatch.update(doc(db, 'hotels', hotelId, item.collection, item.id), item.data);
    }
    await runStep(
      OperationType.UPDATE,
      `hotels/${hotelId}/${chunk[0].collection}/${chunk[0].id}`,
      () => updateBatch.commit()
    );
  }

  // Step 6: Activate membership and user profile pointer LAST so UI listeners only mount once fully seeded
  if (!membershipSnap.exists()) {
    await runStep(OperationType.CREATE, `users/${params.uid}/memberships/${hotelId}`, () =>
      setDoc(membershipRef, seed.membershipCreate)
    );
  } else {
    await runStep(OperationType.UPDATE, `users/${params.uid}/memberships/${hotelId}`, () =>
      updateDoc(membershipRef, seed.membershipUpdate)
    );
  }

  if (!userSnap.exists()) {
    await runStep(OperationType.CREATE, `users/${params.uid}`, () =>
      setDoc(userRef, {
        uid: params.uid,
        email: cleanEmail,
        displayName: cleanName,
        activeHotelId: hotelId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } else {
    await runStep(OperationType.UPDATE, `users/${params.uid}`, () =>
      updateDoc(userRef, {
        displayName: cleanName,
        activeHotelId: hotelId,
        updatedAt: serverTimestamp(),
      })
    );
  }

  return hotelId;
}
