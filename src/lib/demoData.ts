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

export function getDemoHotelId(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return `demo_${clean}`;
}

export async function provisionOrResetDemoHotel(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<string> {
  const hotelId = getDemoHotelId(params.uid);
  const cleanName = params.displayName || 'Demo Director';
  const cleanEmail = params.email.toLowerCase();

  try {
    const hotelRef = doc(db, 'hotels', hotelId);
    const ownerEmpRef = doc(db, 'hotels', hotelId, 'employees', params.uid);
    const membershipRef = doc(db, 'users', params.uid, 'memberships', hotelId);
    const userRef = doc(db, 'users', params.uid);

    const [hotelSnap, ownerEmpSnap, membershipSnap] = await Promise.all([
      getDoc(hotelRef),
      getDoc(ownerEmpRef),
      getDoc(membershipRef),
    ]);

    // Phase 1: Establish/reset core demo hotel, owner hotel_admin roster entry, and membership
    const batch1 = writeBatch(db);
    if (!hotelSnap.exists()) {
      batch1.set(hotelRef, {
        id: hotelId,
        name: 'Grand Harbor Hotel (Demo)',
        address: '450 Pier Avenue, Key West, FL 33040',
        timezone: 'America/New_York',
        brandColor: '#0A192F',
        isDemo: true,
        ownerUid: params.uid,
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
        aiUsageMonthKey: currentMonthKey(),
        aiUsageCount: 0,
        subscriptionTier: 'professional',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch1.update(hotelRef, {
        name: 'Grand Harbor Hotel (Demo)',
        address: '450 Pier Avenue, Key West, FL 33040',
        timezone: 'America/New_York',
        departments: [...DEFAULT_DEPARTMENTS],
        itemCategories: [...DEFAULT_ITEM_CATEGORIES],
        defaultRetentionDays: 90,
        signatureRequiredForRelease: true,
        aiModel: 'gemini-4-hydrogen',
        aiMonthlyLimit: 500,
        aiEnabled: true,
        aiUsageMonthKey: currentMonthKey(),
        aiUsageCount: 0,
        updatedAt: serverTimestamp(),
      });
    }

    if (!ownerEmpSnap.exists()) {
      batch1.set(ownerEmpRef, {
        uid: params.uid,
        hotelId,
        email: cleanEmail,
        displayName: cleanName,
        role: 'hotel_admin',
        department: 'Management',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch1.update(ownerEmpRef, {
        displayName: cleanName,
        role: 'hotel_admin',
        department: 'Management',
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    }

    if (!membershipSnap.exists()) {
      batch1.set(membershipRef, {
        hotelId,
        hotelName: 'Grand Harbor Hotel (Demo)',
        role: 'hotel_admin',
        department: 'Management',
        status: 'active',
        isDemo: true,
        joinedAt: serverTimestamp(),
      });
    } else {
      batch1.update(membershipRef, {
        hotelName: 'Grand Harbor Hotel (Demo)',
        role: 'hotel_admin',
        department: 'Management',
        status: 'active',
      });
    }

    await batch1.commit();

    // Update user profile pointer separately to avoid racing with auth profile bootstrap
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: params.uid,
        email: cleanEmail,
        displayName: cleanName,
        activeHotelId: hotelId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: cleanName,
        activeHotelId: hotelId,
        updatedAt: serverTimestamp(),
      });
    }

    // Clear existing demo subcollections cleanly (isolated strictly to demo_{uid})
    const subcollections = [
      'packages',
      'lost_found',
      'guest_claims',
      'storage_locations',
      'audit_logs',
      'invites',
    ];
    for (const sub of subcollections) {
      const snap = await getDocs(
        query(collection(db, 'hotels', hotelId, sub), where('hotelId', '==', hotelId))
      );
      if (!snap.empty) {
        const delBatch = writeBatch(db);
        snap.docs.forEach((d) => delBatch.delete(d.ref));
        await delBatch.commit();
      }
    }

    const existingEmployees = await getDocs(
      query(collection(db, 'hotels', hotelId, 'employees'), where('hotelId', '==', hotelId))
    );
    const extraEmployees = existingEmployees.docs.filter((d) => d.id !== params.uid);
    if (extraEmployees.length > 0) {
      const delEmpBatch = writeBatch(db);
      extraEmployees.forEach((d) => delEmpBatch.delete(d.ref));
      await delEmpBatch.commit();
    }

    // Phase 2: Seed staff roster, storage locations, packages (initial valid statuses), lost & found (Unclaimed), claims, and audit logs
    const batch2 = writeBatch(db);
    const today = todayDateKey();
    const yesterday = addDaysDateKey(today, -1);
    const fiveDaysAgo = addDaysDateKey(today, -5);
    const twelveDaysAgo = addDaysDateKey(today, -12);
    const eightyFiveDaysAgo = addDaysDateKey(today, -85);

    const sampleStaff = [
      { uid: 'demo_staff_maya', name: 'Maya Lin', email: 'maya.lin@grandharbor.demo', role: 'manager', dept: 'Front Desk' },
      { uid: 'demo_staff_carlos', name: 'Carlos Rivera', email: 'carlos.rivera@grandharbor.demo', role: 'associate', dept: 'Concierge' },
      { uid: 'demo_staff_priya', name: 'Priya Nair', email: 'priya.nair@grandharbor.demo', role: 'associate', dept: 'Housekeeping' },
    ];
    for (const s of sampleStaff) {
      batch2.set(doc(db, 'hotels', hotelId, 'employees', s.uid), {
        uid: s.uid,
        hotelId,
        email: s.email,
        displayName: s.name,
        role: s.role,
        department: s.dept,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const locations = [
      { id: 'demo_loc_fda', name: 'Front Desk Cabinet A', code: 'LOC-FD-A', zone: 'Front Desk', isRestricted: false },
      { id: 'demo_loc_fdb03', name: 'Front Desk Shelf B-03', code: 'LOC-FD-B03', zone: 'Front Desk', isRestricted: false },
      { id: 'demo_loc_hklf', name: 'Housekeeping Lost & Found Room', code: 'LOC-HK-LF', zone: 'Housekeeping', isRestricted: false },
      { id: 'demo_loc_sec', name: 'Security Office', code: 'LOC-SEC-01', zone: 'Security', isRestricted: false },
      { id: 'demo_loc_safe', name: 'Valuables Safe', code: 'LOC-SAFE-01', zone: 'Security', isRestricted: true },
      { id: 'demo_loc_rcv', name: 'Receiving Department', code: 'LOC-RCV-01', zone: 'Receiving', isRestricted: false },
    ];

    for (const loc of locations) {
      batch2.set(doc(db, 'hotels', hotelId, 'storage_locations', loc.id), {
        id: loc.id,
        hotelId,
        name: loc.name,
        code: loc.code,
        zone: loc.zone,
        isRestricted: loc.isRestricted,
        active: true,
        qrPayload: `rentrack://loc/${hotelId}/${loc.id}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const samplePackages = [
      {
        id: 'demo_pkg_01',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_pkg_02',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_pkg_03',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_pkg_04',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_pkg_05',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    ];

    for (const pkg of samplePackages) {
      batch2.set(doc(db, 'hotels', hotelId, 'packages', pkg.id), {
        ...pkg,
        hotelId,
      });
    }

    const sampleLostFound = [
      {
        id: 'demo_lf_01',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_lf_02',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_lf_03',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_lf_04',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      {
        id: 'demo_lf_05',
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    ];

    for (const item of sampleLostFound) {
      batch2.set(doc(db, 'hotels', hotelId, 'lost_found', item.id), {
        ...item,
        hotelId,
      });
    }

    const sampleClaims = [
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    ];

    for (const clm of sampleClaims) {
      batch2.set(doc(db, 'hotels', hotelId, 'guest_claims', clm.id), clm);
    }

    const sampleAudits = [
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
        createdAt: serverTimestamp(),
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
        createdAt: serverTimestamp(),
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
        createdAt: serverTimestamp(),
      },
    ];

    for (const aud of sampleAudits) {
      batch2.set(doc(db, 'hotels', hotelId, 'audit_logs', aud.id), aud);
    }

    await batch2.commit();

    // Phase 3: Advance selected demo records through realistic workflow states per production state-machine rules
    const batch3 = writeBatch(db);
    batch3.update(doc(db, 'hotels', hotelId, 'packages', 'demo_pkg_02'), {
      status: 'Collected',
      releasedByUid: params.uid,
      releasedByName: 'Maya Lin',
      releasedToName: 'Marcus Holloway',
      releaseVerification: 'Photo ID & Room Key Verified',
      releasedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch3.update(doc(db, 'hotels', hotelId, 'packages', 'demo_pkg_04'), {
      status: 'Exception / Investigation',
      updatedAt: serverTimestamp(),
    });
    batch3.update(doc(db, 'hotels', hotelId, 'lost_found', 'demo_lf_02'), {
      status: 'Potential Match',
      linkedClaimId: 'demo_clm_01',
      updatedAt: serverTimestamp(),
    });
    batch3.update(doc(db, 'hotels', hotelId, 'lost_found', 'demo_lf_04'), {
      status: 'Pending Disposal',
      updatedAt: serverTimestamp(),
    });
    batch3.update(doc(db, 'hotels', hotelId, 'lost_found', 'demo_lf_05'), {
      status: 'Claim Pending',
      updatedAt: serverTimestamp(),
    });
    await batch3.commit();

    return hotelId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `hotels/${hotelId}`);
  }
}
