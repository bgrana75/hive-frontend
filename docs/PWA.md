# Installable app (PWA)

Built 2026-12-23 on `feature/pwa`, not yet approved. HiveBR can be added to the home screen on iPhone and
Android and installed from desktop Chrome and Edge: its own icon and name, a standalone window, theme colours,
and a small offline page. No dependency was added; the service worker is hand-written.

## 1. Inventory

| Item | Before | Now |
|---|---|---|
| Favicon | `src/app/icon.svg` (three bars) | `src/app/icon.tsx`, 32 px PNG from the one app icon |
| Apple touch icon | none | `src/app/apple-icon.tsx`, 180 px, full bleed, linked in `<head>` |
| Manifest | none | `/<locale>/manifest.webmanifest`, one per language, linked in `<head>` |
| Manifest icons | none | `/app-icon/192`, `/app-icon/512`, `/app-icon/maskable-512` |
| theme-color | none | one meta, the bar colour of the reader's theme (Night `card` by default, Light `card` after the head script) |
| Viewport | Next default | `width=device-width, initial-scale=1, viewport-fit=cover` (no `maximum-scale`) |
| iOS tags | none | `apple-mobile-web-app-capable` (and the standard `mobile-web-app-capable`), title, status bar `default`, `format-detection: telephone=no` |
| Safe areas | tab bar bottom only | top bar (top), tab bar (bottom, left, right), page padding, body (left, right), wallet approval bubble |
| Input zoom on iOS | already 16 px fields on phones (`FIELD_SURFACE`) | unchanged |
| Open Graph image | none (pages set text only) | unchanged, out of scope |
| Service worker | none | `/sw.js` (§3) |
| Offline page | none | `/<locale>/offline` (§3) |
| Chrome installability (`Page.getInstallabilityErrors`) | `no-manifest` | no errors on `/`, `/snaps`, `/notifications`, `/@alice`, `/pt-BR/snaps` (production build, 2026-12-23) |

Lighthouse 12 removed its PWA category; the check above is Chrome's own installability report, which is what
the install prompt uses.

**Metadata streaming.** Next streams a dynamic page's metadata into `<body>`. Chrome does not read a manifest
link there, and iOS reads its home screen tags only from `<head>`, so the manifest link, the iOS tags and the
touch icon are written into `<head>` by `AppDocument` (`InstallableHead`), not through `metadata`.

## 2. Manifest and icons

- `webManifest(locale, text)` (`src/lib/pwa/manifest.ts`) builds it; `src/app/[locale]/manifest.webmanifest/route.ts`
  serves it, prerendered per locale. Next's `app/manifest.ts` exists only once at the app root and cannot know a
  language, so a Route Handler under `[locale]` replaces it; every page's `<head>` links its own language's
  (`AppDocument`).
- Name and short name: `SITE.name`. Description: `Metadata.description`. Shortcuts Posts, Snaps, Create post,
  Notifications: `Pwa.shortcuts`, URLs from `routes`.
- `id`, `start_url` and `scope` are `/` in every language: one app whichever page installed it, and the start
  page goes through the proxy like any visit, so it opens in the language cookie's language, else the device's.
  A language-prefixed `start_url` was rejected: every link inside the app is unprefixed, so the second tap would
  fall back to the cookie anyway. On iOS the home screen app starts with its own empty cookie jar (§5), so it
  opens in the device's language until the reader picks one in the app.
- `display: standalone`, `orientation: any` (tablets and sideways video stay possible), `categories: social, news`.
- Colours: `theme_color` is Night's `card` (the top bar), `background_color` Night's `background` (the splash).
  They are not copied: `next.config.ts` reads `src/app/globals.css` at build time (`themeTokensOf`,
  `src/components/theme/theme-tokens.ts`) and inlines the values as `THEME_COLOURS`, read by
  `src/config/theme-colours.ts`. A theme missing a token fails the build. The manifest cannot follow a choice
  stored in the browser, so it uses the default theme; the theme-color meta follows the reader's theme: the head
  script sets it before paint and `useTheme` on a switch. `media` on theme-color is not used: the theme is the
  reader's choice, not the system's light or dark setting.
- **Icons: the brand mark (2026-12-26, identity chosen by delegation; `docs/UI_DESIGN.md` "Identity and density").**
  `src/components/brand/app-icon.tsx` draws the talking heart (`BRAND_MARK`, one path in
  `src/components/brand/brand-mark.ts`) in the brand pink (`THEME_COLOURS.night.brand`) on a tile in Night's
  page colour, with `next/og` (the mark goes in as an SVG data URL), and every icon comes from it: favicon 32,
  Apple 180 (full bleed, mark at 66%), 192 and 512 (rounded, 74%), maskable 512 (56%: the mark stays inside the
  central 80% safe circle). Sizes and shapes are in `src/components/brand/app-icons.ts`. A logo change is
  `brand-mark.ts`. No bee, no third-party or Hive logo. The offline page shows the same mark beside the name.
  Screens: `docs/mockups/built/identity-brand-*.png` (the generated icons at 16, 32, 180, 512 and the maskable).

## 3. Service worker

`src/lib/pwa/service-worker.ts`, served by `src/app/sw.js/route.ts`, registered by `ServiceWorkerRegistrar`
(`src/components/pwa`). The rules are pure functions with unit tests, and the served worker's source is those
same functions (`Function.prototype.toString`), so the tested code is the shipped code. Keys are written out
explicitly because a production build renames functions.

### What it does with a request (`workerRouteOf`)

| Request | Worker |
|---|---|
| Not GET (Server Actions, uploads, likes) | not touched |
| Another origin (image proxy, video hosts, 3Speak frames, Hive API nodes, wallets) | not touched |
| `/api/*`, page loads included (Google sign-in redirects, the viewer batch, notifications, likes) | not touched |
| RSC payloads (`RSC` header or `_rsc` query: router fetches and prefetches) | not touched |
| A page load (navigation) of this site | network only, never stored; if the network fails, the offline page |
| `/_next/static/*` (content-hashed scripts, styles, fonts), `/app-icon/*`, `/icon`, `/apple-icon` | cache-first; stored only when a complete same-origin 200 |
| Anything else (manifest, `/sw.js`, …) | not touched |

So it never caches HTML pages, API answers, RSC payloads or anything per user. The cache holds hashed build
files, icons and the two offline pages. Verified in a production build: after visiting `/notifications`,
`/settings` and `/`, the cache held only `/_next/static/*`, the two offline pages and the 192 icon; with the
network cut, `/settings` showed the offline page and `/api/health` failed as a network error.

### Offline page

`src/app/[locale]/offline/route.ts` → `offlinePage` (`src/lib/pwa/offline-page.ts`): one self-contained
document per language (inline style from the theme tokens, the app's head script so Light readers get Light,
system font, no external resource), prerendered and precached when the worker installs. Its language: the
failed URL's own (`/pt-BR/…`), else the language of the last page the reader saw (each page sends its
`<html lang>` to the worker, stored in the `hivebr-meta` cache), else English; workers cannot read cookies in
Safari, and `<html lang>` is already the proxy's choice. It reloads by itself when the connection returns.
Screens: `docs/mockups/built/pwa-offline-*.jpg`.

### Versions and updates

- The worker's source carries the build id (`.next/BUILD_ID`, `src/config/build-id.ts`), so every deploy serves
  different bytes and browsers install the new worker on their next check. `/sw.js` is sent with
  `Cache-Control: no-cache, no-store, must-revalidate` and registered with `updateViaCache: "none"`.
- Browsers check on every full page load; the registrar also calls `update()` when the app comes back to the
  foreground, at most once an hour (a home screen app can stay open for days).
- The new worker calls `skipWaiting()` on install and `clients.claim()` on activate, and deletes every
  `hivebr-*` cache but its own on activate. This is safe because the worker never answers a page or a payload:
  an open page from the previous build keeps talking to the network, and cached files are content-hashed (a new
  build's files have new URLs). Taking over at once means the offline page and a recall reach users without
  waiting for every tab to close.
- Verified: in one browser, build A's worker and cache (`hivebr-assets-e87ro…`), then build B started on the same
  port; one reload later the active worker was B's, its cache `hivebr-assets-TgCU…`, and A's cache was gone.

### Recall (kill switch)

`SERVICE_WORKER_ENABLED` (server env, `src/config/env.ts`, default on).

- Off: `/sw.js` serves the recall worker (read at request time, so a restart is enough, no rebuild). It replaces
  whatever worker a device has at its next check, deletes every `hivebr-*` cache, unregisters itself, and clears
  once more after unregistering (a request the old worker was still finishing may have written). It has no fetch
  handler. Verified: after a restart with the switch off, one reload left no registration and the network cut gave
  the browser's own offline error.
- Pages built with the switch off (and every page in `next dev`) do not register; they unregister any worker and
  delete our caches themselves. Pages built with it on but served after it was turned off still register, get the
  recall worker, and lose it again: one small request per full page load until the next deploy.

## 4. Install entry

`src/components/pwa`: rules `install-state.ts` (pure, tested), browser facts `install-store.ts`, UI
`install-app.tsx`. Screens: `docs/mockups/built/pwa-install-*.jpg`, `pwa-ios-steps-night-390.jpg`; `/dev/ui`
"Install the app".

- A head script keeps Chrome's `beforeinstallprompt` (no automatic mini-infobar on a first visit), even if it fires
  before hydration.
- Settings → "App" card: Install (the browser's prompt) or, on iPhone and iPad, "How to install" (Share → Add to
  Home Screen → Add). Shown only where an install is possible.
- Phones: a one-line banner on top of the tab bar from the third visit (a visit is a browser session), with Install
  and a close button; closing it is remembered on this device (`pwa:install-dismissed`).
- Never in the installed app, and never inside a wallet's in-app browser on a phone (`hive_keychain` present): the
  installed app would lose the wallet that browser provides.
- Not built: showing the banner right after a first like (the visit count alone is used).

## 5. In the installed app

- **External links** open in the system browser: one document listener (`StandaloneLinks`) turns a plain click on
  a link to another origin into `window.open(…, "_blank", "noopener")`, only when running standalone. Same-site
  links, links that already open a new tab, downloads, modified clicks and non-web schemes (`has://` for HiveAuth,
  `mailto:`) are left alone.
- **In-app navigation** works without browser chrome: the back arrow and list restore from `feature/back-and-restore`
  (`BackLink`, `usePagedList`) need nothing from the worker, which never answers pages or payloads. A cold start
  of the installed app has no earlier page of ours, so `BackLink` goes to its parent, as designed.
- **Pull to refresh** (built 2026-12-26, owner approved item 3, `PullToRefresh` in `src/components/pwa`, mounted
  once in `AppShell`): only in the installed app (`isStandalone()`) on a touch screen (`pointer: coarse`), and only
  on a list that has the "New posts" pill (home Hot / New / New users, a community, a topic, Snaps, Following, For
  you: `useFreshList` registers it, `fresh-registry.ts`). At the very top of the page, a clearly downward pull
  (`readPull`: not sideways, not from below the top, not inside a dialog or the Shorts feed) brings the brand mark
  down under the top bar with resistance; released past 56 px it reloads that list's first page through the same
  path as the pill (`showFresh`: the fresh page replaces the list, the page stays at the top) and the mark pulses
  until it is in. Rules in `pull-rules.ts` (pure, tested). The listeners are passive and never cancel a touch;
  while armed, `html[data-pull-refresh]` sets `overscroll-behavior-y: none`, so the platform's own overscroll
  (iOS rubber-banding, Chrome's pull-to-refresh in an Android standalone window) does not compete. Elsewhere
  (pages without such a list, the browser) the default is left alone. No library.
- **Safe areas**: with `viewport-fit=cover`, the top bar pads the notch, the tab bar the home indicator and the
  sides, the page leaves room above the taller tab bar, and the wallet approval bubble floats above it. Checked at
  390 px with Chrome's safe-area emulation (47 px top, 34 px bottom).

### Wallets and sign-in in standalone mode (not verified on devices)

| Way in | Installed app on a phone | Installed app on desktop |
|---|---|---|
| Hive Keychain extension | Not available: the extension exists only on desktop browsers | Works: Chrome and Edge run extensions in installed-app windows |
| Hive Keychain mobile (its in-app browser) | Not available in the installed app: Keychain injects `hive_keychain` only into pages opened inside its own app. Readers who use Keychain mobile should keep using HiveBR inside Keychain (the install entry is hidden there) | — |
| HiveAuth | Works in principle: "open in wallet app" is a `has://` link, left alone by `StandaloneLinks`, which opens Keychain mobile; the reader switches back by hand (no web app can be deep-linked back into from a wallet). Risk: iOS may suspend the backgrounded app's WebSocket to the HiveAuth server while the reader is in Keychain; if the approval is missed, the login times out and has to be repeated. The QR code path (wallet on another device) is unaffected | Works (QR) |
| Peak Vault, Ledger | Not available on phones | Work as in the browser (extension; WebUSB in Chromium) |
| Google sign-in | `/api/auth/google/start` is same-origin, so the redirect stays in the app window; Google's pages are out of scope: iOS shows them in an in-app browser sheet, Android in a Custom Tab, and the redirect back to `/api/auth/google/callback` sets the session. On Android the Custom Tab shares Chrome's cookies with the installed app; on iOS the home screen app has its **own** cookie jar | Works |

Consequences: on iOS a reader signed in in Safari is signed out in the home screen app the first time and signs in
again there. Wallet login stays first-class in the browser and in Keychain's own browser; in an installed app on a
phone the wallet route is HiveAuth.

## 6. Push notifications (design only, not built)

What web push would take here:

- **Keys:** a VAPID key pair as two new server secrets (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, plus a contact
  `VAPID_SUBJECT`), in `src/config/env.ts`, never logged. The public key reaches the browser for `subscribe()`.
- **Sending:** the Web Push protocol is an HTTPS POST per message, encrypted with the subscription's keys (RFC 8291)
  and signed with the VAPID key (RFC 8292). Without a dependency that is ~150 lines over Node's `crypto`
  (ECDH P-256, HKDF, AES-128-GCM, ES256 JWT); the `web-push` package would be the one dependency to consider.
- **Table** `push_subscription`: `id`, `account`, `endpoint` (unique), `p256dh`, `auth`, `created_at`,
  `last_success_at`, `failures`, `user_agent_family`. Deleted on 404/410 from the push service, on logout of that
  device, and on Settings → Notifications "Turn off on this device". Personal data: never logged, endpoints never
  shown.
- **Kinds:** reuse `NotificationKind` and the per-kind settings (`notification_state`); off by default, opted in per
  device. Start with replies, mentions and incoming transfers; likes and follows as a daily digest at most; Hive
  votes never.
- **Sender:** a job (`pnpm push`, on the ingest timer) that, per subscribed account, reads new notifications since
  its `last_pushed_at` through the existing `notification.data.ts` reads (hivemind cache, transfers, our likes),
  applies mutes and settings, groups (`groupNotifications`), and sends at most N per run per device. Feeding it
  from the light ingest pass (replies and mentions as they are mirrored) would cut the latency from minutes to
  ~30 s.
- **Worker:** `push` and `notificationclick` handlers in the same worker (show the title and body, open the
  notification's URL, focus an open window); the payload carries no personal data beyond what the notification
  says.
- **iOS:** web push only for apps added to the Home Screen (iOS 16.4+), only after a user gesture asks for
  permission, and the manifest must be `standalone` (it is). Not in Safari tabs. Android and desktop: any tab.
- **Cost on the shared server:** small. One indexed notifications read per subscribed account per run (the same
  read the Alerts badge does), one outbound HTTPS request per message; at 1,000 subscribers on a 5-minute timer,
  ~1,000 cached reads per run (most hitting the minute cache) and a few hundred POSTs. No inbound traffic.
  Push services (Google FCM, Apple, Mozilla) are free.

## 7. Server and CDN (for the owner; nothing changed on the server)

- `/sw.js` must not be cached by Cloudflare: Cloudflare caches `.js` by extension but respects the origin's
  `Cache-Control: no-store` unless a Cache Rule overrides it. If a rule forces caching of `*.js`, exclude `/sw.js`.
  A cached worker would delay updates and recalls by the edge TTL.
- No new headers are needed (`Service-Worker-Allowed` is not, the worker sits at `/`).
- `SERVICE_WORKER_ENABLED=false` in the server's environment plus a restart recalls the worker (§3).

## 8. Not verified

- Real iPhone and Android devices: Add to Home Screen, the icon on the launcher (maskable crop), the splash, the
  status bar style, safe areas on a notched phone, HiveAuth round trips and Google sign-in in standalone mode.
  Checked only in desktop Chromium (installability, worker, offline, update, recall, safe-area emulation, theme
  colour).
- Samsung Internet and Firefox Android install flows.
- Pull to refresh on a real installed app (iOS and Android): its rules and listeners are tested in jsdom only; the
  feel (resistance, trigger distance) and the overscroll override need a device.
