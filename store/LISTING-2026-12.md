# StampStack store listing, December 2026 (written to be found in search)

> **Shipped in 2.6.1 (tag `v2.6.1`, not uploaded yet; see `store/SUBMIT-2.6.1.md`):**
>
> - Section 1 **Name**: the fallback, "StampStack — Ad Blocker for Pop-ups & Trackers, YouTube
>   Sponsor Skip". The YouTube gate was not passed: `npm run ad-audit` passed but saw no
>   pre-roll even with blocking paused, and the manual watch with a known pre-roll was not done.
> - Section 1 **Summary**, as written.
> - Section 4 zh_CN and zh_TW **Name** and **Summary**, as written. Native review still pending.
> - Paste checklist A (steps 1 to 3) is done. The "Item name" and "Summary" blocks in
>   `store/LISTING*.md` already match the package; their descriptions do not yet (D).
>
> **Not shipped (pasted in the dashboards):** the descriptions in sections 1 and 4, everything in
> section 3 (Edge), and checklists B, C and D.

A new listing package for StampStack (Chrome Web Store id `hfioggmggaefiiaehnfoiaajcdodnkkd`) and
a first Edge Add-ons listing. The aim is search. StampStack has about 6 users (Chrome-Stats,
2026-11-30). The current title, "Ad & Tracker Blocker", leaves out the words people type: "ad
blocker", "YouTube" and "pop-up".

`store/LISTING.md`, `store/LISTING-zh_CN.md` and `store/LISTING-zh_TW.md` are left as they are.
They describe the listing that is live now. Once this package ships, copy what you used back
into them so there is one source of truth again.

Every claim here was checked against 2.6.0 the same way `LISTING.md` checks its claims (see "Where
the claims come from" there). Rule counts are from `src/generated/meta.json`: 132,129 on by
default and 213,012 across all eleven lists. The privacy lines are the current listing's privacy
lines, unchanged. They match `docs/privacy-policy.md` (last updated 2026-11-28).

**Read this first: the name and summary come from the package.** The Chrome Web Store dashboard
shows "Title from package" and "Summary from package". Edge reads its **Extension name** and
**Short description** from the manifest too. Both resolve to `extName` and `extDescription` in
`src/_locales/<locale>/messages.json`. So a new name or summary means editing those three
`messages.json` files, building, and uploading a new version (for example 2.6.1). You cannot
paste them into either dashboard. Everything else (description, category, Edge search terms) is
pasted.

---

## 1. Chrome Web Store (English, default listing)

### Name: `extName` in `src/_locales/en/messages.json`

**Gate: pick the name after the YouTube check.** The repo's own evidence says YouTube pre-roll can
still get through (`docs/youtube-features-audit.json`: "Pre-roll may still appear";
`docs/POST_RELEASE_PHASE_REVIEW.md`; `docs/REVIEW_2026-09-24.md`: later pre-rolls and mid-rolls in
the single-page app are not skipped). The title is the claim people judge by, so before building
2.6.1 run `npm run ad-audit` plus the manual "one YouTube watch with known pre-roll" from
`docs/AD_AUDIT.md`.

**If pre-roll is gone** (audit passes). 55 characters, of 75 allowed.

```
StampStack — Ad Blocker for YouTube, Pop-ups & Trackers
```

**If pre-roll still plays** (audit fails, or was not run). 68 characters, of 75 allowed. It keeps
"YouTube" in the title and claims only what is verified: sponsor segments are skipped.

```
StampStack — Ad Blocker for Pop-ups & Trackers, YouTube Sponsor Skip
```

A shorter second choice for the same case, which at least puts YouTube last. 56 characters.

```
StampStack — Ad Blocker: Pop-ups, Trackers & YouTube Ads
```

The toolbar tooltip (`action.default_title`) stays the short `StampStack`.

### Summary: `extDescription` in `src/_locales/en/messages.json`

129 characters, of 132 allowed.

```
Free ad blocker for ads, pop-ups and trackers. Cuts YouTube ads, skips sponsor segments. Fix broken sites with blocking still on.
```

### Description: dashboard, Store listing, Description

6,266 characters, of 16,000 allowed. The lines are not hard-wrapped, because the dashboard keeps every line break.

```
One lightweight extension for Ads + Pop-ups + Trackers + YouTube Sponsor Skip + Element Picker (Alt+Shift+X) + Free Dark Mode.

StampStack is a free ad blocker. It blocks ads, pop-ups, pop-unders and trackers, cuts down YouTube ads and skips sponsor segments, and blocks known malware sites.
It starts working as soon as you install it. No account, no telemetry, nothing to set up.
If a site breaks, fix it in steps without turning ad blocking off. Point at anything else that annoys you and hide it with a click.
Click the toolbar icon on any page to see which known trackers that page contacted, and which of them StampStack has rules for.
Ad blocking and dark mode are both free and stay free — no subscription or paywall.

Ads, trackers and malware
• About 130,000 rules are on from the start. They come from EasyList, EasyPrivacy, uBlock Origin's ads and badware filter lists and the Malicious URL Blocklist, and uBlock Origin's Unbreak list keeps them from breaking sites. Optional lists for cookie banners, phishing sites and Chinese-language sites bring the total to about 213,000
• Malware sites are blocked even when you open one directly, not only when a page loads something from one. A phishing list is in Settings (off by default)
• Many "please turn off your ad blocker" messages are blocked
• Cookie banners are blocked once you turn on the EasyList Cookie list in Settings (it is off by default)

Pop-ups, pop-unders and shady pages
• Pop-unders (windows that open behind yours) and pages that hijack your click to open an ad in a new tab
• Some sites cover the page with an invisible layer that catches your first click, or show fake chat and "Close Ad" pop-ups. StampStack stops these by what they do, so it also works on sites no filter list knows yet. Windows you open on purpose, such as sign-in, payment and share windows, still open
• "Allow notifications?" prompts that appear without you clicking anything are answered "not now" without being shown
• When a site keeps trying these tricks, StampStack puts it in strict mode for 30 days and blocks frames and scripts from other sites there. The popup tells you, and one click turns strict mode off for that site
• Domains caught serving these ads can be blocked for 30 days. You can see and remove them in Settings, and switch each of these protections off there
• This catches a lot, not everything. If you still see an ad, "Saw an ad? Report it" in the popup drafts an email you can send yourself

YouTube ads, Shorts and sponsor segments
• Hides promoted videos and "Sponsored" tiles, and removes ad data from the video player
• Skips sponsor segments using the community SponsorBlock database. Only sponsors are skipped by default; turn on intros, outros, self-promotion and more in Settings
• Skipped something you wanted to see? The notice has an Undo
• Can block Shorts: it hides Shorts shelves and sends Shorts pages back to the home page (off by default)
• YouTube changes often. This cuts ads down; it can't promise a YouTube with no ads

See which trackers a page contacts
• Click the toolbar icon on any site to see the known trackers that page reached out to, by name (Google Analytics, Criteo, Taboola and others), and which ones StampStack has rules for
• When rules made for that site hide ad slots, it counts those too
• All of this is worked out in your browser. Nothing is sent anywhere to produce it

If a site breaks, fix it without turning blocking off
• Most broken pages come from element hiding (hiding leftover ad boxes) or a script patch (a small script StampStack adds to a page to switch off ads or ad-blocker checks), not from blocking itself
• So "Site broken?" in the popup works in steps: stop hiding elements, then also stop script patches, and only as a last resort turn blocking off for that site
• The first two steps keep ad and tracker blocking on
• Still broken? One click drafts an email to the developer, copies it when it can, and opens your email app if you have one. You read it and send it yourself; StampStack sends nothing. The draft has the site name, your StampStack version and settings, and your browser version. No page content, not even the full address

Hide anything with a click
• Click "Hide an element" in the popup, or press Alt+Shift+X, then point at what annoys you. It stays hidden on that site
• StampStack avoids the auto-generated names many sites change with every update, so the rule is more likely to keep working after the site changes
• You can also write your own rules in Settings, under My filters

Optional dark mode (free, with daily schedule)
• A dark theme for ordinary web pages, with per-site overrides and a custom daily schedule
• Pages that are already dark are left alone instead of being flipped to light
• It is separate from ad blocking, which is free and stays free

Honest about what it is doing
• The rule count shows what Chrome actually loaded. If Chrome's shared rule limit forces a list off, StampStack says so instead of quietly claiming full protection
• Settings shows how old the filter lists are. They are built into each release, so they update when StampStack does
• On pages it can't run on, it says so instead of showing controls that do nothing

Privacy
• No account, no analytics, no telemetry
• Your settings and site choices stay in your browser
• Filter lists are built into the extension, so no lists are downloaded while you browse
• Sponsor-segment lookups identify the video only by the first 4 characters of a hash of its ID. They never send the video ID or the page address, and carry no cookies. You can narrow them or switch them off in Settings
• Dark mode is free and requires no payment or account
• ExtensionPay's library is bundled for earlier supporters: it stores the install date (and, if a legacy dark-mode purchase is restored, an ExtensionPay license key and purchase email) in Chrome's synced storage, which Chrome copies to your other browsers signed in with sync on. No browsing data is shared with ExtensionPay / Stripe
• Export your settings to a file and import them again at any time

Tips
• After you install it, just browse. Blocking starts right away
• If a site looks wrong, open the popup and use "Site broken?" before turning anything off
• Alt+Shift+X starts the element picker without opening the popup
• Earlier supporter? Restore a legacy dark-mode receipt in Settings if needed
```

### Category

**Privacy & Security (no change).** uBlock Origin Lite and the other blockers that rank are in it.
Search ranking on the Chrome Web Store does not depend on the category, but browsing does, and
this is where people look for blockers. The market report found no category mistake for
StampStack. The one it found was Clipwell's.

### Search terms the copy targets (for your information; do not paste these anywhere)

The Chrome Web Store has no keyword field. Words count only where they appear naturally in the
name, summary and description.

| Term | Where it appears |
|---|---|
| ad blocker | name, summary, first line of the description |
| YouTube ad blocker / YouTube ads | name, summary, description heading "YouTube ads, Shorts and sponsor segments" |
| pop-up blocker / pop-ups / pop-unders | name, summary, description heading "Pop-ups, pop-unders and shady pages" |
| tracker blocker / trackers | name, summary, description heading "See which trackers a page contacts" |
| free ad blocker | summary, first line of the description |
| skip sponsors / SponsorBlock | summary, YouTube section |
| malware blocker / malware sites | first line of the description, the "Ads, trackers and malware" heading |
| block YouTube Shorts | YouTube section |
| cookie banners | "Ads, trackers and malware" section |
| hide elements / element picker | "Hide anything with a click" section |
| anti-adblock ("turn off your ad blocker") | "Ads, trackers and malware" section |
| uBlock Origin, EasyList | attribution of the filter lists only, never as a comparison |

Left out on purpose:

- **"adblock" as one word.** It would read as forced.
- **"uBlock Origin alternative" and any other competitor named as a comparison.** That is keyword
  spam under the Chrome Web Store's policy, and naming uBlock Origin would invite a mix-up.
- **"best", "#1", "fastest".** None of them can be shown to be true.

---

## 2. addons.mozilla.org

Not applicable. StampStack is not on Firefox, and the market report advises against porting it
for now: the full uBlock Origin is still supported there, and the rule API is different.

---

## 3. Edge Add-ons (new listing)

### Extension name and Short description

Both are read from the same package: the name and summary in section 1, and their translations in
section 4. You cannot edit them in Partner Center.

**Name length.** Microsoft's publishing docs (checked 2026-12-01) give no limit for the extension
name, and every name in section 1 is within the manifest's limit of 75. The workflow brief
assumed a limit of 45, which I could not confirm. If Partner Center rejects the name, use a
variant of 45 characters or fewer. It needs its own `extName` in an Edge-only build, so use it
only if you have to. The same YouTube gate as section 1 applies.

If the YouTube pre-roll check passes. 44 characters.

```
StampStack — Ad & Pop-up Blocker for YouTube
```

If it fails, or was not run. 41 characters. ("Ad Blocker for Pop-ups & Trackers" would be 46, one over.)

```
StampStack — Ad, Pop-up & Tracker Blocker
```

### Description: Partner Center, Store listings, Details for English, Description

6,288 characters. Edge requires at least 250 and allows up to 10,000. It is the Chrome text with the four
places that said "Chrome" made browser-neutral.

```
One lightweight extension for Ads + Pop-ups + Trackers + YouTube Sponsor Skip + Element Picker (Alt+Shift+X) + Free Dark Mode.

StampStack is a free ad blocker. It blocks ads, pop-ups, pop-unders and trackers, cuts down YouTube ads and skips sponsor segments, and blocks known malware sites.
It starts working as soon as you install it. No account, no telemetry, nothing to set up.
If a site breaks, fix it in steps without turning ad blocking off. Point at anything else that annoys you and hide it with a click.
Click the toolbar icon on any page to see which known trackers that page contacted, and which of them StampStack has rules for.
Ad blocking and dark mode are both free and stay free — no subscription or paywall.

Ads, trackers and malware
• About 130,000 rules are on from the start. They come from EasyList, EasyPrivacy, uBlock Origin's ads and badware filter lists and the Malicious URL Blocklist, and uBlock Origin's Unbreak list keeps them from breaking sites. Optional lists for cookie banners, phishing sites and Chinese-language sites bring the total to about 213,000
• Malware sites are blocked even when you open one directly, not only when a page loads something from one. A phishing list is in Settings (off by default)
• Many "please turn off your ad blocker" messages are blocked
• Cookie banners are blocked once you turn on the EasyList Cookie list in Settings (it is off by default)

Pop-ups, pop-unders and shady pages
• Pop-unders (windows that open behind yours) and pages that hijack your click to open an ad in a new tab
• Some sites cover the page with an invisible layer that catches your first click, or show fake chat and "Close Ad" pop-ups. StampStack stops these by what they do, so it also works on sites no filter list knows yet. Windows you open on purpose, such as sign-in, payment and share windows, still open
• "Allow notifications?" prompts that appear without you clicking anything are answered "not now" without being shown
• When a site keeps trying these tricks, StampStack puts it in strict mode for 30 days and blocks frames and scripts from other sites there. The popup tells you, and one click turns strict mode off for that site
• Domains caught serving these ads can be blocked for 30 days. You can see and remove them in Settings, and switch each of these protections off there
• This catches a lot, not everything. If you still see an ad, "Saw an ad? Report it" in the popup drafts an email you can send yourself

YouTube ads, Shorts and sponsor segments
• Hides promoted videos and "Sponsored" tiles, and removes ad data from the video player
• Skips sponsor segments using the community SponsorBlock database. Only sponsors are skipped by default; turn on intros, outros, self-promotion and more in Settings
• Skipped something you wanted to see? The notice has an Undo
• Can block Shorts: it hides Shorts shelves and sends Shorts pages back to the home page (off by default)
• YouTube changes often. This cuts ads down; it can't promise a YouTube with no ads

See which trackers a page contacts
• Click the toolbar icon on any site to see the known trackers that page reached out to, by name (Google Analytics, Criteo, Taboola and others), and which ones StampStack has rules for
• When rules made for that site hide ad slots, it counts those too
• All of this is worked out in your browser. Nothing is sent anywhere to produce it

If a site breaks, fix it without turning blocking off
• Most broken pages come from element hiding (hiding leftover ad boxes) or a script patch (a small script StampStack adds to a page to switch off ads or ad-blocker checks), not from blocking itself
• So "Site broken?" in the popup works in steps: stop hiding elements, then also stop script patches, and only as a last resort turn blocking off for that site
• The first two steps keep ad and tracker blocking on
• Still broken? One click drafts an email to the developer, copies it when it can, and opens your email app if you have one. You read it and send it yourself; StampStack sends nothing. The draft has the site name, your StampStack version and settings, and your browser version. No page content, not even the full address

Hide anything with a click
• Click "Hide an element" in the popup, or press Alt+Shift+X, then point at what annoys you. It stays hidden on that site
• StampStack avoids the auto-generated names many sites change with every update, so the rule is more likely to keep working after the site changes
• You can also write your own rules in Settings, under My filters

Optional dark mode (free, with daily schedule)
• A dark theme for ordinary web pages, with per-site overrides and a custom daily schedule
• Pages that are already dark are left alone instead of being flipped to light
• It is separate from ad blocking, which is free and stays free

Honest about what it is doing
• The rule count shows what your browser actually loaded. If the browser's shared rule limit forces a list off, StampStack says so instead of quietly claiming full protection
• Settings shows how old the filter lists are. They are built into each release, so they update when StampStack does
• On pages it can't run on, it says so instead of showing controls that do nothing

Privacy
• No account, no analytics, no telemetry
• Your settings and site choices stay in your browser
• Filter lists are built into the extension, so no lists are downloaded while you browse
• Sponsor-segment lookups identify the video only by the first 4 characters of a hash of its ID. They never send the video ID or the page address, and carry no cookies. You can narrow them or switch them off in Settings
• Dark mode is free and requires no payment or account
• ExtensionPay's library is bundled for earlier supporters: it stores the install date (and, if a legacy dark-mode purchase is restored, an ExtensionPay license key and purchase email) in the browser's synced storage, which your browser copies to your other browsers signed in with sync on. No browsing data is shared with ExtensionPay / Stripe
• Export your settings to a file and import them again at any time

Tips
• After you install it, just browse. Blocking starts right away
• If a site looks wrong, open the popup and use "Site broken?" before turning anything off
• Alt+Shift+X starts the element picker without opening the popup
• Earlier supporter? Restore a legacy dark-mode receipt in Settings if needed
```

### Category: Partner Center, Properties, Category

**Productivity.** Edge Add-ons has no Privacy & Security category. uBlock Origin Lite is listed
under Productivity on Edge (Edge Add-ons product API, 2026-12-01). Check the dropdown when you
submit. If a privacy or security category has been added since, use that instead.

### Search terms: Details for English, Search terms (Edge only; hidden from users)

Edge allows up to 7 terms, 30 characters each and 21 words in total. These are 7 terms and 15
words. Enter them one per field.

```
ad blocker
adblock
youtube ad blocker
pop-up blocker
tracker blocker
skip youtube sponsors
malware blocker
```

### Before the first Edge submission

- **The privacy policy names only Chrome.** It says "Chrome's synced storage" and "Chrome syncs".
  On Edge the same storage syncs through Edge sync. The Edge description says "the browser's
  synced storage". Before you submit, add a line to `docs/privacy-policy.md` and `.html` saying
  this applies to Edge in the same way. Until that line exists, the Edge text goes one word
  beyond the published policy.
- Note: dark mode is now unlocked for all users in `funnel` mode (check Settings in Edge before listing).
- **Reviewer notes.** Reuse the "Review notes" block from `docs/CHROME_WEB_STORE.md`. Its single
  purpose and permission text apply to Edge unchanged.
- **Market report correction.** The report puts uBlock Origin Lite at "200k+" Edge users. Edge's
  product API reports about 3.6 million active installs (2026-12-01). Edge is still less crowded
  than Chrome, but by less than the report suggests.

---

## 4. Translations (zh_CN, zh_TW)

StampStack's UI ships `en`, `zh_CN` and `zh_TW` (`src/_locales/`). The repo already has full
Chinese listings, so each language gets a name, a summary and a full description, for the Chrome
Web Store and for Edge. Edge requires a description for every language in the package.

**What was reused and what is new:**

- **Reused verbatim:** the body of each description, from the heading 拦截什么 / 攔截什麼 to the
  end. It is copied character for character from `store/LISTING-zh_CN.md` and
  `store/LISTING-zh_TW.md`, so the vocabulary rules in those files still apply: 脚本补丁 / 腳本修補,
  背投广告 / 背景彈出視窗, and Taiwan usage throughout zh_TW. In the Edge versions, "Chrome" is
  replaced with 浏览器 / 瀏覽器 in two lines. One bullet was corrected, not copied: 恶意网站 /
  惡意網站 now says the phishing list is off by default and can be turned on in Settings, as
  `filters/lists.json` ships it (`phishing-filter`, `enabledByDefault: false`). The old
  恶意和钓鱼网站 / 惡意與釣魚網站 wording read as if both were on.
- **New:** the name, the summary and the five opening lines. They now lead with 广告拦截器 /
  廣告攔截器, 弹窗广告 / 彈出廣告 and YouTube, the terms people search for. Pop-up ads are 弹窗广告 /
  彈出廣告, as in the zh UI strings (弹出式广告 / 彈出式廣告), because the body uses bare 弹窗 /
  彈出視窗 for StampStack's own popup panel (弹窗会告诉你, 彈出視窗中的修復功能). They keep the existing
  lead about EasyList China turning itself on for Chinese-language browsers.

### 简体中文 (zh_CN). Needs native review.

**Name**: `extName` in `src/_locales/zh_CN/messages.json`. Needs native review. 35 characters.

```
StampStack — 广告拦截器：YouTube、弹窗广告与跟踪器
```

**Summary**: `extDescription` in `src/_locales/zh_CN/messages.json`. Needs native review. 75 characters, of 132 allowed.

```
拦截广告、弹窗广告和跟踪器，浏览器为中文时自动启用 EasyList China。减少 YouTube 广告、跳过赞助片段，网站出问题也不必关闭拦截。
```

**Chrome Web Store description**: dashboard, language 中文 (简体). Needs native review. 2,645 characters.

```
StampStack 是一款免费的广告拦截器。它拦截广告、弹窗广告、背投广告（在你当前窗口后面打开的窗口）和跟踪器，减少 YouTube 广告并跳过赞助片段，还会拦截已知的恶意网站。
安装后立即生效。无需账号，没有遥测，什么都不用设置。浏览器语言是中文时，还会自动启用专门针对中文网站的 EasyList China。
在任意页面点一下工具栏图标，就能看到这个页面连接了哪些已知跟踪器，以及其中哪些 StampStack 有对应规则。
网站出问题时，不必关闭拦截也能分步修复。其他碍眼的东西，指一下就能隐藏。
广告拦截和深色模式都免费，而且一直免费。

拦截什么
• 广告和跟踪器：一安装就启用约 13 万条规则，来自 EasyList、EasyPrivacy、uBlock Origin 的广告和恶意软件过滤列表以及 Malicious URL Blocklist（恶意网址列表），另有 uBlock Origin 的 Unbreak 列表防止它们弄坏网站。加上 Cookie 横幅、钓鱼网站和中文网站的可选列表，总数约 21.3 万条
• 中文网站：安装时如果浏览器语言是中文，EasyList China（约 1.2 万条规则）会自动启用。EasyList 和 EasyPrivacy 对国内广告联盟覆盖很有限，这份列表才是中文网站上真正管用的部分。CJX Annoyance 列表可在设置中开启
• 背投广告，以及劫持你的点击、在新标签页打开广告的页面
• 很多“请关闭广告拦截器”的提示
• Cookie 横幅：在设置中开启 EasyList Cookie 列表后生效（默认关闭）
• 恶意网站：你直接打开这类网站时也会拦截，而不只是在页面从那里加载内容时。钓鱼网站列表可在设置中开启（默认关闭）

防范可疑页面
• 有些网站会在你点击任意位置时打开广告标签页，用隐形图层抢走你的第一次点击，或弹出假聊天和“Close Ad”广告。StampStack 按这些行为本身来拦截，所以过滤列表还没收录的网站也管用。你自己要打开的窗口（登录、付款、分享）照常打开
• 你没有点击任何内容就弹出的“允许显示通知？”请求，会直接以“暂不”回应，不会显示出来
• 网站反复使用这些手段时，StampStack 会对它开启严格模式 30 天，拦截其他网站的框架和脚本。弹窗会告诉你，一次点击就能为该网站关闭严格模式
• 被发现投放这类广告的域名可被拦截 30 天。你可以在设置中查看和移除，每项防护也都能在那里关闭
• 这能挡住很多，但不是全部。如果还是看到广告，弹窗里的“看到广告了？报告它”会生成一封邮件草稿，由你自己发送

看清页面在做什么
• 在任意网站点击工具栏图标，就能看到该页面连接过的已知跟踪器名称（如 Google Analytics、Criteo、Taboola），以及其中哪些 StampStack 有对应规则
• 如果有针对该网站的规则隐藏了广告位，也会统计数量
• 这些都在你的浏览器里完成，不会为此向任何地方发送数据

网站出问题时，不关闭拦截也能修复
• 大多数页面异常来自元素隐藏（隐藏残留的广告框）或脚本补丁（StampStack 加到页面里、用来关掉广告或反拦截检测的小脚本），而不是拦截本身
• 所以弹窗里的修复功能分步进行：先停止隐藏元素，再同时停用脚本补丁，万不得已才关闭该网站的拦截
• 前两步都会保持广告和跟踪器拦截开启
• 还是有问题？一次点击就能为开发者生成一封邮件草稿，能复制时会复制到剪贴板，有邮件应用时还会打开它。你自己过目再发送，StampStack 不会自行发送任何内容。草稿里只有网站名称、StampStack 版本和设置，以及浏览器版本。没有页面内容，也没有完整网址

隐藏任何你不想看的东西
• 在弹窗里开始隐藏元素（或按 Alt+Shift+X），指向碍眼的部分，它就会在该网站上一直隐藏
• 很多网站每次更新都会换掉自动生成的名称，StampStack 会避开这类名称，所以网站改动后规则更有可能继续有效
• 也可以在设置的“我的过滤规则”里手写规则

YouTube
• 隐藏推广视频和“赞助”卡片，并清除播放器里的广告数据
• 可以拦截 Shorts：隐藏 Shorts 版块，打开 Shorts 页面时会回到首页（默认关闭）
• 使用社区 SponsorBlock 数据库跳过赞助片段。默认只跳过赞助内容；片头、片尾、自我推广等可在设置中开启
• 跳过了想看的内容？提示条上可以撤销
• YouTube 经常改版。这些功能能减少广告，但无法保证完全没有广告

可选深色模式（免费，支持定时计划）
• 为普通网页提供深色主题，支持按网站单独设置和定时开关
• 本来就是深色的页面会保持原样，不会被反转成亮色
• 与广告拦截完全独立，广告拦截一直免费

对自己的能力保持诚实
• 规则数量显示的是 Chrome 实际加载的数量。如果浏览器的共享规则上限导致某个列表无法加载，StampStack 会直说，而不是继续宣称完整保护
• 设置里会显示过滤列表有多久没更新。列表随每个版本一起打包，StampStack 更新时列表也会更新
• 在它无法运行的页面上，它也会直说，而不是显示一堆没有作用的控件

隐私
• 没有账号，没有分析统计，没有遥测
• 设置和你对各网站的选择都保存在浏览器里
• 过滤列表随扩展一起打包，浏览时不会下载任何列表
• 赞助片段查询只用视频 ID 哈希值的前 4 个字符来标识视频，从不发送视频 ID 或页面网址，也不带 Cookie。可在设置中缩小范围或完全关闭
• 深色模式免费提供，无需付费或注册账号
• 扩展内保留的 ExtensionPay 组件仅用于在 Chrome 的同步存储中记录安装日期（或老用户恢复购买时记录授权密钥与购买邮箱），不会与 ExtensionPay / Stripe 共享任何浏览数据
• 随时可以把设置导出为文件，再重新导入

小提示
• 安装后直接浏览即可，拦截会立刻开始
• 页面显示异常时，先用弹窗里的修复功能，不要急着整个关掉
• 按 Alt+Shift+X 可以不打开弹窗，直接开始隐藏元素
• 之前购买过深色模式的老用户仍可在设置中用邮箱恢复购买
```

**Edge description**: Partner Center, Details for Chinese (Simplified). Needs native review. 2,631 characters.

```
StampStack 是一款免费的广告拦截器。它拦截广告、弹窗广告、背投广告（在你当前窗口后面打开的窗口）和跟踪器，减少 YouTube 广告并跳过赞助片段，还会拦截已知的恶意网站。
安装后立即生效。无需账号，没有遥测，什么都不用设置。浏览器语言是中文时，还会自动启用专门针对中文网站的 EasyList China。
在任意页面点一下工具栏图标，就能看到这个页面连接了哪些已知跟踪器，以及其中哪些 StampStack 有对应规则。
网站出问题时，不必关闭拦截也能分步修复。其他碍眼的东西，指一下就能隐藏。
广告拦截和深色模式都免费，而且一直免费。

拦截什么
• 广告和跟踪器：一安装就启用约 13 万条规则，来自 EasyList、EasyPrivacy、uBlock Origin 的广告和恶意软件过滤列表以及 Malicious URL Blocklist（恶意网址列表），另有 uBlock Origin 的 Unbreak 列表防止它们弄坏网站。加上 Cookie 横幅、钓鱼网站和中文网站的可选列表，总数约 21.3 万条
• 中文网站：安装时如果浏览器语言是中文，EasyList China（约 1.2 万条规则）会自动启用。EasyList 和 EasyPrivacy 对国内广告联盟覆盖很有限，这份列表才是中文网站上真正管用的部分。CJX Annoyance 列表可在设置中开启
• 背投广告，以及劫持你的点击、在新标签页打开广告的页面
• 很多“请关闭广告拦截器”的提示
• Cookie 横幅：在设置中开启 EasyList Cookie 列表后生效（默认关闭）
• 恶意网站：你直接打开这类网站时也会拦截，而不只是在页面从那里加载内容时。钓鱼网站列表可在设置中开启（默认关闭）

防范可疑页面
• 有些网站会在你点击任意位置时打开广告标签页，用隐形图层抢走你的第一次点击，或弹出假聊天和“Close Ad”广告。StampStack 按这些行为本身来拦截，所以过滤列表还没收录的网站也管用。你自己要打开的窗口（登录、付款、分享）照常打开
• 你没有点击任何内容就弹出的“允许显示通知？”请求，会直接以“暂不”回应，不会显示出来
• 网站反复使用这些手段时，StampStack 会对它开启严格模式 30 天，拦截其他网站的框架和脚本。弹窗会告诉你，一次点击就能为该网站关闭严格模式
• 被发现投放这类广告的域名可被拦截 30 天。你可以在设置中查看和移除，每项防护也都能在那里关闭
• 这能挡住很多，但不是全部。如果还是看到广告，弹窗里的“看到广告了？报告它”会生成一封邮件草稿，由你自己发送

看清页面在做什么
• 在任意网站点击工具栏图标，就能看到该页面连接过的已知跟踪器名称（如 Google Analytics、Criteo、Taboola），以及其中哪些 StampStack 有对应规则
• 如果有针对该网站的规则隐藏了广告位，也会统计数量
• 这些都在你的浏览器里完成，不会为此向任何地方发送数据

网站出问题时，不关闭拦截也能修复
• 大多数页面异常来自元素隐藏（隐藏残留的广告框）或脚本补丁（StampStack 加到页面里、用来关掉广告或反拦截检测的小脚本），而不是拦截本身
• 所以弹窗里的修复功能分步进行：先停止隐藏元素，再同时停用脚本补丁，万不得已才关闭该网站的拦截
• 前两步都会保持广告和跟踪器拦截开启
• 还是有问题？一次点击就能为开发者生成一封邮件草稿，能复制时会复制到剪贴板，有邮件应用时还会打开它。你自己过目再发送，StampStack 不会自行发送任何内容。草稿里只有网站名称、StampStack 版本和设置，以及浏览器版本。没有页面内容，也没有完整网址

隐藏任何你不想看的东西
• 在弹窗里开始隐藏元素（或按 Alt+Shift+X），指向碍眼的部分，它就会在该网站上一直隐藏
• 很多网站每次更新都会换掉自动生成的名称，StampStack 会避开这类名称，所以网站改动后规则更有可能继续有效
• 也可以在设置的“我的过滤规则”里手写规则

YouTube
• 隐藏推广视频和“赞助”卡片，并清除播放器里的广告数据
• 可以拦截 Shorts：隐藏 Shorts 版块，打开 Shorts 页面时会回到首页（默认关闭）
• 使用社区 SponsorBlock 数据库跳过赞助片段。默认只跳过赞助内容；片头、片尾、自我推广等可在设置中开启
• 跳过了想看的内容？提示条上可以撤销
• YouTube 经常改版。这些功能能减少广告，但无法保证完全没有广告

可选深色模式（免费，支持定时计划）
• 为普通网页提供深色主题，支持按网站单独设置和定时开关
• 本来就是深色的页面会保持原样，不会被反转成亮色
• 与广告拦截完全独立，广告拦截一直免费

对自己的能力保持诚实
• 规则数量显示的是浏览器实际加载的数量。如果浏览器的共享规则上限导致某个列表无法加载，StampStack 会直说，而不是继续宣称完整保护
• 设置里会显示过滤列表有多久没更新。列表随每个版本一起打包，StampStack 更新时列表也会更新
• 在它无法运行的页面上，它也会直说，而不是显示一堆没有作用的控件

隐私
• 没有账号，没有分析统计，没有遥测
• 设置和你对各网站的选择都保存在浏览器里
• 过滤列表随扩展一起打包，浏览时不会下载任何列表
• 赞助片段查询只用视频 ID 哈希值的前 4 个字符来标识视频，从不发送视频 ID 或页面网址，也不带 Cookie。可在设置中缩小范围或完全关闭
• 深色模式免费提供，无需付费或注册账号
• 扩展内保留的 ExtensionPay 组件仅用于在浏览器的同步存储中记录安装日期（或老用户恢复购买时记录授权密钥与购买邮箱），不会与 ExtensionPay / Stripe 共享任何浏览数据
• 随时可以把设置导出为文件，再重新导入

小提示
• 安装后直接浏览即可，拦截会立刻开始
• 页面显示异常时，先用弹窗里的修复功能，不要急着整个关掉
• 按 Alt+Shift+X 可以不打开弹窗，直接开始隐藏元素
• 之前购买过深色模式的老用户仍可在设置中用邮箱恢复购买
```

**Edge search terms (zh_CN).** Needs native review.

```
广告拦截
去广告
屏蔽广告
弹窗广告拦截
跟踪器拦截
YouTube 广告
跳过赞助片段
```

### 繁體中文 (zh_TW). Needs native review.

**Name**: `extName` in `src/_locales/zh_TW/messages.json`. Needs native review. 35 characters.

```
StampStack — 廣告攔截器：YouTube、彈出廣告與追蹤器
```

**Summary**: `extDescription` in `src/_locales/zh_TW/messages.json`. Needs native review. 75 characters, of 132 allowed.

```
攔截廣告、彈出廣告與追蹤器，瀏覽器為中文時自動啟用 EasyList China。減少 YouTube 廣告、略過贊助片段，網站出問題也不必關閉攔截。
```

**Chrome Web Store description**: dashboard, language 中文 (繁體). Needs native review. 2,681 characters.

```
StampStack 是免費的廣告攔截器。它會攔截廣告、彈出廣告、背景彈出視窗（在你目前視窗後方開啟的視窗）與追蹤器，減少 YouTube 廣告並略過贊助片段，還會攔截已知的惡意網站。
安裝後立即生效。不需帳號，沒有遙測，什麼都不用設定。瀏覽器語言為中文時，還會自動啟用專為中文網站設計的 EasyList China。
在任何網頁點一下工具列圖示，就能看到這個網頁連線到哪些已知追蹤器，以及其中哪些 StampStack 有對應規則。
網站出問題時，不必關閉攔截也能分步修復。其他礙眼的東西，指一下就能隱藏。
廣告攔截與深色模式都免費，而且一直免費。

攔截什麼
• 廣告與追蹤器：一安裝就啟用約 13 萬條規則，來自 EasyList、EasyPrivacy、uBlock Origin 的廣告與惡意軟體過濾清單，以及 Malicious URL Blocklist（惡意網址清單），另有 uBlock Origin 的 Unbreak 清單防止它們弄壞網站。加上 Cookie 橫幅、釣魚網站與中文網站的選用清單，總數約 21.3 萬條
• 中文網站：安裝時若瀏覽器語言為中文，EasyList China（約 1.2 萬條規則）會自動啟用。EasyList 與 EasyPrivacy 對中文廣告聯播網的涵蓋相當有限，這份清單才是中文網站上真正有效的部分。CJX Annoyance 清單可在設定中開啟
• 背景彈出視窗，以及劫持你的點擊、在新分頁開啟廣告的網頁
• 許多「請關閉廣告攔截器」的提示
• Cookie 橫幅：在設定中開啟 EasyList Cookie 清單後生效（預設關閉）
• 惡意網站：你直接前往這類網站時也會攔截，而不只是在網頁從那裡載入內容時。釣魚網站清單可在設定中開啟（預設關閉）

防範可疑網頁
• 有些網站會在你點擊任意位置時開啟廣告分頁，用隱形圖層搶走你的第一次點擊，或跳出假聊天和「Close Ad」廣告。StampStack 依這些行為本身來攔截，所以過濾清單還沒收錄的網站也有效。你自己要開啟的視窗（登入、付款、分享）照常開啟
• 你沒有點擊任何內容就跳出的「允許顯示通知？」請求，會直接以「暫不」回應，不會顯示出來
• 網站反覆使用這些手段時，StampStack 會對它開啟嚴格模式 30 天，攔截其他網站的框架和指令碼。彈出視窗會告訴你，一次點擊就能為該網站關閉嚴格模式
• 被發現投放這類廣告的網域可被攔截 30 天。你可以在設定中查看和移除，每項防護也都能在那裡關閉
• 這能擋下很多，但不是全部。如果還是看到廣告，彈出視窗中的「看到廣告了？回報它」會產生一封郵件草稿，由你自己寄出

看清網頁在做什麼
• 在任何網站點擊工具列圖示，就能看到該網頁曾連線的已知追蹤器名稱（例如 Google Analytics、Criteo、Taboola），以及其中哪些 StampStack 有對應規則
• 若有針對該網站的規則隱藏了廣告版位，也會統計數量
• 這些都在你的瀏覽器裡完成，不會為此傳送任何資料

網站出問題時，不關閉攔截也能修復
• 大多數網頁異常來自元素隱藏（隱藏殘留的廣告框）或腳本修補（StampStack 加進網頁、用來關掉廣告或反廣告攔截偵測的小腳本），而不是攔截本身
• 所以彈出視窗中的修復功能會分步進行：先停止隱藏元素，再一併停用腳本修補，萬不得已才關閉該網站的攔截
• 前兩步都會保持廣告與追蹤器攔截開啟
• 還是有問題？一次點擊就能為開發者產生一封郵件草稿，能複製時會複製到剪貼簿，有郵件應用程式時還會開啟它。你自己看過再寄出，StampStack 不會自行寄送任何內容。草稿裡只有網站名稱、StampStack 版本與設定，以及瀏覽器版本。沒有網頁內容，也沒有完整網址

隱藏任何你不想看的東西
• 在彈出視窗中開始隱藏元素（或按 Alt+Shift+X），指向礙眼的部分，它就會在該網站上持續隱藏
• 許多網站每次更新都會換掉自動產生的名稱，StampStack 會避開這類名稱，所以網站改動後規則比較可能繼續有效
• 也可以在設定的「我的過濾規則」中自行撰寫規則

YouTube
• 隱藏推廣影片與「贊助」方塊，並清除播放器中的廣告資料
• 可以攔截 Shorts：隱藏 Shorts 區塊，開啟 Shorts 頁面時會回到首頁（預設關閉）
• 使用社群 SponsorBlock 資料庫略過贊助片段。預設只略過贊助內容；片頭、片尾、自我宣傳等可在設定中開啟
• 略過了想看的內容？提示列上可以復原
• YouTube 經常改版。這些功能可以減少廣告，但無法保證完全沒有廣告

選購的深色模式（免費，支援排程）
• 為一般網頁提供深色主題，支援依網站個別設定與每日排程
• 原本就是深色的網頁會保持原樣，不會被反轉成亮色
• 與廣告攔截完全獨立，廣告攔截一直免費

對自己的能力保持誠實
• 規則數量顯示的是 Chrome 實際載入的數量。若瀏覽器的共用規則上限導致某個清單無法載入，StampStack 會直說，而不是繼續宣稱完整保護
• 設定中會顯示過濾清單多久沒更新。清單隨每個版本一起封裝，StampStack 更新時清單也會更新
• 在它無法執行的網頁上，它也會直說，而不是顯示一堆沒有作用的控制項

隱私
• 沒有帳號，沒有分析統計，沒有遙測
• 設定和你對各網站的選擇都儲存在瀏覽器中
• 過濾清單隨擴充功能一起封裝，瀏覽時不會下載任何清單
• 贊助片段查詢只用影片 ID 雜湊值的前 4 個字元來識別影片，從不傳送影片 ID 或網頁網址，也不附帶 Cookie。可在設定中縮小範圍或完全關閉
• 深色模式免費提供，無需付費或註冊帳號
• 擴充功能內保留的 ExtensionPay 元件僅用於在 Chrome 的同步儲存空間中記錄安裝日期（或老用戶還原購買時記錄授權金鑰與購買電子郵件），不會與 ExtensionPay / Stripe 共用任何瀏覽資料
• 隨時可以把設定匯出為檔案，再重新匯入

小提示
• 安裝後直接瀏覽即可，攔截會立刻開始
• 網頁顯示異常時，先用彈出視窗中的修復功能，不要急著整個關掉
• 按 Alt+Shift+X 可以不開啟彈出視窗，直接開始隱藏元素
• 之前購買過深色模式的老用戶仍可在設定中用電子郵件還原購買
```

**Edge description**: Partner Center, Details for Chinese (Traditional). Needs native review. 2,667 characters.

```
StampStack 是免費的廣告攔截器。它會攔截廣告、彈出廣告、背景彈出視窗（在你目前視窗後方開啟的視窗）與追蹤器，減少 YouTube 廣告並略過贊助片段，還會攔截已知的惡意網站。
安裝後立即生效。不需帳號，沒有遙測，什麼都不用設定。瀏覽器語言為中文時，還會自動啟用專為中文網站設計的 EasyList China。
在任何網頁點一下工具列圖示，就能看到這個網頁連線到哪些已知追蹤器，以及其中哪些 StampStack 有對應規則。
網站出問題時，不必關閉攔截也能分步修復。其他礙眼的東西，指一下就能隱藏。
廣告攔截與深色模式都免費，而且一直免費。

攔截什麼
• 廣告與追蹤器：一安裝就啟用約 13 萬條規則，來自 EasyList、EasyPrivacy、uBlock Origin 的廣告與惡意軟體過濾清單，以及 Malicious URL Blocklist（惡意網址清單），另有 uBlock Origin 的 Unbreak 清單防止它們弄壞網站。加上 Cookie 橫幅、釣魚網站與中文網站的選用清單，總數約 21.3 萬條
• 中文網站：安裝時若瀏覽器語言為中文，EasyList China（約 1.2 萬條規則）會自動啟用。EasyList 與 EasyPrivacy 對中文廣告聯播網的涵蓋相當有限，這份清單才是中文網站上真正有效的部分。CJX Annoyance 清單可在設定中開啟
• 背景彈出視窗，以及劫持你的點擊、在新分頁開啟廣告的網頁
• 許多「請關閉廣告攔截器」的提示
• Cookie 橫幅：在設定中開啟 EasyList Cookie 清單後生效（預設關閉）
• 惡意網站：你直接前往這類網站時也會攔截，而不只是在網頁從那裡載入內容時。釣魚網站清單可在設定中開啟（預設關閉）

防範可疑網頁
• 有些網站會在你點擊任意位置時開啟廣告分頁，用隱形圖層搶走你的第一次點擊，或跳出假聊天和「Close Ad」廣告。StampStack 依這些行為本身來攔截，所以過濾清單還沒收錄的網站也有效。你自己要開啟的視窗（登入、付款、分享）照常開啟
• 你沒有點擊任何內容就跳出的「允許顯示通知？」請求，會直接以「暫不」回應，不會顯示出來
• 網站反覆使用這些手段時，StampStack 會對它開啟嚴格模式 30 天，攔截其他網站的框架和指令碼。彈出視窗會告訴你，一次點擊就能為該網站關閉嚴格模式
• 被發現投放這類廣告的網域可被攔截 30 天。你可以在設定中查看和移除，每項防護也都能在那裡關閉
• 這能擋下很多，但不是全部。如果還是看到廣告，彈出視窗中的「看到廣告了？回報它」會產生一封郵件草稿，由你自己寄出

看清網頁在做什麼
• 在任何網站點擊工具列圖示，就能看到該網頁曾連線的已知追蹤器名稱（例如 Google Analytics、Criteo、Taboola），以及其中哪些 StampStack 有對應規則
• 若有針對該網站的規則隱藏了廣告版位，也會統計數量
• 這些都在你的瀏覽器裡完成，不會為此傳送任何資料

網站出問題時，不關閉攔截也能修復
• 大多數網頁異常來自元素隱藏（隱藏殘留的廣告框）或腳本修補（StampStack 加進網頁、用來關掉廣告或反廣告攔截偵測的小腳本），而不是攔截本身
• 所以彈出視窗中的修復功能會分步進行：先停止隱藏元素，再一併停用腳本修補，萬不得已才關閉該網站的攔截
• 前兩步都會保持廣告與追蹤器攔截開啟
• 還是有問題？一次點擊就能為開發者產生一封郵件草稿，能複製時會複製到剪貼簿，有郵件應用程式時還會開啟它。你自己看過再寄出，StampStack 不會自行寄送任何內容。草稿裡只有網站名稱、StampStack 版本與設定，以及瀏覽器版本。沒有網頁內容，也沒有完整網址

隱藏任何你不想看的東西
• 在彈出視窗中開始隱藏元素（或按 Alt+Shift+X），指向礙眼的部分，它就會在該網站上持續隱藏
• 許多網站每次更新都會換掉自動產生的名稱，StampStack 會避開這類名稱，所以網站改動後規則比較可能繼續有效
• 也可以在設定的「我的過濾規則」中自行撰寫規則

YouTube
• 隱藏推廣影片與「贊助」方塊，並清除播放器中的廣告資料
• 可以攔截 Shorts：隱藏 Shorts 區塊，開啟 Shorts 頁面時會回到首頁（預設關閉）
• 使用社群 SponsorBlock 資料庫略過贊助片段。預設只略過贊助內容；片頭、片尾、自我宣傳等可在設定中開啟
• 略過了想看的內容？提示列上可以復原
• YouTube 經常改版。這些功能可以減少廣告，但無法保證完全沒有廣告

選購的深色模式（免費，支援排程）
• 為一般網頁提供深色主題，支援依網站個別設定與每日排程
• 原本就是深色的網頁會保持原樣，不會被反轉成亮色
• 與廣告攔截完全獨立，廣告攔截一直免費

對自己的能力保持誠實
• 規則數量顯示的是瀏覽器實際載入的數量。若瀏覽器的共用規則上限導致某個清單無法載入，StampStack 會直說，而不是繼續宣稱完整保護
• 設定中會顯示過濾清單多久沒更新。清單隨每個版本一起封裝，StampStack 更新時清單也會更新
• 在它無法執行的網頁上，它也會直說，而不是顯示一堆沒有作用的控制項

隱私
• 沒有帳號，沒有分析統計，沒有遙測
• 設定和你對各網站的選擇都儲存在瀏覽器中
• 過濾清單隨擴充功能一起封裝，瀏覽時不會下載任何清單
• 贊助片段查詢只用影片 ID 雜湊值的前 4 個字元來識別影片，從不傳送影片 ID 或網頁網址，也不附帶 Cookie。可在設定中縮小範圍或完全關閉
• 深色模式免費提供，無需付費或註冊帳號
• 擴充功能內保留的 ExtensionPay 元件僅用於在瀏覽器的同步儲存空間中記錄安裝日期（或老用戶還原購買時記錄授權金鑰與購買電子郵件），不會與 ExtensionPay / Stripe 共用任何瀏覽資料
• 隨時可以把設定匯出為檔案，再重新匯入

小提示
• 安裝後直接瀏覽即可，攔截會立刻開始
• 網頁顯示異常時，先用彈出視窗中的修復功能，不要急著整個關掉
• 按 Alt+Shift+X 可以不開啟彈出視窗，直接開始隱藏元素
• 之前購買過深色模式的老用戶仍可在設定中用電子郵件還原購買
```

**Edge search terms (zh_TW).** Needs native review.

```
廣告攔截
擋廣告
阻擋廣告
彈出廣告攔截
追蹤器攔截
YouTube 廣告
略過贊助片段
```

### Languages added in December 2026 (`de`, `es`, `fr`, `ja`, `pt_BR`, `ru`) — CWS descriptions

Since 15 December 2026 the UI also ships `de`, `es`, `fr`, `ja`, `pt_BR`, and `ru` (`src/_locales/`), each with its own `extName` and `extDescription`. The localized CWS descriptions below front-load the all-in-one bundle hook and preserve the exact free-dark-mode and privacy disclosures (needs native review).

#### Deutsch (`de`) — Chrome Web Store description

```
Eine leichte Erweiterung für Werbung + Pop-ups + Tracker + YouTube-Sponsor-Skip + Element-Picker (Alt+Shift+X) + kostenloser Dunkelmodus.

StampStack ist ein kostenloser Werbeblocker. Er blockiert Werbung, Pop-ups, Pop-unders und Tracker, reduziert YouTube-Werbung, überspringt Sponsorensegmente und blockiert bekannte Malware-Websites.
Sofort nach der Installation aktiv. Kein Konto, keine Telemetrie, keine Einrichtung nötig.
Werbung blockieren und der Dunkelmodus sind kostenlos und bleiben kostenlos — kein Abo, keine Paywall.

Werbung, Tracker und Malware
• Rund 130.000 Filterregeln sind von Anfang an aktiv (EasyList, EasyPrivacy, uBlock-Origin-Filterlisten für Werbung und Schadsoftware, Malicious URL Blocklist sowie die Unbreak-Liste gegen Darstellungsfehler). Mit optionalen Listen für Cookie-Banner, Phishing-Seiten und chinesische Websites stehen insgesamt rund 213.000 Regeln bereit.
• Bekannte Malware-Websites werden auch beim direkten Öffnen blockiert; eine Phishing-Liste lässt sich in den Einstellungen aktivieren (standardmäßig aus).
• Blockiert Pop-unders, Klick-Hijacking, unsichtbare Overlay-Layer und unerwünschte Benachrichtigungsanfragen, während gewünschte Login-, Zahlungs- und Teilen-Fenster normal öffnen.

YouTube, Element-Picker & Seitenreparatur
• Blendet gesponserte Kacheln und Anzeigen aus und überspringt Sponsorensegmente über die Community-Datenbank SponsorBlock (mit Rückgängig-Taste; optionale Kategorien und YouTube-Shorts-Blocker in den Einstellungen).
• Mit „Element ausblenden“ (oder Alt+Shift+X) lässt sich jedes störende Seitenelement dauerhaft ausblenden.
• „Seite defekt?“ repariert Probleme schrittweise (zuerst Kosmetikfilter, dann Skript-Patches), ohne den Werbe- und Trackerschutz abzuschalten.
• Ein Klick auf das Symbolleisten-Icon zeigt alle bekannten Tracker, die eine Seite kontaktiert hat — vollständig lokal im Browser berechnet.

Optionaler Dunkelmodus (kostenlos, mit Zeitplan)
• Dunkles Design für helle Websites, mit Ausnahmen pro Website und eigenem Tageszeitplan. Bereits dunkle Seiten bleiben unverändert.

Datenschutz
• Kein Konto, keine Analyse, keine Telemetrie. Alle Einstellungen bleiben in deinem Browser.
• Filterlisten sind direkt in die Erweiterung integriert — beim Surfen werden keine Listen nachgeladen.
• SponsorBlock-Abfragen senden ausschließlich die ersten 4 Zeichen des Video-ID-Hashs, niemals die Video-ID, Seiten-URL oder Cookies (in den Einstellungen abschaltbar).
• Der Dunkelmodus ist kostenlos und erfordert weder Zahlung noch Konto. Die eingebundene ExtensionPay-Bibliothek dient nur der Wiederherstellung früherer Käufe und speichert das Installationsdatum (sowie bei Wiederherstellung Lizenzschlüssel und Kauf-E-Mail) in Chromes synchronisiertem Speicher; es werden keine Browserdaten geteilt.
```

#### Español (`es`) — Chrome Web Store description

```
Una extensión ligera para Anuncios + Pop-ups + Rastreadores + Salto de patrocinadores en YouTube + Selector de elementos (Alt+Shift+X) + Modo oscuro gratis.

StampStack es un bloqueador de anuncios gratuito. Bloquea anuncios, ventanas emergentes (pop-ups y pop-unders) y rastreadores, reduce los anuncios de YouTube, salta segmentos patrocinados y bloquea sitios de malware conocidos.
Empieza a funcionar en cuanto la instalas. Sin cuenta, sin telemetría y sin configuración.
Tanto el bloqueo de anuncios como el modo oscuro son gratuitos y siguen siéndolo — sin suscripciones ni muros de pago.

Anuncios, rastreadores y malware
• Alrededor de 130.000 reglas activas desde el inicio (EasyList, EasyPrivacy, listas de anuncios y badware de uBlock Origin, Malicious URL Blocklist y la lista Unbreak). Con listas opcionales para banners de cookies, phishing y sitios en chino llega a unas 213.000 reglas.
• Bloquea sitios de malware incluso al abrirlos directamente; incluye una lista antiphishing opcional en Ajustes (desactivada por defecto).
• Detiene pop-unders, secuestro de clics, capas invisibles y avisos de notificaciones no solicitados, dejando abiertas las ventanas legítimas de inicio de sesión o pago.

YouTube, selector de elementos y reparación por pasos
• Oculta tarjetas patrocinadas, elimina datos publicitarios del reproductor y salta segmentos patrocinados mediante la base comunitaria SponsorBlock (con botón Deshacer y bloqueador opcional de Shorts en Ajustes).
• Pulsa Alt+Shift+X para señalar y ocultar permanentemente cualquier elemento molesto en un sitio.
• Si una página se ve mal, «¿Sitio roto?» corrige el problema paso a paso sin desactivar el bloqueo de anuncios y rastreadores.
• Haz clic en el icono de la barra para ver los rastreadores conocidos que contactó la página — calculado localmente en tu navegador.

Modo oscuro opcional (gratis, con horario diario)
• Tema oscuro para páginas web normales con reglas por sitio y horario personalizable; las páginas que ya son oscuras no se alteran.

Privacidad
• Sin cuenta, sin analítica y sin telemetría. Tus ajustes se quedan en tu navegador.
• Las listas de filtros vienen integradas en la extensión; no se descargan listas mientras navegas.
• Las consultas de segmentos patrocinados solo envían los primeros 4 caracteres del hash del ID del vídeo, nunca el ID, la URL ni cookies (se puede desactivar en Ajustes).
• El modo oscuro es gratuito y no requiere pago ni cuenta. La biblioteca ExtensionPay se mantiene solo para usuarios que apoyaron antes y guarda la fecha de instalación (y, si se restaura una compra anterior, la clave y el correo) en el almacenamiento sincronizado de Chrome; no se comparte ningún dato de navegación.
```

#### Français (`fr`) — Chrome Web Store description

```
Une extension légère pour Publicités + Pop-ups + Traqueurs + Saut des sponsors YouTube + Sélecteur d'éléments (Alt+Shift+X) + Mode sombre gratuit.

StampStack est un bloqueur de publicités gratuit. Il bloque publicités, pop-ups, pop-unders et traqueurs, réduit les publicités YouTube, saute les segments sponsorisés et bloque les sites malveillants connus.
Actif dès l'installation. Aucun compte, aucune télémétrie, aucun réglage requis.
Le blocage de publicités et le mode sombre sont gratuits et le restent — sans abonnement ni paywall.

Publicités, traqueurs et logiciels malveillants
• Environ 130 000 règles actives par défaut (EasyList, EasyPrivacy, listes publicités/badware d'uBlock Origin, Malicious URL Blocklist et liste Unbreak). Jusqu'à environ 213 000 règles avec les listes optionnelles (bandeaux cookies, phishing, sites chinois).
• Bloque les sites malveillants même ouverts directement ; liste antiphishing disponible dans les Paramètres (désactivée par défaut).
• Stoppe les pop-unders, le détournement de clics, les couches invisibles et les demandes de notifications intrusives, tout en laissant fonctionner les fenêtres de connexion ou de paiement.

YouTube, sélecteur d'éléments et réparation progressive
• Masque les vignettes sponsorisées et saute les segments sponsorisés via la base communautaire SponsorBlock (avec bouton Annuler et blocage optionnel des Shorts dans les Paramètres).
• Appuyez sur Alt+Shift+X pour pointer et masquer durablement n'importe quel élément gênant d'une page.
• « Site cassé ? » corrige les problèmes étape par étape sans désactiver le blocage des publicités ni des traqueurs.
• Cliquez sur l'icône pour voir les traqueurs connus contactés par la page — calculé localement dans votre navigateur.

Mode sombre optionnel (gratuit, avec horaire quotidien)
• Thème sombre pour les pages claires, avec exceptions par site et programmation horaire ; les pages déjà sombres restent intactes.

Confidentialité
• Aucun compte, aucune analyse, aucune télémétrie. Vos paramètres restent dans votre navigateur.
• Les listes de filtres sont intégrées à l'extension : aucune liste n'est téléchargée pendant la navigation.
• Les requêtes SponsorBlock n'envoient que les 4 premiers caractères du hachage de l'identifiant vidéo, jamais l'ID vidéo, l'URL ni de cookies (désactivable dans les Paramètres).
• Le mode sombre est gratuit et ne nécessite ni paiement ni compte. La bibliothèque ExtensionPay est conservée uniquement pour restaurer d'anciens achats et stocke la date d'installation (ainsi que la clé et l'e-mail en cas de restauration) dans le stockage synchronisé de Chrome ; aucune donnée de navigation n'est partagée.
```

#### 日本語 (`ja`) — Chrome Web Store description

```
広告ブロック＋ポップアップ防止＋トラッカー対策＋YouTubeスポンサー自動スキップ＋要素非表示ピッカー（Alt+Shift+X）＋無料ダークモードを1つにまとめた軽量拡張機能。

StampStack は無料の広告ブロッカーです。広告・ポップアップ・ポップアンダー・トラッカーを遮断し、YouTube広告の軽減やスポンサー区間の自動スキップ、既知のマルウェアサイトのブロックまで行います。
インストール後すぐに動作します。アカウント不要・テレメトリなし・初期設定不要。
広告ブロックもダークモードも無料で、サブスクリプションや課金壁はありません。

広告・トラッカー・マルウェア対策
• 初期状態で約130,000件のルールを有効化（EasyList、EasyPrivacy、uBlock Origin の広告・悪質サイト向けリスト、Malicious URL Blocklist、サイト崩れを防ぐ Unbreak リスト）。Cookieバナー、フィッシング対策、中国語サイト向けオプションを含めると合計約213,000件に対応。
• 既知のマルウェアサイトは直接開いた場合もブロック（フィッシング対策リストは設定から有効化可能）。
• ポップアンダー、クリック乗っ取り、透明オーバーレイ、勝手な通知許可プロンプトをブロックしつつ、ログインや決済などの必要なウィンドウはそのまま開きます。

YouTube・要素ピッカー・段階的なサイト修復
• スポンサー表示やプレイヤー広告データを除去し、コミュニティDB（SponsorBlock）でスポンサー区間をスキップ（取り消しボタン付き、YouTube Shorts 非表示も設定で切替可能）。
• Alt+Shift+X またはポップアップから気になる要素をクリックするだけで恒久的に非表示にできます。
• ページ表示が崩れた場合は「サイトが崩れた？」から要素非表示・スクリプト補正を段階的に外せるため、広告・トラッカーブロックを切らずに修復できます。
• ツールバーアイコンから、そのページが通信した既知トラッカーをブラウザ内ローカル計算で確認できます。

無料ダークモード（スケジュール対応）
• 通常の明るいWebページをダークテーマ化し、サイト別設定や毎日の自動スケジュールに対応。もともと暗いページは反転しません。

プライバシー
• アカウント不要、解析なし、テレメトリなし。設定はすべてブラウザ内に保存されます。
• フィルタリストは拡張機能に同梱されているため、閲覧中に外部からリストをダウンロードしません。
• スポンサー区間の照会には動画IDハッシュの先頭4文字のみを使用し、動画ID・ページURL・Cookieは一切送信しません（設定でオフ可能）。
• ダークモードは無料で支払いもアカウントも不要です。過去のサポーター向けに残している ExtensionPay ライブラリはインストール日（および旧購入の復元時のみライセンスキーと購入メール）を Chrome の同期ストレージに保存しますが、閲覧データは一切共有されません。
```

#### Português (Brasil) (`pt_BR`) — Chrome Web Store description

```
Uma extensão leve para Anúncios + Pop-ups + Rastreadores + Pular Patrocinadores no YouTube + Seletor de Elementos (Alt+Shift+X) + Modo Escuro Grátis.

StampStack é um bloqueador de anúncios gratuito. Ele bloqueia anúncios, pop-ups, pop-unders e rastreadores, reduz anúncios no YouTube, pula segmentos patrocinados e bloqueia sites de malware conhecidos.
Começa a funcionar assim que você instala. Sem conta, sem telemetria e sem configuração.
Tanto o bloqueio de anúncios quanto o modo escuro são gratuitos e continuam gratuitos — sem assinatura nem paywall.

Anúncios, rastreadores e malware
• Cerca de 130.000 regras ativas desde o início (EasyList, EasyPrivacy, listas de anúncios e badware do uBlock Origin, Malicious URL Blocklist e lista Unbreak). Com listas opcionais para banners de cookies, phishing e sites em chinês chega a cerca de 213.000 regras.
• Bloqueia sites de malware mesmo ao abri-los diretamente; há uma lista antiphishing opcional em Configurações (desativada por padrão).
• Impede pop-unders, sequestro de cliques, camadas invisíveis e pedidos invasivos de notificação, mantendo abertas janelas legítimas de login ou pagamento.

YouTube, seletor de elementos e reparo em etapas
• Oculta cards patrocinados, remove dados de anúncios do player e pula segmentos patrocinados usando o banco comunitário SponsorBlock (com botão Desfazer e bloqueio opcional de Shorts em Configurações).
• Pressione Alt+Shift+X para apontar e ocultar permanentemente qualquer elemento incômodo em um site.
• Se um site quebrar, «Site com problema?» corrige em etapas sem desligar o bloqueio de anúncios e rastreadores.
• Clique no ícone da barra para ver quais rastreadores conhecidos a página contatou — tudo calculado localmente no navegador.

Modo escuro opcional (grátis, com agendamento diário)
• Tema escuro para páginas comuns com exceções por site e horário programado; páginas que já são escuras não são alteradas.

Privacidade
• Sem conta, sem analytics, sem telemetria. Suas preferências ficam no navegador.
• As listas de filtros vêm embutidas na extensão; nenhuma lista é baixada enquanto você navega.
• As consultas de segmentos patrocinados enviam apenas os primeiros 4 caracteres do hash do ID do vídeo, nunca o ID, a URL nem cookies (pode ser desativado em Configurações).
• O modo escuro é gratuito e não exige pagamento nem conta. A biblioteca ExtensionPay é mantida apenas para apoiadores anteriores e armazena a data de instalação (e, ao restaurar uma compra antiga, a chave e o e-mail) no armazenamento sincronizado do Chrome; nenhum dado de navegação é compartilhado.
```

#### Русский (`ru`) — Chrome Web Store description

```
Одно лёгкое расширение: Блокировка рекламы + Попапы + Трекеры + Пропуск спонсоров на YouTube + Скрытие элементов (Alt+Shift+X) + Бесплатная тёмная тема.

StampStack — бесплатный блокировщик рекламы. Он блокирует рекламу, всплывающие окна (попапы и попандеры) и трекеры, уменьшает рекламу на YouTube, пропускает спонсорские вставки и защищает от известных вредоносных сайтов.
Работает сразу после установки. Без аккаунта, без телеметрии и без лишних настроек.
Блокировка рекламы и тёмная тема бесплатны и останутся бесплатными — без подписок и платного доступа.

Реклама, трекеры и вредоносные сайты
• Около 130 000 правил включены по умолчанию (EasyList, EasyPrivacy, списки uBlock Origin против рекламы и вредоносных сайтов, Malicious URL Blocklist и список Unbreak). С дополнительными списками для баннеров cookie, фишинга и китайских сайтов доступно около 213 000 правил.
• Вредоносные сайты блокируются даже при прямом переходе; список против фишинга можно включить в Настройках (выключен по умолчанию).
• Останавливает попандеры, перехват кликов, невидимые слои и навязчивые запросы уведомлений, не мешая окнам входа, оплаты и обмена.

YouTube, скрытие элементов и пошаговое исправление сайтов
• Скрывает рекламные карточки и пропускает спонсорские сегменты по базе сообщества SponsorBlock (с кнопкой отмены; в Настройках можно включить скрытие YouTube Shorts).
• Нажмите Alt+Shift+X, чтобы указать на любой мешающий элемент и навсегда скрыть его на этом сайте.
• Если сайт отображается некорректно, кнопка «Сайт сломался?» исправляет проблему по шагам, не отключая блокировку рекламы и трекеров.
• Клик по иконке показывает, к каким известным трекерам обращалась страница — всё вычисляется локально в браузере.

Тёмная тема (бесплатно, с расписанием)
• Тёмное оформление для обычных светлых сайтов с исключениями и ежедневным расписанием; уже тёмные сайты остаются без изменений.

Конфиденциальность
• Без аккаунта, без аналитики и без телеметрии. Настройки хранятся локально в браузере.
• Списки фильтров встроены в расширение и не загружаются из сети во время просмотра сайтов.
• Запросы SponsorBlock передают только первые 4 символа хеша ID видео — никогда сам ID, URL страницы или cookie (можно отключить в Настройках).
• Тёмная тема бесплатна и не требует оплаты или аккаунта. Библиотека ExtensionPay оставлена только для восстановления ранних покупок и хранит дату установки (и при восстановлении — ключ и email покупки) в синхронизируемом хранилище Chrome; данные о посещаемых сайтах никуда не передаются.
```

---

## 5. What changed, and the paste checklist

### What changed compared with the current listing, and why

| Field | Current | New | Why |
|---|---|---|---|
| Name (en) | StampStack — Ad & Tracker Blocker | StampStack — Ad Blocker for YouTube, Pop-ups & Trackers (55) if the YouTube pre-roll check passes; otherwise StampStack — Ad Blocker for Pop-ups & Trackers, YouTube Sponsor Skip (68) | The blockers that rank name YouTube or pop-ups in their titles. "Ad Blocker" is two words, as people type it. The title only claims YouTube ad blocking if the audit shows pre-roll is gone |
| Summary (en) | Blocks ads and trackers. See which known trackers… | Free ad blocker for ads, pop-ups and trackers. Cuts YouTube ads… | Puts "free ad blocker", "pop-ups" and "YouTube" in the second-most-weighted field. Drops the tracker-report detail, which the description still covers |
| Description opening | Ads, trackers, pop-unders; YouTube last | "free ad blocker", then pop-ups, YouTube and malware in the first line; "Ad blocking is free" moved up | The search snippet and the top of the page show the first lines. Saying plainly that it is free answers the freemium worry the report raises |
| Description headings | "What it blocks", "YouTube", "See what a page is doing" | "Ads, trackers and malware", "Pop-ups, pop-unders and shady pages", "YouTube ads, Shorts and sponsor segments", "See which trackers a page contacts" | Headings carry search terms in plain words, with no keyword lists |
| Malware and phishing bullet | "Malware and phishing sites, including when you open one directly" | Malware blocked when opened directly; phishing list "in Settings (off by default)" | The Phishing URL Blocklist ships off. The old wording read as if both were on |
| Section order | YouTube near the end | YouTube third, pop-ups second | Matches the new name |
| Privacy section | — | Unchanged, word for word | Must match the published policy. Nothing added |
| zh_CN / zh_TW name and summary | 广告与跟踪器拦截器 / 廣告與追蹤器攔截器 | 广告拦截器：YouTube、弹窗广告与跟踪器, plus the matching zh_TW text | Same reasoning in Chinese search terms. The summary leads with EasyList China, the real reason for a Chinese user to install |
| zh descriptions | — | New five-line opening; body unchanged except the malware bullet | Reuses the reviewed translations. The malware bullet now says the phishing list is off by default, as in English |
| Category (CWS) | Privacy & Security | Privacy & Security | Already right |
| Edge | Not listed | New listing: Productivity, 7 search terms per language | Edge is less crowded, and its users are moving off Manifest V2 blockers |

### Paste checklist

**A. In the repo (once; needed for both stores)**

1. Run the YouTube check in section 1 (`npm run ad-audit` plus one watch with known pre-roll),
   then set `extName` in `src/_locales/en/messages.json` to the section 1 Name block it points to,
   and `extDescription` to the section 1 Summary block.
2. `src/_locales/zh_CN/messages.json` and `src/_locales/zh_TW/messages.json`: set `extName` and
   `extDescription` to the section 4 Name and Summary blocks, after native review.
3. Bump the version, then run `npm run package` as described in `docs/CHROME_WEB_STORE.md`.

**B. Chrome Web Store dashboard**

| Dashboard field | Block |
|---|---|
| Package | Upload the new zip. Name and summary come from it |
| Store listing → English → Description | Section 1, Description |
| Store listing → 中文 (简体) → Description | Section 4, zh_CN Chrome Web Store description |
| Store listing → 中文 (繁體) → Description | Section 4, zh_TW Chrome Web Store description |
| Store listing → Category | Privacy & Security (unchanged) |
| Privacy practices, Single purpose, Permissions | Unchanged. Use `store/LISTING.md` and `store/PERMISSIONS.md` |
| Screenshots and promo tiles | Unchanged. They contain no title text that needs to match |

**C. Edge Partner Center**

| Partner Center field | Block |
|---|---|
| Packages | The same zip. Name and short description come from it |
| Properties → Category | Productivity, or a privacy category if the dropdown now has one |
| Properties → Website / Support | Leave blank, as on the Chrome Web Store, until a public page exists |
| Privacy → Single purpose, Permission justification | The "Single purpose" block and `store/PERMISSIONS.md`, as for the Chrome Web Store |
| Privacy → Remote code | "No, I am not using remote code" |
| Privacy → Privacy policy URL | The hosted `privacy-policy.html`, after adding the Edge line (section 3) |
| Store listings → English → Description | Section 3, Edge description |
| Store listings → English → Search terms | Section 3, Edge search terms |
| Store listings → Chinese (Simplified) → Description / Search terms | Section 4, zh_CN Edge description and search terms |
| Store listings → Chinese (Traditional) → Description / Search terms | Section 4, zh_TW Edge description and search terms |
| Store listings → each language → logo, tiles, screenshots | `src/icons/icon-128.png` (or a 300×300 render), `store/promo-small.png`, `store/promo-marquee.png`, `store/screenshots/*` (1280×800). Use "Duplicate" to copy them to all languages |
| Submit → Notes for certification | The "Review notes" block in `docs/CHROME_WEB_STORE.md` |

**D. After it ships**

- Copy the new name, summary and descriptions into `store/LISTING.md` and `store/LISTING-zh_*.md`,
  and fix the name in the `docs/CHROME_WEB_STORE.md` checklist.
- Take impressions, page views and installs from the dashboard now as a baseline, then check them
  weekly (market plan, "What to measure").

### Claims to double-check before you ship

- **"Ad Blocker for YouTube"** in the name. The build hides promoted videos and in-player ad UI and
  removes ad payloads from the player (`src/content/scriptlets-youtube.ts`, the seed list), but
  the repo's audits say pre-roll can still play. The description says "it can't promise a YouTube
  with no ads". Use this name only if the section 1 YouTube check passes; otherwise use the
  "YouTube Sponsor Skip" name (and the 41-character Edge fallback).
- **"Pop-ups"** means pop-up ad overlays, pop-unders and click-hijack tabs. Windows the user opens
  on purpose still open. It is not a blocker for every `window.open`.
- **Edge**: the browser-neutral synced-storage line (see "Before the first Edge submission"), and
  ExtensionPay checkout and restore are untested on Edge.
