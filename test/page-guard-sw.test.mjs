// Behaviour guards in the real service worker: the MAIN-world registration and its excludes,
// the per-page switches cosmetic:get hands to frames, guard:hit counting, and the breakage report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServiceWorker } from './helpers/sw-harness.mjs';

const HOST = 'www.shady.example';
const TOP = `https://${HOST}/a/page`;
const tab = (frameId = 0, url = TOP) => ({ id: 'test', frameId, url, tab: { id: 1, url: TOP } });

test('the guard script is registered for every frame and follows its switches', async () => {
  const sw = await bootServiceWorker({ host: HOST });
  await sw.settle();
  const s = sw.script('quell-page-guard');
  assert.ok(s, 'registered by default');
  assert.deepEqual(s.js, ['page-guard.js']);
  assert.equal(s.world, 'MAIN');
  assert.equal(s.allFrames, true);
  assert.equal(s.runAt, 'document_start');

  // The "script patches off" step and the allowlist exclude it; element hiding off does not.
  await sw.send({ type: 'sitefix:set', hostname: 'cosmetic.example', level: 'cosmetics' });
  await sw.send({ type: 'sitefix:set', hostname: 'patched.example', level: 'injection' });
  await sw.send({ type: 'popup:toggleSite', hostname: 'allowed.example', enabled: false });
  await sw.settle();
  const ex = sw.script('quell-page-guard').excludeMatches;
  assert.ok(ex.some((p) => p.includes('patched.example')), 'injection-off host excluded');
  assert.ok(ex.some((p) => p.includes('allowed.example')), 'allowlisted host excluded');
  assert.ok(!ex.some((p) => p.includes('cosmetic.example')), 'element-hiding-off host keeps the guards');

  // One switch off keeps the script; both off removes it; Pause removes it.
  await sw.send({ type: 'options:setPageGuard', guard: 'popups', enabled: false });
  await sw.settle();
  assert.ok(sw.script('quell-page-guard'));
  const data = await sw.send({ type: 'options:setPageGuard', guard: 'notifications', enabled: false });
  await sw.settle();
  assert.equal(sw.script('quell-page-guard'), undefined);
  assert.deepEqual([data.blockPopups, data.blockNotificationPrompts], [false, false]);
  await sw.send({ type: 'options:setPageGuard', guard: 'popups', enabled: true });
  await sw.send({ type: 'popup:setPaused', paused: true });
  await sw.settle();
  assert.equal(sw.script('quell-page-guard'), undefined);
});

test('cosmetic:get hands every frame the top page’s guard switches', async () => {
  const sw = await bootServiceWorker({ host: HOST });
  await sw.settle();
  const ask = (sender) => sw.send({ type: 'cosmetic:get', hostname: new URL(sender.url).hostname }, sender);
  assert.deepEqual((await ask(tab())).pageGuards, { popups: true, notifications: true });

  // Element hiding off: the guards are script patches and stay on.
  await sw.send({ type: 'sitefix:set', hostname: HOST, level: 'cosmetics' });
  const cosmeticsOff = await ask(tab());
  assert.equal(cosmeticsOff.allowlisted, true);
  assert.deepEqual(cosmeticsOff.pageGuards, { popups: true, notifications: true });

  // Script patches off: off in the page and in a third-party frame on it, whose own URL the
  // registration's excludes cannot see.
  await sw.send({ type: 'sitefix:set', hostname: HOST, level: 'injection' });
  assert.deepEqual((await ask(tab())).pageGuards, { popups: false, notifications: false });
  assert.deepEqual((await ask(tab(5, 'https://ads.popnet.test/frame'))).pageGuards, {
    popups: false,
    notifications: false,
  });

  await sw.send({ type: 'sitefix:set', hostname: HOST, level: null });
  await sw.send({ type: 'options:setPageGuard', guard: 'notifications', enabled: false });
  assert.deepEqual((await ask(tab())).pageGuards, { popups: true, notifications: false });

  const report = await sw.send({ type: 'report:breakage', hostname: HOST });
  assert.match(report.body, /page guards:\s+overlays on, pop-ups on, notification prompts off/);
});

test('guard hits are counted per tab and page, bounded, and shown in popup:get', async () => {
  const sw = await bootServiceWorker({ host: HOST });
  await sw.settle();
  const hit = (msg, sender = tab()) => sw.send({ type: 'guard:hit', topHost: HOST, ...msg }, sender);

  assert.equal(await hit({ kind: 'popup', offenderHost: 'ads.popnet.test' }), null);
  await hit({ kind: 'clickjack', offenderHost: 'ads.popnet.test' }, tab(3, 'https://cdn.popnet.test/f'));
  await hit({ kind: 'notification' });
  await hit({ kind: 'bogus' });
  await hit({ kind: 'overlay', offenderHost: 'not a host' });
  // A prerendered page is not the one on screen.
  await hit({ kind: 'popup' }, { ...tab(), documentLifecycle: 'prerender' });

  let data = await sw.send({ type: 'popup:get' });
  assert.deepEqual(data.guardHits, { overlay: 1, popup: 1, clickjack: 1, notification: 1 });
  assert.deepEqual([data.blockPopups, data.blockNotificationPrompts], [true, true]);

  // Mirrored to storage.session for a worker that sleeps.
  await sw.settle();
  await new Promise((r) => setTimeout(r, 1100));
  await sw.settle();
  const stored = sw.session()['stampstack.guardHits'];
  assert.equal(stored['1'].host, 'shady.example', 'www-folded like the other site keys');
  assert.deepEqual(stored['1'].offenders, ['ads.popnet.test']);

  // Another page in the tab starts over; the popup only shows counts for the page on screen.
  const other = { id: 'test', frameId: 0, url: 'https://next.example/', tab: { id: 1, url: 'https://next.example/' } };
  await sw.send({ type: 'guard:hit', kind: 'overlay' }, other);
  data = await sw.send({ type: 'popup:get' });
  assert.deepEqual(data.guardHits, { overlay: 0, popup: 0, clickjack: 0, notification: 0 });

  // A flood is cut off per tab.
  for (let i = 0; i < 50; i++) await hit({ kind: 'popup' });
  data = await sw.send({ type: 'popup:get' });
  assert.ok(data.guardHits.popup > 0 && data.guardHits.popup <= 20, `rate-limited: ${data.guardHits.popup}`);
});

test('content scripts may report hits but not flip the guard switches', async () => {
  const sw = await bootServiceWorker({ host: HOST });
  await sw.settle();
  // The answer is always null: nothing about the counts goes back to the page.
  assert.equal(await sw.send({ type: 'guard:hit', kind: 'popup' }, tab()), null);
  // And may not flip the switches.
  assert.equal(await sw.send({ type: 'options:setPageGuard', guard: 'popups', enabled: false }, tab()), null);
  assert.equal(sw.settings()?.blockPopups ?? true, true);
});
