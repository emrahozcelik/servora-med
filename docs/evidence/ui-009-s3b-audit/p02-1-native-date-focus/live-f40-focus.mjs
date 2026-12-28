/**
 * Read-only diagnostic on the actual routed F40 recovery drawer.
 * Reuses the repository's Connected Workflows synthetic API and real AppShell.
 * This intentionally selects a small probe; it cannot pass the full gate.
 * Run from the checkout root: node /path/to/live-f40-focus.mjs /tmp/f40-output
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { platform, release, arch } from 'node:os';

assert(process.argv[2], 'Supply a separate evidence output directory');
const out = resolve(process.argv[2]);
mkdirSync(out, { recursive: true });
const root = process.cwd();
const runner = resolve(root, 'web/scripts/connected-workflows-recovery-acceptance.mjs');
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const engine = process.env.ENGINE || 'webkit';
assert(['chromium', 'webkit'].includes(engine), 'Unknown engine');
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
writeFileSync(join(out, 'diagnostic-source.json'), JSON.stringify({
  source: sha, trackedStatus: execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }),
  runnerSha256: hash(runner), diagnosticSha256: hash(fileURLToPath(import.meta.url)),
  platform: platform(), release: release(), arch: arch(), node: process.version, engine,
}, null, 2) + '\n');
process.env.FLEET_EVIDENCE_DIR = out;
process.env.CONNECTED_VISUAL_SOURCE = sha;
process.chdir(join(root, 'web'));

const probe = [
  '  report.diagnosticOnly = true;',
  '  report.nativeTraversal = [];',
  '  for (const textScale of [100, 200]) {',
  '    const test = await openCase(browser, url, {width:1440, height:960, textScale, motion:"reduce", scenario:"change-request"});',
  '    const {page, context} = test;',
  '    const row = {textScale, profile:' + JSON.stringify(engine === 'webkit' ? 'option' : 'tab') + ', trace:[], errors:[], captureStatus:"BLOCKED", reverseVerdict:"NOT_RUN"};',
  '    report.nativeTraversal.push(row);',
  '    try {',
  '      const drawer = await openDrawer(page);',
  '      const field = drawer.locator(\'input[type="datetime-local"][name="scheduledAt"]\').first();',
  '      await field.waitFor();',
  '      const snap = () => page.evaluate(() => {const a=document.activeElement; return {tag:a.tagName,id:a.id,type:a.getAttribute("type"),label:a.getAttribute("aria-label")||a.innerText?.trim().slice(0,60),name:a.getAttribute("name"),inside:!!a.closest(".form-drawer"),documentHasFocus:document.hasFocus(),focusVisible:a.matches(":focus-visible")};});',
  '      const isField = () => field.evaluate(e => e === document.activeElement);',
  '      row.trace.push({key:"opened by pointer",...await snap()});',
  '      const tab = row.profile === "option" ? "Alt+Tab" : "Tab";',
  '      const back = row.profile === "option" ? "Alt+Shift+Tab" : "Shift+Tab";',
  '      for(let i=0;i<90 && !await isField();i++){await page.keyboard.press(tab);row.trace.push({key:tab,...await snap()});}',
  '      if(!await isField()){row.errors.push("Native field not reached by keyboard");continue;}',
  '      row.before = row.trace.at(-2);',
  '      row.forward = await snap();',
  '      row.valueBefore = await field.inputValue();',
  '      await capture(page,"native-f40-"+textScale+"-field");',
  '      await page.keyboard.press(back);',
  '      row.reverse = await snap();',
  '      await capture(page,"native-f40-"+textScale+"-reverse");',
  '      row.valueAfter = await field.inputValue();',
  '      row.captureStatus="CAPTURED";',
  '      row.reverseVerdict=row.reverse.inside && row.reverse.documentHasFocus ? "CONTAINED" : "FAIL";',
  '      assert.equal(row.valueAfter,row.valueBefore,"Traversal must not change the draft");',
  '      assert.deepEqual(test.mutations,[],"Diagnostic must not mutate");',
  '    } catch(e) {row.errors.push(String(e));row.captureStatus="BLOCKED";row.reverseVerdict="NOT_RUN";}',
  '    finally {row.mutations=test.mutations;row.errors.push(...test.errors);row.unexpected=test.unexpected;await context.close();}',
  '  }',
  '  report.diagnosticCompleted = true;',
  '  console.log(JSON.stringify(report.nativeTraversal,null,2));',
].join('\n');

registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (url !== pathToFileURL(runner).href) return result;
    let source = Buffer.from(result.source).toString();
    const importMarker = "import { chromium } from 'playwright';";
    assert.equal(source.split(importMarker).length, 2, 'Runner import changed; inspect before reuse');
    source = source.replace(importMarker, "import { " + engine + " as chromium } from 'playwright';");
    const start = source.indexOf('  // 1. All 7 MF-11 matrix settings');
    const end = source.lastIndexOf('  report.completed = true;');
    assert(start >= 0 && end > start, 'Runner probe markers changed; inspect before reuse');
    return { ...result, source: source.slice(0, start) + probe + '\n  report.completed = false;\n' + source.slice(end + '  report.completed = true;'.length) };
  },
});
await import(pathToFileURL(runner).href);
const result = JSON.parse(readFileSync(join(out, 'measurements.json'), 'utf8'));
assert.equal(result.diagnosticCompleted, true);
if (result.nativeTraversal.some(r => r.captureStatus !== 'CAPTURED' || r.errors.length || r.unexpected?.length)) process.exitCode = 1;
