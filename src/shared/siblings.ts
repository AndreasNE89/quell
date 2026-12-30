/**
 * Cross-promotion catalog of sibling extensions by the same developer, shown once
 * as a quiet line in the Settings footer (`options.html`). Mirrors the shared
 * Brolly growth module (`Extensions/shared-growth/siblings.ts`).
 */

export type SiblingName = 'TagSentry' | 'Clipwell' | 'Brolly' | 'Tamis';

export interface SiblingExtension {
  name: SiblingName;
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
  name: SiblingName;
  key: string;
  url: string;
}

const CHROME_STORE = 'https://chromewebstore.google.com/detail/';
const AMO_STORE = 'https://addons.mozilla.org/firefox/addon/';

function toLink(s: SiblingExtension, firefox: boolean): SiblingLink | null {
  if (firefox && !s.amoSlug) return null;
  const url = firefox ? `${AMO_STORE}${s.amoSlug}/` : `${CHROME_STORE}${s.chromeId}`;
  return { name: s.name, key: s.key, url };
}

export function siblingLinks(firefox = false): SiblingLink[] {
  return SIBLINGS.flatMap((s) => {
    const link = toLink(s, firefox);
    return link ? [link] : [];
  });
}

export function siblingLink(name: SiblingName, firefox = false): SiblingLink | null {
  const entry = SIBLINGS.find((s) => s.name === name);
  return entry ? toLink(entry, firefox) : null;
}
