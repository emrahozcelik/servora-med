/**
 * Standalone native focus diagnostic. No OPNEX, React, CSS, or focus trap.
 * Run from a checkout root with locked web dependencies installed:
 *   node /path/to/native-focus.mjs /tmp/native-focus-output
 * A measured FAIL describes a browser observation, not a script crash.
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { platform, release, arch } from 'node:os';
import { fileURLToPath } from 'node:url';

assert(process.argv[2], 'Supply a separate evidence output directory');
const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const require = createRequire(resolve('web/package.json'));
const browsers = require('playwright');
const values = { text: 'test', 'datetime-local': '2026-11-27T12:00', date: '2026-11-27', time: '12:00' };
const environment = {
  platform: platform(), release: release(), arch: arch(), node: process.version,
  playwright: require('playwright/package.json').version,
  runnerSha256: createHash('sha256').update(readFileSync(fileURLToPath(import.meta.url))).digest('hex'),
};
const records = [];
for (const engine of (process.env.ENGINES || 'chromium,webkit').split(',')) {
  assert(['chromium', 'webkit'].includes(engine), 'Unknown engine');
  const browser = await browsers[engine].launch();
  try {
    for (const [type, value] of Object.entries(values)) {
      for (const profile of ['option', 'tab']) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: 'tr-TR' });
        const record = { engine, version: browser.version(), type, profile, trace: [], events: [], errors: [] };
        records.push(record);
        try {
          await page.setContent('<button id="retry">Retry</button><input id="field" type="' + type + '" value="' + value + '"><button id="after">After</button>');
          await page.evaluate(() => {
            const events = [];
            for (const type of ['keydown', 'keyup', 'focusin', 'focusout', 'blur', 'focus']) {
              window.addEventListener(type, (e) => {
                events.push({
                  event: e, type, key: e.key, shift: e.shiftKey, alt: e.altKey,
                  target: e.target instanceof Element ? e.target.id || e.target.tagName : 'window',
                  active: document.activeElement.id || document.activeElement.tagName,
                  documentHasFocus: document.hasFocus(), trusted: e.isTrusted,
                  related: e.relatedTarget instanceof Element ? e.relatedTarget.id || e.relatedTarget.tagName : null,
                });
              }, true);
            }
            window.nativeFocusEvents = () => events.map(({ event, ...rest }) => ({ ...rest, defaultPrevented: event.defaultPrevented }));
          });
          const snap = (step) => page.evaluate((step) => ({
            step, id: document.activeElement.id || document.activeElement.tagName,
            documentHasFocus: document.hasFocus(),
            focusVisible: document.activeElement.matches(':focus-visible'),
            value: document.querySelector('#field').value,
          }), step);
          // Deterministic setup only. Both following movements are real keys.
          await page.locator('#retry').focus();
          record.trace.push(await snap('setup-retry'));
          await page.keyboard.press(profile === 'option' ? 'Alt+Tab' : 'Tab');
          record.trace.push(await snap('forward'));
          await page.keyboard.press(profile === 'option' ? 'Alt+Shift+Tab' : 'Shift+Tab');
          record.trace.push(await snap('reverse'));
          record.events = await page.evaluate(() => window.nativeFocusEvents());
          record.captureStatus = 'CAPTURED';
          const [, forward, reverse] = record.trace;
          record.reverseVerdict = forward.id !== 'field' ? 'NOT_RUN'
            : reverse.id === 'retry' && reverse.documentHasFocus && reverse.value === value ? 'PASS' : 'FAIL';
        } catch (error) {
          record.errors.push(String(error));
          record.captureStatus = 'BLOCKED';
          record.reverseVerdict = 'NOT_RUN';
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
writeFileSync(join(out, 'native-focus.json'), JSON.stringify({ environment, records }, null, 2) + '\n');
for (const r of records) console.log(r.engine, r.type, r.profile, r.captureStatus, r.reverseVerdict, r.trace.map(t => t.id + ':' + t.documentHasFocus).join(' -> '));
if (records.some(r => r.errors.length)) process.exitCode = 1;
