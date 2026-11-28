# Submitting StampStack 2.6.0

A small release. The popup shows a one-time "Enjoying StampStack?" card, Settings has a
"Send feedback" link, and removing the extension opens an optional short survey. Blocking and
filter lists are unchanged from 2.5.0.

**Package:** `release/stampstack-2.6.0.zip`
**sha256:** `ba023f108d510611f4e73a67c6c3c390269d3482a3018202c6bedc603fdcba04`
**Size:** 5.37 MiB (5,627,896 bytes) · 185 files · 213,012 DNR rules across 11 rulesets
(same lists and lock as 2.5.0)
**Toolchain:** node v22.23.2, Windows, `core.autocrlf=true`
**Built from:** tag `v2.6.0` (commit `dc1b130`)
**Tagged commit:** `dc1b1307b1cf63073776c32340f34c62bbf47035` (annotated tag `v2.6.0`)

Built with `npm run build:store`, then `npm run package -- --skip-lists`. Two runs of
`npm run package -- --skip-lists` gave byte-identical zips with the hash above.
`npm run scan-package` and `npm run smoke-extpay` passed, and `npm run check-lists` matches the
lock (11 lists). The gate before packaging: `build`, `typecheck` and `npm test` (1,066 of 1,066
pass, none skipped).

---

## 0. Store state

**2.5.0 is live** on the Chrome Web Store (listing shows 2.5.0, updated October 6, 2026).
Upload 2.6.0 as the next version.

**The name stays as it is published.** `extName` and `extDescription` are unchanged in en,
zh_CN and zh_TW.

---

## 1. What changed

The user-facing list is under "2.6.0" in `CHANGELOG.md`. For a reviewer or a support reply:

- **Rating card** (`src/shared/rate-card.ts`, popup): shown once, after 7 days and 1,000
  blocked requests (or filtered pages where Chrome does not report blocked requests). "Rate it"
  opens the CWS reviews page; "Something's off?" opens the feedback page; two "Not now" hide it
  for good. The counters are in `chrome.storage.local` and never sent.
- **Feedback link** in Settings ("Send feedback") and **uninstall survey**
  (`chrome.runtime.setUninstallURL`), both on `ext-feedback.andreas-nelvik-engebretsen.workers.dev`
  (`src/shared/feedback-links.ts`). Opened as ordinary tabs; the extension never fetches them.
  The page address carries the extension name, version and UI language only.

---

## 2. Permissions and manifest

**Permissions: unchanged.** The only manifest difference against the 2.5.0 zip is `version`
(`2.5.0` → `2.6.0`). `setUninstallURL` needs no permission.

**New hostname in the packaged JS:** `ext-feedback.andreas-nelvik-engebretsen.workers.dev`, as a
link and as the uninstall URL. The extension makes no requests to it.

**Privacy policy: changed** (last updated November 28, 2026). The packaged `privacy.html` and
`docs/privacy-policy.html` add the rating-prompt counters and the uninstall survey / feedback
page (what they receive, IP address used only for rate limiting and never stored).
**The hosted copy must be republished before submitting.**

---

## 3. Store listing

- **Item name and summary:** nothing to type. They come from the package and are unchanged.
- **Detailed description:** unchanged.
- **Privacy practices form:** the disclosures list in `store/LISTING.md` gains two lines
  (feedback/survey pages, rating-card counters). Data use answers do not change: nothing is
  collected by the extension itself.
- **Privacy policy URL:** unchanged URL, new content. Publish the current
  `docs/privacy-policy.html` at the hosted URL before submitting.
- **Screenshots, icon, promo tiles:** unchanged (the rating card only shows after a week).

---

## 4. Reviewer notes

Keep the standing notes from `docs/CHROME_WEB_STORE.md` (they already include the "Optional
feedback" paragraph) and add this:

```
2.6.0 adds a one-time rating card in the popup (driven by on-device counters only), a "Send
feedback" link in Settings, and an optional uninstall survey via chrome.runtime.setUninstallURL.
The feedback and survey pages are on ext-feedback.andreas-nelvik-engebretsen.workers.dev and
open as normal tabs; the URL carries only the extension name, version and UI language. No change
to permissions, host permissions, web-accessible resources or rulesets. The privacy policy
describes the counters and what the feedback pages receive.
```

---

## 5. Before uploading

- [x] Commit the 2.6.0 tree. `git status --porcelain -- src scripts filters package.json package-lock.json`
      prints nothing. `docs/REVIEW_*.md`, `undefined/`, `dist/` and `release/` stay out.
- [x] `git tag v2.6.0` (local), "Tagged commit" filled in above, this doc committed.
- [x] From the tag, `npm run build:store` then `npm run package -- --skip-lists` prints the sha256
      above with node v22.23.2.
- [ ] Deploy the shared feedback Worker so the survey and feedback pages answer for StampStack.
- [ ] Publish `docs/privacy-policy.html` to the hosted privacy URL.

## 6. After publishing

- [ ] Settings → "Send feedback" opens the feedback page with `stampstack`, 2.6.0 and the UI language
- [ ] Removing a test install opens the uninstall survey
- [ ] Buy → Restore still unverified against a published build
