// Tests for the pure-logic runtime engine (hostname, cosmetic matcher, procedural
// parser). These live in TypeScript, so we bundle them to a temp ESM module with
// esbuild (already a dependency) and import that — no DOM needed for these functions.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {  fileURLToPath , pathToFileURL } from 'node:url';
import { rmSync } from 'node:fs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let mod;

before(async () => {
  const outfile = join(tmpdir(), `quell-engine-${process.pid}.mjs`);
  await build({
    stdin: {
      contents: `
        export { domainSuffixes, hostMatchesDomain, domainSpecMatches, normalizeHostname, isAllowlistedHost, isValidMatchPatternHost, isSafeAllowlistHost, isPublicSuffixHost, isMultiTenantPublicSuffix, allowlistMatchPatterns, pathExceptionMatchPatterns, pathExceptionMatches } from './src/shared/hostname.js';
        export { matchCosmetic, matchScriptlets, mergeCosmeticLists, mergeNetworkExceptions } from './src/engine/cosmetic-match.js';
        export { parseProcedural, trailingSelectorMode, proceduralMutationObserverInit, PROCEDURAL_OP_NAMES } from './src/engine/procedural.js';
      `,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile,
  });
  mod = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
  process.on('exit', () => {
    try {
      rmSync(outfile);
    } catch {
      /* ignore */
    }
  });
});

test('domainSuffixes yields all parent domains', () => {
  const s = mod.domainSuffixes('ads.sub.example.co.uk');
  assert.ok(s.includes('example.co.uk'));
  assert.ok(s.includes('co.uk'));
  assert.ok(s.includes('ads.sub.example.co.uk'));
});

test('hostMatchesDomain handles exact and subdomain', () => {
  assert.equal(mod.hostMatchesDomain('www.example.com', 'example.com'), true);
  assert.equal(mod.hostMatchesDomain('example.com', 'example.com'), true);
  assert.equal(mod.hostMatchesDomain('notexample.com', 'example.com'), false);
  assert.equal(mod.hostMatchesDomain('evil-example.com', 'example.com'), false);
});

test('should match entity domains ending in .* against registrable name', () => {
  assert.equal(mod.hostMatchesDomain('example.com', 'example.*'), true);
  assert.equal(mod.hostMatchesDomain('www.example.org', 'example.*'), true);
  assert.equal(mod.hostMatchesDomain('ads.example.co.uk', 'example.*'), true);
  assert.equal(mod.hostMatchesDomain('notexample.com', 'example.*'), false);
  assert.equal(mod.hostMatchesDomain('example.evil.com', 'example.*'), false);
});

test('should reject IPv6 and garbage hosts for match patterns', () => {
  assert.equal(mod.isValidMatchPatternHost('example.com'), true);
  assert.equal(mod.isValidMatchPatternHost('192.168.1.1'), true);
  assert.equal(mod.isValidMatchPatternHost(''), false);
  assert.equal(mod.isValidMatchPatternHost('2001:db8::1'), false);
  assert.equal(mod.isValidMatchPatternHost('[2001:db8::1]'), false);
  assert.equal(mod.isValidMatchPatternHost('bad host'), false);
  assert.equal(mod.isValidMatchPatternHost('ex_ample.com'), false);
});

test('domainSpecMatches respects include/exclude', () => {
  assert.equal(mod.domainSpecMatches('a.com', { include: ['a.com'], exclude: [] }), true);
  assert.equal(mod.domainSpecMatches('b.com', { include: ['a.com'], exclude: [] }), false);
  assert.equal(mod.domainSpecMatches('x.com', { include: [], exclude: [] }), true); // generic
  assert.equal(mod.domainSpecMatches('a.com', { include: [], exclude: ['a.com'] }), false);
});

test('matchCosmetic gathers generic-free specific selectors and applies exceptions', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.g'],
        unhideGeneric: [],
        hideSpecific: { 'example.com': ['.ad', '.promo'], 'com': ['.tld-wide'] },
        unhideSpecific: { 'example.com': ['.promo'] },
        procedural: [
          { domains: { include: ['example.com'], exclude: [] }, expr: '.x:has-text(y)' },
          { domains: { include: ['other.com'], exclude: [] }, expr: '.z' },
        ],
      },
    },
    networkExceptions: { generichide: {}, elemhide: {}, specifichide: {} },
  };
  const m = mod.matchCosmetic('www.example.com', data, ['seed']);
  assert.ok(m.hide.includes('.ad'));
  assert.ok(!m.hide.includes('.promo'), 'specific unhide should cancel the hide');
  assert.equal(m.procedural.length, 1);
  assert.equal(m.procedural[0].expr, '.x:has-text(y)');
});

test('should apply hideSpecific keys keyed as entity.*', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: [],
        unhideGeneric: [],
        hideSpecific: { 'example.*': ['.entity-ad'] },
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: { generichide: {}, elemhide: {}, specifichide: {} },
  };
  const m = mod.matchCosmetic('www.example.co.uk', data, ['seed']);
  assert.ok(m.hide.includes('.entity-ad'));
  const miss = mod.matchCosmetic('other.com', data, ['seed']);
  assert.ok(!miss.hide.includes('.entity-ad'));
});

test('matchCosmetic honors mixed include/exclude via unhideSpecific cancel', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: [],
        unhideGeneric: [],
        hideSpecific: { 'example.com': ['.ad'] },
        unhideSpecific: { 'ads.example.com': ['.ad'] },
        procedural: [],
      },
    },
    networkExceptions: { generichide: {}, elemhide: {}, specifichide: {} },
  };
  const parent = mod.matchCosmetic('www.example.com', data, ['seed']);
  assert.ok(parent.hide.includes('.ad'));
  const child = mod.matchCosmetic('ads.example.com', data, ['seed']);
  assert.ok(!child.hide.includes('.ad'), 'exclude domain should cancel via unhide');
});

test('matchCosmetic concrete generichide does NOT revert (excluded at registration)', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.g'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
    },
    // Concrete host: the generic stylesheet is excluded via syncRegisteredScripts, so the
    // content script must NOT ship the whole generic set as a per-page revert.
    networkExceptions: { generichide: { seed: ['example.com'] }, elemhide: {}, specifichide: {} },
  };
  const m = mod.matchCosmetic('www.example.com', data, ['seed']);
  assert.equal(m.disableGeneric, true);
  assert.ok(!m.unhide.includes('.g'), 'concrete generichide host needs no revert payload');
});

test('matchCosmetic entity generichide (example.*) still reverts the generic set', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.g'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
    },
    // Entity domains can't be a match pattern, so the sheet is still injected and the
    // content-script revert is required to honor the generichide exception.
    networkExceptions: { generichide: { seed: ['example.*'] }, elemhide: {}, specifichide: {} },
  };
  const m = mod.matchCosmetic('www.example.com', data, ['seed']);
  assert.equal(m.disableGeneric, true);
  assert.ok(m.unhide.includes('.g'), 'entity generichide still needs the revert');
});

test('should honor entity-domain generichide hosts (google.* / gmx.*)', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.ad-slot'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: { generichide: { seed: ['google.*', 'gmx.*'] }, elemhide: {}, specifichide: {} },
  };
  const serp = mod.matchCosmetic('www.google.com', data, ['seed']);
  assert.equal(serp.disableGeneric, true);
  assert.ok(serp.unhide.includes('.ad-slot'));
  const gmx = mod.matchCosmetic('www.gmx.net', data, ['seed']);
  assert.equal(gmx.disableGeneric, true);
  const other = mod.matchCosmetic('example.com', data, ['seed']);
  assert.equal(other.disableGeneric, false);
});

test('should apply trailing-dot generichide entity keys to matching sites only', () => {
  // hostsFromPattern maps ||stream4free. / ||asd. → label.*; bare `asd` would
  // wrongly match evil.asd while missing asd.homes.
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.ad-slot'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: {
      generichide: { seed: ['stream4free.*', 'asd.*', 'asd.homes'] },
      elemhide: {},
      specifichide: {},
    },
  };
  assert.equal(mod.matchCosmetic('stream4free.tv', data, ['seed']).disableGeneric, true);
  assert.equal(mod.matchCosmetic('asd.homes', data, ['seed']).disableGeneric, true);
  assert.equal(mod.matchCosmetic('evil.asd', data, ['seed']).disableGeneric, false);
  assert.equal(mod.matchCosmetic('example.com', data, ['seed']).disableGeneric, false);
});

test('page-scoped generichide switches generic hiding off on that page only', () => {
  // EasyList exempts the search results of Google, Bing, DuckDuckGo and Yandex from generic
  // hiding (`@@||www.google.*/search?$generichide`). Dropping the path left generic hiding on
  // those pages; keying by host alone switched it off across google.* (News, Maps, …).
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.ad-slot'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: { generichide: {}, elemhide: {}, specifichide: {} },
    pathExceptions: {
      generichide: { seed: ['google.*/search?*', 'bing.com/search?*', 'duckduckgo.com/?q=*'] },
      elemhide: {},
      specifichide: {},
    },
  };
  const at = (url) => mod.matchCosmetic(new URL(url).hostname, data, ['seed'], url);

  // Entity host: no match pattern exists, so the page gets the per-page revert.
  const serp = at('https://www.google.co.uk/search?q=shoes');
  assert.equal(serp.disableGeneric, true);
  assert.ok(serp.unhide.includes('.ad-slot'));
  for (const url of ['https://news.google.com/topics/x', 'https://www.google.com/maps?q=x']) {
    const m = at(url);
    assert.equal(m.disableGeneric, false, url);
    assert.ok(!m.unhide.includes('.ad-slot'), url);
  }

  // Concrete host: the registration already excludes the page, so no revert travels.
  const bing = at('https://www.bing.com/search?q=shoes');
  assert.equal(bing.disableGeneric, true);
  assert.ok(!bing.unhide.includes('.ad-slot'));
  assert.equal(at('https://www.bing.com/news').disableGeneric, false);
  assert.equal(at('https://duckduckgo.com/?q=shoes').disableGeneric, true);
  assert.equal(at('https://duckduckgo.com/about').disableGeneric, false);

  // Without the page address only whole-host exceptions can apply.
  assert.equal(mod.matchCosmetic('www.google.com', data, ['seed']).disableGeneric, false);
  // A disabled list's exceptions do not apply.
  assert.equal(mod.matchCosmetic('www.bing.com', data, [], 'https://www.bing.com/search?q=x').disableGeneric, false);
});

test('page-scoped elemhide and specifichide follow the page too', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.g'],
        unhideGeneric: [],
        hideSpecific: { 'example.com': ['.specific'] },
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: { generichide: {}, elemhide: {}, specifichide: {} },
    pathExceptions: {
      generichide: {},
      elemhide: { seed: ['example.com/embed/*'] },
      specifichide: { seed: ['example.com/share.php*'] },
    },
  };
  const embed = mod.matchCosmetic('example.com', data, ['seed'], 'https://example.com/embed/1');
  assert.equal(embed.disableSpecific, true);
  assert.deepEqual(embed.hide, []);
  const share = mod.matchCosmetic('example.com', data, ['seed'], 'https://example.com/share.php?u=1');
  assert.equal(share.disableSpecific, true);
  assert.equal(share.disableGeneric, false);
  const home = mod.matchCosmetic('example.com', data, ['seed'], 'https://example.com/');
  assert.deepEqual(home.hide, ['.specific']);
});

test('page-scoped exceptions become path-limited match patterns', () => {
  // `*.bing.com` already covers www; a list host is never www-folded (a `www.` exception is
  // for www and below only).
  assert.deepEqual(mod.pathExceptionMatchPatterns('bing.com/search?*'), [
    '*://bing.com/search?*',
    '*://*.bing.com/search?*',
  ]);
  assert.deepEqual(mod.pathExceptionMatchPatterns('www.example.com/a*'), [
    '*://www.example.com/a*',
    '*://*.www.example.com/a*',
  ]);
  assert.deepEqual(mod.pathExceptionMatchPatterns('google.*/search?*'), [], 'no pattern for an entity');
  assert.deepEqual(mod.pathExceptionMatchPatterns('bing.com'), [], 'a whole-host entry has no path');
  // The glob is literal apart from `*`: `?` and `.` are not wildcards, as in a match pattern.
  assert.equal(mod.pathExceptionMatches('yandex.com/search/?*', 'yandex.com', '/search/?text=a'), true);
  assert.equal(mod.pathExceptionMatches('yandex.com/search/?*', 'yandex.com', '/search/x'), false);
  assert.equal(mod.pathExceptionMatches('a.com/x.php*', 'a.com', '/xyphp'), false);
  assert.equal(mod.pathExceptionMatches('a.com/end', 'a.com', '/end/more'), false);
  assert.equal(mod.pathExceptionMatches('a.com/p/*_c-*', 'sub.a.com', '/p/1_c-2'), true);
  assert.equal(mod.pathExceptionMatches('a.com/p*', 'b.com', '/p'), false);
});

test('matchScriptlets applies exceptions and dedupes', () => {
  const data = {
    byList: {
      a: {
        scriptlets: [
          { domains: { include: ['example.com'], exclude: [] }, name: 'set-constant', args: ['x', 'true'] },
          { domains: { include: ['example.com'], exclude: [] }, name: 'set-constant', args: ['x', 'true'] },
        ],
        exceptions: [
          { domains: { include: ['example.com'], exclude: [] }, name: 'abort-on-property-read', args: ['ads'] },
        ],
      },
      b: {
        scriptlets: [
          { domains: { include: ['example.com'], exclude: [] }, name: 'abort-on-property-read', args: ['ads'] },
        ],
        exceptions: [],
      },
    },
  };
  const rules = mod.matchScriptlets('example.com', data, ['a', 'b']);
  assert.equal(rules.length, 1);
  assert.equal(rules[0].name, 'set-constant');
});

test('normalizeHostname strips www', () => {
  assert.equal(mod.normalizeHostname('www.Example.COM'), 'example.com');
  assert.equal(mod.isAllowlistedHost('www.example.com', ['example.com']), true);
});

test('should not strip www when remainder is a bare public suffix', () => {
  assert.equal(mod.normalizeHostname('www.com'), 'www.com');
  assert.equal(mod.normalizeHostname('www.co.uk'), 'www.co.uk');
  assert.equal(mod.normalizeHostname('WWW.COM.AU'), 'www.com.au');
  assert.equal(mod.normalizeHostname('www.example.com'), 'example.com');
});

test('should not strip www from multi-tenant platform suffixes', () => {
  // www.github.io → github.io would let allowlist AAR every GitHub Pages tenant.
  assert.equal(mod.normalizeHostname('www.github.io'), 'www.github.io');
  assert.equal(mod.normalizeHostname('www.blogspot.com'), 'www.blogspot.com');
  assert.equal(mod.normalizeHostname('www.pages.dev'), 'www.pages.dev');
  assert.equal(mod.normalizeHostname('alice.github.io'), 'alice.github.io');
});

test('should not treat bare TLD allowlist entries as matching all sites', () => {
  assert.equal(mod.isSafeAllowlistHost('com'), false);
  assert.equal(mod.isSafeAllowlistHost('co.uk'), false);
  assert.equal(mod.isSafeAllowlistHost('www.com'), true);
  assert.equal(mod.isAllowlistedHost('evil.com', ['com']), false);
  assert.equal(mod.isAllowlistedHost('shop.co.uk', ['co.uk']), false);
  assert.equal(mod.isAllowlistedHost('www.com', ['www.com']), true);
  assert.equal(mod.isAllowlistedHost('evil.com', ['www.com']), false);
});

test('should reject multi-tenant platform suffixes on the user allowlist', () => {
  // Concrete trigger: visit https://github.io (live Pages docs), toggle allowlist →
  // requestDomains:['github.io'] would allowAllRequests on every *.github.io site.
  assert.equal(mod.isMultiTenantPublicSuffix('github.io'), true);
  assert.equal(mod.isSafeAllowlistHost('github.io'), false);
  assert.equal(mod.isSafeAllowlistHost('blogspot.com'), false);
  assert.equal(mod.isSafeAllowlistHost('alice.github.io'), true);
  assert.equal(mod.isAllowlistedHost('alice.github.io', ['github.io']), false);
  assert.equal(mod.isAllowlistedHost('alice.github.io', ['alice.github.io']), true);
  // Generichide registration still needs match patterns for EasyList
  // @@||github.io^$generichide — allowlistMatchPatterns must not drop them.
  assert.deepEqual(mod.allowlistMatchPatterns('github.io'), [
    '*://github.io/*',
    '*://*.github.io/*',
    '*://www.github.io/*',
  ]);
  assert.deepEqual(mod.allowlistMatchPatterns('com'), []);
});

test('should emit only exact match patterns for IPv4 allowlist hosts', () => {
  assert.deepEqual(mod.allowlistMatchPatterns('192.168.1.1'), ['*://192.168.1.1/*']);
  assert.deepEqual(mod.allowlistMatchPatterns('example.com'), [
    '*://example.com/*',
    '*://*.example.com/*',
    '*://www.example.com/*',
  ]);
  assert.deepEqual(mod.allowlistMatchPatterns('com'), []);
  assert.deepEqual(mod.allowlistMatchPatterns('co.uk'), []);
});

test('disabled lists are excluded from mergeCosmeticLists', () => {
  const data = {
    byList: {
      on: {
        hideGeneric: ['.on'],
        unhideGeneric: [],
        hideSpecific: { 'example.com': ['.a'] },
        unhideSpecific: {},
        procedural: [],
      },
      off: {
        hideGeneric: ['.off'],
        unhideGeneric: [],
        hideSpecific: { 'example.com': ['.b'] },
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: { generichide: {}, elemhide: {}, specifichide: {} },
  };
  const m = mod.matchCosmetic('example.com', data, ['on']);
  assert.ok(m.hide.includes('.a'));
  assert.ok(!m.hide.includes('.b'));
});

test('parseProcedural keeps native :has in prefix, splits at :has-text', () => {
  const r = mod.parseProcedural('.container:has(> .s):has-text(Ad)');
  assert.equal(r.prefix, '.container:has(> .s)');
  assert.equal(r.ops.length, 1);
  assert.equal(r.ops[0].name, 'has-text');
  assert.equal(r.ops[0].arg, 'Ad');
});

test('parseProcedural with leading xpath', () => {
  const r = mod.parseProcedural(':xpath(//div[@id="ad"])');
  assert.equal(r.prefix, '*');
  assert.equal(r.ops[0].name, 'xpath');
  assert.equal(r.ops[0].arg, '//div[@id="ad"]');
});

test('parseProcedural on a plain selector yields no ops', () => {
  const r = mod.parseProcedural('.just .css');
  assert.equal(r.prefix, '.just .css');
  assert.equal(r.ops.length, 0);
});

test('parseProcedural captures a trailing :not so it is not silently dropped', () => {
  const r = mod.parseProcedural('.a:has-text(x):not(.keep)');
  assert.equal(r.prefix, '.a');
  assert.deepEqual(
    r.ops.map((o) => o.name),
    ['has-text', 'not'],
  );
  assert.equal(r.ops[1].arg, '.keep');
});

test('should keep trailing CSS after a procedural op', () => {
  const r = mod.parseProcedural('.ad:has-text(Sponsored) > .inner');
  assert.equal(r.prefix, '.ad');
  assert.deepEqual(
    r.ops.map((o) => o.name),
    ['has-text', 'selector'],
  );
  assert.equal(r.ops[0].arg, 'Sponsored');
  assert.equal(r.ops[1].arg, '> .inner');
});

test('quote-aware paren reading: a ) inside a string does not truncate the arg', () => {
  const r = mod.parseProcedural(':xpath(//a[text()=")"])');
  assert.equal(r.ops[0].name, 'xpath');
  assert.equal(r.ops[0].arg, '//a[text()=")"]');
});

test('mergeCosmeticLists is memoized per (dataset, enabled lists)', () => {
  const data = {
    byList: {
      a: {
        hideGeneric: ['.a'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
      b: {
        hideGeneric: ['.b'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: { generichide: {}, elemhide: {}, specifichide: {} },
  };

  // Same inputs -> same object, so matchCosmetic stops rebuilding ~29k selectors per frame.
  const first = mod.mergeCosmeticLists(data, ['a']);
  assert.equal(mod.mergeCosmeticLists(data, ['a']), first, 'identical inputs should hit cache');

  // Changing the enabled set must NOT serve the stale merge — this is the failure mode a
  // naive cache introduces: toggling a list off in Options would keep hiding its selectors.
  const both = mod.mergeCosmeticLists(data, ['a', 'b']);
  assert.notEqual(both, first);
  assert.deepEqual([...both.hideGeneric].sort(), ['.a', '.b']);
  assert.deepEqual(mod.mergeCosmeticLists(data, ['a']).hideGeneric, ['.a']);

  // A different dataset object is a different cache identity too.
  const other = { ...data, byList: { a: data.byList.a } };
  assert.notEqual(mod.mergeCosmeticLists(other, ['a']), first);
});

test('memoized merge is not mutated by matchCosmetic', () => {
  const data = {
    byList: {
      a: {
        hideGeneric: ['.gen'],
        unhideGeneric: [],
        hideSpecific: { 'example.com': ['.spec'] },
        unhideSpecific: {},
        procedural: [
          { selector: '.p', domains: { include: ['example.com'], exclude: [] }, op: 'has', arg: 'x' },
        ],
      },
    },
    networkExceptions: { generichide: { a: ['example.com'] }, elemhide: {}, specifichide: {} },
  };
  const merged = mod.mergeCosmeticLists(data, ['a']);
  const snapshot = JSON.stringify(merged);

  // generichide pushes the whole generic set into `unhide`; if that path mutated the shared
  // merge, the next page would inherit a corrupted dataset.
  mod.matchCosmetic('example.com', data, ['a']);
  mod.matchCosmetic('other.example', data, ['a']);

  assert.equal(JSON.stringify(mod.mergeCosmeticLists(data, ['a'])), snapshot);
});

test('should ignore cosmetic exceptions from a disabled list', () => {
  const data = {
    byList: {
      seed: {
        hideGeneric: ['.g'],
        unhideGeneric: [],
        hideSpecific: {},
        unhideSpecific: {},
        procedural: [],
      },
    },
    networkExceptions: {
      generichide: { 'easylist-cookie': ['login.csdisco.com', 'my101.me'] },
      elemhide: {},
      specifichide: {},
    },
  };
  const off = mod.matchCosmetic('login.csdisco.com', data, ['seed']);
  assert.equal(off.disableGeneric, false);
  const on = mod.matchCosmetic('login.csdisco.com', data, ['seed', 'easylist-cookie']);
  assert.equal(on.disableGeneric, true);
  const mergedOff = mod.mergeNetworkExceptions(data, ['seed']);
  assert.deepEqual(mergedOff.generichide, []);
});

test('should treat a trailing :first-child as a compound continuation', () => {
  const r = mod.parseProcedural('.ad:has-text(hello):first-child');
  assert.equal(r.prefix, '.ad');
  assert.deepEqual(
    r.ops.map((o) => o.name),
    ['has-text', 'selector'],
  );
  assert.equal(r.ops[1].arg, ':first-child');
  assert.equal(mod.trailingSelectorMode(r.ops[1].arg), 'self');
});

test('should keep a descendant combinator distinct from a compound continuation', () => {
  const r = mod.parseProcedural('.ad:has-text(hello) .inner');
  assert.equal(r.ops[1].arg, ' .inner');
  assert.equal(mod.trailingSelectorMode(r.ops[1].arg), 'descendant');
  assert.equal(mod.trailingSelectorMode('> .inner'), 'child');
  assert.equal(mod.trailingSelectorMode(':first-child'), 'self');
});

test('runtime procedural operators match the compiler vocabulary', async () => {
  const { PROCEDURAL_OP_NAMES: compilerOps } = await import('../scripts/lib/procedural-ops.mjs');
  assert.deepEqual([...mod.PROCEDURAL_OP_NAMES].sort(), [...compilerOps].sort());
});

test('should observe characterData for text procedural filters', () => {
  const text = mod.proceduralMutationObserverInit(['.ad:has-text(Sponsored)']);
  assert.equal(text.characterData, true);
  assert.equal(text.childList, true);
  const cssOnly = mod.proceduralMutationObserverInit(['.ad:matches-attr(data-ad)']);
  assert.equal(cssOnly.characterData, false);
  assert.equal(cssOnly.attributes, true);
});
