import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { auth, currentMonthKey, db, handleFirestoreError, OperationType } from './firebase';
import type { AIModelId, HotelProperty } from '../types';

export interface PackageExtractionResult {
  recipientName: string;
  trackingNumber: string;
  carrier: 'UPS' | 'FedEx' | 'USPS' | 'DHL' | 'Amazon' | 'Other';
  senderOrMerchant: string;
  deliveryInfo: string;
  uncertainFields: string[];
  warnings: string[];
  modelUsed: string;
}

export interface FoundItemAnalysisResult {
  dateFound?: string;
  tagExtractionAvailable?: boolean;
  foundByName?: string;
  roomNumber?: string;
  locationFound?: string;
  category: string;
  itemType: string;
  color: string;
  visibleBrand: string;
  distinguishingCharacteristics: string;
  summary: string;
  keywords: string[];
  isSensitiveDocumentOrValuable: boolean;
  sensitiveReason: string;
  modelUsed: string;
}

export interface AISearchMatch {
  id: string;
  matchStrength: 'High' | 'Medium' | 'Possible';
  matchReason: string;
}

async function incrementHotelAiUsage(hotel: HotelProperty): Promise<void> {
  const monthKey = currentMonthKey();
  const nextCount = hotel.aiUsageMonthKey === monthKey ? hotel.aiUsageCount + 1 : 1;
  const hotelPath = `hotels/${hotel.id}`;
  try {
    await updateDoc(doc(db, 'hotels', hotel.id), {
      aiUsageMonthKey: monthKey,
      aiUsageCount: nextCount,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, hotelPath);
  }
}

async function assertAiQuota(hotel: HotelProperty, simulateOutage: boolean, idToken: string): Promise<void> {
  if (simulateOutage) {
    throw new Error('AI service outage simulation is active. Continue using manual entry.');
  }
  if (!hotel.aiEnabled) {
    throw new Error('AI processing is disabled in property settings. Enter details manually.');
  }
  const monthKey = currentMonthKey();
  const currentUsage = hotel.aiUsageMonthKey === monthKey ? hotel.aiUsageCount : 0;
  if (hotel.aiMonthlyLimit > 0 && currentUsage >= hotel.aiMonthlyLimit) {
    // Server-metered freemium pilots and unlimited properties use the credit policy.
    const summary = await fetch('/api/billing/summary?hotelId='+encodeURIComponent(hotel.id), {
      headers: {Authorization: 'Bearer '+idToken},
      cache: 'no-store',
    }).then(response => response.ok ? response.json() : null).catch(() => null);
    if(summary?.kind==='live'&&(summary.unlimited===true||summary.freemiumPilot===true))return;
    throw new Error(
      `Monthly AI limit (${hotel.aiMonthlyLimit}) reached for this property. Manual entry remains fully operational.`
    );
  }
}

export async function extractPackageWithAI(params: {
  hotel: HotelProperty;
  imageBase64: string;
  mimeType: string;
  barcodeHint?: string | null;
  simulateOutage?: boolean;
  idempotencyKey?: string;
}): Promise<PackageExtractionResult> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  const idToken = await user.getIdToken();
  await assertAiQuota(params.hotel, Boolean(params.simulateOutage), idToken);

  const res = await fetch('/api/ai/extract-package', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      hotelId: params.hotel.id,
      imageBase64: params.imageBase64,
      mimeType: params.mimeType,
      barcodeHint: params.barcodeHint ?? '',
      modelOverride: params.hotel.aiModel as AIModelId,
      simulateOutage: Boolean(params.simulateOutage),
      idempotencyKey: params.idempotencyKey,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<PackageExtractionResult> & { error?: string };
  window.dispatchEvent(new CustomEvent('rentrack:ai-credit-refresh',{detail:{hotelId:params.hotel.id}}));
  if (!res.ok) {
    throw new Error(data.error || 'AI label extraction unavailable. Please enter details manually.');
  }
  await incrementHotelAiUsage(params.hotel);
  return data as PackageExtractionResult;
}

export async function analyzeFoundItemWithAI(params: {
  hotel: HotelProperty;
  images: Array<{ base64: string; mimeType: string }>;
  simulateOutage?: boolean;
  idempotencyKey?: string;
}): Promise<FoundItemAnalysisResult> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  const idToken = await user.getIdToken();
  await assertAiQuota(params.hotel, Boolean(params.simulateOutage), idToken);

  const res = await fetch('/api/ai/analyze-found-item', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      hotelId: params.hotel.id,
      images: params.images,
      categories: params.hotel.itemCategories,
      modelOverride: params.hotel.aiModel as AIModelId,
      simulateOutage: Boolean(params.simulateOutage),
      idempotencyKey: params.idempotencyKey,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<FoundItemAnalysisResult> & { error?: string };
  window.dispatchEvent(new CustomEvent('rentrack:ai-credit-refresh',{detail:{hotelId:params.hotel.id}}));
  if (!res.ok) {
    throw new Error(data.error || 'AI item analysis unavailable. Please describe the item manually.');
  }
  await incrementHotelAiUsage(params.hotel);
  return data as FoundItemAnalysisResult;
}

export async function searchLostFoundWithAI(params: {
  hotel: HotelProperty;
  query: string;
  candidates: Array<{
    id: string;
    itemCode: string;
    category: string;
    itemType: string;
    color?: string;
    brand?: string;
    description: string;
    locationFound: string;
    dateFound: string;
    keywords: string[];
  }>;
  simulateOutage?: boolean;
}): Promise<{ matches: AISearchMatch[]; disclaimer: string }> {
  const user = auth.currentUser;
  if (!user) throw new Error('Authentication required.');
  const idToken = await user.getIdToken();
  await assertAiQuota(params.hotel, Boolean(params.simulateOutage), idToken);

  const res = await fetch('/api/ai/search-lost-found', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      hotelId: params.hotel.id,
      query: params.query,
      candidates: params.candidates,
      modelOverride: params.hotel.aiModel as AIModelId,
      simulateOutage: Boolean(params.simulateOutage),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    matches?: AISearchMatch[];
    disclaimer?: string;
    error?: string;
  };
  window.dispatchEvent(new CustomEvent('rentrack:ai-credit-refresh',{detail:{hotelId:params.hotel.id}}));
  if (!res.ok) {
    throw new Error(data.error || 'AI search unavailable. Showing keyword search results instead.');
  }
  await incrementHotelAiUsage(params.hotel);
  return {
    matches: data.matches ?? [],
    disclaimer:
      data.disclaimer ??
      'AI match suggestions are assistive only. Staff must verify ownership before release.',
  };
}
