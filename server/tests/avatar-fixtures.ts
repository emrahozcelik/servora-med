/**
 * PEOPLE-001 slice B test fixtures: minimal 256 × 256 WebP and JPEG buffers,
 * synthesized in memory (no binary files, no dependency). They satisfy
 * `server/src/modules/people/avatar-image.ts` exactly:
 *
 * - WebP: RIFF/WEBP with one `VP8 ` key frame chunk (shown, non-empty first
 *   partition) whose start code and dimensions are 256 × 256.
 * - JPEG: SOI, APP0 JFIF, DQT (one table byte carries `seed` so the bytes
 *   vary without touching the structure rules), SOF0 256 × 256, SOS and EOI.
 *
 * Real browser-encoder images live in `fixtures/avatar/` (P2-3).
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

/** `seed` varies one quantization table byte while staying valid. */
export function jpegAvatarBytes(seed = 0): Buffer {
  const table = Buffer.alloc(65, 1);
  table[0] = 0x00; // 8-bit table 0
  table[1] = 1 + (seed % 250);
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8]), jpegSegment(0xe0, JFIF_PAYLOAD), jpegSegment(0xdb, table)];
  parts.push(jpegSegment(0xc0, sof0Payload(256, 256)));
  // Minimal start-of-scan header followed by one entropy-coded byte.
  parts.push(jpegSegment(0xda, Buffer.from([0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00])));
  parts.push(Buffer.from([0x00]));
  parts.push(Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

export function webpAvatarBytes(): Buffer {
  const payload = Buffer.alloc(12); // even, so the chunk needs no pad byte
  payload[0] = 0x30; // key frame, version 0, shown, first partition size 1
  payload[3] = 0x9d;
  payload[4] = 0x01;
  payload[5] = 0x2a;
  payload.writeUInt16LE(256, 6);
  payload.writeUInt16LE(256, 8);

  const body = Buffer.concat([Buffer.from('VP8 ', 'ascii'), u32le(payload.length), payload]);
  return Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    u32le(body.length + 4),
    Buffer.from('WEBP', 'ascii'),
    body,
  ]);
}
