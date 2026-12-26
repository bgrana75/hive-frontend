# Plan — status and backlog

> **Status: DRAFT, 2026-12-19. Not yet reviewed by the owner. Phase 0 under way.**
> Rules for how the work is done are in `../CLAUDE.md`. This file only says what is built, in what order.
> Each numbered task is sized for one coding agent. Estimates are working days and are rough.

## Before any code (main session)

| # | Task | Output |
|---|---|---|
| P1 | Probe the HafSQL tables the skill does not document: follows, mutes, reblogs, community subs and roles, hivemind post flags (muted, pinned, hot/trend scores), notifications, mentions. Record columns, indexes, timings. | **Done 2026-12-19.** `docs/HAFSQL_NOTES.md`; also sent upstream as rantree-hive/hafsql-hive PR #7. Open items listed in its §10. |
| P2 | Write the like operation spec: custom JSON id, payload, validation rules, unlike. | `docs/LIKES_SPEC.md` |
| P3 | Write the recommender design: signals, weights, feed rules, cold start, how it is measured. | `docs/RECOMMENDER.md` |
| P4 | Owner decides the server and dev/prod workflow. | CLAUDE.md §10 closed |
| P5 | **UI design, with the owner.** Layout and navigation for both sections, feed cards, post and snap views, composer, profile, mobile behaviour, visual language and themes. Reviewed as mock-ups before anything is built. **Blocks 0.3, 0.4 and every later UI task.** | `docs/UI_DESIGN.md`, approved |

## Phase 0 — Foundations (about 1 week)

| # | Task | Days |
|---|---|---|
| 0.1 | Scaffold: Next.js, TypeScript strict, pnpm, Tailwind + shadcn, folder layout from CLAUDE.md §3, `src/config` with zod env, Vitest. **Done 2026-12-19.** | 1 |
| 0.2 | ESLint boundary rules from CLAUDE.md §3, as errors that fail `pnpm lint` and `pnpm check` (Next.js no longer lints during `next build`). **Done 2026-12-19.** | 0.5 |
| 0.3 | Shared UI set: every control in CLAUDE.md §5, form field wrappers, `/dev/ui` page, `docs/UI_COMPONENTS.md`. Theme tokens with light and dark. **Done 2026-12-19** (branch `feature/ui-kit`): Night (default) and Light themes as CSS variables with a pre-paint theme script, Base UI primitives, field wrappers, LikeButton / VoteBadge / TipButton / ActionBar, `/dev/ui` (noindex), lint rules for raw colours, icons and `cn`. | 2 |
| 0.4 | Messages file and the text helper. App shell: layout, navigation, the Posts / Snaps switch. **Done 2026-12-20** (branch `feature/shell-feed`): responsive shell (top bar, left nav, right sidebar, phone tab bar), route builders (`src/config/routes.ts`), one "not built yet" page for every planned route. | 1 |
| 0.5 | Gateways: Prisma + our DB, HafSQL pool (timeouts, retry, circuit breaker per the skill), Hive RPC client. **Done 2026-12-19** (plus `/api/health` and the shared asset parser). Database, first models and migrations: **done 2026-12-19** with 2.4 (`prisma/migrations`, `pnpm db:migrate`; Prisma's blocked build scripts turned out not to be needed, see `pnpm-workspace.yaml`). | 1 |

## Phase 1 — Login and session (2–3 days)

| # | Task | Days |
|---|---|---|
| 1.1 | `src/chain` gateway around Aioha core, our own login modal, the shared "approve in your wallet" state. **Built 2026-12-20** (`feature/wallet-login`): Keychain, HiveAuth (QR and phone deep link), Peak Vault, Ledger; login dialog and `/login`, account menu, typed wallet errors. | 1.5 |
| 1.2 | Signed-message login, session cookie, `verifySession()`, `proxy.ts`. **Built 2026-12-20** (`feature/wallet-login`): one-time challenges with a purpose (reused by the Google link proof), revocable database sessions with rotation, log out everywhere, shared DB rate limiter, origin checks. `docs/AUTH.md` §8. Migration `20261221000000_wallet_login` applied to the live DB. | 1 |
| 1.3 | Google login, linking a Hive account (challenge purpose `link`), the server signer with the app account. **Built 2026-12-22** (`feature/google-login`, not merged): OIDC with PKCE/state/nonce and `jose` ID-token checks, one-to-one links with refusals, grant/revoke of `hivebrapp` posting authority (`account_update2`, signed with the active key in the wallet), signer gateway with kill switch (off), allow-list (likes only), rate limits and audit; `/settings`, guided steps. `docs/AUTH.md` §9. Migration `20261222000000_google_login`. Owner setup (Google OAuth client, key, switch) still to do. | 3 |
| 1.4 | **Hive accounts for Google users, stage 1** (owner decisions 2026-12-23). **Built 2026-12-23 on `feature/account-creation`, switched OFF, not yet approved:** Gmail only, one per mailbox and Google account forever; `@hivebrapp` creates with `create_claimed_account` (active key on the server, own gateway, exact allow-list, startup key check); posting-authority custody (the new account's posting lists `@hivebrapp`); only the owner key kept, AES-256-GCM sealed; a crash-safe queue in the ingest job; the new account page, Account keys card, wallet gate; audit. `docs/AUTH.md` §10. Migration `20261229090000_account_creation` (not applied). Not built: stage 2 (claiming keys), backups, RC delegation (needs a signer allow-list entry: owner review). | 3 |

## Phase 2 — Reading Hive (about 1.5 weeks)

| # | Task | Days |
|---|---|---|
| 2.1 | Entities `user` and `community`: DTOs, data layer, entity components, profile and community pages. **Community side built 2026-12-23** (`feature/community-topic-pages`): community page (header, Join, About / Rules / Team, Hot / New with pinned posts), communities directory with "Your communities", joined communities in the left navigation. **Profile side built 2026-12-23** (`feature/profile-page`, not yet approved): `/@account` header, tabs Posts / Snaps / Comments / Likes / Communities (Wallet links to the wallet page), followers and following lists, SEO. Editing the profile is not built (needs `account_update2` with the posting key: a signer allow-list decision). | 2 |
| 2.2 | The content renderer: markdown, sanitising, embeds, images. Ported from mycommunity, one home. | 1.5 |
| 2.3 | Entities `post` and `comment`: post page rendered on the server with link-preview metadata, whole comment tree in one query, collapsible threads. | 2.5 |
| 2.4 | Ingest job: mirror recent posts into our DB. Community and global feeds (New, Hot) read from the mirror. **Ingest done 2026-12-19** (`pnpm ingest`, `docs/INGEST.md`): posts, snaps, communities and likes, refresh, retention. The Posts home feed (Hot, New) reads the mirror: **done 2026-12-20** (`feature/shell-feed`, `src/domain/post`). Community and topic feeds: **built 2026-12-23** (`feature/community-topic-pages`; one feed with a scope, `PostScope` in `src/domain/post/post.ts`). | 2 |
| 2.6 | First-load speed. **Built 2026-12-23** (`feature/first-load-speed`, not merged): `PERF_TRACE` + `scripts/perf-cold-load.mjs` to time a cold load per read; HafSQL pool keeps 3 connections warm and returns rows before COMMIT; community header, About and feeds no longer wait on hivemind (rules and team stream in), pinned posts in one keyed read; `/snaps` timeline no longer waits on the compose target; post page reads the thread alongside the post; profile header kept a day (stale-while-revalidate); the proxy's existence check and the page share one HafSQL read. Before/after in `docs/HAFSQL_NOTES.md` §17. Proposed, not built: mirroring community extras for active communities. | 1 |
| 2.5 | Public feed quality: moderation mirrored from hivemind (community mutes, grey reputation, muted role, hidden, shared mute lists) in the one public-post rule; reply mirror and a data-driven automated-replier detector; Hot scored on distinct engaged human repliers with series / template / automated-author / chat penalties and per-author / per-community caps; light ingest pass every 30 s. **Built 2026-12-20** (`feature/feed-quality`; `docs/RECOMMENDER.md` §12, `docs/INGEST.md`). | 2 |

## Phase 3 — Writing to Hive (about 1 week)

| # | Task | Days |
|---|---|---|
| 3.1 | Vote (presented as "reward"), comment, follow, mute, subscribe. **Built 2026-12-22** (`feature/posting-actions`), all through both signing routes: the live vote badge whose arrows always open the weight control (approved, owner 2026-12-23: no one-click votes), estimates and starting weights on /settings; the comment composer (replies, edit, delete); Follow and Join; viewer state per page; per-action limits; audit retention. Mute not built (slots in next to follow). Root posts: 3.2. | 2 |
| 3.2 | Post composer with image upload, tags, community picker. **Built 2026-12-22** (`feature/create-post`): `/submit` (community picker, title, markdown body with preview, tags, drafts), root posts through both signing routes (allow-list entry, 1 / 5 min and 10 / day), the pending view on the post page, Edit for the author. Image upload **built 2026-12-24** (`feature/image-upload`): signed by the app account, stored on the image hoster under its name, in the one composer (posts, comments, snaps); off until `IMAGE_UPLOAD_ENABLED`. Deleting one's own root post or snap **built 2026-12-23** (`feature/small-gaps`: the `deleteComment` action, a dialog that asks the chain first and offers Edit instead). Composer tools **built 2026-12-24** (`feature/composer-tools`, not yet approved): full / compact tool sets from one config, shortcuts, list continuation and Tab indent, link and image dialogs (alt text, alignment), paste-to-link, undo-safe edits, word count and reading time, side by side preview from 1280px. Cover image choice and @mention / #tag suggestions **built 2026-12-27** (`feature/composer-followups`, not yet approved): the cover is one of the body's pictures, checked on the server, first in metadata `image`. | 2.5 |
| 3.3 | Reblogs. **Built 2026-12-27** (`feature/reblogs`, not merged, not yet approved): the Reblog control on posts (first reblog confirms, undo, count opens who reblogged), the `reblog` posting action (custom_json id `follow`, its own allow-list branch), viewer state, the `reblog` index (ingest stream `reblogs`, both sources; migration `20261227090000_reblog`, not applied), reblogs in Following with "Reblogged by", the profile's Posts / Blog filter, reblog weight 5 in the interest profile. Not built: reblog as a Hot input (report in RECOMMENDER.md §12), snap reblogs. | 2 |
| 3.4 | Cross-posts (owner request 2026-12-25). **Built 2026-12-25** (`feature/cross-post`, not merged, not yet approved): "Cross-post to community" on every post's action row (dialog: community picker without the blog, optional message, review line, server check), the `crossPost` posting action (comment + declined-payout comment_options, its own exact signer form, docs/AUTH.md §9 "Cross-posts"), cross-posts shown as their original's card with "Cross-posted by" in community feeds, profiles and Following, kept out of home, For you, New users, topics, Videos, search and the sitemap (docs/RECOMMENDER.md "Cross-posts"), a cross-post's page is its original's (canonical to it). Migration `20261231090000_content_cross_post` (not applied). | 1.5 |

## Phase 4 — Likes (3–5 days)

| # | Task | Days |
|---|---|---|
| 4.1 | Like and unlike on-chain per the spec, instant UI, ingest of like operations into our index, counts on posts and comments. (The ingest side is done with 2.4: `like` and `like_count` tables, spec §3 rules with test vectors.) **Built 2026-12-20** (`feature/wallet-login`): optimistic heart, batched wallet broadcast (up to 5 per transaction), pending likes recorded by a Server Action and reconciled or expired by ingest, the viewer's state loaded in one request per page. | 3 |
| 4.2 | Optional: posting-authority route so likes need no wallet prompt. **Built with 1.3** for Google-linked users who grant authority; live once the owner sets up the key and turns on `SERVER_SIGNING_ENABLED`. Vote, comment, delete, follow and community added 2026-12-22 (registry + gateway allow-list). | 1.5 |

## Phase 5 — Snaps (about 1.5 weeks)

| # | Task | Days |
|---|---|---|
| 5.1 | Entity `snap`: one timeline across all microblog containers, snap page, threads. **Built 2026-12-23** (`feature/snaps-timeline`): `/snaps` Latest timeline (keyset cursor, Load more), snap page on the shared permalink with the post page's comment thread, reply permalinks open their snap. Snaps were already mirrored by the `content` stream, so no new stream or migration. | 3 |
| 5.2 | Snap composer, replies, reblogs, quote-snaps. **Composer and replies built 2026-12-23** (`feature/snaps-timeline`): `snap` posting action (reply to the newest post of `SNAP_COMPOSE_CONTAINER` = `peak.snaps`, owner decision 2026-12-23), 280 characters, images by URL/markdown, optimistic insert. Image upload, reblogs and quote-snaps not built. | 2.5 |
| 5.2b | Snaps timeline filters. **Built 2026-12-23** (`feature/snaps-filters`): app filter from `SNAP_CONTAINER_CONFIG`, community filter on the snap's `hive-NNN` tag (`content.snap_community`, migration `20261225090000`, `snap-communities` backfill stream), both in the URL. Not built: a Snaps view on community pages, a community choice in the composer (low coverage, see INGEST.md §8). | 1 |
| 5.3 | Hashtags, mentions, trending tags, Following tab. **Following tab built 2026-12-22** (`feature/following-feed`): on-chain follows minus mutes, newest first, unranked; reblogs by followed accounts added 2026-12-27 (3.3). | 2 |

## Phase 6 — Recommender v1 (1–2 weeks)

| # | Task | Days |
|---|---|---|
| 6.1 | Event tracking: impressions, views, dwell normalised by length, actions. **Built 2026-12-24 on `feature/for-you-feed`, not yet approved:** impressions, opens and dwell for logged-in readers (`src/domain/reading`, `/api/reading/events`), 90-day retention. | 2 |
| 6.2 | Interest profiles: cold start from follows, subscriptions, reblogs and comments; updates from likes, dwell, bookmarks. Topic picker at first login. **Built 2026-12-24 (branch):** profile from likes, saves, comments, reading, follows and joins; ingest stream `profiles`. Reblogs added 2026-12-27 (weight 5, 3.3). Not built: topic picker. | 3 |
| 6.3 | For You feed for posts: scoring, feed rules, "not interested", templated-post detection. **Built 2026-12-24 (branch):** the home tab For you (RECOMMENDER §12), Settings → Privacy, `feed:report --for-you`. Not built: "not interested". | 3 |
| 6.4 | For You for snaps, with its own ranking. | 2 |
| 6.5 | **New users feed. Built 2026-12-23 on `feature/new-users-feed`, not yet approved:** a fifth home tab, posts by accounts created in the last 1 / 3 / 6 months, newest first, per-author cap, empty-shell guard, "New · n days" badge (RECOMMENDER §12). Account ages in `account_age` (migration `20261225100000_account_age`), filled by the light `account-ages` stream (INGEST §7b). | 1 |

## Phase 7 — Add-ons and the rest (about 2 weeks)

| # | Task | Days |
|---|---|---|
| 7.1 | Label provider interface; CombFlow provider; local language detection; language filter. Detection built 2026-12-23 (pt / en / es / und, `content.language`, docs/INGEST.md §10); the filter is not. | 2 |
| 7.2 | Wallet: balances, transfers, power up/down, delegation, savings, history. **Built 2026-12-22** (`feature/wallet-page`; merged with main 2026-12-22, the profile's Wallet tab): `/@account/wallet` and `/wallet`, `src/domain/wallet` (RPC balances, HafSQL history and incoming delegations), money actions signed only in the user's wallet with the active key after a review, Tip opens the transfer dialog, Claim rewards as the one registry action (`claimRewards`, own commit). Built, not yet approved (UI_DESIGN.md "Wallet"). | 3 |
| 7.3 | Notifications. **Built 2026-12-22** (`feature/notifications`, not merged): `/notifications` with filter tabs (All, Replies, Mentions, Likes, Follows, Votes, Wallet), grouped likes / votes / reblogs, Load more; unread badge on the phone Alerts tab and a desktop bell through the viewer-state batch; auto mark-read on opening All and "Mark all as read"; per-kind settings on /settings (votes off by default). Sources: hivemind's notification cache and incoming transfers / delegations from HafSQL per user (cached a minute), likes from our index. Migration `20261224050000_notifications` (not applied). | 1.5 |
| 7.4 | Bookmarks and search (full-text index on the mirror). **Bookmarks built 2026-12-24 (branch `feature/for-you-feed`):** Save on every post card and page, the Saved page (`/saved`, account menu). **Search built 2026-12-23 (branch `feature/search`):** results page, header suggestions, phone sheet; migration `20261224080000_content_search`. | 2.5 |

| 7.5 | **Setting "Hide automated comments and snaps"** (owner request 2026-12-23). **Built 2026-12-23 on `feature/automated-filter-setting`, not yet approved:** Settings → Content, stored in `content_preference` (migration `20261226090000_content_preference`), delivered with the viewer batch; threads fold or show automated comments in the browser, the Snaps timeline has a second public variant (RECOMMENDER §12). Not built: notifications, search, post feeds. | 1 |

| 7.6 | **Brazilian Portuguese.** **Built 2026-12-27 on `feature/portuguese`, not yet approved:** the root `[locale]` segment (per-language PPR shells, unchanged English URLs), the proxy picks the language (cookie, Accept-Language, saved choice in `content_preference.locale`, migration `20261227100000_content_preference_locale`, not applied), the language switcher (left column, login page, Settings), `messages/pt-BR.json`, the parity test and inline-text lint, a localised global not-found. `docs/I18N.md`. Not built: hreflang / canonical alternates. | 2 |

| 7.7 | **Back arrow and position restore.** **Built 2026-12-27 on `feature/back-and-restore`, not yet approved:** `BackLink` on post, snap and reply pages (history back within the site, else the parent through `routes`); every Load-more list remembers its pages and scroll per history entry (`usePagedList` / `useRememberedState` over `src/lib/list-memory.ts`: React Activity while Next.js keeps the page, the tab's sessionStorage after it is dropped or reloaded; fresh on a new visit; per account, cleared on logout; bounded). Impressions count once per history entry. Search results restore the same way (`RememberedPlace`, the place only, on `feature/search-restore`). | 1 |
| 7.8 | **Installable app (PWA).** **Built 2026-12-23 on `feature/pwa`, not yet approved:** a manifest per language with shortcuts, generated icons from one placeholder mark (to be replaced by the owner's logo), iOS tags, theme-color following the reader's theme, safe areas, a hand-written service worker (offline page per language, cache-first build files and icons, never pages or per-user data; versioned by build, kill switch `SERVICE_WORKER_ENABLED`), the install entry (Settings card, one-time phone banner, iOS steps), external links to the system browser when installed. `docs/PWA.md`. Not built: web push (designed in PWA.md §6). Not verified on real phones. | 1.5 |
| 7.9 | **Videos section** (owner decision 2026-12-24). **Built 2026-12-24 on `feature/videos-section`, not yet approved:** the third section (top bar from `sm`, left navigation, phone tab bar), `/videos` (the posts feed's videos scope: Hot, New, filter All videos / 3Speak) and `/videos/shorts` (3Speak's shorts, one per screen, ranked by us: RECOMMENDER "Videos and Shorts"; 3Speak read gateway `src/server/threespeak`, config `src/config/threespeak.ts`). No migration. Not built: shorts on profiles (`userShorts` is ready), a per-short deep link (`/videos/shorts?v=`), a grid layout for long videos (proposal), uploads (`feature/video-upload`). Not verified: logged-in ranking in a browser, real phones, iOS Safari autoplay. | 2 |

| 7.9 | **Video uploads to 3Speak** (owner decisions 2026-12-24). **Built 2026-12-24 on `feature/video-upload`, not yet approved, not yet run against 3Speak:** Shorts (portrait, ≤ 120 s) from the snap composer as snaps, long videos from Create post as root posts; single-use tokens minted by our server for the session's account (`src/server/threespeak`, key `THREESPEAK_API_KEY`, switch `VIDEO_UPLOAD_ENABLED`, default off), the browser sends the bytes straight to 3Speak over its chunked upload (resume, watchdog, retry, cancel); poster frame as the thumbnail through our image upload; the video block in the one `commentMetadata`; the mandatory reward split (`encoder.pay` 1 %, `threespeakfund` 10 %) as the signer's only `comment_options`, for an asset our record issued; the `video_upload` record (migration `20261230090000_video_upload`, not applied) and the bridge to 3Speak on the ingest timer (stream `video-bridge`). AUTH.md §9 "Video uploads" (with the deploy checklist). Not built: a status poll in the UI after posting, keeping an upload across a reload. | 2 |

| 7.10 | **Search engine groundwork** (owner request 2026-12-24). **Built 2026-12-25 on `feature/seo-groundwork`, not yet approved, indexing still OFF:** the switch `SEARCH_INDEXING_ENABLED` (off = `X-Robots-Tag: noindex, nofollow` on every page from the proxy, robots.txt without sitemap), robots.txt from routes, a sitemap index and children from the mirror (landing pages with alternates, communities, topics, profiles, posts), one canonical / hreflang builder (landing pages per language, user content one canonical), JSON-LD (WebSite, DiscussionForumPosting, VideoObject, BreadcrumbList, ProfilePage), noindex for per-user, thin and hidden pages, the global 404's `<html lang>`. `docs/SEO.md` with the launch checklist. No migration. Not verified: sitemap output and post / profile pages against a database. | 1 |

| 7.11 | **Privacy notice and terms of use** (owner request 2026-12-25, for the launch checklist). **Built 2026-12-25 on `feature/legal-pages`, pending the owner's review of the text:** `/privacy` and `/terms` in en, pt-BR and es (indexable `localised` landing pages, in the sitemap's `static` child), text in `Legal.*` messages rendered by the one `LegalDocument`, the effective date and contact account in `src/config/legal.ts`; links under the left navigation (`LegalLinks`), a "By continuing you accept…" line under the login panel (dialog and `/login`), Settings → Privacy and the new-account form (`LegalNote`). Open (owner): governing law, minimum age, the contact route, the effective date at publication, a link to the public repository (no repo constant in `src/config/site.ts`), a retention period for `video_upload` records (none today; the notice says so), and whether Cloudflare adds scripts of its own at the edge (not visible in the code; the notice says there are none). | 0.5 |

## Later, only with usage data

- Collaborative signal from likes.
- Semantic matching with embeddings (pgvector).
- Our own post classifier, compared against CombFlow on a fixed sample before switching.
- Our own HAF node.

## Rough total

About 9–11 weeks of agent work for phases 0–7. The first usable milestone is the end of phase 3: a working
read-and-write Hive frontend without likes, snaps or the recommender.
