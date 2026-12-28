/**
 * SALE-003.1B before/after evidence comparison.
 *
 * Pairs the baseline (pre-feature) capture set with the current one:
 * - jobs-panel / delivery-detail are unchanged surfaces, so they get a real
 *   pixel comparison (identical, or the differing-pixel count).
 * - the sale cases only pair the before/after file names; the surface changed
 *   by design, so a pixel diff is not the acceptance signal.
 *
 * Decoding uses the already installed Playwright Chromium (canvas ImageData),
 * so no image dependency is added.
 *
 * Run from web/ after both capture runs:
 *   FLEET_EVIDENCE_DIR=/absolute/output node scripts/sale-003-1b-delivery-baseline-compare.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const evidence = resolve(process.env.FLEET_EVIDENCE_DIR ?? '.ui-evidence/sale-003-1b-delivery');
const baselineDir = resolve(evidence, 'baseline');
/** Optional second capture of the same tree, to prove residual render noise. */
const repeatDir = process.env.SALE_003_1B_REPEAT_DIR
  ? resolve(process.env.SALE_003_1B_REPEAT_DIR)
  : null;

const pixelCases = ['jobs-panel', 'delivery-detail'];
const pixelModes = ['390', '1440'];
const saleCases = [
  'no-delivery', 'one-completed', 'three-attempts', 'reconciliation', 'invalid-chain',
  'read-error', 'staff-other-assignee',
];
/**
 * The desktop app-shell sidebar renders a 4538px-wide brand bitmap scaled into
 * the 272px rail. That rail is a nondeterministic rendering surface: two
 * consecutive baseline runs of the same tree differ inside it (and nowhere
 * else), and the current tree reproduces either variant. The pass/fail signal
 * therefore compares the page content to the right of the rail and records the
 * full-page count separately.
 */
const SHELL_RAIL_WIDTH = 280;
/**
 * Subpixel noise floor for a mobile capture that has no rail to exclude: a
 * 1px control border can land on a fractionally different device row between
 * runs (observed: 26 pixels along one chip border, 0.008% of the image). The
 * exact counts stay in the report; only this floor is tolerated.
 */
const MAX_NOISE_PIXELS = 50;

function readIfPresent(path) {
  return existsSync(path) ? readFileSync(path) : null;
}

function dataUrl(buffer) {
  return 'data:image/png;base64,' + buffer.toString('base64');
}

const browser = await chromium.launch();
let comparison;
try {
  const page = await browser.newPage();
  await page.goto('about:blank');

  async function comparePixels(baselinePath, currentPath, contentLeft) {
    const baselineBuffer = readIfPresent(baselinePath);
    const currentBuffer = readIfPresent(currentPath);
    if (baselineBuffer === null || currentBuffer === null) {
      return {
        identical: null,
        status: baselineBuffer === null ? 'baseline-missing' : 'current-missing',
      };
    }
    const result = await page.evaluate(async ({ before, after, rail }) => {
      const load = (src) => new Promise((complete, fail) => {
        const image = new Image();
        image.onload = () => complete(image);
        image.onerror = () => fail(new Error('image decode failed'));
        image.src = src;
      });
      const [first, second] = await Promise.all([load(before), load(after)]);
      const width = Math.max(first.width, second.width);
      const height = Math.max(first.height, second.height);
      const draw = (image) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, width, height).data;
      };
      const a = draw(first);
      const b = draw(second);
      let differing = 0;
      let differingInRail = 0;
      let differingInContent = 0;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = (y * width + x) * 4;
          if (a[index] !== b[index] || a[index + 1] !== b[index + 1]
            || a[index + 2] !== b[index + 2] || a[index + 3] !== b[index + 3]) {
            differing += 1;
            if (x < rail) differingInRail += 1;
            else differingInContent += 1;
          }
        }
      }
      return {
        baselineSize: [first.width, first.height],
        currentSize: [second.width, second.height],
        totalPixels: width * height,
        differingPixels: differing,
        differingPixelsInShellRail: differingInRail,
        differingPixelsInContent: differingInContent,
        sameSize: first.width === second.width && first.height === second.height,
        contentLeft: rail,
      };
    }, { before: dataUrl(baselineBuffer), after: dataUrl(currentBuffer), rail: contentLeft });
    const differing = contentLeft > 0 ? result.differingPixelsInContent : result.differingPixels;
    const verdict = !result.sameSize
      ? 'size-differs'
      : differing === 0
        ? 'identical'
        : differing <= MAX_NOISE_PIXELS
          ? 'noise'
          : 'differs';
    return {
      // Exact equality of the pixels that carry the page content.
      identical: result.sameSize && differing === 0,
      verdict,
      accepted: verdict === 'identical' || verdict === 'noise',
      acceptedDifferingPixels: differing,
      ...result,
    };
  }

  const pixels = [];
  for (const testCase of pixelCases) {
    for (const mode of pixelModes) {
      const file = `${testCase}-${mode}.png`;
      const contentLeft = mode === '1440' ? SHELL_RAIL_WIDTH : 0;
      pixels.push({
        case: testCase,
        mode,
        file,
        ...(await comparePixels(resolve(baselineDir, file), resolve(evidence, file), contentLeft)),
      });
    }
  }

  const pairs = saleCases.map((testCase) => {
    const baselineFiles = pixelModes
      .map((mode) => `${testCase}-${mode}.png`)
      .filter((file) => existsSync(resolve(baselineDir, file)));
    const currentFiles = pixelModes
      .map((mode) => `${testCase}-${mode}.png`)
      .filter((file) => existsSync(resolve(evidence, file)));
    return {
      case: testCase,
      baseline: baselineFiles,
      current: currentFiles,
      note: baselineFiles.length === 0
        ? 'no pre-feature equivalent; the surface is new in SALE-003.1B'
        : 'before/after pair (surface changed by design, no pixel comparison)',
    };
  });

  // Same-tree repeatability: a second capture of the current tree isolates
  // render noise from a real baseline difference.
  let repeatability = null;
  if (repeatDir !== null) {
    repeatability = [];
    for (const testCase of pixelCases) {
      for (const mode of pixelModes) {
        const file = `${testCase}-${mode}.png`;
        const contentLeft = mode === '1440' ? SHELL_RAIL_WIDTH : 0;
        repeatability.push({
          case: testCase,
          mode,
          file,
          ...(await comparePixels(resolve(repeatDir, file), resolve(evidence, file), contentLeft)),
        });
      }
    }
  }

  comparison = {
    generatedAt: new Date().toISOString(),
    baselineDir,
    currentDir: evidence,
    repeatDir,
    method:
      'PNG decode in Playwright Chromium + canvas ImageData. verdict identical = zero differing '
      + 'content pixels and equal dimensions; noise = at most ' + MAX_NOISE_PIXELS
      + ' subpixel-border pixels on a capture without a shell rail. The desktop app-shell rail '
      + '(x < ' + SHELL_RAIL_WIDTH + ' at 1440) is a nondeterministic rendering surface: two '
      + 'consecutive baseline runs of the same tree differ there and nowhere else, so the rail '
      + 'count is recorded but excluded from the verdict.',
    shellRailWidth: SHELL_RAIL_WIDTH,
    maxNoisePixels: MAX_NOISE_PIXELS,
    pixels,
    repeatability,
    pairs,
  };
} finally {
  await browser.close();
}

writeFileSync(resolve(evidence, 'comparison.json'), JSON.stringify(comparison, null, 2) + '\n');
const compared = comparison.pixels.filter((entry) => entry.accepted === true);
assert.equal(
  compared.length,
  comparison.pixels.length,
  'regression content differs from the baseline:\n'
    + comparison.pixels.filter((entry) => entry.accepted !== true)
      .map((entry) => `${entry.file}: ${entry.status ?? entry.verdict + ' (' + entry.acceptedDifferingPixels + ' content pixels)'}`)
      .join('\n'),
);
