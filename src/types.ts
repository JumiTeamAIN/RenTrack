export type UserRole = 'hotel_admin' | 'manager' | 'associate';
export type PlatformRole = 'platform_owner';

export type RecipientType =
  | 'unknown'
  | 'departed_guest'
  | 'guest'
  | 'future_guest'
  | 'employee'
  | 'department'
  | 'group'
  | 'other';

export type CarrierType = 'UPS' | 'FedEx' | 'USPS' | 'DHL' | 'Amazon' | 'Other';

export type PackageCondition = 'Good' | 'Damaged' | 'Wet' | 'Opened' | 'Fragile';

export type PackageStatus =
  | 'Received'
  | 'Awaiting Pickup'
  | 'Transferred'
  | 'Collected'
  | 'Returned to Sender'
  | 'Disposed'
  | 'Donated'
  | 'Exception / Investigation';

export type LostFoundStatus =
  | 'Unclaimed'
  | 'Potential Match'
  | 'Claim Pending'
  | 'Claimed'
  | 'Awaiting Shipment'
  | 'Shipped'
  | 'Pending Disposal'
  | 'Donated'
  | 'Disposed'
  | 'Transferred';

export type GuestClaimStatus = 'Open' | 'Potential Match' | 'Matched' | 'Resolved' | 'Closed';

export type AIModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite' | 'gemini-4-neon';

export type NavTab =
  | 'dashboard'
  | 'packages'
  | 'lost_found'
  | 'search'
  | 'reports'
  | 'settings';

export const BLUEPRINT_LIMITS = {
  idMax: 128,
  nameMax: 120,
  hotelNameMax: 140,
  addressMax: 300,
  recipientNameMax: 160,
  trackingMax: 120,
  notesMax: 1000,
  descriptionMax: 1000,
  summaryMax: 400,
  signatureMax: 60000,
} as const;

export const DEFAULT_DEPARTMENTS = [
  'Front Desk',
  'Housekeeping',
  'Concierge',
  'Receiving',
  'Security',
  'Management',
];

export const DEFAULT_ITEM_CATEGORIES = [
  'Electronics',
  'Clothing',
  'Jewelry',
  'Eyewear',
  'Personal accessories',
  'Bags and luggage',
  'Documents',
  'Keys',
  'Toiletries',
  'Cash and valuables',
  'Other',
];

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  activeHotelId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserMembership {
  hotelId: string;
  hotelName: string;
  role: UserRole;
  department: string;
  status: 'active' | 'deactivated';
  isDemo: boolean;
  joinedAt?: unknown;
}

export interface PlatformOnboardingSettings {
  id: 'onboarding';
  liveOnboardingEnabled: boolean;
  requireAdminApprovalForNewHotels: boolean;
  allowedAdminEmails: string[];
  subscriptionBillingActive: boolean;
  defaultTrialDays: number;
  updatedByUid?: string;
  updatedAt?: unknown;
}

export interface PlatformOwnerRecord {
  uid: string;
  email: string;
  displayName: string;
  role: PlatformRole;
  status: 'active' | 'deactivated';
  grantedByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HotelProperty {
  id: string;
  name: string;
  address: string;
  timezone: string;
  brandColor: string;
  isDemo: boolean;
  ownerUid: string;
  departments: string[];
  itemCategories: string[];
  defaultRetentionDays: number;
  categoryRetentionDays: Record<string, number>;
  signatureRequiredForRelease: boolean;
  notificationEmailEnabled: boolean;
  aiModel: AIModelId;
  aiMonthlyLimit: number;
  aiEnabled: boolean;
  aiUsageMonthKey: string;
  aiUsageCount: number;
  subscriptionTier: 'trial' | 'starter' | 'professional' | 'enterprise';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EmployeeRecord {
  uid: string;
  hotelId: string;
  email: string;
  displayName: string;
  role: UserRole;
  department: string;
  status: 'active' | 'deactivated';
  invitedByUid?: string;
  inviteId?: string;
  deactivatedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type InviteEmailDeliveryStatus =
  | 'not_sent'
  | 'sent'
  | 'failed'
  | 'not_configured';

export interface EmployeeInvite {
  id: string;
  hotelId: string;
  hotelName: string;
  email: string;
  displayName?: string;
  role: UserRole;
  department: string;
  status: 'pending' | 'accepted' | 'revoked';
  invitedByUid: string;
  invitedByName?: string;
  expiresAt?: unknown;
  acceptedAt?: unknown;
  revokedAt?: unknown;
  emailDeliveryStatus?: InviteEmailDeliveryStatus;
  emailAttemptCount?: number;
  lastEmailAttemptAt?: unknown;
  emailSentAt?: unknown;
  emailMessageId?: string;
  senderEmail?: string;
  emailDeliveryError?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StorageLocation {
  id: string;
  hotelId: string;
  name: string;
  code: string;
  zone: string;
  isRestricted: boolean;
  active: boolean;
  qrPayload: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MediaRef {
  mediaId: string;
  accessToken: string;
}

export interface PackageRecord {
  id: string;
  hotelId: string;
  packageCode: string;
  recipientName: string;
  recipientType: RecipientType;
  roomNumber?: string;
  trackingNumber?: string;
  trackingNormalized?: string;
  carrier: CarrierType;
  senderOrMerchant?: string;
  deliveryInfo?: string;
  packageCount: number;
  condition: PackageCondition;
  notes?: string;
  storageLocationId: string;
  storageLocationName: string;
  status: PackageStatus;
  aiExtracted: boolean;
  aiConfidenceNotes?: string;
  barcodeDetected: boolean;
  mediaId?: string;
  mediaAccessToken?: string;
  staticSamplePath?: string;
  receivedByUid: string;
  receivedByName: string;
  receivedDepartment: string;
  receivedDateKey: string;
  releasedByUid?: string;
  releasedByName?: string;
  releasedToName?: string;
  dispositionApprovedByUid?: string;
  dispositionApprovedByName?: string;
  dispositionApprovedAt?: unknown;
  dispositionReason?: string;
  releaseVerification?: string;
  releaseSignatureData?: string;
  releasedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LostFoundItem {
  id: string;
  hotelId: string;
  itemCode: string;
  category: string;
  itemType: string;
  color?: string;
  brand?: string;
  distinguishingCharacteristics?: string;
  description: string;
  keywords: string[];
  isSensitive: boolean;
  foundByName: string;
  loggedByUid: string;
  loggedByName: string;
  loggedDepartment: string;
  dateFound: string;
  timeFound?: string;
  locationFound: string;
  roomNumber?: string;
  storageLocationId: string;
  storageLocationName: string;
  condition?: string;
  additionalDetails?: string;
  notes?: string;
  specialHandling?: string;
  status: LostFoundStatus;
  mediaRefs: MediaRef[];
  staticSamplePath?: string;
  retentionDays: number;
  retentionDeadline: string;
  linkedClaimId?: string;
  releasedByUid?: string;
  releasedByName?: string;
  releasedToName?: string;
  releaseVerificationMethod?: string;
  releaseMethod?: string;
  releaseSignatureData?: string;
  releasedAt?: unknown;
  dispositionApprovedByUid?: string;
  dispositionApprovedByName?: string;
  dispositionApprovedAt?: unknown;
  dispositionReason?: string;
  dispositionMethod?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GuestClaimReport {
  id: string;
  hotelId: string;
  guestName: string;
  contactInfo: string;
  itemDescription: string;
  approximateDateLost: string;
  suspectedLocation?: string;
  additionalCharacteristics?: string;
  claimStatus: GuestClaimStatus;
  closureReason?: string;
  closedByUid?: string;
  closedByName?: string;
  closedAt?: unknown;
  linkedItemId?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogEntry {
  id: string;
  hotelId: string;
  entityType: 'package' | 'lost_found' | 'guest_claim' | 'storage_location' | 'employee' | 'hotel' | 'ai_usage';
  entityId: string;
  action: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  actorDepartment: string;
  summary: string;
  createdAt?: unknown;
}
