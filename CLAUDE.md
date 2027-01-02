# Hive frontend (working name) — CLAUDE.md

> **Status: agreed with the owner 2026-12-19. Scaffold, lint boundaries, server gateways, first schema, the ingest job and the shared UI kit with both themes, the app shell, the Posts home feed, wallet login with sessions and the Like button in place (tasks 0.1–0.5, 1.1, 1.2, 2.4, 4.1).**
> Open items are in §10.
> This file is the single source of truth for how this project is built. Keep project facts here, not in memory or chat.

A general Hive blockchain frontend with three sections: **Posts** (Reddit-like: communities, threaded comments),
**Snaps** (X-like: short posts merged from all Hive microblog apps) and **Videos** (video posts, and 3Speak's
shorts one at a time). It has its own recommendation feed, a like
button separate from votes, and a server layer that reads Hive data from HafSQL.

It is a fresh codebase. `../mycommunity` is the predecessor: port logic from it (markdown rendering and
sanitising, wallet operations, snap composer, image upload), never its structure.

---

## 0. PRIORITY RULE — one source of truth, never repeat yourself

**Every piece of logic, formatting, query, permission check, UI control and composition lives in ONE place and is
reused everywhere. A change must be a one-file edit.** This rule beats speed and applies to every agent on every task.
(Why: in another project, adding one function to users touched 50+ files in about 500 places, because user data was
read and formatted inline everywhere.)

- **Search before writing.** Look in `src/domain`, `src/components`, `src/lib` and `docs/UI_COMPONENTS.md`. Reuse it;
  if it almost fits, extend it. Never fork a copy.
- **Second use = extract.** The moment the same logic, mapping, label, query shape, formatting or JSX composition
  appears twice, it moves to a shared module and both places use it.
- **Found duplication in code you touch?** Consolidate it in the same change if small. Otherwise list it
  (`file:line`) in your report. Never add one more copy.
- Reviewers check this rule first, before correctness.

---

## 1. How we work — model roles

- **The main session (Fable) plans, reviews and directs. It writes no application code.** It does research, plans,
  docs, reviews, merges and ops.
- **All application code is written by an Opus coding agent.** When the owner asks to code something, the main
  session spawns one with the Agent tool (`model: "opus"`, the newest Opus) and gives it a full brief: the goal, the
  relevant sections of this file, the plan doc, the files involved, and the PRIORITY RULE.
- **One agent per task, kept alive for that task.** Follow-ups, fixes and polish on the same piece of work go to the
  *same* agent with `SendMessage`, so it keeps its context. Do not respawn for each request.
- **Release the agent when the task is done.** Once the owner accepts the work, stop using that agent. The next task
  gets a fresh one, briefed from this file and `docs/PLAN.md`.
- **Agents work in a git worktree on a branch** (`isolation: "worktree"`). The agent commits on its branch and
  reports, including any duplication it found. It never merges, pushes or deploys. The main session reviews, then
  merges.
- **The owner decides** pushes, deploys, anything outward-facing, and anything that costs money.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js (current stable), App Router, TypeScript strict |
| Our database | PostgreSQL on the owner's server, accessed with Prisma |
| Hive reads | HafSQL (PostgreSQL) through `pg`, raw SQL, server-side only |
| Hive writes | Aioha core (`@aioha/aioha`), signed in the browser, only through `src/chain`. No `@aioha/react-ui`. For Google-linked users who granted `hivebrapp` posting authority, allow-listed posting operations are signed by the server signer (`src/server/signer`, `hive-tx`); `submitPosting` in `src/chain` is the one switch |
| Login | Wallet login: a one-time challenge signed with the posting key, verified on the server with `hive-tx` (`src/server/hive-crypto`). Optional Google login: OpenID Connect written out in `src/server/google`, ID tokens verified with `jose`; a Hive account is linked by the same signed challenge (purpose `link`). Our own database sessions, no auth library. `docs/AUTH.md` §8, §9 |
| UI | Tailwind CSS v4 + shadcn/ui, themes as CSS-variable token sets |
| Validation | zod (env, action inputs, external API responses) |
| Text | All UI strings in messages files (next-intl): `messages/en.json` first, `messages/pt-BR.json`, `messages/es.json`; the language is the root route segment `[locale]`, chosen by the proxy, never in the URL for readers (`docs/I18N.md`) |
| Tests | Vitest, for domain and ranking logic, pure helpers and component behaviour |
| Package manager | pnpm |

### Commands

pnpm only (version pinned in `package.json`). Dev server runs on port **3400**.

| Command | Does |
|---|---|
| `pnpm dev` | Dev server on http://localhost:3400 |
| `pnpm build` / `pnpm start` | Production build / serve it on 3400 |
| `pnpm lint` | ESLint, including the §3 boundary rules (`boundaries/*` in `eslint.config.mjs`) |
| `pnpm typecheck` | `next typegen` then `tsc --noEmit` |
| `pnpm test` | Vitest, once (`*.test.ts(x)` next to the code). Unit tests only, no network. Component tests start with `// @vitest-environment jsdom` and render with `renderWithIntl` from `src/test/render.tsx`, or `renderWithApp` from `src/test/app-providers.tsx` when they need the session, login dialog or like store (mock `@/chain` with `src/test/chain-mock.ts`). |
| `pnpm test:integration` | Only `*.integration.test.ts`, live against the services in `.env`. Never part of `check`. Keep it light: the public HafSQL node is shared. |
| `pnpm check` | Lint, typecheck, then test; stops at the first failure. **The gate: run it before reporting any task done.** |
| `pnpm ingest` | One full ingest pass (HafSQL → our DB; Hive API nodes when HafSQL is down or behind), then exit. Needs `DATABASE_URL` and `HAFSQL_*`. See `docs/INGEST.md`. |
| `pnpm ingest:light` | The light pass (new posts, snaps and likes, flagged), for a 30-second timer. Same entry point and stream list. |
| `pnpm feed:report [n]` | Prints the top `n` (40) of the public Hot feed with each post's score breakdown and cap effects. Reads our DB only. `--for-you <fixture.json> [n]` does the same for For you with a fixture profile (`src/jobs/for-you-fixture.example.json`): per row source, slot, author reputation and age, matched terms and every factor (author fade included), a "hidden before" marker; then shares by source and slot, rows new to the top, what each guard removed, most lifted and faded authors, top terms, the strongest network authors, timings. `--for-you --account <name>` reads a stored profile: personal data, only with that user's consent (`--live-network` reads their network from HafSQL now instead of the stored one). `--measure [days]`: per UTC day and feed (the impression's `source`), impressions, open rate, completion, likes / comments / follows per 100 impressions and new-author exposure, aggregates only (docs/RECOMMENDER.md "Measurement report"). `--shorts [n]`: the logged-out Shorts feed (reads 3Speak's list too: 2–3 GETs) with score parts and read timings. |
| `pnpm db:migrate` | `prisma migrate deploy`: applies `prisma/migrations` to `DATABASE_URL`. |
| `node scripts/perf-cold-load.mjs --log <server log> <path>…` | Times page loads against a running server (first byte, each streamed boundary, end) and lists the reads each one made, from a server started with `PERF_TRACE=true` (one `perf` line per gateway read). Cold once per process. Method and the measured tables: `docs/HAFSQL_NOTES.md` §17. |

`pnpm install` runs `prisma generate` (postinstall); run `pnpm exec prisma generate` again after editing
`prisma/schema.prisma`. The generated client lives in `src/generated/prisma` (gitignored). The schema is
`prisma/schema.prisma`, migrations are in `prisma/migrations` (how to write one: `docs/INGEST.md` §1).

Version-matched Next.js docs are in `node_modules/next/dist/docs/`; read them instead of relying on memory.

---

## 3. Architecture — layers and who may import what

```
src/
├── proxy.ts        The Next.js request proxy: the reader's language (rewrite to /<locale>/…), optimistic auth
│                   redirects, the 404 status for unknown posts, accounts, communities and topics (src/domain/existence),
│                   and the not-to-index header while SEARCH_INDEXING_ENABLED is off (docs/SEO.md). For an anonymous
│                   reader's post, snap or profile the mirror does not hold it serves the light shell instead, and marks the rest (`renderModeOf`,
│                   docs/HAFSQL_NOTES.md §20). Every page gets the Content-Security-Policy with a fresh nonce (docs/SECURITY.md).
├── app/            Routes. Pages COMPOSE components and call the data access layer. No logic, no queries, no raw controls.
│                   Every page is under app/[locale]/ (root layout there); app/global-not-found.tsx is the 404 document.
├── i18n/           Locales and their negotiation (locales.ts, pure), message loading with the English fallback,
│                   next-intl's request config, the message-shape reader used by the parity test.
├── components/
│   ├── ui/         Primitives (shadcn base-nova on Base UI). The only place a raw <input>, <select>, <button>
│   │               may appear. icons.tsx is the one icon module.
│   ├── form/       Field wrappers built on ui/ (label + control + hint + error). What forms actually use.
│   ├── theme/      Theme names, the pre-paint head script, useTheme, the switcher.
│   ├── brand/      The one app icon (placeholder mark, every generated icon) and its sizes.
│   ├── pwa/        The installable app's browser side: service worker registration, install entry, external
│   │               links in the installed app (docs/PWA.md).
│   └── <entity>/   Entity components: user/, post/, snap/, comment/, community/, wallet/, like/, vote/ …;
│                   content/ holds what post, snap and comment share (ActionBar); list/ the remembered
│                   pages of every Load-more list and the tab's history helpers.
├── domain/         One folder per business object: its DTO type, data access layer, actions. See §4.
├── server/         Gateways to the outside world, server-only: db (Prisma), hafsql, hive-rpc, label providers;
│                   and logger.ts, the one logger for processes outside a request.
├── jobs/           Entry points of processes run outside Next.js (`ingest.ts` = `pnpm ingest`). They only call
│                   `*.data.ts` functions and the logger; no SQL, no gateways. Nothing imports a job.
├── chain/          The single browser gateway for signing and broadcasting (wraps Aioha).
├── client-chain/   The browser's Hive reads (docs/HAFSQL_NOTES.md §20): the one browser Hive API client (public nodes,
│                   rotation, failover, zod) and the page reads over the shared pure mappers. Browser only.
├── lib/            Pure helpers with no business meaning (date and number formatters). `cn` comes from the
│                   `cn` package, not from here.
├── test/           Test helpers only (renderWithIntl, renderWithApp, the fake DB and chain).
└── config/         Env parsed once with zod. Nothing else reads process.env.
```

Hard boundaries, enforced by ESLint `no-restricted-imports` so they cannot drift:

| Thing | Only allowed in |
|---|---|
| `process.env` | `src/config` |
| Prisma client | `src/server/db` and `*.data.ts` files |
| HafSQL (`pg`) and any SQL string | `src/server/hafsql` and `*.data.ts` files |
| Hive RPC calls | `src/server/hive-rpc` |
| The signer gateway (`@/server/signer`) | `src/domain/signing` |
| The app account's key (`src/config/signer-key.ts`) | `src/server/signer` |
| The account creator gateway (`@/server/account-creator`) | `src/domain/account-creation/*.data.ts` |
| The app account's ACTIVE key (`src/config/creator-key.ts`) | `src/server/account-creator` |
| The custody gateway (`@/server/custody`) | `src/server/account-creator` |
| The custody secrets (`src/config/custody-key.ts`) | `src/server/custody` |
| `jose` (OpenID Connect) | `src/server/google` |
| The image hoster gateway and `sharp` | `src/server/image-hoster`, `src/domain/media/*.data.ts` |
| The 3Speak gateway (`@/server/threespeak`) | `src/domain/media/*.data.ts` |
| The 3Speak API key (`src/config/threespeak-key.ts`) | `src/server/threespeak` |
| `@aioha/*` | `src/chain` |
| `src/client-chain` | `src/components` (and itself); it imports no server module, `*.data.ts`, `*.actions.ts`, `next/headers`, `next/cache` or `next/server` |
| Raw form elements (`<input>`, `<select>`, `<textarea>`, `<button>`) | `src/components/ui` |
| Icon libraries (`lucide-react`) and inline `<svg>` | `src/components/ui/icons.tsx` |
| Raw colours (palette classes, hex, `rgb()`/`oklch()`, `[#…]`) and the `dark:` variant | nowhere in `src`; values live in `src/app/globals.css` |
| Class merging | `import { cn } from "cn"` only; `@/lib/utils`, `clsx`, `tailwind-merge` are banned |
| Label providers (CombFlow etc.) | `src/server/labels` |
| The 3Speak read gateway (`@/server/threespeak`) | `src/domain/video/*.data.ts` |

Gateway entry points (each module starts with `import "server-only"`; only `*.data.ts` files call them):

| Gateway | Entry point | Notes |
|---|---|---|
| HafSQL | `hafsql.query<Row>(sql, params?, { timeoutMs?, maxAttempts? })` from `@/server/hafsql` | Pool of 5 (3 kept open while idle: a new connection costs ~0.7 s), retry, circuit breaker, per-query timeout; rows return before the COMMIT's round trip. Zone-less timestamps come back as UTC `Date`s; `bigint`, `numeric` and `date` as strings. Details in `src/server/hafsql/type-parsers.ts`. |
| HafSQL → Hive API fallback | `readWithFallback({ name, budget, primary, fallback, isMiss? })` from `@/server/hafsql` (`fallback.ts`) | The ONE way a request-time read falls back to Hive API nodes when HafSQL is unavailable (breaker open, timeout, connection) or slower than its budget (`FALLBACK_BUDGET_MS`); any other error is rethrown. Both readers map to the same row and DTO. Returns `{ value, source, reason? }`; cached callers then call `shortenOnFallback(source)` (`src/domain/source/source.data.ts`), and partial answers set `degraded` (shown by the one `DegradedNotice`). A cached read never calls a gateway itself: it returns `refusable(name, read, whenRefused)`, so an expected refusal (HafSQL reserved or busy, a Hive API call not tried: `expectedRefusal` in `src/server/refusal.ts`) becomes its "not available now" value, cached for seconds, and never an error thrown into the render (`docs/HAFSQL_NOTES.md` §16 "Expected refusals"). Bridge reads shared by entities live in `src/domain/content/bridge.data.ts`. `HAFSQL_FORCE_FALLBACK` forces it; counts in `/api/health`. Rules and the per-path table: `docs/HAFSQL_NOTES.md` §16. |
| Hive RPC | `hiveRpc.call(method, params, zodSchema, { timeoutMs?, signal? })` from `@/server/hive-rpc` | Each call starts at the next node in turn and fails over; a node that rate-limits us cools down; per-node and global call budgets with capped shares for anonymous page reads and anonymous existence checks (`hiveRpcShareOf`); over them `HiveRpcError` kind `busy` at once, and that one read degrades (never a page shed). The result is validated with the schema. Params are an array or a plain object (`rc_api`, `bridge`, `database_api`). Nodes from `HIVE_RPC_NODES`. |
| Our DB | `getDb()` from `@/server/db` | The Prisma client. Throws without `DATABASE_URL`; `isDbConfigured()` checks first. |
| Hive crypto | `recoverSigningKey(message, signature)`, `loadSigningKey(wif)`, `transactionSigners(tx)` from `@/server/hive-crypto` | The only user of `hive-tx` (lint boundary). Signature recovery for login proofs, transaction signing for the signer; `testing.ts` makes throwaway keys for tests. |
| Signer | `signer.status()`, `signer.signAndBroadcast(operations, account)` (refuses operations for any other account), `signer.signImageUpload(bytes)` (only the image hoster's challenge for exactly those bytes, under the app account's name) from `@/server/signer` | Only `src/domain/signing` may import it (`boundaries/signer`); only it reads the app account's key (`src/config/signer-key.ts`, `boundaries/signer-key`). Kill switch `SERVER_SIGNING_ENABLED` (default off), its own allow-list, never logs the key or a signature. Callers go through `signForUser(session, action, input)` in `signing.data.ts` (checks, rate limits, audit); image uploads through `signImageForUpload` (`image-signing.data.ts`), which also needs `IMAGE_UPLOAD_ENABLED`. |
| Account creator | `accountCreator.status()`, `.checkKey()`, `.tokenBalance()`, `.createAccount(operation)` from `@/server/account-creator` | Creates Hive accounts with `create_claimed_account` signed by the app account's ACTIVE key (`HIVEBRAPP_ACTIVE_KEY`, read only here), behind `ACCOUNT_CREATION_ENABLED` (default off), with its own exact allow-list (`isCreatableOperation`) and a key check against the chain (active, never owner). Only `src/domain/account-creation/*.data.ts` calls it. `docs/AUTH.md` §10. |
| Custody | `custody.seal`, `.verify`, `.emailFingerprint` from `@/server/custody` | AES-256-GCM sealing of new accounts' owner keys (`CUSTODY_ENCRYPTION_KEYS`); no exported decrypt; HMAC mailbox fingerprints (`ACCOUNT_CREATION_EMAIL_KEY`). Only the account creator uses it. |
| Image hoster | `uploadToImageHoster(upload)` from `@/server/image-hoster` | The Hive image hoster (`IMAGE_HOSTER_URL`, default images.hive.blog): one multipart POST, 30 s timeout, zod-checked answer, no cache. Only `src/domain/media/*.data.ts` calls it, and only they use `sharp` (`boundaries/image-hoster`). |
| 3Speak | `pickUploadHost`, `mintUploadToken`, `linkVideoToHive`, `setVideoThumbnail`, `readVideo` from `@/server/threespeak` | Video uploads (`docs/AUTH.md` §9 "Video uploads"): upload hosts' health, single-use upload tokens for the session's account, the mandatory bridge `POST /video/{asset}/hive`, the thumbnail, an asset's public status. Only it reads `THREESPEAK_API_KEY` (`boundaries/threespeak-key`); only `src/domain/media/*.data.ts` calls it (`boundaries/threespeak`). 10 s timeout, zod-checked answers, kinds `not-configured`, `refused`, `not-found`, `unavailable`. Config (app name `hivebr`, hosts, the beneficiaries, limits, the ONE embed URL writer `threeSpeakEmbedUrl`) in `src/config/threespeak.ts`. |
| Google | `googleProvider()`, `authorizationUrl`, `exchangeCode`, `verifyIdToken` from `@/server/google` | OpenID Connect with PKCE, state and nonce. `jose` only here (`boundaries/google`). Called by `src/domain/session/google-sign-in.data.ts`. |
| 3Speak (read) | `threeSpeak().latestShorts(page, limit)`, `.userShorts(username, page, limit)` from `@/server/threespeak` | 3Speak's public read API (`THREESPEAK_READ_URL`, no key): zod-checked pages (an item that does not parse is dropped and counted), 8 s timeout, circuit breaker (2 failures, 60 s), a generic User-Agent, no credentials, never a user name for personalisation. Only `src/domain/video/*.data.ts` calls it (`boundaries/threespeak`). Every 3Speak setting (hosts, player origin, app name, read URL; the upload settings join it) is in ONE module, `src/config/threespeak.ts`. |
| Request facts | `clientIp()`, `isSameOrigin()`, `authDomain()`, `SECURE_COOKIES` from `@/server/request` | Client IP behind Cloudflare and Caddy, the Origin check every Server Action makes. |

Sessions and rate limits (server, `src/domain`): `getSession()` / `verifySession(next?)` for pages,
`getViewer()` (session plus Google sign-in) for the browser, `authorizeAction()` for Server Actions (origin,
session, rotation) and `authorizeGoogleAction()` for linking, in `session/session.data.ts`; challenges in
`session/challenge.data.ts` (`issueChallenge` / `verifyChallenge`, purposes `login` and `link`); `hitRateLimit(bucket,
subject)` in `rate-limit/rate-limit.data.ts` with the limits in `rate-limit.ts`. A session's `signing` (`wallet` |
`server`) is decided once, by `decideSigning` in `session/session.ts`.

The browser gateway `src/chain` (`import { … } from "@/chain"`, browser only): `walletLogin(provider, account,
message)`, `signMessage(account, message)`, `broadcast(account, operations)`, `walletLogout()`,
`providerAvailability(provider)`, `broadcastWithActiveKey(account, operations)` (authority changes and every
wallet money action), and **`submitPosting(session, { operations, viaServer })`, the one switch for posting-level actions**:
the wallet signs `operations`, or, for a server-signing session, `viaServer` (the action's Server Action, which
rebuilds the operations itself) does. Results are `{ ok: true, value } | { ok: false, error }` with typed errors
(`not-installed`, `cancelled`, `timeout`, `wrong-account`, `not-connected`, `unsupported`, `rc-exhausted`,
`authority-missing`, `server-signing-off`, `rate-limited`, `failed`); it never throws. Operations are built in
each entity's pure module (`likeOperations` in `like.ts`, `voteOperation` in `vote.ts`, `commentOperation` /
`deleteCommentOperation` in `comment-operation.ts`, `snapOperation` in `snap.ts`, root posts `postOperation` / `postInputSchema` in
`src/domain/post/post-operation.ts` (over `commentOperation`; the community, when there is one, is the first
metadata tag, by `commentMetadata`; `showOnBlog` adds the author's own `reblogOperation` to a new community post's
transaction, the composer's "Also show on my blog", docs/AUTH.md §9), `followOperation` / `communityOperation` in `follow.ts`, `reblogOperation` in `src/domain/reblog/reblog.ts`;
`postingCustomJson` helper in `src/lib/hive-operations.ts`). **Every posting action is one entry in the registry
`SIGNING_BUILDERS`** (`src/domain/signing/signing.ts`: input schema, builder, limits) plus its exact shape in the
signer's allow-list; the UI sends it with `submitPostingAction(session, action, input)` (`posting.chain.ts`),
which picks the route and records the result through the generic Server Actions `signPosting` / `recordPosting`
(after-broadcast effects in `after-broadcast.data.ts`). Adding an action: `docs/AUTH.md` §9 "Adding an action".
The viewer's own state on a page (votes, follows, joins, saves, reblogs, likes) comes in one batched request
(`/api/viewer/state`, `PostingProvider` / `LikeStoreProvider`), so public pages stay cacheable. The same batch
carries the unread notification count for the Alerts badges (`notifications: true` →
`useUnreadNotifications()`), which of the page's comment and snap authors the viewer mutes (`muted: [authors]` →
`useMutedAuthors()`: own mutes and followed mute lists, `mutedAccounts` in `src/domain/feed/following.ts`, the one muted
set every surface applies; threads and timelines fold them behind the shared `FoldRow`) and the viewer's content choices (`preferences: true` → `useContentPreferences()`:
"Hide automated comments and snaps", Settings → Content, `src/domain/content/content-preference(.data|.actions).ts`,
table `content_preference`, no row = hide). Threads fold automated comments in the browser from that choice; the
Snaps timeline has two public cached variants (`publicSnapRule(hideAutomated)` in `snap.data.ts`, keyed by that
boolean, never by user), the second fetched by the browser only for viewers who show them. Scoring rules about
automated accounts (`AUTOMATED_REPLIER`, the automated-author penalty) never follow the choice. The list of
communities the viewer joined ("Your communities": left navigation, directory) is one more per-user read,
`/api/viewer/communities`, loaded lazily by the joined-communities store in `PostingProvider`
(`useJoinedCommunities()`) and read again after a join or leave.

Server code also runs outside Next.js in `src/jobs`: Node with tsx (TypeScript and the `@/` alias) and
`--conditions=react-server`, under which `import "server-only"` resolves to its no-op build. So jobs reuse the same
gateways and DAL; the lint boundaries apply to them unchanged.

Gateways never cache. Hive asset amounts (`"1.000 HIVE"` or `{ amount, precision, nai }`) are parsed only by
`parseAsset` / `assetSchema` in `src/domain/asset/asset.ts`, on the server and in the browser.

---

## 4. Entities — one home per business object

The owner thinks in objects: everything about users lives in one place. We get that with the standard Next.js
pattern for new projects, the **Data Access Layer (DAL) returning Data Transfer Objects (DTOs)**, as described in the
official Next.js data-security and authentication guides. Do not invent another pattern, and do not use class
instances as data (Next.js blocks classes from crossing to Client Components).

Entities: `user`, `post`, `snap`, `comment`, `community`, `like`, `vote`, `wallet`, `notification`, `feed`,
`interest-profile`, `session`. Each has a folder `src/domain/<entity>/` with up to four files:

| File | Runs | Holds |
|---|---|---|
| `user.ts` | server and browser | The `User` DTO type, and pure functions about users that both sides need. No I/O. |
| `user.data.ts` | server only | The DAL for users. Starts with `import 'server-only'`. Every read and write, the authorisation checks, and the one mapper that builds a `User`. |
| `user.actions.ts` | server only | Server Actions that change our DB (bookmark, mute, preferences). Each verifies the session itself. |
| `user.chain.ts` | browser only | On-chain operations for users (follow, update profile), built here and sent through `src/chain`. |

```ts
// src/domain/user/user.ts — the shape every component receives. Plain, serialisable, minimal.
export interface User {
  name: string;
  displayName: string;   // derived once, in the mapper
  avatarUrl: string;
  profileUrl: string;
  reputation: number;
  about: string | null;
}

// src/domain/user/user.data.ts
import 'server-only';
import { cache } from 'react';

export const getUser = cache(async (name: string): Promise<User | null> => {
  const row = await hafsql.query(/* … */);
  return row ? toUser(row) : null;
});

// The ONE place a raw account row becomes a User. Add a user field or rule here and nowhere else.
function toUser(row: AccountRow): User { /* … */ }
```

Rules:

- **Derived values are computed once, in the mapper, and shipped as DTO fields.** Components read
  `user.displayName` and `user.profileUrl`. No component parses `posting_json_metadata` or builds `'/@' + name`.
- **Raw rows never leave the DAL.** Pages and components only ever see DTOs. A DTO carries what the UI needs and
  nothing sensitive.
- **Never query an entity outside its `*.data.ts`.** A page calls `getUser(name)`. It does not write SQL.
- **Caching lives in the DAL, never in a gateway.** `cacheComponents` is on, so (per the Next.js docs
  `getting-started/fetching-data.md` "Reusing data with React.cache", `getting-started/caching.md` and
  `api-reference/directives/use-cache.md`):
  - React `cache()` only de-duplicates within one request. Use it for reads that several components make in the
    same render; it is not a cache across requests.
  - Across requests, put `'use cache'` with `cacheLife` (and `cacheTag` for targeted invalidation) on the DAL
    function. Its arguments are the cache key, and `cache()` values from outside do not reach inside it.
  - An uncached DAL read is request-time data: the component that awaits it needs a `<Suspense>` boundary.
  - A DAL function that must be fresh on every request but might finish without real I/O calls
    `await connection()` from `next/server` first (as `getSystemHealth` does), so it is never prerendered.
- **Authorisation lives in the DAL and in each Server Action** (`verifySession()` from `session.data.ts`).
  `proxy.ts` does optimistic redirects only and is never the only check.
- **Not found is a real 404** (`src/domain/existence/`): with Cache Components the static shell starts the
  response with 200, so a page's own `notFound()` cannot change the status. The proxy checks page loads
  (`Sec-Fetch-Dest: document`, or a request for HTML; never router fetches or prefetches) of `/@account…`,
  `/@author/permlink`, `/c/…`, `/t/…`: the URL's form first (`formVerdict`, pure, the same rules as the
  pages), then the mirror, then the entity's own chain read (`chainContentPresence`, `accountPresence`), which
  says "missing" only when HafSQL and the Hive API both do (`missConfirmed`); the page's own read of the same
  row reuses that answer for 10 s (`shareRecentRead`, `src/domain/source/source.data.ts`). Answers are remembered in the
  process (`EXISTENCE`: exists 10–60 min, missing 30 s), a lookup waits at most 1.5 s, and anything uncertain
  is let through to the page's in-stream not-found (200 + noindex). While `BROWSER_CHAIN_READS` is on, an
  anonymous reader's post or snap outside the mirror, or any profile page, is not looked up at all: it gets the light shell and the
  reader's browser reads it and decides "not found" (docs/HAFSQL_NOTES.md §20). An anonymous page load whose target no source
  can read now (not mirrored, HafSQL reserved, the Hive API refusing or failing) gets 503 + Retry-After for that URL
  alone (`EXISTENCE.unavailableRetryAfterSeconds`). A missing target is rewritten to
  `/<locale>/_missing` (the global not-found page `src/app/global-not-found.tsx`, status 404,
  `Cache-Control: private, no-store`) with its kind and language in request headers; every not-found page renders the one `MissingPage` (`src/components/shell`). The proxy
  and the app are separate bundles sharing the gateway singletons, so gateway error classes are branded
  (`brandErrorClass`, `src/lib/branded-error.ts`) for `instanceof` to work across them. **Deploy note:** start
  `next start` with `-H localhost` (or no `-H`), never a loopback IP such as `127.0.0.1`: Next.js renames a loopback
  IP to `localhost` in every proxy URL, so no rewrite matches the router's own origin and it is proxied over the
  network (500 behind a TLS reverse proxy). On a loopback IP the proxy skips the rewrite (`rewritesStayInternal`)
  and missing pages answer 200 + noindex instead of 404.
- **Entity UI lives with the entity:** `components/user/` owns `UserAvatar`, `UserName`, `UserLink`, `UserCard`.
  Nothing else renders a user.
- **Shared behaviour across entities** (post, snap and comment are all Hive "comments") goes in a shared module
  that their mappers call, not three copies. Mappers the browser also runs are pure modules next to the DAL
  (`post-map.ts`, `snap-map.ts`, `comment-map.ts`, `content-record.ts`, `bridge.ts`, `moderation.ts`); the DAL
  imports them, so the server and the browser build the same DTOs. That module is `src/domain/content/`: `content.ts` (pure: kind,
  tags, images, word count, payout parsing, `SNAP_CONTAINERS`) and `content.data.ts` (the mirror table `content`,
  one row per post or snap, `kind` tells them apart). Replies are mirrored without bodies by
  `src/domain/comment/comment.data.ts`. Ingest bookkeeping lives in `src/domain/ingest/` (with the
  pass's source and the block source, `ingest-source.ts`, `chain-blocks.ts`, `chain-ingest.data.ts`). Feed rules (Hot score,
  penalties, caps, the automated-replier rule) and every threshold they use live in `src/domain/feed/feed.ts`.
  Every posts feed (home, a community, a topic) is ONE feed with a scope (`PostScope` in `post.ts`;
  `scopeFilter` in `post.data.ts` is the only place a scope becomes SQL), composed on pages by
  `ScopedPostFeed` (`src/components/post`). Topic URLs are normalised by `topicOf` (`content.ts`, over
  `normaliseTags`). The tabs are `FEED_TABS` in `post.ts` (Hot, New, Following, For you, New users); `feedTabsOf(scope)` gives
  Hot and New everywhere and Following, For you and New users on home only. **New users**
  (`src/domain/feed/new-users.ts` / `new-users.data.ts`, `docs/RECOMMENDER.md` §12): public posts by accounts
  created in the last 1 / 3 / 6 months (`?joined=`, `routes.newUsersFeed`), newest first, cached per window;
  account ages are our `account_age` table (`src/domain/user/account-age(.data).ts`, the `account-ages` ingest
  stream), never HafSQL at request time. The Following feed is
  `src/domain/feed/following.ts` / `following.data.ts`: the user's on-chain follow list, mutes and the accounts
  muted by the mute lists they follow (`listMuted`, hivemind's `follow_muted`) from HafSQL,
  cached per account (tag `followingTag(account)`, invalidated by the follow action's after-broadcast effect),
  plus their pending follows; the feed is entries (`entriesPage` in `post.data.ts`): those authors' posts and
  the posts they reblogged (our `reblog` index), each post once at its earliest entry, with "Reblogged by",
  per user and uncached (`ScopedPostFeed` reads it outside every shared cache, its own Load more action checks
  origin and session). Unranked by design (`docs/RECOMMENDER.md` §12).
- **For you** (`docs/RECOMMENDER.md` §12, "Discovery"): the rules and every weight in `src/domain/feed/for-you.ts`
  (`FOR_YOU`, pure: interest (topic, term, author, network, follow) × damped popularity × Hot's penalty and freshness × read
  quality × discovery × author fade × seen; the pick slots (followed, discovery, exploration) and the pager over
  `capPage`, the cursor; fresh on reload: posts shown in the last `FOR_YOU.seen.holdBackHours` wait under "You're
  caught up" after the fresh ones, opened and liked posts are left out, one list is one snapshot (`withListFacts`,
  `splitFresh`, `forYouFeedPage`; the browser's `just-shown` cookie, `JUST_SHOWN` in reading.ts, covers a reload that
  beats the last batch of impressions; `CaughtUpDivider` via `PostFeedPage.caughtUpAt`); read quality in `read-quality.ts` (anonymous counts, `post_read_stats`, the `read-stats`
  stream); the shared floors (`CONTENT_FLOOR`, `isEmptyShell`, the reputation floor: a spam exclusion only) in feed.ts;
  terms in `src/domain/interest-profile/terms.ts` / `terms.data.ts` (`term_frequency`, `content_term`, the `terms`
  stream); the reader's network (authors their follows follow, public follow data, `interest_profile.network`) in
  `src/domain/interest-profile/network.ts` / `network.data.ts` (the daily `network` stream, the only HafSQL read
  behind For you); authors' reputation in `account_age` (`src/domain/user/author-reputation.data.ts`, the `reputations` stream);
  the discovery facts' SQL `DISCOVERY_COLUMNS` / `DISCOVERY_JOINS` in hot-inputs.data.ts; the per-user read in
  `for-you.data.ts` (session, Hot's cached candidates, profile, reading history, follows and joins; uncached), the
  offline report in `for-you-report.data.ts` (no session, so jobs can load it). The profile is `interest-profile`:
  `interest-profile.ts` (pure: `PROFILE`, `READING` reading-time points, `RESPONSE` the per-author response measure
  and fade, decay, `buildInterestProfile`, `withRelations`, `authorFade`) and `interest-profile.data.ts` (the stored row, rebuilds, the `profiles` ingest stream). Reading
  signals are `src/domain/reading/`: `reading.ts` (event schema, limits, retention), `reading.data.ts` (preference,
  history, seen stats, pruning; no session), `reading-report.data.ts` (storing a browser report: origin, session,
  rate limit, preference), `reading.actions.ts` (Settings → Privacy). The browser side is `src/components/reading`
  (one batching queue; `ImpressionMarker` in PostCard, naming the list that showed it from the nearest `FeedSourceProvider` (`FEED_SOURCES`, measurement only), `useGalleryReport` for a card's pictures browsed (the `gallery` event, `READING.gallery`), `ReadingTracker` on the post page). Bookmarks are
  `src/domain/bookmark/` (Save through the flag store's `save` kind and `saveBookmark`; saved state in the viewer
  batch; the Saved page `getSavedPage`). "Recently seen" (`/recently-seen`, account menu) is the reader's own
  impressions of the last 7 days: `src/domain/reading/recently-seen(.data|.actions).ts`, nothing while personalisation
  is off. "Not interested" (a post's More menu, `src/domain/not-interested/`, table `not_interested`; `useNotInterested` /
  `HiddenWhenNotInterested` in `src/components/post/not-interested.tsx`) hides the post from the reader's feeds, leaves it
  out of For you and is −5 in the profile; undone on `/not-interested` (linked from Settings → Content); deleted with the
  reading history. The private pages are `PersonalPostsPage` + `PersonalPostList` (`src/components/post`); Saved and Not
  interested page by the shared marked-list keyset (`src/domain/post/marked-posts(.data).ts`). Drafts and templates of posts are `src/domain/draft/`: `draft.ts` (pure: content schema with the post's caps,
  `DRAFT_LIMITS` 50 drafts / 20 templates per account, the list row `draftSummaryOf`, the reconcile rule
  `reconcileDrafts`: the last edited copy wins, a different losing text is kept as its own draft), `draft.data.ts`
  (table `post_draft`, keyed (account, id), the id made by the browser), `draft.actions.ts`; the browser side is
  `useSyncedPostDraft` (`src/components/post/use-post-draft.ts`, over the device copies in `draft-device-store.ts`),
  the draft deleted only once its post is confirmed on chain (`settlePendingPost`). An edit of a published post
  is not a server draft. Reblogs are `src/domain/reblog/`: `reblog.ts` (pure: the operation
  under custom_json id `follow`, the index's parser and planner, "Reblogged by", the shown count, the
  rebloggers cursor), `reblog.data.ts` (the `reblog` table: the `reblogs` ingest stream, the block source's
  writer, retention, and the SQL feeds join: `REBLOG_COUNT_COLUMN`, `reblogEntries`), `rebloggers(.data|.actions).ts`
  (who reblogged); the UI is `src/components/reblog` (`useReblogControl` over the flag store's `reblog` kind;
  posts only, never on one's own). One's own reblog is indexed too (it puts a community post on its author's
  blog, hivemind's rule): `SHARED_BY_OTHERS` keeps it out of the count, who reblogged and the interest profile,
  `ON_AUTHORS_BLOG` is the Blog view's rule, `indexOwnReblog` writes it right after "Also show on my blog".
  `docs/INGEST.md` §7c. Cross-posts are `src/domain/cross-post/`, over the
  convention in ONE module, `src/config/cross-post.ts` (permlink, lead line, body, the declined payout; the
  builder and the signer both read it): `cross-post.ts` (pure: the input, `crossPostOperations`, the parser
  `crossPostOf` for every app's cross-posts, the rule `crossPostProblem`, the "Cross-posted by" DTO),
  `cross-post.data.ts` (`checkCrossPostFor`: the original, the target community and the derived permlink, which
  alone fills the signer's `crossPost` context), `cross-post.actions.ts` (`checkCrossPost`, asked by the dialog
  on both routes); the mirror stores `content.cross_post_author/permlink`; feeds show the original's card
  (`withCrossPostOriginals`, `post.data.ts`) and leave cross-posts out of every scope but a community's and an
  author's (`NOT_CROSS_POST`, docs/RECOMMENDER.md "Cross-posts"); a cross-post's page is its original's. The UI is
  `src/components/cross-post` (`useCrossPost`, `CrossPostDialog`). docs/AUTH.md §9 "Cross-posts". A `*.data.ts` that a job imports must not import `session.data.ts`
  (it pulls in `next/navigation`, which fails outside Next.js).
- **Snaps** are `src/domain/snap/`: `snap.ts` (the containers' apps and tags `SNAP_APPS`, auto threads left out,
  DTOs, `displayedSnapBody`, `SNAP_MAX_LENGTH` 280 over `snapLength`, `snapOperation`, the keyset cursor) and
  `snap.data.ts` (`getSnapTimeline(cursor, filter)` from the mirror, `IS_PUBLIC_SNAP` the one visibility rule,
  `snapFilterSql` the one place a filter becomes SQL, `getSnapCommunities` the communities with snaps,
  `getSnapPage` for the shared permalink: a snap, or a reply under one with the snap as its root,
  `getSnapComposeTarget` the newest container post). The containers are ONE list, `SNAP_CONTAINER_CONFIG` in
  `src/config/snaps.ts` (account, filter slug, app name, composer tags; `SNAP_CONTAINERS` and `SNAP_APPS` derive
  from it), so adding a container is a one-file change. Timeline filters: `SnapFilter` (`parseSnapFilter`,
  `snapTimelineUrl`; `/snaps?app=<slug>&community=<hive-NNN>`); a snap's community is the `hive-NNN` tag its
  metadata names (`taggedCommunityOf`, stored as `content.snap_community`, docs/INGEST.md §8). New snaps go into
  the container `SNAP_COMPOSE_CONTAINER` (`peak.snaps`, owner decision 2026-12-23) as the `snap` posting action,
  optionally naming a community (the first metadata tag, as MyCommunity writes it); the viewer's new snaps show in
  the timelines they match by `snapMatchesFilter`, the browser twin of `snapFilterSql`. The post page (`/@author/permlink`) tries a post first, then a snap.
- **Videos** (`/videos`, `/videos/shorts`; `docs/RECOMMENDER.md` "Videos and Shorts"): the Videos view is the
  posts feed's `videos` scope (`PostScope` `{ kind: "videos", source: "all" | "3speak" }`, `?source=` read by
  `scopeWithQuery`; posts whose `video_embed` is set; no per-community cap). Shorts are `src/domain/video/`:
  `short.ts` (pure: the two identities, asset `owner/permlink` vs Hive post `embed_url`, `shortKeyOf`; the
  `ShortVideo` DTO), `short.data.ts` (no session: 3Speak's keys cached 3 min with a last-good fallback, the mirror
  join with Hot's inputs and the public rules, `toShortVideo`, ranked pages, the report), `short-feed.data.ts`
  (per reader: public cached pages logged out, ranked per request logged in with For you's `viewerFacts`) and
  `short.actions.ts` (Load more). The ranking is `src/domain/feed/shorts.ts` (For you's formula, 24 h half-life).
  The UI is `src/components/video` (one short per screen, `FeedFramePlayer`). The 3Speak player is driven by
  `postMessage` (`FRAME_CONTROLS`: play, pause, mute, unmute).
- **Wallet** is `src/domain/wallet/`: `wallet.ts` (DTOs, exact bigint money maths over the ONE VESTS ↔ HP
  conversion `vestsToHp` / `hpToVests` in `src/domain/asset/asset.ts`, power-down instalments as hived pays them, mana display, memos, history
  filters, `walletTag`), `wallet-operation.ts` (the ONE builder of each money operation, the form checks,
  `claimRewardsOperation`), `wallet-review.ts` (the review read from the exact operation), `wallet-history.ts`
  (history rows from the account's side) and `wallet.data.ts` (balances from Hive RPC, incoming delegations
  and history from HafSQL, cached per account; `invalidateWallet`, `getVestingRatio`). The page is the profile's
  `wallet` tab (`user/[account]/wallet/page.tsx`; `/wallet` redirects to your own). Money operations need the active key: they
  are sent only through the one dialog (`WalletActionsProvider`, root layout) with `broadcastWithActiveKey`,
  after `ensureWalletFor(session account)`, and are never in the signing registry or the signer's allow-list.
  The only wallet action the server may sign is `claimRewards` (`docs/AUTH.md` §9). Amount text input is parsed
  only by `parseAmountInput`, asset texts written only by `formatAsset` (`src/domain/asset/asset.ts`).
- **Governance** is `src/domain/governance/` (`/witnesses`, `/proposals`, one Explore entry): `governance.ts`
  (DTOs, `GOVERNANCE` chain constants, tags, witness status and feed, the DHF's funding line and daily budget
  `fundingOf` / `dailyBudgetOf`, the viewer's rules `witnessVoteBlock` (30 votes, none under a proxy) and the
  optimistic `withWitnessVote` / `withProxy` / `withProposalVote`), `governance-operation.ts` (the ONE builder of
  `account_witness_vote`, `account_witness_proxy`, `update_proposal_votes`), `governance-review.ts` (the review
  from the exact operation), `governance.data.ts` (witnesses and proposals from Hive RPC, cached 3 min and tagged;
  the viewer's witness votes and proxy from RPC, proposal votes from HafSQL `proposal_approvals` with the RPC
  fallback, cached 30 s per account; `invalidateGovernance`) and `governance.actions.ts` (Load more, lookup,
  the viewer's witnesses beyond the loaded pages `loadVotedWitnesses` over `getVotedWitnesses`, `refreshGovernance`). The viewer's state is its own per-user read, `/api/viewer/governance`, used only by these
  pages. These votes need the ACTIVE key: they go only through the one wallet dialog (`WalletActionsProvider`,
  `needsBalances: false`), never the signer (`docs/AUTH.md` §9 "Governance votes"). Who votes for a witness, with weight (`witness-voters.ts`: the
  block explorer's `/hafbe-api` voters, own + proxied stake) is read by the browser (`src/client-chain/governance-reads.ts`,
  `HAFBE_API_NODES`), as is a profile's Governance tab (`/@account/governance`: witness votes or proxy, proposals supported,
  `AccountGovernance`); the row shapes and their ONE mappers `toWitness` / `toProposal` are pure, in `governance-map.ts`. The UI is `src/components/governance`.
- **Profiles** (`/@account`, `src/app/[locale]/(site)/user/[account]`): one layout (header + tab bar) over a page per tab,
  tabs `PROFILE_TABS` / lists `PROFILE_LISTS` in `src/domain/user/profile-tabs.ts`, URLs `routes.userTab` /
  `routes.userList` / `routes.userWallet` (one rewrite entry in `HIVE_PATH_REWRITES`). The header is
  `getUserProfile` (hivemind, cached 10 min; metadata rules `profileMetadata`, `profileWebsite`, `reputationScore`
  in `user.ts`). The Posts tab has a Blog view (`?view=blog`, `routes.userPosts`: hivemind's blog, i.e. posts outside
  communities, community posts the author reblogged (`ON_AUTHORS_BLOG`) and others' posts they reblogged, `getAuthorBlog` over
  `entriesPage`, the mirror's 30 days). An author's posts and snaps are the author scope of the one feed (`PostScope` kind `author`) and
  of the snap DAL: recent pages from the mirror, older ones from HafSQL by key, joined by the one pagination
  `archivePage` (`content.ts`) over `authorChainPage` (`content.data.ts`). A community's and a topic's New go on past
  the mirror the same way (`archivePage` over `scopeChainPage`, `getPostFeed` → `cachedScopeArchive` in `post.data.ts`,
  `continuesOnChain(scope)` in `post.ts`): the first page is the mirror's alone, a short one streams the next page in
  (`ScopedPostFeed` → `PostFeed` `continuation`), chain pages keep the public rule (`scopeChainRows`), and Load more
  past the mirror is rate-limited per requester (`feedArchive`); Hot stays on the mirror and ends with a link to New. Comments: `getAuthorComments`
  (`comment/author-comments.data.ts`). Likes: `getLikedContent` (`like/liked.data.ts`, our `like` table read-only,
  mirror cards then HafSQL by key). Communities: `getAccountCommunities` over the shared `readSubscriptions`. Governance: the browser's `readAccountWitnessVotes` / `readAccountProposalVotes`, for every reader.
  Followers / following: `getUserList`. Wallet: the wallet entity's page. Page helpers:
  `src/components/user/profile-page.tsx`. A new tab is a `PROFILE_TABS` entry plus its page under
  `user/[account]/` (it gets the header and tab bar from the layout, and its own `ProfileTabFrame`); Hive
  front-ends' tab links map to ours in `HIVE_TAB_EQUIVALENTS` (`routes.ts`). Editing one's own profile
  (`/settings/profile`, `routes.editProfile`): `profile-edit.ts` (field rules, the merge into the current
  `posting_json_metadata` that keeps every other key, `profileUpdateOperation`: the `updateProfile` posting
  action, `account_update2` with only the posting metadata) and `profile-edit.data.ts` (the metadata fresh from
  Hive RPC right before saving, the "is it in hivemind yet" check, `invalidateUserProfile`); `docs/AUTH.md` §9
  "Profile updates".
- **Notifications** are `src/domain/notification/`: `notification.ts` (kinds, filters, per-kind settings and
  defaults, thresholds, `mergePage` across sources with one time cursor, `groupNotifications`, unread rules)
  and `notification.data.ts` (hivemind's `hive_notification_cache` and HafSQL's incoming transfers and
  delegations per user at request time (amounts through the wallet's exact helpers; rows link to the viewer's wallet history), cached a minute per account with `notificationsTag`; likes from our
  `like` index; mutes from the follow graph; `automated_account` per kind; the private read marker and
  settings in `notification_state`; `settings.autoRead`, default on, decides whether opening All moves the
  marker (`autoReadUpTo`; `markNotificationsRead` refuses the opening path when it is off), so the badge in the
  viewer batch follows it with no extra read). A failed source degrades the page to what it has plus a notice. Hive
  votes are their own kind, off in "All" and the badge by default, never shown with likes.
  docs/HAFSQL_NOTES.md §7.
- **One home per rule:** payout display, vote value, VESTS to HP, reputation, permlink generation, content
  rendering and sanitising each exist exactly once. Already placed: payout display and plain text / excerpts
  (`src/domain/content/content.ts`), image proxy URLs (`src/domain/media/media.ts`; no image is loaded from its
  own host), video files played in place (`videoSourceOf` in `src/domain/media/video.ts` over the host allow-list
  `VIDEO_HOSTS` in `src/config/video.ts`: Skatehive, PeakD and Liketu; the renderer makes them click-to-load facades
  through `embedOf` in `src/domain/content/embed.ts`, the browser plays them in the one `VideoPlayer`; they load from
  their host, never through the image proxy, and only after a press), a pressed facade becoming a player
  (`EmbedPlayer`, `src/components/content/embed-player.tsx`, for bodies and cards; one playing at a time and paused
  when scrolled away: `watchPlayback` in `video-playback.ts`; iframe players driven by `postMessage`, `FRAME_CONTROLS`),
  the video a post leads with (`leadVideoOf` in `content.ts`, stored as `content.video_embed` by the mapper; the
  card's `PostSummary.video` from `postVideoOf`, `src/domain/post/post-video.ts`; shown by `CardVideo`; the still of a lead video with none of its own is the item's stored first image, `leadStillOf`,
  passed to the renderer as `leadStill`), site URLs (`src/config/routes.ts`; no component builds a path), vote maths (mana, vote value,
  estimates, chain rules: `src/domain/vote/vote.ts`), permlink generation (`src/domain/comment/permlink.ts`),
  optimistic thread changes (`src/domain/comment/comment-edits.ts`), image uploads (`src/domain/media/image-upload.ts`
  rules and placeholders, `image-upload.data.ts` checks, metadata stripping and the hoster, `image-upload-audit.data.ts`;
  the browser side `useImageUpload` in the one `MarkdownComposer`), video uploads to 3Speak (`src/domain/media/video-upload.ts`:
  the video block, the body's player line, the reward split `threeSpeakCommentOptions`, the browser checks and the
  record's states; `video-upload.data.ts`: tokens, the `video_upload` record, the publish check the signer relies on,
  the `video-bridge` ingest stream; the browser side `useVideoUpload` + `uploadVideoInChunks` + `VideoUploadRow`
  in the one `MarkdownComposer`, Shorts in the snap composer, long videos in Create post; `docs/AUTH.md` §9), post tags in the composer (`parsePostTag`
  in `post-operation.ts`, over `normaliseTags`), "is my new post on chain yet" (`post-publish.ts` /
  `post-publish.data.ts`: HafSQL by key, matched by a digest of title and body, then mirrored and the post's
  page expired; the browser side is `PendingPostSwitch`), the post to edit (`getEditablePost` in
  `post-source.data.ts`, fresh from Hive RPC), community search for the picker (`findCommunities` in `community.actions.ts`, over the
  directory's `getCommunityDirectory`), `toTopicRef` (`src/domain/post/topic.ts`).
- **Search** is `src/domain/search/`. It CALLS the other entities' DALs and mappers and owns no table:
  - `search.ts` (pure):
    - Query parsing `searchQueryOf`: 2–100 characters, control characters dropped.
    - Tabs, sorts and pages: `SEARCH_TYPES`, `SEARCH_SORTS`, `parseSearch*`.
    - Direct jumps `directJumpOf`: `@name`, `#tag`, `hive-NNN`, Hive links via `localPathOfHiveUrl`.
    - Ranking `explainSearchScore` / `orderSearchResults`: relevance × Hot quality × Hot penalties × freshness
      with a 168 h half-life, then the feed's per-author cap. Newest is by date only.
  - `search.data.ts`: posts and snaps from `content.search_vector` (migration `20261224080000_content_search`;
    `docs/INGEST.md` §7). They use the feeds' public rules (`IS_PUBLIC_POST`, `IS_PUBLIC_SNAP`, `scopeFilter`,
    so a `PostScope` narrows a search) and are mapped by `postSummariesByIds` / `snapSummariesByIds`.
    Communities come from `getCommunityDirectory`, people from `findPeople`, topics from `findTopics`.
    `allowSearch` applies the rate limits.
  - People: `src/domain/user/user-directory(.data).ts`. Every account is a `User` from the user entity's
    `toUser`; `PersonResult` adds followers and recent posts. Results render with the one `UserRow`, as the
    followers lists do. Topics: `src/domain/post/topic-directory(.data).ts`.
  - Suggestions are `GET /api/search/suggest`, a Route Handler so the browser can cancel them.
  - The Hot inputs' SQL and mapper are shared by the feed and search in `src/domain/feed/hot-inputs.data.ts`.
- **Search engines** (`docs/SEO.md`) are `src/domain/seo/`, which owns no table: `indexing.ts` (the switch's header and
  robots rules, `CRAWL_DISALLOWED` from routes, `isIndexedProfileSection`), `alternates.ts` (THE canonical and hreflang
  builder: `localised` landing pages, `content` pages with one unprefixed canonical; every query dropped by
  `canonicalPathOf`), `json-ld.ts` (every structured-data builder and `serializeJsonLd`), `sitemap.ts` /
  `sitemap.data.ts` (children, chunking, entries; rows from the mirror through `IS_PUBLIC_POST` / `IS_PUBLIC_SNAP`,
  cached an hour). Pages put `alternates: await seoAlternates(path, kind)` (`src/components/seo`) in their metadata
  and render structured data only with `JsonLd`. Language forms of a path: `localisedPath` / `prefixedPath`,
  absolute URLs `absoluteUrl` (`routes.ts`).
- **Privacy notice and terms** (`/privacy`, `/terms`, docs/SEO.md §8): text in `Legal.*` messages, rendered by the one
  `LegalDocument`; effective date and contact in `src/config/legal.ts`; links through `LegalLinks` / `LegalNote`. When a change alters what we store or who we share it with, update the notice in the same change.
- **Rate limit for whoever is asking** (the account, else the IP): `hitRequesterRateLimit(bucket)` in
  `src/domain/rate-limit/requester.data.ts`. Used for search (60/min), suggestions (240/min), preview, the
  community picker, the voters list and feed pages past the mirror (`feedArchive`, 30/min). Search queries are never logged.

---

## 5. UI rules

- **New screens follow the approved design; they are not mocked up first** (owner, 2026-12-19). `docs/UI_DESIGN.md`
  and `docs/mockups/` define the layout patterns, the visual language and the actions. A new screen (post page,
  profile, composer, wallet, notifications …) is built in that same language from the shared components, then
  polished with the owner on the running site. Anything that would change an approved pattern, or add a new one,
  is raised with the owner first. The UI is a core part of this product, not a finishing step.
- **Every control is a shared component.** Input, select, toggle, checkbox, radio, date field, search box, button,
  badge, tabs, modal, toast, empty state, skeleton, pagination. Pages only compose them.
- **Shared components agree with each other** (height, radius, font size, border). A style change happens in the
  component, never on a page. Never override a shared component's size from outside.
- **No raw colours.** Use semantic tokens (`bg-background`, `text-muted-foreground`, `bg-primary`, `text-like`,
  `text-payout`). Themes are sets of CSS variables on `<html data-theme>` in `src/app/globals.css`, so a theme
  change is one file. Night is the default; the choice is remembered in `localStorage` and applied by a head script
  before the first paint (`src/components/theme`). Enforced by `boundaries/raw-colours`. Places that cannot use a
  CSS variable (manifest, icons, theme-color, offline page) read `THEME_COLOURS` from `src/config/theme-colours.ts`,
  which `next.config.ts` fills from `globals.css` at build time: still one place per colour.
- **Installable app** (`docs/PWA.md`): the manifest per language, the iOS tags and the theme-color meta are written
  into `<head>` by `AppDocument` (Next streams a dynamic page's metadata into `<body>`). The service worker
  (`src/lib/pwa/service-worker.ts`) never answers pages, payloads, `/api/*` or other origins: never make it cache
  anything per user. Kill switch `SERVICE_WORKER_ENABLED`. Fixed bars pad themselves with
  `env(safe-area-inset-*)`.
- **Sizes live in the component.** Control heights and type sizes are in `src/components/ui/control.ts`; a
  component's `className` is for placement only (margin, flex, width).
- **`docs/UI_COMPONENTS.md` is the catalogue.** Read it before any UI work. Update it in the same change that adds
  or alters a shared component.
- **`/dev/ui` shows every shared component** in all its states, so a change can be checked in one place.
- **All user-facing text comes from the messages files**, never inline string literals (`pnpm lint`:
  `react/jsx-no-literals`, `boundaries/ui-text`). A new string is a key in `messages/en.json` **and** its
  translation in every other `messages/*.json` (the parity test in `pnpm test` fails otherwise; same
  placeholders, plurals and tags). Numbers, dates and money are formatted in the component with the reader's
  locale (`useFormatter`, or the pure helpers that take one); a DAL or `"use cache"` function returns data,
  never display text. Never translate user content, account names, tags or community names. A new language
  is `LOCALES` + one messages file (`docs/I18N.md` §6, glossary §7).
- Server Components by default. `"use client"` only where interactivity or wallet access needs it.
- Loading, empty and error states are required for every data view, built from the shared components.
- **Every navigation responds at once** (within about 100 ms, before any data). Links between pages and every
  pill row whose choice is the URL are the shared links in `src/components/ui/nav.tsx` (`LinkTabs` for sort, tab
  and filter rows): each carries `LinkPending` (`useLinkStatus`), so the pressed one looks current and breathes.
  The part of a page its query chooses sits in a `QueryBoundary` (`src/components/shell`) on those params, so a
  new choice shows its skeleton at the press. A control that navigates without being a link (a select, a picker, a
  form when done) uses `useNavigate`, never a bare `router.push`. The shell's `NavigationProgress` bar covers
  anything still pending after 150 ms; it reads the one pending store `src/lib/pending-navigation.ts`. Never
  add another progress indicator or a pending flag of a page's own.
- **Lists load on by themselves.** Every Load-more list ends with the one `LoadMore`, which reads the next page as
  the end nears (`useAutoLoad`) and keeps the button as the fallback; its `onLoadMore` resolves to a `LoadOutcome`
  so a failure or a rate limit stops it. Never a scroll listener or an observer of a list's own.
- **A new page opens at its top.** `RouteChangeNote` (`placeNewPage`) scrolls to 0 on every link to another
  pathname, never on back / forward or a `#hash`; a link that must keep the scroll says so with `scroll={false}` on
  `NavTab` or `useNavigate` (never a scroll reset of a page's own).
- **Going back restores lists; a new visit starts fresh.** Every Load-more list keeps its pages through
  `usePagedList` (or `useRememberedState` for a list with extra state), `src/components/list`, never a bare
  `useState`: back / forward brings back the pages, their order and the card the reader opened (React
  Activity while Next.js keeps the page, else the tab's list memory per history entry, `src/lib/list-memory.ts`);
  a new history entry, a replace on the same one (`bfcacheId`), a link to the page already shown (Following
  pressed on Following) and a reload start from the server's first page at the top, and a list whose first page
  is older than `LIST_MEMORY.maxAgeMs` (30 min) is never brought back as current (back to it starts over with
  `router.refresh()`).
  A list paged in the URL (search) renders `RememberedPlace` after its cards: the place only, same rule. Per-user lists pass `personal` (keyed by
  account, cleared on logout); keys include the language; bounded by `LIST_MEMORY`. Content pages (post, snap,
  a reply's permalink) start with the one `BackLink` (`src/components/shell`): history back when the page before
  is ours (Navigation API), else the parent through `routes`.

---

## 6. Data sources

- **HafSQL** is the main read source for Hive data. Follow the `hafsql-hive` skill and `docs/HAFSQL_NOTES.md` (our
  notes on tables the skill does not cover). Indexed queries only; always bound by time or account.
- **Request-time reads never hit the public HafSQL node directly for feeds.** An ingest job (`pnpm ingest`,
  `docs/INGEST.md`) mirrors recent posts, snaps, communities and likes into our database; feeds read the mirror.
  Small, keyed, cached reads at request time are allowed where the mirror has nothing: a post outside the
  mirror, comment threads, the viewer's own state, and a community's rules, team and pinned post keys
  (`getCommunityExtras`, one indexed query per community, cached 15 minutes). Lists that continue past the
  mirror's window (an author's posts and snaps, a community's and a topic's New) read one keyed page from HafSQL
  per Load more, cached per scope and cursor, never a backfill (`docs/HAFSQL_NOTES.md` §13, §18).
- **HafSQL is a free public service: use it sparingly** (`docs/HAFSQL_NOTES.md` §16 "Sharing HafSQL").
  Request-time HafSQL is for signed-in readers only (a session cookie; `src/server/request-access.ts`, switch
  `HAFSQL_SIGNED_IN_ONLY`). An anonymous reader's post or snap page (from the mirror, or outside it) and every profile page
  (header and sections) make no server chain read at all: their browser reads what the mirror lacks (comments, author card) from public Hive API nodes (`src/client-chain`, `BROWSER_CHAIN_READS`,
  docs/HAFSQL_NOTES.md §20); verified search engines get the server page with their own small Hive API share. Anonymous and crawler traffic is served from the mirror and the public Hive API,
  within per-node and global call budgets, anonymous traffic capped to a share of them (`src/server/hive-rpc`);
  over budget a read degrades, a page is never shed for it. Request-time HafSQL has a global
  queries-per-second budget (`HAFSQL_MAX_QUERIES_PER_SECOND`) on top of the pool. Every new request-time HafSQL
  read goes through the gateway (`hafsql.query`, or `readWithFallback` when the Hive API has an equivalent),
  never its own connection.
- **Nothing the mirror can answer waits on HafSQL.** A page renders what our database has first and streams
  HafSQL extras in behind their own Suspense boundaries (community rules and team, the snap composer's target,
  comment threads), and independent reads run in parallel (the post page reads the thread alongside the post).
  Timings and the method to measure a cold load per read: `docs/HAFSQL_NOTES.md` §17.
- **Our PostgreSQL** holds: the post mirror, likes index, reblogs index (`reblog`, 180 days), events (impressions, views, dwell, pictures browsed: `reading_event`, 90
  days), interest profiles (`interest_profile`), bookmarks (`bookmark`), "Not interested" marks (`not_interested`), drafts and templates of posts (`post_draft`), the personalisation choice
  (`reading_preference`), content choices (`content_preference`), sessions, labels.
- **Hive RPC** is for what HafSQL cannot give: broadcasting, and fresh post bodies right after an edit. It is also
  the **fallback** for request-time HafSQL reads (content, threads, follows, profiles, voters, viewer state,
  community extras, wallet history) through `readWithFallback`, never scattered try/catch; fallback answers are
  cached for 30 s and never mirrored. `docs/HAFSQL_NOTES.md` §16. The **ingest job** has its own fallback:
  once per pass it picks HafSQL or the chain (`decidePassSource`, `src/domain/ingest/ingest-source(.data).ts`:
  the same `hafsqlOutageOf`, or HafSQL more than 100 blocks behind); on the chain, posts, snaps, edits, deletes
  and likes come from `block_api.get_block_range` + `bridge.get_post` through the content mirror's own mapper and
  write (`ingestChainBlocks`, `src/domain/ingest/chain-ingest.data.ts`), with its own block cursor, while HafSQL's
  cursors wait and re-read the outage afterwards. `INGEST_FORCE_FALLBACK` forces it; `/api/health` shows it under
  `fallback.ingest`. `docs/INGEST.md` §9.
- **Notifications** read HafSQL per user at request time (one indexed query for hivemind's notification cache,
  one for incoming transfers and delegations, cached a minute per account), not an ingest stream: they
  concern one account, and the cache is what `bridge.account_notifications` itself reads. Likes in them
  always come from our own index.
- **Likes** are on-chain custom JSON, indexed into our DB by the ingest job. The spec lives in `docs/LIKES_SPEC.md`.
- **Reblogs** are indexed the same way (`reblog` table, stream `reblogs`, both custom_json ids `follow` and
  `reblog`); the viewer's own "have I reblogged" is read from hivemind at request time with the viewer batch.
- **Add-ons are removable.** Anything external and optional (CombFlow labels, a future classifier) sits behind a
  provider interface in `src/server/labels`, writes to its own table, and is switched by config. The app must run
  with every add-on turned off; a missing label contributes nothing and is never an error.
- **Hive votes are not an interest signal** for ranking. Likes, dwell time, bookmarks, follows and subscriptions are.

---

## 7. Conventions

- Files and folders `kebab-case`; components and classes `PascalCase`; constants `UPPER_SNAKE_CASE`.
- Server Actions return `{ success: boolean; error?: string; data?: T }` and never throw.
- No `any`. Validate everything that comes from outside (chain JSON, API responses) with zod at the gateway.
- Sanitise all Hive content before rendering, in the one content renderer.
- Every chain broadcast goes through `src/chain`, which shows the shared "approve in your wallet" state
  (`WalletApproval`, mounted once in the root layout).
- Every Server Action starts with `authorizeAction()` (origin and session) or, before login, `isSameOrigin()`
  plus a rate limit; the acting account always comes from the session, never from the input.
- A feature that needs login calls `requireLogin(action, run)` (`useRequireLogin`); logged out it opens the login
  dialog and continues after login. Actions not built yet show the shared "coming soon" message.
- Posting actions update the UI at once and roll back on failure, through pure state machines
  (`vote-state.ts`, `src/lib/optimistic-toggle.ts`, `comment-edits.ts`); errors use `usePostingError`.
- Domain mappers, pure functions and ranking code get Vitest tests. Money and reward maths always do.
- **Stop every server or background process you start** (dev server, watcher, test runner) before reporting a
  task done, and check the port is free. This applies to agents and to the main session. Never leave one running.
- Before finishing a task: remove debug logs, scratch files, commented-out code, unused imports, and components
  that were replaced.

---

## 8. Security and privacy

- Secrets are never printed, committed or pasted. Refer to keys by name. `.env` files are never committed.
- Reading history and dwell data are personal data: stored off-chain, tied to the session, never exposed publicly,
  never logged. Only logged-in readers are recorded; raw events are deleted after 90 days; the user can turn
  personalisation off and clear the history (Settings → Privacy). Saved posts are private to their owner.
- A user's keys never reach our server; the server signs only allow-listed posting operations with the app
  account's key for users who granted it authority. Everything else is signed in the user's own wallet, and the
  server only verifies signatures over texts it issued, against public keys read from the chain
  (`docs/AUTH.md` §8, §9). The app account's key lives only in the server environment (`HIVEBRAPP_POSTING_KEY`),
  is read only by `src/server/signer`, and server signing is behind the kill switch `SERVER_SIGNING_ENABLED`.
- **Account creation** (`docs/AUTH.md` §10): the app creates Hive accounts for Gmail users with the app account's
  ACTIVE key (`HIVEBRAPP_ACTIVE_KEY`, only `src/server/account-creator`, kill switch `ACCOUNT_CREATION_ENABLED`,
  one exact operation shape). The new account's owner key is the one user key the server holds: sealed
  (AES-256-GCM, `CUSTODY_ENCRYPTION_KEYS`), never used to sign in stage 1, and the account is custodial (no money
  actions) until claimed. Email addresses in that queue are stored only as keyed HMACs.
- Image uploads (any logged-in user) are signed by the app account and stored on the image hoster under its
  name (the hoster accepts no delegated authority): only the hoster's upload challenge for those exact bytes
  can be signed that way, behind `IMAGE_UPLOAD_ENABLED` as well. Files are checked by their bytes (JPEG, PNG,
  GIF, WebP; 10 MB), stripped of EXIF and GPS metadata, sent under a generic file name, rate-limited per
  account and globally, and audited per user (`image_upload_audit`, 90 days). `docs/AUTH.md` §9 "Image uploads".
- Video uploads (any logged-in user) go straight from the browser to 3Speak with a single-use token our server
  mints for the session's account (`THREESPEAK_API_KEY`, only `src/server/threespeak`, kill switch
  `VIDEO_UPLOAD_ENABLED`). The signer signs `comment_options` only as the mandatory 3Speak split (exactly
  `encoder.pay` 100 and `threespeakfund` 1000) next to a new post or snap carrying an asset our record issued to
  that account, or as a cross-post's declined payout (max 0.000 HBD, curation off, no beneficiaries) next to the
  new root post that cross-posts an original `checkCrossPostFor` confirmed; never on an edit, never otherwise. `docs/AUTH.md` §9 "Video uploads".
  A reblog of one's own post is signed only as the last operation of the `post` action's new community post
  (`withoutOwnReblog`, `SigningContext.newRootPost`; docs/AUTH.md §9 "Also show on my blog").
- A user's Google email and their Google ↔ Hive link are personal data: shown only to them, never logged.
  Google tokens are never stored.
- Session cookies hold a random token; the database stores only its hash. Logs never contain tokens,
  signatures, challenge texts or IPs.
- **Content-Security-Policy** (`docs/SECURITY.md`): built in ONE module, `src/domain/security/content-security-policy.ts`,
  from the hosts' own config modules, and set by the proxy on every page with a fresh nonce. Scripts: `'self'`, the
  nonce, and by hash our fixed inline scripts (`ALL_DOCUMENT_SCRIPTS`, `src/components/shell/document-scripts.ts`: a new
  inline script goes there or it is refused) and React's in the build's static shells; never `'unsafe-inline'` or
  `'unsafe-eval'` for scripts. A new outside host (API, player, video host) is added to its config module and the
  policy follows. `CSP_MODE`: `off`, `report-only` (default), `enforce`. Violations go to `/api/csp-report`
  (validated, rate-limited, logged without queries or reader data) and are counted in `/api/health`.

---

## 9. Docs

| File | Purpose |
|---|---|
| `docs/PLAN.md` | Status and backlog. Updated when work starts or ships. |
| `docs/UI_DESIGN.md` | The approved UI design. Read before any UI work. |
| `docs/UI_COMPONENTS.md` | Shared component catalogue. |
| `docs/HAFSQL_NOTES.md` | Tables and query shapes we use beyond the skill. |
| `docs/LIKES_SPEC.md` | The on-chain like operation. |
| `docs/AUTH.md` | Login and signing: the agreed design and what is built (wallet login §8; Google, linking, signer §9). |
| `docs/RECOMMENDER.md` | Signals, scoring and feed rules. |
| `docs/INGEST.md` | The ingest job: how it runs, streams, cursors, guarantees, measured timings. |
| `docs/PWA.md` | The installable app: manifest, icons, the service worker's rules, update and recall, install entry, wallets in standalone mode, the push design. |
| `docs/I18N.md` | Languages: how the locale is chosen and cached, the saved choice, guards, adding a language, the pt-BR glossary. |
| `docs/SECURITY.md` | The Content-Security-Policy: directives and why, nonces and hashes with Cache Components, reports, what was checked. |
| `docs/SEO.md` | Search engines: the indexing switch, robots.txt, sitemaps, canonical and hreflang policy, noindex pages, structured data, the launch checklist. |

---

## 10. Open decisions (owner)

1. **Project name** and repo. The displayed name is now **"HiveBR"** (owner, 2026-12-23); the final project name
   (repo, package, services) is otherwise still open. The owner does not want a bee-themed name. ("Waggle" was liked
   as a word but its Hive account and domains are taken.) The displayed name lives only in `SITE.name`
   (`src/config/site.ts`); messages use `{siteName}`, so changing it is a one-file edit.
2. **Hosting:** the owner's shared server. Deployed 2026-12-19 as an experimental, non-public instance: the web
   app as a service and the ingest on a 5-minute timer. Deploying is a push to GitHub followed by the server's
   deploy script; the main session does it, on the owner's word. Server details, paths and commands are kept
   out of this public repo, in the gitignored `docs/SERVER.local.md`. The domain is `hivebr.app`: public, but marked not-to-index until launch (`SEARCH_INDEXING_ENABLED`, launch checklist in `docs/SEO.md` §8).
