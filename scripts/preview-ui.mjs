// Render the popup (or Options) as a plain page, with chrome.* stubbed, so the UI can be
// eyeballed without loading the extension in Chrome.
//
// This exists because a real bug survived three releases without being noticed: four controls
// carried the `hidden` attribute but were still visible, because `hidden` is only a UA-stylesheet
// `display: none` and any class-level `display` rule beats it. An unpaid user was shown the
// dark-mode toggles and the "Dev unlock" button. No unit test could see that — only rendering
// could. Keeping the harness in the repo means the next such bug is one command away.
//
// Usage:
//   npm run preview                       popup, unpaid, ordinary site
//   npm run preview -- --state=paid       popup with dark mode unlocked
//   npm run preview -- --page=options
//   npm run preview -- --list             show the available states

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, '.preview');

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

/**
 * Popup states worth looking at. Each one is a real branch in the render path, and several of
 * them are only reachable in a store build or after a purchase — i.e. exactly the states that
 * are otherwise never seen during development.
 */
const STATES = {
  unpaid: {
    label: 'ordinary site, dark mode not purchased (the default a new user sees)',
    popup: { hostname: 'news.example', paused: false, allowlisted: false, siteFix: null },
    dark: { paid: false, enabled: false, apply: false, restricted: false, previewAvailable: true },
  },
  previewing: {
    label: 'unpaid, the ten-minute dark mode preview running on this site',
    popup: { hostname: 'news.example', paused: false, allowlisted: false, siteFix: null },
    dark: {
      paid: false,
      enabled: false,
      apply: false,
      restricted: false,
      previewAvailable: false,
      preview: { host: 'news.example', until: Date.now() + 7 * 60_000 },
    },
  },
  paid: {
    label: 'dark mode unlocked and on for this site',
    popup: { hostname: 'news.example', paused: false, allowlisted: false, siteFix: null },
    dark: { paid: true, enabled: true, apply: true, restricted: false, override: 'on' },
  },
  thanks: {
    label: 'first popup after the purchase: the one-time thank-you note',
    popup: { hostname: 'news.example', paused: false, allowlisted: false, siteFix: null },
    dark: { paid: true, enabled: true, apply: true, restricted: false, thanks: true },
  },
  allowlisted: {
    label: 'blocking turned off for this site',
    popup: { hostname: 'news.example', paused: false, allowlisted: true, siteFix: null },
    dark: { paid: true, enabled: true, apply: true, restricted: false },
  },
  repaired: {
    label: 'a breakage fix is active on this site',
    popup: { hostname: 'shop.example', paused: false, allowlisted: false, siteFix: 'injection' },
    dark: { paid: true, enabled: false, apply: false, restricted: false },
  },
  paused: {
    label: 'paused everywhere',
    popup: { hostname: 'news.example', paused: true, allowlisted: false, siteFix: null },
    dark: { paid: false, enabled: false, apply: false, restricted: false },
  },
  degraded: {
    label: 'Chrome refused to load a list (shared rule pool exhausted)',
    popup: { hostname: 'news.example', paused: false, allowlisted: false, siteFix: null, degraded: true },
    dark: { paid: false, enabled: false, apply: false, restricted: false },
  },
  restricted: {
    label: 'a page StampStack cannot run on (chrome://, PDF viewer, …)',
    popup: { hostname: null, paused: false, allowlisted: false, siteFix: null },
    dark: { paid: true, enabled: true, apply: false, restricted: true },
  },
  ipv6: {
    label: 'a host StampStack cannot act on (IPv6 literal) — repair panel must be absent',
    popup: { hostname: '[::1]', paused: false, allowlisted: false, siteFix: null },
    dark: { paid: false, enabled: false, apply: false, restricted: false },
  },
  strict: {
    label: 'strict mode switched on for a shady site (notice, undo, ladder first step)',
    popup: {
      hostname: 'shady.example',
      paused: false,
      allowlisted: false,
      siteFix: null,
      strict: { site: 'shady.example', active: true, manual: false, suppressed: null },
    },
    dark: { paid: false, enabled: false, apply: false, restricted: false },
  },
  'stale-lists': {
    label: 'filter lists well past a refresh — see Options (--page=options)',
    popup: { hostname: 'news.example', paused: false, allowlisted: false, siteFix: null },
    dark: { paid: false, enabled: false, apply: false, restricted: false },
    listAgeDays: 47,
  },
};

if (process.argv.includes('--list')) {
  console.log('Available --state values:\n');
  for (const [id, s] of Object.entries(STATES)) console.log(`  ${id.padEnd(12)} ${s.label}`);
  process.exit(0);
}

// Locale for the preview: --locale=zh_CN renders a translation instead of English.
const previewLocale = arg('locale', 'en');
const catalogPath = join(ROOT, 'src', '_locales', previewLocale, 'messages.json');
const previewCatalog = existsSync(catalogPath)
  ? JSON.parse(readFileSync(catalogPath, 'utf8'))
  : JSON.parse(readFileSync(join(ROOT, 'src', '_locales', 'en', 'messages.json'), 'utf8'));

const page = arg('page', 'popup');
const stateId = arg('state', 'unpaid');
const state = STATES[stateId];
if (page !== 'popup' && page !== 'options') {
  console.error(`--page must be "popup" or "options" (got ${page})`);
  process.exit(1);
}
if (!state) {
  console.error(`Unknown --state "${stateId}". Try --list.`);
  process.exit(1);
}
if (!existsSync(join(DIST, `${page}.html`))) {
  console.error('dist/ is missing — run `npm run build` first.');
  process.exit(1);
}

/** The stub is injected as a classic script so it runs before the module entry point. */
function chromeStub() {
  const host = state.popup.hostname;
  // What the worker says about the host (site-rules.ts): an IPv6 literal cannot carry a rule.
  const ipv6 = !!host && host.startsWith('[');
  const popup = {
    url: host ? `https://${host}/` : 'chrome://extensions/',
    tabBlocked: 0,
    blockedTotal: 0,
    // Store builds have no onRuleMatchedDebug, so this is the branch users actually see.
    statsReliable: false,
    activeRuleCount: state.popup.degraded ? 64625 : 120377,
    coveredBy: null,
    siteActionable: !!host && !ipv6,
    siteRefusal: ipv6 ? 'ipv6' : null,
    siteFixHost: state.popup.siteFix ? host : null,
    degraded: false,
    youtubeBlockSponsored: true,
    youtubeBlockShorts: false,
    youtubeSponsorBlock: true,
    blockOverlayAds: true,
    blockPopups: true,
    blockNotificationPrompts: true,
    ...state.popup,
  };
  const dark = {
    hostname: state.popup.hostname,
    override: null,
    siteOverrides: state.dark.paid ? { 'forum.example': 'off' } : {},
    license: {
      paid: state.dark.paid,
      grace: false,
      verifiedAt: null,
      provider: state.dark.paid ? 'extensionpay' : 'none',
      configured: true,
      // Never true here: this harness stands in for a STORE build, where Dev unlock must not
      // appear at all. That is the bug this file exists to catch.
      unpacked: false,
      priceLabel: 'US$2',
    },
    ...state.dark,
  };
  const report = {
    available: !!state.popup.hostname && !state.popup.paused && !state.popup.allowlisted,
    reason: state.popup.hostname ? undefined : 'restricted',
    hostname: state.popup.hostname,
    hiddenElements: 6,
    truncated: false,
    unnamedThirdParty: 4,
    trackers: [
      { host: 'plausible.io', label: 'Plausible', blocked: false },
      { host: 'doubleclick.net', label: 'Google Ads', blocked: true },
      { host: 'google-analytics.com', label: 'Google Analytics', blocked: true },
      { host: 'criteo.com', label: 'Criteo', blocked: true },
      { host: 'scorecardresearch.com', label: 'Comscore', blocked: true },
    ],
  };
  // Rows as the worker sends them: `active` is what Chrome loaded, `refused` an enabled list it
  // could not (never while paused).
  const paused = !!state.popup.paused;
  const row = (id, title, group, ruleCount, refused = false) => ({
    id,
    title,
    group,
    enabled: true,
    ruleCount,
    active: !paused && !refused,
    refused: !paused && refused,
  });
  const lists = {
    lists: [
      row('quell-seed', 'StampStack Seed (built-in)', 'ads', 103),
      row('easylist', 'EasyList', 'ads', 50191),
      row('easyprivacy', 'EasyPrivacy', 'privacy', 55998, !!state.popup.degraded),
    ],
    degraded: !!state.popup.degraded,
    paused,
  };
  const sponsor = {
    categories: [
      { id: 'sponsor', label: 'Sponsor', hint: 'Paid promotion, paid referrals, direct advertising.', enabled: true },
      { id: 'selfpromo', label: 'Self-promotion', hint: 'Unpaid plugs for the creator’s own merch.', enabled: true },
      { id: 'intro', label: 'Intro / intermission', hint: 'Title cards and animated intros.', enabled: false },
    ],
    allOff: false,
  };

  const replies = {
    'popup:get': popup,
    'darkmode:get': dark,
    'report:get': report,
    'lists:get': lists,
    // listsGeneratedAt is offset from now so the age line renders a real value rather than
    // "unavailable"; --state=stale-lists pushes it past the warning threshold.
    'stats:get': {
      blockedTotal: 0,
      paused: popup.paused,
      lists: lists.lists,
      regexRulesUsed: 228,
      statsReliable: false,
      degraded: lists.degraded,
      listsGeneratedAt: new Date(Date.now() - (state.listAgeDays ?? 3) * 86_400_000).toISOString(),
    },
    'sitefix:list': { allowlist: ['video.example'], siteFixes: { 'shop.example': 'injection' } },
    'report:breakage': {
      to: 'support@example.com',
      subject: 'StampStack breakage: preview',
      body: '(preview)',
      mailto: 'mailto:support@example.com?subject=preview',
    },
    'shady:list': {
      strictShadyPages: true,
      learnAdDomains: true,
      strict: [
        { site: 'shady.example', at: Date.now(), manual: false, expiresAt: Date.now() + 30 * 86_400_000 },
        { site: 'popups.example', at: Date.now(), manual: true, expiresAt: null },
      ],
      learned: [
        { domain: 'kcyjhawac.example', first: Date.now(), last: Date.now(), count: 3, via: 'overlay', expiresAt: Date.now() + 30 * 86_400_000 },
      ],
      learnedMax: 300,
      trimmed: false,
    },
    'customfilters:get': { text: '! my rules\nnews.example##.sponsored-widget\n', count: 1, errors: [] },
    'sponsorblock:getCategories': sponsor,
  };

  return `<script>
// Merge, not replace: i18n-stub.js already put chrome.i18n here and a plain assignment
// would drop it, leaving every msg() call returning ''.
window.chrome = Object.assign(window.chrome || {}, {
  runtime: {
    sendMessage: (m) => Promise.resolve(${JSON.stringify(replies)}[m.type] ?? null),
    openOptionsPage: () => {},
    getManifest: () => ({ version: ${JSON.stringify(
      JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version,
    )} }),
  },
  storage: { onChanged: { addListener: () => {} } },
  commands: { getAll: () => Promise.resolve([{ name: 'pick-element', shortcut: 'Alt+Shift+X' }]) },
  tabs: {
    query: () => Promise.resolve([{ id: 1, url: ${JSON.stringify(popup.url)} }]),
    reload: () => {},
    sendMessage: () => Promise.resolve(null),
  },
});
</script>`;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
for (const f of [`${page}.html`, `${page}.css`, `${page}.js`]) cpSync(join(DIST, f), join(OUT, f));
// Both headers show the toolbar icon from icons/, which would otherwise render as a broken image.
cpSync(join(DIST, 'icons'), join(OUT, 'icons'), { recursive: true });

// The i18n stub lives in its own file rather than inside the chromeStub template literal.
// Inlined, its `${` and backslash sequences were consumed by the enclosing template and it
// emitted a truncated function — the page then ran with no chrome.i18n and every msg() call
// returned '', which looked like a translation bug rather than a harness bug.
writeFileSync(
  join(OUT, 'i18n-stub.js'),
  [
    '// Stands in for chrome.i18n so the preview shows real copy, not empty labels.',
    `window.__PREVIEW_CATALOG__ = ${JSON.stringify(previewCatalog)};`,
    `window.__PREVIEW_LOCALE__ = ${JSON.stringify(previewLocale.replace('_', '-'))};`,
    'window.chrome = window.chrome || {};',
    'window.chrome.i18n = {',
    '  getUILanguage: () => window.__PREVIEW_LOCALE__,',
    '  getMessage: (key, subs) => {',
    '    const entry = window.__PREVIEW_CATALOG__[key];',
    '    if (!entry) return "";',
    '    const args = subs == null ? [] : (Array.isArray(subs) ? subs : [subs]);',
    '    let out = entry.message;',
    '    const ph = entry.placeholders || {};',
    '    for (const name of Object.keys(ph)) {',
    '      const idx = Number(String(ph[name].content || "").slice(1)) - 1;',
    '      out = out.split("$" + name + "$").join(args[idx] == null ? "" : args[idx]);',
    '      out = out.split("$" + name.toUpperCase() + "$").join(args[idx] == null ? "" : args[idx]);',
    '    }',
    '    return out.split("$$").join("$");',
    '  },',
    '};',
  ].join('\n'),
);

let html = readFileSync(join(OUT, `${page}.html`), 'utf8');
html = html.replace(
  `<script type="module" src="${page}.js"></script>`,
  `<script src="i18n-stub.js"></script>\n    ${chromeStub()}\n    <script type="module" src="${page}.js"></script>`,
);
// A neutral backdrop so the panel's own edges are visible when it is not in a real popup.
html = html.replace(
  '</head>',
  `<style>
    html { background: #8a8f8c; }
    body { margin: 20px auto; box-shadow: 0 2px 16px rgba(0,0,0,.28); border-radius: 12px; }
  </style></head>`,
);
writeFileSync(join(OUT, 'index.html'), html);

console.log(`\n  ${page} · ${stateId} — ${state.label}`);
console.log(`\n  file:///${join(OUT, 'index.html').replace(/\\/g, '/')}\n`);
console.log('  Other states: npm run preview -- --list');
console.log('  .preview/ is gitignored and safe to delete.\n');
