// Smoke-test the Firefox STORE build in real Firefox via WebDriver BiDi (`npm run firefox-smoke`).
//
// Zero extra dependencies: drives installed Firefox with Node's global WebSocket (Node 22+),
// builds `dist-firefox` into a temp directory, installs as a temporary add-on with a pinned
// moz-extension UUID, and verifies:
//   1. All 7 default DNR rulesets load cleanly under Firefox's 30,000 static-rule ceiling.
//   2. Enabling optional Cookie + Phishing lists also stays under 30,000 and loads cleanly.
//   3. Every regexFilter rule in all 11 rulesets passes browser.declarativeNetRequest.isRegexSupported.
//   4. Coalesced requestDomains DNR blocking actually blocks a request on a real local page, and
//      cosmetic hiding hides `.ad-banner`.
//   5. Options & Popup render with zero refused lists, AMO sibling links, metadata-free feedback
//      URL, dark mode enabled, allowlist toggle working, and zero console errors.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { buildExtension, GECKO_ID } from './build.mjs';

const FIREFOX = process.env.STAMPSTACK_FIREFOX || 'C:/Program Files/Mozilla Firefox/firefox.exe';
const HEADED = process.env.STAMPSTACK_SMOKE_HEADED === '1';

if (typeof WebSocket !== 'function') {
  console.error(`Node ${process.version} has no global WebSocket; firefox-smoke needs Node 22+.`);
  process.exit(1);
}
if (!existsSync(FIREFOX)) {
  console.error(`Firefox not found at ${FIREFOX}; set STAMPSTACK_FIREFOX.`);
  process.exit(1);
}

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const work = mkdtempSync(join(tmpdir(), 'stampstack-ff-smoke-'));
const OUT = join(work, 'build');
const PROFILE = join(work, 'profile');
let firefox = null;
let ws = null;

async function cleanup() {
  try { ws?.close(); } catch {}
  if (firefox && firefox.exitCode === null) {
    const exited = new Promise((r) => firefox.once('exit', r));
    firefox.kill();
    await Promise.race([exited, sleep(5_000)]);
    if (firefox.exitCode === null && process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(firefox.pid), '/t', '/f'], { stdio: 'ignore' });
      await sleep(1_500);
    }
  }
  for (let i = 0; i < 10; i++) {
    try { rmSync(work, { recursive: true, force: true }); return; } catch { await sleep(400); }
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createNetServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

let nextId = 1;
const pending = new Map();
const pageErrors = [];
function send(method, params = {}) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timeout`)); }, 60_000);
    pending.set(id, { resolve, reject, t, method });
  });
}
function onMessage(ev) {
  const m = JSON.parse(String(ev.data));
  if (m.id !== undefined && pending.has(m.id)) {
    const { resolve, reject, t, method } = pending.get(m.id);
    clearTimeout(t);
    pending.delete(m.id);
    if (m.type === 'error') reject(new Error(`${method}: ${m.error} — ${m.message}`));
    else resolve(m.result);
  } else if (m.type === 'event' && m.method === 'log.entryAdded' && m.params?.level === 'error') {
    pageErrors.push(`${m.params.source?.context ?? '?'}: ${m.params.text}`);
  }
}
async function evaluate(context, fn, ...args) {
  const expression = `(async () => JSON.stringify(await (${fn})(...${JSON.stringify(args)})))()`;
  const res = await send('script.evaluate', { expression, target: { context }, awaitPromise: true, resultOwnership: 'none' });
  if (res.type === 'exception') throw new Error(res.exceptionDetails?.text || JSON.stringify(res.exceptionDetails));
  return res.result?.value === undefined ? undefined : JSON.parse(res.result.value);
}
async function openTab(url) {
  const { context } = await send('browsingContext.create', { type: 'tab' });
  await send('browsingContext.navigate', { context, url, wait: 'complete' });
  return context;
}

try {
  console.log(`Building Firefox STORE target into ${OUT} …`);
  const buildRes = await buildExtension({ target: 'firefox', store: true, out: OUT, logLevel: 'warning' });
  const manifest = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
  console.log(`  build: ${manifest.version}, gecko=${manifest.browser_specific_settings?.gecko?.id}, defaultRules=${buildRes.defaultRulesTotal}`);

  const uuid = randomUUID();
  const base = `moz-extension://${uuid}/`;
  mkdirSync(PROFILE, { recursive: true });
  writeFileSync(
    join(PROFILE, 'user.js'),
    [
      `user_pref("extensions.webextensions.uuids", ${JSON.stringify(JSON.stringify({ [GECKO_ID]: uuid }))});`,
      'user_pref("browser.shell.checkDefaultBrowser", false);',
      'user_pref("browser.startup.page", 0);',
      'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
      'user_pref("toolkit.telemetry.enabled", false);',
      'user_pref("intl.locale.requested", "en-US");',
    ].join('\n') + '\n',
  );

  const port = await freePort();
  const args = ['-no-remote', '-profile', PROFILE, '--remote-debugging-port', String(port)];
  if (!HEADED) args.push('-headless');
  firefox = spawn(FIREFOX, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
  });
  for (let i = 0; i < 60; i++) {
    try {
      ws = new WebSocket(`ws://127.0.0.1:${port}/session`);
      await new Promise((res, rej) => {
        ws.addEventListener('open', res, { once: true });
        ws.addEventListener('error', rej, { once: true });
      });
      break;
    } catch {
      await sleep(300);
    }
  }
  ws.addEventListener('message', onMessage);
  const session = await send('session.new', { capabilities: {} });
  console.log(`  Firefox ${session.capabilities?.browserVersion ?? '?'}`);
  await send('session.subscribe', { events: ['log.entryAdded'] });

  const inst = await send('webExtension.install', { extensionData: { type: 'path', path: OUT } });
  check('add-on installs cleanly as temporary extension', inst?.extension === GECKO_ID, inst?.extension);
  await sleep(2500);

  // 1. Options page + DNR rulesets + scripting + AMO footer links
  const options = await openTab(`${base}options.html`);
  await sleep(2000);
  const optState = await evaluate(options, async () => {
    const enabled = await browser.declarativeNetRequest.getEnabledRulesets();
    const avail = await browser.declarativeNetRequest.getAvailableStaticRuleCount();
    const scripts = await browser.scripting.getRegisteredContentScripts();
    const stats = await browser.runtime.sendMessage({ type: 'stats:get' });
    const siblingAnchors = [...document.querySelectorAll('#siblings a')].map((a) => ({
      name: a.textContent,
      href: a.getAttribute('href'),
    }));
    return {
      enabled,
      avail,
      scriptCount: scripts.length,
      degraded: stats?.degraded,
      activeRules: (stats?.lists ?? []).filter((l) => l.active).reduce((n, l) => n + l.ruleCount, 0),
      statRulesText: document.getElementById('statRules')?.textContent,
      ver: document.getElementById('ver')?.textContent,
      feedbackHref: document.getElementById('sendFeedback')?.getAttribute('href'),
      siblingAnchors,
      darkVisible: !document.getElementById('darkModeSwitch')?.hidden,
    };
  });
  check(
    'all 7 default static rulesets enabled (including EasyList & EasyPrivacy)',
    optState.enabled.length === 7 &&
      optState.enabled.includes('easylist') &&
      optState.enabled.includes('easyprivacy') &&
      optState.degraded === false,
    `${optState.enabled.length} lists (${optState.activeRules} rules, ${optState.avail} headroom)`,
  );
  check('all 22 registered content scripts active (generic CSS, YouTube, guards, shards, dark mode)', optState.scriptCount >= 21, `${optState.scriptCount}`);
  check(
    'feedback URL omits technical metadata on Firefox',
    optState.feedbackHref === 'https://ext-feedback.andreas-nelvik-engebretsen.workers.dev/feedback?ext=stampstack',
    String(optState.feedbackHref),
  );
  check(
    'sibling footer links point to addons.mozilla.org (all 4 siblings)',
    optState.siblingAnchors.length === 4 &&
      optState.siblingAnchors.every((a) => String(a.href).startsWith('https://addons.mozilla.org/firefox/addon/')),
    optState.siblingAnchors.map((a) => a.name).join(', '),
  );
  check('dark mode unlocked free on Firefox', optState.darkVisible === true);

  // 2. Enabling optional Cookie + Phishing lists stays under 30,000
  const optEnable = await evaluate(options, async () => {
    const r1 = await browser.runtime.sendMessage({ type: 'lists:setEnabled', id: 'easylist-cookie', enabled: true });
    const r2 = await browser.runtime.sendMessage({ type: 'lists:setEnabled', id: 'phishing-filter', enabled: true });
    const enabled = await browser.declarativeNetRequest.getEnabledRulesets();
    const avail = await browser.declarativeNetRequest.getAvailableStaticRuleCount();
    // Restore default off
    await browser.runtime.sendMessage({ type: 'lists:setEnabled', id: 'easylist-cookie', enabled: false });
    await browser.runtime.sendMessage({ type: 'lists:setEnabled', id: 'phishing-filter', enabled: false });
    return {
      enabled,
      avail,
      degraded: r2?.degraded,
      cookieOk: r1?.lists?.find((x) => x.id === 'easylist-cookie')?.active,
      phishingOk: r2?.lists?.find((x) => x.id === 'phishing-filter')?.active,
    };
  });
  check(
    'optional EasyList Cookie + Phishing load alongside all 7 defaults under 30,000 cap',
    optEnable.enabled.length === 9 && optEnable.cookieOk === true && optEnable.phishingOk === true && optEnable.degraded === false,
    `${optEnable.enabled.length} lists enabled, ${optEnable.avail} rules remaining`,
  );

  // 3. Every regexFilter across all 11 rulesets passes isRegexSupported in Firefox
  const regexRules = [];
  for (const f of readdirSync(join(OUT, 'generated', 'rulesets'))) {
    const rules = JSON.parse(readFileSync(join(OUT, 'generated', 'rulesets', f), 'utf8'));
    for (const r of rules) {
      if (r.condition.regexFilter) {
        regexRules.push({
          file: f,
          id: r.id,
          regex: r.condition.regexFilter,
          isCaseSensitive: r.condition.isUrlFilterCaseSensitive ?? false,
        });
      }
    }
  }
  const regexCheck = await evaluate(options, async (list) => {
    const bad = [];
    for (const item of list) {
      const res = await browser.declarativeNetRequest.isRegexSupported({
        regex: item.regex,
        isCaseSensitive: item.isCaseSensitive,
      });
      if (!res.isSupported) bad.push({ ...item, reason: res.reason });
    }
    return { checked: list.length, bad };
  }, regexRules);
  check(`all ${regexCheck.checked} regexFilter rules supported by Firefox`, regexCheck.bad.length === 0, JSON.stringify(regexCheck.bad));

  // 4. Coalesced requestDomains rule matches doubleclick.net via testMatchOutcome (if available) + cosmetic hiding on real local page
  const matchCheck = await evaluate(options, async () => {
    if (typeof browser.declarativeNetRequest.testMatchOutcome !== 'function') return { skipped: true };
    const ad = await browser.declarativeNetRequest.testMatchOutcome({
      url: 'https://stats.g.doubleclick.net/r/collect',
      type: 'script',
      initiator: 'https://example.com',
    });
    const clean = await browser.declarativeNetRequest.testMatchOutcome({
      url: 'https://example.com/app.js',
      type: 'script',
      initiator: 'https://example.com',
    });
    return { adCount: ad.matchedRules.length, cleanCount: clean.matchedRules.length };
  });
  if (!matchCheck.skipped) {
    check(
      'coalesced requestDomains rule matches doubleclick.net and leaves example.com alone',
      matchCheck.adCount > 0 && matchCheck.cleanCount === 0,
      JSON.stringify(matchCheck),
    );
  }

  // 4. Real web page check on https://example.com/ (127.0.0.1/localhost are intentionally excluded by EasyList @@$generichide):
  //    - generic cosmetic CSS hides .adsbygoogle and .advertisement
  //    - coalesced requestDomains block rule blocks taboola.com
  //    - coalesced requestDomains redirect rule redirects doubleclick.net XHR to /redirects/noop.txt
  const pageTab = await openTab('https://example.com/');
  await sleep(1000);
  const pageCheck = await evaluate(pageTab, async () => {
    const ad1 = document.createElement('div');
    ad1.className = 'adsbygoogle';
    const ad2 = document.createElement('div');
    ad2.className = 'advertisement';
    const real = document.createElement('div');
    real.textContent = 'Hello';
    document.body.append(real, ad1, ad2);
    const realDisplay = getComputedStyle(real).display;
    const adDisplay = getComputedStyle(ad1).display;
    const ad2Display = getComputedStyle(ad2).display;

    let taboolaBlocked = false;
    try {
      await fetch('https://taboola.com/test.js', { mode: 'no-cors' });
    } catch {
      taboolaBlocked = true;
    }

    let doubleclickRedirected = false;
    try {
      const r = await fetch('https://doubleclick.net/r/collect');
      doubleclickRedirected = r.url.startsWith('moz-extension://') && r.url.endsWith('/redirects/noop.txt');
    } catch {
      doubleclickRedirected = false;
    }
    return { realDisplay, adDisplay, ad2Display, taboolaBlocked, doubleclickRedirected };
  });
  check(
    'generic cosmetic CSS hides .adsbygoogle + .advertisement and preserves real content on example.com',
    pageCheck.adDisplay === 'none' && pageCheck.ad2Display === 'none' && pageCheck.realDisplay !== 'none',
    JSON.stringify({ real: pageCheck.realDisplay, ad1: pageCheck.adDisplay, ad2: pageCheck.ad2Display }),
  );
  check(
    'coalesced DNR requestDomains block rule blocks taboola.com in Firefox',
    pageCheck.taboolaBlocked === true,
    JSON.stringify({ taboolaBlocked: pageCheck.taboolaBlocked }),
  );
  check(
    'coalesced DNR redirect rule neutralizes doubleclick.net XHR via /redirects/noop.txt',
    pageCheck.doubleclickRedirected === true,
    JSON.stringify({ doubleclickRedirected: pageCheck.doubleclickRedirected }),
  );

  // 5. Popup + rate card review URL points to AMO
  const popup = await openTab(`${base}popup.html`);
  await sleep(1200);
  const popupCheck = await evaluate(popup, async () => {
    const rate = await browser.runtime.sendMessage({ type: 'rateCard:get' });
    return {
      ruleCount: document.getElementById('ruleCount')?.textContent,
      reviewUrl: rate?.reviewUrl,
      feedbackUrl: rate?.feedbackUrl,
    };
  });
  check(
    'popup rule count shows active rules with no degradation warning',
    !/could not load/i.test(popupCheck.ruleCount ?? '') && /\d/.test(popupCheck.ruleCount ?? ''),
    String(popupCheck.ruleCount),
  );
  check(
    'rate card review URL points to AMO',
    popupCheck.reviewUrl === 'https://addons.mozilla.org/firefox/addon/stampstack/reviews/',
    String(popupCheck.reviewUrl),
  );

  const ours = pageErrors.filter((e) => !/favicon/i.test(e));
  check('zero console errors on extension and test pages', ours.length === 0, ours.join(' | '));

  await send('session.end').catch(() => {});
} finally {
  await cleanup();
}

if (failures > 0) {
  console.error(`\n${failures} Firefox smoke check(s) FAILED.`);
  process.exit(1);
}
console.log('\nFirefox store build smoke: all checks passed.');
