// Runtime browser detection for Firefox vs Chromium builds.
// Kept separate from pure data modules so Node unit tests stay chrome-free.

import { FIREFOX_BUILD } from './build-flags.js';

/** Pure: whether an extension base URL (`runtime.getURL('')`) is Firefox's. */
export function isFirefoxBaseUrl(base: string): boolean {
  return base.startsWith('moz-extension:');
}

/**
 * True when built for Firefox or running under a `moz-extension://` origin.
 * Returns false in Chromium and in Node tests where `chrome.runtime.getURL` is absent.
 */
export function isFirefox(): boolean {
  if (FIREFOX_BUILD) return true;
  try {
    const runtime = (globalThis as { chrome?: { runtime?: { getURL?: (path: string) => string } } })
      .chrome?.runtime;
    if (typeof runtime?.getURL !== 'function') return false;
    return isFirefoxBaseUrl(String(runtime.getURL('')));
  } catch {
    return false;
  }
}
