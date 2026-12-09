/**
 * PEOPLE-001 (PR #643 review P2-3): regenerates the real browser-encoder
 * profile photo fixtures in server/tests/fixtures/avatar/browser/.
 *
 * Each engine draws the same deterministic 256 × 256 canvas (radial gradient,
 * seeded noise) and encodes it with canvas.toBlob exactly like
 * web/src/settings/avatar-image.ts does. The files are kept unmodified,
 * metadata included, so the server tests prove what real encoders emit.
 *
 *   cd web && node scripts/people-avatar-browser-fixtures.mjs
 *
 * WebKit has no WebP canvas encoder (it returns PNG), which is why the web
 * client falls back to JPEG there. Firefox is not installed in this
 * Playwright cache, so it is not covered.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { chromium, webkit } from 'playwright';

const outDir = fileURLToPath(new URL('../../server/tests/fixtures/avatar/browser/', import.meta.url));
mkdirSync(outDir, { recursive: true });

const variants = {
  chromium: [
    ['webp-lossy', 'image/webp', 0.9, true],
    ['webp-lossless', 'image/webp', 1.0, true],
    ['webp-alpha', 'image/webp', 0.9, false],
    ['jpeg', 'image/jpeg', 0.9, true],
  ],
  webkit: [
    ['webp-request', 'image/webp', 0.9, true],
    ['jpeg', 'image/jpeg', 0.9, true],
  ],
};

const manifest = {};
for (const [name, engine] of [['chromium', chromium], ['webkit', webkit]]) {
  const browser = await engine.launch();
  const page = await browser.newPage();
  const version = browser.version();
  for (const [label, type, quality, opaque] of variants[name]) {
    const result = await page.evaluate(async ({ type, quality, opaque }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (opaque) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 256); }
      const gradient = ctx.createRadialGradient(110, 90, 10, 128, 128, 180);
      gradient.addColorStop(0, '#f2c9a0');
      gradient.addColorStop(0.5, '#3b6e8f');
      gradient.addColorStop(1, 'rgba(20,30,40,0.6)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(128, 128, 120, 0, Math.PI * 2);
      ctx.fill();
      let seed = 7;
      const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let i = 0; i < 1500; i += 1) {
        ctx.fillStyle = `rgba(${(random() * 255) | 0},${(random() * 255) | 0},${(random() * 255) | 0},0.35)`;
        ctx.fillRect(random() * 256, random() * 256, 3, 3);
      }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return { type: blob.type, base64: btoa(binary) };
    }, { type, quality, opaque });
    const extension = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }[result.type];
    const file = `${name}-${label}.${extension}`;
    manifest[file] = { engine: name, version, requested: type, quality, returned: result.type };
    if (result.type === 'image/png') continue; // recorded, not stored: the client never uploads PNG
    writeFileSync(`${outDir}${file}`, Buffer.from(result.base64, 'base64'));
  }
  await browser.close();
}
writeFileSync(`${outDir}manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));
