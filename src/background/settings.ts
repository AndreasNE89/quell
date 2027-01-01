// Load/save of persisted settings with sane defaults.
// Migrates pre-rebrand keys → `stampstack.settings`.

import type { Settings, YoutubeCalmSettings } from '../shared/types.js';
import { LEGACY_STORAGE_KEYS, STORAGE_KEY } from '../shared/constants.js';
import { DEFAULT_DARK_MODE_SCHEDULE, normalizeDarkModeSchedule } from '../shared/dark-mode.js';
import { capFilterText } from './settings-import.js';

export const DEFAULT_YT_CALM: YoutubeCalmSettings = {
  hideEndCards: false,
  hideFeedClutter: false,
};

export function normalizeYtCalm(raw: unknown): YoutubeCalmSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_YT_CALM };
  const row = raw as Partial<YoutubeCalmSettings>;
  return {
    hideEndCards: row.hideEndCards === true,
    hideFeedClutter: row.hideFeedClutter === true,
  };
}

export function defaultSettings(): Settings {
  return {
    paused: false,
    enabledLists: {},
    allowlist: [],
    blockedTotal: 0,
    youtubeBlockSponsored: true,
    youtubeBlockShorts: false,
    youtubeSponsorBlock: true,
    ytCalm: { ...DEFAULT_YT_CALM },
    darkModeEnabled: false,
    darkModeSchedule: { ...DEFAULT_DARK_MODE_SCHEDULE },
    darkModeSiteOverrides: {},
    darkModeAutoOff: {},
    siteFixes: {},
    customFilters: '',
    sponsorBlockCategories: {},
    blockOverlayAds: true,
    blockPopups: true,
    blockNotificationPrompts: true,
    strictShadyPages: true,
    learnAdDomains: true,
    strictSites: {},
    strictOff: {},
  };
}

export async function loadSettings(): Promise<Settings> {
  const keys = [STORAGE_KEY, ...LEGACY_STORAGE_KEYS];
  const stored = await chrome.storage.local.get([...keys]);
  const current = stored[STORAGE_KEY] as Partial<Settings> | undefined;
  if (current) {
    const stale = LEGACY_STORAGE_KEYS.filter((k) => k in stored);
    if (stale.length) await chrome.storage.local.remove([...stale]);
    return mergeSettings(current);
  }

  for (const legacyKey of LEGACY_STORAGE_KEYS) {
    const legacy = stored[legacyKey] as Partial<Settings> | undefined;
    if (!legacy) continue;
    const migrated = mergeSettings(legacy);
    await chrome.storage.local.set({ [STORAGE_KEY]: migrated });
    await chrome.storage.local.remove([...LEGACY_STORAGE_KEYS]);
    return migrated;
  }

  return defaultSettings();
}

/** User-portable fields written into a settings backup. License and counters stay out. */
export const PORTABLE_SETTING_KEYS = [
  'paused',
  'enabledLists',
  'allowlist',
  'siteFixes',
  'youtubeBlockSponsored',
  'youtubeBlockShorts',
  'youtubeSponsorBlock',
  'ytCalm',
  'darkModeEnabled',
  'darkModeSchedule',
  'darkModeSiteOverrides',
  'customFilters',
  'sponsorBlockCategories',
  'blockOverlayAds',
  'blockPopups',
  'blockNotificationPrompts',
  // The two switches only. The strict-site list and the learned domains say which sites were
  // visited, so they stay on this device and out of backups.
  'strictShadyPages',
  'learnAdDomains',
] as const;

export type PortableSettings = Pick<Settings, (typeof PORTABLE_SETTING_KEYS)[number]>;

export function portableSettings(s: Settings): PortableSettings {
  return {
    paused: s.paused,
    enabledLists: { ...s.enabledLists },
    allowlist: [...s.allowlist],
    siteFixes: { ...(s.siteFixes ?? {}) },
    youtubeBlockSponsored: s.youtubeBlockSponsored,
    youtubeBlockShorts: s.youtubeBlockShorts,
    youtubeSponsorBlock: s.youtubeSponsorBlock,
    ytCalm: normalizeYtCalm(s.ytCalm),
    darkModeEnabled: s.darkModeEnabled,
    darkModeSchedule: normalizeDarkModeSchedule(s.darkModeSchedule),
    darkModeSiteOverrides: { ...s.darkModeSiteOverrides },
    customFilters: s.customFilters ?? '',
    sponsorBlockCategories: { ...(s.sponsorBlockCategories ?? {}) },
    blockOverlayAds: s.blockOverlayAds !== false,
    blockPopups: s.blockPopups !== false,
    blockNotificationPrompts: s.blockNotificationPrompts !== false,
    strictShadyPages: s.strictShadyPages !== false,
    learnAdDomains: s.learnAdDomains !== false,
  };
}

export function buildSettingsExportDocument(s: Settings): {
  format: 'stampstack-settings';
  version: 2;
  settings: PortableSettings;
} {
  return {
    format: 'stampstack-settings',
    version: 2,
    settings: portableSettings(s),
  };
}

/**
 * Overlay an imported settings object onto the current install.
 *
 * Keys absent from the file keep the current values. Older backups never contained
 * `customFilters` / `sponsorBlockCategories`; treating a missing key as "reset to
 * default" would delete picker rules and category choices on restore.
 */
export function applyImportedSettings(current: Settings, incoming: Partial<Settings>): Settings {
  const next = mergeSettings(incoming);
  next.blockedTotal = current.blockedTotal;
  const out = next as unknown as Record<string, unknown>;
  const keys = Object.keys(defaultSettings()) as (keyof Settings)[];
  for (const key of keys) {
    if (key === 'blockedTotal') continue;
    if (!Object.prototype.hasOwnProperty.call(incoming, key)) {
      const cur = current[key];
      if (Array.isArray(cur)) out[key] = [...cur];
      else if (cur && typeof cur === 'object') out[key] = { ...cur };
      else out[key] = cur;
    }
  }
  return next;
}

/** Merge stored partials over defaults; drop null/undefined so they can't wipe defaults. */
export function mergeSettings(partial: Partial<Settings>): Settings {
  const base = defaultSettings();
  const next: Settings = {
    ...base,
    enabledLists: { ...base.enabledLists },
    ytCalm: { ...base.ytCalm },
    darkModeSchedule: { ...base.darkModeSchedule! },
    darkModeSiteOverrides: { ...base.darkModeSiteOverrides },
    darkModeAutoOff: { ...base.darkModeAutoOff },
    siteFixes: { ...base.siteFixes },
    customFilters: base.customFilters,
    sponsorBlockCategories: { ...base.sponsorBlockCategories },
    allowlist: [...base.allowlist],
    strictSites: { ...base.strictSites },
    strictOff: { ...base.strictOff },
  };

  if (typeof partial.paused === 'boolean') next.paused = partial.paused;
  if (typeof partial.blockedTotal === 'number') next.blockedTotal = partial.blockedTotal;
  if (typeof partial.youtubeBlockSponsored === 'boolean') {
    next.youtubeBlockSponsored = partial.youtubeBlockSponsored;
  }
  if (typeof partial.youtubeBlockShorts === 'boolean') {
    next.youtubeBlockShorts = partial.youtubeBlockShorts;
  }
  if (typeof partial.youtubeSponsorBlock === 'boolean') {
    next.youtubeSponsorBlock = partial.youtubeSponsorBlock;
  }
  if (partial.ytCalm !== undefined) {
    next.ytCalm = normalizeYtCalm(partial.ytCalm);
  }
  if (typeof partial.blockOverlayAds === 'boolean') next.blockOverlayAds = partial.blockOverlayAds;
  if (typeof partial.blockPopups === 'boolean') next.blockPopups = partial.blockPopups;
  if (typeof partial.blockNotificationPrompts === 'boolean') {
    next.blockNotificationPrompts = partial.blockNotificationPrompts;
  }
  if (typeof partial.strictShadyPages === 'boolean') next.strictShadyPages = partial.strictShadyPages;
  if (typeof partial.learnAdDomains === 'boolean') next.learnAdDomains = partial.learnAdDomains;
  if (partial.strictSites && typeof partial.strictSites === 'object') {
    for (const [site, v] of Object.entries(partial.strictSites)) {
      if (!site || !v || typeof v !== 'object' || typeof v.at !== 'number') continue;
      next.strictSites[site] = { at: v.at, ...(v.manual === true ? { manual: true } : {}) };
    }
  }
  if (partial.strictOff && typeof partial.strictOff === 'object') {
    for (const [site, at] of Object.entries(partial.strictOff)) {
      if (site && typeof at === 'number') next.strictOff[site] = at;
    }
  }
  if (typeof partial.darkModeEnabled === 'boolean') next.darkModeEnabled = partial.darkModeEnabled;
  if (partial.darkModeSchedule !== undefined) {
    next.darkModeSchedule = normalizeDarkModeSchedule(partial.darkModeSchedule);
  }
  // Element types are validated, not just the container: these settings can now arrive from a
  // user-supplied import file, and a single non-string entry would throw inside
  // normalizeHostname and take down cosmetic filtering for every page.
  if (Array.isArray(partial.allowlist)) {
    next.allowlist = partial.allowlist.filter((h): h is string => typeof h === 'string' && !!h);
  }
  if (partial.enabledLists && typeof partial.enabledLists === 'object') {
    next.enabledLists = { ...partial.enabledLists };
  }
  if (partial.darkModeSiteOverrides && typeof partial.darkModeSiteOverrides === 'object') {
    next.darkModeSiteOverrides = { ...partial.darkModeSiteOverrides };
  }
  if (partial.darkModeAutoOff && typeof partial.darkModeAutoOff === 'object') {
    next.darkModeAutoOff = { ...partial.darkModeAutoOff };
  }
  if (typeof partial.customFilters === 'string') {
    // Bounded so an imported file cannot wedge the parser or the Options textarea. Cut at a whole
    // line, as every writer does: a rule sliced in half would become a different rule.
    next.customFilters = capFilterText(partial.customFilters).text;
  }
  if (partial.sponsorBlockCategories && typeof partial.sponsorBlockCategories === 'object') {
    next.sponsorBlockCategories = {};
    for (const [cat, on] of Object.entries(partial.sponsorBlockCategories)) {
      if (typeof cat === 'string' && cat && typeof on === 'boolean') {
        next.sponsorBlockCategories[cat] = on;
      }
    }
  }
  if (partial.siteFixes && typeof partial.siteFixes === 'object') {
    next.siteFixes = {};
    for (const [host, level] of Object.entries(partial.siteFixes)) {
      if (typeof host !== 'string' || !host) continue;
      if (level === 'cosmetics' || level === 'injection') next.siteFixes[host] = level;
    }
  }
  return next;
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: settings });
}

/** Resolve whether a list is enabled, honoring the user override then the default. */
export function isListEnabled(
  settings: Settings,
  listId: string,
  enabledByDefault: boolean,
): boolean {
  return listId in settings.enabledLists ? settings.enabledLists[listId] : enabledByDefault;
}
