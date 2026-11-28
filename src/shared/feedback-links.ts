// Where the uninstall survey, the feedback page and the store review live. One place, so the
// worker (setUninstallURL), the popup's rate card and Options' footer cannot drift apart.
//
// The pages on ext-feedback receive only what the person types there, plus the three query
// values below. Nothing identifies the user or the device.

export const FEEDBACK_BASE = 'https://ext-feedback.andreas-nelvik-engebretsen.workers.dev';
export const FEEDBACK_EXT_ID = 'stampstack';

/** Primary subtag of a BCP 47 / Chrome locale tag ("zh-TW" → "zh", "pt_BR" → "pt"). */
export function langCode(tag: string | null | undefined): string {
  const primary = String(tag ?? '').split(/[-_]/)[0]?.toLowerCase() ?? '';
  return /^[a-z]{2,3}$/.test(primary) ? primary : 'en';
}

function withParams(path: string, version: string, lang: string): string {
  const q = new URLSearchParams({ ext: FEEDBACK_EXT_ID, v: version, lang: langCode(lang) });
  return `${FEEDBACK_BASE}${path}?${q.toString()}`;
}

export function uninstallUrl(version: string, lang: string): string {
  return withParams('/bye', version, lang);
}

export function feedbackUrl(version: string, lang: string): string {
  return withParams('/feedback', version, lang);
}

/** StampStack ships for Chromium only (Chrome Web Store); there is no Firefox or Edge build. */
export function storeReviewUrl(extensionId: string): string {
  return `https://chromewebstore.google.com/detail/${encodeURIComponent(extensionId)}/reviews`;
}
