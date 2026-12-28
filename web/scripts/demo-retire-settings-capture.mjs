/**
 * DEMO-RETIRE slice A rendered evidence runner (UI-003 default workflow).
 *
 * Renders the real SettingsLandingPage and DataManagementPage inside the real
 * AppShell (production components, owned Ant provider, production CSS,
 * fetch-boundary stubs) through a Vite dev server, and captures the acceptance
 * matrix with Playwright chromium:
 *
 *   small-mobile 320x800, standard-phone 390x844, tablet 768x1024,
 *   desktop 1440x900, text-200 (390x844 at 200% root font-size),
 *   reflow-400-equivalent (320x225 CSS px at DPR 4, the same proxy as
 *   docs/evidence/rescue-006b-followup), reduced-motion (390x844).
 *
 * Also runs a keyboard pass at 390 on both pages (ordered focus record, every
 * card link focused, visible focus indicator) and writes checks.json +
 * measurements.json next to the screenshots.
 *
 * Screenshots and reports are written to DEMO_RETIRE_CAPTURE_DIR (default
 * `.ui-evidence/demo-retire-a`, relative to web/) and are never committed by
 * this script. `.ui-evidence/` is gitignored.
 *
 * Run from web/:
 *   node scripts/demo-retire-settings-capture.mjs
 */
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer as createViteServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, process.env.DEMO_RETIRE_CAPTURE_DIR ?? '.ui-evidence/demo-retire-a');
mkdirSync(out, { recursive: true });

const scriptPath = fileURLToPath(import.meta.url);
const command = `cd ${root} && DEMO_RETIRE_CAPTURE_DIR=${out} node scripts/${basename(scriptPath)}`;
const fixture = 'scripts/demo-retire-settings-fixture.tsx';
// Evidence bundle provenance (visual-review-workflow §5): base commit plus
// whether the working tree carried uncommitted changes at capture time.
const source = (() => {
  try {
    return {
      head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
      worktreeDirty: execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim().length > 0,
    };
  } catch {
    return { head: null, worktreeDirty: null };
  }
})();

// Fixed clock/timezone/locale: the only rendered time is the shell copyright
// year, but the run must be reproducible regardless of the wall clock.
const FIXED_CLOCK = '2026-12-03T09:00:00+03:00';
const LOCALE = 'tr-TR';
const TIME_ZONE = 'Europe/Istanbul';

const FIXTURE_URL = '/scripts/demo-retire-settings-fixture.tsx';
const document = `<!doctype html><html lang="tr"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>DEMO-RETIRE slice A fixture</title></head>
<body><div id="root"></div>
<script type="module" src="${FIXTURE_URL}"></script>
</body></html>`;

const checks = [];
const failures = [];
const consoleErrors = [];
const pageErrors = [];
const externalRequests = [];
const stubbed = new Set();
const cases = [];
// Vite's dev-server HMR transport can race a navigation and surface as a page
// error ("WebSocket closed without opened."). Runner noise, not product behavior.
const isRunnerNoise = (message) => message.endsWith('WebSocket closed without opened.');

function check(name, condition, detail = '') {
  checks.push({ name, passed: Boolean(condition), detail });
  if (!condition) failures.push(detail ? `${name}: ${detail}` : name);
}

async function startServer() {
  const vite = await createViteServer({
    root,
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false },
  });
  return new Promise((resolveServer) => {
    const server = createServer((request, response) => {
      const path = (request.url ?? '/').split('?')[0];
      if (path === '/settings' || path === '/settings/data-management') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(document);
        return;
      }
      vite.middlewares(request, response, () => {
        response.writeHead(404);
        response.end();
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolveServer({ server, vite, url: `http://127.0.0.1:${port}` });
    });
  });
}

const modes = [
  { name: 'small-mobile', width: 320, height: 800, targets: true },
  { name: 'standard-phone', width: 390, height: 844, targets: true },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'text-200', width: 390, height: 844, textScale: 200, targets: true },
  { name: 'reflow-400-equivalent', width: 320, height: 225, dpr: 4, targets: true },
  { name: 'reduced-motion', width: 390, height: 844, motion: 'reduce', targets: true },
];

const surfaces = [
  {
    key: 'settings-landing',
    file: 'settings-landing',
    path: '/settings',
    ready: '.settings-card-grid',
    cardSelector: '.settings-card-grid a.settings-card-link',
    gridSelector: '.settings-card-grid',
    identity: 'settings',
    desktopColumns: 3,
    titles: ['Profil', 'Güvenlik', 'Bildirimler', 'Uygulama', 'Veri Yönetimi', 'Yedekleme ve Kurtarma'],
  },
  {
    key: 'data-management',
    file: 'data-management',
    path: '/settings/data-management',
    ready: '.data-management-grid',
    cardSelector: '.data-management-grid article a, .data-management-grid article button',
    gridSelector: '.data-management-grid',
    identity: 'settingsDataManagement',
    desktopColumns: 2,
    titles: ['Müşteriler', 'İlgili kişiler', 'Ürünler', 'Personel'],
  },
];

async function measure(page, surface) {
  return page.evaluate((config) => {
    const rect = (element) => {
      const bounds = element?.getBoundingClientRect();
      return bounds ? { width: Math.round(bounds.width * 10) / 10, height: Math.round(bounds.height * 10) / 10 } : null;
    };
    const interactives = [...document.querySelectorAll(config.cardSelector)].map((node) => ({
      text: (node.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80),
      tag: node.tagName.toLowerCase(),
      href: node.getAttribute('href'),
      rect: rect(node),
    }));
    const outsideCards = config.key === 'data-management'
      ? [...document.querySelectorAll('.data-management-infrastructure a, .data-management-infrastructure button')]
        .map((node) => ({ text: (node.textContent ?? '').trim(), href: node.getAttribute('href'), rect: rect(node) }))
      : [];
    const grid = document.querySelector(config.gridSelector);
    const gridStyle = grid ? getComputedStyle(grid) : null;
    const card = document.querySelector('.servora-operational-card');
    const cardStyle = getComputedStyle(card ?? document.body);
    const cardCounts = [...document.querySelectorAll('.data-management-grid article')].map((article) => ({
      title: (article.querySelector('.data-management-card-title')?.textContent ?? '').trim(),
      values: [...article.querySelectorAll('.data-management-counts dd')].map((node) => (node.textContent ?? '').trim()),
      labels: [...article.querySelectorAll('.data-management-counts dt')].map((node) => (node.textContent ?? '').trim()),
    }));
    // Text that is clipped inside its own box would mean a card silently hides
    // copy at a narrow width.
    const clipped = [...document.querySelectorAll(`${config.gridSelector} *`)].filter((node) =>
      node.children.length === 0
      && node.scrollWidth > node.clientWidth + 1
      && (node.textContent ?? '').trim().length > 0)
      .map((node) => `${node.tagName.toLowerCase()}:${(node.textContent ?? '').trim().slice(0, 40)}`);
    // Elements that physically extend past the viewport are the overflow source.
    const pastViewport = [...document.querySelectorAll('body *')].filter((node) => {
      const bounds = node.getBoundingClientRect();
      return bounds.width > 0 && bounds.right > window.innerWidth + 1;
    }).slice(0, 10).map((node) => `${node.tagName.toLowerCase()}.${(node.className ?? '').toString().slice(0, 40)}`);
    const shell = document.querySelector('.authenticated-shell');
    const sidebar = document.querySelector('.shell-sidebar');
    const mobileTitle = document.querySelector('.mobile-shell-title');
    const pageHeader = document.querySelector('.page-header');
    const cards = [...document.querySelectorAll(`${config.gridSelector} .servora-operational-card`)];
    return {
      surface: config.key,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      rootFontSize: getComputedStyle(document.documentElement).fontSize,
      scrollWidth: document.scrollingElement?.scrollWidth ?? 0,
      scrollHeight: document.scrollingElement?.scrollHeight ?? 0,
      bodyText: document.body.textContent ?? '',
      h1: [...document.querySelectorAll('h1')].map((node) => node.textContent ?? ''),
      cardTitles: [...document.querySelectorAll('.data-management-grid .data-management-card-title')]
        .map((node) => (node.textContent ?? '').trim()),
      landingTitles: [...document.querySelectorAll('.settings-card-grid .servora-operational-card__title')]
        .map((node) => (node.textContent ?? '').trim()),
      allHrefs: [...document.querySelectorAll('a')].map((node) => node.getAttribute('href')),
      interactives,
      outsideCards,
      gridColumnCount: gridStyle ? gridStyle.gridTemplateColumns.split(' ').length : 0,
      cardBorderRadius: cardStyle.borderRadius,
      cardBackground: cardStyle.backgroundColor,
      bodyFontFamily: getComputedStyle(document.body).fontFamily,
      sourceSansLoaded: typeof document.fonts?.check === 'function'
        ? document.fonts.check('16px "Source Sans 3"')
        : null,
      cardCounts,
      clipped,
      pastViewport,
      shellClass: shell?.className ?? null,
      sidebarWidth: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : 0,
      mobileShellTitle: mobileTitle ? (mobileTitle.textContent ?? '').trim() : null,
      pageHeaderIdentity: pageHeader?.getAttribute('data-page-header') ?? null,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      cardTransitionDurations: cards.map((node) => getComputedStyle(node).transitionDuration),
      cardAnimationDurations: cards.map((node) => getComputedStyle(node).animationDuration),
      stubbedRequests: window.__demoRetireRequests ?? [],
      stubbedPaths: window.__demoRetireStubbed ?? [],
    };
  }, {
    key: surface.key,
    cardSelector: surface.cardSelector,
    gridSelector: surface.gridSelector,
  });
}

function checkText(m, label) {
  check(`${label} no "Demo verileri" text`, !/demo verileri/i.test(m.bodyText),
    (m.bodyText.match(/.{0,30}demo verileri.{0,30}/i) ?? [''])[0]);
  check(`${label} no "demo veri" text`, !/demo veri/i.test(m.bodyText),
    (m.bodyText.match(/.{0,30}demo veri.{0,30}/i) ?? [''])[0]);
  const demoLinks = m.allHrefs.filter((href) => (href ?? '').includes('/settings/data-management/demo-data'));
  check(`${label} no demo-data link`, demoLinks.length === 0, demoLinks.join(', ') || 'none');
}

function checkOverflow(m, label) {
  check(`${label} no horizontal page overflow`,
    m.scrollWidth <= m.viewportWidth,
    `scrollWidth=${m.scrollWidth} innerWidth=${m.viewportWidth}`);
}

function checkTargets(m, label) {
  for (const item of [...m.interactives, ...m.outsideCards]) {
    check(`${label} target "${item.text}" height >= 44px`,
      item.rect !== null && item.rect.height >= 44,
      item.rect ? `${item.rect.width}x${item.rect.height}` : 'missing');
  }
}

const zeroDurations = (value) => value
  .split(',')
  .every((part) => Number.parseFloat(part) === 0);
const atMostTinyDuration = (value) => value
  .split(',')
  .every((part) => Number.parseFloat(part) <= 0.01);

async function openCase(browser, origin, surface, mode) {
  const label = `${surface.file} ${mode.name} ${mode.width}x${mode.height}`;
  const page = await browser.newPage({
    viewport: { width: mode.width, height: mode.height },
    deviceScaleFactor: mode.dpr ?? 1,
    locale: LOCALE,
    timezoneId: TIME_ZONE,
    reducedMotion: mode.motion ?? 'no-preference',
  });
  page.setDefaultTimeout(15000);
  page.on('pageerror', (error) => {
    if (!isRunnerNoise(error.message)) pageErrors.push(`${label}: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (isRunnerNoise(text)) return;
    consoleErrors.push(`${label}: ${text}`);
  });
  page.on('request', (request) => {
    const requestUrl = request.url();
    if (!requestUrl.startsWith('http')) return;
    if (new URL(requestUrl).origin !== origin) externalRequests.push(`${label}: ${request.method()} ${requestUrl}`);
  });
  await page.clock.setFixedTime(new Date(FIXED_CLOCK));
  await page.goto(`${origin}${surface.path}?surface=${surface.key}`, { waitUntil: 'load' });
  await page.locator(surface.ready).waitFor({ state: 'visible' });
  if (mode.textScale) {
    await page.evaluate((scale) => { document.documentElement.style.fontSize = `${scale}%`; }, mode.textScale);
  }
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(mode.textScale ? 250 : 150);
  return { page, label };
}

async function verifyMode(browser, origin, surface, mode) {
  const { page, label } = await openCase(browser, origin, surface, mode);
  try {
    const m = await measure(page, surface);
    checkOverflow(m, label);
    checkText(m, label);
    check(`${label} production CSS/font applied`,
      m.cardBorderRadius !== '0px' && m.bodyFontFamily.includes('Source Sans 3') && m.sourceSansLoaded === true,
      `radius=${m.cardBorderRadius} font=${m.bodyFontFamily} loaded=${m.sourceSansLoaded}`);
    check(`${label} no clipped card text`, m.clipped.length === 0, m.clipped.join(' | '));
    check(`${label} no element past the viewport`, m.pastViewport.length === 0, m.pastViewport.join(' | '));
    const expectedColumns = mode.width >= 1024 ? surface.desktopColumns : 1;
    check(`${label} grid columns`, m.gridColumnCount === expectedColumns,
      `columns=${m.gridColumnCount} expected=${expectedColumns}`);
    check(`${label} rendered inside the real AppShell`,
      (m.shellClass ?? '').includes('authenticated-shell')
        && (mode.width >= 1024 ? m.sidebarWidth > 0 : Boolean(m.mobileShellTitle)),
      `shell=${m.shellClass} sidebar=${m.sidebarWidth} mobileTitle=${m.mobileShellTitle}`);
    check(`${label} route identity header`, m.pageHeaderIdentity === surface.identity,
      `data-page-header=${m.pageHeaderIdentity} expected=${surface.identity}`);
    if (surface.key === 'data-management') {
      check(`${label} four lifecycle cards`, m.cardTitles.length === 4, m.cardTitles.join(' | '));
      check(`${label} lifecycle card titles`,
        JSON.stringify(m.cardTitles) === JSON.stringify(surface.titles),
        m.cardTitles.join(' | '));
      check(`${label} card count values`,
        JSON.stringify(m.cardCounts.map((card) => card.values.map(Number)))
          === JSON.stringify([[128, 102, 14, 12], [241, 230, 11], [86, 79, 7], [9, 8, 1]]),
        JSON.stringify(m.cardCounts));
    } else {
      check(`${label} landing sections`,
        JSON.stringify(m.landingTitles) === JSON.stringify(surface.titles),
        m.landingTitles.join(' | '));
    }
    if (mode.targets) checkTargets(m, label);
    if (mode.motion === 'reduce') {
      check(`${label} prefers-reduced-motion is active in the page`, m.reducedMotion === true,
        `matchMedia=${m.reducedMotion}`);
      check(`${label} card transitions disabled`,
        m.cardTransitionDurations.length > 0 && m.cardTransitionDurations.every(zeroDurations),
        m.cardTransitionDurations.join(' | '));
      check(`${label} card animations reduced to a single near-zero pass`,
        m.cardAnimationDurations.every(atMostTinyDuration),
        m.cardAnimationDurations.join(' | '));
    }
    await page.screenshot({ path: resolve(out, `${surface.file}-${mode.name}.png`), fullPage: true });
    for (const path of m.stubbedPaths) stubbed.add(path);
    cases.push({
      page: surface.file,
      mode: mode.name,
      viewport: `${mode.width}x${mode.height}`,
      deviceScaleFactor: mode.dpr ?? 1,
      textScale: mode.textScale ?? null,
      reducedMotion: mode.motion ?? 'no-preference',
      screenshot: `${surface.file}-${mode.name}.png`,
      measurement: m,
    });
  } finally {
    await page.close();
  }
}

/**
 * Keyboard pass at 390: Tab from the top, record the ordered focus sequence,
 * then assert every card link is reachable and draws a visible focus ring.
 */
async function keyboardPass(browser, origin, surface) {
  const label = `${surface.file} keyboard 390x844`;
  const { page } = await openCase(browser, origin, surface, { name: 'keyboard', width: 390, height: 844 });
  try {
    const cardCount = await page.evaluate((selector) => document.querySelectorAll(selector).length, surface.cardSelector);
    check(`${label} card links present`, cardCount > 0, `count=${cardCount}`);
    const stops = [];
    let focusScreenshot = null;
    for (let index = 0; index < 120; index += 1) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate((selector) => {
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || active === document.body) return null;
        const cards = [...document.querySelectorAll(selector)];
        const style = getComputedStyle(active);
        const bounds = active.getBoundingClientRect();
        return {
          tag: active.tagName.toLowerCase(),
          text: (active.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80),
          href: active.getAttribute('href'),
          className: typeof active.className === 'string' ? active.className : '',
          inMain: Boolean(active.closest('main')),
          cardIndex: cards.indexOf(active),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
          outlineColor: style.outlineColor,
          outlineOffset: style.outlineOffset,
          boxShadow: style.boxShadow,
          rect: { width: Math.round(bounds.width * 10) / 10, height: Math.round(bounds.height * 10) / 10 },
        };
      }, surface.cardSelector);
      if (!stop) break;
      stops.push(stop);
      // Supporting capture: the first card link with its keyboard focus ring.
      // A viewport shot (not full-page) keeps the focused state painted; the
      // full-page mode captures drop the ring when Chromium resizes the page.
      if (focusScreenshot === null && stop.cardIndex === 0) {
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.scrollIntoView({ block: 'center' });
          }
        });
        await page.waitForTimeout(120);
        focusScreenshot = `${surface.file}-keyboard-focus.png`;
        await page.screenshot({ path: resolve(out, focusScreenshot) });
      }
      // A cycle would mean focus wrapped without leaving the document; stop
      // rather than record the same ring repeatedly.
      if (stops.length > 1 && stop.tag === stops[0].tag && stop.text === stops[0].text
        && stop.className === stops[0].className) break;
    }
    const cardStops = stops.filter((stop) => stop.cardIndex >= 0);
    const focusedIndexes = [...new Set(cardStops.map((stop) => stop.cardIndex))].sort((a, b) => a - b);
    check(`${label} tab reaches the page content`, stops.some((stop) => stop.inMain),
      `stops=${stops.length} inMain=${stops.filter((stop) => stop.inMain).length}`);
    check(`${label} every card link receives keyboard focus`,
      focusedIndexes.length === cardCount,
      `focused=[${focusedIndexes.join(',')}] of ${cardCount}`);
    for (const stop of cardStops) {
      const visible = (stop.outlineStyle !== 'none' && Number.parseFloat(stop.outlineWidth) > 0)
        || stop.boxShadow !== 'none';
      check(`${label} card link ${stop.cardIndex} focus indicator`, visible,
        `${stop.tag} "${stop.text}" outline=${stop.outlineStyle} ${stop.outlineWidth} shadow=${stop.boxShadow}`);
      check(`${label} card link ${stop.cardIndex} target height >= 44px`, stop.rect.height >= 44,
        `${stop.rect.width}x${stop.rect.height}`);
    }
    check(`${label} focus ring captured`, focusScreenshot !== null, String(focusScreenshot));
    cases.push({
      page: surface.file,
      mode: 'keyboard',
      viewport: '390x844',
      screenshot: focusScreenshot,
      keyboard: {
        selector: surface.cardSelector,
        orderedStops: stops,
        mainContentStops: stops.filter((stop) => stop.inMain),
        focusedCardIndexes: focusedIndexes,
        cardCount,
      },
    });
  } finally {
    await page.close();
  }
}

const { server, vite, url } = await startServer();
const browser = await chromium.launch({ headless: true });
const browserVersion = browser.version();
try {
  for (const surface of surfaces) {
    for (const mode of modes) {
      await verifyMode(browser, url, surface, mode);
    }
    await keyboardPass(browser, url, surface);
  }
} finally {
  await browser.close();
  await vite.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}

check('no page errors', pageErrors.length === 0, pageErrors.join(' | '));
check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
check('no external network requests', externalRequests.length === 0, externalRequests.join(' | '));

const generatedAt = new Date().toISOString();
const report = {
  generatedAt,
  command,
  fixture,
  source,
  evidenceDir: out,
  browser: browserVersion,
  locale: LOCALE,
  timeZone: TIME_ZONE,
  fixedClock: FIXED_CLOCK,
  pages: surfaces.map((surface) => surface.file),
  modes: modes.map((mode) => mode.name),
  viewports: modes.map((mode) => `${mode.name} ${mode.width}x${mode.height}`
    + (mode.dpr ? ` dpr${mode.dpr}` : '')
    + (mode.textScale ? ` text${mode.textScale}%` : '')
    + (mode.motion ? ` motion=${mode.motion}` : '')),
  stubbedPaths: [...stubbed].sort(),
  externalRequests,
  checks,
  failures,
  pageErrors,
  consoleErrors,
};
const measurements = {
  generatedAt,
  command,
  fixture,
  source,
  browser: browserVersion,
  locale: LOCALE,
  timeZone: TIME_ZONE,
  fixedClock: FIXED_CLOCK,
  boundary: 'Real AppShell + settings pages; local Vite; synthetic ADMIN session; fetch stubbed; EventSource disabled',
  textMethod: 'root font-size set to 200%',
  reflow400Method: '320x225 CSS px viewport at deviceScaleFactor 4',
  cases,
};
writeFileSync(resolve(out, 'checks.json'), JSON.stringify(report, null, 2));
writeFileSync(resolve(out, 'measurements.json'), JSON.stringify(measurements, null, 2));

const screenshots = cases.filter((item) => item.screenshot).length;
if (failures.length > 0) {
  console.error(`demo-retire settings evidence failed: ${failures.length} of ${checks.length} checks`
    + ` (${screenshots} screenshots in ${out}):\n- ${failures.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log(`demo-retire settings evidence OK: ${checks.length} checks passed, ${screenshots} screenshots, output ${out}`);
}
