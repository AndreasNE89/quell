// Pop-up ad overlay guard: the pure scoring rules (src/shared/overlay-guard.ts).
// The DOM measuring and the frame → parent hand-off are covered in overlay-guard-dom.test.mjs.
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
  const out = await build({
    stdin: {
      contents: `export * from './src/shared/overlay-guard.ts';
        export { registrableDomainGuess } from './src/shared/hostname.ts';`,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
  });
  g = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
});

/** The fake-chat template seen on kcyjhawac.in, as measured in its frame. */
const TEMPLATE = {
  thirdParty: true,
  elementCount: 14,
  closeAdText: true,
  closeBtnId: true,
  adBadge: true,
  maxZ: true,
  pointerCover: true,
  hiddenTracker: true,
  chatBait: true,
  formFields: false,
};

test('text matchers', () => {
  for (const t of ['Close Ad', 'Close Ad ×', 'close ad x', '  CLOSE   AD ✕ ']) assert.ok(g.isCloseAdText(t), t);
  for (const t of ['Close', 'Close ×', 'Close advertisement panel', 'Close Adobe', 'Closed ad']) {
    assert.equal(g.isCloseAdText(t), false, t);
  }
  for (const t of ['Ad', ' ad ', 'Advertisement', 'Sponsored']) assert.ok(g.isAdBadgeText(t), t);
  for (const t of ['Add', 'Ad choices', 'Read more']) assert.equal(g.isAdBadgeText(t), false, t);
  assert.ok(g.hasChatBait('Erika is typing... I`m alone today... Join me!'));
  assert.ok(g.hasChatBait('Anna sent you a message'));
  assert.ok(g.hasChatBait('You have 1 new message'));
  assert.equal(g.hasChatBait('Join the meeting to continue'), false);
  assert.ok(g.isCloseButtonId('closeBtn'));
  assert.ok(g.isCloseButtonId('close-button'));
  assert.equal(g.isCloseButtonId('closeButtonWrapper'), false);
  assert.ok(g.isMaxZ('2147483647'));
  assert.ok(g.isMaxZ(2147483000));
  assert.equal(g.isMaxZ('9999'), false);
  assert.equal(g.isMaxZ('auto'), false);
  assert.ok(g.isTrackerUrl(`https://x.example/p.gif?${'a=1&'.repeat(60)}`));
  assert.equal(g.isTrackerUrl('https://x.example/logo.png?v=3'), false);
});

test('third-party frame by registrable domain', () => {
  assert.equal(g.registrableDomainGuess('a.b.kcyjhawac.in'), 'kcyjhawac.in');
  assert.equal(g.registrableDomainGuess('news.bbc.co.uk'), 'bbc.co.uk');
  assert.equal(g.registrableDomainGuess('me.github.io'), 'me.github.io');
  assert.equal(g.isThirdPartyFrame('kcyjhawac.in', 'www.reddit.com'), true);
  assert.equal(g.isThirdPartyFrame('static.reddit.com', 'www.reddit.com'), false);
  assert.equal(g.isThirdPartyFrame('ads.example', null), false, 'unknown top is not third-party');
});

test('the fake-chat ad frame template is blocked', () => {
  const v = g.scoreFrame(TEMPLATE);
  assert.equal(v.block, true, v.signals.join());
});

test('the template still blocks with only two supporting signals', () => {
  const v = g.scoreFrame({
    ...TEMPLATE,
    elementCount: 300,
    closeBtnId: false,
    pointerCover: false,
    hiddenTracker: false,
    chatBait: false,
  });
  assert.equal(v.block, false, 'ad badge alone is not enough');
  assert.equal(g.scoreFrame({ ...TEMPLATE, elementCount: 300, closeBtnId: false, pointerCover: false, chatBait: false }).block, true);
});

test('each required signal is required', () => {
  assert.equal(g.scoreFrame({ ...TEMPLATE, thirdParty: false }).block, false, 'same-site frame');
  assert.equal(g.scoreFrame({ ...TEMPLATE, closeAdText: false }).block, false, 'no Close Ad text');
  assert.equal(g.scoreFrame({ ...TEMPLATE, maxZ: false }).block, false, 'no max z-index');
  assert.equal(g.scoreFrame({ ...TEMPLATE, formFields: true }).block, false, 'form fields veto');
});

test('a third-party cookie consent frame is left alone', () => {
  // Max z-index, small DOM, clickable backdrop, a close button — but no "Close Ad" and has toggles.
  const v = g.scoreFrame({
    thirdParty: true,
    elementCount: 60,
    closeAdText: false,
    closeBtnId: true,
    adBadge: false,
    maxZ: true,
    pointerCover: true,
    hiddenTracker: false,
    chatBait: false,
    formFields: true,
  });
  assert.equal(v.block, false);
});

test('a third-party chat widget frame (Intercom-like) is left alone', () => {
  const v = g.scoreFrame({
    thirdParty: true,
    elementCount: 40,
    closeAdText: false,
    closeBtnId: true,
    adBadge: false,
    maxZ: true,
    pointerCover: false,
    hiddenTracker: true,
    chatBait: true,
    formFields: false,
  });
  assert.equal(v.block, false);
});

test('injected overlay: the template is hidden, look-alikes are not', () => {
  const ad = {
    closeAdText: true,
    adBadge: true,
    maxZ: true,
    fixed: true,
    formFields: false,
    elementCount: 12,
    textLength: 80,
  };
  assert.equal(g.scoreInjected(ad).block, true);
  assert.equal(g.scoreInjected({ ...ad, adBadge: false }).block, false, 'chat bubble: no Ad badge');
  assert.equal(g.scoreInjected({ ...ad, closeAdText: false }).block, false, 'site modal: plain Close');
  assert.equal(g.scoreInjected({ ...ad, formFields: true }).block, false, 'cookie/login dialog');
  assert.equal(g.scoreInjected({ ...ad, maxZ: false }).block, false);
  assert.equal(g.scoreInjected({ ...ad, fixed: false }).block, false, 'in-flow content');
  assert.equal(g.scoreInjected({ ...ad, elementCount: 2000 }).block, false, 'a site shell');
  assert.equal(g.scoreInjected({ ...ad, textLength: 5000 }).block, false, 'an article');
});

test('overlay message tag requires a valid 128-bit hex nonce', () => {
  const nonce = '0123456789abcdef0123456789abcdef';
  assert.ok(g.isOverlayMessage({ tag: g.OVERLAY_MESSAGE_TAG, v: 1, nonce }));
  assert.equal(g.isOverlayMessage({ tag: g.OVERLAY_MESSAGE_TAG, v: 1 }), false, 'unauthenticated static payload must be rejected');
  assert.equal(g.isOverlayMessage({ tag: g.OVERLAY_MESSAGE_TAG, v: 1, nonce: 'short' }), false);
  assert.equal(g.isOverlayMessage({ tag: g.OVERLAY_MESSAGE_TAG, v: 1, nonce: 'g'.repeat(32) }), false);
  assert.equal(g.isOverlayMessage({ tag: g.OVERLAY_MESSAGE_TAG, v: 2, nonce }), false);
  assert.equal(g.isOverlayMessage('stampstack:overlay-ad'), false);
  assert.equal(g.isOverlayMessage(null), false);
});
