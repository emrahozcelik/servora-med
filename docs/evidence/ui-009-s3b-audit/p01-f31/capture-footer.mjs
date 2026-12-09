import { registerHooks } from 'node:module';

const cases = [
  'F31-A-open-320x800',
  'F31-A-open-390x844',
  'F31-A-open-1440x960',
  'F31-A-open-text200-390x844',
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
    const footer = page.locator('section[data-weekly-report-removal] form .form-actions');
    const buttons = footer.locator('button');
    const count = await buttons.count();
    if (count < 2) {
      throw new Error('Expected at least 2 footer buttons, got ' + count);
    }
    const measure = (button) => button.evaluate((element) => {
      const r = element.getBoundingClientRect();
      const topBarEl = document.querySelector('.mobile-top-bar');
      const bottomNavEl = document.querySelector('.mobile-bottom-nav');
      const topBar = topBarEl ? topBarEl.getBoundingClientRect() : null;
      const bottomNav = bottomNavEl ? bottomNavEl.getBoundingClientRect() : null;
      const safeTop = topBar ? topBar.bottom : 0;
      const safeBottom = bottomNav ? bottomNav.top : window.innerHeight;
      const overlapTopBarPx = topBar ? Math.max(0, Math.min(r.bottom, topBar.bottom) - Math.max(r.top, topBar.top)) : 0;
      const overlapBottomNavPx = bottomNav ? Math.max(0, Math.min(r.bottom, bottomNav.bottom) - Math.max(r.top, bottomNav.top)) : 0;
      const outlineClearance = 3;
      const fullyVisibleInSafeViewport = (
        r.top - outlineClearance >= safeTop
        && r.bottom + outlineClearance <= safeBottom
        && r.left >= 0
        && r.right <= window.innerWidth
        && overlapTopBarPx === 0
        && overlapBottomNavPx === 0
      );
      const points = [
        ['center', (r.left + r.right) / 2, (r.top + r.bottom) / 2],
        ['top', (r.left + r.right) / 2, Math.min(r.bottom - 1, r.top + 6)],
        ['bottom', (r.left + r.right) / 2, Math.max(r.top + 1, r.bottom - 6)],
        ['left', Math.min(r.right - 1, r.left + 6), (r.top + r.bottom) / 2],
        ['right', Math.max(r.left + 1, r.right - 6), (r.top + r.bottom) / 2],
      ];
      const hitPoints = points.map(([name, px, py]) => {
        const hit = document.elementFromPoint(px, py);
        const hitsTarget = hit === element || (hit !== null && element.contains(hit));
        return {
          point: name,
          x: px,
          y: py,
          hitsTarget,
          hitTag: hit ? hit.tagName.toLowerCase() : null,
          hitClass: hit && typeof hit.className === 'string' ? hit.className : null,
        };
      });
      return {
        label: element.innerText.trim(),
        className: element.className,
        x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom,
        focused: document.activeElement === element,
        focusVisible: element.matches(':focus-visible'),
        outline: getComputedStyle(element).outlineStyle,
        viewport: { width: window.innerWidth, height: window.innerHeight, safeTop, safeBottom },
        topBar: topBar ? { top: topBar.top, bottom: topBar.bottom, height: topBar.height } : null,
        bottomNav: bottomNav ? { top: bottomNav.top, bottom: bottomNav.bottom, height: bottomNav.height } : null,
        overlapTopBarPx,
        overlapBottomNavPx,
        fullyVisibleInSafeViewport,
        hitTest: {
          allPointsHitTarget: hitPoints.every((p) => p.hitsTarget),
          points: hitPoints,
        },
      };
    });
    const measureBothClear = () => footer.evaluate((el) => {
      const topBarEl = document.querySelector('.mobile-top-bar');
      const bottomNavEl = document.querySelector('.mobile-bottom-nav');
      const safeTop = topBarEl ? topBarEl.getBoundingClientRect().bottom : 0;
      const safeBottom = bottomNavEl ? bottomNavEl.getBoundingClientRect().top : window.innerHeight;
      const btns = Array.from(el.querySelectorAll('button')).map((b) => {
        const r = b.getBoundingClientRect();
        return {
          label: b.innerText.trim(),
          top: r.top,
          bottom: r.bottom,
          clear: r.top - 3 >= safeTop && r.bottom + 3 <= safeBottom && r.left >= 0 && r.right <= window.innerWidth,
        };
      });
      return { safeTop, safeBottom, allClear: btns.every((b) => b.clear), buttons: btns };
    });
    const initialFocusedText = keyboardProbe?.start?.initialFocus?.accessibleName || keyboardProbe?.start?.initialFocus?.tag || 'textarea';
    await page.locator('section[data-weekly-report-removal] textarea').focus();
    const forwardTab = [];
    await page.keyboard.press('Tab');
    forwardTab.push(await measure(buttons.nth(0)));
    for (let i = 1; i < count; i++) {
      await page.keyboard.press('Tab');
      forwardTab.push(await measure(buttons.nth(i)));
    }
    const afterForwardSecondClear = await measureBothClear();
    const viewportSecondScreenshot = row + '/' + prefix + '-viewport-focus-second.png';
    await page.screenshot({ path: resolve(outDir, viewportSecondScreenshot), animations: 'disabled' });
    const reverseTab = [];
    for (let i = count - 2; i >= 0; i--) {
      await page.keyboard.press('Shift+Tab');
      reverseTab.push(await measure(buttons.nth(i)));
    }
    const afterReverseFirstClear = await measureBothClear();
    if (process.env.S3B_ASSERT_VISIBLE === '1') {
      for (const step of [...forwardTab, ...reverseTab]) {
        if (!step.focused || !step.focusVisible || step.outline === 'none'
            || step.width < 44 || step.height < 44
            || !step.fullyVisibleInSafeViewport
            || !step.hitTest.allPointsHitTarget) {
          throw new Error('Section footer focus, visibility, or hit-test failed: ' + JSON.stringify(step));
        }
      }
      if (!afterForwardSecondClear.allClear || !afterReverseFirstClear.allClear) {
        throw new Error('Both buttons not clear of nav: ' + JSON.stringify({ afterForwardSecondClear, afterReverseFirstClear }));
      }
    }
    const layout = await footer.evaluate((element, { bothClear }) => {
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
        bothButtonsClearOfNav: bothClear,
        formOverflow: form ? Math.max(0, form.scrollWidth - form.clientWidth) : 0,
        docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
      };
    }, { bothClear: afterForwardSecondClear.allClear && afterReverseFirstClear.allClear });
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
      bothButtonsClearance: {
        afterForwardSecond: afterForwardSecondClear,
        afterReverseFirst: afterReverseFirstClear,
      },
      layout,
    }, null, 2) + '\\n');
    const filePaths = [
      footerScreenshot, viewportScreenshot, viewportSecondScreenshot, footerProbe,`);
    return { ...module, source };
  },
});
