// Both browser engines use the same V1 fixture. Native zoom and CDP metrics
// are Chrome-specific. WebKit reflow uses the 320 × 225 CSS viewport only.
import { chromium, webkit } from 'playwright';

const engine = process.env.ENG_ACCEPT_BROWSER ?? 'chrome';
if (!['chrome', 'webkit'].includes(engine)) throw Error('Unsupported ENG_ACCEPT_BROWSER');
export const isChrome = engine === 'chrome';

export async function launchBrowser({ orca = false } = {}) {
  if (orca && (!isChrome || !process.env.ENG_ORCA_MARKERS)) {
    throw Error('Orca requires the isolated X11 and D-Bus fixture');
  }
  const browser = isChrome
    ? await chromium.launch({ executablePath: process.env.JCID_BROWSER_EXECUTABLE, headless: !orca,
      ...(orca ? { args: ['--force-renderer-accessibility', '--ozone-platform=x11', '--lang=tr-TR'] } : {}) })
    : await webkit.launch({ headless: true });
  console.log(isChrome ? 'Chrome' : 'WebKit', browser.version());
  return browser;
}
