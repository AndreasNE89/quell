// Behaviour guards: the pure decisions (src/shared/page-guard.ts). The page side runs in real
// Chromium in page-guard-dom.test.mjs.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {  fileURLToPath , pathToFileURL } from 'node:url';
import { rmSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let g;

before(async () => {
  const outfile = join(tmpdir(), `ss-page-guard-${process.pid}.mjs`);
  await build({
    stdin: { contents: `export * from './src/shared/page-guard.ts';`, resolveDir: ROOT, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile,
    logLevel: 'silent',
  });
  g = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  process.on('exit', () => {
    try {
      rmSync(outfile);
    } catch {
      /* ignore */
    }
  });
});

const PAGE = ['www.news.example', 'www.news.example'];
const ctx = (over = {}) => ({
  activation: true,
  crossSiteFrame: false,
  clickedHere: true,
  click: { kind: 'plain', fullPageLayer: false },
  listener: 'root',
  defaultPrevented: false,
  url: 'https://ads.popnet.test/go?id=1',
  pageHosts: PAGE,
  ...over,
});
const allow = (over) => g.judgePopup(ctx(over)).allow;

test('pop-unders from a catch-all listener are blocked', () => {
  assert.equal(allow({}), false, 'click on text, listener on document');
  assert.equal(g.judgePopup(ctx({})).reason, 'page-click');
  assert.equal(allow({ listener: 'unknown' }), false, 'from a timer after the click');
  assert.equal(allow({ activation: false }), false, 'no user activation');
  // A pointer-styled widget opening a window is fine from its own listener, not from a catch-all
  // (sign-in windows excepted, tested below).
  assert.equal(allow({ click: { kind: 'pointer', fullPageLayer: false } }), false);
  assert.equal(allow({ click: { kind: 'pointer', fullPageLayer: false }, listener: 'element' }), true);
});

test('a click on an invisible full-page layer never opens a window, same site or not', () => {
  const v = g.judgePopup(ctx({ click: { kind: 'plain', fullPageLayer: true }, url: 'https://www.news.example/x' }));
  assert.deepEqual([v.allow, v.trap], [false, true]);
});

test('a link the user clicked: its own destination opens, a different site does not', () => {
  const link = { kind: 'link', href: 'https://partner.test/article', fullPageLayer: false };
  assert.equal(allow({ click: link, url: 'https://partner.test/article?ref=1' }), true, 'scripted target=_blank');
  assert.equal(allow({ click: link }), false, 'link hijacked by a catch-all');
  assert.equal(g.judgePopup(ctx({ click: link })).reason, 'link-hijack');
  assert.equal(allow({ click: link, defaultPrevented: true }), true, 'JS-handled link (preventDefault)');
  assert.equal(allow({ click: link, listener: 'element' }), true, 'listener on the link itself');
});

test('login, payment and share windows from buttons are allowed', () => {
  const button = { kind: 'control', fullPageLayer: false };
  for (const url of [
    'https://accounts.google.test/o/oauth2/auth?client_id=1',
    'https://www.paypal.test/checkoutnow?token=x',
    'https://twitter.test/intent/tweet?text=hi',
    '',
  ]) {
    assert.equal(allow({ click: button, url }), true, url || 'about:blank then navigated');
    assert.equal(allow({ click: button, url, listener: 'unknown' }), true, `${url} after an await`);
  }
  // Same site needs no click at all beyond the activation.
  assert.equal(allow({ url: 'https://help.news.example/chat' }), true);
  // Activation without a click the guard saw (keyboard on a focused control): lenient.
  assert.equal(allow({ click: null }), true);
});

test('third-party frames only open windows when they were clicked themselves', () => {
  const button = { kind: 'control', fullPageLayer: false };
  assert.equal(allow({ crossSiteFrame: true, clickedHere: false, click: null }), false);
  assert.equal(allow({ crossSiteFrame: true, clickedHere: true, click: button }), true);
});

test('the navigation after a blocked pop-up is held for a moment, the clicked link is not', () => {
  const nav = (over) =>
    g.judgeNavigation({
      armedAgoMs: 200,
      destination: 'https://ads.popnet.test/landing',
      sameDocument: false,
      formSubmission: false,
      clickedHref: null,
      pageHosts: PAGE,
      ...over,
    });
  assert.equal(nav({}), false, 'tab-under to another site');
  assert.equal(nav({ armedAgoMs: null }), true, 'nothing blocked');
  assert.equal(nav({ armedAgoMs: g.NAV_ARM_MS + 1 }), true, 'too long after');
  assert.equal(nav({ destination: 'https://www.news.example/next' }), true, 'same site');
  assert.equal(nav({ clickedHref: 'https://ads.popnet.test/landing#top' }), true, 'the link the user clicked');
  assert.equal(nav({ formSubmission: true }), true);
  assert.equal(nav({ sameDocument: true }), true);
});

test('click traps: only invisible, raised, full-page layers', () => {
  const base = {
    position: 'fixed',
    coverage: 1,
    opacity: 0,
    transparentBg: true,
    visibleContent: false,
    zIndex: 2147483647,
    crossSiteLink: true,
  };
  assert.equal(g.classifyLayer(base), 'link-trap');
  assert.equal(g.classifyLayer({ ...base, crossSiteLink: false }), 'layer');
  assert.equal(g.classifyLayer({ ...base, opacity: 1 }), 'link-trap', 'transparent and empty is invisible too');
  assert.equal(g.classifyLayer({ ...base, opacity: 1, visibleContent: true }), null, 'an interstitial you can see');
  assert.equal(g.classifyLayer({ ...base, opacity: 1, transparentBg: false }), null, 'a dimming backdrop');
  assert.equal(g.classifyLayer({ ...base, coverage: 0.5 }), null, 'a card');
  assert.equal(g.classifyLayer({ ...base, zIndex: 1 }), null, 'a stretched link inside a card');
  assert.equal(g.classifyLayer({ ...base, zIndex: null }), null);
  assert.equal(g.classifyLayer({ ...base, position: 'static' }), null);
});

test('notification prompts: only asked-for ones on a clean page, decided ones untouched', () => {
  const n = (over) =>
    g.judgeNotification({ permission: 'default', activation: true, crossSiteFrame: false, guardFired: false, ...over })
      .allow;
  assert.equal(n({}), true, 'a click on "Turn on alerts"');
  assert.equal(n({ activation: false }), false, 'on load');
  assert.equal(n({ crossSiteFrame: true }), false, 'from an ad frame');
  assert.equal(n({ guardFired: true }), false, 'on a page caught with a pop-under');
  assert.equal(n({ permission: 'granted', activation: false }), true, 'already allowed');
  assert.equal(n({ permission: 'denied', activation: false }), true, 'already refused: no prompt anyway');
});

test('hits are parsed strictly', () => {
  assert.deepEqual(g.parseGuardHit('{"kind":"popup","offenderHost":"Ads.Popnet.TEST"}'), {
    kind: 'popup',
    offenderHost: 'ads.popnet.test',
  });
  assert.deepEqual(g.parseGuardHit({ kind: 'overlay' }), { kind: 'overlay' });
  assert.deepEqual(g.parseGuardHit({ kind: 'clickjack', offenderHost: 'evil host/x' }), { kind: 'clickjack' });
  assert.equal(g.parseGuardHit({ kind: 'nope' }), null);
  assert.equal(g.parseGuardHit('not json'), null);
  assert.equal(g.parseGuardHit('x'.repeat(700)), null);
  assert.equal(g.isGuardToken('a'.repeat(32)), true);
  assert.equal(g.isGuardToken('A'.repeat(32)), false);
  assert.notEqual(g.guardHitEvent('a'.repeat(32)), g.guardCtlEvent('a'.repeat(32)));
});

test('a sign-in window opened from a real click goes through, whatever listens for the click', () => {
  // "Sign in with Google/Apple/Microsoft…" buttons often hand the click to a page-wide handler
  // (delegated listeners on document). Blocking those broke sign-in; an auth window is not an ad.
  const signIn = [
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=1&redirect_uri=https%3A%2F%2Fwww.news.example%2Fcb&response_type=code',
    'https://appleid.apple.com/auth/authorize?client_id=x&redirect_uri=https%3A%2F%2Fwww.news.example%2Fcb',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=x',
    'https://login.live.com/oauth20_authorize.srf?client_id=x',
    'https://www.facebook.com/v19.0/dialog/oauth?client_id=1&redirect_uri=https%3A%2F%2Fx.test',
    'https://github.com/login/oauth/authorize?client_id=x',
    'https://sso.publisher.test/oauth/authorize?client_id=abc&redirect_uri=https%3A%2F%2Fwww.news.example%2Fcb',
  ];
  for (const url of signIn) {
    for (const kind of ['plain', 'pointer']) {
      const v = g.judgePopup(ctx({ url, click: { kind, fullPageLayer: false } }));
      assert.deepEqual([v.allow, v.reason], [true, 'sign-in'], `${kind}: ${url}`);
    }
  }
});

test('the sign-in allowance never opens a door for ads', () => {
  const blocked = (over) => g.judgePopup(ctx(over)).allow === false;
  const auth = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=1&redirect_uri=x';
  // Still needs the user's click, in this frame, and never through an invisible full-page layer.
  assert.ok(blocked({ url: auth, activation: false }));
  assert.ok(blocked({ url: auth, crossSiteFrame: true, clickedHere: false }));
  assert.ok(blocked({ url: auth, click: { kind: 'plain', fullPageLayer: true } }));
  // Look-alikes and ad redirects stay blocked.
  for (const url of [
    'https://ads.popnet.test/go?id=1',
    'https://accounts.google.com.popnet.test/oauth2/auth?client_id=1',
    'https://ads.popnet.test/oauth?redirect_uri=https%3A%2F%2Fx.test', // no client_id
    'https://ads.popnet.test/go?client_id=1&redirect_uri=https%3A%2F%2Fx.test', // not an auth path
    'https://www.facebook.com/somepage',
    'https://github.com/sponsored',
    'http://accounts.google.com/o/oauth2/auth?client_id=1&redirect_uri=x', // not https
  ]) {
    assert.ok(blocked({ url }), url);
    assert.ok(blocked({ url, click: { kind: 'pointer', fullPageLayer: false } }), `pointer: ${url}`);
  }
});
