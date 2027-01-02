// Behaviour guards for shady pages: the deciding half (pure, unit-tested in
// test/page-guard.test.mjs). The MAIN-world script (src/content/page-guard.ts) measures the page
// and asks these functions; the ISOLATED relay (src/content/guard-relay.ts) and the worker share
// the hit vocabulary.
//
// No lists are involved: pop-under networks, click traps and notification-spam prompts rotate
// domains faster than lists follow, but the behaviour is the same everywhere: a window opened
// from a catch-all click listener, a transparent full-page layer that eats the first click, a
// permission prompt nobody asked for. Every rule leans towards letting things through: a missed
// pop-under costs one tab, a blocked login popup costs the user the site.

import { registrableDomainGuess } from './hostname.js';

export type GuardKind = 'overlay' | 'popup' | 'clickjack' | 'notification';
export const GUARD_KINDS: readonly GuardKind[] = ['overlay', 'popup', 'clickjack', 'notification'];

export function isGuardKind(x: unknown): x is GuardKind {
  return typeof x === 'string' && (GUARD_KINDS as readonly string[]).includes(x);
}

export type GuardHitCounts = Record<GuardKind, number>;

export function emptyGuardHitCounts(): GuardHitCounts {
  return { overlay: 0, popup: 0, clickjack: 0, notification: 0 };
}

// ---------------------------------------------------------------------------
// MAIN ↔ ISOLATED hand-off
// ---------------------------------------------------------------------------
// A MAIN-world script cannot reach chrome.runtime, so hits travel as DOM events to the content
// script. The event names carry a random token so the page cannot forge hits or switch the
// guard off. The token crosses once, before the parser has built anything, which is before any
// page script can listen: the MAIN script announces it (hello), and answers one ping from a
// content script that started after it. Afterwards both sides ignore the public names.

export const GUARD_HELLO_EVENT = 'stampstack:page-guard-hello';
export const GUARD_PING_EVENT = 'stampstack:page-guard-ping';

export function guardHitEvent(token: string): string {
  return `stampstack:pg-${token}`;
}

export function guardCtlEvent(token: string): string {
  return `stampstack:pg-${token}-ctl`;
}

export function isGuardToken(x: unknown): x is string {
  return typeof x === 'string' && /^[0-9a-f]{32}$/.test(x);
}

/** Content script → MAIN: switches and news from the ISOLATED world. */
export interface GuardCtl {
  /** The content script holds the token: stop answering pings. */
  ack?: boolean;
  popups?: boolean;
  notifications?: boolean;
  /** Authoritative top-level host from the service worker (needed on Firefox without ancestorOrigins). */
  topHost?: string;
  /** Another guard (the overlay guard) fired on this page. */
  fired?: boolean;
}

export interface GuardHit {
  kind: GuardKind;
  offenderHost?: string;
  learnable?: boolean;
}

const HOST_RE = /^[a-z0-9.-]{1,253}$/;

/** A hit as the relay or the worker received it, or null when it is not one. */
export function parseGuardHit(raw: unknown): GuardHit | null {
  let v = raw;
  if (typeof v === 'string') {
    if (v.length > 600) return null;
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!v || typeof v !== 'object') return null;
  const o = v as { kind?: unknown; offenderHost?: unknown; learnable?: unknown };
  if (!isGuardKind(o.kind)) return null;
  const host = typeof o.offenderHost === 'string' ? o.offenderHost.trim().toLowerCase() : '';
  const learnable = o.learnable === false ? { learnable: false } : {};
  return HOST_RE.test(host) && host.includes('.')
    ? { kind: o.kind, offenderHost: host, ...learnable }
    : { kind: o.kind, ...learnable };
}

// ---------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------

export function siteOf(host: string | null | undefined): string {
  return host ? registrableDomainGuess(host) : '';
}

/** Host of an absolute http(s) URL, '' otherwise (about:blank, javascript:, junk). */
export function httpHostOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : '';
  } catch {
    return '';
  }
}

/** `url` belongs to the same site as one of `hosts` (the frame and its top page). */
export function sameSiteAsAny(url: string, hosts: (string | null | undefined)[]): boolean {
  const site = siteOf(httpHostOf(url));
  return !!site && hosts.some((h) => !!h && siteOf(h) === site);
}

// ---------------------------------------------------------------------------
// Pop-unders
// ---------------------------------------------------------------------------

/**
 * What the user's last trusted click landed on.
 *  - control: a button, form control, label, [role=button], [onclick], or a link going nowhere
 *    (`#`, `javascript:`): things that legitimately open login, payment and share windows;
 *  - link: a link with a real destination (`href`);
 *  - pointer: something styled clickable (cursor: pointer) that is not a full-page layer;
 *  - plain: text, images, empty space.
 */
export type TargetKind = 'control' | 'link' | 'pointer' | 'plain';

export interface ClickInfo {
  kind: TargetKind;
  /** The link's absolute href, for kind 'link'. */
  href?: string;
  /** The click hit a transparent full-page layer (a click trap). */
  fullPageLayer: boolean;
}

/**
 * Where the listener calling window.open sits: on window, document, html, body or a full-page
 * element (a catch-all, the pop-under pattern), on a specific element, or unknown (no event
 * being dispatched: a timer or a promise after the click).
 */
export type ListenerScope = 'root' | 'element' | 'unknown';

export interface PopupContext {
  /** navigator.userActivation.isActive (or a trusted input in the last few seconds). */
  activation: boolean;
  /** This frame belongs to another site than the top page. */
  crossSiteFrame: boolean;
  /** A trusted click or key press happened in this frame within the activation window. */
  clickedHere: boolean;
  click: ClickInfo | null;
  listener: ListenerScope;
  /** The event being dispatched had its default action prevented (a JS-handled link). */
  defaultPrevented: boolean;
  /** The URL to open, absolute; '' for about:blank / none. */
  url: string;
  /** The frame's host and the top page's. */
  pageHosts: (string | null | undefined)[];
}

export interface PopupVerdict {
  allow: boolean;
  reason: string;
  /** The click landed on a full-page layer: hide it too. */
  trap?: boolean;
}

/** Identity providers' sign-in pages: host, and the path prefix that is the auth flow. */
const SIGN_IN_PAGES: readonly (readonly [string, RegExp])[] = [
  ['accounts.google.com', /^\/(?:o\/oauth2|signin|ServiceLogin|gsi)\b/i],
  ['appleid.apple.com', /^\/auth\//i],
  ['login.microsoftonline.com', /^\//],
  ['login.live.com', /^\//],
  ['www.facebook.com', /^\/(?:v[\d.]+\/)?dialog\/oauth\b/i],
  ['m.facebook.com', /^\/(?:v[\d.]+\/)?dialog\/oauth\b/i],
  ['github.com', /^\/login\/oauth\//i],
  ['twitter.com', /^\/i\/oauth2\//i],
  ['x.com', /^\/i\/oauth2\//i],
  ['discord.com', /^\/(?:api\/)?oauth2\//i],
];

/**
 * A sign-in window ("Sign in with Google…"): a known identity provider's auth page, or any https
 * OAuth authorize URL (an auth path carrying client_id and redirect_uri). Sites often open these
 * from a page-wide click handler, the same shape as a pop-under, so this is checked first.
 */
export function isSignInPopupUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (SIGN_IN_PAGES.some(([h, path]) => host === h && path.test(u.pathname))) return true;
  return (
    /\/(?:oauth2?|authorize|auth)(?:\/|$)/i.test(u.pathname) &&
    u.searchParams.has('client_id') &&
    u.searchParams.has('redirect_uri')
  );
}

export function judgePopup(c: PopupContext): PopupVerdict {
  // Chrome's own popup blocker covers this in most places; a page granted popups does not.
  if (!c.activation) return { allow: false, reason: 'no-activation' };
  // Activation propagates up to ancestors only, so a third-party frame that was not clicked
  // can only be riding someone else's gesture.
  if (c.crossSiteFrame && !c.clickedHere) return { allow: false, reason: 'frame-not-clicked' };
  const click = c.click;
  if (click?.fullPageLayer) return { allow: false, reason: 'layer', trap: true };
  if (c.url && sameSiteAsAny(c.url, c.pageHosts)) return { allow: true, reason: 'same-site' };
  // Owner decision 2026-12-15: a real click may open a sign-in window whatever handles the click.
  if (c.url && isSignInPopupUrl(c.url)) return { allow: true, reason: 'sign-in' };
  // Activation without a click we saw (a key press on a focused control, an extension): lenient.
  if (!click) return { allow: true, reason: 'no-click-seen' };
  switch (click.kind) {
    case 'control':
      return { allow: true, reason: 'control' };
    case 'link': {
      const hrefSite = siteOf(httpHostOf(click.href));
      if (hrefSite && hrefSite === siteOf(httpHostOf(c.url))) return { allow: true, reason: 'link-target' };
      if (c.defaultPrevented) return { allow: true, reason: 'link-handled' };
      if (c.listener === 'element') return { allow: true, reason: 'link-listener' };
      return { allow: false, reason: 'link-hijack' };
    }
    case 'pointer':
      // A styled widget (a React div "Sign in with…") is fine unless a catch-all opened this.
      if (c.listener === 'root') return { allow: false, reason: 'page-click' };
      return { allow: true, reason: 'pointer' };
    default:
      if (c.listener === 'element') return { allow: true, reason: 'element-listener' };
      return { allow: false, reason: 'page-click' };
  }
}

/** A blocked pop-up arms the navigation check for this long (the tab-under that follows it). */
export const NAV_ARM_MS = 1000;

export interface NavigationContext {
  /** ms since the last blocked pop-up or removed trap; null when none. */
  armedAgoMs: number | null;
  destination: string;
  sameDocument: boolean;
  formSubmission: boolean;
  /** href of the link the user last clicked, if any. */
  clickedHref: string | null;
  pageHosts: (string | null | undefined)[];
}

/** True when the navigation may go ahead. */
export function judgeNavigation(c: NavigationContext): boolean {
  if (c.armedAgoMs === null || c.armedAgoMs < 0 || c.armedAgoMs > NAV_ARM_MS) return true;
  if (c.sameDocument || c.formSubmission) return true;
  if (!httpHostOf(c.destination)) return true;
  if (sameSiteAsAny(c.destination, c.pageHosts)) return true;
  // The link the user clicked still goes where it says.
  if (c.clickedHref && sameUrl(c.clickedHref, c.destination)) return true;
  return false;
}

function sameUrl(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    x.hash = '';
    y.hash = '';
    return x.href === y.href;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Click traps
// ---------------------------------------------------------------------------

/** A layer must cover this much of the viewport to be a trap. */
export const TRAP_COVERAGE_MIN = 0.8;
export const TRAP_OPACITY_MAX = 0.1;
/** Below this, a layer is ordinary page structure, not something fighting to be on top. */
export const TRAP_Z_MIN = 10;

export interface LayerFeatures {
  position: string;
  /** Share of the viewport the element's box covers (0..1). */
  coverage: number;
  /** Effective opacity (the element's and its ancestors', multiplied). */
  opacity: number;
  /** No background colour (alpha 0) and no background image. */
  transparentBg: boolean;
  /** Text, images, video, canvas or SVG of any size inside it. */
  visibleContent: boolean;
  zIndex: number | null;
  /** The element is (or sits in) a link to another site than the page. */
  crossSiteLink: boolean;
}

/**
 * 'link-trap': an invisible full-page link to another site, swallowed on the spot.
 * 'layer': an invisible full-page layer; only acted on when a click on it tries to open a window
 * (an invisible "click outside to close" backdrop under a dropdown looks exactly like this).
 */
export function classifyLayer(f: LayerFeatures): 'link-trap' | 'layer' | null {
  if (f.position !== 'fixed' && f.position !== 'absolute') return null;
  if (!(f.coverage >= TRAP_COVERAGE_MIN)) return null;
  const invisible = f.opacity < TRAP_OPACITY_MAX || (f.transparentBg && !f.visibleContent);
  // Raised above the page: a card's "stretched link" overlay sits at z-index 1 or none.
  if (!invisible || f.zIndex === null || f.zIndex < TRAP_Z_MIN) return null;
  return f.crossSiteLink ? 'link-trap' : 'layer';
}

// ---------------------------------------------------------------------------
// Notification prompts
// ---------------------------------------------------------------------------

export interface NotificationContext {
  permission: string;
  activation: boolean;
  crossSiteFrame: boolean;
  /** Another guard already fired on this page. */
  guardFired: boolean;
}

export function judgeNotification(c: NotificationContext): { allow: boolean; reason: string } {
  // A decision the user already made (granted or denied) is theirs: no prompt shows anyway.
  if (c.permission !== 'default') return { allow: true, reason: 'decided' };
  if (c.crossSiteFrame) return { allow: false, reason: 'frame' };
  if (!c.activation) return { allow: false, reason: 'no-activation' };
  if (c.guardFired) return { allow: false, reason: 'shady-page' };
  return { allow: true, reason: 'asked' };
}
