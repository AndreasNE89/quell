// Pop-up ad overlay guard: the scoring half (pure, unit-tested in test/overlay-guard.test.mjs).
//
// "In-page push" and fake-chat ads ("Erika is typing… Join me!") come from networks that rotate
// throwaway domains faster than any filter list can follow, but reuse one page template: a
// tiny third-party document with a max-z-index card, an "Ad" corner badge, a "Close Ad ×"
// control, a click-anywhere container and a hidden tracking pixel. No single trait is rare on
// the web; several of them together are. The rules below require the distinctive pair
// ("Close Ad" text + a max-z-index element) and then further independent evidence, and they
// stand down on anything with form fields (consent dialogs, logins, real chat composers).
// A missed ad costs one overlay; a false positive hides part of a real site, so every
// threshold leans towards not firing.

import { registrableDomainGuess } from './hostname.js';

/** Overlays fight for the top with z-index at or near 2^31 - 1; ordinary UI stays far below. */
export const MAX_Z_FLOOR = 2_147_483_000;

/** The close control's own text: "Close Ad", "Close ad ×", "close ad x". */
const CLOSE_AD_RE = /^close\s+ad\s*[×x✕✖╳]?$/i;
/** A badge saying nothing but that it is an ad. */
const AD_BADGE_RE = /^(?:ad|ads|advertisement|sponsored)$/i;
/** Fake-chat bait these templates use. Matched only against a frame's short text. */
const CHAT_RE =
  /\bis typing\b|\bjoin me\b|\bsent you (?:a|an|\d+) (?:new )?(?:message|photo|video)s?\b|\b\d+ (?:new|unread) messages?\b/i;

/** The tracking pixel's URL carries the whole impression in its query string. */
export const TRACKER_QUERY_MIN = 200;

/** Ad templates are tiny documents; a real embed (video player, comments) is not. */
export const SMALL_DOM_MAX = 80;
/** Above this many elements a frame is not scanned at all (cheap bail-out for big embeds). */
export const FRAME_SCAN_MAX_ELEMENTS = 400;
/** An injected overlay's subtree must stay this small to be hidden as a whole. */
export const INJECTED_MAX_ELEMENTS = 150;
export const INJECTED_MAX_TEXT = 600;

export function collapseText(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

export function isCloseAdText(text: string | null | undefined): boolean {
  const t = collapseText(text);
  return t.length <= 16 && CLOSE_AD_RE.test(t);
}

export function isAdBadgeText(text: string | null | undefined): boolean {
  const t = collapseText(text);
  return t.length <= 13 && AD_BADGE_RE.test(t);
}

export function hasChatBait(text: string | null | undefined): boolean {
  return CHAT_RE.test(collapseText(text));
}

/** `id="closeBtn"`, `close-btn`, `close_button`. Weak alone: plenty of real modals use it. */
export function isCloseButtonId(id: string | null | undefined): boolean {
  return !!id && /^close[-_]?(?:btn|button)$/i.test(id);
}

export function isMaxZ(zIndex: string | number | null | undefined): boolean {
  const z = typeof zIndex === 'number' ? zIndex : Number.parseInt(String(zIndex ?? ''), 10);
  return Number.isFinite(z) && z >= MAX_Z_FLOOR;
}

/** A pixel URL with a query string long enough to be an impression beacon. */
export function isTrackerUrl(src: string | null | undefined): boolean {
  if (!src) return false;
  const q = src.indexOf('?');
  return q >= 0 && src.length - q - 1 >= TRACKER_QUERY_MIN;
}

/** Frame and top page belong to different sites (eTLD+1 guess). Unknown top = not third-party. */
export function isThirdPartyFrame(frameHost: string, topHost: string | null | undefined): boolean {
  if (!frameHost || !topHost) return false;
  return registrableDomainGuess(frameHost) !== registrableDomainGuess(topHost);
}

/** What the content script measured in a frame document. */
export interface FrameFeatures {
  /** The frame's site differs from the top page's. */
  thirdParty: boolean;
  elementCount: number;
  /** An element whose whole text is "Close Ad" (± a cross). */
  closeAdText: boolean;
  /** An element with id closeBtn / close-btn. */
  closeBtnId: boolean;
  /** A small absolutely/fixed-positioned element whose whole text is "Ad". */
  adBadge: boolean;
  /** A fixed/absolute element with z-index >= MAX_Z_FLOOR. */
  maxZ: boolean;
  /** html/body or a top-level container covering most of the viewport with cursor:pointer. */
  pointerCover: boolean;
  /** A display:none image whose URL has a beacon-sized query string. */
  hiddenTracker: boolean;
  /** Fake-chat phrasing in the document's text. */
  chatBait: boolean;
  /** Visible text fields, selects, textareas or editable regions: never an ad template. */
  formFields: boolean;
}

export interface OverlayVerdict {
  block: boolean;
  /** The signals that held, for tests and debugging. */
  signals: string[];
}

/** Supporting evidence a frame needs on top of the required core. */
export const FRAME_SUPPORT_MIN = 2;

/**
 * A whole third-party frame document is a pop-up ad when:
 *   required: third-party frame, "Close Ad" text, a max-z-index positioned element, no form fields;
 *   and at least FRAME_SUPPORT_MIN of: Ad badge, pointer-covering container, hidden tracker
 *   image, small DOM, fake-chat text, closeBtn id.
 */
export function scoreFrame(f: FrameFeatures): OverlayVerdict {
  const signals: string[] = [];
  if (f.thirdParty) signals.push('third-party');
  if (f.closeAdText) signals.push('close-ad');
  if (f.maxZ) signals.push('max-z');
  const core = f.thirdParty && f.closeAdText && f.maxZ && !f.formFields;
  const support: [boolean, string][] = [
    [f.adBadge, 'ad-badge'],
    [f.pointerCover, 'pointer-cover'],
    [f.hiddenTracker, 'hidden-tracker'],
    [f.elementCount > 0 && f.elementCount < SMALL_DOM_MAX, 'small-dom'],
    [f.chatBait, 'chat-bait'],
    [f.closeBtnId, 'close-btn-id'],
  ];
  let n = 0;
  for (const [on, name] of support) {
    if (on) {
      n++;
      signals.push(name);
    }
  }
  if (f.formFields) signals.push('form-fields');
  return { block: core && n >= FRAME_SUPPORT_MIN, signals };
}

/** What the content script measured for a candidate overlay injected into a page. */
export interface InjectedFeatures {
  closeAdText: boolean;
  adBadge: boolean;
  /** A fixed/absolute element with z-index >= MAX_Z_FLOOR inside the candidate (or itself). */
  maxZ: boolean;
  /** The candidate or something in it is position:fixed (it floats over the page). */
  fixed: boolean;
  formFields: boolean;
  elementCount: number;
  textLength: number;
}

/**
 * An overlay injected straight into a page (no frame) is hidden only when it carries both the
 * "Close Ad" control and an "Ad" badge, floats (fixed) at max z-index, has no form fields, and
 * is small: a site shell that happens to contain those words is never the candidate.
 */
export function scoreInjected(f: InjectedFeatures): OverlayVerdict {
  const signals: string[] = [];
  if (f.closeAdText) signals.push('close-ad');
  if (f.adBadge) signals.push('ad-badge');
  if (f.maxZ) signals.push('max-z');
  if (f.fixed) signals.push('fixed');
  if (f.formFields) signals.push('form-fields');
  const small = f.elementCount <= INJECTED_MAX_ELEMENTS && f.textLength <= INJECTED_MAX_TEXT;
  if (small) signals.push('small');
  return {
    block: f.closeAdText && f.adBadge && f.maxZ && f.fixed && small && !f.formFields,
    signals,
  };
}

/** postMessage payload a blanked ad frame sends to its parent's content script. */
export const OVERLAY_MESSAGE_TAG = 'stampstack:overlay-ad';

const OVERLAY_NONCE_RE = /^[0-9a-f]{32}$/;

export function isOverlayNonce(x: unknown): x is string {
  return typeof x === 'string' && OVERLAY_NONCE_RE.test(x);
}

export interface OverlayMessage {
  tag: typeof OVERLAY_MESSAGE_TAG;
  v: 1;
  nonce: string;
}

export function isOverlayMessage(data: unknown): data is OverlayMessage {
  return (
    !!data &&
    typeof data === 'object' &&
    (data as { tag?: unknown }).tag === OVERLAY_MESSAGE_TAG &&
    (data as { v?: unknown }).v === 1 &&
    isOverlayNonce((data as { nonce?: unknown }).nonce)
  );
}
