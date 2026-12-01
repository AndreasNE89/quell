# Submitting StampStack 2.6.1

A listing release. The package's name and short description change, from the December 2026
listing draft (`store/LISTING-2026-12.md`). Code, blocking, permissions and filter lists are
unchanged from 2.6.0.

**Package:** `release/stampstack-2.6.1.zip`
**sha256:** `685571652fbc04897cf30d48aa713230d891f2e95a2136ecd82c8600134d27b9`
**Size:** 5.37 MiB (5,627,942 bytes) · 185 files · 213,012 DNR rules across 11 rulesets
(same lists and lock as 2.6.0)
**Toolchain:** node v22.23.2, Windows, `core.autocrlf=true`
**Built from:** tag `v2.6.1` (commit `d0b8b71`)
**Tagged commit:** `d0b8b715da0cf19067b541b3d8a0bf6e03f539c4` (annotated tag `v2.6.1`)

Built with `npm run build:store`, then `npm run package -- --skip-lists`. Two runs of
`npm run package -- --skip-lists` gave byte-identical zips with the hash above.
`npm run scan-package` and `npm run smoke-extpay` passed, and `npm run check-lists` matches the
lock (11 lists). The gate before packaging: `build`, `typecheck` and `npm test` (1,066 of 1,066
pass, none skipped).

Against the 2.6.0 zip, exactly four files differ: `manifest.json` (only `version`, `2.6.0` →
`2.6.1`) and `_locales/{en,zh_CN,zh_TW}/messages.json` (only `extName` and `extDescription`).

---

## 0. Store state

**2.6.0 is live** on the Chrome Web Store. Upload 2.6.1 as the next version.

---

## 1. What changed: the name and summary (from the package)

The dashboard shows "Title from package" and "Summary from package". Nothing to type.

| Locale | Name (`extName`) | Summary (`extDescription`) |
|---|---|---|
| en | StampStack — Ad Blocker for Pop-ups & Trackers, YouTube Sponsor Skip (68) | Free ad blocker for ads, pop-ups and trackers. Cuts YouTube ads, skips sponsor segments. Fix broken sites with blocking still on. (129) |
| zh_CN | StampStack — 广告拦截器：YouTube、弹窗广告与跟踪器 (35) | 拦截广告、弹窗广告和跟踪器，浏览器为中文时自动启用 EasyList China。减少 YouTube 广告、跳过赞助片段，网站出问题也不必关闭拦截。 (75) |
| zh_TW | StampStack — 廣告攔截器：YouTube、彈出廣告與追蹤器 (35) | 攔截廣告、彈出廣告與追蹤器，瀏覽器為中文時自動啟用 EasyList China。減少 YouTube 廣告、略過贊助片段，網站出問題也不必關閉攔截。 (75) |

**English uses the draft's fallback name.** The draft gates "Ad Blocker for YouTube, Pop-ups &
Trackers" on the YouTube pre-roll check. `npm run ad-audit` (2026-12-01) found no high or medium
issues, and on YouTube no ad UI with StampStack on (ad-host requests 1 on, 10 paused). But no
pre-roll played in the paused pass either, so the audit cannot show that pre-roll is blocked, and
the manual "one YouTube watch with known pre-roll" from `docs/AD_AUDIT.md` was not done. To switch
to the YouTube name later, run that check, change `extName` (and the i18n test and listing
docs), and ship another patch.

**Before uploading, decide on the Chinese names.** The draft marks the zh_CN and zh_TW name and
summary "Needs native review", and that review has not happened. The draft also gives the
Chinese names no fallback: 广告拦截器：YouTube / 廣告攔截器：YouTube reads like the English name the
YouTube gate held back. If either is a problem, change `extName` in that locale and rebuild
before uploading.

The listing docs follow: the "Item name" and "Summary" blocks in `store/LISTING.md`,
`store/LISTING-zh_CN.md` and `store/LISTING-zh_TW.md`, the name in
`store/CWS_UPLOAD_CHECKLIST.md` and `docs/CHROME_WEB_STORE.md`. Their detailed descriptions are
still the live ones.

---

## 2. Permissions and manifest

**Permissions: unchanged.** The only manifest difference against the 2.6.0 zip is `version`.
`name` and `description` are still `__MSG_extName__` / `__MSG_extDescription__`; only the
messages they resolve to changed.

**Privacy policy: unchanged.** No new data, hosts or storage.

---

## 3. Store listing (pasted, after the upload)

- **Detailed description:** paste the new ones from `store/LISTING-2026-12.md` section 1
  (English) and section 4 (zh_CN, zh_TW Chrome Web Store descriptions). The YouTube section of the
  description already says it "can't promise a YouTube with no ads".
- **Category:** Privacy & Security (unchanged).
- **Screenshots, icon, promo tiles, privacy practices:** unchanged.

---

## 4. Reviewer notes

Keep the standing notes from `docs/CHROME_WEB_STORE.md` and add this:

```
2.6.1 changes only the extension's name and short description (manifest name/description via
_locales en, zh_CN, zh_TW) to describe the existing features more clearly. No code, permission,
host permission, web-accessible resource or ruleset changes.
```

---

## 5. Before uploading

- [x] Commit the 2.6.1 tree. `git status --porcelain -- src scripts filters package.json package-lock.json`
      prints nothing. `docs/REVIEW_*.md`, `undefined/`, `dist/` and `release/` stay out.
- [x] `git tag v2.6.1` (local), "Tagged commit" filled in above, this doc committed.
- [x] From the tag, `npm run build:store` then `npm run package -- --skip-lists` prints the sha256
      above with node v22.23.2.
- [ ] Native review of the zh_CN and zh_TW name and summary (section 1).
- [ ] Optional: the manual YouTube pre-roll watch, if you want the YouTube name instead (another
      patch release).

## 6. After publishing

- [ ] The listing title and summary show the new text in English, 中文 (简体) and 中文 (繁體)
- [ ] Paste the new descriptions (section 3)
- [ ] Copy the new descriptions into `store/LISTING.md` and `store/LISTING-zh_*.md`
      (`store/LISTING-2026-12.md`, "D. After it ships")
- [ ] Take impressions, page views and installs from the dashboard as a baseline
