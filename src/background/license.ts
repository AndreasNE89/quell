// License cache + ExtensionPay integration for paid dark mode.
// Source of truth is ExtensionPay when configured; local cache supports offline grace.

import ExtPay from 'extpay';
import type { LicenseData, LicenseState } from '../shared/types.js';
import { DARK_MODE_PRICE_LABEL, LICENSE_FUTURE_SKEW_MS, LICENSE_STORAGE_KEY } from '../shared/constants.js';
import { EXTPAY_EXTENSION_ID, isExtPayConfigured } from '../shared/extpay-config.js';
import { isLicenseEffectivelyPaid, isDevUnlockLicense } from '../shared/dark-mode.js';
import { DEV_BUILD, FIREFOX_BUILD } from '../shared/build-flags.js';
import { isFunnelMode } from '../shared/monetization.js';

/** Firefox starts in funnel mode (free dark mode, zero legacy buyers), so ExtPay is unused. */
function isExtPayActive(): boolean {
  if (FIREFOX_BUILD && isFunnelMode()) return false;
  return isExtPayConfigured();
}

export type LicensePaidListener = (license: LicenseState) => void | Promise<void>;

let paidListener: LicensePaidListener | null = null;
let backgroundStarted = false;

/**
 * Serializes every read-modify-write of the license blob.
 *
 * `refreshLicense` reads the cache, awaits a network round trip, then writes. Without a lock
 * an ExtPay `onPaid` callback that lands mid-flight is overwritten by the in-flight refresh's
 * stale `paid: false` — the customer pays, dark mode unlocks, then silently re-locks.
 */
let licenseChain: Promise<unknown> = Promise.resolve();
function withLicenseLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = licenseChain.then(fn, fn);
  licenseChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/** Cached from chrome.management.getSelf(); null until probeInstallEnvironment(). */
let runtimeInstallType: string | null = null;

export function defaultLicense(): LicenseState {
  return {
    paid: false,
    provider: 'none',
    verifiedAt: null,
  };
}

/** How long a service worker waits on ExtensionPay before it falls back to the cache. */
export const LICENSE_FETCH_TIMEOUT_MS = 10_000;

/**
 * The stored license, with anything that could extend it on its own reset. A `verifiedAt` that
 * is not a finite number, or lies more than LICENSE_FUTURE_SKEW_MS ahead, reads as never
 * verified: the paid state then waits for the next ExtensionPay answer instead of lasting forever.
 */
export async function loadLicense(nowMs: number = Date.now()): Promise<LicenseState> {
  const stored = await chrome.storage.local.get(LICENSE_STORAGE_KEY);
  const raw = stored[LICENSE_STORAGE_KEY] as Partial<LicenseState> | undefined;
  if (!raw || typeof raw !== 'object') return defaultLicense();
  const license: LicenseState = { ...defaultLicense(), ...raw, paid: raw.paid === true };
  const at = license.verifiedAt;
  if (at != null && (typeof at !== 'number' || !Number.isFinite(at) || at > nowMs + LICENSE_FUTURE_SKEW_MS)) {
    license.verifiedAt = null;
  }
  return license;
}

export async function saveLicense(license: LicenseState): Promise<void> {
  await chrome.storage.local.set({ [LICENSE_STORAGE_KEY]: license });
}

/**
 * Probe Chrome install type once at SW startup.
 * CWS installs are `normal`; unpacked Load unpacked is `development`.
 * getSelf() does not require the management permission.
 */
export async function probeInstallEnvironment(): Promise<void> {
  try {
    const self = await chrome.management.getSelf();
    runtimeInstallType = self.installType;
  } catch {
    // Tests / odd hosts: leave null and fall back to DEV_BUILD only.
    runtimeInstallType = null;
  }
}

/**
 * True only for local unpacked QA builds — never for Chrome Web Store installs.
 *
 * Requires compile-time DEV_BUILD (from `npm run build`, not `--store`) AND, when
 * known, Chrome installType `development`. A store zip accidentally built without
 * `--store` still reports installType `normal`, so Dev unlock stays hidden.
 */
export function isUnpackedInstall(): boolean {
  if (!DEV_BUILD) return false;
  if (runtimeInstallType != null) return runtimeInstallType === 'development';
  return true;
}

// One instance for the life of the worker. ExtPay tracks the paid transition on the instance
// it polls, so a throwaway `ExtPay(...)` created for a getUser() call can consume the
// false->true edge and the onPaid listener registered in initLicense never fires — the
// customer pays and nothing happens until they find the toggle themselves.
let extPayInstance: ReturnType<typeof ExtPay> | null = null;
function getExtPay() {
  if (!extPayInstance) extPayInstance = ExtPay(EXTPAY_EXTENSION_ID);
  return extPayInstance;
}

export const CHECKOUT_PENDING_KEY = 'stampstack.checkoutPendingUntil';
export const CHECKOUT_POLL_WINDOW_MS = 3 * 60_000;
const CHECKOUT_POLL_INTERVAL_MS = 2_000;
const CHECKOUT_POLL_MAX_STEPS = 60;

async function markCheckoutPending(nowMs: number = Date.now()): Promise<void> {
  try {
    await chrome.storage.session?.set({
      [CHECKOUT_PENDING_KEY]: nowMs + CHECKOUT_POLL_WINDOW_MS,
    });
  } catch {
    /* storage.session unavailable */
  }
}

async function clearCheckoutPending(): Promise<void> {
  try {
    await chrome.storage.session?.remove(CHECKOUT_PENDING_KEY);
  } catch {
    /* storage.session unavailable */
  }
}

export async function hasPendingCheckout(nowMs: number = Date.now()): Promise<boolean> {
  try {
    const stored = await chrome.storage.session?.get(CHECKOUT_PENDING_KEY);
    const until = stored?.[CHECKOUT_PENDING_KEY];
    if (typeof until === 'number' && Number.isFinite(until) && until > nowMs) return true;
    if (until !== undefined) await clearCheckoutPending();
  } catch {
    /* storage.session unavailable */
  }
  return false;
}

export function isTrustedExtPaySender(sender: chrome.runtime.MessageSender | undefined): boolean {
  if (!sender) return false;
  const extId = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
  if (extId && sender.id !== extId) return false;
  const url = sender.url;
  if (!url) return true;
  if (url.startsWith('https://extensionpay.com/')) return true;
  const baseUrl =
    typeof chrome !== 'undefined' && typeof chrome.runtime?.getURL === 'function'
      ? chrome.runtime.getURL('')
      : extId
        ? `chrome-extension://${extId}/`
        : '';
  if (baseUrl && url.startsWith(baseUrl)) return true;
  if (extId && url.startsWith(`chrome-extension://${extId}/`)) return true;
  return false;
}

async function pollCheckoutUntilPaid(): Promise<boolean> {
  for (let i = 0; i < CHECKOUT_POLL_MAX_STEPS; i++) {
    const { license } = await refreshLicenseDetailed();
    if (license.paid) {
      await clearCheckoutPending();
      return true;
    }
    await new Promise((r) => setTimeout(r, CHECKOUT_POLL_INTERVAL_MS));
  }
  return false;
}

/** Call once from the service worker. Registers ExtPay background + onPaid when configured. */
export function initLicense(onPaidUnlocked: LicensePaidListener): void {
  paidListener = onPaidUnlocked;
  if (!isExtPayActive() || backgroundStarted) return;
  try {
    const extpay = getExtPay();
    const onMsg = chrome?.runtime?.onMessage;
    const origAdd = onMsg?.addListener?.bind(onMsg);
    let activePoll: Promise<boolean> | null = null;
    if (onMsg && origAdd) {
      onMsg.addListener = ((listener: Parameters<typeof onMsg.addListener>[0]) => {
        const guarded: typeof listener = (message, sender, sendResponse) => {
          if (
            message === 'extpay-fetch-user' ||
            message === 'extpay-trial-start' ||
            message === 'extpay-extinfo'
          ) {
            if (!isTrustedExtPaySender(sender)) return undefined;
            if (message === 'extpay-fetch-user') {
              void markCheckoutPending();
              try {
                listener(message, sender, sendResponse);
              } catch {
                /* keep alarm/message poll running */
              }
              if (!activePoll) {
                activePoll = pollCheckoutUntilPaid().finally(() => {
                  activePoll = null;
                });
              }
              void activePoll.then((paid) => {
                try {
                  sendResponse({ paid });
                } catch {
                  /* channel closed */
                }
              });
              return true;
            }
          }
          return listener(message, sender, sendResponse);
        };
        return origAdd(guarded);
      }) as typeof onMsg.addListener;
      try {
        extpay.startBackground();
      } finally {
        onMsg.addListener = origAdd;
      }
    } else {
      extpay.startBackground();
    }
    backgroundStarted = true;
    extpay.onPaid.addListener((user) => {
      void (async () => {
        const next: LicenseState = {
          paid: !!user.paid,
          provider: 'extensionpay',
          verifiedAt: Date.now(),
          email: user.email ?? undefined,
        };
        if (next.paid) await clearCheckoutPending();
        await withLicenseLock(() => saveLicense(next));
        if (paidListener) await paidListener(next);
      })();
    });
  } catch (e) {
    console.error('[StampStack] ExtPay init failed', e);
  }
}

export function toLicenseData(license: LicenseState, nowMs: number = Date.now()): LicenseData {
  const paid = isLicenseEffectivelyPaid(license, nowMs);
  const ageMs = license.verifiedAt != null ? nowMs - license.verifiedAt : null;
  // Soft stale: still within 14d grace but last verify older than 24h.
  const grace = paid && ageMs != null && ageMs > 24 * 60 * 60 * 1000;
  return {
    paid,
    grace,
    verifiedAt: license.verifiedAt,
    email: license.email,
    provider: license.provider,
    configured: isExtPayActive(),
    unpacked: isUnpackedInstall(),
    priceLabel: DARK_MODE_PRICE_LABEL,
  };
}

/**
 * Re-fetch provider status. On network failure, keep cached paid if within grace.
 * Returns the license state that should be used for gating.
 */
export async function refreshLicense(): Promise<LicenseState> {
  return (await refreshLicenseDetailed()).license;
}

/**
 * refreshLicense, plus whether ExtensionPay actually answered. A refresh the user asked for
 * must be able to say "could not reach ExtensionPay" instead of silently showing the cache.
 */
export async function refreshLicenseDetailed(): Promise<{ license: LicenseState; reached: boolean }> {
  const before = await loadLicense();
  const result = await withLicenseLock(() => refreshLicenseLocked());
  const next = result.license;
  if (next.paid) void clearCheckoutPending();
  // Restore-purchase and any refresh that observes the unlock before ExtPay's own onPaid does
  // must still light up the paid features. The listener is idempotent (it re-syncs state), so
  // firing here as well as from onPaid is safe.
  if (!before.paid && next.paid && paidListener) await paidListener(next);
  return result;
}

/** `p`, or a rejection once `ms` have passed: a hung request must not hold the license lock. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function refreshLicenseLocked(): Promise<{ license: LicenseState; reached: boolean }> {
  const cached = await loadLicense();
  const startedAt = Date.now();

  // Unpacked QA: don't let ExtensionPay getUser() wipe a dev-unlock license.
  if (isUnpackedInstall() && isDevUnlockLicense(cached)) {
    if (!isLicenseEffectivelyPaid(cached)) {
      const expired = { ...cached, paid: false };
      await saveLicense(expired);
      return { license: expired, reached: true };
    }
    return { license: cached, reached: true };
  }

  if (!isExtPayActive()) {
    // Still re-evaluate grace expiry for cached / dev unlocks.
    if (cached.paid && !isLicenseEffectivelyPaid(cached)) {
      const expired = { ...cached, paid: false };
      await saveLicense(expired);
      return { license: expired, reached: false };
    }
    return { license: cached, reached: false };
  }

  try {
    const user = await withTimeout(getExtPay().getUser(), LICENSE_FETCH_TIMEOUT_MS);
    // A purchase that completed while this request was in flight has already been written with
    // a newer verifiedAt. Never let this response downgrade it — that is the "I paid and it
    // locked itself again" report. Such a stamp was written between startedAt and now, so it
    // cannot lie ahead of the clock: one that does (up to LICENSE_FUTURE_SKEW_MS survives
    // loadLicense) is not a newer purchase, and keeping it here would outlive every unpaid answer.
    if (!user.paid) {
      const now = await loadLicense();
      if (now.paid && now.verifiedAt != null && now.verifiedAt >= startedAt && now.verifiedAt <= Date.now()) {
        return { license: now, reached: true };
      }
    }
    const next: LicenseState = {
      paid: !!user.paid,
      provider: 'extensionpay',
      verifiedAt: Date.now(),
      email: user.email ?? undefined,
    };
    await saveLicense(next);
    return { license: next, reached: true };
  } catch (e) {
    console.warn('[StampStack] license refresh failed; using cache', e);
    if (cached.paid && isLicenseEffectivelyPaid(cached)) return { license: cached, reached: false };
    if (cached.paid && !isLicenseEffectivelyPaid(cached)) {
      const expired = { ...cached, paid: false };
      await saveLicense(expired);
      return { license: expired, reached: false };
    }
    return { license: cached, reached: false };
  }
}

function extPayMisconfiguredError(action: 'checkout' | 'restore'): string {
  if (isUnpackedInstall()) {
    return (
      `ExtensionPay is not configured — cannot open ${action}. ` +
      'Set EXTPAY_EXTENSION_ID_TRACKED (or extpay-config.local.ts), or use Dev unlock for local testing.'
    );
  }
  return (
    `Purchase ${action} is temporarily unavailable. ` +
    'Try again later, or use Restore purchase from Options if you already paid.'
  );
}

/**
 * Why a purchase page could not open, as a code the popup and Options translate
 * (popup_error_<code>); `error` stays English, for the console and English pages.
 */
export type PurchaseErrorCode = 'network' | 'unconfigured' | 'provider';

export interface PurchaseResult {
  ok: boolean;
  error?: string;
  code?: PurchaseErrorCode;
}

/** A fetch that never reached the server (offline, DNS, a blocked request), as Chrome reports it. */
function isNetworkFailure(e: unknown): boolean {
  const text = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /Failed to fetch|NetworkError|network|ERR_INTERNET|ERR_NAME_NOT_RESOLVED|timed? ?out/i.test(text);
}

export async function openCheckout(): Promise<PurchaseResult> {
  if (!isExtPayActive()) {
    return { ok: false, code: 'unconfigured', error: extPayMisconfiguredError('checkout') };
  }
  try {
    void markCheckoutPending();
    await getExtPay().openPaymentPage();
    return { ok: true };
  } catch (e) {
    console.error('[StampStack] openCheckout failed', e);
    const detail = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      code: isNetworkFailure(e) ? 'network' : 'provider',
      error: `Checkout failed (${detail}). Confirm the ExtensionPay project is linked to the Chrome Web Store item.`,
    };
  }
}

export async function openRestore(): Promise<PurchaseResult> {
  if (!isExtPayActive()) {
    return { ok: false, code: 'unconfigured', error: extPayMisconfiguredError('restore') };
  }
  try {
    void markCheckoutPending();
    await getExtPay().openLoginPage();
    return { ok: true };
  } catch (e) {
    console.error('[StampStack] openRestore failed', e);
    const detail = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      code: isNetworkFailure(e) ? 'network' : 'provider',
      error: `Restore failed (${detail}). Use the email from your ExtensionPay / Stripe receipt.`,
    };
  }
}

/**
 * Dev-only unlock for unpacked (non-store) builds.
 * Sets paid cache so dark-mode registration can be tested without ExtensionPay.
 */
export async function devUnlock(): Promise<{ ok: boolean; error?: string; license?: LicenseState }> {
  if (!isUnpackedInstall()) {
    return { ok: false, error: 'Dev unlock is only available for unpacked installs.' };
  }
  const license: LicenseState = {
    paid: true,
    provider: 'none',
    verifiedAt: Date.now(),
    email: undefined,
  };
  await saveLicense(license);
  return { ok: true, license };
}

/**
 * Unpacked testing helper: ensure a paid license cache exists so dark mode is
 * usable without ExtensionPay. No-op for packaged CWS builds.
 */
export async function ensureUnpackedTestLicense(): Promise<LicenseState> {
  const current = await loadLicense();
  if (!isUnpackedInstall()) return current;
  if (isLicenseEffectivelyPaid(current)) return current;
  const unlocked = await devUnlock();
  return unlocked.license ?? current;
}

export { isLicenseEffectivelyPaid };
