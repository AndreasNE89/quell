import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

test('monetization feature flag cleanly switches Funnel vs Bundle rules without fee drag', async () => {
  const m = await loadTs('src/shared/monetization.ts');
  const c = await loadTs('src/shared/constants.ts');

  assert.equal(m.STAMPSTACK_MONETIZATION_MODE, 'funnel');
  assert.equal(m.BUNDLE_PRICE_LABEL, 'US$4.99');
  assert.equal(c.DARK_MODE_PRICE_LABEL, 'US$4.99');
  assert.equal(m.PRYGLASS_APP_STORE_URL, 'https://apps.apple.com/app/id6761009625');

  // Option A: Funnel mode unlocks dark mode, backup export, and custom schedule for all users.
  assert.equal(m.isFunnelMode('funnel'), true);
  assert.equal(m.isDarkModeUnlocked(false, 'funnel'), true);
  assert.equal(m.isBackupExportLocked(false, 'funnel'), false);
  assert.equal(m.isCustomScheduleLocked(false, 'funnel'), false);
  assert.equal(m.effectivePriceLabel('funnel'), '');

  // Option B: Bundle mode gates dark mode and custom schedule under one unlock,
  // while keeping existing paid users unlocked and keeping settings export free.
  assert.equal(m.isBundleMode('bundle'), true);
  assert.equal(m.isDarkModeUnlocked(false, 'bundle'), false);
  assert.equal(m.isDarkModeUnlocked(true, 'bundle'), true);
  assert.equal(m.isBackupExportLocked(false, 'bundle'), false);
  assert.equal(m.isBackupExportLocked(true, 'bundle'), false);
  assert.equal(m.isCustomScheduleLocked(false, 'bundle'), true);
  assert.equal(m.isCustomScheduleLocked(true, 'bundle'), false);
  assert.equal(m.effectivePriceLabel('bundle'), 'US$4.99');
});

test('custom dark mode schedule handles overnight, same-day, and site overrides accurately', async () => {
  const dm = await loadTs('src/shared/dark-mode.ts');

  const overnight = { enabled: true, start: '20:00', end: '07:00' };
  assert.equal(dm.isWithinDarkSchedule(overnight, new Date(2026, 11, 18, 22, 0)), true);
  assert.equal(dm.isWithinDarkSchedule(overnight, new Date(2026, 11, 18, 6, 59)), true);
  assert.equal(dm.isWithinDarkSchedule(overnight, new Date(2026, 11, 18, 12, 0)), false);

  const daytime = { enabled: true, start: '09:00', end: '17:00' };
  assert.equal(dm.isWithinDarkSchedule(daytime, new Date(2026, 11, 18, 10, 0)), true);
  assert.equal(dm.isWithinDarkSchedule(daytime, new Date(2026, 11, 18, 18, 0)), false);

  // Explicit per-site overrides still beat the schedule.
  const noon = new Date(2026, 11, 18, 12, 0);
  assert.equal(
    dm.resolveDarkModeForHost({
      paid: true,
      enabled: true,
      overrides: {},
      hostname: 'news.example',
      schedule: overnight,
      now: noon,
    }).apply,
    false,
  );
  assert.equal(
    dm.resolveDarkModeForHost({
      paid: true,
      enabled: true,
      overrides: { 'news.example': 'on' },
      hostname: 'news.example',
      schedule: overnight,
      now: noon,
    }).apply,
    true,
  );

  // Schedule boundary calculation for open tabs across midnight & same-day windows.
  const b1 = dm.nextDarkScheduleBoundaryMs(overnight, new Date(2026, 11, 18, 19, 30, 0));
  assert.equal(b1, new Date(2026, 11, 18, 20, 0, 0).getTime());
  const b2 = dm.nextDarkScheduleBoundaryMs(overnight, new Date(2026, 11, 18, 22, 0, 0));
  assert.equal(b2, new Date(2026, 11, 19, 7, 0, 0).getTime());
  assert.equal(dm.nextDarkScheduleBoundaryMs({ enabled: false, start: '20:00', end: '07:00' }), null);
});

test('SW persists darkmode:setSchedule and includes schedule & siblings metadata cleanly', async () => {
  const siblings = await loadTs('src/shared/siblings.ts');
  assert.deepEqual(
    siblings.siblingLinks(false).map((s) => s.name),
    ['TagSentry', 'Clipwell', 'Brolly', 'Tamis'],
  );
  assert.equal(
    siblings.siblingLink('Clipwell', false)?.url,
    'https://chromewebstore.google.com/detail/cjbmpaclmclcofabjbolkbdgphjhndfc',
  );
  assert.equal(
    siblings.siblingLink('Clipwell', true)?.url,
    'https://addons.mozilla.org/firefox/addon/clipwell/',
  );
  assert.equal(
    siblings.siblingLink('TagSentry', false)?.url,
    'https://chromewebstore.google.com/detail/okhpllfgdakpjmdmgeejdeljdhfgdknp',
  );
  assert.equal(
    siblings.siblingLink('TagSentry', true)?.url,
    'https://addons.mozilla.org/firefox/addon/tagsentry/',
  );

  const sw = await bootServiceWorker({ host: 'news.example', settings: { darkModeEnabled: true } });
  await sw.settle();

  const updated = await sw.send({
    type: 'darkmode:setSchedule',
    schedule: { enabled: true, start: '21:30', end: '06:30' },
  });
  assert.deepEqual(updated.schedule, { enabled: true, start: '21:30', end: '06:30' });
  assert.equal(updated.monetizationMode, 'funnel');
  assert.equal(updated.backupLocked, false);

  const exported = await sw.send({ type: 'settings:export' });
  assert.equal(exported.ok, true);
  assert.ok(exported.json.includes('"darkModeSchedule"'));

  const pageData = await sw.send(
    { type: 'darkmode:get', hostname: 'news.example', topHost: 'news.example' },
    { tab: { id: 1, url: 'https://news.example/' }, url: 'https://news.example/' },
  );
  assert.equal(typeof pageData.nextBoundaryAt, 'number');
  assert.ok(pageData.nextBoundaryAt > Date.now());

  const optionsHtml = readFileSync(join(process.cwd(), 'src/options/options.html'), 'utf8');
  const popupHtml = readFileSync(join(process.cwd(), 'src/popup/popup.html'), 'utf8');
  assert.ok(optionsHtml.includes('id="pryglassCallout"'));
  assert.ok(popupHtml.includes('id="darkPryglassLink"'));
  assert.ok(optionsHtml.includes('id="youtubeClipwellHint"'));
  assert.ok(optionsHtml.includes('id="youtubeClipwellLink"'));
  assert.ok(optionsHtml.includes('id="sitesTagSentryHint"'));
  assert.ok(optionsHtml.includes('id="sitesTagSentryLink"'));
  assert.equal(popupHtml.includes('youtubeClipwell'), false);
  assert.equal(popupHtml.includes('sitesTagSentry'), false);
});
