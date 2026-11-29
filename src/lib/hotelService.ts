import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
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
import {
  BLUEPRINT_LIMITS,
  DEFAULT_DEPARTMENTS,
  DEFAULT_ITEM_CATEGORIES,
  type CarrierType,
  type EmployeeInvite,
  type EmployeeRecord,
  type GuestClaimReport,
  type HotelProperty,
  type LostFoundItem,
  type LostFoundStatus,
  type MediaRef,
  type PackageCondition,
  type PackageRecord,
  type PackageStatus,
  type RecipientType,
  type StorageLocation,
  type UserRole,
} from '../types';

export function makeSafeId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${rand}`;
}

export function normalizeTracking(raw?: string): string {
  return (raw ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, BLUEPRINT_LIMITS.trackingMax);
}

function clampStr(val: string | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

export function buildAuditLogEntry(params: {
  hotelId: string;
  entityType: 'package' | 'lost_found' | 'guest_claim' | 'storage_location' | 'employee' | 'hotel' | 'ai_usage';
  entityId: string;
  action: string;
  actor: EmployeeRecord;
  summary: string;
}) {
  const id = makeSafeId('aud');
  return {
    id,
    data: {
      id,
      hotelId: params.hotelId,
      entityType: params.entityType,
      entityId: clampStr(params.entityId, BLUEPRINT_LIMITS.idMax),
      action: clampStr(params.action, 64),
      actorUid: params.actor.uid,
      actorName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax) || 'Staff',
      actorRole: params.actor.role,
      actorDepartment: clampStr(params.actor.department, 80) || 'Front Desk',
      summary: clampStr(params.summary, BLUEPRINT_LIMITS.summaryMax),
      createdAt: serverTimestamp(),
    },
  };
}

export async function createNewHotelProperty(params: {
  uid: string;
  email: string;
  displayName: string;
  hotelName: string;
  address: string;
  timezone: string;
  department: string;
}): Promise<string> {
  const hotelId = makeSafeId('htl');
  const cleanHotelName = clampStr(params.hotelName, BLUEPRINT_LIMITS.hotelNameMax) || 'My Hotel';
  const cleanDisplayName = clampStr(params.displayName, BLUEPRINT_LIMITS.nameMax) || 'Hotel Admin';
  const cleanDept = clampStr(params.department, 80) || 'Management';
  const batch1 = writeBatch(db);

  batch1.set(doc(db, 'hotels', hotelId), {
    id: hotelId,
    name: cleanHotelName,
    address: clampStr(params.address, BLUEPRINT_LIMITS.addressMax),
    timezone: clampStr(params.timezone, 80) || 'America/Los_Angeles',
    brandColor: '#0A192F',
    isDemo: false,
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
    aiMonthlyLimit: 1000,
    aiEnabled: true,
    aiUsageMonthKey: currentMonthKey(),
    aiUsageCount: 0,
    subscriptionTier: 'trial',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch1.set(doc(db, 'hotels', hotelId, 'employees', params.uid), {
    uid: params.uid,
    hotelId,
    email: params.email.toLowerCase(),
    displayName: cleanDisplayName,
    role: 'hotel_admin',
    department: cleanDept,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch1.set(doc(db, 'users', params.uid, 'memberships', hotelId), {
    hotelId,
    hotelName: cleanHotelName,
    role: 'hotel_admin',
    department: cleanDept,
    status: 'active',
    isDemo: false,
    joinedAt: serverTimestamp(),
  });

  const userRef = doc(db, 'users', params.uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) {
    batch1.set(userRef, {
      uid: params.uid,
      email: params.email.toLowerCase(),
      displayName: cleanDisplayName,
      activeHotelId: hotelId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else {
    batch1.update(userRef, {
      displayName: cleanDisplayName,
      activeHotelId: hotelId,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch1.commit();

    // Seed default storage locations now that owner is committed as active hotel_admin
    const batch2 = writeBatch(db);
    const defaultLocations = [
      { name: 'Front Desk Cabinet A', code: 'LOC-FD-A', zone: 'Front Desk', isRestricted: false },
      { name: 'Front Desk Shelf B-03', code: 'LOC-FD-B03', zone: 'Front Desk', isRestricted: false },
      { name: 'Housekeeping Lost & Found Room', code: 'LOC-HK-LF', zone: 'Housekeeping', isRestricted: false },
      { name: 'Receiving Department', code: 'LOC-RCV-01', zone: 'Receiving', isRestricted: false },
      { name: 'Valuables Safe', code: 'LOC-SAFE-01', zone: 'Security', isRestricted: true },
    ];

    for (const loc of defaultLocations) {
      const locId = makeSafeId('loc');
      batch2.set(doc(db, 'hotels', hotelId, 'storage_locations', locId), {
        id: locId,
        hotelId,
        name: loc.name,
        code: loc.code,
        zone: loc.zone,
        isRestricted: loc.isRestricted,
        active: true,
        qrPayload: `rentrack://loc/${hotelId}/${locId}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch2.commit();
    return hotelId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `hotels/${hotelId}`);
  }
}

export async function acceptEmployeeInvite(params: {
  uid: string;
  email: string;
  displayName: string;
  invite: EmployeeInvite;
}): Promise<void> {
  const batch = writeBatch(db);
  const cleanName = clampStr(params.displayName, BLUEPRINT_LIMITS.nameMax) || params.email;

  batch.set(doc(db, 'hotels', params.invite.hotelId, 'employees', params.uid), {
    uid: params.uid,
    hotelId: params.invite.hotelId,
    email: params.email.toLowerCase(),
    displayName: cleanName,
    role: params.invite.role,
    department: params.invite.department,
    status: 'active',
    invitedByUid: params.invite.invitedByUid,
    inviteId: params.invite.id,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'hotels', params.invite.hotelId, 'invites', params.invite.id), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', params.uid, 'memberships', params.invite.hotelId), {
    hotelId: params.invite.hotelId,
    hotelName: params.invite.hotelName,
    role: params.invite.role,
    department: params.invite.department,
    status: 'active',
    isDemo: false,
    joinedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'users', params.uid), {
    activeHotelId: params.invite.hotelId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `hotels/${params.invite.hotelId}/invites/${params.invite.id}`);
  }
}

export async function createPackageRecord(params: {
  hotel: HotelProperty;
  actor: EmployeeRecord;
  recipientName: string;
  recipientType: RecipientType;
  roomNumber?: string;
  trackingNumber?: string;
  carrier: CarrierType;
  senderOrMerchant?: string;
  deliveryInfo?: string;
  packageCount: number;
  condition: PackageCondition;
  notes?: string;
  storageLocation: StorageLocation;
  status?: 'Received' | 'Awaiting Pickup';
  aiExtracted: boolean;
  aiConfidenceNotes?: string;
  barcodeDetected: boolean;
  mediaId?: string;
  mediaAccessToken?: string;
  staticSamplePath?: string;
}): Promise<string> {
  const id = makeSafeId('pkg');
  const dateKey = todayDateKey();
  const shortSeq = id.slice(-4).toUpperCase();
  const packageCode = `PKG-${dateKey.replace(/-/g, '')}-${shortSeq}`;
  const batch = writeBatch(db);

  const payload: Record<string, unknown> = {
    id,
    hotelId: params.hotel.id,
    packageCode,
    recipientName: clampStr(params.recipientName, BLUEPRINT_LIMITS.recipientNameMax),
    recipientType: params.recipientType,
    carrier: params.carrier,
    packageCount: Math.max(1, Math.min(999, Math.round(params.packageCount || 1))),
    condition: params.condition,
    storageLocationId: params.storageLocation.id,
    storageLocationName: clampStr(params.storageLocation.name, BLUEPRINT_LIMITS.nameMax),
    status: params.status ?? 'Awaiting Pickup',
    aiExtracted: params.aiExtracted,
    barcodeDetected: params.barcodeDetected,
    receivedByUid: params.actor.uid,
    receivedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    receivedDepartment: clampStr(params.actor.department, 80),
    receivedDateKey: dateKey,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.roomNumber?.trim()) payload.roomNumber = clampStr(params.roomNumber, 32);
  if (params.trackingNumber?.trim()) {
    payload.trackingNumber = clampStr(params.trackingNumber, BLUEPRINT_LIMITS.trackingMax);
    payload.trackingNormalized = normalizeTracking(params.trackingNumber);
  }
  if (params.senderOrMerchant?.trim()) payload.senderOrMerchant = clampStr(params.senderOrMerchant, 160);
  if (params.deliveryInfo?.trim()) payload.deliveryInfo = clampStr(params.deliveryInfo, 300);
  if (params.notes?.trim()) payload.notes = clampStr(params.notes, BLUEPRINT_LIMITS.notesMax);
  if (params.aiConfidenceNotes?.trim()) payload.aiConfidenceNotes = clampStr(params.aiConfidenceNotes, 400);
  if (params.mediaId) payload.mediaId = clampStr(params.mediaId, 128);
  if (params.mediaAccessToken) payload.mediaAccessToken = clampStr(params.mediaAccessToken, 128);
  if (params.staticSamplePath) payload.staticSamplePath = clampStr(params.staticSamplePath, 200);

  batch.set(doc(db, 'hotels', params.hotel.id, 'packages', id), payload);

  const audit = buildAuditLogEntry({
    hotelId: params.hotel.id,
    entityType: 'package',
    entityId: id,
    action: 'created',
    actor: params.actor,
    summary: `Logged ${packageCode} (${params.carrier}) at ${params.storageLocation.name}`,
  });
  batch.set(doc(db, 'hotels', params.hotel.id, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `hotels/${params.hotel.id}/packages/${id}`);
  }
}

export async function transferPackageLocation(params: {
  hotelId: string;
  pkg: PackageRecord;
  newLocation: StorageLocation;
  newStatus: PackageStatus;
  notes?: string;
  actor: EmployeeRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  const updates: Record<string, unknown> = {
    storageLocationId: params.newLocation.id,
    storageLocationName: clampStr(params.newLocation.name, BLUEPRINT_LIMITS.nameMax),
    status: params.newStatus,
    updatedAt: serverTimestamp(),
  };
  if (params.notes !== undefined) {
    updates.notes = clampStr(params.notes, BLUEPRINT_LIMITS.notesMax);
  }
  batch.update(doc(db, 'hotels', params.hotelId, 'packages', params.pkg.id), updates);

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'package',
    entityId: params.pkg.id,
    action: 'transferred',
    actor: params.actor,
    summary: `Updated ${params.pkg.packageCode}: ${params.pkg.storageLocationName} -> ${params.newLocation.name} (${params.newStatus})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/packages/${params.pkg.id}`);
  }
}

export async function correctPackageRecord(params: {
  hotelId: string;
  pkg: PackageRecord;
  updates: Partial<PackageRecord>;
  reason: string;
  actor: EmployeeRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  const sanitized: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (params.updates.recipientName !== undefined) {
    sanitized.recipientName = clampStr(params.updates.recipientName, BLUEPRINT_LIMITS.recipientNameMax);
  }
  if (params.updates.recipientType !== undefined) sanitized.recipientType = params.updates.recipientType;
  if (params.updates.roomNumber !== undefined) sanitized.roomNumber = clampStr(params.updates.roomNumber, 32);
  if (params.updates.trackingNumber !== undefined) {
    sanitized.trackingNumber = clampStr(params.updates.trackingNumber, BLUEPRINT_LIMITS.trackingMax);
    sanitized.trackingNormalized = normalizeTracking(params.updates.trackingNumber);
  }
  if (params.updates.carrier !== undefined) sanitized.carrier = params.updates.carrier;
  if (params.updates.status !== undefined) sanitized.status = params.updates.status;
  if (params.updates.notes !== undefined) sanitized.notes = clampStr(params.updates.notes, BLUEPRINT_LIMITS.notesMax);

  batch.update(doc(db, 'hotels', params.hotelId, 'packages', params.pkg.id), sanitized);

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'package',
    entityId: params.pkg.id,
    action: 'corrected',
    actor: params.actor,
    summary: `Manager/Admin correction on ${params.pkg.packageCode}: ${clampStr(params.reason, 200)}`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/packages/${params.pkg.id}`);
  }
}

export async function releasePackageRecord(params: {
  hotelId: string;
  pkg: PackageRecord;
  releasedToName: string;
  releaseVerification: string;
  releaseSignatureData?: string;
  actor: EmployeeRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  const updates: Record<string, unknown> = {
    status: 'Collected',
    releasedByUid: params.actor.uid,
    releasedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    releasedToName: clampStr(params.releasedToName, BLUEPRINT_LIMITS.recipientNameMax),
    releaseVerification: clampStr(params.releaseVerification, 160),
    releasedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.releaseSignatureData) {
    updates.releaseSignatureData = clampStr(params.releaseSignatureData, BLUEPRINT_LIMITS.signatureMax);
  }
  batch.update(doc(db, 'hotels', params.hotelId, 'packages', params.pkg.id), updates);

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'package',
    entityId: params.pkg.id,
    action: 'released',
    actor: params.actor,
    summary: `Released ${params.pkg.packageCode} (${params.releaseVerification})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/packages/${params.pkg.id}`);
  }
}

export async function createLostFoundItem(params: {
  hotel: HotelProperty;
  actor: EmployeeRecord;
  category: string;
  itemType: string;
  color?: string;
  brand?: string;
  distinguishingCharacteristics?: string;
  description: string;
  keywords: string[];
  isSensitive: boolean;
  foundByName: string;
  dateFound: string;
  timeFound?: string;
  locationFound: string;
  roomNumber?: string;
  storageLocation: StorageLocation;
  condition?: string;
  additionalDetails?: string;
  notes?: string;
  specialHandling?: string;
  mediaRefs: MediaRef[];
  staticSamplePath?: string;
}): Promise<string> {
  const id = makeSafeId('lf');
  const shortSeq = id.slice(-4).toUpperCase();
  const itemCode = `LF-${params.dateFound.replace(/-/g, '')}-${shortSeq}`;
  const retentionDays =
    params.hotel.categoryRetentionDays?.[params.category] ?? params.hotel.defaultRetentionDays ?? 90;
  const retentionDeadline = addDaysDateKey(params.dateFound, retentionDays);

  const batch = writeBatch(db);
  const payload: Record<string, unknown> = {
    id,
    hotelId: params.hotel.id,
    itemCode,
    category: clampStr(params.category, 80) || 'Other',
    itemType: clampStr(params.itemType, 120) || 'Found Item',
    description: clampStr(params.description, BLUEPRINT_LIMITS.descriptionMax),
    keywords: params.keywords.map((k) => clampStr(k, 40)).filter(Boolean).slice(0, 20),
    isSensitive: params.isSensitive,
    foundByName: clampStr(params.foundByName, BLUEPRINT_LIMITS.nameMax) || params.actor.displayName,
    loggedByUid: params.actor.uid,
    loggedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    loggedDepartment: clampStr(params.actor.department, 80),
    dateFound: params.dateFound,
    locationFound: clampStr(params.locationFound, 160),
    storageLocationId: params.storageLocation.id,
    storageLocationName: clampStr(params.storageLocation.name, BLUEPRINT_LIMITS.nameMax),
    status: 'Unclaimed',
    mediaRefs: params.mediaRefs.slice(0, 5),
    retentionDays,
    retentionDeadline,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.color?.trim()) payload.color = clampStr(params.color, 80);
  if (params.brand?.trim()) payload.brand = clampStr(params.brand, 100);
  if (params.distinguishingCharacteristics?.trim()) {
    payload.distinguishingCharacteristics = clampStr(params.distinguishingCharacteristics, 400);
  }
  if (params.timeFound?.trim()) payload.timeFound = clampStr(params.timeFound, 10);
  if (params.roomNumber?.trim()) payload.roomNumber = clampStr(params.roomNumber, 32);
  if (params.condition?.trim()) payload.condition = clampStr(params.condition, 100);
  if (params.additionalDetails?.trim()) payload.additionalDetails = clampStr(params.additionalDetails, 600);
  if (params.notes?.trim()) payload.notes = clampStr(params.notes, BLUEPRINT_LIMITS.notesMax);
  if (params.specialHandling?.trim()) payload.specialHandling = clampStr(params.specialHandling, 300);
  if (params.staticSamplePath) payload.staticSamplePath = clampStr(params.staticSamplePath, 200);

  batch.set(doc(db, 'hotels', params.hotel.id, 'lost_found', id), payload);

  const audit = buildAuditLogEntry({
    hotelId: params.hotel.id,
    entityType: 'lost_found',
    entityId: id,
    action: 'created',
    actor: params.actor,
    summary: `Logged ${itemCode} (${payload.category}) stored at ${params.storageLocation.name}`,
  });
  batch.set(doc(db, 'hotels', params.hotel.id, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `hotels/${params.hotel.id}/lost_found/${id}`);
  }
}

export async function transferLostFoundLocation(params: {
  hotelId: string;
  item: LostFoundItem;
  newLocation: StorageLocation;
  newStatus: LostFoundStatus;
  notes?: string;
  actor: EmployeeRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  const updates: Record<string, unknown> = {
    storageLocationId: params.newLocation.id,
    storageLocationName: clampStr(params.newLocation.name, BLUEPRINT_LIMITS.nameMax),
    status: params.newStatus,
    updatedAt: serverTimestamp(),
  };
  if (params.notes !== undefined) {
    updates.notes = clampStr(params.notes, BLUEPRINT_LIMITS.notesMax);
  }
  batch.update(doc(db, 'hotels', params.hotelId, 'lost_found', params.item.id), updates);

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'lost_found',
    entityId: params.item.id,
    action: 'transferred',
    actor: params.actor,
    summary: `Moved ${params.item.itemCode}: ${params.item.storageLocationName} -> ${params.newLocation.name} (${params.newStatus})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/lost_found/${params.item.id}`);
  }
}

export async function releaseLostFoundItem(params: {
  hotelId: string;
  item: LostFoundItem;
  releasedToName: string;
  verificationMethod: string;
  releaseMethod: string;
  releaseSignatureData?: string;
  finalStatus: 'Claimed' | 'Shipped';
  actor: EmployeeRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  const updates: Record<string, unknown> = {
    status: params.finalStatus,
    releasedByUid: params.actor.uid,
    releasedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    releasedToName: clampStr(params.releasedToName, BLUEPRINT_LIMITS.recipientNameMax),
    releaseVerificationMethod: clampStr(params.verificationMethod, 160),
    releaseMethod: clampStr(params.releaseMethod, 80),
    releasedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.releaseSignatureData) {
    updates.releaseSignatureData = clampStr(params.releaseSignatureData, BLUEPRINT_LIMITS.signatureMax);
  }

  batch.update(doc(db, 'hotels', params.hotelId, 'lost_found', params.item.id), updates);

  if (params.item.linkedClaimId) {
    batch.update(doc(db, 'hotels', params.hotelId, 'guest_claims', params.item.linkedClaimId), {
      claimStatus: 'Resolved',
      updatedAt: serverTimestamp(),
    });
  }

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'lost_found',
    entityId: params.item.id,
    action: 'released',
    actor: params.actor,
    summary: `Released ${params.item.itemCode} via ${params.releaseMethod} (${params.verificationMethod})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/lost_found/${params.item.id}`);
  }
}

export async function approveItemDisposition(params: {
  hotelId: string;
  item: LostFoundItem;
  dispositionStatus: 'Donated' | 'Disposed';
  dispositionMethod: string;
  dispositionReason: string;
  actor: EmployeeRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'hotels', params.hotelId, 'lost_found', params.item.id), {
    status: params.dispositionStatus,
    dispositionApprovedByUid: params.actor.uid,
    dispositionApprovedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    dispositionApprovedAt: serverTimestamp(),
    dispositionMethod: clampStr(params.dispositionMethod, 100),
    dispositionReason: clampStr(params.dispositionReason, 400),
    updatedAt: serverTimestamp(),
  });

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'lost_found',
    entityId: params.item.id,
    action: 'disposition_approved',
    actor: params.actor,
    summary: `Approved ${params.dispositionStatus} for ${params.item.itemCode} (${params.dispositionMethod})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/lost_found/${params.item.id}`);
  }
}

export async function createGuestClaimReport(params: {
  hotelId: string;
  actor: EmployeeRecord;
  guestName: string;
  contactInfo: string;
  itemDescription: string;
  approximateDateLost: string;
  suspectedLocation?: string;
  additionalCharacteristics?: string;
}): Promise<string> {
  const id = makeSafeId('clm');
  const batch = writeBatch(db);
  const payload: Record<string, unknown> = {
    id,
    hotelId: params.hotelId,
    guestName: clampStr(params.guestName, BLUEPRINT_LIMITS.recipientNameMax),
    contactInfo: clampStr(params.contactInfo, 200),
    itemDescription: clampStr(params.itemDescription, 800),
    approximateDateLost: params.approximateDateLost,
    claimStatus: 'Open',
    createdByUid: params.actor.uid,
    createdByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.suspectedLocation?.trim()) payload.suspectedLocation = clampStr(params.suspectedLocation, 160);
  if (params.additionalCharacteristics?.trim()) {
    payload.additionalCharacteristics = clampStr(params.additionalCharacteristics, 500);
  }

  batch.set(doc(db, 'hotels', params.hotelId, 'guest_claims', id), payload);
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'guest_claim',
    entityId: id,
    action: 'created',
    actor: params.actor,
    summary: `Filed missing item claim report ${id}`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `hotels/${params.hotelId}/guest_claims/${id}`);
  }
}

export async function linkClaimToFoundItem(params: {
  hotelId: string;
  claim: GuestClaimReport;
  item: LostFoundItem;
  actor: EmployeeRecord;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'hotels', params.hotelId, 'guest_claims', params.claim.id), {
    linkedItemId: params.item.id,
    claimStatus: 'Matched',
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'hotels', params.hotelId, 'lost_found', params.item.id), {
    linkedClaimId: params.claim.id,
    status: params.item.status === 'Unclaimed' ? 'Claim Pending' : params.item.status,
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'guest_claim',
    entityId: params.claim.id,
    action: 'claim_linked',
    actor: params.actor,
    summary: `Linked guest claim ${params.claim.id} to ${params.item.itemCode}`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `hotels/${params.hotelId}/guest_claims/${params.claim.id}`);
  }
}

export async function saveStorageLocation(params: {
  hotelId: string;
  actor: EmployeeRecord;
  existing?: StorageLocation;
  name: string;
  code: string;
  zone: string;
  isRestricted: boolean;
  active: boolean;
}): Promise<void> {
  const id = params.existing?.id ?? makeSafeId('loc');
  const qrPayload = `rentrack://loc/${params.hotelId}/${id}`;
  const batch = writeBatch(db);

  if (params.existing) {
    batch.update(doc(db, 'hotels', params.hotelId, 'storage_locations', id), {
      name: clampStr(params.name, BLUEPRINT_LIMITS.nameMax),
      code: clampStr(params.code, 40),
      zone: clampStr(params.zone, 80),
      isRestricted: params.isRestricted,
      active: params.active,
      qrPayload,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'hotels', params.hotelId, 'storage_locations', id), {
      id,
      hotelId: params.hotelId,
      name: clampStr(params.name, BLUEPRINT_LIMITS.nameMax),
      code: clampStr(params.code, 40),
      zone: clampStr(params.zone, 80),
      isRestricted: params.isRestricted,
      active: params.active,
      qrPayload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'storage_location',
    entityId: id,
    action: params.existing ? 'updated' : 'created',
    actor: params.actor,
    summary: `${params.existing ? 'Updated' : 'Added'} storage location ${params.name} (${params.code})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `hotels/${params.hotelId}/storage_locations/${id}`);
  }
}

export async function inviteEmployeeToHotel(params: {
  hotel: HotelProperty;
  actor: EmployeeRecord;
  email: string;
  displayName?: string;
  role: UserRole;
  department: string;
}): Promise<void> {
  const id = makeSafeId('inv');
  const batch = writeBatch(db);
  batch.set(doc(db, 'hotels', params.hotel.id, 'invites', id), {
    id,
    hotelId: params.hotel.id,
    hotelName: params.hotel.name,
    email: params.email.trim().toLowerCase(),
    displayName: clampStr(params.displayName, BLUEPRINT_LIMITS.nameMax),
    role: params.role,
    department: clampStr(params.department, 80),
    status: 'pending',
    invitedByUid: params.actor.uid,
    invitedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditLogEntry({
    hotelId: params.hotel.id,
    entityType: 'employee',
    entityId: id,
    action: 'invited',
    actor: params.actor,
    summary: `Invited team member as ${params.role} in ${params.department}`,
  });
  batch.set(doc(db, 'hotels', params.hotel.id, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `hotels/${params.hotel.id}/invites/${id}`);
  }
}

export async function updateEmployeeAccount(params: {
  hotelId: string;
  actor: EmployeeRecord;
  target: EmployeeRecord;
  role: UserRole;
  department: string;
  status: 'active' | 'deactivated';
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'hotels', params.hotelId, 'employees', params.target.uid), {
    role: params.role,
    department: clampStr(params.department, 80),
    status: params.status,
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'employee',
    entityId: params.target.uid,
    action: 'role_changed',
    actor: params.actor,
    summary: `Updated ${params.target.displayName} (${params.role}, ${params.department}, ${params.status})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/employees/${params.target.uid}`);
  }
}

export async function updateHotelConfiguration(params: {
  hotel: HotelProperty;
  actor: EmployeeRecord;
  updates: Partial<HotelProperty>;
}): Promise<void> {
  const batch = writeBatch(db);
  const clean: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (params.updates.name !== undefined) clean.name = clampStr(params.updates.name, BLUEPRINT_LIMITS.hotelNameMax);
  if (params.updates.address !== undefined) clean.address = clampStr(params.updates.address, BLUEPRINT_LIMITS.addressMax);
  if (params.updates.timezone !== undefined) clean.timezone = clampStr(params.updates.timezone, 80);
  if (params.updates.brandColor !== undefined) clean.brandColor = params.updates.brandColor;
  if (params.updates.departments !== undefined) clean.departments = params.updates.departments.slice(0, 30);
  if (params.updates.itemCategories !== undefined) clean.itemCategories = params.updates.itemCategories.slice(0, 30);
  if (params.updates.defaultRetentionDays !== undefined) {
    clean.defaultRetentionDays = Math.max(7, Math.min(730, Math.round(params.updates.defaultRetentionDays)));
  }
  if (params.updates.categoryRetentionDays !== undefined) {
    clean.categoryRetentionDays = params.updates.categoryRetentionDays;
  }
  if (params.updates.signatureRequiredForRelease !== undefined) {
    clean.signatureRequiredForRelease = params.updates.signatureRequiredForRelease;
  }
  if (params.updates.notificationEmailEnabled !== undefined) {
    clean.notificationEmailEnabled = params.updates.notificationEmailEnabled;
  }
  if (params.updates.aiModel !== undefined) clean.aiModel = params.updates.aiModel;
  if (params.updates.aiMonthlyLimit !== undefined) {
    clean.aiMonthlyLimit = Math.max(0, Math.min(100000, Math.round(params.updates.aiMonthlyLimit)));
  }
  if (params.updates.aiEnabled !== undefined) clean.aiEnabled = params.updates.aiEnabled;
  if (params.updates.subscriptionTier !== undefined) clean.subscriptionTier = params.updates.subscriptionTier;

  batch.update(doc(db, 'hotels', params.hotel.id), clean);

  const audit = buildAuditLogEntry({
    hotelId: params.hotel.id,
    entityType: 'hotel',
    entityId: params.hotel.id,
    action: 'updated',
    actor: params.actor,
    summary: 'Updated hotel property configuration and policies',
  });
  batch.set(doc(db, 'hotels', params.hotel.id, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotel.id}`);
  }
}

export async function updateActiveHotelPointer(uid: string, hotelId: string): Promise<void> {
  try {
    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, {
      activeHotelId: hotelId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}
