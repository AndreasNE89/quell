// Tests for the filter → DNR converter (parse-filter.mjs + to-dnr.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLine, splitArgs } from '../scripts/lib/parse-filter.mjs';
import { PROCEDURAL_OP_NAMES, isProceduralCosmeticBody } from '../scripts/lib/procedural-ops.mjs';

const FILTERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'filters');
import {
  toDnrRule,
  isPublicSuffixDomain,
  regexFilterHasLiteralScope,
} from '../scripts/lib/to-dnr.mjs';
import { PRIORITY } from '../scripts/lib/limits.mjs';

/** Parse a single line and convert it (if network). */
function convert(line) {
  const p = parseLine(line);
  return { parsed: p, dnr: p?.type === 'network' ? toDnrRule(p) : null };
}

test('comments and blanks are ignored', () => {
  assert.equal(parseLine('! a comment'), null);
  assert.equal(parseLine(''), null);
  assert.equal(parseLine('[Adblock Plus 2.0]'), null);
});

test('basic block rule with resource type + third-party', () => {
  const { parsed, dnr } = convert('||ads.example^$script,third-party');
  assert.equal(parsed.type, 'network');
  assert.equal(parsed.pattern, '||ads.example^');
  assert.deepEqual(parsed.options.resourceTypes, ['script']);
  assert.equal(parsed.options.thirdParty, true);

  assert.equal(dnr.rule.action.type, 'block');
  assert.equal(dnr.rule.priority, PRIORITY.BLOCK);
  assert.equal(dnr.rule.condition.urlFilter, '||ads.example^');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['script']);
  assert.equal(dnr.rule.condition.domainType, 'thirdParty');
});

test('document exception becomes allowAllRequests', () => {
  const { dnr } = convert('@@||good.example^$document');
  assert.equal(dnr.rule.action.type, 'allowAllRequests');
  assert.equal(dnr.rule.priority, PRIORITY.ALLOW);
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['main_frame']);
});

test('$document,$subdocument exception allowlists both frame types', () => {
  const { dnr } = convert('@@||good.example^$document,subdocument');
  assert.equal(dnr.rule.action.type, 'allowAllRequests');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['main_frame', 'sub_frame']);
});

test('unscoped $document exception is dropped (would globally allowAllRequests)', () => {
  for (const line of ['@@$document', '@@*$document', '@@||*$document']) {
    const { dnr } = convert(line);
    assert.equal(dnr.skip, 'too-broad-allow-all', line);
  }
});

test('match-all URL/regex $document exceptions are dropped (residual global AAR)', () => {
  // Presence of urlFilter/regexFilter alone is not enough scope — these match every
  // (or every http(s)) navigation and would disable network blocking site-wide.
  for (const line of [
    '@@/.*/$document',
    '@@/.+/$document',
    '@@/^/$document',
    '@@/$document',
    '@@|$document',
    '@@^$document',
    '@@||^$document',
    '@@||.$document',
    '@@/https?:\\/\\//$document',
    // Scheme-prefix / counted / non-greedy residuals after #18
    '@@|http*$document',
    '@@|https://*$document',
    '@@|http:$document',
    '@@http*$document',
    '@@/^http/$document',
    '@@/.{0,}/$document',
    '@@/.*?/$document',
    '@@/.*|a/$document',
    // Wildcard-wrapped scheme / authority residuals after #20
    '@@*http*$document',
    '@@*://*$document',
    '@@|http*://*$document',
    '@@*http*://*$document',
    // Leading-wildcard public / multi-tenant suffix (||*.com^ → *.com^)
    '@@||*.com^$document',
    '@@*.com^$document',
    '@@*.github.io^$document',
    // Regex any-char / any-host residuals
    '@@/[\\s\\S]*/$document',
    '@@/[\\s\\S]+/$document',
    '@@/[\\s\\S]{1,}/$document',
    '@@/[\\d\\D]+/$document',
    '@@/[\\w\\W]+/$document',
    '@@/^https?:\\/\\/[^\\/]+/$document',
    '@@/^https?:\\/\\/[^\\/]{1,}/$document',
    '@@/^https?:\\/\\/[^\\/]+.*/$document',
  ]) {
    const { dnr } = convert(line);
    assert.equal(dnr.skip, 'too-broad-allow-all', line);
  }
});

test('public-suffix-only $document domain scope is dropped (TLD-wide AAR)', () => {
  // Chrome requestDomains/initiatorDomains match the listed domain and all
  // subdomains — `com` would allowAllRequests across essentially *.com.
  for (const line of [
    '@@*$document,to=com',
    '@@*$document,domain=com',
    '@@*$document,to=co.uk',
    '@@*$document,domain=org',
  ]) {
    const { dnr } = convert(line);
    assert.equal(dnr.skip, 'too-broad-allow-all', line);
  }
});

test('multi-tenant platform suffix $document scope is dropped (tenant-wide AAR)', () => {
  // Residual after #20/#22: github.io is not a bare TLD but requestDomains and
  // ||github.io^ still match every Pages tenant — same over-unblock class.
  for (const line of [
    '@@*$document,to=github.io',
    '@@*$document,domain=blogspot.com',
    '@@||github.io^$document',
    '@@||blogspot.com^$document',
    '@@||github.io/path$document',
  ]) {
    const { dnr } = convert(line);
    assert.equal(dnr.skip, 'too-broad-allow-all', line);
  }
  // Real tenant host still allowlists.
  const ok = convert('@@||alice.github.io^$document');
  assert.equal(ok.dnr.rule.action.type, 'allowAllRequests');
  assert.equal(ok.dnr.rule.condition.urlFilter, '||alice.github.io^');
});

test('mixed real-host + public-suffix $document strips TLD (residual after #20)', () => {
  // hasMeaningfulDomainScope was true because example.com is real, but Chrome
  // OR-matches every requestDomains/initiatorDomains entry — leaving `com` would
  // still allowAllRequests across *.com. Strip the suffix; keep the real host.
  // A document's `domain=` is the page being opened (uBO), so it lands in requestDomains too.
  for (const [line, field, expected] of [
    ['@@*$document,to=example.com|com', 'requestDomains', ['example.com']],
    ['@@*$document,domain=example.com|com', 'requestDomains', ['example.com']],
    ['@@*$document,to=example.com|co.uk', 'requestDomains', ['example.com']],
    ['@@*$document,domain=example.com|co.uk', 'requestDomains', ['example.com']],
    ['@@*$document,domain=192.168.1.1|com', 'requestDomains', ['192.168.1.1']],
  ]) {
    const { dnr } = convert(line);
    assert.equal(dnr.rule.action.type, 'allowAllRequests', line);
    assert.deepEqual(dnr.rule.condition[field], expected, line);
    assert.equal(dnr.rule.condition[field].includes('com'), false, line);
    assert.equal(dnr.rule.condition[field].includes('co.uk'), false, line);
    assert.equal(dnr.rule.condition.initiatorDomains, undefined, line);
  }
});

test('plain allow with mixed public-suffix domain also strips TLD', () => {
  const { dnr } = convert('@@*$script,to=example.com|com');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.deepEqual(dnr.rule.condition.requestDomains, ['example.com']);
});

test('plain allow with multi-tenant suffix urlFilter is dropped', () => {
  const { dnr } = convert('@@||github.io^$script');
  assert.equal(dnr.skip, 'too-broad-allow');
  const scoped = convert('@@||alice.github.io^$script');
  assert.equal(scoped.dnr.rule.action.type, 'allow');
});

test('match-all plain allow exceptions are dropped (global ALLOW over BLOCK)', () => {
  // Without $document these still emit action:allow at PRIORITY.ALLOW — a
  // universal url/regex with no host scope disables network blocking globally.
  for (const line of [
    '@@|http*',
    '@@/.*/',
    '@@/',
    '@@|',
    '@@/^http/',
    '@@*http*',
    '@@*://*',
    '@@|http*://*',
    '@@||*.com^$script',
    '@@/[\\s\\S]*/',
    '@@/[\\s\\S]+/',
    '@@/[\\s\\S]{1,}/',
    '@@/[\\d\\D]+/',
    '@@/^https?:\\/\\/[^\\/]+/',
    '@@/^https?:\\/\\/[^\\/]{1,}/',
  ]) {
    const { dnr } = convert(line);
    assert.equal(dnr.skip, 'too-broad-allow', line);
  }
});

test('path-scoped $document exception still allowAllRequests', () => {
  const { dnr } = convert('@@/ads.js$document');
  assert.equal(dnr.rule.action.type, 'allowAllRequests');
  assert.equal(dnr.rule.condition.urlFilter, '/ads.js');
});

test('hostname-scoped regex $document exception still allowAllRequests', () => {
  const { dnr } = convert('@@/^https:\\/\\/good\\.example\\//$document');
  assert.equal(dnr.rule.action.type, 'allowAllRequests');
  assert.equal(dnr.rule.condition.regexFilter, '^https:\\/\\/good\\.example\\/');
});

test('$document with domain= allowAllRequests on the page being opened', () => {
  // uBO's context for a top-level document is that document, so domain= names its host.
  // As an initiator it would exempt every page reached FROM good.example instead.
  const { dnr } = convert('@@$document,domain=good.example');
  assert.equal(dnr.rule.action.type, 'allowAllRequests');
  assert.deepEqual(dnr.rule.condition.requestDomains, ['good.example']);
  assert.equal(dnr.rule.condition.initiatorDomains, undefined);
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['main_frame']);
});

test('$subdocument exception is plain allow on sub_frame, not allowAllRequests', () => {
  // EasyList ships rules like @@||g.doubleclick.net/pagead/ads$subdocument,domain=…
  // These must only unblock the iframe document request, not the whole frame tree.
  const { dnr } = convert('@@||ads.example/pagead$subdocument,domain=site.example');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['sub_frame']);
  assert.deepEqual(dnr.rule.condition.initiatorDomains, ['site.example']);
});

test('$frame exception (uBO alias) is plain allow on sub_frame', () => {
  const { dnr } = convert('@@||ads.example/pagead?$frame,domain=site.example');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['sub_frame']);
});

test('$script,subdocument exception stays plain allow with both types', () => {
  const { dnr } = convert('@@||cdn.example/x$script,subdocument');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['script', 'sub_frame']);
});

test('non-document exception is a plain allow', () => {
  const { dnr } = convert('@@||api.example^$xmlhttprequest');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.equal(dnr.rule.priority, PRIORITY.ALLOW);
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['xmlhttprequest']);
});

test('domain option maps to initiator include/exclude', () => {
  const { dnr } = convert('||x.example^$domain=a.com|~b.com');
  assert.deepEqual(dnr.rule.condition.initiatorDomains, ['a.com']);
  assert.deepEqual(dnr.rule.condition.excludedInitiatorDomains, ['b.com']);
});

test('redirect rule outranks block and points at the bundled resource', () => {
  const { dnr } = convert('||host.example/ad.js$script,redirect=noopjs');
  assert.equal(dnr.rule.action.type, 'redirect');
  assert.equal(dnr.rule.action.redirect.extensionPath, '/redirects/noop.js');
  assert.equal(dnr.rule.priority, PRIORITY.REDIRECT);
  assert.ok(dnr.rule.priority > PRIORITY.BLOCK, 'redirect must beat block');
  assert.ok(dnr.rule.priority < PRIORITY.ALLOW, 'allow must beat redirect');
});

test('important redirect outranks important block', () => {
  const { dnr } = convert('||host.example/ad.js$script,redirect=noopjs,important');
  assert.equal(dnr.rule.action.type, 'redirect');
  assert.equal(dnr.rule.priority, PRIORITY.IMPORTANT_REDIRECT);
  assert.ok(dnr.rule.priority > PRIORITY.IMPORTANT_BLOCK);
  assert.ok(dnr.rule.priority < PRIORITY.IMPORTANT_ALLOW);
});

test('$redirect-rule is skipped (not expressible in DNR)', () => {
  const { dnr } = convert('||host.example/ad.js$script,redirect-rule=noopjs');
  assert.equal(dnr.skip, 'redirect-rule');
});

test('$csp is skipped rather than emitted as block', () => {
  const { dnr } = convert('||example.com^$csp=script-src');
  assert.ok(dnr.skip?.startsWith('unsupported:'), dnr.skip);
});

test('$to maps to requestDomains', () => {
  const { dnr } = convert('||tracker.example^$to=ads.example|~cdn.example');
  assert.deepEqual(dnr.rule.condition.requestDomains, ['ads.example']);
  assert.deepEqual(dnr.rule.condition.excludedRequestDomains, ['cdn.example']);
});

test('isValidDnrDomain accepts canonical hosts / IPv4 / bracketed IPv6, rejects wildcards', async () => {
  const { isValidDnrDomain } = await import('../scripts/lib/to-dnr.mjs');
  assert.equal(isValidDnrDomain('example.com'), true);
  assert.equal(isValidDnrDomain('sub.example.co.uk'), true);
  assert.equal(isValidDnrDomain('192.168.1.1'), true);
  assert.equal(isValidDnrDomain('[::1]'), true, 'bracketed IPv6');
  assert.equal(isValidDnrDomain('gmx.*'), false, 'entity wildcard');
  assert.equal(isValidDnrDomain('$domain=fortune.com'), false, 'option bleed');
  assert.equal(isValidDnrDomain(''), false);
});

test('isValidDnrDomain refuses partial and non-canonical IPv4 the URL parser rewrites', async () => {
  // A host whose last label is numeric is parsed as IPv4: `10.0.0` becomes 10.0.0.0 and
  // `010.0.0.1` becomes 8.0.0.1, so as a request/initiator domain it can never match.
  const { isValidDnrDomain } = await import('../scripts/lib/to-dnr.mjs');
  for (const host of ['10.0.0', '192.168', '256.1.1.1', '010.0.0.1', '1.2.3.4.5', 'foo.123', 'a.0x1f']) {
    assert.equal(isValidDnrDomain(host), false, host);
  }
  for (const host of ['0.0.0.0', '255.255.255.255', '10.0.0.1', '123.example', 'x1.a2']) {
    assert.equal(isValidDnrDomain(host), true, host);
  }
  // Dropping the only include never widens the rule; dropping one of several narrows it.
  assert.equal(convert('||ads.example^$domain=10.0.0').dnr.skip, 'invalid-domain');
  assert.deepEqual(
    convert('||ads.example^$domain=10.0.0|site.example').dnr.rule.condition.initiatorDomains,
    ['site.example'],
  );
  assert.equal(convert('||ads.example^$domain=~192.168').dnr.skip, 'invalid-domain');
});

test('entity-wildcard $domain drops invalid entries, keeping valid ones', () => {
  const { dnr } = convert('||x.example/a.js$script,domain=gmx.*|realsite.com');
  assert.equal(dnr.skip, undefined);
  assert.deepEqual(dnr.rule.condition.initiatorDomains, ['realsite.com']);
});

test('rule scoped ONLY to an invalid entity domain is skipped (not shipped globally)', () => {
  // ||uim.tifbs.net/js/*.js$domain=gmx.* — dropping gmx.* would block the script on every
  // site, broader than the author scoped it. Skip instead.
  const { dnr } = convert('||uim.tifbs.net/js/x.js$script,domain=gmx.*');
  assert.equal(dnr.rule, undefined);
  assert.equal(dnr.skip, 'invalid-domain');
});

test('bracketed-IPv6 excluded initiator domains are kept when valid', () => {
  const { dnr } = convert('||0.0.0.0^$domain=~[::1]|~[::]');
  assert.equal(dnr.skip, undefined);
  assert.deepEqual(dnr.rule.condition.excludedInitiatorDomains, ['[::1]', '[::]']);
  assert.equal(dnr.rule.action.type, 'block');
});

test('entity-wildcard $to (requestDomains) with no valid entry is skipped', () => {
  const { dnr } = convert('||tracker.example^$to=gmx.*');
  assert.equal(dnr.rule, undefined);
  assert.equal(dnr.skip, 'invalid-domain');
});

test('$generichide with a pattern is a cosmetic exception, not network allow', () => {
  const { dnr } = convert('@@||example.com^$generichide');
  assert.equal(dnr.rule, undefined);
  assert.equal(dnr.cosmeticException, 'generichide');
});

test('network types listed next to ghide/ehide are allowed too, as in uBO', () => {
  // `@@*$script,xhr,ghide,domain=uptoplay.net`: generic hiding off there, and its scripts and XHRs
  // allowed. Before, only the cosmetic half survived and the site's own scripts stayed blocked.
  const both = convert('@@*$script,xhr,ghide,domain=uptoplay.net').dnr;
  assert.equal(both.cosmeticException, 'generichide');
  assert.equal(both.rule.action.type, 'allow');
  assert.deepEqual(both.rule.condition.resourceTypes, ['script', 'xmlhttprequest']);
  assert.deepEqual(both.rule.condition.initiatorDomains, ['uptoplay.net']);
  const firstParty = convert('@@||im9.eu^$image,ghide,1p').dnr;
  assert.equal(firstParty.cosmeticException, 'generichide');
  assert.deepEqual(firstParty.rule.condition.resourceTypes, ['image']);
  assert.equal(firstParty.rule.condition.domainType, 'firstParty');
  // With no network type listed there is nothing to allow: an allow would cover every request.
  for (const line of ['@@||example.com^$generichide', '@@||example.com^$~script,ghide', '@@*$ghide,domain=web.de']) {
    const { dnr } = convert(line);
    assert.equal(dnr.cosmeticException, 'generichide', line);
    assert.equal(dnr.rule, undefined, line);
    assert.equal(dnr.rules, undefined, line);
  }
});

test('should map uBO $ghide/$ehide/$shide aliases to cosmetic exceptions', () => {
  // ubo-filters ships ~859 $ghide rules; treating them as unsupported dropped all of them.
  assert.equal(convert('@@||bild.de^$ghide').dnr.cosmeticException, 'generichide');
  assert.equal(convert('@@||example.com^$ehide').dnr.cosmeticException, 'elemhide');
  assert.equal(convert('@@||example.com^$shide').dnr.cosmeticException, 'specifichide');
  assert.equal(convert('@@*$ghide,domain=web.de|gmx.*').dnr.cosmeticException, 'generichide');
  assert.equal(convert('@@*$ghide,domain=web.de|gmx.*').dnr.skip, undefined);
  assert.deepEqual(convert('@@*$ghide,domain=web.de|gmx.*').parsed.options.initiatorDomains, [
    'web.de',
    'gmx.*',
  ]);
});

test('should extract entity hosts from generichide patterns for runtime matching', async () => {
  const { hostsFromPattern } = await import('../scripts/lib/parse-filter.mjs');
  // EasyList: @@||www.google.*/search?$generichide is scoped to search pages. Keyed by host it
  // would turn generic hiding off on every google.* property, so it yields no host at all.
  assert.deepEqual(hostsFromPattern('||www.google.*/search?', false), []);
  assert.deepEqual(hostsFromPattern('||www.pahe.*^', false), ['www.pahe.*']);
  assert.deepEqual(hostsFromPattern('||pahe.*^', false), ['pahe.*']);
  assert.deepEqual(hostsFromPattern('||userupload.*^', false), ['userupload.*']);
  assert.deepEqual(hostsFromPattern('||example.com^', false), ['example.com']);
  assert.deepEqual(hostsFromPattern('||mail.google.com^', false), ['mail.google.com']);
});

test('should map trailing-dot hostname prefixes to entity keys for generichide', async () => {
  const { hostsFromPattern } = await import('../scripts/lib/parse-filter.mjs');
  // ubo-filters: @@||stream4free.$ghide — must not become bare `stream4free`
  // (suffix match misses stream4free.tv; would only hit *.stream4free).
  assert.deepEqual(hostsFromPattern('||stream4free.', false), ['stream4free.*']);
  assert.deepEqual(hostsFromPattern('||asd.', false), ['asd.*']);
  assert.deepEqual(hostsFromPattern('||shrink.', false), ['shrink.*']);
  assert.deepEqual(hostsFromPattern('||asd.^', false), ['asd.*']);
  // A trailing dot is a hostname prefix whatever the label count: EasyList's `||music.amazon.`
  // means music.amazon.<tld>. Truncating it to `music.amazon` produced a host no site has.
  assert.deepEqual(hostsFromPattern('||music.amazon.', false), ['music.amazon.*']);
  assert.deepEqual(hostsFromPattern('||example.com.', false), ['example.com.*']);
  assert.deepEqual(hostsFromPattern('||example.com^', false), ['example.com']);
});

test('$removeparam=<name> becomes a queryTransform redirect', () => {
  const { dnr } = convert('||example.com^$removeparam=fbclid');
  assert.equal(dnr.rule.action.type, 'redirect');
  assert.deepEqual(dnr.rule.action.redirect.transform.queryTransform.removeParams, ['fbclid']);
  // Below BLOCK, so an `@@…$removeparam` exception can sit between them (see limits.mjs).
  assert.equal(dnr.rule.priority, PRIORITY.REMOVEPARAM);
  assert.ok(dnr.rule.priority < PRIORITY.BLOCK);
  assert.equal(dnr.rule.condition.urlFilter, '||example.com^');
});

test('global $removeparam (no pattern) is allowed, not dropped as too-broad', () => {
  const { dnr } = convert('$removeparam=utm_source');
  assert.equal(dnr.skip, undefined);
  assert.deepEqual(dnr.rule.action.redirect.transform.queryTransform.removeParams, ['utm_source']);
  assert.equal(dnr.rule.condition.urlFilter, undefined);
});

test('regex / negated $removeparam is skipped, not mis-emitted', () => {
  assert.ok(convert('||x.example^$removeparam=/utm_.*/').dnr.skip?.startsWith('unsupported'));
  assert.ok(convert('||x.example^$removeparam=~keep').dnr.skip?.startsWith('unsupported'));
});

test('@@...$removeparam exception cancels the strip without out-ranking a block', () => {
  const { dnr } = convert('@@||example.com^$removeparam=fbclid');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.equal(dnr.rule.priority, PRIORITY.REMOVEPARAM_ALLOW);
  assert.ok(dnr.rule.priority > PRIORITY.REMOVEPARAM, 'beats the strip');
  assert.ok(dnr.rule.priority < PRIORITY.BLOCK, 'never unblocks');
});

test('ruleKey distinguishes $important from plain block', async () => {
  const { ruleKey } = await import('../scripts/lib/to-dnr.mjs');
  const a = convert('||ads.example^').dnr.rule;
  const b = convert('||ads.example^$important').dnr.rule;
  assert.notEqual(ruleKey(a), ruleKey(b));
});

test('noop.txt redirect resource resolves', () => {
  const { dnr } = convert('||host.example/pixel$redirect=nooptext');
  assert.equal(dnr.rule.action.redirect.extensionPath, '/redirects/noop.txt');
});

test('unknown redirect resource is skipped, not emitted', () => {
  const { dnr } = convert('||host.example/ad.js$redirect=totally-unknown');
  assert.ok(dnr.skip, 'should skip');
});

test('regex rule maps to regexFilter', () => {
  const { parsed, dnr } = convert('/ads?[0-9]+/$script');
  assert.equal(parsed.isRegex, true);
  assert.equal(dnr.rule.condition.regexFilter, 'ads?[0-9]+');
  assert.equal(dnr.rule.condition.urlFilter, undefined);
});

test('regex with a $ end-anchor and internal slashes is preserved (not mis-split)', () => {
  const { parsed, dnr } = convert('/ad/banner$/');
  assert.equal(parsed.isRegex, true, 'still recognized as a full regex');
  assert.equal(dnr.rule.condition.regexFilter, 'ad/banner$', 'end-anchor and slash kept');
  assert.equal(dnr.rule.action.type, 'block');
});

test('regex end-anchor + options: body and options both survive', () => {
  const { parsed, dnr } = convert('/ads$/$script');
  assert.equal(parsed.isRegex, true);
  assert.equal(dnr.rule.condition.regexFilter, 'ads$');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['script']);
});

test('path-anchored filter with options is not treated as full regex', () => {
  // `/ad/image/*$image` has a second `/` but is a path pattern, not `/regex/`.
  // Options must split at `$`; otherwise `$image` stays in urlFilter and the rule is dead.
  const { parsed, dnr } = convert('/ad/image/*$image');
  assert.equal(parsed.isRegex, false);
  assert.equal(parsed.pattern, '/ad/image/*');
  assert.deepEqual(parsed.options.resourceTypes, ['image']);
  assert.equal(dnr.rule.condition.urlFilter, '/ad/image/*');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['image']);
  assert.ok(!String(dnr.rule.condition.urlFilter).includes('$'));
});

test('should keep literal $ in URL path (Azure $web) and still parse $doc options', () => {
  // ubo-badware: ||blob.core.windows.net/$web/*index.html$doc
  // Splitting at the first `$` dropped this phishing rule as unsupported:web/*index.html$doc.
  const { parsed, dnr } = convert('||blob.core.windows.net/$web/*index.html$doc');
  assert.equal(parsed.pattern, '||blob.core.windows.net/$web/*index.html');
  assert.deepEqual(parsed.options.resourceTypes, ['main_frame']);
  assert.equal(parsed.unsupported.length, 0);
  assert.equal(dnr.skip, undefined);
  assert.equal(dnr.rule.condition.urlFilter, '||blob.core.windows.net/$web/*index.html');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['main_frame']);
});

test('should keep literal $.min.js path and parse $script,3p options', () => {
  // ubo-filters: /$.min.js|$script,3p — first `$` is part of the path; `|` is right-anchor.
  const { parsed, dnr } = convert('/$.min.js|$script,3p');
  assert.equal(parsed.pattern, '/$.min.js|');
  assert.deepEqual(parsed.options.resourceTypes, ['script']);
  assert.equal(parsed.options.thirdParty, true);
  assert.equal(parsed.unsupported.length, 0);
  assert.equal(dnr.rule.condition.urlFilter, '/$.min.js|');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['script']);
});

test('should strip entity domains from DNR but keep valid siblings', () => {
  // Chrome ignores the whole rule if initiatorDomains contains `gmx.*`.
  const { dnr } = convert('||uim.tifbs.net/js/*.js$script,redirect=noopjs,domain=gmx.*|web.de');
  assert.equal(dnr.skip, undefined);
  assert.deepEqual(dnr.rule.condition.initiatorDomains, ['web.de']);
  assert.ok(!dnr.rule.condition.initiatorDomains.some((d) => d.includes('*')));
});

test('should skip rule when $domain is only entity wildcards (would become global)', () => {
  const { dnr } = convert('/pop.js$domain=booru.*');
  assert.equal(dnr.skip, 'invalid-domain');
  assert.equal(dnr.rule, undefined);
});

test('should skip rule when $to uses entity wildcard', () => {
  const { dnr } = convert('||tikimall.$doc,to=tikimall.*|~tiki.vn');
  assert.equal(dnr.skip, 'invalid-domain');
});

test('should skip rule when excluded domain is invalid (dropping exclude would over-match)', async () => {
  const { isValidDnrDomain, sanitizeDnrDomainLists } = await import('../scripts/lib/to-dnr.mjs');
  assert.equal(isValidDnrDomain('web.de'), true);
  assert.equal(isValidDnrDomain('gmx.*'), false);
  assert.equal(isValidDnrDomain('$domain=fortune.com'), false);
  assert.equal(isValidDnrDomain('[::1]'), true);
  assert.equal(sanitizeDnrDomainLists(['web.de'], ['evil.*']).skip, 'invalid-domain');
  assert.deepEqual(sanitizeDnrDomainLists(['gmx.*', 'web.de'], []), {
    include: ['web.de'],
    exclude: [],
  });
});

test('should skip $replace with trailing / instead of emitting regexFilter', () => {
  // Path ends with `/` from replace=/…/ — must not be treated as full regex with no options.
  const { parsed, dnr } = convert(
    '/theme/002/js/application.js?2.0|$script,1p,replace=/video\\.maxPop/0/',
  );
  assert.equal(parsed.pattern, '/theme/002/js/application.js?2.0|');
  assert.ok(parsed.unsupported.some((t) => t.startsWith('replace=')));
  assert.equal(dnr.skip, 'unsupported:replace');
  assert.equal(dnr.rule, undefined);
});

test('should skip $replace when value contains commas', () => {
  const { parsed, dnr } = convert('||ads.example^$script,replace=/a,b/');
  assert.equal(parsed.pattern, '||ads.example^');
  assert.ok(parsed.unsupported.some((t) => t.startsWith('replace=')));
  assert.equal(dnr.skip, 'unsupported:replace');
});

test('should skip $header when value contains escaped commas', () => {
  const { parsed, dnr } = convert(
    '||example.com^$script,header=vary:/^referer\\,accept-encoding/i',
  );
  assert.equal(parsed.pattern, '||example.com^');
  assert.deepEqual(parsed.options.resourceTypes, ['script']);
  assert.ok(parsed.unsupported.some((t) => t.startsWith('header=')));
  assert.equal(dnr.skip, 'unsupported:header');
});

test('should still parse full regex with $options after closing slash', () => {
  const { parsed, dnr } = convert('/^ads$/$script,3p');
  assert.equal(parsed.pattern, '/^ads$/');
  assert.equal(parsed.isRegex, true);
  assert.deepEqual(parsed.options.resourceTypes, ['script']);
  assert.equal(parsed.options.thirdParty, true);
  assert.equal(dnr.skip, undefined);
  assert.equal(dnr.rule.condition.regexFilter, '^ads$');
});

test('should parse $badfilter without treating it as unsupported', () => {
  const { parsed, dnr } = convert('||ads.example^$script,badfilter');
  assert.equal(parsed.options.badfilter, true);
  assert.equal(dnr.badfilter, true);
  assert.equal(dnr.rule, undefined);
  assert.equal(dnr.skip, undefined);
});

test('should ignore uBO $reason metadata and still emit the network block', () => {
  // ubo-badware: ||designrigoroso.com^$all,reason=malicious — $reason is display-only.
  // Treating it as unsupported skipped the whole phishing/malware host block.
  const plain = convert('||designrigoroso.com^$all,reason=malicious');
  assert.equal(plain.parsed.unsupported.length, 0);
  assert.equal(plain.dnr.skip, undefined);
  assert.equal(plain.dnr.rule.action.type, 'block');
  assert.equal(plain.dnr.rule.condition.urlFilter, '||designrigoroso.com^');

  const quoted = convert('||outertune.org^$doc,reason="Not the official site"');
  assert.equal(quoted.parsed.unsupported.length, 0);
  assert.equal(quoted.dnr.skip, undefined);
  assert.equal(quoted.dnr.rule.action.type, 'block');
  assert.deepEqual(quoted.dnr.rule.condition.resourceTypes, ['main_frame']);

  const regex = convert(
    '/^https?:\\/\\/gitcoin-[a-z]+\\.com\\//$all,reason="Blatant scammers who are not related to GitHub or Gitcoin whatsoever."',
  );
  assert.equal(regex.parsed.unsupported.length, 0);
  assert.equal(regex.dnr.skip, undefined);
  assert.equal(regex.dnr.rule.action.type, 'block');
  assert.equal(regex.dnr.rule.condition.regexFilter, '^https?:\\/\\/gitcoin-[a-z]+\\.com\\/');
});

test('should match badfilter identity to target without badfilter token', async () => {
  const { networkFilterIdentity } = await import('../scripts/lib/to-dnr.mjs');
  const bad = parseLine('||ads.example^$script,badfilter');
  const target = parseLine('||ads.example^$script');
  assert.equal(networkFilterIdentity(bad), networkFilterIdentity(target));
  const other = parseLine('||ads.example^$image');
  assert.notEqual(networkFilterIdentity(bad), networkFilterIdentity(other));
});

test('should skip regex with positive lookahead (RE2 / Chrome DNR rejects)', () => {
  // Real offender from ubo-filters (was static rule id 1302).
  const line =
    '/^https?:\\/\\/[a-z]{8,15}\\.com?\\/(?=[0-9a-zA-Z]*%)(?=[%a-zA-Z]*\\d)(?=[%0-9a-z]*[A-Z])[%0-9a-zA-Z]{170,}$/$script,3p';
  const { dnr } = convert(line);
  assert.equal(dnr.skip, 'regex-lookaround');
  assert.equal(dnr.rule, undefined);
});

test('should skip regex with negative lookahead', () => {
  const { dnr } = convert('/^https?:\\/\\/[a-z]{8,15}\\.top\\/(?!api|available|team)[a-z]{4,}\\.json$/$script');
  assert.equal(dnr.skip, 'regex-lookaround');
});

test('should skip regex with backreference', () => {
  const { dnr } = convert('/^https:\\/\\/[0-9a-z]{7}\\.([0-9a-z]{7})\\.top\\/[0-9a-z]{7}\\?t=\\1/$script');
  assert.equal(dnr.skip, 'regex-backref');
});

test('should skip regex with repetition count above RE2 max (1000)', () => {
  const { dnr } = convert('/a{1001}/$script');
  assert.equal(dnr.skip, 'regex-repeat-limit');
});

test('should emit compact RE2-safe regex without lookarounds', () => {
  // Use $match-case so validation mirrors Chrome's case-sensitive compile path;
  // the same counted class is over budget when compiled case-insensitively.
  const { dnr } = convert(
    '/^https?:\\/\\/cdn\\.example\\.com\\/lib\\/[a-z0-9]{6,12}\\.js$/$script,match-case',
  );
  assert.equal(dnr.skip, undefined);
  assert.equal(
    dnr.rule.condition.regexFilter,
    '^https?:\\/\\/cdn\\.example\\.com\\/lib\\/[a-z0-9]{6,12}\\.js$',
  );
  assert.equal(dnr.rule.condition.isUrlFilterCaseSensitive, true);
});

test('should skip regex that exceeds Chrome DNR ~2KB compiled memory (jsdelivr offender)', () => {
  // easyprivacy static rule id 13120 — Chrome: "regexFilter value exceeded the 2KB memory limit".
  const line =
    '/^https:\\/\\/cdn\\.jsdelivr\\.net\\/npm\\/[-a-z_]{4,22}@latest\\/dist\\/script\\.min\\.js$/$script,third-party';
  const { dnr } = convert(line);
  assert.equal(dnr.skip, 'regex-memory');
  assert.equal(dnr.rule, undefined);
});

test('should skip nested counted character-class regex (ubo-badware offender)', () => {
  // Nested `{7,25}` inside `{9,13}` blows RE2 Prog size past Chrome's max_mem.
  const line =
    '/\\/(?:[0-9a-z]{7,25}-){9,13}[0-9a-z]{10,15}\\/(?:[0-9a-z]+\\/)+index\\.php/$document';
  const { dnr } = convert(line);
  assert.equal(dnr.skip, 'regex-memory');
});

test('should skip large counted any-byte regex (gorhill memoryLimitExceeded sample)', () => {
  const { dnr } = convert('/(https?:\\/\\/)104\\.154\\..{100,}/$script');
  assert.equal(dnr.skip, 'regex-memory');
});

test('should skip case-insensitive regex that exceeds Chrome 2KB memory (ubo-badware sbs)', () => {
  // Chrome 118+ defaults isUrlFilterCaseSensitive to false. Validating only with
  // case-sensitive RE2 underestimates Prog size — these shipped and Chrome skipped them.
  const line = '/^https?:\\/\\/[a-f0-9]{32}\\.[a-z]{7}\\.sbs\\b/$doc,to=sbs';
  const { dnr } = convert(line);
  assert.equal(dnr.skip, 'regex-memory');
});

test('should skip dense repeated-class regex under case-insensitive compile (ubo-badware)', () => {
  const line =
    '/^https?:\\/\\/[a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9][a-f0-9]\\.[a-z][a-z][a-z][a-z][a-z][a-z][a-z]\\.sbs\\//$doc,to=sbs';
  const { dnr } = convert(line);
  assert.equal(dnr.skip, 'regex-memory');
});

test('should skip match-case regex near Chrome Latin1 2KB ceiling (ubo-filters 4247)', () => {
  // Unicode/`u` compiles under 1990 but Chrome Latin1 still rejects — tighter budget.
  const line =
    '/^https:\\/\\/[a-z0-9-]{7,}\\.[a-z]{3,6}\\/(?:load|register)\\/(?:movie|show|episode)\\/[0-9]+(?:\\/[0-9]{1,2}){0,2}\\/?\\?[a-z]+=[a-zA-Z0-9%&]+(?:&[a-z]+=[0-9a-z]+)?$/$doc,match-case,to=~edu|~gov';
  const { dnr } = convert(line);
  assert.equal(dnr.skip, 'regex-memory');
});

test('re2UnsupportedReason reports regex-memory for oversized class repeats', async () => {
  const { re2UnsupportedReason } = await import('../scripts/lib/to-dnr.mjs');
  assert.equal(re2UnsupportedReason('[-a-z_]{4,22}'), 'regex-memory');
  assert.equal(re2UnsupportedReason('ads?[0-9]+'), null);
  // Chrome default is case-insensitive, folding ASCII letters only (Latin1): Chrome's
  // isRegexSupported accepts this both ways. Unicode `i` folding used to reject it.
  assert.equal(re2UnsupportedReason('[a-z]{10,20}'), null);
  assert.equal(re2UnsupportedReason('[a-z]{10,20}', { caseSensitive: true }), null);
  // ubo-badware hex.sbs — over budget even with match-case (Latin1 margin).
  assert.equal(
    re2UnsupportedReason('^https?:\\/\\/[a-f0-9]{32}\\.[a-z]{7}\\.sbs\\b', { caseSensitive: true }),
    'regex-memory',
  );
});

test('should sanitize ||* urlFilter (Chrome forbids domain-anchor + leading wildcard)', () => {
  // Real offender from ubo-filters (was static rule id 4217).
  const { dnr } = convert('||*ontent.steamplay.*^$all');
  assert.equal(dnr.skip, undefined);
  assert.equal(dnr.rule.condition.urlFilter, '*ontent.steamplay.*^');
  assert.ok(!dnr.rule.condition.urlFilter.startsWith('||*'));
});

test('should sanitize ||* via normalizeUrlFilter', async () => {
  const { normalizeUrlFilter } = await import('../scripts/lib/to-dnr.mjs');
  assert.deepEqual(normalizeUrlFilter('||*ads.example^'), { urlFilter: '*ads.example^' });
  assert.deepEqual(normalizeUrlFilter('||ads.example^'), { urlFilter: '||ads.example^' });
  assert.equal(normalizeUrlFilter('').skip, 'empty-url-filter');
  assert.equal(normalizeUrlFilter('||*').skip, 'url-filter-star');
});

test('bare @@||domain^ exception is a plain allow, NOT allowAllRequests', () => {
  const { dnr } = convert('@@||ads.example^');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.equal(dnr.rule.condition.urlFilter, '||ads.example^');
  assert.equal(dnr.rule.condition.resourceTypes, undefined, 'matches all types by request URL');
});

test('negated-resource-type exception never emits both resourceTypes and excludedResourceTypes', () => {
  const { dnr } = convert('@@||example.com^$~image');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.deepEqual(dnr.rule.condition.excludedResourceTypes, ['image', 'main_frame']);
  assert.equal(dnr.rule.condition.resourceTypes, undefined, 'Chrome rejects both fields together');
});

test('$important raises block priority above exceptions', () => {
  const { dnr } = convert('||x.example^$important');
  assert.equal(dnr.rule.priority, PRIORITY.IMPORTANT_BLOCK);
  assert.ok(dnr.rule.priority > PRIORITY.ALLOW);
});

test('$match-case sets case sensitivity', () => {
  const { dnr } = convert('||X.example^$match-case');
  assert.equal(dnr.rule.condition.isUrlFilterCaseSensitive, true);
});

test('overly broad filter (no url/regex/domain/type) is dropped', () => {
  const { dnr } = convert('$third-party');
  assert.ok(dnr.skip, 'should skip too-broad rule');
});

test('negated resource type maps to excludedResourceTypes', () => {
  // main_frame too: uBO never applies a negated-only filter to the page being opened.
  const { dnr } = convert('||x.example^$~script');
  assert.deepEqual(dnr.rule.condition.excludedResourceTypes, ['script', 'main_frame']);
});

test('cosmetic hide rule parses domain + selector', () => {
  const p = parseLine('example.com,~sub.example.com##.ad-box');
  assert.equal(p.type, 'cosmetic');
  assert.equal(p.kind, 'hide');
  assert.deepEqual(p.domains.include, ['example.com']);
  assert.deepEqual(p.domains.exclude, ['sub.example.com']);
  assert.equal(p.selector, '.ad-box');
});

test('generic cosmetic has no domains', () => {
  const p = parseLine('##.adsbygoogle');
  assert.equal(p.kind, 'hide');
  assert.deepEqual(p.domains.include, []);
  assert.deepEqual(p.domains.exclude, []);
});

test('cosmetic exception is unhide', () => {
  const p = parseLine('example.com#@#.ad-box');
  assert.equal(p.kind, 'unhide');
  assert.equal(p.isException, true);
});

test('procedural cosmetic detected', () => {
  const p = parseLine('example.com##.box:has-text(Sponsored)');
  assert.equal(p.kind, 'procedural');
});

test('should classify standalone supported procedural operators as procedural', () => {
  assert.equal(parseLine('example.com##.ad:remove()').kind, 'procedural');
  assert.equal(parseLine('example.com##.ad:matches-attr(data-ad)').kind, 'procedural');
  assert.equal(parseLine('example.com##.ad:matches-path(/shop/)').kind, 'procedural');
  assert.equal(parseLine('example.com##.ad:if(.child)').kind, 'procedural');
  assert.equal(parseLine('example.com##.ad').kind, 'hide');
});

test('uBO scriptlet syntax parses name + args', () => {
  const p = parseLine('example.com##+js(set-constant, canRunAds, true)');
  assert.equal(p.kind, 'scriptlet');
  assert.equal(p.scriptlet.name, 'set-constant');
  assert.deepEqual(p.scriptlet.args, ['canRunAds', 'true']);
});

test('AdGuard scriptlet syntax parses', () => {
  const p = parseLine("example.com#%#//scriptlet('abort-on-property-read', 'ads')");
  assert.equal(p.kind, 'scriptlet');
  assert.equal(p.scriptlet.name, 'abort-on-property-read');
  assert.deepEqual(p.scriptlet.args, ['ads']);
});

test('should keep regex backslashes in scriptlet arguments', () => {
  assert.deepEqual(splitArgs('/[^\\n]+/, next'), ['/[^\\n]+/', 'next']);
  assert.deepEqual(splitArgs('a\\,b, c'), ['a,b', 'c']);
  // `\\` before a comma is an escaped backslash, not an escaped comma: uBO keeps both
  // backslashes and splits there (test/parser-scriptlet-args.test.mjs has the shipped cases).
  assert.deepEqual(splitArgs('a\\\\,b'), ['a\\\\', 'b']);

  const ubo = readFileSync(join(FILTERS, 'ubo-filters.txt'), 'utf8');
  const searchAds = ubo.split('\n').find((l) => l.includes('SEARCH_ADS') && l.includes('+js('));
  const market = ubo.split('\n').find((l) => l.includes('MarketplaceFeedAdStory') && l.includes('+js('));
  assert.ok(searchAds && market, 'shipped Facebook scriptlets must exist');
  const searchParsed = parseLine(searchAds);
  const marketParsed = parseLine(market);
  assert.ok(searchParsed.scriptlet.args[0].includes('[^\\n]'));
  assert.ok(!searchParsed.scriptlet.args[0].includes('[^n]'));
  assert.ok(marketParsed.scriptlet.args[0].includes('[^\\n]'));

  const rx = /^\/(.*)\/([a-z]*)$/.exec(searchParsed.scriptlet.args[0]);
  assert.ok(rx, 'SEARCH_ADS needle must be a /pattern/flags regex');
  const re = new RegExp(rx[1], rx[2]);
  // The letter n appears before cursor; [^\n] still matches, [^n] (the old parse) does not.
  assert.equal(re.test('{"node":{"role":"SEARCH_ADS","name":1,"cursor":"x"}}'), true);
});

test('parser procedural vocabulary includes every runtime operator name', () => {
  for (const name of PROCEDURAL_OP_NAMES) {
    assert.equal(isProceduralCosmeticBody(`.ad:${name}(x)`), true, name);
  }
});

// --- $all / $removeparam must reach main_frame -------------------------------
// DNR omits main_frame when resourceTypes is absent, but uBO's `$all` means "every type
// INCLUDING the document". ubo-badware ships 1368 `$all` phishing/malware host blocks and is
// enabled by default, so an omitted type list silently lets every one of them be navigated to.

test('$all block covers main_frame (DNR default would exclude it)', () => {
  const { parsed, dnr } = convert('||buzzadnetwork.com^$all');
  assert.ok(parsed.options.resourceTypes.includes('main_frame'));
  assert.equal(dnr.rule.action.type, 'block');
  assert.ok(
    dnr.rule.condition.resourceTypes.includes('main_frame'),
    'a $all rule that omits main_frame cannot block a top-level navigation',
  );
  for (const t of ['sub_frame', 'script', 'image', 'xmlhttprequest', 'websocket']) {
    assert.ok(dnr.rule.condition.resourceTypes.includes(t), t);
  }
});

test('$all keeps working alongside other options', () => {
  // A top-level document is first-party to itself in uBO, so `$3p` never blocks the
  // navigation: only the subresource part ships, and it keeps the party condition.
  const { dnr } = convert('||ads.example^$all,third-party');
  assert.equal(dnr.rule.condition.resourceTypes.includes('main_frame'), false);
  assert.ok(dnr.rule.condition.resourceTypes.includes('sub_frame'));
  assert.equal(dnr.rule.condition.domainType, 'thirdParty');
  assert.equal(dnr.partialSkip, undefined, 'a part that can never match is not a loss');
});

test('typeless $removeparam strips the param from top-level URLs too', () => {
  const { dnr } = convert('||example.com^$removeparam=fbclid');
  assert.ok(
    dnr.rule.condition.resourceTypes.includes('main_frame'),
    'a $removeparam that skips main_frame can never clean the address bar',
  );
});

test('an explicit resource type still wins over the $all default', () => {
  const { dnr } = convert('||ads.example^$script');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['script']);
});

// --- exceptions may never become a global unblock ----------------------------
// This class has been patched seven times (PRs #17→#28) by adding literal regex shapes to a
// list. These cases are the shapes that guard missed; they are caught structurally now
// (regexFilterHasLiteralScope), so a novel encoding fails without a new literal being added.

test('match-all regex exceptions never emit allowAllRequests', () => {
  const lines = [
    '@@/^(.*)$/$document',
    '@@/(?:.*)/$document',
    '@@/^[^ ]+/$document',
    String.raw`@@/^https?:\/\/\w/$document`,
    '@@/.*/$document',
    String.raw`@@/^https?:\/\/[^\/]+/$document`,
  ];
  for (const line of lines) {
    const { dnr } = convert(line);
    assert.equal(dnr.skip, 'too-broad-allow-all', line);
  }
});

test('match-all regex plain allows are dropped too', () => {
  for (const line of ['@@/^[^ ]+/', '@@/(?:.*)/', '@@/^(.*)$/']) {
    const { dnr } = convert(line);
    assert.equal(dnr.skip, 'too-broad-allow', line);
  }
});

test('a regex exception with a real literal host still emits', () => {
  const { dnr } = convert(String.raw`@@/^https?:\/\/([^\/]+\.)?good\.example\//$document`);
  assert.equal(dnr.rule.action.type, 'allowAllRequests');
});

test('regexFilterHasLiteralScope separates scoped regexes from match-all ones', () => {
  for (const p of ['^(.*)$', '(?:.*)', '^[^ ]+', String.raw`^https?:\/\/\w`, '.*', '[\s\S]+']) {
    assert.equal(regexFilterHasLiteralScope(p), false, p);
  }
  for (const p of [String.raw`doubleclick\.net\/pagead`, String.raw`^https?:\/\/good\.example\/`]) {
    assert.equal(regexFilterHasLiteralScope(p), true, p);
  }
});

test('suffix-only domain scope is dropped, not silently widened', () => {
  // Stripping `com` used to delete initiatorDomains entirely, turning a domain-scoped
  // exception into a global allow for every script on the web.
  assert.equal(convert('@@$script,domain=com').dnr.skip, 'too-broad-allow');
  assert.equal(convert('@@$document,domain=com').dnr.skip, 'too-broad-allow-all');
  assert.equal(convert('@@$xhr,to=com|net').dnr.skip, 'too-broad-allow');
});

test('an exception keeps emitting when some scope survives the strip', () => {
  // `to=` is suffix-only here, but `from=` names real hosts — the rule is still scoped.
  // The suffix-only `to=` list stays as written: deleting it would allow these requests to
  // every host, wider than the filter (review 2026-09-24 B6).
  const { dnr } = convert('@@*$xhr,script,3p,from=real.example|other.example,to=shop|autos');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.deepEqual(dnr.rule.condition.initiatorDomains, ['real.example', 'other.example']);
  assert.deepEqual(dnr.rule.condition.requestDomains, ['shop', 'autos']);
});

test('a two-label domain under a non-ccTLD is not a public suffix', () => {
  // `go` is a registry label under ccTLDs (go.jp), but go.com is an ordinary site. Treating
  // it as a suffix deleted the scope of every exception written against it.
  assert.equal(isPublicSuffixDomain('go.com'), false);
  assert.equal(isPublicSuffixDomain('ne.com'), false);
  assert.equal(isPublicSuffixDomain('co.uk'), true);
  assert.equal(isPublicSuffixDomain('com.au'), true);
  assert.equal(isPublicSuffixDomain('go.jp'), true);
  assert.equal(isPublicSuffixDomain('com'), true);

  const { dnr } = convert('@@||adm.example^*/Renderer.$object,domain=go.com');
  assert.deepEqual(dnr.rule.condition.initiatorDomains, ['go.com']);
});

test('type-only allows for narrow resource types still emit', () => {
  const { dnr } = convert('@@$ping');
  assert.equal(dnr.rule.action.type, 'allow');
  assert.deepEqual(dnr.rule.condition.resourceTypes, ['ping']);
});

test('the seed serves the GPT stub at both of the URLs Google publishes it at', () => {
  // Google moved GPT to securepubads.g.doubleclick.net years ago. The seed redirected only the old
  // googletagservices.com URL, so the new one met the plain `||doubleclick.net^` block, and a page
  // that waits on googletag (googletag.cmd, apiReady) never got the stub it feature-detects.
  const seed = readFileSync(join(FILTERS, 'quell-seed.txt'), 'utf8').split('\n');
  const redirects = seed
    .map((l) => convert(l.trim()).dnr?.rule)
    .filter((r) => r?.action.type === 'redirect')
    .map((r) => `${r.condition.urlFilter} -> ${r.action.redirect.extensionPath}`);
  for (const host of ['googletagservices.com', 'securepubads.g.doubleclick.net']) {
    assert.ok(
      redirects.some((r) => r.includes(`${host}/tag/js/gpt.js`) && r.endsWith('/redirects/gpt.js')),
      `${host}: ${JSON.stringify(redirects)}`,
    );
  }
});
