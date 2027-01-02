// Free YouTube Calm-Mode toggles (`ytCalm`: hideEndCards, hideFeedClutter):
// settings defaults/round-trip, service-worker persistence without clobbering Block Shorts,
// live Playwright DOM CSS + dataset toggling (incl. storage.onChanged), and Options-only UI.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootServiceWorker } from './helpers/sw-harness.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

let settingsMod;
let importMod;
let ytBundle = '';
let optionsBundle = '';
let browser;
let launchError;

async function loadEsm(contents) {
  const out = await build({
    stdin: { contents, resolveDir: ROOT, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
}

before(async () => {
  settingsMod = await loadEsm(`
    export {
      defaultSettings,
      mergeSettings,
      portableSettings,
      buildSettingsExportDocument,
      applyImportedSettings,
      PORTABLE_SETTING_KEYS,
    } from './src/background/settings.ts';
  `);
  importMod = await loadEsm(`
    export { sanitizeImportedSettings } from './src/background/settings-import.ts';
  `);

  const ytOut = await build({
    stdin: {
      contents: `import * as yt from './src/content/youtube-ui.ts'; window.__yt = yt;`,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome120',
    write: false,
    logLevel: 'silent',
  });
  ytBundle = ytOut.outputFiles[0].text;

  const optOut = await build({
    entryPoints: [join(ROOT, 'src', 'options', 'options.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'chrome120',
    write: false,
    logLevel: 'silent',
    define: { __STAMPSTACK_DEV__: 'true' },
  });
  optionsBundle = optOut.outputFiles[0].text;

  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true });
  } catch (e) {
    launchError = e;
  }
});

after(async () => {
  await browser?.close();
});

test('ytCalm defaults to both false and round-trips through backup export/import cleanly', () => {
  const def = settingsMod.defaultSettings();
  assert.deepEqual(def.ytCalm, { hideEndCards: false, hideFeedClutter: false });
  assert.equal(def.youtubeBlockShorts, false);
  assert.ok(settingsMod.PORTABLE_SETTING_KEYS.includes('ytCalm'));

  const custom = {
    ...def,
    youtubeBlockShorts: true,
    ytCalm: { hideEndCards: true, hideFeedClutter: false },
  };
  const doc = settingsMod.buildSettingsExportDocument(custom);
  assert.deepEqual(doc.settings.ytCalm, { hideEndCards: true, hideFeedClutter: false });

  const sanitized = importMod.sanitizeImportedSettings(doc.settings);
  assert.deepEqual(sanitized.ignored, []);
  assert.deepEqual(sanitized.settings.ytCalm, { hideEndCards: true, hideFeedClutter: false });

  const restored = settingsMod.applyImportedSettings(def, sanitized.settings);
  assert.deepEqual(restored.ytCalm, { hideEndCards: true, hideFeedClutter: false });
  assert.equal(restored.youtubeBlockShorts, true);

  // Older exports omitting ytCalm keep current choice.
  const kept = settingsMod.applyImportedSettings(custom, { paused: false });
  assert.deepEqual(kept.ytCalm, { hideEndCards: true, hideFeedClutter: false });

  // Malformed ytCalm is ignored on import instead of wiping settings.
  const bad = importMod.sanitizeImportedSettings({ ytCalm: { hideEndCards: 'yes', hideFeedClutter: false } });
  assert.deepEqual(bad.ignored, ['ytCalm']);
  assert.equal('ytCalm' in bad.settings, false);
});

test('service worker persists options:setYtCalm, broadcasts youtube:refresh to all web tabs, and does not clobber Shorts', async () => {
  const sw = await bootServiceWorker({
    host: 'www.youtube.com',
    tabs: [
      { id: 1, url: 'https://www.youtube.com/watch?v=test', active: true },
      { id: 2, url: 'https://news.example/article-with-embed' },
    ],
  });
  await sw.settle();

  const beforePopup = await sw.send({ type: 'popup:get' });
  assert.deepEqual(beforePopup.ytCalm, { hideEndCards: false, hideFeedClutter: false });
  assert.equal(beforePopup.youtubeBlockShorts, false);

  const beforeMsgs = sw.tabMessages().length;
  const afterCalm = await sw.send({
    type: 'options:setYtCalm',
    ytCalm: { hideEndCards: true, hideFeedClutter: true },
  });
  await sw.settle();
  assert.deepEqual(afterCalm.ytCalm, { hideEndCards: true, hideFeedClutter: true });
  assert.equal(afterCalm.youtubeBlockShorts, false);
  const refreshedTabs = sw
    .tabMessages()
    .slice(beforeMsgs)
    .filter((m) => m.msg.type === 'youtube:refresh')
    .map((m) => m.tabId)
    .sort();
  assert.deepEqual(refreshedTabs, [1, 2], 'youtube:refresh must reach non-YouTube tabs so /embed/ iframes update');

  const ytOpts = await sw.send(
    { type: 'youtube:getOptions', hostname: 'www.youtube.com', topHost: 'www.youtube.com' },
    { tab: { id: 1, url: 'https://www.youtube.com/watch?v=test' }, url: 'https://www.youtube.com/watch?v=test' },
  );
  assert.deepEqual(ytOpts.ytCalm, { hideEndCards: true, hideFeedClutter: true });

  // Popup changing Shorts/Sponsored must keep ytCalm intact.
  const afterPopupYt = await sw.send({
    type: 'popup:setYoutubeOptions',
    youtubeBlockSponsored: true,
    youtubeBlockShorts: true,
    youtubeSponsorBlock: true,
  });
  assert.equal(afterPopupYt.youtubeBlockShorts, true);
  assert.deepEqual(afterPopupYt.ytCalm, { hideEndCards: true, hideFeedClutter: true });
});

const YT_FIXTURE = `<!doctype html><html><body>
  <header id="masthead"><input id="search" value="query" /></header>
  <main id="player">
    <div class="ytp-chrome-bottom"><div class="ytp-chrome-controls">Play</div></div>
    <div class="ytp-caption-window-container">Captions</div>
    <div class="ytp-ce-element" id="ce">End card</div>
    <div class="ytp-endscreen-content" id="endscreen">Endscreen</div>
    <div class="ytp-cards-teaser" id="teaser">Card teaser</div>
    <div class="ytp-iv-video-content" id="iv">IV overlay</div>
  </main>
  <aside id="related">Sidebar recommendations</aside>
  <section id="comments">Video comments</section>
  <ytd-browse page-subtype="home"><ytd-rich-grid-renderer id="homeGrid">Home feed</ytd-rich-grid-renderer></ytd-browse>
  <ytd-browse page-subtype="subscriptions"><ytd-rich-grid-renderer id="subsGrid">Subs feed</ytd-rich-grid-renderer></ytd-browse>
  <ytd-browse page-subtype="channels"><ytd-rich-grid-renderer id="chanGrid">Channel grid</ytd-rich-grid-renderer></ytd-browse>
</body></html>`;

test('YouTube calm CSS and dataset flags toggle reactively via applyYoutubeFeatures without breaking controls or subs', async (t) => {
  if (!browser) return t.skip(`Chromium unavailable: ${launchError?.message ?? 'unknown'}`);
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin !== 'https://www.youtube.com') return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ contentType: 'text/html', body: YT_FIXTURE });
  });

  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=AAAAAAAAAAA');
  await page.addScriptTag({ content: ytBundle });

  const displayOf = (sel) => page.evaluate((s) => getComputedStyle(document.querySelector(s)).display, sel);
  const datasets = () =>
    page.evaluate(() => ({
      endCards: document.documentElement.dataset.ssHideEndCards ?? null,
      feedClutter: document.documentElement.dataset.ssHideFeedClutter ?? null,
      hasStyle: !!document.getElementById('stampstack-yt-calm'),
    }));

  // watchYoutubeCalmStorage is removed so all Calm Mode updates flow through policyHost-aware refreshYoutubeOpts.
  assert.equal(await page.evaluate(() => 'watchYoutubeCalmStorage' in __yt), false);

  // Initial state: both off -> everything visible, no calm style or dataset attrs.
  await page.evaluate(() => {
    __yt.applyYoutubeFeatures(__yt.youtubeOptsFromSettings({}, 'www.youtube.com'));
  });
  assert.deepEqual(await datasets(), { endCards: null, feedClutter: null, hasStyle: false });
  assert.notEqual(await displayOf('#ce'), 'none');
  assert.notEqual(await displayOf('#related'), 'none');
  assert.notEqual(await displayOf('#homeGrid'), 'none');

  // Toggle hideEndCards on live (no reload).
  await page.evaluate(() => {
    __yt.applyYoutubeFeatures(
      __yt.youtubeOptsFromSettings({ ytCalm: { hideEndCards: true, hideFeedClutter: false } }, 'www.youtube.com'),
    );
  });
  assert.deepEqual(await datasets(), { endCards: '1', feedClutter: null, hasStyle: true });
  for (const sel of ['#ce', '#endscreen', '#teaser', '#iv']) {
    assert.equal(await displayOf(sel), 'none', `${sel} must be hidden`);
  }
  for (const sel of ['.ytp-chrome-bottom', '.ytp-chrome-controls', '.ytp-caption-window-container', '#related', '#homeGrid']) {
    assert.notEqual(await displayOf(sel), 'none', `${sel} must stay visible`);
  }

  // Toggle hideFeedClutter on live (no reload).
  await page.evaluate(() => {
    __yt.applyYoutubeFeatures(
      __yt.youtubeOptsFromSettings({ ytCalm: { hideEndCards: true, hideFeedClutter: true } }, 'www.youtube.com'),
    );
  });
  assert.deepEqual(await datasets(), { endCards: '1', feedClutter: '1', hasStyle: true });
  assert.equal(await displayOf('#related'), 'none');
  assert.equal(await displayOf('#homeGrid'), 'none');
  for (const sel of ['#masthead', '#search', '#player', '#comments', '#subsGrid', '#chanGrid']) {
    assert.notEqual(await displayOf(sel), 'none', `${sel} must stay visible`);
  }

  // Repair step (cosmetics off) and pause stand calm CSS down cleanly.
  await page.evaluate(() => {
    __yt.applyYoutubeFeatures(
      __yt.youtubeOptsFromSettings(
        {
          siteFixes: { 'youtube.com': 'cosmetics' },
          ytCalm: { hideEndCards: true, hideFeedClutter: true },
        },
        'www.youtube.com',
      ),
    );
  });
  assert.deepEqual(await datasets(), { endCards: null, feedClutter: null, hasStyle: false });
  assert.notEqual(await displayOf('#ce'), 'none');
  assert.notEqual(await displayOf('#related'), 'none');

  // Restore calm mode, then verify stopYoutubeFeatures tears it down cleanly.
  await page.evaluate(() => {
    __yt.applyYoutubeFeatures(
      __yt.youtubeOptsFromSettings({ ytCalm: { hideEndCards: true, hideFeedClutter: true } }, 'www.youtube.com'),
    );
  });
  assert.equal((await datasets()).hasStyle, true);
  await page.evaluate(() => {
    __yt.stopYoutubeFeatures();
  });
  assert.deepEqual(await datasets(), { endCards: null, feedClutter: null, hasStyle: false });
});

test('Options #youtube persists ytHideEndCards and ytHideFeedClutter while popup stays unchanged', async (t) => {
  const popupHtml = readFileSync(join(ROOT, 'src/popup/popup.html'), 'utf8');
  assert.equal(popupHtml.includes('ytHideEndCards'), false);
  assert.equal(popupHtml.includes('ytHideFeedClutter'), false);

  if (!browser) return t.skip(`Chromium unavailable: ${launchError?.message ?? 'unknown'}`);
  const context = await browser.newContext();
  t.after(() => context.close());
  const page = await context.newPage();
  const catalog = JSON.parse(readFileSync(join(ROOT, 'src/_locales/en/messages.json'), 'utf8'));
  let storedCalm = { hideEndCards: false, hideFeedClutter: false };
  const sent = [];

  await page.exposeFunction('__sw', async (json) => {
    const m = JSON.parse(json);
    sent.push(m);
    if (m.type === 'popup:get') {
      return JSON.stringify({
        hostname: 'news.example',
        url: 'https://news.example/',
        paused: false,
        allowlisted: false,
        tabBlocked: 0,
        blockedTotal: 0,
        statsReliable: false,
        activeRuleCount: 132130,
        coveredBy: null,
        siteFix: null,
        siteFixHost: null,
        siteActionable: true,
        siteRefusal: null,
        degraded: false,
        youtubeBlockSponsored: true,
        youtubeBlockShorts: false,
        youtubeSponsorBlock: true,
        ytCalm: storedCalm,
        blockOverlayAds: true,
        blockPopups: true,
        blockNotificationPrompts: true,
        strictShadyPages: true,
        learnAdDomains: true,
      });
    }
    if (m.type === 'options:setYtCalm') {
      storedCalm = m.ytCalm;
      return JSON.stringify({
        paused: false,
        youtubeBlockSponsored: true,
        youtubeBlockShorts: false,
        youtubeSponsorBlock: true,
        ytCalm: storedCalm,
      });
    }
    if (m.type === 'stats:get') return JSON.stringify({ blockedTotal: 0, paused: false, lists: [], regexRulesUsed: 0, statsReliable: false, degraded: false, listsGeneratedAt: null });
    if (m.type === 'lists:get') return JSON.stringify({ lists: [], degraded: false, paused: false });
    if (m.type === 'sitefix:list') return JSON.stringify({ allowlist: [], siteFixes: {} });
    if (m.type === 'customfilters:get') return JSON.stringify({ text: '', count: 0, errors: [] });
    if (m.type === 'sponsorblock:getCategories') return JSON.stringify({ categories: [], allOff: false });
    if (m.type === 'shady:list') return JSON.stringify({ strictShadyPages: true, learnAdDomains: true, strict: [], learned: [], learnedMax: 300, trimmed: false });
    if (m.type === 'darkmode:get') return JSON.stringify({ paid: true, enabled: false, apply: false, hostname: null, override: null, siteOverrides: {}, monetizationMode: 'funnel', backupLocked: false, license: { paid: true, grace: false, verifiedAt: null, provider: 'none', configured: true, unpacked: false, priceLabel: '' } });
    return 'null';
  });

  await page.addInitScript(({ catalog }) => {
    window.chrome = {
      i18n: { getMessage: (k) => catalog[k]?.message ?? '', getUILanguage: () => 'en' },
      runtime: {
        sendMessage: async (m) => JSON.parse(await window.__sw(JSON.stringify(m))),
        getManifest: () => ({ version: '2.9.0' }),
        getURL: (p = '') => `chrome-extension://test/${p}`,
      },
      storage: { onChanged: { addListener: () => {} } },
    };
  }, { catalog });

  await page.route('https://ui.stampstack.test/**', (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/options.html') return route.fulfill({ contentType: 'text/html', body: readFileSync(join(ROOT, 'src/options/options.html'), 'utf8') });
    if (p === '/options.css') return route.fulfill({ contentType: 'text/css', body: readFileSync(join(ROOT, 'src/options/options.css'), 'utf8') });
    if (p === '/options.js') return route.fulfill({ contentType: 'application/javascript', body: optionsBundle });
    return route.fulfill({ status: 204, body: '' });
  });

  await page.goto('https://ui.stampstack.test/options.html');
  await page.waitForTimeout(200);

  assert.equal(await page.isChecked('#ytShorts'), false);
  assert.equal(await page.isChecked('#ytHideEndCards'), false);
  assert.equal(await page.isChecked('#ytHideFeedClutter'), false);

  await page.click('label:has(#ytHideEndCards)');
  await page.waitForTimeout(100);
  await page.click('label:has(#ytHideFeedClutter)');
  await page.waitForTimeout(100);

  assert.deepEqual(storedCalm, { hideEndCards: true, hideFeedClutter: true });
  assert.ok(sent.some((m) => m.type === 'options:setYtCalm' && m.ytCalm.hideEndCards && m.ytCalm.hideFeedClutter));
});
