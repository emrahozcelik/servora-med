/**
 * PEOPLE-001 slice C rendered evidence (UI-003).
 *
 * Reuses the frozen S3-B harness (web/scripts/ui-009-s3b-audit.mjs) without
 * editing it: a module load hook appends avatar rows and lets a case handler
 * answer with binary image bytes. Run from web/:
 *   S3B_OUT=.ui-evidence/people-001-avatar node ../docs/evidence/people-001-avatar/capture-avatar.mjs --rows PA1,PA2,PA3,PA4
 */
import { registerHooks } from 'node:module';
import { deflateSync } from 'node:zlib';

// Synthetic 256x256 PNG: two-tone portrait-like disc, generated here so no
// binary fixture is committed.
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function portraitPng(size = 256) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const head = (x - size / 2) ** 2 + (y - size * 0.4) ** 2 < (size * 0.18) ** 2;
      const body = (x - size / 2) ** 2 + (y - size * 1.05) ** 2 < (size * 0.42) ** 2;
      const [r, g, b] = head ? [214, 170, 140] : body ? [40, 84, 132] : [222, 230, 238];
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG_B64 = portraitPng().toString('base64');
const VERSION = 'a'.repeat(64);

registerHooks({
  load(url, context, nextLoad) {
    const module = nextLoad(url, context);
    if (!url.endsWith('/web/scripts/ui-009-s3b-audit.mjs')) return module;
    let source = Buffer.from(module.source).toString();
    function replace(marker, replacement) {
      if (source.split(marker).length !== 2) throw new Error('Unexpected marker count for: ' + marker);
      source = source.replace(marker, replacement);
    }

    // The harness injects the signed-in user directly; take it from the case
    // handler's /api/auth/me answer when the case defines one (photo states).
    replace(
      'const user = buildUser(role, caseDef.capabilities || {});',
      "const user = (caseDef.caseHandler && caseDef.caseHandler('GET', '/api/auth/me', new URLSearchParams(), null)?.json?.user) || buildUser(role, caseDef.capabilities || {});",
    );

    // Binary bodies for the avatar GET; JSON stays the default.
    replace(
      'await routeObj.fulfill({ status: result.status, json: result.json }).catch(() => {});',
      `if (result.bodyBase64 !== undefined) {
        await routeObj.fulfill({ status: result.status, contentType: result.contentType, body: Buffer.from(result.bodyBase64, 'base64') }).catch(() => {});
      } else {
        await routeObj.fulfill({ status: result.status, json: result.json }).catch(() => {});
      }`,
    );

    replace(
      'const allCases = ROWS.flatMap(expandRow);',
      `const PA_PNG_B64 = ${JSON.stringify(PNG_B64)};
const PA_VERSION = ${JSON.stringify(VERSION)};
function paWithPhoto(role, extra) {
  const fallback = createApi({ role, state: 'populated' });
  return (method, pathname, searchParams, request) => {
    if (method === 'GET' && /^\\/api\\/users\\/[^/]+\\/avatar$/.test(pathname)) {
      return { status: 200, contentType: 'image/png', bodyBase64: PA_PNG_B64 };
    }
    if (method === 'GET' && pathname === '/api/auth/me') {
      return { status: 200, json: { user: { ...buildUser(role), avatarVersion: PA_VERSION } } };
    }
    if (method === 'GET' && pathname === '/api/users/' + USER_IDS.STAFF) {
      const base = fallback(method, pathname, searchParams, request);
      const json = base.json.user ? { ...base.json, user: { ...base.json.user, avatarVersion: PA_VERSION } }
        : { ...base.json, avatarVersion: PA_VERSION };
      return { ...base, json };
    }
    return extra ? extra(method, pathname, searchParams, request) : undefined;
  };
}
const PA_FILE = { name: 'portre.png', mimeType: 'image/png', buffer: Buffer.from(PA_PNG_B64, 'base64') };
ROWS.push(
  {
    rowBase: 'PA1',
    route: '/settings/profile',
    roleRows: [['PA1-A', 'ADMIN'], ['PA1-M', 'MANAGER'], ['PA1-S', 'STAFF']],
    readySelector: 'main.settings-workspace section.profile-photo-region button',
    high: true,
    states: [
      { state: 'no-photo', apiState: 'populated', runKeyboard: true },
      { state: 'photo-set', apiState: 'populated', runKeyboard: true,
        caseHandlerFactory: (role) => paWithPhoto(role) },
      { state: 'preview', apiState: 'populated',
        act: async (page) => {
          await page.locator('section.profile-photo-region input[type="file"]').setInputFiles(PA_FILE);
          await page.locator('section.profile-photo-region button:has-text("Fotoğrafı kaydet")').waitFor();
        } },
      { state: 'remove-confirm', apiState: 'populated',
        caseHandlerFactory: (role) => paWithPhoto(role),
        act: async (page) => {
          await page.locator('section.profile-photo-region button:has-text("Fotoğrafı kaldır")').click();
          await page.locator('.servora-ant-popconfirm:has-text("Profil fotoğrafı kaldırılsın mı?")').waitFor();
        } },
    ],
  },
  {
    // Photo-set first so the harness also captures 320 px and 200 % text.
    rowBase: 'PA3',
    route: '/settings/profile',
    roleRows: [['PA3-S', 'STAFF']],
    readySelector: 'main.settings-workspace section.profile-photo-region button',
    high: true,
    states: [
      { state: 'photo-set', apiState: 'populated', runKeyboard: true,
        caseHandlerFactory: (role) => paWithPhoto(role) },
    ],
  },
  {
    rowBase: 'PA2',
    route: '/users/' + USER_IDS.STAFF,
    roleRows: [['PA2-A', 'ADMIN']],
    readySelector: 'main.people-form section.user-avatar-section',
    high: true,
    states: [
      { state: 'no-photo', apiState: 'populated', runKeyboard: true },
      { state: 'photo-set', apiState: 'populated', runKeyboard: true,
        caseHandlerFactory: (role) => paWithPhoto(role) },
    ],
  },
);
function paMessaging(role) {
  const fallback = createApi({ role, state: 'populated' });
  return (method, pathname, searchParams, request) => {
    if (method === 'GET' && /^\\/api\\/users\\/[^/]+\\/avatar$/.test(pathname)) {
      return { status: 200, contentType: 'image/png', bodyBase64: PA_PNG_B64 };
    }
    if (method === 'GET' && pathname === '/api/messaging/conversations') {
      const base = fallback(method, pathname, searchParams, request);
      if (!base || !base.json) return base;
      // Every other conversation's participants get a photo so the list shows both states.
      const patch = (items) => items.map((conv, index) => ({
        ...conv,
        participants: (conv.participants || []).map((p) => ({ ...p, avatarVersion: index % 2 === 0 ? PA_VERSION : null })),
      }));
      const json = Array.isArray(base.json) ? patch(base.json)
        : Array.isArray(base.json.items) ? { ...base.json, items: patch(base.json.items) }
        : Array.isArray(base.json.conversations) ? { ...base.json, conversations: patch(base.json.conversations) }
        : base.json;
      return { ...base, json };
    }
    return undefined;
  };
}
ROWS.push({
  rowBase: 'PA4',
  route: '/messages',
  roleRows: [['PA4-M', 'MANAGER'], ['PA4-S', 'STAFF']],
  readySelector: 'main.messaging-workspace ul.conversation-list button.conversation-item',
  high: true,
  states: [
    { state: 'participant-photos', apiState: 'populated', runKeyboard: true,
      caseHandlerFactory: (role) => paMessaging(role) },
  ],
});
const allCases = ROWS.flatMap(expandRow);`,
    );
    return { ...module, source };
  },
});

await import('../../../web/scripts/ui-009-s3b-audit.mjs');
