// Strict mode for shady pages and the self-learning ad-domain blocklist: the deciding half
// (pure, unit-tested in test/shady.test.mjs). The worker feeds it what the behaviour guards
// caught (guard:hit) and turns its answers into dynamic DNR rules.
//
// Everything here starts from page-influenced evidence. A page decides which hosts its pop-ups
// open and which frames it embeds, so an offender host is something to weigh, never an
// instruction: strict mode only ever narrows the page that misbehaved, and a domain is learned
// only from a frame the browser itself saw (overlay), or after the same offender turned up on
// several unrelated sites (pop-ups and click traps). Both stay on this device.

import type { Settings, StrictSiteEntry } from './types.js';
import { GUARD_KINDS, type GuardHitCounts } from './page-guard.js';
import {
  hostMatchesDomain,
  isIPv4Host,
  isMultiTenantPublicSuffix,
  isPublicSuffixHost,
  isValidMatchPatternHost,
  normalizeHostname,
  registrableDomainGuess,
} from './hostname.js';
import { isSiteAllowlisted, siteRuleCovers, siteRuleScope } from './site-rules.js';
import { resolveSiteFix, fixDisablesScriptlets } from './site-fix.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Thresholds
// ---------------------------------------------------------------------------

/** One page (one top document) tripping this many different guards is shady... */
export const STRICT_TRIGGER_KINDS = 2;
/** ...and so is one tripping guards this often, whatever the kind. */
export const STRICT_TRIGGER_TOTAL = 3;
/** An automatic strict site lapses this long after it last misbehaved. */
export const STRICT_TTL_MS = 30 * DAY_MS;
/** "Turn off for this site" keeps strict mode from coming back for this long. */
export const STRICT_OFF_TTL_MS = 30 * DAY_MS;
/** A re-trigger refreshes the stamp at most this often (one storage write a day, not a hit). */
export const STRICT_REFRESH_MS = DAY_MS;
export const STRICT_MAX_SITES = 100;

export const LEARN_MAX_DOMAINS = 300;
export const LEARN_TTL_MS = 30 * DAY_MS;
/** A pop-up or click-trap offender is learned once seen on this many different top sites. */
export const LEARN_EVIDENCE_SITES = 3;
export const LEARN_EVIDENCE_MAX = 500;
export const LEARN_EVIDENCE_TTL_MS = 30 * DAY_MS;

// ---------------------------------------------------------------------------
// DNR shape
// ---------------------------------------------------------------------------

/**
 * Above a plain list block (1000) so the intent is unambiguous, below redirects (1500+) so a
 * list's neutered stub still wins over nothing, and below list exceptions (2000), `$important`
 * and the user allowlist (1_000_000): a curated `@@` that keeps a site working stays in charge.
 */
export const STRICT_PRIORITY = 1100;
/** A learned domain is an ordinary block: every list exception and the allowlist beat it. */
export const LEARNED_PRIORITY = 1000;
export const STRICT_RESOURCE_TYPES = ['sub_frame', 'script'] as const;
/** Never main_frame: a learned domain can still be visited on purpose. */
export const LEARNED_RESOURCE_TYPES = ['sub_frame', 'script', 'image', 'xmlhttprequest', 'media'] as const;
/** Learned domains per rule; requestDomains takes a list, so 300 domains cost 3 rules. */
export const LEARNED_PER_RULE = 100;

/**
 * Dynamic rules this extension allows itself in total. Chrome 120 (our minimum) shares 5,000
 * dynamic + session rules; Chrome 121+ allows 30,000 "safe" ones (block/allow). Plan for the
 * smaller figure: the allowlist keeps its rules first, then strict sites, then learned domains.
 */
export const DYNAMIC_RULE_BUDGET = 5000;

/**
 * Third parties strict mode still lets through, as excludedRequestDomains (each covers its
 * subdomains). Each is something pages need to work and shady pages do not use to push ads:
 *  - public library CDNs pages load their framework from (cdnjs, jsDelivr, unpkg, Google's
 *    hosted libraries, jQuery's CDN) and Google Fonts;
 *  - captcha and bot checks (reCAPTCHA from www.google.com, gstatic.com and recaptcha.net;
 *    hCaptcha; Cloudflare Turnstile), without which a login or comment form cannot submit;
 *  - sign-in and payment widgets (Sign in with Google, Stripe, PayPal);
 *  - video players sites embed (YouTube, Vimeo).
 * Kept short on purpose: every entry is a host a shady page could also lean on.
 */
export const STRICT_ALLOW_HOSTS: readonly string[] = [
  'cdnjs.cloudflare.com',
  'cdn.jsdelivr.net',
  'unpkg.com',
  'ajax.googleapis.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'code.jquery.com',
  'www.google.com',
  'gstatic.com',
  'recaptcha.net',
  'hcaptcha.com',
  'challenges.cloudflare.com',
  'accounts.google.com',
  'js.stripe.com',
  'stripe.network',
  'paypal.com',
  'paypalobjects.com',
  'youtube.com',
  'youtube-nocookie.com',
  'ytimg.com',
  'player.vimeo.com',
  'vimeocdn.com',
];

/**
 * Registrable domains never learned, whatever a guard saw: platforms whose hosts serve logins,
 * embeds, CDNs and user content everywhere, so one block would break a large part of the web.
 */
const NEVER_LEARN_DOMAINS: ReadonlySet<string> = new Set([
  'x.com',
  'twitter.com',
  't.co',
  'twimg.com',
  'reddit.com',
  'redd.it',
  'redditmedia.com',
  'redditstatic.com',
  'wikipedia.org',
  'wikimedia.org',
  'github.com',
  'githubusercontent.com',
  'githubassets.com',
  'cloudflare.com',
  'cloudflare.net',
  'cloudflareinsights.com',
  'gstatic.com',
  'googleapis.com',
  'googleusercontent.com',
  'ggpht.com',
  'ytimg.com',
  'fbcdn.net',
  'instagram.com',
  'whatsapp.com',
  'linkedin.com',
  'licdn.com',
  'msn.com',
  'live.com',
  'office.com',
  'windows.net',
  'azureedge.net',
  'cloudfront.net',
  'amazonaws.com',
  'akamaihd.net',
  'akamaized.net',
  'akamai.net',
  'edgekey.net',
  'fastly.net',
  'jsdelivr.net',
  'unpkg.com',
  'jquery.com',
  'stripe.com',
  'stripe.network',
  'paypal.com',
  'paypalobjects.com',
  'hcaptcha.com',
  'recaptcha.net',
  'vimeo.com',
  'vimeocdn.com',
  'twitch.tv',
  'discord.com',
  'icloud.com',
  'mozilla.org',
  'duckduckgo.com',
  'netflix.com',
  'spotify.com',
  'tiktok.com',
  'pinterest.com',
  'tumblr.com',
  'wordpress.com',
  'wp.com',
  'shopify.com',
  'qq.com',
  'yandex.ru',
  'baidu.com',
  'ampproject.org',
]);

/** First labels of brands with a registrable domain per country (google.co.uk, amazon.de). */
const NEVER_LEARN_LABELS: ReadonlySet<string> = new Set([
  'google',
  'youtube',
  'facebook',
  'amazon',
  'apple',
  'microsoft',
  'bing',
  'yahoo',
  'wikipedia',
  'yandex',
  'ebay',
]);

// ---------------------------------------------------------------------------
// Strict mode
// ---------------------------------------------------------------------------

/** Did one page do enough to be called shady? */
export function shouldTriggerStrict(counts: GuardHitCounts): boolean {
  let kinds = 0;
  let total = 0;
  for (const k of GUARD_KINDS) {
    const n = counts[k] ?? 0;
    if (n > 0) kinds++;
    total += n;
  }
  return kinds >= STRICT_TRIGGER_KINDS || total >= STRICT_TRIGGER_TOTAL;
}

/**
 * The key strict mode is stored under for a page on `host`: its registrable domain, so the
 * rule covers the whole site. '' where a site-wide rule is not safe to write: an IP, a
 * single-label or public-suffix-looking host, a Web Store page.
 */
export function strictSiteKey(host: string | null | undefined): string {
  if (!host) return '';
  const h = normalizeHostname(host);
  if (!siteRuleScope(h) || isIPv4Host(h) || h === 'localhost') return '';
  const site = registrableDomainGuess(h);
  if (!site || !site.includes('.') || isIPv4Host(site)) return '';
  return siteRuleScope(site) === 'domain' ? site : '';
}

/** The strict-site entry covering `host`, if one is stored (whether or not it is active). */
export function strictEntryFor(
  host: string | null | undefined,
  sites: Record<string, StrictSiteEntry> | undefined,
): { site: string; entry: StrictSiteEntry } | null {
  if (!host || !sites) return null;
  let best: { site: string; entry: StrictSiteEntry } | null = null;
  for (const [site, entry] of Object.entries(sites)) {
    if (!hostMatchesDomain(host, site)) continue;
    if (!best || site.length > best.site.length) best = { site, entry };
  }
  return best;
}

/** A stored entry still counts: manual ones until removed, automatic ones until they lapse. */
export function strictEntryLive(entry: StrictSiteEntry | undefined, now: number, autoOn: boolean): boolean {
  if (!entry || typeof entry.at !== 'number') return false;
  if (entry.manual) return true;
  return autoOn && now - entry.at < STRICT_TTL_MS;
}

/** The user switched strict mode off here within STRICT_OFF_TTL_MS. */
export function strictOffHere(
  host: string,
  off: Record<string, number> | undefined,
  now: number,
): boolean {
  for (const [site, at] of Object.entries(off ?? {})) {
    if (typeof at === 'number' && now - at < STRICT_OFF_TTL_MS && hostMatchesDomain(host, site)) return true;
  }
  return false;
}

/**
 * Why strict mode does not act on `host` even with an entry: blocking is off there, or the
 * page's script patches are (strict mode belongs to that rung: it takes scripts away).
 */
export function strictSuppressed(host: string, s: Settings): 'paused' | 'allowlisted' | 'fix' | null {
  if (s.paused) return 'paused';
  if (isSiteAllowlisted(host, s.allowlist)) return 'allowlisted';
  if (fixDisablesScriptlets(resolveSiteFix(host, s.siteFixes))) return 'fix';
  return null;
}

/**
 * May a page on `host` be switched to strict mode automatically? Never on a site the user has
 * already worked on (allowlisted, any repair step, strict mode turned off), never while paused
 * or with the setting off.
 */
export function canAutoStrict(host: string, s: Settings, now: number): boolean {
  if (s.strictShadyPages === false || s.paused) return false;
  const site = strictSiteKey(host);
  if (!site) return false;
  if (isSiteAllowlisted(host, s.allowlist) || isSiteAllowlisted(site, s.allowlist)) return false;
  if (resolveSiteFix(host, s.siteFixes) || resolveSiteFix(site, s.siteFixes)) return false;
  return !strictOffHere(site, s.strictOff, now);
}

/** Strict state for the page on `host`, as the popup shows it. */
export function strictStateFor(
  host: string | null | undefined,
  s: Settings,
  now: number,
): { site: string | null; active: boolean; manual: boolean; suppressed: 'paused' | 'allowlisted' | 'fix' | null } {
  const site = strictSiteKey(host);
  if (!host || !site) return { site: null, active: false, manual: false, suppressed: null };
  const found = strictEntryFor(host, s.strictSites);
  const live = !!found && strictEntryLive(found.entry, now, s.strictShadyPages !== false);
  const suppressed = live ? strictSuppressed(normalizeHostname(host), s) : null;
  return {
    site: found && live ? found.site : site,
    active: live && !suppressed,
    manual: !!found?.entry.manual && live,
    suppressed,
  };
}

/**
 * `sites` with `site` added (or its stamp refreshed), and expired automatic entries dropped.
 * Over STRICT_MAX_SITES the oldest automatic entry goes first, then the oldest manual one.
 */
export function withStrictSite(
  sites: Record<string, StrictSiteEntry> | undefined,
  site: string,
  now: number,
  manual: boolean,
): Record<string, StrictSiteEntry> {
  const out: Record<string, StrictSiteEntry> = {};
  for (const [k, v] of Object.entries(sites ?? {})) {
    if (v && typeof v.at === 'number' && (v.manual || now - v.at < STRICT_TTL_MS)) out[k] = { ...v };
  }
  const before = out[site];
  out[site] = { at: now, ...(manual || before?.manual ? { manual: true } : {}) };
  const keys = Object.keys(out);
  if (keys.length > STRICT_MAX_SITES) {
    const order = keys
      .filter((k) => k !== site)
      .sort((a, b) => Number(!!out[a].manual) - Number(!!out[b].manual) || out[a].at - out[b].at);
    for (const k of order.slice(0, keys.length - STRICT_MAX_SITES)) delete out[k];
  }
  return out;
}

/** `off` with expired entries dropped (bounded like the site list). */
export function prunedStrictOff(off: Record<string, number> | undefined, now: number): Record<string, number> {
  const live = Object.entries(off ?? {})
    .filter(([, at]) => typeof at === 'number' && now - at < STRICT_OFF_TTL_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, STRICT_MAX_SITES * 2);
  return Object.fromEntries(live);
}

type Rule = chrome.declarativeNetRequest.Rule;
type ResourceType = chrome.declarativeNetRequest.ResourceType;

/** Strict sites that get a rule now, most recently triggered first. */
export function activeStrictSites(s: Settings, now: number): string[] {
  if (s.paused) return [];
  const autoOn = s.strictShadyPages !== false;
  return Object.entries(s.strictSites ?? {})
    .filter(([site, e]) => strictEntryLive(e, now, autoOn) && !!strictSiteKey(site))
    .sort((a, b) => b[1].at - a[1].at)
    .map(([site]) => site);
}

/**
 * One rule per active strict site: third-party frames and scripts the site's pages ask for are
 * blocked, except the allow set. Hosts under the site that the user switched off or put on the
 * "script patches off" step are carved out (excludedInitiatorDomains); a site covered by such
 * an entry as a whole gets no rule.
 */
export function strictRules(s: Settings, now: number, startId: number, max = STRICT_MAX_SITES): Rule[] {
  const offEntries = [
    ...s.allowlist,
    ...Object.entries(s.siteFixes ?? {})
      .filter(([, level]) => fixDisablesScriptlets(level))
      .map(([h]) => h),
  ];
  const rules: Rule[] = [];
  for (const site of activeStrictSites(s, now)) {
    if (rules.length >= max) break;
    if (offEntries.some((e) => siteRuleCovers(e, site))) continue;
    const carve = [
      ...new Set(
        offEntries
          .filter((e) => siteRuleScope(e) && hostMatchesDomain(e, site))
          .map((e) => normalizeHostname(e)),
      ),
    ].filter((h) => isValidMatchPatternHost(h));
    rules.push({
      id: startId + rules.length,
      priority: STRICT_PRIORITY,
      action: { type: 'block' as chrome.declarativeNetRequest.RuleActionType },
      condition: {
        initiatorDomains: [site],
        ...(carve.length ? { excludedInitiatorDomains: carve } : {}),
        domainType: 'thirdParty' as chrome.declarativeNetRequest.DomainType,
        excludedRequestDomains: [site, ...STRICT_ALLOW_HOSTS],
        resourceTypes: [...STRICT_RESOURCE_TYPES] as ResourceType[],
      },
    });
  }
  return rules;
}

// ---------------------------------------------------------------------------
// Learned ad domains
// ---------------------------------------------------------------------------

export interface LearnedDomain {
  first: number;
  last: number;
  count: number;
  /** What taught it: an ad frame the overlay guard caught, or pop-ups across sites. */
  via: 'overlay' | 'popup';
}

export interface LearnEvidence {
  /** Short hashes of the top sites the offender was seen on, never the sites themselves. */
  sites: string[];
  last: number;
}

export interface LearnStore {
  domains: Record<string, LearnedDomain>;
  evidence: Record<string, LearnEvidence>;
  /** Domains the user removed, with when: not learned again for LEARN_TTL_MS. */
  ignored: Record<string, number>;
}

export function emptyLearnStore(): LearnStore {
  return { domains: {}, evidence: {}, ignored: {} };
}

/** A stored blob as it came back from storage, cleaned; anything malformed is dropped. */
export function parseLearnStore(raw: unknown): LearnStore {
  const out = emptyLearnStore();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { domains?: unknown; evidence?: unknown; ignored?: unknown };
  if (r.domains && typeof r.domains === 'object') {
    for (const [d, v] of Object.entries(r.domains as Record<string, unknown>)) {
      const e = v as Partial<LearnedDomain> | null;
      if (!e || typeof e.first !== 'number' || typeof e.last !== 'number' || !learnableShape(d)) continue;
      out.domains[d] = {
        first: e.first,
        last: e.last,
        count: typeof e.count === 'number' ? e.count : 1,
        via: e.via === 'popup' ? 'popup' : 'overlay',
      };
    }
  }
  if (r.evidence && typeof r.evidence === 'object') {
    for (const [d, v] of Object.entries(r.evidence as Record<string, unknown>)) {
      const e = v as Partial<LearnEvidence> | null;
      if (!e || !Array.isArray(e.sites) || typeof e.last !== 'number' || !learnableShape(d)) continue;
      out.evidence[d] = { sites: e.sites.filter((x): x is string => typeof x === 'string').slice(0, 8), last: e.last };
    }
  }
  if (r.ignored && typeof r.ignored === 'object') {
    for (const [d, at] of Object.entries(r.ignored as Record<string, unknown>)) {
      if (typeof at === 'number' && learnableShape(d)) out.ignored[d] = at;
    }
  }
  return out;
}

/** 32-bit FNV-1a, hex: enough to count distinct sites without keeping their names. */
export function siteHash(site: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < site.length; i++) {
    h ^= site.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** A registrable domain that can be learned at all (before any policy). */
function learnableShape(domain: string): boolean {
  if (!domain || !domain.includes('.') || domain === 'localhost') return false;
  if (!isValidMatchPatternHost(domain) || isIPv4Host(domain)) return false;
  if (isPublicSuffixHost(domain) || isMultiTenantPublicSuffix(domain)) return false;
  return true;
}

export interface LearnContext {
  /** The top page the evidence came from. */
  topHost: string;
  allowlist: string[];
  /** Registrable domains of pages the user had open as a tab this session. */
  topSites: ReadonlySet<string>;
}

/** The registrable domain to learn for `offenderHost`, or why not ('' = no reason given). */
export function learnCandidate(offenderHost: string, ctx: LearnContext): { domain: string } | { refused: string } {
  const host = normalizeHostname(offenderHost || '');
  if (!host || !isValidMatchPatternHost(host) || isIPv4Host(host) || host === 'localhost') {
    return { refused: 'not a host' };
  }
  const domain = registrableDomainGuess(host);
  if (!learnableShape(domain)) return { refused: 'public suffix' };
  if (domain === registrableDomainGuess(normalizeHostname(ctx.topHost || ''))) return { refused: 'first party' };
  if (NEVER_LEARN_DOMAINS.has(domain) || NEVER_LEARN_LABELS.has(domain.split('.')[0])) {
    return { refused: 'never learned' };
  }
  if (STRICT_ALLOW_HOSTS.some((a) => hostMatchesDomain(a, domain) || hostMatchesDomain(domain, a))) {
    return { refused: 'never learned' };
  }
  if (ctx.topSites.has(domain)) return { refused: 'visited' };
  if (isSiteAllowlisted(domain, ctx.allowlist) || ctx.allowlist.some((e) => hostMatchesDomain(e, domain))) {
    return { refused: 'allowlisted' };
  }
  return { domain };
}

/** `store` with expired entries dropped and both maps within their caps. */
export function prunedLearnStore(store: LearnStore, now: number): LearnStore {
  const domains = Object.entries(store.domains)
    .filter(([, d]) => now - d.last < LEARN_TTL_MS)
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, LEARN_MAX_DOMAINS);
  const evidence = Object.entries(store.evidence)
    .filter(([d, e]) => now - e.last < LEARN_EVIDENCE_TTL_MS && !(d in store.domains))
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, LEARN_EVIDENCE_MAX);
  const ignored = Object.entries(store.ignored ?? {})
    .filter(([, at]) => now - at < LEARN_TTL_MS)
    .sort((a, b) => b[1] - a[1])
    .slice(0, LEARN_MAX_DOMAINS);
  return {
    domains: Object.fromEntries(domains),
    evidence: Object.fromEntries(evidence),
    ignored: Object.fromEntries(ignored),
  };
}

/** The user removed `domain` (or every domain, `null`). One removal is remembered a while. */
export function withoutLearned(store: LearnStore, domain: string | null, now: number): LearnStore {
  if (domain === null) return { domains: {}, evidence: {}, ignored: { ...store.ignored } };
  const domains = { ...store.domains };
  const evidence = { ...store.evidence };
  delete domains[domain];
  delete evidence[domain];
  return prunedLearnStore({ domains, evidence, ignored: { ...store.ignored, [domain]: now } }, now);
}

/** The user removed `domain` within LEARN_TTL_MS. */
export function learnIgnored(store: LearnStore, domain: string, now: number): boolean {
  const at = store.ignored?.[domain];
  return typeof at === 'number' && now - at < LEARN_TTL_MS;
}

/** `store` with `domain` learned (or refreshed: a re-hit restarts its 30 days). */
export function withLearnedDomain(
  store: LearnStore,
  domain: string,
  via: LearnedDomain['via'],
  now: number,
): LearnStore {
  const prev = store.domains[domain];
  const domains = {
    ...store.domains,
    [domain]: prev
      ? { ...prev, last: now, count: Math.min(prev.count + 1, 1e6) }
      : { first: now, last: now, count: 1, via },
  };
  const evidence = { ...store.evidence };
  delete evidence[domain];
  return prunedLearnStore({ domains, evidence, ignored: store.ignored }, now);
}

/**
 * Record that `domain` opened a pop-up or laid a click trap on `topSite`. Returns the new store
 * and whether the domain has now been seen on enough different sites to be learned.
 */
export function withPopupEvidence(
  store: LearnStore,
  domain: string,
  topSite: string,
  now: number,
): { store: LearnStore; learn: boolean } {
  if (store.domains[domain]) {
    return { store: withLearnedDomain(store, domain, store.domains[domain].via, now), learn: false };
  }
  const prev = store.evidence[domain];
  const fresh = prev && now - prev.last < LEARN_EVIDENCE_TTL_MS ? prev.sites : [];
  const sites = [...new Set([...fresh, siteHash(topSite)])].slice(-LEARN_EVIDENCE_SITES * 2);
  const next = prunedLearnStore(
    { ...store, evidence: { ...store.evidence, [domain]: { sites, last: now } } },
    now,
  );
  return { store: next, learn: sites.length >= LEARN_EVIDENCE_SITES };
}

/** Learned domains that get a rule now, most recently seen first. */
export function activeLearnedDomains(store: LearnStore, now: number): string[] {
  return Object.entries(store.domains)
    .filter(([d, e]) => now - e.last < LEARN_TTL_MS && learnableShape(d))
    .sort((a, b) => b[1].last - a[1].last)
    .slice(0, LEARN_MAX_DOMAINS)
    .map(([d]) => d);
}

/** Block rules for learned domains, LEARNED_PER_RULE to a rule; third-party requests only. */
export function learnedRules(domains: string[], startId: number): Rule[] {
  const rules: Rule[] = [];
  for (let i = 0; i < domains.length; i += LEARNED_PER_RULE) {
    rules.push({
      id: startId + rules.length,
      priority: LEARNED_PRIORITY,
      action: { type: 'block' as chrome.declarativeNetRequest.RuleActionType },
      condition: {
        requestDomains: domains.slice(i, i + LEARNED_PER_RULE),
        domainType: 'thirdParty' as chrome.declarativeNetRequest.DomainType,
        resourceTypes: [...LEARNED_RESOURCE_TYPES] as ResourceType[],
      },
    });
  }
  return rules;
}

/**
 * How many strict sites and learned domains fit next to `allowlistRules` within
 * DYNAMIC_RULE_BUDGET. The allowlist is the user's own switch and is never cut; strict sites
 * come next (each is one rule), learned domains last.
 */
export function dynamicBudget(
  allowlistRules: number,
  strictWanted: number,
  learnedWanted: number,
): { strict: number; learned: number } {
  let room = Math.max(0, DYNAMIC_RULE_BUDGET - allowlistRules);
  const strict = Math.min(strictWanted, room);
  room -= strict;
  const learnedRuleCount = Math.min(Math.ceil(learnedWanted / LEARNED_PER_RULE), room);
  return { strict, learned: Math.min(learnedWanted, learnedRuleCount * LEARNED_PER_RULE) };
}
