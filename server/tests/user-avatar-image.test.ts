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
 * Every fixture is synthesized here (no binary files, no new dependency):
 * a minimal JPEG (SOI, APP0 JFIF, SOF0, EOI), WebP VP8 / VP8L / VP8X+ALPH,
 * and targeted corruptions of those buffers.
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
  const bytes = Buffer.alloc(10);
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
  it('accepts a 256 × 256 JPEG (SOI, APP0 JFIF, SOF0, EOI)', () => {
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
