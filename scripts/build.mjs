// Bundle StampStack into a loadable unpacked extension in dist/ (Chrome/Edge) or
// dist-firefox/ (Firefox).
//
// Flags:
//   --watch            rebuild on change: JS through esbuild, and the manifest, rulesets, CSS
//                      and other static files whenever compile-filters finishes or a static
//                      source changes
//   --store            store build (Chrome: minified; Firefox: syntax-only minify for AMO review)
//   --target=firefox   Firefox MV3 build into dist-firefox/ (coalesced DNR rulesets)
//   --dev-feedback     dev-only declarativeNetRequestFeedback + webNavigation permissions
//
// Assumes `npm run compile-filters` has produced src/generated/.

import { build, context } from 'esbuild';
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
  existsSync,
  cpSync,
  readdirSync,
  statSync,
  watchFile,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { joinScriptletBundle } from './lib/scriptlet-shards.mjs';
import { cosmeticDataFiles } from './lib/cosmetic-files.mjs';
import { chromeRejectsText } from './lib/text-encoding.mjs';
import { rulesetProblems } from './lib/package-checks.mjs';
import { readExtPayIds, storeExtPayLocalStub } from './lib/store-gates.mjs';
import { FIREFOX_DNR, optimizeRulesetForFirefox } from './lib/firefox-rulesets.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const TARGETS = ['chrome', 'firefox'];
export const GECKO_ID = 'stampstack@andreasne89.github.io';
export const GECKO_STRICT_MIN_VERSION = '140.0';
export const FIREFOX_DATA_COLLECTION = Object.freeze({
  required: Object.freeze(['none']),
});

function defaultRoot() {
  // STAMPSTACK_BUILD_ROOT points the build at another tree; test/build-script.test.mjs builds a
  // small fixture that way instead of the real sources.
  return process.env.STAMPSTACK_BUILD_ROOT
    ? resolve(process.env.STAMPSTACK_BUILD_ROOT)
    : join(__dirname, '..');
}

function assertTarget(target) {
  if (!TARGETS.includes(target)) {
    throw new BuildError(`Unknown build target ${JSON.stringify(target)}`);
  }
  return target;
}

export function defaultOut(target = 'chrome', root = defaultRoot()) {
  return join(root, assertTarget(target) === 'firefox' ? 'dist-firefox' : 'dist');
}

/** Entry points: [srcFile, outFile, format]. */
const ENTRIES = [
  ['background/service-worker.ts', 'background.js', 'esm'],
  ['content/content.ts', 'content.js', 'iife'],
  // List scriptlets: the last file of every generated/scriptlets/ registration and fallback, and
  // the tail of every bundle (writeScriptletBundles).
  // Built twice because Chrome injects one file only once per document, and a page can match a
  // host bucket and the broad (entity) registration at once (src/engine/scriptlet-shards.ts).
  ['content/scriptlets-runtime.ts', 'scriptlets-runtime.js', 'iife'],
  ['content/scriptlets-runtime.ts', 'scriptlets-runtime-broad.js', 'iife'],
  ['content/scriptlets-youtube.ts', 'scriptlets-youtube.js', 'iife'],
  ['content/scriptlets-youtube-frames.ts', 'scriptlets-youtube-frames.js', 'iife'],
  // Behaviour guards (MAIN world), registered by the worker (PAGE_GUARD_SCRIPT_ID).
  ['content/page-guard.ts', 'page-guard.js', 'iife'],
  ['content/extpay-bridge.ts', 'extpay-bridge.js', 'iife'],
  // Injected on demand by chrome.scripting, so it is NOT a manifest content script.
  ['content/picker.ts', 'picker.js', 'iife'],
  ['popup/popup.ts', 'popup.js', 'esm'],
  ['options/options.ts', 'options.js', 'esm'],
];

/** A build that must stop. Thrown rather than exiting so watch mode can report it and go on. */
class BuildError extends Error {}

function isFunnelModeSource(root) {
  const p = join(root, 'src', 'shared', 'monetization.ts');
  if (!existsSync(p)) return false;
  const text = readFileSync(p, 'utf8');
  return /STAMPSTACK_MONETIZATION_MODE\s*(?::[^=]+)?=\s*['"]funnel['"]/.test(text);
}

function hasFirefoxLocaleName(root) {
  const p = join(root, 'src', '_locales', 'en', 'messages.json');
  if (!existsSync(p)) return false;
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'));
    return typeof parsed?.extNameFirefox?.message === 'string' && parsed.extNameFirefox.message.length > 0;
  } catch {
    return false;
  }
}

/**
 * Transform a Chrome MV3 manifest into a Firefox MV3 manifest.
 * Pure transformation so tests can assert every Firefox manifest invariant directly.
 */
export function firefoxManifest(
  chromeManifest,
  { omitExtPay = false, useFirefoxName = true } = {},
) {
  const manifest = structuredClone(chromeManifest);
  if (useFirefoxName && manifest.name === '__MSG_extName__') {
    manifest.name = '__MSG_extNameFirefox__';
  }
  delete manifest.minimum_chrome_version;
  const worker = manifest.background?.service_worker;
  if (typeof worker === 'string') {
    manifest.background = {
      scripts: [worker],
      ...(manifest.background?.type ? { type: manifest.background.type } : {}),
    };
  }
  if (Array.isArray(manifest.web_accessible_resources)) {
    manifest.web_accessible_resources = manifest.web_accessible_resources.map((entry) => {
      const next = { ...entry };
      delete next.use_dynamic_url;
      return next;
    });
  }
  if (omitExtPay && Array.isArray(manifest.content_scripts)) {
    manifest.content_scripts = manifest.content_scripts.filter(
      (cs) => !cs.js?.includes('extpay-bridge.js'),
    );
  }
  manifest.browser_specific_settings = {
    gecko: {
      id: GECKO_ID,
      strict_min_version: GECKO_STRICT_MIN_VERSION,
      data_collection_permissions: {
        required: [...FIREFOX_DATA_COLLECTION.required],
      },
    },
  };
  return manifest;
}

/** esbuild plugin: stub out `extpay` in Firefox funnel builds (dark mode is free, zero legacy buyers). */
function firefoxExtPayStub() {
  return {
    name: 'firefox-extpay-stub',
    setup(b) {
      b.onResolve({ filter: /^extpay$/ }, (args) => ({
        path: args.path,
        namespace: 'firefox-extpay-stub',
      }));
      b.onLoad({ filter: /.*/, namespace: 'firefox-extpay-stub' }, () => ({
        contents:
          'export default function ExtPay() {\n' +
          '  return {\n' +
          '    startBackground() {},\n' +
          '    onPaid: { addListener() {} },\n' +
          '    getUser: async () => ({ paid: false }),\n' +
          '    openPaymentPage: async () => {},\n' +
          '    openLoginPage: async () => {},\n' +
          '  };\n' +
          '}\n',
        loader: 'js',
      }));
    },
  };
}

/** esbuild plugin: serve Firefox-coalesced rule counts when background.js imports generated/meta.json. */
function firefoxMetaPlugin(meta) {
  return {
    name: 'firefox-meta-json',
    setup(b) {
      b.onResolve({ filter: /(?:^|[\\/])generated[\\/]meta\.json$/ }, (args) => ({
        path: args.path,
        namespace: 'firefox-meta-json',
      }));
      b.onLoad({ filter: /.*/, namespace: 'firefox-meta-json' }, () => ({
        contents: JSON.stringify(meta),
        loader: 'json',
      }));
    },
  };
}

function commonOptions({ store, target, logLevel = 'info' }) {
  const firefox = target === 'firefox';
  const minification = firefox
    ? { minifySyntax: store, minifyWhitespace: false, minifyIdentifiers: false }
    : { minify: store };
  return {
    bundle: true,
    target: firefox ? 'firefox140' : 'chrome120',
    platform: 'browser',
    logLevel,
    // The bundled packages' notices and licence texts ship as files instead (docs/licenses/ →
    // dist/licenses/, linked from attributions.html); their sources carry no legal comments.
    legalComments: 'none',
    ...minification,
    sourcemap: false,
    // Compile-time flags (src/shared/build-flags.ts). Store builds → DEV=false, so the
    // dev-unlock / test-license paths can never fire in a packaged extension.
    define: {
      __STAMPSTACK_DEV__: store ? 'false' : 'true',
      __STAMPSTACK_FIREFOX__: firefox ? 'true' : 'false',
    },
  };
}

function assertGenerated(genDir) {
  if (!existsSync(join(genDir, 'meta.json'))) {
    console.error('Missing src/generated/. Run `npm run compile-filters` first.');
    process.exit(1);
  }
}

/** Ensure gitignored local ExtPay override exists so imports resolve. */
function ensureExtPayLocalConfig(srcDir) {
  const local = join(srcDir, 'shared', 'extpay-config.local.ts');
  const example = join(srcDir, 'shared', 'extpay-config.local.example.ts');
  if (!existsSync(local)) {
    if (!existsSync(example)) {
      console.error('Missing extpay-config.local.example.ts');
      process.exit(1);
    }
    cpSync(example, local);
  }
}

/**
 * A store build ships `EXTPAY_EXTENSION_ID_TRACKED` and nothing else: the gitignored local
 * override is stubbed out of the bundle (storeExtPayLocalStub) as well as gated on DEV_BUILD in
 * extpay-config.ts. A placeholder tracked id would ship unpurchasable paid dark mode.
 * Override with ALLOW_UNCONFIGURED_EXTPAY=1 for local testing only; scripts/package.mjs refuses
 * to run with it set.
 */
async function assertExtPayConfiguredForStore(root) {
  const { tracked, override } = await readExtPayIds(root);
  if (override && override !== tracked) {
    console.log(
      `[--store] Ignoring local ExtensionPay override "${override}" — store builds use ` +
        (tracked ? `the tracked id "${tracked}".` : 'the tracked id, which is still the placeholder.'),
    );
  }
  if (process.env.ALLOW_UNCONFIGURED_EXTPAY === '1') return;
  if (!tracked) {
    console.error(
      `\n[--store] ExtensionPay id is not configured. Paid dark mode would be unpurchasable.\n` +
        `Set EXTPAY_EXTENSION_ID_TRACKED in src/shared/extpay-config.ts ` +
        `(the local override is not used by store builds), ` +
        `or set ALLOW_UNCONFIGURED_EXTPAY=1 to build anyway for testing.`,
    );
    process.exit(1);
  }
}

/**
 * Prepare Firefox-coalesced rulesets and matching metadata without mutating src/generated/.
 */
function prepareFirefoxRulesets(genDir) {
  const rawMeta = JSON.parse(readFileSync(join(genDir, 'meta.json'), 'utf8'));
  const files = new Map();
  const nextLists = [];
  let defaultRulesTotal = 0;

  for (const list of rawMeta.lists) {
    const rawRules = JSON.parse(readFileSync(join(genDir, list.rulesetFile), 'utf8'));
    const opt = optimizeRulesetForFirefox(rawRules, { listId: list.id });
    if (opt.bytes > FIREFOX_DNR.MAX_JSON_BYTES) {
      throw new BuildError(
        `Firefox ruleset ${list.id} is ${(opt.bytes / 1024 / 1024).toFixed(2)} MiB (limit ${(FIREFOX_DNR.MAX_JSON_BYTES / 1024 / 1024).toFixed(2)} MiB).`,
      );
    }
    const fileName = list.rulesetFile.replace(/^rulesets\//, '');
    files.set(fileName, opt.json);
    const nextList = { ...list, ruleCount: opt.rules.length };
    nextLists.push(nextList);
    if (list.enabledByDefault) defaultRulesTotal += opt.rules.length;
  }

  if (defaultRulesTotal > FIREFOX_DNR.GUARANTEED_MINIMUM_STATIC_RULES) {
    throw new BuildError(
      `Firefox default static rules total ${defaultRulesTotal}, exceeding GUARANTEED_MINIMUM_STATIC_RULES (${FIREFOX_DNR.GUARANTEED_MINIMUM_STATIC_RULES}).`,
    );
  }
  const enabledDefault = nextLists.filter((l) => l.enabledByDefault).length;
  if (enabledDefault > FIREFOX_DNR.MAX_NUMBER_OF_ENABLED_STATIC_RULESETS) {
    throw new BuildError(
      `${enabledDefault} rulesets enabled by default; Firefox allows at most ${FIREFOX_DNR.MAX_NUMBER_OF_ENABLED_STATIC_RULESETS}.`,
    );
  }

  return {
    meta: { ...rawMeta, lists: nextLists },
    files,
    defaultRulesTotal,
  };
}

function buildManifest({ root, srcDir, genDir, distDir, store, target, devFeedback, omitExtPay, metaOverride }) {
  const base = JSON.parse(readFileSync(join(srcDir, 'manifest.json'), 'utf8'));
  const meta = metaOverride ?? JSON.parse(readFileSync(join(genDir, 'meta.json'), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

  // Keep extension version aligned with package.json.
  if (pkg.version) base.version = pkg.version;

  // Dev-only: optional feedback for badge counts when loading unpacked with --dev-feedback.
  // webNavigation only resets the badge counter, which is itself dev-only — so it ships
  // only alongside the feedback permission, never in a store build or Firefox build.
  if (devFeedback && target !== 'firefox') {
    for (const perm of ['declarativeNetRequestFeedback', 'webNavigation']) {
      if (!base.permissions.includes(perm)) base.permissions.push(perm);
    }
  }

  if (!meta.lists.length) {
    throw new BuildError('No compiled filter lists in meta.json — refusing to build an empty blocker.');
  }

  base.declarative_net_request.rule_resources = meta.lists.map((l) => ({
    id: l.id,
    enabled: l.enabledByDefault,
    path: `generated/${l.rulesetFile}`,
  }));
  // Chrome refuses the whole extension over these, so fail here rather than at load time.
  const problems = rulesetProblems(base.declarative_net_request.rule_resources);
  if (problems.length) {
    throw new BuildError(`The manifest's rulesets break Chrome's limits:\n  ${problems.join('\n  ')}`);
  }

  const manifest =
    target === 'firefox'
      ? firefoxManifest(base, { omitExtPay, useFirefoxName: hasFirefoxLocaleName(root) })
      : base;

  writeFileSync(
    join(distDir, 'manifest.json'),
    JSON.stringify(manifest, null, store && target !== 'firefox' ? 0 : 2) + (target === 'firefox' ? '\n' : ''),
  );
}

/**
 * Copy a text asset, normalizing CRLF to LF.
 *
 * On Windows git checks the working tree out with CRLF, so a plain copy bakes the local
 * autocrlf setting into the package — the same commit produced two different zips depending on
 * who built it. HTML and CSS do not care, but a store artifact whose bytes depend on the
 * machine cannot be diffed or reproduced, so normalize on the way in.
 */
function copyText(src, dest) {
  writeFileSync(dest, readFileSync(src, 'utf8').split('\r\n').join('\n'));
}

/** Extensions worth normalizing. Anything else (icons) is copied byte-for-byte. */
const TEXT_EXT = new Set(['.html', '.css', '.js', '.txt', '.json', '.svg']);

function copyTree(srcDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  for (const name of readdirSync(srcDir)) {
    const from = join(srcDir, name);
    const to = join(destDir, name);
    if (statSync(from).isDirectory()) {
      copyTree(from, to);
      continue;
    }
    const dot = name.lastIndexOf('.');
    const ext = dot < 0 ? '' : name.slice(dot).toLowerCase();
    if (TEXT_EXT.has(ext)) copyText(from, to);
    else cpSync(from, to);
  }
}

function copyStatic({ root, srcDir, genDir, distDir, rulesetOverrides = null }) {
  for (const [dir, files] of [
    ['popup', ['popup.html', 'popup.css']],
    ['options', ['options.html', 'options.css']],
  ]) {
    for (const f of files) copyText(join(srcDir, dir, f), join(distDir, f));
  }
  copyText(join(srcDir, 'content', 'dark-mode.css'), join(distDir, 'dark-mode.css'));
  cpSync(join(srcDir, 'icons'), join(distDir, 'icons'), { recursive: true });

  // _locales must sit at the package root for chrome.i18n to find it. Chrome picks the
  // browser's UI language and falls back to default_locale, so nothing detects anything.
  // Normalized like every other text file: a raw copy kept the checkout's CRLF, so the same
  // commit zipped differently on Windows and on the Linux runner.
  const localesSrc = join(srcDir, '_locales');
  if (existsSync(localesSrc)) copyTree(localesSrc, join(distDir, '_locales'));
  copyTree(join(srcDir, 'redirects'), join(distDir, 'redirects'));

  // In-extension privacy page (also publish docs/privacy-policy.html on the web).
  const privacySrc = join(root, 'docs', 'privacy-policy.html');
  if (existsSync(privacySrc)) copyText(privacySrc, join(distDir, 'privacy.html'));

  // Filter-list attribution must ship with the package: the compiled rulesets are derived
  // from EasyList / uBO data under GPLv3 / CC BY-SA.
  const attribSrc = join(root, 'docs', 'attributions.html');
  if (existsSync(attribSrc)) copyText(attribSrc, join(distDir, 'attributions.html'));
  // The notices and licence texts the page links to: GPLv3 / LGPLv3 for the lists and ExtPay,
  // MPL-2.0 for webextension-polyfill. Those licences require the text to travel with a copy.
  const licensesSrc = join(root, 'docs', 'licenses');
  if (existsSync(licensesSrc)) copyTree(licensesSrc, join(distDir, 'licenses'));

  mkdirSync(join(distDir, 'generated', 'rulesets'), { recursive: true });
  mkdirSync(join(distDir, 'generated', 'generic-cosmetic'), { recursive: true });
  if (rulesetOverrides) {
    for (const [name, content] of rulesetOverrides.entries()) {
      writeFileSync(join(distDir, 'generated', 'rulesets', name), content);
    }
  } else {
    for (const f of readdirSync(join(genDir, 'rulesets'))) {
      copyText(join(genDir, 'rulesets', f), join(distDir, 'generated', 'rulesets', f));
    }
  }
  const genericDir = join(genDir, 'generic-cosmetic');
  if (existsSync(genericDir)) {
    for (const f of readdirSync(genericDir)) {
      copyText(join(genericDir, f), join(distDir, 'generated', 'generic-cosmetic', f));
    }
  }
  // Per-host list scriptlet data, registered as MAIN-world content scripts by the SW.
  const shardDir = join(genDir, 'scriptlets');
  if (!existsSync(join(genDir, 'scriptlet-shards.json')) || !existsSync(shardDir)) {
    throw new BuildError('Missing src/generated/scriptlets/. Run `npm run compile-filters` first.');
  }
  copyTree(shardDir, join(distDir, 'generated', 'scriptlets'));
  // Cosmetic rules as the files the worker fetches (core + one per list, REVIEW_2026-09-24 B35).
  // Without them a fresh install registers no generic sheet and hides nothing site-specific.
  const cosmetic = JSON.parse(readFileSync(join(genDir, 'cosmetic.json'), 'utf8'));
  for (const f of cosmeticDataFiles(cosmetic)) {
    const out = join(distDir, f.path);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, f.content);
  }
  // NOT copied: generated/generic-cosmetic.css. syncRegisteredScripts injects the per-list
  // sheets under generated/generic-cosmetic/, so the combined file is ~530 KB of package
  // weight nothing ever loads. It stays in src/generated for local inspection.
}

/**
 * The scriptlet bundles compile-filters named in scriptlet-shards.json: each default-list
 * registration's data files and runtime as one file, so Chrome logs one "Blocked script
 * execution" error per registration in a script-less sandboxed frame instead of one per file
 * (scripts/lib/scriptlet-shards.mjs). Written here because they end with this build's runtime,
 * minified for the store. `lenient` skips a bundle whose runtime is not built yet: in watch mode
 * each runtime entry rewrites the bundles once its own file is out.
 */
function writeScriptletBundles({ srcDir, genDir, distDir, lenient = false }) {
  const index = JSON.parse(readFileSync(join(genDir, 'scriptlet-shards.json'), 'utf8'));
  for (const bundle of Object.values(index.bundles ?? {})) {
    const paths = bundle.parts.map((p) => (p.startsWith('generated/') ? join(srcDir, p) : join(distDir, p)));
    if (lenient && !paths.every((p) => existsSync(p))) continue;
    const texts = paths.map((p) => readFileSync(p, 'utf8').split('\r\n').join('\n'));
    const out = join(distDir, bundle.file);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, joinScriptletBundle(texts));
  }
}

/**
 * Every script and stylesheet in dist/ must be text Chrome/Firefox loads. A noncharacter such as
 * U+FFFF, which esbuild copies from a regex literal as is, made executeScript refuse picker.js
 * ("It isn't UTF-8 encoded"); in a manifest content script it stops the extension from loading.
 */
function assertBrowserLoadsText(dir) {
  const bad = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(js|css|html|json)$/.test(name)) {
        const why = chromeRejectsText(readFileSync(p));
        if (why) bad.push(`${p.slice(dir.length + 1)}: ${why}`);
      }
    }
  };
  walk(dir);
  if (bad.length) {
    console.error(`Browser would refuse to load these files:\n  ${bad.join('\n  ')}`);
    process.exit(1);
  }
}

/** Every file copyStatic reads, other than src/generated/ (watched through meta.json). */
function staticSources(root, srcDir) {
  const files = [
    join(srcDir, 'manifest.json'),
    join(srcDir, 'popup', 'popup.html'),
    join(srcDir, 'popup', 'popup.css'),
    join(srcDir, 'options', 'options.html'),
    join(srcDir, 'options', 'options.css'),
    join(srcDir, 'content', 'dark-mode.css'),
    join(root, 'docs', 'privacy-policy.html'),
    join(root, 'docs', 'attributions.html'),
  ];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  for (const dir of [join(srcDir, '_locales'), join(srcDir, 'redirects'), join(srcDir, 'icons'), join(root, 'docs', 'licenses')]) {
    walk(dir);
  }
  return files;
}

export async function buildExtension({
  store = false,
  target = 'chrome',
  out,
  devFeedback = false,
  root = defaultRoot(),
  logLevel = 'info',
} = {}) {
  assertTarget(target);
  const srcDir = join(root, 'src');
  const genDir = join(srcDir, 'generated');
  const distDir = out ?? defaultOut(target, root);
  const firefox = target === 'firefox';
  const omitExtPay = firefox && isFunnelModeSource(root);

  assertGenerated(genDir);
  ensureExtPayLocalConfig(srcDir);
  if (store && !omitExtPay) await assertExtPayConfiguredForStore(root);

  const ffData = firefox ? prepareFirefoxRulesets(genDir) : null;

  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  const common = commonOptions({ store, target, logLevel });
  const entries = omitExtPay ? ENTRIES.filter(([, outFile]) => outFile !== 'extpay-bridge.js') : ENTRIES;
  const configs = entries.map(([src, outFile, format]) => ({
    ...common,
    entryPoints: [join(srcDir, src)],
    outfile: join(distDir, outFile),
    format,
    write: false,
    plugins: [
      // A developer's local ExtensionPay slug must not reach a store bundle even as dead code.
      ...(store ? [storeExtPayLocalStub()] : []),
      ...(omitExtPay ? [firefoxExtPayStub()] : []),
      ...(ffData ? [firefoxMetaPlugin(ffData.meta)] : []),
    ],
  }));

  const results = await Promise.all(configs.map((c) => build(c)));
  for (const res of results) {
    for (const f of res.outputFiles ?? []) {
      mkdirSync(dirname(f.path), { recursive: true });
      writeFileSync(f.path, f.contents);
    }
  }
  buildManifest({
    root,
    srcDir,
    genDir,
    distDir,
    store,
    target,
    devFeedback,
    omitExtPay,
    metaOverride: ffData?.meta ?? null,
  });
  copyStatic({
    root,
    srcDir,
    genDir,
    distDir,
    rulesetOverrides: ffData?.files ?? null,
  });
  writeScriptletBundles({ srcDir, genDir, distDir });
  assertBrowserLoadsText(distDir);
  return { distDir, target, defaultRulesTotal: ffData?.defaultRulesTotal ?? null };
}

async function runCli() {
  const root = defaultRoot();
  const srcDir = join(root, 'src');
  const genDir = join(srcDir, 'generated');
  const watch = process.argv.includes('--watch');
  const store = process.argv.includes('--store');
  const devFeedback = process.argv.includes('--dev-feedback');
  const target =
    process.argv.find((a) => a.startsWith('--target='))?.slice('--target='.length) ?? 'chrome';
  const outArg = process.argv.find((a) => a.startsWith('--out='))?.slice('--out='.length);
  const distDir = outArg ? resolve(outArg) : defaultOut(target, root);

  assertTarget(target);
  const firefox = target === 'firefox';
  const omitExtPay = firefox && isFunnelModeSource(root);

  if (!watch) {
    const res = await buildExtension({ store, target, out: distDir, devFeedback, root });
    const mode = store ? 'store' : 'dev';
    if (firefox) {
      console.log(
        `\nBuilt unpacked Firefox extension → ${distDir}  [${mode}]  (default DNR rules: ${res.defaultRulesTotal})`,
      );
    } else {
      console.log(
        `\nBuilt unpacked extension → dist/  [${mode}]  (chrome://extensions → Load unpacked)`,
      );
    }
    return;
  }

  assertGenerated(genDir);
  ensureExtPayLocalConfig(srcDir);
  if (store && !omitExtPay) await assertExtPayConfiguredForStore(root);
  const ffData = firefox ? prepareFirefoxRulesets(genDir) : null;
  rmSync(distDir, { recursive: true, force: true });
  mkdirSync(distDir, { recursive: true });

  const scriptletBundlesOnRebuild = {
    name: 'scriptlet-bundles',
    setup(b) {
      b.onEnd((result) => {
        if (result.errors.length) return;
        try {
          writeScriptletBundles({ srcDir, genDir, distDir, lenient: true });
        } catch (e) {
          console.error('[scriptlet-bundles]', e);
        }
      });
    },
  };

  const common = commonOptions({ store, target });
  const entries = omitExtPay ? ENTRIES.filter(([, outFile]) => outFile !== 'extpay-bridge.js') : ENTRIES;
  const configs = entries.map(([src, outFile, format]) => ({
    ...common,
    entryPoints: [join(srcDir, src)],
    outfile: join(distDir, outFile),
    format,
    plugins: [
      ...(store ? [storeExtPayLocalStub()] : []),
      ...(omitExtPay ? [firefoxExtPayStub()] : []),
      ...(ffData ? [firefoxMetaPlugin(ffData.meta)] : []),
      ...(src === 'content/scriptlets-runtime.ts' ? [scriptletBundlesOnRebuild] : []),
    ],
  }));

  const ctxs = await Promise.all(configs.map((c) => context(c)));
  await Promise.all(ctxs.map((c) => c.watch()));
  buildManifest({
    root,
    srcDir,
    genDir,
    distDir,
    store,
    target,
    devFeedback,
    omitExtPay,
    metaOverride: ffData?.meta ?? null,
  });
  copyStatic({
    root,
    srcDir,
    genDir,
    distDir,
    rulesetOverrides: ffData?.files ?? null,
  });

  let timer = null;
  let retried = false;
  const refresh = (delay = 300) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        const nextFf = firefox ? prepareFirefoxRulesets(genDir) : null;
        rmSync(join(distDir, 'generated'), { recursive: true, force: true });
        buildManifest({
          root,
          srcDir,
          genDir,
          distDir,
          store,
          target,
          devFeedback,
          omitExtPay,
          metaOverride: nextFf?.meta ?? null,
        });
        copyStatic({
          root,
          srcDir,
          genDir,
          distDir,
          rulesetOverrides: nextFf?.files ?? null,
        });
        writeScriptletBundles({ srcDir, genDir, distDir, lenient: true });
        retried = false;
        console.log('[static] manifest, rulesets, CSS and static files refreshed');
      } catch (e) {
        if (e instanceof SyntaxError && !retried) {
          retried = true;
          refresh(1500);
          return;
        }
        console.error(e instanceof BuildError ? `[static] ${e.message}` : e);
      }
    }, delay);
  };
  for (const file of [join(genDir, 'meta.json'), ...staticSources(root, srcDir)]) {
    watchFile(file, { interval: 400 }, (cur, prev) => {
      if (cur.mtimeMs !== prev.mtimeMs || cur.size !== prev.size) refresh();
    });
  }
  console.log(
    `watching (${target}) for changes… (run \`npm run compile-filters\` after a list change; the manifest and rulesets follow)`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((e) => {
    console.error(e instanceof BuildError ? e.message : e);
    process.exit(1);
  });
}
