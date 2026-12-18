import { BUNDLE_PRICE_LABEL } from './monetization.js';

// Runtime constants. Mirrors scripts/lib/limits.mjs (build side) for the values the
// service worker needs. Kept small and separate so the SW doesn't import build tooling.

/** Dynamic-rule id range reserved for per-site page allowlisting (allowAllRequests) rules. */
export const ALLOWLIST_ID_START = 1_000_000;

/** Exclusive upper bound for allowlist dynamic rule ids (custom rules start here). */
export const ALLOWLIST_ID_END = 2_000_000;

/**
 * Dynamic-rule id bands for strict-mode sites and learned ad domains (src/shared/shady.ts),
 * below the allowlist so neither sync can touch the other's rules.
 */
export const STRICT_ID_START = 100_000;
export const STRICT_ID_END = 110_000;
export const LEARNED_ID_START = 110_000;
export const LEARNED_ID_END = 120_000;

/**
 * Priority for allowlist rules. Must beat every static block/allow priority we emit
 * (compiler caps those at 4000 for `@@ $important`). A large constant leaves headroom.
 */
export const ALLOWLIST_PRIORITY = 1_000_000;

/**
 * chrome.scripting ids — kept as `quell-*` so upgrades unregister the same ids
 * registered by older installs (cosmetic / scriptlet registration is id-keyed).
 */
export const GENERIC_CSS_SCRIPT_ID = 'quell-generic-cosmetic';

/** MAIN-world document_start YouTube ad hooks for top-level YouTube pages (registered only when not paused). */
export const YOUTUBE_SCRIPTLETS_SCRIPT_ID = 'quell-scriptlets-youtube';

/** The same hooks for YouTube embeds (subframes), which follow the page they are embedded in. */
export const YOUTUBE_FRAME_SCRIPTLETS_SCRIPT_ID = 'quell-scriptlets-youtube-frames';

/**
 * MAIN-world behaviour guards (pop-unders, click traps, notification prompts) for every frame.
 * Registered while either of their switches is on and not paused.
 */
export const PAGE_GUARD_SCRIPT_ID = 'quell-page-guard';

/** Legacy id — unregistered on sync so older builds don't double-inject. */
export const SCRIPTLETS_SCRIPT_ID = 'quell-scriptlets';

/**
 * Paid dark-mode CSS registration ids — `quell-*` for upgrade safety
 * (same convention as generic cosmetics / YouTube scriptlets).
 */
export const DARK_MODE_SCRIPT_ID = 'quell-dark-mode';

/** Force-on hosts when global dark mode is off. */
export const DARK_MODE_FORCE_ON_SCRIPT_ID = 'quell-dark-mode-force';

/** Path of the invert dark-mode stylesheet (copied to dist root). */
export const DARK_MODE_CSS_PATH = 'dark-mode.css';

/** Current settings blob in chrome.storage.local. */
export const STORAGE_KEY = 'stampstack.settings';

/** Cached ExtensionPay / license state (sibling to settings). */
export const LICENSE_STORAGE_KEY = 'stampstack.license';

/** Offline grace: honor cached `paid: true` for this long after last verify. */
export const LICENSE_GRACE_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * How far in the future a license `verifiedAt` may lie before it is distrusted. A verify stamped
 * by a clock that was fast and has since been corrected stays usable; a forged stamp years
 * ahead does not keep the grace window open for good, since grace is measured from it and a
 * negative age always passes.
 */
export const LICENSE_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

/**
 * User-facing price for dark mode (matches ExtensionPay plan). "US$", not "$": the plan is
 * charged in US dollars, and in zh_TW a bare "$2" reads as NT$2.
 */
export const DARK_MODE_PRICE_LABEL = BUNDLE_PRICE_LABEL;

/** Where breakage reports go. Same address as the privacy policy's contact. */
export const SUPPORT_EMAIL = 'hakka_kanon@live.no';

/**
 * Pre-rebrand settings keys — migrated once into STORAGE_KEY then removed.
 * Includes short-lived intermediate rename keys from the rebrand process.
 */
export const LEGACY_STORAGE_KEYS = [
  'quell.settings',
  'passblock.settings',
  'blockstack.settings',
] as const;
