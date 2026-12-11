import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { chromium, webkit } = createRequire(resolve('package.json'))('playwright');

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 540 } });
  const modes = [16, 'css200'];
  const cdp = engine === chromium ? await page.context().newCDPSession(page) : null;
  if (cdp) modes.push(32);
  for (const mode of modes) {
    if (cdp) await cdp.send('Page.setFontSizes', { fontSizes: { standard: mode === 32 ? 32 : 16, fixed: mode === 32 ? 32 : 16 } });
    for (const unit of ['rem', 'em']) {
      await page.setContent(`<!doctype html><style>
        html { ${mode === 'css200' ? 'font-size: 200%;' : ''} scroll-padding: calc(4.5${unit} + env(safe-area-inset-top, 0px)) 0 calc(6.5${unit} + env(safe-area-inset-bottom, 0px)); }
        body { margin: 0; } button { display: block; margin-top: 800px; } div { height: 800px; width: 1rem; }
      </style><button>Action</button><div></div>`);
      const measurement = await page.evaluate(() => {
        const root = getComputedStyle(document.documentElement);
        const button = document.querySelector('button');
        button.scrollIntoView({ block: 'end' });
        return { font: root.fontSize, top: root.scrollPaddingTop, bottom: root.scrollPaddingBottom, childRem: getComputedStyle(document.querySelector('div')).width,
          scrollY, actionBottom: button.getBoundingClientRect().bottom };
      });
      console.log(JSON.stringify({ engine: engine.name(), version: browser.version(), mode, unit, ...measurement }));
    }
  }
  await browser.close();
}
