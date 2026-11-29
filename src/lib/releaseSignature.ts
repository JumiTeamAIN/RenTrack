import { BLUEPRINT_LIMITS } from '../types';

// Do not slice a base64 data URL: that destroys the captured evidence.
export function validateReleaseSignature(value?: string): string | undefined {
  if (!value) return undefined;
  if (value.length > BLUEPRINT_LIMITS.signatureMax) {
    throw new Error('The signature image is too large to save. Clear it and sign again.');
  }
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length % 4 !== 0) {
    throw new Error('The signature image is invalid. Clear it and sign again.');
  }
  return value;
}

// Preserve the complete signature by encoding it, not chopping the string.
export function encodeReleaseSignature(canvas: HTMLCanvasElement): string {
  const png = canvas.toDataURL('image/png');
  if (png.length <= BLUEPRINT_LIMITS.signatureMax) return validateReleaseSignature(png)!;
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const context = copy.getContext('2d');
  if (!context) throw new Error('Unable to prepare the signature image.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, copy.width, copy.height);
  context.drawImage(canvas, 0, 0);
  for (const quality of [0.85, 0.7, 0.55]) {
    const jpeg = copy.toDataURL('image/jpeg', quality);
    if (jpeg.length <= BLUEPRINT_LIMITS.signatureMax) return validateReleaseSignature(jpeg)!;
  }
  throw new Error('The signature image is too large to save. Clear it and sign again.');
}
