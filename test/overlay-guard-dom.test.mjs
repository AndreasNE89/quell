// Pop-up ad overlay guard in real Chromium: content.js as an extension, a stub worker answering
// cosmetic:get, a top page on site.test and the ad frame on another site (adnet.test). Proves
// the ad frame is blanked and its <iframe> (with the loader's wrapper and backdrop) hidden in
// the parent, a template injected straight into the page is hidden, and the look-alikes stay.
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
self.cfg ??= { allowlisted: false, guard: true };
self.hits = [];
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'guard:hit') {
    self.hits.push({ ...msg, frameId: sender.frameId, url: sender.url });
    sendResponse(null);
    return;
  }
  if (msg.type === 'overlay:frame') {
    if (!sender.frameId || !sender.tab?.id || self.cfg.allowlisted || !self.cfg.guard) {
      sendResponse({ ok: false });
      return;
    }
    chrome.tabs.sendMessage(sender.tab.id, { type: 'overlay:allow', nonce: msg.nonce })
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg.type !== 'cosmetic:get') {
    sendResponse(null);
    return;
  }
  const topHost = sender.tab?.url ? new URL(sender.tab.url).hostname : msg.hostname;
  sendResponse({
    allowlisted: self.cfg.allowlisted,
    hide: [],
    unhide: [],
    procedural: [],
    disableGeneric: false,
    disableSpecific: false,
    overlayGuard: self.cfg.guard,
    topHost,
  });
});
self.pageCollect = async () => {
  const [tab] = await chrome.tabs.query({ active: true });
  return chrome.tabs.sendMessage(tab.id, { type: 'page:collect' }, { frameId: 0 });
};
`;

before(async () => {
  try {
    extDir = mkdtempSync(join(tmpdir(), 'ss-ovl-ext-'));
    profileDir = mkdtempSync(join(tmpdir(), 'ss-ovl-prof-'));
    const out = await build({
      entryPoints: [join(ROOT, 'src/content/content.ts')],
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: 'chrome120',
      write: false,
      logLevel: 'silent',
      define: { __STAMPSTACK_DEV__: 'true' },
    });
    writeFileSync(join(extDir, 'content.js'), out.outputFiles[0].text);
    writeFileSync(join(extDir, 'background.js'), STUB_WORKER);
    writeFileSync(
      join(extDir, 'manifest.json'),
      JSON.stringify({
        manifest_version: 3,
        name: 'StampStack overlay guard test',
        version: '1.0',
        background: { service_worker: 'background.js' },
        permissions: ['storage', 'tabs'],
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
      args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
    });
    sw = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 15000 }));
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

function skip(t) {
  if (context) return false;
  t.skip(`Chromium extension unavailable: ${launchError?.message ?? 'unknown'}`);
  return true;
}

const PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** The fake-chat template (sanitized: local pixel, made-up beacon host). */
const AD_FRAME = `<!doctype html><html><head><style>
  body { margin: 0; font-family: sans-serif; }
  #container { padding: 40px; background: rgba(255,255,255,.6); cursor: pointer; min-height: 100vh; box-sizing: border-box; }
  .bg { position: fixed; inset: 0; filter: blur(8px); background: #ccc; }
  .card { position: relative; z-index: 2147483647; width: 250px; height: 360px; background: #fff; }
  .badge { position: absolute; top: 4px; left: 4px; font-size: 10px; padding: 1px 4px; background: #eee; }
  #closeBtn { position: absolute; top: 4px; right: 4px; z-index: 2147483647; font-size: 12px; }
</style></head><body>
  <div id="container">
    <div class="bg"></div>
    <div class="card">
      <div class="badge">Ad</div>
      <div id="closeBtn">Close Ad ×</div>
      <img src="${PIXEL}" width="200" height="150" alt="">
      <p>Erika is typing...</p>
      <p>I\`m alone today... Join me!</p>
      <button>OK</button>
    </div>
  </div>
  <img style="display:none" src="https://adnet.test/px.gif?${'cid=1234567890&'.repeat(20)}">
</body></html>`;

/** An Intercom-like launcher in its own third-party frame: max z, chat text, no Ad badge. */
const CHAT_FRAME = `<!doctype html><body style="margin:0">
  <div id="bubble" style="position:fixed;right:8px;bottom:8px;z-index:2147483647;width:240px;padding:8px;background:#fff">
    <div id="closeBtn">×</div>
    <p>Anna from Support</p><p>You have 1 new message</p>
  </div></body>`;

const TOP = `<!doctype html><body style="margin:0">
  <h1>Article</h1>
  <div id="backdrop" style="position:fixed;inset:0;z-index:2147483640;background:rgba(0,0,0,.4)"></div>
  <div id="wrap" style="position:fixed;top:20px;left:20px;z-index:2147483647">
    <iframe id="ad" src="https://adnet.test/ad" width="330" height="460"></iframe>
  </div>
  <iframe id="chat" src="https://chat.test/widget" width="260" height="160"></iframe>

  <div id="cookie" style="position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#fff">
    <p>We use cookies.</p>
    <label><input type="checkbox" id="analytics"> Analytics</label>
    <button>Accept all</button><button>Reject all</button><button>Close</button>
  </div>
  <div id="bubble" style="position:fixed;right:10px;bottom:80px;z-index:2147483647">
    <span id="closeBtn">×</span><span>1 new message</span>
  </div>
  <div id="modal" style="position:fixed;top:30%;left:30%;z-index:2147483647;background:#fff">
    <h2>Subscribe to our newsletter</h2>
    <button>Close</button>
  </div>
  <script>
    // The same template appended straight to the page, a moment after load.
    setTimeout(() => {
      const d = document.createElement('div');
      d.id = 'injected';
      d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;cursor:pointer';
      d.innerHTML = '<div style="position:relative;width:250px;height:360px;background:#fff">' +
        '<span style="position:absolute;top:2px;left:2px">Ad</span>' +
        '<div style="position:absolute;top:2px;right:2px;z-index:2147483647">Close Ad ×</div>' +
        '<p>Mia sent you a message</p><button>OK</button></div>';
      document.body.appendChild(d);
    }, 400);
  </script>
</body>`;

async function openSite() {
  const page = await context.newPage();
  await page.route(/^https:\/\/(site|adnet|chat)\.test\//, (route) => {
    const u = new URL(route.request().url());
    const body =
      u.hostname === 'site.test' && u.pathname === '/'
        ? TOP
        : u.hostname === 'adnet.test' && u.pathname === '/ad'
          ? AD_FRAME
          : u.hostname === 'chat.test'
            ? CHAT_FRAME
            : undefined;
    if (body === undefined) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
  });
  await page.goto('https://site.test/');
  return page;
}

const display = (frameOrPage, sel) =>
  frameOrPage.evaluate((s) => {
    const el = document.querySelector(s);
    return el ? getComputedStyle(el).display : 'missing';
  }, sel);

async function until(fn, expected, ms = 5000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (JSON.stringify(last) === JSON.stringify(expected)) return last;
    await new Promise((r) => setTimeout(r, 50));
  }
  return last;
}

async function setCfg(cfg) {
  await sw.evaluate((c) => {
    self.cfg = { allowlisted: false, guard: true, ...c };
  }, cfg);
}

test('a third-party fake-chat ad frame is hidden with its wrapper and backdrop; look-alikes stay', async (t) => {
  if (skip(t)) return;
  await setCfg({});
  const page = await openSite();
  try {
    assert.equal(await until(() => display(page, '#wrap'), 'none'), 'none', 'max-z wrapper of the ad frame');
    assert.equal(await display(page, '#backdrop'), 'none', 'empty backdrop next to it');
    const adFrame = await (await page.$('#ad')).contentFrame();
    assert.equal(await adFrame.evaluate(() => getComputedStyle(document.documentElement).display), 'none');
    assert.equal(await until(() => display(page, '#injected'), 'none'), 'none', 'injected template');

    // Settle, then the negatives: still on screen.
    await page.waitForTimeout(1200);
    for (const sel of ['#cookie', '#bubble', '#modal', '#chat', 'h1']) {
      assert.notEqual(await display(page, sel), 'none', sel);
    }
    const chat = await (await page.$('#chat')).contentFrame();
    assert.notEqual(await display(chat, '#bubble'), 'none', 'third-party chat widget frame');
    assert.notEqual(await chat.evaluate(() => getComputedStyle(document.documentElement).display), 'none');

    const report = await sw.evaluate(() => self.pageCollect());
    assert.ok(report.hiddenCount >= 2, `hidden slots counted: ${report.hiddenCount}`);

    // The ad frame names itself (self), from its own document: the worker checks that host
    // against the sender URL before learning it. The page's report of the same frame is not self.
    const hits = await sw.evaluate(() => self.hits);
    const own = hits.find((h) => h.self === true);
    assert.ok(own, JSON.stringify(hits));
    assert.equal(own.kind, 'overlay');
    assert.equal(own.offenderHost, 'adnet.test');
    assert.ok(own.frameId > 0 && new URL(own.url).hostname === 'adnet.test', JSON.stringify(own));
    assert.ok(
      hits.some((h) => !h.self && h.frameId === 0 && h.kind === 'overlay'),
      'the parent page reports the overlay too',
    );
  } finally {
    await page.close();
  }
});

test('the guard stays off on an allowlisted page and when switched off', async (t) => {
  if (skip(t)) return;
  for (const cfg of [{ allowlisted: true }, { guard: false }]) {
    await setCfg(cfg);
    const page = await openSite();
    try {
      await page.waitForTimeout(1500);
      assert.notEqual(await display(page, '#wrap'), 'none', JSON.stringify(cfg));
      assert.notEqual(await display(page, '#injected'), 'none', JSON.stringify(cfg));
      const adFrame = await (await page.$('#ad')).contentFrame();
      assert.notEqual(await adFrame.evaluate(() => getComputedStyle(document.documentElement).display), 'none');
    } finally {
      await page.close();
    }
  }
});

test('an untrusted iframe cannot forge overlay hits via postMessage (P1-3)', async (t) => {
  if (skip(t)) return;
  await sw.evaluate(() => {
    self.cfg = { allowlisted: false, guard: true };
    self.hits = [];
  });
  const page = await context.newPage();
  const FORGE_TOP = '<!doctype html><body><iframe id="evil" src="https://evil.test/forge" width="200" height="100"></iframe></body>';
  const FORGE_IFRAME = `<!doctype html><body><p>Forger</p><script>
    window.parent.postMessage({ tag: 'stampstack:overlay-ad', v: 1 }, '*');
    window.parent.postMessage({ tag: 'stampstack:overlay-ad', v: 1, nonce: 'a'.repeat(32) }, '*');
  </script></body>`;
  await page.route(/^https:\/\/(site|evil)\.test\//, (route) => {
    const u = new URL(route.request().url());
    const body = u.hostname === 'site.test' ? FORGE_TOP : FORGE_IFRAME;
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body });
  });
  try {
    await page.goto('https://site.test/');
    await page.waitForTimeout(800);
    assert.notEqual(await display(page, '#evil'), 'none', 'forged postMessage must not hide the iframe');
    const hits = await sw.evaluate(() => self.hits);
    assert.deepEqual(hits, [], 'forged postMessage must never emit guard:hit');
  } finally {
    await page.close();
  }
});
