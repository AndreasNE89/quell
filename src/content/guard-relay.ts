// The ISOLATED end of the behaviour guards (src/content/page-guard.ts runs in the MAIN world,
// which cannot reach chrome.runtime). Picks up the MAIN script's token once, before the page has
// parsed anything (src/shared/page-guard.ts explains the hand-off), forwards its hits to the
// worker as `guard:hit`, and passes the worker's per-page switches back.
//
// Hits feed a later step (a shady-page mode and a self-learning blocklist), so they are bounded
// here as well as in the worker: a page that trips a guard in a loop must not flood either.

import {
  GUARD_HELLO_EVENT,
  GUARD_PING_EVENT,
  guardCtlEvent,
  guardHitEvent,
  isGuardToken,
  parseGuardHit,
  type GuardCtl,
  type GuardKind,
} from '../shared/page-guard.js';
import { frameScope } from '../shared/frame-scope.js';
import type { Message } from '../shared/types.js';

let token: string | null = null;
/** Authoritative top-level host from CosmeticResponse (for cross-origin subframes on Firefox). */
let knownTopHost: string | null = null;
/** Switches decided before the token arrived. */
let pendingCtl: GuardCtl = {};
let started = false;
let detach: (() => void) | null = null;

/** Per page: hits forwarded at most, and the same kind + offender at most once per window. */
const MAX_HITS_PER_PAGE = 30;
const DEDUPE_MS = 3000;
let sentCount = 0;
const lastSent = new Map<string, number>();

function sendCtl(ctl: GuardCtl): void {
  if (!token) {
    pendingCtl = { ...pendingCtl, ...ctl };
    return;
  }
  try {
    document.dispatchEvent(new CustomEvent(guardCtlEvent(token), { detail: JSON.stringify(ctl) }));
  } catch {
    /* document gone */
  }
}

/**
 * Forward one hit to the worker (rate-limited). `self`: this frame is the offender, reporting
 * its own host (an ad frame the overlay guard blanked); the worker checks it against the URL
 * Chrome gives for the sender and learns from nothing else a page could have written.
 */
export function reportGuardHit(
  kind: GuardKind,
  offenderHost?: string,
  self = false,
  learnable = true,
): void {
  if (sentCount >= MAX_HITS_PER_PAGE) return;
  const key = `${kind}|${offenderHost ?? ''}|${self ? 1 : 0}`;
  const t = Date.now();
  const last = lastSent.get(key);
  if (last !== undefined && t - last < DEDUPE_MS) return;
  lastSent.set(key, t);
  sentCount++;
  const msg: Message = {
    type: 'guard:hit',
    kind,
    topHost: frameScope().top || knownTopHost,
    ...(offenderHost ? { offenderHost } : {}),
    ...(self ? { self: true } : {}),
    ...(learnable === false ? { learnable: false } : {}),
  };
  try {
    void chrome.runtime.sendMessage(msg).catch(() => {});
  } catch {
    /* orphaned after an update */
  }
  // A notification prompt alone does not make a page shady; the others tell the MAIN script.
  if (kind === 'overlay') sendCtl({ fired: true });
}

/**
 * Start listening for the MAIN script. Must run synchronously at document_start: the token is
 * only accepted while the document is still empty.
 */
export function startGuardRelay(): () => void {
  if (started) return detach ?? (() => {});
  started = true;
  const preParse = (): boolean =>
    document.readyState === 'loading' &&
    (!document.documentElement || document.documentElement.childElementCount === 0);

  const onHit = (e: Event): void => {
    const hit = parseGuardHit((e as CustomEvent).detail);
    if (hit) reportGuardHit(hit.kind, hit.offenderHost, false, hit.learnable !== false);
  };
  const onHello = (e: Event): void => {
    const t = (e as CustomEvent).detail;
    if (token || !isGuardToken(t) || !preParse()) return;
    token = t;
    document.removeEventListener(GUARD_HELLO_EVENT, onHello);
    document.removeEventListener('DOMContentLoaded', onDomReady);
    document.addEventListener(guardHitEvent(t), onHit);
    sendCtl({ ack: true, ...pendingCtl });
    pendingCtl = {};
  };
  const onDomReady = (): void => {
    document.removeEventListener(GUARD_HELLO_EVENT, onHello);
  };
  if (document.readyState === 'loading') {
    document.addEventListener(GUARD_HELLO_EVENT, onHello);
    document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
    // The MAIN script may have run first and announced itself to nobody: ask once more.
    // A hello once the parser has started could come from the page (onHello refuses it): where no
    // MAIN script runs (setting off, an excluded host, an about:blank frame) nothing is relayed.
    if (preParse()) document.dispatchEvent(new CustomEvent(GUARD_PING_EVENT));
  }
  detach = () => {
    document.removeEventListener(GUARD_HELLO_EVENT, onHello);
    document.removeEventListener('DOMContentLoaded', onDomReady);
    if (token) document.removeEventListener(guardHitEvent(token), onHit);
  };
  return detach;
}

/** The worker's answer for this page (cosmetic:get's `pageGuards` and authoritative `topHost`). */
export function setPageGuards(
  popups: boolean,
  notifications: boolean,
  topHost?: string | null,
): void {
  if (typeof topHost === 'string' && topHost) knownTopHost = topHost.toLowerCase();
  sendCtl({ popups, notifications, ...(knownTopHost ? { topHost: knownTopHost } : {}) });
}
