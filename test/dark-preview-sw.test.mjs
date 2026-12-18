// The ten-minute dark mode preview through the real service worker: the popup starts it, the
// page engine gets "apply" for that site only, a second start the same day is refused, a page
// cannot start one, and a paid user never sees it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootServiceWorker } from './helpers/sw-harness.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
async function loadTs(entry) {
  const { outputFiles } = await build({
    entryPoints: [join(ROOT, entry)],
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'browser',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}

const PREVIEW_KEY = 'stampstack.darkPreview';
const pageOn = (host) => ({
  id: 'test',
  url: `https://${host}/`,
  tab: { id: 1, url: `https://${host}/` },
  frameId: 0,
});

test('an unpaid user can preview dark mode on one site, once a day', async () => {
  const { isFunnelMode } = await loadTs('src/shared/monetization.ts');
  const sw = await bootServiceWorker({ host: 'news.example' });
  await sw.settle();

  const before = await sw.send({ type: 'darkmode:get', hostname: 'news.example' });
  if (isFunnelMode()) {
    assert.equal(before.paid, true);
    return;
  }
  assert.equal(before.paid, false);
  assert.equal(before.previewAvailable, true);
  assert.equal(before.preview, null);
  assert.deepEqual(
    await sw.send({ type: 'darkmode:get', hostname: 'news.example' }, pageOn('news.example')),
    { paid: false, apply: false },
  );

  const started = await sw.send({ type: 'darkmode:preview', hostname: 'news.example' });
  assert.equal(started.paid, false, 'a preview is not a purchase');
  assert.equal(started.preview?.host, 'news.example');
  assert.equal(started.previewAvailable, false);
  assert.ok(started.preview.until > Date.now() + 9 * 60_000);
  assert.ok(sw.tabMessages().some((m) => m.msg.type === 'darkmode:refresh'), 'open tabs were told');

  const page = await sw.send({ type: 'darkmode:get', hostname: 'news.example' }, pageOn('news.example'));
  assert.equal(page.paid, true);
  assert.equal(page.apply, true);
  assert.equal(page.previewUntil, started.preview.until);

  // Another site is not previewed.
  assert.deepEqual(
    await sw.send({ type: 'darkmode:get', hostname: 'other.example' }, pageOn('other.example')),
    { paid: false, apply: false },
  );

  // A second start the same day does not extend it.
  const stored = sw.local()[PREVIEW_KEY];
  await sw.send({ type: 'darkmode:preview', hostname: 'other.example' });
  assert.deepEqual(sw.local()[PREVIEW_KEY], stored);
});

test('an expired preview turns the page back', async () => {
  const { isFunnelMode } = await loadTs('src/shared/monetization.ts');
  if (isFunnelMode()) return;
  const now = Date.now();
  const sw = await bootServiceWorker({
    host: 'news.example',
    local: { [PREVIEW_KEY]: { host: 'news.example', startedAt: now - 11 * 60_000, until: now - 60_000 } },
  });
  await sw.settle();
  assert.deepEqual(
    await sw.send({ type: 'darkmode:get', hostname: 'news.example' }, pageOn('news.example')),
    { paid: false, apply: false },
  );
  const popup = await sw.send({ type: 'darkmode:get', hostname: 'news.example' });
  assert.equal(popup.preview, null);
  assert.equal(popup.previewAvailable, false, 'still once a day');
});

test('a web page cannot start a preview', async () => {
  const sw = await bootServiceWorker({ host: 'news.example' });
  await sw.settle();
  await sw.send({ type: 'darkmode:preview', hostname: 'news.example' }, pageOn('news.example'));
  assert.equal(sw.local()[PREVIEW_KEY], undefined);
});

test('a paid user gets no preview fields and nothing is stored', async () => {
  const sw = await bootServiceWorker({
    host: 'news.example',
    license: { paid: true, provider: 'extensionpay', verifiedAt: Date.now() },
    extpay: { getUser: async () => ({ paid: true }) },
  });
  await sw.settle();
  const data = await sw.send({ type: 'darkmode:preview', hostname: 'news.example' });
  assert.equal(data.paid, true);
  assert.equal(data.preview, undefined);
  assert.equal(sw.local()[PREVIEW_KEY], undefined);
});
