import assert from 'node:assert/strict';
import { isActiveMediaMember, mediaObjectKey, isMediaImage, savePrivateMedia, loadPrivateMedia, hashMediaToken, mediaTokenMatches, MediaAccessDenied, type MediaBackend, type StoredMediaMeta } from './server/privateMedia';

async function main() {
  for (const role of ['associate', 'manager', 'hotel_admin']) {
    assert.equal(isActiveMediaMember({ hotelId: 'hotel_a', uid: 'user_a', status: 'active', role }, 'hotel_a', 'user_a'), true);
  }
  const member = { hotelId: 'hotel_a', uid: 'user_a', status: 'active', role: 'associate' };
  assert.equal(isActiveMediaMember(member, 'hotel_b', 'user_a'), false);
  assert.equal(isActiveMediaMember(member, 'hotel_a', 'user_b'), false);
  assert.equal(isActiveMediaMember({ ...member, status: 'deactivated' }, 'hotel_a', 'user_a'), false);
  assert.equal(isActiveMediaMember({ ...member, role: 'unknown' }, 'hotel_a', 'user_a'), false);
  assert.equal(isActiveMediaMember({}, 'hotel_a', 'user_a'), false);
  assert.throws(() => mediaObjectKey('../hotel_b', 'media_a'));
  assert.throws(() => mediaObjectKey('hotel_a', '../media_b'));
  assert.notEqual(mediaObjectKey('hotel_a', 'media_a'), mediaObjectKey('hotel_b', 'media_a'));

  // Independent backend instances share the same mock object store, not process-local route state.
  const objects = new Map<string, { bytes: Buffer; meta: StoredMediaMeta }>();
  const backend = (): MediaBackend => ({
    async put(key, bytes, meta) {
      if (objects.has(key)) throw new Error('Object already exists');
      objects.set(key, { bytes: Buffer.from(bytes), meta: { ...meta } });
    },
    async metadata(key) { return objects.get(key)?.meta ?? null; },
    async read(key) { const obj = objects.get(key); if (!obj) throw new Error('Missing'); return Buffer.from(obj.bytes); },
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aAuoAAAAASUVORK5CYII=', 'base64');
  assert.equal(isMediaImage(png, 'image/png'), true);
  assert.equal(isMediaImage(png, 'image/jpeg'), false);
  assert.equal(isMediaImage(Buffer.alloc(3 * 1024 * 1024), 'image/png'), false);
  const saved = await savePrivateMedia(backend(), 'hotel_a', 'user_a', 'media_a', png, 'image/png');
  assert.equal(saved.accessToken.length, 48);
  const object = objects.get(mediaObjectKey('hotel_a', 'media_a'))!;
  assert.equal(object.meta.tokenHash, hashMediaToken(saved.accessToken));
  assert.equal(JSON.stringify(object.meta).includes(saved.accessToken), false);
  assert.equal(mediaTokenMatches(object.meta.tokenHash, saved.accessToken), true);
  assert.equal(mediaTokenMatches(object.meta.tokenHash, 'bad'), false);
  const loaded = await loadPrivateMedia(backend(), 'hotel_a', 'media_a', saved.accessToken);
  assert.deepEqual(loaded?.bytes, png);
  assert.equal(loaded?.mimeType, 'image/png');
  await assert.rejects(loadPrivateMedia(backend(), 'hotel_a', 'media_a', '0'.repeat(48)), MediaAccessDenied);
  assert.equal(await loadPrivateMedia(backend(), 'hotel_b', 'media_a', saved.accessToken), null);
  await assert.rejects(savePrivateMedia(backend(), 'hotel_a', 'user_a', 'media_a', png, 'image/png'), /already exists/);
  await assert.rejects(savePrivateMedia(backend(), 'hotel_a', 'user_a', 'media_b', png, 'image/jpeg'), /Invalid image/);
  object.meta.hotelId = 'hotel_b';
  await assert.rejects(loadPrivateMedia(backend(), 'hotel_a', 'media_a', saved.accessToken), MediaAccessDenied);
  console.log('PASS private media membership, tenant paths, token checks, image validation and mock storage round trip');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
