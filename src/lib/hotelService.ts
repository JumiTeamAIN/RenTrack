import {
  doc,
  deleteField,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  runTransaction,
} from 'firebase/firestore';
import {
  addDaysDateKey,
  auth,
  currentMonthKey,
  db,
  handleFirestoreError,
  OperationType,
  todayDateKey,
  toDate,
} from './firebase';
import { clearCachedGmailAccessToken } from './gmailAuth';
import { selectPublicAppUrl } from './publicAppUrl';
import { validateReleaseSignature } from './releaseSignature';
import { normalizeFinderName, normalizeFoundLocation, resolveFoundDate } from './foundRoomLabel';
import {
  BLUEPRINT_LIMITS,
  DEFAULT_DEPARTMENTS,
  DEFAULT_ITEM_CATEGORIES,
  type CarrierType,
  type EmployeeInvite,
  type EmployeeRecord,
  type GuestClaimReport,
  type HotelProperty,
  type InviteEmailDeliveryStatus,
  type LostFoundItem,
  type LostFoundStatus,
  type MediaRef,
  type PackageCondition,
  type PackageRecord,
  type PackageStatus,
  type PlatformOnboardingSettings,
  type RecipientType,
  type StorageLocation,
  type UserRole,
} from '../types';

export const BOOTSTRAP_PLATFORM_OWNER_EMAIL = 'jumi@teamain.org';

export const DEFAULT_PLATFORM_ONBOARDING: PlatformOnboardingSettings = {
  id: 'onboarding',
  liveOnboardingEnabled: true,
  requireAdminApprovalForNewHotels: false,
  allowedAdminEmails: [],
  subscriptionBillingActive: false,
  defaultTrialDays: 14,
};

export const INVITE_EXPIRY_DAYS = 7;
const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface InviteDeliveryOutcome {
  delivered: boolean;
  status: InviteEmailDeliveryStatus;
  senderEmail?: string;
  messageId?: string;
  error?: string;
  inviteUrl: string;
  authRequired?: boolean;
}

export function isValidEmployeeEmail(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length >= 3 && trimmed.length <= 254 && EMAIL_REGEX.test(trimmed);
}

export function getPublishedAppBaseUrl(serverProvidedUrl?: string): string {
  return selectPublicAppUrl(
    serverProvidedUrl,
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_APP_URL,
    typeof window !== 'undefined' ? window.location.origin : undefined
  );
}

export function buildInvitationLink(
  hotelId: string,
  inviteId: string,
  serverProvidedUrl?: string
): string {
  const base = getPublishedAppBaseUrl(serverProvidedUrl);
  return base ? `${base}/?invite=${encodeURIComponent(inviteId)}&hotel=${encodeURIComponent(hotelId)}` : '';
}

function formatRoleLabelClient(role: UserRole): string {
  switch (role) {
    case 'hotel_admin':
      return 'Hotel Administrator';
    case 'manager':
      return 'Manager';
    default:
      return 'Associate';
  }
}

export function buildGmailComposeFallbackUrl(params: {
  toEmail: string;
  recipientDisplayName?: string;
  hotelId: string;
  hotelName: string;
  department: string;
  role: UserRole;
  inviterName?: string;
  inviteId: string;
  publicAppUrl?: string;
}): string {
  const cleanEmail = params.toEmail.trim().toLowerCase();
  const inviteUrl = buildInvitationLink(params.hotelId, params.inviteId, params.publicAppUrl);
  if (!inviteUrl) return '';
  const greeting = params.recipientDisplayName?.trim()
    ? `Hello ${params.recipientDisplayName.trim()},`
    : 'Hello,';
  const inviterLine = params.inviterName?.trim()
    ? `${params.inviterName.trim()} has invited you to join ${params.hotelName} on RenTrack by Team AIN.`
    : `You have been invited to join ${params.hotelName} on RenTrack by Team AIN.`;

  const body = [
    'RenTrack by Team AIN — Capture. Track. Return.',
    '',
    greeting,
    '',
    inviterLine,
    '',
    `Property: ${params.hotelName}`,
    `Assigned Department: ${params.department}`,
    `Assigned Role: ${formatRoleLabelClient(params.role)}`,
    ...(params.inviterName?.trim() ? [`Invited By: ${params.inviterName.trim()}`] : []),
    `Invited Email Account: ${cleanEmail}`,
    '',
    'Join Your Team:',
    inviteUrl,
    '',
    `Sign in with your RenTrack account (or create an account and verify ${cleanEmail}, or use Continue with Google) and confirm your invitation to join ${params.hotelName}.`,
  ].join('\n');

  const query = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: cleanEmail,
    su: "You're invited to join your hotel team on RenTrack",
    body,
  });
  return `https://mail.google.com/mail/?${query.toString()}`;
}

export function isInviteExpired(
  invite: Pick<EmployeeInvite, 'expiresAt'>,
  nowMs: number = Date.now()
): boolean {
  const expDate = toDate(invite.expiresAt);
  if (!expDate) return false;
  return expDate.getTime() <= nowMs;
}

export function getEffectiveInviteStatus(
  invite: Pick<EmployeeInvite, 'status' | 'expiresAt'>,
  nowMs: number = Date.now()
): 'pending' | 'accepted' | 'revoked' | 'expired' {
  if (invite.status === 'accepted') return 'accepted';
  if (invite.status === 'revoked') return 'revoked';
  if (isInviteExpired(invite, nowMs)) return 'expired';
  return 'pending';
}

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

    // Seed default storage locations now that owner is committed as active hotel_admin (max 4/batch)
    const defaultLocations = [
      { name: 'Front Desk Cabinet A', code: 'LOC-FD-A', zone: 'Front Desk', isRestricted: false },
      { name: 'Front Desk Shelf B-03', code: 'LOC-FD-B03', zone: 'Front Desk', isRestricted: false },
      { name: 'Housekeeping Lost & Found Room', code: 'LOC-HK-LF', zone: 'Housekeeping', isRestricted: false },
      { name: 'Receiving Department', code: 'LOC-RCV-01', zone: 'Receiving', isRestricted: false },
      { name: 'Valuables Safe', code: 'LOC-SAFE-01', zone: 'Security', isRestricted: true },
    ];

    for (let i = 0; i < defaultLocations.length; i += 4) {
      const batch2 = writeBatch(db);
      for (const loc of defaultLocations.slice(i, i + 4)) {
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
    }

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
  if (params.invite.status === 'revoked') {
    throw new Error('This invitation has been revoked by a Hotel Administrator.');
  }
  if (params.invite.status === 'accepted') {
    throw new Error('This invitation has already been accepted.');
  }
  if (isInviteExpired(params.invite)) {
    throw new Error('This invitation has expired. Please ask your Hotel Administrator to resend it.');
  }
  if (params.email.trim().toLowerCase() !== params.invite.email.trim().toLowerCase()) {
    throw new Error('Sign in with the exact email address that received this invitation.');
  }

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
    acceptedAt: serverTimestamp(),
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
  recipientType?: RecipientType;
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
    recipientType: params.recipientType ?? 'unknown',
    carrier: params.carrier,
    packageCount: Math.max(1, Math.min(999, Math.round(params.packageCount || 1))),
    condition: params.condition,
    storageLocationId: params.storageLocation.id,
    storageLocationName: clampStr(params.storageLocation.name, BLUEPRINT_LIMITS.nameMax),
    status: params.status ?? 'Awaiting Pickup',
    aiExtracted: params.aiExtracted,
    barcodeDetected: params.barcodeDetected,
    receivedByUid: params.actor.uid,
    receivedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax) || 'Staff',
    receivedDepartment: clampStr(params.actor.department, 80) || 'Front Desk',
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

  const moved = params.pkg.storageLocationId !== params.newLocation.id;
  const changed = params.pkg.status !== params.newStatus;
  const action = moved ? 'transferred' : changed ? 'status_changed' : 'notes_updated';
  const summary = [
    params.pkg.packageCode,
    moved ? `Moved ${params.pkg.storageLocationName} -> ${params.newLocation.name}` : `Location unchanged: ${params.newLocation.name}`,
    changed ? `Status: ${params.pkg.status} -> ${params.newStatus}` : `Status: ${params.newStatus}`,
    params.notes?.trim() ? `Notes: ${params.notes.trim()}` : '',
  ].filter(Boolean).join(' | ');
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'package',
    entityId: params.pkg.id,
    action,
    actor: params.actor,
    summary,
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
  const reason = clampStr(params.reason, 200);
  if (!reason) throw new Error('Correction reason is required.');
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

  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'package',
    entityId: params.pkg.id,
    action: 'corrected',
    actor: params.actor,
    summary: `Manager/Admin correction on ${params.pkg.packageCode}: ${clampStr(params.reason, 200)}`,
  });
  sanitized.correctionAuditId = audit.id;
  batch.update(doc(db, 'hotels', params.hotelId, 'packages', params.pkg.id), sanitized);
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/packages/${params.pkg.id}`);
  }
}

export async function disposePackageRecord(params: {
  hotelId: string;
  pkg: PackageRecord;
  status: 'Returned to Sender' | 'Disposed' | 'Donated';
  reason: string;
  actor: EmployeeRecord;
}): Promise<void> {
  const reason = clampStr(params.reason.trim(), 400);
  if (!reason) throw new Error('Disposition reason is required.');
  const batch = writeBatch(db);
  batch.update(doc(db, 'hotels', params.hotelId, 'packages', params.pkg.id), {
    status: params.status,
    dispositionApprovedByUid: params.actor.uid,
    dispositionApprovedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    dispositionApprovedAt: serverTimestamp(),
    dispositionReason: reason,
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId, entityType: 'package', entityId: params.pkg.id,
    action: 'disposition_approved', actor: params.actor,
    summary: `Recorded ${params.status} for ${params.pkg.packageCode}: ${reason.slice(0, 200)}`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);
  await batch.commit();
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
  const signature = validateReleaseSignature(params.releaseSignatureData);
  if (signature) updates.releaseSignatureData = signature;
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
  const dateFound = resolveFoundDate(params.dateFound, todayDateKey());
  const itemCode = `LF-${dateFound.replace(/-/g, '')}-${shortSeq}`;
  const retentionDays =
    params.hotel.categoryRetentionDays?.[params.category] ?? params.hotel.defaultRetentionDays ?? 90;
  const retentionDeadline = addDaysDateKey(dateFound, retentionDays);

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
    foundByName: normalizeFinderName(params.foundByName),
    loggedByUid: params.actor.uid,
    loggedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
    loggedDepartment: clampStr(params.actor.department, 80),
    dateFound,
    locationFound: normalizeFoundLocation(params.locationFound),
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

// Attach one photo at a time, preserving old references even if a legacy image is missing.
export async function attachLostFoundPhoto(params: {
  hotelId: string; itemId: string; media: MediaRef; actor: EmployeeRecord;
}): Promise<MediaRef[]> {
  const {hotelId, itemId, media, actor} = params;
  if (actor.hotelId !== hotelId || actor.status !== 'active') throw new Error('Active property membership required.');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(media.mediaId) || !/^[a-f0-9]{48}$/.test(media.accessToken)) throw new Error('Invalid uploaded photo reference.');
  const ref = doc(db, 'hotels', hotelId, 'lost_found', itemId);
  const auditId = 'photo_' + media.mediaId;
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Found item no longer exists.');
    const item = snapshot.data() as LostFoundItem;
    if (item.hotelId !== hotelId || item.id !== itemId || ['Claimed','Shipped','Donated','Disposed'].includes(item.status)) throw new Error('Photos can only be attached to active found items.');
    if (item.isSensitive && actor.role === 'associate') throw new Error('A manager must attach photos to sensitive items.');
    const previous = item.mediaRefs ?? [];
    if (previous.some(p => p.mediaId === media.mediaId)) return previous;
    if (previous.length >= 5) throw new Error('This item already has five photo references.');
    const next = [media, ...previous];
    const audit = buildAuditLogEntry({hotelId, entityType:'lost_found', entityId:itemId, action:'photo_attached', actor, summary:'Attached photo to ' + item.itemCode + ' (previous photo references preserved)'});
    transaction.update(ref, {mediaRefs:next, updatedAt:serverTimestamp()});
    transaction.set(doc(db,'hotels',hotelId,'audit_logs',auditId), {...audit.data,id:auditId});
    return next;
  });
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

  const moved = params.item.storageLocationId !== params.newLocation.id;
  const changed = params.item.status !== params.newStatus;
  const action = moved ? 'transferred' : changed ? 'status_changed' : 'notes_updated';
  const summary = [
    params.item.itemCode,
    moved ? `Moved ${params.item.storageLocationName} -> ${params.newLocation.name}` : `Location unchanged: ${params.newLocation.name}`,
    changed ? `Status: ${params.item.status} -> ${params.newStatus}` : `Status: ${params.newStatus}`,
    params.notes?.trim() ? `Notes: ${params.notes.trim()}` : '',
  ].filter(Boolean).join(' | ');
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'lost_found',
    entityId: params.item.id,
    action,
    actor: params.actor,
    summary,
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
  const signature = validateReleaseSignature(params.releaseSignatureData);
  if (signature) updates.releaseSignatureData = signature;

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

export async function closeGuestClaim(params: {hotelId: string; claim: GuestClaimReport; reason: string; actor: EmployeeRecord}): Promise<void> {
  const reason = clampStr(params.reason.trim(), 400);
  if (!reason) throw new Error('Closure reason is required.');
  const ref = doc(db, 'hotels', params.hotelId, 'guest_claims', params.claim.id);
  const audit = buildAuditLogEntry({hotelId: params.hotelId, entityType: 'guest_claim', entityId: params.claim.id, action: 'claim_closed', actor: params.actor, summary: 'Closed guest claim: ' + reason.slice(0, 200)});
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const claim = snap.data();
    if (!claim || claim.linkedItemId || !['Open', 'Potential Match'].includes(claim.claimStatus)) throw new Error('Only unmatched open claims can be closed.');
    tx.update(ref, {claimStatus: 'Closed', closureReason: reason, closedByUid: params.actor.uid, closedByName: clampStr(params.actor.displayName, 120), closedAt: serverTimestamp(), updatedAt: serverTimestamp()});
    tx.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);
  });
}

// Claim notes are append-only operational audit entries, not email or SMS sends.
export async function recordClaimFollowup(params: {hotelId:string; claim:GuestClaimReport; kind:string; notes:string; actor:EmployeeRecord}): Promise<void> {
  const kinds = ['Guest contacted','Contact attempted','Pickup arranged','Shipment arranged','Follow-up note'];
  const notes = params.notes.trim();
  if (!kinds.includes(params.kind) || !notes || notes.length > 320) throw new Error('Select an activity and enter notes (up to 320 characters).');
  const ref = doc(db,'hotels',params.hotelId,'guest_claims',params.claim.id);
  const audit = buildAuditLogEntry({hotelId:params.hotelId,entityType:'guest_claim',entityId:params.claim.id,action:'claim_followup',actor:params.actor,summary:params.kind + ': ' + notes});
  await runTransaction(db, async tx => {
    const snap = await tx.get(ref);
    const claim = snap.data();
    if (!claim || claim.hotelId !== params.hotelId || !['Open','Potential Match','Matched'].includes(claim.claimStatus)) throw new Error('This claim is no longer active.');
    tx.set(doc(db,'hotels',params.hotelId,'audit_logs',audit.id),audit.data);
  });
}

export async function reviseClaimMatch(params: {hotelId:string; claim:GuestClaimReport; action:'reopen'|'unlink'; reason:string; actor:EmployeeRecord}): Promise<void> {
  const reason = params.reason.trim();
  if (!reason || reason.length > 250) throw new Error('A reason of 1–250 characters is required.');
  if (!['manager','hotel_admin'].includes(params.actor.role) || params.actor.status !== 'active') throw new Error('Manager or administrator authorization required.');
  const claimRef = doc(db,'hotels',params.hotelId,'guest_claims',params.claim.id);
  const audit = buildAuditLogEntry({hotelId:params.hotelId,entityType:'guest_claim',entityId:params.claim.id,action:params.action === 'reopen'?'claim_reopened':'claim_unlinked',actor:params.actor,summary:(params.action === 'reopen'?'Reopened claim: ':'Removed incorrect match: ')+reason});
  await runTransaction(db, async tx => {
    const snap = await tx.get(claimRef);
    const claim = snap.data();
    if (!claim || claim.hotelId !== params.hotelId) throw new Error('Claim unavailable.');
    if (params.action === 'reopen') {
      if (claim.claimStatus !== 'Closed' || claim.linkedItemId) throw new Error('Only closed unmatched claims can be reopened.');
      tx.update(claimRef,{claimStatus:'Open',closureReason:deleteField(),closedByUid:deleteField(),closedByName:deleteField(),closedAt:deleteField(),lifecycleAuditId:audit.id,updatedAt:serverTimestamp()});
    } else {
      if (claim.claimStatus !== 'Matched' || !claim.linkedItemId) throw new Error('No active match to reverse.');
      const itemRef = doc(db,'hotels',params.hotelId,'lost_found',claim.linkedItemId);
      const item = (await tx.get(itemRef)).data();
      if (!item || item.hotelId !== params.hotelId || item.linkedClaimId !== params.claim.id || !['Claim Pending','Awaiting Shipment','Transferred','Potential Match','Unclaimed'].includes(item.status)) throw new Error('The linked item is no longer eligible for reversal.');
      tx.update(claimRef,{claimStatus:'Open',linkedItemId:deleteField(),lifecycleAuditId:audit.id,updatedAt:serverTimestamp()});
      tx.update(itemRef,{status:'Unclaimed',linkedClaimId:deleteField(),updatedAt:serverTimestamp()});
    }
    tx.set(doc(db,'hotels',params.hotelId,'audit_logs',audit.id),audit.data);
  });
}

export async function linkClaimToFoundItem(params: {
  hotelId: string;
  claim: GuestClaimReport;
  item: LostFoundItem;
  actor: EmployeeRecord;
}): Promise<void> {
  const claimRef = doc(db, 'hotels', params.hotelId, 'guest_claims', params.claim.id);
  const itemRef = doc(db, 'hotels', params.hotelId, 'lost_found', params.item.id);
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId, entityType: 'guest_claim', entityId: params.claim.id,
    action: 'claim_linked', actor: params.actor,
    summary: `Linked guest claim ${params.claim.id} to ${params.item.itemCode}`,
  });
  try {
    await runTransaction(db, async tx => {
      const [claimSnap, itemSnap] = await Promise.all([tx.get(claimRef), tx.get(itemRef)]);
      const claim = claimSnap.data(), item = itemSnap.data();
      if (!claim || !item || claim.hotelId !== params.hotelId || item.hotelId !== params.hotelId
        || claim.linkedItemId || item.linkedClaimId
        || !['Open','Potential Match'].includes(claim.claimStatus)
        || !['Unclaimed','Potential Match','Claim Pending','Transferred'].includes(item.status))
        throw new Error('Claim or item is no longer available for linking. Refresh and review.');
      tx.update(claimRef, {linkedItemId: params.item.id, claimStatus: 'Matched', updatedAt: serverTimestamp()});
      tx.update(itemRef, {linkedClaimId: params.claim.id, status: 'Claim Pending', updatedAt: serverTimestamp()});
      tx.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);
    });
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

async function requestInvitationEmailDelivery(
  hotelId: string,
  inviteId: string,
  gmailAccessToken?: string,
  publicAppUrl?: string
): Promise<InviteDeliveryOutcome> {
  const fallbackUrl = buildInvitationLink(hotelId, inviteId, publicAppUrl);
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return {
      delivered: false,
      status: 'failed',
      error: 'Authentication session is missing. Please sign in again.',
      inviteUrl: fallbackUrl,
    };
  }

  const cleanGmailToken = gmailAccessToken?.trim() ?? '';
  if (!cleanGmailToken) {
    return {
      delivered: false,
      status: 'not_sent',
      error: 'Gmail sending authorization was not provided.',
      inviteUrl: fallbackUrl,
      authRequired: true,
    };
  }

  try {
    const token = await currentUser.getIdToken();
    const res = await fetch('/api/invitations/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Gmail-Access-Token': cleanGmailToken,
      },
      body: JSON.stringify({ hotelId, inviteId }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      delivered?: unknown;
      status?: unknown;
      senderEmail?: unknown;
      messageId?: unknown;
      error?: unknown;
      inviteUrl?: unknown;
    };

    const resolvedUrl =
      typeof data.inviteUrl === 'string' && data.inviteUrl.startsWith('http')
        ? data.inviteUrl
        : fallbackUrl;

    if (
      res.ok &&
      data.delivered === true &&
      data.status === 'sent' &&
      typeof data.messageId === 'string' &&
      data.messageId.length > 0
    ) {
      return {
        delivered: true,
        status: 'sent',
        senderEmail:
          typeof data.senderEmail === 'string' && data.senderEmail.trim()
            ? data.senderEmail.trim().toLowerCase()
            : undefined,
        messageId: data.messageId.slice(0, 200),
        inviteUrl: resolvedUrl,
      };
    }

    const authRequired = res.status === 401 || res.status === 403 || data.status === 'auth_required';
    if (authRequired) {
      clearCachedGmailAccessToken();
    }

    const errMsg =
      typeof data.error === 'string' && data.error.trim()
        ? data.error.trim().slice(0, 400)
        : `Email server returned HTTP ${res.status}.`;

    return {
      delivered: false,
      status: 'failed',
      error: errMsg,
      inviteUrl: resolvedUrl,
      authRequired,
    };
  } catch {
    return {
      delivered: false,
      status: 'failed',
      error: 'Unable to reach the RenTrack email delivery service.',
      inviteUrl: fallbackUrl,
    };
  }
}

async function recordInvitationDeliveryOutcome(params: {
  hotelId: string;
  inviteId: string;
  actor: EmployeeRecord;
  previousAttempts: number;
  delivery: InviteDeliveryOutcome;
  actionName: 'email_sent' | 'email_delivery_failed' | 'invite_resent';
}): Promise<void> {
  const batch = writeBatch(db);
  const nextAttempts = Math.min(1000, Math.max(1, (params.previousAttempts || 0) + 1));
  const inviteRef = doc(db, 'hotels', params.hotelId, 'invites', params.inviteId);

  const updates: Record<string, unknown> = {
    emailDeliveryStatus: params.delivery.status,
    emailAttemptCount: nextAttempts,
    lastEmailAttemptAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.delivery.delivered && params.delivery.messageId) {
    updates.emailSentAt = serverTimestamp();
    updates.emailMessageId = clampStr(params.delivery.messageId, 200);
    if (params.delivery.senderEmail) {
      updates.senderEmail = clampStr(params.delivery.senderEmail, 254);
    }
    updates.emailDeliveryError = '';
  } else {
    updates.emailDeliveryError = clampStr(params.delivery.error || 'Email delivery failed.', 400);
  }

  batch.update(inviteRef, updates);

  const senderSuffix = params.delivery.senderEmail ? ` from ${params.delivery.senderEmail}` : '';
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'employee',
    entityId: params.inviteId,
    action: params.actionName,
    actor: params.actor,
    summary: params.delivery.delivered
      ? `Submitted employee invitation email via Gmail${senderSuffix} (attempt ${nextAttempts})`
      : `Invitation email delivery failed (attempt ${nextAttempts})`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hotels/${params.hotelId}/invites/${params.inviteId}`);
  }
}

export async function inviteEmployeeToHotel(params: {
  hotel: HotelProperty;
  actor: EmployeeRecord;
  email: string;
  displayName?: string;
  role: UserRole;
  department: string;
  existingEmployees?: EmployeeRecord[];
  existingInvites?: EmployeeInvite[];
  gmailAccessToken?: string;
  skipEmailDelivery?: boolean;
  publicAppUrl?: string;
}): Promise<{
  inviteId: string;
  reusedExisting: boolean;
  delivery: InviteDeliveryOutcome;
}> {
  if (params.actor.role !== 'hotel_admin' || params.actor.status !== 'active') {
    throw new Error('Only active Hotel Administrators can send employee invitations.');
  }
  const normalizedEmail = params.email.trim().toLowerCase();
  if (!isValidEmployeeEmail(normalizedEmail)) {
    throw new Error('Please enter a valid employee email address.');
  }

  const activeMatch = params.existingEmployees?.find(
    (emp) => emp.email.trim().toLowerCase() === normalizedEmail && emp.status === 'active'
  );
  if (activeMatch) {
    throw new Error('An active employee account already exists for this email address.');
  }

  const existingPendingInvite = params.existingInvites?.find(
    (inv) => inv.email.trim().toLowerCase() === normalizedEmail && inv.status === 'pending'
  );

  const expiresAt = Timestamp.fromDate(
    new Date(Date.now() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
  );
  const cleanName = clampStr(params.displayName, BLUEPRINT_LIMITS.nameMax);
  const cleanDept = clampStr(params.department, 80) || 'Front Desk';
  const cleanInviterName = clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax);

  const inviteId = existingPendingInvite ? existingPendingInvite.id : makeSafeId('inv');
  const reusedExisting = Boolean(existingPendingInvite);
  const batch = writeBatch(db);

  if (existingPendingInvite) {
    batch.update(doc(db, 'hotels', params.hotel.id, 'invites', inviteId), {
      role: params.role,
      department: cleanDept,
      displayName: cleanName,
      invitedByName: cleanInviterName,
      expiresAt,
      updatedAt: serverTimestamp(),
    });
    const audit = buildAuditLogEntry({
      hotelId: params.hotel.id,
      entityType: 'employee',
      entityId: inviteId,
      action: 'invite_reissued',
      actor: params.actor,
      summary: `Reused pending invitation for ${normalizedEmail} (${params.role}, ${cleanDept})`,
    });
    batch.set(doc(db, 'hotels', params.hotel.id, 'audit_logs', audit.id), audit.data);
  } else {
    batch.set(doc(db, 'hotels', params.hotel.id, 'invites', inviteId), {
      id: inviteId,
      hotelId: params.hotel.id,
      hotelName: params.hotel.name,
      email: normalizedEmail,
      displayName: cleanName,
      role: params.role,
      department: cleanDept,
      status: 'pending',
      invitedByUid: params.actor.uid,
      invitedByName: cleanInviterName,
      expiresAt,
      emailDeliveryStatus: 'not_sent',
      emailAttemptCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const audit = buildAuditLogEntry({
      hotelId: params.hotel.id,
      entityType: 'employee',
      entityId: inviteId,
      action: 'invited',
      actor: params.actor,
      summary: `Created invitation for ${normalizedEmail} as ${params.role} in ${cleanDept}`,
    });
    batch.set(doc(db, 'hotels', params.hotel.id, 'audit_logs', audit.id), audit.data);
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      reusedExisting ? OperationType.UPDATE : OperationType.CREATE,
      `hotels/${params.hotel.id}/invites/${inviteId}`
    );
  }

  const inviteUrl = buildInvitationLink(params.hotel.id, inviteId, params.publicAppUrl);

  if (params.skipEmailDelivery || !params.gmailAccessToken?.trim()) {
    return {
      inviteId,
      reusedExisting,
      delivery: {
        delivered: false,
        status: 'not_sent',
        inviteUrl,
      },
    };
  }

  const delivery = await requestInvitationEmailDelivery(
    params.hotel.id,
    inviteId,
    params.gmailAccessToken,
    params.publicAppUrl
  );

  await recordInvitationDeliveryOutcome({
    hotelId: params.hotel.id,
    inviteId,
    actor: params.actor,
    previousAttempts: existingPendingInvite?.emailAttemptCount ?? 0,
    delivery,
    actionName: delivery.delivered ? 'email_sent' : 'email_delivery_failed',
  });

  return {
    inviteId,
    reusedExisting,
    delivery,
  };
}

export async function resendEmployeeInvitation(params: {
  hotel: HotelProperty;
  actor: EmployeeRecord;
  invite: EmployeeInvite;
  gmailAccessToken?: string;
  skipEmailDelivery?: boolean;
  publicAppUrl?: string;
}): Promise<{ inviteId: string; delivery: InviteDeliveryOutcome }> {
  if (params.actor.role !== 'hotel_admin' || params.actor.status !== 'active') {
    throw new Error('Only active Hotel Administrators can resend employee invitations.');
  }
  if (params.invite.status === 'accepted') {
    throw new Error('This invitation has already been accepted.');
  }
  if (params.invite.status === 'revoked') {
    throw new Error('Revoked invitations cannot be resent. Create a new invitation instead.');
  }

  const freshExpiry = Timestamp.fromDate(
    new Date(Date.now() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000)
  );
  try {
    await updateDoc(doc(db, 'hotels', params.hotel.id, 'invites', params.invite.id), {
      expiresAt: freshExpiry,
      invitedByName: clampStr(params.actor.displayName, BLUEPRINT_LIMITS.nameMax),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `hotels/${params.hotel.id}/invites/${params.invite.id}`
    );
  }

  const inviteUrl = buildInvitationLink(params.hotel.id, params.invite.id, params.publicAppUrl);

  if (params.skipEmailDelivery || !params.gmailAccessToken?.trim()) {
    return {
      inviteId: params.invite.id,
      delivery: {
        delivered: false,
        status: 'not_sent',
        inviteUrl,
      },
    };
  }

  const delivery = await requestInvitationEmailDelivery(
    params.hotel.id,
    params.invite.id,
    params.gmailAccessToken,
    params.publicAppUrl
  );

  await recordInvitationDeliveryOutcome({
    hotelId: params.hotel.id,
    inviteId: params.invite.id,
    actor: params.actor,
    previousAttempts: params.invite.emailAttemptCount ?? 0,
    delivery,
    actionName: 'invite_resent',
  });

  return {
    inviteId: params.invite.id,
    delivery,
  };
}

export async function revokeEmployeeInvitation(params: {
  hotelId: string;
  actor: EmployeeRecord;
  invite: EmployeeInvite;
}): Promise<void> {
  if (params.actor.role !== 'hotel_admin' || params.actor.status !== 'active') {
    throw new Error('Only active Hotel Administrators can revoke employee invitations.');
  }
  if (params.invite.status === 'accepted') {
    throw new Error('Accepted invitations cannot be revoked.');
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'hotels', params.hotelId, 'invites', params.invite.id), {
    status: 'revoked',
    revokedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const audit = buildAuditLogEntry({
    hotelId: params.hotelId,
    entityType: 'employee',
    entityId: params.invite.id,
    action: 'invite_revoked',
    actor: params.actor,
    summary: `Revoked property invitation for ${params.invite.email}`,
  });
  batch.set(doc(db, 'hotels', params.hotelId, 'audit_logs', audit.id), audit.data);

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `hotels/${params.hotelId}/invites/${params.invite.id}`
    );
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
    ...(params.status === 'active' ? { deactivatedAt: deleteField() } : params.target.status === 'active' ? { deactivatedAt: serverTimestamp() } : {}),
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

export function isPlatformOwnerEmail(email?: string | null): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === BOOTSTRAP_PLATFORM_OWNER_EMAIL;
}

export function isUserAuthorizedForLiveOnboarding(params: {
  email?: string | null;
  isPlatformOwner: boolean;
  platformOnboarding: PlatformOnboardingSettings;
  hasExistingLiveAdminMembership: boolean;
}): boolean {
  if (params.isPlatformOwner) return true;
  if (!params.platformOnboarding.liveOnboardingEnabled) {
    return false;
  }
  if (!params.platformOnboarding.requireAdminApprovalForNewHotels) {
    return true;
  }
  if (params.hasExistingLiveAdminMembership) {
    return true;
  }
  const cleanEmail = (params.email ?? '').trim().toLowerCase();
  if (!cleanEmail) return false;
  return params.platformOnboarding.allowedAdminEmails
    .map((e) => e.trim().toLowerCase())
    .includes(cleanEmail);
}

export async function savePlatformOnboardingSettings(params: {
  actorUid: string;
  liveOnboardingEnabled: boolean;
  requireAdminApprovalForNewHotels: boolean;
  allowedAdminEmails: string[];
  subscriptionBillingActive: boolean;
  defaultTrialDays: number;
}): Promise<void> {
  const cleanEmails = Array.from(
    new Set(
      params.allowedAdminEmails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => isValidEmployeeEmail(e))
    )
  ).slice(0, 50);

  const payload = {
    id: 'onboarding',
    liveOnboardingEnabled: Boolean(params.liveOnboardingEnabled),
    requireAdminApprovalForNewHotels: Boolean(params.requireAdminApprovalForNewHotels),
    allowedAdminEmails: cleanEmails,
    subscriptionBillingActive: Boolean(params.subscriptionBillingActive),
    defaultTrialDays: Math.max(1, Math.min(365, Math.round(params.defaultTrialDays || 14))),
    updatedByUid: params.actorUid,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'platform_settings', 'onboarding'), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'platform_settings/onboarding');
  }
}
