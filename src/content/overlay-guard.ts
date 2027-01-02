// Pop-up ad overlay guard: the DOM half. Scoring lives in src/shared/overlay-guard.ts.
//
// Two places these ads show up:
//  - a third-party ad frame whose whole document is the template. The frame's own copy of this
//    script blanks its document and tells its parent with postMessage; the parent's copy finds
//    the <iframe> whose contentWindow sent it and hides it, plus a backdrop the loader wrapped
//    around it. The parent cannot look inside a cross-origin frame, so the frame has to judge.
//  - the same template appended straight to a page (no frame): a small body/html child.
//
// The worker decides whether the guard runs here (cosmetic:get's `overlayGuard`), against the
// top page, so Pause, the allowlist, the "element hiding off" repair step and the setting all
// switch it off. Until that answer arrives a frame's report is held, not acted on.

import {
  FRAME_SCAN_MAX_ELEMENTS,
  INJECTED_MAX_ELEMENTS,
  OVERLAY_MESSAGE_TAG,
  collapseText,
  hasChatBait,
  isAdBadgeText,
  isCloseAdText,
  isCloseButtonId,
  isMaxZ,
  isOverlayMessage,
  isOverlayNonce,
  isThirdPartyFrame,
  isTrackerUrl,
  scoreFrame,
  scoreInjected,
  type FrameFeatures,
} from '../shared/overlay-guard.js';
import { frameScope } from '../shared/frame-scope.js';
import type { Message } from '../shared/types.js';
import { reportGuardHit } from './guard-relay.js';

type GuardState = 'unknown' | 'on' | 'off';

let state: GuardState = 'unknown';
/** Authoritative top-level host from CosmeticResponse (for cross-origin subframes on Firefox). */
let workerTopHost: string | null = null;
/** Authenticated frames that reported before the worker's answer came (bounded). */
const pending: MessageEventSource[] = [];
/** One-time nonces authorized by the SW over chrome.runtime.onMessage (bounded). */
const authorizedNonces = new Set<string>();
/** Consumed nonces: prevents replay or duplicate delivery from hiding or reporting twice. */
const consumedNonces = new Set<string>();
/** Unverified postMessages waiting briefly in case postMessage beat SW's overlay:allow. */
const unverifiedPending = new Map<string, MessageEventSource>();
const MAX_NONCE_MEMORY = 32;
const MAX_CONSUMED_MEMORY = 64;
const MAX_UNVERIFIED_PENDING = 16;
/** What the guard hid, with the inline style it had, so switching off can put it back. */
const hidden = new Map<HTMLElement, string | null>();

let listening = false;
let observer: MutationObserver | null = null;
let scanTimer: ReturnType<typeof setTimeout> | null = null;
let followUpTimer: ReturnType<typeof setTimeout> | null = null;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let frameDone = false;

/** Top pages keep watching for a late injection a while longer than frames do. */
const WATCH_MS_TOP = 3 * 60_000;
const WATCH_MS_FRAME = 30_000;
const SCAN_THROTTLE_MS = 300;
const FOLLOW_UP_MS = 2000;
const CLOSE_AD_HINT = /close\s+ad/i;

function hideEl(el: HTMLElement): void {
  if (hidden.has(el)) return;
  hidden.set(el, el.getAttribute('style'));
  el.style.setProperty('display', 'none', 'important');
}

function restoreAll(): void {
  for (const [el, style] of hidden) {
    try {
      if (style === null) el.removeAttribute('style');
      else el.setAttribute('style', style);
    } catch {
      /* detached */
    }
  }
  hidden.clear();
}

/** Elements the guard hid in this document (the page report counts them). */
export function overlayHiddenElements(): Element[] {
  return [...hidden.keys()].filter((el) => el.isConnected && el !== document.documentElement);
}

// ---------------------------------------------------------------------------
// Measuring
// ---------------------------------------------------------------------------

const POSITIONED = new Set(['fixed', 'absolute', 'sticky']);
const NON_FIELD_INPUTS = new Set(['hidden', 'button', 'submit', 'reset', 'image']);

function styleOf(el: Element): CSSStyleDeclaration | null {
  try {
    return getComputedStyle(el);
  } catch {
    return null;
  }
}

function isFormField(el: Element): boolean {
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    return !NON_FIELD_INPUTS.has(((el as HTMLInputElement).type || 'text').toLowerCase());
  }
  return (el as HTMLElement).isContentEditable === true && el.parentElement?.isContentEditable !== true;
}

/** Short own text only: a container's text is everything under it. */
function shortText(el: Element, max: number): string | null {
  const t = el.textContent ?? '';
  return t.length <= max * 3 ? collapseText(t) : null;
}

function isAdBadge(el: Element, cs: CSSStyleDeclaration): boolean {
  if (!POSITIONED.has(cs.position) || !isAdBadgeText(shortText(el, 13))) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.width <= 150 && r.height <= 60;
}

function isHiddenTracker(el: Element, cs: CSSStyleDeclaration): boolean {
  if (el.tagName !== 'IMG') return false;
  const invisible = cs.display === 'none' || cs.visibility === 'hidden' || el.getBoundingClientRect().width <= 1;
  return invisible && isTrackerUrl(el.getAttribute('src'));
}

function measureFrame(els: Element[], thirdParty: boolean): FrameFeatures {
  const f: FrameFeatures = {
    thirdParty,
    elementCount: els.length,
    closeAdText: false,
    closeBtnId: false,
    adBadge: false,
    maxZ: false,
    pointerCover: false,
    hiddenTracker: false,
    chatBait: hasChatBait((document.body?.textContent ?? '').slice(0, 2000)),
    formFields: document.designMode === 'on',
  };
  const body = document.body;
  const viewport = Math.max(1, innerWidth * innerHeight);
  for (const el of els) {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'HEAD' || tag === 'META' || tag === 'LINK') continue;
    if (isFormField(el)) f.formFields = true;
    if (isCloseButtonId(el.id)) f.closeBtnId = true;
    if (!f.closeAdText && isCloseAdText(shortText(el, 16))) f.closeAdText = true;
    const cs = styleOf(el);
    if (!cs) continue;
    if (POSITIONED.has(cs.position) && isMaxZ(cs.zIndex)) f.maxZ = true;
    if (!f.adBadge && isAdBadge(el, cs)) f.adBadge = true;
    if (!f.hiddenTracker && isHiddenTracker(el, cs)) f.hiddenTracker = true;
    if (!f.pointerCover && cs.cursor === 'pointer') {
      if (el === body || el === document.documentElement) f.pointerCover = true;
      else if (el.parentElement === body || el.parentElement?.parentElement === body) {
        const r = el.getBoundingClientRect();
        if (r.width * r.height >= viewport * 0.5) f.pointerCover = true;
      }
    }
  }
  return f;
}

function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The whole-frame check, for a third-party subframe. True once it blanked the frame. */
function scanFrame(thirdParty: boolean): boolean {
  if (frameDone || !thirdParty || !document.body) return false;
  const all = document.getElementsByTagName('*');
  if (all.length > FRAME_SCAN_MAX_ELEMENTS) return false;
  if (!CLOSE_AD_HINT.test(document.body.textContent ?? '')) return false;
  if (!scoreFrame(measureFrame(Array.from(all), thirdParty)).block) return false;
  frameDone = true;
  hideEl(document.documentElement);
  // The frame names itself: its own host is what the learned blocklist may take (the worker
  // checks it against the sender's URL). The parent's report counts the overlay.
  const own = location.hostname.toLowerCase();
  if (own) reportGuardHit('overlay', own, true);
  if (window.parent !== window) {
    // Authenticate the frame-to-parent signal through the extension-only SW channel with a
    // one-time cryptographic nonce so untrusted iframes cannot forge overlay hits via postMessage.
    const nonce = makeNonce();
    try {
      void Promise.resolve(
        chrome.runtime.sendMessage({ type: 'overlay:frame', nonce } satisfies Message),
      )
        .then((res) => {
          if (!(res as { ok?: boolean } | null)?.ok) return;
          try {
            if (window.parent !== window) {
              window.parent.postMessage({ tag: OVERLAY_MESSAGE_TAG, v: 1, nonce }, '*');
            }
          } catch {
            /* parent gone */
          }
        })
        .catch(() => {
          /* worker unreachable or orphaned */
        });
    } catch {
      /* orphaned after an update */
    }
  }
  return true;
}

/** A page-level candidate: a small direct child of body or html carrying the template. */
function judgeInjected(root: HTMLElement): boolean {
  // Size first (a live collection's length is cheap): a site shell is never the candidate.
  const live = root.getElementsByTagName('*');
  if (live.length > INJECTED_MAX_ELEMENTS) return false;
  const text = root.textContent ?? '';
  if (!CLOSE_AD_HINT.test(text)) return false;
  const els = [root, ...Array.from(live)];
  let closeAdText = false;
  let adBadge = false;
  let maxZ = false;
  let fixed = false;
  let formFields = false;
  for (const el of els) {
    if (isFormField(el)) formFields = true;
    if (!closeAdText && isCloseAdText(shortText(el, 16))) closeAdText = true;
    const cs = styleOf(el);
    if (!cs) continue;
    if (cs.position === 'fixed') fixed = true;
    if (POSITIONED.has(cs.position) && isMaxZ(cs.zIndex)) maxZ = true;
    if (!adBadge && isAdBadge(el, cs)) adBadge = true;
  }
  return scoreInjected({
    closeAdText,
    adBadge,
    maxZ,
    fixed,
    formFields,
    elementCount: live.length,
    textLength: collapseText(text).length,
  }).block;
}

function scanInjected(): void {
  const roots: Element[] = [];
  if (document.body) roots.push(...Array.from(document.body.children));
  for (const el of Array.from(document.documentElement?.children ?? [])) {
    if (el !== document.body && el !== document.head) roots.push(el);
  }
  for (const el of roots) {
    if (!(el instanceof HTMLElement) || hidden.has(el)) continue;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || el.tagName === 'IFRAME') continue;
    if (judgeInjected(el)) {
      hideEl(el);
      reportGuardHit('overlay');
    }
  }
}

// ---------------------------------------------------------------------------
// Parent side: hide the frame that reported itself
// ---------------------------------------------------------------------------

function isMaxZFixed(el: Element): boolean {
  const cs = styleOf(el);
  return !!cs && cs.position === 'fixed' && isMaxZ(cs.zIndex);
}

/** Nothing but the frame (and maybe a bare "×"): a wrapper the loader put around it. */
function onlyWrapsFrame(el: Element): boolean {
  return el.getElementsByTagName('*').length <= 6 && collapseText(el.textContent).length <= 20;
}

/** A pure dimming layer: fixed, max z, most of the viewport, no content of its own. */
function isEmptyBackdrop(el: Element): boolean {
  if (el.childElementCount || collapseText(el.textContent) || !isMaxZFixed(el)) return false;
  const r = el.getBoundingClientRect();
  return r.width * r.height >= innerWidth * innerHeight * 0.8;
}

function frameHost(frame: HTMLElement): string | undefined {
  try {
    const src = frame.getAttribute('src');
    return src ? new URL(src, document.baseURI).hostname.toLowerCase() || undefined : undefined;
  } catch {
    return undefined;
  }
}

function hideReportedFrame(source: MessageEventSource): void {
  let frame: HTMLElement | null = null;
  for (const f of Array.from(document.querySelectorAll('iframe, frame'))) {
    if ((f as HTMLIFrameElement).contentWindow === source) {
      frame = f as HTMLElement;
      break;
    }
  }
  if (!frame) return;
  let target: HTMLElement = frame;
  // Climb through max-z fixed wrappers that hold nothing else, never to body/html.
  for (let p = frame.parentElement, depth = 0; p && depth < 4; p = p.parentElement, depth++) {
    if (p === document.body || p === document.documentElement) break;
    if (!onlyWrapsFrame(p)) break;
    if (isMaxZFixed(p)) target = p;
  }
  if (hidden.has(frame) || hidden.has(target)) return;
  hideEl(target);
  reportGuardHit('overlay', frameHost(frame));
  const parent = target.parentElement;
  if (parent) {
    for (const sib of Array.from(parent.children)) {
      if (sib !== target && sib instanceof HTMLElement && isEmptyBackdrop(sib)) hideEl(sib);
    }
  }
}

function rememberConsumed(nonce: string): void {
  consumedNonces.add(nonce);
  if (consumedNonces.size > MAX_CONSUMED_MEMORY) {
    consumedNonces.delete(consumedNonces.values().next().value as string);
  }
}

function deliverAuthenticatedFrame(source: MessageEventSource): void {
  if (state === 'off') return;
  if (state === 'unknown') {
    if (pending.length < 8 && !pending.includes(source)) pending.push(source);
    return;
  }
  hideReportedFrame(source);
}

function authorizeOverlayNonce(nonce: string): void {
  if (state === 'off' || consumedNonces.has(nonce)) return;
  const waiting = unverifiedPending.get(nonce);
  if (waiting) {
    unverifiedPending.delete(nonce);
    rememberConsumed(nonce);
    deliverAuthenticatedFrame(waiting);
    return;
  }
  authorizedNonces.add(nonce);
  if (authorizedNonces.size > MAX_NONCE_MEMORY) {
    authorizedNonces.delete(authorizedNonces.values().next().value as string);
  }
}

function onRuntimeMessage(
  msg: unknown,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (r: unknown) => void,
): undefined {
  const m = msg as { type?: unknown; nonce?: unknown } | null;
  if (m?.type !== 'overlay:allow' || !isOverlayNonce(m.nonce)) return undefined;
  authorizeOverlayNonce(m.nonce);
  if (window === window.top) sendResponse({ ok: true });
  return undefined;
}

function onMessage(e: MessageEvent): void {
  if (!e.source || e.source === window || !isOverlayMessage(e.data)) return;
  if (state === 'off') return;
  const { nonce } = e.data;
  if (consumedNonces.has(nonce)) return;
  if (authorizedNonces.has(nonce)) {
    authorizedNonces.delete(nonce);
    rememberConsumed(nonce);
    deliverAuthenticatedFrame(e.source);
    return;
  }
  if (!unverifiedPending.has(nonce)) {
    if (unverifiedPending.size >= MAX_UNVERIFIED_PENDING) {
      unverifiedPending.delete(unverifiedPending.keys().next().value as string);
    }
    unverifiedPending.set(nonce, e.source);
  }
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

/** Listen for frames' reports from the start; they are held until the worker answers. */
export function listenForOverlayReports(): () => void {
  if (!listening) {
    listening = true;
    window.addEventListener('message', onMessage, true);
    try {
      chrome.runtime?.onMessage?.addListener(onRuntimeMessage);
    } catch {
      /* runtime unavailable */
    }
  }
  return () => {
    window.removeEventListener('message', onMessage, true);
    try {
      chrome.runtime?.onMessage?.removeListener(onRuntimeMessage);
    } catch {
      /* runtime unavailable */
    }
    listening = false;
    setOverlayGuard(false);
  };
}

function scanNow(): void {
  scanTimer = null;
  if (state !== 'on') return;
  const scope = frameScope();
  const topHost = scope.top || workerTopHost;
  const thirdParty = !scope.isTop && isThirdPartyFrame(scope.host, topHost);
  if (scanFrame(thirdParty)) {
    stopWatching();
    return;
  }
  scanInjected();
}

function scheduleScan(): void {
  if (scanTimer === null) scanTimer = setTimeout(scanNow, SCAN_THROTTLE_MS);
  if (followUpTimer !== null) clearTimeout(followUpTimer);
  // Templates are often appended empty and filled a moment later.
  followUpTimer = setTimeout(() => {
    followUpTimer = null;
    if (scanTimer === null) scanTimer = setTimeout(scanNow, SCAN_THROTTLE_MS);
  }, FOLLOW_UP_MS);
}

function observe(): void {
  if (observer) return;
  observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.addedNodes.length) {
        scheduleScan();
        return;
      }
    }
  });
  const attach = (): void => {
    if (!observer) return;
    // Direct children only: injected overlays are appended to body or html, and a subtree
    // observer on a busy page would run on every render.
    observer.observe(document.documentElement, { childList: true });
    if (document.body) observer.observe(document.body, { childList: true });
  };
  attach();
  if (!document.body) document.addEventListener('DOMContentLoaded', attach, { once: true });
}

function stopWatching(): void {
  observer?.disconnect();
  observer = null;
  for (const t of [scanTimer, followUpTimer, stopTimer]) if (t !== null) clearTimeout(t);
  scanTimer = followUpTimer = stopTimer = null;
  document.removeEventListener('DOMContentLoaded', scheduleScan);
  window.removeEventListener('load', scheduleScan);
}

/** The worker's answer for this page: run the guard, or stop and put back what it hid. */
export function setOverlayGuard(on: boolean, topHost?: string | null): void {
  const nextTop = typeof topHost === 'string' && topHost ? topHost.toLowerCase() : null;
  if (on) {
    const topChanged = nextTop !== null && nextTop !== workerTopHost;
    if (nextTop !== null) workerTopHost = nextTop;
    if (state === 'on') {
      if (topChanged && !frameDone && document.documentElement) scheduleScan();
      return;
    }
    state = 'on';
    for (const src of pending.splice(0)) hideReportedFrame(src);
    if (!document.documentElement) return;
    observe();
    document.addEventListener('DOMContentLoaded', scheduleScan);
    window.addEventListener('load', scheduleScan);
    scheduleScan();
    stopTimer = setTimeout(stopWatching, window === window.top ? WATCH_MS_TOP : WATCH_MS_FRAME);
    return;
  }
  state = 'off';
  workerTopHost = null;
  pending.length = 0;
  authorizedNonces.clear();
  unverifiedPending.clear();
  frameDone = false;
  stopWatching();
  restoreAll();
}
