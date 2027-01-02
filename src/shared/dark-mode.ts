// Pure helpers for paid dark-mode gating and per-host override resolution.
// Kept free of chrome.* so unit tests can exercise grace + apply logic.

import type { DarkModeSchedule, DarkModeSiteOverride, LicenseState, Settings } from './types.js';
import { LICENSE_FUTURE_SKEW_MS, LICENSE_GRACE_MS } from './constants.js';
import { normalizeHostname } from './hostname.js';

/**
 * A verify stamp further ahead than LICENSE_FUTURE_SKEW_MS proves nothing: forged, or from a
 * clock that was badly wrong. loadLicense already drops such a stamp; this holds for any
 * license that reaches these helpers another way.
 */
function stampIsPlausible(verifiedAt: number, nowMs: number): boolean {
  return verifiedAt <= nowMs + LICENSE_FUTURE_SKEW_MS;
}

/** Honor cached paid within the offline grace window after the last verify. */
export function isLicenseEffectivelyPaid(
  license: Pick<LicenseState, 'paid' | 'verifiedAt'>,
  nowMs: number = Date.now(),
): boolean {
  if (!license.paid) return false;
  if (license.verifiedAt == null || !stampIsPlausible(license.verifiedAt, nowMs)) return false;
  return nowMs - license.verifiedAt <= LICENSE_GRACE_MS;
}

/**
 * Whether a write to the stored license changes what the popup and Options show: the paid flag
 * or the purchase email. The worker re-verifies on its own (when either page opens, on wake), and
 * a check that only moved `verifiedAt` must not redraw: that would replace a message the page
 * had just put up, such as "Dev unlock applied" or "couldn't reach ExtensionPay".
 */
export function licenseChangeIsVisible(change: { oldValue?: unknown; newValue?: unknown } | undefined): boolean {
  if (!change) return false;
  const shown = (v: unknown): [boolean, unknown] => {
    const l = (v && typeof v === 'object' ? v : {}) as Partial<LicenseState>;
    return [l.paid === true, l.email ?? null];
  };
  const [paidBefore, emailBefore] = shown(change.oldValue);
  const [paidAfter, emailAfter] = shown(change.newValue);
  return paidBefore !== paidAfter || emailBefore !== emailAfter;
}

/** Local dev unlock on unpacked installs (`license:devUnlock` / auto-grant). */
export function isDevUnlockLicense(license: Pick<LicenseState, 'paid' | 'provider' | 'verifiedAt'>): boolean {
  return license.paid && license.provider === 'none' && license.verifiedAt != null;
}

export const DEFAULT_DARK_MODE_SCHEDULE: DarkModeSchedule = {
  enabled: false,
  start: '20:00',
  end: '07:00',
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isValidScheduleTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function normalizeDarkModeSchedule(raw: unknown): DarkModeSchedule {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_DARK_MODE_SCHEDULE };
  const row = raw as Partial<DarkModeSchedule>;
  return {
    enabled: row.enabled === true,
    start: typeof row.start === 'string' && isValidScheduleTime(row.start) ? row.start : DEFAULT_DARK_MODE_SCHEDULE.start,
    end: typeof row.end === 'string' && isValidScheduleTime(row.end) ? row.end : DEFAULT_DARK_MODE_SCHEDULE.end,
  };
}

function minutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
}

function isWithinMinutes(start: number, end: number, cur: number): boolean {
  return start < end ? cur >= start && cur < end : cur >= start || cur < end;
}

/** True when `now` falls inside `schedule` (or when `schedule.enabled` is false). */
export function isWithinDarkSchedule(schedule: DarkModeSchedule | undefined, now: Date = new Date()): boolean {
  if (!schedule?.enabled) return true;
  const start = minutesOfDay(isValidScheduleTime(schedule.start) ? schedule.start : DEFAULT_DARK_MODE_SCHEDULE.start);
  const end = minutesOfDay(isValidScheduleTime(schedule.end) ? schedule.end : DEFAULT_DARK_MODE_SCHEDULE.end);
  if (start === end) return true;
  const cur = now.getHours() * 60 + now.getMinutes();
  return isWithinMinutes(start, end, cur);
}

/**
 * Timestamp (ms) of the next local minute strictly after `now` where `isWithinDarkSchedule`
 * flips, or `null` when custom scheduling is disabled or spans all 24 hours.
 *
 * Scans local minute-of-day across UTC minutes rather than constructing wall-clock `Date`s so
 * both DST spring-forward (skipped hours) and fall-back (repeated hours) land on the exact
 * minute the active state transitions.
 */
export function nextDarkScheduleBoundaryMs(
  schedule: DarkModeSchedule | undefined,
  now: Date = new Date(),
  localMinutesAt: (ms: number) => number = (ms) => {
    const d = new Date(ms);
    return d.getHours() * 60 + d.getMinutes();
  },
): number | null {
  if (!schedule?.enabled) return null;
  const startMin = minutesOfDay(isValidScheduleTime(schedule.start) ? schedule.start : DEFAULT_DARK_MODE_SCHEDULE.start);
  const endMin = minutesOfDay(isValidScheduleTime(schedule.end) ? schedule.end : DEFAULT_DARK_MODE_SCHEDULE.end);
  if (startMin === endMin) return null;

  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) return null;
  const current = isWithinMinutes(startMin, endMin, localMinutesAt(nowMs));
  const firstMinuteMs = Math.floor(nowMs / 60_000) * 60_000 + 60_000;
  // 48h scan guarantees finding the next real flip even if a short window was skipped by spring-forward.
  const MAX_MINUTES = 48 * 60;
  for (let i = 0; i < MAX_MINUTES; i++) {
    const t = firstMinuteMs + i * 60_000;
    if (isWithinMinutes(startMin, endMin, localMinutesAt(t)) !== current) return t;
  }
  return null;
}

export interface DarkModeResolveInput {
  paid: boolean;
  enabled: boolean;
  overrides: Settings['darkModeSiteOverrides'];
  hostname: string | null | undefined;
  schedule?: DarkModeSchedule;
  now?: Date;
}

export interface DarkModeResolveResult {
  /** Whether dark CSS should apply on this host. */
  apply: boolean;
  /** Effective override for the host (`null` = follow global). */
  override: DarkModeSiteOverride | null;
}

/** Resolve global × per-site override × schedule × paid → apply dark mode? */
export function resolveDarkModeForHost(input: DarkModeResolveInput): DarkModeResolveResult {
  if (!input.paid) {
    return { apply: false, override: null };
  }
  const host = input.hostname ? normalizeHostname(input.hostname) : '';
  const override = host && host in input.overrides ? input.overrides[host] : null;
  if (override === 'off') return { apply: false, override: 'off' };
  if (override === 'on') return { apply: true, override: 'on' };
  return {
    apply: input.enabled && isWithinDarkSchedule(input.schedule, input.now),
    override: null,
  };
}

/** Hosts with force-off (exclude from global registration). */
export function hostsWithForceOff(overrides: Settings['darkModeSiteOverrides']): string[] {
  return Object.entries(overrides)
    .filter(([, v]) => v === 'off')
    .map(([h]) => normalizeHostname(h));
}

/** Hosts with force-on (register when global is off). */
export function hostsWithForceOn(overrides: Settings['darkModeSiteOverrides']): string[] {
  return Object.entries(overrides)
    .filter(([, v]) => v === 'on')
    .map(([h]) => normalizeHostname(h));
}

/** True for ordinary web tabs we can reload / inject into (not chrome://, etc.). */
export function isHttpOrHttpsUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Hosts where browsers block extension CSS/script injection (hardcoded in the browser).
 * Includes Chrome Web Store, Edge Add-ons, and Mozilla Add-ons / Firefox Accounts.
 */
const RESTRICTED_INJECTION_HOSTS = new Set([
  'chrome.google.com',
  'chromewebstore.google.com',
  'microsoftedge.microsoft.com',
  'addons.mozilla.org',
  'accounts.firefox.com',
  'support.mozilla.org',
]);

export function isExtensionRestrictedHostname(hostname: string | null | undefined): boolean {
  if (!hostname) return false;
  return RESTRICTED_INJECTION_HOSTS.has(normalizeHostname(hostname));
}

/** Whether paid dark mode can inject CSS on this tab URL. */
export function isDarkModeInjectibleUrl(url: string | undefined | null): boolean {
  if (!isHttpOrHttpsUrl(url)) return false;
  try {
    return !isExtensionRestrictedHostname(new URL(url!).hostname);
  } catch {
    return false;
  }
}

/**
 * How stale a cached license may be before a service-worker wake pays for a network round trip.
 *
 * The worker restarts constantly and init() used to refresh on every single wake — a hundred
 * requests a day to answer a question whose answer changes about never. Grace expiry is still
 * evaluated at use time by isLicenseEffectivelyPaid, so gating the refresh does not extend
 * anyone's access; it only stops re-asking.
 */
export const LICENSE_FRESH_MS = 6 * 60 * 60 * 1000;

export function licenseIsFresh(license: LicenseState, nowMs: number = Date.now()): boolean {
  return (
    license.verifiedAt != null &&
    stampIsPlausible(license.verifiedAt, nowMs) &&
    nowMs - license.verifiedAt < LICENSE_FRESH_MS
  );
}
