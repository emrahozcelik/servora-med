import { registerHooks } from 'node:module';

const TARGET_CASES = [
  'F36-M-open-320x800',
  'F36-M-open-390x844',
  'F36-M-open-1440x960',
  'F36-M-open-text200-390x844',
  'F36-M-pending-390x844',
  'F36-M-pending-1440x960',
  'F36-M-rejected-390x844',
  'F36-M-rejected-1440x960',
  'F36-M-server-error-390x844',
  'F36-M-server-error-1440x960',
  'F36-M-dismissed-390x844',
  'F36-M-dismissed-1440x960',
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
      "  // ── UI-009 P-05 packet, step A limited capture (8 Low routes, populated + keyboard only) ──",
      `  {
    kind: 'surface',
    rowBase: 'F36',
    high: true,
    hostRoute: '/calendar',
    hostApiState: 'populated',
    readySelector: 'main.calendar-workspace .calendar-layout .calendar-list',
    roleRows: [['F36-M', 'MANAGER']],
    triggerInfo: null,
    open: async (page) => {
      await page.locator('button:visible').filter({ hasText: /^(Yeni plan|Kişisel plan ekle)$/ }).first().click();
      await page.locator('.form-drawer form.calendar-form').waitFor();
    },
    surfaceSelector: '.form-drawer form.calendar-form',
    isModal: true,
    states: surfaceStates({
      hasValidation: false,
      validationReason: 'EventForm uses native HTML required validation on Başlık/Tarih.',
      pendingAct: async (page) => {
        const form = page.locator('.form-drawer form.calendar-form');
        await form.locator('input[required]').first().fill('Klinik kontrol planı');
        await form.getByRole('button', { name: 'Kaydet' }).click();
      },
      pendingSelector: '.form-drawer form.calendar-form button[type="submit"]:has-text("Kaydediliyor…")',
      mutationMethod: 'POST',
      mutationPath: '/api/calendar/events',
      serverErrorJson: { code: 'SERVICE_UNAVAILABLE', error: 'Takvim planı geçici olarak kaydedilemedi.' },
      serverErrorReadySelector: '.form-drawer form.calendar-form .form-error[role="alert"]',
      rejectedStatus: 409,
      rejectedJson: {
        code: 'CALENDAR_CONFLICT',
        error: 'Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.',
        conflicts: [
          { id: 'c1', title: 'Mevcut klinik ziyareti', startsAt: '2026-11-26T10:00:00.000Z' },
        ],
      },
      dismissAct: async (page) => {
        await page.locator('.form-drawer form.calendar-form').getByRole('button', { name: 'Vazgeç' }).click();
        await page.locator('.form-drawer').waitFor({ state: 'hidden' });
      },
      dismissReadySelector: 'main.calendar-workspace .calendar-layout .calendar-list',
    }),
  },
  // ── UI-009 P-05 packet, step A limited capture (8 Low routes, populated + keyboard only) ──`,
    );

    replace(
      'const allCases = ROWS.flatMap(expandRow);',
      'const allCases = ROWS.flatMap(expandRow).filter((item) => '
        + JSON.stringify(TARGET_CASES) + '.includes(item.caseId));',
    );

    replace('    const filePaths = [', `
    const extraFiles = [];
    const form = page.locator('.form-drawer form.calendar-form');
    const isDismissed = caseId.includes('-dismissed-');
    const isOpenCase = caseId.includes('-open-');
    let f36Metrics = {
      caseId,
      dismissed: isDismissed,
      docOverflow: 0,
      formOverflow: 0,
      domOrder: [],
      visualOrder: [],
      visualMatchesDom: true,
      allTargets44Pass: true,
      buttons: [],
      forwardTab: [],
      reverseTab: [],
      ambiguousRetry: {
        tested: false,
        domOrder: [],
        visualOrder: [],
        visualMatchesDom: true,
        retryEnabled: false,
        saveDisabled: false,
        closedOnRetry: false,
        passed: true,
      },
      normalSave: {
        tested: false,
        postCount: 0,
        closedOnSave: false,
        passed: true,
      },
    };

    if (!isDismissed && (await form.count()) > 0) {
      const footer = form.locator('.form-actions');
      const btns = footer.locator('button');
      const btnCount = await btns.count();
      if (btnCount < 2) {
        throw new Error('Expected at least 2 footer buttons on ' + caseId + ', got ' + btnCount);
      }

      const measureBtn = (btn) => btn.evaluate((element) => {
        const r = element.getBoundingClientRect();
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
          };
        });
        return {
          label: (element.innerText || '').trim(),
          className: typeof element.className === 'string' ? element.className : '',
          type: element.getAttribute('type') || '',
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
          outline: getComputedStyle(element).outlineStyle,
          hitTest: {
            allPointsHitTarget: hitPoints.every((p) => p.hitsTarget),
            points: hitPoints,
          },
        };
      });

      const inspectFooter = async () => {
        const list = [];
        const countNow = await btns.count();
        for (let i = 0; i < countNow; i += 1) {
          list.push(await measureBtn(btns.nth(i)));
        }
        const sorted = [...list].sort((a, b) => (Math.abs(a.y - b.y) <= 12 ? a.x - b.x : a.y - b.y));
        const domOrder = list.map((b) => b.label);
        const visualOrder = sorted.map((b) => b.label);
        const visualMatchesDom = JSON.stringify(domOrder) === JSON.stringify(visualOrder);
        const overflow = await form.evaluate((el) => ({
          docOverflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
          formOverflow: Math.max(0, el.scrollWidth - el.clientWidth),
        }));
        return { list, domOrder, visualOrder, visualMatchesDom, ...overflow };
      };

      const snap = await inspectFooter();
      f36Metrics.docOverflow = snap.docOverflow;
      f36Metrics.formOverflow = snap.formOverflow;
      f36Metrics.domOrder = snap.domOrder;
      f36Metrics.visualOrder = snap.visualOrder;
      f36Metrics.visualMatchesDom = snap.visualMatchesDom;
      f36Metrics.buttons = snap.list;
      f36Metrics.allTargets44Pass = snap.list.every((b) => b.minTarget44Pass);

      const footerShot = row + '/' + prefix + '-footer.png';
      await footer.screenshot({ path: resolve(outDir, footerShot), animations: 'disabled' });
      extraFiles.push(footerShot);

      if (isOpenCase) {
        await btns.nth(0).focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        f36Metrics.forwardTab.push(await measureBtn(btns.nth(0)));
        for (let i = 1; i < btnCount; i += 1) {
          await page.keyboard.press('Tab');
          f36Metrics.forwardTab.push(await measureBtn(btns.nth(i)));
        }
        const focusShot = row + '/' + prefix + '-focus-save.png';
        await page.screenshot({ path: resolve(outDir, focusShot), animations: 'disabled' });
        extraFiles.push(focusShot);
        for (let i = btnCount - 2; i >= 0; i -= 1) {
          await page.keyboard.press('Shift+Tab');
          f36Metrics.reverseTab.push(await measureBtn(btns.nth(i)));
        }

        if (caseId === 'F36-M-open-390x844' || caseId === 'F36-M-open-1440x960') {
          let phase = 'abort';
          let postCount = 0;
          const handler = async (route) => {
            if (route.request().method() !== 'POST') {
              await route.fallback();
              return;
            }
            postCount += 1;
            if (phase === 'abort') {
              await route.abort('failed');
              return;
            }
            const body = JSON.parse(route.request().postData() || '{}');
            await route.fulfill({
              status: 201,
              contentType: 'application/json',
              body: JSON.stringify({
                id: '88888888-8888-4888-8888-888888888899',
                source: 'MANUAL',
                title: body.title || 'Takvim planı',
                startsAt: body.startsAt || '2026-11-26T09:30:00.000Z',
                endsAt: body.endsAt || '2026-11-26T10:30:00.000Z',
                timezone: 'Europe/Istanbul',
                assignedUser: { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Personel' },
                version: 1,
                canEdit: true,
                canCancel: true,
                description: null,
                status: 'ACTIVE',
                createdBy: { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Personel' },
                updatedBy: { id: '33333333-3333-4333-8333-333333333333', name: 'Ayşe Personel' },
              }),
            });
          };
          await page.route('**/api/calendar/events', handler);

          await form.locator('input[required]').first().fill('Ağ hatası sonrası tekrar');
          await form.getByRole('button', { name: 'Kaydet' }).click();
          const retryBtn = form.locator('button[data-original-retry]');
          await retryBtn.waitFor();
          const retrySnap = await inspectFooter();
          const retryShot = row + '/' + prefix + '-ambiguous-retry.png';
          await footer.screenshot({ path: resolve(outDir, retryShot), animations: 'disabled' });
          extraFiles.push(retryShot);

          phase = 'ok';
          await retryBtn.click();
          await page.locator('.form-drawer').waitFor({ state: 'hidden' });

          f36Metrics.ambiguousRetry = {
            tested: true,
            domOrder: retrySnap.domOrder,
            visualOrder: retrySnap.visualOrder,
            visualMatchesDom: retrySnap.visualMatchesDom,
            retryEnabled: !retrySnap.list[1]?.disabled,
            saveDisabled: Boolean(retrySnap.list[2]?.disabled),
            closedOnRetry: true,
            passed: retrySnap.domOrder.length === 3
              && !retrySnap.list[1]?.disabled
              && Boolean(retrySnap.list[2]?.disabled),
          };

          postCount = 0;
          await page.locator('button:visible').filter({ hasText: /^(Yeni plan|Kişisel plan ekle)$/ }).first().click();
          await form.waitFor();
          await form.locator('input[required]').first().fill('Normal kayıt testi');
          await form.getByRole('button', { name: 'Kaydet' }).click();
          await page.locator('.form-drawer').waitFor({ state: 'hidden' });
          await page.unroute('**/api/calendar/events', handler);

          f36Metrics.normalSave = {
            tested: true,
            postCount,
            closedOnSave: true,
            passed: postCount === 1,
          };
        }
      }

      if (process.env.S3B_ASSERT_VISIBLE === '1') {
        if (f36Metrics.docOverflow > 0 || f36Metrics.formOverflow > 0) {
          throw new Error('Horizontal overflow on ' + caseId + ': ' + JSON.stringify(f36Metrics));
        }
        if (!f36Metrics.visualMatchesDom || !f36Metrics.allTargets44Pass) {
          throw new Error('Footer order or target size failed on ' + caseId + ': ' + JSON.stringify(f36Metrics));
        }
        for (const step of [...f36Metrics.forwardTab, ...f36Metrics.reverseTab]) {
          if (!step.focused || !step.focusVisible || step.outline === 'none' || !step.hitTest.allPointsHitTarget) {
            throw new Error('Focus or hit-test failed on ' + caseId + ': ' + JSON.stringify(step));
          }
        }
        if (f36Metrics.ambiguousRetry.tested && (!f36Metrics.ambiguousRetry.passed || !f36Metrics.ambiguousRetry.visualMatchesDom)) {
          throw new Error('Ambiguous retry failed on ' + caseId + ': ' + JSON.stringify(f36Metrics.ambiguousRetry));
        }
        if (f36Metrics.normalSave.tested && !f36Metrics.normalSave.passed) {
          throw new Error('Normal save failed on ' + caseId + ': ' + JSON.stringify(f36Metrics.normalSave));
        }
      }
    }

    const f36ProbePath = row + '/' + prefix + '-f36.json';
    writeFileSync(resolve(outDir, f36ProbePath), JSON.stringify(f36Metrics, null, 2) + '\\n');
    extraFiles.push(f36ProbePath);

    const filePaths = [
      ...extraFiles,`);

    return { ...module, source };
  },
});
