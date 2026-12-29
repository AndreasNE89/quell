/**
 * Cross-promotion catalog of sibling extensions by the same developer, shown once
 * as a quiet line in the Settings footer (`options.html`). Mirrors the shared
 * Brolly growth module (`Extensions/shared-growth/siblings.ts`).
 */

export interface SiblingExtension {
  name: string;
  chromeId: string;
  key: string;
  amoSlug: string | null;
}

export const SIBLINGS: readonly SiblingExtension[] = [
  { name: 'TagSentry', chromeId: 'okhpllfgdakpjmdmgeejdeljdhfgdknp', key: 'options_sibling_tagsentry', amoSlug: 'tagsentry' },
  { name: 'Clipwell', chromeId: 'cjbmpaclmclcofabjbolkbdgphjhndfc', key: 'options_sibling_clipwell', amoSlug: 'clipwell' },
  { name: 'Brolly', chromeId: 'naanpnmchlfaineojmdeeaellpmjdhom', key: 'options_sibling_brolly', amoSlug: 'brolly' },
  { name: 'Tamis', chromeId: 'gbealimmmdpllngehcjmgaifdmodijhm', key: 'options_sibling_tamis', amoSlug: 'x-country-block' },
];

export interface SiblingLink {
  name: string;
  key: string;
  url: string;
}

const CHROME_STORE = 'https://chromewebstore.google.com/detail/';
const AMO_STORE = 'https://addons.mozilla.org/firefox/addon/';

export function siblingLinks(firefox = false): SiblingLink[] {
  return SIBLINGS.flatMap((s) => {
    if (firefox && !s.amoSlug) return [];
    const url = firefox ? `${AMO_STORE}${s.amoSlug}/` : `${CHROME_STORE}${s.chromeId}`;
    return [{ name: s.name, key: s.key, url }];
  });
}
