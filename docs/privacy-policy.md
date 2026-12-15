# StampStack Privacy Policy

**Effective date:** July 13, 2026  
**Last updated:** December 15, 2026

**Host this HTML for the Chrome Web Store:** publish [`privacy-policy.html`](./privacy-policy.html) at a stable HTTPS URL (GitHub Pages, your site, etc.) and paste that URL into the Store’s Privacy practices form.

## Short version

StampStack does **not** collect, sell, or transmit your browsing history. Filtering runs on your device. Settings stay in your browser’s local storage. An optional one-time purchase for dark mode is processed by ExtensionPay (Stripe); we do not receive your browsing history as part of payment. If you start a purchase or a restore, the ExtensionPay library stores a license key — and, once you have paid or signed in, your purchase email — in Chrome’s synced storage, which Chrome copies to the other browsers where you are signed in with sync turned on (see **Optional purchase** below).

## Who we are

StampStack is a browser extension that blocks ads and trackers using Declarative Net Request (Manifest V3) and local cosmetic/scriptlet filters. An optional paid add-on can darken ordinary web pages.

## Data we collect

**We do not collect personal data on StampStack servers.** StampStack does not operate analytics, crash reporting, advertising identifiers, or remote logging of browsing activity.

| Category | Practice |
|----------|----------|
| Browsing activity | Not sent to us. Blocking uses Chrome’s DNR engine and the filter rules packaged into the extension. |
| Settings & allowlist | Stored locally via `chrome.storage.local` on your device. Not uploaded, and not synced to your other browsers. There is one set of settings for normal and Incognito windows, as in uBlock Origin: a site switch, repair step, dark-mode choice or picked element you set in an Incognito window is saved with the others and applies in normal windows too. |
| Strict mode and learned ad domains | When StampStack's pop-up guards catch a site misbehaving, the site's name can be put on a **strict mode** list, and the domain an ad came from on a **learned ad domains** list. Both lists are stored in `chrome.storage.local` on your device, never uploaded, and left out of settings backups; Settings shows them and lets you remove entries. To learn a domain only once it has turned up on several different sites, StampStack keeps short one-way hashes of those sites, not their names. To avoid ever blocking a site you visit, it also keeps the names of the sites open in your tabs in `chrome.storage.session`, which Chrome clears when you close the browser. |
| Statistics | On-device only when available. Not synced to a StampStack server. |
| Rating prompt | StampStack keeps a few counters in `chrome.storage.local` to decide when to show a one-time "Enjoying StampStack?" card in its popup: the install date, a running count of blocked requests (or, where Chrome does not report those, of pages it filtered; the first time you buy or restore dark mode, that count is raised to the level at which the card can show), and whether you rated, dismissed or answered the card. They stay on your device and are never sent anywhere. |
| Dark mode preview | If you choose **Try it here for 10 minutes**, StampStack stores the name of that site and when the preview started and ends in `chrome.storage.local`, so the preview ends on time and is offered once a day. It stays on your device and is never sent anywhere. |
| Uninstall survey and feedback page (only if you use them) | When you remove StampStack, Chrome opens a short optional survey, and **Send feedback** in Settings (or **Something's off?** on the rating card) opens a feedback page. Both are on `ext-feedback.andreas-nelvik-engebretsen.workers.dev`. They receive only what you choose to submit there, plus the extension name, its version and the language of your browser's interface, which are part of the page address. Like any web page, they also receive your IP address and the standard headers your browser sends; the IP address is used only to limit how many answers can be sent per minute and is never stored with an answer, and an answer is stored with its date only, not the time. There are no identifiers: no user or device id, no browsing history, no settings. You can close either page without sending anything. |
| Page analysis (on your device) | To show you what a page connects to, and to power the element picker and your own filters, StampStack reads the current page in your browser: the addresses it references and the elements its rules match. **None of this is transmitted anywhere** — not to us, not to any third party. It exists only for as long as the page is open, and the popup is the only thing that ever sees it. |
| Breakage reports (only if you start one) | If you use **Still broken? Tell the developer**, StampStack composes an email and opens it in your own mail app. **StampStack does not send it** — you read, edit and send it yourself, or close it. The draft contains the site's hostname and StampStack's own settings (version, filter-list date, which lists are on, whether StampStack is paused, repair step, how many of your own filters apply to the site, dark mode and the YouTube switches, browser version). It never contains the text of your filters. It contains nothing about the page itself: no page content, no full URL, and none of what the page report observed. **Saw an ad? Report it** works the same way: a draft you send yourself, with the same settings, which pop-up guards and strict mode are on, how many domains StampStack has learned, and what the guards stopped on that page (how many pop-ups and overlays, and the hostnames they came from or led to). |
| Optional purchase | If you buy dark mode, ExtensionPay / Stripe process payment and may collect an email for receipt and restore. StampStack caches the license status (paid flag, time of the last check, and purchase email) in `chrome.storage.local`. **Synced storage:** StampStack includes the ExtensionPay library, which keeps its own data in `chrome.storage.sync`. It always records the date the extension was installed. When you start a purchase or a restore, it also stores a license key, together with the account details ExtensionPay returns for that key — once you have paid or signed in, including your purchase email. Chrome syncs `chrome.storage.sync` to the other browsers where you are signed in with sync turned on, so StampStack in those browsers uses the same key; if you are not signed in, or sync is off, it stays on this device. **Browsing history and allowlist are not sent** to the payment provider. |
| SponsorBlock (on by default) | The **Auto-skip sponsor segments** toggle is **on by default**. While it is on, StampStack asks the community SponsorBlock API (`sponsor.ajay.app`) which segments to skip. It sends only the **first 4 characters of a SHA-256 hash of the YouTube video id** — never the video id itself, the page URL, or any account identifier — and the request is made without cookies or credentials. The API answers with every video sharing that 4-character prefix, and the right one is selected on your device. You can also choose which segment types to skip; StampStack asks only for the ones you picked, and turning them all off stops these requests entirely. |

## Permissions

| Permission | Why |
|------------|-----|
| `declarativeNetRequest` | Apply filter rules on the network path. |
| `scripting` | Inject cosmetic filters, approved scriptlets, and optional dark-mode CSS. |
| `storage` | Save preferences, site allowlist, and license cache locally; the ExtensionPay library uses synced storage as described under **Optional purchase**. |
| Host access `<all_urls>` | Required for a general-purpose ad/tracker blocker (and optional page darkening). |

## Third parties

Filter lists are compiled into the extension when a release is built. StampStack does **not** download filter lists while you browse, and never contacts a list publisher from your browser.

**Optional payments:** Dark mode unlock uses [ExtensionPay](https://extensionpay.com) (Stripe under the hood). Contacting ExtensionPay happens only when you open checkout or restore a purchase, and — once you have done either, here or in another browser that shares your Chrome sync — when the extension re-checks the license status (at browser start, every few hours, and when you open its popup or Options). We do not sell or share browsing data.

**Feedback pages:** The optional uninstall survey and feedback page are served from `ext-feedback.andreas-nelvik-engebretsen.workers.dev` (Cloudflare Workers), run by the developer. They receive only what you submit, plus the extension name, version and interface language.

**SponsorBlock:** Segment lookups go to the [SponsorBlock](https://sponsor.ajay.app) community service. Auto-skip is **on by default**; while it is on, each lookup sends a 4-character SHA-256 hash prefix of the video id (not the video id, not the page URL) with no cookies attached. Turn off **Auto-skip sponsor segments** in Options to stop these requests.

## Contact

Email: hakka_kanon@live.no  
Or contact the publisher via the Chrome Web Store listing for StampStack.
