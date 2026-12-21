# Submitting StampStack 2.7.4

A small fix release. Permissions, rulesets and filter lists are unchanged from 2.7.3.

**Package:** `release/stampstack-2.7.4.zip`
**sha256:** `e22fbeafe86fd362f5a212174521a7f0f2bd8c75019107b09f2c2b2114f10cd3`
**Toolchain:** node v22.23.2, Windows
**Built from:** `f187711c30f2ff515ad9fb72ac4cd103608bf0d8`, tag `v2.7.4`

Gate: typecheck, `npm test` (1,132 pass, 0 fail), `npm run smoke-extpay`, obfuscation scan. Against the
2.7.3 zip, only `content.js`, `dark-mode.css`, `manifest.json` (`version`), `options.html` and
`privacy.html` differ. Updating 2.7.3 to 2.7.4 with a dark tab open, then switching dark mode off, was
checked in Chromium.

## What's new (paste-ready)

```
2.7.4
• Sponsor segments are skipped again when a YouTube video loops or is replayed.
• Settings no longer flashes a Buy button before it loads. Dark mode is free.
• Pages you open with dark mode off no longer carry a StampStack marker.
```

## Store listing

- Paste the six corrected descriptions (de, es, fr, ja, pt_BR, ru) from `store/LISTING-2026-12.md`,
  section 4.
- Reviewer notes changed: paste them again from `docs/CHROME_WEB_STORE.md`.
- The hosted privacy policy already matches this version.
