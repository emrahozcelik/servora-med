import { AppError } from '../../errors/index.js';

/**
 * PEOPLE-001 slice B: pure-TypeScript header validation for a profile photo.
 *
 * Contract: docs/features/staff-avatar.md §4 "Image validation" and
 * DECISIONS.md PEOPLE-001. No native image library is allowed (the release
 * must stay linux-compat), so this module only walks the container headers.
 * The browser re-encodes to 256 × 256 WebP/JPEG in slice C, but the server
 * never trusts that: every rule below is enforced here before any write.
 */

export const AVATAR_MAX_BYTES = 204800;
export const AVATAR_SIZE_PX = 256;

export type AvatarImageContentType = 'image/webp' | 'image/jpeg';

export type ValidatedAvatarImage = {
  contentType: AvatarImageContentType;
  width: number;
  height: number;
};

const INVALID_IMAGE_MESSAGE =
  'Profil fotoğrafı geçersiz. Lütfen 256 × 256 boyutunda bir WebP veya JPEG görsel yükleyin.';

function invalid(): never {
  throw new AppError('AVATAR_INVALID_IMAGE', 400, INVALID_IMAGE_MESSAGE);
}

type Dimensions = { width: number; height: number };

function parseJpeg(bytes: Buffer): Dimensions {
  const length = bytes.length;
  if (length < 4) invalid();
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) invalid();
  if (bytes[length - 2] !== 0xff || bytes[length - 1] !== 0xd9) invalid();

  let offset = 2;
  let frame: Dimensions | null = null;
  while (offset < length - 2) {
    if (bytes[offset] !== 0xff) invalid();
    // JPEG allows 0xFF fill bytes before the marker code.
    let codeOffset = offset + 1;
    while (codeOffset < length && bytes[codeOffset] === 0xff) codeOffset += 1;
    if (codeOffset >= length - 2) invalid();
    const marker = bytes[codeOffset]!;

    if (marker === 0xd8 || marker === 0xd9) invalid();
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset = codeOffset + 1;
      continue;
    }

    // Every other marker carries a two-byte big-endian segment length that
    // includes the length bytes themselves.
    if (codeOffset + 3 > length) invalid();
    const segmentLength = bytes.readUInt16BE(codeOffset + 1);
    if (segmentLength < 2) invalid();
    const segmentEnd = codeOffset + 1 + segmentLength;
    if (segmentEnd > length) invalid();

    // EXIF/XMP (APP1) and Photoshop IRB (APP13) metadata are rejected outright.
    if (marker === 0xe1 || marker === 0xed) invalid();

    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (frame !== null) invalid();
      if (segmentLength < 8) invalid();
      if (codeOffset + 8 > segmentEnd) invalid();
      const height = bytes.readUInt16BE(codeOffset + 4);
      const width = bytes.readUInt16BE(codeOffset + 6);
      if (width === 0 || height === 0) invalid();
      frame = { width, height };
    }

    // Walk every header segment up to start-of-scan so metadata placed after
    // the frame header is still rejected. A scan before any SOF is unreadable.
    if (marker === 0xda) {
      if (frame === null) invalid();
      return frame;
    }

    offset = segmentEnd;
  }

  invalid();
}

function readUint24LE(bytes: Buffer, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16);
}

function parseWebp(bytes: Buffer): Dimensions {
  const length = bytes.length;
  if (length < 12) invalid();
  if (bytes.toString('ascii', 0, 4) !== 'RIFF') invalid();
  if (bytes.toString('ascii', 8, 12) !== 'WEBP') invalid();
  if (bytes.readUInt32LE(4) !== length - 8) invalid();

  let offset = 12;
  let canvas: Dimensions | null = null;
  let image: Dimensions | null = null;
  let chunkCount = 0;

  while (offset < length) {
    chunkCount += 1;
    if (offset + 8 > length) invalid();
    const fourCC = bytes.toString('ascii', offset, offset + 4);
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > length) invalid();

    // Only the image payload, alpha plane and extended header chunks are
    // accepted; EXIF, XMP, ICCP, ANIM and ANMF all fail here.
    if (fourCC !== 'VP8 ' && fourCC !== 'VP8L' && fourCC !== 'VP8X' && fourCC !== 'ALPH') {
      invalid();
    }

    if (fourCC === 'VP8X') {
      if (chunkSize < 10) invalid();
      if (offset !== 12) invalid();
      const flags = bytes[dataStart]!;
      // EXIF (0x08), XMP (0x04) and animation (0x02) flags are rejected.
      if ((flags & 0x0e) !== 0) invalid();
      canvas = {
        width: 1 + readUint24LE(bytes, dataStart + 4),
        height: 1 + readUint24LE(bytes, dataStart + 7),
      };
    } else if (fourCC === 'VP8 ') {
      if (chunkSize < 10) invalid();
      if (image !== null) invalid();
      if (
        bytes[dataStart + 3] !== 0x9d ||
        bytes[dataStart + 4] !== 0x01 ||
        bytes[dataStart + 5] !== 0x2a
      ) {
        invalid();
      }
      const width = bytes.readUInt16LE(dataStart + 6) & 0x3fff;
      const height = bytes.readUInt16LE(dataStart + 8) & 0x3fff;
      image = { width, height };
    } else if (fourCC === 'VP8L') {
      if (chunkSize < 5) invalid();
      if (image !== null) invalid();
      if (bytes[dataStart] !== 0x2f) invalid();
      const bits = bytes.readUInt32LE(dataStart + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >>> 14) & 0x3fff) + 1;
      image = { width, height };
    }
    // ALPH carries no dimensions; VP8X is the authoritative canvas.

    offset = dataEnd + (chunkSize & 1);
    if (offset > length) invalid();
  }

  // A file must carry exactly one image bitstream. The simple format is a
  // single VP8/VP8L chunk; ALPH is only valid in the extended format, whose
  // canvas must match the bitstream it describes.
  if (image === null) invalid();
  if (canvas === null) {
    if (chunkCount !== 1) invalid();
    return image;
  }
  if (canvas.width !== image.width || canvas.height !== image.height) invalid();
  return canvas;
}

export function validateAvatarImage(
  contentType: string,
  bytes: Buffer,
): ValidatedAvatarImage {
  if (contentType !== 'image/webp' && contentType !== 'image/jpeg') invalid();
  if (bytes.length < 1 || bytes.length > AVATAR_MAX_BYTES) invalid();

  const dimensions = contentType === 'image/jpeg' ? parseJpeg(bytes) : parseWebp(bytes);
  if (dimensions.width !== AVATAR_SIZE_PX || dimensions.height !== AVATAR_SIZE_PX) {
    invalid();
  }

  return { contentType, width: dimensions.width, height: dimensions.height };
}
