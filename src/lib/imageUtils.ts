import { BrowserMultiFormatReader } from '@zxing/browser';
import { auth } from './firebase';

export interface CompressedImage {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
  bytes: number;
}

export async function compressImageSource(
  source: File | Blob | string,
  maxEdge = 1280,
  quality = 0.78
): Promise<CompressedImage> {
  const imgUrl =
    typeof source === 'string'
      ? source
      : URL.createObjectURL(source);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to load selected image.'));
      el.src = imgUrl;
    });

    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || 600) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas image processing unavailable.');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] ?? '';
    const bytes = Math.round((base64.length * 3) / 4);

    return {
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      width: targetW,
      height: targetH,
      bytes,
    };
  } finally {
    if (typeof source !== 'string') {
      URL.revokeObjectURL(imgUrl);
    }
  }
}

export async function detectBarcodeFromImage(dataUrl: string): Promise<string | null> {
  // 1. Try native BarcodeDetector if supported (Chrome/Android/Edge)
  try {
    const win = window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (img: HTMLImageElement) => Promise<Array<{ rawValue?: string }>>;
      };
    };
    if (win.BarcodeDetector) {
      const img = await loadHtmlImage(dataUrl);
      const detector = new win.BarcodeDetector({
        formats: ['code_128', 'code_39', 'qr_code', 'pdf417', 'ean_13', 'itf', 'data_matrix'],
      });
      const results = await detector.detect(img);
      const best = selectBestTrackingBarcode(results.map((r) => r.rawValue ?? '').filter(Boolean));
      if (best) return best;
    }
  } catch {
    // Fall through to ZXing
  }

  // 2. Fallback to pure-JS ZXing multi-format reader (iOS Safari, Firefox, Desktop)
  try {
    const reader = new BrowserMultiFormatReader();
    const img = await loadHtmlImage(dataUrl);
    const result = await reader.decodeFromImageElement(img);
    const text = result?.getText?.();
    if (text) {
      return text.trim();
    }
  } catch {
    // No barcode decoded locally — Gemini multimodal AI will still read printed tracking number
  }
  return null;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image load failed'));
    img.src = src;
  });
}

function selectBestTrackingBarcode(candidates: string[]): string | null {
  if (candidates.length === 0) return null;
  // Prefer UPS 1Z..., FedEx/USPS long numeric tracking barcodes over short reference numbers
  const ranked = [...candidates].sort((a, b) => scoreBarcode(b) - scoreBarcode(a));
  return ranked[0]?.trim() || null;
}

function scoreBarcode(code: string): number {
  const clean = code.replace(/\s+/g, '').toUpperCase();
  if (/^1Z[0-9A-Z]{16}$/.test(clean)) return 100; // UPS
  if (/^TBA[0-9]{10,15}$/.test(clean)) return 95; // Amazon
  if (/^(94|93|92|91|420)[0-9]{16,32}$/.test(clean)) return 90; // USPS
  if (/^[0-9]{12,22}$/.test(clean)) return 80; // FedEx / DHL / Carrier numeric
  if (clean.length >= 10 && clean.length <= 40) return 40;
  return 10;
}

export async function uploadPrivateMedia(
  hotelId: string,
  compressed: CompressedImage
): Promise<{ mediaId: string; accessToken: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required to upload property media.');
  }
  const idToken = await user.getIdToken();
  const res = await fetch('/api/media/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      hotelId,
      imageBase64: compressed.base64,
      mimeType: compressed.mimeType,
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'Failed to upload photo securely.');
  }
  return (await res.json()) as { mediaId: string; accessToken: string };
}

export async function fetchPrivateMediaUrl(
  hotelId: string,
  mediaId: string,
  accessToken: string
): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required.');
  }
  const idToken = await user.getIdToken();
  const res = await fetch(`/api/media/${encodeURIComponent(hotelId)}/${encodeURIComponent(mediaId)}`, {
    headers: {
      Authorization: `Bearer ${idToken}`,
      'X-Media-Token': accessToken,
    },
  });
  if (!res.ok) {
    throw new Error('Unable to load protected property image.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
