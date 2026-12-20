# Likes — an open on-chain like for Hive

> **Status: DRAFT for the owner (2026-12-19). Not built, not announced.** Written so that it can be published
> as a proposal other frontends can adopt. Nothing in it is specific to this app. The id (`like`) and the `app`
> field were decided by the owner on 2026-12-19; the remaining open choice is in §9.

## 1. What it is

A **like** is a free, unlimited, public "I liked this" on a post or comment. It is separate from the Hive vote:
it uses no voting power, moves no rewards and has no weight. It exists so that apps have an interest signal
that is not shaped by money.

Decided by the owner: likes are **public by name** (they are on-chain), and any app may read and write them.

## 2. The operation

A `custom_json` operation signed with the liker's **posting** authority.

| Field | Value |
|---|---|
| `id` | `like` |
| `required_posting_auths` | `["<account>"]` — exactly one account |
| `required_auths` | `[]` |
| `json` | one of the two forms below |

```json
["like",   { "account": "alice", "author": "bob", "permlink": "my-post", "app": "example/1.0" }]
["unlike", { "account": "alice", "author": "bob", "permlink": "my-post", "app": "example/1.0" }]
```

`app` is **optional**: the name of the app that sent the operation, as `name` or `name/version`, in the same
style as the `app` field of a post's `json_metadata`. It is for attribution and statistics only. It never
affects whether a like is valid or how it counts, and anyone can write any value, so it must not be trusted.

The shape copies Hive's existing social operations (`follow`, `reblog`), so indexers and developers already know
how to read it. `author` + `permlink` identify a root post or a comment; both can be liked.

Several likes can be sent as several `custom_json` operations in **one transaction**. No batch format is needed.

## 3. Validity rules (for every indexer)

An operation is ignored unless all of these hold:

1. `json` parses, is a two-element array, and the first element is `like` or `unlike`.
2. `account` equals the single entry of `required_posting_auths`.
3. `author` and `permlink` are strings naming a post or comment that exists at that block.
4. `app`, when present, is a string of at most 64 characters; a missing or malformed `app` is treated as
   absent and the like still counts.
5. Unknown extra fields in the object are **ignored, not rejected**, so the format can grow.

State rules:

- **One like per account per target.** The state for `(account, author, permlink)` is set by the **latest**
  valid operation in chain order (block, then position in the block). Repeating a like or an unlike changes nothing.
- A like on a post that is later deleted stops counting.
- Liking your own content is valid. Apps may leave self-likes out of counts and ranking (§6).
- A like never expires and is not tied to the 7-day payout window.

There is deliberately **no weight, no dislike and no reaction type.** If reactions are wanted later, they are new
operation names under the same id, which indexers following rule 1 will ignore until they support them.

## 4. Reading likes

Any HAF or HafSQL node already has everything needed. Ingest by id with a cursor:

```sql
SELECT id, timestamp, required_posting_auths, json
FROM hafsql.operation_custom_json_view
WHERE custom_id = 'like' AND id > $1      -- $1 = last ingested operation id (keep as string / bigint)
ORDER BY id LIMIT 500;
```

Apply §3 in order and keep a table of current likes plus a count per target:

```
likes(account, author, permlink, liked_at, op_id, app)   primary key (account, author, permlink)
```

No existing id on chain clashes: in a 6-hour sample on 2026-12-19 (200 distinct custom ids in use) none
contained "like", "react", "fav" or "heart".

## 5. Signing, without a prompt per like

A like must feel instant, so a wallet prompt on every tap is not acceptable. In order of preference:

1. **Hive Keychain** with "do not prompt again" for this site and operation. One approval, then silent.
2. **Posting authority granted to the app's account** (the HiveSigner model). The user approves once; the app
   signs likes on their behalf with `required_posting_auths` still naming the user. Optional, and revocable
   on-chain at any time.
3. **Wallets that always prompt** (HiveAuth on a phone): likes are queued and sent together, several operations
   in one transaction, so the user approves a batch.

## 6. How this app uses it (not part of the standard)

- **Instant UI:** tapping the heart writes to our database at once as *pending* and updates the count.
- **Background broadcast:** the operation is sent a few seconds later. A like followed by an unlike before
  sending cancels out and nothing is broadcast.
- **Confirmation:** the ingest job sees the operation on chain and marks it confirmed. A like that fails to
  broadcast is rolled back and the user is told.
- **Likes from other apps** arrive through the same ingest and count exactly like our own.
- **Cost:** a `custom_json` uses Resource Credits. A new, low-stake account can afford a limited number per
  day. The app shows a clear message when RC runs out and never silently drops a like.

## 7. Abuse

Likes are free, so they can be farmed with many accounts. That is handled in **counting, not in the protocol**:
the operation stays simple and every app decides what it trusts. This app's ranking will ignore or down-weight
likes from muted, blacklisted or brand-new accounts and from accounts with bot-like like rates, and leaves
self-likes out. The displayed count and the ranking weight do not have to be the same number.

## 8. Getting other frontends to adopt it

1. **Ship it here first**, so the proposal comes with real usage and a working indexer.
2. **Publish this document** in a neutral place (its own small repository, permissive licence) with the
   reference ingest SQL and test vectors: sample operations and the expected resulting state.
3. **Post the proposal on Hive** for developers, and bring it directly to the teams behind PeakD, Ecency and
   Inleo, and to the HAF and hivemind maintainers.
4. **Ask for a shared index.** The real unlock is a `likes` table in HafSQL or a small HAF app, so a frontend
   can show like counts with one query and no indexer of its own. Offer to write it.
5. **Keep the id neutral.** It is `like`, not an app-prefixed id, so adopting it does not mean adopting us.

## 9. Decisions and open choices

Decided by the owner (2026-12-19):

- **The id is `like`.** It is unused on chain, short and neutral, in the style of `follow` and `reblog`.
- **The optional `app` field is part of the format from the start** (§2).

Still open:

1. **Announce before or after we ship?** Earlier invites feedback on the format while it is cheap to change;
   later comes with proof. (Draft: share the draft with a few Hive developers before building, announce widely
   after shipping.)
