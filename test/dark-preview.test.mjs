// The ten-minute dark mode preview (src/shared/dark-preview.ts): one site, once a day, ends on time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';

async function load(entry) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'neutral',
  });
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
}

const dp = await load('src/shared/dark-preview.ts');
const MIN = 60_000;
const T0 = 1_760_000_000_000;

test('a new preview lasts ten minutes on the site it started on and its subdomains', () => {
  const p = dp.startDarkPreview('example.com', T0);
  assert.equal(p.until - p.startedAt, 10 * MIN);
  assert.equal(dp.darkPreviewCovers(p, 'example.com', T0 + MIN), true);
  assert.equal(dp.darkPreviewCovers(p, 'www.example.com', T0 + MIN), true);
  assert.equal(dp.darkPreviewCovers(p, 'notexample.com', T0 + MIN), false);
  assert.equal(dp.darkPreviewCovers(p, 'other.org', T0 + MIN), false);
  assert.equal(dp.darkPreviewCovers(p, null, T0 + MIN), false);
});

test('the preview ends on time, and a clock set back does not revive it', () => {
  const p = dp.startDarkPreview('example.com', T0);
  assert.equal(dp.darkPreviewActive(p, T0 + 10 * MIN - 1), true);
  assert.equal(dp.darkPreviewActive(p, T0 + 10 * MIN), false);
  assert.equal(dp.darkPreviewActive(p, T0 - MIN), false);
  assert.equal(dp.darkPreviewCovers(p, 'example.com', T0 + 11 * MIN), false);
});

test('one preview a day', () => {
  const p = dp.startDarkPreview('example.com', T0);
  assert.equal(dp.darkPreviewAvailable(null, T0), true);
  assert.equal(dp.darkPreviewAvailable(p, T0 + 5 * MIN), false);
  assert.equal(dp.darkPreviewAvailable(p, T0 + 23 * 60 * MIN), false);
  assert.equal(dp.darkPreviewAvailable(p, T0 + 24 * 60 * MIN), true);
  // A start stamped in the future (the clock moved back) must not lock the user out.
  assert.equal(dp.darkPreviewAvailable(p, T0 - 60 * MIN), true);
});

test('minutes left round up and reach zero only when over', () => {
  const p = dp.startDarkPreview('example.com', T0);
  assert.equal(dp.darkPreviewMinutesLeft(p, T0), 10);
  assert.equal(dp.darkPreviewMinutesLeft(p, T0 + 9 * MIN + 59_000), 1);
  assert.equal(dp.darkPreviewMinutesLeft(p, T0 + 10 * MIN), 0);
});

test('stored records are checked, and a stretched one is refused', () => {
  const p = dp.startDarkPreview('example.com', T0);
  assert.deepEqual(dp.parseDarkPreview(p), p);
  assert.equal(dp.parseDarkPreview(null), null);
  assert.equal(dp.parseDarkPreview({ host: '', startedAt: T0, until: T0 + MIN }), null);
  assert.equal(dp.parseDarkPreview({ host: 'a.com', startedAt: T0, until: T0 + 60 * MIN }), null);
  assert.equal(dp.parseDarkPreview({ host: 'a.com', startedAt: 'x', until: T0 }), null);
});
