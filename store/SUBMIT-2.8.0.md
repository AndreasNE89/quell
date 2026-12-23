# Submitting StampStack 2.8.0

A design release: new popup, new settings page, new icon. Permissions, rulesets and filter lists are
unchanged from 2.7.4, which is what the store serves (checked 2026-12-23).

**Package:** `release/stampstack-2.8.0.zip`
**sha256:** `4b14a1650cb43b8aca7882a3c61b190cc9454ba29d21501e34f2d6ac8f8a3c47`
**Toolchain:** node v22.23.2, Windows
**Built from:** `33b1c267ddad82f1adaccf993004b68fab3054bd`, tag `v2.8.0`

Gate: typecheck, `npm test` (1,135 pass, 0 fail), `npm run smoke-extpay`, obfuscation scan. The unzipped
package was loaded in Chromium: popup and settings open without console errors.

## What's new (paste-ready)

```
2.8.0
• A new popup: the site's name and its switch sit on one large stamp, so you can see at a glance whether StampStack is on.
• Settings has a contents list, so you can jump straight to the part you need.
• A new icon. Blocking, filter lists and permissions work as before.
```

## Store listing

- Replace the icon, `store/promo-small.png`, `store/promo-marquee.png` and the five images in
  `store/screenshots/` (in number order). All of them show the old design in the store.
- The descriptions and the privacy policy have not changed. If the six corrected descriptions from
  `store/LISTING-2026-12.md`, section 4, are not in the store yet, paste them now.
