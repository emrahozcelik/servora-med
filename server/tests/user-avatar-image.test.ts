import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AppError } from '../src/errors/index.js';
import {
  AVATAR_MAX_BYTES,
  AVATAR_SIZE_PX,
  validateAvatarImage,
} from '../src/modules/people/avatar-image.js';

/**
 * PEOPLE-001 slice B: header validator unit tests.
 *
 * Structural fixtures are synthesized here (minimal JPEG SOI, APP0 JFIF, DQT,
 * SOF0, SOS, EOI; WebP VP8 / VP8L / VP8X+ALPH) with targeted corruptions.
 * The PR #643 review (P2-3) adds real browser-encoder images from
 * `fixtures/avatar/` (see the second half of this file).
 */

function u16be(value: number): Buffer {
  const bytes = Buffer.alloc(2);
  bytes.writeUInt16BE(value, 0);
  return bytes;
}

function u32le(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value, 0);
  return bytes;
}

function jpegSegment(marker: number, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.from([0xff, marker]), u16be(payload.length + 2), payload]);
}

const JFIF_PAYLOAD = Buffer.from([
  0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
  0x01, 0x01, // version 1.1
  0x00, // aspect ratio units
  0x00, 0x01, 0x00, 0x01, // 1:1 density
  0x00, 0x00, // no thumbnail
]);

function sof0Payload(width: number, height: number): Buffer {
  return Buffer.from([
    0x08, // precision
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, // components
    0x01, 0x11, 0x00,
    0x02, 0x11, 0x01,
    0x03, 0x11, 0x01,
  ]);
}

function jpeg(options: {
  width?: number;
  height?: number;
  app1?: boolean;
  app13?: boolean;
  app1AfterFrame?: boolean;
  secondFrame?: boolean;
  scan?: boolean;
} = {}): Buffer {
  const {
    width = 256, height = 256, app1 = false, app13 = false,
    app1AfterFrame = false, secondFrame = false, scan = true,
  } = options;
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8]), jpegSegment(0xe0, JFIF_PAYLOAD)];
  parts.push(jpegSegment(0xdb, Buffer.concat([Buffer.from([0x00]), Buffer.alloc(64, 1)])));
  if (app1) {
    parts.push(jpegSegment(0xe1, Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0', 'binary')));
  }
  if (app13) {
    parts.push(jpegSegment(0xed, Buffer.from('Photoshop 3.0\0', 'binary')));
  }
  parts.push(jpegSegment(0xc0, sof0Payload(width, height)));
  if (secondFrame) parts.push(jpegSegment(0xc0, sof0Payload(width, height)));
  if (app1AfterFrame) {
    parts.push(jpegSegment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'binary')));
  }
  if (scan) {
    // Minimal start-of-scan header followed by one entropy-coded byte.
    parts.push(jpegSegment(0xda, Buffer.from([0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00])));
    parts.push(Buffer.from([0x00]));
  }
  parts.push(Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

function vp8Payload(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(11);
  bytes[0] = 0x30; // key frame, version 0, shown, first partition size 1
  bytes[3] = 0x9d;
  bytes[4] = 0x01;
  bytes[5] = 0x2a;
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);
  return bytes;
}

function vp8lPayload(width: number, height: number): Buffer {
  const bits = (width - 1) | ((height - 1) << 14);
  const bytes = Buffer.alloc(5);
  bytes[0] = 0x2f;
  bytes.writeUInt32LE(bits >>> 0, 1);
  return bytes;
}

function vp8xPayload(width: number, height: number, flags = 0): Buffer {
  const bytes = Buffer.alloc(10);
  bytes[0] = flags;
  const w = width - 1;
  const h = height - 1;
  bytes[4] = w & 0xff;
  bytes[5] = (w >> 8) & 0xff;
  bytes[6] = (w >> 16) & 0xff;
  bytes[7] = h & 0xff;
  bytes[8] = (h >> 8) & 0xff;
  bytes[9] = (h >> 16) & 0xff;
  return bytes;
}

function webpChunk(fourCC: string, payload: Buffer): Buffer {
  const pad = payload.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);
  return Buffer.concat([Buffer.from(fourCC, 'ascii'), u32le(payload.length), payload, pad]);
}

function webp(...chunks: Buffer[]): Buffer {
  const body = Buffer.concat(chunks);
  return Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    u32le(body.length + 4),
    Buffer.from('WEBP', 'ascii'),
    body,
  ]);
}

function expectInvalid(contentType: string, bytes: Buffer): void {
  let thrown: unknown;
  try {
    validateAvatarImage(contentType, bytes);
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(AppError);
  const error = thrown as AppError;
  expect(error.code).toBe('AVATAR_INVALID_IMAGE');
  expect(error.statusCode).toBe(400);
  expect(error.message.length).toBeGreaterThan(0);
  expect(error.message).not.toMatch(/0x|Buffer|offset|segment|chunk|RIFF|VP8|SOF/i);
}

describe('validateAvatarImage constants', () => {
  it('matches the accepted contract limits', () => {
    expect(AVATAR_MAX_BYTES).toBe(204800);
    expect(AVATAR_SIZE_PX).toBe(256);
  });
});

describe('validateAvatarImage accepts contract images', () => {
  it('accepts a 256 × 256 JPEG (SOI, APP0 JFIF, DQT, SOF0, SOS, EOI)', () => {
    expect(validateAvatarImage('image/jpeg', jpeg())).toEqual({
      contentType: 'image/jpeg',
      width: 256,
      height: 256,
    });
  });

  it('accepts a 256 × 256 WebP VP8 (lossy) image', () => {
    const bytes = webp(webpChunk('VP8 ', vp8Payload(256, 256)));
    expect(validateAvatarImage('image/webp', bytes)).toEqual({
      contentType: 'image/webp',
      width: 256,
      height: 256,
    });
  });

  it('accepts a 256 × 256 WebP VP8L (lossless) image', () => {
    const bytes = webp(webpChunk('VP8L', vp8lPayload(256, 256)));
    expect(validateAvatarImage('image/webp', bytes)).toEqual({
      contentType: 'image/webp',
      width: 256,
      height: 256,
    });
  });

  it('accepts a 256 × 256 WebP VP8X with alpha (ALPH chunk)', () => {
    const bytes = webp(
      webpChunk('VP8X', vp8xPayload(256, 256, 0x10)),
      webpChunk('ALPH', Buffer.from([0x00])),
      webpChunk('VP8 ', vp8Payload(256, 256)),
    );
    expect(validateAvatarImage('image/webp', bytes)).toEqual({
      contentType: 'image/webp',
      width: 256,
      height: 256,
    });
  });
});

describe('validateAvatarImage rejects contract violations', () => {
  it('rejects a declared Content-Type other than image/webp or image/jpeg', () => {
    expectInvalid('image/png', jpeg());
    expectInvalid('image/gif', webp(webpChunk('VP8 ', vp8Payload(256, 256))));
  });

  it('rejects magic bytes that do not match the declared type', () => {
    expectInvalid('image/jpeg', webp(webpChunk('VP8 ', vp8Payload(256, 256))));
    expectInvalid('image/webp', jpeg());
  });

  it('rejects an empty buffer', () => {
    expectInvalid('image/jpeg', Buffer.alloc(0));
    expectInvalid('image/webp', Buffer.alloc(0));
  });

  it('rejects a buffer above AVATAR_MAX_BYTES', () => {
    expectInvalid('image/jpeg', Buffer.alloc(AVATAR_MAX_BYTES + 1));
  });

  it('rejects wrong JPEG dimensions', () => {
    expectInvalid('image/jpeg', jpeg({ width: 255, height: 256 }));
    expectInvalid('image/jpeg', jpeg({ width: 256, height: 512 }));
  });

  it('rejects wrong WebP dimensions', () => {
    expectInvalid('image/webp', webp(webpChunk('VP8 ', vp8Payload(128, 128))));
    expectInvalid('image/webp', webp(webpChunk('VP8L', vp8lPayload(512, 512))));
    expectInvalid(
      'image/webp',
      webp(webpChunk('VP8X', vp8xPayload(300, 300, 0x10)), webpChunk('ALPH', Buffer.from([0x00]))),
    );
  });

  it('rejects a JPEG with an APP1 (EXIF/XMP) segment', () => {
    expectInvalid('image/jpeg', jpeg({ app1: true }));
  });

  it('rejects a JPEG with an APP13 (Photoshop IRB) segment', () => {
    expectInvalid('image/jpeg', jpeg({ app13: true }));
  });

  it('rejects a JPEG without an EOI marker', () => {
    const bytes = jpeg();
    expectInvalid('image/jpeg', bytes.subarray(0, bytes.length - 2));
  });

  it('rejects a JPEG with a truncated segment', () => {
    const bytes = jpeg();
    // APP0 starts at 2: FF E0, length at 4..5. Claim more bytes than exist.
    bytes.writeUInt16BE(0x7fff, 4);
    expectInvalid('image/jpeg', bytes);
  });

  it('rejects a WebP whose RIFF size does not match the buffer length', () => {
    const bytes = webp(webpChunk('VP8 ', vp8Payload(256, 256)));
    bytes.writeUInt32LE(bytes.readUInt32LE(4) + 2, 4);
    expectInvalid('image/webp', bytes);
  });

  it('rejects WebP metadata and animation chunks', () => {
    const vp8 = webpChunk('VP8 ', vp8Payload(256, 256));
    expectInvalid('image/webp', webp(vp8, webpChunk('EXIF', Buffer.from([0x00]))));
    expectInvalid('image/webp', webp(vp8, webpChunk('XMP ', Buffer.from([0x00]))));
    expectInvalid('image/webp', webp(vp8, webpChunk('ICCP', Buffer.from([0x00]))));
    expectInvalid('image/webp', webp(vp8, webpChunk('ANIM', Buffer.alloc(6))));
  });

  it('rejects VP8X with the EXIF, XMP or animation flag set', () => {
    for (const flags of [0x08, 0x04, 0x02]) {
      expectInvalid(
        'image/webp',
        webp(webpChunk('VP8X', vp8xPayload(256, 256, flags)), webpChunk('ALPH', Buffer.from([0x00]))),
      );
    }
  });

  it('rejects a WebP chunk whose size runs past the buffer', () => {
    const bytes = webp(webpChunk('VP8 ', vp8Payload(256, 256)));
    // The single chunk header starts at 12; its size field is at 16..19.
    bytes.writeUInt32LE(0xffff, 16);
    expectInvalid('image/webp', bytes);
  });
});

describe('validateAvatarImage header walk hardening (lead review)', () => {
  it('rejects JPEG metadata placed after the frame header', () => {
    expectInvalid('image/jpeg', jpeg({ app1AfterFrame: true }));
  });

  it('rejects a JPEG without a scan or with two frame headers', () => {
    expectInvalid('image/jpeg', jpeg({ scan: false }));
    expectInvalid('image/jpeg', jpeg({ secondFrame: true }));
  });

  it('rejects an extended WebP without an image bitstream', () => {
    expectInvalid('image/webp', webp(webpChunk('VP8X', vp8xPayload(256, 256, 0x10)), webpChunk('ALPH', Buffer.alloc(4))));
  });

  it('rejects an extended WebP whose canvas differs from its bitstream', () => {
    expectInvalid('image/webp', webp(webpChunk('VP8X', vp8xPayload(256, 256)), webpChunk('VP8 ', vp8Payload(128, 128))));
  });

  it('rejects ALPH or a second bitstream outside the extended format', () => {
    expectInvalid('image/webp', webp(webpChunk('VP8 ', vp8Payload(256, 256)), webpChunk('ALPH', Buffer.alloc(4))));
    expectInvalid('image/webp', webp(webpChunk('VP8 ', vp8Payload(256, 256)), webpChunk('VP8L', vp8lPayload(256, 256))));
  });

  it('rejects a VP8X chunk that is not first', () => {
    expectInvalid('image/webp', webp(webpChunk('VP8 ', vp8Payload(256, 256)), webpChunk('VP8X', vp8xPayload(256, 256))));
  });
});

/**
 * PR #643 review P2-3: real browser-encoder output. `browser/` is what
 * Chromium 140 and WebKit 26 canvas.toBlob emit (metadata included);
 * `stripped/` is the same file after web/src/settings/avatar-metadata.ts.
 * Provenance: web/scripts/people-avatar-browser-fixtures.mjs and
 * fixtures/avatar/browser/manifest.json.
 */
const fixture = (path: string) => readFileSync(new URL(`./fixtures/avatar/${path}`, import.meta.url));
const REAL = [
  ['chromium-webp-lossy.webp', 'image/webp'],
  ['chromium-webp-lossless.webp', 'image/webp'],
  ['chromium-webp-alpha.webp', 'image/webp'],
  ['chromium-jpeg.jpg', 'image/jpeg'],
  ['webkit-jpeg.jpg', 'image/jpeg'],
] as const;

type JpegSegment = { marker: number; bytes: Buffer };

/** Splits a JPEG into SOI, marker segments (SOS includes its entropy data) and EOI. */
function jpegSegments(bytes: Buffer): JpegSegment[] {
  const segments: JpegSegment[] = [{ marker: 0xd8, bytes: bytes.subarray(0, 2) }];
  let offset = 2;
  while (offset < bytes.length) {
    const marker = bytes[offset + 1]!;
    if (marker === 0xd9) {
      segments.push({ marker, bytes: bytes.subarray(offset, offset + 2) });
      break;
    }
    let end = offset + 2 + bytes.readUInt16BE(offset + 2);
    if (marker === 0xda) {
      while (!(bytes[end] === 0xff && bytes[end + 1] !== 0x00 && !(bytes[end + 1]! >= 0xd0 && bytes[end + 1]! <= 0xd7))) end += 1;
    }
    segments.push({ marker, bytes: bytes.subarray(offset, end) });
    offset = end;
  }
  return segments;
}

function insertBefore(bytes: Buffer, marker: number, inserted: Buffer, occurrence: 'first' | 'last' = 'first'): Buffer {
  const segments = jpegSegments(bytes);
  const indexes = segments.flatMap((segment, index) => (segment.marker === marker ? [index] : []));
  const at = occurrence === 'first' ? indexes[0]! : indexes.at(-1)!;
  return Buffer.concat([
    ...segments.slice(0, at).map((segment) => segment.bytes),
    inserted,
    ...segments.slice(at).map((segment) => segment.bytes),
  ]);
}

function replaceSegment(bytes: Buffer, marker: number, edit: (segment: Buffer) => Buffer): Buffer {
  return Buffer.concat(jpegSegments(bytes).map((segment) => (segment.marker === marker ? edit(Buffer.from(segment.bytes)) : segment.bytes)));
}

function realWebpChunks(bytes: Buffer): Buffer[] {
  const chunks: Buffer[] = [];
  for (let offset = 12; offset < bytes.length;) {
    const size = bytes.readUInt32LE(offset + 4);
    const end = offset + 8 + size + (size & 1);
    chunks.push(Buffer.from(bytes.subarray(offset, end)));
    offset = end;
  }
  return chunks;
}

describe('validateAvatarImage on real browser encoder output (P2-3)', () => {
  it.each(REAL)('rejects unmodified %s because the encoder embedded metadata', (file, type) => {
    expectInvalid(type, fixture(`browser/${file}`));
  });

  it.each(REAL)('accepts %s after the web client strips its metadata', (file, type) => {
    expect(validateAvatarImage(type, fixture(`stripped/${file}`))).toEqual({ contentType: type, width: 256, height: 256 });
  });
});

describe('validateAvatarImage JPEG policy on real images (P2-3)', () => {
  const chromium = fixture('stripped/chromium-jpeg.jpg');
  const webkit = fixture('stripped/webkit-jpeg.jpg');
  const sofIndex = (bytes: Buffer) => jpegSegments(bytes).find((segment) => segment.marker === 0xc0)!;

  it('rejects every APPn other than a leading JFIF APP0, and comments', () => {
    const icc = jpegSegment(0xe2, Buffer.concat([Buffer.from('ICC_PROFILE\0\x01\x01', 'latin1'), Buffer.alloc(32)]));
    const mpf = jpegSegment(0xe2, Buffer.from('MPF\0II*\0', 'latin1'));
    const exif = jpegSegment(0xe1, Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0', 'latin1'));
    const adobe = jpegSegment(0xee, Buffer.from('Adobe\0\x64\0\0\0\0\x01', 'latin1'));
    const comment = jpegSegment(0xfe, Buffer.from('camera serial 1234', 'latin1'));
    for (const segment of [icc, mpf, exif, adobe, comment, jpegSegment(0xed, Buffer.from('Photoshop 3.0\0', 'latin1'))]) {
      expectInvalid('image/jpeg', insertBefore(chromium, 0xdb, segment));
    }
  });

  it('rejects metadata after the first scan and between scans', () => {
    const exif = jpegSegment(0xe1, Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0', 'latin1'));
    expectInvalid('image/jpeg', insertBefore(chromium, 0xd9, exif));
    expectInvalid('image/jpeg', insertBefore(webkit, 0xd9, jpegSegment(0xfe, Buffer.from('x', 'latin1'))));
  });

  it('accepts a second scan with its own Huffman table (progressive layout) and rejects APP1 between the scans', () => {
    const segments = jpegSegments(chromium);
    const dht = segments.find((segment) => segment.marker === 0xc4)!.bytes;
    const scan = segments.find((segment) => segment.marker === 0xda)!.bytes;
    const twoScans = insertBefore(chromium, 0xd9, Buffer.concat([dht, scan]));
    expect(validateAvatarImage('image/jpeg', twoScans)).toMatchObject({ width: 256, height: 256 });
    const exif = jpegSegment(0xe1, Buffer.from('Exif\0\0', 'latin1'));
    expectInvalid('image/jpeg', insertBefore(chromium, 0xd9, Buffer.concat([exif, scan])));
  });

  it('rejects bytes after EOI, including a hidden second image', () => {
    expectInvalid('image/jpeg', Buffer.concat([chromium, Buffer.from([0x00])]));
    expectInvalid('image/jpeg', Buffer.concat([chromium, webkit]));
  });

  it('rejects a JFIF APP0 that embeds a thumbnail or is not first', () => {
    expectInvalid('image/jpeg', replaceSegment(chromium, 0xe0, (segment) => {
      segment[16] = 1; segment[17] = 1; return segment;
    }));
    const app0 = jpegSegments(chromium).find((segment) => segment.marker === 0xe0)!.bytes;
    expectInvalid('image/jpeg', insertBefore(chromium, 0xc0, app0));
  });

  it('rejects unsupported frame types, precision and component counts', () => {
    for (const marker of [0xc3, 0xc5, 0xc9, 0xcb]) {
      expectInvalid('image/jpeg', replaceSegment(chromium, 0xc0, (segment) => { segment[1] = marker; return segment; }));
    }
    expectInvalid('image/jpeg', replaceSegment(chromium, 0xc0, (segment) => { segment[4] = 12; return segment; }));
    expectInvalid('image/jpeg', replaceSegment(chromium, 0xc0, (segment) => { segment[9] = 4; return segment; }));
    expect(sofIndex(chromium).bytes[9]).toBe(3);
  });

  it('rejects a scan without quantization tables, an empty scan and DNL/DAC markers', () => {
    const withoutDqt = Buffer.concat(jpegSegments(chromium).filter((segment) => segment.marker !== 0xdb).map((segment) => segment.bytes));
    expectInvalid('image/jpeg', withoutDqt);
    expectInvalid('image/jpeg', replaceSegment(chromium, 0xda, (segment) => { segment[4] = 0; return segment; }));
    expectInvalid('image/jpeg', insertBefore(chromium, 0xd9, jpegSegment(0xdc, Buffer.from([0x01, 0x00]))));
    expectInvalid('image/jpeg', insertBefore(chromium, 0xda, jpegSegment(0xcc, Buffer.from([0x00, 0x00]))));
  });

  it('keeps restart markers inside WebKit scans valid but rejects a malformed DRI', () => {
    expect(validateAvatarImage('image/jpeg', webkit)).toMatchObject({ width: 256 });
    expectInvalid('image/jpeg', replaceSegment(webkit, 0xdd, (segment) => Buffer.concat([segment.subarray(0, 3), Buffer.from([0x05, 0x00, 0x10, 0x00])])));
  });
});

describe('validateAvatarImage WebP container policy on real images (P2-3)', () => {
  const lossy = fixture('stripped/chromium-webp-lossy.webp');
  const alpha = fixture('stripped/chromium-webp-alpha.webp');
  const lossless = fixture('stripped/chromium-webp-lossless.webp');
  const rebuild = (chunks: Buffer[]) => webp(...chunks);
  const withVp8x = (bytes: Buffer, edit: (vp8x: Buffer) => void) => {
    const chunks = realWebpChunks(bytes);
    edit(chunks[0]!);
    return rebuild(chunks);
  };

  it('rebuilds the stripped fixtures byte for byte (helper sanity)', () => {
    expect(rebuild(realWebpChunks(lossy)).equals(lossy)).toBe(true);
    expect(rebuild(realWebpChunks(alpha)).equals(alpha)).toBe(true);
  });

  it('rejects ICCP, EXIF and XMP chunks with or without their VP8X flags', () => {
    const iccp = webpChunk('ICCP', Buffer.alloc(32));
    const [vp8x, ...rest] = realWebpChunks(lossy);
    expectInvalid('image/webp', rebuild([vp8x!, iccp, ...rest]));
    expectInvalid('image/webp', withVp8x(rebuild([vp8x!, iccp, ...rest]), (chunk) => { chunk[8]! |= 0x20; }));
    expectInvalid('image/webp', rebuild([vp8x!, ...rest, webpChunk('EXIF', Buffer.from('MM\0*', 'latin1'))]));
    expectInvalid('image/webp', rebuild([vp8x!, ...rest, webpChunk('XMP ', Buffer.from('<x:xmpmeta/>', 'latin1'))]));
  });

  it('rejects VP8X ICC, EXIF, XMP, animation and reserved bits without chunks', () => {
    for (const flag of [0x20, 0x08, 0x04, 0x02, 0x01, 0x40, 0x80]) {
      expectInvalid('image/webp', withVp8x(lossy, (chunk) => { chunk[8]! |= flag; }));
    }
    expectInvalid('image/webp', withVp8x(lossy, (chunk) => { chunk[10] = 1; }));
  });

  it('requires the alpha flag with ALPH and allows ALPH only before a lossy bitstream', () => {
    expectInvalid('image/webp', withVp8x(alpha, (chunk) => { chunk[8] = 0; }));
    const [vp8x, alph] = realWebpChunks(alpha);
    const [, vp8l] = realWebpChunks(lossless);
    expectInvalid('image/webp', rebuild([vp8x!, alph!, vp8l!]));
    const [, , vp8] = realWebpChunks(alpha);
    expectInvalid('image/webp', rebuild([vp8x!, vp8!, alph!]));
    const badHeader = Buffer.from(alph!); badHeader[8] = 0xc0;
    expectInvalid('image/webp', rebuild([vp8x!, badHeader, vp8!]));
  });

  it('rejects a VP8 interframe, a hidden frame, an oversize first partition and scaling bits', () => {
    const [vp8x, vp8] = realWebpChunks(lossy);
    const mutate = (edit: (chunk: Buffer) => void) => { const copy = Buffer.from(vp8!); edit(copy); return rebuild([vp8x!, copy]); };
    expectInvalid('image/webp', mutate((chunk) => { chunk[8]! |= 0x01; }));
    expectInvalid('image/webp', mutate((chunk) => { chunk[8]! &= ~0x10; }));
    expectInvalid('image/webp', mutate((chunk) => { chunk[8]! |= 0xe0; chunk[9] = 0xff; chunk[10] = 0xff; }));
    expectInvalid('image/webp', mutate((chunk) => { chunk[15]! |= 0x40; }));
  });

  it('rejects a VP8L header with non-zero version bits', () => {
    const [vp8x, vp8l] = realWebpChunks(lossless);
    const copy = Buffer.from(vp8l!); copy[12]! |= 0x20;
    expectInvalid('image/webp', rebuild([vp8x!, copy]));
  });

  it('rejects animation chunks, trailing bytes and an odd-length RIFF', () => {
    const [vp8x, ...rest] = realWebpChunks(lossy);
    expectInvalid('image/webp', rebuild([vp8x!, webpChunk('ANIM', Buffer.alloc(6)), ...rest]));
    expectInvalid('image/webp', Buffer.concat([lossy, Buffer.alloc(2)]));
    const odd = Buffer.concat([lossy, Buffer.alloc(1)]); odd.writeUInt32LE(odd.length - 8, 4);
    expectInvalid('image/webp', odd);
  });
});
