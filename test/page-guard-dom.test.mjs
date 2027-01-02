// Behaviour guards in real Chromium: page-guard.js registered in the MAIN world by a stub worker
// (as the real one does), content.js relaying hits, and pages on site.test that try pop-unders,
// click traps, a tab-under and an unasked notification prompt. Legitimate windows (a sign-in
// button, a delegated share button, a target=_blank link) must still open.
//
// Skips (does not fail) when Chromium cannot load an extension.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let extDir;
let profileDir;
let context;
let sw;
let launchError;

const STUB_WORKER = `
self.cfg ??= { popups: true, notifications: true };
self.hits = [];
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'guard:hit') {
    self.hits.push({ kind: msg.kind, offenderHost: msg.offenderHost ?? null, frameId: sender.frameId });
    sendResponse(null);
    return;
  }
  if (msg.type !== 'cosmetic:get') {
    sendResponse(null);
    return;
  }
  sendResponse({
    allowlisted: false, hide: [], unhide: [], procedural: [],
    disableGeneric: false, disableSpecific: false, overlayGuard: false,
    pageGuards: { popups: self.cfg.popups, notifications: self.cfg.notifications },
  });
});
self.ready = (async () => {
  const id = 'quell-page-guard';
  const live = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (!live.length) {
    await chrome.scripting.registerContentScripts([{
      id, js: ['page-guard.js'], matches: ['<all_urls>'], runAt: 'document_start',
      allFrames: true, matchOriginAsFallback: true, world: 'MAIN', persistAcrossSessions: false,
    }]);
  }
  return true;
})();
`;

async function bundle(entry) {
  const out = await build({
    entryPoints: [join(ROOT, entry)],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome120',
    write: false,
    logLevel: 'silent',
    define: { __STAMPSTACK_DEV__: 'true' },
  });
  return out.outputFiles[0].text;
}

before(async () => {
  try {
    extDir = mkdtempSync(join(tmpdir(), 'ss-pg-ext-'));
    profileDir = mkdtempSync(join(tmpdir(), 'ss-pg-prof-'));
    writeFileSync(join(extDir, 'content.js'), await bundle('src/content/content.ts'));
    writeFileSync(join(extDir, 'page-guard.js'), await bundle('src/content/page-guard.ts'));
    writeFileSync(join(extDir, 'background.js'), STUB_WORKER);
    writeFileSync(
      join(extDir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'StampStack page guard test',
        version: '1.0',
        background: { service_worker: 'background.js' },
        permissions: ['storage', 'tabs', 'scripting'],
        host_permissions: ['<all_urls>'],
        content_scripts: [
          {
            matches: ['<all_urls>'],
            js: ['content.js'],
            run_at: 'document_start',
            all_frames: true,
            match_about_blank: true,
          },
        ],
      }),
    );
    const { chromium } = await import('playwright');
    context = await chromium.launchPersistentContext(profileDir, {
      channel: 'chromium',
      headless: true,
      viewport: { width: 800, height: 600 },
      args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
    });
    sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15000 }));
    await sw.evaluate(() => self.ready);
    await context.route(/^https:\/\/[a-z.]+\.test\//, (route) => {
      const u = new URL(route.request().url());
      const body = u.hostname === 'site.test' ? PAGES[u.pathname] : '<!doctype html><title>elsewhere</title>';
      if (body === undefined) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
    });
    await guardLive();
  } catch (e) {
    launchError = e;
    await context?.close().catch(() => {});
    context = undefined;
  }
});

after(async () => {
  await context?.close().catch(() => {});
  for (const d of [extDir, profileDir]) {
    try {
      if (d) rmSync(d, { recursive: true, force: true });
    } catch {
      /* Chrome may still hold the profile on Windows */
    }
  }
});

/**
 * registerContentScripts resolves before every renderer knows the script, so under a loaded
 * `npm test` the first page could load without page-guard.js and the first test saw a real ad
 * tab. Wait until a page actually gets the guard: without a gesture Chrome's own blocker returns
 * null from window.open, the guard returns its stand-in window.
 */
async function guardLive(ms = 15_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const before = new Set(context.pages());
    const page = await context.newPage();
    try {
      await page.goto('https://site.test/probe');
      if (await page.evaluate(() => window.open('https://ads.popnet.test/probe') !== null)) return;
    } finally {
      for (const p of context.pages()) if (!before.has(p)) await p.close().catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('page-guard.js never reached a page');
}

function skip(t) {
  if (context) return false;
  t.skip(`Chromium extension unavailable: ${launchError?.message ?? 'unknown'}`);
  return true;
}

const AD = 'https://ads.popnet.test/go';

const PAGES = {
  '/probe': '<!doctype html><title>probe</title>',
  // The classic: a catch-all on document opens an ad on any click, then sends the tab away.
  '/popunder': `<!doctype html><body style="margin:0">
    <p id="text" style="font-size:40px">Read the article</p>
    <script>
      document.addEventListener('click', () => {
        window.__ret = window.open('${AD}?p=1', '_blank');
        window.__closed = window.__ret ? window.__ret.closed : 'null';
      });
    </script></body>`,
  '/tabunder': `<!doctype html><body style="margin:0">
    <p id="text" style="font-size:40px">Watch now</p>
    <script>
      document.addEventListener('click', () => {
        window.open(location.href, '_blank');
        window.open('${AD}?p=2');
        location.href = '${AD}/landing';
      });
    </script></body>`,
  // An invisible full-page link to an ad over the page, and a button under it.
  '/linktrap': `<!doctype html><body style="margin:0">
    <button id="real" style="position:absolute;left:100px;top:100px;width:200px;height:60px"
      onclick="window.__realClicks = (window.__realClicks || 0) + 1">Play</button>
    <a id="trap" href="${AD}/trap" target="_blank"
      style="position:fixed;inset:0;opacity:0;z-index:2147483647;display:block"></a>
  </body>`,
  // A transparent layer plus a catch-all that opens the ad.
  '/layer': `<!doctype html><body style="margin:0">
    <p style="font-size:40px">Content</p>
    <div id="layer" style="position:fixed;inset:0;z-index:9999;background:transparent"></div>
    <script>document.addEventListener('mousedown', () => window.open('${AD}?p=3'));</script>
  </body>`,
  // Windows the user asked for.
  '/legit': `<!doctype html><body style="margin:0">
    <button id="login" style="position:absolute;left:20px;top:20px;width:200px;height:40px">Sign in with OAuth</button>
    <button class="share" style="position:absolute;left:20px;top:100px;width:200px;height:40px">Share</button>
    <a id="ext" href="https://partner.test/article" target="_blank"
      style="position:absolute;left:20px;top:180px;width:200px;height:40px;display:block">Partner article</a>
    <div id="root" style="min-height:100vh">
      <div class="pay" style="position:absolute;left:20px;top:260px;width:200px;height:40px;cursor:pointer">Pay with wallet</div>
    </div>
    <script>
      document.getElementById('login').addEventListener('click', () =>
        window.open('https://accounts.oauth.test/auth?client=1', 'login', 'width=500,height=600'));
      // Delegated on document, as jQuery sites do.
      document.addEventListener('click', (e) => {
        if (e.target.closest('.share')) window.open('https://social.test/share?u=1', 'share', 'width=500,height=400');
      });
      // React-style: one listener on the app's root container, a styled div as the button.
      document.getElementById('root').addEventListener('click', (e) => {
        if (e.target.closest('.pay')) window.open('https://pay.test/checkout');
      });
    </script></body>`,
  '/notify': `<!doctype html><body>
    <button id="ask" style="width:200px;height:40px">Turn on alerts</button>
    <script>
      Notification.requestPermission().then((p) => { window.__onLoad = p; });
      document.getElementById('ask').addEventListener('click', () => {
        window.__asked = true;
        Notification.requestPermission().then((p) => { window.__onClick = p; });
      });
    </script></body>`,
  '/async-link': `<!doctype html><body style="margin:0">
    <a id="asyncLink" href="https://site.test/fallback"
      style="position:absolute;left:20px;top:20px;width:200px;height:40px;display:block">Open async</a>
    <a id="asyncStop" href="https://site.test/fallback2"
      style="position:absolute;left:20px;top:80px;width:200px;height:40px;display:block">Open async stop</a>
    <script>
      document.getElementById('asyncLink').addEventListener('click', async (e) => {
        e.preventDefault();
        await new Promise((r) => setTimeout(r, 30));
        window.open('https://partner.test/async', '_blank');
      });
      document.getElementById('asyncStop').addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        await new Promise((r) => setTimeout(r, 30));
        window.open('https://partner.test/async-stop', '_blank');
      });
    </script></body>`,
  '/child-frame': `<!doctype html><body style="margin:0">
    <button id="childBtn" style="position:absolute;left:10px;top:10px;width:180px;height:40px">Open from child</button>
    <script>
      document.getElementById('childBtn').addEventListener('click', () => {
        window.open('https://partner.test/from-child', '_blank');
      });
    </script></body>`,
  '/same-origin-iframe': `<!doctype html><body style="margin:0">
    <p id="plain" style="margin:0;height:60px">Plain text in parent</p>
    <iframe id="child" src="https://site.test/child-frame"
      style="position:absolute;left:0;top:80px;width:300px;height:120px;border:0"></iframe>
    <script>
      // Touch contentWindow in parent (would previously double-wrap child.open with parent's lastClick!).
      document.getElementById('child').addEventListener('load', () => {
        window.__touched = !!document.getElementById('child').contentWindow;
      });
    </script></body>`,
};

async function setCfg(cfg) {
  await sw.evaluate((c) => {
    self.cfg = { popups: true, notifications: true, ...c };
    self.hits = [];
  }, cfg);
}

const hits = () => sw.evaluate(() => self.hits);

async function until(fn, ok, ms = 4000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (ok(last)) return last;
    await new Promise((r) => setTimeout(r, 50));
  }
  return last;
}

/** Load a page and count the windows it opens. */
async function open(path) {
  const page = await context.newPage();
  const opened = [];
  const onPage = (p) => {
    if (p !== page) opened.push(p);
  };
  context.on('page', onPage);
  await page.goto(`https://site.test${path}`);
  // Let cosmetic:get answer (the guards follow the worker's switches from then on).
  await page.waitForTimeout(300);
  return {
    page,
    opened,
    async close() {
      context.off('page', onPage);
      for (const p of opened) await p.close().catch(() => {});
      await page.close();
    },
  };
}

test('a catch-all pop-under is not opened and the page gets a window that looks open', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/popunder');
  try {
    await s.page.mouse.click(60, 30);
    await s.page.waitForTimeout(500);
    assert.equal(s.opened.length, 0, 'no ad tab');
    assert.equal(await s.page.evaluate(() => window.__closed), false, 'fake window, not null');
    const h = await until(hits, (x) => x.some((e) => e.kind === 'popup'));
    assert.ok(h.some((e) => e.kind === 'popup' && e.offenderHost === 'ads.popnet.test'), JSON.stringify(h));
  } finally {
    await s.close();
  }
});

test('with pop-up blocking switched off for the page, the same pop-under opens', async (t) => {
  if (skip(t)) return;
  await setCfg({ popups: false });
  const s = await open('/popunder');
  try {
    await s.page.mouse.click(60, 30);
    await until(async () => s.opened.length, (n) => n > 0, 3000);
    assert.equal(s.opened.length, 1);
  } finally {
    await s.close();
  }
});

test('the tab-under after a blocked pop-up is held; the same-site tab still opens', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/tabunder');
  try {
    await s.page.mouse.click(60, 30);
    await s.page.waitForTimeout(800);
    assert.equal(new URL(s.page.url()).hostname, 'site.test', `page stayed: ${s.page.url()}`);
    assert.equal(s.opened.length, 1, 'only the same-site copy opened');
    assert.equal(new URL(s.opened[0].url()).hostname, 'site.test');
  } finally {
    await s.close();
  }
});

test('an invisible full-page ad link is removed; the next click reaches the page', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/linktrap');
  try {
    await s.page.mouse.click(200, 130);
    await s.page.waitForTimeout(400);
    assert.equal(s.opened.length, 0, 'the trap link did not open');
    assert.equal(await s.page.evaluate(() => getComputedStyle(document.getElementById('trap')).display), 'none');
    assert.equal(await s.page.evaluate(() => window.__realClicks ?? 0), 0, 'first click swallowed');
    await s.page.mouse.click(200, 130);
    assert.equal(await s.page.evaluate(() => window.__realClicks ?? 0), 1, 'second click lands on the button');
    const h = await until(hits, (x) => x.some((e) => e.kind === 'clickjack'));
    assert.ok(h.some((e) => e.kind === 'clickjack' && e.offenderHost === 'ads.popnet.test'), JSON.stringify(h));
  } finally {
    await s.close();
  }
});

test('a transparent layer that opens an ad is blocked and taken away', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/layer');
  try {
    await s.page.mouse.click(300, 300);
    await s.page.waitForTimeout(400);
    assert.equal(s.opened.length, 0);
    assert.equal(await s.page.evaluate(() => getComputedStyle(document.getElementById('layer')).display), 'none');
    const h = await until(hits, (x) => x.some((e) => e.kind === 'clickjack'));
    assert.deepEqual([...new Set(h.map((e) => e.kind))].sort(), ['clickjack', 'popup']);
  } finally {
    await s.close();
  }
});

test('sign-in, delegated share, styled pay button and target=_blank links still open', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/legit');
  try {
    const clicks = [
      [120, 40, 'accounts.oauth.test'],
      [120, 120, 'social.test'],
      [120, 200, 'partner.test'],
      [120, 280, 'pay.test'],
    ];
    for (const [x, y, host] of clicks) {
      const before = s.opened.length;
      await s.page.mouse.click(x, y);
      const n = await until(async () => s.opened.length, (k) => k > before, 3000);
      assert.equal(n, before + 1, `${host} opened`);
      const popup = s.opened[s.opened.length - 1];
      await popup.waitForLoadState('domcontentloaded').catch(() => {});
      assert.equal(new URL(popup.url()).hostname, host);
    }
    assert.deepEqual(await hits(), [], 'nothing reported');
  } finally {
    await s.close();
  }
});

test('a notification prompt on load is answered "default" without asking; a click asks', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/notify');
  try {
    assert.equal(await until(() => s.page.evaluate(() => window.__onLoad), (v) => !!v), 'default');
    const h = await until(hits, (x) => x.some((e) => e.kind === 'notification'));
    assert.ok(h.some((e) => e.kind === 'notification'), JSON.stringify(h));
    await sw.evaluate(() => {
      self.hits = [];
    });
    await s.page.mouse.click(100, 25);
    // Headless Chromium answers the real prompt itself; what matters is that it was asked.
    await until(() => s.page.evaluate(() => window.__onClick), (v) => !!v);
    assert.ok(await s.page.evaluate(() => window.__asked));
    assert.deepEqual(
      (await hits()).filter((e) => e.kind === 'notification'),
      [],
      'the clicked request went through',
    );
  } finally {
    await s.close();
  }
});

test('a site the user already allowed notifications for is untouched', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  await context.grantPermissions(['notifications'], { origin: 'https://site.test' });
  const s = await open('/notify');
  try {
    assert.equal(await until(() => s.page.evaluate(() => window.__onLoad), (v) => !!v), 'granted');
    assert.deepEqual((await hits()).filter((e) => e.kind === 'notification'), []);
  } finally {
    await s.close();
    await context.clearPermissions();
  }
});

test('async window.open after e.preventDefault() on <a href> still opens (P1-9)', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/async-link');
  try {
    await s.page.mouse.click(100, 40);
    assert.equal(await until(async () => s.opened.length, (n) => n >= 1, 3000), 1, 'async link popup');
    await s.page.mouse.click(100, 100);
    assert.equal(await until(async () => s.opened.length, (n) => n >= 2, 3000), 2, 'async link with stopPropagation');
    assert.deepEqual(await hits(), [], 'neither async handled link should report a hit');
  } finally {
    await s.close();
  }
});

test('parent reading same-origin iframe.contentWindow does not double-wrap child open (P1-9)', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const s = await open('/same-origin-iframe');
  try {
    await until(() => s.page.evaluate(() => window.__touched === true), (v) => v, 3000);
    // Click plain text in parent so parent.lastClick is { kind: 'plain' }, then click the button inside the child iframe.
    await s.page.mouse.click(50, 20);
    await s.page.mouse.click(80, 110);
    assert.equal(
      await until(async () => s.opened.length, (n) => n >= 1, 3000),
      1,
      'child button popup must not be blocked by parent lastClick',
    );
    assert.deepEqual(await hits(), []);
  } finally {
    await s.close();
  }
});
