// Strict mode and the learned blocklist: the pure decisions (src/shared/shady.ts). The worker's
// use of them, with Chrome's dynamic rules, is in shady-sw.test.mjs.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {  fileURLToPath , pathToFileURL } from 'node:url';
import { rmSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let m;

before(async () => {
  const outfile = join(tmpdir(), `ss-shady-${process.pid}.mjs`);
  await build({
    stdin: { contents: `export * from './src/shared/shady.ts';`, resolveDir: ROOT, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile,
    logLevel: 'silent',
  });
  m = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  process.on('exit', () => {
    try {
      rmSync(outfile);
    } catch {
      /* ignore */
    }
  });
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;
const counts = (o) => ({ overlay: 0, popup: 0, clickjack: 0, notification: 0, ...o });
const settings = (o = {}) => ({
  paused: false,
  allowlist: [],
  siteFixes: {},
  strictShadyPages: true,
  learnAdDomains: true,
  strictSites: {},
  strictOff: {},
  ...o,
});

test('a page is shady after two kinds of hit, or three hits of one kind', () => {
  assert.equal(m.shouldTriggerStrict(counts({ popup: 1 })), false);
  assert.equal(m.shouldTriggerStrict(counts({ popup: 2 })), false);
  assert.equal(m.shouldTriggerStrict(counts({ popup: 3 })), true);
  assert.equal(m.shouldTriggerStrict(counts({ popup: 1, overlay: 1 })), true);
  assert.equal(m.shouldTriggerStrict(counts({ notification: 1, clickjack: 1 })), true);
});

test('strict mode is keyed by registrable domain, and never on a host a site rule cannot hold', () => {
  assert.equal(m.strictSiteKey('www.shady.example'), 'shady.example');
  assert.equal(m.strictSiteKey('a.b.shady.co.uk'), 'shady.co.uk');
  assert.equal(m.strictSiteKey('me.github.io'), 'me.github.io');
  for (const h of ['10.0.0.1', 'localhost', 'intranet', 'co.uk', '', 'chromewebstore.google.com']) {
    assert.equal(m.strictSiteKey(h), '', h);
  }
});

test('the trigger leaves alone sites the user has worked on', () => {
  const host = 'www.shady.example';
  assert.equal(m.canAutoStrict(host, settings(), NOW), true);
  assert.equal(m.canAutoStrict(host, settings({ strictShadyPages: false }), NOW), false);
  assert.equal(m.canAutoStrict(host, settings({ paused: true }), NOW), false);
  assert.equal(m.canAutoStrict(host, settings({ allowlist: ['shady.example'] }), NOW), false);
  assert.equal(m.canAutoStrict(host, settings({ siteFixes: { 'shady.example': 'cosmetics' } }), NOW), false);
  // A fix on the page's own subdomain counts too.
  assert.equal(m.canAutoStrict(host, settings({ siteFixes: { 'www.shady.example': 'cosmetics' } }), NOW), false);
  // Turned off: not for 30 days.
  const off = settings({ strictOff: { 'shady.example': NOW - 29 * DAY } });
  assert.equal(m.canAutoStrict(host, off, NOW), false);
  assert.equal(m.canAutoStrict(host, off, NOW + 2 * DAY), true);
});

test('automatic entries lapse after 30 days, manual ones stay; the list is capped', () => {
  let sites = m.withStrictSite({}, 'a.example', NOW, false);
  sites = m.withStrictSite(sites, 'b.example', NOW, true);
  const s = settings({ strictSites: sites });
  assert.deepEqual(m.activeStrictSites(s, NOW + 29 * DAY).sort(), ['a.example', 'b.example']);
  assert.deepEqual(m.activeStrictSites(s, NOW + 31 * DAY), ['b.example']);
  // The setting off stands automatic entries down, not the user's own.
  assert.deepEqual(m.activeStrictSites({ ...s, strictShadyPages: false }, NOW), ['b.example']);
  assert.deepEqual(m.activeStrictSites({ ...s, paused: true }, NOW), []);

  let many = { 'keep.example': { at: NOW - 5 * DAY, manual: true } };
  for (let i = 0; i < m.STRICT_MAX_SITES + 5; i++) many = m.withStrictSite(many, `s${i}.example`, NOW + i, false);
  assert.equal(Object.keys(many).length, m.STRICT_MAX_SITES);
  assert.ok('keep.example' in many, 'manual entries outlive automatic ones');
  assert.ok(!('s0.example' in many) && `s${m.STRICT_MAX_SITES + 4}.example` in many, 'oldest automatic goes first');
});

test('the strict rule blocks third-party frames and scripts from the site, minus the allow set', () => {
  const s = settings({ strictSites: { 'shady.example': { at: NOW } } });
  const [rule] = m.strictRules(s, NOW, 100_000);
  assert.equal(rule.id, 100_000);
  assert.equal(rule.action.type, 'block');
  assert.ok(rule.priority > 1000 && rule.priority < 1500, 'above list blocks, below redirects and allows');
  assert.deepEqual(rule.condition.initiatorDomains, ['shady.example']);
  assert.equal(rule.condition.domainType, 'thirdParty');
  assert.deepEqual(rule.condition.resourceTypes, ['sub_frame', 'script']);
  for (const h of ['shady.example', 'cdnjs.cloudflare.com', 'hcaptcha.com', 'challenges.cloudflare.com', 'js.stripe.com', 'youtube.com']) {
    assert.ok(rule.condition.excludedRequestDomains.includes(h), h);
  }
  assert.ok(!rule.condition.resourceTypes.includes('main_frame'));

  // "Script patches off" or the allowlist on the site removes the rule; on a subdomain, carves it out.
  assert.deepEqual(m.strictRules({ ...s, siteFixes: { 'shady.example': 'injection' } }, NOW, 1), []);
  assert.deepEqual(m.strictRules({ ...s, allowlist: ['shady.example'] }, NOW, 1), []);
  assert.equal(m.strictRules({ ...s, siteFixes: { 'shady.example': 'cosmetics' } }, NOW, 1).length, 1);
  const carved = m.strictRules({ ...s, siteFixes: { 'shop.shady.example': 'injection' } }, NOW, 1)[0];
  assert.deepEqual(carved.condition.excludedInitiatorDomains, ['shop.shady.example']);
});

test('strictStateFor says active, suppressed or unavailable', () => {
  const s = settings({ strictSites: { 'shady.example': { at: NOW } } });
  assert.deepEqual(m.strictStateFor('www.shady.example', s, NOW), {
    site: 'shady.example',
    active: true,
    manual: false,
    suppressed: null,
  });
  assert.equal(m.strictStateFor('x.shady.example', { ...s, paused: true }, NOW).suppressed, 'paused');
  assert.equal(m.strictStateFor('x.shady.example', { ...s, siteFixes: { 'shady.example': 'injection' } }, NOW).active, false);
  assert.equal(m.strictStateFor('other.example', s, NOW).active, false);
  assert.equal(m.strictStateFor('10.0.0.1', s, NOW).site, null);
});

test('learning refuses visited sites, the allowlist, platforms, first parties and non-domains', () => {
  const ctx = (o = {}) => ({ topHost: 'news.example', allowlist: [], topSites: new Set(), ...o });
  assert.deepEqual(m.learnCandidate('cdn.adnet.test', ctx()), { domain: 'adnet.test' });
  const refused = (host, c = ctx()) => 'refused' in m.learnCandidate(host, c);
  assert.ok(refused('adnet.test', ctx({ topSites: new Set(['adnet.test']) })), 'visited');
  assert.ok(refused('x.adnet.test', ctx({ allowlist: ['adnet.test'] })), 'allowlisted');
  assert.ok(refused('adnet.test', ctx({ allowlist: ['www.adnet.test'] })), 'allowlisted subdomain');
  assert.ok(refused('img.news.example'), 'first party');
  for (const h of [
    'www.google.com',
    'google.co.uk',
    'pagead.youtube.com',
    'x.com',
    'old.reddit.com',
    'en.wikipedia.org',
    'd1.cloudfront.net',
    'cdn.jsdelivr.net',
    'js.stripe.com',
    'hcaptcha.com',
    'github.com',
    'co.uk',
    '192.168.1.1',
    'localhost',
    'intranet',
  ]) {
    assert.ok(refused(h), h);
  }
});

test('a pop-up destination is learned only once seen on three different sites', () => {
  let store = m.emptyLearnStore();
  let r = m.withPopupEvidence(store, 'popnet.test', 'one.example', NOW);
  assert.equal(r.learn, false);
  r = m.withPopupEvidence(r.store, 'popnet.test', 'one.example', NOW + 1);
  assert.equal(r.learn, false, 'the same site twice is one site');
  r = m.withPopupEvidence(r.store, 'popnet.test', 'two.example', NOW + 2);
  assert.equal(r.learn, false);
  r = m.withPopupEvidence(r.store, 'popnet.test', 'three.example', NOW + 3);
  assert.equal(r.learn, true);
  // The sites are kept as hashes, never by name.
  assert.ok(!JSON.stringify(r.store).includes('one.example'));
  // Evidence older than its window starts over.
  r = m.withPopupEvidence(m.emptyLearnStore(), 'late.test', 'a.example', NOW);
  r = m.withPopupEvidence(r.store, 'late.test', 'b.example', NOW + 1);
  r = m.withPopupEvidence(r.store, 'late.test', 'c.example', NOW + 31 * DAY);
  assert.equal(r.learn, false);
});

test('learned domains expire, refresh on a re-hit, are capped and packed into few rules', () => {
  let store = m.withLearnedDomain(m.emptyLearnStore(), 'adnet.test', 'overlay', NOW);
  assert.deepEqual(m.activeLearnedDomains(store, NOW + 29 * DAY), ['adnet.test']);
  assert.deepEqual(m.activeLearnedDomains(store, NOW + 31 * DAY), []);
  store = m.withLearnedDomain(store, 'adnet.test', 'overlay', NOW + 20 * DAY);
  assert.equal(store.domains['adnet.test'].count, 2);
  assert.deepEqual(m.activeLearnedDomains(store, NOW + 45 * DAY), ['adnet.test'], 'a re-hit restarts the 30 days');

  for (let i = 0; i < m.LEARN_MAX_DOMAINS + 20; i++) store = m.withLearnedDomain(store, `ad${i}.test`, 'popup', NOW + i);
  assert.equal(Object.keys(store.domains).length, m.LEARN_MAX_DOMAINS);
  const rules = m.learnedRules(m.activeLearnedDomains(store, NOW + 1000), 110_000);
  assert.equal(rules.length, Math.ceil(m.LEARN_MAX_DOMAINS / m.LEARNED_PER_RULE));
  assert.equal(rules[0].condition.domainType, 'thirdParty');
  assert.ok(!rules[0].condition.resourceTypes.includes('main_frame'));
  assert.deepEqual(rules.map((r) => r.id), rules.map((_, i) => 110_000 + i));

  // Removed by the user: not relearned for a while; clear-all forgets everything learned.
  const removed = m.withoutLearned(store, 'ad5.test', NOW);
  assert.ok(!('ad5.test' in removed.domains));
  assert.equal(m.learnIgnored(removed, 'ad5.test', NOW + DAY), true);
  assert.deepEqual(m.withoutLearned(store, null, NOW).domains, {});
  // What comes back from storage is checked.
  assert.deepEqual(m.parseLearnStore({ domains: { 'co.uk': { first: 1, last: 1 }, 'ok.test': { first: 1, last: 2 } } }).domains, {
    'ok.test': { first: 1, last: 2, count: 1, via: 'overlay' },
  });
});

test('the dynamic-rule budget keeps the allowlist whole and cuts learned domains first', () => {
  assert.deepEqual(m.dynamicBudget(10, 100, 300), { strict: 100, learned: 300 });
  assert.deepEqual(m.dynamicBudget(m.DYNAMIC_RULE_BUDGET - 102, 100, 300), { strict: 100, learned: 200 });
  assert.deepEqual(m.dynamicBudget(m.DYNAMIC_RULE_BUDGET - 50, 100, 300), { strict: 50, learned: 0 });
  assert.deepEqual(m.dynamicBudget(m.DYNAMIC_RULE_BUDGET + 10, 100, 300), { strict: 0, learned: 0 });
});
