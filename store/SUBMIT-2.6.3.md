# Submitting StampStack 2.6.3

A fix release: "Sign in with…" pop-ups opened from a real click are allowed, My filters survive a
Save before Settings finished loading, SponsorBlock category toggles reach open videos, the
element-picker shortcut is localized, the GPT stand-in also covers
`securepubads.g.doubleclick.net`, and two rating-card fixes (steps aside for every warning and keeps
focus; a clock that ran ahead no longer hides it). Permissions are unchanged from 2.6.2.

**Package:** `release/stampstack-2.6.3.zip`
**sha256:** `4fbbfe28a4ddae18611aada4d9ba4ddd61602a5f1883855b31a68c6457c2b76f`
**Size:** 5.37 MiB (5,628,917 bytes) · 185 files · 213,013 DNR rules across 11 rulesets
(same downloaded lists as 2.6.2; one new line in `quell-seed`, lock re-stamped for it)
**Toolchain:** node v22.23.2, Windows, `core.autocrlf=true`
**Built from:** commit `1921fa8` on `release/2.6.3`
**Tagged commit:** `1921fa87eff6029efdc8176b1c4554b0c13eb217` (tag `v2.6.3` not created yet: tag
this commit before uploading)

Built with `npm run build:store`, then `npm run package -- --skip-lists`. Two runs of
`npm run package -- --skip-lists` gave byte-identical zips with the hash above.
`npm run scan-package` (inside `package`) and `npm run smoke-extpay` passed, and
`npm run check-lists` matches the lock (11 lists). The gate before packaging: `build`,
`typecheck` and `npm test` (1,087 of 1,087 pass, none skipped; one earlier full run had the
pop-under DOM test time out once at 7.5 s, it passed 3 of 3 alone and in the next full run).

Against the 2.6.2 zip, the same 185 files; eleven differ: `manifest.json` (`version` 2.6.2 →
2.6.3, and the `pick-element` command description is now `__MSG_cmd_pick_element__`),
`background.js`, `content.js`, `page-guard.js`, `options.js`, `popup.js`, `privacy.html`,
`generated/rulesets/quell-seed.json` and `_locales/{en,zh_CN,zh_TW}/messages.json`.

---

## 0. Store state

2.6.2 is the last uploaded package. 2.6.3 follows it directly.

---

## 1. What changed for users

See `CHANGELOG.md` under 2.6.3.

**What's new (paste-ready):**

```
2.6.3 — fixes
• "Sign in with Google/Apple/Microsoft…" windows now open when you click a site's sign-in button. Other pop-ups stay blocked.
• Your own filters are kept if you press Save before Settings has finished loading.
• SponsorBlock category changes apply at once to YouTube videos already open.
• The element-picker shortcut is shown in your browser's language.
• Google's ad script is replaced by a harmless stand-in at its current address too.
• The rating card never sits beside a warning and keeps keyboard focus; a fast system clock no longer hides it.
```

**Strings added since 2.6.2, in en, zh_CN and zh_TW:** `cmd_pick_element` (the shortcut
description). The zh_CN and zh_TW wording was drafted without a native speaker.

---

## 2. Permissions and manifest

**Permissions: unchanged.** Manifest differences against the 2.6.2 zip: `version`, and the
command description now comes from the locale catalog.

**Privacy policy: contact address changed** (Contact section now gives hakka_kanon@live.no). No
data practice changed, so the "Last updated" date stays. The packaged `privacy.html` changed with
it; re-publish the hosted `docs/privacy-policy.html` when you upload.

---

## 3. Store listing

- **Name, summary, description, screenshots, privacy practices:** unchanged.
- **Developer contact email:** check that the dashboard's contact email matches the new address
  if you want them aligned.

---

## 4. Reviewer notes

Keep the standing notes from `docs/CHROME_WEB_STORE.md` and add this:

```
2.6.3 is a bug-fix release. The pop-up guard now allows a sign-in (OAuth) window opened by a
real user click; one redirect line was added to the bundled seed list; the keyboard shortcut
description is localized. No permission, host permission, web-accessible resource or ruleset
changes.
```

---

## 5. Before uploading

- [x] Commit the 2.6.3 tree. `git status --porcelain -- src scripts filters package.json package-lock.json`
      prints nothing. `docs/REVIEW_*.md`, `undefined/`, `dist/` and `release/` stay out.
- [ ] `git tag v2.6.3 1921fa8` (local) and push the branch/tag when ready.
- [x] `npm run build:store` then `npm run package -- --skip-lists` prints the sha256 above with
      node v22.23.2.
- [ ] Re-publish the hosted privacy policy from `docs/privacy-policy.html` (section 2).
- [ ] Optional: load `dist/` unpacked and click a "Sign in with Google" button on a site that
      uses a pop-up sign-in; the window should open.

## 6. After publishing

- [ ] Published build: a site's "Sign in with…" pop-up opens; a pop-under test page stays blocked
- [ ] chrome://extensions/shortcuts shows the picker shortcut in 中文 for a Chinese browser
