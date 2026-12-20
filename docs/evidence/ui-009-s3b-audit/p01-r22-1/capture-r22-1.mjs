import { registerHooks } from 'node:module';

const TARGET_CASES = [
  'F25-A-open-320x800',
  'F25-A-open-390x844',
  'F25-A-open-1440x960',
  'F25-A-open-text200-390x844',
  'F25-A-validation-error-390x844',
  'F25-A-validation-error-1440x960',
  'F25-A-pending-390x844',
  'F25-A-pending-1440x960',
  'F25-A-server-error-390x844',
  'F25-A-server-error-1440x960',
  'R22.1-A-in-progress-390x844',
  'R22.1-A-in-progress-1440x960',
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
        + JSON.stringify(TARGET_CASES) + '.includes(item.caseId));',
    );

    replace('    const filePaths = [', `
    const r22Forms = page.locator('form.delivery-actual-time-form');
    const formCount = await r22Forms.count();
    if (formCount !== 2) {
      throw new Error('Expected 2 delivery actual-time forms, got ' + formCount);
    }

    const r22PageMetrics = await page.evaluate(() => {
      const detail = document.querySelector('[data-job-detail="true"]');
      const primaryBtns = detail
        ? Array.from(detail.querySelectorAll('.primary-button')).map((b) => (b.innerText || '').trim())
        : [];
      const formPrimaryCount = document.querySelectorAll('form.delivery-actual-time-form .primary-button').length;
      return {
        docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
        primaryButtonsInJobDetail: primaryBtns,
        formPrimaryButtonCount: formPrimaryCount,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      };
    });

    const measureControl = (locator, expectedRole) => locator.evaluate((element, roleName) => {
      const r = element.getBoundingClientRect();
      const topBarEl = document.querySelector('.mobile-top-bar');
      const bottomNavEl = document.querySelector('.mobile-bottom-nav');
      const topBarRect = topBarEl ? topBarEl.getBoundingClientRect() : null;
      const bottomNavRect = bottomNavEl ? bottomNavEl.getBoundingClientRect() : null;
      const safeTop = topBarRect ? topBarRect.bottom : 0;
      const safeBottom = bottomNavRect ? bottomNavRect.top : window.innerHeight;
      const overlapTopBarPx = topBarRect
        ? Math.max(0, Math.min(r.bottom, topBarRect.bottom) - Math.max(r.top, topBarRect.top))
        : 0;
      const overlapBottomNavPx = bottomNavRect
        ? Math.max(0, Math.min(r.bottom, bottomNavRect.bottom) - Math.max(r.top, bottomNavRect.top))
        : 0;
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
          hitTag: hit ? hit.tagName.toLowerCase() : '',
          hitClass: hit && typeof hit.className === 'string' ? hit.className : '',
        };
      });
      return {
        roleName,
        tag: element.tagName.toLowerCase(),
        type: element.getAttribute('type') || '',
        label: (element.innerText || element.getAttribute('aria-label') || '').trim(),
        className: typeof element.className === 'string' ? element.className : '',
        disabled: Boolean(element.disabled),
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        right: r.right,
        bottom: r.bottom,
        minTarget44Pass: r.width >= 44 && r.height >= 44,
        withinViewportX: r.left >= 0 && r.right <= window.innerWidth,
        focused: document.activeElement === element,
        focusVisible: element.matches(':focus-visible'),
        focusWithin: element.matches(':focus-within'),
        outline: getComputedStyle(element).outlineStyle,
        viewport: { width: window.innerWidth, height: window.innerHeight, safeTop, safeBottom },
        topBar: topBarRect
          ? { present: true, top: topBarRect.top, bottom: topBarRect.bottom, height: topBarRect.height }
          : { present: false, top: 0, bottom: 0, height: 0 },
        bottomNav: bottomNavRect
          ? { present: true, top: bottomNavRect.top, bottom: bottomNavRect.bottom, height: bottomNavRect.height }
          : { present: false, top: 0, bottom: 0, height: 0 },
        overlapTopBarPx,
        overlapBottomNavPx,
        fullyVisibleInSafeViewport,
        hitTest: {
          allPointsHitTarget: hitPoints.every((p) => p.hitsTarget),
          points: hitPoints,
        },
      };
    }, expectedRole);

    const items = [];
    const controlLocators = [];
    for (let idx = 0; idx < formCount; idx += 1) {
      const form = r22Forms.nth(idx);
      const dtCtrl = form.locator('.wheel-field-trigger, input[name="deliveredAt"]:not(.wheel-field-proxy)').first();
      const nowBtn = form.locator('button[type="button"]:not(.wheel-field-trigger)').filter({ hasText: 'Şimdi' }).first();
      const saveBtn = form.locator('button[type="submit"]').first();
      const dtM = await measureControl(dtCtrl, 'datetime');
      const nowM = await measureControl(nowBtn, 'simdi');
      const saveM = await measureControl(saveBtn, 'save');
      const controls = [dtM, nowM, saveM];
      let visualOrderMatchesDom = true;
      for (let k = 1; k < controls.length; k += 1) {
        const a = controls[k - 1];
        const b = controls[k];
        const wrappedRow = b.y >= a.bottom - 2;
        const sameRowRight = Math.abs(b.y - a.y) <= 12 && b.x >= a.right - 1;
        if (!wrappedRow && !sameRowRight) {
          visualOrderMatchesDom = false;
        }
      }
      const formOverflow = await form.evaluate((el) => Math.max(0, el.scrollWidth - el.clientWidth));
      items.push({
        itemIndex: idx,
        formOverflow,
        visualOrderMatchesDom,
        domOrder: controls.map((c) => c.roleName),
        controls,
      });
      controlLocators.push({ idx, dtCtrl, nowBtn, saveBtn });
    }

    const extraFiles = [];
    const isOpenCase = caseId.startsWith('F25-A-open-');
    const forwardTab = [];
    const reverseTab = [];
    let multiItemIsolation = { tested: false, item1After: '', item2Before: '', item2After: '', mutationRequestsCount: 0, passed: true };

    if (isOpenCase) {
      const item1FormShot = row + '/' + prefix + '-item1-form.png';
      await r22Forms.nth(0).screenshot({ path: resolve(outDir, item1FormShot), animations: 'disabled' });
      extraFiles.push(item1FormShot);

      const orderedStops = [
        { item: 0, role: 'datetime', loc: controlLocators[0].dtCtrl },
        { item: 0, role: 'simdi', loc: controlLocators[0].nowBtn },
        { item: 0, role: 'save', loc: controlLocators[0].saveBtn },
        { item: 1, role: 'datetime', loc: controlLocators[1].dtCtrl },
        { item: 1, role: 'simdi', loc: controlLocators[1].nowBtn },
        { item: 1, role: 'save', loc: controlLocators[1].saveBtn },
      ];

      const advanceTabTo = async (direction, prevLoc, nextLoc) => {
        const key = direction === 'forward' ? 'Tab' : 'Shift+Tab';
        for (let attempt = 0; attempt < 8; attempt += 1) {
          await page.keyboard.press(key);
          const reachedNext = await nextLoc.evaluate((el) => document.activeElement === el);
          if (reachedNext) return attempt + 1;
          const stillOnPrev = await prevLoc.evaluate((el) => document.activeElement === el);
          const onTarget = await nextLoc.evaluate((el) => document.activeElement === el);
          if (!stillOnPrev && !onTarget) {
            return attempt + 1;
          }
        }
        return 8;
      };

      await orderedStops[0].loc.focus();
      forwardTab.push(await measureControl(orderedStops[0].loc, 'item0-datetime'));

      for (let s = 1; s < orderedStops.length; s += 1) {
        await advanceTabTo('forward', orderedStops[s - 1].loc, orderedStops[s].loc);
        const step = await measureControl(orderedStops[s].loc, 'item' + orderedStops[s].item + '-' + orderedStops[s].role);
        forwardTab.push(step);
        if (s === 1) {
          const shot = row + '/' + prefix + '-focus-item1-simdi.png';
          await page.screenshot({ path: resolve(outDir, shot), animations: 'disabled' });
          extraFiles.push(shot);
        } else if (s === 2) {
          const shot = row + '/' + prefix + '-focus-item1-save.png';
          await page.screenshot({ path: resolve(outDir, shot), animations: 'disabled' });
          extraFiles.push(shot);
        } else if (s === 5) {
          const shot = row + '/' + prefix + '-focus-item2-save.png';
          await page.screenshot({ path: resolve(outDir, shot), animations: 'disabled' });
          extraFiles.push(shot);
        }
      }

      for (let s = orderedStops.length - 2; s >= 0; s -= 1) {
        await advanceTabTo('backward', orderedStops[s + 1].loc, orderedStops[s].loc);
        const step = await measureControl(orderedStops[s].loc, 'item' + orderedStops[s].item + '-' + orderedStops[s].role);
        reverseTab.push(step);
      }

      if (caseId === 'F25-A-open-390x844' || caseId === 'F25-A-open-1440x960') {
        const readVal = (form) => form.locator('input[name="deliveredAt"]').first().evaluate((el) => el.value || '');
        const item2Before = await readVal(r22Forms.nth(1));
        let mutationRequestsCount = 0;
        const reqListener = (req) => {
          const m = req.method();
          if (m === 'PATCH' || m === 'POST') mutationRequestsCount += 1;
        };
        page.on('request', reqListener);
        await controlLocators[0].nowBtn.click();
        await page.waitForTimeout(100);
        page.off('request', reqListener);
        const item1After = await readVal(r22Forms.nth(0));
        const item2After = await readVal(r22Forms.nth(1));
        const passed = (
          /^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$/.test(item1After)
          && item2After === item2Before
          && mutationRequestsCount === 0
        );
        multiItemIsolation = {
          tested: true,
          item1After,
          item2Before,
          item2After,
          mutationRequestsCount,
          passed,
        };
      }
    }

    if (process.env.S3B_ASSERT_VISIBLE === '1') {
      if (r22PageMetrics.docOverflow > 0) {
        throw new Error('Document horizontal overflow on ' + caseId + ': ' + r22PageMetrics.docOverflow);
      }
      if (r22PageMetrics.formPrimaryButtonCount !== 0
          || r22PageMetrics.primaryButtonsInJobDetail.length > 1
          || (r22PageMetrics.primaryButtonsInJobDetail.length === 1 && r22PageMetrics.primaryButtonsInJobDetail[0] !== 'Kontrole gönder')) {
        throw new Error('Primary CTA hierarchy violation on ' + caseId + ': ' + JSON.stringify(r22PageMetrics));
      }
      for (const item of items) {
        if (item.formOverflow > 0 || !item.visualOrderMatchesDom) {
          throw new Error('Item layout/order failed on ' + caseId + ': ' + JSON.stringify(item));
        }
        for (const ctrl of item.controls) {
          if (!ctrl.minTarget44Pass || !ctrl.withinViewportX) {
            throw new Error('Control geometry failed on ' + caseId + ': ' + JSON.stringify(ctrl));
          }
        }
      }
      for (const step of forwardTab) {
        if (!step.focused || !step.focusVisible || step.outline === 'none'
            || !step.minTarget44Pass || !step.fullyVisibleInSafeViewport
            || !step.hitTest.allPointsHitTarget) {
          throw new Error('Forward Tab focus visibility or hit-test failed on ' + caseId + ': ' + JSON.stringify(step));
        }
      }
      for (const step of reverseTab) {
        const focusOk = step.tag === 'input' && step.type === 'datetime-local'
          ? step.focused && step.focusWithin
          : step.focused && step.focusVisible && step.outline !== 'none';
        if (!focusOk
            || !step.minTarget44Pass || !step.fullyVisibleInSafeViewport
            || !step.hitTest.allPointsHitTarget) {
          throw new Error('Reverse Tab focus visibility or hit-test failed on ' + caseId + ': ' + JSON.stringify(step));
        }
      }
      if (multiItemIsolation.tested && !multiItemIsolation.passed) {
        throw new Error('Multi-item Şimdi isolation failed on ' + caseId + ': ' + JSON.stringify(multiItemIsolation));
      }
    }

    const r22ProbePath = row + '/' + prefix + '-r22-1.json';
    writeFileSync(resolve(outDir, r22ProbePath), JSON.stringify({
      caseId,
      r22PageMetrics,
      items,
      forwardTab,
      reverseTab,
      multiItemIsolation,
    }, null, 2) + '\\n');
    extraFiles.push(r22ProbePath);

    const filePaths = [
      ...extraFiles,`);

    return { ...module, source };
  },
});
