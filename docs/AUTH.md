# Login and signing — design

> **Status: DRAFT (2026-12-20). Direction set by the owner; details below are proposals. Nothing is built.**
> This replaces the earlier "wallet-only" assumption. `CLAUDE.md` §2, §7 and §8 are updated when the login task starts.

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
  `custom_json` with ids `like`, `follow` (follow, mute, reblog) and `community` (subscribe, flair-free actions).
  Everything else is refused. In particular no arbitrary `custom_json` ids: many games and layer-2 apps accept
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
- **Stack:** an auth library for Google sign-in and sessions (to be chosen from the current Next.js guidance when
  the task starts), and a Hive transaction signing library on the server for the signer gateway.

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

What this does **not** stop, to be solved before account creation is switched on: someone who owns a domain with
a catch-all mailbox, or who simply registers several real Google accounts. Likely answers then: limit creation to
Gmail addresses, a daily cap, and a cost or delay per created account. Not needed for linking existing accounts.
