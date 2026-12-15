# Submitting StampStack 2.7.0

A feature release: six new UI languages (de, es, fr, ja, pt_BR, ru), a ten-minute dark mode
preview for people who haven't bought dark mode (once a day, started only from the popup), and a
one-line "More from the maker" footer in Settings. Permissions are unchanged from 2.6.3.

**Package:** `release/stampstack-2.7.0.zip`
**sha256:** `f514b0c95188b4ff1fbd78f32d9c3d3722f753ef2d223572963a2c40684b92c1`
**Size:** 5.43 MiB · 191 files · 213,013 DNR rules across 11 rulesets (same lists as 2.6.3)
**Toolchain:** node v22.23.5, Linux (cloud), LF checkout. The hash will differ from a Windows
build; rebuild on Windows if you want the zip to match your machine.
**Built from:** the release commit on `release/2.7.0` (merged into `main`)
**Tag:** `v2.7.0` was not pushed (tag pushes are refused from the cloud). Tag the release commit
from your PC before uploading.

Built with `npm run build:store`, then `npm run package -- --skip-lists`. `npm run scan-package`
(inside `package`) and `npm run smoke-extpay` passed. Gate: `build`, `typecheck` and `npm test`
(1,114 tests: 979 pass, 0 fail, 135 skipped because Chromium could not launch in the cloud, so
the Playwright DOM tests did not run here).

Not diffed against the 2.6.3 zip (that zip is on your PC, not in the cloud). Expected: six new
`_locales/<code>/messages.json` folders, `manifest.json` (`version`), the popup, options and
background bundles, `privacy.html` and the en/zh_CN/zh_TW catalogs.

---

## 0. Store state

2.6.3 may not be uploaded yet. If it isn't, 2.7.0 replaces it and carries its fixes.

---

## 1. What changed for users

See `CHANGELOG.md` under 2.7.0.

**What's new (paste-ready):**

```
2.7.0
• StampStack now speaks German, Spanish, French, Japanese, Brazilian Portuguese and Russian.
• Try dark mode on the site you're on for ten minutes, once a day, before you buy it.
• Settings lists StampStack's sister extensions in one line at the foot of the page.
```

**Strings added since 2.6.3:** `popup_dark_preview_try`, `popup_dark_preview_running`,
`options_more_from_maker`, `options_sibling_*`, plus the whole catalog in six new languages. All
new translations were machine-written without a native speaker.

---

## 2. Permissions and manifest

**Permissions: unchanged.** Manifest difference against the 2.6.3 zip: `version` only.

**Privacy policy: changed.** A row for the dark mode preview record (`stampstack.darkPreview`,
local only: when the preview ends and when it may be offered again), "Last updated: December 15,
2026". The hosted copy in the `AndreasNE89.github.io` hub repo (`quell/privacy-policy.html`) was
synced on 2026-12-15 (commit `d641aa8`).

---

## 3. Store listing

- **Languages:** the listing can now be localised in de, es, fr, ja, pt_BR and ru. The name and
  summary come from the package (`__MSG_extName__` / `__MSG_extDesc__`); the long description per
  language is in `store/LISTING-2026-12.md`.
- **Screenshots, privacy practices:** unchanged. The preview stores nothing new off the device.

---

## 4. Reviewer notes

Keep the standing notes from `docs/CHROME_WEB_STORE.md` and add this:

```
2.7.0 adds six UI languages, a ten-minute dark mode preview (started only by a click in the
popup, stored locally, at most once a day) and a Settings footer linking the developer's other
extensions. No permission, host permission, web-accessible resource or ruleset changes.
```

---

## 5. Before uploading

- [x] Release commit on `release/2.7.0`, merged into `main` and pushed.
- [ ] `git pull` on your PC, then `git tag v2.7.0 <release commit>` and push the tag.
- [x] `npm run build:store` then `npm run package -- --skip-lists` (hash above, Linux).
- [x] Hosted privacy policy synced (hub commit `d641aa8`).
- [ ] Optional: load `dist/` unpacked without the purchase, press "Try dark mode for 10 minutes"
      in the popup, and check the page turns dark and back after ten minutes.

## 6. After publishing

- [ ] Published build: the preview button shows for an unpaid install and is gone for a day after use
- [ ] A German or Japanese Chrome shows the popup in that language
