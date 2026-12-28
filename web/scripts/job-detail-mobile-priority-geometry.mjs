/**
 * UI-005 rendered geometry check: mobile job work priority.
 *
 * Renders the real JobDetailPanel (with the real lateness components) through
 * the production stylesheet and the owned Ant provider in headless Chromium.
 * The mount sits in a `.shell-content` wrapper that reproduces the composed
 * mobile shell spacing (0.5rem top padding, first-child top margin removed), so
 * the measurements reflect the merged shell contract:
 *
 *  - at 390×844 the primary command of a typical job is fully inside the first
 *    screen band, which excludes both the in-flow sticky top bar (3.75rem) and
 *    the fixed bottom navigation (3.75rem),
 *  - the lifecycle strip sits directly below the heading on both viewports; on
 *    narrow shells the compact five-marker summary comes first and the
 *    responsibility panel with its primary commands follows it,
 *  - the compact summary is a closed native disclosure with a >=44px target and
 *    stays a one-row strip (<=56px) with five phase markers,
 *  - the revision/attention state renders Delay Amber with text and never Ant's
 *    error status,
 *  - manager lateness history is a collapsed disclosure below the record
 *    details on mobile and above the workflow on desktop,
 *  - desktop keeps the horizontal five-step stepper and the rail decision group.
 *
 * The open-lateness stress case is recorded as a bounded exception (see
 * OPEN_LATENESS_CASE); the rows include its real viewport position.
 *
 * Usage: node scripts/job-detail-mobile-priority-geometry.mjs
 * Env: SERVORA_CHROME_PATH overrides the Chromium executable.
 *      JOB_DETAIL_PRIORITY_CAPTURE_DIR saves viewport + full-page PNGs.
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(resolve(root, 'src/styles.css'), 'utf8');
// Composed mobile shell spacing shared with the parallel shell branch:
// `.shell-content { padding-top: .5rem }` and no top margin on its first child.
const shellSpacing = `
@media (width < 64rem) {
  .shell-content { padding-top: 0.5rem; }
  .shell-content > :first-child { margin-top: 0; }
  /* The fixture mounts the panel inside the Ant provider wrapper, which the real
     shell renders outside .shell-content; zero the page root's top margin the
     way the shell's first-child rule does in the application. */
  .shell-content .job-detail { margin-top: 0; }
}
`;
const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/><style>${css}${shellSpacing}</style></head>
<body><div id="job-detail-mobile-priority-root" class="shell-content"></div>
<script type="module" src="/scripts/job-detail-mobile-priority-fixture.tsx"></script></body></html>`;

const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const MIN_TARGET_PX = 44;
// Real 390x844 shell chrome (web/src/styles.css): the sticky mobile top bar is
// `min-height: 3.75rem` (60px, in flow) and the fixed bottom navigation is also
// `min-height: 3.75rem` (60px, overlaying the page, border-box). The fixture
// mounts the panel at y=0 without either bar, so the visible first-screen band
// ends at 844 - 60 (bottom nav) - 60 (top bar) = 724 in fixture coordinates.
const TOP_BAR_HEIGHT = 60;
const BOTTOM_NAV_HEIGHT = 60;
const FIRST_SCREEN_LIMIT = MOBILE.height - BOTTOM_NAV_HEIGHT - TOP_BAR_HEIGHT;
// Owner decision 2026-11-25 moved the lifecycle strip above the responsibility
// panel. The open-lateness stress case (`staff-late`) cannot fit the strip, the
// open lateness warning, the responsibility panel and the command group above
// the fixed bottom navigation at 390x844: with both bars its primary command
// starts near y=833 and is not on the first screen. It stays a recorded budget
// so the case cannot get worse; baseline jobs keep the strict limit above.
const OPEN_LATENESS_CASE = 'staff-late';
const OPEN_LATENESS_PRIMARY_BOTTOM_BUDGET = 817;
const NEW_ASSIGNED_OFFER_CASES = ['staff-new-meeting-offer', 'staff-new-delivery-offer'];
const MOBILE_STRICT_CASES = [
  'staff-in-progress',
  ...NEW_ASSIGNED_OFFER_CASES,
  'manager-waiting',
  'revision',
  'manager-late-history',
  OPEN_LATENESS_CASE,
];
const captureDir = process.env.JOB_DETAIL_PRIORITY_CAPTURE_DIR;

const failures = [];
function invariant(condition, message) {
  if (!condition) failures.push(message);
}

async function startServer() {
  const vite = await createViteServer({
    root, configFile: false, appType: 'custom', logLevel: 'error',
    // No HMR socket: the harness page is served by a plain HTTP server.
    server: { middlewareMode: true, hmr: false },
  });
  return new Promise((resolveServer) => {
    const server = createServer((request, response) => {
      if ((request.url ?? '/').split('?')[0] === '/') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(html);
        return;
      }
      vite.middlewares(request, response, () => {
        response.writeHead(404);
        response.end();
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolveServer({ server, vite, url: `http://127.0.0.1:${address.port}/` });
    });
  });
}

async function openCase(browser, url, fixtureCase, viewport) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message ?? error)));
  await page.goto(`${url}?case=${fixtureCase}`, { waitUntil: 'load' });
  await page.waitForSelector('[data-job-detail="true"]');
  await page.waitForSelector('[data-workflow-compact="true"], .servora-ant-steps-horizontal', {
    timeout: 30_000,
  });
  return { page, errors };
}

async function measure(page) {
  return page.evaluate(({ minTarget }) => {
    const rect = (selector) => document.querySelector(selector)?.getBoundingClientRect() ?? null;
    const round = (value) => (value === null ? null : Math.round(value * 10) / 10);
    const summary = document.querySelector('[data-workflow-compact="true"] summary');
    const disclosure = document.querySelector('[data-workflow-compact="true"]');
    const attentionSummary = document.querySelector('.servora-workflow-steps-summary--attention');
    const attentionTitle = document.querySelector('.servora-workflow-step--attention .servora-ant-steps-item-title');
    const historyDisclosure = document.querySelector('[data-overdue-history-disclosure="true"]');
    const historyRegion = document.querySelector('[data-overdue-history="ready"]');
    const primary = document.querySelector('[data-job-decision-panel="true"] .primary-button');
    const assignmentOffer = document.querySelector('[data-assignment-offer]');
    const assignmentOfferDueAt = assignmentOffer?.querySelector('time[datetime]')?.getAttribute('datetime') ?? null;
    const responsibility = document.querySelector('[data-job-detail-section="responsibility"]');
    const lifecycle = document.querySelector('[data-job-detail-section="lifecycle"]');
    const heading = document.querySelector('[data-job-detail-section="heading"]');
    const actions = document.querySelector('[data-job-detail-section="actions"]');
    const facts = document.querySelector('[data-job-detail-section="facts"]');
    const lateness = document.querySelector('[data-job-detail-section="lateness-history"]');
    const rail = document.querySelector('[data-job-detail-rail="true"]');
    const stages = document.querySelector('[data-workflow-stages="true"]');
    const earlyStart = document.querySelector('[data-early-start-authorization="idle"]');
    const earlyStartReveal = document.querySelector('[data-early-start-authorization-reveal="true"]');
    const schedule = document.querySelector('.job-schedule-edit');
    const revisionSection = document.querySelector('[data-job-detail-section="revision"]');
    // Spacing audit 2026-11-25: the narrow decision panel must keep a real gap to
    // the surface that follows, and the schedule quick chips must not touch.
    const chips = [...document.querySelectorAll('.schedule-quick-chip')]
      .map((chip) => chip.getBoundingClientRect())
      .sort((a, b) => (Math.abs(a.top - b.top) > 2 ? a.top - b.top : a.left - b.left));
    const chipRows = new Map();
    for (const chip of chips) {
      const key = Math.round(chip.top);
      chipRows.set(key, [...(chipRows.get(key) ?? []), chip]);
    }
    const chipGaps = [...chipRows.values()]
      .flatMap((row) => row.slice(1).map((chip, index) => chip.left - row[index].right));
    const chipGap = chipGaps.length > 0 ? Math.min(...chipGaps) : null;
    const probe = document.createElement('span');
    probe.style.color = 'var(--warning)';
    probe.style.backgroundColor = 'var(--warning-soft)';
    probe.style.position = 'absolute';
    document.body.append(probe);
    const warningColor = getComputedStyle(probe).color;
    const warningSoftColor = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const attentionStep = document.querySelector('.servora-workflow-step--attention');
    const attentionIcon = attentionStep?.querySelector('.servora-workflow-attention-icon') ?? null;
    const latenessFacts = document.querySelector('[data-submission-lateness="open"] .job-row-facts');
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      primary: primary ? {
        text: primary.textContent,
        top: round(primary.getBoundingClientRect().top),
        bottom: round(primary.getBoundingClientRect().bottom),
        height: round(primary.getBoundingClientRect().height),
      } : null,
      primaryCount: document.querySelectorAll('.primary-button').length,
      decisionPrimaryCount: document.querySelectorAll('[data-job-decision-panel="true"] .primary-button').length,
      assignmentOffer: assignmentOffer ? {
        state: assignmentOffer.getAttribute('data-assignment-offer'),
        dueAt: assignmentOfferDueAt,
        top: round(assignmentOffer.getBoundingClientRect().top),
        bottom: round(assignmentOffer.getBoundingClientRect().bottom),
        height: round(assignmentOffer.getBoundingClientRect().height),
      } : null,
      responsibilityTop: round(responsibility?.getBoundingClientRect().top ?? null),
      lifecycleTop: round(lifecycle?.getBoundingClientRect().top ?? null),
      lifecycleBottom: round(lifecycle?.getBoundingClientRect().bottom ?? null),
      headingTop: round(heading?.getBoundingClientRect().top ?? null),
      actionsTop: round(actions?.getBoundingClientRect().top ?? null),
      actionsBottom: round(actions?.getBoundingClientRect().bottom ?? null),
      hasRevisionSection: revisionSection !== null,
      chipGap: round(chipGap),
      factsTop: round(facts?.getBoundingClientRect().top ?? null),
      latenessTop: round(lateness?.getBoundingClientRect().top ?? null),
      compact: disclosure ? {
        open: disclosure.hasAttribute('open'),
        summaryText: summary?.textContent ?? null,
        summaryHeight: round(summary?.getBoundingClientRect().height ?? null),
        height: round(disclosure.getBoundingClientRect().height),
      } : null,
      stages: stages ? {
        count: stages.querySelectorAll('[data-stage-state]').length,
        states: Array.from(stages.querySelectorAll('[data-stage-state]'))
          .map((marker) => marker.getAttribute('data-stage-state')),
        height: round(stages.getBoundingClientRect().height),
      } : null,
      horizontalSteps: document.querySelector('.servora-ant-steps-horizontal') !== null,
      attentionInSummary: attentionSummary !== null,
      attentionSummaryColor: attentionSummary ? getComputedStyle(attentionSummary).color : null,
      attentionTitleColor: attentionTitle ? getComputedStyle(attentionTitle).color : null,
      attentionIcon: attentionIcon ? {
        background: getComputedStyle(attentionIcon).backgroundColor,
        color: getComputedStyle(attentionIcon).color,
        numericIcon: attentionStep.querySelector('.servora-ant-steps-item-icon-number') !== null,
        width: Math.round(attentionIcon.getBoundingClientRect().width),
        height: Math.round(attentionIcon.getBoundingClientRect().height),
      } : null,
      warningColor,
      warningSoftColor,
      latenessFactsColumns: latenessFacts ? getComputedStyle(latenessFacts).gridTemplateColumns : null,
      errorStep: document.querySelector('.servora-ant-steps-item-error') !== null,
      historyDisclosure: historyDisclosure ? {
        open: historyDisclosure.hasAttribute('open'),
        summaryHeight: round(
          historyDisclosure.querySelector('summary')?.getBoundingClientRect().height ?? null,
        ),
        height: round(historyDisclosure.getBoundingClientRect().height),
      } : null,
      historyTop: round(historyRegion?.getBoundingClientRect().top ?? null),
      decisionInRail: rail !== null && rail.contains(document.querySelector('[data-job-decision-panel="true"]')),
      earlyStart: earlyStart ? {
        top: round(earlyStart.getBoundingClientRect().top),
        height: round(earlyStart.getBoundingClientRect().height),
        inMain: earlyStart.closest('.job-detail-main') !== null,
        revealHeight: round(earlyStartReveal?.getBoundingClientRect().height ?? null),
        revealExpanded: earlyStartReveal?.getAttribute('aria-expanded') ?? null,
        detailHidden: document.querySelector('#early-start-authorization-detail')?.hidden ?? null,
        scheduleTop: round(schedule?.getBoundingClientRect().top ?? null),
      } : null,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      minTarget: minTarget,
    };
  }, { minTarget: MIN_TARGET_PX });
}

/**
 * P0 regression: keyboard paging inside the collapsible history must keep the
 * disclosure open, keep the pager mounted and return focus to it.
 */
async function pageCollapsibleHistory(page) {
  const details = page.locator('details[data-overdue-history-disclosure="true"]');
  await details.locator('summary').click();
  const openAfterClick = await details.evaluate((element) => element.open);
  await page.locator('.overdue-history .servora-ant-pagination-next').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => {
    const region = document.querySelector('[data-overdue-history="ready"]');
    return region?.getAttribute('data-overdue-history-busy') === 'false'
      && (region.textContent ?? '').includes('Sayfa 2 / 2');
  }, undefined, { timeout: 10_000 });
  return page.evaluate(() => ({
    openAfterClick: null,
    openAfterPaging: document.querySelector('details[data-overdue-history-disclosure="true"]')?.open ?? null,
    focusedClass: document.activeElement?.getAttribute('class') ?? null,
    pageText: document.querySelector('.overdue-history .servora-list-pagination__summary')?.textContent ?? null,
  })).then((result) => ({ ...result, openAfterClick }));
}

async function capture(page, name) {
  if (!captureDir) return;
  mkdirSync(captureDir, { recursive: true });
  await page.screenshot({ path: resolve(captureDir, `${name}-viewport.png`) });
  await page.screenshot({ path: resolve(captureDir, `${name}-full.png`), fullPage: true });
}

const { server, vite, url } = await startServer();
const launchOptions = { headless: true };
if (process.env.SERVORA_CHROME_PATH) launchOptions.executablePath = process.env.SERVORA_CHROME_PATH;
const browser = await chromium.launch(launchOptions);
const rows = [];
try {
  for (const fixtureCase of MOBILE_STRICT_CASES) {
    const { page, errors } = await openCase(browser, url, fixtureCase, MOBILE);
    const m = await measure(page);
    const firstScreen = {
      topBar: TOP_BAR_HEIGHT,
      bottomNav: BOTTOM_NAV_HEIGHT,
      // The fixture has no shell chrome, so its y=0 is the content start below
      // the sticky top bar and the visible band ends at FIRST_SCREEN_LIMIT.
      visibleTop: TOP_BAR_HEIGHT,
      visibleBottom: MOBILE.height - BOTTOM_NAV_HEIGHT,
      limitInFixture: FIRST_SCREEN_LIMIT,
      primaryViewportTop: m.primary ? Math.round((m.primary.top + TOP_BAR_HEIGHT) * 10) / 10 : null,
      primaryViewportBottom: m.primary ? Math.round((m.primary.bottom + TOP_BAR_HEIGHT) * 10) / 10 : null,
      primaryFullyVisible: m.primary
        ? m.primary.bottom + TOP_BAR_HEIGHT <= MOBILE.height - BOTTOM_NAV_HEIGHT
        : null,
    };
    rows.push({ case: fixtureCase, layout: 'mobile', ...m, firstScreen });
    await capture(page, `mobile-${fixtureCase}`);

    invariant(errors.length === 0, `${fixtureCase}@390: page errors ${errors.join(' | ')}`);
    invariant(m.pageOverflow <= 1, `${fixtureCase}@390: page overflow ${m.pageOverflow}px`);
    invariant(m.primary !== null, `${fixtureCase}@390: no primary command rendered`);
    if (m.primary) {
      invariant(m.primary.top >= 0, `${fixtureCase}@390: primary command starts above the viewport (${m.primary.top})`);
      if (fixtureCase === OPEN_LATENESS_CASE) {
        // Documented UI-005 exception: not on the first screen, but must not
        // regress past the recorded budget.
        invariant(
          m.primary.bottom <= OPEN_LATENESS_PRIMARY_BOTTOM_BUDGET,
          `${fixtureCase}@390: primary command bottom ${m.primary.bottom} exceeds the recorded `
            + `first-screen exception budget ${OPEN_LATENESS_PRIMARY_BOTTOM_BUDGET}`,
        );
        invariant(
          firstScreen.primaryFullyVisible === false,
          `${fixtureCase}@390: the exception no longer applies; move it back to the strict first-screen check`,
        );
      } else {
        invariant(
          m.primary.bottom <= FIRST_SCREEN_LIMIT,
          `${fixtureCase}@390: primary command bottom ${m.primary.bottom} is below the visible first `
            + `screen band (${FIRST_SCREEN_LIMIT} fixture px = y<=${MOBILE.height - BOTTOM_NAV_HEIGHT} in the viewport)`,
        );
        invariant(
          firstScreen.primaryFullyVisible === true,
          `${fixtureCase}@390: primary command viewport bottom ${firstScreen.primaryViewportBottom} `
            + `is under the fixed bottom navigation (${MOBILE.height - BOTTOM_NAV_HEIGHT})`,
        );
      }
      invariant(m.primary.height >= MIN_TARGET_PX, `${fixtureCase}@390: primary target height ${m.primary.height}px`);
    }
    invariant(
      m.headingTop !== null && m.lifecycleTop !== null && m.headingTop < m.lifecycleTop,
      `${fixtureCase}@390: lifecycle strip (${m.lifecycleTop}) is not directly below the heading (${m.headingTop})`,
    );
    invariant(
      m.lifecycleTop !== null && m.responsibilityTop !== null && m.lifecycleTop < m.responsibilityTop,
      `${fixtureCase}@390: lifecycle strip (${m.lifecycleTop}) is not above the responsibility panel (${m.responsibilityTop})`,
    );
    invariant(
      m.actionsTop !== null && m.responsibilityTop !== null && m.responsibilityTop < m.actionsTop,
      `${fixtureCase}@390: responsibility panel (${m.responsibilityTop}) is not above the primary commands (${m.actionsTop})`,
    );
    // Spacing audit: the narrow decision panel must not be glued to the surface
    // below it (revision cases insert the revision panel in between).
    if (!m.hasRevisionSection) {
      invariant(
        m.actionsBottom !== null && m.factsTop !== null && m.factsTop - m.actionsBottom >= 8,
        `${fixtureCase}@390: decision panel (${m.actionsBottom}) touches the next surface (${m.factsTop})`,
      );
    }
    invariant(m.compact !== null, `${fixtureCase}@390: compact lifecycle summary missing`);
    if (m.compact) {
      invariant(m.compact.open === false, `${fixtureCase}@390: compact summary is expanded by default`);
      invariant(m.compact.summaryHeight >= MIN_TARGET_PX,
        `${fixtureCase}@390: summary target height ${m.compact.summaryHeight}px`);
      invariant(m.compact.height <= 56,
        `${fixtureCase}@390: compact lifecycle strip occupies ${m.compact.height}px, expected <=56px`);
      invariant((m.compact.summaryText ?? '').includes('/ 5'),
        `${fixtureCase}@390: compact summary lacks the ordinal phase ("${m.compact.summaryText}")`);
    }
    invariant(m.stages !== null && m.stages.count === 5,
      `${fixtureCase}@390: expected five phase markers, got ${m.stages?.count ?? 'none'}`);
    if (m.stages) {
      invariant(
        m.stages.states.includes('current') || m.stages.states.includes('attention'),
        `${fixtureCase}@390: no current/attention phase marker (${m.stages.states.join(',')})`,
      );
    }
    invariant(m.horizontalSteps === false, `${fixtureCase}@390: horizontal stepper rendered on mobile`);
    invariant(m.errorStep === false, `${fixtureCase}@390: Ant error step status rendered`);
    if (fixtureCase === 'staff-in-progress' || NEW_ASSIGNED_OFFER_CASES.includes(fixtureCase)) {
      invariant(m.decisionPrimaryCount === 1,
        `${fixtureCase}@390: expected 1 primary button in decision panel, got ${m.decisionPrimaryCount}`);
      invariant(m.primaryCount === 1,
        `${fixtureCase}@390: expected 1 primary button on page, got ${m.primaryCount}`);
    }
    if (NEW_ASSIGNED_OFFER_CASES.includes(fixtureCase)) {
      invariant(m.assignmentOffer !== null, `${fixtureCase}@390: open assignment offer section missing`);
      if (m.assignmentOffer) {
        invariant(m.assignmentOffer.state === 'OPEN',
          `${fixtureCase}@390: expected OPEN assignment offer, got ${m.assignmentOffer.state}`);
        invariant(m.assignmentOffer.dueAt !== null,
          `${fixtureCase}@390: assignment offer deadline missing`);
      }
      invariant((m.primary?.text ?? '').includes('İşi kabul et'),
        `${fixtureCase}@390: expected ACCEPT_ASSIGNMENT primary button, got "${m.primary?.text ?? ''}"`);
    }
    if (fixtureCase === 'revision') {
      invariant(m.attentionInSummary, 'revision@390: compact summary lacks the attention state');
      invariant(m.attentionSummaryColor === m.warningColor,
        `revision@390: attention summary color ${m.attentionSummaryColor} != Delay Amber ${m.warningColor}`);
      invariant(m.attentionIcon !== null, 'revision@390: owned attention icon missing');
      if (m.attentionIcon) {
        invariant(m.attentionIcon.background === m.warningSoftColor,
          `revision@390: attention icon background ${m.attentionIcon.background} != Delay Amber soft ${m.warningSoftColor}`);
        invariant(m.attentionIcon.color === m.warningColor,
          `revision@390: attention icon color ${m.attentionIcon.color} != Delay Amber ${m.warningColor}`);
        invariant(m.attentionIcon.numericIcon === false,
          'revision@390: primary numeric step icon still rendered');
      }
    }
    if (fixtureCase === 'manager-late-history') {
      invariant(m.historyDisclosure !== null, 'manager-late-history@390: history disclosure missing');
      if (m.historyDisclosure) {
        invariant(m.historyDisclosure.open === false, 'manager-late-history@390: history disclosure is expanded');
        invariant(m.historyDisclosure.summaryHeight >= MIN_TARGET_PX,
          `manager-late-history@390: history summary height ${m.historyDisclosure.summaryHeight}px`);
        invariant(
          Math.abs(m.historyDisclosure.height - m.historyDisclosure.summaryHeight) <= 2,
          `manager-late-history@390: collapsed history occupies ${m.historyDisclosure.height}px `
            + `for a ${m.historyDisclosure.summaryHeight}px summary`,
        );
      }
      invariant(m.latenessTop !== null && m.factsTop !== null && m.latenessTop > m.factsTop,
        `manager-late-history@390: lateness history (${m.latenessTop}) is not below the record details (${m.factsTop})`);
      invariant((m.latenessFactsColumns ?? '').includes(' '),
        `manager-late-history@390: lateness facts are not two columns (${m.latenessFactsColumns})`);
    } else {
      invariant(m.historyDisclosure === null, `${fixtureCase}@390: unexpected lateness history disclosure`);
    }
    await page.close();
  }

  // P0: the collapsible history stays open with the pager focused across paging.
  {
    const { page, errors } = await openCase(browser, url, 'manager-late-history', MOBILE);
    const paging = await pageCollapsibleHistory(page);
    rows.push({ case: 'manager-late-history', layout: 'mobile-paging', ...paging });
    await capture(page, 'mobile-manager-late-history-paging');
    invariant(errors.length === 0, `manager-late-history@390 paging: page errors ${errors.join(' | ')}`);
    invariant(paging.openAfterClick === true, 'manager-late-history@390 paging: disclosure did not open');
    invariant(paging.openAfterPaging === true,
      'manager-late-history@390 paging: disclosure collapsed after paging (P0 regression)');
    invariant((paging.focusedClass ?? '').includes('servora-list-pagination'),
      `manager-late-history@390 paging: focus left the pager (${paging.focusedClass})`);
    invariant((paging.pageText ?? '').includes('Sayfa 2 / 2'),
      `manager-late-history@390 paging: wrong page (${paging.pageText})`);
    await page.close();
  }

  // 320px reflow probe for the densest first screen (open lateness + history).
  {
    const { page, errors } = await openCase(browser, url, 'manager-late-history', { width: 320, height: 700 });
    const m = await measure(page);
    rows.push({ case: 'manager-late-history', layout: 'mobile-320', ...m });
    await capture(page, 'mobile320-manager-late-history');
    invariant(errors.length === 0, `manager-late-history@320: page errors ${errors.join(' | ')}`);
    invariant(m.pageOverflow <= 1, `manager-late-history@320: page overflow ${m.pageOverflow}px`);
    invariant(m.compact !== null && m.compact.open === false, 'manager-late-history@320: compact summary state');
    invariant(m.historyDisclosure !== null, 'manager-late-history@320: history disclosure missing');
    // The 20rem reflow contract wins over the two-column lateness facts.
    invariant(m.latenessFactsColumns !== null && !(m.latenessFactsColumns ?? '').includes(' '),
      `manager-late-history@320: lateness facts are not a single column (${m.latenessFactsColumns})`);
    await page.close();
  }

  // JOB-010 §1a: the early-start offer follows the schedule form inside the main
  // column and stays a compact one-row idle state on both viewports.
  for (const [label, viewport] of [['390', MOBILE], ['1440', DESKTOP]]) {
    const { page, errors } = await openCase(browser, url, 'manager-early-start', viewport);
    const m = await measure(page);
    rows.push({ case: 'manager-early-start', layout: `early-start-${label}`, ...m });
    await capture(page, `early-start-${label}`);
    invariant(errors.length === 0, `manager-early-start@${label}: page errors ${errors.join(' | ')}`);
    invariant(m.pageOverflow <= 1, `manager-early-start@${label}: page overflow ${m.pageOverflow}px`);
    invariant(m.earlyStart !== null, `manager-early-start@${label}: early-start panel missing`);
    if (m.earlyStart) {
      invariant(m.earlyStart.inMain, `manager-early-start@${label}: early-start panel left the main column`);
      invariant(
        m.earlyStart.scheduleTop !== null && m.earlyStart.scheduleTop < m.earlyStart.top,
        `manager-early-start@${label}: early-start panel (${m.earlyStart.top}) is not below the schedule form (${m.earlyStart.scheduleTop})`,
      );
      invariant(m.earlyStart.revealExpanded === 'false',
        `manager-early-start@${label}: help/confirm flow is expanded by default`);
      invariant(m.earlyStart.detailHidden === true,
        `manager-early-start@${label}: collapsed detail is not hidden`);
      invariant((m.earlyStart.revealHeight ?? 0) >= MIN_TARGET_PX,
        `manager-early-start@${label}: reveal target ${m.earlyStart.revealHeight}px`);
      invariant(m.earlyStart.height <= 132,
        `manager-early-start@${label}: idle early-start panel occupies ${m.earlyStart.height}px`);
    }
    invariant(m.chipGap === null || m.chipGap >= 8,
      `manager-early-start@${label}: schedule quick chips touch (${m.chipGap}px gap)`);
    await page.close();
  }

  for (const fixtureCase of ['staff-in-progress', 'manager-waiting', 'revision', 'manager-late-history']) {
    const { page, errors } = await openCase(browser, url, fixtureCase, DESKTOP);
    const m = await measure(page);
    rows.push({ case: fixtureCase, layout: 'desktop', ...m });
    await capture(page, `desktop-${fixtureCase}`);

    invariant(errors.length === 0, `${fixtureCase}@1440: page errors ${errors.join(' | ')}`);
    invariant(m.compact === null, `${fixtureCase}@1440: compact disclosure rendered on desktop`);
    invariant(m.horizontalSteps === true, `${fixtureCase}@1440: horizontal stepper missing`);
    invariant(m.decisionInRail === true, `${fixtureCase}@1440: decision group left the work rail`);
    invariant(
      m.lifecycleTop !== null && m.responsibilityTop !== null && m.lifecycleTop < m.responsibilityTop,
      `${fixtureCase}@1440: lifecycle (${m.lifecycleTop}) is not above responsibility (${m.responsibilityTop})`,
    );
    invariant(
      m.headingTop !== null && m.lifecycleTop !== null && m.headingTop < m.lifecycleTop,
      `${fixtureCase}@1440: lifecycle strip (${m.lifecycleTop}) is not directly below the heading (${m.headingTop})`,
    );
    invariant(m.errorStep === false, `${fixtureCase}@1440: Ant error step status rendered`);
    if (fixtureCase === 'revision') {
      invariant(m.attentionIcon !== null, 'revision@1440: owned attention icon missing');
      if (m.attentionIcon) {
        invariant(m.attentionIcon.background === m.warningSoftColor,
          `revision@1440: attention icon background ${m.attentionIcon.background} != Delay Amber soft`);
        invariant(m.attentionIcon.color === m.warningColor,
          `revision@1440: attention icon color ${m.attentionIcon.color} != Delay Amber`);
        invariant(m.attentionIcon.numericIcon === false,
          'revision@1440: primary numeric step icon still rendered');
        invariant(m.attentionIcon.width >= 24 && m.attentionIcon.height >= 24,
          `revision@1440: attention icon is ${m.attentionIcon.width}x${m.attentionIcon.height}`);
      }
    }
    if (fixtureCase === 'manager-late-history') {
      invariant(
        m.historyDisclosure !== null && !m.historyDisclosure.open,
        'manager-late-history@1440: history is not a collapsed disclosure on desktop',
      );
      invariant(m.historyTop !== null && m.lifecycleTop !== null && m.historyTop > m.lifecycleTop,
        `manager-late-history@1440: lateness history (${m.historyTop}) is not below the lifecycle strip (${m.lifecycleTop})`);
      invariant(m.historyTop !== null && m.responsibilityTop !== null && m.historyTop < m.responsibilityTop,
        `manager-late-history@1440: lateness history (${m.historyTop}) is not above the responsibility panel (${m.responsibilityTop})`);
    }
    await page.close();
  }
} catch (error) {
  console.error(error);
  failures.push(String(error?.message ?? error));
} finally {
  await browser.close();
  await new Promise((resolveClose) => server.close(resolveClose));
  await vite.close();
}

if (captureDir) {
  writeFileSync(resolve(captureDir, 'measurements.json'), `${JSON.stringify(rows, null, 2)}\n`);
}
console.log(JSON.stringify(rows, null, 2));

if (failures.length) {
  console.error(`SMOKE FAILURES:\n${failures.join('\n')}`);
  process.exit(1);
}
console.log('job detail mobile priority geometry OK');
