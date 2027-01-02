# Permission justifications (Chrome Web Store)

Paste into the dashboard when asked why each permission is needed. Keep answers factual and tied to the single purpose: **blocking ads and trackers**.

## alarms

Required to schedule local start and end boundaries for the optional dark-mode daily schedule without polling open tabs in the background.

## declarativeNetRequest

Required to apply Declarative Net Request rulesets that block or redirect ad and tracker network requests. This is the primary Manifest V3 mechanism for an ad blocker.

## scripting

Required to inject cosmetic CSS and approved scriptlets into pages so leftover ad UI and common tracking scripts can be neutralized after the network layer. It also registers a packaged page script (`page-guard.js`, main world) that stops pop-under windows, invisible click-trap layers and notification prompts the user did not ask for.

## storage

Required to persist user settings (enabled filter lists, preferences) and the per-site allowlist locally on the device (`chrome.storage.local`). The strict-mode site list and learned ad domains are kept there too, and the hostnames of open tabs in `chrome.storage.session` (cleared when the browser closes), so a site the user visits is never learned as an ad domain. Data is not uploaded to StampStack servers. The optional ExtensionPay payment library also uses `chrome.storage.sync`: it always records the install date there, and once the user starts a purchase or a restore, a license key and the account details for it (with the purchase email once the user has paid or signed in). Chrome syncs that storage across the user's signed-in browsers.

## Host permission: &lt;all_urls&gt;

Required for a general-purpose ad and tracker blocker that works across websites the user visits. Without broad host access, StampStack cannot apply blocking and cosmetics on arbitrary sites.

## Not requested (intentionally)

| Permission | Why omitted |
|------------|-------------|
| `tabs` | Not needed; host access covers URL context for our use cases. |
| `webNavigation` | Dev-only (`npm run build -- --dev-feedback`), where it only resets the per-tab badge counter. Store builds omit it — cosmetics and scriptlets are applied by registered content scripts, so no navigation-event permission is needed. |
| `declarativeNetRequestFeedback` | Dev-only (`npm run build -- --dev-feedback`). Store builds omit it so we do not request unused capabilities. |
| `webRequest` / `webRequestBlocking` | MV2-era; not used. |
| `cookies` / `history` / `identity` | Not used. |
