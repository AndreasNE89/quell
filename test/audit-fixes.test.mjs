// Regression tests for the 2026-12-18 audit fixes (SS-H1, SS-M1..SS-M9).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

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

let hn;
let dp;
let pg;
let lic;

before(async () => {
  hn = await loadTs('src/shared/hostname.ts');
  dp = await loadTs('src/shared/dark-preview.ts');
  pg = await loadTs('src/shared/page-guard.ts');
  globalThis.chrome = { runtime: { id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' } };
  lic = await loadTs('src/background/license.ts');
});

test('SS-M3: MULTI_TLD_SECONDS requires a 2-letter ccTLD', () => {
  assert.equal(hn.isPublicSuffixHost('lg.com'), false);
  assert.equal(hn.isPublicSuffixHost('go.com'), false);
  assert.equal(hn.isPublicSuffixHost('go.dev'), false);
  assert.equal(hn.isPublicSuffixHost('co.uk'), true);
  assert.equal(hn.isPublicSuffixHost('com.au'), true);

  assert.equal(hn.registrableDomainGuess('www.lg.com'), 'lg.com');
  assert.equal(hn.registrableDomainGuess('a.go.xyz'), 'go.xyz');
  assert.equal(hn.registrableDomainGuess('www.bbc.co.uk'), 'bbc.co.uk');

  assert.deepEqual(hn.entityDomainKeys('www.lg.com').includes('www.*'), false);
  assert.ok(hn.entityDomainKeys('www.lg.com').includes('lg.*'));
  assert.ok(hn.entityDomainKeys('www.lg.com').includes('www.lg.*'));
  assert.ok(hn.exceptionHostMatchPatterns('lg.com').length > 0);
});

test('SS-H1: parseGuardHit preserves learnable:false for zero-click no-activation popups', () => {
  const normal = pg.parseGuardHit({ kind: 'popup', offenderHost: 'ads.example' });
  assert.equal(normal.learnable, undefined);
  const zeroClick = pg.parseGuardHit({
    kind: 'popup',
    offenderHost: 'victim-api.com',
    learnable: false,
  });
  assert.equal(zeroClick.offenderHost, 'victim-api.com');
  assert.equal(zeroClick.learnable, false);

  const pageGuardSrc = readFileSync(join(ROOT, 'src/content/page-guard.ts'), 'utf8');
  assert.match(pageGuardSrc, /v\.verdict\.reason !== 'no-activation'/);
  const swSrc = readFileSync(join(ROOT, 'src/background/service-worker.ts'), 'utf8');
  assert.match(swSrc, /msg\.learnable !== false/);
});

test('SS-M1 & SS-M4: overlay-guard deduplicates hidden frames and avoids recursive timer loop', () => {
  const src = readFileSync(join(ROOT, 'src/content/overlay-guard.ts'), 'utf8');
  assert.match(src, /if \(hidden\.has\(frame\) \|\| hidden\.has\(target\)\) return;/);
  const followUpMatch = src.match(/followUpTimer\s*=\s*setTimeout\(\(\)\s*=>\s*\{([\s\S]*?)\},\s*FOLLOW_UP_MS\)/);
  assert.ok(followUpMatch, 'followUpTimer block should exist');
  assert.ok(!/scheduleScan\(\)/.test(followUpMatch[1]), 'followUpTimer must not call scheduleScan()');
  assert.match(followUpMatch[1], /scanTimer\s*===\s*null/);
});

test('SS-M2: guard-relay detaches hello listener once DOM parsing finishes', () => {
  const src = readFileSync(join(ROOT, 'src/content/guard-relay.ts'), 'utf8');
  assert.match(src, /document\.readyState === 'loading'/);
  assert.match(src, /document\.addEventListener\('DOMContentLoaded',\s*onDomReady,\s*\{\s*once:\s*true\s*\}\)/);
  assert.match(src, /document\.removeEventListener\(GUARD_HELLO_EVENT,\s*onHello\)/);
});

test('SS-M5: ubo-unbreak sits at index 1 in lists.json/meta.json and drop priority protects core lists', () => {
  const lists = JSON.parse(readFileSync(join(ROOT, 'filters/lists.json'), 'utf8')).lists;
  assert.equal(lists[0].id, 'quell-seed');
  assert.equal(lists[1].id, 'ubo-unbreak');
  const meta = JSON.parse(readFileSync(join(ROOT, 'src/generated/meta.json'), 'utf8'));
  assert.equal(meta.lists[0].id, 'quell-seed');
  assert.equal(meta.lists[1].id, 'ubo-unbreak');

  const swSrc = readFileSync(join(ROOT, 'src/background/service-worker.ts'), 'utf8');
  assert.match(swSrc, /DROP_PRIORITY/);
  assert.ok(!/largestDroppable/.test(swSrc), 'largestDroppable should be replaced with DROP_PRIORITY');
});

test('SS-M6: dark mode preview multi-tenant scoping, stop preview, shadow shell & print state', () => {
  const T0 = 1_760_000_000_000;
  // Normal domain covers subdomains
  const example = dp.startDarkPreview('example.com', T0);
  assert.equal(dp.darkPreviewCovers(example, 'www.example.com', T0 + 1000), true);
  // Multi-tenant suffix or public suffix only covers exact host, not sibling tenants
  const gh = dp.startDarkPreview('github.io', T0);
  assert.equal(dp.darkPreviewCovers(gh, 'github.io', T0 + 1000), true);
  assert.equal(dp.darkPreviewCovers(gh, 'alice.github.io', T0 + 1000), false);
  const wp = dp.startDarkPreview('wordpress.com', T0);
  assert.equal(dp.darkPreviewCovers(wp, 'blog.wordpress.com', T0 + 1000), false);

  const smartSrc = readFileSync(join(ROOT, 'src/content/dark-mode-smart.ts'), 'utf8');
  assert.match(smartSrc, /if \(isTopFrame\(\) && shellIsPainting\(\)\)/);
  assert.match(smartSrc, /setAttribute\('data-stampstack-off', ''\)/);
  assert.doesNotMatch(smartSrc, /if \(data\?\.paid\)\s*\{/);

  const dynSrc = readFileSync(join(ROOT, 'src/content/dark-mode-dynamic.ts'), 'utf8');
  assert.match(dynSrc, /stopDynamicDark\(\): void \{\s*pausedForPrint = false;\s*if \(!active\) return;/);
  assert.match(dynSrc, /injectShadowShell\(sr\)/);

  const popupHtml = readFileSync(join(ROOT, 'src/popup/popup.html'), 'utf8');
  assert.match(popupHtml, /id="darkPreviewStopBtn"/);
  for (const loc of ['de', 'en', 'es', 'fr', 'ja', 'pt_BR', 'ru', 'zh_CN', 'zh_TW']) {
    const msgs = JSON.parse(readFileSync(join(ROOT, `src/_locales/${loc}/messages.json`), 'utf8'));
    assert.ok(msgs.popup_dark_preview_stop?.message, `${loc} should define popup_dark_preview_stop`);
  }
});

test('SS-M7 & SS-M8: YouTube embed scriptlets respect allowlist and content.ts retries getOptions', () => {
  const ytFrames = readFileSync(join(ROOT, 'src/content/scriptlets-youtube-frames.ts'), 'utf8');
  assert.match(ytFrames, /!scope\.isTop && !scope\.registered/);
  const contentSrc = readFileSync(join(ROOT, 'src/content/content.ts'), 'utf8');
  assert.match(contentSrc, /async function refreshYoutubeOpts[\s\S]*?sendWithRetry<YoutubeOptionsData>/);
  assert.ok(!/chrome\.storage\.local\s*\.get\(STORAGE_KEY\)/.test(contentSrc));
});

test('SS-M9: ExtPay sender validation rejects foreign or content origins', () => {
  assert.equal(
    lic.isTrustedExtPaySender({
      id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      url: 'https://extensionpay.com/extension/stampstack/paid',
    }),
    true,
  );
  assert.equal(
    lic.isTrustedExtPaySender({
      id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      url: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/popup.html',
    }),
    true,
  );
  assert.equal(
    lic.isTrustedExtPaySender({
      id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      url: 'https://evil.example/page.html',
    }),
    false,
  );
  assert.equal(
    lic.isTrustedExtPaySender({
      id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      url: 'https://extensionpay.com/',
    }),
    false,
  );
});
