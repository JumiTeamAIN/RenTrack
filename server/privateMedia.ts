import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
export const MAX_MEDIA_BYTES = 2.5 * 1024 * 1024;

export function mediaObjectKey(hotelId: string, mediaId: string): string {
  if (!ID.test(hotelId) || !ID.test(mediaId)) throw new Error('Invalid media identifier.');
  return `rentrack/v1/hotels/${hotelId}/${mediaId}`;
}

export function isActiveMediaMember(data: Record<string, unknown>, hotelId: string, uid: string): boolean {
  return data.hotelId === hotelId && data.uid === uid && data.status === 'active'
    && ['associate', 'manager', 'hotel_admin'].includes(String(data.role));
}

export function hashMediaToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function mediaTokenMatches(expectedHash: unknown, token: string): boolean {
  if (typeof expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHash)
      || !/^[a-f0-9]{48}$/.test(token)) return false;
  return timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(hashMediaToken(token), 'hex'));
}

export function isMediaImage(buffer: Buffer, mimeType: string): boolean {
  if (!MEDIA_TYPES.has(mimeType) || !buffer.length || buffer.length > MAX_MEDIA_BYTES) return false;
  if (mimeType === 'image/jpeg') return buffer.length >= 4 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
  if (mimeType === 'image/png') return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
}

export interface StoredMediaMeta {
  hotelId: string;
  mediaId: string;
  tokenHash: string;
  mimeType: string;
  uploadedByUid: string;
}
export interface MediaBackend {
  put(key: string, bytes: Buffer, meta: StoredMediaMeta): Promise<void>;
  metadata(key: string): Promise<StoredMediaMeta | null>;
  read(key: string): Promise<Buffer>;
}
export class MediaAccessDenied extends Error {}

export async function savePrivateMedia(store: MediaBackend, hotelId: string, uid: string, mediaId: string, bytes: Buffer, mimeType: string) {
  if (!isMediaImage(bytes, mimeType)) throw new Error('Invalid image data.');
  const key = mediaObjectKey(hotelId, mediaId);
  const accessToken = randomBytes(24).toString('hex');
  await store.put(key, bytes, { hotelId, mediaId, tokenHash: hashMediaToken(accessToken), mimeType, uploadedByUid: uid });
  return { mediaId, accessToken };
}

export async function loadPrivateMedia(store: MediaBackend, hotelId: string, mediaId: string, token: string) {
  const key = mediaObjectKey(hotelId, mediaId);
  const meta = await store.metadata(key);
  if (!meta) return null;
  if (meta.hotelId !== hotelId || meta.mediaId !== mediaId || !MEDIA_TYPES.has(meta.mimeType)
      || !mediaTokenMatches(meta.tokenHash, token)) throw new MediaAccessDenied('Access denied to property media.');
  const bytes = await store.read(key);
  if (!isMediaImage(bytes, meta.mimeType)) throw new Error('Stored media is invalid.');
  return { bytes, mimeType: meta.mimeType };
}
