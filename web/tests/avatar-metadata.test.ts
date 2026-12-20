import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { prepareAvatarBlob } from '../src/settings/avatar-image';
import { stripAvatarMetadata } from '../src/settings/avatar-metadata';

/**
 * PEOPLE-001 (PR #643 review P2-3): the real browser-encoder fixtures from
 * `web/scripts/people-avatar-browser-fixtures.mjs` carry metadata the server
 * rejects (Chromium ICC, WebKit EXIF + Photoshop IRB). Stripping them must be
 * byte-exact against the committed `stripped/` copies, which the server tests
 * accept. `PEOPLE_AVATAR_WRITE_FIXTURES=1` regenerates those copies.
 */

const fixtureRoot = resolve(process.cwd(), '../server/tests/fixtures/avatar');
const fixtures = [
  ['chromium-webp-lossy.webp', 'image/webp'],
  ['chromium-webp-lossless.webp', 'image/webp'],
  ['chromium-webp-alpha.webp', 'image/webp'],
  ['chromium-jpeg.jpg', 'image/jpeg'],
  ['webkit-jpeg.jpg', 'image/jpeg'],
] as const;

const writeFixtures = process.env.PEOPLE_AVATAR_WRITE_FIXTURES === '1';

function read(path: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(fixtureRoot, path)));
}

function webpChunks(bytes: Uint8Array): Array<{ fourCC: string; data: Uint8Array }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Array<{ fourCC: string; data: Uint8Array }> = [];
  for (let offset = 12; offset < bytes.length;) {
    const size = view.getUint32(offset + 4, true);
    chunks.push({
      fourCC: String.fromCharCode(...bytes.subarray(offset, offset + 4)),
      data: bytes.subarray(offset + 8, offset + 8 + size),
    });
    offset += 8 + size + (size & 1);
  }
  return chunks;
}

function jpegMarkers(bytes: Uint8Array): number[] {
  const markers: number[] = [];
  for (let offset = 2; offset < bytes.length - 1;) {
    const marker = bytes[offset + 1]!;
    markers.push(marker);
    if (marker === 0xd9) break;
    const length = (bytes[offset + 2]! << 8) | bytes[offset + 3]!;
    offset += 2 + length;
    if (marker === 0xda) {
      while (offset < bytes.length - 1
        && !(bytes[offset] === 0xff && bytes[offset + 1] !== 0x00 && !(bytes[offset + 1]! >= 0xd0 && bytes[offset + 1]! <= 0xd7))) {
        offset += 1;
      }
    }
  }
  return markers;
}

describe('stripAvatarMetadata on real browser encoder output', () => {
  if (writeFixtures) mkdirSync(resolve(fixtureRoot, 'stripped'), { recursive: true });

  it.each(fixtures)('%s strips to the committed server-accepted copy', (file, type) => {
    const raw = read(`browser/${file}`);
    const stripped = stripAvatarMetadata(raw, type);
    if (writeFixtures) writeFileSync(resolve(fixtureRoot, 'stripped', file), stripped);
    expect(Buffer.from(stripped).equals(Buffer.from(read(`stripped/${file}`)))).toBe(true);
    expect(stripped.length).toBeLessThan(raw.length);
  });

  it('drops Chromium ICCP, clears the ICC flag and keeps the bitstreams byte for byte', () => {
    for (const file of ['chromium-webp-lossy.webp', 'chromium-webp-alpha.webp', 'chromium-webp-lossless.webp']) {
      const raw = read(`browser/${file}`);
      const stripped = stripAvatarMetadata(raw, 'image/webp');
      const before = webpChunks(raw);
      const after = webpChunks(stripped);
      expect(before.map((chunk) => chunk.fourCC)).toContain('ICCP');
      expect(after.map((chunk) => chunk.fourCC)).not.toContain('ICCP');
      expect(after[0]!.fourCC).toBe('VP8X');
      expect(after[0]!.data[0]! & 0x20).toBe(0);
      expect(after[0]!.data.subarray(4)).toEqual(before[0]!.data.subarray(4));
      const view = new DataView(stripped.buffer, stripped.byteOffset, stripped.byteLength);
      expect(view.getUint32(4, true)).toBe(stripped.length - 8);
      for (const chunk of after.slice(1)) {
        expect(before.find((candidate) => candidate.fourCC === chunk.fourCC)!.data).toEqual(chunk.data);
      }
    }
  });

  it('drops Chromium APP2 ICC and WebKit APP1 EXIF + APP13 IRB, keeping tables, frame and scan', () => {
    expect(jpegMarkers(read('browser/chromium-jpeg.jpg'))).toContain(0xe2);
    expect(jpegMarkers(read('browser/webkit-jpeg.jpg'))).toEqual(expect.arrayContaining([0xe1, 0xed]));
    for (const file of ['chromium-jpeg.jpg', 'webkit-jpeg.jpg']) {
      const markers = jpegMarkers(stripAvatarMetadata(read(`browser/${file}`), 'image/jpeg'));
      expect(markers.filter((marker) => marker >= 0xe1 && marker <= 0xef)).toEqual([]);
      expect(markers[0]).toBe(0xe0);
      expect(markers).toEqual(expect.arrayContaining([0xdb, 0xc0, 0xc4, 0xda]));
      expect(markers.at(-1)).toBe(0xd9);
    }
  });

  it('throws a Turkish message instead of uploading an unreadable container', () => {
    expect(() => stripAvatarMetadata(new Uint8Array(64), 'image/webp')).toThrow('Hazırlanan görsel okunamadı');
    expect(() => stripAvatarMetadata(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x7f, 0xff]), 'image/jpeg'))
      .toThrow('Hazırlanan görsel okunamadı');
  });

  it('prepareAvatarBlob uploads the stripped bytes of a real Chromium WebP encode', async () => {
    const raw = read('browser/chromium-webp-lossy.webp');
    const blob = await prepareAvatarBlob(new File(['img'], 'photo.png', { type: 'image/png' }), {
      createBitmap: async () => ({ width: 256, height: 256 }),
      createCanvas: () => ({
        width: 256,
        height: 256,
        getContext: () => ({ drawImage: () => undefined }),
        toBlob: (callback) => callback(new Blob([raw as Uint8Array<ArrayBuffer>], { type: 'image/webp' })),
      }),
    });
    expect(blob.type).toBe('image/webp');
    const uploaded = new Uint8Array(await blob.arrayBuffer());
    expect(Buffer.from(uploaded).equals(Buffer.from(read('stripped/chromium-webp-lossy.webp')))).toBe(true);
  });
});
