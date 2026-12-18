// Dark mode preview: before buying, a user can see dark mode on the site in front of them for
// ten minutes, then the $2 unlock is the way to keep it. Pure, no chrome.* — the worker stores
// the record, the popup shows it, the content script ends it on time.
//
// Scope is deliberately one site (and its subdomains), not the whole browser: a preview that
// darkened every tab for ten minutes would surprise more than it sells. One preview per day, so
// it stays a taste rather than a free tier.

import { isMultiTenantPublicSuffix, isPublicSuffixHost } from './hostname.js';

/** chrome.storage.local key for the one preview record. */
export const DARK_PREVIEW_KEY = 'stampstack.darkPreview';
export const DARK_PREVIEW_MS = 10 * 60_000;
export const DARK_PREVIEW_COOLDOWN_MS = 24 * 60 * 60_000;

export interface DarkPreview {
  /** Normalized hostname the preview was started on. */
  host: string;
  startedAt: number;
  until: number;
}

/** A stored value back into a record, or null when it is missing or malformed. */
export function parseDarkPreview(value: unknown): DarkPreview | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (typeof v.host !== 'string' || !v.host) return null;
  if (typeof v.startedAt !== 'number' || !Number.isFinite(v.startedAt)) return null;
  if (typeof v.until !== 'number' || !Number.isFinite(v.until)) return null;
  if (v.until < v.startedAt || v.until - v.startedAt > DARK_PREVIEW_MS) return null;
  return { host: v.host, startedAt: v.startedAt, until: v.until };
}

export function startDarkPreview(host: string, now: number): DarkPreview {
  return { host, startedAt: now, until: now + DARK_PREVIEW_MS };
}

/** True while the preview runs. A clock set back before the start ends it rather than extending it. */
export function darkPreviewActive(p: DarkPreview | null, now: number): boolean {
  return !!p && now >= p.startedAt && now < p.until;
}

/** The preview's site or one of its subdomains, while it runs. */
export function darkPreviewCovers(p: DarkPreview | null, host: string | null | undefined, now: number): boolean {
  if (!p || !host || !darkPreviewActive(p, now)) return false;
  if (isPublicSuffixHost(p.host) || isMultiTenantPublicSuffix(p.host)) return host === p.host;
  return host === p.host || host.endsWith(`.${p.host}`);
}

/** A new preview may start once a day. A start stamped in the future (clock moved) does not block. */
export function darkPreviewAvailable(p: DarkPreview | null, now: number): boolean {
  if (!p) return true;
  if (p.startedAt > now) return true;
  return now - p.startedAt >= DARK_PREVIEW_COOLDOWN_MS;
}

/** Whole minutes left, at least 1 while running, 0 when over. */
export function darkPreviewMinutesLeft(p: DarkPreview | null, now: number): number {
  if (!darkPreviewActive(p, now)) return 0;
  return Math.max(1, Math.ceil((p!.until - now) / 60_000));
}
