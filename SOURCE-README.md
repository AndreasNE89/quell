# Building StampStack for Firefox from source

## Environment
- Node.js 18+ (tested with Node 22 LTS on Linux/Windows)
- npm (bundled with Node.js)

## Build steps
```bash
npm ci
npm run build:firefox
```

## Output
The unpacked Firefox Manifest V3 extension is written to `dist-firefox/`, which matches the submitted add-on `.zip` archive (excluding zip entry metadata).

## Notes for AMO reviewers
- `npm run build:firefox` compiles the committed filter lists in `filters/` (`scripts/compile-filters.mjs`) and runs `scripts/build.mjs --target=firefox --store` to bundle all TypeScript entries with esbuild using syntax-only simplification (`minifyWhitespace: false`, `minifyIdentifiers: false`) so all built scripts remain readable.
- `background.js` runs as an MV3 module event page (`background.scripts`).
- Static `declarativeNetRequest` rulesets are coalesced per list (`scripts/lib/firefox-rulesets.mjs`) so all 7 default lists (~132k EasyList, EasyPrivacy, uBlock Origin, and URLhaus entries) fit within Firefox's `GUARANTEED_MINIMUM_STATIC_RULES` (30,000) ceiling and stay well under the 4 MiB per-file JSON limit.
- All filter lists are compiled offline at build time; StampStack never downloads filter lists or remote executable code at runtime. (The `COINMINER_USAGE_DETECTED` linter warning on `generated/rulesets/easyprivacy.json` is EasyPrivacy's static DNR `"block"` rule targeting cryptominer domains.)
- `data_collection_permissions.required` is `["none"]`. StampStack collects no personal data, analytics, or browsing history. On Firefox:
  - ExtensionPay is excluded entirely (dark mode is free and nothing is sold).
  - The optional feedback and uninstall survey URLs (`ext-feedback.andreas-nelvik-engebretsen.workers.dev`) omit version and language query parameters (`?ext=stampstack` only).
  - Optional YouTube SponsorBlock lookups (`sponsor.ajay.app`, toggleable in popup and Settings) send only the first 4 hex characters of a SHA-256 hash of the video ID (k-anonymous prefix) with `credentials: "omit"` and no user or device identifiers.
