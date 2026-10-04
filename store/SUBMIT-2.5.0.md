# Submitting StampStack 2.5.0

Protection from shady pages. Pop-up ad overlays, pop-unders, click traps and notification
prompts nobody asked for are stopped by what they do, on sites no filter list knows yet. A site
that keeps trying them is put in strict mode for 30 days, and the ad domains behind them are
learned. The Malicious URL Blocklist is new and on by default, a Phishing URL Blocklist is
available, and the popup has "Saw an ad? Report it".

**Package:** `release/stampstack-2.5.0.zip`
**sha256:** `e73ae2a55d10c13445d24aca7daa316c2697b68ef3774286d54f3a584ebdce10`
**Size:** 5.36 MiB (5,624,519 bytes) · 185 files · 213,012 DNR rules across 11 rulesets
(132,129 in the seven on by default; 236 of 1,000 regex slots)
**Toolchain:** node v22.23.2, Windows, `core.autocrlf=true`
**Built from:** tag `v2.5.0` (commit `b0f93b2`); a rebuild from a clean checkout of the tag
reproduced the hash above
**Tagged commit:** `b0f93b2918885b5cb9c35f28caf4d594f087a235` (annotated tag `v2.5.0`)

Built with `npm run build:store`, then `npm run package -- --skip-lists`. Both runs of
`npm run package -- --skip-lists` gave byte-identical zips with the hash above.
`npm run scan-package` and `npm run smoke-extpay` passed, and `npm run check-lists` matches the
lock (11 lists). The gate before packaging: `compile-filters`, `build`, `typecheck`, `npm test`
(1,051 of 1,051 pass, none skipped) and the main_frame scan (no rule reaches `main_frame`
through `excludedResourceTypes`, and no `main_frame` rule carries an initiator or party
condition). The new `main_frame` rules are intentional: the Malicious and Phishing URL
Blocklists are `$all` lists, so they block those addresses as pages too, as in uBlock Origin.

`--skip-lists` is deliberate. A plain `npm run package` downloads the lists again and re-stamps
`filters/lists.lock.json`, which would give a different build from the tree that passed the gate.

---

## 0. Store state

**2.4.0 is in review.** The dashboard does not take a new package while a review is pending.

- If 2.4.0 has published by the time you upload, upload 2.5.0 as the next version.
- If 2.4.0 is still pending, either wait for it to publish, or cancel its review and submit
  2.5.0 instead. 2.5.0 contains everything in 2.4.0, so users on the live version lose nothing
  if 2.4.0 is skipped.

**The name stays as it is published.** `extName` and `extDescription` are unchanged in en,
zh_CN and zh_TW.

---

## 1. What changed

The full user-facing list is under "2.5.0" in `CHANGELOG.md`. For a reviewer or a support reply:

- **Page guard (`page-guard.js`, new file).** A packaged script registered by the service
  worker with `chrome.scripting.registerContentScripts` in the page's main world (see section
  2). It wraps `window.open` and `Notification.requestPermission`: a window opened by a
  catch-all click handler or an invisible full-page layer is not opened (the page gets a
  stand-in window object), an invisible full-page link to another site is removed, and a
  notification prompt with no user click, from an ad frame, or from a page already caught is
  answered "default" without showing. Windows the user asks for (sign-in, payment, share, links)
  still open. It talks to the isolated-world content script through DOM events guarded by a
  per-page token, and the content script relays hits to the worker.
- **Overlay guard** (in the existing `content.js`): hides fake-chat and "Close Ad" pop-up
  overlays by their structure.
- **Strict mode and learned ad domains** (in `background.js`, `src/shared/shady.ts`): dynamic
  DNR rules, see section 2. Both lists are in `chrome.storage.local`, shown in Settings with
  Remove/Clear, and left out of settings backups.
- **"Saw an ad? Report it"** opens a mail draft (`mailto:`), as the existing breakage report
  does. Nothing is sent by the extension.
- **New lists** (malware-filter project by curbengh, the same builds uBlock Origin ships):
  - `urlhaus-filter` — Malicious URL Blocklist, data from URLhaus (abuse.ch). 9,606 rules,
    **on by default**. CC0 1.0 / MIT.
  - `phishing-filter` — Phishing URL Blocklist, data from OpenPhish, IPThreat and PhishTank.
    66,185 rules, off by default. CC BY-SA 4.0; `licenses/THIRD_PARTY_NOTICES.txt` says the
    compiled ruleset is an adaptation shared under the same licence.
  - Both are named on `attributions.html`, in `ATTRIBUTIONS.md` and in the third-party notices.
  - The other lists are as in 2.4.0 (lock stamped 2026-10-04 when the two lists were added).

---

## 2. Permissions and manifest

**Permissions: unchanged.** Diff between the 2.4.0 manifest (`git show v2.4.0:src/manifest.json`,
and the `manifest.json` in the 2.4.0 zip) and 2.5.0:

| Field | 2.4.0 | 2.5.0 |
|---|---|---|
| `version` | `2.4.0` | `2.5.0` |
| `declarative_net_request.rule_resources` | 9 rulesets | 11: adds `{"id":"urlhaus-filter","enabled":true,"path":"generated/rulesets/urlhaus-filter.json"}` and `{"id":"phishing-filter","enabled":false,"path":"generated/rulesets/phishing-filter.json"}` after `ubo-badware`. The other 9 ids, paths and default states are unchanged |

Every other field is identical to 2.4.0: `permissions` (`declarativeNetRequest`, `scripting`,
`storage`), `host_permissions` (`<all_urls>`), `content_scripts`, `background`, `commands`,
`options_ui`, `icons`, `action`, `name`, `description`, `default_locale`,
`minimum_chrome_version` (120) and `web_accessible_resources` (still only `redirects/*` with
`use_dynamic_url`; `page-guard.js` is **not** web-accessible). No `optional_permissions`;
`tabs`, `webNavigation`, `notifications` and `declarativeNetRequestFeedback` are absent.

**New runtime registration (no manifest change), for reviewers:**

- `chrome.scripting.registerContentScripts` gains one entry, id `quell-page-guard`:
  `js: ['page-guard.js']`, `matches: ['<all_urls>']`, `excludeMatches` = sites the user
  switched off or set to "stop script patches", `runAt: 'document_start'`, `allFrames: true`, `matchOriginAsFallback: true`,
  `world: 'MAIN'`, `persistAcrossSessions: true`. Same pattern as the existing YouTube MAIN-world
  scripts. The file is packaged; nothing is fetched or evaluated from the network.
- **New dynamic DNR rules** (`updateDynamicRules`, already used for the allowlist):
  - Strict mode, ids 100,000–109,999, priority 1100, one rule per site:
    `block` `sub_frame` and `script` requests with `domainType: thirdParty` and
    `initiatorDomains: [site]`, except the site itself and a fixed list of common libraries,
    captcha, payment and video hosts (`excludedRequestDomains`). Expires after 30 days; the user
    can turn it off per site from the popup.
  - Learned ad domains, ids 110,000–119,999, priority 1000, up to 100 domains per rule:
    `block` `sub_frame`, `script`, `image`, `xmlhttprequest` and `media` with
    `domainType: thirdParty` and `requestDomains`. **Never `main_frame`**, so a learned domain
    can still be opened on purpose. Expires after 30 days.
  - Both stay under a 5,000-rule budget shared with the allowlist (the allowlist keeps its
    rules first), the Chrome 120 limit.
- `chrome.storage.session` (already used) now also holds the hostnames of open tabs, so a site
  the user is visiting is never learned as an ad domain.

**No new network endpoints.** The extension still contacts only sponsor.ajay.app (SponsorBlock)
and extensionpay.com (the ExtensionPay library). The only new hostname in the packaged JS and
HTML is gitlab.com, in the attribution links for the two new lists.

**Privacy policy: changed** (last updated October 4, 2026). The packaged `privacy.html` and
`docs/privacy-policy.html` add a row on strict mode and learned ad domains (on the device only,
left out of backups; one-way hashes of the sites where a domain turned up; open-tab hostnames in
session storage), and say what a "Saw an ad?" draft contains. **The hosted copy must be
republished before submitting** (section 3).

---

## 3. Store listing

- **Item name and summary:** nothing to type. They come from the package and are unchanged.
- **Detailed description:** changed in en, zh_CN and zh_TW. Paste the fenced block under
  "Detailed description" from `store/LISTING.md`, `store/LISTING-zh_CN.md` and
  `store/LISTING-zh_TW.md`. Changes against the 2.4.0 copy:
  - A new section, "Protection from shady pages": pop-unders, click traps, fake chat and
    "Close Ad" overlays, unasked notification prompts, strict mode (30 days, one click turns it
    off for a site), learned ad domains (removable in Settings), and an honest "this catches a
    lot, not everything" with the "Saw an ad?" button.
  - Rule counts: about 130,000 on from the start (2.5.0 has 132,129) and about 213,000 in total
    (was 215,000; 2.5.0 has 213,012).
- **Privacy practices form:** re-paste the `scripting` and `storage` justifications from
  `store/PERMISSIONS.md`. `scripting` now names the page guard; `storage` names the strict-mode
  and learned-domain lists and the open-tab hostnames in session storage.
- **Privacy policy URL:** unchanged URL, new content. Publish the current
  `docs/privacy-policy.html` at the hosted URL before submitting.
- **Screenshots:** replace all five with the new 1280×800 PNGs in `store/screenshots/`, in file
  order (01 to 05). They were captured from this 2.5.0 store build: shot 1 shows "132,129
  blocking rules active" and the new "Saw an ad? Report it" link, and shot 5 shows the new
  Settings switches. They are not tracked in git.
- **Store icon, small promo tile, marquee:** unchanged.

---

## 4. Reviewer notes

Keep the standing notes from `docs/CHROME_WEB_STORE.md` and add this:

```
2.5.0 adds protection from pop-under windows, invisible click-trap layers, fake "Close Ad"
overlays and notification prompts the user did not ask for. This is done by a packaged script,
page-guard.js, registered with chrome.scripting.registerContentScripts in the main world (like
the existing YouTube scripts); it is not web-accessible and nothing is downloaded or evaluated
from the network. A site that keeps trying these tricks gets "strict mode" for 30 days (dynamic
DNR rules blocking its third-party frames and scripts, off per site from the popup), and ad
domains caught serving them are blocked for 30 days as subresources only, never as pages. Both
lists stay on the device and are shown in Settings. Two filter lists are added as static
rulesets: the Malicious URL Blocklist (URLhaus data, on by default) and the Phishing URL
Blocklist (off by default), the same builds uBlock Origin ships. No change to permissions, host
permissions, web-accessible resources or network endpoints. The privacy policy describes the
new on-device lists and the "Saw an ad?" mail draft.
```

---

## 5. Before uploading

`docs/RELEASE_CHECKLIST.md` step 4 says to commit and tag first:

- [x] Commit the 2.5.0 tree. `git status --porcelain -- src scripts filters package.json package-lock.json`
      must print nothing. Leave `docs/REVIEW_*.md`, `undefined/`, `dist/`, `release/` and
      `store/screenshots/*.png` out of the commit.
- [x] `git tag v2.5.0`, then fill in "Tagged commit" at the top and commit this doc.
- [x] From the tag, run `npm run build:store` and then `npm run package -- --skip-lists`. It
      must print the sha256 above with node v22.23.2. `package.mjs` warns if it prints a
      different one. A mismatch means the zip is not the tagged tree.
- [ ] Publish `docs/privacy-policy.html` to the hosted privacy URL.
- [ ] 2.4.0 published, or its review cancelled (section 0).

## 6. Verification of this zip

Kept short on purpose. The zip was unpacked and loaded in Playwright Chromium 131 (profile at a
short path; Cloudflare DoH for the real site), with Chrome's console logging on:

- The worker starts as 2.5.0 with no console output from the extension. It registers
  `quell-page-guard` in the main world next to the existing scripts, and enables the seven
  default rulesets (`urlhaus-filter` among them, `phishing-filter` off). No dynamic rules on a
  fresh profile.
- Popup and Settings open with no console errors.
- On a local fixture, a "Sign in with OAuth" button's `window.open` from a click opens its
  window; a catch-all pop-under on the next page does not.
- A YouTube watch page loads (200, about 4.7 s) and its video reaches readyState 4, with no
  page errors and no ad showing.

## 7. After publishing

- [ ] A sign-in-with-Google/Apple popup on a real site still opens
- [ ] Settings lists "Malicious URL Blocklist" as on and "Phishing URL Blocklist" as off
- [ ] The popup shows "Saw an ad? Report it" and the draft opens
- [ ] Buy → Restore still unverified against a published build
