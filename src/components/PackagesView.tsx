import { initialPackageFilters, matchesPackageMetric } from '../lib/dashboardFilters';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  Edit3,
  FileImage,
  FlaskConical,
  PackageCheck,
  PackagePlus,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { extractPackageWithAI } from '../lib/aiClient';
import { DEMO_SAMPLE_ASSETS } from '../lib/demoData';
import { formatShortDateTime, getFriendlyErrorMessage, toDate, todayDateKey } from '../lib/firebase';
import {
  correctPackageRecord,
  createPackageRecord,
  normalizeTracking,
  releasePackageRecord,
  disposePackageRecord,
  transferPackageLocation,
} from '../lib/hotelService';
import {
  compressImageSource,
  detectBarcodeFromImage,
  uploadPrivateMedia,
  type CompressedImage,
} from '../lib/imageUtils';
import type {
  CarrierType,
  EmployeeRecord,
  HotelProperty,
  PackageCondition,
  PackageRecord,
  PackageStatus,
  RecipientType,
  StorageLocation,
  UserRole,
} from '../types';
import { CameraCaptureModal } from './CameraCaptureModal';
import { PrivateImage } from './PrivateImage';
import { SignaturePad } from './SignaturePad';

interface PackagesViewProps {
  hotel: HotelProperty;
  employee: EmployeeRecord;
  effectiveRole: UserRole;
  packages: PackageRecord[];
  storageLocations: StorageLocation[];
  employees: EmployeeRecord[];
  openScannerSignal: number;
  dashboardMetric?: string;
  simulateOutage: boolean;
}

const CARRIERS: CarrierType[] = ['UPS', 'FedEx', 'USPS', 'DHL', 'Amazon', 'Other'];
const CONDITIONS: PackageCondition[] = ['Good', 'Damaged', 'Wet', 'Opened', 'Fragile'];
const STATUSES: PackageStatus[] = [
  'Received',
  'Awaiting Pickup',
  'Transferred',
  'Collected',
  'Returned to Sender',
  'Disposed',
  'Donated',
  'Exception / Investigation',
];

export const PackagesView: React.FC<PackagesViewProps> = ({
  hotel,
  employee,
  effectiveRole,
  packages,
  storageLocations,
  employees,
  openScannerSignal,
  dashboardMetric,
  simulateOutage,
}) => {
  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(initialPackageFilters(dashboardMetric).status);
  const [carrierFilter, setCarrierFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [receiverFilter, setReceiverFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [ageFilter, setAgeFilter] = useState<string>(initialPackageFilters(dashboardMetric).age);

  // Scanner / Intake modal state
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [capturedImage, setCapturedImage] = useState<CompressedImage | null>(null);
  const [staticSamplePath, setStaticSamplePath] = useState<string>('');
  const [processingAI, setProcessingAI] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [uncertainFields, setUncertainFields] = useState<string[]>([]);
  const [aiWarnings, setAiWarnings] = useState<string[]>([]);
  const [aiExtractedFlag, setAiExtractedFlag] = useState(false);
  const [barcodeDetectedFlag, setBarcodeDetectedFlag] = useState(false);

  // Package intake form fields
  const [recipientName, setRecipientName] = useState('');
  const [recipientType, setRecipientType] = useState<RecipientType>('unknown');
  const [roomNumber, setRoomNumber] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [carrier, setCarrier] = useState<CarrierType>('UPS');
  const [senderOrMerchant, setSenderOrMerchant] = useState('');
  const [deliveryInfo, setDeliveryInfo] = useState('');
  const [packageCount, setPackageCount] = useState(1);
  const [condition, setCondition] = useState<PackageCondition>('Good');
  const [storageLocationId, setStorageLocationId] = useState('');
  const [notes, setNotes] = useState('');
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);
  const [submittingIntake, setSubmittingIntake] = useState(false);
  const [intakeError, setIntakeError] = useState<string | null>(null);

  // Detail / Release / Transfer / Correct drawer
  const [selectedPkg, setSelectedPkg] = useState<PackageRecord | null>(null);
  const [drawerMode, setDrawerMode] = useState<'view' | 'release' | 'transfer' | 'correct' | 'disposition'>('view');
  const [releasedToName, setReleasedToName] = useState('');
  const [releaseVerification, setReleaseVerification] = useState('Photo ID Verified');
  const [releaseSignatureData, setReleaseSignatureData] = useState('');
  const [transferLocationId, setTransferLocationId] = useState('');
  const [transferStatus, setTransferStatus] = useState<PackageStatus>('Transferred');
  const [transferNotes, setTransferNotes] = useState('');
  const [correctRecipient, setCorrectRecipient] = useState('');
  const [correctRoom, setCorrectRoom] = useState('');
  const [correctTracking, setCorrectTracking] = useState('');
  const [correctCarrier, setCorrectCarrier] = useState<CarrierType>('UPS');
  const [correctStatus, setCorrectStatus] = useState<PackageStatus>('Awaiting Pickup');
  const [correctReason, setCorrectReason] = useState('');
  const [dispositionStatus, setDispositionStatus] = useState<'Returned to Sender' | 'Disposed' | 'Donated'>('Returned to Sender');
  const [dispositionReason, setDispositionReason] = useState('');
  const [dispositionConfirmed, setDispositionConfirmed] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const activeLocations = useMemo(
    () => storageLocations.filter((l) => l.active),
    [storageLocations]
  );

  useEffect(() => {
    if (openScannerSignal > 0) {
      resetIntakeForm();
      setIntakeOpen(true);
    }
  }, [openScannerSignal]);

  useEffect(() => {
    if (!storageLocationId && activeLocations.length > 0) {
      setStorageLocationId(activeLocations[0].id);
    }
  }, [activeLocations, storageLocationId]);

  const resetIntakeForm = () => {
    setCapturedImage(null);
    setStaticSamplePath('');
    setProcessingAI(false);
    setAiNotice(null);
    setUncertainFields([]);
    setAiWarnings([]);
    setAiExtractedFlag(false);
    setBarcodeDetectedFlag(false);
    setRecipientName('');
    setRecipientType('unknown');
    setRoomNumber('');
    setTrackingNumber('');
    setCarrier('UPS');
    setSenderOrMerchant('');
    setDeliveryInfo('');
    setPackageCount(1);
    setCondition('Good');
    setStorageLocationId(activeLocations[0]?.id ?? '');
    setNotes('');
    setDuplicateConfirmed(false);
    setIntakeError(null);
  };

  const duplicateMatches = useMemo(() => {
    const norm = normalizeTracking(trackingNumber);
    if (norm.length < 6) return [];
    return packages.filter((p) => p.trackingNormalized === norm);
  }, [trackingNumber, packages]);

  const processLabelSource = async (source: File | Blob | string, samplePath = '') => {
    setIntakeError(null);
    setAiNotice(null);
    setProcessingAI(true);
    setStaticSamplePath(samplePath);

    try {
      const compressed = await compressImageSource(source, 1280, 0.78);
      setCapturedImage(compressed);

      const detectedBarcode = await detectBarcodeFromImage(compressed.dataUrl);
      if (detectedBarcode) {
        setBarcodeDetectedFlag(true);
        setTrackingNumber(detectedBarcode);
      } else {
        setBarcodeDetectedFlag(false);
      }

      try {
        const aiResult = await extractPackageWithAI({
          hotel,
          imageBase64: compressed.base64,
          mimeType: compressed.mimeType,
          barcodeHint: detectedBarcode,
          simulateOutage,
          idempotencyKey: `${hotel.id}_${compressed.bytes}_${detectedBarcode ?? 'nobc'}`,
        });

        setAiExtractedFlag(true);
        if (aiResult.recipientName) setRecipientName(aiResult.recipientName);
        if (aiResult.trackingNumber) setTrackingNumber(aiResult.trackingNumber);
        if (aiResult.carrier) setCarrier(aiResult.carrier);
        if (aiResult.senderOrMerchant) setSenderOrMerchant(aiResult.senderOrMerchant);
        if (aiResult.deliveryInfo) setDeliveryInfo(aiResult.deliveryInfo);
        setUncertainFields(aiResult.uncertainFields ?? []);
        setAiWarnings(aiResult.warnings ?? []);
        setAiNotice(
          `Extracted with ${aiResult.modelUsed}. Review and confirm fields before saving.`
        );
      } catch (aiErr) {
        setAiExtractedFlag(false);
        setAiNotice(
          getFriendlyErrorMessage(aiErr, 'AI extraction unavailable. Complete fields manually.')
        );
      }
    } catch (err) {
      setIntakeError(getFriendlyErrorMessage(err, 'Unable to process the selected label image.'));
    } finally {
      setProcessingAI(false);
    }
  };

  const handleSavePackage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingIntake) return;
    setIntakeError(null);

    if (!recipientName.trim()) {
      setIntakeError('Recipient name is required.');
      return;
    }
    const chosenLocation = activeLocations.find((l) => l.id === storageLocationId);
    if (!chosenLocation) {
      setIntakeError('Please select a storage location.');
      return;
    }
    if (duplicateMatches.length > 0 && !duplicateConfirmed) {
      setIntakeError(
        'Potential duplicate tracking number detected. Review existing record or check the confirmation box below.'
      );
      return;
    }

    setSubmittingIntake(true);
    try {
      let mediaId: string | undefined;
      let mediaAccessToken: string | undefined;
      if (capturedImage && !staticSamplePath) {
        const uploaded = await uploadPrivateMedia(hotel.id, capturedImage);
        mediaId = uploaded.mediaId;
        mediaAccessToken = uploaded.accessToken;
      }

      await createPackageRecord({
        hotel,
        actor: employee,
        recipientName,
        recipientType,
        roomNumber,
        trackingNumber,
        carrier,
        senderOrMerchant,
        deliveryInfo,
        packageCount,
        condition,
        notes,
        storageLocation: chosenLocation,
        status: 'Awaiting Pickup',
        aiExtracted: aiExtractedFlag,
        aiConfidenceNotes: uncertainFields.length > 0 ? `Uncertain: ${uncertainFields.join(', ')}` : undefined,
        barcodeDetected: barcodeDetectedFlag,
        mediaId,
        mediaAccessToken,
        staticSamplePath: staticSamplePath || undefined,
      });

      setIntakeOpen(false);
      resetIntakeForm();
    } catch (err) {
      setIntakeError(getFriendlyErrorMessage(err, 'Unable to save package record right now.'));
    } finally {
      setSubmittingIntake(false);
    }
  };

  const filteredPackages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today = todayDateKey();
    const [ty, tm, td] = today.split('-').map(Number);
    const todayUtc = Date.UTC(ty, (tm || 1) - 1, td || 1);

    return packages.filter((p) => {
      if (statusFilter === 'active') {
        if (['Collected', 'Returned to Sender', 'Disposed', 'Donated'].includes(p.status)) return false;
      } else if (statusFilter === 'pickup') {
        if (!matchesPackageMetric(p, 'awaiting-pickup', today)) return false;
      } else if (statusFilter !== 'all' && p.status !== statusFilter) {
        return false;
      }
      if (carrierFilter !== 'all' && p.carrier !== carrierFilter) return false;
      if (locationFilter !== 'all' && p.storageLocationId !== locationFilter) return false;
      if (receiverFilter !== 'all' && p.receivedByName !== receiverFilter) return false;
      if (dateFilter && p.receivedDateKey !== dateFilter) return false;

      if (ageFilter !== 'all') {
        const [py, pm, pd] = (p.receivedDateKey || today).split('-').map(Number);
        const pkgUtc = Date.UTC(py, (pm || 1) - 1, pd || 1);
        const ageDays = Math.max(0, Math.floor((todayUtc - pkgUtc) / 86400_000));
        if (ageFilter === 'today' && !matchesPackageMetric(p, 'received-today', today)) return false;
        if (ageFilter === 'collected-today' && !matchesPackageMetric(p, 'collected-today', today)) return false;
        if (ageFilter === '1-3d' && (ageDays < 1 || ageDays > 3)) return false;
        if (ageFilter === '4-7d' && (ageDays < 4 || ageDays > 7)) return false;
        if (ageFilter === '7d+' && ageDays < 7) return false;
      }

      if (q) {
        const haystack = [
          p.recipientName,
          p.trackingNumber,
          p.packageCode,
          p.roomNumber,
          p.senderOrMerchant,
          p.carrier,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    packages,
    searchQuery,
    statusFilter,
    carrierFilter,
    locationFilter,
    receiverFilter,
    dateFilter,
    ageFilter,
  ]);

  const openPackageDrawer = (pkg: PackageRecord) => {
    setSelectedPkg(pkg);
    setDrawerMode('view');
    setDispositionStatus('Returned to Sender');
    setDispositionReason('');
    setDispositionConfirmed(false);
    setReleasedToName(pkg.recipientName);
    setReleaseVerification('Photo ID Verified');
    setReleaseSignatureData('');
    setTransferLocationId(pkg.storageLocationId);
    setTransferStatus('Transferred');
    setTransferNotes(pkg.notes ?? '');
    setCorrectRecipient(pkg.recipientName);
    setCorrectRoom(pkg.roomNumber ?? '');
    setCorrectTracking(pkg.trackingNumber ?? '');
    setCorrectCarrier(pkg.carrier);
    setCorrectStatus(pkg.status);
    setCorrectReason('');
    setActionError(null);
  };

  const handleReleaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg || actionBusy) return;
    setActionError(null);
    if (!releasedToName.trim()) {
      setActionError('Enter the name of the person collecting the package.');
      return;
    }
    if (hotel.signatureRequiredForRelease && !releaseSignatureData) {
      setActionError('Recipient signature is required by property policy.');
      return;
    }

    setActionBusy(true);
    try {
      await releasePackageRecord({
        hotelId: hotel.id,
        pkg: selectedPkg,
        releasedToName,
        releaseVerification,
        releaseSignatureData: releaseSignatureData || undefined,
        actor: employee,
      });
      setSelectedPkg(null);
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err, 'Unable to complete package release right now.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg || actionBusy) return;
    setActionError(null);
    const targetLoc = activeLocations.find((l) => l.id === transferLocationId);
    if (!targetLoc) {
      setActionError('Select a destination storage location.');
      return;
    }
    setActionBusy(true);
    try {
      await transferPackageLocation({
        hotelId: hotel.id,
        pkg: selectedPkg,
        newLocation: targetLoc,
        newStatus: transferStatus,
        notes: transferNotes,
        actor: employee,
      });
      setSelectedPkg(null);
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err, 'Unable to update package location right now.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPkg || actionBusy) return;
    setActionError(null);
    if (!correctReason.trim()) {
      setActionError('Provide a documented correction reason for the audit log.');
      return;
    }
    setActionBusy(true);
    try {
      await correctPackageRecord({
        hotelId: hotel.id,
        pkg: selectedPkg,
        updates: {
          recipientName: correctRecipient,
          roomNumber: correctRoom,
          trackingNumber: correctTracking,
          carrier: correctCarrier,
          status: correctStatus,
        },
        reason: correctReason,
        actor: employee,
      });
      setSelectedPkg(null);
    } catch (err) {
      setActionError(getFriendlyErrorMessage(err, 'Unable to save package correction right now.'));
    } finally {
      setActionBusy(false);
    }
  };

  const isTerminal = (status: PackageStatus) =>
    ['Collected', 'Returned to Sender', 'Disposed', 'Donated'].includes(status);

  const canManageOrCorrect =
    effectiveRole === 'hotel_admin' || effectiveRole === 'manager';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 font-display">Package Management</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Scan shipping labels, track storage locations, and log verified guest releases.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetIntakeForm();
            setIntakeOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors min-h-[44px] whitespace-nowrap shrink-0"
        >
          <PackagePlus className="w-4 h-4" />
          <span>Scan Package</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search partial recipient name, tracking number, room, or ID..."
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'active', label: 'All Active' },
              { id: 'pickup', label: 'Awaiting Pickup' },
              { id: 'Collected', label: 'Collected' },
              { id: 'Exception / Investigation', label: 'Exceptions' },
              { id: 'all', label: 'All' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => { setStatusFilter(tab.id); if (ageFilter === 'collected-today' && tab.id !== 'Collected') setAgeFilter('all'); }}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap min-h-[36px] ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <select
            value={carrierFilter}
            onChange={(e) => setCarrierFilter(e.target.value)}
            aria-label="Filter by carrier"
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-700 bg-slate-50 min-h-[40px]"
          >
            <option value="all">All Carriers</option>
            {CARRIERS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            aria-label="Filter by storage location"
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-700 bg-slate-50 min-h-[40px]"
          >
            <option value="all">All Storage Locations</option>
            {storageLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>

          <select
            value={receiverFilter}
            onChange={(e) => setReceiverFilter(e.target.value)}
            aria-label="Filter by receiving employee"
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-700 bg-slate-50 min-h-[40px]"
          >
            <option value="all">All Receivers</option>
            {Array.from(
              new Set([
                ...employees.map((e) => e.displayName),
                ...packages.map((p) => p.receivedByName),
              ])
            )
              .filter(Boolean)
              .map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
          </select>

          <select
            value={ageFilter}
            onChange={(e) => setAgeFilter(e.target.value)}
            aria-label="Filter by package age"
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-700 bg-slate-50 min-h-[40px]"
          >
            <option value="all">Any Age</option>
            <option value="today">Received Today</option>
            <option value="collected-today">Collected Today</option>
            <option value="1-3d">1–3 Days Old</option>
            <option value="4-7d">4–7 Days Old</option>
            <option value="7d+">7+ Days Old</option>
          </select>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filter by date received"
            className="px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-700 bg-slate-50 min-h-[40px]"
          />
        </div>
      </div>

      {/* Inventory Table / Mobile List */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {filteredPackages.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="text-sm font-medium text-slate-800">
              No packages match your current filters
            </div>
            <p className="text-xs text-slate-500">
              Scan a shipping label or clear filters to view stored parcels.
            </p>
            <button
              type="button"
              onClick={() => {
                resetIntakeForm();
                setIntakeOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700"
            >
              <PackagePlus className="w-4 h-4" />
              Scan First Package
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-3 px-4">Recipient &amp; ID</th>
                  <th className="py-3 px-4">Carrier &amp; Tracking</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Received</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredPackages.map((pkg) => (
                  <tr
                    key={pkg.id}
                    onClick={() => openPackageDrawer(pkg)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{pkg.recipientName}</div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        {pkg.packageCode}
                        {pkg.roomNumber ? ` · Rm ${pkg.roomNumber}` : (pkg.recipientType === 'unknown' ? '' : ` · ${pkg.recipientType.replace('_', ' ')}`)}
                        {pkg.packageCount > 1 ? ` · ${pkg.packageCount} pcs` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-slate-800">{pkg.carrier}</div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums truncate max-w-[200px]">
                        {pkg.trackingNumber || 'No tracking'}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700">
                      {pkg.storageLocationName}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-xs text-slate-800 tabular-nums">
                        {formatShortDateTime(pkg.createdAt) !== '—'
                          ? formatShortDateTime(pkg.createdAt)
                          : pkg.receivedDateKey}
                      </div>
                      <div className="text-[11px] text-slate-500">by {pkg.receivedByName}</div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-xs font-semibold ${
                          pkg.status === 'Collected'
                            ? 'text-emerald-700'
                            : pkg.status === 'Exception / Investigation'
                              ? 'text-red-700'
                              : pkg.status === 'Awaiting Pickup'
                                ? 'text-teal-700'
                                : 'text-slate-700'
                        }`}
                      >
                        {pkg.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPackageDrawer(pkg);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-white min-h-[36px]"
                      >
                        {isTerminal(pkg.status) ? 'View' : 'Manage'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Scan / Log Package Modal */}
      {intakeOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 sm:p-4">
          <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  Scan &amp; Log Package
                </h2>
                <p className="text-xs text-slate-500">
                  Capture shipping label for AI extraction or enter fields manually.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIntakeOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSavePackage(e)}
              className="flex-1 overflow-y-auto p-5 space-y-5"
            >
              {/* Capture Toolbar */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void processLabelSource(file);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={processingAI}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0A192F] text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload / Phone Camera</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCameraModalOpen(true)}
                    disabled={processingAI}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 min-h-[44px]"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Live Camera</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void processLabelSource(
                        DEMO_SAMPLE_ASSETS.shippingLabel,
                        DEMO_SAMPLE_ASSETS.shippingLabel
                      )
                    }
                    disabled={processingAI}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-teal-300 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 disabled:opacity-50 min-h-[44px]"
                  >
                    <FlaskConical className="w-4 h-4" />
                    <span>Try Demo Label</span>
                  </button>
                </div>

                {processingAI && (
                  <div className="flex items-center gap-2 text-xs font-medium text-teal-800">
                    <Sparkles className="w-4 h-4 animate-spin" />
                    <span>Detecting barcode and extracting shipping label with Gemini...</span>
                  </div>
                )}

                {capturedImage && (
                  <div className="flex items-start gap-3 pt-1">
                    <img
                      src={capturedImage.dataUrl}
                      alt="Captured shipping label preview"
                      className="w-24 h-20 object-cover rounded-lg border border-slate-200 shrink-0"
                    />
                    <div className="text-xs space-y-1">
                      <div className="font-medium text-slate-800">
                        Compressed label image ({Math.round(capturedImage.bytes / 1024)} KB)
                      </div>
                      {barcodeDetectedFlag && (
                        <div className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <Barcode className="w-3.5 h-3.5" />
                          <span>Barcode decoded locally</span>
                        </div>
                      )}
                      {aiNotice && <div className="text-slate-600">{aiNotice}</div>}
                    </div>
                  </div>
                )}

                {!capturedImage && aiNotice && (
                  <div className="text-xs text-amber-800 font-medium">{aiNotice}</div>
                )}

                {(uncertainFields.length > 0 || aiWarnings.length > 0) && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
                    {uncertainFields.length > 0 && (
                      <div>
                        <strong>Verify fields:</strong> {uncertainFields.join(', ')}
                      </div>
                    )}
                    {aiWarnings.map((w, idx) => (
                      <div key={idx}>{w}</div>
                    ))}
                  </div>
                )}
              </div>

              {intakeError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
                  {intakeError}
                </div>
              )}

              {/* Duplicate Tracking Number Warning */}
              {duplicateMatches.length > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-amber-900 text-xs font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      Potential Duplicate Tracking Number ({duplicateMatches.length} existing match
                      {duplicateMatches.length > 1 ? 'es' : ''})
                    </span>
                  </div>
                  <div className="text-xs text-amber-800 space-y-1">
                    {duplicateMatches.slice(0, 3).map((m) => (
                      <div key={m.id}>
                        {m.packageCode} · {m.recipientName} · {m.status} · {m.storageLocationName}
                      </div>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-amber-950 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={duplicateConfirmed}
                      onChange={(e) => setDuplicateConfirmed(e.target.checked)}
                      className="w-4 h-4 rounded border-amber-400"
                    />
                    <span>Confirm this is a separate/multi-parcel entry and save anyway</span>
                  </label>
                </div>
              )}

              {/* Editable Form Fields (Always usable manually) */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Recipient Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Guest, Future Guest, or Employee name"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Recipient Type (Optional)
                  </label>
                  <select
                    value={recipientType}
                    onChange={(e) => setRecipientType(e.target.value as RecipientType)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    <option value="unknown">Unknown / Not specified</option>
                    <option value="guest">In-House Guest</option>
                    <option value="future_guest">Future Guest (Pre-Arrival)</option>
                    <option value="departed_guest">Departed Guest</option>
                    <option value="employee">Employee</option>
                    <option value="department">Department</option>
                    <option value="group">Group / Event</option>
                    <option value="other">Other</option>
                  </select>
                  <p className="text-xs text-slate-500 mt-1">Select only if known. Reservation status is not verified automatically.</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Room Number (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={roomNumber}
                    onChange={(e) => setRoomNumber(e.target.value)}
                    placeholder="Enter if known"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tracking Number
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={trackingNumber}
                    onChange={(e) => {
                      setTrackingNumber(e.target.value);
                      setDuplicateConfirmed(false);
                    }}
                    placeholder="e.g., 1Z999AA10123456784"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Shipping Carrier
                  </label>
                  <select
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value as CarrierType)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    {CARRIERS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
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
                    Sender / Merchant
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={senderOrMerchant}
                    onChange={(e) => setSenderOrMerchant(e.target.value)}
                    placeholder="e.g., Nordstrom, Amazon"
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Package Condition
                  </label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as PackageCondition)}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                  >
                    {CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Number of Packages
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={packageCount}
                    onChange={(e) => setPackageCount(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums min-h-[44px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Delivery Info / Notes
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={notes || deliveryInfo}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setDeliveryInfo('');
                    }}
                    placeholder="Arrival instructions, pre-arrival check-in date, or handling notes..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIntakeOpen(false)}
                  className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingIntake || processingAI}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 min-h-[44px]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{submittingIntake ? 'Saving...' : 'Confirm & Save Package'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Package Detail / Release / Transfer / Correction Drawer */}
      {selectedPkg && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60">
          <div className="w-full max-w-xl bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <div className="text-xs font-mono text-slate-500">{selectedPkg.packageCode}</div>
                <h2 className="text-base font-bold text-slate-900 font-display">
                  {selectedPkg.recipientName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPkg(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 flex-1">
              {/* Action Mode Switcher */}
              <div className="flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => { if (!actionBusy) { setActionError(null); setDrawerMode('view'); } }}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                    drawerMode === 'view' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Details
                </button>
                {!isTerminal(selectedPkg.status) && (
                  <>
                    <button
                      type="button"
                      onClick={() => { if (!actionBusy) { setActionError(null); setDrawerMode('release'); } }}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                        drawerMode === 'release'
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Release Package
                    </button>
                    <button
                      type="button"
                      onClick={() => { if (!actionBusy) { setActionError(null); setDrawerMode('transfer'); } }}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                        drawerMode === 'transfer'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Move / Status
                    </button>
                  </>
                )}
                {!isTerminal(selectedPkg.status) && (
                  <button type="button" onClick={() => { if (!actionBusy) { setActionError(null); setDrawerMode('disposition'); } }} className="px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] text-amber-800">Record disposition</button>
                )}
                {canManageOrCorrect && (
                  <button
                    type="button"
                    onClick={() => { if (!actionBusy) { setActionError(null); setDrawerMode('correct'); } }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium min-h-[36px] ${
                      drawerMode === 'correct'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Manager Correction
                  </button>
                )}
              </div>

              {actionError && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs font-medium text-red-800">
                  {actionError}
                </div>
              )}

              {drawerMode === 'view' && (
                <div className="space-y-4">
                  {(selectedPkg.mediaId || selectedPkg.staticSamplePath) && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                        <FileImage className="w-3.5 h-3.5" />
                        <span>Shipping Label Photo (Property-Restricted)</span>
                      </div>
                      <PrivateImage
                        hotelId={hotel.id}
                        mediaId={selectedPkg.mediaId}
                        accessToken={selectedPkg.mediaAccessToken}
                        staticSamplePath={selectedPkg.staticSamplePath}
                        alt={`Shipping label for ${selectedPkg.packageCode}`}
                        className="w-full h-56 object-cover rounded-xl border border-slate-200"
                      />
                    </div>
                  )}

                  <dl className="grid grid-cols-2 gap-3 text-xs border border-slate-200 rounded-xl p-4 bg-slate-50">
                    <div>
                      <dt className="text-slate-500">Status</dt>
                      <dd className="font-semibold text-slate-900 mt-0.5">{selectedPkg.status}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Carrier</dt>
                      <dd className="font-semibold text-slate-900 mt-0.5">{selectedPkg.carrier}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-500">Tracking Number</dt>
                      <dd className="font-mono text-slate-900 mt-0.5">
                        {selectedPkg.trackingNumber || 'None recorded'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Recipient Type</dt>
                      <dd className="text-slate-900 mt-0.5">
                        {selectedPkg.recipientType === 'unknown' ? 'Not specified' : selectedPkg.recipientType.replace('_', ' ')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Room / Unit</dt>
                      <dd className="text-slate-900 mt-0.5">{selectedPkg.roomNumber || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Storage Location</dt>
                      <dd className="font-medium text-slate-900 mt-0.5">
                        {selectedPkg.storageLocationName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Condition &amp; Count</dt>
                      <dd className="text-slate-900 mt-0.5 tabular-nums">
                        {selectedPkg.condition} · {selectedPkg.packageCount} pc(s)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Received By</dt>
                      <dd className="text-slate-900 mt-0.5">
                        {selectedPkg.receivedByName} ({selectedPkg.receivedDepartment})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Date Received</dt>
                      <dd className="text-slate-900 mt-0.5 tabular-nums">
                        {formatShortDateTime(selectedPkg.createdAt) !== '—'
                          ? formatShortDateTime(selectedPkg.createdAt)
                          : selectedPkg.receivedDateKey}
                      </dd>
                    </div>
                    {selectedPkg.notes && (
                      <div className="col-span-2 pt-2 border-t border-slate-200">
                        <dt className="text-slate-500">Notes</dt>
                        <dd className="text-slate-800 mt-0.5">{selectedPkg.notes}</dd>
                      </div>
                    )}
                  </dl>

                  {selectedPkg.dispositionApprovedByUid && (
                    <div className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                      <div className="font-semibold">Disposition history: {selectedPkg.status}</div>
                      <div>Recorded by {selectedPkg.dispositionApprovedByName} · {formatShortDateTime(selectedPkg.dispositionApprovedAt)}</div>
                      <div>{selectedPkg.dispositionReason}</div>
                    </div>
                  )}
                  {selectedPkg.status === 'Collected' && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2 text-xs">
                      <div className="font-semibold text-emerald-900 flex items-center gap-1.5">
                        <PackageCheck className="w-4 h-4" />
                        <span>Release Record</span>
                      </div>
                      <div className="text-emerald-900">
                        Collected by <strong>{selectedPkg.releasedToName}</strong> · Verified via{' '}
                        {selectedPkg.releaseVerification}
                      </div>
                      <div className="text-emerald-800">
                        Released by {selectedPkg.releasedByName} ·{' '}
                        {formatShortDateTime(selectedPkg.releasedAt)}
                      </div>
                      {selectedPkg.releaseSignatureData && (
                        <img
                          src={selectedPkg.releaseSignatureData}
                          alt="Recipient acknowledgment signature"
                          className="h-20 bg-white rounded border border-emerald-200 p-1"
                        />
                      )}
                    </div>
                  )}
                </div>
              )}

              {drawerMode === 'release' && (
                <form onSubmit={(e) => void handleReleaseSubmit(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Name of Person Collecting Package *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={releasedToName}
                      onChange={(e) => setReleasedToName(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Identity Verification Method *
                    </label>
                    <select
                      value={releaseVerification}
                      onChange={(e) => setReleaseVerification(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                    >
                      <option value="Photo ID Verified">Government Photo ID Verified</option>
                      <option value="Room Key & Photo ID Verified">Room Key &amp; Photo ID Verified</option>
                      <option value="Employee Badge Verified">Employee Badge Verified</option>
                      <option value="Authorized Representative Confirmed">Authorized Representative Confirmed</option>
                    </select>
                  </div>
                  <SignaturePad
                    required={hotel.signatureRequiredForRelease}
                    onChange={setReleaseSignatureData}
                  />
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="w-full py-3 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 min-h-[48px]"
                  >
                    {actionBusy ? 'Recording Release...' : 'Confirm Release & Mark Collected'}
                  </button>
                </form>
              )}

              {drawerMode === 'transfer' && (
                <form onSubmit={(e) => void handleTransferSubmit(e)} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Storage Location
                    </label>
                    <select
                      value={transferLocationId}
                      onChange={(e) => setTransferLocationId(e.target.value)}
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
                      Package Status
                    </label>
                    <select
                      value={transferStatus}
                      onChange={(e) => setTransferStatus(e.target.value as PackageStatus)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                    >
                      {STATUSES.filter((s) => !isTerminal(s)).map(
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
                      maxLength={1000}
                      value={transferNotes}
                      onChange={(e) => setTransferNotes(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="w-full py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[48px]"
                  >
                    {actionBusy ? 'Saving Update...' : 'Save Location / Status Update'}
                  </button>
                </form>
              )}

              {drawerMode === 'disposition' && !isTerminal(selectedPkg.status) && (
                <form className="space-y-4" onSubmit={async (e) => {
                  e.preventDefault();
                  if (actionBusy || !dispositionConfirmed || !dispositionReason.trim()) return;
                  setActionBusy(true); setActionError(null);
                  try {
                    await disposePackageRecord({hotelId: hotel.id, pkg: selectedPkg, status: dispositionStatus, reason: dispositionReason, actor: employee});
                    setSelectedPkg(null);
                  } catch (err) {
                    setActionError(getFriendlyErrorMessage(err, 'Unable to record disposition.'));
                  } finally { setActionBusy(false); }
                }}>
                  <p className="text-xs text-amber-900 bg-amber-50 p-3 rounded-lg">Record an action already completed under hotel policy and applicable requirements. This removes the item from active inventory, not its history.</p>
                  <label className="block text-sm">Final disposition
                    <select className="block w-full border rounded-lg p-2" value={dispositionStatus} onChange={e => {setDispositionStatus(e.target.value as typeof dispositionStatus); setDispositionConfirmed(false);}}>
                      <option>Returned to Sender</option><option>Disposed</option><option>Donated</option>
                    </select>
                  </label>
                  <label className="block text-sm">Reason and contact attempts (required)
                    <textarea required maxLength={400} className="block w-full border rounded-lg p-2" value={dispositionReason} onChange={e => setDispositionReason(e.target.value)} />
                  </label>
                  <label className="flex gap-2 text-sm"><input type="checkbox" checked={dispositionConfirmed} onChange={e => setDispositionConfirmed(e.target.checked)} />I confirm the action is completed and complies with hotel policy and applicable requirements.</label>
                  <button type="submit" disabled={actionBusy || !dispositionConfirmed || !dispositionReason.trim()} className="w-full bg-teal-700 text-white rounded-lg p-3 disabled:opacity-50">Save disposition</button>
                </form>
              )}
              {drawerMode === 'correct' && canManageOrCorrect && (
                <form onSubmit={(e) => void handleCorrectionSubmit(e)} className="space-y-4">
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center gap-2">
                    <Edit3 className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>Manager/Admin corrections are recorded permanently in the audit log.</span>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Recipient Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={correctRecipient}
                      onChange={(e) => setCorrectRecipient(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Room Number
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={correctRoom}
                        onChange={(e) => setCorrectRoom(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Carrier
                      </label>
                      <select
                        value={correctCarrier}
                        onChange={(e) => setCorrectCarrier(e.target.value as CarrierType)}
                        className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                      >
                        {CARRIERS.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tracking Number
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={correctTracking}
                      onChange={(e) => setCorrectTracking(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm font-mono min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                    <select
                      value={correctStatus}
                      onChange={(e) => setCorrectStatus(e.target.value as PackageStatus)}
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white min-h-[44px]"
                    >
                      {STATUSES.filter((s) => s === selectedPkg.status || (!isTerminal(selectedPkg.status) && !isTerminal(s))).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Correction Reason (Required) *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={correctReason}
                      onChange={(e) => setCorrectReason(e.target.value)}
                      placeholder="e.g., Fixed misspelled guest surname from label"
                      className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm min-h-[44px]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="w-full py-3 rounded-xl bg-[#0A192F] text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 min-h-[48px]"
                  >
                    {actionBusy ? 'Saving Correction...' : 'Save Documented Correction'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      <CameraCaptureModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(blob) => void processLabelSource(blob)}
        title="Capture Shipping Label"
      />
    </div>
  );
};
