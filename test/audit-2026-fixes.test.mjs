// Regression tests for the verified 2026 audit findings (P1-1..P1-9, P2-10..P2-14).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootServiceWorker } from './helpers/sw-harness.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const META = JSON.parse(readFileSync(join(ROOT, 'src/generated/meta.json'), 'utf8'));

async function loadTs(entry) {
  const { outputFiles } = await build({
    entryPoints: [join(ROOT, entry)],
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'neutral',
    logLevel: 'silent',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}

/** Firefox-style sender: no documentId (Firefox 140-152 omits sender.documentId). */
const ffSender = (url, extra = {}) => ({
  id: 'test',
  frameId: 0,
  url,
  origin: new URL(url).origin,
  tab: { id: 1, url },
  ...extra,
});

// ---------------------------------------------------------------------------
// P1-1: Firefox MV3 syncDocumentSheet on 2nd+ nav & tab removal pruning
// ---------------------------------------------------------------------------

test('P1-1: Firefox (no documentId) inserts USER generic CSS and AUTHOR revert sheets on 2nd+ nav in same tab', async () => {
  const sw = await bootServiceWorker({
    host: 'news.example',
    settings: { allowlist: ['off.example'] },
  });
  await sw.settle();

  const genericFiles = sw.script('quell-generic-cosmetic').css;
  const revertFiles = genericFiles.map((f) => f.replace(/\.css$/, '.revert.css'));

  // 1st navigation in tab 1 (frame 0): inserts USER generic CSS.
  const nav1 = ffSender('https://news.example/page-1');
  await sw.send({ type: 'cosmetic:get', hostname: 'news.example' }, nav1);
  await sw.settle();
  assert.equal(sw.cssCalls().filter((c) => c.op === 'insert' && c.origin === 'USER').length, 1);

  // Refresh on same document (refetch: true): must NOT insert a duplicate copy.
  await sw.send({ type: 'cosmetic:get', hostname: 'news.example', refetch: true }, nav1);
  await sw.settle();
  assert.equal(sw.cssCalls().filter((c) => c.op === 'insert' && c.origin === 'USER').length, 1);

  // 2nd navigation in same tab 1 (frame 0, fresh doc -> no refetch): must insert USER CSS again!
  const nav2 = ffSender('https://news.example/page-2');
  await sw.send({ type: 'cosmetic:get', hostname: 'news.example' }, nav2);
  await sw.settle();
  const userInserts = sw.cssCalls().filter((c) => c.op === 'insert' && c.origin === 'USER');
  assert.equal(userInserts.length, 2, '2nd nav without documentId must insert USER CSS again');
  assert.deepEqual(userInserts[1].target, { tabId: 1, frameIds: [0] });

  // Subframe on allowlisted page: AUTHOR revert inserted on 1st load AND on 2nd nav in same frameId.
  const ad1 = ffSender('https://ads.example/f1', { frameId: 5, tab: { id: 1, url: 'https://off.example/1' } });
  const ad2 = ffSender('https://ads.example/f2', { frameId: 5, tab: { id: 1, url: 'https://off.example/2' } });
  await sw.send({ type: 'cosmetic:get', hostname: 'ads.example' }, ad1);
  await sw.settle();
  await sw.send({ type: 'cosmetic:get', hostname: 'ads.example' }, ad2);
  await sw.settle();
  const authorInserts = sw.cssCalls().filter((c) => c.op === 'insert' && c.origin === 'AUTHOR');
  assert.equal(authorInserts.length, 2, '2nd nav in same subframe slot must insert AUTHOR revert again');
  assert.deepEqual(authorInserts[1].files, revertFiles);

  // Allowlisted refetch on top frame that previously had an AUTHOR revert keeps revert without duplicating.
  const serp = ffSender('https://www.google.de/search?q=x', { tab: { id: 2, url: 'https://www.google.de/search?q=x' } });
  await sw.send({ type: 'cosmetic:get', hostname: 'www.google.de' }, serp);
  await sw.settle();
  const serpAuthorBefore = sw.cssCalls().filter((c) => c.op === 'insert' && c.origin === 'AUTHOR' && c.target.tabId === 2).length;
  assert.equal(serpAuthorBefore, 1);
  await sw.send({ type: 'popup:toggleSite', hostname: 'www.google.de', enabled: false });
  await sw.send({ type: 'cosmetic:get', hostname: 'www.google.de', refetch: true }, serp);
  await sw.settle();
  const serpAuthorAfter = sw.cssCalls().filter((c) => c.op === 'insert' && c.origin === 'AUTHOR' && c.target.tabId === 2).length;
  assert.equal(serpAuthorAfter, 1, 'refetch on allowlisted doc must not duplicate existing revert');

  // Closing tab 1 prunes its fallback tabId:frameId keys so a later refetch does not think stale sheets exist.
  const removesBefore = sw.cssCalls().filter((c) => c.op === 'remove' && c.target.tabId === 1).length;
  sw.removeTab(1);
  await sw.settle();
  // A fresh load in a recycled tabId 1 on an allowlisted top frame should not try to remove pruned sheets.
  await sw.send(
    { type: 'cosmetic:get', hostname: 'off.example' },
    ffSender('https://off.example/', { tab: { id: 1, url: 'https://off.example/' } }),
  );
  await sw.settle();
  const removesAfter = sw.cssCalls().filter((c) => c.op === 'remove' && c.target.tabId === 1).length;
  assert.equal(removesAfter, removesBefore, 'pruned tab must have no stale entries to remove');
});

// ---------------------------------------------------------------------------
// P1-2: Firefox missing ancestorOrigins fallback + CosmeticResponse.topHost
// ---------------------------------------------------------------------------

test('P1-2: frameScope resolves same-origin top without ancestorOrigins and SW returns authoritative topHost', async () => {
  const fsMod = await loadTs('src/shared/frame-scope.ts');

  // Pure scopeOf fallback.
  assert.deepEqual(fsMod.scopeOf('site.example', false, null, 'site.example'), {
    host: 'site.example',
    top: 'site.example',
    isTop: false,
    registered: true,
  });
  assert.deepEqual(fsMod.scopeOf('ads.example', false, null, null), {
    host: 'ads.example',
    top: null,
    isTop: false,
    registered: false,
  });

  // Live frameScope() with missing location.ancestorOrigins (Firefox): same-origin vs cross-origin.
  const origWin = globalThis.window;
  const origSelf = globalThis.self;
  const origLoc = globalThis.location;
  try {
    // Same-origin iframe on Firefox: window.top.location.hostname succeeds.
    const sameTop = { location: { hostname: 'site.example' } };
    globalThis.window = { top: sameTop };
    globalThis.self = { origin: 'https://site.example' };
    globalThis.location = { hostname: 'site.example' }; // ancestorOrigins intentionally undefined
    assert.deepEqual(fsMod.frameScope(), {
      host: 'site.example',
      top: 'site.example',
      isTop: false,
      registered: true,
    });

    // Cross-origin iframe on Firefox: reading window.top.location throws SecurityError.
    const crossTop = {};
    Object.defineProperty(crossTop, 'location', {
      get() {
        throw new Error('Permission denied to access property "hostname"');
      },
    });
    globalThis.window = { top: crossTop };
    globalThis.self = { origin: 'https://adnet.example' };
    globalThis.location = { hostname: 'adnet.example' };
    assert.deepEqual(fsMod.frameScope(), {
      host: 'adnet.example',
      top: null,
      isTop: false,
      registered: false,
    });
  } finally {
    globalThis.window = origWin;
    globalThis.self = origSelf;
    globalThis.location = origLoc;
  }

  // SW cosmetic:get returns authoritative topHost for both normal and allowlisted pages.
  const sw = await bootServiceWorker({
    host: 'news.example',
    settings: { allowlist: ['off.example'] },
  });
  await sw.settle();
  const sub = await sw.send(
    { type: 'cosmetic:get', hostname: 'adnet.example', topHost: null, isTop: false },
    ffSender('https://adnet.example/ad', { frameId: 7, tab: { id: 1, url: 'https://News.Example/story' } }),
  );
  assert.equal(sub.allowlisted, false);
  assert.equal(sub.topHost, 'news.example');

  const subOff = await sw.send(
    { type: 'cosmetic:get', hostname: 'adnet.example', topHost: null, isTop: false },
    ffSender('https://adnet.example/ad', { frameId: 8, tab: { id: 2, url: 'https://OFF.Example/story' } }),
  );
  assert.equal(subOff.allowlisted, true);
  assert.equal(subOff.topHost, 'off.example');
});

// ---------------------------------------------------------------------------
// P1-3: SW-authenticated overlay:frame -> overlay:allow relay
// ---------------------------------------------------------------------------

test('P1-3: SW overlay:frame validates subframe sender and relays one-time overlay:allow nonce', async () => {
  const sw = await bootServiceWorker({ host: 'news.example' });
  await sw.settle();
  const nonce = '0123456789abcdef0123456789abcdef';

  // Top frame (frameId 0) cannot claim to be a blanked subframe.
  assert.deepEqual(
    await sw.send({ type: 'overlay:frame', nonce }, ffSender('https://news.example/')),
    { ok: false },
  );
  // Invalid nonce rejected.
  assert.deepEqual(
    await sw.send(
      { type: 'overlay:frame', nonce: 'not-a-hex-nonce' },
      ffSender('https://adnet.example/ad', { frameId: 3, tab: { id: 1, url: 'https://news.example/' } }),
    ),
    { ok: false },
  );
  // Prerendered subframe rejected.
  assert.deepEqual(
    await sw.send(
      { type: 'overlay:frame', nonce },
      ffSender('https://adnet.example/ad', {
        frameId: 3,
        documentLifecycle: 'prerender',
        tab: { id: 1, url: 'https://news.example/' },
      }),
    ),
    { ok: false },
  );
  assert.equal(sw.tabMessages().filter((m) => m.msg.type === 'overlay:allow').length, 0);

  // Valid subframe relays overlay:allow to the tab.
  assert.deepEqual(
    await sw.send(
      { type: 'overlay:frame', nonce },
      ffSender('https://adnet.example/ad', { frameId: 3, tab: { id: 1, url: 'https://news.example/' } }),
    ),
    { ok: true },
  );
  const allows = sw.tabMessages().filter((m) => m.msg.type === 'overlay:allow');
  assert.equal(allows.length, 1);
  assert.equal(allows[0].tabId, 1);
  assert.equal(allows[0].msg.nonce, nonce);

  // When overlay guard is turned off or paused, overlay:frame is refused.
  await sw.send({ type: 'options:setOverlayGuard', enabled: false });
  assert.deepEqual(
    await sw.send(
      { type: 'overlay:frame', nonce },
      ffSender('https://adnet.example/ad', { frameId: 3, tab: { id: 1, url: 'https://news.example/' } }),
    ),
    { ok: false },
  );
});

// ---------------------------------------------------------------------------
// P1-4: chrome.alarms scheduling + stop 60s refresh storm + lastGlobalActive
// ---------------------------------------------------------------------------

test('P1-4: dark mode schedule uses chrome.alarms, avoids redundant refreshes, and falls back without alarms', async () => {
  const sw = await bootServiceWorker({
    host: 'news.example',
    settings: {
      darkModeEnabled: true,
      darkModeSchedule: { enabled: true, start: '20:00', end: '07:00' },
    },
  });
  await sw.settle();

  // One-shot alarm scheduled for the next boundary.
  const alarm = sw.alarms()['darkmode-boundary'];
  assert.ok(alarm && typeof alarm.when === 'number' && alarm.when > Date.now(), JSON.stringify(alarm));

  // Multiple darkmode:get page calls while globalActive is unchanged must NOT trigger redundant syncs.
  const readsBefore = sw.fullReads();
  const page = ffSender('https://news.example/');
  for (let i = 0; i < 5; i++) {
    const res = await sw.send({ type: 'darkmode:get', hostname: 'news.example' }, page);
    assert.equal(typeof res.nextBoundaryAt, 'number');
  }
  await sw.settle();
  assert.equal(sw.fullReads(), readsBefore, 'darkmode:get must not re-sync scripts when globalActive is unchanged');

  // Firing the alarm while globalActive has NOT actually changed must NOT storm open tabs with darkmode:refresh.
  const refreshesBefore = sw.tabMessages().filter((m) => m.msg.type === 'darkmode:refresh').length;
  sw.fireAlarm('darkmode-boundary');
  await sw.settle();
  const refreshesAfterSame = sw.tabMessages().filter((m) => m.msg.type === 'darkmode:refresh').length;
  assert.equal(refreshesAfterSame, refreshesBefore, 'unchanged globalActive must not broadcast darkmode:refresh');
  // Alarm was re-armed after firing.
  assert.ok(sw.alarms()['darkmode-boundary']?.when > Date.now(), 'alarm must be re-armed after onAlarm');

  // Disabling the schedule clears the alarm.
  await sw.send({
    type: 'darkmode:setSchedule',
    schedule: { enabled: false, start: '20:00', end: '07:00' },
  });
  await sw.settle();
  assert.equal(sw.alarms()['darkmode-boundary'], undefined, 'disabling schedule must clear alarm');

  // Safe fallback when chrome.alarms is absent in minimal mocks.
  const noAlarmsSw = await bootServiceWorker({
    host: 'news.example',
    omitAlarms: true,
    settings: {
      darkModeEnabled: true,
      darkModeSchedule: { enabled: true, start: '20:00', end: '07:00' },
    },
  });
  await noAlarmsSw.settle();
  const pageData = await noAlarmsSw.send({ type: 'darkmode:get', hostname: 'news.example' }, page);
  assert.equal(typeof pageData.nextBoundaryAt, 'number');
});

// ---------------------------------------------------------------------------
// P1-5: syncRulesets deterministic DROP_PRIORITY eviction of live lower-priority lists
// ---------------------------------------------------------------------------

test('P1-5: syncRulesets evicts lower-priority live lists to enable higher-priority wanted lists', async () => {
  const countOf = (id) => META.lists.find((l) => l.id === id)?.ruleCount ?? 0;
  const defaults = META.lists.filter((l) => l.enabledByDefault).map((l) => l.id);
  const withoutEp = defaults.filter((id) => id !== 'easyprivacy');
  const totalBudget = defaults.reduce((n, id) => n + countOf(id), 0);

  // Start with easyprivacy OFF and easylist-cookie (lower priority) LIVE.
  const initialLive = [...withoutEp, 'easylist-cookie'];
  const initialRoom = totalBudget - initialLive.reduce((n, id) => n + countOf(id), 0);

  const sw = await bootServiceWorker({
    host: 'news.example',
    settings: { enabledLists: { easyprivacy: false, 'easylist-cookie': true } },
    enabledRulesets: initialLive,
    ruleRoom: initialRoom,
  });
  await sw.settle();
  assert.ok(sw.enabledRulesets().includes('easylist-cookie'));
  assert.ok(!sw.enabledRulesets().includes('easyprivacy'));

  // Now enable easyprivacy (higher priority than easylist-cookie): syncRulesets must evict
  // easylist-cookie and enable easyprivacy deterministically!
  const res = await sw.send({ type: 'lists:setEnabled', id: 'easyprivacy', enabled: true });
  await sw.settle();
  assert.ok(sw.enabledRulesets().includes('easyprivacy'), 'higher-priority easyprivacy must be enabled');
  assert.ok(!sw.enabledRulesets().includes('easylist-cookie'), 'lower-priority easylist-cookie must be evicted');
  assert.equal(res.lists.find((l) => l.id === 'easyprivacy').active, true);
  assert.equal(res.lists.find((l) => l.id === 'easylist-cookie').refused, true);
});

// ---------------------------------------------------------------------------
// P1-6: SW picker start + customfilters:add on www.<multi-tenant-suffix>
// ---------------------------------------------------------------------------

test('P1-6: picker:start and customfilters:add accept www.github.io', async () => {
  const sw = await bootServiceWorker({ host: 'www.github.io' });
  await sw.settle();
  assert.deepEqual(await sw.send({ type: 'picker:start' }), { ok: true });
  const add = await sw.send(
    { type: 'customfilters:add', line: 'www.github.io###ad-banner' },
    ffSender('https://www.github.io/page'),
  );
  assert.deepEqual(add, { ok: true });
  assert.equal(sw.settings().customFilters, 'www.github.io###ad-banner\n');
});

// ---------------------------------------------------------------------------
// P1-7: Firefox MV3 notePageStart resets guardHits without documentId
// ---------------------------------------------------------------------------

test('P1-7: Firefox (no documentId) notePageStart resets guardHits on fresh nav and preserves on refetch', async () => {
  const sw = await bootServiceWorker({ host: 'www.shady.example' });
  await sw.settle();
  const STRICT = (r) => r.id >= 100_000 && r.id < 110_000;
  const nav = ffSender('https://www.shady.example/a/page');

  // 2 hits on page 1 (below 3-hit popup threshold for strict mode).
  await sw.send({ type: 'guard:hit', kind: 'popup', topHost: 'www.shady.example' }, nav);
  await sw.send({ type: 'guard:hit', kind: 'popup', topHost: 'www.shady.example' }, nav);
  await sw.settle();
  assert.equal((await sw.send({ type: 'popup:get' })).guardHits.popup, 2);

  // Refetch on the SAME page (cosmetic:refresh) must keep the 2 hits.
  await sw.send({ type: 'cosmetic:get', hostname: 'www.shady.example', refetch: true }, nav);
  await sw.settle();
  assert.equal((await sw.send({ type: 'popup:get' })).guardHits.popup, 2);

  // Fresh navigation in the same tab (no documentId, refetch absent/false) MUST reset guardHits!
  await sw.send({ type: 'cosmetic:get', hostname: 'www.shady.example' }, nav);
  await sw.settle();
  assert.equal((await sw.send({ type: 'popup:get' })).guardHits.popup, 0);

  // One more hit on the new page must NOT trigger strict mode (count is 1, not 3).
  await sw.send({ type: 'guard:hit', kind: 'popup', topHost: 'www.shady.example' }, nav);
  await sw.settle();
  assert.equal((await sw.send({ type: 'popup:get' })).guardHits.popup, 1);
  assert.equal(sw.rules().filter(STRICT).length, 0);
});

// ---------------------------------------------------------------------------
// P1-8: youtubeSponsorBlock default stays true
// ---------------------------------------------------------------------------

test('P1-8: youtubeSponsorBlock default remains true', async () => {
  const settingsMod = await loadTs('src/background/settings.ts');
  assert.equal(settingsMod.defaultSettings().youtubeSponsorBlock, true);
});

// ---------------------------------------------------------------------------
// P2-13: IPv6 dark mode unavailable in SW
// ---------------------------------------------------------------------------

test('P2-13: SW treats IPv6 [::1] as restricted/unavailable for dark mode and refuses site overrides', async () => {
  const sw = await bootServiceWorker({
    host: '[::1]',
    settings: { darkModeEnabled: true },
  });
  await sw.settle();

  const data = await sw.send({ type: 'darkmode:get', hostname: '[::1]' });
  assert.equal(data.restricted, true);
  assert.equal(data.apply, false);

  const pageData = await sw.send(
    { type: 'darkmode:get', hostname: '[::1]' },
    ffSender('http://[::1]:8080/'),
  );
  assert.equal(pageData.apply, false);

  await sw.send({ type: 'darkmode:setSiteOverride', hostname: '[::1]', override: 'off' });
  assert.deepEqual(sw.settings().darkModeSiteOverrides ?? {}, {});
});

// ---------------------------------------------------------------------------
// P2-12 & P2-14: dark-mode-smart paid->unpaid disarm & Firefox openOrClosedShadowRoot fallback
// ---------------------------------------------------------------------------

test('P2-12: dark-mode-smart sets data-stampstack-off on paid->unpaid when shell is painting', () => {
  const src = readFileSync(join(ROOT, 'src/content/dark-mode-smart.ts'), 'utf8');
  assert.match(src, /if \(!data\?\.paid \|\| !data\.apply\) \{[\s\S]*?if \(isTopFrame\(\) && shellIsPainting\(\)\)/);
  assert.doesNotMatch(src, /if \(data\?\.paid\)/);
});

test('P2-14: dark-mode-dynamic falls back to Firefox el.openOrClosedShadowRoot when chrome.dom is absent', () => {
  const src = readFileSync(join(ROOT, 'src/content/dark-mode-dynamic.ts'), 'utf8');
  assert.match(src, /chrome\?\.dom\?\.openOrClosedShadowRoot/);
  assert.match(src, /openOrClosedShadowRoot\?: ShadowRoot \| null/);
});
