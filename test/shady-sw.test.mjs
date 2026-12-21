// Strict mode and the learned blocklist in the real service worker: guard hits in, dynamic DNR
// rules out, and every way back (the popup's undo, the repair ladder, Pause, Options).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bootServiceWorker, capturingErrors } from './helpers/sw-harness.mjs';

const HOST = 'www.shady.example';
const TOP = `https://${HOST}/a/page`;
const sender = (frameId = 0, url = TOP, documentId = 'doc-1', top = TOP, tabId = 1) => ({
  id: 'test',
  frameId,
  url,
  documentId,
  tab: { id: tabId, url: top },
});
const STRICT = (r) => r.id >= 100_000 && r.id < 110_000;
const LEARNED = (r) => r.id >= 110_000 && r.id < 120_000;

async function boot(opts = {}) {
  const sw = await bootServiceWorker({ host: HOST, ...opts });
  await sw.settle();
  const hit = async (msg, from = sender()) => {
    await sw.send({ type: 'guard:hit', topHost: HOST, ...msg }, from);
    await sw.settle();
  };
  return { sw, hit };
}

test('a page that trips two guards switches its site to strict mode', async () => {
  const { sw, hit } = await boot();
  await hit({ kind: 'popup', offenderHost: 'popnet.test' });
  assert.equal(sw.rules().filter(STRICT).length, 0, 'one hit is not enough');
  await hit({ kind: 'overlay' }, sender(2, 'https://ads.adnet.test/f'));

  const [rule] = sw.rules().filter(STRICT);
  assert.ok(rule, 'strict rule added');
  assert.deepEqual(rule.condition.initiatorDomains, ['shady.example']);
  assert.deepEqual(rule.condition.resourceTypes, ['sub_frame', 'script']);
  assert.equal(rule.condition.domainType, 'thirdParty');
  assert.ok(rule.priority < 1_000_000, 'below the allowlist');
  assert.equal(sw.settings().strictSites['shady.example'].manual, undefined);

  const data = await sw.send({ type: 'popup:get' });
  assert.deepEqual(data.strict, { site: 'shady.example', active: true, manual: false, suppressed: null });

  const report = await sw.send({ type: 'report:breakage', hostname: HOST });
  assert.match(report.body, /strict mode:\s+on here/);
});

test('the counts are per page: a reload starts them over', async () => {
  const { sw, hit } = await boot();
  await hit({ kind: 'popup' });
  await hit({ kind: 'popup' });
  // A new top document (cosmetic:get from frame 0) before the third.
  await sw.send({ type: 'cosmetic:get', hostname: HOST }, sender(0, TOP, 'doc-2'));
  await sw.settle();
  await hit({ kind: 'popup' }, sender(0, TOP, 'doc-2'));
  assert.equal(sw.rules().filter(STRICT).length, 0);
  assert.equal((await sw.send({ type: 'popup:get' })).guardHits.popup, 1);
  await hit({ kind: 'popup' }, sender(0, TOP, 'doc-2'));
  await hit({ kind: 'popup' }, sender(0, TOP, 'doc-2'));
  assert.equal(sw.rules().filter(STRICT).length, 1, 'three on one page');
});

test('turning strict mode off removes the rule and keeps it off for the site', async () => {
  const { sw, hit } = await boot();
  await hit({ kind: 'popup' });
  await hit({ kind: 'clickjack' });
  assert.equal(sw.rules().filter(STRICT).length, 1);

  const off = await sw.send({ type: 'strict:set', hostname: HOST, enabled: false });
  assert.equal(off.applied, true);
  assert.equal(off.strict.active, false);
  assert.equal(sw.rules().filter(STRICT).length, 0, 'rule removed');
  assert.ok(sw.settings().strictOff['shady.example'] > 0);

  // The next page misbehaving does not bring it back.
  for (const kind of ['popup', 'overlay', 'clickjack']) await hit({ kind }, sender(0, TOP, 'doc-9'));
  assert.equal(sw.rules().filter(STRICT).length, 0);

  // The user can still turn it on by hand.
  const on = await sw.send({ type: 'strict:set', hostname: HOST, enabled: true });
  assert.equal(on.applied, true);
  assert.deepEqual(on.strict, { site: 'shady.example', active: true, manual: true, suppressed: null });
  assert.equal(sw.rules().filter(STRICT).length, 1);
  assert.equal(sw.settings().strictOff['shady.example'], undefined);
});

test('a refused rule change stores nothing and says so', async () => {
  const { sw } = await boot();
  sw.refuseDynamicRules(true);
  let r;
  const logged = await capturingErrors(async () => {
    r = await sw.send({ type: 'strict:set', hostname: HOST, enabled: true });
  });
  assert.equal(r.applied, false);
  assert.equal(r.strict.active, false);
  assert.deepEqual(sw.settings()?.strictSites ?? {}, {});
  assert.ok(logged.some((l) => l.includes('strict mode')), logged.join('\n'));

  sw.refuseDynamicRules(false);
  await sw.send({ type: 'strict:set', hostname: HOST, enabled: true });
  sw.refuseDynamicRules(true);
  await capturingErrors(async () => {
    r = await sw.send({ type: 'strict:set', hostname: HOST, enabled: false });
  });
  assert.equal(r.applied, false, 'turning off failed too');
  assert.equal(r.strict.active, true, 'and the popup still says on');
  assert.equal(sw.rules().filter(STRICT).length, 1);
});

test('Pause, the allowlist and the "script patches off" step take the rule away', async () => {
  const { sw } = await boot();
  await sw.send({ type: 'strict:set', hostname: HOST, enabled: true });
  assert.equal(sw.rules().filter(STRICT).length, 1);

  await sw.send({ type: 'popup:setPaused', paused: true });
  await sw.settle();
  assert.equal(sw.rules().filter(STRICT).length, 0, 'paused');
  await sw.send({ type: 'popup:setPaused', paused: false });
  await sw.settle();
  assert.equal(sw.rules().filter(STRICT).length, 1, 'back after Pause');

  const fixed = await sw.send({ type: 'sitefix:set', hostname: HOST, level: 'injection' });
  await sw.settle();
  assert.equal(sw.rules().filter(STRICT).length, 0, 'script patches off');
  assert.equal(fixed.strict.suppressed, 'fix');
  await sw.send({ type: 'sitefix:set', hostname: HOST, level: null });
  await sw.settle();
  assert.equal(sw.rules().filter(STRICT).length, 1);

  await sw.send({ type: 'popup:toggleSite', hostname: HOST, enabled: false });
  await sw.settle();
  assert.equal(sw.rules().filter(STRICT).length, 0, 'allowlisted');
  // The allowlist rule itself is untouched by the strict sync.
  assert.equal(sw.rules().filter((r) => r.id >= 1_000_000).length > 0, true);
});

test('an ad frame that blanked itself teaches its own domain; page-written hosts do not', async () => {
  const { sw, hit } = await boot();
  const frame = sender(4, 'https://serve.adnet.test/ad', 'doc-f');
  // Not self, or naming a host other than the sender's: nothing learned.
  await hit({ kind: 'overlay', offenderHost: 'serve.adnet.test' }, sender(0));
  await hit({ kind: 'overlay', offenderHost: 'victim.example', self: true }, frame);
  assert.equal(sw.rules().filter(LEARNED).length, 0);

  await hit({ kind: 'overlay', offenderHost: 'serve.adnet.test', self: true }, frame);
  const [rule] = sw.rules().filter(LEARNED);
  assert.ok(rule, 'learned');
  assert.deepEqual(rule.condition.requestDomains, ['adnet.test']);
  assert.equal(rule.condition.domainType, 'thirdParty');
  assert.ok(!rule.condition.resourceTypes.includes('main_frame'));
  assert.equal(sw.local()['stampstack.learned'].domains['adnet.test'].via, 'overlay');
  // Self reports are not counted twice on the page.
  assert.equal((await sw.send({ type: 'popup:get' })).guardHits.overlay, 1);

  const list = await sw.send({ type: 'shady:list' });
  assert.deepEqual(list.learned.map((d) => d.domain), ['adnet.test']);
  const removed = await sw.send({ type: 'learned:remove', domain: 'adnet.test' });
  assert.equal(removed.applied, true);
  assert.deepEqual(removed.learned, []);
  assert.equal(sw.rules().filter(LEARNED).length, 0);
  // Removed by the user: the same frame does not teach it again.
  await hit({ kind: 'overlay', offenderHost: 'serve.adnet.test', self: true }, frame);
  assert.equal(sw.rules().filter(LEARNED).length, 0);
});

test('a pop-up destination is learned after three sites, never when the user visits it', async () => {
  const tabs = [1, 2, 3, 4].map((id) => ({ id, url: `https://site${id}.example/`, active: id === 1 }));
  const { sw } = await boot({ tabs });
  const from = (id) => sender(0, `https://site${id}.example/`, `d${id}`, `https://site${id}.example/`, id);
  const popup = async (id, offender) => {
    await sw.send({ type: 'guard:hit', kind: 'popup', offenderHost: offender }, from(id));
    await sw.settle();
  };
  await popup(1, 'go.popnet.test');
  await popup(2, 'go.popnet.test');
  assert.equal(sw.rules().filter(LEARNED).length, 0);
  await popup(3, 'go.popnet.test');
  assert.deepEqual(sw.rules().filter(LEARNED)[0]?.condition.requestDomains, ['popnet.test']);

  // A domain the user had open as a page this session is never learned.
  await sw.send({ type: 'cosmetic:get', hostname: 'visited.example' }, sender(0, 'https://visited.example/', 'v', 'https://visited.example/', 9));
  await sw.settle();
  for (const id of [1, 2, 3]) await popup(id, 'visited.example');
  assert.deepEqual(sw.rules().filter(LEARNED)[0].condition.requestDomains, ['popnet.test']);

  // The switch off stops applying what was learned; clear-all forgets it.
  await sw.send({ type: 'options:setLearnAdDomains', enabled: false });
  await sw.settle();
  assert.equal(sw.rules().filter(LEARNED).length, 0);
  await sw.send({ type: 'options:setLearnAdDomains', enabled: true });
  await sw.settle();
  assert.equal(sw.rules().filter(LEARNED).length, 1);
  const cleared = await sw.send({ type: 'learned:remove', domain: null });
  assert.equal(cleared.applied, true);
  assert.equal(sw.rules().filter(LEARNED).length, 0);
});

test('a worker left over from an earlier test cannot write into the next one', async () => {
  const first = await boot();
  await first.hit({ kind: 'popup', offenderHost: 'go.popnet.test' });
  const { sw, hit } = await boot();
  // The first worker saves its counts a second after the hit; this worker has not read them yet.
  await new Promise((r) => setTimeout(r, 1200));
  await hit({ kind: 'popup', offenderHost: 'go.popnet.test' });
  assert.equal((await sw.send({ type: 'popup:get' })).guardHits.popup, 1);
});

test('the missed-ad report names what the guards caught; backups leave the lists out', async () => {
  const { sw, hit } = await boot();
  await hit({ kind: 'popup', offenderHost: 'go.popnet.test' });
  const report = await sw.send({ type: 'report:missedAd', hostname: HOST });
  assert.match(report.subject, /missed ad: shady\.example/);
  assert.match(report.body, /caught here:\s+overlays 0, pop-ups 1, click traps 0, notification prompts 0/);
  assert.match(report.body, /stopped hosts:\s+go\.popnet\.test/);
  assert.match(report.body, /learned blocking:\s+on/);
  assert.ok(report.mailto.startsWith('mailto:'));

  await sw.send({ type: 'strict:set', hostname: HOST, enabled: true });
  const { json } = await sw.send({ type: 'settings:export' });
  const doc = JSON.parse(json);
  assert.equal(doc.settings.strictShadyPages, true);
  assert.equal(doc.settings.learnAdDomains, true);
  assert.equal('strictSites' in doc.settings, false);
  assert.equal('strictOff' in doc.settings, false);
});
