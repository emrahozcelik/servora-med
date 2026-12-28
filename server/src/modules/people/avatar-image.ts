import { AppError } from '../../errors/index.js';

/**
 * PEOPLE-001 slice B: pure-TypeScript header validation for a profile photo.
 *
 * Contract: docs/features/staff-avatar.md §4 "Image validation" and
 * DECISIONS.md PEOPLE-001. No native image library is allowed (the release
 * must stay linux-compat), so this module validates the container and its
 * headers only. It never decodes the JPEG scans or the VP8/VP8L bitstream, so
 * it does not prove that every pixel decodes (see the contract's "Scope of
 * the check"). The browser re-encodes to 256 × 256 WebP/JPEG in slice C, but
 * the server never trusts that: every rule below is enforced here before any
 * write.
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

// JPEG markers this validator understands. Everything else (APP1–APP15, COM,
// DNL, DAC, arithmetic/lossless/hierarchical SOFs, JPG extensions) is rejected.
const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const DQT = 0xdb;
const DHT = 0xc4;
const DRI = 0xdd;
const APP0 = 0xe0;
const BASELINE_OR_PROGRESSIVE_SOF = new Set([0xc0, 0xc1, 0xc2]);

/**
 * Walks the whole JPEG, not only the headers before the first scan: entropy
 * coded data is skipped (byte stuffing, RSTn and fill bytes), and every
 * marker between and after scans goes through the same allowlist. The only
 * application segment accepted is a thumbnail-free JFIF APP0 as the first
 * segment; ICC (APP2), EXIF/XMP (APP1), Photoshop IRB (APP13), Adobe (APP14)
 * and comments are metadata and fail (DECISIONS.md PEOPLE-001 D2). The first
 * EOI must be the last two bytes, so nothing can hide behind the image.
 */
function parseJpeg(bytes: Buffer): Dimensions {
  const length = bytes.length;
  if (length < 4 || bytes[0] !== 0xff || bytes[1] !== SOI) invalid();

  let offset = 2;
  let segmentIndex = 0;
  let frame: Dimensions | null = null;
  let componentCount = 0;
  let quantizationSeen = false;
  let scanSeen = false;

  for (;;) {
    if (offset >= length || bytes[offset] !== 0xff) invalid();
    let codeOffset = offset + 1;
    // JPEG allows 0xFF fill bytes before the marker code.
    while (codeOffset < length && bytes[codeOffset] === 0xff) codeOffset += 1;
    if (codeOffset >= length) invalid();
    const marker = bytes[codeOffset]!;

    if (marker === EOI) {
      if (!scanSeen || codeOffset + 1 !== length) invalid();
      return frame!;
    }

    // Every remaining accepted marker carries a big-endian segment length
    // that includes the two length bytes.
    if (codeOffset + 3 > length) invalid();
    const segmentLength = bytes.readUInt16BE(codeOffset + 1);
    if (segmentLength < 2) invalid();
    const payload = codeOffset + 3;
    const segmentEnd = codeOffset + 1 + segmentLength;
    if (segmentEnd > length) invalid();

    if (marker === APP0) {
      // JFIF only, first, without an embedded thumbnail (Xthumb = Ythumb = 0).
      if (segmentIndex !== 0 || segmentLength !== 16) invalid();
      if (bytes.toString('latin1', payload, payload + 5) !== 'JFIF\0') invalid();
      if (bytes[payload + 12] !== 0 || bytes[payload + 13] !== 0) invalid();
    } else if (marker === DQT || marker === DHT) {
      if (marker === DQT) quantizationSeen = true;
    } else if (marker === DRI) {
      if (segmentLength !== 4) invalid();
    } else if (BASELINE_OR_PROGRESSIVE_SOF.has(marker)) {
      if (frame !== null || scanSeen) invalid();
      componentCount = bytes[payload + 5] ?? 0;
      if (bytes[payload] !== 8) invalid();
      if (componentCount !== 1 && componentCount !== 3) invalid();
      if (segmentLength !== 8 + 3 * componentCount) invalid();
      const height = bytes.readUInt16BE(payload + 1);
      const width = bytes.readUInt16BE(payload + 3);
      if (width === 0 || height === 0) invalid();
      frame = { width, height };
    } else if (marker === SOS) {
      if (frame === null || !quantizationSeen) invalid();
      const scanComponents = bytes[payload] ?? 0;
      if (scanComponents < 1 || scanComponents > componentCount) invalid();
      if (segmentLength !== 6 + 2 * scanComponents) invalid();
      scanSeen = true;
      offset = skipEntropyCodedData(bytes, segmentEnd);
      segmentIndex += 1;
      continue;
    } else {
      invalid();
    }

    offset = segmentEnd;
    segmentIndex += 1;
  }
}

/** Returns the offset of the next marker after a scan's entropy-coded data. */
function skipEntropyCodedData(bytes: Buffer, start: number): number {
  const length = bytes.length;
  let index = start;
  while (index < length - 1) {
    if (bytes[index] === 0xff) {
      const next = bytes[index + 1]!;
      // 0xFF00 is a stuffed data byte; RST0–RST7 sit inside the scan.
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
        index += 2;
        continue;
      }
      return index;
    }
    index += 1;
  }
  return invalid();
}

function readUint24LE(bytes: Buffer, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16);
}

// VP8X flag bits (WebP container spec): reserved 0xC1, ICC 0x20, alpha 0x10,
// EXIF 0x08, XMP 0x04, animation 0x02.
const VP8X_FORBIDDEN_FLAGS = 0xc1 | 0x20 | 0x08 | 0x04 | 0x02;
const VP8X_ALPHA_FLAG = 0x10;

function parseVp8(bytes: Buffer, dataStart: number, chunkSize: number): Dimensions {
  if (chunkSize < 10) invalid();
  const frameTag = readUint24LE(bytes, dataStart);
  const keyFrame = (frameTag & 0x01) === 0;
  const version = (frameTag >> 1) & 0x07;
  const showFrame = (frameTag >> 4) & 0x01;
  const firstPartitionSize = frameTag >>> 5;
  if (!keyFrame || version > 3 || showFrame !== 1) invalid();
  if (firstPartitionSize === 0 || firstPartitionSize > chunkSize - 10) invalid();
  if (bytes[dataStart + 3] !== 0x9d || bytes[dataStart + 4] !== 0x01 || bytes[dataStart + 5] !== 0x2a) {
    invalid();
  }
  const rawWidth = bytes.readUInt16LE(dataStart + 6);
  const rawHeight = bytes.readUInt16LE(dataStart + 8);
  // Upscaling hints (top two bits) are not used by any browser encoder.
  if ((rawWidth >> 14) !== 0 || (rawHeight >> 14) !== 0) invalid();
  return { width: rawWidth, height: rawHeight };
}

function parseVp8l(bytes: Buffer, dataStart: number, chunkSize: number): Dimensions {
  if (chunkSize < 5 || bytes[dataStart] !== 0x2f) invalid();
  const bits = bytes.readUInt32LE(dataStart + 1);
  if ((bits >>> 29) !== 0) invalid();
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

/**
 * Accepts exactly two layouts: the simple format (one `VP8 ` or `VP8L`
 * chunk) and the extended format `VP8X [ALPH] VP8|VP8L` with no ICC, EXIF,
 * XMP or animation flag, zero reserved bits, the alpha flag only together
 * with an `ALPH` chunk before a lossy `VP8 ` bitstream, and a canvas equal to
 * the bitstream size. ICCP, EXIF, XMP, ANIM, ANMF and unknown chunks fail.
 */
function parseWebp(bytes: Buffer): Dimensions {
  const length = bytes.length;
  if (length < 20 || length % 2 !== 0) invalid();
  if (bytes.toString('latin1', 0, 4) !== 'RIFF') invalid();
  if (bytes.toString('latin1', 8, 12) !== 'WEBP') invalid();
  if (bytes.readUInt32LE(4) !== length - 8) invalid();

  const chunks: { fourCC: string; dataStart: number; size: number }[] = [];
  let offset = 12;
  while (offset < length) {
    if (offset + 8 > length) invalid();
    const fourCC = bytes.toString('latin1', offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > length) invalid();
    chunks.push({ fourCC, dataStart, size });
    offset = dataEnd + (size & 1);
    if (offset > length) invalid();
  }

  const [first, ...rest] = chunks;
  if (!first) invalid();
  if (first.fourCC === 'VP8 ' || first.fourCC === 'VP8L') {
    if (rest.length !== 0) invalid();
    return first.fourCC === 'VP8 '
      ? parseVp8(bytes, first.dataStart, first.size)
      : parseVp8l(bytes, first.dataStart, first.size);
  }
  if (first.fourCC !== 'VP8X' || first.size !== 10) invalid();
  const flags = bytes[first.dataStart]!;
  if ((flags & VP8X_FORBIDDEN_FLAGS) !== 0) invalid();
  if (bytes[first.dataStart + 1] !== 0 || bytes[first.dataStart + 2] !== 0 || bytes[first.dataStart + 3] !== 0) {
    invalid();
  }
  const canvas = {
    width: 1 + readUint24LE(bytes, first.dataStart + 4),
    height: 1 + readUint24LE(bytes, first.dataStart + 7),
  };

  let image: Dimensions;
  if (rest.length === 2 && rest[0]!.fourCC === 'ALPH' && rest[1]!.fourCC === 'VP8 ') {
    if ((flags & VP8X_ALPHA_FLAG) === 0) invalid();
    const alpha = rest[0]!;
    if (alpha.size < 1) invalid();
    const header = bytes[alpha.dataStart]!;
    // Reserved bits zero, compression 0/1, pre-processing 0/1.
    if ((header & 0xc0) !== 0 || (header & 0x03) > 1 || ((header >> 4) & 0x03) > 1) invalid();
    image = parseVp8(bytes, rest[1]!.dataStart, rest[1]!.size);
  } else if (rest.length === 1 && rest[0]!.fourCC === 'VP8 ') {
    image = parseVp8(bytes, rest[0]!.dataStart, rest[0]!.size);
  } else if (rest.length === 1 && rest[0]!.fourCC === 'VP8L') {
    image = parseVp8l(bytes, rest[0]!.dataStart, rest[0]!.size);
  } else {
    invalid();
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
