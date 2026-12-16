/**
 * PEOPLE-001 (PR #643 review P2-2 + "real browser → API"): end-to-end
 * acceptance with the real Fastify server, PostgreSQL, the built web app and
 * real Chromium/WebKit. No API mocks.
 *
 *   cd server && npm run build
 *   cd web && npm run build && node scripts/people-avatar-browser-api-acceptance.mjs
 *
 * Needs TEST_DATABASE_URL (env or server/.env): the script migrates its own
 * schema `people_avatar_e2e_<random>` there and drops it at the end.
 *
 * Two same-host origins front the one server:
 * - current: the web app + /api pass-through (the shipped Cache-Control).
 * - legacy-control: identical, except avatar GETs carrying `?v=` get the
 *   previous `private, max-age=31536000, immutable` header. It shows what the
 *   old policy did in the same browser, so the cache rows are not vacuous.
 *
 * Results: docs/evidence/people-001-avatar/browser-api/results.json.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium, webkit } from 'playwright';

const webDirectory = fileURLToPath(new URL('../', import.meta.url));
const serverDirectory = fileURLToPath(new URL('../../server/', import.meta.url));
const fixtureDirectory = `${serverDirectory}tests/fixtures/avatar/browser/`;
const evidenceDirectory = fileURLToPath(new URL('../../docs/evidence/people-001-avatar/browser-api/', import.meta.url));
const serverRequire = createRequire(`${serverDirectory}package.json`);
const { Client } = serverRequire('pg');

mkdirSync(evidenceDirectory, { recursive: true });

function testDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const envFile = `${serverDirectory}.env`;
  if (existsSync(envFile)) {
    const line = readFileSync(envFile, 'utf8').split('\n').find((entry) => entry.startsWith('TEST_DATABASE_URL='));
    if (line) return line.slice('TEST_DATABASE_URL='.length).trim();
  }
  throw new Error('TEST_DATABASE_URL is required (env or server/.env)');
}

const baseUrl = testDatabaseUrl();
const schema = `people_avatar_e2e_${randomBytes(6).toString('hex')}`;
const databaseUrl = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}options=${encodeURIComponent(`-c search_path=${schema},public`)}`;
const results = [];
const children = [];
const proxies = [];

function sanitize(value) {
  return String(value).replaceAll(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://***@').slice(0, 1_500);
}

function record(id, passed, observed) {
  results.push({ id, status: passed ? 'PASS' : 'FAIL', observed: sanitize(typeof observed === 'string' ? observed : JSON.stringify(observed)) });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${id} ${sanitize(JSON.stringify(observed))}`);
  if (!passed) throw new Error(`${id} failed`);
}

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

async function run(command, args, options) {
  const child = spawn(command, args, { stdio: 'inherit', ...options });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error(`${command} ${args.join(' ')} exited with ${code}`);
}

async function waitFor(url, timeout = 30_000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    try { if ((await fetch(url)).ok) return; } catch { /* starting */ }
    await delay(200);
  }
  throw new Error(`${url} did not start`);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

/** Static web/dist + /api proxy. `legacy` rewrites versioned avatar GETs to the old immutable header. */
async function startOrigin(apiPort, legacy) {
  const seen = [];
  const uploads = [];
  const distDirectory = `${webDirectory}dist`;
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://local');
    if (url.pathname.startsWith('/api/')) {
      seen.push(`${request.method} ${url.pathname}${url.search}`);
      const upstream = httpRequest({ host: '127.0.0.1', port: apiPort, path: request.url, method: request.method, headers: request.headers }, (reply) => {
        const headers = { ...reply.headers };
        if (legacy && request.method === 'GET' && /\/api\/users\/[^/]+\/avatar$/.test(url.pathname) && url.searchParams.has('v') && reply.statusCode === 200) {
          headers['cache-control'] = 'private, max-age=31536000, immutable';
        }
        response.writeHead(reply.statusCode, headers);
        reply.pipe(response);
      });
      if (request.method === 'PUT' && /\/api\/users\/[^/]+\/avatar$/.test(url.pathname)) {
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => uploads.push({ contentType: request.headers['content-type'], body: Buffer.concat(chunks) }));
      }
      request.pipe(upstream);
      return;
    }
    let file = normalize(join(distDirectory, decodeURIComponent(url.pathname)));
    if (!file.startsWith(distDirectory) || !existsSync(file) || statSync(file).isDirectory()) file = join(distDirectory, 'index.html');
    response.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(response);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  proxies.push(server);
  return { origin: `http://127.0.0.1:${server.address().port}`, seen, uploads };
}

async function seed() {
  const client = new Client({ connectionString: baseUrl });
  await client.connect();
  await client.query(`CREATE SCHEMA ${schema}`);
  await client.end();
  await run('node', ['dist/db/migrate.js', '--fresh-install'], { cwd: serverDirectory, env: { ...process.env, DATABASE_URL: databaseUrl, OVERVIEW_DASHBOARD_ENABLED: 'true', MESSAGING_ENABLED: 'true' } });

  const { hashPassword } = await import(pathToFileURL(`${serverDirectory}dist/modules/auth/crypto.js`).href);
  const password = `Avatar-E2E-${randomBytes(12).toString('base64url')}!`;
  const hash = await hashPassword(password);
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  const users = {};
  try {
    const orgA = (await db.query(`INSERT INTO organizations (name) VALUES ('Avatar E2E Klinik A') RETURNING id`)).rows[0].id;
    const orgB = (await db.query(`INSERT INTO organizations (name) VALUES ('Avatar E2E Klinik B') RETURNING id`)).rows[0].id;
    for (const [key, organizationId, role, name] of [
      ['admin', orgA, 'ADMIN', 'Elif Admin'],
      ['uploader', orgA, 'STAFF', 'Ayşe Yılmaz'],
      ['safari', orgA, 'STAFF', 'Deniz Kaya'],
      ['viewer', orgA, 'STAFF', 'Mehmet Demir'],
      ['other', orgB, 'STAFF', 'Zeynep Arslan'],
    ]) {
      const id = (await db.query(
        `INSERT INTO users (organization_id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [organizationId, name, `${key}@avatar-e2e.test`, hash, role],
      )).rows[0].id;
      if (role === 'STAFF') {
        await db.query(`INSERT INTO staff_profiles (organization_id, user_id, title) VALUES ($1, $2, 'Saha uzmanı')`, [organizationId, id]);
      }
      users[key] = { id, email: `${key}@avatar-e2e.test`, password };
    }
    users.jobId = (await db.query(
      `INSERT INTO job_cards
        (organization_id, type, status, title, assigned_to, created_by, scheduled_at, scheduled_ends_at)
       VALUES ($1, 'GENERAL_TASK', 'NEW', 'Planlı ziyaret', $2, $2,
         NOW() + interval '1 hour', NOW() + interval '2 hours') RETURNING id`,
      [orgA, users.safari.id],
    )).rows[0].id;
  } finally {
    await db.end();
  }
  return users;
}

async function login(page, origin, user) {
  await page.goto(`${origin}/login`);
  await page.getByLabel('E-posta').fill(user.email);
  await page.getByLabel('Parola', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
  await page.locator('.authenticated-shell').waitFor();
}

async function logout(page) {
  await page.locator('.shell-user-menu-trigger').click();
  await page.getByRole('group', { name: 'Hesap menüsü' }).getByRole('button', { name: 'Oturumu kapat' }).click();
  await page.getByRole('button', { name: 'Giriş yap', exact: true }).waitFor();
}

/** Browser fetch with the default HTTP cache mode: what an <img> reuse would see. */
async function browserGet(page, url) {
  return page.evaluate(async (target) => {
    const response = await fetch(target, { credentials: 'include' });
    const bytes = response.ok ? (await response.arrayBuffer()).byteLength : 0;
    return { status: response.status, bytes, cacheControl: response.headers.get('cache-control') };
  }, url);
}

async function api(page, method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const response = await fetch(path, {
      method, credentials: 'include',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* empty */ }
    return { status: response.status, json };
  }, { method, path, body });
}

function jpegMarkers(bytes) {
  const markers = [];
  for (let offset = 2; offset < bytes.length - 1;) {
    const marker = bytes[offset + 1];
    markers.push(marker);
    if (marker === 0xd9 || marker === 0xda) break;
    offset += 2 + bytes.readUInt16BE(offset + 2);
  }
  return markers;
}

function webpChunks(bytes) {
  const chunks = [];
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(offset + 4);
    chunks.push(bytes.toString('latin1', offset, offset + 4));
    offset += 8 + size + (size & 1);
  }
  return chunks;
}

/** Real UI upload: Ayarlar → Profil, choose the file, save; returns the PUT body facts and the shell image. */
async function uploadThroughUi(page, origin, sourceFile, label, route = '/settings/profile') {
  await page.goto(origin.origin + route);
  if (route.startsWith('/staff/')) await page.locator('.user-avatar-section summary').click();
  if (route.startsWith('/users/')) await page.locator('.profile-photo-notice').waitFor();
  const uploadCount = origin.uploads.length;
  await page.getByLabel('Profil fotoğrafı dosyası seç').setInputFiles(sourceFile);
  await page.getByRole('button', { name: 'Fotoğrafı kaydet' }).waitFor();
  const zoom = page.getByRole('slider', { name: 'Yakınlaştırma' });
  const preview = page.locator('.avatar-crop-preview');
  const digest = () => preview.evaluate(async (image) => {
    await image.decode();
    const bytes = await (await fetch(image.src)).arrayBuffer();
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
  });
  const initial = await digest();
  const reset = page.getByRole('button', { name: 'Kadrajı sıfırla' });
  await zoom.press('ArrowRight');
  await zoom.press('ArrowLeft');
  if (!(await reset.isDisabled())) throw new Error('Manual return to center did not disable reset');
  await zoom.press('End');
  await reset.click();
  if (await zoom.inputValue() !== '100') throw new Error('Zoom did not reset');
  await zoom.press('PageUp');
  await page.getByRole('slider', { name: 'Yatay konum' }).press('End');
  await page.getByRole('slider', { name: 'Dikey konum' }).press('Home');
  await page.locator('.avatar-crop-preview[aria-busy="false"]').waitFor();
  const adjusted = await digest();
  if (initial === adjusted) throw new Error('Keyboard crop did not change the image');
  if (label) {
    const panel = page.locator('.profile-photo-preview-block');
    await panel.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    await panel.screenshot({ path: `${evidenceDirectory}${label}-crop.png` });
  }
  const [putRequest] = await Promise.all([
    page.waitForRequest((request) => request.method() === 'PUT' && /\/api\/users\/[^/]+\/avatar$/.test(new URL(request.url()).pathname)),
    page.getByRole('button', { name: 'Fotoğrafı kaydet' }).click(),
  ]);
  const putResponse = await putRequest.response();
  // Playwright does not expose Blob request bodies, so the origin proxy keeps
  // the exact bytes the browser sent.
  const { body, contentType } = origin.uploads[uploadCount];
  if (createHash('sha256').update(body).digest('hex') !== adjusted) {
    throw new Error('Upload did not match the selected preview');
  }
  const segments = contentType === 'image/jpeg' ? jpegMarkers(body).map((marker) => marker.toString(16)) : webpChunks(body);
  const version = (await putResponse?.json())?.avatarVersion;
  const path = new URL(putRequest.url()).pathname;
  const shellImage = page.locator(`img[src="${path}?v=${version}"]`).first();
  await shellImage.waitFor();
  await page.waitForFunction((element) => element.complete && element.naturalWidth > 0, await shellImage.elementHandle());
  const natural = await shellImage.evaluate((element) => ({ width: element.naturalWidth, height: element.naturalHeight, src: element.getAttribute('src') }));
  if (label) await page.screenshot({ path: `${evidenceDirectory}${label}.png` });
  return { status: putResponse?.status(), contentType, bytes: body.length, segments, version, path, natural };
}

async function main() {
  console.log(`schema ${schema}`);
  const users = await seed();
  const apiPort = await freePort();
  const current = await startOrigin(apiPort, false);
  const legacy = await startOrigin(apiPort, true);
  const serverProcess = spawn('node', ['dist/index.js'], {
    cwd: serverDirectory,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(apiPort),
      CORS_ORIGIN: current.origin, DATABASE_URL: databaseUrl, HEALTH_SCHEMA_VERSION: '', LOG_LEVEL: 'warn',
      MESSAGING_ENABLED: 'true', CALENDAR_ENABLED: 'true', WEB_PUSH_ENABLED: 'false', ACTION_SCOPED_GEOLOCATION_ENABLED: 'false',
      LATENESS_ALERTS_ENABLED: 'true', JOB_ASSIGNMENT_WINDOW_ENABLED: 'true',
      LOGIN_RATE_LIMIT_MAX: '100',
    },
  });
  children.push(serverProcess);
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));
  await waitFor(`http://127.0.0.1:${apiPort}/api/health`);

  const chromiumBrowser = await chromium.launch();
  const webkitBrowser = await webkit.launch();
  const versions = { chromium: chromiumBrowser.version(), webkit: webkitBrowser.version() };

  // BA1 Chromium: real UI upload of a camera-style JPEG that carries ICC.
  const uploaderContext = await chromiumBrowser.newContext({ viewport: { width: 1440, height: 900 } });
  const uploaderPage = await uploaderContext.newPage();
  await login(uploaderPage, current.origin, users.uploader);
  const chromiumUpload = await uploadThroughUi(uploaderPage, current, `${fixtureDirectory}chromium-jpeg.jpg`, 'ba1-chromium-profile-1440');
  record('BA1 Chromium UI upload → PUT 200, WebP without ICCP/EXIF/XMP, shell image decodes 256×256', chromiumUpload.status === 200
    && chromiumUpload.contentType === 'image/webp'
    && chromiumUpload.segments.includes('VP8 ') && !chromiumUpload.segments.some((chunk) => ['ICCP', 'EXIF', 'XMP '].includes(chunk))
    && chromiumUpload.natural.width === 256 && chromiumUpload.natural.height === 256, chromiumUpload);
  const avatarPath = `/api/users/${users.uploader.id}/avatar?v=${chromiumUpload.version}`;

  // BA2 WebKit: use the native canvas encoder and check the actual output format.
  const safariContext = await webkitBrowser.newContext({ viewport: { width: 390, height: 844 } });
  const safariPage = await safariContext.newPage();
  await login(safariPage, current.origin, users.safari);
  const webkitUpload = await uploadThroughUi(safariPage, current, `${fixtureDirectory}webkit-jpeg.jpg`, 'ba2-webkit-profile-390');
  const cleanEncoding = webkitUpload.contentType === 'image/webp'
    ? webkitUpload.segments.includes('VP8 ') && !webkitUpload.segments.some((chunk) => ['ICCP', 'EXIF', 'XMP '].includes(chunk))
    : webkitUpload.contentType === 'image/jpeg' && webkitUpload.segments.includes('da')
      && webkitUpload.segments.every((marker) => ['e0', 'db', 'c0', 'c4', 'dd', 'da'].includes(marker));
  record('BA2 WebKit keyboard crop → PUT 200, clean WebP or JPEG, image decodes 256×256',
    webkitUpload.status === 200 && cleanEncoding && webkitUpload.natural.width === 256
    && webkitUpload.natural.height === 256, webkitUpload);

  // BA3 read by a colleague, then revalidation instead of a cached copy.
  const viewerContext = await chromiumBrowser.newContext();
  const viewerPage = await viewerContext.newPage();
  await login(viewerPage, current.origin, users.viewer);
  const before = current.seen.length;
  const firstRead = await browserGet(viewerPage, avatarPath);
  const secondRead = await browserGet(viewerPage, avatarPath);
  const reachedServer = current.seen.slice(before).filter((line) => line.startsWith(`GET ${avatarPath.split('?')[0]}`)).length;
  record('BA3 same-organization read → 200 private, no-cache; a repeat read still goes to the server (revalidated)',
    firstRead.status === 200 && secondRead.status === 200 && firstRead.cacheControl === 'private, no-cache' && reachedServer === 2,
    { firstRead, secondRead, reachedServer });

  // Cache scenarios, current policy versus the legacy-control origin in the same browser.
  async function scenario(origin, label) {
    const out = {};
    const context = await chromiumBrowser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    // Logout: the uploader warms its cache, signs out, asks for the old URL again.
    await login(page, origin.origin, users.uploader);
    out.loggedIn = await browserGet(page, avatarPath);
    await logout(page);
    out.afterLogout = await browserGet(page, avatarPath);
    // Account / organization switch on the same device.
    await login(page, origin.origin, users.other);
    out.otherOrganization = await browserGet(page, avatarPath);
    await logout(page);
    // ADMIN removal while a colleague holds a cached copy.
    await login(page, origin.origin, users.viewer);
    out.viewerWarm = await browserGet(page, avatarPath);
    await api(adminPage, 'DELETE', `/api/users/${users.uploader.id}/avatar`);
    out.afterAdminRemoval = await browserGet(page, avatarPath);
    await context.close();
    console.log(label, JSON.stringify(out));
    return out;
  }

  const adminContext = await chromiumBrowser.newContext();
  const adminPage = await adminContext.newPage();
  await login(adminPage, current.origin, users.admin);

  const reupload = async () => {
    const result = await uploadThroughUi(uploaderPage, current, `${fixtureDirectory}chromium-jpeg.jpg`, null);
    if (`/api/users/${users.uploader.id}/avatar?v=${result.version}` !== avatarPath) throw new Error('re-upload changed the version');
  };

  const legacyRun = await scenario(legacy, 'legacy-control');
  record('BA4 control: the previous immutable policy serves the cached photo after logout, to another organization and after ADMIN removal',
    legacyRun.afterLogout.status === 200 && legacyRun.otherOrganization.status === 200 && legacyRun.afterAdminRemoval.status === 200, legacyRun);

  await reupload();
  const currentRun = await scenario(current, 'current');
  record('BA5 current policy: logout → 401, other organization → 404, after ADMIN removal → 404',
    currentRun.loggedIn.status === 200 && currentRun.afterLogout.status === 401
    && currentRun.otherOrganization.status === 404 && currentRun.viewerWarm.status === 200
    && currentRun.afterAdminRemoval.status === 404, currentRun);

  // BA6 offboarding: the photo disappears for a colleague with a warm cache; the uploader's session ends.
  await reupload();
  const warm = await browserGet(viewerPage, avatarPath);
  const preview = await api(adminPage, 'POST', `/api/users/${users.uploader.id}/offboarding/preview`, {});
  const execute = await api(adminPage, 'POST', `/api/users/${users.uploader.id}/offboarding/execute`, {
    clientActionId: randomUUID(), planHash: preview.json?.planHash, reasonCode: 'ACCESS_ENDED',
    jobDecisions: [], calendarDecisions: [], followUpDecisions: [], customerDecisions: [], reminderDecisions: [],
  });
  const afterOffboarding = await browserGet(viewerPage, avatarPath);
  const uploaderSession = await api(uploaderPage, 'GET', '/api/auth/me');
  const uploaderPut = await uploaderPage.evaluate(async (path) => (await fetch(path, {
    method: 'PUT', credentials: 'include', headers: { 'content-type': 'image/webp' }, body: new Uint8Array([1, 2, 3]),
  })).status, avatarPath.split('?')[0]);
  record('BA6 offboarding → colleague gets 404 for the warm URL; uploader session 401; a stale PUT cannot recreate the photo',
    warm.status === 200 && preview.status === 200 && execute.status === 200 && execute.json?.status === 'OFFBOARDED'
    && afterOffboarding.status === 404 && uploaderSession.status === 401 && uploaderPut === 401,
    { warm, preview: preview.status, execute: { status: execute.status, body: execute.json?.status ?? execute.json }, afterOffboarding, uploaderSession: uploaderSession.status, uploaderPut });

  async function verifySurfaces(removed) {
    const expected = `/api/users/${users.safari.id}/avatar?v=${webkitUpload.version}`;
    await safariPage.goto(current.origin + '/overview');
    const greeting = safariPage.locator('.inline-avatar').first();
    if (removed) {
      await greeting.getByText('DK', { exact: true }).waitFor();
    } else {
      await greeting.locator(`img[src="${expected}"]`).evaluate((image) => image.decode());
    }
    for (const route of ['/overview', '/jobs', `/jobs/${users.jobId}`, '/reports/staff']) {
      await adminPage.goto(current.origin + route);
      const avatar = adminPage.locator('.inline-avatar:visible').first();
      await avatar.waitFor({ timeout: 10000 });
      if (removed) {
        await adminPage.locator('.inline-avatar:visible').getByText('DK', { exact: true }).first().waitFor();
        if (await adminPage.locator('.inline-avatar img').count()) throw new Error('Stale photo on ' + route);
      } else {
        const image = adminPage.locator(`.inline-avatar img[src="${expected}"]:visible`).first();
        await image.waitFor({ timeout: 10000 });
        await image.evaluate((node) => node.decode());
      }
    }
  }
  await verifySurfaces(false);

  // BA7 removal through the real UI (own photo) in WebKit.
  await safariPage.goto(`${current.origin}/settings/profile`);
  await safariPage.getByRole('button', { name: 'Fotoğrafı kaldır' }).click();
  const [deleteResponse] = await Promise.all([
    safariPage.waitForResponse((response) => response.request().method() === 'DELETE' && /\/avatar$/.test(new URL(response.url()).pathname)),
    safariPage.locator('.servora-ant-popconfirm').getByRole('button', { name: 'Fotoğrafı kaldır' }).click(),
  ]);
  await safariPage.getByRole('button', { name: 'Fotoğraf yükle' }).waitFor();
  const safariAfter = await browserGet(safariPage, `/api/users/${users.safari.id}/avatar?v=${webkitUpload.version}`);
  await safariPage.screenshot({ path: `${evidenceDirectory}ba7-webkit-removed-390.png` });
  record('BA7 WebKit UI removal → DELETE 204, upload button returns, old URL 404', deleteResponse.status() === 204 && safariAfter.status === 404,
    { delete: deleteResponse.status(), after: safariAfter });

  await verifySurfaces(true);
  record('BA8 Overview, job list, job detail and staff performance show the photo then initials', true, { surfaces: 4 });
  const target = users.safari.id;
  const firstAdminPhoto = await uploadThroughUi(adminPage, current, `${fixtureDirectory}chromium-jpeg.jpg`,
    'ba9-admin-user', '/users/' + target);
  const mobileAdmin = await webkitBrowser.newPage({ viewport: { width: 390, height: 844 } });
  await login(mobileAdmin, current.origin, users.admin);
  const replaced = await uploadThroughUi(mobileAdmin, current, `${fixtureDirectory}webkit-jpeg.jpg`,
    'ba9-admin-staff', '/staff/' + target);
  const own = await api(adminPage, 'GET', '/api/auth/me');
  record('BA9 ADMIN sets another user photo in Chromium and replaces it on the WebKit staff page',
    firstAdminPhoto.status === 200 && replaced.status === 200 && firstAdminPhoto.version !== replaced.version
    && [firstAdminPhoto, replaced].every((item) => item.path === `/api/users/${target}/avatar`
      && item.natural.width === 256 && item.natural.height === 256)
    && own.status === 200 && own.json.user.id === users.admin.id && own.json.user.avatarVersion === null,
    { first: firstAdminPhoto.status, replacement: replaced.status });
  await adminPage.goto(current.origin + '/users/' + target);
  await adminPage.getByLabel('Profil fotoğrafı dosyası seç').setInputFiles(fixtureDirectory + 'chromium-jpeg.jpg');
  await adminPage.getByRole('slider', { name: 'Yakınlaştırma' }).press('End');
  await adminPage.getByRole('button', { name: 'Personel profilini aç' }).click();
  await adminPage.getByRole('button', { name: 'Düzenlemeye devam et' }).click();
  const zoom = await adminPage.getByRole('slider', { name: 'Yakınlaştırma' }).inputValue();
  record('BA10 Cancel navigation keeps the selected crop', zoom === '300', { zoom });
  await adminPage.locator('.profile-photo-actions').getByText('Vazgeç').click();

  const self = await uploadThroughUi(adminPage, current, fixtureDirectory + 'chromium-jpeg.jpg',
    null, '/users/' + users.admin.id);
  const menu = adminPage.locator('.shell-user-menu-trigger img');
  await menu.waitFor();
  const src = await menu.getAttribute('src');
  await adminPage.getByRole('button', { name: 'Fotoğrafı kaldır' }).click();
  await adminPage.locator('.servora-ant-popconfirm').getByRole('button', { name: 'Fotoğrafı kaldır' }).click();
  await adminPage.getByRole('button', { name: 'Fotoğraf yükle' }).waitFor();
  await menu.waitFor({ state: 'detached' });
  const old = await browserGet(adminPage, self.natural.src);
  record('BA11 ADMIN self upload and removal refresh the shell without reload',
    src === self.natural.src && old.status === 404, { oldStatus: old.status });

  await chromiumBrowser.close();
  await webkitBrowser.close();
  return versions;
}

let versions = null;
let failure = null;
try {
  versions = await main();
} catch (error) {
  failure = error;
  console.error(error);
} finally {
  for (const child of children) child.kill('SIGTERM');
  for (const proxy of proxies) proxy.close();
  const client = new Client({ connectionString: baseUrl });
  await client.connect();
  await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await client.end();
  writeFileSync(`${evidenceDirectory}results.json`, `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    gitHead: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: webDirectory }).toString().trim(),
    gitDirty: execFileSync('git', ['status', '--porcelain', '--', ':(top,exclude)docs/evidence/people-001-avatar'], { cwd: webDirectory }).toString().trim() !== '',
    browsers: versions, schemaDropped: true,
    status: failure ? 'FAIL' : 'PASS', failure: failure ? sanitize(failure.message) : null, results,
  }, null, 2)}\n`);
}
if (failure) process.exit(1);
