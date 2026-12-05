import { matchesFoundMetric } from '../lib/dashboardFilters';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FlaskConical,
  LayoutGrid,
  Link2,
  List,
  Lock,
  PlusCircle,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { analyzeFoundItemWithAI } from '../lib/aiClient';
import { canReviewClaim, isAvailableClaimItem, rankClaimMatches } from '../lib/claimMatches';
import { UNKNOWN_FINDER, normalizeFinderName, UNKNOWN_LOCATION, normalizeFoundLocation, resolveFoundDate, parseFoundDate } from '../lib/foundRoomLabel';
import { DEMO_SAMPLE_ASSETS } from '../lib/demoData';
import { addDaysDateKey, formatShortDateTime, getFriendlyErrorMessage, todayDateKey } from '../lib/firebase';
import {
  approveItemDisposition,
  attachLostFoundPhoto,
  createGuestClaimReport,
  createLostFoundItem,
  linkClaimToFoundItem,
  closeGuestClaim,
  recordClaimFollowup,
  reviseClaimMatch,
  releaseLostFoundItem,
  transferLostFoundLocation,
} from '../lib/hotelService';
import {
  compressImageSource,
  uploadPrivateMedia,
  type CompressedImage,
} from '../lib/imageUtils';
import type {
  AuditLogEntry,
  EmployeeRecord,
  GuestClaimReport,
  HotelProperty,
  LostFoundItem,
  LostFoundStatus,
  MediaRef,
  StorageLocation,
  UserRole,
} from '../types';
import { CameraCaptureModal } from './CameraCaptureModal';
import { PrivateImage } from './PrivateImage';
import { SignaturePad } from './SignaturePad';

interface LostFoundViewProps {
  hotel: HotelProperty;
  employee: EmployeeRecord;
  effectiveRole: UserRole;
  items: LostFoundItem[];
  claims: GuestClaimReport[];
  auditLogs?: AuditLogEntry[];
  storageLocations: StorageLocation[];
  openLogSignal: number;
  dashboardMetric?: string;
  simulateOutage: boolean;
}

const LF_STATUSES: LostFoundStatus[] = [
  'Unclaimed',
  'Potential Match',
  'Claim Pending',
  'Claimed',
  'Awaiting Shipment',
  'Shipped',
  'Pending Disposal',
  'Donated',
  'Disposed',
  'Transferred',
];

export const LostFoundView: React.FC<LostFoundViewProps> = ({
  hotel,
  employee,
  effectiveRole,
  items,
  claims,
  auditLogs = [],
  storageLocations,
  openLogSignal,
  dashboardMetric,
  simulateOutage,
}) => {
  const [subTab, setSubTab] = useState<'inventory' | 'claims'>('inventory');
  const [viewMode, setViewMode] = useState<'gallery' | 'table'>('gallery');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState(['unclaimed','retention','attention'].includes(dashboardMetric ?? '') ? dashboardMetric! : 'open');

  // Log Found Item modal
  const [logOpen, setLogOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photos, setPhotos] = useState<CompressedImage[]>([]);
  const [samplePath, setSamplePath] = useState('');
  const [analyzingAI, setAnalyzingAI] = useState(false);
  const [aiFailed, setAiFailed] = useState(false);
  const analysisInFlightRef = useRef(false);
  const analysisGenerationRef = useRef(0);
  const [aiMessage, setAiMessage] = useState<string | null>(null);

  const [category, setCategory] = useState(hotel.itemCategories[0] ?? 'Other');
  const [itemType, setItemType] = useState('');
  const [color, setColor] = useState('');
  const [brand, setBrand] = useState('');
  const [characteristics, setCharacteristics] = useState('');
  const [description, setDescription] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [isSensitive, setIsSensitive] = useState(false);
  const [specialHandling, setSpecialHandling] = useState('');
  const [foundByName, setFoundByName] = useState(UNKNOWN_FINDER);
  const finderEditedRef = useRef(false);
  const [finderSuggested, setFinderSuggested] = useState(false);
  const [dateFound, setDateFound] = useState(todayDateKey());
  const dateEditedRef = useRef(false);
  const [dateSuggested, setDateSuggested] = useState(false);
  const [timeFound, setTimeFound] = useState('');
  const [locationFound, setLocationFound] = useState(UNKNOWN_LOCATION);
  const [roomNumber, setRoomNumber] = useState('');
  const locationEditedRef = useRef(false);
  const [storageLocationId, setStorageLocationId] = useState('');
  const [condition, setCondition] = useState('Good');
  const [notes, setNotes] = useState('');
  const [submittingItem, setSubmittingItem] = useState(false);
  const [saveStage, setSaveStage] = useState('');
  const [logError, setLogError] = useState<string | null>(null);

  // Guest Claim modal
  const [claimOpen, setClaimOpen] = useState(false);
  const [reviewClaimId, setReviewClaimId] = useState<string | null>(null);
  const [claimHistory, setClaimHistory] = useState(false);
  const [closureReason, setClosureReason] = useState('');
  const [closureCategory, setClosureCategory] = useState('Guest found item independently');
  const [followupKind, setFollowupKind] = useState('Guest contacted');
  const [followupNotes, setFollowupNotes] = useState('');
  const [lifecycleReason, setLifecycleReason] = useState('');
  const [claimNotice, setClaimNotice] = useState('');
  const [closureBusy, setClosureBusy] = useState(false);
  const [closureError, setClosureError] = useState('');
  const activeClaims = claims.filter(c => !['Closed', 'Resolved'].includes(c.claimStatus));
  const visibleClaims = claimHistory ? claims.filter(c => ['Closed', 'Resolved'].includes(c.claimStatus)) : activeClaims;
  const reviewClaim = claims.find(c => c.id === reviewClaimId && c.hotelId === hotel.id);
  const reviewItem = items.find(i => i.id === reviewClaim?.linkedItemId && i.hotelId === hotel.id);
  const canReviseClaim = effectiveRole !== 'associate' && employee.role !== 'associate';
  const claimActivity = auditLogs.filter(a => a.hotelId === hotel.id && a.entityType === 'guest_claim' && a.entityId === reviewClaimId);
  const claimMatches = useMemo(() => reviewClaim ? rankClaimMatches(reviewClaim, items, hotel.id) : [], [reviewClaim, items, hotel.id]);
  const [guestName, setGuestName] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [claimDescription, setClaimDescription] = useState('');
  const [approxDateLost, setApproxDateLost] = useState(todayDateKey());
  const [suspectedLocation, setSuspectedLocation] = useState('');
  const [claimExtra, setClaimExtra] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  // Detail Drawer
  const [selectedItem, setSelectedItem] = useState<LostFoundItem | null>(null);
  const itemClaim = claims.find(c => c.hotelId === hotel.id && c.id === selectedItem?.linkedClaimId);
  const eligibleClaims = claims.filter(c => c.hotelId === hotel.id && canReviewClaim(c));
  const [drawerTab, setDrawerTab] = useState<'details' | 'transfer' | 'release' | 'disposition' | 'link'>('details');
  const [transferLocId, setTransferLocId] = useState('');
  const [transferStatus, setTransferStatus] = useState<LostFoundStatus>('Transferred');
  const [transferNotes, setTransferNotes] = useState('');

  const [releasedToName, setReleasedToName] = useState('');
  const [verificationMethod, setVerificationMethod] = useState('Photo ID & Item Description Verified');
  const [releaseMethod, setReleaseMethod] = useState('In-Person Front Desk Pickup');
  const [releaseSig, setReleaseSig] = useState('');
  const [releaseStatus, setReleaseStatus] = useState<'Claimed' | 'Shipped'>('Claimed');

  const [dispStatus, setDispStatus] = useState<'Donated' | 'Disposed'>('Donated');
  const [dispMethod, setDispMethod] = useState('Local Charity Partner');
  const [dispReason, setDispReason] = useState('Retention period elapsed with no guest claim');

  const [selectedClaimIdToLink, setSelectedClaimIdToLink] = useState('');
  const [drawerBusy, setDrawerBusy] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [attachmentMessage, setAttachmentMessage] = useState('');
  const attachmentBusyRef = useRef(false);
  const pendingAttachmentRef = useRef<{hotelId:string; itemId:string; media:MediaRef} | null>(null);

  const activeLocations = useMemo(
    () => storageLocations.filter((l) => l.active),
    [storageLocations]
  );

  useEffect(() => {
    if (openLogSignal > 0) {
      resetLogForm();
      setLogOpen(true);
    }
  }, [openLogSignal]);

  useEffect(() => {
    if (!storageLocationId && activeLocations.length > 0) {
      setStorageLocationId(activeLocations[0].id);
    }
  }, [activeLocations, storageLocationId]);

  const resetLogForm = () => {
    analysisGenerationRef.current += 1;
    analysisInFlightRef.current = false;
    setPhotos([]);
    setSamplePath('');
    setAnalyzingAI(false);
    setAiFailed(false);
    setAiMessage(null);
    setCategory(hotel.itemCategories[0] ?? 'Other');
    setItemType('');
    setColor('');
    setBrand('');
    setCharacteristics('');
    setDescription('');
    setKeywordsText('');
    setIsSensitive(false);
    setSpecialHandling('');
    setFoundByName(UNKNOWN_FINDER);
    finderEditedRef.current = false;
    setFinderSuggested(false);
    setDateFound(todayDateKey());
    dateEditedRef.current = false;
    setDateSuggested(false);
    setTimeFound('');
    setLocationFound(UNKNOWN_LOCATION);
    setRoomNumber('');
    locationEditedRef.current = false;
    setStorageLocationId(activeLocations[0]?.id ?? '');
    setCondition('Good');
    setNotes('');
    setLogError(null);
  };

  const analyzePhotos = async (nextPhotos: CompressedImage[], isRetry = false) => {
    if (analysisInFlightRef.current || !nextPhotos.length) return;
    analysisInFlightRef.current = true;
    const generation = ++analysisGenerationRef.current;
    setAnalyzingAI(true);
    setAiFailed(false);
    setAiMessage(null);
    try {
      const result = await analyzeFoundItemWithAI({
        hotel,
        images: nextPhotos.map((p) => ({ base64: p.base64, mimeType: p.mimeType })),
        simulateOutage,
        idempotencyKey: `${hotel.id}_lf_${nextPhotos.map((p) => p.bytes).join('_')}`,
      });

      if (generation !== analysisGenerationRef.current) return;
      if (!isRetry || !itemType.trim()) setCategory(result.category);
      setItemType((current) => isRetry && current.trim() ? current : result.itemType);
      setColor((current) => isRetry && current.trim() ? current : result.color);
      setBrand((current) => isRetry && current.trim() ? current : result.visibleBrand);
      setCharacteristics((current) => isRetry && current.trim() ? current : result.distinguishingCharacteristics);
      setDescription((current) => isRetry && current.trim() ? current : result.summary);
      setKeywordsText((current) => isRetry && current.trim() ? current : result.keywords.join(', '));
      if (!finderEditedRef.current && result.tagExtractionAvailable !== false) {
        const suggestion = result.foundByName?.trim();
        setFoundByName(normalizeFinderName(suggestion));
        setFinderSuggested(Boolean(suggestion));
      }
      const roomDetected = Boolean(result.roomNumber && result.locationFound);
      if (!locationEditedRef.current && result.tagExtractionAvailable !== false) {
        setRoomNumber(result.roomNumber || '');
        setLocationFound(normalizeFoundLocation(result.locationFound));
      }
      if (!dateEditedRef.current && result.tagExtractionAvailable !== false) {
        const today = todayDateKey();
        const suggested = parseFoundDate(result.dateFound);
        setDateFound(resolveFoundDate(suggested, today));
        setDateSuggested(Boolean(suggested && suggested <= today));
      }
      if (result.isSensitiveDocumentOrValuable) {
        setIsSensitive(true);
        setSpecialHandling(
          result.sensitiveReason ||
            'Restricted sensitive item: store in Valuables Safe and verify government ID.'
        );
        const safeLoc = activeLocations.find((l) => l.isRestricted);
        if (safeLoc) setStorageLocationId(safeLoc.id);
      }
      setAiMessage(result.tagExtractionAvailable === false ? `AI item description generated (${result.modelUsed}). Handwritten tag extraction is temporarily unavailable; verify and enter location, finder, and date details manually.` : `AI description generated (${result.modelUsed}). ${roomDetected ? 'Room tag detected; verify the room and location before saving. ' : ''}Edit any field before saving.`);
    } catch (aiErr) {
      if (generation !== analysisGenerationRef.current) return;
      setAiFailed(true);
      setAiMessage(
        getFriendlyErrorMessage(aiErr, 'AI analysis unavailable. Describe the item manually.')
      );
    } finally {
      if (generation === analysisGenerationRef.current) {
        analysisInFlightRef.current = false;
        setAnalyzingAI(false);
      }
    }
  };

  const addAndAnalyzePhoto = async (source: File | Blob | string, demoPath = '') => {
    if (analysisInFlightRef.current || submittingItem) return;
    setLogError(null);
    if (photos.length >= 3 && !demoPath) {
      setLogError('Maximum of 3 photos per found item.');
      return;
    }

    try {
      const compressed = await compressImageSource(source, 1280, 0.78);
      const nextPhotos = demoPath ? [compressed] : [...photos, compressed].slice(0, 3);
      setPhotos(nextPhotos);
      if (demoPath) setSamplePath(demoPath);

      await analyzePhotos(nextPhotos);
    } catch (err) {
      setLogError(getFriendlyErrorMessage(err, 'Unable to load the selected photo.'));
    }
  };

  const handleSaveFoundItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingItem) return;
    setLogError(null);

    if (!itemType.trim() || !description.trim()) {
      setLogError('Item type and description are required.');
      return;
    }
    const chosenLoc = activeLocations.find((l) => l.id === storageLocationId);
    if (!chosenLoc) {
      setLogError('Select a storage location.');
      return;
    }

    analysisGenerationRef.current += 1;
    analysisInFlightRef.current = false;
    setAnalyzingAI(false);
    setSubmittingItem(true);
    let stage = 'Uploading photos';
    setSaveStage(stage);
    try {
      const mediaRefs: MediaRef[] = [];
      if (!samplePath) {
        for (const p of photos) {
          const uploaded = await uploadPrivateMedia(hotel.id, p);
          mediaRefs.push(uploaded);
        }
      }

      const keywords = keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean);

      stage = 'Saving inventory record';
      setSaveStage(stage);
      await createLostFoundItem({
        hotel,
        actor: employee,
        category,
        itemType,
        color,
        brand,
        distinguishingCharacteristics: characteristics,
        description,
        keywords,
        isSensitive,
        foundByName: normalizeFinderName(foundByName),
        dateFound: resolveFoundDate(dateFound, todayDateKey()),
        timeFound,
        locationFound: normalizeFoundLocation(locationFound),
        roomNumber,
        storageLocation: chosenLoc,
        condition,
        notes,
        specialHandling,
        mediaRefs,
        staticSamplePath: samplePath || undefined,
      });

      setLogOpen(false);
      resetLogForm();
    } catch (err) {
      setLogError(`${stage} failed. ${getFriendlyErrorMessage(err, 'Unable to save found item record right now.')}`);
    } finally {
      setSubmittingItem(false);
      setSaveStage('');
    }
  };

  const today = todayDateKey();
  const soon = addDaysDateKey(today, 14);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'open') {
        if (['Claimed', 'Shipped', 'Donated', 'Disposed'].includes(item.status)) return false;
      } else if (statusFilter === 'retention' || statusFilter === 'unclaimed' || statusFilter === 'attention') {
        if (!matchesFoundMetric(item, statusFilter, today, soon)) return false;
      } else if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }

      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;

      if (q) {
        const hay = [
          item.itemCode,
          item.itemType,
          item.category,
          item.color,
          item.brand,
          item.description,
          item.locationFound,
          item.roomNumber,
          ...item.keywords,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, categoryFilter, statusFilter, today, soon]);

  const openClaimReview = (claim: GuestClaimReport) => {
    setSelectedItem(null); setClosureReason(''); setClosureError(''); setClosureCategory('Guest found item independently'); setFollowupNotes(''); setFollowupKind('Guest contacted'); setLifecycleReason(''); setClaimNotice(''); setReviewClaimId(claim.id);
  };
  const openDrawer = (item: LostFoundItem) => {
    if (attachmentBusyRef.current) return;
    setAttachmentMessage('');
    pendingAttachmentRef.current = null;
    setSelectedItem(item);
    setDrawerTab('details');
    setTransferLocId(item.storageLocationId);
    setTransferStatus('Transferred');
    setTransferNotes(item.notes ?? '');
    setReleasedToName('');
    setVerificationMethod('Photo ID & Item Description Verified');
    setReleaseMethod('In-Person Front Desk Pickup');
    setReleaseSig('');
    setReleaseStatus('Claimed');
    setDispStatus('Donated');
    setDispMethod('Local Charity Partner');
    setDispReason('Retention period elapsed with no guest claim');
    setSelectedClaimIdToLink('');
    setDrawerError(null);
  };

  const attachPhoto = async (file?: File) => {
    if (!selectedItem || drawerBusy || attachmentBusyRef.current) return;
    const itemId = selectedItem.id;
    if (selectedItem.hotelId !== hotel.id || isTerminalItem(selectedItem.status)
      || (selectedItem.isSensitive && effectiveRole === 'associate') || (selectedItem.mediaRefs?.length ?? 0) >= 5) return;
    attachmentBusyRef.current = true;
    setDrawerBusy(true);
    setDrawerError(null);
    setAttachmentMessage('');
    try {
      let pending = pendingAttachmentRef.current;
      if (file) {
        setAttachmentMessage('Uploading photograph…');
        const compressed = await compressImageSource(file, 1280, 0.78);
        const media = await uploadPrivateMedia(hotel.id, compressed);
        pending = {hotelId:hotel.id,itemId,media};
        pendingAttachmentRef.current = pending;
      }
      if (!pending || pending.hotelId !== hotel.id || pending.itemId !== itemId) throw new Error('Select a photograph first.');
      setAttachmentMessage('Attaching photograph to inventory…');
      const refs = await attachLostFoundPhoto({hotelId:hotel.id,itemId,media:pending.media,actor:employee});
      pendingAttachmentRef.current = null;
      setSelectedItem(current => current?.id === itemId && current.hotelId === hotel.id ? {...current,mediaRefs:refs} : current);
      setAttachmentMessage('Photograph attached successfully.');
    } catch (error) {
      setAttachmentMessage('');
      setDrawerError(getFriendlyErrorMessage(error,'Unable to attach photo. Please retry.'));
    } finally {
      attachmentBusyRef.current = false;
      setDrawerBusy(false);
    }
  };

  const canApproveDisposition =
    !selectedItem?.isSensitive || effectiveRole === 'hotel_admin' || effectiveRole === 'manager';

  const isTerminalItem = (status: LostFoundStatus) =>
    ['Claimed', 'Shipped', 'Donated', 'Disposed'].includes(status);

  const canViewSensitiveMedia =
    !selectedItem?.isSensitive ||
    effectiveRole === 'hotel_admin' ||
    effectiveRole === 'manager';

  const handleSaveClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingClaim) return;
    setClaimError(null);
    setSubmittingClaim(true);
    try {
      const claimId = await createGuestClaimReport({
        hotelId: hotel.id,
        actor: employee,
        guestName,
        contactInfo,
        itemDescription: claimDescription,
        approximateDateLost: approxDateLost,
        suspectedLocation,
        additionalCharacteristics: claimExtra,
      });
      setClaimOpen(false);
      setSubTab('claims');
      setReviewClaimId(claimId);
      setGuestName('');
      setContactInfo('');
      setClaimDescription('');
      setSuspectedLocation('');
      setClaimExtra('');
    } catch (err) {
      setClaimError(getFriendlyErrorMessage(err, 'Unable to save guest claim report right now.'));
    } finally {
      setSubmittingClaim(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">
            Lost &amp; Found Management
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Visual inventory, AI item cataloging, guest claims, and retention governance.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setClaimOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 min-h-[44px] whitespace-nowrap"
          >
            <span>Log Guest Claim</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetLogForm();
              setLogOpen(true);
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 min-h-[44px] whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4" />
            <span>Log Found Item</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation: Found Inventory vs Guest Claims */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('inventory')}
            className={`px-4 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
              subTab === 'inventory' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Found Inventory ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('claims')}
            className={`px-4 py-2 rounded-md text-xs font-semibold min-h-[36px] ${
              subTab === 'claims' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Guest Claim Reports ({activeClaims.length})
          </button>
        </div>

        {subTab === 'inventory' && (
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('gallery')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                viewMode === 'gallery' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Gallery</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Table</span>
            </button>
          </div>
        )}
      </div>

      {subTab === 'inventory' ? (
        <>
          {/* Filter Bar */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by keyword, item ID, color, brand, or location found..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter by item category"
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-slate-50 min-h-[44px]"
              >
                <option value="all">All Categories</option>
                {hotel.itemCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by status"
                className="px-3 py-2 rounded-lg border border-slate-200 text-xs bg-slate-50 min-h-[44px]"
              >
                <option value="open">All Open Items</option>
                <option value="unclaimed">Unclaimed / Match Pending</option>
                <option value="attention">Needs Attention</option>
                <option value="retention">Approaching / Past Retention</option>
                <option value="all">All Statuses</option>
                {LF_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
              <div className="text-sm font-medium text-slate-800">No found items match this view</div>
              <p className="text-xs text-slate-500">
                Try clearing filters or log a newly discovered item.
              </p>
            </div>
          ) : viewMode === 'gallery' ? (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredItems.map((item) => {
                const firstRef = item.mediaRefs?.[0];
                const isDue =
                  !isTerminalItem(item.status) && item.retentionDeadline <= soon;
                const hidePreview =
                  item.isSensitive &&
                  effectiveRole === 'associate';

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openDrawer(item)}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden text-left hover:border-slate-300 transition-colors flex flex-col"
                  >
                    <PrivateImage
                      hotelId={hotel.id}
                      mediaId={firstRef?.mediaId}
                      accessToken={firstRef?.accessToken}
                      staticSamplePath={item.staticSamplePath}
                      restricted={hidePreview}
                      alt={item.itemType}
                      className="w-full h-48 object-cover border-b border-slate-100"
                    />
                    <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono text-slate-500 tabular-nums">
                            {item.itemCode}
                          </span>
                          <span
                            className={`font-semibold ${
                              item.status === 'Claimed' || item.status === 'Shipped'
                                ? 'text-emerald-700'
                                : isDue
                                  ? 'text-amber-700'
                                  : 'text-teal-700'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 font-display">
                          {item.itemType}
                        </h3>
                        <p className="text-xs text-slate-600 line-clamp-2">{item.description}</p>
                      </div>
                      <div className="pt-2 border-t border-slate-100 text-xs text-slate-500 space-y-0.5">
                        <div>
                          {item.category} · {item.locationFound}
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Stored: {item.storageLocationName}</span>
                          {isDue && (
                            <span className="text-amber-700 font-semibold">
                              Due {item.retentionDeadline}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="py-3 px-4">Item &amp; Code</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Found</th>
                    <th className="py-3 px-4">Storage</th>
                    <th className="py-3 px-4">Retention Due</th>
                    <th className="py-3 px-4">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredItems.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => openDrawer(item)}
                      className="hover:bg-slate-50 cursor-pointer"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">{item.itemType}</div>
                        <div className="text-xs text-slate-500 font-mono">{item.itemCode}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700">{item.category}</td>
                      <td className="py-3.5 px-4 text-xs text-slate-700">
                        {item.dateFound} · {item.locationFound}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700">
                        {item.storageLocationName}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-slate-700">
                        {item.retentionDeadline}
                      </td>
                      <td className="py-3.5 px-4 text-xs font-semibold text-teal-700">
                        {item.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        /* Guest Claim Reports Tab */
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 flex gap-2 border-b"><button type="button" aria-pressed={!claimHistory} onClick={() => setClaimHistory(false)} className={`px-3 py-2 rounded-lg border text-sm ${!claimHistory ? 'bg-teal-50' : ''}`}>Active ({activeClaims.length})</button><button type="button" aria-pressed={claimHistory} onClick={() => setClaimHistory(true)} className={`px-3 py-2 rounded-lg border text-sm ${claimHistory ? 'bg-teal-50' : ''}`}>History ({claims.length-activeClaims.length})</button></div>
          {visibleClaims.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No claims in this view.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {visibleClaims.map((claim) => {
                const linkedItem = items.find((i) => i.id === claim.linkedItemId && i.hotelId === hotel.id);
                const matches = rankClaimMatches(claim, items, hotel.id);
                return (
                  <div
                    key={claim.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-slate-900 text-sm">
                          {claim.guestName}
                        </span>
                        <span>·</span>
                        <span>Lost {claim.approximateDateLost}</span>
                        {claim.suspectedLocation && (
                          <>
                            <span>·</span>
                            <span>{claim.suspectedLocation}</span>
                          </>
                        )}
                      </div>
                      <p className="text-sm text-slate-700">{claim.itemDescription}</p>
                      <div className="text-xs text-slate-500">
                        Contact: {claim.contactInfo} · Logged by {claim.createdByName}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-semibold text-teal-700">
                        {claim.claimStatus}
                      </span>
                      {matches.length > 0 && <span className="text-xs text-amber-800 font-semibold">{matches.length} possible match{matches.length === 1 ? '' : 'es'}</span>}
                      <button type="button" onClick={() => openClaimReview(claim)} className="px-3 py-2 rounded-lg border border-teal-300 text-sm font-semibold text-teal-800 min-h-[44px] hover:bg-teal-50">{['Closed','Resolved'].includes(claim.claimStatus) ? 'View history' : 'Review Claim'}</button>
                      {linkedItem && (
                        <button
                          type="button"
                          onClick={() => openDrawer(linkedItem)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-800 hover:bg-slate-50"
                        >
                          View {linkedItem.itemCode}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {reviewClaim && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60">
          <section role="dialog" aria-modal="true" aria-label="Guest claim review" className="w-full max-w-xl h-full overflow-y-auto bg-white border-l border-slate-200">
            <header className="sticky top-0 bg-white z-10 p-5 border-b flex justify-between items-center">
              <div><h2 className="font-bold text-slate-900">Guest Claim Review</h2><p className="text-xs text-slate-500">{reviewClaim.guestName} · {reviewClaim.claimStatus}</p></div>
              <button type="button" aria-label="Close claim review" onClick={() => setReviewClaimId(null)} className="p-3"><X className="w-5 h-5"/></button>
            </header>
            <div className="p-5 space-y-5">
              <div className="rounded-xl border border-slate-200 p-4 space-y-2 text-sm">
                <p><strong>Reported item:</strong> {reviewClaim.itemDescription}</p>
                <p><strong>Lost date:</strong> {reviewClaim.approximateDateLost}</p>
                <p><strong>Location:</strong> {reviewClaim.suspectedLocation || 'Unknown'}</p>
                <p><strong>Additional details:</strong> {reviewClaim.additionalCharacteristics || 'Not provided'}</p>
                <p><strong>Contact:</strong> {reviewClaim.contactInfo}</p>
                <p><strong>Logged by:</strong> {reviewClaim.createdByName}</p>
              </div>
              {reviewClaim.claimStatus === 'Closed' && <div className="rounded-xl border p-4 text-sm space-y-2"><p><strong>Closed by:</strong> {reviewClaim.closedByName || 'Not recorded'}</p><p><strong>Closed at:</strong> {formatShortDateTime(reviewClaim.closedAt)}</p><p><strong>Reason:</strong> {reviewClaim.closureReason || 'Not recorded'}</p></div>}
              {!reviewClaim.linkedItemId && ['Open','Potential Match'].includes(reviewClaim.claimStatus) && (
                <form className="rounded-xl border border-slate-200 p-4 space-y-3" onSubmit={async e => {
                  e.preventDefault();
                  if (closureBusy || !closureReason.trim()) return;
                  setClosureBusy(true); setClosureError('');
                  try { await closeGuestClaim({hotelId: hotel.id, claim: reviewClaim, reason: closureCategory + ': ' + closureReason, actor: employee}); setReviewClaimId(null); }
                  catch (err) { setClosureError(getFriendlyErrorMessage(err,'Unable to close claim.')); }
                  finally {setClosureBusy(false);}
                }}>
                  <h3 className="font-semibold">Close claim without a match</h3>
                  <p className="text-xs text-slate-600">Use if the item was not located, the guest withdrew the claim, or the report was entered in error. History is preserved.</p>
                  <label className="block text-sm">Closure reason<select value={closureCategory} onChange={e=>setClosureCategory(e.target.value)} className="block w-full border rounded-lg p-2">{['Guest found item independently','Guest withdrew claim','Item not located','Duplicate report','Report entered in error','Other'].map(v=><option key={v}>{v}</option>)}</select></label>
                  <label className="block text-sm">Closure notes (required)<textarea required maxLength={320} value={closureReason} onChange={e => setClosureReason(e.target.value)} className="block w-full border rounded-lg p-2 mt-1" /></label>
                  {closureError && <p role="alert" className="text-sm text-red-700">{closureError}</p>}
                  <button type="submit" disabled={closureBusy || !closureReason.trim()} className="w-full rounded-lg bg-teal-700 text-white p-3 disabled:opacity-50">{closureBusy ? 'Closing...' : 'Close claim'}</button>
                </form>
              )}
              {claimNotice && <p role="status" className="text-sm text-teal-800">{claimNotice}</p>}
              {reviewClaim.linkedItemId && <section className="rounded-xl border p-4 space-y-3 text-sm">
                <h3 className="font-semibold">Linked found item</h3>
                {reviewItem ? <><p>{reviewItem.itemType} · {reviewItem.itemCode}</p><p>{reviewItem.status} · {reviewItem.storageLocationName}</p>
                  <button type="button" disabled={closureBusy} onClick={()=>{setReviewClaimId(null);openDrawer(reviewItem);}} className="underline text-teal-800">View found item</button>
                  {reviewClaim.claimStatus==='Matched' && !isTerminalItem(reviewItem.status) && <button type="button" disabled={closureBusy} onClick={()=>{setReviewClaimId(null);openDrawer(reviewItem);setReleasedToName(reviewClaim.guestName);setDrawerTab('release');}} className="block w-full rounded-lg bg-teal-700 text-white p-3">Release item to guest</button>}
                </> : <p>Linked record unavailable. Ask a manager to review.</p>}
              </section>}
              {['Open','Potential Match','Matched'].includes(reviewClaim.claimStatus) && <form className="rounded-xl border p-4 space-y-3" onSubmit={async e=>{e.preventDefault(); if(closureBusy || !followupNotes.trim())return; setClosureBusy(true);setClosureError('');setClaimNotice('');try{await recordClaimFollowup({hotelId:hotel.id,claim:reviewClaim,kind:followupKind,notes:followupNotes,actor:employee});setFollowupNotes('');setClaimNotice('Follow-up recorded.');}catch(err){setClosureError(getFriendlyErrorMessage(err,'Unable to record follow-up.'));}finally{setClosureBusy(false);}}}>
                <h3 className="font-semibold">Guest communication & return arrangements</h3>
                <p className="text-xs text-slate-600">Record completed contact attempts or pickup/shipment plans. No email, SMS or reminder is sent.</p>
                <select aria-label="Activity type" value={followupKind} onChange={e=>setFollowupKind(e.target.value)} className="w-full border rounded-lg p-2">{['Guest contacted','Contact attempted','Pickup arranged','Shipment arranged','Follow-up note'].map(v=><option key={v}>{v}</option>)}</select>
                <textarea aria-label="Activity notes" required maxLength={320} value={followupNotes} onChange={e=>setFollowupNotes(e.target.value)} placeholder="Contact method, outcome, pickup time or shipment arrangements" className="w-full border rounded-lg p-2"/>
                <button disabled={closureBusy || !followupNotes.trim()} className="w-full border rounded-lg p-2">Record activity</button>
              </form>}
              {canReviseClaim && ((reviewClaim.claimStatus==='Closed' && !reviewClaim.linkedItemId) || (reviewClaim.claimStatus==='Matched' && reviewItem && !isTerminalItem(reviewItem.status))) && <form className="rounded-xl border border-amber-300 p-4 space-y-3" onSubmit={async e=>{e.preventDefault();if(closureBusy || !lifecycleReason.trim() || !window.confirm('Confirm this documented claim change?'))return;setClosureBusy(true);setClosureError('');try{await reviseClaimMatch({hotelId:hotel.id,claim:reviewClaim,action:reviewClaim.claimStatus==='Closed'?'reopen':'unlink',reason:lifecycleReason,actor:employee});setLifecycleReason('');setClaimHistory(false);setClaimNotice('Claim reopened.');}catch(err){setClosureError(getFriendlyErrorMessage(err,'Unable to change claim.'));}finally{setClosureBusy(false);}}}>
                <h3 className="font-semibold">{reviewClaim.claimStatus==='Closed'?'Reopen closed claim':'Remove incorrect match'}</h3>
                <textarea required aria-label="Reason for claim change" maxLength={250} value={lifecycleReason} onChange={e=>setLifecycleReason(e.target.value)} placeholder="Required reason" className="w-full border rounded-lg p-2"/>
                <button disabled={closureBusy || !lifecycleReason.trim()} className="w-full border rounded-lg p-2">{reviewClaim.claimStatus==='Closed'?'Reopen claim':'Remove match and reopen claim'}</button>
              </form>}
              {closureError && <p role="alert" className="text-sm text-red-700">{closureError}</p>}
              <section className="space-y-2"><h3 className="font-semibold">Claim activity history</h3>
                {claimActivity.length===0 && <p className="text-sm text-slate-500">No claim activity available in the current audit feed.</p>}
                {claimActivity.map(a=><div key={a.id} className="border rounded-lg p-3 text-sm"><p>{a.summary}</p><p className="text-xs text-slate-500">{a.actorName} · {formatShortDateTime(a.createdAt)}</p></div>)}
              </section>
              {canReviewClaim(reviewClaim) ? (
                <div className="space-y-3">
                  <h3 className="font-bold text-slate-900">Possible inventory matches ({claimMatches.length})</h3>
                  <p className="text-sm text-slate-600">Suggestions update as inventory changes. Verify ownership independently; a similar description is not proof of ownership.</p>
                  {claimMatches.length === 0 && <p className="text-sm text-slate-500">No suggestions yet. Check inventory manually or return when new items are logged.</p>}
                  {claimMatches.map(({item,reasons}) => (
                    <div key={item.id} className="rounded-xl border border-slate-200 p-3 flex gap-3">
                      {item.isSensitive && effectiveRole === 'associate' ? <div className="w-24 h-24 shrink-0 rounded-lg bg-slate-100 flex items-center justify-center"><Lock className="w-5 h-5"/></div> :
                        <PrivateImage hotelId={hotel.id} mediaId={item.mediaRefs?.[0]?.mediaId} accessToken={item.mediaRefs?.[0]?.accessToken} staticSamplePath={item.staticSamplePath} alt={item.itemType} className="w-24 h-24 shrink-0 object-cover rounded-lg"/>}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-semibold text-sm">{item.itemType} · {item.itemCode}</p>
                        <p className="text-xs text-slate-600">{item.dateFound} · {item.locationFound}</p>
                        <p className="text-xs text-teal-800">{reasons.join(' · ')}</p>
                        <button type="button" onClick={() => { setReviewClaimId(null); openDrawer(item); setSelectedClaimIdToLink(reviewClaim.id); setDrawerTab('link'); }} className="text-sm font-semibold text-teal-800 min-h-[44px]">Review found item</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="text-sm text-slate-600">{reviewClaim.claimStatus==='Closed'?'This claim is closed.':reviewClaim.claimStatus==='Resolved'?'This claim is resolved.':'This claim is already matched. Use the linked item to arrange return.'}</p>}
            </div>
          </section>
        </div>
      )}

      {/* Log Found Item Modal */}
      {logOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 sm:p-4">
          <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Log Found Item
                </h2>
                <p className="text-xs text-slate-500">
                  Photograph the item for AI cataloging or enter details manually.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLogOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveFoundItem(e)}
              className="flex-1 overflow-y-auto p-5 space-y-5"
            >
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void addAndAnalyzePhoto(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={analyzingAI}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0A192F] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload / Phone Camera</span>
                  </button>
                  <button
                    type="button"
                    disabled={analyzingAI}
                    onClick={() => setCameraOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 min-h-[44px]"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Live Camera</span>
                  </button>
                  <button
                    type="button"
                    disabled={analyzingAI}
                    onClick={() =>
                      void addAndAnalyzePhoto(
                        DEMO_SAMPLE_ASSETS.headphones,
                        DEMO_SAMPLE_ASSETS.headphones
                      )
                    }
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 min-h-[44px]"
                  >
                    <FlaskConical className="w-4 h-4" />
                    <span>Try Demo Item</span>
                  </button>
                </div>

                {analyzingAI && (
                  <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
                    <Sparkles className="w-4 h-4 animate-spin" />
                    <span>Analyzing item photograph with Gemini...</span>
                    <button type="button" onClick={() => { analysisGenerationRef.current += 1; analysisInFlightRef.current = false; setAnalyzingAI(false); setAiFailed(true); setAiMessage('Manual entry selected. Photos are retained; retry AI if needed.'); }} className="underline min-h-[44px]">Continue manually</button>
                  </div>
                )}

                {photos.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto pt-1">
                    {photos.map((p, idx) => (
                      <img
                        key={idx}
                        src={p.dataUrl}
                        alt={`Found item capture ${idx + 1}`}
                        className="w-20 h-20 object-cover rounded-lg border border-slate-200 shrink-0"
                      />
                    ))}
                  </div>
                )}

                {aiMessage && <div role={aiFailed ? 'alert' : 'status'} className="text-xs text-slate-700">{aiMessage}</div>}
                {aiFailed && photos.length > 0 && !analyzingAI && (
                  <button type="button" disabled={submittingItem} onClick={() => void analyzePhotos(photos, true)} className="px-4 py-2.5 min-h-[44px] rounded-lg border border-teal-300 text-teal-800 text-sm font-semibold hover:bg-teal-50">Retry AI analysis</button>
                )}
              </div>

              {logError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
                  {logError}
                </div>
              )}

              {isSensitive && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 p-3.5 flex items-start gap-2.5 text-xs text-amber-900">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <strong>Sensitive Item Workflow Active:</strong> Restrict storage to Valuables Safe and do not transcribe ID/card numbers.
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Item Category *
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    {hotel.itemCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Item Type *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={itemType}
                    onChange={(e) => setItemType(e.target.value)}
                    placeholder="e.g., Wireless Headphones, Glasses"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Color</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={color}
                    onChange={(e) => setColor(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Visible Brand (If Clear)
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Description *
                  </label>
                  <textarea
                    rows={2}
                    required
                    maxLength={1000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Objective description of appearance and identifying details..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Distinguishing Characteristics
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={characteristics}
                    onChange={(e) => setCharacteristics(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Location Found
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={locationFound}
                    onChange={(e) => { locationEditedRef.current = true; setLocationFound(e.target.value); }}
                    placeholder="e.g., Lobby Lounge, Room 614, or Unknown"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                  <button type="button" aria-pressed={locationFound === UNKNOWN_LOCATION} onClick={() => { locationEditedRef.current = true; setLocationFound(UNKNOWN_LOCATION); setRoomNumber(''); }} className="mt-2 min-h-[44px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100">Unknown</button>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Room Number (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={roomNumber}
                    onChange={(e) => { locationEditedRef.current = true; setRoomNumber(e.target.value); }}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Date Found *
                  </label>
                  <input
                    type="date"
                    max={todayDateKey()}
                    value={dateFound}
                    onChange={(e) => { dateEditedRef.current = true; setDateSuggested(false); setDateFound(e.target.value); }}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                  <p className="mt-1 text-xs text-slate-600">{dateSuggested ? 'AI suggested the date from the photographed tag. Verify before saving.' : 'Defaults to today if no found date is known. Edit if needed.'}</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Found By Employee *
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    placeholder="Employee name or Unknown"
                    value={foundByName}
                    onChange={(e) => { finderEditedRef.current = true; setFinderSuggested(false); setFoundByName(e.target.value); }}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" aria-pressed={foundByName === UNKNOWN_FINDER} onClick={() => { finderEditedRef.current = true; setFinderSuggested(false); setFoundByName(UNKNOWN_FINDER); }} className="min-h-[44px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100">Unknown</button>
                    <button type="button" onClick={() => { finderEditedRef.current = true; setFinderSuggested(false); setFoundByName(normalizeFinderName(employee.displayName)); }} className="min-h-[44px] px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100">I found it</button>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{finderSuggested ? 'AI suggested this finder from the photographed tag. Verify or edit before saving.' : 'Enter the employee who physically found the item, or select Unknown if not known.'} Logged By is recorded separately from your signed-in account.</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Storage Location *
                  </label>
                  <select
                    required
                    value={storageLocationId}
                    onChange={(e) => setStorageLocationId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    {activeLocations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Search Keywords (Comma-Separated)
                  </label>
                  <input
                    type="text"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="black, wireless, headphones"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2 flex items-center gap-2.5 pt-1">
                  <input
                    id="lf-sensitive"
                    type="checkbox"
                    checked={isSensitive}
                    onChange={(e) => setIsSensitive(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300"
                  />
                  <label htmlFor="lf-sensitive" className="text-xs font-medium text-slate-700">
                    Sensitive item or valuable (ID, passport, financial card, cash, high-value jewelry)
                  </label>
                </div>
              </div>

              {logError && <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm font-medium text-red-800">{logError}</div>}
              {submittingItem && <p role="status" className="text-sm text-teal-800">{saveStage}…</p>}
              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setLogOpen(false)}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingItem}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{submittingItem ? `${saveStage || 'Saving'}…` : 'Save Found Item'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Guest Claim Modal */}
      {claimOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={(e) => void handleSaveClaim(e)}
            className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 font-display">
                New Guest Missing Item Report
              </h2>
              <button
                type="button"
                onClick={() => setClaimOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Guest Name *</label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Contact Information (Email / Phone) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Approx. Date Lost *
                  </label>
                  <input
                    type="date"
                    required
                    value={approxDateLost}
                    onChange={(e) => setApproxDateLost(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Room / Suspected Location
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={suspectedLocation}
                    onChange={(e) => setSuspectedLocation(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Missing Item Description *
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={800}
                  value={claimDescription}
                  onChange={(e) => setClaimDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Additional Identifying Details
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={claimExtra}
                  onChange={(e) => setClaimExtra(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                />
              </div>
              {claimError && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-800">
                  {claimError}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClaimOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingClaim}
                className="px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 min-h-[40px]"
              >
                {submittingClaim ? 'Saving...' : 'Create Guest Claim'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Found Item Detail / Transfer / Release / Link / Disposition Drawer */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60">
          <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <div className="text-xs font-mono text-slate-500">{selectedItem.itemCode}</div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  {selectedItem.itemType}
                </h2>
              </div>
              <button
                type="button"
                disabled={drawerBusy}
                onClick={() => setSelectedItem(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 flex-1">
              <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => { if (!drawerBusy) { setDrawerError(null); setDrawerTab('details'); } }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                    drawerTab === 'details' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Details
                </button>
                {!isTerminalItem(selectedItem.status) && (
                  <>
                    <button
                      type="button"
                      onClick={() => { if (!drawerBusy) { setDrawerError(null); setDrawerTab('release'); } }}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                        drawerTab === 'release'
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Release to Guest
                    </button>
                    <button
                      type="button"
                      onClick={() => { if (!drawerBusy) { setDrawerError(null); setDrawerTab('transfer'); } }}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                        drawerTab === 'transfer'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Move / Status
                    </button>
                    <button
                      type="button"
                      onClick={() => { if (!drawerBusy) { setDrawerError(null); setDrawerTab('link'); } }}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                        drawerTab === 'link' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Link Claim
                    </button>
                    {canApproveDisposition && (
                      <button
                        type="button"
                        onClick={() => { if (!drawerBusy) { setDrawerError(null); setDrawerTab('disposition'); } }}
                        className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                          drawerTab === 'disposition'
                            ? 'bg-amber-700 text-white shadow-sm'
                            : 'text-slate-600'
                        }`}
                      >
                        Record Disposal
                      </button>
                    )}
                  </>
                )}
              </div>

              {drawerError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
                  {drawerError}
                </div>
              )}

              {drawerTab === 'details' && (
                <div className="space-y-4">
                  <div className="space-y-3">
                    {(selectedItem.mediaRefs?.length ? selectedItem.mediaRefs : [null]).map((photo, index) => (
                      <PrivateImage key={photo?.mediaId ?? 'empty'} hotelId={hotel.id}
                        mediaId={photo?.mediaId} accessToken={photo?.accessToken}
                        staticSamplePath={photo ? undefined : selectedItem.staticSamplePath}
                        restricted={!canViewSensitiveMedia} alt={selectedItem.itemType + ' photo ' + (index + 1)}
                        className="w-full h-56 object-contain bg-slate-50 rounded-xl border border-slate-200"/>
                    ))}
                    {canViewSensitiveMedia && !isTerminalItem(selectedItem.status) && (
                      <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                        <p className="font-semibold text-sm">Attach photograph</p>
                        <p className="text-xs text-slate-600">{selectedItem.mediaRefs?.length ?? 0} / 5 photo references. New photos appear first; previous evidence remains intact. Attach only a photograph of this item.</p>
                        {(selectedItem.mediaRefs?.length ?? 0) < 5 ? (
                          <div className="flex flex-wrap gap-2">
                            <label className="inline-flex items-center gap-2 px-3 py-2 min-h-[44px] border rounded-lg text-sm cursor-pointer">
                              <Upload className="w-4 h-4"/> Upload photo
                              <input type="file" accept="image/*" disabled={drawerBusy} className="sr-only" onChange={e => {const f=e.target.files?.[0]; e.target.value=''; if(f) void attachPhoto(f);}}/>
                            </label>
                            <label className="inline-flex items-center gap-2 px-3 py-2 min-h-[44px] border rounded-lg text-sm cursor-pointer">
                              <Camera className="w-4 h-4"/> Take photo
                              <input type="file" accept="image/*" capture="environment" disabled={drawerBusy} className="sr-only" onChange={e => {const f=e.target.files?.[0]; e.target.value=''; if(f) void attachPhoto(f);}}/>
                            </label>
                            {pendingAttachmentRef.current && !drawerBusy && <button type="button" onClick={()=>void attachPhoto()} className="min-h-[44px] px-3 border rounded-lg text-sm">Retry attaching uploaded photo</button>}
                          </div>
                        ) : <p className="text-xs text-amber-800">Photo reference limit reached. Existing evidence cannot be deleted here.</p>}
                        {attachmentMessage && <p role="status" className="text-xs text-teal-800">{attachmentMessage}</p>}
                      </div>
                    )}
                  </div>

                  {selectedItem.isSensitive && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-center gap-2">
                      <Lock className="w-4 h-4 shrink-0" />
                      <span>
                        Restricted sensitive item · {selectedItem.specialHandling || 'Manager verification required'}
                      </span>
                    </div>
                  )}

                  <dl className="grid grid-cols-2 gap-3 text-xs border border-slate-200 rounded-xl p-4 bg-slate-50">
                    <div>
                      <dt className="text-slate-500">Status</dt>
                      <dd className="font-semibold text-slate-900 mt-0.5">{selectedItem.status}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Category</dt>
                      <dd className="font-semibold text-slate-900 mt-0.5">{selectedItem.category}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Color / Brand</dt>
                      <dd className="text-slate-900 mt-0.5">
                        {[selectedItem.color, selectedItem.brand].filter(Boolean).join(' · ') || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Storage Location</dt>
                      <dd className="font-medium text-slate-900 mt-0.5">
                        {selectedItem.storageLocationName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Found Location</dt>
                      <dd className="text-slate-900 mt-0.5">{selectedItem.locationFound}{selectedItem.roomNumber && !selectedItem.locationFound.includes(selectedItem.roomNumber) ? ` · Room ${selectedItem.roomNumber}` : ''}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Retention Deadline</dt>
                      <dd className="font-mono text-slate-900 mt-0.5">
                        {selectedItem.retentionDeadline} ({selectedItem.retentionDays}d)
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-500">Description</dt>
                      <dd className="text-slate-900 mt-0.5">{selectedItem.description}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Found By</dt>
                      <dd className="text-slate-900 mt-0.5">{selectedItem.foundByName}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Logged By</dt>
                      <dd className="text-slate-900 mt-0.5">
                        {selectedItem.loggedByName} ({selectedItem.loggedDepartment})
                      </dd>
                    </div>
                  </dl>

                  {selectedItem.dispositionApprovedByName && (
                    <div className="rounded-xl border border-slate-200 bg-slate-100 p-4 text-xs space-y-1">
                      <div className="font-semibold text-slate-900">
                        Disposition Recorded: {selectedItem.status}
                      </div>
                      <div>
                        Recorded by {selectedItem.dispositionApprovedByName} · Method:{' '}
                        {selectedItem.dispositionMethod}
                      </div>
                      <div className="text-slate-600">Reason: {selectedItem.dispositionReason}</div>
                    </div>
                  )}

                  {selectedItem.releasedByName && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs space-y-1.5">
                      <div className="font-semibold text-emerald-900">
                        Returned to {selectedItem.releasedToName}
                      </div>
                      <div>
                        {selectedItem.releaseMethod} · {selectedItem.releaseVerificationMethod}
                      </div>
                      <div>
                        Released by {selectedItem.releasedByName} ·{' '}
                        {formatShortDateTime(selectedItem.releasedAt)}
                      </div>
                      {selectedItem.releaseSignatureData && (
                        <img
                          src={selectedItem.releaseSignatureData}
                          alt="Guest signature"
                          className="h-20 bg-white rounded border border-emerald-200 p-1"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {drawerTab === 'transfer' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const loc = activeLocations.find((l) => l.id === transferLocId);
                    if (!loc || drawerBusy) return;
                    setDrawerError(null);
                    setDrawerBusy(true);
                    transferLostFoundLocation({
                      hotelId: hotel.id,
                      item: selectedItem,
                      newLocation: loc,
                      newStatus: transferStatus,
                      notes: transferNotes,
                      actor: employee,
                    })
                      .then(() => setSelectedItem(null))
                      .catch((err) =>
                        setDrawerError(getFriendlyErrorMessage(err, 'Unable to update item location right now.'))
                      )
                      .finally(() => setDrawerBusy(false));
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Storage Location
                    </label>
                    <select
                      value={transferLocId}
                      onChange={(e) => setTransferLocId(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                    >
                      {activeLocations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name} ({l.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                    <select
                      value={transferStatus}
                      onChange={(e) => setTransferStatus(e.target.value as LostFoundStatus)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                    >
                      {['Unclaimed', 'Potential Match', 'Claim Pending', 'Awaiting Shipment', 'Pending Disposal', 'Transferred'].map(
                        (s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
                    <textarea
                      rows={3}
                      value={transferNotes}
                      onChange={(e) => setTransferNotes(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={drawerBusy}
                    className="w-full py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold min-h-[48px]"
                  >
                    {drawerBusy ? 'Saving...' : 'Save Location / Status'}
                  </button>
                </form>
              )}

              {drawerTab === 'link' && selectedItem.linkedClaimId && <section className="border rounded-xl p-4 space-y-3 text-sm"><h3 className="font-semibold">Already linked to guest claim</h3>{itemClaim ? <><p>{itemClaim.guestName} · {itemClaim.claimStatus}</p><p>{itemClaim.itemDescription}</p><button type="button" onClick={()=>openClaimReview(itemClaim)} className="underline text-teal-800">Review linked claim</button></> : <p>Linked claim unavailable.</p>}{!isTerminalItem(selectedItem.status) && <button type="button" onClick={()=>{setDrawerTab('release');if(itemClaim)setReleasedToName(itemClaim.guestName);}} className="block w-full bg-teal-700 text-white rounded-lg p-3">Release to guest</button>}</section>}
              {drawerTab === 'link' && !selectedItem.linkedClaimId && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const claim = claims.find((c) => c.id === selectedClaimIdToLink);
                    if (!claim || !canReviewClaim(claim) || claim.hotelId !== hotel.id || !isAvailableClaimItem(selectedItem, hotel.id) || drawerBusy) return;
                    if (!window.confirm('Confirm that you have independently verified this guest’s ownership of the item.')) return;
                    setDrawerError(null);
                    setDrawerBusy(true);
                    linkClaimToFoundItem({
                      hotelId: hotel.id,
                      claim,
                      item: selectedItem,
                      actor: employee,
                    })
                      .then(() => {openClaimReview(claim);setClaimNotice('Claim linked successfully. Arrange return or release the item when ready.');})
                      .catch((err) =>
                        setDrawerError(getFriendlyErrorMessage(err, 'Unable to link guest claim right now.'))
                      )
                      .finally(() => setDrawerBusy(false));
                  }}
                  className="space-y-4"
                >
                  <div className="text-xs text-slate-600">
                    Link a verified guest missing item report to {selectedItem.itemCode}.
                  </div>
                  {eligibleClaims.length === 0 ? (
                    <div className="text-xs text-slate-500">No eligible unmatched claims are available.</div>
                  ) : (
                    <>
                      <select
                        value={selectedClaimIdToLink}
                        onChange={(e) => setSelectedClaimIdToLink(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                      >
                        <option value="">Select a verified claim</option>
                        {eligibleClaims.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.guestName} — {c.itemDescription.slice(0, 60)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        disabled={drawerBusy || !selectedClaimIdToLink || !isAvailableClaimItem(selectedItem, hotel.id)}
                        className="inline-flex items-center justify-center gap-2 w-full py-3 rounded-xl bg-teal-600 text-white text-sm font-semibold min-h-[48px] disabled:opacity-50"
                      >
                        <Link2 className="w-4 h-4" />
                        <span>{drawerBusy ? 'Linking...' : 'Link Guest Claim to Item'}</span>
                      </button>
                    </>
                  )}
                </form>
              )}

              {drawerTab === 'release' && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (drawerBusy) return;
                    if (hotel.signatureRequiredForRelease && !releaseSig) {
                      setDrawerError('Recipient signature is required by property policy.');
                      return;
                    }
                    setDrawerError(null);
                    setDrawerBusy(true);
                    releaseLostFoundItem({
                      hotelId: hotel.id,
                      item: selectedItem,
                      releasedToName,
                      verificationMethod,
                      releaseMethod,
                      releaseSignatureData: releaseSig || undefined,
                      finalStatus: releaseStatus,
                      actor: employee,
                    })
                      .then(() => setSelectedItem(null))
                      .catch((err) =>
                        setDrawerError(getFriendlyErrorMessage(err, 'Unable to complete item release right now.'))
                      )
                      .finally(() => setDrawerBusy(false));
                  }}
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Recipient Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={releasedToName}
                      onChange={(e) => setReleasedToName(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Ownership Verification *
                      </label>
                      <input
                        type="text"
                        required
                        value={verificationMethod}
                        onChange={(e) => setVerificationMethod(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Release Method
                      </label>
                      <select
                        value={releaseMethod}
                        onChange={(e) => setReleaseMethod(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                      >
                        <option value="In-Person Front Desk Pickup">In-Person Pickup</option>
                        <option value="Courier / Insured Shipping">Courier Shipping</option>
                        <option value="Authorized Representative">Authorized Representative</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Final Status
                    </label>
                    <select
                      value={releaseStatus}
                      onChange={(e) => setReleaseStatus(e.target.value as 'Claimed' | 'Shipped')}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                    >
                      <option value="Claimed">Claimed</option>
                      <option value="Shipped">Shipped</option>
                    </select>
                  </div>
                  <SignaturePad
                    required={hotel.signatureRequiredForRelease}
                    onChange={setReleaseSig}
                  />
                  <button
                    type="submit"
                    disabled={drawerBusy}
                    className="w-full py-3 rounded-xl bg-teal-600 text-white text-sm font-semibold min-h-[48px]"
                  >
                    {drawerBusy ? 'Completing Release...' : 'Confirm Item Return'}
                  </button>
                </form>
              )}

              {drawerTab === 'disposition' && canApproveDisposition && !isTerminalItem(selectedItem.status) && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (drawerBusy) return;
                    setDrawerError(null);
                    setDrawerBusy(true);
                    approveItemDisposition({
                      hotelId: hotel.id,
                      item: selectedItem,
                      dispositionStatus: dispStatus,
                      dispositionMethod: dispMethod,
                      dispositionReason: dispReason,
                      actor: employee,
                    })
                      .then(() => setSelectedItem(null))
                      .catch((err) =>
                        setDrawerError(getFriendlyErrorMessage(err, 'Unable to record disposition approval right now.'))
                      )
                      .finally(() => setDrawerBusy(false));
                  }}
                  className="space-y-4"
                >
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Record only a completed action permitted by hotel policy. Your identity and the historical record are preserved.
                    </span>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Disposition Action
                    </label>
                    <select
                      value={dispStatus}
                      onChange={(e) => setDispStatus(e.target.value as 'Donated' | 'Disposed')}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                    >
                      <option value="Donated">Record Donation</option>
                      <option value="Disposed">Record Disposal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Disposition Method *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={dispMethod}
                      onChange={(e) => setDispMethod(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Reason and contact attempts *
                    </label>
                    <textarea
                      rows={2}
                      required
                      maxLength={400}
                      value={dispReason}
                      onChange={(e) => setDispReason(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={drawerBusy}
                    className="w-full py-3 rounded-xl bg-amber-700 text-white text-sm font-semibold min-h-[48px]"
                  >
                    {drawerBusy ? 'Saving...' : `Record ${dispStatus}`}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      <CameraCaptureModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(blob) => void addAndAnalyzePhoto(blob)}
        title="Capture Found Item Photo"
      />
    </div>
  );
};
