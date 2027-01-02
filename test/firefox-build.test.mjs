// Firefox MV3 support tests: DNR ruleset coalescing, Firefox manifest transform,
// Firefox runtime links/platform/UA/restricted hosts, and end-to-end fixture build.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { optimizeRulesetForFirefox, FIREFOX_DNR } from '../scripts/lib/firefox-rulesets.mjs';
import { buildExtension, firefoxManifest, GECKO_ID } from '../scripts/build.mjs';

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

test('optimizeRulesetForFirefox coalesces pure domain and initiator rules cleanly', () => {
  const input = [
    { id: 1, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||ads1.example^' } },
    { id: 2, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||ads2.example^' } },
    { id: 3, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||ads3.example^', domainType: 'thirdParty' } },
    { id: 4, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||ads4.example/banner.js' } },
    { id: 5, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '/track.js', initiatorDomains: ['a.example'] } },
    { id: 6, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '/track.js', initiatorDomains: ['b.example'] } },
    // Case-sensitive and regex rules must stay untouched.
    { id: 7, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||Case.example^', isUrlFilterCaseSensitive: true } },
    { id: 8, priority: 1000, action: { type: 'block' }, condition: { regexFilter: '^https://foo\\.example/ad\\d+' } },
  ];

  const out = optimizeRulesetForFirefox(input);
  assert.equal(out.sourceRuleCount, 8);
  // 1+2 merged (1), 3 separate domainType (1), 5+6 merged initiatorDomains (1), 4 path (1), 7 case-sens (1), 8 regex (1) => 6 rules.
  assert.equal(out.rules.length, 6);
  assert.deepEqual(out.rules.map((r) => r.id), [1, 2, 3, 4, 5, 6]);

  const domMerged = out.rules.find((r) => r.condition.requestDomains?.length === 2);
  assert.deepEqual(domMerged.condition.requestDomains, ['ads1.example', 'ads2.example']);

  const initMerged = out.rules.find((r) => r.condition.initiatorDomains?.length === 2);
  assert.deepEqual(initMerged.condition.initiatorDomains, ['a.example', 'b.example']);
  assert.equal(initMerged.condition.urlFilter, '/track.js');

  assert.ok(out.rules.some((r) => r.condition.urlFilter === '||ads4.example/banner.js'));
  assert.ok(out.rules.some((r) => r.condition.urlFilter === '||Case.example^' && r.condition.isUrlFilterCaseSensitive));
  assert.ok(out.rules.some((r) => r.condition.regexFilter === '^https://foo\\.example/ad\\d+'));
});

test('optimizeRulesetForFirefox preserves coalesced domain rules ahead of path rules when capped', () => {
  const input = [
    ...Array.from({ length: 50 }, (_, i) => ({
      id: i + 1,
      priority: 1000,
      action: { type: 'block' },
      condition: { urlFilter: `||bad${i}.example/phish/login` },
    })),
    ...Array.from({ length: 200 }, (_, i) => ({
      id: 100 + i,
      priority: 1000,
      action: { type: 'block' },
      condition: { urlFilter: `||phish${i}.example^` },
    })),
  ];

  const out = optimizeRulesetForFirefox(input, { maxRules: 10 });
  assert.equal(out.rules.length, 10);
  // Rule 1 must be the coalesced 200-domain rule, followed by 9 path rules.
  assert.equal(out.rules[0].condition.requestDomains.length, 200);
  assert.equal(out.trimmedRules, 41);
});

test('firefoxManifest converts Chrome MV3 manifest cleanly for AMO', () => {
  const chromeMan = JSON.parse(readFileSync(join(ROOT, 'src', 'manifest.json'), 'utf8'));
  const ff = firefoxManifest(chromeMan, { omitExtPay: true, useFirefoxName: true });

  assert.equal(ff.manifest_version, 3);
  assert.equal(ff.name, '__MSG_extNameFirefox__');
  assert.ok(ff.permissions.includes('alarms'), 'alarms permission preserved in Firefox manifest');
  assert.equal('minimum_chrome_version' in ff, false);
  assert.deepEqual(ff.background, { scripts: ['background.js'], type: 'module' });
  assert.equal('service_worker' in ff.background, false);
  assert.equal(ff.web_accessible_resources.some((r) => 'use_dynamic_url' in r), false);
  assert.equal(ff.content_scripts.some((c) => c.js?.includes('extpay-bridge.js')), false);
  assert.equal(ff.browser_specific_settings.gecko.id, GECKO_ID);
  assert.deepEqual(ff.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
});

test('Firefox easylist-china cap keeps fresh zh-* installs within 30,000 static rules (P1-5)', () => {
  assert.ok(
    FIREFOX_DNR.OPTIONAL_LIST_MAX_RULES['easylist-china'] <= 3_700,
    `expected easylist-china cap <= 3700, got ${FIREFOX_DNR.OPTIONAL_LIST_MAX_RULES['easylist-china']}`,
  );
  const meta = JSON.parse(readFileSync(join(ROOT, 'src', 'generated', 'meta.json'), 'utf8'));
  let total = 0;
  for (const list of meta.lists) {
    if (!list.enabledByDefault && list.id !== 'easylist-china') continue;
    const raw = JSON.parse(readFileSync(join(ROOT, 'src', 'generated', list.rulesetFile), 'utf8'));
    const opt = optimizeRulesetForFirefox(raw, { listId: list.id });
    total += opt.rules.length;
  }
  assert.ok(
    total <= FIREFOX_DNR.GUARANTEED_MINIMUM_STATIC_RULES,
    `default + easylist-china (${total}) must fit inside ${FIREFOX_DNR.GUARANTEED_MINIMUM_STATIC_RULES}`,
  );
});

test('all 9 locales ship extNameFirefox within AMO 50-character limit', () => {
  const locales = ['de', 'en', 'es', 'fr', 'ja', 'pt_BR', 'ru', 'zh_CN', 'zh_TW'];
  for (const loc of locales) {
    const msgs = JSON.parse(readFileSync(join(ROOT, 'src', '_locales', loc, 'messages.json'), 'utf8'));
    assert.equal(typeof msgs.extNameFirefox?.message, 'string', `${loc} missing extNameFirefox`);
    assert.ok(msgs.extNameFirefox.message.length > 0 && msgs.extNameFirefox.message.length <= 50, `${loc}: ${msgs.extNameFirefox.message}`);
  }
});

test('Firefox runtime helpers omit feedback metadata, link to AMO, and recognize Firefox UA', async () => {
  const platform = await loadTs('src/shared/platform.ts');
  const links = await loadTs('src/shared/feedback-links.ts');
  const siblings = await loadTs('src/shared/siblings.ts');
  const breakage = await loadTs('src/shared/breakage-report.ts');
  const darkMode = await loadTs('src/shared/dark-mode.ts');

  assert.equal(platform.isFirefoxBaseUrl('moz-extension://1234/'), true);
  assert.equal(platform.isFirefoxBaseUrl('chrome-extension://abcd/'), false);

  const base = 'https://ext-feedback.andreas-nelvik-engebretsen.workers.dev';
  assert.equal(links.uninstallUrl('2.8.1', 'en-US', true), `${base}/bye?ext=stampstack`);
  assert.equal(links.feedbackUrl('2.8.1', 'en-US', true), `${base}/feedback?ext=stampstack`);
  assert.equal(
    links.storeReviewUrl('stampstack@andreasne89.github.io', true),
    'https://addons.mozilla.org/firefox/addon/stampstack/reviews/',
  );

  const amoSiblings = siblings.siblingLinks(true);
  assert.deepEqual(amoSiblings.map((s) => s.name), ['TagSentry', 'Clipwell', 'Brolly', 'Tamis']);
  assert.ok(amoSiblings.every((s) => s.url.startsWith('https://addons.mozilla.org/firefox/addon/')));
  assert.equal(
    siblings.siblingLink('Clipwell', true)?.url,
    'https://addons.mozilla.org/firefox/addon/clipwell/',
  );
  assert.equal(
    siblings.siblingLink('TagSentry', true)?.url,
    'https://addons.mozilla.org/firefox/addon/tagsentry/',
  );

  assert.equal(
    breakage.browserLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0'),
    'Firefox 162',
  );
  assert.equal(darkMode.isExtensionRestrictedHostname('addons.mozilla.org'), true);
  assert.equal(darkMode.isExtensionRestrictedHostname('accounts.firefox.com'), true);
  assert.equal(darkMode.isExtensionRestrictedHostname('microsoftedge.microsoft.com'), true);
});

test('buildExtension({ target: "firefox", store: true }) builds clean Firefox fixture', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stampstack-ff-fix-'));
  const put = (rel, content) => {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  };
  try {
    put('package.json', JSON.stringify({ version: '2.8.1' }));
    put('src/manifest.json', readFileSync(join(ROOT, 'src', 'manifest.json')));
    put('src/shared/monetization.ts', readFileSync(join(ROOT, 'src', 'shared', 'monetization.ts')));
    put('src/shared/extpay-config.local.ts', 'export const EXTPAY_EXTENSION_ID_OVERRIDE = null;\n');
    for (const f of [
      'background/service-worker.ts',
      'content/content.ts',
      'content/scriptlets-runtime.ts',
      'content/scriptlets-youtube.ts',
      'content/scriptlets-youtube-frames.ts',
      'content/page-guard.ts',
      'content/extpay-bridge.ts',
      'content/picker.ts',
      'popup/popup.ts',
      'options/options.ts',
    ]) {
      put(`src/${f}`, f === 'background/service-worker.ts'
        ? "import meta from '../generated/meta.json'; console.log(meta.lists[0].ruleCount);\n"
        : 'console.log(1);\n');
    }
    for (const f of ['popup/popup.html', 'options/options.html']) put(`src/${f}`, '<!doctype html>\n');
    for (const f of ['popup/popup.css', 'options/options.css', 'content/dark-mode.css']) put(`src/${f}`, 'p {}\n');
    put('src/icons/icon-16.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    put('src/_locales/en/messages.json', JSON.stringify({ extName: { message: 'Full' }, extNameFirefox: { message: 'Short' } }));
    put('src/redirects/noop.js', '/* noop */\n');
    put(
      'src/generated/meta.json',
      JSON.stringify({
        generatedAt: null,
        lists: [{ id: 'a', title: 'A', group: 'ads', enabledByDefault: true, ruleCount: 2, rulesetFile: 'rulesets/a.json', genericCssFile: 'generic-cosmetic/a.css' }],
      }),
    );
    put(
      'src/generated/rulesets/a.json',
      JSON.stringify([
        { id: 1, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||x.example^' } },
        { id: 2, priority: 1000, action: { type: 'block' }, condition: { urlFilter: '||y.example^' } },
      ]),
    );
    put('src/generated/generic-cosmetic/a.css', '.ad { display: none !important }\n');
    put('src/generated/scriptlet-shards.json', JSON.stringify({ bundles: {} }));
    mkdirSync(join(dir, 'src', 'generated', 'scriptlets'), { recursive: true });
    put('src/generated/cosmetic.json', JSON.stringify({ byList: {} }));

    const res = await buildExtension({ target: 'firefox', store: true, root: dir, logLevel: 'silent' });
    assert.equal(res.defaultRulesTotal, 1);
    assert.equal(existsSync(join(dir, 'dist-firefox', 'extpay-bridge.js')), false);
    const man = JSON.parse(readFileSync(join(dir, 'dist-firefox', 'manifest.json'), 'utf8'));
    assert.equal(man.name, '__MSG_extNameFirefox__');
    assert.equal(man.browser_specific_settings.gecko.id, GECKO_ID);
    const rules = JSON.parse(readFileSync(join(dir, 'dist-firefox', 'generated', 'rulesets', 'a.json'), 'utf8'));
    assert.equal(rules.length, 1);
    assert.deepEqual(rules[0].condition.requestDomains, ['x.example', 'y.example']);
    assert.ok(FIREFOX_DNR.MAX_JSON_BYTES < 4 * 1024 * 1024);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
