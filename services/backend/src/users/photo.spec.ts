import { decodePhoto, sniffImage, stripJpegMetadata } from './photo';

/** A minimal JPEG: SOI, an APP1 (EXIF) segment, a DQT segment, then SOS and image data. */
function jpeg(withExif: boolean) {
  const soi = Buffer.from([0xff, 0xd8]);
  const exif = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, 0x0a]), Buffer.from('Exif\0\0GPS'.slice(0, 8))]);
  const dqt = Buffer.from([0xff, 0xdb, 0x00, 0x04, 0x01, 0x02]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
  return Buffer.concat([soi, ...(withExif ? [exif] : []), dqt, sos]);
}

describe('profile photos', () => {
  it('recognises JPEG, PNG and WebP by their first bytes', () => {
    expect(sniffImage(jpeg(false))).toBe('image/jpeg');
    expect(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBe('image/png');
    expect(sniffImage(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
    expect(sniffImage(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
  });

  it('removes EXIF (location) from JPEGs and keeps the image data', () => {
    const clean = stripJpegMetadata(jpeg(true))!;
    expect(clean.equals(jpeg(false))).toBe(true);
    expect(clean.includes(Buffer.from('Exif'))).toBe(false);
    expect(stripJpegMetadata(Buffer.from([0xff, 0xd8, 0x00, 0x00, 0x00]))).toBeNull();
  });

  it('decodes a data URL, and refuses other files and oversized photos', () => {
    const r = decodePhoto(`data:image/jpeg;base64,${jpeg(true).toString('base64')}`);
    expect(r.mime).toBe('image/jpeg');
    expect(r.bytes.includes(Buffer.from('Exif'))).toBe(false);
    expect(() => decodePhoto(Buffer.from('GIF89a......').toString('base64'))).toThrow('Use a JPEG, PNG or WebP photo');
    expect(() => decodePhoto(Buffer.alloc(200_000, 1).toString('base64'))).toThrow('too large');
    expect(() => decodePhoto('not base64 at all!')).toThrow('could not be read');
  });
});
