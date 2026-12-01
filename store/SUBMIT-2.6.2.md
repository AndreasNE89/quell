# Submitting StampStack 2.6.2

A small dark-mode release: purchase wording (US$2, one restore line), a one-time thank-you after
the first unlock, the Options dark-mode switch and override form hidden (not greyed) while unpaid,
the override form checking a host before sending and confirming it was stored, and the rating
card counting the unlock (the privacy policy says so). Blocking, permissions and filter lists
are unchanged from 2.6.1.

**Package:** `release/stampstack-2.6.2.zip`
**sha256:** `dce7eb4196ab76f1493f7e63befd45b0ec74acd266c84828c6c97aadb35aade6`
**Size:** 5.37 MiB (5,628,474 bytes) · 185 files · 213,012 DNR rules across 11 rulesets
(same lists and lock as 2.6.1)
**Toolchain:** node v22.23.2, Windows, `core.autocrlf=true`
**Built from:** tag `v2.6.2` (commit `f13c1b3`)
**Tagged commit:** `f13c1b367343b0d953febc8196b540fb30248ed5` (annotated tag `v2.6.2`, moved from
`2983b36` before any upload: the thank-you now waits for a page dark mode can reach, and the
privacy policy describes the unlock raising the rating count)

Built with `npm run build:store`, then `npm run package -- --skip-lists`. Two runs of
`npm run package -- --skip-lists` gave byte-identical zips with the hash above.
`npm run scan-package` and `npm run smoke-extpay` passed, and `npm run check-lists` matches the
lock (11 lists). The gate before packaging: `build`, `typecheck` and `npm test` (1,079 of 1,079
pass, none skipped).

Against the 2.6.1 zip, the same 185 files; eleven differ: `manifest.json` (only `version`, `2.6.1`
→ `2.6.2`), `background.js`, `options.{html,js}`, `popup.{html,css,js}`, `privacy.html` and
`_locales/{en,zh_CN,zh_TW}/messages.json`.

---

## 0. Store state

**2.6.0 is live** on the Chrome Web Store. 2.6.1 (tag `v2.6.1`) was built but not uploaded.
2.6.2 contains everything in 2.6.1 (the new name and summary), so upload 2.6.2 instead and skip
2.6.1. The open points in `store/SUBMIT-2.6.1.md` (native review of the Chinese names, the
optional YouTube pre-roll watch) carry over to this upload.

---

## 1. What changed for users

See `CHANGELOG.md` under 2.6.2. The name and summary are the 2.6.1 ones
(`store/SUBMIT-2.6.1.md`, section 1).

**Strings changed since 2.6.1, in en, zh_CN and zh_TW:** the buy button and buy hint read
"US$2"; the Options dark-mode intro no longer says "smart invert"; the popup offer has one
restore line; `popup_dark_hint_already_paid` is gone; `popup_dark_unlocked` ("Dark mode is on.
Thanks for supporting StampStack.") is new. The zh_CN and zh_TW wording was drafted without a
native speaker.

---

## 2. Permissions and manifest

**Permissions: unchanged.** The only manifest difference against the 2.6.1 zip is `version`.

**Privacy policy: changed** (last updated December 1, 2026). The "Rating prompt" row now says
that the first dark-mode purchase or restore raises the stored count to the level at which the
card can show. No new data, hosts or stored fields: the same rate-card record, and the thank-you
note reuses the existing `stampstack.darkUnlockedOnce.v1` key. The packaged `privacy.html`
changed with it; re-publish the hosted `docs/privacy-policy.html` when you upload.

---

## 3. Store listing

- **Name and summary:** from the package (the 2.6.1 text).
- **Detailed description:** as planned for 2.6.1 (`store/LISTING-2026-12.md`). The listing
  copy now quotes the price as US$2, matching the extension (a bare $2 reads as NT$2 in zh_TW).
- **Category, screenshots, icon, promo tiles, privacy practices:** unchanged.

---

## 4. Reviewer notes

Keep the standing notes from `docs/CHROME_WEB_STORE.md` and add this:

```
2.6.2 changes the extension's name and short description (manifest name/description via
_locales en, zh_CN, zh_TW) and polishes the optional dark-mode purchase UI (price label,
a one-time thank-you message, form validation in Options). No permission, host permission,
web-accessible resource or ruleset changes.
```

---

## 5. Before uploading

- [x] Commit the 2.6.2 tree. `git status --porcelain -- src scripts filters package.json package-lock.json`
      prints nothing. `docs/REVIEW_*.md`, `undefined/`, `dist/` and `release/` stay out.
- [x] `git tag v2.6.2` (local), "Tagged commit" filled in above, this doc committed.
- [x] From the tag, `npm run build:store` then `npm run package -- --skip-lists` prints the sha256
      above with node v22.23.2.
- [ ] Re-publish the hosted privacy policy from `docs/privacy-policy.html` (section 2).
- [ ] Native review of the zh_CN and zh_TW name and summary (from 2.6.1) and of the changed
      dark-mode strings (section 1).
- [ ] Optional: the manual YouTube pre-roll watch, if you want the YouTube name instead (another
      patch release).
- [ ] Optional: load `dist/` unpacked once and add a dark-mode override in Settings (valid host,
      `not a host!`), since the Options form changed.

## 6. After publishing

- [ ] The listing title and summary show the new text in English, 中文 (简体) and 中文 (繁體)
- [ ] Published build smoke: Buy → unlocked → the popup thanks once; Restore after clearing
      storage
- [ ] Paste the new descriptions (`store/SUBMIT-2.6.1.md`, section 3)
- [ ] Take impressions, page views and installs from the dashboard as a baseline
