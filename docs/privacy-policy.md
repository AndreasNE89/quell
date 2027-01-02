# StampStack Privacy Policy

**Effective date:** July 13, 2026  
**Last updated:** December 29, 2026

**Host this HTML for the Chrome Web Store:** publish [`privacy-policy.html`](./privacy-policy.html) at a stable HTTPS URL (GitHub Pages, your site, etc.) and paste that URL into the Store’s Privacy practices form.

## Short version

StampStack does **not** collect, sell, or transmit your browsing history. Filtering runs on your device. Settings stay in your browser’s local storage. Dark mode is free, and nothing in StampStack is for sale. The Firefox edition includes no payment library at all. On Chrome and Edge, if you bought dark mode, or opened its purchase or restore page, while it was a paid add-on, the ExtensionPay library may still hold a license key and, if you paid or signed in, your purchase email in the browser’s synced storage, which Chrome or Edge copies to the other browsers where you are signed in with sync turned on (see **Earlier purchases** below).

## Who we are

StampStack is a browser extension that blocks ads and trackers using Declarative Net Request (Manifest V3) and local cosmetic/scriptlet filters. An optional, free dark mode can darken ordinary web pages.

## Data we collect

**We do not collect personal data on StampStack servers.** StampStack does not operate analytics, crash reporting, advertising identifiers, or remote logging of browsing activity.

| Category | Practice |
|----------|----------|
| Browsing activity | Not sent to us. Network blocking is applied by your browser’s Declarative Net Request engine using rules shipped in the extension package. |
| Settings & allowlist | Stored locally via `storage.local` on your device. Not uploaded, and not synced to your other browsers. There is one set of settings for normal and private/Incognito windows, as in uBlock Origin: a site switch, repair step, dark-mode choice or picked element you set in a private window is saved with the others and applies in normal windows too. |
| Strict mode and learned ad domains | When StampStack's pop-up guards catch a site misbehaving, the site's name can be put on a **strict mode** list, and the domain an ad came from on a **learned ad domains** list. Both lists are stored in `chrome.storage.local` on your device, never uploaded, and left out of settings backups; Settings shows them and lets you remove entries. To learn a domain only once it has turned up on several different sites, StampStack keeps short one-way hashes of those sites, not their names. To avoid ever blocking a site you visit, it also keeps the names of the sites open in your tabs in `chrome.storage.session`, which Chrome clears when you close the browser. |
| Statistics | Any on-device counters (e.g. badge hints) stay local when available. StampStack does not sync them to a server. |
| Rating prompt | StampStack keeps a few counters in `storage.local` to decide when to show a one-time "Enjoying StampStack?" card in its popup: the install date, a running count of blocked requests (or, where the browser does not report those, of pages it filtered; if an earlier dark-mode purchase is restored on Chrome/Edge, that count is raised to the level at which the card can show), and whether you rated, dismissed or answered the card. They stay on your device and are never sent anywhere. |
| Dark mode preview (earlier Chrome/Edge versions) | While dark mode was paid, **Try it here for 10 minutes** stored the name of that site and when the preview started and ended in `storage.local`. The preview is no longer offered. A record from it may remain on your device and is never sent anywhere. |
| Uninstall survey and feedback page (only if you use them) | When you remove StampStack, the browser opens a short optional survey, and **Send feedback** in Settings (or **Something's off?** on the rating card) opens a feedback page. Both are on `ext-feedback.andreas-nelvik-engebretsen.workers.dev`. On Chrome and Edge, the page address carries the extension name, its version and the language of your browser's interface; on **Firefox**, the page address carries only the extension name (no version or language). They receive only what you choose to submit there. Like any web page, they also receive your IP address and the standard headers your browser sends; the IP address is used only to limit how many answers can be sent per minute and is never stored with an answer, and an answer is stored with its date only, not the time. There are no identifiers: no user or device id, no browsing history, no settings. You can close either page without sending anything. |
| Page analysis (on your device) | To show you what a page connects to, and to power the element picker and your own filters, StampStack reads the current page in your browser: the addresses it references and the elements its rules match. **None of this is transmitted anywhere** — not to us, not to any third party. It exists only for as long as the page is open, and the popup is the only thing that ever sees it. |
| Breakage reports (only if you start one) | If you use **Still broken? Tell the developer**, StampStack composes an email and opens it in your own mail app. **StampStack does not send it** — you read, edit and send it yourself, or close it. The draft contains the site's hostname and StampStack's own settings (version, filter-list date, which lists are on, whether StampStack is paused, repair step, how many of your own filters apply to the site, dark mode and the YouTube switches, browser version). It never contains the text of your filters. It contains nothing about the page itself: no page content, no full URL, and none of what the page report observed. **Saw an ad? Report it** works the same way: a draft you send yourself, with the same settings, which pop-up guards and strict mode are on, how many domains StampStack has learned, and what the guards stopped on that page (how many pop-ups and overlays, and the hostnames they came from or led to). |
| Earlier purchases (Chrome/Edge only) | Dark mode is now free and there is nothing to buy. The Firefox edition does not include ExtensionPay and never uses synced storage. On Chrome and Edge, if you bought dark mode earlier, ExtensionPay / Stripe processed the payment and may have collected an email for the receipt. StampStack caches the license status (paid flag and time of the last check, plus the purchase email for earlier buyers) in `storage.local`. **Synced storage:** On Chrome and Edge, StampStack includes the ExtensionPay library, which keeps its own data in `chrome.storage.sync`. It always records the date the extension was installed. If you ever opened the purchase or restore page, it also holds a license key, together with the account details ExtensionPay returns for that key (including the purchase email, if you paid or signed in). Chrome syncs `chrome.storage.sync` to the other browsers where you are signed in with sync turned on, so StampStack in those browsers uses the same key (Microsoft Edge does the same through Edge sync); if you are not signed in, or sync is off, it stays on this device. **Browsing history and allowlist are not sent** to the payment provider. |
| SponsorBlock (on by default) | The **Auto-skip sponsor segments** toggle is **on by default**. While it is on, StampStack asks the community SponsorBlock API (`sponsor.ajay.app`) which segments to skip. It sends only the **first 4 characters of a SHA-256 hash of the YouTube video id** — never the video id itself, the page URL, or any account identifier — and the request is made without cookies or credentials. The API answers with every video sharing that 4-character prefix, and the right one is selected on your device. You can also choose which segment types to skip; StampStack asks only for the ones you picked, and turning them all off stops these requests entirely. |

## Permissions

| Permission | Why |
|------------|-----|
| `alarms` | Schedule local dark-mode start and end transitions without polling. |
| `declarativeNetRequest` | Apply filter rules without reading page content on the network path. |
| `scripting` | Inject cosmetic filters, approved scriptlets, and optional dark-mode CSS. |
| `storage` | Save preferences, site allowlist, and license cache locally; the ExtensionPay library uses synced storage as described under **Earlier purchases**. |
| Host access `<all_urls>` | Required so blocking, cosmetics, and optional page darkening can work on websites generally. |

## Third parties

Filter lists (e.g. EasyList and related community lists) are compiled into the extension when a release is built. StampStack does **not** download filter lists while you browse, and never contacts a list publisher from your browser.

**ExtensionPay (Chrome/Edge only):** StampStack no longer sells anything. The Firefox edition omits ExtensionPay completely. On Chrome and Edge, StampStack keeps the [ExtensionPay](https://extensionpay.com) library (Stripe under the hood) for people who bought dark mode earlier. StampStack contacts ExtensionPay only if a purchase or restore was started, here or in another browser that shares your browser sync: when you use the restore or refresh buttons in Settings, and when the extension re-checks the license status (at browser start, every few hours, and when you open its popup or Options). We do not sell or share browsing data.

**Feedback pages:** The optional uninstall survey and feedback page are served from `ext-feedback.andreas-nelvik-engebretsen.workers.dev` (Cloudflare Workers), run by the developer. They receive only what you submit (plus the extension name, and on Chrome/Edge the version and interface language; Firefox sends only the extension name).

**SponsorBlock:** Segment lookups go to the [SponsorBlock](https://sponsor.ajay.app) community service. Auto-skip is **on by default**; while it is on, each lookup sends a 4-character SHA-256 hash prefix of the video id (not the video id, not the page URL) with no cookies attached. You can choose which segment types to skip in Options — StampStack requests only the ones you picked — and turning them all off stops these requests entirely.

## Children

StampStack is not directed at children under 13 and does not knowingly collect children’s data.

## Changes

We may update this policy when the extension’s data practices change. The effective date above will be revised accordingly.

## Contact

Email: hakka_kanon@live.no  
Or contact the publisher via the Chrome Web Store, Microsoft Edge Add-ons, or Firefox Add-ons listing for StampStack.
