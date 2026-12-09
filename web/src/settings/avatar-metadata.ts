/**
 * PEOPLE-001 D2: the server rejects every metadata segment in a profile photo
 * (`server/src/modules/people/avatar-image.ts`). Browser canvas encoders add
 * some anyway: Chromium writes an sRGB ICC profile (WebP `ICCP`, JPEG
 * `APP2`), WebKit writes a small EXIF block (`APP1`) and a Photoshop IRB
 * (`APP13`). This module removes those containers' metadata without decoding
 * pixels, so the upload carries only the image data the server accepts.
 *
 * The canvas is drawn in the default sRGB colour space, so dropping the sRGB
 * profile does not change how the photo renders. The server stays the
 * authority: anything this module leaves in place is rejected there.
 */

const STRUCTURE_ERROR = 'Hazırlanan görsel okunamadı. Lütfen başka bir görsel seçin.';

function fail(): never {
  throw new Error(STRUCTURE_ERROR);
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}

function writeUint32LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function isJfifWithoutThumbnail(bytes: Uint8Array, payload: number, segmentLength: number): boolean {
  return segmentLength === 16
    && bytes[payload] === 0x4a && bytes[payload + 1] === 0x46 && bytes[payload + 2] === 0x49
    && bytes[payload + 3] === 0x46 && bytes[payload + 4] === 0x00
    && bytes[payload + 12] === 0 && bytes[payload + 13] === 0;
}

/** Drops APP1–APP15, COM and a thumbnail-carrying APP0; keeps everything else. */
function stripJpeg(bytes: Uint8Array): Uint8Array {
  const length = bytes.length;
  if (length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail();
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let kept = 0;

  for (;;) {
    if (offset >= length - 1 || bytes[offset] !== 0xff) fail();
    let codeOffset = offset + 1;
    while (codeOffset < length && bytes[codeOffset] === 0xff) codeOffset += 1;
    if (codeOffset >= length) fail();
    const marker = bytes[codeOffset]!;
    if (marker === 0xd9) {
      parts.push(new Uint8Array([0xff, 0xd9]));
      return concat(parts);
    }
    if (codeOffset + 3 > length) fail();
    const segmentLength = readUint16BE(bytes, codeOffset + 1);
    const segmentEnd = codeOffset + 1 + segmentLength;
    if (segmentLength < 2 || segmentEnd > length) fail();

    if (marker === 0xda) {
      // Copy the scan header and its entropy-coded data up to the next marker.
      let index = segmentEnd;
      while (index < length - 1) {
        if (bytes[index] === 0xff) {
          const next = bytes[index + 1]!;
          if (next !== 0x00 && !(next >= 0xd0 && next <= 0xd7)) break;
          index += 2;
        } else {
          index += 1;
        }
      }
      if (index >= length - 1) fail();
      parts.push(bytes.subarray(codeOffset - 1, index));
      offset = index;
      kept += 1;
      continue;
    }

    const isApp = marker >= 0xe0 && marker <= 0xef;
    const keepApp0 = marker === 0xe0 && kept === 0 && isJfifWithoutThumbnail(bytes, codeOffset + 3, segmentLength);
    if ((!isApp || keepApp0) && marker !== 0xfe) {
      parts.push(bytes.subarray(codeOffset - 1, segmentEnd));
      kept += 1;
    }
    offset = segmentEnd;
  }
}

const WEBP_METADATA_CHUNKS = new Set(['ICCP', 'EXIF', 'XMP ']);
// VP8X flags for ICC (0x20), EXIF (0x08) and XMP (0x04).
const WEBP_METADATA_FLAGS = 0x20 | 0x08 | 0x04;

/** Drops ICCP/EXIF/XMP chunks, clears their VP8X flags and rewrites the RIFF size. */
function stripWebp(bytes: Uint8Array): Uint8Array {
  const length = bytes.length;
  const ascii = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (length < 20 || ascii(0) !== 'RIFF' || ascii(8) !== 'WEBP') fail();
  if (readUint32LE(bytes, 4) !== length - 8) fail();

  const parts: Uint8Array[] = [];
  let offset = 12;
  while (offset < length) {
    if (offset + 8 > length) fail();
    const fourCC = ascii(offset);
    const size = readUint32LE(bytes, offset + 4);
    const end = offset + 8 + size + (size & 1);
    if (end > length) fail();
    if (!WEBP_METADATA_CHUNKS.has(fourCC)) {
      const chunk = bytes.slice(offset, end);
      if (fourCC === 'VP8X') chunk[8] = chunk[8]! & ~WEBP_METADATA_FLAGS;
      parts.push(chunk);
    }
    offset = end;
  }

  const body = concat(parts);
  const result = new Uint8Array(12 + body.length);
  result.set(bytes.subarray(0, 12), 0);
  writeUint32LE(result, 4, body.length + 4);
  result.set(body, 12);
  return result;
}

export function stripAvatarMetadata(bytes: Uint8Array, type: 'image/webp' | 'image/jpeg'): Uint8Array {
  return type === 'image/jpeg' ? stripJpeg(bytes) : stripWebp(bytes);
}
