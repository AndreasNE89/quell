// YouTube-only UI features (ISOLATED world): sponsored/promoted hide + Shorts block.
// Driven by settings toggles from the popup/options page.

import type { Settings, YoutubeCalmSettings, YoutubeOptionsData } from '../shared/types.js';
import { STORAGE_KEY } from '../shared/constants.js';
import { enabledSponsorCategories } from '../shared/sponsorblock.js';
import { isSiteAllowlisted } from '../shared/site-rules.js';
import { resolveSiteFix, fixDisablesCosmetics, fixDisablesScriptlets } from '../shared/site-fix.js';

const STYLE_ID = 'quell-youtube-features';
const CALM_STYLE_ID = 'stampstack-yt-calm';

const CALM_CSS = [
  'html[data-ss-hide-end-cards="1"] .ytp-ce-element,',
  'html[data-ss-hide-end-cards="1"] .ytp-endscreen-content,',
  'html[data-ss-hide-end-cards="1"] .ytp-cards-teaser,',
  'html[data-ss-hide-end-cards="1"] .ytp-iv-video-content {',
  '  display: none !important;',
  '}',
  'html[data-ss-hide-feed-clutter="1"] #related,',
  'html[data-ss-hide-feed-clutter="1"] ytd-browse[page-subtype="home"] ytd-rich-grid-renderer {',
  '  display: none !important;',
  '}',
].join('\n');

function normalizeCalm(raw: Partial<YoutubeCalmSettings> | undefined): YoutubeCalmSettings {
  return {
    hideEndCards: raw?.hideEndCards === true,
    hideFeedClutter: raw?.hideFeedClutter === true,
  };
}

const SPONSORED_SELECTORS = [
  'ytd-ad-slot-renderer',
  'ytd-banner-promo-renderer',
  'ytd-promoted-sparkles-web-renderer',
  'ytd-promoted-sparkles-text-search-renderer',
  'ytd-promoted-video-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-display-ad-renderer',
  'ytd-action-companion-ad-renderer',
  'ytd-player-legacy-desktop-watch-ads-renderer',
  'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
  'ytd-rich-item-renderer:has(.badge-style-type-ad)',
  'ytd-video-renderer:has(.badge-style-type-ad)',
  'ytd-compact-video-renderer:has(.badge-style-type-ad)',
  'ytd-compact-movie-renderer:has(.badge-style-type-ad)',
  'ytd-watch-next-secondary-results-renderer ytd-promoted-sparkles-web-renderer',
  'ytm-promoted-sparkles-text-search-renderer',
  'ytm-promoted-sparkles-web-renderer',
  '.ytp-ad-module',
  '.ytp-ad-player-overlay',
  '.ytp-ad-overlay-container',
  'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]',
];

/** Keep in sync with common uBO “hide Shorts” lists (YouTube DOM churns often). */
const SHORTS_SELECTORS = [
  // Shelves / sections
  'ytd-rich-shelf-renderer[is-shorts]',
  'ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])',
  'ytd-reel-shelf-renderer',
  'ytd-shorts',
  'ytd-reel-video-renderer',
  'ytd-reel-item-renderer',
  'ytd-rich-grid-slim-media[is-short]',
  'grid-shelf-view-model:has(ytm-shorts-lockup-view-model)',
  'grid-shelf-view-model:has(ytm-shorts-lockup-view-model-v2)',
  'ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model)',
  'ytd-rich-item-renderer:has(ytm-shorts-lockup-view-model-v2)',
  'ytd-rich-item-renderer:has(a[href*="/shorts/"])',
  'ytd-grid-video-renderer:has(a[href*="/shorts/"])',
  'ytd-video-renderer:has(a[href*="/shorts/"])',
  'ytd-video-renderer:has(ytd-thumbnail-overlay-time-status-renderer[overlay-style="SHORTS"])',
  'ytd-rich-item-renderer:has([overlay-style="SHORTS"])',
  'ytd-compact-video-renderer:has(a[href*="/shorts/"])',
  // Nav / chips / tabs
  'ytd-guide-entry-renderer:has(a[title="Shorts"])',
  'ytd-mini-guide-entry-renderer:has(a[title="Shorts"])',
  'ytd-guide-entry-renderer:has(.ytd-guide-entry-renderer[title="Shorts"])',
  'ytd-mini-guide-entry-renderer:has(.ytd-mini-guide-entry-renderer[title="Shorts"])',
  'ytd-mini-guide-entry-renderer:has(a[href*="/shorts"])',
  'a[href="/shorts"]',
  'a[href^="/shorts/"]',
  'a[href^="/shorts?"]',
  'ytd-guide-entry-renderer[aria-label="Shorts"]',
  'ytd-mini-guide-entry-renderer[aria-label="Shorts"]',
  'yt-icon-button[aria-label="Shorts"]',
  'yt-tab-shape[tab-title="Shorts"]',
  'tp-yt-paper-tab:has(div[tab-identifier="FEshorts"])',
  'yt-chip-cloud-chip-renderer:has([aria-label="Shorts"])',
  'ytm-chip-cloud-chip-renderer:has([aria-label="Shorts"])',
  // Mobile
  'ytm-reel-shelf-renderer',
  'ytm-pivot-bar-item-renderer:has(.pivot-shorts)',
  'ytm-rich-section-renderer:has(ytm-reel-shelf-renderer)',
  'ytm-rich-section-renderer:has(ytm-shorts-lockup-view-model)',
  'ytm-shorts-lockup-view-model',
  'ytm-shorts-lockup-view-model-v2',
];

/** GDPR / consent hosts look like *.youtube.com but are not YouTube UI. */
function isConsentHost(hostname: string): boolean {
  return /^(consent|accounts)\./i.test(hostname);
}

export function isYoutubeHost(hostname: string): boolean {
  if (isConsentHost(hostname)) return false;
  return /(^|\.)youtube\.com$|(^|\.)youtube-nocookie\.com$|(^|\.)youtu\.be$|(^|\.)youtubekids\.com$/i.test(
    hostname,
  );
}

function isValidSelector(sel: string): boolean {
  try {
    document.createDocumentFragment().querySelector(sel);
    return true;
  } catch {
    return false;
  }
}

/**
 * Build options from persisted settings (fast path before SW round-trip). Decides the way
 * handleYoutubeGetOptions in the worker does: the same site rules, the same repair step.
 */
export function youtubeOptsFromSettings(
  settings: Partial<Settings>,
  hostname: string,
): YoutubeOptionsData {
  const fix = resolveSiteFix(hostname, settings.siteFixes);
  return {
    paused: !!settings.paused,
    allowlisted: isSiteAllowlisted(hostname, settings.allowlist ?? []),
    cosmeticsOff: fixDisablesCosmetics(fix),
    scriptletsOff: fixDisablesScriptlets(fix),
    youtubeBlockSponsored: settings.youtubeBlockSponsored !== false,
    youtubeBlockShorts: !!settings.youtubeBlockShorts,
    youtubeSponsorBlock: settings.youtubeSponsorBlock !== false,
    ytCalm: normalizeCalm(settings.ytCalm),
    sponsorBlockCategories: enabledSponsorCategories(settings.sponsorBlockCategories),
  };
}

// Cache the built CSS by the only inputs that matter (the two toggles) so the 800ms SPA
// poll doesn't re-run isValidSelector over ~55 selectors and re-serialize every tick.
let cssCache: { key: string; css: string } | null = null;

function buildCss(opts: YoutubeOptionsData): string {
  const key = `${opts.youtubeBlockSponsored ? 1 : 0}${opts.youtubeBlockShorts ? 1 : 0}`;
  if (cssCache && cssCache.key === key) return cssCache.css;
  const chunks: string[] = [];
  if (opts.youtubeBlockSponsored) {
    const sels = SPONSORED_SELECTORS.filter(isValidSelector);
    if (sels.length) chunks.push(`${sels.join(',\n')} { display: none !important; }`);
  }
  if (opts.youtubeBlockShorts) {
    const sels = SHORTS_SELECTORS.filter(isValidSelector);
    if (sels.length) chunks.push(`${sels.join(',\n')} { display: none !important; }`);
  }
  const css = chunks.join('\n');
  cssCache = { key, css };
  return css;
}

function applyStyle(css: string): void {
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!css) {
    el?.remove();
    return;
  }
  // No-op when unchanged: replacing a live <style>'s text node invalidates the stylesheet
  // and forces a style recompute; the 800ms poll would otherwise trigger that every tick.
  if (el && el.textContent === css) return;
  if (!el) {
    el = document.createElement('style');
    el.id = STYLE_ID;
    el.setAttribute('data-quell', 'youtube-features');
    (document.head || document.documentElement).appendChild(el);
  }
  el.textContent = css;
}

function clearYtCalm(): void {
  const root = document.documentElement;
  if (root) {
    delete root.dataset.ssHideEndCards;
    delete root.dataset.ssHideFeedClutter;
  }
  document.getElementById(CALM_STYLE_ID)?.remove();
}

function applyYtCalm(opts: YoutubeOptionsData): void {
  if (!isYoutubeHost(location.hostname) || opts.paused || opts.allowlisted || opts.cosmeticsOff) {
    clearYtCalm();
    return;
  }
  const calm = normalizeCalm(opts.ytCalm);
  const root = document.documentElement;
  if (root) {
    if (calm.hideEndCards) root.dataset.ssHideEndCards = '1';
    else delete root.dataset.ssHideEndCards;
    if (calm.hideFeedClutter) root.dataset.ssHideFeedClutter = '1';
    else delete root.dataset.ssHideFeedClutter;
  }
  if (!calm.hideEndCards && !calm.hideFeedClutter) {
    document.getElementById(CALM_STYLE_ID)?.remove();
    return;
  }
  let el = document.getElementById(CALM_STYLE_ID) as HTMLStyleElement | null;
  if (el && el.textContent === CALM_CSS) return;
  if (!el) {
    el = document.createElement('style');
    el.id = CALM_STYLE_ID;
    el.setAttribute('data-stampstack', 'yt-calm');
    (document.head || document.documentElement).appendChild(el);
  }
  el.textContent = CALM_CSS;
}

/**
 * Listen for `chrome.storage.onChanged` updates on YouTube so Calm-Mode toggles apply
 * immediately without reloading. Returns a teardown function.
 */
export function watchYoutubeCalmStorage(host: string = location.hostname): () => void {
  if (!isYoutubeHost(host)) return () => {};
  try {
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
      if (area !== 'local' || !changes[STORAGE_KEY]) return;
      const next = changes[STORAGE_KEY].newValue as Partial<Settings> | undefined;
      if (!next || typeof next !== 'object') return;
      applyYtCalm(youtubeOptsFromSettings(next, host));
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      try {
        chrome.storage.onChanged.removeListener(onChanged);
      } catch {
        /* context torn down */
      }
    };
  } catch {
    return () => {};
  }
}

function isShortsPath(pathname: string = location.pathname): boolean {
  return /^\/shorts(\/|$)/i.test(pathname);
}

let leavingShorts = false;
let clicksHooked = false;
/** Undoes watchYoutubeSpa and hookShortsClicks (stopYoutubeFeatures). */
const teardown: (() => void)[] = [];

/** The Shorts redirect is a script patch: the repair ladder's second rung switches it off (B32). */
function redirectsShorts(opts: YoutubeOptionsData | null): boolean {
  return !!opts?.youtubeBlockShorts && !opts.paused && !opts.allowlisted && !opts.scriptletsOff;
}

function leaveShortsPage(): void {
  if (!isYoutubeHost(location.hostname) || !isShortsPath()) {
    leavingShorts = false;
    return;
  }
  if (leavingShorts) return;
  leavingShorts = true;
  // If replace is blocked or slow, allow a later poll to retry.
  window.setTimeout(() => {
    leavingShorts = false;
  }, 2000);
  try {
    location.replace(`${location.origin}/`);
  } catch {
    leavingShorts = false;
  }
}

/** A YouTube Shorts page URL (relative ones resolved against this page). */
function isShortsUrl(href: string): boolean {
  try {
    const u = new URL(href, location.href);
    return isYoutubeHost(u.hostname) && isShortsPath(u.pathname);
  } catch {
    return false;
  }
}

/**
 * A click the browser turns into a new tab or window (Ctrl/Cmd/Shift), a download (Alt), or no
 * navigation at all (not the primary button). The tab it opens leaves its Shorts page by itself.
 */
function opensElsewhere(ev: MouseEvent): boolean {
  return ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey;
}

// NOTE: we deliberately do NOT wrap history.pushState/replaceState here. The content script
// runs in the ISOLATED world, so overriding those methods is invisible to YouTube's own
// MAIN-world SPA router — it never fired. SPA Shorts navigations are handled event-driven by
// the yt-navigate-start / yt-navigate-finish listeners (→ leaveShortsPage) in watchYoutubeSpa,
// plus this capture-phase click handler for direct link clicks.
function hookShortsClicks(getOpts: () => YoutubeOptionsData | null): void {
  if (clicksHooked) return;
  clicksHooked = true;

  // A click on a Shorts link goes nowhere. It used to send this tab to the home page with
  // location.replace, whatever the click was: a Ctrl-click meant for a background tab lost the
  // video being watched, and Back skipped over it.
  const onClick = (ev: MouseEvent): void => {
    if (opensElsewhere(ev) || !redirectsShorts(getOpts())) return;
    const t = ev.target;
    if (!(t instanceof Element)) return;
    const href = t.closest('a[href*="/shorts"]')?.getAttribute('href');
    if (!href || !isShortsUrl(href)) return;
    ev.preventDefault();
    ev.stopPropagation();
  };
  // Added on window at document_start, it runs ahead of every click listener YouTube adds.
  window.addEventListener('click', onClick, true);
  teardown.push(() => {
    window.removeEventListener('click', onClick, true);
    clicksHooked = false;
  });
}

/**
 * Apply YouTube sponsored/Shorts features for the current page.
 * Safe to call repeatedly; no-ops off YouTube or when allowlisted/paused. The repair ladder
 * reaches these too (B32): its first rung takes the hide CSS away, its second the redirect.
 */
export function applyYoutubeFeatures(opts: YoutubeOptionsData): void {
  if (!isYoutubeHost(location.hostname) || opts.paused || opts.allowlisted) {
    applyStyle('');
    clearYtCalm();
    leavingShorts = false;
    return;
  }

  applyStyle(opts.cosmeticsOff ? '' : buildCss(opts));
  applyYtCalm(opts);

  if (redirectsShorts(opts)) {
    leaveShortsPage();
  } else {
    leavingShorts = false;
  }
}

/** Watch SPA navigations so Shorts redirects keep working on YouTube. */
export function watchYoutubeSpa(getOpts: () => YoutubeOptionsData | null): void {
  if (!isYoutubeHost(location.hostname)) return;

  hookShortsClicks(getOpts);

  const run = (): void => {
    const opts = getOpts();
    if (!opts) return;
    applyYoutubeFeatures(opts);
  };

  const events = ['yt-navigate-finish', 'yt-navigate-start', 'yt-page-data-updated'];
  for (const e of events) document.addEventListener(e, run, true);
  window.addEventListener('popstate', run);
  // Poll: YouTube sometimes mutates the path without custom events (embeds / partial nav).
  const poll = setInterval(run, 800);
  teardown.push(() => {
    for (const e of events) document.removeEventListener(e, run, true);
    window.removeEventListener('popstate', run);
    clearInterval(poll);
  });
}

/** Stand down for good: an updated extension's content script has taken over this page. */
export function stopYoutubeFeatures(): void {
  for (const undo of teardown.splice(0)) undo();
  applyStyle('');
  clearYtCalm();
  leavingShorts = false;
}
