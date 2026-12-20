import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// Evaluate these definitions inside the frozen audit module so the existing
// app fixtures, roles, scheduler and successful offboarding path are reused.
function d3Cases() {
  const catalog = ROWS.flatMap(expandRow);
  const regular = [{ width: 390, height: 844 }, { width: 390, height: 540, textScale: 200 },
    { width: 1440, height: 960 }, { width: 1440, height: 960, textScale: 200 }];
  const desktop = regular.slice(2);
  const fixtures = '/d3-g-fragments/';
  const unavailable = { status: 503, json: { code: 'SERVICE_UNAVAILABLE', error: 'Sentetik okuma hatası.' } };
  const success = { status: 200, json: {
    status: 'OFFBOARDED', targetUserId: USER_IDS.STAFF, planHash: F44_ACTIVE_PLAN.planHash,
    summary: { jobCardsTransferred: 1, customersReassigned: 0, customersUnassigned: 1,
      calendarAssignmentsTransferred: 1, followUpAssignmentsTransferred: 1, remindersHandled: 1 },
  } };
  const complete = (path) => /^\/api\/customers\/[^/]+\/completeness$/.test(path);
  const fragment = (name, selector, open, handler) => ({
    route: fixtures + name, apiState: 'recovery-offer-proposal', readySelector: '.authenticated-shell',
    selector, setup: open, handler, source: 'component fixture',
  });
  const specs = [
    { id: 'F09', route: '/customers/new', selector: 'form.customer-form button[type="submit"].compact-button' },
    { id: 'F13', base: 'F13-A-open', selector: 'form.record-form button[type="submit"].compact-button' },
    { id: 'F21', base: 'F21-A-open', selector: 'details.customer-edit-disclosure .compact-button[type="submit"]' },
    { id: 'F35', base: 'F35-S-open', selector: '.job-completeness [role="group"] .compact-button:has-text("İlgili kişiyi ekle")' },
    { id: 'F35-KAPAT', base: 'F35-S-open', selector: '.job-completeness > .form-actions .compact-button:has-text("Kapat")',
      handler: makeMutationHandler('GET', '/api/customers/' + AUDIT_ENTITY_IDS.CUSTOMER_1 + '/enrichment', {
        status: 200, json: { canEnrich: false, canCreateContact: true },
      }) },
    { id: 'R22.1-SEND', base: 'R22.1-S-in-progress', selector: 'button.compact-button:has-text("Kontrole gönder")' },
    { id: 'F44-TAMAM', base: 'F44-A-open', selector: '[role="dialog"] button.compact-button:text-is("Tamam")',
      handler: combineHandlers(makeMutationHandler('POST', F44_PREVIEW_PATH, { status: 200, json: F44_ACTIVE_PLAN }),
        makeMutationHandler('POST', F44_EXECUTE_PATH, success)),
      setup: submitF44 },
    { id: 'SHELL-44', route: '/jobs', selector: 'button.new-job-menu-trigger:has-text("Yeni iş")' },
    { id: 'DENSE-CUSTOMER-RESET', route: '/customers?q=Anadolu', selector: '.customer-filter-actions .compact-button', viewports: desktop },
    { id: 'DENSE-PRODUCT-RESET', route: '/products?q=implant', selector: '.product-filter-controls .compact-button' },
    { id: 'DENSE-JOB-RESET', route: '/jobs?q=teslim', selector: '.job-filter-disclosure-row .compact-button', viewports: desktop },
    { id: 'R36-DENSE-CUSTOMER-HEADER', route: '/customers', selector: '.page-create-action.compact-button:text-is("Yeni müşteri"), .desktop-shell-page-create' },
    { id: 'DENSE-PRODUCT-HEADER', route: '/products', selector: '.product-create-link.compact-button, .desktop-shell-page-create' },
    { id: 'R23-DENSE-USER-HEADER', route: '/users', selector: 'button.compact-button:text-is("Kullanıcı oluştur")', viewports: desktop },
    { id: 'DENSE-COMPLETENESS-READ', route: '/jobs/' + R22_JOB_IDS.SALES_MEETING, role: 'STAFF',
      apiState: 'waiting-approval-completeness', selector: '.job-completeness .form-error .compact-button',
      handler: (method, path) => method === 'GET' && complete(path) ? unavailable : undefined },
    { id: 'DENSE-COMPLETENESS-EDITOR', base: 'F35-S-open', selector: '.job-completeness .form-error .compact-button',
      handlerFactory: () => {
        let submitted = false;
        return (method, path) => {
          if (method === 'POST' && path.endsWith('/enrichment/contacts')) {
            submitted = true;
            return { status: 409, json: { code: 'VERSION_CONFLICT', error: 'Sentetik sürüm farkı.' } };
          }
          if (submitted && method === 'GET' && complete(path)) return unavailable;
        };
      },
      setup: async (page) => {
        await page.locator('#job-completeness-contact-name').fill('Dt. Sentetik Kişi');
        await page.locator('.job-completeness').getByRole('button', { name: 'İlgili kişiyi ekle' }).click();
      } },
    { id: 'DENSE-CHANGE-REQUEST', ...fragment('change', '[role="dialog"] button.compact-button:text-is("Tekrar dene")',
      page => page.locator('[data-change-request-resolve="LINKED_JOB_CREATED"]').click()) },
    { id: 'DENSE-TRANSFER', ...fragment('transfer', '[role="dialog"] button.compact-button:text-is("Tekrar dene")',
      page => page.getByRole('button', { name: 'Personeli ve zamanı birlikte değiştir' }).click(),
      (method, path) => method === 'GET' && path === '/api/staff' ? unavailable : undefined) },
    { id: 'DENSE-FOLLOW-UP', ...fragment('follow-up', '.follow-up-proposal-card .compact-button') },
    { id: 'DENSE-SALE-PAIR', ...fragment('sale-pair', '.sale-pair-guidance .compact-button') },
  ];
  return specs.flatMap((spec) => {
    const source = spec.base
      ? catalog.find(x => x.caseId === spec.base + '-390x844')
      : { kind: 'page', readySelector: '.authenticated-shell', role: spec.role || 'ADMIN', apiState: 'populated' };
    if (!source) throw new Error('Missing frozen case ' + spec.base);
    return (spec.viewports || regular).map(({ width, height, textScale }) => {
      const setup = spec.setup;
      const open = source.kind === 'surface' ? source.open : null;
      const handler = spec.handlerFactory?.() || spec.handler;
      return {
        ...source,
        row: 'D3-' + spec.id, caseId: 'D3-' + spec.id + '-' + width + 'x' + height + '-' + (textScale || 100),
        route: spec.route || source.route, role: spec.role || source.role,
        state: spec.id.toLowerCase() + '-' + (textScale || 100), apiState: spec.apiState || source.apiState,
        readySelector: spec.readySelector || source.readySelector,
        viewport: { width, height }, textScale, runKeyboard: false, isDismissed: false,
        scrollToSelector: undefined, triggerInfo: undefined, pendingSelector: undefined, waitSelector: undefined,
        caseHandler: handler ? combineHandlers(handler, source.caseHandler) : source.caseHandler,
        kind: open || setup ? 'surface' : 'page',
        open: async (page) => {
          if (open) await open(page);
          if (setup) await setup(page);
        },
        act: undefined, d3Selector: spec.selector, d3Source: spec.source || 'application route',
      };
    });
  });
}

async function d3Action(page, selector, engine) {
  const target = page.locator(selector).filter({ visible: true }).first();
  await target.waitFor();
  const tab = engine === 'webkit' ? 'Alt+Tab' : 'Tab';
  const back = engine === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';
  const measure = (locator) => locator.evaluate((element) => {
    const root = document.documentElement;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const rootFont = parseFloat(getComputedStyle(root).fontSize);
    const dialog = element.closest('[role="dialog"]');
    const midX = (rect.left + rect.right) / 2;
    const midY = (rect.top + rect.bottom) / 2;
    // Midpoints stay inside rounded corners at enlarged text.
    const points = [[midX, midY], [midX, rect.top + 6], [midX, rect.bottom - 6],
      [rect.left + 6, midY], [rect.right - 6, midY]];
    const hit = points.every(([x, y]) => element.contains(document.elementFromPoint(x, y)));
    const group = element.parentElement;
    const groupStyle = getComputedStyle(group);
    const groupRect = group.getBoundingClientRect();
    const peers = [...group.children].filter(peer => peer !== element && peer.matches('button,a,input,select'));
    const siblingOverlap = peers.some(peer => {
      const box = peer.getBoundingClientRect();
      return box.width > 0 && box.height > 0
        && Math.min(box.right, rect.right) - Math.max(box.left, rect.left) > 1
        && Math.min(box.bottom, rect.bottom) - Math.max(box.top, rect.top) > 1;
    });
    const chrome = dialog || element.closest('.mobile-bottom-nav,.mobile-top-bar') ? [] :
      [...document.querySelectorAll('.mobile-bottom-nav,.mobile-top-bar')];
    const outsideChrome = chrome.every((bar) => {
      const box = bar.getBoundingClientRect();
      return box.height === 0 || rect.bottom <= box.top + 0.5 || rect.top >= box.bottom - 0.5;
    });
    return {
      label: (element.innerText || element.getAttribute('aria-label') || '').trim(),
      height: rect.height, width: rect.width, rootFont, floor: 2.75 * rootFont,
      minHeight: parseFloat(style.minHeight), disabled: element.matches(':disabled'),
      focus: document.activeElement === element, focusVisible: element.matches(':focus-visible'),
      outline: style.outlineStyle, hit, outsideChrome,
      fullyInViewport: rect.top >= -0.5 && rect.left >= -0.5 && rect.bottom <= innerHeight + 0.5 && rect.right <= innerWidth + 0.5,
      overflow: root.scrollWidth - root.clientWidth, top: rect.top, bottom: rect.bottom,
      compact: element.matches('.compact-button'), siblingOverlap,
      group: { width: groupRect.width, height: groupRect.height, overflow: group.scrollWidth - group.clientWidth,
        display: groupStyle.display, direction: groupStyle.flexDirection, wrap: groupStyle.flexWrap },
    };
  });
  await target.evaluate(el => el.scrollIntoView({ block: 'center' }));
  const geometry = await measure(target);
  if (geometry.disabled) return { geometry, forward: null, reverse: null };
  async function arrive(leaveKey, travelKey) {
    await target.focus();
    await page.keyboard.press(leaveKey);
    const visited = [];
    for (let step = 0; step < 30; step += 1) {
      await page.keyboard.press(travelKey);
      const focused = await page.evaluate(() => {
        const active = document.activeElement;
        return active ? (active.getAttribute('aria-label') || active.innerText || active.tagName).trim().slice(0, 50) : null;
      });
      visited.push(focused);
      const sample = await measure(target);
      if (sample.focus || step === 29) return { ...sample, visited };
    }
  }
  const forward = await arrive(back, tab);
  const reverse = await arrive(tab, back);
  return { geometry, forward, reverse };
}

const fragments = readFileSync(new URL('./fragments.tsx', import.meta.url), 'utf8');
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (!url.endsWith('/web/scripts/ui-009-s3b-audit.mjs')) return result;
    let source = Buffer.from(result.source).toString();
    function patch(before, after) {
      if (source.split(before).length !== 2) throw new Error('Unexpected frozen marker ' + before);
      source = source.replace(before, after);
    }
    patch('const allCases = ROWS.flatMap(expandRow);',
      'const allCases = (' + d3Cases.toString() + ')();\nconst d3Action = ' + d3Action.toString() + ';');
    patch('const browser = await chromium.launch();',
      "const browser = await (process.env.D3_ENGINE === 'webkit' ? require('playwright').webkit : chromium).launch();");
    patch("import '/src/styles.css';", "import '/src/styles.css';\n" + fragments);
    patch('<App initialUser={user} />',
      "{location.pathname.startsWith('/d3-g-fragments/') ? <D3Fragment user={user} /> : <App initialUser={user} />}");
    patch('    const filePaths = [', [
      "    const measured = await d3Action(page, caseDef.d3Selector, process.env.D3_ENGINE || 'chromium');",
      "    const d3Rel = row + '/' + prefix + '-d3g.json';",
      "    const d3Shot = row + '/' + prefix + '-d3g.png';",
      '    writeFileSync(resolve(outDir, d3Rel), JSON.stringify({ caseId, row, mode: caseDef.d3Source, ...measured }, null, 2));',
      "    await page.screenshot({ path: resolve(outDir, d3Shot), animations: 'disabled' });",
      '    const filePaths = [d3Rel, d3Shot,',
    ].join('\n'));
    return { ...result, source };
  },
});
