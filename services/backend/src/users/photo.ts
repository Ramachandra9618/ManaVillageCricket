/** Largest photo accepted (apps shrink to about 320×320, which is far smaller). */
export const MAX_PHOTO_BYTES = 150_000;

export type PhotoMime = 'image/jpeg' | 'image/png' | 'image/webp';

/** The image type from its first bytes; the declared type is never trusted. */
export function sniffImage(b: Buffer): PhotoMime | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Removes the metadata segments (APP1–APP15: EXIF with GPS location, XMP, comments) from a JPEG so a photo
 * taken at home never reveals where. Image data is copied unchanged. Returns null if the file is not a well-formed JPEG.
 */
export function stripJpegMetadata(b: Buffer): Buffer | null {
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xda) {
      out.push(b.subarray(i)); // start of scan: the rest is image data
      return Buffer.concat(out);
    }
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) return null;
    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) out.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return null;
}

/** Decodes a base64 photo (optionally a data: URL) and checks it. Throws a user-facing message on failure. */
export function decodePhoto(input: string): { mime: PhotoMime; bytes: Buffer } {
  const base64 = input.replace(/^data:[^;,]+;base64,/, '');
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw new Error('The photo could not be read');
  let bytes = Buffer.from(base64, 'base64');
  if (bytes.length === 0) throw new Error('The photo is empty');
  if (bytes.length > MAX_PHOTO_BYTES) throw new Error('The photo is too large; choose a smaller one');
  const mime = sniffImage(bytes);
  if (!mime) throw new Error('Use a JPEG, PNG or WebP photo');
  if (mime === 'image/jpeg') {
    const clean = stripJpegMetadata(bytes);
    if (!clean) throw new Error('The photo could not be read');
    bytes = clean;
  }
  return { mime, bytes };
}
