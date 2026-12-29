// Package StampStack for addons.mozilla.org: Firefox MV3 add-on zip + reproducible source zip.
//
// Usage:
//   npm run package:firefox                     verify clean HEAD, build, lint, zip + source zip
//   node scripts/package-firefox.mjs --worktree package the working tree (local QA only)
//   node scripts/package-firefox.mjs --lint     build Firefox store bundle to temp and run web-ext lint

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { zipDirectory, readZipEntries } from './lib/zip.mjs';
import { devUnlockReachableProblems } from './lib/store-gates.mjs';
import { FIREFOX_DNR } from './lib/firefox-rulesets.mjs';
import { buildExtension, GECKO_ID } from './build.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const OUT_DIR = join(ROOT, 'release');

const ALLOWED_LINT_WARNINGS = [
  { code: 'KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION', mentions: 'data_collection_permissions' },
  // EasyPrivacy's static DNR ruleset contains `action.type: "block"` entries for known coinminer domains.
  { code: 'COINMINER_USAGE_DETECTED', filePrefix: 'generated/rulesets/' },
];

function findWebExtBin() {
  const candidates = [
    join(ROOT, 'node_modules', 'web-ext', 'bin', 'web-ext.js'),
    join(ROOT, '..', '..', 'brolly', 'node_modules', 'web-ext', 'bin', 'web-ext.js'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function isAllowedLintWarning(w) {
  const text = `${w.message ?? ''} ${w.description ?? ''}`;
  const file = String(w.file ?? '').replace(/\\/g, '/');
  return ALLOWED_LINT_WARNINGS.some(
    (a) =>
      w.code === a.code &&
      (!a.mentions || text.includes(a.mentions)) &&
      (!a.filePrefix || file.startsWith(a.filePrefix)),
  );
}

export function lintFirefoxBuild(dir) {
  const bin = findWebExtBin();
  if (!bin) {
    return { skipped: true, ok: true, errors: [], warnings: [], notices: [], unexpected: [] };
  }
  const r = spawnSync(
    process.execPath,
    [bin, 'lint', '--source-dir', dir, '--self-hosted=false', '--output=json', '--no-config-discovery'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const start = r.stdout.indexOf('{');
  if (start < 0) {
    throw new Error(`web-ext lint produced no JSON report (exit ${r.status}):\n${r.stdout}\n${r.stderr}`);
  }
  const report = JSON.parse(r.stdout.slice(start));
  const errors = report.errors ?? [];
  const warnings = report.warnings ?? [];
  const notices = report.notices ?? [];
  const unexpected = warnings.filter((w) => !isAllowedLintWarning(w));
  return { skipped: false, ok: errors.length === 0 && unexpected.length === 0, errors, warnings, notices, unexpected };
}

function printLint({ skipped, errors, warnings, notices }) {
  if (skipped) {
    console.log('  web-ext not installed locally — lint skipped');
    return;
  }
  const line = (kind, m) =>
    console.log(`  ${kind} ${m.code}${m.file ? ` (${m.file})` : ''}: ${String(m.message).replace(/\s+/g, ' ')}`);
  for (const m of errors) line('error  ', m);
  for (const m of warnings) line(isAllowedLintWarning(m) ? 'warning (accepted)' : 'warning', m);
  for (const m of notices) line('notice ', m);
  console.log(`  ${errors.length} errors, ${warnings.length} warnings, ${notices.length} notices`);
}

function run(cmd, args, cwd = ROOT) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: cmd === 'npm' });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status ?? r.signal ?? 'unknown'})`);
  }
}

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr.toString()}`);
  return r.stdout;
}

const TEXT_EXT = /\.(m?js|ts|json|html|css|md|txt|svg|yml|yaml)$|^\.[a-z]+$|(^|\/)\.[a-z]+rc$/i;

function exportHead(dir) {
  const tree = git(['ls-tree', '-r', '-z', '--full-tree', 'HEAD']).toString('utf8').split('\0').filter(Boolean);
  const files = [];
  for (const row of tree) {
    const [meta, path] = row.split('\t');
    const [mode, type] = meta.split(' ');
    if (type !== 'blob') continue;
    if (mode === '120000') throw new Error(`${path} is a symlink`);
    files.push(path);
  }
  const r = spawnSync('git', ['cat-file', '--batch'], {
    cwd: ROOT,
    input: files.map((f) => `HEAD:${f}\n`).join(''),
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`git cat-file failed: ${r.stderr.toString()}`);
  const out = r.stdout;
  let at = 0;
  for (const path of files) {
    const nl = out.indexOf(0x0a, at);
    const header = out.subarray(at, nl).toString('utf8');
    const m = /^[0-9a-f]+ blob (\d+)$/.exec(header);
    if (!m) throw new Error(`git cat-file unexpected header for ${path}: ${header}`);
    const size = Number(m[1]);
    const to = join(dir, path);
    mkdirSync(dirname(to), { recursive: true });
    const raw = out.subarray(nl + 1, nl + 1 + size);
    // Keep filters/*.txt raw bytes so lists.lock.json hashes match verbatim!
    const preserveBinary = path.startsWith('filters/') && path.endsWith('.txt');
    const data =
      !preserveBinary && TEXT_EXT.test(path)
        ? Buffer.from(raw.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')
        : raw;
    writeFileSync(to, data);
    at = nl + 1 + size + 1;
  }
}

function exportWorktree(dir) {
  const list = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--deduplicate'])
    .toString('utf8')
    .split('\0')
    .filter(Boolean);
  for (const rel of list) {
    if (rel.startsWith('docs/REVIEW_2026-')) continue;
    const from = join(ROOT, rel);
    if (!existsSync(from) || statSync(from).isDirectory()) continue;
    const to = join(dir, rel);
    mkdirSync(dirname(to), { recursive: true });
    const bytes = readFileSync(from);
    const preserveBinary = rel.startsWith('filters/') && rel.endsWith('.txt');
    writeFileSync(
      to,
      !preserveBinary && TEXT_EXT.test(rel)
        ? Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8')
        : bytes,
    );
  }
}

const SOURCE_PATHS = [
  'SOURCE-README.md',
  'ATTRIBUTIONS.md',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'src/',
  'scripts/',
  'filters/',
  'docs/privacy-policy.html',
  'docs/attributions.html',
  'docs/licenses/',
];

function inSourcePackage(rel) {
  if (rel.startsWith('src/generated/')) return false;
  if (rel === 'src/shared/extpay-config.local.ts') return false;
  return SOURCE_PATHS.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p));
}

function validateFirefoxDist(dist, rootDir) {
  const manPath = join(dist, 'manifest.json');
  if (!existsSync(manPath)) throw new Error('dist-firefox/manifest.json missing');
  const man = JSON.parse(readFileSync(manPath, 'utf8'));
  if (man.manifest_version !== 3) throw new Error('manifest_version must be 3');
  if (man.browser_specific_settings?.gecko?.id !== GECKO_ID) {
    throw new Error(`unexpected gecko id: ${man.browser_specific_settings?.gecko?.id}`);
  }
  if (!Array.isArray(man.background?.scripts) || !man.background.scripts.includes('background.js')) {
    throw new Error('Firefox manifest must use background.scripts: ["background.js"]');
  }
  if ('service_worker' in (man.background ?? {})) {
    throw new Error('Firefox manifest must not keep background.service_worker');
  }
  if ('minimum_chrome_version' in man) {
    throw new Error('Firefox manifest must not include minimum_chrome_version');
  }
  if (man.web_accessible_resources?.some((r) => 'use_dynamic_url' in r)) {
    throw new Error('Firefox manifest must not include web_accessible_resources[].use_dynamic_url');
  }
  const dcp = man.browser_specific_settings?.gecko?.data_collection_permissions;
  if (!Array.isArray(dcp?.required) || !dcp.required.includes('none')) {
    throw new Error('Firefox manifest must declare data_collection_permissions.required: ["none"]');
  }
  const forbiddenPerms = ['declarativeNetRequestFeedback', 'tabs', 'webNavigation'].filter((p) =>
    man.permissions?.includes(p),
  );
  if (forbiddenPerms.length) {
    throw new Error(`Store Firefox package must not include permissions: ${forbiddenPerms.join(', ')}`);
  }
  if (man.content_scripts?.some((cs) => cs.js?.includes('extpay-bridge.js'))) {
    throw new Error('Firefox funnel build must not include extpay-bridge.js');
  }

  for (const req of [
    'icons/icon-128.png',
    'background.js',
    'content.js',
    'privacy.html',
    'generated/cosmetic/core.json',
    'attributions.html',
    'licenses/THIRD_PARTY_NOTICES.txt',
    'licenses/GPL-3.0.txt',
    'licenses/LGPL-3.0.txt',
    'licenses/MPL-2.0.txt',
  ]) {
    if (!existsSync(join(dist, req))) throw new Error(`Missing required file in Firefox build: ${req}`);
  }

  const background = readFileSync(join(dist, 'background.js'), 'utf8');
  const devProblems = devUnlockReachableProblems(background);
  if (devProblems.length) {
    throw new Error(`dist-firefox/background.js is not a store build (${devProblems.join('; ')})`);
  }
  if (/onRuleMatchedDebug/.test(background)) {
    throw new Error('dist-firefox/background.js still references onRuleMatchedDebug');
  }

  const rules = man.declarative_net_request?.rule_resources ?? [];
  const registry = JSON.parse(readFileSync(join(rootDir, 'filters', 'lists.json'), 'utf8'));
  if (rules.length !== registry.lists.length) {
    throw new Error(`Expected ${registry.lists.length} rulesets in Firefox manifest, got ${rules.length}`);
  }

  let defaultRules = 0;
  let totalRules = 0;
  for (const res of rules) {
    const p = join(dist, res.path);
    if (!existsSync(p)) throw new Error(`Missing ruleset file: ${res.path}`);
    const bytes = statSync(p).size;
    if (bytes >= 4 * 1024 * 1024) {
      throw new Error(`${res.path} is ${(bytes / 1024 / 1024).toFixed(2)} MiB (>= 4 MiB AMO limit)`);
    }
    const parsed = JSON.parse(readFileSync(p, 'utf8'));
    if (!Array.isArray(parsed) || parsed.length === 0) {
      throw new Error(`${res.path} has no DNR rules`);
    }
    totalRules += parsed.length;
    if (res.enabled) defaultRules += parsed.length;
  }
  if (defaultRules > FIREFOX_DNR.GUARANTEED_MINIMUM_STATIC_RULES) {
    throw new Error(`Default enabled rules (${defaultRules}) exceed Firefox 30,000 limit`);
  }
  console.log(`  validated: ${rules.length} rulesets, ${defaultRules} default / ${totalRules} total DNR rules, store build`);
  return { man, rules, defaultRules, totalRules };
}

function assertReadableZip(zipPath, expectedNames) {
  const entries = readZipEntries(readFileSync(zipPath));
  const names = entries.map((e) => e.name);
  if (names.length !== expectedNames.length || names.some((n, i) => n !== expectedNames[i])) {
    throw new Error(`Zip central directory mismatch in ${zipPath}`);
  }
  if (names.some((n) => n.includes('\\'))) {
    throw new Error(`Zip has non-POSIX entry names in ${zipPath}`);
  }
}

function copySelectedTree(srcRoot, destRoot, predicate) {
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      const rel = relative(srcRoot, full).replace(/\\/g, '/');
      if (!predicate(rel)) continue;
      const to = join(destRoot, rel);
      mkdirSync(dirname(to), { recursive: true });
      writeFileSync(to, readFileSync(full));
    }
  };
  walk(srcRoot);
}

async function lintOnly() {
  const tmp = mkdtempSync(join(tmpdir(), 'stampstack-ff-lint-'));
  try {
    const out = join(tmp, 'dist-firefox');
    console.log('== StampStack Firefox lint ==');
    await buildExtension({ store: true, target: 'firefox', out, logLevel: 'warning' });
    validateFirefoxDist(out, ROOT);
    run(process.execPath, [join('scripts', 'scan-package-obfuscation.mjs'), '--dir', out]);
    const result = lintFirefoxBuild(out);
    printLint(result);
    if (!result.ok) process.exitCode = 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function packageFirefox({ worktree, skipCheck }) {
  console.log(`== StampStack Firefox package (${worktree ? 'working tree' : 'HEAD'}) ==`);
  if (!worktree && !skipCheck) {
    const dirty = git(['status', '--porcelain'])
      .toString('utf8')
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/docs\/REVIEW_2026-/.test(l));
    if (dirty.length > 0) {
      throw new Error(`Working tree has ${dirty.length} uncommitted change(s). Commit first or use --worktree.`);
    }
  }
  if (!skipCheck) {
    console.log('\n[1/6] Checking filters/ lock + typecheck…');
    run(process.execPath, [join('scripts', 'lock-lists.mjs'), '--check']);
    run('npm', ['run', 'typecheck']);
  }

  const tmp = mkdtempSync(join(tmpdir(), 'stampstack-ff-pkg-'));
  try {
    const src = join(tmp, 'stampstack');
    console.log(`\n[2/6] Exporting ${worktree ? 'working tree' : 'HEAD'} → ${src}`);
    mkdirSync(src, { recursive: true });
    if (worktree) exportWorktree(src);
    else exportHead(src);

    if (!existsSync(join(src, 'SOURCE-README.md'))) {
      throw new Error('SOURCE-README.md missing from export');
    }

    // Build source archive staging directory before compile-filters creates src/generated/.
    const srcStage = join(tmp, 'source-stage');
    mkdirSync(srcStage, { recursive: true });
    copySelectedTree(src, srcStage, inSourcePackage);

    console.log('\n[3/6] Compiling filters & building Firefox store bundle inside export…');
    symlinkSync(join(ROOT, 'node_modules'), join(src, 'node_modules'), 'junction');
    run(process.execPath, [join('scripts', 'compile-filters.mjs')], src);
    run(process.execPath, [join('scripts', 'build.mjs'), '--target=firefox', '--store'], src);
    const dist = join(src, 'dist-firefox');

    const { man } = validateFirefoxDist(dist, src);
    const pkg = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8'));
    if (man.version !== pkg.version) {
      throw new Error(`Version mismatch: manifest=${man.version} package.json=${pkg.version}`);
    }

    console.log('\n[4/6] Obfuscation scan…');
    run(process.execPath, [join('scripts', 'scan-package-obfuscation.mjs'), '--dir', dist], src);

    console.log('\n[5/6] web-ext lint…');
    const result = lintFirefoxBuild(dist);
    printLint(result);
    if (!result.ok) throw new Error('web-ext lint reported errors or unexpected warnings; nothing packaged');

    console.log('\n[6/6] Zipping add-on + source archives…');
    mkdirSync(OUT_DIR, { recursive: true });
    const suffix = worktree ? '-worktree' : '';
    const addonZip = join(OUT_DIR, `stampstack-firefox-${man.version}${suffix}.zip`);
    const sourceZip = join(OUT_DIR, `stampstack-firefox-${man.version}${suffix}-source.zip`);

    for (const [dirToZip, zipPath] of [
      [dist, addonZip],
      [srcStage, sourceZip],
    ]) {
      if (existsSync(zipPath)) rmSync(zipPath);
      const { bytes, names } = zipDirectory(dirToZip);
      writeFileSync(zipPath, bytes);
      assertReadableZip(zipPath, names);
      const digest = createHash('sha256').update(bytes).digest('hex');
      console.log(
        `✓ ${zipPath}\n  files=${names.length}  size=${(statSync(zipPath).size / 1024 / 1024).toFixed(2)} MiB  sha256=${digest}`,
      );
    }
  } finally {
    const link = join(tmp, 'stampstack', 'node_modules');
    if (existsSync(link) && lstatSync(link).isSymbolicLink()) unlinkSync(link);
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const job = argv.includes('--lint')
    ? lintOnly()
    : packageFirefox({
        worktree: argv.includes('--worktree'),
        skipCheck: argv.includes('--skip-check'),
      });
  job.catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
