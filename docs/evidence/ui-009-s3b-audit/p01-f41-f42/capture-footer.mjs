import { registerHooks } from 'node:module';

const cases = [
  'F41-M-open-390x844',
  'F41-M-open-1440x960',
  'F42-A-open-390x844',
  'F42-A-open-1440x960',
];

registerHooks({
  load(url, context, nextLoad) {
    const module = nextLoad(url, context);
    if (!url.endsWith('/web/scripts/ui-009-s3b-audit.mjs')) return module;

    let source = Buffer.from(module.source).toString();
    function replace(marker, replacement) {
      if (source.split(marker).length !== 2) {
        throw new Error('Unexpected marker count for: ' + marker);
      }
      source = source.replace(marker, replacement);
    }

    replace(
      'const allCases = ROWS.flatMap(expandRow);',
      'const allCases = ROWS.flatMap(expandRow).filter((item) => '
        + JSON.stringify(cases) + '.includes(item.caseId));',
    );
    replace('    const filePaths = [', `
    const footer = page.locator('[data-servora-form-drawer="true"] [role="dialog"] form > .form-actions');
    const buttons = footer.locator('button');
    const count = await buttons.count();
    if (count < 2) {
      throw new Error('Expected at least 2 footer buttons, got ' + count);
    }
    const measure = (button) => button.evaluate((element) => {
      const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
      return {
        label: element.innerText.trim(),
        className: element.className,
        x, y, width, height, right, bottom,
        focused: document.activeElement === element,
        focusVisible: element.matches(':focus-visible'),
        outline: getComputedStyle(element).outlineStyle,
      };
    });
    const initialFocusedText = keyboardProbe?.start?.initialFocus?.accessibleName ?? null;
    await footer.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await buttons.first().focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const forwardTab = [];
    forwardTab.push(await measure(buttons.first()));
    for (let i = 1; i < count; i++) {
      await page.keyboard.press('Tab');
      forwardTab.push(await measure(buttons.nth(i)));
    }
    const reverseTab = [];
    for (let i = count - 2; i >= 0; i--) {
      await page.keyboard.press('Shift+Tab');
      reverseTab.push(await measure(buttons.nth(i)));
    }
    for (const step of [...forwardTab, ...reverseTab]) {
      if (!step.focused || !step.focusVisible || step.outline === 'none'
          || step.width < 44 || step.height < 44) {
        throw new Error('Drawer footer focus or target failed ' + JSON.stringify(step));
      }
    }
    const layout = await footer.evaluate((element) => {
      const form = element.closest('form');
      const btns = Array.from(element.querySelectorAll('button')).map((b) => {
        const r = b.getBoundingClientRect();
        return { label: b.innerText.trim(), x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      });
      const sameRow = btns.every((b) => Math.abs(b.y - btns[0].y) < 4);
      const sortedVisual = [...btns].sort((a, b) => (sameRow ? a.x - b.x : a.y - b.y || a.x - b.x));
      let stackedInDomOrder = false;
      if (!sameRow && btns.length >= 2) {
        stackedInDomOrder = btns.every((b, idx) => idx === 0 || btns[idx - 1].bottom <= b.y + 1);
      }
      return {
        domOrder: btns.map((b) => b.label),
        visualOrder: sortedVisual.map((b) => b.label),
        sameRow,
        stackedInDomOrder,
        formOverflow: form ? Math.max(0, form.scrollWidth - form.clientWidth) : 0,
        docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    });
    const footerScreenshot = row + '/' + prefix + '-footer.png';
    const viewportScreenshot = row + '/' + prefix + '-viewport-focus.png';
    const footerProbe = row + '/' + prefix + '-footer.json';
    await footer.screenshot({ path: resolve(outDir, footerScreenshot), animations: 'disabled' });
    await page.screenshot({ path: resolve(outDir, viewportScreenshot), animations: 'disabled' });
    writeFileSync(resolve(outDir, footerProbe), JSON.stringify({
      caseId,
      initialFocusedText,
      forwardTab,
      reverseTab,
      layout,
    }, null, 2) + '\\n');
    const filePaths = [
      footerScreenshot, viewportScreenshot, footerProbe,`);
    return { ...module, source };
  },
});
