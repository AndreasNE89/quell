import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {  fileURLToPath , pathToFileURL } from 'node:url';
import { rmSync, readFileSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let mod;

before(async () => {
  const out = await build({
    stdin: {
      contents: `export {
  isLicenseEffectivelyPaid,
  resolveDarkModeForHost,
  hostsWithForceOff,
  hostsWithForceOn,
  isHttpOrHttpsUrl,
  isExtensionRestrictedHostname,
  isDarkModeInjectibleUrl,
  licenseChangeIsVisible,
  isWithinDarkSchedule,
  nextDarkScheduleBoundaryMs,
} from './src/shared/dark-mode.js';
export { LICENSE_GRACE_MS, LICENSE_FUTURE_SKEW_MS } from './src/shared/constants.js';`,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
  });
  mod = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
});

test('should treat unpaid license as not paid', () => {
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: false, verifiedAt: Date.now() }), false);
});

test('should reject paid without verifiedAt', () => {
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: null }), false);
});

test('should honor paid within grace window', () => {
  const now = 1_000_000_000_000;
  assert.equal(
    mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: now - 1000 }, now),
    true,
  );
});

test('a verify stamp days in the future does not hold paid open', () => {
  // Grace is measured from the stamp, so a forged one would keep it open for good.
  const now = 1_000_000_000_000;
  const day = 24 * 60 * 60 * 1000;
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: now + 365 * day }, now), false);
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: now + 2 * day }, now), false);
  // An hour of clock skew is tolerated, as loadLicense tolerates it.
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: now + 60 * 60 * 1000 }, now), true);
  // What a hand-edited storage entry would hold.
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: 9e15 }, now), false);
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: Infinity }, now), false);
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: now + mod.LICENSE_FUTURE_SKEW_MS }, now), true);
  assert.equal(mod.isLicenseEffectivelyPaid({ paid: true, verifiedAt: now + mod.LICENSE_FUTURE_SKEW_MS + 1 }, now), false);
});

test('only a license write that changes the paid state or email is worth a redraw', () => {
  const at = (verifiedAt, over = {}) => ({ paid: false, provider: 'extensionpay', verifiedAt, ...over });
  assert.equal(mod.licenseChangeIsVisible(undefined), false);
  // A re-verify with the same answer moves only the stamp.
  assert.equal(mod.licenseChangeIsVisible({ oldValue: at(1), newValue: at(2) }), false);
  assert.equal(mod.licenseChangeIsVisible({ oldValue: at(1, { paid: true }), newValue: at(2, { paid: true }) }), false);
  assert.equal(mod.licenseChangeIsVisible({ oldValue: at(1), newValue: at(2, { paid: true }) }), true);
  assert.equal(mod.licenseChangeIsVisible({ oldValue: at(1, { paid: true }), newValue: at(2) }), true);
  assert.equal(mod.licenseChangeIsVisible({ oldValue: at(1, { paid: true }), newValue: at(2, { paid: true, email: 'a@b.c' }) }), true);
  // First write ever, and a cleared entry.
  assert.equal(mod.licenseChangeIsVisible({ newValue: at(2) }), false);
  assert.equal(mod.licenseChangeIsVisible({ newValue: at(2, { paid: true }) }), true);
  assert.equal(mod.licenseChangeIsVisible({ oldValue: at(1, { paid: true }) }), true);
});

test('should expire paid after grace window', () => {
  const now = 1_000_000_000_000;
  assert.equal(
    mod.isLicenseEffectivelyPaid(
      { paid: true, verifiedAt: now - mod.LICENSE_GRACE_MS - 1 },
      now,
    ),
    false,
  );
});

test('should not apply dark mode when unpaid', () => {
  const r = mod.resolveDarkModeForHost({
    paid: false,
    enabled: true,
    overrides: { 'example.com': 'on' },
    hostname: 'example.com',
  });
  assert.equal(r.apply, false);
});

test('should treat force-on override as off when license unpaid (lapse gate)', () => {
  // Paid→unpaid (grace expiry / cancel): per-site force-on must not keep dark mode alive.
  const r = mod.resolveDarkModeForHost({
    paid: false,
    enabled: false,
    overrides: { 'example.com': 'on' },
    hostname: 'example.com',
  });
  assert.equal(r.apply, false);
  assert.equal(r.override, null);
});

test('should expire cached paid after grace so open-tab refresh sees unpaid', () => {
  const now = 1_700_000_000_000;
  const expired = {
    paid: true,
    verifiedAt: now - mod.LICENSE_GRACE_MS - 60_000,
  };
  assert.equal(mod.isLicenseEffectivelyPaid(expired, now), false);
  assert.equal(
    mod.resolveDarkModeForHost({
      paid: mod.isLicenseEffectivelyPaid(expired, now),
      enabled: true,
      overrides: {},
      hostname: 'example.com',
    }).apply,
    false,
  );
});

test('should follow global when no override', () => {
  assert.equal(
    mod.resolveDarkModeForHost({
      paid: true,
      enabled: true,
      overrides: {},
      hostname: 'news.example.com',
    }).apply,
    true,
  );
  assert.equal(
    mod.resolveDarkModeForHost({
      paid: true,
      enabled: false,
      overrides: {},
      hostname: 'news.example.com',
    }).apply,
    false,
  );
});

test('should force off even when global enabled', () => {
  const r = mod.resolveDarkModeForHost({
    paid: true,
    enabled: true,
    overrides: { 'example.com': 'off' },
    hostname: 'www.example.com',
  });
  assert.equal(r.apply, false);
  assert.equal(r.override, 'off');
});

test('should force on even when global disabled', () => {
  const r = mod.resolveDarkModeForHost({
    paid: true,
    enabled: false,
    overrides: { 'example.com': 'on' },
    hostname: 'example.com',
  });
  assert.equal(r.apply, true);
  assert.equal(r.override, 'on');
});

// resolveDarkModeForHost has no pause/allowlist inputs — paid dark mode is gated only by
// license + enabled + per-host override (SW registers dark CSS independently of ad pause).
test('should apply when paid+enabled regardless of unrelated blocking state', () => {
  const r = mod.resolveDarkModeForHost({
    paid: true,
    enabled: true,
    overrides: {},
    hostname: 'wikipedia.org',
  });
  assert.equal(r.apply, true);
});

test('should list force-on and force-off hosts', () => {
  const overrides = { 'a.com': 'on', 'b.com': 'off', 'c.com': 'on' };
  assert.deepEqual(mod.hostsWithForceOn(overrides).sort(), ['a.com', 'c.com']);
  assert.deepEqual(mod.hostsWithForceOff(overrides), ['b.com']);
});

test('should accept http(s) tab urls only', () => {
  assert.equal(mod.isHttpOrHttpsUrl('https://example.com/'), true);
  assert.equal(mod.isHttpOrHttpsUrl('http://localhost:3000'), true);
  assert.equal(mod.isHttpOrHttpsUrl('chrome://extensions'), false);
  assert.equal(mod.isHttpOrHttpsUrl('about:blank'), false);
  assert.equal(mod.isHttpOrHttpsUrl(null), false);
});

test('should mark Chrome Web Store hosts as restricted', () => {
  assert.equal(mod.isExtensionRestrictedHostname('chrome.google.com'), true);
  assert.equal(mod.isExtensionRestrictedHostname('chromewebstore.google.com'), true);
  assert.equal(mod.isExtensionRestrictedHostname('example.com'), false);
});

test('should not inject dark mode on restricted https urls', () => {
  const devconsole =
    'https://chrome.google.com/u/1/webstore/devconsole/1f8d61af-6eca-4c07-8551-2613a81caae5';
  assert.equal(mod.isDarkModeInjectibleUrl(devconsole), false);
  assert.equal(mod.isDarkModeInjectibleUrl('https://news.ycombinator.com/'), true);
  assert.equal(mod.isDarkModeInjectibleUrl('chrome://extensions'), false);
});

// --- document_start scrim ---------------------------------------------------------------
// The registered sheet darkened only the `html` canvas, which does not prevent the flash:
// virtually every site paints its own `body` background over that canvas, so the user saw white
// until the engine reached `body`. These assert the scrim's shape and — more importantly — that
// it can always be removed, since a scrim that sticks is a blanked page.

test('the scrim covers the viewport and cannot swallow clicks', () => {
  const css = readFileSync(join(ROOT, 'src', 'content', 'dark-mode.css'), 'utf8');
  const rule = /::before\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, 'expected a ::before scrim rule');
  const body = rule[1];
  assert.match(body, /position:\s*fixed/);
  assert.match(body, /inset:\s*0/);
  assert.match(body, /pointer-events:\s*none/, 'the scrim must never intercept a click');
  assert.match(body, /background-color:\s*#1c1c1e/);
});

test('the scrim has two independent removal paths', () => {
  const css = readFileSync(join(ROOT, 'src', 'content', 'dark-mode.css'), 'utf8');
  // 1. the engine reports its first pass done
  assert.match(css, /:not\(\[data-stampstack-ready\]\)::before/);
  // 2. a CSS animation lifts it even if the script never runs at all
  assert.match(css, /animation:\s*stampstack-scrim-lift/);
  assert.match(css, /@keyframes\s+stampstack-scrim-lift/);
});

test('the off switch removes the scrim as well as the canvas', () => {
  // Toggling dark mode off in a live tab must not leave a dark rectangle behind, and
  // registered CSS cannot be removed from a loaded document — only made to stop matching.
  const css = readFileSync(join(ROOT, 'src', 'content', 'dark-mode.css'), 'utf8');
  const scrimSelector = /html:where\(:not\(\[data-stampstack-off\]\)\):not\(\[data-stampstack-ready\]\)::before/;
  assert.match(css, scrimSelector, 'the scrim must also be gated on data-stampstack-off');
});

test('the engine lifts the scrim on both completion and shutdown', () => {
  const src = readFileSync(join(ROOT, 'src', 'content', 'dark-mode-dynamic.ts'), 'utf8');
  assert.match(src, /function liftScrim/);
  assert.match(src, /data-stampstack-ready/);
  // A timer too: neither the ready path nor the CSS animation covers "engine started, threw
  // mid-drain" — the first never fires, and the second only applies when the engine never ran.
  // In a hidden tab it waits for the pass to finish or the tab to be shown (see the DOM tests).
  assert.match(src, /setTimeout\(\(\) => scrimFallback\(gen\), 1600\)/);
  assert.match(src, /function scrimFallback[\s\S]{0,400}liftScrim\(\)/);
  // Shutdown must not wait for a timer.
  assert.match(src, /stopDynamicDark\(\): void \{[\s\S]{0,200}liftScrim\(\)/);
});

test('nextDarkScheduleBoundaryMs finds the exact flip minute across DST spring-forward and fall-back (P1-4)', () => {
  const MIN = 60_000;
  // Model America/New_York spring-forward: 2026-03-08 01:59 EST (-5h) -> 03:00 EDT (-4h) at UTC 07:00.
  const springUtc = Date.UTC(2026, 2, 8, 7, 0, 0);
  const springLocalMin = (ms) => {
    const offsetMin = ms < springUtc ? -300 : -240;
    const total = Math.floor(ms / MIN) + offsetMin;
    return ((total % 1440) + 1440) % 1440;
  };
  // Schedule 20:00 -> 02:30: at 01:30 EST (UTC 06:30) it is active; 02:30 does not exist so
  // active flips to false at 03:00 EDT (UTC 07:00), NOT 03:30 EDT (UTC 07:30).
  const bSpring = mod.nextDarkScheduleBoundaryMs(
    { enabled: true, start: '20:00', end: '02:30' },
    new Date(Date.UTC(2026, 2, 8, 6, 30, 0)),
    springLocalMin,
  );
  assert.equal(bSpring, springUtc);

  // Schedule 02:15 -> 02:45 lies completely inside the skipped hour: must find tomorrow's 02:15 EDT (UTC 06:15).
  const bSkipped = mod.nextDarkScheduleBoundaryMs(
    { enabled: true, start: '02:15', end: '02:45' },
    new Date(Date.UTC(2026, 2, 8, 6, 30, 0)),
    springLocalMin,
  );
  assert.equal(bSkipped, Date.UTC(2026, 2, 9, 6, 15, 0));

  // Model America/New_York fall-back: 2026-11-01 01:59 EDT (-4h) -> 01:00 EST (-5h) at UTC 06:00.
  const fallUtc = Date.UTC(2026, 10, 1, 6, 0, 0);
  const fallLocalMin = (ms) => {
    const offsetMin = ms < fallUtc ? -240 : -300;
    const total = Math.floor(ms / MIN) + offsetMin;
    return ((total % 1440) + 1440) % 1440;
  };
  const fallSched = { enabled: true, start: '01:30', end: '07:00' };
  // At 01:45 EDT (UTC 05:45), active is true; when clock falls back to 01:00 EST (UTC 06:00), active flips to false!
  assert.equal(
    mod.nextDarkScheduleBoundaryMs(fallSched, new Date(Date.UTC(2026, 10, 1, 5, 45, 0)), fallLocalMin),
    fallUtc,
  );
  // At 01:15 EST (UTC 06:15), active is false; at second 01:30 EST (UTC 06:30), active flips back to true!
  assert.equal(
    mod.nextDarkScheduleBoundaryMs(fallSched, new Date(Date.UTC(2026, 10, 1, 6, 15, 0)), fallLocalMin),
    Date.UTC(2026, 10, 1, 6, 30, 0),
  );
});
