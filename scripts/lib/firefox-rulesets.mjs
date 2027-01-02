// Firefox MV3 declarativeNetRequest ruleset optimizer.
//
// Why this exists:
//   1. Firefox enforces GUARANTEED_MINIMUM_STATIC_RULES (30,000) as a hard per-extension cap
//      across all enabled static rulesets (no Chromium 330k global pool). Unmerged, StampStack's
//      7 default lists total ~132k rules, causing Firefox to drop EasyList and EasyPrivacy.
//   2. AMO's addons-linter rejects any single JSON file larger than 4 MiB (FILE_TOO_LARGE).
//
// Two-pass exact coalescing packs pure-domain rules (`||host^` and bare `requestDomains`) into
// `requestDomains` arrays and merges rules that only differ in `initiatorDomains`. The 7 default
// lists compress from ~132k rules to ~26k DNR rules with 100% blocking parity and every file well
// under 4 MiB. Oversized optional lists (phishing-filter) preserve all coalesced domain rules
// first, then retain path-specific rules up to the configured per-list cap and JSON byte ceiling.

import { isValidDnrDomain } from './to-dnr.mjs';

export const FIREFOX_DNR = Object.freeze({
  MAX_NUMBER_OF_STATIC_RULESETS: 100,
  MAX_NUMBER_OF_ENABLED_STATIC_RULESETS: 20,
  GUARANTEED_MINIMUM_STATIC_RULES: 30_000,
  MAX_NUMBER_OF_DYNAMIC_RULES: 5_000,
  MAX_NUMBER_OF_REGEX_RULES: 1_000,
  // AMO addons-linter hard limit is 4 MiB (4,194,304 B); keep comfortable margin.
  MAX_JSON_BYTES: 3_500_000,
  // Default cap on single-path rules retained in oversized optional lists (phishing-filter,
  // easylist-china) so enabling optional lists — including fresh zh-* locale installs that
  // auto-enable easylist-china alongside all 7 default lists (26,210 rules) — still fits inside
  // Firefox's 30,000 static-rule ceiling.
  OPTIONAL_LIST_MAX_RULES: Object.freeze({
    'phishing-filter': 1_550,
    'easylist-china': 3_700,
  }),
});

const PURE_DOMAIN_FILTER_RE = /^\|\|([a-z0-9.-]+)\^$/i;
const DEFAULT_CHUNK_SIZE = 1000;

/** Stable JSON serialization with sorted object keys so equivalent conditions hash identically. */
function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function extractPureDomains(condition) {
  if (
    condition.regexFilter ||
    condition.excludedRequestDomains ||
    condition.isUrlFilterCaseSensitive
  ) {
    return null;
  }
  if (condition.urlFilter && !condition.requestDomains) {
    const match = PURE_DOMAIN_FILTER_RE.exec(condition.urlFilter);
    if (!match) return null;
    const host = match[1].toLowerCase();
    // Single-label hosts or IPv6 literals stay as urlFilter rules.
    if (!host.includes('.') || host.startsWith('[') || !isValidDnrDomain(host)) return null;
    return [host];
  }
  if (!condition.urlFilter && Array.isArray(condition.requestDomains) && condition.requestDomains.length > 0) {
    return condition.requestDomains.map((d) => String(d).toLowerCase());
  }
  return null;
}

/**
 * Coalesce a single DNR ruleset for Firefox MV3.
 *
 * Returns `{ rules, sourceRuleCount, coalescedRuleCount, trimmedRules, bytes }`.
 * All returned rules receive fresh sequential IDs starting at 1.
 */
export function optimizeRulesetForFirefox(rules, options = {}) {
  const chunkSize = options.chunkSize ?? DEFAULT_CHUNK_SIZE;
  const maxBytes = options.maxBytes ?? FIREFOX_DNR.MAX_JSON_BYTES;
  const maxRules =
    options.maxRules ??
    (options.listId ? FIREFOX_DNR.OPTIONAL_LIST_MAX_RULES[options.listId] ?? Infinity : Infinity);

  const sourceRuleCount = rules.length;

  // Pass 1: coalesce pure domain blocks/allows/redirects/allowAllRequests into requestDomains.
  const domGroups = new Map();
  const rest1 = [];
  for (const rule of rules) {
    const hosts = extractPureDomains(rule.condition);
    if (hosts) {
      const { urlFilter: _u, requestDomains: _r, ...restCond } = rule.condition;
      const key = canonicalJson({ p: rule.priority, a: rule.action, c: restCond });
      let group = domGroups.get(key);
      if (!group) {
        group = { priority: rule.priority, action: rule.action, cond: restCond, domains: new Set() };
        domGroups.set(key, group);
      }
      for (const h of hosts) group.domains.add(h);
    } else {
      rest1.push(rule);
    }
  }

  // Coalesced multi-domain rules come first so any optional-list cap retains full domain coverage
  // before single-path rules.
  const coalescedDomRules = [];
  for (const group of domGroups.values()) {
    const sorted = [...group.domains].sort();
    for (let i = 0; i < sorted.length; i += chunkSize) {
      coalescedDomRules.push({
        id: 0,
        priority: group.priority,
        action: group.action,
        condition: { ...group.cond, requestDomains: sorted.slice(i, i + chunkSize) },
      });
    }
  }

  // Pass 2: coalesce rules with identical action + condition differing only in initiatorDomains.
  const initGroups = new Map();
  const rest2Dom = [];
  const rest2Other = [];
  const collectPass2 = (list, bucket) => {
    for (const rule of list) {
      const c = rule.condition;
      if (Array.isArray(c.initiatorDomains) && c.initiatorDomains.length > 0 && !c.excludedInitiatorDomains) {
        const { initiatorDomains: _i, ...restCond } = c;
        const key = canonicalJson({ p: rule.priority, a: rule.action, c: restCond });
        let group = initGroups.get(key);
        if (!group) {
          group = { priority: rule.priority, action: rule.action, cond: restCond, inits: new Set() };
          initGroups.set(key, group);
        }
        for (const d of c.initiatorDomains) group.inits.add(String(d).toLowerCase());
      } else {
        bucket.push(rule);
      }
    }
  };
  collectPass2(coalescedDomRules, rest2Dom);
  collectPass2(rest1, rest2Other);

  const coalescedInitRules = [];
  for (const group of initGroups.values()) {
    const sorted = [...group.inits].sort();
    for (let i = 0; i < sorted.length; i += chunkSize) {
      coalescedInitRules.push({
        id: 0,
        priority: group.priority,
        action: group.action,
        condition: { ...group.cond, initiatorDomains: sorted.slice(i, i + chunkSize) },
      });
    }
  }

  // Keep domain-coalesced rules first, then initiator-coalesced rules, then remaining rules.
  let merged = [...rest2Dom, ...coalescedInitRules, ...rest2Other];
  const coalescedRuleCount = merged.length;

  // Enforce optional-list rule ceiling if configured.
  let trimmedRules = 0;
  if (Number.isFinite(maxRules) && merged.length > maxRules) {
    trimmedRules += merged.length - maxRules;
    merged = merged.slice(0, maxRules);
  }

  // Assign fresh sequential IDs 1..N.
  let out = merged.map((r, i) => ({ ...r, id: i + 1 }));
  let json = JSON.stringify(out);
  let bytes = Buffer.byteLength(json, 'utf8');

  // Enforce AMO addons-linter per-file JSON byte ceiling by trimming trailing single-path rules.
  if (bytes > maxBytes && out.length > 0) {
    let lo = 0;
    let hi = out.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      const candidateBytes = Buffer.byteLength(JSON.stringify(out.slice(0, mid)), 'utf8');
      if (candidateBytes <= maxBytes) lo = mid;
      else hi = mid - 1;
    }
    trimmedRules += out.length - lo;
    out = out.slice(0, lo);
    json = JSON.stringify(out);
    bytes = Buffer.byteLength(json, 'utf8');
  }

  return {
    rules: out,
    json,
    bytes,
    sourceRuleCount,
    coalescedRuleCount,
    trimmedRules,
  };
}
