import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const cases = [
  'F40-A-r14-open-390x844',
  'F40-M-r22-open-1440x960',
  'F40-M-r14-open-text200-390x844',
  'F40-A-r22-open-decision-reject-390x844',
];

registerHooks({
  load(url, context, nextLoad) {
    const module = nextLoad(url, context);
    if (!url.endsWith('/web/scripts/ui-009-s3b-audit.mjs')) return module;

    let source = Buffer.from(module.source).toString();
    function replace(marker, replacement) {
      assert.equal(source.split(marker).length, 2, marker);
      source = source.replace(marker, replacement);
    }

    replace('const allCases = ROWS.flatMap(expandRow);',
      'const allCases = ROWS.flatMap(expandRow).filter((item) => '
      + JSON.stringify(cases) + '.includes(item.caseId));');
    replace('    const filePaths = [', `
    const footer = page.locator('[role="dialog"] .manager-recovery-footer');
    const cancel = footer.getByRole('button', { name: 'Vazgeç', exact: true });
    const submit = footer.locator('button[type="submit"]');
    await cancel.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const measure = (button) => button.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return {
        label: element.innerText.trim(), x, y, width, height,
        focused: document.activeElement === element,
        focusVisible: element.matches(':focus-visible'),
        outline: getComputedStyle(element).outlineStyle,
      };
    });
    const cancelTab = await measure(cancel);
    await page.keyboard.press('Tab');
    const submitTab = await measure(submit);
    await page.keyboard.press('Shift+Tab');
    const cancelReverse = await measure(cancel);
    for (const step of [cancelTab, submitTab, cancelReverse]) {
      if (!step.focused || !step.focusVisible || step.outline === 'none'
          || step.width < 44 || step.height < 44) {
        throw new Error('Footer focus or target failed ' + JSON.stringify(step));
      }
    }
    await footer.evaluate((element) => element.scrollIntoView({ block: 'end' }));
    const footerScreenshot = row + '/' + prefix + '-footer.png';
    const viewportScreenshot = row + '/' + prefix + '-scrolled.png';
    const footerProbe = row + '/' + prefix + '-footer.json';
    await footer.screenshot({ path: resolve(outDir, footerScreenshot), animations: 'disabled' });
    await page.screenshot({ path: resolve(outDir, viewportScreenshot), animations: 'disabled' });
    writeFileSync(resolve(outDir, footerProbe), JSON.stringify({
      cancelTab, submitTab, cancelReverse,
      formOverflow: await footer.evaluate((element) => {
        const form = element.closest('form');
        return Math.max(0, form.scrollWidth - form.clientWidth);
      }),
    }, null, 2) + '\\n');
    const filePaths = [
      footerScreenshot, viewportScreenshot, footerProbe,`);
    return { ...module, source };
  },
});
