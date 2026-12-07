import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const cases = [
  'F33-A-open-390x844',
  'F33-A-open-1440x960',
  'F45-M-approve-open-390x844',
  'F45-M-approve-open-1440x960',
  'F45-M-cancel-open-390x844',
  'F45-M-cancel-open-1440x960',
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

    replace(
      'const allCases = ROWS.flatMap(expandRow);',
      'const allCases = ROWS.flatMap(expandRow).filter((item) => '
        + JSON.stringify(cases) + '.includes(item.caseId));',
    );
    replace('    const filePaths = [', `
    const actions = page.locator('[role="dialog"] .product-dialog-actions');
    const cancel = actions.getByRole('button', { name: 'Vazgeç', exact: true });
    const confirm = actions.locator('button').nth(1);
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
    await cancel.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const cancelTab = await measure(cancel);
    await page.keyboard.press('Tab');
    const confirmTab = await measure(confirm);
    await page.keyboard.press('Shift+Tab');
    const cancelReverse = await measure(cancel);
    for (const step of [cancelTab, confirmTab, cancelReverse]) {
      if (!step.focused || !step.focusVisible || step.outline === 'none'
          || step.width < 44 || step.height < 44) {
        throw new Error('Dialog action focus or target failed ' + JSON.stringify(step));
      }
    }
    const layout = await actions.evaluate((element) => {
      const dialog = element.closest('[role="dialog"]');
      const buttons = Array.from(element.querySelectorAll('button')).map((b) => {
        const r = b.getBoundingClientRect();
        return { label: b.innerText.trim(), x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      });
      const sameRow = buttons.length === 2 && Math.abs(buttons[0].y - buttons[1].y) < 4;
      const visualFirst = sameRow
        ? (buttons[0].x <= buttons[1].x ? buttons[0].label : buttons[1].label)
        : (buttons[0].y <= buttons[1].y ? buttons[0].label : buttons[1].label);
      return {
        domOrder: buttons.map((b) => b.label),
        visualOrder: visualFirst === buttons[0].label
          ? [buttons[0].label, buttons[1].label]
          : [buttons[1].label, buttons[0].label],
        sameRow,
        stackedInDomOrder: !sameRow && buttons.length === 2 && buttons[0].bottom <= buttons[1].y + 1,
        dialogOverflow: dialog ? Math.max(0, dialog.scrollWidth - dialog.clientWidth) : 0,
        docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    });
    const actionsScreenshot = row + '/' + prefix + '-actions.png';
    const viewportScreenshot = row + '/' + prefix + '-viewport-focus.png';
    const actionsProbe = row + '/' + prefix + '-actions.json';
    await actions.screenshot({ path: resolve(outDir, actionsScreenshot), animations: 'disabled' });
    await page.screenshot({ path: resolve(outDir, viewportScreenshot), animations: 'disabled' });
    writeFileSync(resolve(outDir, actionsProbe), JSON.stringify({
      caseId,
      initialFocusedText,
      cancelTab,
      confirmTab,
      cancelReverse,
      layout,
    }, null, 2) + '\\n');
    const filePaths = [
      actionsScreenshot, viewportScreenshot, actionsProbe,`);
    return { ...module, source };
  },
});
