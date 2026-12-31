# Login and signing — design

> **Account creation for Google users: BUILT, switched OFF, §10 (branch `feature/account-creation`).**
>
> **Status (2026-12-22): wallet login, sessions and the browser broadcast gateway are BUILT (§8). Google login,
> linking, the posting-authority grant/revoke and the server-side signer (likes only) are BUILT on branch
> `feature/google-login` (§9); server signing ships switched OFF. §1–§7 remain the agreed design; where §9 differs,
> §9 records the decision.**

## 1. What the owner decided

- **Two ways to log in, both first-class:**
  - **Wallet login** (Keychain and the other Aioha providers), as usual on Hive: no Google account, and the user
    signs every transaction in their wallet.
  - **Google login, optional.** A Hive username is **linked** to the Google account.
- A Google user is **offered** the option to grant **posting authority** to the app's own Hive account. With it, the app
  signs posting-level operations for them, so they do not approve every action in a wallet.
- This must make the app usable **on a phone in a normal browser, without Keychain**.
- The app gets its own Hive account for this.

## 2. How it works

| Step | What happens | Key needed |
|---|---|---|
| Sign in with a wallet | The user signs a login challenge with their posting key. Creates our session for that Hive account. Every later action is signed in the wallet. | posting |
| Sign in with Google | Google OAuth. Creates our session. No Hive involved yet. | none |
| Link a Hive account | The user proves they control the account (§3). We store Google id ↔ Hive username. | posting |
| Grant posting authority (optional) | The user adds the app account to their posting authority, on chain. | **active**, once |
| Everyday actions | **Every posting-level action the app offers** (like, vote, comment, post, edit, delete, follow, mute, reblog, community subscribe): our **server** signs with the app account's posting key, naming the user as the acting account. The user's wallet is not asked. | none from the user |
| Money | Tips, transfers, power up/down, changing authorities. Always signed by the user's own wallet. | active, every time |

Facts that shape the design:

- **Granting authority needs the active key, once.** It is an account update, which Hive only accepts with active
  authority. On a phone without Keychain the realistic routes are a HiveSigner authorise link (opens in the normal
  browser; the key is typed on hivesigner.com, never on our site), the Keychain mobile app, or HiveAuth.
- **Posting authority cannot move funds.** It can vote, post, comment, follow and send posting-level custom JSON.
- **Resource Credits are still the user's.** The acting account pays, not the app account.
- **Tips can never go through the app account.** A transfer needs the active key, so a tip always opens a wallet
  step. On a phone that is a HiveSigner or Keychain-mobile hand-off.
- A user who does not grant authority can still use the app: every action is then signed in their wallet, as in
  the original plan. A session therefore knows **how it signs**: in the wallet, or through the server. The one
  broadcast gateway hides that difference from every component (`CLAUDE.md` §7).
- The wallet login challenge and the Google link proof (§3) are the same mechanism, built once.

## 3. Proving the link (do not skip)

Claiming a username must require proof that is **bound to this Google session**. Otherwise anyone could type
`alice`, and if `alice` had already granted authority to the app for her own login, they could act as her.

- The server issues a one-time challenge tied to the session. The user signs it with the account's posting key
  (Keychain, HiveAuth, HiveSigner, or another Aioha provider). The server verifies the signature against the
  account's on-chain posting keys, then stores the link.
- The on-chain grant alone is **not** proof of who is at the keyboard and is never accepted as such.
- Before signing anything for a user, the server checks that the link exists **and** that the app account is
  currently in that account's posting authority (cached briefly; a revoke on chain must take effect quickly).

## 4. The app account's key is the crown jewel

Whoever holds the app account's posting key can post, vote and send posting-level custom JSON **as every user who
granted authority**. That is the price of this convenience, and it is where the effort goes:

- **One server-side signer module** (a new gateway, server-only). Nothing else can reach the key. It is a secret in
  the server environment, never in the database, never in the repo, never logged.
- **Allow-list of operations.** The signer builds operations itself from validated inputs; it never signs
  operations supplied by the browser. Allowed: `vote`, `comment` (post, reply, edit), `delete_comment`, and
  `custom_json` with ids `like`, `follow` (follow, mute, reblog) and `community` (subscribe, flair-free actions),
  and `claim_reward_balance` (the account's own rewards into its own balances; 2026-12-22, see §9), and
  `account_update2` as a profile update only (the account's own `posting_json_metadata`, no keys or
  authorities; 2026-12-23, see §9). Everything else is refused; no operation that moves money elsewhere (transfer, power up or down,
  delegation, savings) is ever on it: those need the active key and are signed only in the user's wallet. In particular no arbitrary `custom_json` ids: many games and layer-2 apps accept
  posting-key custom JSON for things of value.
- **Rate limits** per user and globally, and an **audit log** of every operation signed (who, what, when, tx id).
- **Session hardening**, because a session can now act on chain: secure, http-only, same-site cookies; Server
  Actions verify the session and origin; re-authentication for linking, unlinking and granting.
- **Kill switch and rotation.** A config flag stops all server-side signing at once. Rotating the app account's
  posting key invalidates a leaked key without users doing anything, since they authorised the *account*.
- The app account holds no funds and its active and owner keys are kept offline by the owner.
- **Users can revoke at any time** on chain, from any wallet; the app shows the status and offers a revoke link.

## 5. What this changes elsewhere

- **Likes** (`docs/LIKES_SPEC.md` §5): server-side signing becomes the default route; no wallet prompt at all.
  Batching in one transaction still applies.
- **Aioha stays, with a smaller job:** the one-time link proof, the authority grant, and every active-key action
  (tips, wallet). It also serves users who prefer to sign everything themselves.
- **`CLAUDE.md` §8** currently says signing happens in the user's wallet. It becomes: *a user's keys never reach
  our server; the server signs only allow-listed posting operations, with the app account's key, for users who
  granted it authority.*
- **Privacy:** the Google email ↔ Hive username link is personal data. It is stored only in our database and
  never shown publicly or to other users.
- **Stack:** ~~an auth library for Google sign-in~~ **decided 2026-12-22:** no auth library. The OIDC steps are
  written out in `src/server/google` (about 150 lines) on our own sessions; only ID-token verification uses `jose`
  (signature, JWKS, claims). Transactions are signed with `hive-tx`, already used for login proofs (§9).

## 6. Open choices for the owner

1. ~~Is Google the only way in?~~ **Decided 2026-12-20: no.** Wallet login stays, signing every transaction;
   Google login is optional.
2. ~~The app account's name.~~ **`hivebrapp`** (owner, 2026-12-20). The owner creates and holds it. Its posting
   key goes into the server environment by the owner's hand; its active and owner keys never touch the server.
   The name lives in `src/config` only, so changing it is a one-file edit.
3. ~~One Hive account per Google account, or several?~~ **Decided 2026-12-20: strictly one to one** (see §7).
4. ~~Which operations the server may sign.~~ **Decided 2026-12-20:** once a user grants posting authority, **all**
   posting-level actions in the app are signed by the server, votes included; the wallet is used only for
   active-key actions. The allow-list in §4 stays as the safety boundary: it is the list of operations the app
   offers, built by the server from validated inputs, and it grows when the app gains a posting-level feature.
   The server never signs an operation the browser supplies.
5. **People without a Hive account.** Google login makes it possible to create one for them later (the app
   account can claim account-creation tokens). It raises key-custody questions and is out of scope for now.

## 7. One Google account, one Hive account

Decided by the owner (2026-12-20), with future account creation through Google login in mind: a Google identity
must be worth exactly one Hive account, so it cannot be farmed.

- **One to one, both ways.** A Google account links to at most one Hive account, and a Hive account to at most
  one Google account. Both are unique constraints in the database, not just checks in code.
- **The identity is Google's stable account id (`sub`), never the email text.** Emails can change; `sub` cannot.
- **Email aliases do not count as a different person.** We also store a **normalised email** and require it to be
  unique:
  - lower-cased;
  - everything from a `+` to the `@` removed (`name+anything@…` → `name@…`), for every domain;
  - for Gmail (`gmail.com` and `googlemail.com`): dots in the name removed and the domain unified, because
    Gmail delivers all those spellings to the same mailbox.
  The rule is one pure, tested function. Only Google-verified emails are accepted (`email_verified`).
- **Linking can change; creation is once, ever** (owner, 2026-12-20).
  - **Linking:** a Google account has at most one Hive account linked **at a time**. It can unlink and link a
    different existing Hive account. Linking does not use up anything.
  - **Creating** (future): one Google account can create **one** Hive account, ever. Unlinking does not give the
    right back.
  - To enforce that, every account creation writes a permanent record keyed by the Google identity (its `sub`
    and normalised email). The record survives unlinking and the user cannot delete it. Creation is refused when
    a record exists for that `sub` **or** that normalised email.
- A user who loses access to their Google account is not locked out of Hive: wallet login always works.
  A Hive account that was unlinked may be linked by another Google account, subject to the same proof (§3).

**Resource Credits (verified on chain 2026-12-23).** A transaction the server signs is charged to the acting
user, not to `hivebrapp`: the app account's credits were untouched by the first server-signed like. So a user's
own RC is the natural cap on what they can do through the app, and the signer's rate limits exist to protect the
app's name and server, not its credits (owner, 2026-12-23: no extra daily caps for now). The reverse applies to
account creation: new accounts have almost no RC, so the app would delegate RC to them, and per-user limits on
*that* budget must be designed with the feature.

What this does **not** stop, to be solved before account creation is switched on: someone who owns a domain with
a catch-all mailbox, or who simply registers several real Google accounts. Likely answers then: limit creation to
Gmail addresses, a daily cap, and a cost or delay per created account. Not needed for linking existing accounts.

## 8. What is built (wallet login) and why

Built on `feature/wallet-login`. Everything below is designed so Google login and the server signer slot in
without rework.

### Providers

| Wallet | Where it works | Notes |
|---|---|---|
| Hive Keychain | Desktop browser extension; on phones, inside the Keychain Mobile app's own browser | `requestSignBuffer` for login, `requestBroadcast` for likes |
| HiveAuth | Any browser, desktop or phone; approval in Keychain Mobile or another HiveAuth wallet | Desktop shows a QR code; on a phone, an "Open the wallet app" deep link (`has://auth_req/…`) |
| Peak Vault | Desktop browser extension | |
| Ledger | Chromium browsers with WebUSB (not Safari or Firefox, not iOS) | Posting key path SLIP-48 role 4 |

Not offered: **HiveSigner** (its login returns an OAuth token, not a signature over our challenge, and it needs a
registered HiveSigner app, which would be the app account), and **MetaMask Hive Snap** (niche; can be added in
`src/chain/aioha.ts` later). **On a phone in a normal browser (Safari, Chrome) the one working route today is
HiveAuth** with Keychain Mobile installed; Keychain Mobile users can also open the site inside the app's browser.
Google login (§1) is what will make the phone browser work without any wallet app.

### Challenge

`src/domain/session/challenge.ts` (format, pure) and `challenge.data.ts` (issue and verify, server). Built once and
used for every proof: `issueChallenge(purpose, account, { subject })` / `verifyChallenge(purpose, signature,
{ subject })`. `purpose` is `login` today; the Google link proof (§3) adds `link` and passes the Google session as
`subject`, so a proof for one session cannot be used in another.

```
hivebr.app asks you to log in as @alice.

Signing this proves you control the account. It does not give access to your keys or funds.

Domain: hivebr.app
Account: alice
Purpose: login
Nonce: <32 random bytes, base64url>
Issued: <ISO time>
Expires: <ISO time, +5 minutes>
```

- The challenge id is a random token in a short-lived (5 min) http-only, same-site-strict cookie
  (`__Host-challenge` in production); the database stores only its SHA-256. One pending challenge per browser.
- Verification rebuilds the exact text from the stored row (the browser never sends it back), consumes the
  challenge atomically (a replay or a second attempt finds it used), checks purpose, subject and expiry, recovers
  the public key from the signature (SHA-256 of the UTF-8 text, as Keychain's `requestSignBuffer` signs), then
  **re-reads the account's posting authority from the chain** (`condenser_api.get_accounts` through the Hive RPC
  gateway, validated with zod).
- **Authority rule:** the recovered key must be one of the account's posting `key_auths` and its weight alone must
  meet the posting threshold. Accounts whose posting authority needs several keys or other accounts
  (multi-signature, `account_auths` only) are refused with a clear message (`unsupported-authority`,
  `insufficient-weight`): one wallet signature cannot prove control of them. Posting keys only; active and owner
  keys are never asked for.
- **Crypto library: `hive-tx`** (MIT, no runtime dependencies, bundles the audited `@noble/secp256k1` and
  `@noble/hashes`, maintained). Used only in `src/server/hive-crypto` (lint boundary) for signature recovery and,
  in tests, key generation. `@hiveio/dhive` (pulled in by Aioha) is heavier and Node-crypto bound; `@hiveio/wax`
  is a large WASM bundle for one function.

### Sessions

`src/domain/session/session.data.ts`. **No auth library**: Auth.js's credentials provider forces JWT sessions
(not revocable server-side) and Better Auth's user model requires an email, which wallet users do not have. The
Next.js authentication guide's database-session pattern is a few dozen lines, so we own it:

- Cookie: a random 256-bit token, http-only, `Secure` and `__Host-` prefixed in production, `SameSite=Lax`. The
  `session` table stores only its SHA-256, so a database leak gives no usable cookies.
- Expiry: 30 days after the last rotation, at most 90 days after login. The token rotates after a day of use;
  the previous token stays valid for 60 seconds so parallel requests do not log the user out.
- Revocable at once: logout deletes the row; "log out on all devices" deletes every row of the account. A new
  login in the same browser replaces its old session.
- Each row records **`method`** (`wallet` now; `google` later), **`signing`** (`wallet` now; `server` when the
  user grants the app account authority) and the wallet **`provider`**. Google adds a nullable identity column
  and its own `method` on the same table, through a small OAuth library (Arctic or openid-client), no rework.
- `getSession()` (React `cache`) and `verifySession()` for pages; `authorizeAction()` for Server Actions (checks
  the Origin header against the host, then the session, and rotates). The Session DTO is
  `{ account, user, method, signing, provider }`; the account always comes from it, never from the client.
- The root layout passes the **un-awaited** session promise to a client `SessionProvider` (Next.js guide
  "authentication with Cache Components"): every page keeps its static shell and public data cache, and the
  session streams in behind a Suspense boundary.
- `proxy.ts` only redirects pages that need login (`/submit`, `/notifications`) to `/login?next=…` when no
  session cookie is present. It never touches the database.

### Rate limits

One helper, `hitRateLimit(bucket, subject)` (`src/domain/rate-limit`), a fixed-window counter in the `rate_limit`
table (atomic upsert, so it holds across server processes). Limits in `rate-limit.ts`: challenge issue per IP
(20/10 min) and per account (10/10 min), login attempts per IP (30/10 min), like recording per account (120/min),
viewer like-state reads per account (240/min). The client IP is `CF-Connecting-IP`, then `X-Real-IP`, then the
last `X-Forwarded-For` hop (production runs behind Cloudflare and Caddy).

### The browser gateway (`src/chain`)

The only module that imports `@aioha/*` (lint boundary), loaded lazily on first use. Entry points:
`walletLogin(provider, account, message)`, `signMessage(account, message)`, `broadcast(account, operations)`,
`walletLogout()`, `providerAvailability(provider)`. Results are `{ ok, value } | { ok: false, error }` with typed
errors: `not-installed`, `cancelled`, `timeout`, `wrong-account`, `not-connected`, `unsupported`, `failed`. While a
wallet is asked, it sets the shared "approve in your wallet" state (`WalletApproval` in the root layout; the login
panel shows its own, with the HiveAuth QR code). A future server signer becomes a second path inside the same
`broadcast`, chosen by the session's `signing`; components do not change.

### Key rule (§5)

Unchanged and enforced: a user's keys never reach our server. The server only ever sees a signature over a text
it issued, and public keys from the chain.


## 9. What is built (Google login, linking, server signer) and why

### Google sign-in (`src/server/google`, `src/domain/session/google-sign-in.data.ts`)

OpenID Connect authorization-code flow, server side only, scopes `openid email`.

1. `GET /api/auth/google/start?next=` — refused when Google is not configured (`GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`), when `Sec-Fetch-Site` says cross-site, or over the per-IP limit (`googleSignInIp`,
   30 / 10 min). Makes `state`, `nonce` and a PKCE verifier (32 random bytes each), stores them with `next` in a
   short-lived cookie (`__Host-google-oauth` in production; httpOnly, SameSite=Lax, 10 minutes) and redirects to
   Google with `code_challenge_method=S256` and `prompt=select_account`.
2. `GET /api/auth/google/callback` — takes (and deletes) that cookie, compares `state` in constant time,
   exchanges the code with the verifier and the client secret, and verifies the ID token with `jose`:
   RS256 signature against Google's JWKS (cached by `jose`), `iss` (`https://accounts.google.com` or
   `accounts.google.com`), `aud` = our client id, `exp`/`iat` (60 s tolerance), `nonce`, `azp` when present,
   `email_verified` true. Google's access and ID tokens are never stored or logged.
3. The identity is recorded (`google_identity`: `sub`, email, normalised email) and a new session is created
   (`method = "google"`, `google_sub`, `account` NULL). Linked users go to `next`; unlinked ones to /settings,
   where the guided steps continue. Failures go to `/login?google=<reason>`.

A Google sign-in without a linked Hive account is a limited state: the viewer has `google` but `session` is null,
so every action that needs login opens the guided steps instead.

### One session system

A Google session stores the Google `sub`, never a Hive account. Its Hive account is the **current** link, read
on every request: unlinking ends the pairing on every device at once, with no session rows to chase. A wallet
session of the same account and a linked Google session are the same user everywhere (likes, profile, "log out
on all devices" ends both kinds).

Hardening added: the session token rotates on every privilege change (link, unlink) as well as daily;
linking, unlinking and granting need a **recent Google sign-in** (the session was created within 10 minutes;
otherwise the UI offers "Confirm with Google", which signs in again); every Server Action checks the origin;
cookies stay httpOnly, Secure and `__Host-` in production.

### Linking (`src/domain/account-link`)

Same challenge as wallet login (§3), purpose `link`, with the subject `google:<sub>`: the text says "asks you to
link @alice to your Google sign-in", is bound to this browser (cookie) and to this Google account, and is spent
on first use. A login challenge cannot be used to link, nor a link challenge to log in.

Rules are unique constraints in `account_link` (primary key `google_sub`, unique `account`, unique
`email_normalised`); the code checks first only to give each refusal its own message, and explains a
constraint violation in a race with the same checks:

| Refusal | When | Shown |
|---|---|---|
| `google-already-linked` | this Google account already has a link | before the proof |
| `email-alias-in-use` | another Google account with an alias of this email has a link | before the proof |
| `account-linked-elsewhere` | the Hive account is linked to another Google account | **only after** a valid signature, so it reveals nothing to strangers |
| `reauth-required` | the Google sign-in is older than 10 minutes | before the proof |

Unlinking removes the row, rotates the session and stops server signing at once. It does **not** touch the
chain: the app account keeps its posting authority until the user revokes it. The settings page says so and
offers the revoke right there (a revoke is allowed for the unlinked account by name, because it only builds an
unsigned operation that the account's own active key must sign).

Routes that work for the link proof (posting key) and the grant (active key):

| Route | Desktop | Phone (normal browser) |
|---|---|---|
| Keychain extension | link and grant | — |
| HiveAuth with Keychain Mobile (QR on desktop, deep link on the phone) | link and grant | link and grant |
| Keychain Mobile in-app browser | link and grant | link and grant |
| PeakVault extension | link and grant | — |
| Ledger | link (posting key); grant not verified (active-key path untested) | — |

HiveSigner is **not** built. It could add one phone route for the one-time grant (its authorise page, where the
active key is typed on hivesigner.com, not on our site) but cannot sign our link challenge in the way §3 needs, so
it would only ever be a grant helper. Owner decision.

### Posting authority for the app account (`src/domain/app-authority`)

`planAuthorityChange(account, posting, app, "grant" | "revoke")` builds `account_update2` with **only** `posting`
set (owner, active and memo omitted; empty `json_metadata` and `posting_json_metadata` mean "unchanged" in hived):

- the existing posting authority is copied exactly: the threshold, every key with its weight, every other
  account with its weight;
- grant adds `[hivebrapp, threshold]` so the app account signs alone; revoke removes it;
- `account_auths` are sorted by byte order, as the chain requires;
- nothing is sent when the change is already in place (`unchanged`);
- refused when it would exceed 40 entries, when the threshold is above 65535, when a revoke would leave the
  posting authority unable to reach its threshold, or when the authority is malformed.

It is built on the server from a fresh (uncached) read and signed in the user's own wallet with the **active**
key (`broadcastWithActiveKey`). The page then polls the chain until the change is visible and shows the new state
without a reload. Grant is offered only to Google-linked sessions (owner question: wallet-only users). **"Remove
authority"** is shown on /settings whenever the app account is in the account's posting authority (or the status
is unknown), for Google and wallet sessions, whether or not server signing is on, and after unlinking; the status
it reads (`authorityForSettings`) never depends on the signer. Without a wallet in this browser it offers to
connect one (HiveAuth for a phone) and says any Hive wallet can remove it.

The status (`getAppAuthorityStatus`) is cached for 30 s (tag `app-authority:<account>`), invalidated on link,
unlink, grant, revoke, and whenever the chain refuses a server signature for missing authority.

### The signer (`src/server/signer`, `src/domain/signing`)

- **Gateway** `src/server/signer`: the only reader of `HIVEBRAPP_POSTING_KEY` (via `src/config/signer-key.ts`,
  outside the zod env so the key never sits in the parsed config). The key is parsed once into a frozen object
  that holds it in a closure and serialises as its public key only. Lint boundaries: `boundaries/signer-key`
  (only the signer imports the key module) and `boundaries/signer` (only `src/domain/signing` calls the signer).
- **Kill switch** `SERVER_SIGNING_ENABLED`, default **off**, checked before signing and again before broadcast.
  Image uploads also need `IMAGE_UPLOAD_ENABLED` (below, "Image uploads").
- **Allow-list, twice** (owner's rule: every posting-level action of a user who granted authority is signed
  here, never in their wallet):
  1. The registry `SIGNING_BUILDERS` (`src/domain/signing/signing.ts`): one entry per action, each with its zod
     input, its ONE builder (shared with the wallet route, so both send byte-identical operations), its
     per-account limits and its record limit. The server builds the operations itself from the validated
     input for the session's account; it never signs operations the browser supplies.
  2. The gateway's own exact-shape check (`src/server/signer/signer.ts`), whatever the caller:

     | Operation | Accepted shape | Refused |
     |---|---|---|
     | `custom_json` id `like` | `["like"\|"unlike", {account, author, permlink, app?}]`, `account` = the posting account | any other id, active auths, more than one posting account, JSON > 8 KB |
     | `custom_json` id `follow` | `["follow", {follower, following, what: ["blog"] \| []}]`, follower = poster, following ≠ poster | mute (`ignore`), blacklists, any other key |
     | `custom_json` id `follow`, reblog (2026-12-27) | exactly `["reblog", {account, author, permlink}]` (reblog) or `["reblog", {account, author, permlink, delete: "delete"}]` (undo): a two-element array, the body exactly those keys; `account` = the single posting account (the poster, which the signer is told and checks against the session's linked account); `author` a valid account name ≠ `account` (no reblog of one's own post, except after a new community post: "Also show on my blog"); `permlink` a valid link (1–256 of `a-z0-9-.`) | the `reblog` custom_json id, any other or missing key, `delete` with any value but `"delete"`, another account's name, a reblog of one's own post, a bare object or another array length, active auths, more than one posting account |
     | `custom_json` id `community` | `["subscribe"\|"unsubscribe", {community: "hive-NNN"}]` | roles, pins, mutes, flair, any other key |
     | `vote` | exactly `voter, author, permlink, weight`, integer weight −10000…10000 | |
     | `comment` (reply) | replies and their edits (parent author set; snaps and their edits too), body 1 B–50 KB, `json_metadata` a JSON object ≤ 8 KB, title ≤ 255 B, exactly the 7 keys. An edit (2026-12-31) is the `comment` action in edit mode with the version on chain as `original`: the same parent and permlink, every metadata key it does not manage kept (`editedCommentMetadata`), a Short's player line kept, never `comment_options` | `comment_options` (beneficiaries, payout limits: reward-moving) |
     | `comment` (root post, 2026-12-22) | `parent_author` `""`; `parent_permlink` (the category) lower-case letters, digits and hyphens, 1–255 chars; `author` = the session's linked account (the signer is told it and refuses any other); `permlink` a valid link; a non-blank `title` ≤ 255 B; body 1 B–50 KB; `json_metadata` ≤ 8 KB holding only `app` (1–100 chars), `format` (`"markdown"`, required), `tags` (≤ 10, each ≤ 24 chars of letters, digits, hyphens), `users` (≤ 10 names ≤ 16 chars), `links` and `image` (≤ 10 strings ≤ 1000 chars); a community category (`hive-NNN`) must also be `tags[0]`; exactly the 7 keys | any other metadata key (`beneficiaries`, `description`, …), another format, a blank title, `comment_options` in the same or any batch |
     | `comment` + `comment_options`, cross-post (2026-12-25) | only the exact form in "Cross-posts" below, with the signing DAL's check in the context | every other `comment_options`; the cross-post metadata in any other batch (`signableAccount` still refuses it as a root post) |
     | new community post + the author's own reblog of it (2026-12-25) | only the exact form in "Also show on my blog" below, with the `post` action's `newRootPost` in the context | a reblog of one's own post in any other batch or alone, an undo, the `reblog` id, after an edit, a reply, a blog post or a cross-post |
     | `delete_comment` | exactly `author, permlink` | |
     | `claim_reward_balance` (2026-12-22) | exactly `account, reward_hive, reward_hbd, reward_vests`; `account` = the session's linked account (the signer is told it and refuses any other); amounts as exact asset texts `^\d{1,15}\.\d{3} HIVE$`, `^\d{1,15}\.\d{3} HBD$`, `^\d{1,15}\.\d{6} VESTS$`; at least one non-zero | an all-zero claim, another precision or symbol, negative amounts, any extra key; every money-moving operation (`transfer`, `transfer_to_vesting`, `withdraw_vesting`, `delegate_vesting_shares`, savings operations) |
     | `account_update2` (profile update, 2026-12-23) | exactly `account, json_metadata, posting_json_metadata, extensions`; `account` a valid name and = the session's linked account (the signer is told it and refuses any other); `json_metadata` exactly `""` (the chain leaves it unchanged); `extensions` exactly `[]`; `posting_json_metadata` a string ≤ 16,384 B (`MAX_POSTING_JSON_METADATA_BYTES`) that parses to a JSON object whose `profile` is a JSON object | `owner`, `active`, `posting` or `memo_key` present (so no key or authority change, including the Settings grant, which the wallet signs with the active key), a non-empty or missing `json_metadata`, any extension, any missing or extra key, metadata that is not a JSON object with a `profile` object, metadata over the cap |

     At most 5 operations per transaction, all for the same account.

     Why reblogs are signed here, and why under `follow` (2026-12-27): a reblog is posting-level, moves no
     funds and is undoable, like a follow; the owner's rule puts every posting action of a granted user on the
     server. Hive front-ends write it under two ids: condenser and hive.blog under `follow`, some apps under
     `reblog` (HafSQL, 24 h to 2026-12-24: 835 and 595); hivemind indexes both into one table. We send
     `follow`, so the set of allow-listed ids (`like`, `follow`, `community`) does not grow, and the shape
     check for reblogs is a separate branch that the follow shape cannot reach (the first array element
     decides, and each branch demands its exact keys). Reading accepts both ids (`REBLOG_INDEXED_IDS`).

     The 16 KiB metadata cap: an update must keep every key it does not edit (other apps keep token lists,
     settings and protocol keys there), so the cap must sit above real data. In a sample of 914 accounts
     (HafSQL, 2026-12-23) the median was 355 B, the 99th percentile 1.8 KB and the largest 6.8 KB; 16 KiB is
     more than twice that and keeps the transaction far under the chain's 64 KiB.
- **Transaction:** reference block from the node's head, expiry head + 60 s, signed, broadcast with
  `condenser_api.broadcast_transaction`. A duplicate-transaction answer counts as success.
- **A post's cover** (2026-12-27): `postInputSchema` (the `post` and `editPost` registry input) has an optional
  `cover`, which must be one of the body's own images (`storableBodyImages`; any other URL makes the input
  invalid). `commentMetadata` then puts it first in `image` and keeps the rest in body order. Only the order of the
  already-allowed `image` list changes: the signer's allow-list and metadata shape are untouched (`allow-list.test.ts`
  builds posts with a cover and checks the gateway accepts them).
- **Checks before signing,** in order: valid input → a Google session whose account is linked **now** → signer
  ready → app account in the posting authority (cached 30 s) → the action's own limits → per-account (30 / min)
  and global (600 / min) limits. Then the builder builds the operations for the session's account.
- **Per-action limits** (`rate-limit.ts`), per account: votes 10 / min and 200 / day; comments (and edits,
  including edits of root posts) 6 / min and 100 / day; new root posts 1 / 5 min (the chain's own interval) and
  10 / day; deletions 10 / min; follows and joins together 20 / min and 300 / day; reblogs (and undos) 10 / min
  and 100 / day; reward claims 10 / hour
  and 50 / day; profile updates 10 / hour and 30 / day. Likes have only
  the shared limits (they batch). The wallet route's after-broadcast recording: likes 120 / min, the rest
  120 / min. **What a stolen session can do at most** through our signer in a day: 200 votes (each spends
  voting mana the owner regains in 5 days; it cannot move funds), 100 comments or edits (spam under the
  user's name; edits overwrite their own replies and posts), 10 root posts, 300 follows / joins, 100 reblogs
  (other people's posts pushed to the user's followers and blog under their name; each can be undone), and deletions of their own comments
  that have no replies and no votes. It cannot transfer, power down, change keys or authorities, or set
  beneficiaries or payout options. Claiming rewards only moves the account's own unclaimed rewards into its
  own balances. Profile updates (30) can rewrite the account's display name, about, location, website and
  pictures (and, as the size cap allows, other keys of its `posting_json_metadata`), never its keys,
  authorities or the older `json_metadata`. Revoking the authority on /settings, or the kill switch, stops it at once.
- **Audit** `signing_audit`: one row per attempt (account, action, validated input, outcome
  `started | broadcast | refused | failed`, reason, tx id, time). Written before signing, so nothing is signed
  unaudited. No IPs, tokens or signatures. Kept `SIGNING_AUDIT_RETENTION_DAYS` (90) days, then deleted by the
  full ingest pass's `retention` stream.
- **Errors** reach the user as one clear message each (`Posting.errors` in the messages, `usePostingError`):
  `rc-exhausted`, `authority-missing` (with a link to Settings), `server-signing-off`, `rate-limited`, `failed`,
  `unavailable`, and the chain's rules, recognised in its error text by `chainRuleOf` (`src/lib/hive-errors.ts`):
  `post-interval` (5 minutes between root posts), `too-soon` (3 s between votes or comments), `permlink-taken`
  (the address is used by another post or reply), `vote-unchanged`, `vote-changes-exhausted`, `payout-lockout`
  (last 12 hours), `cannot-delete` (replies or votes).
- Deleting one's own root post or snap (built 2026-12-23) is the same `deleteComment` action as a reply: no new
  allow-list rule (`delete_comment` is already exactly `author, permlink`, for the session's account). The
  dialog (`ContentDeleteMenu`) first asks the chain whether it still allows it (`checkDeletion` →
  `getContentDeletion`, `condenser_api.get_content`: replies, net rshares, payout; `deletionBlockOf` is the one
  rule) and offers Edit instead when it does not; a `cannot-delete` refusal shows the same explanation. The
  after-broadcast effect hides the author's own mirror row (`markOwnContentDeleted`; the refresh pass re-reads
  the flag from HafSQL for its 7.5-day window, longer than the chain allows a delete, so a false report from a
  wallet route can only hide the reporter's own post until then), expires its page and every posts feed now
  (`invalidatePost(…, "now")`) or the snap timelines (`invalidateSnap`), and makes the proxy forget it existed.

### Image uploads (`src/domain/media`, owner decision 2026-12-23)

"Image upload should be signed by hivebrapp, can't ask user to sign a transaction for each image upload."
Any logged-in user (wallet or Google) can upload pictures from the composer; the server signs each one with
the app account's posting key and stores it on the Hive image hoster **under the app account's name**.

- **Why the app account's name, not the user's:** the hoster (openhive-network/imagehoster, `src/upload.ts`)
  accepts a signature only from a key listed directly in the named account's posting or active
  `key_auths` with enough weight; `account_auths` (our posting authority grant) do not count. So the
  app cannot upload "as" the user, even for users who granted it authority.
- **The hoster's protocol and limits** (read 2026-12-23, master): `POST /<account>/<signature>`,
  multipart, the first file part whatever its field name; the signature is a 65-byte recoverable
  signature (130 hex) over `sha256("ImageSigningChallenge" + file bytes)`. Default config: at most
  **15,000,000 bytes**; reputation at least **10** on the legacy log10 scale (a brand-new account scores
  25, so `hivebrapp` qualifies; only strongly negative reputation is refused, `deplorable`); per
  account **300 uploads a week**, enforced only when the hoster runs Redis (and skipped if Redis
  fails); a hard-coded account blacklist. No type check at upload. Answers `{ url }` or
  `{ error: { name } }` (`payload_too_large` 413, `qouta_exceeded` 429 (sic), `invalid_signature` 400,
  `deplorable` 403, `blacklisted` 451). What images.hive.blog itself configures is not public: the
  limits there may differ.
- **Key handling:** only the signer gateway signs, through a separate, narrow function,
  `signer.signImageUpload(bytes)`, backed by `SigningKey.signImageUpload` in `src/server/hive-crypto`,
  which hashes the bytes with the challenge prefix itself. It can sign nothing else: not a transaction,
  not a chosen digest (bytes that happen to be a digest are hashed again). It needs the kill switch on
  **and its own switch `IMAGE_UPLOAD_ENABLED`** (default off), so uploads can be turned off alone. The
  media DAL reaches it through `signImageForUpload` in `src/domain/signing/image-signing.data.ts` (the
  signer boundary is unchanged). The signature goes into the hoster request and nowhere else; the key,
  the signature and the image are never logged.
- **Checks, in order** (`receiveImageUpload`, the route `POST /api/media/upload`): a declared body over
  the cap is refused unread → same origin and a session (`authorizeAction`; the account comes from
  the session) → per account **10 per 10 minutes and 50 a day**, then for everyone **20 a minute and
  300 a day** (the hoster's quota is the app account's, shared by all users) → the file's own bytes
  must be JPEG, PNG, GIF or WebP (magic bytes; the browser's MIME type is ignored; SVG and everything
  else refused) → at most **10 MB** (`MAX_UPLOAD_BYTES`, under the hoster's 15 MB).
- **Privacy:** JPEG, PNG and WebP are re-encoded with sharp without their metadata (EXIF, GPS position,
  camera, XMP; the colour profile is kept, JPEG is turned upright first); GIF passes as it is. The file
  name sent to the hoster is generic (`image.jpg`), never the user's.
- **Audit** `image_upload_audit`: one row per attempt (account, time, size, type, resulting URL,
  outcome `started | uploaded | refused | failed`, reason), written before signing, so an abusive image
  stored under the app account's name can be traced to the user who sent it. No IPs, signatures or file
  names. Kept `IMAGE_UPLOAD_AUDIT_RETENTION_DAYS` (90) days, then deleted by the retention stream.
- **Errors** reach the user in the composer in plain words: too large, wrong type, rate-limited (ours
  or the hoster's quota), upload off, could not upload. A refusal of the app account by the hoster
  (signature, reputation, blacklist) is logged by its name and shown as "could not upload".

### Video uploads (`src/domain/media/video-upload*`, `src/server/threespeak`, owner decisions 2026-12-24)

Writers upload videos to **3Speak** from the one composer: a **Short** (portrait, at most 120 s) from the snap
composer, posted as a snap in our container with the optional community tag; a **long video** from Create
post, posted as a root post with title, tags, community and cover. Any logged-in user can upload (wallet,
Google, custodial). Everything is behind the kill switch **`VIDEO_UPLOAD_ENABLED`** (default off) and the API
key **`THREESPEAK_API_KEY`** (server only). Built 2026-12-24 on `feature/video-upload`; not yet used against
3Speak for real.

**The token flow.** The key never reaches the browser.

1. The composer calls `requestVideoUpload(mode)` (Server Action, `authorizeAction`). `issueVideoUpload`
   checks the switch and the key, the limits (per account **6 an hour, 20 a day**; for everyone **10 a
   minute, 300 a day**), picks an upload host by health (`THREESPEAK_UPLOAD_HOSTS` in order, skipping one
   that does not answer in 3 s, is not accepting uploads or has under 3 % free disk), and mints a
   single-use token with `POST /uploads/token`: `owner` = **the session's account** (3Speak trusts the
   owner our key names, so it never comes from input), `frontend_app` = `THREESPEAK_APP` ("hivebr", one
   value in `src/config/threespeak.ts`), `short` by mode, `allowed_origins` = our own origin, the size cap
   by mode (`VIDEO_UPLOAD_LIMITS`: Short 500 MiB, long 1 GiB) and a 30-minute ttl. 3Speak's answer must
   name the canonical embed URL for that owner. A `video_upload` row records it (`token-issued`).
2. The browser sends the bytes **straight to 3Speak** (`uploadVideoInChunks`, `src/components/content/
   video-upload-client.ts`), then calls `confirmVideoUpload(asset)`: our server checks 3Speak's public
   `GET /video/{asset}` (the asset exists and is this account's; when 3Speak cannot be asked, our token
   record is trusted) and sets `uploaded`. From then on the post can be sent (3Speak encodes meanwhile;
   its player shows its own placeholder until the video is ready).
3. The post or snap is signed (either route). Its after-broadcast effect sets `published-on-hive` with the
   Hive permlink. The ingest timer's light stream **`video-bridge`** then reads the post from Hive (bridge
   API), checks that it carries this asset's block for this account, calls **`POST /video/{asset}/hive`**
   (mandatory: it binds the asset to the post) and then `/thumbnail` (non-fatal), and sets `linked`.

**Transport: 3Speak's chunked upload, by hand, as the one path** (no `tus-js-client`). Every request is a
plain multipart POST with no custom header, so there is no CORS preflight and nothing a carrier or WebView
can drop (some drop PATCH, which TUS needs; the guide's answer is to fall back to this path anyway). Chunks
are addressed by index and re-sending one is an idempotent success; `/status` says which landed. Chunk size
is fixed per session by 3Speak's own table (512 KB on a weak or unknown link, else 1, 2 or 4 MB by file
size), one chunk at a time, pinned to the host that issued the token. Progress counts only bytes 3Speak
acknowledged. Each chunk has a **45 s byte watchdog** (a slow chunk that is still moving is never killed)
and a **280 s** hard timeout under nginx's 300 s. Failures (no answer, stall, 408, 429, 5xx) are retried
after 1, 2, 5, 10, 20, 30, 60, 60 s, asking `/status` first; while the browser is offline it waits without
spending attempts. A 404 (session gone) or 401/403 (token spent) needs a new token: "Try again" asks for one.
Cancel aborts at once and records the row as `failed` ("cancelled").

**Checks in the browser, before any token** (`precheckVideoFile`, `checkVideoFacts`): the container from the
file's first bytes (MP4/MOV, Matroska/WebM, AVI, ASF, FLV, MPEG-TS; the MIME type is not trusted), the size
cap, and for a Short at most 120 s and not landscape. A file whose metadata the browser cannot read (HEVC on
many desktops, some MOV) passes: 3Speak decides. A poster frame is drawn on a canvas and uploaded through
**our image upload** as the thumbnail; the writer can pick another picture. Nothing about the file leaves the
device before the upload; 3Speak gets the generic name `video.<ext>`.

**What is written on chain** (`src/domain/media/video-upload.ts`, used by both post and snap builders):
the body leads with `https://play.3speak.tv/embed?v=<owner>/<asset>` on its own line, then the writer's text
(an empty caption is allowed). `json_metadata` is the one `commentMetadata` plus a `video` block
(`platform`, `url`, `reusable: false`, `thumbnail`, `info { platform, author, permlink, title, duration,
sourceMap }`), the thumbnail first in `image` (the default cover). The asset permlink is 3Speak's, not the
post's. Our own `app` stays (`SITE.hiveApp`), as other front-ends that post 3Speak videos keep theirs; no
"watch on 3speak.tv" trailer.

**The signer rule (one of the two `comment_options` forms the signer signs; the other is a cross-post's
declined payout, "Cross-posts" below).** `isSignableBatch(operations, context)`
in `src/server/signer/signer.ts` accepts `comment_options` only when ALL of these hold:

- the transaction is exactly two operations: an allowed `comment`, then its `comment_options`;
- both name the same author and permlink;
- the options are exactly `max_accepted_payout` "1000000.000 HBD", `percent_hbd` 10000, `allow_votes`
  true, `allow_curation_rewards` true, and one extension `[0, { beneficiaries }]` listing exactly
  `encoder.pay` 100 then `threespeakfund` 1000 (`THREESPEAK_BENEFICIARIES`, sorted by account), no other key;
- the comment's metadata carries a 3Speak `video` block of the exact shape above for **that author's own**
  asset, and its body starts with that block's player URL;
- the asset is in `context.issuedVideoAssets`, which only `signForUser` fills, and only for the registry
  actions `snap` (Short) and `post` (long, `mode: "create"`), from our own record: a `video_upload` row
  for this account, this kind, state `uploaded`, with the switch on (`isPublishableVideo`). Any other case
  is refused before building (`invalid-input`).

Everything else with `comment_options` is refused, including an edit (`editPost` passes no context and its
builder never builds options: the chain fixes beneficiaries once set), another account's asset, other
accounts or weights, an extra or missing beneficiary, other payout fields, the options without their
comment or for another permlink. There is no exemption for anyone. Wallet users sign the same two
operations in their wallet (the same pure builders). Editing a video post keeps its block
(`getEditablePost` reads it back with `ownVideoOf`) and never re-sends the options.

**States** (`video_upload.state`): `token-issued` → `uploaded` → `published-on-hive` → `linked`; `failed`
from any state before `linked` (`cancelled`; `abandoned`: a token unused for 24 h or an upload unpublished
for 7 days; `post-mismatch`: the post on chain does not carry this asset; `bridge-gave-up`). The bridge
retries a due row (10 per run) when the post is not readable yet or 3Speak fails, after 30 s doubling to at
most 6 h, 24 attempts (about four days). It needs the key but not the switch, so pending bridges finish
after uploads are turned off.

**Threat notes.**

- *The key* authenticates our app; whoever holds it can mint tokens for any owner. It is read only by
  `src/server/threespeak` (`boundaries/threespeak-key`), never logged or returned; the gateway's errors
  carry kinds and status codes only. Tokens go to the browser that asked for them and nowhere else.
- *Owner spoofing:* the owner is always the session's account. A forged `asset` in a post input is refused
  unless our record issued it to this account and it is uploaded and unpublished (one asset, one post).
- *Reward redirection:* the beneficiaries are fixed by the allow-list; nothing in the input can change them.
- *Wallet route:* the browser's word that a post was sent only queues the bridge call; the job checks the
  post on chain (author, permlink, the asset in its block) before calling 3Speak.
- *Abuse of 3Speak's capacity:* our token limits, the size caps, and 3Speak's own limits. Uploads are
  listed under our `frontend_app`, which 3Speak may show on 3speak.tv.
- *Retry after an unclear failure:* a new post keeps its permlink; if the first attempt landed, the retry
  sends the options again and the chain refuses it (beneficiaries already set). The post exists; the
  writer sees an error. Open item.
- *RC:* `comment_options` with two beneficiaries adds roughly 100 bytes to the transaction and a little
  state to the comment object, small next to the comment itself. Not measured: compare the account's
  RC mana (`rc_api.find_rc_accounts`) before and after the first real upload.

**Deploy checklist (owner).**

1. Apply the migration `20261230090000_video_upload` (`pnpm db:migrate`; additive: one new table).
2. Put `THREESPEAK_API_KEY` in the server environment (never in the repo). Leave `VIDEO_UPLOAD_ENABLED`
   off and deploy: the bridge stream runs (nothing to do) and the Video tool stays hidden.
3. Set `VIDEO_UPLOAD_ENABLED=true` and restart. The Video tool appears in the snap composer and Create post.
4. First real upload: a short portrait clip from the snap composer, by an account you control. Watch:
   - `video_upload`: one row `token-issued` → `uploaded` (after the bytes) → `published-on-hive` (after the
     snap) → `linked` (within a minute or so, on the light timer);
   - on chain (any block explorer, the snap's transaction): `comment` then `comment_options` with
     `encoder.pay` 100 then `threespeakfund` 1000, max payout 1000000.000 HBD, percent_hbd 10000;
   - the snap's `json_metadata.video` block and the body's first line, the player on our site;
   - at 3Speak, `GET https://embed2.3speak.tv/video/<asset>` (or the host in the row): `hive_permlink`
     set to the snap's permlink, and `status` moving to `published` once encoded.
5. Then a long video from Create post, the same checks. To stop new uploads, turn the switch off; to stop
   everything including the bridge, remove the key.

### The one switch

A session carries `signing` (`wallet` | `server`) and `signingState` (`server`, `wallet-login`, `no-authority`,
`switched-off`, `unknown`), decided per request by `decideSigning`: **server only when the session is
Google-linked AND the app account is in the posting authority AND the kill switch is off AND the key is
configured.** Everything else signs in the wallet, and Settings says why in plain words. When the chain could not
be asked (`unknown`), a Google-linked session still goes to the server, which checks the authority again before
signing (2026-12-22: a user who granted authority must never get a wallet prompt).

Components never choose: `submitPosting(session, { operations, viaServer })` in `src/chain` does. For a server
session it calls the action's Server Action, which rebuilds the operations itself from the same validated input
(the browser's operations are never sent). If the server refuses with `authority-missing` or
`server-signing-off` and the wallet is connected to the account, the wallet signs instead; otherwise the error
is shown.

Every action goes through ONE browser function, `submitPostingAction(session, action, input)`
(`src/domain/signing/posting.chain.ts`), and two generic Server Actions (`posting.actions.ts`): `signPosting`
(the server route) and `recordPosting` (after the wallet broadcast). Both run the same effects
(`after-broadcast.data.ts`): pending state for the viewer (`pending_action`, `like` pending rows), cache
invalidation of comment trees, and interest signals (never for votes).

### Cross-posts (`src/domain/cross-post`, `src/config/cross-post.ts`, 2026-12-25)

Sharing a root post into another community, the `crossPost` posting action. The convention is what every
Hive front-end writes (HafSQL, root posts 2026-10-05 to 2026-12-25: 389 cross-posts, Ecency and PeakD all
but one; Ecency's source `src/common/components/cross-post/index.tsx`; Hive.blog's condenser recognises
the body's lead line, `src/app/utils/CrossPosts.js`): a NEW root post by the cross-poster in the target
community, permlink = original permlink + "-" + community, title = the original's, body = "This is a cross
post of [@author/permlink](/@author/permlink) by @account." plus "<br><br>" and an optional message,
`json_metadata` exactly `{ app, tags: ["cross-post"], original_author, original_permlink }`, and
`comment_options` declining the payout (171 of 171 samples).

**The signer rule (`crossPostAuthor` in `src/server/signer/signer.ts`).** A transaction carrying a
cross-post's `comment_options` is signable only when ALL of these hold:

- `context.crossPost` is present; only `signForUser` fills it, only for the `crossPost` action, and only
  after `checkCrossPostFor` (`cross-post.data.ts`) confirmed, right then: the original is a live root post
  (not a reply, not a snap), visible under our public rules (not muted, grey, hidden or NSFW), not itself a
  cross-post; the target community exists (hivemind), the account is not muted there, and, for journal and
  council communities, is a member; the target is not the original's community; the derived permlink is not
  on chain (`chainContentPresence`: so the comment is NEW, never an edit; a deleted one may be written again);
  and the title is the original's. Any failure refuses before building (`invalid-input`);
- exactly two operations: a `comment`, then its `comment_options`, both for the same author and permlink;
- the comment has exactly the 7 keys; `parent_author` `""`; `parent_permlink` = the checked community
  (`hive-` + 1–10 digits) and not the original's community; `permlink` = `crossPostPermlink(original,
  community)`; `title` = the checked original's title (non-blank, ≤ 255 B); `body` exactly
  `crossPostLead(original, author)`, or that lead, "<br><br>" and a message with no surrounding space,
  not blank, ≤ 2,000 B; `json_metadata` ≤ 8 KB with exactly `app` (1–100 chars), `tags: ["cross-post"]`,
  `original_author` and `original_permlink` = the checked original;
- the options are exactly `max_accepted_payout` "0.000 HBD", `percent_hbd` 10000, `allow_votes` true,
  `allow_curation_rewards` false, `extensions` `[]` (`CROSS_POST_PAYOUT`): no beneficiaries and no amount
  from the input.

Nothing else changed: the 3Speak rule, root posts (`isRootPostMetadata` still refuses cross-post metadata in
any other batch), replies and edits are as before. The batch's account comes from one function,
`signableBatchAccount`, which `signAndBroadcast` compares with the session's account. Limits:
`postFiveMinutes` (the chain's one root post per 5 minutes, shared with new posts), `crossPostHour` 4,
`crossPostDay` 10; the dialog's check `crossPostCheck` 30/min.

**Both routes.** The dialog asks `checkCrossPost` (a Server Action over the same `checkCrossPostFor`) before
sending, so wallet users meet the same rules; the server route checks again before signing. Wallet users sign
the same two operations in their wallet (`crossPostOperations`, the one builder). The after-broadcast effect
only forgets the proxy's "missing" answer for the new address; the community feed gets it from the light
ingest pass.

### Also show on my blog (`showOnBlog` in `src/domain/post/post-operation.ts`, 2026-12-25)

Create post has the community (optional: "No community" is a post on the author's blog) and, apart from it,
the checkbox "Also show on my blog" (checked by default, kept in the draft; on and disabled with no
community). Why: hivemind's blog (`bridge.get_account_posts` sort `blog`, `get_account_blog_page` in
hivemind's SQL, read 2026-12-25) is `hive_feed_cache` minus the community posts the account did not reblog,
so a community post reaches its author's blog only through the author's own reblog; a post outside
communities always is. Measured on HafSQL (3 hours to 2026-12-26 02:30 UTC): 35 own reblogs of community
posts, every one stored by hivemind (`hive_reblogs`) with one feed row; PeakD writes it as a separate
transaction (same or a later block, custom_json id `reblog`), Ecency also in ONE transaction:
`comment`, `comment_options`, then `custom_json` id `follow` `["reblog", {account, author, permlink}]`
(@deeanndmathews, block 112,847,758, transaction 0, operations 0–2), which hivemind indexed like any other.
We write that one-transaction form, with our usual id `follow`: atomic (no "post landed, reblog failed"
case to handle) and one wallet approval.

**The operations.** `postOperations` (the one builder, both routes): the `comment`, the 3Speak split when
the new post carries an upload, then, only for a NEW post with a community and `showOnBlog: true`
(`addsToOwnBlog`), `reblogOperation(author, { author, permlink, reblog: true })`, the one reblog builder.
`postInputSchema` refuses `showOnBlog: true` on an edit or a post with no community.

**The signer rule (`withoutOwnReblog` in `src/server/signer/signer.ts`).** A reblog of one's own post is
still refused everywhere (`isReblogBody`) except as the LAST operation of a transaction that publishes a new
community post, when ALL of these hold:

- `context.newRootPost` is true; only `signForUser` sets it, only for the registry's `post` action (its
  `newRootPost` flag; `editPost`, `crossPost` and every other action never have it);
- two or three operations: a `comment`, optionally a `comment_options`, then one `custom_json`;
- the comment has `parent_author` `""` and a community category (`hive-` + 1–10 digits);
- the custom_json has exactly the 4 keys, id `follow`, `required_auths` `[]`, `required_posting_auths`
  exactly `[the comment's author]`, and its json exactly `["reblog", {account, author, permlink}]` with
  `account` = `author` = the comment's author and `permlink` = the comment's permlink: no `delete`, no other key.

Then the reblog is set aside and the rest is checked by the unchanged rules: the comment's own shape, any
`comment_options` only as a 3Speak publication (its own asset check), one account for the whole batch. A
cross-post is matched before (`crossPostAuthor`, exactly two operations), so it can never carry it. Tests:
every refusal in `signer.test.ts`, the registry agreement in `allow-list.test.ts`.

**After publishing.** The pending view's check (`syncPublishedPost`) mirrors the post and, for a new
community post, indexes the author's own reblog from HafSQL at once (`indexOwnReblog`: the author's newest
custom_json operations by the account-operations index, through the ingest's own parser), so the Blog view
has it with the Posts view; the light pass would otherwise add it within 30 s. A published post's blog
presence is changed with a normal reblog or undo on another front-end: the Reblog control stays off one's own
posts here, and the signer does not sign a lone reblog of one's own post (an "On my blog" toggle on one's own
community posts is an open owner decision).

**Adding an action** is: an input schema and builder in the entity's pure module; one registry entry with its
limits; its exact shape in the gateway allow-list; an effects entry if the user should see it before the chain;
the UI calls `submitPostingAction`. Errors, audit, limits and both routes come with it.

### Wallet money actions (2026-12-22)

Transfers, power up, power down (start, change, stop), delegations (set, change, remove) and savings
(deposit, withdraw, cancel) need the **active** key. They are built only by the pure builders in
`src/domain/wallet/wallet-operation.ts` and sent only with `broadcastWithActiveKey(account, operations)`
from the one wallet dialog (`WalletActionsProvider`, `src/components/wallet`). They are not in
`SIGNING_BUILDERS` nor in the signer's allow-list, and no server code builds or signs them; no key of any
user reaches our server.

Before every money action, and again just before the wallet is asked, `ensureWalletFor(account)` checks that
the wallet in this browser is connected to **the session's own account**: a wallet connected to another
account is refused (`wrong-account`, the gateway logs it out again). A Google-only session (no wallet
connected) sees its balances and history, and every money action explains that money moves only through
its own wallet such as Hive Keychain, and offers the wallets to connect; on a phone without Keychain it points
to HiveAuth. Each action has a mandatory review that restates from, to, amount and asset, the memo and what
cannot be undone, read from the exact operation that will be signed (`reviewOf` in `wallet-review.ts`).

**Claiming rewards** is the one exception, because `claim_reward_balance` needs only the posting authority and
moves nothing out of the account: it is the registry action `claimRewards` (input: the three exact asset
texts of the wallet DTO's `rewards.claim`), signed by the server for a Google session that granted the app
account authority, else by the wallet; its after-broadcast effect expires the account's wallet cache.

### Governance votes (2026-12-28)

Witness votes (`account_witness_vote`), the witness proxy (`account_witness_proxy`) and proposal votes
(`update_proposal_votes`) need the **active** key, as money does. They are built only by the pure builders in
`src/domain/governance/governance-operation.ts` (`witnessVoteOperation`, `witnessProxyOperation`,
`proposalVoteOperation`: one proposal id per operation, empty `extensions`) and sent only from the one wallet
dialog: `useWalletActions().open({ kind: "witness-vote" | "witness-proxy" | "witness-proxy-clear" |
"proposal-vote", … }, null, { onDone })`. They are not in `SIGNING_BUILDERS` nor in the signer's allow-list
(signer.test.ts asserts all six shapes are refused).

The dialog's flow is the money flow with no balances (`needsBalances: false`): `ensureWalletFor(session account)`
→ the proxy form (only for "Set a proxy": the wallet's recipient check, then the chain's account check) → the
review read from the exact operation (`governanceReviewOf`, `governance-review.ts`: account, witness / proxy /
"#id title", what it does, "needs your active key") → `broadcastWithActiveKey` → the transaction id. A Google
session without a wallet sees the same "This needs your Hive wallet" view with a governance sentence; a custodial
account sees "Claim your keys first". After a send, `onDone` updates the page at once (optimistic, the pure
`withWitnessVote` / `withProxy` / `withProposalVote`) and the Server Action `refreshGovernance(list)` (session
account, rate-limited `governanceRefresh` 20 / min) expires the viewer's tag and the changed public list after
3.5 s and 10 s, then the page refreshes.

Chain rules the UI applies (`witnessVoteBlock`): at most 30 witness approvals (removing one is always allowed);
no witness vote while a proxy is set (the chain refuses it); setting a proxy clears the account's own witness
votes (hived's proxy evaluator), which the review says. Proposal votes are not blocked by a proxy (to confirm
live: see the owner's test list in the report).

### Profile updates (2026-12-23)

Editing one's own profile (`/settings/profile`, "Edit profile" on one's own profile) is the registry action
`updateProfile`: `account_update2` changing only `posting_json_metadata`, which hived accepts with the
posting authority, so the server signs it for a Google session that granted the app account authority (no
wallet prompt) and the wallet signs it with the posting key otherwise. The rules are in
`src/domain/user/profile-edit.ts`:

- **Merge, never overwrite.** Right before sending, the browser asks `readEditableProfile` (a Server Action,
  session account only, rate-limited 30 / min) for the account's current `posting_json_metadata`, fresh from a
  Hive API node, uncached. The action's input is the edited fields plus that text (`base`). The ONE builder
  parses `base`, keeps every key, inside `profile` and beside it, sets the edited fields (an emptied field is
  removed), sets `profile.version` 2, and refuses a result over 16 KiB. Both routes build from the same input,
  so the bytes are identical.
- **Metadata that is not a JSON object is never replaced silently.** The builder refuses it unless the input
  says `reset: true`, which the form sends only after the user confirmed a dialog saying what is lost.
- **`base` comes from the browser.** A forged `base` can only change the user's own metadata, which the
  user could write with their own wallet anyway; the signer still checks the exact shape and the cap.
- **Field rules:** display name ≤ 40 characters, location ≤ 60 (one line each), about ≤ 300, website ≤ 200 and
  an http(s) link (a bare host gets https, as the header reads it), images http(s) links ≤ 1,000 characters with
  a real host; no control characters. The limits are the ones the profile header reads with (`user.ts`).
  Images are uploaded through the app's one image upload.
- **After sending,** the effect expires the account's cached profile (`userTag`, and the people search), and
  the form asks `checkProfileUpdated(digest)` every 2.5 s, up to 8 times, until hivemind has metadata whose
  SHA-256 equals the written text (byte-identical to the chain's, checked 2026-12-23); then the cache is
  expired again and the profile opens.

### Privacy

The Google email and the link are personal data: stored only in our database, shown only to their owner (Settings
and the guided steps), never on a profile, in an API or a log. Google tokens are not stored at all. The audit
table holds account names and the actions' public inputs, which are on chain anyway.

## 10. Account creation for Google users (stage 1, branch `feature/account-creation`, 2026-12-23)

> **Status: BUILT, switched OFF** (`ACCOUNT_CREATION_ENABLED` defaults to false; nothing is created, no key is
> read, the job stream skips). Stage 2 (claiming keys) is designed below, not built. RC delegation to new accounts
> is a proposal that needs the owner's review (below, "Resource Credits").

### What the owner decided (2026-12-23)

- **Who:** one account per Google account, **Gmail only**, once ever. The `+` and dot tricks give no second
  account (the mailbox is the unit, by the one `normaliseEmail`, `src/domain/account-link/email.ts`).
- **How:** `@hivebrapp` creates it with `create_claimed_account`, spending a claimed account token (about one a day).
  Its **active** key goes on the server for this, and for nothing else.
- **Custody, posting authority only:** the new account's posting authority also lists `@hivebrapp`, so the existing
  posting signer handles every social action exactly as for a linked account that granted it. **No stored user key
  is ever used for signing.** No money actions until the keys are claimed: the wallet dialog says "Claim your keys
  first".
- **Stage 2 (claim):** the browser makes new keys; the server uses the stored owner key once to install them, then
  deletes its copy (designed below, not built).
- **Backups:** decided later. What is lost without them is listed below.

### Hive facts this relies on (checked 2026-12-23)

Sources: hived `master` on the openhive-network/hive GitHub mirror (`libraries/protocol/include/hive/protocol/config.hpp`,
`authority.cpp`, `hive_operations.hpp/.cpp`, `libraries/chain/hive_evaluator_account.cpp`, `transaction_util.cpp`,
`owner_update_limit_mgr.cpp`, `account_object.hpp`, `doc/devs/operations/37_delegate_rc.md`) and read-only calls to
`api.hive.blog`.

- **Account names** (`is_valid_account_name`): 3–16 characters; dot-separated segments of at least 3; each segment
  starts with a–z, ends with a–z or 0–9, and has a–z, 0–9 and `-` inside. **Consecutive hyphens are allowed by the
  chain** (our `isAccountName` used to refuse them; fixed to match, `hive-identifiers.ts`). Our creation policy
  refuses dots and `--` on top (below).
- **`create_claimed_account`** = `creator, new_account_name, owner, active, posting, memo_key, json_metadata,
  extensions`. `validate()` checks the names, the authorities (and their size, at most 40 members), JSON when
  non-empty, and that `extensions` is empty. It needs the creator's **active** authority. The evaluator asserts
  `pending_claimed_accounts > 0`, that every account named in the authorities exists, spends one token, and sets
  the **recovery account to the creator** (`&creator`).
- **Recovery account = `@hivebrapp`.** It can start an owner recovery for the account (after an owner change made by
  someone else, within 30 days, `HIVE_OWNER_AUTH_RECOVERY_PERIOD`). It is not a key on the account and cannot sign
  for it. At stage 2 the user can name another recovery account (a 30-day change, by hived's rule).
- **Owner key alone suffices to replace all keys** (`account_update` / `account_update2` with `owner` set need only
  the owner authority), at most twice an hour (`HIVE_OWNER_UPDATE_LIMIT`, previous and last owner update). An owner
  signature also satisfies an active requirement (role upgrade in `transaction_util.cpp`).
- **Serialisation:** a `create_claimed_account` built by our builder and signed by `hive-tx` 7.5.0 gives the same
  transaction id as hived's own serialisation (`condenser_api.get_transaction_hex`, read-only): verified.
- **`delegate_rc`** is a posting `custom_json`, id `rc`, `["delegate_rc", {from, delegatees, max_rc, extensions: []}]`,
  at most 100 delegatees, each at least a third of the account creation fee in VESTS, and **only from the
  delegator's own vesting shares** (not RC it received, not its creation adjustment).
- Ecency's accounts are made the same way (`create_claimed_account`, posting `account_auths` = `ecency.app`).

### The pieces

| Piece | Where | Notes |
|---|---|---|
| Eligibility, states, waits (pure) | `src/domain/account-creation/account-creation.ts` | `creationRefusal` (order: switched off, already created, already linked, not Gmail), `expectedWait`, the `CreationStatus` DTO |
| Name policy (pure) | `account-name-policy.ts` | chain rules + no dot + no `--` + reserved names + impersonation stems + look-alike folding |
| The operation (pure) | `account-creation-operation.ts` | the ONE builder of `create_claimed_account` |
| State machine (pure) | `creation-machine.ts` | `nextStep(facts)`: the one next step from stored facts and the chain |
| DAL | `account-creation.data.ts` | eligibility, requests, the queue processor (`processCreationQueue`, ingest stream `account-creation`), audit, custody status, health |
| Server Actions | `account-creation.actions.ts` | status, name check, request (needs a recent Google sign-in), cancel, confirm (session rotation) |
| Creator gateway | `src/server/account-creator` | the only reader of `HIVEBRAPP_ACTIVE_KEY` (`src/config/creator-key.ts`); its own allow-list; startup key check |
| Custody gateway | `src/server/custody` | seals the owner key (AES-256-GCM); the only decrypt is its private self-check; email fingerprints |
| Keys | `generateAccountKeys` in `src/server/hive-crypto` | four independent random keys |
| UI | `src/components/account-creation` | `CreateAccountPanel` (page `/settings/new-account`), `AccountKeysCard`; the offer in `GoogleSteps`; `CustodialKeysRequired` in the wallet dialog |

Lint boundaries (`eslint.config.mjs`): `boundaries/account-creator` (only `src/domain/account-creation/*.data.ts`
calls the creator), `boundaries/creator-key` (only the creator reads the active key module), `boundaries/custody`
(only the creator uses custody), `boundaries/custody-key` (only custody reads its secrets).

### Eligibility and uniqueness

- Gmail only (`gmail.com`, `googlemail.com`); the mailbox key is `normaliseEmail` (dots and `+tag` removed,
  `googlemail.com` → `gmail.com`).
- **Forever:** a request in `waiting`, `creating` or `created` holds its Google `sub`, its mailbox and its name.
  Postgres partial unique indexes on `account_creation_request (google_sub | email_key | account) WHERE state IN
  ('waiting','creating','created')` make this hold under races (P2002 is explained with the same rule). A failed or
  cancelled request frees all three, so the person may ask again.
- The mailbox is stored only as `email_key` = hex HMAC-SHA256(`ACCOUNT_CREATION_EMAIL_KEY`,
  `"hivebr.app/email/v1\n" + normalised`): no email text in these tables. **This key must never change** (the
  uniqueness of past requests depends on it).
- Not eligible: a Google account that already has a link, or whose mailbox is linked through another alias
  (`canStartLink`). While a request is queued, linking an existing account is refused (`creation-pending`, for the
  `sub` and for the mailbox), so the new account can always be linked when it is created.
- Rate limits (`rate-limit.ts`): requests 3/day per IP, 5/day per Google account, 50/day globally; name checks
  60/min; status 30/min. `ACCOUNT_CREATION_QUEUE_LIMIT` (default 1) caps the requests waiting at once.

### Names

`checkNewAccountName` (shared by the browser's live check and the server): the chain's rule, then **no dot** (a
dotted name looks like a sub-account of another), **no `--`**, then reserved. Reserved = an exact match with
`RESERVED_NAMES` (our accounts, Hive infrastructure and major front-ends, `null`, `temp`, …) or containing an
`IMPERSONATION_STEMS` entry (exchanges, wallets, `support`, `official`, `admin`, `recovery`, `airdrop`, …), each
checked on the plain form (`-` removed) and on a look-alike folding (`rn`→`m`, `vv`→`w`, `0`→`o`, `1`/`i`→`l`, `3`→`e`,
`4`→`a`, `5`→`s`, `7`→`t`, `8`→`b`, `9`→`g`). Availability: our holding requests, then `condenser_api.get_accounts`.
A name is reserved for its request while it waits.

### The operation and the allow-list

The builder makes, for `creator` = `@hivebrapp`:

```
["create_claimed_account", {
  creator: "hivebrapp", new_account_name,
  owner:   { weight_threshold: 1, account_auths: [], key_auths: [[OWNER_PUB, 1]] },
  active:  { weight_threshold: 1, account_auths: [], key_auths: [[ACTIVE_PUB, 1]] },
  posting: { weight_threshold: 1, account_auths: [["hivebrapp", 1]], key_auths: [[POSTING_PUB, 1]] },
  memo_key: MEMO_PUB, json_metadata: "", extensions: []
}]
```

**The allow-list** (`isCreatableOperation`, `src/server/account-creator/creator.ts`), checked by the gateway on
every call, whatever the caller, before anything is signed:

- one operation per transaction, named `create_claimed_account`; the body has **exactly** the 8 keys above (so no
  `fee`, no `delegation`, nothing extra);
- `creator` is exactly the app account; `new_account_name` a valid Hive name and not the creator;
- `owner` and `active`: `weight_threshold` exactly 1, `account_auths` exactly `[]`, `key_auths` exactly one pair
  `[valid public key, 1]`, exactly the three authority keys;
- `posting`: `weight_threshold` 1, `account_auths` exactly `[["hivebrapp", 1]]`, `key_auths` exactly one pair
  `[valid public key, 1]`;
- `memo_key` a valid public key (`STM` prefix, checksum and curve point checked, `isPublicKey`);
- the four keys pairwise different, and none of them the app account's own active key;
- `json_metadata` exactly `""`, `extensions` exactly `[]`.

Tests (`creator.test.ts`) feed it every other operation type the app knows and 28 variations of this one.

### The active key

- `HIVEBRAPP_ACTIVE_KEY`, read only by `src/config/creator-key.ts`, imported only by `src/server/account-creator`.
  Parsed into a key object that serialises as its public key. Never logged, nor any signature or generated key.
- **Startup check** (`checkKey`, before the first use and every 10 minutes): the key's public key must be in the
  app account's **active** `key_auths` with weight ≥ the threshold, and must **not** be any of its owner keys (an
  owner key is refused, permanently for the process: `owner-key`). Chain down → `unchecked`, nothing signed.
- Kill switch `ACCOUNT_CREATION_ENABLED`, checked before signing and again right before broadcasting.
- `/api/health` adds `accountCreation: { enabled, tokens }` only (the claimed token count when on).

### Keys and custody

- **Generation:** `PrivateKey.randomKey()` of `hive-tx` (noble-secp256k1 `keygen` over
  `crypto.getRandomValues`, the platform CSPRNG). Four independent keys, not `fromLogin` (a password-derived set
  would mean one secret yields every role, and a stored password; random keys let us keep the owner key only).
- **Only the owner private key is kept.** The active, posting and memo private keys are dropped at once (the owner
  key can replace them all, above). The public keys are stored to recognise the account on chain.
- **Sealing** (`src/server/custody`, Node `crypto`): AES-256-GCM, a fresh random 12-byte nonce per record, 16-byte
  tag, AAD = `"hivebr.app/custody/v1\n" + account + "\n" + keyVersion` (a record cannot be moved to another account
  or version). Keys from `CUSTODY_ENCRYPTION_KEYS` = `"1:<base64 32 bytes>,2:<…>"`; the highest version seals,
  every listed version opens (rotation: add a version, re-seal later, then drop the old one).
- **Decryption exists in one private function** of the custody module, used only by self-checks: right after
  sealing (open and compare the derived public key with the stored owner public key) and right before
  broadcasting (the stored record still opens to the right key). There is no export that returns a private key.

**Storage format** (`custody_key`, one row per request, never deleted in stage 1):

| Column | Type | Meaning |
|---|---|---|
| `request_id` | bigint PK, FK → `account_creation_request` (restrict) | |
| `account` | text | the new account |
| `owner_public_key`, `active_public_key`, `posting_public_key`, `memo_public_key` | text | the keys put on chain |
| `key_version` | int, null | which `CUSTODY_ENCRYPTION_KEYS` version sealed it |
| `nonce` | bytea(12), null | |
| `ciphertext` | bytea, null | the owner WIF, encrypted |
| `auth_tag` | bytea(16), null | |
| `created_at` | timestamptz | |
| `claimed_at` | timestamptz, null | stage 2: set when the user claimed; the four sealed columns then become null |

CHECKs: the four sealed columns are all set or all null, with the nonce 12 and tag 16 bytes;
`(claimed_at IS NULL) = (ciphertext IS NOT NULL)`.

### Processing and crash safety

The ingest stream `account-creation` (light, also during the HafSQL fallback) calls `processCreationQueue`: skip
unless the switch is on, the database configured, custody ready and the creator `ready`. It takes the oldest
`creating` request, else the oldest `waiting` one, under a 3-minute lease (`lease_until`, compare-and-set), and
advances it one step at a time (`nextStep`, at most 12 steps a run); then it links up to 5 created-but-unlinked
requests. Every state change is a compare-and-set with an audit row in the same transaction.

Order: **start** (waiting → creating, only with a token on hand) → **generate keys**, seal, self-check, insert
`custody_key` (committed) → **record the broadcast** (`broadcasts + 1`, `last_broadcast_at`) → **broadcast** →
**confirm on chain** (the account exists with OUR stored public keys) → **created** → **link** (the Google account
↔ the new account, `linkAccount`, then `linked_at`).

| Crash point | Stored state after restart | Chain | What the next run does |
|---|---|---|---|
| After start, before keys | creating, no keys, 0 broadcasts | absent | generate keys (once) |
| Keys generated, not committed | creating, no keys | absent | generate keys again (nothing was sent, nothing lost) |
| Keys committed, broadcast not recorded | creating, keys, 0 broadcasts | absent | record and broadcast |
| Broadcast recorded, not sent | creating, keys, n broadcasts | absent | after 90 s: broadcast again, same keys (max 5) |
| Sent, answer lost | creating, keys, n broadcasts | ours / absent | ours → created; absent after 90 s → same transaction content again; a duplicate is refused by the chain |
| Confirmed, not marked created | creating, keys | ours | finish → created |
| Created, not linked | created, `linked_at` null | ours | link (also done when the person next asks for their status) |
| Name taken by someone else meanwhile | creating / waiting | other | failed `name-taken`, the person picks another name |
| 5 broadcasts, still absent | creating | absent | failed `broadcast-failed` |
| Keys missing after a broadcast (should not happen) | creating, no keys, n > 0 | absent | **wait** (`inconsistent`, logged); never new keys |

The two guarantees: **no request spends two tokens** (one name per request; every broadcast uses the same keys,
so a repeat can only land if the earlier one did not) and **no account exists on chain with its keys lost** (keys
are committed and self-checked before anything is sent; never regenerated after a broadcast was recorded; never
deleted in stage 1). `creation-machine.test.ts` simulates a crash at each point above.

### Audit

`account_creation_audit`: one row per state change and step (`requested`, `started`, `keys-sealed`, `broadcast`,
`broadcast-error` with a key-free reason and the transaction id, `self-check-failed`, `confirmed`, `failed`, `linked`,
`link-refused`, `cancelled`), with the request id, the account name, from/to state and time. **Never** keys, email
text or IPs.

### Session and UI

- A Google session for an account with an unclaimed `custody_key` carries `custodial: true` (`Session`). Signing is
  decided as for any linked account (`decideSigning`): server signing when the app account is in the posting
  authority, which it is from creation.
- After the account is created the panel calls `confirmCreatedAccount` (the session token is rotated: a privilege
  change) and reads the viewer again.
- Settings: the "Account keys" card ("Held by HiveBR", a disabled "Claim my keys", coming soon). **Unlink is refused**
  for a custodial account (nobody could log in to it without keys), and the authority panel is hidden (revoking
  would end social actions; the wallet could not sign it anyway).
- The wallet dialog shows `CustodialKeysRequired` instead of connecting a wallet.
- Strings: `AccountCreation.*`, `AccountKeys.*` in en, pt-BR and es.

### Resource Credits (measured on chain, needs the owner's review)

- A fresh claimed account has no HP; its RC is the creation adjustment, **≈ 4.79 × 10⁹ RC** (seen on accounts
  created the same day by another front-end; `rc_api.find_rc_accounts`).
- Average costs (`rc_api.get_rc_stats`, block 112,752,000): vote 1.0 × 10⁸, comment 1.19 × 10⁹, custom_json
  1.68 × 10⁸, account_update2 3.1 × 10⁸, delete_comment 8.2 × 10⁷, claim_reward_balance 9.6 × 10⁷.
- RC regenerates fully in 5 days, so ≈ 0.96 × 10⁹ a day: about **0.8 comments, or 9–10 votes, or 5–6 likes a day**.
  A full bar is about 4 comments or 48 votes. That is not enough for normal use.
- **`@hivebrapp` cannot delegate RC today**: delegations come only from the delegator's own vesting shares, and it
  has none (it has received RC, and its own creation adjustment, neither of which can be passed on).
- **Proposal (not built):** power up HP into `@hivebrapp` and delegate RC to each new account with `delegate_rc`.
  About 10 × 10⁹ RC per account needs ≈ 6.3 HP in `@hivebrapp` at the current ratio (≈ 1,598 VESTS per HIVE); the
  minimum single delegation is a third of the creation fee in VESTS (≈ 1.6 × 10⁹). `delegate_rc` is a posting
  `custom_json` (id `rc`) signed by `@hivebrapp` for itself, so it would need **a new entry in the posting signer's
  allow-list** (exactly `["delegate_rc", {from: "hivebrapp", delegatees: [one account we created], max_rc: ≤ a
  fixed cap, extensions: []}]`). Per the owner's rule that allow-list is not widened without review: stopped here.

### What is lost without backups (decide before opening it widely)

The only copy of each owner key is the sealed row in our database, and the only way to open it is
`CUSTODY_ENCRYPTION_KEYS`.

- **Database lost** (or the `custody_key` rows): the users keep their accounts and every social action keeps working
  (the app account is in their posting authority), but **nobody can ever claim the keys**: money on those accounts
  is stuck until an owner recovery, which only the recovery account (`@hivebrapp`) can start, and only after an
  owner change by someone else, so in practice **never**. Memos sent to them can never be read.
- **Encryption secret lost:** the same as the database lost.
- **Both leaked together:** every unclaimed account's owner key is exposed: an attacker can take the accounts.
  `@hivebrapp` as recovery account can recover them within 30 days of the owner change, with the user's help.
- **Database leaked alone:** ciphertexts and public keys only; no email text (HMAC), no IPs.
- **Active key leaked:** the attacker can create accounts from our tokens (and spend `@hivebrapp`'s liquid funds,
  which should therefore be kept near zero). Rotate it with the owner key.

### Threat model (stage 1)

| Threat | Mitigation |
|---|---|
| Farming accounts | Gmail only, one per mailbox (alias-proof) and per Google account forever, recent Google sign-in, rate limits per IP / Google / global, queue limit, about one token a day |
| Impersonation names | no dots, reserved names, impersonation stems, look-alike folding |
| A bug signs something else with the active key | the gateway's exact allow-list, whatever the caller; the active key is used for nothing else; owner key refused |
| Double spend of tokens / lost keys | the state machine above; idempotent steps; leases |
| Server compromise (code execution) | out of scope for stage 1: it can read both the database and the secret. Keep `@hivebrapp`'s liquid balance minimal; the owner key stays offline |
| Logs leak secrets | no key, signature, WIF, email text or IP is logged; the audit table has none |
| A user loses access to Google | they cannot log in to their account until claiming exists (stage 2 must also cover recovery) |

### Stage 2: claiming the keys (designed, not built)

1. The user asks to claim (recent Google sign-in, rate limited); the browser generates four new random keys (or
   derives them from a password it shows once), and sends **only the public keys**.
2. The server builds exactly one `account_update2` for that account (new owner, active, posting with `@hivebrapp`
   kept or removed as the user chooses, memo key; an exact shape on its own allow-list), opens the sealed owner key **once**
   (a new, separate custody function behind its own boundary), signs, broadcasts, confirms on chain that the keys
   are the user's, then in one transaction sets `claimed_at` and nulls the four sealed columns (the CHECK enforces
   it). The plaintext exists only in that function's memory.
3. Offer a recovery account change at the same time (30-day delay by hived's rule).
4. The owner-update limit (twice an hour) bounds retries; a crash between broadcast and the database update is
   resolved by comparing the chain's owner key with the stored and the new public key.

### Deploy checklist (owner)

1. Review this section, the allow-list and the migration; decide backups (above) before opening it widely.
2. Apply `prisma/migrations/20261229090000_account_creation` (additive: three new tables) with `pnpm db:migrate`.
3. Generate the secrets on a trusted machine, never in a chat or a log:
   `CUSTODY_ENCRYPTION_KEYS="1:$(openssl rand -base64 32)"`, `ACCOUNT_CREATION_EMAIL_KEY="$(openssl rand -base64 32)"`.
   Keep an offline copy of both (losing them = losing every unclaimed owner key).
4. Put `@hivebrapp`'s ACTIVE private key in `HIVEBRAPP_ACTIVE_KEY` (never the owner key; the server refuses it).
   Keep `@hivebrapp`'s liquid HIVE/HBD near zero.
5. `SERVER_SIGNING_ENABLED=true` must already work (new accounts act through the posting signer).
6. Set `ACCOUNT_CREATION_QUEUE_LIMIT=1`, `ACCOUNT_CREATION_TOKENS_PER_DAY=1`, then `ACCOUNT_CREATION_ENABLED=true`;
   restart the web app and the ingest timer.
7. Check `/api/health`: `accountCreation.enabled` true and `tokens` ≥ 1.
8. **First real run, watched:** ask for one account with a test Gmail. Watch the ingest log lines of
   `account-creation` and the rows of `account_creation_audit` for that request (`requested` → `started` →
   `keys-sealed` → `broadcast` → `confirmed` → `linked`). Then check on chain (`condenser_api.get_accounts`) that the
   account exists with posting `account_auths` = `[["hivebrapp",1]]`, `recovery_account` = `hivebrapp`, and that
   `@hivebrapp`'s `pending_claimed_accounts` went down by exactly one. Log in with that Gmail: the session acts for
   the account with server signing; like a post; the wallet dialog says "Claim your keys first"; Settings shows the
   Account keys card and no Unlink.
9. Only then raise the queue limit.
10. To stop: `ACCOUNT_CREATION_ENABLED=false` (requests stay queued; a request mid-creation resumes safely later).
