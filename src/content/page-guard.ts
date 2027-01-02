// Behaviour guards (MAIN world, document_start, every frame): pop-unders, click traps and
// notification-spam prompts. The decisions live in src/shared/page-guard.ts.
//
// Registered by the worker (syncRegisteredScripts) with the allowlist and the "script patches
// off" repair step excluded, like the YouTube hooks. Those excludes test each frame's own URL,
// so the content script in the frame also passes on the worker's per-page answer (cosmetic:get's
// pageGuards) through the token channel below; until it arrives both guards are on, and a
// permission prompt waits for it briefly.
//
// Everything the page could tamper with later (window.open, dispatchEvent, CustomEvent) is
// captured before any page script runs. Replacements are Proxies of the native functions, so
// they still stringify as native code for pages that check.

import {
  GUARD_HELLO_EVENT,
  GUARD_PING_EVENT,
  classifyLayer,
  guardCtlEvent,
  guardHitEvent,
  httpHostOf,
  judgeNavigation,
  judgeNotification,
  judgePopup,
  sameSiteAsAny,
  siteOf,
  type ClickInfo,
  type GuardCtl,
  type GuardKind,
  type LayerFeatures,
  type ListenerScope,
  type TargetKind,
} from '../shared/page-guard.js';
import { frameScope } from '../shared/frame-scope.js';

(() => {
  const win = window;
  const doc = document;
  if (!doc) return;

  // --- captured natives --------------------------------------------------------------------
  const listen = EventTarget.prototype.addEventListener;
  const dispatch = EventTarget.prototype.dispatchEvent;
  const NativeCustomEvent = CustomEvent;
  const now = Date.now;
  const getStyle = win.getComputedStyle.bind(win);
  const jsonStringify = JSON.stringify;
  const jsonParse = JSON.parse;
  const setTimer = win.setTimeout.bind(win);
  const eventGetter = Object.getOwnPropertyDescriptor(win, 'event')?.get;
  const activationOf = (): boolean | null => {
    try {
      const ua = (navigator as { userActivation?: { isActive: boolean } }).userActivation;
      return ua ? ua.isActive === true : null;
    } catch {
      return null;
    }
  };

  const scope = frameScope();
  let topHost: string | null = scope.top;
  let pageHosts: (string | null)[] = [scope.host, topHost];
  let crossSiteFrame = !scope.isTop && (!topHost || siteOf(scope.host) !== siteOf(topHost));

  // --- state -------------------------------------------------------------------------------
  const features = { popups: true, notifications: true };
  let ctlKnown = false;
  const ctlWaiters: (() => void)[] = [];
  /** A guard fired in this frame, or the content script reported one. */
  let fired = false;
  let armedAt = 0;

  interface LastClick {
    at: number;
    info: ClickInfo;
    layer: HTMLElement | null;
    defaultPrevented: boolean;
    /** Held only across the current dispatch / macrotask turn so stopPropagation() still snapshots defaultPrevented. */
    event: Event | null;
  }
  let lastClick: LastClick | null = null;
  /** Trusted input inside the activation window (Chrome: 5 s). */
  const ACTIVATION_MS = 5000;

  // --- token channel -----------------------------------------------------------------------
  const token = (() => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  })();
  const hitName = guardHitEvent(token);
  const ctlName = guardCtlEvent(token);
  let acked = false;
  /** Nothing parsed yet: no page script can be listening. */
  const preParse = (): boolean => !doc.documentElement || doc.documentElement.childElementCount === 0;
  const hello = (): void => {
    try {
      dispatch.call(doc, new NativeCustomEvent(GUARD_HELLO_EVENT, { detail: token }));
    } catch {
      /* never break the page */
    }
  };
  listen.call(doc, GUARD_PING_EVENT, () => {
    if (!acked && preParse()) hello();
  });
  listen.call(doc, ctlName, (e: Event) => {
    let ctl: GuardCtl;
    try {
      ctl = jsonParse(String((e as CustomEvent).detail)) as GuardCtl;
    } catch {
      return;
    }
    if (ctl.ack) acked = true;
    if (typeof ctl.topHost === 'string' && ctl.topHost) {
      topHost = ctl.topHost.toLowerCase();
      pageHosts = [scope.host, topHost];
      crossSiteFrame = !scope.isTop && siteOf(scope.host) !== siteOf(topHost);
    }
    if (typeof ctl.popups === 'boolean' || typeof ctl.notifications === 'boolean') {
      if (typeof ctl.popups === 'boolean') features.popups = ctl.popups;
      if (typeof ctl.notifications === 'boolean') features.notifications = ctl.notifications;
      ctlKnown = true;
      for (const w of ctlWaiters.splice(0)) w();
    }
    if (ctl.fired) fired = true;
  });
  hello();

  function report(kind: GuardKind, offenderHost?: string, learnable = true): void {
    if (kind !== 'notification') fired = true;
    try {
      dispatch.call(
        doc,
        new NativeCustomEvent(hitName, {
          detail: jsonStringify({
            kind,
            offenderHost: offenderHost || undefined,
            ...(learnable === false ? { learnable: false } : {}),
          }),
        }),
      );
    } catch {
      /* never break the page */
    }
  }

  function waitForCtl(ms: number): Promise<void> {
    if (ctlKnown) return Promise.resolve();
    return new Promise((resolve) => {
      ctlWaiters.push(resolve);
      setTimeout(resolve, ms);
    });
  }

  // --- measuring ---------------------------------------------------------------------------

  const CONTROL_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'SUMMARY', 'OPTION']);
  const CONTROL_ROLES = /^(?:button|link|menuitem|menuitemcheckbox|menuitemradio|tab|checkbox|switch|option|radio)$/i;

  function viewportArea(): number {
    return Math.max(1, win.innerWidth * win.innerHeight);
  }

  function coverage(el: Element): number {
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, win.innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, win.innerHeight) - Math.max(r.top, 0));
    return (w * h) / viewportArea();
  }

  function isFullPage(el: Element): boolean {
    return coverage(el) >= 0.8;
  }

  function absHref(a: Element): string {
    try {
      return new URL(a.getAttribute('href') ?? '', doc.baseURI).href;
    } catch {
      return '';
    }
  }

  /** A link that navigates somewhere (not `#`, `javascript:`, or nothing). */
  function realHref(a: Element): string {
    const raw = (a.getAttribute('href') ?? '').trim();
    if (!raw || raw.startsWith('#') || /^javascript:/i.test(raw)) return '';
    return httpHostOf(absHref(a)) ? absHref(a) : '';
  }

  function isTransparent(color: string): boolean {
    return color === 'transparent' || /rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(color);
  }

  function effectiveOpacity(el: Element): number {
    let o = 1;
    for (let n: Element | null = el; n && n !== doc.documentElement; n = n.parentElement) {
      const v = Number.parseFloat(getStyle(n).opacity);
      if (Number.isFinite(v)) o *= v;
    }
    return o;
  }

  /** Any text or sizeable media inside: stops at the first, so a full-page app root is cheap. */
  function hasVisibleContent(el: Element): boolean {
    const walker = doc.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n: Node | null = walker.currentNode, seen = 0; n && seen < 2000; n = walker.nextNode(), seen++) {
      if (n.nodeType === 3) {
        if ((n.nodeValue ?? '').trim()) return true;
        continue;
      }
      if (MEDIA_TAGS.has((n as Element).tagName)) {
        const r = (n as Element).getBoundingClientRect();
        if (r.width > 2 && r.height > 2) return true;
      }
    }
    return false;
  }
  const MEDIA_TAGS = new Set(['IMG', 'VIDEO', 'CANVAS', 'svg', 'SVG', 'IFRAME', 'PICTURE', 'OBJECT', 'EMBED']);

  function layerFeatures(el: Element, link: Element | null): LayerFeatures {
    const cs = getStyle(el);
    const z = Number.parseInt(cs.zIndex, 10);
    const href = link ? realHref(link) : '';
    const opacity = effectiveOpacity(el);
    const transparentBg = isTransparent(cs.backgroundColor) && cs.backgroundImage === 'none';
    return {
      position: cs.position,
      coverage: coverage(el),
      opacity,
      transparentBg,
      // Only asked when it decides anything: an opaque or coloured layer is visible either way.
      visibleContent: opacity < 0.1 || !transparentBg ? true : hasVisibleContent(el),
      zIndex: Number.isFinite(z) ? z : null,
      crossSiteLink: !!href && !sameSiteAsAny(href, pageHosts),
    };
  }

  /** The positioned full-page box the click landed in (the target or a near ancestor). */
  function layerAround(target: Element): { el: HTMLElement; kind: 'link-trap' | 'layer' } | null {
    let link: Element | null = target.closest('a[href],area[href]');
    for (let n: Element | null = target, depth = 0; n && depth < 4; n = n.parentElement, depth++) {
      if (n === doc.body || n === doc.documentElement) break;
      if (!(n instanceof HTMLElement)) continue;
      const pos = getStyle(n).position;
      if (pos !== 'fixed' && pos !== 'absolute') continue;
      if (!isFullPage(n)) continue;
      // A link wrapping the layer counts as the layer's link.
      link ??= n.closest('a[href],area[href]');
      const kind = classifyLayer(layerFeatures(n, link));
      if (kind) return { el: n, kind };
    }
    return null;
  }

  function classify(
    target: Element,
    around: ReturnType<typeof layerAround>,
  ): { info: ClickInfo; layer: HTMLElement | null } {
    if (around?.kind === 'layer') return { info: { kind: 'plain', fullPageLayer: true }, layer: around.el };
    let kind: TargetKind = 'plain';
    let href: string | undefined;
    let pointer = false;
    for (let n: Element | null = target, depth = 0; n && depth < 12; n = n.parentElement, depth++) {
      if (n === doc.body || n === doc.documentElement) break;
      const tag = n.tagName;
      if (tag === 'A' || tag === 'AREA') {
        const h = realHref(n);
        if (h) {
          kind = 'link';
          href = h;
        } else kind = 'control';
        break;
      }
      if (
        CONTROL_TAGS.has(tag) ||
        CONTROL_ROLES.test(n.getAttribute('role') ?? '') ||
        ((n.hasAttribute('onclick') || (n as HTMLElement).isContentEditable) && !isFullPage(n))
      ) {
        kind = 'control';
        break;
      }
      if (!pointer && depth < 6) {
        try {
          pointer = getStyle(n).cursor === 'pointer' && !isFullPage(n);
        } catch {
          /* detached */
        }
      }
    }
    if (kind === 'plain' && pointer) kind = 'pointer';
    return { info: { kind, ...(href ? { href } : {}), fullPageLayer: false }, layer: null };
  }

  function hide(el: HTMLElement): void {
    try {
      el.style.setProperty('display', 'none', 'important');
      el.style.setProperty('pointer-events', 'none', 'important');
    } catch {
      /* detached */
    }
  }

  // --- trusted input -----------------------------------------------------------------------

  const GESTURE = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick'];

  function onInput(e: Event): void {
    if (!e.isTrusted) return;
    const path = e.composedPath();
    let target = (path[0] ?? e.target) as Element | null;
    if (target && target.nodeType !== 1) target = (target as Node).parentElement;
    if (e.type === 'keydown') {
      const k = (e as KeyboardEvent).key;
      if (k !== 'Enter' && k !== ' ') return;
      target = doc.activeElement;
    }
    if (!target || !(target instanceof Element)) return;
    let trap: ReturnType<typeof layerAround>;
    let c: { info: ClickInfo; layer: HTMLElement | null };
    try {
      trap = layerAround(target);
      c = classify(target, trap);
    } catch {
      return;
    }
    const isClick = e.type === 'click' || e.type === 'auxclick';
    const clickRecord: LastClick = {
      at: now(),
      info: c.info,
      layer: c.layer,
      defaultPrevented: e.defaultPrevented === true,
      event: isClick ? e : null,
    };
    lastClick = clickRecord;
    if (isClick) {
      // Snapshot defaultPrevented after dispatch completes (even if an element listener called
      // e.stopPropagation() so onClickBubble never ran) and immediately release the event ref.
      setTimer(() => {
        if (clickRecord.event?.defaultPrevented) clickRecord.defaultPrevented = true;
        clickRecord.event = null;
      }, 0);
    }
    if (!features.popups || e.type === 'keydown') return;
    // An invisible full-page link to another site: nothing the user can see is under it, and
    // whatever they meant to click is. Swallow the whole gesture; the next click lands.
    if (trap?.kind !== 'link-trap') return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (isClick) {
      const link = target.closest('a[href],area[href]') ?? trap.el.closest('a[href],area[href]');
      hide(trap.el);
      armedAt = now();
      lastClick = null;
      report('clickjack', link ? httpHostOf(realHref(link)) : undefined);
    }
  }

  // Record e.defaultPrevented after page listeners run so async `e.preventDefault(); await ...;
  // window.open(...)` on an <a href> preserves it once window.event is gone.
  function onClickBubble(e: Event): void {
    if (!e.isTrusted || !lastClick) return;
    if (e.defaultPrevented) lastClick.defaultPrevented = true;
    if (lastClick.event === e) lastClick.event = null;
  }

  for (const type of GESTURE) listen.call(win, type, onInput, { capture: true });
  listen.call(win, 'keydown', onInput, { capture: true });
  listen.call(win, 'click', onClickBubble);
  listen.call(win, 'auxclick', onClickBubble);

  // --- window.open -------------------------------------------------------------------------

  function currentEvent(): Event | undefined {
    try {
      return eventGetter ? (eventGetter.call(win) as Event | undefined) : undefined;
    } catch {
      return undefined;
    }
  }

  const INPUT_EVENT = /^(?:click|auxclick|dblclick|mouse(?:down|up)|pointer(?:down|up)|touch(?:start|end)|key(?:down|up|press)|submit|change|input)$/;

  function listenerScope(ev: Event | undefined): ListenerScope {
    if (!ev || !INPUT_EVENT.test(ev.type)) return 'unknown';
    const ct = ev.currentTarget;
    if (!ct || ct === win || ct === doc || ct === doc.documentElement || ct === doc.body) return 'root';
    if (!(ct instanceof Element)) return 'unknown';
    // A full-page overlay listening for clicks is a catch-all; an app's root container (React
    // listens on #root) is in the flow, not positioned over the page, and counts as the app's.
    const pos = getStyle(ct).position;
    return (pos === 'fixed' || pos === 'absolute') && isFullPage(ct) ? 'root' : 'element';
  }

  function resolveUrl(raw: unknown): string {
    const s = raw == null ? '' : String(raw).trim();
    if (!s) return '';
    try {
      return new URL(s, doc.baseURI).href;
    } catch {
      return '';
    }
  }

  function popupVerdict(url: string) {
    const ev = currentEvent();
    const t = now();
    const recent = lastClick && t - lastClick.at <= ACTIVATION_MS ? lastClick : null;
    const ua = activationOf();
    return {
      verdict: judgePopup({
        activation: ua ?? !!recent,
        crossSiteFrame,
        clickedHere: !!recent,
        click: recent?.info ?? null,
        listener: listenerScope(ev),
        defaultPrevented:
          ev?.defaultPrevented === true ||
          recent?.defaultPrevented === true ||
          recent?.event?.defaultPrevented === true,
        url: httpHostOf(url) ? url : '',
        pageHosts,
      }),
      layer: recent?.layer ?? null,
    };
  }

  function blocked(
    url: string,
    layer: HTMLElement | null,
    trap: boolean | undefined,
    learnable = true,
  ): void {
    armedAt = now();
    report('popup', httpHostOf(url) || undefined, learnable);
    if (trap && layer) {
      hide(layer);
      lastClick = null;
      report('clickjack', httpHostOf(url) || undefined);
    }
  }

  /** What a blocked call returns: a window that looks open, so scripts do not fall back. */
  function fakeWindow(): Window {
    const noop = (): void => {};
    const location = { href: 'about:blank', assign: noop, replace: noop, reload: noop, toString: () => 'about:blank' };
    const document = { open: () => document, write: noop, writeln: noop, close: noop, body: null, documentElement: null };
    const fake = {
      closed: false,
      opener: null,
      name: '',
      location,
      document,
      close: () => {
        fake.closed = true;
      },
      focus: noop,
      blur: noop,
      postMessage: noop,
      moveTo: noop,
      resizeTo: noop,
      addEventListener: noop,
      removeEventListener: noop,
    };
    return fake as unknown as Window;
  }

  // Cross-realm marker (invisible to Object.getOwnPropertyNames/Symbols) so a parent frame's
  // contentWindow getter never double-wraps a same-origin child frame's own guarded `open`.
  const GUARDED_OPEN = Symbol.for('stampstack:guardedOpen');
  const nativeOpen = win.open;
  function guardOpen(open: typeof win.open): typeof win.open {
    return new Proxy(open, {
      get(target, prop, receiver) {
        if (prop === GUARDED_OPEN) return true;
        return Reflect.get(target, prop, receiver);
      },
      apply(target, thisArg, args: unknown[]) {
        if (!features.popups) return Reflect.apply(target, thisArg, args);
        const url = resolveUrl(args[0]);
        let v: ReturnType<typeof popupVerdict>;
        try {
          v = popupVerdict(url);
        } catch {
          return Reflect.apply(target, thisArg, args);
        }
        if (v.verdict.allow) return Reflect.apply(target, thisArg, args);
        blocked(url, v.layer, v.verdict.trap, v.verdict.reason !== 'no-activation');
        return fakeWindow();
      },
    });
  }
  if (typeof nativeOpen === 'function') {
    try {
      win.open = guardOpen(nativeOpen);
    } catch {
      /* non-writable here */
    }
  }

  // A pop-under can borrow an untouched window.open from a fresh same-origin iframe before any
  // content script ran in it. Guard it on the way out — unless the child frame already runs its
  // own page-guard.js (which tracks clicks inside that child frame, not the parent's).
  const patchedChildren = new WeakSet<Window>();
  const cwDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  if (cwDesc?.get) {
    const nativeGet = cwDesc.get;
    try {
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
        ...cwDesc,
        get: new Proxy(nativeGet, {
          apply(target, thisArg, args) {
            const child = Reflect.apply(target, thisArg, args) as Window | null;
            if (child && !patchedChildren.has(child)) {
              patchedChildren.add(child);
              try {
                const childOpen = child.open;
                // Same origin only (reading .open across origins throws), and not already guarded.
                if (
                  typeof childOpen === 'function' &&
                  childOpen !== win.open &&
                  (childOpen as unknown as Record<symbol, unknown>)[GUARDED_OPEN] !== true
                ) {
                  child.open = guardOpen(childOpen);
                }
              } catch {
                /* cross-origin: its own copy of this script guards it */
              }
            }
            return child;
          },
        }),
      });
    } catch {
      /* leave it */
    }
  }

  // Script-made link clicks open tabs too: `a.target = '_blank'; a.click()` from a catch-all.
  function opensNewContext(a: HTMLAnchorElement | HTMLAreaElement): boolean {
    const t = (a.getAttribute('target') ?? '').trim().toLowerCase();
    return !!t && t !== '_self' && t !== '_parent' && t !== '_top';
  }

  function linkClickBlocked(el: unknown): boolean {
    if (!features.popups) return false;
    if (!(el instanceof HTMLAnchorElement) && !(el instanceof HTMLAreaElement)) return false;
    if (!opensNewContext(el)) return false;
    const url = realHref(el);
    if (!url) return false;
    try {
      const v = popupVerdict(url);
      if (v.verdict.allow) return false;
      blocked(url, v.layer, v.verdict.trap);
      return true;
    } catch {
      return false;
    }
  }

  const nativeClick = HTMLElement.prototype.click;
  try {
    HTMLElement.prototype.click = new Proxy(nativeClick, {
      apply(target, thisArg, args) {
        if (linkClickBlocked(thisArg)) return undefined;
        return Reflect.apply(target, thisArg, args);
      },
    });
  } catch {
    /* leave it */
  }
  try {
    EventTarget.prototype.dispatchEvent = new Proxy(dispatch, {
      apply(target, thisArg, args: unknown[]) {
        const ev = args[0] as Event | undefined;
        if (ev && ev.type === 'click' && linkClickBlocked(thisArg)) return false;
        return Reflect.apply(target, thisArg, args);
      },
    });
  } catch {
    /* leave it */
  }

  // --- tab-under: the navigation that follows a blocked pop-up ------------------------------

  const navigation = (win as { navigation?: EventTarget }).navigation;
  if (navigation) {
    listen.call(navigation, 'navigate', (e: Event) => {
      if (!features.popups || !armedAt) return;
      const ne = e as Event & {
        destination?: { url?: string; sameDocument?: boolean };
        formData?: unknown;
        cancelable: boolean;
      };
      const dest = ne.destination?.url ?? '';
      const ok = judgeNavigation({
        armedAgoMs: now() - armedAt,
        destination: dest,
        sameDocument: ne.destination?.sameDocument === true,
        formSubmission: ne.formData != null,
        clickedHref: lastClick?.info.kind === 'link' ? lastClick.info.href ?? null : null,
        pageHosts,
      });
      if (ok || !ne.cancelable) return;
      e.preventDefault();
      report('popup', httpHostOf(dest) || undefined);
    });
  }

  // --- notification prompts ----------------------------------------------------------------

  type PermissionFn = (cb?: (p: NotificationPermission) => void) => Promise<NotificationPermission>;
  const N = (win as { Notification?: { permission: string; requestPermission?: PermissionFn } }).Notification;

  function permissionNow(): string {
    try {
      return N ? String(N.permission) : 'default';
    } catch {
      return 'default';
    }
  }

  function notificationAllowed(activation: boolean): boolean {
    if (!features.notifications) return true;
    const v = judgeNotification({ permission: permissionNow(), activation, crossSiteFrame, guardFired: fired });
    if (!v.allow) report('notification', scope.host || undefined);
    return v.allow;
  }

  function activationForPrompt(): boolean {
    const ua = activationOf();
    if (ua !== null) return ua;
    return !!lastClick && now() - lastClick.at <= ACTIVATION_MS;
  }

  if (N && typeof N.requestPermission === 'function') {
    const nativeRequest = N.requestPermission;
    try {
      N.requestPermission = new Proxy(nativeRequest, {
        apply(target, thisArg, args: unknown[]) {
          if (permissionNow() !== 'default') return Reflect.apply(target, thisArg, args);
          // Measured now: the activation is gone by the time the worker's answer arrives.
          const activation = activationForPrompt();
          const cb = typeof args[0] === 'function' ? (args[0] as (p: string) => void) : null;
          const deny = (): Promise<NotificationPermission> => {
            const p = Promise.resolve(permissionNow() === 'denied' ? 'denied' : 'default') as Promise<NotificationPermission>;
            if (cb) void p.then(cb);
            return p;
          };
          if (ctlKnown) {
            return notificationAllowed(activation) ? Reflect.apply(target, thisArg, args) : deny();
          }
          return waitForCtl(1000).then(() =>
            notificationAllowed(activation) ? Reflect.apply(target, thisArg, args) : deny(),
          );
        },
      });
    } catch {
      /* leave it */
    }
  }

  const PM = (win as { PushManager?: { prototype: { subscribe?: (...a: unknown[]) => Promise<unknown> } } })
    .PushManager;
  const nativeSubscribe = PM?.prototype.subscribe;
  if (PM && typeof nativeSubscribe === 'function') {
    try {
      PM.prototype.subscribe = new Proxy(nativeSubscribe, {
        apply(target, thisArg, args: unknown[]) {
          if (permissionNow() !== 'default') return Reflect.apply(target, thisArg, args);
          const activation = activationForPrompt();
          const refuse = (): Promise<never> =>
            Promise.reject(new DOMException('Registration failed - permission denied', 'NotAllowedError'));
          return waitForCtl(1000).then(() =>
            notificationAllowed(activation) ? Reflect.apply(target, thisArg, args) : refuse(),
          );
        },
      });
    } catch {
      /* leave it */
    }
  }
})();
